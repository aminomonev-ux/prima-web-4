#!/usr/bin/env npx tsx
// scripts/test-bba-drive-gabungan.mts — berkas GABUNGAN selama laporan Drive ditahan (U1).
// Konsep: docs/konsep/bba/CONCEPT-bba-penawaran-master.md §4 #2.
// Jalankan: npx tsx --env-file=.env.local scripts/test-bba-drive-gabungan.mts
// Bagian B memakai MySQL sungguhan (kotak pasir 2062, data "UJIU") dan Drive TIRUAN berrevisi; app_config yang disentuh
// dikembalikan. Tanpa MySQL = GAGAL.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import ExcelJS from 'exceljs'
import mysql from 'mysql2/promise'
import { bolehGabungan, selGabungan, sidikGabungan, potretGabungan, tandaiSelGabungan, WARNA_USUL, WARNA_BENTURAN } from '../lib/bba/drive-gabungan'
import { type RingkasMenunggu, type SelMenunggu } from '../lib/bba/drive-menunggu'
import { putuskanKirim, tahanSesudahGabungan, lepasTahanan, type PerubahanLuar } from '../lib/bba/drive-kirim'
import { tulisBukuRencana, type BahanBukuRencana } from '../lib/bba/laporan-excel'
import type { BacaanBerkas, Potret, MetaPrima, NilaiBaku } from '../lib/bba/drive-balik'
import { bacaPenanda, sidikPotret } from '../lib/bba/unggah-laporan'

