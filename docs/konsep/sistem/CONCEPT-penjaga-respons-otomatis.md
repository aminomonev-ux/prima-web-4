# Konsep — Penjaga Responsif: tindakan otomatis terbatas dari aturan Penjaga A1a–A8 (2026-12-21)

Status: **TAHAP 1–4 SELESAI (2026-12-21 s.d. 2026-12-22)**.
Migrasi `docs/migrations/migration-penjaga-tindakan.sql`, pengaturan `penjaga_tindakan_atur` (bawaan
`mode: "LAPOR"`), `jalankanResponsPenjaga` (mencatat `RENCANA` di mode LAPOR dan mengeksekusi tindakan
sementara di mode AKTIF), audit `PENJAGA_TINDAKAN`/`PENJAGA_TINDAKAN_DICABUT`, panel tindakan + tombol
CABUT + ubah mode, perluasan A8, tahanan fitur (`lib/security/tahanan-fitur.ts`) di route tulis wewenang/
sakelar/modul penyalahgunaan, eskalasi 2× maks 24 jam, dan retensi 1 tahun. Uji MySQL:
`scripts/test-penjaga-respons-db.mts`.
Konsep terkait: `docs/konsep/sistem/CONCEPT-blokir-ip.md` (blokir IP), `docs/konsep/sistem/CONCEPT-pusat-kendali.md`
(Penjaga fase 1, aturan A1a–A8).

---

## 1. Latar belakang

Penjaga fase 1 (`lib/admin/penjaga-aturan.ts`, `lib/admin/penjaga-data.ts`, cron `/api/cron/penjaga` tiap 2 menit)
hanya **mendeteksi**: mencatat dugaan di `penjaga_insiden`, dan lonceng hanya untuk dugaan TINGGI ke atas
(`perluLonceng`); dugaan SEDANG hanya masuk daftar Insiden. Penjaga tidak pernah menahan atau memblokir apa pun.

Penegakan yang sudah ada di luar Penjaga:
- Kunci akun 5× salah sandi selama 15 menit (`users.locked_until`, `MAX_LOGIN_ATTEMPTS`/`LOCK_DURATION_MINUTES`).
- Blokir IP otomatis: 10 gagal login dalam 10 menit → blokir 30 menit (`ip_blokir`, `blokir_ip_atur`).
- Pencabutan sesi lewat `user_sessions.invalidated_at` (`lib/security/sesi.ts`, `jadwal-keluar-data.ts`).

Pemilik meminta peningkatan: admin hanya **satu orang** dan tidak bisa standby 24 jam. Dugaan Penjaga yang jelas
berbahaya (mis. berulang ditolak membuka berkas orang lain, perubahan wewenang di luar jam kerja) harus bisa
**ditindak otomatis**, bukan hanya menunggu admin membaca lonceng.

## 2. Prinsip yang dipilih

Keputusan konsep lama "mesin mengusulkan, manusia memutuskan" diubah **secara terbatas**:

1. Tindakan otomatis hanya untuk aturan yang sudah terbukti berbahaya (A1b, A2, A4, A5, A6). Aturan lain tetap lapor.
2. Setiap tindakan **sementara dan berbatas waktu** (bawaan 15–30 menit, eskalasi paling lama 24 jam).
   **Tidak ada blokir permanen otomatis.** Blokir permanen hanya lewat tangan Super Admin.
3. Setiap tindakan **tercatat** (baris di `penjaga_tindakan` + audit) dan **bisa dicabut** admin kapan saja.
4. Setiap tindakan otomatis **membunyikan lonceng** ke Super Admin, termasuk dugaan SEDANG — admin perlu tahu
   apa yang sudah dilakukan mesin atas namanya.
5. Akun SUPER_ADMIN dan IP yang sedang punya sesi aktif SUPER_ADMIN **tidak pernah** dikunci/diblokir otomatis.
6. Gagal aman: bila basis data bermasalah atau tabel belum dimigrasi, Penjaga Responsif tidak menindak apa pun
   dan tidak menghentikan Penjaga fase 1.
