# Konsep: Lanjutan Buat Otomatis Form PK — pengamanan data, kesiapan unit, dan jejak audit

Status: **SUDAH DIKERJAKAN & DIUJI LIVE 2 Jan 2027** — butir 1–16 selesai. Bukti: uji unit/statis `scripts/test-pk-buat-otomatis.mts` 152 lulus, uji retensi audit 49 lulus, `tsc`, ESLint, check:* dan `npm run build` lulus. **Live 2 Jan 2027** di DB lokal `prima_db_3`: migrasi `docs/migrations/migration-pk-buat-otomatis-lanjutan.sql` dijalankan (`batch_id CHAR(36) NULL` + indeks `idx_pk_dokumen_batch` ada); uji endpoint batch + batal 10 lulus/0 gagal (tanpa sesi 401, batch 2026 membuat DRAFT ber-`batch_id`, batch duplikat `sudah_ada`, batal menghapus DRAFT dan melewati dokumen orang lain/id tak ada/DRAFT manual, batal ulang dilewati, audit `PK_BUAT_OTOMATIS_BATAL` + `PK_DOKUMEN_DELETE`); E2E Chrome CDP `scripts/test-ui-buat-otomatis.mjs` tahun 2026 **13 lulus/0 gagal** (membuat 1 DRAFT Kabag Renbang, unduh CSV, bersihkan lewat batal; DRAFT 2026 nol sisa). Server uji lokal memakai `TURNSTILE_FAILOPEN=true` + akun sementara yang dihapus sesudahnya. Live 2 Jan 2027 tahap 2 (server lokal yang sama, 20 lulus/0 gagal): `banding-tahun-lalu` (401 tanpa sesi; tanpa dokumen 2025 → dokumen null; dengan dokumen 2025 sementara → dokumen dipilih, 14 baris, ringkasan baru 14; tahun 2019 → 400); `kualitas-master` (401; 2026 → total 242 temuan 3; 2099 → kosong; 2019 → 400); 409 `PK_DATA_BASI` (POST dan PATCH dengan sidik salah → 409 + `sidik_baru`; PATCH dengan `konfirmasi_data_basi=true` → 200); rate limit berbobot (3 × 100 unit lolos, unit ke-301 → 429 `Retry-After: 60`). Dokumen dan akun uji sementara sudah dihapus. Live 2 Jan 2027 tahap 3: data kotak pasir 2099 disiapkan dengan menyalin data 2026 (`pk_program` 30, `pk_sasaran` 117, `rencana_aksi` 47, `pk_pejabat` 20); kesiapan 2099 → Kabag Renbang 14 lampiran cocok, pejabat lengkap, BLUD `VERSI_TIDAK_ADA`; E2E Chrome CDP default tahun 2099 **13 lulus/0 gagal** (membuat 1 DRAFT Kabag Renbang, unduh CSV, bersihkan lewat batal). Sesudah uji semua data 2099 di empat tabel sumber, `pk_dokumen` 2099, audit/akun uji sementara, dan `blud_locks` 2099 dihapus (terverifikasi nol).

Dokumen ini menggabungkan usulan lanjutan untuk fitur **Buat otomatis Form PK** (mode satu unit
dan mode banyak unit). Rujukan utama:

- `docs/konsep/pk/CONCEPT-pk-buat-otomatis-pj.md` §5 dan §8 (alur, lampiran, anggaran, BLUD,
  batch banyak unit).
- `docs/konsep/pk/CONCEPT-pk-draft-selaras.md` (dokumen DRAFT tahu Renaksi/Master berubah).
- `docs/konsep/pk/CONCEPT-pk-peran.md` dan `app/api/perjanjian-kinerja/_guard.ts` (gerbang akses).
- `docs/konsep/pk/CONCEPT-pk-tautan-indikator-renaksi.md` (`renaksi_id` pada lampiran).

Urutan di bawah adalah urutan **nilai**, bukan urutan wajib pengerjaan. Fase pengerjaan ada di
§18.

---

## 0. Ringkasan nilai dan urutan

| No | Butir | Sumber ide | Nilai utama | Data/migrasi |
|---|---|---|---|---|
| 1 | Konfirmasi sebelum Terapkan ke form | Usulan pemilik | Mencegah baris manual hilang | Tidak ada |
| 2 | Panel Kesiapan semua unit | Usulan pemilik, digabung peringatan pejabat | Tahu unit siap sebelum memilih | Tidak ada |
| 3 | Percepat dan amankan batch besar | Ide tambahan | Kurangi query berulang, progres bertahap | Tidak ada |
| 4 | Deteksi bentrok antar-PK | Usulan pemilik | Cegah anggaran dobel | Tidak ada |
| 5 | Jejak audit penerapan dan Simpan | Usulan pemilik, digabung audit unit gagal/dilewati | Pertanggungjawaban keputusan | Tidak ada (event audit baru) |
| 6 | Rincian nominal per baris anggaran | Usulan pemilik | Angka bisa diperiksa sebelum Simpan | Tidak ada |
| 7 | Tindak lanjut Perlu dicek dan batch gagal | Usulan pemilik, digabung | Putus bolak-balik buka-tutup modal | Tidak ada |
| 8 | Peringatan data basi | Usulan pemilik | Cegah menerapkan data lama | Tidak ada |
| 9 | Kontrol per entitas mode Dengan BLUD | Usulan pemilik | Lepas entitas BLUD tertentu | Tidak ada |
| 10 | Peringatan kualitas Master | Usulan pemilik | Ketidakcocokan diketahui lebih awal | Tidak ada |
| 11 | Uji browser end-to-end batch | Ide tambahan | Jaga perilaku modal nyata | Tidak ada |
| 12 | Banding dengan PK tahun lalu | Usulan pemilik | Perubahan tahunan lebih mudah diperiksa | Tidak ada |
| 13 | Pemilih unit: cari dan hierarki | Usulan pemilik, digabung | Pemilihan cepat saat unit banyak | Tidak ada |
| 14 | Batalkan DRAFT hasil Buat otomatis | Ide tambahan | Pulihkan salah pilih sekaligus | `pk_dokumen.batch_id` |
| 15 | Ekspor ringkasan batch CSV | Ide tambahan | Arsip dan serah terima | Tidak ada |
| 16 | Batas laju berbasis jumlah unit | Ide tambahan | Lindungi DB dari batch berulang | Tidak ada |

**Fase yang diusulkan:**

- **Fase 1 (paling mendesak):** butir 1–4. Menyangkut kehilangan data, kesiapan data, beban batch,
  dan hitungan dobel.
- **Fase 2 (akuntabilitas dan kejelasan):** butir 5–8.
- **Fase 3 (kualitas dan kenyamanan):** butir 9–13.
- **Fase 4 (pemulihan dan operasi):** butir 14–16.

---

## 1. Asas keamanan bersama

Semua butir wajib mengikuti pagar yang sudah berlaku di modul PK. Butir yang menambah route,
payload, tabel, atau event audit wajib memperbarui SEMUA jalur terkait dalam satu rangkaian
perubahan (L69), termasuk route, skema Zod, layar, uji, `docs/schema-mysql.sql`, migrasi, dan
dokumen.

1. **Gerbang route berurutan:** `getSession()` → `pkMati(session.role)` → izin menu
   (`bolehEditMenu` untuk tulis; `bolehBukaMenu`/`bolehLihatSalahSatu` untuk baca) → `pkRateLimit`
   → validasi Zod (`safeParse`) → service. Route baca juga wajib memakai session, sakelar
   maintenance, izin menu, dan rate limit.
2. **Server sumber kebenaran.** Pilihan centang, konfirmasi dialog, sidik data, dan metadata
   klien hanya membantu pengguna. Server tetap memvalidasi unit, tahun, jenis, lampiran, anggaran,
   `renaksi_id`, dan hak akses. Jangan pernah memakai data klien untuk keputusan otorisasi.
3. **Tidak ada SQL rakitan.** Semua nilai lewat parameter terikat; `LIMIT`/`OFFSET` memakai
   `sqlInt`; daftar `IN (...)` dibatasi panjangnya; query daftar dokumen dibatasi tahun + jenis.
4. **Tulis tetap atomik dan terkunci.** Jangan melemahkan `tolakGanda`, kunci tahun
   `acquireBludLock(tx, 'pk_dokumen', String(tahun))`, atau CAS `pk_dokumen.version`. Fungsi baru
   yang menulis wajib memakai `withTransaction`/`bulkInsert`; kunci diambil sebagai perintah
   pertama transaksi (L84/L69).
5. **Audit tidak boleh dihapus.** `writeAuditLog` tetap silent-fail seperti sekarang. Setiap
   `eventType` baru wajib didaftarkan di `lib/security/auditlog.ts`, digolongkan di
   `lib/security/retensi-audit.ts` (`P` = perubahan data, retensi panjang; `S` = akses/ringkas),
   dan dipetakan di `lib/security/pantau-audit.ts`. `detail` audit harus satu baris, dibatasi
   panjangnya, bebas token/sandi/NIP, dan tidak dipakai untuk otorisasi.
6. **PII minimum.** Panel, riwayat, dan audit tidak menambah nama/NIP pejabat ke respons atau log.
   Data yang sudah tampil di Form PK tetap mengikuti izin menu Form PK.
7. **Galat server generik di klien.** Detail kesalahan ditulis lewat `console.error` di server;
   klien menerima pesan umum + kode galat yang stabil.
8. **Aturan UI.** Wajib mengikuti `docs/design/DESIGN-SYSTEM.md`: token warna/font, `PrimaButton`,
   dialog konfirmasi buatan sendiri atau `confirmDialog`, tooltip standar (bukan atribut HTML
   `title`), ikon `lucide-react`, angka rupiah memakai JetBrains Mono, dan tidak ada
   `dangerouslySetInnerHTML`.

---

## 2. Butir 1 — Konfirmasi sebelum "Terapkan ke form"

Status: **SUDAH DIKERJAKAN 2 Jan 2027** — modul murni `lib/pk/gabung-draf.ts`,
dialog tiga pilihan di `BuatOtomatisModal.tsx`, penggabungan di `form-client.tsx`; uji D1–D11
di `scripts/test-pk-buat-otomatis.mts` (114 lulus). Tanpa migrasi.

