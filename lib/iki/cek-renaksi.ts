// lib/iki/cek-renaksi.ts — laporan & penerapan murni cek IKI vs Renaksi.
// Dipakai server (route laporan/terapkan) dan uji; tidak mengenal DB.
import type { IkiRhk, RenaksiImportRow } from '@/app/(dashboard)/iki/_lib/types';
import { isianRenaksi } from '@/app/(dashboard)/iki/_lib/isi-renaksi';
import type { TabelCustom } from './custom';
import {
  samakanBarisTabel, tautkanBarisTabel, type BentukBerperan, type ItemImpor,
} from './peran';
import {
  pasangkanSemua, sahPilihanManual, type DokCek, type PasanganKartu, type PilihanManual,
} from './pasangkan-renaksi';

export interface RingkasCek {
  dokumen: number;
  draft: number;
  final: number;
  kartu: number;
  cocok: number;
  belum_tertaut: number;
  beda: number;
  tidak_ketemu: number;
  ambigu: number;
  tingkat_belum_pasti: number;
  peran_belum_ditandai: number;
}

export interface DokLaporanCek extends DokCek {
  pasangan: PasanganKartu[];
  ringkas: RingkasCek;
}

export interface RenaksiRingkas {
  renaksi_id: number;
  level: RenaksiImportRow['level'];
  rhk: string;
  nama: string;
  indikator: string;
  target_tahunan: string;
  target_tw: [string, string, string, string];
}

export interface LaporanCek {
  tahun: string;
  dokumen: DokLaporanCek[];
  ringkas: RingkasCek;
  renaksi: RenaksiRingkas[];
}

const RINGKAS_KOSONG = (): RingkasCek => ({
  dokumen: 0, draft: 0, final: 0, kartu: 0,
  cocok: 0, belum_tertaut: 0, beda: 0, tidak_ketemu: 0, ambigu: 0,
  tingkat_belum_pasti: 0, peran_belum_ditandai: 0,
});

function ringkasDok(dok: DokCek, pasangan: readonly PasanganKartu[]): RingkasCek {
  const r = RINGKAS_KOSONG();
  r.dokumen = 1;
  if (dok.status === 'FINAL') r.final = 1; else r.draft = 1;
  r.kartu = pasangan.length;
  for (const p of pasangan) r[p.status]++;
  return r;
}

function tambahRingkas(total: RingkasCek, bagian: RingkasCek): void {
  for (const k of Object.keys(total) as (keyof RingkasCek)[]) total[k] += bagian[k];
}

export function susunLaporanCek(
  tahun: string,
  semuaDok: readonly DokCek[],
  renaksi: readonly RenaksiImportRow[],
): LaporanCek {
  const { pasangan } = pasangkanSemua(semuaDok, renaksi);
  const urut = [...semuaDok].sort((a, b) =>
    a.kedalaman - b.kedalaman
    || Number(b.pucuk) - Number(a.pucuk)
    || a.id - b.id);
  const dokumen: DokLaporanCek[] = [];
  const total = RINGKAS_KOSONG();
  for (const dok of urut) {
    const p = pasangan.get(dok.id) ?? [];
    const ringkas = ringkasDok(dok, p);
    tambahRingkas(total, ringkas);
    dokumen.push({ ...dok, pasangan: p, ringkas });
  }
  const renaksiRingkas: RenaksiRingkas[] = renaksi.map(r => ({
    renaksi_id: r.renaksi_id,
    level: r.level,
    rhk: r.rhk,
    nama: r.nama,
    indikator: r.indikator,
    target_tahunan: r.target_tahunan,
    target_tw: r.target_tw,
  }));
  return { tahun, dokumen, ringkas: total, renaksi: renaksiRingkas };
}

export interface PilihanKartu {
  indeks: number;
  aksi: 'samakan' | 'tautkan' | 'biarkan';
  renaksi_id?: number | null;
}

export type HasilTerapStandar =
  | { ok: true; rhk: IkiRhk[]; samakan: number; tautkan: number }
  | { ok: false; indeks: number; pesan: string };

