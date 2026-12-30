# Cek Isian IKI vs Renaksi 2027 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bandingkan seluruh kartu IKI tahun berjalan dengan Renaksi tahun yang sama secara bertingkat (pucuk Direktur → atasan → bawahan), tampilkan dua tampilan UI (laporan penuh dan modal per dokumen), tawarkan pemilih baris Renaksi manual untuk kartu yang tidak ketemu/ambigu, izinkan Admin membatalkan final, dan ikutkan varian CUSTOM lewat peran kolom beserta tautan `renaksi_id` per baris.

**Architecture:** Inti aturan ada di modul murni `lib/iki/pasangkan-renaksi.ts` (pencocokan bertingkat, perbandingan kolom, validasi pilihan manual) dan `lib/iki/cek-renaksi.ts` (susun laporan + terapkan perubahan pada `rhk` atau `tabel_custom`). Server memakai satu pintu tulis yang sudah ada, `saveDokumen` (CAS versi, tolak FINAL, audit di route), lewat `lib/data/iki-cek-renaksi.ts`. Dua route tipis: `GET /api/iki/cek-renaksi` dan `POST /api/iki/cek-renaksi/terapkan`. UI satu panel dengan sakelar `Laporan | Per dokumen` di beranda IKI. Varian CUSTOM menyimpan `renaksi_id` per baris di properti sel anchor `rid` pada `tabel_custom` (JSON, nol migrasi).

**Tech Stack:** Next.js 16, React 19, TypeScript, MySQL 8.4 (mysql2), Zod, uji `npx tsx scripts/*.mts`.

**Spec:** `docs/konsep/iki/CONCEPT-iki-cek-renaksi.md` (§8 keputusan pemilik 2026-12-30). Mockup acuan: `docs/konsep/iki/mockup-cek-renaksi-1.html`, `docs/konsep/iki/mockup-cek-renaksi-2.html`.

## Global Constraints

- Bahasa UI Indonesia; nama fungsi/variabel menjelaskan diri; komentar hanya WHY.
- Semua UI ikut `docs/design/DESIGN-SYSTEM.md`: font Inter + JetBrains Mono, token warna yang ada, radius 6/10/14, `PrimaButton` untuk CTA utama, `confirmDialog()` untuk konfirmasi, `toast` sonner, ikon `lucide-react`; tanpa hex baru, tanpa `window.confirm/alert`, tanpa `title=` native, tanpa ikon CDN. Jalankan `npm run check:tokens` dan `npm run check:tooltip` sebelum selesai.
- Urutan pagar route tulis: `guard()` → `tolakKecualiEdit(session, 'dokumen')` → `ikiRateLimit(...)` → baru baca body/query. Route baca: `guard()` → `ikiRateLimit(...)` → validasi query `TahunSchema`. Tidak ada endpoint GET yang menulis data.
- Satu pintu tulis: route terapkan TIDAK menulis SQL sendiri; selalu lewat `saveDokumen` (L78). Multi-statement sudah dibungkus `withTransaction` di sana. Tidak menambah migrasi/tabel/kolom DB.
- Angka kunci versi selalu segar dari server (L75/L77): route membaca versi dokumen terbaru; `expected_version` dari klien hanya pembanding untuk deteksi layar basi, nilai yang dipakai `saveDokumen` adalah versi segar hasil baca server. Perubahan bersamaan ditolak CAS `saveDokumen` → 409.
- Teks/nilai target dari klien tidak pernah dipercaya: klien hanya mengirim `{ tahun, dokumen: [{ dokumen_id, expected_version, pilihan: [{ index, aksi, renaksi_id? }] }] }`. Isi kolom hasil timpa selalu dihitung ulang dari Renaksi server.
- `renaksi_id` manual hanya sah bila ada di Renaksi tahun dokumen dan lolos aturan tingkat `sahPilihanManual`; `saveDokumen` tetap memeriksa keberadaan id Renaksi. Tahun Renaksi dicek eksplisit (`rencana_aksi.tahun = dokumen.tahun`).
- FINAL tidak pernah ditulis; `saveDokumen` menolak `IkiFinalError`. Tombol **Batalkan final** hanya tampil untuk `bolehBatalkanFinal(role)` dan memakai route yang sudah ada `DELETE /api/iki/[id]/finalize` (tanpa perubahan server).
- Audit: setiap dokumen yang berhasil disimpan menulis `IKI_UPDATE` dengan detail `Cek Renaksi <tahun>: dokumen #<id>, <n> disamakan, <m> ditautkan`; tanpa isi teks lengkap. Batalkan final tetap memakai audit `IKI_UNFINALIZE` yang sudah ada.
- Varian CUSTOM: hanya kolom bertanda peran yang dibaca/dibandingkan/ditimpa (`itemDariTabel`). Kunci sel baru `rid` WAJIB didaftarkan di `TabelCell`, `normalizeCell`, dan `buatCellSchema` agar tidak dibuang Zod (LKJIP tidak berubah perilaku). `rid` tidak ikut tercetak (PDF/Excel) dan dibersihkan saat menyalin templat/pola impor.
- Cakupan yang sengaja TIDAK diubah di rencana ini: `app/api/iki/import-renaksi/route.ts` dan `lib/iki/cocokkan-impor.ts` (impor Excel tahap 1 tetap memakai pencocokan teks lama; menyusul memakai inti yang sama), `bandingKartuRenaksi` tetap dipakai editor (hanya pembanding kolomnya diekstrak ke fungsi bersama), `app/api/iki/[id]/finalize/route.ts`, dan skema MySQL (nol migrasi).
- Setiap tugas berakhir dengan uji fokus lulus lalu commit sendiri; footer commit ikut aturan proyek. Jangan push.

## Review Focus

1. Dua kartu dalam satu dokumen menunjuk baris Renaksi yang sama (RHK + indikator kembar) → keduanya `ambigu`, tidak ada yang ditautkan otomatis dan pemilih tidak boleh menautkan baris yang sama dua kali (Task 1 A6, Task 2 B5).
2. CUSTOM menurun 4 baris dengan sel tergabung: samakan hanya mengubah sel blok baris itu, gabungan/format tetap, dan `rid` ikut pindah saat baris disisip/dihapus (Task 3 C5/C6, Task 5 E6).
3. Renaksi tahun tujuan belum ada/kosong saat salin lintas tahun → dokumen tetap tersalin dengan `renaksi_id` NULL, tanpa error (Task 4 D3).
4. Versi dokumen berubah atau dokumen difinalisasi antara laporan dibuka dan diterapkan → 409/terkunci untuk dokumen itu, dokumen lain tetap diproses, tidak ada yang ditimpa paksa (Task 5 E4/E5, Task 7/8 UI memuat ulang laporan).
5. CUSTOM tanpa kolom peran wajib ditandai → status `peran_belum_ditandai`, tabel tidak berubah dan tidak crash (Task 3 C4, Task 5 E6).

---

## Aturan pemasangan CUSTOM lewat peran kolom

1. **Peran wajib**: dokumen CUSTOM ikut dicek hanya bila kolom **RHK** (`peran.rhk`) dan **Indikator** (`peran.indikator`) sudah ditandai. Bila salah satu belum ditandai: `customLengkap = false`, semua kartu berstatus `peran_belum_ditandai`, tidak ada pencocokan, penimpaan, atau penulisan `rid`.
2. **Kartu CUSTOM** = satu butir `itemDariTabel` (`lib/iki/peran.ts`): mendatar = satu baris badan per butir; menurun = satu blok 4 baris per butir. `indeks` = urutan butir (0-based); `baris_tabel` = `item.baris` (baris fisik 1-based tempat blok mulai); `kode = 'B' + baris_tabel`.
3. **Hierarki CUSTOM**: nilai `rhk_intervensi` dibaca dari kolom peran `rhk_intervensi` (bila kolom tidak ditandai → string kosong). Nilai ini dipakai sama seperti STANDAR/DIREKTUR: pemasangan non-pucuk mencocokkannya ke RHK kartu dokumen induk (`induk_id = atasan_dokumen_id`). Pucuk CUSTOM = `atasan_dokumen_id == null` dan `tabel_custom.ttd === 'DIREKTUR'` (bentuk "Seperti DIREKTUR"), atau kolom `rhk_intervensi` tidak ditandai dan dokumen tidak punya atasan. CUSTOM non-pucuk tanpa `rhk_intervensi` yang cocok atau tanpa dokumen induk → `tingkat_belum_pasti`.
4. **Kolom yang dibandingkan/ditimpa** hanya peran yang ditandai: `rhk` ↔ `RenaksiImportRow.rhk` (Sasaran/Outcome), `indikator`, `cara_hitung` (atau `aspek` dibaca lewat `caraDariAspek`), `target_tahunan`, dan TW (`tw1..tw4` mendatar atau `triwulan` + `target_tw` menurun). `rhk_intervensi` hanya kunci tingkat, tidak ditimpa. `punya.cara/target/tw` menandai peran yang tersedia; kolom dengan `punya=false` tidak dibandingkan dan tidak ditulis.
5. **Sel anchor `rid`**: selalu sel kiri-atas kolom peran `rhk` pada blok butir itu (bila tergabung tegak, `rid` di sel pemilik gabungan). `rid = renaksi_id` adalah tautan baris CUSTOM — padanan `iki_rhk.renaksi_id`. `itemDariTabel` membaca `rid` dari sel itu; `samakanBarisTabel`/`tautkanBarisTabel` menulis/menghapus `rid` di sel itu. Tanpa kolom `rhk` (peran wajib tidak ada) berarti tanpa anchor dan dokumen tidak dicek (aturan 1).
6. **Menulis nilai**: `samakanBarisTabel` menulis sel kolom peran dari baris Renaksi (`rhk`, `indikator`, `cara`, `target_tahunan`, target TW per baris TW/blok); tidak mengubah gabungan, format, atau sel kolom lain. `tautkanBarisTabel` hanya menulis `rid` tanpa mengubah teks. Keduanya mengembalikan `BentukTabel` baru (tidak memutasi input).
7. **Tautan tetap melekat saat teks disunting**: `rid` ikut sel saat baris disisip/dihapus/dipindah (baris tabel bergeser sebagai larik sel). Bila teks sel diubah manual, `rid` tetap → kartu berstatus `beda` (bukan lepas tautan). Bila baris Renaksi yang dirujuk sudah tidak ada di tahun itu, `rid` basi → kartu `tidak_ketemu` dan baris dianggap tidak dimiliki (boleh dipilih ulang).
8. **Bersih**: `rid` dibuang saat menyalin templat (`bentukTemplat`) dan sebagai pola impor (`formatSaja`), tidak ditulis ke PDF/Excel, dan didaftarkan di `TabelCell`/`normalizeCell`/`buatCellSchema` agar bertahan lewat Zod.

