# Cek isian IKI vs Rencana Aksi + tautan otomatis lintas tahun

2026-12-30. **Status: dikerjakan — implementasi Task 1–9 selesai; keputusan pemilik tercatat di §8.** Menjawab
permintaan sesudah duplikasi IKI 2026 → 2027. Lanjutan `CONCEPT-iki-renaksi-lanjutan.md` §7, §9,
§10, `CONCEPT-iki-banding-atasan.md`, dan `CONCEPT-renaksi-terhubung.md`. Nol migrasi.

Catatan implementasi: `DokCek` pada laporan menyertakan `nama`, `nip`, `jabatan`, `jenis`, dan
`version` untuk tampilan (semuanya opsional di modul murni); skema route `terapkan` memakai nama
field `index` lalu route memetakannya ke `indeks` milik modul murni.

Mockup UI (dua pilihan, satu mesin):
`mockup-cek-renaksi-1.html` (laporan penuh) · `mockup-cek-renaksi-2.html` (modal per dokumen).

---

## 1. Masalah

- `duplicateDokumen` (`lib/data/iki.ts`) mengosongkan `renaksi_id` untuk salinan lintas tahun.
  Akibatnya di 2027 spanduk per dokumen (`bandingKartuRenaksi`) tidak punya pasangan dan
  "Dipakai di IKI" (`cakupanRenaksiIki`) menghitung nol — dua alat itu buta.
- Setelah Renaksi 2027 berubah, tidak ada satu tempat untuk memeriksa seluruh kartu 2027 dan
  menimpa kolom yang berbeda.
- Pencocokan berdasarkan teks saja bisa salah tingkat: RHK bawahan bisa sama dengan RHK
  atasan, atau indikator sama muncul di dua cabang Renaksi.

### Jawaban singkat soal FINAL

Aturan "FINAL terkunci" berlaku untuk **dokumen 2027 yang sudah berstatus FINAL saat diterapkan**,
bukan dokumen 2026 yang disalin. Salinan lintas tahun selalu lahir **DRAFT**
(`duplicateDokumen` tidak menulis `status`; default kolom `DRAFT`, `version` 0, `tanggal_ttd`
kosong). Jadi dokumen hasil duplikasi 2027 tetap bisa ditimpa. Yang terkunci hanya dokumen 2027
yang sudah difinalisasi lebih dulu; ia ditampilkan "terkunci" dan dilewati.

---

## 2. Perbaikan tautan — selalu tertaut

1. **Salin lintas tahun** (`duplicateDokumen`): sesudah baris RHK baru dibuat, di dalam transaksi
   yang sama, baca Renaksi tahun tujuan lalu jalankan pemasangan isi bertingkat (§3). Pasangan
   **tunggal** → tulis `renaksi_id`; tidak ketemu/ambigu → tetap `NULL` (tidak ditebak).
   `salinTahun` sudah menyalin atasan → bawahan, jadi pohon tahun tujuan sudah tersedia saat
   dokumen bawahan diproses.
2. **Data 2027 yang sudah terlanjur disalin**: aksi **"Tautkan saja"** di laporan menulis
   `renaksi_id` untuk kartu yang cocok tanpa mengubah isi.
3. **Salin Murni → Perubahan tahun yang sama** tetap membawa tautan seperti sekarang.
4. Efeknya: spanduk per dokumen, "Dipakai di IKI", dan capaian TW hidup lagi untuk 2027.

---

## 3. Mengenali tingkat: pucuk Direktur, atasan, bawahan

Sumber kebenaran tingkat sudah ada, tidak perlu kolom baru:

- Pohon beranda (`susunPohon`, `lib/iki/beranda.ts`): `pucuk` = varian `DIREKTUR`, induk lewat
  `atasan_dokumen_id`, kedalaman baris = tingkat.
- Kartu IKI: grup `no_urut` + `rhk_intervensi` (RHK atasan). `DIREKTUR` tidak punya
  `rhk_intervensi` (kolom tidak ada di form 8 kolom).
- Renaksi: `level` (`tujuan → sasaran → program → kegiatan → sub-kegiatan`) dan rantai
  `induk_indikator_id` (`INDUK_LEVEL`, `lib/renaksi/rantai.ts`).

Aturan pasangan (semua murni, hanya pasangan tunggal):