type SumberPilihan =
  | { ok: true; src: RenaksiImportRow }
  | { ok: false; indeks: number; pesan: string };

function siapkanPenerap(
  pasangan: readonly PasanganKartu[],
  renaksi: readonly RenaksiImportRow[],
  pilihanTambahan: readonly PilihanManual[],
) {
  return {
    perId: new Map(renaksi.map(r => [r.renaksi_id, r])),
    perIndex: new Map(pasangan.map(p => [p.kartu.indeks, p])),
    tambahan: [...pilihanTambahan],
  };
}

function sumberPilihan(
  pilih: PilihanKartu,
  p: PasanganKartu,
  perId: ReadonlyMap<number, RenaksiImportRow>,
  semuaDok: readonly DokCek[],
  dok: DokCek,
  renaksi: readonly RenaksiImportRow[],
  tambahan: PilihanManual[],
): SumberPilihan {
  const manualId = pilih.renaksi_id ?? null;
  let rowId: number | null;
  let manual = false;
  if (manualId != null) {
    rowId = manualId;
    manual = p.renaksi_id !== manualId;
  } else {
    rowId = p.renaksi_id;
    if (rowId == null) return { ok: false, indeks: pilih.indeks, pesan: 'Kartu belum punya pasangan baris Renaksi.' };
  }
  const src = perId.get(rowId);
  if (!src) return { ok: false, indeks: pilih.indeks, pesan: 'Baris Renaksi tidak ditemukan di tahun dokumen.' };
  if (manual) {
    if (!sahPilihanManual(semuaDok, dok.id, pilih.indeks, rowId, renaksi, tambahan)) {
      return { ok: false, indeks: pilih.indeks, pesan: 'Baris Renaksi tidak sah atau sudah dimiliki kartu lain.' };
    }
    tambahan.push({ dokumen_id: dok.id, indeks: pilih.indeks, renaksi_id: rowId });
  }
  return { ok: true, src };
}

/**
 * Terapkan pilihan ke kartu RHK STANDAR/DIREKTUR. `pilihan` hanya memilih aksi/id;
 * isi kolom dihitung ulang dari baris Renaksi server. Mengembalikan error tanpa
 * mengubah data bila ada pilihan yang tidak sah.
 */
export function terapkanStandar(
  rhkAsli: readonly IkiRhk[],
  pasangan: readonly PasanganKartu[],
  pilihan: readonly PilihanKartu[],
  semuaDok: readonly DokCek[],
  dok: DokCek,
  renaksi: readonly RenaksiImportRow[],
  pilihanTambahan: readonly PilihanManual[] = [],
): HasilTerapStandar {
  const { perId, perIndex, tambahan } = siapkanPenerap(pasangan, renaksi, pilihanTambahan);
  const hasil = [...rhkAsli];
  let samakan = 0;
  let tautkan = 0;

  for (const pilih of pilihan) {
    if (pilih.aksi === 'biarkan') continue;
    const p = perIndex.get(pilih.indeks);
    if (!p) return { ok: false, indeks: pilih.indeks, pesan: 'Kartu tidak ditemukan di dokumen.' };
    const kartuAsli = rhkAsli[pilih.indeks];
    if (!kartuAsli) return { ok: false, indeks: pilih.indeks, pesan: 'Kartu tidak ditemukan di dokumen.' };
    const sumber = sumberPilihan(pilih, p, perId, semuaDok, dok, renaksi, tambahan);
    if (!sumber.ok) return sumber;

    if (pilih.aksi === 'samakan') {
      const ke = isianRenaksi(sumber.src, kartuAsli.triwulan);
      hasil[pilih.indeks] = { ...kartuAsli, ...ke };
      samakan++;
    } else {
      hasil[pilih.indeks] = { ...kartuAsli, renaksi_id: sumber.src.renaksi_id };
      tautkan++;
    }
  }

  return { ok: true, rhk: hasil, samakan, tautkan };
}

