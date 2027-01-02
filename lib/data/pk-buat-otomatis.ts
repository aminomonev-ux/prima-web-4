// lib/data/pk-buat-otomatis.ts — service BACA-SAJA pratinjau "Buat otomatis Form PK".
//
// Membaca Master Program/Sasaran tahun itu, Renaksi + tag PJ, Master PJ, unit kerja,
// pejabat Pihak Pertama/Kedua, lalu BLUD dari versi DPA/Pergeseran. Tidak menulis tabel
// apa pun; audit jejak dilakukan route.

import { randomUUID } from 'node:crypto'
import { queryMany, queryOne, sql, withTransaction } from '@/lib/data/db'
import { acquireBludLock } from '@/lib/data/locks'
import { listRencanaAksi } from '@/lib/data/rencana-aksi'
import { listRenaksiPj } from '@/lib/data/renaksi-pj'
import {
  buatDokumenBaru, getPejabatByUnit, listPejabatRingkas, pastikanRenaksiLampiranSah,
  PkDokumenSudahAdaError, PkRenaksiTidakDitemukanError,
} from '@/lib/data/pk'
import { DokumenCreateBodySchema, type DokumenCreateBody } from '@/lib/data/pk-schemas'
import type { PkLevel, PkUnitKerja, PkPejabat } from '@/lib/data/pk'
import {
  muatNominalBludTahun, nominalBludUnit, pilihanVersiBlud, type HasilNominalBlud,
} from '@/lib/data/pk-blud-nominal'
import { sumberPaguTahun } from '@/lib/blud/sumber-pagu'
import { toDateStr } from '@/lib/shared/waktu-wib'
import { kalimatSumberBlud, versiAwal, type SumberBlud, type VersiBlud } from '@/lib/pk/nominal-blud'
import {
  BATAS_UNIT_KESIAPAN, ringkasKesiapanUnit, type KesiapanBuatOtomatis, type KesiapanUnit,
} from '@/lib/pk/kesiapan'
import { cariBentrokPk, type DokumenLainPk } from '@/lib/pk/bentrok-pk'
import { hitungSidikSumber } from '@/lib/pk/sidik-sumber'
import { periksaKualitasMaster, type HasilKualitasMaster } from '@/lib/pk/kualitas-master'
import {
  bandingDrafTahunLalu, type DokumenTahunLalu, type HasilBandingTahunLalu,
} from '@/lib/pk/banding-pk-tahun-lalu'
import {
  barisSubMilikEntitas, idBarisMilikUnit, idSubPjTidakJelas, kunciEntitasBaris, kunciUnit,
  klasifikasiBarisRenaksi, LEVEL_RENAKSI, susunDrafPk, totalPaguSubKegiatan,
  type BarisKlasifikasi, type BarisPkSumber, type DrafBuatOtomatis, type HasilUnitBatch,
  type PratinjauBuatOtomatis, type StatusUnitBatch,
} from '@/lib/pk/buat-otomatis'
import type { BarisProgramPk, BarisSasaranPk, RaSasaranSrc } from '@/lib/pk/selaras-renaksi'
import type { BarisPjHierarki, PejabatPjRingkas } from '@/lib/renaksi/pj'
import { kunciSumber, type RincianPagu } from '@/lib/renaksi/pagu'

export interface InputPratinjauBuatOtomatis {
  tahun: number
  unit: string
  jenis_pk: 'MURNI' | 'PERUBAHAN'
  penerima_blud?: string | null
  sumber_blud?: SumberBlud
  versi_blud?: string
}

export type HasilPratinjauBuatOtomatis =
  | { ok: true; pratinjau: PratinjauBuatOtomatis }
  | {
      ok: false
      code: 'UNIT_TIDAK_SAH' | 'MASTER_BELUM_LENGKAP' | 'PK_SUDAH_ADA' | 'VERSI_BLUD_TIDAK_SAH'
      message: string
      dokumen_id?: number
      kurang?: ('program' | 'sasaran')[]
    }

type UnitRingkas = Pick<PkUnitKerja, 'nama_unit' | 'level' | 'atasan_default' | 'active' | 'selectable_as_pertama'>

const LEVELS = ['tujuan', 'sasaran', 'program', 'kegiatan', 'sub-kegiatan'] as const

function tentukanPenerimaBludBawaan(
  klasifikasi: readonly BarisKlasifikasi[],
  renaksi: readonly BarisPkSumber[],
  levelPk: PkLevel,
  milikUnit: ReadonlySet<number>,
): string | null {
  const kandidat = new Set<string>()
  const levelRa = LEVEL_RENAKSI[levelPk]
  for (const k of klasifikasi) {
    if (k.status !== 'cocok' || k.alasan.some(a => a.kode === 'entitas_hilang')) continue
    const barisEntitas = renaksi.filter(r => r.level === levelRa && kunciEntitasBaris(levelPk, r) === k.entitas_key)
    if (barisEntitas.length === 0) continue
    const total = totalPaguSubKegiatan(
      barisSubMilikEntitas(renaksi, levelPk, barisEntitas[0], { milik_unit: milikUnit }),
    )
    if (total.perSumber.some(s => kunciSumber(s.sumber) === 'blud' && s.nilai > 0)) {
      kandidat.add(k.entitas_key)
    }
  }
  return kandidat.size === 1 ? [...kandidat][0] : null
}

/** Pejabat unit; bila kosong, coba unit bernama sama dengan awalan Plt./Plh./Pjs. */
async function pejabatUnitAtauPlt(
  namaUnit: string | null,
  units: readonly UnitRingkas[],
  tahun: string,
): Promise<PkPejabat | null> {
  if (!namaUnit) return null
  const kunci = kunciUnit(namaUnit)
  const kandidat = [
    namaUnit,
    ...units.filter(u => u.nama_unit !== namaUnit && kunciUnit(u.nama_unit) === kunci).map(u => u.nama_unit),
  ]
  for (const nama of kandidat) {
    const pejabat = await getPejabatByUnit(nama, tahun)
    if (pejabat) return pejabat
  }
  return null
}

