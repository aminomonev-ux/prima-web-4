// ═══ PRIMA — Kinerja API Schemas (Audit Tahap 12) ═══════════════════════════
// Centralized Zod schemas + role allow-list untuk semua endpoint app/api/kinerja/*.
// Fixes: C-SEC-2 (no Zod validation), C-WORK-1/2 (no range/enum check),
//        C-OPT-2 (ALLOWED_ROLES duplicated di 7 file).

import { z } from 'zod';
import { NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/security/ratelimit';
import type { MasterTipe } from './kinerja';
import { alasanKodeTidakSah, alasanWarnaTidakSah } from '@/lib/kinerja/sumber';
import { bolehMasukModul, peranBawaanModul } from '@/lib/registry/apps';
import { ASAL_MASTER } from '@/lib/kinerja/asal-renaksi';
import { PANJANG_ALASAN_PAGU } from '@/lib/kinerja/pagu-renaksi';

// ─── Rate Limit ─────────────────────────────────────────────────────────────

/**
 * SDL-M14: rate-limit helper untuk endpoint kinerja/*. Mirror pattern
 * `bludRateLimit` di lib/blud/schemas.ts. Key: `kinerja-<action>:<userId>`.
 *
 * Default 30/menit untuk save (PUT/POST), 60/menit untuk read aggregate.
 *
 * Pakai sebagai early-return:
 *   const limited = await kinerjaRateLimit(session.userId, 'save-ssk', 30)
 *   if (limited) return limited
 */
export async function kinerjaRateLimit(
  userId: number,
  action: string,
  maxPerMinute: number = 30,
): Promise<NextResponse | null> {
  const rl = await checkRateLimit(`kinerja-${action}:${userId}`, maxPerMinute, 60);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, message: `Terlalu banyak permintaan. Coba lagi dalam ${rl.resetIn} detik.` },
      { status: 429, headers: { 'Retry-After': String(rl.resetIn) } },
    );
  }
  return null;
}

// ─── Constants ──────────────────────────────────────────────────────────────

/**
 * Role allow-list untuk SEMUA endpoint kinerja (GET + PUT/POST/DELETE).
 *
 * Decision audit Tahap 12 (2026-05-17): GET dan PUT pakai allow-list yang SAMA
 * (7 roles). Konsisten: kalau boleh edit data (PUT), pasti boleh lihat (GET).
 *
 * NOTE: `master/[id]` DELETE pakai `DELETE_ONLY_ROLES` (SUPER_ADMIN+ADMIN)
 * — guard ekstra di endpoint tersebut, BUKAN gantikan ini.
 */
export const KINERJA_APP_KEY = 'new_econtrolling'; // = APP_CARDS.id kartu E-Anggaran/Kinerja
export const KINERJA_ALLOWED_ROLES = peranBawaanModul(KINERJA_APP_KEY);

/**
 * Cek role + app_access (pola isAsetRole/isLkjipRole). Role di luar allow-list
 * bisa di-grant via users.app_access include 'new_econtrolling' (Admin Panel).
 * Pakai via `hasAppAccess(userId, role, isKinerjaRole)` atau `requireAccess(isKinerjaRole)`.
 */
// Fase B (Tahap 2): daftar peran + aturan pintunya PINDAH ke `lib/registry/apps.ts`.
// Fungsi ini dipertahankan sebagai pembungkus tipis supaya 3 pemanggilnya tidak
// perlu disentuh — yang hilang cuma salinan aturannya, bukan bentuk pemanggilannya.
export function isKinerjaRole(role: string, appAccess: string[] | null | undefined): boolean {
  return bolehMasukModul('new_econtrolling', role, appAccess);
}

// ─── Primitive Schemas ──────────────────────────────────────────────────────

/**
 * Tahun anggaran — string of 4 digit numeric, range 2020-2100.
 * Sesuai konvensi DB (`tahun VARCHAR(4)`).
 */
/** Alasan meneruskan simpanan yang melampaui pagu Rencana Aksi — dipakai juga skema Renaksi. */
export const AlasanPaguRenaksiSchema = z.string().trim().max(PANJANG_ALASAN_PAGU).nullable().optional();

