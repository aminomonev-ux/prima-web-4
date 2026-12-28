# CONCEPT — Sumber E-Anggaran Dinamis (kelola dari layar)

> Status: **DIEKSEKUSI (28 Des 2026)** — mengacu rencana
> `docs/superpowers/plans/2026-12-27-kinerja-sumber-dinamis.md` (Tahap 1–9 selesai):
> tabel `kinerja_sumber` (migrasi 044), daftar sumber dinamis di layar E-Anggaran,
> kartu Sumber E-Anggaran di Pengaturan, dan LKJIP/Drive/Dashboard membaca daftar sumber dari server.
>
> Peta di §2 diperdalam (27 Des 2026): tombol unduh/impor/cetak per tab (§2H) dan
> modul lain + pagar/uji yang ikut (§2I).
>
> **Tinjauan ulang 27 Des 2026:** keputusan final sumber nonaktif, urutan pagar
> route baru, uji statis L82c, dan dampak LKJIP/Drive ada di
> `docs/superpowers/plans/2026-12-27-kinerja-sumber-dinamis.md` bagian
> "Keputusan final — sumber nonaktif" dan "Temuan tinjauan ulang". Ringkasnya:
> default dan total (Dashboard/Laporan/Rekap/Cetak/LKJIP/Drive Rekap) = sumber
> **aktif**; baca eksplisit = sumber **terdaftar** (termasuk nonaktif).
>
> **Penyesuaian 28 Des 2026** (sesudah commit kelompok rekening, pita Pagu Renaksi,
> dan perbaikan PDF RKO/Realisasi): `muatBahanRekap` kini juga membawa
> `kelompokRekeningNama` dari `/api/kinerja/kelompok-rekening` per sumber dan
> Drive `ringkasTahun` sudah membaca `kinerja_kelompok_rekening` — keduanya ikut
> daftar sumber aktif (rincian di rencana, bagian "Penyesuaian 28 Des 2026").
> `kelompok-rekening/[id]` (PUT/DELETE) ikut wajib `pastikanSumberAktif`, dan
> `HARAP` uji pusat kendali kini berisi **28** handler tulis (bukan 30).
>
> Diminta: *"Buat rencana teknis untuk membuat daftar sumber E-Anggaran (GAJI,
> BLUD, HARLEP, dst) bisa dikelola dari layar: tabel daftar sumber, migrasi kolom
> `sumber` dari ENUM ke VARCHAR, dan semua bacaan `SUMBER_LIST`/`SumberSSK`
> diambil dari server."* Plus: *"Cari dan daftar semua berkas yang memakai
> `SUMBER_LIST`, `SumberSSK`, dan kolom `sumber`, lalu kelompokkan mana yang harus
> ikut berubah kalau sumber dibuat dinamis."*
>
> **Arti permintaan.** "Kegiatan X" di layar sama dengan satu **sumber** baru.
> Sumber baru otomatis punya Rekening, RKO, Realisasi, Cetak, dan Laporan sendiri
> dengan form dan fungsi yang sama, karena semua tab sudah memilih data
> berdasarkan `(tahun, sumber)`. Konsep ini menambah sumber dari layar, bukan
> menambah jenis tab baru.

---

## 1. Keadaan sekarang

Daftar sumber ditulis tetap di **tiga tempat** di kode dan **satu tempat** di
basis data:

| Tempat | Isi | Bentuk |
|---|---|---|
| `app/(dashboard)/kinerja/_types.ts:11` | `SumberSSK` (union 8 nilai) | tipe |
| `app/(dashboard)/kinerja/_utils.ts:14` | `SUMBER_LIST` + `SSK_THEME` (warna, grad, label) | konstanta klien |
| `lib/data/kinerja.ts:38,41` | `SumberSSK` + `SUMBER_LIST` (salinan) | konstanta server |
| `components/kinerja/BerandaCharts.tsx:25-26` | `Sumber` + `SUMBER_LIST` (salinan ketiga) | konstanta klien |
| `lib/data/kinerja-schemas.ts:95` | `SumberSchema = z.enum([...8 nilai])` | validasi API |
| `lib/data/kinerja-import-rekening.ts:48`, `kinerja-import-rko.ts:51` | `SUMBER_VALID` (salinan keempat) | validasi impor |
| `docs/schema-mysql.sql` | kolom `sumber ENUM('GAJI',…,'PEMBANGUNAN')` di **11 tabel** | basis data |

**11 tabel dengan `sumber` ENUM:** `kinerja_master`, `kinerja_kelompok_rekening`,
`kinerja_rekening`, `kinerja_ssk`, `kinerja_realisasi_nomen`,
`kinerja_realisasi`, `kinerja_realisasi_map`, `kinerja_riwayat_simpan`,
`kinerja_bulan_tutup`, `kinerja_realisasi_foto`,
`kinerja_realisasi_foto_baris`.

Tabel lain yang memakai kata `sumber` **tidak** termasuk: `sumber_anggaran`
(kolom teks bebas di Rekening), `sumber` di `rencana_aksi_pagu` (VARCHAR, modul
Renaksi), `sumber ENUM('BLUD','APBD','DAK','LAINNYA')` di `buku_besar_aset`, dan
`sumber ENUM('OTOMATIS','MANUAL')` di tabel lain — semuanya bukan daftar sumber
E-Anggaran. `DAFTAR_SUMBER`/`URUTAN_SUMBER`/`IdSumber` di `lib/lkjip/sumber.ts`
juga **bukan** daftar ini: itu id modul LKJIP (blud-realisasi, kinerja-rekap, …);
tetap dan tidak diubah. `JENIS_KELOMPOK_BELANJA` di `lib/kinerja/kelompok-belanja.ts`
sama — daftar tetap jenis kelompok belanja, bukan sumber.