| Posisi dokumen | Syarat calon baris Renaksi 2027 |
|---|---|
| **Pucuk (DIREKTUR)** | Tanpa `rhk_intervensi`. Calon di baris puncak yang belum jadi milik tingkat lain (bukan turunan baris atasan yang sudah dipasangkan ke dokumen lain). Kunci: RHK + indikator. |
| **Atasan menengah** | `rhk_intervensi` cocok dengan RHK dokumen induk. Calon harus berada di rantai bawah baris Renaksi induk, dan **bukan** baris induk itu sendiri. |
| **Bawahan** | Calon harus turunan baris Renaksi atasan. Baris yang RHK-nya sama dengan RHK atasan ditolak sebagai pasangan kartu bawahan. |

- Kembar = **ambigu**; tidak ada = **tidak ketemu** (kandidat mirip hanya ditampilkan sebagai
  saran, tidak pernah ditautkan atau ditimpa).
- Bila dokumen atasan belum ada/belum punya pasangan Renaksi, pencocokan turun ke teks + RHK
  atasan dan diberi status **"tingkat belum pasti"** — tidak ikut diterapkan otomatis, hanya
  ditampilkan dengan tombol buka editor.
- **Varian `CUSTOM` ikut** (keputusan pemilik 2026-12-30) lewat **peran kolom** (`lib/iki/peran.ts`,
  `itemDariTabel`): hanya kolom bertanda peran yang dibaca, dibandingkan, dan ditimpa. Tanpa kolom
  peran yang ditandai, baris tidak bisa dibaca dan dilaporkan "peran kolom belum ditandai". Aturan
  bertingkat §3 tetap berlaku; RHK atasan dibaca dari peran `rhk_intervensi` (kosong bila kolom itu
  tidak ada). Saat **Samakan + tautkan**, `renaksi_id` per baris CUSTOM ikut disimpan di
  `tabel_custom` sebagai properti sel anchor (mis. sel kolom RHK): ikut berpindah saat baris
  disisip/hapus/dipindah, diabaikan cetak/PDF/Excel, dan didaftarkan di skema sel agar tidak dibuang
  Zod. Baris yang belum punya sel anchor/peran tidak bisa ditautkan dan dilaporkan.

---

## 4. Fitur: cek lalu timpa

- **Dibandingkan**: kolom `rhk` kartu ↔ **Sasaran (Outcome)** Renaksi (`outcome_program` /
  `outcome_kegiatan` / `outcome_sub_kegiatan`, dibaca `bacaRenaksiUntukIki` menjadi `rhk`), `rhk_intervensi`
  (RHK atasan — kunci tingkat, bukan "sasaran" yang ditimpa), indikator, cara hitung (`aspek_b` ↔
  `jenis`), target tahunan, target TW I–IV.
- **Tidak disentuh**: uraian & target aksi TW, formulasi, ekspektasi, data pribadi, header.
- **Status kartu**: `cocok` (tertaut), `cocok belum tertaut`, `beda`, `tidak ketemu`,
  `ambigu`, `peran kolom belum ditandai` (CUSTOM), `terkunci (FINAL)`.
- **Pilihan per kartu**:
  - **Samakan + tautkan** — timpa kolom Renaksi lalu tulis `renaksi_id`.
  - **Tautkan saja** — hanya tulis `renaksi_id`, isi kartu tidak diubah (tidak tersedia untuk
    CUSTOM).
  - **Biarkan** — tidak ada perubahan.
- **Pemilih baris Renaksi langsung** (keputusan pemilik 2026-12-30): kartu `tidak ketemu` atau
  `ambigu` menampilkan pemilih baris Renaksi 2027 langsung di laporan/modal (daftar calon disaring
  tingkat & RHK atasan; bisa cari). Baris yang dipilih orang dikirim sebagai `renaksi_id` manual;
  server tetap memeriksa tahun dan aturan tingkat §3 — pilihan orang tidak memaksa pasangan yang
  melanggar tingkat. Sesudah dipilih, kartu masuk daftar `beda` atau `cocok belum tertaut` dan bisa
  disamakan/ditautkan.
- Penerapan selalu memakai ulang aturan §3 di server saat menyimpan; data dari layar tidak
  dipercaya sebagai sumber isi (teks/nilai target klien diabaikan; klien hanya mengirim id baris
  untuk pemilih manual).
- **DRAFT saja**; FINAL tidak ikut diterapkan dan ditolak `saveDokumen` (`IkiFinalError`).
- **Admin bisa membatalkan final** (keputusan pemilik 2026-12-30): dokumen FINAL menampilkan tombol
  **"Batalkan final"** untuk pemegang `bolehBatalkanFinal` (`lib/constants.ts`). Tombol memanggil
  route yang sudah ada `DELETE /api/iki/[id]/finalize` (izin menu `finalisasi`, audit
  `IKI_UNFINALIZE`, snapshot versi `UNFINALIZE`), lalu laporan dimuat ulang; dokumen menjadi DRAFT
  dan bisa diterapkan. Pengguna lain tetap melihat terkunci.