export const TahunSchema = z
  .string()
  .regex(/^\d{4}$/, 'Tahun harus 4 digit')
  .refine((v) => {
    const n = Number(v);
    return n >= 2020 && n <= 2100;
  }, 'Tahun harus di antara 2020-2100');

/**
 * Bulan ke-N — integer 1-12.
 */
export const BulanSchema = z
  .union([z.string(), z.number()])
  .transform((v) => Number(v))
  .pipe(z.number().int().gte(1).lte(12));

/** Kode sumber E-Anggaran — bentuk sah diperiksa `alasanKodeTidakSah`, keanggotaan di DB dicek pemanggil. */
export const SumberSchema: z.ZodType<string> = z.string().trim().superRefine((v, ctx) => {
  const p = alasanKodeTidakSah(v);
  if (p) ctx.addIssue({ code: 'custom', message: p });
});

const WarnaSumberSchema = z.string().trim().superRefine((v, ctx) => {
  const p = alasanWarnaTidakSah(v);
  if (p) ctx.addIssue({ code: 'custom', message: p });
});

export const SumberBaruSchema = z.object({
  kode: SumberSchema,
  nama: z.string().trim().min(1).max(100),
  warna: WarnaSumberSchema,
  urut: z.number().int().min(0).max(9999).optional(),
});

export const UbahSumberSchema = z.object({
  nama: z.string().trim().min(1).max(100).optional(),
  warna: WarnaSumberSchema.optional(),
  urut: z.number().int().min(0).max(9999).optional(),
  aktif: z.boolean().optional(),
}).refine(o => Object.keys(o).length > 0, 'Tidak ada perubahan');

/**
 * Refactor Versi (Checkpoint A) — definisi diawal supaya bisa dipakai oleh
 * SskBodySchema / KinerjaQuerySchema yang ada di bawah. JANGAN pindah ke bawah
 * — akan trigger ReferenceError "Cannot access before initialization".
 */
export const VersiTipeSchema = z.enum(['MURNI', 'PERUBAHAN']);

export const VersiSeqSchema  = z
  .union([z.string(), z.number()])
  .transform((v) => Number(v))
  .pipe(z.number().int().gte(0).lte(99));

/** Indeks kolom di grid pembaca RKO (`MAX_GRID_COLS` = 40). */
const KolomRkoSchema = z.number().int().min(0).max(39);

/**
 * Pemetaan kolom Import RKO yang dibetulkan pemakai (`PetaRko` di lib/kinerja/gabung-rko.ts).
 * Strict: kunci asing ditolak, bukan dibuang diam-diam.
 */
export const PetaRkoSchema = z.object({
  sheet:  z.string().min(1).max(100),
  header: z.number().int().min(0).max(19),
  dua:    z.boolean(),
  uraian: KolomRkoSchema,
  kode:   KolomRkoSchema.nullable(),
  pagu:   KolomRkoSchema.nullable(),
  bulan:  z.array(KolomRkoSchema.nullable()).length(12),
  // Opsional: hasil unduhan PRIMA baru membawa kelompok + rincian RKA. Baris lama
  // (tanpa kunci ini) tetap sah — `.strict()` hanya menolak kunci asing.
  kelompok: KolomRkoSchema.nullable().optional(),
  volume:   KolomRkoSchema.nullable().optional(),
  satuan:   KolomRkoSchema.nullable().optional(),
  harga:    KolomRkoSchema.nullable().optional(),
}).strict();

/**
 * Master tipe enum — typed dari kinerja.ts.
 */
export const MasterTipeSchema: z.ZodType<MasterTipe> = z.enum([
  'program', 'kegiatan', 'subkegiatan', 'uraian_ssk', 'sumber_anggaran',
]);

/** Jenis snapshot di `kinerja_riwayat_simpan` — cermin ENUM kolomnya. */
export const JenisRiwayatSchema = z.enum(['SSK', 'REALISASI', 'REKENING']);