### Masalah

`form-client.tsx` saat ini langsung mengganti seluruh `lampiran` dan `anggaran` bila hasil draf
tidak kosong. Bila pengguna sudah mengetik baris manual, baris itu hilang tanpa tanda. Header
hanya mengisi kolom yang kosong (`draf.header... || f...`), jadi yang berisiko utama adalah dua
daftar baris.

### Rancangan

- Tambah fungsi murni di `lib/pk/` (usulan nama `gabung-draf.ts`) untuk dua operasi:
  - **Ganti semua:** ganti daftar lampiran/anggaran hanya untuk bagian yang hasil drafnya tidak
    kosong. Bagian yang kosong pada draf tidak menghapus isian lama. Header tetap memakai aturan
    lama: hanya mengisi kolom yang masih kosong.
  - **Tambahkan yang belum ada:** pertahankan baris lama, tambah baris draf yang belum ada, lalu
    hitung ulang `urutan`. Baris lama yang sama tidak ditambah lagi; selisih nominal tidak
    ditimpa dan disebut di ringkasan ("N baris sama dilewati").
- Kunci baris:
  - Lampiran: level + program + kegiatan + subkegiatan + uraian + indikator setelah normalisasi
    teks. Sertakan `renaksi_id` bila ada supaya tautan Renaksi tidak hilang saat penggabungan.
  - Anggaran: level + program + kegiatan + subkegiatan + uraian + `keterangan_sumber`
    setelah normalisasi. Bila kunci sama, baris lama dipertahankan.
- UI: bila form memiliki minimal satu baris lama di bagian yang akan diganti, tampilkan dialog
  tiga pilihan sebelum memanggil `onTerapkan`: **Batal**, **Tambahkan yang belum ada** (pilihan
  bawaan yang aman), dan **Ganti semua** (varian danger). Dialog menampilkan jumlah baris lama
  dan jumlah baris baru yang akan diganti/ditambah. Jangan memakai `window.confirm`/`alert`.
- Saat pengguna memilih **Tambahkan**, baris baru mendapat `_id = genRowId()`, `unit_kerja` draf,
  dan `urutan` baru. `auto_filled_from_blud` dan `renaksi_id` ikut terbawa.
- Bila salah satu daftar lama kosong, bagian itu langsung diterapkan tanpa pertanyaan; dialog
  hanya muncul bila ada data lama yang benar-benar akan berubah.

### Keamanan

- Murni di sisi klien; tidak ada endpoint atau perubahan wewenang. Simpan tetap lewat route lama
  dengan Zod, validasi `renaksi_id`, dan pemeriksaan versi yang sudah ada.
- Jangan menaruh teks bebas ke HTML; semua render lewat React. Batasi jumlah baris sesuai skema
  yang ada dan jangan membuat kunci gabungan dari `JSON.stringify` data tak terbatas.
- Fokus keyboard masuk ke dialog, Esc menutup dialog (kembali ke modal tanpa menerapkan), dan
  tombol tidak bisa terklik dua kali saat transisi state.

### Data, berkas, dan uji

- Tanpa migrasi.
- Berkas: `form-client.tsx`, `BuatOtomatisModal.tsx` (menerima jumlah baris lama dan mengembalikan
  mode terapan), helper murni baru, uji unit baru.
- Uji: form kosong tidak bertanya; pilihan Ganti mengganti bagian berisi saja; Tambahkan
  mempertahankan baris lama dan melewati duplikat; `renaksi_id`/`auto_filled_from_blud` tetap;
  header kosong tidak tertimpa; tidak ada `window.confirm`.

---

## 3. Butir 2 — Panel "Kesiapan Buat otomatis" untuk semua unit

Status: **SUDAH DIKERJAKAN 2 Jan 2027** — `lib/pk/kesiapan.ts` (ringkasan murni + batas 200 unit),
`muatKesiapanBuatOtomatis` di `lib/data/pk-buat-otomatis.ts` (data tahun dimuat sekali, klasifikasi
+ `susunDrafPk` yang sama dengan batch, BLUD via `muatNominalBludTahun`), route baca
`GET /api/perjanjian-kinerja/buat-otomatis/kesiapan` (audit `PK_BUAT_OTOMATIS_KESIAPAN`, golongan
`S`, rate limit 20/menit), panel baca-saja di `BuatOtomatisModal.tsx`. Tanpa migrasi; uji E1–E10.

### Masalah

Mode banyak unit memilih unit tanpa tahu kondisinya. Kasus nyata: satu unit punya 18 baris
"Perlu dicek" karena masalah tag PJ di Renaksi. Pengguna baru tahu setelah batch berjalan, padahal
perbaikannya harus dilakukan dulu di Renaksi/Master. Peringatan pejabat Pihak Pertama/Kedua yang
kosong juga baru terlihat saat membuat atau mencetak dokumen.

### Rancangan

- Tambah route baca `GET /api/perjanjian-kinerja/buat-otomatis/kesiapan?tahun=&jenis_pk=`.
  Respons berisi:
  - status Master tahunan: Master Program dan Master Sasaran siap/kosong;
  - daftar unit aktif yang `selectable_as_pertama` (dibatasi aman, usul maksimum 200 unit):
    `unit`, `level`, status ringkas (`siap` / `ada_catatan` / `sudah_ada` / `perlu_data`),
    jumlah `cocok`, `perlu_dicek`, `tanpa_pj`, `bukan_wilayah`,
    alasan utama yang dikelompokkan, `pejabat_pertama_lengkap`, `pejabat_kedua_lengkap`,
    `master_cocok` per unit, status/total/versi BLUD (sumber + versi), dan `dokumen_id` bila
    dokumen tahun + unit + jenis itu sudah ada.
  - Nama/NIP pejabat tidak dikirim; hanya boolean kelengkapan.
- Panel ditampilkan sebagai bagian baca-saja di modal mode banyak unit (bisa dibuka-tutup),
  dengan tombol "Buka pratinjau satu unit" per baris. Tidak mengubah pilihan unit otomatis;
  kegagalan tetap dilaporkan per unit saat batch dijalankan.
- Gunakan mesin pratinjau yang sama (`muatPratinjauBuatOtomatis`/fungsi bersama butir 3) supaya
  angka panel tidak berbeda dari hasil batch. Panel bersifat **pemberitahuan**, bukan jaminan:
  data dapat berubah sesudah panel dimuat.
- Di bagian atas panel tampilkan waktu data dihitung (format WIB) dan tombol **Muat ulang**.

### Keamanan

- Guard: session → `pkMati` → `bolehEditMenu('form')` (sama dengan pratinjau yang sudah ada;
  panel ini dipakai untuk menyiapkan tindakan tulis) → rate limit
  `pk-buat-otomatis-kesiapan` (usul 20/menit per pengguna) → Zod `tahun`, `jenis_pk`.
- Audit: satu event baca `PK_BUAT_OTOMATIS_KESIAPAN` (golongan `S`) per permintaan, berisi jumlah
  unit dan status ringkas; jangan mencatat nama pejabat/NIP. Event didaftarkan di tiga tempat
  audit (butir 1).
- Query harus memakai data yang sudah dimuat bersama (bukan N+1 per unit). Tanpa menulis apa pun,
  tanpa kunci transaksi. Unit yang tidak aktif/tidak selectable tidak pernah dihitung sebagai
  siap; server tetap menolak unit tak sah di route pratinjau/batch.

### Data, berkas, dan uji

- Tanpa migrasi.
- Berkas: route baru, service/helper kesiapan, modal `BuatOtomatisModal.tsx`, skema query di
  `pk-schemas.ts`, auditlog/retensi/pantau-audit, uji.
- Uji: unit dengan pejabat kosong → `pejabat_*_lengkap=false`; unit dengan dokumen → `sudah_ada`
  dan `dokumen_id`; alasan harus memakai kode alasan yang sama dengan `klasifikasiBarisRenaksi`;
  unit nonaktif tidak muncul; respons tidak memuat NIP; rate limit 429; tanpa sesi 401; modul mati
  503; izin baca-saja 403.

---

## 4. Butir 3 — Percepat dan amankan batch besar

Status: **SUDAH DIKERJAKAN 2 Jan 2027** — `muatKonteksTahunBuatOtomatis` + `muatPratinjauDariKonteks` (batch memakai konteks & cache BLUD per `${sumber}|${versi}`), modal mengirim potongan 20 unit dengan progres `Memproses X–Y dari N`.

### Masalah

`buatBatchBuatOtomatis` memanggil `muatPratinjauBuatOtomatis` untuk tiap unit. Fungsi itu
memuat ulang unit kerja, Master Program, Master Sasaran, Master PJ, pejabat, seluruh Renaksi lima
level, versi BLUD, dan sumber pagu untuk setiap unit. Untuk 21–100 unit, data yang sama dibaca
berulang-ulang dan satu permintaan HTTP menunggu semua unit selesai. Modal juga tidak menampilkan
kemajuan sampai respons terakhir tiba.

### Rancangan

1. **Konteks tahunan sekali muat.** Pisahkan pengambilan data bersama ke fungsi
   `muatKonteksBuatOtomatis(tahun)` (nama dapat disesuaikan) yang memuat:
   unit kerja, Master Program, Master Sasaran, Master PJ, daftar pejabat ringkas, seluruh baris
   Renaksi + pagu, versi/sumber BLUD, dan sumber pagu tahun. Fungsi
   `muatPratinjauDariKonteks(konteks, unit, jenis)` melakukan klasifikasi dan penyusunan per unit
   dari konteks itu. Pratinjau satu unit, batch, panel kesiapan, dan pemeriksaan bentrok memakai
   jalur yang sama — tidak boleh ada dua salinan aturan (L69).
2. **Tetap segar dalam satu permintaan.** Konteks hanya hidup selama satu permintaan (tidak ada
   cache lintas permintaan). Data per unit yang memang berbeda (dokumen sudah ada, pejabat unit
   bila lookup khusus, `nominalBludUnit`) tetap diambil per unit. Jangan berbagi array/objek yang
   bisa berubah antar-unit; perlakukan konteks sebagai read-only.
