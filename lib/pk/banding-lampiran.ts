// lib/pk/banding-lampiran.ts — lampiran dokumen PK dibandingkan dengan Rencana Aksi & Master Sasaran.
//
// PURE & aman-klien. Konsep: docs/konsep/pk/CONCEPT-pk-draft-selaras.md (butir 12 & 14).
// Pembanding dihitung dari ISI LAYAR form (seperti Tahap D), lalu penerap hanya mengubah state form
// (L78): yang menulis tetap tombol Simpan. Dokumen FINAL tidak memanggil pembanding ini.
//
// Pasangan dicari bertahap: isi sama persis → identitas (tingkat + jalur + sasaran + indikator) sama
// → tingkat + sasaran + indikator sama dan masing-masing tunggal. Baris kembar/ambigu tidak dinilai.

import { satuanTarget } from '@/lib/shared/target-renaksi'
import { rapikanIndikator, rapikanNamaEntitas } from '@/lib/shared/nama-resmi'
import { susunSasaranRenaksi, type RaSasaranSrc } from './selaras-renaksi'
import { targetDanSatuan, type LevelPk } from './tabel-word'

export interface BarisLampiranKonten {
  level: LevelPk
  program: string | null
  kegiatan: string | null
  subkegiatan: string | null
  uraian: string
  indikator: string | null
  target: string | null
  satuan: string | null
  /** Tautan indikator Renaksi (butir 19) — opsional, payload lama tanpa field. */
  renaksi_id?: number | null
  _deleted?: boolean
}

export type BarisLampiranSumber = Omit<BarisLampiranKonten, '_deleted'>

export interface BarisMasterLampiran {
  program?: string | null
  indikator_program?: string | null
  target_program?: string | null
  satuan_program?: string | null
  kegiatan?: string | null
  indikator_kegiatan?: string | null
  target_kegiatan?: string | null
  satuan_kegiatan?: string | null
  subkegiatan?: string | null
  indikator_subkegiatan?: string | null
  target_subkegiatan?: string | null
  satuan_subkegiatan?: string | null
  _deleted?: boolean
}

export interface KolomBedaLampiran {
  kolom: 'program' | 'kegiatan' | 'subkegiatan' | 'uraian' | 'indikator' | 'target' | 'satuan'
  label: string
  lama: string
  baru: string
}
export interface ItemLampiranBerubah {
  idx: number
  ke: BarisLampiranSumber
  kolom: KolomBedaLampiran[]
  /** Ada perbedaan target atau satuan (butir 14). */
  targetBeda: boolean
}
export interface HasilBandingLampiran {
  /** Baris lampiran yang isinya berbeda dari sumber. */
  berubah: ItemLampiranBerubah[]
  /** Baris sumber yang belum ada di lampiran. */
  baru: { kunci: string; baris: BarisLampiranSumber }[]
  /** Indeks baris lampiran yang sudah tidak ada di sumber. Hanya diberitahukan. */
  hilang: number[]
  /** Baris kembar/ambigu yang tidak bisa dipasangkan. */
  takBerpasangan: number
  /** Jumlah baris berubah yang target/satuannya berbeda. */
  targetBeda: number
}

export const kunciPilihLampiran = (awalan: string) => ({
  berubah: (idx: number) => `${awalan}u${idx}`,
  baru: (kunci: string) => `${awalan}b${kunci}`,
  hilang: (idx: number) => `${awalan}h${idx}`,
})

const teks = (s: string | null | undefined) => (s ?? '').trim()
const kNama = (s: string | null | undefined) => rapikanNamaEntitas(s ?? '').toLowerCase()
const kInd = (s: string | null | undefined) => rapikanIndikator(s ?? '').toLowerCase()
const kSatuan = (s: string | null | undefined) => satuanTarget(s ?? '').toLowerCase()

/** Angka dibaca dalam gaya Indonesia ("1.250", "12,5") supaya teks target sama nilainya dianggap sama. */
function kTarget(s: string | null | undefined): string {
  const t = teks(s)
  if (!t) return ''
  const tanpaRibu = /^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) ? t.replace(/\./g, '').replace(',', '.')
    : /^-?\d+,\d+$/.test(t) ? t.replace(',', '.') : t
  const n = Number(tanpaRibu)
  return Number.isFinite(n) ? String(n) : t.toLowerCase().replace(/\s+/g, ' ')
}

