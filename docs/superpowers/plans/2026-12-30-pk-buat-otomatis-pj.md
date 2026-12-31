# Master PJ, Tag PJ Renaksi, Cek IKI Mirip, Buat Otomatis Form PK — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Menyimpan Master PJ global, menandai PJ di baris Renaksi, menambah calon "Mirip" pada cek IKI, lalu membuat tombol **Buat otomatis** di Form PK yang mengisi form dari Renaksi + PJ + Master Program/Sasaran + BLUD tanpa menulis ke DB.

**Architecture:** Semua aturan inti berupa modul murni (`lib/renaksi/pj.ts`, `lib/iki/similaritas.ts`, `lib/pk/buat-otomatis.ts`) sehingga bisa diuji tanpa DB. Data dibaca lewat route preview read-only (`GET /api/perjanjian-kinerja/buat-otomatis`); hasilnya hanya mengisi state form, Simpan tetap lewat jalur PK yang sudah ada. Master PJ global ditambahkan di modul Renaksi dan tag `pj_id` ikut tersimpan lewat `upsertRencanaAksi`.

**Tech Stack:** Next.js 16, React 19, TypeScript, MySQL 8.4 (mysql2), Zod, uji `npx tsx scripts/*.mts`.

**Spec:** `docs/konsep/pk/CONCEPT-pk-buat-otomatis-pj.md` (status: disetujui 30 Des 2026 dengan perubahan Master PJ global dan aturan penggabungan sumber anggaran).

## Global Constraints

- Bahasa UI Indonesia; nama fungsi/variabel menjelaskan diri; komentar hanya WHY.
- Semua UI ikut `docs/design/DESIGN-SYSTEM.md`: token yang ada, `PrimaButton` untuk CTA utama, `confirmDialog()` untuk konfirmasi, `toast` sonner, ikon `lucide-react`; tanpa hex baru, tanpa `window.confirm/alert`, tanpa `title=` native, tanpa ikon CDN. Jalankan `npm run check:tokens` dan `npm run check:tooltip` sebelum selesai.
- Route tulis: `guard()`/`getSession()` → `pkMati` (PK) → izin menu → rate limit → baca body/query. Route baca tidak menulis data; event audit baca tercatat sesuai lokasi yang sudah ada.
- Multi-statement write memakai `withTransaction` + `bulkInsert`; pembacaan di dalam transaksi menerima `tx` (`Penanya`). Kolom/tabel baru wajib ada di migrasi dan `docs/schema-mysql.sql`; daftarkan migrasi di `lib/admin/migrasi-wajib.ts`.
- Master PJ global, bukan per tahun. Nama satuan unit kerja disimpan sekali; `rencana_aksi.pj_id` merujuk baris global itu. Pergantian pejabat = baris baru + nonaktifkan baris lama; tag lama tidak boleh berpindah orang.
- Aturan sumber anggaran: satu baris per entitas level unit. Sumber hanya digabung di dalam satu entitas yang wilayahnya sendiri punya lebih dari satu sumber (mis. 1 program APBD + BLUD, atau 1 kegiatan dengan sub-kegiatan APBD dan DBHCHT). Jangan menggabungkan sumber milik entitas berbeda. Jika hanya satu sumber, label sumber itu saja.
- Buat otomatis berhenti di form (L78): tidak ada endpoint tulis baru; Simpan/Finalisasi tetap jalur lama (`saveDokumen`/CAS untuk dokumen PK).
- Baris "Perlu dicek" bawaan tidak ikut; pengguna mencentang. Calon "Mirip" IKI tidak pernah ditautkan otomatis.
- Setiap tugas berakhir dengan uji fokus lulus lalu commit sendiri; footer commit ikut aturan proyek. Jangan push.

## Review Focus

1. Baris Renaksi yang entitas induknya punya dua tag PJ berbeda (dua baris indikator pada entitas sama) → warisan berstatus `konflik`, tidak ada PJ yang ditebak, masuk "Perlu dicek" dan tidak ikut otomatis (Task 2, Task 6).
2. Unit PJ adalah atasan unit terpilih → "bukan wilayah" dan dilewati; unit PJ cabang lain → "Perlu dicek" dengan alasan `beda_cabang` (Task 6).
3. Satu program hanya APBD dan program lain hanya BLUD → tetap dua baris terpisah; satu kegiatan dengan dua sub-kegiatan APBD + DBHCHT → satu baris kegiatan "APBD & DBHCHT" (Task 6, Task 7).
4. BLUD `BELUM_DIPETAKAN`/`VERSI_TIDAK_ADA` → jangan menulis Rp 0 diam-diam; bagian non-BLUD tetap terisi dan peringatan tampil (Task 6, Task 7).
5. Pilihan "Mirip" IKI di kartu yang sudah punya tautan atau baris di luar `calon` tidak boleh menimpa/menautkan; hanya tampil sebagai info (Task 5).
6. Rename `pk_unit_kerja` mengubah `renaksi_pj.unit_kerja` lewat FK `ON UPDATE CASCADE` tanpa meninggalkan tag yatim (Task 1, Task 3).

---

## Peta berkas

