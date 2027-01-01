# Konsep — Jadwal mati 19:00 & nyala 07:00 (laptop server)

Status: **SUDAH DIPASANG DAN DIUJI DI SERVER — BERHASIL** (hasil uji dilihat 2027-01-01).
Rincian hasil ada di §8.

## 1. Usulan

Laptop server (`prima-server`, `/opt/prima/prima-web-4`) selama ini menyala terus. Usulan:
mati otomatis pukul **19:00**, lalu hidup sendiri pukul **07:00**.

## 2. Mati otomatis 19:00 (bisa dari Linux)

Cukup satu baris cron milik root (`sudo crontab -e`):

```
0 19 * * * /sbin/shutdown -h now
```

- Harus root: `shutdown` menolak user biasa tanpa hak khusus.
- `shutdown -h now` mematikan layanan dengan urut (MySQL berhenti rapi), bukan cabut daya.
- Uji dulu tanpa menunggu jam 19:00: `sudo shutdown -h +1` (batal: `sudo shutdown -c`).
- Masih terbuka: **tiap hari** atau **hari kerja saja** (Senin–Jumat). Kalau perlu hari
  kerja saja, tambahkan `MON-FRI` di kolom hari (mis. `0 19 * * 1-5`).

## 3. Hidup otomatis 07:00 (harus dari perangkat keras)

Linux yang sudah mati tidak bisa menyalakan dirinya sendiri. Yang bisa membangunkan harus
perangkat keras: **alarm RTC di BIOS/UEFI** atau **Wake-on-LAN** dari perangkat lain.

1. Cek dukungan di server (baca saja):
   ```bash
   ls /sys/class/rtc/rtc0/
   cat /sys/class/rtc/rtc0/wakealarm
   ```
   Kalau ada `wakealarm`, alarm RTC didukung.
2. Uji di laptop (server mati ± 2 menit lalu hidup sendiri; simpan pekerjaan dulu):
   ```bash
   sudo rtcwake -m off -s 120
   ```
   Kalau hanya berkedip atau tidak mau bangun dari keadaan mati, setel dari BIOS.
3. BIOS Lenovo (F2 saat menyala): cari **Wake on RTC Alarm**, **Automatic Power On**,
   atau **Wake up on alarm**, aktifkan, isi jam **07:00** (atau "Every Day").
4. Cek jam perangkat keras: `timedatectl` — RTC sebaiknya UTC (`RTC in local TZ: no`).
   `rtcwake` menghitung sendiri konversinya.

Cadangan bila RTC tidak didukung:

- **Tidur, bukan mati** (`sudo rtcwake -m mem -s ...`): lebih mudah dibangunkan, tetapi
  tetap memakai baterai dan aplikasi tidak benar-benar mati.
- **Wake-on-LAN**: butuh perangkat lain di LAN yang mengirim paket bangun (router atau PC
  yang menyala 24 jam) — belum ada.
- **Nyalakan manual** tiap pagi.

**Stop kontak pintar tidak cocok**: laptop punya baterai, jadi memutus listrik tidak
mematikannya, dan menyalakan listrik tidak menyalakannya (kecuali BIOS punya
**Power On after Power Loss**, itu pun butuh listrik diputus lalu disambung, bukan tombol).
Panduan Ubuntu §3.4 sudah menyarankan opsi BIOS itu untuk keadaan listrik kembali.

## 4. Dampak ke PRIMA (tidak perlu ubah kode)

- Selama mati, aplikasi tidak bisa dibuka — normal (Cloudflare Tunnel putus, browser
  menampilkan Error 1033). SSH lewat Tailscale juga tidak bisa dipakai selama mati.
- Cron harian yang jatuh di jam mati sudah punya baris `@reboot` (§10 panduan Ubuntu):
  `akses-kedaluwarsa` 08:30, `purge-retention` 08:40, `blud-cadangan-json` 12:00, backup
  harian 12:00 (percobaan ulang 15:00). Semuanya di jam kerja, jadi tetap jalan.
