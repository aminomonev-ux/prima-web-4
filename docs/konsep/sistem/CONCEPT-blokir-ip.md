# Konsep — Blokir IP otomatis, IP perangkat, dan temuan audit keamanan (2026-12-20)

Status: **terpasang sebagian (2026-12-21)** — kode `56e6bcf` sudah ditarik ke server, migrasi
`ip_blokir` sudah dijalankan, dan `TRUST_PROXY_HEADERS="true"` sudah disetel; build/restart dan
uji lapangan belum dikonfirmasi.
Migrasi: `docs/migrations/migration-blokir-ip.sql` — **WAJIB dijalankan sebelum kode dipasang**.
Uji regresi: `npx tsx scripts/test-blokir-ip.mts` (16 lulus, tanpa DB).

Dokumen ini adalah catatan lengkap untuk agen berikutnya: apa yang ditemukan, buktinya, apa yang diubah, batasannya,
dan apa yang belum dikerjakan.

---

## 1. Latar belakang

PRIMA dipasang mandiri di laptop rumah (Ubuntu, PM2 bind `127.0.0.1:3000`, diakses lewat Cloudflare Tunnel
`prima-lenovo` → `https://prima-rsjd.com`), lalu akan dipindah ke LAN kantor. Permintaan pemilik: review keamanan,
blokir otomatis serangan secara nyata (real-time), pemberitahuan ke Super Admin, dan alamat IP tiap perangkat yang
login diketahui.

Fondasi yang SUDAH ada sebelum perubahan ini (jangan dibuat ulang):
- Pusat Kendali: tab **Insiden** (dugaan Penjaga), **Jejak Audit**, **Sesi Aktif**, **Status Keamanan**.
- `audit_log` bertipe, `penjaga_insiden`, aturan Penjaga A1–A8 (`lib/admin/penjaga-aturan.ts`), cron
  `/api/cron/penjaga` tiap 2 menit, notifikasi `PENJAGA_INSIDEN` ke `__SUPER_ADMIN__`.
- Kunci akun 5× salah sandi (`users.locked_until`), rem login per-IP dan per-user (`lib/security/ratelimit.ts`),
  sesi di `user_sessions` (sudah punya kolom `ip_address` dan `user_agent`), `getSession()` memeriksa pencabutan sesi.
- Penjaga fase 1 hanya **melaporkan**, tidak pernah memblokir (keputusan konsep lama: mesin mengusulkan, manusia
  memutuskan).

## 2. Temuan (security review) dan perbaikannya

### T-1 — Alamat IP semua perangkat terbaca `'unknown'` (Tinggi) — DIPERBAIKI

**Bukti.**
- `lib/security/ratelimit.ts`: `getClientIp()` memulangkan `'unknown'` bila `TRUST_PROXY_HEADERS !== 'true'`.
  Header yang dibaca hanya `x-real-ip` dan `x-forwarded-for`.
- Cloudflare Tunnel mengirim IP asli di `Cf-Connecting-Ip` (dan menimpanya sehingga klien tidak bisa memalsukan lewat
  tunnel). Header itu tidak pernah dibaca.
- Konsekuensi berantai: `user_sessions.ip_address`, `audit_log.ip_address`, rem `login-ip:` dan ember per-IP lain
  semuanya berisi `'unknown'` atau berbagi satu ember untuk seluruh kantor. "IP tiap perangkat diketahui" tidak
  terpenuhi sama sekali.

**Perbaikan.**
- `lib/security/ratelimit.ts`: tambah `getClientIpFromHeaders(headers: Headers)` dengan urutan
  `cf-connecting-ip` → `x-real-ip` → `x-forwarded-for` paling kanan (entry yang ditambahkan proxy terdekat).
  Tiap nilai dipotong di koma pertama, maksimal 45 karakter; nilai kosong/kepanjangan dilewati. `getClientIp(req)`
  kini hanya memanggil fungsi itu.
