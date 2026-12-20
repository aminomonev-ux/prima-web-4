# Panduan HTTPS di LAN kantor — Nginx + sertifikat CA sendiri (mkcert)

> Mengubah alamat PRIMA dari `http://<ip-server>:3000` menjadi `https://<ip-server>`,
> tetap **hanya di jaringan kantor**. Semua perangkat lunaknya **gratis** (Nginx, mkcert),
> tanpa domain dan tanpa internet.
>
> Lanjutan `PANDUAN-instalasi-prima-https.md` §11.2 (versi HTTPS dari panduan instalasi).
> Server yang dipasang dengan `PANDUAN-instalasi-prima.md` (versi HTTP) sudah cukup sebagai
> titik awal — PM2, `pulihkan-prima.ps1`, `cron.ps1`, Task Scheduler sudah harus jalan; beda
> skripnya dibereskan di §9.3. Contoh di sini memakai:
>
> | Contoh | Ganti dengan |
> |---|---|
> | `192.168.1.20` | IP **tetap** laptop/server PRIMA (§1.1) |
> | `C:\nginx` | folder Nginx (boleh tetap ini) |
> | `D:\APLIKASI\…` | folder PRIMA Anda, sama seperti panduan instalasi |
> | `prima.rsjd.internal` | nama server, **hanya** kalau IT memasangnya di DNS kantor (§1.2) |
>
> Status: disusun 2026-12-04 dari kode PRIMA (cara cookie, IP, dan header dibaca) — **belum
> pernah dijalankan di server kantor**. Kerjakan §10 sampai tuntas; di sanalah panduan ini
> diuji terhadap kenyataan.

---

## §0 Gambaran

### Yang berubah

```
SEKARANG                                   SESUDAH
PC ── http://192.168.1.20:3000 ──► Next    PC ── https://192.168.1.20 ──► Nginx (443) ──► Next
       (teks terbaca di jaringan)                 (terenkripsi)               │   127.0.0.1:3000
                                                                              │   (tak bisa dijangkau PC lain)
                                            PC ── http://192.168.1.20 ──► Nginx (80): "pindah ke https"
```

- **Nginx** = pintu depan di laptop yang sama. Ia yang memegang sertifikat dan berbicara
  HTTPS dengan peramban, lalu meneruskan permintaan ke PRIMA di `127.0.0.1:3000`.
- **mkcert** = membuat "lembaga sertifikat" (CA) milik kantor sendiri, lalu menerbitkan
  sertifikat untuk server PRIMA. Peramban percaya sertifikat itu **setelah** sertifikat akar
  CA-nya dipasang di tiap PC/HP (§8).
- **Tetap LAN.** Nginx tidak membuka PRIMA ke internet. Orang di luar kantor tetap tidak
  bisa membukanya — itu urusan lain (§14).

### Kenapa repot-repot

| Hari ini (HTTP) | Sesudah HTTPS |
|---|---|
| sandi & angka anggaran lewat jaringan **tanpa enkripsi** — siapa pun yang bisa menyadap jaringan kantor bisa membacanya | terenkripsi |
| cookie sesi tanpa `Secure` (`COOKIE_SECURE=false`) | cookie hanya dikirim lewat HTTPS |
| Jejak Audit mencatat IP semua orang `unknown`; rem login per IP berbagi **satu ember sekantor** | IP tiap PC tercatat; rem per IP bekerja per PC |
| tab Status (Admin Panel) kuning di baris protokol, cookie, rem login | hijau |
| fitur peramban yang hanya hidup di "alamat aman" (mis. papan klip modern) mati | hidup |

### Biaya & waktu

| Bagian | Biaya | Lama |
|---|---|---|
| Nginx for Windows (nginx.org) | gratis, sumber terbuka | — |
| mkcert | gratis, sumber terbuka | — |
| §1–§7 persiapan (aplikasi lama **tetap jalan**, pemakai tidak terganggu) | — | ± 1 jam |
| §8 memasang sertifikat akar di tiap PC/HP | — | ± 2 menit per perangkat |
| §9 peralihan (aplikasi berhenti sebentar) | — | ± 15–20 menit, **di luar jam kerja** |

### Urutan — kenapa begini

§2–§7 dikerjakan **berdampingan** dengan alamat lama: `http://…:3000` tetap jalan, dan
`https://…` sudah bisa dicoba dari satu-dua PC. Baru sesudah terbukti, §9 mematikan alamat
lama. Kalau ada yang salah di tengah, pemakai tidak pernah tahu.

---

## §1 Keputusan sebelum mulai

### 1.1 IP server harus TETAP — wajib

Sertifikat mencantumkan alamat server. Laptop yang dapat IP dari DHCP bisa berganti IP
sesudah restart → sertifikat tidak cocok lagi dan semua PC mendapat peringatan merah.

Minta IT **mereservasi IP** laptop server di DHCP router (cara paling aman), atau pasang IP
statis di laptop. Lihat IP sekarang:

```powershell
Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
  Select-Object InterfaceAlias, IPAddress, PrefixOrigin
```

`PrefixOrigin = Dhcp` tanpa reservasi di router = belum tetap.

> Laptop yang kadang memakai Wi-Fi kadang kabel punya **dua** IP berbeda. Pilih satu jalur
> yang dipakai setiap hari, atau masukkan kedua IP ke sertifikat (§3).

### 1.2 Alamat yang diketik pemakai: IP atau nama

