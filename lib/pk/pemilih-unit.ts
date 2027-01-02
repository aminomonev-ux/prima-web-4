// lib/pk/pemilih-unit.ts — modul MURNI pencarian, filter, dan pohon unit Pihak Pertama.

export interface UnitPemilih {
  nama_unit: string
  level: string
  atasan_default: string | null
  active: boolean
  selectable_as_pertama: boolean
  urutan?: number | null
}

export interface SimpulUnit {
  unit: UnitPemilih
  anak: SimpulUnit[]
}

export const normalUnit = (s: string | null | undefined): string =>
  (s ?? '').toLowerCase().replace(/\s+/g, '').trim()

/** Hanya unit aktif-selectable yang lolos pencarian (tanpa beda huruf/spasi) dan filter level. */
export function saringUnit(
  units: readonly UnitPemilih[],
  filter: { cari?: string; level?: string | null } = {},
): UnitPemilih[] {
  const cari = normalUnit(filter.cari)
  const level = filter.level || null
  return units.filter(u =>
    u.active && u.selectable_as_pertama
    && (!cari || normalUnit(u.nama_unit).includes(cari))
    && (!level || u.level === level))
}

/** Pohon mengikuti atasan_default; unit tanpa atasan (atau atasan di luar daftar) jadi akar. */
export function susunPohonUnit(units: readonly UnitPemilih[]): SimpulUnit[] {
  const sah = units.filter(u => u.active && u.selectable_as_pertama)
  const urut = (a: UnitPemilih, b: UnitPemilih) =>
    Number(a.urutan ?? 0) - Number(b.urutan ?? 0) || a.nama_unit.localeCompare(b.nama_unit, 'id')
  const peta = new Map<string, SimpulUnit>()
  for (const u of sah) peta.set(u.nama_unit, { unit: u, anak: [] })
  const akar: SimpulUnit[] = []
  for (const u of sah) {
    const simpul = peta.get(u.nama_unit)!
    const atasan = u.atasan_default ? peta.get(u.atasan_default) : undefined
    if (!atasan || atasan.unit.nama_unit === u.nama_unit) akar.push(simpul)
    else atasan.anak.push(simpul)
  }
  const rapikan = (daftar: SimpulUnit[]): SimpulUnit[] => {
    daftar.sort((a, b) => urut(a.unit, b.unit))
    for (const s of daftar) s.anak = rapikan(s.anak)
    return daftar
  }
  return rapikan(akar)
}

/** Unit terakhir dari sessionStorage hanya dipulihkan bila masih aktif-selectable. */
export function unitTerakhirSah(
  nama: string | null | undefined,
  units: readonly UnitPemilih[],
): boolean {
  if (!nama) return false
  return units.some(u => u.nama_unit === nama && u.active && u.selectable_as_pertama)
}
