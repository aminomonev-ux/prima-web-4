# Konsep — Tampil/Sembunyi Kolom Tabel Kinerja

Tanggal: 2026-12-26 · Nol migrasi · Nol endpoint baru

## Maksud

Tabel Rekening, RKO, Realisasi, Master Rekening, Pendapatan, dan CRR di E-Anggaran punya
banyak kolom (RKO ±37 kolom). Pengguna bisa menyembunyikan kolom yang tidak sedang
dibutuhkan lewat tombol **Kolom** di toolbar tabel, tanpa mengubah data atau unduhan.

## Perilaku

- Tombol **Kolom** (ikon kolom + lencana jumlah kolom tersembunyi) membuka popover berisi
  centang per kolom, dengan tombol **Semua** dan **Reset**.
- Nilai tiap tabel disimpan terpisah di `localStorage` per akun:
  `kinerja:kolom:<tabel>:<userId>` (`rekening`, `rko`, `realisasi`, `master`, `pendapatan`, `crr`).
- Kolom wajib terkunci (tidak bisa disembunyikan): `No`, uraian utama, dan `Aksi`.
  - Rekening: `No`, `Rekening Belanja`, `Aksi`.
  - RKO: `No`, `Rekening Belanja`, `Aksi`.
  - Realisasi: `No`, `Keterangan`, `Aksi`.
  - Master Rekening: `No`, kolom nama sesuai Tipe Master (Program/Kegiatan/Sub Kegiatan/Uraian SSK/Sumber Anggaran), `Aksi`.
  - Pendapatan: `No`, `Bulan`.
  - CRR: `No`, `Bulan`, dan `Aksi` (bila boleh edit). Tombol auto-isi Belanja BLUD & Daerah
    ada di kolom `Aksi`, jadi tetap bisa dipakai walau kolom Belanja Daerah/BLUD disembunyikan.
    Di ponsel tabel CRR bergulir horizontal di dalam kartu dengan kolom `Aksi` menempel
    di kanan; kolom tidak diperas sampai teksnya bertumpuk.
- Master Rekening berbagi satu setelan `master` lintas Tipe Master; id kolom yang tidak ada di tipe
  aktif diabaikan sampai tipe itu dibuka lagi.
- Pendapatan & CRR disimpan terpisah (`pendapatan` dan `crr`) walau berada di satu tab.
- RKO: satu centang bulan menyembunyikan pasangan kolom bulan itu (`Fisik (Rp)` dan `%`),
  ikut menyesuaikan `colSpan` baris judul kelompok, baris kosong, dan baris Grand Total.
- Realisasi: baris judul kelompok dan baris kosong ikut menyesuaikan jumlah kolom tampil.
- Unduhan Excel/PDF tetap lengkap (semua kolom) — yang disembunyikan hanya di layar.
  Cetak/LKJIP juga tidak terpengaruh.

## Berkas

- `lib/kinerja/kolom-tabel.ts` — kunci & pembacaan preferensi (murni, diuji).
- `lib/shared/angka-tempel.ts` — parser tempelan angka Excel/id-ID untuk input nominal & volume.
- `components/kinerja/KolomTabel.tsx` — hook `useKolomTabel` + popover `TombolKolom`.
- `app/(dashboard)/kinerja/_tabs/{RekeningTab,SskTab,RealisasiTab,MasterTab,PendapatanCrrTab}.tsx` — pemasangan.
- `app/(dashboard)/kinerja/kinerja-client.tsx` — mengoper `userId` ke tab.
- Regresi: `npx tsx scripts/test-kinerja-kolom-tabel.mts`.
