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

console.log(`\n${lulus} lulus, ${gagal.length} gagal`)
if (gagal.length) { console.log(gagal.map(x => `  - ${x}`).join('\n')); process.exit(1) }
process.exit(0)
