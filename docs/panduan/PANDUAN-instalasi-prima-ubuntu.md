# Panduan Instalasi PRIMA di Ubuntu Server — dari laptop kosong sampai backup harian ke Google Drive

> Panduan ini untuk memasang **PRIMA** di laptop **Lenovo ideapad 310-15IKB (80XK)** yang
> diubah menjadi server **Ubuntu Server**. Isinya disusun dari keadaan repo PRIMA sekarang
> (commit `a291157`, Next.js 16.4.6, React 19.2.6, Node 22 minimal 22.23.4, npm 10.8.2,
> MySQL 8.4, 97 tabel) dan melengkapi `PANDUAN-instalasi-prima.md` yang khusus Windows.
>
> **⚠️ Peringatan besar:** instalasi Ubuntu Server di panduan ini memakai **seluruh isi
> disk**. Windows 10, aplikasi, dan **semua berkas di laptop itu terhapus**. Salin dulu foto,
> dokumen, lisensi, dan berkas penting ke media lain. Jangan lanjut kalau ada data yang belum
> dicadangkan.
>
> Laptop contoh di panduan ini: RAM **4 GB** (4 GB menempel + 1 slot kosong, maksimal 12 GB),
> CPU **Intel Core i5-7200U** (2 inti/4 utas), kartu grafis NVIDIA GeForce 920MX (tidak
> dipakai Ubuntu Server), port LAN RJ-45, baterai 2 sel. Pemakai nyata PRIMA paling banyak
> **4 orang per hari** dan jarang bersamaan, jadi 4 GB cukup untuk aplikasi berjalan — yang
> berat hanya proses **`npm run build`** (typecheck-nya butuh heap Node di atas 3 GB).
> Karena itu panduan ini memakai **swap 8 GB** dan batas memori build 3584 MB dengan MySQL
> dimatikan sementara saat build.
>
> Contoh di panduan: username Ubuntu `prima`, hostname `prima-server`, folder aplikasi
> `/opt/prima/prima-web-4`, domain `prima.<domain>.my.id`. **Ganti dengan milik Anda
> sendiri.**

---

## §0 Sebelum mulai — peta komponen dan pilihan

| Bagian | Isi | Bagian yang dikerjakan |
|---|---|---|
| **Laptop baru diinstall Ubuntu** | belum ada apa-apa | §1 → §17 berurutan |
| **Ubuntu sudah terpasang, aplikasi sudah jalan** | mau memastikan semuanya benar | [`DAFTAR-PERIKSA-prima-ubuntu.md`](DAFTAR-PERIKSA-prima-ubuntu.md) |
| **Tidak ada di Windows** | padanan perintah | tabel di §10 |

### Peta komponen

```
                    ┌──────────────── laptop Lenovo (Ubuntu Server) ─────────────────┐
  HP/laptop ──HTTPS─►│  cloudflared (Cloudflare Tunnel) ──► Next.js :3000 (PM2)      │
  di luar rumah      │                                         │                     │
                    │                                    MySQL 8.x :3306 (127.0.0.1)  │
  laptop di LAN ───►│  domain yang sama (lewat internet)      │ mysqldump           │
                    │  cron (crontab user prima): 9 tugas + backup harian 12:00     │
                    │  LibreOffice + python3-uno: PDF PK & LKJIP                    │
                    └──────────────────────────────┬────────────────────────────────┘
                                                   │ OAuth (refresh token)
                                                   ▼
                                    Google Drive — folder induk PRIMA
                                    01 Backup Database · 02 LKJIP · 03 Cadangan BLUD
                                    04 Buku Besar Aset · 05 Lampiran Usulan
                                    06 Salinan Lampiran · 07 Laporan BBA · 08 Laporan Modul
```

### Yang berbeda dari panduan Windows

| Di Windows | Di Ubuntu | Keterangan |
|---|---|---|
| PowerShell (`$env:...`) | bash (`VAR="nilai" perintah`) | sintaks berbeda, huruf besar-kecil penting |
| Laragon (MySQL) | `mysql-server` dari apt | hidup sendiri saat boot lewat systemd |
| Task Scheduler | **cron** (crontab user `prima`) | §10 |
| `pulihkan-prima.ps1` / tugas "hidupkan aplikasi" | `pm2 startup systemd` + `pm2 save` | PM2 bangun sendiri saat boot, tanpa login |
| `prima-jeda.ps1` / `prima-lanjut.ps1` | `pm2 stop prima` / `pm2 start prima` | tidak ada penjaga yang menyalakan lagi tiap 15 menit |
| `cron.ps1` | `/opt/prima/cron.sh` | §10 |
| `backup-db.js` lewat Task Scheduler | `/opt/prima/backup-harian.sh` lewat cron | §12 |
| `D:\APLIKASI\...` | `/opt/prima/...` | pakai garis miring biasa |
| LibreOffice `.msi` | `apt install libreoffice-writer libreoffice-calc python3-uno` | PDF LKJIP butuh modul `uno` di Python sistem |
| `COOKIE_SECURE=false` (HTTP LAN) | **tidak diisi / `true`** kalau pakai HTTPS | lihat §6.1 |
| Windows Firewall | `ufw` | cukup buka SSH; port 3000 & 3306 tidak dibuka |

> Satu jalur yang **disarankan**: server diakses lewat **domain HTTPS + Cloudflare Tunnel**
> sejak awal. Tidak ada port masuk yang dibuka di router, tidak perlu port forwarding,
> cocok untuk internet rumah ber-CGNAT, dan cookie sesi tetap aman. Mode LAN saja (HTTP)
> juga mungkin — lihat §6.4 — tetapi tidak disarankan untuk jangka panjang.

---

## §1 Laptop dan kesiapan perangkat

### 1.1 Keadaan laptop contoh (dari pemeriksaan)

| Komponen | Keadaan | Cukup untuk PRIMA? |
|---|---|---|
| Model | Lenovo ideapad 310-15IKB (80XK) | ya |
| CPU | Intel Core i5-7200U, 2 inti / 4 utas | ya untuk 4 pemakai; build lambat (5–20 menit) |
| RAM | 4 GB DDR4-2133 (4 GB menempel + 1 slot SO-DIMM kosong; maks. 12 GB) | cukup untuk jalan; **ketat untuk build** |
| Grafis | Intel HD 620 + NVIDIA GeForce 920MX | tidak dipakai; cukup grafis Intel |
| Disk | Seagate `ST1000LM035-1RK172` 1 TB — **HDD** (terbaca di installer) | bisa; lambat — SSD SATA 2,5 inci sangat disarankan bila ada dana |
| Baterai | 2 sel, desain ±39 Wh (kesehatan belum diukur) | server sebaiknya selalu tercolok adaptor |
| Jaringan | LAN `enp2s0` (Realtek RTL8111/8168) + Wi-Fi `wlp3s0` (Realtek RTL8821AE) | **pakai kabel LAN** ke router; Wi-Fi hanya cadangan |

Di Ubuntu, periksa jenis disk dengan:

```bash
lsblk -d -o NAME,ROTA,SIZE,MODEL
```

`ROTA 0` = SSD, `ROTA 1` = HDD. Kalau masih HDD, pertimbangkan mengganti dengan SSD SATA
2,5 inci 240/256 GB (dampaknya paling terasa untuk MySQL, build, dan backup). Kalau ingin
build lebih nyaman, tambah satu keping **RAM DDR4-2133 SO-DIMM 4 GB atau 8 GB** di slot yang
kosong (total 8 GB atau 12 GB — konfirmasi ke penjual dengan menyebut tipe laptopnya).

### 1.2 Sebelum menghapus Windows

1. **Cadangkan data** ke flashdisk/Drive/PC lain.
2. Siapkan **flashdisk minimal 8 GB** (isinya terhapus).
3. Siapkan PC lain untuk membuat USB installer dan mengelola lewat SSH.
4. Catat setelan jaringan kantor/rumah yang masih diperlukan.
5. Kalau perlu, **sebelum menghapus Windows** salin juga huruf dari `C:\Windows\Fonts`
   yang dipakai dokumen (mis. Arial, Times New Roman, Calibri, Cambria, Segoe UI Symbol) —
   lihat §4.5.
6. Laptop tidak perlu Windows lagi: setelah Ubuntu terpasang, **jangan** pasang lagi Windows
   atau dual boot (disk dan RAM kecil; dua sistem hanya menambah masalah).

### 1.3 Pemeriksaan fisik

- Periksa baterai: kalau menggembung, panas tidak wajar, atau casing terangkat, **jangan
  dipakai** — ganti dulu.
- Bersihkan ventilasi dan kipas. Letakkan di permukaan datar dan keras; jangan tertutup kain.
- Pakai adaptor asli. Server akan menyala terus, jadi **selalu tercolok listrik**.
- Pastikan kabel LAN dan port router masih berfungsi. Colok kabel LAN sebelum instalasi
  supaya jaringan langsung dikenali installer.

---

## §2 Memasang Ubuntu Server

Panduan ini memakai **Ubuntu Server LTS 26.04** (rilis April 2026, didukung sampai 2031,
sudah membawa MySQL 8.4). **Ubuntu Server 24.04 LTS** juga boleh (didukung sampai 2029,
membawa MySQL 8.0.x yang tetap memenuhi syarat minimal 8.0.13); perbedaan langkahnya kecil
dan ditandai di §4.

### 2.1 Membuat USB installer

1. Di komputer lain, unduh **Ubuntu Server LTS 64-bit (amd64)** dari
   https://ubuntu.com/download/server (pilih 26.04 LTS; 24.04 LTS juga boleh).
