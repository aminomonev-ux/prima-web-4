# Sumber E-Anggaran Dinamis — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Daftar sumber E-Anggaran (GAJI, BLUD, HARLEP, …) dibaca dari tabel `kinerja_sumber`, bisa dikelola dari layar Pengaturan, dan semua tab, tombol unduh/impor, LKJIP, Drive, dan Dashboard mengikuti daftar itu.

**Architecture:** Satu tabel `kinerja_sumber` + satu modul data `lib/data/kinerja-sumber.ts` + satu modul murni aman-klien `lib/kinerja/sumber.ts` (pola kode, tema/warna, validasi). Semua salinan `SUMBER_LIST`/`SSK_THEME`/`SUMBER_VALID`/`SumberSchema` enum dihapus. Layar memuat daftar sekali dari `GET /api/kinerja/sumber` lewat konteks `KinerjaSumberProvider`; server memanggil `daftarSumber()`/`sumberTerdaftar()`.

**Tech Stack:** Next.js 16, React 19, TypeScript, MySQL 8.4 (mysql2), Zod, uji `npx tsx scripts/*.mts`.

**Spec:** `docs/konsep/kinerja/CONCEPT-kinerja-sumber-dinamis.md`

## Global Constraints

- Bahasa UI Indonesia; nama fungsi/variabel menjelaskan diri; komentar hanya WHY.
- Semua tombol aksi utama `PrimaButton`; konfirmasi destruktif `confirmDialog()`; hapus pakai `DeleteButton`/`DeleteIcon`; tidak ada `window.confirm`/`alert`/`title=`.
- Setiap route tulis `app/api/kinerja/*`: urut `getSession()` → `kinerjaMati(session.role)` → `hasAppAccess(session.userId, session.role, isKinerjaRole)` → `tolakKecualiEdit(session, '<menu>')` → `kinerjaRateLimit(...)` → `req.json()`. GET juga wajib `getSession()` → `kinerjaMati(session.role)` → `hasAppAccess(...)`. Terpindai `scripts/_pagar-menu.mjs`, `scripts/test-killswitch-modul.mjs`, `scripts/cek-urutan-penjaga.mjs`, dan `scripts/test-pusat-kendali-tahap4.mts` (D3 `HARAP` + D4 urutan) — route `sumber` baru WAJIB didaftarkan di `HARAP` uji itu.
- Setiap jenis audit baru masuk `AuditEventType` (`lib/security/auditlog.ts`) DAN `RETENSI_PERISTIWA` (`lib/security/retensi-audit.ts`).
- Migrasi MySQL: `CREATE TABLE IF NOT EXISTS`; `ALTER TABLE ... MODIFY COLUMN` tanpa `ADD COLUMN`; seed idempoten (`ON DUPLICATE KEY UPDATE`). `docs/schema-mysql.sql` disamakan di commit yang sama.
- `SumberSSK` menjadi `string`; keamanan pindah ke `SumberSchema` + pemeriksaan DB (`sumberAda` untuk baca/reset, `pastikanSumberAktif` untuk tulis data).
- Semua penulisan multi-statement dalam `withTransaction`; hasil tulis pakai `execWrite` (T15).
- Kode sumber tetap setelah dibuat; tidak ada data seed dikarang di luar 8 kode lama.
- Uji statis L82c: potong per handler (pakai `scripts/_potong-handler.mjs`), buang komentar dulu, dan kutip pernyataan utuh sampai kurung buka. Jangan `includes('namaFungsi(')` yang bisa terpenuhi handler atau komentar lain, dan jangan regex `[\s\S]*` yang bisa melompat ke fungsi berikutnya.
- **Aturan sumber nonaktif (keputusan final):** data nonaktif tetap bisa dibaca eksplisit, tetapi total Dashboard/Laporan/Rekap/Cetak/LKJIP/Drive Rekap hanya menghitung sumber aktif. Tabel keputusan di bawah.

## Review Focus

1. Kode berspasi/huruf kecil (mis. `"Hingga Pembangunan"`) → ditolak 400 dengan pesan jelas, tidak tersimpan.
2. Sumber dinonaktifkan saat orang lain membukanya → layar pindah ke sumber aktif pertama tanpa error/baris kosong.
3. Sumber aktif tanpa SSK/realisasi → lock, Rekap, Cetak, Drive, LKJIP tidak gagal; ekspor "semua sumber" tidak membuat berkas rusak.
4. Sumber nonaktif yang masih berdata tetap terbaca lewat baca eksplisit (`GET ...?sumber=X`), LKJIP tertaut, file Drive-nya, dan bisa di-reset; baca tanpa `sumber` memakai sumber aktif pertama; total Dashboard/Laporan/Rekap/Cetak hanya menghitung sumber aktif.
5. Ubah Master mengunci SEMUA sumber terdaftar (termasuk nonaktif) dengan urutan kunci yang sama dan membaca daftarnya lewat `tx` (L69-b/L84).

---

## Keputusan final — sumber nonaktif (tinjauan ulang 27 Des 2026)

| Operasi | Sumber aktif | Sumber nonaktif | Bukti uji |
|---|---|---|---|
| `daftarSumber()` / `sumberAktif()` | dimuat | tidak | Task 1 |
| `sumberTerdaftar()` | dimuat | dimuat | Task 1 |
| GET data tanpa `sumber` | default `sumberUtama()` | tidak dipakai | C2 |
| GET data dengan `sumber=<kode>` | boleh (`sumberAda`) | **boleh** (`sumberAda`) | C2b |
| Tulis data (PUT/POST rekening, ssk, realisasi, nomen, tutup-bulan, kelompok-rekening) | boleh (`pastikanSumberAktif`) | tolak 400 `SUMBER_NONAKTIF` | C3 |
| Reset (GET pratinjau & POST `/api/kinerja/reset`) | boleh (`sumberAda`) | **boleh** (`sumberAda`) — untuk membersihkan data sebelum hapus | C4 |
| `kelompok-rekening/[id]` PUT/DELETE | boleh (`pastikanSumberAktif` dari baris) | tolak 400 `SUMBER_NONAKTIF` | C3 |
| `POST /api/kinerja/master` dengan `sumber` | boleh (`sumberAda`) | **boleh** (`sumberAda`) — master data acuan, bukan data transaksi | C2c/C7 |
| Impor Rekening/RKO (nama sheet) | dikenali | dikenali (daftar terdaftar) | Task 5 |
| `getKinerjaKpi` (Dashboard, `/api/dashboard`, `/api/kinerja/dashboard`) | dihitung | **tidak dihitung**, termasuk `total_pagu`, `total_ssk_rows`, `total_rekening`, `total_real_keuangan`, `pagu_per_sumber`, `sumber_dinolkan` | D6/D7 |
| `getLaporanSemua` (Laporan semua sumber, `/api/kinerja/laporan?tahun`) | dihitung | **tidak dihitung** | D2/D8 |
| `getLaporanData(tahun, sumber)` dengan `sumber` eksplisit (tab Laporan per sumber, LKJIP bulanan) | boleh | **boleh** | C2b |
| `muatBahanRekap(tahun, pilihan, ambil)` tanpa `kodeSumber` (Cetak Rekap, LKJIP Rekap/Kelompok, Drive Rekap) | dimuat | **tidak dimuat** | D9 |
| `muatBahanRekap(tahun, pilihan, ambil, [sumber])` (file Realisasi Drive untuk sumber terdaftar nonaktif) | — | dimuat eksplisit | D8 |
| LKJIP `kinerja-detail`/`kinerja-laporan` dengan setelan tersimpan `sumber` nonaktif | — | **tetap dibaca eksplisit**; bila `sumber` kosong → sumber aktif pertama; bila tidak ada sumber aktif → `GagalTarik` jelas (bukan 500); kode yang sudah dihapus → pesan 400 dari server, bukan 500 | Task 8 |
| Drive `daftar` | semua file sumber berdata | file sumber nonaktif **tetap terdaftar** (`sumberTerdaftar()`), tidak dipindah ke `_Dihapus` | D4 |
| Drive `tulis` kunci sumber | validasi `sumberTerdaftar()` | validasi `sumberTerdaftar()`; detail realisasi memuat satu sumber eksplisit | D4/D8 |
| `gagalSemua` / `gagalSumber` | penyebut = `bahan.jumlahSumber` (jumlah sumber aktif yang dimuat) | tidak ikut penyebut | D9 |
| Hapus sumber | 409 `SUMBER_BERISI` bila ada data | sama; nonaktif bukan alasan hapus | Task 1/2 |

**Alasan.** Menjumlahkan sumber nonaktif membuat angka Dashboard/Rekap berubah diam-diam saat sumber dinonaktifkan. Melarang baca eksplisit justru menyembunyikan data yang masih ada di DB dan mematahkan tabel LKJIP serta file Drive yang sudah tersimpan. Pemisahnya: **default dan total = aktif; baca eksplisit = terdaftar**.

### Temuan tinjauan ulang yang mengubah rencana

1. **Urutan pagar route baru** belum menyebut `hasAppAccess` dan `kinerjaRateLimit`; uji B lama memakai `indexOf` seluruh berkas sehingga GET bisa memenuhi syarat POST. Diganti uji per handler (Task 2) dan `HARAP` di `test-pusat-kendali-tahap4.mts` wajib ditambah 3 entri.
2. **`ambilKinerjaServer`** menolak URL tanpa `sumber`/`tahun` sebelum rute dikenali. `muatBahanRekap` yang memanggil `/api/kinerja/sumber` lewat pembaca server (Drive, `kinerja-rekap-server` untuk IKI/Keselarasan) akan gagal 400. Cabang `/api/kinerja/sumber` dipasang SEBELUM parse kueri (Task 4).
3. **Total KPI** masih menjumlah `ssk`/`rekening`/`realisasi` semua sumber lalu hanya mengurutkan daftar. Filter aktif wajib di semua agregat, bukan cuma urutan `pagu_per_sumber` (Task 4, uji D6/D7).
4. **LKJIP/Drive**: `gagalSemua`/`gagalSumber` memakai panjang daftar aktif dari `BahanRekap.jumlahSumber`; Drive `daftar` memakai `sumberTerdaftar()` agar file sumber nonaktif tidak dipindah `_Dihapus`; detail Realisasi Drive memuat satu sumber eksplisit lewat parameter ke-4 `muatBahanRekap` (Task 4 uji D4/D8, Task 8).
5. **`sumberTerdaftar()` di dalam transaksi** harus lewat `tx` (L69-b); `kunciTahun` memanggil `sumberTerdaftar(tx)` sesudah gembok Master diambil (L84).
6. **Uji impor/mock lama** belum lengkap: `test-lkjip-pengingat-modul.mts` dan `test-kinerja-kelompok-rekening.mts` juga memalsukan `ambil` untuk `muatBahanRekap` sehingga wajib membalas `/api/kinerja/sumber`; `test-drive-laporan.mts` E9 mengunci panggilan Rekap 3 argumen (dipertahankan); `test-kinerja-rekening-menjalar.mts` D15 butuh tabel `kinerja_sumber` sudah dimigrasi.
7. **Uji statis L82c** ditulis ulang: potong per handler, buang komentar, kutip pernyataan utuh sampai kurung buka, dan `G2` tidak memindai komentar.

