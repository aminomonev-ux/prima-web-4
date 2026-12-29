# CONCEPT — Cetak RKO semua tab (E-Anggaran)

> Status: **SELESAI (29 Des 2026)**. Nol migrasi, nol endpoint, nol tabel.
> Regresi: `npx tsx scripts/test-kinerja-cetak-rko.mts`.

Diminta: di menu Cetak tambah menu cetak RKO yang mengunduh semua tab RKO
(termasuk tab sumber dinamis), bisa menampilkan preview seperti menu Cetak lain.
Excel: satu berkas, satu sheet per tab yang ada. PDF: satu berkas, tiap tab
mulai di halaman sendiri.

## Isi

- Tab `RKO` di grup tampilan Cetak (sebelah Rekap dan Per Indikator Renaksi).
- Data dimuat `lib/kinerja/muat-rko.ts` (`muatBahanRko`) untuk semua sumber
  **aktif** dari `/api/kinerja/sumber` yang sudah dipegang layar, urutan tab
  dipertahankan. Daftar sumber tidak ditulis tetap di mana pun.
- Pemilih versi di toolbar RKO: **Versi Berlaku** (bawaan) atau **Versi Murni**
  (bila sumber punya). Sumber tanpa versi Murni ditandai di pemilih tab dan
  kartunya menyebut tidak punya versi Murni.
- Pemilih "Tab" (popover centang, Semua/Kosongkan) membatasi tab yang ikut
  di preview, Print, Excel, dan PDF. Bawaan semua tab aktif dicentang. Tanpa
  tab terpilih, unduhan dimatikan.
- Preview: satu kartu per tab berisi kop, versi, tabel RKO lengkap
  (`dokSsk`: Kelompok Rekening, rincian, pagu, target & % tiap bulan, total,
  baris subtotal kelompok, baris JUMLAH). Tabel layar dan berkas berasal dari
  `dokSsk` yang sama.
- Excel (`buatWorkbookRkoSemua` / `exportRkoSemuaExcel`): satu workbook, satu
  sheet per tab. Nama sheet dari nama tab (`labelSumber`: `nama` sumber
  dinamis, jatuh ke kode) lewat `namaSheetRko`, karakter terlarang Excel
  dibuang, panjang maksimal 31 huruf, nama kembar diberi akhiran ` (2)`.
- PDF (`gambarRkoSemuaPdf` / `exportRkoSemuaPdf`): satu berkas A3 mendatar;
  tab pertama di halaman 1, tab berikutnya selalu `halamanBaru`, ukuran huruf
  dipilih `opsiTabelPdfMuat` supaya 36 kolom muat.
- Nama berkas: `RKO-SemuaSumber-<tahun>.xlsx` dan `.pdf`.
- Tab kosong atau belum punya versi tetap mendapat kartu di preview dan sheet
  sendiri di Excel/PDF, dengan keterangan belum ada RKO.
- Print memakai `window.print()` atas preview; tiap kartu berkelas `print-page`
  sehingga tercetak satu tab per halaman.

- Unduhan RKO satuan (tab RKO dan salinan Drive) memakai nama tab untuk kop
  dan nama sheet (`SSK <nama tab>`), sama dengan Cetak RKO. Nama berkas tetap
  memakai kode sumber. Pembaca impor RKO mengenali nama tab lewat daftar
  `{ kode, nama }` sumber terdaftar.

## Sengaja tidak dikerjakan

- Tanda tangan di RKO (unduhan RKO satuan juga belum memuatnya).
