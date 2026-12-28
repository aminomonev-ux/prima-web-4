import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/security/auth';
import { saveRealisasiBatch, getKinerjaVersion, penyimpanTerakhir, KinerjaVersionConflictError, KinerjaReplaceSafetyError } from '@/lib/data/kinerja';
import { writeAuditLog } from '@/lib/security/auditlog';
import type { RealRow } from '@/lib/data/kinerja';
import { isKinerjaRole, kinerjaRateLimit, KinerjaQuerySchema, RealisasiBodySchema, jejakPulihkan } from '@/lib/data/kinerja-schemas';
import { hasAppAccess } from '@/lib/security/guard';
import { kinerjaMati, tolakKecualiEdit, jawabGalatSumber, sumberUntukBaca } from '../_guard';
import { pastikanSumberAktif } from '@/lib/data/kinerja-sumber';
import { kalimatRingkasan } from '@/lib/kinerja/banding-realisasi';
import { KinerjaBulanTertutupError } from '@/lib/kinerja/tutup-bulan';
import { bacaRealisasiKinerja } from '@/lib/data/kinerja-baca';

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  // T1: sakelar maintenance — 503 kalau modul dimatikan admin (SUPER_ADMIN tembus).
  const mati = await kinerjaMati(session.role); if (mati) return mati;
  // C-SEC-1 (Tahap 12): read endpoint juga butuh role guard — sama dengan PUT.
  if (!(await hasAppAccess(session.userId, session.role, isKinerjaRole))) return NextResponse.json({ ok: false, message: 'Akses ditolak' }, { status: 403 });

  // C-WORK-1/2 (Tahap 12): validate tahun + sumber via Zod
  const { searchParams } = new URL(req.url);
  const q = KinerjaQuerySchema.safeParse({
    tahun:      searchParams.get('tahun')      ?? undefined,
    sumber:     searchParams.get('sumber')     ?? undefined,
    versi_tipe: searchParams.get('versi_tipe') ?? undefined,
    versi_seq:  searchParams.get('versi_seq')  ?? undefined,
  });
  if (!q.success) return NextResponse.json({ ok: false, message: 'Parameter tidak valid: ' + q.error.issues[0].message }, { status: 400 });
  const tahun  = q.data.tahun ?? new Date().getFullYear().toString();
  const sumber = await sumberUntukBaca(q.data.sumber);
  if (sumber instanceof NextResponse) return sumber;

  // Tanpa versi_tipe/versi_seq → versi AKTIF; dengan → hidrasi terhadap versi itu. Isinya di `bacaRealisasiKinerja`,
  // dipakai juga salinan laporan modul ke Drive (L78).
  const adaVersi = q.data.versi_tipe !== undefined || q.data.versi_seq !== undefined;
  const isi = await bacaRealisasiKinerja(tahun, sumber,
    adaVersi ? { tipe: q.data.versi_tipe ?? 'MURNI', seq: q.data.versi_seq ?? 0 } : undefined);
  return NextResponse.json({ ok: true, ...isi });
}

export async function PUT(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  // T1: sakelar maintenance — 503 kalau modul dimatikan admin (SUPER_ADMIN tembus).
  const mati = await kinerjaMati(session.role); if (mati) return mati;
  if (!(await hasAppAccess(session.userId, session.role, isKinerjaRole))) return NextResponse.json({ ok: false, message: 'Akses ditolak' }, { status: 403 });
  const tolakMenu = await tolakKecualiEdit(session, 'realisasi'); if (tolakMenu) return tolakMenu;
  const limited = await kinerjaRateLimit(session.userId, 'save-realisasi', 30); if (limited) return limited;

  // C-SEC-2 (Tahap 12): Zod validation untuk body
  const raw = await req.json().catch(() => null);
  const parsed = RealisasiBodySchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ ok: false, message: 'Data tidak valid: ' + parsed.error.issues[0].message }, { status: 400 });
  const { tahun, sumber, rows, expected_version, force, asal_pulihkan } = parsed.data;

  // Cast ke type yang ditunggu saveRealisasiBatch — Zod schema passthrough sudah handle extra fields
  let hasil;
  try {
    await pastikanSumberAktif(sumber);
    hasil = await saveRealisasiBatch(tahun, sumber, rows as Omit<RealRow, 'id' | 'tahun' | 'sumber'>[], session.userId, expected_version, force ?? false);
  } catch (err) {
    const jawab = jawabGalatSumber(err);
    if (jawab) return jawab;
    // V3-6: optimistic-lock conflict → 409 dengan code agar client bisa auto-reload.
    if (err instanceof KinerjaVersionConflictError) {
      // Siapa & jam berapa: layar memasang ketikan di atas isi terbaru dan menyebut
      // pemicunya — 'diubah pengguna lain' tanpa nama tidak bisa ditindaklanjuti.
      const { oleh, pada } = await penyimpanTerakhir('kinerja_realisasi', `${tahun}:${sumber}`);
      return NextResponse.json({ ok: false, code: 'VERSION_CONFLICT', message: err.message, actual: err.actual, oleh, pada }, { status: 409 });
    }
    // Pagar simpan: klien menerjemahkannya jadi konfirmasi lalu mengulang dengan force.
    if (err instanceof KinerjaReplaceSafetyError) {
      return NextResponse.json(
        { ok: false, code: 'PENURUNAN_DRASTIS', message: err.message, existing: err.existing, incoming: err.incoming },
        { status: 409 },
      );
    }
    // Pagar, bukan peringatan — dan sengaja tidak bisa ditembus `force`.
    if (err instanceof KinerjaBulanTertutupError) {
      return NextResponse.json(
        { ok: false, code: 'BULAN_TERTUTUP', message: err.message, pelanggaran: err.pelanggaran.slice(0, 50) },
        { status: 409 },
      );
    }
    const msg = err instanceof Error ? err.message : 'Gagal menyimpan';
    return NextResponse.json({ ok: false, message: msg }, { status: 409 });
  }

  const version = await getKinerjaVersion('kinerja_realisasi', `${tahun}:${sumber}`);
  // Isi identik = tidak ada yang ditulis, jadi tidak ada yang perlu dicatat.
  if (!hasil.tidakBerubah) {
    await writeAuditLog({
      req,
      eventType: 'KINERJA_SAVE_REALISASI',
      userId:    session.userId,
      username:  session.username,
      // Yang benar-benar berubah, bukan "180 baris": Simpan selalu mengirim setahun.
      detail:    `Simpan realisasi ${sumber} tahun ${tahun}: ${kalimatRingkasan(hasil.perBulan, 12)} `
        + `(${rows.length} baris dikirim)` + jejakPulihkan(asal_pulihkan),
    });
  }

  return NextResponse.json({ ok: true, saved: rows.length, version,
    tidak_berubah: hasil.tidakBerubah, ringkasan: hasil.perBulan });
}