let lulus = 0
const gagal: string[] = []
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`) }
  else { gagal.push(nama); console.log(`FAIL  ${nama}${ket ? ' — ' + ket : ''}`) }
}
const sumber = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const tanpaKomentar = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

// ─── A. Aturan murni ─────────────────────────────────────────────────────────
console.log('\nA. Aturan murni')
type Baris = Record<string, NilaiBaku>
const kosong = () => ({ ada: false, peta: null, baris: [] })
const berkasDari = (rencana: Array<{ id: number; nilai: Baris }>): BacaanBerkas => ({
  rencana: { ada: true, peta: null, baris: rencana.map((b, i) => ({ baris: 9 + i, id: b.id, jangkarAsing: null, nilai: b.nilai, galat: {} })) },
  pengadaan: kosong(), penerimaan: kosong(), penawaran: kosong(),
})
const potret = (rencana: Record<string, Baris>): Potret => ({ rencana, pengadaan: {}, penerimaan: {}, penawaran: {} })
const meta = (ids: number[]): MetaPrima => ({ rencana: Object.fromEntries(ids.map(id => [id, { label: `BBA-${id}`, versi: 1 }])), pengadaan: {}, penerimaan: {}, penawaran: {} })
const baris = (o: Partial<Baris> = {}): Baris => ({ uraian: 'Laptop', harga: 1000, vol: 2, nilai: 2000, alasan: null, ...o })
const R: RingkasMenunggu = { revisi: 'rev9', sel: [{ l: 'rencana', id: 1, k: 'harga', a: 1000, d: 1200 }], terpotong: false, baru: 0, catatan: 0, peringatan: 0, tetap: {} }
{
  ok('A1 boleh gabungan: hanya sel ubah di lembar yang masih ditulis, revisi ringkasan = revisi tahanan',
    bolehGabungan(R, 'rev9', 'rencana') && !bolehGabungan(R, 'rev8', 'rencana') && !bolehGabungan(null, 'rev9', 'rencana')
    && !bolehGabungan({ ...R, baru: 1 }, 'rev9', 'rencana') && !bolehGabungan({ ...R, catatan: 1 }, 'rev9', 'rencana')
    && !bolehGabungan({ ...R, peringatan: 1 }, 'rev9', 'rencana') && !bolehGabungan({ ...R, terpotong: true }, 'rev9', 'rencana')
    && !bolehGabungan({ ...R, sel: [{ l: 'penawaran', id: 3, k: 'harga', a: 1, d: 2 }] }, 'rev9', 'rencana')
    && bolehGabungan({ ...R, sel: [{ l: 'penawaran', id: 3, k: 'harga', a: 1, d: 2 }] }, 'rev9', 'penawaran'))

  const asal = potret({ 1: baris(), 2: baris({ uraian: 'Kursi', harga: 500 }) })
  const prima = potret({ 1: baris(), 2: baris({ uraian: 'Kursi', harga: 800 }), 3: baris({ uraian: 'Meja' }) })
  const panjang = 'x'.repeat(300)
  const b = berkasDari([{ id: 1, nilai: baris({ harga: 1200, alasan: panjang }) }, { id: 2, nilai: baris({ uraian: 'Kursi', harga: 700 }) }, { id: 3, nilai: baris({ uraian: 'Meja' }) }])
  const sel = selGabungan(b, asal, prima, meta([1, 2, 3]), {})
  const cari = (id: number, k: string) => sel.find(s => s.id === id && s.k === k)
  ok('A2 sel gabungan: usul (PRIMA = asal) & benturan (PRIMA berubah ke nilai lain); isi teks PENUH, tidak dipotong 150 huruf',
    cari(1, 'harga')?.jenis === 'usul' && cari(2, 'harga')?.jenis === 'benturan' && cari(2, 'harga')?.asal === 500 && cari(2, 'harga')?.prima === 800
    && cari(1, 'alasan')?.drive === panjang, JSON.stringify(sel.map(s => [s.id, s.k, s.jenis])))
  const selTetap = selGabungan(b, asal, prima, meta([1, 2, 3]), { 'rencana:2:harga': 700 })
  const primaTerima = potret({ 1: baris({ harga: 1200 }), 2: baris({ uraian: 'Kursi', harga: 800 }), 3: baris({ uraian: 'Meja' }) })
  ok('A3 "tetap nilai PRIMA" & nilai yang sudah dipakai di web tidak dipertahankan lagi (aturan = nilaiMenunggu)',
    !selTetap.some(s => s.id === 2) && !selGabungan(b, asal, primaTerima, meta([1, 2, 3]), {}).some(s => s.id === 1 && s.k === 'harga'))

  const pg = potretGabungan(prima, sel)
  ok('A4 potret gabungan: sel menunggu memegang ASAL LAMA, sel lain nilai PRIMA terbaru; potret PRIMA tidak ikut berubah',
    pg.rencana[1].harga === 1000 && pg.rencana[2].harga === 500 && pg.rencana[3].uraian === 'Meja' && prima.rencana[2].harga === 800 && pg.rencana[1].alasan === null)

  const sk = (xs: Array<Pick<SelMenunggu, 'l' | 'id' | 'k' | 'drive' | 'jenis'>>) => sidikGabungan('s0', xs)
  const s1 = { l: 'rencana' as const, id: 1, k: 'harga', drive: 1200 as NilaiBaku, jenis: 'usul' as const }, s2 = { l: 'rencana' as const, id: 2, k: 'harga', drive: 700 as NilaiBaku, jenis: 'benturan' as const }
  ok('A5 sidik gabungan: tak bergantung urutan; berubah bila isi Drive, jenis, atau isi PRIMA berubah; beda dari sidik biasa',
    sk([s1, s2]) === sk([s2, s1]) && sk([s1]) !== sk([{ ...s1, drive: 1300 }]) && sk([s1]) !== sk([{ ...s1, jenis: 'benturan' }])
    && sidikGabungan('s0', [s1]) !== sidikGabungan('s1', [s1]) && sk([s1]) !== 's0')

  const luar: PerubahanLuar = { revisi: 'rev9', md5: 'm9', oleh: 'Pengguna A', pada: '2026-11-30T03:00:00Z', tertimpa: true }
  const st0 = { sidik_terkirim: 'lama', file_id: 'f', luar }
  ok('A6 putuskanKirim: tahanan menahan kiriman biasa (juga "Kirim sekarang"), kiriman gabungan boleh lewat',
    !putuskanKirim(st0, 'baru', 0, true).kirim && putuskanKirim(st0, 'baru', 0, true, true).kirim && !putuskanKirim({ ...st0, sidik_terkirim: 'baru' }, 'baru', 0, true, true).kirim)
  const th = tahanSesudahGabungan({ file_id: 'f' }, luar, { md5: 'mG', revisi: 'revG', pada: '2026-11-30 10:05:00' })
  ok('A7 sesudah kiriman gabungan: tahanan tetap, kini menunjuk berkas gabungan (md5/revisi kiriman), penyunting & waktunya dipertahankan',
    th.luar?.revisi === 'revG' && th.luar.md5 === 'mG' && th.luar.oleh === 'Pengguna A' && th.luar.pada === luar.pada && th.luar.tertimpa === false && th.gabungan_pada === '2026-11-30 10:05:00'
    && lepasTahanan(th, 'mG').gabungan_pada === null)
}
{
  const r = (id: number, kode: string, uraian: string, harga: number) => ({ id, canonical_id: kode, uraian, barang_nama: null, sumber_anggaran: 'BLUD', vol: 2, satuan: 'unit', harga, nilai_rencana: 2 * harga,
    anggaran: 'BELUM', anggaran_nilai: null, jenis_rencana: null, tgl_proses: null, vol_realisasi: 0, nilai_realisasi: 0, usulan_no: null, alasan: null,
    kategori: null, jenis_kategori: null, kode_rekening: null, kelompok_kib: null, status: 'DIRENCANAKAN', usulan_keputusan: null, barang_id: null, ref: { n: 0 }, belum_dicatat: 0 })
  const bahan = { tahun: 2062, rencana: [r(1, 'BBA-1', 'Laptop', 1000), r(2, 'BBA-2', 'Kursi', 500)], penerimaan: [], penawaran: [], hariIni: '2062-01-01' } as unknown as BahanBukuRencana
  const wb = new ExcelJS.Workbook()
  tulisBukuRencana(wb, bahan)
  const ws = wb.getWorksheet('Rencana')!
  const kol = (j: string) => { for (let c = 1; c <= 40; c++) if (String(ws.getCell(7, c).value ?? '') === j) return c; return -1 }
  const brs = (kode: string) => { for (let r = 8; r <= ws.rowCount; r++) if (String(ws.getCell(r, 2).value ?? '') === kode) return r; return -1 }
  const sel: SelMenunggu[] = [
    { l: 'rencana', id: 1, k: 'harga', judul: 'Harga Satuan', jenis: 'usul', asal: 1000, drive: 1200, prima: 1000, teks: { asal: '1.000', drive: '1.200', prima: '1.000' } },
    { l: 'rencana', id: 2, k: 'harga', judul: 'Harga Satuan', jenis: 'benturan', asal: 500, drive: 700, prima: 800, teks: { asal: '500', drive: '700', prima: '800' } },
    { l: 'rencana', id: 2, k: 'jenis', judul: 'Jenis', jenis: 'usul', asal: null, drive: 'PENGGANTIAN', prima: null, teks: { asal: '(kosong)', drive: 'Penggantian', prima: '(kosong)' } },
    { l: 'rencana', id: 99, k: 'harga', judul: 'Harga Satuan', jenis: 'usul', asal: 1, drive: 2, prima: 1, teks: { asal: '1', drive: '2', prima: '1' } },
  ]
  const hasil = tandaiSelGabungan(wb, sel, 'Pengguna A')
  const h1 = ws.getCell(brs('BBA-1'), kol('Harga Satuan')), h2 = ws.getCell(brs('BBA-2'), kol('Harga Satuan')), j2 = ws.getCell(brs('BBA-2'), kol('Jenis'))
  const warna = (c: ExcelJS.Cell) => (c.fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb
  const catatan = (c: ExcelJS.Cell) => String(typeof c.note === 'string' ? c.note : (c.note as { texts?: Array<{ text: string }> } | undefined)?.texts?.map(t => t.text).join('') ?? '')
  ok('A8 sel usul: nilai Drive sebagai ANGKA, latar kuning, catatan menyebut penyunting & nilai PRIMA', h1.value === 1200 && warna(h1) === WARNA_USUL && /Pengguna A/.test(catatan(h1)) && /PRIMA: 1\.000/.test(catatan(h1)))
  ok('A9 sel benturan: latar merah, catatan "BENTURAN" + nilai PRIMA sekarang; kolom berlabel ditulis label (Penggantian)',
    h2.value === 700 && warna(h2) === WARNA_BENTURAN && /BENTURAN/.test(catatan(h2)) && /PRIMA sudah diubah jadi: 800/.test(catatan(h2)) && j2.value === 'Penggantian')
  const tetangga = ws.getCell(brs('BBA-1'), kol('Uraian')), bawah = ws.getCell(brs('BBA-2'), kol('Uraian'))
  ok('A10 gaya tidak bocor ke sel lain (exceljs berbagi objek gaya); baris yang tidak ada lagi dilewati & dihitung',
    warna(tetangga) !== WARNA_USUL && warna(bawah) !== WARNA_BENTURAN && hasil.ditulis === 3 && hasil.terlewat === 1, JSON.stringify(hasil))
}

// ─── C. Statis: jalur kirim ──────────────────────────────────────────────────
console.log('\nC. Statis: jalur kirim')
{
  const kirim = tanpaKomentar(sumber('lib/data/bba-laporan.ts'))
  const badan = kirim.slice(kirim.indexOf('export async function kirimLaporanKeDrive'))
  ok('C1 ditahan & tidak memenuhi bolehGabungan → dibekukan seperti dulu (continue sebelum bahan disusun)',
    /if \(luar && \(!jb \|\| !bolehGabungan\(ringkas, luar\.revisi, jb\.jenis\)\)\) \{ ditahan\.push\(w\.nama\); continue; \}/.test(badan)
    && badan.indexOf('bolehGabungan(') < badan.indexOf('await w.bahan()'))
  ok('C2 potret kiriman gabungan = potretGabungan (asal lama), bukan potret PRIMA', /gabungan \? potretGabungan\(prima!, gabungan\.sel\) : isi\.potret\(\)/.test(badan))
  ok('C3 sel gabungan & penanda ditulis SEBELUM lembar dikunci (kedua penulis)',
    (kirim.match(/if \(opsi\.gabungan\) tandaiSelGabungan\(wb, opsi\.gabungan\.sel, opsi\.gabungan\.oleh\);\s*if \(opsi\.penanda\) pasangPenanda\(wb, opsi\.penanda\.kunci, opsi\.penanda\.sidik\);\s*await kunciLembarLaporan\(wb\.worksheets\);/g) ?? []).length === 2)
  ok('C4 sesudah kirim gabungan tahanan dipertahankan (tahanSesudahGabungan), revisi tahanan dihitung sudah termuat (bukan "tertimpa")',
    /if \(luar\) baru = tahanSesudahGabungan\(baru, luar,/.test(badan) && /\[status\.revisi_terkirim, status\.revisi_ditinjau, luar\?\.revisi\]/.test(badan))
}

// ─── B. MySQL + Drive tiruan ─────────────────────────────────────────────────
console.log('\nB. MySQL sungguhan + Drive tiruan berrevisi (kotak pasir 2062)')
let c: mysql.Connection | null = null
try {
  c = await mysql.createConnection({ allowPublicKeyRetrieval: true, host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT || 3306), user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE })
} catch (e) { ok(`B0 MySQL bisa dihubungi (${(e as { code?: string }).code ?? e})`, false) }
if (c) {
  const k = c
  const T = 2062, KUNCI = `rencana:${T}`
  const CFG = ['bba_drive_status', 'drive_root', 'drive_subfolder_otomatis', `bba_drive_menunggu:${KUNCI}`, 'bba_drive_menunggu:penawaran']
  const [simpanan] = await k.query('SELECT `key`, value FROM app_config WHERE `key` IN (?)', [CFG]) as [Array<{ key: string; value: string }>, unknown]
  const [[potretAwal]] = await k.query('SELECT COALESCE(MAX(id), 0) AS m FROM bba_drive_potret') as [Array<{ m: number }>, unknown]
  const [kunciAwal] = await k.query("SELECT key_id FROM blud_locks WHERE entity = 'bba_drive_menunggu'") as [Array<{ key_id: string }>, unknown]
  const bersih = async () => {
    await k.query("DELETE FROM buku_besar_aset WHERE tahun_anggaran = ? AND uraian LIKE 'UJIU%'", [T])
    await k.query("DELETE FROM drive_arsip WHERE file_id LIKE 'UJIU%'")
    await k.query('DELETE FROM bba_drive_potret WHERE id > ?', [Number(potretAwal.m)])
    await k.query('DELETE FROM app_config WHERE `key` IN (?)', [CFG])
  }
  await bersih()
  for (const kr of ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'GOOGLE_OAUTH_REFRESH_TOKEN']) process.env[kr] = process.env[kr] || 'x'

  type Rev = { id: string; md5: string; buf: Buffer; waktu: string; oleh: string; me: boolean }
  const berkas = new Map<string, { name: string; parents: string[]; folder: boolean; revs: Rev[] }>()
  let urut = 0
  const md5 = (b: Buffer) => createHash('md5').update(b).digest('hex')
  const tambahRev = (id: string, buf: Buffer, oleh = 'monev', me = true) => { berkas.get(id)!.revs.push({ id: `rev${++urut}`, md5: md5(buf), buf, waktu: new Date(Date.UTC(2062, 0, 1) + urut * 60000).toISOString(), oleh, me }) }
  const isiAliran = async (s: NodeJS.ReadableStream) => { const xs: Buffer[] = []; for await (const ch of s) xs.push(Buffer.from(ch as Buffer)); return Buffer.concat(xs) }
  const metaBerkas = (id: string) => { const f = berkas.get(id)!; const h = f.revs[f.revs.length - 1]; return { id, name: f.name, parents: f.parents, trashed: false, md5Checksum: h?.md5, headRevisionId: h?.id, modifiedTime: h?.waktu, lastModifyingUser: { displayName: h?.oleh, me: h?.me }, size: String(h?.buf.length ?? 0) } }
  const tidakAda = () => Object.assign(new Error('File not found'), { code: 404 })
  let panggilUpdate: string[] = []
  const { google } = await import('googleapis')
  const asli = google.drive
  ;(google as unknown as { drive: unknown }).drive = () => ({
    files: {
      list: async (o: { q: string }) => {
        const nama = /name = '(.+?)'/.exec(o.q)?.[1], induk = /'(.+?)' in parents/.exec(o.q)?.[1]
        return { data: { files: [...berkas].filter(([, f]) => f.folder && f.name === nama && f.parents.includes(induk!)).map(([id, f]) => ({ id, name: f.name })) } }
      },
      create: async (o: { requestBody: { name: string; mimeType?: string; parents?: string[] }; media?: { body: NodeJS.ReadableStream } }) => {
        const id = `UJIU${String(++urut).padStart(8, '0')}`
        const folder = o.requestBody.mimeType === 'application/vnd.google-apps.folder'
        berkas.set(id, { name: o.requestBody.name, parents: o.requestBody.parents ?? [], folder, revs: [] })
        if (!folder) tambahRev(id, await isiAliran(o.media!.body))
        return { data: folder ? { id } : metaBerkas(id) }
      },
      update: async (o: { fileId: string; media: { body: NodeJS.ReadableStream } }) => {
        if (!berkas.has(o.fileId)) throw tidakAda()
        panggilUpdate.push(o.fileId)
        tambahRev(o.fileId, await isiAliran(o.media.body))
        return { data: metaBerkas(o.fileId) }
      },
      get: async (o: { fileId: string; alt?: string }) => {
        const f = berkas.get(o.fileId); if (!f) throw tidakAda()
        return { data: o.alt === 'media' ? f.revs[f.revs.length - 1].buf : metaBerkas(o.fileId) }
      },
    },
    revisions: {
      list: async (o: { fileId: string }) => ({ data: { revisions: berkas.get(o.fileId)!.revs.map(r => ({ id: r.id, md5Checksum: r.md5, modifiedTime: r.waktu, lastModifyingUser: { displayName: r.oleh, me: r.me } })) } }),
      get: async (o: { fileId: string; revisionId: string }) => { const r = berkas.get(o.fileId)?.revs.find(x => x.id === o.revisionId); if (!r) throw tidakAda(); return { data: r.buf } },
    },
  })
  const kolom = (ws: ExcelJS.Worksheet, judul: string) => { for (let cc = 1; cc <= 40; cc++) if (String(ws.getCell(7, cc).value ?? '') === judul) return cc; return -1 }
  const barisKode = (ws: ExcelJS.Worksheet, kode: string) => { for (let r = 8; r <= ws.rowCount; r++) if (String(ws.getCell(r, 2).value ?? '') === kode) return r; return -1 }
  const buka = async (id: string) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(berkas.get(id)!.revs.at(-1)!.buf as unknown as ArrayBuffer); return wb.getWorksheet('Rencana')! }
  const sunting = async (id: string, f: (ws: ExcelJS.Worksheet) => void) => {
    const wb = new ExcelJS.Workbook(); const b = berkas.get(id)!
    await wb.xlsx.load(b.revs[b.revs.length - 1].buf as unknown as ArrayBuffer); f(wb.getWorksheet('Rencana')!)
    tambahRev(id, Buffer.from(await wb.xlsx.writeBuffer()), 'Pengguna A', false)
  }
  const berkasLaporan = () => [...berkas].find(([, f]) => f.name === `BBA ${T} — Rencana s.d. Pengadaan.xlsx`)?.[0]

  const B = await import('../lib/data/buku-besar-aset')
  const L = await import('../lib/data/bba-laporan')
  const D = await import('../lib/data/bba-drive-balik')
  const Tj = await import('../lib/services/drive-tujuan')
  const [u] = await k.query('SELECT id FROM users ORDER BY id LIMIT 1') as [Array<{ id: number }>, unknown]
  const uid = Number(u[0].id)
  const status = async () => (await L.bacaStatusDrive()).berkas[KUNCI]
  const versi = async (id: number) => (await B.getAsetById(id))!.version
  const sel = (ws: ExcelJS.Worksheet, kode: string, judul: string) => ws.getCell(barisKode(ws, kode), kolom(ws, judul))
  const warna = (cl: ExcelJS.Cell) => (cl.fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb
  const menunggu = async () => (await D.menungguPerBaris(T)).find(x => x.kunci === KUNCI)?.sel ?? []
  try {
    await Tj.aturFolderInduk('UJIUINDUK0000001')
    const r1 = await B.createAset({ tahun_anggaran: T, uraian: 'UJIU laptop', sumber_anggaran: 'BLUD', vol: 2, harga: 1000 }, uid)
    const r2 = await B.createAset({ tahun_anggaran: T, uraian: 'UJIU kursi', sumber_anggaran: 'BLUD', vol: 1, harga: 500 }, uid)
    const r3 = await B.createAset({ tahun_anggaran: T, uraian: 'UJIU meja', sumber_anggaran: 'BLUD', vol: 3, harga: 300 }, uid)
    const k0 = await L.kirimLaporanKeDrive(true)
    const fid = berkasLaporan()!
    if (!fid) throw new Error('berkas laporan tidak terkirim: ' + JSON.stringify(k0))

    await sunting(fid, ws => { sel(ws, r1.canonical_id, 'Harga Satuan').value = 1200; sel(ws, r2.canonical_id, 'Harga Satuan').value = 700 })
    await B.updateAset({ id: r2.id, expected_version: await versi(r2.id), harga: 800 }, uid)
    panggilUpdate = []
    const k1 = await L.kirimLaporanKeDrive(true)
    ok('B1 suntingan baru terdeteksi: ditahan, belum ada ringkasan → putaran ini TIDAK menulis (gabungan menunggu ringkasan cron)',
      k1.status === 'selesai' && k1.ditahan.length >= 1 && !panggilUpdate.includes(fid) && !!(await status())?.luar)
    await D.segarkanMenunggu()

    // PRIMA terus berubah di web selama berkas ditahan — inilah yang dulu membeku di Drive.
    await B.updateAset({ id: r3.id, expected_version: await versi(r3.id), uraian: 'UJIU meja rapat' }, uid)
    panggilUpdate = []
    await L.kirimLaporanKeDrive(true)
    const st2 = await status()
    let ws = await buka(fid)
    ok('B2 kiriman gabungan #1: isi PRIMA terbaru ikut (uraian meja), laptop 1.200 kuning, kursi 700 merah berbenturan dengan 800',
      panggilUpdate.includes(fid) && sel(ws, r3.canonical_id, 'Uraian').value === 'UJIU meja rapat'
      && sel(ws, r1.canonical_id, 'Harga Satuan').value === 1200 && warna(sel(ws, r1.canonical_id, 'Harga Satuan')) === WARNA_USUL
      && sel(ws, r2.canonical_id, 'Harga Satuan').value === 700 && warna(sel(ws, r2.canonical_id, 'Harga Satuan')) === WARNA_BENTURAN)
    ok('B3 tahanan tetap, kini menunjuk berkas gabungan (bukan suntingan luar baru), gabungan_pada tercatat, penyunting tetap disebut',
      !!st2?.luar && st2.luar.md5 === st2.md5_terkirim && st2.luar.oleh === 'Pengguna A' && !!st2.gabungan_pada && st2.luar.tertimpa === false, JSON.stringify(st2?.luar))
    const [[pt]] = await k.query('SELECT isi FROM bba_drive_potret WHERE kunci = ? ORDER BY id DESC LIMIT 1', [KUNCI]) as [Array<{ isi: unknown }>, unknown]
    const isiPotret = (typeof pt.isi === 'string' ? JSON.parse(pt.isi) : pt.isi) as Potret
    ok('B4 potret kiriman gabungan menyimpan ASAL LAMA sel menunggu (laptop 1.000, kursi 500), sel lain nilai PRIMA (meja rapat)',
      isiPotret.rencana[r1.id].harga === 1000 && isiPotret.rencana[r2.id].harga === 500 && isiPotret.rencana[r3.id].uraian === 'UJIU meja rapat', JSON.stringify(isiPotret.rencana))

    const wbG = new ExcelJS.Workbook(); await wbG.xlsx.load(berkas.get(fid)!.revs.at(-1)!.buf as unknown as ArrayBuffer)
    const penG = bacaPenanda(wbG)
    ok('B4b berkas gabungan berpenanda = sidik potret gabungan yang disimpan (unggah balik berkas ini → asal tepat, U5)',
      penG?.kunci === KUNCI && penG.sidik === sidikPotret(isiPotret), JSON.stringify(penG))

    // Sel menunggu bertahan tiga kiriman gabungan berturut-turut, sementara PRIMA terus berubah.
    let bertahan = true
    for (const [i, vol] of [[2, 4], [3, 5]] as const) {
      await D.segarkanMenunggu()
      await B.updateAset({ id: r3.id, expected_version: await versi(r3.id), vol }, uid)
      panggilUpdate = []
      await L.kirimLaporanKeDrive(true)
      ws = await buka(fid)
      const m = await menunggu()
      bertahan &&= panggilUpdate.includes(fid) && Number(sel(ws, r3.canonical_id, 'Vol').value) === vol
        && sel(ws, r1.canonical_id, 'Harga Satuan').value === 1200 && sel(ws, r2.canonical_id, 'Harga Satuan').value === 700
        && warna(sel(ws, r1.canonical_id, 'Harga Satuan')) === WARNA_USUL
      void i; void m
    }
    await D.segarkanMenunggu()
    const m3 = await menunggu()
    ok('B5 sel menunggu BERTAHAN tiga kiriman gabungan berturut-turut (vol meja ikut PRIMA tiap kali); ringkasan berkas gabungan tetap usul + benturan',
      bertahan && m3.find(s => s.id === r1.id && s.k === 'harga')?.jenis === 'usul' && m3.find(s => s.id === r2.id && s.k === 'harga')?.jenis === 'benturan'
      && m3.find(s => s.id === r1.id)?.asal === 1000, JSON.stringify(m3.map(s => [s.id, s.k, s.jenis, s.asal, s.drive])))

    panggilUpdate = []
    await L.kirimLaporanKeDrive(true)
    ok('B6 tanpa perubahan apa pun → tidak diunggah ulang (sidik gabungan tetap)', !panggilUpdate.includes(fid))

    // Penyunting Drive melanjutkan di berkas gabungan.
    await sunting(fid, w => { sel(w, r3.canonical_id, 'Harga Satuan').value = 350 })
    panggilUpdate = []
    await L.kirimLaporanKeDrive(true)
    ok('B7 suntingan berikutnya di berkas gabungan terdeteksi; putaran itu menunggu ringkasan, tidak menimpa', !panggilUpdate.includes(fid) && (await status())?.luar?.md5 !== (await status())?.md5_terkirim)
    await D.segarkanMenunggu()
    const m4 = await menunggu()
    ok('B8 asal suntingan kedua = berkas gabungan: harga meja usul (asal 300); laptop & kursi tetap menunggu dengan asal lamanya',
      m4.find(s => s.id === r3.id && s.k === 'harga')?.jenis === 'usul' && m4.find(s => s.id === r3.id && s.k === 'harga')?.asal === 300
      && m4.find(s => s.id === r1.id && s.k === 'harga')?.asal === 1000 && m4.find(s => s.id === r2.id && s.k === 'harga')?.jenis === 'benturan',
      JSON.stringify(m4.map(s => [s.id, s.k, s.jenis, s.asal])))
    panggilUpdate = []
    await L.kirimLaporanKeDrive(true)
    ws = await buka(fid)
    ok('B8b hanya Drive yang berubah (PRIMA diam) → tetap dikirim gabungan: meja 350 kuning di berkas yang ditulis PRIMA',
      panggilUpdate.includes(fid) && sel(ws, r3.canonical_id, 'Harga Satuan').value === 350 && warna(sel(ws, r3.canonical_id, 'Harga Satuan')) === WARNA_USUL)
    await D.segarkanMenunggu()
    const p = await D.pratinjauDriveBalik(KUNCI)
    const usul = (id: number) => p.tinjauan.ubah.find(x => x.lembar === 'rencana' && x.id === id)?.sel.find(s => s.kunci === 'harga')
    ok('B9 tinjauan atas berkas gabungan: tiga sel yang sama, benturan tetap benturan (tidak berubah jadi usulan biasa)',
      usul(r1.id)?.jenis === 'usul' && usul(r2.id)?.jenis === 'benturan' && usul(r3.id)?.jenis === 'usul' && p.tinjauan.baru.length === 0,
      JSON.stringify(p.tinjauan.ubah.map(x => [x.id, x.sel.map(s => [s.kunci, s.jenis])])))

    // Web memakai nilai Drive laptop lewat Simpan biasa di sela ringkasan & kiriman (balapan web × Drive, deterministik).
    await B.updateAset({ id: r1.id, expected_version: await versi(r1.id), harga: 1200 }, uid)
    panggilUpdate = []
    await L.kirimLaporanKeDrive(true)
    ws = await buka(fid)
    ok('B10 sel yang sudah dipakai di web ditulis biasa (tanpa warna); meja 350 kuning, kursi tetap merah',
      panggilUpdate.includes(fid) && sel(ws, r1.canonical_id, 'Harga Satuan').value === 1200 && warna(sel(ws, r1.canonical_id, 'Harga Satuan')) !== WARNA_USUL
      && sel(ws, r3.canonical_id, 'Harga Satuan').value === 350 && warna(sel(ws, r3.canonical_id, 'Harga Satuan')) === WARNA_USUL
      && warna(sel(ws, r2.canonical_id, 'Harga Satuan')) === WARNA_BENTURAN)

    // Baris baru di Drive hanya bisa dilihat di tinjauan → berkas dibekukan, tidak ada gabungan.
    await D.segarkanMenunggu()
    await sunting(fid, w => { const n = w.rowCount + 1; w.getCell(n, kolom(w, 'Uraian')).value = 'UJIU lemari'; w.getCell(n, kolom(w, 'Vol')).value = 1; w.getCell(n, kolom(w, 'Harga Satuan')).value = 90 })
    await L.kirimLaporanKeDrive(true)
    await D.segarkanMenunggu()
    await B.updateAset({ id: r3.id, expected_version: await versi(r3.id), vol: 9 }, uid)
    panggilUpdate = []
    await L.kirimLaporanKeDrive(true)
    ok('B11 berkas membawa baris baru → TIDAK digabung (dibekukan seperti dulu): baris itu hanya bisa diambil lewat tinjauan', !panggilUpdate.includes(fid) && !!(await status())?.luar)

    const st = await status()
    await D.abaikanDriveBalik(KUNCI, st!.luar!.revisi)
    panggilUpdate = []
    await L.kirimLaporanKeDrive(false)
    ws = await buka(fid)
    ok('B12 sesudah Abaikan: kiriman biasa segera, isi PRIMA tanpa warna (kursi 800), tanda gabungan dilepas',
      panggilUpdate.includes(fid) && sel(ws, r2.canonical_id, 'Harga Satuan').value === 800 && warna(sel(ws, r2.canonical_id, 'Harga Satuan')) !== WARNA_BENTURAN
      && !(await status())?.luar && !(await status())?.gabungan_pada)
  } finally {
    ;(google as unknown as { drive: unknown }).drive = asli
    await bersih()
    for (const s of simpanan) await k.query('INSERT INTO app_config (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)', [s.key, s.value])
    const ada = new Set(kunciAwal.map(x => x.key_id))
    for (const kid of [KUNCI, 'penawaran']) if (!ada.has(kid)) await k.query("DELETE FROM blud_locks WHERE entity = 'bba_drive_menunggu' AND key_id = ?", [kid]) // L92: kunci uji ini saja
    const [[x]] = await k.query("SELECT COUNT(*) AS n FROM buku_besar_aset WHERE tahun_anggaran = ? AND uraian LIKE 'UJIU%'", [T]) as [Array<{ n: number }>, unknown]
    ok('B13 kotak pasir bersih, app_config dikembalikan', Number(x.n) === 0)
    await k.end()
  }
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`)
if (gagal.length) { console.log(gagal.map(g => `  - ${g}`).join('\n')); process.exit(1) }
process.exit(0)
