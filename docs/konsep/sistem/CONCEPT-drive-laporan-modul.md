# Konsep: Laporan semua modul otomatis di Google Drive (Excel & Word)

Status: **Tahap 0, 1, 2 SELESAI** (2026-12-01): mesin + BLUD lengkap (DPA, DPA Perubahan, Pergeseran, Rekap PJ, Realisasi per PJ, SPJ) + IKI + PK. LKJIP lewat tombol (§13). **Tahap 4 E-Anggaran SELESAI di laptop pengembang** (2026-12-02, §14), belum diuji di server. **Usulan, Rencana Aksi, tautan "Buka di Drive" SELESAI** (lokal, §14) — semua menunggu uji di server kantor.
Asal: permintaan pemilik — "semua modul berkasnya bisa ditaruh di GD seperti BBA, otomatis, Word atau Excel, PDF tidak usah, supaya data bisa diakses di mana saja karena webnya lokal".
Kelanjutan pilihan **A. Drive saja** di `docs/konsep/sistem/CONCEPT-akses-luar-kantor.md` §2 ("BBA §5B, modul lain menyusul").

---

## 1. Masalahnya

PRIMA hidup di laptop kantor (intranet, mati tiap malam). Di luar kantor tidak ada yang bisa melihat angka DPA, rekap E-Anggaran, dokumen PK, dan lainnya, kecuali seseorang mengunduh lalu mengirimnya manual.

BBA sudah menyelesaikan ini untuk dirinya sendiri: cron `bba-drive` menulis "BBA {tahun} — Rencana s.d. Pengadaan", "Penawaran Rekanan", dan KIB ke folder **07 Laporan Buku Besar Aset**. Berkasnya:
- selalu terbaru;
- ditimpa di tempat, jadi tautannya tetap;
- hanya dikirim bila isinya berubah.

Konsep ini membawa cara yang sama ke modul lain. Yang dipakai: hanya **Excel & Word, tanpa PDF**. Arahnya **satu arah**: PRIMA → Drive.

## 2. Yang sudah ada dan dipakai ulang (bukan dibangun baru)

| Bagian | Sudah ada di | Dipakai untuk |
|---|---|---|
| Kirim hanya bila isi berubah + menunggu isi diam 2 menit | `putuskanKirim`, `JEDA_DIAM_MS` (`lib/bba/drive-kirim.ts`) | semua berkas |
| Timpa berkas di tempat; id hilang/terhapus → buat baru | `timpaDiTujuan` (`lib/services/drive-catatan.ts`) | semua berkas |
| Folder induk + subfolder otomatis, satu pintu folder | `folderUntuk`, `NAMA_SUBFOLDER` (`lib/services/drive-tujuan.ts`) | tujuan baru §4 |
| Folder bersusun diingat lewat kunci, bukan nama | `drive_folder_catatan` (Tahap G arsip) | jalur modul/tahun |
| Kunci pengirim NOWAIT, batas langkah/waktu per putaran | `kunciPengirim`, `BATAS_LANGKAH_ARSIP` | mesin umum |
| Cron ber-`CRON_SECRET`, tidak memeriksa sakelar pemeliharaan | `app/api/cron/bba-drive` | cron baru |

**Penyusun berkasnya pun sebagian besar sudah ada dan terpisah dari tombol unduh.** Aturan proyek: unduhan yang diunggah ke Drive WAJIB isi yang sama persis dengan tombol Unduh — satu penyusun, dua pemakai (L78).

## 3. Daftar berkas per modul

Kolom "Penyusun" menyebut apa yang sudah ada. "Siap di server" = bisa dijalankan cron tanpa peramban.

