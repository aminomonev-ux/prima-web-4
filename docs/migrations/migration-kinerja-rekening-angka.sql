-- migration-kinerja-rekening-angka.sql
-- Kolom pengelompokan + angka rincian pada kinerja_rekening.
-- Konsep: pengelompokan rekening belanja (Opsi UI 2 di tab Rekening).
--
-- KENAPA: rekening menjadi anak sebuah kelompok dan membawa rincian RKA
-- (volume, satuan, harga satuan, jumlah). `jumlah_manual` TRUE = item lumpsum:
-- angka Jumlah diketik langsung, bukan hasil volume x harga_satuan.
-- `kelompok_rekening_id` NULL = belum masuk kelompok mana pun (tampil di
-- bagian "Tanpa kelompok" / turunan Uraian SSK).
--
-- WAJIB dijalankan di server kantor SEBELUM kodenya dipasang: API Rekening
-- membaca/menulis kolom-kolom ini dan memeriksa soft-FK kelompoknya.

ALTER TABLE kinerja_rekening
  ADD COLUMN kelompok_rekening_id INT NULL DEFAULT NULL
    COMMENT 'Soft-FK ke kinerja_kelompok_rekening.id (tahun + sumber sama)' AFTER subkegiatan,
  ADD COLUMN volume DECIMAL(18,2) NULL DEFAULT NULL AFTER kelompok_rekening_id,
  ADD COLUMN satuan VARCHAR(50) NULL DEFAULT NULL AFTER volume,
  ADD COLUMN harga_satuan DECIMAL(18,2) NULL DEFAULT NULL AFTER satuan,
  ADD COLUMN jumlah DECIMAL(18,2) NOT NULL DEFAULT 0 AFTER harga_satuan,
  ADD COLUMN jumlah_manual BOOLEAN NOT NULL DEFAULT FALSE
    COMMENT 'TRUE = Jumlah diketik manual (lumpsum), bukan volume x harga_satuan' AFTER jumlah,
  ADD INDEX idx_kr_kelompok_rekening (kelompok_rekening_id),
  ADD CONSTRAINT fk_kr_kelompok_rekening FOREIGN KEY (kelompok_rekening_id)
    REFERENCES kinerja_kelompok_rekening(id) ON DELETE SET NULL;

-- Rekening lama belum punya angka: jumlah tetap 0 (bukan ditebak).