| | `https://192.168.1.20` (IP) | `https://prima.rsjd.internal` (nama) |
|---|---|---|
| Syarat | IP tetap saja | IT menambah catatan di **DNS kantor** (A record → IP server) |
| HP Android/iPhone | langsung jalan | jalan **hanya** kalau HP memakai DNS kantor (berkas `hosts` di HP tidak bisa diubah) |
| Kalau suatu hari mau kembali ke HTTP | mudah | sulit — peramban mengingat "nama ini wajib HTTPS" selama 2 tahun (HSTS, §11.5) |
| Mudah diingat | kurang | ya |

**Saran: IP.** Nama boleh **ditambahkan** ke sertifikat sekaligus (§3) supaya kelak bisa
dipakai tanpa membuat sertifikat ulang.

Kalau memakai nama, **jangan berakhiran `.local`**: Android dan Mac mencari `.local` lewat
mDNS, bukan DNS kantor, jadi namanya sering tidak ketemu. Pakai `.internal` (dicadangkan
resmi untuk jaringan pribadi) atau subdomain domain kantor yang sungguhan.

### 1.3 Siapa memasang sertifikat akar di PC

- Kantor memakai **Active Directory** (login Windows domain) → IT cukup sekali lewat Group
  Policy (§8.2), semua PC ikut.
- Tidak → dipasang per PC (§8.1), butuh akun Administrator PC itu, atau per pengguna kalau
  tidak ada (§8.1 catatan).

Daftar perangkat yang memakai PRIMA (PC + HP) sebelum mulai — perangkat yang terlewat akan
mendapat peringatan merah sesudah §9.

---

## §2 Membuat CA kantor (sekali saja, di laptop server)

PowerShell **sebagai Administrator**:

```powershell
winget install --id FiloSottile.mkcert --source winget
```

Tutup PowerShell, buka lagi (supaya `mkcert` dikenali), lalu:

```powershell
mkcert -install      # muncul jendela "Install this certificate?" -> Yes
mkcert -CAROOT       # menampilkan folder CA, mis. C:\Users\<akun>\AppData\Local\mkcert
```

> `winget` tidak ada / paket tidak ketemu: unduh `mkcert-v*-windows-amd64.exe` dari
> **https://github.com/FiloSottile/mkcert/releases** (rilis terbaru), ganti nama jadi
> `mkcert.exe`, taruh di `C:\Tools\`, lalu panggil `C:\Tools\mkcert.exe` di semua perintah.

Folder yang ditunjuk `mkcert -CAROOT` berisi dua berkas — bedanya sangat penting:

| Berkas | Sifat | Boleh ke mana |
|---|---|---|
| `rootCA.pem` | **sertifikat akar** (bagian publik) | disebar ke semua PC/HP pemakai (§8) |
| `rootCA-key.pem` | **kunci rahasia CA** | **TIDAK ke mana pun.** Siapa pun yang memegangnya bisa membuat sertifikat palsu untuk situs APA PUN (termasuk bank, Gmail) yang dipercaya semua PC kantor |

Langsung buat cadangannya (§11.3) sebelum lanjut.

---

## §3 Membuat sertifikat server

```powershell
New-Item -ItemType Directory -Path C:\nginx\ssl -Force | Out-Null
cd C:\nginx\ssl
mkcert -cert-file prima.pem -key-file prima-key.pem 192.168.1.20 prima.rsjd.internal localhost 127.0.0.1
```

- Cantumkan **semua** alamat yang mungkin diketik: IP tetap (§1.1), nama kalau ada (§1.2),
  IP kedua kalau laptop kadang memakai Wi-Fi.
- Nama berkas sengaja tetap (`prima.pem` / `prima-key.pem`) supaya memperbarui sertifikat
  kelak (§11.1) tidak perlu menyunting konfigurasi Nginx.
- `prima-key.pem` = kunci sertifikat server. Rahasia juga, tapi hanya untuk server ini;
  jangan disalin keluar laptop.

Periksa isinya:

```powershell
certutil -dump C:\nginx\ssl\prima.pem | Select-String 'NotAfter|DNS Name|IP Address'
```

`NotAfter` = tanggal kedaluwarsa (sekitar 2 tahun 3 bulan dari hari ini). **Catat di
kalender, ingatkan 1 bulan sebelumnya** (§11.1).

---

## §4 Memasang Nginx

### 4.1 Port 80 & 443 harus kosong

Laragon bisa menjalankan **Apache** di port 80 dan 443. PRIMA hanya butuh MySQL dari
Laragon, jadi Apache-nya boleh dimatikan. Periksa dulu:

```powershell
Get-NetTCPConnection -LocalPort 80,443 -State Listen -ErrorAction SilentlyContinue |
  Select-Object LocalAddress, LocalPort, OwningProcess,
    @{n='Program';e={(Get-Process -Id $_.OwningProcess).ProcessName}}
