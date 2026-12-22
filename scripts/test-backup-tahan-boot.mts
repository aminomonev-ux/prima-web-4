// scripts/test-backup-tahan-boot.mts — regresi "backup & cron kejaran saat laptop baru menyala" (2026-12-07)
//
//   npx tsx --env-file=.env.local scripts/test-backup-tahan-boot.mts
//
// Kejadian: jadwal 12.00 Jumat terlewat → Senin 06.21 Task Scheduler mengejarnya pada detik laptop menyala,
// MySQL baru hidup 06.33 → backup & cadangan BLUD gagal dan tidak dicoba lagi. Lalu Uji Drive 07.42 menulis
// "terakhir berhasil" untuk tujuan backup, sehingga tiga layar berbunyi sehat padahal backup terakhir 3 Des.
// Konsep: docs/konsep/sistem/CONCEPT-drive-terpusat.md §21.
// Bagian C & D memakai MySQL sungguhan (baris uji ber-file_id `UJI-TAHAN-BOOT-*`, dibersihkan; baris
// drive_health backup_db dipulihkan). Tanpa DB: GAGAL, bukan dilewati.

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const req = createRequire(import.meta.url)
const { tungguSiap, galatSambungan, pesanGalat } = req('./tunggu-siap.js') as {
  tungguSiap: (o: Record<string, unknown>) => Promise<{ siap: boolean; percobaan: number; lamaMs: number; bukanSambungan?: boolean; galat?: unknown }>
  galatSambungan: (e: unknown) => boolean
  pesanGalat: (e: unknown) => string
}

let lulus = 0
const gagal: string[] = []
function cek(nama: string, syarat: boolean) { if (syarat) lulus++; else gagal.push(nama) }
const baca = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const kode = (p: string) => baca(p).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')

// ── A. tungguSiap (murni, jam tiruan) ────────────────────────────────────────
const tolak = (code: string) => Object.assign(new Error(''), { code })
function jamTiruan() {
  let t = 0; const tidur: number[] = []
  return { kini: () => t, tidur: async (ms: number) => { tidur.push(ms); t += ms }, tidurnya: tidur }
}
{
  const j = jamTiruan(); let n = 0
  const h = await tungguSiap({ coba: async () => { n++ }, batasMs: 600_000, selangMs: 15_000, ...j })
  cek('A1 langsung siap: satu percobaan, tanpa menunggu', h.siap && h.percobaan === 1 && n === 1 && j.tidurnya.length === 0)
}
{
  const j = jamTiruan(); let n = 0; let kabar = 0
  const h = await tungguSiap({ coba: async () => { if (++n <= 3) throw tolak('ECONNREFUSED') }, batasMs: 600_000, selangMs: 15_000, saatMenunggu: () => { kabar++ }, ...j })
  cek('A2 MySQL hidup pada percobaan ke-4: siap, menunggu 3 × 15 detik, dikabarkan SEKALI',
    h.siap && h.percobaan === 4 && h.lamaMs === 45_000 && j.tidurnya.join() === '15000,15000,15000' && kabar === 1)
}
{
  const j = jamTiruan(); let n = 0
  const h = await tungguSiap({ coba: async () => { n++; throw tolak('ECONNREFUSED') }, batasMs: 60_000, selangMs: 15_000, ...j })
  cek('A3 tidak pernah hidup: berhenti tepat di batas (5 percobaan dalam 60 detik), galatnya dipulangkan',
    !h.siap && !h.bukanSambungan && h.percobaan === 5 && n === 5 && h.lamaMs === 60_000 && galatSambungan(h.galat))
}
{
  const j = jamTiruan(); let n = 0
  const h = await tungguSiap({ coba: async () => { n++; throw tolak('ECONNREFUSED') }, batasMs: 0, selangMs: 15_000, ...j })
  cek('A4 batas 0 = satu percobaan saja, tanpa menunggu', !h.siap && n === 1 && j.tidurnya.length === 0)
}
{
  const j = jamTiruan(); let n = 0
  const h = await tungguSiap({ coba: async () => { n++; throw tolak('ER_ACCESS_DENIED_ERROR') }, batasMs: 600_000, selangMs: 15_000, ...j })
  cek('A5 sandi salah TIDAK ditunggu: berhenti di percobaan pertama, ditandai bukan soal sambungan',
    !h.siap && h.bukanSambungan === true && n === 1 && j.tidurnya.length === 0)
}
cek('A6 galatSambungan: kode langsung, AggregateError (localhost dua alamat), dan yang bukan',
  galatSambungan(tolak('ECONNREFUSED')) && galatSambungan(tolak('ETIMEDOUT')) && galatSambungan(tolak('PROTOCOL_CONNECTION_LOST'))
  && galatSambungan({ errors: [tolak('ECONNREFUSED'), tolak('ECONNREFUSED')] })
  && !galatSambungan(tolak('ER_ACCESS_DENIED_ERROR')) && !galatSambungan(tolak('ER_BAD_DB_ERROR')) && !galatSambungan(null) && !galatSambungan(new Error('x')))