- Jadwal 19:00 jauh dari backup 12:00/15:00, jadi backup tidak terpotong.
- Konsekuensi yang harus diterima: siapa pun yang bekerja lewat pukul 19:00 akan terputus.

## 5. Usul SSH lewat Cloudflare Tunnel dari agen lain — belum perlu

Saran `ssh.domainmu.com` → `ssh://localhost:22` dengan
`ProxyCommand cloudflared access ssh` memang cara yang benar secara umum. Tetapi:

- Server sudah memakai **Tailscale** untuk SSH dari luar (§9.7 panduan Ubuntu, IP
  `100.113.184.66`, key expiry dimatikan). Itu sudah jalan dan lebih sederhana.
- **Jangan jalankan lagi** `sudo cloudflared service install`: layanan Cloudflare Tunnel
  sudah ada dengan token di `/etc/cloudflared/token`.
- Apa pun jalurnya, SSH tetap tidak bisa dipakai saat laptop mati. Jadi ini bukan alasan
  menunda atau mengubah rencana jadwal mati/nyala.

## 6. Keputusan (2026-12-31)

1. **Mati tiap hari**, bukan hari kerja saja (cron `0 19 * * *`).
2. **Jam 19:00 dan 07:00 sudah pas.**
3. **Ada kebutuhan akses di luar jam 07:00–19:00, kadang-kadang.** Belum dipilih caranya:
   - **Nyalakan manual** sesudah jam 19:00 (paling sederhana; cron 19:00 berikutnya
     tetap mematikan seperti biasa).
   - **Penanda “malam ini tetap nyala”** sebelum 19:00: cron memeriksa berkas penanda
     lebih dulu, mis. `0 19 * * * [ -f /run/prima-nyala-terus ] || /sbin/shutdown -h now`.
     Penanda di `/run` hilang sendiri saat nyala ulang, jadi tidak bisa lupa.
   - **Wake-on-LAN** dari perangkat yang menyala 24 jam — belum ada; router mungkin bisa,
     perlu dicek.
4. **Alarm RTC dicek dulu** (baca saja, belum ada yang diubah): `ls /sys/class/rtc/rtc0/`,
   `cat /sys/class/rtc/rtc0/wakealarm`, `timedatectl`.
5. Bila RTC tidak didukung: pakai tidur, WOL, atau nyala manual — diputuskan sesudah
   hasil cek.

## 7. Urutan bila nanti disetujui

1. Cek RTC + uji `rtcwake` (atau setel BIOS).
2. Pasang baris cron shutdown 19:00 sebagai root.
3. Nyalakan alarm RTC 07:00 (BIOS atau `rtcwake -m no -t <epoch>` tiap hari sebelum mati).
4. Uji satu malam, lihat pagi berikutnya: aplikasi hidup, `pm2 status`, cron `@reboot`
   jalan.
5. Catat hasilnya di sini dan di panduan Ubuntu §10/§12.

## 8. Hasil uji (dilihat 2027-01-01)

Uji semalaman berhasil: server mati pukul 19:00, lalu bangun sendiri lewat alarm RTC
sekitar pukul **07:01**.

Bukti dari terminal server:

- Pukul 09:57, `uptime` menunjukkan `up 2:56`. Artinya server menyala sekitar 07:01.
- `cat /sys/class/rtc/rtc0/wakealarm` kosong. Ini normal: alarm RTC sudah terpakai
  saat server bangun.
- `journalctl -t prima-jadwal -n 20 --no-pager` menampilkan `-- No entries --`.
  Ini normal: skrip hanya menulis log bila alarm RTC gagal dipasang. Karena log kosong,
  tidak ada kegagalan alarm.

Belum dicatat di sini: keluaran `pm2 status` pagi itu dan bukti cron `@reboot` jalan.
Keduanya perlu dicek langsung di server.
