# Konsep — Pusat Kendali: Admin Panel yang selaras, sehat, dan berjaga

> Status: **FINAL — siap dikerjakan bertahap (2026-12-02).** Tahapan di §9, keputusan di §10. Belum ada kode, belum
> ada tabel; skema §8 baru masuk `schema-mysql.sql` saat tahapnya dikerjakan. Dasar pemeriksaan: commit
> `ec10385`, disesuaikan dengan `ed90cee` (11 commit sesudahnya: jam Monitor, Uji berbagi Drive, laporan modul
> E-Anggaran/Renaksi/Usulan, tautan "Buka di Drive", `cek-migrasi` + `drive_laporan`).
> Tambahan 2 Des (permintaan pemilik): pengaturan akses yang lebih mudah (W6–W9) dan izin per menu untuk
> E-Anggaran, Renaksi, IKI, LKJIP (§13).
>
> Menggabungkan dua dokumen, atas permintaan pemilik ("bisa gabungkan?"):
> - **Penyelarasan Admin Panel** (2026-12-02): bagian Admin yang tertinggal dari modul-modul yang tumbuh sesudahnya.
> - **Penjaga Keamanan PRIMA / Defender**, revisi 2 (2026-11-24): mengenali pola serangan dari jejak audit lalu
>   menanggapinya.
>
> Kedua berkas lama dihapus. Riwayatnya tetap ada di git (`CONCEPT-defender-prima.md`,
> `CONCEPT-admin-panel-penyelarasan.md`).
>
> Dokumen terkait yang TIDAK diulang di sini: `CONCEPT-pusat-akses-satu-pintu.md` (asal Pusat Akses, Pemeriksaan,
> Tinjauan), `CONCEPT-pemeliharaan-keluar.md`, `CONCEPT-drive-terpusat.md`, `CONCEPT-drive-laporan-modul.md`,
> `CONCEPT-akses-luar-kantor.md`, `INTRANET-DELTA.md`.
>
> Skema di §8 masih usulan. Kalau disetujui, ia masuk `docs/schema-mysql.sql` + `docs/migrations/` saat tahapnya
> dikerjakan, bukan sebelumnya.

## 0. Kenapa digabung

Kedua konsep ternyata membangun hal yang sama dari dua arah. Kalau dikerjakan terpisah, hasilnya dua salinan:

| Kebutuhan | Penyelarasan Admin | Defender | Digabung jadi |
|---|---|---|---|
| Daftar jenis peristiwa audit yang bisa dibaca layar & mesin | saringan Jejak Audit (J1) | golongan pantau `Record<AuditEventType,…>` | **satu** berkas `jenis-audit` (§5.1) |
| Kabar ke SUPER_ADMIN tanpa membuka tab | lencana Pemeriksaan operasional | lencana + lonceng insiden | **satu** jalur kabar (§5.3) |
| Tempat "sesuatu perlu dilihat" | Pemeriksaan (keadaan) | tab Insiden (kejadian) | dua tab, satu pola tampilan, satu grup rel |
| Pemeliharaan | "jeda tugas terjadwal" (P1) | "bekukan penyimpanan" (fase 2) | **satu** tab dengan tiga tindakan (§7) |
| Pekerja latar | denyut cron (K1) | pemantau yang menumpang permintaan | pemantau jadi **cron** yang ikut berdenyut (§6.1) |
| Status keamanan yang jujur | checklist dihitung dari setelan nyata (S1) | prinsip "jangan mengaku melindungi yang tidak bisa" | satu tab Status |

Prinsip bersama yang dipakai di seluruh dokumen:

1. **Melaporkan, tidak membereskan.** Mesin mengusulkan, manusia memutuskan. Tidak ada pembekuan, pemutusan, atau
   pencabutan akses otomatis.
2. **Admin Panel hanya membaca DB/berkas lokal saat dibuka.** Tidak memanggil Google, tidak menjalankan LibreOffice.
3. **Turunkan dari satu daftar, jangan ketik ulang.** Bagian yang tertinggal hari ini adalah persis bagian yang
   diketik tangan.
4. **Jujur.** Centang hijau hanya untuk yang terbukti. Pesan ke pegawai menyebut sebab sebenarnya.
5. **Pemantau tidak boleh menjatuhkan aplikasi.** Pemantau yang galat cukup diam, sedangkan pagar akses tetap
   gagal-tertutup.
6. **Tidak ada tulisan ke DB per permintaan.** Yang ditulis hanya denyut per cron, satu baris per dugaan, dan titik
   baca terakhir.

## 1. Keadaan hari ini

### 1.1 Peta Admin Panel

15 tujuan dalam 4 grup (`app/(dashboard)/admin/admin-client.tsx`), khusus SUPER_ADMIN.

| Grup | Tab | Sumber datanya | Keadaan |
|---|---|---|---|
| Akun & Akses | Pusat Akses | registry modul + `menu-apps` | selaras; wewenang khusus belum terlihat (W1); menu per orang tersembunyi & sulit dibaca (W7, W9) |
| | Peran | `MENU_APPS` (BLUD, PK, BBA) | hanya per peran — orang tidak bisa dibandingkan berdampingan (W6, W8); modul lain belum per menu (W3, §13) |
| | Permintaan | `promotion_requests` | nama rancu (W4) |
| | Tinjauan | `MODUL_APPS` | izin menu per orang tidak ditinjau (W2) |
| Aplikasi | Sakelar | `LABEL_SAKELAR` dari registry | selaras; tidak menyebut cron tetap jalan (P1) |
| | Pemeliharaan | `app_config.pemeliharaan_jadwal` | selaras; tempat pembekuan nanti (§7) |
| Keamanan | Sesi Aktif | `user_sessions` | selaras |
| | Monitor | `audit_log` login 24 jam | jamnya sudah benar sejak `97516b8` (dulu maju 7 jam); sempit, digantikan tab Insiden (§6) |
| | Status | daftar tangan `SEC_CHECKS` | **keliru** (S1) |
| | Jejak Audit | daftar tangan 11 jenis | **tertinggal** (J1) |
| Sistem | Pemeriksaan | 7 aturan akses | operasional tidak ikut (K4) |
| | Drive & Backup | `drive_health`, `drive_arsip`, `drive_laporan`, `app_config` | lengkap; Uji kini memeriksa folder yang dibagikan "siapa saja yang memiliki link" (`e214a30`); hasilnya baru terlihat di tab ini saja (S3); BBA folder 07 belum (K6) |
| | Broadcast, RIMA | `notifications`, `rima_unanswered` | selaras |
| | Email | `app_config` + `email_log` | **tidak sesuai keadaan** (E1, E2) |

### 1.2 Yang sudah selaras dan tidak disentuh

Bagian yang membaca `lib/registry/apps-data.mjs` / `menu-apps.ts` ikut tumbuh sendiri:
- Sakelar dan pintu modul di Pusat Akses;
- matriks Peran (bagian Penawaran BBA 1 Des muncul tanpa menyentuh Admin);
- modul Tinjauan.

Pemeliharaan & keluar otomatis, Sesi Aktif, Broadcast, RIMA, dan Drive & Backup untuk Drive umum juga selaras.

### 1.3 Bahan keamanan yang sudah ada dan dipakai ulang

| Kemampuan | Berkas | Dipakai untuk |
|---|---|---|
| Jejak audit bertipe + retensi per jenis | `lib/security/auditlog.ts`, `retensi-audit.ts` | sumber pemantau (§6), saringan (J1) |
| Sakelar 3 keadaan + sakelar seluruh aplikasi | `lib/security/guard.ts`, `lib/registry/apps.ts` | membekukan penyimpanan (§7), nol kode beku baru |
| Keterangan beku di layar | `lib/security/beku.ts`, `beku-lingkup.ts` | kalimat yang dibaca pegawai saat dibekukan |
| Pemeliharaan & keluar otomatis, tanya tiap 30 detik | `jadwal-keluar.ts`, `PenjagaPemeliharaan`, `/api/auth/pemeliharaan` | jalur lencana (§5.3), tindakan §7 |
| Lonceng per orang | `lib/services/notifications.ts` | kabar saat Admin tidak dibuka |
| Pemeriksaan Mandiri | `lib/admin/pemeriksaan.ts` | pola tampilan temuan (§4, §6) |
| Tinjauan Akses, Putus sesi | `TabTinjauan`, `TabSessions` | tindak lanjut insiden |
| Setel sandi SA dari server | `scripts/setel-sandi-superadmin.mjs` | akun SA dibajak (§7.3) |
| Rem laju + kunci akun | `ratelimit.ts`, `users.locked_until` | tidak diganti |

### 1.4 Keadaan server yang membatasi rancangan

1. **IP pengguna tidak terlihat.** Selama Nginx belum di depan, `TRUST_PROXY_HEADERS=false` dan semua orang terbaca
   `'unknown'`. Karena itu semua aturan dihitung **per akun**.
2. **Satu proses PM2 di satu laptop Windows yang dimatikan malam hari.** `fail2ban` tidak ada, dan Task Scheduler
   melewatkan jadwal saat mati (panduan §9.1).
3. **Repo publik.** Angka ambang pemantau tidak ditulis di dokumen; disimpan di `app_config` dan diatur dari panel.
4. **SUPER_ADMIN menembus sakelar** (`PERAN_TEMBUS_SAKELAR`), jadi pembekuan tidak menghentikan akun SA yang dibajak
   (§7.3).
5. **Server berjalan HTTP di LAN** (`COOKIE_SECURE=false`, panduan §11.1).

## 2. Temuan

Ukuran kerja: **K** kecil (< ½ hari, nol migrasi), **S** sedang, **B** besar. Kode temuan: K = kesehatan,
J = jejak audit, S = status keamanan, W = wewenang, E = email, R = retensi, U = tampilan, P = pemeliharaan.

### 2.1 Kesehatan operasional

**K1. Tugas terjadwal tidak punya denyut. (S)**
- **Bukti.** 8 route di `app/api/cron/*`.
  - `bba-drive`, `drive-arsip`, dan `drive-laporan` mencatat audit **hanya bila ada yang dikerjakan**. Benar untuk
    jejak audit, tapi akibatnya cron yang diam karena sehat sama dengan cron yang mati.
  - Pagi 2 Des: `drive-laporan` balas 404 (build lama). Itu hanya ketahuan dari `cron.log` di PowerShell.
  - Sejak `4c2333f`–`7bb4dc2` tugas `drive-laporan` melayani **enam** modul (BLUD, E-Anggaran, Rencana Aksi, PK, IKI,
    Usulan). Satu tugas mati kini berarti salinan Drive keenamnya berhenti bersamaan, dan tautan "Buka di Drive" di
    layar modul tetap menunjuk berkas lama tanpa tanda basi.
- **Saran.** `catatDenyut(endpoint, hasil)` di SETIAP route cron, sesudah `verifyCronSecret`, di `finally` (gagal pun
  tercatat), ke `app_config` `cron_denyut:<endpoint>` (satu kunci per cron, nol migrasi). Satu daftar `JADWAL_CRON`
  (endpoint → menit → label) di berkas daun; `JADWAL_CRON_DRIVE_MENIT` diturunkan dari situ. Tab baru **Tugas
  terjadwal** (§4).
- **Yang tertangkap.** Build lama tampil "belum pernah jalan sejak dipasang".

**K2. Versi aplikasi yang berjalan tidak terlihat. (K)** Skrip `postbuild` menulis `.next/prima-versi.json`
`{commit, waktu_build}`. Sengaja bukan `prebuild`, karena `next build` membersihkan isi `.next`. Tab Status
menampilkan "Berjalan: `ec10385` · dibangun 02 Des 07:35". Bila `.git/HEAD` terbaca dan berbeda, kuning: "kode
sudah ditarik tapi belum di-build/restart". Berkas ini tidak diletakkan di `public/`.

**K3. Migrasi wajib yang belum jalan tidak terlihat. (S)**
- Daftar `MIGRASI_WAJIB` (berkas → objek penanda) diperiksa sekali lewat `information_schema`, hasilnya jadi
  temuan merah.
- Uji memastikan tiap migrasi yang ditandai WAJIB di CLAUDE.md punya entri.
- ~~Susulan langsung: `cek-migrasi-2026-12-01.sql` belum memeriksa `drive_laporan`.~~ Sudah (butir 7 berkas itu).
  Justru itu contoh masalahnya: daftar cek ditulis tangan per rilis dan tertinggal sehari. `MIGRASI_WAJIB` menggantikan
  kebiasaan itu, bukan menambah salinan ketiga.

**K4. Lencana Pemeriksaan hanya urusan akses. (K, sesudah K1–K3)** Temuan operasional masuk daftar yang sama:
- cron (K1) dan migrasi (K3);
- backup DB basi (`backupBasi`, sudah ada);
- tujuan Drive gagal terakhir dan laporan modul bergalat;
- folder Drive dibagikan "siapa saja yang memiliki link" atau Uji Drive belum pernah/lebih dari 30 hari (S3);
- BBA ditahan > 3 hari (K6);
- LibreOffice (K5).

**K5. LibreOffice tak punya status; pengubah PDF ada dua. (K untuk status)** `lib/services/docx-pdf.ts` (PK) dan
`lib/lkjip/pdf.ts` (LKJIP, UNO). Status cukup membaca `lokasiLibreOffice()`, tanpa menjalankan konversi.
Menyatukan keduanya adalah tugas terpisah.