3. **Progres bertahap di layar.** Untuk pilihan banyak unit, kirim unit dalam potongan
   (usul 20 unit per permintaan) ke endpoint `POST /api/perjanjian-kinerja/buat-otomatis` yang
   sudah ada. Modal menampilkan "Memproses 11–20 dari 50". Modal tetap terkunci sampai seluruh
   potongan selesai. Bila satu potongan gagal jaringan, tampilkan hasil yang sudah ada dan
   sediakan "Coba lagi yang gagal" (butir 7); dokumen yang sudah dibuat tidak diduplikasi karena
   `tolakGanda` + kunci tahun tetap dipakai. Batas `BATAS_UNIT_BATCH=100` dan larangan unit ganda
   tetap berlaku di server untuk setiap permintaan.
4. **Tulis tetap berurutan per unit.** Jangan membuat dokumen paralel dalam satu permintaan;
   kunci tahun membuat penulisan serial dan urutan hasil lebih mudah diaudit. Yang boleh paralel
   hanya query baca yang tidak bertentangan.
5. **Kegagalan satu unit tidak menggagalkan yang lain.** Pertahankan bentuk `hasil` dan
   `ringkasan` yang ada. Galat tak terduga tetap dicatat `console.error` di server dan dikirim
   sebagai pesan generik ke klien.

### Keamanan

- Tidak ada endpoint tulis baru; seluruh guard `POST` yang ada (session, `pkMati`,
  `bolehEditMenu('form')`, rate limit, Zod) tetap dipakai. Potongan klien tidak boleh melemahkan
  validasi server: server tetap menolak lebih dari 100 unit, unit ganda, unit nonaktif, dan unit
  yang bukan Pihak Pertama.
- Perhitungan bersama tidak boleh membuka data unit lain ke pengguna unit; respons tetap hanya
  memuat hasil unit yang diminta. Panel kesiapan mengikuti guard butir 2.
- Audit tetap per dokumen `PK_DOKUMEN_CREATE` dan ringkasan `PK_BUAT_OTOMATIS_BATCH` per potongan;
  bila ringkasan diperluas, jangan memuat PII dan batasi panjangnya.
- Mencegah pemborosan sumber daya: selain butir 16 (batas unit), jangan menambah panggilan query
  yang tumbuh kuadratik; batasi ukuran respons rincian (butir 6) dan jumlah konflik (butir 4).

### Data, berkas, dan uji

- Tanpa migrasi.
- Berkas: `lib/data/pk-buat-otomatis.ts` (pemisahan konteks + batch), pemanggil pratinjau/kesiapan,
  `BuatOtomatisModal.tsx` (potongan + progres), uji regresi.
- Uji: bandingkan keluaran pratinjau hasil konteks bersama dengan jalur lama pada data yang sama
  (harus identik); 103 uji `scripts/test-pk-buat-otomatis.mts` tetap lulus; uji batch 21 unit dan
  uji konkurensi yang sudah ada tetap lulus; uji potongan memastikan permintaan berurutan dan hasil
  `dibuat`/`sudah_ada` digabung benar; tidak ada duplikasi dokumen saat potongan diulang.

---

## 5. Butir 4 — Deteksi bentrok antar-PK dalam satu tahun

Status: **SUDAH DIKERJAKAN 2 Jan 2027** — `lib/pk/bentrok-pk.ts` (`BATAS_BENTROK_PK=50`, `cariBentrokPk`), terpasang di pratinjau satu unit (dilewati di batch), peringatan di modal tanpa memblokir.

### Masalah

Buat otomatis menyaring pagu non-BLUD per wilayah unit, tetapi tidak memberi tahu bila entitas
atau baris Renaksi yang sama sudah dipakai PK unit lain. Tag PJ yang salah atau perubahan data
setelah PK lain dibuat dapat membuat anggaran terhitung dua kali.

### Rancangan

Fungsi baca-saja (usul modul murni `lib/pk/bentrok-pk.ts` + query di service pratinjau):

- **Cakupan:** dokumen `pk_dokumen` pada `tahun` yang sama dan `jenis_pk` yang sama, status
  `DRAFT` maupun `FINAL`; kecuali dokumen yang sedang dibuka/diedit (bila `dokumen_id` diberikan).
  `MURNI` dan `PERUBAHAN` tidak dibandingkan satu sama lain karena PERUBAHAN memang mengulang isi
  MURNI.
- **Bentrok baris (pasti):** `renaksi_id` pada lampiran/entitas draf saat ini muncul di
  `pk_dokumen_lampiran.renaksi_id` dokumen lain. Tampilkan unit lain, id dokumen, status, dan
  konteks singkat.
- **Bentrok entitas non-BLUD (kemungkinan):** untuk dokumen lama yang belum punya `renaksi_id`
  lengkap, cocokkan kunci struktural entitas (level + program + kegiatan + subkegiatan) dengan
  baris anggaran non-BLUD (`auto_filled_from_blud = false`) dokumen lain. Tandai sebagai
  **kemungkinan** dan jelaskan dasar pencocokannya; jangan menyebutnya pasti.
- **BLUD bukan peringatan:** baris yang memuat BLUD (`auto_filled_from_blud = true`) memang
  memakai porsi DPA/Pergeseran unit masing-masing. Tampilkan sebagai ringkasan informasi
  "entitas BLUD ini juga dipakai PK unit X" tanpa menghitungnya sebagai bentrok. Bila entitas
  campuran APBD & BLUD, tampilkan info BLUD dan tetap periksa bagian non-BLUD-nya.
- **Batas hasil:** kembalikan maksimum misalnya 50 bentrok + jumlah sisanya; jangan memuat isi
  lengkap dokumen lain. Bentrok hanya peringatan; tidak memblokir Terapkan/Simpan dan tidak
  mengubah dokumen lain. Tampilkan di bagian tersendiri pada pratinjau dan sebagai jumlah di
  panel kesiapan.
- **Batas yang disadari:** dokumen lama tanpa `renaksi_id` hanya bisa dicek dengan kunci
  struktural (status kemungkinan). Bila kelak diperlukan pencocokan sub-kegiatan kontributor
  secara pasti untuk dokumen tersimpan, perlu tabel rincian; itu di luar cakupan konsep ini.

### Keamanan

- Hanya SELECT; tidak ada penulisan, penghapusan, atau perubahan status dokumen lain.
- Guard dan rate limit mengikuti route pratinjau (`bolehEditMenu('form')`, `buat-otomatis`
  30/menit); panel kesiapan memakai guard/rate limit butir 2. Parameter tahun/jenis/unit lewat
  Zod; `dokumen_id` (bila ada) divalidasi `safeInt` dan dipakai hanya untuk pengecualian.
- Data dokumen lain yang ditampilkan minimum: unit, id, status, jenis, entitas/baris terkait.
  Jangan mengembalikan NIP, pejabat, atau seluruh isi dokumen. Modul PK sudah kolaboratif
  berbasis peran + `app_access` (bukan IDOR per-record), tetapi prinsip minimum data tetap
  dipakai.
- Query harus memakai indeks yang ada (`idx_pk_lampiran_renaksi`, `idx_pk_dokumen_tahun`) dan
  dibatasi tahun + jenis; jangan memuat seluruh dokumen semua tahun ke memori.

### Data, berkas, dan uji

- Tanpa migrasi.
- Berkas: service pratinjau/kesiapan, helper murni bentrok, tipe `PratinjauBuatOtomatis`/
  respons panel, modal, uji unit.
- Uji: `renaksi_id` sama di dokumen unit lain → bentrok pasti; dokumen tahun beda/jenis beda tidak
  dihitung; BLUD hanya info; dokumen sendiri dikecualikan; dokumen lama tanpa `renaksi_id` →
  kemungkinan; lebih dari batas hasil dipotong dengan hitungan sisa; tidak ada query tulis.

---

## 6. Butir 5 — Jejak audit saat pratinjau diterapkan dan disimpan

Status: **SUDAH DIKERJAKAN 2 Jan 2027** — `PK_BUAT_OTOMATIS_SIMPAN` (P), metadata `asal_buat_otomatis` di skema Simpan, ringkasan `lib/pk/asal-buat-otomatis.ts`, audit di POST/PATCH dokumen; audit batch mencantumkan nama unit dilewati/gagal.

### Masalah

Audit sekarang hanya mencatat `PK_BUAT_OTOMATIS_PREVIEW` (GET) dan `PK_BUAT_OTOMATIS_BATCH`
(ringkasan angka). Tidak ada catatan unit, versi/sumber BLUD, mode Tanpa/Dengan BLUD, entitas
yang dicentang, atau baris yang dilewati setelah hasil benar-benar masuk form dan disimpan.
`PK_DOKUMEN_CREATE`/`PK_DOKUMEN_UPDATE` hanya mencatat jumlah lampiran/anggaran.

### Rancangan

1. **Kapan dicatat.** "Terapkan ke form" hanya mengubah state peramban dan belum menulis apa pun.
   Karena itu jejak yang mengikat dicatat **saat Simpan berhasil** (`POST /api/perjanjian-kinerja/
   dokumen` atau `PATCH /api/perjanjian-kinerja/dokumen/[id]`), bukan saat klik Terapkan. Tidak
   perlu endpoint audit khusus untuk aksi lokal yang bisa dibatalkan.
2. **Event baru.** Usul `PK_BUAT_OTOMATIS_SIMPAN` (golongan `P`, retensi panjang) berisi ringkasan
   keputusan saat diterapkan lalu disimpan; event lama `PK_DOKUMEN_CREATE`/`PK_DOKUMEN_UPDATE`
   tetap ditulis seperti sekarang. Daftarkan event di `auditlog.ts`, `retensi-audit.ts`, dan
   `pantau-audit.ts`.