### Penyesuaian 28 Des 2026 (sesudah commit kelompok rekening, pita Pagu Renaksi, dan PDF)

1. **`muatBahanRekap` kini juga membawa `kelompokRekeningNama`** (commit kelompok rekening) dari `/api/kinerja/kelompok-rekening?tahun&sumber` per sumber. Field itu dipertahankan; sesudah dinamis isinya hanya dari sumber aktif (atau `kodeSumber` eksplisit). Daftar sumber dimuat sekali sebelum loop. Saat `/api/kinerja/sumber` gagal/ kosong → bahan kosong dengan `kelompokRekeningNama: []`, `jumlahSumber: 0`.
2. **Drive `ringkasTahun` sudah memuat `kinerja_kelompok_rekening`** per sumber (commit kelompok rekening) — jangan dihapus saat mengganti loop `SUMBER_LIST` di `daftar`. Cabang realisasi `tulis` tetap mengambil `kelompokRekening` sumber itu walau bahan dimuat dengan `[sumber]` eksplisit.
3. **LKJIP `kinerja-rekap.ts`** memakai `bahan.kelompokRekeningNama` untuk filter Kelompok Rekening — tetap dipakai, sekarang otomatis dari sumber aktif.
4. **`kelompok-rekening/[id]` (PUT/DELETE)** tidak menerima `sumber` di body: baca `sumber` baris yang dikunci (`FOR UPDATE`) lalu `pastikanSumberAktif` → 400 `SUMBER_NONAKTIF`. `POST /api/kinerja/kelompok-rekening` sudah tercakup (`pastikanSumberAktif`). `POST /api/kinerja/master` dengan `sumber` tetap `sumberAda` (master data acuan).
5. **Jumlah `HARAP`** di `scripts/test-pusat-kendali-tahap4.mts` sekarang **28** (sudah memuat handler baru: `master/asal`, `master/isi-indikator*`, `kelompok-belanja*`, `kelompok-rekening/[id]`, `rekening/import`, `ssk/import`), jadi sesudah ditambah 3 handler `sumber` totalnya **31**, bukan 33.
6. **Tiruan `muatBahanRekap` di `test-kinerja-kelompok-rekening.mts`** ada tiga (`ambilDengan`, `ambilBerGrup`, `ambilYatim`) — ketiganya wajib membalas `/api/kinerja/sumber` sebelum cabang `/realisasi`.
7. **Route baru lain** (`pagu-renaksi`, `master/asal`, `master/banding-renaksi`, `master/indikator-renaksi`, `master/isi-indikator`, `master/isi-indikator/import`, `master/lengkapi`, `master/rapikan`, `ssk/check-deletable`, `kelompok-belanja`, `kelompok-belanja/[id]`, `rekening/import`, `ssk/import`) tidak menerima `sumber` dan tidak perlu diedit. `SumberSchema` yang dipakai `KelompokRekeningCreateBodySchema` dan `SaveMapPairSchema` ikut longgar otomatis.
8. **`lib/lkjip/sumber.ts` (`DAFTAR_SUMBER`/`URUTAN_SUMBER`/`IdSumber`)** adalah daftar modul LKJIP, bukan sumber E-Anggaran — jangan disentuh.

### Usulan kecil 28 Des 2026 — keamanan sumber nonaktif (`kelompok-rekening/[id]` & `master` POST)

Diperiksa pada kode sekarang (belum ada sumber dinamis):

1. **`kelompok-rekening/[id]` PUT/DELETE belum aman.** Route hanya memeriksa menu `rekening` dan laju; `updateKelompokRekeningRow` sudah mengunci baris (`FOR UPDATE`) tapi tidak memeriksa status sumber, dan `deleteKelompokRekeningRow` hanya `SELECT nama`. Usulan (masuk Task 3):
   - `lib/data/kinerja-kelompok-rekening.ts`: sesudah `if (!row) throw` di `updateKelompokRekeningRow`, panggil `await pastikanSumberAktif(String(row.sumber), tx)`; di `deleteKelompokRekeningRow`, ubah SELECT menjadi `SELECT nama, sumber`, lalu panggil `await pastikanSumberAktif(String(row.sumber), tx)` sesudah cek baris. Keduanya lewat `tx` yang sudah memegang kunci (L69-b/L84) — bukan pemeriksaan terpisah di route yang bisa kalah balapan.
   - `app/api/kinerja/kelompok-rekening/[id]/route.ts`: impor `jawabGalatSumber` dari `../../_guard`; di blok `catch` PUT dan DELETE, tambahkan `const jawab = jawabGalatSumber(e); if (jawab) return jawab;` sebelum `throw e` → 400 `SUMBER_NONAKTIF`.
   - Uji: C3 memeriksa `pastikanSumberAktif(String(row.sumber), tx)` di kedua fungsi data; tambah uji perilaku di `test-kinerja-sumber-dinamis.mts`: nonaktifkan sumber uji → PUT/DELETE kelompok 400 `SUMBER_NONAKTIF`, aktifkan lagi → berhasil; `POST /api/kinerja/kelompok-rekening` dengan sumber nonaktif → 400 (route memanggil `pastikanSumberAktif(sumber)` sebelum `createKelompokRekeningRow`).
2. **`POST /api/kinerja/master` dengan `sumber`:** sesudah `SumberSchema` longgar, kode liar bisa lolos ke `kinerja_master.sumber`. Usulan (masuk Task 3): `if (sumber) await sumberAda(sumber)` dibungkus `try/catch` + `jawabGalatSumber`, dipasang SEBELUM `createMasterRow`. Sumber nonaktif **sengaja tetap boleh** (master data acuan, bukan data transaksi) — akibat sampingnya benar: baris master ikut dihitung `hapusSumber`, jadi sumber nonaktif yang masih punya master tidak bisa dihapus sampai entrinya dibersihkan. `GET /api/kinerja/master?sumber=X` juga `await sumberAda(sumber)` (kode tak terdaftar → 400); catatan: `getMasterRows` sekarang mengabaikan parameter `sumber` (`_sumber`), itu perilaku lama dan tidak diubah di sini.
3. **`master/[id]` PUT/DELETE dan `master/asal|rapikan|lengkapi|init-renaksi|import`** tetap tanpa guard sumber: semuanya data acuan, dan `master/import` hanya pembaca berkas (penulisan tetap lewat `POST /api/kinerja/master` yang sudah dijaga). Tidak perlu perubahan.

---

### Task 1: Tabel `kinerja_sumber`, modul sumber, jenis audit

**Files:**
- Create: `docs/migrations/migration-044-kinerja-sumber-dinamis.sql`
- Modify: `docs/schema-mysql.sql`
- Create: `lib/kinerja/sumber.ts` (murni, aman-klien)
- Create: `lib/data/kinerja-sumber.ts` (server)
- Modify: `lib/security/auditlog.ts`, `lib/security/retensi-audit.ts`
- Test: `scripts/test-kinerja-sumber-dinamis.mts` (baru, bagian A)

**Interfaces:**
- `lib/kinerja/sumber.ts`:
  - `export const POLA_KODE_SUMBER = /^[A-Z0-9_]{2,30}$/`
  - `export interface Sumber { kode: string; nama: string; warna: string; urut: number; aktif: boolean }`
  - `export interface SumberBaru { kode: string; nama: string; warna: string; urut?: number }`
  - `export interface UbahSumber { nama?: string; warna?: string; urut?: number; aktif?: boolean }`
  - `export interface TemaSumber { color: string; grad: string; gradActive: string; label: string }`
  - `export function gelapkanHex(hex: string, faktor?: number): string` (faktor bawaan 0.75; hasil `#rrggbb`)
  - `export function temaSumber(kode: string, daftar: readonly Pick<Sumber,'kode'|'warna'>[]): TemaSumber` — `label: \`SSK ${kode}\``, `color` = warna baris (atau `#64748b` bila tak ketemu), `grad`/`gradActive` dari `gelapkanHex`
  - `export function alasanKodeTidakSah(kode: string): string | null` — pesan Indonesia bila gagal `POLA_KODE_SUMBER`
  - `export function alasanWarnaTidakSah(warna: string): string | null` — wajib `^#[0-9A-Fa-f]{6}$`
- `lib/data/kinerja-sumber.ts` (impor `type Penanya` dari `./db` supaya bisa dipanggil di dalam `withTransaction` — L69-b):
  - `export class SumberTidakAdaError extends Error {}`, `SumberNonaktifError { kode: string }`, `SumberBerisiError { jumlah: number }`, `SumberSudahAdaError { kode: string }`
  - `export async function daftarSumber(semua = false, q: Penanya = sql): Promise<Sumber[]>` — `ORDER BY urut, kode`; `semua=false` hanya `aktif = TRUE`
  - `export async function sumberAktif(q: Penanya = sql): Promise<string[]>`, `export async function sumberTerdaftar(q: Penanya = sql): Promise<string[]>` (termasuk nonaktif)
  - `export async function sumberUtama(q: Penanya = sql): Promise<string>` — kode aktif pertama; lempar `SumberTidakAdaError('Belum ada sumber aktif')` bila kosong
  - `export async function sumberAda(kode: string, q: Penanya = sql): Promise<Sumber>` (galat `SumberTidakAdaError`) / `pastikanSumberAktif(kode: string, q: Penanya = sql): Promise<Sumber>` (galat `SumberNonaktifError`)
  - `export async function tambahSumber(input: SumberBaru): Promise<Sumber>` (tangkap `ER_DUP_ENTRY` → `SumberSudahAdaError`; jangan andalkan SELECT-dulu — L69-a)
  - `export async function ubahSumber(kode: string, ubah: UbahSumber): Promise<Sumber>`
  - `export async function hapusSumber(kode: string): Promise<void>`

- [ ] **Step 1: Tulis uji gagal (bagian A)**