- **CUSTOM**: perbandingan dan penimpaan hanya pada peran kolom yang ditandai (RHK atasan, RHK,
  indikator, cara hitung/aspek, target tahunan, TW I–IV). Penulisan lewat `saveDokumen` yang sama
  (`tabel_custom`), bukan jalur SQL baru; penulisan sel memakai `isiDariImpor`/`itemDariTabel` agar
  format & gabungan sel tetap. **Samakan + tautkan** pada CUSTOM juga menyimpan `renaksi_id` per baris
  di sel anchor (lihat §3) — disiapkan untuk dokumen form CUSTOM yang muncul di kemudian hari.
- Dua tampilan, satu mesin:
  - **Opsi 1 — Laporan penuh** (`mockup-cek-renaksi-1.html`): satu halaman, dikelompokkan
    menurut pohon jabatan, saring status/pencarian, centang banyak kartu, terapkan ke beberapa
    dokumen DRAFT sekaligus (dengan dialog konfirmasi).
  - **Opsi 2 — Modal per dokumen** (`mockup-cek-renaksi-2.html`): pilih dokumen di pohon kiri,
    lihat perbandingan "Sekarang (IKI) | Renaksi 2027" per kartu, pilih aksi per kartu, satu
    tombol Simpan untuk dokumen itu.
  - Pengguna memilih tampilan lewat sakelar `Laporan | Per dokumen` di beranda; keduanya
    memakai hasil cek yang sama.

---

## 5. Arsitektur (L69 — satu aturan)

| Berkas | Peran |
|---|---|
| `lib/iki/pasangkan-renaksi.ts` (baru, MURNI) | Inti pemasangan bertingkat + pembanding kolom. Dipakai laporan, penerapan, salin lintas tahun, dan impor Excel (`kunciBarisRenaksi`). |
| `lib/iki/cek-renaksi.ts` (baru, MURNI) | Menyusun laporan per dokumen (status, selisih, ringkasan) dari pohon + Renaksi + dokumen. |
| `app/api/iki/cek-renaksi/route.ts` | `GET ?tahun=2027` — baca; `guard()` + izin baca IKI + `ikiRateLimit` + `TahunSchema`. |
| `app/api/iki/cek-renaksi/terapkan/route.ts` | `POST` — tulis; `guard()` + `tolakKecualiEdit('dokumen')` + `ikiRateLimit`; baca ulang dokumen & Renaksi, hitung ulang pasangan, panggil `saveDokumen` per dokumen. |
| `lib/data/iki.ts` | `duplicateDokumen` menautkan hasil salin lintas tahun lewat fungsi murni yang sama; `saveDokumen` tetap satu-satunya penulis (termasuk `tabel_custom` CUSTOM). |
| `lib/iki/peran.ts` | Dipakai ulang untuk CUSTOM: `itemDariTabel` membaca baris per peran kolom; `isiDariImpor` menulis kembali sel per peran. |
| `lib/iki/custom.ts` + `lib/lkjip/tabel.ts` | CUSTOM menyimpan `renaksi_id` per baris di `tabel_custom` (properti sel anchor, opsional); ikut bergeser bersama baris, diabaikan cetak/PDF/Excel, dan didaftarkan di `CellSchema` agar tidak dibuang Zod (LKJIP tidak berubah perilaku). |
| `app/api/iki/[id]/finalize/route.ts` | **Tidak diubah** — tombol "Batalkan final" memakai `DELETE` yang sudah ada (`bolehBatalkanFinal` + menu `finalisasi` + audit `IKI_UNFINALIZE`). |
| `app/(dashboard)/iki/iki-client.tsx` | Tombol "Cek isian vs Renaksi {tahun}" + sakelar tampilan. |
| Komponen laporan Opsi 1 + modal Opsi 2 | Dua tampilan dari satu payload `GET`. |
| `app/api/iki/import-renaksi/route.ts` / `lib/iki/cocokkan-impor.ts` | Impor memakai `kunciBarisRenaksi` dari inti yang sama agar aturan cocok tidak bercabang. |

- **Berhenti di form (L78)**: satu-satunya jalur tulis tetap `saveDokumen` (CAS versi, tolak
  FINAL, cek referensi Renaksi, audit `IKI_UPDATE`). Route terapkan tidak menulis SQL sendiri.