| Berkas | Peran |
|---|---|
| `docs/migrations/migration-045-renaksi-pj.sql` (baru) | Tabel `renaksi_pj` global + kolom `rencana_aksi.pj_id` + index |
| `docs/schema-mysql.sql` | Cermin migrasi 045 |
| `lib/admin/migrasi-wajib.ts` | Daftarkan migrasi 045 beserta penandanya |
| `lib/security/auditlog.ts`, `retensi-audit.ts`, `pantau-audit.ts` | Event `RA_SAVE_PJ`, `RA_IMPORT_PJ_PREVIEW`, `PK_BUAT_OTOMATIS_PREVIEW` |
| `lib/renaksi/pj.ts` (baru, MURNI) | Tipe PJ, warisan PJ efektif, peringatan tag, deteksi duplikat |
| `lib/data/renaksi-pj.ts` (baru, server) | Baca/simpan Master PJ, cek PJ sah |
| `app/api/renaksi/pj/route.ts` (baru) | GET/POST Master PJ |
| `app/api/renaksi/pj/import/route.ts` (baru) | Pratinjau impor Excel/CSV Master PJ |
| `lib/renaksi/import-pj.ts` (baru, server) | Parser impor Master PJ |
| `lib/data/rencana-aksi-schemas.ts`, `lib/data/rencana-aksi.ts` | `pj_id` di skema upsert, tulis/baca baris, validasi soft-FK |
| `app/(dashboard)/rencana-aksi/_lib/types.ts` | `RaRow.pj_id` |
| `app/(dashboard)/rencana-aksi/_components/MasterPjPanel.tsx` (baru) | Layar Master PJ |
| `app/(dashboard)/rencana-aksi/_components/DataEntryForm.tsx` | Dropdown PJ semua level + warisan/peringatan |
| `app/(dashboard)/rencana-aksi/_components/Sidebar.tsx`, `ra-client.tsx` | Menu Master PJ (mode baru, izin `data-entry`) |
| `lib/iki/similaritas.ts` (baru, MURNI) | Normalisasi teks IKI + calon mirip berskor/alasan + penguat PJ |
| `lib/iki/pasangkan-renaksi.ts`, `lib/data/iki-renaksi.ts` | Isi `mirip` pada pasangan; bawa data PJ baris Renaksi |
| `app/(dashboard)/iki/_components/CekRenaksiLaporan.tsx`, `CekRenaksiPerDokumen.tsx`, `PilihBarisRenaksi.tsx` | Tampilkan calon mirip, tetap lewat pilih manual |
| `lib/pk/buat-otomatis.ts` (baru, MURNI) | Klasifikasi baris, warisan/cek PJ, penyusun lampiran & anggaran, penerapan pilihan |
| `lib/data/pk-buat-otomatis.ts` (baru, server) | Muat bahan pratinjau, cek Master Program/Sasaran & dokumen ganda, nomor BLUD |
| `lib/data/pk-schemas.ts` | `BuatOtomatisQuerySchema` |
| `app/api/perjanjian-kinerja/buat-otomatis/route.ts` (baru) | GET pratinjau read-only + audit |
| `app/(dashboard)/perjanjian-kinerja/form/_components/BuatOtomatisModal.tsx` (baru) | Modal pratinjau + centang + penerima BLUD |
| `app/(dashboard)/perjanjian-kinerja/form/form-client.tsx` | Tombol **Buat otomatis** dokumen baru + terapkan ke form |
| `scripts/test-renaksi-pj.mts` (baru) | Uji murni PJ, warisan, duplikat, skema, route statis |
| `scripts/test-iki-mirip.mts` (baru) | Uji normalisasi, calon mirip, penguat PJ, jaminan tidak auto-link |
| `scripts/test-pk-buat-otomatis.mts` (baru) | Uji murni klasifikasi, lampiran, anggaran, route statis |

---

### Task 1: Skema, migrasi, dan event audit

**Files:**
- Create: `docs/migrations/migration-045-renaksi-pj.sql`
- Modify: `docs/schema-mysql.sql`, `lib/admin/migrasi-wajib.ts`, `lib/security/auditlog.ts`, `lib/security/retensi-audit.ts`, `lib/security/pantau-audit.ts`
- Test: `scripts/test-renaksi-pj.mts` (bagian A)

**Interfaces:**
- Tabel `renaksi_pj`: `id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY`, `nama VARCHAR(255) NOT NULL`, `jabatan VARCHAR(255) NOT NULL`, `unit_kerja VARCHAR(255) NOT NULL`, `nip VARCHAR(50) NULL`, `blud_pj_label VARCHAR(255) NULL`, `active BOOLEAN NOT NULL DEFAULT TRUE`, `created_at`, `updated_at`; index `(unit_kerja, active)`, `(nip)`; FK `unit_kerja → pk_unit_kerja(nama_unit) ON UPDATE CASCADE ON DELETE RESTRICT`.
- `ALTER TABLE rencana_aksi ADD COLUMN pj_id INT UNSIGNED NULL DEFAULT NULL COMMENT 'Soft-FK renaksi_pj.id — PJ global' AFTER induk_indikator_id, ADD INDEX idx_ra_pj (tahun, pj_id);` (tanpa `IF NOT EXISTS`, sesuai aturan migrasi).
- Event audit baru: `RA_SAVE_PJ` (PANJANG/P), `RA_IMPORT_PJ_PREVIEW` (PENDEK/S), `PK_BUAT_OTOMATIS_PREVIEW` (PENDEK/S); ketiganya masuk `RETENSI_PERISTIWA` dan `GOLONGAN_PANTAU` (`null`).