```ts
// scripts/test-kinerja-sumber-dinamis.mts
import fs from 'node:fs'
import path from 'node:path'
import { gelapkanHex, temaSumber, alasanKodeTidakSah, alasanWarnaTidakSah } from '../lib/kinerja/sumber'
const tanpaKomentar = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')
let gagal = 0
const ok = (nama: string, syarat: boolean, info = '') => { if (!syarat) { gagal++; console.log('GAGAL', nama, info) } }

ok('A1 kode sah', alasanKodeTidakSah('GAJI_NEW') === null)
ok('A2 tolak spasi', alasanKodeTidakSah('Hingga Pembangunan') !== null)
ok('A3 tolak huruf kecil', alasanKodeTidakSah('gaji') !== null)
ok('A4 warna sah', alasanWarnaTidakSah('#2563eb') === null && alasanWarnaTidakSah('biru') !== null)
ok('A5 gelap', gelapkanHex('#2563eb') === '#1c4ab0')
ok('A6 tema', temaSumber('HARLEP', [{ kode: 'HARLEP', warna: '#f97316' }]).label === 'SSK HARLEP')
const skema = fs.readFileSync('docs/schema-mysql.sql', 'utf8')
const mig = fs.readFileSync('docs/migrations/migration-044-kinerja-sumber-dinamis.sql', 'utf8')
ok('A7 schema punya tabel', /CREATE TABLE IF NOT EXISTS kinerja_sumber/.test(skema))
ok('A8 tidak ada ENUM sumber lama di schema', !/sumber\s+ENUM\('GAJI'/.test(skema))
ok('A9 migrasi menyebut 11 tabel', (mig.match(/MODIFY COLUMN sumber VARCHAR\(30\)/g) ?? []).length === 11)
ok('A10 seed 8 kode', ['GAJI','BLUD','HARLEP','PROMKES','SARPRAS','OBAT','PEMELIHARAAN','PEMBANGUNAN'].every(k => mig.includes(`'${k}'`)))
ok('A11 audit terdaftar', /KINERJA_SUMBER_TAMBAH/.test(fs.readFileSync('lib/security/retensi-audit.ts','utf8')))
if (gagal) process.exit(1)
console.log('OK test-kinerja-sumber-dinamis (A)')
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `npx tsx scripts/test-kinerja-sumber-dinamis.mts`
Expected: FAIL `Cannot find module '../lib/kinerja/sumber'`.

- [ ] **Step 3: Implementasikan berkas**

`lib/kinerja/sumber.ts`: tulis fungsi-fungsi Interfaces di atas. `gelapkanHex` mengalikan tiap kanal `rgb` dengan faktor, dibulatkan, dijaga 0–255, huruf kecil.

`docs/migrations/migration-044-kinerja-sumber-dinamis.sql`:
```sql
CREATE TABLE IF NOT EXISTS kinerja_sumber (
  kode       VARCHAR(30)  NOT NULL PRIMARY KEY,
  nama       VARCHAR(100) NOT NULL,
  warna      VARCHAR(7)   NOT NULL,
  urut       INT          NOT NULL DEFAULT 0,
  aktif      BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at DATETIME     NOT NULL DEFAULT NOW(),
  updated_at DATETIME     NOT NULL DEFAULT NOW() ON UPDATE NOW()
);
INSERT INTO kinerja_sumber (kode, nama, warna, urut, aktif) VALUES
  ('GAJI','GAJI','#2563eb',1,TRUE), ('BLUD','BLUD','#16a34a',2,TRUE),
  ('HARLEP','HARLEP','#f97316',3,TRUE), ('PROMKES','PROMKES','#7c3aed',4,TRUE),
  ('SARPRAS','SARPRAS','#0891b2',5,TRUE), ('OBAT','OBAT','#EF9F27',6,TRUE),
  ('PEMELIHARAAN','PEMELIHARAAN','#BA7517',7,TRUE), ('PEMBANGUNAN','PEMBANGUNAN','#7C5CFC',8,TRUE)
ON DUPLICATE KEY UPDATE kode = kode;
-- 11 MODIFY COLUMN sumber VARCHAR(30) ... (NULL/NOT NULL disalin persis dari docs/schema-mysql.sql)
```
`docs/schema-mysql.sql`: tambahkan `kinerja_sumber`; ganti 11 kolom `sumber ENUM(...)` (baris 410, 437, 456, 498, 551, 565, 639, 660, 684, 701, 719) menjadi `VARCHAR(30)` dengan NULL/NOT NULL dan DEFAULT yang sama.

`lib/data/kinerja-sumber.ts`: pakai `sql`, `queryMany`, `queryOne`, `withTransaction`, `execWrite`, parameter `q: Penanya = sql` pada semua fungsi baca. `tambahSumber` menolak kode yang sudah ada (`SumberSudahAdaError` dari `ER_DUP_ENTRY` → route balas 409 `SUMBER_ADA`). `ubahSumber` melempar `SumberTidakAdaError` bila baris tidak ada. `hapusSumber`: dalam `withTransaction`, `SELECT kode FROM kinerja_sumber WHERE kode = ${kode} FOR UPDATE` (tidak ada → `SumberTidakAdaError`); hitung baris di 11 tabel dengan satu `UNION ALL` (masing-masing `SELECT COUNT(*) AS n FROM <tabel> WHERE sumber = ${kode}`); bila total > 0 lempar `new SumberBerisiError(total)`; `DELETE FROM kinerja_sumber WHERE kode = ${kode}` lewat `execWrite`.

`lib/security/auditlog.ts`: tambah `| 'KINERJA_SUMBER_TAMBAH' | 'KINERJA_SUMBER_UBAH' | 'KINERJA_SUMBER_HAPUS'` dekat `KINERJA_DATA_RESET`. `lib/security/retensi-audit.ts`: tambah ketiganya dengan nilai `P` di baris yang sama.

- [ ] **Step 4: Jalankan uji, pastikan lulus**

Run: `npx tsx scripts/test-kinerja-sumber-dinamis.mts`
Expected: `OK test-kinerja-sumber-dinamis (A)`.

- [ ] **Step 5: Commit**

```bash
git add docs/migrations/migration-044-kinerja-sumber-dinamis.sql docs/schema-mysql.sql lib/kinerja/sumber.ts lib/data/kinerja-sumber.ts lib/security/auditlog.ts lib/security/retensi-audit.ts scripts/test-kinerja-sumber-dinamis.mts
git commit -m "add kinerja_sumber table and server source module"
```

---

### Task 2: API kelola sumber + validasi kode

**Files:**
- Modify: `lib/data/kinerja-schemas.ts`
- Create: `app/api/kinerja/sumber/route.ts`, `app/api/kinerja/sumber/[kode]/route.ts`
- Modify: `scripts/test-pusat-kendali-tahap4.mts` (tambah 3 entri `HARAP`: `'sumber POST': 'pengaturan'`, `'sumber/[kode] PATCH': 'pengaturan'`, `'sumber/[kode] DELETE': 'pengaturan'`)
- Test: `scripts/test-kinerja-sumber-dinamis.mts` (bagian B)

**Interfaces:**
- `lib/data/kinerja-schemas.ts`:
  - `export const SumberSchema: z.ZodType<string> = z.string().trim().superRefine((v, ctx) => { const p = alasanKodeTidakSah(v); if (p) ctx.addIssue({ code: 'custom', message: p }) })`
  - `export const SumberBaruSchema` = `{ kode: SumberSchema, nama: z.string().trim().min(1).max(100), warna: string + alasanWarnaTidakSah, urut: z.number().int().min(0).max(9999).optional() }`
  - `export const UbahSumberSchema` = `{ nama?, warna?, urut?, aktif?: boolean }` + `.refine(o => Object.keys(o).length > 0, 'Tidak ada perubahan')`
- Route:
  - `GET /api/kinerja/sumber` → `{ ok: true, sumber: Sumber[] }` (semua, termasuk nonaktif). Hak: `hasAppAccess(..., isKinerjaRole)` + `kinerjaMati`; tanpa `tolakKecualiEdit`.
  - `POST /api/kinerja/sumber` → body `SumberBaruSchema`; 201 `{ ok: true, sumber }`; duplikat 409 `{ ok: false, code: 'SUMBER_ADA', message }`; audit `KINERJA_SUMBER_TAMBAH`.
  - `PATCH /api/kinerja/sumber/[kode]` → body `UbahSumberSchema`; audit `KINERJA_SUMBER_UBAH`; 404 `SUMBER_TIDAK_ADA`.
  - `DELETE /api/kinerja/sumber/[kode]` → `hapusSumber`; `SumberBerisiError` → 409 `{ ok: false, code: 'SUMBER_BERISI', message: 'Sumber X masih punya N baris data. Nonaktifkan saja supaya datanya tetap ada.' }`; audit `KINERJA_SUMBER_HAPUS`.
  - Semua handler GET: `getSession()` → `kinerjaMati(session.role)` → `hasAppAccess(session.userId, session.role, isKinerjaRole)` (tanpa `tolakKecualiEdit`). Semua handler tulis: urutan itu + `tolakKecualiEdit(session, 'pengaturan')` → `kinerjaRateLimit(session.userId, 'sumber-ubah', 30)` → `req.json()`. Urutan baris disalin persis dari `app/api/kinerja/rekening/route.ts` supaya lolos `test-pusat-kendali-tahap4` D4.
  - `PATCH/DELETE` memakai `{ params }: { params: Promise<{ kode: string }> }` (Next 16), `const { kode } = await params`, lalu `SumberSchema.safeParse(kode)`; 400 bila tidak sah.
  - POST: `SumberSudahAdaError` → 409 `{ ok: false, code: 'SUMBER_ADA', message }`; PATCH: `SumberTidakAdaError` → 404 `SUMBER_TIDAK_ADA`; DELETE: `SumberBerisiError` → 409.

- [ ] **Step 1: Tulis uji gagal (bagian B)**

```ts
// lanjutkan scripts/test-kinerja-sumber-dinamis.mts sebelum `if (gagal)`
import { potongHandler } from './_potong-handler.mjs'
import { SumberSchema, SumberBaruSchema, UbahSumberSchema } from '../lib/data/kinerja-schemas'
const handler = (berkas: string) => Object.fromEntries(
  potongHandler(tanpaKomentar(fs.readFileSync(berkas, 'utf8'))).map(h => [h.nama, h.badan]),
)
const rSumber = handler('app/api/kinerja/sumber/route.ts')
const rKode = handler('app/api/kinerja/sumber/[kode]/route.ts')
const urut = (badan: string, potongan: string[]) => potongan.every(p => badan.includes(p))
  && potongan.map(p => badan.indexOf(p)).every((i, k, a) => k === 0 || i > a[k - 1])
const PAGAR_MODUL = [
  "if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });",
  'const mati = await kinerjaMati(session.role); if (mati) return mati;',
  'if (!(await hasAppAccess(session.userId, session.role, isKinerjaRole))) return NextResponse.json({ ok: false, message: 'Akses ditolak' }, { status: 403 });',
]
const PAGAR_TULIS = [
  ...PAGAR_MODUL,
  "const tolakMenu = await tolakKecualiEdit(session, 'pengaturan'); if (tolakMenu) return tolakMenu;",
  "const limited = await kinerjaRateLimit(session.userId, 'sumber-ubah', 30); if (limited) return limited;",
]
ok('B1 kode sah dinormalkan trim', SumberSchema.safeParse(' GAJI ').success)
ok('B2 tolak kode berspasi', !SumberSchema.safeParse('Hingga Pembangunan').success)
ok('B3 tolak warna salah', !SumberBaruSchema.safeParse({ kode: 'X1', nama: 'X1', warna: 'biru' }).success)
ok('B4 tolak patch kosong', !UbahSumberSchema.safeParse({}).success)
ok('B5 GET sumber berpagar modul', !!rSumber.GET && urut(rSumber.GET, PAGAR_MODUL))
ok('B6 POST sumber: pagar urut + menu + laju + audit', !!rSumber.POST && urut(rSumber.POST, PAGAR_TULIS)
  && rSumber.POST.includes("eventType: 'KINERJA_SUMBER_TAMBAH'") && rSumber.POST.includes("code: 'SUMBER_ADA'"))
