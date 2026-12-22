#!/usr/bin/env npx tsx
// scripts/test-bba-hapus-permanen.mts — Buku Aset §24: pilihan Tambahkan / Perbarui di Impor KIB, bukti cadangan,
// dan hapus permanen register (halaman Pengaturan, khusus Admin).
// Konsep: docs/konsep/bba/CONCEPT-bba-buku-aset.md §24.
// Jalankan: npx tsx --env-file=.env.local scripts/test-bba-hapus-permanen.mts
// Bagian D memakai MySQL sungguhan (kotak pasir 2085, data berawalan "UJIH"), dibersihkan otomatis.
// Tanpa MySQL bagian D GAGAL — bukan dilewati diam-diam.
import { readFileSync } from 'node:fs'
import mysql from 'mysql2/promise'
import ExcelJS from 'exceljs'
import { rencanakanImpor, rencanaTulis, PILIHAN_IMPOR_BAWAAN, type AsetRingan } from '../lib/bba/aset'
import { nilaiBukti, kunciBukti, KODE_BUKTI } from '../lib/bba/cadangan'
import { ringkasHapus, alasanTolakHapus, akibatHapus, adaSaringan, ALASAN_HAPUS_MIN, MAKS_ID_HAPUS, type AsetHapus } from '../lib/bba/hapus-permanen'
import { tulisBukuCadangan, NAMA_LEMBAR_ISIAN } from '../lib/bba/cadangan-excel'
import { bacaWorkbookKib, type AsetBaca, type HasilBacaKib } from '../lib/bba/kib-baca'
import { PENGATURAN_BAWAAN } from '../lib/bba/pengaturan'
import { TEKS_KONDISI_KIB } from '../lib/bba/kib'
import type { AsetKerja } from '../lib/bba/lembar-excel'
import { PilihanImporSchema, HapusPermanenSchema, SaringanHapusSchema } from '../lib/data/bba-aset-schemas'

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

const KODE = 'K.2016-1.3.2.05'
const aset = (o: Partial<AsetRingan> & { id: number }): AsetRingan => ({
  golongan: 'B', kode_barang: null, register: null, kunci_impor: null, kode_objek: '1.3.2.05', tahun_perolehan: 2016, nama_resmi: 'KURSI RODA', nama: null,
  lokasi_id: null, harga: 1_500_000, asal_usul: 'Pembelian', keterangan: null, kondisi: 'B', kondisi_sumber: 'IMPOR', kib: {}, status: 'AKTIF', penerimaan_id: null,
  kondisi_tgl: null, version: 0, barang_id: null, ...o,
} as AsetRingan)
const reg = (r: string) => ({ kode_barang: KODE, register: r, kunci_impor: `${KODE}|${r}` })
const baca = (r: string, o: Partial<AsetBaca> = {}): AsetBaca => ({
  golongan: 'B', lembar: 'KIBB', baris: 9, kunci: `${KODE}|${r}`, kode_barang: KODE, register: r, kode_objek: '1.3.2.05',
  tahun_perolehan: 2016, nama_resmi: 'KURSI RODA', harga: 1_500_000, asal_usul: 'Pembelian', keterangan: null, kondisi: 'B', kib: {}, ...o,
})

