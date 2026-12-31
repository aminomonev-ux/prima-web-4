# Dokumen PK DRAFT tahu Renaksi & Master berubah — pembanding lampiran, berhenti di form

2026-12-17. **Selesai dikerjakan (2026-12-17).** Menjawab usulan brainstorming butir 12 dan 14.

> **Status pelaksanaan:** `lib/pk/banding-lampiran.ts`, route `GET /api/perjanjian-kinerja/banding-lampiran?tahun=`,
> spanduk + dialog di panel Lampiran (`form-client.tsx` + `LampiranAnggaranSplit.tsx`), uji
> `scripts/test-pk-banding-lampiran.mts`. Perbandingan anggaran (nominal) belum ikut — Renaksi & Master
> Sasaran tidak punya sumber nominal pembanding.
>
> **Pembaruan 2026-12-31:** pembanding Renaksi dan Master Sasaran memakai konteks **unit Pihak Pertama**
> (`unit=` pada route; `muatKonteksUnitBanding` di `lib/data/pk-buat-otomatis.ts`). Baris Renaksi milik
> unit lain tidak lagi muncul sebagai "baru"; Master disaring ke indikator unit itu (indikator manual yang
> tidak ada di Renaksi tetap ikut). Konteks yang sama dipakai panel lampiran dan penjaga Finalisasi.
> Perbandingan dengan Master tidak menilai baris ber-`renaksi_id` sebagai yatim karena Master tidak
> menyimpan id Renaksi. Unit yang tidak dikenal ditolak 400; bila unit tidak punya baris Renaksi di
> level itu, pembanding Master tidak dipakai (`null`) agar tidak membandingkan dengan milik unit lain.
Lanjutan `CONCEPT-renaksi-terhubung.md` Tahap D (Master PK vs Renaksi) dan
`CONCEPT-pk-lampiran-asal-sasaran.md` (kotak "Asal di Rencana Aksi" — tampilan saja).
Butir 3 bagian PK DRAFT memakai rancangan yang sama dengan berkas ini.

---

## 12. Dokumen PK DRAFT tidak memberi tahu saat Renaksi/Master berubah

### Masalah

Tahap D hanya membandingkan **Master** PK (`pk_sasaran`, `pk_program`) dengan Renaksi. Dokumen
PK (`pk_dokumen_lampiran`, `pk_dokumen_anggaran`) adalah salinan teks bebas tanpa id asal:

- orang menarik dari Master/Renaksi,
- lalu Renaksi atau Master berubah (atau Sakelar selaras diterapkan ke Master),
- dokumen DRAFT tetap memuat angka & nama lama dan tidak ada tanda apa pun.

Dokumen FINAL memang harus diam (keputusan Tahap D butir 3), tetapi DRAFT masih bisa
diperbarui sebelum ditandatangani.

### Usulan

Fungsi MURNI baru `lib/pk/banding-lampiran.ts`:

1. **Pasangan baris lampiran ↔ Master/Renaksi** mengikuti aturan Tahap D `selarasSasaranPk`
   (`susunSasaranRenaksi` + `susunSasaranPk`/`susunProgramPk`): kunci dari tingkat + jalur
   program/kegiatan/sub + uraian/indikator yang dinormalisasi (`rapikanIndikator`,
   `kunciNamaRenaksi`). Pasangan hanya yang **tunggal**; baris kembar/ambigu tidak dinilai dan
   disebut sebagai "n baris tidak bisa dipasangkan".
2. **Dua pembanding terpisah** (dua spanduk atau satu dialog dua bagian):
   - **Dokumen vs Renaksi** — baris lampiran yang indikator/target/satuannya berbeda dari baris
     Renaksi berpasangan; baris Renaksi baru yang belum ada di dokumen (ditawarkan "tambahkan"
     ke layar); baris dokumen yang sudah tidak ada di Renaksi (hanya diberitahukan, tidak
     dihapus otomatis).
   - **Dokumen vs Master** — baris yang berbeda dari `pk_sasaran`/`pk_program` layar sekarang
     (mis. sesudah Master diperbarui lewat spanduk Tahap D).
3. **Target per indikator (butir 14)** dihitung dengan penolong yang sudah ada
   (`angkaTarget`/`satuanTarget` dari `lib/shared/target-renaksi.ts`): target dokumen "12 Orang"
   vs Renaksi "12 Orang" = sama (satuan dibandingkan terpisah dari angka); beda satuan = beda.
   Perbedaan target disebut khusus di dialog: "Target: 10 → 12" dan dihitung di ringkasan.
4. **Layar** (`perjanjian-kinerja/form`, dokumen DRAFT): spanduk amber di atas lampiran
   "Rencana Aksi 2026 / Master berubah: n baris berbeda, m target berbeda" dengan tombol
   **Lihat & perbarui**. Dialog bercentang: **Samakan dengan sumber** (menulisulang nilai
   lampiran/anggaran di form) atau **biarkan**. Penerap MURNI menulis ke state form; **berhenti
   di form** — Simpan tetap tombol halaman (L78), versi/409/audit Simpan berlaku apa adanya.
   FINAL tidak memanggil pembanding (diam).
5. Data Renaksi dibaca dari route baca baru `GET /api/perjanjian-kinerja/banding-lampiran?dokumen_id=`
   (izin lihat Form PK + sakelar modul; route Master `GET /api/perjanjian-kinerja/banding-renaksi`
   sudah ada untuk Master). Route ini tidak menulis apa pun.

### Batas

- Baris yang diketik tangan dengan ejaan berbeda dari Renaksi tidak berpasangan — hanya
  dilaporkan sebagai baris tanpa pasangan, tidak ditawari ubah.
- Anggaran (nominal) hanya dibandingkan terhadap Master/Blud bila barisnya berpasangan; sumber
  nominal BLUD yang sudah otomatis (`pk_dokumen_anggaran.auto_filled_from_blud`) tidak dinilai
  ganti.
- Pembanding dihitung dari **isi layar** (sama dengan Tahap D), bukan dari DB dokumen, supaya
  suntingan yang belum disimpan tidak tertimpa.

### Berkas & uji

| Berkas | Perubahan |
|---|---|
| `lib/pk/banding-lampiran.ts` | baru — pembanding & penerap MURNI |
| `app/api/perjanjian-kinerja/banding-lampiran/route.ts` | route baca baru |
| `app/(dashboard)/perjanjian-kinerja/form/form-client.tsx` + lampiran | spanduk + dialog `SpandukSelaras`/`DialogSelaras` |
| `scripts/test-pk-banding-lampiran.mts` | uji murni: pasangan tunggal, target+satuan, terapkan berhenti di form |

Nol migrasi. Tidak ada id baru yang disimpan — pasangan dihitung ulang.

### Keputusan yang diminta

1. Baris Renaksi **baru** yang belum ada di dokumen: ditawarkan "tambahkan ke lampiran" atau
   hanya diberitahukan? Usulan: ditawarkan untuk lampiran (sasaran/indikator), tidak untuk
   anggaran.
2. Spanduk di dokumen DRAFT yang belum punya baris sama sekali (dokumen kosong): tampilkan
   semua baris Renaksi sebagai "baru" atau diam? Usulan: diam sampai dokumen punya minimal satu
   baris (pola Tahap C: Master kosong tidak dianggap semua baru kecuali Renaksi berisi — di sini
   sebaiknya diam agar dokumen baru tidak ramai).