interface BarisRenaksiKonteksUnit {
  id: number | string
  level: string
  program: string
  kegiatan: string | null
  sub_kegiatan: string | null
  tujuan: string | null
  sasaran: string | null
  induk_indikator_id: number | string | null
  pj_id: number | string | null
  outcome_program: string | null
  outcome_kegiatan: string | null
  outcome_sub_kegiatan: string | null
  indikator: string
  satuan: string | null
  target_tahunan: string | number | null
}

export interface KonteksUnitBanding {
  unitLevel: PkLevel | null
  milikUnit: Set<number>
  raRows: RaSasaranSrc[]
}

/** Konteks unit untuk pembanding lampiran: baris Renaksi yang PJ efektifnya di wilayah unit. */
export async function muatKonteksUnitBanding(tahun: number, namaUnit: string): Promise<KonteksUnitBanding> {
  const [units, pjMaster, pejabat, rows] = await Promise.all([
    queryMany<UnitRingkas>(sql`
      SELECT nama_unit, level, atasan_default, active, selectable_as_pertama
      FROM pk_unit_kerja
      ORDER BY urutan, nama_unit
    `),
    listRenaksiPj(true),
    listPejabatRingkas(String(tahun)),
    queryMany<BarisRenaksiKonteksUnit>(sql`
      SELECT id, level, program, kegiatan, sub_kegiatan, tujuan, sasaran,
             induk_indikator_id, pj_id,
             outcome_program, outcome_kegiatan, outcome_sub_kegiatan,
             indikator, satuan, target_tahunan
      FROM rencana_aksi
      WHERE tahun = ${Number(tahun)}
    `),
  ])
  const raRows: RaSasaranSrc[] = rows.map(r => ({
    id: Number(r.id),
    level: r.level,
    program: r.program ?? '',
    kegiatan: r.kegiatan ?? null,
    sub_kegiatan: r.sub_kegiatan ?? null,
    induk_indikator_id: r.induk_indikator_id == null ? null : Number(r.induk_indikator_id),
    outcome_program: r.outcome_program ?? null,
    outcome_kegiatan: r.outcome_kegiatan ?? null,
    outcome_sub_kegiatan: r.outcome_sub_kegiatan ?? null,
    indikator: r.indikator ?? '',
    satuan: r.satuan ?? '',
    target_tahunan: r.target_tahunan ?? '0',
  }))
  const unit = units.find(u => u.nama_unit === namaUnit)
  if (!unit) return { unitLevel: null, milikUnit: new Set(), raRows }
  const rowsPj: BarisPjHierarki[] = rows.map(r => ({
    id: Number(r.id), level: r.level as BarisPjHierarki['level'],
    program: r.program ?? '', kegiatan: r.kegiatan ?? null, sub_kegiatan: r.sub_kegiatan ?? null,
    tujuan: r.tujuan ?? null, sasaran: r.sasaran ?? null,
    induk_indikator_id: r.induk_indikator_id == null ? null : Number(r.induk_indikator_id),
    pj_id: r.pj_id == null ? null : Number(r.pj_id),
  }))
  const milikUnit = new Set(idBarisMilikUnit({
    rows: rowsPj, pj: pjMaster, units, unit_terpilih: unit.nama_unit, pejabat,
  }))
  return { unitLevel: unit.level, milikUnit, raRows }
}

function headerDariPejabat(p1: PkPejabat | null, p2: PkPejabat | null, unitKedua: string | null) {
  return {
    unit_kedua: unitKedua ?? '',
    nama_pertama: p1?.nama ?? '',
    jabatan_pertama: p1?.jabatan ?? '',
    pangkat_pertama: p1?.pangkat ?? '',
    nip_pertama: p1?.nip ?? '',
    nama_kedua: p2?.nama ?? '',
    jabatan_kedua: p2?.jabatan ?? '',
    pangkat_kedua: p2?.pangkat ?? '',
    nip_kedua: p2?.nip ?? '',
  }
}

function bludDariNominal(
  hasil: HasilNominalBlud, sumberBlud: SumberBlud, versiBlud: string, tahun: number, tersedia: VersiBlud[],
): PratinjauBuatOtomatis['blud'] {
  if (hasil.status === 'OK') {
    return {
      status: 'OK', total: hasil.total, sumber: sumberBlud, versi: versiBlud,
      perubahan_ke: hasil.perubahan_ke,
      label: kalimatSumberBlud(sumberBlud, versiBlud, hasil.perubahan_ke, tahun),
      tersedia,
    }
  }
  if (hasil.status === 'BELUM_DIPETAKAN') {
    return {
      status: 'BELUM_DIPETAKAN', total: 0, sumber: sumberBlud, versi: versiBlud,
      perubahan_ke: null, label: 'Unit belum dipetakan ke PJ BLUD di Master Unit Kerja', tersedia,
    }
  }
  if (hasil.status === 'UNIT_TIDAK_DIKENAL') {
    return {
      status: 'UNIT_TIDAK_DIKENAL', total: 0, sumber: sumberBlud, versi: versiBlud,
      perubahan_ke: null, label: 'Unit kerja tidak dikenal di Master Unit Kerja', tersedia,
    }
  }
  return {
    status: 'VERSI_TIDAK_ADA', total: 0, sumber: sumberBlud, versi: versiBlud,
    perubahan_ke: null, label: 'Versi BLUD tidak ada atau kosong', tersedia,
  }
}

