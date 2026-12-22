#!/usr/bin/env npx tsx
// scripts/test-bba-sub-aset.mts — sub kelompok KIB sampai Buku Aset (konsep nomor 3, CONCEPT-bba-master-pohon.md §9).
// A aturan murni `subAset`/`kelompokkan` · B lembar format kerja · C bentuk kode data layer · D MySQL kotak pasir.
// Jalankan: npx tsx --env-file=.env.local scripts/test-bba-sub-aset.mts
// Data uji berkode "UJIS." / "UJIS ", dibersihkan di awal dan di akhir; data asli tidak disentuh.
import { readFileSync } from 'node:fs'
import ExcelJS from 'exceljs'
import mysql from 'mysql2/promise'
import type { Golongan } from '../lib/bba/kib'
import { KELOMPOK_KIB_SUSUNAN_BAWAAN, type KelompokKibItem } from '../lib/bba/kategori'
import { subAset, subMilik } from '../lib/bba/kelompok'
import { kelompokkan, type AsetRingan } from '../lib/bba/aset'
import { tulisLembarKerja, type AsetKerja } from '../lib/bba/lembar-excel'
import { hurufKolom, FMT_UANG } from '../lib/bba/kib-excel'
import { AsetDaftarSchema } from '../lib/data/bba-aset-schemas'

