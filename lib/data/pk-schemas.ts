// ═══ PRIMA — PK API Schemas (Perjanjian Kinerja) ════════════════════════════
// Centralized Zod schemas + role allow-list + rate-limit helper untuk
// endpoint app/api/perjanjian-kinerja/*.
//
// Pattern mirror: kinerja-schemas.ts (L34 + L43 + L36 compliance).
// Reference: docs/session/PK_REFACTOR_CONCEPT.md §4

import { z } from 'zod';
import { NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/security/ratelimit';
import { bolehMasukModul, peranBawaanModul } from '@/lib/registry/apps';
import { PANJANG_SATUAN } from '@/lib/shared/target-renaksi';
import { ASAL_MASTER } from '@/lib/kinerja/asal-renaksi';
import { BATAS_UNDUH_MASSAL, PERMINTAAN_PDF_MASSAL } from '@/lib/pk/unduh-massal';
import { BATAS_UNIT_BATCH } from '@/lib/pk/buat-otomatis';

// ─── Rate Limit ─────────────────────────────────────────────────────────────

/**
 * SDL-M14 mirror: rate-limit helper untuk endpoint PK. Key: `pk-<action>:<userId>`.
 * Default 30/menit untuk save, 60/menit untuk read aggregate.
 *
 * Pakai sebagai early-return:
 *   const limited = await pkRateLimit(session.userId, 'save-sasaran', 30)
 *   if (limited) return limited
 */
export async function pkRateLimit(
  userId: number,
  action: string,
  maxPerMinute: number = 30,
): Promise<NextResponse | null> {
  const rl = await checkRateLimit(`pk-${action}:${userId}`, maxPerMinute, 60);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, message: `Terlalu banyak permintaan. Coba lagi dalam ${rl.resetIn} detik.` },
      { status: 429, headers: { 'Retry-After': String(rl.resetIn) } },
    );
  }
  return null;
}

// ─── Role allow-list ────────────────────────────────────────────────────────

/**
 * Role yang boleh akses modul PK (read + write).
 * RENBANG (BIDANG_ROLES) + PROGRAM (SUBBIDANG_ROLES) eksis di lib/constants.ts.
 * Verified Sprint 0 — RENBANG/PROGRAM = fungsional owner modul Perjanjian Kinerja.
 */
export const PK_ALLOWED_ROLES = peranBawaanModul('perjanjian_kinerja');

/**
 * Role yang boleh mutating (create/update/delete dokumen PK).
 * Subset PK_ALLOWED_ROLES — exclude ADMIN_KABAG (read-only review).
 */
export const PK_EDIT_ROLES = [
  'SUPER_ADMIN', 'ADMIN', 'ADMIN_KASUBAG',
  'RENBANG', 'PROGRAM',
] as const;

export const PK_APP_KEY = 'perjanjian_kinerja';

/**
 * Cek role + app_access (pola isAsetRole/isLkjipRole). Role di luar allow-list
 * bisa di-grant via users.app_access include 'perjanjian_kinerja' (Admin Panel).
 */
// Fase B (Tahap 2): daftar peran + aturan pintunya PINDAH ke `lib/registry/apps.ts`.
// Fungsi ini dipertahankan sebagai pembungkus tipis supaya 1 pemanggilnya tidak
// perlu disentuh — yang hilang cuma salinan aturannya, bukan bentuk pemanggilannya.
export function isPkRole(role: string, appAccess: string[] | null | undefined): boolean {
  return bolehMasukModul('perjanjian_kinerja', role, appAccess);
}
export function isPkEditRole(role: string, appAccess: string[] | null | undefined): boolean {
  if ((PK_EDIT_ROLES as readonly string[]).includes(role)) return true;
  // ADMIN_KABAG tetap read-only review (decision Sprint 0) meski di-grant app_access
  if ((PK_ALLOWED_ROLES as readonly string[]).includes(role)) return false;
  return Array.isArray(appAccess) && appAccess.includes(PK_APP_KEY);
}

// ─── Primitive schemas ──────────────────────────────────────────────────────

/**
 * Tahun anggaran — string 4 digit, range 2020-2100. Sama dengan kinerja-schemas.
 */
export const TahunSchema = z
  .string()
  .regex(/^\d{4}$/, 'Tahun harus 4 digit')
  .refine((v) => {
    const n = Number(v);
    return n >= 2020 && n <= 2100;
  }, 'Tahun harus di antara 2020-2100');

