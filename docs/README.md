# Isi folder `docs/`

| Folder / berkas | Isi | Catatan |
|---|---|---|
| [`panduan/PANDUAN-instalasi-prima.md`](panduan/PANDUAN-instalasi-prima.md) | memasang PRIMA dari server kosong sampai backup harian, restore, memutakhirkan versi, serah terima | **mulai dari sini** untuk urusan server |
| [`panduan/PANDUAN-instalasi-prima-https.md`](panduan/PANDUAN-instalasi-prima-https.md) | panduan instalasi yang sama, **versi HTTPS** (beda di §1, §8.1, skrip `127.0.0.1`, §11.2, §17, §19) | dipakai hanya kalau memutuskan memasang HTTPS; versi HTTP di atas tetap yang berlaku |
| [`panduan/PANDUAN-https-lan.md`](panduan/PANDUAN-https-lan.md) | HTTPS di LAN kantor: Nginx + CA kantor sendiri (mkcert), memasang sertifikat di PC/HP, peralihan, perawatan, kembali ke HTTP | lanjutan versi HTTPS §11.2; tetap hanya LAN, belum diterapkan |
| [`panduan/PANDUAN-instalasi-prima-ubuntu.md`](panduan/PANDUAN-instalasi-prima-ubuntu.md) | memasang PRIMA di **Ubuntu Server** untuk laptop Lenovo 4 GB: Node 22, MySQL, swap 8 GB, PM2, cron pengganti Task Scheduler, domain + Cloudflare Tunnel, LAN kantor, Tailscale untuk SSH remote, Google Drive, backup harian, restore, naik versi | dipakai untuk server Ubuntu/Linux; padanan dari panduan Windows |
| [`panduan/DAFTAR-PERIKSA-prima-ubuntu.md`](panduan/DAFTAR-PERIKSA-prima-ubuntu.md) | daftar periksa singkat di laptop Ubuntu: Node, npm, MySQL, swap, PM2, cron, Drive, backup, firewall, tahan reboot | jalankan sesudah memasang; rujukan gangguan ada di panduan Ubuntu §16 |
| `konsep/<modul>/CONCEPT-*.md` | catatan keputusan tiap fitur: masalahnya, pilihan yang ditimbang, yang dipilih & kenapa, cara mengujinya | dirujuk `CLAUDE.md` & komentar kode. Konsep yang berbunyi "TIDAK DIKERJAKAN" sengaja disimpan — alasannya mencegah usulan yang sama diulang |
| `konsep/blud/` · `kinerja/` · `renaksi/` · `lkjip/` · `pk/` · `iki/` · `bba/` · `usulan/` · `rima/` | konsep per modul | E-Anggaran = `kinerja/` |
| `konsep/sistem/` | lintas modul: hak akses & Pusat Akses, pemeliharaan, Google Drive terpusat, laporan semua modul di Drive, Pusat Kendali (Admin Panel + penjaga keamanan), [Penjaga Responsif](konsep/sistem/CONCEPT-penjaga-respons-otomatis.md) (tahap 1–4 terpasang 2026-12-22), edisi intranet | |
| `schema-mysql.sql` | skema MySQL lengkap & terkini | acuan tunggal; dibaca `check-schema`, uji, dan CI |
| `migrations/` | perubahan skema untuk database yang **sudah berisi data** | pemasangan baru tidak menjalankannya |
| `design/` | `DESIGN-SYSTEM.md` + `token-baseline.json` | dibaca gerbang CI E |
| `registry-akses-baseline.json` | potret matriks akses | dibaca `scripts/test-registry-akses.mts` |
| `session/sentinel/` | data & persona RIMA (`GOLDEN-QUESTIONS.md`, `PERSONA.md`, alur modul) | dibaca skrip `rima-*` — **jangan dipindah** |

Hanya ada di komputer lokal (diabaikan git, repo ini publik):

| Folder | Isi |
|---|---|
| `audit/` | laporan audit keamanan & `AUDIT-LESSONS-LEARNED.md` |
| `referensi/` | contoh berkas berisi data nyata (Excel BKU, master BBA, alur BBA) |
| `konsep-sistem/` | dokumen konsep sistem (Word/PDF) |

Konsep baru ditulis langsung di `konsep/<modul>/`.