console.log('A. Aturan murni (lib/bba/aset.ts, cadangan.ts, hapus-permanen.ts)')
{
  // 1 = sama · 2 = harga berubah · 3 = tak ada di berkas (calon ganti nomor) · 9 = barang diterima, belum teregister (tahun & harga lain)
  const lama = [aset({ id: 1, ...reg('000001') }), aset({ id: 2, ...reg('000002') }), aset({ id: 3, ...reg('000003') }),
    aset({ id: 9, penerimaan_id: 5, tahun_perolehan: 2026, harga: 9_000_000, nama_resmi: 'Tensimeter digital' })]
  const berkas = [baca('000001'), baca('000002', { harga: 1_750_000 }), baca('000030'),
    baca('000090', { tahun_perolehan: 2026, harga: 9_000_000, nama_resmi: 'TENSIMETER' }), baca('000050', { tahun_perolehan: 2020, harga: 123, nama_resmi: 'MEJA' })]
  const r = rencanakanImpor(lama, berkas)
  ok('A0 rencana penuh: 1 berubah, 1 cocok (barang diterima), 1 calon ganti nomor, 2 baru (salah satunya calon)',
    r.berubah.length === 1 && r.cocok.length === 1 && r.calon.length === 1 && r.baru.length === 2, JSON.stringify({ b: r.berubah.length, c: r.cocok.length, k: r.calon.length, n: r.baru.length }))
  const tambah = rencanaTulis(r, PILIHAN_IMPOR_BAWAAN)
  ok('A1 bawaan = Tambahkan saja: catatan yang ada tidak disentuh (berubah, cocok, pasangan kosong)',
    PILIHAN_IMPOR_BAWAAN.tambah === true && PILIHAN_IMPOR_BAWAAN.perbarui === false
    && tambah.berubah.length === 0 && tambah.cocok.length === 0 && tambah.dipasangkan.length === 0)
  ok('A2 Tambahkan saja: register yang benar-benar baru masuk; yang calon ganti nomor dan yang mengisi barang diterima DITAHAN',
    tambah.baru.map(b => b.register).join() === '000050' && tambah.ditahan.map(b => b.register).sort().join() === '000030,000090',
    `${tambah.baru.map(b => b.register)} | ${tambah.ditahan.map(b => b.register)}`)
  const keduanya = rencanaTulis(r, { tambah: true, perbarui: true })
  ok('A3 Tambahkan + Perbarui = perilaku lama: semuanya ditulis, tidak ada yang ditahan',
    keduanya.baru.length === 2 && keduanya.berubah.length === 1 && keduanya.cocok.length === 1 && keduanya.ditahan.length === 0)
  const perbarui = rencanaTulis(r, { tambah: false, perbarui: true })
  ok('A4 Perbarui saja: register baru tidak masuk, yang berubah dan yang mengisi barang diterima ditulis',
    perbarui.baru.length === 0 && perbarui.berubah.length === 1 && perbarui.cocok.length === 1 && perbarui.ditahan.length === 0)
  const kosong = rencanaTulis(r, { tambah: false, perbarui: false })
  ok('A5 keduanya mati: tidak ada yang ditulis', kosong.baru.length + kosong.berubah.length + kosong.cocok.length + kosong.dipasangkan.length + kosong.ditahan.length === 0)
  const pasang = rencanakanImpor(lama, berkas, [{ aset_id: 3, kunci: `${KODE}|000030` }])
  ok('A6 pasangan nomor hanya ditulis bersama Perbarui; tanpa itu barisnya ditahan, bukan jadi aset baru',
    rencanaTulis(pasang, { tambah: true, perbarui: true }).dipasangkan.length === 1
    && rencanaTulis(pasang, PILIHAN_IMPOR_BAWAAN).dipasangkan.length === 0
    && rencanaTulis(pasang, PILIHAN_IMPOR_BAWAAN).ditahan.some(b => b.register === '000030')
    && !rencanaTulis(pasang, PILIHAN_IMPOR_BAWAAN).baru.some(b => b.register === '000030'))
}
ok('A7 bukti cadangan: tidak ada → TIDAK_ADA · sidik beda → BASI · sidik sama → ADA; kuncinya per orang',
  nilaiBukti(null, '3:1:6:x') === 'TIDAK_ADA' && nilaiBukti('', '3:1:6:x') === 'TIDAK_ADA' && nilaiBukti('3:1:6:x', '3:2:6:y') === 'BASI'
  && nilaiBukti('3:1:6:x', '3:1:6:x') === 'ADA' && kunciBukti(7) !== kunciBukti(8) && KODE_BUKTI.BASI === 'CADANGAN_BASI' && KODE_BUKTI.TIDAK_ADA === 'CADANGAN_WAJIB')
{
  const rows: AsetHapus[] = [
    { id: 1, golongan: 'B', nama: 'Kursi roda IGD', nama_resmi: 'KURSI RODA', register: '000001', status: 'AKTIF', penerimaan_id: null, harga: 1_000 },
    { id: 2, golongan: 'B', nama: null, nama_resmi: 'TENSIMETER', register: null, status: 'AKTIF', penerimaan_id: 4, harga: 2_000 },
    { id: 3, golongan: 'C', nama: null, nama_resmi: 'GEDUNG IGD', register: '000001', status: 'AKTIF', penerimaan_id: null, harga: 50_000 },
    { id: 4, golongan: 'A', nama: null, nama_resmi: 'TANAH', register: '000001', status: 'DIHAPUS', penerimaan_id: null, harga: 7_000 },
  ]
  const ruj = new Map([[1, { sasaran: ['BBA-000009 (2026)'], gedung: [] }], [3, { sasaran: [], gedung: ['IGD', 'Poli'] }], [2, { sasaran: [], gedung: [] }]])
  const r = ringkasHapus(rows, ruj)
  ok('A8 ringkasan: jumlah, nilai, per golongan (urut A–F), dari barang diterima, sudah ber-SK, dan yang masih dirujuk',
    r.jumlah === 4 && r.nilai === 60_000 && r.perGolongan.map(g => `${g.golongan}${g.jumlah}:${g.nilai}`).join() === 'A1:7000,B2:3000,C1:50000'
    && r.dariPenerimaan === 1 && r.dihapusSk === 1 && r.dirujuk.map(d => d.id).join() === '1,3' && r.dirujuk[0].label === 'Kursi roda IGD reg. 000001', JSON.stringify(r))
  const p = { alasan: 'impor ganda dari berkas salah', jumlah_diketik: 4, lepas_tautan: false }
  ok('A9 penolakan berurutan: kosong → alasan (spasi tidak dihitung) → jumlah yang diketik → masih dirujuk → lolos dengan Lepas tautan',
    alasanTolakHapus(ringkasHapus([]), p)?.kode === 'KOSONG'
    && alasanTolakHapus(r, { ...p, alasan: '   pendek   ' })?.kode === 'ALASAN' && 'x'.repeat(ALASAN_HAPUS_MIN - 1).length < ALASAN_HAPUS_MIN
    && alasanTolakHapus(r, { ...p, jumlah_diketik: 3 })?.kode === 'JUMLAH_BEDA'
    && alasanTolakHapus(r, p)?.kode === 'MASIH_DIRUJUK'
    && alasanTolakHapus(r, { ...p, lepas_tautan: true }) === null
    && alasanTolakHapus(ringkasHapus(rows.slice(1, 2)), { ...p, jumlah_diketik: 1 }) === null)
  const akibat = akibatHapus(r).join(' | ')
  ok('A10 akibat disebut: riwayat ikut, unit kembali ke antrean, SK ikut hilang, rencana & ruangan kehilangan tautan, masuk lagi lewat impor',
    /beserta riwayatnya/.test(akibat) && /kembali ke antrean/.test(akibat) && /SK-nya ikut hilang/.test(akibat) && /kehilangan aset sasarannya/.test(akibat)
    && /tidak bergedung/.test(akibat) && /Impor KIB berikutnya/.test(akibat)
    && !/antrean/.test(akibatHapus(ringkasHapus(rows.slice(0, 1))).join(' ')))
  ok('A11 saringan kosong dikenali (tombolnya berbunyi "seluruh Buku Aset")', !adaSaringan({}) && !adaSaringan({ q: undefined }) && adaSaringan({ golongan: 'B' }) && adaSaringan({ q: 'x' }))
}
{
  const bawaan = PilihanImporSchema.safeParse({})
  const hapus = (o: Record<string, unknown>) => HapusPermanenSchema.safeParse({ step: 'hapus', sasaran: { ids: [1] }, alasan: 'impor ganda berkas salah', jumlah_diketik: 1, ...o })
  ok('A12 skema: pilihan impor tak dikirim = Tambahkan saja (tab lama tidak bisa menimpa); keduanya mati ditolak',
    bawaan.success && bawaan.data.tambah === true && bawaan.data.perbarui === false
    && PilihanImporSchema.safeParse({ tambah: '0', perbarui: '1' }).success && !PilihanImporSchema.safeParse({ tambah: '0', perbarui: '0' }).success
    && !PilihanImporSchema.safeParse({ perbarui: 'ya' }).success)
  ok('A13 skema hapus: alasan minimal, jumlah ≥ 1, id dibatasi, saringan ketat (kunci asing ditolak), Lepas tautan bawaannya TIDAK',
    hapus({}).success && (hapus({}) as { data: { lepas_tautan: boolean } }).data.lepas_tautan === false
    && !hapus({ alasan: 'pendek' }).success && !hapus({ jumlah_diketik: 0 }).success
    && !hapus({ sasaran: { ids: [] } }).success && !hapus({ sasaran: { ids: Array.from({ length: MAKS_ID_HAPUS + 1 }, (_, i) => i + 1) } }).success
    && hapus({ sasaran: { saringan: {} } }).success && !hapus({ sasaran: { saringan: { status: 'SEMUA' } } }).success
    && !SaringanHapusSchema.safeParse({ golongan: 'B', asing: 1 }).success && SaringanHapusSchema.safeParse({ tahun: '2016', asal: 'BERKAS' }).success)
}

