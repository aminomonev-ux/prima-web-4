// scripts/test-pusat-kendali-tahap1.mts — regresi Pusat Kendali Tahap 1 (betulkan yang keliru)
//
//   npx tsx --env-file=.env.local scripts/test-pusat-kendali-tahap1.mts
//
// Konsep: docs/konsep/sistem/CONCEPT-pusat-kendali.md §2 (J1, J3, E1, E2, S1–S3, W4, U1, P1), §9 Tahap 1.
// Bagian F menulis satu baris audit di dalam transaksi yang di-ROLLBACK (tanpa DB: GAGAL, bukan dilewati,
// karena J3/E2 justru soal kolom basis data).

import { readFileSync } from 'node:fs'
import mysql from 'mysql2/promise'
import { JENIS_AUDIT, MODUL_AUDIT, isJenisAudit, jenisMilikModul, modulAudit, nadaJenisAudit } from '../lib/security/jenis-audit'
import {
  barisBerbagiDrive, susunStatusKeamanan, tingkatKeamanan, ujiAturanSandi, type FaktaServer,
} from '../lib/admin/status-keamanan'
import { StrongPasswordSchema } from '../lib/data/auth-schemas'
import { putusanInduk, sisaTakTerbaca } from '../lib/services/drive-status'

let lulus = 0
const gagal: string[] = []
function cek(nama: string, syarat: boolean) { if (syarat) lulus++; else gagal.push(nama) }
const baca = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const kode = (p: string) => baca(p).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')
const SKEMA = baca('docs/schema-mysql.sql')
const MIGRASI = baca('docs/migrations/migration-audit-email-lebar.sql')
const terpanjang = JENIS_AUDIT.reduce((a, j) => (j.length > a.length ? j : a), '')

// ── A. J3: lebar kolom audit ─────────────────────────────────────────────────
function lebarSkema(tabel: string, kolom: string): number | null {
  const blok = SKEMA.slice(SKEMA.indexOf(`CREATE TABLE IF NOT EXISTS ${tabel} (`))
  const m = blok.slice(0, blok.indexOf(') ENGINE')).match(new RegExp(`\\n\\s*${kolom}\\s+VARCHAR\\((\\d+)\\)`))
  return m ? Number(m[1]) : null
}
{
  const lebar = lebarSkema('audit_log', 'event_type')
  cek(`A1 skema audit_log.event_type (${lebar}) ≥ jenis terpanjang ${terpanjang} (${terpanjang.length})`, lebar !== null && lebar >= terpanjang.length)
  cek('A2 PROMOTION_BOOTSTRAP_SUPER_ADMIN termasuk daftar & muat di skema', JENIS_AUDIT.includes('PROMOTION_BOOTSTRAP_SUPER_ADMIN') && (lebar ?? 0) >= 31)
  cek('A3 migrasi melebarkan kolom ke 64', /ALTER TABLE audit_log MODIFY event_type VARCHAR\(64\) NOT NULL/.test(MIGRASI))
}

// ── B. E2: status email ⊆ ENUM ───────────────────────────────────────────────
{
  const sumberEmail = kode('lib/services/email.ts')
  const m = sumberEmail.match(/STATUS_EMAIL = \[([^\]]+)\]/)
  const status = m ? [...m[1].matchAll(/'([A-Z_]+)'/g)].map((x) => x[1]) : []
  cek('B1 STATUS_EMAIL terbaca (≥ 5 status)', status.length >= 5)
  const blok = SKEMA.slice(SKEMA.indexOf('CREATE TABLE IF NOT EXISTS email_log ('))
  const en = blok.match(/status\s+ENUM\(([^)]+)\)/)?.[1] ?? ''
  const kurang = status.filter((s) => !en.includes(`'${s}'`))
  cek(`B2 tiap STATUS_EMAIL ada di ENUM skema (kurang: ${kurang.join(', ') || '-'})`, kurang.length === 0)
  const enMig = MIGRASI.match(/MODIFY status ENUM\(([^)]+)\)/)?.[1] ?? ''
  cek('B3 migrasi memuat semua status', status.every((s) => enMig.includes(`'${s}'`)))
  cek('B4 tipe EmailStatus diturunkan dari STATUS_EMAIL', /type EmailStatus = typeof STATUS_EMAIL\[number\]/.test(sumberEmail))
}

