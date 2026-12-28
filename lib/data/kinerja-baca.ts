// lib/data/kinerja-baca.ts — isi jawaban GET E-Anggaran yang dipakai DUA pemanggil: route-nya (layar) dan salinan
// laporan modul ke Drive (lib/data/laporan-drive-kinerja.ts). Satu pembaca, dua pemakai (L78): angka di berkas Drive
// lahir dari jalur yang sama persis dengan yang dimuat layar Cetak lewat `muatBahanRekap`.
//
// Hanya MEMBACA; pagar akses & sakelar tetap di route (cron Drive memang di luar keduanya, konsep §5).
import { sql } from '@/lib/data/db';
import { toDatetimeStr } from '@/lib/shared/waktu-wib';
import { getRealisasiRows, getRealisasiHydrated, getKinerjaVersion } from '@/lib/data/kinerja';
import { getKelompokRekeningRows } from '@/lib/data/kinerja-kelompok-rekening';
import { daftarSumber } from '@/lib/data/kinerja-sumber';
import { KinerjaQuerySchema } from '@/lib/data/kinerja-schemas';
import { daftarBulanTertutup } from '@/lib/kinerja/tutup-bulan-data';
import { versiFinal } from '@/lib/kinerja/foto-realisasi-data';
import { bulanFinal } from '@/lib/kinerja/foto-realisasi';
import type { SumberSSK } from '@/lib/data/kinerja';
import type { AmbilJson } from '@/lib/kinerja/muat-rekap';

export type VersiDiminta = { tipe: 'MURNI' | 'PERUBAHAN'; seq: number };

/**
 * Isi `GET /api/kinerja/realisasi`. Dengan versi → baris dihidrasi terhadap SSK versi itu (versi final ber-foto
 * membaca fotonya); tanpa versi → versi AKTIF (`getRealisasiRows`).
 */
export async function bacaRealisasiKinerja(tahun: string, sumber: SumberSSK, versi?: VersiDiminta) {
  if (versi) {
    const versiTipe = versi.tipe;
    const versiSeq  = versi.seq;
    const v = { tipe: versiTipe, seq: versiSeq };
    // Versi final (Perubahan berikutnya sudah dibuat): angkanya foto saat itu dan 12 bulannya
    // tertutup. Cetak, Rekap "Murni", tabel LKJIP, dan salinan Drive memuat lewat sini (L88).
    const final = await versiFinal(sql, tahun, sumber, v);
    // A9 + pemilih versi: `dinolkan` WAJIB ikut di cabang ini juga — pagu Rp 0 tanpa keterangan
    // itu yang A9 cegah. Ia datang dari kueri yang SAMA dengan itemnya.
    const [{ rows, itemSsk, dinolkan }, version, tertutup] = await Promise.all([
      getRealisasiHydrated(tahun, sumber, versiTipe, versiSeq, !!final?.foto),
      getKinerjaVersion('kinerja_realisasi', `${tahun}:${sumber}`),
      // Satu balasan dengan barisnya: "tertutup atau tidak" tidak boleh datang dari pemuatan lain (L88).
      final ? bulanFinal(final) : daftarBulanTertutup(sql, tahun, sumber, v),
    ]);
    // A8: `itemSsk` ikut di KEDUA cabang — satu bentuk balasan.
    return { rows, itemSsk, versi: { tipe: versiTipe, seq: versiSeq, dinolkan }, version, tertutup, final };
  }
  // Tanpa versi → versi AKTIF; versinya ikut dipulangkan supaya layar menuliskan acuannya.
  const aktif = await getRealisasiRows(tahun, sumber);
  return { rows: aktif.rows, itemSsk: aktif.itemSsk, versi: aktif.versi };
}

export interface SlotVersiKinerja {
  versi_tipe: 'MURNI' | 'PERUBAHAN';
  versi_seq: number;
  jumlah_baris: number;
  locked_at: string | null;
  updated_at: string | null;
}

/** Isi `GET /api/kinerja/ssk/versi-list`: semua versi SSK tersimpan untuk (tahun, sumber). */
export async function bacaVersiListSsk(tahun: string, sumber: SumberSSK): Promise<SlotVersiKinerja[]> {
  const rows = await sql`
    SELECT versi_tipe, versi_seq, COUNT(*) AS jumlah_baris, MAX(locked_at) AS locked_at, MAX(updated_at) AS updated_at
    FROM kinerja_ssk
    WHERE tahun = ${tahun} AND sumber = ${sumber}
    GROUP BY versi_tipe, versi_seq
    ORDER BY versi_seq ASC, versi_tipe ASC
  ` as Record<string, unknown>[];
  return rows.map(r => ({
    versi_tipe:   String(r.versi_tipe ?? 'MURNI') as 'MURNI' | 'PERUBAHAN',
    versi_seq:    Number(r.versi_seq ?? 0),
    jumlah_baris: Number(r.jumlah_baris ?? 0),
    locked_at:    r.locked_at ? toDatetimeStr(r.locked_at) : null,
    updated_at:   r.updated_at ? toDatetimeStr(r.updated_at) : null,
  }));
}

/**
 * `ambil` untuk `muatBahanRekap` di server: menerjemahkan alamat yang dipanggil layar ke pembaca di atas, lewat
 * skema kueri yang SAMA dengan route-nya. Alamat lain = galat (bukan diam-diam kosong): pemuat yang kelak memanggil
 * endpoint baru harus didaftarkan di sini juga.
 */
export const ambilKinerjaServer: AmbilJson = async (url) => {
  const u = new URL(url, 'http://prima.lokal');
  if (u.pathname === '/api/kinerja/sumber') return { ok: true, sumber: await daftarSumber(true) };
  const q = KinerjaQuerySchema.safeParse({
    tahun:      u.searchParams.get('tahun')      ?? undefined,
    sumber:     u.searchParams.get('sumber')     ?? undefined,
    versi_tipe: u.searchParams.get('versi_tipe') ?? undefined,
    versi_seq:  u.searchParams.get('versi_seq')  ?? undefined,
  });
  if (!q.success || !q.data.tahun || !q.data.sumber) {
    return { ok: false, status: 400, message: `Parameter tidak valid: ${url}` };
  }
  const { tahun, sumber } = q.data;
  if (u.pathname === '/api/kinerja/realisasi') {
    const ada = q.data.versi_tipe !== undefined || q.data.versi_seq !== undefined;
    const versi = ada ? { tipe: q.data.versi_tipe ?? 'MURNI', seq: q.data.versi_seq ?? 0 } : undefined;
    return { ok: true, ...(await bacaRealisasiKinerja(tahun, sumber, versi)) };
  }
  if (u.pathname === '/api/kinerja/ssk/versi-list') {
    return { ok: true, items: await bacaVersiListSsk(tahun, sumber) };
  }
  // Nama Kelompok Rekening untuk judul & total kelompok di Rekap (Drive, LKJIP, layar).
  if (u.pathname === '/api/kinerja/kelompok-rekening') {
    return { ok: true, rows: await getKelompokRekeningRows(tahun, sumber) };
  }
  return { ok: false, status: 404, message: `Alamat E-Anggaran tidak dikenal pembaca server: ${u.pathname}` };
};
