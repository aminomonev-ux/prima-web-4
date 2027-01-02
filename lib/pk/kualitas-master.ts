// lib/pk/kualitas-master.ts — diagnostik BACA-SAJA kualitas Master Program/Sasaran.
// Murni; memakai normalisasi yang sama dengan Buat otomatis. Tidak menebak pasangan ambigu.

import { rapikanNamaEntitas } from '@/lib/shared/nama-resmi'
import type { BarisSasaranPk } from './selaras-renaksi'

export type KodeTemuanKualitas =
  | 'struktur_ganda' | 'master_tidak_cocok' | 'sasaran_tanpa_program' | 'indikator_kosong'

export interface TemuanKualitasMaster {
  kode: KodeTemuanKualitas
  judul: string
  pesan: string
  jumlah: number
  contoh: string[]
  dibatasi: boolean
}

export interface HasilKualitasMaster {
  kosong: boolean
  temuan: TemuanKualitasMaster[]
  total: number
}

export interface RenaksiKualitasMinimal {
  program?: string | null
  kegiatan?: string | null
  sub_kegiatan?: string | null
}

const norm = (s: string | null | undefined): string =>
  rapikanNamaEntitas(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
const teks = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim()
export const BATAS_CONTOH_KUALITAS = 10

function labelStruktur(p: string, k: string, s: string): string {
  return [p, k, s].map(teks).filter(Boolean).join(' / ') || '(tanpa nama)'
}

export function periksaKualitasMaster(input: {
  masterProgram: readonly {
    program?: string | null; kegiatan?: string | null; subkegiatan?: string | null; level?: string
  }[]
  masterSasaran: readonly BarisSasaranPk[]
  renaksi: readonly RenaksiKualitasMinimal[]
}): HasilKualitasMaster {
  const { masterProgram, masterSasaran, renaksi } = input
  if (masterProgram.length === 0 && masterSasaran.length === 0) {
    return { kosong: true, temuan: [], total: 0 }
  }

  const temuan: TemuanKualitasMaster[] = []
  const tambah = (
    kode: KodeTemuanKualitas, judul: string, pesan: string, daftar: string[],
  ) => {
    if (daftar.length === 0) return
    temuan.push({
      kode, judul, pesan, jumlah: daftar.length,
      contoh: daftar.slice(0, BATAS_CONTOH_KUALITAS).map(x => x.slice(0, 180)),
      dibatasi: daftar.length > BATAS_CONTOH_KUALITAS,
    })
  }

  // 1. Satu nama struktural, beberapa outcome/indikator berbeda di Master Sasaran.
  const kelompok = new Map<string, { label: string; sig: Set<string> }>()
  for (const r of masterSasaran) {
    const kunci = [norm(r.program), norm(r.kegiatan), norm(r.subkegiatan)].join('|')
    const sig = [
      norm(r.indikator_program), norm(r.target_program),
      norm(r.indikator_kegiatan), norm(r.target_kegiatan),
      norm(r.indikator_subkegiatan), norm(r.target_subkegiatan),
    ].filter(Boolean).join('|')
    const ada = kelompok.get(kunci) ?? {
      label: labelStruktur(r.program ?? '', r.kegiatan ?? '', r.subkegiatan ?? ''), sig: new Set<string>(),
    }
    ada.sig.add(sig)
    kelompok.set(kunci, ada)
  }
  tambah(
    'struktur_ganda',
    'Satu nama struktural punya beberapa outcome/indikator',
    'Bukan kesalahan otomatis — periksa karena entitas dapat terpecah saat disusun.',
    [...kelompok.values()].filter(g => g.sig.size > 1).map(g => `${g.label} (${g.sig.size} variasi)`),
  )

  // 2. Baris Master yang tidak pernah cocok dengan Renaksi tahun itu (setelah normalisasi).
  const ra = renaksi.map(r => ({
    p: norm(r.program), k: norm(r.kegiatan), s: norm(r.sub_kegiatan),
  }))
  const cocokRa = (p: string, k: string, s: string): boolean => {
    if (!p) return false
    return ra.some(x => x.p === p && (!k || x.k === k) && (!s || x.s === s))
  }
  const tidakCocok: string[] = []
  for (const r of masterProgram) {
    const p = norm(r.program); const k = norm(r.kegiatan); const s = norm(r.subkegiatan)
    if (!p && !k && !s) continue
    if (!cocokRa(p, k, s)) tidakCocok.push(`Master Program: ${labelStruktur(r.program ?? '', r.kegiatan ?? '', r.subkegiatan ?? '')}`)
  }
  for (const r of masterSasaran) {
    const p = norm(r.program); const k = norm(r.kegiatan); const s = norm(r.subkegiatan)
    if (!p && !k && !s) continue
    if (!cocokRa(p, k, s)) tidakCocok.push(`Master Sasaran: ${labelStruktur(r.program ?? '', r.kegiatan ?? '', r.subkegiatan ?? '')}`)
  }
  tambah(
    'master_tidak_cocok',
    'Baris Master tidak cocok dengan Renaksi tahun ini',
    'Cocokkan ejaan/jalur dengan Rencana Aksi, atau impor ulang Master. Bukan tuduhan data salah.',
    tidakCocok,
  )

  // 3. Ringkasan tambahan: sasaran tanpa program di Master Program, indikator/target kosong.
  const programAda = new Set(masterProgram.map(r => norm(r.program)).filter(Boolean))
  tambah(
    'sasaran_tanpa_program',
    'Master Sasaran merujuk program yang tidak ada di Master Program',
    'Program di Master Sasaran belum tercatat di Master Program tahun ini.',
    masterSasaran
      .filter(r => norm(r.program) && !programAda.has(norm(r.program)))
      .map(r => labelStruktur(r.program ?? '', r.kegiatan ?? '', r.subkegiatan ?? '')),
  )
  tambah(
    'indikator_kosong',
    'Baris Master Sasaran tanpa indikator atau target',
    'Indikator/target kosong membuat lampiran hasil Buat otomatis perlu dilengkapi manual.',
    masterSasaran
      .filter(r => {
        const adaIndikator = [r.indikator_program, r.indikator_kegiatan, r.indikator_subkegiatan].some(x => teks(x))
        const adaTarget = [r.target_program, r.target_kegiatan, r.target_subkegiatan].some(x => teks(x))
        return !adaIndikator || !adaTarget
      })
      .map(r => labelStruktur(r.program ?? '', r.kegiatan ?? '', r.subkegiatan ?? '')),
  )

  return {
    kosong: false,
    temuan,
    total: temuan.reduce((s, t) => s + t.jumlah, 0),
  }
}
