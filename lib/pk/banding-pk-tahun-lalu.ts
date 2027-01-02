// lib/pk/banding-pk-tahun-lalu.ts — modul MURNI pembanding draf Buat otomatis dengan PK tahun lalu.
// Tidak mengubah draf; pembanding hanya dibaca dan dikembalikan sebagai daftar ringkas.

import { rapikanNamaEntitas } from '@/lib/shared/nama-resmi'
import { toDateStr } from '@/lib/shared/waktu-wib'

export type StatusBandingTahunLalu = 'baru' | 'hilang' | 'berubah' | 'sama'

export interface LampiranTahunLalu {
  uraian: string | null
  indikator?: string | null
  target?: string | null
  satuan?: string | null
}

export interface AnggaranTahunLalu {
  program?: string | null
  kegiatan?: string | null
  subkegiatan?: string | null
  uraian: string | null
  keterangan_sumber?: string | null
  nominal?: number | string | null
  auto_filled_from_blud?: boolean | number | null
}

export interface DokumenTahunLalu {
  id: number
  jenis_pk: string
  status: 'DRAFT' | 'FINAL'
  tanggal_dokumen: string
  lampiran: readonly LampiranTahunLalu[]
  anggaran: readonly AnggaranTahunLalu[]
}

export interface BarisBandingTahunLalu {
  jenis: 'lampiran' | 'anggaran'
  status: StatusBandingTahunLalu
  uraian: string
  uraian_lama?: string | null
  detail?: string
  catatan?: string
}

export interface HasilBandingTahunLalu {
  dokumen: { id: number; jenis_pk: string; status: 'DRAFT' | 'FINAL'; tanggal_dokumen: string } | null
  pilihan: Array<{ id: number; jenis_pk: string; status: 'DRAFT' | 'FINAL'; tanggal_dokumen: string }>
  ringkasan: { baru: number; hilang: number; berubah: number; sama: number }
  baris: BarisBandingTahunLalu[]
}