```

| Keluar | Artinya |
|---|---|
| kosong | aman, lanjut |
| `httpd` | Apache Laragon → Laragon → **Menu → Preferences → Services & Ports** → hilangkan centang **Apache**, lalu Stop All / Start All (MySQL tetap) |
| `System` (PID 4) | IIS / layanan Windows lain → minta IT; biasanya *World Wide Web Publishing Service* yang bisa dihentikan |
| program lain (Skype, dsb.) | tutup atau ubah pengaturannya |

### 4.2 Mengunduh

1. Buka **https://nginx.org/en/download.html** → bagian **Stable version** → unduh
   **nginx/Windows-1.xx.x** (berkas `.zip`).
2. Ekstrak sehingga ada `C:\nginx\nginx.exe` (bukan `C:\nginx\nginx-1.xx.x\nginx.exe` —
   pindahkan isinya satu tingkat ke atas kalau perlu). Folder `C:\nginx\ssl` dari §3 tetap.
3. Periksa:

```powershell
C:\nginx\nginx.exe -v
```

Nginx for Windows hanya proses biasa (bukan layanan Windows); menghidupkannya otomatis
diatur di §6. Kapasitasnya (± 1.000 sambungan serentak) jauh di atas kebutuhan kantor.

---

## §5 Konfigurasi Nginx

Ganti **seluruh** isi `C:\nginx\conf\nginx.conf` dengan ini (simpan salinan berkas aslinya
dulu sebagai `nginx.conf.asli`). Ganti `192.168.1.20` hanya di **komentar** — konfigurasi
ini sengaja tidak menyebut IP, jadi tetap benar kalau IP berganti.

```nginx
# nginx.conf - PRIMA (HTTPS di LAN). Panduan: docs/panduan/PANDUAN-https-lan.md
worker_processes  1;
error_log  logs/error.log warn;

events {
    worker_connections  1024;
}

http {
    include       mime.types;
    default_type  application/octet-stream;
    sendfile      on;
    keepalive_timeout  65;
    server_tokens off;                      # tidak menyebut versi Nginx di halaman galat
    access_log    logs/access.log;

    map $http_upgrade $connection_upgrade {
        default upgrade;
        ''      close;
    }

    # http://192.168.1.20 -> https://192.168.1.20 (alamat yang sama, tetap di LAN)
    server {
        listen 80 default_server;
        server_name _;
        return 301 https://$host$request_uri;
    }

    server {
        listen 443 ssl default_server;
        http2 on;
        server_name _;                      # menerima IP maupun nama yang ada di sertifikat

        ssl_certificate      C:/nginx/ssl/prima.pem;
        ssl_certificate_key  C:/nginx/ssl/prima-key.pem;
        ssl_protocols        TLSv1.2 TLSv1.3;
        ssl_session_timeout  1d;

        # Unggahan & impor: PRIMA sendiri membatasi badan permintaan ~10 MB.
        client_max_body_size 25M;

        # PDF LKJIP (LibreOffice) bisa > 90 detik bila mengantre; bawaan Nginx 60 detik = 504.
        proxy_read_timeout   300s;
        proxy_send_timeout   300s;

        location / {
            proxy_pass         http://127.0.0.1:3000;
            proxy_http_version 1.1;
            proxy_set_header   Host              $host;
            # Dibaca PRIMA (getClientIp) untuk audit & rem login per IP. Nilai dari klien DITIMPA.
            proxy_set_header   X-Real-IP         $remote_addr;
            proxy_set_header   X-Forwarded-For   $remote_addr;
            proxy_set_header   X-Forwarded-Proto https;
            proxy_set_header   X-Forwarded-Host  $host;
            proxy_set_header   Upgrade           $http_upgrade;
            proxy_set_header   Connection        $connection_upgrade;
        }
    }
}
```

Kenapa tiga baris header itu **ditimpa**, bukan ditambahkan (`$proxy_add_x_forwarded_for`):
PRIMA mempercayai `X-Real-IP` begitu `TRUST_PROXY_HEADERS=true` (§9). Kalau Nginx hanya
menambah, PC yang mengirim `X-Real-IP` karangan bisa menyamar jadi PC lain dan menembus rem
login per IP. Dengan ditimpa, satu-satunya isi yang sampai ke PRIMA adalah IP sungguhan
yang dilihat Nginx.

Uji tulisannya:

```powershell
C:\nginx\nginx.exe -p C:/nginx/ -t
```

Harus berbunyi `syntax is ok` dan `test is successful`.

> `unknown directive "http2"` → versi Nginx lama (< 1.25.1). Unduh ulang versi stable
> terbaru, atau hapus baris `http2 on;` (PRIMA tetap jalan, hanya sedikit kurang gesit).

---

## §6 Nginx hidup otomatis

Pola sama dengan `pulihkan-prima.ps1`: periksa dulu, bertindak hanya kalau mati.

`D:\APLIKASI\nginx-hidup.ps1` (ASCII saja):

```powershell
# nginx-hidup.ps1 - menghidupkan Nginx PRIMA kalau belum jalan. Diam kalau sudah.
$nginx = 'C:\nginx\nginx.exe'
$log   = 'D:\APLIKASI\logs\nginx-hidup.log'

function Tulis($pesan) {
  "$(Get-Date -f 'yyyy-MM-dd HH:mm:ss') $pesan" | Add-Content -Path $log -Encoding UTF8
}

if (Get-Process -Name nginx -ErrorAction SilentlyContinue) { exit 0 }

$uji = & $nginx -p C:/nginx/ -t 2>&1 | Out-String
if ($LASTEXITCODE -ne 0) {
  Tulis "GAGAL konfigurasi salah, Nginx TIDAK dinyalakan:`r`n$uji"
  exit 1
}