Contoh beda yang harus dijaga: kunci `GAJI`/`BLUD`/… dipakai di URL, kolom DB,
`realisasiLockKey(tahun, sumber)`, nama versi, dan nama sheet Excel. Karena itu
**kode sumber tidak boleh berubah setelah dibuat**; yang bisa diubah adalah nama
tampilan, warna, urutan, dan status aktif.

## 2. Peta berkas terdampak

Dikelompokkan menurut alasan berubah. Semua jalur dari akar repo.

### A. Definisi daftar sumber — wajib berubah
| Berkas | Perubahan |
|---|---|
| `app/(dashboard)/kinerja/_types.ts` | `SumberSSK` menjadi `string` (alias `KodeSumber = string`); `KpiData.pagu_per_sumber`, `LaporanSumber.sumber`, `MasterRow.sumber` ikut longgar |
| `app/(dashboard)/kinerja/_utils.ts` | `SUMBER_LIST` dan `SSK_THEME` **dihapus** dari sini; diganti tipe `TemaSumber` + fungsi murni `temaSumber(sumber, daftar)` (warna, grad, gradActive, label) dan `gelapkanHex` |
| `components/kinerja/BerandaCharts.tsx` | buang `Sumber`/`SUMBER_LIST` lokal; terima `daftarSumber` dan tema dari props |
| `lib/data/kinerja.ts` | buang `SumberSSK`/`SUMBER_LIST` salinan; impor dari modul baru `lib/data/kinerja-sumber.ts`; `getLaporanSemua` (baris ~1891–2014) membaca daftar aktif dari DB |
| `lib/data/kinerja-schemas.ts` | `SumberSchema` jadi `z.string().regex(/^[A-Z0-9_]{2,30}$/)`; pemeriksaan "kode ada di `kinerja_sumber`" lewat helper di route (Zod tidak bisa baca DB) |
| `lib/data/kinerja-import-rekening.ts`, `lib/data/kinerja-import-rko.ts` | `SUMBER_VALID` → `await sumberAktif()` |

### B. Basis data — wajib berubah
| Berkas | Perubahan |
|---|---|
| `docs/schema-mysql.sql` | tabel baru `kinerja_sumber`; 11 kolom `sumber` `ENUM(...)` → `VARCHAR(30)` (NULL/NOT NULL tetap) |
| `docs/migrations/migration-044-kinerja-sumber-dinamis.sql` (baru) | CREATE TABLE + seed 8 sumber + ALTER 11 tabel; idempoten |
| `docs/migrations/migration-030-*.sql`, migrasi lama | **tidak diubah** (arsip) |
| `scripts/check-schema.mjs`, `scripts/test-check-schema.mts` | cek apakah ada asumsi ENUM; sesuaikan bila perlu |

### C. Layar E-Anggaran — wajib berubah
| Berkas | Bagian yang berubah |
|---|---|
| `app/(dashboard)/kinerja/kinerja-client.tsx` | muat `daftarSumber` sekali dari `/api/kinerja/sumber`; state awal `activeSumber`/`realisasiSumber` = sumber aktif pertama (bukan `'GAJI'`); sediakan konteks/props `daftarSumber` + `temaSumber`; bila sumber aktif dinonaktifkan, pindah ke sumber aktif pertama |
| `app/(dashboard)/kinerja/_components/Sidebar.tsx` | dropdown "RKO — Sumber" dan "Realisasi — Sumber" dari `daftarSumber` (hanya aktif); label `SSK_THEME` → `temaSumber` |
| `app/(dashboard)/kinerja/_components/Topbar.tsx` | `SSK_THEME[activeSumber]?.label` → `temaSumber(...)` |
| `_tabs/RekeningTab.tsx`, `SskTab.tsx`, `RealisasiTab.tsx`, `CetakTab.tsx`, `LaporanTab.tsx` | pemilih sumber (`PillTabGroup`) dari `daftarSumber`; `SSK_THEME[s]` → tema dari daftar; `CetakTab` yang memuat kelompok semua sumber (`SUMBER_LIST.map`) ikut daftar aktif |
| `_tabs/DashboardTab.tsx` | pie/bar "Pagu per Sumber" dari `daftarSumber` |
| `_tabs/PengaturanTab.tsx` | pilihan sumber untuk reset dari `daftarSumber` aktif; tambah kartu **"Sumber E-Anggaran"** (lihat §4) |
| `_exports.ts` | label/nama sheet dari tema sumber; contoh `dokSsk(rows,'GAJI',…)` hanya nama fungsi uji — tidak butuh sumber tetap |

