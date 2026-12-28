import { sql, bulkInsert, withTransaction, type TxSql } from './db';
import { acquireBludLock, bumpBludVersion } from './locks';
import { catatRiwayatSimpan, hitungTotalNilai } from '@/lib/kinerja/riwayat-simpan';
import {
  rencanaJalarRekening, ringkasJalarRekening, perluKonfirmasiJalar,
  type RekeningLama, type BarisRkoRekening, type BarisRealRekening,
  type RencanaJalarRekening, type RingkasJalarRekening,
} from '@/lib/kinerja/rekening-menjalar';
import { kelompokkanNilai } from '@/lib/kinerja/master-ubah';
import { alasanTolakUbahMurni, jejakTargetPerubahan, capaianPendapatan } from '@/lib/kinerja/pendapatan-perubahan';
import { buatPenyaringYatim, yatimKosong, himpunanCanonical } from '@/lib/kinerja/yatim';
import { buangBintang } from '@/lib/kinerja/master-nama';
import type { AsalMaster } from '@/lib/kinerja/asal-renaksi';
import { kunciJalur, lengkapiIndukPilihan } from '@/lib/kinerja/banding-renaksi';
import { barisRenaksiPembanding } from './renaksi-pagu';
import { kunciTahunRenaksi } from './rencana-aksi';
import { pagarPaguRekening, pagarPaguRenaksi, potretPaguRekening, potretPaguRenaksi } from './pagu-renaksi-rko';
import type { PelanggaranPagu } from '@/lib/kinerja/pagu-renaksi';
import { pilihVersiAgregat } from '@/lib/kinerja/versi';
import { daftarSumber, kunciSumber, kunciSumberAktif } from './kinerja-sumber';
import type { SumberSSK } from '@/app/(dashboard)/kinerja/_types';
import { toDatetimeStr } from '@/lib/shared/waktu-wib';
import { isiDefaultIndikatorRenaksi } from './kinerja-indikator';
import { bandingRealisasi, pelanggaranBulanTertutup, type BarisBanding, type RingkasBulan } from '@/lib/kinerja/banding-realisasi';
import {
  REALISASI_LOCK_ENTITY, realisasiLockKey, KinerjaBulanTertutupError,
  perubahanTargetTertutup, KinerjaTargetTertutupError,
} from '@/lib/kinerja/tutup-bulan';
import { bulanTertutupSet, versiTerbaruSsk } from '@/lib/kinerja/tutup-bulan-data';
import { potretRealisasi } from '@/lib/kinerja/foto-realisasi-data';
import type { ItemSskAktif } from '@/lib/kinerja/rekap';
import type { LaporanYatim } from '@/lib/kinerja/rekap';
import type { JenisKelompokBelanja, KelompokBelanjaRingkas } from '@/lib/kinerja/kelompok-belanja';
import { normalAngkaRekening } from '@/lib/kinerja/angka-rekening';
import { hitungTurunanRko } from '@/lib/kinerja/gabung-rko';
import { pastikanKelompokRekeningSah } from './kinerja-kelompok-rekening';
export { KinerjaKelompokRekeningTidakAdaError, KinerjaKelompokRekeningDuplikatError } from './kinerja-kelompok-rekening';
export type { JenisKelompokBelanja, KelompokBelanjaRingkas };

export type { SumberSSK };
export type MasterTipe = 'program' | 'kegiatan' | 'subkegiatan' | 'uraian_ssk' | 'sumber_anggaran';
export const MONTHS_KEYS = ['jan','feb','mar','apr','mei','jun','jul','agu','sep','okt','nov','des'] as const;
export type MonthKey = typeof MONTHS_KEYS[number];

export type SskMonths = Record<MonthKey, number>;

export interface MasterRow {
  id: number;
  tahun: string;
  tipe: MasterTipe;
  sumber: SumberSSK | null;
  nama: string;
  program_ref: string | null;      // kegiatan, subkegiatan, uraian_ssk
  kegiatan_ref: string | null;     // subkegiatan, uraian_ssk
  subkegiatan_ref: string | null;  // uraian_ssk
  urut: number;
  /** RENAKSI = diambil lewat Init Renaksi (lib/kinerja/asal-renaksi.ts). */
  asal: AsalMaster;
  /** Soft-FK ke rencana_aksi.id — penanda indikator Renaksi untuk tipe uraian_ssk. */
  renaksi_indikator_id: number | null;
}

export interface RekeningRow {
  id: number;
  tahun: string;
  sumber: SumberSSK;
  uraian: string;
  uraian_ssk: string | null;
  sumber_anggaran: string | null;
  program: string | null;
  kegiatan: string | null;
  subkegiatan: string | null;
  kelompok_rekening_id: number | null;
  volume: number | null;
  satuan: string | null;
  harga_satuan: number | null;
  jumlah: number;
  jumlah_manual: boolean;
  urut: number;
}

export interface SskRow {
  id: number;
  tahun: string;
  sumber: SumberSSK;
  uraian_ssk: string;
  uraian: string;
  program: string;
  kegiatan: string;
  subkegiatan: string;
  kelompok_belanja_id?: number | null;
  kelompok_rekening_id?: number | null;
  volume?: number | null;
  satuan?: string | null;
  harga_satuan?: number | null;
  jumlah?: number;
  jumlah_manual?: boolean;
  pagu: number;
  months: SskMonths;
  months_pct: SskMonths;
  total: number;
  total_pct: number;
  urut: number;
}

export function emptyMonths(): SskMonths {
  return { jan:0, feb:0, mar:0, apr:0, mei:0, jun:0, jul:0, agu:0, sep:0, okt:0, nov:0, des:0 };
}

function parseJson<T>(v: unknown, fallback: T): T {
  if (!v) return fallback;
  if (typeof v === 'object') return v as T;
  try { return JSON.parse(v as string) as T; } catch { return fallback; }
}

// ─── Master ──────────────────────────────────────────────────────────────────

// _sumber param sengaja unused: API signature kompat, dipakai di sibling getMasterByTipe.
export async function getMasterRows(tahun: string, tipe: MasterTipe, _sumber?: SumberSSK | null) {
  return await sql`
    SELECT id, tahun, tipe, sumber, nama, program_ref, kegiatan_ref, subkegiatan_ref, urut, asal, renaksi_indikator_id
    FROM kinerja_master
    WHERE tahun = ${tahun} AND tipe = ${tipe}
    ORDER BY urut, nama
  ` as MasterRow[];
}

export async function createMasterRow(
  tahun: string, tipe: MasterTipe, nama: string, sumber: SumberSSK | null, userId: number,
  programRef?: string | null, kegiatanRef?: string | null, subkegiatanRef?: string | null,
  asal: AsalMaster = 'MANUAL', renaksiIndikatorId: number | null = null,
) {
  const pRef = (['kegiatan','subkegiatan','uraian_ssk'].includes(tipe) && programRef) ? programRef : null;
  const kRef = (['subkegiatan','uraian_ssk'].includes(tipe) && kegiatanRef) ? kegiatanRef : null;
  const sRef = (tipe === 'uraian_ssk' && subkegiatanRef) ? subkegiatanRef : null;
  const indikatorId = tipe === 'uraian_ssk' ? renaksiIndikatorId : null;
  return await withTransaction(async ({ tx }) => {
    if (sumber) await kunciSumber(tx, sumber);
    const [mx] = await tx`
      SELECT COALESCE(MAX(urut), 0) + 1 AS next
      FROM kinerja_master WHERE tahun = ${tahun} AND tipe = ${tipe}
    ` as { next: number }[];
    const urut = Number(mx?.next ?? 1);
    const [r] = await tx`
      INSERT INTO kinerja_master (tahun, tipe, sumber, nama, program_ref, kegiatan_ref, subkegiatan_ref, urut, created_by, asal, renaksi_indikator_id)
      VALUES (${tahun}, ${tipe}, ${sumber}, ${nama}, ${pRef}, ${kRef}, ${sRef}, ${urut}, ${userId}, ${asal}, ${indikatorId})
    ` as { insertId: number }[];
    return r?.insertId;
  });
}

// T12: baris master yang tidak ada dulu dijawab "berhasil" — UPDATE 0 baris tidak
// dianggap apa-apa. Pemanggilnya jadi tak bisa membedakan sukses dari salah id.
export class KinerjaMasterTidakAdaError extends Error {
  constructor() {
    super('Baris master tidak ditemukan.');
    this.name = 'KinerjaMasterTidakAdaError';
  }
}

// T12: hierarki master disambung lewat TEKS NAMA (program_ref/kegiatan_ref/
// subkegiatan_ref), bukan foreign key — MySQL tidak punya cara menolak sendiri.
export class KinerjaMasterPunyaAnakError extends Error {
  constructor(jumlah: number) {
    super(`Tidak bisa dihapus — masih ada ${jumlah} baris master di bawahnya. Hapus dari tingkat terbawah lebih dulu.`);
    this.name = 'KinerjaMasterPunyaAnakError';
  }
}

// Ganti nama / pindah induk / gabung: lib/data/kinerja-master-ubah.ts (ikut menjalar
// ke Rekening, RKO, Realisasi).

type MasterRingkas = { nama: string; tipe: MasterTipe; tahun: string };

/**
 * T12 — mengembalikan baris yang dihapus supaya route bisa mencatat NAMANYA di
 * audit log. Dulu jejaknya cuma "Hapus master id=42"; barisnya sudah lenyap, jadi
 * enam bulan kemudian tidak ada cara tahu 42 itu apa. Jejak audit yang tidak bisa
 * dibaca ulang sama saja dengan tidak ada.
 *
 * Anak yang dihitung HANYA sesama baris `kinerja_master`. Kolom program/kegiatan/
 * subkegiatan di `kinerja_ssk` SENGAJA tidak ikut dihitung: isinya salinan teks
 * hasil Inject Rekening, bukan penunjuk hidup — baris SSK tetap utuh dan terbaca
 * walau masternya dihapus. Yang hilang cuma pilihannya di dropdown.
 */
export async function deleteMasterRow(id: number): Promise<MasterRingkas> {
  const row = (await sql`SELECT nama, tipe, tahun FROM kinerja_master WHERE id = ${id} LIMIT 1`) as unknown as MasterRingkas[];
  if (!row[0]) throw new KinerjaMasterTidakAdaError();
  const { nama, tipe, tahun } = row[0];

  // Nama bisa dipikul lebih dari satu baris (tidak ada UNIQUE di kolom nama).
  // Selama masih ada saudara yang memikul nama sama, anaknya tidak jadi yatim.
  let hitung: Array<{ sisa: number; anak: number }> | null = null;
  if (tipe === 'program') {
    hitung = await sql`
      SELECT
        (SELECT COUNT(*) FROM kinerja_master WHERE tahun=${tahun} AND tipe='program' AND nama=${nama} AND id<>${id}) AS sisa,
        (SELECT COUNT(*) FROM kinerja_master WHERE tahun=${tahun} AND program_ref=${nama})                           AS anak
    ` as unknown as Array<{ sisa: number; anak: number }>;
  } else if (tipe === 'kegiatan') {
    hitung = await sql`
      SELECT
        (SELECT COUNT(*) FROM kinerja_master WHERE tahun=${tahun} AND tipe='kegiatan' AND nama=${nama} AND id<>${id}) AS sisa,
        (SELECT COUNT(*) FROM kinerja_master WHERE tahun=${tahun} AND kegiatan_ref=${nama})                           AS anak
    ` as unknown as Array<{ sisa: number; anak: number }>;
  } else if (tipe === 'subkegiatan') {
    hitung = await sql`
      SELECT
        (SELECT COUNT(*) FROM kinerja_master WHERE tahun=${tahun} AND tipe='subkegiatan' AND nama=${nama} AND id<>${id}) AS sisa,
        (SELECT COUNT(*) FROM kinerja_master WHERE tahun=${tahun} AND subkegiatan_ref=${nama})                           AS anak
    ` as unknown as Array<{ sisa: number; anak: number }>;
  }

  if (hitung) {
    const sisa = Number(hitung[0]?.sisa ?? 0);
    const anak = Number(hitung[0]?.anak ?? 0);
    if (sisa === 0 && anak > 0) throw new KinerjaMasterPunyaAnakError(anak);
  }

  await sql`DELETE FROM kinerja_master WHERE id = ${id}`;
  return { nama, tipe, tahun };
}

// ─── Init Renaksi → Master ──────────────────────────────────────────────────
// Ambil distinct program/kegiatan/sub_kegiatan dari rencana_aksi tahun X,
// dedup vs kinerja_master existing (key: tipe+nama_lower+program_ref+kegiatan_ref),
// insert urut: program → kegiatan → subkegiatan dalam 1 transaksi (parent ref aman).
// Dry-run: tidak insert, hanya return count "akan diinsert" — untuk modal preview.

export interface InitRenaksiResult {
  raTotal: number;
  programInserted: number;
  programSkipped: number;
  kegiatanInserted: number;
  kegiatanSkipped: number;
  subkegiatanInserted: number;
  subkegiatanSkipped: number;
  /** Sumber dana yang dipakai rincian pagu Renaksi (konsep renaksi-pagu-rko §6a). */
  sumberInserted: number;
  sumberSkipped: number;
}

/**
 * `pilih` = kunci jalur (`kunciJalur`) dari dialog "Perbarui dari Rencana Aksi"; induk yang
 * juga baru ikut dibuat. Tanpa `pilih` = semua yang belum ada (tombol Init Renaksi).
 */