/**
 * Jejak "isi layar ini datang dari snapshot mana" — ikut body PUT, berhenti di
 * detail audit KINERJA_SAVE_*. Tidak ada kolom DB-nya; pola `asal_pulihkan` BLUD.
 *
 * Tanpa ini, memulihkan lalu menyimpan terlihat persis seperti orang mengetik
 * ulang 180 baris dengan tangan. WAJIB dikosongkan di setiap jalur lain yang
 * mengganti isi tabel (Init, Import, Inject) — kalau tertinggal, auditnya bohong.
 */
export const AsalPulihkanSchema = z.object({
  id:            z.number().int().positive(),
  disimpan_pada: z.string().max(32),
});

// ─── Months Object ──────────────────────────────────────────────────────────

const MonthsSchema = z.object({
  jan: z.number(), feb: z.number(), mar: z.number(),
  apr: z.number(), mei: z.number(), jun: z.number(),
  jul: z.number(), agu: z.number(), sep: z.number(),
  okt: z.number(), nov: z.number(), des: z.number(),
});

/**
 * Potongan detail audit "isi ini datang dari snapshot". Satu fungsi untuk tiga
 * route: tiga salinan kalimat pasti berbeda begitu salah satunya disunting.
 */
export function jejakPulihkan(a?: { id: number; disimpan_pada: string }): string {
  return a ? ` — dipulihkan dari riwayat #${a.id} (${a.disimpan_pada})` : '';
}

// ─── Body Schemas per Endpoint ──────────────────────────────────────────────

/**
 * POST /api/kinerja/master — Tambah master row.
 */
export const MasterCreateBodySchema = z.object({
  tahun:           TahunSchema,
  tipe:            MasterTipeSchema,
  nama:            z.string().trim().min(1, 'Nama wajib diisi').max(500),
  sumber:          SumberSchema.nullable().optional(),
  program_ref:     z.string().nullable().optional(),
  kegiatan_ref:    z.string().nullable().optional(),
  subkegiatan_ref: z.string().nullable().optional(),
  /** RENAKSI = "Pakai dari Rencana Aksi" saat Simpan; server memeriksa jalurnya memang ada. */
  asal:            z.enum(ASAL_MASTER).optional(),
  /** Penanda indikator Renaksi (khusus uraian_ssk; server memeriksa id & jalurnya). */
  renaksi_indikator_id: z.number().int().positive().nullable().optional(),
});

/**
 * PUT /api/kinerja/master/[id] — ganti nama / pindah induk / gabung, ikut menjalar ke
 * Rekening, RKO, Realisasi. Kolom induk yang tidak dikirim = induk lama dipertahankan
 * (form edit dulu menampilkan pilihan induk tapi hanya mengirim `nama`, jadi pilihan
 * induk dibuang diam-diam). `dry` = pratinjau dialog; `gabung` = menggabungkan ke entri
 * yang sudah ada di jalur tujuan harus dinyatakan.
 */
const RefMasterSchema = z.string().trim().max(500).nullable().optional();
export const MasterUpdateBodySchema = z.object({
  nama:            z.string().trim().min(1, 'Nama wajib diisi').max(500),
  program_ref:     RefMasterSchema,
  kegiatan_ref:    RefMasterSchema,
  subkegiatan_ref: RefMasterSchema,
  renaksi_indikator_id: z.number().int().positive().nullable().optional(),
  dry:             z.boolean().optional().default(false),
  gabung:          z.boolean().optional().default(false),
});

/**
 * Menghapus entri Master (tombol Hapus — entrinya benar-benar hilang) hanya
 * SUPER_ADMIN/ADMIN. Gabungkan & Rapikan Bintang terbuka bagi semua pemegang akses:
 * entri kembar yang dibuang di sana tidak membawa data pergi (2026-11-02).
 */
export const MASTER_HAPUS_ROLES: readonly string[] = ['SUPER_ADMIN', 'ADMIN'];
export const bolehHapusMaster = (role: string) => MASTER_HAPUS_ROLES.includes(role);

