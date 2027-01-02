// lib/pk/buat-otomatis.ts — modul MURNI "Buat otomatis Form PK" dari Renaksi + Master PJ.
//
// Konsep: docs/konsep/pk/CONCEPT-pk-buat-otomatis-pj.md §5. Di sini tidak ada koneksi DB:
// klasifikasi baris Renaksi menurut PJ efektif + unit kerja, lalu draf lampiran & anggaran.
// Server mengisi PratinjauBuatOtomatis (Task 7); layar memakai susunDrafPk ulang saat centang
// atau penerima BLUD berubah.

import {
  cocokPejabatPj, kunciUnit, namaUnitDasar, pjEfektifBaris,
  type BarisPjHierarki, type PjMaster, type PejabatPjRingkas,
} from '@/lib/renaksi/pj'
import { jumlahPerSumber, paguSendiri, type BarisPagu, type Pagu, type RincianPagu } from '@/lib/renaksi/pagu'
import {
  pilihanSasaran, sidikLampiran, sisipLampiran,
  type BarisMasterSasaran, type PilihanSasaran,
} from './pilihan-sasaran'
import type { BarisLampiranSumber } from './banding-lampiran'
import type { BarisProgramPk, BarisSasaranPk } from './selaras-renaksi'
import type { LevelPk } from './tabel-word'
import type { SumberBlud, VersiBlud } from './nominal-blud'
import { kunciSumber, LABEL_TANPA_SUMBER, rapikanSumber } from '@/lib/renaksi/pagu'
import { rapikanNamaEntitas } from '@/lib/shared/nama-resmi'
import type { HasilBentrokPk } from './bentrok-pk'

export { kunciUnit, namaUnitDasar }

export type StatusKlasifikasi = 'cocok' | 'tanpa_pj' | 'bukan_wilayah' | 'perlu_dicek'

export interface AlasanDicek {
  kode: 'beda_cabang' | 'level_lebih_dalam' | 'konflik_leluhur' | 'pj_nonaktif' | 'entitas_hilang'
  pesan: string
}

export interface BarisKlasifikasi {
  renaksi_id: number
  entitas_key: string
  level: BarisPjHierarki['level']
  level_pk: LevelPk | null
  nama: string
  pj_id: number | null
  unit_pj: string | null
  status: StatusKlasifikasi
  alasan: AlasanDicek[]
  milik_subunit: string | null
}

export interface BarisPkSumber {
  id: number
  level: BarisPagu['level']
  program: string
  kegiatan?: string | null
  sub_kegiatan?: string | null
  tujuan?: string | null
  sasaran?: string | null
  induk_indikator_id?: number | null
  anggaran_nominal?: number | null
  pagu_rincian?: RincianPagu[] | null
  outcome_program?: string | null
  outcome_kegiatan?: string | null
  outcome_sub_kegiatan?: string | null
  indikator?: string | null
  satuan?: string | null
  target_tahunan?: string | number | null
}

export interface PratinjauBuatOtomatis {
  tahun: number
  unit: string
  level: LevelPk
  jenis_pk: 'MURNI' | 'PERUBAHAN'
  header: {
    unit_kedua: string
    nama_pertama: string
    jabatan_pertama: string
    pangkat_pertama: string
    nip_pertama: string
    nama_kedua: string
    jabatan_kedua: string
    pangkat_kedua: string
    nip_kedua: string
  }
  klasifikasi: BarisKlasifikasi[]
  renaksi: readonly BarisPkSumber[]
  masterProgram: readonly BarisProgramPk[]
  masterSasaran: readonly BarisSasaranPk[]
  blud: {
    status: 'OK' | 'BELUM_DIPETAKAN' | 'VERSI_TIDAK_ADA' | 'UNIT_TIDAK_DIKENAL'
    total: number
    sumber: SumberBlud | null
    versi: string | null
    perubahan_ke: number | null
    label: string
    tersedia: VersiBlud[]
  }
  penerimaBludBawaan: string | null
  peringatan: string[]
  /** Id baris Renaksi yang PJ efektifnya di wilayah unit terpilih (sendiri/bawahan). */
  barisMilikUnit?: readonly number[]
  /** Id sub-kegiatan yang PJ efektifnya bentrok atau tidak ada (dipakai untuk peringatan pagu). */
  subPjTidakJelas?: readonly number[]
  /** Peringatan bentrok dengan PK lain setahun (tidak memblokir). */
  bentrok?: HasilBentrokPk
  /** Sidik data sumber saat pratinjau dibuat; dikirim balik saat Simpan untuk deteksi data basi. */
  sidik_sumber?: string
  /** Waktu pratinjau dibuat (label WIB). */
  pratinjau_pada?: string
}

/** Batas unit sekali buat otomatis banyak Pihak Pertama. */
export const BATAS_UNIT_BATCH = 100
/** Ukuran potongan unit dari layar (progres bertahap); server tetap menerima hingga BATAS_UNIT_BATCH. */
export const POTONGAN_UNIT_BATCH = 20
/** Kuota unit per menit per pengguna untuk endpoint batch. */
export const BATAS_UNIT_PER_MENIT_BATCH = 300

export type StatusUnitBatch = 'dibuat' | 'sudah_ada' | 'dilewati' | 'gagal'

export interface HasilUnitBatch {
  unit: string
  status: StatusUnitBatch
  dokumen_id?: number
  message: string
  jumlah_lampiran?: number
  jumlah_anggaran?: number
  jumlah_dilewati?: number
  peringatan?: string[]
}

export interface RingkasanBatch {
  dibuat: number
  sudah_ada: number
  dilewati: number
  gagal: number
}

export function ringkasBatch(hasil: readonly HasilUnitBatch[]): RingkasanBatch {
  const out: RingkasanBatch = { dibuat: 0, sudah_ada: 0, dilewati: 0, gagal: 0 }
  for (const h of hasil) out[h.status] += 1
  return out
}

export type LampiranDraf = BarisLampiranSumber

export interface RincianAnggaran {
  /** Id baris Renaksi sub-kegiatan sumber pagu (null bila bukan baris Renaksi). */
  renaksi_id: number | null
  /** Nama sub-kegiatan / entitas sumber. */
  uraian: string
  sumber: string
  pagu: number
  dihitung: boolean
  alasan?: string
}

export interface RincianBludAnggaran {
  sumber: string
  versi: string
  porsi: number
  dasar: string
}

export interface AnggaranDraf {
  level: LevelPk
  program: string | null
  kegiatan: string | null
  subkegiatan: string | null
  uraian: string
  keterangan_sumber: string
  nominal: number
  auto_filled_from_blud: boolean
  /** Keterangan asal angka untuk layar pratinjau (bukan kolom DB). */
  asal?: string
  /** Rincian pagu pembentuk nominal baris ini (bukan kolom DB). */
  rincian?: RincianAnggaran[]
  /** Porsi BLUD pembentuk nominal baris ini (bukan kolom DB). */
  blud_rincian?: RincianBludAnggaran
}

export interface DrafBuatOtomatis {
  lampiran: LampiranDraf[]
  anggaran: AnggaranDraf[]
  dilewati: { renaksi_id: number; alasan: string }[]
  peringatan: string[]
}

export type UnitUji = {
  nama_unit: string
  level: LevelPk
  atasan_default: string | null
  active: boolean
}