export async function initMasterFromRenaksi(
  tahun: string,
  userId: number,
  dry: boolean = false,
  pilih?: readonly string[],
): Promise<InitRenaksiResult> {
  const tahunNum = Number(tahun);
  const raRows = await barisRenaksiPembanding(sql, tahunNum);

  const existing = await sql`
    SELECT tipe, nama, program_ref, kegiatan_ref
    FROM kinerja_master
    WHERE tahun = ${tahun} AND tipe IN ('program','kegiatan','subkegiatan','sumber_anggaran')
  ` as { tipe: string; nama: string; program_ref: string | null; kegiatan_ref: string | null }[];

  // Bintang penanda tingkat dari matriks Renaksi ("PROGRAM X ***") dibuang — dulu ikut
  // tersalin dan melahirkan entri kembar di samping entri manual tanpa bintang. Entri
  // lama yang masih berbintang dianggap sudah ada (dirapikan lewat "Rapikan Bintang").
  const keyOf = (tipe: string, nama: string, pRef: string | null, kRef: string | null) =>
    `${tipe}|${buangBintang(nama).toLowerCase()}|${buangBintang(pRef ?? '')}|${buangBintang(kRef ?? '')}`;
  const existSet = new Set(existing.map(e => keyOf(e.tipe, e.nama, e.program_ref, e.kegiatan_ref)));

  const programSet = new Set<string>();
  const kegiatanMap = new Map<string, { nama: string; program_ref: string }>();
  const subkegMap = new Map<string, { nama: string; program_ref: string; kegiatan_ref: string }>();
  const sumberMap = new Map<string, string>();

  for (const r of raRows) {
    const prog = buangBintang(r.program ?? '');
    const keg = buangBintang(r.kegiatan ?? '');
    const sub = buangBintang(r.sub_kegiatan ?? '');
    if (r.level === 'sumber' && prog) {
      if (!sumberMap.has(prog.toLowerCase())) sumberMap.set(prog.toLowerCase(), prog);
    } else if (r.level === 'program' && prog) {
      programSet.add(prog);
    } else if (r.level === 'kegiatan' && prog && keg) {
      const k = `${keg.toLowerCase()}|${prog.toLowerCase()}`;
      if (!kegiatanMap.has(k)) kegiatanMap.set(k, { nama: keg, program_ref: prog });
    } else if (r.level === 'sub-kegiatan' && prog && keg && sub) {
      const k = `${sub.toLowerCase()}|${prog.toLowerCase()}|${keg.toLowerCase()}`;
      if (!subkegMap.has(k)) subkegMap.set(k, { nama: sub, program_ref: prog, kegiatan_ref: keg });
    }
  }

  let programsToInsert = [...programSet].filter(p => !existSet.has(keyOf('program', p, null, null)));
  let kegiatansToInsert = [...kegiatanMap.values()].filter(k => !existSet.has(keyOf('kegiatan', k.nama, k.program_ref, null)));
  let subkegsToInsert = [...subkegMap.values()].filter(s => !existSet.has(keyOf('subkegiatan', s.nama, s.program_ref, s.kegiatan_ref)));
  let sumberToInsert = [...sumberMap.values()].filter(n => !existSet.has(keyOf('sumber_anggaran', n, null, null)));
  if (pilih) {
    const kandidat = [
      ...programsToInsert.map(n => ({ tipe: 'program' as const, nama: n, program_ref: null, kegiatan_ref: null })),
      ...kegiatansToInsert.map(x => ({ tipe: 'kegiatan' as const, nama: x.nama, program_ref: x.program_ref, kegiatan_ref: null })),
      ...subkegsToInsert.map(x => ({ tipe: 'subkegiatan' as const, nama: x.nama, program_ref: x.program_ref, kegiatan_ref: x.kegiatan_ref })),
      ...sumberToInsert.map(n => ({ tipe: 'sumber_anggaran' as const, nama: n, program_ref: null, kegiatan_ref: null })),
    ].map(x => ({ ...x, kunci: kunciJalur(x.tipe, x.nama, x.program_ref, x.kegiatan_ref) }));
    const terpilih = lengkapiIndukPilihan(pilih, kandidat);
    programsToInsert = programsToInsert.filter(n => terpilih.has(kunciJalur('program', n, null, null)));
    kegiatansToInsert = kegiatansToInsert.filter(x => terpilih.has(kunciJalur('kegiatan', x.nama, x.program_ref, null)));
    subkegsToInsert = subkegsToInsert.filter(x => terpilih.has(kunciJalur('subkegiatan', x.nama, x.program_ref, x.kegiatan_ref)));
    sumberToInsert = sumberToInsert.filter(n => terpilih.has(kunciJalur('sumber_anggaran', n, null, null)));
  }

  const result: InitRenaksiResult = {
    raTotal: raRows.length,
    programInserted: programsToInsert.length,
    programSkipped: programSet.size - programsToInsert.length,
    kegiatanInserted: kegiatansToInsert.length,
    kegiatanSkipped: kegiatanMap.size - kegiatansToInsert.length,
    subkegiatanInserted: subkegsToInsert.length,
    subkegiatanSkipped: subkegMap.size - subkegsToInsert.length,
    sumberInserted: sumberToInsert.length,
    sumberSkipped: sumberMap.size - sumberToInsert.length,
  };

  if (dry) return result;

  // `asal` RENAKSI: lencana di Master/Rekening + pembanding "Rencana Aksi berubah"
  // (docs/konsep/renaksi/CONCEPT-renaksi-terhubung.md §5). Entri lama yang dilewati tidak ditandai di sini.
  const cols = ['tahun','tipe','sumber','nama','program_ref','kegiatan_ref','subkegiatan_ref','urut','created_by','asal'];

  await withTransaction(async ({ tx, conn }) => {
    const [pUrut] = await tx`SELECT COALESCE(MAX(urut),0) AS m FROM kinerja_master WHERE tahun = ${tahun} AND tipe = 'program'` as { m: number }[];
    const [kUrut] = await tx`SELECT COALESCE(MAX(urut),0) AS m FROM kinerja_master WHERE tahun = ${tahun} AND tipe = 'kegiatan'` as { m: number }[];
    const [sUrut] = await tx`SELECT COALESCE(MAX(urut),0) AS m FROM kinerja_master WHERE tahun = ${tahun} AND tipe = 'subkegiatan'` as { m: number }[];
    let pStart = Number(pUrut?.m ?? 0);
    let kStart = Number(kUrut?.m ?? 0);
    let sStart = Number(sUrut?.m ?? 0);

    if (programsToInsert.length > 0) {
      const rows = programsToInsert.map(p => [tahun, 'program', null, p, null, null, null, ++pStart, userId, 'RENAKSI']);
      await bulkInsert('kinerja_master', cols, rows, conn);
    }
    if (kegiatansToInsert.length > 0) {
      const rows = kegiatansToInsert.map(k => [tahun, 'kegiatan', null, k.nama, k.program_ref, null, null, ++kStart, userId, 'RENAKSI']);
      await bulkInsert('kinerja_master', cols, rows, conn);
    }
    if (subkegsToInsert.length > 0) {
      const rows = subkegsToInsert.map(s => [tahun, 'subkegiatan', null, s.nama, s.program_ref, s.kegiatan_ref, null, ++sStart, userId, 'RENAKSI']);
      await bulkInsert('kinerja_master', cols, rows, conn);
    }
    // Init/Perbarui dari Renaksi mengisi bawaan penanda uraian_ssk yang masih kosong
    // hanya untuk entitas dengan tepat satu indikator (konsep LKJIP §10.2).
    await isiDefaultIndikatorRenaksi(tx, tahun);
    if (sumberToInsert.length > 0) {
      const [aUrut] = await tx`SELECT COALESCE(MAX(urut),0) AS m FROM kinerja_master WHERE tahun = ${tahun} AND tipe = 'sumber_anggaran'` as { m: number }[];
      let aStart = Number(aUrut?.m ?? 0);
      const rows = sumberToInsert.map(n => [tahun, 'sumber_anggaran', null, n, null, null, null, ++aStart, userId, 'RENAKSI']);
      await bulkInsert('kinerja_master', cols, rows, conn);
    }
  });

  return result;
}

// ─── Kelompok Belanja (master global semua tahun) ─────────────────────────────

export class KinerjaKelompokBelanjaTidakAdaError extends Error {
  constructor() { super('Kelompok belanja tidak ditemukan.'); this.name = 'KinerjaKelompokBelanjaTidakAdaError'; }
}
export class KinerjaKelompokBelanjaDuplikatError extends Error {
  constructor(nama: string) { super(`Sub-jenis "${nama}" sudah ada di jenis belanja ini.`); this.name = 'KinerjaKelompokBelanjaDuplikatError'; }
}
export class KinerjaKelompokBelanjaDipakaiError extends Error {
  constructor(jumlah: number) {
    super(`Tidak bisa dihapus — masih dipakai ${jumlah} baris SSK (semua versi). Lepas penandanya dulu.`);
    this.name = 'KinerjaKelompokBelanjaDipakaiError';
  }
}

export async function getKelompokBelanjaRows(): Promise<KelompokBelanjaRingkas[]> {
  const rows = await sql`
    SELECT id, jenis, nama, urut
    FROM kinerja_kelompok_belanja
    ORDER BY FIELD(jenis, 'PEGAWAI', 'BARANG_JASA', 'MODAL'), urut, nama
  ` as { id: unknown; jenis: unknown; nama: unknown; urut: unknown }[];
  return rows.map(r => ({
    id: Number(r.id), jenis: String(r.jenis) as JenisKelompokBelanja,
    nama: String(r.nama), urut: Number(r.urut ?? 0),
  }));
}

export async function createKelompokBelanjaRow(jenis: JenisKelompokBelanja, nama: string): Promise<number> {
  const [dup] = await sql`
    SELECT id FROM kinerja_kelompok_belanja WHERE jenis = ${jenis} AND nama = ${nama} LIMIT 1
  ` as { id: unknown }[];
  if (dup) throw new KinerjaKelompokBelanjaDuplikatError(nama);
  const [mx] = await sql`
    SELECT COALESCE(MAX(urut), 0) + 1 AS next FROM kinerja_kelompok_belanja WHERE jenis = ${jenis}
  ` as { next: unknown }[];
  try {
    const [r] = await sql`
      INSERT INTO kinerja_kelompok_belanja (jenis, nama, urut)
      VALUES (${jenis}, ${nama}, ${Number(mx?.next ?? 1)})
    ` as { insertId: number }[];
    return r?.insertId ?? 0;
  } catch (e) {
    if ((e as { code?: string }).code === 'ER_DUP_ENTRY') throw new KinerjaKelompokBelanjaDuplikatError(nama);
    throw e;
  }
}

export async function updateKelompokBelanjaRow(id: number, nama: string): Promise<{ nama_lama: string; jenis: JenisKelompokBelanja }> {
  let hasil: { nama_lama: string; jenis: JenisKelompokBelanja } | null = null;
  await withTransaction(async ({ tx }) => {
    const [row] = await tx`
      SELECT nama, jenis FROM kinerja_kelompok_belanja WHERE id = ${id} FOR UPDATE
    ` as { nama: unknown; jenis: unknown }[];
    if (!row) throw new KinerjaKelompokBelanjaTidakAdaError();
    const jenis = String(row.jenis) as JenisKelompokBelanja;
    const [dup] = await tx`
      SELECT id FROM kinerja_kelompok_belanja WHERE jenis = ${jenis} AND nama = ${nama} AND id <> ${id} LIMIT 1
    ` as { id: unknown }[];
    if (dup) throw new KinerjaKelompokBelanjaDuplikatError(nama);
    await tx`UPDATE kinerja_kelompok_belanja SET nama = ${nama} WHERE id = ${id}`;
    hasil = { nama_lama: String(row.nama), jenis };
  });
  return hasil!;
}

export async function deleteKelompokBelanjaRow(id: number): Promise<{ nama: string; jenis: JenisKelompokBelanja }> {
  let hasil: { nama: string; jenis: JenisKelompokBelanja } | null = null;
  try {
    await withTransaction(async ({ tx }) => {
      const [row] = await tx`
        SELECT nama, jenis FROM kinerja_kelompok_belanja WHERE id = ${id} FOR UPDATE
      ` as { nama: unknown; jenis: unknown }[];
      if (!row) throw new KinerjaKelompokBelanjaTidakAdaError();
      const [ref] = await tx`
        SELECT COUNT(*) AS n FROM kinerja_ssk WHERE kelompok_belanja_id = ${id}
      ` as { n: unknown }[];
      const n = Number(ref?.n ?? 0);
      if (n > 0) throw new KinerjaKelompokBelanjaDipakaiError(n);
      await tx`DELETE FROM kinerja_kelompok_belanja WHERE id = ${id}`;
      hasil = { nama: String(row.nama), jenis: String(row.jenis) as JenisKelompokBelanja };
    });
  } catch (e) {
    if ((e as { code?: string }).code === 'ER_ROW_IS_REFERENCED_2') throw new KinerjaKelompokBelanjaDipakaiError(1);
    throw e;
  }
  return hasil!;
}

// ─── Rekening ─────────────────────────────────────────────────────────────────

export async function getRekeningRows(tahun: string, sumber: SumberSSK): Promise<RekeningRow[]> {
  const raw = await sql`
    SELECT id, tahun, sumber, uraian, uraian_ssk, sumber_anggaran,
           program, kegiatan, subkegiatan, kelompok_rekening_id,
           volume, satuan, harga_satuan, jumlah, jumlah_manual, urut
    FROM kinerja_rekening
    WHERE tahun = ${tahun} AND sumber = ${sumber}
    ORDER BY urut
  ` as (Omit<RekeningRow, 'id' | 'kelompok_rekening_id' | 'volume' | 'satuan' | 'harga_satuan' | 'jumlah' | 'jumlah_manual' | 'urut'> & {
    id: unknown; kelompok_rekening_id?: unknown; volume?: unknown; satuan?: unknown;
    harga_satuan?: unknown; jumlah?: unknown; jumlah_manual?: unknown; urut?: unknown;
  })[];
  return raw.map(r => ({
    ...r,
    id: Number(r.id),
    urut: Number(r.urut ?? 0),
    kelompok_rekening_id: r.kelompok_rekening_id == null ? null : Number(r.kelompok_rekening_id),
    volume: r.volume == null ? null : Number(r.volume),
    satuan: r.satuan == null ? null : String(r.satuan),
    harga_satuan: r.harga_satuan == null ? null : Number(r.harga_satuan),
    jumlah: Number(r.jumlah ?? 0),
    jumlah_manual: Number(r.jumlah_manual ?? 0) === 1,
  } as RekeningRow));
}

/** Suntingan Rekening ikut mengubah RKO/Realisasi — ditanyakan dulu, tidak ada yang ditulis. */
export class KinerjaPerluJalarError extends Error {
  constructor(public jalaran: RingkasJalarRekening) {
    super('Perubahan rekening ikut mengubah RKO & Realisasi — konfirmasi dulu.');
    this.name = 'KinerjaPerluJalarError';
  }
}

/**
 * Rekening yang berganti nama/rantai (dipasangkan lewat `id`) ikut mengubah salinannya di
 * RKO semua versi dan Realisasi sumber ini — aturannya `rencanaJalarRekening`. `jalarkan`
 * = sudah dikonfirmasi; tanpa itu dan ada yang menjalar → `KinerjaPerluJalarError`.
 */