| Modul | Berkas di Drive | Format | Penyusun yang ada | Siap di server? | Pekerjaan |
|---|---|---|---|---|---|
| **BBA** | Rencana s.d. Pengadaan / tahun · Penawaran · KIB | Excel | sudah jalan | ✅ | tidak ada (tetap di 07, lihat §9 butir 6) |
| **BLUD** | DPA versi berlaku / tahun | Excel | `buatWorkbookDpa` (`lib/blud/export/dpa-dokumen.ts`) | ✅ | pemuat data server (sudah ada: `getDpaByDate` + `sumberPaguTahun`) |
| | DPA Perubahan (Lengkap) bila tahun itu ber-Perubahan | Excel | `buatWorkbookDpaPerubahan` | ✅ | idem |
| | Pergeseran versi berlaku / tahun | Excel | `buatWorkbookPergeseran` | ✅ | idem |
| | Rekap Penanggung Jawab | Excel | `buatWorkbookRekapPj` | ✅ | idem |
| | Realisasi per PJ (s.d. bulan berjalan) | Excel | `buatWorkbookRealisasiPj` | ✅ | idem |
| | SPJ / Buku Kas per bulan | Excel | `buatWorkbookSpj` | ✅ | hanya bulan yang sudah Tutup Kas (§9 butir 2) |
| **E-Anggaran** | Rekap s.d. bulan berjalan / tahun | Excel | `rekapAoa`/`hitungRekap` + `muatBahanRekap` | ⚠️ | `muatBahanRekap` menerima `ambil` (fetch). Server perlu `ambil` yang memanggil data layer langsung, tanpa rumus kedua |
| | Detail per sumber dana (12 bulan = 12 lembar) | Excel | `kopDetail` + penyusun Detail | ⚠️ | idem; satu berkas per sumber, bukan per bulan |
| | RKO/SSK per sumber, versi berlaku | Excel | `dokSsk` | ⚠️ | idem |
| **Rencana Aksi** | Cetak gabungan / tahun | Excel | `buatWorkbookGabungan` | ❌ | penyusun ada di berkas `'use client'` (`rencana-aksi/_lib/exports.ts`) → `dok*`/`buatWorkbook*` dipindah ke `lib/renaksi/` |
| | Data Entry per level | Excel | `buatWorkbookList` | ❌ | idem |
| **PK** | Dokumen FINAL | Word | `pk_dokumen.generated_file` (tersimpan saat Finalisasi) | ✅ | cukup unggah blob tersimpan; dikirim sekali, karena FINAL tidak berubah |
| **IKI** | Per dokumen | Excel | `buildIkiExcelBytes` (`lib/iki/export-excel.ts`) | ✅ | pemuat `IkiGridDokumen` dari server |
| **LKJIP** | Per dokumen, isi terkini | Word | `generateLkjipDocx` (`lib/lkjip/docgen.ts`) | ✅ | berat (gambar dari Drive): jeda diam lebih panjang (§5) |
| | Arsip per versi | Word (+PDF lama) | sudah ke Drive (`lkjip_arsip`) | ✅ | tetap; tidak disentuh |
| **Usulan** | Rekap usulan / tahun | Excel | `buatWorkbookUsulan` (`usulan-kebutuhan/_exports.ts`) | ⚠️ | pemuat data server; lampiran sudah di 05 |
| Dashboard, Admin | — | — | — | — | **tidak ikut**: Dashboard hanya ringkasan layar, Admin berisi data akun |

**PDF tidak dikirim** (keputusan pemilik). Akibatnya PK/LKJIP di Drive hanya Word, dan PDF tetap lewat tombol di PRIMA.

## 4. Susunan folder di Drive

Satu tujuan baru `laporan_modul` → subfolder **08 Laporan Modul**, bersusun per modul lalu tahun:

```
PRIMA (folder induk)
├─ 07 Laporan Buku Besar Aset        ← tetap (BBA, dua arah)
└─ 08 Laporan Modul
   ├─ BLUD/2026/   DPA 2026 — versi berlaku.xlsx · Pergeseran 2026 — versi berlaku.xlsx · Rekap PJ 2026.xlsx · Realisasi per PJ 2026.xlsx · SPJ/…
   ├─ E-Anggaran/2026/   Rekap 2026.xlsx · Detail BLUD 2026.xlsx · RKO GAJI 2026.xlsx · …
   ├─ Rencana Aksi/2026/   Cetak Renaksi 2026.xlsx · Data Entry …
   ├─ PK/2026/   <Unit> — <Jenis> FINAL.docx
   ├─ IKI/2026/   Murni/ · Perubahan/
   ├─ LKJIP/2026/   <judul>.docx
   └─ Usulan/2026/   Rekap Usulan 2026.xlsx
```

- **Nama berkas tetap.** Versi/tanggal ditulis di kop berkas, bukan di nama, supaya tautan yang dibagikan tidak putus.
- Riwayat isi lama ada di **riwayat revisi Drive**. Satu pengecualian: berkas yang mewakili dokumen sah (PK FINAL, IKI FINAL) diberi `keepRevisionForever`.
- **Catatan yang dihapus di PRIMA** (IKI/LKJIP/PK dihapus) → berkasnya **dipindah** ke `…/_Dihapus/`, tidak dihapus. Ini prinsip yang sama dengan arsip lampiran: PRIMA tidak pernah menghapus berkas Drive.

## 5. Mesin umum (Tahap 0)

**Penyedia per modul.** Pola `PENYEDIA_ARSIP`. Tiap modul mendaftarkan satu penyedia:

```ts
type BerkasLaporan = {
  kunci: string            // 'blud:dpa:2026', 'iki:dok:123' — identitas, bukan nama
  modul: string; jalur: string[]; nama: string; mime: 'xlsx' | 'docx'
  jejak: string            // MURAH: version/updated_at/COUNT dari DB — untuk melewati tanpa menyusun
  tulis(): Promise<{ buffer: Buffer; sidik: string }>  // sidik = hash DATA (bukan buffer: exceljs menulis cap waktu)
  diamMs?: number          // bawaan 2 menit; LKJIP Word 10 menit
}
```