Start-Process -FilePath $nginx -ArgumentList '-p', 'C:/nginx/' -WorkingDirectory 'C:\nginx' -WindowStyle Hidden
Start-Sleep -Seconds 3
if (Get-Process -Name nginx -ErrorAction SilentlyContinue) {
  Tulis 'OK Nginx dinyalakan'
} else {
  Tulis 'GAGAL Nginx mati lagi sesudah dinyalakan - lihat C:\nginx\logs\error.log'
  exit 1
}
```

Mendaftarkan — PowerShell **sebagai Administrator**. Berbeda dengan tugas PM2, yang ini
berjalan sebagai **SYSTEM**: Nginx tidak terikat akun, jadi ia sudah hidup sebelum ada yang
login (halaman 502 lebih jelas daripada "situs tidak bisa dijangkau").

```powershell
$ns     = 'Root/Microsoft/Windows/TaskScheduler'
$nyala  = New-ScheduledTaskTrigger -AtStartup
$login  = New-ScheduledTaskTrigger -AtLogOn
$bangun = New-CimInstance -CimClass (Get-CimClass -ClassName MSFT_TaskEventTrigger -Namespace $ns) -ClientOnly
$bangun.Enabled = $true; $bangun.Subscription = '<QueryList><Query Id="0" Path="System"><Select Path="System">*[System[Provider[@Name=''Microsoft-Windows-Power-Troubleshooter''] and EventID=1]]</Select></Query></QueryList>'
$ulang  = New-ScheduledTaskTrigger -Daily -At 06:30
$ulang.Repetition = (New-ScheduledTaskTrigger -Once -At 06:30 -RepetitionInterval (New-TimeSpan -Minutes 15) -RepetitionDuration (New-TimeSpan -Hours 14)).Repetition
$ulang.Repetition.StopAtDurationEnd = $false
$act = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-ExecutionPolicy Bypass -WindowStyle Hidden -File D:\APLIKASI\nginx-hidup.ps1'
$set = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -MultipleInstances IgnoreNew
$pri = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask -TaskName 'PRIMA - Nginx' -Action $act -Trigger @($nyala, $login, $bangun, $ulang) -Settings $set -Principal $pri -Force
```

`AtStartup` saja tidak cukup: Windows dengan *Fast Startup* sebenarnya hibernasi saat
"Shut down", jadi pagi harinya tidak ada "startup" — yang ada "bangun" (Power-Troubleshooter
ID 1). Alasan yang sama dengan pemicu di `pulihkan-prima.ps1`.

Nyalakan sekarang dan periksa:

```powershell
Start-ScheduledTask -TaskName 'PRIMA - Nginx'
Start-Sleep -Seconds 5
Get-Process nginx                                   # dua baris: induk + pekerja
Get-Content D:\APLIKASI\logs\nginx-hidup.log -Tail 5
```

**Menerapkan perubahan `nginx.conf` kelak** — selalu uji dulu, baru hidupkan ulang lewat
tugasnya (Nginx milik SYSTEM tidak selalu menerima `nginx -s reload` dari jendela biasa):

```powershell
C:\nginx\nginx.exe -p C:/nginx/ -t                  # WAJIB "test is successful" dulu
Stop-Process -Name nginx -Force
Start-ScheduledTask -TaskName 'PRIMA - Nginx'
```

Jeda beberapa detik itu wajar; peramban yang sedang terbuka cukup dimuat ulang.

---

## §7 Firewall & uji pertama (alamat lama masih jalan)

### 7.1 Membuka 443 dan 80

```powershell
New-NetFirewallRule -DisplayName 'PRIMA - HTTPS (443)' -Direction Inbound -Action Allow `
  -Protocol TCP -LocalPort 443 -RemoteAddress LocalSubnet -Profile Any
New-NetFirewallRule -DisplayName 'PRIMA - HTTP ke HTTPS (80)' -Direction Inbound -Action Allow `
  -Protocol TCP -LocalPort 80 -RemoteAddress LocalSubnet -Profile Any
```

- `LocalSubnet` = hanya perangkat di jaringan yang sama dengan laptop server. Kalau kantor
  punya beberapa jaringan (mis. per gedung: `192.168.1.x`, `192.168.2.x`), PC dari jaringan
  lain akan tertolak — tanyakan rentangnya ke IT lalu ganti `LocalSubnet` dengan rentang
  itu, mis. `192.168.0.0/16`.
- Kalau Windows memunculkan jendela "Windows Defender Firewall has blocked some features of
  nginx", pilih **Cancel**: dua aturan di atas sudah cukup, dan "Allow" di jendela itu
  membuka Nginx ke jaringan publik juga.

### 7.2 Uji dari laptop server

```powershell
Invoke-WebRequest https://localhost/login -UseBasicParsing | Select-Object StatusCode
```

`200` = Nginx → PRIMA tersambung. (Laptop server sudah memercayai CA-nya sejak
`mkcert -install`.)

### 7.3 Uji dari SATU PC lain

1. Pasang sertifikat akar di PC itu dulu (§8.1).
2. Buka `https://192.168.1.20` → gembok, **tanpa** peringatan, halaman login PRIMA tampil.
3. **Belum login lewat sini sebagai uji akhir** — sampai §9, `COOKIE_SECURE=false` masih
   terpasang, jadi login lewat HTTPS memang jalan, tapi IP di audit masih `unknown`. Itu
   normal pada tahap ini.

Alamat lama `http://192.168.1.20:3000` tetap bisa dipakai semua orang selama §8 dikerjakan.

---

## §8 Memasang sertifikat akar di PC & HP pemakai

