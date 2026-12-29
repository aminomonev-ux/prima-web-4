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
- Versi yang dipakai tiap sumber = versi paling belakang (`versiUntukPilihan`
  dengan pilihan `berlaku`), sama dengan tampilan awal tab RKO.
- Preview: satu kartu per tab berisi kop, versi, tabel RKO lengkap
  (`dokSsk`: Kelompok Rekening, rincian, pagu, target & % tiap bulan, total,
  baris subtotal kelompok, baris JUMLAH). Tabel layar dan berkas berasal dari
  `dokSsk` yang sama.
- Excel (`buatWorkbookRkoSemua` / `exportRkoSemuaExcel`): satu workbook, satu
  sheet per tab. Nama sheet dari nama tab (`namaSumber`: `nama` sumber
  dinamis, jatuh ke kode), karakter terlarang Excel dibuang, panjang maksimal
  31 huruf, nama kembar diberi akhiran ` (2)`.
- PDF (`gambarRkoSemuaPdf` / `exportRkoSemuaPdf`): satu berkas A3 mendatar;
  tab pertama di halaman 1, tab berikutnya selalu `halamanBaru`, ukuran huruf
  dipilih `opsiTabelPdfMuat` supaya 36 kolom muat.
- Nama berkas: `RKO-SemuaSumber-<tahun>.xlsx` dan `.pdf`.
- Tab kosong atau belum punya versi tetap mendapat kartu di preview dan sheet
  sendiri di Excel/PDF, dengan keterangan belum ada RKO.
- Print memakai `window.print()` atas preview; tiap kartu berkelas `print-page`
  sehingga tercetak satu tab per halaman.

## Sengaja tidak dikerjakan

- Pemilih Versi Murni untuk Cetak RKO (tab RKO memang membuka versi berlaku).
- Tanda tangan di RKO (unduhan RKO satuan juga belum memuatnya).