const TINGKAT_UNIT: Record<LevelPk, number> = { program: 2, kegiatan: 3, subkegiatan: 4 }
export const LEVEL_RENAKSI: Record<LevelPk, BarisPjHierarki['level']> = {
  program: 'program', kegiatan: 'kegiatan', subkegiatan: 'sub-kegiatan',
}
/** Penanda pilihan "Dengan BLUD": ambil entitas level unit yang punya sumber dana BLUD di Renaksi. */
export const PENERIMA_BLUD_DENGAN = '__dengan_blud__'
const LABEL_PK: Record<LevelPk, string> = {
  program: 'Program', kegiatan: 'Kegiatan', subkegiatan: 'Sub Kegiatan',
}

const rapikan = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim()
const kunciTeks = (s: string | null | undefined): string => rapikan(s).toLowerCase()
// Master PK disimpan tanpa bintang penanda matriks (Import Renaksi), Renaksi masih membawanya.
const kunciNama = (s: string | null | undefined): string => kunciTeks(rapikanNamaEntitas(s ?? ''))

export type BarisKunci = {
  program: string; kegiatan?: string | null; sub_kegiatan?: string | null
  outcome_program?: string | null; outcome_kegiatan?: string | null; outcome_sub_kegiatan?: string | null
}

/** Kunci struktural tanpa outcome — dipakai menggabungkan baris anggaran satu program. */
function kunciStrukturalBaris(levelPk: LevelPk, row: BarisKunci): string {
  const p = rapikan(row.program)
  const k = rapikan(row.kegiatan)
  const s = rapikan(row.sub_kegiatan)
  if (levelPk === 'program') return `program|${p}|`
  if (levelPk === 'kegiatan') return `kegiatan|${p}|${k}`
  return `subkegiatan|${p}|${k}|${s}`
}

/**
 * Kunci entitas logis level PK. Level program memakai outcome/sasaran sebagai bagian kunci
 * supaya beberapa indikator program (BLUD, APBD, tanpa anggaran) tidak tercampur satu entitas.
 * Level kegiatan/sub-kegiatan tetap memakai nama struktural seperti sebelumnya.
 */
export function kunciEntitasBaris(levelPk: LevelPk, row: BarisKunci): string {
  if (levelPk === 'program') return `program|${rapikan(row.program)}|${rapikan(row.outcome_program)}`
  return kunciStrukturalBaris(levelPk, row)
}

const namaTampil = (s: string | null | undefined): string => rapikanNamaEntitas(rapikan(s))

type BarisNama = BarisKunci & { level: string }

const namaStrukturalBaris = (row: BarisNama): string => {
  if (row.level === 'program') return namaTampil(row.program)
  if (row.level === 'kegiatan') return namaTampil(row.kegiatan ?? row.program)
  if (row.level === 'sub-kegiatan') return namaTampil(row.sub_kegiatan ?? row.program)
  return namaTampil(row.program)
}

/**
 * Nama tampil tiap entitas level unit. Di level program, bila satu nama program punya beberapa
 * outcome, nama entitas memakai teks outcome/sasaran supaya bisa dibedakan di checklist.
 */
function petaNamaEntitas(rows: readonly BarisNama[], levelPk: LevelPk): Map<string, string> {
  const levelRenaksi = LEVEL_RENAKSI[levelPk]
  const out = new Map<string, string>()
  if (levelPk !== 'program') {
    for (const row of rows) {
      if (row.level !== levelRenaksi) continue
      const key = kunciEntitasBaris(levelPk, row)
      if (!out.has(key)) out.set(key, namaStrukturalBaris(row))
    }
    return out
  }
  const outcomePerProgram = new Map<string, Set<string>>()
  for (const row of rows) {
    if (row.level !== levelRenaksi) continue
    const program = rapikan(row.program)
    const set = outcomePerProgram.get(program) ?? new Set<string>()
    set.add(kunciEntitasBaris('program', row))
    outcomePerProgram.set(program, set)
  }
  for (const row of rows) {
    if (row.level !== levelRenaksi) continue
    const key = kunciEntitasBaris('program', row)
    if (out.has(key)) continue
    const banyak = (outcomePerProgram.get(rapikan(row.program))?.size ?? 0) > 1
    const outcome = namaTampil(row.outcome_program)
    out.set(key, banyak && outcome ? outcome : namaStrukturalBaris(row))
  }
  return out
}

const pathEntitas = (
  levelPk: LevelPk,
  row: { program: string; kegiatan?: string | null; sub_kegiatan?: string | null },
): { program: string; kegiatan: string | null; subkegiatan: string | null } => ({
  program: namaTampil(row.program),
  kegiatan: levelPk === 'program' ? null : namaTampil(row.kegiatan),
  subkegiatan: levelPk === 'subkegiatan' ? namaTampil(row.sub_kegiatan) : null,
})

function cocokProgramMaster(
  master: readonly BarisProgramPk[], levelPk: LevelPk,
  row: { program: string; kegiatan?: string | null; sub_kegiatan?: string | null },
): boolean {
  const p = kunciNama(row.program)
  const k = kunciNama(row.kegiatan)
  const s = kunciNama(row.sub_kegiatan)
  return master.some(r => {
    if (kunciNama(r.program) !== p) return false
    if (levelPk === 'program') return true
    if (kunciNama(r.kegiatan) !== k) return false
    if (levelPk === 'kegiatan') return true
    return kunciNama(r.subkegiatan) === s
  })
}

type BarisOutcome = {
  level: string
  program: string
  kegiatan?: string | null
  sub_kegiatan?: string | null
  outcome_program?: string | null
  outcome_kegiatan?: string | null
  outcome_sub_kegiatan?: string | null
}

type PetaOutcome = { program: Map<string, string[]>; kegiatan: Map<string, string[]> }

const kunciKegiatan = (program: string, kegiatan: string): string =>
  `${kunciNama(program)}|${kunciNama(kegiatan)}`

/** Satu nama program/kegiatan bisa punya beberapa baris outcome berbeda; jangan saling menimpa. */
function tambahOutcome(peta: Map<string, string[]>, kunci: string, nilai: string | null | undefined): void {
  const outcome = rapikan(nilai)
  if (!outcome) return
  const isi = peta.get(kunci) ?? []
  if (!isi.some(x => kunciNama(x) === kunciNama(outcome))) isi.push(outcome)
  peta.set(kunci, isi)
}

/** Outcome leluhur program/kegiatan — Master Sasaran PK menyimpan teks outcome tiap level. */
function petaOutcome(rows: readonly BarisOutcome[]): PetaOutcome {
  const program = new Map<string, string[]>()
  const kegiatan = new Map<string, string[]>()
  for (const r of rows) {
    if (r.level === 'program') {
      tambahOutcome(program, kunciNama(r.program), r.outcome_program ?? r.program)
    } else if (r.level === 'kegiatan' && r.kegiatan) {
      tambahOutcome(kegiatan, kunciKegiatan(r.program, r.kegiatan), r.outcome_kegiatan ?? r.kegiatan)
    }
  }
  return { program, kegiatan }
}

const namaDariBaris = (
  levelPk: LevelPk,
  row: {
    program: string; kegiatan?: string | null; sub_kegiatan?: string | null
    outcome_program?: string | null; outcome_kegiatan?: string | null; outcome_sub_kegiatan?: string | null
  },
  peta?: PetaOutcome,
) => {
  const p = [row.program, row.outcome_program]
  const k = [row.kegiatan, row.outcome_kegiatan]
  const s = [row.sub_kegiatan, row.outcome_sub_kegiatan]
  if (peta && levelPk !== 'program') p.push(...(peta.program.get(kunciNama(row.program)) ?? []))
  if (peta && levelPk === 'subkegiatan' && row.kegiatan) {
    k.push(...(peta.kegiatan.get(kunciKegiatan(row.program, row.kegiatan)) ?? []))
  }
  return {
    p: [...new Set(p.map(kunciNama).filter(Boolean))],
    k: [...new Set(k.map(kunciNama).filter(Boolean))],
    s: [...new Set(s.map(kunciNama).filter(Boolean))],
    levelPk,
  }
}