- [ ] **Step 1: Tulis uji gagal bagian A** — `scripts/test-renaksi-pj.mts` memeriksa file migrasi memuat `CREATE TABLE IF NOT EXISTS renaksi_pj`, kolom `unit_kerja` ber-FK `ON UPDATE CASCADE`, `ADD COLUMN pj_id` pada `rencana_aksi` tanpa `IF NOT EXISTS`, index `idx_ra_pj`, dan `docs/schema-mysql.sql` memuat tabel/kolom yang sama; `RETENSI_PERISTIWA` memuat tiga event baru dengan kelas yang benar.
- [ ] **Step 2: Jalankan uji, pastikan gagal** — `npx tsx scripts/test-renaksi-pj.mts`; gagal karena migrasi/belum ada.
- [ ] **Step 3: Implementasi migrasi, cermin schema, pendaftaran migrasi, dan event audit** sesuai Interfaces.
- [ ] **Step 4: Jalankan uji + cek skema** — `npx tsx scripts/test-renaksi-pj.mts` PASS; `node scripts/check-schema.mjs` PASS (bila DB pengembangan siap; bila tidak, laporkan).
- [ ] **Step 5: Commit**

```bash
git add docs/migrations/migration-045-renaksi-pj.sql docs/schema-mysql.sql lib/admin/migrasi-wajib.ts lib/security/auditlog.ts lib/security/retensi-audit.ts lib/security/pantau-audit.ts scripts/test-renaksi-pj.mts
git commit -m "add renaksi PJ schema and audit events"
```

---

### Task 2: Modul murni Master PJ dan warisan tag

**Files:**
- Create: `lib/renaksi/pj.ts`
- Test: `scripts/test-renaksi-pj.mts` (bagian B)

**Interfaces:**
- `export interface PjMaster { id: number; nama: string; jabatan: string; unit_kerja: string; nip: string | null; blud_pj_label: string | null; active: boolean }`
- `export interface PjInput { id?: number; nama: string; jabatan: string; unit_kerja: string; nip?: string | null; blud_pj_label?: string | null; active: boolean }`
- `export interface BarisPjHierarki { id: number; level: 'tujuan' | 'sasaran' | 'program' | 'kegiatan' | 'sub-kegiatan'; program: string; kegiatan: string | null; sub_kegiatan: string | null; tujuan?: string | null; sasaran?: string | null; induk_indikator_id: number | null; pj_id: number | null }`
- `export interface PjEfektif { pj_id: number | null; asal: 'sendiri' | 'warisan' | 'tidak_ada' | 'konflik'; dari: { level: BarisPjHierarki['level']; nama: string } | null; kandidat: number[] }`
- `export function pjEfektifBaris(baris: BarisPjHierarki, rows: readonly BarisPjHierarki[]): PjEfektif` — tag sendiri dulu; lalu naik leluhur terdekat (`sasaran→tujuan`, `program→sasaran`, `kegiatan→program`, `sub-kegiatan→kegiatan`) dengan aturan tautan `anakMilikIndikator`/nama entitas yang sama dengan pohon Renaksi; bila entitas leluhur punya lebih dari satu `pj_id` berbeda → `{ pj_id: null, asal: 'konflik', kandidat: [...] }`.
- `export function cariDuplikatPj(kandidat: PjInput, daftar: readonly PjMaster[]): string[]` — alasan duplikat: `nama + jabatan + unit_kerja` sama (case-insensitive, selain `id` sendiri) atau NIP sama non-kosong.
- `export function peringatanTagPj(levelBaris: BarisPjHierarki['level'], pj: PjMaster, units: readonly { nama_unit: string; level: 'program' | 'kegiatan' | 'subkegiatan'; active: boolean }[], mappingBlud: readonly { unit_pk: string; blud_pj_label: string }[]): string[]` — pesan untuk PJ nonaktif, unit PJ lebih dalam dari level baris, label BLUD tidak ada di peta unit.
- `export function labelPj(pj: Pick<PjMaster, 'nama' | 'jabatan' | 'unit_kerja'>): string` → `"Nama — Jabatan (Unit)"`.