**K6. Laporan BBA di Drive (folder 07) tak punya kartu Admin. (K)** Berkas ditahan atau tinjauan menunggu hanya
tampil di `BbaNav`, yaitu bagi pemegang akses BBA. Usul: kartu baca-saja dari fungsi status yang SAMA;
tindakannya tetap di BBA.

### 2.2 Jejak audit

**J1. Saringan 11 dari 226 jenis; tanpa saringan modul/tanggal. (K)**
- **Bukti.** `TabAuditTrail.tsx` mengetik 11 jenis. `AuditEventType` punya 226: BBA 44, BLUD 36, KINERJA 21,
  LKJIP 19, PK 16, PROMOTION 15, RA 14, IKI 10, DRIVE 5, …
- **Saran.** Daftar runtime dari §5.1; pemilih modul → jenis; dari–sampai tanggal (route sudah menerima
  `from`/`to`); cari teks di `detail`; warna lencana dari golongan.
- **Pilihan.** Unduh Excel lewat `DokTabel`.

**J2. Detail panjang polos satu sel. (K)** Dua baris + "selengkapnya".

**J3. Jejak audit bisa hilang diam-diam karena kolom terlalu sempit. (K + migrasi kecil)**
- **Bukti.** `audit_log.event_type` = `VARCHAR(30)`, sedangkan `PROMOTION_BOOTSTRAP_SUPER_ADMIN` = 31 huruf, dipakai
  di `app/api/auth/promotion/submit/route.ts`. MySQL strict menolak INSERT-nya, lalu `writeAuditLog` menelan
  galatnya (memang aturannya).
- **Akibat.** Pembuatan Super Admin lewat jalur bootstrap **tidak pernah tercatat**, dan itu peristiwa keamanan
  paling penting yang bisa terjadi. `KINERJA_MASTER_SELARAS_RENAKSI` tepat 30, satu huruf dari batas.
- **Saran.** `migration-audit-event-lebar.sql`: `MODIFY event_type VARCHAR(64) NOT NULL` + schema acuan. Ditambah
  uji: setiap anggota `JENIS_AUDIT` ≤ lebar kolom di `schema-mysql.sql`, supaya jenis baru yang kepanjangan gagal
  di CI, bukan diam di server.

### 2.3 Status keamanan

**S1. Checklist ditulis tangan, selalu hijau, dan sebagian keliru. (K)**
- **Bukti.** `SEC_CHECKS`: 10 baris `ok: true`.
  - "HTTPS / HSTS ✓", padahal server HTTP, dan `next.config.ts` sendiri mencatat HSTS lewat HTTP diabaikan peramban.
  - "Rate Limit 10 req/60s" ditulis tangan, tidak menyebut `LOGIN_IP_BURST` 100, dan di LAN semua orang berbagi
    satu ember IP.
  - Banner "AMAN" dihitung dari daftar yang mustahil gagal.
- **Saran.** Tiap baris dihitung dari:
  - konstanta (`MAX_LOGIN_ATTEMPTS`, `LOCK_DURATION_MINUTES`, `RATE_LIMIT_*`, cost bcrypt);
  - env (`COOKIE_SECURE`, `TRUST_PROXY_HEADERS`, Redis tersambung atau jatuh ke penahan per proses);
  - protokol permintaan (HTTP → HSTS "tidak berlaku", kuning, menunjuk panduan §11.2).

  Yang tak bisa dibuktikan dibuang. Tab Status juga memuat versi (K2), PDF (K5), dan ringkasan insiden terbuka.

**S2. Warna rgba ditulis langsung di banner. (K)** Diganti token `--ap-*`.

**S3. Kebocoran lewat Drive hanya terlihat sesaat sesudah Uji ditekan. (K, baru 2 Des)**
- **Keadaan.** `periksaBerbagi` (`lib/services/drive-uji.ts`) memeriksa folder induk, folder tujuan, dan folder
  bersusun "08 Laporan Modul". Hasilnya ikut tersimpan di `app_config` `drive_uji_terakhir` (`berbagi`), tapi hanya
  dibaca kartu Drive & Backup.
- **Kenapa penting sekarang.** Folder Usulan di Drive berisi usulan **semua** sub-bidang, padahal di PRIMA non-admin
  hanya melihat sub-bidangnya sendiri. Berkas Drive tidak tunduk pada hak akses PRIMA, jadi satu folder publik = semua
  isinya terbuka.
- **Saran.** Tanpa memanggil Google (prinsip 2), tab Status dan Pemeriksaan membaca `drive_uji_terakhir`:
  - `publik.length > 0` → **merah**, menyebut foldernya;
  - `takTerbaca > 0` → kuning "periksa manual" (biasanya folder induk buatan pemilik; scope `drive.file` tidak bisa
    membaca izinnya — diamnya bukan berarti aman);
  - Uji belum pernah atau lebih dari 30 hari → kuning, karena berbagi bisa diubah di Drive kapan saja.

### 2.4 Wewenang & akses

**W1. Wewenang khusus per peran tidak terlihat di Pusat Akses. (S)**

| Konstanta | Aksi | Peran |
|---|---|---|
| `PERAN_PENGUBAH_PAGU` (`lib/shared/pagu-blud.ts`) | ubah pagu BLUD Usulan per tahun | SA, ADMIN, PROGRAM |
| `BLUD_BUKA_PERIODE_ROLES` | buka kembali periode BLUD | SA, ADMIN, KEUANGAN |
| `BLUD_HAPUS_VERSI_ROLES`, `BLUD_IMPOR_DPA_ROLES`, `BLUD_CADANGAN_ROLES` | hapus versi, impor, cadangan JSON | SA, ADMIN |
| `PERAN_PEMBATAL_FINAL` (`lib/constants.ts`) | batalkan penghapusan aset, hapus penerimaan final BBA | SA, ADMIN |
| `MASTER_HAPUS_ROLES` (Kinerja) | hapus entri Master E-Anggaran | SA, ADMIN |
| `PK_EDIT_ROLES`, `LANTAI_EDIT` | lantai edit Master Pejabat/Unit PK | SA, ADMIN |
| finalize IKI `DELETE` | buka FINAL IKI | SA |
| `PERAN_TEMBUS_SAKELAR` | masuk modul yang disakelar mati | SA |

- **Saran.** Registry baca-saja `WEWENANG_KHUSUS` (berkas daun) yang **mengimpor** konstanta asalnya, tidak
  menyalinnya. Tampil di berkas orang di Pusat Akses ("karena perannya KEUANGAN, orang ini juga boleh: …") dan di
  tab Peran.
- **Uji pemindai.** Gagal bila ada `export const *_ROLES` / `PERAN_*` yang belum terdaftar.
- Aturan pemantau A4 (§6.2) memakai daftar ini untuk menandai perubahan peran yang membuka wewenang khusus.
- **Dipasang 3 Des (Tahap 6b).** `lib/akses/wewenang-khusus.ts` (server saja, bukan daun: `PERAN_TEMBUS_SAKELAR`
  tinggal di guard.ts). 13 entri; baris terkunci Admin Panel kini turunan daftar ini, jadi BBA ikut punya barisnya.
  Yang sengaja bukan wewenang khusus (struktur peran, tangga promosi, `PERAN_PENGUBAH_PAGU` yang sejak Tahap 5b jadi
  menu Pagu BLUD, bawaan menu E-Anggaran/PK, langkah alur Usulan) tertulis beralasan di uji pemindai.

**W2. Tinjauan Akses tidak meninjau izin menu per orang. (K–S)** Pengadaan BBA dan (sejak 1 Des) Ubah Penawaran
diberikan per orang, tapi `MODUL_TINJAUAN` hanya pintu modul. Saran: kolom "Perkecualian menu" + akses berjangka
yang berlaku, di layar dan di Excel tinjauan.

**W3. Hanya BLUD, PK, BBA yang punya izin per menu. (M, per modul)** Pemilik meminta semua modul bisa diatur
seperti BBA (2 Des). Di E-Anggaran, Renaksi, LKJIP, dan IKI, siapa pun yang punya akses modul hari ini boleh
mengubah semua menunya: Tutup Bulan, Reset, Master menjalar, Kunci Periode, Finalisasi. Rancangannya di §13.

**W4. Nama tab "Permintaan" rancu. (K)** Isinya promosi peran, sedangkan lencana Pusat Akses juga "permintaan".
Ganti jadi "Promosi Peran" (`id` tab tetap).

**W5. Tinjauan Akses tidak menyebut siapa memegang folder laporan di Drive. (K–S, baru 2 Des)**
- **Keadaan.** Laporan enam modul kini mengalir ke Drive, dan aksesnya diatur lewat berbagi folder, di luar PRIMA.
  `aksesFolderDrive` sudah memulangkan daftar email pemegang folder, tapi Uji hanya memakai bendera `semua`.
- **Saran.** Uji ikut menyimpan email per folder modul. Tinjauan Akses mendapat bagian "Folder Drive" (baca saja,
  dari hasil Uji terakhir): folder → email. Email yang tidak cocok dengan akun PRIMA mana pun, atau akun PRIMA yang
  sudah NONAKTIF tapi masih memegang folder, ditandai. Mencabutnya tetap di Drive.
- **Batas.** Tautan "Buka di Drive" (`/api/laporan-drive/tautan`) sudah memakai pagar modul yang sama dengan tombol
  Unduh; Usulan khusus ADMIN. Yang tidak bisa dijaga PRIMA hanya berkasnya sendiri, dan itulah yang ditinjau di sini.
- **Dipasang 3 Des (Tahap 6b).** Uji menyimpan email pemegang per folder terbaca; bagian Folder Drive di Tinjauan
  (layar saja, belum ikut Excel tinjauan). Email akun Drive PRIMA sendiri diberi tanda sendiri, bukan "bukan akun".

**W6–W9 berlaku untuk SEMUA modul**, bukan BBA saja (penegasan pemilik, 2 Des). Ketiganya dibangun di atas
`MENU_APPS`, jadi modul apa pun yang terdaftar di sana otomatis ikut: hari ini BLUD, PK, BBA; sesudah §13 seluruh
modul. Satu-satunya isi khas modul adalah daftar tugas W8, dan itu ditulis di `peran.ts` modulnya masing-masing.
BBA di bawah hanya contoh yang dilaporkan pemilik.

**Kasus nyata pemilik (2 Des), dasar W6–W9.** Dua akun RUMAH TANGGA, satu bagian: satu mengisi Buku Aset, satu
mengurus Pengadaan. Bawaan RUMAH TANGGA = Buku Aset & Master boleh ubah, sisanya lihat. Untuk petugas Pengadaan, cara
hari ini:
1. Pusat Akses → pilih orangnya.
2. Cari baris Buku Besar Aset → klik "6 MENU" (tertutup bawaan, dan baru muncul kalau modulnya terbuka).
3. Ubah tiga pilihan: Pengadaan → Boleh ubah, Penawaran → Boleh ubah (bagian sendiri sejak 1 Des, dan petugas
   pengadaan hampir pasti butuh), Buku Aset → Hanya lihat.
4. Simpan, lalu ulangi untuk orang berikutnya.

Kesulitannya bukan kekurangan fitur: penimpa per orang (`menu_user_access`) sudah ada dan bekerja. Masalahnya ada di
cara mengaturnya:
- **Tidak bisa dibandingkan.** Dua orang sebagian tidak bisa dilihat berdampingan, karena tiap orang dibuka satu per
  satu.
- **Pilihan tidak terbaca.** Bunyinya "Ikut bawaan peran (EDIT)", yaitu kode mesin, dan tidak menyebut hasil akhirnya.
- **Harus tahu dalamnya modul.** Admin harus ingat bahwa Pengadaan butuh Penawaran, dan bahwa bukti dukung ikut
  Rencana atau Pengadaan.
- **Ganti peran menghapus semuanya.** Pengaturan khusus orang itu hilang tanpa daftar apa saja yang hilang.

**W6. Tampilan "Per modul": orang × menu dalam satu tabel. (S, nol migrasi)**
- **Bentuk.** Tab Peran mendapat pilihan kedua di samping "Per peran", yaitu "Per orang". Pilih modul, lalu tampil
  tabel:
  - baris = semua orang yang bisa masuk modul itu (lewat peran ATAU grant), dikelompokkan per peran, sehingga dua
    akun RUMAH TANGGA bersebelahan;
  - kolom = menu.
- **Sel.** Tiga keadaan: Ubah / Lihat / Tutup. Sel yang ikut peran digambar pudar, sel khusus orang itu tebal +
  titik. Klik sel = ganti keadaan. Tombol kecil "↺" mengembalikan sel ke bawaan peran.
- **Yang tidak berlaku tidak ditawarkan.** Pilihan "Ubah" mati (dengan tooltip sebabnya) untuk menu baca saja dan
  lantai peran (`editHanyaPeran`). Sebabnya: route menolaknya juga.
- **Simpan.** Satu tombol untuk banyak orang. Endpoint baru `PUT /api/admin/menu-access/borongan` menjalankan SATU
  transaksi: tiap orang di-`FOR UPDATE` urut id, lalu `sidikJariIzin` tiap orang diperiksa (L48). Satu basi =
  seluruhnya 409 dengan nama orangnya. Audit per orang, jenis yang sama dengan simpan satu orang. Isi tulisnya lewat
  fungsi yang sama dengan `simpanIzinOrang` (dipecah jadi badan yang menerima `tx`), bukan salinan kedua.