function cocokSasaranMaster(
  master: readonly BarisSasaranPk[], levelPk: LevelPk,
  row: {
    program: string; kegiatan?: string | null; sub_kegiatan?: string | null
    outcome_program?: string | null; outcome_kegiatan?: string | null; outcome_sub_kegiatan?: string | null
  },
  peta?: PetaOutcome,
): boolean {
  const n = namaDariBaris(levelPk, row, peta)
  return master.some(r => {
    if (!n.p.includes(kunciNama(r.program))) return false
    if (levelPk === 'program') return true
    if (!n.k.includes(kunciNama(r.kegiatan))) return false
    if (levelPk === 'kegiatan') return true
    return n.s.includes(kunciNama(r.subkegiatan))
  })
}

function relasiUnit(
  units: readonly UnitUji[], unitPj: string, terpilih: string,
): 'sendiri' | 'bawahan' | 'atasan' | 'cabang' | 'tidak_dikenal' {
  const peta = new Map<string, UnitUji>()
  for (const u of units) {
    const k = kunciUnit(u.nama_unit)
    if (!peta.has(k)) peta.set(k, u)
  }
  const pj = peta.get(kunciUnit(unitPj))
  const sel = peta.get(kunciUnit(terpilih))
  if (!pj || !sel) return 'tidak_dikenal'
  if (pj === sel) return 'sendiri'
  const naik = (mulai: UnitUji): Set<string> => {
    const out = new Set<string>()
    let kini: UnitUji | undefined = mulai
    for (let i = 0; i < 100 && kini; i++) {
      const k = kunciUnit(kini.nama_unit)
      if (out.has(k)) break
      out.add(k)
      kini = kini.atasan_default ? peta.get(kunciUnit(kini.atasan_default)) : undefined
    }
    return out
  }
  if (naik(pj).has(kunciUnit(sel.nama_unit))) return 'bawahan'
  if (naik(sel).has(kunciUnit(pj.nama_unit))) return 'atasan'
  return 'cabang'
}

function relasiPjUnit(
  masterPj: PjMaster,
  units: readonly UnitUji[],
  unitTerpilih: string,
  pejabat: readonly PejabatPjRingkas[],
): { unitPj: string; rel: ReturnType<typeof relasiUnit> } {
  let unitPj = masterPj.unit_kerja
  let rel = relasiUnit(units, unitPj, unitTerpilih)
  if (rel === 'tidak_dikenal') {
    const cocok = cocokPejabatPj(masterPj, pejabat, units.map(u => u.nama_unit))
    if (cocok) {
      unitPj = cocok.unit_kerja
      rel = relasiUnit(units, unitPj, unitTerpilih)
    }
  }
  return { unitPj, rel }
}

export function klasifikasiBarisRenaksi(input: {
  rows: readonly BarisPjHierarki[]
  pj: readonly PjMaster[]
  units: readonly UnitUji[]
  unit_terpilih: string
  level_unit: LevelPk
  masterProgram: readonly BarisProgramPk[]
  masterSasaran: readonly BarisSasaranPk[]
  pejabat?: readonly PejabatPjRingkas[]
}): BarisKlasifikasi[] {
  const { rows, pj, units, unit_terpilih, level_unit, masterProgram, masterSasaran, pejabat = [] } = input
  const levelRenaksi = LEVEL_RENAKSI[level_unit]
  const pjById = new Map(pj.map(p => [Number(p.id), p]))
  const unitByNama = new Map<string, UnitUji>()
  for (const u of units) {
    const k = kunciUnit(u.nama_unit)
    if (!unitByNama.has(k)) unitByNama.set(k, u)
  }
  const peta = petaOutcome(rows)
  const petaNama = petaNamaEntitas(rows, level_unit)
  const out: BarisKlasifikasi[] = []

  for (const row of rows) {
    if (row.level !== levelRenaksi) continue
    const key = kunciEntitasBaris(level_unit, row)
    const nama = petaNama.get(key) ?? namaStrukturalBaris(row)
    const alasan: AlasanDicek[] = []
    let status: StatusKlasifikasi = 'cocok'
    let pjId: number | null = null
    let unitPj: string | null = null
    let milikSubunit: string | null = null

    const ef = pjEfektifBaris(row, rows)
    if (ef.asal === 'konflik') {
      status = 'perlu_dicek'
      const daftar = ef.kandidat.length ? ef.kandidat.join(', ') : '-'
      alasan.push({ kode: 'konflik_leluhur', pesan: `Tag PJ leluhur berbeda (PJ ${daftar}) — pilih PJ sendiri atau perbaiki leluhur.` })
    } else if (ef.pj_id == null) {
      status = 'tanpa_pj'
    } else {
      pjId = ef.pj_id
      const masterPj = pjById.get(Number(ef.pj_id))
      if (!masterPj) {
        status = 'perlu_dicek'
        alasan.push({ kode: 'pj_nonaktif', pesan: `PJ #${ef.pj_id} tidak ada di Master PJ.` })
      } else {
        const hasilRel = relasiPjUnit(masterPj, units, unit_terpilih, pejabat)
        unitPj = hasilRel.unitPj
        const rel = hasilRel.rel
        if (rel === 'atasan') {
          status = 'bukan_wilayah'
        } else if (rel === 'cabang' || rel === 'tidak_dikenal') {
          status = 'perlu_dicek'
          alasan.push({
            kode: 'beda_cabang',
            pesan: rel === 'tidak_dikenal'
              ? `Unit PJ "${unitPj}" atau unit terpilih tidak dikenal di Master Unit Kerja.`
              : `Unit PJ "${unitPj}" ada di cabang lain, bukan wilayah ${unit_terpilih}.`,
          })
        } else {
          if (rel === 'bawahan') milikSubunit = unitPj
          status = 'cocok'
        }

        if (status !== 'bukan_wilayah' && !masterPj.active) {
          status = 'perlu_dicek'
          alasan.push({ kode: 'pj_nonaktif', pesan: `PJ "${masterPj.nama}" nonaktif.` })
        }
        const unit = unitByNama.get(kunciUnit(unitPj ?? masterPj.unit_kerja))
        if (status !== 'bukan_wilayah' && unit && TINGKAT_UNIT[unit.level] > TINGKAT_UNIT[level_unit]) {
          status = 'perlu_dicek'
          alasan.push({
            kode: 'level_lebih_dalam',
            pesan: `Unit PJ "${unitPj}" setingkat ${LABEL_PK[unit.level]}, lebih dalam daripada baris ${LABEL_PK[level_unit]}.`,
          })
        }
      }
    }

    const adaProgram = cocokProgramMaster(masterProgram, level_unit, row)
    const adaSasaran = cocokSasaranMaster(masterSasaran, level_unit, row, peta)
    if (!adaProgram || !adaSasaran) {
      const hilang = [
        !adaProgram ? 'Master Program' : null,
        !adaSasaran ? 'Master Sasaran' : null,
      ].filter(Boolean).join(' & ')
      alasan.push({ kode: 'entitas_hilang', pesan: `Entitas "${nama}" tidak ada di ${hilang}.` })
      if (status !== 'bukan_wilayah') status = 'perlu_dicek'
    }

    out.push({
      renaksi_id: Number(row.id), entitas_key: key, level: row.level, level_pk: level_unit,
      nama, pj_id: pjId, unit_pj: unitPj, status, alasan, milik_subunit: milikSubunit,
    })
  }
  return out
}

