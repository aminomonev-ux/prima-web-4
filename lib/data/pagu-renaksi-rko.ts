// lib/data/pagu-renaksi-rko.ts — bahan pembanding pagu Rencana Aksi ↔ RKO / jumlah rekening tab (hanya membaca).
// Konsep: docs/konsep/renaksi/CONCEPT-renaksi-pagu-rko.md + docs/konsep/renaksi/CONCEPT-renaksi-rko-murni-perubahan.md.
// Aturannya di lib/kinerja/pagu-renaksi.ts.

import type { Penanya } from '@/lib/data/db';
import { muatRincianPagu, statusPaguPerubahan } from './renaksi-pagu';
import { paguSubKegiatan, type BarisPagu } from '@/lib/renaksi/pagu';
import {
  agregatRekening, agregatRko, alasanPaguSah, bandingDua, bandingPaguRenaksi, catatanPelanggaran, kalimatPelanggaran,
  pelanggaranRekening, pelanggaranSimpanan, ringkasPelanggaran, tabBerversiPerubahan, versiMurniPerTab, versiTerbaruPerTab,
  type BahanBandingPagu, type BarisRekeningPagu, type BarisRkoPagu, type HasilBandingDua, type HasilBandingPagu,
  type JenisSimpananPagu, type PelanggaranPagu, type RekeningSumberDana,
} from '@/lib/kinerja/pagu-renaksi';
import { rapikanNamaEntitas } from '@/lib/shared/nama-resmi';
import { NextResponse } from 'next/server';

export interface BahanPaguRenaksi extends BahanBandingPagu {
  /** Sumber dana tiap rekening — dipakai layar RKO memetakan barisnya sendiri. */
  rekening: RekeningSumberDana[];
}

/** Dari dalam transaksi (pagar Tahap C) WAJIB dioper `tx` (L69-b). */
export async function muatBahanPaguRenaksi(q: Penanya, tahun: number): Promise<BahanPaguRenaksi> {
  const sub = await q`
    SELECT id, level, program, kegiatan, sub_kegiatan, tujuan, sasaran, induk_indikator_id, anggaran_nominal
    FROM rencana_aksi WHERE tahun = ${tahun} AND level = 'sub-kegiatan'
  ` as BarisPagu[];
  const rincian = await muatRincianPagu(q, sub.map(r => Number(r.id)));
  for (const r of sub) {
    r.anggaran_nominal = r.anggaran_nominal == null ? null : Number(r.anggaran_nominal);
    r.pagu_rincian = rincian.get(Number(r.id)) ?? [];
  }
  const rkoSemua = await q`
    SELECT sumber AS tab, versi_tipe, versi_seq, program, kegiatan, subkegiatan, uraian_ssk, uraian, pagu, is_nullified
    FROM kinerja_ssk WHERE tahun = ${String(tahun)}
  ` as BarisRkoPagu[];
  const rekening = await q`
    SELECT sumber AS tab, uraian_ssk, uraian, sumber_anggaran FROM kinerja_rekening WHERE tahun = ${String(tahun)}
  ` as RekeningSumberDana[];
  const status = await statusPaguPerubahan(q, tahun);
  return {
    renaksiMurni: paguSubKegiatan(sub, 'murni'),
    renaksiBerlaku: paguSubKegiatan(sub, 'berlaku'),
    renaksiPerubahan: status.aktif,
    rkoMurni: agregatRko(versiMurniPerTab(rkoSemua), rekening),
    rkoTerbaru: agregatRko(versiTerbaruPerTab(rkoSemua), rekening),
    tabPerubahan: tabBerversiPerubahan(rkoSemua),
    rekening,
  };
}

export async function bandingPaguTahun(q: Penanya, tahun: number): Promise<HasilBandingDua> {
  return bandingDua(await muatBahanPaguRenaksi(q, tahun));
}

// ─── Pagar Simpan (Tahap C: jalur RKO & Rekening; Tahap D: jalur Renaksi) ─────

export class PaguRenaksiTerlampauiError extends Error {
  constructor(
    public readonly tahun: number,
    public readonly pelanggaran: PelanggaranPagu[],
    public readonly catatan: string | null = null,
    pihak: 'RKO' | 'Rekening' = 'RKO',
  ) {
    super(`${pihak === 'Rekening' ? 'Rekening' : 'Pagu RKO'} melebihi pagu sub kegiatan Rencana Aksi ${tahun}: `
      + pelanggaran.map(p => `${rapikanNamaEntitas(p.sub_kegiatan)} (${kalimatPelanggaran(p)})`).join('; ')
      + '.' + (catatan ? ` ${catatan}` : '')
      + ' Sesuaikan angkanya, atau simpan dengan alasan (tercatat di audit).');
    this.name = 'PaguRenaksiTerlampauiError';
  }
}

