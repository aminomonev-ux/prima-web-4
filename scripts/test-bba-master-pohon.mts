#!/usr/bin/env npx tsx
// scripts/test-bba-master-pohon.mts — Master BBA: Golongan KIB & sub kelompok, pohon Barang, Unduh/Impor/Kosongkan Master.
// Konsep: docs/konsep/bba/CONCEPT-bba-master-pohon.md.
// Jalankan: npx tsx --env-file=.env.local scripts/test-bba-master-pohon.mts
// Bagian D memakai MySQL sungguhan (kotak pasir 2058, data berawalan "UJIM"), dibersihkan otomatis. Kosongkan Master
// diuji di dalam transaksi yang DIBATALKAN — Master di basis data itu tidak ikut terhapus. Tanpa MySQL bagian D gagal.
import { readFileSync } from 'node:fs'
import mysql from 'mysql2/promise'
import ExcelJS from 'exceljs'
import { ruasKodeModal, ruasKodeAset, kelompokDariRuas, tebakKelompok, jalurKelompok, labelKelompok, alasanTolakKelompok, POLA_RUAS, polaRuas } from '../lib/bba/kelompok'
import { SUSUNAN_KELOMPOK_KIB, KELOMPOK_KIB_SUSUNAN_BAWAAN, golonganDariKelompokKib, deteksiKelompokKib, type KelompokKibItem } from '../lib/bba/kategori'
import { susunPohon, barangTerpakai, TANPA_REKENING, type BahanPohon } from '../lib/bba/pohon-barang'
import {
  bacaMasterGrid, rencanaImporMaster, ringkasKosongkan, alasanTolakKosongkan, barangDitahan, kunciRekening, KOLOM_MASTER, ALASAN_KOSONGKAN_MIN,
  type BarisMaster, type MasterAda, type PakaiBarang,
} from '../lib/bba/master-data'
import { tulisBukuMaster, kisiMaster, NAMA_LEMBAR_MASTER } from '../lib/bba/master-excel'
import { KelompokKibUpdateSchema, KosongkanMasterSchema, KategoriPostSchema } from '../lib/data/buku-besar-aset-schemas'

