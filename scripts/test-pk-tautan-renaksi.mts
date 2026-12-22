#!/usr/bin/env npx tsx
// scripts/test-pk-tautan-renaksi.mts — tautan `renaksi_id` lampiran PK (butir 19).
// Konsep: docs/konsep/pk/CONCEPT-pk-tautan-indikator-renaksi.md
// Jalankan: npx tsx scripts/test-pk-tautan-renaksi.mts
import { readFileSync } from 'node:fs'
import { DokumenCreateBodySchema, DokumenUpdateBodySchema } from '../lib/data/pk-schemas'

let lulus = 0
const gagal: string[] = []
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`) }
  else { gagal.push(nama); console.log(`FAIL  ${nama}${ket ? ' — ' + ket : ''}`) }
}
const baca = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

console.log('A. Skema & migrasi')
const mig = baca('docs/migrations/migration-pk-lampiran-renaksi.sql')
ok('A1 migrasi menambah kolom renaksi_id nullable + indeks', /ADD COLUMN renaksi_id INT NULL/.test(mig) && /INDEX.*\(renaksi_id\)|ADD INDEX idx_pk_lampiran_renaksi/.test(mig))
ok('A2 skema acuan & migrasi wajib mencatat kolom/indeks yang sama',
  baca('docs/schema-mysql.sql').includes('renaksi_id   INT NULL')
  && baca('lib/admin/migrasi-wajib.ts').includes("migration-pk-lampiran-renaksi.sql"))
const body = {
  tahun: '2026', tanggal_dokumen: '2026-01-02', jenis_pk: 'MURNI' as const,
  unit_pertama: 'A', nama_pertama: 'A', jabatan_pertama: 'A', unit_kedua: 'B', nama_kedua: 'B', jabatan_kedua: 'B',
  lampiran: [{ unit_kerja: 'A', level: 'program' as const, uraian: 'S', renaksi_id: 9, urutan: 0 }], anggaran: [],
}
const p1 = DokumenCreateBodySchema.safeParse(body)
ok('A3 renaksi_id positif diterima & terbawa di data tervalidasi', p1.success && p1.data.lampiran[0].renaksi_id === 9)
ok('A4 tanpa renaksi_id tetap sah (payload lama → NULL)', DokumenCreateBodySchema.safeParse({
  ...body, lampiran: [{ unit_kerja: 'A', level: 'program', uraian: 'S', urutan: 0 }],
}).success)
ok('A5 renaksi_id 0 / negatif / pecahan ditolak', [0, -1, 1.5].every(v =>
  !DokumenCreateBodySchema.safeParse({ ...body, lampiran: [{ ...body.lampiran[0], renaksi_id: v }] }).success))
ok('A6 PATCH juga memakai skema yang sama', DokumenUpdateBodySchema.safeParse({ ...body, expected_version: 0 }).success)

console.log('B. Jalur tulis & baca (L69/L68)')
const PK = baca('lib/data/pk.ts').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')
ok('B1 daftar kolom bulkInsert memuat renaksi_id', /'target','satuan','renaksi_id','urutan'/.test(PK))
ok('B2 salin draft membaca renaksi_id', /SELECT unit_kerja, level, program, kegiatan, subkegiatan, uraian, indikator, target, satuan, renaksi_id, urutan/.test(PK))
ok('B3 validasi yatim memeriksa tahun dokumen & melempar PkRenaksiTidakDitemukanError',
  PK.includes('SELECT id FROM rencana_aksi WHERE tahun = ${Number(tahun)} AND id IN (${ids})')
  && PK.includes('throw new PkRenaksiTidakDitemukanError(yatim)'))
const R = baca('app/api/perjanjian-kinerja/dokumen/route.ts')
const RID = baca('app/api/perjanjian-kinerja/dokumen/[id]/route.ts')
ok('B4 POST & PATCH memanggil pastikanRenaksiLampiranSah dan membalas 400 RENAKSI_TIDAK_DITEMUKAN',
  R.includes('await pastikanRenaksiLampiranSah(d.tahun, d.lampiran)') && R.includes("code: 'RENAKSI_TIDAK_DITEMUKAN'")
  && RID.includes('await pastikanRenaksiLampiranSah(d.tahun, d.lampiran)') && RID.includes("code: 'RENAKSI_TIDAK_DITEMUKAN'"))
ok('B5 GET dokumen memulangkan renaksi_id', /SELECT id, unit_kerja, level, program, kegiatan, subkegiatan, uraian, indikator, target, satuan, renaksi_id, urutan/.test(RID))
const FORM = baca('app/(dashboard)/perjanjian-kinerja/form/form-client.tsx')
ok('B6 form memuat dan mengirim renaksi_id', FORM.includes('renaksi_id: typeof l.renaksi_id') && FORM.includes('renaksi_id: l.renaksi_id ?? null'))
const LAMP = baca('app/(dashboard)/perjanjian-kinerja/form/_components/LampiranAnggaranSplit.tsx')
ok('B7 lampiran dari Master/picker mencari tautan tunggal ke Renaksi', LAMP.includes('cariRenaksiIdTunggal(renaksiLampiran'))
ok('B8 pembanding memakai id lebih dulu (tahap 0) sebelum nama', (() => {
  const L = baca('lib/pk/banding-lampiran.ts')
  return L.indexOf('const idSumber = new Map') < L.indexOf('const x = ambil(b => sidikIsi(b)')
})())
ok('B9 route banding membaca id Renaksi & meneruskannya lewat sumberDariRenaksi',
  baca('app/api/perjanjian-kinerja/banding-lampiran/route.ts').includes('SELECT id, level, outcome_program')
  && baca('lib/pk/selaras-renaksi.ts').includes('renaksi_id_program'))
ok('B10 skrip isi awal ada dan hanya mengisi yang masih NULL', (() => {
  const s = baca('scripts/isi-tautan-renaksi-pk.mts')
  return s.includes('cariRenaksiIdTunggal') && s.includes('WHERE id = ? AND renaksi_id IS NULL')
})())

console.log('C. Basis data (opsional, tanpa menulis)')
let c: import('mysql2/promise').Connection | null = null
try {
  const mysql = (await import('mysql2/promise')).default
  for (const b of baca('.env.local').split('\n')) {
    const t = b.trim(); const i = t.indexOf('=')
    if (!t || t.startsWith('#') || i < 0) continue
    const k = t.slice(0, i).trim()
    if (process.env[k] === undefined) process.env[k] = t.slice(i + 1).trim().replace(/^["']|["']$/g, '')
  }
  c = await mysql.createConnection({ allowPublicKeyRetrieval: true,
    host: process.env.MYSQL_HOST || 'localhost', port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE,
  })
} catch (e) {
  console.log(`  (bagian DB dilewati: ${(e as { code?: string }).code ?? e})`)
}
if (c) {
  const [kol] = await c.query(`SELECT COUNT(*) AS n FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pk_dokumen_lampiran' AND COLUMN_NAME = 'renaksi_id'`) as [Array<{ n: number }>, unknown]
  if (Number(kol[0].n) === 0) {
    ok('C1 kolom renaksi_id ada di DB (migrasi belum dijalankan)', false)
  } else {
    const [rows] = await c.query('SELECT id, tahun FROM rencana_aksi ORDER BY id LIMIT 1') as [Array<{ id: number; tahun: number }>, unknown]
    if (!rows.length) {
      console.log('  (bagian DB dilewati: rencana_aksi kosong)')
    } else {
      const { pastikanRenaksiLampiranSah, PkRenaksiTidakDitemukanError } = await import('../lib/data/pk')
      let lolos = true
      try { await pastikanRenaksiLampiranSah(rows[0].tahun, [{ renaksi_id: rows[0].id }]) } catch { lolos = false }
      ok('C1 id Renaksi tahun dokumen yang ada diterima', lolos)
      let yatim = false
      try {
        await pastikanRenaksiLampiranSah(rows[0].tahun, [{ renaksi_id: rows[0].id }, { renaksi_id: 999999999 }])
      } catch (e) { yatim = e instanceof PkRenaksiTidakDitemukanError }
      ok('C2 id yatim ditolak PkRenaksiTidakDitemukanError', yatim)
      let bedaTahun = false
      try { await pastikanRenaksiLampiranSah(2099, [{ renaksi_id: rows[0].id }]) }
      catch (e) { bedaTahun = e instanceof PkRenaksiTidakDitemukanError }
      ok('C3 id baris tahun lain ditolak', bedaTahun)
    }
  }
  await c.end()
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal${gagal.length ? ': ' + gagal.join(', ') : ''}`)
process.exit(gagal.length ? 1 : 0)
