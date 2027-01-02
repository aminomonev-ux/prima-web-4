// lib/pk/asal-buat-otomatis.ts — modul MURNI ringkasan keputusan \"Buat otomatis\" untuk audit Simpan.
// Metadata klien hanya keterangan keputusan; tidak pernah dipakai untuk otorisasi.

export interface AsalBuatOtomatis {
  unit: string
  mode: 'otomatis' | 'manual' | 'banyak'
  blud?: { mode?: string; sumber?: 'dpa' | 'pergeseran' | null; versi?: string | null }
  entitas?: string[]
  ikut_perlu_dicek?: number[]
  dilewati?: string[]
  sidik_sumber?: string
  pratinjau_pada?: string
}

const BATAS_DETAIL = 900
const bersihkan = (s: string): string => s.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim()
const daftar = (xs: readonly (string | number)[], maks = 8): string => {
  const potong = xs.slice(0, maks).map(x => bersihkan(String(x)).slice(0, 60))
  return potong.join(',') + (xs.length > maks ? `,+${xs.length - maks}` : '')
}

/** Satu baris audit tanpa PII/token; daftar panjang dipotong dengan penanda +N. */
export function ringkasAsalBuatOtomatis(asal: AsalBuatOtomatis): string {
  const bagian: string[] = [
    `unit=${bersihkan(asal.unit).slice(0, 120)}`,
    `mode=${asal.mode}`,
  ]
  if (asal.blud) {
    bagian.push(`BLUD=${asal.blud.mode ?? '-'}${asal.blud.sumber ? `:${asal.blud.sumber}` : ''}@${asal.blud.versi ?? '-'}`)
  }
  if (asal.entitas?.length) bagian.push(`entitas=${asal.entitas.length} (${daftar(asal.entitas, 5)})`)
  if (asal.ikut_perlu_dicek?.length) bagian.push(`perlu dicek dicentang=${asal.ikut_perlu_dicek.length} (${daftar(asal.ikut_perlu_dicek, 5)})`)
  if (asal.dilewati?.length) bagian.push(`dilewati=${asal.dilewati.length} (${daftar(asal.dilewati, 5)})`)
  if (asal.pratinjau_pada) bagian.push(`pratinjau=${bersihkan(asal.pratinjau_pada).slice(0, 40)}`)
  if (asal.sidik_sumber) bagian.push(`sidik=${bersihkan(asal.sidik_sumber).slice(0, 32)}`)
  return `Buat otomatis diterapkan ${bagian.join('; ')}`.slice(0, BATAS_DETAIL)
}
