// lib/kinerja/banding-pendapatan.ts — berapa bulan Pendapatan/CRR di layar yang belum tersimpan.
//
// Tab Pendapatan & CRR menyimpan state di komponennya sendiri dan menulis lewat tombol
// Simpan Pendapatan / Simpan CRR. Import Excel dan tombol Target Perubahan juga berhenti di
// FORM. Pembanding ini dipakai tab itu untuk melapor ke penjaga shell E-Anggaran.
// MURNI — hanya mengimpor modul murni lain.

import { sen } from './banding-realisasi'

export interface BarisPendapatanBanding {
  target?:           number | string | null
  target_perubahan?: number | string | null
  realisasi?:        number | string | null
}

export interface BarisCrrBanding {
  belanja_blud?:   number | string | null
  belanja_daerah?: number | string | null
}

/** null/undefined/'' = belum ada Target Perubahan; angka 0 yang sah beda dari "belum ada". */
const opsionalSen = (v: unknown): number | null =>
  v === null || v === undefined || v === '' ? null : sen(v)

/** Jumlah bulan (0–11) yang Target murni / Target Perubahan / Realisasi-nya beda dari tersimpan. */
export function jumlahPendapatanBerubah(
  dasar: readonly BarisPendapatanBanding[],
  layar: readonly BarisPendapatanBanding[],
): number {
  let n = 0
  for (let i = 0; i < 12; i++) {
    const a = dasar[i], b = layar[i]
    if (!a && !b) continue
    if (
      sen(a?.target) !== sen(b?.target)
      || sen(a?.realisasi) !== sen(b?.realisasi)
      || opsionalSen(a?.target_perubahan) !== opsionalSen(b?.target_perubahan)
    ) n++
  }
  return n
}

/** Jumlah bulan (0–11) yang Belanja BLUD / Belanja Daerah-nya beda dari tersimpan. */
export function jumlahCrrBerubah(
  dasar: readonly BarisCrrBanding[],
  layar: readonly BarisCrrBanding[],
): number {
  let n = 0
  for (let i = 0; i < 12; i++) {
    const a = dasar[i], b = layar[i]
    if (!a && !b) continue
    if (sen(a?.belanja_blud) !== sen(b?.belanja_blud) || sen(a?.belanja_daerah) !== sen(b?.belanja_daerah)) n++
  }
  return n
}