7. Semua pengecekan ada di **server**. UI hanya menampilkan pesan; route tulis tetap wajib menolak sendiri.

## 3. Matriks tindakan per aturan (A1a–A8)

| Kode | Dugaan | Tindakan otomatis | Sasaran | Lama bawaan | Catatan |
|---|---|---|---|---|---|
| A1a | Sandi salah berulang pada satu akun | Tidak ada tindakan baru — sudah dicakup kunci akun 5×/15 menit (`users.locked_until`) | akun yang dicoba | 15 menit | Penjaga Responsif mencatat tindakan sebagai "sudah ditangani kunci akun" bila kunci aktif; tidak melipatgandakan |
| A1b | Sandi salah pada banyak akun berbeda | Blokir IP 30 menit **hanya jika** semua kegagalan dugaan itu berasal dari **satu IP** yang sah, tidak ada di `dikecualikan`, dan tidak punya sesi SA aktif. Bila kegagalan datang dari banyak IP atau ada IP tak dikenal/`unknown`, **lapor saja** | IP pelaku | 30 menit | Memakai `blokirIp(... sumber 'OTOMATIS')` yang sudah ada; pengecualian SA sudah dicek di dalam transaksi `blokirIp` |
| A2 | Berulang ditolak membuka berkas orang lain | Paksa logout semua sesi akun pelaku + kunci akun 15 menit | akun pelaku | 15 menit | `UPDATE user_sessions SET invalidated_at = NOW() WHERE user_id = ? AND invalidated_at IS NULL` + `users.locked_until`; `getSession()` sudah menolak sesi yang dicabut |
| A3 | Unduhan atau ekspor borongan | Lapor saja (`kabarSaja`) | — | — | Unduhan borongan bisa sah (cetak akhir bulan); jangan pernah menahan otomatis |
| A4 | Perubahan wewenang yang tidak lazim | Tahan perubahan wewenang 15 menit: tolak sementara perubahan peran/hak akses (kecuali aksi Super Admin) | fitur wewenang (global, bukan per akun) | 15 menit | Tahanan hanya untuk sementara; admin bisa membuka lebih awal |
| A5 | Sakelar dimatikan-dinyalakan berulang | Tahan perubahan sakelar 15 menit: tolak sementara `CONFIG_UPDATE` pada `app_status_*`/sakelar modul dan `PEMELIHARAAN_*` dari pengguna | fitur sakelar | 15 menit | Aksi SISTEM (peralihan otomatis pembekuan) tidak terkena tahanan |
| A6 | Penyalahgunaan yang dikenali modul | Paksa logout semua sesi akun pelaku + tahan fitur terkait 15 menit | akun pelaku + fitur yang dilaporkan modul | 15 menit | Pemetaan "fitur" diambil dari jenis penyalahgunaan di audit; bila fitur tidak bisa ditentukan, cukup paksa logout |
| A7 | Super Admin baru lahir | Lapor wajib saja (lonceng TINGGI) | — | — | Jangan pernah menindak otomatis kelahiran Super Admin |
| A8 | Pemantau dilonggarkan | Lapor wajib saja (lonceng TINGGI) | — | — | Pelonggaran aturan tindakan juga dihitung A8 (lihat §5) |

Aturan "tetap" A7 dan A8 tidak pernah ditahan, dikunci, atau diabaikan mesin.

## 4. Eskalasi

- Bila aturan yang sama (untuk sasaran yang sama) memicu tindakan lagi **selagi** tindakan sebelumnya aktif atau
  dalam jendela 24 jam sesudahnya, lama tindakan **dikalikan dua** dari lama sebelumnya.
- Batas atas eskalasi **24 jam**. Lewat dari itu, tindakan tetap 24 jam dan lonceng tetap berbunyi; keputusan
  blokir permanen atau penanganan akun ada di tangan Super Admin.
