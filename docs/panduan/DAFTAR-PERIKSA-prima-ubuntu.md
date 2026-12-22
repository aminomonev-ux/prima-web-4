# Daftar Periksa Singkat — PRIMA di Laptop Ubuntu

Jalankan di laptop Ubuntu sebagai user **`prima`** (kecuali baris yang diawali `sudo`).
Ganti `prima.<domain>.my.id` dengan domain Anda. Kerjakan berurutan; berhenti di langkah
pertama yang tidak cocok, lalu lihat bagian gangguan di
[`PANDUAN-instalasi-prima-ubuntu.md`](PANDUAN-instalasi-prima-ubuntu.md) §16.

## 0. Jaringan dan pindah lokasi (Wi-Fi rumah → LAN kantor)

- [ ] Kabel LAN kantor terdeteksi dan mendapat IP
  ```bash
  ip -4 addr show enp2s0
  ```
  Harus: `state UP` dan ada `inet 192.168.x.x/…` (atau `10.x.x.x`).

- [ ] Netplan benar dan IP kantor menetap
  ```bash
  ls -l /etc/netplan/
  for f in /etc/netplan/*.yaml; do echo "== $f"; sudo grep -n -A6 'enp2s0' "$f"; done
  ip -4 addr show enp2s0
  ip route
  ```
  Harus: berkas aktif (di server: `00-installer-config.yaml`) memuat `dhcp4: true` dan
  `optional: true` untuk `enp2s0`; blok `wifis:` sudah dihapus/dikomentari; IP kantor
  `192.168.100.82/24` dan gateway `192.168.100.1` (tulisan `dynamic` normal untuk DHCP).
  Reservasi DHCP: MAC `54:e1:ad:af:ff:9f` → `192.168.100.82`.

- [ ] Tunnel tetap hidup setelah pindah jaringan
  ```bash
  systemctl is-active cloudflared
  ```
  Harus: `active`; domain terbuka dari HP dengan data seluler.

- [ ] (Setelah menetap di kantor) SSH hanya dari subnet kantor
  ```bash
  sudo ufw status verbose
  ```
  Harus: hanya aturan dari subnet kantor untuk port 22 (ditambah `tailscale0` bila memakai
  Tailscale). **Jangan** dilakukan selama laptop masih berpindah-pindah jaringan.

- [ ] Tailscale aktif untuk SSH remote
  ```bash
  systemctl is-active tailscaled
  tailscale ip -4
  tailscale status
  ```
  Harus: `active`; IP `100.x.y.z` tercetak (server: `100.113.184.66`); laptop juga login
  akun Tailscale yang sama dan bisa `ssh prima@100.113.184.66`. Key expiry mesin server
  sudah dimatikan di admin console.

## 1. Sistem, waktu, dan daya

- [ ] Zona waktu WIB dan jam tersinkron
  ```bash
  timedatectl
  ```
  Harus: `Time zone: Asia/Jakarta`, `System clock synchronized: yes`, `NTP service: active`.

- [ ] RAM dan swap
  ```bash
  free -h
  swapon --show
  grep /swapfile /etc/fstab
  ```
  Harus: `Swap` ≥ `8.0Gi`; `/swapfile` muncul di `swapon --show`; baris
  `/swapfile none swap sw 0 0` ada di `/etc/fstab`.

- [ ] Disk masih lapang dan laptop tidak tidur saat ditutup
  ```bash
  df -h /
  systemctl status sleep.target | head -n 3
  ```
  Harus: sisa disk cukup (minimal beberapa GB bebas); `sleep.target` = `masked`.

## 2. Node, npm, PM2

- [ ] Versi Node dan npm persis
  ```bash
  node -v
  npm -v
  which node
  ```
  Harus: `node -v` = `v22.…` dan ≥ `v22.23.4`; `npm -v` = `10.8.2`; `which node` =
  `/usr/bin/node`.

- [ ] PM2 terpasang
  ```bash
  pm2 -v
  ```
  Harus: nomor versi tercetak (mis. `6.x`).

## 3. MySQL dan skema

- [ ] MySQL hidup dan hanya lokal
  ```bash
  systemctl is-active mysql
  sudo mysql -e "SELECT VERSION(); SELECT @@sql_mode; SELECT NOW();"
  sudo ss -lntp | grep 3306
  ```
  Harus: `active`; versi ≥ `8.0.13` (8.4 lebih baik); `sql_mode` memuat
  `ONLY_FULL_GROUP_BY`, `STRICT_TRANS_TABLES`, `NO_ZERO_DATE`; `NOW()` = jam WIB;
  alamat `127.0.0.1:3306` (bukan `0.0.0.0:3306`).

- [ ] Skema sinkron dan sakelar lengkap
  ```bash
  cd /opt/prima/prima-web-4
  node scripts/check-schema.mjs
  node scripts/cek-tahap-0.mjs
  ```
  Harus: `check-schema` berbunyi **SINKRON**; `cek-tahap-0` baris **PUTUSAN** = `OK`,
  tanpa sakelar `!!` yang tidak disengaja.

