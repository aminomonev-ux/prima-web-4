// scripts/test-renaksi-rab-balapan.mts — balapan jalur tulis RAB (konsep RAB §17.3, R1–R8).
// Jalankan: npx tsx --env-file=.env.local scripts/test-renaksi-rab-balapan.mts   (MySQL kotak pasir 2068)
//
// Tiap pasangan diputar BERBARENGAN SUNGGUHAN dan deterministik, dalam dua urutan: koneksi uji memegang kunci tahun
// Renaksi, jalur pertama dijalankan dan dibuktikan menunggu (performance_schema.data_lock_waits, dihitung per
// TRANSAKSI penunggu), lalu jalur kedua sampai dua-duanya menunggu, baru kuncinya dilepas — antrean InnoDB melayani
// yang datang lebih dulu. Jalur yang tidak mengambil kunci tahun tidak akan pernah terlihat menunggu, dan ujinya merah.

import mysql from 'mysql2/promise'
import { sql, queryOne } from '../lib/data/db'
import { barisBaru, type BarisRab } from '../lib/renaksi/rab'
import { RabError, bacaRab, buatRab, daftarRab, finalkanRab, hapusRab, simpanRab } from '../lib/data/renaksi-rab'
import { RaMasihPunyaRabError, RaRabJadiYatimError } from '../lib/data/renaksi-rab-kait'
import { RaPaguError } from '../lib/data/renaksi-pagu'
import { upsertRencanaAksi, getRencanaAksiById, deleteRencanaAksi, ubahPaguPerubahan } from '../lib/data/rencana-aksi'
import { commitImportRenaksi, type CommitRow } from '../lib/renaksi/import-data'

const T = 2068
let lulus = 0
const gagal: string[] = []
const ok = (n: string, s: unknown, k = '') => {
  if (s) { lulus++; console.log(`  ok  ${n}`) } else { gagal.push(n); console.log(`FAIL  ${n}${k ? ' — ' + k : ''}`) }
}
const tangkap = async <X,>(fn: () => Promise<X>): Promise<X | Error> => { try { return await fn() } catch (e) { return e as Error } }
const kode = (v: unknown) => (v instanceof RabError ? v.kode : v instanceof RaPaguError ? v.kode : v instanceof Error ? v.name : 'ok')

const bersih = async () => {
  await sql`DELETE FROM renaksi_rab WHERE tahun = ${T}`
  await sql`DELETE FROM rencana_aksi WHERE tahun = ${T}`
  await sql`DELETE FROM renaksi_pagu_perubahan WHERE tahun = ${T}`
  await sql`DELETE FROM renaksi_ganti_nama WHERE tahun = ${T}`
  // L92: hanya gembok uji yang persis.
  await sql`DELETE FROM blud_locks WHERE entity = 'RA_TAHUN' AND key_id = ${String(T)}`
}

const k = await mysql.createConnection({ allowPublicKeyRetrieval: true,
  host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT || 3306),
  user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE,
})
const penunggu = async () => {
  const [r] = await k.query('SELECT COUNT(DISTINCT REQUESTING_ENGINE_TRANSACTION_ID) AS n FROM performance_schema.data_lock_waits') as unknown as [Array<{ n: number }>]
  return Number(r[0]?.n ?? 0)
}
const tunggu = async (n: number) => {
  for (let i = 0; i < 80; i++) { if (await penunggu() >= n) return true; await new Promise(res => setTimeout(res, 50)) }
  return false
}
/**
 * Jalankan `dulu` lalu `kemudian` berbarengan; `dulu` dijamin memegang kunci tahun lebih dulu. Memulangkan hasil
 * keduanya + bukti bahwa dua-duanya memang menunggu kunci yang sama.
 */
async function balap(dulu: () => Promise<unknown>, kemudian: () => Promise<unknown>): Promise<{ a: unknown; b: unknown; antre: boolean }> {
  await k.query('START TRANSACTION')
  await k.query('INSERT IGNORE INTO blud_locks (entity, key_id, version) VALUES (?, ?, 0)', ['RA_TAHUN', String(T)])
  await k.query('SELECT version FROM blud_locks WHERE entity = ? AND key_id = ? FOR UPDATE', ['RA_TAHUN', String(T)])
  const pa = tangkap(dulu)
  const satu = await tunggu(1)
  const pb = tangkap(kemudian)
  const dua = await tunggu(2)
  await k.query('COMMIT')
  const [a, b] = await Promise.all([pa, pb])
  return { a, b, antre: satu && dua }
}

