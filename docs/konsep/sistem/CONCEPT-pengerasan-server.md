# Konsep — Pengerasan Server (2026-12-22)

Status: **RENCANA — §3.7 SUDAH DIKERJAKAN (2026-12-22)**, sisanya belum dikerjakan. Nol
tabel/kolom baru. Bagian server operasional berupa berkas pendamping di repo (SQL user,
skrip pemeriksaan, skrip penyalin backup, panduan, daftar periksa).

Dikerjakan sesudah pemilik pull & build commit terakhir (`e5246d5`, berisi `749254e`):
kedua perbaikan unggahan Drive itu belum ada di server.

## 1. Latar belakang

Tinjauan keamanan memberi daftar perbaikan yang sebagian besar hidup di luar kode
aplikasi: user MySQL aplikasi jangan root dan haknya dibatasi, port 3306 tidak terbuka
ke luar, sandi Super Admin kuat + passphrase baru, firewall, patch server, periksa audit
log, dan backup yang tidak bisa ditimpa/dihapus dari server. Pemilik meminta rencana ini
ditulis dulu sebelum dikerjakan.

## 2. Kondisi sekarang (ada di repo, belum tentu begitu di server)

| Hal | Sudah ada di repo / panduan | Celah |
|---|---|---|
| User MySQL | `prima` (bukan root) dibuat di panduan Ubuntu §5.2, tetapi `GRANT ALL PRIVILEGES ON prima_db.*`; `.env.local` memakai `MYSQL_USER="prima"` | aplikasi masih boleh `DROP`/`ALTER`/`CREATE`; belum ada user data-saja |
| Port 3306 | panduan Ubuntu §4.4: `bind-address=127.0.0.1`; §3.3: UFW hanya `OpenSSH` | belum dibuktikan di server (`ss -lntp`, `ufw status`) |
| Backup | `scripts/backup-db.js` 12.00 WIB: `mysqldump --single-transaction --routines --triggers --events --no-tablespaces` → gzip → AES-256-GCM → Drive, rotasi `BACKUP_RETENTION` (30); kartu "Backup database" + "Unggahan Drive yang gagal" di Admin → Pemeliharaan (`lib/admin/kesehatan-aturan.ts`) | unggah, rotasi, dan penghapusan berkas lama memakai token Drive milik server → server yang diambil alih bisa menghapus backup |
| Sandi & passphrase | `lib/security/admin-passphrase.ts`, panel Admin → Akun & Akses → Passphrase Admin, `scripts/reset-passphrase-admin.mjs`, `scripts/setel-sandi-superadmin.mjs` | rotasi sandi/passphrase baru belum dilakukan; murni tindakan di aplikasi |
| Audit | tabel `audit_log`, Admin → Jejak Audit + unduh Excel (`/api/admin/audit-log?unduh=1`), Penjaga tiap 2 menit (`/api/cron/penjaga`) → lonceng Super Admin, retensi per jenis (`lib/security/retensi-audit.ts`) | belum ada jadwal peninjauan rutin |
| Patch | panduan Ubuntu §14: `apt update`/`apt list --upgradable` mingguan, `apt full-upgrade` bulanan | belum ada skrip/checklist ringkas |

## 3. Keputusan dan pembagian kerja

### 3.1 User MySQL aplikasi `prima_app` — hak data saja

- Aplikasi tidak pernah menjalankan DDL: pencarian di `app/` dan `lib/` (2026-12-22)
  tidak menemukan `CREATE TABLE`/`ALTER`/`TRUNCATE`; yang ada hanya baca/tulis data dan
  baca `information_schema` (dibuka untuk user mana pun atas database-nya sendiri).
- User baru `prima_app@localhost` dan `prima_app@127.0.0.1` diberi hak di `prima_db.*`:
  `SELECT, INSERT, UPDATE, DELETE`, ditambah hak yang dibutuhkan `mysqldump`
  (`SHOW VIEW, TRIGGER, EVENT`, dan `LOCK TABLES` bila perlu). `--no-tablespaces` sudah
  dipakai sehingga `PROCESS` tidak diperlukan. Bila `--routines` ternyata menuntut hak
  lain, hak itu ditambahkan setelah uji nyata — bukan ditebak.
