// /api/admin/pemeliharaan — "Pemeliharaan & keluar otomatis" (SUPER_ADMIN saja, sama dengan
// Broadcast & emergency logout). GET = keadaan jadwal; POST = kirim / batalkan / buka login.
// Tahap 8 Pusat Kendali: + `bekukan` / `buka_beku` (hentikan penyimpanan sementara, §7.1) — satu tab, tiga tindakan.
// Konsep: docs/konsep/sistem/CONCEPT-pemeliharaan-keluar.md · CONCEPT-pusat-kendali.md §7.1
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSession } from '@/lib/security/auth';
import { checkRateLimit } from '@/lib/security/ratelimit';
import { writeAuditLog } from '@/lib/security/auditlog';
import { cekTahananFitur } from '@/lib/security/tahanan-fitur';
import {
  PILIHAN_JEDA_MENIT, TAHAN_LOGIN_BAWAAN_JAM, PESAN_TAHAN_TIDAK_SAH, menitTahan, labelTahan, ringkasJadwal, jamDari, kapanDari,
} from '@/lib/security/jadwal-keluar';
import {
  bacaJadwalSekarang, hitungSesiLain, kirimJadwalKeluar, batalkanJadwalKeluar,
  bukaLoginKeluar, JadwalKeluarError,
} from '@/lib/security/jadwal-keluar-data';
import {
  LAMA_BEKU_BAWAAN_JAM, PESAN_ALASAN_BEKU, PESAN_LAMA_BEKU_TIDAK_SAH, PILIHAN_JEDA_BEKU_MENIT, MIN_ALASAN_BEKU,
  kalimatSelesai, labelLamaBeku, menitLamaBeku, ringkasBeku,
} from '@/lib/security/pembekuan';
import { bekukanPenyimpanan, bukaPembekuan, terapkanPembekuan, PembekuanError } from '@/lib/security/pembekuan-data';

export const dynamic = 'force-dynamic';

const BodySchema = z.discriminatedUnion('aksi', [
  z.object({
    aksi:        z.literal('kirim'),
    pesan:       z.string().trim().min(1, 'Pesan wajib diisi.').max(500, 'Pesan maksimal 500 karakter.'),
    menit:       z.number().int().refine(n => (PILIHAN_JEDA_MENIT as readonly number[]).includes(n), 'Jeda tidak dikenal.'),
    tahan_login: z.boolean(),
    // Tab lama tanpa kolom ini = perilaku lama (2 jam).
    tahan_jam:   z.number().refine(j => menitTahan(j) !== null, PESAN_TAHAN_TIDAK_SAH).default(TAHAN_LOGIN_BAWAAN_JAM),
  }),
  z.object({ aksi: z.literal('batalkan') }),
  z.object({ aksi: z.literal('buka_login') }),
  z.object({
    aksi:   z.literal('bekukan'),
    pesan:  z.string().trim().min(1, 'Pesan wajib diisi.').max(500, 'Pesan maksimal 500 karakter.'),
    alasan: z.string().trim().min(MIN_ALASAN_BEKU, PESAN_ALASAN_BEKU).max(500, 'Alasan maksimal 500 karakter.'),
    menit:  z.number().int().refine(n => (PILIHAN_JEDA_BEKU_MENIT as readonly number[]).includes(n), 'Jeda tidak dikenal.'),
    // Tenggat WAJIB (§7.1): tidak ada bentuk "sampai dibuka", jadi tidak ada nilai cadangan.
    lama_jam: z.number().refine(j => menitLamaBeku(j) !== null, PESAN_LAMA_BEKU_TIDAK_SAH),
  }),
  z.object({
    aksi:   z.literal('buka_beku'),
    alasan: z.string().trim().min(MIN_ALASAN_BEKU, PESAN_ALASAN_BEKU).max(500, 'Alasan maksimal 500 karakter.'),
  }),
]);

/** Jejak penghentian berupa kalimat pendek; alasan disimpan utuh di jadwal, di sini dipotong. */
const potong = (t: string, n = 120) => (t.length > n ? `${t.slice(0, n)}…` : t);

async function sesiSuperAdmin() {
  const session = await getSession();
  return session?.role === 'SUPER_ADMIN' ? session : null;
}

