# Konsep — Filter Cetak Renaksi: kolom ikut level, fokus multi-pilih, sakelar RPJMD

Status: **DIKERJAKAN** (2026-12-11). Nol tabel, nol kolom, nol migrasi, nol endpoint — hanya bentuk
`CetakFilter` dan layar/menu Cetak yang berubah. Hasil kerja & jawaban pertanyaan: §7.

## 1. Masalah

Dilaporkan pemilik aplikasi dengan tangkapan layar menu **Cetak Renaksi & Kinerja Gabungan**.

| Hal | Sekarang | Akibat |
|---|---|---|
| Chip LEVEL hanya menyaring **baris** | Matikan Tujuan & Sasaran, centang Program + Kegiatan → kolom Tujuan, Sasaran, Sub Kegiatan tetap ada dan terisi kosong | Tabel cetak memakan kertas untuk kolom yang isinya memang kosong. Yang diminta: kolom tingkat yang dimatikan **tidak ditampilkan** di web, PDF, Excel. |
| FOKUS satu pilihan per daftar (`fTujuan: string`) | Hanya bisa drill ke satu Tujuan / satu Sasaran / satu Program | Cetak satu berkas untuk beberapa Program sekaligus harus diulang. Yang diminta: tiap daftar bisa memilih beberapa. |
| Kolom RPJMD selalu tampil | Tidak ada sakelar | Yang memakai Target Tahunan saja tidak bisa membuangnya. Yang diminta: chip RPJMD di baris TAMPIL. |

## 2. Fakta kode yang membuat ini murah

- `app/(dashboard)/rencana-aksi/_lib/cetak-filter.ts` sudah jadi **satu sumber** untuk layar, PDF, Excel,
  dan salinan LKJIP: `buildCetakRows`, `cetakRollupBase`, `cetakHeader(f).flat`, `catatanPaguCetak`.
  `lib/renaksi/ekspor.ts` (`dokGabungan`) dan `lib/lkjip/sumber/renaksi-cetak.ts` memakai fungsi yang sama.
  Jadi aturan kolom cukup ditulis **sekali** di `cetakHeader`.
- Di mode hirarki maupun flat, **satu baris hanya mengisi kolom tingkatnya sendiri**
  (`flatRow`, `buildHierarchyRows` → `tujuan: ''` untuk baris Program, dst.). Artinya kolom Tujuan/Sasaran
  yang sekarang tampil pada baris Program/Kegiatan **memang selalu kosong**. Menyembunyikannya tidak
  menghilangkan satu angka pun — ini alasan utama perubahan ini aman.
- Layar `HierarchyTable` di `CetakPanel.tsx` merender `<th>`/`<td>` sendiri (perlu warna, indentasi,
  bilah capaian), jadi aturan "tingkat mana yang tampil" harus satu penolong yang dipakai JSX **dan**
  `cetakHeader`, bukan dua daftar yang ditulis terpisah.

## 3. Keputusan yang diusulkan

### 3.1 Kolom identitas mengikuti LEVEL

Peta tingkat → kolom:

| Tingkat | Kunci kolom (`CetakColumn.key`) |
|---|---|
| Tujuan | `tujuan` |
| Sasaran | `sasaran` |
| Program | `program` |
| Kegiatan | `kegiatan` |
| Sub Kegiatan | `sub_kegiatan` |

- Penolong baru di `cetak-filter.ts`, dipakai `cetakHeader` **dan** `CetakPanel.tsx`:
  `kolomIdentitas(f): CetakColumn[]` — menyusun `no` + kolom identitas yang `f.levels[tingkat]`-nya menyala.
- `cetakHeader(f).lead` dibangun dari penolong itu, jadi PDF & Excel ikut otomatis (`dokGabungan`
  memakai `hdr.lead`/`hdr.flat`; tidak ada daftar kolom kedua).
- Kolom lain (`Indikator`, `Jenis`, `Satuan`, `Tahunan`, TW, Real Akhir, Capaian, Anggaran, Sumber Dana,
  Outcome) **tidak** ikut LEVEL — ia milik indikator, bukan milik tingkat.
- Sub-judul kop PDF sekarang tetap `Tujuan » Sasaran » Program » Kegiatan » Sub Kegiatan`. Wajib ikut
  tingkat yang menyala, kalau tidak kop menjanjikan kolom yang tidak ada.
- Mode `flat` memakai aturan yang sama (kolom identitas memang sama); tidak ada pengecualian per mode.

Perilaku yang **tetap**: penyusunan pohon tidak berubah. Baris anak dari induk yang tingkatnya dimatikan
tetap muncul (dengan indentasi) seperti sekarang — menyembunyikan kolom bukan menyusun ulang pohon.

### 3.2 FOKUS bisa memilih beberapa