- Saat admin mencabut tindakan lebih awal dan alasan baru muncul lagi, eskalasi dihitung dari riwayat
  `penjaga_tindakan` (baris tidak dihapus, hanya berstatus `DICABUT`).

## 5. A8 — pelonggaran sekarang ikut mencakup tindakan

`longgarAtur` (`lib/admin/penjaga-aturan.ts`) sekarang hanya membaca `penjaga` di `pusat_kendali_atur`. Setelah
ada pengaturan tindakan (`penjaga_tindakan_atur`):
- Mematikan mode aktif (kembali ke `LAPOR`), mematikan tindakan satu aturan, memperpendek lama tahanan, menaikkan
  batas eskalasi, atau mengecilkan daftar aturan yang ditindak **dihitung melonggarkan** dan harus tercatat di
  audit `PENJAGA_ATURAN_UBAH` dengan penanda `[MELONGGARKAN: …]` yang sama.
- Mengetatkan (menyalakan tindakan, memanjangkan tahanan) tidak dihitung pelonggaran.
- Tanpa ini, mematikan Penjaga Responsif diam-diam adalah cara termudah membutakan penindakan.

## 6. Rancangan teknis

### 6.1 Data — tabel `penjaga_tindakan` (baru, direncanakan)

| Kolom | Arti |
|---|---|
| `id` | primary key |
| `kode` ENUM('A1a','A1b','A2','A4','A5','A6') | aturan pemicu |
| `insiden_id` BIGINT NULL | `penjaga_insiden.id` pemicu (bila ada) |
| `jenis` ENUM('BLOKIR_IP','KUNCI_AKUN','LOGOUT_PAKSA','TAHAN_FITUR','CATAT_SAJA') | tindakan |
| `sasaran` VARCHAR(100) | IP, `user:<id>`, atau `fitur:<nama>` |
| `fitur` VARCHAR(50) NULL | nama fitur untuk `TAHAN_FITUR` (mis. `wewenang`, `sakelar`, `penyalahgunaan:<modul>`) |
| `alasan` VARCHAR(255) | kalimat singkat, mis. "A2: 3× ditolak membuka berkas orang lain dalam 30 menit" |
| `mode` ENUM('LAPOR','AKTIF') | mode saat baris dibuat |
| `mulai`, `sampai` DATETIME | masa berlaku; `sampai` wajib terisi (tidak ada tindakan tanpa batas waktu) |
| `status` ENUM('RENCANA','AKTIF','SELESAI','DICABUT') | `RENCANA` = mode `LAPOR` (tidak dieksekusi) |
| `oleh` VARCHAR(50) | `SISTEM` atau username SA pencabut |
| `dicabut_pada`, `dicabut_oleh` | jejak pencabutan; baris tidak pernah dihapus |
| `created_at` | waktu dibuat |

Indeks: `(status, sampai)`, `(sasaran, status)`, `(kode, sasaran, created_at)` untuk eskalasi.

Pengaturan di `app_config` kunci `penjaga_tindakan_atur` (JSON, divalidasi Zod, bawaan aman bila rusak/absen):

```
{
  "mode": "LAPOR",                // "LAPOR" | "AKTIF"
  "aturan": {
    "A1b": { "aktif": true, "jenis": "BLOKIR_IP",   "lamaMenit": 30 },
    "A2":  { "aktif": true, "jenis": "KUNCI_AKUN",  "lamaMenit": 15 },
    "A4":  { "aktif": true, "jenis": "TAHAN_FITUR", "lamaMenit": 15 },
    "A5":  { "aktif": true, "jenis": "TAHAN_FITUR", "lamaMenit": 15 },
    "A6":  { "aktif": true, "jenis": "KUNCI_AKUN",  "lamaMenit": 15 }
  },
  "eskalasi": { "lipat": 2, "jendelaJam": 24, "maksMenit": 1440 }
}
```