## Pemilik baris Renaksi (satu baris = satu kartu)

Setiap baris Renaksi tahun itu punya **paling banyak satu pemilik** — satu kartu IKI `(dokumen_id, indeks)` dari dokumen mana pun. Pemilik dihitung sekali di `petaPemakaianBaris` dan dipakai oleh laporan, pemilih manual, auto-link salin, dan terapkan:

| Urutan | Sumber pemilik | Aturan |
|---|---|---|
| 1 | **Tautan yang sudah ada** (`iki_rhk.renaksi_id` / `rid` sel anchor CUSTOM) yang menunjuk baris sah tahun itu | Pemilik pertama, `asal: 'tertaut'`. Dua kartu yang sudah tertaut ke baris yang sama = **konflik** (`ambigu` untuk keduanya); baris tidak boleh dipilih manual dan tidak ditimpa otomatis. `rid`/`renaksi_id` basi (baris tak ada di tahun itu) bukan pemilik. |
| 2 | **Pasangan otomatis non-pucuk**, urut pohon dari dangkal ke dalam | Calon = turunan baris milik dokumen induk (bukan baris induk sendiri); baris yang sudah dimiliki kartu lain (termasuk baris tautan lama) dikecualikan. Pasangan teks tunggal → `asal: 'otomatis'`. Dua kartu berebut baris sama → keduanya `ambigu`, baris tidak dimiliki. |
| 3 | **Pasangan otomatis pucuk (DIREKTUR/CUSTOM DIREKTUR)** | Calon = baris yang **bukan** milik dokumen non-pucuk dan **bukan turunan** baris milik non-pucuk (jadi baris di bawah Wadir/Kabid tidak bisa diambil Direktur), serta bukan baris yang sudah dimiliki kartu pucuk lain. Pasangan teks tunggal → `asal: 'otomatis'`; dua kartu pucuk berebut → `ambigu`. |
| 4 | **Pilihan manual** saat terapkan | `sahPilihanManual` benar hanya bila baris ada di `calon` kartu, bukan baris induk sendiri, dan **belum dimiliki kartu lain/dokumen lain** (termasuk tautan lama, pasangan otomatis, `rid` CUSTOM, dan pilihan kartu lain dalam permintaan yang sama). Satu baris yang dipilih dua kartu dalam satu permintaan → `PilihanTidakSahError`, tidak ada yang ditulis. |

`calon` UI boleh memuat semua baris yang sah tingkatnya, dengan penanda `terpakai` untuk baris yang sudah dimiliki; server tetap menolak baris terpakai. Pemilih manual CUSTOM memakai `indeks` = urutan butir dan menulis `rid` ke sel anchor kolom `rhk` baris itu; sesudah diterapkan, `itemDariTabel` membaca `rid` itu sehingga baris langsung tercatat dimiliki (kartu lain tidak bisa memilihnya).

---

## Peta berkas

| Berkas | Peran |
|---|---|
| `lib/iki/pasangkan-renaksi.ts` (baru, MURNI) | `KartuCek`, `DokCek`, `PasanganKartu`, `PetaPemakaian`, `kunciBarisRenaksi`, `bandingKartu`, `petaPemakaianBaris`, `pasangkanSemua`, `sahPilihanManual`, mapping `itemDariTabel` → `KartuCek` |
| `lib/iki/cek-renaksi.ts` (baru, MURNI) | `susunLaporanCek`, `terapkanStandar`, `terapkanCustom`, tipe `LaporanCek`, `PilihanKartu`, `RenaksiRingkas` |
| `lib/lkjip/tabel.ts`, `lib/lkjip/schemas.ts` | `TabelCell.rid?: number`, baca/pertahankan di `normalizeCell`, terdaftar di `buatCellSchema` |
| `lib/iki/peran.ts`, `lib/iki/custom.ts` | `ItemTabel.renaksi_id`, `samakanBarisTabel`, `tautkanBarisTabel`, kolom anchor; `formatSaja`/`bentukTemplat` membersihkan `rid` |
| `app/(dashboard)/iki/_lib/banding-renaksi.ts` | memakai pembanding kolom bersama dari `pasangkan-renaksi.ts` |
| `lib/data/iki.ts` | `duplicateDokumen` menautkan salinan lintas tahun (STANDAR/DIREKTUR/CUSTOM) lewat inti murni |
| `lib/data/iki-cek-renaksi.ts` (baru, server) | `bacaDokCekTahun`, `muatLaporanCek`, `terapkanCek`, `inputSimpanDari` |
| `lib/data/iki-schemas.ts` | `CekRenaksiQuerySchema`, `PilihanCekSchema`, `TerapkanCekSchema` |
| `app/api/iki/cek-renaksi/route.ts` (baru) | `GET` laporan |
| `app/api/iki/cek-renaksi/terapkan/route.ts` (baru) | `POST` terapkan + audit `IKI_UPDATE` |
| `app/(dashboard)/iki/CekRenaksiPanel.tsx` (baru, client) | panel + sakelar `Laporan \| Per dokumen`, fetch, reload, tombol batalkan final |
| `app/(dashboard)/iki/_components/CekRenaksiLaporan.tsx` (baru) | Opsi 1 laporan penuh |
| `app/(dashboard)/iki/_components/CekRenaksiPerDokumen.tsx` (baru) | Opsi 2 modal per dokumen |
| `app/(dashboard)/iki/_components/PilihBarisRenaksi.tsx` (baru) | dialog pemilih baris Renaksi manual (dipakai kedua opsi) |
| `app/(dashboard)/iki/iki-client.tsx` | tombol `Cek isian vs Renaksi {tahun}` + pasang panel |
| `app/globals.css` | kelas `.iki-cek-*` dari token yang ada |
| `scripts/test-iki-cek-renaksi.mts` (baru) | seluruh uji murni + statis route + kotak pasir MySQL 2099 |

---

### Task 1: Modul murni pemasangan bertingkat & pembanding

**Files:**
- Create: `lib/iki/pasangkan-renaksi.ts`
- Modify: `app/(dashboard)/iki/_lib/banding-renaksi.ts`
- Test: `scripts/test-iki-cek-renaksi.mts` (bagian A)