let lulus = 0
const gagal: string[] = []
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`) }
  else { gagal.push(nama); console.log(`FAIL  ${nama}${ket ? ' — ' + ket : ''}`) }
}
const sumber = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const coba = async <T,>(f: () => Promise<T>): Promise<T | Error> => { try { return await f() } catch (e) { return e as Error } }
const tanpaKomentar = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
const badan = (isi: string, nama: string) => { const i = isi.indexOf(`export async function ${nama}(`); const j = isi.indexOf('\nexport ', i + 10); return isi.slice(i, j < 0 ? undefined : j) }
const urut = (isi: string, ...potongan: string[]) => potongan.every((p, i) => isi.includes(p) && (i === 0 || isi.indexOf(potongan[i - 1]) < isi.indexOf(p)))
const K = KELOMPOK_KIB_SUSUNAN_BAWAAN

console.log('A. Aturan murni: ruas kode, kelompok, pohon, berkas Master')
const r = (k: string) => { const x = ruasKodeModal(k); return x ? `${x.g}.${x.rr ?? '-'}` : 'null' }
ok('A1 ruas kode rekening modal terbaca dari empat bentuk Master Akun; "9.9"/"99.99" pengisi dilompati, rincian 99 sungguhan tidak',
  r('5.2.02.07.01.0001') === '2.07' && r('5.2.0.2.9.9.07.01.0002') === '2.07' && r('5.2.02.99.99.05.01') === '2.05' && r('5.02.02.10') === '2.10'
  && r('5.2.3') === '3.-' && r('5.2.02.99') === '2.99' && r('5.2.02.99.99') === '2.99' && r('5.1.02.01') === 'null' && r('5.2.0') === 'null' && r(' 5.2.0.1.9.9.01.03 ') === '1.01'
  && r('5.2.02.99.99.9999.07.01.0001') === '2.07' && r('5.2.6.99.99.9999.1.01.0005') === '6.01' && r('5.2.02.99.99.9999') === '2.-',
  [r('5.2.02.07.01.0001'), r('5.2.0.2.9.9.07.01.0002'), r('5.2.02.99.99.05.01'), r('5.2.02.99'), r('5.2.02.99.99'), r('5.2.02.99.99.9999.07.01.0001')].join())
ok('A1b bentuk keempat (sub rincian 9999) ikut ditebak sub-nya, seperti skrip isi massal kategori Modal',
  tebakKelompok(K, '5.2.02.99.99.9999.10.01.0001', 'Belanja modal Personal computer') === 'KOMPUTER'
  && tebakKelompok(K, '5.2.02.99.99.9999.05.02.0001', 'Belanja Modal Mebel') === 'ALAT KANTOR & RUMAH TANGGA')
ok('A2 ruas kode barang provinsi bersusun sama (1.3.g.rr)', JSON.stringify(ruasKodeAset('1.3.2.07.01.02.001')) === '{"g":2,"rr":"07"}' && JSON.stringify(ruasKodeAset('1.3.3')) === '{"g":3,"rr":null}' && ruasKodeAset('1.2.2.07') === null)
ok('A3 aturan "kelompok.rincian" menang atas aturan "kelompok"; rincian tanpa aturan jatuh ke golongannya',
  kelompokDariRuas(K, { g: 2, rr: '07' })?.nama === 'ALKES & ALDOK' && kelompokDariRuas(K, { g: 2, rr: '04' })?.nama === 'PERALATAN DAN MESIN'
  && kelompokDariRuas(K, { g: 5, rr: '08' })?.nama === 'ASET TAK BERWUJUD' && kelompokDariRuas(K, { g: 5, rr: '01' })?.nama === 'ASET TETAP LAINNYA'
  && kelompokDariRuas(K, { g: 6, rr: null })?.nama === 'ASET TAK BERWUJUD' && kelompokDariRuas(K, null) === null && polaRuas(' 6 , 5.08 ').join() === '6,5.08')
ok('A4 tebakan: KODE menentukan golongan (gedung bernama "rumah sakit" bukan alkes); kata kunci hanya memilih sub di Peralatan & Mesin atau bila tanpa kode',
  tebakKelompok(K, '5.2.03.01', 'Belanja Modal Bangunan Gedung Rumah Sakit') === 'GEDUNG DAN BANGUNAN' && tebakKelompok(K, '5.2.02.02.01', 'Kendaraan Dinas') === 'KENDARAAN'
  && tebakKelompok(K, '5.2.02.04', 'alat kedokteran') === 'ALKES & ALDOK' && tebakKelompok(K, '5.2.02.05', 'lemari alat kedokteran') === 'ALAT KANTOR & RUMAH TANGGA'
  && tebakKelompok(K, null, 'alkes') === 'ALKES & ALDOK' && tebakKelompok(K, '', 'Pekerjaan konstruksi') === 'KONSTRUKSI DALAM PENGERJAAN (KDP)' && tebakKelompok(K, '5.1.02', 'ATK') === null)
const kustom: KelompokKibItem[] = [...K, { id: 99, nama: 'AMBULANS', bawaan: false, urutan: 99, induk_id: K.find(k => k.nama === 'PERALATAN DAN MESIN')!.id, golongan: null, ruas: null }]
ok('A5 jalur & label: sub menunjuk golongan induknya; nama di luar Master ditulis apa adanya',
  jalurKelompok(K, 'alkes & aldok')?.golongan === 'B' && jalurKelompok(K, 'ALKES & ALDOK')?.sub?.nama === 'ALKES & ALDOK' && jalurKelompok(K, 'TANAH')?.sub === null
  && labelKelompok(K, 'ALKES & ALDOK') === 'B · PERALATAN DAN MESIN › ALKES & ALDOK' && labelKelompok(K, 'TANAH') === 'A · TANAH'
  && labelKelompok(K, 'ASET TAK BERWUJUD') === 'ASET TAK BERWUJUD' && labelKelompok(K, 'Lain-lain') === 'Lain-lain' && labelKelompok(K, null) === '')
ok('A6 golongan awal saat ditempatkan: sub buatan sendiri mengikuti induknya di Master; tanpa Master dipakai susunan bawaan',
  golonganDariKelompokKib('KENDARAAN') === 'B' && golonganDariKelompokKib('AMBULANS', null, kustom) === 'B' && golonganDariKelompokKib('AMBULANS') === null
  && golonganDariKelompokKib('ASET TETAP LAINNYA') === 'E' && golonganDariKelompokKib(null, 'TANAH') === 'A')
ok('A6b Master yang belum punya aturan ruas (migrasi belum dijalankan) tidak membuat tebakan kosong: susunan bawaan yang dipakai',
  deteksiKelompokKib('5.2.02.07.01', 'x', [{ id: 1, nama: 'TANAH', bawaan: true, urutan: 1 }]) === 'ALKES & ALDOK'
  && deteksiKelompokKib('5.2.02.07.01', 'x', kustom.map(k => (k.nama === 'ALKES & ALDOK' ? { ...k, nama: 'ALAT KEDOKTERAN' } : k))) === 'ALAT KEDOKTERAN')
{
  const pm = K.find(k => k.nama === 'PERALATAN DAN MESIN')!, alkes = K.find(k => k.nama === 'ALKES & ALDOK')!
  const t = (k: Parameters<typeof alasanTolakKelompok>[1]) => alasanTolakKelompok(K, k)
  ok('A7 susunan kelompok ditolak: nama kembar, bentuk ruas salah, ruas sudah dipakai, sub di bawah sub, golongan bersub dijadikan sub',
    /sudah ada/.test(t({ nama: 'kendaraan', induk_id: pm.id, ruas: null }) ?? '') && /Ruas kode ditulis/.test(t({ nama: 'X', induk_id: pm.id, ruas: '2.7' }) ?? '')
    && /Ruas 2\.07 sudah dipakai "ALKES & ALDOK"/.test(t({ nama: 'X', induk_id: pm.id, ruas: '2.07' }) ?? '') && /satu tingkat/.test(t({ nama: 'X', induk_id: alkes.id, ruas: null }) ?? '')
    && /masih punya sub/.test(t({ id: pm.id, nama: 'PERALATAN DAN MESIN', induk_id: K[0].id, ruas: '2' }) ?? '')
    && t({ nama: 'ALAT LABORATORIUM', induk_id: pm.id, ruas: '2.08' }) === null && t({ id: alkes.id, nama: 'ALKES', induk_id: pm.id, ruas: '2.07' }) === null
    && POLA_RUAS.test('6, 5.08') && !POLA_RUAS.test('7') && !POLA_RUAS.test('2.7'))
}
{
  const mig = sumber('docs/migrations/migration-bba-sub-kelompok.sql'), skema = sumber('docs/schema-mysql.sql')
  ok('A8 susunan bawaan = isi awal migrasi DAN skema acuan (nama, ruas, golongan tiap kelompok)',
    SUSUNAN_KELOMPOK_KIB.every(k => mig.includes(`'${k.nama}'`) && skema.includes(`'${k.nama}'`) && (!k.ruas || (mig.includes(`'${k.ruas}'`) && skema.includes(`'${k.ruas}'`))))
    && SUSUNAN_KELOMPOK_KIB.filter(k => k.golongan).every(k => new RegExp(`golongan = '${k.golongan}'[^\\n]*WHERE nama = '${k.nama.replace(/[()]/g, '\\$&')}'`).test(mig))
    && SUSUNAN_KELOMPOK_KIB.filter(k => k.induk).every(k => k.induk === 'PERALATAN DAN MESIN' && k.ruas!.startsWith('2.')) && SUSUNAN_KELOMPOK_KIB.filter(k => k.golongan).map(k => k.golongan).join('') === 'ABCDEF')
}
{
  const b = (id: number, nama: string, o: Partial<BahanPohon> = {}): BahanPohon => ({ id, nama, kategori: 'Modal', jenis_kategori: 'Belanja Modal Alat Kedokteran Umum', kode_rekening: '5.2.02.07.01', kelompok_kib: 'ALKES & ALDOK', jumlah_item: 0, jumlah_pendataan: 0, jumlah_aset: 0, jumlah_penawaran: 0, ...o })
  const rows = [
    b(1, 'USG'), b(2, 'CT Scan'), b(3, 'Mobil Ambulans', { jenis_kategori: 'Belanja Modal Kendaraan', kode_rekening: '5.2.02.02.01', kelompok_kib: 'KENDARAAN' }),
    b(4, 'Kertas HVS', { kategori: 'Barang dan Jasa', jenis_kategori: 'Belanja ATK', kode_rekening: '5.1.02.01', kelompok_kib: null }),
    b(5, 'Barang Lepas', { kategori: null, jenis_kategori: null, kode_rekening: null, kelompok_kib: null }),
    b(6, 'Gedung IGD', { jenis_kategori: 'Belanja Modal Gedung', kode_rekening: '5.2.03.01', kelompok_kib: 'GEDUNG DAN BANGUNAN' }),
  ]
  const p = susunPohon(rows, [{ nama: 'Barang dan Jasa', urutan: 1 }, { nama: 'Modal', urutan: 2 }], K)
  const teks = p.map(x => x.jenis === 'kepala' ? `${'#'.repeat(x.tingkat + 1)}${x.huruf ?? ''}${x.teks}(${x.jumlah})` : x.jenis === 'rekening' ? `r:${x.kode}(${x.jumlah})` : x.barang.nama).join(' | ')
  ok('A9 pohon Barang: Jenis belanja › Golongan (berhuruf) › Sub › Rekening › Barang, urut Master; tanpa rekening paling bawah; kepala menghitung isinya',
    teks === '#Barang dan Jasa(1) | r:5.1.02.01(1) | Kertas HVS | #Modal(4) | ##BPERALATAN DAN MESIN(3) | ###KENDARAAN(1) | r:5.2.02.02.01(1) | Mobil Ambulans | ###ALKES & ALDOK(2) | r:5.2.02.07.01(2) | CT Scan | USG | ##CGEDUNG DAN BANGUNAN(1) | r:5.2.03.01(1) | Gedung IGD | '
      + `#${TANPA_REKENING}(1) | Barang Lepas`, teks)
  ok('A10 "dipakai" = rencana, register, pendataan lama, atau surat penawaran', !barangTerpakai(b(1, 'x')) && barangTerpakai(b(1, 'x', { jumlah_penawaran: 1 })) && barangTerpakai(b(1, 'x', { jumlah_aset: 2 })))
}
{
  const grid = [
    ['MASTER BARANG DAN REKENING BELANJA'], [], ['Jenis Belanja', 'Kode', 'Rekening Belanja', 'Sub Kelompok', 'Nama Barang', 'Satuan', 'Catatan'],
    ['Modal', '5.2.02.07.01', 'Belanja Modal Alat Kedokteran Umum', '', '  CT   Scan ', 'unit', 'x'], [null, null, null, null, null, null],
    ['Modal', '5.2.02.02.01', 'Belanja Modal Kendaraan', 'KENDARAAN', '', ''], ['', '', '', '', 'Barang Lepas', 'buah'], ['Modal', '', '', '', '', 'unit'],
  ]
  const h = bacaMasterGrid(grid)
  ok('A11 pembaca berkas: kolom dari JUDUL (alias diterima, kolom asing dilewati), kop & baris kosong dilewati, nama barang dirapikan, baris tanpa barang = rekening saja, baris tanpa rekening & barang dilewati',
    h.masalah.length === 0 && h.baris.length === 3 && h.baris[0].barang === 'CT Scan' && h.baris[0].kode_rekening === '5.2.02.07.01' && h.baris[0].baris === 4
    && h.baris[1].barang === '' && h.baris[1].kelompok_kib === 'KENDARAAN' && h.baris[2].nama_rekening === '' && h.baris[2].satuan === 'buah'
    && bacaMasterGrid([['Nomor', 'Catatan'], ['1', 'x']]).masalah.length === 1 && KOLOM_MASTER.join() === 'Jenis Belanja,Kode Rekening,Nama Rekening,Kelompok KIB,Barang,Satuan', JSON.stringify(h))
}
{
  const ada: MasterAda = {
    induk: [{ id: 1, nama: 'Barang dan Jasa' }, { id: 2, nama: 'Modal' }],
    jenis: [{ id: 10, kategori_id: 2, nama: 'Belanja Modal Alat Kedokteran Umum', kode_rekening: '5.2.02.07.01' }, { id: 11, kategori_id: 1, nama: 'Belanja ATK', kode_rekening: null }],
    barang: [{ id: 1, nama: 'CT Scan' }], kelompok: K,
  }
  const bm = (o: Partial<BarisMaster>): BarisMaster => ({ baris: 5, jenis_belanja: 'Modal', kode_rekening: '', nama_rekening: '', kelompok_kib: '', barang: '', satuan: '', ...o })
  const p = rencanaImporMaster(ada, [
    bm({ kode_rekening: '5.2.02.07.01', nama_rekening: 'Nama lain, kode sama', barang: 'ct  scan' }),
    bm({ kode_rekening: '5.2.02.07.01', nama_rekening: 'x', barang: 'USG', satuan: 'unit' }),
    bm({ kode_rekening: '5.2.02.02.01', nama_rekening: 'Belanja Modal Kendaraan', barang: 'Mobil Ambulans' }),
    bm({ kode_rekening: '5.2.02.02.01', nama_rekening: 'Belanja Modal Kendaraan', barang: 'Sepeda Motor' }),
    bm({ kode_rekening: '5.2.03.01', nama_rekening: 'Belanja Modal Gedung Rumah Sakit', kelompok_kib: 'gedung dan bangunan' }),
    bm({ jenis_belanja: 'barang dan jasa', nama_rekening: 'Belanja ATK', barang: 'Kertas HVS' }),
    bm({ jenis_belanja: 'Barang dan Jasa', kode_rekening: '5.1.02.02', nama_rekening: 'Belanja Bahan', kelompok_kib: 'TANAH' }),
    bm({ jenis_belanja: '', barang: 'Barang Lepas' }),
    bm({ kode_rekening: '5.2.03.01', nama_rekening: 'Belanja Modal Gedung Rumah Sakit', barang: 'usg' }),
  ])
  ok('A12 rencana impor hanya MENAMBAH: rekening dikenali lewat jenis belanja + kode (atau nama bila tanpa kode), barang lewat namanya; yang sudah ada dilewati',
    p.masalah.length === 0 && p.rekeningAda === 2 && p.barangAda === 1 && p.rekening.map(x => x.nama).join('|') === 'Belanja Modal Kendaraan|Belanja Modal Gedung Rumah Sakit|Belanja Bahan'
    && p.barang.map(x => x.nama).join('|') === 'USG|Mobil Ambulans|Sepeda Motor|Kertas HVS|Barang Lepas', JSON.stringify({ r: p.rekening.map(x => x.nama), b: p.barang.map(x => x.nama), m: p.masalah }))
  const usg = p.barang.find(x => x.nama === 'USG')!, hvs = p.barang.find(x => x.nama === 'Kertas HVS')!, mobil = p.barang.find(x => x.nama === 'Mobil Ambulans')!
  ok('A13 barang menunjuk rekeningnya (yang sudah ada lewat id, yang baru lewat kunci); kelompok KIB ditebak dari kode, diisi tangan dipakai, bukan Modal tanpa KIB; barang kembar di berkas = kemunculan pertama',
    usg.rekening_id === 10 && usg.satuan === 'unit' && hvs.rekening_id === 11 && mobil.rekening_kunci === kunciRekening(2, '5.2.02.02.01', '') && p.barang.find(x => x.nama === 'Barang Lepas')!.rekening_kunci === null
    && p.rekening[0].kelompok_kib === 'KENDARAAN' && p.rekening[1].kelompok_kib === 'GEDUNG DAN BANGUNAN' && p.rekening[2].kelompok_kib === null && p.peringatan.length === 1)
  const salah = rencanaImporMaster(ada, [bm({ jenis_belanja: 'Hibah', nama_rekening: 'x' }), bm({ nama_rekening: 'y', kelompok_kib: 'TIDAK ADA' }), bm({ kode_rekening: '5.2.02', nama_rekening: '' }), bm({ jenis_belanja: '', nama_rekening: 'z' })])
  ok('A14 masalah disebut per baris: jenis belanja tak dikenal / kosong, kelompok KIB tak dikenal, nama rekening kosong',
    salah.masalah.length === 4 && /Jenis Belanja "Hibah"/.test(salah.masalah[0]) && /Kelompok KIB "TIDAK ADA"/.test(salah.masalah[1]) && /Nama Rekening kosong/.test(salah.masalah[2]) && /Jenis Belanja kosong/.test(salah.masalah[3]))
}
{
  const pb = (id: number, o: Partial<PakaiBarang>): PakaiBarang => ({ id, nama: `B${id}`, rencana: 0, aset: 0, pendataan: 0, penawaran: 0, ...o })
  const barang = [pb(1, {}), pb(2, { penawaran: 3 }), pb(3, { rencana: 1, penawaran: 5 }), pb(4, { aset: 2 }), pb(5, { pendataan: 1 })]
  const semua = ringkasKosongkan({ barang: true, rekening: true }, barang, 7)
  ok('A15 Kosongkan: barang yang dipakai rencana, register, atau pendataan DITAHAN; yang hanya dipakai penawaran dilepas lalu dihapus; jumlah = barang dihapus + rekening',
    barangDitahan(barang[2]) && barangDitahan(barang[3]) && barangDitahan(barang[4]) && !barangDitahan(barang[1])
    && semua.barang.dihapus === 2 && semua.barang.ditahan.length === 3 && semua.barang.lepasPenawaran === 3 && semua.rekening.dihapus === 7 && semua.jumlah === 9
    && /1 rencana/.test(semua.barang.ditahan[0].sebab) && ringkasKosongkan({ barang: false, rekening: true }, barang, 7).jumlah === 7 && ringkasKosongkan({ barang: true, rekening: false }, barang, 7).jumlah === 2)
  ok('A16 penolakan Kosongkan berurutan: tidak ada yang bisa dihapus → alasan → jumlah yang diketik',
    alasanTolakKosongkan(ringkasKosongkan({ barang: true, rekening: false }, [barang[2]], 0), { alasan: 'x'.repeat(20), jumlah_diketik: 0 })?.kode === 'KOSONG'
    && alasanTolakKosongkan(semua, { alasan: '    pendek    ', jumlah_diketik: 9 })?.kode === 'ALASAN' && 'x'.repeat(ALASAN_KOSONGKAN_MIN).length === ALASAN_KOSONGKAN_MIN
    && alasanTolakKosongkan(semua, { alasan: 'Master diisi ulang', jumlah_diketik: 8 })?.kode === 'JUMLAH_BEDA' && alasanTolakKosongkan(semua, { alasan: 'Master diisi ulang', jumlah_diketik: 9 }) === null)
}
ok('A17 skema: ruas wajib berbentuk benar; induk/ruas tak dikirim = jangan sentuh; Kosongkan tanpa pilihan ditolak',
  KelompokKibUpdateSchema.safeParse({ aksi: 'kelompok_kib', id: 1, nama: 'X', ruas: '2.08' }).success && !KelompokKibUpdateSchema.safeParse({ aksi: 'kelompok_kib', id: 1, nama: 'X', ruas: 'dua' }).success
  && (KelompokKibUpdateSchema.safeParse({ aksi: 'kelompok_kib', id: 1, nama: 'X' }) as { data: Record<string, unknown> }).data.induk_id === undefined
  && KategoriPostSchema.safeParse({ aksi: 'kelompok_kib', nama: 'X', induk_id: 2, ruas: '' }).success
  && !KosongkanMasterSchema.safeParse({ step: 'pratinjau', barang: false, rekening: false }).success && KosongkanMasterSchema.safeParse({ step: 'pratinjau', barang: true, rekening: false }).success
  && !KosongkanMasterSchema.safeParse({ step: 'hapus', barang: true, rekening: true, alasan: 'pendek', jumlah_diketik: 3 }).success)