Yang disebar hanya **`rootCA.pem`** dari folder `mkcert -CAROOT` (§2). Salin ke flashdisk,
lalu **ganti nama** salinannya jadi `PRIMA-rootCA.crt` — Windows dan HP mengenali `.crt`
sebagai sertifikat saat diklik.

> ⚠️ Periksa sekali lagi: yang disalin **`rootCA.pem`**, BUKAN `rootCA-key.pem`.

Sidik jari untuk memastikan berkas yang dipasang memang milik kantor (bandingkan di tiap PC
kalau berkasnya lewat jalur yang tidak Anda pegang sendiri):

```powershell
certutil -hashfile PRIMA-rootCA.crt SHA256
```

### 8.1 PC Windows (satu per satu)

**Cara klik** (akun Administrator PC itu):

1. Klik dua kali `PRIMA-rootCA.crt` → **Install Certificate…**
2. **Store Location: Local Machine** → Next.
3. **Place all certificates in the following store** → Browse → **Trusted Root
   Certification Authorities** → OK → Next → Finish.
4. **Tutup semua jendela peramban**, buka lagi.

**Cara perintah** (PowerShell/CMD sebagai Administrator):

```powershell
certutil -addstore -f Root D:\PRIMA-rootCA.crt
```

Tanpa akun Administrator: pada langkah 2 pilih **Current User**. Berlaku hanya untuk akun
Windows itu — pengguna lain di PC yang sama harus memasang sendiri.

Chrome & Edge memakai daftar Windows, jadi langsung ikut. **Firefox** biasanya juga; kalau
masih peringatan: ketik `about:config` → `security.enterprise_roots.enabled` → `true` →
buka ulang Firefox.

### 8.2 Lewat Group Policy (kalau ada Active Directory)

Untuk IT: **Group Policy Management** → GPO yang mengenai komputer kantor → **Computer
Configuration → Policies → Windows Settings → Security Settings → Public Key Policies →
Trusted Root Certification Authorities** → klik kanan **Import…** → `PRIMA-rootCA.crt`.
PC mendapatkannya saat kebijakan diperbarui (restart, atau `gpupdate /force`).

### 8.3 HP Android

1. Salin `PRIMA-rootCA.crt` ke HP (kabel / Google Drive pribadi).
2. **Setelan → Keamanan (dan privasi) → Setelan keamanan lainnya → Enkripsi & kredensial →
   Instal sertifikat → Sertifikat CA** → pilih berkasnya. (Nama menu beda tiap merek; cari
   "sertifikat CA" di kotak cari Setelan.)
3. Peringatan "jaringan mungkin dipantau" yang muncul **wajar** untuk CA buatan sendiri.

Chrome Android langsung ikut. Firefox Android: menu → Setelan → *About Firefox* → ketuk logo
5× → kembali → *Secret settings* → nyalakan **Use third party CA certificates**.

### 8.4 iPhone / iPad

1. Kirim `PRIMA-rootCA.crt` ke HP lalu buka → **Profil Diunduh**.
2. **Setelan → Profil Diunduh → Instal**.
3. **Setelan → Umum → Mengenai → Setelan Kepercayaan Sertifikat** → nyalakan sakelar untuk
   sertifikat mkcert. **Langkah ini yang paling sering terlupa** — tanpanya peringatan tetap
   muncul.

### 8.5 Memastikan

Buka `https://192.168.1.20` di perangkat itu: gembok tertutup, tanpa halaman peringatan.
Peringatan "Koneksi Anda tidak pribadi" = sertifikat akar belum terpasang di perangkat itu,
atau peramban belum ditutup-buka.

---

## §9 Peralihan — mematikan alamat lama

Dikerjakan **di luar jam kerja**, sesudah semua perangkat di daftar §1.3 lolos §8.5.

### 9.1 Beri tahu pemakai lebih dulu

Alamat berubah dan semua orang harus login ulang (cookie lama terikat ke alamat lama).
Paling rapi lewat **Admin Panel → Aplikasi → Pemeliharaan**: kirim pesan
"PRIMA pindah ke https://192.168.1.20 — simpan pekerjaan Anda" dengan jeda beberapa menit;
tab yang terbuka menampilkan hitung mundur lalu keluar sendiri.

### 9.2 Hentikan aplikasi dengan sengaja

```powershell
D:\APLIKASI\prima-jeda.ps1
```

(Kalau tidak, `pulihkan-prima.ps1` menyalakannya lagi di tengah langkah berikutnya.)

### 9.3 Skrip pemanggil: `localhost` → `127.0.0.1`

Sesudah §9.5 PRIMA hanya mendengarkan di `127.0.0.1`. Di Windows `localhost` bisa
diterjemahkan ke alamat IPv6 `::1` lebih dulu, dan di sana tidak ada yang mendengarkan —
hasilnya `cron.log` penuh `GAGAL … Unable to connect` dan `pulihkan-prima.ps1` mengira
aplikasi mati. Ketiga skrip disamakan (skrip dari `PANDUAN-instalasi-prima.md` versi HTTP
memakai `localhost`; versi HTTPS sudah `127.0.0.1`. Perintah ini aman diulang):

```powershell
foreach ($f in 'D:\APLIKASI\pulihkan-prima.ps1', 'D:\APLIKASI\prima-lanjut.ps1', 'D:\APLIKASI\cron.ps1') {
  (Get-Content $f) -replace 'http://localhost:3000', 'http://127.0.0.1:3000' | Set-Content $f -Encoding ASCII
  Select-String -Path $f -Pattern '3000'
}
```

