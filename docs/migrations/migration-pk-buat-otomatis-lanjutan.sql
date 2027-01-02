-- migration-pk-buat-otomatis-lanjutan.sql
-- Penanda batch hasil "Buat otomatis banyak unit" agar DRAFT satu aksi dapat dibatalkan bersama.
-- Butir 14 konsep docs/konsep/pk/CONCEPT-pk-buat-otomatis-lanjutan.md.
-- Tanpa IF NOT EXISTS pada ADD COLUMN — dijalankan sekali di DB yang belum punya kolom ini.

ALTER TABLE pk_dokumen
  ADD COLUMN batch_id CHAR(36) NULL AFTER created_by,
  ADD INDEX idx_pk_dokumen_batch (batch_id, created_by);