console.log('\nB. Berkas Master — ditulis lalu dibaca balik')
{
  const rows = [
    { jenis_belanja: 'Modal', kode_rekening: '5.2.02.07.01', nama_rekening: 'Belanja Modal Alat Kedokteran Umum', kelompok_kib: 'ALKES & ALDOK', barang: 'CT Scan', satuan: 'unit' },
    { jenis_belanja: 'Modal', kode_rekening: '5.2.02.02.01', nama_rekening: 'Belanja Modal Kendaraan', kelompok_kib: 'KENDARAAN', barang: '', satuan: '' },
    { jenis_belanja: '', kode_rekening: '', nama_rekening: '', kelompok_kib: '', barang: 'Barang Lepas', satuan: 'buah' },
  ]
  const wb = new ExcelJS.Workbook()
  tulisBukuMaster(wb, rows, '2026-12-09 10:00 WIB')
  const wb2 = new ExcelJS.Workbook()
  await wb2.xlsx.load(await wb.xlsx.writeBuffer() as ArrayBuffer)
  const h = bacaMasterGrid(kisiMaster(wb2))
  ok('B1 unduhan Master terbaca balik identik (kode rekening tetap teks), lewat lembar bernama Master BBA',
    wb2.worksheets[0].name === NAMA_LEMBAR_MASTER && h.masalah.length === 0
    && JSON.stringify(h.baris.map(({ baris: _b, ...x }) => x)) === JSON.stringify(rows), JSON.stringify(h))
}