const user = await queryOne<{ id: number }>(sql`SELECT id FROM users LIMIT 1`)
if (!user) { console.log('tidak ada user'); process.exit(1) }
const uid = Number(user.id)
const dasar = { tahun: T, jenis: 'Akumulatif' as const, satuan: '%', target_rpjmd: 100, target_tahunan: 100, q1_target: 25, q2_target: 25, q3_target: 25, q4_target: 25 }
const PROG = 'PROG BAL', KEG = 'KEG BAL', SUB = 'SUB BAL'
const identitas = { tahun: T, program: PROG, kegiatan: KEG, sub_kegiatan: SUB, jenis: 'MURNI' as const, judul: '', sumber: '', pagu: null as number | null }
const rinci = (uraian: string, harga: number): BarisRab => ({ ...barisBaru('RINCIAN'), uraian, volume: 1, harga_satuan: harga })
const simpan = (id: number, v: number, baris: BarisRab[]) => simpanRab({ id, tahun: T, expected_version: v, judul: '', sumber: '', pagu: null, catatan: null, baris }, uid)
const uraian = async (id: number) => (await bacaRab(T, id))?.baris.map(b => b.uraian).join(',') ?? '(hilang)'
const yatim = async () => (await daftarRab(T)).filter(d => d.yatim).length

/** Keadaan awal tiap skenario: satu program, satu kegiatan, satu sub kegiatan berindikator tunggal. */
async function siapkan(): Promise<{ idSub: number }> {
  await bersih()
  await upsertRencanaAksi({ ...dasar, level: 'program', program: PROG, indikator: 'IND PROG BAL' }, uid)
  await upsertRencanaAksi({ ...dasar, level: 'kegiatan', program: PROG, kegiatan: KEG, indikator: 'IND KEG BAL' }, uid)
  const idSub = await upsertRencanaAksi({ ...dasar, level: 'sub-kegiatan', program: PROG, kegiatan: KEG, sub_kegiatan: SUB, indikator: 'IND SUB BAL' }, uid)
  return { idSub }
}

