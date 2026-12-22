#!/usr/bin/env npx tsx
// scripts/test-bba-laporan.mts — Tahap 6 revamp alur BBA: Unduh Excel seragam (5 lembar) + salinan otomatis ke Drive.
// Konsep: docs/konsep/bba/CONCEPT-bba-revamp-alur.md §5B.
// Jalankan: npx tsx --env-file=.env.local scripts/test-bba-laporan.mts
// Bagian D memakai MySQL sungguhan (kotak pasir 2066, data "UJIL") dan Drive TIRUAN (googleapis diganti di proses ini);
// app_config yang disentuh dikembalikan. Tanpa MySQL = GAGAL.
import { readFileSync } from 'node:fs'
import ExcelJS from 'exceljs'
import mysql from 'mysql2/promise'
import { putuskanKirim, catatHasilKirim, JEDA_DIAM_MS, JADWAL_CRON_DRIVE_MENIT, PALING_LAMBAT_DRIVE_MENIT } from '../lib/bba/drive-kirim'
import { tulisBukuRencana, tulisBukuPenawaran, sidikBahan, sidikPenawaran, LEMBAR_BUKU, LEMBAR_PENAWARAN, KOLOM_LAPORAN, jenisBerkas, type BahanBukuRencana, type BahanPenawaran } from '../lib/bba/laporan-excel'
import { kelengkapanRef } from '../lib/bba/referensi'
import { kunciLembarLaporan } from '../lib/bba/drive-balik'

