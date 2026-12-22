#!/usr/bin/env npx tsx
// scripts/isi-tautan-renaksi-pk.mts — isi awal `pk_dokumen_lampiran.renaksi_id` lewat pencocokan
// nama (butir 19, opsional dijalankan operator). Hanya pasangan TUNGGAL; kembar dilewati.
// Jalankan: npx tsx --env-file=.env.local scripts/isi-tautan-renaksi-pk.mts [--draft-saja]
import { readFileSync } from 'node:fs'
import mysql from 'mysql2/promise'
import { sumberDariRenaksi, cariRenaksiIdTunggal } from '../lib/pk/banding-lampiran'
import type { RaSasaranSrc } from '../lib/pk/selaras-renaksi'

try {
  for (const b of readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split(/\r?\n/)) {
    const t = b.trim(); const i = t.indexOf('=')
    if (!t || t.startsWith('#') || i < 0) continue
    const k = t.slice(0, i).trim()
    if (process.env[k] === undefined) process.env[k] = t.slice(i + 1).trim().replace(/^["']|["']$/g, '')
  }
} catch { /* env dari shell */ }

const draftSaja = process.argv.includes('--draft-saja')
const c = await mysql.createConnection({ allowPublicKeyRetrieval: true,
  host: process.env.MYSQL_HOST || 'localhost', port: Number(process.env.MYSQL_PORT || 3306),
  user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE,
  timezone: '+07:00',
})
try {
  const [kol] = await c.query(`SELECT COUNT(*) AS n FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pk_dokumen_lampiran' AND COLUMN_NAME = 'renaksi_id'`) as [Array<{ n: number }>, unknown]
  if (Number(kol[0].n) === 0) {
    console.error('Kolom renaksi_id belum ada — jalankan docs/migrations/migration-pk-lampiran-renaksi.sql dulu.')
    process.exit(1)
  }
  const [dok] = await c.query(
    `SELECT l.id AS lampiran_id, l.level, l.program, l.kegiatan, l.subkegiatan, l.uraian, l.indikator,
            l.target, l.satuan, d.tahun
     FROM pk_dokumen_lampiran l JOIN pk_dokumen d ON d.id = l.dokumen_id
     WHERE l.renaksi_id IS NULL ${draftSaja ? "AND d.status = 'DRAFT'" : ''}
     ORDER BY d.tahun, l.id`,
  ) as [Array<Record<string, unknown>>, unknown]
  const [raTahun] = await c.query(
    `SELECT id, tahun, level, outcome_program, outcome_kegiatan, outcome_sub_kegiatan,
            program, kegiatan, sub_kegiatan, indikator, satuan, target_tahunan, induk_indikator_id
     FROM rencana_aksi WHERE level IN ('program','kegiatan','sub-kegiatan')`,
  ) as [Array<RaSasaranSrc & { tahun: number }>, unknown]
  const perTahun = new Map<number, RaSasaranSrc[]>()
  for (const r of raTahun) {
    const daftar = perTahun.get(Number(r.tahun)) ?? []
    daftar.push(r)
    perTahun.set(Number(r.tahun), daftar)
  }
  const sumberCache = new Map<number, ReturnType<typeof sumberDariRenaksi>>()
  let terisi = 0
  let dilewati = 0
  for (const d of dok) {
    const tahun = Number(d.tahun)
    const ra = perTahun.get(tahun)
    if (!ra) { dilewati++; continue }
    let barisSumber = sumberCache.get(tahun)
    if (!barisSumber) { barisSumber = sumberDariRenaksi(ra); sumberCache.set(tahun, barisSumber) }
    const id = cariRenaksiIdTunggal(barisSumber, {
      level: d.level as 'program' | 'kegiatan' | 'subkegiatan',
      program: (d.program as string) ?? null, kegiatan: (d.kegiatan as string) ?? null,
      subkegiatan: (d.subkegiatan as string) ?? null, uraian: String(d.uraian ?? ''),
      indikator: (d.indikator as string) ?? null, target: (d.target as string) ?? null,
      satuan: (d.satuan as string) ?? null,
    })
    if (id == null) { dilewati++; continue }
    await c.query('UPDATE pk_dokumen_lampiran SET renaksi_id = ? WHERE id = ? AND renaksi_id IS NULL', [id, d.lampiran_id])
    terisi++
  }
  console.log(`Selesai: ${terisi} lampiran diisi, ${dilewati} dilewati (tanpa padanan tunggal).`)
} finally {
  await c.end()
}
