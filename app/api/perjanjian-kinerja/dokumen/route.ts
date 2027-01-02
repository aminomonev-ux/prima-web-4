// app/api/perjanjian-kinerja/dokumen/route.ts
// Dokumen PK — GET list (paginated) + POST create (header + lampiran + anggaran atomic).
// Pattern: buatDokumenBaru (withTransaction L7 + bulkInsert L13) + ownership filter L2.

import { NextRequest, NextResponse } from 'next/server';
import { sql, sqlInt, safeInt } from '@/lib/data/db';
import { buatDokumenBaru, pastikanRenaksiLampiranSah, PkRenaksiTidakDitemukanError } from '@/lib/data/pk';
import { getSession } from '@/lib/security/auth';
import { writeAuditLog } from '@/lib/security/auditlog';
import {
  pkRateLimit,
  PkQuerySchema,
  DokumenCreateBodySchema,
} from '@/lib/data/pk-schemas';
import { bolehEditMenu, bolehLihatSalahSatu, forbidden, tolakEdit, pkMati } from '../_guard';
import { ADMIN_ROLES } from '@/lib/constants';
import { PESAN_DATA_BASI, sidikBerbedaBuatOtomatis } from '@/lib/data/pk-cek-basi';
import { ringkasAsalBuatOtomatis } from '@/lib/pk/asal-buat-otomatis';

export const dynamic = 'force-dynamic';

