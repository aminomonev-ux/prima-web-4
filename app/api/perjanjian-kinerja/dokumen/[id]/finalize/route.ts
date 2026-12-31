// app/api/perjanjian-kinerja/dokumen/[id]/finalize/route.ts
// POST finalize dokumen PK — generate Word + save BLOB + set status FINAL.
// Pattern: ownership L2 + withTransaction L7 + dynamic import L18.

import { NextRequest, NextResponse } from 'next/server';
import { sql, safeInt } from '@/lib/data/db';
import { getSession } from '@/lib/security/auth';
import { writeAuditLog } from '@/lib/security/auditlog';
import { pkRateLimit, DokumenFinalizeBodySchema } from '@/lib/data/pk-schemas';
import { kunciDokumenFinal, PkVersiKonflikError } from '@/lib/data/pk';
import { bolehEditMenu, tolakEdit, pkMati } from '../../../_guard';
import { ADMIN_ROLES } from '@/lib/constants';
import { generatePkDocument } from '@/lib/pk/docgen';
import {
  bandingLampiran, jumlahBedaLampiran, sumberDariMasterMilikUnit, sumberDariRenaksi,
  type BarisLampiranKonten, type BarisMasterLampiran,
} from '@/lib/pk/banding-lampiran';
import { muatKonteksUnitBanding } from '@/lib/data/pk-buat-otomatis';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs'; // perlu fs untuk template file

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  const mati = await pkMati(session.role);
  if (mati) return mati;
  if (!(await bolehEditMenu(session.userId, session.role, 'form'))) return tolakEdit('form');

  const limited = await pkRateLimit(session.userId, 'finalize-dokumen', 10);
  if (limited) return limited;

  const { id: idRaw } = await params;
  const id = safeInt(idRaw, 0);
  if (id <= 0) return NextResponse.json({ ok: false, message: 'ID dokumen tidak valid' }, { status: 400 });

  // Ownership L2 SEC-C4
  const rows = await sql`SELECT created_by, status, tahun, unit_pertama FROM pk_dokumen WHERE id = ${id} LIMIT 1` as { created_by: number | null; status: string; tahun: string; unit_pertama: string }[];
  if (!rows.length) return NextResponse.json({ ok: false, message: 'Dokumen tidak ditemukan' }, { status: 404 });
  const isAdmin = (ADMIN_ROLES as readonly string[]).includes(session.role);
  if (!isAdmin && rows[0].created_by !== session.userId) {
    return NextResponse.json({ ok: false, message: 'Bukan dokumen Anda' }, { status: 403 });
  }
  if (rows[0].status === 'FINAL') {
    return NextResponse.json({ ok: false, message: 'Dokumen sudah FINAL' }, { status: 409 });
  }
  const parsed = DokumenFinalizeBodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: 'Data tidak valid: ' + parsed.error.issues[0].message }, { status: 400 });
  }
  const expectedVersion = parsed.data.expected_version;

  // Penjaga selaras (ide 18 bagian PK) — hitung lampiran yang masih berbeda dari Renaksi/Master.
  // Tidak menolak finalisasi; jumlahnya dicatat di audit.
  let bedaRenaksi = 0;
  let bedaMaster = 0;
  try {
    const lampiran = await sql`
      SELECT level, program, kegiatan, subkegiatan, uraian, indikator, target, satuan
      FROM pk_dokumen_lampiran WHERE dokumen_id = ${id}
    ` as BarisLampiranKonten[];
    const konteks = await muatKonteksUnitBanding(Number(rows[0].tahun), rows[0].unit_pertama);
    const unitLevel = konteks.unitLevel;
    if (lampiran.length && unitLevel) {
      const tahun = rows[0].tahun;
      const renaksiSemua = sumberDariRenaksi(konteks.raRows);
      const renaksiUnit = sumberDariRenaksi(konteks.raRows, { milikUnit: konteks.milikUnit });
      bedaRenaksi = jumlahBedaLampiran(bandingLampiran(lampiran, renaksiUnit.filter(r => r.level === unitLevel)));
      const master = await sql`
        SELECT program, indikator_program, target_program, satuan_program,
               kegiatan, indikator_kegiatan, target_kegiatan, satuan_kegiatan,
               subkegiatan, indikator_subkegiatan, target_subkegiatan, satuan_subkegiatan
        FROM pk_sasaran WHERE tahun = ${tahun}
      ` as BarisMasterLampiran[];
      const masterSumber = sumberDariMasterMilikUnit(master, renaksiUnit, renaksiSemua, unitLevel);
      if (master.length && masterSumber) {
        bedaMaster = jumlahBedaLampiran(bandingLampiran(lampiran, masterSumber), false);
      }
    }
  } catch {
    // Pembanding gagal tidak boleh menghalangi finalisasi.
  }

  // Generate Word (dynamic import + render docxtemplater)
  let buffer: Buffer;
  let filename: string;
  try {
    const result = await generatePkDocument(id);
    buffer = result.buffer;
    filename = result.filename;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, message: 'Gagal generate Word: ' + msg }, { status: 500 });
  }

  // Save BLOB + set FINAL — ber-kunci versi (I4, lib/data/pk.ts).
  try {
    await kunciDokumenFinal(id, expectedVersion, { buffer, filename });
  } catch (err) {
    if (err instanceof PkVersiKonflikError) return NextResponse.json({ ok: false, code: 'VERSION_CONFLICT', message: err.message }, { status: 409 });
    throw err;
  }

  await writeAuditLog({
    req,
    eventType: 'PK_DOKUMEN_FINALIZE',
    userId:    session.userId,
    username:  session.username,
    detail:    `Finalize + generate Word PK id=${id}, file=${filename} (${(buffer.length / 1024).toFixed(1)}KB)`
      + (bedaRenaksi || bedaMaster ? ` — ${bedaRenaksi} baris berbeda dari Renaksi, ${bedaMaster} dari Master` : ''),
  });

  return NextResponse.json({
    ok: true,
    id,
    status: 'FINAL',
    filename,
    filesize: buffer.length,
    bedaRenaksi,
    bedaMaster,
  });
}