- `bandingKartuRenaksi` tetap dipakai editor; isi pembanding kolom diekstrak ke fungsi bersama
  supaya laporan dan spanduk tidak berbeda pendapat.

---

## 6. Keamanan & race condition

| Risiko | Penanganan |
|---|---|
| Dua pengguna / dua tab menyimpan dokumen sama (lost update, double-submit) | `saveDokumen` mengunci optimistis `version` (CAS) → yang kedua 409 `VERSION_CONFLICT`, UI memuat ulang. Tombol mati selama proses. |
| Renaksi berubah di antara cek dan terapkan (TOCTOU) | Server membaca ulang Renaksi + dokumen saat `POST`, menghitung ulang pasangan; kartu yang pasangannya berubah/hilang dilewati dan dilaporkan — bukan menimpa dengan pasangan lama. |
| Dokumen difinalisasi di antara cek dan terapkan | `saveDokumen` menolak `IkiFinalError` (409); dokumen dilewati. |
| Payload dipalsukan (id dokumen lain, `renaksi_id` tahun lain, teks target palsu) | Route terapkan tidak menerima teks/nilai target dari klien. Klien hanya mengirim `{ dokumen_id, expected_version, pilihan: [{index, aksi, renaksi_id?}] }`; server memvalidasi id dokumen, tahun, hak menu dokumen, dan memilih `renaksi_id` sendiri dari hasil hitung ulang. `renaksi_id` hanya diterima untuk aksi pemilih manual, dan server memeriksa tahun `rencana_aksi.tahun = dokumen.tahun` serta aturan tingkat §3 sebelum memakainya. `saveDokumen` tetap memeriksa keberadaan id Renaksi. |
| Pemilih manual dipakai untuk melewati tingkat | Server memvalidasi baris pilihan terhadap pohon dokumen + rantai Renaksi (`INDUK_LEVEL`) sama seperti pasangan otomatis; pilihan yang melanggar tingkat ditolak 400 dan dilaporkan, bukan ditulis. |
| Pembatalan final disalahgunakan | Tombol hanya tampil untuk `bolehBatalkanFinal`; route `DELETE finalize` memeriksa ulang peran di server (403), izin menu `finalisasi`, batas laju `unfinalize`, dan menulis audit `IKI_UNFINALIZE`. Pembatalan di antara cek dan terapkan tidak berbahaya: `saveDokumen` memakai CAS versi dan membaca status terbaru. |
| CUSTOM: JSON tabel palsu / kolom peran diubah klien | Route terapkan tidak menerima `tabel_custom` dari klien. Server membaca `tabel_custom` tersimpan, menimpa nilai per peran dan `renaksi_id` baris memakai baris Renaksi hasil baca ulang, lalu memanggil `saveDokumen` (validasi skema Zod `TabelCustomSchema` tetap berlaku). |
| IDOR / akses tanpa izin | `guard()` + izin baca IKI di GET; `tolakKecualiEdit(session, 'dokumen')` di POST (pola `_guard.ts`); halaman & tautan dokumen tetap melewati pagar modul masing-masing. |
| DoS / beban | Satu tahun per permintaan; batas laju `ikiRateLimit` (cek ±10/menit, terapkan ±5/menit per pengguna); Zod ketat dengan batas jumlah dokumen (mis. ≤ 100) dan kartu (≤ 500 per dokumen); hitung di memori, tanpa polling. |
| Injeksi / XSS | Kueri lewat tag `sql` berparameter; payload Zod whitelist; teks dirender React (escape bawaan), tanpa `dangerouslySetInnerHTML`; pesan galat generik. |
| CSRF | Semua route tulis memakai cookie sesi yang sama dengan route IKI lain + body JSON `application/json`; mengikuti pola proteksi route tulis yang berlaku (tidak ada endpoint GET yang mengubah data). |
| Kegagalan sebagian pada terapkan massal | Satu transaksi per dokumen (lewat `saveDokumen`); hasil per dokumen dilaporkan (berhasil / 409 / ditolak). Dokumen yang gagal tidak menghentikan dokumen lain; ulang aman karena kartu yang sudah diterapkan tidak lagi muncul sebagai `beda`. |
| Audit | Setiap dokumen yang disimpan menulis `IKI_UPDATE` dengan penanda `cek-renaksi` dan jumlah kartu disamakan/ditautkan; tidak mencatat isi teks lengkap. |
| Auto-link saat salin | Berjalan di transaksi yang sama dengan insert salinan; Renaksi tahun tujuan yang belum ada = tanpa tautan (tidak error). Tidak pernah menandai cocok dari kemiripan skor. |

