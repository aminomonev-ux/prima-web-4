# Konsep — Gerbang passphrase Super Admin & menu IP Server (2026-12-22)

Status: **terpasang di kode, migrasi belum dijalankan di server**.
Migrasi: `docs/migrations/migration-admin-passphrase.sql` — **WAJIB dijalankan di server sebelum kode dipasang**.
Uji regresi: `npx tsx scripts/test-admin-passphrase.mts` (tanpa DB).

## 1. Latar belakang

1. Admin Panel (`/admin`) hanya untuk SUPER_ADMIN dan selama ini cukup dengan sesi login. Sesi yang
   tertinggal di perangkat terbuka bisa langsung membuka seluruh Pusat Kendali. Pemilik meminta pintu
   kedua: passphrase per akun Super Admin yang diminta saat membuka Admin Panel.
2. Server rumah (`prima-server`) memakai IP publik dinamis. Pemilik meminta satu menu di Admin Panel
   untuk melihat IP publik server, tombol **Cek IP** untuk memeriksa apakah berubah, dan catatan
   perubahannya. Menu ini hanya informasi — tidak mengubah daftar pengecualian blokir IP.

## 2. Gerbang passphrase Super Admin

### 2.1 Aturan (MURNI — `lib/security/admin-passphrase.ts`)
- Passphrase per akun Super Admin, disimpan sebagai hash bcrypt (cost 12) di tabel `admin_passphrase`
  (`user_id` PK, `hash`, `gagal`, `beku_ke`, `kunci_sampai`, `created_at`, `updated_at`).
- Panjang 12–128 karakter, wajib memuat huruf dan angka.
- Server mencocokkan passphrase di dalam `withTransaction` dengan `SELECT … FOR UPDATE` (atomik, L55/L69).
- **Salah 5× → beku 15 menit.** Sesudah beku lewat, 5× salah lagi → beku 30 menit, berlipat dua
  (60, 120, …) sampai **maksimal 24 jam**. Beku diperiksa SEBELUM bcrypt; percobaan saat beku ditolak
  tanpa menambah hitungan. Passphrase benar mengatur ulang `gagal=0`, `beku_ke=0`, `kunci_sampai=NULL`.
- Cookie buka-kunci: `prima_admin_unlock`, JWT HS256 (secret `JWT_SECRET` yang sama), terikat
  `userId` + `sessionId`, umur 15 menit **sliding** — proxy menerbitkan ulang cookie tiap permintaan
  panel yang sah, jadi 15 menit dihitung sejak terakhir dipakai. `httpOnly`, `sameSite=lax`,
  `secure` mengikuti `COOKIE_SECURE`/`NODE_ENV` seperti cookie sesi. Kuncinya diturunkan dari
  `JWT_SECRET` dengan pemisah domain (`prima-admin-unlock:`), dan verifikasi token sesi menolak klaim
  `jenis: 'admin-unlock'` — token buka-kunci tidak pernah sah sebagai token sesi atau sebaliknya.
  Logout menghapus cookie buka-kunci sekaligus cookie sesi.
- Belum ada passphrase: akun Super Admin membuatnya sendiri di layar gerbang `/admin`. Ganti passphrase
  lewat Admin Panel → Akun & Akses → **Passphrase Admin** (wajib passphrase sekarang).
- Lupa passphrase: reset dari server dengan `node scripts/reset-passphrase-admin.mjs [username]`
  (menghapus baris `admin_passphrase` + audit), lalu buat passphrase baru di `/admin`.