try {
  // ── R1 ────────────────────────────────────────────────────────────────────────
  console.log('\nR1. Simpan × Simpan, dokumen dan angka kunci yang sama')
  {
    await siapkan()
    const id = await buatRab(identitas, uid)
    const h = await balap(() => simpan(id, 0, [rinci('dari A', 100)]), () => simpan(id, 0, [rinci('dari B', 200)]))
    ok('R1a dua-duanya antre di kunci tahun', h.antre)
    ok('R1b yang datang dulu menang, yang kedua ditolak angka kuncinya', kode(h.a) === 'ok' && kode(h.b) === 'VERSION_CONFLICT', `${kode(h.a)}/${kode(h.b)}`)
    const d = (await bacaRab(T, id))!
    ok('R1c isi tersimpan milik pemenang, versinya naik tepat satu', await uraian(id) === 'dari A' && d.dokumen.version === 1 && d.dokumen.total === 100)
  }

  // ── R2 ────────────────────────────────────────────────────────────────────────
  console.log('\nR2. Simpan × Hapus dokumen')
  {
    await siapkan()
    let id = await buatRab(identitas, uid)
    let h = await balap(() => simpan(id, 0, [rinci('tersimpan', 100)]), () => hapusRab(T, id, 0))
    ok('R2a simpan dulu: simpan masuk, hapus ditolak (angka kuncinya sudah basi), dokumen utuh', h.antre && kode(h.a) === 'ok' && kode(h.b) === 'VERSION_CONFLICT' && await uraian(id) === 'tersimpan', `${kode(h.a)}/${kode(h.b)}`)
    await hapusRab(T, id, 1)
    id = await buatRab(identitas, uid)
    h = await balap(() => hapusRab(T, id, 0), () => simpan(id, 0, [rinci('terlambat', 100)]))
    ok('R2b hapus dulu: hapus masuk, simpan dijawab "tidak ada", tidak ada baris tertinggal',
      h.antre && kode(h.a) === 'ok' && kode(h.b) === 'TIDAK_ADA' && await bacaRab(T, id) === null
      && Number((await queryOne<{ n: number }>(sql`SELECT COUNT(*) AS n FROM renaksi_rab_baris WHERE rab_id = ${id}`))?.n) === 0, `${kode(h.a)}/${kode(h.b)}`)
  }

  // ── R3 ────────────────────────────────────────────────────────────────────────
  console.log('\nR3. Buat × Buat, sub kegiatan + jenis + judul sama')
  {
    await siapkan()
    const h = await balap(() => buatRab({ ...identitas, judul: 'Kembar' }, uid), () => buatRab({ ...identitas, judul: 'kembar ' }, uid))
    ok('R3a yang kedua ditolak judul kembar', h.antre && kode(h.a) === 'ok' && kode(h.b) === 'JUDUL_KEMBAR', `${kode(h.a)}/${kode(h.b)}`)
    ok('R3b hanya satu dokumen yang lahir', (await daftarRab(T)).length === 1)
  }

  // ── R4 ────────────────────────────────────────────────────────────────────────
  console.log('\nR4. Simpan RAB × ganti nama sub kegiatan')
  for (const urutan of ['simpan dulu', 'ganti nama dulu'] as const) {
    const { idSub } = await siapkan()
    const id = await buatRab(identitas, uid)
    const v = (await getRencanaAksiById(idSub))!.version
    const sim = () => simpan(id, 0, [rinci('isi', 100)])
    const nama = () => upsertRencanaAksi({ ...dasar, id: idSub, expected_version: v, level: 'sub-kegiatan', program: PROG, kegiatan: KEG, sub_kegiatan: 'SUB BAL BARU', indikator: 'IND SUB BAL' }, uid)
    const h = urutan === 'simpan dulu' ? await balap(sim, nama) : await balap(nama, sim)
    const d = (await bacaRab(T, id))!
    ok(`R4 ${urutan}: dua-duanya masuk, nama baru bertahan, isi tersimpan, tidak yatim`,
      h.antre && kode(h.a) === 'ok' && kode(h.b) === 'ok' && d.dokumen.sub_kegiatan === 'SUB BAL BARU' && await uraian(id) === 'isi' && !d.dokumen.yatim, `${kode(h.a)}/${kode(h.b)} ${d.dokumen.sub_kegiatan}`)
  }

  // ── R5 ────────────────────────────────────────────────────────────────────────
  console.log('\nR5. Buat RAB × hapus indikator terakhir sub kegiatannya')
  {
    let { idSub } = await siapkan()
    let h = await balap(() => buatRab(identitas, uid), async () => deleteRencanaAksi((await getRencanaAksiById(idSub))!))
    ok('R5a buat dulu: dokumen lahir, hapus indikator ditolak', h.antre && kode(h.a) === 'ok' && h.b instanceof RaMasihPunyaRabError && !!(await getRencanaAksiById(idSub)), `${kode(h.a)}/${kode(h.b)}`)
    ok('R5b tidak ada dokumen yatim', await yatim() === 0);
    ({ idSub } = await siapkan())
    const baris = (await getRencanaAksiById(idSub))!
    h = await balap(() => deleteRencanaAksi(baris), () => buatRab(identitas, uid))
    ok('R5c hapus dulu: indikator terhapus, Buat ditolak karena sub kegiatannya sudah tidak ada', h.antre && kode(h.a) === 'ok' && kode(h.b) === 'SUB_TIDAK_ADA' && !(await getRencanaAksiById(idSub)), `${kode(h.a)}/${kode(h.b)}`)
    ok('R5d tidak ada dokumen yang lahir tanpa sub kegiatan', (await daftarRab(T)).length === 0)
  }

  // ── R6 ────────────────────────────────────────────────────────────────────────
  console.log('\nR6. Buat RAB × Impor Renaksi yang membuang sub kegiatannya')
  {
    const pengganti: CommitRow = {
      level: 'sub-kegiatan', kode: null, nama: 'SUB PENGGANTI', induk_tujuan: null, induk_sasaran: null, induk_program: PROG, induk_kegiatan: KEG,
      outcome: null, indikator: 'IND PENGGANTI', satuan: '%', jenis: 'Akumulatif', target_tahunan: 100, q: [25, 25, 25, 25], bulan: null, anggaran: null,
    }
    const adaSub = async (nama: string) => Number((await queryOne<{ n: number }>(sql`SELECT COUNT(*) AS n FROM rencana_aksi WHERE tahun = ${T} AND level = 'sub-kegiatan' AND sub_kegiatan = ${nama}`))?.n)
    await siapkan()
    let h = await balap(() => buatRab(identitas, uid), () => commitImportRenaksi(T, 'ganti', [pengganti], uid))
    ok('R6a buat dulu: dokumen lahir, impor ditolak dan digulung seluruhnya',
      h.antre && kode(h.a) === 'ok' && h.b instanceof RaRabJadiYatimError && await adaSub(SUB) === 1 && await adaSub('SUB PENGGANTI') === 0, `${kode(h.a)}/${kode(h.b)}`)
    await siapkan()
    h = await balap(() => commitImportRenaksi(T, 'ganti', [pengganti], uid), () => buatRab(identitas, uid))
    ok('R6b impor dulu: impor masuk, Buat ditolak', h.antre && kode(h.a) === 'ok' && kode(h.b) === 'SUB_TIDAK_ADA' && await adaSub(SUB) === 0 && await adaSub('SUB PENGGANTI') === 1, `${kode(h.a)}/${kode(h.b)}`)
    ok('R6c di kedua urutan tidak ada dokumen yatim', await yatim() === 0 && (await daftarRab(T)).length === 0)
  }

  // ── R7 ────────────────────────────────────────────────────────────────────────
  console.log('\nR7. Buat RAB Perubahan × batalkan babak Perubahan')
  {
    await siapkan(); await ubahPaguPerubahan(T, 'mulai', uid)
    let h = await balap(() => buatRab({ ...identitas, jenis: 'PERUBAHAN' }, uid), () => ubahPaguPerubahan(T, 'batal', uid))
    ok('R7a buat dulu: dokumen lahir, pembatalan babak ditolak', h.antre && kode(h.a) === 'ok' && kode(h.b) === 'RAB_PERUBAHAN_ADA', `${kode(h.a)}/${kode(h.b)}`)
    ok('R7b babaknya masih aktif', Number((await queryOne<{ n: number }>(sql`SELECT COUNT(*) AS n FROM renaksi_pagu_perubahan WHERE tahun = ${T}`))?.n) === 1)
    await siapkan(); await ubahPaguPerubahan(T, 'mulai', uid)
    h = await balap(() => ubahPaguPerubahan(T, 'batal', uid), () => buatRab({ ...identitas, jenis: 'PERUBAHAN' }, uid))
    ok('R7c batal dulu: babak batal, Buat RAB Perubahan ditolak', h.antre && kode(h.a) === 'ok' && kode(h.b) === 'PERUBAHAN_BELUM_MULAI', `${kode(h.a)}/${kode(h.b)}`)
    ok('R7d tidak ada dokumen Perubahan tanpa babak', (await daftarRab(T)).filter(d => d.jenis === 'PERUBAHAN').length === 0)
  }

  // ── R8 ────────────────────────────────────────────────────────────────────────
  console.log('\nR8. Finalisasi × Simpan')
  {
    await siapkan()
    let id = await buatRab(identitas, uid)
    let v = (await simpan(id, 0, [rinci('sah', 100)])).version
    let h = await balap(() => finalkanRab(T, id, v, uid), () => simpan(id, v, [rinci('menyelip', 999)]))
    let d = (await bacaRab(T, id))!
    ok('R8a finalkan dulu: dokumen final, simpanan yang menyusul ditolak dan isinya tidak berubah',
      h.antre && kode(h.a) === 'ok' && kode(h.b) === 'VERSION_CONFLICT' && d.dokumen.status === 'FINAL' && await uraian(id) === 'sah' && d.dokumen.total === 100, `${kode(h.a)}/${kode(h.b)}`)
    await siapkan()
    id = await buatRab(identitas, uid)
    v = (await simpan(id, 0, [rinci('lama', 100)])).version
    h = await balap(() => simpan(id, v, [rinci('baru', 250)]), () => finalkanRab(T, id, v, uid))
    d = (await bacaRab(T, id))!
    ok('R8b simpan dulu: isi baru masuk, finalisasi ditolak — yang difinalkan tidak pernah isi yang belum dilihat pemfinalnya',
      h.antre && kode(h.a) === 'ok' && kode(h.b) === 'VERSION_CONFLICT' && d.dokumen.status === 'DRAFT' && await uraian(id) === 'baru', `${kode(h.a)}/${kode(h.b)}`)
    h = await balap(() => finalkanRab(T, id, d.dokumen.version, uid), () => hapusRab(T, id, d.dokumen.version))
    ok('R8c finalkan × hapus: finalkan dulu, hapus ditolak dan dokumennya utuh', h.antre && kode(h.a) === 'ok' && kode(h.b) === 'VERSION_CONFLICT' && (await bacaRab(T, id))?.dokumen.status === 'FINAL', `${kode(h.a)}/${kode(h.b)}`)
  }
} catch (e) {
  ok('uji balapan selesai tanpa galat tak terduga', false, e instanceof Error ? `${e.name}: ${e.message}` : String(e))
} finally {
  await k.query('ROLLBACK').catch(() => {})
  await k.end()
  await bersih()
  console.log(`\n  (kotak pasir ${T} dibersihkan)`)
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`)
if (gagal.length) { for (const g of gagal) console.log('  GAGAL ' + g); process.exit(1) }
process.exit(0)
