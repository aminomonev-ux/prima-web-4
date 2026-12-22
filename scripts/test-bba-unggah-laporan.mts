#!/usr/bin/env npx tsx
// scripts/test-bba-unggah-laporan.mts — laporan BBA yang diunduh, disunting di luar Drive, lalu diunggah balik (U5).
// Konsep: docs/konsep/bba/CONCEPT-bba-penawaran-master.md §4 #5.
// Jalankan: npx tsx --env-file=.env.local scripts/test-bba-unggah-laporan.mts
// Bagian B memakai MySQL sungguhan (kotak pasir 2061, data "UJIF5"); potret unduhan yang dibuat dibuang lagi. Tanpa MySQL = GAGAL.
import { readFileSync } from 'node:fs'
import ExcelJS from 'exceljs'
import mysql from 'mysql2/promise'
import { sidikPotret, teksPenanda, bacaTeksPenanda, pasangPenanda, bacaPenanda, pilihAsalUnggahan, kunciPotretUnduh } from '../lib/bba/unggah-laporan'
import { KOLOM_LAPORAN, NAMA_LEMBAR } from '../lib/bba/laporan-excel'
import type { BacaanBerkas, Potret, NilaiBaku } from '../lib/bba/drive-balik'

let lulus = 0
const gagal: string[] = []
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`) }
  else { gagal.push(nama); console.log(`FAIL  ${nama}${ket ? ' — ' + ket : ''}`) }
}
const coba = async <T,>(f: () => Promise<T>): Promise<T | Error> => { try { return await f() } catch (e) { return e as Error } }
const sumber = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

// ─── A. Aturan murni ─────────────────────────────────────────────────────────
console.log('\nA. Aturan murni')
type Baris = Record<string, NilaiBaku>
const potret = (rencana: Record<string, Baris>): Potret => ({ rencana, pengadaan: {}, penerimaan: {}, penawaran: {} });
{
  const p1 = potret({ 1: { uraian: 'Laptop', harga: 1000 }, 2: { harga: 5, uraian: 'Kursi' } })
  const p2 = { penawaran: {}, penerimaan: {}, pengadaan: {}, rencana: { 2: { uraian: 'Kursi', harga: 5 }, 1: { harga: 1000, uraian: 'Laptop' } } } as Potret
  ok('A1 sidik potret tidak bergantung urutan kunci (JSON MySQL), 32 hex, berubah bila satu nilai berubah',
    sidikPotret(p1) === sidikPotret(p2) && /^[0-9a-f]{32}$/.test(sidikPotret(p1)) && sidikPotret(p1) !== sidikPotret(potret({ 1: { uraian: 'Laptop', harga: 1001 }, 2: { harga: 5, uraian: 'Kursi' } })))
  const t = teksPenanda('rencana:2027', sidikPotret(p1))
  ok('A2 penanda bolak-balik; teks lain / kunci asing / sidik pendek ditolak',
    bacaTeksPenanda(t)?.kunci === 'rencana:2027' && bacaTeksPenanda(` ${t} `)?.sidik === sidikPotret(p1) && bacaTeksPenanda('PRIMA-BBA kib 0123') === null
    && bacaTeksPenanda('PRIMA-BBA rencana:27 ' + 'a'.repeat(32)) === null && bacaTeksPenanda('PRIMA-BBA penawaran abc') === null && bacaTeksPenanda('Jangkar') === null)

  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet(NAMA_LEMBAR.rencana)
  wb.addWorksheet('Ringkasan')
  ok('A3 penanda di lembar utama, baris 1 kolom Jangkar (sesudah kolom laporan); lembar utama tak ada = tidak dipasang',
    pasangPenanda(wb, 'rencana:2027', 'a'.repeat(32)) && ws.getCell(1, KOLOM_LAPORAN.rencana.length + 1).value === `PRIMA-BBA rencana:2027 ${'a'.repeat(32)}`
    && !pasangPenanda(new ExcelJS.Workbook(), 'penawaran', 'a'.repeat(32)))
  ws.spliceColumns(1, 0, ['sisip'])
  ok('A4 penanda tetap terbaca walau kolom disisipkan di depan', bacaPenanda(wb)?.kunci === 'rencana:2027')
  const wbM = new ExcelJS.Workbook(); wbM.addWorksheet(NAMA_LEMBAR.penawaran)
  pasangPenanda(wbM, 'penawaran', 'b'.repeat(32))
  ok('A5 berkas Penawaran: penanda di lembar Matriks Inventarisasi', bacaPenanda(wbM)?.kunci === 'penawaran' && bacaPenanda(new ExcelJS.Workbook()) === null)

  const berkas: BacaanBerkas = { rencana: { ada: true, peta: null, baris: [{ baris: 9, id: 1, jangkarAsing: null, nilai: { uraian: 'Laptop', harga: 1000 }, galat: {} }] },
    pengadaan: { ada: false, peta: null, baris: [] }, penerimaan: { ada: false, peta: null, baris: [] }, penawaran: { ada: false, peta: null, baris: [] } }
  const lama = potret({ 1: { uraian: 'Laptop', harga: 900 } }), mirip = potret({ 1: { uraian: 'Laptop', harga: 1000 } })
  ok('A6 asal: sidik penanda MENANG atas "paling mirip"; tanpa penanda / sidik tak ada = paling mirip, tidak tepat',
    pilihAsalUnggahan(berkas, [lama, mirip], sidikPotret(lama)).i === 0 && pilihAsalUnggahan(berkas, [lama, mirip], sidikPotret(lama)).tepat
    && pilihAsalUnggahan(berkas, [lama, mirip], null).i === 1 && !pilihAsalUnggahan(berkas, [lama, mirip], null).tepat
    && !pilihAsalUnggahan(berkas, [lama, mirip], 'c'.repeat(32)).tepat && kunciPotretUnduh('penawaran') === 'unduh:penawaran')
}

// ─── C. Statis ───────────────────────────────────────────────────────────────
console.log('\nC. Statis')
{
  const lap = sumber('lib/data/bba-laporan.ts')
  ok('C1 Unduh Rencana & Penawaran menyimpan potret unduhan lalu menulis penandanya', /const penanda = await simpanPotretUnduh\(kunci, potretDariBahan\(b, LEMBAR_BERKAS\.rencana\.tulis\)\);/.test(lap)
    && /buffer: await tulisBuku\(b, aktif, \{ penanda \}\)/.test(lap) && /const penanda = await simpanPotretUnduh\('penawaran', potretPenawaran\(b\.penawaran, b\.hariIni\)\);/.test(lap))
  ok('C2 kiriman Drive: penanda = sidik potret YANG DISIMPAN (gabungan pun)', /const penanda = pot \? \{ kunci: w\.kunci, sidik: sidikPotret\(pot\) \} : undefined;/.test(lap)
    && /if \(pot && h\.md5\) await simpanPotret\(tx, w\.kunci, h\.md5, h\.revisi, pot\);/.test(lap))
  const db = sumber('lib/data/bba-drive-balik.ts')
  ok('C3 Drive & unggahan memakai SATU badan terapkan (terapkanPilihan)', (db.match(/await terapkanPilihan\(p, bahan, userId, izin\)/g) ?? []).length === 2)
  const route = sumber('app/api/buku-besar-aset/unggah-laporan/route.ts')
  const { PetaKoreksiSchema } = await import('../lib/bba/drive-balik')
  ok('C5 skema peta koreksi menerima {} dan peta SEBAGIAN (Zod 4: z.record berkunci enum menuntut semua kunci — modal tinjauan Drive gagal dibuka)',
    PetaKoreksiSchema.safeParse({}).success && PetaKoreksiSchema.safeParse({ rencana: { harga: 9 } }).success && PetaKoreksiSchema.safeParse(null).success
    && !PetaKoreksiSchema.safeParse({ kib: {} }).success && !PetaKoreksiSchema.safeParse({ rencana: { harga: 99 } }).success
    && ['app/api/buku-besar-aset/drive-balik/route.ts', 'app/api/buku-besar-aset/unggah-laporan/route.ts'].every(f => /const Peta = PetaKoreksiSchema;/.test(sumber(f))))
  ok('C4 route: guard → izin EDIT Rencana/Pengadaan/Penawaran → magic-number xlsx → batas 9,5 MB', route.indexOf('await guard()') < route.indexOf("tolakKecualiEdit(g.session, 'rencana', 'pengadaan', 'penawaran')")
    && /endusMime\(buf\)/.test(route) && /9\.5 \* 1024 \* 1024/.test(route))
}

// ─── B. MySQL ────────────────────────────────────────────────────────────────
console.log('\nB. MySQL sungguhan (kotak pasir 2061)')
let c: mysql.Connection | null = null
try {
  c = await mysql.createConnection({ allowPublicKeyRetrieval: true, host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT || 3306), user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE })
} catch (e) { ok(`B0 MySQL bisa dihubungi (${(e as { code?: string }).code ?? e})`, false) }
if (c) {
  const k = c
  const T = 2061, KUNCI = `rencana:${T}`
  const [[potretAwal]] = await k.query('SELECT COALESCE(MAX(id), 0) AS m FROM bba_drive_potret') as [Array<{ m: number }>, unknown]
  const bersih = async () => {
    await k.query("DELETE FROM buku_besar_aset WHERE tahun_anggaran = ? AND uraian LIKE 'UJIF5%'", [T])
    await k.query("DELETE FROM bba_penawaran WHERE rekanan LIKE 'UJIF5%'")
    await k.query('DELETE FROM bba_drive_potret WHERE id > ?', [Number(potretAwal.m)])
  }
  await bersih()
  const B = await import('../lib/data/buku-besar-aset')
  const L = await import('../lib/data/bba-laporan')
  const D = await import('../lib/data/bba-drive-balik')
  const W = await import('../lib/data/bba-penawaran')
  const [u] = await k.query('SELECT id FROM users ORDER BY id LIMIT 1') as [Array<{ id: number }>, unknown]
  const uid = Number(u[0].id)
  const IZIN = { aset: 'EDIT', rencana: 'EDIT', pengadaan: 'EDIT', penawaran: 'EDIT', master: 'EDIT', cetak: 'LIHAT' } as Parameters<typeof D.terapkanUnggahan>[4]
  const versi = async (id: number) => (await B.getAsetById(id))!.version
  const kolom = (ws: ExcelJS.Worksheet, judul: string) => { for (let cc = 1; cc <= 40; cc++) if (String(ws.getCell(7, cc).value ?? '') === judul) return cc; return -1 }
  const sunting = async (buf: Buffer, lembar: string, f: (ws: ExcelJS.Worksheet) => void) => {
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf as unknown as ArrayBuffer); f(wb.getWorksheet(lembar)!)
    return Buffer.from(await wb.xlsx.writeBuffer())
  }
  const barisKode = (ws: ExcelJS.Worksheet, kode: string) => { for (let r = 8; r <= ws.rowCount; r++) if (String(ws.getCell(r, 2).value ?? '') === kode) return r; return -1 }
  const jumlahPotret = async (kunci: string) => Number(((await k.query('SELECT COUNT(*) AS n FROM bba_drive_potret WHERE kunci = ? AND id > ?', [kunci, Number(potretAwal.m)])) as [Array<{ n: number }>, unknown])[0][0].n)
  try {
    const r1 = await B.createAset({ tahun_anggaran: T, uraian: 'UJIF5 laptop', sumber_anggaran: 'BLUD', vol: 2, harga: 1000 }, uid)
    const r2 = await B.createAset({ tahun_anggaran: T, uraian: 'UJIF5 kursi', sumber_anggaran: 'BLUD', vol: 1, harga: 500 }, uid)
    const u1 = await L.bukuRencanaBuffer(T)
    const u1b = await L.bukuRencanaBuffer(T)
    const wb1 = new ExcelJS.Workbook(); await wb1.xlsx.load(u1.buffer as unknown as ArrayBuffer)
    const pen = bacaPenanda(wb1)
    ok('B1 unduhan berpenanda rencana:2061; potret unduhan tersimpan sekali (unduhan berisi sama tidak menambah)', pen?.kunci === KUNCI && (await jumlahPotret(kunciPotretUnduh(KUNCI))) === 1, JSON.stringify(pen))
    void u1b

    // Disunting offline: harga laptop 1.200. Sementara itu di PRIMA harga kursi diubah jadi 800.
    const berkas = await sunting(u1.buffer, 'Rencana', ws => { ws.getCell(barisKode(ws, r1.canonical_id), kolom(ws, 'Harga Satuan')).value = 1200 })
    await B.updateAset({ id: r2.id, expected_version: await versi(r2.id), harga: 800 }, uid)
    // Unduhan lain sesudahnya (isi beda) — supaya "paling mirip" punya calon kedua.
    await L.bukuRencanaBuffer(T)
    const p = await D.pratinjauUnggahan(berkas, null)
    const ubah = (id: number) => p.tinjauan.ubah.find(x => x.lembar === 'rencana' && x.id === id)
    ok('B2 asal TEPAT lewat penanda: laptop 1.000 → 1.200 diusulkan; kursi (diubah di PRIMA sesudah unduh) dipertahankan, tidak ditanyakan',
      p.sumber === 'unggah' && p.asalTepat === true && p.penanda && ubah(r1.id)?.sel.find(s => s.kunci === 'harga')?.jenis === 'usul' && !ubah(r2.id) && p.tinjauan.dipertahankan >= 1,
      JSON.stringify([p.asalTepat, p.tinjauan.ubah.map(x => [x.id, x.sel.map(s => [s.kunci, s.jenis])])]))

    const tanpa = await sunting(berkas, 'Rencana', ws => { for (let cc = 1; cc <= 40; cc++) if (String(ws.getCell(1, cc).value ?? '').startsWith('PRIMA-BBA')) ws.getCell(1, cc).value = null })
    const pt = await D.pratinjauUnggahan(tanpa, KUNCI)
    ok('B3 penanda dihapus: kunci dari petunjuk tombol, asal = tebakan paling mirip (asalTepat false, penanda false)', pt.asalTepat === false && !pt.penanda && pt.kunci === KUNCI)
    const tak = await coba(() => D.pratinjauUnggahan(tanpa, null))
    ok('B4 tanpa penanda DAN tanpa petunjuk → ditolak "tidak dikenali" (bukan menebak berkasnya)', tak instanceof D.TinjauanDriveError && tak.code === 'BERKAS_RUSAK')

    const pilihan = { kunci: p.kunci, revisi: p.luar.revisi, peta: null, ubah: [{ lembar: 'rencana' as const, id: r1.id, versi: ubah(r1.id)!.versi, sel: { harga: 'drive' as const } }], baru: [], barangBaru: [], barangPeta: {} }
    const lain = await sunting(berkas, 'Rencana', ws => { ws.getCell(barisKode(ws, r1.canonical_id), kolom(ws, 'Uraian')).value = 'UJIF5 laptop X' })
    const basi = await coba(() => D.terapkanUnggahan(lain, null, pilihan, uid, IZIN))
    ok('B5 Terapkan dengan berkas yang BERBEDA dari yang dipratinjau → PRATINJAU_BASI, tidak ada yang ditulis',
      basi instanceof D.TinjauanDriveError && basi.code === 'PRATINJAU_BASI' && Number((await B.getAsetById(r1.id))!.harga) === 1000)
    const h = await D.terapkanUnggahan(berkas, null, pilihan, uid, IZIN)
    ok('B6 Terapkan lewat jalur simpan biasa: laptop 1.200, kursi tetap 800 (perubahan PRIMA tidak dibalik)',
      h.diterapkan.length === 1 && h.ditolak.length === 0 && Number((await B.getAsetById(r1.id))!.harga) === 1200 && Number((await B.getAsetById(r2.id))!.harga) === 800, JSON.stringify(h))
    const lagi = await coba(() => D.terapkanUnggahan(berkas, null, pilihan, uid, IZIN))
    ok('B7 berkas yang sama diterapkan ulang dengan pilihan lama → ditolak per baris (angka kunci basi), tidak menimpa diam-diam',
      !(lagi instanceof Error) && lagi.ditolak.length >= 1 && lagi.diterapkan.length === 0, JSON.stringify(lagi))

    // Penawaran: penanda menentukan berkasnya walau diunggah dari tempat lain.
    await W.simpanPenawaran({ kepala: { rekanan: 'UJIF5 PT Satu', nomor_surat: 'U5-1', tgl_surat: '2061-01-02' }, item: [{ nama_barang: 'UJIF5 meja', harga_satuan: 300 }] }, uid)
    const uw = await L.bukuPenawaranBuffer()
    const berkasW = await sunting(uw.buffer, 'Matriks Inventarisasi', ws => {
      for (let r = 8; r <= ws.rowCount; r++) if (String(ws.getCell(r, kolom(ws, 'Nama Barang')).value) === 'UJIF5 meja') ws.getCell(r, kolom(ws, 'Harga Penawaran (Rp)')).value = 280
    })
    const pw = await D.pratinjauUnggahan(berkasW, KUNCI)
    const meja = (await W.listPenawaran('UJIF5 PT Satu'))[0].item[0]
    const uw1 = pw.tinjauan.ubah.find(x => x.lembar === 'penawaran' && x.id === meja.id)
    ok('B8 berkas Penawaran diunggah dari kartu Rencana: penanda menang (kunci penawaran), harga meja diusulkan', pw.kunci === 'penawaran' && pw.asalTepat === true && uw1?.sel.some(s => s.kunci === 'harga' && s.jenis === 'usul'))
    const hw = await D.terapkanUnggahan(berkasW, KUNCI, { kunci: 'penawaran', revisi: pw.luar.revisi, peta: null, ubah: [{ lembar: 'penawaran', id: meja.id, versi: uw1!.versi, sel: { harga: 'drive' } }], baru: [], barangBaru: [], barangPeta: {} }, uid, IZIN)
    ok('B9 Terapkan Penawaran lewat simpanPenawaran: harga meja 280', hw.ditolak.length === 0 && (await W.listPenawaran('UJIF5 PT Satu'))[0].item[0].harga_satuan === 280, JSON.stringify(hw))

    const bukan = new ExcelJS.Workbook(); bukan.addWorksheet('Data').getCell(1, 1).value = 'apa saja'
    const tb = await coba(async () => D.pratinjauUnggahan(Buffer.from(await bukan.xlsx.writeBuffer()), KUNCI))
    ok('B10 Excel yang bukan laporan BBA (tanpa lembar laporan) → ditolak dengan kalimat', tb instanceof D.TinjauanDriveError && tb.code === 'BERKAS_RUSAK' && /tidak berisi lembar/.test(tb.message))
    const sampah = await coba(() => D.pratinjauUnggahan(Buffer.from('bukan excel'), KUNCI))
    ok('B11 berkas rusak → BERKAS_RUSAK, bukan galat 500', sampah instanceof D.TinjauanDriveError && sampah.code === 'BERKAS_RUSAK')
  } finally {
    await bersih()
    const [[x]] = await k.query("SELECT COUNT(*) AS n FROM buku_besar_aset WHERE tahun_anggaran = ? AND uraian LIKE 'UJIF5%'", [T]) as [Array<{ n: number }>, unknown]
    ok('B12 kotak pasir bersih (rencana, surat, potret unduhan uji)', Number(x.n) === 0)
    await k.end()
  }
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`)
if (gagal.length) { console.log(gagal.map(g => `  - ${g}`).join('\n')); process.exit(1) }
process.exit(0)