export const LevelEnum    = z.enum(['program','kegiatan','subkegiatan']);
export const JenisPkEnum  = z.enum(['MURNI','PERUBAHAN']);
export const StatusPkEnum = z.enum(['DRAFT','FINAL']);

/** Satuan target ("Orang", "%") — lebar kolom satuan di pk_sasaran & pk_dokumen_lampiran. */
const SatuanSchema = z.string().trim().max(PANJANG_SATUAN).optional().nullable();

// ─── Body schemas ───────────────────────────────────────────────────────────

/**
 * POST /api/perjanjian-kinerja/sasaran — save batch Master Sasaran.
 * Max 200 rows per batch (Master Sasaran typically <100 per tahun).
 */
export const SasaranBodySchema = z.object({
  tahun: TahunSchema,
  // Angkanya CERMIN `docs/schema-mysql.sql`, bukan pilihan sendiri — kalau kolomnya
  // dilebarkan lagi, daftar ini wajib ikut. Tiga kolom sasaran naik ke 500 mengikuti
  // `rencana_aksi.outcome_*` yang jadi sumber tombol Import Renaksi
  // (migration-pk-sasaran-lebar.sql); kolom target tetap 255 dan berisi angkanya saja,
  // satuannya kolom sendiri (migration-pk-satuan.sql).
  rows: z.array(z.object({
    program:                z.string().trim().min(1, 'Program wajib').max(500),
    indikator_program:      z.string().trim().max(500).optional().nullable(),
    target_program:         z.string().trim().max(255).optional().nullable(),
    satuan_program:         SatuanSchema,
    kegiatan:               z.string().trim().max(500).optional().nullable(),
    indikator_kegiatan:     z.string().trim().max(500).optional().nullable(),
    target_kegiatan:        z.string().trim().max(255).optional().nullable(),
    satuan_kegiatan:        SatuanSchema,
    subkegiatan:            z.string().trim().max(500).optional().nullable(),
    indikator_subkegiatan:  z.string().trim().max(500).optional().nullable(),
    target_subkegiatan:     z.string().trim().max(255).optional().nullable(),
    satuan_subkegiatan:     SatuanSchema,
    /** Tanpa = MANUAL (tab lama). RENAKSI = dari Import Renaksi / dialog Perbarui. */
    asal:                   z.enum(ASAL_MASTER).optional(),
  })).max(200, 'Maks 200 baris per batch'),
  /** Tabel kosong = MENGHAPUS Master Sasaran setahun. Hanya diterima bila dinyatakan sengaja (L87) —
   *  larik kosong saja (tab lama, galat klien) tetap ditolak. */
  kosongkan: z.literal(true).optional(),
}).refine(b => b.rows.length > 0 || b.kosongkan === true, {
  message: 'Minimal 1 baris — untuk mengosongkan Master Sasaran setahun, nyatakan lewat tombol Simpan (kosongkan)',
  path: ['rows'],
});

/**
 * POST /api/perjanjian-kinerja/program — save batch Master Program.
 */
export const ProgramBodySchema = z.object({
  tahun: TahunSchema,
  rows: z.array(z.object({
    program:     z.string().trim().min(1, 'Program wajib').max(255),
    kegiatan:    z.string().trim().max(255).optional().nullable(),
    subkegiatan: z.string().trim().max(255).optional().nullable(),
    level:       LevelEnum,
    asal:        z.enum(ASAL_MASTER).optional(),
  })).min(0).max(500, 'Maks 500 baris per batch'),
});

/**
 * POST /api/perjanjian-kinerja/pejabat — save batch Pejabat.
 */
export const PejabatBodySchema = z.object({
  tahun: TahunSchema,
  rows: z.array(z.object({
    unit_kerja: z.string().trim().min(1, 'Unit kerja wajib').max(255),
    nama:       z.string().trim().min(1, 'Nama wajib').max(255),
    jabatan:    z.string().trim().min(1, 'Jabatan wajib').max(255),
    pangkat:    z.string().trim().max(100).optional().nullable(),
    nip:        z.string().trim().max(50).optional().nullable(),
  })).min(0).max(100),
});

/**
 * POST /api/perjanjian-kinerja/dokumen — create dokumen PK.
 * Multi-step: header + lampiran[] + anggaran[] di-create dalam 1 transaction.
 */
