-- migration-admin-passphrase.sql
-- Gerbang passphrase Super Admin: hash bcrypt per akun + penghitung salah & beku berlipat.
-- WAJIB dijalankan di server sebelum kode dipasang: halaman /admin dan /api/admin/* membaca tabel ini.
-- Tidak ada passphrase polos yang disimpan; hash memakai bcrypt (cost 12).
CREATE TABLE IF NOT EXISTS admin_passphrase (
  user_id       INT          NOT NULL PRIMARY KEY,
  hash          VARCHAR(255) NOT NULL,
  gagal         INT          NOT NULL DEFAULT 0,
  beku_ke       INT          NOT NULL DEFAULT 0,
  kunci_sampai  DATETIME     NULL,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