for (const [metode, audit, kode] of [['PATCH', 'KINERJA_SUMBER_UBAH', 'SUMBER_TIDAK_ADA'], ['DELETE', 'KINERJA_SUMBER_HAPUS', 'SUMBER_BERISI']] as const) {
  const b = rKode[metode]
  ok(`B7 ${metode} sumber: pagar urut + menu + laju + audit + 404/409`, !!b && urut(b, PAGAR_TULIS)
    && b.includes(`eventType: '${audit}'`) && b.includes(`code: '${kode}'`))
}
const pusat = fs.readFileSync('scripts/test-pusat-kendali-tahap4.mts', 'utf8')
ok('B8 uji pusat kendali mendaftar ketiga handler tulis sumber',
  ["'sumber POST': 'pengaturan'", "'sumber/[kode] PATCH': 'pengaturan'", "'sumber/[kode] DELETE': 'pengaturan'"].every(t => pusat.includes(t)))
ok('B9 ketiga handler tulis membaca isian SESUDAH pagar',
  (['POST', 'PATCH', 'DELETE'] as const).every(m => {
    const b = m === 'POST' ? rSumber.POST : rKode[m]
    return !!b && b.indexOf("tolakKecualiEdit(session, 'pengaturan')") < b.indexOf('req.json(')
  }))
```

- [ ] **Step 2: Jalankan, pastikan gagal** — `npx tsx scripts/test-kinerja-sumber-dinamis.mts` → FAIL karena `SumberSchema` masih enum/route belum ada.

- [ ] **Step 3: Implementasikan** — ganti `SumberSchema` enum di `kinerja-schemas.ts`; buat kedua route mengikuti Interfaces dan urutan baris pagar PERSIS (disalin dari `rekening/route.ts`). Tambahkan `sumber POST`, `sumber/[kode] PATCH`, `sumber/[kode] DELETE` ke `HARAP` di `scripts/test-pusat-kendali-tahap4.mts` (tanpa itu D3 gagal karena jumlah handler bertambah). POST menangkap `ER_DUP_ENTRY` → 409 `SUMBER_ADA`. PATCH/DELETE 404 bila kode tak terdaftar; DELETE 409 `SUMBER_BERISI` bila berisi.

- [ ] **Step 4: Jalankan uji + pemindai pagar**

Run: `npx tsx scripts/test-kinerja-sumber-dinamis.mts && npm run check:killswitch && node scripts/cek-urutan-penjaga.mjs && npx tsx --env-file=.env.local scripts/test-pusat-kendali-tahap4.mts`
Expected: lulus semua; `check:killswitch` menghitung route baru lewat sakelar; uji pusat kendali D3 menghitung 31 handler tulis (28 lama + 3 sumber) dan D4 memeriksa urutannya.

- [ ] **Step 5: Commit**

```bash
git add lib/data/kinerja-schemas.ts app/api/kinerja/sumber scripts/test-kinerja-sumber-dinamis.mts
git commit -m "add sumber management API with menu guard"
```

---

### Task 3: Route data memakai daftar DB, bukan default GAJI

**Files:**
- Modify: `app/api/kinerja/rekening/route.ts`, `ssk/route.ts`, `ssk/perubahan/route.ts`, `ssk/versi-list/route.ts`, `realisasi/route.ts`, `realisasi/nomen/route.ts`, `realisasi/tutup-bulan/route.ts`, `realisasi/import/route.ts`, `kelompok-rekening/route.ts`, `kelompok-rekening/[id]/route.ts`, `riwayat-simpan/route.ts`, `reset/route.ts`, `laporan/route.ts`, `master/route.ts`
- Test: `scripts/test-kinerja-sumber-dinamis.mts` (bagian C)

**Interfaces:** perubahan pemakaian helper (tanpa ubah bentuk balasan API):
- `app/api/kinerja/_guard.ts` tambah `export function jawabGalatSumber(err: unknown): NextResponse | null` — `SumberTidakAdaError` → 400 `{ ok:false, code:'SUMBER_TIDAK_ADA', message: 'Sumber <kode> tidak terdaftar.' }`; `SumberNonaktifError` → 400 `{ ok:false, code:'SUMBER_NONAKTIF', message: 'Sumber <kode> sedang nonaktif. Aktifkan dulu di Pengaturan.' }`; galat lain → `null` (dilempar lagi oleh pemanggil).
- GET tanpa `sumber` (HANYA `rekening`, `ssk`, `realisasi`, `realisasi/nomen`, `kelompok-rekening`, `riwayat-simpan`): `q.data.sumber ?? await sumberUtama()`; bila `sumberUtama()` melempar (tidak ada sumber aktif) → `jawabGalatSumber` 400, bukan 500.
- `laporan` tanpa `sumber` TETAP memulangkan `getLaporanSemua(tahun)` (semua sumber aktif); dengan `sumber` → `await sumberAda(sumber)` lalu `getLaporanData` (nonaktif boleh dibaca eksplisit).
- `reset` GET pratinjau dan POST: `sumber` WAJIB (tidak ada default); GET `await sumberAda(sumber.data)`, POST `await sumberAda(sumber)` — nonaktif boleh di-reset. `ssk/versi-list` juga wajib `sumber` eksplisit: `await sumberAda(sumber)`.
- GET baca dengan `sumber` eksplisit (`rekening`, `ssk`, `realisasi`, `realisasi/nomen`, `kelompok-rekening`, `riwayat-simpan`, `master` bila diisi): `await sumberAda(sumber)` — nonaktif boleh dibaca; `SumberTidakAdaError` → 400 `SUMBER_TIDAK_ADA` via `jawabGalatSumber`.
- Handler tulis data (rekening PUT, ssk PUT, ssk/perubahan POST, realisasi PUT, realisasi/nomen PUT, realisasi/tutup-bulan POST, kelompok-rekening POST): `await pastikanSumberAktif(sumber)`; `SumberNonaktifError` → 400 `SUMBER_NONAKTIF` via `jawabGalatSumber`. Tanpa default — body tulis sudah wajib `sumber`.
- `reset POST`: `await sumberAda(sumber)` (BUKAN `pastikanSumberAktif`) — supaya data sumber nonaktif bisa dibersihkan sebelum hapus.
- `realisasi/import` mode `save-map`: `const terdaftar = await sumberTerdaftar();` lalu tolak 400 `SUMBER_TIDAK_ADA` bila ada `pairs[].sumber` di luar daftar (nonaktif masih terdaftar → peta lama tetap bisa disimpan):
  ```ts
  const asing = [...new Set(pairs.map(p => p.sumber))].filter(s => !terdaftar.includes(s));
  if (asing.length > 0) return NextResponse.json({ ok: false, code: 'SUMBER_TIDAK_ADA', message: `Sumber tidak terdaftar: ${asing.join(', ')}` }, { status: 400 });
  ```
- `pendapatan/belanja-auto`: `sumber = 'BLUD'` tetap (kunci semantik, bukan daftar); tambah komentar WHY satu baris.
- `kelompok-rekening/[id]` PUT/DELETE: di dalam `withTransaction` yang sudah ada, setelah baris dikunci `FOR UPDATE`, panggil `await pastikanSumberAktif(String(row.sumber), tx)` di `updateKelompokRekeningRow` dan `deleteKelompokRekeningRow` (SELECT hapus ikut memilih `sumber`); route menangkap `SumberNonaktifError` lewat `jawabGalatSumber` → 400. `POST /api/kinerja/kelompok-rekening` memanggil `pastikanSumberAktif(sumber)` sebelum `createKelompokRekeningRow`.
- `master/route.ts`: `sumber` diisi → `await sumberAda(sumber)` (baca maupun POST entri master, SEBELUM `createMasterRow`, galat lewat `jawabGalatSumber` — master data acuan, sengaja tidak diblokir untuk sumber nonaktif). `master/[id]` PUT/DELETE tetap tanpa guard sumber.

- [ ] **Step 1: Tulis uji gagal (bagian C)**

```ts
const handlerRute = (r: string) => Object.fromEntries(
  potongHandler(tanpaKomentar(fs.readFileSync(`app/api/kinerja/${r}/route.ts`, 'utf8'))).map(h => [h.nama, h.badan]),
)
const bacaRute = (r: string) => tanpaKomentar(fs.readFileSync(`app/api/kinerja/${r}/route.ts`, 'utf8'))
const rute = ['rekening','ssk','ssk/perubahan','ssk/versi-list','realisasi','realisasi/nomen','realisasi/tutup-bulan','kelompok-rekening','riwayat-simpan','reset','laporan','master']
ok('C1 tak ada default GAJI', rute.every(r => !/q\.data\.sumber\s*\?\?\s*'GAJI'/.test(bacaRute(r))))
ok('C2 baca tanpa sumber pakai sumberUtama', ['rekening','ssk','realisasi','realisasi/nomen','kelompok-rekening','riwayat-simpan']
  .every(r => bacaRute(r).includes('q.data.sumber ?? await sumberUtama()')))
ok('C2b laporan tanpa sumber tidak dijadikan satu sumber', bacaRute('laporan').includes('q.data.sumber ?? null')
  && bacaRute('laporan').includes('getLaporanSemua(tahun)'))
ok('C2c baca eksplisit memeriksa sumberAda (nonaktif boleh)',
  ['rekening','ssk','realisasi','realisasi/nomen','kelompok-rekening','riwayat-simpan','laporan','master','ssk/versi-list'].every(r => bacaRute(r).includes('await sumberAda(sumber)')))
ok('C3 tulis data wajib aktif (per handler)',
  [['rekening','PUT'],['ssk','PUT'],['ssk/perubahan','POST'],['realisasi','PUT'],['realisasi/nomen','PUT'],['realisasi/tutup-bulan','POST'],['kelompok-rekening','POST']]
    .every(([r, m]) => handlerRute(r)[m]?.includes('await pastikanSumberAktif(sumber)'))
  && ['PUT','DELETE'].every(m => handlerRute('kelompok-rekening/[id]')[m]?.includes('await pastikanSumberAktif(String(row.sumber))')))
const rReset = bacaRute('reset')
ok('C4 reset boleh nonaktif', rReset.includes('await sumberAda(sumber.data)') && rReset.includes('await sumberAda(sumber)')
  && !rReset.includes('pastikanSumberAktif('))
const imp = bacaRute('realisasi/import')
ok('C5 peta realisasi cek sumber terdaftar', imp.includes('const terdaftar = await sumberTerdaftar();')
  && imp.includes('pairs.map(p => p.sumber)') && imp.includes("code: 'SUMBER_TIDAK_ADA'"))