- Syarat keamanan tetap: header hanya dipercaya bila `TRUST_PROXY_HEADERS=true`, dan itu **sah hanya** bila proxy
  (cloudflared atau Nginx) berdiri di depan serta port 3000 hanya didengarkan di `127.0.0.1`/tertutup dari jaringan.
  Bila akses langsung ke port 3000 dari LAN, `TRUST_PROXY_HEADERS` wajib `false` (kembali `unknown`; kunci akun tetap
  jalan). `percayaProxy()` membaca env saat dipanggil supaya bisa diuji tanpa restart.
- `.env.example` diperbarui: menjelaskan urutan header dan syarat Cloudflare Tunnel.
- `lib/security/auth.ts`: `getSession()` kini juga menolak sesi dari IP yang sedang diblokir (lihat T-3). Karena
  `getClientIpFromHeaders` dipakai di sana lewat `headers()` Next, IP berlaku untuk semua route ber-sesi, bukan cuma
  login. Kegagalan membaca daftar blokir (DB sibuk / tabel belum ada) **fail-open** — migrasi yang tertunda tidak boleh
  mengunci semua orang.

### T-2 — Percobaan login dengan username tak dikenal tidak pernah diaudit (Sedang) — DIPERBAIKI

**Bukti.** `app/api/auth/login/route.ts`, cabang `if (!users.length)`: hanya menjalankan `verifyPassword` dengan
`DUMMY_HASH` lalu membalas 401 tanpa `writeAuditLog`. Penjaga A1a/A1b dan hitungan kegagalan per-IP tidak pernah
melihat percobaan semacam ini, padahal ini bentuk paling umum brute force/credential stuffing.

**Perbaikan.** Cabang itu kini menulis `LOGIN_FAILED` dengan `username` yang dicoba (detail `Username tidak dikenal`)
lalu memanggil pemeriksaan ambang blokir otomatis.

### T-3 — Tidak ada blokir otomatis saat brute force terjadi (Sedang) — FITUR BARU

**Bukti.** Penjaga hanya membaca `audit_log` tiap 2 menit lewat cron dan mencatat dugaan di `penjaga_insiden`; tidak
ada tabel/kode blokir IP, tidak ada penolakan sebelum bcrypt di login, dan tidak ada penolakan untuk sesi yang sudah
terlanjur hidup dari IP penyerang.

**Perbaikan (lihat §3).**

### T-3b — Risiko satu IP publik bersama & lonceng tidak terlihat (ketemu saat review kedua) — DIPERBAIKI

- **Satu IP publik untuk seluruh kantor.** Lewat Cloudflare Tunnel semua perangkat di kantor bisa tampil dengan IP
  publik yang sama; blokir otomatis satu penyerang bisa mengunci seluruh kantor termasuk Super Admin. Penanganan:
  `blokir_ip_atur.dikecualikan` (daftar IP/CIDR IPv4) dan **IP yang sedang punya sesi aktif SUPER_ADMIN tidak pernah
  diblokir** (`alasanTidakBolehDiblokir` dipakai jalur otomatis, sapu cron, dan blokir manual). Berlaku juga untuk
  blokir manual lewat API (ditolak dengan pesan yang menyebut sebabnya).
- **Lonceng notifikasi hanya ada di halaman Usulan** (polling 30 detik, berhenti saat tab tersembunyi). Super Admin
  di halaman lain tidak pernah melihat notifikasi `IP_DIBLOKIR`. Ditambah `components/ui/LoncengKeamanan.tsx` yang
  dipasang global di layout dashboard khusus `SUPER_ADMIN`: polling 10 detik, bangun saat tab kembali aktif, toast
  untuk notifikasi keamanan baru (`IP_DIBLOKIR`, `PENJAGA_INSIDEN`, `BRUTE_FORCE`), panel daftar + tandai dibaca.