### D. API & validasi — wajib berubah
Semua route yang memakai `SumberSchema` atau default `?? 'GAJI'`:
`app/api/kinerja/rekening/route.ts`, `ssk/route.ts`, `ssk/perubahan/route.ts`,
`realisasi/route.ts`, `realisasi/nomen/route.ts`,
`realisasi/tutup-bulan/route.ts`, `kelompok-rekening/route.ts`,
`kelompok-rekening/[id]/route.ts`, `riwayat-simpan/route.ts`, `reset/route.ts`,
`laporan/route.ts`, `ssk/versi-list/route.ts`, `master/route.ts`,
`master/[id]/route.ts`, `master/init-renaksi/route.ts`,
`realisasi/import/route.ts`, `pendapatan/belanja-auto/route.ts`.
`SumberSchema` juga dipakai `KinerjaQuerySchema`, `SaveMapPairSchema`, dan
`KelompokRekeningCreateBodySchema` — semuanya ikut longgar otomatis sesudah enum
diganti aturan pola kode.
- Default `?? 'GAJI'` di GET tanpa `sumber` (`rekening`, `ssk`, `realisasi`,
  `realisasi/nomen`, `kelompok-rekening`, `riwayat-simpan`) diganti
  `sumberUtama()` (sumber aktif pertama). `reset` dan `ssk/versi-list` tetap wajib
  `sumber` eksplisit; `laporan` tanpa `sumber` memulangkan semua sumber aktif.
- Baca eksplisit (`GET ...?sumber=X`) dan Reset memakai `sumberAda(kode)` — sumber
  nonaktif tetap boleh dibaca/di-reset; tulis data memakai `pastikanSumberAktif(kode)`
  (400 `SUMBER_NONAKTIF`). Galat dipetakan `jawabGalatSumber` di `_guard.ts`.
  `kelompok-rekening/[id]` (PUT/DELETE) tidak menerima `sumber` di body, jadi
  `pastikanSumberAktif` diperiksa dari `sumber` baris yang dibaca di dalam transaksi
  (`updateKelompokRekeningRow`/`deleteKelompokRekeningRow` memakai `tx` setelah
  `FOR UPDATE`), dan route memetakan galatnya lewat `jawabGalatSumber`. `POST`
  `/api/kinerja/kelompok-rekening` memakai `pastikanSumberAktif(sumber)` di route.
  `POST /api/kinerja/master` dengan `sumber` memakai `sumberAda` — master data acuan,
  bukan data transaksi; sumber nonaktif tetap boleh dirapikan. `master/[id]` PUT/DELETE
  sengaja tidak digerbang sumber (data acuan; hapus sumber tetap menolak bila ada baris).
- Route baru `GET/POST /api/kinerja/sumber`, `PATCH/DELETE /api/kinerja/sumber/[kode]`;
  urutan pagar tiap handler sama dengan route lain (`getSession` → `kinerjaMati` →
  `hasAppAccess` → `tolakKecualiEdit` → `kinerjaRateLimit` → `req.json`), dan ketiga
  handler tulis didaftarkan di `HARAP` `scripts/test-pusat-kendali-tahap4.mts`
  (HARAP sekarang 28 entri → 31 sesudah ditambah 3).
- Route baru lain sejak 27 Des — `pagu-renaksi`, `master/asal`, `master/banding-renaksi`,
  `master/indikator-renaksi`, `master/isi-indikator`, `master/isi-indikator/import`,
  `master/lengkapi`, `master/rapikan`, `ssk/check-deletable`, `kelompok-belanja`,
  `kelompok-belanja/[id]`, `rekening/import`, `ssk/import` — sudah diperiksa: tidak
  menerima parameter/body `sumber` (kecuali endpoint impor yang kode sumbernya datang
  dari nama sheet) dan tidak perlu diedit.
- `ambilKinerjaServer` (`lib/data/kinerja-baca.ts`) mengenali `/api/kinerja/sumber`
  sebelum parse kueri — dipakai `muatBahanRekap` di Drive dan `kinerja-rekap-server`.
  Cabang `/api/kinerja/kelompok-rekening` yang sudah ada tetap dipakai sesudah daftar
  sumber dimuat.

### E. Rekap, Laporan, LKJIP, Drive — wajib berubah
| Berkas | Perubahan |
|---|---|
| `lib/kinerja/muat-rekap.ts` | `SUMBER_LIST.map(...)` → daftar aktif dari `GET /api/kinerja/sumber`; `BahanRekap` membawa `daftarSumber` + `jumlahSumber` dan **tetap** membawa `kelompokRekeningNama` (dari `/api/kinerja/kelompok-rekening?tahun&sumber` per sumber) — `kelompokRekeningNama` kini hanya dari sumber aktif; parameter ke-4 opsional `kodeSumber` untuk Drive file Detail Realisasi sumber terdaftar (termasuk nonaktif), tanpa memanggil `/api/kinerja/sumber` tapi tetap memuat `kelompok-rekening` sumber itu |
| `lib/data/kinerja-baca.ts` | `ambilKinerjaServer` mengenali `/api/kinerja/sumber` sebelum parse kueri; cabang `/api/kinerja/kelompok-rekening` tetap |
| `lib/data/laporan-drive-kinerja.ts` | `daftar` memakai `sumberTerdaftar()` (file sumber nonaktif tetap terdaftar); `ringkasTahun` sudah membaca `kinerja_kelompok_rekening` per sumber (jangan dibuang); Rekap memakai bahan aktif; `gagalSemua` pembanding `bahan.jumlahSumber`; `tulis` validasi `sumberTerdaftar()` dan cabang realisasi memuat `[sumber]` eksplisit sambil tetap mengambil `kelompokRekening` sumber itu |
| `lib/data/kinerja-master-ubah.ts` | `kunciTahun` memanggil `sumberTerdaftar(tx)` lalu loop kunci versi & gembok realisasi untuk semua sumber terdaftar (termasuk nonaktif) |
| `lib/lkjip/sumber/kinerja-detail.ts`, `kinerja-laporan.ts`, `umum.ts` | buang `SUMBER_LIST.includes(...) ? ... : 'GAJI'`; `sumberAktifPertama(ambil)` untuk setelan kosong; sumber tersimpan nonaktif tetap dibaca eksplisit |
| `lib/lkjip/sumber/kinerja-rekap.ts`, `kinerja-kelompok.ts` | `gagalSumber.size >= SUMBER_LIST.length` → `bahan.jumlahSumber`; jumlah 0 → `GagalTarik`; `bahan.kelompokRekeningNama` tetap dipakai untuk filter Kelompok Rekening (kini dari sumber aktif) |
| `app/(dashboard)/lkjip/[id]/SetelanSumber.tsx` | pilihan sumber dari `/api/kinerja/sumber` (fetch klien); opsi = aktif + nilai tersimpan walau nonaktif |