### 2.2 Penegakan
- **`proxy.ts` (Edge)** — untuk `session.role === 'SUPER_ADMIN'` pada `/admin` dan `/api/admin/*`:
  - halaman `/admin` tanpa cookie sah dibiarkan lewat; `app/(dashboard)/admin/page.tsx` memeriksa
    `sudahBukaAdmin(session)` dan menggambar `GerbangAdmin` bila belum terbuka;
  - API panel tanpa cookie sah ditolak `403 { code: 'ADMIN_TERKUNCI' }` sebelum handler jalan;
  - API baca di luar panel dikecualikan: `/api/admin/app-status` (GET — menu & kill-switch) dan
    `/api/admin/role-quota-stats` (GET), serta endpoint gerbang `/api/admin/buka-kunci` dan
    `/api/admin/passphrase`. `/api/admin/users` **tidak** dikecualikan: ADMIN tetap bebas memakai Kelola
    User Usulan (gerbang hanya untuk SUPER_ADMIN), sedangkan SUPER_ADMIN yang membukanya di luar Admin
    Panel diminta passphrase inline di `KelolaUserPanel` (`POST /api/admin/buka-kunci`) dan bisa membuka
    `/admin` bila passphrase belum dibuat. Subpath lain (mis. `/api/admin/users/[id]/…`) tetap ditolak.
  - Subpath halaman `/admin/...` tanpa cookie dialihkan ke `/admin` (hanya `/admin` yang menggambar gerbang).
- **`lib/shared/api.ts`** — respons `ADMIN_TERKUNCI` hanya memuat ulang bila sedang di `/admin`; di luar
  panel pemanggil menampilkan gerbangnya sendiri (Kelola User).
- Route:
  - `POST /api/admin/buka-kunci` `{passphrase}` → verifikasi, set cookie, audit `ADMIN_BUKA_KUNCI`.
  - `POST /api/admin/passphrase` `{mode:'buat'|'ganti', baru, lama?}` → buat/ganti, audit
    `ADMIN_PASSPHRASE_SET`, set cookie.
  - Gagal salah/dibekukan dibalas seragam oleh `lib/security/admin-gerbang-http.ts` + audit
    `ADMIN_PASSPHRASE_DITOLAK` / `ADMIN_PASSPHRASE_DIKUNCI`.
- Rate limit per akun: buka-kunci 12/60 dtk, passphrase 10/60 dtk, cek IP 10/60 dtk.
- Audit baru (semuanya ber-retensi PENDEK, modul MASUK kecuali `IP_SERVER_*` → SISTEM):
  `ADMIN_PASSPHRASE_SET`, `ADMIN_BUKA_KUNCI`, `ADMIN_PASSPHRASE_DITOLAK` (golongan pantau LOGIN_GAGAL,
  ikut aturan Penjaga A1a), `ADMIN_PASSPHRASE_DIKUNCI`, `IP_SERVER_BERUBAH`.
- Migrasi terdaftar di `MIGRASI_WAJIB` (`lib/admin/migrasi-wajib.ts`) sehingga Pusat Kendali → Pemeriksaan
  mengingatkan selama tabel belum ada. Halaman gerbang juga menampilkan pesan bila tabel belum ada.

## 3. Menu IP Server (Admin Panel → Aplikasi & Sistem → IP Server)

- Aturan murni `lib/admin/ip-server.ts`: `parseIpDariTrace` membaca baris `ip=` dari jawaban
  `https://www.cloudflare.com/cdn-cgi/trace` (layanan luar; server di belakang NAT), `rapikanIp`+`ipSah`
  dari modul blokir IP memvalidasi bentuknya. Catatan disimpan di `app_config` kunci `ip_server_publik`
  berbentuk JSON `{ip, dicek_pada, berubah_pada, oleh, riwayat:[{ip,pada,oleh}]}` (riwayat maksimal 20).
- Lapisan data `lib/admin/ip-server-data.ts`: baca `app_config`; `perbaruiIpServer` dalam transaksi
  (`INSERT IGNORE` baris kunci → `SELECT … FOR UPDATE` → `UPDATE`, L69); `ambilIpPublikInternet` memanggil
  layanan luar dengan batas waktu 8 detik.
- API `/api/admin/ip-server` (SUPER_ADMIN, di belakang gerbang passphrase):
  - `GET` → catatan tersimpan + URL sumber.
  - `POST {passphrase}` → verifikasi passphrase **setiap kali Cek IP** (penghitung salah/beku sama dengan
    gerbang), panggil layanan luar, simpan hasil. Bila IP berbeda dari catatan, tulis audit
    `IP_SERVER_BERUBAH` (`lama → baru`). Bila sama, hanya `dicek_pada` yang maju.