- **Banjir audit_log.** Percobaan berulang dari IP terblokir dulu menulis satu baris `LOGIN_BLOCKED` tiap permintaan.
  Kini ditahan `buatPenahanLog(5 menit)` per IP (`app/api/auth/login/route.ts`). Notifikasi blokir otomatis tetap
  hanya saat baris blokir baru lahir (`baru === true`); perpanjangan tidak membunyikan notifikasi lagi.
- **Perpanjangan balapan & logika berbelit.** `blokirIp` kini berjalan dalam `withTransaction` dengan kunci
  `acquireBludLock(tx, 'ip_blokir', ip)` + `SELECT … FOR UPDATE`, lalu menghitung tenggat di JS (permanen menang,
  selain itu `max(tenggat lama, baru)`), jadi tidak ada dua baris aktif dan tidak ada `CASE` SQL berbelit.
- **Uji MySQL sungguhan**: `scripts/test-blokir-ip-db.mts` (dijalankan dengan `--env-file=.env.local`) menguji ambang →
  blokir → login 403 lewat route asli + header `Cf-Connecting-IP`, batas log, perpanjangan, pencabutan, `unknown`/
  loopback, daftar pengecualian, dan pengecualian sesi aktif Super Admin; membersihkan data uji `203.0.113.x` persis.
- **Bentuk IPv6 diseragamkan.** `rapikanIp` (`blokir-ip.ts`) membuang spasi, mengecilkan huruf, dan melepas pemetaan
  IPv4 `::ffff:`. Dipakai di `getClientIpFromHeaders` (sehingga `audit_log`, `user_sessions`, `ip_blokir` menyimpan
  bentuk yang sama), `ipDiblokir`, `blokirIp`, `alasanTakBisaDiblokir`, `ipDikecualikan`, dan route blokir manual.
  `::ffff:1.2.3.4` dan `1.2.3.4` tidak lagi dianggap dua IP berbeda.
- **Cek pengecualian di dalam transaksi.** `blokirIp` memanggil `alasanTidakBolehDiblokir(bersih, tx)` sesudah
  `acquireBludLock`, memakai `tx` yang sama (`bacaAturBlokir` dan `punyaSesiSuperAdminAktif` menerima `Penanya` — L69).
  Penolakan dilempar sebagai `BlokirDitolakError`: route manual membalas 400 dengan pesannya, jalur otomatis & sapu
  melewati IP itu tanpa menghentikan putaran.

### T-4 — Batasan yang sengaja dibiarkan (bukan bug, catat untuk agen berikutnya)

- `proxy.ts` berjalan di Edge Runtime dan tidak bisa mengakses MySQL, jadi blokir **tidak** ditegakkan di middleware.
  Yang ditegakkan: `POST /api/auth/login` (sebelum bcrypt) dan `getSession()` (semua route ber-sesi). Halaman publik
  (`/login`, `/reset-password`, route auth lain) hanya menolak di route-nya masing-masing — lihat §6.
- Jalur kunci akun (`newAttempts >= MAX_LOGIN_ATTEMPTS`) menulis `ACCOUNT_LOCKED` lalu langsung membalas 429 tanpa
  memanggil `blokirBilaMelewatiAmbang`. Akibatnya blokir IP otomatis tidak terpicu tepat pada attempt yang mengunci
  akun; ia terpicu pada kegagalan berikutnya dari IP itu, atau oleh sapu cron Penjaga. Ini batasan yang diketahui,
  bukan kelalaian yang tersembunyi.

## 3. Rancangan blokir IP

### 3.1 Data

Tabel `ip_blokir` (`docs/migrations/migration-blokir-ip.sql` + `docs/schema-mysql.sql`):

| Kolom | Arti |
|---|---|
| `id` | primary key |
| `ip` VARCHAR(45) | IPv4/IPv6, divalidasi `alasanTakBisaDiblokir` |
| `alasan` VARCHAR(255) | mis. "12 gagal login dalam 10 menit" atau alasan manual SA |
| `sumber` ENUM('OTOMATIS','MANUAL') | asal blokir |
| `sampai` DATETIME NULL | NULL = sampai dicabut; blokir sementara berakhir sendiri |
| `oleh` VARCHAR(50) NULL | username SA atau `SISTEM` |
| `dicabut_pada`, `dicabut_oleh` | jejak pencabutan; baris tidak pernah dihapus |