### F. Tipe-saja — ikut kompilasi, perilaku tidak berubah
`lib/data/kinerja-baca.ts`, `kinerja-kelompok-rekening.ts`,
`lib/kinerja/foto-realisasi-data.ts`, `lib/kinerja/tutup-bulan.ts`,
`lib/kinerja/tutup-bulan-data.ts`, `lib/kinerja/versi.ts` — hanya memakai tipe
`SumberSSK` dan kunci `(tahun, sumber)`. Setelah `SumberSSK = string`, berkas ini
tidak perlu diedit (dipastikan lewat `tsc`).

### G. Uji — wajib menyesuaikan
`test-lkjip-tabel-tertaut.mts` mengimpor `SUMBER_LIST` (ganti konstanta lokal
`SUMBER_UJI`), `test-kinerja-master-menjalar.mts` mengutip `for (const s of
SUMBER_LIST)` (ganti `for (const s of semua)` + `sumberTerdaftar(tx)`),
`test-kinerja-rekening-menjalar.mts` membaca `kpi.pagu_per_sumber.OBAT` dan
memanggil DB (prasyarat migrasi 044). `test-kinerja-import-rekening.mts`,
`test-kinerja-import-rko.mts`, `test-format-unduhan-seragam.mts` memanggil
parser impor (ikut berubah karena daftar kode jadi parameter).
`test-lkjip-pengingat-modul.mts` dan `test-kinerja-kelompok-rekening.mts`
memalsukan `ambil` untuk `muatBahanRekap` sehingga wajib membalas
`/api/kinerja/sumber` — di `test-kinerja-kelompok-rekening.mts` ada **tiga**
tiruan (`ambilDengan`, `ambilBerGrup`, `ambilYatim`) yang semuanya wajib
ditambah cabang itu di samping `/api/kinerja/kelompok-rekening` yang sudah ada. `test-drive-laporan.mts` E9 menerima argumen ke-4
opsional. `test-pusat-kendali-tahap4.mts` `HARAP` ditambah 3 handler tulis
sumber. Uji baru: `scripts/test-kinerja-sumber-dinamis.mts`.

### H. Tombol unduh / impor / cetak per tab (semua ikut sumber)
Tidak ada route ekspor khusus: Excel/PDF disusun di layar (`_exports.ts`) dari
baris yang sudah dimuat per sumber. Nama berkas & kop sudah memakai kode sumber
apa adanya (`SSK-${sumber}-${tahun}`, `Realisasi …`), jadi ikut kode baru tanpa
diedit. Yang **memakai daftar tetap** justru pemilih dan pembaca impor:

| Tab | Tombol / alur | Berkas kunci | Ketergantungan sumber |
|---|---|---|---|
| Rekening | Import (.xlsx → `/api/kinerja/rekening/import`), Unduh Excel, pilih sumber | `ImportRekeningModal.tsx`, `lib/data/kinerja-import-rekening.ts`, `RekeningTab.tsx`, `_exports.ts` | `sumberDariNama` mencocokkan nama sheet ke `SUMBER_VALID`; peringatan "berkas bertuliskan X, tab terbuka Y" membandingkan string (tetap jalan) |
| RKO (SSK) | Import RKO, Unduh Excel, Unduh PDF, Riwayat Simpan, Buat Perubahan | `ImportRkoModal.tsx`, `lib/data/kinerja-import-rko.ts`, `SskTab.tsx`, `_exports.ts` | `sumberRkoDariNama` pakai `SUMBER_VALID`; nama berkas & kop dari kode |
| Realisasi | Import Excel + "Simpan peta", Unduh Excel/PDF per bulan, Tutup/Buka bulan, Riwayat | `ImportRealisasiModal.tsx`, `app/api/kinerja/realisasi/import/route.ts`, `RealisasiTab.tsx`, `_exports.ts` | Tab modal berasal dari kunci `bySumber` (data-driven); `SaveMapBodySchema` memvalidasi `SumberSchema`; nama berkas dari kode |
| Cetak | Print, Detail Excel/PDF, Rekap Excel/PDF, **Bundel** Excel/PDF (centang "Sertakan detail…"), Rekap Indikator Excel/PDF, Buka di Drive, Salin ke LKJIP | `CetakTab.tsx`, `_exports.ts`, `_components/BukaDiDrive`, `SalinKeLkjip` | Pilihan sumber, daftar `sumberBerdata`, centang bundel, `kelompokRekMap` per sumber → `aktif`; kunci Drive `kinerja:${tahun}:rekap` tidak memuat sumber |
| Laporan & Beranda | Unduh Excel/PDF Laporan + Indikator, grafik per sumber | `LaporanTab.tsx`, `DashboardTab.tsx`, `components/kinerja/BerandaCharts.tsx`, `_exports.ts` | Pill sumber, grafik `SUMBER_LIST`, palet warna per sumber di `BerandaCharts` |
| Pengaturan | Reset per sumber + kartu Sumber E-Anggaran | `PengaturanTab.tsx` | Pilihan sumber reset dari `aktif`; kartu baru (§4) |
| Master | Import / Unduh Excel | `MasterTab.tsx`, `ImportMasterModal.tsx` | **Tidak berubah**: satu sheet per tipe; tipe `uraian_ssk` memang punya kolom sumber_anggaran, bukan daftar sumber |
| Pendapatan & CRR | Import / Unduh Excel | `PendapatanCrrTab.tsx`, `ImportPendapatanModal.tsx` | **Tidak berubah**: pendapatan tidak dibagi per sumber |

