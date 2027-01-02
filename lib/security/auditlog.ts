import { sql } from '@/lib/data/db';
import { NextRequest } from 'next/server';
import { getClientIp } from '@/lib/security/ratelimit';

export type AuditEventType =
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'LOGIN_BLOCKED'
  | 'ACCOUNT_LOCKED'
  | 'LOGOUT'
  | 'SIGNUP'
  | 'SIGNUP_BLOCKED'
  // ─── Buku Besar Aset (BBA) ─────────────────────────────────────────
  | 'BBA_CREATE'
  | 'BBA_UPDATE'
  | 'BBA_REALISASI'
  | 'BBA_IMPORT_USULAN'
  | 'BBA_DELETE'
  | 'BBA_KATEGORI_ADD'
  | 'BBA_KATEGORI_UPDATE'
  | 'BBA_KATEGORI_DELETE'
  | 'BBA_BUKTI_ADD'
  | 'BBA_BUKTI_DELETE'
  | 'BBA_BARANG_ADD'
  | 'BBA_BARANG_UPDATE'
  | 'BBA_BARANG_DELETE'
  | 'BBA_BARANG_GABUNG'
  | 'BBA_BARANG_TAUTKAN'
  | 'BBA_LOKASI_ADD'
  | 'BBA_LOKASI_UPDATE'
  | 'BBA_LOKASI_DELETE'
  | 'BBA_EKSISTING_SAVE'
  | 'BBA_EKSISTING_DELETE'
  | 'BBA_ASET_IMPOR'
  | 'BBA_ASET_UBAH'
  | 'BBA_ASET_UNDUH'
  | 'BBA_ASET_KONDISI'
  | 'BBA_ASET_PINDAH'
  | 'BBA_RENCANA_ANGGARAN'
  | 'BBA_RENCANA_SALIN'
  | 'BBA_PENERIMAAN_CATAT'
  | 'BBA_PENERIMAAN_HAPUS'
  | 'BBA_ASET_TEMPATKAN'
  | 'BBA_ASET_REGISTER'
  | 'BBA_ASET_HAPUS'
  | 'BBA_ASET_REHAB'
  | 'BBA_ASET_BATAL_TEMPATKAN'
  | 'BBA_ASET_BATAL_HAPUS'
  | 'BBA_ASET_GABUNG'
  | 'BBA_ASET_HAPUS_PERMANEN'
  | 'BBA_RENCANA_HAPUS_BERANTAI'
  | 'BBA_PENAWARAN_SIMPAN'
  | 'BBA_PENAWARAN_HAPUS'
  | 'BBA_PENAWARAN_IMPOR'
  | 'BBA_MASTER_IMPOR'
  | 'BBA_MASTER_KOSONGKAN'
  | 'BBA_UNDUH'
  | 'BBA_DRIVE_KIRIM'
  | 'BBA_DRIVE_BALIK'
  | 'BBA_PENGATURAN'
  // ─── LKJIP ─────────────────────────────────────────────────────────
  | 'LKJIP_CREATE'
  | 'LKJIP_IMPOR_WORD'
  | 'LKJIP_UPDATE'
  | 'LKJIP_DELETE'
  // Penolakan hapus dokumen FINAL dulu lenyap tanpa baris: route langsung 400 sebelum
  // writeAuditLog. Padahal justru itu pertanyaan auditor — siapa mencoba menghapus
  // dokumen terkunci, kapan, dan syarat mana yang gagal.
  | 'LKJIP_DELETE_DITOLAK'
  | 'LKJIP_FINALIZE'
  | 'LKJIP_GENERATE'
  | 'LKJIP_PRATINJAU'
  | 'LKJIP_DRIVE_ARCHIVE'
  | 'LKJIP_VERSI_SAVE'
  | 'LKJIP_VERSI_RESTORE'
  | 'LKJIP_SECTION_ADD'
  | 'LKJIP_SECTION_RENAME'
  | 'LKJIP_SECTION_MOVE'
  | 'LKJIP_SECTION_DELETE'
  | 'LKJIP_BLOCK_ADD'
  | 'LKJIP_BLOCK_UPDATE'
  | 'LKJIP_BLOCK_DELETE'
  | 'LKJIP_GANTI_TEKS'
  // ─── IKI (Indikator Kinerja Individu) ──────────────────────────────
  | 'IKI_CREATE'
  | 'IKI_UPDATE'
  | 'IKI_DELETE'
  | 'IKI_FINALIZE'
  | 'IKI_UNFINALIZE'
  | 'IKI_IMPORT_RENAKSI'
  | 'IKI_IMPORT_ATASAN'
  | 'IKI_IMPORT_EXCEL'        // POST /api/iki/import-excel (preview parse file — bulk PII)
  | 'IKI_DOWNLOAD'
  | 'IKI_RESTORE_VERSI'
  | 'PASSWORD_RESET'
  | 'SESSION_EXPIRED'
  | 'BROADCAST'
  | 'PEMELIHARAAN_KELUAR'     // /api/admin/pemeliharaan — kirim / batalkan / buka login
  | 'CRON_JEDA'               // Tahap 9 — tugas terjadwal dijeda / dilanjutkan dari tab Tugas terjadwal
  | 'AUDIT_LOG_UNDUH'         // Pusat Kendali J1 — Jejak Audit diunduh sebagai Excel (saringan di detail)
  | 'PEMELIHARAAN_BEKU'       // Pusat Kendali Tahap 8 — hentikan penyimpanan: kirim/buka (SA) + mulai/selesai (SISTEM)
  | 'DRIVE_UJI'               // /api/admin/drive aksi=uji — tulis/baca/hapus probe per tujuan + baca berkas lama
  | 'DRIVE_FOLDER_UBAH'       // /api/admin/drive aksi=atur_induk — folder induk Drive diisi/dikosongkan
  | 'DRIVE_ARSIP_RAPIKAN'     // cron /api/cron/drive-arsip — lampiran dipindah ke folder per catatan (tidak pernah menghapus)
  | 'DRIVE_LAPORAN_KIRIM'     // cron /api/cron/drive-laporan & tombol Kirim sekarang — laporan modul disalin ke Drive
  | 'DRIVE_LAPORAN_ATUR'      // Admin Panel — sakelar laporan modul di Drive dinyalakan/dimatikan
  | 'BRUTE_FORCE'
  // ─── E-Anggaran ─────────────────────────────────────────────────────────────
  | 'KINERJA_SAVE_MASTER'
  | 'KINERJA_DELETE_MASTER'
  | 'KINERJA_MASTER_INIT_RENAKSI'
  | 'KINERJA_MASTER_SELARAS_RENAKSI'  // dialog Perbarui dari Rencana Aksi: tanda asal entri Master
  | 'KINERJA_SAVE_REKENING'
  | 'KINERJA_SAVE_KELOMPOK_REKENING'  // tambah/ubah/hapus kelompok rekening belanja (per tahun + sumber)
  | 'KINERJA_IMPORT_REKENING'    // POST /api/kinerja/rekening/import (baca berkas, tidak menulis)
  | 'KINERJA_IMPORT_MASTER'      // POST /api/kinerja/master/import (baca berkas, tidak menulis)
  | 'KINERJA_IMPORT_RKO'         // POST /api/kinerja/ssk/import (baca berkas, tidak menulis)
  | 'KINERJA_SAVE_SSK'
  | 'KINERJA_SAVE_REALISASI'
  | 'KINERJA_SAVE_NOMEN'
  | 'KINERJA_RIWAYAT_PULIHKAN'     // GET /api/kinerja/riwayat-simpan?id=
  | 'KINERJA_SAVE_REALISASI_MAP'  // POST /api/kinerja/realisasi/import (save-map) — peta keterangan Excel→SSK
  | 'KINERJA_SAVE_PENDAPATAN'
  | 'KINERJA_SAVE_CRR'
  // Refactor Versi (docs/lain/KINERJA_VERSI_REFACTOR.md):
  | 'KINERJA_VERSI_CREATED'    // POST /api/kinerja/ssk/perubahan — buat PERUBAHAN-n + lock previous
  | 'KINERJA_VERSI_LOCKED'     // (reserved) manual lock versi
  | 'KINERJA_VERSI_SWITCH'     // (reserved) UI switch versi aktif — telemetry-grade
  | 'KINERJA_DATA_RESET'       // POST /api/kinerja/reset — destructive bulk delete (SUPER_ADMIN only)
  | 'KINERJA_TUTUP_BULAN'      // POST /api/kinerja/realisasi/tutup-bulan aksi=TUTUP — angka bulan itu dikunci
  | 'KINERJA_BUKA_BULAN'       // POST /api/kinerja/realisasi/tutup-bulan aksi=BUKA
  | 'KINERJA_SUMBER_TAMBAH'    // POST /api/kinerja/sumber — tambah sumber E-Anggaran
  | 'KINERJA_SUMBER_UBAH'      // PATCH /api/kinerja/sumber/[kode] — ubah nama/warna/urut/aktif
  | 'KINERJA_SUMBER_HAPUS'     // DELETE /api/kinerja/sumber/[kode] — hanya bila belum punya data
  // ─── Usulan ───────────────────────────────────────────────────────────────
  | 'TELAAH_USULAN'
  | 'REVIEW_BIDANG'
  | 'PUTUSAN_KASUBAG'
  | 'PUTUSAN_KABAG'
  | 'PUTUSAN_BULK'
  | 'USULAN_CREATE'
  | 'USULAN_UPDATE'
  | 'USULAN_DELETE'
  | 'USULAN_CANCEL'
  // ─── Rima data-aware (CONCEPT-rima-v3, F6a) ────────────────────────────────
  | 'RIMA_QUERY'             // GET /api/rima/query — Rima baca data (permukaan akses, terjejak)
  | 'RIMA_QUERY_ABUSE'       // GET /api/rima/query — burst/cap-harian terlampaui (G26 anti-scraping, throttled 1×/menit)
  | 'RIMA_LABEL'             // PATCH /api/rima/feedback — admin melabeli/mengabaikan pertanyaan (RAL-3 workbench)
  | 'RIMA_LAMPIR'            // POST /api/rima/lampir — Rima parse Excel lampiran user (permukaan akses-data, terjejak)
  // ─── Admin & Auth ─────────────────────────────────────────────────────────
  | 'USER_CREATE'
  | 'USER_UPDATE'
  | 'USER_DELETE'
  // ─── C6 (Tahap 5): wewenang punya jenisnya sendiri ────────────────────────
  // `USER_UPDATE` menampung SEMUANYA — ganti peran, beri akses, cabut akses, reset
  // kata sandi, nonaktifkan. Akibatnya pertanyaan "siapa memberi akses BLUD ke siapa
  // bulan lalu" hanya bisa dijawab dengan membaca kolom `detail` satu per satu, dan
  // penyaring jenis di Jejak Audit tidak menolong sama sekali. Tiga jenis di bawah
  // memisahkan yang paling sering ditanyakan auditor. `USER_UPDATE` TETAP ADA dan
  // tetap dipakai jalur lama — mengganti nama jenis peristiwa yang sudah tertulis di
  // ribuan baris audit akan membuat riwayatnya berlubang.
  | 'ACCESS_GRANT'          // pintu modul dibuka untuk seseorang
  | 'ACCESS_REVOKE'         // pintu modul ditutup untuk seseorang
  | 'ROLE_CHANGE'           // peran diganti (kuota, probation, perkecualian menu ikut)
  // ─── P4 (Tahap 11): permintaan akses mandiri ──────────────────────────────
  // Jenisnya sendiri, bukan ditumpangkan ke ACCESS_GRANT. Pertanyaan "siapa yang
  // pernah MEMINTA apa" berbeda dari "siapa yang DIBERI apa", dan yang kedua tidak
  // pernah bisa menjawab yang pertama — permintaan yang ditolak tidak melahirkan satu
  // pun baris ACCESS_GRANT, jadi ia lenyap tanpa jejak kalau tidak punya jenis sendiri.
  | 'ACCESS_REQUEST'          // pemohon menekan "Minta akses" di /menu
  | 'ACCESS_REQUEST_APPROVED' // permintaan terjawab: pintunya terbuka lewat Simpan Pusat Akses
  | 'ACCESS_REQUEST_REJECTED' // SUPER_ADMIN menolak, beserta sebabnya
  | 'USER_ARCHIVE'          // T-12: nonaktif permanen + deleted_at, PII menunggu retensi
  | 'PASSWORD_CHANGE'
  | 'EMAIL_VERIFIED'
  | 'CONFIG_UPDATE'
  | 'FILE_UPLOAD'
  | 'FILE_DOWNLOAD'
  | 'FILE_DOWNLOAD_DENIED'
  // SDL-Audit v1.1 Phase 1
  | 'RESEND_VERIFY'         // POST /api/auth/resend-verification (success path)
  | 'RESEND_VERIFY_BLOCKED' // POST /api/auth/resend-verification (account not eligible — collapsed branch)
  | 'USULAN_EXPORT'         // POST /api/usulan/export (bulk PII access — UU PDP Pasal 39)
  // SDL-Audit v1.1 Phase 3
  | 'CRON_PURGE_RETENTION'  // POST /api/cron/purge-retention (SDL-L5, UU PDP Pasal 16)
  // ─── BLUD (Tahap 11) ──────────────────────────────────────────────────────
  | 'BLUD_SAVE_DPA'
  | 'BLUD_SAVE_PERGESERAN'
  | 'BLUD_INJECT_DPA'
  | 'BLUD_SAVE_MASTER_AKUN'
  | 'BLUD_SAVE_KODE_BESAR'
  | 'BLUD_SAVE_PENANGGUNG_JAWAB'
  | 'BLUD_SAVE_REKAP_PK'
  | 'BLUD_DPA_IMPORT_PREVIEW'  // POST /api/blud/dpa/import?step=preview (parse berkas, tanpa tulis)
  | 'BLUD_DPA_IMPORT_COMMIT'   // POST /api/blud/dpa/import?step=commit (tulis satu versi penuh)
  // Audit BLUD v1.2 (B-NEW-2): track view + export untuk modul keuangan sensitif
  | 'BLUD_VIEW_DPA'         // GET /api/blud/dpa (data spesifik versi)
  | 'BLUD_IMPORT_USULAN_VIEW' // GET /api/blud/dpa/import-usulan (modal import)
  | 'BLUD_VIEW_PERGESERAN'  // GET /api/blud/pergeseran (data spesifik versi)
  | 'BLUD_EXPORT_PDF'       // Client trigger PDF download
  | 'BLUD_EXPORT_XLSX'      // Client trigger Excel download
  // Pengaturan BLUD (2026-05-21): hapus versi DPA / Pergeseran via menu Pengaturan
  | 'BLUD_DELETE_DPA_VERSI'         // DELETE /api/blud/dpa?versi=YYYY-MM-DD
  | 'BLUD_DELETE_PERGESERAN_VERSI'  // DELETE /api/blud/pergeseran?versi=YYYY-MM-DD
  // Riwayat simpan per jam (2026-08-26): isi snapshot diambil untuk dipulihkan.
  // Simpan sesudahnya tetap tercatat sendiri lewat BLUD_SAVE_*.
  | 'BLUD_RIWAYAT_PULIHKAN'         // GET /api/blud/riwayat-simpan?id=
  | 'BLUD_CADANGAN_JSON'            // cadangan foto per-simpan -> Google Drive
  // Sentinel PJ (2026-05-22): konflik PJ ancestor↔descendant terdeteksi saat save DPA
  | 'BLUD_PJ_CHAIN_CONFLICT'        // POST /api/blud/dpa, log only (tidak block)
  // RIMA F1 (G8): user simpan dgn temuan Sentinel diabaikan/aktif — jejak "sudah diperingatkan"
  | 'BLUD_SENTINEL_ACK'             // POST /api/blud/dpa + /api/blud/pergeseran, log only
  // Realisasi / Buku Kas (CONCEPT-blud-realisasi Fase 2) — jejak uang, wajib lengkap
  | 'BLUD_REALISASI_TX_CREATE'      // POST /api/blud/realisasi/tx
  | 'BLUD_REALISASI_TX_UPDATE'      // PATCH /api/blud/realisasi/tx
  | 'BLUD_REALISASI_TX_DELETE'      // DELETE /api/blud/realisasi/tx?id=
  // §4.3: pagu diturunkan di bawah realisasi yang sudah terjadi, atas keputusan
  // sadar pemegang izin DPA. Alasannya wajib dan ikut tercatat di sini.
  | 'BLUD_PAGU_DIBAWAH_REALISASI'   // POST /api/blud/pergeseran (turunkan_paksa)
  // Permintaan pergeseran / rekening baru dari bendahara (§4.1, §4.2)
  | 'BLUD_PERMINTAAN_CREATE'        // POST /api/blud/realisasi/permintaan
  | 'BLUD_PERMINTAAN_TOLAK'         // PATCH /api/blud/realisasi/permintaan
  | 'BLUD_PERMINTAAN_SELESAI'       // otomatis setelah Pergeseran memenuhi permintaan
  // Tutup Kas (§4.5, §4.7) — menutup & membuka bulan wajib berjejak: yang ditutup
  // adalah dokumen bertanda tangan, dan membukanya kembali mengubah angka resmi.
  | 'BLUD_PERIODE_TUTUP'            // POST /api/blud/realisasi/periode (tutup=true)
  | 'BLUD_PERIODE_BUKA'             // DELETE /api/blud/realisasi/periode (SUPER_ADMIN)
  | 'BLUD_SALDO_AWAL_SET'           // POST /api/blud/realisasi/saldo-awal (R3) — mencatat lama → baru
  | 'BLUD_PEJABAT_SIMPAN'           // POST /api/blud/pejabat
  | 'BLUD_SPJ_UNDUH'                // GET /api/blud/realisasi/export
  | 'BLUD_GU_SIMPAN'                // POST /api/blud/realisasi/gu
  // Bukti Setor (CONCEPT-blud-bukti-setor) — dokumen yang dirakit, sebagian
  // barisnya boleh diketik lepas; justru karena itu jejaknya wajib lengkap.
  | 'BLUD_BUKTI_SETOR_CREATE'       // POST /api/blud/bukti-setor (tanpa id)
  | 'BLUD_BUKTI_SETOR_UPDATE'       // POST /api/blud/bukti-setor (dengan id)
  | 'BLUD_BUKTI_SETOR_DELETE'       // DELETE /api/blud/bukti-setor?id=
  // ─── Perjanjian Kinerja (Sprint 1, 2026-05-23) ────────────────────────────
  | 'PK_SAVE_SASARAN'         // POST /api/perjanjian-kinerja/sasaran
  | 'PK_SAVE_PROGRAM'         // POST /api/perjanjian-kinerja/program
  | 'PK_IMPORT_PROGRAM'       // GET /api/perjanjian-kinerja/program/import-renaksi (read-only, log saat dipanggil)
  | 'PK_IMPORT_RENAKSI_FETCH' // GET /api/perjanjian-kinerja/sasaran/import-renaksi (read-only, log saat fetch)
  | 'PK_SAVE_PEJABAT'         // POST /api/perjanjian-kinerja/pejabat
  | 'PK_SAVE_UNIT_KERJA'      // POST /api/perjanjian-kinerja/unit-kerja (admin)
  | 'PK_DOKUMEN_CREATE'       // POST /api/perjanjian-kinerja/dokumen
  | 'PK_DOKUMEN_UPDATE'       // PATCH /api/perjanjian-kinerja/dokumen/[id]
  | 'PK_DOKUMEN_DELETE'       // DELETE /api/perjanjian-kinerja/dokumen/[id]
  | 'PK_DOKUMEN_FINALIZE'     // POST /api/perjanjian-kinerja/dokumen/[id]/finalize
  | 'PK_DOKUMEN_GENERATE'     // sub-event finalize — generate Word docx
  | 'PK_DOKUMEN_SALIN_DRAFT'  // POST /api/perjanjian-kinerja/dokumen/[id]/salin-draft
  | 'PK_DOKUMEN_DOWNLOAD'     // GET /api/perjanjian-kinerja/dokumen/[id]/download
  | 'PK_VIEW_LIST'            // GET /api/perjanjian-kinerja/dokumen (bulk PII — UU PDP Pasal 39)
  | 'PK_IMPORT_PEJABAT'       // POST /api/perjanjian-kinerja/pejabat/import (preview parse file — bulk PII)
  | 'PK_EXPORT_PEJABAT'       // GET  /api/perjanjian-kinerja/pejabat/export (berkas xlsx/docx — bulk PII keluar aplikasi)
  | 'PK_EXPORT_UNIT_KERJA'    // GET  /api/perjanjian-kinerja/units/export (berkas xlsx Master Unit Kerja)
  | 'PK_BUAT_OTOMATIS_PREVIEW' // GET /api/perjanjian-kinerja/buat-otomatis (pratinjau isian form, read-only)
  | 'PK_BUAT_OTOMATIS_BATCH'   // POST /api/perjanjian-kinerja/buat-otomatis (buat banyak dokumen PK DRAFT)
  | 'PK_BUAT_OTOMATIS_KESIAPAN' // GET /api/perjanjian-kinerja/buat-otomatis/kesiapan (panel kesiapan unit, read-only)
  | 'PK_BUAT_OTOMATIS_SIMPAN' // POST/PATCH dokumen PK yang berasal dari Buat otomatis (metadata keputusan)
  | 'PK_BUAT_OTOMATIS_BATAL'  // POST /api/perjanjian-kinerja/buat-otomatis/batal (batalkan DRAFT hasil Buat otomatis)
  // ─── Rencana Aksi (modul baru) ────────────────────────────────────────────
  | 'RA_UPSERT'               // POST /api/rencana-aksi
  | 'RA_DELETE'               // DELETE /api/rencana-aksi
  | 'RA_UPDATE_QUARTER'       // PATCH /api/rencana-aksi/quarter
  | 'RA_UPDATE_BULAN_REALISASI' // PATCH /api/rencana-aksi (action=bulan-realisasi)
  | 'RA_UPDATE_TARGETS'       // PATCH /api/rencana-aksi/targets
  | 'RA_UPDATE_JENIS'         // PATCH /api/rencana-aksi/jenis
  | 'RA_RESET_REALISASI'      // POST /api/rencana-aksi/reset-realisasi (destructive — kode 4-digit)
  | 'RA_DUPLIKASI_TAHUN'      // POST /api/rencana-aksi/duplikasi (salin struktur+target ke tahun kosong)
  | 'RA_KUNCI_PERIODE'        // POST /api/rencana-aksi/lock (kunci/buka realisasi periode)
  | 'RA_PAGU_PERUBAHAN'       // POST /api/rencana-aksi/pagu-perubahan (mulai/batal babak Pagu Perubahan)
  | 'RA_RAB_SIMPAN'           // POST/PUT /api/rencana-aksi/rab (buat & simpan dokumen RAB sub kegiatan)
  | 'RA_RAB_HAPUS'            // DELETE /api/rencana-aksi/rab
  | 'RA_RAB_IMPOR'            // POST /api/rencana-aksi/rab/impor (membaca berkas ke form; tidak menulis data)
  | 'RA_RAB_FINAL'            // POST /api/rencana-aksi/rab/final (DRAFT → FINAL)
  | 'RA_RAB_BUKA'             // DELETE /api/rencana-aksi/rab/final (FINAL → DRAFT, khusus Admin, beralasan)
  | 'PAGU_RENAKSI_DITEMBUS'   // simpanan RKO/Rekening/Renaksi yang melampaui pagu Rencana Aksi, diteruskan dengan alasan
  | 'RA_IMPORT_PREVIEW'       // POST /api/rencana-aksi/import?step=preview (parse file, tanpa tulis)
  | 'RA_IMPORT_COMMIT'        // POST /api/rencana-aksi/import?step=commit (tulis hasil preview)
  | 'RA_EXPORT_PDF'           // GET /api/rencana-aksi/export?format=pdf
  | 'RA_EXPORT_XLSX'          // GET /api/rencana-aksi/export?format=excel
  | 'RA_TAUTAN_INDUK'         // POST /api/rencana-aksi/tautan-induk (isi tautan induk borongan)
  | 'RA_SAVE_PJ'              // POST /api/renaksi/pj (simpan Master PJ global)
  | 'RA_IMPORT_PJ_PREVIEW'    // POST /api/renaksi/pj/import (pratinjau impor Master PJ, read-only)
  // ─── Role Promotion Ladder (migration 037) ────────────────────────────────
  // Konsep: docs/session/ROLE_PROMOTION_CONCEPT.md §3 (5 layer security)
  | 'PROMOTION_REQUEST_SUBMIT'        // POST /api/auth/promotion/submit (success path)
  | 'PROMOTION_BAD_PASSWORD'          // L1 fail — re-auth password salah
  | 'PROMOTION_BAD_SECRET'            // L2 fail — secret code salah
  | 'PROMOTION_TURNSTILE_FAIL'        // L3 fail — Turnstile reject
  | 'PROMOTION_LOCKED'                // L4 — counter mencapai PROMOTION_MAX_ATTEMPTS
  | 'PROMOTION_LOCK_RESET'            // SA reset lock manual via Admin Panel
  | 'PROMOTION_APPROVED'              // L5 — SA klik Approve (status PENDING→COOLDOWN)
  | 'PROMOTION_REJECTED'              // SA klik Reject (status PENDING→REJECTED)
  | 'PROMOTION_EXPIRED'               // Cron — PENDING > 48 jam → EXPIRED
  | 'PROMOTION_CANCELLED'             // Requester self-cancel atau SA cancel-cooldown
  | 'PROMOTION_COMPLETED'             // Cron — COOLDOWN window lewat → role aktif + probation
  | 'PROMOTION_BOOTSTRAP_SUPER_ADMIN' // Bootstrap branch ADMIN→SA (no SA aktif, single-use)
  | 'PROMOTION_PROBATION_REVOKED'     // SA revoke probation (rollback to from_role)
  | 'PROMOTION_RECOVERY_USED'         // CLI scripts/promotion-recovery.js success (single-use break-glass)
  | 'PROMOTION_RECOVERY_DENIED'       // CLI recovery dengan secret salah / used / target invalid
  // ─── Penjaga (Pusat Kendali Tahap 7) ─────────────────────────────────────
  | 'PENJAGA_ATURAN_UBAH'             // ambang/jendela/masa tenang aturan pantau diubah (lama → baru, §5.2)
  | 'PENJAGA_INSIDEN_UBAH'            // status dugaan diubah SA (Periksa/Selesai/Abaikan + alasan)
  | 'PENJAGA_TINDAKAN'                 // Penjaga Responsif: tindakan otomatis direncanakan/diambil (SISTEM)
  | 'PENJAGA_TINDAKAN_DICABUT'         // tindakan Penjaga Responsif dicabut Super Admin
  // ─── Blokir IP ────────────────────────────────────────────────────────────
  | 'IP_DIBLOKIR'                     // otomatis (ambang gagal login) atau manual dari Admin Panel
  | 'IP_BLOKIR_DICABUT'               // blokir dicabut SA
  // ─── Gerbang Super Admin & IP server ───────────────────────────────────────
  | 'ADMIN_PASSPHRASE_SET'            // passphrase Super Admin dibuat / diganti
  | 'ADMIN_BUKA_KUNCI'                // passphrase benar — Admin Panel terbuka untuk sesi ini
  | 'ADMIN_PASSPHRASE_DITOLAK'        // passphrase salah (satu percobaan)
  | 'ADMIN_PASSPHRASE_DIKUNCI'        // salah 5× — passphrase dibekukan berlipat
  | 'IP_SERVER_BERUBAH';              // tombol Cek IP menemukan alamat publik server yang baru