cek('A7 pesanGalat tidak pernah kosong (log 7 Des: "drive_health:" tanpa sebab)',
  pesanGalat(tolak('ECONNREFUSED')) === 'ECONNREFUSED' && pesanGalat(new Error('  a \n b ')) === 'a b' && pesanGalat(undefined).length > 0)

// ── B. Kabel skrip backup ────────────────────────────────────────────────────
{
  const s = kode('scripts/backup-db.js')
  const utama = s.slice(s.indexOf('async function main()'))
  const iKunci = utama.indexOf('ambilKunci()'), iTunggu = utama.indexOf('await tungguMysql();'), iDrive = utama.indexOf('getDriveClient()'), iDump = utama.indexOf('createEncryptedDump(')
  cek('B1 MySQL ditunggu SESUDAH kunci dipegang dan SEBELUM folder, catatan, dan dump', iKunci > 0 && iTunggu > iKunci && iDrive > iTunggu && iDump > iDrive)
  const t = s.slice(s.indexOf('async function tungguMysql()'), s.indexOf('function jenisGalat('))
  cek('B2 batas tunggu bawaan 10 menit, bisa diatur BACKUP_TUNGGU_DB_MENIT (0 = tidak menunggu)',
    s.includes('const TUNGGU_DB_BAWAAN_MENIT = 10;') && t.includes("parseInt(process.env.BACKUP_TUNGGU_DB_MENIT ?? '', 10)")
    && t.includes('Number.isFinite(isian) && isian >= 0 ? isian : TUNGGU_DB_BAWAAN_MENIT') && t.includes('batasMs: menit * 60_000'))
  cek('B3 koneksi yang gagal dibuang sebelum dicoba lagi (tidak menyimpan koneksi mati)', /catch \(e\) \{\s*if \(koneksi\) \{ try \{ await koneksi\.end\(\); \} catch \{[^}]*\} \}\s*koneksi = null;\s*throw e;/.test(t))
  cek('B4 batas habis = FATAL berkode keluar 1 (Task Scheduler mengulang); galat lain = catatan dilewati seperti dulu',
    t.includes('fail(`MySQL tidak menjawab selama ${menit} menit') && t.includes("if (h.bukanSambungan) { log('DB-CATAT'")
    && s.includes('process.exitCode = 1;'))
  cek('B5 log menyebut menunggu & siap', t.includes("log('DB-TUNGGU'") && t.includes("log('DB-SIAP'"))
  cek('B6 pesan galat catatan tidak lagi kosong', s.includes('`drive_health: ${pesanGalat(e)}`') && s.includes('`drive_arsip: ${pesanGalat(e)}`')
    && s.includes('`folder backup tidak bisa disiapkan: ${pesanGalat(e)}`'))
}

// ── C. MySQL sungguhan: galat asli mysql2 dikenali, lalu tersambung ───────────
{
  try {
    const mysql = req('mysql2/promise') as { createConnection: (o: Record<string, unknown>) => Promise<{ query: (q: string) => Promise<unknown>; end: () => Promise<void> }> }
    const dasar = { host: process.env.MYSQL_HOST ?? 'localhost', user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD ?? '', database: process.env.MYSQL_DATABASE }
    const asli = Number(process.env.MYSQL_PORT ?? 3306)
    let galatAsli: unknown = null
    try { await mysql.createConnection({ allowPublicKeyRetrieval: true, ...dasar, port: 1, connectTimeout: 4000 }) } catch (e) { galatAsli = e }
    cek(`C1 galat mysql2 ke port tertutup dikenali sebagai "belum hidup" (${pesanGalat(galatAsli)})`, galatAsli !== null && galatSambungan(galatAsli))
    let galatSandi: unknown = null
    try { await mysql.createConnection({ allowPublicKeyRetrieval: true, ...dasar, port: asli, password: 'sandi-contoh-salah-' + Date.now() }) } catch (e) { galatSandi = e }
    cek(`C2 sandi salah BUKAN "belum hidup" (${pesanGalat(galatSandi).slice(0, 40)})`, galatSandi !== null && !galatSambungan(galatSandi))
    // Dua percobaan pertama ke port tertutup (MySQL "belum hidup"), sesudahnya port asli.
    let n = 0; const tidur: number[] = []
    const h = await tungguSiap({
      coba: async () => { const c = await mysql.createConnection({ allowPublicKeyRetrieval: true, ...dasar, port: ++n <= 2 ? 1 : asli, connectTimeout: 4000 }); await c.query('SELECT 1'); await c.end() },
      batasMs: 60_000, selangMs: 10, tidur: async (ms: number) => { tidur.push(ms) },
    })
    cek('C3 menunggu melewati dua kegagalan sambungan sungguhan lalu tersambung', h.siap && h.percobaan === 3 && tidur.length === 2)
  } catch (e) { gagal.push(`C  MySQL tidak terjangkau: ${(e as Error).message.slice(0, 140)}`) }
}