export const KelompokBelanjaJenisSchema = z.enum(['PEGAWAI', 'BARANG_JASA', 'MODAL']);
export const KelompokBelanjaCreateBodySchema = z.object({
  jenis: KelompokBelanjaJenisSchema,
  nama:  z.string().trim().min(1, 'Nama wajib diisi').max(255),
});
export const KelompokBelanjaUpdateBodySchema = z.object({
  nama:  z.string().trim().min(1, 'Nama wajib diisi').max(255),
});

/** Kelompok Rekening Belanja per tahun + sumber (migration-kinerja-kelompok-rekening). */
export const KelompokRekeningCreateBodySchema = z.object({
  tahun: TahunSchema,
  sumber: SumberSchema,
  nama:  z.string().trim().min(1, 'Nama kelompok wajib diisi').max(255),
  uraian_ssk: z.string().trim().max(255).nullable().optional(),
  urut: z.number().int().min(0).max(9999).optional(),
});
export const KelompokRekeningUpdateBodySchema = z.object({
  nama:  z.string().trim().min(1, 'Nama kelompok wajib diisi').max(255),
  uraian_ssk: z.string().trim().max(255).nullable().optional(),
  urut: z.number().int().min(0).max(9999).optional(),
});

/** Kolom angka rincian RKA — dipakai Rekening dan RKO (pagu RKO dikunci ke jumlah). */
const AngkaRekeningFields = {
  kelompok_rekening_id: z.number().int().positive().nullable().optional(),
  volume:       z.number().min(0).max(1_000_000_000_000).nullable().optional(),
  satuan:       z.string().trim().max(50).nullable().optional(),
  harga_satuan: z.number().min(0).max(1_000_000_000_000).nullable().optional(),
  jumlah:       z.number().min(0).max(1_000_000_000_000_000).optional(),
  jumlah_manual: z.boolean().optional(),
};

/** POST /api/kinerja/master/rapikan & /lengkapi — `dry` = pratinjau untuk dialog. */
export const MasterTahunAksiBodySchema = z.object({
  tahun: TahunSchema,
  dry:   z.boolean().optional().default(false),
  /** Isi penanda: timpa penanda lama yang jalurnya punya satu indikator. */
  timpa: z.boolean().optional().default(false),
  /** Terapkan pasangan eksplisit hasil impor Excel (id Master uraian_ssk → id indikator Renaksi). */
  pasangan: z.array(z.object({ id: z.number().int().positive(), indikator_id: z.number().int().positive() })).max(5000).optional(),
});

/**
 * POST /api/kinerja/master/init-renaksi — Init master dari rencana_aksi.
 * dry=true → preview count tanpa insert (untuk modal konfirmasi).
 */
export const InitRenaksiBodySchema = z.object({
  tahun: TahunSchema,
  dry:   z.boolean().optional().default(false),
  /** Dialog "Perbarui dari Rencana Aksi": kunci jalur terpilih (`kunciJalur`). Tanpa = semua. */
  pilih: z.array(z.string().max(2100)).max(2000).optional(),
});

/** POST /api/kinerja/master/asal — Jadikan manual / Tandai dari Renaksi (docs/konsep/renaksi/CONCEPT-renaksi-terhubung.md §5.5). */
export const MasterAsalBodySchema = z.object({
  tahun: TahunSchema,
  ids:   z.array(z.number().int().positive()).min(1).max(2000),
  asal:  z.enum(ASAL_MASTER),
});

/**
 * PUT /api/kinerja/ssk — Save SSK/RKO batch.
 */
const SskRowSchema = z.object({
  uraian_ssk:   z.string(),
  uraian:       z.string(),
  program:      z.string(),
  kegiatan:     z.string(),
  subkegiatan:  z.string(),
  kelompok_belanja_id: z.number().int().positive().nullable().optional(),
  ...AngkaRekeningFields,
  pagu:         z.number(),
  months:       MonthsSchema,
  months_pct:   MonthsSchema,
  total:        z.number(),
  total_pct:    z.number(),
  urut:         z.number().int().optional().default(0), // di-overwrite saveSskBatch via index
  // Refactor Versi (Checkpoint C) — optional, server fallback ke MURNI seq=0 kalau tidak ada
  canonical_id: z.string().optional(),
  is_nullified: z.boolean().optional(),
});