interface Normal {
  level: LevelPk
  jalur: string
  uraian: string
  indikator: string
  target: string
  satuan: string
}

function normalBaris(r: BarisLampiranKonten): Normal {
  const ts = targetDanSatuan({ target: r.target ?? null, satuan: r.satuan ?? null })
  return {
    level: r.level,
    jalur: [r.program, r.kegiatan, r.subkegiatan].map(kNama).join('|'),
    uraian: kNama(r.uraian),
    indikator: kInd(r.indikator),
    target: kTarget(ts.target),
    satuan: kSatuan(ts.satuan),
  }
}

const sidikBaris = (n: Normal) => [n.level, n.jalur, n.uraian, n.indikator].join('\u0001')
const sidikIsi = (n: Normal) => [sidikBaris(n), n.target, n.satuan].join('\u0001')
const kunciLonggar = (n: Normal) => [n.level, n.uraian, n.indikator].join('\u0001')

const KOLOM_LABEL: Record<KolomBedaLampiran['kolom'], string> = {
  program: 'Program', kegiatan: 'Kegiatan', subkegiatan: 'Sub kegiatan',
  uraian: 'Sasaran', indikator: 'Indikator', target: 'Target', satuan: 'Satuan',
}

function kolomBeda(lama: BarisLampiranKonten, ke: BarisLampiranSumber): KolomBedaLampiran[] {
  const out: KolomBedaLampiran[] = []
  const nLama = normalBaris(lama)
  const nKe = normalBaris(ke)
  const cek = (kolom: 'program' | 'kegiatan' | 'subkegiatan' | 'uraian' | 'indikator', sama: boolean) => {
    if (!sama) out.push({ kolom, label: KOLOM_LABEL[kolom], lama: teks(lama[kolom]) || '—', baru: teks(ke[kolom]) || '—' })
  }
  cek('program', kNama(lama.program) === kNama(ke.program))
  cek('kegiatan', kNama(lama.kegiatan) === kNama(ke.kegiatan))
  cek('subkegiatan', kNama(lama.subkegiatan) === kNama(ke.subkegiatan))
  cek('uraian', nLama.uraian === nKe.uraian)
  cek('indikator', nLama.indikator === nKe.indikator)
  const tsLama = targetDanSatuan({ target: lama.target ?? null, satuan: lama.satuan ?? null })
  const tsKe = targetDanSatuan({ target: ke.target ?? null, satuan: ke.satuan ?? null })
  if (nLama.target !== nKe.target) {
    out.push({ kolom: 'target', label: KOLOM_LABEL.target, lama: teks(tsLama.target) || '—', baru: teks(tsKe.target) || '—' })
  }
  if (nLama.satuan !== nKe.satuan) {
    out.push({ kolom: 'satuan', label: KOLOM_LABEL.satuan, lama: teks(tsLama.satuan) || '—', baru: teks(tsKe.satuan) || '—' })
  }
  return out
}

function kumpulkanSumber(daftar: readonly BarisLampiranSumber[]): BarisLampiranSumber[] {
  const out: BarisLampiranSumber[] = []
  const sudah = new Set<string>()
  for (const b of daftar) {
    const k = sidikIsi(normalBaris(b))
    if (sudah.has(k)) continue
    sudah.add(k)
    out.push(b)
  }
  return out
}

/**
 * Baris lampiran yang diharapkan dari Rencana Aksi — memakai penyusun yang sama dengan Import Renaksi
 * Master Sasaran (`susunSasaranRenaksi`), satu baris per sasaran + indikator pada tiap tingkat.
 */