3. **Bentuk metadata opsional** `asal_buat_otomatis` pada skema body Simpan (create dan update),
   divalidasi ketat dan dibatasi:
   - `unit`, `mode` (`otomatis`/`manual`/`banyak`), `blud` (`mode`, `sumber`, `versi`),
   - daftar kunci entitas terpilih (maksimum wajar, setiap kunci dipotong panjangnya),
   - daftar `ikut_perlu_dicek` (id Renaksi, batas jumlah),
   - daftar id yang dilewati (batas jumlah),
   - `sidik_sumber` dan waktu pratinjau (format waktu tervalidasi).
   Server tidak memakai metadata ini untuk otorisasi. Angka final lampiran/anggaran di audit
   dihitung dari payload yang benar-benar disimpan, bukan dari klaim klien.
4. **Isi `detail` audit** satu baris, misalnya: `Buat otomatis diterapkan PK id=… unit=… mode=…;
   BLUD dpa@2026-12-31; entitas=3 (kunci…); perlu dicek dicentang=2 (id…); dilewati=4; pratinjau=
   2027-01-01T… WIB; sidik=…`. Daftar panjang dipotong dengan penanda `+N lainnya`; hasil akhir
   tetap di bawah batas kolom. Jangan pernah menaruh NIP, nama pejabat, token, cookie, atau HTML.
5. **Batch.** `PK_BUAT_OTOMATIS_BATCH` tetap mencatat ringkasan; tambahkan daftar unit `gagal`
   dan `dilewati` (dibatasi, satu baris) serta sumber/versi BLUD yang dipakai bila tersedia.
   Setiap dokumen yang dibuat tetap punya `PK_DOKUMEN_CREATE` dengan id dokumennya.
6. **Perbarui juga** ringkasan audit di `pantau-audit.ts` bila event baru perlu dipantau; uji
   retensi audit yang memeriksa kelengkapan `Record<AuditEventType, …>` wajib lulus.

### Keamanan

- Metadata klien diperlakukan sebagai keterangan keputusan pengguna, bukan bukti integritas.
  Validasi bentuk, panjang, dan tipe; jangan mengeksekusi atau merender nilainya.
- Tulis audit tetap sesudah operasi tulis berhasil dan tetap silent-fail; jangan mengubahnya
  menjadi bagian transaksi dokumen. Kegagalan audit tidak boleh membatalkan dokumen yang sudah
  tersimpan, tetapi juga tidak boleh membocorkan error ke klien.
- Sanitasi `detail`: buang karakter kontrol/baris baru, batas panjang, URL-encoded? tidak perlu
  HTML-escape untuk DB, tetapi hindari karakter pemisah yang membingungkan pencarian audit.
- Rate limit Simpan yang ada tetap berlaku; tidak ada endpoint baru.

### Data, berkas, dan uji

- Tanpa migrasi (hanya event audit baru). `PK_BUAT_OTOMATIS_SIMPAN` wajib masuk retensi `P`.
- Berkas: `lib/security/auditlog.ts`, `retensi-audit.ts`, `pantau-audit.ts`, `pk-schemas.ts`,
  route `dokumen/route.ts` dan `dokumen/[id]/route.ts`, `form-client.tsx` (menyimpan metadata
  hasil terapan di state), uji.
- Uji: skema menolak metadata terlalu panjang/tipe salah; Simpan dari form biasa tanpa metadata
  tetap 200; Simpan dari draf otomatis menulis event baru dengan ringkasan benar; NIP tidak
  muncul; `test-retensi-audit.mts` lulus; audit batch memuat unit gagal/dilewati.

---

## 7. Butir 6 — Rincian nominal per baris anggaran bisa dibuka

Status: **SUDAH DIKERJAKAN 2 Jan 2027** — `AnggaranDraf.rincian` + `blud_rincian` (baris dihitung/tidak dihitung + alasan), tombol Lihat rincian + dialog di modal dengan pemeriksaan jumlah.

### Masalah

Kolom "Asal angka" hanya menjelaskan sumber secara singkat. Pengguna perlu melihat sub-kegiatan
mana saja yang membentuk nominal, sumber dan pagunya, serta sub-kegiatan yang tidak dihitung
karena PJ bentrok.

### Rancangan

- Perluas tipe `AnggaranDraf` dengan rincian terstruktur (bukan kolom DB):
  `rincian: { renaksi_id, level, program, kegiatan, subkegiatan, sumber, pagu, dihitung: boolean,
  alasan?: string }[]`, ditambah ringkasan BLUD (sumber, versi, porsi unit, dasar pembagian) bila
  baris memuat BLUD.
- **Satu jalur hitung.** Ubah penyusunan pagu di `lib/pk/buat-otomatis.ts` (atau helper murni
  yang dipanggil `susunDrafPk`) supaya rincian dan total berasal dari perhitungan yang sama.
  Rincian tidak boleh dihitung ulang dengan salinan rumus kedua; total baris anggaran harus sama
  dengan penjumlahan baris `dihitung=true`.
- Sertakan:
  - sub-kegiatan yang dihitung untuk non-BLUD beserta sumber dan pagunya;
  - sub-kegiatan yang tidak dihitung karena PJ konflik/tidak ada (`subPjTidakJelas`), bukan
    wilayah, atau tanpa PJ, dengan alasan;
  - untuk BLUD: sumber/versi DPA/Pergeseran, porsi unit, dan pembagian sebanding bila lebih dari
    satu entitas; sub-kegiatan BLUD Renaksi yang tidak dipakai sebagai nominal tetap disebut agar
    tidak disangka hilang.
- UI: tombol/tautan **Lihat rincian** pada kolom Asal angka membuka modal/drawer baca-saja.
  Tampilkan tabel kontributor, status dihitung/tidak, alasan, dan total yang cocok dengan nominal.
  Angka memakai font monospace; aksesibel (dialog, Esc, tombol tutup, fokus). Jangan memakai
  atribut HTML `title`.
- Bila tidak ada rincian (mis. baris manual di form), tampilkan keterangan bahwa angka berasal
  dari isian pengguna.

### Keamanan

- Data sudah ada di respons pratinjau yang berizin; tidak ada endpoint baru dan tidak ada data
  antar-unit yang dikirim. Pastikan respons rincian dibatasi dan tidak memuat NIP.
- Semua teks dirender sebagai teks React; `fmtRp` untuk nominal; tidak memakai HTML mentah.
- Rincian tidak disimpan sebagai tabel baru pada tahap ini. Dokumen tersimpan tetap menyimpan
  nominal; membuka rincian setelah Simpan bukan cakupan butir ini (dapat ditambahkan kemudian
  bila audit menuntut snapshot). Batas ini dicatat agar tidak disangka fitur riwayat nominal.

### Data, berkas, dan uji

- Tanpa migrasi.
- Berkas: `lib/pk/buat-otomatis.ts`/helper rincian, `BuatOtomatisModal.tsx`, uji unit.
- Uji: total rincian = nominal baris untuk APBD, BLUD, dan APBD & BLUD; sub-kegiatan PJ bentrok
  muncul tidak dihitung dengan alasan; pembagian BLUD beberapa entitas menjumlah tepat; baris
  tanpa rincian manual aman; tidak ada rincian yang memuat teks HTML mentah.

---

## 8. Butir 7 — Daftar "Perlu dicek" yang bisa ditindaklanjuti dan tindak lanjut hasil

Status: **SUDAH DIKERJAKAN 2 Jan 2027** — `lib/pk/tindak-lanjut.ts` (kelompok alasan, unit gagal, gabung hasil), tautan Renaksi/Master, tombol Coba lagi yang gagal, pulihkan pilihan terakhir dari sessionStorage.

### Masalah

Daftar "Perlu dicek" panjang dan hanya menampilkan alasan per baris. Pengguna harus keluar ke menu
Renaksi/Master, mencari barisnya manual, lalu membuka modal dan memilih unit dari awal. Setelah
batch selesai, unit gagal juga harus dipilih ulang dengan tangan.

### Rancangan

1. **Kelompokkan "Perlu dicek"** berdasarkan kode alasan (`beda_cabang`, `level_lebih_dalam`,
   `konflik_leluhur`, `pj_nonaktif`, `entitas_hilang`), tampilkan jumlah per kelompok dan
   urutkan kelompok yang paling banyak. Tiap baris tetap punya centang dan penjelasan.
2. **Tautan langsung** ke sumber:
   - Renaksi: `/rencana-aksi` dengan parameter tahun dan penanda baris (`renaksi_id` atau
     parameter fokus yang didukung halaman tujuan; halaman tujuan wajib memvalidasi parameter dan
     hanya menyorot baris yang boleh dilihat). Bila halaman Renaksi belum punya penanda baris,
     tambahkan filter/sorotan aman, bukan tautan yang hanya membuka menu.
   - Master Program: `/perjanjian-kinerja/program?tahun=…`; Master Sasaran:
     `/perjanjian-kinerja/sasaran?tahun=…`; Master PJ mengikuti menu Renaksi yang ada.
   - Buka di tab baru dengan `rel="noopener noreferrer"` agar form dan modal di tab asal tidak
     hilang. Sediakan juga tautan kembali yang wajar bila pengguna memilih satu tab.
3. **Simpan pilihan modal.** Simpan state ringan (unit, mode, pilihan entitas, centang Perlu
   dicek, mode BLUD) di `sessionStorage` per `tahun|jenis_pk|unit` dan/atau URL, hanya berisi
   ID/boolean/nama kunci — bukan nominal, bukan PII, bukan draf lengkap. Saat modal dibuka lagi,
   pulihkan hanya pilihan yang masih ada pada pratinjau baru; buang sisanya. Data pratinjau selalu
   diambil ulang dari server.
4. **Tindak lanjut batch.** Setelah hasil batch muncul:
   - tombol **Coba lagi yang gagal (N)** hanya mengirim ulang unit berstatus `gagal` (bukan
     `dibuat`, bukan `sudah_ada`); hasil baru digabung dan modal tetap terkunci selama proses;
   - unit `dilewati` tidak diulang otomatis (sebabnya biasanya data belum siap); tampilkan tautan
     "Periksa di pratinjau satu unit";
   - tautan **Buka Riwayat** ke `/perjanjian-kinerja/riwayat` dengan filter tahun/unit yang
     didukung, atau daftar dokumen yang dibuat.
   - `sudah_ada` menampilkan `dokumen_id` dan tautan ke Riwayat.

