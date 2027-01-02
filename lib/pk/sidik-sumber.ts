// lib/pk/sidik-sumber.ts — sidik deterministik data sumber Buat otomatis (server-only, node:crypto).
// Urutan baca DB tidak boleh mengubah sidik; sidik bukan rahasia dan tidak untuk otorisasi.

import { createHash } from 'node:crypto'

const urutKunci = (x: unknown): unknown => {
  if (Array.isArray(x)) return x.map(urutKunci)
  if (x && typeof x === 'object') {
    const o = x as Record<string, unknown>
    return Object.keys(o).sort().reduce<Record<string, unknown>>((acc, k) => { acc[k] = urutKunci(o[k]); return acc }, {})
  }
  return x
}

const stabil = (x: unknown): string => {
  if (x == null) return 'null'
  if (Array.isArray(x)) return `[${x.map(stabil).join(',')}]`
  if (typeof x === 'object') {
    const o = x as Record<string, unknown>
    return `{${Object.keys(o).sort().map(k => `${JSON.stringify(k)}:${stabil(o[k])}`).join(',')}}`
  }
  return JSON.stringify(x)
}

export interface BahanSidikSumber {
  tahun: number
  jenis_pk: string
  unit: string
  units: readonly unknown[]
  masterProgram: readonly unknown[]
  masterSasaran: readonly unknown[]
  pjMaster: readonly unknown[]
  pejabat: readonly unknown[]
  renaksi: readonly unknown[]
  tersedia: readonly unknown[]
  pagu: unknown
}

/** Checksum stabil dari data yang memengaruhi draf pratinjau/batch. */
export function hitungSidikSumber(bahan: BahanSidikSumber): string {
  const kanonik = {
    tahun: bahan.tahun,
    jenis_pk: bahan.jenis_pk,
    unit: bahan.unit,
    units: bahan.units.map(x => stabil(urutKunci(x))).sort(),
    masterProgram: bahan.masterProgram.map(x => stabil(urutKunci(x))).sort(),
    masterSasaran: bahan.masterSasaran.map(x => stabil(urutKunci(x))).sort(),
    pjMaster: bahan.pjMaster.map(x => stabil(urutKunci(x))).sort(),
    pejabat: bahan.pejabat.map(x => stabil(urutKunci(x))).sort(),
    renaksi: bahan.renaksi.map(x => stabil(urutKunci(x))).sort(),
    tersedia: bahan.tersedia.map(x => stabil(urutKunci(x))).sort(),
    pagu: urutKunci(bahan.pagu),
  }
  return createHash('sha256').update(stabil(kanonik)).digest('hex').slice(0, 32)
}