/** Metadata keputusan "Buat otomatis" saat Simpan — hanya keterangan audit, bukan otorisasi. */
export const AsalBuatOtomatisSchema = z.object({
  unit: z.string().trim().max(255),
  mode: z.enum(['otomatis', 'manual', 'banyak']),
  blud: z.object({
    mode: z.string().trim().max(30).optional(),
    sumber: z.enum(['dpa', 'pergeseran']).nullable().optional(),
    versi: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  }).strict().optional(),
  entitas: z.array(z.string().trim().max(200)).max(100).optional(),
  ikut_perlu_dicek: z.array(z.number().int().positive()).max(100).optional(),
  dilewati: z.array(z.string().trim().max(200)).max(100).optional(),
  sidik_sumber: z.string().regex(/^[a-f0-9]{32}$/).optional(),
  pratinjau_pada: z.string().trim().max(64).optional(),
}).strict();

export const DokumenCreateBodySchema = z.object({
  tahun:            TahunSchema,
  tanggal_dokumen:  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal harus YYYY-MM-DD'),
  jenis_pk:         JenisPkEnum,
  // Pihak Pertama (bawahan)
  unit_pertama:     z.string().trim().min(1).max(255),
  nama_pertama:     z.string().trim().min(1).max(255),
  jabatan_pertama:  z.string().trim().min(1).max(255),
  pangkat_pertama:  z.string().trim().max(100).optional().nullable(),
  nip_pertama:      z.string().trim().max(50).optional().nullable(),
  // Pihak Kedua (atasan)
  unit_kedua:       z.string().trim().min(1).max(255),
  nama_kedua:       z.string().trim().min(1).max(255),
  jabatan_kedua:    z.string().trim().min(1).max(255),
  pangkat_kedua:    z.string().trim().max(100).optional().nullable(),
  nip_kedua:        z.string().trim().max(50).optional().nullable(),
  /** Metadata opsional dari Buat otomatis: dicatat sebagai audit saat Simpan berhasil. */
  asal_buat_otomatis: AsalBuatOtomatisSchema.optional(),
  /** Sidik sumber pratinjau yang diterapkan; bila data sumber berubah, Simpan menjadi 409 PK_DATA_BASI. */
  sidik_buat_otomatis: z.string().regex(/^[a-f0-9]{32}$/).optional(),
  konfirmasi_data_basi: z.boolean().optional(),
  // Lampiran (sasaran) — empat kolom sasaran 500, cermin pk_sasaran yang jadi sumbernya
  lampiran: z.array(z.object({
    unit_kerja:  z.string().trim().min(1).max(255),
    level:       LevelEnum,
    program:     z.string().trim().max(500).optional().nullable(),
    kegiatan:    z.string().trim().max(500).optional().nullable(),
    subkegiatan: z.string().trim().max(500).optional().nullable(),
    uraian:      z.string().trim().min(1).max(500),
    indikator:   z.string().trim().max(500).optional().nullable(),
    target:      z.string().trim().max(255).optional().nullable(),
    satuan:      SatuanSchema,
    /** Tautan indikator Renaksi (butir 19) — opsional, payload lama tersimpan NULL. */
    renaksi_id:  z.number().int().positive().nullable().optional(),
    urutan:      z.number().int().nonnegative().default(0),
  })).max(100, 'Maks 100 lampiran per dokumen'),
  // Anggaran
  anggaran: z.array(z.object({
    unit_kerja:            z.string().trim().min(1).max(255),
    level:                 LevelEnum,
    program:               z.string().trim().max(255).optional().nullable(),
    kegiatan:              z.string().trim().max(255).optional().nullable(),
    subkegiatan:           z.string().trim().max(255).optional().nullable(),
    uraian:                z.string().trim().min(1).max(255),
    keterangan_sumber:     z.string().trim().min(1).max(50),
    nominal:               z.number().nonnegative().max(1e15).default(0),
    urutan:                z.number().int().nonnegative().default(0),
    auto_filled_from_blud: z.boolean().default(false),
  })).max(200, 'Maks 200 anggaran per dokumen'),
});

/**
 * PATCH update — sama struktur dengan create, dipakai untuk replace pattern
 * (withTransaction DELETE lampiran/anggaran + bulkInsert baru — L7 BUG-C2).
 */
// I4: angka kunci WAJIB — opsional-dengan-cadangan persis perilaku lamanya (menimpa tanpa bertanya).
export const DokumenUpdateBodySchema = DokumenCreateBodySchema.extend({
  expected_version: z.number().int().min(0),
});