### I. Modul lain, pagar, dan audit yang ikut
| Area | Berkas | Dampak |
|---|---|---|
| Dashboard `/dashboard` | `lib/data/dashboard.ts`, `app/api/dashboard/route.ts`, `app/(dashboard)/dashboard/*` | `pagu_per_sumber` diambil dari `getKinerjaKpi`; urutan ikut daftar sumber aktif — tidak ada daftar tetap di layar |
| Renaksi (pagu RKO) | `lib/data/pagu-renaksi-rko.ts`, `lib/kinerja/pagu-renaksi.ts` | Membaca `kinerja_ssk`/`kinerja_rekening` per `sumber` lewat SQL (`GROUP BY`), bukan daftar tetap → **aman tanpa edit** |
| LKJIP | `lib/lkjip/sumber/kinerja-{detail,laporan,rekap,kelompok}.ts`, `lib/lkjip/sumber/umum.ts`, `app/(dashboard)/lkjip/[id]/SetelanSumber.tsx` | `SUMBER_LIST` dibuang; `muatBahanRekap` mengembalikan `jumlahSumber`; setelan kosong → `sumberAktifPertama(ambil)`; setelan tersimpan nonaktif tetap dibaca eksplisit; 3 pilihan sumber di SetelanSumber ambil `/api/kinerja/sumber` (+ nilai lama yang nonaktif tetap ditampilkan agar tabel tersimpan tidak tampak kosong, pola L79d) |
| Drive laporan | `lib/data/laporan-drive-kinerja.ts` | Daftar berkas memakai `sumberTerdaftar()` (file sumber nonaktif tidak dipindah `_Dihapus`); Rekap memakai bahan aktif; `gagalSemua` memakai `bahan.jumlahSumber`; validasi kunci `sumber` memakai `sumberTerdaftar()`; detail Realisasi satu sumber memakai `muatBahanRekap(..., [sumber])` agar sumber nonaktif tetap bisa disusun |
| RIMA & Sentinel | `lib/rima/kinerja-provider.ts`, `lib/sentinel/*` | Provider hanya membaca `kinerja_master`; teks tur/pengetahuan tidak menyebut daftar sumber → **tidak berubah** |
| Pusat Kendali / Admin | `lib/kinerja/peran.ts`, `lib/registry/menu-apps.ts` | Menu `new_econtrolling.pengaturan` sudah ada (9 menu, dijaga `test-pusat-kendali-tahap4`) → **tanpa menu baru** |
| Pagar route baru | `app/api/kinerja/_guard.ts`, `scripts/_pagar-menu.mjs`, `scripts/test-killswitch-modul.mjs`, `scripts/cek-urutan-penjaga.mjs`, `scripts/test-pusat-kendali-tahap4.mts` | Semua handler tulis baru wajib urut `getSession` → `kinerjaMati` → `hasAppAccess` → `tolakKecualiEdit(session,'pengaturan')` → `kinerjaRateLimit` → baca isian; terpindai statis; `HARAP` di uji pusat kendali kini berisi 28 handler dan wajib ditambah ketiga handler tulis `sumber` (total 31) |
| Audit | `lib/security/auditlog.ts`, `lib/security/retensi-audit.ts` | Jenis baru `KINERJA_SUMBER_TAMBAH`, `KINERJA_SUMBER_UBAH`, `KINERJA_SUMBER_HAPUS` (golongan P, sama seperti `KINERJA_SAVE_*`) |

## 3. Konsep data & server