export async function GET() {
  const session = await sesiSuperAdmin();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 403 });
  const { jadwal, sekarang } = await bacaJadwalSekarang();
  // Panel ikut menjalankan peralihan yang jatuh tempo — SA yang membuka panel selalu melihat keadaan sesungguhnya.
  const beku = await terapkanPembekuan(true);
  return NextResponse.json({
    ok: true,
    jadwal: ringkasJadwal(jadwal, sekarang),
    beku: ringkasBeku(beku.jadwal, beku.sekarang),
    lama_beku_bawaan: LAMA_BEKU_BAWAAN_JAM,
    // Jam MySQL — panel memperkirakan jam login dibuka di dialog Kirim dari jam ini, bukan jam peramban.
    sekarang,
    sesi_lain_aktif: await hitungSesiLain(session.sessionId ?? '', jadwal),
  });
}

export async function POST(req: NextRequest) {
  const session = await sesiSuperAdmin();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 403 });
  // A5 — tahanan sakelar sementara oleh Penjaga (Super Admin tidak ikut ditahan).
  const tahan = await cekTahananFitur('sakelar', session);
  if (tahan) return tahan;
  const rl = await checkRateLimit(`pemeliharaan-admin:${session.userId}`, 10, 600);
  if (!rl.allowed) {
    return NextResponse.json({ ok: false, message: `Terlalu sering. Coba lagi dalam ${rl.resetIn} detik.` }, { status: 429 });
  }
  let raw: unknown;
  try { raw = await req.json(); } catch { raw = null; }
  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: parsed.error.issues[0]?.message ?? 'Isian tidak valid.' }, { status: 400 });
  }
  const b = parsed.data;
  if (b.aksi === 'bekukan' || b.aksi === 'buka_beku') {
    try {
      let detail: string;
      if (b.aksi === 'bekukan') {
        const j = await bekukanPenyimpanan({ pesan: b.pesan, alasan: b.alasan, menit: b.menit, lamaJam: b.lama_jam, oleh: session.username });
        detail = `Kirim: penyimpanan dihentikan pukul ${jamDari(j.batas)} (jeda ${b.menit} menit) selama ${labelLamaBeku(b.lama_jam)}, `
          + `kembali normal ${kapanDari(j.sampai, j.dikirim)}. Alasan: ${potong(b.alasan)}`;
      } else {
        const j = await bukaPembekuan({ oleh: session.username, alasan: b.alasan });
        detail = kalimatSelesai(j);
      }
      await writeAuditLog({ req, eventType: 'PEMELIHARAAN_BEKU', userId: session.userId, username: session.username, detail: detail.slice(0, 2000) });
      const { jadwal, sekarang } = await terapkanPembekuan(true);
      return NextResponse.json({ ok: true, beku: ringkasBeku(jadwal, sekarang) });
    } catch (e) {
      if (e instanceof PembekuanError) return NextResponse.json({ ok: false, message: e.message }, { status: e.status });
      throw e;
    }
  }
  try {
    let detail: string;
    if (b.aksi === 'kirim') {
      const j = await kirimJadwalKeluar({
        pesan: b.pesan, menit: b.menit, tahanLogin: b.tahan_login, tahanJam: b.tahan_jam,
        oleh: session.username, sesiPengirim: session.sessionId ?? '',
      });
      detail = `Kirim: keluar otomatis pukul ${jamDari(j.batas)} (jeda ${b.menit} menit)`
        + (j.tahan_login ? `, login ditahan sampai ${kapanDari(j.login_dibuka, j.dikirim)} (${labelTahan(b.tahan_jam)} sesudah keluar)` : ', login tidak ditahan')
        + `: "${b.pesan.slice(0, 80)}"`;
    } else if (b.aksi === 'batalkan') {
      const j = await batalkanJadwalKeluar();
      detail = `Dibatalkan sebelum waktunya (semula pukul ${jamDari(j.batas)})`;
    } else {
      const j = await bukaLoginKeluar();
      detail = `Login dibuka pukul ${jamDari(j.login_dibuka)}`;
    }
    await writeAuditLog({ req, eventType: 'PEMELIHARAAN_KELUAR', userId: session.userId, username: session.username, detail });
    const { jadwal, sekarang } = await bacaJadwalSekarang();
    return NextResponse.json({ ok: true, jadwal: ringkasJadwal(jadwal, sekarang) });
  } catch (e) {
    if (e instanceof JadwalKeluarError) return NextResponse.json({ ok: false, message: e.message }, { status: e.status });
    throw e;
  }
}