**Alur satu putaran** (`/api/cron/drive-laporan`, tiap 10 menit):
1. Kunci pengirim NOWAIT. Kalau sedang jalan, putaran ini dilewati.
2. Kumpulkan berkas dari penyedia yang **dinyalakan** (§7).
3. Untuk tiap berkas:
   - `jejak` sama dengan kiriman terakhir → lewati tanpa menyusun apa pun;
   - kalau beda → `tulis()` → `putuskanKirim` (sidik + jeda diam) → `timpaDiTujuan` dengan jalur bersusun.
4. Batas per putaran: 60 berkas / 90 detik, dan **maks. 3 Word LKJIP**. Sisanya putaran berikutnya.

Dua lapis (jejak dulu, baru sidik) itu wajib. Tanpa itu, cron tiap 10 menit menyusun ulang ±150 berkas, termasuk Word LKJIP yang menarik gambar dari Drive.

**Status per berkas di tabel**, bukan satu JSON `app_config` seperti BBA. BBA cukup dengan JSON karena berkasnya cuma beberapa; di sini ratusan (IKI/PK per dokumen).

```sql
CREATE TABLE drive_laporan (
  kunci        VARCHAR(160) PRIMARY KEY,
  modul        VARCHAR(32)  NOT NULL,
  file_id      VARCHAR(128) NULL,
  jejak        VARCHAR(64)  NULL,
  sidik        VARCHAR(64)  NULL,
  md5          VARCHAR(32)  NULL,
  berubah_pada DATETIME NULL,   -- jeda diam
  terkirim_pada DATETIME NULL,
  galat        VARCHAR(500) NULL,
  tertimpa_luar DATETIME NULL   -- §6
);
```

Butuh migrasi `migration-drive-laporan.sql` dan entri di `schema-mysql.sql`.

**Sengaja tidak:** jalur Simpan modul mana pun TIDAK menyentuh Drive. Sama seperti BBA: satu panggilan Google yang lambat tidak boleh menahan kunci simpan (L84).

## 6. Satu arah: suntingan di Drive

BBA dua arah karena perencanaan memang dikerjakan rekan di Drive. Modul lain **satu arah**: berkas Drive = salinan baca.

- **Siapa boleh menyunting = pengaturan berbagi folder di Google Drive** (keputusan pemilik §9 butir 4). Dibagikan sebagai *Viewer* = tidak bisa menyunting. PRIMA TIDAK mengunci lembar dan TIDAK memasang `contentRestrictions`: kunci kedua di dalam berkas hanya membingungkan orang yang memang diberi hak *Editor*, dan mengunci-lepas tiap kiriman menambah tiga panggilan Google per berkas.
- Tiap Excel diberi lembar **"Tentang berkas ini"**: salinan otomatis PRIMA, jam kiriman, sumber data, dan kalimat "perubahan di sini akan tertimpa kiriman berikutnya, ubah di PRIMA".
- **Kalau tetap disunting** (md5 Drive ≠ kiriman terakhir): kiriman berikutnya tetap menimpa, tapi waktu & penyuntingnya dicatat dan kartu Admin menyebutnya; versi suntingan ada di riwayat revisi Drive. Tidak ditahan seperti BBA, sebab tidak ada jalan untuk membawanya balik.
- **Pengecualian yang sudah ada:** Excel DPA BLUD membawa penanda unduhan (impor-balik, Tahap 5 DPA Perubahan). Jadi berkas Drive bisa diunduh, disunting, lalu dimasukkan lewat **Impor** di PRIMA. Itu jalan dua arah yang sudah dijaga pagarnya.

## 7. Pengaturan & layar

**Admin Panel → Drive & Backup**, kartu baru "Laporan modul di Drive" (SUPER_ADMIN):
- sakelar per modul, **bawaan MATI**;
- jumlah berkas, terakhir terkirim, galat, berkas yang tertimpa dari luar;
- tombol **Kirim sekarang**, satu logika dengan cron (L78).

Di layar modul ada tautan kecil **"Buka di Drive"** di samping tombol Unduh, bila berkasnya sudah terkirim. Tautan ini memakai pagar yang sama dengan tombol Unduh: yang tak boleh mengunduh tidak diberi tautan.

Satu kalimat jujur di kartu Admin: **"Berkas di Drive tidak tunduk pada hak akses PRIMA."** Siapa pun yang punya akses folder bisa membuka semua isinya.

## 8. Keamanan & privasi

Ini bagian yang paling berubah dibanding PRIMA.

| Risiko | Di PRIMA | Di Drive | Penanganan |
|---|---|---|---|
| Izin per modul/menu | dijaga `app_access` + izin menu | hilang — akses folder = akses semua | folder induk WAJIB Restricted; bagikan **per subfolder modul** ke akun Google tertentu (bukan "siapa pun yang punya tautan") |
| Usulan per sub-bidang | unduhan lampiran dibatasi sub-bidang | rekap berisi semua sub-bidang | Usulan hanya rekap; lampiran tetap lewat 05 (sudah ada) |
| Data pribadi (nama + NIP) | Master Pejabat hanya SA/Admin | PK/IKI memuat nama & NIP pejabat (dokumen resmi) | diterima (memang isi dokumen); Master Pejabat & Pejabat SPJ sendiri TIDAK dikirim |
| Akun & audit | Admin Panel | — | tidak pernah dikirim |
| Kebocoran tautan | — | tautan berbagi publik | panel Uji Drive sudah memeriksa akses folder induk; tambahkan peringatan bila subfolder 08 "Anyone with link" |