export const SskBodySchema = z.object({
  asal_pulihkan: AsalPulihkanSchema.optional(),
  tahun:      TahunSchema,
  sumber:     SumberSchema,
  versi_tipe: VersiTipeSchema.optional(),
  versi_seq:  VersiSeqSchema.optional(),
  expected_version: z.number().int().optional(), // V3-6 optimistic lock
  // Pagar simpan: menyatakan "saya memang mau mengosongkan / memangkas drastis".
  // Tanpa ini larik kosong dulu tetap menghapus seluruh (tahun, sumber).
  force:      z.boolean().optional(),
  // "Sudah dibaca": target/pagu bulan yang realisasinya sudah ditutup memang mau diubah.
  // Peringatan, bukan pagar — sengaja terpisah dari `force` supaya menjawab satu
  // pertanyaan tidak diam-diam menjawab pertanyaan lain.
  setuju_bulan_tertutup: z.boolean().optional(),
  // Meneruskan simpanan yang melampaui pagu sub kegiatan Rencana Aksi (docs/konsep/renaksi/CONCEPT-renaksi-pagu-rko.md).
  alasan_pagu_renaksi: AlasanPaguRenaksiSchema,
  rows:       z.array(SskRowSchema).max(5000, 'Maks 5000 baris per batch'),
});

/**
 * PUT /api/kinerja/rekening — Save rekening batch.
 */
const RekeningRowSchema = z.object({
  /** id baris yang dimuat layar — pasangan lama↔baru untuk menjalarkan suntingan ke RKO/Realisasi. 0/kosong = baris baru. */
  id:               z.number().int().nonnegative().optional(),
  uraian:           z.string(),
  uraian_ssk:       z.string().nullable(),
  sumber_anggaran:  z.string().nullable(),
  program:          z.string().nullable(),
  kegiatan:         z.string().nullable(),
  subkegiatan:      z.string().nullable(),
  ...AngkaRekeningFields,
});

export const RekeningBodySchema = z.object({
  asal_pulihkan: AsalPulihkanSchema.optional(),
  tahun:  TahunSchema,
  sumber: SumberSchema,
  force:  z.boolean().optional(),
  /** Sudah dikonfirmasi: nama/rantai yang berubah ikut ditulis ke RKO & Realisasi. */
  jalarkan: z.boolean().optional(),
  alasan_pagu_renaksi: AlasanPaguRenaksiSchema,
  rows:   z.array(RekeningRowSchema).max(5000, 'Maks 5000 baris per batch'),
});

/**
 * PUT /api/kinerja/realisasi — Save realisasi batch.
 */
const RealRowSchema = z.object({
  bulan:             BulanSchema,
  ssk_id:            z.number().int().nullable().optional(),
  real_keuangan:     z.number(),
  akum_keuangan:     z.number().optional(),
  akum_pct_keuangan: z.number().optional(),
  real_fisik:        z.number().optional(),
  akum_pct_fisik:    z.number().optional(),
}).passthrough(); // tolerate extra fields seperti uraian_ssk untuk display

export const RealisasiBodySchema = z.object({
  asal_pulihkan: AsalPulihkanSchema.optional(),
  tahun:  TahunSchema,
  sumber: SumberSchema,
  expected_version: z.number().int().optional(), // V3-6 optimistic lock
  force:  z.boolean().optional(),
  rows:   z.array(RealRowSchema).max(10000, 'Maks 10000 baris per batch'),
});

/**
 * POST /api/kinerja/realisasi/tutup-bulan — Tutup / Buka satu bulan realisasi.
 * Urutannya (berurutan, buka dari belakang) dijaga server di `tutup-bulan.ts`.
 * Versi WAJIB: tutupan menempel pada versi RKO yang sedang dilihat, dan server menolaknya
 * kalau itu bukan versi terbaru (versi final sudah tertutup semua).
 */