export async function saveRekeningBatch(
  tahun: string,
  sumber: SumberSSK,
  rows: (Pick<RekeningRow, 'uraian' | 'uraian_ssk' | 'sumber_anggaran' | 'program' | 'kegiatan' | 'subkegiatan'> & {
    id?: number;
    kelompok_rekening_id?: number | null;
    volume?: number | null;
    satuan?: string | null;
    harga_satuan?: number | null;
    jumlah?: number;
    jumlah_manual?: boolean;
  })[],
  userId: number,
  force = false,
  jalarkan = false,
  alasanPaguRenaksi: string | null = null,
): Promise<{ rows: RekeningRow[]; jalaran: RingkasJalarRekening; paguDitembus: PelanggaranPagu[] }> {
  let jalaran = ringkasJalarRekening(rencanaJalarRekening([], [], [], []), sumber);
  let paguDitembus: PelanggaranPagu[] = [];
  // PERF-C1: DELETE + bulk INSERT dalam transaction (atomicity + 1 round-trip)
  await withTransaction(async ({ tx, conn }) => {
    await kunciSumberAktif(tx, sumber);
    // L84: kunci tahun Renaksi (pagar pagu Rencana Aksi, urutan sama dengan Simpan RKO), lalu
    // gembok RKO & Realisasi sumber ini, urutan sama dengan Simpan RKO dan Master menjalar.
    // Rekening sendiri tetap tanpa angka kunci optimistik.
    await kunciTahunRenaksi(tx, Number(tahun));
    await kunciVersiSsk(tx, tahun, sumber);
    await acquireBludLock(tx, REALISASI_LOCK_ENTITY, realisasiLockKey(tahun, sumber));
    const paguSebelum = await potretPaguRekening(tx, Number(tahun), sumber);
    const lama = await tx`
      SELECT id, uraian, uraian_ssk, program, kegiatan, subkegiatan FROM kinerja_rekening
      WHERE tahun = ${tahun} AND sumber = ${sumber} ORDER BY urut, id FOR UPDATE
    ` as RekeningLama[];
    pagarReplace(`Rekening ${sumber} ${tahun}`, lama.length, rows.length, force);

    // Angka dihitung SERVER (L82: aturan di API, bukan hanya di layar); kelompok wajib milik
    // tahun + sumber ini (L68 soft-FK). Ditolak sebelum DELETE, jadi tak ada yang tertulis.
    const angka = rows.map(r => normalAngkaRekening(r));
    await pastikanKelompokRekeningSah(tx, tahun, sumber, angka.map(a => a.kelompok_rekening_id));

    const rko = await tx`
      SELECT id, versi_tipe, versi_seq, canonical_id, uraian, uraian_ssk, program, kegiatan, subkegiatan
      FROM kinerja_ssk WHERE tahun = ${tahun} AND sumber = ${sumber} ORDER BY id
    ` as BarisRkoRekening[];
    const real = await tx`
      SELECT id, ssk_canonical_id, keterangan, uraian_ssk, program, kegiatan, subkegiatan
      FROM kinerja_realisasi WHERE tahun = ${tahun} AND sumber = ${sumber} ORDER BY id
    ` as BarisRealRekening[];
    const rencana = rencanaJalarRekening(
      lama.map(r => ({ ...r, id: Number(r.id) })), rows,
      rko.map(r => ({ ...r, id: Number(r.id), versi_seq: Number(r.versi_seq), canonical_id: String(r.canonical_id ?? '') })),
      real.map(r => ({ ...r, id: Number(r.id), ssk_canonical_id: String(r.ssk_canonical_id ?? ''), keterangan: String(r.keterangan ?? '') })),
    );
    jalaran = ringkasJalarRekening(rencana, sumber);
    if (perluKonfirmasiJalar(jalaran) && !jalarkan) throw new KinerjaPerluJalarError(jalaran);

    await tx`DELETE FROM kinerja_rekening WHERE tahun = ${tahun} AND sumber = ${sumber}`;
    // SEBELUM `return` di bawah (L69). `versiKe` null: fungsi ini memang tidak
    // punya gembok optimistik sama sekali — mengarang angkanya berbohong.
    await catatRiwayatSimpan(tx, {
      jenis: 'REKENING', tahun, sumber, versiTipe: null, versiSeq: null,
      baris: rows, totalNilai: hitungTotalNilai('REKENING', rows),
      versiKe: null, userId,
    });
    await tulisJalarRekening(tx, tahun, sumber, rencana, userId);
    // Bukan `return` dini: pagar pagu Rencana Aksi di bawah wajib jalan juga untuk simpanan kosong.
    if (rows.length > 0) {
      const values = rows.map((r, i) => {
        const a = angka[i];
        return [
          tahun, sumber, r.uraian, r.uraian_ssk ?? null, r.sumber_anggaran ?? null,
          r.program ?? null, r.kegiatan ?? null, r.subkegiatan ?? null,
          a.kelompok_rekening_id, a.volume, a.satuan, a.harga_satuan, a.jumlah, a.jumlah_manual ? 1 : 0,
          i + 1, userId, userId,
        ];
      });
      await bulkInsert(
        'kinerja_rekening',
        ['tahun','sumber','uraian','uraian_ssk','sumber_anggaran','program','kegiatan','subkegiatan',
         'kelompok_rekening_id','volume','satuan','harga_satuan','jumlah','jumlah_manual',
         'urut','created_by','updated_by'],
        values,
        conn,
      );
    }
    // Pagar Rekening: jumlah rekening tab ini vs pagu Renaksi berlaku (sama dengan pita Rekening).
    paguDitembus = await pagarPaguRekening(tx, Number(tahun), sumber, paguSebelum, alasanPaguRenaksi);
  });
  // DELETE + INSERT melahirkan id baru — layar memakai id ini untuk memasangkan suntingan berikutnya.
  return { rows: await getRekeningRows(tahun, sumber), jalaran, paguDitembus };
}

/**
 * Satu UPDATE per kelompok nilai baru; `updated_at = updated_at` — label yang mengikuti
 * Rekening bukan suntingan isi (pola Master menjalar). Angka kunci RKO per versi &
 * Realisasi dinaikkan supaya tab yang terbuka kena 409, bukan menulis balik nama lama.
 */
async function tulisJalarRekening(tx: TxSql, tahun: string, sumber: SumberSSK, r: RencanaJalarRekening, userId: number) {
  for (const k of kelompokkanNilai(r.rko.map(x => ({ id: x.baris.id, nilai: x.nilai })))) {
    const n = k.nilai;
    await tx`UPDATE kinerja_ssk SET uraian = ${n.uraian}, uraian_ssk = ${n.uraian_ssk}, program = ${n.program}, kegiatan = ${n.kegiatan}, subkegiatan = ${n.subkegiatan}, updated_at = updated_at WHERE id IN (${k.ids})`;
  }
  for (const k of kelompokkanNilai(r.realisasi.map(x => ({ id: x.baris.id, nilai: x.nilai })))) {
    const n = k.nilai;
    await tx`UPDATE kinerja_realisasi SET keterangan = ${n.uraian}, uraian_ssk = ${n.uraian_ssk}, program = ${n.program}, kegiatan = ${n.kegiatan}, subkegiatan = ${n.subkegiatan}, updated_at = updated_at WHERE id IN (${k.ids})`;
  }
  const versi = [...new Set(r.rko.map(x => `${x.baris.versi_tipe}:${x.baris.versi_seq}`))].sort();
  for (const v of versi) await bumpBludVersion(tx, 'kinerja_ssk', `${tahun}:${sumber}:${v}`, userId);
  if (r.realisasi.length > 0) await bumpBludVersion(tx, REALISASI_LOCK_ENTITY, realisasiLockKey(tahun, sumber), userId);
}

// ─── SSK ──────────────────────────────────────────────────────────────────────

export async function getSskRows(
  tahun: string,
  sumber: SumberSSK,
  versiTipe: 'MURNI' | 'PERUBAHAN' = 'MURNI',
  versiSeq: number = 0,
): Promise<SskRow[]> {
  // Refactor Versi (Checkpoint C): filter by versi_tipe + versi_seq.
  // Default MURNI seq=0 untuk backwards-compat.
  const raw = await sql`
    SELECT id, tahun, sumber, uraian_ssk, uraian,
           COALESCE(program,'') AS program, COALESCE(kegiatan,'') AS kegiatan, COALESCE(subkegiatan,'') AS subkegiatan,
           kelompok_belanja_id, kelompok_rekening_id, volume, satuan, harga_satuan, jumlah, jumlah_manual,
           pagu, months, months_pct, total, total_pct, urut,
           canonical_id, versi_tipe, versi_seq, is_nullified, locked_at
    FROM kinerja_ssk
    WHERE tahun = ${tahun} AND sumber = ${sumber}
      AND versi_tipe = ${versiTipe} AND versi_seq = ${versiSeq}
    ORDER BY urut
  ` as (Omit<SskRow, 'months' | 'months_pct' | 'pagu' | 'total' | 'total_pct'> & {
    months: unknown; months_pct: unknown; pagu: unknown; total: unknown; total_pct: unknown;
    kelompok_rekening_id?: unknown; volume?: unknown; satuan?: unknown; harga_satuan?: unknown;
    jumlah?: unknown; jumlah_manual?: unknown;
    canonical_id?: unknown; versi_tipe?: unknown; versi_seq?: unknown;
    is_nullified?: unknown; locked_at?: unknown;
  })[];

  return raw.map(r => ({
    ...r,
    kelompok_belanja_id: r.kelompok_belanja_id == null ? null : Number(r.kelompok_belanja_id),
    kelompok_rekening_id: r.kelompok_rekening_id == null ? null : Number(r.kelompok_rekening_id),
    volume: r.volume == null ? null : Number(r.volume),
    satuan: r.satuan == null || r.satuan === '' ? null : String(r.satuan),
    harga_satuan: r.harga_satuan == null ? null : Number(r.harga_satuan),
    jumlah: Number(r.jumlah ?? 0),
    jumlah_manual: Number(r.jumlah_manual ?? 0) === 1,
    pagu:         Number(r.pagu ?? 0),
    total:        Number(r.total ?? 0),
    total_pct:    Number(r.total_pct ?? 0),
    months:       parseJson<SskMonths>(r.months, emptyMonths()),
    months_pct:   parseJson<SskMonths>(r.months_pct, emptyMonths()),
    canonical_id: String(r.canonical_id ?? ''),
    versi_tipe:   (r.versi_tipe === 'PERUBAHAN' ? 'PERUBAHAN' : 'MURNI') as 'MURNI'|'PERUBAHAN',
    versi_seq:    Number(r.versi_seq ?? 0),
    is_nullified: Number(r.is_nullified ?? 0) === 1,
    locked_at:    r.locked_at ? toDatetimeStr(r.locked_at) : null,
  } as SskRow));
}

// V3-6: optimistic version lock untuk Kinerja whole-replace (DELETE+INSERT).
// Reuse tabel generik `blud_locks` (entity+key_id+version) — pola L51, tanpa migration baru.
export class KinerjaVersionConflictError extends Error {
  constructor(public expected: number, public actual: number) {
    super('Data Kinerja sudah diubah pengguna lain. Memuat versi terbaru.');
    this.name = 'KinerjaVersionConflictError';
  }
}
/**
 * Siapa & kapan gembok ini terakhir dinaikkan — untuk kalimat 409 "Budi (pukul 10:42)
 * menyimpan". Dibaca dari baris gembok itu sendiri, bukan audit: bump-nya satu
 * transaksi dengan tulisannya, jadi mustahil menunjuk simpanan yang lain.
 *
 * `pada` sudah berbentuk frasa: "pukul 10:42" untuk hari ini, "12/10/2026 pukul 16:05"
 * untuk hari lain — tab yang dibiarkan terbuka semalam tidak boleh mendengar simpanan
 * kemarin seolah terjadi selagi ia mengetik. Hari ini menurut jam MySQL, jam yang sama
 * yang menulis `updated_at`.
 */
export async function penyimpanTerakhir(entity: string, keyId: string): Promise<{ oleh: string | null; pada: string | null }> {
  const rows = await sql`
    SELECT COALESCE(u.nama_lengkap, u.username) AS oleh,
           CONCAT(IF(DATE(l.updated_at) = CURDATE(), '', DATE_FORMAT(l.updated_at, '%d/%m/%Y ')),
                  'pukul ', DATE_FORMAT(l.updated_at, '%H:%i')) AS pada
    FROM blud_locks l LEFT JOIN users u ON u.id = l.updated_by
    WHERE l.entity = ${entity} AND l.key_id = ${keyId}
    LIMIT 1
  ` as { oleh?: unknown; pada?: unknown }[];
  return { oleh: rows[0]?.oleh ? String(rows[0].oleh) : null, pada: rows[0]?.pada ? String(rows[0].pada) : null };
}

export async function getKinerjaVersion(entity: string, keyId: string): Promise<number> {
  const rows = await sql`SELECT version FROM blud_locks WHERE entity = ${entity} AND key_id = ${keyId} LIMIT 1` as { version?: unknown }[];
  return Number(rows[0]?.version ?? 0);
}

// ─── Kunci penerbitan VERSI SSK — satu baris per (tahun, sumber) ──────────────
//
// "PERUBAHAN ke berapa berikutnya" (`MAX(versi_seq)`) itu pertanyaan berlingkup
// SELURUH versi satu sumber di satu tahun, bukan satu versi. Kunci per-versi yang
// dipakai `saveSskBatch` (`kinerja_ssk:{tahun}:{sumber}:{tipe}:{seq}`) tidak
// menjaganya — dua permintaan "Buat Perubahan" memegang kunci yang berbeda, atau
// tidak memegang apa pun, sebab versi yang akan dibuat memang belum ada (L84).
//
// WAJIB diambil sebagai pernyataan PERTAMA transaksi: pada REPEATABLE READ
// snapshot baca-konsisten lahir di SELECT BIASA yang pertama, jadi mengambilnya
// belakangan cuma menjaga jawaban yang sudah terlanjur dibaca dari foto lama (L55).
//
// INSERT IGNORE dulu (`acquireBludLock`): `SELECT … FOR UPDATE` pada baris lock
// yang BELUM ADA tidak mengunci apa pun (L69-a), dan untuk (tahun, sumber) yang
// belum pernah menerbitkan versi barisnya memang belum ada.
export const KINERJA_VERSI_ENTITY = 'kinerja_versi_ssk';

export const kinerjaVersiKey = (tahun: string, sumber: SumberSSK) => `${tahun}:${sumber}`;

export async function kunciVersiSsk(tx: TxSql, tahun: string, sumber: SumberSSK): Promise<void> {
  await acquireBludLock(tx, KINERJA_VERSI_ENTITY, kinerjaVersiKey(tahun, sumber));
}

/**
 * Versi asal "Buat Perubahan" kosong padahal tidak boleh — diterjemahkan jadi 404 di
 * route. RKO yang kosong SELURUHNYA bukan kasus ini (lihat `buatVersiPerubahan`).
 */
export class KinerjaVersiSumberKosongError extends Error {
  constructor(public tipe: string, public seq: number, sumber: SumberSSK, adaVersiLain: boolean) {
    const versi = tipe === 'MURNI' ? 'MURNI' : `${tipe}-${seq}`;
    super(adaVersiLain
      ? `RKO ${sumber} ${versi} kosong, padahal ${sumber} sudah punya versi lain. Pilih versi terbarunya dulu, baru Buat Perubahan.`
      : `RKO ${sumber} ${versi} kosong. Muat ulang daftar versinya, lalu Buat Perubahan dari MURNI.`);
    this.name = 'KinerjaVersiSumberKosongError';
  }
}

/** Dua "Buat Perubahan" bertabrakan di `uq_ks_canonical_versi` — 409, bukan 500. */
export class KinerjaVersiBentrokError extends Error {
  constructor(public seq: number) {
    super(`PERUBAHAN-${seq} baru saja dibuat pengguna lain untuk sumber ini.`);
    this.name = 'KinerjaVersiBentrokError';
  }
}

/**
 * "Buat Perubahan": salin seluruh baris versi asal jadi PERUBAHAN-n, lalu kunci versi asal.
 *
 * `copied` 0 = sumber itu belum punya satu baris RKO pun di tahun itu (mis. OBAT yang
 * tidak dianggarkan di murni). Versi baru tidak punya catatan sendiri — ia "ada" begitu
 * punya baris — jadi tidak ada yang disalin maupun dikunci; PERUBAHAN-1 baru tercatat
 * di Simpan pertama. docs/konsep/kinerja/CONCEPT-kinerja-versi-cetak.md §2.
 *
 * A6: SELURUH pembacaan yang menentukan hasil ada DI DALAM transaksi, kunci (tahun,
 * sumber) perintah pertama. Dulu `MAX(versi_seq)` dan baris sumbernya dibaca SEBELUM
 * transaksi, jadi simpanan yang mendarat di sela itu ikut terkunci tapi TIDAK ikut
 * tersalin. Rinciannya: docs/audit/AUDIT-kinerja-2026-09-04.md §A6
 */