let lulus = 0
const gagal: string[] = []
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`) }
  else { gagal.push(nama); console.log(`FAIL  ${nama}${ket ? ' — ' + ket : ''}`) }
}
const sumber = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const coba = async <T,>(f: () => Promise<T>): Promise<T | Error> => { try { return await f() } catch (e) { return e as Error } }

const daftar = KELOMPOK_KIB_SUSUNAN_BAWAAN
const indukB = daftar.find(k => !k.induk_id && k.golongan === 'B')!
const alkes = daftar.find(k => k.nama === 'ALKES & ALDOK')!
const dgnLab: readonly KelompokKibItem[] = [...daftar, { id: 99, nama: 'ALAT LABORATORIUM', bawaan: false, urutan: 99, golongan: null, ruas: null, induk_id: indukB.id }]
const reg = (o: Partial<{ golongan: Golongan; kode_objek: string | null; barang_kelompok: string | null }> = {}) =>
  ({ golongan: 'B' as Golongan, kode_objek: '1.3.2.07.01.01.001', barang_kelompok: null, ...o })

console.log('A. Aturan murni (lib/bba/kelompok.ts `subAset`, lib/bba/aset.ts `kelompokkan`)')
ok('A1 kode barang 1.3.2.07 dibaca sebagai ALKES & ALDOK, sumber KODE', (() => {
  const s = subAset(daftar, reg()); return s.sub?.nama === 'ALKES & ALDOK' && s.sumber === 'KODE'
})())
ok('A2 rincian kode tanpa sub masuk "Lainnya" — kode yang memutuskan, barang Master tidak menimpanya', (() => {
  const s = subAset(daftar, reg({ kode_objek: '1.3.2.08.01.01.001', barang_kelompok: 'ALKES & ALDOK' }))
  return s.sub === null && s.sumber === 'KODE'
})())
ok('A3 kode yang tidak sampai rincian memakai kelompok barang Master (BARANG)', (() => {
  const s = subAset(daftar, reg({ kode_objek: '1.3.2', barang_kelompok: 'ALKES & ALDOK' }))
  return s.sub?.nama === 'ALKES & ALDOK' && s.sumber === 'BARANG'
})())
ok('A4 nama barang diabaikan bila kode bertingkat: 1.3.2.10 (Komputer) bukan Alkes walau barangnya Alkes', (() => {
  const s = subAset(daftar, reg({ kode_objek: '1.3.2.10.01.01.001', barang_kelompok: 'ALKES & ALDOK' }))
  return s.sub?.nama === 'KOMPUTER' && s.sumber === 'KODE'
})())
ok('A5 sub dicari HANYA di golongan register: golongan C tidak punya sub walau barangnya Alkes', (() => {
  const s = subAset(daftar, reg({ golongan: 'C', kode_objek: '1.3.3.01.01.01.001', barang_kelompok: 'ALKES & ALDOK' }))
  return s.sub === null && s.sumber === null
})())
ok('A6 register F berkode 1.3.6.01 tidak pernah terbaca Aset Tak Berwujud (angka 6 beda arti)', (() => {
  const s = subAset(daftar, reg({ golongan: 'F', kode_objek: '1.3.6.01.01.01.001' }))
  return s.sub === null && s.sumber === null
})())
ok('A6b golongan kode tidak sama dengan golongan register: 1.3.3 di register B tidak dibaca KODE', (() => {
  const s = subAset(daftar, reg({ kode_objek: '1.3.3.02.01.01.001', barang_kelompok: 'KENDARAAN' }))
  return s.sumber === 'BARANG' && s.sub?.nama === 'KENDARAAN'
})())
ok('A7 sub buatan sendiri tanpa ruas hanya terbaca lewat barang; kodenya tetap menang', (() => {
  const lewatKode = subAset(dgnLab, reg({ kode_objek: '1.3.2.08.01.01.001', barang_kelompok: 'ALAT LABORATORIUM' }))
  const lewatBarang = subAset(dgnLab, reg({ kode_objek: null, barang_kelompok: 'alat laboratorium ' }))
  return lewatKode.sub === null && lewatKode.sumber === 'KODE'
    && lewatBarang.sub?.nama === 'ALAT LABORATORIUM' && lewatBarang.sumber === 'BARANG'
})())
ok('A8 sub berganti nama di Master langsung berlaku', (() => {
  const ubah = daftar.map(k => (k.id === alkes.id ? { ...k, nama: 'ALKES BARU' } : k))
  const s = subAset(ubah, reg())
  return s.sub?.nama === 'ALKES BARU' && s.sumber === 'KODE'
})())
const ringan = (o: Partial<AsetRingan> & { id: number }): AsetRingan => ({
  golongan: 'B', kode_barang: `UJIS-${o.id}`, register: '000001', kunci_impor: null, kode_objek: '1.3.2.05.01.01.001',
  tahun_perolehan: 2020, nama_resmi: 'MEJA', nama: null, lokasi_id: null, harga: 1_000_000, asal_usul: null,
  keterangan: null, kondisi: null, kondisi_sumber: null, kib: {}, status: 'AKTIF', ...o,
})
const lama = kelompokkan([ringan({ id: 1 }), ringan({ id: 2 })], '')
const subDari = (a: AsetRingan) => (a.id === 1 ? 'ALKES & ALDOK' : 'KOMPUTER')
ok('A9 `kelompokkan` tanpa subDari = perilaku lama persis (kunci & isi sama, satu kelompok)', (() => {
  const kunciLama = ['B', 'meja', '1.3.2.05.01.01.001', '2020', ''].join('|')
  const harap = { kunci: kunciLama, golongan: 'B', sub_nama: null, nama: 'MEJA', nama_resmi: 'MEJA', tahun: 2020, lokasi_id: null,
    ids: [1, 2], register: ['000001', '000001'], harga: 2_000_000, kondisi: { B: 0, RR: 0, RB: 0, kosong: 2 }, belumDicek: 2, lewat: 0, belumTeregister: 0 }
  return JSON.stringify(lama) === JSON.stringify([harap])
})())
ok('A10 `kelompokkan` dengan subDari: sub ikut kunci kelompok & tersimpan di sub_nama', (() => {
  const k = kelompokkan([ringan({ id: 1 }), ringan({ id: 2 })], '', subDari)
  return k.length === 2 && k.map(x => x.sub_nama).join() === 'ALKES & ALDOK,KOMPUTER'
    && k[0].kunci === `${lama[0].kunci}|ALKES & ALDOK` && k.every(x => x.ids.length === 1)
})())

console.log('\nB. Lembar format kerja (lib/bba/lembar-excel.ts)')
const batas = '2025-10-27'
const wb = new ExcelJS.Workbook()
const barisUji: AsetKerja[] = [
  { ...ringan({ id: 1, kode_objek: '1.3.2.07.01.01.001' }), barang_nama: 'Meja', barang_kelompok: null },
  { ...ringan({ id: 2, golongan: 'A', kode_objek: '1.3.1.01.01.01.001', kode_barang: 'UJIS-2', nama_resmi: 'TANAH' }) },
]
const kj = tulisLembarKerja(wb, barisUji, batas, daftar)
const kepala = ((kj.getRow(7).values as unknown[]) ?? []).slice(1).map(String)
const kol = (judul: string) => kepala.indexOf(judul) + 1
const nilai = (r: number, judul: string) => String(kj.getCell(r, kol(judul)).text ?? '')
ok('B1 kepala memuat "Sub Kelompok" tepat sesudah "Golongan"', kol('Sub Kelompok') > 0 && kol('Sub Kelompok') === kol('Golongan') + 1, kepala.join(' | '))
// Baris di lembar diurutkan `urutCetak` (golongan dulu), bukan urut masukan.
const barisMeja = [8, 9].find(r => nilai(r, 'Nama Resmi') === 'MEJA')!
const barisTanah = [8, 9].find(r => nilai(r, 'Nama Resmi') === 'TANAH')!
ok('B2 sub terisi dari kode barang; tanah tanpa sub', nilai(barisMeja, 'Sub Kelompok') === 'ALKES & ALDOK' && nilai(barisTanah, 'Sub Kelompok') === '')
ok('B3 Harga tetap rupiah & Register tetap teks sesudah penyisipan kolom', kj.getCell(barisMeja, kol('Harga')).numFmt === FMT_UANG && kj.getCell(barisMeja, kol('Register')).numFmt === '@')
ok('B4 jenis kolom pindah ke tupel: Kode Barang tetap "kode", tanpa JENIS_KERJA berindeks',
  /'Kode Barang', 30, [^\n]+, 'kode'/.test(sumber('lib/bba/lembar-excel.ts')) && !sumber('lib/bba/lembar-excel.ts').includes('JENIS_KERJA'))
ok('B5 saringan otomatis tetap selebar kolom & di baris kepala', (() => {
  const f = kj.autoFilter as unknown as { from: { row: number; column: number }; to: { column: number } }
  return f.from.row === 7 && f.from.column === 1 && f.to.column === kepala.length
})() && hurufKolom(kol('Sub Kelompok')) === 'B')

console.log('\nC. Bentuk kode data layer (statis)')
const data = sumber('lib/data/bba-aset.ts')
const badan = data.slice(data.indexOf('export async function daftarAset'), data.indexOf('export async function asetMenurutId'))
const kolomRingan = data.slice(data.indexOf('const KOLOM_RINGAN'), data.indexOf('function bacaKib'))
const hPerSub = badan.indexOf('perSub = [...anak'), hSaring = badan.indexOf('aset = semua.filter'), hKelompok = badan.indexOf('kelompokkan(aset, batas')
ok('C1 perSub dihitung dari SEMUA baris sebelum saringan sub, kelompokkan sesudahnya', hPerSub > 0 && hPerSub < hSaring && hSaring < hKelompok)
ok('C2 KOLOM_RINGAN tidak memuat bg. (kueri lain memakainya tanpa join)', !kolomRingan.includes('bg.'))
ok('C3 subAset dipakai sekali per register, bukan per baris kelompok', badan.includes('peta.set(a.id, subAset(') && badan.includes('peta.get(a.id)?.sub?.nama'))
ok('C4 lib/bba/kelompok.ts murni — tanpa impor lib/data & tanpa saringan LIKE pada kode', !sumber('lib/bba/kelompok.ts').includes('lib/data')
  && !/kode_objek LIKE/.test(badan))
ok('C5 detailAset & asetAktifLengkap membawa barang_kelompok', data.includes('g.kelompok_kib AS barang_kelompok') && data.includes('sub_sumber: sub.sumber'))

console.log('\nD. MySQL kotak pasir — hitungan per sub & saringan sub')
let c: mysql.Connection | null = null
try {
  c = await mysql.createConnection({ allowPublicKeyRetrieval: true, host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT || 3306), user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE })
} catch (e) { console.log(`DILEWATI bagian DB: MySQL tidak bisa dihubungi (${(e as { code?: string }).code ?? e})`) }
if (c) {
  const k = c
  const bersih = async () => {
    await k.query("DELETE FROM bba_aset WHERE kode_barang LIKE 'UJIS.%'")
    await k.query("DELETE FROM bba_barang WHERE nama LIKE 'UJIS %'")
  }
  await bersih()
  const D = await import('../lib/data/bba-aset')
  const BK = await import('../lib/data/buku-besar-aset')
  try {
    const master = await BK.daftarKelompokKib()
    const subUntuk = (golongan: Golongan, kode: string | null, kelompokBarang: string | null = null) =>
      subAset(master, { golongan, kode_objek: kode, barang_kelompok: kelompokBarang })
    const tambah = async (g: Golongan, n: number, objek: string, kelompokBarang: string | null = null) => {
      const kode = `UJIS.01.2020-${objek}.01.01.00${n}`
      const [barang] = kelompokBarang
        ? await k.query('INSERT INTO bba_barang (nama, kelompok_kib) VALUES (?, ?)', [`UJIS Barang ${n}`, kelompokBarang]) as [{ insertId: number }, unknown]
        : [{ insertId: null }]
      const [r] = await k.query(`INSERT INTO bba_aset (golongan, kode_barang, register, kunci_impor, kode_objek, tahun_perolehan, nama_resmi, kib, harga, barang_id)
        VALUES (?, ?, '000001', ?, ?, 2020, ?, '{}', 1000000, ?)`, [g, kode, `${kode}|000001`, objek, `UJIS BARANG ${n}`, barang.insertId]) as [{ insertId: number }, unknown]
      return r.insertId
    }
    const alkesNama = master.find(x => /ALKES/i.test(x.nama))?.nama ?? 'ALKES & ALDOK'
    const idAlkes = master.find(x => x.nama === alkesNama)?.id ?? 0
    const labB = await tambah('B', 1, '1.3.2.08.01.01.001')
    await tambah('B', 2, '1.3.2.07.01.01.001')
    await tambah('B', 3, '1.3.2.10.01.01.001')
    // Kode tidak sampai rincian: sub dibaca dari barang Master (BARANG), lewat LEFT JOIN daftarAset.
    await tambah('B', 4, '1.3.2', alkesNama)
    await tambah('F', 5, '1.3.6.01.01.01.001')

    const semua = await D.daftarAset({ q: 'UJIS.', golongan: 'B' })
    const harap = new Map<number, number>()
    for (const kode of ['1.3.2.08.01.01.001', '1.3.2.07.01.01.001', '1.3.2.10.01.01.001', '1.3.2']) {
      const s = subUntuk('B', kode, kode === '1.3.2' ? alkesNama : null)
      harap.set(s.sub?.id ?? 0, (harap.get(s.sub?.id ?? 0) ?? 0) + 1)
    }
    const perSub = semua.perSub ?? []
    // Chip sub ditampilkan urut Master termasuk yang kosong; yang diuji: angkanya benar dan "Lainnya" (0) paling akhir.
    ok('D1 perSub: nama & jumlah per sub urut Master, "Lainnya" (0) di paling akhir', perSub.length > 0
      && perSub.slice(0, -1).every(x => x.id !== 0) && perSub[perSub.length - 1].id === 0
      && perSub.every(x => x.jumlah === (harap.get(x.id) ?? 0)), JSON.stringify({ perSub, harap: [...harap] }))
    ok('D2 jumlah perSub = ringkas.jumlah tanpa saringan sub', perSub.reduce((s, x) => s + x.jumlah, 0) === semua.ringkas.jumlah)
    const kAlkes = subUntuk('B', '1.3.2.07.01.01.001').sub
    const sAlkes = kAlkes ? await D.daftarAset({ q: 'UJIS.', golongan: 'B', sub: kAlkes.id }) : semua
    ok('D3 saringan sub Alkes: register berkode 07 + register tanpa rincian yang barangnya Alkes', kAlkes
      ? sAlkes.ringkas.jumlah === (harap.get(kAlkes.id) ?? 0) && sAlkes.kelompok.every(x => x.sub_nama === kAlkes.nama)
      : false, JSON.stringify({ jumlah: sAlkes.ringkas.jumlah, perSub }))
    const sLain = await D.daftarAset({ q: 'UJIS.', golongan: 'B', sub: 0 })
    ok('D4 saringan "Lainnya" (0) = register tanpa sub, angkanya sama dengan chip Lainnya', sLain.ringkas.jumlah === (harap.get(0) ?? 0)
      && sLain.kelompok.every(x => x.sub_nama === null) && perSub[perSub.length - 1].jumlah === sLain.ringkas.jumlah)
    ok('D5 sub tanpa golongan ditolak skema ("Pilih golongan dulu")', !AsetDaftarSchema.safeParse({ sub: idAlkes }).success
      && AsetDaftarSchema.safeParse({ golongan: 'B', sub: 0 }).success && AsetDaftarSchema.safeParse({ golongan: 'B' }).success)
    const asing = await coba(() => D.daftarAset({ q: 'UJIS.', golongan: 'B', sub: 999_999_999 }))
    const lainGol = master.find(x => x.induk_id && x.induk_id !== indukB.id && subMilik(master, indukB.id).every(y => y.id !== x.id))
    const lainHasil = lainGol ? await coba(() => D.daftarAset({ q: 'UJIS.', golongan: 'B', sub: lainGol.id })) : null
    ok('D6 sub di luar golongan terpilih → galat 400, bukan daftar utuh', asing instanceof D.AsetSubTidakDikenalError
      && (!lainGol || lainHasil instanceof D.AsetSubTidakDikenalError))
    const f = await D.daftarAset({ q: 'UJIS.', golongan: 'F' })
    ok('D7 golongan tanpa sub: perSub null, dan register F berkode 1.3.6 tidak ber-sub', f.perSub === null && f.ringkas.jumlah === 1
      && f.kelompok.every(x => x.sub_nama === null) && subUntuk('F', '1.3.6.01.01.01.001').sub === null)
    ok('D8 kartu aset memuat sub + sumbernya', (await D.detailAset(labB))?.aset.sub_sumber === 'KODE')
  } finally {
    await bersih()
    const [sisa] = await k.query("SELECT (SELECT COUNT(*) FROM bba_aset WHERE kode_barang LIKE 'UJIS.%') AS a, (SELECT COUNT(*) FROM bba_barang WHERE nama LIKE 'UJIS %') AS b") as [Array<{ a: number; b: number }>, unknown]
    ok('D9 kotak pasir bersih', Number(sisa[0].a) + Number(sisa[0].b) === 0, JSON.stringify(sisa[0]))
    await k.end()
  }
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`)
if (gagal.length) { console.log(gagal.map(g => `  - ${g}`).join('\n')); process.exit(1) }
process.exit(0)
