#!/usr/bin/env npx tsx
// scripts/test-renaksi-pj.mts — uji Master PJ global, tag PJ Renaksi, dan warisannya.
import { readFileSync, existsSync } from 'node:fs'

let lulus = 0
const gagal: string[] = []
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`) }
  else { gagal.push(nama); console.log(`FAIL  ${nama}${ket ? ' — ' + ket : ''}`) }
}
const sumber = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const tanpaKomentar = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

console.log('A. Skema, migrasi, dan event audit')
const migPath = 'docs/migrations/migration-045-renaksi-pj.sql'
ok('A1 berkas migrasi 045 ada', existsSync(new URL(`../${migPath}`, import.meta.url)))
if (existsSync(new URL(`../${migPath}`, import.meta.url))) {
  const mig = tanpaKomentar(sumber(migPath))
  const schema = tanpaKomentar(sumber('docs/schema-mysql.sql'))
  ok('A2 tabel renaksi_pj global dibuat', /CREATE TABLE IF NOT EXISTS renaksi_pj/i.test(mig)
    && /CREATE TABLE IF NOT EXISTS renaksi_pj/i.test(schema))
  ok('A3 renaksi_pj tanpa kolom tahun', !/\btahun\b/i.test((mig.match(/CREATE TABLE IF NOT EXISTS renaksi_pj([\s\S]*?)\)\s*ENGINE/i)?.[1] ?? '')))
  ok('A4 unit_kerja ber-FK ON UPDATE CASCADE', /FOREIGN KEY\s*\(unit_kerja\)\s*REFERENCES pk_unit_kerja\s*\(nama_unit\)\s*ON UPDATE CASCADE/i.test(mig)
    && /FOREIGN KEY\s*\(unit_kerja\)\s*REFERENCES pk_unit_kerja\s*\(nama_unit\)\s*ON UPDATE CASCADE/i.test(schema))
  const alter = mig.match(/ALTER TABLE rencana_aksi[\s\S]*?;/i)?.[0] ?? ''
  ok('A5 ALTER rencana_aksi tambah pj_id tanpa IF NOT EXISTS', /ADD COLUMN pj_id INT UNSIGNED NULL DEFAULT NULL/i.test(alter)
    && !/ADD COLUMN IF NOT EXISTS/i.test(alter))
  ok('A6 index idx_ra_pj ikut dibuat', /ADD INDEX idx_ra_pj\s*\(tahun, pj_id\)/i.test(alter))
  ok('A7 schema memuat kolom pj_id di rencana_aksi', /CREATE TABLE IF NOT EXISTS rencana_aksi \([\s\S]*?\bpj_id\s+INT UNSIGNED/i.test(schema)
    && /INDEX idx_ra_pj\s*\(tahun, pj_id\)/i.test(schema))
  const wajib = sumber('lib/admin/migrasi-wajib.ts')
  ok('A8 migrasi 045 terdaftar di migrasi-wajib', wajib.includes('migration-045-renaksi-pj.sql')
    && wajib.includes('renaksi_pj') && wajib.includes("kolom: 'pj_id'"))
  const audit = sumber('lib/security/auditlog.ts')
  const retensi = sumber('lib/security/retensi-audit.ts')
  const pantau = sumber('lib/security/pantau-audit.ts')
  ok('A9 tiga event audit baru terdaftar di tipe', ['RA_SAVE_PJ', 'RA_IMPORT_PJ_PREVIEW', 'PK_BUAT_OTOMATIS_PREVIEW']
    .every(e => audit.includes(`'${e}'`)))
  ok('A10 retensi memberi kelas yang benar', /RA_SAVE_PJ:\s*P/.test(retensi)
    && /RA_IMPORT_PJ_PREVIEW:\s*S/.test(retensi)
    && /PK_BUAT_OTOMATIS_PREVIEW:\s*S/.test(retensi))
  ok('A11 pantau-audit mengisi ketiga event', ['RA_SAVE_PJ: null', 'RA_IMPORT_PJ_PREVIEW: null', 'PK_BUAT_OTOMATIS_PREVIEW: null']
    .every(e => pantau.includes(e)))
}

console.log('B. Aturan murni PJ')
{
  const { pjEfektifBaris, cariDuplikatPj, peringatanTagPj, labelPj, cocokPejabatPj } =
    await import('../lib/renaksi/pj')
  const b = (x: Record<string, unknown> = {}) => ({
    id: 1, level: 'sub-kegiatan', program: 'Program A', kegiatan: 'Kegiatan A', sub_kegiatan: 'Sub A',
    tujuan: null, sasaran: null, induk_indikator_id: null, pj_id: null, ...x,
  }) as Parameters<typeof pjEfektifBaris>[0]
  const rows = [
    b({ id: 10, level: 'tujuan', program: 'Tujuan X', kegiatan: null, sub_kegiatan: null, pj_id: 1 }),
    b({ id: 11, level: 'sasaran', program: 'Sasaran X', tujuan: 'Tujuan X', kegiatan: null, sub_kegiatan: null }),
    b({ id: 12, level: 'program', program: 'Program A', sasaran: 'Sasaran X', kegiatan: null, sub_kegiatan: null }),
    b({ id: 13, level: 'kegiatan', program: 'Program A', kegiatan: 'Kegiatan A', sub_kegiatan: null, pj_id: 2 }),
    b({ id: 14, level: 'sub-kegiatan', program: 'Program A', kegiatan: 'Kegiatan A', sub_kegiatan: 'Sub A' }),
  ]
  ok('B1 baris tanpa tag & tanpa leluhur → tidak_ada', pjEfektifBaris(b({ id: 99, program: 'P Lain' }), rows).asal === 'tidak_ada')
  const warisi = pjEfektifBaris(rows[4], rows)
  ok('B2 sub mewarisi tag kegiatan', warisi.pj_id === 2 && warisi.asal === 'warisan' && warisi.dari?.level === 'kegiatan', JSON.stringify(warisi))
  const berantai = pjEfektifBaris(b({ id: 15, level: 'kegiatan', program: 'Program A', kegiatan: 'Kegiatan B', sub_kegiatan: null }), rows)
  ok('B3 warisan berantai sampai tujuan', berantai.pj_id === 1 && berantai.dari?.level === 'tujuan', JSON.stringify(berantai))
  const konflik = pjEfektifBaris({ ...rows[4], id: 1 }, [
    b({ id: 13, level: 'kegiatan', program: 'Program A', kegiatan: 'Kegiatan A', sub_kegiatan: null, pj_id: 2 }),
    b({ id: 16, level: 'kegiatan', program: 'Program A', kegiatan: 'Kegiatan A', sub_kegiatan: null, pj_id: 3 }),
  ])
  ok('B4 dua tag berbeda di leluhur tanpa kegiatan Sebelumnya → konflik, bukan ditebak',
    konflik.asal === 'konflik' && konflik.pj_id === null && konflik.kandidat.length === 2, JSON.stringify(konflik))
  const dekatKegiatan = pjEfektifBaris(rows[4], [
    ...rows,
    b({ id: 16, level: 'kegiatan', program: 'Program A', kegiatan: 'Kegiatan A', sub_kegiatan: null, pj_id: 3 }),
    b({ id: 18, level: 'kegiatan', program: 'Program A', kegiatan: 'Kegiatan A', sub_kegiatan: null, pj_id: 4 }),
  ])
  ok('B4b sub tanpa PJ di bawah kegiatan bernama sama mengikuti kegiatan terdekat sebelumnya (urutan id)',
    dekatKegiatan.asal === 'warisan' && dekatKegiatan.pj_id === 2 && dekatKegiatan.dari?.level === 'kegiatan',
    JSON.stringify(dekatKegiatan))
  const tertaut = pjEfektifBaris({ ...rows[4], induk_indikator_id: 16 }, [
    ...rows,
    b({ id: 16, level: 'kegiatan', program: 'Program A', kegiatan: 'Kegiatan A', sub_kegiatan: null, pj_id: 3 }),
  ])
  ok('B4c tautan induk_indikator_id mengalahkan tebakan kegiatan terdekat',
    tertaut.asal === 'warisan' && tertaut.pj_id === 3 && tertaut.dari?.level === 'kegiatan', JSON.stringify(tertaut))
  const sendiri = pjEfektifBaris({ ...rows[4], pj_id: 7 }, rows)
  ok('B5 tag sendiri menang atas leluhur', sendiri.pj_id === 7 && sendiri.asal === 'sendiri')

  const daftarPj = [{ id: 1, nama: 'Budi', jabatan: 'Kasubbag', unit_kerja: 'Kabag Umum', nip: '198001012005011001', blud_pj_label: null, active: true }]
  ok('B6 duplikat nama+jabatan+unit ditolak', cariDuplikatPj({ nama: ' budi ', jabatan: 'KASUBBAG', unit_kerja: 'Kabag Umum', active: true }, daftarPj).length === 1)
  ok('B7 NIP sama untuk jabatan/unit berbeda (rangkap/plt) tidak ditolak',
    cariDuplikatPj({ nama: 'Lain', jabatan: 'Plt Kasi', unit_kerja: 'Unit Lain', nip: '198001012005011001', active: true }, daftarPj).length === 0)
  ok('B7b NIP sama pada jabatan dan unit yang sama ditolak',
    cariDuplikatPj({ nama: 'Budi Lain', jabatan: 'kasubbag', unit_kerja: ' kabag umum ', nip: '1980 0101 2005 0110 01', active: true }, daftarPj)
      .some(s => /NIP sudah terdaftar pada jabatan dan unit yang sama/i.test(s)))
  ok('B8 baris yang sama (id sendiri) tidak dianggap duplikat', cariDuplikatPj({ id: 1, nama: 'Budi', jabatan: 'Kasubbag', unit_kerja: 'Kabag Umum', nip: '198001012005011001', active: true }, daftarPj).length === 0)
  const units = [{ nama_unit: 'Kabag Umum', level: 'kegiatan' as const, active: true }, { nama_unit: 'Kasubbag X', level: 'subkegiatan' as const, active: true }]
  const pjNonaktif = { id: 2, nama: 'Ani', jabatan: 'Kasubbag X', unit_kerja: 'Kasubbag X', nip: null, blud_pj_label: 'Label Hilang', active: false }
  const peringatan = peringatanTagPj('program', pjNonaktif, units, [])
  ok('B9 peringatan nonaktif, unit lebih dalam, label BLUD tak dipetakan',
    peringatan.some(s => /nonaktif/i.test(s)) && peringatan.some(s => /lebih dalam/i.test(s)) && peringatan.some(s => /peta/i.test(s)), JSON.stringify(peringatan))
  ok('B10 label PJ rapi', labelPj(daftarPj[0]) === 'Budi — Kasubbag (Kabag Umum)')
  ok('B11 baris kosong tidak dianggap duplikat',
    cariDuplikatPj({ nama: '', jabatan: '', unit_kerja: '', active: true },
      [...daftarPj, { ...daftarPj[0], id: 2, nama: '', jabatan: '', unit_kerja: '' }]).length === 0)
  const pejabatPj = [
    { nama: 'Budi', nip: '198001012005011001', unit_kerja: 'Kabag Umum', tahun: '2025' },
    { nama: 'Budi', nip: '198001012005011001', unit_kerja: 'Kasubbag TU', tahun: '2026' },
    { nama: 'Citra', nip: null, unit_kerja: 'Kasubbag X', tahun: '2026' },
    { nama: 'Citra', nip: null, unit_kerja: 'Kabag Umum', tahun: '2026' },
    { nama: 'Dedi', nip: null, unit_kerja: 'Kabag Umum', tahun: '2026' },
  ]
  const unitPilihan = ['Kabag Umum', 'Kasubbag TU', 'Kasubbag X']
  const nipCocok = cocokPejabatPj({ nama: 'Siapa Saja', nip: '1980 0101 2005 0110 01' }, pejabatPj, unitPilihan)
  ok('B12 fallback NIP (format spasi) mengambil unit tahun terbaru',
    nipCocok?.unit_kerja === 'Kasubbag TU' && nipCocok?.dasar === 'nip', JSON.stringify(nipCocok))
  const namaCocok = cocokPejabatPj({ nama: ' dedi ', nip: null }, pejabatPj, unitPilihan)
  ok('B13 fallback nama saat NIP kosong',
    namaCocok?.unit_kerja === 'Kabag Umum' && namaCocok?.dasar === 'nama', JSON.stringify(namaCocok))
  ok('B14 nama dengan dua unit di tahun terbaru dianggap ambigu (tidak ditebak)',
    cocokPejabatPj({ nama: 'Citra', nip: '' }, pejabatPj, unitPilihan) === null)
  ok('B15 unit hasil pejabat di luar daftar unit aktif ditolak',
    cocokPejabatPj({ nama: 'Dedi', nip: null }, pejabatPj, ['Kasubbag TU']) === null)
  const pejabatPlt = [
    { nama: 'Plt Wadir', nip: '197001012000011001', unit_kerja: 'Plt. Wadir Pelayanan', tahun: '2026' },
    { nama: 'Plh Kabag', nip: null, unit_kerja: 'Plh. Kabag Umum', tahun: '2026' },
    { nama: 'Pjs Kabag', nip: null, unit_kerja: 'Pjs. Kabag Umum', tahun: '2026' },
  ]
  const unitPlt = ['Direktur', 'Wadir Pelayanan', 'Kabag Umum']
  const cocokPltNip = cocokPejabatPj({ nama: 'Siapa Saja', nip: '1970 0101 2000 0110 01' }, pejabatPlt, unitPlt)
  ok('B16 fallback NIP menormalkan awalan Plt. ke unit definitif',
    cocokPltNip?.unit_kerja === 'Wadir Pelayanan' && cocokPltNip?.dasar === 'nip', JSON.stringify(cocokPltNip))
  const cocokPlhNama = cocokPejabatPj({ nama: 'Plh Kabag', nip: null }, pejabatPlt, unitPlt)
  ok('B17 fallback nama menormalkan awalan Plh. ke unit definitif',
    cocokPlhNama?.unit_kerja === 'Kabag Umum' && cocokPlhNama?.dasar === 'nama', JSON.stringify(cocokPlhNama))
  ok('B18 pejabat Plh. dan Pjs. pada unit definitif yang sama tidak dianggap ambigu',
    cocokPejabatPj({ nama: 'Pjs Kabag', nip: null }, pejabatPlt, unitPlt)?.unit_kerja === 'Kabag Umum')
  const peringatanPlt = peringatanTagPj('program',
    { id: 9, nama: 'Plt Wadir', jabatan: 'Plt. Wadir', unit_kerja: 'Plt. Wadir Pelayanan', nip: null, blud_pj_label: null, active: true },
    [{ nama_unit: 'Wadir Pelayanan', level: 'program', active: true }],
    [{ unit_pk: 'Wadir Pelayanan', blud_pj_label: 'Label A' }])
  ok('B19 peringatanTagPj mengenali unit berawalan Plt. sebagai unit definitif',
    !peringatanPlt.some(s => /tidak ada/i.test(s)), JSON.stringify(peringatanPlt))
}

console.log('C. Data layer dan API')
{
  const dataFile = 'lib/data/renaksi-pj.ts'
  const routeFile = 'app/api/rencana-aksi/pj/route.ts'
  const importRoute = 'app/api/rencana-aksi/pj/import/route.ts'
  const importLib = 'lib/renaksi/import-pj.ts'
  ok('C1 berkas data layer, route, dan parser impor ada',
    [dataFile, routeFile, importRoute, importLib].every(f => existsSync(new URL(`../${f}`, import.meta.url))))
  if (existsSync(new URL(`../${dataFile}`, import.meta.url))) {
    const data = tanpaKomentar(sumber(dataFile))
    ok('C2 simpan PJ pakai transaksi + cek unit + deteksi duplikat',
      data.includes('withTransaction') && data.includes('pk_unit_kerja') && data.includes('cariDuplikatPj'))
    ok('C3 tidak ada loop INSERT lepas', !/for\s*\([^)]*\)\s*\{[^}]*await\s+(tx|sql)`\s*INSERT/i.test(data))
  }
  if (existsSync(new URL(`../${routeFile}`, import.meta.url))) {
    const route = tanpaKomentar(sumber(routeFile))
    ok('C4 route Master PJ memakai guard + izin data-entry + audit',
      route.includes('guard()') && route.includes("tolakKecualiEdit(g.session, 'data-entry')")
      && route.includes('rencanaAksiRateLimit') && route.includes('RA_SAVE_PJ'))
    ok('C5 route GET memakai izin lihat', route.includes('tolakKecualiLihat'))
  }
  if (existsSync(new URL(`../${importRoute}`, import.meta.url))) {
    const route = tanpaKomentar(sumber(importRoute))
    ok('C6 route impor: guard, sniff magic, audit pratinjau',
      route.includes('guard()') && route.includes("tolakKecualiEdit(g.session, 'data-entry')")
      && route.includes('fileTypeFromBuffer') && route.includes('RA_IMPORT_PJ_PREVIEW')
      && route.includes('parsePjImport'))
  }
  if (existsSync(new URL(`../${importLib}`, import.meta.url))) {
    const lib = tanpaKomentar(sumber(importLib))
    ok('C7 parser impor memakai nilaiSelExcel dan mengekspor parsePjImport',
      lib.includes('nilaiSelExcel') && lib.includes('export async function parsePjImport'))
  }
  const { UpsertRencanaAksiSchema } = await import('../lib/data/rencana-aksi-schemas')
  const dasar = { tahun: 2026, level: 'program' as const, program: 'P', sasaran: 'S', indikator: 'I' }
  ok('C8 skema upsert menerima pj_id null / angka, menolak string',
    UpsertRencanaAksiSchema.safeParse({ ...dasar, pj_id: null }).success
    && UpsertRencanaAksiSchema.safeParse({ ...dasar, pj_id: 12 }).success
    && !UpsertRencanaAksiSchema.safeParse({ ...dasar, pj_id: '12' }).success)
  const ra = tanpaKomentar(sumber('lib/data/rencana-aksi.ts'))
  ok('C9 upsert memvalidasi PJ dan menulis pj_id di semua jalur',
    ra.includes('pastikanPjSah') && (ra.match(/pj_id/g) ?? []).length >= 3)
  ok('C10 RaRow memuat pj_id', sumber('app/(dashboard)/rencana-aksi/_lib/types.ts').includes('pj_id'))
  ok('C11 duplikasi tahun ikut menyalin tag pj_id',
    /INSERT INTO rencana_aksi[\s\S]*induk_indikator_id, pj_id[\s\S]*SELECT[\s\S]*induk_indikator_id, pj_id/.test(ra))
  const { parsePjImport } = await import('../lib/renaksi/import-pj')
  const csv = Buffer.from('Nama;Jabatan;Unit Kerja;NIP;Label BLUD\nBudi;Kasubbag;Kabag Umum;198001012005011001;Kasubbag Umum\nAni;Staf;Unit Entah;;\n', 'utf8')
  const hasil = await parsePjImport(csv, 'csv', ['Kabag Umum', 'Kasubbag TU'])
  ok('C12 parser CSV mengenali header dan mencocokkan unit',
    hasil.rows.length === 2 && hasil.rows[0].nama === 'Budi'
    && hasil.rows[0].unitMatch === 'auto' && hasil.rows[0].unit_kerja === 'Kabag Umum'
    && hasil.rows[1].unitMatch === 'unmatched'
    && hasil.rows[1].warnings.some(w => /tidak dikenali/i.test(w)), JSON.stringify(hasil.rows))
  const pejabatImpor = [
    { nama: 'Budi', nip: '198001012005011001', unit_kerja: 'Kasubbag TU', tahun: '2026' },
  ]
  const csvFallback = Buffer.from('Nama;Jabatan;Unit Kerja;NIP\nBudi;Kasubbag;Unit Lama;198001012005011001\n', 'utf8')
  const hasilFallback = await parsePjImport(csvFallback, 'csv', ['Kabag Umum', 'Kasubbag TU'], pejabatImpor)
  ok('C13 unit file tak dikenal dicocokkan lewat NIP pejabat',
    hasilFallback.rows[0]?.unitMatch === 'pejabat' && hasilFallback.rows[0]?.unit_kerja === 'Kasubbag TU'
    && hasilFallback.rows[0]?.warnings.some(w => /NIP pejabat/i.test(w)), JSON.stringify(hasilFallback.rows))
  const csvAuto = Buffer.from('Nama;Jabatan;Unit Kerja;NIP\nBudi;Kasubbag;Kabag Umum;198001012005011001\n', 'utf8')
  const hasilAuto = await parsePjImport(csvAuto, 'csv', ['Kabag Umum', 'Kasubbag TU'], pejabatImpor)
  ok('C14 unit yang sudah cocok tidak ditimpa fallback pejabat',
    hasilAuto.rows[0]?.unitMatch === 'auto' && hasilAuto.rows[0]?.unit_kerja === 'Kabag Umum', JSON.stringify(hasilAuto.rows))
  ok('C15 endpoint impor & pratinjau PK memakai fallback pejabat',
    tanpaKomentar(sumber('app/api/rencana-aksi/pj/import/route.ts')).includes('listPejabatRingkas')
    && tanpaKomentar(sumber('lib/data/pk-buat-otomatis.ts')).includes('listPejabatRingkas'))
}