**Interfaces:**
- `lib/iki/pasangkan-renaksi.ts`:
  - `export type VarianCek = 'STANDAR' | 'DIREKTUR' | 'CUSTOM';`
  - `export type StatusKartu = 'cocok' | 'beda' | 'belum_tertaut' | 'tidak_ketemu' | 'ambigu' | 'tingkat_belum_pasti' | 'peran_belum_ditandai';`
  - `export interface KartuCek { indeks: number; kode: string; no_urut: number; baris_tabel: number | null; rhk_intervensi: string; rhk: string; indikator: string; cara: string; target_tahunan: string; tw: [string, string, string, string]; renaksi_id: number | null; punya: { cara: boolean; target: boolean; tw: boolean }; }`
  - `export interface DokCek { id: number; tahun: string; varian: VarianCek; status: 'DRAFT' | 'FINAL'; pucuk: boolean; kedalaman: number; induk_id: number | null; customLengkap: boolean; kartu: readonly KartuCek[]; }`
  - `export interface BarisBanding { label: string; kartu: string; renaksi: string; beda: boolean; }`
  - `export interface PasanganKartu { kartu: KartuCek; status: StatusKartu; renaksi_id: number | null; calon: number[]; kolom: BarisBanding[]; }`
  - `export interface PemakaiBaris { dokumen_id: number; indeks: number; kode: string; asal: 'tertaut' | 'otomatis' | 'pilihan'; }`
  - `export interface PetaPemakaian { pemilik: Map<number, PemakaiBaris>; konflik: Set<number>; milikNonPucuk: Set<number>; }` — `milikNonPucuk` = semua baris milik dokumen non-pucuk beserta turunannya (dipakai menyaring calon pucuk).
  - `export interface HasilPasang { pasangan: Map<number, PasanganKartu[]>; pemakaian: PetaPemakaian; }`
  - `export interface PilihanManual { dokumen_id: number; indeks: number; renaksi_id: number; }`
  - `export function kunciBarisRenaksi(rhk: string, indikator: string): string` — gabungan `kunciNamaRenaksi(rhk)` + `rapikanIndikator(indikator).toLowerCase()`, dipisah `|`.
  - `export function bandingIsiKartu(kartu: Pick<KartuCek,'rhk'|'indikator'|'cara'|'target_tahunan'|'tw'|'punya'>, src: RenaksiImportRow): BarisBanding[]` — label: `RHK`, `Indikator`, `Cara hitung`, `Target tahunan`, `Target TW I..IV`; `punya.* === false` melewati kolom itu.
  - `export function bandingKartu(kartu: KartuCek, src: RenaksiImportRow): BarisBanding[]` — alias pembungkus `bandingIsiKartu` untuk 5 kolom isi.
  - `export function petaPemakaianBaris(semuaDok: readonly DokCek[], renaksi: readonly RenaksiImportRow[], pilihanTambahan?: readonly PilihanManual[]): PetaPemakaian` — menyusun pemilik baris dengan urutan aturan pada bagian “Pemilik baris Renaksi”: tautan lama sah (termasuk `rid` CUSTOM) → pasangan non-pucuk → pasangan pucuk → `pilihanTambahan`; konflik tautan lama menandai `konflik` dan tidak ada yang menimpa.
  - `export function pasangkanSemua(semuaDok: readonly DokCek[], renaksi: readonly RenaksiImportRow[], pilihanTambahan?: readonly PilihanManual[]): HasilPasang` — memakai `petaPemakaianBaris`; pucuk = `dok.pucuk` atau CUSTOM `ttd === 'DIREKTUR'` tanpa atasan; non-pucuk memakai `rhk_intervensi` dicocokkan ke RHK kartu dokumen induk, calon = turunan baris induk (rantai `induk_indikator_id`; data lama `induk_indikator_id` NULL memakai `parent`/`sasaran_induk`) dan bukan baris induk itu sendiri; calon pucuk = baris yang bukan bagian `milikNonPucuk`; pasangan teks tunggal saja; status `cocok`/`belum_tertaut`/`beda` dari baris pemilik yang ada, `ambigu` bila kandidat > 1 atau baris `konflik`, `tidak_ketemu` bila 0, `tingkat_belum_pasti` bila induk belum tertaut/tidak cocok; `calon` tiap kartu memuat baris sah tingkatnya (termasuk yang sudah dimiliki — UI menandai terpakai; server tetap menolak lewat `sahPilihanManual`).
  - `export function sahPilihanManual(semuaDok: readonly DokCek[], dokumenId: number, indeksKartu: number, renaksiId: number, renaksi: readonly RenaksiImportRow[], pilihanTambahan?: readonly PilihanManual[]): boolean` — benar hanya bila baris ada di `calon` kartu itu, bukan baris induk sendiri, dan belum dimiliki kartu lain/dokumen lain (tautan lama, `rid` CUSTOM, pasangan otomatis, atau pilihan lain di `pilihanTambahan`); pilihan kartu ini sendiri untuk baris yang sama tidak menghitung bentrok.
  - `export function kartuCekDariRhk(rhk: readonly IkiRhk[]): KartuCek[]` — `indeks = i`, `kode = 'K' + (i + 1)`, `punya` semua `true`, `cara = aspek_b`, `tw = triwulan.map(t => t.target_tw)`.
  - `export function kartuCekDariTabel(t: BentukBerperan): { kartu: KartuCek[]; lengkap: boolean }` — memakai `itemDariTabel`; `lengkap = peran.rhk !== undefined && peran.indikator !== undefined` (peran wajib aturan 1); `indeks = urutan butir`, `kode = 'B' + item.baris`, `baris_tabel = item.baris`, `renaksi_id = item.renaksi_id` (dibaca dari sel anchor kolom `rhk`), `punya.cara = peran.cara_hitung !== undefined || peran.aspek !== undefined`, `punya.target = peran.target_tahunan !== undefined`, `punya.tw = peran.target_tw !== undefined || peran.tw1 !== undefined`, `rhk_intervensi` dari peran `rhk_intervensi` atau `''`; `lengkap = false` → semua kartu `peran_belum_ditandai` dan tidak ada pasangan.
- `app/(dashboard)/iki/_lib/banding-renaksi.ts`: `bandingKartuRenaksi` tetap mengekspor bentuk `HasilBandingKartu` yang sama, tetapi daftar kolomnya diambil dari `bandingIsiKartu` (label lama `'RHK'`, `'Indikator'`, `'Cara hitung'`, `'Target tahunan'`, `'Target TW I..IV'`).

- [ ] **Step 1: Tulis uji gagal bagian A**