let lulus = 0
const gagal: string[] = []
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`) }
  else { gagal.push(nama); console.log(`FAIL  ${nama}${ket ? ' — ' + ket : ''}`) }
}
const sumber = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

console.log('A. Kapan dikirim')
{
  const t0 = 1_000_000
  const a = putuskanKirim(undefined, 'S1', t0, false)
  const b = putuskanKirim(a.status, 'S1', t0 + JEDA_DIAM_MS - 1, false)
  const c = putuskanKirim(b.status, 'S1', t0 + JEDA_DIAM_MS, false)
  ok('A1 berubah → menunggu 2 menit diam, baru dikirim', !a.kirim && !b.kirim && c.kirim)
  const d = putuskanKirim(b.status, 'S2', t0 + JEDA_DIAM_MS, false)
  ok('A2 simpan lagi di tengah jeda → hitungan diam mulai lagi (rentetan = satu unggahan)', !d.kirim && d.status.berubah_pada === t0 + JEDA_DIAM_MS)
  ok('A3 paksa (tombol Admin) tidak menunggu', putuskanKirim(undefined, 'S1', t0, true).kirim)
  const terkirim = catatHasilKirim(c.status, 'S1', { fileId: 'F1', pada: '2026-11-26 10:00:00' })
  ok('A4 sesudah terkirim, isi yang sama tidak dikirim lagi (paksa pun tidak)', !putuskanKirim(terkirim, 'S1', t0 + 10 * JEDA_DIAM_MS, false).kirim && !putuskanKirim(terkirim, 'S1', t0, true).kirim)
  const gagalKirim = catatHasilKirim(c.status, 'S1', { galat: 'quota' })
  ok('A5 gagal kirim: tanda "perlu dikirim" tetap, dicoba lagi di putaran berikut; galat disebut', putuskanKirim(gagalKirim, 'S1', t0 + 2 * JEDA_DIAM_MS, false).kirim && gagalKirim.galat === 'quota')
  ok('A6 berkas Drive hilang dari catatan → dikirim ulang walau isinya sama', putuskanKirim({ ...terkirim, file_id: null }, 'S1', t0 + 2 * JEDA_DIAM_MS, false).kirim)
  ok('A7 kunci berkas → jenis: rencana:{tahun} = buku tahunan, penawaran = master tanpa tahun, kib = tidak dibawa balik',
    JSON.stringify(jenisBerkas('rencana:2027')) === '{"jenis":"rencana","tahun":2027}' && JSON.stringify(jenisBerkas('penawaran')) === '{"jenis":"penawaran","tahun":null}' && jenisBerkas('kib') === null)
}

console.log('\nB. Isi workbook')
const ref = kelengkapanRef(3, 3, 0)
const bahan: BahanBukuRencana = {
  tahun: 2066, hariIni: '2066-06-01',
  rencana: [
    { id: 1, canonical_id: 'BBA-1', uraian: 'Laptop', barang_nama: 'Laptop', sumber_anggaran: 'BLUD', vol: 2, satuan: 'unit', harga: 10, nilai_rencana: 20, anggaran: 'DIDANAI', anggaran_nilai: 20, jenis_rencana: 'PENAMBAHAN', tgl_proses: '2066-02-01', vol_realisasi: 2, nilai_realisasi: 19, usulan_no: null, alasan: null, status: 'REALISASI_PENUH', usulan_keputusan: null, barang_id: 1, ref, belum_dicatat: 1, jumlah_sasaran: 0, sasaran_tersedia: false },
    { id: 2, canonical_id: 'BBA-2', uraian: 'Kursi', barang_nama: null, sumber_anggaran: 'BLUD', vol: 1, satuan: null, harga: 5, nilai_rencana: 5, anggaran: 'BELUM', anggaran_nilai: null, jenis_rencana: null, tgl_proses: null, vol_realisasi: 0, nilai_realisasi: 0, usulan_no: null, alasan: 'rusak', status: 'DIRENCANAKAN', usulan_keputusan: null, barang_id: null, ref: kelengkapanRef(0, 0, 0), belum_dicatat: 0, jumlah_sasaran: 0, sasaran_tersedia: false },
    { id: 3, canonical_id: 'BBA-3', uraian: 'Ditolak', barang_nama: null, sumber_anggaran: 'BLUD', vol: 1, satuan: null, harga: 99, nilai_rencana: 99, anggaran: 'BELUM', anggaran_nilai: null, jenis_rencana: null, tgl_proses: null, vol_realisasi: 0, nilai_realisasi: 0, usulan_no: 'U-1', alasan: null, status: 'DIRENCANAKAN', usulan_keputusan: 'DITOLAK', barang_id: null, ref, belum_dicatat: 0, jumlah_sasaran: 0, sasaran_tersedia: false },
  ],
  penerimaan: [{ id: 1, rencana_id: 1, tgl: '2066-03-01', vol: 2, harga_satuan: 9.5, nilai: 19, merk_tipe: 'A', penyedia: 'PT', catatan: null, pindahan: false, ditempatkan: 1 }],
  penawaran: [{ id: 9, penawaran_id: 4, rekanan: 'PT X', nomor_surat: '1', tgl_surat: '2066-01-01', berlaku_sampai: '2066-05-01', file_id: null, barang_id: 1, barang_nama: 'Laptop', nama_barang: 'Laptop', merk: null, merk_tipe: null, spesifikasi: null, satuan: 'unit', harga_satuan: 11, status_pajak: null, tautan: null, garansi: null }],
}
{
  const wb = new ExcelJS.Workbook()
  tulisBukuRencana(wb, bahan, 'Pengadaan')
  const buf = await wb.xlsx.writeBuffer(); const wb2 = new ExcelJS.Workbook(); await wb2.xlsx.load(buf as ArrayBuffer)
  ok('B1 empat lembar urut alur (Penawaran TIDAK lagi di buku tahunan); lembar menu yang dibuka aktif',
    JSON.stringify(wb2.worksheets.map(w => w.name)) === JSON.stringify(LEMBAR_BUKU) && LEMBAR_BUKU.length === 4 && !wb2.getWorksheet('Penawaran') && wb2.views?.[0]?.activeTab === 2)
  const ws = wb2.getWorksheet('Rencana')!
  ok('B2 templat seragam: kepala tabel di baris 7 ("No")', String(ws.getCell(7, 1).value) === 'No')
  const sel = (w: string, r: number, k: number) => wb2.getWorksheet(w)!.getCell(r, k).value
  const isiRencana: string[] = []
  ws.eachRow((row, r) => { if (r > 7) isiRencana.push(String(row.getCell(12).value ?? '')) })
  ok('B3 kolom Tahap dari tahapRencana (Diterima penuh, Perlu dilengkapi, Usulan ditolak)', ['Diterima penuh', 'Perlu dilengkapi', 'Usulan ditolak'].every(t => isiRencana.includes(t)), isiRencana.join('|'))
  let jumlahRencana: unknown = null
  ws.eachRow(row => { if (String(row.getCell(3).value).startsWith('JUMLAH')) jumlahRencana = row.getCell(10).value })
  ok('B4 jumlah rencana tanpa usulan ditolak (25, bukan 124)', jumlahRencana === 25, String(jumlahRencana))
  let pengadaan = 0
  wb2.getWorksheet('Pengadaan')!.eachRow((row, r) => { if (r > 7 && /^BBA-/.test(String(row.getCell(2).value ?? ''))) pengadaan++ })
  ok('B5 lembar Pengadaan = rencana didanai saja', pengadaan === 1)
  ok('B6 Ringkasan memuat unit belum dicatat', JSON.stringify(wb2.getWorksheet('Ringkasan')!.getSheetValues()).includes('belum dicatat'))
  void sel
  const s1 = sidikBahan(bahan)
  ok('B7 sidik stabil untuk bahan yang sama; berubah saat baris DIHAPUS (bukan cuma saat diubah)', s1 === sidikBahan(structuredClone(bahan))
    && s1 !== sidikBahan({ ...bahan, penerimaan: [] }) && s1 !== sidikBahan({ ...bahan, rencana: bahan.rencana.slice(1) }))
  ok('B7b surat penawaran baru TIDAK mengubah sidik buku tahunan (tidak mengirim ulang semua tahun)', s1 === sidikBahan({ ...bahan, penawaran: [] }))
}

console.log('\nB2. Berkas Penawaran Rekanan')
const bahanW: BahanPenawaran = { penawaran: bahan.penawaran, suratTanpaBarang: [{ ...bahan.penawaran[0], id: 0, penawaran_id: 5, rekanan: 'CV Y', nama_barang: '', harga_satuan: null, tgl_surat: '2066-02-01' }], hariIni: bahan.hariIni }
{
  const wb = new ExcelJS.Workbook()
  tulisBukuPenawaran(wb, bahanW)
  const buf = await wb.xlsx.writeBuffer(); const wb2 = new ExcelJS.Workbook(); await wb2.xlsx.load(buf as ArrayBuffer)
  const ws = wb2.getWorksheet('Matriks Inventarisasi')!
  ok('W1 tiga lembar seperti berkas Matriks pemilik: Matriks Inventarisasi · Ringkasan & Dashboard · Petunjuk Pengisian', JSON.stringify(wb2.worksheets.map(w => w.name)) === JSON.stringify(LEMBAR_PENAWARAN))
  ok('W2 kepala baris 7 "Nama Rekanan / Vendor", nomor kolom baris 8, surat kedaluwarsa ditandai',
    String(ws.getCell(7, 5).value) === 'Nama Rekanan / Vendor' && ws.getCell(8, 1).value === '(1)'
    && [9, 10].some(r => ws.getCell(r, KOLOM_LAPORAN.penawaran.findIndex(x => x.kunci === 'status') + 1).value === 'kedaluwarsa'))
  const jangkar = KOLOM_LAPORAN.penawaran.length + 1
  ok('W3 kolom Jangkar tersembunyi: item = W:{id}, surat tanpa barang = W:S{id}', ws.getColumn(jangkar).hidden && [9, 10].map(r => String(ws.getCell(r, jangkar).value)).sort().join(',') === 'W:9,W:S5')
  const ring = JSON.stringify(wb2.getWorksheet('Ringkasan & Dashboard')!.getSheetValues())
  ok('W4 Ringkasan: total surat 2, surat berharga 1, rekap per status tindak lanjut', ring.includes('Total surat masuk terdata",2') && ring.includes('Surat dengan penawaran harga",1') && ring.includes('REKAPITULASI STATUS TINDAK LANJUT'), ring.slice(0, 300))
  {
    const lamp = { penawaran_id: 4, rekanan: 'PT X', nomor_surat: '1', tgl_surat: '2066-01-01', file_id: 'DRV1abcdefghij', nama: 'SPH.pdf', jenis: 'DOKUMEN' as const, diunggah: '2066-01-02 09:00' }
    const wbL = new ExcelJS.Workbook()
    tulisBukuPenawaran(wbL, { ...bahanW, penawaran: [{ ...bahanW.penawaran[0], pic_nama: 'Budi', kontak: '0812 3456 7890', lampiran: '1 berkas: SPH.pdf', dipakai_di: 'BBA-1' }], lampiran: [lamp] })
    const bufL = await wbL.xlsx.writeBuffer(); const wl = new ExcelJS.Workbook(); await wl.xlsx.load(bufL as ArrayBuffer)
    const mx = wl.getWorksheet('Matriks Inventarisasi')!, ls = wl.getWorksheet('Lampiran')!
    const kol = (j: string) => KOLOM_LAPORAN.penawaran.findIndex(x => x.judul === j) + 1
    const barisBudi = [9, 10].find(r => mx.getCell(r, kol('PIC')).value === 'Budi')!
    ok('W6 kolom PIC & Kontak terpisah, Lampiran & Dipakai di Rencana terisi; lembar Lampiran: satu baris per berkas + tautan Drive',
      !!barisBudi && mx.getCell(barisBudi, kol('Kontak')).value === '0812 3456 7890' && mx.getCell(barisBudi, kol('Lampiran')).value === '1 berkas: SPH.pdf' && mx.getCell(barisBudi, kol('Dipakai di Rencana')).value === 'BBA-1'
      && String(ls.getCell(9, 5).value) === 'SPH.pdf' && String(ls.getCell(9, 8).value) === 'https://drive.google.com/file/d/DRV1abcdefghij/view', JSON.stringify(ls.getRow(9).values))
    ok('W7 sidik Penawaran berubah saat lampiran bertambah (berkas Drive ikut diperbarui)', sidikPenawaran({ ...bahanW, lampiran: [lamp] }) !== sidikPenawaran(bahanW))
  }
  const sw = sidikPenawaran(bahanW)
  ok('W5 sidik Penawaran: stabil; berubah saat surat dihapus & saat surat lewat masa berlaku, tidak sekadar ganti hari',
    sw === sidikPenawaran(structuredClone(bahanW)) && sw !== sidikPenawaran({ ...bahanW, suratTanpaBarang: [] })
    && sidikPenawaran({ ...bahanW, hariIni: '2066-04-30' }) !== sw && sidikPenawaran({ ...bahanW, hariIni: '2066-06-02' }) === sw)
}

console.log('\nK. Kunci lembar (U4)')
{
  const prot = (ws: ExcelJS.Worksheet) => (ws as unknown as { sheetProtection?: Record<string, boolean> }).sheetProtection
  const terbuka = (ws: ExcelJS.Worksheet, r: number, k: string, l: keyof typeof KOLOM_LAPORAN) => ws.getCell(r, KOLOM_LAPORAN[l].findIndex(x => x.kunci === k) + 1).protection?.locked === false
  const kolomTerbuka = (ws: ExcelJS.Worksheet, k: string, l: keyof typeof KOLOM_LAPORAN) => ws.getColumn(KOLOM_LAPORAN[l].findIndex(x => x.kunci === k) + 1).style?.protection?.locked === false
  const muat = async (wb: ExcelJS.Workbook) => { await kunciLembarLaporan(wb.worksheets); const b = await wb.xlsx.writeBuffer(); const w = new ExcelJS.Workbook(); await w.xlsx.load(b as ArrayBuffer); return w }
  const wb = new ExcelJS.Workbook(); tulisBukuRencana(wb, bahan)
  const w = await muat(wb)
  const R = w.getWorksheet('Rencana')!, P = w.getWorksheet('Pengadaan')!, T = w.getWorksheet('Penerimaan')!
  const pr = prot(R)
  ok('K1 semua lembar terkunci tanpa sandi; sisip baris & filter boleh, hapus baris tidak', w.worksheets.every(x => prot(x)?.sheet) && !!pr?.insertRows && !!pr.autoFilter && !pr.deleteRows && !('password' in (pr ?? {})))
  const jangkar = (ws: ExcelJS.Worksheet, l: keyof typeof KOLOM_LAPORAN) => ws.getCell(9, KOLOM_LAPORAN[l].length + 1).protection?.locked !== false
  ok('K2 Rencana: baris berjangkar → kolom isian terbuka (Uraian, Harga, Keputusan), hitungan & Jangkar terkunci (Nilai, Tahap, Kode)',
    terbuka(R, 9, 'uraian', 'rencana') && terbuka(R, 9, 'harga', 'rencana') && terbuka(R, 9, 'keputusan', 'rencana') && !terbuka(R, 9, 'nilai', 'rencana') && !terbuka(R, 9, 'tahap', 'rencana')
    && !terbuka(R, 9, 'kode', 'rencana') && jangkar(R, 'rencana'))
  ok('K3 Rencana: baris baru di bawah tabel → kolom isian terbuka lewat gaya kolom; kolom hitungan tidak; baris JUMLAH terkunci',
    kolomTerbuka(R, 'uraian', 'rencana') && !kolomTerbuka(R, 'nilai', 'rencana') && !kolomTerbuka(R, 'kode', 'rencana') && !terbuka(R, R.rowCount, 'uraian', 'rencana'))
  ok('K4 Pengadaan: hanya Tgl Pesan baris berjangkar yang terbuka, tanpa baris baru; Penerimaan: baris tercatat terkunci penuh, baris baru (Kode, Tanggal, Jumlah) terbuka',
    terbuka(P, 9, 'tgl_pesan', 'pengadaan') && !terbuka(P, 9, 'uraian', 'pengadaan') && !kolomTerbuka(P, 'tgl_pesan', 'pengadaan')
    && !terbuka(T, 9, 'tgl', 'penerimaan') && !terbuka(T, 9, 'vol', 'penerimaan') && kolomTerbuka(T, 'kode', 'penerimaan') && kolomTerbuka(T, 'tgl', 'penerimaan') && !kolomTerbuka(T, 'nilai', 'penerimaan'))
  const wbW = new ExcelJS.Workbook(); tulisBukuPenawaran(wbW, bahanW)
  const ww = await muat(wbW)
  const M = ww.getWorksheet('Matriks Inventarisasi')!
  const cJ = KOLOM_LAPORAN.penawaran.length + 1
  const rItem = [9, 10].find(r => String(M.getCell(r, cJ).value) === 'W:9')!, rSurat = [9, 10].find(r => String(M.getCell(r, cJ).value).startsWith('W:S'))!
  ok('K5 Matriks: baris barang → PIC/Harga/Status terbuka, Kategori (menu) & Lampiran (hitung) terkunci; baris surat tanpa barang terkunci penuh; lembar lain terkunci',
    terbuka(M, rItem, 'pic', 'penawaran') && terbuka(M, rItem, 'harga', 'penawaran') && terbuka(M, rItem, 'status_tl', 'penawaran') && !terbuka(M, rItem, 'kategori', 'penawaran')
    && !terbuka(M, rItem, 'lampiran', 'penawaran') && !terbuka(M, rSurat, 'pic', 'penawaran') && ww.worksheets.every(x => prot(x)?.sheet), `item=${rItem} surat=${rSurat}`)
  ok('K6 lembar terkunci tetap terbaca balik sama persis (kunci tidak mengubah isi)', String(M.getCell(rItem, KOLOM_LAPORAN.penawaran.findIndex(x => x.kunci === 'nama') + 1).value) === 'Laptop')
}

console.log('\nC. Route & sambungan')
{
  const un = sumber('app/api/buku-besar-aset/unduh/route.ts'), dl = sumber('lib/data/bba-laporan.ts')
  ok('C1 unduhan & Drive memakai penyusun yang SAMA (bahanBukuRencana → tulisBuku → tulisBukuRencana)', un.includes('bukuRencanaBuffer(p.data.tahun, p.data.lembar')
    && dl.includes('tulisBukuRencana(wb, b, aktif)') && dl.includes('buffer: await tulisBuku(b, aktif, { penanda })')
    && dl.includes('await bahanBukuRencana(t, penawaran)') && dl.includes("tulis: o => tulisBuku(b, 'Ringkasan', o)"))
  const cron = sumber('app/api/cron/bba-drive/route.ts'), kirim = sumber('app/api/buku-besar-aset/drive-kirim/route.ts')
  ok('C2 cron ber-CRON_SECRET; tombol Kirim sekarang khusus Admin', cron.includes("verifyCronSecret(req.headers.get('authorization'))") && kirim.includes('bolehBatalkanFinal(g.session.role)') && kirim.includes('kirimLaporanKeDrive(true)'))
  ok('C3 subfolder "07 Laporan Buku Besar Aset", hanya lewat folder induk', sumber('lib/services/drive-tujuan.ts').includes("bba_laporan: '07 Laporan Buku Besar Aset'")
    && sumber('lib/services/drive-tujuan.ts').includes('bba_laporan: { khusus: null, cadanganUmum: false }'))
  ok('C4 berkas ditimpa di tempat lewat satu pintu (timpaDiTujuan → perbaruiBerkasDrive), 404 → dibuat baru', sumber('lib/services/drive-catatan.ts').includes('if (kodeGalatDrive(e) !== 404) throw e;')
    && dl.includes("timpaDiTujuan('bba_laporan'") && !dl.includes('perbaruiBerkasDrive'))
  ok('C6 workbook dibangun SESUDAH putusan kirim (putaran cron yang tidak mengirim tidak menulis Excel)',
    dl.indexOf('putuskanKirim(') > 0 && dl.indexOf('await isi.tulis({ gabungan, penanda })') > dl.indexOf('putuskanKirim(') && !/const isi = await w\.(buat|tulis)\(/.test(dl))
  ok('C7 pengirim & status "menunggu dikirim" memakai daftar berkas yang SAMA; berkas Penawaran = satu penyusun untuk Unduh & Drive',
    dl.includes('const tahun = await tahunDriveRencana()') && dl.includes('penawaranDijaga(st, bahanW)') && dl.includes('tulis: o => tulisPenawaran(bahanW, o)')
    && dl.includes('tulisBukuPenawaran(wb, b)') && un.includes('bukuPenawaranBuffer()')
    && kirim.includes('aktif.has(kunci) && s.sidik_terlihat !== s.sidik_terkirim') && sumber('app/(dashboard)/buku-besar-aset/cetak/cetak-client.tsx').includes('useState(String(tahunRencanaBawaan(tahunIni)))'))
  ok('C8 deteksi suntingan luar (md5) & suntingan tertimpa berlaku untuk SEMUA berkas yang dijaga (rencana, penawaran, KIB)',
    dl.includes('if (dijagaDariLuar(w.kunci) && s0?.file_id && s0.md5_terkirim)') && dl.includes('if (h.md5 && dijagaDariLuar(w.kunci) && !h.baru') && !dl.includes("w.kunci.startsWith('rencana:')"))
  ok('C9 ketiga penyusun berkas (buku tahunan, Penawaran, KIB) memasang kunci lembar sebelum ditulis — unduhan & Drive sama',
    (dl.match(/await kunciLembarLaporan\(wb\.worksheets\);\n\s*return Buffer\.from\(await wb\.xlsx\.writeBuffer\(\)\);/g) ?? []).length === 3)
  ok('C5 jalur Simpan BBA tidak menyentuh Drive (gagal Drive tidak bisa menggagalkan simpan)', !sumber('lib/data/buku-besar-aset.ts').includes('bba-laporan') && !sumber('lib/data/bba-penerimaan.ts').includes('bba-laporan'))
}

console.log('\nD. MySQL sungguhan + Drive tiruan (kotak pasir 2066)')
let c: mysql.Connection | null = null
try {
  c = await mysql.createConnection({ allowPublicKeyRetrieval: true, host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT || 3306), user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE })
} catch (e) { ok(`D0 MySQL bisa dihubungi (${(e as { code?: string }).code ?? e})`, false) }
if (c) {
  const k = c
  const KUNCI = ['bba_drive_status', 'drive_root', 'drive_subfolder_otomatis']
  const [simpanan] = await k.query('SELECT `key`, value FROM app_config WHERE `key` IN (?)', [KUNCI]) as [Array<{ key: string; value: string }>, unknown]
  const bersih = async () => {
    await k.query("DELETE FROM buku_besar_aset WHERE tahun_anggaran = 2066 AND uraian LIKE 'UJIL%'")
    await k.query("DELETE FROM drive_arsip WHERE file_id LIKE 'UJIL%'")
    await k.query('DELETE FROM app_config WHERE `key` IN (?)', [KUNCI])
  }
  await bersih()
  for (const kr of ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'GOOGLE_OAUTH_REFRESH_TOKEN']) process.env[kr] = process.env[kr] || 'x'
  const { google } = await import('googleapis')
  const asli = google.drive
  const log: string[] = []
  let gagalUpdate: number | null = null
  let sesudahUpdate: { trashed?: boolean; parents?: string[] } = {}
  ;(google as unknown as { drive: unknown }).drive = () => ({ files: {
    list: async () => ({ data: { files: [] } }),
    create: async (o: { requestBody: { name: string; mimeType?: string } }) => { const id = `UJIL${String(log.length + 1).padStart(10, '0')}`; log.push(`create:${o.requestBody.name}`); return { data: { id, name: o.requestBody.name, size: '10' } } },
    update: async (o: { fileId: string }) => { log.push(`update:${o.fileId}`); if (gagalUpdate) throw Object.assign(new Error('x'), { code: gagalUpdate }); return { data: { id: o.fileId, size: '11', ...sesudahUpdate } } },
  } })
  const B = await import('../lib/data/buku-besar-aset')
  const L = await import('../lib/data/bba-laporan')
  const T = await import('../lib/services/drive-tujuan')
  const [u] = await k.query('SELECT id FROM users ORDER BY id LIMIT 1') as [Array<{ id: number }>, unknown]
  try {
    const belum = await L.kirimLaporanKeDrive(true)
    ok('D1 folder induk belum diatur → tidak mencoba apa pun', belum.status === 'belum-diatur' && log.length === 0)
    await T.aturFolderInduk('UJILINDUK00000001')
    await B.createAset({ tahun_anggaran: 2066, uraian: 'UJIL laptop', sumber_anggaran: 'BLUD', vol: 1, harga: 1000 }, Number(u[0].id))
    const pertama = await L.kirimLaporanKeDrive(false)
    ok('D2 putaran cron pertama: isi baru terlihat, MENUNGGU 2 menit diam (belum dikirim)', pertama.status === 'selesai' && pertama.dikirim.length === 0 && !log.some(x => x.startsWith('create:BBA')))
    const paksa = await L.kirimLaporanKeDrive(true)
    const arsip = await k.query("SELECT nama FROM drive_arsip WHERE file_id LIKE 'UJIL%'") as unknown as [Array<{ nama: string }>]
    ok('D3 Kirim sekarang: workbook 2066 di subfolder tahun + KIB dibuat baru, tercatat di manifest', paksa.status === 'selesai' && paksa.dikirim.includes('BBA 2066 — Rencana s.d. Pengadaan.xlsx')
      && log.includes('create:2066') && arsip[0].some(a => a.nama === 'BBA 2066 — Rencana s.d. Pengadaan.xlsx'), JSON.stringify([paksa, log]))
    const sebelum = log.length
    const ulang = await L.kirimLaporanKeDrive(true)
    ok('D4 isi tidak berubah → tidak ada unggahan (paksa pun)', ulang.status === 'selesai' && ulang.dikirim.length === 0 && log.length === sebelum)
    await B.createAset({ tahun_anggaran: 2066, uraian: 'UJIL kursi', sumber_anggaran: 'BLUD', vol: 1, harga: 1 }, Number(u[0].id))
    await L.kirimLaporanKeDrive(true)
    ok('D5 isi berubah → berkas yang SAMA ditimpa (update), bukan berkas baru', log.slice(sebelum).some(x => x.startsWith('update:UJIL')) && !log.slice(sebelum).some(x => x.startsWith('create:BBA 2066')))
    await B.createAset({ tahun_anggaran: 2066, uraian: 'UJIL meja', sumber_anggaran: 'BLUD', vol: 1, harga: 1 }, Number(u[0].id))
    gagalUpdate = 404
    const n404 = log.length
    await L.kirimLaporanKeDrive(true)
    ok('D6 berkas di Drive sudah dihapus (404) → dibuat baru', log.slice(n404).some(x => x.startsWith('create:BBA 2066')))
    await B.createAset({ tahun_anggaran: 2066, uraian: 'UJIL lemari', sumber_anggaran: 'BLUD', vol: 1, harga: 1 }, Number(u[0].id))
    gagalUpdate = 403
    const g = await L.kirimLaporanKeDrive(true)
    const st = await L.bacaStatusDrive()
    ok('D7 Drive menolak → gagal disebut, tanda tetap (sidik terkirim tidak maju), status terakhir merah', g.status === 'selesai' && g.gagal.length === 1
      && st.berkas['rencana:2066'].sidik_terkirim !== st.berkas['rencana:2066'].sidik_terlihat && st.terakhir?.ok === false)
    gagalUpdate = null
    await L.kirimLaporanKeDrive(true)
    await B.createAset({ tahun_anggaran: 2066, uraian: 'UJIL rak', sumber_anggaran: 'BLUD', vol: 1, harga: 1 }, Number(u[0].id))
    sesudahUpdate = { trashed: true }
    const nSampah = log.length
    await L.kirimLaporanKeDrive(true)
    ok('D9 berkas lama di tempat sampah Drive → dibuat berkas baru', log.slice(nSampah).some(x => x.startsWith('create:BBA 2066')), JSON.stringify(log.slice(nSampah)))
    await B.createAset({ tahun_anggaran: 2066, uraian: 'UJIL loker', sumber_anggaran: 'BLUD', vol: 1, harga: 1 }, Number(u[0].id))
    sesudahUpdate = { parents: ['FOLDER-INDUK-LAMA'] }
    const nPindah = log.length
    await L.kirimLaporanKeDrive(true)
    ok('D10 berkas lama tidak lagi di folder tujuan (induk diganti) → dibuat berkas baru', log.slice(nPindah).some(x => x.startsWith('create:BBA 2066')), JSON.stringify(log.slice(nPindah)))
    sesudahUpdate = {}
    // Pengirim lain sedang memegang kunci → langsung "sibuk", tidak menunggu sampai lock wait timeout.
    await k.query('START TRANSACTION')
    await k.query("SELECT version FROM blud_locks WHERE entity = 'bba_drive' AND key_id = 'kirim' FOR UPDATE")
    const mulai = Date.now()
    const sibuk = await L.kirimLaporanKeDrive(true)
    const lama = Date.now() - mulai
    await k.query('ROLLBACK')
    ok('D11 kunci pengirim sedang dipegang → status sibuk tanpa menunggu', sibuk.status === 'sibuk' && lama < 5000, `${JSON.stringify(sibuk)} ${lama} ms`)
    const aktif = await L.kunciBerkasAktif()
    const akhir = await L.kirimLaporanKeDrive(true)
    ok('D12 tahun berrencana dijaga, tahun tanpa rencana & penawaran tidak; hasil kirim menyebut berkas yang diperiksa',
      aktif.has('rencana:2066') && aktif.has('kib') && !aktif.has('rencana:1999')
      && akhir.status === 'selesai' && akhir.diperiksa.includes('BBA 2066 — Rencana s.d. Pengadaan.xlsx'), JSON.stringify([[...aktif], akhir]))
    // Laporan pemakai 2026-11-30: surat penawaran dicatat tanpa rencana → harus sampai ke Drive. Kini lewat berkasnya sendiri.
    const [adaW] = await k.query('SELECT COUNT(*) AS n FROM bba_penawaran') as [Array<{ n: number }>, unknown]
    const [mp] = await k.query('SELECT COALESCE(MAX(id), 0) AS m FROM bba_drive_potret') as [Array<{ m: number }>, unknown]
    await k.query("INSERT INTO bba_penawaran (rekanan, nomor_surat, tgl_surat) VALUES ('UJIL Rekanan', 'UJIL-1', '2066-01-02')")
    try {
      const nW = log.length
      const h = await L.kirimLaporanKeDrive(true)
      ok(`D13 surat penawaran baru → "BBA — Penawaran Rekanan.xlsx" dijaga & terkirim di akar folder laporan; buku 2066 TIDAK dikirim ulang (${Number(adaW[0].n)} surat lain)`,
        (await L.kunciBerkasAktif()).has('penawaran') && h.status === 'selesai' && h.dikirim.includes('BBA — Penawaran Rekanan.xlsx')
        && !h.dikirim.includes('BBA 2066 — Rencana s.d. Pengadaan.xlsx') && log.slice(nW).length > 0, JSON.stringify(h))
      // Pengaman berkas Penawaran (md5, tahan, potret, tinjauan) diuji di test-bba-drive-balik bagian F — Drive tiruannya berrevisi.
    } finally {
      await k.query("DELETE FROM bba_penawaran WHERE rekanan = 'UJIL Rekanan'")
      // Potret kotak pasir saja: rencana:2066 seluruhnya, penawaran hanya yang lahir di uji ini (L92).
      await k.query("DELETE FROM bba_drive_potret WHERE kunci = 'rencana:2066' OR (kunci = 'penawaran' AND id > ?)", [Number(mp[0].m)])
    }
  } finally {
    ;(google as unknown as { drive: unknown }).drive = asli
    await bersih()
    for (const s of simpanan) await k.query('INSERT INTO app_config (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)', [s.key, s.value])
    const [x] = await k.query("SELECT COUNT(*) AS n FROM buku_besar_aset WHERE tahun_anggaran = 2066 AND uraian LIKE 'UJIL%'") as [Array<{ n: number }>, unknown]
    ok('D8 kotak pasir bersih, app_config dikembalikan', Number(x[0].n) === 0)
    await k.end()
  }
}

{
  // Janji "paling lambat" di layar = jadwal cron + jeda diam, dari konstanta — dulu angka mati "± 7 menit".
  const unduh = sumber('app/(dashboard)/buku-besar-aset/_components/UnduhBuku.tsx'), panduan = sumber('docs/panduan/PANDUAN-instalasi-prima.md')
  const baris = panduan.split('\n'), iPasang = baris.findIndex(b => b.includes("'PRIMA - laporan BBA ke Drive' 'bba-drive'"))
  ok('E1 jadwal Drive: 2 menit + diam 2 menit = paling lambat 4; layar memakai konstantanya; panduan memasang jadwal yang sama',
    JADWAL_CRON_DRIVE_MENIT === 2 && PALING_LAMBAT_DRIVE_MENIT === JADWAL_CRON_DRIVE_MENIT + JEDA_DIAM_MS / 60_000 && PALING_LAMBAT_DRIVE_MENIT === 4
    && unduh.includes('± {PALING_LAMBAT_DRIVE_MENIT} menit') && !/±\s*\d+\s*menit/.test(unduh)
    && iPasang > 0 && baris[iPasang + 1].includes(`New-TimeSpan -Minutes ${JADWAL_CRON_DRIVE_MENIT})`))
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`)
if (gagal.length) { console.log(gagal.map(g => `  - ${g}`).join('\n')); process.exit(1) }
process.exit(0)