// ── D. "Backup terakhir" = berkas yang benar-benar naik, bukan catatan sambungan ──
{
  const src = kode('lib/services/drive-uji.ts')
  cek('D1 statusBackup & panel Drive membaca backupTerakhirNaik (manifest), bukan drive_health',
    src.includes("SELECT MAX(dibuat_pada) AS t FROM drive_arsip WHERE tujuan = 'backup_db'")
    && src.includes('const terakhirOk = await backupTerakhirNaik();') && src.includes('backup: backupBasi(await backupTerakhirNaik(), PROSES_MULAI, waktuSekarangWIB()),')
    && !src.includes("kesehatan.get('backup_db')?.terakhir_ok") && !/FROM drive_health WHERE tujuan = 'backup_db'/.test(src))
  cek('D2 Uji Drive tetap mencatat sambungan (menutup temuan "unggahan gagal"), jadi sumbernya memang harus dipisah',
    /baris\.ok = true;\s*await catatKesehatan\(tujuan\);/.test(src))
  cek('D3 tabel Kesehatan per tujuan menyebut kolomnya "sambungan", dan menunjuk daftar backup',
    kode('app/(dashboard)/admin/_panels/TabDriveBackup.tsx').includes('<th>Sambungan terakhir berhasil</th>')
    && baca('app/(dashboard)/admin/_panels/TabDriveBackup.tsx').includes('bukan tanggal backup'))

  try {
    const { sql } = await import('../lib/data/db')
    const { statusBackup, backupTerakhirNaik } = await import('../lib/services/drive-uji')
    const { catatKesehatan } = await import('../lib/services/drive-catatan')
    const bersih = async () => { await sql`DELETE FROM drive_arsip WHERE file_id LIKE 'UJI-TAHAN-BOOT-%'` }
    const lama = await sql`SELECT CAST(terakhir_ok_at AS CHAR) AS terakhir_ok_at, CAST(terakhir_gagal_at AS CHAR) AS terakhir_gagal_at,
                                  pesan, kode, jumlah_ok, jumlah_gagal FROM drive_health WHERE tujuan = 'backup_db'` as Record<string, unknown>[]
    try {
      await bersih()
      const awal = await backupTerakhirNaik()
      // Yang dilakukan Uji Drive saat lulus: mencatat sambungan berhasil SEKARANG untuk tujuan backup.
      await catatKesehatan('backup_db')
      const sesudahUji = await statusBackup()
      cek(`D4 Uji yang lulus TIDAK menggeser "backup terakhir" (tetap ${awal ?? 'belum ada'})`, sesudahUji.terakhirOk === awal)
      await sql`INSERT INTO drive_arsip (tujuan, file_id, nama, sumber, dibuat_pada) VALUES ('backup_db', 'UJI-TAHAN-BOOT-1', 'prima-db-uji.sql.gz.enc', 'backup_db', '2098-01-05 12:03:00')`
      cek('D5 berkas backup baru di manifest = backup terakhir', (await statusBackup()).terakhirOk === '2098-01-05 12:03:00')
      await sql`INSERT INTO drive_arsip (tujuan, file_id, nama, sumber, dibuat_pada, dihapus_pada) VALUES ('backup_db', 'UJI-TAHAN-BOOT-2', 'prima-db-uji2.sql.gz.enc', 'backup_db', '2098-01-06 12:03:00', '2098-02-01 00:00:00')`
      cek('D6 berkas yang sudah dirotasi tetap dihitung (ia memang pernah naik)', (await backupTerakhirNaik()) === '2098-01-06 12:03:00')
      await sql`INSERT INTO drive_arsip (tujuan, file_id, nama, sumber, dibuat_pada) VALUES ('salinan_lampiran', 'UJI-TAHAN-BOOT-3', 'lampiran.pdf', 'salinan', '2098-03-01 12:00:00')`
      cek('D7 berkas tujuan lain (salinan lampiran) tidak dihitung backup', (await backupTerakhirNaik()) === '2098-01-06 12:03:00')
    } finally {
      await bersih()
      await sql`DELETE FROM drive_health WHERE tujuan = 'backup_db'`
      for (const r of lama) {
        await sql`INSERT INTO drive_health (tujuan, terakhir_ok_at, terakhir_gagal_at, pesan, kode, jumlah_ok, jumlah_gagal)
                  VALUES ('backup_db', ${r.terakhir_ok_at as string | null}, ${r.terakhir_gagal_at as string | null},${r.pesan as string | null}, ${r.kode as string | null}, ${Number(r.jumlah_ok ?? 0)}, ${Number(r.jumlah_gagal ?? 0)})`
      }
    }
    const sisa = await sql`SELECT COUNT(*) AS n FROM drive_arsip WHERE file_id LIKE 'UJI-TAHAN-BOOT-%'` as { n: number }[]
    cek('D8 baris uji dibersihkan', Number(sisa[0].n) === 0)
  } catch (e) { gagal.push(`D  MySQL tidak terjangkau / gagal: ${(e as Error).message.slice(0, 160)}`) }
}

