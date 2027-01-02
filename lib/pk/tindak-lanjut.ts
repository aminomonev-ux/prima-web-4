// lib/pk/tindak-lanjut.ts — modul MURNI pengelompokan "Perlu dicek" dan tindak lanjut batch.

import type { AlasanDicek, BarisKlasifikasi, HasilUnitBatch } from './buat-otomatis'

export const KODE_ALASAN_DICEK: readonly AlasanDicek['kode'][] = [
  'beda_cabang', 'level_lebih_dalam', 'konflik_leluhur', 'pj_nonaktif', 'entitas_hilang',
]

export interface KelompokPerluDicek {
  kode: AlasanDicek['kode']
  jumlah: number
  renaksi_id: number[]
}

/** Kelompokkan baris perlu dicek per kode alasan; kelompok terbanyak lebih dulu. */
export function kelompokkanPerluDicek(klasifikasi: readonly BarisKlasifikasi[]): KelompokPerluDicek[] {
  const peta = new Map<AlasanDicek['kode'], Set<number>>()
  for (const k of klasifikasi) {
    if (k.status !== 'perlu_dicek') continue
    for (const a of k.alasan) {
      const set = peta.get(a.kode) ?? new Set<number>()
      set.add(Number(k.renaksi_id))
      peta.set(a.kode, set)
    }
  }
  return [...peta.entries()]
    .map(([kode, ids]) => ({ kode, jumlah: ids.size, renaksi_id: [...ids] }))
    .sort((a, b) => b.jumlah - a.jumlah || a.kode.localeCompare(b.kode))
}

/** Unit yang gagal saja — dasar tombol \"Coba lagi yang gagal\". */
export function unitGagalDariHasil(hasil: readonly HasilUnitBatch[]): string[] {
  return [...new Set(hasil.filter(h => h.status === 'gagal').map(h => h.unit))]
}

/** Gabungkan hasil retry ke hasil lama: baris unit yang dikirim ulang diganti hasil barunya. */
export function gabungHasilBatch(
  lama: readonly HasilUnitBatch[],
  baru: readonly HasilUnitBatch[],
): HasilUnitBatch[] {
  const peta = new Map(lama.map(h => [h.unit, h]))
  for (const h of baru) peta.set(h.unit, h)
  return [...peta.values()]
}