Pilihan "bagikan per subfolder" bisa dilakukan pemilik manual di Drive. Membuatnya dari PRIMA (`permissions.create`) bisa menyusul.

## 9. Keputusan pemilik (2026-12-01)

| # | Pertanyaan | Keputusan |
|---|---|---|
| 1 | DRAFT ikut? | IKI & LKJIP ikut DRAFT; PK hanya FINAL |
| 2 | Tahun mana? | tahun berjalan & tahun depan terus diperbarui; tahun lalu dikirim sekali (sesudah terkirim tidak dikirim lagi) — **diubah 2026-12-02**: tahun lalu tetap diperbarui sampai 31 Maret, sesudahnya beku (`tahunBekuSebelum`) |
| 3 | SPJ/Buku Kas BLUD | semua bulan, **termasuk bulan berjalan** |
| 4 | Kunci berkas | **ikut pengaturan berbagi folder di Google Drive** (Viewer/Editor), PRIMA tidak mengunci (§6) |
| 5 | Akses folder | dibagikan **per subfolder modul**, rapi. PRIMA menampilkan tautan tiap subfolder modul di kartu Admin supaya pemilik membagikannya dari Drive |
| 6 | BBA | tetap di 07, mesinnya sendiri |
| 7 | Frekuensi | 10 menit, jeda diam 2 menit (LKJIP 10 menit) |

## 10. Tahapan

| Tahap | Isi | Butuh migrasi | Catatan |
|---|---|---|---|
| **0** | Mesin umum: tujuan `laporan_modul`, `drive_laporan`, cron `drive-laporan`, kartu Admin, jalur folder bersusun, pindah ke `_Dihapus` | ✅ `migration-drive-laporan.sql` | `putuskanKirim` dari BBA dipakai apa adanya; BBA tidak disentuh |
| **1** | BLUD: DPA, Pergeseran, DPA Perubahan, Rekap PJ, Realisasi per PJ, SPJ bulan tertutup | — | penyusun sudah server-siap; paling cepat memberi hasil |
| **2** | IKI per dokumen + PK FINAL | — | PK = unggah blob; IKI pemuat grid server |
| **3** | LKJIP Word terkini | — | jeda 10 menit, maks. 3 per putaran |
| **4** | E-Anggaran: Rekap, Detail per sumber, RKO | — | `ambil` server untuk `muatBahanRekap` (satu rumus dengan layar) |
| **5** | Rencana Aksi + Usulan | — | pindahkan penyusun Renaksi keluar dari `'use client'` (L69: tombol Unduh ikut memakai lib baru di commit yang sama) |

Tiap tahap:
- uji regresi: isi berkas Drive = isi tombol Unduh, dibandingkan sel per sel dari penyusun yang sama;
- uji "jejak sama → tidak menyusun", "isi sama → tidak mengirim", "dihapus → pindah ke `_Dihapus`";
- uji Drive tiruan seperti `test-arsip-folder`.

**Harus diuji di Drive sungguhan sebelum dinyatakan selesai:**
- jalur folder bersusun di bawah folder induk buatan pemilik (scope `drive.file`);
- `keepRevisionForever`;
- `contentRestrictions.readOnly`;
- lama `generateLkjipDocx` untuk dokumen bergambar di laptop kantor.

## 11. Yang sengaja di luar konsep ini

- **PDF** (keputusan pemilik).
- **Membawa suntingan Drive balik** untuk modul selain BBA. Satu-satunya jalan balik tetap Impor yang sudah ada (DPA, Renaksi, IKI, RKO).
- **Mengisi data dari luar kantor.** Itu pilihan B/C di `CONCEPT-akses-luar-kantor.md`; Drive hanya untuk MELIHAT.
- Dashboard dan Admin Panel.

## 12. Catatan pelaksanaan (2026-12-01)

**Selesai** (Tahap 0 + yang mudah):
- Mesin `lib/data/laporan-drive.ts` + aturan murni `lib/shared/laporan-drive.ts`; tabel `drive_laporan` (`migration-drive-laporan.sql`); cron `/api/cron/drive-laporan`; kartu Admin "Laporan modul di Drive" (sakelar per modul, Kirim sekarang, tautan folder tiap modul untuk dibagikan).
- Folder bersusun memakai `buatPenjaminJalur` yang DIKELUARKAN dari perapi arsip — satu aturan untuk keduanya.
- BLUD: DPA (Ringkas, ber-penanda impor-balik), DPA Perubahan Lengkap (bila versi terakhir Perubahan), Pergeseran, SPJ tiap bulan yang berisi. IKI: tiap dokumen DRAFT & FINAL, folder Murni/Perubahan; dokumen yang belum bisa dicetak dicatat, tidak dicoba ulang sampai berubah. PK: Word FINAL tersimpan apa adanya.
- Jejak BLUD per tahun ikut `SUM(version)` transaksi & bukti setor: `updated_at` berbutir detik, suntingan dalam detik yang sama dengan pembacaan sebelumnya tidak akan terlihat dari `updated_at` saja.

