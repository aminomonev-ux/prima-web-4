// lib/renaksi/pj.ts — Master PJ global dan warisan tag PJ Renaksi. MURNI, aman-klien.
// Konsep: docs/konsep/pk/CONCEPT-pk-buat-otomatis-pj.md §2–§3.

export interface PjMaster {
  id: number
  nama: string
  jabatan: string
  unit_kerja: string
  nip: string | null
  blud_pj_label: string | null
  active: boolean
}

export interface PjInput {
  id?: number
  nama: string
  jabatan: string
  unit_kerja: string
  nip?: string | null
  blud_pj_label?: string | null
  active: boolean
}

export type PjLevel = 'tujuan' | 'sasaran' | 'program' | 'kegiatan' | 'sub-kegiatan'

export interface BarisPjHierarki {
  id: number
  level: PjLevel
  program: string
  kegiatan: string | null
  sub_kegiatan: string | null
  tujuan?: string | null
  sasaran?: string | null
  induk_indikator_id: number | null
  pj_id: number | null
  /** Teks outcome Renaksi — dipakai pencocokan entitas dengan Master Sasaran PK. */
  outcome_program?: string | null
  outcome_kegiatan?: string | null
  outcome_sub_kegiatan?: string | null
}

export interface PjEfektif {
  pj_id: number | null
  asal: 'sendiri' | 'warisan' | 'tidak_ada' | 'konflik'
  dari: { level: PjLevel; nama: string } | null
  kandidat: number[]
}

const TINGKAT: Record<PjLevel, number> = {
  tujuan: 0, sasaran: 1, program: 2, kegiatan: 3, 'sub-kegiatan': 4,
}

const namaEntitas = (r: BarisPjHierarki): string =>
  r.level === 'kegiatan' ? (r.kegiatan ?? r.program)
  : r.level === 'sub-kegiatan' ? (r.sub_kegiatan ?? r.program)
  : r.program