const guard = tanpaKomentar(fs.readFileSync('app/api/kinerja/_guard.ts', 'utf8'))
ok('C6 jawabGalatSumber memetakan dua galat sumber', guard.includes('export function jawabGalatSumber(err: unknown): NextResponse | null')
  && guard.includes("code: 'SUMBER_TIDAK_ADA'") && guard.includes("code: 'SUMBER_NONAKTIF'"))
```

- [ ] **Step 2: Jalankan, pastikan gagal** — `npx tsx scripts/test-kinerja-sumber-dinamis.mts` → C1 gagal.

- [ ] **Step 3: Implementasikan tiap route** — tambah `jawabGalatSumber` di `app/api/kinerja/_guard.ts` (TIP: `_guard.ts` tidak dipindai sebagai route, aman). Bungkus resolusi sumber dengan `try/catch` yang memanggil `const jawab = jawabGalatSumber(err); if (jawab) return jawab; throw err;`; untuk handler yang sudah punya `try/catch` (reset, rekening, ssk) pasang pemeriksaan sumber DI DALAM `try` yang sama. Pastikan `reset` GET/POST dan `ssk/versi-list` tidak pernah memakai default `sumberUtama()`.

- [ ] **Step 4: Jalankan uji + tsc**

Run: `npx tsx scripts/test-kinerja-sumber-dinamis.mts && npx tsc --noEmit -p tsconfig.json`
Expected: lulus; tsc boleh masih gagal di berkas layar (task berikut) — hanya route yang wajib bersih.

- [ ] **Step 5: Commit**

```bash
git add app/api/kinerja lib/data/kinerja-sumber.ts scripts/test-kinerja-sumber-dinamis.mts
git commit -m "validate sources from database in kinerja routes"
```

---

### Task 4: Server membaca daftar sumber dari DB

**Files:**
- Modify: `lib/data/kinerja.ts`, `lib/data/kinerja-master-ubah.ts`, `lib/data/laporan-drive-kinerja.ts`, `lib/kinerja/muat-rekap.ts`, `app/(dashboard)/kinerja/_types.ts` (`SumberSSK = string`)
- Test: `scripts/test-kinerja-sumber-dinamis.mts` (bagian D)

**Interfaces:**
- `lib/data/kinerja.ts`: hapus deklarasi lokal `SumberSSK`/`SUMBER_LIST`; `export type { SumberSSK } from '@/app/(dashboard)/kinerja/_types'`; impor `daftarSumber` dari `./kinerja-sumber`.
  - `getLaporanSemua(tahun)`: `const kodeAktif = (await daftarSumber()).map(s => s.kode);`; loop `for (const sumber of kodeAktif) { ... }`; `return kodeAktif.map(sumber => { ... });`. Sumber nonaktif tidak pernah masuk hasil (dan tidak ikut total). Bila `kodeAktif` kosong, hasil `[]`.
  - `getKinerjaKpi(tahun)`: hanya sumber aktif di SEMUA agregat. Baris awal fungsi:
    ```ts
    const aktif = await daftarSumber();
    const kodeAktif = aktif.map(s => s.kode);
    const himpunanAktif = new Set(kodeAktif);
    if (kodeAktif.length === 0) return {
      total_pagu: 0, total_ssk_rows: 0, total_rekening: 0, total_real_keuangan: 0,
      sumber_dinolkan: [], pct_serapan: 0, pagu_per_sumber: {}, yatim: yatimKosong(),
    };
    ```
    - `perSumber` disusun dengan `for (const kode of kodeAktif) { const list = kpiVersiBySumber.get(kode); if (!list) continue; const { agregat, dinolkan } = pilihVersiAgregat(list); perSumber.push({ sumber: kode as SumberSSK, pagu: Number(agregat?.pagu ?? 0), rows: Number(agregat?.baris_aktif ?? 0), dinolkan }); }` — sumber nonaktif tidak masuk `total_ssk_rows`/`total_pagu`/`pagu_per_sumber`/`sumber_dinolkan`.
    - `total_rekening`: kueri `SELECT COUNT(*) AS total_rekening FROM kinerja_rekening WHERE tahun = ${tahun} AND sumber IN (${kodeAktif})` — aman karena daftar kosong sudah dipulangkan lebih awal (MySQL menolak `IN ()`).
    - Loop `realDetail`: tambahkan `if (!himpunanAktif.has(String(r.sumber))) continue;` SEBELUM `penyaring.pakai(...)` — realisasi sumber nonaktif tidak ikut `total_real_keuangan` dan tidak dihitung yatim.
  - `getLaporanData(tahun, sumber)` TIDAK berubah: sumber nonaktif tetap bisa dibaca eksplisit.
- `app/(dashboard)/kinerja/_types.ts`: `export type SumberSSK = string`.
- `lib/data/kinerja-master-ubah.ts`: di `kunciTahun`: `const semua = await sumberTerdaftar(tx);` (lewat `tx`, L69-b) lalu `for (const s of semua) await kunciVersiSsk(tx, tahun, s);` dan `for (const s of semua) await acquireBludLock(tx, REALISASI_LOCK_ENTITY, realisasiLockKey(tahun, s));` — urutan tetap, semua `kunciVersiSsk` dulu.
- `lib/kinerja/muat-rekap.ts`: signature `muatBahanRekap(tahun, pilihan, ambil, kodeSumber?: readonly string[])`; `BahanRekap` tambah `daftarSumber: string[]` (kode yang dimuat) dan `jumlahSumber: number`, dan **tetap** mempertahankan `kelompokRekeningNama: string[]` yang sudah ada. Bila `kodeSumber` diisi (Drive file Detail Realisasi satu sumber), pakai daftar itu apa adanya tanpa memanggil `/api/kinerja/sumber`. Bila tidak diisi: `const ds = await ambil('/api/kinerja/sumber');` bila `!ds.ok` → kembalikan bahan kosong `gagal: [{ sumber: '', status: ds.status, message: ds.message }], daftarSumber: [], jumlahSumber: 0, kelompokRekeningNama: [], versiRekap: [], versiLebihBaru: [], dinolkan: [], rows: [], items: []`; bila ok → `daftar = ((ds as { sumber?: { kode?: unknown; aktif?: unknown }[] }).sumber ?? []).filter(s => s.aktif === true && typeof s.kode === 'string').map(s => s.kode as string)`. Loop `daftar.map(async s => ...)` dengan fetch `/api/kinerja/kelompok-rekening?tahun=${tahun}&sumber=${s}` per sumber seperti sekarang (jangan dihapus). Akhir fungsi:
  ```ts
  return {
    ...
    daftarSumber: daftar,
    jumlahSumber: daftar.length,
  };
  ```
  Daftar kosong → bahan kosong dengan `gagal: []`, `jumlahSumber: 0`, `kelompokRekeningNama: []`.
- `lib/data/kinerja-baca.ts` `ambilKinerjaServer`: sebelum `KinerjaQuerySchema.safeParse`, tambah cabang `if (u.pathname === '/api/kinerja/sumber') return { ok: true, sumber: await daftarSumber(true) };` (impor `daftarSumber`). Tanpa ini Drive/`kinerja-rekap-server` gagal 400 karena URL tidak punya `sumber`/`tahun`.
- `lib/data/laporan-drive-kinerja.ts`: `bahan(tahun, pilihan, jejak, kodeSumber?)` meneruskan `kodeSumber` ke `muatBahanRekap(String(tahun), pilihan, ambilKinerjaServer, kodeSumber)`; kunci tembolok ikut daftar (`kodeSumber ? kodeSumber.join(',') : 'aktif'`). `daftar`: `const terdaftar = await sumberTerdaftar();` lalu `for (const s of terdaftar) { ... }` — file sumber nonaktif tetap terdaftar di Drive. `ringkasTahun` yang kini juga membaca `kinerja_kelompok_rekening` per sumber dibiarkan. `gagalSemua`: `if (b.jumlahSumber === 0) return null;` lalu `if (b.gagal.length < b.jumlahSumber) return null;`. `tulis`: sebelum memilih jenis, `const terdaftar = await sumberTerdaftar(); if (!terdaftar.includes(sumber)) throw new Error(...)`; cabang `realisasi` memakai `const bh = await bahan(tahun, 'berlaku', b.jejak, [sumber]);` (sumber nonaktif terdaftar tetap bisa disusun) dan tetap mengambil `kelompokRekening = await getKelompokRekeningRows(String(tahun), sumber)` untuk `buatWorkbookRealisasi`; cabang `rekap`/`rekap-indikator` tetap `bahan(tahun, pilihan, b.jejak)` (hanya aktif).
  - Konsekuensi uji: `scripts/test-drive-laporan.mts` E9 yang mengunci regex `muatBahanRekap\(String\(tahun\), pilihan, ambilKinerjaServer\)` diubah menerima argumen ke-4 opsional (Task 9).

- [ ] **Step 1: Tulis uji gagal (bagian D)**

```ts
const kKinerja = tanpaKomentar(fs.readFileSync('lib/data/kinerja.ts','utf8'))
const kMuat = tanpaKomentar(fs.readFileSync('lib/kinerja/muat-rekap.ts','utf8'))
const kDrive = tanpaKomentar(fs.readFileSync('lib/data/laporan-drive-kinerja.ts','utf8'))
const kUbah = tanpaKomentar(fs.readFileSync('lib/data/kinerja-master-ubah.ts','utf8'))
const kServerBaca = tanpaKomentar(fs.readFileSync('lib/data/kinerja-baca.ts','utf8'))
const fungsi = (src: string, nama: string) => {
  const i = src.indexOf(`export async function ${nama}(`)
  if (i < 0) return ''
  const j = src.indexOf('\nexport ', i + 1)
  return src.slice(i, j < 0 ? src.length : j)
}
ok('D1 kinerja.ts tanpa SUMBER_LIST', !kKinerja.includes('export const SUMBER_LIST'))
const fLap = fungsi(kKinerja, 'getLaporanSemua')
ok('D2 laporan semua hanya sumber aktif', fLap.includes('const kodeAktif = (await daftarSumber()).map(s => s.kode);')
  && fLap.includes('for (const sumber of kodeAktif) {') && fLap.includes('return kodeAktif.map(sumber => {'))
const fKpi = fungsi(kKinerja, 'getKinerjaKpi')
ok('D3 KPI hanya menghitung sumber aktif di semua agregat',
  fKpi.includes('const kodeAktif = aktif.map(s => s.kode);')
  && fKpi.includes('const himpunanAktif = new Set(kodeAktif);')
  && fKpi.includes('if (!himpunanAktif.has(String(r.sumber))) continue;')
  && fKpi.includes('for (const kode of kodeAktif) {')
  && fKpi.includes('AND sumber IN (${kodeAktif})'))
  ok('D3b getKinerjaKpi mengosongkan diri saat tak ada sumber aktif', fKpi.includes('if (kodeAktif.length === 0)'))
ok('D4 drive: daftar file pakai sumber terdaftar, Rekap pakai jumlah aktif',
  kDrive.includes('const terdaftar = await sumberTerdaftar();')
  && kDrive.includes('for (const s of terdaftar) {')
  && kDrive.includes('if (b.gagal.length < b.jumlahSumber) return null;')
  && kDrive.includes('muatBahanRekap(String(tahun), pilihan, ambilKinerjaServer, kodeSumber)'))
