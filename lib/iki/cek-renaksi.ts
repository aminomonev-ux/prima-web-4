// lib/iki/cek-renaksi.ts — laporan & penerapan murni cek IKI vs Renaksi.
// Dipakai server (route laporan/terapkan) dan uji; tidak mengenal DB.
import type { IkiRhk, RenaksiImportRow } from '@/app/(dashboard)/iki/_lib/types';
import { isianRenaksi } from '@/app/(dashboard)/iki/_lib/isi-renaksi';
import type { TabelCustom } from './custom';
import {
  samakanBarisTabel, tautkanBarisTabel, type BentukBerperan, type ItemImpor,
} from './peran';
import {
  pasangkanSemua, sahPilihanManual, type DokCek, type PasanganKartu, type PilihanManual, type StatusKartu,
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

const STATUS_KEYS: StatusKartu[] = [
  'cocok', 'belum_tertaut', 'beda', 'tidak_ketemu', 'ambigu', 'tingkat_belum_pasti', 'peran_belum_ditandai',
];

function ringkasDok(dok: DokCek, pasangan: readonly PasanganKartu[]): RingkasCek {
  const r = RINGKAS_KOSONG();
  r.dokumen = 1;
  if (dok.status === 'FINAL') r.final = 1; else r.draft = 1;
  r.kartu = pasangan.length;
  for (const p of pasangan) if (STATUS_KEYS.includes(p.status)) r[p.status]++;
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
  const perId = new Map(renaksi.map(r => [r.renaksi_id, r]));
  const perIndex = new Map(pasangan.map(p => [p.kartu.indeks, p]));
  const hasil = [...rhkAsli];
  const tambahan: PilihanManual[] = [...pilihanTambahan];
  let samakan = 0;
  let tautkan = 0;

  for (const pilih of pilihan) {
    if (pilih.aksi === 'biarkan') continue;
    const p = perIndex.get(pilih.indeks);
    if (!p) return { ok: false, indeks: pilih.indeks, pesan: 'Kartu tidak ditemukan di dokumen.' };
    const kartuAsli = rhkAsli[pilih.indeks];
    if (!kartuAsli) return { ok: false, indeks: pilih.indeks, pesan: 'Kartu tidak ditemukan di dokumen.' };

    const manualId = pilih.renaksi_id ?? null;
    let rowId: number | null;
    let manual = false;
    if (manualId != null) {
      if (p.renaksi_id === manualId) {
        rowId = manualId; // sudah pasangan sah (tautan lama/pasangan otomatis), bukan pilihan baru
      } else {
        rowId = manualId;
        manual = true;
      }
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

    if (pilih.aksi === 'samakan') {
      const ke = isianRenaksi(src, kartuAsli.triwulan);
      hasil[pilih.indeks] = { ...kartuAsli, ...ke };
      samakan++;
    } else {
      hasil[pilih.indeks] = { ...kartuAsli, renaksi_id: src.renaksi_id };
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
  const perId = new Map(renaksi.map(r => [r.renaksi_id, r]));
  const perIndex = new Map(pasangan.map(p => [p.kartu.indeks, p]));
  const tambahan: PilihanManual[] = [...pilihanTambahan];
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

    const manualId = pilih.renaksi_id ?? null;
    let rowId: number | null;
    let manual = false;
    if (manualId != null) {
      if (p.renaksi_id === manualId) rowId = manualId;
      else { rowId = manualId; manual = true; }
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

    if (pilih.aksi === 'samakan') {
      const item: ItemImpor = {
        rhk_intervensi: src.sasaran_induk || src.parent,
        rhk: src.rhk,
        indikator: src.indikator,
        cara_hitung: src.jenis,
        target_tahunan: src.target_tahunan,
        tw: src.target_tw,
      };
      const berikut = samakanBarisTabel(kerja as BentukBerperan, baris, item, src.renaksi_id);
      if (!berikut) return { ok: false, indeks: pilih.indeks, pesan: 'Kolom RHK belum ditandai sebagai peran.' };
      kerja = { ...kerja, rows: berikut.rows };
      samakan++;
    } else {
      const berikut = tautkanBarisTabel(kerja as BentukBerperan, baris, src.renaksi_id);
      if (!berikut) return { ok: false, indeks: pilih.indeks, pesan: 'Kolom RHK belum ditandai sebagai peran.' };
      kerja = { ...kerja, rows: berikut.rows };
      tautkan++;
    }
  }
  return { ok: true, tabel: kerja, samakan, tautkan };
}
