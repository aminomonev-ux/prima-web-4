// lib/pk/kesiapan.ts — modul MURNI ringkasan "Kesiapan Buat otomatis" per unit.
// Dipakai panel kesiapan (GET /api/perjanjian-kinerja/buat-otomatis/kesiapan) dan uji.
// Angka dihitung dari klasifikasi + draf yang sama dengan pratinjau/batch.

import type { AlasanDicek, BarisKlasifikasi } from './buat-otomatis'
import type { SumberBlud } from './nominal-blud'
import type { LevelPk } from './tabel-word'

/** Batas jumlah unit yang dihitung panel kesiapan sekali permintaan. */
export const BATAS_UNIT_KESIAPAN = 200

export type StatusKesiapanUnit = 'siap' | 'ada_catatan' | 'sudah_ada' | 'perlu_data'

export interface AlasanUtamaKesiapan {
  kode: AlasanDicek['kode']
  jumlah: number
}

export interface BludKesiapanUnit {
  status: string
  total: number
  sumber: SumberBlud | null
  versi: string | null
}

export interface RingkasanKesiapanUnit {
  status: StatusKesiapanUnit
  cocok: number
  perlu_dicek: number
  tanpa_pj: number
  bukan_wilayah: number
  alasan_utama: AlasanUtamaKesiapan[]
  master_cocok: boolean
  dokumen_id?: number
}

export interface KesiapanUnit extends RingkasanKesiapanUnit {
  unit: string
  level: LevelPk
  pejabat_pertama_lengkap: boolean
  pejabat_kedua_lengkap: boolean
  jumlah_lampiran: number
  jumlah_dilewati: number
  blud: BludKesiapanUnit
}

export interface KesiapanBuatOtomatis {
  tahun: number
  jenis_pk: 'MURNI' | 'PERUBAHAN'
  dihitung_pada: string
  master: { program: boolean; sasaran: boolean }
  total_unit: number
  unit: KesiapanUnit[]
}

export function ringkasKesiapanUnit(input: {
  klasifikasi: readonly BarisKlasifikasi[]
  dokumen_id?: number
  master_lengkap: boolean
  pejabat_pertama_lengkap: boolean
  pejabat_kedua_lengkap: boolean
  master_cocok: boolean
  jumlah_lampiran: number
  jumlah_dilewati: number
  ada_peringatan: boolean
}): RingkasanKesiapanUnit {
  let cocok = 0
  let perluDicek = 0
  let tanpaPj = 0
  let bukanWilayah = 0
  const hitungAlasan = new Map<AlasanDicek['kode'], number>()
  for (const k of input.klasifikasi) {
    if (k.status === 'cocok') cocok += 1
    else if (k.status === 'perlu_dicek') perluDicek += 1
    else if (k.status === 'tanpa_pj') tanpaPj += 1
    else if (k.status === 'bukan_wilayah') bukanWilayah += 1
    for (const a of k.alasan) hitungAlasan.set(a.kode, (hitungAlasan.get(a.kode) ?? 0) + 1)
  }
  const alasanUtama = [...hitungAlasan.entries()]
    .map(([kode, jumlah]) => ({ kode, jumlah }))
    .sort((a, b) => b.jumlah - a.jumlah || a.kode.localeCompare(b.kode))

  let status: StatusKesiapanUnit
  if (input.dokumen_id != null) status = 'sudah_ada'
  else if (!input.master_lengkap || !input.pejabat_pertama_lengkap
    || !input.pejabat_kedua_lengkap || input.jumlah_lampiran === 0) status = 'perlu_data'
  else if (perluDicek > 0 || input.jumlah_dilewati > 0 || input.ada_peringatan) status = 'ada_catatan'
  else status = 'siap'

  return {
    status, cocok, perlu_dicek: perluDicek, tanpa_pj: tanpaPj, bukan_wilayah: bukanWilayah,
    alasan_utama: alasanUtama, master_cocok: input.master_cocok,
    ...(input.dokumen_id != null ? { dokumen_id: input.dokumen_id } : {}),
  }
}