function susunRenaksiTahun(semuaRenaksi: readonly Awaited<ReturnType<typeof listRencanaAksi>>[number][]) {
  const renaksi: BarisPkSumber[] = semuaRenaksi.map(r => {
    const denganPagu = r as typeof r & { pagu_rincian?: RincianPagu[] | null }
    return {
      id: Number(r.id), level: r.level, program: r.program,
      kegiatan: r.kegiatan, sub_kegiatan: r.sub_kegiatan,
      tujuan: r.tujuan, sasaran: r.sasaran,
      induk_indikator_id: r.induk_indikator_id,
      anggaran_nominal: r.anggaran_nominal,
      pagu_rincian: denganPagu.pagu_rincian ?? null,
      outcome_program: r.outcome_program, outcome_kegiatan: r.outcome_kegiatan,
      outcome_sub_kegiatan: r.outcome_sub_kegiatan,
      indikator: r.indikator, satuan: r.satuan, target_tahunan: r.target_tahunan,
    }
  })
  const rowsPj = renaksi.map(r => ({
    id: Number(r.id), level: r.level, program: r.program,
    kegiatan: r.kegiatan ?? null, sub_kegiatan: r.sub_kegiatan ?? null,
    tujuan: r.tujuan ?? null, sasaran: r.sasaran ?? null,
    induk_indikator_id: r.induk_indikator_id ?? null, pj_id: null as number | null,
    outcome_program: r.outcome_program ?? null,
    outcome_kegiatan: r.outcome_kegiatan ?? null,
    outcome_sub_kegiatan: r.outcome_sub_kegiatan ?? null,
  }))
  const pjByRenaksiId = new Map(semuaRenaksi.map(r => [Number(r.id), r.pj_id ?? null]))
  for (const r of rowsPj) r.pj_id = pjByRenaksiId.get(Number(r.id)) ?? null
  return { renaksi, rowsPj }
}

export interface KonteksTahunBuatOtomatis {
  tahun: number
  units: UnitRingkas[]
  masterProgram: Pick<BarisProgramPk, 'program' | 'kegiatan' | 'subkegiatan' | 'level'>[]
  masterSasaran: BarisSasaranPk[]
  pjMaster: Awaited<ReturnType<typeof listRenaksiPj>>
  pejabat: Awaited<ReturnType<typeof listPejabatRingkas>>
  renaksi: BarisPkSumber[]
  rowsPj: ReturnType<typeof susunRenaksiTahun>['rowsPj']
  tersedia: VersiBlud[]
  pagu: Awaited<ReturnType<typeof sumberPaguTahun>>
}

/** Data setahun yang sama untuk semua unit — dimuat sekali per permintaan (tidak ada cache lintas permintaan). */
export async function muatKonteksTahunBuatOtomatis(tahun: number): Promise<KonteksTahunBuatOtomatis> {
  const [units, masterProgram, masterSasaran, pjMaster, pejabat, semuaRenaksi, tersedia, pagu] = await Promise.all([
    queryMany<UnitRingkas>(sql`
      SELECT nama_unit, level, atasan_default, active, selectable_as_pertama
      FROM pk_unit_kerja
      ORDER BY urutan, nama_unit
    `),
    queryMany<Pick<BarisProgramPk, 'program' | 'kegiatan' | 'subkegiatan' | 'level'>>(sql`
      SELECT program, kegiatan, subkegiatan, level
      FROM pk_program
      WHERE tahun = ${tahun}
      ORDER BY program, kegiatan, subkegiatan
    `),
    queryMany<BarisSasaranPk>(sql`
      SELECT program, indikator_program, target_program, satuan_program,
             kegiatan, indikator_kegiatan, target_kegiatan, satuan_kegiatan,
             subkegiatan, indikator_subkegiatan, target_subkegiatan, satuan_subkegiatan
      FROM pk_sasaran
      WHERE tahun = ${tahun}
      ORDER BY program, kegiatan, subkegiatan, id
    `),
    listRenaksiPj(true),
    listPejabatRingkas(String(tahun)),
    Promise.all(LEVELS.map(l => listRencanaAksi(tahun, l))).then(r => r.flat()),
    pilihanVersiBlud(tahun),
    sumberPaguTahun(sql, tahun),
  ])
  const { renaksi, rowsPj } = susunRenaksiTahun(semuaRenaksi)
  return { tahun, units, masterProgram, masterSasaran, pjMaster, pejabat, renaksi, rowsPj, tersedia, pagu }
}

async function muatDokumenLainUntukBentrok(tahun: number, jenis_pk: string): Promise<DokumenLainPk[]> {
  const docs = await queryMany<{ id: number; unit_pertama: string; status: 'DRAFT' | 'FINAL' }>(sql`
    SELECT id, unit_pertama, status FROM pk_dokumen
    WHERE tahun = ${tahun} AND jenis_pk = ${jenis_pk}
    ORDER BY id LIMIT 300
  `)
  if (docs.length === 0) return []
  const ids = docs.map(d => Number(d.id))
  const [lampiran, anggaran] = await Promise.all([
    queryMany<{ dokumen_id: number; renaksi_id: number | null; uraian: string }>(sql`
      SELECT dokumen_id, renaksi_id, uraian FROM pk_dokumen_lampiran
      WHERE dokumen_id IN (${ids}) AND renaksi_id IS NOT NULL
    `),
    queryMany<{
      dokumen_id: number; level: string; program: string | null; kegiatan: string | null;
      subkegiatan: string | null; uraian: string; auto_filled_from_blud: boolean | number;
      keterangan_sumber: string;
    }>(sql`
      SELECT dokumen_id, level, program, kegiatan, subkegiatan, uraian,
             auto_filled_from_blud, keterangan_sumber
      FROM pk_dokumen_anggaran WHERE dokumen_id IN (${ids})
    `),
  ])
  return docs.map(d => ({
    id: Number(d.id), unit_pertama: d.unit_pertama, status: d.status, jenis_pk,
    lampiran: lampiran.filter(l => Number(l.dokumen_id) === Number(d.id)).map(l => ({
      renaksi_id: l.renaksi_id == null ? null : Number(l.renaksi_id), uraian: l.uraian,
    })),
    anggaran: anggaran.filter(a => Number(a.dokumen_id) === Number(d.id)).map(a => ({
      level: a.level, program: a.program, kegiatan: a.kegiatan, subkegiatan: a.subkegiatan,
      uraian: a.uraian, auto_filled_from_blud: !!a.auto_filled_from_blud,
      keterangan_sumber: a.keterangan_sumber,
    })),
  }))
}