- [ ] **Step 1: Tulis uji gagal bagian B** — kasus: tanpa tag & tanpa leluhur → `tidak_ada`; sub warisi dari kegiatan; dua baris program dengan pj berbeda → sub mendapat `konflik`; tag sendiri menang atas leluhur; duplikat nama+jabatan+unit dan NIP; peringatan unit subkegiatan pada baris program.
- [ ] **Step 2: Jalankan uji, pastikan gagal** — `npx tsx scripts/test-renaksi-pj.mts` gagal karena `lib/renaksi/pj.ts` belum ada.
- [ ] **Step 3: Implementasi `lib/renaksi/pj.ts`** sesuai Interfaces (pure, aman-klien, tanpa impor server).
- [ ] **Step 4: Jalankan uji, pastikan lulus** — `npx tsx scripts/test-renaksi-pj.mts` PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/renaksi/pj.ts scripts/test-renaksi-pj.mts
git commit -m "add pure PJ master helpers and inheritance"
```

---

### Task 3: Data layer dan API Master PJ; `pj_id` di Renaksi

**Files:**
- Create: `lib/data/renaksi-pj.ts`, `app/api/renaksi/pj/route.ts`, `lib/renaksi/import-pj.ts`, `app/api/renaksi/pj/import/route.ts`
- Modify: `lib/data/rencana-aksi-schemas.ts`, `lib/data/rencana-aksi.ts`, `app/(dashboard)/rencana-aksi/_lib/types.ts`
- Test: `scripts/test-renaksi-pj.mts` (bagian C)

**Interfaces:**
- `lib/data/renaksi-pj.ts`: `listRenaksiPj(includeInactive?: boolean, q?: Penanya): Promise<PjMaster[]>`; `simpanRenaksiPj(rows: readonly PjInput[], userId: number): Promise<{ inserted: number; updated: number; warnings: string[] }>` — `withTransaction`, cek unit ada di `pk_unit_kerja`, tolak duplikat di payload & DB lewat `cariDuplikatPj`, upsert (tanpa hapus permanen); `pastikanPjSah(pjId: number | null | undefined, q?: Penanya): Promise<void>` melempar `PjTidakDikenalError` bila id tidak ada.
- `UpsertRencanaAksiSchema`: `pj_id: z.number().int().positive().nullable().optional()`.
- `upsertRencanaAksi`: tulis `pj_id` saat INSERT; saat UPDATE hanya ubah `pj_id` bila field dikirim (`undefined` = pertahankan nilai lama), `null` = kosongkan; panggil `pastikanPjSah` di dalam transaksi sebelum menulis. `RaRow` + `SELECT` daftar menyertakan `pj_id`.
- Route `app/api/renaksi/pj/route.ts`: `GET ?include_inactive=true` → `{ ok, rows }`; `POST { rows }` → guard + `tolakKecualiEdit(g.session, 'data-entry')` + `rencanaAksiRateLimit(..., 'save-pj', 20)` + audit `RA_SAVE_PJ` dengan jumlah inserted/updated.
- Route impor `app/api/renaksi/pj/import/route.ts`: `POST multipart file` (xlsx/csv), magic sniff seperti impor pejabat, guard sama dengan Master PJ, balas baris hasil `parsePjImport` + `mapping` + `warnings` + duplikat; audit `RA_IMPORT_PJ_PREVIEW`; tidak menulis DB.
- `lib/renaksi/import-pj.ts`: `parsePjImport(buf: Buffer, format: 'xlsx' | 'csv', unitNames: string[]): Promise<{ rows: ImportPjRow[]; mapping: Partial<Record<PjField,string>>; warnings: string[]; source: string }>` dengan `ImportPjRow = { nama; jabatan; unit_file; unitMatch: 'auto'|'suggest'|'unmatched'; unit_kerja: string | null; nip: string | null; warnings: string[] }`; pembaca Excel lewat `nilaiSelExcel`.

- [ ] **Step 1: Tulis uji gagal bagian C** — pemeriksaan statis: `upsertRencanaAksi` memanggil `pastikanPjSah`, `pj_id` ada di INSERT/UPDATE/SELECT; route Master PJ memakai guard menu `data-entry` dan event audit; `UpsertRencanaAksiSchema` menerima `pj_id` null/angka dan menolak string; route impor punya sniff magic number. Tambahkan uji DB kotak pasir 2099 bila `DATABASE` tersedia: simpan PJ baru → upsert baris dengan `pj_id` → baca kembali; `pj_id` palsu ditolak; rename `pk_unit_kerja` di transaksi uji menggeser `renaksi_pj.unit_kerja` (rollback sesudahnya).
- [ ] **Step 2: Jalankan uji, pastikan gagal.**
- [ ] **Step 3: Implementasi data layer, route, impor parser, dan perubahan `upsertRencanaAksi`/`RaRow`.**
- [ ] **Step 4: Jalankan uji, pastikan lulus** — `npx tsx scripts/test-renaksi-pj.mts` PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/data/renaksi-pj.ts lib/renaksi/import-pj.ts app/api/renaksi/pj lib/data/rencana-aksi-schemas.ts lib/data/rencana-aksi.ts app/(dashboard)/rencana-aksi/_lib/types.ts scripts/test-renaksi-pj.mts
git commit -m "add Master PJ API and Renaksi PJ tag support"
```

---

### Task 4: Layar Master PJ dan dropdown tag PJ di Data Entry

**Files:**
- Create: `app/(dashboard)/rencana-aksi/_components/MasterPjPanel.tsx`, `app/(dashboard)/rencana-aksi/_components/ImportPjModal.tsx`
- Modify: `app/(dashboard)/rencana-aksi/_components/DataEntryForm.tsx`, `app/(dashboard)/rencana-aksi/_components/Sidebar.tsx`, `app/(dashboard)/rencana-aksi/ra-client.tsx`
- Test: `scripts/test-renaksi-pj.mts` (bagian D)

**Interfaces:**
- `MasterPjPanel({ bolehUbah, notify })`: tabel inline seperti Master Unit Kerja PK — kolom Nama, Jabatan, Unit Kerja (select dari `pk_unit_kerja` aktif + unit terpilih yang sudah nonaktif), NIP, Label BLUD (opsional, peringatan bila tidak dipetakan), Status aktif/nonaktif, tombol Tambah Pj, Impor, Simpan. Payload disimpan lewat `POST /api/renaksi/pj`; impor lewat `ImportPjModal` memakai `POST /api/renaksi/pj/import`, hasil masuk form dulu (`onApply`), menulis hanya saat Simpan; duplikat ditandai per baris dari `cariDuplikatPj`.
- `Sidebar` + `ra-client.tsx`: mode baru `'master-pj'`, peta `MENU_MODE['master-pj'] = 'data-entry'`; tombol sidebar "Master PJ" di grup Data Entry, hanya tampil bila `bolehEdit('data-entry')`; render `MasterPjPanel`.
- `DataEntryForm`: state `pjId: number | null`; muat daftar PJ (`/api/renaksi/pj?include_inactive=true`); dropdown "Penanggung Jawab (opsional)" di semua level berisi PJ aktif + PJ terpilih saat edit meski nonaktif; opsi kosong untuk menghapus tag. Saat memilih tampilkan peringatan ringan `peringatanTagPj`; tampilkan juga PJ efektif lewat `pjEfektifBaris` ("tag sendiri" / "warisan dari <level> <nama>") atau peringatan konflik. Kirim `pj_id: pjId ?? null` di body `apiUpsert`; isi `pjId` dari `row.pj_id` saat edit dan reset saat tambah baru.