Setiap skrip harus menampilkan baris ber-`127.0.0.1:3000`, tidak ada yang `localhost`.

### 9.4 `.env.local`

Buka `D:\APLIKASI\prima-web-4\.env.local` di Notepad:

| Baris | Sebelum | Sesudah | Kenapa |
|---|---|---|---|
| `COOKIE_SECURE` | `false` | **hapus barisnya** | cookie sesi jadi `Secure` — hanya dikirim lewat HTTPS |
| `NEXT_PUBLIC_APP_URL` | `http://192.168.1.20:3000` | `https://192.168.1.20` | alamat yang ditulis di email (mis. tombol "Review di Admin Panel" pada pemberitahuan promosi peran) |
| `TRUST_PROXY_HEADERS` | `false` | `true` | IP asli dari Nginx dibaca untuk audit & rem login; tab Status melihat `https`. **Sah hanya** karena §9.5 membuat port 3000 tak terjangkau dari jaringan |

`NEXT_PUBLIC_APP_URL` ditanam ke hasil build, jadi **build ulang wajib**:

```powershell
cd D:\APLIKASI\prima-web-4
npm run build
```

### 9.5 PM2 hanya mendengarkan `127.0.0.1`

Di `D:\APLIKASI\prima.config.js` ubah satu baris:

```js
    args: 'start -H 127.0.0.1 -p 3000',     // dulu: -H 0.0.0.0
```

Ini kuncinya: PRIMA tidak lagi bisa dihubungi langsung dari PC lain, **apa pun** isi
firewall-nya (termasuk aturan "Allow node.js" yang dulu mungkin terbuat otomatis saat
Windows bertanya). Satu-satunya pintu jadi Nginx.

`pm2 restart` tidak membaca ulang `args`, jadi proses lama dibuang lalu dibuat lagi:

```powershell
pm2 delete prima
pm2 start D:\APLIKASI\prima.config.js
pm2 save                                   # WAJIB - kalau lupa, resurrect menghidupkan -H 0.0.0.0 yang lama
D:\APLIKASI\prima-lanjut.ps1               # melepas jeda + memastikan bisa dihubungi
```

### 9.6 Merapikan firewall

Aturan lama untuk port 3000 tidak dibutuhkan lagi. **Dinonaktifkan, bukan dihapus** — supaya
bisa dinyalakan lagi kalau perlu kembali (§13):

```powershell
$lama = Get-NetFirewallPortFilter -Protocol TCP | Where-Object LocalPort -eq 3000 | Get-NetFirewallRule
$lama | Select-Object DisplayName, Enabled, Direction, Action
$lama | Disable-NetFirewallRule
```

MySQL — periksa ia hanya mendengarkan di laptop itu sendiri:

```powershell
Get-NetTCPConnection -LocalPort 3306 -State Listen | Select-Object LocalAddress
```

| `LocalAddress` | Tindakan |
|---|---|
| `127.0.0.1` / `::1` | aman |
| `0.0.0.0` / `::` | MySQL bisa diketuk dari jaringan. Kalau **tidak ada** yang membuka HeidiSQL dari PC lain: Laragon → Menu → MySQL → `my.ini` → di bagian `[mysqld]` isi `bind-address = 127.0.0.1` → Stop All / Start All. Kalau ada yang memakainya dari PC lain, minimal pastikan tidak ada aturan firewall yang mengizinkan 3306: perintah `$lama` di atas dengan `3306` |

### 9.7 (Opsional) Penanda arah untuk alamat lama

Penanda buku `http://192.168.1.20:3000` sekarang berbunyi "tidak bisa dijangkau". Kalau
ingin selama masa peralihan diarahkan otomatis, tambahkan blok ini di dalam `http { … }`
`nginx.conf` (IP **wajib** ditulis: `127.0.0.1:3000` dipegang PRIMA, Nginx hanya boleh
mengambil port 3000 di IP jaringan):

```nginx
    # Peralihan: http://192.168.1.20:3000 -> https://192.168.1.20 . Hapus sesudah semua pindah.
    server {
        listen 192.168.1.20:3000;
        server_name _;
        return 301 https://$host$request_uri;
    }
```

Lalu aktifkan lagi aturan firewall 3000 (`$lama | Enable-NetFirewallRule`) dan terapkan
konfigurasi (§6, bagian "Menerapkan perubahan"). Begitu tidak ada lagi yang memakai alamat
lama: hapus blok itu, nonaktifkan lagi aturannya.

---

## §10 Membuktikan

Kerjakan berurutan; berhenti di langkah pertama yang gagal (§12).

- [ ] Dari PC pemakai: `https://192.168.1.20` → gembok, tanpa peringatan
- [ ] `http://192.168.1.20` → pindah sendiri ke `https://`
- [ ] Dari PC lain, PowerShell: `Test-NetConnection 192.168.1.20 -Port 3000` →
      `TcpTestSucceeded : False` (kecuali §9.7 dipasang)
- [ ] Login → pindah beberapa halaman → **tetap masuk**
- [ ] **Admin Panel → tab Status**: baris **HTTPS / HSTS** = "HTTPS + HSTS", **Cookie sesi** =
      "HTTP-Only + Secure", **Rem login per IP** = "… per IP" — ketiganya hijau
- [ ] **Jejak Audit**: peristiwa login barusan menyebut **IP PC itu** — bukan `unknown`, bukan
      `127.0.0.1`