/**
 * Pagar dua langkah di DALAM transaksi tulis: `potretPaguRenaksi` sebelum menulis, `pagarPaguRenaksi`
 * sesudahnya (membaca tulisan sendiri). WAJIB: transaksinya sudah memegang `kunciTahunRenaksi(tahun)`
 * sebagai perintah PERTAMA (L84) — kunci yang sama untuk SEMUA jalur yang menggeser pagu Renaksi atau
 * RKO tahun itu, jadi dua simpanan (mis. tab GAJI & BLUD) yang masing-masing lolos tidak bisa
 * bersama-sama melampaui. Menolak = melempar galat → seluruh transaksi batal.
 * `jenis` menentukan pembanding mana yang menahan (murni/perubahan — `pelanggaranSimpanan`).
 */
export const potretPaguRenaksi = bandingPaguTahun;

export async function pagarPaguRenaksi(
  tx: Penanya, tahun: number, sebelum: HasilBandingDua, alasan: string | null | undefined, jenis: JenisSimpananPagu,
): Promise<PelanggaranPagu[]> {
  const sesudah = await bandingPaguTahun(tx, tahun);
  const baru = pelanggaranSimpanan(sebelum, sesudah, jenis);
  if (baru.length > 0 && !alasanPaguSah(alasan)) {
    throw new PaguRenaksiTerlampauiError(tahun, baru, catatanPelanggaran(baru, sesudah, tahun));
  }
  return baru;
}

export interface HasilBandingRekening {
  hasil: HasilBandingPagu;
  renaksiPerubahan: boolean;
}

/** Pembanding Simpan Rekening: jumlah rekening satu tab vs pagu Renaksi berlaku (sama dengan pita Rekening). */
export async function bandingPaguRekening(q: Penanya, tahun: number, tab: string): Promise<HasilBandingRekening> {
  const bahan = await muatBahanPaguRenaksi(q, tahun);
  const raw = await q`
    SELECT program, kegiatan, subkegiatan, sumber_anggaran, volume, harga_satuan, jumlah, jumlah_manual
    FROM kinerja_rekening WHERE tahun = ${String(tahun)} AND sumber = ${tab}
  ` as Array<BarisRekeningPagu & { volume?: unknown; harga_satuan?: unknown; jumlah?: unknown; jumlah_manual?: unknown }>;
  const rows: BarisRekeningPagu[] = raw.map(r => ({
    ...r,
    volume: r.volume == null ? null : Number(r.volume),
    harga_satuan: r.harga_satuan == null ? null : Number(r.harga_satuan),
    jumlah: Number(r.jumlah ?? 0),
    jumlah_manual: Number(r.jumlah_manual ?? 0) === 1,
  }));
  return { hasil: bandingPaguRenaksi(bahan.renaksiBerlaku, agregatRekening(rows, tab)), renaksiPerubahan: bahan.renaksiPerubahan };
}

export const potretPaguRekening = bandingPaguRekening;

export async function pagarPaguRekening(
  tx: Penanya, tahun: number, tab: string, sebelum: HasilBandingRekening, alasan: string | null | undefined,
): Promise<PelanggaranPagu[]> {
  const sesudah = await bandingPaguRekening(tx, tahun, tab);
  const baru = pelanggaranRekening(sebelum.hasil, sesudah.hasil, sesudah.renaksiPerubahan);
  if (baru.length > 0 && !alasanPaguSah(alasan)) {
    throw new PaguRenaksiTerlampauiError(tahun, baru, null, 'Rekening');
  }
  return baru;
}

/** 409 yang sama untuk semua rute (E-Anggaran memakai kunci `message`, Renaksi `error`). */
export function jawabPaguTerlampaui(err: PaguRenaksiTerlampauiError, kunciPesan: 'message' | 'error'): NextResponse {
  return NextResponse.json({
    ok: false, code: 'PAGU_RENAKSI_TERLAMPAUI', [kunciPesan]: err.message,
    tahun: err.tahun, pelanggaran: ringkasPelanggaran(err.pelanggaran), catatan: err.catatan,
  }, { status: 409 });
}

/** Kalimat audit untuk simpanan yang diteruskan dengan alasan. */
export const detailPaguDitembus = (p: readonly PelanggaranPagu[], alasan: string | null | undefined): string =>
  `Melebihi pagu Rencana Aksi diteruskan — ${p.map(b => `${rapikanNamaEntitas(b.sub_kegiatan)}: ${kalimatPelanggaran(b)}`).join('; ')}. Alasan: ${(alasan ?? '').trim()}`;
