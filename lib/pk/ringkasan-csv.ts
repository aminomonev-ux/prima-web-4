// lib/pk/ringkasan-csv.ts — modul MURNI pembentuk CSV ringkasan hasil batch Buat otomatis.
// Aman dari formula injection (awalan apostrof) dan tidak memuat data sensitif.

import type { HasilUnitBatch } from './buat-otomatis'

export const KOLOM_CSV_RINGKASAN = [
  'tahun', 'jenis_pk', 'unit', 'status', 'dokumen_id',
  'jumlah_lampiran', 'jumlah_anggaran', 'jumlah_dilewati', 'pesan', 'waktu_proses',
] as const

/** Satu sel CSV: CR/LF jadi spasi, formula injection diberi apostrof, kutip ganda digandakan. */
export function selCsvAman(nilai: unknown): string {
  let s = nilai == null ? '' : String(nilai)
  s = s.replace(/[\r\n]+/g, ' ').trim()
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  if (/[",;]/.test(s)) s = `"${s.replace(/"/g, '""')}"`
  return s
}

export function bentukCsvRingkasanBatch(input: {
  tahun: string | number
  jenis_pk: string
  hasil: readonly HasilUnitBatch[]
  waktu_proses?: string
}): string {
  const baris: string[] = [KOLOM_CSV_RINGKASAN.join(',')]
  for (const h of input.hasil) {
    baris.push([
      input.tahun, input.jenis_pk, h.unit, h.status,
      h.dokumen_id ?? '', h.jumlah_lampiran ?? '', h.jumlah_anggaran ?? '',
      h.jumlah_dilewati ?? '', h.message ?? '', input.waktu_proses ?? '',
    ].map(selCsvAman).join(','))
  }
  return '\uFEFF' + baris.join('\r\n') + '\r\n'
}

export function namaBerkasCsv(tahun: string | number, jenisPk: string): string {
  const aman = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, '')
  return `ringkasan-buat-otomatis-${aman(String(tahun))}-${aman(jenisPk)}.csv`
}