**Ditemukan saat diuji:** subfolder "08" sempat dibuat di dalam transaksi pengirim → saling-kunci dengan kunci celah `blud_locks` (pembuat subfolder memegang `drive_folder:otomatis` di transaksinya sendiri). Kini akar disiapkan SEBELUM kunci pengirim.

**Belum / sengaja tidak:**
- LKJIP, E-Anggaran, Rencana Aksi, Usulan (Tahap 3–5).
- `keepRevisionForever` untuk berkas FINAL belum dipasang.
- PK di Drive tanpa lampiran BLUD per PJ (lampiran itu dipilih versinya saat unduh).
- Belum diuji di Drive sungguhan: folder bersusun di bawah folder induk buatan pemilik, deteksi suntingan luar (md5 sejak audit 2026-12-02).

**Susulan (hari yang sama) — BLUD Rekap PJ & Realisasi per PJ:**
- Rekap PJ DPA & Pergeseran: konteks audit (versi sebelum, tahun lalu, DPA acuan, label PK) dibaca dari DB dengan aturan yang SAMA dengan layar Cetak — `versiSebelumnya`/`acuanPergeseranPj` (`lib/blud/rekap-pj.ts`) dipakai `muatKonteksPj` layar dan penyedia. Jejaknya ikut jejak tahun lalu. Versi tanpa satu baris ber-PJ dicatat "belum bisa disusun".
- Realisasi per PJ: isi route `GET /api/blud/realisasi/pagu` pindah ke `bacaPaguRealisasi` (`lib/blud/pagu-realisasi.ts`) — route DAN Drive memanggilnya; argumen unduhan lewat `argEksporPj` (layar mengoper rekap tabelnya sendiri). Tahun berjalan s.d. bulan ini (bulan ikut jejak), tahun lalu s.d. Desember.
- Ditemukan saat diuji: dokumen "belum bisa disusun" (IKI tanpa RHK) dicoba ulang tiap putaran — aturan "jejak sama = lewati" dulu mensyaratkan berkas sudah ada di Drive. Kini berlaku juga untuk catatan `lewat`.
- Label PJ Form PK (`pk_unit_kerja`) TIDAK ikut jejak: mengubahnya saja tidak memperbarui catatan audit Rekap PJ di Drive sampai data BLUD tahun itu berubah. **Ditutup 2026-12-02**: md5 label PK (`getLabelPjDipakaiPk`) ikut jejak Rekap PJ.

**Audit 2026-12-02 (dua perbaikan, nol migrasi):**
- Suntingan luar kini ditentukan **md5 saja** (pola BBA `periksaLuar`), bukan md5 + `lastModifyingUser.me === false`. Akun Google yang dipakai PRIMA sering sama dengan akun yang dipakai orang kantor membuka Drive — suntingan tangan dengan akun itu dulu tidak tercatat sama sekali. Nama penyunting tetap disebut apa adanya.
- Catatan "belum bisa disusun" kini ikut mencatat **nama** (berkas yang sudah ada di Drive diganti namanya dulu). Dulu dokumen setengah jadi yang berganti nama (mis. jabatan IKI dibetulkan) disusun ulang tiap putaran cron, dan tiap putaran menulis audit `DRIVE_LAPORAN_KIRIM` — 144 baris sehari sampai dokumennya lengkap.
- Regresi: `test-drive-laporan.mts` D7b, D7c, D10b; 3 uji mutasi tertangkap.
- **Keputusan pemilik butir 2 diubah:** "tahun lalu dikirim sekali" membuat berkas tahun lalu berhenti diperbarui tepat 1 Januari — SPJ Desember yang diinput Januari, Pergeseran penutup, IKI Perubahan yang difinalkan Januari tidak pernah sampai ke Drive. Kini tahun lalu tetap diperbarui s.d. 31 Maret (`BULAN_TUTUP_TAHUN_LALU`, `tahunBekuSebelum` di `lib/shared/laporan-drive.ts`), sesudahnya beku. Uji A9b, D12b.
- **Ditemukan di server kantor (uji 2026-12-02):** jejak Rekap PJ = jejak tahun ini + `:` + jejak tahun lalu = 65 huruf, kolom `jejak` 64. Tombol Kirim sekarang mengunggah berkasnya lalu INSERT ditolak ("Data too long") → berkas tak tercatat, tiap putaran melahirkan salinan kembar; di jalur cron INSERT penundaan bahkan di luar `try`, jadi SELURUH putaran gagal. Uji lokal tidak menangkapnya karena kotak pasir tidak punya DPA tahun lalu. Kini jejak & nama dirapikan SEKALI di mesin untuk semua penyedia (`jejakAman` → md5 bila > 64, `namaAman` → potong ke 255 dengan ekstensi tetap: PK unit 120 + nama 120 + tanggal bisa 261). Uji B0, D5a (kotak pasir kini berisi DPA tahun lalu).

