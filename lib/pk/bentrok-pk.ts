// lib/pk/bentrok-pk.ts — modul MURNI pendeteksi bentrok anggaran/renaksi antar-PK setahun.
// Bentrok hanya peringatan: tidak memblokir Terapkan/Simpan dan tidak mengubah dokumen lain.

import type { AnggaranDraf, DrafBuatOtomatis } from './buat-otomatis'

export const BATAS_BENTROK_PK = 50

export interface DokumenLainPk {
  id: number
  unit_pertama: string
  status: 'DRAFT' | 'FINAL'
  jenis_pk: string
  lampiran: Array<{ renaksi_id: number | null; uraian?: string | null }>
  anggaran: Array<{
    level: string
    program: string | null
    kegiatan: string | null
    subkegiatan: string | null
    uraian: string
    auto_filled_from_blud: boolean
    keterangan_sumber: string
  }>
}

export type JenisBentrokPk = 'pasti' | 'kemungkinan' | 'info_blud'

export interface BentrokPkItem {
  jenis: JenisBentrokPk
  unit: string
  dokumen_id: number
  status: string
  entitas: string
  dasar: string
}

export interface HasilBentrokPk {
  bentrok: BentrokPkItem[]
  total: number
  sisa: number
}

const kunciStruktur = (r: {
  level: string; program: string | null; kegiatan: string | null; subkegiatan: string | null
}): string => [r.level, r.program ?? '', r.kegiatan ?? '', r.subkegiatan ?? '']
  .map(s => s.replace(/\s+/g, ' ').trim().toLowerCase()).join('|')

export function cariBentrokPk(input: {
  draf: Pick<DrafBuatOtomatis, 'lampiran' | 'anggaran'>
  dokumen_lain: readonly DokumenLainPk[]
}): HasilBentrokPk {
  const semua: BentrokPkItem[] = []
  const dilihat = new Set<string>()
  const tambah = (item: BentrokPkItem) => {
    const kunci = [item.jenis, item.unit, item.dokumen_id, item.entitas].join('\u0000')
    if (dilihat.has(kunci)) return
    dilihat.add(kunci)
    semua.push(item)
  }

  const renaksiDraf = new Map<number, string>()
  for (const l of input.draf.lampiran) {
    if (l.renaksi_id != null) renaksiDraf.set(Number(l.renaksi_id), l.uraian)
  }
  const anggaranNonBlud = input.draf.anggaran
    .filter((a: AnggaranDraf) => !a.auto_filled_from_blud)
  const anggaranBlud = input.draf.anggaran
    .filter((a: AnggaranDraf) => a.auto_filled_from_blud)

  for (const dok of input.dokumen_lain) {
    for (const l of dok.lampiran) {
      if (l.renaksi_id == null) continue
      const uraianDraf = renaksiDraf.get(Number(l.renaksi_id))
      if (uraianDraf == null) continue
      tambah({
        jenis: 'pasti', unit: dok.unit_pertama, dokumen_id: dok.id, status: dok.status,
        entitas: uraianDraf || l.uraian || `Renaksi #${l.renaksi_id}`,
        dasar: `renaksi_id ${l.renaksi_id} sudah dipakai PK unit lain`,
      })
    }
    for (const a of dok.anggaran) {
      if (!a.auto_filled_from_blud) {
        const cocok = anggaranNonBlud.find(d => kunciStruktur(d) === kunciStruktur(a))
        if (cocok) {
          tambah({
            jenis: 'kemungkinan', unit: dok.unit_pertama, dokumen_id: dok.id, status: dok.status,
            entitas: cocok.uraian,
            dasar: `entitas non-BLUD sama dengan baris ${a.uraian} (${a.keterangan_sumber}) di PK unit lain`,
          })
        }
      } else {
        const cocok = anggaranBlud.find(d => kunciStruktur(d) === kunciStruktur(a))
        if (cocok) {
          tambah({
            jenis: 'info_blud', unit: dok.unit_pertama, dokumen_id: dok.id, status: dok.status,
            entitas: cocok.uraian,
            dasar: 'entitas BLUD ini juga dipakai PK unit lain (porsi DPA/Pergeseran masing-masing unit)',
          })
        }
      }
    }
  }

  return {
    bentrok: semua.slice(0, BATAS_BENTROK_PK),
    total: semua.length,
    sisa: Math.max(0, semua.length - BATAS_BENTROK_PK),
  }
}