console.log('\nC. Sambungan: server, route, dan layar')
const dData = tanpaKomentar(sumber('lib/data/buku-besar-aset.ts')), dMaster = tanpaKomentar(sumber('lib/data/bba-master.ts'))
ok('C1 penebak kelompok di server memakai Kelompok KIB dari Master (aturan ruasnya bisa disunting), bukan daftar mati',
  dData.includes('deteksiKelompokKib(kode_rekening, jenis_kategori, await daftarKelompokKib(q))') && dData.includes('deteksiKelompokKib(kode, namaJenis, await daftarKelompokKib(tx))')
  && tanpaKomentar(sumber('lib/data/bba-penerimaan.ts')).includes('golongan_saran: golonganDariKelompokKib(kat.kelompok_kib, (r.kategori_aset as string | null) ?? null, kelompok)'))
const bUbah = badan(dData, 'ubahKelompokKib')
ok('C2 ganti nama kelompok: susunan diperiksa di bawah kunci, lalu nama baru dijalarkan ke rekening, barang, rencana, dan surat penawaran di transaksi yang sama',
  urut(bUbah, 'const daftar = await daftarKelompokKib(tx, true);', 'const tolak = alasanTolakKelompok(daftar, { id: cur.id, nama, induk_id, ruas });', 'UPDATE bba_kelompok_kib SET nama',
    'UPDATE bba_kategori_aset SET kelompok_kib', 'UPDATE bba_barang SET kelompok_kib', 'UPDATE buku_besar_aset SET kelompok_kib = ${nama}, updated_at = updated_at', 'UPDATE bba_penawaran SET kelompok_kib')
  && badan(dData, 'deleteKelompokKib').includes('FROM bba_kelompok_kib WHERE induk_id = ${id}'))