export const DokumenFinalizeBodySchema = z.object({
  expected_version: z.number().int().min(0),
});

/** I4: simpanan lain masuk sejak dokumen ini dibuka (PATCH & finalisasi). */
export const PESAN_VERSI_PK = 'Dokumen ini sudah diubah orang lain sejak Anda membukanya. Perubahan Anda BELUM tersimpan — muat ulang halaman untuk melihat versi terbaru, lalu ulangi perubahan Anda.';

// ─── Query schemas ──────────────────────────────────────────────────────────

export const PkQuerySchema = z.object({
  tahun:      TahunSchema.optional(),
  as_pertama: z.enum(['true','false']).optional(),
  status:     StatusPkEnum.optional(),
  jenis_pk:   JenisPkEnum.optional(),
});

// B6: tahun WAJIB, bukan opsional-dengan-cadangan — cadangan itu persis perilaku lamanya
// (rekap tahun apa pun yang kebetulan paling baru).
const TahunDokumen = z.string().regex(/^\d{4}$/, 'Tahun dokumen wajib (YYYY)').transform(Number);

/** GET blud-nominal?mode=versi — daftar versi DPA & Pergeseran tahun itu. */
export const BludVersiQuerySchema = z.object({ tahun: TahunDokumen });

/** GET perjanjian-kinerja/buat-otomatis — pratinjau isian form dari Renaksi + Master PJ. */
export const BuatOtomatisQuerySchema = z.object({
  tahun: TahunSchema,
  unit: z.string().trim().min(1, 'Unit kerja wajib').max(255),
  jenis_pk: JenisPkEnum,
  penerima_blud: z.string().trim().max(500).optional(),
  sumber_blud: z.enum(['dpa', 'pergeseran']).optional(),
  versi_blud: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Versi BLUD harus YYYY-MM-DD').optional(),
}).refine(q => !!q.sumber_blud === !!q.versi_blud, {
  message: 'Sumber dan versi BLUD harus diisi bersama',
});

/** GET perjanjian-kinerja/buat-otomatis/kesiapan — panel kesiapan semua unit (baca-saja). */
export const KesiapanQuerySchema = z.object({
  tahun: TahunSchema,
  jenis_pk: JenisPkEnum,
});

/** GET perjanjian-kinerja/buat-otomatis/banding-tahun-lalu — pembanding PK tahun sebelumnya. */
export const BandingTahunLaluQuerySchema = z.object({
  tahun: TahunSchema,
  unit: z.string().trim().min(1, 'Unit kerja wajib').max(255),
  jenis_pk: JenisPkEnum,
});

/** GET perjanjian-kinerja/buat-otomatis/kualitas-master — diagnostik Master Program/Sasaran. */
export const KualitasMasterQuerySchema = z.object({ tahun: TahunSchema });

/** POST perjanjian-kinerja/buat-otomatis/batal — batalkan DRAFT hasil Buat otomatis milik pembuat (boleh lintas batch_id). */
export const BatalBatchBodySchema = z.object({
  dokumen_ids: z.array(z.number().int().positive())
    .min(1, 'Pilih minimal 1 dokumen')
    .max(BATAS_UNIT_BATCH, `Maksimal ${BATAS_UNIT_BATCH} dokumen sekali batal`)
    .refine(ids => new Set(ids).size === ids.length, 'Dokumen tidak boleh ganda'),
});

/** POST perjanjian-kinerja/buat-otomatis — buat beberapa dokumen PK DRAFT sekaligus. */
export const BuatOtomatisBatchBodySchema = z.object({
  tahun: TahunSchema,
  tanggal_dokumen: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal harus YYYY-MM-DD'),
  jenis_pk: JenisPkEnum,
  units: z.array(z.string().trim().min(1, 'Unit kerja wajib').max(255))
    .min(1, 'Pilih minimal 1 unit')
    .max(BATAS_UNIT_BATCH, `Maksimal ${BATAS_UNIT_BATCH} unit sekali buat`)
    .refine(units => new Set(units).size === units.length, 'Unit tidak boleh ganda'),
});

/**
 * GET blud-nominal — nominal satu unit dari versi yang DIPILIH. Sumber & versi wajib: memilih
 * "yang terbaru" diam-diam di server = foto basi lewat pintu lain (layar menawarkan yang berlaku).
 */