console.log('\nB. Berkas cadangan (lib/bba/cadangan-excel.ts) — ditulis lalu dibaca balik pembaca Impor KIB')
{
  const kerja = (o: Partial<AsetKerja> & { id: number }): AsetKerja => ({ ...aset(o), ...o } as AsetKerja)
  const rows: AsetKerja[] = [
    kerja({ id: 1, kode_barang: 'UJIH.01.2016-1.3.2.05.02', register: '000001', kunci_impor: 'UJIH.01.2016-1.3.2.05.02|000001', nama: 'Kursi roda IGD', lokasi_nama: 'IGD', barang_nama: 'Kursi Roda', kondisi: 'RR', kondisi_sumber: 'CEK', kondisi_tgl: '2026-10-01', kib: { merk: 'GEA' } }),
    kerja({ id: 2, kode_barang: 'UJIH.01.2016-1.3.2.05.02', register: '000002', kunci_impor: 'UJIH.01.2016-1.3.2.05.02|000002', harga: 2_250_000.5 }),
    kerja({ id: 3, golongan: 'C', kode_barang: 'UJIH.01.1984-1.3.3.01.01', register: '000001', kunci_impor: 'UJIH.01.1984-1.3.3.01.01|000001', nama_resmi: 'GEDUNG IGD', tahun_perolehan: 1984, harga: 900_000_000, kondisi: 'RB' }),
    kerja({ id: 4, penerimaan_id: 7, nama_resmi: 'Tensimeter baru', harga: 800_000 }),
    kerja({ id: 5, kode_barang: 'UJIH.01.2010-1.3.2.05.02', register: '000009', kunci_impor: 'UJIH.01.2010-1.3.2.05.02|000009', status: 'DIHAPUS', hapus_sk_nomor: 'SK/12/2025', hapus_sk_tgl: '2025-12-01' }),
  ]
  const wb = new ExcelJS.Workbook()
  const hasil = tulisBukuCadangan(wb, rows, PENGATURAN_BAWAAN, '2026-12-09', '2026-12-09 10:00 WIB')
  const wb2 = new ExcelJS.Workbook()
  await wb2.xlsx.load(await wb.xlsx.writeBuffer() as ArrayBuffer)
  const balik = bacaWorkbookKib(wb2)
  ok('B1 lembar KIB hanya memuat buku resmi (aktif & teregister); belum teregister dan yang dihapus SK tidak ikut',
    hasil.resmi === 3 && hasil.semua === 5 && wb2.worksheets.map(w => w.name).join() === `KIBB,KIBC,${NAMA_LEMBAR_ISIAN}`, wb2.worksheets.map(w => w.name).join())
  ok('B2 dibaca balik pembaca Impor KIB tanpa masalah: kunci, nama resmi, harga sama dengan isi buku; kondisi ikut bila lembarnya punya kolom itu (KIB C)',
    balik.masalah.length === 0 && balik.aset.length === 3
    && balik.aset.map(a => a.kunci).sort().join() === rows.filter(r => [1, 2, 3].includes(r.id)).map(r => r.kunci_impor).sort().join()
    && balik.aset.find(a => a.register === '000002' && a.golongan === 'B')?.harga === 2_250_000.5
    && balik.aset.find(a => a.golongan === 'C')?.nama_resmi === 'GEDUNG IGD' && balik.aset.find(a => a.golongan === 'C')?.kondisi === 'RB',
    `${balik.masalah.join(' / ')} · ${balik.aset.length}`)
  ok('B3 pembaca melewati lembar Isian PRIMA (bukan lembar KIB, tanpa peringatan)',
    balik.lembar.map(l => l.nama).join() === 'KIBB,KIBC' && !balik.peringatan.some(p => p.includes(NAMA_LEMBAR_ISIAN)))
  const isian = wb2.getWorksheet(NAMA_LEMBAR_ISIAN)!
  const teks: string[] = []
  isian.eachRow(r => teks.push((r.values as unknown[]).map(v => (v == null ? '' : String(v))).join('|')))
  const semua = teks.join('\n')
  // KIB B bentuk provinsi tidak punya kolom kondisi — kondisi peralatan hanya tersimpan di lembar ini.
  ok('B4 lembar Isian PRIMA memuat SEMUA register termasuk yang tidak kembali lewat impor: nama sehari-hari, ruangan, barang, kondisi & hasil cek, SK, asal',
    balik.aset.find(a => a.register === '000001' && a.golongan === 'B')?.kondisi === null
    && ['Kursi roda IGD', 'IGD', 'Kursi Roda', TEKS_KONDISI_KIB.RR, 'Dicek di PRIMA', 'Tensimeter baru', 'Barang diterima', 'DIHAPUS', 'SK/12/2025'].every(t => semua.includes(t))
    && teks.filter(t => /\|(AKTIF|DIHAPUS)\|/.test(t)).length === 5, semua.slice(0, 400))
}