const bImpor = badan(dMaster, 'imporMaster'), bKosong = badan(dMaster, 'kosongkanMasterDi')
ok('C3 impor Master: kunci Master → rencana dari isi sekarang → satu masalah = batal SEBELUM ada yang ditulis',
  urut(bImpor, "acquireBludLock(tx, 'bba_master', 'semua')", 'const r = rencanaImporMaster(ada, baris);', "if (r.masalah.length) throw new MasterDitolakError('BERKAS_BERMASALAH'", "bulkInsert('bba_kategori_aset'", "bulkInsert('bba_barang'"))
ok('C4 Kosongkan: Admin → kunci Master → bukti unduhan → barang dikunci lalu pemakainya dihitung → aturan tolak → lepas penawaran → hapus',
  badan(dMaster, 'kosongkanMaster').includes("if (!bolehBatalkanFinal(role)) throw new MasterDitolakError('KHUSUS_ADMIN'")
  && urut(bKosong, "acquireBludLock(tx, 'bba_master', 'semua')", 'nilaiBukti(bukti[0]?.value, await sidikMaster(tx))', 'await pakaiBarang(tx, true)', 'const tolak = alasanTolakKosongkan(ringkas, input);',
    'if (tolak) throw', 'UPDATE bba_penawaran_item SET barang_id = NULL WHERE barang_id IN (${bagian})', 'DELETE FROM bba_barang WHERE id IN (${bagian})', 'DELETE FROM bba_kategori_aset')
  && dMaster.includes("if (kunci) await q`SELECT id FROM bba_barang ORDER BY id FOR UPDATE`;"))
ok('C4b Unduh Master: bukti hanya dicatat bila isi Master tidak bergeser selagi berkasnya disusun',
  urut(badan(dMaster, 'bukuMaster'), 'const sidik = await sidikMaster()', 'writeBuffer()', 'if ((await sidikMaster()) === sidik) {', 'INSERT INTO app_config'))

const rK = tanpaKomentar(sumber('app/api/buku-besar-aset/master-data/kosongkan/route.ts')), rM = tanpaKomentar(sumber('app/api/buku-besar-aset/master-data/route.ts'))
ok('C5 route: Kosongkan = Admin + izin Ubah Master sebelum isian dibaca; Impor = izin Ubah Master; Unduh = izin Lihat Master',
  urut(rK, 'if (!bolehBatalkanFinal(g.session.role)) return', "tolakKecualiEdit(g.session, 'master')", 'KosongkanMasterSchema.safeParse(')
  && urut(rM.slice(rM.indexOf('export async function POST')), "tolakKecualiEdit(g.session, 'master')", 'req.formData()')
  && urut(rM.slice(rM.indexOf('export async function GET'), rM.indexOf('export async function POST')), "tolakKecualiLihat(g.session, 'master')", 'bukuMaster(g.session.userId)')
  && rK.includes("eventType: 'BBA_MASTER_KOSONGKAN'") && rM.includes("eventType: 'BBA_MASTER_IMPOR'"))
ok('C6 jenis audit baru terdaftar & digolongkan; migrasi sub kelompok masuk daftar migrasi wajib; route baru di uji pemindai izin',
  ['BBA_MASTER_IMPOR', 'BBA_MASTER_KOSONGKAN'].every(j => sumber('lib/security/auditlog.ts').includes(`| '${j}'`) && new RegExp(`${j}: P`).test(sumber('lib/security/retensi-audit.ts')) && new RegExp(`${j}: null`).test(sumber('lib/security/pantau-audit.ts')))
  && sumber('lib/admin/migrasi-wajib.ts').includes("{ berkas: 'migration-bba-sub-kelompok.sql', penanda: [{ tabel: 'bba_kelompok_kib', kolom: 'induk_id' }] }")
  && sumber('scripts/test-bba-peran.mts').includes("'master-data/kosongkan/route.ts': \"'master'\""))
