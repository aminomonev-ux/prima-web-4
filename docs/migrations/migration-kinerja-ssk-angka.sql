-- migration-kinerja-ssk-angka.sql
-- Kolom pengelompokan + angka rincian pada kinerja_ssk (RKO), per versi.
-- Konsep: pengelompokan rekening belanja (Opsi UI 1 di RKO/Cetak, pagu dikunci ke Jumlah).
--
-- KENAPA: tiap versi RKO (MURNI/PERUBAHAN) membawa kelompoknya sendiri dan
-- rincian volume x harga satuan. `jumlah_manual` TRUE = lumpsum. Pagu baris
-- SELALU sama dengan `jumlah` (dijaga server), kolom `pagu` tetap ada supaya
-- rekap, Laporan, dan KPI tidak perlu diubah.
--
-- BACKFILL: semua baris lama belum punya rincian. Isi `jumlah = pagu` dan
-- tandai lumpsum supaya angka pagu tidak bergeser sedikit pun (L89: rupiah utuh).
--
-- WAJIB dijalankan di server kantor SEBELUM kodenya dipasang.

ALTER TABLE kinerja_ssk
  ADD COLUMN kelompok_rekening_id INT NULL DEFAULT NULL
    COMMENT 'Soft-FK ke kinerja_kelompok_rekening.id (tahun + sumber sama)' AFTER kelompok_belanja_id,
  ADD COLUMN volume DECIMAL(18,2) NULL DEFAULT NULL AFTER kelompok_rekening_id,
  ADD COLUMN satuan VARCHAR(50) NULL DEFAULT NULL AFTER volume,
  ADD COLUMN harga_satuan DECIMAL(18,2) NULL DEFAULT NULL AFTER satuan,
  ADD COLUMN jumlah DECIMAL(18,2) NOT NULL DEFAULT 0 AFTER harga_satuan,
  ADD COLUMN jumlah_manual BOOLEAN NOT NULL DEFAULT FALSE
    COMMENT 'TRUE = Jumlah diketik manual (lumpsum), bukan volume x harga_satuan' AFTER jumlah,
  ADD INDEX idx_ks_kelompok_rekening (kelompok_rekening_id),
  ADD CONSTRAINT fk_ks_kelompok_rekening FOREIGN KEY (kelompok_rekening_id)
    REFERENCES kinerja_kelompok_rekening(id) ON DELETE SET NULL;

UPDATE kinerja_ssk SET jumlah = pagu, jumlah_manual = TRUE;