- Bentuk data: `fTujuan`, `fSasaran`, `fProgram` menjadi `string[]`. Kosong = "— Semua —"
- **Sejak 2026-12-15**: `fKegiatan` dan `fSubKegiatan` ikut, jadi fokus bisa sedalam sub kegiatan. Nama kegiatan
  bisa kembar di dua program, jadi cabangnya dicocokkan **pasangan** (program, kegiatan) — menyaring dengan
  nama saja akan ikut menarik kegiatan bernama sama dari program lain.
  (perilaku lama). `DEFAULT_CETAK_FILTER` memakai `[]`.
- `applyFocus`: satu lintasan `some(...)` per daftar. Memilih 2 Program = gabungan kedua subtree;
  Tujuan & Sasaran induknya tetap ikut sebagai konteks (aturan lama, diulang per pilihan).
  Baris tidak pernah dobel karena filter tetap satu `filter()`.
- **Bertingkat tetap menyempit**: mengubah Fokus Tujuan mengosongkan Fokus Sasaran & Program, karena
  pilihan lama bisa tidak lagi berada di bawah Tujuan yang baru. Pilihannya seluruh daftar, bukan satu
  nilai — jadi mengosongkan semuanya adalah aturan yang paling mudah ditebak.
- Opsi tiap daftar: Sasaran dibatasi ke Tujuan yang dipilih, Program ke Sasaran yang dipilih
  (`useMemo` yang sudah ada, kini memakai `includes`).
- Wadah pilihan: `components/ui/SoftSelect.tsx` diberi prop opsional `multiple` + `values/onChangeValues`
  (daftar centang, trigger berbunyi `2 dipilih`, ada "Pilih semua" / "Kosongkan"). Satu komponen, token
  DESIGN-SYSTEM yang sama — tidak membuat dropdown kedua. Pemakai lama tidak tersentuh karena prop-nya
  opsional.
- Kalimat bantuan berubah: "pilih 1" → "boleh pilih lebih dari satu".
- `isDefault` (penentu tombol Reset) membaca `!fTujuan.length && !fSasaran.length && !fProgram.length`
  dan `showRpjmd`.

### 3.3 Chip RPJMD

- `showRpjmd: boolean`, bawaan `true` (bentuk unduhan hari ini tidak berubah).
- Chip di baris TAMPIL: `RPJMD`. `cetakHeader` hanya menaruh kolom `rpjmd` bila menyala.
  Kolom `Tahunan` tetap selalu ada.
- Berlaku sama di web, PDF, Excel, dan salinan LKJIP.

### 3.4 Kolom Penanggung Jawab (2026-12-31)

- Kolom `pj` ("Penanggung Jawab") ada di ujung `tail` — tampil di layar Cetak, PDF, Excel,
  dan katalog kolom LKJIP. Isinya `source.pj_nama`, yaitu nama **PJ efektif** baris itu: tag sendiri,
  atau warisan leluhur terdekat (aturan sama dengan dropdown Data Entry, `pjEfektifBaris`).
- `pj_nama` diisi server oleh `lengkapiPjEfektif` (`lib/data/renaksi-pj.ts`) di GET `/api/rencana-aksi`,
  halaman awal Renaksi, dan `bacaSemuaRenaksi` (salinan Drive). Nama diambil dari Master PJ termasuk
  yang nonaktif; PJ tanpa nama/tanpa tag = sel kosong.
- Tabel Data Entry (Lengkap, Ringkas, kartu ponsel) dan unduhan Data Entry PDF/Excel memakai
  `pj_nama` yang sama, jadi layar, cetak, LKJIP, dan Drive tidak bisa berbeda pendapat.
- Impor Renaksi belum membaca kolom ini (kolom tambahan diabaikan pembaca berkas).

## 4. Jalur yang ikut (L69)

| Berkas | Yang berubah |
|---|---|
| `app/(dashboard)/rencana-aksi/_lib/cetak-filter.ts` | tipe `CetakFilter` (3 array + `showRpjmd`), `DEFAULT`, `applyFocus`, `kolomIdentitas`, `cetakHeader` |
| `app/(dashboard)/rencana-aksi/_components/CetakPanel.tsx` | `FilterBar` (3 dropdown multi + chip RPJMD + kalimat bantuan), `HierarchyTable` (`<th>`/`<td>` identitas & RPJMD ikut penolong), opsi cascade, `isDefault` |
| `lib/renaksi/ekspor.ts` | kop PDF: sub-judul tingkat mengikuti LEVEL (dokumen & lebar kolom ikut sendiri lewat `cetakHeader`) |
| `lib/lkjip/sumber/renaksi-cetak.ts` | `SetelanRenaksiCetak` menerima `string[]` + `showRpjmd`; `setelanRenaksiCetak` **menerima bentuk lama** (`fTujuan: 'X'` → `['X']`) supaya blok LKJIP yang sudah tersimpan tetap sama; `ringkas` menyebut fokus digabung koma; `salinanRenaksiCetak` membawa array |
| `app/(dashboard)/lkjip/[id]/SetelanSumber.tsx` | tiga pemilih fokus jadi multi; chip/bagian baru `showRpjmd` bila sakelar kolom LKJIP menampilkannya |
| `docs/konsep/renaksi/CONCEPT-renaksi-cetak-filter.md` (berkas ini), `CLAUDE.md` | catatan perubahan |

