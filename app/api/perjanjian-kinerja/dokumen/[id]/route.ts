// app/api/perjanjian-kinerja/dokumen/[id]/route.ts
// GET detail + PATCH update + DELETE single dokumen PK.
// Pattern: ownership filter L2 + safeInt L11 + withTransaction L7 untuk update replace.

import { NextRequest, NextResponse } from 'next/server';
import { sql, safeInt } from '@/lib/data/db';
import { getSession } from '@/lib/security/auth';
import { writeAuditLog } from '@/lib/security/auditlog';
import { pkRateLimit, DokumenUpdateBodySchema } from '@/lib/data/pk-schemas';
import { gantiIsiDokumen, PkRenaksiTidakDitemukanError, PkVersiKonflikError, pastikanRenaksiLampiranSah } from '@/lib/data/pk';
import { bolehEditMenu, bolehLihatSalahSatu, forbidden, tolakEdit, pkMati } from '../../_guard';
import { ADMIN_ROLES } from '@/lib/constants';
import { PESAN_DATA_BASI, sidikBerbedaBuatOtomatis } from '@/lib/data/pk-cek-basi';
import { ringkasAsalBuatOtomatis } from '@/lib/pk/asal-buat-otomatis';

export const dynamic = 'force-dynamic';

type DokumenHeader = {
  id: number;
  tahun: string;
  tanggal_dokumen: string;
  jenis_pk: 'MURNI' | 'PERUBAHAN';
  unit_pertama: string;  nama_pertama: string;  jabatan_pertama: string;  pangkat_pertama: string | null;  nip_pertama: string | null;
  unit_kedua: string;    nama_kedua: string;    jabatan_kedua: string;    pangkat_kedua: string | null;    nip_kedua: string | null;
  status: 'DRAFT' | 'FINAL';
  version: number;
  has_file: 0 | 1;
  generated_filesize: number | null;
  generated_filename: string | null;
  generated_at: string | null;
  created_at: string;
  created_by: number | null;
};