export async function muatPratinjauDariKonteks(
  konteks: KonteksTahunBuatOtomatis,
  input: InputPratinjauBuatOtomatis,
  opsi: {
    tanpaBentrok?: boolean
    tanpaSidik?: boolean
    hitungBlud?: (unit: string, sumber: SumberBlud, versi: string) => Promise<HasilNominalBlud>
  } = {},
): Promise<HasilPratinjauBuatOtomatis> {
  const { tahun, units, masterProgram, masterSasaran, pjMaster, pejabat, renaksi, rowsPj, tersedia, pagu } = konteks
  const unit = units.find(u => u.nama_unit === input.unit)
  if (!unit || !unit.active || !unit.selectable_as_pertama) {
    return {
      ok: false, code: 'UNIT_TIDAK_SAH',
      message: `Unit "${input.unit}" tidak sah sebagai Pihak Pertama (tidak aktif atau tidak dapat dipilih).`,
    }
  }

  if (masterProgram.length === 0 || masterSasaran.length === 0) {
    const kurang: ('program' | 'sasaran')[] = []
    if (masterProgram.length === 0) kurang.push('program')
    if (masterSasaran.length === 0) kurang.push('sasaran')
    return {
      ok: false, code: 'MASTER_BELUM_LENGKAP',
      message: `Master ${kurang.map(k => k === 'program' ? 'Program' : 'Sasaran').join(' & ')} tahun ${tahun} masih kosong. Impor dari menu Import Renaksi dulu.`,
      kurang,
    }
  }

  const dokumen = await queryOne<{ id: number }>(sql`
    SELECT id FROM pk_dokumen
    WHERE tahun = ${tahun} AND unit_pertama = ${unit.nama_unit} AND jenis_pk = ${input.jenis_pk}
    ORDER BY id LIMIT 1
  `)
  if (dokumen) {
    return {
      ok: false, code: 'PK_SUDAH_ADA',
      message: `Dokumen PK ${input.jenis_pk} ${unit.nama_unit} tahun ${tahun} sudah ada (ID ${dokumen.id}). Buka Riwayat untuk menyunting.`,
      dokumen_id: Number(dokumen.id),
    }
  }

  const [pejabat1, pejabat2] = await Promise.all([
    pejabatUnitAtauPlt(unit.nama_unit, units, String(tahun)),
    pejabatUnitAtauPlt(unit.atasan_default, units, String(tahun)),
  ])

  if (input.sumber_blud || input.versi_blud) {
    const ada = tersedia.some(v => v.sumber === input.sumber_blud && v.versi === input.versi_blud)
    if (!input.sumber_blud || !input.versi_blud || !ada) {
      return {
        ok: false, code: 'VERSI_BLUD_TIDAK_SAH',
        message: `Versi BLUD ${input.sumber_blud ?? '-'} ${input.versi_blud ?? '-'} tidak ada untuk tahun ${tahun}.`,
      }
    }
  }

  let sumberBlud: SumberBlud | null = null
  let versiBlud: string | null = null
  if (input.sumber_blud && input.versi_blud) {
    sumberBlud = input.sumber_blud
    versiBlud = input.versi_blud
  } else {
    const dariPagu = pagu.sumber === 'KOSONG' || !pagu.versi
      ? null
      : tersedia.find(v =>
          v.versi === pagu.versi
          && v.sumber === (pagu.sumber === 'DPA' ? 'dpa' : 'pergeseran'))
    const awal = dariPagu ?? versiAwal(tersedia)
    if (awal) {
      sumberBlud = awal.sumber
      versiBlud = awal.versi
    }
  }

  let blud: PratinjauBuatOtomatis['blud']
  if (!sumberBlud || !versiBlud) {
    blud = {
      status: 'VERSI_TIDAK_ADA', total: 0, sumber: null, versi: null,
      perubahan_ke: null, label: 'Belum ada versi DPA/Pergeseran', tersedia,
    }
  } else {
    const hitung = opsi.hitungBlud ?? ((u: string, s: SumberBlud, v: string) => nominalBludUnit(u, tahun, s, v))
    const hasil = await hitung(unit.nama_unit, sumberBlud, versiBlud)
    blud = bludDariNominal(hasil, sumberBlud, versiBlud, tahun, tersedia)
  }

  const rowsPjInput = rowsPj as Parameters<typeof klasifikasiBarisRenaksi>[0]['rows']
  const klasifikasi = klasifikasiBarisRenaksi({
    rows: rowsPjInput,
    pj: pjMaster,
    units,
    unit_terpilih: unit.nama_unit,
    level_unit: unit.level,
    masterProgram,
    masterSasaran,
    pejabat,
  })

  const milikUnit = new Set(idBarisMilikUnit({
    rows: rowsPjInput,
    pj: pjMaster,
    units,
    unit_terpilih: unit.nama_unit,
    pejabat,
  }))
  const penerimaBludBawaan = input.penerima_blud !== undefined
    ? (input.penerima_blud?.trim() || null)
    : tentukanPenerimaBludBawaan(klasifikasi, renaksi, unit.level, milikUnit)

  const pratinjau: PratinjauBuatOtomatis = {
    tahun,
    unit: unit.nama_unit,
    level: unit.level,
    jenis_pk: input.jenis_pk,
    header: headerDariPejabat(pejabat1, pejabat2, unit.atasan_default),
    klasifikasi,
    renaksi,
    masterProgram,
    masterSasaran,
    blud,
    penerimaBludBawaan,
    peringatan: [],
    barisMilikUnit: [...milikUnit],
    subPjTidakJelas: idSubPjTidakJelas(rowsPjInput),
  }

  if (!opsi.tanpaSidik) {
    pratinjau.sidik_sumber = hitungSidikSumber({ ...konteks, jenis_pk: input.jenis_pk, unit: unit.nama_unit })
    pratinjau.pratinjau_pada = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short',
    }).format(new Date()) + ' WIB'
  }

  if (!opsi.tanpaBentrok) {
    try {
      const drafAuto = susunDrafPk(pratinjau, {
        ikut_perlu_dicek: new Set<number>(), penerima_blud: null,
        entitas_dipilih: null, blud_otomatis: true,
      })
      const lain = await muatDokumenLainUntukBentrok(tahun, input.jenis_pk)
      pratinjau.bentrok = cariBentrokPk({ draf: drafAuto, dokumen_lain: lain })
    } catch (err) {
      console.error('[muatPratinjauBuatOtomatis] bentrok', err)
    }
  }

  return { ok: true, pratinjau }
}

