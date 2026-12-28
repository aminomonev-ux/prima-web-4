-- Migration 044: Sumber E-Anggaran dinamis
-- Tanggal: 2026-12-28
-- Scope: tabel kinerja_sumber + ubah kolom `sumber` di 11 tabel kinerja_* dari ENUM tetap
--        menjadi VARCHAR(30) (nilai lama tetap apa adanya, additive).
-- Catatan: kinerja_realisasi_foto_baris punya FK `fk_krfb_foto` ke kinerja_realisasi_foto
--          (tahun, sumber, ...). MySQL menolak mengubah salah satu sisi ENUM → VARCHAR
--          walau FOREIGN_KEY_CHECKS=0, jadi FK dilepas dulu, kedua kolom diubah, lalu
--          FK dipasang kembali.
-- Idempoten: CREATE TABLE IF NOT EXISTS, INSERT ... ON DUPLICATE KEY UPDATE, MODIFY COLUMN
--            boleh dijalankan ulang.

SET FOREIGN_KEY_CHECKS = 0;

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

INSERT INTO kinerja_sumber (kode, nama, warna, urut, aktif) VALUES
  ('GAJI',          'GAJI',          '#2563eb', 1, TRUE),
  ('BLUD',          'BLUD',          '#16a34a', 2, TRUE),
  ('HARLEP',        'HARLEP',        '#f97316', 3, TRUE),
  ('PROMKES',       'PROMKES',       '#7c3aed', 4, TRUE),
  ('SARPRAS',       'SARPRAS',       '#0891b2', 5, TRUE),
  ('OBAT',          'OBAT',          '#EF9F27', 6, TRUE),
  ('PEMELIHARAAN',  'PEMELIHARAAN',  '#BA7517', 7, TRUE),
  ('PEMBANGUNAN',   'PEMBANGUNAN',   '#7C5CFC', 8, TRUE)
ON DUPLICATE KEY UPDATE kode = kode;

-- ─── 11 kolom `sumber` ENUM → VARCHAR(30) ────────────────────────────────────
ALTER TABLE kinerja_master
  MODIFY COLUMN sumber VARCHAR(30) NULL DEFAULT NULL;

ALTER TABLE kinerja_kelompok_rekening
  MODIFY COLUMN sumber VARCHAR(30) NOT NULL;

ALTER TABLE kinerja_rekening
  MODIFY COLUMN sumber VARCHAR(30) NOT NULL;

ALTER TABLE kinerja_ssk
  MODIFY COLUMN sumber VARCHAR(30) NOT NULL;

ALTER TABLE kinerja_realisasi_nomen
  MODIFY COLUMN sumber VARCHAR(30) NOT NULL;

ALTER TABLE kinerja_realisasi
  MODIFY COLUMN sumber VARCHAR(30) NOT NULL;

ALTER TABLE kinerja_realisasi_map
  MODIFY COLUMN sumber VARCHAR(30) NOT NULL;

ALTER TABLE kinerja_riwayat_simpan
  MODIFY COLUMN sumber VARCHAR(30) NOT NULL;

ALTER TABLE kinerja_bulan_tutup
  MODIFY COLUMN sumber VARCHAR(30) NOT NULL;

ALTER TABLE kinerja_realisasi_foto_baris
  DROP FOREIGN KEY fk_krfb_foto;

ALTER TABLE kinerja_realisasi_foto
  MODIFY COLUMN sumber VARCHAR(30) NOT NULL;

ALTER TABLE kinerja_realisasi_foto_baris
  MODIFY COLUMN sumber VARCHAR(30) NOT NULL;

SET FOREIGN_KEY_CHECKS = 1;

ALTER TABLE kinerja_realisasi_foto_baris
  ADD CONSTRAINT fk_krfb_foto FOREIGN KEY (tahun, sumber, versi_tipe, versi_seq)
    REFERENCES kinerja_realisasi_foto (tahun, sumber, versi_tipe, versi_seq) ON DELETE CASCADE;