## 13. LKJIP — unggah lewat tombol, bukan cron (keputusan pemilik 2026-12-01)

Tidak otomatis: berkas naik ke Drive saat **Simpan Versi** atau **Finalisasi** ditekan (dua tombol yang sudah ada), selalu, tanpa centang.

| Tombol | Unggahan |
|---|---|
| Simpan Versi | arsip versi (Word + PDF, seperti sebelumnya, folder "02 LKJIP") + **"<judul> - terkini.docx"** ditimpa di `08 Laporan Modul/LKJIP/<Tahun>` (Word saja — PDF ± 10 detik LibreOffice tiap simpan) |
| Finalisasi | arsip versi "Final" + "terkini" + **"<judul> - FINAL.docx"** + **"<judul> - FINAL.pdf"** |

- Word & PDF salinan = buffer yang SAMA dengan arsip versinya (`arsipkanVersi` → `salinLaporanLkjip`), tanpa merakit ulang. Unggahnya lewat `tulisBerkasLaporan` — jalur & catatan status (`drive_laporan`) yang sama dengan cron, jadi kartu Admin menyebutnya (lencana MANUAL, tanpa sakelar).
- Simpan Versi tanpa perubahan isi = tidak diunggah ulang (sidik isi Word tanpa docProps).
- Gagal unggah tidak menggagalkan versi/Finalisasi; sebabnya disebut di audit `LKJIP_DRIVE_ARCHIVE` dan kartu Admin (galat LKJIP). **Sejak 2026-12-22** arsip dikerjakan sesudah jawaban (`after()`): toast Simpan Versi/Finalisasi langsung menyebut versi tersimpan + arsip Drive diproses di latar belakang, jadi layar tidak menunggu LibreOffice/Drive.
- Dokumen dihapus: ~~berkas di Drive dibiarkan~~ **sejak 2026-12-02** salinan "terkini"/FINAL-nya dipindah ke `LKJIP/_Dihapus` oleh route hapus (`pindahkanLaporanLkjip`, sesudah dokumennya terhapus, tidak pernah melempar; hasilnya ikut audit `LKJIP_DELETE`). Arsip versi di folder "02 LKJIP" tetap dibiarkan (kebijakan arsip LKJIP yang sudah ada).
- Satu kunci `drive_laporan:lkjip` untuk semua salinan LKJIP (Simpan Versi, Finalisasi, hapus): dua Simpan Versi bersamaan dulu masing-masing mengunggah "terkini" baru (berkas kembar); dua dokumen setahun yang disimpan bersamaan pertama kali sama-sama membuat folder tahunnya (INSERT `drive_folder_catatan` kedua gagal); Simpan Versi yang masih berjalan saat dokumen dihapus bisa menulis ulang berkas yang sedang dipindah. Folder induk disiapkan sebelum kunci (pola `kirimLaporanModul`).

## 14. Tahap 4–5 + tautan "Buka di Drive" (keputusan pemilik 2026-12-02)

Pemilik memakai semua saran: urutan **E-Anggaran → Usulan → Rencana Aksi → tautan "Buka di Drive"**, dikerjakan di laptop pengembang dulu; uji di server kantor menunggu pemilik.

**E-Anggaran** (`E-Anggaran/<Tahun>/`):

| Berkas | Isi | Penyusun |
|---|---|---|
| `Rekap E-Anggaran <tahun>.xlsx` | Rekap semua sumber, versi BERLAKU, s.d. bulan berjalan (tahun lalu/depan s.d. Desember), kedalaman S/D Uraian SSK (bawaan layar Cetak) | `buatWorkbookRekap` ← `dokRekap` (tombol Unduh Rekap) |
| `Rekap E-Anggaran <tahun> - Murni.xlsx` | sama, versi MURNI — hanya bila ada sumber yang sudah punya Perubahan (sesudah Perubahan dua-duanya dokumen sah) | idem |
| `Rekap Indikator E-Anggaran <tahun>.xlsx` | Rekap per Indikator Renaksi, versi BERLAKU — hanya bila ada item SSK bertanda indikator (`kinerja_master.renaksi_indikator_id`) | `buatWorkbookRekapIndikator` ← `dokRekapIndikator` (tombol Unduh Excel Rekap per Indikator) |
| `Rekap Indikator E-Anggaran <tahun> - Murni.xlsx` | sama, versi MURNI — hanya bila ada sumber yang sudah punya Perubahan | idem |
| `Realisasi/Realisasi <SUMBER> <tahun>.xlsx` | Detail per sumber: satu blok per bulan (bulan berdata s.d. bulan rekap) + lembar Data, versi berlaku | `buatWorkbookRealisasi` (tombol Unduh Detail) |
| `RKO/RKO <SUMBER> <tahun>.xlsx` | RKO versi terbaru tiap sumber | `buatWorkbookSsk` (tombol Unduh RKO) |
| `RKO/RKO <SUMBER> <tahun> - Murni.xlsx` | RKO MURNI bila sumber itu sudah punya Perubahan (Murni terkunci → praktis terkirim sekali) | idem |