export async function buatVersiPerubahan(
  tahun: string, sumber: SumberSSK,
  fromTipe: 'MURNI' | 'PERUBAHAN', fromSeq: number, userId: number,
): Promise<{ newVersiSeq: number; copied: number; difoto: number | null }> {
  let newVersiSeq = 0;
  let copied = 0;
  let difoto: number | null = null;
  try {
    await withTransaction(async ({ tx, conn }) => {
      await kunciSumberAktif(tx, sumber);
      // L84: snapshot baca-konsisten lahir di SELECT biasa yang pertama, jadi kunci
      // yang diambil sesudah `MAX(versi_seq)` cuma menjaga angka yang sudah basi.
      // Gembok realisasi ikut (urutan sama dengan Simpan Rekening & Master menjalar):
      // foto realisasi di bawah tidak boleh berselang-seling dengan Simpan Realisasi.
      await kunciVersiSsk(tx, tahun, sumber);
      await acquireBludLock(tx, REALISASI_LOCK_ENTITY, realisasiLockKey(tahun, sumber));

      const maxRows = await tx`
        SELECT COALESCE(MAX(versi_seq), 0) AS max_seq
        FROM kinerja_ssk
        WHERE tahun = ${tahun} AND sumber = ${sumber} AND versi_tipe = 'PERUBAHAN'
      ` as { max_seq: unknown }[];
      newVersiSeq = Number(maxRows[0]?.max_seq ?? 0) + 1;

      // FOR UPDATE pada baris SUMBERNYA: yang mengubah isinya adalah DELETE milik
      // `saveSskBatch`, dan DELETE itu yang harus menunggu.
      const sourceRows = await tx`
        SELECT id, canonical_id, uraian_ssk, uraian,
               COALESCE(program,'') AS program, COALESCE(kegiatan,'') AS kegiatan, COALESCE(subkegiatan,'') AS subkegiatan,
               kelompok_belanja_id, kelompok_rekening_id, volume, satuan, harga_satuan, jumlah, jumlah_manual,
               pagu, months, months_pct, total, total_pct, urut, is_nullified
        FROM kinerja_ssk
        WHERE tahun = ${tahun} AND sumber = ${sumber}
          AND versi_tipe = ${fromTipe} AND versi_seq = ${fromSeq}
        FOR UPDATE
      ` as Record<string, unknown>[];

      if (sourceRows.length === 0) {
        const [semua] = await tx`
          SELECT COUNT(*) AS n FROM kinerja_ssk WHERE tahun = ${tahun} AND sumber = ${sumber}
        ` as { n: unknown }[];
        const adaVersiLain = Number(semua?.n ?? 0) > 0;
        // Versi asal kosong padahal versi lain berisi = pilihan di layar basi, atau MURNI
        // dihapus lewat Reset sementara Perubahan-nya hidup. Dua-duanya salah alamat.
        if (fromTipe !== 'MURNI' || adaVersiLain) {
          throw new KinerjaVersiSumberKosongError(fromTipe, fromSeq, sumber, adaVersiLain);
        }
        return;
      }
      copied = sourceRows.length;

      await tx`
        UPDATE kinerja_ssk
        SET locked_at = NOW()
        WHERE tahun = ${tahun} AND sumber = ${sumber}
          AND versi_tipe = ${fromTipe} AND versi_seq = ${fromSeq}
          AND locked_at IS NULL
      `;

      const values = sourceRows.map(r => [
        tahun,
        sumber,
        'PERUBAHAN',
        newVersiSeq,
        String(r.canonical_id ?? ''),
        Number(r.id),         // parent_versi_id → baris versi asal langsung
        Number(r.is_nullified ?? 0) ? 1 : 0,
        String(r.uraian_ssk ?? ''),
        String(r.uraian ?? ''),
        String(r.program ?? ''),
        String(r.kegiatan ?? ''),
        String(r.subkegiatan ?? ''),
        r.kelompok_belanja_id == null ? null : Number(r.kelompok_belanja_id),
        r.kelompok_rekening_id == null ? null : Number(r.kelompok_rekening_id),
        r.volume == null ? null : Number(r.volume),
        r.satuan == null ? null : String(r.satuan),
        r.harga_satuan == null ? null : Number(r.harga_satuan),
        Number(r.jumlah ?? 0),
        Number(r.jumlah_manual ?? 0) ? 1 : 0,
        Number(r.pagu ?? 0),
        typeof r.months === 'string' ? r.months : JSON.stringify(r.months ?? {}),
        typeof r.months_pct === 'string' ? r.months_pct : JSON.stringify(r.months_pct ?? {}),
        Number(r.total ?? 0),
        Number(r.total_pct ?? 0),
        Number(r.urut ?? 0),
        userId,
      ]);

      await bulkInsert(
        'kinerja_ssk',
        [
          'tahun','sumber','versi_tipe','versi_seq','canonical_id','parent_versi_id','is_nullified',
          'uraian_ssk','uraian','program','kegiatan','subkegiatan','kelompok_belanja_id',
          'kelompok_rekening_id','volume','satuan','harga_satuan','jumlah','jumlah_manual',
          'pagu','months','months_pct','total','total_pct','urut','updated_by',
        ],
        values,
        conn,
      );

      // Versi asal kini final: realisasinya dipotret supaya laporannya tidak bergeser lagi
      // saat realisasi disunting di Perubahan (docs/konsep/kinerja/CONCEPT-kinerja-tutup-per-versi.md).
      // Angka kunci realisasi naik — tab Realisasi yang terbuka memuat ulang acuannya.
      difoto = await potretRealisasi(tx, tahun, sumber, { tipe: fromTipe, seq: fromSeq }, userId);
      await bumpBludVersion(tx, REALISASI_LOCK_ENTITY, realisasiLockKey(tahun, sumber), userId);
    });
  } catch (e) {
    // `uq_ks_canonical_versi` (migration-022) jaminan terakhir bila dua PERUBAHAN
    // ber-versi_seq sama lahir bersamaan — kuncinya di atas sudah membuat ini nyaris mustahil.
    if ((e as { code?: string }).code === 'ER_DUP_ENTRY') throw new KinerjaVersiBentrokError(newVersiSeq);
    throw e;
  }
  return { newVersiSeq, copied, difoto };
}

/**
 * Simpan RKO ke versi yang sudah terkunci — biasanya "Buat Perubahan" orang lain
 * terselip saat layar ini diketik. Kelas sendiri supaya layar bisa menjelaskannya
 * dan menyegarkan daftar versi; galat polos cuma terbaca sebagai toast.
 */
export class KinerjaVersiTerkunciError extends Error {
  constructor(public tipe: string, public seq: number, sebab?: string) {
    super(`Versi ${tipe}-${seq} sudah dikunci, tidak bisa diubah.${sebab ? ` ${sebab}` : ''}`);
    this.name = 'KinerjaVersiTerkunciError';
  }
}

// ─── Pagar simpan: replace-all tidak boleh menghapus tanpa ada yang menyatakan ──
//
// KEENAM jalur simpan modul ini (SSK, Realisasi, Rekening, Nomenklatur, CRR,
// Pendapatan) berpola DELETE-lalu-tulis-ulang. Sebelumnya penjagaan baris kosong
// berdiri SESUDAH DELETE, jadi payload kosong tetap menghapus seluruh tahun lalu
// commit.
//
// Tahap 0b cuma memasangnya di tiga yang pertama; tiga sisanya menyusul di Tahap
// 9a — dan dua di antaranya berisi uang (CRR = pendapatan & belanja 12 bulan,
// Pendapatan = target & realisasi). L69: yang terlewat selalu yang tidak sedang
// dilihat, jadi pemanggilnya dihitung di scripts/test-kinerja-riwayat-simpan.mts.
//
// Ambang & bentuk pesan menyalin lib/blud/data.ts (SAFE_DROP_THRESHOLD): bukan
// mekanisme baru, cuma dipakai di modul yang belum kebagian.
const SAFE_DROP_THRESHOLD = 0.5;

export class KinerjaReplaceSafetyError extends Error {
  constructor(public table: string, public existing: number, public incoming: number) {
    super(
      incoming === 0
        ? `Permintaan simpan tidak berisi satu baris pun, sementara ${existing} baris sudah tersimpan di ${table}. ` +
          `Kalau memang mau dikosongkan, ulangi dengan force=true.`
        : `Hanya ${incoming} baris baru vs ${existing} yang sudah tersimpan di ${table} ` +
          `(turun ${(100 - (incoming / existing) * 100).toFixed(1)}%). Pakai force=true kalau memang sengaja.`,
    );
    this.name = 'KinerjaReplaceSafetyError';
  }
}

/**
 * Dipanggil SEBELUM DELETE, di dalam transaksi yang sama supaya `existing` dibaca
 * di bawah kunci yang sama dengan tulisannya. Menaruhnya sesudah DELETE membuat
 * pemeriksaan ini tidak berarti apa-apa — barisnya sudah hilang.
 */
function pagarReplace(table: string, existing: number, incoming: number, force: boolean) {
  if (force || existing === 0) return;
  if (incoming === 0 || incoming < existing * SAFE_DROP_THRESHOLD) {
    throw new KinerjaReplaceSafetyError(table, existing, incoming);
  }
}

export interface VersiAktifKinerja {
  tipe: 'MURNI' | 'PERUBAHAN';
  seq: number;
  /** Versi ini punya baris, tapi SEMUANYA dinol-kan — jadi pagunya 0 dengan sengaja. */
  dinolkan: boolean;
}

/**
 * Versi SSK yang berlaku per sumber untuk satu tahun.
 *
 * Satu-satunya tempat aturan "versi mana yang dipakai" hidup. Sebelumnya ada
 * TIGA jawaban di modul yang sama: tab Realisasi memakai pilihan pengguna,
 * Cetak→Rekap dipaksa MURNI-0, sementara Laporan & KPI memakai `pickVersiAktif`.
 * Karena baris realisasi TIDAK berversi (satu set per tahun+sumber), ketiganya
 * mengukur realisasi yang sama persis terhadap pagu yang berbeda.
 */
export async function versiAktifKinerja(
  tahun: string,
  sumber?: SumberSSK,
): Promise<Map<string, VersiAktifKinerja>> {
  // A9: saringan `is_nullified` SENGAJA TIDAK ADA di WHERE. Ia dulu ada, dan
  // karena kueri ini yang menentukan daftar CALON, versi yang seluruh barisnya
  // dinol-kan lenyap dari `GROUP BY` sehingga versi sebelumnya terpilih —
  // menol-kan seisi Perubahan jadi tidak berpengaruh apa pun. Penjelasan penuh
  // di `pilihVersiAgregat`.
  const rows = sumber
    ? await sql`
        SELECT sumber, versi_tipe, versi_seq,
               COUNT(*) AS baris,
               SUM(CASE WHEN is_nullified = FALSE THEN 1 ELSE 0 END) AS baris_aktif
        FROM kinerja_ssk
        WHERE tahun = ${tahun} AND sumber = ${sumber}
        GROUP BY sumber, versi_tipe, versi_seq
      ` as Record<string, unknown>[]
    : await sql`
        SELECT sumber, versi_tipe, versi_seq,
               COUNT(*) AS baris,
               SUM(CASE WHEN is_nullified = FALSE THEN 1 ELSE 0 END) AS baris_aktif
        FROM kinerja_ssk
        WHERE tahun = ${tahun}
        GROUP BY sumber, versi_tipe, versi_seq
      ` as Record<string, unknown>[];

  const perSumber = new Map<string, Record<string, unknown>[]>();
  for (const r of rows) {
    const key = String(r.sumber);
    if (!perSumber.has(key)) perSumber.set(key, []);
    perSumber.get(key)!.push(r);
  }
  const out = new Map<string, VersiAktifKinerja>();
  for (const [key, list] of perSumber) {
    const { versi, dinolkan } = pilihVersiAgregat(list);
    out.set(key, { tipe: versi?.tipe ?? 'MURNI', seq: versi?.seq ?? 0, dinolkan });
  }
  return out;
}

/**
 * Himpunan `canonical_id` yang BERLAKU per sumber — versi aktif, bukan yang
 * dinol-kan.
 *
 * Turunan `versiAktifKinerja`, dan itu yang penting: aturan "versi mana yang
 * berlaku" tetap satu jawaban (L88). Dipakai KETIGA jalur agregat (getLaporanData,
 * getLaporanSemua, getKinerjaKpi) untuk mengeluarkan realisasi yatim dari
 * pembilang — lihat lib/kinerja/yatim.ts untuk sebabnya.
 *
 * Sengaja memulangkan himpunan, bukan potongan SQL. Aturan versinya hidup di JS;
 * menuliskannya ulang sebagai subkueri berarti jawaban kelima soal versi, dan
 * itu persis bagaimana L88 lahir.
 */
export async function canonicalAktifKinerja(
  tahun: string,
  sumber?: SumberSSK,
): Promise<Map<string, Set<string>>> {
  const peta = await versiAktifKinerja(tahun, sumber);
  if (peta.size === 0) return new Map<string, Set<string>>();

  const rows = sumber
    ? await sql`
        SELECT sumber, canonical_id, versi_tipe, versi_seq FROM kinerja_ssk
        WHERE tahun = ${tahun} AND sumber = ${sumber} AND is_nullified = FALSE
      ` as Record<string, unknown>[]
    : await sql`
        SELECT sumber, canonical_id, versi_tipe, versi_seq FROM kinerja_ssk
        WHERE tahun = ${tahun} AND is_nullified = FALSE
      ` as Record<string, unknown>[];

  // Pelipatannya di `himpunanCanonical` — PURE, jadi aturannya bisa diuji
  // perilakunya. Selama ia di sini, tes cuma bisa mencocokkan teks sumbernya.
  return himpunanCanonical(rows.map(r => ({
    sumber:       String(r.sumber),
    canonical_id: String(r.canonical_id ?? ''),
    versi_tipe:   String(r.versi_tipe ?? ''),
    versi_seq:    Number(r.versi_seq ?? 0),
  })), peta);
}