- [ ] **Step 1: Tulis uji gagal bagian D** — statis: `Sidebar` memuat menu Master PJ, `MENU_MODE` memetakan `'master-pj'` ke `'data-entry'`, `DataEntryForm` mengirim `pj_id` di payload dan memakai `peringatanTagPj`/`pjEfektifBaris`, `MasterPjPanel` memakai `PrimaButton`, `confirmDialog` (bila ada aksi berisiko), tanpa `window.alert/confirm`; tidak ada `title=` native di elemen HTML.
- [ ] **Step 2: Jalankan uji, pastikan gagal.**
- [ ] **Step 3: Implementasi layar Master PJ, modal impor, menu, dan dropdown PJ di Data Entry.**
- [ ] **Step 4: Jalankan uji + cek token/tooltip** — `npx tsx scripts/test-renaksi-pj.mts` PASS; `npm run check:tokens`; `npm run check:tooltip` PASS.
- [ ] **Step 5: Commit**

```bash
git add app/(dashboard)/rencana-aksi/_components/MasterPjPanel.tsx app/(dashboard)/rencana-aksi/_components/ImportPjModal.tsx app/(dashboard)/rencana-aksi/_components/DataEntryForm.tsx app/(dashboard)/rencana-aksi/_components/Sidebar.tsx app/(dashboard)/rencana-aksi/ra-client.tsx scripts/test-renaksi-pj.mts
git commit -m "add Master PJ screen and Renaksi PJ dropdown"
```

---

### Task 5: Cek IKI — normalisasi, calon "Mirip", penguat PJ

**Files:**
- Create: `lib/iki/similaritas.ts`
- Modify: `lib/iki/pasangkan-renaksi.ts`, `lib/data/iki-renaksi.ts`, `app/(dashboard)/iki/_lib/types.ts`, `app/(dashboard)/iki/_components/CekRenaksiLaporan.tsx`, `app/(dashboard)/iki/_components/CekRenaksiPerDokumen.tsx`, `app/(dashboard)/iki/_components/PilihBarisRenaksi.tsx`
- Test: `scripts/test-iki-mirip.mts`

**Interfaces:**
- `normalTeksIki(s: string): string` — huruf kecil, buang penanda matriks (`***`, nomor urut), tanda baca, spasi berlebih; pertahankan kata di luar dan di dalam kurung supaya `NDR (Net Death Rate)` dan `Net Death Rate (NDR)` menghasilkan himpunan kata yang sama; urutan kata diabaikan saat membandingkan.
- `export interface CalonMirip { renaksi_id: number; skor: number; alasan: string[]; pj_id: number | null; unit_pj: string | null }`
- `cariMirip(kartu: { rhk: string; indikator: string }, renaksi: readonly RenaksiImportRow[], opsi?: { penguat?: { pj_id: number | null; unit_kerja: string | null } | null; batas?: number; ambang?: number }): CalonMirip[]` — skor kemiripan token RHK + indikator (0..1), ambang bawaan 0.55, maks 5, urut skor lalu penguat PJ; alasan berisi "teks mirip X%" dan bila penguat cocok "PJ sama: <nama>" atau "satu rantai unit: <unit>" (skor dinaikkan). Fungsi ini tidak pernah menautkan.
- `RenaksiImportRow` tambah field opsional `pj_id`, `pj_nama`, `pj_jabatan`, `unit_pj`; `bacaRenaksiUntukIki` membaca `pj_id` dan join `renaksi_pj` (left join) untuk nama/jabatan/unit.
- `PasanganKartu` tambah `mirip: CalonMirip[]`; isi di `pasangkan-renaksi.ts` hanya untuk kartu yang belum punya pemilik (`tidak_ketemu`/`ambigu`). Penguat dihitung per dokumen: cari baris Renaksi yang `pj_nama` atau `pj_jabatan`-nya sama (case-insensitive) dengan `dok.nama`/`dok.jabatan`; bila ketemu, pakai `pj_id`/`unit_pj` baris itu sebagai `penguat`; gagal cocok = tanpa penguat. Tidak menambah kolom DB.
- UI: kartu menampilkan bagian "Mirip" (skor + alasan). Tombol pilih hanya muncul bila `kartu.calon.includes(renaksi_id)` dan kartu belum tertaut; membukanya lewat `PilihBarisRenaksi` yang kini juga menerima `mirip` dan menaruh calon mirip di atas daftar dengan label "Mirip", tetap memakai pilihan manual dan validasi server yang lama.

- [ ] **Step 1: Tulis uji gagal `scripts/test-iki-mirip.mts`** — dua contoh nyata §1 konsep (NDR dan IKM) mendapat calon mirip dengan skor lewat ambang; pasangan persis tidak berubah; baris yang sama sekali beda tidak muncul; penguat PJ menaikkan urutan; `pasangkanSemua` tidak mengubah status/pemilik karena calon mirip (kartu tetap `tidak_ketemu`).
- [ ] **Step 2: Jalankan uji, pastikan gagal.**
- [ ] **Step 3: Implementasi `lib/iki/similaritas.ts`, sambungkan ke `pasangkan-renaksi.ts`, data Renaksi, dan UI kartu/pemilih.**
- [ ] **Step 4: Jalankan uji terkait** — `npx tsx scripts/test-iki-mirip.mts` PASS; `npx tsx scripts/test-iki-cek-renaksi.mts` tetap PASS (regresi aturan lama).
- [ ] **Step 5: Commit**