// ── C. J1: daftar runtime + saringan ─────────────────────────────────────────
{
  const src = baca('lib/security/auditlog.ts')
  const union = src.slice(src.indexOf('export type AuditEventType ='), src.indexOf("';", src.indexOf('export type AuditEventType =')) + 1)
  const anggota = new Set([...union.matchAll(/\|\s*'([A-Z0-9_]+)'/g)].map((x) => x[1]))
  cek(`C1 JENIS_AUDIT (${JENIS_AUDIT.length}) = anggota AuditEventType (${anggota.size})`,
    JENIS_AUDIT.length === anggota.size && JENIS_AUDIT.every((j) => anggota.has(j)))
  const tanpaModul = JENIS_AUDIT.filter((j) => modulAudit(j) === null)
  cek(`C2 tiap jenis bermodul (tanpa: ${tanpaModul.join(', ') || '-'})`, tanpaModul.length === 0)
  const modulKosong = MODUL_AUDIT.filter((m) => jenisMilikModul(m.kunci).length === 0).map((m) => m.kunci)
  cek(`C3 tiap modul punya ≥ 1 jenis — IN () kosong = SQL rusak (kosong: ${modulKosong.join(', ') || '-'})`, modulKosong.length === 0)
  cek('C4 isJenisAudit menolak jenis karangan', isJenisAudit('LOGIN_SUCCESS') && !isJenisAudit('DROP_TABLE') && !isJenisAudit(1))
  cek('C5 contoh penggolongan', modulAudit('RA_UPSERT') === 'RENAKSI' && modulAudit('PAGU_RENAKSI_DITEMBUS') === 'RENAKSI'
    && modulAudit('PUTUSAN_KABAG') === 'USULAN' && modulAudit('PROMOTION_BOOTSTRAP_SUPER_ADMIN') === 'PROMOSI'
    && modulAudit('KINERJA_TUTUP_BULAN') === 'KINERJA' && modulAudit('FILE_DOWNLOAD_DENIED') === 'BERKAS')
  cek('C6 nada: penolakan merah, masuk hijau', nadaJenisAudit('FILE_DOWNLOAD_DENIED') === 'merah'
    && nadaJenisAudit('LOGIN_SUCCESS') === 'hijau' && nadaJenisAudit('BLUD_SAVE_DPA') === 'kuning')

  const route = kode('app/api/admin/audit-log/route.ts')
  cek('C7 route menolak jenis/modul/tanggal karangan (400)', route.includes('!isJenisAudit(eventType)') && route.includes('!isModulAudit(modul)')
    && route.includes('!POLA_TANGGAL.test(dateFrom)') && route.includes("{ status: 400 }"))
  cek('C8 route menyaring modul lewat jenisMilikModul', route.includes('AND event_type IN (${jenisMilikModul(modul)})'))
  cek('C9 route mencari detail lewat escapeLike', route.includes("AND detail LIKE ${'%' + escapeLike(cari) + '%'}"))
  const layar = kode('app/(dashboard)/admin/_panels/TabAuditTrail.tsx')
  cek('C10 layar tidak lagi mengetik daftar jenis sendiri', !layar.includes("'LOGIN_SUCCESS','LOGIN_FAILED'") && layar.includes('JENIS_AUDIT'))
  cek('C11 layar mengirim modul, rentang tanggal, cari', ["p.set('modul'", "p.set('from'", "p.set('to'", "p.set('q'"].every((x) => layar.includes(x)))
}

