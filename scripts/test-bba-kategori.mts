#!/usr/bin/env npx tsx
// scripts/test-bba-kategori.mts — Master Kategori 2 tingkat BBA (docs/konsep/bba/CONCEPT-bba-master-kategori.md).
// Jalankan: npx tsx --env-file=.env.local scripts/test-bba-kategori.mts
// Bagian C memakai MySQL sungguhan (kotak pasir 2063, data berawalan "UJIKAT"), dibersihkan otomatis. Tanpa MySQL
// bagian itu GAGAL, bukan dilewati.
import { readFileSync } from 'node:fs'
import mysql from 'mysql2/promise'
import {
  deteksiKelompokKib, adalahModal, normalisasiKategoriItem, pilihanDariBaris, kelompokKibPilihan, gabungRekeningBlud, POLA_KODE_OPERASI,
  cocokSaringKategori, golonganDariKelompokKib, kataCariRekening, BATAS_CARI_REKENING,
  namaKelompokSaring, pilihanKelompokSaring, KELOMPOK_KIB_SUSUNAN_BAWAAN,
  type MasterKategoriData, type SaringKategori,
} from '../lib/bba/kategori'
import { tahapRencana } from '../lib/bba/tahap'

let lulus = 0
const gagal: string[] = []
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`) }
  else { gagal.push(nama); console.log(`FAIL  ${nama}${ket ? ' — ' + ket : ''}`) }
}
const sumber = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const tanpaKomentar = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
const badan = (teks: string, awal: string) => { const i = teks.indexOf(awal); if (i < 0) return ''; const j = teks.indexOf('\nexport ', i + 10); return teks.slice(i, j < 0 ? undefined : j) }
const coba = async <T,>(f: () => Promise<T>): Promise<T | Error> => { try { return await f() } catch (e) { return e as Error } }

console.log('A. Aturan murni')
ok('A1 deteksi KIB: KODE menentukan golongan (gedung bernama "rumah sakit" bukan alkes); kata kunci alkes hanya memilih sub di Peralatan & Mesin atau bila tanpa kode',
  deteksiKelompokKib('5.2.03.01', 'Belanja Modal Bangunan Gedung Rumah Sakit') === 'GEDUNG DAN BANGUNAN' && deteksiKelompokKib('5.2.03.01', 'Belanja Modal Alat Kedokteran') === 'GEDUNG DAN BANGUNAN'
  && deteksiKelompokKib('5.2.02.99', 'Belanja Modal Alat Kedokteran') === 'ALKES & ALDOK' && deteksiKelompokKib('5.2.02.07.01', 'x') === 'ALKES & ALDOK'
  && deteksiKelompokKib('5.2.02.05', 'Mebel alat kesehatan') === 'ALAT KANTOR & RUMAH TANGGA' && deteksiKelompokKib(null, 'Alat kesehatan') === 'ALKES & ALDOK')
ok('A2 deteksi KIB per awalan 5.2.01..06 (berangka nol maupun tidak)',
  deteksiKelompokKib('5.2.01.01', '') === 'TANAH' && deteksiKelompokKib('5.02.02.05', '') === 'ALAT KANTOR & RUMAH TANGGA' && deteksiKelompokKib('5.2.02.04', '') === 'PERALATAN DAN MESIN'
  && deteksiKelompokKib('5.2.3', '') === 'GEDUNG DAN BANGUNAN' && deteksiKelompokKib('5.2.04.1', '') === 'JALAN, IRIGASI, DAN JARINGAN'
  && deteksiKelompokKib('5.2.05', '') === 'ASET TETAP LAINNYA' && deteksiKelompokKib('5.2.06', '') === 'ASET TAK BERWUJUD' && deteksiKelompokKib('5.2.05.08.01', '') === 'ASET TAK BERWUJUD'
  && deteksiKelompokKib(null, 'pekerjaan konstruksi') === 'KONSTRUKSI DALAM PENGERJAAN (KDP)' && deteksiKelompokKib('5.1.02.01', 'ATK') === null)
ok('A2b deteksi KIB bentuk kode Master Akun "5.2.0.X.9.9…" (kelompok ditulis 0.X)',
  deteksiKelompokKib('5.2.0.1.9.9.01.01.0001', '') === 'TANAH' && deteksiKelompokKib('5.2.0.2.9.9.05.01.0004.0001', 'Belanja Modal Alat Penyimpan') === 'ALAT KANTOR & RUMAH TANGGA' && deteksiKelompokKib('5.2.02.99.99.07.01', '') === 'ALKES & ALDOK'
  && deteksiKelompokKib('5.2.0.3.9.9.01.01', '') === 'GEDUNG DAN BANGUNAN' && deteksiKelompokKib('5.2.0.4.9.9.03.05.0009', '') === 'JALAN, IRIGASI, DAN JARINGAN'
  && deteksiKelompokKib('5.2.0', '') === null && deteksiKelompokKib('5.1.0.2.9.9', '') === null)
ok('A3 adalahModal: kategori tertulis menentukan sendiri', adalahModal({ kategori: 'Modal', kode_rekening: '5.1.02' }) && !adalahModal({ kategori: 'Barang dan Jasa', kategori_aset: 'TANAH' }))
ok('A4 adalahModal data lama: 6 KIB + ALKES = Modal, teks lain bukan', adalahModal({ kategori_aset: 'gedung dan bangunan' }) && adalahModal({ kategori_aset: 'ALKES' }) && !adalahModal({ kategori_aset: 'ATK' }))
ok('A5 adalahModal tanpa kategori: 5.1.x bukan Modal, 5.10/5.2/kosong Modal',
  !adalahModal({ kode_rekening: '5.1.02.01' }) && !adalahModal({ kode_rekening: '5.01' }) && adalahModal({ kode_rekening: '5.10.1' })
  && adalahModal({ kode_rekening: '5.2.02' }) && adalahModal({}))
ok('A6 POLA_KODE_OPERASI = regex `^5\\.0?1(\\.|$)` (dikirim sebagai parameter REGEXP)', POLA_KODE_OPERASI === '^5\\.0?1(\\.|$)')
{
  const n = normalisasiKategoriItem({ kategori_aset: 'Tanah' })
  ok('A7 normalisasi data lama: Tanah → Modal / Tanah / kelompok TANAH', n.kategori === 'Modal' && n.jenis_kategori === 'Tanah' && n.kelompok_kib === 'TANAH')
}
const master: MasterKategoriData = {
  induk: [{ id: 1, nama: 'Barang dan Jasa', bawaan: true, urutan: 1 }, { id: 2, nama: 'Modal', bawaan: true, urutan: 2 }],
  kelompok_kib: [{ id: 1, nama: 'TANAH', bawaan: true, urutan: 1 }],
  jenis: [
    { id: 10, kategori_id: 2, kategori: 'Modal', nama: 'TANAH', jenis_kategori: 'TANAH', kode_rekening: null, kelompok_kib: 'TANAH', urutan: 1 },
    { id: 11, kategori_id: 2, kategori: 'Modal', nama: 'Belanja Modal Alat Kedokteran', jenis_kategori: 'Belanja Modal Alat Kedokteran', kode_rekening: '5.2.02.07', kelompok_kib: null, urutan: 2 },
    { id: 12, kategori_id: 1, kategori: 'Barang dan Jasa', nama: 'ATK', jenis_kategori: 'ATK', kode_rekening: '5.1.02.01', kelompok_kib: null, urutan: 1 },
  ],
}
ok('A8 pilihanDariBaris: id yang masih ada dipakai', JSON.stringify(pilihanDariBaris(master, { kategori_id: 1, jenis_kategori_id: 12 })) === '{"kategori_id":1,"jenis_kategori_id":12}')
ok('A9 pilihanDariBaris: data lama hanya teks → dicari lewat nama', JSON.stringify(pilihanDariBaris(master, { kategori_aset: 'tanah' })) === '{"kategori_id":2,"jenis_kategori_id":10}')
ok('A10 pilihanDariBaris: induk tak dikenal → kosong (teksnya tetap ditampilkan layar)', pilihanDariBaris(master, { kategori: 'Hibah', jenis_kategori: 'X' }).kategori_id === null)
ok('A10b pilihanDariBaris: surat lama yang menaruh nama JENIS di kolom kategori ikut tertaut ke Master',
  JSON.stringify(pilihanDariBaris(master, { kategori: 'belanja modal alat kedokteran', kode_rekening: '5.2.02.07' })) === '{"kategori_id":2,"jenis_kategori_id":11}')
{
  const kembar: MasterKategoriData = { ...master, jenis: [
    ...master.jenis,
    { id: 9, kategori_id: 1, kategori: 'Barang dan Jasa', nama: 'ATK', jenis_kategori: 'ATK', kode_rekening: null, kelompok_kib: null, urutan: 1 },
    { id: 13, kategori_id: 2, kategori: 'Modal', nama: 'atk', jenis_kategori: 'ATK', kode_rekening: null, kelompok_kib: null, urutan: 3 },
  ] }
  ok('A10c nama jenis kembar di beberapa induk: dipilih yang di bawah Modal (cermin selesaikanKategori), bukan yang pertama',
    pilihanDariBaris(kembar, { kategori: 'ATK' }).jenis_kategori_id === 13)
}
ok('A11 kelompokKibPilihan: bukan Modal → null; jenis ber-KIB; tanpa KIB → dideteksi',
  kelompokKibPilihan(master, { kategori_id: 1, jenis_kategori_id: 12 }, '5.2.02') === null
  && kelompokKibPilihan(master, { kategori_id: 2, jenis_kategori_id: 10 }, null) === 'TANAH'
  && kelompokKibPilihan(master, { kategori_id: 2, jenis_kategori_id: 11 }, '5.2.02.07') === 'ALKES & ALDOK')
{
  const g = gabungRekeningBlud([{ kode: '5.2.2', uraian: 'B' }, { kode: '5.1', uraian: 'A' }], [{ kode: ' 5.2.2 ', uraian: 'B2' }, { kode: '5.10', uraian: 'C' }])
  ok('A12 gabung rekening BLUD: kembar kode dibuang (Master Akun menang), urut numerik', g.map(x => x.kode).join() === '5.1,5.2.2,5.10' && g[1].sumber === 'MASTER_AKUN')
}

ok('A13 saringan Modal untuk unduhan = adalahModal (item lama tanpa kategori ikut, 5.1 tidak)',
  cocokSaringKategori({ kategori: null, kode_rekening: null }, { kategori: 'Modal' }) && !cocokSaringKategori({ kategori: null, kode_rekening: '5.1.02' }, { kategori: 'modal' })
  && !cocokSaringKategori({ kategori: 'Barang dan Jasa' }, { kategori: 'Modal' }) && cocokSaringKategori({ kategori: 'Barang dan Jasa' }, { kategori: 'barang dan jasa' }))
ok('A14 saringan jenis: nama jenis, data lama lewat kategori_aset', cocokSaringKategori({ jenis_kategori: 'ATK' }, { jenis_kategori: 'atk' }) && cocokSaringKategori({ kategori_aset: 'TANAH' }, { jenis_kategori: 'Tanah' }) && !cocokSaringKategori({ jenis_kategori: 'X' }, { jenis_kategori: 'ATK' }))
ok('A15 golongan awal Tempatkan dari kelompok KIB', golonganDariKelompokKib('TANAH') === 'A' && golonganDariKelompokKib('ALKES & ALDOK') === 'B' && golonganDariKelompokKib('GEDUNG DAN BANGUNAN') === 'C'
  && golonganDariKelompokKib('JALAN, IRIGASI, DAN JARINGAN') === 'D' && golonganDariKelompokKib('ASET TETAP LAINNYA') === 'E' && golonganDariKelompokKib('KONSTRUKSI DALAM PENGERJAAN (KDP)') === 'F' && golonganDariKelompokKib(null) === null)

ok('A16 cari rekening: tiap kata terpisah, spasi berlebih dibuang, ≤ 6 kata',
  JSON.stringify(kataCariRekening('  modal   alat ')) === '["modal","alat"]' && kataCariRekening('a b c d e f g h').length === 6 && kataCariRekening('  ').length === 0)
{
  const kp = tanpaKomentar(sumber('app/(dashboard)/buku-besar-aset/_components/CariRekeningBlud.tsx'))
  ok('A17 layar cari rekening tidak memotong hasil diam-diam & menyebut bila terpotong', !/\.slice\(0,\s*\d+\)/.test(kp.slice(kp.indexOf('function CariRekeningBlud'))) && kp.includes('{terpotong && ('))
}

{
  const { kataSaring, cocokSemuaKata, potongDaftar, PER_HALAMAN_DAFTAR } = await import('../lib/bba/daftar-tampil')
  const xs = Array.from({ length: 230 }, (_, i) => ({ id: i + 1, nama: i === 150 ? 'Belanja Modal Alat Pendingin' : `Belanja Modal Tanah ${i}` }))
  const cocok = (q: string) => xs.filter(x => cocokSemuaKata([x.nama], kataSaring(q)))
  ok('A18 daftar Master: saring tiap kata (urutan bebas, huruf besar/kecil), tanpa kata = semua', cocok('pendingin ALAT').length === 1 && cocok('alat tanah').length === 0 && cocok('').length === 230 && cocok('tanah 1').length > 1 && cocokSemuaKata([null, 'X'], kataSaring('x')))
  const p = potongDaftar(xs, PER_HALAMAN_DAFTAR, null, xs)
  ok('A19 digambar per 100', PER_HALAMAN_DAFTAR === 100 && p.length === 100 && p[99].id === 100)
  const u = potongDaftar(cocok('pendingin'), 100, 5, xs), u2 = potongDaftar(xs, 100, 50, xs)
  ok('A20 baris yang sedang diubah tetap tergambar walau tersaring/terpotong (tombol Simpan-nya tidak hilang), tidak dobel', u.map(x => x.id).join() === '151,5' && u2.length === 100)
  const panel = ['KategoriPanel', 'BarangPanel', 'LokasiPanel'].map(n => tanpaKomentar(sumber(`app/(dashboard)/buku-besar-aset/master/${n}.tsx`)))
  // Tab Barang berbentuk pohon (CONCEPT-bba-master-pohon §4): bergulir dan disaring dengan aturan yang sama, tapi dibatasi + menyebut bila terpotong, bukan bertahap.
  ok('A21 daftar Master memakai aturan bersama: bergulir & saring tiap kata; Rekening dan Ruangan bertahap (Tampilkan lagi), pohon Barang dibatasi dan menyebut bila terpotong',
    panel.every(t => t.includes('GAYA_DAFTAR_BERGULIR') && t.includes('cocokSemuaKata('))
    && [panel[0], panel[2]].every(t => t.includes('potongDaftar(') && t.includes('<TombolTampilLagi'))
    && panel[1].includes('cocok.slice(0, MAKS_TAMPIL)') && panel[1].includes('{cocok.length > MAKS_TAMPIL && '))
}

{
  const { kategoriSaatGantiBarang, samaDenganKatBarang, katBarangBerisi } = await import('../lib/bba/kategori')
  const ct = { kategori_id: 2, jenis_kategori_id: 11, kode_rekening: '5.2.02.07' }, kursi = { kategori_id: 1, jenis_kategori_id: 12, kode_rekening: '5.1.02.01' }
  const kosong = { kat: { kategori_id: null, jenis_kategori_id: null }, kode_rekening: '' }
  const dariCt = kategoriSaatGantiBarang(kosong, undefined, ct)!
  ok('A22 pilih barang: kategori kosong diisi dari Master Barang dan ditandai "dari Master"',
    dariCt.kat.kategori_id === 2 && dariCt.kat.jenis_kategori_id === 11 && dariCt.kode_rekening === '5.2.02.07' && samaDenganKatBarang(dariCt, ct))
  const ganti = kategoriSaatGantiBarang(dariCt, ct, kursi)
  const tangan = { kat: { kategori_id: 1, jenis_kategori_id: 99 }, kode_rekening: '5.1.02.03' }
  ok('A23 ganti barang: isian otomatis ikut barang baru; pilihan TANGAN tidak pernah ditimpa; barang tanpa kategori tidak mengubah apa pun',
    ganti?.kat.jenis_kategori_id === 12 && kategoriSaatGantiBarang(tangan, ct, kursi) === null
    && kategoriSaatGantiBarang(kosong, undefined, { kategori_id: null, jenis_kategori_id: null, kode_rekening: ' ' }) === null
    && !katBarangBerisi(undefined) && !samaDenganKatBarang(kosong, { kategori_id: null, jenis_kategori_id: null, kode_rekening: null }))
  const kodeDiubah = { ...dariCt, kode_rekening: '5.2.02.99' }
  const kodeSaja = { kat: { kategori_id: null, jenis_kategori_id: null }, kode_rekening: '5.1.02.99' }
  ok('A24 kode rekening yang diketik tangan dihitung pilihan TANGAN: tidak bertanda "dari Master" dan tidak ditimpa saat ganti barang',
    !samaDenganKatBarang(kodeDiubah, ct) && kategoriSaatGantiBarang(kodeDiubah, ct, kursi) === null && kategoriSaatGantiBarang(kodeSaja, undefined, ct) === null)
}

// Saringan kelompok KIB (CONCEPT-bba-master-pohon §9.7) — satu aturan untuk layar, Excel, dan SQL.
{
  const daftar = KELOMPOK_KIB_SUSUNAN_BAWAAN
  const baris = (kelompok_kib: string | null) => ({ kategori: 'Modal', jenis_kategori: 'Belanja Modal Alat Kedokteran', kode_rekening: '5.2.02.07', kategori_aset: null, kelompok_kib })
  const lolos = (kelompok_kib: string | null, s: SaringKategori, d: Parameters<typeof cocokSaringKategori>[2] = daftar) => cocokSaringKategori(baris(kelompok_kib), s, d)
  ok('A25 saringan sub: hanya sub yang dipilih yang lolos', lolos('ALKES & ALDOK', { kelompok: 'ALKES & ALDOK' }) && !lolos('KOMPUTER', { kelompok: 'ALKES & ALDOK' }))
  ok('A26 saringan golongan memuat SEMUA sub-nya',
    ['ALKES & ALDOK', 'KOMPUTER', 'KENDARAAN', 'PERALATAN DAN MESIN'].every(k => lolos(k, { kelompok: 'PERALATAN DAN MESIN' }))
    && !lolos('GEDUNG DAN BANGUNAN', { kelompok: 'PERALATAN DAN MESIN' }) && !lolos('ALKES & ALDOK', { kelompok: 'GEDUNG DAN BANGUNAN' }))
  ok('A27 rencana tanpa kelompok (bukan Modal) tidak pernah lolos saringan kelompok', !lolos(null, { kelompok: 'ALKES & ALDOK' }) && !lolos('', { kelompok: 'PERALATAN DAN MESIN' }))
  const ubah = daftar.map(k => (k.nama === 'ALKES & ALDOK' ? { ...k, nama: 'ALKES BARU' } : k))
  ok('A28 sub berganti nama di Master: teks baru ikut, teks lama tidak lagi lolos',
    cocokSaringKategori(baris('ALKES BARU'), { kelompok: 'ALKES BARU' }, ubah) && cocokSaringKategori(baris('ALKES BARU'), { kelompok: 'PERALATAN DAN MESIN' }, ubah)
    && !cocokSaringKategori(baris('ALKES & ALDOK'), { kelompok: 'ALKES BARU' }, ubah))
  const pilihan = pilihanKelompokSaring(daftar)
  ok('A29 pilihan layar: golongan dulu, sub menjorok di bawah induknya, nilainya nama',
    pilihan[0]?.nilai === 'TANAH' && pilihan[0]?.label === 'A · TANAH' && pilihan.some(x => x.nilai === 'ALKES & ALDOK' && x.label.startsWith('\u00A0'))
    && pilihan.findIndex(x => x.nilai === 'ALKES & ALDOK') > pilihan.findIndex(x => x.nilai === 'PERALATAN DAN MESIN'))
  ok('A30 tanpa daftar Master saringan hanya mencocokkan teks yang sama persis',
    cocokSaringKategori(baris('PERALATAN DAN MESIN'), { kelompok: 'PERALATAN DAN MESIN' }) && !cocokSaringKategori(baris('ALKES & ALDOK'), { kelompok: 'PERALATAN DAN MESIN' }))
  ok('A31 namaKelompokSaring: sub = dirinya, golongan = dirinya + semua sub, kosong = null, di luar Master = apa adanya',
    JSON.stringify(namaKelompokSaring(daftar, 'ALKES & ALDOK')) === '["ALKES & ALDOK"]' && namaKelompokSaring(daftar, 'PERALATAN DAN MESIN')?.length === 8
    && namaKelompokSaring(daftar, '') === null && JSON.stringify(namaKelompokSaring(daftar, 'SUB LUAR MASTER')) === '["SUB LUAR MASTER"]')
}

console.log('\nB. Bentuk kode (urutan kunci, satu aturan Modal)')
{
  const d = tanpaKomentar(sumber('lib/data/buku-besar-aset.ts'))
  const pn = tanpaKomentar(sumber('lib/data/bba-penerimaan.ts'))
  const u = badan(d, 'export async function updateAset(')
  ok('B1 updateAset: kategori dikunci (FOR SHARE) SEBELUM baris item', u.indexOf('selesaikanKategori(tx') > 0 && u.indexOf('selesaikanKategori(tx') < u.indexOf('FOR UPDATE'))
  const dj = badan(d, 'export async function deleteJenisKategori(')
  ok('B2 hapus jenis: kunci master → lepas tautan → DELETE', dj.indexOf('FOR UPDATE') < dj.indexOf('lepasTautanKategori') && dj.indexOf('lepasTautanKategori') < dj.indexOf('DELETE FROM bba_kategori_aset'))
  ok('B3 hapus induk melepas kategori_id pemakai', badan(d, 'export async function deleteKategoriInduk(').includes("lepasTautanKategori(tx, 'kategori_id'"))
  ok('B4 belum_dicatat 0 untuk bukan Modal (kecuali REHAB)', /WHEN b\.jenis_rencana = 'REHAB'[\s\S]*WHEN NOT \$\{SYARAT_MODAL\} THEN 0/.test(d))
  const an = badan(pn, 'export async function antreanBukuAset(')
  ok('B5 antrean: syarat Modal di unit terima, TIDAK di rehab', (an.match(/SYARAT_MODAL/g) ?? []).length === 1 && an.indexOf('SYARAT_MODAL') < an.indexOf("b.jenis_rencana = 'REHAB'"))
  ok('B6 tidak ada salinan kedua aturan Modal (regex 5.1 hanya di lib/bba/kategori.ts)',
    !/5\\\\?\.0\?1/.test(pn) && !/5\\\\?\.0\?1/.test(d))
  const sp = badan(tanpaKomentar(sumber('lib/data/bba-penawaran.ts')), 'export async function simpanPenawaranDi(')
  ok('B7 simpan surat: kategori hanya ditulis kalau dikirim (L87)', /if \(kat\.terisi\)\s*\{\s*setKat = sql`kategori_id/.test(sp))
  ok('B8 tinjauan Drive tidak mengirim teks kategori surat', !/kategori: sr\?\.kategori/.test(sumber('lib/data/bba-drive-balik.ts')))
  {
    const hd = badan(tanpaKomentar(sumber('app/(dashboard)/buku-besar-aset/penawaran/penawaran-client.tsx')), 'function kepalaDari(')
    ok('B8b surat lama bertekst kategori: Simpan ikut MENAUTKAN (katAsal memakai id tersimpan, bukan id hasil tautan)',
      hd.includes('!kat.jenis_kategori_id || ((s.kategori_id ?? null) === kat.kategori_id && (s.jenis_kategori_id ?? null) === kat.jenis_kategori_id)'))
  }
  ok('B9 kedua unduhan rencana menyaring lewat cocokSaringKategori + daftar Master (satu aturan)', badan(d, 'export async function rencanaUntukExcel(').includes('cocokSaringKategori(r, filter, daftar)')
    && tanpaKomentar(sumber('lib/data/bba-laporan.ts')).includes('cocokSaringKategori(r, filter, daftarKelompok)'))
  ok('B9b daftar Rencana menyaring kelompok lewat nama hasil satu aturan, BUKAN LIKE di SQL',
    /b\.kelompok_kib IN \(\$\{kelompokNama\}\)/.test(d) && badan(d, 'async function kelompokNamaSaring(').includes('namaKelompokSaring(') && !/kelompok_kib LIKE/.test(d))
  ok('B9c tiga layar memakai pemilih yang sama & unduhan/Excel menerima `kelompok`',
    ['buku-besar-aset-client.tsx', 'pengadaan/pengadaan-client.tsx', 'cetak/cetak-client.tsx'].every(f => sumber(`app/(dashboard)/buku-besar-aset/${f}`).includes('PilihKelompok'))
    && tanpaKomentar(sumber('app/api/buku-besar-aset/unduh/route.ts')).includes('kelompok: p.data.kelompok')
    && tanpaKomentar(sumber('lib/data/bba-aset-schemas.ts')).includes('kelompok: z.string().trim().max(128)'))
  const lap = tanpaKomentar(sumber('lib/data/bba-laporan.ts'))
  ok('B9d nama berkas Buku Rencana ikut ditandai bila saringan kelompok dipakai',
    lap.includes('const tersaring = !!(filter.kategori || filter.jenis_kategori || filter.kelompok)') && lap.includes('[filter.kategori, filter.jenis_kategori, filter.kelompok].filter(Boolean)'))
  {
    const at = tanpaKomentar(sumber('app/(dashboard)/buku-besar-aset/_components/AksiTerima.tsx'))
    ok('B10 Tempatkan: golongan awal = saran dari kelompok KIB, B hanya bila tak ada saran', at.includes('const golonganSaran = p.golongan_saran ?? golonganDariKelompokKib(p.kelompok_kib);') && /useState\(\{ golongan: \(golonganSaran \?\? 'B'\) as Golongan/.test(at))
  }
}

console.log('\nC. MySQL sungguhan (kotak pasir 2063)')
let c: mysql.Connection | null = null
try {
  c = await mysql.createConnection({ allowPublicKeyRetrieval: true, host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT || 3306), user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE })
} catch (e) { ok(`C0 MySQL bisa dihubungi (${(e as { code?: string }).code ?? e})`, false) }
if (c) {
  const k = c
  const bersih = async () => {
    await k.query("DELETE a FROM bba_aset a JOIN bba_penerimaan p ON p.id = a.penerimaan_id JOIN buku_besar_aset b ON b.id = p.rencana_id WHERE b.tahun_anggaran = 2063 AND b.uraian LIKE 'UJIKAT%'")
    await k.query("DELETE p FROM bba_penerimaan p JOIN buku_besar_aset b ON b.id = p.rencana_id WHERE b.tahun_anggaran = 2063 AND b.uraian LIKE 'UJIKAT%'")
    await k.query("DELETE FROM buku_besar_aset WHERE tahun_anggaran = 2063 AND uraian LIKE 'UJIKAT%'")
    await k.query("DELETE i FROM bba_penawaran_item i JOIN bba_penawaran w ON w.id = i.penawaran_id WHERE w.rekanan LIKE 'UJIKAT%'")
    await k.query("DELETE FROM bba_penawaran WHERE rekanan LIKE 'UJIKAT%'")
    await k.query("DELETE FROM bba_barang WHERE nama LIKE 'UJIKAT %'")
    await k.query("DELETE FROM bba_kategori_aset WHERE nama LIKE 'UJIKAT%'")
    await k.query("DELETE FROM bba_kategori_induk WHERE nama LIKE 'UJIKAT%'")
    await k.query("DELETE FROM bba_kelompok_kib WHERE nama LIKE 'UJIKAT%'")
  }
  await bersih()
  const B = await import('../lib/data/buku-besar-aset')
  const P = await import('../lib/data/bba-penerimaan')
  const W = await import('../lib/data/bba-penawaran')
  const D = await import('../lib/data/db')
  const [u] = await k.query("SELECT id FROM users WHERE status = 'AKTIF' ORDER BY id LIMIT 1") as [Array<{ id: number }>, unknown]
  const userId = Number(u[0]?.id ?? 0)
  const versi = async (id: number) => (await B.getAsetById(id))!.version
  const ref1 = [{ sumber: 'LAINNYA' as const, nama_penyedia: 'PT UJIKAT', harga: 1_000_000 }]
  try {
    const m = await B.listKategoriLengkap()
    const modal = m.induk.find(i => i.nama === 'Modal')!, bj = m.induk.find(i => i.nama === 'Barang dan Jasa')!
    ok('C1 migrasi: tiga induk bawaan + enam kelompok KIB bawaan', !!modal && !!bj && m.induk.some(i => i.nama === 'Pegawai')
      && ['TANAH', 'PERALATAN DAN MESIN', 'GEDUNG DAN BANGUNAN', 'JALAN, IRIGASI, DAN JARINGAN', 'KONSTRUKSI DALAM PENGERJAAN (KDP)', 'ALKES & ALDOK'].every(n => m.kelompok_kib.some(x => x.nama === n && x.bawaan)))

    const jAlkes = await B.createJenisKategori({ kategori_id: modal.id, jenis_kategori: 'UJIKAT Belanja Modal Alat Kedokteran', kode_rekening: '5.2.02.07.01.0001' })
    const jAtk = await B.createJenisKategori({ kategori_id: bj.id, jenis_kategori: 'UJIKAT Belanja ATK', kode_rekening: '5.1.02.01.01.0024', kelompok_kib: 'TANAH' })
    ok('C2 jenis Modal: kelompok KIB terdeteksi dari uraian; jenis Barang & Jasa: KIB dibuang', jAlkes.kelompok_kib === 'ALKES & ALDOK' && jAtk.kelompok_kib === null)
    const kembar = await coba(() => B.createJenisKategori({ kategori_id: bj.id, jenis_kategori: 'ujikat belanja atk', kode_rekening: '5.1.02.01.01.0024' }))
    ok('C3 jenis kembar (nama & kode sama di induk yang sama) ditolak', kembar instanceof B.BbaKategoriKembarError)
    const kibAsing = await coba(() => B.createJenisKategori({ kategori_id: modal.id, jenis_kategori: 'UJIKAT X', kelompok_kib: 'UJIKAT TIDAK ADA' }))
    ok('C4 kelompok KIB di luar Master ditolak (L68)', kibAsing instanceof B.BbaKategoriTidakDikenalError)

    const brg = await B.createBarang({ nama: 'UJIKAT Kursi', jenis_kategori_id: jAtk.id }, userId)
    const [bg] = await k.query('SELECT kategori, jenis_kategori, kode_rekening FROM bba_barang WHERE id = ?', [brg.id]) as [Array<Record<string, string>>, unknown]
    ok('C5 barang: jenis dipilih → kategori, nama jenis, kode rekening terisi dari Master', bg[0].kategori === 'Barang dan Jasa' && bg[0].jenis_kategori === 'UJIKAT Belanja ATK' && bg[0].kode_rekening === '5.1.02.01.01.0024')

    const atk = await B.createAset({ tahun_anggaran: 2063, uraian: 'UJIKAT atk', barang_id: brg.id, jenis_rencana: 'PENAMBAHAN', sumber_anggaran: 'BLUD', vol: 2, harga: 1_000_000, referensi: ref1, jenis_kategori_id: jAtk.id }, userId)
    const alkes = await B.createAset({ tahun_anggaran: 2063, uraian: 'UJIKAT alkes', barang_id: brg.id, jenis_rencana: 'PENAMBAHAN', sumber_anggaran: 'BLUD', vol: 1, harga: 1_000_000, referensi: ref1, jenis_kategori_id: jAlkes.id }, userId)
    const ra = (await B.getAsetById(atk.id))!, rb = (await B.getAsetById(alkes.id))!
    ok('C6 item: kode rekening otomatis dari jenis, kelompok KIB hanya untuk Modal',
      ra.kategori === 'Barang dan Jasa' && ra.kode_rekening === '5.1.02.01.01.0024' && ra.kelompok_kib === null
      && rb.kategori === 'Modal' && rb.kode_rekening === '5.2.02.07.01.0001' && rb.kelompok_kib === 'ALKES & ALDOK')

    const kibPaksa = await B.createAset({ tahun_anggaran: 2063, uraian: 'UJIKAT kib paksa', sumber_anggaran: 'BLUD', vol: 1, harga: 1, jenis_kategori_id: jAtk.id, kelompok_kib: 'TANAH' }, userId)
    ok('C6b kelompok KIB yang dikirim untuk item bukan Modal dibuang server', (await B.getAsetById(kibPaksa.id))!.kelompok_kib === null)

    // Cermin SQL `SYARAT_MODAL` = `adalahModal` untuk tiap bentuk data (lama & baru).
    const bentuk: Array<[string | null, string | null, string | null]> = [
      ['Modal', null, '5.1.02'], ['Barang dan Jasa', 'TANAH', '5.2.01'], [null, 'tanah', null], [null, 'ALKES', '5.1.02'], [null, 'ATK', null],
      [null, null, '5.1.02.01'], [null, null, '5.01.2'], [null, null, '5.10.1'], [null, null, '5.2.02'], [null, null, null], [' ', '', ''], ['pegawai', null, '5.2'],
    ]
    const id: number[] = []
    for (const [i, [kat, lama, kode]] of bentuk.entries()) {
      const [r] = await k.query("INSERT INTO buku_besar_aset (canonical_id, tahun_anggaran, uraian, kategori, kategori_aset, kode_rekening, status, anggaran) VALUES (?, 2063, ?, ?, ?, ?, 'DIRENCANAKAN', 'BELUM')",
        [`UJIKAT-${i}`, `UJIKAT bentuk ${i}`, kat, lama, kode]) as [{ insertId: number }, unknown]
      id.push(r.insertId)
    }
    const hasil = await D.queryMany<{ id: number; m: number }>(D.sql`SELECT b.id, ${B.SYARAT_MODAL} AS m FROM buku_besar_aset b WHERE b.id IN (${id})`)
    const beda = bentuk.filter(([kat, lama, kode], i) => (Number(hasil.find(h => Number(h.id) === id[i])?.m) === 1) !== adalahModal({ kategori: kat, kategori_aset: lama, kode_rekening: kode }))
    ok(`C7 SYARAT_MODAL (SQL) = adalahModal (JS) pada ${bentuk.length} bentuk data`, beda.length === 0, JSON.stringify(beda))
    const sm = await B.listAset({ tahun: 2063, kategori: 'Modal', page: 1, limit: 100 })
    ok('C8 saringan Kategori=Modal memakai aturan yang sama', sm.rows.filter(r => r.uraian.startsWith('UJIKAT bentuk')).length === bentuk.filter(([a, b2, kd]) => adalahModal({ kategori: a, kategori_aset: b2, kode_rekening: kd })).length)
    const ex = await B.rencanaUntukExcel(2063, { kategori: 'Modal' })
    ok('C8b Excel daftar rencana Kategori=Modal = daftar layar (item lama tanpa kategori ikut)', ex.rows.filter(r => r.uraian.startsWith('UJIKAT bentuk')).length === sm.rows.filter(r => r.uraian.startsWith('UJIKAT bentuk')).length)
    // §9.7 menyembunyikan baris tanpa kelompok saat saringan kelompok aktif — jumlahnya harus bisa disebut.
    {
      const sapu: Array<[string, string | null]> = [['UJIKAT sapu 1', 'ALKES & ALDOK'], ['UJIKAT sapu 2', 'KOMPUTER'], ['UJIKAT sapu 3', null]]
      const idsSapu: number[] = []
      for (const [uraian, kib] of sapu) {
        const [r] = await k.query("INSERT INTO buku_besar_aset (canonical_id, tahun_anggaran, uraian, kategori, kelompok_kib, status, anggaran) VALUES (?, 2063, ?, 'Modal', ?, 'DIRENCANAKAN', 'BELUM')",
          [`UJIKAT-SAPU-${idsSapu.length}`, uraian, kib]) as [{ insertId: number }, unknown]
        idsSapu.push(r.insertId)
      }
      const kueri = { tahun: 2063, kelompok: 'ALKES & ALDOK', q: 'UJIKAT sapu', page: 1, limit: 10 }
      ok('C8c hitungTanpaKelompok: yang dihitung hanya baris tanpa kelompok (baris berkelompok lain tidak ikut)',
        await B.hitungTanpaKelompok(kueri) === 1, String(await B.hitungTanpaKelompok(kueri)))
      ok('C8d hitungTanpaKelompok tetap menghormati saringan lain (kategori Barang dan Jasa → 0)',
        await B.hitungTanpaKelompok({ ...kueri, kategori: 'Barang dan Jasa' }) === 0)
      await k.query('DELETE FROM buku_besar_aset WHERE id IN (?)', [idsSapu])
    }
    await k.query('DELETE FROM buku_besar_aset WHERE id IN (?)', [id])

    await B.tandaiAnggaran({ item: [{ id: atk.id, expected_version: await versi(atk.id), anggaran: 'DIDANAI' }, { id: alkes.id, expected_version: await versi(alkes.id), anggaran: 'DIDANAI' }] }, userId)
    await P.catatPenerimaan({ rencana_id: atk.id, expected_version: await versi(atk.id), tgl: '2026-02-01', vol: 2, harga_satuan: 1_000_000 }, userId)
    await P.catatPenerimaan({ rencana_id: alkes.id, expected_version: await versi(alkes.id), tgl: '2026-02-01', vol: 1, harga_satuan: 1_000_000 }, userId)
    const setahun = await B.rencanaSetahun(2063)
    const xa = setahun.find(r => r.id === atk.id)!, xb = setahun.find(r => r.id === alkes.id)!
    ok('C9 Barang & Jasa diterima penuh → langsung Tercatat (tidak menunggu register)', xa.belum_dicatat === 0 && tahapRencana(xa) === 'TERCATAT', String(xa.belum_dicatat))
    ok('C10 Modal diterima → menunggu register', xb.belum_dicatat === 1 && tahapRencana(xb) === 'DITERIMA_PENUH')
    const antre = await P.antreanBukuAset()
    ok('C11 antrean Buku Aset: hanya yang Modal', antre.terima.some(t => t.rencana_id === alkes.id) && !antre.terima.some(t => t.rencana_id === atk.id))
    const [pa] = await k.query('SELECT id FROM bba_penerimaan WHERE rencana_id = ?', [atk.id]) as [Array<{ id: number }>, unknown]
    const tolakTempat = await coba(() => P.tempatkan({ penerimaan_id: pa[0].id, jumlah: 1, golongan: 'B', nama_resmi: 'UJIKAT', kondisi: 'B' }, userId))
    ok('C12 menempatkan penerimaan bukan Modal ditolak server', tolakTempat instanceof P.PenerimaanDitolakError)

    const pindah = await coba(async () => B.updateAset({ id: atk.id, expected_version: await versi(atk.id), jenis_kategori_id: jAlkes.id }, userId))
    ok('C13 sesudah diterima: pindah ke Modal ditolak (antrean ditentukan kategorinya)', pindah instanceof B.BbaKategoriBekuError && (await B.getAsetById(atk.id))!.kategori === 'Barang dan Jasa')
    const jAtk2 = await B.createJenisKategori({ kategori_id: bj.id, jenis_kategori: 'UJIKAT Belanja Kertas', kode_rekening: '5.1.02.01.01.0025' })
    await B.updateAset({ id: atk.id, expected_version: await versi(atk.id), jenis_kategori_id: jAtk2.id }, userId)
    ok('C14 jenis lain di kategori yang sama tetap boleh', (await B.getAsetById(atk.id))!.jenis_kategori === 'UJIKAT Belanja Kertas')
    await B.updateAset({ id: atk.id, expected_version: await versi(atk.id), uraian: 'UJIKAT atk diubah' }, userId)
    ok('C15 Simpan tanpa kategori tidak mengosongkan kategori (L87)', (await B.getAsetById(atk.id))!.jenis_kategori_id === jAtk2.id)

    const vSebelum = await versi(atk.id)
    await B.updateJenisKategori({ id: jAtk2.id, jenis_kategori: 'UJIKAT Belanja Kertas HVS' })
    const sesudahNama = (await B.getAsetById(atk.id))!
    ok('C16 ganti nama jenis menjalar ke pemakai, angka kunci item tidak naik (tab terbuka tidak kena 409)', sesudahNama.jenis_kategori === 'UJIKAT Belanja Kertas HVS' && sesudahNama.version === vSebelum)
    const kib = await B.createKelompokKib({ nama: 'UJIKAT KIB LAIN' })
    await B.updateJenisKategori({ id: jAlkes.id, kelompok_kib: kib.nama })
    const [rk] = await k.query('SELECT id FROM bba_kelompok_kib WHERE nama = ?', [kib.nama]) as [Array<{ id: number }>, unknown]
    const tolakKib = await coba(() => B.deleteKelompokKib(rk[0].id))
    ok('C17 kelompok KIB yang masih dipakai jenis tidak bisa dihapus', tolakKib instanceof B.BbaKategoriDipakaiError)
    await B.updateJenisKategori({ id: jAlkes.id, kelompok_kib: 'ALKES & ALDOK' })
    await k.query('UPDATE buku_besar_aset SET kelompok_kib = ? WHERE id = ?', [kib.nama, alkes.id])
    const tolakKib2 = await coba(() => B.deleteKelompokKib(rk[0].id))
    ok('C18 … juga yang masih dipakai rencana (teks), pesannya menyebut jumlahnya', tolakKib2 instanceof B.BbaKategoriDipakaiError && /1 rencana/.test((tolakKib2 as Error).message))
    await k.query("UPDATE buku_besar_aset SET kelompok_kib = 'ALKES & ALDOK' WHERE id = ?", [alkes.id])
    ok('C19 kelompok KIB bebas pemakai bisa dihapus', await B.deleteKelompokKib(rk[0].id))

    const ind = await B.createKategoriInduk('UJIKAT Hibah')
    const jHibah = await B.createJenisKategori({ kategori_id: ind.id, jenis_kategori: 'UJIKAT Hibah Barang' })
    const tolakInduk = await coba(() => B.deleteKategoriInduk(ind.id))
    ok('C20 induk yang masih punya jenis tidak bisa dihapus', tolakInduk instanceof B.BbaKategoriDipakaiError)
    const ih = await B.createAset({ tahun_anggaran: 2063, uraian: 'UJIKAT hibah', sumber_anggaran: 'LAINNYA', vol: 1, harga: 1, jenis_kategori_id: jHibah.id }, userId)
    await B.deleteJenisKategori(jHibah.id)
    const sesudahHapus = (await B.getAsetById(ih.id))!
    ok('C21 hapus jenis: item tetap menyimpan nama jenisnya, tautan id dilepas', sesudahHapus.jenis_kategori === 'UJIKAT Hibah Barang' && sesudahHapus.jenis_kategori_id === null)
    await B.deleteKategoriInduk(ind.id)
    const sesudahInduk = (await B.getAsetById(ih.id))!
    ok('C22 hapus induk kustom: kategori_id pemakai dilepas, teksnya tetap', sesudahInduk.kategori_id === null && sesudahInduk.kategori === 'UJIKAT Hibah')
    await B.updateAset({ id: ih.id, expected_version: sesudahInduk.version, uraian: 'UJIKAT hibah 2' }, userId)
    ok('C23 item yang kategorinya sudah dihapus tetap bisa disimpan', (await B.getAsetById(ih.id))!.uraian === 'UJIKAT hibah 2')

    const sr = await W.simpanPenawaran({ kepala: { rekanan: 'UJIKAT PT', tgl_surat: '2026-01-02', jenis_kategori_id: jAtk.id }, item: [{ nama_barang: 'Kertas', harga_satuan: 50_000 }] }, userId)
    const s1 = (await W.listPenawaran('UJIKAT PT'))[0]
    await W.simpanPenawaran({ id: sr.id, expected_version: s1.version, kepala: { rekanan: 'UJIKAT PT', tgl_surat: '2026-01-02', catatan: 'ubah' }, item: [{ id: s1.item[0].id, nama_barang: 'Kertas', harga_satuan: 51_000 }] }, userId)
    const s2 = (await W.listPenawaran('UJIKAT PT'))[0]
    ok('C24 surat: diubah tanpa kategori → kategori & kode rekening tetap (L87)', s2.jenis_kategori_id === jAtk.id && s2.kode_rekening === '5.1.02.01.01.0024' && s2.catatan === 'ubah')

    // master_akun bukan tabel bertahun: baris uji berkode persis "UJIRK.n" dan dibuang persis itu (L92).
    const nAkun = BATAS_CARI_REKENING + 5
    const isiAkun = Array.from({ length: nAkun }, (_, i) => [`UJIRK.${String(i).padStart(3, '0')}`, i === 7 ? 'UJIRK Belanja Modal Peralatan Kantor' : `UJIRK Belanja Modal Tanah ${i}`, 0])
    await k.query('INSERT INTO master_akun (kode, uraian, urutan) VALUES ?', [isiAkun])
    const semua = await B.cariRekeningBlud('ujirk belanja modal')
    ok('C26 hasil > batas: terpotong dilaporkan, data tepat sebatas', semua.terpotong && semua.data.filter(r => r.kode.startsWith('UJIRK.')).length === BATAS_CARI_REKENING)
    const dua = await B.cariRekeningBlud('ujirk modal alat')
    ok('C27 dua kata tak bersambung tetap ketemu ("modal alat" → "Modal Peralatan")', !dua.terpotong && dua.data.length === 1 && dua.data[0].kode === 'UJIRK.007')
    const kode = await B.cariRekeningBlud('UJIRK.20')
    ok('C28 cari lewat awal kode', !kode.terpotong && kode.data.map(r => r.kode).join() === 'UJIRK.200,UJIRK.201,UJIRK.202,UJIRK.203,UJIRK.204')
  } finally {
    await k.query("DELETE FROM master_akun WHERE kode LIKE 'UJIRK.%'")
    await bersih()
    const [sisa] = await k.query(`SELECT (SELECT COUNT(*) FROM buku_besar_aset WHERE tahun_anggaran = 2063) AS r,
      (SELECT COUNT(*) FROM bba_kategori_aset WHERE nama LIKE 'UJIKAT%') AS j, (SELECT COUNT(*) FROM bba_kategori_induk WHERE nama LIKE 'UJIKAT%') AS i,
      (SELECT COUNT(*) FROM bba_kelompok_kib WHERE nama LIKE 'UJIKAT%') AS kb, (SELECT COUNT(*) FROM bba_penawaran WHERE rekanan LIKE 'UJIKAT%') AS w, (SELECT COUNT(*) FROM master_akun WHERE kode LIKE 'UJIRK.%') AS ma`) as [Array<Record<string, number>>, unknown]
    ok('C25 kotak pasir bersih', Object.values(sisa[0]).every(v => Number(v) === 0), JSON.stringify(sisa[0]))
    await k.end()
  }
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`)
if (gagal.length) { console.log(gagal.map(g => `  - ${g}`).join('\n')); process.exit(1) }
process.exit(0)
