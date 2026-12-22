// POST /api/cron/penjaga — Penjaga fase 1 (Pusat Kendali §6): membaca audit_log dari titik terakhir, mencatat dugaan
// per aturan + akun di `penjaga_insiden`, lonceng SA untuk Tinggi. Tiap 2 menit lewat Task Scheduler (panduan §9.2).
// Auth: header Authorization: Bearer ${CRON_SECRET}. Sengaja tidak memeriksa sakelar pemeliharaan — pemantau justru
// paling dibutuhkan saat aplikasi sedang ditutup.
// Tahap 8: sekalian cadangan pemicu "hentikan penyimpanan" (mulai di batas, kembali di tenggat) saat tak ada tab terbuka.
import { NextRequest, NextResponse } from 'next/server';
import { verifyCronSecret } from '@/lib/security/cron-auth';
import { denganDenyut } from '@/lib/admin/denyut-cron';
import { jalankanPenjaga } from '@/lib/admin/penjaga-data';
import { jalankanResponsPenjaga } from '@/lib/admin/penjaga-respons-data';
import { terapkanPembekuan } from '@/lib/security/pembekuan-data';
import { jalankanSapuBlokir } from '@/lib/security/blokir-data';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = verifyCronSecret(req.headers.get('authorization'));
  if (!auth.ok) return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  return denganDenyut('penjaga', async () => {
    try {
      // Terpisah dari pemantau: peralihan yang gagal tidak boleh menghentikan pembacaan audit, dan sebaliknya.
      let beku = 'ok';
      try { await terapkanPembekuan(true); } catch (e) { console.error('[cron penjaga] penghentian penyimpanan', e); beku = 'gagal'; }
      const hasil = await jalankanPenjaga();
      // Tahap 1 Penjaga Responsif: mencatat rencana (RENCANA) sesudah dugaan baru lahir; galatnya tidak boleh
      // menghentikan sapu blokir atau Penjaga fase 1.
      let respons: Awaited<ReturnType<typeof jalankanResponsPenjaga>> | { diperiksa: 0; rencana: 0; lonceng: 0; tabelSiap: false; galat: string } = {
        diperiksa: 0, rencana: 0, lonceng: 0, tabelSiap: false, galat: 'belum jalan',
      };
      try { respons = await jalankanResponsPenjaga(); }
      catch (e) {
        console.error('[cron penjaga] respons', e);
        respons = { diperiksa: 0, rencana: 0, lonceng: 0, tabelSiap: false, galat: e instanceof Error ? e.message.slice(0, 200) : 'gagal' };
      }
      const blokir = await jalankanSapuBlokir();
      return NextResponse.json({ ok: true, ...hasil, respons, beku, blokir });
    } catch (e) {
      console.error('[cron penjaga]', e);
      return NextResponse.json({ ok: false, message: e instanceof Error ? e.message.slice(0, 200) : 'Terjadi kesalahan server.' }, { status: 500 });
    }
  });
}
