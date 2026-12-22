-- migration-penjaga-tindakan.sql
-- Penjaga Responsif — fondasi tindakan otomatis Penjaga (tahap 1–4).
-- Konsep: docs/konsep/sistem/CONCEPT-penjaga-respons-otomatis.md §6.1, §7.
-- WAJIB dijalankan di server kantor SEBELUM kodenya dipasang: cron penjaga, panel tindakan, dan laporan
-- membaca tabel ini. Tanpa tabel ini respons Penjaga berhenti tenang (fail-open) dan tidak menindak apa pun.
--
-- Satu baris = satu tindakan yang direncanakan/diambil mesin untuk satu dugaan. Baris tidak pernah dihapus
-- manual; pencabutan hanya mengisi dicabut_pada/dicabut_oleh. `sampai` wajib terisi (tidak ada tindakan tanpa
-- batas waktu). Retensi mengikuti penjaga_insiden lewat purge-retention.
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

-- Bawaan aman: mode LAPOR hanya mencatat rencana, belum mengeksekusi apa pun.
-- Isi rusak/absen tetap dibaca sebagai bawaan oleh lib/admin/penjaga-respons-aturan.ts.
INSERT IGNORE INTO app_config (`key`, value) VALUES (
  'penjaga_tindakan_atur',
  '{"mode":"LAPOR","aturan":{"A1b":{"aktif":true,"jenis":"BLOKIR_IP","lamaMenit":30},"A2":{"aktif":true,"jenis":"KUNCI_AKUN","lamaMenit":15},"A4":{"aktif":true,"jenis":"TAHAN_FITUR","lamaMenit":15},"A5":{"aktif":true,"jenis":"TAHAN_FITUR","lamaMenit":15},"A6":{"aktif":true,"jenis":"KUNCI_AKUN","lamaMenit":15}},"eskalasi":{"lipat":2,"jendelaJam":24,"maksMenit":1440}}'
);
