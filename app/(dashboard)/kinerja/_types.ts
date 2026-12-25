// ─── PRIMA E-Anggaran — Shared Types ────────────────────────────────────────────
// O2: extract type alias dari kinerja-client.tsx (3,222 baris god component).
// Semua type yang dipakai cross-tab (Dashboard, Master, Rekening, SSK,
// Realisasi, CRR, Pendapatan, Cetak, Laporan) di-pindah ke sini supaya tab
// files tidak duplicate definition.

import type { AsalMaster } from '@/lib/kinerja/asal-renaksi';

// ─── Enum-like literals ─────────────────────────────────────────────────────

export type SumberSSK   = 'GAJI' | 'BLUD' | 'HARLEP' | 'PROMKES' | 'SARPRAS' | 'OBAT' | 'PEMELIHARAAN' | 'PEMBANGUNAN';
export type MasterTipe  = 'program' | 'kegiatan' | 'subkegiatan' | 'uraian_ssk' | 'sumber_anggaran';
export type KTab        = 'dashboard' | 'master' | 'rekening' | 'ssk' | 'realisasi' | 'cetak' | 'pend-crr' | 'laporan' | 'pengaturan';
export type MonthKey    = 'jan'|'feb'|'mar'|'apr'|'mei'|'jun'|'jul'|'agu'|'sep'|'okt'|'nov'|'des';
export type SskMonths   = Record<MonthKey, number>;

// ─── Row data shapes (mirror schema-mysql.sql tables) ───────────────────────

export interface MasterRow {
  id: number;
  tipe: MasterTipe;
  sumber: SumberSSK | null;
  nama: string;
  program_ref: string | null;
  kegiatan_ref: string | null;
  subkegiatan_ref: string | null;
  urut: number;
  /** Tidak ada pada baris baru yang belum disimpan (= MANUAL). */
  asal?: AsalMaster;
  /** Penanda indikator Renaksi (khusus tipe uraian_ssk). */
  renaksi_indikator_id?: number | null;
}

export interface KelompokRekeningRow {
  id: number;
  tahun: string;
  sumber: SumberSSK;
  nama: string;
  uraian_ssk: string | null;
  urut: number;
}

export interface RekeningRow {
  id: number;
  uraian: string;
  uraian_ssk: string | null;
  sumber_anggaran: string | null;
  program: string | null;
  kegiatan: string | null;
  subkegiatan: string | null;
  /** Kelompok Rekening Belanja (tahun + sumber sama). NULL = tanpa kelompok. */
  kelompok_rekening_id?: number | null;
  volume?: number | null;
  satuan?: string | null;
  harga_satuan?: number | null;
  jumlah?: number;
  /** TRUE = Jumlah diketik manual (lumpsum), bukan volume x harga_satuan. */
  jumlah_manual?: boolean;
}

export interface SskRow {
  id?: number;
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
  // Refactor Versi (Checkpoint C):
  canonical_id?: string;
  versi_tipe?: 'MURNI' | 'PERUBAHAN';
  versi_seq?: number;
  is_nullified?: boolean;
  locked_at?: string | null;
}

