# Konsep — Kelompok Belanja & LKJIP Tabel 25–28

Status: disetujui 2026-12-17. Migrasi: `docs/migrations/migration-kinerja-kelompok-belanja.sql`.

## Tujuan

Tabel 25–28 LKJIP merangkum realisasi anggaran menurut kelompok belanja. Data kelompok disimpan
sekali di master global, ditandai per baris SSK, lalu diturunkan ke Rekening dan LKJIP.

## Model data

- `kinerja_kelompok_belanja`: master global semua tahun. Kolom `jenis` (`PEGAWAI`, `BARANG_JASA`,
  `MODAL`), `nama`, `urut`. Unik `(jenis, nama)`.
- `kinerja_ssk.kelompok_belanja_id`: soft-FK ke master sub-jenis. Hanya kolom ini yang disimpan di
  SSK; tingkat 1 (jenis) selalu diturunkan dari master, jadi ganti nama/jenis di master langsung
  ikut tanpa menulis ulang SSK.
- Satu baris SSK punya satu penanda sub-jenis. Kosong = **Belum dikelompokkan**.
- Hapus master ditolak (400) bila masih dipakai baris SSK mana pun (FK `ON DELETE RESTRICT`).

## Layar

- **Master → Kelompok Belanja**: CRUD sub-jenis per jenis (global semua tahun). Hanya
  `SUPER_ADMIN`/`ADMIN` yang boleh hapus, mengikuti `bolehHapusMaster`. Master kosong setelah
  migrasi; daftar resmi sub-jenis Tabel 26–28 dari LKJIP diisi lewat formulir di panel ini atau
  isi awal idempoten `docs/migrations/data-kinerja-kelompok-belanja-20261218.sql`.
- **SSK**: dua pemilih per baris — Jenis Belanja lalu Sub-jenis yang tersaring. Ringkasan toolbar
  menampilkan `N baris belum dikelompokkan (Rp …)` dan tombol saring "Hanya belum dikelompokkan".
  Semua jalur versi (Simpan, Buat Perubahan, Reset, Gabung RKO, Impor RKO, Inject Rekening) membawa
  penanda; baris baru dari Impor RKO/Inject mulai `null`.
- **Rekening**: kolom read-only **Jenis Belanja** dan **Sub-jenis Belanja**, dicocokkan lewat kunci
  `uraian_ssk || uraian` dalam tahun/sumber/versi SSK aktif. Status: cocok, `Belum dikelompokkan`,
  `—` (tidak ada pasangan SSK), `Campur` (duplikat dengan penanda berbeda).
- **Excel Rekening**: `dokRekening`/`exportRekeningExcel` menerima `sskRows` + `kelompokBelanja`
  opsional dan menambahkan dua kolom turunan. Tanpa opsi, bentuk lama tidak berubah.
- **Excel/PDF SSK & salinan Drive RKO**: `dokSsk`/`buatWorkbookSsk`/`exportSskExcel`/`exportSskPdf`
  dan `barisSskPdf` menerima `kelompokBelanja` opsional dan menambahkan kolom **Jenis Belanja** dan
  **Sub-jenis Belanja** setelah Uraian. Tombol unduh SSK dan salinan Drive RKO (versi berlaku & Murni)
  selalu mengirim master kelompok. Judul kolom lain tidak berubah, jadi Impor RKO tetap membaca
  berkas SSK berkelompok.
- **Filter kelompok di Cetak (Rekap & Detail)**: toolbar Rekap dan Detail punya pilihan
  `Semua Kelompok Belanja`, tiap sub-jenis master (urut jenis lalu `urut`), dan `Belum dikelompokkan`.
  Rekap menyaring item SSK + baris realisasi; Detail menyaring baris sumber yang tampil; Excel, PDF,
  bundel, dan salinan LKJIP ikut tersaring. Nama kelompok yang dipilih tercetak di kop dokumen dan
  layar supaya angka yang lebih sempit tidak terbaca sebagai total. Aturan murninya
  `opsiKelompokBelanja` / `saringItemKelompok` / `namaKelompokPilih` di `lib/kinerja/kelompok-belanja.ts`.

## Sumber LKJIP `kinerja-kelompok`

Memakai bahan yang sama dengan Cetak → Rekap: `muatBahanRekap`, `kumpulkanItem`, `jumlahkan`.

- `tampilan: 'ringkas'` (Tabel 25): baris Pegawai, Barang dan Jasa, Modal, **Belum dikelompokkan**,
  **Jumlah**. Jumlah = total Rekap.
- `tampilan: 'per-jenis'` + `jenis` (Tabel 26–28): semua sub-jenis master jenis itu sesuai `urut`,
  lalu **Belum dikelompokkan**, lalu **Jumlah**. Sub-jenis tanpa pagu tetap tampil 0. Jumlah hanya
  menjumlahkan jenis terpilih + belum; jenis lain dikecualikan dan disebut di catatan.
- Kolom: `label`, `pagu`, `realKeu`, `pctKeu`. Baris Belum selalu tampil walau 0.
- Empat templat: `tabel-25-kelompok-belanja`, `tabel-26-belanja-pegawai`,
  `tabel-27-belanja-barang-jasa`, `tabel-28-belanja-modal`.

## Catatan implementasi

Migrasi skema hanya membuat tabel dan kolom; nama sub-jenis diisi berkas data
`docs/migrations/data-kinerja-kelompok-belanja-20261218.sql`. Selama master kosong, semua baris
SSK masih **Belum dikelompokkan** dan baris tersebut tetap tampil di tabel LKJIP.

Pengelompokan massal di tab SSK (RKO) memasang satu sub-jenis ke semua baris yang cocok dengan kata
kunci Rekening Belanja atau Uraian SSK; penanda baru tersimpan lewat tombol Simpan Semua.
Pencocokannya (`cocokCariKelompok`, `pecahKataKunci`) per kata di **awal kata** — `honor` cocok
`Honorarium`, tetapi `gaji` tidak menyasar `Penggajian`; urutan kata bebas (`dinas perjalanan`),
tanda baca dan aksen diabaikan (`obat obatan` = `Obat-obatan`), beberapa kata kunci dipisah koma
(salah satu cocok sudah masuk), dan kata di bawah 2 huruf dibuang. Id kelompok yang sudah tidak ada
di master dihitung belum dikelompokkan. Sebelum menerapkan, `rinciKecocokanKelompok` memisahkan
baris belum dikelompokkan, baris yang akan **diganti** (sudah berkelompok lain), dan baris kembar
berekening sama yang **tertinggal** karena "Hanya belum" (bisa membuat Rekening/LKJIP menandai
"Campur"); tombolnya berbunyi "Kelompokkan N Baris (Ganti)" bila ada yang ditimpa.
`saranSubJenisKelompok` menampilkan usulan sub-jenis dari kata kunci (hanya tombol saran, pilihan
tidak berubah otomatis).

Regresi: `npx tsx scripts/test-kinerja-kelompok.mts`.