export function keBarisPagu(r: BarisPkSumber): BarisPagu {
  return {
    id: Number(r.id), level: r.level, program: r.program,
    kegiatan: r.kegiatan ?? null, sub_kegiatan: r.sub_kegiatan ?? null,
    tujuan: r.tujuan ?? null, sasaran: r.sasaran ?? null,
    induk_indikator_id: r.induk_indikator_id ?? null,
    anggaran_nominal: r.anggaran_nominal ?? null,
    pagu_rincian: r.pagu_rincian ?? null,
  };
}

/** Id baris Renaksi (semua level) yang PJ efektifnya di wilayah unit terpilih. */
export function idBarisMilikUnit(input: {
  rows: readonly BarisPjHierarki[]
  pj: readonly PjMaster[]
  units: readonly UnitUji[]
  unit_terpilih: string
  pejabat?: readonly PejabatPjRingkas[]
}): number[] {
  const { rows, pj, units, unit_terpilih, pejabat = [] } = input
  const pjById = new Map(pj.map(p => [Number(p.id), p]))
  const out: number[] = []
  for (const row of rows) {
    const ef = pjEfektifBaris(row, rows)
    if (ef.pj_id == null) continue
    const masterPj = pjById.get(Number(ef.pj_id))
    if (!masterPj) continue
    const { rel } = relasiPjUnit(masterPj, units, unit_terpilih, pejabat)
    if (rel === 'sendiri' || rel === 'bawahan') out.push(Number(row.id))
  }
  return out
}

/** Id sub-kegiatan yang PJ efektifnya bentrok atau tidak jelas (konflik/tidak ada). */
export function idSubPjTidakJelas(rows: readonly BarisPjHierarki[]): number[] {
  return rows
    .filter(r => r.level === 'sub-kegiatan')
    .filter(r => {
      const asal = pjEfektifBaris(r, rows).asal
      return asal === 'konflik' || asal === 'tidak_ada'
    })
    .map(r => Number(r.id))
}

/**
 * Baris sub kegiatan milik satu entitas yang boleh dihitung pagunya untuk unit terpilih.
 * Level program/kegiatan menyaring lewat PJ wilayah; level sub kegiatan memakai id yang
 * diizinkan (termasuk yang dicentang pengguna), lalu jatuh ke `milik_unit`.
 */
export function barisSubMilikEntitas(
  renaksi: readonly BarisPkSumber[],
  levelPk: LevelPk,
  rep: BarisKunci,
  opsi: { milik_unit?: ReadonlySet<number> | null; id_diizinkan?: ReadonlySet<number> | null } = {},
): BarisPkSumber[] {
  const jalur = pathEntitas(levelPk, rep)
  const byId = new Map(renaksi.map(r => [Number(r.id), r]))
  const kunciRep = kunciEntitasBaris(levelPk, rep)
  const sama = (a: string | null | undefined, b: string | null | undefined): boolean =>
    rapikan(a) === rapikan(b)
  return renaksi.filter(r => {
    if (r.level !== 'sub-kegiatan') return false
    const id = Number(r.id)
    const lolosUnit = levelPk === 'subkegiatan' && opsi.id_diizinkan
      ? opsi.id_diizinkan.has(id)
      : opsi.milik_unit ? opsi.milik_unit.has(id) : true
    if (!lolosUnit) return false
    // Level program: sub-kegiatan outcome APBD tidak boleh ikut terhitung ke outcome BLUD
    // (atau sebaliknya) walau nama programnya sama. Level kegiatan/sub tetap jalur struktural.
    if (levelPk === 'program') {
      const induk = leluhurPadaLevel(r, 'program', renaksi, byId)
      if (induk) return kunciEntitasBaris('program', induk) === kunciRep
    }
    const j = pathEntitas(levelPk, r)
    if (!sama(j.program, jalur.program)) return false
    if (levelPk !== 'program' && !sama(j.kegiatan, jalur.kegiatan)) return false
    if (levelPk === 'subkegiatan' && !sama(j.subkegiatan, jalur.subkegiatan)) return false
    return true
  })
}

/** Total pagu berlaku dari sekumpulan baris sub kegiatan (per sumber). */
export function totalPaguSubKegiatan(rows: readonly BarisPkSumber[]): Pagu {
  const isi: { sumber: string; nilai: number }[] = []
  for (const r of rows) {
    if (r.level !== 'sub-kegiatan') continue
    const p = paguSendiri(keBarisPagu(r))
    if (p) isi.push(...p.perSumber)
  }
  return jumlahPerSumber(isi)
}

export interface EntitasSumberBlud {
  key: string
  level: LevelPk
  program: string
  kegiatan: string | null
  subkegiatan: string | null
  nama: string
  /** Pagu BLUD Renaksi entitas ini (dasar pembagian porsi DPA, bukan angka akhir PK). */
  nominal_blud: number
}

const INDUK_RENAKSI: Partial<Record<BarisPkSumber['level'], BarisPkSumber['level']>> = {
  kegiatan: 'program', 'sub-kegiatan': 'kegiatan',
}

/**
 * Induk langsung satu baris Renaksi menurut tautan `induk_indikator_id`; bila tautan belum ada,
 * pakai baris induk bernama sama yang terdekat sebelum barisnya (urutan id = urutan impor pohon).
 * Dipakai hanya untuk menelusuri baris mana yang benar-benar menaungi sub-kegiatan bersumber BLUD.
 */
function indukBarisRenaksi(
  anak: BarisPkSumber, renaksi: readonly BarisPkSumber[], byId: ReadonlyMap<number, BarisPkSumber>,
): BarisPkSumber | null {
  const levelInduk = INDUK_RENAKSI[anak.level]
  if (!levelInduk) return null
  const cocok = (r: BarisPkSumber): boolean => {
    if (r.level !== levelInduk) return false
    if (kunciNama(r.program) !== kunciNama(anak.program)) return false
    if (anak.level === 'sub-kegiatan' && kunciNama(r.kegiatan) !== kunciNama(anak.kegiatan)) return false
    return true
  }
  if (anak.induk_indikator_id != null) {
    const tertaut = byId.get(Number(anak.induk_indikator_id))
    if (tertaut && cocok(tertaut)) return tertaut
  }
  const kandidat = renaksi.filter(cocok)
  return kandidat.filter(r => Number(r.id) < Number(anak.id)).sort((a, b) => Number(b.id) - Number(a.id))[0]
    ?? kandidat[0] ?? null
}

/** Baris leluhur (termasuk dirinya) pada level PK yang dituju, mengikuti pohon Renaksi. */
function leluhurPadaLevel(
  baris: BarisPkSumber, level: BarisPkSumber['level'],
  renaksi: readonly BarisPkSumber[], byId: ReadonlyMap<number, BarisPkSumber>,
): BarisPkSumber | null {
  if (baris.level === level) return baris
  let kini: BarisPkSumber | null = baris
  for (let pagar = 0; kini && pagar < 10; pagar++) {
    kini = indukBarisRenaksi(kini, renaksi, byId)
    if (kini?.level === level) return kini
  }
  return null
}