export async function saveSskBatch(
  tahun: string,
  sumber: SumberSSK,
  rows: (Omit<SskRow, 'id' | 'tahun' | 'sumber'> & { canonical_id?: string; is_nullified?: boolean })[],
  userId: number,
  versiTipe: 'MURNI' | 'PERUBAHAN' = 'MURNI',
  versiSeq: number = 0,
  expectedVersion?: number,
  force = false,
  setujuBulanTertutup = false,
  /** Meneruskan simpanan yang melampaui pagu Rencana Aksi (docs/konsep/renaksi/CONCEPT-renaksi-pagu-rko.md Tahap C). */
  alasanPaguRenaksi: string | null = null,
): Promise<PelanggaranPagu[]> {
  // PERF-C1: DELETE + bulk INSERT atomic (1 round-trip).
  // Refactor Versi (Checkpoint C): scope DELETE & INSERT per (versi_tipe, versi_seq) — versi
  // lain TIDAK ke-touch. Generate canonical_id baru kalau row tidak punya.

  // Cek versi locked dulu (defense)
  const lockEntity = 'kinerja_ssk';
  const lockKey = `${tahun}:${sumber}:${versiTipe}:${versiSeq}`;

  return await withTransaction(async ({ tx, conn }) => {
    await kunciSumberAktif(tx, sumber);
    // Kunci tahun Renaksi PERTAMA: pagar pagu Rencana Aksi menilai SEMUA tab RKO setahun + pagu
    // Renaksi, jadi simpanan tab lain & Simpan pagu Renaksi harus antre di belakangnya (pagu-renaksi-rko.ts).
    // Lalu kunci (tahun, sumber) — sama dengan "Buat Perubahan" — supaya pagar MURNI di bawah
    // tidak terselip oleh Simpan pertama PERUBAHAN-1 yang berbarengan (L84). Urutannya
    // kunciTahunRenaksi → kunciVersiSsk → blud_locks → baris; tidak ada jalur yang memegang
    // kunciVersiSsk lalu meminta kunci tahun Renaksi, jadi tidak ada lingkaran tunggu.
    await kunciTahunRenaksi(tx, Number(tahun));
    await kunciVersiSsk(tx, tahun, sumber);
    const paguSebelum = await potretPaguRenaksi(tx, Number(tahun));

    // V3-6: optimistic lock — assert expected version (FOR UPDATE) sebelum mutate, bump sesudah.
    if (expectedVersion !== undefined) {
      const vrows = await tx`
        SELECT version FROM blud_locks WHERE entity = ${lockEntity} AND key_id = ${lockKey} FOR UPDATE
      ` as { version?: unknown }[];
      const current = Number(vrows[0]?.version ?? 0);
      if (current !== expectedVersion) throw new KinerjaVersionConflictError(expectedVersion, current);
    }

    // A6: pagar "versi sudah dikunci" dibaca DI DALAM transaksi, di bawah kunci
    // baris yang akan dihapus. Dulu `sql` biasa sebelum transaksi dibuka, jadi
    // "Buat Perubahan" yang mengunci versi ini di sela itu terlewat — dan karena
    // Simpan itu DELETE-lalu-tulis-ulang, barisnya lahir kembali TANPA locked_at:
    // versi yang sudah punya turunan diam-diam terbuka lagi untuk disunting.
    //
    // FOR UPDATE-nya bukan hiasan: ia yang membuat "Buat Perubahan" (yang juga
    // mengunci baris-baris ini) dan Simpan tidak bisa berjalan bersamaan.
    // Urutannya seragam — blud_locks dulu, baris kinerja_ssk sesudahnya — jadi
    // tidak ada lingkaran tunggu.
    const [ada] = await tx`
      SELECT COUNT(*) AS n, MAX(locked_at) AS locked_at FROM kinerja_ssk
      WHERE tahun = ${tahun} AND sumber = ${sumber}
        AND versi_tipe = ${versiTipe} AND versi_seq = ${versiSeq}
      FOR UPDATE
    ` as { n: unknown; locked_at: unknown }[];
    if (ada?.locked_at) {
      throw new KinerjaVersiTerkunciError(versiTipe, versiSeq);
    }
    // MURNI yang kosong tidak punya baris untuk dikunci "Buat Perubahan", dan MURNI yang
    // dihapus lewat Reset lalu dipulihkan lahir lagi tanpa locked_at. Begitu sumber ini
    // punya Perubahan, MURNI-nya sudah final — pagarnya di sini, bukan di daftar versi (L82).
    if (versiTipe === 'MURNI') {
      const [perubahan] = await tx`
        SELECT COUNT(*) AS n FROM kinerja_ssk
        WHERE tahun = ${tahun} AND sumber = ${sumber} AND versi_tipe = 'PERUBAHAN'
      ` as { n: unknown }[];
      if (Number(perubahan?.n ?? 0) > 0) {
        throw new KinerjaVersiTerkunciError(versiTipe, versiSeq,
          `${sumber} sudah punya versi Perubahan — simpan di versi itu.`);
      }
    }
    pagarReplace(`SSK ${sumber} ${versiTipe}-${versiSeq}`, Number(ada?.n ?? 0), rows.length, force);

    const kelompokIds = [...new Set(rows.map(r => r.kelompok_belanja_id).filter((v): v is number => typeof v === 'number'))];
    if (kelompokIds.length > 0) {
      const adaKelompok = await tx`
        SELECT id FROM kinerja_kelompok_belanja WHERE id IN (${kelompokIds})
      ` as { id: unknown }[];
      const sah = new Set(adaKelompok.map(r => Number(r.id)));
      if (kelompokIds.some(id => !sah.has(id))) throw new KinerjaKelompokBelanjaTidakAdaError();
    }
    // Soft-FK kelompok rekening (L68): id wajib milik tahun + sumber yang sama.
    await pastikanKelompokRekeningSah(tx, tahun, sumber, rows.map(r => r.kelompok_rekening_id));

    // Pagu RKO DIKUNCI ke Jumlah: rincian RKA dinormalkan di server, pagu = jumlah.
    // Baris lama tanpa rincian (pagu saja) diperlakukan lumpsum supaya pagunya tidak hilang.
    const siap = rows.map(r => {
      const adaRincian = r.volume != null || r.harga_satuan != null || r.jumlah != null || r.jumlah_manual === true;
      const angka = normalAngkaRekening(adaRincian ? r : { ...r, jumlah: Math.max(0, Number(r.pagu) || 0), jumlah_manual: true });
      const pagu = angka.jumlah;
      return { ...r, ...angka, pagu, ...hitungTurunanRko(pagu, r.months) };
    });

    // Peringatan, bukan pagar: koreksi RKO itu sah, tapi capaian & deviasi bulan yang
    // realisasinya sudah ditutup ikut bergeser — orangnya harus tahu sebelum menulis.
    if (!setujuBulanTertutup) {
      const tertutup = await bulanTertutupSet(tx, tahun, sumber, { tipe: versiTipe, seq: versiSeq });
      if (tertutup.size > 0) {
        const lamaRko = await tx`
          SELECT canonical_id, uraian, uraian_ssk, pagu, months, is_nullified
          FROM kinerja_ssk
          WHERE tahun = ${tahun} AND sumber = ${sumber}
            AND versi_tipe = ${versiTipe} AND versi_seq = ${versiSeq}
          ORDER BY urut, id
        ` as Record<string, unknown>[];
        const ubah = perubahanTargetTertutup(
          lamaRko.map(r => ({ ...r, months: parseJson<SskMonths>(r.months, emptyMonths()) })),
          siap, tertutup);
        if (ubah.length > 0) throw new KinerjaTargetTertutupError(ubah, [...tertutup]);
      }
    }

    // `parent_versi_id` milik SERVER: ditanam "Buat Perubahan" (id baris versi asal) dan
    // tidak pernah dikirim layar. Hapus-tulis-ulang di bawah dulu menulisnya NULL, jadi
    // Simpan pertama di versi Perubahan memutus tautannya. Dibawa lewat canonical_id; aman
    // karena induknya baris versi asal yang sudah terkunci — tak pernah ditulis ulang.
    const indukRows = await tx`
      SELECT canonical_id, parent_versi_id FROM kinerja_ssk
      WHERE tahun = ${tahun} AND sumber = ${sumber}
        AND versi_tipe = ${versiTipe} AND versi_seq = ${versiSeq}
        AND parent_versi_id IS NOT NULL
    ` as { canonical_id: unknown; parent_versi_id: unknown }[];
    const indukPer = new Map(indukRows.map(r => [String(r.canonical_id), Number(r.parent_versi_id)]));

    await tx`
      DELETE FROM kinerja_ssk
      WHERE tahun = ${tahun} AND sumber = ${sumber}
        AND versi_tipe = ${versiTipe} AND versi_seq = ${versiSeq}
    `;
    if (siap.length > 0) {
      // #8: canonical_id anti-tabrakan — timestamp base36 + suffix acak kripto
      // (generator lama Date.now()%100000 bersiklus ~100 detik → dua sesi simpan
      // bisa kembar → realisasi ter-link ke SSK salah). Max 17 char (VARCHAR(20)).
      const values = siap.map((r, i) => {
        const canonical = r.canonical_id && r.canonical_id.length > 0
          ? r.canonical_id
          : `K-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 6)}`;
        return [
          tahun, sumber,
          versiTipe, versiSeq, canonical, indukPer.get(canonical) ?? null, /* is_nullified */ r.is_nullified ? 1 : 0,
          r.uraian_ssk, r.uraian,
          r.program ?? '', r.kegiatan ?? '', r.subkegiatan ?? '', r.kelompok_belanja_id ?? null,
          r.kelompok_rekening_id ?? null, r.volume ?? null, r.satuan ?? null, r.harga_satuan ?? null,
          r.jumlah, r.jumlah_manual ? 1 : 0,
          r.pagu, JSON.stringify(r.months), JSON.stringify(r.months_pct),
          r.total, r.total_pct, i + 1, userId,
        ];
      });
      await bulkInsert(
        'kinerja_ssk',
        ['tahun','sumber',
         'versi_tipe','versi_seq','canonical_id','parent_versi_id','is_nullified',
         'uraian_ssk','uraian','program','kegiatan','subkegiatan','kelompok_belanja_id',
         'kelompok_rekening_id','volume','satuan','harga_satuan','jumlah','jumlah_manual',
         'pagu','months','months_pct','total','total_pct','urut','updated_by'],
        values,
        conn,
      );
    }
    if (expectedVersion !== undefined) {
      await tx`
        INSERT INTO blud_locks (entity, key_id, version, updated_by)
        VALUES (${lockEntity}, ${lockKey}, 1, ${userId})
        ON DUPLICATE KEY UPDATE version = version + 1, updated_by = ${userId}
      `;
    }
    // Tidak ada jalan keluar dini di fungsi ini (`if (rows.length > 0)` membungkus
    // insert, bukan me-return), jadi titik ini memang akhir transaksinya.
    await catatRiwayatSimpan(tx, {
      jenis: 'SSK', tahun, sumber, versiTipe, versiSeq,
      baris: siap, totalNilai: hitungTotalNilai('SSK', siap),
      versiKe: expectedVersion === undefined ? null : expectedVersion + 1,
      userId,
    });
    return await pagarPaguRenaksi(tx, Number(tahun), paguSebelum, alasanPaguRenaksi,
      versiTipe === 'PERUBAHAN' ? 'rko-perubahan' : 'rko-murni');
  });
}

// ─── Realisasi Nomen ──────────────────────────────────────────────────────────

export interface NomenRow {
  id: number;
  tahun: string;
  sumber: SumberSSK;
  urut: number;
  keterangan: string;
}

export async function getNomenRows(tahun: string, sumber: SumberSSK): Promise<NomenRow[]> {
  return await sql`
    SELECT id, tahun, sumber, urut, keterangan
    FROM kinerja_realisasi_nomen
    WHERE tahun = ${tahun} AND sumber = ${sumber}
    ORDER BY urut
  ` as NomenRow[];
}

export async function saveNomenBatch(
  tahun: string,
  sumber: SumberSSK,
  rows: Pick<NomenRow, 'keterangan'>[],
  userId: number,
  force = false,
) {
  await withTransaction(async ({ tx, conn }) => {
    await kunciSumberAktif(tx, sumber);
    const [ada] = await tx`
      SELECT COUNT(*) AS n FROM kinerja_realisasi_nomen WHERE tahun = ${tahun} AND sumber = ${sumber}
    ` as { n: unknown }[];
    pagarReplace(`Nomenklatur ${sumber} ${tahun}`, Number(ada?.n ?? 0), rows.length, force);

    await tx`DELETE FROM kinerja_realisasi_nomen WHERE tahun = ${tahun} AND sumber = ${sumber}`;
    if (rows.length === 0) return;
    const values = rows.map((r, i) => [tahun, sumber, i + 1, r.keterangan, userId]);
    await bulkInsert(
      'kinerja_realisasi_nomen',
      ['tahun','sumber','urut','keterangan','updated_by'],
      values,
      conn,
    );
  });
}

// ─── Realisasi ────────────────────────────────────────────────────────────────

export interface RealRow {
  id: number;
  tahun: string;
  sumber: SumberSSK;
  bulan: number;
  keterangan: string;
  program: string;
  kegiatan: string;
  subkegiatan: string;
  uraian_ssk: string;
  pagu_awal: number;
  target_fisik: number;
  /** Target bulan ini dalam RUPIAH (dari `kinerja_ssk.months`) — sumber persennya. */
  target_rp: number;
  /** canonical_id tidak ada di SSK versi acuan. */
  yatim: boolean;
  real_fisik: number;
  pct_fisik: number;
  akum_target_fisik: number;
  akum_target_rp: number;
  akum_real_fisik: number;
  akum_pct_fisik: number;
  real_keuangan: number;
  pct_keuangan: number;
  akum_keuangan: number;
  akum_pct_keuangan: number;
  deviasi_fisik: number;
  deviasi_keuangan: number;
}

/**
 * Checkpoint D: kolom turunan di-DROP, sekarang semua derived (pagu_awal, target_fisik,
 * pct_*, akum_*, deviasi_*) dihitung dari real_fisik + real_keuangan + SSK lookup
 * via recalcAllRealisasiServer. Default versi MURNI seq=0 untuk backwards-compat.
 */
/**
 * Jalur tanpa parameter versi. Dulu memaksa `'MURNI', 0` — itu yang membuat
 * Cetak→Rekap mengukur realisasi terhadap pagu MURNI sementara Laporan & KPI
 * memakai versi aktif. Kini keduanya bertanya ke `versiAktifKinerja`, jadi tidak
 * ada lagi pemanggil yang diam-diam mendapat versi berbeda.
 */
export async function getRealisasiRows(
  tahun: string,
  sumber: SumberSSK,
): Promise<{
  rows: RealRow[];
  versi: VersiAktifKinerja;
  itemSsk: ItemSskAktif[];
}> {
  const peta = await versiAktifKinerja(tahun, sumber);
  const versi = peta.get(sumber) ?? { tipe: 'MURNI' as const, seq: 0, dinolkan: false };
  const { rows: hydrated, itemSsk } = await getRealisasiHydrated(tahun, sumber, versi.tipe, versi.seq);
  const rows = hydrated.map((r, i) => ({
    id:                i + 1, // identitas runtime — DB id tidak di-expose ke client lewat path lama
    tahun,
    sumber,
    bulan:             r.bulan,
    ssk_canonical_id:  r.ssk_canonical_id,
    ssk_versi_tipe:    r.ssk_versi_tipe,
    ssk_versi_seq:     r.ssk_versi_seq,
    keterangan:        r.keterangan,
    program:           r.program ?? '',
    kegiatan:          r.kegiatan ?? '',
    subkegiatan:       r.subkegiatan ?? '',
    uraian_ssk:        r.uraian_ssk ?? '',
    pagu_awal:         r.pagu_awal,
    target_fisik:      r.target_fisik,
    target_rp:         r.target_rp,
    yatim:             r.yatim,
    real_fisik:        r.real_fisik,
    pct_fisik:         r.pct_fisik,
    akum_target_fisik: r.akum_target_fisik,
    akum_target_rp:    r.akum_target_rp,
    akum_real_fisik:   r.akum_real_fisik,
    akum_pct_fisik:    r.akum_pct_fisik,
    real_keuangan:     r.real_keuangan,
    pct_keuangan:      r.pct_keuangan,
    akum_keuangan:     r.akum_keuangan,
    akum_pct_keuangan: r.akum_pct_keuangan,
    deviasi_fisik:     r.deviasi_fisik,
    deviasi_keuangan:  r.deviasi_keuangan,
  }));
  // A8: `itemSsk` ikut supaya Rekap punya penyebut yang tidak bergantung pada
  // ada-tidaknya baris realisasi. Dipulangkan di jawaban yang SAMA dengan
  // `versi` — jadi "versi mana" dan "isinya apa" mustahil berselisih (L88).
  return { rows, versi, itemSsk };
}