const samaTeks = (a: string | null | undefined, b: string | null | undefined): boolean =>
  (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase() && (a ?? '').trim() !== ''

function leluhurEntitas(baris: BarisPjHierarki, rows: readonly BarisPjHierarki[]): BarisPjHierarki[] {
  const id = baris.id
  const beda = (r: BarisPjHierarki) => r.id !== id
  switch (baris.level) {
    case 'sasaran':
      if (!baris.tujuan?.trim()) return []
      return rows.filter(r => beda(r) && r.level === 'tujuan' && samaTeks(r.program, baris.tujuan))
    case 'program':
      if (!baris.sasaran?.trim()) return []
      return rows.filter(r => beda(r) && r.level === 'sasaran' && samaTeks(r.program, baris.sasaran))
    case 'kegiatan':
      return rows.filter(r => beda(r) && r.level === 'program' && samaTeks(r.program, baris.program))
    case 'sub-kegiatan':
      return rows.filter(r =>
        beda(r) && r.level === 'kegiatan'
        && samaTeks(r.program, baris.program)
        && samaTeks(r.kegiatan, baris.kegiatan))
    default:
      return []
  }
}

export function pjEfektifBaris(baris: BarisPjHierarki, rows: readonly BarisPjHierarki[]): PjEfektif {
  if (baris.pj_id != null) {
    return { pj_id: baris.pj_id, asal: 'sendiri', dari: null, kandidat: [baris.pj_id] }
  }
  let kini = baris
  const dilihat = new Set<number>([baris.id])
  while (TINGKAT[kini.level] > 0) {
    let leluhur = leluhurEntitas(kini, rows)
    if (leluhur.length === 0) break
    if (kini === baris && baris.induk_indikator_id != null) {
      const tertaut = leluhur.find(r => r.id === baris.induk_indikator_id)
      if (tertaut) leluhur = [tertaut]
    }
    const kandidat = [...new Set(leluhur.map(r => r.pj_id).filter((n): n is number => n != null))]
    const entitas = { level: leluhur[0].level, nama: namaEntitas(leluhur[0]) }
    if (kandidat.length > 1) {
      // Data lama tanpa tautan induk: beberapa baris kegiatan bernama sama bisa punya PJ
      // berbeda. Sub-kegiatan mengikuti kegiatan terdekat sebelum barisnya (urutan id).
      if (kini.level === 'sub-kegiatan') {
        const dekat = leluhur.filter(r => r.id < kini.id).sort((a, b) => b.id - a.id)[0]
        if (dekat?.pj_id != null) {
          return {
            pj_id: dekat.pj_id, asal: 'warisan',
            dari: { level: dekat.level, nama: namaEntitas(dekat) }, kandidat: [dekat.pj_id],
          }
        }
      }
      return { pj_id: null, asal: 'konflik', dari: entitas, kandidat: kandidat.sort((a, b) => a - b) }
    }
    if (kandidat.length === 1) {
      return { pj_id: kandidat[0], asal: 'warisan', dari: entitas, kandidat }
    }
    const naik = leluhur.find(r => !dilihat.has(r.id))
    if (!naik) break
    dilihat.add(naik.id)
    kini = naik
  }
  return { pj_id: null, asal: 'tidak_ada', dari: null, kandidat: [] }
}

const rapikan = (s: string | null | undefined): string => (s ?? '').trim().toLowerCase()
const rapikanNip = (s: string | null | undefined): string => {
  const angka = (s ?? '').replace(/\D/g, '')
  return angka || rapikan(s)
}

/** "Plt. Wadir Pelayanan" dan "Wadir Pelayanan" adalah unit yang sama untuk pencocokan PJ. */
export function namaUnitDasar(nama: string | null | undefined): string {
  const s = (nama ?? '').replace(/\s+/g, ' ').trim()
  const tanpa = s.replace(/^(?:\s*(?:plt|plh|pjs)\.?\s+)+/i, '').trim()
  return tanpa || s
}

export function kunciUnit(nama: string | null | undefined): string {
  return namaUnitDasar(nama).toLowerCase()
}

export function cariDuplikatPj(kandidat: PjInput, daftar: readonly PjMaster[]): string[] {
  const alasan: string[] = []
  const identitasLengkap = rapikan(kandidat.nama) !== ''
    && rapikan(kandidat.jabatan) !== '' && rapikan(kandidat.unit_kerja) !== ''
  for (const x of daftar) {
    if (kandidat.id != null && x.id === kandidat.id) continue
    if (identitasLengkap
      && rapikan(kandidat.nama) === rapikan(x.nama)
      && rapikan(kandidat.jabatan) === rapikan(x.jabatan)
      && rapikan(kandidat.unit_kerja) === rapikan(x.unit_kerja)) {
      alasan.push(`Nama, jabatan, dan unit sudah ada (ID ${x.id}).`)
    }
    // Satu orang boleh memegang beberapa jabatan (rangkap/plt), jadi NIP sama hanya
    // dianggap duplikat bila jabatan sekaligus unit kerjanya sama.
    const nipBaru = rapikanNip(kandidat.nip)
    if (nipBaru && nipBaru === rapikanNip(x.nip)
      && rapikan(kandidat.jabatan) === rapikan(x.jabatan)
      && rapikan(kandidat.unit_kerja) === rapikan(x.unit_kerja)) {
      alasan.push(`NIP sudah terdaftar pada jabatan dan unit yang sama (ID ${x.id}).`)
    }
  }
  return [...new Set(alasan)]
}

export interface UnitPjRingkas {
  nama_unit: string
  level: 'program' | 'kegiatan' | 'subkegiatan'
  active: boolean
}

const TINGKAT_UNIT: Record<UnitPjRingkas['level'], number> = {
  program: 2, kegiatan: 3, subkegiatan: 4,
}

export function peringatanTagPj(
  levelBaris: PjLevel,
  pj: PjMaster,
  units: readonly UnitPjRingkas[],
  mappingBlud: readonly { unit_pk: string; blud_pj_label: string }[],
): string[] {
  const out: string[] = []
  if (!pj.active) out.push(`PJ "${pj.nama}" nonaktif.`)
  const unit = units.find(u => kunciUnit(u.nama_unit) === kunciUnit(pj.unit_kerja))
  if (!unit) {
    out.push(`Unit PJ "${pj.unit_kerja}" tidak ada di Master Unit Kerja.`)
  } else {
    if (!unit.active) out.push(`Unit PJ "${pj.unit_kerja}" nonaktif.`)
    if (TINGKAT_UNIT[unit.level] > TINGKAT[levelBaris]) {
      out.push(`Unit PJ "${pj.unit_kerja}" (${unit.level}) lebih dalam daripada level baris ${levelBaris}.`)
    }
  }
  const label = rapikan(pj.blud_pj_label)
  if (label) {
    const mapped = mappingBlud.some(m => kunciUnit(m.unit_pk) === kunciUnit(pj.unit_kerja) && rapikan(m.blud_pj_label) === label)
    if (!mapped) out.push(`Label BLUD "${pj.blud_pj_label}" tidak ada di peta BLUD unit "${pj.unit_kerja}".`)
  }
  return out
}

export function labelPj(pj: Pick<PjMaster, 'nama' | 'jabatan' | 'unit_kerja'>): string {
  return `${pj.nama} — ${pj.jabatan} (${pj.unit_kerja})`
}

export interface PjTampil {
  pj_id: number | null;
  nama: string | null;
  asal: PjEfektif['asal'];
}

/** PJ efektif tiap baris (tag sendiri atau warisan leluhur) untuk kolom tampilan & cetak. */
export function petaPjEfektif(
  rows: readonly BarisPjHierarki[],
  daftar: readonly Pick<PjMaster, 'id' | 'nama'>[],
): Map<number, PjTampil> {
  const namaById = new Map(daftar.map(p => [p.id, p.nama]));
  const out = new Map<number, PjTampil>();
  for (const r of rows) {
    const ef = pjEfektifBaris(r, rows);
    out.set(r.id, {
      pj_id: ef.pj_id,
      nama: ef.pj_id != null ? (namaById.get(ef.pj_id) ?? `PJ #${ef.pj_id}`) : null,
      asal: ef.asal,
    });
  }
  return out;
}

export interface PejabatPjRingkas {
  nama: string
  nip: string | null
  unit_kerja: string
  tahun?: string | number | null
}

export interface HasilCocokPejabatPj {
  unit_kerja: string
  dasar: 'nip' | 'nama'
}

const kunciNipOrang = (s: string | null | undefined): string => (s ?? '').replace(/\D/g, '')
const kunciNamaOrang = (s: string | null | undefined): string =>
  (s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim()

function pilihUnitPejabat(
  cocok: readonly PejabatPjRingkas[],
  unitNames?: readonly string[],
): string | null {
  const kanonik = (unit: string): string | null => {
    const u = unit.trim()
    if (!u) return null
    if (!unitNames) return u
    const k = kunciUnit(u)
    return unitNames.find(n => kunciUnit(n) === k) ?? null
  }
  const sebaran = new Map<string, string>()
  let tahunTerbaru = ''
  let terbaru = new Map<string, string>()
  for (const p of cocok) {
    const unit = kanonik(p.unit_kerja)
    if (!unit) continue
    const k = kunciUnit(unit)
    sebaran.set(k, unit)
    const t = String(p.tahun ?? '')
    if (t > tahunTerbaru) {
      tahunTerbaru = t
      terbaru = new Map([[k, unit]])
    } else if (t === tahunTerbaru) {
      terbaru.set(k, unit)
    }
  }
  if (sebaran.size === 1) return [...sebaran.values()][0]
  if (sebaran.size === 0) return null
  return terbaru.size === 1 ? [...terbaru.values()][0] : null
}

/** Fallback identitas: cocokkan NIP lalu nama PJ ke pejabat per tahun. Bukan pengganti unit kerja. */
export function cocokPejabatPj(
  pj: { nama: string; nip?: string | null },
  pejabat: readonly PejabatPjRingkas[],
  unitNames?: readonly string[],
): HasilCocokPejabatPj | null {
  const nip = kunciNipOrang(pj.nip)
  if (nip) {
    const unit = pilihUnitPejabat(pejabat.filter(p => kunciNipOrang(p.nip) === nip), unitNames)
    if (unit) return { unit_kerja: unit, dasar: 'nip' }
  }
  const nama = kunciNamaOrang(pj.nama)
  if (!nama) return null
  const unit = pilihUnitPejabat(pejabat.filter(p => kunciNamaOrang(p.nama) === nama), unitNames)
  return unit ? { unit_kerja: unit, dasar: 'nama' } : null
}