### Keamanan

- Tautan tidak memberi akses baru; halaman tujuan tetap memakai guard sendiri. Jangan
  menyisipkan URL eksternal dari data; hanya path internal yang dibangun dari id/tahun tervalidasi
  dan `encodeURIComponent`.
- Parameter URL yang memulihkan modal divalidasi ulang; jangan memakai nilai URL untuk memilih
  unit tanpa pengecekan unit aktif/selectable di server.
- `sessionStorage` hanya berisi state UI non-sensitif, dibersihkan saat selesai/keluar; jangan
  menyimpan token, NIP, atau draf nominal. Ingat bahwa penyimpanan peramban bukan batas keamanan.
- "Coba lagi yang gagal" menjaga daftar unit sebagai subset pilihan sebelumnya; server tetap
  memvalidasi batas 100 unit, unit unik, dan `tolakGanda`. Jangan menambah retry otomatis tanpa
  batas.
- Tautan tab baru memakai `noopener noreferrer`; dialog modal tetap mengunci Esc/klik luar saat
  proses batch berjalan seperti sekarang.

### Data, berkas, dan uji

- Tanpa migrasi.
- Berkas: `BuatOtomatisModal.tsx`, `form-client.tsx`, halaman Renaksi/Master untuk parameter fokus
  (bila ditambahkan), riwayat filter, uji unit/statis.
- Uji: pengelompokan alasan dan jumlah; state dipulihkan hanya untuk kunci yang ada; tidak ada
  nominal/NIP di `sessionStorage`; retry hanya unit `gagal`; tautan memakai `noopener noreferrer`;
  parameter asing/tahun tidak sah ditolak dengan aman; unit `sudah_ada` tidak dikirim ulang.

---

## 9. Butir 8 — Peringatan data basi saat modal terbuka terlalu lama

Status: **SUDAH DIKERJAKAN 2 Jan 2027** — sidik sumber `lib/pk/sidik-sumber.ts`, `sidik_sumber`/`pratinjau_pada` di respons pratinjau, Simpan mengirim `sidik_buat_otomatis`, 409 `PK_DATA_BASI` + dialog Muat ulang / Tetap simpan data lama (`konfirmasi_data_basi`).

### Masalah

Pratinjau dimuat sekali. Bila Renaksi, Master, atau versi BLUD berubah di tab lain, pengguna
bisa menerapkan data lama. Beberapa orang dapat bekerja pada data yang sama.

### Rancangan

1. **Sidik sumber.** Respons pratinjau menambahkan `sidik_sumber` (checksum deterministik data
   sumber) dan `pratinjau_pada` (waktu server, format WIB). Sidik dihitung dari data yang
   memengaruhi draf: tahun, jenis, unit, Master Program/Sasaran, baris Renaksi + PJ + pagu,
   Master PJ aktif, unit kerja/atasan, pejabat Pihak Pertama/Kedua, sumber/versi/porsi BLUD, dan
   status kelengkapan Master. Kunci diurutkan stabil sebelum hash; urutan baca DB tidak boleh
   mengubah sidik. Sidik bukan rahasia dan tidak dipakai untuk otorisasi.
2. **Endpoint status ringan** (usul `GET /api/perjanjian-kinerja/buat-otomatis/status` dengan
   `tahun`, `unit`, `jenis_pk`, `sumber_blud`, `versi_blud`) mengembalikan `sidik_sumber`,
   `pratinjau_pada` data terkini, status BLUD/versi aktif, dan bila dokumen sudah ada. Server
   menghitung dengan jalur konteks yang sama (butir 3). Guard dan rate limit seperti pratinjau.
3. **Di modal:** tampilkan "Pratinjau dibuat pukul HH:mm WIB". Saat tombol **Terapkan ke form**
   ditekan, panggil endpoint status. Bila sidik berbeda atau versi BLUD berubah, blokir
   penerapan dan tampilkan dialog: data berubah — **Muat ulang pratinjau** (memuat ulang, pilihan
   lama dipulihkan hanya bila kuncinya masih ada) atau **Batal**. Bila dokumen sudah dibuat di
   tempat lain, tampilkan pesan `PK_SUDAH_ADA` beserta id dokumen.
4. **Saat Simpan:** form menyimpan `sidik_buat_otomatis` dari pratinjau yang diterapkan. Body
   Simpan membawa sidik itu (opsional; hanya untuk dokumen yang berasal dari Buat otomatis). Server
   menghitung ulang sidik terkini: bila berbeda, balas `409 code: 'PK_DATA_BASI'` dengan sidik
   baru dan ringkasan perubahan, sebelum menulis. Klien menampilkan dialog: **Muat ulang** atau
   **Tetap simpan data lama**; pilihan kedua mengirim ulang dengan
   `konfirmasi_data_basi: true` (Zod boolean) dan server mencatat "data basi dikonfirmasi" di
   detail audit Simpan. Jangan pernah mengulang otomatis tanpa persetujuan pengguna.
5. **Batch:** `POST /buat-otomatis` selalu membaca data segar saat dijalankan; tidak memakai
   pratinjau lama. Panel kesiapan menampilkan waktu hitung dan tombol muat ulang; tidak boleh
   dianggap jaminan (lihat butir 2). Untuk dokumen yang sedang disunting, pembanding
   `CONCEPT-pk-draft-selaras.md` tetap dipakai; butir ini tidak menggantikannya.
6. **Batas:** sidik tidak mendeteksi perubahan yang tidak memengaruhi draf (mis. Perubahan di unit
   lain). Peringatan Simpan hanya berlaku bila klien mengirim sidik; dokumen yang ditulis manual
   atau API langsung tidak terpengaruh.

### Keamanan

- Server selalu menghitung ulang sidik; `sidik_sumber` klien tidak dipercaya untuk otorisasi.
  `409 PK_DATA_BASI` bukan celah: penulisan tetap divalidasi penuh setelah konfirmasi.
- Sidik dihitung dari data yang memang boleh dilihat pengguna dengan izin Form PK; jangan
  menyertakan token/sandi. Waktu memakai helper WIB, bukan `toISOString()` mentah ke kolom DATE.
- Rate limit: preview/status memakai key terpisah dan batas wajar (usul status 60/menit); jangan
  memanggil status pada setiap ketikan. Permintaan status yang gagal jaringan tidak boleh langsung
  menerapkan data; tampilkan peringatan dan minta muat ulang.
- Form yang sudah terisi tetap memakai pengaman belum tersimpan yang ada; jangan menghapus isian
  otomatis saat memuat ulang tanpa konfirmasi.

### Data, berkas, dan uji

- Tanpa migrasi dan tanpa menyimpan sidik di DB.
- Berkas: helper hash murni, `pk-buat-otomatis.ts` (sidik di pratinjau), route status baru,
  `pk-schemas.ts`, route Simpan create/update (409), `BuatOtomatisModal.tsx`, `form-client.tsx`,
  uji.
- Uji: sidik sama untuk data sama dengan urutan query berbeda; berubah bila tiap komponen sumber
  berubah; 409 `PK_DATA_BASI` lalu 200 dengan `konfirmasi_data_basi: true`; tanpa sidik tetap 200;
  audit mencatat konfirmasi basi; status 401/403/429/503 mengikuti guard.

---

## 10. Butir 9 — Kontrol per entitas untuk mode "Dengan BLUD"

Status: **SUDAH DIKERJAKAN 2 Jan 2027** — `susunDrafPk({ blud_dilepas })` melepas porsi BLUD entitas tanpa memindahkannya, peringatan nominal dilepas, checklist entitas BLUD di modal.

### Masalah

Mode "Dengan BLUD" sekarang mengambil semua entitas BLUD sekaligus. Pengguna tidak bisa melepas
entitas yang belum siap atau memang tidak ingin dimasukkan ke PK unit itu; entitas yang sudah
masuk lewat jalur wilayah juga terlihat sama seperti tambahan baru.

### Rancangan

- Pada mode "Dengan BLUD" (manual maupun tampilan otomatis), tampilkan checklist entitas BLUD.
  **Semua tercentang bawaan.** Tiap baris menyebut nama entitas, porsi BLUD, dan tanda
  `sudah masuk lewat wilayah` atau `tambahan BLUD`.
- Tambah opsi murni pada `susunDrafPk`/`porsiBludEntitas` (usul `blud_dilepas: ReadonlySet<string>`):
  - porsi tiap entitas dihitung dari **seluruh** entitas BLUD yang memenuhi syarat (pembagian
    sebanding seperti aturan sekarang), lalu hanya entitas yang tidak dilepas yang dimasukkan;
  - porsi entitas yang dilepas **tidak dipindahkan** ke entitas lain; tampilkan peringatan
    "Porsi BLUD Rp X tidak dimasukkan";
  - bila entitas juga punya bagian non-BLUD/wilayah, melepas centang BLUD hanya menghapus bagian
    BLUD/penanda `auto_filled_from_blud`; lampiran dan anggaran non-BLUD tetap;
  - bila semua entitas BLUD dilepas, hasilnya sama dengan mode tanpa BLUD;
  - dengan semua tercentang, total dan pembagian harus identik dengan aturan sekarang (termasuk
    sisa pembulatan ke entitas terakhir).
- `auto_filled_from_blud` dihitung ulang setelah pelepasan; mode otomatis tetap memakai bawaan
  semua tercentang. Ini hanya mengubah pilihan di form; Simpan tetap memvalidasi.

### Keamanan

- Tidak ada route baru; pilihan `blud_dilepas` adalah state klien dan tidak dipercaya server.
  Server tetap menerima `auto_filled_from_blud` per baris anggaran seperti skema yang ada.
- Metadata audit `asal_buat_otomatis` (butir 5) mencatat entitas yang dilepas agar keputusan bisa
  ditelusuri.
- UI memakai checkbox native yang diberi label, bukan `title` HTML; state modal tetap terkunci
  selama batch berjalan.

### Data, berkas, dan uji