/**
 * Refactor Versi — Checkpoint A Task #12.
 * Get Realisasi rows + hydrate kolom turunan dari SSK versi aktif.
 *
 * Hanya butuh field input persisten + identitas dari `kinerja_realisasi`,
 * pagu & target_fisik diambil dari `kinerja_ssk` versi (tipe, seq) lalu
 * akum/deviasi dihitung via lib/data/kinerja-calc.ts (formula 1:1 dgn UI lama).
 *
 * Default versi: MURNI seq=0 (kompatibel dgn data pre-refactor).
 */
export async function itemSskVersi(
  tahun: string,
  sumber: SumberSSK,
  versiTipe: 'MURNI' | 'PERUBAHAN',
  versiSeq: number,
): Promise<{ items: ItemSskAktif[]; dinolkan: boolean }> {
  // Saringan `is_nullified` di JS, bukan di WHERE — dan itu bukan selera:
  // dengan begitu SATU kueri menjawab dua pertanyaan sekaligus ("item apa saja"
  // dan "apakah versi ini habis dinol-kan"). Sebelumnya jawaban kedua butuh
  // kueri COUNT sendiri di route, yang dibayar SETIAP muat tab Realisasi.
  const rows = await sql`
    SELECT canonical_id, pagu, months, is_nullified, kelompok_belanja_id, kelompok_rekening_id,
           COALESCE(program,'') AS program,
           COALESCE(kegiatan,'') AS kegiatan,
           COALESCE(subkegiatan,'') AS subkegiatan,
           COALESCE(uraian_ssk,'') AS uraian_ssk,
           COALESCE(uraian,'') AS uraian
    FROM kinerja_ssk
    WHERE tahun = ${tahun} AND sumber = ${sumber}
      AND versi_tipe = ${versiTipe} AND versi_seq = ${versiSeq}
    ORDER BY urut, id
  ` as Record<string, unknown>[];
  const aktif = rows.filter(r => Number(r.is_nullified ?? 0) === 0);
  const items = aktif.map(r => ({
    canonical_id: String(r.canonical_id ?? ''),
    program:      String(r.program ?? ''),
    kegiatan:     String(r.kegiatan ?? ''),
    subkegiatan:  String(r.subkegiatan ?? ''),
    kelompok_belanja_id: r.kelompok_belanja_id == null ? null : Number(r.kelompok_belanja_id),
    kelompok_rekening_id: r.kelompok_rekening_id == null ? null : Number(r.kelompok_rekening_id),
    uraian_ssk:   String(r.uraian_ssk ?? ''),
    uraian:       String(r.uraian ?? ''),
    pagu:         Number(r.pagu ?? 0),
    months:       parseJson<SskMonths>(r.months, emptyMonths()),
  }));
  // Aturannya tetap `pilihVersiAgregat` — satu daftar berisi satu baris —
  // supaya "dinol-kan" tidak punya dua definisi (L88).
  const { dinolkan } = pilihVersiAgregat([{
    versi_tipe: versiTipe, versi_seq: versiSeq,
    baris: rows.length, baris_aktif: aktif.length,
  }]);
  return { items, dinolkan };
}

export async function getRealisasiHydrated(
  tahun: string,
  sumber: SumberSSK,
  versiTipe: 'MURNI' | 'PERUBAHAN' = 'MURNI',
  versiSeq: number = 0,
  /** Versi final yang punya foto: baris dari foto itu, bukan realisasi berjalan. */
  dariFoto = false,
): Promise<{ rows: import('./kinerja-calc').RealRowHydrated[]; itemSsk: ItemSskAktif[];
  /** Versi yang DIMINTA punya baris tapi semuanya dinol-kan (A9). */
  dinolkan: boolean }> {
  const { recalcAllRealisasiServer } = await import('./kinerja-calc');
  const [realRaw, ssk] = await Promise.all([
    dariFoto
      ? sql`
        SELECT bulan, keterangan, COALESCE(uraian_ssk,'') AS uraian_ssk,
               COALESCE(program,'') AS program, COALESCE(kegiatan,'') AS kegiatan,
               COALESCE(subkegiatan,'') AS subkegiatan, ssk_canonical_id, ssk_versi_tipe, ssk_versi_seq,
               real_fisik, real_keuangan
        FROM kinerja_realisasi_foto_baris
        WHERE tahun = ${tahun} AND sumber = ${sumber} AND versi_tipe = ${versiTipe} AND versi_seq = ${versiSeq}
        ORDER BY bulan, id
      ` as unknown as Promise<Record<string, unknown>[]>
      : sql`
      SELECT bulan,
             COALESCE(keterangan,'') AS keterangan,
             COALESCE(uraian_ssk,'') AS uraian_ssk,
             COALESCE(program,'') AS program,
             COALESCE(kegiatan,'') AS kegiatan,
             COALESCE(subkegiatan,'') AS subkegiatan,
             COALESCE(ssk_canonical_id,'') AS ssk_canonical_id,
             COALESCE(ssk_versi_tipe,'MURNI') AS ssk_versi_tipe,
             COALESCE(ssk_versi_seq,0) AS ssk_versi_seq,
             real_fisik, real_keuangan
      FROM kinerja_realisasi
      WHERE tahun = ${tahun} AND sumber = ${sumber}
      ORDER BY bulan, id
    ` as unknown as Promise<Record<string, unknown>[]>,
    // A8: SATU kueri SSK untuk dua kebutuhan — peta hidrasi baris realisasi DAN
    // penyebut Rekap. Dua SELECT pada tabel yang sama cepat atau lambat berbeda
    // saringan, dan yang berbeda di antara keduanya pasti `is_nullified`.
    itemSskVersi(tahun, sumber, versiTipe, versiSeq),
  ]);
  const { items: itemSsk, dinolkan } = ssk;

  const sskByCanonical = new Map<string, { pagu: number; months: SskMonths | null }>();
  for (const it of itemSsk) {
    if (!it.canonical_id) continue;
    sskByCanonical.set(it.canonical_id, { pagu: it.pagu, months: it.months });
  }

  // Map raw → RealRowRaw shape expected by recalc
  const realRows = realRaw.map(r => ({
    bulan:                 Number(r.bulan ?? 1),
    keterangan:            String(r.keterangan ?? ''),
    uraian_ssk:            String(r.uraian_ssk ?? ''),
    program:               String(r.program ?? ''),
    kegiatan:              String(r.kegiatan ?? ''),
    subkegiatan:           String(r.subkegiatan ?? ''),
    ssk_canonical_id:      String(r.ssk_canonical_id ?? ''),
    ssk_versi_tipe:        (r.ssk_versi_tipe === 'PERUBAHAN' ? 'PERUBAHAN' : 'MURNI') as 'MURNI'|'PERUBAHAN',
    ssk_versi_seq:         Number(r.ssk_versi_seq ?? 0),
    real_fisik:            Number(r.real_fisik ?? 0),
    real_keuangan:         Number(r.real_keuangan ?? 0),
  }));

  return { rows: recalcAllRealisasiServer(realRows, { sskByCanonical }), itemSsk, dinolkan };
}

/** Apa yang sebenarnya berubah oleh satu Simpan — untuk audit & toast. */
export interface HasilSimpanRealisasi {
  /** Isinya identik dengan yang tersimpan: tidak ada yang ditulis sama sekali. */
  tidakBerubah: boolean;
  perBulan: RingkasBulan[];
}

export async function saveRealisasiBatch(
  tahun: string,
  sumber: SumberSSK,
  rows: (Omit<RealRow, 'id' | 'tahun' | 'sumber'> & {
    ssk_canonical_id?: string;
    ssk_versi_tipe?: 'MURNI' | 'PERUBAHAN';
    ssk_versi_seq?: number;
  })[],
  userId: number,
  expectedVersion?: number,
  force = false,
): Promise<HasilSimpanRealisasi> {
  // PERF-C1: DELETE + bulk INSERT atomic.
  // Refactor Versi (Checkpoint C fix): WAJIB include ssk_canonical_id, ssk_versi_tipe, ssk_versi_seq
  // di INSERT — kalau tidak, save akan wipe linkage ke SSK → semua kolom turunan jadi 0.
  const lockEntity = REALISASI_LOCK_ENTITY;
  const lockKey = realisasiLockKey(tahun, sumber);
  let hasil: HasilSimpanRealisasi = { tidakBerubah: true, perBulan: [] };
  await withTransaction(async ({ tx, conn }) => {
    await kunciSumberAktif(tx, sumber);
    // Gembok SELALU diambil, bukan hanya saat `expected_version` dikirim: Tutup Bulan
    // memakai gembok yang sama, dan pagar bulan tertutup di bawah hanya berarti kalau
    // tidak ada yang bisa menutup bulan di sela pembacaannya. INSERT IGNORE dulu (L69-a).
    await acquireBludLock(tx, lockEntity, lockKey);
    // V3-6: optimistic lock (reuse blud_locks, pola L51).
    if (expectedVersion !== undefined) {
      const vrows = await tx`
        SELECT version FROM blud_locks WHERE entity = ${lockEntity} AND key_id = ${lockKey} FOR UPDATE
      ` as { version?: unknown }[];
      const current = Number(vrows[0]?.version ?? 0);
      if (current !== expectedVersion) throw new KinerjaVersionConflictError(expectedVersion, current);
    }
    // Urutan `bulan, id` = urutan yang dipulangkan GET ke layar: baris kembar
    // dipasangkan menurut kemunculannya (banding-realisasi.ts).
    const lama = await tx`
      SELECT bulan, ssk_canonical_id, ssk_versi_tipe, ssk_versi_seq, keterangan,
             program, kegiatan, subkegiatan, uraian_ssk, real_fisik, real_keuangan,
             updated_by, DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
      FROM kinerja_realisasi
      WHERE tahun = ${tahun} AND sumber = ${sumber}
      ORDER BY bulan, id
    ` as (BarisBanding & { updated_by: number | null; updated_at: string })[];
    pagarReplace(`Realisasi ${sumber} ${tahun}`, lama.length, rows.length, force);

    // Realisasi berjalan diukur ke versi TERBARU — tutupan versi itu yang menjaganya. Versi
    // yang sudah final punya fotonya sendiri, jadi Simpan ini tidak menggeser laporannya.
    const tertutup = await bulanTertutupSet(tx, tahun, sumber, await versiTerbaruSsk(tx, tahun, sumber));
    const langgar = pelanggaranBulanTertutup(lama, rows, tertutup);
    if (langgar.length > 0) throw new KinerjaBulanTertutupError(langgar);

    const banding = bandingRealisasi(lama, rows);
    // Isinya identik: tidak ada yang perlu ditulis. Angka gembok tidak naik dan tidak
    // ada foto riwayat — 50 slot riwayat tidak boleh habis oleh klik Simpan iseng.
    if (!banding.adaPerubahan) return;
    hasil = { tidakBerubah: false, perBulan: banding.perBulan };

    await tx`DELETE FROM kinerja_realisasi WHERE tahun = ${tahun} AND sumber = ${sumber}`;
    // Dinaikkan pada SETIAP tulisan, termasuk pemanggil tanpa `expected_version`:
    // tab lain yang masih memegang angka lama harus tahu isinya sudah bergeser.
    await tx`
      INSERT INTO blud_locks (entity, key_id, version, updated_by)
      VALUES (${lockEntity}, ${lockKey}, 1, ${userId})
      ON DUPLICATE KEY UPDATE version = version + 1, updated_by = ${userId}
    `;
    // SEBELUM `return` di bawah, bukan di akhir fungsi. Simpanan kosong yang
    // dipaksa `force` justru yang paling perlu bisa ditarik balik — menaruhnya
    // sesudah `return` melewatkan tepat kasus itu (L69).
    await catatRiwayatSimpan(tx, {
      jenis: 'REALISASI', tahun, sumber, versiTipe: null, versiSeq: null,
      baris: rows, totalNilai: hitungTotalNilai('REALISASI', rows),
      versiKe: expectedVersion === undefined ? null : expectedVersion + 1,
      userId,
    });
    if (rows.length === 0) return;
    // Baris yang isinya tidak berubah membawa jejak LAMANYA. Dulu tiap Simpan
    // menstempel ke-12 bulan dengan orang & jam simpanan terakhir, jadi "siapa yang
    // terakhir mengubah Januari" tidak bisa dijawab dari tabel ini sama sekali.
    // Jam MySQL, bukan `waktuSekarangWIB()`: kolom ini selama ini diisi DEFAULT NOW() dan
    // baris yang tidak berubah membawa nilai lamanya apa adanya — dua jam berbeda di satu
    // kolom bergeser 7 jam bila zona MySQL server bukan WIB.
    const [{ s: sekarang }] = await tx`SELECT DATE_FORMAT(NOW(), '%Y-%m-%d %H:%i:%s') AS s` as { s: string }[];
    // Checkpoint D: kolom turunan sudah di-DROP. INSERT cuma input persisten + identitas.
    const values = rows.map((r, i) => {
      const iLama = banding.pasanganSama.get(i);
      const jejak = iLama === undefined ? null : lama[iLama];
      return [
        tahun, sumber, r.bulan,
        r.ssk_canonical_id ?? '',
        r.ssk_versi_tipe ?? 'MURNI',
        r.ssk_versi_seq ?? 0,
        r.keterangan,
        r.program ?? '', r.kegiatan ?? '', r.subkegiatan ?? '', r.uraian_ssk ?? '',
        r.real_fisik ?? 0, r.real_keuangan,
        jejak ? jejak.updated_by : userId,
        jejak ? jejak.updated_at : sekarang,
      ];
    });
    await bulkInsert(
      'kinerja_realisasi',
      ['tahun','sumber','bulan',
       'ssk_canonical_id','ssk_versi_tipe','ssk_versi_seq',
       'keterangan','program','kegiatan','subkegiatan','uraian_ssk',
       'real_fisik','real_keuangan','updated_by','updated_at'],
      values,
      conn,
    );
  });
  return hasil;
}

// ─── Pendapatan CRR ───────────────────────────────────────────────────────────

export interface CrrRow {
  id: number;
  tahun: string;
  bulan_ke: number;
  bulan: string;
  pendapatan: number;
  belanja_blud: number;
  belanja_daerah: number;
  pendapatan_sd: number;
  belanja_blud_sd: number;
  belanja_daerah_sd: number;
  crr_parsial_pct: number;
  crr_total_pct: number;
}

export const BULAN_LABELS = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];