```ts
// scripts/test-iki-cek-renaksi.mts
import {
  kunciBarisRenaksi, bandingKartu, pasangkanSemua, sahPilihanManual,
  type DokCek, type KartuCek,
} from '../lib/iki/pasangkan-renaksi';
import type { RenaksiImportRow } from '../app/(dashboard)/iki/_lib/types';
let gagal = 0;
const ok = (nama: string, syarat: boolean, info = '') => { if (!syarat) { gagal++; console.log('GAGAL', nama, info); } };
const K = (over: Partial<KartuCek>): KartuCek => ({
  indeks: 0, kode: 'K1', no_urut: 1, baris_tabel: null, rhk_intervensi: '', rhk: '', indikator: '',
  cara: 'Akumulatif', target_tahunan: '', tw: ['', '', '', ''], renaksi_id: null,
  punya: { cara: true, target: true, tw: true }, ...over,
});
const R = (over: Partial<RenaksiImportRow>): RenaksiImportRow => ({
  renaksi_id: 1, induk_indikator_id: null, level: 'program', sasaran_induk: '', rhk: '', nama: '',
  parent: '', indikator: '', jenis: 'Akumulatif', target_tahunan: '', target_tw: ['', '', '', ''], ...over,
});
const D = (over: Partial<DokCek>): DokCek => ({
  id: 1, tahun: '2027', varian: 'STANDAR', status: 'DRAFT', pucuk: false, kedalaman: 1,
  induk_id: null, customLengkap: true, kartu: [], ...over,
});
// ... uji A1..A10:
// A1 pucuk DIREKTUR tanpa rhk_intervensi memasangkan pasangan tunggal di baris 'program';
//    baris turunan yang sudah jadi milik dokumen non-pucuk (termasuk turunan baris miliknya) tidak dipilih.
// A2 atasan menengah: rhk_intervensi = RHK dokumen induk; calon turunan baris induk; baris induk sendiri ditolak.
// A3 bawahan: baris ber-RHK sama dengan RHK atasan ditolak sebagai pasangan kartu bawahan.
// A4 dokumen induk belum punya pasangan / rhk_intervensi tidak cocok RHK induk → tingkat_belum_pasti, renaksi_id null.
// A5 dua baris kembar → ambigu; nol → tidak_ketemu; kemiripan teks tidak pernah menautkan.
// A6 dua kartu dokumen sama yang cocok baris sama → keduanya ambigu; satu baris hanya untuk satu kartu.
// A7 kartu sudah tertaut renaksi_id tahun itu → banding (cocok/beda/belum_tertaut); id hilang → tidak_ketemu
//    dan baris lama tidak lagi dimiliki (boleh dipilih ulang).
// A8 sahPilihanManual: terima baris bebas di calon; tolak baris induk sendiri; tolak baris yang sudah dimiliki
//    kartu lain lewat tautan lama/rid CUSTOM/pasangan otomatis; tolak baris milik dokumen lain;
//    tolak baris yang dipilih dua kartu dalam pilihanTambahan; pilihan sendiri untuk baris yang sama tidak bentrok.
// A9 bandingKartu: beda RHK/indikator/cara/target tahunan/TW I–IV; urutan & label tepat; punya.tw=false melewati TW.
// A10 CUSTOM: lengkap=false → semua kartu peran_belum_ditandai; peran rhk/indikator ada tanpa peran TW → TW tidak dibandingkan.
// A11 pemilik pucuk: dokumen non-pucuk (Wadir) mengklaim baris X otomatis → calon pucuk tidak memuat X beserta turunannya;
//     Direktur dengan teks sama tidak mendapat X (tidak_ketemu/ambigu sesuai sisa kandidat), dan petaPemakaian mencatat pemilik X.
// A12 tautan lama menang: kartu tertaut ke X dimiliki X; kartu lain tidak bisa klaim otomatis maupun manual;
//     dua tautan lama ke X → konflik, keduanya ambigu, X tidak bisa dipilih manual.
ok('A1 kunci baris', kunciBarisRenaksi(' Meningkatnya  Mutu ', 'Jumlah (1) tindakan') === kunciBarisRenaksi('meningkatnya mutu', 'Jumlah tindakan'));
// ... panggilan uji diisi lengkap saat implementasi
if (gagal) process.exit(1);
console.log('OK test-iki-cek-renaksi (A)');
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `npx tsx scripts/test-iki-cek-renaksi.mts`
Expected: FAIL `Cannot find module '../lib/iki/pasangkan-renaksi'`.

- [ ] **Step 3: Implementasikan `lib/iki/pasangkan-renaksi.ts` dan ubah `banding-renaksi.ts`**

Aturan pasangan persis §3 konsep dan bagian “Pemilik baris Renaksi”: kunci teks `kunciBarisRenaksi`, hanya pasangan tunggal, tidak pernah menebak dari kemiripan; pucuk = `dok.pucuk` atau CUSTOM `ttd === 'DIREKTUR'` tanpa atasan; `calon` tiap kartu memuat baris yang sah tingkatnya (untuk pemilih manual) — termasuk yang sudah dimiliki agar UI bisa menandai terpakai, tetapi `sahPilihanManual` menolak yang sudah dimiliki; `status` diturunkan: `peran_belum_ditandai` bila `!dok.customLengkap`, `tingkat_belum_pasti` bila induk tidak diketahui untuk non-pucuk, `ambigu` bila kandidat teks > 1 atau baris `konflik`, `tidak_ketemu` bila 0, `belum_tertaut`/`cocok`/`beda` dari `bandingIsiKartu` untuk pasangan yang ada. `petaPemakaianBaris` menjalankan urutan pemilik: tautan lama sah → non-pucuk → pucuk → `pilihanTambahan`; pemilik non-pucuk menambah baris itu beserta seluruh turunannya ke `milikNonPucuk`. `bandingIsiKartu` memakai aturan sama dengan `bandingKartuRenaksi` (`rapikanIndikator`, `kunciNamaRenaksi`, rapat spasi).

- [ ] **Step 4: Jalankan uji + suite lama**

Run: `npx tsx scripts/test-iki-cek-renaksi.mts && npx tsx scripts/test-iki-banding-renaksi.mts`
Expected: kedua lulus.

- [ ] **Step 5: Commit**

```bash
git add lib/iki/pasangkan-renaksi.ts app/\(dashboard\)/iki/_lib/banding-renaksi.ts scripts/test-iki-cek-renaksi.mts
git commit -m "add hierarchy-aware IKI to Renaksi matching and field comparison"
```

---

### Task 2: Laporan murni & penerapan untuk STANDAR/DIREKTUR

**Files:**
- Create: `lib/iki/cek-renaksi.ts`
- Test: `scripts/test-iki-cek-renaksi.mts` (bagian B)

**Interfaces:**
- `lib/iki/cek-renaksi.ts`:
  - `export interface RingkasCek { dokumen: number; draft: number; final: number; kartu: number; cocok: number; belum_tertaut: number; beda: number; tidak_ketemu: number; ambigu: number; tingkat_belum_pasti: number; peran_belum_ditandai: number; }`
  - `export interface DokLaporanCek extends DokCek { pasangan: PasanganKartu[]; ringkas: RingkasCek; }`
  - `export interface RenaksiRingkas { renaksi_id: number; level: RenaksiImportRow['level']; rhk: string; nama: string; indikator: string; target_tahunan: string; target_tw: [string, string, string, string]; }`
  - `export interface LaporanCek { tahun: string; dokumen: DokLaporanCek[]; ringkas: RingkasCek; renaksi: RenaksiRingkas[]; }`
  - `export function susunLaporanCek(tahun: string, semuaDok: readonly DokCek[], renaksi: readonly RenaksiImportRow[]): LaporanCek` — memakai `pasangkanSemua(...).pasangan`; urutan dokumen mengikuti pohon (`kedalaman`, pucuk dulu, lalu id), ringkasan dijumlah dari semua dokumen; `renaksi` ringkas ikut dikirim untuk pemilih manual.
  - `export interface PilihanKartu { indeks: number; aksi: 'samakan' | 'tautkan' | 'biarkan'; renaksi_id?: number | null; }`
  - `export type HasilTerapStandar = { ok: true; rhk: IkiRhk[]; samakan: number; tautkan: number } | { ok: false; indeks: number; pesan: string };`
  - `export function terapkanStandar(rhkAsli: readonly IkiRhk[], pasangan: readonly PasanganKartu[], pilihan: readonly PilihanKartu[], semuaDok: readonly DokCek[], dok: DokCek, renaksi: readonly RenaksiImportRow[], pilihanTambahan?: readonly PilihanManual[]): HasilTerapStandar` — kartu `samakan` memakai `isianRenaksi(src, triwulanAsli)` (mempertahankan `uraian`, `target_aksi`, `formulasi`, `ekspektasi`, `no_urut`, `rhk_intervensi`, `atasan_rhk_id`) lalu `renaksi_id = src.renaksi_id`; `tautkan` hanya mengisi `renaksi_id`; `biarkan` tidak mengubah objek; `renaksi_id` manual hanya diterima bila `sahPilihanManual(..., pilihanTambahan)` benar; bila tidak sah → `{ ok: false, indeks, pesan }`; baris `tidak`/`ambigu`/`tingkat_belum_pasti` tanpa pilihan manual tetap tidak tersentuh. `pilihanTambahan` memuat pilihan kartu lain (dokumen ini dan dokumen lain) yang sudah lolos di permintaan yang sama agar satu baris tidak dipakai dua kali.

- [ ] **Step 1: Tulis uji gagal bagian B**

```ts
// lanjutkan scripts/test-iki-cek-renaksi.mts sebelum `if (gagal)`
import { susunLaporanCek, terapkanStandar } from '../lib/iki/cek-renaksi';
// B1 susunLaporanCek menghitung ringkas semua status dan urut pohon (pucuk kedalaman 0 dulu).
// B2 terapkanStandar 'samakan' menimpa rhk/indikator/aspek_b/target_tahunan/triwulan.target_tw,
//    mempertahankan uraian/target_aksi/formulasi/ekspektasi/no_urut/rhk_intervensi/atasan_rhk_id, mengisi renaksi_id.
// B3 terapkanStandar 'tautkan' hanya mengubah renaksi_id.
// B4 pilihan manual indeks 'tidak' dengan renaksi_id sah (bebas) → tersambung; renaksi_id tidak sah → ok:false dan rhk asli utuh.
// B5 dua kartu memilih renaksi_id sama → pilihan kedua ok:false; baris yang sudah dimiliki lewat pilihanTambahan/tautan lama → ok:false.
```

- [ ] **Step 2: Jalankan, pastikan gagal** — `npx tsx scripts/test-iki-cek-renaksi.mts` → FAIL modul `cek-renaksi`.

- [ ] **Step 3: Implementasikan `lib/iki/cek-renaksi.ts`**

`susunLaporanCek` memanggil `pasangkanSemua`, menambahkan `punya`/`baris_tabel` lewat `kartuCekDariRhk`/`kartuCekDariTabel`, menyusun `renaksi` ringkas. `terapkanStandar` memakai `kunciBarisRenaksi`/`isianRenaksi` dan `sahPilihanManual`; tidak mengenal DB.

- [ ] **Step 4: Jalankan uji**

Run: `npx tsx scripts/test-iki-cek-renaksi.mts`
Expected: lulus bagian A–B.

- [ ] **Step 5: Commit**

```bash
git add lib/iki/cek-renaksi.ts scripts/test-iki-cek-renaksi.mts
git commit -m "add IKI cek-renaksi report and standard apply logic"
```

---

### Task 3: CUSTOM — peran kolom, tautan `rid` per baris

**Files:**
- Modify: `lib/lkjip/tabel.ts`, `lib/lkjip/schemas.ts`
- Modify: `lib/iki/peran.ts`, `lib/iki/custom.ts`
- Test: `scripts/test-iki-cek-renaksi.mts` (bagian C), `scripts/test-iki-peran.mts` (tambahan regresi `rid`)

**Interfaces:**
- `lib/lkjip/tabel.ts`: `TabelCell` tambah `rid?: number;`; `normalizeCell` membaca `rid` hanya bila bilangan bulat positif; `sanitizeRows` mempertahankannya (sudah spread `{ ...c }`).
- `lib/lkjip/schemas.ts`: di `buatCellSchema`, field objek tambah `rid: z.coerce.number().int().positive().optional()`.
- `lib/iki/peran.ts`:
  - `ItemTabel` tambah `renaksi_id: number | null;` — dibaca `itemDariTabel` dari sel anchor = sel kiri-atas kolom peran `rhk` blok butir itu (bila tergabung tegak, sel pemilik gabungan); tanpa peran `rhk`, `renaksi_id` selalu null dan kartuCekDariTabel mengembalikan `lengkap = false`.
  - `export function samakanBarisTabel(t: BentukBerperan, baris: number, src: ItemImpor, renaksiId: number): BentukTabel | null` — `baris` = `ItemTabel.baris` (1-based, baris fisik awal); hanya menulis sel kolom yang punya peran; untuk menurun menulis 4 baris blok (`triwulan`/`target_tw`); menaruh `rid = renaksiId` di sel anchor kolom `rhk`; gabungan/format tidak diubah; mengembalikan `BentukTabel` baru. `null` bila peran `rhk` tidak ditandai.
  - `export function tautkanBarisTabel(t: BentukBerperan, baris: number, renaksiId: number | null): BentukTabel | null` — hanya menulis/menghapus `rid` di sel anchor kolom `rhk` (`renaksiId` null → hapus `rid`), `v` tetap.
  - `formatSaja` (pola impor) WAJIB `delete f.rid`; `isiDariImpor` tidak mewarisi `rid` dari pola.
- `lib/iki/custom.ts`: `bentukTemplat(t, bawaIsi)` membersihkan `rid` dari semua sel (templat menyimpan bentuk, bukan tautan).
- `lib/iki/cek-renaksi.ts`: tambah
  - `export type HasilTerapCustom = { ok: true; tabel: TabelCustom; samakan: number; tautkan: number } | { ok: false; indeks: number; pesan: string };`
  - `export function terapkanCustom(tabel: TabelCustom, pasangan: readonly PasanganKartu[], pilihan: readonly PilihanKartu[], semuaDok: readonly DokCek[], dok: DokCek, renaksi: readonly RenaksiImportRow[], pilihanTambahan?: readonly PilihanManual[]): HasilTerapCustom` — memakai `samakanBarisTabel`/`tautkanBarisTabel`; `indeks` pilihan = `kartu.indeks` (urutan butir `itemDariTabel`), `baris` fisik = `kartu.baris_tabel`; nilai sel hanya untuk peran yang ada (`rhk`, `indikator`, `cara hitung` = `jenis`, `target_tahunan`, `target_tw`, `rhk_intervensi` dari `sasaran_induk || parent`); pilihan manual divalidasi `sahPilihanManual(..., pilihanTambahan)`; dokumen tanpa peran `rhk` (tanpa anchor) → `{ ok: false, indeks, pesan }` bila diminta menautkan.

- [ ] **Step 1: Tulis uji gagal bagian C**

```ts
// C1: normalizeCell({ v:'x', rid: 12 }) mempertahankan rid; buatCellSchema menerima rid; rid negatif/0 ditolak/buang.
// C2: itemDariTabel membaca renaksi_id dari sel kiri-atas kolom peran rhk; tanpa peran rhk/indikator →
//     kartuCekDariTabel(...).lengkap === false dan semua kartu peran_belum_ditandai.
// C3: samakanBarisTabel menulis RHK/indikator/cara hitung/target tahunan/TW sesuai peran (mendatar & menurun),
//     mengabaikan kolom tanpa peran, dan tidak mengubah gabungan/format; tautkanBarisTabel hanya menulis rid di sel rhk.
// C4: tabel tanpa peran rhk → samakanBarisTabel/tautkanBarisTabel null; terapkanCustom ok:false / tidak mengubah sel.
// C5: tabel CUSTOM menurun 4 baris tergabung: samakan memilih baris fisik benar (baris_tabel), isi 3 baris lain tetap.
// C6: rid ikut pindah saat sisipBarisSel/hapusBarisSel; isiDariImpor/bentukTemplat membersihkan rid.
// C7: terapkanCustom 'samakan' dan 'tautkan' menaruh renaksi_id pada sel anchor kolom rhk; itemDariTabel sesudahnya
//     membaca renaksi_id itu; pilihan manual untuk baris yang sudah dimiliki kartu lain → ok:false.
// C8: sambungan pilih manual ↔ pemakaian baris: CUSTOM A menerima baris X lewat pilihan manual (rid=X di anchor),
//     petaPemakaianBaris membaca rid itu sebagai pemilik X (dokumen A, indeks itu); kartu B di dokumen yang sama/
//     dokumen lain tidak bisa memilih X (sahPilihanManual false), dan baris X tidak lagi muncul sebagai calon bebas.
```

- [ ] **Step 2: Jalankan, pastikan gagal** — `npx tsx scripts/test-iki-cek-renaksi.mts` → C1 gagal karena `rid` belum dikenal.

- [ ] **Step 3: Implementasikan**

Ubah `TabelCell`/`normalizeCell`/`buatCellSchema`; tambah pembaca `rid` di `itemDariTabel` dari sel anchor kolom `rhk`; tulis `samakanBarisTabel`/`tautkanBarisTabel` (pakai `ItemImpor` + peran; untuk baris `menurun`, ambil rentang `asalSel` dari anchor kolom jangkar seperti `itemDariTabel`); bersihkan `rid` di `formatSaja` dan `bentukTemplat`. Tambah `terapkanCustom` di `cek-renaksi.ts`; `rid` yang ditulis menjadi sumber pemilik baris pada `petaPemakaianBaris`.

- [ ] **Step 4: Jalankan uji + suite CUSTOM/peran lama**

Run: `npx tsx scripts/test-iki-cek-renaksi.mts && npx tsx scripts/test-iki-peran.mts && npx tsx scripts/test-iki-custom.mts`
Expected: ketiganya lulus (LKJIP tidak ikut berubah perilaku; jalankan juga `npx tsx scripts/test-lkjip-tabel-excel.mts` bila `buatCellSchema`/`normalizeCell` tersentuh).

- [ ] **Step 5: Commit**

```bash
git add lib/lkjip/tabel.ts lib/lkjip/schemas.ts lib/iki/peran.ts lib/iki/custom.ts lib/iki/cek-renaksi.ts scripts/test-iki-cek-renaksi.mts scripts/test-iki-peran.mts
git commit -m "add per-row Renaksi link on CUSTOM table cells and role-based apply"
```

---

### Task 4: Auto-link pada salin lintas tahun

**Files:**
- Modify: `lib/data/iki.ts` (`duplicateDokumen`)
- Modify: `lib/data/iki-renaksi.ts` (opsional parameter `q: Penanya = sql` pada `bacaRenaksiUntukIki`)
- Test: `scripts/test-iki-cek-renaksi.mts` (bagian D — DB kotak pasir tahun 2099, auto-bersih) + `npx tsx scripts/test-iki-roundtrip.mts`

**Interfaces:**
- `lib/data/iki-renaksi.ts`: `export async function bacaRenaksiUntukIki(tahun: string | number, q: Penanya = sql): Promise<RenaksiImportRow[]>` (semua pemanggil lama tetap jalan; default `sql`).
- `lib/data/iki.ts` — `duplicateDokumen`:
  - Salin tahun sama: perilaku sekarang (tautan sah tahun itu dibawa; CUSTOM membawa `rid` yang menunjuk baris tahun itu saja, `rid` lain dibuang; baris yang sudah dimiliki kartu lain tidak direbut).
  - Salin lintas tahun: sesudah `newId` dibuat, di dalam transaksi yang sama, baca dokumen tahun tujuan lewat `tx` + `bacaRenaksiUntukIki(tahunTarget, tx)`, lalu pakai `pasangkanSemua`/`petaPemakaianBaris`/`kartuCekDariRhk`/`kartuCekDariTabel` untuk memasang salinan ke baris Renaksi tahun tujuan. Pasangan tunggal → isi `renaksi_id` (STANDAR/DIREKTUR) atau `rid` sel anchor kolom `rhk` (CUSTOM); tidak ketemu/ambigu/tingkat belum pasti → NULL/kosong. `tabel_custom` salinan lintas tahun dibersihkan dulu dari `rid` lama sebelum pemasangan.
  - Pemilik baris mengikuti aturan pemilik: salinan lintas tahun berurutan dari atasan ke bawahan supaya dokumen induk sudah ada saat anak diproses; pucuk (Direktur/CUSTOM Direktur) tidak mengambil baris atau turunan baris milik dokumen non-pucuk, dan non-pucuk hanya mengambil turunan baris milik induknya (bukan baris induk sendiri), jadi baris pucuk tidak direbut.
  - Renaksi tahun tujuan kosong/tak ada → tidak error; salinan tetap jadi dengan semua tautan kosong.
  - Jangan mengubah `sumber`/`salinTahun` di luar pemanggilan `duplicateDokumen` (urutan atasan→bawahan sudah benar).
- Helper baru di `lib/data/iki.ts` atau `lib/data/iki-cek-renaksi.ts`: `bacaDokCekTahun(tahun: string, q: Penanya = sql): Promise<DokCek[]>` dipakai auto-link dan route laporan (hindari dua penyusun DokCek).

- [ ] **Step 1: Tulis uji gagal bagian D (DB kotak pasir 2099)**

```ts
// D1: siapkan Renaksi 2099 (program→kegiatan→sub) + dokumen 2098 berantai (Direktur→Wadir→Kabid);
//     duplicateDokumen lintas tahun tiap dokumen → renaksi_id salinan 2099 terisi pasangan tunggal.
// D2: dokumen dengan RHK kembar di Renaksi 2099 → salinan lintas tahun renaksi_id NULL (tidak ditebak).
// D3: Renaksi 2099 belum ada/kosong → duplicateDokumen sukses, semua renaksi_id NULL.
// D4: CUSTOM 'Seperti STANDAR' 2098 → salinan 2099 punya rid di sel anchor yang cocok dengan baris 2099; rid lama tidak terbawa.
// D5: salin Murni→Perubahan tahun sama tetap membawa tautan seperti sekarang.
// D6: pemakaian tx: bacaRenaksiUntukIki dipanggil dengan tx di dalam duplicateDokumen (uji statis teks fungsi).
// D7: baris yang sudah jadi milik dokumen non-pucuk di 2099 (termasuk rid CUSTOM) tidak dipasangkan otomatis ke salinan
//     pucuk; pemilik baris di petaPemakaian tidak dobel.
```

- [ ] **Step 2: Jalankan, pastikan gagal** — `npx tsx scripts/test-iki-cek-renaksi.mts` → D gagal tautan masih NULL.

- [ ] **Step 3: Implementasikan**

Ubah `bacaRenaksiUntukIki` menerima `q`; buat `bacaDokCekTahun` (Task 5 bisa menyempurnakannya); di `duplicateDokumen` susun `DokCek` calon salinan dari `src` (rid dibersihkan) + dokumen tahun tujuan lewat `tx`, panggil `pasangkanSemua`, lalu masukkan `renaksi_id`/`rid` hasil pasangan tunggal saat insert. Ingat L69-b: semua baca di dalam transaksi wajib lewat `tx`.

- [ ] **Step 4: Jalankan uji + roundtrip**

Run: `npx tsx scripts/test-iki-cek-renaksi.mts && npx tsx --env-file=.env.local scripts/test-iki-roundtrip.mts`
Expected: lulus.

- [ ] **Step 5: Commit**

```bash
git add lib/data/iki.ts lib/data/iki-renaksi.ts scripts/test-iki-cek-renaksi.mts
git commit -m "auto-link cross-year IKI copies to target-year Renaksi"
```

---

### Task 5: Modul data server — laporan & penerapan

**Files:**
- Create: `lib/data/iki-cek-renaksi.ts`
- Test: `scripts/test-iki-cek-renaksi.mts` (bagian E — DB kotak pasir 2099, auto-bersih)

**Interfaces:**
- `lib/data/iki-cek-renaksi.ts`:
  - `export async function bacaDokCekTahun(tahun: string, q: Penanya = sql): Promise<DokCek[]>` — ambil `iki_dokumen` tahun itu, `iki_rhk` + `iki_rhk_triwulan` (bulk, tanpa loop N+1), `tabel_custom` CUSTOM; `kedalaman` dari `susunPohon` (`lib/iki/beranda.ts`); `pucuk = pohon.pucuk || (varian === 'CUSTOM' && tabel.ttd === 'DIREKTUR' && atasan_dokumen_id == null)`; `induk_id = atasan_dokumen_id`; `kartu` dari `kartuCekDariRhk` / `kartuCekDariTabel` (CUSTOM membaca `itemDariTabel` + `rid` sel anchor kolom `rhk`).
  - `export async function muatLaporanCek(tahun: string): Promise<LaporanCek>` — `bacaRenaksiUntukIki(tahun)` + `bacaDokCekTahun(tahun)` + `susunLaporanCek`.
  - `export interface PermintaanTerapDok { dokumen_id: number; expected_version: number; pilihan: PilihanKartu[]; }`
  - `export interface HasilTerapDok { dokumen_id: number; status: 'berhasil' | 'bentrok' | 'terkunci' | 'ditolak'; version?: number; samakan?: number; tautkan?: number; pesan?: string; }`
  - `export class PilihanTidakSahError extends Error { constructor(public dokumen_id: number, public indeks: number, pesan: string) { super(pesan); } }`
  - `export async function terapkanCek(tahun: string, permintaan: readonly PermintaanTerapDok[], userId: number): Promise<{ hasil: HasilTerapDok[]; renaksi: readonly RenaksiImportRow[] }>` — baca segar semua dokumen tahun itu (`bacaDokCekTahun`) + Renaksi; validasi SEMUA pilihan lebih dulu dengan pemakaian baris bersama: `renaksi_id` manual harus ada di Renaksi tahun itu, lolos `sahPilihanManual` terhadap `pasangkanSemua` + `pilihanTambahan` (pilihan yang sudah lolos dari dokumen lain di permintaan yang sama, termasuk `rid` CUSTOM yang sudah tersimpan), dan dokumen harus tahun `tahun`; kartu CUSTOM tanpa peran `rhk` ditolak bila meminta tautan → lempar `PilihanTidakSahError` sebelum ada yang ditulis (tidak ada dokumen berubah). Untuk tiap dokumen: baca `getDokumen` segar; FINAL → `terkunci`; `dok.version !== expected_version` → `bentrok` (pesan muat ulang); susun `rhk`/`tabel_custom` baru lewat `terapkanStandar`/`terapkanCustom` (meneruskan `pilihanTambahan`); bentuk `SaveDokumenInput` lewat `inputSimpanDari(dok, perubahan, dok.version)`; panggil `saveDokumen(dokumen_id, input, userId)`; tangkap `IkiVersionConflictError` → `bentrok`, `IkiFinalError` → `terkunci`; dokumen lain tetap diproses. Sesudah tiap dokumen berhasil, pilihan yang diterapkan ditambahkan ke `pilihanTambahan` agar dokumen berikutnya tidak memakai baris yang sama.
  - `export function inputSimpanDari(dok: IkiDokumen, kebaruan: { rhk?: IkiRhk[]; tabel_custom?: TabelCustom | null }, expectedVersion: number): SaveDokumenInput` — menyalin semua field header dari `dok` (opd, nama, nip, jabatan, pangkat, ikhtisar, atasan, kota_ttd, tanggal_ttd, atasan_dokumen_id, varian, jenis) + `rhk`/`tabel_custom` baru + `expected_version: expectedVersion`.

- [ ] **Step 1: Tulis uji gagal bagian E**

```ts
// E1: muatLaporanCek('2099') mengembalikan dokumen sesuai pohon, kartu tertaut & beda terhitung benar.
// E2: terapkanCek 'samakan' STANDAR menulis rhk/indikator/aspek_b/target_tw/renaksi_id, mempertahankan uraian/formulasi;
//     version naik 1; audit ditulis route (diuji di Task 6).
// E3: terapkanCek pilihan manual sah (baris bebas) menyimpan renaksi_id hasil pilihan; pilihan manual tahun lain /
//     melanggar tingkat / baris yang sudah dimiliki kartu atau dokumen lain (termasuk rid CUSTOM tersimpan) /
//     baris yang sama dipilih dua kartu dalam satu permintaan → PilihanTidakSahError dan TIDAK ADA dokumen berubah.
// E4: dokumen FINAL → status terkunci, tidak ada perubahan; dokumen lain di permintaan yang sama tetap berhasil.
// E5: expected_version basi → status bentrok, tidak ada perubahan; versi segar dari server yang dipakai saveDokumen.
// E6: CUSTOM 'Seperti STANDAR' dengan peran lengkap → samakan menulis sel + rid di anchor kolom rhk; baca ulang
//     bacaDokCekTahun: kartu renaksi_id terisi dan petaPemakaian mencatat baris itu milik kartu tersebut;
//     kartu lain yang memilih baris sama ditolak; CUSTOM tanpa peran rhk/indikator → tidak menulis apa pun, tabel utuh.
```

- [ ] **Step 2: Jalankan, pastikan gagal** — `npx tsx scripts/test-iki-cek-renaksi.mts` → E1 gagal modul belum ada.

- [ ] **Step 3: Implementasikan `lib/data/iki-cek-renaksi.ts`**

Ikuti Interfaces dan pola data modul lain (`sql`, `queryMany`, `queryOne`, `withTransaction`, `Penanya`). `bacaDokCekTahun` memakai `susunPohon` dari `lib/iki/beranda.ts`; jangan menulis ulang aturan pohon. `terapkanCek` tidak menulis SQL sendiri untuk simpan — hanya `saveDokumen`. Perbarui Task 4 agar memakai `bacaDokCekTahun`.

- [ ] **Step 4: Jalankan uji**

Run: `npx tsx scripts/test-iki-cek-renaksi.mts`
Expected: lulus bagian A–E.

- [ ] **Step 5: Commit**

```bash
git add lib/data/iki-cek-renaksi.ts lib/data/iki.ts scripts/test-iki-cek-renaksi.mts
git commit -m "add server data module for IKI cek-renaksi report and apply"
```

---

### Task 6: Route API `GET /api/iki/cek-renaksi` dan `POST /api/iki/cek-renaksi/terapkan`

**Files:**
- Modify: `lib/data/iki-schemas.ts`
- Create: `app/api/iki/cek-renaksi/route.ts`, `app/api/iki/cek-renaksi/terapkan/route.ts`
- Test: `scripts/test-iki-cek-renaksi.mts` (bagian F — statis + route kotak pasir bila pola suite IKI memungkinkan)

**Interfaces:**
- `lib/data/iki-schemas.ts`:
  - `export const CekRenaksiQuerySchema = z.object({ tahun: TahunSchema });`
  - `export const PilihanCekSchema = z.object({ index: z.number().int().min(0).max(499), aksi: z.enum(['samakan', 'tautkan', 'biarkan']), renaksi_id: z.number().int().positive().nullable().optional() });`
  - `export const TerapkanCekSchema = z.object({ tahun: TahunSchema, dokumen: z.array(z.object({ dokumen_id: z.number().int().positive(), expected_version: z.number().int().min(0), pilihan: z.array(PilihanCekSchema).max(500) })).min(1).max(100) });`
- `GET app/api/iki/cek-renaksi/route.ts`: `guard()` → `ikiRateLimit(g.session.userId, 'cek-renaksi', 10)` → parse `CekRenaksiQuerySchema` dari `new URL(req.url).searchParams` → `muatLaporanCek(tahun)` → `NextResponse.json({ ok: true, ...laporan })`; `export const dynamic = 'force-dynamic'`; tanpa audit tulis.
- `POST app/api/iki/cek-renaksi/terapkan/route.ts`: `guard()` → `tolakKecualiEdit(g.session, 'dokumen')` → `ikiRateLimit(g.session.userId, 'cek-renaksi-terapkan', 5)` → `req.json().catch(() => null)` + `TerapkanCekSchema.safeParse` → `terapkanCek`; `PilihanTidakSahError` → 400 `{ ok: false, code: 'PILIHAN_TIDAK_SAH', message }`; sukses → `NextResponse.json({ ok: true, hasil })`; sesudah `terapkanCek` sukses, untuk tiap hasil `status === 'berhasil'` tulis audit `IKI_UPDATE` dengan `detail: \`Cek Renaksi ${tahun}: dokumen #${dokumen_id}, ${samakan} disamakan, ${tautkan} ditautkan, versi ${version}\``. Galat lain → 500 generik `'Terjadi kesalahan server.'`.