2. Colok flashdisk 8 GB (isinya terhapus).
3. Tulis ISO ke flashdisk dengan **Rufus** (https://rufus.ie) atau balenaEtcher.
   - Rufus: pilih berkas ISO → *Start* → pilih **Write in ISO Image mode** → OK.
   - Biarkan skema partisi bawaan (GPT/UEFI).

### 2.2 Memulai installer

1. Colok flashdisk ke laptop, lalu nyalakan.
2. Buka **Boot Menu**: tombol **F12** (atau tombol **Novo** di samping tombol daya pada
   laptop Lenovo). Daftar di ideapad 310 ternyata berbeda dari dugaan:
   - `USB HDD : SanDisk` — entri **legacy**; memilih ini gagal dengan pesan
     `ERROR: BIOS/LEGACY BOOT OF UEFI-ONLY MEDIA`.
   - `Linpus lite (SanDisk)` — entri **UEFI**; pilih yang ini.
   Kalau terlanjur memilih `USB HDD`, ulangi boot lalu pilih `Linpus lite`. Alternatif:
   masuk BIOS (F2), pastikan mode **UEFI** aktif / *Legacy* mati, simpan dengan F10.
3. Di layar GRUB, pilih **Try or Install Ubuntu Server** (terpilih sendiri setelah ±18 detik).
4. Ikuti installer:
   - **Language**: English (atau pilihan yang tersedia; tidak memengaruhi aplikasi).
   - **Installer update**: boleh *Continue without updating*.
   - **Keyboard**: pilih *English (US)* atau sesuai keyboard.
   - **Choose the type of installation** (26.04): pilih **Ubuntu Server** — bukan baris
     *minimized* — dan biarkan kotak *third-party drivers* kosong.
   - **Network**: installer memperlihatkan `enp2s0` (LAN) dan `wlp3s0` (Wi-Fi).
     Dengan kabel LAN, `enp2s0` langsung `connected` + IP (mis. `192.168.1.50/24`).
     Tanpa kabel LAN, Wi-Fi bisa dicoba lewat §2.4; kalau macet, pilih
     **Continue without network** — instalasi tetap jalan.
   - **Proxy**: kosongkan.
   - **Mirror**: biarkan bawaan lalu **Done**. Tanpa internet mungkin muncul peringatan
     gagal menghubungi mirror — tetap lanjutkan.
   - **Storage**: pilih **Use an entire disk** → pilih disk laptop → biarkan pembagian
     bawaan (LVM) → **Done** → setujui peringatan penghapusan. **Jangan** centang
     *Encrypt the LVM group with LUKS*: sandi enkripsi harus diketik setiap kali laptop
     menyala, jadi server tidak bisa hidup sendiri.
     ⚠️ Langkah ini **menghapus seluruh isi disk**, termasuk Windows.
   - **Profile**: isi
     - *Your name*: bebas, mis. `Server PRIMA`
     - *Your server's name*: `prima-server`
     - *Username*: `prima` (huruf kecil, tanpa spasi — contoh di panduan ini)
     - *Password*: sandi kuat, catat di pengelola sandi. Ketikan **tidak tampil** di layar —
       itu normal, termasuk saat login nanti.
   - **Ubuntu Pro**: pilih **Skip for now**.
   - **SSH Setup**: **centang Install OpenSSH server** — supaya bisa diatur dari laptop
     lain. Biarkan *Allow password authentication over SSH* tercentang; *Import SSH key*
     tidak perlu sekarang (§3.2).
   - **Featured server snaps**: tidak perlu satu pun; biarkan kosong. Layar ini dilewati
     sendiri kalau installer berjalan tanpa jaringan.
5. Tunggu **Installing system** selesai (di HDD bisa 10–30 menit), pilih **Reboot Now**,
   cabut flashdisk saat diminta lalu tekan Enter.
6. Login di layar laptop dengan username & sandi tadi. Saat boot pertama, teks `cloud-init`
   menggulung dan membuat kunci SSH — tunggu sampai muncul `prima-server login:`.

### 2.3 Login pertama dan pembaruan

```bash
sudo apt update
sudo apt full-upgrade -y
```

Kalau kernel ikut diperbarui, reboot sekali: `sudo reboot`.

Kalau installer tadi berjalan **tanpa jaringan** (Wi-Fi installer macet, §2.4), lewati dua
perintah ini dulu — keduanya butuh internet dan dikerjakan begitu kabel LAN kantor tercolok
(§9.6). Konfigurasi offline (§3.1, §3.3, §3.4, §3.5) tetap bisa dikerjakan sekarang.

### 2.4 Pakai Wi-Fi di installer (tanpa kabel LAN)

Kalau laptop dipasang di rumah tanpa kabel LAN ke router, installer bisa memakai Wi-Fi:

1. Di layar **Network configuration**, pilih baris `wlp3s0` → **Edit Wifi**.
2. Pilih **Scan for networks** → pilih nama Wi-Fi rumah → isi **Password** → **Save**.
   Kalau nama Wi-Fi tersembunyi, ketik langsung di **Network Name** tanpa scan.
3. Tunggu baris `wlp3s0` berubah menjadi `connected` dengan alamat IP.
4. Hanya jaringan terbuka atau **WPA2/PSK** (termasuk WPA2/WPA3 campuran) yang didukung.
   Wi-Fi yang disetel WPA3 saja tidak akan tersambung.

⚠️ Di laptop ideapad ini (kartu `RTL8821AE`), pengujian 2026-12-18: layar Wi-Fi berputar
terus tanpa selesai, baik dengan scan maupun tanpa scan. Itu keterbatasan firmware/driver
di installer, bukan kesalahan Wi-Fi rumah. Kalau sama terjadi:

- Pilih **Continue without network**. Instalasi tetap berjalan; firmware Wi-Fi ikut dipasang
  ke sistem baru (tertulis di layar: *Wifi support packages will be installed in the target
  system*).
- Setelah login, cek `ls /lib/firmware/rtlwifi/ | grep 8821` dan `dmesg | grep -i rtl`.
  Kalau tetap gagal tersambung, pakai kabel LAN (§9.6) — Wi-Fi bukan kebutuhan server.
- Internet darurat di rumah: colok HP Android → aktifkan **USB tethering** → tampak
  antarmuka baru di `ip -4 addr show` (biasanya `usb0` atau `enx…`).

#### 2.4.1 Menyambung Wi-Fi setelah terpasang (netplan)

Ubuntu Server mengatur jaringan lewat netplan. Lihat berkas yang ada — namanya bisa
`00-installer-config.yaml` (bawaan installer) atau `50-cloud-init.yaml`:

```bash
ls -l /etc/netplan/
sudo nano /etc/netplan/00-installer-config.yaml   # sesuaikan dengan hasil ls
```

Jangan membuat berkas netplan kedua untuk antarmuka yang sama. Di server kantor
(`prima-server`), berkas aktifnya `/etc/netplan/00-installer-config.yaml`; `50-cloud-init.yaml`
tidak ada.

Bentuk yang benar (spasi 2, nama SSID dan sandi dikutip):

```yaml
network:
  version: 2
  ethernets:
    enp2s0:
      dhcp4: true
      optional: true
  wifis:
    wlp3s0:
      dhcp4: true
      optional: true
      access-points:
        "NamaWiFi":
          password: "sandi-wifi"
```

Untuk Wi-Fi tersembunyi, tambahkan `hidden: true` di bawah nama SSID. Setelah disunting:

```bash
sudo chmod 600 /etc/netplan/*.yaml
sudo netplan try      # 120 detik; batal sendiri kalau tidak dikonfirmasi
# atau langsung: sudo netplan apply
```

`optional: true` wajib: tanpa itu laptop menunggu koneksi yang tidak ada sampai ±2 menit
setiap kali boot — terutama terasa setelah pindah ke LAN kantor.

#### 2.4.2 Batasan Wi-Fi untuk server

- Wi-Fi bisa putus saat router di-restart atau pindah kanal; kabel tidak.
- Kecepatan build/backup lewat Wi-Fi 2,4 GHz jauh di bawah kabel LAN.
- Karena itu panduan mengutamakan kabel LAN; Wi-Fi hanya untuk masa peralihan.

---

## §3 Konfigurasi dasar Ubuntu

Semua perintah di bawah dijalankan di laptop Ubuntu (langsung atau lewat SSH).

### 3.1 Zona waktu dan jam

Cron dan panel kesehatan memakai jam **WIB**. Jangan lewati langkah ini:

```bash
sudo timedatectl set-timezone Asia/Jakarta
timedatectl
```

Yang benar: `Time zone: Asia/Jakarta`, `System clock synchronized: yes`, `NTP service:
active`. Kalau `synchronized: no`, periksa internet lalu:

```bash
sudo timedatectl set-ntp true
sudo systemctl restart systemd-timesyncd
timedatectl
```

### 3.2 Alamat IP dan SSH

```bash
ip -4 addr show
ip route
hostname -I
ip link show enp2s0 | grep link/ether
```

Contoh di server kantor `prima-server`: `enp2s0`, MAC `54:e1:ad:af:ff:9f`, IP
`192.168.100.82/24`, gateway `192.168.100.1`, DHCP server `192.168.100.5`.

Supaya alamat tidak berubah, minta IT membuat **DHCP reservation** di server DHCP/router:
MAC laptop → satu IP tetap. Server tetap memakai DHCP (`dhcp4: true`); tulisan `dynamic`
pada `ip -4 addr` itu normal. Jangan memasang IP statis manual di netplan kecuali IT sudah
memberi gateway, DNS, dan memastikan IP itu di luar pool DHCP serta tidak dipakai perangkat
lain. Kalau IP yang diminta sudah dipakai perangkat lain, minta IT memilih IP kosong lain.

Dari Windows di komputer lain (satu LAN):

```powershell
ssh prima@192.168.100.82
```

Untuk akses dari jaringan lain tanpa membuka port ke internet, pakai Tailscale (§9.7).
Terima fingerprint hanya kalau Anda yakin itu laptop sendiri. Kalau ingin memakai kunci SSH
(lebih nyaman dan aman), di Windows buat kunci lalu salin dengan `ssh-copy-id` (tersedia di
Git Bash/WSL) atau tempel isi `~/.ssh/id_ed25519.pub` ke `~/.ssh/authorized_keys` di Ubuntu.
Setelah kunci terbukti bisa dipakai, login sandi boleh dimatikan di `/etc/ssh/sshd_config`
(`PasswordAuthentication no`) — **jangan** membuka port 22 ke internet publik; cukup dari LAN
atau Tailscale.

### 3.3 Firewall (UFW)

Mode yang disarankan (akses lewat Cloudflare Tunnel) hanya membuka SSH di LAN:

```bash
sudo ufw allow OpenSSH
sudo ufw enable
sudo ufw status verbose
```

Jawab `y`. Hasil: `Status: active`, hanya `OpenSSH ALLOW`. **Jangan** membuka port 3000
atau 3306. MySQL sudah hanya mendengarkan `127.0.0.1` (§5.2), dan aplikasi hanya lewat
tunnel (§9).

### 3.4 Laptop tetap menyala saat layar ditutup

```bash
sudo cp /etc/systemd/logind.conf /etc/systemd/logind.conf.bak
sudo sed -i 's/^#\?HandleLidSwitch=.*/HandleLidSwitch=ignore/; s/^#\?HandleLidSwitchExternalPower=.*/HandleLidSwitchExternalPower=ignore/; s/^#\?HandleLidSwitchDocked=.*/HandleLidSwitchDocked=ignore/' /etc/systemd/logind.conf
sudo systemctl restart systemd-logind
```

Lalu matikan semua mode tidur supaya laptop tidak pernah suspend:

```bash
sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target
systemctl status sleep.target | head -n 3
```

Layar boleh mati (hemat dan tidak panas) tanpa mematikan server — Ubuntu mematikan layar
konsol sendiri setelah beberapa menit. Jangan menutup rapat laptop di atas kasur/bantal;
letakkan di meja dengan ventilasi terbuka.
Kalau BIOS/UEFI punya opsi **Power On after Power Loss** (atau *Wake on AC*), nyalakan
supaya server hidup sendiri saat listrik kembali.

### 3.5 Swap 8 GB

Build Next.js di RAM 4 GB bisa kehabisan memori. Swap 8 GB adalah bantalan wajib;
swap 4 GB tidak cukup saat `tsc` mendekati batas heap-nya.

```bash
swapon --show
```

Kalau belum ada swap (atau ukurannya kecil), buat berkas swap 8 GB:

```bash
sudo fallocate -l 8G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -h
swapon --show
```

Yang benar: `Swap: 8.0Gi` (atau lebih) di `free -h`, dan `/swapfile` muncul di
`swapon --show`. Uji setelah reboot nanti (`swapon --show` masih ada).

Opsional, agar swap tidak dipakai terlalu agresif:

```bash
echo 'vm.swappiness=30' | sudo tee /etc/sysctl.d/99-prima.conf
sudo sysctl --system
```

### 3.6 Paket dasar

```bash
sudo apt install -y curl ca-certificates git ufw tmux htop unzip
```

`tmux` berguna agar build tidak terputus kalau koneksi SSH terputus.

---

## §4 Perangkat lunak yang dipasang

| Perangkat | Versi untuk PRIMA | Dipasang di |
|---|---|---|
| Node.js | **22.x LTS**, minimal **v22.23.4** | §4.2 |
| npm | **10.8.2** persis | §4.2 |
| PM2 | terbaru | §4.3 |
| MySQL Server | ≥ 8.0.13, ideal **8.4** (bawaan Ubuntu 26.04) | §4.4 |
| LibreOffice + python3-uno + huruf | terbaru | §4.5 |
| cloudflared | terbaru | §4.6 |
| Redis | **tidak dipasang** (sengaja) | §6.3 |

### 4.1 Paket sistem

```bash
sudo apt update
sudo apt install -y curl ca-certificates git build-essential
```

### 4.2 Node.js 22 dan npm 10.8.2

Jangan pasang Node versi lain (24/25) walaupun itu yang terbaru di nodejs.org — CI dan
aplikasi dibangun dengan Node 22. Pasang dari repositori resmi NodeSource:

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x -o /tmp/nodesource_setup.sh
sudo -E bash /tmp/nodesource_setup.sh
sudo apt install -y nodejs
node -v
npm -v
which node
```

- `node -v` harus `v22.…` dan **tidak lebih rendah dari `v22.23.4`**.
- `which node` biasanya `/usr/bin/node`.
- Kalau `npm -v` bukan `10.8.2`:

```bash
sudo npm install -g npm@10.8.2
npm -v
```

Jangan memakai `nvm` atau Node portable di folder akun: cron dan PM2 membutuhkan Node di
lokasi tetap (`/usr/bin/node`).

### 4.3 PM2

```bash
sudo npm install -g pm2
pm2 -v
```

Nanti PM2 dijalankan sebagai user `prima` (bukan root), dan `pm2 startup systemd` memasang
layanan systemd agar PRIMA hidup sendiri saat boot (§8).

### 4.4 MySQL Server

```bash
sudo apt install -y mysql-server
sudo systemctl enable --now mysql
mysql --version
systemctl is-active mysql
```

- Di **Ubuntu 26.04** hasilnya MySQL **8.4.x**.
- Di **Ubuntu 24.04** hasilnya MySQL **8.0.x** — tetap memenuhi syarat minimal 8.0.13.
  Tidak perlu memasang MySQL dari Oracle.

MySQL otomatis hidup saat boot (`enabled`). Jangan mengubah `bind-address` dari
`127.0.0.1`.

### 4.5 LibreOffice, python3-uno, dan huruf

Dipakai untuk tombol **Unduh PDF** di Riwayat PK dan **Pratinjau Cetak / Unduh PDF** LKJIP.

```bash
sudo apt install -y libreoffice-writer libreoffice-calc libreoffice-core python3-uno
which soffice
python3 -c "import uno; print('uno OK')"
```

Yang benar: `/usr/bin/soffice` ada, dan `uno OK` tercetak. Aplikasi mencari sendiri
`/usr/bin/soffice` (PDF PK) dan `/usr/lib/libreoffice/program/soffice` (PDF LKJIP) —
**tidak perlu** mengisi `LIBREOFFICE_PATH`/`LIBREOFFICE_PROGRAM` kalau terpasang dari apt.

**Huruf dokumen.** PDF memakai huruf yang terpasang di server. Templat PRIMA memakai Arial,
Times New Roman, Calibri, Cambria, dan Segoe UI Symbol. Pasang pengganti yang ukurannya
setara supaya baris tidak bergeser:

```bash
sudo apt install -y fonts-liberation fonts-crosextra-carlito fonts-crosextra-caladea fonts-dejavu-core
sudo fc-cache -f
```

Kalau tata letak harus persis seperti di Word, pasang juga huruf Microsoft (butuh
persetujuan lisensi EULA saat instalasi, dan repositori *multiverse* harus aktif):

```bash
sudo add-apt-repository multiverse
sudo apt update
sudo apt install -y ttf-mscorefonts-installer
```

Atau salin berkas `.ttf` dari `C:\Windows\Fonts` laptop sebelum Windows dihapus ke
`/usr/local/share/fonts/` lalu `sudo fc-cache -f`. Segoe UI Symbol biasanya tetap diganti
LibreOffice; LKJIP menyebut huruf yang hilang saat PDF dibuat. Ini tidak menggagalkan PDF.

### 4.6 cloudflared (Cloudflare Tunnel)

```bash
sudo mkdir -p --mode=0755 /usr/share/keyrings
curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg | sudo tee /usr/share/keyrings/cloudflare-main.gpg >/dev/null
echo 'deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main' | sudo tee /etc/apt/sources.list.d/cloudflared.list
sudo apt update && sudo apt install -y cloudflared
cloudflared --version
```

cloudflared dipasang sebagai layanan systemd saat tunnel dibuat di §9.

**Cara cadangan — pasang dari berkas `.deb` GitHub.** Baris repo apt di atas panjang, dan
di konsol TTY tidak ada tempel; satu huruf yang terlewat (mis. `cloudflared` ditulis
`cloudflare`) membuat `apt update` gagal 404 *The repository … does not have a Release
file*. Kalau itu terjadi, atau kalau apt tetap bermasalah, pasang langsung dari rilis
resmi GitHub — perintahnya jauh lebih pendek:

```bash
sudo rm -f /etc/apt/sources.list.d/cloudflared.list
curl -L -o /tmp/cloudflared.deb https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb
sudo dpkg -i /tmp/cloudflared.deb
cloudflared --version
```

`rm` di awal menghapus daftar repo yang salah ketik supaya `apt update` berikutnya tidak
mengeluh lagi. Bedanya dengan repo apt: versi `.deb` tidak ikut naik saat `apt upgrade`;
naikkan manual dengan mengulang dua perintah `curl` + `dpkg -i` di atas. Kalau ingin
kembali ke repo apt, betulkan dulu isi `/etc/apt/sources.list.d/cloudflared.list` dengan
`sudo nano` sampai persis:

```
deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main
```

lalu `sudo apt update && sudo apt install -y cloudflared`.

---

## §5 Database MySQL

### 5.1 Periksa setelan MySQL

```bash
sudo mysql
```

Di prompt `mysql>`, jalankan:

```sql
SELECT VERSION();
SELECT @@sql_mode;
SELECT @@global.time_zone;
SELECT NOW();
SHOW VARIABLES LIKE 'event_scheduler';
```

Yang benar:
- `version` ≥ 8.0.13 (8.4 lebih baik).
- `sql_mode` memuat `ONLY_FULL_GROUP_BY`, `STRICT_TRANS_TABLES`, `NO_ZERO_DATE`.
- `SELECT NOW()` menunjukkan jam WIB (sama dengan `date` di Ubuntu). Kalau belum, periksa
  §3.1.
- Biasanya semuanya sudah bawaan MySQL 8. Kalau `sql_mode` tidak memuat ketiganya, tambahkan
  di `/etc/mysql/mysql.conf.d/mysqld.cnf` bagian `[mysqld]`:
  ```ini
  sql_mode=ONLY_FULL_GROUP_BY,STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION
  ```
  lalu `sudo systemctl restart mysql` dan periksa lagi. Jangan menyesuaikan kode.

### 5.2 Buat database dan user aplikasi

Masih di `sudo mysql`:

```sql
CREATE DATABASE prima_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'prima'@'localhost' IDENTIFIED BY 'ISI_SANDI_KUAT';
CREATE USER 'prima'@'127.0.0.1' IDENTIFIED BY 'ISI_SANDI_KUAT';
GRANT ALL PRIVILEGES ON prima_db.* TO 'prima'@'localhost';
GRANT ALL PRIVILEGES ON prima_db.* TO 'prima'@'127.0.0.1';
FLUSH PRIVILEGES;
EXIT;
```

- **Jangan memakai `root` untuk aplikasi.** Kalau sandi user bocor, yang bocor hanya
  database PRIMA.
- Sandi contoh di atas: buat dengan `openssl rand -hex 24` (huruf & angka, tanpa tanda
  kutip/spasi/`#`/`$` supaya tidak salah baca di `.env.local`).
- Dua baris `CREATE USER` (`localhost` dan `127.0.0.1`) berjaga-jaga agar koneksi TCP dari
  aplikasi maupun `mysqldump` sama-sama cocok.

Periksa MySQL hanya mendengarkan di laptop sendiri:

```bash
sudo ss -lntp | grep 3306
```

Harus `127.0.0.1:3306` (bukan `0.0.0.0:3306`). `root` MySQL di Ubuntu memakai sandi
socket (`sudo mysql`); tidak perlu diubah.

---

## §6 Mengambil kode dan `.env.local`

### 6.1 Folder aplikasi dan kode

```bash
sudo mkdir -p /opt/prima/logs /opt/prima/backup-lampiran
sudo chown -R "$USER":"$USER" /opt/prima
cd /opt/prima
git clone https://github.com/aminomonev-ux/prima-web-4.git
cd prima-web-4
npm ci
```

- `npm ci` (bukan `npm install`) memasang **persis** versi di `package-lock.json`. Kalau
  gagal `EUSAGE`, npm bukan 10.8.2 (§4.2).
- Jangan menaruh berkas buatan sendiri (konfigurasi PM2, skrip cron, catatan) **di dalam**
  folder repo. Semua di `/opt/prima/` (satu tingkat di atas).
- `npm ci` pertama bisa lama di laptop ini; jalankan di `tmux` bila lewat SSH:
  `tmux new -s pasang`, lalu `Ctrl+B` `D` untuk keluar tanpa memutus.

### 6.2 Membuat nilai rahasia

Jalankan sekali untuk **tiap** kunci (jangan memakai satu nilai untuk beberapa kunci):

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"   # JWT_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"       # CRON_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"       # PROMOTION_RECOVERY_SECRET
openssl rand -hex 24                                                            # PROMOTION_SECRET (atau frasa sendiri 12–16 karakter)
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"       # BACKUP_ENC_PASSWORD (min 16)
```

- **`BACKUP_ENC_PASSWORD` wajib disimpan di luar server** (pengelola sandi/amplop).
  Tanpa itu, berkas backup di Drive tidak bisa dibuka siapa pun.
- `PROMOTION_SECRET` mudah diingat petugas, 12–16 karakter, mis. `Prima-XXXX-2026`.
- `PROMOTION_OWNER_EMAILS`: maksimal 3 email, dipisah koma.

### 6.3 Menulis `.env.local`

```bash
cd /opt/prima/prima-web-4
nano .env.local
```

Isi lengkap untuk **mode HTTPS lewat Cloudflare Tunnel** (ganti semua `<...>`):

```env
# ─── MySQL (WAJIB) ─────────────────────────────
MYSQL_HOST="localhost"
MYSQL_PORT="3306"
MYSQL_USER="prima"
MYSQL_PASSWORD="<sandi dari §5.2>"
MYSQL_DATABASE="prima_db"
MYSQL_SSL="false"

# ─── JWT / Session / Cron / Promosi ────────────
JWT_SECRET="<acak ≥ 32 karakter>"
CRON_SECRET="<acak ≥ 32 karakter>"
PROMOTION_SECRET="Prima-XXXX-2026"
PROMOTION_RECOVERY_SECRET="<acak 32 karakter hex>"
PROMOTION_OWNER_EMAILS="<email1@sekolah.sch.id>"

# ─── Aplikasi ──────────────────────────────────
# HARUS sama persis dengan alamat yang diketik pemakai. Nilai NEXT_PUBLIC_* ikut
# masuk saat BUILD — kalau domain berubah, build ulang (§7).
NEXT_PUBLIC_APP_URL="https://prima.<domain>.my.id"
NODE_ENV="production"
# HTTPS: biarkan "true" (atau hapus baris ini). JANGAN "false" kalau tidak yakin.
COOKIE_SECURE="true"
# Dipakai hanya karena port 3000 tidak bisa diakses langsung (bind 127.0.0.1, §8).
# Saat "true", IP dibaca dari Cf-Connecting-Ip (Cloudflare Tunnel) -> X-Real-IP -> XFF.
# SEMUA perangkat kantor lewat tunnel bisa tampil dengan satu IP publik yang sama;
# blokir IP otomatis mengecualikan IP yang punya sesi aktif Super Admin dan daftar
# app_config `blokir_ip_atur.dikecualikan` (isi IP/CIDR kantor di situ). Kalau
# aplikasi juga dibuka langsung dari LAN, isi "false" (klien LAN bisa memalsukan header IP).
TRUST_PROXY_HEADERS="true"

# ─── Google Drive (isi di §11) ─────────────────
GOOGLE_OAUTH_CLIENT_ID="<...apps.googleusercontent.com>"
GOOGLE_OAUTH_CLIENT_SECRET="<...>"
GOOGLE_OAUTH_REFRESH_TOKEN="<...>"
GOOGLE_DRIVE_FOLDER_ID_ROOT="<ID folder induk>"

# ─── Backup harian MySQL → Drive (isi di §12) ──
BACKUP_ENC_PASSWORD="<acak min 16 karakter>"
BACKUP_RETENTION="30"
MYSQLDUMP_PATH="/usr/bin/mysqldump"
BACKUP_LAMPIRAN_DIR="/opt/prima/backup-lampiran"

# ─── PDF dari Word (LibreOffice) ───────────────
# Kosongkan: lokasi pasang apt sudah dicari otomatis (/usr/bin/soffice dan
# /usr/lib/libreoffice/program + python3-uno).
# LIBREOFFICE_PATH="/usr/bin/soffice"
# LIBREOFFICE_PROGRAM="/usr/lib/libreoffice/program"
# LIBREOFFICE_PYTHON="python3"

# ─── Redis: SENGAJA TIDAK DIISI ────────────────
# PM2 mode fork (1 proses) → penghitung di memori sudah akurat.
# REDIS_URL="redis://127.0.0.1:6379"
```

Simpan (`Ctrl+O`, Enter, `Ctrl+X`), lalu kunci izinnya:

```bash
chmod 600 /opt/prima/prima-web-4/.env.local
```

Hal yang sering keliru:

- **Bukan dijalankan di MySQL.** Isian `.env.local` hanya ditulis di berkas itu.
- `MYSQL_HOST="localhost"` boleh; aplikasi memakai TCP ke MySQL lokal.
- `NEXT_PUBLIC_APP_URL` harus sama dengan alamat yang dibuka pemakai, termasuk
  `https://` dan domain. Salah di sini = tautan di email salah alamat (tanpa galat).
- **Email dan Turnstile dimatikan** di edisi intranet ini — tidak perlu mengisi Gmail,
  SendGrid, atau Turnstile.

### 6.4 Kalau memilih mode LAN saja (HTTP) — belum pakai domain

Hanya untuk sementara sebelum domain/tunnel siap, atau kalau memang tidak mau internet:

| Variabel / setelan | Nilai mode LAN |
|---|---|
| `NEXT_PUBLIC_APP_URL` | `http://192.168.1.50:3000` (IP laptop) |
| `COOKIE_SECURE` | `"false"` |
| `TRUST_PROXY_HEADERS` | `"false"` |
| `args` di `prima.config.js` (§8) | `start -H 0.0.0.0 -p 3000` |
| UFW | `sudo ufw allow from 192.168.1.0/24 to any port 3000 proto tcp` |

Ingat: HTTP tanpa enkripsi, dan `NEXT_PUBLIC_APP_URL` ikut build. Pindah ke HTTPS berarti
ubah `.env.local` + `prima.config.js` + build ulang + restart.

---

## §7 Impor skema, build, dan sandi superadmin

### 7.1 Impor skema (sekali saja)

```bash
cd /opt/prima/prima-web-4
mysql -u prima -p prima_db < docs/schema-mysql.sql
```

Masukkan sandi user `prima` dari §5.2. Skema membuat 97 tabel termasuk akun `superadmin`
**tanpa sandi yang diketahui siapa pun** (sandi disetel di §7.3).

> **Pemasangan baru TIDAK menjalankan satu pun berkas di `docs/migrations/`.**
> `docs/schema-mysql.sql` sudah memuat seluruh migrasi sampai terbaru. Migrasi hanya untuk
> database yang sudah berisi data (§15).

Periksa (butuh `.env.local` dari §6):

```bash
node scripts/check-schema.mjs
node scripts/cek-tahap-0.mjs
```

- `check-schema` harus berbunyi **SINKRON**.
- `cek-tahap-0` baris **PUTUSAN** harus `OK`, tanpa sakelar bertanda `!!`.

### 7.2 Build

⚠️ **Kerjakan saat tidak ada pemakai.** Di laptop 4 GB, build memakan RAM + swap dan CPU
penuh lebih dari sejam yang pertama. Pastikan swap aktif (`swapon --show` → 8 GB) dan
aplikasi belum jalan.

```bash
cd /opt/prima/prima-web-4
pm2 stop prima 2>/dev/null || true
sudo systemctl stop mysql
NODE_OPTIONS="--max-old-space-size=3584" npm run build 2>&1 | tee /tmp/build.log; echo "EXIT=${PIPESTATUS[0]}"
sudo systemctl start mysql
```

- `--max-old-space-size=2560` **tidak cukup**: build berhenti di `Running TypeScript` dengan
  `JavaScript heap out of memory` (terbukti 2026-12-19 pada laptop 4 GB + swap 8 GB).
  Nilai 3584 dengan MySQL dimatikan sementara berhasil (`EXIT=0`).
- `tee /tmp/build.log` menyimpan log supaya galat bisa dicari dengan
  `grep -n -i -E "error|failed|Killed|heap" /tmp/build.log`.
- `sudo systemctl start mysql` **wajib** dijalankan lagi setelah build selesai, termasuk
  kalau build gagal (hentikan dengan `Ctrl+C` dulu).

- Bentuk **bash** yang benar adalah `NODE_OPTIONS="..." npm run build` — **bukan**
  `$env:NODE_OPTIONS = ...` (itu PowerShell).
- `npm run build` menjalankan `prebuild` (membersihkan `.next/types`) dan `postbuild`
  (mencatat commit ke `.next/prima-versi.json`). **Jangan** menghapus skrip itu di
  `package.json`, dan jangan memanggil `next build` langsung.
- Build berhenti menyebut `JWT_SECRET` = `.env.local` belum benar. Itu disengaja.
- Jalankan di `tmux` kalau lewat SSH supaya tidak putus saat koneksi goyah:
  `tmux new -s build`, jalankan build, `Ctrl+B` `D` untuk keluar, kembali dengan
  `tmux attach -t build`.

**Kalau build gagal karena memori:**

| Gejala | Artinya | Yang dilakukan |
|---|---|---|
| `JavaScript heap out of memory` | batas heap Node kurang | naikkan `NODE_OPTIONS="--max-old-space-size=3584"` (2560 terbukti tidak cukup); kalau masih gagal coba `4096` dengan MySQL mati |
| `Killed` / exit 137 | RAM + swap penuh, kernel menghentikan proses | pastikan swap 8 GB aktif (`swapon --show`), hentikan MySQL (`sudo systemctl stop mysql`), build ulang, lalu `sudo systemctl start mysql` |
| tetap gagal | 4 GB + swap kurang untuk build | **pilihan terbaik:** tambah RAM 4/8 GB di slot kosong (jadi 8/12 GB), atau build di komputer lain yang ber-Node 22 lalu salin folder `.next` + `node_modules` (cara paling repot; RAM lebih sederhana) |

Jangan menaikkan `--max-old-space-size` melewati kapasitas RAM + swap (bisa memicu
`Killed`).

### 7.3 Sandi superadmin

```bash
node scripts/setel-sandi-superadmin.mjs
```

Skrip mencetak sandi acak **sekali**. Catat di pengelola sandi — jangan dipotret atau
dikirim lewat WhatsApp. Sesudah login pertama, ganti lewat **Profil**. Skrip yang sama
dipakai kalau sandi superadmin lupa/bocor.

---

## §8 PM2 dan hidup otomatis

### 8.1 Konfigurasi PM2

```bash
cat > /opt/prima/prima.config.js <<'EOF'
module.exports = {
  apps: [{
    name: 'prima',
    script: 'node_modules/next/dist/bin/next',
    args: 'start -H 127.0.0.1 -p 3000',
    cwd: '/opt/prima/prima-web-4',
    exec_mode: 'fork',
    instances: 1,
    autorestart: true,
    exp_backoff_restart_delay: 2000,
    max_memory_restart: '1G',
    env: { NODE_ENV: 'production' },
    out_file: '/opt/prima/logs/prima-out.log',
    error_file: '/opt/prima/logs/prima-err.log',
    merge_logs: true,
    time: true,
  }],
};
EOF
```

- **Mode `fork`, satu proses.** Jangan `-i max`/cluster: beberapa rem laju menghitung per
  proses sehingga cluster melonggarkannya diam-diam.
- **`-H 127.0.0.1`** = hanya bisa diakses dari laptop sendiri (oleh `cloudflared` dan
  `curl` lokal). Ini yang benar untuk mode tunnel. Ganti ke `-H 0.0.0.0` **hanya** untuk
  mode LAN murni (§6.4).
- `max_memory_restart: '1G'` — di atas perkiraan pemakaian normal (±150–400 MB) tetapi
  cukup rendah untuk laptop 4 GB.

### 8.2 Jalankan, simpan, dan pasang layanan boot

```bash
mkdir -p /opt/prima/logs
pm2 start /opt/prima/prima.config.js
pm2 save
pm2 startup systemd
```

Perintah `pm2 startup systemd` mencetak satu baris panjang berawalan `sudo env PATH=...`
— **salin dan jalankan baris itu** (sesuai petunjuk PM2). Lalu periksa:

```bash
pm2 status
systemctl status "pm2-$USER" --no-pager
```

- `pm2 status` → `prima` **online**.
- `pm2 save` **wajib** — tanpa itu daftar proses tidak tersimpan dan tidak ada yang
  dihidupkan ketika boot.
- Layanan `pm2-prima` membuat PRIMA hidup sendiri saat laptop menyala, **tanpa perlu login**
  dan tanpa skrip pemeriksa 15 menit ala Windows.

Uji cepat dari laptop:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/login
```

Harus `200`. Lihat log:

```bash
pm2 logs prima --lines 100 --nostream
```

Satu baris `[RateLimit] mode memori per-proses ... konfigurasi normal` adalah wajar.
`DEGRADED` berarti Redis yang dikonfigurasi gagal dijangkau — padahal Redis sengaja tidak
dipakai (§6.3).

### 8.3 Menghentikan aplikasi dengan sengaja (saat build/pemeliharaan)

```bash
pm2 stop prima      # hentikan
pm2 start prima     # nyalakan lagi
pm2 restart prima   # restart saja
```

Di Ubuntu **tidak ada** penjaga yang menyalakan lagi tiap 15 menit seperti Windows, jadi
`pm2 stop prima` cukup — tidak perlu `prima-jeda.ps1`.

### 8.4 Memutar log agar disk tidak penuh (opsional, disarankan)

Log PM2 ada di `/opt/prima/logs/`. Batasi ukurannya:

```bash
pm2 install pm2-logrotate
pm2 set pm2-logrotate:max_size 10M
pm2 set pm2-logrotate:retain 7
pm2 set pm2-logrotate:compress true
```

---

## §9 Domain `.my.id` dan Cloudflare Tunnel

Ringkasnya: domain dibeli di registrar, DNS-nya diarahkan ke **Cloudflare (gratis)**,
lalu `cloudflared` di laptop membuat terowongan keluar — **tidak ada port yang dibuka di
router**, jadi tetap aman di balik CGNAT/IndiHome dsb.

### 9.1 Beli domain `.my.id`

1. Beli domain `.my.id` di registrar yang melayani `.my.id` (mis. DataByte, DomaiNesia,
   Rumahweb, IDCloudHost, Exabytes, Helipod). Bandingkan harga tahun pertama vs perpanjangan
   dan syarat verifikasi identitas (beberapa registrar meminta KTP/NIK).
2. Aktifkan **auto-renew** dan catat tanggal kedaluwarsa.
3. Jangan kirim sandi registrar, OTP, atau token Cloudflare ke siapa pun.

### 9.2 Arahkan DNS ke Cloudflare

1. Buat akun Cloudflare (gratis) → **Add a domain** → masukkan `domain.my.id` → pilih
   paket **Free**.
2. Cloudflare menampilkan dua nameserver (mis. `xxx.ns.cloudflare.com`). Ganti nameserver
   domain di panel registrar menjadi dua nama itu (hapus nameserver lama).
3. Tunggu status domain di Cloudflare menjadi **Active** (bisa beberapa menit sampai
   beberapa jam).

### 9.3 Buat tunnel dan pasang di laptop

Di dashboard Cloudflare: **Networking → Tunnels** (atau Zero Trust → Networks → Tunnels)
→ **Create a tunnel** → pilih **Cloudflared** → nama mis. `prima-lenovo` → **Save** →
pilih sistem **Debian/Ubuntu (64-bit)**. Dashboard menampilkan perintah berisi token khusus
akun Anda, bentuknya:

```bash
sudo cloudflared service install <TUNNEL_TOKEN>
```

Jalankan perintah **dari dashboard Anda sendiri** di laptop Ubuntu (token bersifat
rahasia — jangan ditempel ke dokumen, GitHub, tangkapan layar, atau chat; kalau bocor,
rotasi di dashboard). Lalu periksa:

```bash
systemctl status cloudflared --no-pager
journalctl -u cloudflared -n 30 --no-pager
```

Status harus **active (running)**. Layanan ini otomatis hidup saat boot dan tersambung
ulang sendiri.

**Kalau muncul Error 1033/530 di browser** (log Cloudflare: `530 DNS Error`,
`originResponseStatus: 0`) padahal aplikasi hidup di `pm2 status` dan internet server
normal (`curl https://www.cloudflare.com` → 200): periksa precheck `cloudflared`.
Jaringan keluar yang memblokir UDP 7844 (QUIC) menampilkan
`UDP Connectivity ... FAIL` dan `ERROR: Allow outbound QUIC traffic on port 7844 or use
HTTP2`. Solusinya paksa HTTP/2 lewat drop-in systemd (pelajaran 2026-12-22 di
`prima-server`; token ada di `/etc/cloudflared/token`, tanpa `config.yml`):

```bash
sudo mkdir -p /etc/systemd/system/cloudflared.service.d
sudo tee /etc/systemd/system/cloudflared.service.d/override.conf > /dev/null <<'EOF'
[Service]
ExecStart=
ExecStart=/usr/bin/cloudflared --no-autoupdate tunnel --protocol http2 run --token-file /etc/cloudflared/token
EOF
sudo systemctl daemon-reload
sudo systemctl restart cloudflared
journalctl -u cloudflared -n 30 --no-pager | grep -E 'protocol|Registered tunnel'
```

Harus muncul `protocol=http2` dan `Registered tunnel connection`. Precheck tetap boleh
melaporkan `hard_fail=true` untuk QUIC — selama koneksi HTTP/2 terdaftar, situs jalan.

### 9.4 Publikasikan hostname

Di dashboard tunnel → tab **Routes** (atau Public Hostnames) → **Add route / Add a public
hostname**:

| Kolom | Isi |
|---|---|
| Subdomain | `prima` |
| Domain | `<domain>.my.id` (pilih dari daftar) |
| Service URL | `http://127.0.0.1:3000` |
| Path | kosong |

Simpan. Cloudflare otomatis membuat DNS CNAME untuk `prima.<domain>.my.id` yang mengarah
ke tunnel. **HTTP Host Header biarkan kosong** — bawaannya alamat publik
(`prima.<domain>.my.id`) yang diteruskan ke aplikasi. Kalau nanti muncul gejala redirect
aneh ke `localhost:3000` atau galat 403 karena host, buka **Additional application
settings → HTTP settings → HTTP Host Header** dan isi `prima.<domain>.my.id`, lalu simpan.

### 9.5 Uji dari luar rumah

1. Dari HP dengan **data seluler** (matikan Wi-Fi), buka `https://prima.<domain>.my.id`.
   Harus muncul halaman login PRIMA dengan gembok HTTPS valid.
2. Atau dari komputer lain: `curl -sI https://prima.<domain>.my.id/login | head -n 1`
   → `HTTP/2 200`.
3. Login `superadmin` memakai sandi §7.3 → ganti sandi lewat **Profil** → pastikan sesi
   tetap masuk setelah pindah halaman.
4. Di **Admin Panel → Aplikasi → Sakelar**, pastikan modul yang dipakai berstatus hidup.
   Buat akun untuk pengelola lain; beri peran & akses seperlunya.

Catatan penting:

- Kalau laptop mati atau internet putus, domain menampilkan **Error 1033/530** (Cloudflare
  tidak menemukan tunnel). Itu normal untuk server rumahan; aplikasi hidup lagi sendiri
  saat laptop menyala + internet tersambung.
- **Jangan** mengaktifkan port forwarding 80/443/3000/3306 di router dan **jangan** DMZ.
- Semua pemakai — termasuk yang di LAN — membuka alamat HTTPS ini. Tanpa internet, PRIMA
  tidak bisa dibuka (konsekuensi mode tunnel). Kalau butuh akses saat internet mati, pakai
  mode LAN (§6.4) atau Nginx lokal.
- **Cloudflare Access (opsional, gratis ≤ 50 pengguna):** Zero Trust → **Access →
  Applications → Add a self-hosted application** untuk `prima.<domain>.my.id`, lalu buat
  policy *Allow* berdasarkan email/OTP tertentu. Hasilnya: sebelum halaman login PRIMA
  muncul, pengguna harus lolos OTP Cloudflare dulu (lapisan kedua). PRIMA tetap punya
  login sendiri di belakangnya.
- Batas unggah Cloudflare (100 MB) jauh di atas batas aplikasi (10 MB), jadi tidak
  mengganggu impor Excel/lampiran.

### 9.6 Pindah ke kabel LAN kantor

Server dipasang di rumah (Wi-Fi atau tanpa jaringan), lalu di kantor memakai kabel LAN.
Pelajaran nyata 2026-12-21 di `prima-server`:

- port switch yang stabil: port 32 `SWITCHDIKLAT (UBUNT-UST48-8218D)`, link 1 Gbps full;
- NIC internal `enp2s0`, MAC `54:e1:ad:af:ff:9f`;
- subnet kantor `192.168.100.0/24` — gateway `192.168.100.1`, DHCP server `192.168.100.5`;
- IP server `192.168.100.82/24`, direservasi IT untuk MAC di atas;
- berkas netplan aktif `/etc/netplan/00-installer-config.yaml` (bukan `50-cloud-init.yaml`).

Urutannya:

1. Colok kabel LAN ke port switch yang diketahui stabil. Cek link:
   `ip -br link show enp2s0` atau `networkctl status enp2s0 --no-pager`. Port yang
   naik-turun (flapping) — ganti kabel/port.
2. Lihat berkas netplan yang benar-benar ada; jangan mengarang nama berkas:

   ```bash
   ls -l /etc/netplan/
   sudo cat /etc/netplan/00-installer-config.yaml
   ```

   Isi yang benar di server ini:

   ```yaml
   network:
     version: 2
     ethernets:
       enp2s0:
         match:
           macaddress: "54:e1:ad:af:ff:9f"
         set-name: enp2s0
         dhcp4: true
         optional: true
   ```

   Kalau laptop sebelumnya memakai Wi-Fi rumah, **hapus atau komentari** blok `wifis:`
   supaya boot tidak menunggu SSID yang tidak ada. Satu berkas netplan saja; jangan membuat
   berkas kedua untuk `enp2s0`.
3. Terapkan:

   ```bash
   sudo netplan try   # 120 detik; Enter = terima. Kalau SSH putus, perubahan dibatalkan.
   # atau tanpa uji: sudo netplan apply
   ```
4. Cek IP, gateway, dan rute:

   ```bash
   ip -4 addr show enp2s0
   ip route
   ```

   Hasil normal: `192.168.100.82/24` (tulisan `dynamic` wajar karena tetap DHCP) dan
   `default via 192.168.100.1`.
5. Minta IT **reservasi DHCP**: MAC `54:e1:ad:af:ff:9f` → `192.168.100.82`. Server tetap
   DHCP; tidak perlu IP statis manual. Kalau `.82` sudah dipakai perangkat lain, minta IT
   memilih IP kosong lain. Jangan mengubah netplan ke statis tanpa data gateway/DNS dan
   kepastian IP di luar pool.
6. Uji internet dengan DNS/HTTP, bukan hanya `ping` (ICMP bisa diblokir):

   ```bash
   curl -4 -sS -m 10 -o /dev/null -w 'github %{http_code}\n' https://api.github.com
   curl -4 -sS -m 10 -o /dev/null -w 'tailscale %{http_code}\n' https://controlplane.tailscale.com
   sudo apt update
   ```

   `ubuntu 403` dari URL HTTPS `archive.ubuntu.com/ubuntu/` wajar (direktori); apt memakai
   HTTP dan tetap jalan.
7. Pastikan layanan dan tunnel:

   ```bash
   systemctl is-active mysql cloudflared
   pm2 status
   journalctl -u cloudflared -n 30 --no-pager | grep -E 'Registered tunnel|precheck|protocol'
   curl -sS -m 5 -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/login
   ```

   `cloudflared` boleh melaporkan `degraded transport` / HTTP2 asal log tetap memuat
   `Registered tunnel connection`; website tetap jalan. Untuk QUIC, minta IT membuka UDP
   7844 keluar, atau paksa HTTP/2 (§9.3).
8. Upgrade yang tertunda:

   ```bash
   sudo apt full-upgrade -y
   [ -f /var/run/reboot-required ] && sudo reboot || echo "tidak perlu reboot"
   ```

   Lanjutkan panduan dari §3.6 / §4.
9. **Jangan** membatasi SSH ke subnet rumah. Setelah IP kantor menetap:

   ```bash
   sudo ufw allow from 192.168.100.0/24 to any port 22 proto tcp
   sudo ufw status numbered   # lalu hapus aturan OpenSSH lebar: sudo ufw delete <nomor>
   ```

   Selama laptop masih berpindah jaringan, cukup `sudo ufw allow OpenSSH` (§3.3). Kalau
   memakai Tailscale (§9.7), tambahkan juga:
   `sudo ufw allow in on tailscale0 to any port 22 proto tcp`.

### 9.7 Akses remote lewat Tailscale (opsional)

Tailscale dipakai untuk SSH dari luar LAN tanpa membuka port ke internet publik. Di server
ini sudah terpasang (2026-12-21), terdaftar di akun `aminomonev@gmail.com`, dan **key expiry
dimatikan**.

Pasang di server bila dari awal:

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
```

Buka link login yang muncul di browser, login dengan akun yang sama. Lalu di admin console
Tailscale → **Machines** → pilih mesin server → **Disable key expiry**.

Di laptop yang dipakai SSH: pasang Tailscale (Windows: https://tailscale.com/download/windows),
lalu login dengan akun yang sama. Setelah tersambung, dari PowerShell/CMD:

```powershell
ssh prima@100.113.184.66   # ganti dengan hasil `tailscale ip -4` di server
```

Cek di server: `tailscale ip -4` dan `tailscale status`. Cukup login sekali di laptop;
sesudah itu Tailscale jalan otomatis dan bisa dipakai dari internet mana pun, termasuk
hotspot HP. Ini bukan membuka SSH ke internet publik. Kalau SSH gagal: pastikan kedua
perangkat online di Tailscale, `ss -ltnp | grep ':22'` menunjukkan `0.0.0.0:22`/`[::]:22`,
dan UFW mengizinkan `tailscale0` atau `OpenSSH`.

---

## §10 Cron — pengganti Task Scheduler

Ada **sembilan** tugas berkala. Tanpa mereka aplikasi tetap tampak normal — yang terjadi:
promosi peran menggantung, data kedaluwarsa tidak dibersihkan, akses berjangka tidak
dicabut, cadangan BLUD berhenti, laporan Drive tidak naik. **Tanpa satu pesan galat pun.**
Daftar resminya ada di `lib/admin/jadwal-cron.ts`:

| Endpoint | Guna | Jadwal |
|---|---|---|
| `/api/cron/promotion-complete` | menuntaskan promosi peran yang sudah waktunya | tiap 15 menit |
| `/api/cron/promotion-expire` | membatalkan permintaan promosi kedaluwarsa | tiap jam |
| `/api/cron/akses-kedaluwarsa` | mencabut akses berjangka yang habis + pengingat ≤ 3 hari | harian 08:30 |
| `/api/cron/purge-retention` | menghapus data lewat masa simpan (UU PDP) | harian 08:40 |
| `/api/cron/blud-cadangan-json` | mencadangkan foto simpanan BLUD ke Drive | harian 12:00 |
| `/api/cron/bba-drive` | laporan Buku Besar Aset ke Drive | tiap 2 menit |
| `/api/cron/drive-arsip` | merapikan arsip lampiran di Drive | tiap 6 menit |
| `/api/cron/drive-laporan` | laporan modul ke Drive (satu tugas untuk semua modul) | tiap 10 menit |
| `/api/cron/penjaga` | Penjaga: pola mencurigakan dari jejak audit | tiap 2 menit |

Backup database **bukan** salah satunya — ia skrip Node tersendiri (§12).

### 10.1 Padanan Task Scheduler → Ubuntu

| Windows Task Scheduler | Ubuntu |
|---|---|
| Tugas cron `PRIMA - …` | baris `crontab` user `prima` memanggil `/opt/prima/cron.sh <endpoint>` |
| `-StartWhenAvailable` | baris `@reboot` + sifat tugas yang mengejar yang terlewat |
| `-AllowStartIfOnBatteries` | tidak perlu — tidak ada pembatasan baterai di cron |
| `-RestartCount 3` | putaran berikutnya; untuk backup ada percobaan ulang jam 15:00 (§12) |
| `-User 'SYSTEM'` | cron berjalan sebagai user `prima` (pemilik PM2, aplikasi, dan log) |
| `-WorkingDirectory` | semua path ditulis absolut di dalam skrip |
| `-MultipleInstances IgnoreNew` | `flock` di `cron.sh`; `.lock` di skrip backup |
| `pulihkan-prima.ps1`, `prima-jeda.ps1` | tidak ada — PM2 systemd (§8) |
| log `cron.log` | `/opt/prima/logs/cron.log` |
| Admin Panel → Kesehatan Sistem → Tugas terjadwal | tetap sama — aplikasi mencatat sendiri tanda hidup ke database |

### 10.2 Skrip pemanggil `/opt/prima/cron.sh`

```bash
cat > /opt/prima/cron.sh <<'EOF'
#!/bin/bash
# cron.sh <endpoint> — pengganti cron.ps1 untuk Ubuntu.
# Dipanggil dari crontab user prima: /opt/prima/cron.sh bba-drive
set -u
ENDPOINT="${1:-}"
if [ -z "$ENDPOINT" ]; then echo "pakai: $0 <endpoint>"; exit 2; fi

APP="/opt/prima/prima-web-4"
LOG="/opt/prima/logs/cron.log"
LOCK="/tmp/prima-cron-${ENDPOINT}.lock"
mkdir -p "$(dirname "$LOG")"

# Cegah dua putaran tugas yang sama berjalan bersamaan (pengganti IgnoreNew).
exec 9>"$LOCK"
flock -n 9 || exit 0

# CRON_SECRET dibaca dari .env.local — rahasia hanya hidup di satu tempat.
SECRET=$(sed -n 's/^CRON_SECRET=//p' "$APP/.env.local" | head -n1 | tr -d '\r' | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//")
if [ -z "$SECRET" ]; then
  echo "$(date '+%F %T') GAGAL $ENDPOINT - CRON_SECRET tidak ditemukan di .env.local" >> "$LOG"
  exit 1
fi

# Aplikasi mungkin belum hidup saat laptop baru menyala: tunggu sampai 10 menit
# (20 x 30 detik). Jawaban lain (401/403/500) TIDAK diulang — permintaan sudah sampai.
for i in $(seq 1 20); do
  CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 120 -X POST \
    -H "Authorization: Bearer $SECRET" \
    "http://127.0.0.1:3000/api/cron/$ENDPOINT")
  if [ "$CODE" = "000" ]; then
    sleep 30
    continue
  fi
  if [ "$CODE" -ge 200 ] && [ "$CODE" -lt 300 ]; then
    echo "$(date '+%F %T') OK $ENDPOINT ($CODE)" >> "$LOG"
    exit 0
  fi
  echo "$(date '+%F %T') GAGAL $ENDPOINT ($CODE)" >> "$LOG"
  exit 1
done
echo "$(date '+%F %T') GAGAL $ENDPOINT (aplikasi tidak bisa dihubungi 10 menit)" >> "$LOG"
exit 1
EOF
chmod +x /opt/prima/cron.sh
```

### 10.3 Crontab

Edit crontab **sebagai user `prima`** (jangan pakai `sudo`):

```bash
crontab -e
```

Tempel blok ini (pilih editor nano bila ditanya; simpan `Ctrl+O`, Enter, `Ctrl+X`):

```cron
# ── PRIMA — 9 tugas cron (docs/panduan/PANDUAN-instalasi-prima-ubuntu.md §10) ──
*/2  * * * * /opt/prima/cron.sh bba-drive
*/2  * * * * /opt/prima/cron.sh penjaga
*/6  * * * * /opt/prima/cron.sh drive-arsip
*/10 * * * * /opt/prima/cron.sh drive-laporan
*/15 * * * * /opt/prima/cron.sh promotion-complete
0    * * * * /opt/prima/cron.sh promotion-expire
30   8 * * * /opt/prima/cron.sh akses-kedaluwarsa
40   8 * * * /opt/prima/cron.sh purge-retention
0    12 * * * /opt/prima/cron.sh blud-cadangan-json

# Kejar tugas harian yang terlewat saat laptop mati (pengganti -StartWhenAvailable).
# Aman: tugas harian PRIMA bertanya "yang sudah lewat", bukan "yang jatuh hari ini".
@reboot sleep 60 && /opt/prima/cron.sh akses-kedaluwarsa
@reboot sleep 60 && /opt/prima/cron.sh purge-retention
@reboot sleep 60 && /opt/prima/cron.sh blud-cadangan-json
```

Periksa:

```bash
crontab -l
systemctl is-active cron
```

Baris backup harian ditambahkan di §12.

### 10.4 Mengubah jadwal

- Jam di crontab memakai zona waktu sistem — pastikan §3.1 sudah `Asia/Jakarta`.
- Kalau mengubah jadwal, **samakan** dengan `JADWAL_CRON` di `lib/admin/jadwal-cron.ts`;
  tabel di Admin Panel → Kesehatan Sistem → Tugas terjadwal memakai angka di sana untuk
  menentukan hijau/kuning/merah.
- Jangan menjalankan tugas harian di dini hari atau sore: laptop dimatikan malam.
  08:30, 08:40, dan 12:00 dipilih karena laptop sedang menyala.

### 10.5 Membuktikan cron

```bash
/opt/prima/cron.sh penjaga
tail -n 5 /opt/prima/logs/cron.log
```

`OK penjaga (200)` = benar. Untuk `GAGAL … 401`, samakan `CRON_SECRET` di `.env.local`
dengan yang dibaca skrip (tanda kutip/spasi), lalu `pm2 restart prima` bila `.env.local`
diubah. Setelah beberapa menit, buka **Admin Panel → Kesehatan Sistem → Tugas terjadwal**:
kesembilan tugas harus JALAN (hijau). Tugas harian yang baru dipasang boleh "Menunggu"
sampai putaran pertamanya; jalankan manual dengan `cron.sh` untuk membuktikannya lebih
cepat.

---

## §11 Menyambungkan Google Drive

Drive menyimpan lampiran usulan, gambar & arsip Word LKJIP, bukti BBA, cadangan BLUD,
backup database, dan salinan kedua lampiran. Yang disimpan di database hanya **ID berkas**;
berkasnya dibaca lewat token aplikasi setiap kali dibuka. **Tanpa internet keluar, semua
fitur Drive gagal diam-diam** — jadi laptop wajib tersambung internet.

### 11.1 Akun Google khusus PRIMA

Buat **akun Google khusus PRIMA** (bukan akun pribadi staf), aktifkan 2FA, dan simpan sandi
serta pemulihannya di IT — bukan di ponsel satu orang. Token melekat pada akun pembuatnya;
kalau akun hilang, unggahan berhenti **dan** berkas lama tidak terbaca lagi.

### 11.2 OAuth client (sekali)

Login ke https://console.cloud.google.com **dengan akun PRIMA**:

1. **Buat project** baru, mis. `PRIMA`.
2. **APIs & Services → Library** → cari **Google Drive API** → **Enable**.
3. **OAuth consent screen** (Google Auth Platform): tipe **External**, isi nama aplikasi
   (`PRIMA`) dan email dukungan; tambahkan scope Drive yang dipilih di §11.3.
4. Di bagian **Audience**, ubah status publikasi ke **In production**.
   ⚠️ Kalau dibiarkan **Testing**, refresh token **kedaluwarsa sesudah 7 hari** dan
   unggahan berhenti dengan `invalid_grant`.
5. **Credentials → Create credentials → OAuth client ID** → tipe **Web application** →
   **Authorized redirect URIs**: `https://developers.google.com/oauthplayground` →
   Create. Catat **Client ID** dan **Client secret**.

### 11.3 Refresh token

1. Buka https://developers.google.com/oauthplayground.
2. Ikon ⚙ (kanan atas) → centang **Use your own OAuth credentials** → tempel Client ID &
   Client secret.
3. Kotak **Step 1**, ketik scope (lihat tabel di bawah) → **Authorize APIs** → login
   dengan **akun PRIMA**. Kalau muncul "Google hasn't verified this app", pilih
   **Advanced → Go to PRIMA** — aplikasinya milik Anda sendiri.
4. **Step 2 → Exchange authorization code for tokens** → salin **Refresh token**.
5. Isi `.env.local`:
   ```env
   GOOGLE_OAUTH_CLIENT_ID="...apps.googleusercontent.com"
   GOOGLE_OAUTH_CLIENT_SECRET="..."
   GOOGLE_OAUTH_REFRESH_TOKEN="..."
   ```

| Scope | Arti | Kapan |
|---|---|---|
| `https://www.googleapis.com/auth/drive.file` | aplikasi hanya melihat berkas yang ia buat sendiri | **yang dipakai sekarang**; aman |
| `https://www.googleapis.com/auth/drive` | aplikasi bisa membaca seluruh Drive akun itu | hanya bila nanti pindah akun Google dan ingin berkas lama tetap terbaca; token bocor = seluruh isi akun terbuka |

### 11.4 Folder induk

1. Di Drive akun PRIMA, buat satu folder, mis. `PRIMA`.
2. **Bagikan → Akses umum → Dibatasi (Restricted).** Subfolder yang dibuat aplikasi
   mewarisi pengaturan ini; isi lampiran tidak terenkripsi.
3. Salin **ID**-nya — ujung URL `https://drive.google.com/drive/folders/<ID>`, bukan URL
   utuh — ke `.env.local`:
   ```env
   GOOGLE_DRIVE_FOLDER_ID_ROOT="<ID>"
   ```
   (Atau isi lewat Admin Panel → Drive & Backup; isian panel mengalahkan `.env.local`.)
4. Restart aplikasi supaya `.env.local` baru terbaca:
   ```bash
   pm2 restart prima
   ```

PRIMA membuat sendiri subfolder `01 Backup Database` · `02 LKJIP` · `03 Cadangan BLUD` ·
`04 Buku Besar Aset` · `05 Lampiran Usulan` · `06 Salinan Lampiran` ·
`07 Laporan Buku Besar Aset` · `08 Laporan Modul` saat pertama dibutuhkan.

### 11.5 Uji Drive

**Admin Panel → Drive & Backup** (khusus SUPER_ADMIN):

- **Folder Induk** — "Berlaku: … DARI .env.local" (atau "dari panel").
- **UJI SEKARANG** — menulis, membaca, lalu menghapus satu berkas kecil di tiap tujuan,
  dan membaca berkas lama. Semua baris harus **OK**.

| Kode merah | Artinya |
|---|---|
| `token` | refresh token salah/dicabut, atau consent screen masih Testing (§11.2 langkah 4) |
| `permission` | folder tujuan tidak bisa diisi akun token |
| `quota` | Drive akun penuh |
| `jaringan` | server tidak bisa menghubungi Google — periksa internet keluar |
| `lama_tak_terbaca` | berkas lama tidak terbaca token ini — biasanya sesudah pindah akun |

Kolom "Berkas lama" bertanda **—** artinya belum ada berkas lama untuk tujuan itu — bukan
kesalahan.

### 11.6 Laporan modul di Drive

- Kartu **Laporan modul di Drive**: semua modul bawaan **MATI**. LKJIP berlencana
  **MANUAL** (berkasnya naik saat **Simpan Versi** / **Finalisasi** di editor LKJIP).
  Nyalakan sakelar per modul (BLUD, E-Anggaran, Rencana Aksi, PK, IKI, Usulan — satu tugas
  `drive-laporan` melayani semuanya), tekan **Kirim sekarang**, lalu buka **08 Laporan
  Modul** di Drive.
- Kartu **Arsip lampiran per catatan**: tugas `drive-arsip` merapikan lampiran ke satu
  folder per catatan; tidak pernah menghapus berkas. Putaran pertama dengan banyak berkas
  lama butuh beberapa putaran (≤ 200 langkah / 90 detik per putaran).
- **Jangan** membagikan folder mana pun sebagai "Siapa saja yang memiliki link" — tombol
  **Uji** menandainya merah. Bagikan per folder modul sebagai *Viewer* hanya ke orang yang
  berhak; berkas di Drive tidak tunduk pada hak akses PRIMA. Folder **Usulan** berisi
  usulan SEMUA sub-bidang.
- Suntingan manual berkas BBA di folder 07 terdeteksi PRIMA dan tidak ditimpa sebelum
  ditinjau. Sunting langsung berkas `.xlsx`-nya (jangan "Simpan sebagai Google
  Spreadsheet"); jangan hapus kolom tersembunyi **Jangkar**.

---

## §12 Backup harian ke Google Drive

Alurnya: `mysqldump` → gzip → enkripsi AES-256-GCM (`BACKUP_ENC_PASSWORD`) → unggah ke
`01 Backup Database` → hapus berkas lokal → catat di `drive_arsip` & `drive_health` →
rotasi → salinan kedua lampiran → log `scripts/backup-db.log`. Skripnya
`scripts/backup-db.js` (dijalankan oleh `/opt/prima/backup-harian.sh` di §12.3).

### 12.1 Variabel yang wajib benar

Di `.env.local`:

```env
BACKUP_ENC_PASSWORD="<acak min 16 karakter>"
BACKUP_RETENTION="30"
MYSQLDUMP_PATH="/usr/bin/mysqldump"
BACKUP_LAMPIRAN_DIR="/opt/prima/backup-lampiran"
```

Periksa `mysqldump` ada di path itu:

```bash
which mysqldump
/usr/bin/mysqldump --version
```

Kalau `which` menunjukkan lokasi lain, tulis lokasi itu di `MYSQLDUMP_PATH`. `mysqldump`
sudah ikut paket `mysql-server` — tidak perlu dipasang terpisah.

`BACKUP_ENC_PASSWORD` **wajib disimpan di luar server**. Tanpa itu berkas backup di Drive
tidak bisa dibuka saat restore.

### 12.2 Uji dengan tangan dulu

Jangan pasang jadwal sebelum skrip terbukti jalan:

```bash
cd /opt/prima/prima-web-4
node scripts/backup-db.js
```

Tunggu sampai prompt kembali — sesudah `DONE`, skrip masih menyalin lampiran. Hasil yang
benar (jam di awal baris = UTC, nama berkas = WIB):

```
… [DUMP-OK] prima-db-2026-12-18-12-00.sql.gz.enc (… KB)
… [UPLOAD-OK] prima-db-2026-12-18-12-00.sql.gz.enc → Drive folder backup
… [DONE] selesai …s · retensi 30 · rotasi hapus 0
… [SALINAN] lampiran … · lokal … · Drive …
```

Jalan pertama menyalin semua lampiran lama (berhenti di 40 menit, sisanya dilanjutkan
jalan berikutnya); jalan sesudahnya hanya menyalin yang baru. Lalu periksa:

- Drive → folder induk → `01 Backup Database` berisi berkas tadi;
- `06 Salinan Lampiran` mulai terisi;
- **Admin Panel → Drive & Backup** tidak lagi berspanduk "Belum ada backup".

### 12.3 Skrip backup harian `/opt/prima/backup-harian.sh`

Cron tidak punya `-StartWhenAvailable`, jadi skrip kecil ini memastikan backup berjalan
**sekali sehari** dan mengejar kalau laptop mati jam 12:00:

```bash
cat > /opt/prima/backup-harian.sh <<'EOF'
#!/bin/bash
# backup-harian.sh — jalankan backup-db.js sekali sehari (jadwal 12:00 WIB).
# Aman dipanggil lagi dari @reboot: kalau backup hari ini sudah terunggah ke Drive
# dan tidak ada antrean, dilewati (tidak membuat backup kembar).
set -u
APP="/opt/prima/prima-web-4"
LOG="$APP/scripts/backup-db.log"
KRONIK="/opt/prima/logs/backup-cron.log"
HARI=$(TZ=Asia/Jakarta date +%F)
mkdir -p /opt/prima/logs

if [ -f "$LOG" ] && grep -q "\[UPLOAD-OK\] prima-db-${HARI}-" "$LOG" \
   && ! compgen -G "$APP/backups-pending/*.enc" >/dev/null; then
  exit 0
fi

cd "$APP" || exit 1
/usr/bin/node scripts/backup-db.js >> "$KRONIK" 2>&1
EOF
chmod +x /opt/prima/backup-harian.sh
```

Tambahkan tiga baris ini ke crontab user `prima` (§10.3, `crontab -e`):

```cron
# ── PRIMA — backup harian DB + lampiran → Google Drive (§12) ──
0 12 * * * /opt/prima/backup-harian.sh
0 15 * * * /opt/prima/backup-harian.sh
@reboot sleep 120 && /opt/prima/backup-harian.sh
```

- **12:00 WIB** — jam kerja, laptop menyala, `mysqldump --single-transaction` tidak
  mengunci tabel pemakai. Jam ini juga dipakai panel Drive & Backup untuk peringatan
  kuning (lewat 14:00 belum ada backup) dan merah (> 4 hari) — **jangan diubah** tanpa
  menyesuaikan kode.
- **15:00** — percobaan ulang kalau 12:00 gagal (mis. internet putus). Kalau backup 12:00
  sudah berhasil, skrip langsung berhenti.
- **`@reboot`** — mengejar backup yang terlewat saat laptop mati jam 12:00; skrip menunggu
  MySQL sampai 10 menit (`BACKUP_TUNGGU_DB_MENIT`).
- Kalau unggahan gagal, berkas disimpan di `backups-pending/` dan dicoba lagi di jalan
  berikutnya; skrip memegang kunci `backups-pending/.lock` sehingga dua backup tidak
  saling mengganggu.

Coba buktikan:

```bash
/opt/prima/backup-harian.sh; echo "kode keluar: $?"
tail -n 12 /opt/prima/prima-web-4/scripts/backup-db.log
tail -n 5 /opt/prima/logs/backup-cron.log
ls -la /opt/prima/prima-web-4/backups-pending
```

Menjalankan `/opt/prima/backup-harian.sh` **dua kali** dalam hari yang sama: yang kedua
harus langsung selesai tanpa baris `DUMP-OK` baru. `backups-pending` berisi berkas `.enc`
yang lebih tua dari kemarin = unggahan gagal terus (token/internet).

### 12.4 Yang ikut naik otomatis ke Drive

| Tujuan di Drive | Dari mana | Jadwal |
|---|---|---|
| `01 Backup Database` | `backup-db.js` | harian 12:00 |
| `06 Salinan Lampiran` | `backup-db.js` (salinan kedua lampiran) | harian 12:00 |
| `03 Cadangan BLUD` | tugas `blud-cadangan-json` | harian 12:00 |
| `07 Laporan Buku Besar Aset` | tugas `bba-drive` | tiap 2 menit (hanya yang berubah) |
| `08 Laporan Modul` | tugas `drive-laporan` | tiap 10 menit (modul yang sakelarnya dinyalakan; LKJIP manual) |
| Folder per catatan | tugas `drive-arsip` | tiap 6 menit |

---

## §13 Salinan lampiran, pemantauan, restore

### 13.1 Salinan kedua lampiran

Backup database hanya menyimpan **ID** lampiran. Karena itu skrip backup juga menyalin
semua lampiran (`uploaded_files` + arsip Word LKJIP) ke:

- **laptop server** — `/opt/prima/backup-lampiran`, berkas `<modul>/<ID>__<nama>`,
  **tidak terenkripsi** (jangan bagikan foldernya; izinnya ketat);
- **Drive** — `06 Salinan Lampiran`, nama `[modul] <nama>`, asalnya tercatat di
  `drive_arsip.asal_file_id`.

Lampiran yang hilang dari Drive dipulihkan dengan mengunggah ulang berkas dari salinan
lewat layar modulnya (ID lama tidak bisa dihidupkan kembali).

### 13.2 Pemantauan

**Admin Panel → Drive & Backup**: backup terbaru (ukuran + sidik SHA-256), kesehatan per
tujuan, ringkasan salinan lampiran. Spanduk **kuning** = backup hari ini belum naik padahal
sudah lewat 14.00 (atau ada yang perlu dicek); **merah** = backup terakhir lebih dari 4
hari lalu. Tekan **UJI SEKARANG** untuk memeriksa token & folder.

Dari terminal:

```bash
tail -n 200 /opt/prima/prima-web-4/scripts/backup-db.log | grep 'UPLOAD-OK' | tail -n 5
ls -la /opt/prima/prima-web-4/backups-pending
tail -n 20 /opt/prima/logs/backup-cron.log
crontab -l
```

### 13.3 Restore

⚠️ Restore **MENIMPA** seluruh isi database dengan keadaan saat backup dibuat. Perubahan
sesudah jam backup hilang. Kerjakan dengan aplikasi berhenti (`pm2 stop prima`).

1. Unduh `prima-db-….sql.gz.enc` dari Drive folder `01 Backup Database`.
2. Cocokkan sidiknya dengan panel (8 karakter pertama):
   ```bash
   sha256sum /opt/prima/restore/prima-db-2026-12-18-12-00.sql.gz.enc | cut -c1-8
   ```
3. Dekripsi (butuh `BACKUP_ENC_PASSWORD`; dibaca dari `.env.local` atau env):
   ```bash
   cd /opt/prima/prima-web-4
   node scripts/backup-decrypt.js /opt/prima/restore/prima-db-2026-12-18-12-00.sql.gz.enc
   ```
   Menghasilkan `prima-db-2026-12-18-12-00.sql` di folder yang sama.
4. Impor (dump memuat `CREATE DATABASE`/`USE`, jadi bisa ke server kosong). Sebagai root
   MySQL Ubuntu:
   ```bash
   pm2 stop prima
   sudo mysql < /opt/prima/restore/prima-db-2026-12-18-12-00.sql
   ```
5. **Hapus berkas `.sql` hasil dekripsi** — isinya data sensitif tanpa enkripsi:
   ```bash
   shred -u /opt/prima/restore/prima-db-2026-12-18-12-00.sql
   ```
6. Periksa skema lalu nyalakan aplikasi:
   ```bash
   cd /opt/prima/prima-web-4
   node scripts/check-schema.mjs
   pm2 start prima
   ```
   Login dan periksa beberapa menu.

### 13.4 Uji restore — wajib tiap 6 bulan

Backup yang belum pernah dicoba dipulihkan belum tentu backup. Pulihkan ke database
**percobaan** (bukan `prima_db`), periksa beberapa tabel, lalu hapus:

```bash
sudo mkdir -p /opt/prima/restore-uji && sudo chown "$USER":"$USER" /opt/prima/restore-uji && chmod 700 /opt/prima/restore-uji
cd /opt/prima/prima-web-4
node scripts/backup-decrypt.js /path/prima-db-….sql.gz.enc /opt/prima/restore-uji/uji.sql
sed -i 's/`prima_db`/`prima_uji`/g' /opt/prima/restore-uji/uji.sql
sudo mysql -e "DROP DATABASE IF EXISTS prima_uji;"
sudo mysql < /opt/prima/restore-uji/uji.sql
sudo mysql prima_uji -e "SELECT COUNT(*) AS users FROM users; SELECT COUNT(*) AS audit FROM audit_log;"
sudo mysql -e "DROP DATABASE prima_uji;"
shred -u /opt/prima/restore-uji/uji.sql
```

Catat tanggal & hasilnya di tabel pemegang (§2 panduan Windows: akun Google, letak
`BACKUP_ENC_PASSWORD`, verifikasi terakhir). Jangan pernah menghapus `BACKUP_ENC_PASSWORD`
dari pengelola sandi.

### 13.5 Lapis 2 — kembali ke menit tertentu (opsional)

Binary log MySQL memungkinkan mundur ke menit tertentu di antara dua backup harian. Di
`/etc/mysql/mysql.conf.d/mysqld.cnf` bagian `[mysqld]`:

```ini
log-bin = mysql-bin
binlog_expire_logs_seconds = 604800   # simpan 7 hari
```

`sudo systemctl restart mysql`. Pemulihan: restore backup terakhir (§13.3), lalu putar
binlog sampai sebelum kejadian:

```bash
mysqlbinlog --stop-datetime="2026-12-18 10:22:00" /var/lib/mysql/mysql-bin.000123 | sudo mysql
```

Disk laptop kecil: binlog 7 hari bisa memakan ruang; periksa `df -h` berkala.

---

## §14 Pemantauan dan perawatan

| Frekuensi | Pemeriksaan |
|---|---|
| Harian | `pm2 status`; `free -h`; `df -h`; `tail -n 20 /opt/prima/prima-web-4/scripts/backup-db.log`; `tail -n 5 /opt/prima/logs/cron.log`; suhu/kipas |
| Mingguan | `sudo apt update && sudo apt list --upgradable`; hasil backup di Admin Panel; `systemctl status cloudflared`; `journalctl -u cloudflared -n 50 --no-pager` |
| Bulanan | Uji restore (§13.4); UJI SEKARANG di Drive & Backup; `sudo apt full-upgrade -y` (lalu reboot bila perlu); periksa ukuran log & disk |
| 6 bulan | Uji restore penuh + catat; periksa akun Google/token; tinjau akun & hak akses PRIMA |

Perintah diagnosis cepat:

```bash
uptime
free -h
df -h /
pm2 status
pm2 logs prima --lines 100 --nostream
systemctl status mysql cron cloudflared "pm2-$USER" --no-pager
sudo ss -lntp | grep -E ':3000|:3306'
sudo ufw status verbose
```

Suhu & kipas (opsional):

```bash
sudo apt install -y lm-sensors
sudo sensors-detect --auto
sensors
```

Pantau beberapa hari setelah pemasangan: suhu CPU wajar (biasanya < 80 °C saat beban
ringan; build bisa lebih panas), RAM tidak penuh, swap tidak terus-menerus penuh.
Pembaruan keamanan Ubuntu rutin aman; reboot sesudah pembaruan kernel lalu pastikan
`pm2 status` kembali online tanpa disentuh.

---

## §15 Memutakhirkan versi PRIMA

### 15.1 Urutan

```bash
cd /opt/prima/prima-web-4
node scripts/backup-db.js                         # 1. backup dulu, tunggu UPLOAD-OK di log
pm2 stop prima                                    # 2. hentikan aplikasi
git pull origin main                              # 3. ambil kode
git diff --name-only HEAD@{1} HEAD | grep -q '^package-lock.json$' && npm ci   # 4. bila paket berubah
node scripts/check-schema.mjs                     # 5. tabel/kolom/indeks yang belum ada
```

6. Jalankan **migrasi yang belum pernah masuk** dari `docs/migrations/` bila database
   sudah berisi data (aturan lengkap: `PANDUAN-instalasi-prima.md` §18.2). Catat sendiri
   migrasi yang sudah dijalankan di `/opt/prima/migrasi-dijalankan.txt`. Ulangi
   `check-schema` sampai **SINKRON**.
   Rilis blokir IP (commit `56e6bcf`) WAJIB menjalankan
   `docs/migrations/migration-blokir-ip.sql` (tabel `ip_blokir`, aman diulang) **sebelum**
   build/restart: login, `getSession`, cron Penjaga, dan panel Blokir IP membaca tabelnya.
   Urutan lengkapnya:

   ```bash
   cd /opt/prima/prima-web-4
   cp .env.local .env.local.bak-$(date +%F)
   set -a; . ./.env.local; set +a
   mysql -h "$MYSQL_HOST" -P "$MYSQL_PORT" -u "$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE" < docs/migrations/migration-blokir-ip.sql
   mysql -h "$MYSQL_HOST" -P "$MYSQL_PORT" -u "$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE" -e "SHOW TABLES LIKE 'ip_blokir';"
   ```

   Karena aplikasi di belakang Cloudflare Tunnel dan hanya bind `127.0.0.1:3000`, pastikan
   `.env.local` berisi `TRUST_PROXY_HEADERS="true"` (lihat §6.3), lalu build ulang dan
   `pm2 restart prima`. Setelah itu jalankan uji DB:
   `npx tsx --env-file=.env.local scripts/test-blokir-ip-db.mts`.
7. Build & nyalakan:
   ```bash
   sudo systemctl stop mysql
   NODE_OPTIONS="--max-old-space-size=3584" npm run build 2>&1 | tee /tmp/build.log; echo "EXIT=${PIPESTATUS[0]}"
   sudo systemctl start mysql
   pm2 start prima
   ```
   **Ubuntu RAM kecil (4 GB) wajib begini:** hentikan MySQL dulu (`sudo systemctl stop mysql`),
   jalankan build dengan `NODE_OPTIONS="--max-old-space-size=3584"`, lalu nyalakan lagi
   (`sudo systemctl start mysql`) — termasuk kalau build gagal. Jangan jalankan `npm run build`
   tanpa mematikan MySQL di laptop 4 GB (bisa OOM/Killed).
   (Kalau build OOM/Killed: lihat tabel §7.2.)
8. `node scripts/cek-tahap-0.mjs` sekali — menunjukkan sakelar yang tertinggal mati.
9. Coba login dan beberapa modul utama.

- Perubahan yang **hanya** menyentuh `scripts/backup-db.js` atau skrip lain tidak perlu
  build/restart — skrip dibaca ulang setiap kali jalan.
- `postbuild` mencatat commit yang dibangun; tab **Status → Mesin & pemasangan** memberi
  tahu bila aplikasi belum di-restart sesudah build.
- Jangan menaruh catatan/skrip buatan sendiri di dalam folder repo (bisa membuat
  `git pull` menolak jalan).

### 15.2 Menaikkan Node/npm nanti

Unduh/pasang ulang dari NodeSource 22.x, lalu cek ulang `node -v` dan `npm -v` (harus
`10.8.2`), `npm ci` bila perlu, lalu `pm2 restart prima`. Jangan menaikkan Node ke versi
lain tanpa mengubah panduan/CI.

---

## §16 Membaca gangguan

### 16.1 Aplikasi & build

| Gejala | Kemungkinan besar / yang dilakukan |
|---|---|
| `npm ci` gagal `EUSAGE` | npm bukan 10.8.2 (§4.2) |
| Build berhenti menyebut `JWT_SECRET` | `.env.local` belum benar — disengaja |
| Build `JavaScript heap out of memory` | pakai `--max-old-space-size=3584` dan hentikan MySQL saat build (§7.2); 2560 tidak cukup |
| Build `Killed` / exit 137 | RAM+swap kurang — hentikan MySQL, atau tambah RAM 4/8 GB, atau build di PC lain |
| Build gagal `TS2307 … .next/…/types` | jangan hapus `prebuild`; jalankan `npm run build`, bukan `next build` |
| Login "berhasil" lalu balik ke login padahal HTTPS | `COOKIE_SECURE` masih `false` — hapus/isi `true`, `pm2 restart prima` |
| Login terlempar / redirect ke `localhost:3000` | HTTP Host Header tunnel kosong tapi host tidak diteruskan? isi `prima.<domain>.my.id` di route tunnel (§9.4) |
| Satu akun tak bisa login 15 menit | normal: 5× salah sandi (tidak menular ke rekan) |
| "Coba lagi dalam N detik" padahal sandi benar | jatah 10 login/menit akun itu habis — tunggu |
| Tautan di email salah alamat | `NEXT_PUBLIC_APP_URL` keliru; ubah lalu **build ulang** (§7) |
| Promosi peran menggantung | cron belum terpasang/berjalan (§10) |
| Satu modul 503 "Sedang Dalam Perbaikan" | sakelarnya MAINTENANCE di Admin Panel |
| Kueri mengeluh `GROUP BY` | `ONLY_FULL_GROUP_BY` dimatikan di MySQL (§5.1) |
| Lampiran tidak terunggah, tanpa galat | kredensial Google kosong/salah — Drive & Backup → Uji (§11) |
| PDF PK ditolak "LibreOffice belum terpasang" | `ls -l /usr/bin/soffice`; pasang `libreoffice-writer` (§4.5) |
| PDF LKJIP gagal karena UNO | `python3 -c "import uno"` harus OK — pasang `python3-uno`; `LIBREOFFICE_PYTHON` kosong = `python3` |
| PDF bergeser / huruf hilang | pasang huruf §4.5; LKJIP menyebut huruf yang hilang |
| `EADDRINUSE` port 3000 | proses lama masih jalan: `sudo ss -lntp \| grep 3000`; `pm2 delete prima` lalu `pm2 start /opt/prima/prima.config.js` |
| `EACCES` menulis log | kepemilikan folder salah: `sudo chown -R "$USER":"$USER" /opt/prima` |

### 16.2 Cron & backup

| Gejala | Kemungkinan besar / yang dilakukan |
|---|---|
| `cron.log`: `GAGAL <tugas> (000)` | aplikasi mati saat jadwal jatuh (build/baru nyala) — putaran berikutnya mengejar; untuk tugas harian jalankan `/opt/prima/cron.sh <tugas>` |
| `cron.log`: `GAGAL <tugas> (401)` | `CRON_SECRET` di `.env.local` beda dengan yang dibaca skrip; setelah ubah `.env.local`, `pm2 restart prima` |
| `cron.log` tidak bertambah sama sekali | `systemctl status cron`; `crontab -l` (harus milik user `prima`, bukan root); file harus executable; cek `journalctl -u cron -n 50` |
| Jadwal meleset ±7 jam | zona waktu belum `Asia/Jakarta` (§3.1) |
| Backup `[FATAL] mysqldump tidak bisa dijalankan (ENOENT)` | `MYSQLDUMP_PATH` salah — isi `/usr/bin/mysqldump` (§12.1) |
| Backup `Access denied` | `MYSQL_USER`/`MYSQL_PASSWORD` salah atau ada tanda kutip/spasi di `.env.local` |
| Backup `Can't connect to MySQL` | MySQL mati di jam backup — `systemctl status mysql`; skrip menunggu 10 menit (`DB-TUNGGU` → `DB-SIAP`) |
| `[FATAL] env BACKUP_ENC_PASSWORD kosong/terlalu pendek` | isi min 16 karakter (§6.3) |
| `[UPLOAD-FAIL] ENOTFOUND` / `ETIMEDOUT` | internet putus — berkas menunggu di `backups-pending/`, naik di jalan berikutnya |
| `[UPLOAD-FAIL] invalid_grant` | refresh token dicabut/kedaluwarsa (consent masih Testing) atau sandi akun Google diganti — buat ulang token (§11.3) |
| `[UPLOAD-FAIL] storageQuotaExceeded` | Drive penuh — kosongkan atau turunkan `BACKUP_RETENTION` |
| `[LEWAT] backup lain sedang berjalan` terus-menerus | hapus `backups-pending/.lock` bila yakin tidak ada proses backup |
| `[CATAT-FAIL] … drive_arsip doesn't exist` | skema belum lengkap — impor ulang `docs/schema-mysql.sql` atau jalankan migrasi yang tertinggal |
| Panel bilang "Belum ada backup" padahal log `UPLOAD-OK` | kemungkinan `CATAT-FAIL`; periksa log dan tabel `drive_health`/`drive_arsip` |
| Backup terlewat saat laptop mati jam 12:00 | jalankan `/opt/prima/backup-harian.sh`; pastikan baris `@reboot` ada di crontab |

### 16.3 Tunnel, jaringan, dan sistem

| Gejala | Kemungkinan besar / yang dilakukan |
|---|---|
| Domain tidak bisa dibuka / Error 1033 atau 530 | laptop mati, internet putus, atau `cloudflared` mati: `systemctl status cloudflared`, `journalctl -u cloudflared -n 50` |
| 502 Bad Gateway dari Cloudflare | aplikasi mati atau Service URL salah — harus `http://127.0.0.1:3000`; cek `curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/login` |
| Domain jalan tetapi aplikasi tidak bisa dihubungi dari LAN | memang mode tunnel: `-H 127.0.0.1`; pakai mode LAN (§6.4) bila perlu |
| Sertifikat HTTPS salah / gagal tersambung | jam salah: `timedatectl` harus synchronized; cek status domain di Cloudflare |
| `ssh` ditolak setelah UFW dinyalakan | `sudo ufw allow OpenSSH` (dari layar laptop langsung) |
| Aplikasi mati setelah reboot | `pm2 save` belum dijalankan atau layanan `pm2-prima` tidak aktif: `systemctl status "pm2-$USER"`, ulangi `pm2 startup systemd` lalu jalankan baris `sudo` yang dicetak |
| Laptop tidur saat layar ditutup | ulangi §3.4; `systemctl status sleep.target` harus `masked` |
| Disk penuh | `df -h`; `du -sh /opt/prima/logs/* /var/log/*`; pasang `pm2-logrotate` (§8.4); bersihkan `apt clean` |
| Swap tidak aktif setelah reboot | baris fstab belum ada/salah: `grep swap /etc/fstab`; `sudo swapon -a` |
| Laptop panas / kipas kencang terus | bersihkan kipas, pastikan ventilasi terbuka, jangan menutup laptop di permukaan lunak |
| `ERROR: BIOS/LEGACY BOOT OF UEFI-ONLY MEDIA` | salah entri boot: pilih `Linpus lite (SanDisk)` di F12, bukan `USB HDD` (§2.2) |
| Wi-Fi installer berputar terus (RTL8821AE) | pilih **Continue without network**; lanjutkan dengan kabel LAN (§2.4, §9.6) |
| Prompt `Password:` tidak menampilkan ketikan | normal, ketikan tetap masuk — ketik sandi lalu Enter (§2.2) |
| Boot lambat ±2 menit setelah pindah jaringan | netplan belum `optional: true` atau blok `wifis:` SSID rumah masih ada (§2.4.1, §9.6) |
| `ping 1.1.1.1` 100% loss padahal tunnel jalan | ICMP bisa diblokir jaringan kantor — bukan berarti internet mati; uji `curl -4 … https://api.github.com`, `apt update`, dan log `cloudflared` |
| Log cloudflared `degraded transport` / `QUIC connection failed` | QUIC UDP 7844 sebagian diblokir; tetap normal bila ada `Registered tunnel connection` (cloudflared pindah ke HTTP/2). Minta IT membuka UDP 7844 keluar bila ingin QUIC |
| `ip -4 addr` menampilkan `dynamic` padahal sudah direservasi IT | normal: reservasi DHCP tidak mengubah cara kerja DHCP di server; IP tetap sama saat reboot/lease |
| SSH lewat Tailscale gagal | pastikan Tailscale aktif di laptop dan server (`tailscale status`), akun sama, `ss -ltnp \| grep ':22'` menunjukkan `0.0.0.0:22`/`[::]:22`; UFW: `sudo ufw allow in on tailscale0 to any port 22 proto tcp` |
| `25-usb.network:3: Unknown section 'Match'. Ignoring` | berkas bantuan USB rusak; hapus/pindahkan `/etc/systemd/network/25-usb.network` bila tethering USB tidak dipakai, lalu `sudo netplan apply` |

---

## §17 Selesai memasang — daftar periksa dan referensi

Kerjakan daftar periksa singkat di
[`DAFTAR-PERIKSA-prima-ubuntu.md`](DAFTAR-PERIKSA-prima-ubuntu.md) — semuanya harus
cocok, termasuk **login lewat domain HTTPS**, **UJI SEKARANG Drive semua OK**, dan
**backup harian `UPLOAD-OK`**.

Referensi resmi (menu vendor bisa berubah; ikuti dokumentasi terbaru saat pelaksanaan):

- Ubuntu Server — system requirements: https://documentation.ubuntu.com/server/reference/installation/system-requirements/
- Ubuntu Server — basic installation: https://ubuntu.com/server/docs/basic-installation/
- Ubuntu 26.04 LTS release notes: https://documentation.ubuntu.com/release-notes/26.04/
- Node.js via NodeSource (22.x): https://github.com/nodesource/distributions
- MySQL on Ubuntu: https://ubuntu.com/server/docs/install-and-configure-mysql
- PM2 startup / process manager: https://pm2.keymetrics.io/docs/usage/startup/
- Cloudflare Tunnel — get started: https://developers.cloudflare.com/tunnel/get-started/
- Cloudflare Tunnel — origin parameters (HTTP Host Header): https://developers.cloudflare.com/tunnel/reference/origin-parameters/
- Cloudflare HTTP headers (X-Forwarded-For): https://developers.cloudflare.com/fundamentals/reference/http-request-headers/
- Google Drive API / OAuth: https://developers.google.com/drive/api/guides/about-auth
- Panduan Windows (acuan isi & alasan): [`PANDUAN-instalasi-prima.md`](PANDUAN-instalasi-prima.md)

---

## Catatan tentang panduan ini

Disusun 2026-12-18 dari keadaan repo PRIMA (commit `a291157`), `PANDUAN-instalasi-prima.md`
(versi Windows, termasuk pelajaran dari pemasangan sungguhan di server kantor), dan
spesifikasi laptop Lenovo ideapad 310-15IKB yang diperiksa sebelumnya.

Langkah awal §2 sudah **diuji langsung** di laptop Ubuntu 26.04.1 LTS pada 2026-12-18:
entri boot `Linpus lite (SanDisk)`, layar GRUB, layar *type of installation*, layar jaringan
(`enp2s0`, `wlp3s0`), storage, profile, SSH, instalasi tanpa jaringan, dan login pertama.
Temuan yang sudah dimasukkan ke panduan: entri boot legacy gagal, Wi-Fi `RTL8821AE` macet
di installer (§2.4), dan ketikan sandi memang tidak tampil.

Bagian yang **belum** diuji langsung: §3.6 ke atas — instalasi paket, build di 4 GB RAM,
`cloudflared service install`, cron, Drive, dan restore. Perlakukan §17 dan
`DAFTAR-PERIKSA-prima-ubuntu.md` sebagai uji wajib terhadap kenyataan laptop Anda; kalau
ada yang berbeda, catat dan sesuaikan.

Pelajaran lapangan 2026-12-21 (sudah dimasukkan ke §3.2, §9.6, §9.7): pindah kabel LAN
kantor memakai port switch stabil, berkas netplan aktif `00-installer-config.yaml` (bukan
`50-cloud-init.yaml`), subnet `192.168.100.0/24`, IP `192.168.100.82` direservasi DHCP,
`cloudflared` tersambung lewat HTTP/2 saat QUIC 7844 terblokir, dan Tailscale dipakai untuk
SSH remote. Deploy rilis blokir IP (`56e6bcf`) memakai urutan §15.1.