Indeks: `(ip, dicabut_pada, sampai)` untuk pencarian blokir aktif, `(created_at)` untuk daftar.

### 3.2 Aturan murni — `lib/security/blokir-ip.ts`

- `BLOKIR_BAWAAN = { aktif: true, ambangGagal: 10, jendelaMenit: 10, lamaBlokirMenit: 30 }`.
  Ambang bisa ditimpa lewat `app_config` kunci `blokir_ip_atur` (JSON, `PolaBlokirSchema` Zod). Nilai rusak/absen →
  kembali ke bawaan (`bacaPolaBlokir`). Karena repo publik, angka bawaan tidak dijanjikan rahasia.
- `rapikanIp(ip)`: bentuk baku — trim, huruf kecil, lepas `::ffff:` di depan IPv4 (bukan IPv6 asli).
- `ipSah(ip)`: validasi bentuk IPv4/IPv6 sederhana (maks 45 huruf).
- `alasanTakBisaDiblokir(ip)`: menolak `unknown`/kosong, IP tidak sah, loopback (`127.*`, `::1`, `::ffff:127.*`).
  Tidak menolak IP LAN privat — perangkat kantor yang brute force memang harus bisa diblokir.
- `BlokirDitolakError`: galat penolakan aturan pengecualian (dibedakan route dari galat DB).
- `menitTersisa`, `kalimatBlokir` untuk tampilan/jurnal.

### 3.3 Lapisan data — `lib/security/blokir-data.ts`

- **Cache 15 detik** (`Map<ip, sampaiMs|null>`) berisi blokir aktif; `invalidasi()` dipanggil tiap kali blokir
  ditulis/dicabut. Tabel belum ada → dianggap tidak ada blokir (aplikasi tetap jalan sebelum migrasi).
- `ipDiblokir(ip)` → `{diblokir, sampai, sisaMenit}`. `unknown` selalu lolos.
- `blokirIp(ip, {alasan, sumber, lamaMenit, oleh})`: bila ada baris aktif untuk IP itu, **memperpanjang** ke tenggat
  terjauh (permanen `sampai IS NULL` menang atas sementara; `GREATEST` untuk sesama sementara) serta mengganti alasan,
  `sumber`, dan `oleh` (panel mencerminkan penulis terakhir);
  bila tidak ada, `INSERT` baru (`baru: true`) memakai `tx` (`insertId`). Sebelum membaca/menulis, pengecualian
  (`dikecualikan` + sesi aktif SA) diperiksa ulang di dalam transaksi yang sama; ditolak → `BlokirDitolakError`.
- `cabutBlokir(id, oleh)` mengisi `dicabut_pada = NOW()`, `dicabut_oleh`; mengembalikan IP atau `null`.
- `daftarBlokir(batas = 100)` untuk panel.
- `gagalDariIp(ip, jendelaMenit)`: `COUNT(*)` `audit_log` dengan `ip_address = ip`, `event_type IN
  ('LOGIN_FAILED','LOGIN_BLOCKED','ACCOUNT_LOCKED')`, `created_at >= NOW() - INTERVAL <sqlInt(jendela)> MINUTE`.
- `blokirBilaMelewatiAmbang(ip)`: dipanggil login tepat setelah satu kegagalan. Bila jumlah ≥ `ambangGagal` dan aturan
  `aktif`, blokir `lamaBlokirMenit` dengan alasan "<n> gagal login dalam <m> menit". Saat baris baru lahir, `catatBlokirBaru` menulis
  audit `IP_DIBLOKIR` lewat `writeAuditLogSistem` (username `SISTEM`, IP terlapor = IP yang diblokir) **dan** notifikasi
  `addNotif(NOTIF_SUPER_ADMIN, 'SUPER_ADMIN', 'IP_DIBLOKIR', ...)`; perpanjangan tidak mengulang keduanya.