### 6.2 Mekanisme yang dipakai ulang (bukan dibuat baru)

- **Blokir IP** (A1b): `lib/security/blokir-data.ts` → `blokirIp(ip, { alasan, sumber: 'OTOMATIS', lamaMenit, oleh: 'SISTEM' })`.
  Pengecualian `dikecualikan`, loopback, `unknown`, dan sesi SA aktif sudah ditolak di sana. Notifikasi
  `IP_DIBLOKIR` dan auditnya ikut lahir sendiri.
- **Kunci akun** (A1a, A2, A6): `users.locked_until = GREATEST(COALESCE(locked_until, NOW()), NOW() + INTERVAL ? MINUTE)`.
  Login sudah menolak akun terkunci (`ACCOUNT_LOCKED`, 429).
- **Paksa logout** (A2, A6): `UPDATE user_sessions SET invalidated_at = NOW() WHERE user_id = ? AND invalidated_at IS NULL`.
  `getSession()` sudah menolak sesi yang dicabut.
- **Tahan fitur** (A4, A5, A6): pemeriksaan baru `fiturDitahan(nama)` yang membaca `penjaga_tindakan` berstatus
  `AKTIF` dan `sampai > NOW()` (cache pendek 15 detik, pola sama dengan `blokir-data.ts`), dipanggil di route tulis:
  - `wewenang`: route ubah peran/hak akses/promosi (`role`, `promotion`, `akses`).
  - `sakelar`: route `CONFIG_UPDATE`, `PEMELIHARAAN_*`, dan `CRON_JEDA` yang berasal dari pengguna.
  - `penyalahgunaan:<modul>`: route tulis modul yang melaporkan `PENYALAHGUNAAN`.
  Saat ditolak: 423 (Locked) dengan pesan "Fitur ini ditahan sementara oleh Penjaga sampai <jam> karena …" dan
  `Retry-After`. **Semua jalur tulis** untuk fitur itu wajib diperiksa, bukan hanya form utamanya.

### 6.3 Alur satu putaran

Urutan di `app/api/cron/penjaga/route.ts` (direncanakan): `terapkanPembekuan` → `jalankanPenjaga` →
`jalankanResponsPenjaga` → `jalankanSapuBlokir`.

`jalankanResponsPenjaga` (`lib/admin/penjaga-respons-data.ts`):
1. Ambil dugaan `penjaga_insiden` baru yang belum punya baris di `penjaga_tindakan` (sejak titik putaran lalu,
   `app_config` `penjaga_respons_titik` lewat modul murni `lib/admin/titik-respons.ts` (`mulai`/`majukan`) — dugaan yang dilewati tetap melewati titik, tidak dibaca ulang).
   Putaran PERTAMA (baris titik belum ada) mulai dari id terbaru `penjaga_insiden`: dugaan lama tidak diproses,
   titik langsung ditulis di id itu. Bersama IP pelaku dari `audit_log` pada rentang `audit_awal..audit_akhir` (A1b).
2. Tentukan tindakan sesuai matriks §3 dan ubahannya (§5), hitung lama dengan eskalasi (§4).
3. Tulis baris `penjaga_tindakan` di dalam `withTransaction` (kunci `penjaga/respons`).
   - Mode `LAPOR`: status `RENCANA`, tidak mengeksekusi apa pun.
   - Mode `AKTIF`: status `AKTIF`, lalu eksekusi lewat fungsi §6.2 di transaksi yang sama untuk kunci akun +
     logout paksa (A2/A6) dan tahan fitur (A4/A5/A6); `blokirIp` (A1b) dijalankan SESUDAH commit transaksi utama
     karena ia memakai transaksi + kunci `ip_blokir` sendiri, lalu status barisnya dinaikkan ke `AKTIF` (gagal
     ditolak/di-`CATAT_SAJA` "lapor saja" dan tidak menggagalkan putaran). `CATAT_SAJA` di mode AKTIF berstatus
     `SELESAI`. Akun SUPER_ADMIN selalu `CATAT_SAJA` (tidak dikunci/dipaksa logout).