console.log('D. Layar Master PJ dan dropdown Data Entry')
{
  const masterFile = 'app/(dashboard)/rencana-aksi/_components/MasterPjPanel.tsx'
  const importFile = 'app/(dashboard)/rencana-aksi/_components/ImportPjModal.tsx'
  ok('D1 komponen MasterPjPanel dan ImportPjModal ada',
    existsSync(new URL(`../${masterFile}`, import.meta.url)) && existsSync(new URL(`../${importFile}`, import.meta.url)))
  const sidebar = tanpaKomentar(sumber('app/(dashboard)/rencana-aksi/_components/Sidebar.tsx'))
  ok('D2 Sidebar punya menu Master PJ',
    sidebar.includes('Master PJ') && sidebar.includes('master-pj') && sidebar.includes('onSelectMasterPj'))
  const client = tanpaKomentar(sumber('app/(dashboard)/rencana-aksi/ra-client.tsx'))
  ok('D3 ra-client memetakan mode master-pj ke izin data-entry',
    /MENU_MODE[\s\S]{0,200}'master-pj':\s*'data-entry'/.test(client) && client.includes('MasterPjPanel'))
  const form = tanpaKomentar(sumber('app/(dashboard)/rencana-aksi/_components/DataEntryForm.tsx'))
  ok('D4 Data Entry memuat dropdown PJ dan mengirim pj_id',
    form.includes('Penanggung Jawab') && form.includes('pj_id:') && form.includes('pjEfektifBaris') && form.includes('peringatanTagPj'))
  ok('D4b pilihan PJ di Data Entry memakai label nama — jabatan (unit) agar nama kembar tidak ambigu',
    form.includes('labelPj(p)') && /label:\s*`\$\{labelPj\(p\)\}/.test(form), form.match(/labelPj\(p\)/g)?.join(','))
  if (existsSync(new URL(`../${masterFile}`, import.meta.url))) {
    const m = tanpaKomentar(sumber(masterFile))
    ok('D5 MasterPjPanel memakai PrimaButton, cariDuplikatPj, dan tanpa dialog native',
      m.includes('PrimaButton') && m.includes('cariDuplikatPj') && !/window\.(alert|confirm|prompt)/.test(m))
    ok('D6 MasterPjPanel memakai ImportPjModal dengan onApply',
      m.includes('ImportPjModal') && m.includes('onApply'))
  }
  if (existsSync(new URL(`../${importFile}`, import.meta.url))) {
    const im = tanpaKomentar(sumber(importFile))
    ok('D7 ImportPjModal memanggil endpoint pratinjau dan mengembalikan baris ke form',
      im.includes('/api/rencana-aksi/pj/import') && im.includes('onApply') && !/window\.(alert|confirm|prompt)/.test(im))
  }
  const layar = [masterFile, importFile, 'app/(dashboard)/rencana-aksi/_components/DataEntryForm.tsx',
    'app/(dashboard)/rencana-aksi/_components/Sidebar.tsx', 'app/(dashboard)/rencana-aksi/ra-client.tsx']
    .filter(f => existsSync(new URL(`../${f}`, import.meta.url)))
  ok('D8 tidak ada atribut title= native di elemen HTML layar PJ',
    layar.every(f => !/\stitle=/.test(sumber(f))))
}

console.log('E. Kolom Penanggung Jawab (PJ efektif) di Cetak & Data Entry')
{
  const { petaPjEfektif } = await import('../lib/renaksi/pj')
  const b = (id: number, level: 'tujuan' | 'sasaran' | 'program' | 'kegiatan' | 'sub-kegiatan', x: Record<string, unknown> = {}) => ({
    id, level, program: 'Program A', kegiatan: null, sub_kegiatan: null, tujuan: null, sasaran: null,
    induk_indikator_id: null, pj_id: null, ...x,
  })
  const peta = petaPjEfektif([
    b(1, 'program', { pj_id: 7 }),
    b(2, 'kegiatan', { kegiatan: 'Kegiatan A' }),
    b(3, 'tujuan'),
  ], [{ id: 7, nama: 'Budi' }])
  ok('E1 PJ efektif: tag sendiri dipakai, leluhur diwariskan, tanpa PJ null',
    peta.get(1)?.nama === 'Budi' && peta.get(2)?.nama === 'Budi' && peta.get(2)?.asal === 'warisan' && peta.get(3)?.nama === null,
    JSON.stringify([...peta]))
  const cetak = tanpaKomentar(sumber('app/(dashboard)/rencana-aksi/_lib/cetak-filter.ts'))
  ok('E2 Cetak (layar/PDF/Excel) punya kolom Penanggung Jawab dari pj_nama',
    cetak.includes("key: 'pj'") && cetak.includes("header: 'Penanggung Jawab'") && cetak.includes('pj_nama'))
  const panel = tanpaKomentar(sumber('app/(dashboard)/rencana-aksi/_components/CetakPanel.tsx'))
  ok('E3 tabel layar Cetak menampilkan kolom Penanggung Jawab', panel.includes('>Penanggung Jawab<') && panel.includes('{r.pj_nama'))
  const tabel = tanpaKomentar(sumber('app/(dashboard)/rencana-aksi/_components/DataEntryTabel.tsx'))
  ok('E4 tabel Data Entry (lengkap, ringkas, kartu ponsel) menampilkan Penanggung Jawab',
    (tabel.match(/Penanggung Jawab/g) ?? []).length >= 2 && tabel.includes('r.pj_nama'))
  const ekspor = tanpaKomentar(sumber('lib/renaksi/ekspor.ts'))
  ok('E5 unduhan Data Entry (PDF & Excel) memuat kolom Penanggung Jawab',
    (ekspor.match(/kol\('Penanggung Jawab'/g) ?? []).length === 2 && ekspor.includes('r.pj_nama'))
  const route = tanpaKomentar(sumber('app/api/rencana-aksi/route.ts'))
  ok('E6 GET Renaksi mengisi pj_nama (LKJIP & muat ulang ikut membawa)',
    route.includes('lengkapiPjEfektif'))
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`)
if (gagal.length) { console.log(gagal.map(x => `  - ${x}`).join('\n')); process.exit(1) }
process.exit(0)
