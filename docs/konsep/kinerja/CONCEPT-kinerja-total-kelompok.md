# Konsep — Baris Judul Kelompok Rekening Berisi Angka (RKO & Realisasi)

Tanggal: 2026-12-27 · Nol migrasi · Nol endpoint baru

## Maksud

Baris judul kelompok rekening di tabel RKO dan Realisasi tidak lagi hanya menampilkan
ringkasan di kanan. Setiap kolom angka terisi total anggota kelompoknya, sejajar di bawah
judul kolom, baik saat kelompok dilipat maupun dibuka.

## Aturan

- Nominal dijumlah dari anggota. Persen dan deviasi dihitung ulang dari total
  (mis. `% real keu = Σ real keuangan ÷ Σ pagu`), bukan menjumlah persen anggota.
- RKO: Jumlah = Pagu, tiap bulan (Fisik Rp dan % otomatis), Total, Total %.
- Realisasi: Pagu, Target Fisik, Real Fisik, Real Keuangan, Akum Tgt Fisik, Akum Real Fisik,
  Akum Keu; % Fisik, Akum % Fisik, % Real Keu, Akum % Keu, Deviasi Fisik, Deviasi Keuangan.
- Judul kelompok menempati kolom teks kiri (No s/d Rekening Belanja di RKO; No & Keterangan di
  Realisasi). Keterangan ringkas "N rekening · Pagu …" di kanan dihapus.
- Kelompok "Tanpa kelompok" juga diberi angka total.
- Kolom yang disembunyikan lewat tombol Kolom tidak ikut dirender; angkanya tetap benar saat
  ditampilkan lagi.
- Unduhan Excel/PDF RKO dan Realisasi memuat baris `Subtotal kelompok: <nama>` (tebal) sebelum
  anggota kelompoknya; urutan mengikuti kelompok. Baris itu dikenali `jenisBarisHiasan`
  sehingga impor balik melewatinya.
- PDF RKO (36 kolom di A3) memakai `lebarPdfMuat` agar angka dan judul kolom tidak patah, dan
  label subtotal digabung sepanjang kolom teks kiri (`gabungKiri`) supaya tercetak satu baris.
- PDF Realisasi (15–16 kolom) memakai opsi yang sama lewat `opsiTabelPdfMuat` di
  `gambarDetailPdf`, supaya angka ratusan miliar tetap utuh saat kolom Kelompok Rekening ikut.

## Berkas

- `lib/kinerja/total-kelompok.ts` — `totalKelompokRko` dan label subtotal (murni); Realisasi memakai
  `hitungJumlahBulan` yang sama dengan cetak.
- `app/(dashboard)/kinerja/_tabs/SskTab.tsx`, `RealisasiTab.tsx` — baris judul per kolom.
- `app/(dashboard)/kinerja/_exports.ts` — `dokSsk` dan `barisBulanDetail`/`dokDetailBulan`.
- `lib/shared/impor-tabel.ts` — jenis hiasan `kelompok`; `lib/data/kinerja-import-laporan.ts`
  melewati baris subtotal kelompok/JUMLAH walau barisnya juga memuat nama bulan.
- Regresi: `npx tsx scripts/test-kinerja-total-kelompok.mts`.