4. Sesudah commit: tulis audit `PENJAGA_TINDAKAN` (username `SISTEM`, IP terlapor = sasaran bila IP) dan bunyikan
   lonceng `PENJAGA_INSIDEN` untuk **setiap** tindakan (termasuk dugaan SEDANG, melewati `perluLonceng`).
   Satu lonceng per putaran per aturan, memakai klaim `klaimLonceng` agar tidak membanjiri lonceng.
5. Gagal satu tindakan tidak menghentikan tindakan lain atau Penjaga fase 1 (try/catch per aturan).

### 6.4 Pencabutan oleh Super Admin

- Panel di Pusat Kendali → tab Insiden (dekat `BlokirIpPanel`) menampilkan daftar `penjaga_tindakan` aktif dan
  riwayat, plus tombol **CABUT** (dengan `confirmDialog`).
- Cabut `BLOKIR_IP` → `cabutBlokir(id baris ip_blokir)`.
- Cabut `KUNCI_AKUN` → `users.locked_until = NULL` (bila masih berlaku).
- Cabut `TAHAN_FITUR` → `status = 'DICABUT'`, `dicabut_pada`, `dicabut_oleh`; cache diinvalidasi.
- `LOGOUT_PAKSA` tidak bisa "dibatalkan" (sesi sudah mati); admin cukup membiarkan pengguna login lagi setelah
  kunci akun dicabut. Baris tetap bisa ditandai selesai lebih awal.
- API `app/api/admin/penjaga-tindakan/route.ts` khusus SUPER_ADMIN, rate limit per akun, audit
  `PENJAGA_TINDAKAN_DICABUT`.

### 6.5 Jejak audit, retensi, golongan pantau

- Jenis baru di `AuditEventType` (`lib/security/auditlog.ts`): `PENJAGA_TINDAKAN` (tindakan otomatis diambil atau
  direncanakan dalam mode `LAPOR`) dan `PENJAGA_TINDAKAN_DICABUT` (dicabut SA).
- `lib/security/pantau-audit.ts`: keduanya golongan `PENJAGA`. A8 hanya membaca `PENJAGA_ATURAN_UBAH` berpenanda
  `[MELONGGARKAN: …]`, jadi jenis ini tidak memicu dugaan palsu.
- `lib/security/retensi-audit.ts`: keduanya kelas `PANJANG` (5 tahun), sejajar `IP_DIBLOKIR`/`PENJAGA_ATURAN_UBAH`.
- `lib/security/jenis-audit.ts`: awalan `PENJAGA_TINDAKAN` → modul `SISTEM`.
- `penjaga_tindakan` sendiri: retensi mengikuti `penjaga_insiden` (dipangkas bersama `purge-retention` setelah
  barisnya lebih tua dari 1 tahun dan berstatus tidak aktif).

### 6.6 Pengaman tambahan

- `penjaga_tindakan_atur` tidak boleh diubah lewat jalur yang bisa dipakai penyerang; ubah hanya lewat panel SA,
  dan setiap perubahan tercatat `PENJAGA_ATURAN_UBAH` (A8 peka).
- Tidak ada aksi otomatis pada akun SA (cek `role = 'SUPER_ADMIN'` sebelum kunci/logout), dan tidak ada blokir IP
  yang punya sesi SA aktif (sudah dijamin `blokirIp`).
- Tindakan `TAHAN_FITUR` pada `wewenang` dan `sakelar` **tidak** menahan aksi SA sendiri dan aksi `SISTEM`,
  hanya pengguna non-SA, supaya admin tidak terkunci dari panel saat insiden.
- Bila `penjaga_tindakan` belum dimigrasi, `jalankanResponsPenjaga` menangkap galat dan berhenti tenang (fail-open);
  status mode tetap `LAPOR` sampai migrasi dijalankan.

