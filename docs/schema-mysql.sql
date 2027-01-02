-- ═══════════════════════════════════════════════════════════════════════════
-- PRIMA — Database Schema Lengkap (MySQL 8.0.13+)
-- Mencakup: Usulan Kebutuhan + E-Anggaran + Security
-- Copy-paste langsung ke HeidiSQL / MySQL Workbench untuk DB baru
-- ═══════════════════════════════════════════════════════════════════════════

-- Nama database TIDAK di-hardcode: pilih/buat database dulu di client
-- (HeidiSQL: klik database target → Run SQL file), lalu jalankan file ini.
-- App connect ke database sesuai MYSQL_DATABASE di .env.local (lib/data/db.ts).
-- Aktifkan 2 baris di bawah HANYA kalau mau instalasi default cepat bernama prima_db.
-- CREATE DATABASE IF NOT EXISTS prima_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
-- USE prima_db;

-- ─── USERS ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id                  INT             NOT NULL AUTO_INCREMENT PRIMARY KEY,
  username            VARCHAR(50)     NOT NULL UNIQUE,
  email               VARCHAR(100)    NULL DEFAULT NULL UNIQUE,  -- opsional sejak migration-users-email-opsional.sql; yang diisi tetap unik
  password_hash       VARCHAR(255)    NOT NULL,
  nama_lengkap        VARCHAR(100)    DEFAULT NULL,
  role                VARCHAR(50)     NOT NULL DEFAULT 'UMUM',
  status              VARCHAR(20)     NOT NULL DEFAULT 'MENUNGGU',
  email_verified      TINYINT(1)      NOT NULL DEFAULT 0,
  email_verify_token  VARCHAR(255)    DEFAULT NULL,
  email_verify_expiry DATETIME        DEFAULT NULL,
  reset_token         VARCHAR(255)    DEFAULT NULL,
  reset_token_expiry  DATETIME        DEFAULT NULL,
  failed_attempts     INT             NOT NULL DEFAULT 0,
  locked_until        DATETIME        DEFAULT NULL,
  last_login          DATETIME        DEFAULT NULL,
  app_access          JSON            DEFAULT NULL,
  theme_preference    ENUM('dark','light') NOT NULL DEFAULT 'dark',
  -- ─── Role Promotion Ladder (migration 037) ─────────────────────────────────
  promotion_locked_until  DATETIME    DEFAULT NULL,         -- L4 lock window (24 jam default)
  promotion_failed_count  INT         NOT NULL DEFAULT 0,   -- counter attempt salah
  promotion_failed_at     DATETIME    DEFAULT NULL,         -- last failed attempt
  probationary_until      DATETIME    DEFAULT NULL,         -- 7 hari sejak role aktif
  probationary_from_role  VARCHAR(50) DEFAULT NULL,         -- role sebelum promotion (utk revoke rollback)
  -- ─── Tinjauan Akses Berkala (P3, migration-tinjauan-akses.sql) ─────────────
  -- AUTHZ-02/V5 menuntut akses direview berkala. Dua kolom, BUKAN tabel riwayat:
  -- yang dibutuhkan "kapan terakhir", dan sejarahnya sudah ada di `audit_log`.
  -- FK-nya SET NULL — di sini yang dijaga keadaan sekarang, bukan riwayat.
  access_reviewed_at  DATETIME        DEFAULT NULL,
  access_reviewed_by  INT             DEFAULT NULL,
  created_at          DATETIME        NOT NULL DEFAULT NOW(),
  updated_at          DATETIME        NOT NULL DEFAULT NOW() ON UPDATE NOW(),
  deleted_at          DATETIME        DEFAULT NULL,  -- SDL-L5 migration 028: soft-delete untuk retention/anonimisasi UU PDP Pasal 16
  CONSTRAINT chk_users_status CHECK (status IN ('AKTIF','NONAKTIF','MENUNGGU','DITOLAK','PENDING')),
  CONSTRAINT fk_users_reviewed_by FOREIGN KEY (access_reviewed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_users_username       ON users (username);
CREATE INDEX idx_users_email          ON users (email);
CREATE INDEX idx_users_role           ON users (role);
-- Penyaring utama layar Tinjauan "belum ditinjau / lewat 6 bulan" — yang dibaca justru
-- baris ber-NULL dan yang paling tua. Menaik: NULL lebih dulu di MySQL.
CREATE INDEX idx_users_reviewed       ON users (access_reviewed_at);
CREATE INDEX idx_users_status         ON users (status);
CREATE INDEX idx_users_username_lower ON users ((LOWER(username)));
CREATE INDEX idx_users_email_lower    ON users ((LOWER(email)));
CREATE INDEX idx_users_deleted_at     ON users (deleted_at);  -- migration 028 SDL-L5
CREATE INDEX idx_users_promotion_lock ON users (promotion_locked_until);  -- migration 037
CREATE INDEX idx_users_probation_until ON users (probationary_until);     -- migration 037

-- ─── SUPER ADMIN awal ────────────────────────────────────────────────────────
-- Hash di bawah berasal dari sandi acak yang langsung dibuang: tak seorang pun tahu sandinya,
-- jadi akun ini belum bisa dipakai login. Sesudah skema dijalankan, setel sandinya di server:
--   node scripts/setel-sandi-superadmin.mjs
-- (repo ini publik — sandi bawaan yang tertulis di sini dulu bisa dibaca siapa pun.)
INSERT IGNORE INTO users (username, email, password_hash, nama_lengkap, role, status, email_verified)
VALUES (
  'superadmin',
  'admin@example.com',
  '$2b$12$RvNmrPipKW.PjiD3/PTRVePO8xANah.aNtxM1gCfJwEsfKu4sL5eG',
  'Super Administrator',
  'SUPER_ADMIN',
  'AKTIF',
  1
);

-- ─── APP CONFIG ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS app_config (
  `key`      VARCHAR(100)  NOT NULL PRIMARY KEY,
  value      TEXT          NOT NULL DEFAULT (''),
  updated_at DATETIME      DEFAULT NOW() ON UPDATE NOW()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Kunci yang boleh ditulis layar + bentuk nilainya: `aturanConfig` (lib/data/admin-schemas.ts).
-- Pagu BLUD Usulan per tahun anggaran: `pagu_blud_{tahun}` (B5, migration-pagu-blud-per-tahun.sql).
-- Pemeliharaan & keluar otomatis: `pemeliharaan_jadwal` (JSON, `lib/security/jadwal-keluar.ts`; ditulis
-- `/api/admin/pemeliharaan`, dibaca `getSession` lewat LEFT JOIN). Baris tak ada / kosong = tidak ada jadwal.

-- Fase F Tahap 17 (T15): daftar ini = `KUNCI_SAKELAR` di lib/registry/apps.ts, diperiksa
-- scripts/test-tahap-17.mts. Baris yang tidak ada tetap terbaca online, tapi basis data yang
-- lahir dari berkas ini tidak boleh punya sakelar tanpa baris (tidak tampil di cek-tahap-0).
INSERT IGNORE INTO app_config (`key`, value) VALUES
  ('app_status_global',             'online'),  -- P12: sakelar seluruh aplikasi
  ('app_status_dashboard',          'online'),
  ('app_status_buku_besar_aset',    'online'),
  ('app_status_lkjip',              'online'),
  ('app_status_sentinel_bot',       'online'),
  ('app_status_usulan_aset',        'online'),
  ('app_status_blud',               'online'),
  ('app_status_blud_realisasi',     'online'),  -- kill-switch sub-modul Realisasi (fail-closed, S4)
  ('app_status_perjanjian_kinerja', 'online'),
  ('app_status_rencana_aksi',       'online'),
  ('app_status_new_econtrolling',   'online'),
  ('app_status_rima_query',         'online'),  -- kill-switch Q&A data Rima (fail-closed, G30)
  ('app_status_iki',                'online');

-- ─── USULAN HEADERS ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS usulan_headers (
  id                INT             NOT NULL AUTO_INCREMENT PRIMARY KEY,
  no_usulan         VARCHAR(30)     NOT NULL UNIQUE,
  tanggal           DATE            NOT NULL DEFAULT (CURRENT_DATE),
  pengusul          VARCHAR(100)    NOT NULL,
  sub_bidang        VARCHAR(50)     NOT NULL,
  jenis_belanja     TEXT            DEFAULT NULL,
  tahun_anggaran    VARCHAR(10)     DEFAULT '',
  jenis_usulan      ENUM('MURNI','PERUBAHAN','PERGESERAN') NOT NULL DEFAULT 'MURNI',
  jumlah_item       INT             NOT NULL DEFAULT 0,
  total_nilai       DECIMAL(18,2)   NOT NULL DEFAULT 0,
  total_nominal     DECIMAL(18,2)   NOT NULL DEFAULT 0,
  -- migration 015 (PERF-C4): persist agg untuk hindari correlated subquery di list
  jumlah_item_admin INT             NOT NULL DEFAULT 0,
  total_nilai_admin DECIMAL(18,2)   NOT NULL DEFAULT 0,
  status_ringkas    VARCHAR(30)     NOT NULL DEFAULT 'DRAFT',
  created_by        INT             DEFAULT NULL,
  created_at        DATETIME        NOT NULL DEFAULT NOW(),
  updated_at        DATETIME        NOT NULL DEFAULT NOW() ON UPDATE NOW(),
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_usulan_headers_sub_bidang  ON usulan_headers (sub_bidang);
CREATE INDEX idx_usulan_headers_status      ON usulan_headers (status_ringkas);
CREATE INDEX idx_usulan_headers_created_by  ON usulan_headers (created_by);
CREATE INDEX idx_usulan_headers_tanggal     ON usulan_headers (tanggal);
-- migration 014 (PERF-C5): indexes untuk filter/order yang sering di-hit
CREATE INDEX idx_uh_tahun_anggaran          ON usulan_headers (tahun_anggaran);
CREATE INDEX idx_uh_updated_at              ON usulan_headers (updated_at DESC);

-- ─── USULAN ITEMS ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS usulan_items (
  id                INT             NOT NULL AUTO_INCREMENT PRIMARY KEY,
  usulan_id         INT             NOT NULL,
  no_usulan         VARCHAR(30)     NOT NULL,
  no_item           INT             NOT NULL,
  sub_bidang        VARCHAR(50)     NOT NULL,
  pengusul          VARCHAR(100)    NOT NULL,
  jenis_belanja     TEXT            DEFAULT NULL,
  nama_barang       VARCHAR(255)    NOT NULL,
  spesifikasi       TEXT            DEFAULT NULL,
  qty               INT             NOT NULL DEFAULT 1,
  satuan            VARCHAR(30)     NOT NULL DEFAULT 'unit',
  harga_est         DECIMAL(18,2)   NOT NULL DEFAULT 0,
  total_est         DECIMAL(18,2)   GENERATED ALWAYS AS (qty * harga_est) STORED,
  prioritas         VARCHAR(10)     NOT NULL DEFAULT 'SEDANG',
  status            VARCHAR(30)     NOT NULL DEFAULT 'DRAFT',
  file_url          TEXT            DEFAULT NULL,
  alasan            TEXT            DEFAULT (''),
  url_merk1         TEXT            DEFAULT (''),
  url_merk2         TEXT            DEFAULT (''),
  url_merk3         TEXT            DEFAULT (''),
  -- Review Bidang
  bidang_by         VARCHAR(100)    DEFAULT NULL,
  bidang_tgl        DATE            DEFAULT NULL,
  bidang_keputusan  VARCHAR(20)     DEFAULT NULL,
  bidang_catatan    TEXT            DEFAULT NULL,
  -- Review Admin
  admin_by          VARCHAR(100)    DEFAULT NULL,
  admin_tgl         DATE            DEFAULT NULL,
  admin_rekomendasi VARCHAR(20)     DEFAULT NULL,
  admin_catatan     TEXT            DEFAULT NULL,
  admin_qty         INT             DEFAULT NULL,
  admin_nominal     DECIMAL(18,2)   DEFAULT NULL,
  admin_harga       DECIMAL(18,2)   DEFAULT NULL,
  -- Review Kasubag
  kasubag_by        VARCHAR(100)    DEFAULT NULL,
  kasubag_tgl       DATE            DEFAULT NULL,
  kasubag_putusan   VARCHAR(20)     DEFAULT NULL,
  kasubag_catatan   TEXT            DEFAULT NULL,
  kasubag_nominal   DECIMAL(18,2)   DEFAULT NULL,         -- nominal verif Kasubag (snapshot, tak ditimpa Kabag)
  kasubag_qty       INT             DEFAULT NULL,         -- qty revisi Kasubag (untuk chain qty/harga)
  kasubag_harga     DECIMAL(18,2)   DEFAULT NULL,         -- harga revisi Kasubag
  -- Review Kabag
  kabag_by          VARCHAR(100)    DEFAULT NULL,
  kabag_tgl         DATE            DEFAULT NULL,
  kabag_putusan     VARCHAR(20)     DEFAULT NULL,
  kabag_catatan     TEXT            DEFAULT NULL,
  -- Nilai asli sebelum revisi langsung bidang
  nama_asal         VARCHAR(300)    DEFAULT NULL,
  spesifikasi_asal  TEXT            DEFAULT NULL,
  qty_asal          INT             DEFAULT NULL,
  harga_asal        DECIMAL(18,2)   DEFAULT NULL,
  -- Final
  qty_disetujui     INT             DEFAULT NULL,
  nominal_disetujui DECIMAL(18,2)   DEFAULT NULL,
  created_at        DATETIME        NOT NULL DEFAULT NOW(),
  updated_at        DATETIME        NOT NULL DEFAULT NOW() ON UPDATE NOW(),
  CONSTRAINT chk_prioritas CHECK (prioritas IN ('TINGGI','SEDANG','RENDAH')),
  FOREIGN KEY (usulan_id) REFERENCES usulan_headers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_usulan_items_usulan_id  ON usulan_items (usulan_id);
CREATE INDEX idx_usulan_items_status     ON usulan_items (status);
CREATE INDEX idx_usulan_items_sub_bidang ON usulan_items (sub_bidang);
-- migration 014 (PERF-C5): composite untuk pattern WHERE usulan_id = ? AND status = ?
CREATE INDEX idx_ui_usulan_status        ON usulan_items (usulan_id, status);

-- ─── NOTIFICATIONS ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS notifications (
  id         INT             NOT NULL AUTO_INCREMENT PRIMARY KEY,
  recipient  VARCHAR(100)    NOT NULL,
  role       VARCHAR(50)     NOT NULL DEFAULT '',
  type       VARCHAR(50)     NOT NULL,
  pesan      TEXT            NOT NULL,
  no_usulan  VARCHAR(100)    DEFAULT NULL,
  sub_bidang VARCHAR(100)    DEFAULT NULL,
  created_at DATETIME        NOT NULL DEFAULT NOW()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_notif_created   ON notifications (created_at DESC);
-- 2026-09-29 (B7): pengganti idx_notif_recipient & idx_notif_recipient_full, yang dibuang
-- bersama kolom `dibaca` (migration-drop-notif-dibaca.sql).
CREATE INDEX idx_notif_recipient_waktu ON notifications (recipient, created_at);

-- ─── NOTIFIKASI DIBACA (per orang) ────────────────────────────────────────────
-- 2026-09-29 (audit B7, migration-notifikasi-dibaca.sql). Status baca SATU baris per
-- orang, bukan satu kolom per notifikasi: notifikasi antrean (`__ADMIN__`, `__KASUBAG__`,
-- `__KABAG__`, `__BIDANG__<peran>`) dibaca banyak orang, dan satu kolom berarti membaca =
-- membacakan untuk semua. Tidak ada baris = belum dibaca — kecuali notifikasi yang lebih
-- tua dari akun pembacanya (`users.created_at`), yang dianggap sudah dibaca.
CREATE TABLE IF NOT EXISTS notifikasi_dibaca (
  notif_id     INT       NOT NULL,
  user_id      INT       NOT NULL,
  dibaca_pada  DATETIME  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (notif_id, user_id),
  INDEX idx_nd_user (user_id),
  CONSTRAINT fk_nd_notif FOREIGN KEY (notif_id) REFERENCES notifications(id) ON DELETE CASCADE,
  CONSTRAINT fk_nd_user  FOREIGN KEY (user_id)  REFERENCES users(id)         ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ─── AUDIT LOG ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS audit_log (
  id          BIGINT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id     INT             DEFAULT NULL,
  username    VARCHAR(50)     DEFAULT NULL,
  -- VARCHAR(64) sejak migration-audit-email-lebar.sql (J3): 30 menolak PROMOTION_BOOTSTRAP_SUPER_ADMIN diam-diam.
  event_type  VARCHAR(64)     NOT NULL,
  ip_address  VARCHAR(50)     DEFAULT NULL,
  user_agent  VARCHAR(250)    DEFAULT NULL,
  detail      TEXT            DEFAULT NULL,
  -- T-15 (migration-audit-target-user.sql): `username`/`user_id` = PELAKU; kolom ini
  -- SASARAN. Tanpa ia, "akses Sari pernah diubah siapa" cuma bisa dicari lewat
  -- `detail LIKE '%id=12%'` — yang ikut cocok dengan id=120, id=123, id=127.
  -- NULL = peristiwa ini memang tidak mengenai orang tertentu. Sengaja TANPA FK:
  -- jejak audit harus bertahan melewati orang yang dijejaknya.
  target_user_id INT          DEFAULT NULL,
  created_at  DATETIME        NOT NULL DEFAULT NOW()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_audit_log_created ON audit_log (created_at DESC);
CREATE INDEX idx_audit_log_event   ON audit_log (event_type);
CREATE INDEX idx_audit_log_user    ON audit_log (user_id);
-- Dua kolom, bukan satu: garis waktu satu orang selalu dibaca terurut waktu terbaru.
CREATE INDEX idx_audit_log_target  ON audit_log (target_user_id, created_at DESC);
-- migration-penjaga-insiden.sql: pemantau (Penjaga) + saringan Jejak Audit per jenis & tanggal.
CREATE INDEX idx_audit_log_event_waktu ON audit_log (event_type, created_at);

-- ─── PENJAGA INSIDEN (Pusat Kendali Tahap 7, migration-penjaga-insiden.sql) ──
-- Satu baris = satu dugaan (aturan + akun). Sinyalnya tetap di audit_log, ditunjuk lewat
-- rentang id. Tanpa IP/isi permintaan/sandi/token. Retensi 1 tahun (purge-retention).
CREATE TABLE IF NOT EXISTS penjaga_insiden (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  kode           VARCHAR(24)  NOT NULL,
  tingkat        ENUM('RENDAH','SEDANG','TINGGI','KRITIS') NOT NULL,
  status         ENUM('BARU','DIPERIKSA','SELESAI','DIABAIKAN') NOT NULL DEFAULT 'BARU',
  user_id        INT          NULL,
  username       VARCHAR(50)  NULL,
  jumlah         INT          NOT NULL DEFAULT 0,
  audit_awal     BIGINT       NOT NULL,
  audit_akhir    BIGINT       NOT NULL,
  jendela_mulai  DATETIME     NOT NULL,
  jendela_akhir  DATETIME     NOT NULL,
  ringkasan      VARCHAR(255) NOT NULL,
  catatan        VARCHAR(500) NULL,
  ditangani_oleh VARCHAR(50)  NULL,
  ditangani_pada DATETIME     NULL,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_pi_status (status, tingkat, created_at),
  INDEX idx_pi_kode_akun (kode, user_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ─── PENJAGA TINDAKAN (Penjaga Responsif tahap 1, migration-penjaga-tindakan.sql) ──
-- Satu baris = satu tindakan yang direncanakan/diambil mesin untuk satu dugaan; `sampai` wajib terisi.
-- Tahap 1 hanya mencatat RENCANA (mode LAPOR); kolom mode/status disiapkan untuk tahap 2–3.
CREATE TABLE IF NOT EXISTS penjaga_tindakan (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  kode         ENUM('A1a','A1b','A2','A4','A5','A6') NOT NULL,
  insiden_id   INT          NULL,
  jenis        ENUM('BLOKIR_IP','KUNCI_AKUN','LOGOUT_PAKSA','TAHAN_FITUR','CATAT_SAJA') NOT NULL,
  sasaran      VARCHAR(100) NOT NULL,
  fitur        VARCHAR(50)  NULL,
  alasan       VARCHAR(255) NOT NULL,
  mode         ENUM('LAPOR','AKTIF') NOT NULL DEFAULT 'LAPOR',
  mulai        DATETIME     NOT NULL,
  sampai       DATETIME     NOT NULL,
  status       ENUM('RENCANA','AKTIF','SELESAI','DICABUT') NOT NULL DEFAULT 'RENCANA',
  oleh         VARCHAR(50)  NOT NULL DEFAULT 'SISTEM',
  dicabut_pada DATETIME     NULL,
  dicabut_oleh VARCHAR(50)  NULL,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_pt_status (status, sampai),
  INDEX idx_pt_sasaran (sasaran, status),
  INDEX idx_pt_eskalasi (kode, sasaran, created_at),
  INDEX idx_pt_insiden (insiden_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ─── BLOKIR IP (migration-blokir-ip.sql) ────────────────────────────────────
-- Blokir otomatis (ambang gagal login per IP) & manual. Sampai NULL = sampai dicabut.
CREATE TABLE IF NOT EXISTS ip_blokir (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  ip            VARCHAR(45)  NOT NULL,
  alasan        VARCHAR(255) NOT NULL,
  sumber        ENUM('OTOMATIS','MANUAL') NOT NULL DEFAULT 'OTOMATIS',
  sampai        DATETIME     NULL,
  oleh          VARCHAR(50)  NULL,
  dicabut_pada  DATETIME     NULL,
  dicabut_oleh  VARCHAR(50)  NULL,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_ip_blokir_aktif (ip, dicabut_pada, sampai),
  INDEX idx_ip_blokir_waktu (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ─── PASSPHRASE SUPER ADMIN (migration-admin-passphrase.sql) ─────────────────
-- Gerbang passphrase per akun Super Admin untuk membuka /admin dan API panel.
-- Hash bcrypt (cost 12); salah 5× membekukan 15 menit, berlipat sampai 24 jam.
CREATE TABLE IF NOT EXISTS admin_passphrase (
  user_id       INT          NOT NULL PRIMARY KEY,
  hash          VARCHAR(255) NOT NULL,
  gagal         INT          NOT NULL DEFAULT 0,
  beku_ke       INT          NOT NULL DEFAULT 0,
  kunci_sampai  DATETIME     NULL,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ─── RIMA UNANSWERED (#2 fail-log mining + RAL-2/3 active learning) ──────────
-- Pertanyaan Rima yang gagal dijawab classifier + telemetri belajar (klik
-- kandidat A5, thumbs, label admin). Teks di-redaksi PII di klien + server
-- (R4/G27). Migration: migration-rima-unanswered.sql + migration-rima-feedback-v4.sql.
CREATE TABLE IF NOT EXISTS rima_unanswered (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  question      VARCHAR(200)    NOT NULL,
  kind          ENUM('UNANSWERED','CANDIDATE_PICK','THUMBS_UP','THUMBS_DOWN') NOT NULL DEFAULT 'UNANSWERED',
  chosen_intent VARCHAR(64)     NULL,
  label_intent  VARCHAR(64)     NULL,
  label_status  ENUM('BARU','DILABELI','DIABAIKAN') NOT NULL DEFAULT 'BARU',
  labeled_by    INT             NULL,
  labeled_at    DATETIME        NULL,
  page          VARCHAR(120)    NULL,
  user_id       INT             NULL,
  role          VARCHAR(40)     NULL,
  created_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_rima_unans_created (created_at),
  KEY idx_rima_unans_label (label_status, kind),
  CONSTRAINT fk_rima_unans_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_rima_unans_labeler FOREIGN KEY (labeled_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='Telemetri belajar Rima — fail-log + active learning (RAL-2/3)';

-- ─── USER SESSIONS ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS user_sessions (
  id             BIGINT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  session_id     VARCHAR(64)     NOT NULL UNIQUE,
  user_id        INT             NOT NULL,
  username       VARCHAR(50)     NOT NULL,
  role           VARCHAR(50)     DEFAULT NULL,
  ip_address     VARCHAR(50)     DEFAULT NULL,
  user_agent     VARCHAR(250)    DEFAULT NULL,
  created_at     DATETIME        NOT NULL DEFAULT NOW(),
  last_active    DATETIME        NOT NULL DEFAULT NOW(),
  invalidated_at DATETIME        DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_user_sessions_session_id ON user_sessions (session_id);
CREATE INDEX idx_user_sessions_user_id    ON user_sessions (user_id);
CREATE INDEX idx_user_sessions_active     ON user_sessions (invalidated_at);
-- migration 014 (PERF-C5): ORDER BY last_active DESC di admin/sessions
CREATE INDEX idx_us_last_active           ON user_sessions (last_active DESC);

-- ═══════════════════════════════════════════════════════════════════════════
-- E-ANGGARAN
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── KINERJA MASTER REKENING ──────────────────────────────────────────────────
-- Catatan kolom sumber:
--   - tipe program/kegiatan/subkegiatan/sumber_anggaran → sumber = NULL (tidak dipakai)
--   - tipe uraian_ssk → sumber = NULL (sub-tab GAJI/BLUD/HARLEP/PROMKES/SARPRAS/
--     OBAT/PEMELIHARAAN/PEMBANGUNAN dihapus; uraian_ssk kini 1 halaman tanpa
--     pengelompokan sumber)
--   - tipe rekening (kinerja_rekening) → sumber tetap diisi sesuai kinerja_sumber
-- Migrasi: docs/migrations/migration-044-kinerja-sumber-dinamis.sql
CREATE TABLE IF NOT EXISTS kinerja_sumber (
  kode       VARCHAR(30)  NOT NULL PRIMARY KEY,
  nama       VARCHAR(100) NOT NULL,
  warna      VARCHAR(7)   NOT NULL,
  urut       INT          NOT NULL DEFAULT 0,
  aktif      BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at DATETIME     NOT NULL DEFAULT NOW(),
  updated_at DATETIME     NOT NULL DEFAULT NOW() ON UPDATE NOW()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Daftar sumber E-Anggaran dinamis — menggantikan ENUM tetap di kinerja_*';

INSERT IGNORE INTO kinerja_sumber (kode, nama, warna, urut, aktif) VALUES
  ('GAJI',          'GAJI',          '#2563eb', 1, TRUE),
  ('BLUD',          'BLUD',          '#16a34a', 2, TRUE),
  ('HARLEP',        'HARLEP',        '#f97316', 3, TRUE),
  ('PROMKES',       'PROMKES',       '#7c3aed', 4, TRUE),
  ('SARPRAS',       'SARPRAS',       '#0891b2', 5, TRUE),
  ('OBAT',          'OBAT',          '#EF9F27', 6, TRUE),
  ('PEMELIHARAAN',  'PEMELIHARAAN',  '#BA7517', 7, TRUE),
  ('PEMBANGUNAN',   'PEMBANGUNAN',   '#7C5CFC', 8, TRUE);

CREATE TABLE IF NOT EXISTS kinerja_master (
  id               INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tahun            VARCHAR(10)  NOT NULL DEFAULT '2025',
  tipe             ENUM('program','kegiatan','subkegiatan','uraian_ssk','sumber_anggaran') NOT NULL,
  sumber           VARCHAR(30) DEFAULT NULL,
  nama             VARCHAR(255) NOT NULL,
  program_ref      VARCHAR(255) DEFAULT NULL COMMENT 'Referensi nama program (kegiatan/subkegiatan/uraian_ssk)',
  kegiatan_ref     VARCHAR(255) DEFAULT NULL COMMENT 'Referensi nama kegiatan (subkegiatan/uraian_ssk)',
  subkegiatan_ref  VARCHAR(255) DEFAULT NULL COMMENT 'Referensi nama sub kegiatan (uraian_ssk)',
  asal             ENUM('MANUAL','RENAKSI') NOT NULL DEFAULT 'MANUAL' COMMENT 'RENAKSI = diambil lewat Init Renaksi (program/kegiatan/subkegiatan) — migration-kinerja-master-asal',
  renaksi_indikator_id INT NULL DEFAULT NULL COMMENT 'Soft-FK ke rencana_aksi.id (tahun sama) — penanda indikator Renaksi untuk tipe uraian_ssk',
  urut             INT          NOT NULL DEFAULT 0,
  created_by       INT          DEFAULT NULL,
  created_at       DATETIME     NOT NULL DEFAULT NOW(),
  updated_at       DATETIME     NOT NULL DEFAULT NOW() ON UPDATE NOW(),
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_km_tahun_tipe   ON kinerja_master (tahun, tipe);
CREATE INDEX idx_km_sumber       ON kinerja_master (sumber);
CREATE INDEX idx_km_program_ref  ON kinerja_master (program_ref(100));
CREATE INDEX idx_km_kegiatan_ref ON kinerja_master (kegiatan_ref(100));
-- U4 (audit 2026-09-29): ada di migration-kinerja-master-hierarki-ref.sql tapi tak pernah ditulis di sini.
CREATE INDEX idx_km_subkegiatan_ref ON kinerja_master (subkegiatan_ref(100));
CREATE INDEX idx_km_renaksi_indikator ON kinerja_master (renaksi_indikator_id);

-- ─── KINERJA KELOMPOK REKENING (per tahun + sumber) ────────────────────────
-- migration-kinerja-kelompok-rekening: judul kelompok + total di Rekening/RKO/Cetak.
CREATE TABLE IF NOT EXISTS kinerja_kelompok_rekening (
  id          INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tahun       VARCHAR(10)  NOT NULL DEFAULT '2025',
  sumber      VARCHAR(30) NOT NULL,
  nama        VARCHAR(255) NOT NULL,
  uraian_ssk  VARCHAR(255) DEFAULT NULL COMMENT 'Opsional: Uraian SSK tempat kelompok ditambat',
  urut        INT          NOT NULL DEFAULT 0,
  created_by  INT          DEFAULT NULL,
  updated_by  INT          DEFAULT NULL,
  created_at  DATETIME     NOT NULL DEFAULT NOW(),
  updated_at  DATETIME     NOT NULL DEFAULT NOW() ON UPDATE NOW(),
  UNIQUE KEY uq_kkr_tahun_sumber_nama (tahun, sumber, nama),
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_kkr_tahun_sumber ON kinerja_kelompok_rekening (tahun, sumber, urut);

-- ─── KINERJA REKENING ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS kinerja_rekening (
  id              INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tahun           VARCHAR(10)  NOT NULL DEFAULT '2025',
  sumber          VARCHAR(30) NOT NULL,
  uraian          VARCHAR(500) NOT NULL,
  uraian_ssk      VARCHAR(255) DEFAULT NULL,
  sumber_anggaran VARCHAR(100) DEFAULT NULL,
  program         VARCHAR(255) DEFAULT NULL,
  kegiatan        VARCHAR(255) DEFAULT NULL,
  subkegiatan     VARCHAR(255) DEFAULT NULL,
  -- migration-kinerja-rekening-angka: kelompok + rincian RKA
  kelompok_rekening_id INT      NULL DEFAULT NULL COMMENT 'Soft-FK ke kinerja_kelompok_rekening.id',
  volume          DECIMAL(18,2) DEFAULT NULL,
  satuan          VARCHAR(50)  DEFAULT NULL,
  harga_satuan    DECIMAL(18,2) DEFAULT NULL,
  jumlah          DECIMAL(18,2) NOT NULL DEFAULT 0,
  jumlah_manual   BOOLEAN      NOT NULL DEFAULT FALSE COMMENT 'TRUE = Jumlah diketik manual (lumpsum)',
  urut            INT          NOT NULL DEFAULT 0,
  created_by      INT          DEFAULT NULL,
  updated_by      INT          DEFAULT NULL,
  created_at      DATETIME     NOT NULL DEFAULT NOW(),
  updated_at      DATETIME     NOT NULL DEFAULT NOW() ON UPDATE NOW(),
  FOREIGN KEY (kelompok_rekening_id) REFERENCES kinerja_kelompok_rekening(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_kr_tahun_sumber ON kinerja_rekening (tahun, sumber);
CREATE INDEX idx_kr_kelompok_rekening ON kinerja_rekening (kelompok_rekening_id);

-- ─── KINERJA KELOMPOK BELANJA (master global semua tahun) ────────────────────
CREATE TABLE IF NOT EXISTS kinerja_kelompok_belanja (
  id         INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  jenis      ENUM('PEGAWAI','BARANG_JASA','MODAL') NOT NULL,
  nama       VARCHAR(255) NOT NULL,
  urut       INT          NOT NULL DEFAULT 0,
  created_at DATETIME     NOT NULL DEFAULT NOW(),
  updated_at DATETIME     NOT NULL DEFAULT NOW() ON UPDATE NOW(),
  UNIQUE KEY uq_kkb_jenis_nama (jenis, nama)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ─── KINERJA SSK (RKO — Target Fisik per Bulan) ──────────────────────────────
CREATE TABLE IF NOT EXISTS kinerja_ssk (
  id          INT           NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tahun       VARCHAR(10)   NOT NULL DEFAULT '2025',
  sumber      VARCHAR(30) NOT NULL,
  -- ─── Versi (migration-020) ───────────────────────────────────────────────
  versi_tipe       ENUM('MURNI','PERUBAHAN') NOT NULL DEFAULT 'MURNI',
  versi_seq        TINYINT     NOT NULL DEFAULT 0 COMMENT '0=MURNI, 1+=Perubahan ke-n',
  canonical_id     VARCHAR(20) NOT NULL DEFAULT '' COMMENT 'Identitas stabil cross-versi (mis. K-000123)',
  parent_versi_id  INT         NULL COMMENT 'FK self ke baris versi sebelumnya',
  locked_at        DATETIME    NULL COMMENT 'Versi terkunci setelah Perubahan berikutnya dibuat',
  is_nullified     BOOLEAN     NOT NULL DEFAULT FALSE COMMENT 'Nol-kan flag (alternatif hapus)',
  -- ─── Data SSK ────────────────────────────────────────────────────────────
  uraian_ssk  VARCHAR(255)  NOT NULL DEFAULT '',
  uraian      VARCHAR(500)  NOT NULL,
  program     VARCHAR(255)  DEFAULT NULL COMMENT 'Diisi otomatis dari Inject Rekening',
  kegiatan    VARCHAR(255)  DEFAULT NULL,
  subkegiatan VARCHAR(255)  DEFAULT NULL,
  kelompok_belanja_id INT   NULL DEFAULT NULL COMMENT 'Soft-FK ke kinerja_kelompok_belanja.id — sub-jenis belanja baris SSK',
  -- migration-kinerja-ssk-angka: kelompok + rincian RKA per versi
  kelompok_rekening_id INT  NULL DEFAULT NULL COMMENT 'Soft-FK ke kinerja_kelompok_rekening.id',
  volume      DECIMAL(18,2) DEFAULT NULL,
  satuan      VARCHAR(50)   DEFAULT NULL,
  harga_satuan DECIMAL(18,2) DEFAULT NULL,
  jumlah      DECIMAL(18,2) NOT NULL DEFAULT 0,
  jumlah_manual BOOLEAN     NOT NULL DEFAULT FALSE COMMENT 'TRUE = Jumlah diketik manual (lumpsum)',
  pagu        DECIMAL(18,2) NOT NULL DEFAULT 0,
  months      JSON          DEFAULT NULL,
  months_pct  JSON          DEFAULT NULL,
  total       DECIMAL(18,2) NOT NULL DEFAULT 0,
  total_pct   DECIMAL(7,2)  NOT NULL DEFAULT 0,
  urut        INT           NOT NULL DEFAULT 0,
  updated_by  INT           DEFAULT NULL,
  updated_at  DATETIME      NOT NULL DEFAULT NOW() ON UPDATE NOW(),
  -- Satu canonical_id hanya boleh muncul SEKALI per versi. Jaminan terakhir
  -- kalau dua "Buat Perubahan" berbarengan sama-sama menjawab "berikutnya
  -- PERUBAHAN-1" — pagar aplikasi hanya berlaku bagi yang lewat aplikasi.
  -- Diperkenalkan migration-022 langkah 3 tapi tidak pernah tertulis di sini,
  -- jadi basis data yang lahir dari berkas ini berdiri tanpa penjaganya
  -- (migration-kinerja-uq-versi.sql memasangnya di yang sudah terlanjur).
  UNIQUE KEY uq_ks_canonical_versi (tahun, sumber, canonical_id, versi_tipe, versi_seq),
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (parent_versi_id) REFERENCES kinerja_ssk(id) ON DELETE SET NULL,
  FOREIGN KEY (kelompok_belanja_id) REFERENCES kinerja_kelompok_belanja(id) ON DELETE RESTRICT,
  FOREIGN KEY (kelompok_rekening_id) REFERENCES kinerja_kelompok_rekening(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_ks_tahun_sumber ON kinerja_ssk (tahun, sumber);
CREATE INDEX idx_ks_versi        ON kinerja_ssk (tahun, sumber, versi_tipe, versi_seq);
CREATE INDEX idx_ks_canonical    ON kinerja_ssk (canonical_id);
CREATE INDEX idx_ks_kelompok_belanja ON kinerja_ssk (kelompok_belanja_id);
CREATE INDEX idx_ks_kelompok_rekening ON kinerja_ssk (kelompok_rekening_id);

-- ─── KINERJA REALISASI NOMENKLATUR ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS kinerja_realisasi_nomen (
  id         INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tahun      VARCHAR(10)  NOT NULL DEFAULT '2025',
  sumber     VARCHAR(30) NOT NULL,
  urut       INT          NOT NULL DEFAULT 0,
  keterangan VARCHAR(500) NOT NULL DEFAULT '',
  updated_by INT          DEFAULT NULL,
  updated_at DATETIME     NOT NULL DEFAULT NOW() ON UPDATE NOW(),
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_krn_tahun_sumber ON kinerja_realisasi_nomen (tahun, sumber);

-- ─── KINERJA REALISASI ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS kinerja_realisasi (
  id                INT           NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tahun             VARCHAR(10)   NOT NULL DEFAULT '2025',
  sumber            VARCHAR(30) NOT NULL,
  bulan             TINYINT       NOT NULL COMMENT '1=Jan, 12=Des',
  -- ─── Pointer SSK versi (migration-021) ───────────────────────────────────
  ssk_canonical_id  VARCHAR(20)   NOT NULL DEFAULT '' COMMENT 'Link ke kinerja_ssk.canonical_id (cross-versi)',
  ssk_versi_tipe    ENUM('MURNI','PERUBAHAN') NOT NULL DEFAULT 'MURNI' COMMENT 'Versi SSK yang dijadikan acuan',
  ssk_versi_seq     TINYINT       NOT NULL DEFAULT 0,
  -- ─── Label denormalisasi (untuk display tanpa JOIN) ──────────────────────
  keterangan        VARCHAR(500)  NOT NULL DEFAULT '',
  program           VARCHAR(255)  DEFAULT NULL COMMENT 'Diisi otomatis dari Init SSK',
  kegiatan          VARCHAR(255)  DEFAULT NULL,
  subkegiatan       VARCHAR(255)  DEFAULT NULL,
  uraian_ssk        VARCHAR(255)  DEFAULT NULL,
  -- ─── Input user (PERSISTEN, tidak hilang saat switch versi) ──────────────
  -- Checkpoint D (migration-031): kolom turunan pagu_awal/target_fisik/pct_*/
  -- akum_*/deviasi_* sudah di-DROP. Semua diturunkan server-side dari
  -- real_fisik + real_keuangan + SSK lookup (canonical_id) via
  -- lib/data/kinerja-calc.ts → recalcAllRealisasiServer.
  real_fisik        DECIMAL(18,2) NOT NULL DEFAULT 0,
  real_keuangan     DECIMAL(18,2) NOT NULL DEFAULT 0,
  updated_by        INT           DEFAULT NULL,
  updated_at        DATETIME      NOT NULL DEFAULT NOW() ON UPDATE NOW(),
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_kr_tahun_sumber       ON kinerja_realisasi (tahun, sumber);
CREATE INDEX idx_kr_tahun_sumber_bulan ON kinerja_realisasi (tahun, sumber, bulan);
CREATE INDEX idx_kr_canonical          ON kinerja_realisasi (ssk_canonical_id);
CREATE INDEX idx_kr_versi              ON kinerja_realisasi (tahun, sumber, ssk_versi_tipe, ssk_versi_seq);

-- ─── KINERJA PENDAPATAN CRR ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS kinerja_pendapatan_crr (
  id                INT           NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tahun             VARCHAR(10)   NOT NULL DEFAULT '2025',
  bulan_ke          TINYINT       NOT NULL COMMENT '1-12',
  bulan             VARCHAR(20)   NOT NULL DEFAULT '',
  pendapatan        DECIMAL(18,2) NOT NULL DEFAULT 0,
  belanja_blud      DECIMAL(18,2) NOT NULL DEFAULT 0,
  belanja_daerah    DECIMAL(18,2) NOT NULL DEFAULT 0,
  pendapatan_sd     DECIMAL(18,2) NOT NULL DEFAULT 0 COMMENT 's/d bulan ini',
  belanja_blud_sd   DECIMAL(18,2) NOT NULL DEFAULT 0,
  belanja_daerah_sd DECIMAL(18,2) NOT NULL DEFAULT 0,
  crr_parsial_pct   DECIMAL(7,2)  NOT NULL DEFAULT 0,
  crr_total_pct     DECIMAL(7,2)  NOT NULL DEFAULT 0,
  updated_by        INT           DEFAULT NULL,
  updated_at        DATETIME      NOT NULL DEFAULT NOW() ON UPDATE NOW(),
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE KEY uq_crr_tahun_bulan (tahun, bulan_ke)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_kpc_tahun ON kinerja_pendapatan_crr (tahun);

-- ─── KINERJA PENDAPATAN REALISASI ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS kinerja_pendapatan_real (
  id          INT           NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tahun       VARCHAR(10)   NOT NULL DEFAULT '2025',
  urut        INT           NOT NULL DEFAULT 0,
  keterangan  VARCHAR(500)  NOT NULL DEFAULT '',
  target      DECIMAL(18,2) NOT NULL DEFAULT 0,
  -- migration-kinerja-pendapatan-perubahan.sql — lib/kinerja/pendapatan-perubahan.ts
  target_perubahan DECIMAL(18,2) NULL DEFAULT NULL
              COMMENT 'Target Perubahan bulan ini; NULL = belum ada Perubahan (target berlaku = target murni)',
  realisasi   DECIMAL(18,2) NOT NULL DEFAULT 0,
  capaian_pct DECIMAL(7,2)  NOT NULL DEFAULT 0,
  updated_by  INT           DEFAULT NULL,
  updated_at  DATETIME      NOT NULL DEFAULT NOW() ON UPDATE NOW(),
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_kpr_tahun ON kinerja_pendapatan_real (tahun);

-- ─── KINERJA REALISASI MAP (IK-4 — peta keterangan Excel → SSK, impor belanja) ──
CREATE TABLE IF NOT EXISTS kinerja_realisasi_map (
  id               INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tahun            VARCHAR(10)  NOT NULL,
  sumber           VARCHAR(30) NOT NULL,
  keterangan_excel VARCHAR(500) NOT NULL COMMENT 'Uraian dari file Excel (mentah)',
  ssk_canonical_id VARCHAR(20)  NOT NULL COMMENT 'Target SSK (kinerja_realisasi.ssk_canonical_id)',
  updated_by       INT          DEFAULT NULL,
  updated_at       DATETIME     NOT NULL DEFAULT NOW() ON UPDATE NOW(),
  UNIQUE KEY uq_krm_tahun_ket (tahun, keterangan_excel),
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_krm_tahun ON kinerja_realisasi_map (tahun);

-- ─── KINERJA — RIWAYAT SIMPAN ────────────────────────────────────────────────
-- Snapshot tiap klik Simpan SSK/Realisasi/Rekening. Ketiganya hapus-lalu-tulis-
-- ulang, jadi simpanan sore menghapus hasil pagi tanpa sisa. `versi_tipe`/
-- `versi_seq` NULL = jenis itu memang tidak berversi (Realisasi & Rekening) —
-- pemangkasan retensi karena itu WAJIB memakai `<=>`, bukan `=`.
-- Rinciannya di docs/konsep/kinerja/CONCEPT-kinerja-riwayat-simpan.md
CREATE TABLE IF NOT EXISTS kinerja_riwayat_simpan (
  id             BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  jenis          ENUM('SSK','REALISASI','REKENING') NOT NULL,
  tahun          VARCHAR(10)   NOT NULL COMMENT 'Ikut kinerja_* — VARCHAR, bukan SMALLINT',
  sumber         VARCHAR(30) NOT NULL,
  versi_tipe     ENUM('MURNI','PERUBAHAN') NULL
                 COMMENT 'NULL = jenis ini tidak berversi (REALISASI, REKENING)',
  versi_seq      TINYINT       NULL,
  disimpan_pada  DATETIME      NOT NULL COMMENT 'Jam-menit WIB, distempel server',
  versi_ke       INT UNSIGNED  NULL COMMENT 'Angka gembok sesudah bump. NULL = jenis tanpa gembok',
  jumlah_baris   INT UNSIGNED  NOT NULL DEFAULT 0,
  total_nilai    DECIMAL(18,2) NOT NULL DEFAULT 0,
  isi            JSON          NOT NULL COMMENT 'Baris apa adanya, bentuk sama dgn payload PUT',
  disimpan_oleh  INT               NULL,
  created_at     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_krs_lingkup (jenis, tahun, sumber, versi_tipe, versi_seq, disimpan_pada),
  INDEX idx_krs_retensi (jenis, tahun, sumber, id),
  CONSTRAINT fk_krs_user FOREIGN KEY (disimpan_oleh) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Riwayat tiap klik Simpan SSK/Realisasi/Rekening — snapshot, tidak dirujuk siapa pun';

-- Tutup Bulan Realisasi (migration-kinerja-bulan-tutup.sql, per versi sejak
-- migration-kinerja-tutup-per-versi.sql). Ada baris = tertutup; urutan & pagarnya di
-- lib/kinerja/tutup-bulan.ts + saveRealisasiBatch. Versi final (terkunci) tertutup semua
-- lewat kinerja_realisasi_foto, tanpa baris di sini.
CREATE TABLE IF NOT EXISTS kinerja_bulan_tutup (
  tahun         VARCHAR(10)  NOT NULL COMMENT 'Ikut kinerja_* — VARCHAR, bukan SMALLINT',
  sumber        VARCHAR(30) NOT NULL,
  versi_tipe    ENUM('MURNI','PERUBAHAN') NOT NULL DEFAULT 'MURNI' COMMENT 'Versi RKO pemilik tutupan ini',
  versi_seq     TINYINT      NOT NULL DEFAULT 0,
  bulan         TINYINT      NOT NULL COMMENT '1=Jan, 12=Des',
  ditutup_oleh  INT              NULL,
  ditutup_pada  DATETIME     NOT NULL COMMENT 'WIB, distempel server',
  PRIMARY KEY (tahun, sumber, versi_tipe, versi_seq, bulan),
  CONSTRAINT fk_kbt_user FOREIGN KEY (ditutup_oleh) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Bulan realisasi E-Anggaran yang sudah ditutup — angkanya tidak bisa diubah Simpan';

-- Foto realisasi versi RKO yang final (migration-kinerja-tutup-per-versi.sql). Dipotret
-- "Buat Perubahan" untuk versi yang dikunci; layar Realisasi/Cetak versi itu membacanya.
-- Aturannya di lib/kinerja/foto-realisasi.ts.
CREATE TABLE IF NOT EXISTS kinerja_realisasi_foto (
  tahun         VARCHAR(10)  NOT NULL COMMENT 'Ikut kinerja_* — VARCHAR, bukan SMALLINT',
  sumber        VARCHAR(30) NOT NULL,
  versi_tipe    ENUM('MURNI','PERUBAHAN') NOT NULL COMMENT 'Versi RKO yang final',
  versi_seq     TINYINT      NOT NULL,
  asal          ENUM('BUAT_PERUBAHAN','RIWAYAT','BERJALAN') NOT NULL
                COMMENT 'BUAT_PERUBAHAN = dipotret saat tombolnya ditekan; RIWAYAT/BERJALAN = dipotret saat migrasi',
  keadaan_pada  DATETIME     NOT NULL COMMENT 'WIB — angka foto = realisasi pada jam ini',
  riwayat_id    BIGINT UNSIGNED NULL COMMENT 'asal RIWAYAT: kinerja_riwayat_simpan.id (soft-FK, riwayat bisa terpangkas)',
  difoto_oleh   INT              NULL,
  difoto_pada   DATETIME     NOT NULL,
  PRIMARY KEY (tahun, sumber, versi_tipe, versi_seq),
  CONSTRAINT fk_krf_user FOREIGN KEY (difoto_oleh) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Foto realisasi versi RKO yang final (Perubahan berikutnya sudah dibuat) — acuan laporannya';

CREATE TABLE IF NOT EXISTS kinerja_realisasi_foto_baris (
  id                INT           NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tahun             VARCHAR(10)   NOT NULL,
  sumber            VARCHAR(30) NOT NULL,
  versi_tipe        ENUM('MURNI','PERUBAHAN') NOT NULL,
  versi_seq         TINYINT       NOT NULL,
  bulan             TINYINT       NOT NULL COMMENT '1=Jan, 12=Des',
  ssk_canonical_id  VARCHAR(20)   NOT NULL DEFAULT '',
  ssk_versi_tipe    ENUM('MURNI','PERUBAHAN') NOT NULL DEFAULT 'MURNI',
  ssk_versi_seq     TINYINT       NOT NULL DEFAULT 0,
  keterangan        VARCHAR(500)  NOT NULL DEFAULT '',
  program           VARCHAR(255)  DEFAULT NULL,
  kegiatan          VARCHAR(255)  DEFAULT NULL,
  subkegiatan       VARCHAR(255)  DEFAULT NULL,
  uraian_ssk        VARCHAR(255)  DEFAULT NULL,
  real_fisik        DECIMAL(18,2) NOT NULL DEFAULT 0,
  real_keuangan     DECIMAL(18,2) NOT NULL DEFAULT 0,
  INDEX idx_krfb_versi (tahun, sumber, versi_tipe, versi_seq, bulan),
  CONSTRAINT fk_krfb_foto FOREIGN KEY (tahun, sumber, versi_tipe, versi_seq)
    REFERENCES kinerja_realisasi_foto (tahun, sumber, versi_tipe, versi_seq) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Baris foto realisasi — bentuk sama dengan kinerja_realisasi';

-- ─── BLUD — DPA & PERGESERAN ─────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS dpa_blud (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tahun_anggaran   SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Tahun anggaran versi DPA (dimensi di atas versi_tanggal)',
  versi_tanggal    DATE          NOT NULL COMMENT 'Tanggal versi/history DPA',
  kode_rekening    VARCHAR(64)   NOT NULL DEFAULT '',
  uraian           TEXT          NOT NULL,
  vol              DECIMAL(18,4)     NULL,
  satuan           VARCHAR(32)       NULL,
  harga            DECIMAL(18,2)     NULL,
  jumlah           DECIMAL(18,2) NOT NULL DEFAULT 0,
  penanggung_jawab VARCHAR(128)      NULL,
  keterangan       TEXT              NULL,
  tipe_baris       ENUM('GRANDMASTER','MASTER','CHILD','LEADER','MEMBER','PLETON-LEADER','PLETON-MEMBER','KETUA-KELOMPOK-A','ANGGOTA-KELOMPOK-A','KETUA-KELOMPOK-B','ANGGOTA-KELOMPOK-B','L7-HEAD','L7-SUB','L8-HEAD','L8-SUB') NOT NULL DEFAULT 'CHILD',
  row_id           VARCHAR(64)       NULL COMMENT 'UUID baris, unik per versi',
  anggaran_key     VARCHAR(64)       NULL COMMENT 'Identitas stabil baris anggaran lintas-versi (jangkar realisasi)',
  parent_id        VARCHAR(64)       NULL COMMENT 'row_id parent',
  urutan           INT UNSIGNED  NOT NULL DEFAULT 0,
  origin           ENUM('MANUAL','USULAN') NOT NULL DEFAULT 'MANUAL' COMMENT 'Asal baris: input manual atau import usulan',
  usulan_item_id   INT               NULL COMMENT 'FK soft ke usulan_items.id (jejak import, non-unique: versioned)',
  usulan_no        VARCHAR(64)       NULL COMMENT 'No usulan asal (display/trace)',
  -- DPA Perubahan (migration-blud-dpa-perubahan.sql): MILIK SERVER, diisi dari versi
  -- dasar tiap Simpan di babak Perubahan. NULL = murni / baris yang lahir di Perubahan.
  vol_sebelum      DECIMAL(18,4)     NULL COMMENT 'Perubahan: vol versi dasar (milik server, NULL = murni/baris baru)',
  satuan_sebelum   VARCHAR(32)       NULL COMMENT 'Perubahan: satuan versi dasar',
  harga_sebelum    DECIMAL(18,2)     NULL COMMENT 'Perubahan: harga versi dasar',
  jumlah_sebelum   DECIMAL(18,2)     NULL COMMENT 'Perubahan: jumlah versi dasar',
  created_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_tahun_versi  (tahun_anggaran, versi_tanggal),
  INDEX idx_row_id       (row_id),
  INDEX idx_anggaran_key (tahun_anggaran, anggaran_key),
  INDEX idx_parent_id    (parent_id),
  INDEX idx_urutan       (versi_tanggal, urutan),
  INDEX idx_dpa_usulan_item (usulan_item_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='DPA BLUD - rencana anggaran';

CREATE TABLE IF NOT EXISTS pergeseran_dpa (
  id                  BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tahun_anggaran      SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Tahun anggaran versi pergeseran',
  versi_tanggal       DATE          NOT NULL COMMENT 'Tanggal versi pergeseran',
  dpa_versi_tanggal   DATE          NOT NULL COMMENT 'Versi DPA yang menjadi acuan',
  kode_rekening       VARCHAR(64)   NOT NULL DEFAULT '',
  uraian              TEXT          NOT NULL,
  vol                 DECIMAL(18,4)     NULL,
  satuan              VARCHAR(32)       NULL,
  harga               DECIMAL(18,2)     NULL,
  jumlah              DECIMAL(18,2) NOT NULL DEFAULT 0,
  vol_p               DECIMAL(18,4)     NULL COMMENT 'Volume pergeseran',
  harga_p             DECIMAL(18,2)     NULL COMMENT 'Harga pergeseran',
  pergeseran          DECIMAL(18,2) NOT NULL DEFAULT 0,
  bertambah_berkurang DECIMAL(18,2) NOT NULL DEFAULT 0,
  bertambah           DECIMAL(18,2)     NULL COMMENT 'Uraian tangan: bagian yang MASUK. NULL = belum diuraikan, turunkan dari selisih (migration-pergeseran-uraian-geser)',
  berkurang           DECIMAL(18,2)     NULL COMMENT 'Uraian tangan: bagian yang KELUAR. NULL = belum diuraikan',
  penanggung_jawab    VARCHAR(128)      NULL COMMENT 'Cermin dpa_blud.penanggung_jawab — snapshot per versi pergeseran',
  keterangan          TEXT              NULL COMMENT 'Cermin dpa_blud.keterangan — snapshot per versi pergeseran',
  tipe_baris          ENUM('GRANDMASTER','MASTER','CHILD','LEADER','MEMBER','PLETON-LEADER','PLETON-MEMBER','KETUA-KELOMPOK-A','ANGGOTA-KELOMPOK-A','KETUA-KELOMPOK-B','ANGGOTA-KELOMPOK-B','L7-HEAD','L7-SUB','L8-HEAD','L8-SUB') NOT NULL DEFAULT 'CHILD',
  row_id              VARCHAR(64)       NULL,
  anggaran_key        VARCHAR(64)       NULL COMMENT 'Identitas stabil baris anggaran lintas-versi (jangkar realisasi)',
  parent_id           VARCHAR(64)       NULL,
  urutan              INT UNSIGNED  NOT NULL DEFAULT 0,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_tahun_versi  (tahun_anggaran, versi_tanggal),
  INDEX idx_dpa_versi    (dpa_versi_tanggal),
  INDEX idx_row_id       (row_id),
  INDEX idx_anggaran_key (tahun_anggaran, anggaran_key),
  INDEX idx_parent_id    (parent_id),
  INDEX idx_urutan       (versi_tanggal, urutan)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Pergeseran DPA - perubahan anggaran';

CREATE OR REPLACE VIEW v_dpa_history AS
  SELECT tahun_anggaran, versi_tanggal, COUNT(*) AS jumlah_baris
  FROM dpa_blud GROUP BY tahun_anggaran, versi_tanggal
  ORDER BY tahun_anggaran DESC, versi_tanggal DESC;

CREATE OR REPLACE VIEW v_pergeseran_history AS
  SELECT tahun_anggaran, versi_tanggal, dpa_versi_tanggal, COUNT(*) AS jumlah_baris
  FROM pergeseran_dpa GROUP BY tahun_anggaran, versi_tanggal, dpa_versi_tanggal
  ORDER BY tahun_anggaran DESC, versi_tanggal DESC;

-- ─── BLUD — RIWAYAT SIMPAN (per jam) ─────────────────────────────────────────
-- Simpan itu hapus-lalu-tulis-ulang untuk (tahun_anggaran, versi_tanggal) yang
-- sama, jadi simpanan jam 16:40 menghapus hasil jam 09:15 tanpa sisa. Tabel ini
-- menyimpan snapshot tiap klik Simpan supaya keduanya tetap ada dan bisa
-- dipulihkan. `versi_tanggal` SENGAJA tetap DATE — jam hidup di sini saja, dan
-- baris di tabel ini TIDAK dirujuk siapa pun. Alasan lengkap:
-- docs/konsep/blud/CONCEPT-blud-riwayat-simpan.md §2. Migration: migration-blud-riwayat-simpan.sql

CREATE TABLE IF NOT EXISTS blud_riwayat_simpan (
  id                BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  jenis             ENUM('DPA','PERGESERAN') NOT NULL,
  tahun_anggaran    SMALLINT UNSIGNED NOT NULL,
  versi_tanggal     DATE          NOT NULL COMMENT 'Versi yang ditulis simpanan ini',
  disimpan_pada     DATETIME      NOT NULL COMMENT 'Jam-menit WIB, distempel server',
  versi_ke          INT UNSIGNED  NOT NULL COMMENT 'Angka kunci sesudah simpan = simpan ke-n untuk versi itu',
  jumlah_baris      INT UNSIGNED  NOT NULL DEFAULT 0,
  total_nilai       DECIMAL(18,2) NOT NULL DEFAULT 0,
  dpa_versi_tanggal DATE              NULL COMMENT 'Acuan DPA — hanya untuk jenis PERGESERAN',
  isi               JSON          NOT NULL COMMENT 'Array baris, bentuknya sama dgn payload POST',
  disimpan_oleh     INT               NULL,
  drive_file_id     VARCHAR(64)       NULL COMMENT 'Id berkas Google Drive hasil pencadangan JSON. NULL = belum diunggah.',
  created_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_brs_versi   (jenis, tahun_anggaran, versi_tanggal, disimpan_pada),
  INDEX idx_brs_retensi (jenis, tahun_anggaran, id),
  CONSTRAINT fk_brs_user FOREIGN KEY (disimpan_oleh) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Riwayat tiap klik Simpan DPA/Pergeseran — snapshot, tidak dirujuk siapa pun';

-- ─── BLUD — TUTUP PERGESERAN ─────────────────────────────────────────────────
-- Menutup satu PUTARAN pergeseran: kolom P disalin ke kolom kiri, sehingga
-- geseran berikutnya dihitung terhadap hasil putaran ini, bukan terhadap DPA
-- murni. Barisnya ditulis lewat jalur Simpan yang sudah ada; tabel ini hanya
-- mencatat PERISTIWA penutupannya. PRIMARY KEY-nya yang menjaga "satu versi
-- hanya bisa ditutup sekali" (L69-a). Nomor putaran tidak disimpan — dihitung
-- dari urutan `versi_ditutup` (L55). Konsep: docs/konsep/blud/CONCEPT-blud-tutup-pergeseran.md
-- Migration: migration-blud-pergeseran-tutup.sql

CREATE TABLE IF NOT EXISTS blud_pergeseran_tutup (
  tahun_anggaran SMALLINT UNSIGNED NOT NULL,
  versi_ditutup  DATE     NOT NULL COMMENT 'Versi pergeseran yang dikunci',
  versi_basis    DATE     NOT NULL COMMENT 'Versi yang lahir dari penutupan',
  ditutup_pada   DATETIME NOT NULL COMMENT 'Jam-menit WIB, distempel server',
  ditutup_oleh   INT          NULL,
  catatan        TEXT         NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tahun_anggaran, versi_ditutup),
  INDEX idx_bpt_basis (tahun_anggaran, versi_basis),
  CONSTRAINT fk_bpt_user FOREIGN KEY (ditutup_oleh) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='BLUD - Penutupan putaran pergeseran (hasil putaran jadi patokan berikutnya)';

-- ─── BLUD — DPA PERUBAHAN ────────────────────────────────────────────────────
-- Penanda babak Perubahan, pola `blud_pergeseran_tutup`. Versi DPA bertanggal
-- >= `versi_mulai` adalah versi Perubahan; nomor ke-n dihitung dari urutan (L55).
-- PRIMARY KEY menolak pembuatan ganda (L69-a). Penanda dibuang bersama versi
-- Perubahan terakhir. Konsep: docs/konsep/blud/CONCEPT-blud-dpa-perubahan.md §4.
-- Migration: migration-blud-dpa-perubahan.sql

CREATE TABLE IF NOT EXISTS blud_dpa_perubahan (
  tahun_anggaran SMALLINT UNSIGNED NOT NULL,
  versi_mulai    DATE     NOT NULL COMMENT 'Versi DPA pertama yang berstatus Perubahan',
  sumber_dasar   ENUM('PERGESERAN','DPA') NOT NULL COMMENT 'Tabel asal angka dasar — DPA hanya kalau tahun itu belum punya pergeseran',
  versi_dasar    DATE     NOT NULL COMMENT 'Versi yang diambil — sumber kolom Sebelum',
  dibuat_pada    DATETIME NOT NULL COMMENT 'Jam-menit WIB, distempel server',
  dibuat_oleh    INT          NULL,
  catatan        TEXT         NULL COMMENT 'Opsional: nomor/tanggal penetapan untuk kop cetak',
  PRIMARY KEY (tahun_anggaran, versi_mulai),
  CONSTRAINT fk_bdp_user FOREIGN KEY (dibuat_oleh) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='BLUD - Penanda DPA Perubahan (versi DPA >= versi_mulai = Perubahan)';

-- ─── BLUD — MASTER AKUN ──────────────────────────────────────────────────────
-- Tabel master daftar kode rekening + uraian. Dipakai sebagai source-of-truth
-- dropdown rekening di DPA & Pergeseran. Migration 018.

CREATE TABLE IF NOT EXISTS master_akun (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  kode        VARCHAR(64)   NOT NULL DEFAULT '' COMMENT 'Kode rekening, e.g. "510199"',
  uraian      VARCHAR(255)  NOT NULL            COMMENT 'Nama akun, e.g. "Belanja Pegawai BLUD"',
  urutan      INT UNSIGNED  NOT NULL DEFAULT 0  COMMENT 'Urutan tampil di UI',
  created_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_kode   (kode),
  INDEX idx_uraian (uraian(64)),
  INDEX idx_urutan (urutan)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='BLUD - Master daftar kode rekening';

-- ─── BLUD — KODE BESAR ───────────────────────────────────────────────────────
-- Tabel daftar kode rekening "besar" (high-level category) untuk modul BLUD.
-- Berbeda dengan master_akun (detail per kode rekening), kode_besar berisi
-- kategori belanja level tinggi (e.g. "5.X", "5.1", "5.1.1"). Migration 025.

CREATE TABLE IF NOT EXISTS penanggung_jawab (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  label       VARCHAR(255)  NOT NULL,
  urutan      INT UNSIGNED  NOT NULL DEFAULT 0,
  created_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_label (label),
  INDEX idx_urutan (urutan)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='BLUD - Master daftar Penanggung Jawab';

CREATE TABLE IF NOT EXISTS kode_besar (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  kode        VARCHAR(64)   NOT NULL DEFAULT '' COMMENT 'Kode rekening besar, e.g. "5.X" / "5.1" / "5.1.1"',
  uraian      VARCHAR(255)  NOT NULL            COMMENT 'Uraian, e.g. "Belanja Daerah"',
  level       VARCHAR(8)    NOT NULL DEFAULT 'L2' COMMENT 'L1 | L2 | L2.1 — tipe_baris saat inject ke DPA (migration 026)',
  parent_kode VARCHAR(64)       NULL              COMMENT 'Ref ke kode_besar.kode — wajib utk L2.1, NULL utk L1, auto utk L2 (migration 026)',
  urutan      INT UNSIGNED  NOT NULL DEFAULT 0  COMMENT 'Urutan tampil di UI',
  created_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_kode (kode),
  INDEX idx_uraian (uraian(64)),
  INDEX idx_urutan (urutan),
  INDEX idx_parent_kode (parent_kode)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='BLUD - Daftar Kode Besar (template awal DPA)';

-- ─── AKSES MENU (lintas modul) ───────────────────────────────────────────────
-- Pengaturan izin menu dari Admin Panel. Dua lapis: aturan peran + perkecualian
-- per orang. Baris yang TIDAK ADA berarti "pakai bawaan dari kode"
-- (lib/blud/peran.ts) — karena itu kedua tabel sah dalam keadaan kosong, dan
-- memang dibuat kosong. Konsep: docs/konsep/sistem/CONCEPT-menu-access-control.md §4.5.
-- Migration: migration-menu-access.sql
CREATE TABLE IF NOT EXISTS menu_role_access (
  app_key    VARCHAR(32)  NOT NULL                COMMENT 'Key modul, mis. "blud"',
  role       VARCHAR(32)  NOT NULL                COMMENT 'Nama peran, mis. "PERBENDAHARAAN"',
  menu_key   VARCHAR(64)  NOT NULL                COMMENT 'Key menu, mis. "blud.tutup_kas"',
  izin       ENUM('EDIT','LIHAT','TIDAK') NOT NULL,
  created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  updated_by INT              NULL,
  PRIMARY KEY (app_key, role, menu_key),
  INDEX idx_mra_app_role (app_key, role),
  CONSTRAINT fk_mra_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Aturan izin menu per PERAN — kosong = pakai bawaan dari kode';

CREATE TABLE IF NOT EXISTS menu_user_access (
  user_id    INT          NOT NULL,
  app_key    VARCHAR(32)  NOT NULL,
  menu_key   VARCHAR(64)  NOT NULL,
  izin       ENUM('EDIT','LIHAT','TIDAK') NOT NULL,
  created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  updated_by INT              NULL,
  PRIMARY KEY (user_id, app_key, menu_key),
  INDEX idx_mua_user_app (user_id, app_key),
  CONSTRAINT fk_mua_user       FOREIGN KEY (user_id)    REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_mua_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Perkecualian izin menu per ORANG — menang atas menu_role_access';

-- ─── BLUD — REKAP PENANGGUNG JAWAB ───────────────────────────────────────────
-- Snapshot rekap PJ — dulu ditulis tombol "Simpan Rekap PK" di Cetak BLUD (Migration 024).
-- SEJAK 2026-11-12 TIDAK DITULIS & TIDAK DIBACA lagi: nominal BLUD Form PK dihitung langsung
-- dari DPA/Pergeseran (docs/konsep/pk/CONCEPT-pk-nominal-blud-langsung.md). Sengaja tidak di-DROP —
-- isinya riwayat; yang masih menyentuhnya hanya deleteDpaVersi (membuang foto versi terhapus).

CREATE TABLE IF NOT EXISTS rekap_pk (
  id           BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  versi_dpa    DATE           NOT NULL                COMMENT 'Versi DPA yang di-rekap',
  tahun_anggaran SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Tahun anggaran DPA yang di-rekap',
  label        VARCHAR(255)   NOT NULL                COMMENT 'Nama PJ atau label total (e.g. "TOTAL BELANJA BLUD")',
  nominal      DECIMAL(18,2)  NOT NULL DEFAULT 0      COMMENT 'Total nominal per PJ',
  saved_at     DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Waktu snapshot disimpan',
  saved_by     INT                NULL               COMMENT 'User id yang menyimpan; SET NULL kalau user dihapus (match users.id signed INT)',
  INDEX idx_versi    (versi_dpa),
  INDEX idx_tahun_versi (tahun_anggaran, versi_dpa),
  INDEX idx_saved_at (saved_at),
  CONSTRAINT fk_rekap_pk_user FOREIGN KEY (saved_by)
    REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='BLUD - Snapshot rekap Penanggung Jawab';

-- BLUD optimistic locking (Migration 036) — cegah lost update concurrent edit
-- Generic 1-tabel cover semua entity BLUD yg pakai whole-version DELETE+INSERT.
CREATE TABLE IF NOT EXISTS blud_locks (
  entity        VARCHAR(50)  NOT NULL,
  key_id        VARCHAR(100) NOT NULL,
  version       INT          NOT NULL DEFAULT 0,
  updated_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  updated_by    INT          NULL,
  PRIMARY KEY (entity, key_id),
  INDEX idx_entity (entity),
  CONSTRAINT fk_blud_locks_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='BLUD - Optimistic version lock per entity+key (cegah R1 lost update)';

-- ─── BLUD — REALISASI (Buku Kas) ─────────────────────────────────────────────
-- migration-blud-realisasi-tx.sql · CONCEPT-blud-realisasi.md §6.2
-- Kolom turunan (pagu/terserap/sisa/persen/saldo berjalan/bulan lalu) TIDAK disimpan.

CREATE TABLE IF NOT EXISTS blud_realisasi_tx (
  id             BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tahun_anggaran SMALLINT UNSIGNED NOT NULL,
  bulan          TINYINT UNSIGNED  NOT NULL COMMENT '1..12',
  tanggal        DATE          NOT NULL,
  no_kwt         INT UNSIGNED      NULL COMMENT 'NULL utk baris non-kuitansi (saldo awal, ambil bank)',
  jenis          ENUM('BELANJA','AMBIL_BANK','SETOR_BANK','PENERIMAAN','LAIN','PENGEMBALIAN') NOT NULL DEFAULT 'BELANJA',
  uraian         TEXT          NOT NULL,
  kas_masuk      DECIMAL(18,2) NOT NULL DEFAULT 0,
  kas_keluar     DECIMAL(18,2) NOT NULL DEFAULT 0,
  bank_masuk     DECIMAL(18,2) NOT NULL DEFAULT 0,
  bank_keluar    DECIMAL(18,2) NOT NULL DEFAULT 0,
  status         ENUM('NORMAL','BELUM_BERREKENING') NOT NULL DEFAULT 'NORMAL' COMMENT 'BELUM_BERREKENING = uang keluar tapi rekening belum ada di DPA',
  version        INT           NOT NULL DEFAULT 0 COMMENT 'CAS per-baris (L48)',
  created_by     INT               NULL,
  updated_by     INT               NULL COMMENT 'R5 migration-blud-tx-updated-by. Pengubah terakhir, menempel di baris karena audit_log berretensi',
  created_at     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_kwt (tahun_anggaran, bulan, no_kwt),
  INDEX idx_periode (tahun_anggaran, bulan, tanggal, id),
  INDEX idx_status  (status),
  CONSTRAINT fk_brt_user    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_brt_updater FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='BLUD - Transaksi kas/bank (sumber BKU & seluruh sheet turunan)';

CREATE TABLE IF NOT EXISTS blud_realisasi_alokasi (
  id             BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tx_id          BIGINT UNSIGNED NOT NULL,
  tahun_anggaran SMALLINT UNSIGNED NOT NULL COMMENT 'denormal — index SUM per tahun tanpa join',
  anggaran_key   VARCHAR(64)   NOT NULL,
  nilai          DECIMAL(18,2) NOT NULL COMMENT 'positif = membebani pagu; negatif = pengembalian belanja (jenis PENGEMBALIAN)',
  INDEX idx_key (tahun_anggaran, anggaran_key),
  INDEX idx_tx  (tx_id),
  CONSTRAINT fk_bra_tx FOREIGN KEY (tx_id) REFERENCES blud_realisasi_tx(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='BLUD - Alokasi transaksi ke baris anggaran (jangkar anggaran_key)';

CREATE TABLE IF NOT EXISTS blud_realisasi_potongan (
  id             BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tx_id          BIGINT UNSIGNED NOT NULL,
  tahun_anggaran SMALLINT UNSIGNED NOT NULL COMMENT 'denormal — rekap per tahun tanpa join',
  jenis          ENUM('PPN','PPH_21','PPH_22','PPH_23','PPH_4_2','PPH_FINAL',
                      'KOPERASI','BAZNAS','BPJS_TK','LAINNYA') NOT NULL,
  keterangan     VARCHAR(191)  NULL COMMENT 'mis. nama rekanan / nomor faktur',
  nilai          DECIMAL(18,2) NOT NULL,
  urutan         SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  INDEX idx_tx    (tx_id),
  INDEX idx_rekap (tahun_anggaran, jenis),
  CONSTRAINT fk_brpot_tx FOREIGN KEY (tx_id) REFERENCES blud_realisasi_tx(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='BLUD - Potongan pihak ketiga pada transaksi belanja (pajak + non-pajak)';

CREATE TABLE IF NOT EXISTS blud_bukti_setor (
  id             BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tahun_anggaran SMALLINT UNSIGNED NOT NULL,
  bulan          TINYINT UNSIGNED  NOT NULL COMMENT '1..12',
  tanggal        DATE          NOT NULL,
  no_bukti       VARCHAR(64)       NULL,
  ambil_tx_id    BIGINT UNSIGNED   NULL COMMENT 'transaksi AMBIL_BANK sumber dana — diutamakan',
  ambil_manual   DECIMAL(18,2)     NULL COMMENT 'hanya dipakai kalau tarikannya memang tidak ada di BKU',
  version        INT           NOT NULL DEFAULT 0 COMMENT 'CAS per-baris (L48)',
  created_by     INT               NULL,
  created_at     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_periode (tahun_anggaran, bulan, tanggal, id),
  CONSTRAINT fk_bbs_tx   FOREIGN KEY (ambil_tx_id) REFERENCES blud_realisasi_tx(id) ON DELETE SET NULL,
  CONSTRAINT fk_bbs_user FOREIGN KEY (created_by)  REFERENCES users(id)             ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='BLUD - Bukti setor ke bank (lembar `setor BPD`), satu baris = satu slip';

CREATE TABLE IF NOT EXISTS blud_bukti_setor_baris (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  bukti_id    BIGINT UNSIGNED NOT NULL,
  urutan      SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  asal        ENUM('BKU','POTONGAN','KETIK') NOT NULL,
  tx_id       BIGINT UNSIGNED NULL COMMENT 'asal = BKU',
  potongan_id BIGINT UNSIGNED NULL COMMENT 'asal = POTONGAN',
  uraian      VARCHAR(255)    NULL COMMENT 'asal = KETIK saja; sisanya dibaca hidup dari sumber',
  nilai       DECIMAL(18,2)   NULL COMMENT 'asal = KETIK saja',
  INDEX idx_bukti (bukti_id, urutan),
  INDEX idx_tx    (tx_id),
  CONSTRAINT fk_bbsb_bukti FOREIGN KEY (bukti_id)    REFERENCES blud_bukti_setor(id)        ON DELETE CASCADE,
  CONSTRAINT fk_bbsb_tx    FOREIGN KEY (tx_id)       REFERENCES blud_realisasi_tx(id)       ON DELETE SET NULL,
  CONSTRAINT fk_bbsb_pot   FOREIGN KEY (potongan_id) REFERENCES blud_realisasi_potongan(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='BLUD - Baris bukti setor; asal menentukan apakah dibaca hidup atau ketikan';

CREATE TABLE IF NOT EXISTS blud_periode (
  tahun_anggaran  SMALLINT UNSIGNED NOT NULL,
  bulan           TINYINT UNSIGNED  NOT NULL,
  status          ENUM('BUKA','TUTUP') NOT NULL DEFAULT 'BUKA',
  -- Hanya baris bulan=1 yang berarti: saldo awal TAHUN. Bulan lain diturunkan dari
  -- arus kas bulan sebelumnya (§4.6), tidak disimpan. Ditulis dari layar Tutup Kas
  -- Januari lewat POST /api/blud/realisasi/saldo-awal (R3) — beku begitu ada bulan
  -- yang ditutup. Jangan diisi lewat SQL manual: jejaknya hilang.
  saldo_awal_kas  DECIMAL(18,2) NOT NULL DEFAULT 0,
  saldo_awal_bank DECIMAL(18,2) NOT NULL DEFAULT 0,
  -- Penanda "sudah pernah ditetapkan orang". Wajib ada karena kolom di atas
  -- NOT NULL DEFAULT 0: tanpa ini, "belum diisi" dan "sengaja 0" tak terbedakan,
  -- dan pengingatnya akan menyala selamanya di tempat yang saldo awalnya memang
  -- nol. Baris `blud_periode` sendiri bukan penanda — `kunciPeriode()` membuatnya
  -- lewat INSERT IGNORE semata untuk penguncian.
  saldo_awal_ditetapkan_at   DATETIME NULL,
  saldo_awal_ditetapkan_oleh INT      NULL,
  kas_fisik       DECIMAL(18,2)     NULL COMMENT 'sisi B Tutup Kas: hasil hitung uang tunai',
  bank_koran      DECIMAL(18,2)     NULL COMMENT 'sisi B Tutup Kas: saldo rekening koran',
  no_surat        VARCHAR(64)       NULL,
  tgl_surat       DATE              NULL,
  ditutup_oleh    INT               NULL,
  ditutup_at      DATETIME          NULL,
  PRIMARY KEY (tahun_anggaran, bulan),
  CONSTRAINT fk_bp_user FOREIGN KEY (ditutup_oleh) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_bp_saldo_awal_user FOREIGN KEY (saldo_awal_ditetapkan_oleh) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='BLUD - Periode bulanan realisasi (saldo awal + kunci tutup kas)';

-- Permintaan pergeseran / penambahan rekening (§4.1 & §4.2) — migration-blud-permintaan.sql
-- Tidak pernah menyentuh pagu; hanya mencatat permintaan supaya tidak hilang di WA.
CREATE TABLE IF NOT EXISTS blud_permintaan (
  id             BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tahun_anggaran SMALLINT UNSIGNED NOT NULL,
  jenis          ENUM('PERGESERAN','REKENING_BARU') NOT NULL,
  anggaran_key   VARCHAR(64)       NULL COMMENT 'NULL utk REKENING_BARU — barisnya memang belum ada',
  kode_rekening  VARCHAR(64)       NULL,
  uraian         TEXT          NOT NULL,
  kekurangan     DECIMAL(18,2) NOT NULL DEFAULT 0,
  status         ENUM('MENUNGGU','SELESAI','DITOLAK') NOT NULL DEFAULT 'MENUNGGU',
  tx_id          BIGINT UNSIGNED   NULL COMMENT 'transaksi pemicu (utk REKENING_BARU)',
  diminta_oleh   INT               NULL,
  diminta_username VARCHAR(64)     NULL COMMENT 'disalin supaya notif balik tetap terkirim walau user dihapus',
  diminta_at     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  selesai_at     DATETIME          NULL,
  INDEX idx_status (tahun_anggaran, status),
  INDEX idx_key (tahun_anggaran, anggaran_key, status),
  CONSTRAINT fk_bpm_user FOREIGN KEY (diminta_oleh) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='BLUD - Permintaan pergeseran / penambahan rekening dari bendahara';

-- Pejabat penanda tangan dokumen SPJ — migration-blud-pejabat.sql
-- Keputusan #29: nilainya DISALIN dari pk_pejabat, bukan di-JOIN hidup. Ganti
-- pejabat tahun depan tidak boleh mengubah SPJ tahun ini yang sudah bertanda
-- tangan — karena itu tidak ada FK ke pk_pejabat, `pk_pejabat_id` cuma jejak asal.
CREATE TABLE IF NOT EXISTS blud_pejabat (
  id             BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tahun_anggaran SMALLINT UNSIGNED NOT NULL,
  jabatan        ENUM('DIREKTUR','BENDAHARA','PPK') NOT NULL COMMENT 'peran di dokumen SPJ',
  nama           VARCHAR(128) NOT NULL,
  nip            VARCHAR(32)      NULL,
  pangkat        VARCHAR(64)      NULL,
  jabatan_teks   VARCHAR(191)     NULL COMMENT 'bunyi jabatan yang dicetak di blok tanda tangan',
  pk_pejabat_id  INT              NULL COMMENT 'jejak asal salinan — SENGAJA tanpa FK',
  disalin_at     DATETIME         NULL,
  updated_by     INT              NULL,
  updated_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_tahun_jabatan (tahun_anggaran, jabatan),
  CONSTRAINT fk_bpj_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='BLUD - Pejabat penanda tangan dokumen SPJ (salinan beku dari pk_pejabat)';

-- Rentang tanggal pengajuan GU per bulan — migration-blud-gu-periode.sql
-- Berkas Juni asli punya lembar `GU 1-26 Juni 2026` (bukan sebulan penuh). Bulan
-- lain bisa 2-3 pengajuan. Rentangnya tidak bisa diterka dari transaksi, jadi
-- dicatat; angka realisasinya tetap dihitung saat lembar dibuat.
CREATE TABLE IF NOT EXISTS blud_gu_periode (
  id             BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tahun_anggaran SMALLINT UNSIGNED NOT NULL,
  bulan          TINYINT UNSIGNED  NOT NULL,
  urutan         TINYINT UNSIGNED  NOT NULL DEFAULT 1 COMMENT 'GU ke-berapa dalam bulan itu',
  tgl_awal       DATE          NOT NULL,
  tgl_akhir      DATE          NOT NULL,
  no_surat       VARCHAR(64)       NULL,
  updated_by     INT               NULL,
  updated_at     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_gu (tahun_anggaran, bulan, urutan),
  INDEX idx_periode (tahun_anggaran, bulan, tgl_awal),
  CONSTRAINT fk_bgu_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='BLUD - Rentang tanggal pengajuan GU per bulan';

-- ═══════════════════════════════════════════════════════════════════════════
-- Rencana Aksi (modul baru — Migration 032)
-- ═══════════════════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS rencana_aksi (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tahun           SMALLINT UNSIGNED NOT NULL,
  level           ENUM('tujuan','sasaran','program','kegiatan','sub-kegiatan') NOT NULL,
  kode            VARCHAR(60) NULL DEFAULT NULL COMMENT 'Kode nomenklatur (1.02.02.2.01) — jangkar identitas lintas ganti nama (migration-renaksi-kode)',
  program         VARCHAR(255) NOT NULL,
  kegiatan        VARCHAR(255) NULL,
  sub_kegiatan    VARCHAR(255) NULL,
  indikator       VARCHAR(500) NOT NULL,
  jenis           ENUM('Akumulatif','Progres Positif','Progres Negatif','Pengulangan') NOT NULL DEFAULT 'Akumulatif',
  sasaran               VARCHAR(255) NULL,
  tujuan                VARCHAR(255) NULL COMMENT 'Parent reference untuk level=sasaran -> menunjuk nama Tujuan induk (Migration 042)',
  outcome_program       VARCHAR(500) NULL,
  outcome_kegiatan      VARCHAR(500) NULL,
  outcome_sub_kegiatan  VARCHAR(500) NULL,
  version         INT NOT NULL DEFAULT 0,
  satuan          VARCHAR(50)  NOT NULL DEFAULT 'Persen',
  target_rpjmd    DECIMAL(14,2) NOT NULL DEFAULT 0,
  target_tahunan  DECIMAL(14,2) NOT NULL DEFAULT 0,
  q1_target       DECIMAL(14,2) NOT NULL DEFAULT 0,
  q1_realisasi    DECIMAL(14,2) NULL DEFAULT NULL COMMENT 'NULL = belum diisi, 0 = nol nyata (migration-renaksi-realisasi-null)',
  q2_target       DECIMAL(14,2) NOT NULL DEFAULT 0,
  q2_realisasi    DECIMAL(14,2) NULL DEFAULT NULL,
  q3_target       DECIMAL(14,2) NOT NULL DEFAULT 0,
  q3_realisasi    DECIMAL(14,2) NULL DEFAULT NULL,
  q4_target       DECIMAL(14,2) NOT NULL DEFAULT 0,
  q4_realisasi    DECIMAL(14,2) NULL DEFAULT NULL,
  anggaran_nominal BIGINT      NULL DEFAULT NULL COMMENT 'Pagu anggaran (Rp) — hanya untuk level sub-kegiatan (Migration 040)',
  bulan_target    JSON         NULL DEFAULT NULL COMMENT '12 target bulanan (sub-kegiatan) — sumber derive q1-q4 target (Migration 041)',
  bulan_realisasi JSON         NULL DEFAULT NULL COMMENT '12 realisasi bulanan (sub-kegiatan) — reserved Realisasi menu (Migration 041)',
  induk_indikator_id INT UNSIGNED NULL DEFAULT NULL COMMENT 'Soft-FK rencana_aksi.id — baris indikator induk yang dijabarkan (NULL = belum diisi, data lama) — migration-renaksi-induk-indikator',
  pj_id           INT UNSIGNED NULL DEFAULT NULL COMMENT 'Soft-FK renaksi_pj.id — PJ global (migration-045-renaksi-pj)',
  created_by      INT          NULL,
  updated_by      INT          NULL,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_tahun_level_ind (tahun, level, indikator),
  INDEX idx_tahun_level (tahun, level),
  INDEX idx_tahun_level_prog (tahun, level, program),
  INDEX idx_tahun_level_kode (tahun, level, kode),
  INDEX idx_ra_induk_indikator (tahun, induk_indikator_id),
  INDEX idx_ra_pj (tahun, pj_id),
  CONSTRAINT fk_ra_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_ra_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Rencana Aksi - target & realisasi triwulan per indikator';

-- Catatan ganti nama entitas Renaksi (migration-renaksi-ganti-nama.sql) — docs/konsep/renaksi/CONCEPT-renaksi-terhubung.md §4.
-- Ditulis upsertRencanaAksi di transaksi yang sama dengan penjalaran nama; dibaca modul penyalin
-- (E-Anggaran, PK, IKI) untuk mengenali "berganti nama" alih-alih "hilang + baru". Tanpa status.
CREATE TABLE IF NOT EXISTS renaksi_ganti_nama (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tahun         SMALLINT UNSIGNED NOT NULL,
  level         ENUM('tujuan','sasaran','program','kegiatan','sub-kegiatan') NOT NULL,
  dari          VARCHAR(255) NOT NULL,
  ke            VARCHAR(255) NOT NULL,
  induk         VARCHAR(255) NULL COMMENT 'Induk langsung LAMA — membedakan entitas senama',
  induk_program VARCHAR(255) NULL COMMENT 'Program lama; hanya level sub-kegiatan',
  -- migration-renaksi-pindah-induk.sql (Tahap H). NULL = induk tidak berubah.
  induk_baru         VARCHAR(255) NULL COMMENT 'Induk langsung BARU bila pindah induk (kegiatan: program; sub: kegiatan)',
  induk_program_baru VARCHAR(255) NULL COMMENT 'Program BARU bila sub kegiatan pindah program',
  dicatat_pada  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  oleh          INT          NULL,
  INDEX idx_rgn_tahun (tahun, id),
  CONSTRAINT fk_rgn_oleh FOREIGN KEY (oleh) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Jejak ganti nama entitas Rencana Aksi untuk modul yang menyalin namanya';

-- Rincian pagu per sumber dana (migration-renaksi-pagu-sumber.sql) — docs/konsep/renaksi/CONCEPT-renaksi-pagu-rko.md.
-- `rencana_aksi.anggaran_nominal` = Σ pagu berlaku rincian, ditulis hanya oleh server.
CREATE TABLE IF NOT EXISTS rencana_aksi_pagu (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  rencana_aksi_id  INT UNSIGNED NOT NULL,
  sumber           VARCHAR(100) NOT NULL DEFAULT '' COMMENT 'Sumber dana; kosong = tanpa sumber (data lama)',
  pagu             BIGINT NULL COMMENT 'Pagu Murni (Rp)',
  pagu_perubahan   BIGINT NULL COMMENT 'Pagu Perubahan (Rp); NULL = belum diubah, berlaku Murni',
  urutan           SMALLINT NOT NULL DEFAULT 0,
  UNIQUE KEY uq_rap_baris_sumber (rencana_aksi_id, sumber),
  CONSTRAINT fk_rap_baris FOREIGN KEY (rencana_aksi_id) REFERENCES rencana_aksi(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Rincian pagu baris indikator sub kegiatan Rencana Aksi per sumber dana';

CREATE TABLE IF NOT EXISTS renaksi_pagu_perubahan (
  tahun         SMALLINT UNSIGNED NOT NULL PRIMARY KEY,
  dimulai_pada  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  dimulai_oleh  INT NULL,
  CONSTRAINT fk_rpp_oleh FOREIGN KEY (dimulai_oleh) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Tahun Rencana Aksi yang sudah memasuki babak Pagu Perubahan (Murni dibekukan)';

-- RAB sub kegiatan (migration-renaksi-rab.sql) — docs/konsep/renaksi/CONCEPT-renaksi-rab.md.
-- Nama program/kegiatan/sub kegiatan ikut ditulis saat entitas Renaksi berganti nama (jalarkanNamaRab).
CREATE TABLE IF NOT EXISTS renaksi_rab (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tahun         SMALLINT UNSIGNED NOT NULL,
  program       VARCHAR(255) NOT NULL,
  kegiatan      VARCHAR(255) NOT NULL DEFAULT '',
  sub_kegiatan  VARCHAR(255) NOT NULL,
  judul         VARCHAR(200) NOT NULL DEFAULT '' COMMENT 'Nama rangkaian kegiatan; kosong = RAB utama sub kegiatan',
  jenis         ENUM('MURNI','PERUBAHAN') NOT NULL DEFAULT 'MURNI',
  sumber        VARCHAR(100) NOT NULL DEFAULT '' COMMENT 'Sumber dana; kosong = tidak dibedakan',
  pagu          BIGINT NULL COMMENT 'Pagu dokumen (Rp); NULL = belum diisi',
  status        ENUM('DRAFT','FINAL') NOT NULL DEFAULT 'DRAFT',
  catatan       VARCHAR(500) NULL,
  version       INT NOT NULL DEFAULT 0,
  final_pada    DATETIME NULL,
  final_oleh    INT NULL,
  created_by    INT NULL,
  updated_by    INT NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_rab_tahun_sub (tahun, sub_kegiatan(100)),
  CONSTRAINT fk_rab_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_rab_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_rab_final_oleh FOREIGN KEY (final_oleh) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Dokumen RAB sub kegiatan Rencana Aksi (satu sub kegiatan boleh banyak dokumen)';

CREATE TABLE IF NOT EXISTS renaksi_rab_baris (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  rab_id        INT UNSIGNED NOT NULL,
  urutan        INT NOT NULL,
  uid           CHAR(12) NOT NULL DEFAULT '' COMMENT 'Identitas baris lintas simpanan (a-z0-9), unik per dokumen - bahan penggabungan bentrok',
  tipe          ENUM('KELOMPOK','RINCIAN') NOT NULL,
  tingkat       TINYINT UNSIGNED NOT NULL DEFAULT 1 COMMENT 'Kedalaman baris KELOMPOK, 1 = teratas (rincian selalu 1)',
  uraian        VARCHAR(500) NOT NULL,
  rekening_kode VARCHAR(64) NULL COMMENT 'Kode rekening belanja; teks, dari Master Akun atau ketikan',
  rekening_nama VARCHAR(255) NULL,
  koefisien     JSON NULL COMMENT '[{"n":240,"s":"orang"},{"n":3,"s":"kali"}], maks 4 faktor; NULL = volume diketik',
  volume        DECIMAL(14,2) NULL COMMENT 'Hasil kali koefisien bila ada (ditulis server), kalau tidak isian',
  satuan        VARCHAR(50) NULL,
  harga_satuan  BIGINT NULL,
  jumlah        BIGINT NULL COMMENT '= ROUND(volume x harga_satuan), ditulis server',
  keterangan    VARCHAR(255) NULL,
  INDEX idx_rab_baris (rab_id, urutan),
  UNIQUE KEY uq_rab_baris_uid (rab_id, uid),
  CONSTRAINT fk_rab_baris FOREIGN KEY (rab_id) REFERENCES renaksi_rab(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Baris dokumen RAB: kelompok (judul) dan rincian (volume x harga); rincian milik kelompok terdekat di atasnya';

-- ═══════════════════════════════════════════════════════════════════════════
-- Role Promotion Ladder (modul baru — Migration 037)
-- Konsep: docs/session/ROLE_PROMOTION_CONCEPT.md
-- ═══════════════════════════════════════════════════════════════════════════

-- Generic kv settings (bootstrap flag, future toggles).
CREATE TABLE IF NOT EXISTS system_settings (
  `key`      VARCHAR(100)  NOT NULL PRIMARY KEY,
  `val`      TEXT          NULL,
  updated_at DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Generic system settings (kv); bootstrap flag dst';

INSERT IGNORE INTO system_settings (`key`, `val`)
VALUES ('bootstrap_super_admin_used_at', NULL);

-- Recovery flag: NULL=belum pernah, datetime=sudah pernah dipakai (single-use).
-- Dipakai scripts/promotion-recovery.js — break-glass all-SA-locked emergency.
INSERT IGNORE INTO system_settings (`key`, `val`)
VALUES ('recovery_used_at', NULL);

-- Lifecycle: PENDING → COOLDOWN → COMPLETED (atau REJECTED / EXPIRED / CANCELLED).
-- FK user_id + approved_by → users.id (signed INT, match `rekap_pk.saved_by` pattern).
CREATE TABLE IF NOT EXISTS role_promotion_requests (
  id              INT UNSIGNED   NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id         INT            NOT NULL,
  from_role       VARCHAR(50)    NOT NULL,
  to_role         VARCHAR(50)    NOT NULL,
  reason          VARCHAR(1000)  NOT NULL DEFAULT '',
  status          ENUM('PENDING','COOLDOWN','COMPLETED','REJECTED','EXPIRED','CANCELLED')
                                 NOT NULL DEFAULT 'PENDING',
  approved_by     INT            NULL,
  approved_at     DATETIME       NULL,
  cooldown_until  DATETIME       NULL,
  completed_at    DATETIME       NULL,
  rejected_reason VARCHAR(500)   NULL,
  is_bootstrap    TINYINT(1)     NOT NULL DEFAULT 0,
  ip_address      VARCHAR(45)    NULL,
  user_agent      VARCHAR(250)   NULL,
  created_at      DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_prr_user_status     (user_id, status),
  INDEX idx_prr_status_cooldown (status, cooldown_until),
  INDEX idx_prr_status_created  (status, created_at),
  CONSTRAINT fk_prr_user
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_prr_approver
    FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Role promotion requests — multi-layer security ladder';

-- ═══════════════════════════════════════════════════════════════════════════
-- Email Log (Migration 038)
-- Konsep: docs/session/EMAIL_NOTIF_CONCEPT.md
-- Replaces app_config row counter `email_sent_*` (lebih akurat + audit trail).
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS email_log (
  id          BIGINT       AUTO_INCREMENT PRIMARY KEY,
  sent_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  recipient   VARCHAR(255) NOT NULL,
  subject     VARCHAR(500) NOT NULL,
  event_type  VARCHAR(64)  NOT NULL,
  status      ENUM('SENT','FAILED','SKIPPED_TOGGLE','SKIPPED_NO_CREDS','SKIPPED_NO_PROVIDER') NOT NULL,
  error_msg   TEXT         NULL,
  INDEX idx_email_log_sent_at    (sent_at),
  INDEX idx_email_log_event_type (event_type),
  INDEX idx_email_log_status     (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Email audit trail per kirim — replaces app_config row counter';

-- Toggle Promotion events (migration 038) — appended ke seed app_config existing
INSERT IGNORE INTO app_config (`key`, value) VALUES
  ('email_notif_promotion_new_request', 'true'),
  ('email_notif_promotion_approved',    'true'),
  ('email_notif_promotion_rejected',    'true'),
  ('email_notif_promotion_bootstrap',   'true');

-- ═══════════════════════════════════════════════════════════════════════════
-- Buku Besar Aset (BBA) — modul baru (migration-inventaris-modal.sql + migration-rename-buku-besar-aset.sql)
-- Register belanja modal lintas-tahun + lifecycle status. canonical_id stabil
-- lintas-tahun (UNIQUE per (canonical_id, tahun_anggaran)); version = optimistic
-- lock per-row (L48 CAS). Konsep: docs/session/buku-besar-aset/CONCEPT.md.
-- ═══════════════════════════════════════════════════════════════════════════

-- BBA Master Barang (migration-bba-barang-proses.sql, docs/konsep/bba/CONCEPT-bba-perencanaan.md §5).
-- Jenis barang di tingkat perencanaan ("Laptop", "Kursi Roda") — kunci riwayat beli & eksisting.
-- Nama dirapikan `rapikanNamaBarang` (lib/bba/barang.ts); kolasi ci menolak kembar beda huruf.
-- Dibuat SEBELUM buku_besar_aset karena fk_bba_barang menunjuk ke sini.
CREATE TABLE IF NOT EXISTS bba_barang (
  id                INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nama              VARCHAR(160) NOT NULL,
  kategori_aset     VARCHAR(64)  NULL,
  kategori_id       INT UNSIGNED NULL,
  jenis_kategori_id INT UNSIGNED NULL,
  kategori          VARCHAR(100) NULL,
  jenis_kategori    VARCHAR(255) NULL,
  kode_rekening     VARCHAR(64)  NULL,
  kelompok_kib      VARCHAR(128) NULL,
  satuan            VARCHAR(32)  NULL,
  created_by        INT          NULL,
  created_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_bba_barang_nama (nama),
  KEY idx_bbg_kat_id (kategori_id),
  KEY idx_bbg_jenis_id (jenis_kategori_id),
  KEY idx_bbg_kategori (kategori),
  CONSTRAINT fk_bba_barang_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='BBA — master jenis barang (kunci riwayat beli & eksisting)';

CREATE TABLE IF NOT EXISTS buku_besar_aset (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  canonical_id      VARCHAR(20)     NOT NULL DEFAULT '',
  tahun_anggaran    SMALLINT        NOT NULL,
  -- migration-bba-import-usulan: provenance asal-usulan (origin USULAN)
  origin            ENUM('MANUAL','USULAN') NOT NULL DEFAULT 'MANUAL',
  usulan_item_id    INT             NULL,
  usulan_no         VARCHAR(30)     NULL,
  usulan_keputusan  ENUM('DISETUJUI','DITOLAK') NULL,
  ditolak_oleh      ENUM('ADMIN','KASUBAG','KABAG') NULL,
  sub_bidang        VARCHAR(50)     NULL,
  kode_rekening     VARCHAR(64)     NULL,
  uraian            TEXT            NOT NULL,
  kategori_aset     VARCHAR(64)     NULL,
  kategori_id       INT UNSIGNED    NULL,
  jenis_kategori_id INT UNSIGNED    NULL,
  kategori          VARCHAR(100)    NULL,
  jenis_kategori    VARCHAR(255)    NULL,
  kelompok_kib      VARCHAR(128)    NULL,
  -- migration-bba-barang-proses: jenis barang (Master Barang); NULL = belum ditautkan
  barang_id         INT UNSIGNED    NULL,
  -- migration-bba-rencana (Tahap D buku aset): NULL = rencana lama belum digolongkan
  jenis_rencana     ENUM('PENGGANTIAN','PENAMBAHAN','PENGADAAN_BARU','PEMELIHARAAN','REHAB') NULL,
  alasan            VARCHAR(1000)   NULL,
  sumber_anggaran   ENUM('BLUD','APBD','DAK','LAINNYA') NOT NULL DEFAULT 'BLUD',
  vol               DECIMAL(18,2)   NOT NULL DEFAULT 0,
  satuan            VARCHAR(32)     NULL,
  harga             DECIMAL(18,2)   NOT NULL DEFAULT 0,
  nilai_rencana     DECIMAL(18,2)   NOT NULL DEFAULT 0,
  status            ENUM('DIRENCANAKAN','DIPROSES','REALISASI_PENUH','REALISASI_SEBAGIAN','TIDAK_TEREALISASI')
                    NOT NULL DEFAULT 'DIRENCANAKAN',
  -- Tanda "masuk anggaran" oleh Perencanaan (migration-bba-rencana); vol/nilai = yang didanai
  anggaran          ENUM('BELUM','DIDANAI','TIDAK_DIDANAI') NOT NULL DEFAULT 'BELUM',
  anggaran_vol      DECIMAL(18,2)   NULL,
  anggaran_nilai    DECIMAL(18,2)   NULL,
  anggaran_pada     DATETIME        NULL,
  anggaran_oleh     INT             NULL,
  -- DIPROSES = sudah dipesan/dikontrak, barang belum diterima (CONCEPT-bba-perencanaan §5.2)
  tgl_proses        DATE            NULL,
  nilai_realisasi   DECIMAL(18,2)   NOT NULL DEFAULT 0,
  vol_realisasi     DECIMAL(18,2)   NOT NULL DEFAULT 0,
  tgl_realisasi     DATE            NULL,
  penanggung_jawab  VARCHAR(128)    NULL,
  dpa_row_id        VARCHAR(64)     NULL,
  dpa_versi_tanggal DATE            NULL,
  keterangan        TEXT            NULL,
  version           INT             NOT NULL DEFAULT 0,
  created_by        INT             NULL,
  updated_by        INT             NULL,
  created_at        DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  asal_rencana_id   BIGINT UNSIGNED NULL COMMENT 'Disalin dari rencana tahun lalu yang tidak didanai',
  PRIMARY KEY (id),
  UNIQUE KEY uq_im_canonical_tahun (canonical_id, tahun_anggaran),
  KEY idx_bba_anggaran (tahun_anggaran, anggaran),
  KEY idx_bba_asal_rencana (asal_rencana_id),
  UNIQUE KEY uq_bba_usulan_item (usulan_item_id),
  KEY idx_im_tahun        (tahun_anggaran),
  KEY idx_im_canonical    (canonical_id),
  KEY idx_im_status       (status),
  KEY idx_im_tahun_status (tahun_anggaran, status),
  KEY idx_bba_barang      (barang_id),
  KEY idx_bba_kat_id      (kategori_id),
  KEY idx_bba_jenis_id    (jenis_kategori_id),
  KEY idx_bba_kategori    (kategori),
  KEY idx_bba_kode_rek    (kode_rekening),
  CONSTRAINT fk_im_created FOREIGN KEY (created_by)     REFERENCES users(id)            ON DELETE SET NULL,
  CONSTRAINT fk_im_updated FOREIGN KEY (updated_by)     REFERENCES users(id)            ON DELETE SET NULL,
  CONSTRAINT fk_bba_barang FOREIGN KEY (barang_id)      REFERENCES bba_barang(id)       ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='Buku Besar Aset (BBA) — register belanja modal lintas-tahun + lifecycle status';

INSERT IGNORE INTO app_config (`key`, value) VALUES ('app_status_buku_besar_aset', 'online');

-- Master Kategori Induk, Kelompok KIB & Jenis Kategori (BBA) — migration-bba-master-kategori.sql
CREATE TABLE IF NOT EXISTS bba_kategori_induk (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nama       VARCHAR(100) NOT NULL,
  bawaan     TINYINT(1)   NOT NULL DEFAULT 0,
  urutan     INT          NOT NULL DEFAULT 0,
  created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_bba_kat_induk_nama (nama)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='Master kategori induk BBA (Barang dan Jasa, Modal, Pegawai, kustom)';

INSERT IGNORE INTO bba_kategori_induk (nama, bawaan, urutan) VALUES
  ('Barang dan Jasa', 1, 1),
  ('Modal',           1, 2),
  ('Pegawai',         1, 3);

-- Dua tingkat sejak migration-bba-sub-kelompok.sql: golongan resmi (induk_id NULL) dan sub kelompok di bawahnya.
-- `ruas` = ruas kode rekening belanja modal yang jatuh ke kelompok itu; cermin SUSUNAN_KELOMPOK_KIB (lib/bba/kategori.ts).
CREATE TABLE IF NOT EXISTS bba_kelompok_kib (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nama       VARCHAR(128) NOT NULL,
  induk_id   INT UNSIGNED NULL COMMENT 'Terisi = sub kelompok di bawah golongan ini',
  golongan   CHAR(1)      NULL COMMENT 'Golongan KIB A–F (hanya tingkat atas)',
  ruas       VARCHAR(64)  NULL COMMENT 'Ruas kode rekening belanja modal: 2.07, 5, atau beberapa dipisah koma',
  bawaan     TINYINT(1)   NOT NULL DEFAULT 0,
  urutan     INT          NOT NULL DEFAULT 0,
  created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_bba_kelompok_kib_nama (nama),
  KEY idx_bkk_induk (induk_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='Master Golongan KIB & sub kelompok BBA untuk belanja Modal';

INSERT IGNORE INTO bba_kelompok_kib (nama, golongan, ruas, bawaan, urutan) VALUES
  ('TANAH',                             'A',  '1',      1, 1),
  ('PERALATAN DAN MESIN',               'B',  '2',      1, 2),
  ('GEDUNG DAN BANGUNAN',               'C',  '3',      1, 3),
  ('JALAN, IRIGASI, DAN JARINGAN',      'D',  '4',      1, 4),
  ('ASET TETAP LAINNYA',                'E',  '5',      1, 5),
  ('KONSTRUKSI DALAM PENGERJAAN (KDP)', 'F',  NULL,     1, 6),
  ('ASET TAK BERWUJUD',                 NULL, '6,5.08', 0, 7),
  ('ALAT BESAR',                        NULL, '2.01',   0, 21),
  ('KENDARAAN',                         NULL, '2.02',   0, 22),
  ('ALAT BENGKEL & UKUR',               NULL, '2.03',   0, 23),
  ('ALAT KANTOR & RUMAH TANGGA',        NULL, '2.05',   0, 25),
  ('STUDIO & KOMUNIKASI',               NULL, '2.06',   0, 26),
  ('ALKES & ALDOK',                     NULL, '2.07',   1, 27),
  ('KOMPUTER',                          NULL, '2.10',   0, 30);

UPDATE bba_kelompok_kib s JOIN bba_kelompok_kib p ON p.nama = 'PERALATAN DAN MESIN'
   SET s.induk_id = p.id
 WHERE s.ruas LIKE '2.%' AND s.induk_id IS NULL;

CREATE TABLE IF NOT EXISTS bba_kategori_aset (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  kategori_id   INT UNSIGNED NOT NULL,
  nama          VARCHAR(255) NOT NULL,
  kode_rekening VARCHAR(64)  NULL,
  kelompok_kib  VARCHAR(128) NULL,
  urutan        INT          NOT NULL DEFAULT 0,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_bka_induk (kategori_id),
  KEY idx_bka_induk_nama (kategori_id, nama),
  KEY idx_bka_kode (kode_rekening),
  KEY idx_bka_kelompok_kib (kelompok_kib),
  CONSTRAINT fk_bka_induk FOREIGN KEY (kategori_id) REFERENCES bba_kategori_induk(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='Master jenis kategori BBA (level 2) — kode rekening BLUD & kelompok KIB';

INSERT INTO bba_kategori_aset (kategori_id, nama, kode_rekening, kelompok_kib, urutan)
SELECT i.id, v.nama, NULL, v.nama, v.urutan
FROM bba_kategori_induk i
JOIN (
  SELECT 'TANAH' AS nama, 1 AS urutan UNION ALL
  SELECT 'PERALATAN DAN MESIN', 2 UNION ALL
  SELECT 'GEDUNG DAN BANGUNAN', 3 UNION ALL
  SELECT 'JALAN, IRIGASI, DAN JARINGAN', 4 UNION ALL
  SELECT 'KONSTRUKSI DALAM PENGERJAAN (KDP)', 5 UNION ALL
  SELECT 'ALKES & ALDOK', 6
) v
WHERE i.nama = 'Modal'
  AND NOT EXISTS (
    SELECT 1 FROM bba_kategori_aset k WHERE k.kategori_id = i.id AND k.nama = v.nama
  );

-- BBA referensi harga + bukti dukung per item (migration-bba-referensi-bukti.sql,
-- docs/konsep/bba/CONCEPT-bba-perencanaan.md §4). Referensi ditulis ulang tiap Simpan item (satu
-- transaksi + CAS item); bukti ditulis per aksi tanpa menaikkan version item. Hapus bukti
-- = lepas catatan, berkas Drive tetap. Aturan "sah"/kelengkapan di lib/bba/referensi.ts.
CREATE TABLE IF NOT EXISTS bba_referensi_harga (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  aset_id       BIGINT UNSIGNED NOT NULL,
  urutan        TINYINT UNSIGNED NOT NULL DEFAULT 1,
  sumber        ENUM('EKATALOG','TOKO_DARING','TOKO_LURING','LAINNYA') NOT NULL DEFAULT 'LAINNYA',
  nama_penyedia VARCHAR(255)  NULL,
  merk_tipe     VARCHAR(160)  NULL COMMENT 'Tahap D buku aset — dibaca lagi sebagai pembelian sebelumnya',
  url           VARCHAR(2048) NULL,
  harga         DECIMAL(18,2) NULL,
  tgl_cek       DATE          NULL,
  file_id       VARCHAR(64)   NULL COMMENT 'Soft-FK uploaded_files.file_id (context buku_besar_aset) — tangkapan layar/nota',
  penawaran_item_id BIGINT UNSIGNED NULL COMMENT 'Soft-FK bba_penawaran_item.id — jejak salinan dari penawaran',
  PRIMARY KEY (id),
  KEY idx_bra_aset (aset_id, urutan),
  CONSTRAINT fk_bra_aset FOREIGN KEY (aset_id) REFERENCES buku_besar_aset(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='BBA — referensi harga per item (survei harga); ditulis ulang tiap Simpan item';

-- BBA revamp Tahap 5 — Penawaran Rekanan (migration-bba-penawaran.sql). Sesudah bba_barang (FK barang_id).
CREATE TABLE IF NOT EXISTS bba_penawaran (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  rekanan           VARCHAR(160) NOT NULL,
  pic_kontak        VARCHAR(255) NULL COMMENT 'Bentuk lama PIC & kontak satu kolom — tidak ditulis lagi (pic_nama + kontak)',
  pic_nama          VARCHAR(160) NULL COMMENT 'Nama PIC rekanan pada surat ini (migration-bba-penawaran-master.sql)',
  kontak            VARCHAR(255) NULL COMMENT 'Telepon / email PIC',
  nomor_surat       VARCHAR(120) NULL,
  tgl_surat         DATE         NOT NULL,
  berlaku_sampai    DATE         NULL COMMENT 'NULL = tanpa batas tertulis',
  masa_berlaku_teks VARCHAR(60)  NULL COMMENT 'Bunyi masa berlaku di surat; penentu tetap berlaku_sampai',
  jenis_surat       VARCHAR(80)  NULL COMMENT 'Jenis surat (daftar Matriks atau ketik sendiri); NULL = dianggap surat berharga',
  kategori_id       INT UNSIGNED NULL,
  jenis_kategori_id INT UNSIGNED NULL,
  kategori          VARCHAR(100) NULL,
  jenis_kategori    VARCHAR(255) NULL,
  kode_rekening     VARCHAR(64)  NULL,
  kelompok_kib      VARCHAR(128) NULL,
  file_id           VARCHAR(64)  NULL COMMENT 'Bentuk lama satu berkas surat — tidak ditulis lagi (bba_penawaran_lampiran)',
  catatan           VARCHAR(1000) NULL COMMENT 'Syarat & pengecualian',
  status_tindak_lanjut ENUM('MENUNGGU_PRESENTASI','MENUNGGU_DEMO','PERLU_TELAAH','LANJUT','ARSIP','DITOLAK') NULL,
  version           INT UNSIGNED NOT NULL DEFAULT 0,
  created_by        INT          NULL,
  updated_by        INT          NULL,
  created_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_bpw_tgl (tgl_surat),
  KEY idx_bpw_rekanan (rekanan),
  KEY idx_bpw_kat_id (kategori_id),
  KEY idx_bpw_jenis_id (jenis_kategori_id),
  KEY idx_bpw_kategori (kategori),
  CONSTRAINT fk_bpw_dibuat FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_bpw_diubah FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='BBA — surat penawaran rekanan (gudang harga untuk referensi rencana)';

-- BBA Penawaran master — lampiran surat (migration-bba-penawaran-master.sql, CONCEPT-bba-penawaran-master §3).
CREATE TABLE IF NOT EXISTS bba_penawaran_lampiran (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  penawaran_id BIGINT UNSIGNED NOT NULL,
  file_id      VARCHAR(64)  NOT NULL COMMENT 'Soft-FK uploaded_files.file_id (context buku_besar_aset)',
  nama         VARCHAR(200) NOT NULL COMMENT 'Nama berkas saat diunggah',
  jenis        ENUM('DOKUMEN','FOTO') NOT NULL DEFAULT 'DOKUMEN' COMMENT 'Dari ekstensi nama berkas',
  urutan       SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  created_by   INT          NULL,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_bpl_surat (penawaran_id, urutan),
  KEY idx_bpl_file (file_id),
  CONSTRAINT fk_bpl_surat FOREIGN KEY (penawaran_id) REFERENCES bba_penawaran(id) ON DELETE CASCADE,
  CONSTRAINT fk_bpl_dibuat FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='BBA — lampiran surat penawaran (≤ 10 per surat); hapus = lepas catatan, berkas Drive tetap';

CREATE TABLE IF NOT EXISTS bba_penawaran_item (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  penawaran_id BIGINT UNSIGNED NOT NULL,
  barang_id    INT UNSIGNED  NULL COMMENT 'NULL = belum ditautkan ke Master Barang',
  nama_barang  VARCHAR(255)  NOT NULL COMMENT 'Teks asli di surat',
  merk         VARCHAR(80)   NULL COMMENT 'Merk; merk_tipe kini berarti Tipe',
  merk_tipe    VARCHAR(160)  NULL,
  spesifikasi  VARCHAR(500)  NULL,
  satuan       VARCHAR(40)   NULL,
  harga_satuan DECIMAL(18,2) NULL COMMENT 'NULL = surat belum mencantumkan harga',
  status_pajak ENUM('TERMASUK','BELUM','BEBAS','TIDAK_DISEBUT') NULL,
  tautan       VARCHAR(500)  NULL COMMENT 'Link e-Katalog / referensi — ikut tersalin ke referensi rencana',
  garansi      VARCHAR(120)  NULL,
  urutan       SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  KEY idx_bpwi_penawaran (penawaran_id, urutan),
  KEY idx_bpwi_barang (barang_id),
  CONSTRAINT fk_bpwi_penawaran FOREIGN KEY (penawaran_id) REFERENCES bba_penawaran(id) ON DELETE CASCADE,
  CONSTRAINT fk_bpwi_barang FOREIGN KEY (barang_id) REFERENCES bba_barang(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='BBA — item per surat penawaran; dibandingkan per barang × satuan';

-- Potret tiap kiriman laporan BBA ke Drive (migration-bba-drive-potret.sql, docs/konsep/bba/CONCEPT-bba-drive-balik.md §6A):
-- "asal" gabung tiga arah saat perubahan di Drive dibawa balik. Tidak dirujuk tabel lain; dipangkas aplikasi.
CREATE TABLE IF NOT EXISTS bba_drive_potret (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  kunci        VARCHAR(40)  NOT NULL COMMENT 'Kunci berkas laporan, mis. rencana:2026',
  md5          CHAR(32)     NOT NULL COMMENT 'md5Checksum isi berkas yang diunggah (jawaban Drive)',
  revisi       VARCHAR(255) NULL     COMMENT 'headRevisionId hasil unggahan',
  dikirim_pada DATETIME     NOT NULL,
  isi          JSON         NOT NULL COMMENT 'Potret bentuk baku: lembar → id → kolom → nilai (lib/bba/drive-balik.ts)',
  PRIMARY KEY (id),
  KEY idx_bdp_kunci (kunci, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='BBA — potret tiap kiriman laporan ke Drive (asal gabung tiga arah)';

CREATE TABLE IF NOT EXISTS bba_lampiran (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  aset_id     BIGINT UNSIGNED NOT NULL,
  jenis       ENUM('BUKTI_BELI','BAST','FOTO','LAINNYA') NOT NULL,
  nama        VARCHAR(255)  NOT NULL,
  url         VARCHAR(2048) NULL,
  file_id     VARCHAR(64)   NULL COMMENT 'Soft-FK uploaded_files.file_id (context buku_besar_aset)',
  keterangan  VARCHAR(500)  NULL,
  created_by  INT           NULL,
  created_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_bl_aset (aset_id, jenis),
  CONSTRAINT fk_bl_aset FOREIGN KEY (aset_id)    REFERENCES buku_besar_aset(id) ON DELETE CASCADE,
  CONSTRAINT fk_bl_user FOREIGN KEY (created_by) REFERENCES users(id)          ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='BBA — bukti dukung per item; ditulis per aksi (tambah/hapus), hapus tidak menyentuh Drive';

-- BBA kondisi eksisting (migration-bba-eksisting.sql, docs/konsep/bba/CONCEPT-bba-perencanaan.md §6).
-- Tiap pendataan = baris baru; yang berlaku = terbaru per barang × lokasi (lib/bba/eksisting.ts).
-- Tanggal sama menimpa (uq_be_cek). digabung_* = jejak Gabungkan barang ("perlu didata ulang").
CREATE TABLE IF NOT EXISTS bba_lokasi (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nama       VARCHAR(160) NOT NULL,
  urutan     INT          NOT NULL DEFAULT 0,
  -- Tahap C (migration-bba-ruang.sql). gedung_aset_id = soft-FK bba_aset golongan C (diperiksa aplikasi,
  -- L68) — FK sungguhan membuat bba_lokasi & bba_aset saling bergantung dan berkas ini tak bisa dijalankan ulang.
  gedung_aset_id BIGINT UNSIGNED NULL COMMENT 'Gedung (bba_aset golongan C) tempat ruangan ini — Kode Gedung di kop KIR',
  luas       DECIMAL(10,2) NULL COMMENT 'Luas ruangan (m²) — kop KIR',
  pj_nama    VARCHAR(120) NULL COMMENT 'Penanggung Jawab Ruangan — tanda tangan KIR',
  pj_nip     VARCHAR(40)  NULL,
  created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_bba_lokasi_nama (nama),
  KEY idx_bba_lokasi_gedung (gedung_aset_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='BBA — master ruangan (Buku Aset, KIR). bba_eksisting (Tahap 3) dipensiunkan di Tahap C: tidak dipakai aplikasi lagi';

CREATE TABLE IF NOT EXISTS bba_eksisting (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  barang_id     INT UNSIGNED NOT NULL,
  lokasi_id     INT UNSIGNED NOT NULL,
  baik          INT UNSIGNED NOT NULL DEFAULT 0,
  rusak_ringan  INT UNSIGNED NOT NULL DEFAULT 0,
  rusak_berat   INT UNSIGNED NOT NULL DEFAULT 0,
  tgl_cek       DATE         NOT NULL,
  catatan       VARCHAR(500) NULL,
  file_id       VARCHAR(64)  NULL COMMENT 'Soft-FK uploaded_files.file_id (context buku_besar_aset) — foto pendataan',
  digabung_dari VARCHAR(160) NULL COMMENT 'Nama barang asal bila baris ini dipindah oleh Gabungkan barang',
  digabung_pada DATETIME     NULL,
  created_by    INT          NULL,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_be_cek (barang_id, lokasi_id, tgl_cek),
  KEY idx_be_lokasi (lokasi_id, tgl_cek),
  CONSTRAINT fk_be_barang FOREIGN KEY (barang_id)  REFERENCES bba_barang(id) ON DELETE RESTRICT,
  CONSTRAINT fk_be_lokasi FOREIGN KEY (lokasi_id)  REFERENCES bba_lokasi(id) ON DELETE RESTRICT,
  CONSTRAINT fk_be_user   FOREIGN KEY (created_by) REFERENCES users(id)      ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='BBA — pendataan kondisi eksisting (riwayat; yang berlaku = terbaru per barang × lokasi)';

-- BBA penerimaan barang per rencana (migration-bba-penerimaan.sql, Tahap E §7.4/§15). Realisasi rencana
-- = Σ baris ini, ditulis HANYA jalur penerimaan. "Yang dibeli" = salinan (baris referensi berganti id tiap
-- Simpan item). Didefinisikan sebelum bba_aset karena bba_aset.penerimaan_id merujuknya.
CREATE TABLE IF NOT EXISTS bba_penerimaan (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  rencana_id       BIGINT UNSIGNED NOT NULL,
  tgl              DATE          NOT NULL,
  vol              DECIMAL(18,2) NOT NULL,
  harga_satuan     DECIMAL(18,2) NOT NULL,
  nilai            DECIMAL(18,2) NOT NULL COMMENT 'vol × harga satuan saat dicatat; data lama = nilai realisasi apa adanya',
  referensi_urutan TINYINT UNSIGNED NULL COMMENT 'Referensi ke-n yang dipilih; NULL = beli di tempat lain',
  merk_tipe        VARCHAR(160)  NULL,
  penyedia         VARCHAR(255)  NULL,
  url              VARCHAR(2048) NULL,
  catatan          VARCHAR(500)  NULL,
  pindahan         TINYINT(1)    NOT NULL DEFAULT 0 COMMENT '1 = realisasi lama dipindah migrasi — barangnya sudah di KIB provinsi, tidak masuk antrean',
  created_by       INT           NULL,
  created_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_bpn_rencana (rencana_id, tgl),
  CONSTRAINT fk_bpn_rencana FOREIGN KEY (rencana_id) REFERENCES buku_besar_aset(id) ON DELETE RESTRICT,
  CONSTRAINT fk_bpn_oleh FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='BBA — penerimaan barang per rencana (bertahap); realisasi rencana = Σ baris ini';

-- BBA buku aset per register (migration-bba-aset.sql, docs/konsep/bba/CONCEPT-bba-buku-aset.md §5/§15).
-- Satu baris = satu register KIB provinsi. Kolom yang disaring/dijumlah berdiri sendiri; sisa
-- kolom KIB per golongan di JSON `kib` (definisinya lib/bba/kib.ts). Tidak pernah dihapus fisik:
-- aset yang dihapus berstatus DIHAPUS (§7.6).
CREATE TABLE IF NOT EXISTS bba_aset (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  golongan         ENUM('A','B','C','D','E','F') NOT NULL,
  kode_barang      VARCHAR(80)   NULL COMMENT 'Kode lengkap provinsi (memuat tahun perolehan); NULL = belum teregister',
  register         VARCHAR(20)   NULL,
  kunci_impor      VARCHAR(400)  NULL COMMENT 'Pencocok impor ulang: kode|register (KIB F: isinya) — lib/bba/kib-baca.ts kunciImpor',
  kode_objek       VARCHAR(40)   NULL COMMENT 'Diurai dari kode barang: 1.3.3.01.01.02.001',
  tahun_perolehan  SMALLINT      NULL,
  nama_resmi       VARCHAR(255)  NOT NULL,
  nama             VARCHAR(255)  NULL COMMENT 'Nama sehari-hari (dari Keterangan saat impor pertama, bisa diubah)',
  barang_id        INT UNSIGNED  NULL,
  -- Tahap E (migration-bba-penerimaan): lahir dari penerimaan ini — antrean "diterima, belum dicatat"
  penerimaan_id    BIGINT UNSIGNED NULL COMMENT 'Lahir dari penerimaan ini (antrean "diterima, belum dicatat")',
  lokasi_id        INT UNSIGNED  NULL,
  kib              JSON          NOT NULL,
  harga            DECIMAL(18,2) NOT NULL DEFAULT 0,
  asal_usul        VARCHAR(120)  NULL,
  keterangan       VARCHAR(500)  NULL,
  kondisi          ENUM('B','RR','RB') NULL,
  kondisi_tgl      DATE          NULL,
  kondisi_oleh     INT           NULL,
  kondisi_sumber   ENUM('IMPOR','CEK') NULL COMMENT 'IMPOR = dari sistem provinsi, belum dicek (§5.3)',
  status           ENUM('AKTIF','DIHAPUS') NOT NULL DEFAULT 'AKTIF',
  siap_dihapus     TINYINT(1)    NOT NULL DEFAULT 0 COMMENT 'Diganti lewat rencana penggantian yang sudah diterima',
  hapus_sk_nomor   VARCHAR(80)   NULL,
  hapus_sk_tgl     DATE          NULL,
  version          INT UNSIGNED  NOT NULL DEFAULT 0,
  created_by       INT           NULL,
  updated_by       INT           NULL,
  created_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_bba_aset_kunci (kunci_impor),
  KEY idx_bba_aset_kode (kode_barang, register),
  KEY idx_bba_aset_golongan (golongan, status),
  KEY idx_bba_aset_barang (barang_id),
  KEY idx_bba_aset_lokasi (lokasi_id),
  KEY idx_bba_aset_tahun (tahun_perolehan),
  KEY idx_bba_aset_penerimaan (penerimaan_id),
  CONSTRAINT fk_bba_aset_penerimaan FOREIGN KEY (penerimaan_id) REFERENCES bba_penerimaan(id) ON DELETE RESTRICT,
  CONSTRAINT fk_bba_aset_barang FOREIGN KEY (barang_id) REFERENCES bba_barang(id) ON DELETE RESTRICT,
  CONSTRAINT fk_bba_aset_lokasi FOREIGN KEY (lokasi_id) REFERENCES bba_lokasi(id) ON DELETE RESTRICT,
  CONSTRAINT fk_bba_aset_kondisi_oleh FOREIGN KEY (kondisi_oleh) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='BBA — buku aset per register KIB (golongan A–F)';

-- Riwayat per aset: ditulis di transaksi yang sama dengan perubahannya. `sebelum`/`sesudah`
-- hanya memuat kolom yang berubah. BATAL_HAPUS = Tahap F (migration-bba-koreksi.sql).
CREATE TABLE IF NOT EXISTS bba_aset_riwayat (
  id       BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  aset_id  BIGINT UNSIGNED NOT NULL,
  jenis    ENUM('IMPOR','UBAH','KONDISI','PINDAH','TERIMA','REGISTER','REHAB','HAPUS','BATAL_HAPUS') NOT NULL,
  sebelum  JSON          NULL,
  sesudah  JSON          NULL,
  catatan  VARCHAR(500)  NULL,
  file_id  VARCHAR(64)   NULL COMMENT 'Soft-FK uploaded_files.file_id (context buku_besar_aset) — foto',
  oleh     INT           NULL,
  dicatat_pada DATETIME  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_bar_aset (aset_id, dicatat_pada),
  CONSTRAINT fk_bar_aset FOREIGN KEY (aset_id) REFERENCES bba_aset(id) ON DELETE CASCADE,
  CONSTRAINT fk_bar_oleh FOREIGN KEY (oleh) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='BBA — riwayat aset (impor, ubah, kondisi, pindah, terima, register, rehab, hapus)';

-- Aset sasaran rencana (migration-bba-rencana, Tahap D): yang diganti, diperbaiki, atau direhab.
-- Ditulis ulang tiap Simpan item, di transaksi CAS item yang sama.
CREATE TABLE IF NOT EXISTS bba_rencana_aset (
  rencana_id BIGINT UNSIGNED NOT NULL,
  aset_id    BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (rencana_id, aset_id),
  KEY idx_bra_aset_sasaran (aset_id),
  CONSTRAINT fk_bra_rencana FOREIGN KEY (rencana_id) REFERENCES buku_besar_aset(id) ON DELETE CASCADE,
  CONSTRAINT fk_bra_aset_sasaran FOREIGN KEY (aset_id) REFERENCES bba_aset(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='BBA — aset sasaran rencana (yang diganti, diperbaiki, direhab)';
-- ═══════════════════════════════════════════════════════════════════════════
-- LKJIP Builder — modul baru (migration-lkjip.sql)
-- Penyusun dokumen LKJIP/SAKIP tahunan berbasis outline-tree + blok.
-- canonical_id stabil lintas-tahun; version = optimistic lock dokumen-level (L48 CAS).
-- Nomor section DIHITUNG (tidak disimpan). Konsep: docs/session/lkjip/CONCEPT.md.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS lkjip_dokumen (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  canonical_id  VARCHAR(20)     NOT NULL DEFAULT '',
  tahun         SMALLINT        NOT NULL,
  judul         VARCHAR(255)    NOT NULL,
  jenis         ENUM('LKJIP')   NOT NULL DEFAULT 'LKJIP',
  status        ENUM('DRAFT','FINAL') NOT NULL DEFAULT 'DRAFT',
  nomor_config  JSON            NULL,
  style_config  JSON            NULL,
  version       INT             NOT NULL DEFAULT 0,
  finalized_at  DATETIME        NULL,
  created_by    INT             NULL,
  updated_by    INT             NULL,
  created_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_lkjip_canonical (canonical_id),
  KEY idx_lkjip_tahun  (tahun),
  KEY idx_lkjip_status (status),
  CONSTRAINT fk_lkjip_created FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_lkjip_updated FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='LKJIP — header dokumen laporan kinerja tahunan';

CREATE TABLE IF NOT EXISTS lkjip_section (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  dokumen_id  BIGINT UNSIGNED NOT NULL,
  parent_id   BIGINT UNSIGNED NULL,
  depth       TINYINT         NOT NULL DEFAULT 0,
  urutan      INT             NOT NULL DEFAULT 0,
  judul       VARCHAR(255)    NOT NULL,
  -- 1 = BAB wajib (B12, migration-lkjip-bab-wajib.sql): tak bisa dipindah; aturan di lib/lkjip/aturan-bab.ts
  locked      TINYINT         NOT NULL DEFAULT 0,
  created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_lks_dok_parent (dokumen_id, parent_id, urutan),
  KEY idx_lks_dok_depth  (dokumen_id, depth),
  CONSTRAINT fk_lks_dokumen FOREIGN KEY (dokumen_id) REFERENCES lkjip_dokumen(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='LKJIP — node pohon kerangka (adjacency list). Nomor dihitung, tidak disimpan';

CREATE TABLE IF NOT EXISTS lkjip_block (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  section_id  BIGINT UNSIGNED NOT NULL,
  urutan      INT             NOT NULL DEFAULT 0,
  tipe        ENUM('NARASI','TABEL','GAMBAR','GRAFIK') NOT NULL,
  payload     JSON            NOT NULL,
  created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_lkb_section (section_id, urutan),
  CONSTRAINT fk_lkb_section FOREIGN KEY (section_id) REFERENCES lkjip_section(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='LKJIP — blok isi tiap section (NARASI/TABEL/GAMBAR)';

INSERT IGNORE INTO app_config (`key`, value) VALUES ('app_status_lkjip', 'online');

-- LKJIP versi/riwayat (migration-lkjip-versi.sql) — snapshot JSON utk pulihkan + drive_file_id arsip docx
CREATE TABLE IF NOT EXISTS lkjip_versi (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  dokumen_id    BIGINT UNSIGNED NOT NULL,
  versi_no      INT             NOT NULL,
  label         VARCHAR(255)    NULL,
  snapshot      JSON            NOT NULL,
  drive_file_id VARCHAR(64)     NULL,
  drive_name    VARCHAR(255)    NULL,
  pdf_file_id   VARCHAR(64)     NULL COMMENT 'Arsip PDF di Drive (migration-lkjip-versi-pdf.sql). NULL = tanpa arsip PDF.',
  pdf_name      VARCHAR(255)    NULL,
  created_by    INT             NULL,
  created_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_lkv_dok (dokumen_id, versi_no),
  CONSTRAINT fk_lkv_dokumen FOREIGN KEY (dokumen_id) REFERENCES lkjip_dokumen(id) ON DELETE CASCADE,
  CONSTRAINT fk_lkv_user    FOREIGN KEY (created_by) REFERENCES users(id)         ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='LKJIP — snapshot versi dokumen (riwayat + pulihkan/edit-ulang)';

-- Preset pengguna LKJIP (migration-lkjip-preset.sql) — templat tabel & preset filter saringan di server
CREATE TABLE IF NOT EXISTS lkjip_preset (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  jenis       ENUM('templat','filter') NOT NULL,
  nama        VARCHAR(80)     NOT NULL,
  sumber      VARCHAR(40)     NOT NULL,
  data        JSON            NOT NULL,
  dibuat_oleh INT             NULL,
  created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_lkp_pemilik (jenis, dibuat_oleh, nama),
  KEY idx_lkp_jenis (jenis, sumber),
  CONSTRAINT fk_lkp_user FOREIGN KEY (dibuat_oleh) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='LKJIP — preset pengguna (templat tabel & preset filter)';

-- ─── uploaded_files (L61): ownership file Drive utk authorize /api/upload/download ───
CREATE TABLE IF NOT EXISTS uploaded_files (
  file_id      VARCHAR(64)  NOT NULL,
  uploaded_by  INT          NULL,
  context      VARCHAR(40)  NULL,  -- modul pemilik ('lkjip' | 'usulan_aset' | 'buku_besar_aset'); sakelar /api/upload/download (+ aturan unduh BBA). NULL = tak diketahui → semua sakelar pengunggah ditanya
  sniff_ok     TINYINT(1)   NOT NULL DEFAULT 1,
  created_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (file_id),
  CONSTRAINT fk_uploaded_files_user FOREIGN KEY (uploaded_by)
    REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='Ownership file Drive untuk authorize /api/upload/download (L61)';
CREATE INDEX idx_uploaded_files_user ON uploaded_files (uploaded_by);

-- Drive: catatan unggahan (manifest) + kesehatan per tujuan — migration-drive-arsip.sql,
-- docs/konsep/sistem/CONCEPT-drive-terpusat.md §5.2–§5.3. Ditulis lib/services/drive-catatan.ts & scripts/backup-db.js.
CREATE TABLE IF NOT EXISTS drive_arsip (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tujuan        VARCHAR(40)  NOT NULL,           -- 'backup_db' | 'lkjip' | 'lkjip_arsip' | 'blud_json' | 'bba' | 'usulan' | 'salinan_lampiran'
  file_id       VARCHAR(64)  NOT NULL,
  nama          VARCHAR(255) NOT NULL,
  ukuran        BIGINT UNSIGNED NULL,            -- byte, dari Drive
  sha256        CHAR(64)     NULL,               -- hash berkas YANG DIUNGGAH (backup: .sql.gz.enc, bukan dump polos)
  folder_id     VARCHAR(64)  NULL,               -- folder tempat ia ditaruh
  folder_kunci  VARCHAR(191) NULL,               -- kunci folder catatan tempat ia dirapikan (migration-drive-arsip-folder.sql)
  sumber        VARCHAR(20)  NOT NULL DEFAULT 'aplikasi', -- 'aplikasi' | 'backup_db' | 'salinan'
  asal_file_id  VARCHAR(64)  NULL,               -- salinan lampiran: ID berkas ASLI yang disalin (penanda 'sudah disalin')
  rapikan_galat VARCHAR(255) NULL,               -- rapikan arsip: berkas hilang/ditolak Drive (putaran berikutnya melewatinya)
  rapikan_pada  DATETIME     NULL,
  dibuat_pada   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  dihapus_pada  DATETIME     NULL,               -- diisi rotasi; baris TIDAK dihapus
  PRIMARY KEY (id),
  UNIQUE KEY uq_drive_arsip_file (file_id),
  KEY idx_drive_arsip_tujuan (tujuan, dibuat_pada),
  KEY idx_drive_arsip_hapus (dihapus_pada),
  KEY idx_drive_arsip_asal (asal_file_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Arsip lampiran satu folder per catatan (migration-drive-arsip-folder.sql, CONCEPT-bba-penawaran-master §5).
CREATE TABLE IF NOT EXISTS drive_folder_catatan (
  kunci        VARCHAR(191) NOT NULL,
  folder_id    VARCHAR(64)  NOT NULL,
  nama         VARCHAR(255) NOT NULL,
  induk_id     VARCHAR(64)  NOT NULL COMMENT 'Folder Drive tempat folder ini berada',
  dibuat_pada  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  diubah_pada  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (kunci),
  UNIQUE KEY uq_dfc_folder (folder_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Folder arsip lampiran per catatan (cron rapikan arsip) — tidak pernah dihapus';

CREATE TABLE IF NOT EXISTS drive_pintasan (
  file_id      VARCHAR(64)  NOT NULL,
  folder_kunci VARCHAR(191) NOT NULL,
  pintasan_id  VARCHAR(64)  NOT NULL,
  dibuat_pada  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (file_id, folder_kunci)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Salinan otomatis laporan modul ke Drive (migration-drive-laporan.sql, docs/konsep/sistem/CONCEPT-drive-laporan-modul.md §5).
CREATE TABLE IF NOT EXISTS drive_laporan (
  kunci          VARCHAR(160) NOT NULL,
  modul          VARCHAR(20)  NOT NULL,
  nama           VARCHAR(255) NOT NULL,
  file_id        VARCHAR(128) NULL,
  folder_id      VARCHAR(128) NULL,
  jejak          VARCHAR(64)  NULL COMMENT 'Jejak data saat kiriman terakhir',
  jejak_menunggu VARCHAR(64)  NULL COMMENT 'Jejak terbaru yang terlihat — jeda diam dihitung dari berubah_ms',
  berubah_ms     BIGINT       NULL COMMENT 'Epoch ms saat jejak_menunggu terakhir berganti',
  sidik          CHAR(64)     NULL COMMENT 'sha256 isi berkas terkirim (docProps dikecualikan)',
  md5            CHAR(32)     NULL COMMENT 'md5 Drive kiriman terakhir — pembanding suntingan di luar PRIMA',
  terkirim_pada  DATETIME     NULL,
  galat          VARCHAR(500) NULL,
  galat_pada     DATETIME     NULL,
  luar_pada      DATETIME     NULL COMMENT 'Terakhir kali berkas disunting di Drive lalu tertimpa kiriman PRIMA',
  luar_oleh      VARCHAR(255) NULL,
  dihapus_pada   DATETIME     NULL,
  PRIMARY KEY (kunci),
  KEY idx_drive_laporan_modul (modul)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Status salinan otomatis laporan modul (BLUD/IKI/PK/…) ke Google Drive';

CREATE TABLE IF NOT EXISTS drive_health (
  tujuan            VARCHAR(40)  NOT NULL,
  terakhir_ok_at    DATETIME     NULL,
  terakhir_gagal_at DATETIME     NULL,
  pesan             VARCHAR(255) NULL,           -- pesan kegagalan terakhir
  kode              VARCHAR(40)  NULL,           -- 'quota' | 'permission' | 'notfound' | 'token' | 'jaringan' | 'lain'
  jumlah_ok         INT UNSIGNED NOT NULL DEFAULT 0,
  jumlah_gagal      INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (tujuan)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ═══════════════════════════════════════════════════════════════════════════
-- Perjanjian Kinerja (PK) — modul (migration-029-pk-tables.sql)
-- 8 tabel: pk_sasaran, pk_program, pk_unit_kerja, pk_unit_kerja_blud_pj,
--          pk_pejabat, pk_dokumen, pk_dokumen_lampiran, pk_dokumen_anggaran.
-- Pihak Pertama = BAWAHAN · Pihak Kedua = ATASAN. Konsep: docs/session/PK_REFACTOR_CONCEPT.md
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── pk_sasaran (Master Sasaran — referensi indikator + target) ───────────────
CREATE TABLE IF NOT EXISTS pk_sasaran (
  id                       INT AUTO_INCREMENT PRIMARY KEY,
  -- Tiga kolom sasaran 500, mengikuti `rencana_aksi.outcome_*` yang disalin tombol
  -- Import Renaksi ke sini (migration-pk-sasaran-lebar.sql). Kolom target tetap 255.
  -- Target berisi ANGKA saja; satuannya kolom sendiri (migration-pk-satuan.sql).
  program                  VARCHAR(500) NOT NULL,
  indikator_program        VARCHAR(500),
  target_program           VARCHAR(255),
  satuan_program           VARCHAR(50),
  kegiatan                 VARCHAR(500),
  indikator_kegiatan       VARCHAR(500),
  target_kegiatan          VARCHAR(255),
  satuan_kegiatan          VARCHAR(50),
  subkegiatan              VARCHAR(500),
  indikator_subkegiatan    VARCHAR(500),
  target_subkegiatan       VARCHAR(255),
  satuan_subkegiatan       VARCHAR(50),
  asal                     ENUM('MANUAL','RENAKSI') NOT NULL DEFAULT 'MANUAL' COMMENT 'RENAKSI = diambil lewat Import Renaksi (migration-pk-asal)',
  tahun                    VARCHAR(4) NOT NULL,
  created_at               DATETIME DEFAULT CURRENT_TIMESTAMP,
  created_by               INT,
  updated_at               DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_pk_sasaran_tahun (tahun),
  INDEX idx_pk_sasaran_program (program(100), kegiatan(50), subkegiatan(50)),
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ─── pk_program (Master Program — hierarki program/kegiatan/sub) ──────────────
-- UNIQUE pakai prefix index: utf8mb4 4 byte/char, VARCHAR full > 3072 byte InnoDB.
CREATE TABLE IF NOT EXISTS pk_program (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  program      VARCHAR(255) NOT NULL,
  kegiatan     VARCHAR(255),
  subkegiatan  VARCHAR(255),
  tahun        VARCHAR(4) NOT NULL,
  level        ENUM('program','kegiatan','subkegiatan') NOT NULL,
  asal         ENUM('MANUAL','RENAKSI') NOT NULL DEFAULT 'MANUAL' COMMENT 'RENAKSI = diambil lewat Import Renaksi (migration-pk-asal)',
  created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
  created_by   INT,
  UNIQUE KEY uk_pk_program (tahun, program(150), kegiatan(150), subkegiatan(150)),
  INDEX idx_pk_program_tahun_level (tahun, level),
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ─── pk_unit_kerja (struktur organisasi + atasan_default) ─────────────────────
-- nama_unit HARUS exact match penanggung_jawab.label (migration 027) utk BLUD lookup.
CREATE TABLE IF NOT EXISTS pk_unit_kerja (
  id                    INT AUTO_INCREMENT PRIMARY KEY,
  nama_unit             VARCHAR(255) UNIQUE NOT NULL,
  level                 ENUM('program','kegiatan','subkegiatan') NOT NULL,
  atasan_default        VARCHAR(255),
  selectable_as_pertama BOOLEAN DEFAULT TRUE,
  urutan                INT DEFAULT 0,
  active                BOOLEAN DEFAULT TRUE,
  INDEX idx_pk_unit_active (active, urutan)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO pk_unit_kerja (nama_unit, level, atasan_default, selectable_as_pertama, urutan) VALUES
  ('Direktur',                                     'program', NULL,                     FALSE, 1),
  ('Wadir Pelayanan',                              'program', 'Direktur',               TRUE,  2),
  ('Wadir Umum dan Keuangan',                      'program', 'Direktur',               TRUE,  3),
  ('Kabid Pelayanan',                              'kegiatan','Wadir Pelayanan',        TRUE, 10),
  ('Kabid Keperawatan',                            'kegiatan','Wadir Pelayanan',        TRUE, 11),
  ('Kabag Umum',                                   'kegiatan','Wadir Umum dan Keuangan',TRUE, 20),
  ('Kabag Keuangan',                               'kegiatan','Wadir Umum dan Keuangan',TRUE, 21),
  ('Kabag Perencanaan',                            'kegiatan','Wadir Umum dan Keuangan',TRUE, 22),
  ('Kasi Penunjang Medis',                         'subkegiatan','Kabid Pelayanan',     TRUE,100),
  ('Kasi Penunjang Non Medis',                     'subkegiatan','Kabid Pelayanan',     TRUE,101),
  ('Kasubbag Perbendaharaan',                      'subkegiatan','Kabag Keuangan',      TRUE,110),
  ('Kasubbag Akuntansi',                           'subkegiatan','Kabag Keuangan',      TRUE,111),
  ('Kasubbag Pengembangan Pendapatan',             'subkegiatan','Kabag Keuangan',      TRUE,112),
  ('Kasubbag Rumah Tangga',                        'subkegiatan','Kabag Umum',          TRUE,120),
  ('Kasubbag TU, Hukum & Humas',                   'subkegiatan','Kabag Umum',          TRUE,121),
  ('Kasubbag Organisasi & Kepegawaian',            'subkegiatan','Kabag Umum',          TRUE,122),
  ('Kasubag Program',                              'subkegiatan','Kabag Perencanaan',   TRUE,130),
  ('Kasubbag Pendidikan & Pengembangan',           'subkegiatan','Kabag Perencanaan',   TRUE,131),
  ('Kasubbag Manajemen Data & Sistem Informasi',   'subkegiatan','Kabag Perencanaan',   TRUE,132);

-- ─── pk_unit_kerja_blud_pj (mapping aggregate BLUD lookup) ────────────────────
CREATE TABLE IF NOT EXISTS pk_unit_kerja_blud_pj (
  unit_pk       VARCHAR(255) NOT NULL,
  blud_pj_label VARCHAR(255) NOT NULL,
  PRIMARY KEY (unit_pk, blud_pj_label),
  FOREIGN KEY (unit_pk) REFERENCES pk_unit_kerja(nama_unit) ON UPDATE CASCADE ON DELETE CASCADE,
  INDEX idx_pk_blud_pj_unit (unit_pk)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO pk_unit_kerja_blud_pj (unit_pk, blud_pj_label) VALUES
  ('Wadir Pelayanan',         'Kasi Penunjang Medis'),
  ('Wadir Pelayanan',         'Kasi Penunjang Non Medis'),
  ('Wadir Pelayanan',         'Kabid Pelayanan'),
  ('Wadir Pelayanan',         'Kabid Keperawatan'),
  ('Wadir Umum dan Keuangan', 'Kasubbag Perbendaharaan'),
  ('Wadir Umum dan Keuangan', 'Kasubbag Akuntansi'),
  ('Wadir Umum dan Keuangan', 'Kasubbag Pengembangan Pendapatan'),
  ('Wadir Umum dan Keuangan', 'Kasubbag Rumah Tangga'),
  ('Wadir Umum dan Keuangan', 'Kasubbag TU, Hukum & Humas'),
  ('Wadir Umum dan Keuangan', 'Kasubbag Organisasi & Kepegawaian'),
  ('Wadir Umum dan Keuangan', 'Kasubag Program'),
  ('Wadir Umum dan Keuangan', 'Kasubbag Pendidikan & Pengembangan'),
  ('Wadir Umum dan Keuangan', 'Kasubbag Manajemen Data & Sistem Informasi'),
  ('Kabid Pelayanan',         'Kasi Penunjang Medis'),
  ('Kabid Pelayanan',         'Kasi Penunjang Non Medis');

-- ─── renaksi_pj (Master PJ global — migration-045-renaksi-pj) ──────────────────
-- Nama unit bertahan lintas tahun; pergantian pejabat = baris baru + nonaktifkan yang lama.
CREATE TABLE IF NOT EXISTS renaksi_pj (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nama           VARCHAR(255) NOT NULL,
  jabatan        VARCHAR(255) NOT NULL,
  unit_kerja     VARCHAR(255) NOT NULL,
  nip            VARCHAR(50)  NULL DEFAULT NULL,
  blud_pj_label  VARCHAR(255) NULL DEFAULT NULL,
  active         BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_renaksi_pj_unit (unit_kerja, active),
  INDEX idx_renaksi_pj_nip (nip),
  CONSTRAINT fk_renaksi_pj_unit FOREIGN KEY (unit_kerja)
    REFERENCES pk_unit_kerja(nama_unit) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Master Penanggung Jawab Renaksi — global lintas tahun';

-- ─── pk_pejabat (referensi nama/jabatan/pangkat/NIP per unit per tahun) ───────
CREATE TABLE IF NOT EXISTS pk_pejabat (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  unit_kerja  VARCHAR(255) NOT NULL,
  nama        VARCHAR(255) NOT NULL,
  jabatan     VARCHAR(255) NOT NULL,
  pangkat     VARCHAR(100),
  nip         VARCHAR(50),
  tahun       VARCHAR(4) NOT NULL,
  is_active   BOOLEAN DEFAULT TRUE,
  created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_pk_pejabat_unit_tahun_active (unit_kerja, tahun, is_active),
  INDEX idx_pk_pejabat_tahun (tahun, is_active),
  FOREIGN KEY (unit_kerja) REFERENCES pk_unit_kerja(nama_unit) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ─── pk_dokumen (header perjanjian kinerja) ──────────────────────────────────
CREATE TABLE IF NOT EXISTS pk_dokumen (
  id                   INT AUTO_INCREMENT PRIMARY KEY,
  tahun                VARCHAR(4) NOT NULL,
  tanggal_dokumen      DATE NOT NULL,
  jenis_pk             ENUM('MURNI','PERUBAHAN') NOT NULL DEFAULT 'MURNI',
  unit_pertama         VARCHAR(255) NOT NULL,
  nama_pertama         VARCHAR(255) NOT NULL,
  jabatan_pertama      VARCHAR(255) NOT NULL,
  pangkat_pertama      VARCHAR(100),
  nip_pertama          VARCHAR(50),
  unit_kedua           VARCHAR(255) NOT NULL,
  nama_kedua           VARCHAR(255) NOT NULL,
  jabatan_kedua        VARCHAR(255) NOT NULL,
  pangkat_kedua        VARCHAR(100),
  nip_kedua            VARCHAR(50),
  status               ENUM('DRAFT','FINAL') NOT NULL DEFAULT 'DRAFT',
  -- I4 (migration-pk-dokumen-version.sql): kunci versi PATCH & finalisasi (L48)
  version              INT NOT NULL DEFAULT 0,
  generated_file       MEDIUMBLOB,
  generated_filesize   INT,
  generated_filename   VARCHAR(255),
  generated_at         DATETIME,
  created_at           DATETIME DEFAULT CURRENT_TIMESTAMP,
  created_by           INT,
  -- Penanda batch Buat otomatis (migration-pk-buat-otomatis-lanjutan.sql); NULL = manual/route lain
  batch_id             CHAR(36) NULL,
  updated_at           DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_pk_dokumen_tahun  (tahun, status, jenis_pk),
  INDEX idx_pk_dokumen_batch  (batch_id, created_by),
  INDEX idx_pk_dokumen_creator(created_by),
  INDEX idx_pk_dokumen_pertama(unit_pertama, tahun),
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ─── pk_dokumen_lampiran ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS pk_dokumen_lampiran (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  dokumen_id   INT NOT NULL,
  unit_kerja   VARCHAR(255) NOT NULL,
  level        ENUM('program','kegiatan','subkegiatan') NOT NULL,
  -- Empat kolom sasaran 500, sama dengan pk_sasaran yang jadi sumbernya (migration-pk-satuan.sql)
  program      VARCHAR(500),
  kegiatan     VARCHAR(500),
  subkegiatan  VARCHAR(500),
  uraian       VARCHAR(500) NOT NULL,
  indikator    VARCHAR(500),
  target       VARCHAR(255),
  satuan       VARCHAR(50),
  -- Tautan indikator Renaksi (migration-pk-lampiran-renaksi.sql), soft-FK ke rencana_aksi.id
  renaksi_id   INT NULL,
  urutan       INT DEFAULT 0,
  FOREIGN KEY (dokumen_id) REFERENCES pk_dokumen(id) ON DELETE CASCADE,
  INDEX idx_pk_lampiran_dokumen (dokumen_id, urutan),
  INDEX idx_pk_lampiran_renaksi (renaksi_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ─── pk_dokumen_anggaran ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS pk_dokumen_anggaran (
  id                       INT AUTO_INCREMENT PRIMARY KEY,
  dokumen_id               INT NOT NULL,
  unit_kerja               VARCHAR(255) NOT NULL,
  level                    ENUM('program','kegiatan','subkegiatan') NOT NULL,
  program                  VARCHAR(255),
  kegiatan                 VARCHAR(255),
  subkegiatan              VARCHAR(255),
  uraian                   VARCHAR(255) NOT NULL,
  keterangan_sumber        VARCHAR(50) NOT NULL,
  nominal                  DECIMAL(18,2) DEFAULT 0,
  urutan                   INT DEFAULT 0,
  auto_filled_from_blud    BOOLEAN DEFAULT FALSE,
  FOREIGN KEY (dokumen_id) REFERENCES pk_dokumen(id) ON DELETE CASCADE,
  INDEX idx_pk_anggaran_dokumen (dokumen_id, urutan)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ═══════════════════════════════════════════════════════════════════════════
-- Modul IKI (Indikator Kinerja Individu) — docs/konsep/iki/CONCEPT-iki.md
-- migration-iki.sql · varian STANDAR (11 kolom, 2 ttd) / DIREKTUR (8 kolom, 1 ttd)
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS iki_dokumen (
  id                INT AUTO_INCREMENT PRIMARY KEY,
  tahun             VARCHAR(4) NOT NULL,
  varian            ENUM('STANDAR','DIREKTUR','CUSTOM') NOT NULL DEFAULT 'STANDAR',
  jenis             ENUM('MURNI','PERUBAHAN') NOT NULL DEFAULT 'MURNI' COMMENT 'PERUBAHAN → judul + " PERUBAHAN" (migration-iki-jenis.sql)',
  tabel_custom      JSON NULL COMMENT 'Varian CUSTOM: bentuk + isi tabel bagian II (lib/iki/custom.ts TabelCustom); NULL untuk STANDAR/DIREKTUR (migration-iki-custom.sql)',
  templat_id        INT NULL COMMENT 'Soft-FK iki_templat — jejak asal saja, isinya sudah DISALIN saat dokumen dibuat',
  opd               VARCHAR(255) NOT NULL DEFAULT 'RSJD dr. Amino Gondohutomo Provinsi Jawa Tengah',
  nama              VARCHAR(255) NOT NULL,
  nip               VARCHAR(50)  NOT NULL,
  jabatan           VARCHAR(255) NOT NULL,
  pangkat           VARCHAR(100) NULL,
  ikhtisar          TEXT NULL,
  nama_atasan       VARCHAR(255) NULL,
  nip_atasan        VARCHAR(50)  NULL,
  jabatan_atasan    VARCHAR(255) NULL,
  pangkat_atasan    VARCHAR(100) NULL,
  kota_ttd          VARCHAR(100) NOT NULL DEFAULT 'Semarang',
  tanggal_ttd       DATE NULL,
  atasan_dokumen_id INT NULL COMMENT 'Soft-FK iki_dokumen atasan (kaskade RHK) — L68 cek eksistensi di app',
  status            ENUM('DRAFT','FINAL') NOT NULL DEFAULT 'DRAFT',
  version           INT NOT NULL DEFAULT 0 COMMENT 'L48 CAS optimistic lock dokumen-level',
  created_by        INT NULL,
  updated_by        INT NULL,
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_iki_nip_tahun_jabatan_jenis (nip, tahun, jabatan, jenis),
  INDEX idx_iki_tahun_status (tahun, status),
  CONSTRAINT fk_iki_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_iki_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='IKI - header dokumen Indikator Kinerja Individu (1 pegawai x 1 tahun)';

CREATE TABLE IF NOT EXISTS iki_rhk (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  dokumen_id      INT NOT NULL,
  no_urut         INT NOT NULL COMMENT 'Kolom No. — rowspan grup RHK-diintervensi',
  rhk_intervensi  VARCHAR(500) NULL COMMENT 'Kolom 2 varian STANDAR; NULL untuk DIREKTUR',
  rhk             VARCHAR(500) NOT NULL,
  aspek_a         VARCHAR(50) NOT NULL DEFAULT 'Kuantitatif',
  aspek_b         ENUM('Akumulatif','Progres Positif','Progres Negatif','Pengulangan') NOT NULL DEFAULT 'Akumulatif',
  aspek_c         ENUM('Utama','Penunjang') NOT NULL DEFAULT 'Utama',
  indikator       VARCHAR(500) NOT NULL,
  target_tahunan  VARCHAR(50) NOT NULL DEFAULT '',
  formulasi       TEXT NULL,
  ekspektasi      TEXT NULL COMMENT 'NULL untuk varian DIREKTUR (kolom Formulasi saja)',
  renaksi_id      INT NULL COMMENT 'Soft-FK jejak asal rencana_aksi.id (L68)',
  atasan_rhk_id   INT NULL COMMENT 'Soft-FK jejak asal iki_rhk atasan (kaskade)',
  urutan          INT NOT NULL DEFAULT 0,
  INDEX idx_iki_rhk_dok (dokumen_id, no_urut, urutan),
  CONSTRAINT fk_iki_rhk_dok FOREIGN KEY (dokumen_id) REFERENCES iki_dokumen(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='IKI - baris Rencana Hasil Kerja (kolom 2-8 form)';

CREATE TABLE IF NOT EXISTS iki_rhk_triwulan (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  rhk_id      INT NOT NULL,
  triwulan    TINYINT NOT NULL COMMENT '1..4',
  target_tw   VARCHAR(50) NOT NULL DEFAULT '0',
  uraian      TEXT NULL,
  target_aksi VARCHAR(50) NOT NULL DEFAULT '0',
  UNIQUE KEY uk_iki_tw (rhk_id, triwulan),
  CONSTRAINT fk_iki_tw_rhk FOREIGN KEY (rhk_id) REFERENCES iki_rhk(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='IKI - target & rencana aksi per triwulan (kolom 9-11 form)';

CREATE TABLE IF NOT EXISTS iki_versi (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  dokumen_id  INT NOT NULL,
  versi_ke    INT NOT NULL,
  pemicu      ENUM('FINALIZE','UNFINALIZE','CEK_RENAKSI') NOT NULL,
  snapshot    JSON NOT NULL COMMENT 'IkiDokumenDetail utuh (header + RHK + triwulan)',
  created_by  INT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_iki_versi (dokumen_id, versi_ke),
  CONSTRAINT fk_iki_versi_dok FOREIGN KEY (dokumen_id) REFERENCES iki_dokumen(id) ON DELETE CASCADE,
  CONSTRAINT fk_iki_versi_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='IKI - riwayat versi (snapshot otomatis saat finalize/unfinalize/cek Renaksi) - migration-iki-versi.sql, migration-iki-versi-pemicu-cek.sql';

CREATE TABLE IF NOT EXISTS iki_templat (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  nama        VARCHAR(150) NOT NULL,
  payload     JSON NOT NULL COMMENT 'TabelCustom (lib/iki/custom.ts) — bentuk tabel; disalin ke dokumen, tidak dirujuk',
  created_by  INT NULL,
  updated_by  INT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_iki_templat_nama (nama),
  CONSTRAINT fk_iki_templat_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_iki_templat_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='IKI - templat tabel varian CUSTOM (migration-iki-custom.sql)';

-- ═══════════════════════════════════════════════════════════════════════════
-- Selesai. MySQL 8.0.13+ required (functional index pada users).
-- ═══════════════════════════════════════════════════════════════════════════

-- ── Catatan Perpindahan Pergeseran (migration-pergeseran-mutasi.sql) ────────
-- Satu baris = satu perpindahan uang antar rekening DI DALAM satu versi
-- pergeseran. Kolom Bertambah/Berkurang dihitung dari sini.
-- `dari_row`/`ke_row` menunjuk pergeseran_dpa.row_id (soft-FK, per-versi) —
-- BUKAN anggaran_key, yang baru dicetak server saat Simpan.
CREATE TABLE IF NOT EXISTS pergeseran_mutasi (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tahun_anggaran  SMALLINT UNSIGNED NOT NULL,
  versi_tanggal   DATE NOT NULL,
  dari_row        VARCHAR(64) NOT NULL,
  ke_row          VARCHAR(64) NOT NULL,
  nilai           DECIMAL(18,2) NOT NULL,
  keterangan      VARCHAR(255) NULL DEFAULT NULL,
  urutan          INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  KEY idx_mutasi_versi (tahun_anggaran, versi_tanggal, urutan)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Akses berjangka (P2, Tahap 10) — tenggat sebuah grant `app_access`.
-- Migrasi: docs/migrations/migration-akses-berjangka.sql
CREATE TABLE akses_kedaluwarsa (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  user_id         INT          NOT NULL,
  app_key         VARCHAR(64)  NOT NULL,
  berakhir_pada   DATE         NOT NULL,
  alasan          VARCHAR(255) NOT NULL,
  dibuat_oleh     INT          DEFAULT NULL,
  dibuat_pada     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  diingatkan_pada DATE         DEFAULT NULL,
  UNIQUE KEY uq_akses_kedaluwarsa (user_id, app_key),
  KEY idx_ak_berakhir (berakhir_pada),
  CONSTRAINT fk_ak_user FOREIGN KEY (user_id)     REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_ak_oleh FOREIGN KEY (dibuat_oleh) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Permintaan akses mandiri (P4, Tahap 11) — antrean "minta akses satu modul".
-- Migrasi: docs/migrations/migration-akses-permintaan.sql
-- `menunggu` GENERATED: NULL dianggap berbeda satu sama lain oleh indeks unik MySQL,
-- jadi kuncinya berbunyi "satu permintaan MENUNGGU per orang per modul" tanpa ikut
-- melarang riwayat putusan menumpuk. Dibuat GENERATED supaya mustahil berbeda pendapat
-- dengan kolom `status`.
CREATE TABLE akses_permintaan (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  user_id         INT          NOT NULL,
  app_key         VARCHAR(64)  NOT NULL,
  alasan          VARCHAR(140) NOT NULL,
  status          ENUM('MENUNGGU','DISETUJUI','DITOLAK') NOT NULL DEFAULT 'MENUNGGU',
  dibuat_pada     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  diputus_pada    DATETIME     DEFAULT NULL,
  diputus_oleh    INT          DEFAULT NULL,
  catatan_putusan VARCHAR(255) DEFAULT NULL,
  menunggu        TINYINT GENERATED ALWAYS AS (IF(status = 'MENUNGGU', 1, NULL)) STORED,
  UNIQUE KEY uq_akses_permintaan_menunggu (user_id, app_key, menunggu),
  KEY idx_ap_antrean (status, dibuat_pada),
  CONSTRAINT fk_ap_user  FOREIGN KEY (user_id)      REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_ap_oleh  FOREIGN KEY (diputus_oleh) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