export function sumberDariRenaksi(
  raRows: readonly RaSasaranSrc[],
  opsi: { milikUnit?: ReadonlySet<number> | null } = {},
): BarisLampiranSumber[] {
  const daftar: BarisLampiranSumber[] = []
  const milik = opsi.milikUnit ?? null
  const boleh = (id: number | null | undefined): boolean => milik == null || (typeof id === 'number' && milik.has(id))
  for (const s of susunSasaranRenaksi(raRows)) {
    if (boleh(s.renaksi_id_program)) {
      daftar.push({
        level: 'program', program: s.program, kegiatan: null, subkegiatan: null,
        uraian: s.program, indikator: s.indikator_program ?? null,
        target: teks(s.target_program) || null, satuan: teks(s.satuan_program) || null,
        renaksi_id: s.renaksi_id_program ?? null,
      })
    }
    if (teks(s.kegiatan) && boleh(s.renaksi_id_kegiatan)) {
      daftar.push({
        level: 'kegiatan', program: s.program, kegiatan: s.kegiatan, subkegiatan: null,
        uraian: teks(s.kegiatan), indikator: s.indikator_kegiatan ?? null,
        target: teks(s.target_kegiatan) || null, satuan: teks(s.satuan_kegiatan) || null,
        renaksi_id: s.renaksi_id_kegiatan ?? null,
      })
    }
    if (teks(s.subkegiatan) && boleh(s.renaksi_id_subkegiatan)) {
      daftar.push({
        level: 'subkegiatan', program: s.program, kegiatan: s.kegiatan, subkegiatan: s.subkegiatan,
        uraian: teks(s.subkegiatan), indikator: s.indikator_subkegiatan ?? null,
        target: teks(s.target_subkegiatan) || null, satuan: teks(s.satuan_subkegiatan) || null,
        renaksi_id: s.renaksi_id_subkegiatan ?? null,
      })
    }
  }
  return kumpulkanSumber(daftar)
}

/** Baris lampiran yang diharapkan dari Master Sasaran (`pk_sasaran`) layar sekarang. */
export function sumberDariMaster(rows: readonly BarisMasterLampiran[]): BarisLampiranSumber[] {
  const daftar: BarisLampiranSumber[] = []
  const pecah = (target: string | null | undefined, satuan: string | null | undefined) =>
    targetDanSatuan({ target: target ?? null, satuan: satuan ?? null })
  for (const r of rows) {
    if (r._deleted) continue
    const program = teks(r.program)
    const kegiatan = teks(r.kegiatan)
    const sub = teks(r.subkegiatan)
    if (program) {
      const ts = pecah(r.target_program, r.satuan_program)
      daftar.push({
        level: 'program', program, kegiatan: null, subkegiatan: null, uraian: program,
        indikator: r.indikator_program ?? null, target: ts.target || null, satuan: ts.satuan || null,
      })
    }
    if (program && kegiatan) {
      const ts = pecah(r.target_kegiatan, r.satuan_kegiatan)
      daftar.push({
        level: 'kegiatan', program, kegiatan, subkegiatan: null, uraian: kegiatan,
        indikator: r.indikator_kegiatan ?? null, target: ts.target || null, satuan: ts.satuan || null,
      })
    }
    if (program && kegiatan && sub) {
      const ts = pecah(r.target_subkegiatan, r.satuan_subkegiatan)
      daftar.push({
        level: 'subkegiatan', program, kegiatan, subkegiatan: sub, uraian: sub,
        indikator: r.indikator_subkegiatan ?? null, target: ts.target || null, satuan: ts.satuan || null,
      })
    }
  }
  return kumpulkanSumber(daftar)
}

/**
 * Sumber Master untuk satu unit: hanya indikator milik unit itu (atau indikator manual yang
 * tidak ada di Renaksi mana pun) pada jalur entitas yang dimiliki unit.
 */
export function sumberDariMasterMilikUnit(
  rows: readonly BarisMasterLampiran[],
  renaksiUnit: readonly BarisLampiranSumber[],
  renaksiSemua: readonly BarisLampiranSumber[],
  level: LevelPk,
): BarisLampiranSumber[] | null {
  const normalUnit = renaksiUnit.filter(r => r.level === level).map(normalBaris)
  if (normalUnit.length === 0) return null
  const masterLevel = sumberDariMaster(rows).filter(r => r.level === level)
  const sigUnit = new Set(normalUnit.map(sidikBaris))
  const pathUnit = new Set(normalUnit.map(n => `${n.level}|${n.jalur}`))
  const sigSemua = new Set(renaksiSemua.filter(r => r.level === level).map(r => sidikBaris(normalBaris(r))))
  return masterLevel.filter(r => {
    const n = normalBaris(r)
    if (!pathUnit.has(`${n.level}|${n.jalur}`)) return false
    const sig = sidikBaris(n)
    return sigUnit.has(sig) || !sigSemua.has(sig)
  })
}