ok('D5 master kunci semua terdaftar lewat tx',
  kUbah.includes('const semua = await sumberTerdaftar(tx);')
  && kUbah.includes('for (const s of semua) await kunciVersiSsk(tx, tahun, s);')
  && kUbah.indexOf('for (const s of semua) await kunciVersiSsk(tx, tahun, s);') < kUbah.indexOf('for (const s of semua) await acquireBludLock(tx, REALISASI_LOCK_ENTITY, realisasiLockKey(tahun, s));'))
ok('D6 muat rekap: parameter kode eksplisit + jumlah aktif',
  kMuat.includes('kodeSumber?: readonly string[]')
  && kMuat.includes("const ds = await ambil('/api/kinerja/sumber');")
  && kMuat.includes('filter(s => s.aktif === true && typeof s.kode === 'string')')
  && kMuat.includes('daftarSumber: daftar,') && kMuat.includes('jumlahSumber: daftar.length,')
  && kMuat.includes('kelompokRekeningNama'))
ok('D7 pembaca server mengenali /api/kinerja/sumber sebelum parse kueri',
  kServerBaca.indexOf("u.pathname === '/api/kinerja/sumber'") < kServerBaca.indexOf('KinerjaQuerySchema.safeParse')
  && kServerBaca.includes("if (u.pathname === '/api/kinerja/sumber') return { ok: true, sumber: await daftarSumber(true) };"))
ok('D8 drive memuat satu sumber eksplisit untuk detail realisasi',
  kDrive.includes("const bh = await bahan(tahun, 'berlaku', b.jejak, [sumber]);"))
