// app/api/kinerja/ssk/import/route.ts
// POST multipart (file xlsx) → baris tabel RKO (SSK). PEMBACA BERKAS SAJA.
//
// Tidak menulis DB sama sekali (pola IK-1/IK-4, dan L78 di modul BLUD): pencocokan
// ke baris RKO & Rekening yang sedang dibuka dihitung di klien, lalu penulisannya
// tetap lewat PUT /api/kinerja/ssk yang sudah ada — beserta kunci optimistiknya
// (`expected_version`) dan penolakan versi terkunci. Dua pintu tulis untuk data
// yang sama = dua set aturan, dan itu yang melahirkan lubang.

import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/security/auth';
import { hasAppAccess } from '@/lib/security/guard';
import { isKinerjaRole, kinerjaRateLimit, PetaRkoSchema } from '@/lib/data/kinerja-schemas';
import type { PetaRko } from '@/lib/kinerja/gabung-rko';
import { writeAuditLog } from '@/lib/security/auditlog';
import { parseRkoImport } from '@/lib/data/kinerja-import-rko';
import { daftarSumber } from '@/lib/data/kinerja-sumber';
import { kinerjaMati, tolakKecualiEdit } from '../../_guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_SIZE = 10 * 1024 * 1024;
// xlsx = kontainer zip; file-type memulangkan mime zip atau ooxml (G22: sniff isi,
// bukan percaya file.type dari klien).
const ZIP_LIKE_MIME = [
  'application/zip',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
];

async function sniffMime(buf: Buffer): Promise<string | null> {
  const mod = await import('file-type');
  return (await mod.fileTypeFromBuffer(buf))?.mime ?? null;
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  // T1: sakelar maintenance — 503 kalau modul dimatikan admin (SUPER_ADMIN tembus).
  const mati = await kinerjaMati(session.role); if (mati) return mati;
  if (!(await hasAppAccess(session.userId, session.role, isKinerjaRole)))
    return NextResponse.json({ ok: false, message: 'Akses ditolak' }, { status: 403 });
  const tolakMenu = await tolakKecualiEdit(session, 'rko'); if (tolakMenu) return tolakMenu;

  const limited = await kinerjaRateLimit(session.userId, 'rko-import', 20);
  if (limited) return limited;

  const form = await req.formData().catch(() => null);
  const file = form?.get('file') as File | null;
  if (!file) return NextResponse.json({ ok: false, message: 'Tidak ada berkas yang dipilih.' }, { status: 400 });
  if (file.size > MAX_SIZE) return NextResponse.json({ ok: false, message: 'Ukuran berkas melebihi 10MB.' }, { status: 400 });
  if (!/\.xlsx$/i.test(file.name ?? '')) {
    return NextResponse.json({ ok: false, message: 'Format berkas harus .xlsx.' }, { status: 400 });
  }

  const buf = Buffer.from(await file.arrayBuffer());
  const sniffed = await sniffMime(buf);
  if (!sniffed || !ZIP_LIKE_MIME.includes(sniffed)) {
    return NextResponse.json({ ok: false, message: 'Isi berkas tidak sesuai ekstensinya.' }, { status: 400 });
  }

  // Pemetaan kolom yang dibetulkan pemakai di modal (opsional) — tanpa itu kolom ditebak dari judulnya.
  const petaMentah = form?.get('peta');
  let paksa: PetaRko | undefined;
  if (typeof petaMentah === 'string' && petaMentah) {
    let json: unknown = null;
    try { json = JSON.parse(petaMentah); } catch { /* ditolak Zod di bawah */ }
    const p = PetaRkoSchema.safeParse(json);
    if (!p.success) return NextResponse.json({ ok: false, message: 'Pemetaan kolom tidak valid: ' + p.error.issues[0].message }, { status: 400 });
    paksa = p.data;
  }

  try {
    const daftar = await daftarSumber(true);
    const daftarKode = daftar.map(s => s.kode);
    const daftarNama = daftar.map(s => ({ kode: s.kode, nama: s.nama }));
    const hasil = await parseRkoImport(buf, daftarKode, paksa, daftarNama);

    await writeAuditLog({
      req,
      eventType: 'KINERJA_IMPORT_RKO',
      userId:    session.userId,
      username:  session.username,
      detail:    `Baca berkas RKO "${file.name}" (${hasil.rows.length} baris, ${hasil.source}${paksa ? ', pemetaan kolom manual' : ''}`
        + `${hasil.kelompok.length ? `, ${hasil.kelompok.length} baris kelompok dilewati` : ''})`,
    });

    return NextResponse.json({ ok: true, ...hasil });
  } catch (e) {
    const pesan = e instanceof Error ? e.message : 'Gagal membaca berkas Excel.';
    return NextResponse.json({ ok: false, message: pesan }, { status: 400 });
  }
}
