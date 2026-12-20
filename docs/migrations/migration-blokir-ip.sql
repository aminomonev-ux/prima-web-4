-- migration-blokir-ip.sql
-- Blokir IP otomatis (ambang gagal login per IP) & manual dari Admin Panel → Insiden.
-- WAJIB dijalankan di server sebelum kode dipasang: login, getSession, dan panel membaca tabel ini.
-- Tidak ada data pribadi selain alamat IP + alasan; baris tidak dihapus, hanya dicabut (dicabut_pada).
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