const norm = (s: string | null | undefined): string =>
  rapikanNamaEntitas(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
const teks = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim()

/** Utamakan FINAL, lalu tanggal_dokumen terbaru, lalu id terbesar. Pilihan dibatasi 10. */
export function pilihDokumenPembanding(dokumen: readonly DokumenTahunLalu[]): {
  terpilih: DokumenTahunLalu | null
  pilihan: DokumenTahunLalu[]
} {
  const urut = [...dokumen].sort((a, b) => {
    const f = (x: DokumenTahunLalu) => (x.status === 'FINAL' ? 0 : 1)
    return f(a) - f(b)
      || teks(b.tanggal_dokumen).localeCompare(teks(a.tanggal_dokumen))
      || Number(b.id) - Number(a.id)
  })
  return { terpilih: urut[0] ?? null, pilihan: urut.slice(0, 10) }
}

const kunciLampiran = (l: LampiranTahunLalu | { uraian: string | null; indikator?: string | null }): string =>
  `${norm(l.uraian)}|${norm(l.indikator)}`
const kunciAnggaran = (a: AnggaranTahunLalu): string =>
  [norm(a.program), norm(a.kegiatan), norm(a.subkegiatan), norm(a.uraian)].join('|')

export function bandingDrafTahunLalu(input: {
  draf: {
    lampiran: readonly { uraian: string | null; indikator?: string | null; target?: string | null; satuan?: string | null }[]
    anggaran: readonly AnggaranTahunLalu[]
  }
  dokumen_lain: readonly DokumenTahunLalu[]
  dokumen_id?: number | null
}): HasilBandingTahunLalu {
  const { terpilih, pilihan } = pilihDokumenPembanding(input.dokumen_lain)
  const dipilih = input.dokumen_id != null
    ? (input.dokumen_lain.find(d => Number(d.id) === Number(input.dokumen_id)) ?? terpilih)
    : terpilih
  const ringkasPil = (d: DokumenTahunLalu) => ({
    id: Number(d.id), jenis_pk: d.jenis_pk, status: d.status, tanggal_dokumen: toDateStr(d.tanggal_dokumen),
  })
  if (!dipilih) {
    return {
      dokumen: null, pilihan: [], ringkasan: { baru: 0, hilang: 0, berubah: 0, sama: 0 }, baris: [],
    }
  }

  const baris: BarisBandingTahunLalu[] = []
  const hitung = { baru: 0, hilang: 0, berubah: 0, sama: 0 }
  const catat = (b: BarisBandingTahunLalu) => { hitung[b.status] += 1; baris.push(b) }

  // Lampiran
  const sisaLampiran = new Map<string, LampiranTahunLalu>()
  for (const l of dipilih.lampiran) {
    const k = kunciLampiran(l)
    if (!sisaLampiran.has(k)) sisaLampiran.set(k, l)
  }
  for (const l of input.draf.lampiran) {
    const k = kunciLampiran(l)
    const lama = sisaLampiran.get(k)
    if (!lama) {
      catat({ jenis: 'lampiran', status: 'baru', uraian: teks(l.uraian) })
      continue
    }
    sisaLampiran.delete(k)
    const beda: string[] = []
    if (norm(l.target) !== norm(lama.target)) beda.push(`target: ${teks(lama.target) || '—'} → ${teks(l.target) || '—'}`)
    if (norm(l.satuan) !== norm(lama.satuan)) beda.push(`satuan: ${teks(lama.satuan) || '—'} → ${teks(l.satuan) || '—'}`)
    if (beda.length > 0) {
      catat({ jenis: 'lampiran', status: 'berubah', uraian: teks(l.uraian), detail: beda.join('; ') })
    } else {
      catat({ jenis: 'lampiran', status: 'sama', uraian: teks(l.uraian) })
    }
  }
  for (const l of sisaLampiran.values()) {
    catat({ jenis: 'lampiran', status: 'hilang', uraian: teks(l.uraian), uraian_lama: l.uraian })
  }

  // Anggaran
  const sisaAnggaran = new Map<string, AnggaranTahunLalu>()
  for (const a of dipilih.anggaran) {
    const k = kunciAnggaran(a)
    if (!sisaAnggaran.has(k)) sisaAnggaran.set(k, a)
  }
  for (const a of input.draf.anggaran) {
    const k = kunciAnggaran(a)
    const lama = sisaAnggaran.get(k)
    const catatanBlud = a.auto_filled_from_blud || /blud/i.test(a.keterangan_sumber ?? '')
      ? 'Sumber BLUD (DPA/Pergeseran) dapat berbeda tiap tahun.'
      : undefined
    if (!lama) {
      catat({ jenis: 'anggaran', status: 'baru', uraian: teks(a.uraian), ...(catatanBlud ? { catatan: catatanBlud } : {}) })
      continue
    }
    sisaAnggaran.delete(k)
    const beda: string[] = []
    const nominalBaru = Number(a.nominal ?? 0)
    const nominalLama = Number(lama.nominal ?? 0)
    if (nominalBaru !== nominalLama) {
      beda.push(`nominal: ${nominalLama.toLocaleString('id-ID')} → ${nominalBaru.toLocaleString('id-ID')}`)
    }
    if (norm(a.keterangan_sumber) !== norm(lama.keterangan_sumber)) {
      beda.push(`sumber: ${teks(lama.keterangan_sumber) || '—'} → ${teks(a.keterangan_sumber) || '—'}`)
    }
    if (beda.length > 0) {
      catat({ jenis: 'anggaran', status: 'berubah', uraian: teks(a.uraian), detail: beda.join('; '), ...(catatanBlud ? { catatan: catatanBlud } : {}) })
    } else {
      catat({ jenis: 'anggaran', status: 'sama', uraian: teks(a.uraian), ...(catatanBlud ? { catatan: catatanBlud } : {}) })
    }
  }
  for (const a of sisaAnggaran.values()) {
    catat({ jenis: 'anggaran', status: 'hilang', uraian: teks(a.uraian) })
  }

  return {
    dokumen: ringkasPil(dipilih),
    pilihan: pilihan.map(ringkasPil),
    ringkasan: hitung,
    baris: baris.slice(0, 300),
  }
}