### 3.1 Tabel `kinerja_sumber` (global, tidak per tahun)
```sql
CREATE TABLE IF NOT EXISTS kinerja_sumber (
  kode       VARCHAR(30)  NOT NULL PRIMARY KEY,   -- kunci: GAJI, HARLEP, ...
  nama       VARCHAR(100) NOT NULL,               -- label layar
  warna      VARCHAR(7)   NOT NULL,               -- hex, mis. #2563eb
  urut       INT          NOT NULL DEFAULT 0,
  aktif      BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at DATETIME     NOT NULL DEFAULT NOW(),
  updated_at DATETIME     NOT NULL DEFAULT NOW() ON UPDATE NOW()
);
```
Seed = 8 sumber lama dengan warna yang sekarang ada di `SSK_THEME`
(GAJI `#2563eb`, BLUD `#16a34a`, HARLEP `#f97316`, PROMKES `#7c3aed`, SARPRAS
`#0891b2`, OBAT `#EF9F27`, PEMELIHARAAN `#BA7517`, PEMBANGUNAN `#7C5CFC`),
`urut` 1–8, `nama` = `kode`.

Warna turunan: `grad` dan `gradActive` dihitung dari `warna` oleh `gelapkanHex`
(±25% lebih gelap) — tidak disimpan, jadi tidak ada dua sumber warna yang bisa
tidak sinkron.

### 3.2 Kolom `sumber` di 11 tabel
`ENUM(...)` → `VARCHAR(30)`, dengan NULL/NOT NULL dipertahankan. Data lama
(`'GAJI'`, `'BLUD'`, …) sah tanpa backfill karena nilainya sama. Tidak ada FK ke
`kinerja_sumber` (sama seperti pola soft-FK proyek ini); keabsahan dijaga aplikasi.
`UNIQUE KEY`/indeks yang memuat `sumber` tetap jalan.

### 3.3 Modul server baru `lib/data/kinerja-sumber.ts`
- `type Sumber = { kode: string; nama: string; warna: string; urut: number; aktif: boolean }`
- `daftarSumber(semua = false, q: Penanya = sql): Promise<Sumber[]>` — urut `urut, kode`;
  `semua=false` hanya aktif
- `sumberAktif(q: Penanya = sql): Promise<string[]>` — pengganti **semua** bacaan
  `SUMBER_LIST` di server yang menghitung total/default; `sumberTerdaftar(q: Penanya = sql): Promise<string[]>`
  — termasuk nonaktif, untuk validasi baca eksplisit/impor/Drive
- `sumberUtama(q: Penanya = sql): Promise<string>` — kode aktif pertama; lempar
  `SumberTidakAdaError('Belum ada sumber aktif')` bila kosong
- `sumberAda(kode, q)` — lempar `SumberTidakAdaError`; `pastikanSumberAktif(kode, q)` —
  lempar `SumberNonaktifError`
- `tambahSumber({ kode, nama, warna, urut })` (tangkap `ER_DUP_ENTRY` → `SumberSudahAdaError`),
  `ubahSumber(kode, { nama?, warna?, urut?, aktif? })`, `hapusSumber(kode)` (hanya bila
  tidak ada satu pun baris di 11 tabel → `SumberBerisiError`)
- Parameter `q: Penanya` dipakai di dalam transaksi (`sumberTerdaftar(tx)` di `kunciTahun`);
  jangan membaca lewat pool dari dalam transaksi (L69-b)
- Aturan kode: `^[A-Z0-9_]{2,30}$`, unik, huruf besar, tidak bisa diubah.
  Nama 1–100 karakter, warna `^#[0-9A-Fa-f]{6}$`.

### 3.4 API
| Endpoint | Hak | Fungsi |
|---|---|---|
| `GET /api/kinerja/sumber` | semua yang boleh masuk E-Anggaran | daftar sumber (termasuk nonaktif + flag) |
| `POST /api/kinerja/sumber` | menu `pengaturan` + ubah (SA/ADMIN) | tambah sumber |
| `PATCH /api/kinerja/sumber/[kode]` | sama | ubah nama/warna/urut/aktif |
| `DELETE /api/kinerja/sumber/[kode]` | sama | hapus **hanya** bila kosong di semua tabel; bila berisi data → 409, arahkan ke "nonaktifkan" |

Tidak ada menu izin baru: kelola sumber masuk menu `pengaturan` yang sudah ada
(`lib/kinerja/peran.ts`: `MENU_KINERJA`, `PERAN_PENGATURAN_KINERJA`).

### 3.5 Nonaktif vs hapus — keputusan final
- **Nonaktif**: tidak muncul di pemilih sumber, dropdown Sidebar, pie Beranda,
  daftar cetak/laporan, dan **tidak ikut total** Dashboard, Laporan, Rekap, Cetak,
  maupun LKJIP/Drive Rekap. Data lama tetap di DB dan bisa diaktifkan lagi.
- **Baca eksplisit tetap boleh** untuk sumber nonaktif: `GET ...?sumber=X`
  (`sumberAda`), Reset (`sumberAda`), setelan LKJIP yang sudah tersimpan, impor
  yang mengenali nama sheet (`sumberTerdaftar`), dan file Drive sumber itu
  (`sumberTerdaftar`, detail realisasi dimuat `[sumber]`).
- **Tulis data** ke sumber nonaktif ditolak 400 `SUMBER_NONAKTIF`; Reset tetap
  boleh supaya data sumber nonaktif bisa dibersihkan sebelum hapus. Berlaku juga
  untuk `kelompok-rekening/[id]` (PUT/DELETE) — sumbernya dibaca dari baris yang
  dikunci di dalam transaksi. `POST /api/kinerja/master` dengan `sumber` sengaja
  memakai `sumberAda` (master data acuan, bukan data transaksi).