```bash
git add lib/iki/similaritas.ts lib/iki/pasangkan-renaksi.ts lib/data/iki-renaksi.ts app/(dashboard)/iki/_lib/types.ts app/(dashboard)/iki/_components/CekRenaksiLaporan.tsx app/(dashboard)/iki/_components/CekRenaksiPerDokumen.tsx app/(dashboard)/iki/_components/PilihBarisRenaksi.tsx scripts/test-iki-mirip.mts
git commit -m "add fuzzy IKI similar candidates with PJ boost"
```

---

### Task 6: Modul murni Buat otomatis Form PK

**Files:**
- Create: `lib/pk/buat-otomatis.ts`
- Test: `scripts/test-pk-buat-otomatis.mts` (bagian A)

**Interfaces:**
- `export type StatusKlasifikasi = 'cocok' | 'tanpa_pj' | 'bukan_wilayah' | 'perlu_dicek';`
- `export interface AlasanDicek { kode: 'beda_cabang' | 'level_lebih_dalam' | 'konflik_leluhur' | 'pj_nonaktif' | 'entitas_hilang'; pesan: string }`
- `export interface BarisKlasifikasi { renaksi_id: number; entitas_key: string; level: BarisPjHierarki['level']; level_pk: 'program' | 'kegiatan' | 'subkegiatan' | null; nama: string; pj_id: number | null; unit_pj: string | null; status: StatusKlasifikasi; alasan: AlasanDicek[]; milik_subunit: string | null }`
- `klasifikasiBarisRenaksi(input: { rows: readonly BarisPjHierarki[]; pj: readonly PjMaster[]; units: readonly { nama_unit: string; level: 'program' | 'kegiatan' | 'subkegiatan'; atasan_default: string | null; active: boolean }[]; unit_terpilih: string; level_unit: 'program' | 'kegiatan' | 'subkegiatan'; masterProgram: readonly BarisProgramPk[]; masterSasaran: readonly BarisSasaranPk[] }): BarisKlasifikasi[]` — hanya baris pada level PK yang sesuai level unit; cocok bila unit PJ = unit terpilih atau turunannya (catat `milik_subunit`); tanpa PJ → `tanpa_pj`; unit PJ atasan unit terpilih → `bukan_wilayah`; cabang lain → `perlu_dicek` alasan `beda_cabang`; level unit PJ lebih dalam → `perlu_dicek` `level_lebih_dalam`; warisan konflik → `perlu_dicek` `konflik_leluhur`; PJ nonaktif → `perlu_dicek` `pj_nonaktif`; entitas tidak ada di Master Program/Sasaran → `perlu_dicek` `entitas_hilang` (tidak pernah diisi lampiran).
- `export interface PratinjauBuatOtomatis` (bentuk data dari server): `tahun`, `unit`, `level`, `jenis_pk`, `header: { unit_kedua: string; nama_pertama: string; jabatan_pertama: string; pangkat_pertama: string; nip_pertama: string; nama_kedua: string; jabatan_kedua: string; pangkat_kedua: string; nip_kedua: string }`, `klasifikasi: BarisKlasifikasi[]`, `renaksi: readonly BarisPkSumber[]` (baris Renaksi dengan `level`, kunci entitas, `pagu_rincian`/`anggaran_nominal`, `outcome_*`), `masterProgram: readonly BarisProgramPk[]`, `masterSasaran: readonly BarisSasaranPk[]`, `blud: { status: 'OK' | 'BELUM_DIPETAKAN' | 'VERSI_TIDAK_ADA' | 'UNIT_TIDAK_DIKENAL'; total: number; sumber: SumberBlud | null; versi: string | null; perubahan_ke: number | null; label: string; tersedia: VersiBlud[] }`, `penerimaBludBawaan: string | null`, `peringatan: string[]`.
- `susunDrafPk(pratinjau: PratinjauBuatOtomatis, pilihan: { ikut_perlu_dicek: ReadonlySet<number>; penerima_blud: string | null }): { lampiran: LampiranDraf[]; anggaran: AnggaranDraf[]; dilewati: { renaksi_id: number; alasan: string }[]; peringatan: string[] }`:
  - Entitas yang dipakai = baris `cocok` + baris `perlu_dicek` yang dicentang; `tanpa_pj` dan `bukan_wilayah` dilewati; `entitas_hilang` selalu dilewati.
  - Lampiran hanya level unit; pakai `pilihanSasaran`, `sidikLampiran`, `sisipLampiran`; satu sasaran satu nomor; `renaksi_id` diisi hanya bila cocok tunggal (`cariRenaksiIdTunggal`). Entitas tanpa sasaran di Master Sasaran masuk `dilewati`.
  - Anggaran: **satu baris per entitas level unit**. Nominal non-BLUD = total per sumber dari `susunPaguRenaksi`/`paguEntitas` milik entitas itu saja (sumber `BLUD` diabaikan); sumber kosong (`Tanpa sumber`) tidak dilabeli. Sumber digabung `" & "` hanya di dalam baris itu; BLUD hanya ditambahkan ke baris `penerima_blud` bila `blud.status === 'OK'`. Label urut: sumber non-BLUD lalu `BLUD` di akhir; `auto_filled_from_blud = true` hanya pada baris yang memuat BLUD. Bila label > 50 huruf → peringatan dan baris itu tidak dimasukkan ke `anggaran` (minta pengguna merapikan manual). Entitas tanpa nominal dan bukan penerima BLUD dilewati dengan peringatan, bukan baris Rp 0.
  - `blud.status !== 'OK'` → tidak ada porsi BLUD di baris mana pun, `peringatan` menyebut sebabnya.