const lBarang = tanpaKomentar(sumber('app/(dashboard)/buku-besar-aset/master/BarangPanel.tsx')), lBerkas = tanpaKomentar(sumber('app/(dashboard)/buku-besar-aset/master/MasterBerkas.tsx'))
ok('C7 tab Barang: satu isian rekening (bukan tiga isian kategori), daftarnya pohon, yang belum dipakai dilipat, rekening tetap bisa diambil dari Master Akun BLUD',
  !lBarang.includes('PilihKategori') && lBarang.includes('<PilihRekening ') && lBarang.includes('susunPohon(cocok.slice(0, MAKS_TAMPIL), kategori.induk, kategori.kelompok_kib)')
  && lBarang.includes('const lipat = !semua && kata.length === 0 && rows.length > LIPAT_MULAI && terpakai > 0;') && lBarang.includes('<CariRekeningBlud ')
  && lBarang.includes("JSON.stringify(asal) !== JSON.stringify(isi.kat)"))
ok('C8 tombol Kosongkan hanya untuk Admin yang boleh mengubah Master; tombolnya memakai aturan server yang sama + bukti unduhan',
  lBerkas.includes('{bolehUbah && admin && <PrimaButton variant="danger"') && lBerkas.includes('alasanTolakKosongkan(ringkas, { alasan, jumlah_diketik: jumlahDiketik })')
  && lBerkas.includes("!terunduh ? 'Unduh Master dulu' : tolak?.pesan")
  && tanpaKomentar(sumber('app/(dashboard)/buku-besar-aset/master/master-client.tsx')).includes('<MasterBerkas c={c} bolehUbah={bolehUbah} admin={bolehBatalkanFinal(role)}'))
const lPen = tanpaKomentar(sumber('app/(dashboard)/buku-besar-aset/penawaran/penawaran-client.tsx'))
ok('C9 form Penawaran: rekening surat yang masih kosong mengikuti barang pertama yang dipilih (isian tangan tidak ditimpa) dan keterangan rekening tampil per barang',
  lPen.includes('if (pil?.kategori_id) setK(x => (rekeningKosong(x.kat) ?') && lPen.includes('const ket = b ? keteranganBarang(kategori, b) : \'\';')
  && tanpaKomentar(sumber('app/(dashboard)/buku-besar-aset/_components/PilihKategori.tsx')).includes('labelKelompok(master.kelompok_kib, kib)'))