- **Hapus**: hanya sumber kosong (mis. salah ketik sebelum ada data); nonaktif
  bukan alasan hapus (409 `SUMBER_BERISI` bila ada data di 11 tabel — pesannya
  menyebut "Rekening sampai Realisasi" dan menyuruh hapus semua data dulu).
  Dialog hapus minta mengetik kode sumber persis sebelum tombol Hapus hidup
  (`konfirmasiTeks` di `ConfirmDialog`; yang diketik = identitas sasaran, L76).
- Reset data (`/api/kinerja/reset`) tetap per `(tahun, sumber)` dan tidak
  menyentuh baris `kinerja_sumber`.
- Loop lock Master memakai `sumberTerdaftar()` (termasuk nonaktif), urutan tetap:
  semua `kunciVersiSsk` dulu, baru gembok realisasi.
- Rincian operasi × status + ujinya ada di rencana
  `docs/superpowers/plans/2026-12-27-kinerja-sumber-dinamis.md` bagian
  "Keputusan final — sumber nonaktif".

## 4. Layar Pengaturan → Sumber E-Anggaran

Kartu baru di `PengaturanTab` (hanya tampil untuk SA/ADMIN, sama seperti reset):
- Tabel: kode, nama, warna (kotak contoh), urutan, status, jumlah data? (opsional)
- Tombol **Tambah Sumber**: isi Kode, Nama, Warna, Urutan.
- Baris: **Ubah** (nama, warna, urutan), **Nonaktifkan/Aktifkan**, **Hapus**
  (aktif hanya bila kosong).
- Setelah simpan, `kinerja-client` memuat ulang daftar sumber; bila sumber baru
  ditambah, sumber itu langsung muncul di semua pemilih tab.

Bentuk layar (konsep):
```
Sumber E-Anggaran                         [+ Tambah Sumber]
┌────────┬────────────────┬─────────┬──────┬───────────┬──────────────┐
│ Kode   │ Nama           │ Warna   │ Urut │ Status    │ Aksi         │
├────────┼────────────────┼─────────┼──────┼───────────┼──────────────┤
│ GAJI   │ GAJI           │ ■ biru  │  1   │ Aktif     │ Ubah · Hapus │
│ BLUD   │ BLUD           │ ■ hijau │  2   │ Aktif     │ Ubah · Hapus │
│ HARLEP │ HARLEP         │ ■ oranye│  3   │ Nonaktif  │ Ubah · Aktifkan │
└────────┴────────────────┴─────────┴──────┴───────────┴──────────────┘
```

## 5. Keputusan yang saya ambil (bisa Anda koreksi)

1. **Kode sumber = kunci data.** Contoh: menambah "Hingga Pembangunan" dengan
   kode `HINGGA_PEMBANGUNAN` atau `PEMBANGUNAN2`. Nama tampilan bebas, kode tidak
   bisa diubah setelah dibuat. Alasannya: kode tersimpan di 11 tabel dan URL.
2. **Daftar sumber global**, tidak per tahun. Sumber baru langsung muncul di
   semua tahun; tahun yang belum diisi ya kosong.
3. **Nonaktif, bukan hapus**, untuk sumber yang sudah berisi data. Data sumber
   nonaktif tetap bisa dibaca eksplisit, tetapi total Dashboard/Laporan/Rekap/
   Cetak/LKJIP/Drive Rekap hanya menghitung sumber aktif.
4. **Warna disimpan sebagai satu hex**; gradien dihitung otomatis.
5. **Hak kelola = menu Pengaturan** (SA/ADMIN). Pengguna lain hanya membaca.
6. **Tipe `SumberSSK` dilonggarkan jadi `string`.** Keamanan pindah ke validasi
   runtime (`SumberSchema` + `sumberAda`/`pastikanSumberAktif`). Ini menghilangkan
   bantuan autocomplete 8 nama, tapi membuat kode sumber baru bisa dipakai tanpa
   mengubah tipe.

## 6. Review Focus (yang paling mungkin menggigit)

1. **Kode sumber baru berisi spasi/huruf kecil** (mis. "Hingga Pembangunan") —
   harus ditolak dengan pesan jelas, bukan tersimpan lalu gagal di URL/DB.
2. **Sumber dinonaktifkan saat pengguna lain masih membukanya** — layar harus
   pindah ke sumber aktif pertama tanpa baris kosong/error; data nonaktif tetap
   terbaca lewat baca eksplisit, tetapi tidak ikut total.
3. **Membuat Perubahan / tutup bulan / lock realisasi untuk sumber yang baru
   ditambah** — `kunciVersiSsk` dan `acquireBludLock` memakai `sumberTerdaftar(tx)`;
   sumber yang belum punya SSK tidak boleh membuat proses gagal.
4. **Ekspor Excel/PDF "semua sumber"** — jumlah sheet/bagian mengikuti daftar
   aktif; sumber kosong tidak menghasilkan berkas rusak (perilaku
   `sumberBerdata` di `CetakTab` dipertahankan).
5. **Laporan LKJIP dan Drive yang tersimpan sebelum sumber baru ada** — data
   dengan kunci sumber lama tetap terbaca; kunci sumber yang sudah dihapus (hanya
   mungkin bila kosong) tidak boleh membuat halaman 500.