export async function muatPratinjauBuatOtomatis(
  input: InputPratinjauBuatOtomatis,
): Promise<HasilPratinjauBuatOtomatis> {
  const konteks = await muatKonteksTahunBuatOtomatis(Number(input.tahun))
  return muatPratinjauDariKonteks(konteks, input)
}

/**
 * Panel kesiapan semua unit Pihak Pertama — BACA-SAJA. Data tahun (unit, Master, Renaksi, PJ,
 * pejabat, BLUD) dimuat sekali lalu diklasifikasi per unit memakai mesin yang sama dengan
 * pratinjau/batch. Tidak memuat nama/NIP pejabat; hanya boolean kelengkapan.
 */
export async function muatKesiapanBuatOtomatis(
  input: { tahun: number; jenis_pk: 'MURNI' | 'PERUBAHAN' },
): Promise<KesiapanBuatOtomatis> {
  const tahun = Number(input.tahun)
  const [units, masterProgram, masterSasaran, pjMaster, pejabatTahun, semuaRenaksi, tersedia, pagu, dokumenRows] = await Promise.all([
    queryMany<UnitRingkas>(sql`
      SELECT nama_unit, level, atasan_default, active, selectable_as_pertama
      FROM pk_unit_kerja
      ORDER BY urutan, nama_unit
    `),
    queryMany<Pick<BarisProgramPk, 'program' | 'kegiatan' | 'subkegiatan' | 'level'>>(sql`
      SELECT program, kegiatan, subkegiatan, level
      FROM pk_program
      WHERE tahun = ${tahun}
      ORDER BY program, kegiatan, subkegiatan
    `),
    queryMany<BarisSasaranPk>(sql`
      SELECT program, indikator_program, target_program, satuan_program,
             kegiatan, indikator_kegiatan, target_kegiatan, satuan_kegiatan,
             subkegiatan, indikator_subkegiatan, target_subkegiatan, satuan_subkegiatan
      FROM pk_sasaran
      WHERE tahun = ${tahun}
      ORDER BY program, kegiatan, subkegiatan, id
    `),
    listRenaksiPj(true),
    queryMany<{ unit_kerja: string; nama: string; jabatan: string; nip: string | null }>(sql`
      SELECT unit_kerja, nama, jabatan, nip
      FROM pk_pejabat
      WHERE tahun = ${String(tahun)} AND is_active = TRUE
      ORDER BY id
    `),
    Promise.all(LEVELS.map(l => listRencanaAksi(tahun, l))).then(r => r.flat()),
    pilihanVersiBlud(tahun),
    sumberPaguTahun(sql, tahun),
    queryMany<{ id: number; unit_pertama: string }>(sql`
      SELECT id, unit_pertama FROM pk_dokumen
      WHERE tahun = ${tahun} AND jenis_pk = ${input.jenis_pk}
      ORDER BY id
    `),
  ])
  const masterProgramAda = masterProgram.length > 0
  const masterSasaranAda = masterSasaran.length > 0
  const masterLengkap = masterProgramAda && masterSasaranAda

  const pejabatRingkas: PejabatPjRingkas[] = pejabatTahun.map(p => ({
    nama: p.nama, nip: p.nip, unit_kerja: p.unit_kerja, tahun: String(tahun),
  }))
  const petaPejabat = new Map<string, { nama: string; jabatan: string }>()
  for (const p of pejabatTahun) if (!petaPejabat.has(p.unit_kerja)) petaPejabat.set(p.unit_kerja, p)
  const cariPejabat = (namaUnit: string | null): { nama: string; jabatan: string } | null => {
    if (!namaUnit) return null
    const kunci = kunciUnit(namaUnit)
    const kandidat = [
      namaUnit,
      ...units.filter(u => u.nama_unit !== namaUnit && kunciUnit(u.nama_unit) === kunci).map(u => u.nama_unit),
    ]
    for (const nama of kandidat) {
      const p = petaPejabat.get(nama)
      if (p) return p
    }
    return null
  }
  const pejabatLengkap = (p: { nama: string; jabatan: string } | null): boolean =>
    !!p && p.nama.trim() !== '' && p.jabatan.trim() !== ''

  let sumberBlud: SumberBlud | null = null
  let versiBlud: string | null = null
  if (tersedia.length > 0 && pagu.sumber !== 'KOSONG' && pagu.versi) {
    const dariPagu = tersedia.find(v => v.versi === pagu.versi
      && v.sumber === (pagu.sumber === 'DPA' ? 'dpa' : 'pergeseran'))
    const awal = dariPagu ?? versiAwal(tersedia)
    if (awal) { sumberBlud = awal.sumber; versiBlud = awal.versi }
  }
  const hitungBlud = sumberBlud && versiBlud
    ? await muatNominalBludTahun(tahun, sumberBlud, versiBlud)
    : null

  const { renaksi, rowsPj } = susunRenaksiTahun(semuaRenaksi)
  const rowsPjInput = rowsPj as Parameters<typeof klasifikasiBarisRenaksi>[0]['rows']
  const subPjTidakJelas = idSubPjTidakJelas(rowsPjInput)

  const dokumenByUnit = new Map<string, number>()
  for (const d of dokumenRows) {
    if (!dokumenByUnit.has(d.unit_pertama)) dokumenByUnit.set(d.unit_pertama, Number(d.id))
  }

  const unitPilihan = units.filter(u => u.active && u.selectable_as_pertama)
  const unitDihitung = unitPilihan.slice(0, BATAS_UNIT_KESIAPAN)
  const hasilUnit: KesiapanUnit[] = []

  for (const u of unitDihitung) {
    const klasifikasi = klasifikasiBarisRenaksi({
      rows: rowsPjInput, pj: pjMaster, units, unit_terpilih: u.nama_unit,
      level_unit: u.level, masterProgram, masterSasaran, pejabat: pejabatRingkas,
    })
    const milikUnit = new Set(idBarisMilikUnit({
      rows: rowsPjInput, pj: pjMaster, units, unit_terpilih: u.nama_unit, pejabat: pejabatRingkas,
    }))
    const blud: PratinjauBuatOtomatis['blud'] = sumberBlud && versiBlud && hitungBlud
      ? bludDariNominal(hitungBlud(u.nama_unit), sumberBlud, versiBlud, tahun, tersedia)
      : {
        status: 'VERSI_TIDAK_ADA', total: 0, sumber: null, versi: null,
        perubahan_ke: null, label: 'Belum ada versi DPA/Pergeseran', tersedia,
      }

    const p1 = cariPejabat(u.nama_unit)
    const p2 = cariPejabat(u.atasan_default)
    const p1Lengkap = pejabatLengkap(p1)
    const p2Lengkap = !!u.atasan_default && pejabatLengkap(p2)

    const pratinjau: PratinjauBuatOtomatis = {
      tahun, unit: u.nama_unit, level: u.level, jenis_pk: input.jenis_pk,
      header: {
        unit_kedua: u.atasan_default ?? '',
        nama_pertama: p1?.nama ?? '', jabatan_pertama: p1?.jabatan ?? '',
        pangkat_pertama: '', nip_pertama: '',
        nama_kedua: p2?.nama ?? '', jabatan_kedua: p2?.jabatan ?? '',
        pangkat_kedua: '', nip_kedua: '',
      },
      klasifikasi, renaksi, masterProgram, masterSasaran, blud,
      penerimaBludBawaan: null, peringatan: [],
      barisMilikUnit: [...milikUnit], subPjTidakJelas,
    }
    const draf = susunDrafPk(pratinjau, {
      ikut_perlu_dicek: new Set<number>(), penerima_blud: null,
      entitas_dipilih: null, blud_otomatis: true,
    })
    const masterCocok = klasifikasi.length > 0
      && !klasifikasi.some(k => k.alasan.some(a => a.kode === 'entitas_hilang'))
    const ringkas = ringkasKesiapanUnit({
      klasifikasi,
      dokumen_id: dokumenByUnit.get(u.nama_unit),
      master_lengkap: masterLengkap,
      pejabat_pertama_lengkap: p1Lengkap,
      pejabat_kedua_lengkap: p2Lengkap,
      master_cocok: masterCocok,
      jumlah_lampiran: draf.lampiran.length,
      jumlah_dilewati: draf.dilewati.length,
      ada_peringatan: draf.peringatan.length > 0,
    })
    hasilUnit.push({
      unit: u.nama_unit, level: u.level, ...ringkas,
      pejabat_pertama_lengkap: p1Lengkap, pejabat_kedua_lengkap: p2Lengkap,
      jumlah_lampiran: draf.lampiran.length, jumlah_dilewati: draf.dilewati.length,
      blud: { status: blud.status, total: blud.total, sumber: blud.sumber, versi: blud.versi },
    })
  }

  return {
    tahun, jenis_pk: input.jenis_pk,
    dihitung_pada: new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short',
    }).format(new Date()) + ' WIB',
    master: { program: masterProgramAda, sasaran: masterSasaranAda },
    total_unit: unitPilihan.length,
    unit: hasilUnit,
  }
}