/**
 * Bandingkan lampiran layar dengan sumber (Renaksi atau Master). `aktif(i)` = baris tidak dihapus;
 * `idx` hasil selalu indeks asli `rows` supaya penerap bisa menulis langsung ke state form.
 */
export function bandingLampiran(
  rows: readonly BarisLampiranKonten[],
  sumber: readonly BarisLampiranSumber[],
  aktif: (i: number) => boolean = i => !rows[i]?._deleted,
): HasilBandingLampiran {
  const nDoc = rows.map(normalBaris)
  const nSrc = sumber.map(normalBaris)
  const aktifIdx = rows.map((_, i) => i).filter(aktif)
  const sisa = nSrc.map((b, i) => ({ b, i }))
  const ambil = (cocok: (b: Normal) => boolean) => {
    const j = sisa.findIndex(x => cocok(x.b))
    return j < 0 ? null : sisa.splice(j, 1)[0]
  }

  const pasangan = new Map<number, number>() // idx dokumen → idx sumber
  const tunggu: number[] = []
  // Tahap 0 (butir 19): pasangan lewat `renaksi_id` — pasti, tidak peduli ejaan berubah.
  // Baris ber-id yang id-nya sudah tidak ada di Renaksi jadi "tidak ada lagi" (tidak ditebak lewat nama).
  const idSumber = new Map<number, number>() // id → idx sumber; -1 = kembar (tidak dipakai)
  sumber.forEach((s, i) => {
    const id = typeof s.renaksi_id === 'number' && Number.isInteger(s.renaksi_id) && s.renaksi_id > 0 ? s.renaksi_id : null
    if (id === null) return
    idSumber.set(id, idSumber.has(id) ? -1 : i)
  })
  // Sumber Master tidak membawa renaksi_id: jangan nilai baris ber-id sebagai yatim; cocokkan isinya.
  const sumberPunyaId = idSumber.size > 0
  const docIdHilang: number[] = []
  for (const i of aktifIdx) {
    const id = rows[i].renaksi_id
    if (sumberPunyaId && typeof id === 'number' && Number.isInteger(id) && id > 0) {
      const si = idSumber.get(id)
      const pos = si != null && si >= 0 ? sisa.findIndex(x => x.i === si) : -1
      if (si != null && si >= 0 && pos >= 0) {
        pasangan.set(i, si)
        sisa.splice(pos, 1)
      } else {
        docIdHilang.push(i)
      }
      continue
    }
    tunggu.push(i)
  }
  for (const i of tunggu) {
    const x = ambil(b => sidikIsi(b) === sidikIsi(nDoc[i]))
    if (x) pasangan.set(i, x.i)
  }
  const belumDapat = tunggu.filter(i => !pasangan.has(i))
  tunggu.length = 0
  tunggu.push(...belumDapat)

  const sisaDoc: number[] = []
  for (const i of tunggu) {
    const x = ambil(b => sidikBaris(b) === sidikBaris(nDoc[i]))
    if (x) pasangan.set(i, x.i)
    else sisaDoc.push(i)
  }

  for (const i of [...sisaDoc]) {
    const docsSama = sisaDoc.filter(k => kunciLonggar(nDoc[k]) === kunciLonggar(nDoc[i]))
    const srcSama = sisa.filter(x => kunciLonggar(x.b) === kunciLonggar(nDoc[i]))
    if (docsSama.length !== 1 || srcSama.length !== 1) continue
    const x = ambil(b => kunciLonggar(b) === kunciLonggar(nDoc[i]))
    if (x) {
      pasangan.set(i, x.i)
      sisaDoc.splice(sisaDoc.indexOf(i), 1)
    }
  }

  const berubah: ItemLampiranBerubah[] = []
  for (const [i, si] of [...pasangan.entries()].sort((a, b) => a[0] - b[0])) {
    const kolom = kolomBeda(rows[i], sumber[si])
    if (kolom.length === 0) continue
    berubah.push({
      idx: i, ke: sumber[si], kolom,
      targetBeda: kolom.some(k => k.kolom === 'target' || k.kolom === 'satuan'),
    })
  }

  let takBerpasangan = 0
  const identSrc = new Set(nSrc.map(sidikBaris))
  const identDoc = new Set(aktifIdx.map(i => sidikBaris(nDoc[i])))
  const hilang: number[] = [...docIdHilang]
  for (const i of sisaDoc) {
    if (identSrc.has(sidikBaris(nDoc[i]))) takBerpasangan += 1
    else hilang.push(i)
  }
  hilang.sort((a, b) => a - b)
  const baru: { kunci: string; baris: BarisLampiranSumber }[] = []
  for (const x of sisa) {
    if (identDoc.has(sidikBaris(x.b))) takBerpasangan += 1
    else baru.push({ kunci: `r${x.i}`, baris: sumber[x.i] })
  }

  return {
    berubah, baru, hilang, takBerpasangan,
    targetBeda: berubah.filter(x => x.targetBeda).length,
  }
}