- [ ] **Step 1: Tulis uji statis gagal bagian F**

```ts
// F1: GET memuat guard() < ikiRateLimit < CekRenaksiQuerySchema; tidak ada penulisan.
// F2: POST urut guard() → tolakKecualiEdit('dokumen') → ikiRateLimit → safeParse sebelum terapkanCek;
//     tidak memanggil saveDokumen/SQL langsung; menulis audit IKI_UPDATE dengan penanda 'Cek Renaksi'.
// F3: route bukan GET penulis; skema menolak index negatif, aksi asing, dokumen > 100, pilihan > 500.
// F4: PilihanTidakSahError dipetakan ke 400 code PILIHAN_TIDAK_SAH; IkiVersionConflictError/IkiFinalError
//     tidak di-500 (ditangani di data module lewat hasil per dokumen).
```

- [ ] **Step 2: Jalankan, pastikan gagal** — `npx tsx scripts/test-iki-cek-renaksi.mts` → F gagal route belum ada.

- [ ] **Step 3: Implementasikan skema + kedua route**

Ikuti urutan pagar persis seperti route IKI lain (`app/api/iki/[id]/route.ts`, `app/api/iki/import-renaksi/route.ts`). Route terapkan tidak menerima teks/nilai target klien; `terapkanCek` yang memvalidasi dan menghitung ulang. `saveDokumen` tetap satu-satunya penulis.