- [ ] Unggah satu berkas ± 5 MB (gambar LKJIP / bukti BBA) → berhasil
- [ ] Unduh satu Excel, dan **Pratinjau PDF** LKJIP satu dokumen → selesai tanpa `504`
- [ ] Tunggu satu putaran tugas terjadwal → `Get-Content D:\APLIKASI\logs\cron.log -Tail 5`
      berisi `OK`, dan tab **Tugas terjadwal** menyebut JALAN
- [ ] `Get-Content D:\APLIKASI\logs\autostart-terakhir.txt` → `OK` dengan jam terbaru
- [ ] **Restart laptop** → sebelum login: `https://…` dari PC lain menjawab **502** (Nginx
      hidup, PRIMA belum) → sesudah login ± 2 menit: halaman login PRIMA
- [ ] (Pembuktian sertifikat) PC/HP yang **belum** dipasangi sertifikat akar → mendapat
      peringatan. Itu benar: berarti gembok di PC lain memang berasal dari CA kantor

---

## §11 Merawat

### 11.1 Memperbarui sertifikat server (± tiap 2 tahun)

Di laptop yang SAMA (CA-nya harus yang sama — §11.3):

```powershell
cd C:\nginx\ssl
mkcert -cert-file prima.pem -key-file prima-key.pem 192.168.1.20 prima.rsjd.internal localhost 127.0.0.1
certutil -dump C:\nginx\ssl\prima.pem | Select-String 'NotAfter'
C:\nginx\nginx.exe -p C:/nginx/ -t
Stop-Process -Name nginx -Force
Start-ScheduledTask -TaskName 'PRIMA - Nginx'
```

PC & HP pemakai **tidak** perlu apa-apa: mereka memercayai CA-nya, bukan sertifikat
servernya. Catat `NotAfter` baru di kalender.

> Sertifikat yang lewat kedaluwarsa = semua orang mendapat peringatan merah, dan untuk
> alamat bernama (§1.2) **tanpa tombol "lanjutkan"** sama sekali (HSTS). Pengingat kalender
> itu bagian wajib, bukan pelengkap.

Sertifikat akar CA sendiri berlaku 10 tahun.

### 11.2 Perangkat baru / pegawai baru

Pasang `PRIMA-rootCA.crt` (§8). Simpan berkas itu di tempat yang mudah dicari IT, mis.
folder bersama atau flashdisk IT — berkas ini publik, aman disimpan di mana saja.

### 11.3 Cadangan CA — WAJIB

Salin **seluruh** folder `mkcert -CAROOT` (berisi `rootCA.pem` + `rootCA-key.pem`) ke
flashdisk khusus yang disimpan terkunci (lemari IT / brankas), beri label tanggal.

- **Jangan** ke Google Drive PRIMA, WhatsApp, email, atau folder bersama: `rootCA-key.pem`
  di tangan orang lain = ia bisa memalsukan situs apa pun di semua PC kantor (§2).
- Laptop rusak tanpa cadangan ini = buat CA baru (§2–§3) dan **pasang ulang di semua
  perangkat** (§8). Dengan cadangan: pasang mkcert di laptop baru, salin foldernya ke lokasi
  `mkcert -CAROOT` di sana, jalankan `mkcert -install`, lalu §3.

### 11.4 Kalau `rootCA-key.pem` bocor

1. Hapus sertifikat akar lama dari semua PC: `certmgr.msc` (Local Computer:
   `certlm.msc`) → Trusted Root Certification Authorities → cari **mkcert** → hapus; atau
   cabut lewat GPO (§8.2). HP: Setelan → Kredensial tepercaya → Pengguna → hapus.
2. Hapus folder CA lama di laptop server, buat CA baru (§2), sertifikat baru (§3), pasang
   ulang (§8).

### 11.5 IP server berubah / pindah laptop

- Sertifikat baru dengan IP baru (§3, lalu terapkan seperti §11.1).
- `.env.local` → `NEXT_PUBLIC_APP_URL` → `npm run build` → `pm2 restart prima`.
- Blok §9.7 (kalau dipakai) ikut diubah.
- Kabari pemakai alamat barunya.

Tentang HSTS: PRIMA mengirim header `Strict-Transport-Security` (2 tahun, `next.config.ts`).
Peramban **mengabaikannya untuk alamat IP**, tapi mengingatnya untuk alamat bernama —
artinya nama itu tidak bisa lagi dibuka lewat `http://` di peramban tersebut sampai 2 tahun.
Itu yang dikehendaki selama HTTPS dipakai; ia hanya jadi masalah kalau suatu hari ingin
kembali ke HTTP (§13).

---

## §12 Membaca gangguan

