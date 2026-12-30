-- Migration 045: Master PJ global + tag PJ di Rencana Aksi
-- Tanggal: 2026-12-30
-- Scope: tabel `renaksi_pj` (global, tanpa tahun) dan kolom `rencana_aksi.pj_id`.
-- Catatan: `renaksi_pj.unit_kerja` merujuk `pk_unit_kerja.nama_unit` dengan ON UPDATE CASCADE,
--          jadi rename unit di Master Unit ikut memindahkan rujukan PJ.
-- Idempoten: CREATE TABLE IF NOT EXISTS; ALTER ADD COLUMN sengaja tanpa IF NOT EXISTS (aturan migrasi).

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

ALTER TABLE rencana_aksi
  ADD COLUMN pj_id INT UNSIGNED NULL DEFAULT NULL COMMENT 'Soft-FK renaksi_pj.id — PJ global' AFTER induk_indikator_id,
  ADD INDEX idx_ra_pj (tahun, pj_id);