export async function getCrrRows(tahun: string): Promise<CrrRow[]> {
  const raw = await sql`
    SELECT id, tahun, bulan_ke, bulan, pendapatan, belanja_blud, belanja_daerah,
           pendapatan_sd, belanja_blud_sd, belanja_daerah_sd,
           crr_parsial_pct, crr_total_pct
    FROM kinerja_pendapatan_crr
    WHERE tahun = ${tahun}
    ORDER BY bulan_ke
  ` as Record<string, unknown>[];

  return raw.map(r => ({
    id:                Number(r.id ?? 0),
    tahun:             String(r.tahun ?? tahun),
    bulan_ke:          Number(r.bulan_ke ?? 0),
    bulan:             String(r.bulan ?? ''),
    pendapatan:        Number(r.pendapatan ?? 0),
    belanja_blud:      Number(r.belanja_blud ?? 0),
    belanja_daerah:    Number(r.belanja_daerah ?? 0),
    pendapatan_sd:     Number(r.pendapatan_sd ?? 0),
    belanja_blud_sd:   Number(r.belanja_blud_sd ?? 0),
    belanja_daerah_sd: Number(r.belanja_daerah_sd ?? 0),
    crr_parsial_pct:   Number(r.crr_parsial_pct ?? 0),
    crr_total_pct:     Number(r.crr_total_pct ?? 0),
  }));
}

export async function saveCrrBatch(
  tahun: string,
  rows: Omit<CrrRow, 'id' | 'tahun'>[],
  userId: number,
  force = false,
) {
  // C-BUG-1 (audit Tahap 12): refactor dari loop INSERT non-atomic ke
  // withTransaction + DELETE + bulkInsert (konsisten dengan saveSskBatch,
  // saveRekeningBatch, saveNomenBatch, saveRealisasiBatch, savePendapatanBatch).
  // Jika crash di tengah loop sebelumnya, sebagian bulan ter-update, sebagian
  // pakai data lama → inkonsisten total YTD. Sekarang all-or-nothing.
  await withTransaction(async ({ tx, conn }) => {
    const [ada] = await tx`
      SELECT COUNT(*) AS n FROM kinerja_pendapatan_crr WHERE tahun = ${tahun}
    ` as { n: unknown }[];
    pagarReplace(`CRR ${tahun}`, Number(ada?.n ?? 0), rows.length, force);

    await tx`DELETE FROM kinerja_pendapatan_crr WHERE tahun = ${tahun}`;
    if (rows.length === 0) return;
    const values = rows.map(r => [
      tahun, r.bulan_ke, r.bulan, r.pendapatan, r.belanja_blud, r.belanja_daerah,
      r.pendapatan_sd, r.belanja_blud_sd, r.belanja_daerah_sd,
      r.crr_parsial_pct, r.crr_total_pct, userId,
    ]);
    await bulkInsert(
      'kinerja_pendapatan_crr',
      ['tahun', 'bulan_ke', 'bulan', 'pendapatan', 'belanja_blud', 'belanja_daerah',
       'pendapatan_sd', 'belanja_blud_sd', 'belanja_daerah_sd',
       'crr_parsial_pct', 'crr_total_pct', 'updated_by'],
      values,
      conn,
    );
  });
}

// ─── Pendapatan Realisasi ──────────────────────────────────────────────────────

export interface PendRow {
  id: number;
  tahun: string;
  urut: number;
  keterangan: string;
  /** Target murni. */
  target: number;
  /** NULL = belum ada Target Perubahan (lib/kinerja/pendapatan-perubahan.ts). */
  target_perubahan: number | null;
  realisasi: number;
  capaian_pct: number;
}

export async function getPendapatanRows(tahun: string): Promise<PendRow[]> {
  const raw = await sql`
    SELECT id, tahun, urut, keterangan, target, target_perubahan, realisasi, capaian_pct
    FROM kinerja_pendapatan_real
    WHERE tahun = ${tahun}
    ORDER BY urut
  ` as Record<string, unknown>[];

  return raw.map(r => ({
    id:          Number(r.id ?? 0),
    tahun:       String(r.tahun ?? tahun),
    urut:        Number(r.urut ?? 0),
    keterangan:  String(r.keterangan ?? ''),
    target:      Number(r.target ?? 0),
    target_perubahan: r.target_perubahan === null || r.target_perubahan === undefined ? null : Number(r.target_perubahan),
    realisasi:   Number(r.realisasi ?? 0),
    capaian_pct: Number(r.capaian_pct ?? 0),
  }));
}

/** Target Murni diubah padahal Target Perubahan sudah tersimpan — 409 di route. */
export class KinerjaTargetMurniFinalError extends Error {
  constructor(pesan: string) { super(pesan); this.name = 'KinerjaTargetMurniFinalError'; }
}

/** Memulangkan ekor audit (Target Perubahan dibuat/diubah/dibatalkan) — kosong bila tidak ada. */
export async function savePendapatanBatch(
  tahun: string,
  rows: (Omit<PendRow, 'id' | 'tahun' | 'target_perubahan'> & { target_perubahan?: number | null })[],
  userId: number,
  force = false,
): Promise<string> {
  let jejak = '';
  await withTransaction(async ({ tx, conn }) => {
    const lama = (await tx`
      SELECT keterangan, target, target_perubahan, realisasi, capaian_pct
      FROM kinerja_pendapatan_real WHERE tahun = ${tahun} ORDER BY urut
    ` as Record<string, unknown>[]).map(r => ({
      keterangan: String(r.keterangan ?? ''), target: Number(r.target ?? 0),
      target_perubahan: r.target_perubahan === null ? null : Number(r.target_perubahan),
      realisasi: Number(r.realisasi ?? 0), capaian_pct: Number(r.capaian_pct ?? 0),
    }));
    pagarReplace(`Pendapatan ${tahun}`, lama.length, rows.length, force);
    // L87: kolom yang tidak dikirim (tab yang dibuka sebelum pembaruan ini) = jangan sentuh;
    // menulisnya NULL diam-diam membuang Target Perubahan yang sudah ada.
    const baru = rows.map((r, i) => ({
      ...r, target_perubahan: r.target_perubahan === undefined ? (lama[i]?.target_perubahan ?? null) : r.target_perubahan,
    }));
    const alasan = alasanTolakUbahMurni(lama, baru);
    if (alasan) throw new KinerjaTargetMurniFinalError(alasan);
    jejak = jejakTargetPerubahan(lama, baru);

    await tx`DELETE FROM kinerja_pendapatan_real WHERE tahun = ${tahun}`;
    if (rows.length === 0) return;
    // Capaian dihitung di sini dari target BERLAKU — satu rumus, tidak dipercayakan ke layar.
    const values = baru.map((r, i) => [tahun, i + 1, r.keterangan, r.target, r.target_perubahan, r.realisasi, capaianPendapatan(r), userId]);
    await bulkInsert(
      'kinerja_pendapatan_real',
      ['tahun','urut','keterangan','target','target_perubahan','realisasi','capaian_pct','updated_by'],
      values,
      conn,
    );
  });
  return jejak;
}

// ─── Laporan Konsolidasi ──────────────────────────────────────────────────────

export interface LaporanTrend {
  bulan: number;
  real_keuangan: number;
  pct_keuangan: number;
  akum_keuangan: number;
  akum_pct_keuangan: number;
  real_fisik: number;
  akum_pct_fisik: number;
}

export interface LaporanSumber {
  sumber: SumberSSK;
  total_pagu: number;
  total_target_fisik: number;
  total_real_keuangan: number;
  total_real_fisik: number;
  pct_serapan: number;
  pct_fisik: number;
  bulan_terakhir: number;
  trend: LaporanTrend[];
  /** Target RKO Jan–Des (rupiah) dari versi acuan yang SAMA dengan `total_pagu`; baris dinol-kan tidak ikut. */
  target_bulan: number[];
  /**
   * Realisasi yang jangkarnya sudah lenyap dari versi SSK acuan. TIDAK ikut
   * dijumlah ke `total_real_*` — lihat lib/kinerja/yatim.ts. Dilaporkan supaya
   * total yang lebih kecil dari kas yang keluar bisa dijelaskan.
   */
  yatim: LaporanYatim;
  /** Versi SSK yang jadi acuan angka di baris ini. Null = sumber ini tanpa SSK. */
  versi_aktif: { tipe: 'MURNI' | 'PERUBAHAN'; seq: number } | null;
  /**
   * A9: versi acuannya punya baris tapi SEMUANYA dinol-kan, jadi pagu 0 itu
   * disengaja. Wajib dibedakan dari "belum diisi" di layar — angka nol yang
   * tidak lumrah dan tidak menjelaskan diri akan dilaporkan sebagai bug, lalu
   * orang belajar bahwa angka di layar tidak bisa dipercaya.
   */
  versi_dinolkan: boolean;
}

// #1: agregat pagu/target WAJIB discope ke SATU versi aktif per sumber —
// ssk/perubahan meng-copy seluruh baris (versi_tipe/seq lain) ke tabel yang
// sama; tanpa filter, SUM(pagu) terhitung ganda tiap versi PERUBAHAN dibuat.
// Versi aktif = PERUBAHAN seq tertinggi bila ada, selain itu MURNI seq
// tertinggi. Baris is_nullified dikecualikan (konsisten getRealisasiHydrated).

type VersiAcuan = { tipe: 'MURNI' | 'PERUBAHAN'; seq: number } | null;

/**
 * Target RKO per bulan dari versi ACUAN tiap sumber — versi yang sama dengan pagunya.
 * Grafik Beranda dulu membaca RKO sendiri tanpa versi (= MURNI-0), jadi sumber yang hanya
 * punya PERUBAHAN (OBAT yang tak dianggarkan di murni) tampil "belum ada data" (L88).
 */
async function targetBulanan(tahun: string, acuan: ReadonlyMap<string, VersiAcuan>, sumber?: SumberSSK): Promise<Map<string, number[]>> {
  const rows = (sumber
    ? await sql`SELECT sumber, versi_tipe, versi_seq, months FROM kinerja_ssk WHERE tahun = ${tahun} AND sumber = ${sumber} AND is_nullified = FALSE`
    : await sql`SELECT sumber, versi_tipe, versi_seq, months FROM kinerja_ssk WHERE tahun = ${tahun} AND is_nullified = FALSE`
  ) as Record<string, unknown>[];
  const hasil = new Map<string, number[]>();
  for (const r of rows) {
    const v = acuan.get(String(r.sumber));
    if (!v || r.versi_tipe !== v.tipe || Number(r.versi_seq ?? 0) !== v.seq) continue;
    const m = parseJson<SskMonths>(r.months, emptyMonths());
    const arr = hasil.get(String(r.sumber)) ?? new Array<number>(12).fill(0);
    MONTHS_KEYS.forEach((k, i) => { arr[i] += Number(m[k] ?? 0); });
    hasil.set(String(r.sumber), arr);
  }
  for (const arr of hasil.values()) arr.forEach((x, i) => { arr[i] = Math.round(x * 100) / 100; });
  return hasil;
}

export async function getLaporanData(tahun: string, sumber: SumberSSK): Promise<LaporanSumber> {
  // Pagu & target dari SSK — agregat per versi, lalu pilih versi aktif (#1)
  // A9: calonnya TANPA saringan, angkanya yang disaring — lihat `pilihVersiAgregat`.
  const sskVersiAgg = await sql`
    SELECT
      versi_tipe, versi_seq,
      COUNT(*) AS baris,
      SUM(CASE WHEN is_nullified = FALSE THEN 1 ELSE 0 END) AS baris_aktif,
      COALESCE(SUM(CASE WHEN is_nullified = FALSE THEN pagu  ELSE 0 END), 0) AS total_pagu,
      COALESCE(SUM(CASE WHEN is_nullified = FALSE THEN total ELSE 0 END), 0) AS total_target_fisik
    FROM kinerja_ssk
    WHERE tahun = ${tahun} AND sumber = ${sumber}
    GROUP BY versi_tipe, versi_seq
  ` as Record<string, unknown>[];
  const { agregat: sskAgg, versi: versiAcuan, dinolkan: versiDinolkan } = pilihVersiAgregat(sskVersiAgg);

  // A2: SATU kueri sampai tingkat `ssk_canonical_id`, supaya realisasi yatim
  // bisa dikeluarkan dari pembilang sebelum apa pun dijumlah. Dulu dua kueri
  // ber-SUM datar (total + tren) yang tidak punya cara mengenali yatim.
  //
  // Skalanya: 12 bulan x jumlah item. Pada data 2026 itu 180 baris; kalau item
  // SSK per sumber nanti tumbuh ke ratusan, saringannya perlu pindah ke SQL.
  const detail = await sql`
    SELECT bulan, ssk_canonical_id,
           ANY_VALUE(keterangan)           AS keterangan,
           COALESCE(SUM(real_keuangan), 0) AS keu,
           COALESCE(SUM(real_fisik), 0)    AS fis,
           COUNT(*)                        AS baris
    FROM kinerja_realisasi
    WHERE tahun = ${tahun} AND sumber = ${sumber}
    GROUP BY bulan, ssk_canonical_id
    ORDER BY bulan
  ` as Record<string, unknown>[];

  const aktif    = await canonicalAktifKinerja(tahun, sumber);
  const penyaring = buatPenyaringYatim(aktif);

  const total_pagu = Number(sskAgg?.total_pagu ?? 0);
  const perBulan = new Map<number, { keu: number; fis: number }>();
  let total_real_keuangan = 0, total_real_fisik = 0, bulanTerakhir = 0;

  for (const r of detail) {
    const bulan = Number(r.bulan ?? 0);
    const keu   = Number(r.keu ?? 0);
    const fis   = Number(r.fis ?? 0);
    if (!penyaring.pakai(sumber, String(r.ssk_canonical_id ?? ''), keu,
                         Number(r.baris ?? 0), String(r.keterangan ?? ''))) continue;
    total_real_keuangan += keu;
    total_real_fisik    += fis;
    const b = perBulan.get(bulan) ?? { keu: 0, fis: 0 };
    b.keu += keu; b.fis += fis;
    perBulan.set(bulan, b);
    // Bulan terakhir yang ADA ISINYA — bukan MAX(bulan) polos, sebab "Init dari
    // SSK" membuat baris Jan-Des lengkap berisi nol sejak awal tahun sehingga
    // labelnya berbunyi "Desember" di bulan Juli. Baris yatim tidak boleh
    // menentukannya: ia menerangkan data yang sedang diukur.
    if ((keu !== 0 || fis !== 0) && bulan > bulanTerakhir) bulanTerakhir = bulan;
  }

  // Checkpoint D: kolom akum_* di-DROP. Akumulasi dihitung di JS.
  let akumKeu = 0, akumFis = 0;
  const trend: LaporanTrend[] = [...perBulan.keys()].sort((a, b) => a - b).map(bulan => {
    const { keu: real_keuangan, fis: real_fisik } = perBulan.get(bulan)!;
    akumKeu += real_keuangan;
    akumFis += real_fisik;
    return {
      bulan,
      real_keuangan,
      pct_keuangan:      total_pagu > 0 ? Math.round((real_keuangan / total_pagu) * 10000) / 100 : 0,
      akum_keuangan:     akumKeu,
      akum_pct_keuangan: total_pagu > 0 ? Math.round((akumKeu / total_pagu) * 10000) / 100 : 0,
      real_fisik,
      akum_pct_fisik:    total_pagu > 0 ? Math.round((akumFis / total_pagu) * 10000) / 100 : 0,
    };
  });

  // pct_fisik = akum_pct_fisik di bulan terakhir (dari trend, sudah dihitung)
  const pct_fisik = trend.length > 0 ? trend[trend.length - 1].akum_pct_fisik : 0;

  const pct_serapan = total_pagu > 0 ? Math.round((total_real_keuangan / total_pagu) * 10000) / 100 : 0;
  const target = await targetBulanan(tahun, new Map([[sumber, versiAcuan]]), sumber);

  return {
    sumber,
    total_pagu,
    total_target_fisik: Number(sskAgg?.total_target_fisik ?? 0),
    total_real_keuangan,
    total_real_fisik,
    pct_serapan,
    pct_fisik,
    bulan_terakhir:     bulanTerakhir,
    trend,
    target_bulan:       target.get(sumber) ?? new Array<number>(12).fill(0),
    yatim: penyaring.hasil(),
    versi_aktif:    versiAcuan,
    versi_dinolkan: versiDinolkan,
  };
}