export const BludNominalQuerySchema = z.object({
  unit: z.string().trim().min(1, 'Unit kerja wajib').max(255),
  tahun: TahunDokumen,
  sumber: z.enum(['dpa', 'pergeseran'], { message: 'Sumber wajib: dpa atau pergeseran' }),
  versi: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Versi wajib (YYYY-MM-DD)'),
});

/**
 * GET dokumen/[id]/download — Word atau PDF, dengan lampiran rincian BLUD per PJ bila sumber &
 * versinya dipilih (keduanya, atau tidak sama sekali). Konsep: docs/konsep/pk/CONCEPT-pk-lampiran-blud-pj.md.
 */
export const UnduhDokumenQuerySchema = z.object({
  format: z.enum(['word', 'pdf']).default('word'),
  sumber: z.enum(['dpa', 'pergeseran']).optional(),
  versi: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Versi harus YYYY-MM-DD').optional(),
}).refine(q => !!q.sumber === !!q.versi, { message: 'Sumber dan versi lampiran harus diisi bersama' });

/**
 * POST dokumen/bulk-download — banyak dokumen dalam satu ZIP. Batasnya dari
 * `lib/pk/unduh-massal.ts` supaya layar dan skema memakai angka yang sama.
 * Lampiran BLUD satu versi untuk seluruh batch → dokumennya wajib satu tahun (dijaga route).
 */
export const UnduhMassalBodySchema = z.object({
  ids: z.array(z.number().int().positive()).min(1, 'Pilih dulu dokumen yang mau diunduh')
    .max(BATAS_UNDUH_MASSAL, `Maksimal ${BATAS_UNDUH_MASSAL} dokumen sekali unduh`),
  format: z.enum(['word', 'pdf']).default('word'),
  sumber: z.enum(['dpa', 'pergeseran']).optional(),
  versi: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Versi harus YYYY-MM-DD').optional(),
}).refine(q => !!q.sumber === !!q.versi, { message: 'Sumber dan versi lampiran harus diisi bersama' })
  .refine(q => q.format !== 'pdf' || q.ids.length <= PERMINTAAN_PDF_MASSAL, {
    message: `PDF maksimal ${PERMINTAAN_PDF_MASSAL} dokumen per permintaan — LibreOffice mengubahnya satu per satu.`,
  });

/**
 * POST /api/perjanjian-kinerja/units — save Master Unit Kerja (admin only).
 *
 * Strategy: upsert pattern, tidak hard-delete (FK pejabat ON DELETE RESTRICT).
 *   - Row punya `id` → UPDATE existing (subset field: atasan/selectable/urutan/active)
 *   - Row tanpa `id` → INSERT new
 *   - "Hapus" via toggle `active=false` di UI
 * BludMapping: full replace per save (DELETE all + bulk INSERT).
 */
export const UnitKerjaBodySchema = z.object({
  units: z.array(z.object({
    id:                    z.number().int().positive().optional(),
    nama_unit:             z.string().trim().min(1, 'Nama unit wajib').max(255),
    level:                 LevelEnum,
    atasan_default:        z.string().trim().max(255).optional().nullable(),
    selectable_as_pertama: z.boolean(),
    urutan:                z.number().int().nonnegative().max(99999),
    active:                z.boolean(),
  })).min(1, 'Minimal 1 unit').max(100, 'Maks 100 unit per batch'),
  bludMapping: z.array(z.object({
    unit_pk:       z.string().trim().min(1).max(255),
    blud_pj_label: z.string().trim().min(1).max(255),
  })).max(500, 'Maks 500 mapping per batch').optional().default([]),
});

export type UnitKerjaBody = z.infer<typeof UnitKerjaBodySchema>;

// ─── Type exports ───────────────────────────────────────────────────────────

export type SasaranBody         = z.infer<typeof SasaranBodySchema>;
export type ProgramBody         = z.infer<typeof ProgramBodySchema>;
export type PejabatBody         = z.infer<typeof PejabatBodySchema>;
export type DokumenCreateBody   = z.infer<typeof DokumenCreateBodySchema>;
export type DokumenUpdateBody   = z.infer<typeof DokumenUpdateBodySchema>;
export type PkQuery             = z.infer<typeof PkQuerySchema>;
export type BludNominalQuery    = z.infer<typeof BludNominalQuerySchema>
export type BuatOtomatisQuery    = z.infer<typeof BuatOtomatisQuerySchema>;
export type BuatOtomatisBatch    = z.infer<typeof BuatOtomatisBatchBodySchema>;