- User admin `prima` tetap ada untuk impor skema, migrasi (`docs/migrations/`), dan
  restore (`sudo mysql` tetap boleh dipakai). Aplikasi dan `backup-db.js` pindah ke
  `prima_app` lewat `MYSQL_USER`/`MYSQL_PASSWORD` di `.env.local`.
- `backup-db.js` memakai user yang sama untuk mencatat ke `drive_arsip`/`drive_health`
  (butuh `INSERT`/`UPDATE`) dan untuk `mysqldump`. Karena itu backup manual wajib diuji
  sesudah ganti user.
- Rollback gampang: kembalikan `MYSQL_USER="prima"` di `.env.local`, `pm2 restart prima`.

### 3.2 Port 3306 & firewall — dibuktikan, bukan diasumsikan

- Skrip baca-saja `scripts/periksa-server.sh` untuk dijalankan di server: melaporkan
  `OK`/`PERIKSA` tanpa mengubah apa pun. Isinya: `ss -lntp` untuk 3306 dan 3000 (harus
  `127.0.0.1`), `ufw status verbose` (hanya OpenSSH), status `mysql`/`cloudflared`/`cron`,
  `sshd` (`PasswordAuthentication no` bila kunci SSH sudah dipakai), izin `.env.local`
  `600`, `SHOW GRANTS` user aplikasi (bila bisa dibaca user itu), jumlah paket
  `apt list --upgradable`, dan baris terakhir `scripts/backup-db.log` +
  `backups-pending/`.
- Perbaikan (bila ada yang salah) dilakukan pemilik di server; panduan hanya menyebut
  perintahnya.

### 3.3 Sandi Super Admin + passphrase

- Tidak perlu kode baru. Ganti sandi lewat halaman Profil atau
  `node scripts/setel-sandi-superadmin.mjs`; ganti passphrase lewat Admin → Akun & Akses
  → Passphrase Admin (wajib passphrase lama). Lupa passphrase: `node
  scripts/reset-passphrase-admin.mjs [username]`, lalu buat lagi di gerbang `/admin`.
- Ditambahkan ke checklist: rotasi berkala (mis. tiap 6 bulan) dan segera setelah ada
  staf yang keluar. Jejak `ADMIN_PASSPHRASE_SET`/`ADMIN_BUKA_KUNCI` tercatat di audit.

### 3.4 Backup yang tidak bisa ditimpa/dihapus dari server

- Masalahnya bukan enkripsi (sudah AES-256-GCM), melainkan **kunci penghapus** ada di
  server: token Drive server dan `BACKUP_RETENTION` dijalankan dari server.
- Pilihan yang ditimbang:
  1. **Tarik ke perangkat kedua (disarankan, tanpa biaya)** — laptop/PC kantor lain
     dengan akun Google berbeda diberi akses baca ke folder `01 Backup Database`, lalu
     `scripts/salin-backup-drive.mjs` mengunduh berkas `.enc` baru ke disk luar server.
     Kredensialnya milik perangkat/akun itu, jadi server tidak bisa menghapus salinannya.
  2. Arsip bulanan manual ke media lain (flashdisk/HDD) oleh petugas — cadangan bila
     pilihan 1 belum terpasang.
  3. Penyimpanan dengan kunci tahan hapus (S3 Object Lock / Workspace Vault) —
     berbayar dan lebih rumit, **tidak** dipilih untuk sekarang.
- Isi yang disalin hanya berkas terenkripsi; `BACKUP_ENC_PASSWORD` tetap di pengelola
  sandi, tidak di perangkat salinan. Skrip tidak menghapus apa pun (baik di Drive maupun
  lokal); pembersihan berkas lama dilakukan pemilik.
- Pengingat backup gagal sudah ada di Admin → Pemeliharaan. Notifikasi keluar
  (email/webhook) sengaja tidak dibuat sekarang.

### 3.5 Periksa audit log