/**
 * Sudah ketahuan bahwa basis data ini belum menjalankan
 * `migration-audit-target-user.sql`? Ditandai SEKALI, lalu jalur cadangan dipakai
 * langsung — kalau tidak, tiap penulisan audit membayar satu percobaan gagal.
 *
 * Kenapa ada jalur cadangan sama sekali. `writeAuditLog` sengaja **gagal diam-diam**
 * (try/catch, dan itu memang aturannya — audit tidak boleh menjatuhkan aksi yang
 * dijejaknya). Konsekuensinya: pada basis data yang kodenya sudah di-deploy tapi
 * migrasinya belum dijalankan, SELURUH jejak audit berhenti tertulis tanpa satu gejala
 * pun. Bukan satu kolom yang hilang — semuanya.
 *
 * Jadi urutannya dibalik: kolom baru yang dikorbankan, bukan seluruh barisnya. Garis
 * waktu per orang kosong untuk periode itu, dan konsolnya menyebut nama berkas migrasi
 * yang harus dijalankan. Begitu migrasinya jalan, jalur ini tidak pernah dipakai lagi.
 *
 * Ini BUKAN izin untuk melewatkan migrasinya — §17.3 aturan 4 tetap berlaku: migrasi
 * dijalankan sebagai langkah tersendiri sebelum kodenya di-deploy.
 */