| Gejala | Kemungkinan besar | Tindakan |
|---|---|---|
| "Koneksi Anda tidak pribadi" / `NET::ERR_CERT_AUTHORITY_INVALID` | sertifikat akar belum terpasang di perangkat itu, atau peramban belum ditutup-buka | §8 |
| `NET::ERR_CERT_COMMON_NAME_INVALID` | alamat yang diketik tidak tercantum di sertifikat (IP berubah, Wi-Fi vs kabel, salah ketik nama) | §11.5 / §3 dengan alamat itu |
| `NET::ERR_CERT_DATE_INVALID` | sertifikat server kedaluwarsa — atau jam PC itu salah | §11.1; periksa jam & tanggal PC |
| Situs "tidak bisa dijangkau" sama sekali | Nginx mati, firewall 443, atau PC dari jaringan lain (`LocalSubnet`) | `Get-Process nginx`; `nginx-hidup.log`; `C:\nginx\logs\error.log`; §7.1 |
| Nginx tidak mau hidup, `error.log`: `bind() to 0.0.0.0:80 failed (10013)` atau `(10048)` | port 80/443 dipakai program lain (Apache Laragon, IIS) | §4.1 |
| **502 Bad Gateway** | Nginx hidup, PRIMA mati / belum selesai menyala | `pm2 status`; `autostart.log` (panduan instalasi §8.2) |
| **504 Gateway Time-out** saat PDF / impor besar | `proxy_read_timeout` hilang dari konfigurasi | §5 |
| **413 Request Entity Too Large** saat unggah | `client_max_body_size` hilang dari konfigurasi | §5 |
| Login "berhasil" lalu kembali ke halaman login | `X-Forwarded-Proto` tidak diteruskan, atau PC membuka alamat lama lewat §9.7 tanpa dialihkan | §5; pastikan bilah alamat `https://` |
| Tab Status masih menyebut `http` / IP di audit `unknown` | `TRUST_PROXY_HEADERS` belum `true`, atau aplikasi belum dinyalakan ulang sesudah `.env.local` diubah | §9.4 → `pm2 restart prima` |
| IP di audit selalu `127.0.0.1` | baris `X-Real-IP` hilang dari `nginx.conf` | §5 |
| `cron.log`: `GAGAL … Unable to connect` terus-menerus sejak peralihan | skrip masih memakai `localhost` | §9.3 |
| Sesudah restart laptop PRIMA menyala dengan `-H 0.0.0.0` lagi | `pm2 save` terlewat di §9.5 | `pm2 delete prima`, `pm2 start …`, `pm2 save` |
| Tautan di email PRIMA masih `http://…:3000` | `NEXT_PUBLIC_APP_URL` belum diubah, atau belum `npm run build` sesudahnya | §9.4 |
| Tab Status: Cookie sesi "HTTPS tapi tanpa Secure" (merah) | `COOKIE_SECURE=false` masih tertinggal | §9.4 → `pm2 restart prima` |
| HP Android: peringatan hanya di Firefox | sertifikat pengguna belum diizinkan di Firefox | §8.3 |
| iPhone: tetap peringatan walau profil terpasang | Setelan Kepercayaan Sertifikat belum dinyalakan | §8.4 langkah 3 |

---

## §13 Kembali ke HTTP (kalau terpaksa)

Kebalikan §9, dengan urutan yang sama:

1. `D:\APLIKASI\prima-jeda.ps1`
2. `.env.local`: `COOKIE_SECURE=false`, `NEXT_PUBLIC_APP_URL=http://192.168.1.20:3000`,
   `TRUST_PROXY_HEADERS=false` → `npm run build`.
3. `prima.config.js`: `-H 0.0.0.0` → `pm2 delete prima`, `pm2 start …`, `pm2 save`.
4. Firewall: `Get-NetFirewallPortFilter -Protocol TCP | Where-Object LocalPort -eq 3000 | Get-NetFirewallRule | Enable-NetFirewallRule`.
5. `D:\APLIKASI\prima-lanjut.ps1`.
6. Nginx boleh dibiarkan, atau dimatikan: `Disable-ScheduledTask -TaskName 'PRIMA - Nginx'`
   lalu `Stop-Process -Name nginx -Force`.

Skrip ber-`127.0.0.1` (§9.3) tidak perlu dikembalikan — tetap benar untuk kedua cara.

Kalau yang dipakai alamat **bernama** (§1.2), peramban yang sudah pernah membukanya lewat
HTTPS menolak `http://` nama itu selama 2 tahun (HSTS). Pemakai membuka lewat IP, atau
menghapus ingatannya di tiap peramban: Chrome/Edge `chrome://net-internals/#hsts` → *Delete
domain security policies* → isi nama → Delete.

---

## §14 Bukan isi panduan ini: akses dari luar kantor

Nginx + HTTPS **tidak** membuat PRIMA bisa dibuka dari rumah. Laptop server tetap hanya
terlihat di jaringan kantor, dan sertifikat mkcert hanya dipercaya perangkat yang dipasangi
sertifikat akarnya.

Membuka PRIMA ke luar adalah keputusan terpisah dengan akibat keamanan yang jauh lebih besar
(halaman login berhadapan dengan internet, data anggaran & data pribadi pegawai, laptop yang
mati tiap malam). Pilihan dan syaratnya sudah ditimbang di
`docs/konsep/sistem/CONCEPT-akses-luar-kantor.md` (draf, belum diputuskan):

- **Membuka port router ke laptop (*port forwarding*) DITOLAK** — PRIMA telanjang di internet.
- Yang diusulkan: laporan lewat Google Drive untuk yang cukup melihat, ditambah jaringan
  pribadi (Tailscale) untuk segelintir orang yang perlu mengisi; Cloudflare Tunnel hanya bila
  pemakai luarnya banyak.
- Itu butuh perubahan kode PRIMA lebih dulu (izin "boleh dari luar kantor" per akun, audit
  per jalur, sakelar darurat) dan persetujuan IT/manajemen.

HTTPS di LAN ini justru langkah pertama yang dibutuhkan pilihan-pilihan itu: cookie `Secure`
dan IP klien yang bisa dipercaya sudah beres di sini.
