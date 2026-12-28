// lib/lkjip/sumber/kinerja-kelompok.ts — sumber "E-Anggaran · Kelompok Belanja" (LKJIP Tabel 25–28).
//
// Angka dihitung dari bahan yang SAMA dengan layar Cetak → Rekap (`muatBahanRekap`,
// `kumpulkanItem`, `jumlahkan`). Baris "Belum dikelompokkan" selalu tampil, termasuk saat nol.

import { muatBahanRekap } from '@/lib/kinerja/muat-rekap';
import { kumpulkanItem, jumlahkan, type ItemRekap } from '@/lib/kinerja/rekap';
import { ringkasVersiRekap, kalimatVersiLebihBaru, type PilihanVersiRekap } from '@/lib/kinerja/versi';
import { CRR_BULAN_LABELS } from '@/app/(dashboard)/kinerja/_utils';
import { catatanDinolkan, catatanTanpaRealisasi, catatanYatim } from '@/app/(dashboard)/kinerja/_exports';
import {
  JENIS_KELOMPOK_BELANJA, LABEL_JENIS_KELOMPOK_BELANJA,
  type JenisKelompokBelanja, type KelompokBelanjaRingkas,
} from '@/lib/kinerja/kelompok-belanja';
import type { HasilTarik, KolomSumber } from '../tautan';
import { GagalTarik, pesanDitolak, angkaDalam, periksaGagalSumber, type AmbilJson } from './umum';
import type { SalinanModul } from '../salinan-modul';

export interface SetelanKinerjaKelompok {
  tahun: number;
  sdBulan: number;
  versi: PilihanVersiRekap;
  /** ringkas = 3 jenis + Belum + Jumlah (Tabel 25); per-jenis = sub-jenis satu jenis (Tabel 26–28). */
  tampilan: 'ringkas' | 'per-jenis';
  jenis: JenisKelompokBelanja;
}

export const KOLOM_KINERJA_KELOMPOK: KolomSumber[] = [
  { kunci: 'label', label: 'Kelompok Belanja', jenis: 'teks' },
  { kunci: 'pagu', label: 'Pagu (Rp)', jenis: 'rp' },
  { kunci: 'realKeu', label: 'Realisasi (Rp)', jenis: 'rp' },
  { kunci: 'pctKeu', label: '% Realisasi', jenis: 'persen' },
];

export const KOLOM_BAWAAN_KINERJA_KELOMPOK = ['label', 'pagu', 'realKeu', 'pctKeu'];

export function kolomKinerjaKelompok(setelan?: { tampilan?: unknown }): KolomSumber[] {
  const label = setelan?.tampilan === 'per-jenis' ? 'Sub-jenis Belanja' : 'Kelompok Belanja';
  return KOLOM_KINERJA_KELOMPOK.map(k => (k.kunci === 'label' ? { ...k, label } : k));
}

export function setelanKinerjaKelompok(raw: unknown, tahunDokumen: number): SetelanKinerjaKelompok {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const jenis = JENIS_KELOMPOK_BELANJA.includes(o.jenis as JenisKelompokBelanja)
    ? o.jenis as JenisKelompokBelanja : 'PEGAWAI';
  return {
    tahun: angkaDalam(o.tahun, 2000, 2100, tahunDokumen),
    sdBulan: angkaDalam(o.sdBulan, 1, 12, 12),
    versi: o.versi === 'murni' ? 'murni' : 'berlaku',
    tampilan: o.tampilan === 'per-jenis' ? 'per-jenis' : 'ringkas',
    jenis,
  };
}