## 4. Aplikasi dan PM2

- [ ] Aplikasi online
  ```bash
  pm2 status
  systemctl is-active "pm2-$USER"
  curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/login
  ```
  Harus: `prima` = `online`; `pm2-prima` = `active`; kode HTTP = `200`.

- [ ] Hanya mendengarkan di laptop sendiri (mode tunnel)
  ```bash
  sudo ss -lntp | grep 3000
  ```
  Harus: `127.0.0.1:3000` (kalau `0.0.0.0:3000`, itu mode LAN — lihat panduan §6.4).

- [ ] Log tidak banjir galat
  ```bash
  pm2 logs prima --lines 100 --nostream
  ```
  Harus: tidak ada galat berulang; `DEGRADED` tidak muncul (Redis memang tidak dipakai);
  satu baris `mode memori per-proses … konfigurasi normal` wajar.

## 5. LibreOffice (PDF)

- [ ] PDF siap
  ```bash
  ls -l /usr/bin/soffice
  python3 -c "import uno; print('uno OK')"
  ```
  Harus: `/usr/bin/soffice` ada; tercetak `uno OK`.

## 6. Tunnel dan domain

- [ ] cloudflared hidup
  ```bash
  systemctl is-active cloudflared
  ```
  Harus: `active`.

- [ ] Bisa dibuka dari luar LAN
  Dari HP dengan **data seluler**, buka `https://prima.<domain>.my.id` → halaman login
  PRIMA dengan HTTPS valid. Atau dari komputer lain:
  ```bash
  curl -sI https://prima.<domain>.my.id/login | head -n 1
  ```
  Harus: `HTTP/2 200` (atau `HTTP/1.1 200`).

- [ ] Login `superadmin` berhasil, ganti sandi lewat **Profil**, dan sesi tetap masuk
  setelah pindah halaman.

## 7. Cron (9 tugas)

- [ ] Layanan cron hidup dan jadwal terpasang
  ```bash
  systemctl is-active cron
  crontab -l | grep -c 'cron.sh'
  crontab -l | grep -c 'backup-harian.sh'
  ```
  Harus: `active`; hitungan pertama **12** (9 jadwal + 3 `@reboot`); hitungan kedua **3**
  (12:00, 15:00, `@reboot`). Pastikan `crontab -l` dijalankan sebagai user `prima`.

- [ ] Satu tugas jalan dengan tangan
  ```bash
  /opt/prima/cron.sh penjaga
  tail -n 5 /opt/prima/logs/cron.log
  ```
  Harus: baris `OK penjaga (200)`. Kalau `401`, periksa `CRON_SECRET` di `.env.local`
  (tanda kutip/spasi) lalu `pm2 restart prima`.

- [ ] Panel melihat semua tugas hidup
  **Admin Panel → Kesehatan Sistem → Tugas terjadwal**: kesembilan tugas berstatus JALAN
  (hijau). Tugas harian yang baru dipasang boleh "Menunggu" sampai putaran pertamanya;
  jalankan dengan tangan seperti di atas untuk membuktikannya.

## 8. Google Drive dan backup

- [ ] Drive tersambung
  **Admin Panel → Drive & Backup → UJI SEKARANG** → semua baris **OK**; "Folder Induk"
  menunjukkan folder yang benar.

- [ ] Backup manual berhasil
  ```bash
  cd /opt/prima/prima-web-4
  node scripts/backup-db.js
  ```
  Tunggu sampai prompt kembali. Log harus memuat `[DUMP-OK]`, `[UPLOAD-OK]`, `[DONE]`,
  dan `[SALINAN]` dengan jam barusan (nama berkas = jam WIB).

- [ ] Log, antrean, dan Drive sesuai
  ```bash
  tail -n 12 scripts/backup-db.log
  ls -la backups-pending
  ```
  Harus: `[UPLOAD-OK]` hari ini; `backups-pending` tidak berisi berkas `.enc` yang
  menumpuk. Di Drive: folder `01 Backup Database` berisi berkas
  `prima-db-<tanggal>-<jam>.sql.gz.enc`, dan `06 Salinan Lampiran` mulai terisi.

- [ ] Skrip backup harian benar dan tidak membuat backup kembar
  ```bash
  /opt/prima/backup-harian.sh; echo "kode: $?"
  /opt/prima/backup-harian.sh; echo "kode: $?"
  tail -n 5 /opt/prima/logs/backup-cron.log
  ```
  Harus: kode `0`; panggilan kedua tidak menambah baris `DUMP-OK` baru di
  `scripts/backup-db.log`; `backup-cron.log` tidak berisi `[FATAL]`.

- [ ] Panel backup sehat
  **Admin Panel → Drive & Backup**: backup terbaru = hari ini, tidak ada spanduk merah;
  kartu laporan/arsip Drive tidak menampilkan galat.

## 9. Firewall dan tahan reboot

- [ ] Firewall benar
  ```bash
  sudo ufw status verbose
  ```
  Harus: `Status: active`; hanya `OpenSSH ALLOW`; port `3000` dan `3306` **tidak**
  terbuka ke jaringan.