let kolomTargetHilangSampai = 0;

/**
 * Penandanya KEDALUWARSA, bukan menyala selamanya — dan itu ketahuan saat diuji, bukan
 * saat dirancang.
 *
 * Versi pertamanya `boolean` sekali-nyala. Akibatnya: proses yang sempat menulis audit
 * SEBELUM migrasinya dijalankan akan memakai jalur cadangan **sampai ia di-restart**,
 * jadi kolom sasarannya tetap kosong walau migrasinya sudah jalan sejam yang lalu.
 * Terbukti langsung — migrasi dijalankan, peran diubah lewat layar, dan barisnya tetap
 * `target_user_id = NULL` karena dua LOGIN_SUCCESS sebelum migrasi sudah menyalakan
 * penandanya.
 *
 * "Restart dulu" bisa saja ditulis di catatan rilis, tapi catatan rilis tidak menjaga
 * apa pun. Lima menit adalah biaya terburuknya: satu INSERT gagal tiap lima menit
 * selama migrasinya memang belum jalan — dan nol sesudah ia jalan.
 */
const JEDA_COBA_LAGI_MS = 5 * 60_000;

/** ER_BAD_FIELD_ERROR (1054) — satu-satunya galat yang boleh memicu jalur cadangan. */
function kolomBelumAda(e: unknown): boolean {
  return typeof e === 'object' && e !== null
    && (e as { code?: string; errno?: number }).code === 'ER_BAD_FIELD_ERROR'
    && String((e as { message?: string }).message ?? '').includes('target_user_id');
}