## 7. Tahapan pemasangan (direncanakan)

| Tahap | Isi | Status |
|---|---|---|
| 1 | Fondasi: migrasi `penjaga_tindakan`, pengaturan `penjaga_tindakan_atur` (bawaan `mode: "LAPOR"`), `jalankanResponsPenjaga` yang hanya mencatat `RENCANA`, audit `PENJAGA_TINDAKAN`, panel daftar tindakan + lonceng, perluasan A8 | ✅ 2026-12-21 |
| 2 | Aktifkan `blokirIp` A1b dan kunci akun A2 (mode `AKTIF` untuk dua aturan itu saja) + tombol CABUT | ✅ 2026-12-22 |
| 3 | Tahan fitur: A4 (`wewenang`), A5 (`sakelar`), A6 (`penyalahgunaan:<modul>` + logout paksa), cek di route tulis | ✅ 2026-12-22 |
| 4 | Eskalasi 2× maks 24 jam, uji regresi `scripts/test-penjaga-respons.mts` + `scripts/test-penjaga-respons-db.mts`, pembaruan dokumen | ✅ 2026-12-22 |

Pemasangan mengikuti aturan server (`CLAUDE.md`): migrasi dijalankan sebelum kode, build di `tmux` dengan MySQL
berhenti, lalu `pm2 restart prima`.

Catatan putaran pertama: baris titik `penjaga_respons_titik` belum ada → `jalankanResponsPenjaga` mengambil id
terbaru `penjaga_insiden`, menulis titik itu, dan tidak memproses dugaan lama. Ini mencegah antrean lama
(dari sebelum fitur dipasang) langsung dieksekusi saat mode AKTIF dinyalakan.

Tahanan fitur — peta route yang memeriksa `cekTahananFitur` (SA selalu lolos); cakupan dijaga uji pindai route
(F1–F4 di `scripts/test-penjaga-respons.mts`, bukan daftar route tangan):
- `wewenang`: `PUT`/`POST`/`DELETE /api/admin/pusat-akses`, `PATCH /api/admin/users` (semua aksi, termasuk
  `aktifkan`), `POST /api/admin/users`, `POST /api/admin/users/[id]/unlock-promotion`,
  `POST /api/admin/users/[id]/revoke-probation`, `POST /api/admin/menu-access`, `PUT /api/admin/menu-access/orang`,
  `POST /api/admin/promotion/[id]/approve`.
- `sakelar`: `POST /api/config`, `POST /api/admin/app-status`, `POST /api/admin/pemeliharaan`,
  `POST`/`PUT /api/admin/tugas-terjadwal`.
- `penyalahgunaan:rima`: `GET /api/rima/query`, `GET /api/rima/summary`; `penyalahgunaan:promosi`:
  `POST /api/auth/promotion/submit`. `penyalahgunaan:masuk` (BRUTE_FORCE) tidak menahan login global — akun pelaku
  sudah dikunci dan IP pelaku diblokir; menahan login semua orang akan mengunci kantor sendiri.

## 8. Berkas yang direncanakan

Baru:
- `docs/migrations/migration-penjaga-tindakan.sql` — tabel `penjaga_tindakan` + `app_config` kunci `penjaga_tindakan_atur`.
- `lib/admin/penjaga-respons-aturan.ts` — aturan murni: matriks tindakan, eskalasi, validasi pengaturan, kalimat.
- `lib/admin/titik-respons.ts` — titik baca respons (`mulai`/`majukan`), diuji tanpa MySQL.
- `lib/admin/penjaga-respons-data.ts` — pembacaan dugaan, penulisan `penjaga_tindakan`, eksekusi, pencabutan, lonceng.
- `lib/security/tahanan-fitur.ts` — `fiturDitahan(nama)`, cache 15 detik, invalidasi.
- `app/api/admin/penjaga-tindakan/route.ts` — API daftar + cabut (SUPER_ADMIN).
- `app/(dashboard)/admin/_panels/PenjagaTindakanPanel.tsx` — panel daftar + tombol CABUT.
- `scripts/test-penjaga-respons.mts`, `scripts/test-penjaga-respons-db.mts` — uji murni & uji MySQL nanti.
- `docs/konsep/sistem/CONCEPT-penjaga-respons-otomatis.md` — dokumen ini.