/** Sidik data sumber terkini untuk deteksi data basi saat Simpan (409 PK_DATA_BASI). */
export async function sidikTerkiniBuatOtomatis(input: {
  tahun: number
  unit: string
  jenis_pk: 'MURNI' | 'PERUBAHAN'
}): Promise<string> {
  const konteks = await muatKonteksTahunBuatOtomatis(input.tahun)
  return hitungSidikSumber({ ...konteks, jenis_pk: input.jenis_pk, unit: input.unit })
}

export interface InputBatchBuatOtomatis {
  tahun: number
  jenis_pk: 'MURNI' | 'PERUBAHAN'
  units: readonly string[]
  tanggal_dokumen: string
  userId: number
}

function hasilUnit(
  unit: string,
  status: StatusUnitBatch,
  message: string,
  draf?: DrafBuatOtomatis,
  dokumenId?: number,
): HasilUnitBatch {
  return {
    unit, status, message,
    ...(dokumenId ? { dokumen_id: dokumenId } : {}),
    ...(draf ? {
      jumlah_lampiran: draf.lampiran.length,
      jumlah_anggaran: draf.anggaran.length,
      jumlah_dilewati: draf.dilewati.length,
      peringatan: draf.peringatan,
    } : {}),
  }
}

function alasanHeaderBelumLengkap(pratinjau: PratinjauBuatOtomatis): string | null {
  const h = pratinjau.header
  if (!h.nama_pertama.trim() || !h.jabatan_pertama.trim()) {
    return 'Pejabat Pihak Pertama belum diisi di Master Pejabat.'
  }
  if (!h.unit_kedua.trim()) return 'Unit atasan belum diatur di Master Unit Kerja.'
  if (!h.nama_kedua.trim() || !h.jabatan_kedua.trim()) {
    return 'Pejabat Pihak Kedua (atasan) belum diisi di Master Pejabat.'
  }
  return null
}

/**
 * Buat dokumen PK DRAFT untuk beberapa Pihak Pertama sekaligus. Setiap unit memakai jalur yang
 * sama dengan pratinjau satu unit: `muatPratinjauBuatOtomatis` lalu `susunDrafPk` mode otomatis
 * (checklist semua entitas, BLUD otomatis, "Perlu dicek" tidak dicentang). Aturan pemisahan
 * outcome program, BLUD hanya ke entitas bersumber BLUD, dan satu baris anggaran per program
 * otomatis ikut karena tidak ada penyusunan ulang di sini.
 */
export interface HasilBatchBuatOtomatis {
  batch_id: string
  hasil: HasilUnitBatch[]
}