- Tanpa migrasi.
- Berkas: `lib/pk/buat-otomatis.ts`, `BuatOtomatisModal.tsx`, uji.
- Uji: semua tercentang = hasil lama (A48–A54 tetap lulus); lepas satu entitas menghapus porsi
  dan tidak memindahkannya; entitas wilayah tetap non-BLUD; semua dilepas = tanpa BLUD; mode
  otomatis tidak berubah bawaannya.

---

## 11. Butir 10 — Peringatan kualitas Master Sasaran dan Master Program

Status: **SUDAH DIKERJAKAN 2 Jan 2027** — `lib/pk/kualitas-master.ts`, route `buat-otomatis/kualitas-master`, kartu `KartuKualitasMaster` di halaman Master Program/Sasaran, ringkasan di panel kesiapan.

### Masalah

Kasus yang baru diperbaiki lahir dari Master dengan nama program/kegiatan struktural yang sama
tetapi outcome/indikatornya lebih dari satu, atau baris Master yang tidak pernah cocok dengan
Renaksi. Tanpa peringatan dini, ketidakcocokan berikutnya baru diketahui saat Buat otomatis
dipakai.

### Rancangan

- Fungsi diagnostik baca-saja `periksaKualitasMaster(tahun)` memakai normalisasi yang sama
  dengan Buat otomatis (`rapikanNamaEntitas`, `kunciNama`, pencocokan struktural) dan konteks
  Renaksi/Master yang sudah dimuat bersama (butir 3).
- Temuan minimum:
  1. **Satu nama struktural, beberapa outcome/indikator:** program/kegiatan/sub-kegiatan dengan
     nama struktural sama memiliki lebih dari satu outcome/indikator berbeda di Master Sasaran
     (atau Renaksi). Sebut nama, level, jumlah, dan daftar singkatnya; ini bukan kesalahan
     otomatis, hanya perlu diperiksa karena dapat membuat entitas terpecah.
  2. **Master tidak pernah cocok:** baris Master Program/Sasaran yang tidak cocok dengan satu pun
     baris Renaksi tahun itu setelah normalisasi. Sebut jumlah dan barisnya; jangan menuduh data
     sebagai salah.
  3. Ringkasan tambahan yang murah: Master Sasaran yang programnya tidak ada di Master Program,
     atau indikator/target kosong.
- Tampilkan di halaman Master Program dan Master Sasaran sebagai kartu peringatan kecil berisi
  jumlah temuan + tombol "Lihat detail" (dialog baca-saja), serta ringkas di panel kesiapan
  (butir 2). Jangan mengubah/menghapus Master otomatis.
- Bila Master tahun itu kosong, bedakan "belum diisi" dari "ada temuan".

### Keamanan

- Hanya baca; guard menu Master masing-masing (`bolehBukaMenu`/`bolehEditMenu` sesuai route yang
  ada) dan rate limit bila lewat API. Tidak ada PII pejabat.
- Batasi jumlah temuan yang dikirim (mis. 200 + total) dan gunakan `sqlInt` untuk batas query.
  Jangan memuat seluruh tahun lain.
- Normalisasi murni diuji; jangan menebak pasangan ambigu sebagai cocok.

### Data, berkas, dan uji

- Tanpa migrasi.
- Berkas: helper diagnostik murni, route atau pemanggil server halaman Master, komponen
  peringatan, uji.
- Uji: nama sama dengan satu outcome tidak memicu peringatan; dua outcome memicu; baris Master
  yang cocok tidak dilaporkan; ejaan/bintang/Plt. mengikuti normalisasi yang sama dengan Buat
  otomatis; hasil dibatasi; tidak ada query tulis.

---

## 12. Butir 11 — Uji browser end-to-end alur batch

Status: **SUDAH DIJALANKAN LIVE 2 Jan 2027** — `scripts/test-ui-buat-otomatis.mjs` (Chrome CDP, tanpa dependensi baru) tahun 2026: **13 lulus, 0 gagal**. DRAFT hasil batch (1 dokumen Kabag Renbang) dibuat, CSV terunduh, lalu dibersihkan lewat endpoint batal; DRAFT 2026 nol sisa. Skrip kini memilih tahun lewat input \"Tahun lain…\" shell, menerima `UI_SMOKE_TURNSTILE_TOKEN` (server lokal `TURNSTILE_FAILOPEN=true`), dan memeriksa minimal satu DRAFT terbentuk serta semua DRAFT uji terhapus. Uji ulang 2 Jan 2027 dengan tahun kotak pasir 2099 (data sumber disalin dari 2026 lalu dihapus sesudah uji): **13 lulus, 0 gagal**; DRAFT 2099 (Kabag Renbang) dibuat dan dihapus lewat batal, sisa data 2099 nol.

### Masalah

Perilaku modal (terkunci saat proses, Esc/klik luar/tombol X tidak menutup, tombol mati setelah
hasil, klik ganda tidak mengirim dua permintaan, dialog Terapkan) baru diuji statis atau manual.
Uji endpoint live sudah ada, tetapi tidak menjalankan browser.

### Rancangan

- Proyek sudah punya `scripts/test-ui-smoke.mjs` yang memakai Chrome CDP tanpa dependensi
  tambahan. Tambahkan skenario Buat otomatis di skrip terpisah atau perluasan yang mengikuti pola
  yang sama (server hidup, akun uji dengan akses Form PK, tahun kotak pasir).
- Skenario minimum:
  1. Buka Form PK, buka modal, mode **Banyak unit**, centang unit (mis. `Pilih semua`).
  2. Saat permintaan batch ditahan/diperlambat, coba Esc, klik luar, tombol X, dan Batal: modal
     harus tetap ada dan `aria-busy` benar.
  3. Setelah hasil muncul, tombol buat berubah menjadi **Selesai** dan mati; klik ganda tidak
     menambah permintaan/dokumen.
  4. Mode satu unit: pratinjau tampil, "Terapkan ke form" dengan baris lama memunculkan dialog,
     pilihan Tambahkan/Ganti bekerja, dan tidak memakai `window.confirm`.
  5. Peringatan data basi (bila butir 8 sudah ada): ubah data sumber di tab lain atau panggil
     endpoint status dengan sidik berbeda, lalu pastikan Terapkan diblokir sampai muat ulang.
- Uji memakai data kotak pasir dan membersihkan dokumen/audit uji di blok `finally` (jangan
  menghapus data asli; kunci `blud_locks` dihapus dengan entity + key tahun kotak pasir).
- Bila Chrome tidak tersedia di CI, skrip memberi pesan jelas dan tidak menggagalkan check lain;
  uji mutlak tetap uji unit/statis yang ada.

### Keamanan

- Kredensial uji hanya dari environment (`UI_SMOKE_USERNAME`/`UI_SMOKE_PASSWORD`), tidak ditulis
  di repo atau log. Jangan mencatat cookie sesi ke output.
- Kode uji tidak boleh dianggap jalur produksi; tidak ada endpoint khusus uji yang ditambahkan.
- Pembersihan memakai ID yang dibuat uji dan tahun kotak pasir; jangan memakai pernyataan hapus
  luas seperti `DELETE ... WHERE tahun=?` untuk data nyata.

### Data, berkas, dan uji

- Tanpa migrasi.
- Berkas: skrip E2E baru/ekstensi `scripts/test-ui-smoke.mjs`; bila ada helper browser bersama,
  taruh di `scripts/` tanpa dependensi baru.
- Uji: jalankan terhadap server produksi lokal seperti uji endpoint yang sudah ada; pastikan
  tidak ada dokumen tersisa dan audit uji bersih.

---

## 13. Butir 12 — Bandingkan hasil Buat otomatis dengan PK tahun lalu

Status: **SUDAH DIKERJAKAN 2 Jan 2027** — `lib/pk/banding-pk-tahun-lalu.ts`, route `buat-otomatis/banding-tahun-lalu` (guard + rate limit 20/menit + Zod), tombol + dialog Banding tahun lalu di modal (baca-saja).

### Masalah

Pekerjaan PK tahunan sebagian besar mirip tahun sebelumnya. Tanpa pembanding, pengguna harus
membuka PK lama manual untuk melihat lampiran/anggaran yang baru, hilang, atau berubah nominal.

### Rancangan

- Fungsi murni `lib/pk/banding-pk-tahun-lalu.ts` membandingkan draf pratinjau unit dengan dokumen
  PK tahun `tahun - 1` untuk unit pertama yang sama.
- Pilih dokumen pembanding: utamakan status `FINAL`, lalu yang `tanggal_dokumen`/`id` terbaru;
  bila ada beberapa, tampilkan pilihan terbatas (maksimum 10) beserta jenis, status, dan tanggal.
  Jangan mencampur unit lain.
- Gunakan aturan pemasangan yang sudah ada di `lib/pk/banding-lampiran.ts`/Tahap D (normalisasi
  nama, `sidikLampiran`, target + satuan). Klasifikasikan:
  - lampiran: `baru`, `hilang`, `berubah` (uraian/indikator/target/satuan), `sama`;
  - anggaran: cocokkan kunci struktural entitas + uraian + `keterangan_sumber`; tampilkan
    `baru`, `hilang`, `berubah` (nominal atau label/sumber), `sama`. Baris BLUD otomatis diberi
    catatan bahwa sumbernya DPA/Pergeseran dan dapat berbeda tahun.
- Route baca baru (usul `GET /api/perjanjian-kinerja/buat-otomatis/banding-tahun-lalu?tahun=…&
  unit=…&jenis_pk=…`) atau bagian dari layar yang memanggilnya; guard session + `pkMati` +
  `bolehEditMenu('form')` + rate limit (mis. 20/menit) + Zod. Bila event audit baca ditambahkan,
  daftarkan di tiga tempat; bila tidak, cukup rate limit.
- Tampilkan ringkasan + dialog "Banding tahun lalu" di modal pratinjau; **tidak mengubah** draf.

### Keamanan

- Hanya membaca dokumen tahun sebelumnya; parameter tahun memakai `TahunSchema` dan
  `tahun - 1` dicek batas bawah (2020). Query dibatasi unit + tahun + jenis, memakai parameter.