- [ ] **Step 4: Jalankan uji + pemindai**

Run: `npx tsx scripts/test-iki-cek-renaksi.mts && npm run check:killswitch && node scripts/_pagar-menu.mjs && npx tsx --env-file=.env.local scripts/test-iki-peran.mts`
Expected: lulus; pemindai pagar mengenali kedua route baru; bila `check:killswitch` memerlukan pendaftaran route baru, daftarkan sesuai pola yang gagal disebut.

- [ ] **Step 5: Commit**

```bash
git add lib/data/iki-schemas.ts app/api/iki/cek-renaksi/route.ts app/api/iki/cek-renaksi/terapkan/route.ts scripts/test-iki-cek-renaksi.mts
git commit -m "add IKI cek-renaksi API routes with menu guard and audit"
```

---

### Task 7: Panel di beranda + Opsi 1 laporan penuh + tombol batalkan final

**Files:**
- Create: `app/(dashboard)/iki/CekRenaksiPanel.tsx`, `app/(dashboard)/iki/_components/CekRenaksiLaporan.tsx`, `app/(dashboard)/iki/_components/PilihBarisRenaksi.tsx`
- Modify: `app/(dashboard)/iki/iki-client.tsx`, `app/globals.css`
- Test: `scripts/test-iki-cek-renaksi.mts` (bagian G — statis UI)