- **Unduh Excel "Siapa bisa apa"** dari tabel yang sama. Ini bahan W2, sehingga Tinjauan tidak menyusun daftarnya
  sendiri.

**W7. Berkas orang di Pusat Akses lebih mudah dibaca. (K)**
- **Menu langsung terbuka.** Menu modul yang terbuka langsung tampil, tanpa tombol "6 MENU". Untuk modul tertutup
  disebut "buka modulnya dulu".
- **Tombol tiga keadaan.** Dropdown diganti segmen tiga tombol (Ubah · Lihat · Tutup), sama dengan W6. Bunyi bawaan
  ditulis manusiawi: "ikut peran: Boleh ubah", bukan "(EDIT)".
- **Ringkasan per modul.** Satu baris di kepala modul, mis. "Pengadaan ✎ · Penawaran ✎ · Buku Aset 👁 — 3 khusus",
  supaya hasilnya terbaca tanpa membuka apa pun.

**W8. Tugas per modul: paket menu yang disusun modulnya sendiri. (K–S, nol migrasi)**
- **Bentuk.** Tiap `peran.ts` modul mengekspor `TUGAS_<MODUL>`: nama tugas → peta izin menu. Draf awal per modul
  (menu yang tidak disebut = Lihat; ditunjukkan ke pemilik saat tahap modulnya, keputusan #14):

  | Modul | Tugas | Ubah |
  |---|---|---|
  | BBA | Petugas Buku Aset | Buku Aset, Master |
  | | Petugas Pengadaan | Pengadaan, Penawaran |
  | | Perencana | Rencana, Penawaran |
  | BLUD | Bendahara | Buku Kas, Bukti Setor, Tutup Kas |
  | | Penyusun Anggaran | DPA, Pergeseran, Penanggung Jawab |
  | | Pengelola Master | Master Akun, Kode Besar, Penanggung Jawab |
  | PK | Penyusun PK | Form PK, Riwayat |
  | | Pengelola Master | Master Sasaran, Master Program (Pejabat & Unit tetap lantai SA/ADMIN) |
  | E-Anggaran (§13) | Operator Realisasi | Realisasi, Tutup Bulan, Pendapatan & CRR |
  | | Penyusun RKO | Master, Rekening, RKO |
  | Renaksi (§13) | Penyusun Renaksi | Data Entry, Impor, Pagu Perubahan |
  | | Pengisi Realisasi | Realisasi |
  | IKI (§13) | Penyusun IKI | Dokumen, Templat |
  | | Penyusun & Pengesah | Dokumen, Templat, Finalisasi |
  | LKJIP (§13) | Penyusun LKJIP | Dokumen |
  | | Penyusun & Pengesah | Dokumen, Finalisasi |
  | Usulan (§13) | Verifikator | Data Usulan, Rekap Verifikasi |
  | Semua modul | Pemantau | — (semua Lihat; menu Pengaturan/Hapus Tutup) |

- **Pemakaian.** Di berkas orang (W7) dan di baris tabel (W6) ada pilihan "Pasang tugas…". Pilihan itu hanya mengisi
  sel (berhenti di form, L78); yang menulis tetap tombol Simpan.
- **Kenapa di kode, bukan diketik admin.** Yang tahu "Pengadaan butuh Penawaran" adalah modulnya, dan daftar itu wajib
  ikut berubah saat menu modul bertambah, seperti yang terjadi pada Penawaran 1 Des. Uji: tiap kunci tugas =
  anggota `MENU_*` modul itu, dan tiap tugas lolos `izinMenu` tanpa diturunkan paksa (bukan EDIT pada menu baca saja).
- **Beda dengan Paket Akses (P1).** Paket mengatur pintu banyak modul sekaligus dan disusun admin. Tugas mengatur isi
  satu modul. Paket tetap ada.
- **Yang disimpan tetap selisih terhadap bawaan peran.** "Petugas Buku Aset" pada akun RUMAH TANGGA = nol baris
  tersimpan, karena sama dengan bawaannya. Layar menyebut "sudah sama dengan perannya".

**Dikerjakan Tahap 2 (2 Des), catatan pelaksanaan:**
- Tugas dikirim registry (`AplikasiMenu.tugas`), aturannya murni di `lib/admin/tugas-menu.ts` + `lib/admin/tabel-orang-menu.ts`
  dan dipakai tabel orang × menu DAN berkas orang. Pilihan sel dihitung lewat `izinMenuRegistry`: yang akan diturunkan
  paksa (Ubah di menu baca saja, Tutup di halaman depan, Ubah di menu berlantai peran) tidak ditawarkan.
- Menu yang bawaannya Tutup tetap Tutup saat tugas dipasang (Master Pejabat PK tidak pernah dibuka lewat tugas).
- BLUD Pengaturan sengaja tidak masuk tugas mana pun (pejabat penanda tangan: KEUANGAN lewat perannya).
- Simpan borongan `PUT /api/admin/menu-access/orang`: baris `users` dikunci dulu (id menaik) baru kunci `menu_access`,
  urutan yang sama dengan Simpan berkas orang; satu basi = seluruhnya batal.

#### 2.4a Gabungan 7 Des: semua yang menyangkut ORANG ada di Pusat Akses (nol migrasi, nol endpoint)

**Masalahnya.** Sesudah Tahap 2 ada dua pintu bernama "orang" di dua menu: berkas orang di Pusat Akses, dan tabel
orang × menu di tab Peran → "Per orang". Keduanya menulis ke tempat yang sama (`menu_user_access`) lewat aturan sel yang
sama; yang berbeda hanya arah melihatnya. Pemilik bertanya "bedanya apa?" — pertanyaan itu sendiri temuannya. Tab
bernama Peran juga membuka layar "Per orang" sebagai bawaan, padahal route tabelnya khusus SUPER_ADMIN (ADMIN yang
membuka tab Peran mendapat "Akses ditolak").

**Yang berubah.**
- **Pusat Akses punya dua tampilan**: "Satu orang" (berkas: satu orang, semua modul) dan "Semua orang" (tabel W6: satu
  modul, semua orang). **Tab Peran tinggal aturan bawaan peran**, dengan satu baris penunjuk + tautan "Tabel semua
  orang" (hanya untuk SUPER_ADMIN).
- **Tautan dua arah.** Nama di tabel membuka berkas orangnya; "Bandingkan di tabel" di kartu modul membuka tabel modul
  itu.
- **Kartu modul dilipat.** Ringkasan modul selalu tampil dan menu yang diatur khusus selalu dijabarkan; menu yang ikut
  peran dilipat jadi "n menu lain ikut peran" (tombol ATUR n MENU / TUTUP RINCIAN). Baris yang baru dikembalikan ke
  "Ikut peran" tetap tampil sampai disimpan (`menuDijabarkan` membaca draf DAN yang tersimpan). W7 "menu langsung
  terbuka" diganti aturan ini: yang ditolak W7 adalah menu *tersembunyi tanpa ringkasan*, bukan lipatan.
- **Saringan "Yang berbeda dari perannya (n)"** di berkas: modul yang pintunya diberikan per orang atau punya menu
  khusus (`modulBerbeda`). Bawaannya "Semua modul" — memberi akses modul tetap pekerjaan utama layar ini.
- **Daftar orang menyebut "n khusus"** (jumlah baris `menu_user_access` orang itu), di daftar kiri dan di tabel.
- **Kalimat ringkasan.** "Tidak ada yang bisa diubah · ikut peran" terbaca seperti "layar ini terkunci"; kini "Lihat
  saja: 5 menu · semuanya ikut peran".

**Yang dijaga.**
- **Satu pengingat belum-tersimpan untuk dua tampilan.** Slot pengingat `belum-tersimpan.ts` satu per halaman; dua hook
  di satu tab saling menghapus pesan. Tabel berhenti memasang hook sendiri dan melapor ke induk (`onKotor`); yang
  berbicara tampilan yang sedang di layar.
- **Tiap perpindahan bertanya dulu** lewat `bolehTinggalkanHalaman`: ganti tampilan, pilih orang lain di daftar kiri,
  klik nama di tabel, SETUJUI permintaan (memuat berkas menyetel ulang draf), dan **pindah bagian lewat rel Admin**.
  Tiga yang terakhir dulu membuang isian tanpa bertanya — tombol rel bukan `<a href>`, jadi jaring klik tidak
  melihatnya.
- **Ganti tampilan = berkas dimuat ulang** (`segar`). Tabel bisa baru saja menulis izin orang yang sedang dibuka;
  berkas dengan sidik lama akan ditolak 409 saat disimpan.
- Tampilan dipegang `admin-client` (alasan yang sama dengan `pilihOrang`): pintasan ATUR dari Tinjauan / Pemeriksaan /
  Insiden selalu membuka "Satu orang".

**Sengaja tidak.** Server tidak berubah selain satu subkueri hitung di daftar orang. Excel "Siapa bisa apa", simpan
borongan, kunci, dan audit apa adanya. Antrean permintaan akses tetap di tampilan "Satu orang" (menyetujui = membuka
berkas orangnya); tampilan "Semua orang" hanya menyebut jumlah yang menunggu.

Regresi: `test-pusat-kendali-tahap2.mts` bagian B12–B18 & C13–C24, `test-keluar-belum-tersimpan.mts` B1.

#### 2.4b Rel diringkas 7 Des: 16 menu jadi 10 (nol migrasi, nol endpoint)

**Masalahnya.** Rel Admin 16 baris dalam 5 kelompok — lebih panjang dari layar laptop kantor, dan beberapa baris hanya
berbeda sudut pandang atas hal yang sama.

**Bentuknya.** Yang digabung **wadahnya saja**: `Tab` di `admin-client.tsx` tetap enam belas tujuan, jadi semua pintasan
(`setTab('pemeliharaan')`, `keTab` temuan Pemeriksaan, tombol ATUR) mendarat di tempat yang sama dan isi tiap tab tidak
disentuh. Satu baris rel (`MenuRel`) memegang satu atau beberapa tujuan (`subs`); kalau lebih dari satu, tujuannya
dipilih lewat deret tombol di atas isi.

| Rel baru | Tujuan di dalamnya | Dulu |
|---|---|---|
| **Pusat Akses** | Satu orang · Semua orang · Tinjauan · Promosi | Pusat Akses, Tinjauan, Promosi Peran |
| **Peran** | — | Peran |
| **Sakelar & Pemeliharaan** | Sakelar · Pemeliharaan | Sakelar, Pemeliharaan |
| **Pemeriksaan** | satu halaman: temuan di atas, Status di bawah | Pemeriksaan, Status |
| **Tugas terjadwal** | + kartu Jeda tugas terjadwal | Tugas terjadwal (Jeda dulu di Pemeliharaan) |
| **Drive & Backup** | — | Drive & Backup |
| **Sesi Aktif**, **Insiden**, **Jejak Audit** | — | sama |
| **Komunikasi** | Pengumuman · Email · RIMA | Broadcast, Email, RIMA |

Kelompok rel jadi empat: Akun & Akses · Aplikasi & Sistem · Keamanan · Lainnya.

**Keputusan pemilik (7 Des).** Keamanan (Sesi Aktif, Insiden, Jejak Audit) **tidak** digabung — tiga pertanyaan
berbeda, dibuka saat ada masalah. Peran **tidak** masuk Pusat Akses — aturan vs orang (§2.4a). Promosi ikut masuk Pusat
Akses.

**Yang dijaga.**
- **Lencana tetap di rel.** Pusat Akses = antrean akses + permohonan promosi yang menunggu (Promosi tidak punya baris
  rel sendiri lagi; `PromotionRequestsPanel` melapor lewat `onJumlahMenunggu`). Pemeriksaan & Insiden apa adanya.
- **Deret tombol bertanya dulu** (`pilihSub` → `bolehTinggalkanHalaman`), sama dengan rel. Sakelar Satu/Semua orang
  pindah dari `TabPusatAkses` ke deret itu; berkas & daftar orang dimuat ulang oleh efek yang ikut `tampilan`.
- **Jeda di tempat akibatnya terlihat.** Kartu Jeda pindah ke Tugas terjadwal dan memuat ulang tabel di atasnya; teks
  P1 Pemeliharaan menunjuk ke sana.
- **"Buka Status"** dari temuan menggulir ke bagian Status di halaman yang sama (`#ap-status`).
- **`sa` per tujuan.** Tujuan khusus Super Admin tidak ditawarkan ke peran lain dan menu tanpa tujuan tidak digambar.
  Ini jaring kedua: `/admin` sendiri khusus SUPER_ADMIN (`page.tsx` + `proxy.ts`).
- **RIMA** (`module-menus.ts`): sepuluh menu, tujuan di dalam kurung — dicocokkan `test-tahap-16.mts`.

Regresi: `test-pusat-kendali-tahap2.mts` C25–C32; `test-pusat-kendali-tahap1/3/7/9`, `test-tahap-4/5/8/11/16`,
`test-pemeliharaan-keluar`, `test-drive-terpusat` disesuaikan ke bentuk rel baru.

#### 2.4c Perapian kalimat layar (7 Des)

Permintaan pemilik: kalimat informasi di semua menu Pusat Kendali memakai bahasa Indonesia yang baik dan terdengar
sehari-hari. ±870 kalimat dari 22 layar dan 14 berkas aturan dikumpulkan lalu dibaca; ±150 dibetulkan. Pegangannya:

- **Bahasa Indonesia, bukan campuran.** STATUS KEAMANAN (dulu SECURITY STATUS OVERVIEW), DAFTAR PERIKSA KEAMANAN,
  STATISTIK SESI, STATUS PENGGUNA, Pengumuman (dulu Broadcast), PERISTIWA / RINCIAN / JUDUL di kepala tabel.
- **Tanpa singkatan dan lambang**: "Contoh:" / "misalnya" (dulu "Mis."), "dan" (dulu "&"), kalimat utuh (dulu "→", "≤").
- **Satu kalimat satu gagasan.** Titik koma dan titik dua yang menyambung dua kalimat dipecah.
- **Istilah dalam diganti kata kerja sehari-hari**: "bahan latihan RIMA" (dulu dataset training), "tugas" (dulu cron),
  "pembersihan data lama" (dulu retensi), "dilaporkan" (dulu dikabarkan), "notifikasi" (dulu lonceng), "otomatis"
  (dulu dengan sendirinya), "akses" (dulu wewenang, di kalimat penjelas), "orang ini" (dulu ia).
- **Tanpa pembenaran panjang.** Kalimat yang menjelaskan alasan rancangan dipendekkan jadi akibatnya bagi pengguna.

Nama yang memang nama (Task Scheduler, HSTS, nama berkas dan variabel `.env.local`) tetap. Kalimat untuk pengguna
biasa di luar Pusat Kendali (modal pemeliharaan di tiap tab) tidak disentuh selain pesan bawaan keluar otomatis.

#### 2.4d Email akun opsional + tombol Admin Panel (7 Des, mig `migration-users-email-opsional.sql`)

**Email.** Di edisi kantor email tidak dipakai untuk masuk (login lewat username), pengiriman email tidak terpasang,
dan reset kata sandi lewat Super Admin — tetapi `users.email` `NOT NULL`, jadi admin terpaksa mengarang alamat ("-"
ditolak format). Keputusan pemilik: **kolom boleh kosong** (cara A), bukan alamat karangan otomatis.

- Migrasi hanya melonggarkan kolom ke `NULL`. Indeks uniknya tetap: MySQL mengizinkan banyak `NULL`, jadi email yang
  **diisi** tetap tidak boleh kembar. Tidak ada baris yang diubah.
- `AdminUserCreateBodySchema`: kosong / tidak dikirim = tanpa email; yang diisi tetap harus berformat email (≤ 100
  huruf). Route menulis `NULL` dan melewati pemeriksaan kembar. Kalau migrasinya belum dijalankan, route menjawab 409
  `MIGRASI_BELUM` yang menyebut nama berkasnya — bukan 500 tanpa sebab.
- Layar: "Email (opsional)", tombol Buat akun cukup menunggu username; berkas orang menulis "tanpa email", Kelola User
  (Usulan) menulis "—". Token login tetap berbentuk string (`user.email ?? ''`).
- Pembaca email lain sudah menyaring kosong sejak awal (email promosi, pencocokan pemegang folder Drive di Tinjauan).
- **Kalau suatu saat email dibutuhkan lagi** (aplikasi dibuka untuk umum): wajibkan lagi di skema & modal, minta akun
  yang kosong melengkapi, baru kunci kolomnya `NOT NULL`. Kolom dan fitur emailnya tidak dibuang.

**Tombol.** Reset `.ap-body * { padding: 0 }` sekuat `.btn-prima` (satu kelas) dan dimuat belakangan, jadi menelan
padding PrimaButton ukuran biasa di SELURUH Admin Panel (Batal, Buat akun, Simpan). Ukuran sm/lg selamat karena
aturannya dua tingkat. Satu baris `.ap-body .btn-prima:not([data-size])` mengembalikannya.

Regresi: `npx tsx --env-file=.env.local scripts/test-email-opsional.mts` (31; bagian C MySQL di transaksi ROLLBACK).

#### 2.4e Halaman Pemeriksaan: kartu hanya untuk yang perlu dilihat (7 Des, nol migrasi/endpoint)

Dulu ke-15 pemeriksaan digambar sebagai kartu setinggi isinya dalam satu kisi dua kolom. Satu kartu berincian
panjang meninggalkan ruang kosong di bawah kartu sebarisnya, dan belasan paragraf "bersih" menenggelamkan yang
perlu dibaca. Kini per golongan: temuan merah/kuning tetap kartu (sebaris sama tinggi, `align-items: stretch`),
yang bersih jadi **daftar satu baris per butir** ("Tidak ada masalah · n pemeriksaan") yang rinciannya dibuka per
baris. Isi kartu dan isi baris SATU komponen (`IsiTemuan`) — pintasan "Buka …" tidak ditulis dua kali.
Sumber "backup terakhir" di temuan Backup database ikut dibetulkan: lihat `CONCEPT-drive-terpusat.md` §21.
Regresi: `test-backup-tahan-boot.mts` bagian F.

**W9. Ganti peran tidak lagi menghapus diam-diam. (K)**
- **Aturan tetap.** Pengaturan khusus melekat pada jabatan, jadi ganti peran tetap membersihkannya (keputusan lama).
- **Yang berubah.** Sebelum Simpan, spanduk menyebut tiap menu khusus yang akan hilang beserta hasilnya di peran
  baru, mis. "Pengadaan: Boleh ubah → Hanya lihat".
- **Tawaran.** Tombol "Pasang lagi sesudah ganti peran" (bawaan TIDAK dicentang). Yang dipasang ulang hanya yang
  berbeda dari bawaan peran baru. Ditulis di transaksi yang sama dengan ganti peran, dan dicatat di audit.

### 2.5 Email

**E1. Tab Email menampilkan sakelar yang tak berpengaruh. (K)** Jalur kirim dibuang (INTRANET-DELTA D1-susulan).
Spanduk: "Pengiriman email tidak terpasang di edisi intranet. Pengaturan disimpan tetapi tidak dipakai."

**E2. Log Email pasti kosong. (K + migrasi kecil)** Kode menulis `SKIPPED_NO_PROVIDER`, tapi ENUM
`email_log.status` tidak memuatnya, jadi INSERT ditolak lalu ditelan `catch {}`. Saran:
`migration-email-log-status.sql` + uji: tiap anggota `EmailStatus` ada di ENUM skema.

### 2.6 Retensi

**R1. `email_log` tak pernah dipangkas. (K)** Sesudah E2 ia mulai tumbuh. Masukkan ke `purge-retention`, 12 bulan.

**R2. Ukuran tabel tak terlihat. (K, pilihan)** 10 tabel terbesar dari `information_schema`, baca saja.

### 2.7 Tampilan

**U1. Header Admin tidak memakai `UserBadge`. (K)** Ia punya menu pengguna sendiri dan tanpa tautan Profil.

**U2. Rel disusun ulang.** Lihat §3.

### 2.8 Sakelar & Pemeliharaan

**P1. Cron sengaja tidak tunduk pada sakelar maupun pemeliharaan, tapi layar tidak menyebutnya. (K)** Tambahkan
satu kalimat di Sakelar & Pemeliharaan.

## 3. Susunan rel yang diusulkan

| Grup | Tab |
|---|---|
| Akun & Akses | Pusat Akses · Peran · Promosi Peran · Tinjauan |
| Aplikasi | Sakelar · Pemeliharaan (keluarkan semua, **bekukan penyimpanan**, jeda tugas terjadwal) |
| **Kesehatan Sistem** | Pemeriksaan (lencana) · **Tugas terjadwal** (baru) · Drive & Backup · Status |
| **Keamanan** | **Insiden** (baru, lencana; menggantikan Monitor) · Sesi Aktif · Jejak Audit |
| Komunikasi | Broadcast · Email · RIMA |

Monitor tidak hilang. Grafik login 24 jamnya pindah jadi kartu di atas tab Insiden, karena login gagal adalah salah
satu aturan pantau (A1a/A1b).

## 4. Kesehatan Sistem — rancangan

### 4.1 Tab Tugas terjadwal

| Tugas | Jadwal | Terakhir | Hasil | Keadaan |
|---|---|---|---|---|
| Laporan modul ke Drive | tiap 10 menit | 07:46 | 3 dikirim | hijau |
| Cadangan JSON BLUD | harian 12.00 | kemarin 12:01 | 2 berkas | hijau |
| … | | | | |

Aturan warna:
- **Hijau**: terlambat < 2× interval.
- **Kuning**: ≥ 2× interval.
- **Merah**: ≥ 6× interval, galat terakhir, atau belum pernah jalan.
- Untuk laptop yang dimatikan malam, keterlambatan hanya dihitung pada **jam kerja** (diatur di panel), kalau tidak
  semua cron merah tiap pagi.

Di bawah tabel ada petunjuk tetap: perintah PowerShell §9.3 panduan untuk memeriksa Task Scheduler.

### 4.2 Pemeriksaan

Temuan lama (7, akses) + temuan operasional K1–K6 + J3 (jenis audit kepanjangan, bila ada). Pola tetap P10: judul,
jumlah, keparahan, kalimat ringkas, ke mana pergi, contoh.

### 4.3 Yang dipasang (Tahap 3, 3 Des)

- **Jadwal satu daftar.** `JADWAL_CRON` (`lib/admin/jadwal-cron.ts`, daun) memuat 8 tugas + labelnya. Uji membandingkannya
  dengan folder `app/api/cron` DAN perintah `Pasang-CronPrima` di panduan §9.2; `JADWAL_CRON_DRIVE_MENIT` BBA
  diturunkan dari situ.
- **Denyut.** Tiap route cron memanggil `denganDenyut(endpoint, …)` SESUDAH `verifyCronSecret` (permintaan tanpa
  rahasia tidak menulis apa pun). Hasil dibaca dari balasan route itu sendiri (kode HTTP + JSON → `ringkasHasilCron`),
  ditulis di `finally` ke `app_config` `cron_denyut:<endpoint>`, di luar transaksi, galatnya ditelan. Putaran gagal
  mempertahankan `terakhirOk`.
- **"Belum pernah jalan sejak dipasang"** butuh patokan: `cron_dikenal:<endpoint>` ditanam sekali (INSERT IGNORE)
  saat status pertama dibaca. Sebelum 2× selang lewat sejak itu, keadaannya **menunggu** (abu), bukan merah — tugas
  harian yang baru dipasang siang hari tidak boleh merah sebelum jadwal pertamanya.
- **Jam kerja** di `pusat_kendali_atur` (Zod, bawaan Senin–Jumat 07.00–17.00), diubah di tab Tugas terjadwal, tercatat
  `CONFIG_UPDATE` lama → baru. Tugas harian: selang = satu hari kerja.
- **K2** `postbuild` → `scripts/tulis-versi.mjs` → `.next/prima-versi.json`. Commit dibaca langsung dari `.git`
  (`scripts/versi-git.mjs`, juga dipakai server) tanpa perintah `git`. Tiga keadaan: build lebih muda dari proses =
  **belum dijalankan ulang**; folder ≠ build = **belum di-build**; sama = "Berjalan: abc1234 · dibangun …".
  Waktu mulai proses dari `process.uptime()` (bukan saat modul dimuat).
- **K3** `MIGRASI_WAJIB` (`lib/admin/migrasi-wajib.ts`): berkas → penanda (tabel, kolom, tipe kolom memuat, boleh
  NULL, indeks), diperiksa lewat `information_schema`. Uji: tiap migrasi bertanda WAJIB di CLAUDE.md ada di daftar,
  penandanya disebut berkas itu dan ada di skema acuan.
- **K4/K5** temuan sistem (`lib/admin/kesehatan-aturan.ts`): tugas terjadwal, migrasi, versi, backup, Drive gagal +
  laporan modul bergalat, berbagi Drive (S3), LibreOffice (dua pencari: PK `LIBREOFFICE_PATH`, LKJIP
  `LIBREOFFICE_PROGRAM`). Pemeriksaan kini dua golongan, temuan sistem punya tombol ke tab yang membereskannya. Tab
  Status punya kartu **Mesin & pemasangan** yang tidak ikut menurunkan tingkat keamanan.
- **§5.3** `GET /api/auth/pemeliharaan` membawa `pemeriksaan_merah` khusus SUPER_ADMIN (cache 2 menit per proses);
  angkanya muncul di kartu Admin Panel /menu dan memuat ulang Pemeriksaan bila berubah. Temuan sistem merah yang punya
  `kabar` → `addNotif(NOTIF_SUPER_ADMIN, …, 'KESEHATAN_SISTEM')`, paling banyak satu per temuan per 6 jam lewat klaim
  atomik `klaimLonceng` (INSERT IGNORE lalu UPDATE … WHERE lewat selang — bukan ODKU: dengan FOUND_ROWS mysql2 "baris
  baru" dan "tidak berubah" sama-sama 1, terbukti uji H7).
- **Tidak dikerjakan di tahap ini:** K6 (kartu BBA ditahan) dikerjakan di Tahap 9 (4 Des); selang lonceng belum bisa diatur di panel.

## 5. Bagian bersama

### 5.1 Satu daftar jenis audit

Berkas daun `lib/security/jenis-audit.ts` (**dikerjakan Tahap 1**):

```ts
export const JENIS_AUDIT = Object.keys(RETENSI_PERISTIWA) as AuditEventType[]
export function modulAudit(j: string): ModulAudit | null  // awalan → 'BLUD' | 'BBA' | …
```

Diturunkan dari `RETENSI_PERISTIWA`, bukan mengubah union `AuditEventType` jadi larik: `Record<AuditEventType, …>`
itu sudah memaksa tiap jenis digolongkan (tsc gagal bila lupa), jadi daftarnya pasti lengkap tanpa menyentuh 157
pemakai `writeAuditLog`. Uji C1 membandingkannya dengan anggota union.

Tiga pemakai, masing-masing `Record<AuditEventType, …>`, sehingga TypeScript menolak jenis baru yang lupa
digolongkan:
- `retensi-audit.ts` (sudah ada);
- `GOLONGAN_PANTAU` (§6.2);
- saringan Jejak Audit (J1).

Ditambah uji lebar kolom (J3).

### 5.2 Ambang & pengaturan

Satu kunci JSON `app_config` `pusat_kendali_atur`, divalidasi Zod saat ditulis (pola `bba_pengaturan`). Isinya:
- jam kerja (dipakai K1 dan A4);
- ambang tiap aturan pantau, masa tenang, dan selang lonceng.

Setiap perubahan dicatat `PENJAGA_ATURAN_UBAH` (lama → baru), karena menaikkan ambang diam-diam adalah cara
termudah membutakan pemantau.

### 5.3 Satu jalur kabar

- **Lencana**: ikut tanya 30 detik `PenjagaPemeliharaan` yang sudah ada (khusus SUPER_ADMIN). Jawabannya ditambah
  `{pemeriksaan_merah, insiden_baru_tinggi}`. Tanpa koneksi baru, tanpa SSE.
- **Lonceng** (`addNotif`, SUPER_ADMIN): untuk temuan **merah** Kesehatan Sistem (cron mati, backup basi merah,
  migrasi hilang) dan insiden **Tinggi**. Paling banyak satu per aturan per selang.
- **Kalimatnya** judul + tiga angka (berapa, siapa/apa, sejak kapan), tanpa kiasan.

## 6. Penjaga — mengenali pola dari jejak audit

### 6.1 Cara kerja

```
 audit_log (sudah ada)
      │  dibaca dari titik terakhir, hanya jenis bergolongan (§5.1)
      ▼
 cron /api/cron/penjaga  (tiap 2 menit, ikut berdenyut K1)
      │  aturan per akun + ambang dari pusat_kendali_atur
      ▼
 penjaga_insiden  ──► lencana tab Insiden (§5.3)
                  └─► lonceng SUPER_ADMIN, dibatasi per aturan
```

**Berubah dari Defender revisi 2: cron, bukan menumpang permintaan.** Revisi 2 menumpang permintaan karena
Task Scheduler belum dipercaya. Sekarang ia sudah terpasang dan K1 membuatnya terlihat. Cron tidak memperlambat
permintaan siapa pun dan punya denyut. Penggantinya diterima: pemantau berhenti kalau Task Scheduler mati, tapi
itu langsung jadi temuan merah K1.

Sisa rancangannya tetap:
- **Titik terakhir** (`id` audit terakhir yang dibaca) di `app_config` `penjaga_titik`, jadi tidak ada yang dibaca
  dua kali atau terlewat sesudah server mati semalam.
- **Batas baris per putaran.**
- **Satu putaran sekaligus** lewat `acquireBludLock('penjaga','pemantau')`.
- **Jam.** `audit_log.created_at` sudah jam WIB server MySQL. Jendela waktu & aturan "di luar jam kerja" (A4) membaca
  kolomnya apa adanya, **tanpa `CONVERT_TZ`**. Monitor lama memakainya dan tampil maju 7 jam sampai `97516b8`. Satu
  jebakan lagi dari perbaikan yang sama: kalau kolom diformat dengan alias bernama `created_at`, `ORDER BY created_at`
  mengurutkan teksnya ('30/11' > '01/12'); tulis `ORDER BY audit_log.created_at` atau urutkan lewat `id`.

### 6.2 Aturan (per akun pelaku)

Golongan pantau: `LOGIN_GAGAL`, `BERKAS_DITOLAK`, `UNDUHAN`, `WEWENANG`, `SAKELAR`, `PENYALAHGUNAAN`, atau `null`.
Angka ambang **tidak ditulis di repo**.

| Kode | Yang dikenali | Bahan | Tingkat |
|---|---|---|---|
| A1a | Sandi salah berulang pada satu akun | `LOGIN_FAILED`, `ACCOUNT_LOCKED`, `LOGIN_BLOCKED` | Sedang |
| A1b | Sandi salah pada banyak akun berbeda (tebak beruntun) | sama, dihitung akun berbeda | Tinggi |
| A2 | Berulang ditolak membuka berkas orang lain | `FILE_DOWNLOAD_DENIED` | Tinggi |
| A3 | Unduhan/ekspor borongan satu akun | golongan `UNDUHAN` (`*_DOWNLOAD`, `*_UNDUH`, `*_EXPORT`, …) | Sedang, kabar saja |
| A4 | Perubahan wewenang di luar jam kerja, berulang pada satu sasaran, atau membuka wewenang khusus (W1) | `ACCESS_*`, `ROLE_CHANGE`, `USER_CREATE`, `PASSWORD_RESET`, `PROMOTION_*` (`target_user_id`) | Sedang |
| A5 | Sakelar dimatikan-dinyalakan berulang | `CONFIG_UPDATE` (`app_status_*`), `PEMELIHARAAN_KELUAR` | Sedang |
| A6 | Penyalahgunaan yang sudah dikenali modulnya | `RIMA_QUERY_ABUSE`, `BRUTE_FORCE`, `PROMOTION_BAD_*` | Sedang |
| A7 | **Baru:** Super Admin baru lahir (bootstrap/promosi ke SA) | `PROMOTION_BOOTSTRAP_SUPER_ADMIN`, `ROLE_CHANGE` ke SA | Tinggi, selalu dikabarkan |
| A8 | **Baru (audit 6 Des):** pemantau dilonggarkan — aturan dimatikan, ambang dinaikkan, jendela dipendekkan, masa tenang / abaikan A3 / selang lonceng dipanjangkan | `PENJAGA_ATURAN_UBAH` berpenanda `[MELONGGARKAN: …]` | Tinggi, selalu dikabarkan |

Catatan per aturan:
- A3 bisa sah (cetak akhir bulan), jadi hanya kabar, dengan tombol "abaikan akun ini 7 hari".
- Tingkat naik satu bila dua aturan berbeda menyala untuk akun yang sama dalam satu jendela.
- A7 bergantung pada J3; tanpa kolom yang dilebarkan, peristiwanya tidak pernah ada.
- A8 menutup celah §5.2 ("menaikkan ambang diam-diam adalah cara termudah membutakan pemantau"): dulu perubahan ambang
  hanya tercatat di Jejak Audit tanpa lonceng. Arah perubahan dihitung route (`longgarAtur`) dan ditulis sebagai penanda di
  depan kalimat audit (`detailAturUbah`), jadi A8 tidak menebak dari angka; mengetatkan tidak dihitung. A8 sendiri tidak
  bisa dimatikan — kalau bisa, mematikannya adalah pelonggaran yang tidak terlihat. Penanganan dugaan
  (`PENJAGA_INSIDEN_UBAH`) tetap tidak dipantau.

### 6.3 Satu dugaan, satu baris

- Satu insiden per (kode + akun) selama masih terbuka. Sinyal berikutnya menambah hitungan, bukan baris.
- Yang sudah ditangani/diabaikan tidak dibuka lagi sebelum masa tenang lewat.

### 6.4 Tab Insiden

- **Kartu atas**: login 24 jam (bekas Monitor).
- **Daftar dugaan**: tingkat, aturan, akun, jendela, status.
- **Saat diklik**: baris `audit_log` pemicunya, dibaca langsung lewat rentang `id`, tidak disalin.
- **Tombol**: Periksa, Abaikan (alasan wajib), Selesai, dan pintasan ke Putus sesi / Buka Pusat Akses / Pemeliharaan
  dengan pesan terisi.
- **Kartu terpisah**: pengaturan ambang (§5.2).

### 6.4a Dikerjakan 4 Des (Tahap 7), catatan pelaksanaan

- **Berkas.** Golongan pantau `lib/security/pantau-audit.ts` (`Record<AuditEventType, GolonganPantau | null>`, daun);
  aturan MURNI `lib/admin/penjaga-aturan.ts` (`nilaiPantau`, `tingkatDugaan`, `masihTenang`, `perluLonceng`,
  `kalimatInsiden`, skema ambang); DB `lib/admin/penjaga-data.ts`; cron `/api/cron/penjaga`; layar
  `_panels/TabInsiden.tsx` + `_panels/KartuLogin.tsx`; API `/api/admin/insiden`.
- **Yang menyalakan aturan hanya baris BARU** (id > titik). Baris lama sebatas jendela terpanjang ikut dibaca sebagai
  konteks, tapi tidak pernah menyalakan sendiri — kalau tidak, satu dugaan dinyalakan ulang tiap putaran.
- **Akun A1a/A6** = akun yang dicoba (`user_id`, atau nama yang diketik bila akunnya tidak ada); A2/A3/A4/A5 = pelaku.
  A1b tanpa akun (pelakunya baru dikenali per IP di fase 4).
- **A4** hanya menilai perubahan pada ORANG LAIN (`target_user_id` ada dan ≠ pelaku) — reset sandi sendiri di malam
  hari bukan perubahan wewenang. Tiga sebab: di luar jam kerja (jam kerja §5.2), peran tujuan (`→ X` / `role=X`) ada di
  `WEWENANG_KHUSUS` (W1), atau satu orang diubah ≥ ambang kali dalam jendela. Kelahiran Super Admin diambil A7, bukan A4
  juga (satu peristiwa tidak boleh menaikkan tingkat dirinya sendiri).
- **A5** = `CONFIG_UPDATE` berisi `app_status_* = ` (Sakelar) atau `PEMELIHARAAN_KELUAR`; tulisan cron (tanpa pelaku) tidak.
- **A7** dan **A8** (`tetap`) tidak bisa dimatikan, tanpa ambang, dan tidak pernah ditenangkan.
- **Naik tingkat**: aturan LAIN yang masih terbuka untuk akun sama dengan jendela berjarak ≤ 60 menit.
- **Masa tenang** dihitung dari `ditangani_pada`; A3 yang Diabaikan ditahan `abaikanA3Hari` (bawaan 7).
- **Status**: BARU → DIPERIKSA/SELESAI/DIABAIKAN, DIPERIKSA → SELESAI/DIABAIKAN; yang ditutup tidak dibuka lagi (sinyal
  sesudah masa tenang = dugaan baru). Abaikan wajib alasan ≥ 10 huruf. `UPDATE … AND status = <yang dilihat>` → 409.
- **Pengaturan** `pusat_kendali_atur.penjaga` (ber-`.default`, isian Tahap 3 tetap terbaca). Jam kerja & ambang ditulis
  lewat SATU `ubahAturPusatKendali` (kunci baris) — dua tab yang menyimpan bersamaan tidak saling menghapus bagian lain.
  Angka bawaan ada di kode (aplikasi harus jalan sebelum diatur); panel menyalakan peringatan selama masih bawaan.
- **Lonceng** `addNotif(NOTIF_SUPER_ADMIN, …, 'PENJAGA_INSIDEN')` sesudah commit, satu per aturan per `selangLoncengJam`
  lewat `klaimLonceng` (kini menerima selang). **Lencana**: `insiden_baru`/`insiden_baru_tinggi` di tanya 30 detik
  (SA saja, cache 20 detik), rel Insiden + kartu Admin Panel di /menu ("N INSIDEN TINGGI").
- **Monitor**: grafik + angka 24 jam jadi `KartuLogin`; daftar 200 log & chip penyaringnya dibuang (Jejak Audit).
- **Putaran pertama** (titik belum ada) mulai dari audit 24 jam terakhir. Batas 2000 baris baru per putaran; sisanya
  dibaca putaran berikutnya, titik tidak melompat.
- **Retensi** 1 tahun di `purge-retention`, di luar transaksinya.
- **Tidak dikerjakan**: tombol pintasan "Putus sesi" langsung — pintasannya membuka Sesi Aktif / Pusat Akses /
  Pemeliharaan (pesan terisi); tindakan tetap di tab masing-masing (satu jalur tulis).

**Penjaga Responsif (tindakan otomatis terbatas).** Rancangan final perpanjangan Penjaga: [`CONCEPT-penjaga-respons-otomatis.md`](CONCEPT-penjaga-respons-otomatis.md). Tahap 1 (pencatatan rencana mode `LAPOR`, tabel `penjaga_tindakan`, panel daftar, perluasan A8) terpasang 2026-12-21; tahap 2–4 (eksekusi blokir/kunci/tahan fitur, pencabutan, eskalasi 2× maks 24 jam, uji MySQL) terpasang 2026-12-22.

### 6.5 Fase lanjut (menunggu)

- **Fase 3.** Kejadian yang belum masuk audit (403 pagar modul, 404 alamat dicari-cari, 429): dihitung **di memori**
  per akun, ditulis ke DB hanya saat ambang lewat. Hitungan hilang saat server mati, dan itu diterima.
- **Fase 4, sesudah Nginx + `TRUST_PROXY_HEADERS=true`.** Aturan per IP, blokir IP bertenggat, `limit_req` Nginx.
- **Di luar fitur tapi menentukan:**
  - uji pulihkan cadangan terjadwal;
  - TOTP untuk SUPER_ADMIN;
  - kebiasaan Tinjauan Akses.

## 7. Pemeliharaan & tanggapan

### 7.1 Satu tab, tiga tindakan

| Tindakan | Akibat | Keadaan |
|---|---|---|
| Keluarkan semua (+ tahan login) | semua keluar | ada |
| **Bekukan penyimpanan** | semua tulis 503 `MODUL_BACA_SAJA`; baca, cetak, unduh tetap jalan | baru (Defender fase 2) |
| **Jeda tugas terjadwal** | cron membalas "dijeda" (tetap berdenyut, kuning) | baru, pilihan (P1); berguna saat migrasi |

Bekukan penyimpanan:
- **Mekanisme.** Memakai pesan, jeda, dan hitung mundur yang sudah ada. Saat batas lewat, sakelar seluruh aplikasi
  berpindah ke baca-saja.
- **Pagar.** Alasan wajib ≥ 10 huruf dan tenggat wajib; kembali normal sendiri. Membuka lebih awal oleh SA, tercatat.
- **Pesan bawaan.** Jujur: "Penyimpanan dihentikan sementara untuk pemeriksaan keamanan. Anda masih bisa membuka
  dan mencetak data. Simpan pekerjaan Anda sebelum hitungan selesai."
- **Batas.** Layar menyebut "Pembekuan tidak berlaku untuk SUPER_ADMIN". Tidak ada draf di peramban (komputer
  dipakai bergantian).

### 7.1a Dikerjakan 4 Des (Tahap 8), catatan pelaksanaan

- **Satu sakelar, bukan pagar kedua.** Saat batas lewat, `app_status_global` (+ `_pesan`, `_sampai`) ditulis
  HANYA BACA persis seperti tab Sakelar menulisnya. Semua pagar lama ikut tanpa satu route disentuh: tulis 503
  `MODUL_BACA_SAJA`, spanduk `infoBeku`, kartu /menu, SUPER_ADMIN menembus (`PERAN_TEMBUS_SAKELAR`). `guard.ts` tidak
  diubah.
- **Jadwal** satu baris `app_config` `pembekuan_jadwal` (JSON, nol migrasi): pesan, alasan, dikirim, batas, sampai,
  tahap `MENUNGGU → BERLAKU → SELESAI`, keadaan sakelar sebelumnya, cara selesai. Aturan MURNI
  `lib/security/pembekuan.ts`, DB `lib/security/pembekuan-data.ts`.
- **Pemicu peralihan** = tanya tiap tab ±30 detik (`/api/auth/pemeliharaan`; tab yang hitungannya habis langsung
  bertanya lagi) + cron penjaga tiap 2 menit sebagai cadangan + GET panel. Transaksi hanya bila jatuh tempo; baris
  jadwal `INSERT IGNORE` lalu `FOR UPDATE`, jadi tiap peralihan berlaku sekali. Jadwal menumpang kueri sesi yang sudah
  ada (nol kueri tambahan saat tidak ada apa-apa).
- **Kembali normal** hanya bila sakelar masih persis yang ditulis penghentian ini (HANYA BACA + pesan kita). Kalau SA
  mengubahnya di tab Sakelar selama berlaku, tenggat tidak menimpanya (`DIUBAH`). Batas jatuh saat sakelar
  PEMELIHARAAN = `DILEWATI` (menulis HANYA BACA akan melonggarkan). Server mati sepanjang jendela = `TERLEWAT`.
  HANYA BACA manual yang sudah ada sebelumnya dipulihkan utuh beserta pesannya.
- **Pagar**: alasan ≥ 10 huruf (Zod DAN jalur tulis), tenggat wajib 30 menit–72 jam tanpa nilai cadangan, satu
  penghentian berjalan sekaligus. Membuka/membatalkan lebih awal = SA + alasan.
- **Jejak**: `PEMELIHARAAN_BEKU` — kirim/buka atas nama SA (dihitung aturan A5), mulai/selesai otomatis atas nama
  SISTEM tanpa IP, ditulis sesudah commit (tidak dihitung A5). Golongan pantau SAKELAR, retensi 5 tahun.
- **Layar**: tab Pemeliharaan → kartu "Hentikan penyimpanan sementara" (`KartuPembekuan.tsx`); tab Insiden →
  tombol "Hentikan penyimpanan" mengisi alasan "Dugaan #id …"; tiap tab: hitung mundur lalu spanduk kuning selama
  berlaku, keluar otomatis didahulukan bila keduanya berjalan. Kata "beku" tidak tampil di layar (dijaga uji B21).
- **Regresi**: `npx tsx --env-file=.env.local scripts/test-pusat-kendali-tahap8.mts` (76, bagian C MySQL di
  transaksi ROLLBACK), 24 uji mutasi tertangkap — 3 sempat lolos, semuanya celah pemeriksa kata "beku" (teks JSX
  lintas baris, kalimat bertitik koma, `\n` di literal).

### 7.2 Tanggapan bertingkat

| Tingkat | Tindakan | Akibat | Siapa |
|---|---|---|---|
| 0 | Catat + kabar | tidak ada | otomatis |
| 1 | Putus sesi satu orang / nonaktifkan | satu orang keluar | SA, dari Insiden |
| 2 | Bekukan penyimpanan | semua tulis berhenti | SA |
| 3 | Tutup satu modul | modul itu tertutup | SA, Sakelar |
| 4 | Keluarkan semua + tahan login | semua keluar | SA, Pemeliharaan |

Tidak ada tingkat yang dijalankan mesin tanpa manusia.

### 7.3 Kalau akun SUPER_ADMIN yang dibajak

1. Dari akun SA lain, putus semua sesinya.
2. Di server: `node scripts/setel-sandi-superadmin.mjs`.
3. Bila perlu, Keluarkan semua + tahan login.
4. Baca Jejak Audit akun itu sejak dugaan pertama, dengan saringan J1.

Langkah ini juga ditulis di panduan operasi server.

## 8. Skema usulan

```sql
-- J3 (Tahap 1)
ALTER TABLE audit_log MODIFY event_type VARCHAR(64) NOT NULL;
-- E2 (Tahap 1)
ALTER TABLE email_log MODIFY status ENUM('SENT','FAILED','SKIPPED_TOGGLE','SKIPPED_NO_CREDS','SKIPPED_NO_PROVIDER') NOT NULL;

-- Penjaga (Tahap 7): satu baris = satu dugaan; sinyalnya tetap di audit_log
CREATE TABLE IF NOT EXISTS penjaga_insiden (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  kode           VARCHAR(24)  NOT NULL,
  tingkat        ENUM('RENDAH','SEDANG','TINGGI','KRITIS') NOT NULL,
  status         ENUM('BARU','DIPERIKSA','SELESAI','DIABAIKAN') NOT NULL DEFAULT 'BARU',
  user_id        INT          NULL,
  username       VARCHAR(50)  NULL,
  jumlah         INT          NOT NULL DEFAULT 0,
  audit_awal     BIGINT       NOT NULL,
  audit_akhir    BIGINT       NOT NULL,
  jendela_mulai  DATETIME     NOT NULL,
  jendela_akhir  DATETIME     NOT NULL,
  ringkasan      VARCHAR(255) NOT NULL,
  catatan        VARCHAR(500) NULL,
  ditangani_oleh VARCHAR(50)  NULL,
  ditangani_pada DATETIME     NULL,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_pi_status (status, tingkat, created_at),
  INDEX idx_pi_kode_akun (kode, user_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- dipakai pemantau DAN saringan Jejak Audit (J1)
CREATE INDEX idx_audit_log_event_waktu ON audit_log (event_type, created_at);
```

Nol tabel untuk Kesehatan Sistem: denyut, pengaturan, dan titik baca di `app_config`.

Retensi insiden 1 tahun lewat `purge-retention`. Kalau baris audit yang ditunjuk sudah terpangkas, layar menyebut
"rincian sudah melewati masa simpan". Tidak ada IP, isi permintaan, sandi, atau token yang disimpan.

## 9. Tahapan yang dijalankan (FINAL, 2 Des)

Prinsip tiap tahap:
- **Bawaan = perilaku hari ini.** Tidak ada tahap yang mengubah siapa bisa melihat/menyunting apa sebelum admin
  sendiri mengubahnya.
- **Satu tahap = satu pemasangan di server**, kecuali Tahap 5 (satu pemasangan per modul). Kalau ada yang salah,
  yang ditarik balik cukup satu.
- Tiap tahap selesai bila: uji regresi + uji mutasi lulus, `tsc` + ESLint 0 peringatan, CLAUDE.md & konsep
  diperbarui, push `main`, dan laporan menyebut langkah server (migrasi, Task Scheduler, build ulang).

| Tahap | Isi | Migrasi / langkah server | Selesai bila | Butuh |
|---|---|---|---|---|
| **1 — Betulkan yang keliru** ✅ 2 Des | J3 (kolom audit 64), E2 (status email), S1 + S3 (tab Status jujur, termasuk berbagi Drive), S2, E1 (spanduk), W4, U1, P1, J1 awal (daftar jenis audit runtime §5.1 + saringan modul/tanggal) | `migration-audit-email-lebar.sql` **WAJIB sebelum kode** | bootstrap Super Admin tercatat di audit; checklist Status tidak lagi hijau mati; uji lebar kolom audit di CI | — |
| **2 — Akses mudah diatur** ✅ 2 Des | W6 tabel orang × menu + simpan borongan + Excel "Siapa bisa apa", W7, W8 tugas BLUD/PK/BBA, W9, W2 (Tinjauan memuat menu khusus per orang) | nol | dua akun RUMAH TANGGA bisa dibedakan (Buku Aset vs Pengadaan) dari satu layar, dengan satu Simpan | — |
| **3 — Kesehatan Sistem** ✅ 3 Des | K1 denyut + tab Tugas terjadwal, K2, K3 `MIGRASI_WAJIB`, K4, K5, rel baru §3, jalur kabar §5.3 untuk temuan merah | nol; build ulang menulis `prima-versi.json` | cron yang mati / build lama / migrasi belum jalan tampil merah tanpa membuka PowerShell | Tahap 1 (§5.1) |
| **4 — Izin per menu: fondasi + E-Anggaran** ✅ 3 Des | `lib/akses/aturan-menu.ts` + uji pemindai route generik (§13.1), lalu E-Anggaran (9 menu §13.2) + tugasnya | nol | tiap route tulis E-Anggaran berpagar menu; uji pembanding: semua peran tetap EDIT seperti sebelumnya | Tahap 2 (layar pengaturannya) |
| **5 — Izin per menu: modul lain** | 5a Renaksi ✅ 3 Des · 5b Usulan ✅ 3 Des (panel alur berlantai peran) · 5c IKI ✅ 3 Des · 5d LKJIP ✅ 3 Des — tiap modul satu commit & satu pemasangan, membawa tugas W8-nya | nol | sama seperti Tahap 4, per modul | Tahap 4 |
| **6 — Wewenang & Dashboard** | 6a Dashboard per kartu ✅ 3 Des · 6b W1 + W5 ✅ 3 Des — W1 `WEWENANG_KHUSUS` (tampil di berkas orang & tab Peran + uji pemindai), W5 (pemegang folder Drive di Tinjauan), Dashboard per kartu (§13.2, keputusan #7) | nol | Pusat Akses menyebut wewenang khusus; kartu Dashboard tunduk aturan "sengaja ditutup" | Tahap 5 (menu Laporan/Cetak semua modul) |
| **7 — Penjaga fase 1** ✅ 4 Des | `penjaga_insiden`, cron penjaga, golongan pantau, tab Insiden (menyerap Monitor), pengaturan ambang, aturan A1a–A8 (A8 susulan audit 6 Des) | `migration-penjaga-insiden.sql` + indeks audit **WAJIB sebelum kode**; Task Scheduler baru `penjaga` tiap 2 menit | dugaan tercatat satu baris per akun; lonceng SA untuk Tinggi | Tahap 1 (§5.1, J3), 3 (denyut), 6 (W1 untuk A4) |
| **8 — Bekukan penyimpanan** ✅ 4 Des | §7.1, pintasan dari Insiden (catatan §7.1a) | nol | tulis 503 `MODUL_BACA_SAJA`, baca/cetak tetap jalan, kembali sendiri saat tenggat | Tahap 7 |
| **9 — Pelengkap** ✅ 4 Des | K6, J2, J1 Excel, R1, R2, jeda tugas terjadwal | nol (build ulang saja) | berkas BBA ditahan terlihat dari Admin; jeda tampil kuning, berhenti sendiri di tenggat | — |
| nanti | Fase 3/4 Penjaga, TOTP SA, uji pulihkan cadangan, satukan pengubah PDF | butuh Nginx / keputusan baru | | |

Catatan pelaksanaan Tahap 9 (4 Des):
- **R1** `email_log` dipangkas 12 bulan di transaksi `purge-retention` yang sama (jumlahnya ikut di jejak
  `CRON_PURGE_RETENTION`). **R2** kartu "10 tabel terbesar" di tab Status dari `information_schema` (data + indeks;
  jumlah baris InnoDB disebut perkiraan), tak terbaca = kartu tidak tampil, bukan galat.
- **J1** Unduh Excel Jejak Audit (SA) = semua baris yang cocok dengan saringan layar, paling banyak 5.000, lewat
  `DokTabel`; berkas yang terpotong MENYEBUT jumlah sebenarnya di catatannya. Unduhan dicatat `AUDIT_LOG_UNDUH`
  (golongan pantau UNDUHAN) dan dibatasi 10 per 10 menit. **J2** detail panjang/berbaris dipotong dua baris +
  "selengkapnya".
- **K6** kartu baca-saja di Drive & Backup dari fungsi status BBA yang sama dengan `BbaNav` (tanpa memanggil
  Google); temuan Pemeliharaan kuning bila berkas ditahan ≥ 3 hari (waktu tak terbaca dihitung lama) atau bergalat.
  Tindakan tetap di BBA (butuh izin per lembar). Folder induk belum diatur = bukan temuan.
- **Jeda tugas terjadwal** (keputusan #10): kartu di Pemeliharaan, `app_config` `cron_jeda`, alasan ≥ 10 huruf +
  tenggat wajib 30 menit–72 jam. Tugas yang dijeda tetap dipanggil Task Scheduler; `denganDenyut` menulis denyut
  bertanda `dijeda` dan melewati pekerjaannya, jadi tab Tugas terjadwal kuning, bukan merah. Jeda tak terbaca = tugas
  jalan biasa. Penjaga tidak bisa dijeda. Audit `CRON_JEDA` (dihitung aturan A5 seperti sakelar).
- Regresi `scripts/test-pusat-kendali-tahap9.mts` (53, bagian E MySQL — nilai `cron_jeda` & denyut dipulihkan),
  23 uji mutasi tertangkap. Belum dilihat di peramban.

Kenapa urutan ini:
- **Tahap 1 dulu** karena kecil, dan dua butirnya (J3, E2) membuat jejak hilang diam-diam hari ini.
- **Akses (Tahap 2) sebelum Kesehatan (Tahap 3)** karena itu keluhan yang sedang dialami pemilik, dan layarnya jadi
  alat untuk Tahap 4–5. Kesehatan Sistem tetap ketiga: cron yang mati masih bisa diperiksa lewat `cron.log` sementara
  itu.
- **Dashboard di Tahap 6**, sesudah semua modul punya menu Laporan/Cetak, karena aturan kartunya membaca menu itu.
- **Penjaga sesudah W1**, karena aturan A4 memakai daftar wewenang khusus.

## 10. Keputusan (ditetapkan 2 Des)

Semua butir di bawah sudah ditetapkan supaya tahapan bisa jalan. Butir bertanda **(bawaan)** diambil dari usul
konsep tanpa jawaban khusus pemilik; masih boleh diubah sebelum tahapnya dimulai, dan tahap itu yang menyebutnya
lagi di laporan.

| # | Pertanyaan | Ditetapkan | Dipakai di |
|---|---|---|---|
| 1 | Urutan tahap | §9 di atas (disetujui pemilik) | semua |
| 2 | Penerima kabar | SUPER_ADMIN saja **(bawaan)** — Admin Panel memang khusus SA | Tahap 3, 7 |
| 3 | Jam kerja | Senin–Jumat 07.00–17.00, bisa diubah di panel **(bawaan)** | Tahap 3 (K1), 7 (A4) |
| 4 | Membuka pembekuan lebih awal | satu SA + alasan, tercatat **(bawaan)** | Tahap 8 |
| 5 | Masa simpan insiden | 1 tahun **(bawaan)** | Tahap 7 |
| 6 | Kanal luar (surel/WA) | tidak; lencana + lonceng saja — email tidak terpasang di intranet **(bawaan)** | Tahap 3, 7 |
| 7 | Izin per menu semua modul; kartu Dashboard tanpa akses modul | semua modul ikut (§13.2, termasuk Usulan berlantai peran). Dashboard: **"tidak punya akses modul" ≠ "sengaja ditutup"** — kartu tetap tampil bagi pemegang Dashboard, tertutup hanya bila menu Laporan/Realisasi orang itu sengaja diatur Tutup di modulnya atau kartunya ditutup di menu Dashboard (disetujui pemilik) | Tahap 4–6 |
| 8 | W1 per orang | cukup ditampilkan dulu **(bawaan)**; yang memang perlu per orang (Pagu BLUD Usulan, Pengaturan tiap modul) sudah jadi menu di §13 | Tahap 6 |
| 9 | Tab Email | spanduk, tidak disembunyikan **(bawaan)** | Tahap 1 |
| 10 | Jeda tugas terjadwal | ya, sebagai pilihan di Pemeliharaan **(bawaan)** | Tahap 9 |
| 11 | Excel jejak audit | ya, lewat `DokTabel` **(bawaan)** | Tahap 9 |
| 12 | Pemeriksaan berbagi Drive | saat tombol Uji + pengingat kuning > 30 hari, tanpa cron harian **(bawaan)** | Tahap 1, 6 |
| 13 | Bawaan menu baru §13 | semua tetap "boleh ubah" seperti hari ini; admin mempersempit sendiri **(bawaan)** | Tahap 4–5 |
| 14 | Daftar tugas W8 | draf tabel W8 dipakai; tiap modul ditunjukkan ke pemilik saat tahapnya dikerjakan sebelum dipasang **(bawaan)** | Tahap 2, 4–5 |
| 15 | W9 "pasang lagi" saat ganti peran | bawaan tidak dicentang **(bawaan)** | Tahap 2 |

## 11. Yang diputuskan TIDAK dikerjakan

- Penyaring serangan (WAF) di dalam aplikasi; tempatnya di depan aplikasi.
- Pembekuan atau pemutusan otomatis untuk seluruh kantor.
- Aturan/blokir per IP sebelum Nginx terpasang.
- Menyimpan isi permintaan mencurigakan.
- Menulis sinyal per permintaan ke tabel.
- SSE untuk kabar.
- Draf peramban saat pembekuan.
- Mengganti `audit_log`.
- Tombol "perbaiki otomatis" di Pemeriksaan.

## 12. Risiko & jebakan

| Risiko | Tanganan |
|---|---|
| Dugaan keliru akhir bulan (cetak, impor) | A3 kabar saja; abaikan akun 7 hari; ambang disetel dari data 2 minggu |
| Ambang dinaikkan diam-diam | tercatat `PENJAGA_ATURAN_UBAH` |
| Semua cron merah tiap pagi (laptop mati malam) | keterlambatan hanya dihitung di jam kerja |
| Denyut ditulis di dalam transaksi pengirim Drive | di `finally`, di luar transaksi (ingat kebuntuan folder 08) |
| Panel menggantung karena layanan luar | Admin hanya membaca DB & berkas lokal |
| Berkas daftar menyeret mysql2 ke peramban | `jenis-audit`, `JADWAL_CRON`, `WEWENANG_KHUSUS` = berkas daun |
| Daftar peran disalin lalu berbeda | `WEWENANG_KHUSUS` mengimpor konstanta asal + uji pemindai |
| Akun SA dibajak mengubah ambang/menembus beku | §7.3; perubahan ambang terjejak; TOTP nanti |
| Jenis audit baru kepanjangan | uji lebar kolom (J3) |
| Angka ambang terbaca publik | di `app_config`, tidak di repo |
| Jendela waktu pemantau bergeser 7 jam | `audit_log.created_at` sudah WIB; tanpa `CONVERT_TZ` (§6.1) |
| Folder Drive dibuka publik sesudah Uji terakhir | pengingat Uji > 30 hari (S3); keputusan #12 |
| Lonceng tumpah ruah | satu per aturan per selang |
| Modul baru per menu mengunci orang di tengah bulan | bawaan = perilaku hari ini + uji pembanding semua peran × menu (§13.1 no. 1) |
| Route tulis lupa dipagari menu | uji pemindai folder per modul (§13.1 no. 2) |
| Simpan borongan W6 menimpa simpanan admin lain | `FOR UPDATE` per orang + sidik jari per orang; satu basi = seluruhnya 409 |
| Tugas W8 tertinggal saat menu modul bertambah | uji: kunci tugas ⊆ `MENU_*` + tiap menu baru wajib disebut di tugas atau ditandai sengaja tidak |

## 13. Izin per menu untuk modul lain (W3)

### 13.1 Aturan yang berlaku untuk semua modul

1. **Nol perubahan perilaku saat dipasang.** Bawaan tiap peran = keadaan hari ini, yaitu pemegang akses modul boleh
   mengubah semuanya. Admin yang lalu mempersempit lewat W6/W8. Ini sengaja BERBEDA dengan BBA Tahap A (yang
   menurunkan grant jadi LIHAT): di sana pemiliknya meminta, di sini memasang kode tidak boleh tiba-tiba mengunci
   orang di tengah bulan. Uji pembanding: `izinMenu(peran, menu)` tanpa penimpa = EDIT untuk tiap peran yang hari ini
   bisa masuk, kecuali menu baca saja.
2. **Pagar di route, bukan di tombol (L82).** Tiap handler tulis memanggil `tolakKecualiEdit(…, menu)` sesudah guard
   modul dan sebelum membaca isian. Uji pemindai folder (pola `test-bba-peran` C3) gagal bila ada handler
   POST/PUT/PATCH/DELETE di `app/api/<modul>` yang tidak memanggilnya atau tidak terdaftar sebagai pengecualian beralasan.
3. **Ikut di semua pintu lain (L69).** Pintu itu:
   - layar (`izinLayar…`): tombol disembunyikan atau dimatikan dengan sebab;
   - RIMA provider modul;
   - `/api/laporan-drive/tautan`: "Buka di Drive" mengikuti izin menu Cetak modul itu;
   - ringkasan `/dashboard`;
   - Tinjauan (W2) dan Excel "Siapa bisa apa" (W6).
4. **Satu bentuk aturan.** Penyelesai generik baru `lib/akses/aturan-menu.ts` (berkas daun) menerima
   `{ menus, tabel, bacaSaja, selaluTerbuka, bawaanTakTerdaftar, tugas }` dan memulangkan `izinMenu`/`bolehEdit`/
   `bolehBuka`. Dengan itu `peran.ts` modul baru cukup berisi data, dan sisi server cukup satu `petaIzinModul(appKey)`.
   BLUD/PK/BBA boleh pindah belakangan. Pindahnya harus dibuktikan dengan pembanding keluaran lama vs baru untuk
   semua peran × menu; kalau tidak terbukti, dibiarkan.
5. **Lantai peran tetap lantai.** Wewenang yang sengaja hanya untuk SA/ADMIN tidak bisa ditembus lewat matriks.
   Bentuknya `editHanyaPeran`, seperti Master Pejabat PK. Contohnya `MASTER_HAPUS_ROLES` E-Anggaran dan buka FINAL
   IKI (SA). Daftar lantai ini sama dengan W1, jadi cukup ditulis sekali.
6. **Satu commit per modul.** Commit memuat registry, route, layar, RIMA, uji, dan CLAUDE.md. Satu modul baru selesai
   bila semua pintunya kena.

### 13.2 Usulan menu per modul

Nama menu mengikuti yang tertulis di layar modul. Daftar route diambil dari `app/api/<modul>` pada 2 Des.

**E-Anggaran (`new_econtrolling`)** — 27 route, paling banyak jalur tulis, jadi dikerjakan pertama.

| Menu | Route tulis | Catatan |
|---|---|---|
| Master | `master/*` (termasuk lengkapi, rapikan, init-renaksi, asal, import) | hapus entri tetap lantai SA/ADMIN |
| Rekening | `rekening`, `rekening/import` | menjalar ke RKO & Realisasi lewat jalur Simpan Rekening; yang menilai izinnya Rekening |
| RKO | `ssk`, `ssk/perubahan`, `ssk/import` | Buat Perubahan ikut di sini |
| Realisasi | `realisasi`, `realisasi/import`, `realisasi/nomen` | |
| Tutup Bulan | `realisasi/tutup-bulan` | dipisah dari Realisasi: pemilik dulu memutuskan "= hak simpan realisasi, biar mudah"; dengan menu sendiri, bawaannya tetap sama dan admin bisa mempersempit bila perlu |
| Pendapatan & CRR | `pendapatan/*` | |
| Laporan & Beranda | — | baca saja |
| Cetak | — | baca saja; menentukan "Buka di Drive" |
| Pengaturan | `reset` | Reset & hapus versi; bawaan tetap EDIT (perilaku hari ini, keputusan #13) |

**Dikerjakan 3 Des (Tahap 4)** — `lib/akses/aturan-menu.ts`, `lib/kinerja/peran.ts`, pemindai `scripts/_pagar-menu.mjs`.
- **Temuan saat memetakan "perilaku hari ini":** layar (`canEdit`) menampilkan Simpan hanya untuk 7 peran bawaan modul,
  sedangkan API menerima tulisan dari siapa pun yang lolos `hasAppAccess` — termasuk akun ber-grant di luar 7 peran
  itu. Pemilik memilih mengikuti layar: peran tak terdaftar = Lihat (celah API tertutup; Ubah bisa dibuka per orang).
- **Pengaturan** = tertutup bawaan untuk peran di luar SA/ADMIN dan Ubah berlantai SA/ADMIN (hari ini tab & route
  `reset` hanya untuk mereka). Admin boleh membukanya Lihat per orang: pratinjau Reset ikut izin Lihat.
- **Laporan & Beranda** tidak bisa ditutup (pintu modul, pola Rencana BBA). Karena itu endpoint BACA E-Anggaran
  tetap di tingkat modul — datanya juga tampil di Laporan — kecuali pratinjau Reset.
- Tugas sesuai draf W8 (keputusan #14, disetujui 3 Des): Operator Realisasi · Penyusun RKO · Pemantau.

**Rencana Aksi (`rencana_aksi`)**

| Menu | Route tulis | Catatan |
|---|---|---|
| Data Entry | `rencana-aksi` POST/DELETE (baris + pagu sumber) | 5 tingkat jadi SATU menu; per tingkat dinilai berlebihan |
| Realisasi | `rencana-aksi` PATCH `quarter`, `bulan-realisasi`, `bulan-bulk`, `reset-realisasi` | route-nya sama dengan Data Entry, jadi pagarnya dipasang per `action` di dalam handler. `targets` & `jenis` dinilai dari layar pemanggilnya saat dikerjakan: menu tempat tombolnya berada yang menentukan |
| Impor | `import` | |
| Pagu Perubahan | `pagu-perubahan` | babak Perubahan pagu Renaksi |
| Pengaturan | `lock`, `duplikasi` | Kunci Periode & Duplikasi Tahun |
| Cetak | — | baca saja |

`pagu-rko` hanya baca (pembanding), jadi tidak dipagari.

Dikerjakan 3 Des (Tahap 5a), catatan yang menyimpang dari tabel di atas:
- **Bawaan = semua pemegang akses Ubah** (`bawaanTakTerdaftar: 'EDIT'`) — hari ini layar & API Renaksi tidak
  membedakan peran sama sekali. Pengaturan (Kunci Periode, Duplikasi Tahun) tertutup bawaan & Ubah berlantai
  SA/ADMIN, sama dengan hari ini; Reset Realisasi = lantai admin **dan** Ubah Realisasi.
- **Realisasi (Indikator) tidak bisa ditutup**: ia halaman depan modul (pola Laporan E-Anggaran). Cetak baca saja.
- `targets` & `jenis` = Data Entry (tombolnya di sana); sisa PATCH = Realisasi, lewat `MENU_AKSI_PATCH` sesudah
  `action` terbaca — isian rusak tetap 400 lebih dulu.
- Layar: `_lib/izin.tsx` (`useIzinRenaksi`) + `KunciMenu` (`components/ui/KunciTulis.tsx`) — menu Lihat mengunci
  tombol `menulis` dengan sebab menunya; pembekuan modul tetap menang. Isian Indikator tetap bisa diketik, Simpannya
  yang mati. "Buka di Drive" Cetak gabungan ikut menu Cetak; Matriks Bulanan tetap.
- Endpoint BACA Renaksi tetap di tingkat modul (dipakai Realisasi yang selalu terbuka).
- Tugas (W8, disetujui 3 Des): Penyusun Renaksi · Pengisi Realisasi · Pemantau.

**IKI (`iki`)**

| Menu | Route tulis | Catatan |
|---|---|---|
| Dokumen | `iki`, `[id]`, `duplicate`, `salin-tahun`, `import-*`, `versi/restore` | |
| Finalisasi | `[id]/finalize` POST | buka FINAL (DELETE) tetap lantai SA |
| Templat | `templat` | |
| Unduh | `export-log` | baca saja |

- Dipasang 3 Des (Tahap 5c). Aturan di `lib/iki/izin-menu.ts` — `lib/iki/peran.ts` sudah dipakai peran KOLOM tabel
  Custom. Dokumen = pintu modul (tak bisa ditutup); `import-excel` (pembaca saja, gunanya membuat dokumen) ikut
  Dokumen; `export-log` dijaga `tolakKecualiLihat(…, 'unduh')`. Buka FINAL = lantai SA/ADMIN DAN Ubah Finalisasi.
- Layar: Unduh ditutup = tombol Unduh Zip/PDF/Excel, "Buka di Drive", dan aksi dock hilang (tautan Drive server
  ikut menu Unduh). Pulihkan versi kini tombol `menulis` (ikut pembekuan modul juga).
- Tugas (W8, disetujui 3 Des): Penyusun IKI (Dokumen + Templat) · Penyusun & Pengesah (+ Finalisasi) · Pemantau.

**LKJIP (`lkjip`)**

| Menu | Route tulis | Catatan |
|---|---|---|
| Dokumen | `lkjip`, `[id]`, `section`, `block`, `ganti`, `impor`, `versi`, `versi/restore` | |
| Finalisasi | `[id]/finalize` | |
| Hapus dokumen | `lkjip` DELETE | hari ini "hak modul, tanpa batas peran" (keputusan pemilik 6 Nov); jadi menu sendiri dengan bawaan EDIT, sehingga bisa dipersempit tanpa mengubah keputusan itu |
| Unduh & Pratinjau | `[id]/generate`, `versi/arsip` | baca saja |

- Dipasang 3 Des (Tahap 5d), aturan di `lib/lkjip/izin-menu.ts`. Dokumen = pintu modul. Dokumen Lihat di editor =
  mode baca yang sama dengan FINAL (satu bendera `readOnly`), plus spanduk sebabnya; Finalisasi tetap ditawarkan.
  `generate` & `versi/arsip` dijaga `tolakKecualiLihat(…, 'unduh')`; "Buka di Drive" ikut menu Unduh.
- Tugas (W8, disetujui 3 Des): Penyusun LKJIP (Dokumen) · Penyusun & Pengesah (+ Finalisasi) · Pemantau. Hapus
  Dokumen sengaja di luar semua tugas: bawaannya tetap Ubah, tugas penyusun menjadikannya Lihat.

**Usulan Kebutuhan (`usulan_aset`)** — ikut, dengan satu aturan tambahan: **izin menu hanya bisa MEMPERSEMPIT,
tidak bisa membuka langkah alur.** Usulan berjalan berjenjang (sub-bidang mengusulkan → Admin menelaah → Kasubag →
Kabag memutus) dan dibatasi sub-bidang. Kalau "Ubah Antrian Admin" diberikan ke akun sub-bidang, alurnya tetap
menolak, jadi menawarkannya sama saja berbohong ke admin. Karena itu panel alur memakai lantai peran
(`editHanyaPeran`, pola Master Pejabat PK), sedangkan panel pengelolaan bebas diatur.

| Menu (panel layar) | Jenis | Catatan |
|---|---|---|
| Buat & Usulan Milik (`buat`, `milik`, `tracking`) | alur | lantai: peran sub-bidang/bidang yang hari ini boleh mengusulkan |
| Antrian Bidang (`bidang-antrian`, `bidang-data`) | alur | lantai: peran bidang |
| Antrian Admin & Data Usulan (`antrian`, `semua`, `data-admin`, `data-usulan`) | alur | lantai: ADMIN/SA; putusan Kasubag/Kabag tetap ikut perannya |
| Rekap & Rekap Verifikasi (`rekap`, `rekap-verif`) | baca saja | bisa ditutup per orang |
| Pagu BLUD (`set-pagu`) | pengelolaan | pindahan `PERAN_PENGUBAH_PAGU` (W1); bawaan tetap SA/ADMIN/PROGRAM |
| Batas Waktu (`batas-waktu`) | pengelolaan | |
| Hapus Usulan (`hapus-usulan`) | pengelolaan | |
| Kelola User (`kelola-user`) | pengelolaan | panel ini tetap terpisah dari Pusat Akses (aturan CLAUDE.md); yang diatur hanya siapa boleh membukanya |

Dikerjakan 3 Des (Tahap 5b), keputusan pemilik dan yang menyimpang dari tabel di atas:
- **Sembilan menu**: Pengajuan · Review Bidang · Telaah Admin · Verifikasi · Rekap (baca saja) · Pagu BLUD · Batas Waktu ·
  Hapus Usulan · Kelola User. Dashboard = pintu modul, bukan menu. Panel sidebar dari SATU `panelUsulan`
  (`lib/usulan/peran.ts`) untuk layar DAN RIMA; dibuktikan sama dengan `getPanels` lama untuk 27 peran.
- **Lantai alur** lewat aturan generik baru `hanyaUntukPeran` (`lib/akses/aturan-menu.ts`): di luar daftar peran
  menu selalu Tutup dan penimpa diabaikan — matriks hanya menawarkan Tutup. Berlaku untuk lima langkah alur, Hapus
  Usulan, dan Kelola User. Pagar peran sebaris di route tetap ada.
- **Pagu BLUD & Batas Waktu bisa dibuka per orang** (keputusan pemilik): `POST /api/config` menilai kunci
  `pagu_blud_*` & `batas_*` lewat izin menu Usulan (`AturanConfig.menuUsulan`), bukan daftar peran.
  `bolehTulisConfig` dibuang.
- **Batas Waktu ikut layar** (keputusan pemilik): API dulu juga menerima Kasubag/Kabag; kini bawaan SA/ADMIN.
  **Hapus Usulan** sama: Kasubag/Kabag dulu bisa menghapus usulan siapa pun lewat API tanpa panelnya; kini hanya
  SA/ADMIN (draft milik sendiri tetap lewat Pengajuan).
- **Kelola User**: `PATCH /api/admin/users` untuk ADMIN ikut menu Kelola User; Super Admin tidak.
- "Rekap di Drive" ikut Telaah Admin atau Verifikasi (tempat tombolnya).
- Tugas (W8, disetujui 3 Des): Pengusul · Penelaah · Verifikator · Pengelola Pengaturan (Pagu, Batas Waktu, Hapus) ·
  Pemantau. Review Bidang & Kelola User sengaja di luar tugas.

**Dashboard (`dashboard`)** — baca saja, menu = kartu per modul (Usulan, E-Anggaran, BLUD, Renaksi, Realisasi
Kinerja), pilihan hanya Lihat/Tutup.
- **Keadaan hari ini (temuan, diperiksa 2 Des).** `GET /api/dashboard` hanya menjaga `isDashboardRole`, ditambah
  pagar BLUD (`petaIzinBlud` + sakelar Realisasi). Angka Usulan, E-Anggaran, dan Renaksi tampil kepada siapa pun
  yang memegang akses Dashboard, walau ia tidak punya akses modul itu. Mungkin memang disengaja (ringkasan untuk
  pimpinan), tapi tidak tertulis di mana pun.
- **Diputuskan (keputusan #7, disetujui pemilik 2 Des): disengaja, dan kini ditulis sebagai aturan.**
  **"Tidak punya akses modul" ≠ "sengaja ditutup".**
  - Tidak punya akses modul → kartu **tetap tampil** bagi pemegang Dashboard (perilaku hari ini). Alasannya: Kabag
    belum tentu punya akses E-Anggaran/Renaksi; menyembunyikan kartu memaksa admin memberi akses modul (yang bisa
    sampai menyunting) hanya supaya pimpinan melihat satu angka gabungan. Itu lebih tidak aman.
  - **Sengaja ditutup** → kartu tertutup: menu Laporan/Realisasi orang itu di modulnya diatur Tutup (penimpa peran
    atau orang bernilai `TIDAK`), ATAU kartunya ditutup di menu Dashboard.
  - Pagar BLUD hari ini (`bolehSerapanBlud`: Realisasi ditutup = serapan tidak tampil) sudah berbentuk aturan ini,
    jadi tidak dilonggarkan.
  - Server **tidak menghitung** kartu yang tertutup (pola `bolehSerapanBlud`) — menghitung lalu menyembunyikan tetap
    mengirim angkanya ke peramban.
  - Halaman rincian `/dashboard/[modul]` memakai aturan yang sama, karena isinya tabel rekap yang lebih rinci.
  - Fungsi penentunya satu, `kartuDashboardTerbuka(peta Dashboard, peta izin modul)`, dipakai route ringkasan DAN
    route rincian, diuji per modul × keadaan (tanpa akses / LIHAT / ditutup di modul / ditutup di Dashboard).
  - **Dipasang 3 Des (Tahap 6a).** Menu modul pasangan tiap kartu (`MENU_MODUL_KARTU`, `lib/dashboard/kartu.ts`):
    Usulan → Rekap, E-Anggaran → Laporan, BLUD → DPA (serapan tetap ikut Realisasi), Renaksi → Cetak, Realisasi
    Kinerja → Realisasi Renaksi. "Sengaja ditutup" dibaca dari penimpa TERSIMPAN (peran/orang = TIDAK), bukan izin
    terhitung — bawaan "tidak punya akses" justru yang tidak boleh menutup kartu. Laporan E-Anggaran & Realisasi
    Renaksi pintu modulnya (Admin Panel tak menawarkan Tutup), jadi dua kartu itu hanya bisa ditutup di menu Dashboard.

### 13.3 Urutan

Mengikuti §9: Tahap 2 (W6–W9 untuk BLUD, PK, BBA) → Tahap 4 (fondasi `aturan-menu.ts` + E-Anggaran) → Tahap 5
(Renaksi → Usulan → IKI → LKJIP, satu pemasangan per modul) → Tahap 6 (Dashboard per kartu). Dashboard terakhir
karena aturan kartunya membaca menu Laporan/Realisasi semua modul.