- `jalankanSapuBlokir()`: jaring kedua dari cron Penjaga — `GROUP BY ip_address HAVING COUNT(*) >= ambang` atas
  jendela yang sama, lalu blokir tiap IP yang sah (baris baru memakai `catatBlokirBaru`, jadi ikut tercatat di audit dan
  notifikasi). Tanpa ini, kegagalan yang hanya tercatat lewat jalur lain (atau tepat pada attempt yang mengunci akun)
  lolos sampai percobaan berikutnya.

### 3.4 Penegakan

- **`POST /api/auth/login`** (`app/api/auth/login/route.ts`): sesudah `getClientIp(req)`, sebelum rem laju & bcrypt:
  `ipDiblokir(ip)` → 403 `{ ok:false, message }` (menyebut sisa menit bila sementara) + header `Retry-After`
  (`sisaMenit * 60`), audit `LOGIN_BLOCKED` detail `IP diblokir (<ip>)`.
  `blokirBilaMelewatiAmbang(ip)` dipanggil di lima titik kegagalan: burst-rate-limited, rate-limited per-user,
  username tidak dikenal (baru, T-2), status akun ditutup, dan sandi salah.
- **`getSession()`** (`lib/security/auth.ts`): setelah verifikasi token, baca IP dari `headers()` lewat
  `getClientIpFromHeaders`, lalu `ipDiblokir`. Bila diblokir: `buangCookieSesi` + `return null`. Dibungkus try/catch
  fail-open (kegagalan DB tidak mengunci semua orang).
- **Cron `/api/cron/penjaga`**: urutan `terapkanPembekuan` → `jalankanPenjaga` → `jalankanSapuBlokir`; jawaban
  menambah field `blokir: { diblokir: number }`. Tetap bisa dipanggil walau pemeliharaan aktif (sudah begitu).

### 3.5 Jejak audit, retensi, dan golongan pantau

- Jenis baru di `AuditEventType` (`lib/security/auditlog.ts`): `IP_DIBLOKIR` dan `IP_BLOKIR_DICABUT`. Blokir manual
  (route) dan blokir otomatis baru (`writeAuditLogSistem`, username `SISTEM`) sama-sama menulis `IP_DIBLOKIR`; perpanjangan
  tidak menulis baris audit baru.
- `lib/security/pantau-audit.ts`: keduanya bergolongan `PENJAGA`. Aturan Penjaga A8 hanya membaca baris
  `PENJAGA_ATURAN_UBAH` yang berpenanda `[MELONGGARKAN: …]`, jadi jenis ini tidak memicu dugaan palsu.
- `lib/security/retensi-audit.ts`: keduanya kelas `PANJANG` (5 tahun) — keputusan wewenang keamanan, sejajar
  `PENJAGA_ATURAN_UBAH`.
- `lib/security/jenis-audit.ts`: awalan `IP_DIBLOKIR` dan `IP_BLOKIR_` → modul `SISTEM` (filter Jejak Audit).

### 3.6 API & panel Admin

- `app/api/admin/ip-blokir/route.ts`, khusus `SUPER_ADMIN`, rate limit 20/60 detik per akun:
  - `GET` → `{ ok, data: BarisBlokir[], bawaan }`
  - `POST` `{ ip, alasan (min 4 huruf), lamaMenit (1–43200 atau null = sampai dicabut, bawaan 60) }` → IP dirapikan,
    validasi `alasanTakBisaDiblokir`, menolak memblokir IP pemanggil sendiri, `blokirIp(... sumber MANUAL ...)`, audit
    `IP_DIBLOKIR`. Penolakan pengecualian dari dalam transaksi dijawab 400 dengan pesannya (`BlokirDitolakError`).
  - `DELETE ?id=` → `cabutBlokir`, audit `IP_BLOKIR_DICABUT`, 404 bila sudah dicabut.
  - Tabel belum ada → 503 dengan kalimat yang menyebut `docs/migrations/migration-blokir-ip.sql`.
