#!/usr/bin/env npx tsx
// scripts/test-pk-export-unit-kerja.mts — uji unduhan Excel Master Unit Kerja.
// Jalankan: npx tsx scripts/test-pk-export-unit-kerja.mts
import { existsSync, readFileSync } from 'node:fs'
import ExcelJS from 'exceljs'
import {
  buatBerkasUnitKerja, namaBerkasUnitKerja, MIME_XLSX, HEADER_UNIT_KERJA,
  type ExportUnitKerjaRow, type ExportUnitKerjaMapping,
} from '../lib/pk/export-unit-kerja'

let lulus = 0
const gagal: string[] = []
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`) }
  else { gagal.push(nama); console.log(`FAIL  ${nama}${ket ? ' — ' + ket : ''}`) }
}

console.log('A. Isi berkas Excel Master Unit Kerja')
{
  const units: ExportUnitKerjaRow[] = [
    { nama_unit: 'Direktur', level: 'program', atasan_default: null, selectable_as_pertama: 0, urutan: 1, active: 1 },
    { nama_unit: 'Wadir Pelayanan', level: 'program', atasan_default: 'Direktur', selectable_as_pertama: 1, urutan: 2, active: 1 },
    { nama_unit: 'Kabid Pelayanan', level: 'kegiatan', atasan_default: 'Plt. Wadir Pelayanan', selectable_as_pertama: 1, urutan: 10, active: 0 },
  ]
  const mapping: ExportUnitKerjaMapping[] = [
    { unit_pk: 'Wadir Pelayanan', blud_pj_label: 'RETNO WURYAN' },
    { unit_pk: 'Wadir Pelayanan', blud_pj_label: 'KABUL SUTRIYONO' },
    { unit_pk: 'Kabid Pelayanan', blud_pj_label: 'RETNO WURYAN' },
  ]
  const buf = await buatBerkasUnitKerja(units, mapping)
  ok('berkas xlsx terbentuk (kontainer ZIP)', buf.length > 500 && buf[0] === 0x50 && buf[1] === 0x4b)
  ok('nama berkas Master-Unit-Kerja.xlsx + MIME xlsx', namaBerkasUnitKerja() === 'Master-Unit-Kerja.xlsx'
    && MIME_XLSX.includes('spreadsheetml.sheet'))

  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buf as unknown as ArrayBuffer)
  const ws = wb.getWorksheet('Master Unit Kerja')
  ok('lembar Master Unit Kerja ada', !!ws)
  const rows: unknown[][] = []
  ws?.eachRow({ includeEmpty: false }, r => { rows.push((r.values as unknown[]).slice(1)) })
  const flat = rows.map(r => r.map(v => (v == null ? '' : String(v))))
  ok('judul kop & kepala tabel terbawa', flat.some(r => r[0] === 'MASTER UNIT KERJA')
    && flat.some(r => r[1] === 'Nama Unit' && r[7] === 'Jumlah BLUD PJ'))
  ok('urutan judul kolom sesuai HEADER_UNIT_KERJA',
    flat.some(r => HEADER_UNIT_KERJA.every((h, i) => r[i] === h)))

  const cari = (nama: string) => flat.find(r => r[1] === nama)
  const direktur = cari('Direktur')
  const wadir = cari('Wadir Pelayanan')
  const kabid = cari('Kabid Pelayanan')
  ok('baris Direktur: atasan kosong ditandai top, Pihak Pertama Tidak, AKTIF, tanpa BLUD PJ',
    !!direktur && /top \(Direktur\)/.test(direktur[3]) && direktur[4] === 'Tidak'
    && direktur[6] === 'AKTIF' && direktur[7] === '0' && direktur[8] === '',
    JSON.stringify(direktur))
  ok('baris Wadir Pelayanan: label BLUD PJ digabung & diurutkan, level PROGRAM',
    !!wadir && wadir[2] === 'PROGRAM' && wadir[3] === 'Direktur' && wadir[4] === 'Ya'
    && wadir[6] === 'AKTIF' && wadir[7] === '2' && wadir[8] === 'KABUL SUTRIYONO; RETNO WURYAN',
    JSON.stringify(wadir))
  ok('baris Kabid Pelayanan: atasan Plt. Wadir, status NONAKTIF, level KEGIATAN',
    !!kabid && kabid[2] === 'KEGIATAN' && kabid[3] === 'Plt. Wadir Pelayanan'
    && kabid[4] === 'Ya' && kabid[6] === 'NONAKTIF' && kabid[7] === '1'
    && kabid[8] === 'RETNO WURYAN', JSON.stringify(kabid))
}

console.log('\nB. Jalur route, audit, dan tombol UI (statis)')
{
  const routePath = 'app/api/perjanjian-kinerja/units/export/route.ts'
  const uiPath = 'app/(dashboard)/perjanjian-kinerja/unit-kerja/unit-kerja-client.tsx'
  const routeSrc = existsSync(routePath) ? readFileSync(routePath, 'utf8') : ''
  const uiSrc = existsSync(uiPath) ? readFileSync(uiPath, 'utf8') : ''
  const body = routeSrc.slice(routeSrc.indexOf('export async function GET'))
  const urut = ['getSession', 'pkMati', 'bolehBukaMenu', "'unit-kerja'", 'pkRateLimit', "'export-unit-kerja'", 'getAllPkUnitKerjaWithMapping', 'PK_EXPORT_UNIT_KERJA']
  const pos = urut.map(s => body.indexOf(s))
  ok('route ada & urutan getSession→pkMati→bolehBukaMenu(unit-kerja)→rate limit→data→audit',
    routeSrc !== '' && pos.every(p => p >= 0) && pos.every((p, i) => i === 0 || p > pos[i - 1]),
    JSON.stringify(pos))
  ok('route memakai helper berkas & mengirim header unduhan',
    /buatBerkasUnitKerja/.test(routeSrc) && /namaBerkasUnitKerja/.test(routeSrc)
    && /Content-Disposition/.test(routeSrc) && /MIME_XLSX/.test(routeSrc))

  const auditSrc = readFileSync('lib/security/auditlog.ts', 'utf8')
  const retensiSrc = readFileSync('lib/security/retensi-audit.ts', 'utf8')
  const pantauSrc = readFileSync('lib/security/pantau-audit.ts', 'utf8')
  ok('event PK_EXPORT_UNIT_KERJA terdaftar di audit, retensi PENDEK, dan pantau UNDUHAN',
    auditSrc.includes("'PK_EXPORT_UNIT_KERJA'")
    && /PK_EXPORT_UNIT_KERJA:\s*S\b/.test(retensiSrc)
    && /PK_EXPORT_UNIT_KERJA:\s*'UNDUHAN'/.test(pantauSrc))

  ok('UI punya tombol Unduh Excel (PrimaButton + ikon Download) yang memanggil endpoint export',
    /api\/perjanjian-kinerja\/units\/export/.test(uiSrc)
    && /Download/.test(uiSrc) && /PrimaButton/.test(uiSrc)
    && /Unduh Excel/.test(uiSrc) && /function unduhExcel/.test(uiSrc)
    && /Master-Unit-Kerja\.xlsx/.test(uiSrc))
  ok('UI memeriksa content-type JSON sebelum menyimpan blob',
    /content-type/.test(uiSrc) && /includes\('application\/json'\)/.test(uiSrc)
    && /res\.blob\(\)/.test(uiSrc))
}

console.log(`\n${lulus} pemeriksaan LULUS${gagal.length ? `, ${gagal.length} GAGAL` : ''}`)
if (gagal.length) process.exit(1)