- Bahan dibaca lewat `muatBahanRekap` dengan `ambil` SERVER (`ambilKinerjaServer`, `lib/data/kinerja-baca.ts`) yang memanggil fungsi yang SAMA dengan route `GET /api/kinerja/realisasi` dan `GET /api/kinerja/ssk/versi-list` — isi kedua route pindah ke `bacaRealisasiKinerja`/`bacaVersiListSsk` (L78: satu pembaca, dua pemakai). Tidak ada rumus Rekap kedua.
- Jejak per tahun: `kinerja_ssk`, `kinerja_realisasi`, foto realisasi versi final, tutupan bulan + bulan rekap. Khusus Rekap Indikator, jejak ikut berubah bila penanda `kinerja_master.renaksi_indikator_id` atau label indikator Renaksi berubah.

**Usulan** (`Usulan/<Tahun>/Rekap Usulan <tahun>.xlsx`): semua usulan tahun itu yang **sudah sampai ke perencanaan**, semua statusnya (kolom status ada di berkas) — lingkupnya = daftar Admin di `GET /api/usulan` (Draft & yang masih di tahap Bidang belum jadi usulan rumah sakit, jadi tidak ikut), lembar Ringkasan + satu lembar per sub-bidang — `buatWorkbookUsulan` yang sama dengan tombol Excel. Baris "Dicetak <tanggal>" TIDAK ditulis di salinan Drive (isi sama = sidik sama; tanggal kiriman ada di riwayat Drive). Lampiran tidak ikut (tetap di 05, terbatas sub-bidang). **Folder Usulan berisi usulan SEMUA sub-bidang** — bagikan hanya ke pimpinan/perencanaan (kartu Admin menyebutnya).

**Rencana Aksi** (`Rencana Aksi/<Tahun>/`): **Cetak gabungan** + **Matriks Bulanan** per tahun. Data Entry per level tidak dikirim (isinya tercakup Cetak gabungan). Penyusunnya dipindah dari berkas `'use client'` ke `lib/renaksi/`, dan tombol Unduh di layar memakai lib baru itu di commit yang sama (L69).

**Tautan "Buka di Drive"** (§7): satu komponen bersama di samping tombol Unduh tiap modul, menuju BERKAS-nya (bukan folder). Tampil hanya bila (a) berkas itu sudah tercatat terkirim (`drive_laporan.file_id`, belum dipindah ke `_Dihapus`) dan (b) penanya lolos pagar yang sama dengan tombol Unduh modul itu. Akses Drive sendiri tetap milik Google: tautannya berketerangan "perlu akses folder Drive modul ini".

**Pelaksanaan Tahap 4 (2026-12-02):** `lib/data/laporan-drive-kinerja.ts` + `lib/data/kinerja-baca.ts`. Kop RKO kini menyebut versi ("SSK MURNI"/"SSK PERUBAHAN-1") di baris keterangan — juga untuk tombol Unduh RKO di layar (kepala tabel tetap baris 7, Import RKO tidak terpengaruh). Label baris total Rekap satu konstanta `LABEL_TOTAL_REKAP` (layar Cetak, LKJIP tertaut, Drive). Regresi `test-drive-laporan.mts` bagian E (E1–E10), 7 uji mutasi tertangkap — satu (saringan bulan/sumber Realisasi) sempat LOLOS karena data uji cuma satu bulan satu sumber; kini ada Februari GAJI & Maret BLUD.

**Pelaksanaan Usulan (2026-12-02):** `lib/data/laporan-drive-usulan.ts` (`bacaRekapUsulan`: header + item dibentuk lewat JSON persis seperti yang diterima layar). Penyusun `buatWorkbookUsulan` dapat parameter `keterangan` — tombol Unduh tetap "Dicetak <tanggal>", Drive menulis keterangan tetap (tanggal yang berganti tiap hari = revisi Drive kembar tiap hari). Regresi bagian F (F1–F7), 2 uji mutasi tertangkap. Ikut dibetulkan: dua pemeriksaan basi di `test-tanggal-date` (B5, D2 — kodenya sudah pindah, ujinya masih mencari di tempat lama).

**Pelaksanaan Rencana Aksi (2026-12-02):** penyusun unduhan (`dok*`, `buatWorkbook*`, `buatPdf*`, `buildCombinedPdf`) PINDAH ke `lib/renaksi/ekspor.ts` tanpa `'use client'`; `rencana-aksi/_lib/exports.ts` tinggal pembungkus peramban (simpan berkas, baca impor Matriks) yang memanggil lib itu + mengekspor ulang penyusunnya. Penyedia `lib/data/laporan-drive-renaksi.ts`: Cetak gabungan (`DEFAULT_CETAK_FILTER`) + Matriks Bulanan sub kegiatan, baris = `listRencanaAksi` per tingkat (fungsi route GET). Regresi bagian G (G1–G7; G3 = lembar Cetak di Drive identik sel per sel dengan workbook tombol Unduh, G4 = Matriks di Drive terbaca pembaca impor Matriks), 2 uji mutasi tertangkap; suite Renaksi yang membaca teks penyusun dialihkan ke lib baru.