export async function buatBatchBuatOtomatis(
  input: InputBatchBuatOtomatis,
): Promise<HasilBatchBuatOtomatis> {
  const batchId = randomUUID()
  const hasil: HasilUnitBatch[] = []
  const konteks = await muatKonteksTahunBuatOtomatis(input.tahun)
  const cacheBlud = new Map<string, (unitKerja: string) => HasilNominalBlud>()
  const hitungBlud = async (unit: string, sumber: SumberBlud, versi: string): Promise<HasilNominalBlud> => {
    const kunci = `${sumber}|${versi}`
    let hitung = cacheBlud.get(kunci)
    if (!hitung) {
      hitung = await muatNominalBludTahun(input.tahun, sumber, versi)
      cacheBlud.set(kunci, hitung)
    }
    return hitung(unit)
  }

  for (const unit of input.units) {
    const pratinjauHasil = await muatPratinjauDariKonteks(konteks, {
      tahun: input.tahun,
      unit,
      jenis_pk: input.jenis_pk,
    }, { tanpaBentrok: true, tanpaSidik: true, hitungBlud })
    if (!pratinjauHasil.ok) {
      hasil.push(hasilUnit(
        unit,
        pratinjauHasil.code === 'PK_SUDAH_ADA' ? 'sudah_ada' : 'gagal',
        pratinjauHasil.message,
        undefined,
        pratinjauHasil.dokumen_id,
      ))
      continue
    }

    const pratinjau = pratinjauHasil.pratinjau
    const draf = susunDrafPk(pratinjau, {
      ikut_perlu_dicek: new Set<number>(),
      penerima_blud: null,
      entitas_dipilih: null,
      blud_otomatis: true,
    })

    if (draf.lampiran.length === 0) {
      hasil.push(hasilUnit(
        unit, 'dilewati',
        `Tidak ada entitas siap dibuat: ${draf.dilewati.length} baris dilewati atau perlu dicek. Periksa unit ini lewat pratinjau satu unit.`,
        draf,
      ))
      continue
    }

    const headerKurang = alasanHeaderBelumLengkap(pratinjau)
    if (headerKurang) {
      hasil.push(hasilUnit(unit, 'gagal', headerKurang, draf))
      continue
    }

    const h = pratinjau.header
    const body: DokumenCreateBody = {
      tahun: String(pratinjau.tahun),
      tanggal_dokumen: input.tanggal_dokumen,
      jenis_pk: pratinjau.jenis_pk,
      unit_pertama: pratinjau.unit,
      nama_pertama: h.nama_pertama,
      jabatan_pertama: h.jabatan_pertama,
      pangkat_pertama: h.pangkat_pertama || null,
      nip_pertama: h.nip_pertama || null,
      unit_kedua: h.unit_kedua,
      nama_kedua: h.nama_kedua,
      jabatan_kedua: h.jabatan_kedua,
      pangkat_kedua: h.pangkat_kedua || null,
      nip_kedua: h.nip_kedua || null,
      lampiran: draf.lampiran.map((l, i) => ({
        unit_kerja: pratinjau.unit,
        level: l.level,
        program: l.program,
        kegiatan: l.kegiatan,
        subkegiatan: l.subkegiatan,
        uraian: l.uraian,
        indikator: l.indikator,
        target: l.target,
        satuan: l.satuan,
        renaksi_id: l.renaksi_id ?? null,
        urutan: i,
      })),
      anggaran: draf.anggaran.map((a, i) => ({
        unit_kerja: pratinjau.unit,
        level: a.level,
        program: a.program,
        kegiatan: a.kegiatan,
        subkegiatan: a.subkegiatan,
        uraian: a.uraian,
        keterangan_sumber: a.keterangan_sumber,
        nominal: a.nominal,
        urutan: i,
        auto_filled_from_blud: a.auto_filled_from_blud,
      })),
    }

    const parsed = DokumenCreateBodySchema.safeParse(body)
    if (!parsed.success) {
      hasil.push(hasilUnit(
        unit, 'gagal',
        `Data dokumen tidak valid: ${parsed.error.issues[0]?.message ?? 'periksa isian.'}`,
        draf,
      ))
      continue
    }

    try {
      await pastikanRenaksiLampiranSah(parsed.data.tahun, parsed.data.lampiran)
      const id = await buatDokumenBaru(parsed.data, input.userId, { tolakGanda: true, batchId })
      hasil.push(hasilUnit(unit, 'dibuat', `Dokumen DRAFT #${id} dibuat.`, draf, id))
    } catch (err) {
      if (err instanceof PkDokumenSudahAdaError) {
        hasil.push(hasilUnit(
          unit, 'sudah_ada',
          `Dokumen PK sudah ada (ID ${err.dokumenId}) — tidak dibuat ganda.`, draf, err.dokumenId,
        ))
      } else if (err instanceof PkRenaksiTidakDitemukanError) {
        hasil.push(hasilUnit(unit, 'gagal', err.message, draf))
      } else {
        console.error('[buatBatchBuatOtomatis]', unit, err)
        hasil.push(hasilUnit(unit, 'gagal', 'Gagal membuat dokumen karena kesalahan server.', draf))
      }
    }
  }

  return { batch_id: batchId, hasil }
}

export interface HasilBatalBatchBuatOtomatis {
  dihapus: Array<{ id: number; unit: string; tahun: string }>
  dilewati: Array<{ id: number; alasan: string }>
}