Diubah:
- `lib/admin/penjaga-aturan.ts` — `longgarAtur`/`detailAturUbah` ikut membaca pengaturan tindakan.
- `lib/security/auditlog.ts`, `pantau-audit.ts`, `retensi-audit.ts`, `jenis-audit.ts` — dua jenis audit baru.
- `app/api/cron/penjaga/route.ts` — menjalankan `jalankanResponsPenjaga`.
- `app/(dashboard)/admin/_panels/TabInsiden.tsx` — memasang panel tindakan.
- Route tulis wewenang, sakelar, dan modul penyalahgunaan — cek `fiturDitahan` (tahap 3).
- `docs/schema-mysql.sql` — tabel `penjaga_tindakan`.

Tidak disentuh (sengaja): `proxy.ts` (Edge, tanpa DB), aturan inti `nilaiPantau` A1a–A8, `next.config.ts`.

## 9. Yang belum dikerjakan

- **Tahap 1 ✅ 2026-12-21**: migrasi `migration-penjaga-tindakan.sql`, `app_config` `penjaga_tindakan_atur` bawaan
  `mode: "LAPOR"`, `lib/admin/penjaga-respons-aturan.ts`, `lib/admin/penjaga-respons-data.ts` (hanya mencatat
  `RENCANA`), audit `PENJAGA_TINDAKAN` (`PENJAGA_TINDAKAN_DICABUT` sudah disiapkan), panel `PenjagaTindakanPanel`
  di tab Insiden, API SA `/api/admin/penjaga-tindakan` (GET daftar + PUT pengaturan dengan penanda A8), retensi
  1 tahun di `purge-retention`, tautan di `CONCEPT-pusat-kendali.md` + `docs/README.md`, dan uji
  `scripts/test-penjaga-respons.mts`.
- **Tahap 2–4 ✅ 2026-12-22**: eksekusi `blokirIp` (A1b), kunci akun + paksa logout (A2/A6), tombol CABUT +
  `DELETE /api/admin/penjaga-tindakan`, ubah mode LAPOR/AKTIF di panel, `fiturDitahan` di route tulis
  (A4/A5/A6), eskalasi 2× maks 24 jam, dan uji MySQL `scripts/test-penjaga-respons-db.mts` (34 uji).
- Yang belum: uji lapangan di server (nyalakan mode AKTIF setelah admin memeriksa rencana LAPOR beberapa hari).
  Migrasi `migration-penjaga-tindakan.sql` dan `migration-blokir-ip.sql` harus dijalankan sebelum build.
- **Cakupan route tulis (2026-12-22)**: uji pindai F1–F4 di `scripts/test-penjaga-respons.mts` memindai
  `app/api/**/route.ts` (kecuali `cron/` dan `auth/`), memetakan jenis audit `SAKELAR`/`WEWENANG` ke fitur,
  dan mewajibkan `cekTahananFitur` di handler terkait. `POST /api/config` (yang dulu terlewat) kini digerbang;
  `PATCH /api/admin/users` menahan semua aksi termasuk `aktifkan`. Route tulis modul lain tetap perlu ditambahkan
  saat modul itu melaporkan jenis audit `PENYALAHGUNAAN` baru.
- Panel kini menawarkan tombol CABUT (dengan `confirmDialog`) dan tombol ubah mode LAPOR ↔ AKTIF; setiap
  perubahan pengaturan tetap tercatat `PENJAGA_ATURAN_UBAH` dengan penanda A8.