/**
 * Id baris level unit yang benar-benar menaungi sub-kegiatan bersumber dana BLUD di Renaksi.
 * Satu induk program/kegiatan bisa punya beberapa baris outcome (sasaran/indikator berbeda); hanya
 * baris yang sub-kegiatannya bersumber BLUD yang masuk, bukan semua kerabat satu nama entitas.
 */
export function idBarisSumberBlud(
  renaksi: readonly BarisPkSumber[], levelPk: LevelPk,
): Set<number> {
  const levelRenaksi = LEVEL_RENAKSI[levelPk]
  const byId = new Map(renaksi.map(r => [Number(r.id), r]))
  const out = new Set<number>()
  for (const sub of renaksi) {
    if (sub.level !== 'sub-kegiatan') continue
    const pagu = paguSendiri(keBarisPagu(sub))
    if (!pagu?.perSumber.some(s => kunciSumber(s.sumber) === 'blud' && s.nilai > 0)) continue
    let kini: BarisPkSumber | null = sub
    for (let pagar = 0; kini && pagar < 10; pagar++) {
      if (kini.level === levelRenaksi) out.add(Number(kini.id))
      kini = indukBarisRenaksi(kini, renaksi, byId)
    }
  }
  return out
}

/** Entitas level unit yang punya sub-kegiatan bersumber dana BLUD di Renaksi. */
export function entitasSumberBlud(
  renaksi: readonly BarisPkSumber[], levelPk: LevelPk,
): EntitasSumberBlud[] {
  const levelRenaksi = LEVEL_RENAKSI[levelPk]
  const petaNama = petaNamaEntitas(renaksi, levelPk)
  const kelompok = new Map<string, BarisPkSumber[]>()
  for (const r of renaksi) {
    if (r.level !== levelRenaksi) continue
    const key = kunciEntitasBaris(levelPk, r)
    kelompok.set(key, [...(kelompok.get(key) ?? []), r])
  }
  const out: EntitasSumberBlud[] = []
  for (const [key, rows] of kelompok) {
    const rep = rows[0]
    if (!rep) continue
    const total = totalPaguSubKegiatan(barisSubMilikEntitas(renaksi, levelPk, rep, {}))
    const nominalBlud = total.perSumber
      .filter(s => kunciSumber(s.sumber) === 'blud')
      .reduce((jumlah, s) => jumlah + s.nilai, 0)
    if (nominalBlud <= 0) continue
    const jalur = pathEntitas(levelPk, rep)
    const nama = petaNama.get(key) ?? (levelPk === 'program' ? jalur.program
      : levelPk === 'kegiatan' ? jalur.kegiatan : jalur.subkegiatan)
    out.push({
      key, level: levelPk, program: jalur.program,
      kegiatan: levelPk === 'program' ? null : jalur.kegiatan,
      subkegiatan: levelPk === 'subkegiatan' ? jalur.subkegiatan : null,
      nama: nama ?? '', nominal_blud: nominalBlud,
    })
  }
  return out
}

/**
 * Entitas level unit bersumber BLUD yang bisa masuk draf (tidak `entitas_hilang` dan punya
 * sasaran di Master Sasaran), dengan porsi BLUD menurut versi DPA/Pergeseran terpilih — angka
 * yang sama dengan "Total BLUD versi ini", BUKAN pagu BLUD Renaksi. Total porsi = `blud.total`;
 * bila beberapa entitas, dibagi sebanding pagu BLUD Renaksi masing-masing. Entitas yang akan
 * dilewati tidak ikut pembagian supaya porsi unit tidak hilang. Bila versi belum ada atau unit
 * belum dipetakan, semua porsi 0 supaya pagu Renaksi tidak lolos diam-diam.
 */
export function porsiBludEntitas(
  pratinjau: PratinjauBuatOtomatis,
  opsiPilih: { kunci_terpilih?: ReadonlySet<string> | null } = {},
): EntitasSumberBlud[] {
  const { level: levelPk, renaksi, blud } = pratinjau
  const semua = entitasSumberBlud(renaksi, levelPk)
  if (semua.length === 0) return []
  const hilang = new Set(pratinjau.klasifikasi
    .filter(k => k.alasan.some(a => a.kode === 'entitas_hilang'))
    .map(k => Number(k.renaksi_id)))
  const opsi = pilihanSasaran(pratinjau.masterSasaran as readonly BarisMasterSasaran[], levelPk)
  const peta = petaOutcome(renaksi)
  const renaksiById = new Map(renaksi.map(r => [Number(r.id), r]))
  const klasifikasiIds = new Set(pratinjau.klasifikasi.map(k => Number(k.renaksi_id)))
  const idBlud = idBarisSumberBlud(renaksi, levelPk)
  const kunciTerpilih = opsiPilih.kunci_terpilih
  const terpakai = semua.filter(e => {
    if (kunciTerpilih && !kunciTerpilih.has(e.key)) return false
    const rows = [...idBlud]
      .map(id => renaksiById.get(id))
      .filter((r): r is BarisPkSumber => !!r
        && klasifikasiIds.has(Number(r.id))
        && !hilang.has(Number(r.id))
        && kunciEntitasBaris(levelPk, r) === e.key)
    if (rows.length === 0) return false
    return opsi.some(o => rows.some(r => cocokOpsiEntitas(o, levelPk, r, peta)))
  })
  const totalRenaksi = terpakai.reduce((s, e) => s + e.nominal_blud, 0)
  if (blud.status !== 'OK' || blud.total <= 0 || totalRenaksi <= 0) {
    return terpakai.map(e => ({ ...e, nominal_blud: 0 }))
  }
  if (terpakai.length === 1) return terpakai.map(e => ({ ...e, nominal_blud: blud.total }))
  let sisa = blud.total
  return terpakai.map((e, i) => {
    if (i === terpakai.length - 1) { const p = sisa; sisa = 0; return { ...e, nominal_blud: p } }
    const p = Math.floor((blud.total * e.nominal_blud) / totalRenaksi)
    sisa -= p
    return { ...e, nominal_blud: p }
  })
}

export type ModeBludOtomatis = 'tanpa' | 'penerima' | 'dengan_blud'

export interface DeteksiBludOtomatis {
  /** penerima = menempel ke entitas Renaksi bersumber BLUD; dengan_blud = fallback ke entitas dicentang. */
  mode: ModeBludOtomatis
  kunci_penerima: string[]
  porsi: EntitasSumberBlud[]
  /** true bila unit punya entitas Renaksi bersumber BLUD, tetapi tidak ada yang masuk pilihan. */
  sumber_blud_tidak_terpakai?: boolean
}

/**
 * Deteksi BLUD otomatis dari unit (porsi DPA/Pergeseran di `pratinjau.blud`) dan entitas Renaksi
 * bersumber BLUD yang dicentang. Bila tidak ada sumber BLUD di Renaksi tetapi unit punya porsi
 * Rekap PJ BLUD, fallback "Dengan BLUD" hanya diberikan bila tepat satu entitas bisa dibuat.
 */