export interface RealRow {
  id?: number;
  bulan: number;
  /**
   * Diisi `fetchRealisasiAll` saat menarik SEMUA sumber. Server memang
   * menyertakannya di jalur tanpa parameter versi, tapi jalur versi-aware TIDAK —
   * mengandalkan muatan berarti berdiri di atas perbedaan dua jalur yang tidak
   * disengaja (bentuk T1). Ditandai di pemanggilnya.
   */
  sumber?: SumberSSK;
  keterangan: string;
  program: string;
  kegiatan: string;
  subkegiatan: string;
  uraian_ssk: string;
  /** Kelompok Rekening dari SSK acuan (opsional — diisi layar/dokumen dari itemSsk). */
  kelompok_rekening_id?: number | null;
  // Refactor Versi (Checkpoint C): pointer ke SSK canonical (cross-versi)
  ssk_canonical_id?: string;
  ssk_versi_tipe?: 'MURNI' | 'PERUBAHAN';
  ssk_versi_seq?: number;
  pagu_awal: number;
  target_fisik: number;
  /**
   * Target bulan ini dalam RUPIAH — diambil dari `kinerja_ssk.months`, bukan
   * diturunkan dari `target_fisik` (%). `target_fisik` justru turunan dari sini.
   * Menjumlah persen yang sudah dibulatkan 2 desimal membuat akumulasi meleset
   * sampai 0,005% × pagu per bulan per item.
   */
  target_rp: number;
  /** Baris yang `ssk_canonical_id`-nya tidak ada di SSK versi acuan. */
  yatim?: boolean;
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

export interface CrrRow {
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

export interface PendRow {
  id?: number;
  keterangan: string;
  /** Target murni. */
  target: number;
  /** null = belum ada Target Perubahan (lib/kinerja/pendapatan-perubahan.ts). */
  target_perubahan?: number | null;
  realisasi: number;
  capaian_pct: number;
}

// Master options (cached at shell, shared antar Master/Rekening/SSK tab).
// program/kegiatan/sumber_anggaran/uraian_ssk = list nama (string[]) untuk dropdown,
// kegiatanRows/subkegiatanRows/sskRows = full row data untuk filter by ref hierarki.
export interface MasterOpts {
  program: string[];
  programRows: MasterRow[];
  kegiatan: string[];
  kegiatanRows: MasterRow[];
  subkegiatan: string[];
  subkegiatanRows: MasterRow[];
  sumber_anggaran: string[];
  uraian_ssk: string[];
  sskRows: MasterRow[];
  /** Indikator Renaksi tahun terpilih (program/kegiatan/sub-kegiatan) untuk pilihan penanda. */
  indikatorRenaksi?: import('@/lib/kinerja/indikator-renaksi').IndikatorRenaksi[];
  /** Master kelompok belanja global (semua tahun) — pilihan penanda sub-jenis SSK. */
  kelompokBelanja?: import('@/lib/kinerja/kelompok-belanja').KelompokBelanjaRingkas[];
}

// ─── Form & KPI shapes ──────────────────────────────────────────────────────

export interface RekForm {
  uraian: string;
  uraian_ssk: string;
  sumber_anggaran: string;
  program: string;
  kegiatan: string;
  subkegiatan: string;
  /** String karena kotak isian; diubah ke angka saat masuk tabel. */
  kelompok_rekening_id: string;
  volume: string;
  satuan: string;
  harga_satuan: string;
  jumlah: string;
  jumlah_manual: boolean;
}

/** Cermin `LaporanYatim` di lib/kinerja/rekap.ts — realisasi tanpa jangkar SSK. */
export interface YatimRingkas {
  jumlahBaris: number;
  jumlahItem:  number;
  nominal:     number;
  contoh:      string[];
}

export interface KpiData {
  total_pagu: number;
  total_ssk_rows: number;
  total_rekening: number;
  total_real_keuangan: number;
  pct_serapan: number;
  pagu_per_sumber: Partial<Record<SumberSSK, number>>;
  /** TIDAK ikut `total_real_keuangan`; dilaporkan terpisah. */
  yatim: YatimRingkas;
  /** A9: sumber yang versi acuannya habis dinol-kan — pagu 0 dengan sengaja. */
  sumber_dinolkan: SumberSSK[];
}

// ─── Laporan shapes (chart trend per sumber) ────────────────────────────────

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
  /** Target RKO Jan–Des (rupiah), versi acuan yang sama dengan `total_pagu`. */
  target_bulan: number[];
  /** TIDAK ikut `total_real_*`; dilaporkan terpisah. */
  yatim: YatimRingkas;
  /** Versi SSK yang jadi acuan angka baris ini. Null = sumber ini tanpa SSK. */
  versi_aktif: { tipe: 'MURNI' | 'PERUBAHAN'; seq: number } | null;
  /**
   * A9: versi acuannya punya baris tapi semuanya dinol-kan — pagu 0 disengaja.
   * WAJIB, bukan opsional: kedua penerbitnya ada di repo ini dan keduanya SELALU
   * mengisinya, jadi opsional cuma memaksa tiap pembaca menangani keadaan yang
   * tidak pernah terjadi — sekaligus menghapus beda "belum dikirim" vs "false",
   * beda yang justru jadi pokok A9.
   */
  versi_dinolkan: boolean;
}

// ─── Form input field name types (untuk updateXxxInput handler) ─────────────

export type RealInputField = 'keterangan' | 'pagu_awal' | 'target_fisik' | 'real_fisik' | 'real_keuangan';
export type CrrInputField  = 'belanja_blud' | 'belanja_daerah';