**Rekap per Indikator Renaksi ke Drive (2026-12-16):** dua kunci baru `kinerja:<tahun>:rekap-indikator` dan `kinerja:<tahun>:rekap-indikator-murni`, penyusunnya `buatWorkbookRekapIndikator` yang sama dengan tombol Excel; penyedia hanya menawarkan bila ada item SSK bertanda indikator, dan `tulis` memulangkan `lewat` bila hasilnya tetap kosong. Tombol "Buka di Drive" dipasang di bilah alat Rekap per Indikator (Cetak) dan Laporan per Indikator.

**Pelaksanaan tautan "Buka di Drive" (2026-12-02):** `components/drive/BukaDiDrive.tsx` (satu komponen; permintaan satu halaman digabung jadi satu panggilan; tidak menggambar apa pun bila berkas belum ada / tidak berhak; mode `ringkas` = ikon untuk baris tabel) → `GET /api/laporan-drive/tautan?kunci=…` (hanya membaca `drive_laporan`, tanpa Google; modul yang ditolak cukup tidak ikut di balasan). Pagar per modul = pagar Unduh + sakelar: BLUD per menu (Cetak; Realisasi per PJ = menu Realisasi; SPJ = Cetak/Tutup Kas, lingkup Realisasi), E-Anggaran `isKinerjaRole`, Renaksi/IKI/LKJIP penjaga modulnya, PK menu Riwayat, **Usulan hanya ADMIN_ROLES** (rekap Drive berisi semua sub-bidang). Letak: BLUD Cetak (versi terakhir — tanggal pilihan layar tidak berpengaruh, labelnya menyebut itu), Realisasi per PJ, Tutup Kas (SPJ bulan itu); E-Anggaran Cetak Rekap (ikut pilihan Murni/Berlaku) & Detail (hanya versi berlaku), Rekap per Indikator Renaksi (kunci `kinerja:<tahun>:rekap-indikator` / `rekap-indikator-murni`) & Laporan per Indikator Renaksi (`rekap-indikator`), RKO (versi terbaru / Murni); Renaksi Cetak & Matriks; IKI editor; PK Riwayat (FINAL); LKJIP daftar dokumen (terkini/FINAL); Usulan panel Semua & Data Usulan (tahun terpilih). Diperiksa di peramban (Cetak Renaksi 2040, baris status tiruan lalu dibuang): tampil di samping Excel, 375 px tanpa melebarkan halaman, tema gelap terbaca. Regresi bagian H (H1–H4; H3 = kunci tiap layar = kunci penyedianya), 2 uji mutasi tertangkap.

**Pelengkap 2026-12-02 (butir 1 & 2 saran sesudah Tahap 5):** panduan §9.2 menyebut SATU tugas `drive-laporan` untuk semua modul (modul baru tidak butuh tugas terjadwal baru) + larangan berbagi "siapa saja yang memiliki link". Tombol **Uji** di Drive & Backup kini memeriksa izin berbagi folder induk, folder tiap tujuan, dan semua folder `08 Laporan Modul/…` (`periksaBerbagi` di `lib/services/drive-uji.ts`, ≤ 80 folder, satu `permissions.list` per folder): folder publik didaftar merah dengan jalur namanya + tautan foldernya; folder yang izinnya tak terbaca akun PRIMA (scope `drive.file`, biasanya folder induk buatan pemilik) disebut terpisah. Hasilnya ikut tersimpan di hasil Uji terakhir. Regresi `test-drive-terpusat` D19, 1 uji mutasi tertangkap. **Butir 4 (berkas yatim)** sengaja belum dikerjakan.

**Butir 4 + versi penyusun (2026-12-02):**
- **Berkas yatim**: berkas yang belum punya catatan berkas hidup lebih dulu dicari di folder tujuannya lewat nama (`cariBerkasDiFolder`); yang ketemu dan TIDAK dicatat kunci lain dipakai & ditimpa (`ambilBerkasYatim` di `tulisBerkasLaporan` — cron, tombol, dan LKJIP sekaligus). Pencarian gagal = unggah baru seperti dulu. Uji D10c/D10d.
- **Versi penyusun** (`VERSI_PENYUSUN`, `jejakBerversi`): jejak DB hanya melihat data, jadi bentuk berkas yang berubah lewat kode tidak sampai ke Drive (terlihat di server: kop Rekap E-Anggaran baru tetap berformat lama). Versi modul ikut jejak — NAIKKAN bila penyusun modul berubah; berkasnya disusun ulang sekali, sidik isi yang memutuskan unggah. Kini `kinerja: 2`. Uji B0b/E7b. 3 uji mutasi tertangkap.
