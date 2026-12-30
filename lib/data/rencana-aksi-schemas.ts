// ═══ PRIMA — Rencana Aksi API Schemas ═════════════════════════════════════
// Centralized Zod schemas + role allow-list untuk endpoint app/api/rencana-aksi/*.
// Pattern mirror BLUD (Tahap 11) + Kinerja (Tahap 12).

import { z } from 'zod';
import { bulatkanDesimal } from '@/lib/shared/desimal';
import { BATAS_RINCIAN, PANJANG_SUMBER, rapikanSumber } from '@/lib/renaksi/pagu';
import { AlasanPaguRenaksiSchema } from './kinerja-schemas';
import { NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/security/ratelimit';
import { bolehMasukModul, peranBawaanModul } from '@/lib/registry/apps';

// ─── Constants ──────────────────────────────────────────────────────────────

/**
 * Role allow-list default. User lain di-toggle via admin panel
 * (`users.app_access` JSON include 'rencana_aksi').
 */
export const RENCANA_AKSI_ALLOWED_ROLES = peranBawaanModul('rencana_aksi');

// Fase B (Tahap 2): daftar peran + aturan pintunya PINDAH ke `lib/registry/apps.ts`.
// Fungsi ini dipertahankan sebagai pembungkus tipis supaya 1 pemanggilnya tidak
// perlu disentuh — yang hilang cuma salinan aturannya, bukan bentuk pemanggilannya.
export function isRencanaAksiRole(role: string,
  appAccess: string[] | null): boolean {
  return bolehMasukModul('rencana_aksi', role, appAccess);
}

export async function rencanaAksiRateLimit(
  userId: number,
  action: string,
  maxPerMinute: number = 30,
): Promise<NextResponse | null> {
  const rl = await checkRateLimit(`rencana-aksi-${action}:${userId}`, maxPerMinute, 60);
  if (!rl.allowed) {
    return NextResponse.json({
      ok: false,
      error: `Terlalu banyak permintaan. Coba lagi dalam ${rl.resetIn} detik.`,
      resetIn: rl.resetIn,
    }, { status: 429 });
  }
  return null;
}

// ─── Primitive Schemas ──────────────────────────────────────────────────────

export const TahunSchema = z.coerce.number().int().min(2026).max(2045);

export const LevelSchema = z.enum(['tujuan', 'sasaran', 'program', 'kegiatan', 'sub-kegiatan']);
export type RaLevel = z.infer<typeof LevelSchema>;

export const JenisSchema = z.enum(['Akumulatif', 'Progres Positif', 'Progres Negatif', 'Pengulangan']);

// Semua kolom angka Renaksi (target maupun realisasi) = DECIMAL(14,2): angka
// berdesimal lebih panjang dibulatkan MySQL tanpa galat apa pun, jadi yang
// tersimpan berbeda dari yang dikirim. Dibulatkan di sini supaya nilainya sama
// lewat pintu mana pun — termasuk pemanggil yang tidak lewat layar.
const AngkaDesimal = z.coerce.number().min(0).transform((v) => bulatkanDesimal(v));
// R3: null = belum diisi, 0 = nol nyata. JANGAN z.coerce (null→0).
const AngkaAtauKosong = z.number().min(0).nullable().transform((v) => (v == null ? null : bulatkanDesimal(v)));
const BulanArray = z.array(AngkaAtauKosong).length(12);

// ─── Rincian pagu per sumber dana (docs/konsep/renaksi/CONCEPT-renaksi-pagu-rko.md) ───────

const RupiahAtauKosong = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable();
export const RincianPaguSchema = z.object({
  sumber: z.string().max(PANJANG_SUMBER * 2).transform(rapikanSumber)
    .refine(s => s.length <= PANJANG_SUMBER, `Nama sumber paling panjang ${PANJANG_SUMBER} huruf`),
  pagu: RupiahAtauKosong,
  pagu_perubahan: RupiahAtauKosong,
});

export const PaguPerubahanSchema = z.object({
  tahun: TahunSchema,
  aksi: z.enum(['mulai', 'batal']),
});

// ─── Upsert body (Data Entry → Save) ───────────────────────────────────────

export const UpsertRencanaAksiSchema = z.object({
  id: z.number().int().positive().nullable().optional(),
  tahun: TahunSchema,
  level: LevelSchema,
  kode: z.string().trim().max(60).nullable().optional(),
  sasaran: z.string().trim().max(255).nullable().optional(),
  tujuan: z.string().trim().max(255).nullable().optional(),
  outcome_program:      z.string().trim().max(500).nullable().optional(),
  outcome_kegiatan:     z.string().trim().max(500).nullable().optional(),
  outcome_sub_kegiatan: z.string().trim().max(500).nullable().optional(),
  program: z.string().trim().min(1, 'Program/Sasaran wajib').max(255),
  kegiatan: z.string().trim().max(255).nullable().optional(),
  sub_kegiatan: z.string().trim().max(255).nullable().optional(),
  indikator: z.string().trim().min(1, 'Indikator wajib').max(500),
  jenis: JenisSchema.default('Akumulatif'),
  satuan: z.string().trim().min(1).max(50).default('Persen'),
  // R6: desimal diizinkan (rasio 99,5 dll) — kolom DECIMAL(14,2) migration 043
  target_rpjmd: AngkaDesimal.default(0),
  target_tahunan: AngkaDesimal.default(0),
  q1_target: AngkaDesimal.default(0),
  q2_target: AngkaDesimal.default(0),
  q3_target: AngkaDesimal.default(0),
  q4_target: AngkaDesimal.default(0),
  // Diabaikan server sejak pagu dirinci per sumber (migration-renaksi-pagu-sumber): totalnya ditulis
  // server dari `pagu_rincian`. Tetap diterima supaya tab lama tidak ditolak 400.
  anggaran_nominal: z.coerce.number().int().min(0).nullable().optional(),
  // Rincian pagu per sumber dana — hanya level sub-kegiatan. Tidak dikirim (undefined) = jangan
  // sentuh (L87); larik kosong = kosongkan pagu baris ini.
  pagu_rincian: z.array(RincianPaguSchema).max(BATAS_RINCIAN).optional(),
  // Meneruskan simpanan yang membuat RKO E-Anggaran melampaui pagu sub kegiatan (Tahap D, tercatat di audit).
  alasan_pagu_renaksi: AlasanPaguRenaksiSchema,
  // Opsi A: 12 target bulanan (sub-kegiatan) → sumber derive q1-q4 target server-side.
  bulan_target: BulanArray.nullable().optional(),
  // Tautan ke baris indikator INDUK (migration-renaksi-induk-indikator). NULL = belum diisi —
  // data lama & impor memang tidak membawanya, dan layarlah yang mewajibkannya untuk baris baru.
  induk_indikator_id: z.coerce.number().int().positive().nullable().optional(),
  // Tag PJ (migration-045): NULL = tanpa tag. Absen = jangan sentuh (pemanggil lama).
  pj_id: z.number().int().positive().nullable().optional(),
  // L51: optimistic lock untuk edit by id (form Data Entry). null/absent = create/legacy.
  expected_version: z.coerce.number().int().min(0).nullable().optional(),
}).superRefine((v, ctx) => {
  // T5: kunci anti-tabrakan dulu bisa dimatikan pengirimnya sendiri — cukup TIDAK
  // mengirim `expected_version`, dan `hasCas` di data layer jadi false sehingga
  // seluruh perlindungan "data sudah diubah orang lain" hilang: tulisan terakhir
  // menang diam-diam, tanpa 409, tanpa jejak. Pengaman yang bergantung pada
  // kesopanan pengirim bukan pengaman. Wajib hanya saat MENGEDIT (`id` ada) —
  // pembuatan baris baru memang belum punya versi untuk dibandingkan.
  if (v.id && typeof v.expected_version !== 'number') {
    ctx.addIssue({
      code: 'custom',
      path: ['expected_version'],
      message: 'expected_version wajib saat mengubah data (anti-tabrakan edit)',
    });
  }
  if (v.level === 'sasaran' && !v.tujuan?.trim()) {
    ctx.addIssue({ code: 'custom', path: ['tujuan'], message: 'Tujuan wajib untuk level sasaran' });
  }
  if (v.level === 'program' && !v.sasaran?.trim()) {
    ctx.addIssue({ code: 'custom', path: ['sasaran'], message: 'Sasaran wajib untuk level program' });
  }
  if ((v.level === 'kegiatan' || v.level === 'sub-kegiatan') && !v.kegiatan?.trim()) {
    ctx.addIssue({ code: 'custom', path: ['kegiatan'], message: 'Kegiatan wajib untuk level kegiatan/sub-kegiatan' });
  }
  if (v.level === 'sub-kegiatan' && !v.sub_kegiatan?.trim()) {
    ctx.addIssue({ code: 'custom', path: ['sub_kegiatan'], message: 'Sub Kegiatan wajib untuk level sub-kegiatan' });
  }
});

export type UpsertRencanaAksiInput = z.infer<typeof UpsertRencanaAksiSchema>;

// ─── Master PJ (global, migration-045) ──────────────────────────────────────

export const PjBodySchema = z.object({
  rows: z.array(z.object({
    id: z.number().int().positive().optional(),
    nama: z.string().trim().min(1, 'Nama wajib').max(255),
    jabatan: z.string().trim().min(1, 'Jabatan wajib').max(255),
    unit_kerja: z.string().trim().min(1, 'Unit kerja wajib').max(255),
    nip: z.string().trim().max(50).nullable().optional(),
    blud_pj_label: z.string().trim().max(255).nullable().optional(),
    active: z.boolean(),
  })).max(500),
});
export type PjBodyInput = z.infer<typeof PjBodySchema>;

// ─── Update quarter (Indikator Kinerja → modal TW) ─────────────────────────
// `expected_version` wajib untuk optimistic locking (lihat lib/data/rencana-aksi.ts).

export const UpdateQuarterSchema = z.object({
  id: z.number().int().positive(),
  quarter: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  target: AngkaDesimal,
  // Kosong = belum diisi (null), bukan 0 — 0 nyata adalah capaian terbaik Progres Negatif.
  realisasi: AngkaAtauKosong,
  expected_version: z.coerce.number().int().min(0),
});

// ─── Update realisasi bulanan (Realisasi menu, sub-kegiatan) ───────────────
// 12 realisasi bulanan → server derive q1-q4 realisasi per jenis (Opsi A).

export const UpdateBulanRealisasiSchema = z.object({
  id: z.number().int().positive(),
  // R3: null = belum diisi, 0 = nol nyata. JANGAN z.coerce (null→0).
  bulan_realisasi: BulanArray,
  expected_version: z.coerce.number().int().min(0),
});

// ─── Update targets (RPJMD + Tahunan) ──────────────────────────────────────

export const UpdateTargetsSchema = z.object({
  id: z.number().int().positive(),
  target_rpjmd: AngkaDesimal,
  target_tahunan: AngkaDesimal,
  expected_version: z.coerce.number().int().min(0),
});

// ─── Matriks Bulanan: simpan massal (per-item CAS + cek Kunci Periode) ───────

export const BulanBulkSchema = z.object({
  items: z.array(z.object({
    id: z.number().int().positive(),
    // R3: null = belum diisi, 0 = nol nyata. JANGAN z.coerce (null→0).
    bulan_realisasi: BulanArray,
    expected_version: z.coerce.number().int().min(0),
  })).min(1, 'Tidak ada baris untuk disimpan').max(300, 'Maksimal 300 baris sekali simpan'),
});

// ─── Duplikasi struktur + target ke tahun baru ──────────────────────────────

export const DuplikasiTahunSchema = z.object({
  dari_tahun: TahunSchema,
  ke_tahun: TahunSchema,
  /** Ikut menyalin dokumen RAB sebagai draf (pagu dokumen dikosongkan). Bawaan tidak. */
  ikut_rab: z.boolean().optional(),
}).refine((v) => v.dari_tahun !== v.ke_tahun, {
  message: 'Tahun sumber dan tujuan harus berbeda',
  path: ['ke_tahun'],
});

// ─── Kunci Periode (0 = terbuka, 1-12 = terkunci s.d. bulan itu) ────────────

export const RaLockSchema = z.object({
  tahun: TahunSchema,
  bulan: z.coerce.number().int().min(0).max(12),
});

// ─── Update jenis only ─────────────────────────────────────────────────────

export const UpdateJenisSchema = z.object({
  id: z.number().int().positive(),
  jenis: JenisSchema,
  expected_version: z.coerce.number().int().min(0),
});

// ─── Reset realisasi (per indikator yang dipilih) ──────────────────────────

// T4: bentuk lama membandingkan `confirm_code` dengan `expected_code` yang SAMA-SAMA
// dikirim klien — tautologi, selalu lolos. Kode 4-digit acaknya hidup di browser saja
// (penahan salah-klik / anti-refleks) dan tidak pernah sampai ke sini.
// Yang diperiksa server sekarang konstanta MILIKNYA sendiri, meniru
// `confirm: z.literal('RESET')` di app/api/kinerja/reset.
//
// Jujur soal batasnya: literal ini pun bukan kendali keamanan — permintaan buatan bisa
// mengirimnya semudah angka. Ia menyaring klien salah-pasang & panggilan tak sengaja.
// Yang menyaring orang berniat adalah pagar ADMIN di route + audit log.
export const ResetRealisasiSchema = z.object({
  id: z.number().int().positive(),
  confirm: z.literal('RESET_REALISASI'),
});

// ─── Query schemas ─────────────────────────────────────────────────────────

export const ListQuerySchema = z.object({
  tahun: TahunSchema,
  level: LevelSchema,
});

// ─── Import file (xlsx/csv/pdf) ────────────────────────────────────────────
// Preview = parse saja (tanpa tulis DB). Commit memakai baris hasil preview yang
// sudah dikoreksi user di modal — server tetap memvalidasi ulang (jangan percaya
// klien) + cek keberadaan induk sebelum menyimpan.

export const IMPORT_COL_FIELDS = [
  'tujuan', 'sasaran', 'kode', 'program', 'kegiatan', 'sub_kegiatan',
  'outcome', 'indikator', 'satuan', 'target_tahunan', 'anggaran', 'jenis',
] as const;

export const ImportColOverridesSchema = z.record(
  z.enum(IMPORT_COL_FIELDS),
  z.coerce.number().int().min(1).max(60),
);

export const ImportModeSchema = z.enum(['tambah', 'upsert', 'ganti']);

export const ImportCommitRowSchema = z.object({
  level: LevelSchema,
  kode: z.string().trim().max(60).nullable().default(null),
  nama: z.string().trim().min(1, 'Nama entitas wajib').max(255),
  induk_tujuan: z.string().trim().max(255).nullable().default(null),
  induk_sasaran: z.string().trim().max(255).nullable().default(null),
  induk_program: z.string().trim().max(255).nullable().default(null),
  induk_kegiatan: z.string().trim().max(255).nullable().default(null),
  outcome: z.string().trim().max(500).nullable().default(null),
  indikator: z.string().trim().min(1, 'Indikator wajib').max(500),
  // Teks indikator INDUK dari kolom "Indikator Induk" unduhan Data Entry; null = jangan sentuh tautan.
  indikator_induk: z.string().trim().max(500).nullable().default(null),
  satuan: z.string().trim().min(1).max(50).default('Persen'),
  jenis: JenisSchema.default('Akumulatif'),
  target_tahunan: AngkaDesimal.default(0),
  q: z.tuple([AngkaDesimal, AngkaDesimal, AngkaDesimal, AngkaDesimal]),
  bulan: BulanArray.nullable().default(null),
  anggaran: z.coerce.number().int().min(0).nullable().default(null),
});

export const ImportCommitSchema = z.object({
  tahun: TahunSchema,
  mode: ImportModeSchema,
  rows: z.array(ImportCommitRowSchema).min(1, 'Tidak ada baris untuk disimpan').max(500, 'Maksimal 500 baris sekali impor'),
  // Ganti nama/pindah lewat berkas ikut dijalarkan ke turunan yang TIDAK ada di berkas (seperti Data
  // Entry). Bawaan ya; layar menanyakannya lebih dulu lewat `step=dampak`.
  bawa_turunan: z.boolean().default(true),
  alasan_pagu_renaksi: AlasanPaguRenaksiSchema,
});

export const ExportQuerySchema = z.object({
  tahun: TahunSchema,
  level: LevelSchema,
  format: z.enum(['excel', 'pdf']),
  scope: z.enum(['list', 'indikator']),
  id: z.coerce.number().int().positive().optional(),
});