// ── D. S1/S3: checklist dihitung ─────────────────────────────────────────────
const SANDI = ujiAturanSandi((c) => StrongPasswordSchema.safeParse(c).success)
const dasar: FaktaServer = {
  protokol: 'https', cookieSecure: true, percayaHeaderProxy: true, backendRateLimit: 'local', sandi: SANDI,
  lebarKolomAudit: 64, jenisAuditTerpanjang: { nama: terpanjang, panjang: terpanjang.length }, enumEmailKurang: [],
  driveUji: { waktu: '2026-12-01 08:00:00', berbagi: { diperiksa: 5, takTerbaca: 0, publik: [] } }, sekarang: '2026-12-02 09:00:00',
}
const hdrOk = { csp: true, xFrame: true, hsts: true }
const nada = (f: FaktaServer, h = hdrOk as typeof hdrOk | null) =>
  Object.fromEntries(susunStatusKeamanan(f, h).map((b) => [b.kunci, b.nada]))
{
  cek('D1 aturan sandi DIUJI pada skema: min 8 + A-Z + a-z + 0-9', SANDI.minimal === 8 && SANDI.besar && SANDI.kecil && SANDI.angka)
  const lemah = ujiAturanSandi((c) => c.length >= 6)
  cek('D2 skema lemah terdeteksi (min 6, tanpa syarat huruf)', lemah.minimal === 6 && !lemah.besar && !lemah.angka)
  cek('D3 semua sehat → AMAN', tingkatKeamanan(susunStatusKeamanan(dasar, hdrOk)) === 'AMAN')

  const http = nada({ ...dasar, protokol: 'http', cookieSecure: false })
  cek('D4 HTTP → HSTS waspada (bukan centang hijau), cookie catatan', http.https === 'waspada' && http.cookie === 'catatan')
  cek('D5 HTTPS tanpa cookie Secure → bahaya', nada({ ...dasar, cookieSecure: false }).cookie === 'bahaya')
  cek('D6 IP tak terbaca → catatan, tidak menurunkan tingkat',
    nada({ ...dasar, percayaHeaderProxy: false })['rem-login'] === 'catatan'
    && tingkatKeamanan(susunStatusKeamanan({ ...dasar, percayaHeaderProxy: false, backendRateLimit: 'none' }, hdrOk)) === 'AMAN')
  cek('D7 kolom audit 30 → bahaya + menyebut migrasi',
    (() => { const b = susunStatusKeamanan({ ...dasar, lebarKolomAudit: 30 }, hdrOk).find((x) => x.kunci === 'audit')!
      return b.nada === 'bahaya' && (b.catatan ?? '').includes('migration-audit-email-lebar.sql') })())
  cek('D8 status email hilang dari ENUM → bahaya', nada({ ...dasar, enumEmailKurang: ['SKIPPED_NO_PROVIDER'] })['log-email'] === 'bahaya')
  cek('D9 header CSP hilang → bahaya; belum diperiksa → catatan',
    nada(dasar, { ...hdrOk, csp: false }).csp === 'bahaya' && nada(dasar, null).csp === 'catatan')
  cek('D10 skema sandi lemah → bahaya', nada({ ...dasar, sandi: { minimal: 6, besar: false, kecil: false, angka: false } }).sandi === 'bahaya')

  const drive = (u: FaktaServer['driveUji']) => barisBerbagiDrive({ driveUji: u, sekarang: dasar.sekarang })
  cek('D11 belum pernah Uji → waspada', drive(null).nada === 'waspada')
  cek('D12 Uji lama tanpa pemeriksaan berbagi → waspada', drive({ waktu: '2026-12-01 08:00:00' }).nada === 'waspada')
  const pub = drive({ waktu: '2026-12-01 08:00:00', berbagi: { diperiksa: 3, takTerbaca: 0, publik: [{ nama: 'Folder Usulan', folderId: 'x' }] } })
  cek('D13 folder publik → bahaya + menyebut foldernya', pub.nada === 'bahaya' && (pub.catatan ?? '').includes('Folder Usulan'))
  cek('D14 Uji > 30 hari → waspada', drive({ waktu: '2026-10-01 08:00:00', berbagi: { diperiksa: 3, takTerbaca: 0, publik: [] } }).nada === 'waspada')
  cek('D15 tepat 30 hari belum waspada', drive({ waktu: '2026-11-02 09:00:00', berbagi: { diperiksa: 3, takTerbaca: 0, publik: [] } }).nada === 'ok')
  cek('D16 izin tak terbaca → waspada "periksa langsung di Drive"',
    (() => { const b = drive({ waktu: '2026-12-01 08:00:00', berbagi: { diperiksa: 3, takTerbaca: 1, publik: [] } })
      return b.nada === 'waspada' && b.nilai === '1 folder tidak terbaca' && (b.catatan ?? '').includes('periksa langsung di Drive') })())
  // Folder induk tak terbaca disimpulkan dari subfolder langsungnya (CONCEPT-drive-terpusat §22).
  const simpul = (anak: number, publik: number, takTerbaca = 1, daftarPublik: { nama: string; folderId: string }[] = []) =>
    drive({ waktu: '2026-12-01 08:00:00', berbagi: { diperiksa: 9, takTerbaca, publik: daftarPublik, indukDisimpulkan: { anak, publik } } })
  cek('D16a induk disimpulkan tertutup → ok, menyebut jumlah saksi yang BERSIH',
    (() => { const b = simpul(8, 0); return b.nada === 'ok' && b.nilai === '9 folder tertutup' && (b.catatan ?? '').includes('dari 8 subfoldernya') })())
  cek('D16b tanpa saksi (anak 0) → tetap waspada', simpul(0, 0).nada === 'waspada')
  cek('D16c induk disimpulkan, tapi ADA folder lain tak terbaca → waspada untuk sisanya saja',
    (() => { const b = simpul(8, 0, 3); return b.nada === 'waspada' && b.nilai === '2 folder tidak terbaca' })())
  cek('D16d semua saksi publik (≥ 2) → bahaya dan menunjuk folder induk',
    (() => { const b = simpul(2, 2, 1, [{ nama: 'A', folderId: 'a' }, { nama: 'B', folderId: 'b' }]); return b.nada === 'bahaya' && (b.catatan ?? '').includes('folder induknya') })())
  cek('D16e satu saksi publik sendirian TIDAK menuduh induk; sebagian publik juga tidak',
    !(simpul(1, 1, 1, [{ nama: 'A', folderId: 'a' }]).catatan ?? '').includes('folder induknya')
    && !(simpul(8, 1, 1, [{ nama: 'A', folderId: 'a' }]).catatan ?? '').includes('folder induknya'))
  cek('D16f penyimpulan tidak mengalahkan Uji kedaluwarsa',
    drive({ waktu: '2026-10-01 08:00:00', berbagi: { diperiksa: 9, takTerbaca: 1, publik: [], indukDisimpulkan: { anak: 8, publik: 0 } } }).nada === 'waspada')
  cek('D16g aturan murni: putusan & sisa',
    putusanInduk(undefined) === 'tak-tahu' && putusanInduk({ anak: 0, publik: 0 }) === 'tak-tahu' && putusanInduk({ anak: 3, publik: 0 }) === 'tertutup'
    && putusanInduk({ anak: 3, publik: 2 }) === 'tertutup' && putusanInduk({ anak: 3, publik: 3 }) === 'publik'
    && sisaTakTerbaca({ takTerbaca: 1 }) === 1 && sisaTakTerbaca({ takTerbaca: 1, indukDisimpulkan: { anak: 2, publik: 0 } }) === 0
    && sisaTakTerbaca({ takTerbaca: 0, indukDisimpulkan: { anak: 2, publik: 0 } }) === 0 && sisaTakTerbaca({}) === 0)
  {
    const uji = kode('lib/services/drive-uji.ts'), layarDrive = kode('app/(dashboard)/admin/_panels/TabDriveBackup.tsx')
    cek('D16h Uji menyimpulkan HANYA bila folder induk tak terbaca, dan saksi wajib masih berinduk di sana',
      uji.includes('if (induk && indukTakTerbaca) h.indukDisimpulkan = await saksiInduk(induk, tujuan, terbaca);')
      && uji.includes('if (!(await indukFolderDrive(folderId))?.includes(induk)) continue;')
      && uji.includes('if (!folderId || folderId === induk || !terbaca.has(folderId)) continue;'))
    cek('D16i layar Drive & Tinjauan memakai aturan yang sama (putusanInduk / sisaTakTerbaca), bukan takTerbaca mentah',
      layarDrive.includes('const induk = putusanInduk(b.indukDisimpulkan);') && layarDrive.includes('const sisa = sisaTakTerbaca(b);')
      && layarDrive.includes('{sisa > 0 && (') && !layarDrive.includes('{b.takTerbaca > 0 && (')
      && kode('lib/admin/folder-drive-tinjauan.ts').includes("takTerbaca: sisaTakTerbaca(uji?.berbagi ?? {}),"))
    cek('D16j kartu Pemeriksaan yang hijau karena disimpulkan menyebut dasarnya',
      kode('lib/admin/kesehatan-aturan.ts').includes("contoh: berbagi.nada === 'ok' ? (berbagi.catatan ? [berbagi.catatan] : []) : [berbagi.nilai],"))
  }
  cek('D17 publik menang atas uji kedaluwarsa', drive({ waktu: '2026-01-01 08:00:00', berbagi: { diperiksa: 3, takTerbaca: 1, publik: [{ nama: 'A', folderId: 'a' }] } }).nada === 'bahaya')

  const layar = kode('app/(dashboard)/admin/_panels/TabSecurityStatus.tsx')
  cek('D18 checklist tidak lagi ditulis tangan', !layar.includes('SEC_CHECKS') && !/ok:\s*true/.test(layar) && layar.includes('susunStatusKeamanan('))
  cek('D19 S2: banner tanpa rgba mentah', !/rgba\(/.test(layar))
  const auth = kode('lib/security/auth.ts')
  const syarat = "process.env.COOKIE_SECURE !== 'false' && process.env.NODE_ENV === 'production'"
  const setCookie = auth.slice(auth.indexOf('export async function setSessionCookie'), auth.indexOf('export async function clearSessionCookie'))
  const pembaca = auth.slice(auth.indexOf('export function cookieSesiSecure'), auth.indexOf('export async function setSessionCookie'))
  cek('D20 cookieSesiSecure = syarat setSessionCookie persis', setCookie.includes(syarat) && pembaca.includes(syarat))
  const route = kode('app/api/admin/system-status/route.ts')
  cek('D21 route menguji sandi pada StrongPasswordSchema & membaca drive_uji_terakhir, tanpa memanggil Google',
    route.includes('StrongPasswordSchema.safeParse') && route.includes('KUNCI_UJI_TERAKHIR') && !/from '@\/lib\/services\/drive'/.test(route))
}

// ── E. E1, W4, U1, P1 ────────────────────────────────────────────────────────
{
  cek('E1 tab Email menyebut pengiriman tidak terpasang', kode('app/(dashboard)/admin/_panels/TabEmailNotif.tsx').includes('Pengiriman email tidak terpasang di edisi intranet'))
  const admin = kode('app/(dashboard)/admin/admin-client.tsx')
  // Sejak rel diringkas (7 Des) Promosi jadi tujuan di dalam Pusat Akses; yang dijaga W4 tetap: bukan "Permintaan", id tetap.
  cek('W4 tujuan promosi bernama "Promosi" (bukan "Permintaan"), id tetap',
    admin.includes("{ id: 'promotion', label: 'Promosi',") && !/label: 'Permintaan/.test(admin))
  cek('U1 kepala Admin memakai UserBadge, menu buatan sendiri hilang',
    admin.includes('<UserBadge') && !admin.includes("router.push('/menu')") && !admin.includes('function handleLogout'))
  cek('P1 Sakelar & Pemeliharaan menyebut tugas terjadwal tetap berjalan',
    kode('app/(dashboard)/admin/_panels/TabAppControl.tsx').includes('<b>tetap berjalan</b>')
    && kode('app/(dashboard)/admin/_panels/TabPemeliharaan.tsx').includes('<b>tetap berjalan</b>'))
}

// ── F. DB: kolom sungguhan menerima jenis terpanjang ─────────────────────────
{
  let c: mysql.Connection | null = null
  try {
    c = await mysql.createConnection({ allowPublicKeyRetrieval: true,
      host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT ?? 3306),
      user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE,
    })
    await c.beginTransaction()
    await c.query('INSERT INTO audit_log (username, event_type, detail) VALUES (?, ?, ?)', ['uji.tahap1', terpanjang, 'uji'])
    const [r] = await c.query('SELECT event_type FROM audit_log WHERE username = ? ORDER BY id DESC LIMIT 1', ['uji.tahap1']) as unknown as [{ event_type: string }[]]
    cek(`F1 audit_log menyimpan ${terpanjang} utuh`, r[0]?.event_type === terpanjang)
    await c.query('INSERT INTO email_log (recipient, subject, event_type, status) VALUES (?, ?, ?, ?)', ['uji@lokal', 'uji', 'UJI', 'SKIPPED_NO_PROVIDER'])
    cek('F2 email_log menerima SKIPPED_NO_PROVIDER', true)
    await c.rollback()
  } catch (e) {
    cek(`F DB: ${(e as Error).message}`, false)
    try { await c?.rollback() } catch { /* */ }
  } finally { await c?.end() }
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`)
for (const g of gagal) console.log('  GAGAL ' + g)
process.exit(gagal.length ? 1 : 0)