/**
 * C-PERF-1 (audit Tahap 12): getLaporanSemua N+1 fix.
 *
 * Sebelumnya: Promise.all(daftar sumber tetap.map(s => getLaporanData(tahun, s)))
 *   → 5 sumber × 4 query = 20 round-trip ke DB.
 * Sekarang: 4 aggregate query dengan GROUP BY sumber → 4 round-trip total,
 *   independen jumlah sumber. ~5× lebih cepat untuk endpoint /api/kinerja/laporan
 *   tanpa filter sumber.
 */
interface AgregatSskSumber {
  total_pagu: number;
  total_target_fisik: number;
  versi_aktif: { tipe: 'MURNI' | 'PERUBAHAN'; seq: number } | null;
  versi_dinolkan: boolean;
}

export async function getLaporanSemua(tahun: string): Promise<LaporanSumber[]> {
  const kodeAktif = (await daftarSumber()).map(s => s.kode);
  if (kodeAktif.length === 0) return [];
  // Query 1: agregat SSK per sumber+versi → pilih versi aktif per sumber (#1)
  // A9: calonnya TANPA saringan, angkanya yang disaring — lihat `pilihVersiAgregat`.
  const sskRows = await sql`
    SELECT
      sumber, versi_tipe, versi_seq,
      COUNT(*) AS baris,
      SUM(CASE WHEN is_nullified = FALSE THEN 1 ELSE 0 END) AS baris_aktif,
      COALESCE(SUM(CASE WHEN is_nullified = FALSE THEN pagu  ELSE 0 END), 0) AS total_pagu,
      COALESCE(SUM(CASE WHEN is_nullified = FALSE THEN total ELSE 0 END), 0) AS total_target_fisik
    FROM kinerja_ssk
    WHERE tahun = ${tahun}
    GROUP BY sumber, versi_tipe, versi_seq
  ` as Record<string, unknown>[];

  // A2 + Checkpoint D: SATU kueri sampai tingkat `ssk_canonical_id` menggantikan
  // dua kueri ber-SUM datar (total per sumber + tren per bulan). Bukan
  // penghematan — SUM datar tidak punya cara mengenali realisasi yatim, jadi
  // pembilangnya memuat uang yang penyebutnya tidak memuat pagunya.
  //
  // Skalanya: 8 sumber x 12 bulan x jumlah item. Pada data 2026 itu 348 baris;
  // kalau item SSK tumbuh ke ratusan per sumber, saringannya perlu pindah ke SQL.
  const detailRows = await sql`
    SELECT sumber, bulan, ssk_canonical_id,
           ANY_VALUE(keterangan)           AS keterangan,
           COALESCE(SUM(real_keuangan), 0) AS keu,
           COALESCE(SUM(real_fisik), 0)    AS fis,
           COUNT(*)                        AS baris
    FROM kinerja_realisasi
    WHERE tahun = ${tahun}
    GROUP BY sumber, bulan, ssk_canonical_id
    ORDER BY sumber, bulan
  ` as Record<string, unknown>[];

  const aktifSemua = await canonicalAktifKinerja(tahun);

  // Index hasil per sumber untuk lookup O(1) — pilih versi aktif per sumber (#1)
  const sskVersiBySumber = new Map<string, Record<string, unknown>[]>();
  for (const r of sskRows) {
    const key = String(r.sumber);
    if (!sskVersiBySumber.has(key)) sskVersiBySumber.set(key, []);
    sskVersiBySumber.get(key)!.push(r);
  }
  const sskBySumber = new Map<string, AgregatSskSumber>();
  for (const [key, list] of sskVersiBySumber) {
    const { agregat, versi, dinolkan } = pilihVersiAgregat(list);
    sskBySumber.set(key, {
      total_pagu:         Number(agregat?.total_pagu ?? 0),
      total_target_fisik: Number(agregat?.total_target_fisik ?? 0),
      versi_aktif:        versi,
      versi_dinolkan:     dinolkan,
    });
  }
  // Yatim dipisah SEBELUM apa pun dijumlah. SATU penyaring untuk semua sumber:
  // spanduknya per sumber, jadi hasilnya dipecah lagi lewat `yatimBySumber`.
  const realBySumber  = new Map<string, { total_real_keuangan: number; total_real_fisik: number; bulan_terakhir: number }>();
  const bulanBySumber = new Map<string, Map<number, { keu: number; fis: number }>>();
  const yatimBySumber = new Map<string, LaporanYatim>();

  for (const sumber of kodeAktif) {
    const penyaring = buatPenyaringYatim(aktifSemua);
    const perBulan  = new Map<number, { keu: number; fis: number }>();
    let keuTotal = 0, fisTotal = 0, bulanTerakhir = 0;

    for (const r of detailRows) {
      if (String(r.sumber) !== sumber) continue;
      const bulan = Number(r.bulan ?? 0);
      const keu   = Number(r.keu ?? 0);
      const fis   = Number(r.fis ?? 0);
      if (!penyaring.pakai(sumber, String(r.ssk_canonical_id ?? ''), keu,
                           Number(r.baris ?? 0), String(r.keterangan ?? ''))) continue;
      keuTotal += keu;
      fisTotal += fis;
      const b = perBulan.get(bulan) ?? { keu: 0, fis: 0 };
      b.keu += keu; b.fis += fis;
      perBulan.set(bulan, b);
      // Baris yatim tidak boleh menentukan "bulan terakhir berisi": ia
      // menerangkan data yang sedang diukur.
      if ((keu !== 0 || fis !== 0) && bulan > bulanTerakhir) bulanTerakhir = bulan;
    }

    realBySumber.set(sumber, { total_real_keuangan: keuTotal, total_real_fisik: fisTotal, bulan_terakhir: bulanTerakhir });
    bulanBySumber.set(sumber, perBulan);
    yatimBySumber.set(sumber, penyaring.hasil());
  }

  // Checkpoint D: akumulasi running-total di JS, per sumber.
  const trendBySumber = new Map<string, LaporanTrend[]>();
  for (const [sumber, perBulan] of bulanBySumber) {
    const total_pagu_sumber = sskBySumber.get(sumber)?.total_pagu ?? 0;
    let akumKeu = 0, akumFis = 0;
    trendBySumber.set(sumber, [...perBulan.keys()].sort((a, b) => a - b).map(bulan => {
      const { keu: real_keuangan, fis: real_fisik } = perBulan.get(bulan)!;
      akumKeu += real_keuangan;
      akumFis += real_fisik;
      return {
        bulan,
        real_keuangan,
        pct_keuangan:      total_pagu_sumber > 0 ? Math.round((real_keuangan / total_pagu_sumber) * 10000) / 100 : 0,
        akum_keuangan:     akumKeu,
        akum_pct_keuangan: total_pagu_sumber > 0 ? Math.round((akumKeu / total_pagu_sumber) * 10000) / 100 : 0,
        real_fisik,
        akum_pct_fisik:    total_pagu_sumber > 0 ? Math.round((akumFis / total_pagu_sumber) * 10000) / 100 : 0,
      };
    }));
  }

  const target = await targetBulanan(tahun, new Map([...sskBySumber].map(([s, a]) => [s, a.versi_aktif])));

  // Assemble per sumber — pastikan urutan sama dengan daftar aktif (deterministic)
  return kodeAktif.map(sumber => {
    const ssk: AgregatSskSumber = sskBySumber.get(sumber)
      ?? { total_pagu: 0, total_target_fisik: 0, versi_aktif: null, versi_dinolkan: false };
    const real = realBySumber.get(sumber) ?? { total_real_keuangan: 0, total_real_fisik: 0, bulan_terakhir: 0 };
    const trend = trendBySumber.get(sumber) ?? [];
    const pct_serapan = ssk.total_pagu > 0
      ? Math.round((real.total_real_keuangan / ssk.total_pagu) * 10000) / 100
      : 0;
    // pct_fisik = akum_pct_fisik di bulan terakhir (dari trend, sudah dihitung)
    const pct_fisik = trend.length > 0 ? trend[trend.length - 1].akum_pct_fisik : 0;
    return {
      sumber,
      total_pagu:         ssk.total_pagu,
      total_target_fisik: ssk.total_target_fisik,
      total_real_keuangan: real.total_real_keuangan,
      total_real_fisik:    real.total_real_fisik,
      pct_serapan,
      pct_fisik,
      bulan_terakhir:      real.bulan_terakhir,
      trend,
      target_bulan:        target.get(sumber) ?? new Array<number>(12).fill(0),
      yatim:               yatimBySumber.get(sumber) ?? yatimKosong(),
      versi_aktif:         ssk.versi_aktif,
      versi_dinolkan:      ssk.versi_dinolkan,
    };
  });
}

// ─── Dashboard KPI ────────────────────────────────────────────────────────────

export async function getKinerjaKpi(tahun: string) {
  const aktif = await daftarSumber();
  const kodeAktif = aktif.map(s => s.kode);
  const himpunanAktif = new Set(kodeAktif);
  if (kodeAktif.length === 0) return {
    total_pagu: 0, total_ssk_rows: 0, total_rekening: 0, total_real_keuangan: 0,
    sumber_dinolkan: [], pct_serapan: 0, pagu_per_sumber: {}, yatim: yatimKosong(),
  };
  // #1: agregat per sumber+versi → pilih versi aktif per sumber, baru dijumlah.
  // Tanpa ini pagu & jumlah baris terhitung ganda begitu ada versi PERUBAHAN.
  // A9: calonnya TANPA saringan, angkanya yang disaring — lihat `pilihVersiAgregat`.
  // `total_ssk_rows` ikut hanya menghitung baris tak-nol, supaya kartu "ITEM SSK"
  // dan kartu "TOTAL PAGU" menerangkan HIMPUNAN YANG SAMA. Perilakunya identik
  // dengan sebelumnya untuk versi yang tidak dinol-kan.
  const sskVersiRows = await sql`
    SELECT sumber, versi_tipe, versi_seq,
      COUNT(*) AS baris,
      SUM(CASE WHEN is_nullified = FALSE THEN 1 ELSE 0 END) AS baris_aktif,
      COALESCE(SUM(CASE WHEN is_nullified = FALSE THEN pagu ELSE 0 END), 0) AS pagu
    FROM kinerja_ssk WHERE tahun = ${tahun}
    GROUP BY sumber, versi_tipe, versi_seq
  ` as Record<string, unknown>[];
  const kpiVersiBySumber = new Map<string, Record<string, unknown>[]>();
  for (const r of sskVersiRows) {
    const key = String(r.sumber);
    if (!kpiVersiBySumber.has(key)) kpiVersiBySumber.set(key, []);
    kpiVersiBySumber.get(key)!.push(r);
  }
  const perSumber: { sumber: SumberSSK; pagu: number; rows: number; dinolkan: boolean }[] = [];
  for (const kode of kodeAktif) {
    const list = kpiVersiBySumber.get(kode);
    if (!list) continue;
    const { agregat, dinolkan } = pilihVersiAgregat(list);
    perSumber.push({
      sumber:   kode as SumberSSK,
      pagu:     Number(agregat?.pagu ?? 0),
      rows:     Number(agregat?.baris_aktif ?? 0),
      dinolkan,
    });
  }
  const ssk = {
    total_ssk_rows: perSumber.reduce((s, r) => s + r.rows, 0),
    total_pagu:     perSumber.reduce((s, r) => s + r.pagu, 0),
  };

  const [rek] = await sql`
    SELECT COUNT(*) AS total_rekening FROM kinerja_rekening WHERE tahun = ${tahun} AND sumber IN (${kodeAktif})
  ` as { total_rekening: unknown }[];

  // A2: dikelompokkan sampai `ssk_canonical_id` supaya realisasi yatim bisa
  // dikeluarkan dari pembilang. SUM datar memasukkan uang yang penyebutnya
  // (pagu) tidak memuatnya, sehingga kartu SERAPAN ANGGARAN naik palsu dan
  // berbeda dari Cetak→Rekap untuk tahun yang sama.
  const realDetail = await sql`
    SELECT sumber, ssk_canonical_id,
           ANY_VALUE(keterangan)           AS keterangan,
           COALESCE(SUM(real_keuangan), 0) AS keu,
           COUNT(*)                        AS baris
    FROM kinerja_realisasi WHERE tahun = ${tahun}
    GROUP BY sumber, ssk_canonical_id
  ` as Record<string, unknown>[];

  const penyaring = buatPenyaringYatim(await canonicalAktifKinerja(tahun));
  let total_real_keuangan = 0;
  for (const r of realDetail) {
    if (!himpunanAktif.has(String(r.sumber))) continue;
    const keu = Number(r.keu ?? 0);
    if (!penyaring.pakai(String(r.sumber), String(r.ssk_canonical_id ?? ''), keu,
                         Number(r.baris ?? 0), String(r.keterangan ?? ''))) { continue; }
    total_real_keuangan += keu;
  }

  const total_pagu = Number(ssk?.total_pagu ?? 0);

  return {
    total_pagu,
    total_ssk_rows:      Number(ssk?.total_ssk_rows ?? 0),
    total_rekening:      Number(rek?.total_rekening ?? 0),
    total_real_keuangan,
    /**
     * A9: sumber yang versi acuannya habis dinol-kan. Pagunya 0 DENGAN SENGAJA,
     * dan kartu di Beranda wajib mengatakannya — kalau tidak, orang pertama yang
     * melihat "Rp 0" akan melaporkannya sebagai kerusakan.
     */
    sumber_dinolkan: perSumber.filter(r => r.dinolkan).map(r => r.sumber),
    pct_serapan: total_pagu > 0 ? Math.round((total_real_keuangan / total_pagu) * 10000) / 100 : 0,
    pagu_per_sumber: Object.fromEntries(
      perSumber.map(r => [r.sumber, Number(r.pagu)])
    ) as Partial<Record<SumberSSK, number>>,
    // TIDAK ikut `total_real_keuangan` — menambahkannya membuat persen berdiri
    // di atas penyebut yang tidak memuatnya. Dilaporkan, bukan dijumlahkan.
    yatim: penyaring.hasil(),
  };
}