- Tangga peninjauan ditulis di checklist: **mingguan** lihat lonceng Penjaga + tab Jejak
  Audit (saring `LOGIN_GAGAL`, perubahan peran/pintu, `ADMIN_PASSPHRASE_DITOLAK`,
  unduhan borongan), **bulanan** unduh Excel jejak audit sebagai arsip. Tidak ada skrip
  baru di tahap ini — layar dan unduhannya sudah ada.

### 3.6 Patch server

- Panduan §14 sudah mengatur jadwal mingguan/bulanan. Skrip pemeriksaan ikut melaporkan
  jumlah paket yang perlu di-upgrade. `unattended-upgrades` (patch keamanan otomatis,
  kernel tetap reboot manual) dicatat sebagai **opsi** yang keputusannya di pemilik.

### 3.7 Tambahan — tinjauan arsitektur Penjaga Responsif (✅ dikerjakan 2026-12-22)

Dua butir dari tinjauan arsitektur Penjaga Responsif (2026-12-22) yang menyentuh kode
repo, bukan server. Keduanya **sudah dikerjakan** dan tidak mengubah tabel.

Hasil: (1) `lib/admin/titik-respons.ts` (`mulai`/`majukan`) dipakai
`penjaga-respons-data.ts`, diuji tanpa MySQL (E1–E5 di `scripts/test-penjaga-respons.mts`);
(2) `POST /api/config` kini memanggil `cekTahananFitur('sakelar', session)`, aksi
`aktifkan` diputuskan **ikut ditahan** — gerbang `wewenang` dipasang di awal
`PATCH /api/admin/users` sehingga berlaku untuk semua aksinya (`aktifkan`, `nonaktif`,
`ubah-role`, `putus-sesi`, `reset-password`). Uji cakupan route tulis (F1–F4) memindai
`app/api/**/route.ts`, mencocokkan jenis audit `SAKELAR`/`WEWENANG` ke fiturnya, dan
memeriksa gate di handler terkait; route yang tadinya terlewat ikut digerbang:
`PUT /api/admin/tugas-terjadwal`, `POST`/`DELETE /api/admin/pusat-akses`,
`POST /api/admin/users`, `POST /api/admin/users/[id]/unlock-promotion`, dan
`POST /api/admin/users/[id]/revoke-probation`.

1. **Modul titik respons** (rekomendasi „eksekutor”). Aturan „putaran pertama mulai dari
   id terbaru `penjaga_insiden`, sesudah itu pakai nilai tersimpan” sekarang menempel di
   dalam transaksi `jalankanResponsPenjaga` lewat fungsi privat `bacaTitikRespons` di
   `lib/admin/penjaga-respons-data.ts` (baris 56 dan 146). Akibatnya aturan yang menjaga
   antrean lama tidak dieksekusi hanya teruji lewat DB (`test-penjaga-respons-db.mts`) dan
   pemeriksaan teks statis (D12b/D12c). Usul: pisahkan ke modul murni
   `lib/admin/titik-respons.ts` dengan antarmuka `mulai(pen) → { titik, pertama }` dan
   `majukan(pen, id)`; adapter DB di belakangnya. Orkestrator tidak perlu tahu bentuk baris
   `app_config`, dan uji murni bisa jalan tanpa MySQL.
2. **Gerbang tahanan fitur** (rekomendasi pertama — leverage terbesar untuk risiko nyata:
   route tulis yang terlewat saat A4/A5/A6 menahan fitur). Tahanan sudah terpasang di route
   yang tercantum di konsep Penjaga §7, tetapi cakupannya masih bergantung daftar route
   yang ditulis tangan di `scripts/test-penjaga-respons.mts` (D27–D29). Ada celah nyata per
   2026-12-22: `POST /api/config` menulis audit `CONFIG_UPDATE` (digolongkan `SAKELAR` di
   `lib/security/pantau-audit.ts:43`) tetapi **tidak** memanggil
   `cekTahananFitur('sakelar', session)`, padahal konsep Penjaga §6.2 menyebut route
   `CONFIG_UPDATE` termasuk yang ditahan. Konsep Penjaga §9 juga mencatat „route tulis
   modul lain yang belum terdaftar perlu ditambahkan”. Usul: satu peta route → fitur yang
   dipakai uji cakupan (memindai route tulis terkait, bukan daftar manual), tambahkan
   gerbang di route yang terlewat (`POST /api/config` dulu), dan putuskan apakah aksi
   `aktifkan` di `PATCH /api/admin/users` ikut ditahan.