- Respons hanya berisi hasil diff yang perlu (bukan NIP, pangkat, atau seluruh dokumen lama), dan
  hanya untuk pengguna berizin Form PK (modul PK memang kolaboratif berbasis peran, tetapi
  minimum data tetap dijaga).
- Tidak ada penulisan dan tidak ada penghapusan baris lama; pembanding tidak boleh dijalankan
  untuk tahun yang tidak masuk akal.

### Data, berkas, dan uji

- Tanpa migrasi.
- Berkas: helper murni, route baca baru, modal pratinjau, uji.
- Uji: baris sama → `sama`; nominal/label berubah → `berubah`; baris baru/hilang; target + satuan
  dibandingkan benar; unit lain tidak ikut; tahun tanpa dokumen → kosong; pilihan FINAL
  diprioritaskan; guard 401/403/429.

---

## 14. Butir 13 — Pemilih unit yang bisa dicari, dikelompokkan, dan ingat unit terakhir

Status: **SUDAH DIKERJAKAN 2 Jan 2027** — `lib/pk/pemilih-unit.ts`, komponen `PemilihUnitPk` (cari, filter level, pohon atasan, Pilih semua/Pilih yang tampil), unit & pilihan dipulihkan dari sessionStorage hanya bila masih sah.

### Masalah

Daftar unit saat ini berupa pilihan biasa. Saat jumlah unit banyak, pengguna harus mencari
manual dan tidak ada pengelompokan menurut atasan.

### Rancangan

- Komponen `PemilihUnitPk` untuk modal (dan bila cocok, dropdown form):
  - kotak cari yang mencocokkan nama unit tanpa membedakan huruf besar/kecil dan spasi;
  - pengelompokan pohon mengikuti `pk_unit_kerja.atasan_default` dan `urutan`; unit tanpa atasan
    menjadi akar; grup dapat dibuka-tutup; tampilkan level;
  - filter level (`program`/`kegiatan`/`subkegiatan`);
  - tombol **Pilih semua** tetap untuk semua unit aktif-selectable, atau **Pilih yang tampil**
    bila filter aktif — sebutkan cakupannya di teks tombol;
  - ingat unit terakhir yang dibuka/dipilih di `sessionStorage` per `tahun|jenis_pk`; pulihkan
    hanya jika unit masih ada dan aktif-selectable di daftar baru. Jangan memilih otomatis.
- Unit yang tidak `selectable_as_pertama` tidak tampil sebagai pilihan; server tetap memvalidasi.

### Keamanan

- Daftar unit berasal dari data yang sudah berizin; filter/pencarian di klien tidak menambah
  akses. Nama unit bukan rahasia dan tidak disimpan di luar `sessionStorage`.
- Tidak memakai HTML `title`; pencarian dan pilihan memakai label/aria; jangan menaruh tombol di
  dalam tombol. Tidak ada endpoint baru.

### Data, berkas, dan uji

- Tanpa migrasi.
- Berkas: komponen pemilih baru, modal/form yang memakainya, uji unit pembentuk pohon/pencarian.
- Uji: pencarian menemukan sebagian nama; pohon memuat unit sesuai atasan; unit nonaktif tidak
  muncul; "Pilih yang tampil" hanya unit yang lolos filter; unit terakhir dipulihkan hanya bila
  masih sah; modal terkunci saat batch tetap mencegah perubahan pilihan.

---

## 15. Butir 14 — Batalkan dokumen DRAFT hasil Buat otomatis

Status: **SUDAH DIKERJAKAN 2 Jan 2027** — kolom `pk_dokumen.batch_id` + indeks (`docs/schema-mysql.sql`, `docs/migrations/migration-pk-buat-otomatis-lanjutan.sql`), UUID server per panggilan, `POST /api/perjanjian-kinerja/buat-otomatis/batal` (guard session→pkMati→izin Riwayat→rate limit 5/menit→Zod→transaksi terkunci, hanya DRAFT hasil Buat otomatis milik sendiri, audit `PK_DOKUMEN_DELETE` + `PK_BUAT_OTOMATIS_BATAL`), dialog Batalkan DRAFT hasil Buat otomatis di modal.

**Istilah:** satu panggilan `POST /buat-otomatis` = satu *batch server* (satu `batch_id`, maks 100 unit). Satu klik di layar = *aksi Buat otomatis*; karena layar memecah per 20 unit, satu aksi bisa menghasilkan beberapa `batch_id`. Karena itu tombol, dialog, pesan, dan audit memakai istilah “hasil aksi ini”/“hasil Buat otomatis”, bukan “satu batch”; endpoint batal menerima daftar `dokumen_ids` (boleh lintas `batch_id`), bukan satu `batch_id`.

### Masalah

Salah memilih unit atau tanggal dokumen membuat pengguna harus menghapus DRAFT satu per satu.
Belum ada penanda bahwa sebuah DRAFT lahir dari Buat otomatis (bukan dibuat manual).

### Rancangan

1. **Penanda batch (migrasi).** Tambah kolom `batch_id CHAR(36) NULL` pada `pk_dokumen` dan
   indeks `(batch_id, created_by)`; perbarui `docs/schema-mysql.sql` dan buat
   `docs/migrations/migration-pk-buat-otomatis-lanjutan.sql` (tanpa `IF NOT EXISTS` pada
   `ADD COLUMN`). Setiap panggilan `POST /buat-otomatis` membuat UUID baru di server
   (`crypto.randomUUID()`); dokumen yang dibuat dalam panggilan itu mendapat `batch_id` yang sama.
   Dokumen yang dibuat manual/lewat route lain `batch_id` tetap NULL.
2. **Jalur tulis.** `buatDokumenBaru` menerima parameter internal opsional `batchId`; hanya
   service batch yang mengisinya. `DokumenCreateBodySchema` tidak menerima `batch_id` dari klien.
   Respons tiap panggilan menyertakan `batch_id`; layar mencatat semua `batch_id` milik satu aksi (bisa lebih dari satu karena potongan 20 unit). Endpoint batal tidak menerima `batch_id`: syaratnya cukup `batch_id IS NOT NULL` + milik pembuat + DRAFT.
3. **Endpoint batal** `POST /api/perjanjian-kinerja/buat-otomatis/batal` dengan body
   `{ dokumen_ids: number[] }` (1–100 id unik, `safeInt`). Server:
   - guard session → `pkMati` → `bolehEditMenu('riwayat')` (menghapus arsip mengikuti aturan
     DELETE PK, bukan sekadar izin form) → rate limit `buat-otomatis-batal` (usul 5/menit) → Zod;
   - ambil dokumen yang id-nya cocok dengan `created_by = session.userId` **dan**
     `batch_id IS NOT NULL` **dan** `status = 'DRAFT'`; dokumen FINAL, dokumen milik orang lain,
     dan dokumen manual dilewati dan dilaporkan (`dilewati[]`), bukan dihapus;
   - dalam transaksi, baca tahun dokumen dulu lalu ambil kunci `pk_dokumen` per tahun urut
     menaik (urutan sama dengan `buatDokumenBaru`, supaya batal × buat tidak deadlock — L84),
     baru baca baris dengan `FOR UPDATE` dan periksa ulang status DRAFT; hapus header
     (lampiran/anggaran ikut cascade) dan pastikan `affectedRows` sesuai; ulangi periksa
     `status='DRAFT'`/`batch_id` pada perintah hapus;
   - tulis `PK_DOKUMEN_DELETE` per dokumen dan event ringkasan `PK_BUAT_OTOMATIS_BATAL`
     (`P`, terdaftar di tiga tempat audit); kegagalan satu dokumen tidak menghapus dokumen lain
     yang tidak lolos.
4. **UI:** setelah hasil aksi, tombol **Batalkan DRAFT hasil aksi ini (N)** hanya untuk dokumen
   berstatus `dibuat` pada jalur DRAFT. Dialog konfirmasi danger berjudul “Batalkan DRAFT
   hasil Buat otomatis?” menampilkan jumlah + daftar unit; tombol setuju memanggil endpoint,
   lalu hasilnya ditampilkan. Jangan memakai `window.confirm`. Bila ada dokumen yang sudah
   difinalisasi/dilewati di antara hasil, dokumen itu tidak ditawarkan lagi oleh tombol.
   Jumlah panggilan server ditampilkan sebagai “N panggilan server tercatat”, bukan “N batch”.
5. **Batas:** hanya DRAFT hasil Buat otomatis oleh pembuat yang sama; tidak ada undo untuk FINAL atau
   dokumen manual (gunakan DELETE yang ada sesuai izin). Penghapusan permanen.

### Keamanan

- Ini endpoint destruktif; wajib: session, sakelar maintenance, izin edit menu Riwayat, rate
  limit, Zod ketat, kepemilikan per dokumen (`created_by`), status DRAFT dicek ulang di dalam
  transaksi, kunci tahun, dan audit. Jangan memberi pengecualian admin untuk melewati
  kepemilikan lewat endpoint undo; admin memakai jalur DELETE yang sudah diaudit.
- `batch_id` tidak pernah diterima dari body create; UUID dibuat server. Jangan menerima daftar
  dokumen dari sumber tak tepercaya di luar batas 100/unique/safeInt.
- Transaksi harus atomik untuk dokumen yang lolos; galat tak terduga dicatat server dan klien
  menerima pesan generik. Jangan menghapus kunci `blud_locks` data asli.

### Data, berkas, dan uji

- Migrasi: `pk_dokumen.batch_id` + indeks; perbarui `docs/schema-mysql.sql` dan file migrasi;
  perbarui semua pemanggil `buatDokumenBaru` (L69) agar parameter baru opsional tidak merusak
  create manual/salin draft.
- Berkas: `lib/data/pk.ts`, `lib/data/pk-buat-otomatis.ts`, route batch + route batal baru,
  `pk-schemas.ts`, auditlog/retensi/pantau-audit, modal, uji.
