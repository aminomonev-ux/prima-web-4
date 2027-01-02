// lib/pk/gabung-draf.ts — modul MURNI penggabungan hasil "Buat otomatis Form PK" ke isi form.
// Mode "ganti" mengganti bagian berisi, "tambah" mempertahankan baris lama dan menambah yang belum ada.
// Baris lama yang kuncinya sama tidak ditimpa (nominal/target lama dipertahankan).

import type { AnggaranDraf, LampiranDraf } from './buat-otomatis'
import type { LevelPk } from './tabel-word'

export type ModeTerapan = 'ganti' | 'tambah'

export interface BarisLampiranForm {
  unit_kerja: string
  level: LevelPk
  program: string | null
  kegiatan: string | null
  subkegiatan: string | null
  uraian: string
  indikator: string | null
  target: string | null
  satuan: string | null
  renaksi_id?: number | null
  urutan: number
  _id?: string
}

export interface BarisAnggaranForm {
  unit_kerja: string
  level: LevelPk
  program: string | null
  kegiatan: string | null
  subkegiatan: string | null
  uraian: string
  keterangan_sumber: string
  nominal: number
  urutan: number
  auto_filled_from_blud: boolean
  _id?: string
}

export interface RingkasanGabung {
  lampiranDitambah: number
  lampiranDilewati: number
  lampiranDiganti: boolean
  anggaranDitambah: number
  anggaranDilewati: number
  anggaranDiganti: boolean
}

export interface HasilGabung {
  lampiran: BarisLampiranForm[]
  anggaran: BarisAnggaranForm[]
  ringkasan: RingkasanGabung
}

const kunciTeks = (s: string | null | undefined): string =>
  (s ?? '').replace(/\s+/g, ' ').trim().toLowerCase()

export function kunciLampiranBaris(r: {
  level: LevelPk
  program: string | null
  kegiatan: string | null
  subkegiatan: string | null
  uraian: string
  indikator: string | null
  renaksi_id?: number | null
}): string {
  return [
    r.level, kunciTeks(r.program), kunciTeks(r.kegiatan), kunciTeks(r.subkegiatan),
    kunciTeks(r.uraian), kunciTeks(r.indikator),
    r.renaksi_id != null ? String(r.renaksi_id) : '',
  ].join('|')
}

export function kunciAnggaranBaris(r: {
  level: LevelPk
  program: string | null
  kegiatan: string | null
  subkegiatan: string | null
  uraian: string
  keterangan_sumber: string
}): string {
  return [
    r.level, kunciTeks(r.program), kunciTeks(r.kegiatan), kunciTeks(r.subkegiatan),
    kunciTeks(r.uraian), kunciTeks(r.keterangan_sumber),
  ].join('|')
}

function barisLampiranDraf(l: LampiranDraf, i: number, unit: string, id: string): BarisLampiranForm {
  return {
    unit_kerja: unit, level: l.level, program: l.program, kegiatan: l.kegiatan,
    subkegiatan: l.subkegiatan, uraian: l.uraian, indikator: l.indikator,
    target: l.target, satuan: l.satuan, renaksi_id: l.renaksi_id ?? null,
    urutan: i, _id: id,
  }
}

function barisAnggaranDraf(a: AnggaranDraf, i: number, unit: string, id: string): BarisAnggaranForm {
  return {
    unit_kerja: unit, level: a.level, program: a.program, kegiatan: a.kegiatan,
    subkegiatan: a.subkegiatan, uraian: a.uraian, keterangan_sumber: a.keterangan_sumber,
    nominal: a.nominal, urutan: i, auto_filled_from_blud: a.auto_filled_from_blud, _id: id,
  }
}

export function gabungDrafForm(input: {
  lama: { lampiran: BarisLampiranForm[]; anggaran: BarisAnggaranForm[] }
  baru: { lampiran: readonly LampiranDraf[]; anggaran: readonly AnggaranDraf[] }
  unit: string
  mode: ModeTerapan
  buatId: () => string
}): HasilGabung {
  const { lama, baru, unit, mode, buatId } = input

  let lampiran: BarisLampiranForm[]
  let lampiranDitambah = 0
  let lampiranDilewati = 0
  let lampiranDiganti = false
  if (baru.lampiran.length === 0) {
    lampiran = [...lama.lampiran]
  } else if (mode === 'ganti') {
    lampiran = baru.lampiran.map((l, i) => barisLampiranDraf(l, i, unit, buatId()))
    lampiranDitambah = lampiran.length
    lampiranDiganti = lama.lampiran.length > 0
  } else {
    const dilihat = new Set(lama.lampiran.map(kunciLampiranBaris))
    lampiran = lama.lampiran.map((r, i) => ({
      ...r, unit_kerja: unit || r.unit_kerja, urutan: i, _id: r._id ?? buatId(),
    }))
    for (const l of baru.lampiran) {
      const kunci = kunciLampiranBaris(l)
      if (dilihat.has(kunci)) { lampiranDilewati += 1; continue }
      dilihat.add(kunci)
      lampiran.push(barisLampiranDraf(l, lampiran.length, unit, buatId()))
      lampiranDitambah += 1
    }
  }

  let anggaran: BarisAnggaranForm[]
  let anggaranDitambah = 0
  let anggaranDilewati = 0
  let anggaranDiganti = false
  if (baru.anggaran.length === 0) {
    anggaran = [...lama.anggaran]
  } else if (mode === 'ganti') {
    anggaran = baru.anggaran.map((a, i) => barisAnggaranDraf(a, i, unit, buatId()))
    anggaranDitambah = anggaran.length
    anggaranDiganti = lama.anggaran.length > 0
  } else {
    const dilihat = new Set(lama.anggaran.map(kunciAnggaranBaris))
    anggaran = lama.anggaran.map((r, i) => ({
      ...r, unit_kerja: unit || r.unit_kerja, urutan: i, _id: r._id ?? buatId(),
    }))
    for (const a of baru.anggaran) {
      const kunci = kunciAnggaranBaris(a)
      if (dilihat.has(kunci)) { anggaranDilewati += 1; continue }
      dilihat.add(kunci)
      anggaran.push(barisAnggaranDraf(a, anggaran.length, unit, buatId()))
      anggaranDitambah += 1
    }
  }

  return {
    lampiran,
    anggaran,
    ringkasan: {
      lampiranDitambah, lampiranDilewati, lampiranDiganti,
      anggaranDitambah, anggaranDilewati, anggaranDiganti,
    },
  }
}