---

## 7. Uji (TDD) yang direncanakan

`scripts/test-iki-cek-renaksi.mts` (murni, tanpa DB):

1. Pucuk DIREKTUR tanpa `rhk_intervensi` tidak dipasangkan ke baris milik atasan.
2. Atasan menengah: `rhk_intervensi` cocok RHK induk; calon di bawah baris induk; baris induk
   sendiri ditolak.
3. Bawahan: calon turunan atasan; baris ber-RHK sama dengan atasan ditolak.
4. Kembar → `ambigu`; tidak ada → `tidak_ketemu`; kemiripan tidak pernah menghasilkan tautan.
5. Selisih kolom: RHK, indikator, cara hitung, target tahunan, TW I–IV; uraian/target aksi
   tidak ikut terbanding.
6. Salin lintas tahun menulis `renaksi_id` hanya untuk pasangan tunggal; dokumen FINAL tidak
   pernah jadi sasaran terapkan.
7. Pemilih manual: `renaksi_id` tahun lain ditolak; baris yang melanggar aturan tingkat ditolak;
   baris yang sah diterima dan ditautkan.
8. Batalkan final: hanya `bolehBatalkanFinal` yang lolos (403 untuk yang lain, termasuk tanpa izin
   menu `finalisasi`); audit `IKI_UNFINALIZE` tertulis; dokumen menjadi DRAFT dan bisa diterapkan.
9. CUSTOM: baris dibaca lewat peran kolom (`itemDariTabel`), kolom tak bertanda dilaporkan; sel
   ditimpa lewat `isiDariImpor` tanpa mengubah gabungan/format; **Samakan + tautkan** menyimpan
   `renaksi_id` di sel anchor dan tautan itu bertahan setelah baris disisip/dihapus; tanpa kolom
   peran → status `peran belum ditandai`.

Uji route (pola kotak pasir tahun 2099 seperti suite IKI lain): 403 tanpa izin edit, versi
berubah (hasil `bentrok`), penolakan Renaksi tahun lain, pemilih manual divalidasi server, batalkan
final ditolak bukan-Admin, laporan/ekspor Excel-PDF dijaga izin menu Unduh.

Tindak lanjut: laporan hasil terapkan bertahan lintas muat ulang di panel dengan tombol Batalkan
(pulihkan snapshot `iki_versi` berpemicu `CEK_RENAKSI`), ekspor Excel/PDF lewat
`GET /api/iki/cek-renaksi/export`, lencana jumlah selisih pada tombol di beranda, tombol "Pilih
semua beda"/"Biarkan semua" per dokumen, dan lencana pemicu `CEK_RENAKSI` di riwayat versi editor.

---

## 8. Keputusan pemilik (2026-12-30)

| # | Pertanyaan | Keputusan |
|---|---|---|
| 1 | Opsi UI | **Keduanya** — Opsi 1 (laporan penuh) dan Opsi 2 (modal per dokumen), satu mesin, sakelar `Laporan \| Per dokumen`. |
| 2 | "Sasaran" pada permintaan awal | **Kolom "Sasaran (Outcome)" di Renaksi** (`outcome_program` / `outcome_kegiatan` / `outcome_sub_kegiatan`, dibaca `bacaRenaksiUntukIki` menjadi `rhk`). Yang dibandingkan/ditimpa adalah kolom `rhk` kartu IKI (outcome). Bukan menu Master Sasaran, bukan `rhk_intervensi` (RHK atasan yang hanya jadi kunci tingkat). |
| 3 | FINAL | Tampil terkunci dan dilewati; **Admin punya tombol "Batalkan final"** (reuse `DELETE /api/iki/[id]/finalize`), sesudah itu dokumen menjadi DRAFT dan bisa diterapkan. |
| 4 | Kartu "tidak ketemu/ambigu" | **Langsung beri pemilih baris Renaksi** di laporan/modal; server tetap memeriksa tahun + aturan tingkat. |
| 5 | Auto-link saat salin lintas tahun | **Langsung aktif** untuk pasangan tunggal (usulan disetujui). |
| 6 | Varian CUSTOM | **Ikut** lewat peran kolom (dibaca, dibandingkan, ditimpa). Saat **Samakan + tautkan**, `renaksi_id` per baris ikut disimpan di `tabel_custom` (properti sel anchor) — siap untuk dokumen form CUSTOM yang mungkin muncul nanti. |
