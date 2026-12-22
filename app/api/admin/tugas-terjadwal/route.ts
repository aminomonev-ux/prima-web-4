// /api/admin/tugas-terjadwal — tab Tugas terjadwal (Pusat Kendali K1, §4.1). SUPER_ADMIN saja.
// GET = denyut tiap tugas + backup DB + jam kerja (hanya membaca DB, tanpa memanggil Google).
// POST = jeda / lanjutkan tugas terjadwal (Tahap 9, §7.1): alasan ≥ 10 huruf + tenggat wajib, tercatat CRON_JEDA.
// PUT = ubah jam kerja (`pusat_kendali_atur`). Perubahannya dicatat lama → baru: menggeser jam kerja adalah cara
// termudah membuat tugas yang mati tampil hijau (§5.2).
import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/security/auth';
import { checkRateLimit } from '@/lib/security/ratelimit';
import { writeAuditLog } from '@/lib/security/auditlog';
import { cekTahananFitur } from '@/lib/security/tahanan-fitur';
import { JamKerjaSchema, bacaAturPusatKendali, bacaStatusTugas, ubahAturPusatKendali, jedaTugas, lanjutkanTugas, bacaJedaSekarang } from '@/lib/admin/denyut-cron';
import { BISA_DIJEDA, MIN_ALASAN_JEDA, menitLamaJeda, LAMA_JEDA_MAKS_JAM } from '@/lib/admin/jeda-cron';
import { jadwalCron, type EndpointCron } from '@/lib/admin/jadwal-cron';
import { statusBackup } from '@/lib/services/drive-uji';
import { teksJamKerja } from '@/lib/admin/jadwal-cron';
import { z } from 'zod';

// Hanya jam kerja: bagian `penjaga` diubah dari tab Insiden dan dipertahankan apa adanya di sini.
const BodySchema = z.object({ jamKerja: JamKerjaSchema });

const PESAN_ALASAN_JEDA = `Alasan minimal ${MIN_ALASAN_JEDA} huruf.`;
const JedaSchema = z.discriminatedUnion('aksi', [
  z.object({
    aksi: z.literal('jeda'),
    tugas: z.array(z.string().refine((t) => (BISA_DIJEDA as readonly string[]).includes(t), 'Tugas ini tidak bisa dijeda.')).min(1, 'Pilih minimal satu tugas.').max(BISA_DIJEDA.length),
    jam: z.number().refine((j) => menitLamaJeda(j) !== null, `Lama jeda 30 menit sampai ${LAMA_JEDA_MAKS_JAM} jam.`),
    alasan: z.string().trim().min(MIN_ALASAN_JEDA, PESAN_ALASAN_JEDA).max(500),
  }),
  z.object({ aksi: z.literal('lanjut'), alasan: z.string().trim().min(MIN_ALASAN_JEDA, PESAN_ALASAN_JEDA).max(500) }),
]);

export const dynamic = 'force-dynamic';

async function sesiSuperAdmin() {
  const s = await getSession();
  return s?.role === 'SUPER_ADMIN' ? s : null;
}

export async function GET() {
  if (!(await sesiSuperAdmin())) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 403 });
  try {
    const atur = await bacaAturPusatKendali();
    const [tugas, backup, jeda] = await Promise.all([bacaStatusTugas(atur.jamKerja), statusBackup(), bacaJedaSekarang()]);
    return NextResponse.json({ ok: true, tugas, backup, atur, jeda, bisa_dijeda: BISA_DIJEDA });
  } catch (e) {
    console.error('[tugas-terjadwal GET]', e);
    return NextResponse.json({ ok: false, message: 'Terjadi kesalahan server.' }, { status: 500 });
  }
}

const labelTugas = (t: readonly string[]) => t.map((e) => jadwalCron(e)?.label ?? e).join(', ');

export async function POST(req: NextRequest) {
  const session = await sesiSuperAdmin();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 403 });
  // A5 — jeda tugas adalah perubahan sakelar; Penjaga bisa menahannya sementara (SA lolos).
  const tahan = await cekTahananFitur('sakelar', session);
  if (tahan) return tahan;
  const rl = await checkRateLimit(`cron-jeda:${session.userId}`, 10, 600);
  if (!rl.allowed) return NextResponse.json({ ok: false, message: `Terlalu sering. Coba lagi dalam ${rl.resetIn} detik.` }, { status: 429 });
  let raw: unknown;
  try { raw = await req.json(); } catch { raw = null; }
  const p = JedaSchema.safeParse(raw);
  if (!p.success) return NextResponse.json({ ok: false, message: p.error.issues[0]?.message ?? 'Isian tidak valid.' }, { status: 400 });
  try {
    const b = p.data;
    let detail: string;
    if (b.aksi === 'jeda') {
      const { lama, baru } = await jedaTugas({ tugas: b.tugas as EndpointCron[], menit: menitLamaJeda(b.jam)!, alasan: b.alasan, oleh: session.username });
      detail = `Jeda tugas terjadwal sampai ${baru!.sampai.slice(0, 16)}: ${labelTugas(baru!.tugas)}${lama ? ` (menggantikan jeda sampai ${lama.sampai.slice(0, 16)})` : ''}. Alasan: ${b.alasan}`;
    } else {
      const { lama } = await lanjutkanTugas();
      if (!lama) return NextResponse.json({ ok: false, message: 'Tidak ada tugas yang sedang dijeda.' }, { status: 409 });
      detail = `Jeda dicabut lebih awal (semula sampai ${lama.sampai.slice(0, 16)}: ${labelTugas(lama.tugas)}). Alasan: ${b.alasan}`;
    }
    await writeAuditLog({ req, eventType: 'CRON_JEDA', userId: session.userId, username: session.username, detail: detail.slice(0, 2000) });
    return NextResponse.json({ ok: true, jeda: await bacaJedaSekarang() });
  } catch (e) {
    console.error('[tugas-terjadwal POST]', e);
    return NextResponse.json({ ok: false, message: 'Terjadi kesalahan server.' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const session = await sesiSuperAdmin();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 403 });
  // A5 — jam kerja menggeser jadwal cron; jalur tulis kedua sakelar ikut ditahan.
  const tahan = await cekTahananFitur('sakelar', session);
  if (tahan) return tahan;
  const rl = await checkRateLimit(`pusat-kendali-atur:${session.userId}`, 10, 60);
  if (!rl.allowed) return NextResponse.json({ ok: false, message: `Tunggu ${rl.resetIn} detik.` }, { status: 429 });
  let raw: unknown;
  try { raw = await req.json(); } catch { raw = null; }
  const p = BodySchema.safeParse(raw);
  if (!p.success) return NextResponse.json({ ok: false, message: p.error.issues[0]?.message ?? 'Isian tidak valid.' }, { status: 400 });
  try {
    const { lama, baru } = await ubahAturPusatKendali((l) => ({ ...l, jamKerja: p.data.jamKerja }));
    await writeAuditLog({
      req, eventType: 'CONFIG_UPDATE', userId: session.userId, username: session.username,
      detail: `Jam kerja Pusat Kendali: ${teksJamKerja(lama.jamKerja)} → ${teksJamKerja(p.data.jamKerja)}`,
    });
    return NextResponse.json({ ok: true, atur: baru });
  } catch (e) {
    console.error('[tugas-terjadwal PUT]', e);
    return NextResponse.json({ ok: false, message: 'Terjadi kesalahan server.' }, { status: 500 });
  }
}