## 7. Rencana bertahap (belum dikerjakan)

> Rincian per tugas (berkas, antarmuka, uji, urutan):
> `docs/superpowers/plans/2026-12-27-kinerja-sumber-dinamis.md`.

Setiap tugas meninggalkan aplikasi yang tetap jalan. Uji memakai pola proyek:
`npx tsc --noEmit -p tsconfig.json`, `npx eslint "<berkas>" --max-warnings 0`,
`npx tsx scripts/<uji>.mts`.

### Tahap 1 — Basis data & modul sumber
- `docs/migrations/migration-044-kinerja-sumber-dinamis.sql`: buat
  `kinerja_sumber`, seed 8 baris, ubah 11 kolom jadi `VARCHAR(30)`.
- `docs/schema-mysql.sql`: samakan dengan migrasi.
- `lib/data/kinerja-sumber.ts`: `daftarSumber`, `sumberAktif`, `sumberTerdaftar`,
  `sumberUtama`, `sumberAda`, `pastikanSumberAktif`, `tambahSumber`, `ubahSumber`,
  `hapusSumber` — semua menerima `q: Penanya = sql` supaya bisa dipanggil dengan `tx`.
- Uji: `scripts/test-kinerja-sumber-dinamis.mts` — validasi kode, urutan,
  nonaktif, tolak hapus bila berisi.

### Tahap 2 — API & validasi
- `SumberSchema` longgar; semua route di §2D memakai `sumberAda` (baca eksplisit,
  reset) / `pastikanSumberAktif` (tulis) / `sumberUtama` (default GET); galat lewat
  `jawabGalatSumber` di `_guard.ts`.
- Route baru `/api/kinerja/sumber` + `/api/kinerja/sumber/[kode]` dengan pagar
  menu `pengaturan` dan urutan pagar baku; `HARAP` di `test-pusat-kendali-tahap4.mts`
  ikut ditambah.
- Impor Rekening/RKO: `SUMBER_VALID` → daftar terdaftar.

### Tahap 3 — Server membaca daftar dari DB
- `lib/data/kinerja.ts`: buang `SUMBER_LIST`; `getLaporanSemua` & `getKinerjaKpi`
  hanya sumber aktif (semua agregat KPI ikut tersaring); `kinerja-baca.ts`
  mengenali `/api/kinerja/sumber` di `ambilKinerjaServer`.
- `lib/kinerja/muat-rekap.ts` (`daftarSumber` + `jumlahSumber` + parameter ke-4),
  `lib/data/laporan-drive-kinerja.ts`, `lib/data/kinerja-master-ubah.ts`,
  `lib/lkjip/sumber/kinerja-*.ts`, `SetelanSumber.tsx`.

### Tahap 4 — Layar E-Anggaran
- `kinerja-client.tsx`: muat `daftarSumber` sekali (dimuat ulang sesudah tambah/ubah
  sumber), konteks/props, state awal & fallback sumber aktif pertama.
- `Sidebar`, `Topbar`, `RekeningTab`, `SskTab`, `RealisasiTab`, `CetakTab`,
  `LaporanTab`, `DashboardTab`, `PengaturanTab`, `BerandaCharts`: pakai
  `daftarSumber` + `temaSumber`.
- Hapus `SUMBER_LIST`/`SSK_THEME` dari `_utils.ts`; `_types.ts` `SumberSSK = string`.

### Tahap 5 — Layar kelola sumber
- Kartu "Sumber E-Anggaran" di `PengaturanTab`: tabel, tambah, ubah,
  nonaktif/aktifkan, hapus (hanya bila kosong).
- Setelah tambah/ubah: muat ulang daftar sumber di `kinerja-client`.

### Tahap 6 — Uji & pembersihan
- Perbarui berkas uji yang mengimpor `SUMBER_LIST`/memakai mock `muatBahanRekap`:
  `test-lkjip-tabel-tertaut.mts`, `test-lkjip-pengingat-modul.mts`,
  `test-kinerja-kelompok-rekening.mts`, `test-kinerja-master-menjalar.mts`,
  `test-kinerja-rekening-menjalar.mts`, `test-drive-laporan.mts`.
- Jalankan migrasi 044 di DB lokal sebelum uji ber-DB (`kinerja_sumber` wajib ada).
- `npx tsc --noEmit`, ESLint `--max-warnings 0` pada semua berkas tersentuh,
  semua uji `scripts/test-kinerja-*.mts`, `scripts/test-lkjip-*.mts`, dan
  `npx tsx --env-file=.env.local scripts/test-pusat-kendali-tahap4.mts`.
- Periksa `npm run check:killswitch`, `node scripts/cek-urutan-penjaga.mjs`,
  `npm run check:sql`, `npm run check:tanggal`, `npm run check:tokens`,
  `npm run check:tooltip`, `git diff --check`.

## 8. Di luar cakupan

- Tab E-Anggaran (Rekening, RKO, Realisasi, …) tetap daftar tab tetap; konsep ini
  hanya membuat **daftar sumber** dinamis. Sumber baru otomatis tampil di tab
  yang sudah ada.
- Memindahkan data antar sumber, menyalin RKO antar sumber, atau menambah
  sumber per tahun tidak termasuk.
- Perubahan izin per sumber (mis. operator hanya untuk sumber tertentu) tidak
  termasuk; bisa jadi konsep lanjutan.
