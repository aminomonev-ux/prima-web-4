-- Migration: tambah pemicu CEK_RENAKSI pada riwayat versi IKI
-- Dipakai untuk membatalkan hasil terapkan Cek isian vs Renaksi (snapshot sebelum ditimpa).
-- Jalankan di database PRIMA (MySQL 8).

ALTER TABLE iki_versi
  MODIFY COLUMN pemicu ENUM('FINALIZE','UNFINALIZE','CEK_RENAKSI') NOT NULL;
