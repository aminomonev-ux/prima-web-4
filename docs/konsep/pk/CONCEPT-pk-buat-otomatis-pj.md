# Konsep: Master PJ, tag PJ di Renaksi, cek IKI lebih pintar, dan Buat Otomatis Form PK

Status: DISETUJUI 30 Des 2026 dengan dua perubahan pemilik: Master PJ global (bukan per tahun) dan sumber anggaran hanya digabung di dalam satu entitas yang memang punya lebih dari satu sumber. Rencana kerja: `docs/superpowers/plans/2026-12-30-pk-buat-otomatis-pj.md`.

## 1. Masalah

- Renaksi belum menyimpan siapa penanggung jawab (PJ) tiap baris. Akibatnya Form PK masih diisi
  manual: petugas mencocokkan sendiri baris Renaksi, sasaran di Master Sasaran, program di Master
  Program, hierarki Master Unit Kerja, dan nominal BLUD.
- Salah tag PJ di Renaksi (unit PJ bukan wilayah unit PK, atau levelnya tidak cocok) tidak ketahuan;
  sistem menerima apa adanya.
- Cek IKI vs Renaksi hanya mencocokkan teks persis (RHK + indikator). Contoh yang gagal:
  `NDR (Net Death Rate) RSJD Dr. Amino Gondohutomo` vs `Net Death Rate (NDR) RSJD ...`, dan
  `Indeks Kepuasan Masyarakat Perangkat Daerah ...` vs `Indeks Kepuasan Masyarakat (IKM) ...`.

## 2. Master PJ (menu baru di Renaksi)

1. Tabel baru `renaksi_pj`, **global** (satu daftar untuk semua tahun): id, nama (wajib),
   jabatan (wajib), unit_kerja (wajib, nama unit dari `pk_unit_kerja`), nip (opsional),
   blud_pj_label (opsional), active. Nama unit bertahan lintas tahun sampai ada aturan baru
   (mis. Pergub) yang menggantinya; nama pejabat tetap dicatat per tahun di `pk_pejabat`.
2. Form entri mirip tabel Master Unit Kerja PK: tambah, ubah, nonaktifkan; impor Excel dengan
   pratinjau dan deteksi duplikat (nama + jabatan + unit_kerja sama; NIP sama hanya ditolak bila
   jabatan dan unit kerjanya juga sama, sebab satu orang boleh tercatat di beberapa baris untuk
   jabatan rangkap/plt). Hasil impor masuk form dulu, menulis lewat Simpan. Bila pejabat berganti,
   tambah baris baru lalu nonaktifkan yang lama supaya tag PJ tahun-tahun sebelumnya tetap menunjuk
   orang yang benar. Bila unit di berkas tidak dikenali, impor mencocokkan NIP lalu nama ke
   `pk_pejabat` sebagai fallback (status "dari pejabat — cek"); unit yang sudah cocok tidak diubah.
3. **Relasi dengan `blud_pj_label`: terpisah, dipetakan lewat kolom opsional.** `blud_pj_label`
   adalah label jabatan di DPA (mis. "Kasubbag Akuntansi"); Master PJ adalah orang yang menjabat di
   unit PK. Nominal BLUD PK tetap memakai peta lama `pk_unit_kerja_blud_pj` (unit ↔ label PJ) lewat
   `nominalBludUnit`. Kolom `blud_pj_label` di Master PJ hanya rujukan, bukan sumber nominal.
   Bila labelnya tidak ada di peta unit, itu hanya jadi peringatan di Master PJ.

## 3. Tag PJ di Renaksi

1. Kolom baru `rencana_aksi.pj_id` (NULL boleh, rujukan lunak ke `renaksi_pj` global, index tahun + pj_id).
2. Dropdown PJ di form Data Entry **semua level** (tujuan, sasaran, program, kegiatan,
   sub-kegiatan), opsional. Pilihan bisa dikosongkan. Label pilihan memakai nama — jabatan (unit
   kerja), sehingga nama orang yang punya beberapa baris Master PJ (mis. Kabid Pelayanan Medis vs
   Plt. Wadir Pelayanan) tetap bisa dibedakan.