Dikerjakan di repo kalau pemilik setuju; tidak harus satu commit dengan pengerasan server.

## 4. Berkas yang akan dibuat/diubah (repo)

Baru:
- `docs/panduan/prima-app-user.sql` — pembuatan `prima_app` + haknya (sandi diisi
  pemilik, bukan di repo).
- `scripts/periksa-server.sh` — pemeriksaan baca-saja untuk server Ubuntu.
- `scripts/salin-backup-drive.mjs` — penyalin berkas `.enc` dari Drive ke perangkat kedua.
- `lib/admin/titik-respons.ts` — modul murni titik respons (§3.7 butir 1).

Diubah:
- `docs/panduan/PANDUAN-instalasi-prima-ubuntu.md` — bagian baru keamanan & langkah
  pengerasan (rujukan ke SQL/skrip di atas).
- `docs/panduan/DAFTAR-PERIKSA-prima-ubuntu.md` — poin pemeriksaan baru (MySQL user,
  3306, UFW, patch, audit, backup salinan).
- `lib/admin/penjaga-respons-data.ts` — memakai `lib/admin/titik-respons.ts` (§3.7 butir 1).
- `app/api/config/route.ts` — tambah `cekTahananFitur('sakelar', session)` (§3.7 butir 2).
- `scripts/test-penjaga-respons.mts`, `scripts/test-penjaga-respons-db.mts` — uji baru
  untuk titik respons murni dan cakupan gerbang tahanan fitur.
- `docs/konsep/sistem/CONCEPT-penjaga-respons-otomatis.md` — catat celah & perbaikannya.
- `CLAUDE.md` — ringkasan perubahan saat selesai.

Verifikasi: `bash -n scripts/periksa-server.sh`; `node --check
scripts/salin-backup-drive.mjs`; `npx tsc --noEmit` dan ESLint bila ada berkas yang
termasuk pemeriksaan TypeScript/ESLint; SQL diuji di MySQL lokal (bila hidup) atau
diperiksa sintaksnya.

## 5. Urutan pengerjaan

1. **Repo, satu commit di atas `e5246d5`** — semua berkas §4 (pengerasan server) plus
   §3.7 bila pemilik setuju; boleh dipecah dua commit bila ingin dipisah.
2. **Pemilik di server, sesudah pull + build + restart** (sekaligus memuat perbaikan
   LKJIP & tombol cadangan JSON):
   1. ganti sandi Super Admin dan buat passphrase baru;
   2. jalankan `bash scripts/periksa-server.sh`, catat hasil `PERIKSA`;
   3. buat `prima_app`, ganti `.env.local`, restart, uji simpan data dan backup manual
      (`node scripts/backup-db.js`), baru anggap selesai;
   4. pasang penyalin backup di perangkat kedua (atau lakukan arsip bulanan manual
      pertama);
   5. jadwalkan tinjauan audit mingguan dan patch bulanan sesuai checklist.

Tidak ada migrasi tabel baru. SQL user dijalankan manual sekali di server.

## 6. Risiko dan yang belum bisa dipastikan

- `prima_app` bisa menolak alur tertentu bila ada hak lain yang terpakai (mis.
  `mysqldump --routines`). Itu ketahuan saat uji backup; rollback = `MYSQL_USER="prima"`
  lalu restart.
- Perangkat kedua dan akun Google kedua berada di luar repo; backup tahan hapus baru
  selesai bila pemilik memasangnya.
- Keadaan nyata server (UFW aktif, 3306 tertutup, isi `.env.local`, paket tertinggal)
  belum diperiksa dari sini; skrip pemeriksaan yang akan menjawabnya.
- `unattended-upgrades` bisa me-restart layanan atau meminta reboot — karena itu
  opsional dan tidak dipasang otomatis.