export async function tarikKinerjaKelompok(s: SetelanKinerjaKelompok, ambil: AmbilJson): Promise<HasilTarik> {
  const tahun = String(s.tahun);
  const [bahan, dKelompok] = await Promise.all([
    muatBahanRekap(tahun, s.versi, ambil),
    ambil('/api/kinerja/kelompok-belanja'),
  ]);
  const gagalSumber = periksaGagalSumber(bahan);
  if (!dKelompok.ok) throw new GagalTarik(pesanDitolak('E-Anggaran', dKelompok.status, dKelompok.message));
  const master = ((dKelompok as { rows?: KelompokBelanjaRingkas[] }).rows ?? []);
  const perId = new Map(master.map(m => [m.id, m]));
  const { items, yatim, dobel } = kumpulkanItem(bahan.rows, bahan.items, s.sdBulan);
  const total = jumlahkan(items);
  const namaBulan = CRR_BULAN_LABELS[s.sdBulan - 1];

  const belum = items.filter(i => i.kelompok_belanja_id == null || !perId.has(i.kelompok_belanja_id));
  const keBaris = (kunci: string, label: string, daftar: ItemRekap[], tebal = false) => {
    const a = jumlahkan(daftar);
    return { kunci, label, tebal, sel: { label, pagu: a.pagu, realKeu: a.realKeu, pctKeu: a.pctKeu } };
  };

  let baris: HasilTarik['baris'];
  if (s.tampilan === 'per-jenis') {
    const jenis = s.jenis;
    const masterJenis = master
      .filter(m => m.jenis === jenis)
      .sort((a, b) => (a.urut - b.urut) || a.nama.localeCompare(b.nama));
    baris = masterJenis.map(m => keBaris(`sub:${m.id}`, m.nama, items.filter(i => i.kelompok_belanja_id === m.id)));
    baris.push(keBaris('belum', 'Belum dikelompokkan', belum));
    const itemJumlah = items.filter(i => {
      if (i.kelompok_belanja_id == null) return true;
      const m = perId.get(i.kelompok_belanja_id);
      return !m || m.jenis === jenis;
    });
    baris.push(keBaris('jumlah', 'Jumlah', itemJumlah, true));
  } else {
    baris = JENIS_KELOMPOK_BELANJA.map(j => keBaris(
      `jenis:${j}`,
      LABEL_JENIS_KELOMPOK_BELANJA[j],
      items.filter(i => {
        const m = i.kelompok_belanja_id != null ? perId.get(i.kelompok_belanja_id) : null;
        return m?.jenis === j;
      }),
    ));
    baris.push(keBaris('belum', 'Belum dikelompokkan', belum));
    baris.push(keBaris('jumlah', 'Jumlah', items, true));
  }

  const catatan = [
    catatanDinolkan(bahan.dinolkan),
    catatanTanpaRealisasi(total.realKeu === 0 && total.realFisik === 0, namaBulan, tahun),
    catatanYatim(yatim),
    dobel.jumlahItem > 0
      ? `Catatan: ${dobel.jumlahItem} rekening punya baris kembar di bulan yang sama — realisasinya terhitung dobel. Bereskan di tab Realisasi E-Anggaran.`
      : null,
    gagalSumber.size > 0 ? `Sumber ${[...gagalSumber].join(', ')} gagal dimuat, jadi tidak ikut dihitung.` : null,
    s.tampilan === 'per-jenis'
      ? `Tabel ini hanya memuat ${LABEL_JENIS_KELOMPOK_BELANJA[s.jenis]} dan Belum dikelompokkan; jenis belanja lain tidak dihitung di Jumlah.`
      : null,
  ].filter((c): c is string => c !== null);

  return {
    kolom: kolomKinerjaKelompok(s),
    baris,
    catatan,
    ringkas: `E-Anggaran · Kelompok Belanja s/d ${namaBulan} ${tahun} · ${s.tampilan === 'per-jenis' ? LABEL_JENIS_KELOMPOK_BELANJA[s.jenis] : 'Ringkas'} · ${ringkasVersiRekap(bahan.versiRekap, s.versi)}`,
    info: [kalimatVersiLebihBaru(bahan.versiLebihBaru, 'versi Murni')].filter((c): c is string => c !== null),
  };
}

/** Resep "Salin ke LKJIP" untuk tabel kelompok belanja. */
export function salinanKinerjaKelompok(s: SetelanKinerjaKelompok): SalinanModul {
  return {
    v: 1, sumber: 'kinerja-kelompok', setelan: { ...s },
    kolom: kolomKinerjaKelompok(s).map(k => k.kunci),
    judul: s.tampilan === 'per-jenis'
      ? `Realisasi Belanja ${LABEL_JENIS_KELOMPOK_BELANJA[s.jenis]} s/d ${CRR_BULAN_LABELS[s.sdBulan - 1]} Tahun ${s.tahun}`
      : `Realisasi Anggaran per Kelompok Belanja s/d ${CRR_BULAN_LABELS[s.sdBulan - 1]} Tahun ${s.tahun}`,
  };
}