3. **Warisan PJ:** PJ efektif satu baris = tag sendiri; bila kosong, ambil leluhur terdekat yang
   ber-tag mengikuti hierarki Renaksi (`sasaran` → `tujuan`; `program` → `sasaran`; `kegiatan` →
   `program`; `sub-kegiatan` → `kegiatan`). Tampilan menyebut asalnya ("tag sendiri" / "warisan
   dari Sasaran X"). Bila beberapa baris kegiatan bernama sama punya tag PJ berbeda, sub-kegiatan
   tanpa tag mengikuti baris kegiatan terdekat sebelum barisnya (urutan id); tautan
   `induk_indikator_id` selalu didahulukan. Bila tetap tidak ada acuan yang jelas, hasilnya konflik
   dan tidak ditebak.
4. Peringatan ringan saat memilih PJ: unit PJ lebih dalam daripada level baris (mis. unit
   sub-kegiatan di baris program) atau PJ nonaktif. Pemeriksaan tegas ada di Buat Otomatis (§5.3).
5. Tag PJ dipakai cek IKI (§4) dan Buat Otomatis (§5). Unduhan dan cetak Renaksi menampilkan kolom
   **Penanggung Jawab** berisi PJ efektif tiap baris (tag sendiri atau warisan); impor Renaksi belum
   membaca kolom PJ (kolom tambahan diabaikan pembaca berkas).

## 4. Cek IKI vs Renaksi lebih pintar

Aturan lama (`lib/iki/pasangkan-renaksi.ts`) tetap: cocok teks = RHK + indikator, hanya pasangan
tunggal, tautan lama menang, tidak pernah menautkan yang ambigu.

1. **Normalisasi teks** sebelum membandingkan: buang penanda matriks, nomor urut, tanda baca, huruf
   besar/spasi, dan samakan singkatan dalam tanda kurung dengan kepanjangannya
   (`NDR (Net Death Rate)` = `Net Death Rate (NDR)`), urutan kata bebas.
2. **Calon "Mirip":** baris Renaksi yang tidak cocok persis tetapi skornya lewat ambang tampil di
   kartu sebagai calon mirip, dengan skor dan alasannya. Calon mirip **tidak pernah** ditautkan
   otomatis; penautan tetap lewat pilih manual yang sudah ada.
3. **Tag PJ memperkuat calon:** bila kartu IKI punya unit/PJ dan baris Renaksi punya PJ yang sama
   atau satu rantai unit, calon itu didahulukan dan skornya naik. Calon dari unit lain tidak
   dihilangkan, hanya diurut belakang.

## 5. Buat otomatis Form PK

### 5.1 Tempat dan alur

- Tombol **Buat otomatis** di Form PK, untuk dokumen baru. Mode **Satu unit (pratinjau ke form)**:
  pengguna memilih unit Pihak Pertama; sistem mengisi form; pengguna memeriksa lalu menekan Simpan.
  **Berhenti di form** (L78): tidak ada penulisan dokumen dari modal untuk mode ini. Mode **Banyak
  unit (buat langsung)** ditambahkan 2 Jan 2027 untuk memilih beberapa unit atau mencentang semua
  lalu membuat semua dokumen DRAFT sekaligus — lihat §8.4.
- Pihak Pertama = unit yang dipilih (hanya unit aktif yang `selectable_as_pertama`).
  Pihak Kedua = atasan unit itu (`atasan_default`). Nama, jabatan, pangkat, NIP diisi dari
  `pk_pejabat` tahun itu bila ada; bila tidak ada, dibiarkan kosong untuk diisi manual.
- Dokumen PK **sudah ada** untuk tahun + unit + jenis yang sama → ditolak dengan arahan membuka
  dan mengedit dokumen itu di Riwayat.

### 5.2 Pintu masuk: Master Program dan Master Sasaran harus terisi

- Sebelum tombol jalan, sistem memeriksa tahun itu sudah punya isi Master Program dan Master
  Sasaran. Bila salah satu kosong → tombol nonaktif dengan pesan: isi dulu lewat tombol
  **Import Renaksi** yang sudah ada di menu Master Program dan Master Sasaran, lalu Simpan.
- Sudah dicek: kedua menu itu memang **tidak menampilkan anggaran**. Master Program hanya hierarki
  program/kegiatan/sub-kegiatan; Master Sasaran hanya sasaran, indikator, target, satuan. Karena itu
  nominal anggaran tidak diambil dari keduanya, melainkan dari Renaksi dan Rekap PJ BLUD (§5.5).

### 5.3 Deteksi kecocokan PJ dan hierarki

1. Ambil level unit PK terpilih dan seluruh bawahannya dari `pk_unit_kerja` (rantai `atasan_default`).
2. Ambil baris Renaksi tahun itu pada level unit. Hitung PJ efektif tiap baris (tag sendiri atau
   warisan, §3.3).
3. Golongkan tiap baris:
   - Pencocokan entitas ke Master Program memakai nama struktural; ke Master Sasaran memakai
     seluruh outcome program/kegiatan untuk nama struktural yang sama (satu nama program/kegiatan
     bisa punya beberapa baris outcome, mis. beberapa program di bawah nama program yang sama).
     Entitas dianggap ada bila salah satu kombinasi outcome-nya ada di Master Sasaran.
     Tautan `renaksi_id` lampiran memilih baris Renaksi yang cocok **tunggal** di entitas itu
     berdasarkan sasaran/indikatornya, bukan outcome leluhur pertama; bila ada lebih dari satu
     kandidat, tautan dibiarkan kosong (tidak ditebak).
   - **Cocok** — unit PJ = unit terpilih, atau unit PJ adalah bawahan unit terpilih (dicatat
     "milik <sub-unit>"). Unit berawalan `Plt.`/`Plh.`/`Pjs.` dianggap unit yang sama dengan jabatan
     definitifnya (mis. `Plt. Wadir Pelayanan` = `Wadir Pelayanan`), termasuk rantai bawahannya;
     pejabat Pihak Pertama memakai pejabat unit Plt bila unit definitif belum punya pejabat tahun itu.
     Bila unit PJ tidak dikenal di Master Unit Kerja, NIP lalu nama PJ dicocokkan ke `pk_pejabat`
     tahun itu sebagai fallback — nama unit pejabat juga dinormalkan `Plt.`/`Plh.`/`Pjs.` ke unit
     definitif di Master Unit Kerja; pencocokan unit kerja tetap jalur utama.
   - **Dilewati (tanpa PJ)** — tidak ada tag di baris maupun leluhurnya. Bisa ditambahkan manual
     lewat picker yang ada, atau dicentang di pratinjau.
   - **Dilewati (bukan wilayah)** — unit PJ adalah atasan unit terpilih atau unit cabang lain.
     Dilaporkan, tidak dipakai.
   - **Perlu dicek** — tidak pernah dipakai otomatis tanpa konfirmasi; bawaan tidak ikut, pengguna
     mencentang yang memang benar:
     a. unit PJ beda cabang dari unit terpilih;
     b. level unit PJ lebih dalam daripada level baris (mis. unit sub-kegiatan pada baris program);
     c. tag baris bertentangan dengan tag leluhur (cabang berbeda);
     d. PJ nonaktif;
     e. entitas Renaksi tidak ada di Master Program atau Master Sasaran → dilewati dan dilaporkan,
        indikator tidak dikarang.
4. Bila ada baris "Perlu dicek", pratinjau menyebut baris dan alasannya. Pengguna memilih ikut atau
   tidak sebelum menerapkan ke form.

### 5.4 Lampiran

- Hanya baris pada level unit (aturan Form PK sekarang).
- **Satu sasaran/outcome program = satu entitas yang bisa dipilih.** Bila satu nama program punya
  beberapa indikator/sasaran (mis. `PROGRAM PENUNJANG` dengan outcome CRR, pelayanan umum, dan
  perencanaan), tiap outcome berdiri sendiri di checklist, lampiran, dan penentuan BLUD; nama
  tampil entitas memakai teks outcome saat outcome-nya lebih dari satu. Baris anggaran tetap
  digabung per entitas struktural (satu program tetap satu baris, mis. `APBD & BLUD`). Level
  kegiatan/sub-kegiatan tetap memakai nama struktural seperti sebelumnya.
- Tiap entitas cocok mengambil sasaran, indikator, target, satuan dari Master Sasaran memakai
  aturan picker yang ada (`pilihanSasaran`, `sidikLampiran`, `sisipLampiran`): satu sasaran satu
  nomor. Bila satu entitas dipakai beberapa unit, hanya indikator yang milik baris Renaksi unit
  terpilih yang diambil; indikator Master Sasaran yang cocok dengan baris Renaksi unit lain tidak ikut.
  Indikator manual Master Sasaran (tidak ada di Renaksi) tetap ikut. Tautan `renaksi_id` diisi bila
  cocok tunggal.
- Baris yang tidak ada di Master Sasaran tidak dibuat; masuk daftar "Dilewati".
- Entitas tanpa pagu non-BLUD dan bukan penerima BLUD tetap masuk lampiran; hanya baris anggarannya
  yang dilewati dengan peringatan. Entitas yang punya pagu tetapi sumber dananya kosong juga tetap
  masuk lampiran; hanya baris anggarannya yang dilewati.
- **Pilihan "Dengan BLUD"** (kekhususan RS): entitas level unit yang di Renaksi memiliki sub-kegiatan
  bersumber dana `BLUD` ditampilkan di modal (program/kegiatan/sub kegiatan sesuai level unit) dan
  otomatis dimasukkan ke lampiran bersama entitas wilayah yang sudah cocok, walau PJ-nya di luar
  wilayah unit. Sebabnya kegiatan inti RS ada di BLUD dan satu sub-kegiatan tidak bisa dibagi rata
  ke semua sub bidang/bagian. Entitas yang tidak ada di Master Sasaran tetap dilewati dengan pesan.

### 5.5 Anggaran (format Word sekarang tidak diubah)

- Satu baris per entitas level unit, sama seperti tabel Anggaran PK sekarang: Uraian = nama
  entitas (tanda bintang penanda matriks Renaksi dibersihkan untuk tampilan; pencocokan entitas
  tetap memakai nama mentah), Keterangan Sumber = label sumber, Nominal = jumlah. Label gabungan memakai pola yang
  sudah ada (`lib/pk/sumber-dana.ts`, `lib/pk/tabel-word.ts`), mis. "APBD & BLUD"; baris yang
  memuat BLUD ditandai `auto_filled_from_blud`.
- **Nominal non-BLUD** = pagu Renaksi entitas itu (naik dari sub-kegiatan), dijumlah per sumber.
  Bila entitas dipakai beberapa unit, hanya sub-kegiatan yang PJ-nya di wilayah unit terpilih yang
  dihitung (tidak dobel antar-PK unit). Sumber `BLUD` di Renaksi diabaikan karena diganti angka
  Rekap PJ BLUD unit pada versi DPA/Pergeseran terpilih (angka "Total BLUD versi ini"). Pada
  pilihan **Dengan BLUD**, entitas level unit yang punya sub-kegiatan bersumber BLUD di Renaksi
  yang menentukan entitas mana yang diberi baris BLUD, tetapi nominalnya tetap dari Rekap PJ BLUD
  versi terpilih, bukan pagu BLUD Renaksi. Bila ada beberapa entitas BLUD di level unit itu,
  total DPA dibagi sebanding pagu BLUD Renaksi masing-masing di antara entitas yang ikut dipakai
  (tidak `entitas_hilang` dan punya sasaran di Master Sasaran) supaya jumlahnya tetap sama dengan
  total DPA (tidak dobel dan tidak hilang). Sumber non-BLUD hanya milik entitas itu sendiri; sumber yang kosong/`Tanpa sumber` tidak diberi label karangan.
- **Peringatan pagu hilang:** bila ada sub-kegiatan ber-pagu non-BLUD di entitas yang dipakai,
  tetapi PJ efektifnya bentrok atau tidak jelas sehingga tidak masuk `milik_unit`, pratinjau
  memberi peringatan berisi nama sub-kegiatan dan nominal yang tidak dihitung.
- **Sumber digabung hanya di dalam satu entitas yang memang punya lebih dari satu sumber.**
  Contoh: satu program punya APBD dan BLUD → satu baris "APBD & BLUD"; satu kegiatan punya dua
  sub-kegiatan dengan sumber APBD dan DBHCHT → satu baris kegiatan "APBD & DBHCHT". Sebaliknya,
  jangan menggabungkan sumber dari entitas yang berbeda: program A hanya APBD dan program B hanya
  BLUD tetap dua baris terpisah; bila di bawah satu entitas hanya ada satu sumber, labelnya sumber
  itu saja.
- **Nominal BLUD** = fungsi yang sudah ada `nominalBludUnit` (aturan sama dengan Cetak Rekap PJ),
  memakai versi yang sedang berlaku (`sumberPaguTahun`, mis. Pergeseran/DPA terbaru). Sumber dan
  versinya disebut di pratinjau. Bila `BELUM_DIPETAKAN` atau `VERSI_TIDAK_ADA`, jangan mengisi nol
  diam-diam: tampilkan peringatan dan isi bagian non-BLUD saja. Pilihan **Dengan BLUD** tetap
  menambah lampiran entitas BLUD-nya, tetapi tanpa angka DPA yang tersedia baris anggaran BLUD
  dilewati dengan peringatan — pagu BLUD Renaksi tidak dipakai pengganti.
- **Satu program dengan dua sumber** (kasus Wadir Umum dan Keuangan): program Penunjang punya APBD
  dari pagu Renaksi dan BLUD dari Rekap PJ, sehingga satu baris berlabel "APBD & BLUD". Angka
  mengikuti Renaksi + Rekap PJ terbaru; angka contoh di dokumen Word lama bisa berbeda karena
  diketik manual.
- Baris anggaran penerima BLUD dipilih di pratinjau; bawaannya entitas yang di Renaksi punya pagu
  BLUD. Bila lebih dari satu atau tidak jelas, pengguna memilih barisnya. Penerima BLUD hanya
  menambahkan porsi BLUD ke barisnya sendiri; baris lain tidak ikut berlabel BLUD. Pilihan
  **Dengan BLUD** tidak memilih satu entitas: semua entitas level unit bersumber BLUD di Renaksi
  mendapat baris anggaran BLUD sendiri (nominal dari Rekap PJ BLUD versi terpilih, dibagi
  sebanding pagu BLUD Renaksi bila entitasnya lebih dari satu).
- Panjang keterangan sumber dibatasi kolom yang ada (50 huruf); bila gabungan sumber melebihi itu,
  pratinjau memberi tahu supaya pengguna merapikan labelnya.

### 5.6 Pratinjau dan isi form

- Modal pratinjau memuat: unit dan level, Pihak Pertama/Kedua dari pejabat, daftar Lampiran, daftar
  Anggaran (uraian, sumber, nominal, asal angka), daftar Dilewati, daftar Perlu dicek dengan
  centang, pilihan Tanpa BLUD / Dengan BLUD / entitas penerima, versi BLUD, dan peringatan. Daftar versi BLUD mengikuti tahun anggaran PK dan labelnya
  menyebut tahun anggaran (mis. "DPA 2027 · 31-12-2026"), karena tanggal versi DPA 2027 bisa jatuh
  di tahun sebelumnya.
- **Terapkan ke form** hanya mengisi state form (`setForm`), belum menyimpan. Semua baris masih bisa
  diedit atau dihapus dengan picker dan aksi yang ada. Baris tanpa PJ bisa ditambahkan manual.
- Simpan dan Finalisasi tetap lewat jalur lama (validasi, CAS versi, `saveDokumen`).

## 6. Data, akses, dan uji

- Migrasi: tabel `renaksi_pj`; kolom `rencana_aksi.pj_id` + index; perbarui `docs/schema-mysql.sql`.
- Hak menu: Master PJ mengikuti hak edit menu Renaksi; tombol Buat Otomatis mengikuti hak ubah Form
  PK yang sudah ada. Event audit baru didaftarkan di daftar retensi.
- Uji: aturan murni (warisan PJ, klasifikasi cocok/perlu dicek/dilewati, agregasi pagu per sumber,
  penyusunan baris lampiran & anggaran) diuji tanpa DB; alur Simpan diuji di kotak pasir. Contoh
  nyata dari §1 dan §5.5 dipakai sebagai uji regresi.

## 7. Keputusan pemilik (disetujui 30 Des 2026)

1. Master PJ **global** — nama unit bertahan lintas tahun; hanya nama pejabat yang dicatat per tahun
   di `pk_pejabat`. `blud_pj_label` tetap rujukan opsional.
2. Tag PJ di Renaksi diwarisi dari leluhur terdekat bila baris tidak ber-tag.
3. Sumber **tidak** digabung lintas entitas. Satu entitas yang punya beberapa sumber di dalam
   wilayahnya sendiri (1 program dengan 2 sumber, atau 1 kegiatan dengan 2 sub-kegiatan bersumber
   beda) memakai satu label "X & Y" seperti format PK sekarang; entitas lain tetap baris sendiri.
4. Baris penerima BLUD dipilih di pratinjau (bawaan: entitas yang punya pagu BLUD di Renaksi).
   Pilihan **Dengan BLUD** menambahkan semua entitas level unit bersumber dana BLUD di Renaksi ke
   lampiran dan anggaran (kekhususan RS; satu sub-kegiatan BLUD tidak dibagi rata ke semua sub bidang),
   dengan nominal BLUD dari Rekap PJ BLUD versi terpilih (31 Des 2026: bukan pagu BLUD Renaksi).
5. Baris "Perlu dicek" bawaan tidak ikut; pengguna yang mencentang.

## 8. Pilih semua/sebagian (checklist) dan BLUD otomatis

Status: **DIKERJAKAN 1 Jan 2027** — modul murni `lib/pk/buat-otomatis.ts` (`deteksiBludOtomatis`,
`porsiBludEntitas` dengan filter `kunci_terpilih`, `susunDrafPk` dengan `entitas_dipilih` dan
`blud_otomatis`), `lib/data/pk-blud-nominal.ts` (fallback peta BLUD atasan), dan modal
`BuatOtomatisModal.tsx` (sakelar **Otomatis (checklist)** / **Manual (pilih penerima)**). Versi
manual "Buat otomatis" yang sekarang (radio Tanpa BLUD / Dengan BLUD / penerima entitas)
**tetap ada**; ini tambahan alur baru, bukan pengganti.

Catatan implementasi: fallback "Dengan BLUD" hanya dipakai bila unit **tidak punya entitas Renaksi
bersumber BLUD** di level unit tersebut dan porsinya tidak dibagi secara kira-kira. Porsi DPA unit
masuk otomatis hanya bila tepat satu entitas yang bisa dibuat; bila lebih dari satu, BLUD tidak
masuk dan pengguna diminta mencentang satu entitas atau memakai cara Manual. Bila unit punya
entitas bersumber BLUD tetapi entitas itu tidak dicentang, porsinya tidak dipindahkan ke entitas
non-BLUD; pratinjau memberi peringatan. Lookup peta BLUD juga dibatasi: unit memakai mapping
sendiri, alias `kunciUnit` yang sama (mis. Plt.), label di peta atasan yang cocok dengan nama unit,
atau peta unit bawahannya — tidak pernah mengambil seluruh total peta atasan.

### 8.1 Pilihan sebelum generate: semua atau sebagian

1. Pratinjau menampilkan daftar entitas yang bisa dibuat (program/kegiatan/sub kegiatan sesuai level
   unit) dalam bentuk **checklist**. Pengguna memilih **Semua** atau **Beberapa** — hanya entitas
   yang dicentang yang masuk ke lampiran, anggaran, dan diterapkan ke form.
2. Pilihan ini dipakai bersama lampiran/anggaran yang sudah ada; "Perlu dicek" tetap centang
   terpisah seperti §5.3. Entitas yang tidak dicentang tidak dihapus dari pratinjau, hanya tidak
   ikut diterapkan.

### 8.2 Deteksi BLUD otomatis (tanpa radio manual)

1. **Cocokkan unit ke Rekap PJ BLUD versi terpilih.** Nama unit PK (atau unit atasan yang sudah
   dipetakan di Master Unit — `pk_unit_kerja_blud_pj`, kolom "BLUD PJ" di Master Unit) dicocokkan ke
   peta unit → label PJ BLUD. Untuk level sub kegiatan, label = nama unit itu sendiri. Bila unit
   tidak ada di peta/rekap atau porsi unit Rp 0 → unit tidak dapat BLUD.
2. **Unit punya sumber BLUD di Renaksi.** Bila entitas yang dicentang punya baris Renaksi bersumber
   dana `BLUD` (program/kegiatan/sub kegiatan, termasuk lewat induk seperti kasubbag atasannya yang
   PJ-nya sudah dipetakan di Master Unit dan cocok dengan sasaran), BLUD otomatis menempel ke
   entitas itu sebagai **penerima entitas** (sama dengan memilih entitas penerima BLUD manual).
3. **Unit ada di Rekap PJ BLUD tetapi Renaksi tidak punya sumber BLUD.** Bila tidak ada entitas
   bersumber BLUD di Renaksi tetapi unit ada di Rekap PJ BLUD dengan porsi > 0, otomatis memakai
   mode **"Dengan BLUD"**: porsi DPA unit dipakai untuk entitas yang dipilih, tanpa perlu klik radio.
4. **Nominal tetap dari DPA BLUD**, yaitu porsi unit pada Rekap PJ BLUD versi DPA/Pergeseran
   terpilih ("Total BLUD versi ini") — bukan pagu BLUD Renaksi. Bila ada beberapa entitas
   bersumber BLUD, porsi dibagi sebanding pagu BLUD Renaksi masing-masing seperti aturan sekarang
   (`porsiBludEntitas`), jumlah selalu sama dengan porsi unit. Bila versi belum ada/unit belum
   dipetakan, muncul peringatan dan angka Renaksi BLUD tidak dipakai pengganti.

### 8.3 BLUD hanya untuk sasaran/outcome yang benar-benar bersumber BLUD (2 Jan 2027)

Satu nama program/kegiatan bisa punya beberapa baris outcome (sasaran/indikator berbeda). Dulu
`entitas_key` hanya nama struktural dan `lewatBlud` meloloskan SEMUA baris level unit dengan
`entitas_key` itu, sehingga satu program dengan tiga outcome (mis. `PROGRAM PENUNJANG URUSAN
PEMERINTAHAN DAERAH PROVINSI`: CRR, pelayanan umum, perencanaan) menarik ketiga sasaran ke lampiran
walau hanya satu yang sub-kegiatannya bersumber BLUD. Kini:

1. Di level program, `kunciEntitasBaris` memasukkan outcome/sasaran, jadi tiap outcome adalah
   entitas terpisah di checklist, lampiran, dan penentuan BLUD. Level kegiatan/sub-kegiatan tidak
   diubah. `idBarisSumberBlud` menelusuri induk (`induk_indikator_id`, cadangan baris induk bernama
   sama terdekat sebelum id) dari sub-kegiatan bersumber BLUD; hanya baris di jalur itu yang boleh
   lolos lewat BLUD, baik pada BLUD otomatis maupun pilihan **Dengan BLUD** manual.
   `barisSubMilikEntitas` di level program juga menelusuri pohon Renaksi, sehingga pagu
   sub-kegiatan outcome APBD tidak dihitung ke outcome BLUD (dan sebaliknya).
2. Baris kerabat satu nama entitas tetap harus `cocok` atau dicentang di "Perlu dicek". Bila
   semua outcome cocok, pengguna bisa memilih outcome BLUD saja di checklist; anggaran tetap satu
   baris per entitas struktural (gabungan sumber dari outcome yang dipilih).
3. Porsi BLUD (`porsiBludEntitas`) hanya menghitung entitas outcome yang baris BLUD-nya ada di
   klasifikasi, tidak `entitas_hilang`, dan cocok dengan Master Sasaran.

Berlaku di semua level (program, kegiatan, sub-kegiatan). Regresi: A48–A54 di
`scripts/test-pk-buat-otomatis.mts`.

### 8.4 Buat otomatis beberapa Pihak Pertama sekaligus (2 Jan 2027)

1. Modal punya dua mode: **Banyak unit (buat langsung)** dan **Satu unit (pratinjau ke form)**.
   Mode banyak unit menampilkan checklist unit aktif yang bisa menjadi Pihak Pertama dengan
   **Pilih semua**; pengguna memilih beberapa unit atau semuanya lalu menekan **Buat otomatis
   (N unit)**. Tanggal dokumen diambil dari form (ditampilkan di modal, bukan dipilih ulang), BLUD
   memakai versi DPA/Pergeseran yang berlaku, dan semua dokumen lahir sebagai **DRAFT** supaya bisa
   diperiksa di Riwayat. Selama proses berjalan modal terkunci (Esc, klik luar, tombol X, dan
   Batal/Tutup tidak menutup); setelah hasil muncul tombol buat, pilihan mode, dan checklist unit
   dinonaktifkan supaya tidak terklik dua kali.
2. Server `POST /api/perjanjian-kinerja/buat-otomatis` (`BuatOtomatisBatchBodySchema`, batas 100
   unit, unit tidak boleh ganda) memproses tiap unit lewat jalur yang **sama persis** dengan
   pratinjau satu unit: `muatPratinjauBuatOtomatis` lalu `susunDrafPk` dengan
   `entitas_dipilih: null`, `blud_otomatis: true`, dan `ikut_perlu_dicek` kosong. Karena tidak ada
   penyusunan ulang di layanan batch, aturan §8.3 (tiap outcome program entitas terpisah, BLUD
   hanya ke entitas bersumber BLUD, anggaran tetap satu baris per program) otomatis berlaku.
3. Hasil per unit dilaporkan tanpa menggagalkan unit lain: `dibuat` (dengan id dokumen), `sudah_ada`
   (dokumen unit itu sudah ada), `dilewati` (tidak ada entitas siap dibuat), atau `gagal` (mis.
   pejabat Pihak Pertama/Kedua belum lengkap atau validasi dokumen gagal). Unit yang gagal tidak
   menyisakan dokumen setengah jadi karena header + lampiran + anggaran ditulis dalam satu
   transaksi lewat `buatDokumenBaru` — jalur tulis yang sama dengan `POST /api/perjanjian-kinerja/dokumen`.
   `buatDokumenBaru` mengunci tahun (`acquireBludLock` `pk_dokumen`) dan jalur batch memeriksa ulang
   dokumen setahun/unit/jenis di dalam transaksi yang sama (`tolakGanda`), sehingga dua permintaan
   bersamaan tidak bisa melahirkan dua DRAFT untuk unit yang sama; yang kalah menerima `sudah_ada`.
4. Guard route mengikuti route PK lain (session → sakelar maintenance → izin ubah menu Form → rate
   limit `buat-otomatis-batch` 10/menit). Audit: `PK_DOKUMEN_CREATE` per dokumen yang dibuat dan
   `PK_BUAT_OTOMATIS_BATCH` untuk ringkasan batch (golongan PANJANG). Pesan galat server tak
   terduga tidak diteruskan mentah ke layar; detailnya dicatat lewat `console.error`.

> **Usulan lanjutan 1 Jan 2027:** konfirmasi Terapkan, panel kesiapan semua unit, percepatan
> batch, deteksi bentrok antar-PK, jejak audit, rincian nominal, data basi, kontrol entitas BLUD,
> dan butir lain ada di `docs/konsep/pk/CONCEPT-pk-buat-otomatis-lanjutan.md` (belum dikerjakan).