- Uji: batch membuat `batch_id`; endpoint batal hanya menghapus DRAFT milik pembuat dengan
  `batch_id`; dokumen FINAL/orang lain/manual dilewati; `affectedRows`; audit per dokumen +
  ringkasan; rate limit; tanpa sesi 401; izin salah 403; rollback saat error; uji istilah:
  tombol/dialog/pesan modal dan audit tidak menyebut “satu batch”/“batch ini” untuk satu aksi,
  dan dokumen ini menjelaskan beda batch server vs aksi.

---

## 16. Butir 15 — Ekspor ringkasan hasil batch ke CSV

Status: **SUDAH DIKERJAKAN 2 Jan 2027** — `lib/pk/ringkasan-csv.ts` (BOM, urutan kolom, guard formula injection), tombol Unduh ringkasan CSV di modal (Blob + URL objek dibebaskan).

### Masalah

Hasil batch hanya tampil di modal. Untuk arsip kerja atau serah terima, pengguna perlu daftar
status per unit tanpa menyalin satu per satu.

### Rancangan

- Tombol **Unduh ringkasan CSV** di bagian hasil batch (dan opsional di pratinjau satu unit).
- Dibuat di klien dari data hasil yang sudah diterima; tidak perlu endpoint baru dan tidak
  menulis DB.
- Kolom: `tahun`, `jenis_pk`, `unit`, `status`, `dokumen_id`, `jumlah_lampiran`,
  `jumlah_anggaran`, `jumlah_dilewati`, `pesan` (satu baris), `waktu_proses` bila tersedia.
- Berkas UTF-8 dengan BOM, nama `ringkasan-buat-otomatis-<tahun>-<jenis>.csv`. Gunakan fungsi
  murni pembentuk CSV yang diuji.

### Keamanan

- **Cegah formula injection**: setiap sel teks yang diawali `=`, `+`, `-`, `@`, tab, atau CR
  diberi awalan apostrof sebelum dikutip; kutip ganda digandakan; CR/LF di dalam sel diganti
  spasi. Jangan memakai `eval`, HTML, atau unduhan dari URL eksternal.
- Data hanya berisi ringkasan yang sudah tampil di layar; jangan menambah NIP/pejabat. Tidak
  perlu audit khusus; bila ditambahkan, gunakan event `S` dan daftarkan di tiga tempat audit.
- Unduhan memakai `Blob` + URL objek yang dibebaskan setelah selesai; aman dari CSP.

### Data, berkas, dan uji

- Tanpa migrasi.
- Berkas: helper CSV, tombol di modal, uji unit.
- Uji: sel berisi koma/kutip/baris baru dikutip benar; sel berawalan `=`/`+`/`-`/`@` diamankan;
  urutan kolom dan nilai kosong benar; tidak ada data sensitif.

---

## 17. Butir 16 — Batas laju berbasis jumlah unit

Status: **SUDAH DIKERJAKAN 2 Jan 2027** — `checkRateLimitWeighted` di `lib/security/ratelimit.ts` (Upstash/local INCRBY/memori), `BATAS_UNIT_PER_MENIT_BATCH=300` dipakai route batch setelah Zod, `429` + `Retry-After`.

### Masalah

Rate limit `buat-otomatis-batch` sekarang menghitung permintaan (10/menit per pengguna), bukan
jumlah unit. Satu permintaan bisa membawa 100 unit, sehingga kuota efektif mencapai 1.000 unit
per menit dan dapat membebani DB.

### Rancangan

- Tetap pertahankan batas permintaan yang ada (10/menit) sebagai lapis pertama.
- Tambah batas berbasis unit setelah Zod berhasil memvalidasi body (agar jumlah unit sudah
  dibatasi `BATAS_UNIT_BATCH=100`): usul konstanta `BATAS_UNIT_PER_MENIT_BATCH = 300` di
  `lib/pk/buat-otomatis.ts`.
- Semua unit dalam permintaan yang akan diproses dihitung; bila penambahan unit melewati kuota,
  server membalas `429` dengan `Retry-After` sebelum service batch berjalan. Kunci per
  `session.userId`, jendela 60 detik; status 429 tidak memproses dokumen apa pun.
- Implementasi penghitung atomik di `lib/security/ratelimit.ts` agar adil untuk Redis/Upstash
  maupun mode memori per-proses (intranet): operasi tambah + baca + TTL harus atomik
  (`INCRBY`/skrip Lua atau padanan yang sudah ada); jangan baca-lalu-tulis di JS (L55).
  Tulis uji untuk kedua mode bila memungkinkan; mode memori tetap mengikuti catatan instalasi
  intranet.
- Klien modal memakai potongan 20 unit (butir 3), jadi 100 unit = 5 permintaan dan masih di
  bawah kuota 300 unit. Bila menerima 429, tampilkan pesan tunggu dan jangan mengulang otomatis
  tanpa aksi pengguna.
- Batas pratinjau/kesiapan/status/banding tetap memakai rate limit masing-masing; butir ini
  hanya untuk endpoint pembuatan batch.

### Keamanan

- Kunci per pengguna terautentikasi, bukan hanya IP; tetap di server; header `Retry-After`
  memakai nilai aman (bilangan bulat detik).
- Jangan menambah balasan yang membocorkan detail backend rate limit. Jangan memakai
  `x-forwarded-for` klien mentah untuk identitas kuota (sudah ditangani helper yang ada).
- Batas unit tidak boleh menggantikan validasi Zod, izin menu, atau kunci tahun.

### Data, berkas, dan uji

- Tanpa migrasi.
- Berkas: `lib/security/ratelimit.ts` (helper berbobot), `lib/data/pk-schemas.ts`,
  `lib/pk/buat-otomatis.ts` (konstanta), route batch, uji.
- Uji: 3 permintaan × 100 unit melewati kuota 300 → permintaan ke-4 kena 429; permintaan 1 unit
  tetap dibatasi batas permintaan 10/menit; `Retry-After` valid; body tidak valid tidak
  mengonsumsi kuota; tanpa sesi/izin tetap 401/403 lebih dulu.

---

## 18. Tahapan pengerjaan dan definisi selesai

Setiap fase dikerjakan sebagai satu rangkaian perubahan yang ikut memperbarui seluruh jalur
terkait (L69): route, skema Zod, UI, audit/retensi, uji, konsep, dan `docs/schema-mysql.sql` +
migrasi bila ada.

| Fase | Butir | Fokus | Syarat selesai minimum |
|---|---|---|---|
| 1 | 1–4 | Kehilangan data, kesiapan, beban, bentrok | Uji unit/statis + uji endpoint live di tahun kotak pasir; 103 uji `test-pk-buat-otomatis` tetap lulus; build lulus; tidak ada data uji tersisa |
| 2 | 5–8 | Audit, rincian, tindak lanjut, data basi | Uji audit/retensi, skema Simpan, uji 409 `PK_DATA_BASI`, uji murni rincian; build lulus |
| 3 | 9–13 | Kontrol BLUD, kualitas Master, E2E, banding, pemilih unit | Uji murni baru + perluasan uji Chrome CDP; pemeriksaan token/tooltip/desain tetap lulus |
| 4 | 14–16 | Undo, ekspor, batas unit | Migrasi diuji di kotak pasir; uji endpoint batal/rate limit; build lulus |

Pemeriksaan yang wajib lulus saat implementasi (mengikuti CI yang ada):

- `npm run build`
- `npx tsx scripts/test-pk-buat-otomatis.mts` (dan uji PK lain yang terdampak)
- `npx tsx scripts/test-pk-sesuai-pdf.mts` bila bentuk dokumen/field Simpan berubah
- `npm run check:tokens`, `check:tooltip`, `check:sql`, `check:tanggal`, `check:killswitch`
- `npx tsx scripts/test-retensi-audit.mts` bila ada event audit baru
- Uji endpoint live dengan login asli, rate limit aktif, audit diperiksa, dan pembersihan data
  kotak pasir (pola uji endpoint batch yang sudah ada).

Setiap butir yang menambah route atau aksi UI wajib memeriksa kamus `docs/design/DESIGN-SYSTEM.md`
(tanpa native `window.confirm`/`alert` dan tanpa atribut HTML `title`). Uji E2E memakai Chrome CDP
yang sudah ada di `scripts/test-ui-smoke.mjs`; tidak menambah dependensi baru kecuali diputuskan
terpisah.

---

## 19. Keputusan yang perlu disetujui pemilik

1. **Butir 1:** pilihan bawaan dialog adalah **Tambahkan yang belum ada**; **Ganti semua**
   bergaya danger. Header tetap hanya mengisi kolom kosong.
2. **Butir 2:** panel kesiapan memakai izin edit menu Form PK (bukan izin baca saja) dan mencatat
   satu event baca `S` per muat.
3. **Butir 3:** batch dari layar dipecah menjadi potongan 20 unit; server tetap menerima hingga
   100 unit per permintaan untuk kompatibilitas API.
4. **Butir 4:** bentrok hanya peringatan; tidak memblokir Simpan. Dokumen lama tanpa `renaksi_id`
   hanya diberi status kemungkinan.
5. **Butir 5:** audit keputusan dicatat saat Simpan, bukan saat klik Terapkan; event baru
   `PK_BUAT_OTOMATIS_SIMPAN`.
6. **Butir 6:** rincian nominal hanya di pratinjau; tidak disimpan sebagai tabel pada tahap ini.
7. **Butir 8:** perubahan data sumber saat Simpan menghasilkan 409 dan wajib konfirmasi eksplisit
   untuk tetap menyimpan data lama.
8. **Butir 12:** pembanding tahun lalu memilih dokumen FINAL terbaru, atau dokumen terbaru bila
   tidak ada FINAL.
9. **Butir 14:** undo hanya untuk DRAFT hasil batch milik pembuat sendiri dan memerlukan izin
   edit Riwayat; FINAL dan dokumen manual tidak bisa dihapus lewat undo.
10. **Butir 16:** kuota 300 unit per menit per pengguna di samping batas 10 permintaan per menit.
11. **Uji E2E:** memakai Chrome CDP yang sudah ada; tidak menambah dependensi.

Bila ada butir yang ditolak atau diubah, catat keputusannya di dokumen ini sebelum implementasi.