export type HasilTerapCustom =
  | { ok: true; tabel: TabelCustom; samakan: number; tautkan: number }
  | { ok: false; indeks: number; pesan: string };

/** Terapkan pilihan ke baris tabel CUSTOM lewat peran kolom (`samakanBarisTabel`/`tautkanBarisTabel`). */
export function terapkanCustom(
  tabel: TabelCustom,
  pasangan: readonly PasanganKartu[],
  pilihan: readonly PilihanKartu[],
  semuaDok: readonly DokCek[],
  dok: DokCek,
  renaksi: readonly RenaksiImportRow[],
  pilihanTambahan: readonly PilihanManual[] = [],
): HasilTerapCustom {
  const { perId, perIndex, tambahan } = siapkanPenerap(pasangan, renaksi, pilihanTambahan);
  let kerja = tabel;
  let samakan = 0;
  let tautkan = 0;

  for (const pilih of pilihan) {
    if (pilih.aksi === 'biarkan') continue;
    if (!dok.customLengkap) {
      return { ok: false, indeks: pilih.indeks, pesan: 'Peran kolom RHK dan Indikator belum ditandai.' };
    }
    const p = perIndex.get(pilih.indeks);
    if (!p) return { ok: false, indeks: pilih.indeks, pesan: 'Kartu tidak ditemukan di dokumen.' };
    const baris = p.kartu.baris_tabel;
    if (baris == null) return { ok: false, indeks: pilih.indeks, pesan: 'Baris tabel kartu tidak ditemukan.' };
    const sumber = sumberPilihan(pilih, p, perId, semuaDok, dok, renaksi, tambahan);
    if (!sumber.ok) return sumber;

    if (pilih.aksi === 'samakan') {
      const item: ItemImpor = {
        rhk_intervensi: sumber.src.sasaran_induk || sumber.src.parent,
        rhk: sumber.src.rhk,
        indikator: sumber.src.indikator,
        cara_hitung: sumber.src.jenis,
        target_tahunan: sumber.src.target_tahunan,
        tw: sumber.src.target_tw,
      };
      const berikut = samakanBarisTabel(kerja as BentukBerperan, baris, item, sumber.src.renaksi_id);
      if (!berikut) return { ok: false, indeks: pilih.indeks, pesan: 'Kolom RHK belum ditandai sebagai peran.' };
      kerja = { ...kerja, rows: berikut.rows };
      samakan++;
    } else {
      const berikut = tautkanBarisTabel(kerja as BentukBerperan, baris, sumber.src.renaksi_id);
      if (!berikut) return { ok: false, indeks: pilih.indeks, pesan: 'Kolom RHK belum ditandai sebagai peran.' };
      kerja = { ...kerja, rows: berikut.rows };
      tautkan++;
    }
  }
  return { ok: true, tabel: kerja, samakan, tautkan };
}

export interface ContohSelisih {
  baris: string[];
  total: number;
}

/** Contoh selisih nyata dari pilihan yang akan dikirim — bahan dialog konfirmasi terapkan. */
export function contohSelisihTerap(
  laporan: LaporanCek,
  dokumen: readonly { dokumen_id: number; pilihan: readonly { index: number; aksi: PilihanKartu['aksi'] }[] }[],
  maks = 6,
): ContohSelisih {
  const baris: string[] = [];
  let total = 0;
  for (const d of dokumen) {
    const doc = laporan.dokumen.find(x => x.id === d.dokumen_id);
    if (!doc) continue;
    const nama = doc.jabatan?.trim() || `Dokumen #${doc.id}`;
    for (const pilih of d.pilihan) {
      if (pilih.aksi !== 'samakan') continue;
      const pas = doc.pasangan.find(x => x.kartu.indeks === pilih.index);
      if (!pas) continue;
      const beda = pas.kolom.filter(k => k.beda);
      total += beda.length;
      for (const k of beda) {
        if (baris.length >= maks) break;
        baris.push(`${nama} · ${pas.kartu.kode} ${k.label}: ${k.kartu || '—'} → ${k.renaksi || '—'}`);
      }
    }
  }
  return { baris, total };
}