async function getOwnership(dokumenId: number): Promise<{ created_by: number | null; status: string } | null> {
  const rows = await sql`SELECT created_by, status FROM pk_dokumen WHERE id = ${dokumenId} LIMIT 1` as { created_by: number | null; status: string }[];
  return rows[0] ?? null;
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  const mati = await pkMati(session.role);
  if (mati) return mati;
  if (!(await bolehLihatSalahSatu(session.userId, session.role, ['beranda', 'form', 'riwayat']))) return forbidden();

  const limited = await pkRateLimit(session.userId, 'dokumen-detail', 60);
  if (limited) return limited;

  const { id: idRaw } = await params;
  const id = safeInt(idRaw, 0);
  if (id <= 0) return NextResponse.json({ ok: false, message: 'ID dokumen tidak valid' }, { status: 400 });

  // Ownership L2 SEC-C4 — non-admin hanya bisa lihat dokumen yang dia buat
  const isAdmin = (ADMIN_ROLES as readonly string[]).includes(session.role);
  const ownershipClause = isAdmin ? sql`` : sql`AND created_by = ${session.userId}`;

  // B1: DATE lewat `DATE_FORMAT`, bukan objek Date — tengah malam WIB itu 17:00 UTC
  // kemarin, dan form memotong string ISO-nya lalu menyimpan tanggal kemarin itu kembali.
  const headers = await sql`
    SELECT id, tahun, DATE_FORMAT(tanggal_dokumen, '%Y-%m-%d') AS tanggal_dokumen, jenis_pk,
           unit_pertama, nama_pertama, jabatan_pertama, pangkat_pertama, nip_pertama,
           unit_kedua,   nama_kedua,   jabatan_kedua,   pangkat_kedua,   nip_kedua,
           status, version,
           CASE WHEN generated_file IS NOT NULL THEN 1 ELSE 0 END AS has_file,
           generated_filesize, generated_filename, generated_at,
           created_at, created_by
    FROM pk_dokumen
    WHERE id = ${id} ${ownershipClause}
    LIMIT 1
  ` as DokumenHeader[];

  if (!headers.length) {
    return NextResponse.json({ ok: false, message: 'Dokumen tidak ditemukan' }, { status: 404 });
  }

  const [lampiran, anggaran] = await Promise.all([
    sql`SELECT id, unit_kerja, level, program, kegiatan, subkegiatan, uraian, indikator, target, satuan, renaksi_id, urutan
        FROM pk_dokumen_lampiran WHERE dokumen_id = ${id} ORDER BY urutan, id`,
    sql`SELECT id, unit_kerja, level, program, kegiatan, subkegiatan, uraian, keterangan_sumber, nominal, urutan, auto_filled_from_blud
        FROM pk_dokumen_anggaran WHERE dokumen_id = ${id} ORDER BY urutan, id`,
  ]);

  return NextResponse.json({
    ok: true,
    header: headers[0],
    lampiran,
    anggaran,
  });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  const mati = await pkMati(session.role);
  if (mati) return mati;
  if (!(await bolehEditMenu(session.userId, session.role, 'form'))) return tolakEdit('form');

  const limited = await pkRateLimit(session.userId, 'update-dokumen', 20);
  if (limited) return limited;

  const { id: idRaw } = await params;
  const id = safeInt(idRaw, 0);
  if (id <= 0) return NextResponse.json({ ok: false, message: 'ID dokumen tidak valid' }, { status: 400 });

  const own = await getOwnership(id);
  if (!own) return NextResponse.json({ ok: false, message: 'Dokumen tidak ditemukan' }, { status: 404 });

  const isAdmin = (ADMIN_ROLES as readonly string[]).includes(session.role);
  if (!isAdmin && own.created_by !== session.userId) {
    return NextResponse.json({ ok: false, message: 'Bukan dokumen Anda' }, { status: 403 });
  }
  if (own.status === 'FINAL') {
    // Kalimatnya dulu menyuruh "Hubungi SUPER_ADMIN untuk unlock" — padahal PK
    // tidak punya endpoint unlock sama sekali. Kini jalan keluarnya nyata: salin
    // dokumen FINAL jadi DRAFT baru (POST .../salin-draft) dan sunting salinannya;
    // dokumen FINAL tetap utuh sebagai arsip.
    return NextResponse.json({ ok: false, code: 'DOKUMEN_FINAL', message: 'Dokumen sudah FINAL — tidak bisa diedit lagi. Gunakan "Salin jadi DRAFT baru" untuk menyunting salinannya; dokumen FINAL tetap utuh sebagai arsip.' }, { status: 409 });
  }

  const raw = await req.json().catch(() => null);
  const parsed = DokumenUpdateBodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: 'Data tidak valid: ' + parsed.error.issues[0].message }, { status: 400 });
  }
  const d = parsed.data;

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

  // Replace pattern: UPDATE header + DELETE lampiran/anggaran + bulkInsert baru —
  // di lib/data/pk.ts, supaya kunci versinya (I4) bisa diuji terhadap DB sungguhan.
  let versi: number;
  try {
    versi = await gantiIsiDokumen(id, d);
  } catch (err) {
    if (err instanceof PkVersiKonflikError) return NextResponse.json({ ok: false, code: 'VERSION_CONFLICT', message: err.message }, { status: 409 });
    throw err;
  }

  await writeAuditLog({
    req,
    eventType: 'PK_DOKUMEN_UPDATE',
    userId:    session.userId,
    username:  session.username,
    detail:    `Update dokumen PK id=${id} (${d.jenis_pk}), ${d.lampiran.length} lampiran + ${d.anggaran.length} anggaran`,
  });

  if (d.asal_buat_otomatis) {
    await writeAuditLog({
      req,
      eventType: 'PK_BUAT_OTOMATIS_SIMPAN',
      userId:    session.userId,
      username:  session.username,
      detail:    `id=${id}; ${ringkasAsalBuatOtomatis(d.asal_buat_otomatis)}`
        + (d.konfirmasi_data_basi ? '; data basi dikonfirmasi' : ''),
    });
  }

  return NextResponse.json({ ok: true, id, version: versi });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  const mati = await pkMati(session.role);
  if (mati) return mati;
  // Menghapus dokumen dilakukan dari layar Riwayat, bukan Form — pemegang Form saja
  // tidak berwenang membuang arsip yang sudah jadi.
  if (!(await bolehEditMenu(session.userId, session.role, 'riwayat'))) return tolakEdit('riwayat');

  const limited = await pkRateLimit(session.userId, 'delete-dokumen', 10);
  if (limited) return limited;

  const { id: idRaw } = await params;
  const id = safeInt(idRaw, 0);
  if (id <= 0) return NextResponse.json({ ok: false, message: 'ID dokumen tidak valid' }, { status: 400 });

  const own = await getOwnership(id);
  if (!own) return NextResponse.json({ ok: false, message: 'Dokumen tidak ditemukan' }, { status: 404 });

  const isAdmin = (ADMIN_ROLES as readonly string[]).includes(session.role);
  if (!isAdmin && own.created_by !== session.userId) {
    return NextResponse.json({ ok: false, message: 'Bukan dokumen Anda' }, { status: 403 });
  }
  // FINAL hanya boleh dihapus SUPER_ADMIN atau ADMIN (staff admin)
  if (own.status === 'FINAL' && session.role !== 'SUPER_ADMIN' && session.role !== 'ADMIN') {
    return NextResponse.json({ ok: false, message: 'Dokumen FINAL hanya boleh dihapus SUPER_ADMIN atau ADMIN' }, { status: 409 });
  }

  // CASCADE delete lampiran/anggaran via FK
  await sql`DELETE FROM pk_dokumen WHERE id = ${id}`;

  await writeAuditLog({
    req,
    eventType: 'PK_DOKUMEN_DELETE',
    userId:    session.userId,
    username:  session.username,
    detail:    `Delete dokumen PK id=${id} (was ${own.status})`,
  });

  return NextResponse.json({ ok: true, id });
}