- [ ] Reboot berjalan sendiri
  ```bash
  sudo reboot
  ```
  Tunggu 2–3 menit, SSH lagi, lalu:
  ```bash
  pm2 status
  systemctl is-active mysql cloudflared cron "pm2-$USER"
  free -h
  swapon --show
  ```
  Harus: `prima` online; semua `active`; swap masih 4 GB. Tunggu 3 menit lalu:
  ```bash
  tail -n 5 /opt/prima/logs/cron.log
  ```
  Harus: muncul baris `OK …` baru (tugas interval dan `@reboot` jalan).

## 10. Cek cepat satu blok

Salin-tempel sekali jalan (dari user `prima`):

```bash
cd /opt/prima/prima-web-4
printf 'node        : %s\n' "$(node -v)"
printf 'npm         : %s\n' "$(npm -v)"
printf 'swap        : %s\n' "$(free -h | awk '/Swap/{print $2}')"
printf 'mysql       : %s\n' "$(systemctl is-active mysql)"
printf 'cloudflared : %s\n' "$(systemctl is-active cloudflared)"
printf 'cron        : %s\n' "$(systemctl is-active cron)"
printf 'pm2 prima   : %s\n' "$(pm2 pid prima)"
printf 'login lokal : %s\n' "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/login)"
printf 'cron OK 5   : %s\n' "$(tail -n 5 /opt/prima/logs/cron.log 2>/dev/null | grep -c ' OK ')"
printf 'backup OK   : %s\n' "$(grep -c "\[UPLOAD-OK\] prima-db-$(TZ=Asia/Jakarta date +%F)-" scripts/backup-db.log 2>/dev/null)"
```

Yang diharapkan: `node` v22.…, `npm` 10.8.2, `swap` 8.0Gi, `mysql`/`cloudflared`/`cron`
`active`, `pm2 prima` angka PID bukan `0`, `login lokal` `200`, `cron OK 5` ≥ 1,
`backup OK` ≥ 1 (sesudah backup hari itu jalan). Skema & Drive tetap diperiksa lewat
§3 dan §8 karena butuh database/token.

## 11. Memperbarui aplikasi (git pull + build)

Di Ubuntu dengan RAM kecil (4 GB), hentikan MySQL dulu supaya memori cukup untuk build.
Jalankan berurutan:

```bash
cd /opt/prima/prima-web-4
pm2 stop prima                                    # opsional, aplikasi berhenti sesaat
git pull origin main                              # ambil kode terbaru
sudo systemctl stop mysql                         # wajib di RAM 4 GB
git diff --name-only HEAD@{1} HEAD | grep -q '^package-lock.json$' && npm ci   # bila paket berubah
NODE_OPTIONS="--max-old-space-size=3584" npm run build 2>&1 | tee /tmp/build.log; echo "EXIT=${PIPESTATUS[0]}"
sudo systemctl start mysql                        # wajib, walau build gagal
pm2 restart prima                                 # atau pm2 start prima bila tadi dihentikan
```

- Pastikan `EXIT=0` sebelum `pm2 restart prima`.
- `sudo systemctl start mysql` harus tetap dijalankan walaupun build gagal (`Ctrl+C` dulu).
- Jangan hapus skrip `prebuild`/`postbuild` di `package.json`; jangan panggil `next build` langsung.
- Rincian dan penanganan OOM/Killed ada di panduan Ubuntu §7.2 dan §15.1.

## 12. Rilis blokir IP (`56e6bcf`)

- [ ] Migrasi dan env terpasang
  ```bash
  cd /opt/prima/prima-web-4
  set -a; . ./.env.local; set +a
  mysql -h "$MYSQL_HOST" -P "$MYSQL_PORT" -u "$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE" -e "SHOW TABLES LIKE 'ip_blokir';"
  grep '^TRUST_PROXY_HEADERS=' .env.local
  ```
  Harus: tabel `ip_blokir` muncul; `TRUST_PROXY_HEADERS="true"` (sah karena bind
  `127.0.0.1:3000` + Cloudflare Tunnel).

- [ ] Build, restart, dan uji DB
  ```bash
  sudo systemctl stop mysql
  NODE_OPTIONS="--max-old-space-size=3584" npm run build 2>&1 | tee /tmp/build.log; echo "EXIT=${PIPESTATUS[0]}"
  sudo systemctl start mysql
  pm2 restart prima
  npx tsx --env-file=.env.local scripts/test-blokir-ip-db.mts
  ```
  Harus: `EXIT=0`, `pm2` prima online, semua uji DB lulus. Kalau build gagal, tetap
  jalankan `sudo systemctl start mysql`.

- [ ] Uji lapangan: dari HP **data seluler** (bukan Wi-Fi kantor karena IP publik dipakai
  bersama), salahkan sandi 10× → balasan 403; cek lonceng Super Admin dan
  Admin → Insiden → BLOKIR IP. Bawaan: 10 kegagalan dalam 10 menit; atur lewat
  `app_config.blokir_ip_atur`.
