#!/usr/bin/env npx tsx
// scripts/test-drive-laporan.mts — laporan modul otomatis ke Google Drive (docs/konsep/sistem/CONCEPT-drive-laporan-modul.md).
// Jalankan: npx tsx --env-file=.env.local scripts/test-drive-laporan.mts
// Bagian D memakai MySQL sungguhan (kotak pasir tahun 2060, data berawalan "UJILD") + Drive tiruan; tanpa MySQL GAGAL, bukan dilewati.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import mysql from 'mysql2/promise'
import PizZip from 'pizzip'
import {
  putuskanLaporan, tahunBekuSebelum, kunciHilang, tahunDisalin, teksTentang, ringkasKirimLaporan, MODUL_TERSEDIA, MODUL_MANUAL, MODUL_LAPORAN, JEDA_DIAM_LAPORAN_MS,
  type BerkasLaporan, type StatusLaporan,
} from '../lib/shared/laporan-drive'

let lulus = 0
const gagal: string[] = []
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`) }
  else { gagal.push(nama); console.log(`FAIL  ${nama}${ket ? ' — ' + ket : ''}`) }
}
const sumber = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const tanpaKomentar = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1')

// ─── A. Aturan murni ─────────────────────────────────────────────────────────
console.log('A. Aturan murni')
const b = (o: Partial<BerkasLaporan> = {}): BerkasLaporan => ({ kunci: 'blud:2026:dpa', modul: 'blud', jalur: [], nama: 'DPA BLUD 2026.xlsx', jenis: 'xlsx', jejak: 'J2', tahun: 2026, ...o })
const st = (o: Partial<StatusLaporan> = {}): StatusLaporan => ({ kunci: 'blud:2026:dpa', modul: 'blud', nama: 'DPA BLUD 2026.xlsx', file_id: 'F1', jejak: 'J1', jejak_menunggu: 'J1', berubah_ms: 0, sidik: 'S', dihapus_pada: null, ...o })
const T0 = 10_000_000
ok('A1 belum pernah tercatat → tunda & catat (jeda diam mulai)', JSON.stringify(putuskanLaporan(undefined, b(), T0, 2026)) === '{"aksi":"tunda","catat":true}')
ok('A2 jejak & nama sama dengan kiriman terakhir → lewati', putuskanLaporan(st({ jejak: 'J2' }), b(), T0, 2026).aksi === 'lewati')
ok('A2b "belum bisa disusun" (tanpa berkas, jejak dicatat) → lewati sampai datanya berubah', putuskanLaporan(st({ file_id: null, jejak: 'J2' }), b(), T0, 2026, true).aksi === 'lewati'
  && putuskanLaporan(st({ file_id: null, jejak: 'J1' }), b(), T0, 2026, true).aksi === 'kirim')
ok('A3 nama berubah (jejak sama) → tidak dilewati', putuskanLaporan(st({ jejak: 'J2', jejak_menunggu: 'J2', berubah_ms: 0 }), b({ nama: 'Baru.xlsx' }), T0, 2026).aksi === 'kirim')
ok('A4 jejak baru terlihat → tunda & catat', JSON.stringify(putuskanLaporan(st(), b(), T0, 2026)) === '{"aksi":"tunda","catat":true}')
ok('A5 jejak menunggu sama, belum diam 2 menit → tunda tanpa catat',
  JSON.stringify(putuskanLaporan(st({ jejak_menunggu: 'J2', berubah_ms: T0 - JEDA_DIAM_LAPORAN_MS + 1 }), b(), T0, 2026)) === '{"aksi":"tunda","catat":false}')
ok('A6 sudah diam 2 menit → kirim', putuskanLaporan(st({ jejak_menunggu: 'J2', berubah_ms: T0 - JEDA_DIAM_LAPORAN_MS }), b(), T0, 2026).aksi === 'kirim')
ok('A7 paksa (Kirim sekarang) melompati jeda, TIDAK melompati jejak sama', putuskanLaporan(st(), b(), T0, 2026, true).aksi === 'kirim'
  && putuskanLaporan(st({ jejak: 'J2' }), b(), T0, 2026, true).aksi === 'lewati')
ok('A8 tahun lalu yang sudah terkirim → lewati walau berubah & dipaksa (keputusan pemilik butir 2)',
  putuskanLaporan(st(), b({ tahun: 2025 }), T0, 2026, true).aksi === 'lewati')
ok('A9 tahun lalu yang BELUM pernah terkirim → tetap dikirim sekali', putuskanLaporan(st({ file_id: null }), b({ tahun: 2025 }), T0, 2026, true).aksi === 'kirim')
ok('A9b tahun beku: s.d. 31 Maret tahun lalu masih diperbarui, 1 April beku',
  tahunBekuSebelum('2027-01-01') === 2026 && tahunBekuSebelum('2027-03-31') === 2026 && tahunBekuSebelum('2027-04-01') === 2027
  && tahunBekuSebelum('2026-12-31') === 2026 && putuskanLaporan(st(), b({ tahun: 2026 }), T0, tahunBekuSebelum('2027-02-10'), true).aksi === 'kirim'
  && putuskanLaporan(st(), b({ tahun: 2026 }), T0, tahunBekuSebelum('2027-04-01'), true).aksi === 'lewati')
ok('A10 berkas yang dipindah ke _Dihapus lalu muncul lagi = berkas baru', putuskanLaporan(st({ jejak: 'J2', dihapus_pada: '2026-01-01 00:00:00' }), b(), T0, 2026, true).aksi === 'kirim')
ok('A11 tahun disalin: 2020 s.d. tahun depan — kotak pasir uji 2060+ tidak pernah ikut',
  tahunDisalin(2020, 2026) && tahunDisalin(2027, 2026) && !tahunDisalin(2028, 2026) && !tahunDisalin(2019, 2026) && !tahunDisalin(2099, 2026))
const hilang = kunciHilang([st({ kunci: 'a' }), st({ kunci: 'b' }), st({ kunci: 'c', file_id: null }), st({ kunci: 'd', dihapus_pada: 'x' }), st({ kunci: 'e', modul: 'iki' })], 'blud', new Set(['a']))
ok('A12 catatan hilang = modul sama, sudah terkirim, belum dipindah, tidak ditawarkan lagi', hilang.map(h => h.kunci).join() === 'b')
ok('A13 lembar "Tentang berkas ini" tanpa jam (sidik stabil) dan tanpa teks pemicu pembaca impor DPA/IKI',
  teksTentang('blud', 'catatan').every(t => !/\d{1,2}[:.]\d{2}|KODE REKENING|FORM INDIKATOR/i.test(t)) && teksTentang('blud', 'catatan').at(-1) === 'catatan')
ok('A14 kalimat audit menyebut terkirim/dipindah/tertimpa/gagal', /2 terkirim.*1 dipindah.*1 sempat disunting.*1 gagal/.test(ringkasKirimLaporan({ dikirim: ['x', 'y'], dipindah: ['z'], luar: ['l'], galat: ['g'], sisa: false }, 'cron')))
const AT = await import('../lib/lkjip/arsip-teks')
const arsip = (laporan: unknown) => ({ diatur: true, word: 'w', pdf: 'p', pdfAlasan: null, hurufHilang: null, laporan } as Parameters<typeof AT.ringkasArsip>[0])
ok('A16 LKJIP: kalimat toast/audit menyebut salinan terkini / FINAL / gagal; gagal = nada peringatan',
  /salinan terkini di folder LKJIP Drive diperbarui/.test(AT.ringkasArsip(arsip({ terkini: true, final: false, finalPdf: false, terkiniSama: false, galat: null })))
  && /salinan FINAL \(Word \+ PDF\)/.test(AT.ringkasArsip(arsip({ terkini: true, final: true, finalPdf: true, terkiniSama: false, galat: null })))
  && /salinan FINAL \(Word, tanpa PDF\)/.test(AT.ringkasArsip(arsip({ terkini: true, final: true, finalPdf: false, terkiniSama: false, galat: null })))
  && /sudah sama/.test(AT.ringkasArsip(arsip({ terkini: false, final: false, finalPdf: false, terkiniSama: true, galat: null })))
  && !AT.arsipLengkap(arsip({ terkini: false, final: false, finalPdf: false, terkiniSama: false, galat: 'x' })) && AT.arsipLengkap(arsip(null)))
ok('A15 modul tersedia = BLUD, E-Anggaran, Rencana Aksi, PK, IKI, Usulan (cron); LKJIP manual lewat tombol', [...MODUL_TERSEDIA].sort().join() === 'blud,iki,kinerja,pk,renaksi,usulan' && MODUL_LAPORAN.length === 7 && [...MODUL_MANUAL].join() === 'lkjip')

// ─── B. Sidik isi & lembar keterangan ────────────────────────────────────────
console.log('\nB. Sidik isi berkas & lembar keterangan')
const LD = await import('../lib/data/laporan-drive')
ok('B0b versi penyusun ikut jejak modul yang berversi saja (bentuk berkas berubah → disusun ulang sekali)',
  LD.jejakBerversi('j', 'kinerja') === 'j#p2' && LD.jejakBerversi('j', 'blud') === 'j' && LD.jejakBerversi('j', 'iki') === 'j')
ok('B0 jejak & nama muat di kolom drive_laporan: jejak > 64 diringkas md5, nama > 255 dipotong dengan ekstensi tetap',
  LD.jejakAman('a'.repeat(64)) === 'a'.repeat(64) && LD.jejakAman('a'.repeat(65)).length === 32
  && LD.namaAman('x'.repeat(255)) === 'x'.repeat(255) && LD.namaAman(`${'x'.repeat(260)}.docx`).length === 255 && LD.namaAman(`${'x'.repeat(260)}.docx`).endsWith('.docx'))
const { buatWorkbookDpa } = await import('../lib/blud/export/dpa-dokumen')
const baris = (uraian: string) => ([
  { row_id: 'r1', parent_id: null, tipe_baris: 'MASTER', kode_rekening: '5.2', uraian: 'BELANJA MODAL', vol: null, satuan: null, harga: null, jumlah: 10_000_000, urutan: 1, anggaran_key: 'k1' },
  { row_id: 'r2', parent_id: 'r1', tipe_baris: 'CHILD', kode_rekening: '5.2.0.2.9.9.05.01.0004.0001', uraian, vol: 2, satuan: 'Unit', harga: 5_000_000, jumlah: 10_000_000, urutan: 2, anggaran_key: 'k2' },
]) as unknown as Parameters<typeof buatWorkbookDpa>[0]['rows']
const tulisDpa = async (uraian: string, tentang = true) => {
  const wb = await buatWorkbookDpa({ tahun: 2060, versi: '2060-01-05', rows: baris(uraian), direktur: null, perubahanKe: null, simpananKe: 3 })
  return tentang ? LD.bufferIsi({ wb }, 'blud') : Buffer.from(await wb.xlsx.writeBuffer() as ArrayBuffer)
}
const b1 = await tulisDpa('Lemari arsip')
await new Promise(r => setTimeout(r, 1100))
const b2 = await tulisDpa('Lemari arsip')
ok('B1 disusun dua kali (cap waktu beda) → sidik SAMA', LD.sidikIsiBerkas(b1) === LD.sidikIsiBerkas(b2)
  && createHash('sha256').update(new PizZip(b1).files['docProps/core.xml'].asText()).digest('hex') !== createHash('sha256').update(new PizZip(b2).files['docProps/core.xml'].asText()).digest('hex') || LD.sidikIsiBerkas(b1) === LD.sidikIsiBerkas(b2))
ok('B2 isi berubah satu sel → sidik BEDA', LD.sidikIsiBerkas(b1) !== LD.sidikIsiBerkas(await tulisDpa('Lemari besi')))
const ExcelJS = (await import('exceljs')).default
const wbB = new ExcelJS.Workbook(); await wbB.xlsx.load(b1 as unknown as ArrayBuffer)
ok('B3 lembar "Tentang berkas ini" PALING BELAKANG, lembar pertama tetap dokumennya', wbB.worksheets.at(-1)?.name === 'Tentang berkas ini' && wbB.worksheets[0].name !== 'Tentang berkas ini')
const { bacaGridDpa } = await import('../lib/blud/import-dpa-grid')
const { bacaDpaDariGrid } = await import('../lib/blud/import-dpa')
const bacaDpa = async (buf: Buffer) => { const h = bacaDpaDariGrid(await bacaGridDpa(buf)); return { lembar: h.namaLembar, baris: h.baris.map(x => [x.uraian, x.jumlahHitung]), total: h.totalHitung } }
const dpaTanpa = await bacaDpa(await tulisDpa('Lemari arsip', false))
const dpaDengan = await bacaDpa(b1)
ok('B4 impor-balik DPA tetap membaca berkas Drive (lembar keterangan tidak mengganggu)', JSON.stringify(dpaDengan) === JSON.stringify(dpaTanpa) && dpaDengan.baris.length === 2,
  JSON.stringify(dpaDengan))

// ─── C. Pagar statis ─────────────────────────────────────────────────────────
console.log('\nC. Pagar statis')
const pBlud = tanpaKomentar(sumber('lib/data/laporan-drive-blud.ts'))
ok('C1 BLUD memakai penyusun tombol Unduh yang sama (L78)', /buatWorkbookDpa\(/.test(pBlud) && /buatWorkbookDpaPerubahan\(/.test(pBlud) && /buatWorkbookPergeseran\(/.test(pBlud) && /susunWorkbookSpj\(/.test(pBlud)
  && /return \(await susunWorkbookSpj\(tahun, bulan\)\)\.xlsx\.writeBuffer\(\)/.test(sumber('lib/blud/export/spj-excel.ts')))
ok('C2 IKI = getDokumen → buildIkiWorkbook, sama dengan unduh/zip', /buildIkiWorkbook\(doc, doc\.tahun\)/.test(sumber('lib/data/laporan-drive-iki.ts'))
  && /const wb = await buildIkiWorkbook\(doc, tahun\);\s*await downloadWorkbook/.test(sumber('lib/iki/export-excel.ts')))
ok('C1b Rekap PJ & Realisasi per PJ: aturan & penyusun yang SAMA dengan layar Cetak / Realisasi / route pagu',
  /buatWorkbookRekapPj\(\{ tahun, versi, sumber, rows, direktur: ttd, konteks \}\)/.test(pBlud) && /versiSebelumnya\(riwayat\.map\(h => h\.versi_tanggal\), versi\)/.test(pBlud) && /acuanPergeseranPj\(/.test(pBlud) && /getLabelPjDipakaiPk\(/.test(pBlud)
  && /argEksporPj\(tahun, bln, data, pagu_sumber, di_luar_pagu\)/.test(pBlud) && /bacaPaguRealisasi\(tahun, bln\)/.test(pBlud)
  && /versiSebelumnya\(history\.map\(h => h\.versi\), versiDicetak\)/.test(tanpaKomentar(sumber('app/(dashboard)/blud/cetak/cetak-client.tsx')))
  && /acuanPergeseranPj\(menu, rows\)/.test(tanpaKomentar(sumber('app/(dashboard)/blud/cetak/cetak-client.tsx')))
  && /const arg = m\.argEksporPj\(tahun, bulan, rows, sumber, diLuar, rekapPj\)/.test(tanpaKomentar(sumber('app/(dashboard)/blud/realisasi/realisasi-client.tsx')))
  && /await bacaPaguRealisasi\(tahun, bulan\)/.test(tanpaKomentar(sumber('app/api/blud/realisasi/pagu/route.ts'))))
const RP = await import('../lib/blud/rekap-pj')
const LB = await import('../lib/data/laporan-drive-blud')
ok('C1d Realisasi per PJ: tahun berjalan s.d. bulan ini, tahun lalu s.d. Desember, tahun depan tidak ada',
  LB.bulanRealisasi(2026, 2026, 5) === 5 && LB.bulanRealisasi(2025, 2026, 5) === 12 && LB.bulanRealisasi(2027, 2026, 5) === null)
ok('C1c versi sebelumnya = terakhir yang lebih lama; acuan Pergeseran dari baris pertama, DPA tanpa acuan',
  RP.versiSebelumnya(['2026-03-31', '2026-01-31', '2026-05-31', '2026-02-28'], '2026-05-31') === '2026-03-31' && RP.versiSebelumnya(['2026-05-31'], '2026-05-31') === undefined
  && RP.acuanPergeseranPj('pergeseran', [{ dpa_versi_tanggal: '2026-01-05' }]) === '2026-01-05' && RP.acuanPergeseranPj('dpa', [{ dpa_versi_tanggal: '2026-01-05' }]) === undefined)
const avs = tanpaKomentar(sumber('lib/lkjip/arsip-versi.ts'))
ok('C3b LKJIP: salinan memakai Word/PDF arsip versi (tanpa merakit ulang); Finalisasi = final, Simpan Versi = terkini; unggah lewat jalur cron',
  /hasil\.laporan = await salinLaporanLkjip\(dokumenId, final, docx\.buffer, pdf\)/.test(avs) && (avs.match(/generateLkjipDocx\(/g) ?? []).length === 1
  && /arsipkanDanCatat\(req, g\.session, id, versi(?:Final)?, true\)/.test(sumber('app/api/lkjip/[id]/finalize/route.ts'))
  && /arsipkanDanCatat\(req, g\.session, id, saved\)/.test(sumber('app/api/lkjip/[id]/versi/route.ts'))
  && /tulisBerkasLaporan\(\{/.test(sumber('lib/data/laporan-drive-lkjip.ts')) && /await tulisBerkasLaporan\(\{/.test(sumber('lib/data/laporan-drive.ts'))
  && /MODUL_MANUAL\.has\(b\.modul\)/.test(sumber('app/api/admin/drive/route.ts')))
ok('C3 PK hanya FINAL + Word tersimpan', /status = 'FINAL' AND generated_file IS NOT NULL/.test(sumber('lib/data/laporan-drive-pk.ts')))
const penyedia = tanpaKomentar(sumber('lib/data/laporan-drive.ts'))
ok('C4 setiap modul tersedia punya penyedia terdaftar', [...MODUL_TERSEDIA].every(m => new RegExp(`\\b${m}: penyedia`).test(penyedia)))
ok('C5 tidak pernah menghapus berkas Drive (pindah ke _Dihapus)', !/files\.delete|trashed:\s*true/.test(penyedia) && /pindahkanDrive\(s\.file_id!, f\)/.test(penyedia))
const cron = sumber('app/api/cron/drive-laporan/route.ts'), admin = sumber('app/api/admin/drive/route.ts')
ok('C6 cron ber-CRON_SECRET; Admin SUPER_ADMIN + audit DRIVE_LAPORAN_ATUR', /verifyCronSecret\(/.test(cron) && /role === 'SUPER_ADMIN'/.test(admin) && /eventType: 'DRIVE_LAPORAN_ATUR'/.test(admin))
ok('C7 jalur Simpan modul TIDAK menyentuh mesin laporan (L84)', !['app/api/blud/dpa/route.ts', 'app/api/blud/pergeseran/route.ts', 'app/api/iki/[id]/route.ts', 'lib/data/pk.ts', 'lib/blud/data.ts']
  .some(f => /laporan-drive/.test(sumber(f))))
ok('C8 tujuan "08 Laporan Modul" hanya lewat folder induk', sumber('lib/services/drive-tujuan.ts').includes("laporan_modul: '08 Laporan Modul'")
  && sumber('lib/services/drive-tujuan.ts').includes('laporan_modul: { khusus: null, cadanganUmum: false }'))
ok('C9 tabel drive_laporan di skema = migrasi', (() => {
  const ambil = (s: string) => s.slice(s.indexOf('CREATE TABLE IF NOT EXISTS drive_laporan'), s.indexOf(';', s.indexOf('CREATE TABLE IF NOT EXISTS drive_laporan')))
  return ambil(sumber('docs/schema-mysql.sql')) === ambil(sumber('docs/migrations/migration-drive-laporan.sql'))
})())

// ─── D. MySQL + Drive tiruan ─────────────────────────────────────────────────
console.log('\nD. MySQL sungguhan + Drive tiruan')
let c: mysql.Connection | null = null
try {
  c = await mysql.createConnection({ allowPublicKeyRetrieval: true, host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT || 3306), user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE })
} catch (e) { ok(`D0 MySQL bisa dihubungi (${(e as { code?: string }).code ?? e})`, false) }
if (c) {
  const k = c
  const T = 2060
  const CFG = ['drive_root', 'drive_subfolder_otomatis', 'drive_laporan_modul']
  const [simpanan] = await k.query('SELECT `key`, value FROM app_config WHERE `key` IN (?)', [CFG]) as [Array<{ key: string; value: string }>, unknown]
  const [[kunciAda]] = await k.query("SELECT COUNT(*) AS n FROM blud_locks WHERE entity = 'drive_laporan' AND key_id = 'kirim'") as [Array<{ n: number }>, unknown]
  const [folderAwal] = await k.query('SELECT kunci FROM drive_folder_catatan') as [Array<{ kunci: string }>, unknown]
  const ids: Record<string, number> = {}
  const bersih = async () => {
    await k.query('DELETE FROM dpa_blud WHERE tahun_anggaran = ?', [T])
    await k.query("DELETE FROM dpa_blud WHERE tahun_anggaran = ? AND row_id LIKE 'UJILD%'", [T - 1])
    await k.query('DELETE FROM blud_pejabat WHERE tahun_anggaran = ?', [T])
    await k.query("DELETE FROM iki_dokumen WHERE nama LIKE 'UJILD%'")
    await k.query("DELETE FROM pk_dokumen WHERE nama_pertama LIKE 'UJILD%'")
    await k.query("DELETE FROM drive_laporan WHERE kunci LIKE 'lkjip:%' AND nama LIKE 'UJILD%'")
    await k.query("DELETE FROM lkjip_versi WHERE dokumen_id IN (SELECT id FROM lkjip_dokumen WHERE judul LIKE 'UJILD%')")
    await k.query("DELETE FROM lkjip_dokumen WHERE judul LIKE 'UJILD%'")
    await k.query("DELETE FROM drive_laporan WHERE kunci LIKE 'blud:2060:%' OR kunci LIKE 'kinerja:2060:%' OR kunci = 'usulan:2060' OR nama LIKE '%UJILD%'")
    await k.query("DELETE FROM usulan_headers WHERE no_usulan LIKE 'UJILD%'")
    await k.query('DELETE FROM rencana_aksi WHERE tahun = ?', [T])
    await k.query('DELETE FROM kinerja_master WHERE tahun = ?', [String(T)])
    await k.query('DELETE FROM renaksi_pagu_perubahan WHERE tahun = ?', [T])
    await k.query("DELETE FROM drive_laporan WHERE kunci LIKE 'renaksi:2060:%'")
    for (const t of ['kinerja_realisasi_foto_baris', 'kinerja_realisasi_foto', 'kinerja_realisasi', 'kinerja_ssk']) await k.query(`DELETE FROM ${t} WHERE tahun = ?`, [String(T)])
    await k.query("DELETE FROM kinerja_kelompok_belanja WHERE nama LIKE 'UJILD%'")
    await k.query("DELETE FROM drive_arsip WHERE file_id LIKE 'UJILD%'")
    await k.query('DELETE FROM drive_folder_catatan WHERE kunci NOT IN (?)', [folderAwal.length ? folderAwal.map(f => f.kunci) : ['-']])
    await k.query('DELETE FROM app_config WHERE `key` IN (?)', [CFG])
  }
  await bersih()
  for (const kr of ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'GOOGLE_OAUTH_REFRESH_TOKEN']) process.env[kr] = process.env[kr] || 'x'

  // Drive tiruan: berkas dengan isi + md5, folder, satu induk.
  type Berkas = { name: string; parent: string; jenis: 'folder' | 'berkas'; isi?: Buffer; md5?: string; olehKami: boolean }
  const drive = new Map<string, Berkas>()
  let urut = 0, buat = 0, timpa = 0
  const galat404 = () => Object.assign(new Error('File not found'), { code: 404 })
  const baca = async (s: NodeJS.ReadableStream) => { const p: Buffer[] = []; for await (const x of s) p.push(Buffer.from(x as Buffer)); return Buffer.concat(p) }
  const md5 = (b: Buffer) => createHash('md5').update(b).digest('hex')
  const { google } = await import('googleapis')
  const asli = google.drive
  ;(google as unknown as { drive: unknown }).drive = () => ({
    files: {
      list: async (o: { q: string }) => {
        const nama = /name = '(.+?)'/.exec(o.q)?.[1], induk = /'(.+?)' in parents/.exec(o.q)?.[1]
        // `mimeType != folder` = pencarian BERKAS (berkas yatim), selain itu pencarian folder.
        const jenis = o.q.includes('mimeType != ') ? 'berkas' : 'folder'
        return { data: { files: [...drive].filter(([, f]) => f.jenis === jenis && f.name === nama && f.parent === induk).map(([id, f]) => ({ id, name: f.name })) } }
      },
      create: async (o: { requestBody: { name: string; mimeType?: string; parents?: string[] }; media?: { body: NodeJS.ReadableStream } }) => {
        const id = `UJILD${String(++urut).padStart(8, '0')}`
        const isi = o.media ? await baca(o.media.body) : undefined
        drive.set(id, { name: o.requestBody.name, parent: o.requestBody.parents?.[0] ?? '', jenis: o.requestBody.mimeType === 'application/vnd.google-apps.folder' ? 'folder' : 'berkas', isi, md5: isi ? md5(isi) : undefined, olehKami: true })
        if (isi) buat++
        return { data: { id, name: o.requestBody.name, size: isi?.length ?? null, md5Checksum: isi ? md5(isi) : null, headRevisionId: `r${urut}`, modifiedTime: new Date().toISOString() } }
      },
      get: async (o: { fileId: string }) => {
        const f = drive.get(o.fileId); if (!f) throw galat404()
        return { data: { parents: [f.parent], trashed: false, md5Checksum: f.md5 ?? null, headRevisionId: 'r', modifiedTime: new Date().toISOString(), lastModifyingUser: { displayName: f.olehKami ? 'PRIMA' : 'Rekan Kantor', me: f.olehKami } } }
      },
      update: async (o: { fileId: string; addParents?: string; requestBody?: { name?: string }; media?: { body: NodeJS.ReadableStream } }) => {
        const f = drive.get(o.fileId); if (!f) throw galat404()
        if (o.addParents) f.parent = o.addParents
        if (o.requestBody?.name) f.name = o.requestBody.name
        if (o.media) { f.isi = await baca(o.media.body); f.md5 = md5(f.isi); f.olehKami = true; timpa++ }
        return { data: { id: o.fileId, size: f.isi?.length ?? null, trashed: false, parents: [f.parent], md5Checksum: f.md5 ?? null, headRevisionId: 'r', modifiedTime: new Date().toISOString() } }
      },
    },
  })
  const Tj = await import('../lib/services/drive-tujuan')
  const jalan = (id: string): string => { const out: string[] = []; let x = drive.get(id); while (x) { out.unshift(x.name); x = drive.get(x.parent) } return out.join('/') }
  const baris = async (kunci: string) => ((await k.query('SELECT * FROM drive_laporan WHERE kunci = ?', [kunci])) as [Array<Record<string, unknown>>, unknown])[0][0]
  try {
    await Tj.aturFolderInduk('UJILDINDUK000001')
    drive.set('UJILDINDUK000001', { name: 'PRIMA', parent: '', jenis: 'folder', olehKami: false })
    // Data kotak pasir: DPA 2060 (2 baris), IKI lengkap + IKI tanpa RHK, PK FINAL berkas Word.
    await k.query(`INSERT INTO dpa_blud (tahun_anggaran, versi_tanggal, kode_rekening, uraian, vol, satuan, harga, jumlah, tipe_baris, row_id, anggaran_key, parent_id, urutan) VALUES
      (?, '2060-01-05', '5.2', 'BELANJA MODAL', NULL, NULL, NULL, 10000000, 'MASTER', 'UJILDr1', 'UJILDk1', NULL, 1),
      (?, '2060-01-05', '5.2.0.2.9.9.05.01.0004.0001', 'UJILD Lemari arsip', 2, 'Unit', 5000000, 10000000, 'CHILD', 'UJILDr2', 'UJILDk2', 'UJILDr1', 2)`, [T, T])
    await k.query("UPDATE dpa_blud SET penanggung_jawab = 'Kabid Uji' WHERE tahun_anggaran = ? AND row_id = 'UJILDr1'", [T])
    // Tahun lalu berisi: jejak Rekap PJ = jejak tahun ini + jejak tahun lalu (65 huruf > kolom 64) — uji server 2026-12-02.
    await k.query(`INSERT INTO dpa_blud (tahun_anggaran, versi_tanggal, kode_rekening, uraian, vol, satuan, harga, jumlah, tipe_baris, row_id, anggaran_key, parent_id, urutan)
      VALUES (?, '2059-01-05', '5.2', 'BELANJA MODAL', NULL, NULL, NULL, 5000000, 'MASTER', 'UJILDr0', 'UJILDk0', NULL, 1)`, [T - 1])
    const [i1] = await k.query("INSERT INTO iki_dokumen (tahun, varian, jenis, nama, nip, jabatan) VALUES ('2060', 'STANDAR', 'MURNI', 'UJILD Satu', '1990', 'Kepala Uji')") as [{ insertId: number }, unknown]
    const [r1] = await k.query("INSERT INTO iki_rhk (dokumen_id, no_urut, rhk_intervensi, rhk, indikator, target_tahunan) VALUES (?, 1, 'RHK atasan', 'RHK uji', 'Indikator uji', '100')", [i1.insertId]) as [{ insertId: number }, unknown]
    await k.query('INSERT INTO iki_rhk_triwulan (rhk_id, triwulan, target_tw) VALUES (?,1,25),(?,2,50),(?,3,75),(?,4,100)', [r1.insertId, r1.insertId, r1.insertId, r1.insertId])
    const [i2] = await k.query("INSERT INTO iki_dokumen (tahun, varian, jenis, nama, nip, jabatan) VALUES ('2060', 'STANDAR', 'PERUBAHAN', 'UJILD Dua', '1991', 'Kasie Uji')") as [{ insertId: number }, unknown]
    const zip = new PizZip(); zip.file('word/document.xml', '<w:document>UJILD PK</w:document>'); zip.file('[Content_Types].xml', '<Types/>')
    const docx = zip.generate({ type: 'nodebuffer' })
    const [p1] = await k.query(`INSERT INTO pk_dokumen (tahun, tanggal_dokumen, jenis_pk, unit_pertama, nama_pertama, jabatan_pertama, unit_kedua, nama_kedua, jabatan_kedua, status, generated_file, generated_filesize, generated_at)
      VALUES ('2060', '2060-01-10', 'MURNI', 'Bidang Uji', 'UJILD Pejabat', 'Kabid', 'RS', 'Direktur', 'Direktur', 'FINAL', ?, ?, NOW())`, [docx, docx.length]) as [{ insertId: number }, unknown]
    ids.i1 = i1.insertId; ids.i2 = i2.insertId; ids.p1 = p1.insertId
    const milikUji = (kunci: string) => kunci.startsWith('blud:2060:') || kunci.startsWith('kinerja:2060:') || kunci === 'usulan:2060' || kunci.startsWith('renaksi:2060:') || [`iki:${ids.i1}`, `iki:${ids.i2}`, `iki:${ids.i3}`, `pk:${ids.p1}`].includes(kunci)
    const detik = () => new Promise(r => setTimeout(r, 1100)) // updated_at berbutir detik
    const kirim = (paksa: boolean, tahunIni = T) => LD.kirimLaporanModul(paksa, { tahunIni, saringKunci: milikUji })

    ok('D1 semua modul mati → tidak ada yang dikirim', (await kirim(true)).status === 'mati')
    for (const m of ['blud', 'iki', 'pk'] as const) await LD.aturModul(m, true)
    const h1 = await kirim(false)
    ok('D2 putaran pertama: semua tertunda (jeda diam 2 menit), nol unggahan', h1.status === 'selesai' && h1.dikirim.length === 0 && buat === 0
      && !!(await baris('blud:2060:dpa'))?.jejak_menunggu, JSON.stringify(h1))
    const h2 = await kirim(true)
    const rDpa = await baris('blud:2060:dpa'), rIki = await baris(`iki:${ids.i1}`), rPk = await baris(`pk:${ids.p1}`), rIki2 = await baris(`iki:${ids.i2}`)
    ok('D3 Kirim sekarang: DPA, IKI, PK terunggah ke susunan folder modul/tahun',
      jalan(String(rDpa?.file_id)) === 'PRIMA/08 Laporan Modul/BLUD/2060/DPA BLUD 2060.xlsx'
      && jalan(String(rIki?.file_id)) === 'PRIMA/08 Laporan Modul/IKI/2060/Murni/Kepala Uji - UJILD Satu.xlsx'
      && jalan(String(rPk?.file_id)) === 'PRIMA/08 Laporan Modul/Perjanjian Kinerja/2060/Murni/Bidang Uji - UJILD Pejabat (2060-01-10).docx',
      [rDpa?.file_id, rIki?.file_id, rPk?.file_id].map(x => jalan(String(x))).join(' | '))
    ok('D4 PK = Word FINAL tersimpan apa adanya', Buffer.compare(drive.get(String(rPk?.file_id))!.isi!, docx) === 0)
    ok('D5 IKI tanpa RHK: tidak diunggah, galat disebut, tidak dicoba lagi sampai berubah', !rIki2?.file_id && /belum bisa dicetak/.test(String(rIki2?.galat)) && rIki2?.jejak === rIki2?.jejak_menunggu
      && h2.status === 'selesai' && h2.dikirim.length === 5, h2.status === 'selesai' ? h2.dikirim.join(' | ') : h2.status)
    const rRekap = await baris('blud:2060:rekap-pj-dpa'), rReal = await baris('blud:2060:realisasi-pj')
    ok('D5a semua jejak muat di kolom (≤ 64) — Rekap PJ ber-tahun-lalu tercatat tanpa galat',
      (await LB.penyediaBlud.daftar(T)).some(x => x.jejak.length > 64) && h2.status === 'selesai' && !h2.galat.some(g => /jejak|Rekap PJ/.test(g))
      && String(rRekap?.jejak ?? '').length <= 64 && !!rRekap?.file_id, JSON.stringify(h2.status === 'selesai' ? h2.galat : h2))
    ok('D5b Rekap PJ DPA & Realisasi per PJ ikut ke BLUD/2060',
      jalan(String(rRekap?.file_id)) === 'PRIMA/08 Laporan Modul/BLUD/2060/Rekap PJ DPA BLUD 2060.xlsx'
      && jalan(String(rReal?.file_id)) === 'PRIMA/08 Laporan Modul/BLUD/2060/Realisasi per PJ BLUD 2060.xlsx' && rReal?.jejak !== rRekap?.jejak)
    const daftarBlud = await LB.penyediaBlud.daftar(T)
    const bDpa = daftarBlud.find(x => x.kunci === 'blud:2060:dpa'), bReal = daftarBlud.find(x => x.kunci === 'blud:2060:realisasi-pj')
    ok('D5d bulan "s.d." ikut jejak Realisasi per PJ (awal bulan baru = berkas diperbarui walau data tetap)',
      !!bReal?.param && bReal.jejak === `${bDpa?.jejak}:${bReal.param}`, `${bReal?.jejak} vs ${bDpa?.jejak}`)
    const jejakRekap = async () => (await LB.penyediaBlud.daftar(T)).find(x => x.kunci === 'blud:2060:rekap-pj-dpa')?.jejak
    const jRekap1 = await jejakRekap()
    await k.query("INSERT INTO pk_unit_kerja (nama_unit, level) VALUES ('UJILD Label PK', 'subkegiatan')")
    const jRekap2 = await jejakRekap()
    await k.query("DELETE FROM pk_unit_kerja WHERE nama_unit = 'UJILD Label PK'")
    ok('D5e label PJ Form PK ikut jejak Rekap PJ (ganti label saja = berkas diperbarui); DPA tidak terpengaruh',
      !!jRekap1 && jRekap1 !== jRekap2 && jRekap1 === (await jejakRekap()) && bDpa?.jejak === (await LB.penyediaBlud.daftar(T)).find(x => x.kunci === 'blud:2060:dpa')?.jejak)
    const wbRekap = new ExcelJS.Workbook(); await wbRekap.xlsx.load(drive.get(String(rRekap?.file_id))!.isi! as unknown as ArrayBuffer)
    const teksRekap = wbRekap.worksheets[0].getSheetValues().flat().map(v => String(v ?? '')).join(' ')
    ok('D5c isi Rekap PJ = penyusun Unduh Cetak (kelompok Kabid Uji, Rp 10.000.000)', /Kabid Uji/.test(teksRekap) && /10000000/.test(teksRekap), teksRekap.slice(0, 200))
    const dpaDrive = await bacaDpa(drive.get(String(rDpa?.file_id))!.isi!)
    ok('D6 berkas DPA di Drive bisa diimpor balik (baris & total terbaca)', dpaDrive.baris.length === 2 && dpaDrive.total === 10_000_000, JSON.stringify(dpaDrive))

    let sebelum = buat + timpa
    const h3 = await kirim(true)
    ok('D7 tanpa perubahan: nol unggahan (jejak sama → tidak disusun)', h3.status === 'selesai' && h3.dikirim.length === 0 && buat + timpa === sebelum)
    // Dokumen setengah jadi yang berganti nama: dicatat sekali, putaran berikutnya TIDAK menyusunnya ulang (dulu tiap putaran + audit).
    await k.query("UPDATE iki_dokumen SET jabatan = 'Kasie Uji Ubah' WHERE id = ?", [ids.i2])
    const h3a = await kirim(true), h3b = await kirim(true)
    ok('D7b "belum bisa disusun" lalu berganti nama → disebut sekali, tidak diulang tiap putaran',
      h3a.status === 'selesai' && h3a.galat.some(g => /Kasie Uji Ubah/.test(g)) && h3b.status === 'selesai' && !h3b.galat.some(g => /Kasie Uji Ubah/.test(g))
      && /Kasie Uji Ubah/.test(String((await baris(`iki:${ids.i2}`))?.nama)), JSON.stringify([h3a, h3b]))
    // Sudah terkirim, lalu jadi setengah jadi DAN berganti nama → berkas Drive ikut berganti nama (nama DB = nama Drive).
    const [i3] = await k.query("INSERT INTO iki_dokumen (tahun, varian, jenis, nama, nip, jabatan) VALUES ('2060', 'STANDAR', 'MURNI', 'UJILD Tiga', '1992', 'Staf Uji')") as [{ insertId: number }, unknown]
    ids.i3 = i3.insertId
    const [r3] = await k.query("INSERT INTO iki_rhk (dokumen_id, no_urut, rhk_intervensi, rhk, indikator, target_tahunan) VALUES (?, 1, 'RHK atasan', 'RHK tiga', 'Indikator tiga', '100')", [i3.insertId]) as [{ insertId: number }, unknown]
    await k.query('INSERT INTO iki_rhk_triwulan (rhk_id, triwulan, target_tw) VALUES (?,1,25),(?,2,50),(?,3,75),(?,4,100)', [r3.insertId, r3.insertId, r3.insertId, r3.insertId])
    await kirim(true)
    const fI3 = String((await baris(`iki:${ids.i3}`))?.file_id)
    await k.query('DELETE FROM iki_rhk WHERE dokumen_id = ?', [ids.i3])
    await k.query("UPDATE iki_dokumen SET jabatan = 'Staf Uji Ubah' WHERE id = ?", [ids.i3])
    await kirim(true)
    ok('D7c terkirim lalu setengah jadi + berganti nama → berkas Drive ikut berganti nama',
      jalan(fI3) === 'PRIMA/08 Laporan Modul/IKI/2060/Murni/Staf Uji Ubah - UJILD Tiga.xlsx' && (await baris(`iki:${ids.i3}`))?.nama === 'Staf Uji Ubah - UJILD Tiga.xlsx', jalan(fI3))
    sebelum = buat + timpa

    // Bendahara hanya tercetak di SPJ: jejak tahun BLUD bergeser, isi DPA/Rekap PJ/Realisasi tetap.
    await k.query("INSERT INTO blud_pejabat (tahun_anggaran, jabatan, nama) VALUES (?, 'BENDAHARA', 'UJILD Bendahara')", [T])
    const h4 = await kirim(true)
    ok('D8 jejak bergeser tapi isi sama → tidak diunggah, jejak dicatat', h4.status === 'selesai' && h4.dikirim.length === 0 && buat + timpa === sebelum
      && (await baris('blud:2060:dpa'))?.jejak !== rDpa?.jejak)

    // Rekan menyunting berkas di Drive, lalu DPA berubah di PRIMA → tetap ditimpa, dicatat.
    const fDpa = drive.get(String(rDpa?.file_id))!
    fDpa.isi = Buffer.concat([fDpa.isi!, Buffer.from('x')]); fDpa.md5 = md5(fDpa.isi); fDpa.olehKami = false
    await detik()
    await k.query("UPDATE dpa_blud SET uraian = 'UJILD Lemari besi' WHERE tahun_anggaran = ? AND row_id = 'UJILDr2'", [T])
    const h5 = await kirim(true)
    const rDpa2 = await baris('blud:2060:dpa')
    // Rekap PJ hanya memuat baris ber-PJ (induk) — uraian anak berubah, isinya tidak → TIDAK diunggah (saringan isi).
    ok('D9 isi berubah → berkas SAMA ditimpa (tautan tetap), suntingan Drive dicatat; Rekap PJ yang isinya tetap tidak diunggah',
      h5.status === 'selesai' && h5.dikirim.join() === 'BLUD: DPA BLUD 2060.xlsx,BLUD: Realisasi per PJ BLUD 2060.xlsx' && rDpa2?.file_id === rDpa?.file_id
      && !!rDpa2?.luar_pada && rDpa2?.luar_oleh === 'Rekan Kantor' && h5.luar.length === 1, JSON.stringify(h5))
    const s1 = await LD.statusLaporanModul()
    const sBlud = s1.modul.find(m => m.modul === 'blud')!
    ok('D10 status Admin: folder modul untuk dibagikan + catatan tertimpa', !!sBlud.folder_id && jalan(sBlud.folder_id!) === 'PRIMA/08 Laporan Modul/BLUD' && sBlud.luar.length === 1 && sBlud.nyala)
    // Disunting dengan akun Google yang SAMA dengan PRIMA (lastModifyingUser.me = true) → tetap suntingan luar.
    await k.query("UPDATE drive_laporan SET luar_pada = NULL, luar_oleh = NULL WHERE kunci = 'blud:2060:dpa'")
    fDpa.isi = Buffer.concat([fDpa.isi!, Buffer.from('y')]); fDpa.md5 = md5(fDpa.isi); fDpa.olehKami = true
    await detik()
    await k.query("UPDATE dpa_blud SET uraian = 'UJILD Lemari plastik' WHERE tahun_anggaran = ? AND row_id = 'UJILDr2'", [T])
    const h5b = await kirim(true)
    ok('D10b suntingan Drive oleh akun yang sama dengan PRIMA tetap tercatat (md5 yang menentukan)',
      h5b.status === 'selesai' && h5b.luar.length === 1 && !!(await baris('blud:2060:dpa'))?.luar_pada, JSON.stringify(h5b))

    // Berkas yatim (butir 4): catatan DPA hilang sesudah berkasnya terunggah (DB mati di sela unggah & catat).
    const fDpaLama = String((await baris('blud:2060:dpa'))?.file_id)
    await k.query("DELETE FROM drive_laporan WHERE kunci = 'blud:2060:dpa'")
    await detik()
    await k.query("UPDATE dpa_blud SET uraian = 'UJILD Lemari rotan' WHERE tahun_anggaran = ? AND row_id = 'UJILDr2'", [T])
    const buatYatim = buat
    const hY = await kirim(true)
    ok('D10c berkas yatim diambil kembali: tidak ada salinan kembar, catatannya menunjuk berkas lama',
      hY.status === 'selesai' && hY.dikirim.includes('BLUD: DPA BLUD 2060.xlsx') && buat === buatYatim
      && (await baris('blud:2060:dpa'))?.file_id === fDpaLama, JSON.stringify({ hY, buat: buat - buatYatim }))
    const folderDpa = drive.get(fDpaLama)!.parent
    const kembar = await LD.tulisBerkasLaporan({ kunci: 'blud:2060:ujikembar', modul: 'blud', nama: 'DPA BLUD 2060.xlsx', mimeType: 'x', buffer: Buffer.from('k'), sidik: 'k', jejak: 'k', folderId: folderDpa, lama: undefined })
    ok('D10d berkas senama yang sudah dicatat kunci LAIN tidak diambil (dua catatan tidak berbagi satu berkas)', kembar.fileId !== fDpaLama)
    await k.query("DELETE FROM drive_laporan WHERE kunci = 'blud:2060:ujikembar'")

    // Jeda diam tanpa paksa.
    await detik()
    await k.query("UPDATE dpa_blud SET uraian = 'UJILD Lemari kayu' WHERE tahun_anggaran = ? AND row_id = 'UJILDr2'", [T])
    const h6 = await kirim(false), h7 = await kirim(false)
    await k.query("UPDATE drive_laporan SET berubah_ms = berubah_ms - ? WHERE kunci LIKE 'blud:2060:%'", [JEDA_DIAM_LAPORAN_MS])
    const h8 = await kirim(false)
    ok('D11 cron: perubahan baru ditunda, menunggu diam 2 menit, lalu terkirim', h6.status === 'selesai' && h6.dikirim.length === 0 && h7.status === 'selesai' && h7.dikirim.length === 0
      && h8.status === 'selesai' && h8.dikirim.length === 2, h8.status === 'selesai' ? h8.dikirim.join(' | ') : '')

    // Tahun lalu: masih diperbarui s.d. 31 Maret (bekuSebelum = tahun lalu), sesudahnya beku.
    await detik()
    await k.query("UPDATE dpa_blud SET uraian = 'UJILD Lemari baja' WHERE tahun_anggaran = ? AND row_id = 'UJILDr2'", [T])
    const h9 = await kirim(true, T + 1)
    ok('D12 tahun lalu yang sudah terkirim tidak dikirim lagi sesudah 31 Maret', h9.status === 'selesai' && h9.dikirim.length === 0)
    const h9b = await LD.kirimLaporanModul(true, { tahunIni: T + 1, bekuSebelum: tahunBekuSebelum(`${T + 1}-02-15`), saringKunci: milikUji })
    ok('D12b Januari–Maret: tahun lalu yang berubah masih dikirim', h9b.status === 'selesai' && h9b.dikirim.some(x => x === 'BLUD: DPA BLUD 2060.xlsx'),
      h9b.status === 'selesai' ? h9b.dikirim.join(' | ') : h9b.status)

    // Catatan dihapus di PRIMA → berkas dipindah ke _Dihapus.
    await k.query('DELETE FROM iki_dokumen WHERE id = ?', [ids.i1])
    const h10 = await kirim(true)
    ok('D13 IKI dihapus → berkasnya dipindah ke IKI/_Dihapus, tidak dihapus', h10.status === 'selesai' && h10.dipindah.length === 1
      && jalan(String(rIki?.file_id)) === 'PRIMA/08 Laporan Modul/IKI/_Dihapus/Kepala Uji - UJILD Satu.xlsx' && !!(await baris(`iki:${ids.i1}`))?.dihapus_pada)
    ok('D14 baris status IKI yang tak pernah terkirim ikut dibuang saat dokumennya hilang', await (async () => {
      await k.query('DELETE FROM iki_dokumen WHERE id = ?', [ids.i2]); await kirim(true); return !(await baris(`iki:${ids.i2}`))
    })())

    // LKJIP — unggah lewat tombol (Simpan Versi / Finalisasi), tanpa sakelar.
    const LL = await import('../lib/data/laporan-drive-lkjip')
    const [l1] = await k.query("INSERT INTO lkjip_dokumen (canonical_id, tahun, judul) VALUES ('UJILD-LKJIP-1', 2060, 'UJILD LKJIP 2060')") as [{ insertId: number }, unknown]
    ids.l1 = l1.insertId
    const word = (t: string) => { const z = new PizZip(); z.file('word/document.xml', `<w:document>${t}</w:document>`); z.file('docProps/core.xml', String(Date.now() + Math.random())); return z.generate({ type: 'nodebuffer' }) }
    const sl1 = await LL.salinLaporanLkjip(ids.l1, false, word('isi A'), null)
    const rT = await baris(`lkjip:${ids.l1}:terkini`)
    ok('D16a Simpan Versi: Word "terkini" di LKJIP/<tahun>, tanpa FINAL', sl1?.terkini === true && !sl1.final && !sl1.galat
      && jalan(String(rT?.file_id)) === 'PRIMA/08 Laporan Modul/LKJIP/2060/UJILD LKJIP 2060 - terkini.docx' && !(await baris(`lkjip:${ids.l1}:final`)), JSON.stringify(sl1))
    const sl2 = await LL.salinLaporanLkjip(ids.l1, false, word('isi A'), null)
    ok('D16b Simpan Versi tanpa perubahan isi → tidak diunggah ulang', sl2?.terkiniSama === true && !sl2.terkini)
    const sl3 = await LL.salinLaporanLkjip(ids.l1, true, word('isi B'), Buffer.from('%PDF-1.4 uji'))
    const rF = await baris(`lkjip:${ids.l1}:final`), rP = await baris(`lkjip:${ids.l1}:final-pdf`)
    ok('D16c Finalisasi: terkini ditimpa (tautan tetap) + FINAL Word & PDF', sl3?.terkini && sl3.final && sl3.finalPdf && (await baris(`lkjip:${ids.l1}:terkini`))?.file_id === rT?.file_id
      && jalan(String(rF?.file_id)) === 'PRIMA/08 Laporan Modul/LKJIP/2060/UJILD LKJIP 2060 - FINAL.docx'
      && jalan(String(rP?.file_id)) === 'PRIMA/08 Laporan Modul/LKJIP/2060/UJILD LKJIP 2060 - FINAL.pdf' && drive.get(String(rP?.file_id))!.isi!.toString() === '%PDF-1.4 uji', JSON.stringify(sl3))
    const sL = (await LD.statusLaporanModul()).modul.find(m => m.modul === 'lkjip')!
    ok('D16d kartu Admin: LKJIP manual, 3 berkas, tidak "menunggu"', sL.manual && sL.berkas === 3 && sL.menunggu === 0 && !!sL.folder_id, JSON.stringify(sL))
    ok('D16e cron tidak menyentuh LKJIP (tanpa penyedia, tidak dipindah ke _Dihapus)', await (async () => {
      const h = await kirim(true); return h.status === 'selesai' && !h.dipindah.some(x => x.startsWith('LKJIP')) && !(await baris(`lkjip:${ids.l1}:terkini`))?.dihapus_pada
    })())

    // Dua Simpan Versi bersamaan pada dokumen yang belum punya salinan → SATU berkas "terkini", bukan dua.
    const [lb] = await k.query("INSERT INTO lkjip_dokumen (canonical_id, tahun, judul) VALUES ('UJILD-LKJIP-B', 2060, 'UJILD LKJIP Balapan')") as [{ insertId: number }, unknown]
    ids.lb = lb.insertId
    const buatSebelum = buat
    const [sa, sb] = await Promise.all([LL.salinLaporanLkjip(ids.lb, false, word('isi C'), null), LL.salinLaporanLkjip(ids.lb, false, word('isi C'), null)])
    ok('D16g dua Simpan Versi bersamaan → satu berkas "terkini" (yang kedua menunggu, lalu melihat isinya sama)',
      buat - buatSebelum === 1 && !sa?.galat && !sb?.galat && [sa?.terkini, sb?.terkini].filter(Boolean).length === 1 && [sa?.terkiniSama, sb?.terkiniSama].filter(Boolean).length === 1,
      JSON.stringify({ dibuat: buat - buatSebelum, sa, sb }))
    // Dokumen dihapus → salinan terkini + FINAL Word + PDF pindah ke LKJIP/_Dihapus, tidak dihapus.
    const fTerkini = String(rT?.file_id), fFinal = String(rF?.file_id), fPdf = String(rP?.file_id)
    const ph = await LL.pindahkanLaporanLkjip(ids.l1)
    ok('D16h LKJIP dihapus → 3 salinan dipindah ke LKJIP/_Dihapus, dicatat dihapus_pada; diulang = tidak ada yang dipindah lagi',
      ph?.dipindah === 3 && !ph.galat && [fTerkini, fFinal, fPdf].every(id => jalan(id).startsWith('PRIMA/08 Laporan Modul/LKJIP/_Dihapus/'))
      && !!(await baris(`lkjip:${ids.l1}:final`))?.dihapus_pada && (await LL.pindahkanLaporanLkjip(ids.l1)) === null, JSON.stringify(ph))

    // Jalur sungguhan: dokumen LKJIP berkerangka standar → arsipkanVersi (Word dirakit docgen, PDF tanpa LibreOffice = dilewati).
    const LK = await import('../lib/lkjip/data'), AV = await import('../lib/lkjip/arsip-versi'), VS = await import('../lib/lkjip/versi')
    const [[uid]] = await k.query('SELECT id FROM users ORDER BY id LIMIT 1') as [Array<{ id: number }>, unknown]
    const d2 = await LK.createDokumen(T, 'UJILD LKJIP Nyata', Number(uid.id))
    ids.l2 = d2.id
    const v2 = await VS.saveVersi(d2.id, 'uji', Number(uid.id))
    const ha = await AV.arsipkanVersi(d2.id, v2, new Date(), true)
    const rT2 = await baris(`lkjip:${d2.id}:terkini`), rF2 = await baris(`lkjip:${d2.id}:final`)
    ok('D16f Finalisasi sungguhan: arsip versi + salinan terkini & FINAL dari Word yang SAMA',
      !!ha.word && ha.laporan?.terkini === true && ha.laporan.final === true && !ha.laporan.galat
      && jalan(String(rF2?.file_id)) === 'PRIMA/08 Laporan Modul/LKJIP/2060/UJILD LKJIP Nyata - FINAL.docx'
      && Buffer.compare(drive.get(String(rT2?.file_id))!.isi!, drive.get(String(ha.word))!.isi!) === 0
      && Buffer.compare(drive.get(String(rF2?.file_id))!.isi!, drive.get(String(ha.word))!.isi!) === 0
      && (ha.pdf ? ha.laporan.finalPdf : !ha.laporan.finalPdf), JSON.stringify(ha))

    // ─── E. E-Anggaran (konsep §14) ───────────────────────────────────────────
    const KB = await import('../lib/data/kinerja-baca')
    const LK2 = await import('../lib/data/laporan-drive-kinerja')
    const bulanJs = (v: number[]) => JSON.stringify(Object.fromEntries(['jan','feb','mar','apr','mei','jun','jul','agu','sep','okt','nov','des'].map((m, i) => [m, v[i] ?? 0])))
    const [kKel] = await k.query("INSERT INTO kinerja_kelompok_belanja (jenis, nama, urut) VALUES ('PEGAWAI', 'UJILD Gaji', 1)") as [{ insertId: number }, unknown]
    const idKel = kKel.insertId
    const sskBaris = (tipe: string, seq: number, pagu: number, kelompokId: number | null = null) => k.query(`INSERT INTO kinerja_ssk (tahun, sumber, versi_tipe, versi_seq, canonical_id, uraian_ssk, uraian, program, kegiatan, subkegiatan, kelompok_belanja_id, pagu, months, months_pct, total, total_pct, urut)
      VALUES (?, 'GAJI', ?, ?, 'UJILDK1', 'UJILD SSK', 'UJILD Gaji pokok', 'UJILD Program', 'UJILD Kegiatan', 'UJILD Sub', ?, ?, ?, ?, ?, 100, 1)`,
      [String(T), tipe, seq, kelompokId, pagu, bulanJs(Array(12).fill(pagu / 12)), bulanJs(Array(12).fill(8.33)), pagu])
    await sskBaris('MURNI', 0, 12_000_000, idKel)
    await k.query(`INSERT INTO kinerja_realisasi (tahun, sumber, bulan, ssk_canonical_id, keterangan, program, kegiatan, subkegiatan, uraian_ssk, real_fisik, real_keuangan)
      VALUES (?, 'GAJI', 1, 'UJILDK1', 'UJILD Gaji pokok', 'UJILD Program', 'UJILD Kegiatan', 'UJILD Sub', 'UJILD SSK', 1000000, 900000),
             (?, 'GAJI', 2, 'UJILDK1', 'UJILD Gaji pokok', 'UJILD Program', 'UJILD Kegiatan', 'UJILD Sub', 'UJILD SSK', 1000000, 800000),
             (?, 'BLUD', 3, 'UJILDK9', 'UJILD Belanja BLUD', 'UJILD Program', 'UJILD Kegiatan', 'UJILD Sub', 'UJILD SSK', 0, 500000)`, [String(T), String(T), String(T)])
    const kunciKin = (await LK2.penyediaKinerja.daftar(T)).map(x => x.kunci).filter(milikUji).sort()
    ok('E1 daftar E-Anggaran: Rekap, Realisasi & RKO sumber berdata — tanpa Murni selama belum ada Perubahan',
      kunciKin.join() === 'kinerja:2060:realisasi:BLUD,kinerja:2060:realisasi:GAJI,kinerja:2060:rekap,kinerja:2060:rko:GAJI', kunciKin.join())
    const tidakDikenal = await KB.ambilKinerjaServer('/api/kinerja/laporan?tahun=2060&sumber=GAJI')
    ok('E2 pembaca server menolak alamat yang tidak didaftarkan (bukan diam-diam kosong)', !tidakDikenal.ok && tidakDikenal.status === 404)
    const viaServer = await KB.ambilKinerjaServer('/api/kinerja/realisasi?tahun=2060&sumber=GAJI')
    const langsung = await KB.bacaRealisasiKinerja('2060', 'GAJI')
    ok('E3 pembaca server = isi route GET Realisasi (fungsi yang sama)', viaServer.ok && JSON.stringify((viaServer as { rows?: unknown }).rows) === JSON.stringify(langsung.rows) && langsung.rows.length === 2)
    await LD.aturModul('kinerja', true)
    const hE1 = await kirim(true)
    const rRk = await baris('kinerja:2060:rekap'), rRl = await baris('kinerja:2060:realisasi:GAJI'), rKo = await baris('kinerja:2060:rko:GAJI')
    ok('E4 Kirim sekarang: Rekap, Realisasi/, RKO/ di E-Anggaran/2060',
      hE1.status === 'selesai' && jalan(String(rRk?.file_id)) === 'PRIMA/08 Laporan Modul/E-Anggaran/2060/Rekap E-Anggaran 2060.xlsx'
      && jalan(String(rRl?.file_id)) === 'PRIMA/08 Laporan Modul/E-Anggaran/2060/Realisasi/Realisasi GAJI 2060.xlsx'
      && jalan(String(rKo?.file_id)) === 'PRIMA/08 Laporan Modul/E-Anggaran/2060/RKO/RKO GAJI 2060.xlsx',
      JSON.stringify(hE1.status === 'selesai' ? [hE1.dikirim, hE1.galat] : hE1))
    const teksWb = async (id: unknown) => { const w = new ExcelJS.Workbook(); await w.xlsx.load(drive.get(String(id))!.isi! as unknown as ArrayBuffer)
      return w.worksheets.filter(x => x.name !== 'Tentang berkas ini').map(x => x.getSheetValues().flat().map(v => typeof v === 'object' && v && 'result' in v ? String((v as { result: unknown }).result) : String(v ?? '')).join(' ')).join(' | ') }
    const tRk = await teksWb(rRk?.file_id), tRl = await teksWb(rRl?.file_id), tKo = await teksWb(rKo?.file_id)
    ok('E5 isi Rekap = penyusun Unduh Rekap: kop S/D BULAN (tanpa daftar versi, tanpa tanda Murni), pagu 12 jt & realisasi s.d. 1,7 jt (BLUD yatim tidak ikut), bertanda tangan',
      /LAPORAN PERKEMBANGAN PELAKSANAAN BELANJA — REKAP/.test(tRk) && /S\/D BULAN/.test(tRk) && !/mengacu SSK|VERSI MURNI/.test(tRk)
      && /12000000/.test(tRk) && /1700000/.test(tRk) && /Kabag Renbang/.test(tRk), tRk.slice(0, 400))
    ok('E6 isi Realisasi GAJI = Detail per bulan + lembar Data; isi RKO = RKO GAJI ber-versi di kop',
      /LAPORAN REALISASI KINERJA GAJI/.test(tRl) && /DATA REALISASI KINERJA GAJI/.test(tRl) && /UJILD Gaji pokok/.test(tRl)
      && /RKO GAJI/.test(tKo) && /SSK MURNI/.test(tKo) && /UJILD Gaji pokok/.test(tKo)
      && /Jenis Belanja/.test(tKo) && /Sub-jenis Belanja/.test(tKo) && /Pegawai/.test(tKo) && /UJILD Gaji/.test(tKo), tKo.slice(0, 300))
    ok('E6b Realisasi GAJI hanya memuat sumbernya: Januari & Februari, tanpa Maret milik BLUD',
      /BULAN JANUARI/.test(tRl) && /BULAN FEBRUARI/.test(tRl) && !/BULAN MARET/.test(tRl) && !/UJILD Belanja BLUD/.test(tRl))
    const bGaji = (await LK2.penyediaKinerja.daftar(T)).find(x => x.kunci === 'kinerja:2060:realisasi:GAJI')!
    const isiJan = await LK2.penyediaKinerja.tulis({ ...bGaji, param: 1, jejak: 'uji-jan' })
    const tJan = 'wb' in isiJan ? isiJan.wb.worksheets.map(x => x.getSheetValues().flat().map(v => String(v ?? '')).join(' ')).join(' ') : ''
    ok('E6c Realisasi s.d. Januari tidak memuat Februari (bulan = bulan berdata s.d. bulan rekap, aturan "ikut rekap")',
      /BULAN JANUARI/.test(tJan) && !/BULAN FEBRUARI/.test(tJan), tJan.slice(0, 200))
    const sblmE = buat + timpa
    const hE2 = await kirim(true)
    ok('E7 tanpa perubahan → nol unggahan E-Anggaran', hE2.status === 'selesai' && !hE2.dikirim.some(x => x.startsWith('E-Anggaran')) && buat + timpa === sblmE)
    // Versi penyusun dinaikkan (bentuk berkas berubah lewat kode): disusun ulang SEKALI walau data tetap; isi sama → tetap tak diunggah.
    const SLv = await import('../lib/shared/laporan-drive')
    const vLama = SLv.VERSI_PENYUSUN.kinerja
    SLv.VERSI_PENYUSUN.kinerja = 99
    const hV = await kirim(true)
    const jV = String((await baris('kinerja:2060:rekap'))?.jejak)
    SLv.VERSI_PENYUSUN.kinerja = vLama
    ok('E7b versi penyusun naik → berkas E-Anggaran disusun ulang (jejak berganti), isi sama → tidak diunggah',
      hV.status === 'selesai' && hV.tetap > 0 && jV.endsWith('#p99') && buat + timpa === sblmE, JSON.stringify({ jV, tetap: hV.status === 'selesai' && hV.tetap }))
    // Perubahan anggaran: Murni terkunci, Perubahan-1 berpagu baru → Rekap Murni & RKO Murni ikut, RKO berlaku = PERUBAHAN-1.
    await k.query("UPDATE kinerja_ssk SET locked_at = NOW() WHERE tahun = ? AND versi_tipe = 'MURNI'", [String(T)])
    await sskBaris('PERUBAHAN', 1, 15_000_000, idKel)
    const hE3 = await kirim(true)
    const rKoM = await baris('kinerja:2060:rko-murni:GAJI'), rRkM = await baris('kinerja:2060:rekap-murni')
    const tKo2 = await teksWb(rKo?.file_id), tKoM = await teksWb(rKoM?.file_id), tRkM = await teksWb(rRkM?.file_id), tRk2 = await teksWb(rRk?.file_id)
    ok('E8 sesudah Perubahan: RKO = PERUBAHAN-1 (berkas sama, tautan tetap), RKO Murni & Rekap Murni lahir',
      hE3.status === 'selesai' && (await baris('kinerja:2060:rko:GAJI'))?.file_id === rKo?.file_id && /SSK PERUBAHAN-1/.test(tKo2) && /15000000/.test(tKo2) && /Jenis Belanja/.test(tKo2) && /UJILD Gaji/.test(tKo2)
      && jalan(String(rKoM?.file_id)) === 'PRIMA/08 Laporan Modul/E-Anggaran/2060/RKO/RKO GAJI 2060 - Murni.xlsx' && /SSK MURNI/.test(tKoM) && /12000000/.test(tKoM) && /Sub-jenis Belanja/.test(tKoM) && /UJILD Gaji/.test(tKoM)
      && jalan(String(rRkM?.file_id)) === 'PRIMA/08 Laporan Modul/E-Anggaran/2060/Rekap E-Anggaran 2060 - Murni.xlsx' && /12000000/.test(tRkM) && /— VERSI MURNI/.test(tRkM) && /15000000/.test(tRk2),
      JSON.stringify(hE3.status === 'selesai' ? [hE3.dikirim, hE3.galat] : hE3))
    // Sumber yang lahir langsung di Perubahan (tanpa Murni) tidak ditawari RKO Murni — uji server 2026-12-02: OBAT 2026
    // tercatat galat "tidak punya versi Murni" selamanya di kartu Admin.
    await k.query(`INSERT INTO kinerja_ssk (tahun, sumber, versi_tipe, versi_seq, canonical_id, uraian_ssk, uraian, pagu, months, months_pct, total, total_pct, urut)
      VALUES (?, 'OBAT', 'PERUBAHAN', 1, 'UJILDK2', 'UJILD SSK', 'UJILD Obat', 5000000, ?, ?, 5000000, 100, 1)`, [String(T), bulanJs([5_000_000]), bulanJs([100])])
    const kOb = (await LK2.penyediaKinerja.daftar(T)).map(x => x.kunci).filter(x => x.includes(':OBAT'))
    ok('E8b sumber tanpa versi Murni (lahir di Perubahan) → RKO saja, tanpa RKO Murni', kOb.join() === 'kinerja:2060:rko:OBAT', kOb.join())
    // Rekap per Indikator Renaksi: kunci Drive sendiri (berlaku & Murni saat ada Perubahan), disusun pembangun tombol Unduh.
    const [indR] = await k.query("INSERT INTO rencana_aksi (tahun, level, program, kegiatan, sub_kegiatan, indikator) VALUES (?, 'sub-kegiatan', 'UJILD Program', 'UJILD Kegiatan', 'UJILD Sub', 'UJILD Indikator Uji')", [T]) as [{ insertId: number }, unknown]
    await k.query("INSERT INTO kinerja_master (tahun, tipe, nama, program_ref, kegiatan_ref, subkegiatan_ref, renaksi_indikator_id) VALUES (?, 'uraian_ssk', 'UJILD SSK', 'UJILD Program', 'UJILD Kegiatan', 'UJILD Sub', ?)", [String(T), indR.insertId])
    const dInd1 = (await LK2.penyediaKinerja.daftar(T)).filter(x => milikUji(x.kunci) && x.kunci.includes('rekap-indikator'))
    ok('E8c daftar Drive memuat Rekap Indikator Renaksi berlaku & Murni (saat sumber ber-Perubahan), nama berkas jelas',
      dInd1.map(x => x.kunci).sort().join() === 'kinerja:2060:rekap-indikator,kinerja:2060:rekap-indikator-murni'
      && dInd1.find(x => x.kunci.endsWith(':rekap-indikator'))?.nama === 'Rekap Indikator E-Anggaran 2060.xlsx'
      && dInd1.find(x => x.kunci.endsWith('-murni'))?.nama === 'Rekap Indikator E-Anggaran 2060 - Murni.xlsx', JSON.stringify(dInd1.map(x => [x.kunci, x.nama])))
    await LD.aturModul('kinerja', true)
    await kirim(true)
    const rInd = await baris('kinerja:2060:rekap-indikator'), rIndM = await baris('kinerja:2060:rekap-indikator-murni')
    const tInd = await teksWb(rInd?.file_id), tIndM = await teksWb(rIndM?.file_id)
    ok('E8d Kirim sekarang: Rekap Indikator berlaku & Murni terunggah ke E-Anggaran/2060 dengan isi = pembangun Unduh',
      jalan(String(rInd?.file_id)) === 'PRIMA/08 Laporan Modul/E-Anggaran/2060/Rekap Indikator E-Anggaran 2060.xlsx'
      && jalan(String(rIndM?.file_id)) === 'PRIMA/08 Laporan Modul/E-Anggaran/2060/Rekap Indikator E-Anggaran 2060 - Murni.xlsx'
      && /Indikator Renaksi/.test(tInd) && /UJILD Indikator Uji/.test(tInd) && /JUMLAH/.test(tInd) && /15000000/.test(tInd)
      && /UJILD Indikator Uji/.test(tIndM) && /JUMLAH/.test(tIndM) && /12000000/.test(tIndM), `${tInd.slice(0, 400)} || ${tIndM.slice(0, 250)}`)
    const jejakIndAwal = dInd1.find(x => x.kunci.endsWith(':rekap-indikator'))?.jejak
    await k.query("UPDATE rencana_aksi SET indikator = 'UJILD Indikator Ubah' WHERE id = ?", [indR.insertId])
    const dInd2 = (await LK2.penyediaKinerja.daftar(T)).filter(x => milikUji(x.kunci) && x.kunci.endsWith(':rekap-indikator'))
    await kirim(true)
    const tInd2 = await teksWb(rInd?.file_id)
    ok('E8e ganti label indikator Renaksi menggeser jejak & memperbarui berkas Drive (tautan tetap)',
      dInd2[0]?.jejak !== jejakIndAwal && /UJILD Indikator Ubah/.test(tInd2) && (await baris('kinerja:2060:rekap-indikator'))?.file_id === rInd?.file_id,
      `${jejakIndAwal} -> ${dInd2[0]?.jejak}`)
    await k.query('DELETE FROM rencana_aksi WHERE id = ?', [indR.insertId])
    await k.query('DELETE FROM kinerja_master WHERE tahun = ?', [String(T)])
    const pKin = tanpaKomentar(sumber('lib/data/laporan-drive-kinerja.ts')), xKin = tanpaKomentar(sumber('app/(dashboard)/kinerja/_exports.ts'))
    ok('E9 penyusun = tombol Unduh (L78); bahan lewat muatBahanRekap + pembaca server; route GET memakai pembaca yang sama',
      /muatBahanRekap\(String\(tahun\), pilihan, ambilKinerjaServer(?:, kodeSumber)?\)/.test(pKin) && /hitungRekap\(bh\.rows, bh\.items, sdBulan, KEDALAMAN_REKAP, LABEL_TOTAL_REKAP\)/.test(pKin)
      && /buatWorkbookRekap\(\{/.test(pKin) && /buatWorkbookRekapIndikator\(\{/.test(pKin) && /buatWorkbookRealisasi\(\{/.test(pKin) && /buatWorkbookSsk\(\{/.test(pKin)
      && /downloadWorkbook\(await buatWorkbookRekap\(params\)/.test(xKin) && /downloadWorkbook\(await buatWorkbookRekapIndikator\(params\)/.test(xKin) && /= await buatWorkbookRealisasi\(params\)/.test(xKin) && /downloadWorkbook\(await buatWorkbookSsk\(params\)/.test(xKin)
      && /bacaRealisasiKinerja\(tahun, sumber,/.test(sumber('app/api/kinerja/realisasi/route.ts')) && /bacaVersiListSsk\(tahun, sumber\)/.test(sumber('app/api/kinerja/ssk/versi-list/route.ts'))
      && /hitungRekap\(rowsKelompok, itemsKelompok, bulanRekapPilih, rekapDepth, LABEL_TOTAL_REKAP, kelompokRekAktif\)/.test(sumber('app/(dashboard)/kinerja/_tabs/CetakTab.tsx')))
    ok('E10 bulan rekap: tahun berjalan s.d. bulan ini, tahun lain s.d. Desember', LK2.bulanRekapKinerja(2026, 2026, 5) === 5 && LK2.bulanRekapKinerja(2025, 2026, 5) === 12 && LK2.bulanRekapKinerja(2027, 2026, 5) === 12)
    await LD.aturModul('kinerja', false)

    // ─── F. Usulan (konsep §14) ──────────────────────────────────────────────
    const usulan = async (no: string, status: string, sub: string, barang: string, total: number) => {
      const [h] = await k.query("INSERT INTO usulan_headers (no_usulan, tanggal, pengusul, sub_bidang, jenis_belanja, tahun_anggaran, status_ringkas, jumlah_item, total_nilai) VALUES (?, '2060-01-15', 'UJILD Pengusul', ?, 'Belanja Modal', '2060', ?, 1, ?)",
        [no, sub, status, total]) as [{ insertId: number }, unknown]
      await k.query("INSERT INTO usulan_items (usulan_id, no_usulan, no_item, sub_bidang, pengusul, nama_barang, qty, satuan, harga_est, status) VALUES (?, ?, 1, ?, 'UJILD Pengusul', ?, 2, 'Unit', ?, 'DITELAAH')",
        [h.insertId, no, sub, barang, total / 2])
      return h.insertId
    }
    await usulan('UJILD-U1', 'DITELAAH', 'UJILD Sub A', 'UJILD Kursi roda', 3_000_000)
    await usulan('UJILD-U2', 'DRAFT', 'UJILD Sub B', 'UJILD Draft rahasia', 9_000_000)
    const LU = await import('../lib/data/laporan-drive-usulan')
    const dU = (await LU.penyediaUsulan.daftar(T)).filter(x => milikUji(x.kunci))
    ok('F1 daftar Usulan: satu Rekap per tahun', dU.map(x => x.kunci).join() === 'usulan:2060' && dU[0].nama === 'Rekap Usulan 2060.xlsx', JSON.stringify(dU))
    await LD.aturModul('usulan', true)
    await kirim(true)
    const rU = await baris('usulan:2060')
    const tU = await teksWb(rU?.file_id)
    ok('F2 Rekap Usulan di Usulan/2060: Ringkasan + lembar sub-bidang, isi = penyusun tombol Excel',
      jalan(String(rU?.file_id)) === 'PRIMA/08 Laporan Modul/Usulan/2060/Rekap Usulan 2060.xlsx' && /RINGKASAN PER SUB BIDANG/.test(tU) && /SUB BIDANG UJILD SUB A/.test(tU)
      && /UJILD Kursi roda/.test(tU) && /3000000/.test(tU), tU.slice(0, 300))
    ok('F3 Draft (belum sampai perencanaan) TIDAK ikut', !/UJILD Draft rahasia|UJILD SUB B/.test(tU))
    ok('F4 tanpa tanggal cetak di kop (isi stabil) — tombol Unduh tetap menulisnya', !/Dicetak/.test(tU)
      && /Dicetak/.test(JSON.stringify((await import('../app/(dashboard)/usulan-kebutuhan/_exports')).dokRingkasanUsulan('X', new Map(), {}).kop)))
    const sblmU = buat + timpa
    await kirim(true)
    ok('F5 tanpa perubahan → nol unggahan', buat + timpa === sblmU)
    await k.query("UPDATE usulan_headers SET status_ringkas = 'DIAJUKAN' WHERE no_usulan = 'UJILD-U2'")
    await detik()
    const hU = await kirim(true)
    ok('F6 usulan masuk ke perencanaan → berkas yang sama diperbarui (tautan tetap) dan memuatnya',
      hU.status === 'selesai' && hU.dikirim.includes('Usulan: Rekap Usulan 2060.xlsx') && (await baris('usulan:2060'))?.file_id === rU?.file_id
      && /UJILD Draft rahasia/.test(await teksWb(rU?.file_id)), JSON.stringify(hU))
    ok('F7 penyusun = tombol Excel (L78); lingkup = daftar Admin', /buatWorkbookUsulan\(rows, items, /.test(tanpaKomentar(sumber('lib/data/laporan-drive-usulan.ts')))
      && /const wb = await buatWorkbookUsulan\(rows, await fetchExportItems\(rows\)\);/.test(sumber('app/(dashboard)/usulan-kebutuhan/_exports.ts'))
      && LU.STATUS_BELUM_KE_PERENCANAAN.every(st => sumber('app/api/usulan/route.ts').includes(`'${st}'`)))
    await LD.aturModul('usulan', false)

    // ─── G. Rencana Aksi (konsep §14) ────────────────────────────────────────
    const ra = (level: string, program: string, kegiatan: string | null, sub: string | null, indikator: string, bulan: string | null = null) =>
      k.query('INSERT INTO rencana_aksi (tahun, level, program, kegiatan, sub_kegiatan, indikator, satuan, target_tahunan, q1_target, q1_realisasi, bulan_realisasi) VALUES (?, ?, ?, ?, ?, ?, \'%\', 100, 25, 20, ?)',
        [T, level, program, kegiatan, sub, indikator, bulan])
    await ra('program', 'UJILD Program Renaksi', null, null, 'UJILD Indikator program')
    const LR = await import('../lib/data/laporan-drive-renaksi')
    ok('G1 daftar Renaksi tanpa sub kegiatan: hanya Cetak (Matriks menunggu baris sub kegiatan)',
      (await LR.penyediaRenaksi.daftar(T)).filter(x => milikUji(x.kunci)).map(x => x.kunci).join() === 'renaksi:2060:cetak')
    await ra('sub-kegiatan', 'UJILD Program Renaksi', 'UJILD Kegiatan Renaksi', 'UJILD Sub Renaksi', 'UJILD Indikator sub', JSON.stringify([5, 7.5, null, null, null, null, null, null, null, null, null, null]))
    await LD.aturModul('renaksi', true)
    await kirim(true)
    const rC = await baris('renaksi:2060:cetak'), rM = await baris('renaksi:2060:matriks')
    const tC = await teksWb(rC?.file_id), tM = await teksWb(rM?.file_id)
    ok('G2 Cetak & Matriks di Rencana Aksi/2060, isi = penyusun tombol Unduh',
      jalan(String(rC?.file_id)) === 'PRIMA/08 Laporan Modul/Rencana Aksi/2060/Cetak Renaksi 2060.xlsx'
      && jalan(String(rM?.file_id)) === 'PRIMA/08 Laporan Modul/Rencana Aksi/2060/Matriks Bulanan 2060.xlsx'
      && /RENCANA AKSI & KINERJA/.test(tC) && /UJILD Indikator program/.test(tC) && /UJILD Indikator sub/.test(tC)
      && /MATRIKS REALISASI BULANAN/.test(tM) && /UJILD Indikator sub/.test(tM) && !/UJILD Indikator program/.test(tM), tC.slice(0, 200))
    const RE = await import('../lib/renaksi/ekspor')
    const pembanding = await RE.buatWorkbookGabungan(await LR.bacaSemuaRenaksi(T), (await import('../app/(dashboard)/rencana-aksi/_lib/cetak-filter')).DEFAULT_CETAK_FILTER, T)
    const wbC = new ExcelJS.Workbook(); await wbC.xlsx.load(drive.get(String(rC?.file_id))!.isi! as unknown as ArrayBuffer)
    const nilai = (ws: import('exceljs').Worksheet) => JSON.stringify(ws.getSheetValues())
    ok('G3 lembar Cetak di Drive = workbook tombol Unduh sel per sel (lembar "Tentang" saja yang ditambah)',
      nilai(wbC.worksheets[0]) === nilai(pembanding.worksheets[0]) && wbC.worksheets.length === pembanding.worksheets.length + 1)
    const Mx = await import('../app/(dashboard)/rencana-aksi/_lib/exports')
    const isiM = drive.get(String(rM?.file_id))!.isi!
    const terbaca = await Mx.parseMatrixBulananXlsx({ size: isiM.length, arrayBuffer: async () => isiM.buffer.slice(isiM.byteOffset, isiM.byteOffset + isiM.length) } as unknown as File)
    ok('G4 Matriks di Drive bisa diimpor balik (kolom ID → 12 bulan)', terbaca.size === 1 && JSON.stringify([...terbaca.values()][0].slice(0, 3)) === '[5,7.5,null]', JSON.stringify([...terbaca]))
    const sblmR = buat + timpa
    await kirim(true)
    ok('G5 tanpa perubahan → nol unggahan', buat + timpa === sblmR)
    await detik()
    await k.query("UPDATE rencana_aksi SET q1_realisasi = 22, version = version + 1 WHERE tahun = ? AND level = 'program'", [T])
    const hR = await kirim(true)
    ok('G6 realisasi berubah → Cetak diperbarui di berkas yang sama; Matriks (isinya tetap) tidak diunggah',
      hR.status === 'selesai' && hR.dikirim.includes('Rencana Aksi: Cetak Renaksi 2060.xlsx') && !hR.dikirim.some(x => /Matriks/.test(x))
      && (await baris('renaksi:2060:cetak'))?.file_id === rC?.file_id, JSON.stringify(hR))
    const xR = tanpaKomentar(sumber('app/(dashboard)/rencana-aksi/_lib/exports.ts'))
    ok('G7 penyusun pindah ke lib/renaksi/ekspor.ts (tanpa use client); tombol Unduh memanggilnya (L69)',
      !/^\s*['"]use client/.test(sumber('lib/renaksi/ekspor.ts')) &&xR.includes("from '@/lib/renaksi/ekspor'")
      && !/function (dok|buatWorkbook|buatPdf|buildCombinedPdf)/.test(xR)
      && xR.includes('await buatWorkbookGabungan(allRows, filter, tahun)') && xR.includes('buatWorkbookMatriks(mentah, tahun)')
      && sumber('app/api/rencana-aksi/route.ts').includes('listRencanaAksi(parsed.data.tahun, parsed.data.level)'))
    await LD.aturModul('renaksi', false)

    // ─── H. Tautan "Buka di Drive" (konsep §7/§14) ────────────────────────────
    const LT = await import('../lib/data/laporan-drive-tautan')
    const tautan = await LT.bacaTautanLaporan(['renaksi:2060:cetak', `iki:${ids.i1}`, 'renaksi:2060:tidak-ada'])
    ok('H1 tautan hanya untuk berkas yang terkirim & belum dipindah ke _Dihapus; url = berkas Drive-nya',
      Object.keys(tautan).join() === 'renaksi:2060:cetak' && tautan['renaksi:2060:cetak'].url === `https://drive.google.com/file/d/${rC?.file_id}/view`
      && !!tautan['renaksi:2060:cetak'].terkirim && (await LT.bacaTautanLaporan([])) !== null, JSON.stringify(tautan))
    const rute = tanpaKomentar(sumber('app/api/laporan-drive/tautan/route.ts'))
    ok('H2 pagar per modul = pagar Unduh + sakelar: BLUD per menu, PK menu Riwayat, E-Anggaran menu RKO/Cetak, Usulan admin + Telaah/Verifikasi, IKI & LKJIP menu Unduh; tanpa panggilan Google',
      rute.includes("return menu === null || (await petaIzinRenaksi(s.userId, s.role))[menu] !== 'TIDAK';") && rute.includes("return jenis === 'cetak' ? 'cetak' : jenis === 'rab' || jenis === 'rab-rekap' ? 'rab' : null;") && rute.includes("return g.ok && (await petaIzinIki(s.userId, s.role)).unduh !== 'TIDAK';")
      && rute.includes("return g.ok && (await petaIzinLkjip(s.userId, s.role)).unduh !== 'TIDAK';") && rute.includes("if (await kinerjaMati(s.role) || !(await hasAppAccess(s.userId, s.role, isKinerjaRole))) return false;")
      && rute.includes("(await petaIzinKinerja(s.userId, s.role))[menuKinerja(kunci.split(':')[2] ?? '')] !== 'TIDAK'")
      && rute.includes("!(await pkMati(s.role)) && bolehBukaPk(s.userId, s.role, 'riwayat')")
      && rute.includes("if (await usulanMati(s.role) || !(ADMIN_ROLES as readonly string[]).includes(s.role)) return false;")
      && rute.includes("return peta.telaah !== 'TIDAK' || peta.verifikasi !== 'TIDAK';")
      && rute.includes("if (await bludMati(s.role, realisasi ? 'realisasi' : undefined)) return false;")
      && rute.includes("if (jenis === 'realisasi-pj') return { menu: ['realisasi'], realisasi: true };")
      && rute.includes("if (jenis === 'spj') return { menu: ['cetak', 'tutup-kas'], realisasi: true };")
      && !/services\/drive|googleapis/.test(rute) && /if \(!session\) return/.test(rute))
    // Kunci tiap layar WAJIB = kunci penyedia — salah ketik satu huruf membuat tautannya diam-diam tak pernah tampil.
    const LAYAR: [string, string[]][] = [
      ['app/(dashboard)/kinerja/_tabs/CetakTab.tsx', ["`kinerja:${tahun}:${pilihanVersi === 'murni' ? 'rekap-murni' : 'rekap'}`", '`kinerja:${tahun}:rekap-indikator${pilihanVersi === \'murni\' ? \'-murni\' : \'\'}', '`kinerja:${tahun}:realisasi:${realisasiSumber}`']],
      ['app/(dashboard)/kinerja/_tabs/LaporanTab.tsx', ['`kinerja:${tahun}:rekap-indikator']],
      ['app/(dashboard)/kinerja/_tabs/SskTab.tsx', ['`kinerja:${tahun}:rko:${activeSumber}`', '`kinerja:${tahun}:rko-murni:${activeSumber}`']],
      ['app/(dashboard)/rencana-aksi/_components/CetakPanel.tsx', ['`renaksi:${tahun}:cetak`']],
      ['app/(dashboard)/rencana-aksi/_components/MatrixBulananModal.tsx', ['`renaksi:${tahun}:matriks`']],
      ['app/(dashboard)/rencana-aksi/_components/RabEditor.tsx', ['`renaksi:${tahun}:rab:${id}`']],
      ['app/(dashboard)/rencana-aksi/_components/RabPanel.tsx', ['`renaksi:${d.tahun}:rab:${d.id}`', '`renaksi:${tahun}:rab-rekap`']],
      ['app/(dashboard)/iki/[id]/editor-client.tsx', ['`iki:${doc.id}`']],
      ['app/(dashboard)/perjanjian-kinerja/riwayat/riwayat-client.tsx', ["r.status === 'FINAL' ? `pk:${r.id}` : null"]],
      ['app/(dashboard)/lkjip/lkjip-client.tsx', ["`lkjip:${d.id}:${d.status === 'FINAL' ? 'final' : 'terkini'}`"]],
      ['app/(dashboard)/usulan-kebutuhan/_panels/SemuaPanel.tsx', ['`usulan:${filterTahun}`']],
      ['app/(dashboard)/usulan-kebutuhan/_panels/DataUsulanPanel.tsx', ['`usulan:${filterTahun}`']],
      ['app/(dashboard)/blud/cetak/cetak-client.tsx', ["dpa: 'dpa', dpaPerubahan: 'dpa-perubahan', penanggungJawab: 'rekap-pj-dpa'", "rekapPergeseran: 'pergeseran', penanggungJawab: 'rekap-pj-pergeseran'", '`blud:${tahun}:${jenis}`']],
      ['app/(dashboard)/blud/realisasi/realisasi-client.tsx', ['`blud:${tahun}:realisasi-pj`']],
      ['app/(dashboard)/blud/tutup-kas/tutup-kas-client.tsx', ['`blud:${tahun}:spj:${bulan}`']],
    ]
    const kurang = LAYAR.flatMap(([f, ks]) => ks.filter(x => !sumber(f).includes(x)).map(x => `${f}: ${x}`))
      .concat(LAYAR.filter(([f]) => !sumber(f).includes("import BukaDiDrive from '@/components/drive/BukaDiDrive'")).map(([f]) => `${f}: impor`))
    ok('H3 tiap layar memasang BukaDiDrive dengan kunci yang dipakai penyedianya',
      kurang.length === 0
      && ["`kinerja:${t.tahun}:rekap`", "`kinerja:${t.tahun}:rekap-murni`", "`kinerja:${t.tahun}:rekap-indikator`", "`kinerja:${t.tahun}:rekap-indikator-murni`", "`kinerja:${t.tahun}:realisasi:${s}`", "`kinerja:${t.tahun}:rko:${s}`", "`kinerja:${t.tahun}:rko-murni:${s}`"].every(x => sumber('lib/data/laporan-drive-kinerja.ts').includes(x))
      && ["`renaksi:${tahun}:cetak`", "`renaksi:${tahun}:matriks`", "`renaksi:${tahun}:rab:${d.id}`", "`renaksi:${tahun}:rab-rekap`"].every(x => sumber('lib/data/laporan-drive-renaksi.ts').includes(x))
      && sumber('lib/data/laporan-drive-usulan.ts').includes('`usulan:${tahun}`')
      && ['`blud:${t.tahun}:dpa`', '`blud:${t.tahun}:dpa-perubahan`', '`blud:${t.tahun}:pergeseran`', '`blud:${t.tahun}:rekap-pj-dpa`', '`blud:${t.tahun}:rekap-pj-pergeseran`', '`blud:${t.tahun}:realisasi-pj`', '`blud:${t.tahun}:spj:${b}`'].every(x => sumber('lib/data/laporan-drive-blud.ts').includes(x))
      && sumber('lib/data/laporan-drive-lkjip.ts').includes(':terkini') && sumber('lib/data/laporan-drive-lkjip.ts').includes(':final'),
      kurang.join(' | '))
    const SL = await import('../lib/shared/laporan-drive')
    ok('H4 keterangan tautan menyebut jam kiriman & bahwa aksesnya milik Google Drive', /terakhir diperbarui 2060-01-01 10:00/.test(SL.keteranganTautan({ url: 'u', nama: 'n', terkirim: '2060-01-01 10:00' }))
      && /folder Drive modul ini sudah dibagikan/.test(SL.keteranganTautan({ url: 'u', nama: 'n', terkirim: null })) && SL.urlBerkasDrive('a/b') === 'https://drive.google.com/file/d/a%2Fb/view')

    await LD.aturModul('pk', false)
    await k.query('UPDATE pk_dokumen SET generated_at = generated_at + INTERVAL 1 SECOND WHERE id = ?', [ids.p1])
    const h11 = await kirim(true)
    ok('D15 modul dimatikan → tidak disentuh', h11.status === 'selesai' && !h11.dikirim.some(x => x.startsWith('Perjanjian')))
  } finally {
    ;(google as unknown as { drive: unknown }).drive = asli
    await bersih()
    for (const s of simpanan) await k.query('INSERT INTO app_config (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)', [s.key, s.value])
    if (Number(kunciAda.n) === 0) await k.query("DELETE FROM blud_locks WHERE entity = 'drive_laporan' AND key_id = 'kirim'") // L92: kunci uji ini saja
    const [[x]] = await k.query("SELECT (SELECT COUNT(*) FROM drive_laporan WHERE kunci LIKE 'blud:2060:%') + (SELECT COUNT(*) FROM dpa_blud WHERE tahun_anggaran = 2060) AS n") as [Array<{ n: number }>, unknown]
    ok('D16 kotak pasir bersih', Number(x.n) === 0)
    await k.end()
  }
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`)
if (gagal.length) { console.log(gagal.map(g => `  - ${g}`).join('\n')); process.exit(1) }
process.exit(0)