// ── E. Panduan server (HTTP & HTTPS): cron.ps1 menunggu aplikasi, tugas dicoba lagi ──
for (const p of ['docs/panduan/PANDUAN-instalasi-prima.md', 'docs/panduan/PANDUAN-instalasi-prima-https.md']) {
  const t = baca(p), n = p.includes('https') ? 'HTTPS' : 'HTTP'
  const skrip = t.slice(t.indexOf("param([Parameter(Mandatory=$true)][string]$Endpoint)"), t.indexOf('### 9.1 '))
  cek(`E1 ${n}: cron.ps1 menunggu HANYA bila aplikasi belum bisa dihubungi (ConnectFailure), sampai 10 menit`,
    skrip.includes('$batas = (Get-Date).AddMinutes(10)') && skrip.includes('[System.Net.WebExceptionStatus]::ConnectFailure')
    && skrip.includes('if ($belumHidup -and (Get-Date) -lt $batas) { Start-Sleep -Seconds 30; continue }'))
  cek(`E2 ${n}: berhasil keluar 0, gagal dicatat lalu keluar 1 (supaya Task Scheduler mengulang)`,
    skrip.indexOf('exit 0') > skrip.indexOf(' OK $Endpoint') && skrip.indexOf('exit 1') > skrip.indexOf(' GAGAL $Endpoint'))
  cek(`E3 ${n}: coba-lagi 3× selang 10 menit di fungsi pemasang cron DAN tugas backup`,
    t.split('-RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 10)').length - 1 >= 3)
  cek(`E4 ${n}: perintah untuk tugas yang sudah terpasang mengubah properti, tidak mengganti seluruh setelan`,
    t.includes("$s = $_.Settings; $s.RestartCount = 3; $s.RestartInterval = 'PT10M'; Set-ScheduledTask") && t.includes("-notmatch 'hidupkan'"))
  cek(`E5 ${n}: judul bagian menyebut empat setelan`, t.includes('### 9.1 Laptop yang dimatikan tiap malam — empat setelan wajib'))
}

// ── F. Kartu Pemeriksaan: yang perlu dilihat = kartu, yang bersih = daftar ringkas ──
{
  const pm = kode('app/(dashboard)/admin/_panels/TabPemeriksaan.tsx')
  cek('F1 temuan dipisah: perlu dilihat (bukan aman) dan bersih (aman)',
    pm.includes("const perlu = isi.filter(t => t.keparahan !== 'aman');") && pm.includes("const bersih = isi.filter(t => t.keparahan === 'aman');"))
  cek('F2 hanya yang perlu dilihat yang digambar sebagai kartu', pm.includes('{perlu.map(t => <KartuTemuan key={t.id}') && !pm.includes('{isi.map(t => <KartuTemuan'))
  cek('F3 yang bersih satu baris per butir, rinciannya dibuka per baris', pm.includes('aria-expanded={terbuka}') && pm.includes('{terbuka && <div className="ap-pm-baris-isi"><IsiTemuan'))
  cek('F4 SATU susunan isi untuk kartu dan baris (IsiTemuan dipakai dua-duanya)', pm.split('<IsiTemuan t={t}').length === 3)
  cek('F5 pintasan temuan tetap ada', pm.includes('onClick={() => onKeAkses(o.id)}') && pm.includes('onClick={() => onKeTab(t.keTab!)}'))
  const css = baca('app/(dashboard)/admin/admin.css')
  cek('F6 kartu sebaris sama tinggi (stretch), tidak lagi meninggalkan ruang kosong', /\.ap-pm-daftar\{[^}]*align-items:stretch;\}/.test(css) && !/\.ap-pm-daftar\{[^}]*align-items:start;\}/.test(css))
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`)
for (const g of gagal) console.log(`  GAGAL ${g}`)
process.exit(gagal.length ? 1 : 0)