- [ ] **Step 1: Tulis uji gagal bagian A** — kasus: program dengan APBD + penerima BLUD → satu baris "APBD & BLUD"; kegiatan dengan 2 sub-kegiatan APBD & DBHCHT → satu baris "APBD & DBHCHT"; dua program masing-masing satu sumber (APBD dan BLUD) → dua baris terpisah ("APBD" dan "BLUD"); sumber `BLUD` di Renaksi tidak dihitung dobel; `blud.status='BELUM_DIPETAKAN'` → hanya non-BLUD + peringatan; label >50 huruf tidak masuk `anggaran`; klasifikasi atasan → `bukan_wilayah`, cabang lain → `perlu_dicek`, entitas hilang dilewati; warisan konflik → `perlu_dicek`.
- [ ] **Step 2: Jalankan uji, pastikan gagal.**
- [ ] **Step 3: Implementasi `lib/pk/buat-otomatis.ts`** (pure, aman-klien; boleh mengimpor modul murni `pilihan-sasaran`, `pagu`, `banding-lampiran`, `tabel-word`, `nominal-blud`).
- [ ] **Step 4: Jalankan uji, pastikan lulus** — `npx tsx scripts/test-pk-buat-otomatis.mts` PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/pk/buat-otomatis.ts scripts/test-pk-buat-otomatis.mts
git commit -m "add pure PK auto-generation helpers"
```

---

### Task 7: Server pratinjau Buat otomatis

**Files:**
- Create: `lib/data/pk-buat-otomatis.ts`, `app/api/perjanjian-kinerja/buat-otomatis/route.ts`
- Modify: `lib/data/pk-schemas.ts`
- Test: `scripts/test-pk-buat-otomatis.mts` (bagian B)

**Interfaces:**
- `BuatOtomatisQuerySchema` di `lib/data/pk-schemas.ts`: `tahun: TahunSchema`, `unit: z.string().trim().min(1).max(255)`, `jenis_pk: JenisPkEnum`, `penerima_blud: z.string().trim().max(500).optional()`, `sumber_blud: z.enum(['dpa', 'pergeseran']).optional()`, `versi_blud: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()` dengan refine sumber+versi diisi bersama.
- `lib/data/pk-buat-otomatis.ts`: `muatPratinjauBuatOtomatis(input): Promise<{ ok: true; pratinjau: PratinjauBuatOtomatis } | { ok: false; code: 'UNIT_TIDAK_SAH' | 'MASTER_BELUM_LENGKAP' | 'PK_SUDAH_ADA' | 'VERSI_BLUD_TIDAK_SAH'; message: string; dokumen_id?: number; kurang?: ('program' | 'sasaran')[] }>` — baca unit aktif `selectable_as_pertama`, Master Program & Master Sasaran tahun itu (tolak bila salah satu kosong), dokumen `pk_dokumen` tahun + `unit_pertama` + `jenis_pk` yang sudah ada (tolak, sertakan id), baris Renaksi + `pj_id`, daftar PJ (termasuk nonaktif), unit semua, pejabat Pihak Pertama dari `getPejabatByUnit(unit, tahun)` dan Pihak Kedua dari `getPejabatByUnit(atasan_default, tahun)`, BLUD: bila sumber/versi dikirim validasi ada di `pilihanVersiBlud(tahun)`, bila tidak pakai versi berlaku (`sumberPaguTahun`); panggil `klasifikasiBarisRenaksi`, tentukan `penerimaBludBawaan` dari entitas cocok yang punya pagu BLUD di Renaksi (hanya bila kandidatnya tunggal).
- Route `GET /api/perjanjian-kinerja/buat-otomatis`: `getSession` → `pkMati` → `bolehEditMenu(session.userId, session.role, 'form')` → `pkRateLimit(..., 'buat-otomatis', 30)` → validasi query → jawab 400/409 untuk penolakan, 200 dengan `{ ok: true, pratinjau }`; tulis audit `PK_BUAT_OTOMATIS_PREVIEW` (tahun, unit, jumlah baris cocok/perlu dicek, versi BLUD). Tidak ada penulisan DB.

- [ ] **Step 1: Tulis uji gagal bagian B** — statis: route memakai urutan `getSession`→`pkMati`→`bolehEditMenu('form')`→rate limit, memanggil `muatPratinjauBuatOtomatis`, event audit terdaftar; service menolak saat Master Program/Sasaran kosong, menolak dokumen ganda dengan `dokumen_id`, dan memakai `pilihanVersiBlud`/`sumberPaguTahun`. Uji DB 2099 bila tersedia: dua dokumen tahun+unit+jenis sama dicegah; pratinjau `BLUD` memakai `nominalBludUnit` versi yang diminta.
- [ ] **Step 2: Jalankan uji, pastikan gagal.**
- [ ] **Step 3: Implementasi service + route + skema query.**
- [ ] **Step 4: Jalankan uji, pastikan lulus** — `npx tsx scripts/test-pk-buat-otomatis.mts` PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/data/pk-buat-otomatis.ts app/api/perjanjian-kinerja/buat-otomatis/route.ts lib/data/pk-schemas.ts scripts/test-pk-buat-otomatis.mts
git commit -m "add read-only PK auto-generation preview endpoint"
```