Sengaja **tidak** diubah: `dokGabungan` tidak menulis daftar kolom sendiri; `kolomRenaksi()` (katalog
kolom LKJIP) tetap menyebut semua tingkat walau LEVEL dimatikan — kunci kolom yang pernah dipilih orang
di blok LKJIP tidak boleh lenyap, dan sel tingkat tersembunyi memang sudah bernilai kosong. `applyFocus`
tidak menyentuh penyusunan pohon (`buildHierarchyRows`), pagu/rollup, penomoran matriks, atau Kunci Periode.

## 5. Uji regresi yang wajib menyertai

- `scripts/test-renaksi-cetak-kolom.mts` — tambahan: LEVEL tanpa Tujuan/Sasaran/Sub Kegiatan → `flat`
  tidak memuat kunci itu; RPJMD mati → kunci hilang di layar/PDF/Excel; FOKUS 2 Program = gabungan
  subtree tanpa dobel; setelan LKJIP bentuk lama (`fTujuan` string) tetap terbaca.
- `scripts/test-renaksi-penanda.mts` — pemanggil `fProgram` ganti ke `['…']`.
- `scripts/test-lkjip-tabel-tertaut.mts` — kalimat `fProgram` & bentuk setelan ikut array (ia membaca
  teks sumber `cetak-filter.ts`/`renaksi-cetak.ts`).
- Cek kecil: `npm run build` (atau `tsc`) + `npx tsx scripts/test-renaksi-cetak-kolom.mts`.
- Di layar (bukan hanya uji): pilih Program + Kegiatan → kolom Tujuan/Sasaran/Sub Kegiatan hilang di web,
  PDF, dan Excel; fokus 2 Program → 2 cabang; RPJMD mati di ketiga tempat. Tema terang & gelap, 375 px.

## 6. Pertanyaan terbuka untuk pemilik

1. **Kartu ringkasan per tingkat** (lima kartu "N indikator" di atas tabel) — ikut disembunyikan saat
   tingkatnya dimatikan, atau tetap? Usulan: tetap, karena ia melaporkan isi data, bukan bentuk tabel.
2. Kalau **semua** tingkat dimatikan, tabel kosong dan tombol PDF/Excel mati (perilaku sekarang).
   Pertahankan, atau izinkan minimal satu tingkat wajib menyala? Usulan: pertahankan — kosong itu jawaban
   yang jujur.
3. Apakah FOKUS juga perlu dipakai untuk membatasi **pilihan LEVEL** (mis. program terpilih saja)?
   Usulan: tidak, dua hal itu sudah saling melengkapi.

## 7. Hasil kerja

Diputuskan seperti usulan: (1) kartu ringkasan tetap — ia melaporkan isi data, bukan bentuk tabel;
(2) semua LEVEL dimatikan → tabel kosong & tombol unduh mati (perilaku lama); (3) FOKUS tidak
membatasi pilihan LEVEL.

Yang berubah:

- `_lib/cetak-filter.ts` — `fTujuan/fSasaran/fProgram: string[]`, `showRpjmd` (bawaan nyala),
  penolong `identitasTampil` + `kolomIdentitas` (satu daftar untuk layar dan `cetakHeader`).
- `_components/CetakPanel.tsx` — `<th>`/`<td>` identitas & RPJMD bersyarat lewat `identitasTampil`,
  tiga FOKUS jadi `SoftSelect multiple`, chip RPJMD, `isDefault` ikut.
- `components/ui/SoftSelect.tsx` — prop opsional `multiple` + `values/onChangeValues`
  (daftar centang, tetap terbuka, "Pilih semua"/"Kosongkan"); gaya `.soft-select-aksi` di `globals.css`.
- `lib/renaksi/ekspor.ts` — keterangan kop PDF menyebut tingkat yang tampil saja.
- `lib/lkjip/sumber/renaksi-cetak.ts` — setelan menerima daftar **dan** bentuk lama (satu teks),
  `showRpjmd` disimpan di resep & salinan; katalog kolom tetap semua tingkat.
- `app/(dashboard)/lkjip/[id]/SetelanSumber.tsx` — FOKUS jadi daftar centang, tambah centang RPJMD.

Uji: `test-renaksi-cetak-kolom.mts` 111 lulus (bagian L: 22 pemeriksaan baru), `test-renaksi-penanda`
72 lulus, `test-lkjip-tabel-tertaut` 162 lulus, `test-renaksi-desimal` 112 lulus, `test-lkjip-tabel-dari-modul`
66 lulus; `npx tsc --noEmit` dan ESLint `--max-warnings 0` bersih untuk berkas yang berubah.
`test-drive-laporan` & `test-renaksi-pagu-sumber` tidak bisa diperiksa: MySQL lokal tidak menyala.
Tampilan di peramban **belum** dibuka — yang diperiksa baru tipe, lint, dan uji perilaku.