export function deteksiBludOtomatis(
  pratinjau: PratinjauBuatOtomatis,
  kunciTerpilih?: ReadonlySet<string> | null,
): DeteksiBludOtomatis {
  const adaSumberBlud = entitasSumberBlud(pratinjau.renaksi, pratinjau.level).length > 0
  const tanpa = (tidakTerpakai: boolean): DeteksiBludOtomatis => ({
    mode: 'tanpa', kunci_penerima: [], porsi: [],
    ...(tidakTerpakai ? { sumber_blud_tidak_terpakai: true } : {}),
  })
  if (kunciTerpilih && kunciTerpilih.size === 0) return tanpa(adaSumberBlud)
  const porsi = porsiBludEntitas(pratinjau, { kunci_terpilih: kunciTerpilih ?? null })
  if (porsi.length > 0) {
    return { mode: 'penerima', kunci_penerima: porsi.map(e => e.key), porsi }
  }
  // Unit sudah punya sumber BLUD di Renaksi: jangan pindahkan porsinya ke entitas non-BLUD.
  if (adaSumberBlud) return tanpa(true)
  if (pratinjau.blud.status === 'OK' && pratinjau.blud.total > 0) {
    return { mode: 'dengan_blud', kunci_penerima: [], porsi: [] }
  }
  return tanpa(false)
}

function cocokOpsiEntitas(
  opsi: PilihanSasaran, levelPk: LevelPk, row: BarisPkSumber, peta: PetaOutcome,
): boolean {
  const n = namaDariBaris(levelPk, row, peta)
  const op = kunciNama(opsi.program)
  const ok = kunciNama(opsi.kegiatan)
  const os = kunciNama(opsi.subkegiatan)
  if (!n.p.includes(op)) return false
  if (levelPk === 'program') return true
  if (!n.k.includes(ok)) return false
  if (levelPk === 'kegiatan') return true
  return n.s.includes(os)
}

function outcomeTarget(levelPk: LevelPk, r: BarisPkSumber): string {
  if (levelPk === 'program') return rapikan(r.outcome_program ?? r.program)
  if (levelPk === 'kegiatan') return rapikan(r.outcome_kegiatan ?? r.kegiatan)
  return rapikan(r.outcome_sub_kegiatan ?? r.sub_kegiatan)
}

function sidikRenaksi(rows: readonly BarisPkSumber[], levelPk: LevelPk): Set<string> {
  const levelRenaksi = LEVEL_RENAKSI[levelPk]
  const out = new Set<string>()
  for (const r of rows) {
    if (r.level !== levelRenaksi) continue
    const jalur = pathEntitas(levelPk, r)
    const uraian = outcomeTarget(levelPk, r) || jalur.subkegiatan || jalur.kegiatan || jalur.program
    out.add(sidikLampiran(uraian, r.indikator))
  }
  return out
}

function cariRenaksiIdKonten(
  rows: readonly BarisPkSumber[], levelPk: LevelPk, peta: PetaOutcome,
  opsi: PilihanSasaran, konten: { uraian: string; indikator: string | null },
): number | null {
  const sidik = sidikLampiran(konten.uraian, konten.indikator)
  const kandidat = rows.filter(r =>
    cocokOpsiEntitas(opsi, levelPk, r, peta)
    && sidikLampiran(outcomeTarget(levelPk, r), r.indikator) === sidik)
  if (kandidat.length !== 1) return null
  const id = Number(kandidat[0].id)
  return Number.isFinite(id) && id > 0 ? id : null
}

const alasanDilewati = (k: BarisKlasifikasi): string => {
  if (k.alasan.some(a => a.kode === 'entitas_hilang')) {
    const a = k.alasan.find(x => x.kode === 'entitas_hilang')
    return a?.pesan ?? 'Entitas tidak ada di Master Program/Sasaran.'
  }
  if (k.status === 'tanpa_pj') return 'Tanpa PJ.'
  if (k.status === 'bukan_wilayah') return 'Unit PJ di atas unit terpilih (bukan wilayah).'
  if (k.status === 'perlu_dicek') {
    const rinci = k.alasan.map(a => a.pesan).join(' ')
    return rinci ? `Perlu dicek: ${rinci}` : 'Perlu dicek.'
  }
  return 'Dilewati.'
}