console.log('\nC. Sambungan: server, route, dan layar')
const dAset = tanpaKomentar(sumber('lib/data/bba-aset.ts')), bSimpan = badan(dAset, 'simpanImpor')
ok('C1 simpanImpor: kunci impor → rencana penuh → rencanaTulis(pilihan) → bukti cadangan HANYA bila ada catatan yang ditimpa → baru menulis',
  urut(bSimpan, "acquireBludLock(tx, 'bba_aset_impor', 'semua')", 'const rencana = rencanaTulis(penuh, pilihan);',
    'if (rencana.berubah.length + rencana.cocok.length + rencana.dipasangkan.length > 0) await pastikanBukti(tx, userId);', 'INSERT INTO bba_aset')
  && bSimpan.includes('pilihan.perbarui ? pasangan : []') && bSimpan.includes('pilihan: PilihanImpor = PILIHAN_IMPOR_BAWAAN'))
const rImpor = tanpaKomentar(sumber('app/api/buku-besar-aset/aset/impor/route.ts'))
ok('C2 route impor: pilihan lewat PilihanImporSchema, diteruskan ke simpanImpor; bukti ditolak 409 dengan kodenya',
  rImpor.includes('PilihanImporSchema.safeParse(') && rImpor.includes('simpanImpor(hasil, g.session.userId, nama, pasangan, pilihan.data)')
  && /err instanceof BuktiCadanganError\) return NextResponse\.json\(\{ ok: false, code: err\.kode, message: err\.message \}, \{ status: 409 \}\)/.test(rImpor))
const dHapus = tanpaKomentar(sumber('lib/data/bba-hapus-permanen.ts')), bHapus = badan(dHapus, 'hapusPermanen')
ok('C3 hapusPermanen: Admin → kunci impor → bukti → rencana dikunci → register dikunci → rujukan dibaca ulang → aturan tolak → baru menghapus',
  urut(bHapus, "if (!bolehBatalkanFinal(role)) throw new HapusPermanenError('KHUSUS_ADMIN'", "acquireBludLock(tx, 'bba_aset_impor', 'semua')", 'await pastikanBukti(tx, userId);',
    'FROM buku_besar_aset WHERE id IN (${awal.rencana}) ORDER BY id FOR UPDATE', 'const rows = await bacaBaris(tx, ids, true);',
    'const kini = rows.length ? await bacaRujukan(tx, rows.map(r => r.id)) : awal;', 'const tolak = alasanTolakHapus(ringkas, input);',
    'if (tolak) throw new HapusPermanenError(tolak.kode, tolak.pesan, ringkas);', 'DELETE FROM bba_aset WHERE id IN (${bagian})'))
ok('C3b tautan dilepas hanya bila aturan sudah meloloskannya (Lepas tautan dicentang): sasaran dihapus, gedung dikosongkan, angka kunci rencana naik',
  urut(bHapus, 'if (tolak) throw', 'DELETE FROM bba_rencana_aset WHERE aset_id IN (${bagian})', 'UPDATE bba_lokasi SET gedung_aset_id = NULL WHERE gedung_aset_id IN (${bagian})',
    'UPDATE buku_besar_aset SET version = version + 1 WHERE id IN (${kini.rencana})', 'DELETE FROM bba_aset WHERE id IN'))
const rHapus = tanpaKomentar(sumber('app/api/buku-besar-aset/aset/hapus-permanen/route.ts'))
ok('C4 route hapus permanen: GET dan POST sama-sama menolak bukan Admin + izin Ubah Buku Aset SEBELUM membaca isian; jejaknya audit sendiri',
  [rHapus.slice(rHapus.indexOf('export async function GET'), rHapus.indexOf('export async function POST')), rHapus.slice(rHapus.indexOf('export async function POST'))]
    .every(b => urut(b, 'const bukan = tolakBukanAdmin(g.session); if (bukan) return bukan;', "tolakKecualiEdit(g.session, 'aset')", 'safeParse('))
  && rHapus.includes('bolehBatalkanFinal(s.role) ? null') && rHapus.includes("eventType: 'BBA_ASET_HAPUS_PERMANEN'") && rHapus.includes('alasan: ${p.data.alasan}'))
const dCad = tanpaKomentar(sumber('lib/data/bba-cadangan.ts')), rCad = tanpaKomentar(sumber('app/api/buku-besar-aset/aset/cadangan/route.ts'))
ok('C5 cadangan: sidik dibaca sebelum DAN sesudah isi buku; bukti dicatat sesudah berkas jadi; route-nya butuh izin Ubah Buku Aset',
  urut(dCad, 'const sidik = await sidikBukuAset();', 'asetAktifLengkap({ denganDihapus: true })', 'if ((await sidikBukuAset()) !== sidik) throw new CadanganBergeserError();',
    'await wb.xlsx.writeBuffer()', 'await catatBukti(userId, sidik);')
  && urut(rCad, "tolakKecualiEdit(g.session, 'aset')", 'susunCadangan(g.session.userId)') && rCad.includes("eventType: 'BBA_ASET_UNDUH'"))