- Panel `app/(dashboard)/admin/_panels/IpServerPanel.tsx`: IP besar, terakhir dicek/berubah/oleh, form
  passphrase + tombol **CEK IP**, tabel riwayat. Hanya manual — tidak ada cron (keputusan pemilik).
- Catatan: menu ini **tidak** mengubah `blokir_ip_atur.dikecualikan` atau izin lain.

## 4. Daftar berkas

Baru:
- `lib/security/admin-passphrase.ts` (MURNI), `lib/security/admin-passphrase-data.ts` (DB),
  `lib/security/admin-unlock-token.ts` (edge-safe), `lib/security/admin-unlock-server.ts`,
  `lib/security/admin-gerbang-http.ts`.
- `lib/admin/ip-server.ts` (MURNI), `lib/admin/ip-server-data.ts`.
- `app/api/admin/buka-kunci/route.ts`, `app/api/admin/passphrase/route.ts`, `app/api/admin/ip-server/route.ts`.
- `app/(dashboard)/admin/gerbang-admin.tsx`, `app/(dashboard)/admin/_panels/IpServerPanel.tsx`,
  `app/(dashboard)/admin/_panels/PassphrasePanel.tsx`.
- `docs/migrations/migration-admin-passphrase.sql`, `scripts/reset-passphrase-admin.mjs`,
  `scripts/test-admin-passphrase.mts`, dokumen ini.

Diubah:
- `proxy.ts`, `app/(dashboard)/admin/page.tsx`, `app/(dashboard)/admin/admin-client.tsx`, `lib/shared/api.ts`.
- `lib/shared/hooks.ts` (error + code dari `usePaginatedList`), `app/(dashboard)/usulan-kebutuhan/_panels/KelolaUserPanel.tsx`,
  `app/(dashboard)/usulan-kebutuhan/usulan-client.tsx` (gerbang passphrase SA inline di Kelola User),
  `app/api/auth/logout/route.ts` (hapus cookie buka-kunci), `lib/security/auth.ts` (tolak token buka-kunci).
- `lib/security/auditlog.ts`, `retensi-audit.ts`, `pantau-audit.ts`, `jenis-audit.ts`.
- `lib/admin/migrasi-wajib.ts`, `docs/schema-mysql.sql`, `CLAUDE.md`.

## 5. Batasan yang disengaja

- API `/api/admin/app-status` GET dan `/api/admin/role-quota-stats` GET tidak digerbang passphrase karena
  dipakai di luar Admin Panel (semua pengguna login / layar Kelola User). `/api/admin/users` ikut digerbang
  untuk SUPER_ADMIN; ADMIN tetap bisa memakai Kelola User Usulan tanpa passphrase. Peran SUPER_ADMIN tetap
  wajib untuk aksi khusus Super Admin.
- Cookie buka-kunci bukan pencabutan sesi: sesudah 15 menit tanpa aktivitas panel, permintaan panel
  berikutnya ditolak dan pengguna diminta passphrase lagi. GET berkala latar (email-log, email-quota,
  pemeliharaan) tidak memperpanjang kunci supaya tab yang dibiarkan terbuka tidak membuka panel tanpa batas.
- Pemeriksaan IP bergantung pada akses internet keluar server (sudah tersedia via NAT). Bila layanan
  luar gagal, panel menampilkan pesan galat; catatan lama tidak diubah.

## 6. Verifikasi

- `npx tsc --noEmit`, `npx eslint` berkas terdampak.
- `npx tsx scripts/test-admin-passphrase.mts`.
- `npm run check:tokens`, `check:sql`, `check:tanggal`, `check:tooltip`, `check:killswitch`.
- Sesudah migrasi di server: buka `/admin` → buat passphrase → keluar 15 menit / hapus cookie → diminta
  lagi; salah 5× → beku 15 menit; IP Server → Cek IP minta passphrase → IP tersimpan; cek `audit_log`
  untuk `ADMIN_BUKA_KUNCI`, `ADMIN_PASSPHRASE_DITOLAK`, `IP_SERVER_BERUBAH`.