- `app/(dashboard)/admin/_panels/BlokirIpPanel.tsx`, dipasang di `TabInsiden` tepat di bawah `KartuLogin`: tabel
  blokir (IP, alasan, sumber·oleh, berakhir, status DIBLOKIR/DICABUT/KEDALUWARSA), form blokir manual
  (PrimaButton `variant="danger"`), tombol CABUT dengan `confirmDialog` (menyebut nama IP + sumber + alasan).
  Memakai kelas `ap-*` yang sudah ada; tanpa warna/komponen baru. Galat muat (mis. 503 tabel belum dimigrasi) tampil
  sebagai pesan di panel, bukan disamarkan seolah daftar kosong.
- Tab Sesi Aktif dan rincian Insiden sudah menampilkan `ip_address` — begitu T-1 aktif, kolom itu terisi IP asli.

## 4. Daftar berkas

Baru:
- `lib/security/blokir-ip.ts` — aturan murni (Zod, validasi IP, ambang bawaan, kalimat).
- `lib/security/blokir-data.ts` — cache, blokir/cabut, hitung ambang, sapu, notifikasi.
- `app/api/admin/ip-blokir/route.ts` — API kelola blokir.
- `app/(dashboard)/admin/_panels/BlokirIpPanel.tsx` — panel di tab Insiden.
- `docs/migrations/migration-blokir-ip.sql`, `docs/konsep/sistem/CONCEPT-blokir-ip.md`.
- `scripts/test-blokir-ip.mts` — uji murni + pembacaan IP + pemeriksaan statis urutan cek di transaksi (16 kasus).

Diubah:
- `lib/security/ratelimit.ts` — `getClientIpFromHeaders` + `cf-connecting-ip`.
- `lib/security/auth.ts` — penolakan sesi dari IP terblokir (fail-open).
- `app/api/auth/login/route.ts` — cek blokir sebelum bcrypt, audit username tak dikenal, pemicu ambang di 5 jalur gagal.
- `app/api/cron/penjaga/route.ts` — sapu blokir ikut tiap putaran.
- `lib/security/auditlog.ts`, `pantau-audit.ts`, `retensi-audit.ts`, `jenis-audit.ts` — dua jenis audit baru.
- `app/(dashboard)/admin/_panels/TabInsiden.tsx` — memasang `BlokirIpPanel`.
- `docs/schema-mysql.sql` — tabel `ip_blokir`.
- `.env.example` — komentar `TRUST_PROXY_HEADERS` untuk Cloudflare Tunnel.

Tidak disentuh (sengaja): `proxy.ts` (Edge, tanpa DB), `penjaga_aturan`/`penjaga-data.ts` (aturan A1–A8 tetap;
blokir IP berjalan di sampingnya), `next.config.ts`.

## 5. Verifikasi yang sudah dijalankan

- `npx tsc --noEmit` — lolos.
- `npx eslint` pada semua berkas yang disentuh — 0 galat, 0 peringatan.
- `npx tsx scripts/test-blokir-ip.mts` — 16/16 lulus: header ditolak tanpa trust, `cf-connecting-ip` didahulukan,
  `x-real-ip`, XFF paling kanan, header kepanjangan dilewati, `rapikanIp` & header `::ffff:` dirapikan, validasi
  IPv4/IPv6, penolakan `unknown`/loopback, pola blokir bawaan/rusak/sah, sisa menit & batas panjang kalimat,
  pemeriksaan statis bahwa `blokirIp` mengecek pengecualian di dalam transaksi dengan `tx`, menulis audit blokir otomatis,
  memperbarui sumber/oleh saat perpanjangan, dan migrasi memakai `IF NOT EXISTS`.