// Tiap bagian sidik menangkap perubahan yang berbeda: COUNT = hapus dua + tambah satu yang jumlah id-nya kebetulan sama; SUM(version) = ubah di detik yang sama.
ok('C5b sidik isi buku memuat jumlah register, jumlah angka kunci, jumlah id, dan waktu ubah terakhir',
  ['CONCAT(COUNT(*),', 'COALESCE(SUM(version), 0)', 'COALESCE(SUM(id), 0)', "DATE_FORMAT(MAX(updated_at), '%Y%m%d%H%i%s')"].every(t => sumber('lib/data/bba-bukti.ts').includes(t)))
ok('C6 bukti diperiksa dari isi buku di bawah kunci, bukan dari kiriman layar',
  /export async function pastikanBukti\(tx: TxSql, userId: number\)[\s\S]*?nilaiBukti\(rows\[0\]\?\.value, await sidikBukuAset\(tx\)\)/.test(tanpaKomentar(sumber('lib/data/bba-bukti.ts')))
  && !rHapus.includes('cadangan:') && !/form\?\.get\('cadangan'\)/.test(rImpor))
ok('C7 jenis audit BBA_ASET_HAPUS_PERMANEN terdaftar, digolongkan retensinya (perubahan data) dan pantauannya',
  sumber('lib/security/auditlog.ts').includes("| 'BBA_ASET_HAPUS_PERMANEN'") && /BBA_ASET_HAPUS_PERMANEN: P/.test(sumber('lib/security/retensi-audit.ts'))
  && /BBA_ASET_HAPUS_PERMANEN: null/.test(sumber('lib/security/pantau-audit.ts')))
const modal = tanpaKomentar(sumber('app/(dashboard)/buku-besar-aset/_components/ModalImporKib.tsx'))
ok('C8 modal impor: pilihan ikut dikirim; pasangan hanya bersama Perbarui; Simpan mati sampai cadangan diunduh; penolakan cadangan mematikannya lagi',
  modal.includes("fd.append('tambah', pilihan.tambah ? '1' : '0'); fd.append('perbarui', pilihan.perbarui ? '1' : '0');")
  && modal.includes("const pasangan = mode.perbarui ? Object.entries(pilihan)") && modal.includes("kirim(berkas, 'simpan', pasangan, mode)")
  && modal.includes("butuhCadangan && !cadangan ? 'Unduh cadangan Excel dulu")
  && modal.includes('disabled={!pratinjau || !!alasanMati || !!sibuk} data-tooltip={alasanMati}')
  && modal.includes("if (r.isi.code === 'CADANGAN_WAJIB' || r.isi.code === 'CADANGAN_BASI') { setCadangan(false); return; }")
  && modal.includes('jumlah(\'baru\') - (mode.perbarui ? asalPasangan.baru : jumlah(\'baruCalon\'))')
  && modal.includes('useState<PilihanImpor>(PILIHAN_IMPOR_BAWAAN)') && modal.includes('{mode.perbarui && p.calon.length > 0 && ('))
const nav = tanpaKomentar(sumber('app/(dashboard)/buku-besar-aset/_components/BbaNav.tsx'))
const hal = tanpaKomentar(sumber('app/(dashboard)/buku-besar-aset/pengaturan/page.tsx'))
ok('C9 tab Pengaturan hanya ditawarkan ke Admin; halamannya menolak yang bukan Admin dan memeriksa sesi',
  nav.includes("...(admin ? ['pengaturan' as const] : [])") && tanpaKomentar(sumber('app/(dashboard)/buku-besar-aset/_components/BbaShell.tsx')).includes('const admin = bolehBatalkanFinal(role);')
  && urut(hal, 'await pastikanSesiHalaman();', "await izinLayarBba('aset')", "if (!bolehBatalkanFinal(role) || !bolehUbah) redirect('/buku-besar-aset');", 'daftarHapus({})'))
const layar = tanpaKomentar(sumber('app/(dashboard)/buku-besar-aset/pengaturan/pengaturan-client.tsx'))
ok('C10 dialog hapus: tombolnya memakai aturan server yang sama + cadangan; isi buku berubah = angka dimuat ulang dan yang diketik dikosongkan',
  layar.includes('alasanTolakHapus(ringkas, { alasan, jumlah_diketik: jumlahDiketik, lepas_tautan: lepas })')
  && layar.includes("!cadangan ? 'Unduh cadangan Excel dulu' : tolak?.pesan") && layar.includes('disabled={sibuk || !!alasanMati} data-tooltip={alasanMati}')
  && layar.includes("if (baru) { setRingkas(baru); setKetik(''); }") && layar.includes("if (kode === 'CADANGAN_WAJIB' || kode === 'CADANGAN_BASI') onCadanganBasi();"))
ok('C11 wewenang khusus tercatat (tampil di Admin Panel) dan route barunya terdaftar di uji pemindai izin',
  /kunci: 'bba-batal', app: APP_BBA, aksi: '[^']*hapus permanen data Buku Aset[^']*', peran: PERAN_PEMBATAL_FINAL/.test(sumber('lib/akses/wewenang-khusus.ts'))
  && sumber('scripts/test-bba-peran.mts').includes("'aset/hapus-permanen/route.ts': \"'aset'\""))