export function susunDrafPk(
  pratinjau: PratinjauBuatOtomatis,
  pilihan: {
    ikut_perlu_dicek: ReadonlySet<number>
    penerima_blud: string | null
    /** Checklist semua/sebagian; null/undefined = semua entitas. */
    entitas_dipilih?: ReadonlySet<string> | null
    /** true = deteksi BLUD otomatis, abaikan pilihan.penerima_blud. */
    blud_otomatis?: boolean
    /** Kunci entitas BLUD yang dilepas dari checklist "Dengan BLUD" (porsinya tidak dipindahkan). */
    blud_dilepas?: ReadonlySet<string>
  },
): DrafBuatOtomatis {
  const levelPk = pratinjau.level
  const peringatan = [...pratinjau.peringatan]
  const dilewati: { renaksi_id: number; alasan: string }[] = []
  let lampiran: LampiranDraf[] = []
  const anggaran: AnggaranDraf[] = []
  const otomatis = !!pilihan.blud_otomatis
  const kunciDipilih = pilihan.entitas_dipilih ?? null
  const deteksi = otomatis ? deteksiBludOtomatis(pratinjau, kunciDipilih) : null
  const denganBlud = otomatis ? deteksi?.mode === 'penerima' : pilihan.penerima_blud === PENERIMA_BLUD_DENGAN
  const fallbackBlud = otomatis && deteksi?.mode === 'dengan_blud'
  const pilihPenerimaManual = !otomatis && !!pilihan.penerima_blud
  const dilepasBlud = pilihan.blud_dilepas ?? new Set<string>()
  const daftarBlud = denganBlud ? entitasSumberBlud(pratinjau.renaksi, levelPk) : []
  const porsiSemuaBlud = denganBlud
    ? porsiBludEntitas(pratinjau, { kunci_terpilih: otomatis ? kunciDipilih : null })
    : []
  const porsiDilepas = porsiSemuaBlud.filter(e => dilepasBlud.has(e.key))
  const entitasBlud = porsiSemuaBlud.filter(e => !dilepasBlud.has(e.key))
  const daftarBludAktif = daftarBlud.filter(e => !dilepasBlud.has(e.key))
  const lewatBludByKey = new Set((otomatis ? entitasBlud : daftarBludAktif).map(e => e.key))
  const porsiByKey = new Map(entitasBlud.map(e => [e.key, e.nominal_blud]))
  const idBlud = denganBlud ? idBarisSumberBlud(pratinjau.renaksi, levelPk) : new Set<number>()
  const bludSiap = pratinjau.blud.status === 'OK' && pratinjau.blud.total > 0

  const bludDiminta = denganBlud || fallbackBlud || pilihPenerimaManual
  if (bludDiminta && (!denganBlud || daftarBludAktif.length > 0) && !bludSiap) {
    peringatan.push(`Porsi BLUD tidak diisi: ${pratinjau.blud.label || pratinjau.blud.status}. Hanya angka non-BLUD yang dipakai.`)
  }
  if (denganBlud && daftarBlud.length === 0 && !otomatis) {
    peringatan.push('Tidak ada entitas Renaksi bersumber dana BLUD pada level unit ini — pilihan "Dengan BLUD" belum menambah lampiran atau anggaran.')
  }
  if (porsiDilepas.length > 0) {
    const totalLepas = porsiDilepas.reduce((a, e) => a + e.nominal_blud, 0)
    peringatan.push(
      `Porsi BLUD Rp${totalLepas.toLocaleString('id-ID')} tidak dimasukkan karena ${porsiDilepas.length} entitas BLUD dilepas; porsi itu tidak dipindahkan ke entitas lain.`,
    )
  }

  const peta = petaOutcome(pratinjau.renaksi)
  const renaksiById = new Map(pratinjau.renaksi.map(r => [Number(r.id), r]))

  const digunakan = new Map<string, BarisKlasifikasi[]>()
  for (const k of pratinjau.klasifikasi) {
    if (k.level_pk != null && k.level_pk !== levelPk) continue
    if (kunciDipilih && !kunciDipilih.has(k.entitas_key)) {
      dilewati.push({ renaksi_id: Number(k.renaksi_id), alasan: 'Entitas tidak dicentang.' })
      continue
    }
    const hilang = k.alasan.some(a => a.kode === 'entitas_hilang')
    const lewatBlud = denganBlud && lewatBludByKey.has(k.entitas_key) && idBlud.has(Number(k.renaksi_id))
    const boleh = !hilang && (
      k.status === 'cocok' || lewatBlud
      || (k.status === 'perlu_dicek' && pilihan.ikut_perlu_dicek.has(Number(k.renaksi_id)))
    )
    if (boleh) {
      digunakan.set(k.entitas_key, [...(digunakan.get(k.entitas_key) ?? []), k])
    } else {
      dilewati.push({ renaksi_id: Number(k.renaksi_id), alasan: alasanDilewati(k) })
    }
  }

  const opsiSemua = pilihanSasaran(pratinjau.masterSasaran as readonly BarisMasterSasaran[], levelPk)
  const sidikSemua = sidikRenaksi(pratinjau.renaksi, levelPk)
  const milikUnit = pratinjau.barisMilikUnit ? new Set(pratinjau.barisMilikUnit.map(Number)) : null
  const idPjTidakJelas = new Set((pratinjau.subPjTidakJelas ?? []).map(Number))
  const sudahLampiran = new Set<string>()
  const saringOpsiMilik = (rowsAcuan: readonly BarisPkSumber[]) => {
    const opsi = opsiSemua.filter(o => rowsAcuan.some(r => cocokOpsiEntitas(o, levelPk, r, peta)))
    if (opsi.length === 0) return { opsi, opsiMilik: [] as PilihanSasaran[] }
    const sidikAcuan = sidikRenaksi(rowsAcuan, levelPk)
    const opsiMilik = opsi
      .map(o => o.indikator.length === 0
        ? o
        : {
            ...o,
            indikator: o.indikator.filter(ind => {
              const sidik = sidikLampiran(o.label, ind.indikator)
              return sidikAcuan.has(sidik) || !sidikSemua.has(sidik)
            }),
          })
      .filter(o => o.indikator.length > 0)
    return { opsi, opsiMilik }
  }

  type EntitasDipakai = {
    key: string; nama: string; rowsKlas: BarisKlasifikasi[]; rowsAcuan: BarisPkSumber[]
  }
  const kelompok = new Map<string, {
    sk: string; rep: BarisPkSumber; entitas: EntitasDipakai[]
  }>()
  for (const [key, rowsKlas] of digunakan) {
    const rowsAcuan = rowsKlas
      .map(k => renaksiById.get(Number(k.renaksi_id)))
      .filter((r): r is BarisPkSumber => !!r)
    if (rowsAcuan.length === 0) continue
    const rep = rowsAcuan[0]
    const sk = kunciStrukturalBaris(levelPk, rep)
    const nama = rowsKlas[0]?.nama ?? namaStrukturalBaris(rep as unknown as BarisPjHierarki)
    const ada = kelompok.get(sk) ?? { sk, rep, entitas: [] }
    ada.entitas.push({ key, nama, rowsKlas, rowsAcuan })
    kelompok.set(sk, ada)
  }

  // Fallback "Dengan BLUD" tanpa sumber BLUD di Renaksi tidak menebak pembagian: porsi unit
  // hanya masuk bila tepat satu entitas level unit yang bisa dibuat. Bila lebih dari satu,
  // minta pengguna mencentang satu entitas atau memakai cara Manual.
  const porsiFallback = new Map<string, number>()
  let fallbackEntitasGanda = 0
  if (fallbackBlud) {
    const calon = new Set<string>()
    for (const [sk, grup] of kelompok) {
      const adaSasaran = grup.entitas.some(e => saringOpsiMilik(e.rowsAcuan).opsiMilik.length > 0)
      if (adaSasaran) calon.add(sk)
    }
    if (calon.size === 1 && bludSiap) {
      porsiFallback.set([...calon][0], pratinjau.blud.total)
    } else if (calon.size > 1) {
      fallbackEntitasGanda = calon.size
    }
  }
  if (fallbackBlud && fallbackEntitasGanda > 0) {
    peringatan.push(
      `Porsi BLUD Rp${pratinjau.blud.total.toLocaleString('id-ID')} belum masuk: tidak ada entitas Renaksi bersumber dana BLUD dan ada ${fallbackEntitasGanda} entitas dicentang. Centang satu entitas atau pakai cara Manual untuk memilih penerima BLUD.`,
    )
  }
  if (otomatis && deteksi?.sumber_blud_tidak_terpakai) {
    peringatan.push(
      'Ada entitas Renaksi bersumber dana BLUD di level unit ini yang tidak dicentang atau tidak bisa dibuat, jadi porsi BLUD tidak dipindahkan ke entitas lain. Centang entitas bersumber BLUD untuk memakai porsi BLUD.',
    )
  }

  const cocokPenerima = (namaEntitas: string, key: string): boolean => {
    const pilih = kunciTeks(pilihan.penerima_blud)
    if (!pilih) return false
    return pilih === kunciTeks(key) || pilih === kunciTeks(namaEntitas)
  }

  for (const [, grup] of kelompok) {
    const { sk, rep } = grup
    const jalur = pathEntitas(levelPk, rep)
    const namaEntitas: string = (levelPk === 'program' ? jalur.program : levelPk === 'kegiatan' ? jalur.kegiatan : jalur.subkegiatan) ?? ''
    const terpakai: EntitasDipakai[] = []

    for (const e of grup.entitas) {
      const { opsi, opsiMilik } = saringOpsiMilik(e.rowsAcuan)
      if (opsi.length === 0) {
        for (const k of e.rowsKlas) {
          dilewati.push({
            renaksi_id: Number(k.renaksi_id),
            alasan: `Entitas "${k.nama}" tidak punya sasaran di Master Sasaran.`,
          })
        }
        continue
      }
      if (opsiMilik.length === 0) {
        for (const k of e.rowsKlas) {
          dilewati.push({
            renaksi_id: Number(k.renaksi_id),
            alasan: `Entitas "${k.nama}" tidak punya sasaran milik unit ini di Master Sasaran.`,
          })
        }
        continue
      }
      terpakai.push(e)

      // ── Lampiran: sasaran dari Master Sasaran, satu nomor per sasaran ──
      for (const o of opsiMilik) {
        const indikator = o.indikator.length > 0
          ? o.indikator
          : [{ indikator: null, target: null, satuan: null }]
        const baru: LampiranDraf[] = []
        for (const ind of indikator) {
          if (sudahLampiran.has(sidikLampiran(o.label, ind.indikator))) continue
          sudahLampiran.add(sidikLampiran(o.label, ind.indikator))
          const konten = {
            level: levelPk,
            program: o.program,
            kegiatan: o.kegiatan,
            subkegiatan: o.subkegiatan,
            uraian: o.label,
            indikator: ind.indikator,
            target: ind.target,
            satuan: ind.satuan,
          } satisfies BarisLampiranSumber
          const rid = cariRenaksiIdKonten(e.rowsAcuan, levelPk, peta, o, konten)
          baru.push({ ...konten, renaksi_id: rid })
        }
        if (baru.length) lampiran = sisipLampiran(lampiran, baru)
      }
    }
    if (terpakai.length === 0) continue

    // ── Pagu: hanya sub kegiatan milik unit (bukan milik unit lain di entitas sama) ──
    const idDiizinkan = levelPk === 'subkegiatan'
      ? new Set(terpakai.flatMap(e => e.rowsKlas.map(k => Number(k.renaksi_id))))
      : null
    const hitungSub = levelPk === 'subkegiatan' ? idDiizinkan : milikUnit
    const semuaSub = new Map<number, BarisPkSumber>()
    for (const e of terpakai) {
      for (const r of barisSubMilikEntitas(pratinjau.renaksi, levelPk, e.rowsAcuan[0], {})) {
        semuaSub.set(Number(r.id), r)
      }
    }
    if (hitungSub && idPjTidakJelas.size > 0) {
      const subBerpagu = [...semuaSub.values()]
        .filter(r => idPjTidakJelas.has(Number(r.id)) && !hitungSub.has(Number(r.id)))
        .filter(r => totalPaguSubKegiatan([r]).perSumber
          .some(s => kunciSumber(s.sumber) !== 'blud' && s.nilai > 0))
      if (subBerpagu.length > 0) {
        const totalHilang = subBerpagu.reduce((jumlah, r) => jumlah + totalPaguSubKegiatan([r]).perSumber
          .filter(s => kunciSumber(s.sumber) !== 'blud')
          .reduce((a, s) => a + s.nilai, 0), 0)
        const daftarNama = subBerpagu
          .map(r => `"${namaTampil(r.sub_kegiatan ?? r.program)}"`)
          .join(', ')
        peringatan.push(
          `Pagu sub-kegiatan ${daftarNama} (Rp${totalHilang.toLocaleString('id-ID')}) tidak dihitung untuk "${namaEntitas}" karena PJ-nya bentrok atau tidak jelas.`,
        )
      }
    }
    const subTerhitung = new Map<number, BarisPkSumber>()
    for (const e of terpakai) {
      for (const r of barisSubMilikEntitas(pratinjau.renaksi, levelPk, e.rowsAcuan[0], {
        milik_unit: milikUnit,
        id_diizinkan: idDiizinkan,
      })) {
        subTerhitung.set(Number(r.id), r)
      }
    }
    const totalEntitas = totalPaguSubKegiatan([...subTerhitung.values()])
    const nonBlud = totalEntitas.perSumber.filter(s => kunciSumber(s.sumber) !== 'blud')
    const namaSumberNonBlud: string[] = []
    const dilihatSumber = new Set<string>()
    let nominalNonBlud = 0
    for (const s of nonBlud) {
      nominalNonBlud += s.nilai
      const nama = rapikanSumber(s.sumber)
      const kunci = kunciSumber(s.sumber)
      if (!nama || kunci === '' || kunci === kunciSumber(LABEL_TANPA_SUMBER) || dilihatSumber.has(kunci)) continue
      dilihatSumber.add(kunci)
      namaSumberNonBlud.push(nama)
    }

    const porsiBludGrup = terpakai.reduce((jumlah, e) => jumlah + (porsiByKey.get(e.key) ?? 0), 0)
    const porsiDpa = denganBlud ? porsiBludGrup
      : fallbackBlud ? (porsiFallback.get(sk) ?? 0) : 0
    const penerima = !otomatis && !denganBlud && !fallbackBlud
      && (cocokPenerima(namaEntitas, sk)
        || terpakai.some(e => cocokPenerima(e.nama, e.key) || cocokPenerima(namaEntitas, e.key)))
    const bludDipakai = denganBlud || fallbackBlud
      ? porsiDpa > 0
      : pratinjau.blud.status === 'OK' && penerima && pratinjau.blud.total > 0
    const nominalBlud = denganBlud || fallbackBlud ? porsiDpa : pratinjau.blud.total
    const bagianLabel = [...namaSumberNonBlud]
    if (bludDipakai) bagianLabel.push('BLUD')
    const label = bagianLabel.join(' & ')
    const nominal = nominalNonBlud + (bludDipakai ? nominalBlud : 0)

    if (nominal <= 0 && !bludDipakai) {
      peringatan.push(
        `Entitas "${namaEntitas}" tidak punya nominal pagu dan bukan penerima BLUD — lampiran tetap diisi, baris anggaran dilewati.`,
      )
      continue
    }

    if (!label) {
      peringatan.push(
        `Entitas "${namaEntitas}" hanya punya pagu tanpa sumber dana — baris anggaran dilewati, isi sumber dana manual.`,
      )
      continue
    }
    if (label.length > 50) {
      peringatan.push(
        `Label sumber "${label}" untuk "${namaEntitas}" lebih dari 50 huruf — baris anggaran tidak dimasukkan, rapikan manual.`,
      )
      continue
    }
    const asal = [
      namaSumberNonBlud.length > 0 || !bludDipakai ? 'Renaksi' : '',
      bludDipakai ? `Rekap PJ BLUD${pratinjau.blud.label ? ` (${pratinjau.blud.label})` : ''}` : '',
    ].filter(Boolean).join(' + ')
    const rincian: RincianAnggaran[] = []
    for (const r of subTerhitung.values()) {
      for (const s of totalPaguSubKegiatan([r]).perSumber) {
        if (kunciSumber(s.sumber) === 'blud' || s.nilai <= 0) continue
        rincian.push({
          renaksi_id: Number(r.id),
          uraian: namaTampil(r.sub_kegiatan ?? r.program),
          sumber: rapikanSumber(s.sumber) || LABEL_TANPA_SUMBER,
          pagu: s.nilai,
          dihitung: true,
        })
      }
    }
    for (const r of semuaSub.values()) {
      if (subTerhitung.has(Number(r.id))) continue
      rincian.push({
        renaksi_id: Number(r.id),
        uraian: namaTampil(r.sub_kegiatan ?? r.program),
        sumber: rapikanSumber(totalPaguSubKegiatan([r]).perSumber.find(s => kunciSumber(s.sumber) !== 'blud')?.sumber) || LABEL_TANPA_SUMBER,
        pagu: totalPaguSubKegiatan([r]).perSumber
          .filter(s => kunciSumber(s.sumber) !== 'blud')
          .reduce((a, s) => a + s.nilai, 0),
        dihitung: false,
        alasan: idPjTidakJelas.has(Number(r.id))
          ? 'PJ sub-kegiatan bentrok atau tidak jelas'
          : 'Bukan wilayah unit ini',
      })
    }
    const bludRincian: RincianBludAnggaran | undefined = bludDipakai
      ? {
        sumber: pratinjau.blud.sumber ?? '',
        versi: pratinjau.blud.versi ?? '',
        porsi: nominalBlud,
        dasar: denganBlud
          ? 'Porsi DPA/Pergeseran unit (dibagi sebanding bila beberapa entitas)'
          : fallbackBlud
            ? 'Porsi DPA/Pergeseran unit (satu entitas)'
            : 'Porsi Rekap PJ BLUD unit',
      }
      : undefined
    anggaran.push({
      level: levelPk,
      program: jalur.program,
      kegiatan: jalur.kegiatan,
      subkegiatan: jalur.subkegiatan,
      uraian: namaEntitas,
      keterangan_sumber: label,
      nominal,
      auto_filled_from_blud: bludDipakai,
      asal,
      rincian,
      ...(bludRincian ? { blud_rincian: bludRincian } : {}),
    })
  }

  return { lampiran, anggaran, dilewati, peringatan }
}