- Perbaikan B & C (normalisasi IPv6, cek pengecualian di dalam transaksi): `npx tsc --noEmit` dan `eslint` berkas
  terkait lolos; `scripts/test-blokir-ip-db.mts` ditambah kasus F3 (tolak langsung IP dikecualikan), G2b (tolak langsung
  IP dengan sesi SA aktif), dan I1–I2 (bentuk `::ffff:` disimpan sebagai IPv4 biasa) — belum dijalankan tanpa MySQL.
- Perbaikan review lanjutan: migrasi `CREATE TABLE IF NOT EXISTS`, audit blokir otomatis (`writeAuditLogSistem`),
  `sumber`/`oleh` ikut diperbarui saat perpanjangan, dan pesan galat panel. `test-blokir-ip-db.mts` ditambah A5 (audit
  otomatis), C3b (`sumber`/`oleh` saat perpanjangan), C5b (audit tidak berulang saat perpanjangan) — belum dijalankan
  tanpa MySQL. `npx tsc --noEmit`, `eslint`, dan `test-blokir-ip.mts` (16 lulus) lolos.
- `npm run check:killswitch`, `check:sql`, `check:tanggal`, `check:tooltip`, `check:tokens` — lolos.
- `npx tsx scripts/test-retensi-audit.mts` — 49 lulus.

## 6. Belum dikerjakan / langkah lanjutan

1. **Pemasangan di server (2026-12-21)**: commit `56e6bcf` sudah di-push dan ditarik ke server,
   `docs/migrations/migration-blokir-ip.sql` sudah dijalankan (`ip_blokir` ada), dan
   `TRUST_PROXY_HEADERS="true"` sudah disetel di `.env.local` (sah: bind `127.0.0.1:3000` +
   Cloudflare Tunnel). **Belum dikonfirmasi**: build selesai, `pm2 restart prima`, dan uji DB
   `npx tsx --env-file=.env.local scripts/test-blokir-ip-db.mts`.
2. **Uji lapangan belum**: belum dicoba login gagal 10× dari satu IP untuk melihat 403, notifikasi, dan baris di
   panel; panel `BlokirIpPanel` belum dilihat di peramban; `getSession` belum diuji dengan IP terblokir.
3. **Tidak dicakup**: blokir di firewall OS/Nginx (mis. `limit_req`, UFW otomatis dari daftar `ip_blokir`). Route
   auth publik lain sudah tertutup tanpa perubahan: `forgot-password`, `reset-password`, `register`,
   `resend-verification`, `verify-email` mengembalikan 410 (edisi intranet), sedangkan `promotion/submit` wajib sesi
   sehingga sudah ditolak `getSession()` saat IP terblokir.
4. **Ambang & daftar dikecualikan lewat panel**: saat ini `app_config.blokir_ip_atur` (`{aktif, ambangGagal,
   jendelaMenit, lamaBlokirMenit, dikecualikan}`) hanya bisa diubah lewat SQL/konfigurasi, belum ada layar
   pengaturannya di panel Insiden (bila ditambah, ikuti pola `PENJAGA_ATURAN_UBAH` agar perubahan tercatat).
   Isi `dikecualikan` dengan IP/CIDR publik kantor bila perlu.
5. **Saat pindah ke LAN kantor**: pertahankan proxy (cloudflared atau Nginx di laptop sendiri) di depan aplikasi
   supaya `TRUST_PROXY_HEADERS=true` tetap sah. Tanpa proxy, set kembali `false` — IP kembali `unknown` dan blokir
   per-IP otomatis tidak berjalan (kunci akun per pengguna tetap berjalan).
6. **Uji MySQL di server** belum dijalankan; migrasi `migration-blokir-ip.sql` sudah masuk ke DB
   server. Jalankan `npx tsx --env-file=.env.local scripts/test-blokir-ip-db.mts` sesudah build +
   `pm2 restart prima`.
   Berkas ini kini juga menguji F3, G2b, dan I1–I2 (cek pengecualian di dalam transaksi & normalisasi `::ffff:`).