**Interfaces:**
- `CekRenaksiPanel({ tahun, role, onClose }: { tahun: string; role: string; onClose: () => void })` — `'use client'`; state `muat: boolean`, `laporan: LaporanCek | null`, `galat: string`; fetch `GET /api/iki/cek-renaksi?tahun=${tahun}` dengan `try/catch` + pisah `res.json()` (pola wajib); header berisi judul, tombol `Muat ulang`, tombol tutup; meneruskan `bolehBatalkanFinal(role)` ke tampilan laporan. Sakelar `Laporan | Per dokumen` ditambahkan di Task 8 bersama komponen Opsi 2.
- `CekRenaksiLaporan({ laporan, bolehBatalkanFinal, onMuatUlang, onTerapkan }: ...)` — ringkasan statistik (dokumen/kartu/sesuai/perlu tindakan), chip saring status + kotak cari, dokumen dikelompokkan bertingkat sesuai `kedalaman` (indentasi), kartu dengan checkbox untuk status yang bisa diterapkan (`beda`, `belum_tertaut`), baris `tidak_ketemu`/`ambigu`/`tingkat_belum_pasti` menampilkan tombol `Pilih baris Renaksi…` membuka `PilihBarisRenaksi`; dokumen FINAL menampilkan tombol `Batalkan final` bila `bolehBatalkanFinal` (pakai `confirmDialog({ variant: 'danger' })` lalu `fetch DELETE /api/iki/${id}/finalize`); bilah aksi bawah dengan `PrimaButton` `Tautkan saja`/`Terapkan & timpa`; sebelum POST pakai `confirmDialog`, kirim `{ tahun, dokumen: [{ dokumen_id, expected_version, pilihan }] }`; hasil per dokumen ditampilkan lewat `toast`; `bentrok`/`terkunci`/`ditolak` dilaporkan tanpa menghentikan dokumen lain; sesudah selesai `onMuatUlang()`.
- `PilihBarisRenaksi({ kartu, renaksi, terpakai, onPilih, onTutup }: ...)` — dialog pemilih baris: filter `kartu.calon` dari `laporan.renaksi`, cari RHK/indikator/nama, radio baris dengan level + target; tombol `Pakai baris ini`; `terpakai` = himpunan `renaksi_id` yang sudah dimiliki kartu lain (tautan lama/`rid` CUSTOM/pasangan otomatis di seluruh dokumen laporan + pilihan manual lokal) ditandai dan tidak bisa dipilih; server tetap memeriksa ulang; `PrimaButton` untuk CTA.
- `iki-client.tsx`: import `CekRenaksiPanel`; state `cekOpen: boolean`; tombol `Cek isian vs Renaksi {tahun}` (`PrimaButton variant="purple"` atau tombol toolbar sesuai pola, memakai `tahun` yang sedang aktif) di judul panel; render `{cekOpen && <CekRenaksiPanel tahun={tahun} role={role} onClose={() => setCekOpen(false)} />}`.
- `app/globals.css`: tambah kelas `.iki-cek-*` menyalin tampilan mockup dengan token design system yang sudah ada (tanpa hex baru; radius 6/10/14; font sesuai aturan angka). Tidak memakai `title=`; tooltip lewat `data-tooltip` bila perlu.

- [ ] **Step 1: Tulis uji statis gagal bagian G**

```ts
// G1: iki-client.tsx memuat tombol 'Cek isian vs Renaksi' + CekRenaksiPanel.
// G2: CekRenaksiPanel memanggil '/api/iki/cek-renaksi?tahun=' dan memisahkan res.json() dalam try/catch.
// G3: CekRenaksiLaporan memakai confirmDialog, toast, PrimaButton; tidak ada window.confirm/alert/title=.
// G4: tombol 'Batalkan final' hanya dirender di balik bolehBatalkanFinal dan memanggil DELETE /api/iki/<id>/finalize.
// G5: PilihBarisRenaksi hanya menawarkan kartu.calon dan menolak baris terpakai (dihitung dari pemilik di seluruh
//     dokumen laporan, termasuk kartu CUSTOM yang renaksi_id-nya dibaca dari rid sel tabel); POST tetap mengirim
//     renaksi_id pilihan dan server memeriksa ulang lewat sahPilihanManual.
// G6: globals.css blok .iki-cek-* tidak memuat heks baru di luar token (cek tidak ada /#[0-9a-f]{6}/i pada blok baru).
// G7: PilihBarisRenaksi dipakai di kedua tampilan (Laporan dan PerDokumen) — keduanya mengimpor komponen yang sama.
```