/** Batalkan DRAFT hasil Buat otomatis milik pembuat sendiri (boleh lintas batch_id); FINAL/manual/orang lain dilewati. */
export async function batalkanBatchBuatOtomatis(input: {
  dokumen_ids: readonly number[]
  userId: number
}): Promise<HasilBatalBatchBuatOtomatis> {
  return await withTransaction(async ({ tx }): Promise<HasilBatalBatchBuatOtomatis> => {
    const ids = [...input.dokumen_ids]
    // L84: kunci tahun diambil lebih dulu (urutan sama dengan buatDokumenBaru) supaya
    // batal × batch tidak saling mengunci terbalik; baris dibaca ulang sesudah kunci dipegang.
    const tahunAwal = await tx`
      SELECT DISTINCT tahun FROM pk_dokumen WHERE id IN (${ids}) ORDER BY tahun
    ` as Array<{ tahun: string }>
    for (const r of tahunAwal) await acquireBludLock(tx, 'pk_dokumen', String(r.tahun))
    const rows = await tx`
      SELECT id, tahun, unit_pertama, status, created_by, batch_id
      FROM pk_dokumen WHERE id IN (${ids}) FOR UPDATE
    ` as Array<{
      id: number; tahun: string; unit_pertama: string; status: 'DRAFT' | 'FINAL';
      created_by: number | null; batch_id: string | null;
    }>
    const byId = new Map(rows.map(r => [Number(r.id), r]))
    const dihapus: HasilBatalBatchBuatOtomatis['dihapus'] = []
    const dilewati: HasilBatalBatchBuatOtomatis['dilewati'] = []
    const layak: typeof rows = []
    for (const id of ids) {
      const r = byId.get(Number(id))
      if (!r) { dilewati.push({ id: Number(id), alasan: 'Dokumen tidak ditemukan.' }); continue }
      if (Number(r.created_by) !== Number(input.userId)) {
        dilewati.push({ id: Number(id), alasan: 'Bukan dokumen Anda.' }); continue
      }
      if (!r.batch_id) { dilewati.push({ id: Number(id), alasan: 'Bukan DRAFT hasil Buat otomatis.' }); continue }
      if (r.status !== 'DRAFT') { dilewati.push({ id: Number(id), alasan: 'Dokumen sudah FINAL.' }); continue }
      layak.push(r)
    }
    for (const r of layak) {
      const del = await tx`
        DELETE FROM pk_dokumen
        WHERE id = ${Number(r.id)} AND created_by = ${input.userId}
          AND batch_id IS NOT NULL AND status = 'DRAFT' AND tahun = ${r.tahun}
      ` as unknown as Array<{ affectedRows?: number }>
      if ((del[0]?.affectedRows ?? 0) === 1) {
        dihapus.push({ id: Number(r.id), unit: r.unit_pertama, tahun: String(r.tahun) })
      } else {
        dilewati.push({ id: Number(r.id), alasan: 'Dokumen berubah saat akan dihapus.' })
      }
    }
    return { dihapus, dilewati }
  })
}

/** Diagnostik kualitas Master Program/Sasaran tahun itu (baca-saja). */
export async function muatKualitasMaster(tahun: number): Promise<HasilKualitasMaster & {
  tahun: number; dihitung_pada: string
}> {
  const konteks = await muatKonteksTahunBuatOtomatis(tahun)
  return {
    tahun,
    ...periksaKualitasMaster({
      masterProgram: konteks.masterProgram,
      masterSasaran: konteks.masterSasaran,
      renaksi: konteks.renaksi,
    }),
    dihitung_pada: new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short',
    }).format(new Date()) + ' WIB',
  }
}

/** Banding draf pratinjau unit dengan dokumen PK tahun sebelumnya (baca-saja). */
export async function muatBandingTahunLalu(input: {
  tahun: number
  unit: string
  jenis_pk: 'MURNI' | 'PERUBAHAN'
  dokumen_id?: number | null
}): Promise<HasilBandingTahunLalu & { tahun_lalu: number }> {
  const tahunLalu = input.tahun - 1
  const kosong: HasilBandingTahunLalu = {
    dokumen: null, pilihan: [], ringkasan: { baru: 0, hilang: 0, berubah: 0, sama: 0 }, baris: [],
  }
  if (tahunLalu < 2020) return { ...kosong, tahun_lalu: tahunLalu }

  const docs = await queryMany<{
    id: number; jenis_pk: string; status: 'DRAFT' | 'FINAL'; tanggal_dokumen: string
  }>(sql`
    SELECT id, jenis_pk, status, DATE_FORMAT(tanggal_dokumen, '%Y-%m-%d') AS tanggal_dokumen
    FROM pk_dokumen
    WHERE tahun = ${tahunLalu} AND unit_pertama = ${input.unit} AND jenis_pk = ${input.jenis_pk}
    ORDER BY FIELD(status, 'FINAL', 'DRAFT'), tanggal_dokumen DESC, id DESC
    LIMIT 10
  `)
  if (docs.length === 0) return { ...kosong, tahun_lalu: tahunLalu }
  const ids = docs.map(d => Number(d.id))
  const [lampiran, anggaran] = await Promise.all([
    queryMany<{
      dokumen_id: number; uraian: string; indikator: string | null; target: string | null; satuan: string | null
    }>(sql`
      SELECT dokumen_id, uraian, indikator, target, satuan
      FROM pk_dokumen_lampiran WHERE dokumen_id IN (${ids}) ORDER BY urutan, id
    `),
    queryMany<{
      dokumen_id: number; program: string | null; kegiatan: string | null; subkegiatan: string | null;
      uraian: string; keterangan_sumber: string | null; nominal: number | string;
      auto_filled_from_blud: boolean | number;
    }>(sql`
      SELECT dokumen_id, program, kegiatan, subkegiatan, uraian, keterangan_sumber,
             nominal, auto_filled_from_blud
      FROM pk_dokumen_anggaran WHERE dokumen_id IN (${ids}) ORDER BY urutan, id
    `),
  ])
  const dokumenLain: DokumenTahunLalu[] = docs.map(d => ({
    id: Number(d.id), jenis_pk: d.jenis_pk, status: d.status,
    tanggal_dokumen: toDateStr(d.tanggal_dokumen),
    lampiran: lampiran.filter(l => Number(l.dokumen_id) === Number(d.id)),
    anggaran: anggaran.filter(a => Number(a.dokumen_id) === Number(d.id)),
  }))

  const konteks = await muatKonteksTahunBuatOtomatis(input.tahun)
  const pratinjauHasil = await muatPratinjauDariKonteks(konteks, {
    tahun: input.tahun, unit: input.unit, jenis_pk: input.jenis_pk,
  }, { tanpaBentrok: true, tanpaSidik: true })
  if (!pratinjauHasil.ok) return { ...kosong, tahun_lalu: tahunLalu }
  const draf = susunDrafPk(pratinjauHasil.pratinjau, {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: null,
    entitas_dipilih: null, blud_otomatis: true,
  })
  return {
    ...bandingDrafTahunLalu({
      draf: { lampiran: draf.lampiran, anggaran: draf.anggaran },
      dokumen_lain: dokumenLain,
      dokumen_id: input.dokumen_id ?? null,
    }),
    tahun_lalu: tahunLalu,
  }
}
