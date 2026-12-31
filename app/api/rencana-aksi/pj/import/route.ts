// app/api/rencana-aksi/pj/import/route.ts — Pratinjau impor Master PJ (.xlsx/.csv).
// Tidak menulis DB. Klien menampilkan preview, lalu menyimpan lewat POST /api/rencana-aksi/pj.

import { NextRequest, NextResponse } from 'next/server';
import { fileTypeFromBuffer } from 'file-type';
import { sql } from '@/lib/data/db';
import { listPejabatRingkas } from '@/lib/data/pk';
import { writeAuditLog } from '@/lib/security/auditlog';
import { rencanaAksiRateLimit } from '@/lib/data/rencana-aksi-schemas';
import { parsePjImport, type ImportPjFormat } from '@/lib/renaksi/import-pj';
import { guard, tolakKecualiEdit } from '../../_guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BYTES = 5 * 1024 * 1024;

export async function POST(req: NextRequest) {
  const g = await guard();
  if (!g.ok) return g.res;
  const tolakMenu = await tolakKecualiEdit(g.session, 'data-entry'); if (tolakMenu) return tolakMenu;
  const limited = await rencanaAksiRateLimit(g.session.userId, 'pj-import', 10);
  if (limited) return limited;

  let form: FormData;
  try { form = await req.formData(); }
  catch { return NextResponse.json({ ok: false, error: 'Permintaan tidak valid' }, { status: 400 }); }
  const file = form.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ ok: false, error: 'Pilih berkas Excel (.xlsx) atau CSV.' }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ ok: false, error: 'Berkas terlalu besar (maks 5 MB).' }, { status: 400 });
  }
  const nama = file.name.toLowerCase();
  const ext: ImportPjFormat | null = nama.endsWith('.xlsx') ? 'xlsx' : nama.endsWith('.csv') ? 'csv' : null;
  if (!ext) {
    return NextResponse.json({ ok: false, error: 'Format berkas harus .xlsx atau .csv.' }, { status: 400 });
  }

  const buf = Buffer.from(await file.arrayBuffer());
  const sniff = await fileTypeFromBuffer(buf);
  if (ext === 'xlsx' && !(sniff?.mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' || sniff?.mime === 'application/zip')) {
    return NextResponse.json({ ok: false, error: 'Isi berkas bukan Excel (.xlsx) yang sah.' }, { status: 400 });
  }
  if (ext === 'csv' && sniff && sniff.mime !== 'text/plain' && sniff.mime !== 'application/csv') {
    return NextResponse.json({ ok: false, error: 'Isi berkas bukan CSV yang sah.' }, { status: 400 });
  }

  try {
    const unitRows = await sql`
      SELECT nama_unit FROM pk_unit_kerja WHERE active = TRUE ORDER BY urutan, nama_unit
    ` as { nama_unit: string }[];
    const pejabat = await listPejabatRingkas();
    const hasil = await parsePjImport(buf, ext, unitRows.map(u => u.nama_unit), pejabat);
    await writeAuditLog({
      req,
      eventType: 'RA_IMPORT_PJ_PREVIEW',
      userId: g.session.userId,
      username: g.session.username,
      detail: `Pratinjau impor Master PJ ${file.name}: ${hasil.rows.length} baris`,
    });
    return NextResponse.json({ ok: true, ...hasil });
  } catch (e) {
    const pesan = e instanceof Error ? e.message : 'Gagal membaca berkas.';
    return NextResponse.json({ ok: false, error: pesan }, { status: 400 });
  }
}
