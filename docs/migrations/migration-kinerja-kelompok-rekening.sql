-- migration-kinerja-kelompok-rekening.sql
-- Kelompok Rekening Belanja per (tahun, sumber): judul + total di Rekening, RKO, Realisasi, Cetak.
-- Konsep: docs/konsep/kinerja/ (pengelompokan rekening belanja — Opsi UI 2 di Rekening, Opsi UI 1 di RKO/Cetak).
--
-- KENAPA: tabel RKA menampilkan satu judul kelompok (mis. "Dukungan Perjalanan Dinas ...")
-- dengan total, lalu anak-anak rekening dengan volume/satuan/harga/jumlah.
-- Kelompok milik satu tahun + satu sumber, bukan global, supaya nama kelompok tahun 2026
-- tidak tertukar dengan tahun lain.
--
-- WAJIB dijalankan di server kantor SEBELUM kodenya dipasang: route kelompok-rekening dan
-- kolom `kelompok_rekening_id` di Rekening/RKO membaca tabel ini.

CREATE TABLE IF NOT EXISTS kinerja_kelompok_rekening (
  id          INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tahun       VARCHAR(10)  NOT NULL DEFAULT '2025',
  sumber      ENUM('GAJI','BLUD','HARLEP','PROMKES','SARPRAS','OBAT','PEMELIHARAAN','PEMBANGUNAN') NOT NULL,
  nama        VARCHAR(255) NOT NULL,
  uraian_ssk  VARCHAR(255) DEFAULT NULL COMMENT 'Opsional: Uraian SSK tempat kelompok ini ditambat',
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