export async function writeAuditLog(params: {
  req:        NextRequest;
  eventType:  AuditEventType;
  /** PELAKU. */
  userId?:    number;
  username?:  string;
  /**
   * SASARAN — siapa yang dikenai (T-15, Tahap 7 / P8 lapis 1).
   *
   * `userId` menjawab "siapa yang melakukan"; kolom ini menjawab "kepada siapa". Tanpa
   * ia, pertanyaan yang paling sering ditanyakan saat ada masalah — "akses Sari pernah
   * diubah siapa dan kapan?" — cuma bisa dicari lewat `detail LIKE '%id=12%'`, yang
   * ikut cocok dengan id=120, id=123, id=127.
   *
   * Dibiarkan kosong untuk peristiwa yang memang tidak mengenai orang tertentu; itu
   * jawaban yang benar, bukan data yang hilang.
   */
  targetUserId?: number;
  detail?:    string;
}): Promise<void> {
  try {
    const ip         = getClientIp(params.req);
    const userAgent  = (params.req.headers.get('user-agent') ?? '').slice(0, 250);
    if (Date.now() >= kolomTargetHilangSampai) {
      try {
        await sql`
          INSERT INTO audit_log (user_id, username, event_type, ip_address, user_agent, detail, target_user_id)
          VALUES (
            ${params.userId  ?? null},
            ${params.username ?? null},
            ${params.eventType},
            ${ip},
            ${userAgent},
            ${params.detail ?? null},
            ${params.targetUserId ?? null}
          )
        `;
        return;
      } catch (e) {
        if (!kolomBelumAda(e)) throw e;
        kolomTargetHilangSampai = Date.now() + JEDA_COBA_LAGI_MS;
        console.error(
          '[writeAuditLog] Kolom `audit_log.target_user_id` belum ada. '
          + 'Jalankan docs/migrations/migration-audit-target-user.sql di basis data ini. '
          + 'Sementara itu jejak audit tetap ditulis TANPA kolom sasaran — '
          + 'garis waktu per orang akan kosong untuk periode ini.',
        );
      }
    }
    // Jalur cadangan: bentuk INSERT sebelum Tahap 7.
    await sql`
      INSERT INTO audit_log (user_id, username, event_type, ip_address, user_agent, detail)
      VALUES (
        ${params.userId  ?? null},
        ${params.username ?? null},
        ${params.eventType},
        ${ip},
        ${userAgent},
        ${params.detail ?? null}
      )
    `;
  } catch (e) {
    console.error('[writeAuditLog error]', e);
  }
}

/** Jejak audit untuk tindakan mesin tanpa permintaan HTTP (mis. blokir IP otomatis dari login/cron). */
export async function writeAuditLogSistem(params: {
  eventType: AuditEventType;
  ip?:       string | null;
  detail?:   string;
}): Promise<void> {
  try {
    await sql`
      INSERT INTO audit_log (username, event_type, ip_address, user_agent, detail)
      VALUES ('SISTEM', ${params.eventType}, ${params.ip ?? null}, 'sistem', ${params.detail ?? null})
    `;
  } catch (e) {
    console.error('[writeAuditLogSistem error]', e);
  }
}