type DokumenListRow = {
  id: number;
  tahun: string;
  tanggal_dokumen: string;
  jenis_pk: 'MURNI' | 'PERUBAHAN';
  unit_pertama: string;
  nama_pertama: string;
  jabatan_pertama: string;
  unit_kedua: string;
  nama_kedua: string;
  status: 'DRAFT' | 'FINAL';
  has_file: 0 | 1;
  created_at: string;
  created_by: number | null;
};

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  const mati = await pkMati(session.role);
  if (mati) return mati;
  // Daftar dokumen tampil di tiga layar sekaligus — Beranda (ringkasan), Form (dokumen
  // yang sedang disusun), dan Riwayat. Mengikatnya ke satu menu akan mematikan dua
  // layar lain begitu menu itu disembunyikan.
  if (!(await bolehLihatSalahSatu(session.userId, session.role, ['beranda', 'form', 'riwayat']))) return forbidden();

  const limited = await pkRateLimit(session.userId, 'dokumen-list', 30);
  if (limited) return limited;

  const sp    = req.nextUrl.searchParams;
  const q = PkQuerySchema.safeParse({
    tahun:    sp.get('tahun')    ?? undefined,
    status:   sp.get('status')   ?? undefined,
    jenis_pk: sp.get('jenis_pk') ?? undefined,
  });
  if (!q.success) {
    return NextResponse.json({ ok: false, message: 'Parameter tidak valid: ' + q.error.issues[0].message }, { status: 400 });
  }
  const tahun  = q.data.tahun ?? new Date().getFullYear().toString();
  const page   = Math.max(1, safeInt(sp.get('page'), 1));
  const limit  = Math.min(100, Math.max(1, safeInt(sp.get('limit'), 20)));
  const offset = (page - 1) * limit;

  // Ownership filter L2 SEC-C4: non-admin hanya lihat dokumen yang dibuat sendiri
  const isAdmin = (ADMIN_ROLES as readonly string[]).includes(session.role);
  const ownershipClause = isAdmin ? sql`` : sql`AND created_by = ${session.userId}`;
  const statusClause    = q.data.status   ? sql`AND status   = ${q.data.status}`   : sql``;
  const jenisClause     = q.data.jenis_pk ? sql`AND jenis_pk = ${q.data.jenis_pk}` : sql``;

  const [{ count }] = await sql`
    SELECT COUNT(*) AS count FROM pk_dokumen
    WHERE tahun = ${tahun} ${ownershipClause} ${statusClause} ${jenisClause}
  ` as { count: number }[];

  // PENTING: jangan SELECT generated_file (MEDIUMBLOB) di list — pakai has_file flag saja.
  // B1: `DATE_FORMAT`, bukan objek Date — layar Riwayat membaca 10 karakter pertama.
  const rows = await sql`
    SELECT id, tahun, DATE_FORMAT(tanggal_dokumen, '%Y-%m-%d') AS tanggal_dokumen, jenis_pk,
           unit_pertama, nama_pertama, jabatan_pertama,
           unit_kedua, nama_kedua,
           status,
           CASE WHEN generated_file IS NOT NULL THEN 1 ELSE 0 END AS has_file,
           created_at, created_by
    FROM pk_dokumen
    WHERE tahun = ${tahun} ${ownershipClause} ${statusClause} ${jenisClause}
    ORDER BY tanggal_dokumen DESC, id DESC
    LIMIT ${sqlInt(limit)} OFFSET ${sqlInt(offset)}
  ` as DokumenListRow[];

  // Audit log bulk PII (UU PDP Pasal 39) — hanya kalau ada data sensitif
  if (rows.length > 0) {
    await writeAuditLog({
      req,
      eventType: 'PK_VIEW_LIST',
      userId:    session.userId,
      username:  session.username,
      detail:    `View list dokumen PK tahun ${tahun} (${rows.length} baris)`,
    });
  }

  return NextResponse.json({
    ok: true,
    data: rows,
    pagination: {
      page, limit, total: Number(count), totalPages: Math.ceil(Number(count) / limit),
    },
  });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  const mati = await pkMati(session.role);
  if (mati) return mati;
  if (!(await bolehEditMenu(session.userId, session.role, 'form'))) return tolakEdit('form');

  const limited = await pkRateLimit(session.userId, 'create-dokumen', 20);
  if (limited) return limited;

  const raw = await req.json().catch(() => null);
  const parsed = DokumenCreateBodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: 'Data tidak valid: ' + parsed.error.issues[0].message }, { status: 400 });
  }
  const d = parsed.data;

  // Data sumber berubah sejak pratinjau? Minta konfirmasi (409 PK_DATA_BASI) sebelum menulis.
  const basi = await sidikBerbedaBuatOtomatis(d);
  if (basi) {
    return NextResponse.json(
      { ok: false, code: 'PK_DATA_BASI', message: PESAN_DATA_BASI, sidik_baru: basi.sidik_baru },
      { status: 409 },
    );
  }

  // Tautan Renaksi harus menunjuk baris tahun dokumen (L68).
  try {
    await pastikanRenaksiLampiranSah(d.tahun, d.lampiran);
  } catch (err) {
    if (err instanceof PkRenaksiTidakDitemukanError) {
      return NextResponse.json({ ok: false, code: 'RENAKSI_TIDAK_DITEMUKAN', message: err.message }, { status: 400 });
    }
    throw err;
  }

  // Multi-step atomic insert (header + lampiran + anggaran) — L7 BUG-C2
  const dokumenId = await buatDokumenBaru(d, session.userId);

  await writeAuditLog({
    req,
    eventType: 'PK_DOKUMEN_CREATE',
    userId:    session.userId,
    username:  session.username,
    detail:    `Create dokumen PK id=${dokumenId} (${d.jenis_pk}) ${d.unit_pertama} → ${d.unit_kedua}, ${d.lampiran.length} lampiran + ${d.anggaran.length} anggaran`,
  });

  if (d.asal_buat_otomatis) {
    await writeAuditLog({
      req,
      eventType: 'PK_BUAT_OTOMATIS_SIMPAN',
      userId:    session.userId,
      username:  session.username,
      detail:    `id=${dokumenId}; ${ringkasAsalBuatOtomatis(d.asal_buat_otomatis)}`
        + (d.konfirmasi_data_basi ? '; data basi dikonfirmasi' : ''),
    });
  }

  return NextResponse.json({ ok: true, id: dokumenId });
}