console.log('\nD. MySQL sungguhan (kotak pasir 2085)')
const TAHUN = 2085, UJI = 'UJIH'
let c: mysql.Connection | null = null
try {
  c = await mysql.createConnection({ allowPublicKeyRetrieval: true,
    host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE,
  })
} catch (e) { ok(`D0 MySQL bisa dihubungi (jalankan dengan --env-file=.env.local)`, false, String((e as { code?: string }).code ?? e)) }
if (c) {
  const k = c
  const bersih = async () => {
    await k.query('DELETE FROM bba_rencana_aset WHERE rencana_id IN (SELECT id FROM buku_besar_aset WHERE tahun_anggaran = ?)', [TAHUN])
    await k.query("UPDATE bba_lokasi SET gedung_aset_id = NULL WHERE nama LIKE 'UJIH%'")
    await k.query("DELETE FROM bba_aset WHERE nama_resmi LIKE 'UJIH%' OR kunci_impor LIKE 'UJIH%'")
    await k.query('DELETE FROM buku_besar_aset WHERE tahun_anggaran = ?', [TAHUN])
    await k.query("DELETE FROM bba_lokasi WHERE nama LIKE 'UJIH%'")
  }
  await bersih()
  const D = await import('../lib/data/buku-besar-aset')
  const A = await import('../lib/data/bba-aset')
  const H = await import('../lib/data/bba-hapus-permanen')
  const B = await import('../lib/data/bba-bukti')
  const CD = await import('../lib/data/bba-cadangan')
  const [usr] = await k.query('SELECT id FROM users ORDER BY id LIMIT 1') as [Array<{ id: number }>, unknown]
  const userId = Number(usr[0]?.id ?? 0)
  const satu = async <T,>(q: string, p: unknown[] = []) => ((await k.query(q, p)) as [T[], unknown])[0][0]
  const n = async (q: string, p: unknown[] = []) => Number((await satu<{ n: number }>(q, p))?.n ?? 0)
  const nUji = () => n("SELECT COUNT(*) AS n FROM bba_aset WHERE kunci_impor LIKE 'UJIH%'")
  const baris = async (r: string) => satu<{ id: number; harga: string; version: number; nama: string | null }>('SELECT id, harga, version, nama FROM bba_aset WHERE kunci_impor = ?', [`${KD}|${r}`])
  const KD = 'UJIH.01.2016-1.3.2.05.02', HARGA = 1_234_567, NAMA = 'UJIH KURSI RODA'
  const brs = (r: string, o: Partial<AsetBaca> = {}): AsetBaca => ({
    golongan: 'B', lembar: 'KIBB', baris: 9, kunci: `${KD}|${r}`, kode_barang: KD, register: r, kode_objek: '1.3.2.05.02',
    tahun_perolehan: 2016, nama_resmi: NAMA, harga: HARGA, asal_usul: 'Pembelian', keterangan: null, kondisi: 'B', kib: {}, ...o,
  })
  const berkas = (...a: AsetBaca[]) => ({ aset: a, lembar: [], masalah: [], peringatan: [], kop: null }) as unknown as HasilBacaKib
  const KUNCI = kunciBukti(userId)
  const buktiAsli = await satu<{ value: string | null }>('SELECT value FROM app_config WHERE `key` = ?', [KUNCI])
  const buangBukti = () => k.query('DELETE FROM app_config WHERE `key` = ?', [KUNCI])
  const PERBARUI = { tambah: true, perbarui: true }
  try {
    await buangBukti()
    const h1 = await A.simpanImpor(berkas(brs('000001'), brs('000002'), brs('000003')), userId, 'UJIH.xlsx')
    ok('D1 impor pertama dengan pilihan bawaan (Tambahkan saja): register baru masuk tanpa perlu cadangan',
      h1.baru === 3 && h1.ditahan === 0 && h1.dilewati === 0 && await nUji() === 3, JSON.stringify(h1))

    const sebelum = await baris('000001')
    const h2 = await A.simpanImpor(berkas(brs('000001', { harga: 2_000_000 }), brs('000002'), brs('000003'), brs('000004', { tahun_perolehan: 2020, harga: 5 })), userId, 'UJIH.xlsx')
    const sesudah = await baris('000001')
    ok('D2 Tambahkan saja TIDAK menimpa: harga dan angka kunci catatan lama utuh, register baru tetap masuk, yang berbeda dilaporkan dilewati',
      h2.baru === 1 && h2.berubah === 0 && h2.dilewati === 1 && Number(sesudah?.harga) === HARGA && sesudah?.version === sebelum?.version && await nUji() === 4, JSON.stringify(h2))

    const tanpa = await coba(() => A.simpanImpor(berkas(brs('000001', { harga: 2_000_000 })), userId, 'UJIH.xlsx', [], PERBARUI))
    ok('D3 Perbarui tanpa cadangan → CADANGAN_WAJIB; tidak ada yang ditulis',
      tanpa instanceof B.BuktiCadanganError && tanpa.kode === 'CADANGAN_WAJIB' && Number((await baris('000001'))?.harga) === HARGA, String(tanpa))

    const sama = await coba(() => A.simpanImpor(berkas(brs('000001'), brs('000002')), userId, 'UJIH.xlsx', [], PERBARUI))
    ok('D4 Perbarui yang tidak menimpa apa pun (isi berkas sama) tidak menuntut cadangan', !(sama instanceof Error) && sama.berubah === 0 && sama.sama === 2, String(sama))

    const cad = await CD.susunCadangan(userId)
    const wbC = new ExcelJS.Workbook(); await wbC.xlsx.load(cad.buffer)
    const balik = bacaWorkbookKib(wbC)
    ok('D5 berkas cadangan dari basis data: lembar KIB terbaca balik dan memuat register uji; bukti tercatat untuk orang itu',
      balik.masalah.length === 0 && ['000001', '000002', '000003', '000004'].every(r => balik.aset.some(a => a.kunci === `${KD}|${r}`))
      && cad.nama.startsWith('Cadangan-Buku-Aset-') && await B.buktiMasihBerlaku(userId), balik.masalah.join(' / '))

    const h3 = await A.simpanImpor(berkas(brs('000001', { harga: 2_000_000 })), userId, 'UJIH.xlsx', [], PERBARUI)
    const s3 = await baris('000001')
    ok('D6 dengan cadangan, Perbarui menimpa: harga berganti, angka kunci naik, riwayat IMPOR mencatat sebelum → sesudah',
      h3.berubah === 1 && Number(s3?.harga) === 2_000_000 && s3!.version === sebelum!.version + 1
      && await n("SELECT COUNT(*) AS n FROM bba_aset_riwayat WHERE aset_id = ? AND jenis = 'IMPOR' AND sebelum IS NOT NULL", [s3!.id]) === 1, JSON.stringify(h3))

    const basi = await coba(() => A.simpanImpor(berkas(brs('000002', { harga: 3_000_000 })), userId, 'UJIH.xlsx', [], PERBARUI))
    ok('D7 cadangan yang sama tidak berlaku lagi sesudah buku berubah → CADANGAN_BASI; catatannya utuh',
      basi instanceof B.BuktiCadanganError && basi.kode === 'CADANGAN_BASI' && Number((await baris('000002'))?.harga) === HARGA && !(await B.buktiMasihBerlaku(userId)), String(basi))

    // 000003 tidak ada di berkas, 000030 register baru sejenis → calon "nomornya berubah".
    const h4 = await A.simpanImpor(berkas(brs('000001', { harga: 2_000_000 }), brs('000002'), brs('000004', { tahun_perolehan: 2020, harga: 5 }), brs('000030')), userId, 'UJIH.xlsx')
    ok('D8 Tambahkan saja menahan register baru yang mungkin milik catatan lama (nomor berubah) — tidak lahir kembarannya',
      h4.baru === 0 && h4.ditahan === 1 && (await baris('000030')) === undefined && await nUji() === 4, JSON.stringify(h4))
    await CD.susunCadangan(userId)
    const h5 = await A.simpanImpor(berkas(brs('000001', { harga: 2_000_000 }), brs('000002'), brs('000004', { tahun_perolehan: 2020, harga: 5 }), brs('000030')), userId, 'UJIH.xlsx',
      [{ aset_id: (await baris('000003'))!.id, kunci: `${KD}|000030` }], PERBARUI)
    ok('D9 dengan Perbarui + pasangan, catatan lama mendapat nomor barunya (jumlah register tetap)',
      h5.dipasangkan === 1 && h5.baru === 0 && (await baris('000003')) === undefined && (await baris('000030')) !== undefined && await nUji() === 4, JSON.stringify(h5))

    // ─── Hapus permanen ───
    const idPer = async (r: string) => (await baris(r))!.id
    const [lok] = await k.query("INSERT INTO bba_lokasi (nama) VALUES ('UJIH Ruang Uji')") as [{ insertId: number }, unknown]
    const [gd] = await k.query(`INSERT INTO bba_aset (golongan, kode_barang, register, kunci_impor, tahun_perolehan, nama_resmi, kib, harga) VALUES ('C', 'UJIH.01.1984-1.3.3.01', '000001', 'UJIH.01.1984-1.3.3.01|000001', 1984, 'UJIH GEDUNG', '{}', 900)`) as [{ insertId: number }, unknown]
    await k.query('UPDATE bba_lokasi SET gedung_aset_id = ? WHERE id = ?', [gd.insertId, lok.insertId])
    const S = await idPer('000001')
    const rencana = await D.createAset({ tahun_anggaran: TAHUN, uraian: `${UJI} Servis kursi roda`, sumber_anggaran: 'BLUD', vol: 1, harga: 1, jenis_rencana: 'PEMELIHARAAN', aset_sasaran: [S] }, userId)
    const vRencana = async () => Number((await satu<{ version: number }>('SELECT version FROM buku_besar_aset WHERE id = ?', [rencana.id]))?.version)
    const dasar = { alasan: 'data uji salah masuk', lepas_tautan: false }
    const sasaranDua = { ids: [S, gd.insertId] }

    const pra = await H.pratinjauHapus(sasaranDua)
    ok('D10 pratinjau tidak menulis dan menyebut yang masih dirujuk (rencana & ruangan)',
      pra.jumlah === 2 && pra.dirujuk.length === 2 && pra.dirujuk.some(d => d.sasaran.some(s => s.includes(rencana.canonical_id))) && pra.dirujuk.some(d => d.gedung.includes('UJIH Ruang Uji'))
      && await nUji() === 5, JSON.stringify(pra))

    const bukan = await coba(() => H.hapusPermanen({ sasaran: sasaranDua, ...dasar, jumlah_diketik: 2, lepas_tautan: true }, userId, 'PROGRAM'))
    const tanpaBukti = await coba(() => H.hapusPermanen({ sasaran: sasaranDua, ...dasar, jumlah_diketik: 2, lepas_tautan: true }, userId, 'SUPER_ADMIN'))
    ok('D11 bukan Admin → KHUSUS_ADMIN; Admin tanpa cadangan dari isi buku sekarang → ditolak; tidak ada yang terhapus',
      bukan instanceof H.HapusPermanenError && bukan.kode === 'KHUSUS_ADMIN'
      && tanpaBukti instanceof B.BuktiCadanganError && tanpaBukti.kode === 'CADANGAN_BASI' && await nUji() === 5, `${bukan} | ${tanpaBukti}`)

    await CD.susunCadangan(userId)
    const salahJumlah = await coba(() => H.hapusPermanen({ sasaran: sasaranDua, ...dasar, jumlah_diketik: 3, lepas_tautan: true }, userId, 'ADMIN'))
    const dirujuk = await coba(() => H.hapusPermanen({ sasaran: sasaranDua, ...dasar, jumlah_diketik: 2 }, userId, 'ADMIN'))
    ok('D12 jumlah yang diketik salah → JUMLAH_BEDA; masih dirujuk tanpa Lepas tautan → MASIH_DIRUJUK; semuanya utuh',
      salahJumlah instanceof H.HapusPermanenError && salahJumlah.kode === 'JUMLAH_BEDA'
      && dirujuk instanceof H.HapusPermanenError && dirujuk.kode === 'MASIH_DIRUJUK' && dirujuk.ringkas?.dirujuk.length === 2
      && await nUji() === 5 && await n('SELECT COUNT(*) AS n FROM bba_rencana_aset WHERE aset_id = ?', [S]) === 1, `${salahJumlah} | ${dirujuk}`)

    const v0 = await vRencana()
    const h = await H.hapusPermanen({ sasaran: sasaranDua, ...dasar, jumlah_diketik: 2, lepas_tautan: true }, userId, 'ADMIN')
    ok('D13 dengan Lepas tautan: dua register dibuang beserta riwayatnya, sasaran rencana dilepas (angka kunci rencana naik), ruangan tidak bergedung',
      h.ringkas.jumlah === 2 && h.lepasSasaran === 1 && h.lepasGedung === 1 && await nUji() === 3
      && await n('SELECT COUNT(*) AS n FROM bba_aset_riwayat WHERE aset_id IN (?)', [[S, gd.insertId]]) === 0
      && await n('SELECT COUNT(*) AS n FROM bba_rencana_aset WHERE rencana_id = ?', [rencana.id]) === 0 && await vRencana() === v0 + 1
      && (await satu<{ g: number | null }>('SELECT gedung_aset_id AS g FROM bba_lokasi WHERE id = ?', [lok.insertId]))?.g === null, JSON.stringify(h))

    const lagi = await coba(async () => H.hapusPermanen({ sasaran: { ids: [await idPer('000002')] }, ...dasar, jumlah_diketik: 1 }, userId, 'ADMIN'))
    ok('D14 cadangan tidak berlaku untuk penghapusan berikutnya (buku sudah berubah) → CADANGAN_BASI',
      lagi instanceof B.BuktiCadanganError && lagi.kode === 'CADANGAN_BASI' && await nUji() === 3, String(lagi))

    // Register uji lain yang masuk lewat berkas BERBEDA tidak boleh ikut terhapus saringan "berkas".
    await A.simpanImpor(berkas(brs('000077', { tahun_perolehan: 1999, harga: 77, nama_resmi: 'UJIH LEMARI' })), userId, 'UJIH-lain.xlsx')
    const daftar = await H.daftarHapus({ berkas: 'Impor KIB — UJIH.xlsx' })
    // Yang lahir dari UJIH.xlsx dan masih ada: 000002, 000004, dan catatan 000003 yang kini bernomor 000030 (asalnya tetap berkas itu).
    ok('D15 daftar bersaringan berkas: hanya register yang lahir dari berkas itu; berkas-berkasnya tercantum sebagai pilihan',
      daftar.jumlah === 3 && daftar.baris.every(b => b.kode_barang === KD) && daftar.berkas.some(b => b.catatan === 'Impor KIB — UJIH.xlsx')
      && daftar.berkas.some(b => b.catatan === 'Impor KIB — UJIH-lain.xlsx') && daftar.seluruh >= 4, JSON.stringify({ j: daftar.jumlah, b: daftar.berkas.length }))
    await CD.susunCadangan(userId)
    const hB = await H.hapusPermanen({ sasaran: { saringan: { berkas: 'Impor KIB — UJIH.xlsx' } }, ...dasar, jumlah_diketik: 3 }, userId, 'SUPER_ADMIN')
    ok('D16 hapus lewat saringan: yang cocok terhapus (termasuk yang nomornya sudah berganti), register dari berkas lain tetap ada',
      hB.ringkas.jumlah === 3 && await nUji() === 1 && (await baris('000077')) !== undefined, JSON.stringify(hB.ringkas))

    const q = await H.daftarHapus({ q: 'UJIH LEMARI', status: 'AKTIF', asal: 'BERKAS', tahun: 1999, golongan: 'B' })
    ok('D17 saringan golongan + tahun + status + asal + cari bekerja bersama', q.jumlah === 1 && q.baris[0]?.nama_resmi === 'UJIH LEMARI' && q.nilai === 77, JSON.stringify(q.baris))

    await k.query(`INSERT INTO bba_aset (golongan, kode_barang, register, kunci_impor, tahun_perolehan, nama_resmi, kib, harga, status, hapus_sk_nomor)
      VALUES ('E', 'UJIH.01.2001-1.3.5.01', '000001', 'UJIH.01.2001-1.3.5.01|000001', 2001, 'UJIH BUKU', '{}', 5, 'DIHAPUS', 'SK/1')`)
    const hit = async (f: Record<string, unknown>) => (await H.daftarHapus({ q: 'UJIH', ...f } as never)).jumlah
    const h18 = [await hit({}), await hit({ golongan: 'E' }), await hit({ golongan: 'B' }), await hit({ tahun: 2001 }), await hit({ status: 'DIHAPUS' }),
      await hit({ status: 'AKTIF' }), await hit({ asal: 'PENERIMAAN' }), await hit({ asal: 'BERKAS' }), await hit({ berkas: 'Impor KIB — UJIH-lain.xlsx' })]
    ok('D18 tiap saringan menyempitkan sendiri: golongan, tahun, status (aktif / dihapus SK), asal, dan berkas', h18.join() === '2,1,1,1,1,1,0,2,1', h18.join())
  } finally {
    await bersih()
    if (buktiAsli?.value != null) await k.query('INSERT INTO app_config (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)', [KUNCI, buktiAsli.value])
    else await buangBukti()
    await k.end()
  }
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`)
if (gagal.length) { console.log(gagal.map(g => ' - ' + g).join('\n')); process.exit(1) }
process.exit(0)