console.log('\nD. MySQL sungguhan (kotak pasir 2058)')
const TAHUN = 2058
let c: mysql.Connection | null = null
try {
  c = await mysql.createConnection({ allowPublicKeyRetrieval: true,
    host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE,
  })
} catch (e) { ok('D0 MySQL bisa dihubungi (jalankan dengan --env-file=.env.local)', false, String((e as { code?: string }).code ?? e)) }
if (c) {
  const k = c
  const bersih = async () => {
    await k.query("DELETE i FROM bba_penawaran_item i JOIN bba_penawaran p ON p.id = i.penawaran_id WHERE p.rekanan LIKE 'UJIM%'")
    await k.query("DELETE FROM bba_penawaran WHERE rekanan LIKE 'UJIM%'")
    await k.query('DELETE FROM buku_besar_aset WHERE tahun_anggaran = ?', [TAHUN])
    await k.query("DELETE FROM bba_barang WHERE nama LIKE 'UJIM%'")
    await k.query("DELETE FROM bba_kategori_aset WHERE nama LIKE 'UJIM%'")
    await k.query("DELETE FROM bba_kelompok_kib WHERE nama LIKE 'UJIM%' AND induk_id IS NOT NULL")
    await k.query("DELETE FROM bba_kelompok_kib WHERE nama LIKE 'UJIM%'")
  }
  await bersih()
  const D = await import('../lib/data/buku-besar-aset')
  const M = await import('../lib/data/bba-master')
  const DB = await import('../lib/data/db')
  const [usr] = await k.query('SELECT id FROM users ORDER BY id LIMIT 1') as [Array<{ id: number }>, unknown]
  const userId = Number(usr[0]?.id ?? 0)
  const satu = async <T,>(q: string, p: unknown[] = []) => ((await k.query(q, p)) as [T[], unknown])[0][0]
  const n = async (q: string, p: unknown[] = []) => Number((await satu<{ n: number }>(q, p))?.n ?? 0)
  const idKelompok = async (nama: string) => Number((await satu<{ id: number }>('SELECT id FROM bba_kelompok_kib WHERE nama = ?', [nama]))?.id)
  try {
    const pm = await idKelompok('PERALATAN DAN MESIN')
    const sub = await D.createKelompokKib({ nama: 'UJIM SUB', induk_id: pm, ruas: '2.44' })
    const kembarRuas = await coba(() => D.createKelompokKib({ nama: 'UJIM SUB DUA', induk_id: pm, ruas: '2.44' }))
    const subDariSub = await coba(() => D.createKelompokKib({ nama: 'UJIM CUCU', induk_id: sub.id, ruas: null }))
    ok('D1 sub kelompok dibuat di bawah golongan dengan ruasnya; ruas yang sudah dipakai dan sub-di-bawah-sub ditolak',
      sub.id > 0 && kembarRuas instanceof D.BbaKategoriKembarError && /Ruas 2\.44/.test(kembarRuas.message) && subDariSub instanceof D.BbaKategoriKembarError
      && await n("SELECT COUNT(*) AS n FROM bba_kelompok_kib WHERE nama LIKE 'UJIM%'") === 1, `${kembarRuas} | ${subDariSub}`)

    const jenis = await D.createJenisKategori({ kategori: 'Modal', jenis_kategori: 'UJIM Belanja Modal Alat Uji', kode_rekening: '5.2.02.44.01' })
    const gedung = await D.createJenisKategori({ kategori: 'Modal', jenis_kategori: 'UJIM Belanja Modal Gedung Rumah Sakit', kode_rekening: '5.2.03.01.77' })
    ok('D2 rekening baru tanpa kelompok: ditebak dari RUAS kode lewat aturan di Master (sub baru langsung berlaku; gedung "rumah sakit" tetap gedung)',
      jenis.kelompok_kib === 'UJIM SUB' && gedung.kelompok_kib === 'GEDUNG DAN BANGUNAN', `${jenis.kelompok_kib} | ${gedung.kelompok_kib}`)

    const barang = await D.createBarang({ nama: 'UJIM Alat Uji', satuan: 'unit', kategori_id: jenis.kategori_id, jenis_kategori_id: jenis.id }, userId)
    const rencana = await D.createAset({ tahun_anggaran: TAHUN, uraian: 'UJIM Alat uji 1 unit', sumber_anggaran: 'BLUD', vol: 1, harga: 1, barang_id: barang.id, kategori_id: jenis.kategori_id, jenis_kategori_id: jenis.id }, userId)
    const v0 = Number((await satu<{ version: number }>('SELECT version FROM buku_besar_aset WHERE id = ?', [rencana.id]))?.version)
    const ganti = await D.ubahKelompokKib({ id: sub.id, nama: 'UJIM SUB BARU' })
    const sesudah = await satu<{ kelompok_kib: string; version: number }>('SELECT kelompok_kib, version FROM buku_besar_aset WHERE id = ?', [rencana.id])
    ok('D3 ganti nama sub menjalar ke rekening, barang, dan rencana yang memakainya; angka kunci rencana tidak naik; ruas & induknya tetap',
      ganti?.menjalar === 3 && sesudah?.kelompok_kib === 'UJIM SUB BARU' && sesudah.version === v0
      && (await satu<{ k: string }>('SELECT kelompok_kib AS k FROM bba_kategori_aset WHERE id = ?', [jenis.id]))?.k === 'UJIM SUB BARU'
      && (await satu<{ k: string }>('SELECT kelompok_kib AS k FROM bba_barang WHERE id = ?', [barang.id]))?.k === 'UJIM SUB BARU'
      && (await satu<{ r: string; i: number }>('SELECT ruas AS r, induk_id AS i FROM bba_kelompok_kib WHERE id = ?', [sub.id]))?.r === '2.44', JSON.stringify({ ganti, sesudah }))

    const gol = await D.createKelompokKib({ nama: 'UJIM GOLONGAN LAIN' })
    await D.createKelompokKib({ nama: 'UJIM ANAK', induk_id: gol.id })
    const hapusInduk = await coba(() => D.deleteKelompokKib(gol.id))
    const jadiSub = await coba(() => D.ubahKelompokKib({ id: pm, nama: 'PERALATAN DAN MESIN', induk_id: gol.id }))
    ok('D4 kelompok yang masih punya sub tidak bisa dihapus; golongan KIB resmi tidak bisa dijadikan sub',
      hapusInduk instanceof D.BbaKategoriDipakaiError && /sub kelompok/.test(hapusInduk.message) && jadiSub instanceof D.BbaKategoriDipakaiError && /resmi/.test(jadiSub.message), `${hapusInduk} | ${jadiSub}`)

    const bm = (o: Partial<BarisMaster>): BarisMaster => ({ baris: 9, jenis_belanja: 'Modal', kode_rekening: '', nama_rekening: '', kelompok_kib: '', barang: '', satuan: '', ...o })
    const berkas = [
      bm({ kode_rekening: '5.2.02.44.02', nama_rekening: 'UJIM Belanja Modal Alat Uji Dua', barang: 'UJIM Barang Satu', satuan: 'unit' }),
      bm({ kode_rekening: '5.2.02.44.02', nama_rekening: 'UJIM Belanja Modal Alat Uji Dua', barang: 'UJIM Barang Dua' }),
      bm({ kode_rekening: '5.2.02.44.01', nama_rekening: 'UJIM Belanja Modal Alat Uji', barang: 'UJIM Barang Tiga' }),
      bm({ kode_rekening: '5.2.02.44.01', nama_rekening: 'UJIM Belanja Modal Alat Uji', barang: 'ujim alat uji' }),
    ]
    const pra = await M.pratinjauImporMaster(berkas)
    const h = await M.imporMaster(berkas, userId)
    const b1 = await satu<{ jenis_kategori: string; kode_rekening: string; kelompok_kib: string; kategori: string; satuan: string; jid: number }>(
      "SELECT jenis_kategori, kode_rekening, kelompok_kib, kategori, satuan, jenis_kategori_id AS jid FROM bba_barang WHERE nama = 'UJIM Barang Satu'")
    const b3 = await satu<{ jid: number }>("SELECT jenis_kategori_id AS jid FROM bba_barang WHERE nama = 'UJIM Barang Tiga'")
    ok('D5 impor Master: pratinjau = yang tersimpan; rekening baru dibuat sekali dan barangnya tertaut padanya (kelompok dari ruas); barang ke rekening yang sudah ada memakai id-nya; yang sudah ada dilewati',
      pra.rekening === 1 && pra.barang === 3 && pra.barangAda === 1 && pra.rekeningAda === 1 && h.rekening === 1 && h.barang === 3
      && b1?.kode_rekening === '5.2.02.44.02' && b1.kelompok_kib === 'UJIM SUB BARU' && b1.kategori === 'Modal' && b1.satuan === 'unit' && b1.jid > 0
      && Number(b3?.jid) === jenis.id && await n("SELECT COUNT(*) AS n FROM bba_kategori_aset WHERE nama LIKE 'UJIM%'") === 3, JSON.stringify({ pra, h, b1 }))
    const lagi = await M.imporMaster(berkas, userId)
    const salah = await coba(() => M.imporMaster([...berkas, bm({ jenis_belanja: 'UJIM Hibah', nama_rekening: 'UJIM X', barang: 'UJIM Barang Empat' })], userId))
    ok('D6 impor ulang tidak menggandakan apa pun; satu baris bermasalah = seluruhnya batal',
      lagi.rekening === 0 && lagi.barang === 0 && salah instanceof M.MasterDitolakError && salah.kode === 'BERKAS_BERMASALAH' && salah.masalah.length === 1
      && await n("SELECT COUNT(*) AS n FROM bba_barang WHERE nama LIKE 'UJIM%'") === 4, `${JSON.stringify(lagi)} | ${salah}`)

    // ─── Kosongkan: di transaksi yang dibatalkan ───
    const [sp] = await k.query("INSERT INTO bba_penawaran (rekanan, tgl_surat) VALUES ('UJIM Rekanan', '2026-01-05')") as [{ insertId: number }, unknown]
    const idBarang = async (nama: string) => Number((await satu<{ id: number }>('SELECT id FROM bba_barang WHERE nama = ?', [nama]))?.id)
    const lepas = await idBarang('UJIM Barang Dua')
    await k.query('INSERT INTO bba_penawaran_item (penawaran_id, nama_barang, barang_id) VALUES (?, ?, ?), (?, ?, ?)', [sp.insertId, 'Barang dua di surat', lepas, sp.insertId, 'Alat uji di surat', barang.id])
    const sebelum = { barang: await n('SELECT COUNT(*) AS n FROM bba_barang'), rekening: await n('SELECT COUNT(*) AS n FROM bba_kategori_aset'), item: await n('SELECT COUNT(*) AS n FROM bba_penawaran_item WHERE barang_id IS NOT NULL') }
    const pk = await M.pratinjauKosongkan({ barang: true, rekening: true })
    const tanpaBukti = await coba(() => M.kosongkanMaster({ barang: true, rekening: true, alasan: 'uji kosongkan master', jumlah_diketik: pk.jumlah }, userId, 'ADMIN'))
    const bukanAdmin = await coba(() => M.kosongkanMaster({ barang: true, rekening: true, alasan: 'uji kosongkan master', jumlah_diketik: pk.jumlah }, userId, 'PROGRAM'))
    ok('D7 Kosongkan: bukan Admin ditolak; Admin tanpa bukti unduhan Master ditolak; pratinjau menyebut barang uji yang ditahan (dipakai rencana)',
      bukanAdmin instanceof M.MasterDitolakError && bukanAdmin.kode === 'KHUSUS_ADMIN' && tanpaBukti instanceof M.MasterDitolakError && /^CADANGAN_/.test(tanpaBukti.kode)
      && await n('SELECT COUNT(*) AS n FROM bba_barang') === sebelum.barang && [...pk.barang.ditahan.map(b => b.nama)].includes('UJIM Alat Uji') === (pk.barang.ditahanLain === 0 || pk.barang.ditahan.some(b => b.nama === 'UJIM Alat Uji')),
      `${bukanAdmin} | ${tanpaBukti}`)

    const kunciBukti = `bba_master_bukti:${userId}`
    const buktiAsli = await satu<{ value: string | null }>('SELECT value FROM app_config WHERE `key` = ?', [kunciBukti])
    await M.bukuMaster(userId)
    ok('D8 Unduh Master mencatat bukti untuk orang itu', await M.buktiMasterBerlaku(userId))
    class Batal extends Error {}
    let dalam: Record<string, unknown> = {}
    const hasil = await coba(() => DB.withTransaction(async ({ tx }) => {
      const salahJumlah = await coba(() => M.kosongkanMasterDi(tx, { barang: true, rekening: true, alasan: 'uji kosongkan master', jumlah_diketik: pk.jumlah + 1 }, userId))
      const rr = await M.kosongkanMasterDi(tx, { barang: true, rekening: true, alasan: 'uji kosongkan master', jumlah_diketik: pk.jumlah }, userId)
      const q = async (s: string) => Number(((await tx([s] as unknown as TemplateStringsArray)) as Array<{ n: number }>)[0]?.n ?? 0)
      dalam = {
        salahJumlah: salahJumlah instanceof M.MasterDitolakError ? salahJumlah.kode : String(salahJumlah),
        dihapus: rr.barang.dihapus, rekeningTersisa: await q('SELECT COUNT(*) AS n FROM bba_kategori_aset'),
        barangTersisa: await q('SELECT COUNT(*) AS n FROM bba_barang'), ditahan: rr.barang.ditahan.length + rr.barang.ditahanLain,
        alatUji: await q(`SELECT COUNT(*) AS n FROM bba_barang WHERE id = ${barang.id}`), barangDua: await q(`SELECT COUNT(*) AS n FROM bba_barang WHERE id = ${lepas}`),
        itemLepas: await q(`SELECT COUNT(*) AS n FROM bba_penawaran_item WHERE penawaran_id = ${sp.insertId} AND barang_id IS NULL`),
        itemTetap: await q(`SELECT COUNT(*) AS n FROM bba_penawaran_item WHERE penawaran_id = ${sp.insertId} AND barang_id = ${barang.id}`),
        rencanaJenis: await q(`SELECT COUNT(*) AS n FROM buku_besar_aset WHERE id = ${rencana.id} AND jenis_kategori_id IS NULL AND jenis_kategori = 'UJIM Belanja Modal Alat Uji' AND barang_id = ${barang.id}`),
      }
      throw new Batal()
    }))
    ok('D9 Kosongkan (dijalankan lalu dibatalkan): jumlah yang diketik salah ditolak; barang yang dipakai rencana ditahan, yang hanya dipakai penawaran dilepas dari suratnya lalu dihapus; rekening habis, rencana tetap memegang nama rekeningnya',
      hasil instanceof Batal && dalam.salahJumlah === 'JUMLAH_BEDA' && dalam.rekeningTersisa === 0 && dalam.barangTersisa === dalam.ditahan && dalam.alatUji === 1 && dalam.barangDua === 0
      && dalam.itemLepas === 1 && dalam.itemTetap === 1 && dalam.rencanaJenis === 1, JSON.stringify(dalam))
    ok('D10 sesudah dibatalkan, Master utuh seperti semula',
      await n('SELECT COUNT(*) AS n FROM bba_barang') === sebelum.barang && await n('SELECT COUNT(*) AS n FROM bba_kategori_aset') === sebelum.rekening
      && await n('SELECT COUNT(*) AS n FROM bba_penawaran_item WHERE barang_id IS NOT NULL') === sebelum.item)
    await M.imporMaster([bm({ kode_rekening: '5.2.02.44.03', nama_rekening: 'UJIM Belanja Modal Alat Uji Tiga' })], userId)
    ok('D11 bukti unduhan gugur begitu isi Master berubah', !(await M.buktiMasterBerlaku(userId)))
    if (buktiAsli?.value != null) await k.query('INSERT INTO app_config (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)', [kunciBukti, buktiAsli.value])
    else await k.query('DELETE FROM app_config WHERE `key` = ?', [kunciBukti])
  } finally {
    await bersih()
    await k.end()
  }
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`)
if (gagal.length) { console.log(gagal.map(g => ' - ' + g).join('\n')); process.exit(1) }
process.exit(0)