ok('D9 drive gagalSemua tidak menyala saat daftar sumber aktif kosong', kDrive.includes('if (b.jumlahSumber === 0) return null;'))
```

- [ ] **Step 2: Jalankan, pastikan gagal** — `npx tsx scripts/test-kinerja-sumber-dinamis.mts` → D1 gagal.

- [ ] **Step 3: Implementasikan** — ikuti Interfaces. `muat-rekap.ts` tetap aman-klien (tidak impor DB). Perbarui komentar "8 sumber" yang menyebut jumlah tetap hanya bila keliru. JANGAN menambah kemunculan baru `pilihVersiAgregat(` atau `SUM(CASE WHEN is_nullified = FALSE` di `kinerja.ts` (dihitung persis oleh `test-kinerja-rekap.mts` AD17/AD18). `kinerja-rekap-server.ts` dan `test-drive-laporan.mts` ikut memakai `ambilKinerjaServer`, jadi cabang `/api/kinerja/sumber` wajib ada di commit ini.

- [ ] **Step 4: Jalankan uji**

Run: `npx tsx scripts/test-kinerja-sumber-dinamis.mts`
Expected: lulus bagian A–D.

- [ ] **Step 5: Commit**

```bash
git add lib/data/kinerja.ts lib/data/kinerja-master-ubah.ts lib/data/laporan-drive-kinerja.ts lib/kinerja/muat-rekap.ts app/\(dashboard\)/kinerja/_types.ts scripts/test-kinerja-sumber-dinamis.mts
git commit -m "read source list from database on the server"
```

---

### Task 5: Pembaca impor & tombol unduh ikut daftar sumber

**Files:**
- Modify: `lib/data/kinerja-import-rekening.ts`, `lib/data/kinerja-import-rko.ts`
- Modify: `app/api/kinerja/rekening/import/route.ts`, `app/api/kinerja/ssk/import/route.ts`
- Test: `scripts/test-kinerja-import-rekening.mts`, `scripts/test-kinerja-import-rko.mts`, `scripts/test-format-unduhan-seragam.mts`

**Interfaces:**
- `lib/data/kinerja-import-rekening.ts`: `export function sumberDariNama(teks: string, daftarKode: readonly string[]): string | null`; `export async function parseRekeningImport(buf: Buffer, daftarKode: readonly string[]): Promise<ParseRekeningResult>` (hapus `SUMBER_VALID`; cocokkan dengan batas kata, urut daftar terpanjang dulu agar `PEMBANGUNAN` menang atas `GAJI`/kode yang menjadi bagiannya).
- `lib/data/kinerja-import-rko.ts`: `export function sumberRkoDariNama(teks: string, daftarKode: readonly string[]): string | null`; `export async function parseRkoImport(buf: Buffer, daftarKode: readonly string[], paksa?: PetaRko): Promise<ParseRkoResult>`.
- Route impor: `const daftarKode = await sumberTerdaftar()` (termasuk nonaktif: berkas bernama sumber lama tetap dikenali dan pratinjau `salahTab` tetap membandingkan string).
- `ImportRekeningModal.tsx`, `ImportRkoModal.tsx`, `ImportRealisasiModal.tsx`: **tidak berubah** — nama sumber datang dari `activeSumber` dan kunci `bySumber`; periksa ulang lewat tsc bahwa prop tetap `string`.
- Tombol unduh di `_exports.ts` sudah memakai `params.sumber` string — tidak ada edit; hanya pastikan tidak ada impor `SUMBER_LIST` (dicek di Task 6).

- [ ] **Step 1: Perbarui uji impor menjadi gagal**

Di `test-kinerja-import-rekening.mts` dan `test-kinerja-import-rko.mts`: tambah `const KODE = ['GAJI','BLUD','HARLEP','PROMKES','SARPRAS','OBAT','PEMELIHARAAN','PEMBANGUNAN']`; panggil `parseRekeningImport(buf, KODE)` / `parseRkoImport(buf, KODE, paksa)`; `sumberDariNama('SSK BLUD 2026', KODE) === 'BLUD'`; tambah uji baru: `sumberDariNama('SHEET KEGIATAN_X 2026', [...KODE, 'KEGIATAN_X']) === 'KEGIATAN_X'`. Di `test-format-unduhan-seragam.mts` oper `KODE` yang sama pada kedua pemanggilan.

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `npx tsx scripts/test-kinerja-import-rekening.mts && npx tsx scripts/test-kinerja-import-rko.mts`
Expected: FAIL argumen kedua tidak diterima / "KEGIATAN_X" tidak dikenali.

- [ ] **Step 3: Implementasikan** — ikuti Interfaces, perbarui route impor (jaga urutan pagar yang ada).

- [ ] **Step 4: Jalankan uji**

Run: `npx tsx scripts/test-kinerja-import-rekening.mts && npx tsx scripts/test-kinerja-import-rko.mts && npx tsx scripts/test-format-unduhan-seragam.mts`
Expected: ketiganya lulus.

- [ ] **Step 5: Commit**

```bash
git add lib/data/kinerja-import-rekening.ts lib/data/kinerja-import-rko.ts app/api/kinerja/rekening/import/route.ts app/api/kinerja/ssk/import/route.ts scripts/test-kinerja-import-rekening.mts scripts/test-kinerja-import-rko.mts scripts/test-format-unduhan-seragam.mts
git commit -m "detect import sheet sources from registered list"
```

---

### Task 6: Layar E-Anggaran memakai daftar dinamis

**Files:**
- Create: `app/(dashboard)/kinerja/_components/SumberContext.tsx`
- Modify: `app/(dashboard)/kinerja/_utils.ts`, `kinerja-client.tsx`, `_components/Sidebar.tsx`, `_components/Topbar.tsx`, `_tabs/{Rekening,Ssk,Realisasi,Cetak,Laporan,Dashboard,Pengaturan}Tab.tsx`, `components/kinerja/BerandaCharts.tsx`
- Test: `scripts/test-kinerja-sumber-dinamis.mts` (bagian E)

**Interfaces:**
- `SumberContext.tsx`: `export function KinerjaSumberProvider({ daftar, children }: { daftar: Sumber[]; children: ReactNode })`; `export function useSumberKinerja(): { aktif: Sumber[]; tema: (kode: string) => TemaSumber }` — `aktif = daftar.filter(s => s.aktif)`, `tema(k) => temaSumber(k, daftar)`.
- `kinerja-client.tsx`: state `daftarSumber: Sumber[]` dimuat `fetchJson<unknown>('/api/kinerja/sumber')` dengan try/catch (gagal → daftar kosong, bukan crash); `const aktif = daftarSumber.filter(s => s.aktif)`; `activeSumber`/`realisasiSumber` awal `''`, efek mengisi `aktif[0]?.kode ?? ''` dan memindahkan bila kode aktif sekarang tidak ada di `aktif` (termasuk sesudah sumber dinonaktifkan dari Pengaturan); semua fungsi muat data dijaga `if (!sumber) return`; bungkus isi dengan `KinerjaSumberProvider`; teruskan `daftarSumber` + `onSumberBerubah` (muat ulang daftar) ke `PengaturanTab` (Task 7). Bila `aktif` kosong, tab menampilkan keterangan tanpa sumber (bukan error/loop fetch).
- `_utils.ts`: hapus `SUMBER_LIST` dan `SSK_THEME`; simpan tetap ekspor lain (`MONTHS_KEYS`, `MONTH_SHORT`, `MONTH_LABELS`, `CRR_BULAN_LABELS`, `recalcAllRealisasi`, `emptyMonths`, dil.). Tab memakai `useSumberKinerja()`. `SumberContext.tsx` `'use client'`, mengimpor `temaSumber` dari `lib/kinerja/sumber` (modul murni, bukan server).
- `Topbar.tsx`: `ssk: \`RKO / ${tema(activeSumber).label}\``.
- `Sidebar.tsx`: daftar sumber dari konteks (hanya aktif), warna `tema(s).color`/`grad`.
- `RekeningTab`/`SskTab`/`RealisasiTab`/`LaporanTab`/`CetakTab`/`DashboardTab`/`PengaturanTab`: ganti `SUMBER_LIST` → `aktif.map(s => s.kode)`, `SSK_THEME[x]` → `tema(x)`; state pilihan sumber awal `aktif[0]?.kode ?? ''`; `CetakTab.bundelSumber`/`kelompokRekMap` memakai `aktif` dan membuang kode nonaktif saat daftar berubah; `LaporanTab.laporanSumber` default aktif pertama; `PengaturanTab.sumber` default aktif pertama.
- `BerandaCharts.tsx`: buang `Sumber`/`SUMBER_LIST`/`SUMBER_COLOR`; props `{ tahun, isLight, daftarSumber }` (dari `DashboardTab`, isinya `aktif` sudah tersaring); warna seri target = `temaSumber(k, daftarSumber).color`, real = `#1D9E75` (token action-success); iterasi hanya sumber aktif (tidak ada seri untuk sumber nonaktif).

- [ ] **Step 1: Tulis uji gagal (bagian E)**

```ts
const layar = ['app/(dashboard)/kinerja/kinerja-client.tsx','app/(dashboard)/kinerja/_utils.ts','app/(dashboard)/kinerja/_components/Sidebar.tsx','app/(dashboard)/kinerja/_components/Topbar.tsx','components/kinerja/BerandaCharts.tsx','app/(dashboard)/kinerja/_tabs/CetakTab.tsx','app/(dashboard)/kinerja/_tabs/LaporanTab.tsx','app/(dashboard)/kinerja/_tabs/DashboardTab.tsx','app/(dashboard)/kinerja/_tabs/RealisasiTab.tsx','app/(dashboard)/kinerja/_tabs/SskTab.tsx','app/(dashboard)/kinerja/_tabs/RekeningTab.tsx','app/(dashboard)/kinerja/_tabs/PengaturanTab.tsx']
  .map(f => [f, tanpaKomentar(fs.readFileSync(f,'utf8'))] as const)
ok('E1 tak ada SUMBER_LIST/SSK_THEME', layar.every(([,t]) => !t.includes('SUMBER_LIST') && !t.includes('SSK_THEME')))
ok('E2 tak ada default GAJI di layar', layar.every(([,t]) => !/\?\?\s*['"]GAJI['"]/.test(t)
  && !/\|\|\s*['"]GAJI['"]/.test(t) && !/useState<[^>]*>\(['"]GAJI['"]\)/.test(t)))
ok('E3 klien memuat daftar server', tanpaKomentar(fs.readFileSync('app/(dashboard)/kinerja/kinerja-client.tsx','utf8')).includes("fetchJson<unknown>('/api/kinerja/sumber')"))
ok('E4 konteks menyediakan tema', tanpaKomentar(fs.readFileSync('app/(dashboard)/kinerja/_components/SumberContext.tsx','utf8')).includes('temaSumber(k, daftar)'))
ok('E5 BerandaCharts tanpa palet tetap', !tanpaKomentar(fs.readFileSync('components/kinerja/BerandaCharts.tsx','utf8')).includes('SUMBER_COLOR'))
ok('E6 kinerja-client memindahkan pilihan saat sumber aktif berubah/hilang',
  tanpaKomentar(fs.readFileSync('app/(dashboard)/kinerja/kinerja-client.tsx','utf8')).includes('aktif[0]?.kode ?? \'\''))
ok('E7 CetakTab/LaporanTab/DashboardTab memakai daftar aktif dari konteks',
  ['CetakTab','LaporanTab','DashboardTab'].every(n => tanpaKomentar(fs.readFileSync(`app/(dashboard)/kinerja/_tabs/${n}.tsx`,'utf8')).includes('useSumberKinerja()')))
```

- [ ] **Step 2: Jalankan, pastikan gagal** — `npx tsx scripts/test-kinerja-sumber-dinamis.mts` → E1 gagal.

- [ ] **Step 3: Implementasikan** — ikuti Interfaces. Pindahkan semua nama sumber dari `SUMBER_LIST` ke `aktif`; pemilih sumber hanya menampilkan sumber aktif (data nonaktif tidak lagi muncul di tab, tapi baca eksplisit via API tetap sah). `CetakTab`: `kelompokRekMap` hanya untuk kode `aktif` dan kode nonaktif dibuang saat daftar berubah; `sumberBerdata` dipertahankan sehingga bundel tidak menyertakan sumber kosong. `LaporanTab`: bila pilihan `laporanSumber` tidak ada lagi di `aktif`, pindah ke `aktif[0]?.kode ?? ''`. `DashboardTab`: `kpi.pagu_per_sumber` dan tabel sudah aktif-only dari server; pie/bar hanya dari `aktif`. `PengaturanTab`: select reset hanya `daftarSumber.filter(s => s.aktif)` (bukan semua terdaftar).

- [ ] **Step 4: Jalankan uji + tsc + eslint**

Run: `npx tsx scripts/test-kinerja-sumber-dinamis.mts && npx tsc --noEmit -p tsconfig.json`
Expected: lulus (tsc penuh baru bersih setelah Task 7–9).

- [ ] **Step 5: Commit**

```bash
git add app/\(dashboard\)/kinerja components/kinerja/BerandaCharts.tsx scripts/test-kinerja-sumber-dinamis.mts
git commit -m "drive E-Anggaran screen from dynamic source list"
```

---

### Task 7: Kartu "Sumber E-Anggaran" di Pengaturan

**Files:**
- Create: `components/kinerja/SumberEanggaranCard.tsx`
- Modify: `app/(dashboard)/kinerja/_tabs/PengaturanTab.tsx`
- Test: `scripts/test-kinerja-sumber-dinamis.mts` (bagian F)

**Interfaces:**
- `PengaturanTab` props tambah: `daftarSumber: Sumber[]`, `onSumberBerubah: () => Promise<void> | void` (dari `kinerja-client`). Reset sumber memakai `daftarSumber.filter(s => s.aktif)`.
- `export default function SumberEanggaranCard({ daftar, bolehUbah, onBerubah }: { daftar: Sumber[]; bolehUbah: boolean; onBerubah: () => Promise<void> | void })`:
  - Tabel kolom: Kode, Nama, Warna (kotak + hex), Urut, Status, Aksi.
  - Form tambah/ubah (satu state `mode: 'tambah' | { ubah: Sumber } | null`): Kode (input, `disabled` saat ubah), Nama, Warna (`#RRGGBB`), Urut (angka). Validasi klien memakai `alasanKodeTidakSah`/`alasanWarnaTidakSah` dari `lib/kinerja/sumber` (jangan menyalin regex). Tombol Simpan `PrimaButton variant="primary"`.
  - `POST /api/kinerja/sumber`, `PATCH /api/kinerja/sumber/${encodeURIComponent(kode)}`; aktif/nonaktif lewat PATCH `{ aktif: !s.aktif }`; Hapus `DeleteIcon` dalam `PrimaButton variant="danger"` + `if (!(await confirmDialog({ title: \`Hapus sumber ${kode}?\`, message: 'Hanya bisa dihapus bila belum ada data.', variant: 'danger' }))) return` → `DELETE`; balasan 409 `SUMBER_BERISI` → `toast.error(d.message)`.
  - Semua fetch dibungkus try/catch; semua sukses memanggil `await onBerubah()` lalu `toast.success(...)`. Kontrol tulis `disabled={!bolehUbah}` dengan `data-tooltip` sebabnya.

- [ ] **Step 1: Tulis uji gagal (bagian F)**

```ts
const kartu = tanpaKomentar(readFileSync('components/kinerja/SumberEanggaranCard.tsx','utf8'))
const peng = tanpaKomentar(readFileSync('app/(dashboard)/kinerja/_tabs/PengaturanTab.tsx','utf8'))
ok('F1 kartu ada + primitives', kartu.includes('confirmDialog({') && kartu.includes("variant: 'danger'") && kartu.includes('PrimaButton') && kartu.includes('DeleteIcon') && !/window\.(confirm|alert)/.test(kartu))
ok('F2 endpoint kartu benar', kartu.includes("'/api/kinerja/sumber'") && kartu.includes('/api/kinerja/sumber/${encodeURIComponent(kode)}'))
ok('F3 pesan 409', kartu.includes("case 'SUMBER_BERISI'") || kartu.includes("code === 'SUMBER_BERISI'"))
ok('F4 Pengaturan memasang kartu', peng.includes('<SumberEanggaranCard') && peng.includes('daftarSumber'))
ok('F5 validasi kartu memakai modul murni', kartu.includes('alasanKodeTidakSah') && kartu.includes('alasanWarnaTidakSah'))
ok('F6 kartu memuat ulang daftar sesudah sukses', kartu.includes('await onBerubah()'))
```

- [ ] **Step 2: Jalankan, pastikan gagal** — `npx tsx scripts/test-kinerja-sumber-dinamis.mts` → F1 gagal.

- [ ] **Step 3: Implementasikan** — ikuti Interfaces dan DESIGN-SYSTEM (token `uiTheme(isLight)`, font angka `JetBrains Mono` untuk kode/urut). Kartu tampil di dalam cabang `bolehLihat` yang sudah ada; kontrol tulis `disabled={!bolehUbah}` dengan `data-tooltip` sebabnya.

- [ ] **Step 4: Jalankan uji + eslint**

Run: `npx tsx scripts/test-kinerja-sumber-dinamis.mts && npx eslint "components/kinerja/SumberEanggaranCard.tsx" "app/(dashboard)/kinerja/_tabs/PengaturanTab.tsx" --max-warnings 0`
Expected: lulus, 0 peringatan.

- [ ] **Step 5: Commit**

```bash
git add components/kinerja/SumberEanggaranCard.tsx app/\(dashboard\)/kinerja/_tabs/PengaturanTab.tsx scripts/test-kinerja-sumber-dinamis.mts
git commit -m "add source management card in Pengaturan"
```

---

### Task 8: LKJIP membaca daftar sumber dari server

**Files:**
- Modify: `lib/lkjip/sumber/kinerja-detail.ts`, `kinerja-laporan.ts`, `kinerja-rekap.ts`, `kinerja-kelompok.ts`, `lib/lkjip/sumber/umum.ts`, `app/(dashboard)/lkjip/[id]/SetelanSumber.tsx`
- Modify uji: `scripts/test-lkjip-tabel-tertaut.mts`, `scripts/test-lkjip-pengingat-modul.mts`, `scripts/test-kinerja-kelompok-rekening.mts`

**Interfaces:**
- `lib/lkjip/sumber/umum.ts`: tambah `export async function sumberAktifPertama(ambil: AmbilJson): Promise<string>` — `const d = await ambil('/api/kinerja/sumber')`; bila `!d.ok` lempar `new GagalTarik(pesanDitolak('E-Anggaran', d.status, d.message))`; saring `aktif === true && typeof kode === 'string'`; bila kosong lempar `new GagalTarik('Belum ada sumber aktif di E-Anggaran.')`; pulangkan kode pertama.
- `kinerja-detail.ts`: impor `POLA_KODE_SUMBER` dari `@/lib/kinerja/sumber`; `setelanKinerjaDetail` → `sumber: typeof o.sumber === 'string' && POLA_KODE_SUMBER.test(o.sumber) ? o.sumber : ''`; `tarikKinerjaDetail` bila `s.sumber === ''` memakai `await sumberAktifPertama(ambil)`. Sumber tersimpan yang nonaktif TETAP dipakai eksplisit (tidak disaring daftar aktif); kode yang sudah dihapus → server 400 `SUMBER_TIDAK_ADA` diterjemahkan `pesanDitolak`, bukan 500.
- `kinerja-laporan.ts`: `setelanKinerjaLaporan.sumber` pola sama (`''`); `tarikKinerjaLaporan` tampilan `'bulanan'` memakai `sumberAktifPertama(ambil)` bila kosong; tampilan `'sumber'` memakai urutan balasan `/api/kinerja/laporan?tahun` apa adanya (hapus `SUMBER_LIST.map`; server sudah hanya mengembalikan sumber aktif).
- `kinerja-rekap.ts`, `kinerja-kelompok.ts`: buang `SUMBER_LIST.length`; pakai `bahan.jumlahSumber` dari Task 4; `bahan.kelompokRekeningNama` (filter Kelompok Rekening) tetap dipakai dan otomatis mengikuti sumber aktif:
  ```ts
  if (bahan.jumlahSumber === 0) {
    const g = bahan.gagal[0];
    throw new GagalTarik(g ? pesanDitolak('E-Anggaran', g.status, g.message) : 'Belum ada sumber aktif di E-Anggaran.');
  }
  const gagalSumber = new Set(bahan.gagal.map(g => g.sumber));
  if (gagalSumber.size >= bahan.jumlahSumber) { /* perilaku lama */ }
  ```
- `SetelanSumber.tsx`: state `daftarSumberAktif: string[]` dimuat lewat `fetchJson<unknown>('/api/kinerja/sumber')` dengan try/catch (gagal → `[]`) hanya saat `sumberId` salah satu `kinerja-rekap`/`kinerja-laporan`/`kinerja-detail`; opsi = aktif **plus** nilai `setelan.sumber`/`setelan.fSumber` yang sudah tersimpan walau nonaktif (pola L79d), supaya tabel lama tidak tampil kosong.

- [ ] **Step 1: Perbarui uji LKJIP jadi gagal**

1. `test-lkjip-tabel-tertaut.mts`: ganti impor `SUMBER_LIST` dari `_utils` menjadi `const SUMBER_UJI = [...]` (8 kode) di berkas uji. Tambah cabang `/api/kinerja/sumber` di `ambilTiruan` SEBELUM regex `sumber=` (balas `{ ok: true, sumber: SUMBER_UJI.map((kode, i) => ({ kode, nama: kode, warna: '#2563eb', urut: i + 1, aktif: true })) }`); tambah tiruan `normal` yang menghitung panggilan `/api/kinerja/sumber` (harus sekali per `muatBahanRekap`). Tambah uji: `muatBahanRekap` memanggil `/api/kinerja/sumber` sekali; `tarikKinerjaDetail({ ...sDetail, sumber: '' }, ambil)` memakai sumber aktif pertama; `tarikKinerjaRekap` dengan daftar sumber kosong → `GagalTarik` 'Belum ada sumber aktif di E-Anggaran.'; daftar sumber gagal 403 → pesan akses modul; sumber tersimpan nonaktif (mis. `HARLEP`) tetap dipanggil eksplisit (URL `/api/kinerja/ssk/versi-list?tahun=…&sumber=HARLEP`).
2. `test-lkjip-pengingat-modul.mts`: mock `ambil` harus membalas `/api/kinerja/sumber` dengan daftar aktif (sebelum ini ia membalas `{ ok: true, rows: [] }` → `muatBahanRekap` akan melihat nol sumber aktif).
3. `test-kinerja-kelompok-rekening.mts`: ketiga mock (`ambilDengan`, `ambilBerGrup`, `ambilYatim`) harus membalas `/api/kinerja/sumber` dengan daftar aktif (minimal `GAJI` + sumber lain yang dipakai uji H9/H10) sebelum cabang `/realisasi`; cabang `/kelompok-rekening` yang sudah ada tetap dipertahankan.

- [ ] **Step 2: Jalankan, pastikan gagal** — `npx tsx scripts/test-lkjip-tabel-tertaut.mts` → FAIL impor `SUMBER_LIST`.

- [ ] **Step 3: Implementasikan** — ikuti Interfaces; hapus impor `SUMBER_LIST` di keempat berkas sumber; `SetelanSumber.tsx` pakai `fetchJson` dengan try/catch dan fallback daftar kosong (select tetap menampilkan nilai tersimpan).

- [ ] **Step 4: Jalankan uji**

Run: `npx tsx scripts/test-lkjip-tabel-tertaut.mts && npx tsx scripts/test-lkjip-pengingat-modul.mts && npx tsx scripts/test-kinerja-kelompok-rekening.mts && npx tsc --noEmit -p tsconfig.json`
Expected: lulus; tsc penuh bersih.

- [ ] **Step 5: Commit**

```bash
git add lib/lkjip/sumber app/\(dashboard\)/lkjip/\[id\]/SetelanSumber.tsx scripts/test-lkjip-tabel-tertaut.mts scripts/test-lkjip-pengingat-modul.mts scripts/test-kinerja-kelompok-rekening.mts
git commit -m "load LKJIP kinerja sources from server list"
```

---

### Task 9: Uji regresi, pembersihan, dokumen

**Files:**
- Modify: `scripts/test-kinerja-rekap.mts`, `test-kinerja-kelompok.mts`, `test-kinerja-master-menjalar.mts`, `test-kinerja-rekening-menjalar.mts`
- Modify: `docs/konsep/kinerja/CONCEPT-kinerja-sumber-dinamis.md` (baris status)
- Test: `scripts/test-kinerja-sumber-dinamis.mts` (bagian G)

**Interfaces:** uji lama memakai daftar uji lokal; kutipan statis diperbarui utuh sampai kurung buka (L82c).

- [ ] **Step 1: Perbarui uji lama**

- `test-kinerja-master-menjalar.mts` baris ~212: ganti kutipan menjadi `/for \(const s of semua\) await kunciVersiSsk\(tx, tahun, s\)/` dan pastikan urutan `kunciVersiSsk` < `REALISASI_LOCK_ENTITY` tetap diuji; tambah cek `sumberTerdaftar(tx)`.
- `test-kinerja-rekap.mts`: pertahankan uji `/await muatBahanRekap\(tahun, pilihan, /` + `!/SUMBER_LIST\.map/` di `kinerja-client`; jangan ubah hitungan AD17/AD18 kalau kode `kinerja.ts` tidak menambah `pilihVersiAgregat(`/`SUM(CASE WHEN is_nullified = FALSE`.
- `test-drive-laporan.mts` E9: regex panggilan Rekap di `laporan-drive-kinerja.ts` kini empat argumen opsional — ubah menjadi `/muatBahanRekap\(String\(tahun\), pilihan, ambilKinerjaServer(?:, kodeSumber)?\)/`; tambah uji cabang `/api/kinerja/sumber` di `ambilKinerjaServer` (panggil langsung tanpa DB — hasilnya daftar dari `daftarSumber`; bila DB belum dimigrasi, uji ini ikut gagal, lihat prasyarat di Step 3).
- `test-kinerja-rekening-menjalar.mts` baris 254: `kpi.pagu_per_sumber['OBAT']` bila tsc menolak akses titik; D15 memakai DB sungguhan → **jalankan migrasi 044 dulu** supaya tabel `kinerja_sumber` + seed 8 sumber ada, kalau tidak `getLaporanSemua`/`getKinerjaKpi` gagal membaca daftar sumber.
- `test-kinerja-kelompok.mts`: tidak mengimpor `SUMBER_LIST`; cukup pastikan tidak ada impor tersisa yang menyebutnya.
- `test-pusat-kendali-tahap4.mts`: `HARAP` sudah ditambah di Task 2; jalankan dengan `--env-file=.env.local` karena bagian G memakai MySQL.

- [ ] **Step 2: Tambah uji penutup (bagian G)**

```ts
const g1 = tanpaKomentar(fs.readFileSync('scripts/test-kinerja-master-menjalar.mts','utf8'))
ok('G1 uji kunci semua sumber lewat tx', g1.includes('sumberTerdaftar(tx)') && g1.includes('for (const s of semua) await kunciVersiSsk(tx, tahun, s)'))
const semuaKode = ['app/(dashboard)/kinerja','lib/data','lib/kinerja','lib/lkjip','components/kinerja']
const berkasTersisa = semuaKode.flatMap(d => (fs.readdirSync(d, { recursive: true, withFileTypes: true }) as Array<{ isFile(): boolean; name: string; parentPath?: string }>)
  .filter(e => e.isFile() && /\.(ts|tsx)$/.test(e.name)).map(e => path.join(e.parentPath ?? d, e.name)))
ok('G2 tak ada daftar tetap tersisa (komentar dibuang dulu, L82c)',
  berkasTersisa.every(f => !/SUMBER_LIST|SSK_THEME|SUMBER_VALID/.test(tanpaKomentar(fs.readFileSync(f,'utf8')))))
const skemaK = tanpaKomentar(fs.readFileSync('lib/data/kinerja-schemas.ts','utf8'))
ok('G3 SumberSchema bukan enum dan memakai alasanKodeTidakSah',
  !/export const SumberSchema[^\n]*z\.enum/.test(skemaK) && /export const SumberSchema[^\n]*superRefine\(/.test(skemaK)
  && skemaK.includes('alasanKodeTidakSah('))
```

- [ ] **Step 3: Jalankan semua uji terjangkau**

Prasyarat: jalankan `docs/migrations/migration-044-kinerja-sumber-dinamis.sql` di DB pengembangan (tabel `kinerja_sumber` + seed 8 sumber + 11 kolom `VARCHAR(30)`) sebelum uji yang menyentuh DB.

Run:
```bash
npx tsc --noEmit -p tsconfig.json
npx tsx scripts/test-kinerja-sumber-dinamis.mts
npx tsx scripts/test-kinerja-rekap.mts
npx tsx scripts/test-kinerja-kelompok.mts
npx tsx scripts/test-kinerja-master-menjalar.mts
npx tsx --env-file=.env.local scripts/test-kinerja-rekening-menjalar.mts
npx tsx scripts/test-kinerja-import-rekening.mts
npx tsx scripts/test-kinerja-import-rko.mts
npx tsx scripts/test-lkjip-tabel-tertaut.mts
npx tsx scripts/test-lkjip-pengingat-modul.mts
npx tsx scripts/test-kinerja-kelompok-rekening.mts
npx tsx --env-file=.env.local scripts/test-pusat-kendali-tahap4.mts
npx tsx --env-file=.env.local scripts/test-drive-laporan.mts
npx tsx scripts/test-format-unduhan-seragam.mts
npm run check:killswitch && node scripts/cek-urutan-penjaga.mjs && npm run check:sql && npm run check:tanggal && npm run check:tokens && npm run check:tooltip && npm run check:pdf
git diff --check
```
Expected: semua lulus, 0 peringatan.

- [ ] **Step 4: ESLint semua berkas tersentuh**

Run: `npx eslint "<daftar berkas .ts/.tsx yang diubah di Task 1–8>" --max-warnings 0`
Expected: 0 peringatan.

- [ ] **Step 5: Perbarui status konsep & commit**

Ubah baris status konsep menjadi `Status: **DIEKSEKUSI (tanggal)** — mengacu rencana …`. Commit seluruh perubahan yang belum ter-commit; jangan push tanpa permintaan.

```bash
git add scripts/test-kinerja-rekap.mts scripts/test-kinerja-kelompok.mts scripts/test-kinerja-master-menjalar.mts scripts/test-kinerja-rekening-menjalar.mts scripts/test-drive-laporan.mts scripts/test-kinerja-sumber-dinamis.mts docs/konsep/kinerja/CONCEPT-kinerja-sumber-dinamis.md
git commit -m "update regression tests for dynamic E-Anggaran sources"
```