/**
 * Tautan Renaksi untuk baris yang diambil dari Master Sasaran / indikator sasaran: hanya bila
 * padanannya tunggal menurut identitas baris (tidak menebak saat kembar).
 */
export function cariRenaksiIdTunggal(
  sumber: readonly BarisLampiranSumber[], baris: BarisLampiranKonten,
): number | null {
  if (typeof baris.renaksi_id === 'number' && baris.renaksi_id > 0) return baris.renaksi_id
  const n = normalBaris(baris)
  const kandidat = sumber.filter(s => sidikBaris(normalBaris(s)) === sidikBaris(n))
  if (kandidat.length !== 1) return null
  const id = kandidat[0].renaksi_id
  return typeof id === 'number' && id > 0 ? id : null
}

/** Jumlah baris berbeda untuk ringkasan spanduk/penjaga finalisasi. */
export function jumlahBedaLampiran(h: HasilBandingLampiran, termasukBaru = true): number {
  return h.berubah.length + h.hilang.length + (termasukBaru ? h.baru.length : 0)
}

/** "Lampiran dokumen berbeda dari Rencana Aksi 2026: 2 baris berbeda, 1 target berbeda." */
export function kalimatSpandukLampiran(
  h: HasilBandingLampiran, namaSumber: string, tahun: string | number, termasukBaru = true,
): string | null {
  const n = jumlahBedaLampiran(h, termasukBaru)
  if (n === 0) return null
  const target = h.targetBeda ? `, ${h.targetBeda} target berbeda` : ''
  return `Lampiran dokumen berbeda dari ${namaSumber} ${tahun}: ${n} baris berbeda${target}.`
}

/**
 * Terapkan pilihan dialog ke state form (berhenti di form, L78): baris terpilih disamakan dengan
 * sumber dan baris baru ditambahkan. Baris yang tidak dipilih dikembalikan apa adanya (identitas sama).
 */
export function terapkanBandingLampiran<T extends BarisLampiranKonten>(
  rows: readonly T[],
  h: HasilBandingLampiran,
  pilih: ReadonlySet<string>,
  buatBaris: (b: BarisLampiranSumber) => T,
  awalan = '',
): T[] {
  const kunci = kunciPilihLampiran(awalan)
  const out = [...rows]
  for (const x of h.berubah) {
    if (!pilih.has(kunci.berubah(x.idx))) continue
    out[x.idx] = {
      ...out[x.idx],
      level: x.ke.level, program: x.ke.program, kegiatan: x.ke.kegiatan, subkegiatan: x.ke.subkegiatan,
      uraian: x.ke.uraian, indikator: x.ke.indikator, target: x.ke.target, satuan: x.ke.satuan,
      renaksi_id: x.ke.renaksi_id ?? null,
    }
  }
  for (const b of h.baru) {
    if (pilih.has(kunci.baru(b.kunci))) out.push(buatBaris(b.baris))
  }
  return out
}