export const TutupBulanBodySchema = z.object({
  tahun:      TahunSchema,
  sumber:     SumberSchema,
  versi_tipe: VersiTipeSchema,
  versi_seq:  VersiSeqSchema,
  bulan:      BulanSchema,
  aksi:       z.enum(['TUTUP', 'BUKA']),
});

/**
 * PUT /api/kinerja/realisasi/nomen — Save nomenklatur batch.
 */
export const NomenBodySchema = z.object({
  tahun:  TahunSchema,
  sumber: SumberSchema,
  force:  z.boolean().optional(),
  rows:   z.array(z.object({ keterangan: z.string() })).max(1000),
});

/**
 * PUT /api/kinerja/pendapatan — Save CRR atau Pendapatan batch (type-switched).
 */
const CrrRowSchema = z.object({
  bulan_ke:           BulanSchema,
  bulan:              z.string(),
  pendapatan:         z.number(),
  belanja_blud:       z.number(),
  belanja_daerah:     z.number(),
  pendapatan_sd:      z.number(),
  belanja_blud_sd:    z.number(),
  belanja_daerah_sd:  z.number(),
  crr_parsial_pct:    z.number(),
  crr_total_pct:      z.number(),
});

const PendRowSchema = z.object({
  urut:         z.number().int().optional().default(0), // di-overwrite savePendapatanBatch via index (i+1)
  keterangan:   z.string(),
  target:       z.number(),
  /** null = tanpa/batalkan Target Perubahan; tidak dikirim = jangan sentuh (tab lama, L87). */
  target_perubahan: z.number().nonnegative().nullable().optional(),
  realisasi:    z.number(),
  capaian_pct:  z.number(),
});

// `force` WAJIB ada di KEDUA cabang: keduanya replace-all per tahun, dan cabang
// yang lupa mendapatkannya tidak punya jalan keluar dari 409 `PENURUNAN_DRASTIS`.
export const PendapatanBodySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('crr'),        tahun: TahunSchema, force: z.boolean().optional(), rows: z.array(CrrRowSchema).max(12) }),
  z.object({ type: z.literal('pendapatan'), tahun: TahunSchema, force: z.boolean().optional(), rows: z.array(PendRowSchema).max(1000) }),
]);

/**
 * POST /api/kinerja/realisasi/import (mode JSON) — simpan peta keterangan Excel→SSK.
 * L-1: sumber via enum (tolak nilai liar → cegah 500 strict MySQL), keterangan/id
 * dibatasi. Eksistensi ssk_canonical_id dicek terpisah di handler (anti pointer
 * menggantung) karena butuh akses DB.
 */
export const SaveMapPairSchema = z.object({
  keterangan_excel: z.string().trim().min(1).max(500),
  sumber:           SumberSchema,
  ssk_canonical_id: z.string().trim().min(1).max(20),
});
export const SaveMapBodySchema = z.object({
  action: z.literal('save-map'),
  tahun:  TahunSchema,
  pairs:  z.array(SaveMapPairSchema).max(2000),
});

// ─── Query Param Schemas ────────────────────────────────────────────────────

/**
 * GET endpoint query parser. Pass dari URL searchParams.
 * Reusable di dashboard/laporan/master/ssk/rekening/realisasi/pendapatan/nomen.
 */
export const KinerjaQuerySchema = z.object({
  tahun:      TahunSchema.optional(),
  sumber:     SumberSchema.optional(),
  tipe:       MasterTipeSchema.optional(),
  type:       z.enum(['crr', 'pendapatan']).optional(),
  bulan:      BulanSchema.optional(),
  // ─── Versi (Refactor Versi Checkpoint A) ────────────────────────────────
  versi_tipe: VersiTipeSchema.optional(),
  versi_seq:  VersiSeqSchema.optional(),
});

/**
 * Helper: parse searchParams + return validated object atau throw via NextResponse.
 * Pakai di handler GET.
 */
export type KinerjaQuery = z.infer<typeof KinerjaQuerySchema>;