---

### Task 8: Tombol Buat otomatis dan modal pratinjau di Form PK

**Files:**
- Create: `app/(dashboard)/perjanjian-kinerja/form/_components/BuatOtomatisModal.tsx`
- Modify: `app/(dashboard)/perjanjian-kinerja/form/form-client.tsx`
- Test: `scripts/test-pk-buat-otomatis.mts` (bagian C)

**Interfaces:**
- `BuatOtomatisModal({ tahun, jenisPk, units, onClose, onTerapkan, onToast })`: pilih unit Pihak Pertama (unit aktif `selectable_as_pertama`), tombol **Muat pratinjau** memanggil `GET /api/perjanjian-kinerja/buat-otomatis`; tampilkan penolakan dengan pesan yang jelas (Master Program/Sasaran → arahkan ke menu Import Renaksi; dokumen sudah ada → arahkan ke Riwayat untuk menyunting); tampilkan ringkasan unit + pejabat, daftar Lampiran, Anggaran (uraian, sumber, nominal, asal angka), daftar Dilewati, daftar Perlu dicek dengan centang bawaan kosong, pilihan penerima BLUD (radio dari entitas level unit; bawaannya `penerimaBludBawaan`), pilihan versi BLUD dari `blud.tersedia` (memilih ulang memanggil server), peringatan, dan info versi BLUD. Perubahan centang/penerima BLUD dihitung ulang lewat `susunDrafPk` tanpa menyimpan. Tombol **Terapkan ke form** memanggil `onTerapkan(draf)`.
- `form-client.tsx`: tombol **Buat otomatis** (PrimaButton `purple`, ikon lucide) hanya saat `form.id === null && bolehUbah`; membuka modal; `onTerapkan` mengisi state form: header unit/nama/jabatan/pangkat/NIP Pertama & Kedua, `lampiran` dan `anggaran` hasil draf dengan `_id: genRowId()`, `urutan` berurutan, tanpa menyimpan ke DB. Sesudah diterapkan tampilkan toast "Form terisi — periksa lalu klik Simpan"; `sidikForm` otomatis berubah sehingga penanda belum tersimpan ikut menyala. Tombol Simpan/Finalisasi tidak berubah.

- [ ] **Step 1: Tulis uji gagal bagian C** — statis: tombol hanya untuk dokumen baru dan `bolehUbah`; modal memanggil endpoint buat-otomatis, menampilkan "Perlu dicek" dengan centang bawaan kosong, memanggil `susunDrafPk`, memakai `PrimaButton`, tidak memanggil POST/PATCH sendiri saat menerapkan; tidak ada `title=` native, tidak ada `window.alert/confirm`.
- [ ] **Step 2: Jalankan uji, pastikan gagal.**
- [ ] **Step 3: Implementasi modal dan pemasangan di `form-client.tsx`.**
- [ ] **Step 4: Jalankan uji + cek token/tooltip** — `npx tsx scripts/test-pk-buat-otomatis.mts` PASS; `npm run check:tokens`; `npm run check:tooltip` PASS.
- [ ] **Step 5: Commit**

```bash
git add app/(dashboard)/perjanjian-kinerja/form/_components/BuatOtomatisModal.tsx app/(dashboard)/perjanjian-kinerja/form/form-client.tsx scripts/test-pk-buat-otomatis.mts
git commit -m "add Buat otomatis preview modal to PK form"
```

---

### Task 9: Verifikasi gabungan dan catatan proyek

**Files:**
- Modify: `CLAUDE.md` (ringkasan fitur + aturan sumber anggaran & Master PJ global, singkat)
- Test: semua uji baru + uji IKI lama

**Interfaces:** tidak ada antarmuka baru.

- [ ] **Step 1: Jalankan seluruh uji fokus** — `npx tsx scripts/test-renaksi-pj.mts`, `npx tsx scripts/test-iki-mirip.mts`, `npx tsx scripts/test-iki-cek-renaksi.mts`, `npx tsx scripts/test-pk-buat-otomatis.mts`, `npx tsx scripts/test-pk-nominal-blud.mts`, `npx tsx scripts/test-pk-lampiran-blud.mts`.
- [ ] **Step 2: Jalankan pemeriksaan proyek** — `npx tsc --noEmit`, `npm run lint`, `npm run check:sql`, `npm run check:tanggal`, `npm run check:tooltip`, `npm run check:tokens`, `npm run check:killswitch` (bila route baru terdaftar di daftar statis; sesuaikan daftarnya).
- [ ] **Step 3: Perbaiki semua kegagalan** tanpa melemahkan uji; ulangi perintah yang gagal saja.
- [ ] **Step 4: Perbarui catatan singkat di `CLAUDE.md`** tentang Master PJ global, tag PJ, IKI mirip, Buat otomatis, dan aturan tidak menggabungkan sumber lintas entitas.
- [ ] **Step 5: Commit**

```bash
git add CLAUDE.md
git commit -m "document PJ master and PK auto-generation rules"
```

---

## Prasyarat lingkungan uji

- Migrasi `docs/migrations/migration-045-renaksi-pj.sql` dijalankan di DB pengembangan sebelum uji yang menyentuh DB; uji DB memakai tahun kotak pasir 2099 dan membersihkan barisnya sendiri.
- Bila DB tidak tersedia, uji murni/statis tetap wajib jalan; uji DB dilaporkan belum dijalankan (jangan diklaim lulus).