- [ ] **Step 2: Jalankan, pastikan gagal** — `npx tsx scripts/test-iki-cek-renaksi.mts` → G1 gagal.

- [ ] **Step 3: Implementasikan komponen, CSS, sambungan beranda**

Ikuti alur mockup Opsi 1 (`docs/konsep/iki/mockup-cek-renaksi-1.html`) dan DESIGN-SYSTEM.md. Semua fetch dipisah `res.json()` dan dibungkus try/catch; tombol mati selama POST; setelah POST berhasil/gagal muat ulang laporan kecuali 400 validasi (pesan galat ditampilkan). Jangan memakai `window.confirm`/`alert`/`title=`; semua ikon `lucide-react`.

- [ ] **Step 4: Jalankan uji + cek UI statis**

Run: `npx tsx scripts/test-iki-cek-renaksi.mts && npx tsc --noEmit && npm run check:tokens && npm run check:tooltip`
Expected: lulus.

- [ ] **Step 5: Commit**

```bash
git add app/\(dashboard\)/iki/CekRenaksiPanel.tsx app/\(dashboard\)/iki/_components/CekRenaksiLaporan.tsx app/\(dashboard\)/iki/_components/PilihBarisRenaksi.tsx app/\(dashboard\)/iki/iki-client.tsx app/globals.css scripts/test-iki-cek-renaksi.mts
git commit -m "add IKI cek-renaksi report panel and manual Renaksi row picker"
```

---

### Task 8: Opsi 2 modal per dokumen

**Files:**
- Create: `app/(dashboard)/iki/_components/CekRenaksiPerDokumen.tsx`
- Modify: `app/(dashboard)/iki/CekRenaksiPanel.tsx`
- Test: `scripts/test-iki-cek-renaksi.mts` (bagian H — statis UI)

**Interfaces:**
- `CekRenaksiPanel` tambah state `tampilan: 'laporan' | 'dokumen'` dan seg toggle `Laporan | Per dokumen` di header (data `laporan` yang sama, tanpa fetch ulang); `tampilan === 'dokumen'` merender `CekRenaksiPerDokumen`.
- `CekRenaksiPerDokumen({ laporan, bolehBatalkanFinal, onMuatUlang, onTutup }: ...)` — `'use client'`; pohon dokumen di kiri (urut `laporan.dokumen`, indentasi `kedalaman`, lencana PUCUK/FINAL/CUSTOM); detail kanan: judul dokumen + konteks di bawah atasan, tabel perbandingan "Sekarang (IKI) | Renaksi" per kartu memakai `pasangan.kolom` (sel lama/baru ditandai), radio pilihan per kartu:
  - `beda`: `Samakan + tautkan` / `Tautkan saja` / `Biarkan` (CUSTOM: `Samakan + tautkan` / `Tautkan saja` / `Biarkan` — tautkan menulis `rid` saja).
  - `belum_tertaut`: `Tautkan` / `Biarkan`.
  - `tidak_ketemu`/`ambigu`/`tingkat_belum_pasti`: `PilihBarisRenaksi` (komponen Task 7) → sesudah dipilih kartu masuk daftar beda/belum tertaut dan pilihan tersimpan di state lokal `pilihan[dokumen_id][index]`.
  - `cocok`: ringkas, tanpa pilihan.
  - FINAL: terkunci; tombol `Batalkan final` hanya bila `bolehBatalkanFinal`; panggil `DELETE /api/iki/${id}/finalize`, `confirmDialog`, muat ulang.
- Footer: ringkasan jumlah pilihan + `PrimaButton` `Simpan dokumen ini` (mati bila tidak ada perubahan) + `Tutup`; sebelum POST (L75/L77): panggil `GET /api/iki/${id}` (detail) dalam try/catch untuk mengambil `version` segar, lalu POST `{ tahun, dokumen: [{ dokumen_id: doc.id, expected_version: versiSegar, pilihan: [...] }] }`; `bentrok`/`terkunci` → toast + `onMuatUlang()`.
- Meneruskan props yang sama (`laporan`, `bolehBatalkanFinal`, `onMuatUlang`, `onTutup`) dari `CekRenaksiPanel`.

- [ ] **Step 1: Tulis uji statis gagal bagian H**

```ts
// H1: CekRenaksiPerDokumen memakai PilihBarisRenaksi yang sama, menampilkan radio
//     'Samakan + tautkan' / 'Tautkan saja' / 'Biarkan' untuk beda dan 'Tautkan' / 'Biarkan' untuk belum_tertaut.
// H2: tombol 'Simpan dokumen ini' hanya mem-POST satu dokumen, dan mengambil version segar lewat GET /api/iki/<id>
//     sebelum POST (bukan version dari laporan lama).
// H3: dokumen FINAL tidak punya input pilihan aktif; tombol 'Batalkan final' hanya untuk bolehBatalkanFinal.
// H4: tidak ada window.confirm/alert/title=; tombol utama memakai PrimaButton; toast/confirmDialog dipakai.
// H5: CekRenaksiPanel menukar tampilan Laporan/PerDokumen tanpa fetch ulang (data yang sama).
```

- [ ] **Step 2: Jalankan, pastikan gagal** — `npx tsx scripts/test-iki-cek-renaksi.mts` → H1 gagal.

- [ ] **Step 3: Implementasikan**

Ikuti mockup Opsi 2 (`docs/konsep/iki/mockup-cek-renaksi-2.html`) dan aturan design system yang sama dengan Task 7; jangan menduplikasi dialog picker/konfirmasi.

- [ ] **Step 4: Jalankan uji + tsc + token + tooltip**

Run: `npx tsx scripts/test-iki-cek-renaksi.mts && npx tsc --noEmit && npm run check:tokens && npm run check:tooltip`
Expected: lulus.

- [ ] **Step 5: Commit**

```bash
git add app/\(dashboard\)/iki/_components/CekRenaksiPerDokumen.tsx app/\(dashboard\)/iki/CekRenaksiPanel.tsx scripts/test-iki-cek-renaksi.mts
git commit -m "add IKI cek-renaksi per-document modal view"
```

---

### Task 9: Pemeriksaan akhir & dokumentasi

**Files:**
- Modify: `docs/konsep/iki/CONCEPT-iki-cek-renaksi.md` (status → `sedang dikerjakan/dikerjakan` + catatan hasil bila perlu)
- Test: semua suite terkait + gerbang

- [ ] **Step 1: Jalankan seluruh pemeriksaan terkait**

Run:
```bash
npx tsx scripts/test-iki-cek-renaksi.mts
npx tsx scripts/test-iki-banding-renaksi.mts
npx tsx scripts/test-iki-isi-renaksi.mts
npx tsx scripts/test-iki-peran.mts
npx tsx scripts/test-iki-custom.mts
npx tsc --noEmit
npx eslint lib/iki/pasangkan-renaksi.ts lib/iki/cek-renaksi.ts lib/iki/peran.ts lib/iki/custom.ts lib/lkjip/tabel.ts lib/lkjip/schemas.ts lib/data/iki.ts lib/data/iki-cek-renaksi.ts lib/data/iki-schemas.ts "app/api/iki/cek-renaksi/route.ts" "app/api/iki/cek-renaksi/terapkan/route.ts" "app/(dashboard)/iki/CekRenaksiPanel.tsx" "app/(dashboard)/iki/_components/CekRenaksiLaporan.tsx" "app/(dashboard)/iki/_components/CekRenaksiPerDokumen.tsx" "app/(dashboard)/iki/_components/PilihBarisRenaksi.tsx" "app/(dashboard)/iki/iki-client.tsx" --max-warnings 0
npm run check:killswitch
node scripts/_pagar-menu.mjs
npm run check:tokens
npm run check:tooltip
npm run check:sql
npm run check:tanggal
```
Expected: semua lulus. Bila ada gerbang yang mencocokkan daftar route/handler (mis. `check:killswitch`), perbarui daftar itu pada commit yang sama.

- [ ] **Step 2: Perbarui status konsep**

Ubah baris status di `docs/konsep/iki/CONCEPT-iki-cek-renaksi.md` menjadi status pelaksanaan sesuai konvensi konsep lain, dan catat bila ada penyesuaian saat implementasi. Jangan ubah keputusan §8.

- [ ] **Step 3: Commit**

```bash
git add docs/konsep/iki/CONCEPT-iki-cek-renaksi.md
git commit -m "update IKI cek-renaksi concept status after implementation"
```
