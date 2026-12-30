// scripts/test-pusat-kendali-tahap5c.mts — regresi Pusat Kendali Tahap 5c (izin per menu IKI)
//
//   npx tsx --env-file=.env.local scripts/test-pusat-kendali-tahap5c.mts
//
// Konsep: docs/konsep/sistem/CONCEPT-pusat-kendali.md §13.2, §9 Tahap 5.
// Bagian F memakai MySQL sungguhan: akun uji `uji.tk5c.*`, dibersihkan di awal & akhir. Tanpa DB: GAGAL.

import { readFileSync } from 'node:fs'
import {
  ATURAN_IKI, MENU_IKI, TUGAS_IKI, izinMenu, bolehEdit, bolehBuka, type MenuIki,
} from '../lib/iki/izin-menu'
import { aplikasiMenu, izinMenuRegistry, keyMenuIki, type Izin } from '../lib/registry/menu-apps'
import { pilihanSah } from '../lib/admin/tabel-orang-menu'
import { ROLE_LABELS } from '../lib/constants'
import { MODUL_APPS_DATA } from '../lib/registry/apps-data.mjs'
import { periksaPagarMenu } from './_pagar-menu.mjs'

let lulus = 0
const gagal: string[] = []
function cek(nama: string, syarat: boolean, rincian = '') { if (syarat) lulus++; else gagal.push(rincian ? `${nama} — ${rincian}` : nama) }
const baca = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const kode = (p: string) => baca(p).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')
const ALL_ROLES = Object.keys(ROLE_LABELS)
const samaHimpunan = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x))
const TULIS: MenuIki[] = ['dokumen', 'finalisasi', 'templat']

// ── A. Pembanding perilaku hari ini (§13.1 no. 1) ────────────────────────────
{
  cek('A1 empat menu sesuai §13.2', samaHimpunan(MENU_IKI, [...TULIS, 'unduh']))
  const kunci = ALL_ROLES.filter((r) => TULIS.some((m) => !bolehEdit(r, m)))
  cek(`A2 semua ${ALL_ROLES.length} peran tetap Ubah Dokumen, Finalisasi, Templat (hari ini: tiap pemegang akses)`, kunci.length === 0, kunci.join(','))
  cek('A3 Unduh baca saja', ALL_ROLES.every((r) => izinMenu(r, 'unduh') === 'LIHAT') && izinMenu('ADMIN', 'unduh', 'EDIT') === 'LIHAT')
  cek('A4 Dokumen pintu modul, tak bisa ditutup; Finalisasi bisa', bolehBuka('ADMIN', 'dokumen', 'TIDAK') && !bolehBuka('ADMIN', 'finalisasi', 'TIDAK'))
  cek('A5 tugas sesuai draf yang disetujui (keputusan #14)', JSON.stringify(TUGAS_IKI.map((t) => [t.nama, [...t.edit]])) === JSON.stringify([
    ['Penyusun IKI', ['dokumen', 'templat']], ['Penyusun & Pengesah', ['dokumen', 'templat', 'finalisasi']], ['Pemantau', []],
  ]))
  cek('A6 izin-menu.ts daun', [...baca('lib/iki/izin-menu.ts').matchAll(/^import .* from '([^']+)'/gm)].every((m) => m[1] === '@/lib/akses/aturan-menu'))
  cek('A7 peran.ts IKI (peran KOLOM tabel Custom) tidak disentuh aturan menu', !baca('lib/iki/peran.ts').includes('buatAturanMenu'))
}

// ── B. Registry & Admin Panel ────────────────────────────────────────────────
{
  const app = aplikasiMenu('iki')
  cek('B1 terdaftar di MENU_APPS: 4 menu berkunci iki.*', !!app && app.menus.length === 4
    && app.menus.every((m) => m.key.startsWith('iki.')) && keyMenuIki('finalisasi') === 'iki.finalisasi')
  const beda: string[] = []
  for (const r of ALL_ROLES) for (const m of MENU_IKI) for (const p of [null, 'EDIT', 'LIHAT', 'TIDAK'] as (Izin | null)[]) {
    if (izinMenuRegistry('iki', keyMenuIki(m), r, p) !== ATURAN_IKI.izinMenu(r, m, p)) beda.push(`${r}/${m}/${p}`)
  }
  cek('B2 registry = aturan modul untuk semua peran × menu × penimpa', beda.length === 0, beda.slice(0, 5).join(','))
  cek('B3 Admin Panel: Dokumen tanpa Tutup; Unduh tanpa Ubah',
    !pilihanSah('iki', keyMenuIki('dokumen'), 'ADMIN').includes('TIDAK')
    && JSON.stringify(pilihanSah('iki', keyMenuIki('unduh'), 'ADMIN')) === JSON.stringify(['LIHAT', 'TIDAK']))
  cek('B4 punyaMenu IKI true', (MODUL_APPS_DATA as readonly { kunci: string; punyaMenu: boolean }[]).find((m) => m.kunci === 'iki')?.punyaMenu === true)
  const ma = kode('app/api/admin/menu-access/route.ts')
  cek('B5 baris terkunci menyebut Buka FINAL & hapus FINAL = PERAN_PEMBATAL_FINAL',
    ma.includes('wewenangModul(appKey)') && kode('lib/akses/wewenang-khusus.ts').includes("app: APP_IKI, aksi: 'Buka FINAL dan hapus dokumen FINAL', peran: PERAN_PEMBATAL_FINAL,"))
}

// ── C. Route ─────────────────────────────────────────────────────────────────
{
  const r = periksaPagarMenu('iki')
  cek(`C1 semua handler tulis (${r.handler.length}) berpagar menu`, r.handler.length === 14 && r.salah.length === 0, r.salah.join('; '))
  const HARAP: Record<string, string> = {
    '. POST': "tolakKecualiEdit(g.session, 'dokumen')", '. DELETE': "tolakKecualiEdit(g.session, 'dokumen')",
    '[id] PUT': "tolakKecualiEdit(g.session, 'dokumen')", '[id]/duplicate POST': "tolakKecualiEdit(g.session, 'dokumen')",
    '[id]/versi/[versiId]/restore POST': "tolakKecualiEdit(g.session, 'dokumen')", 'salin-tahun POST': "tolakKecualiEdit(g.session, 'dokumen')",
    'import-excel POST': "tolakKecualiEdit(g.session, 'dokumen')",
    '[id]/finalize POST': "tolakKecualiEdit(g.session, 'finalisasi')", '[id]/finalize DELETE': "tolakKecualiEdit(session, 'finalisasi')",
    'templat POST': "tolakKecualiEdit(g.session, 'templat')", 'templat PATCH': "tolakKecualiEdit(g.session, 'templat')",
    'templat DELETE': "tolakKecualiEdit(g.session, 'templat')",
    'export-log POST': "tolakKecualiLihat(g.session, 'unduh')",
    'cek-renaksi/terapkan POST': "tolakKecualiEdit(session, 'dokumen')",
  }
  const salah = r.handler.filter((h) => !HARAP[h.id] || !h.badan.includes(HARAP[h.id])).map((h) => h.id)
  cek('C2 tiap handler memakai menu yang benar', salah.length === 0, salah.join(','))
  const urut: string[] = []
  for (const h of r.handler) {
    const iMenu = h.badan.search(/tolakKecuali(Edit|Lihat)\(/)
    // Lantai yang MENOLAK hanya di buka FINAL; `. DELETE` memakai peran untuk memilih apakah FINAL ikut dihapus.
    const iLantai = h.id === '[id]/finalize DELETE' ? h.badan.indexOf('bolehBatalkanFinal(session.role)') : -1
    const iLaju = h.badan.indexOf('ikiRateLimit(')
    const iJson = h.badan.search(/req\.(json|formData)\(/)
    if (!(h.badan.indexOf('await guard()') < iMenu && iLantai < iMenu && (iLaju < 0 || iLaju > iMenu) && (iJson < 0 || iJson > iMenu))) urut.push(h.id)
  }
  cek('C3 urutan: guard → lantai admin → izin menu → batas laju & isian', urut.length === 0, urut.join(','))
  const fz = kode('app/api/iki/[id]/finalize/route.ts')
  const del = fz.slice(fz.indexOf('export async function DELETE('))
  cek('C4 buka FINAL = lantai SA/ADMIN DAN izin Finalisasi', del.includes('bolehBatalkanFinal(session.role)') && del.includes("tolakKecualiEdit(session, 'finalisasi')"))
  const g = kode('app/api/iki/_guard.ts')
  cek('C5 penolakan memakai `message` (bentuk balasan modul) dan membedakan Tutup/Lihat', g.includes("code: tertutup ? 'MENU_TERTUTUP' : 'MENU_BACA_SAJA'") && g.includes('message: tertutup'))
}

// ── D. Layar ─────────────────────────────────────────────────────────────────
{
  const ls = kode('app/(dashboard)/iki/iki-client.tsx')
  cek('D1 daftar: seluruh layar dibungkus izin Dokumen; tombol pohon ikut lewat kunciTulis',
    ls.includes("<KunciMenu boleh={ubah('dokumen')} sebab={sebabLihatIki('dokumen')}>")
    && ls.includes("const kunciTulis = kunciLuar.dikunci || ubah('dokumen') ? kunciLuar : { dikunci: true, sebab: sebabLihatIki('dokumen') };"))
  cek('D2 daftar: Unduh Zip disembunyikan saat Unduh ditutup (dua tombol)', (ls.match(/bolehUnduh && \(/g) ?? []).length === 2)
  cek('D3 daftar: ganti nama/hapus templat ikut Templat', ls.includes("const bolehKelolaTemplat = ubah('templat') && !kunciLuar.dikunci;") && ls.includes('{templatTerpilih && bolehKelolaTemplat && ('))
  const ed = kode('app/(dashboard)/iki/[id]/editor-client.tsx')
  const dibungkus = (tombol: string, m: MenuIki) => { const i = ed.indexOf(tombol); const j = ed.lastIndexOf('<KunciMenu', i); return i > 0 && j > 0 && ed.slice(j, i).includes(`ubah('${m}')`) && !ed.slice(j, i).includes('</KunciMenu>') }
  cek('D4 editor: Simpan ikut Dokumen', dibungkus("onClick={() => handleSave()}", 'dokumen'))
  cek('D5 editor: Finalisasi ikut Finalisasi', dibungkus('onClick={handleFinalize}', 'finalisasi'))
  cek('D6 editor: Pulihkan versi ikut Dokumen (dan kini `menulis`)', dibungkus('onClick={() => handleRestore(v)}', 'dokumen') && ed.includes('menulis onClick={() => handleRestore(v)}'))
  cek('D7 editor: Simpan sebagai templat & Simpan Templat ikut Templat',
    dibungkus("onClick={() => setModalTemplat({ nama: '', bawaIsi: false, menyimpan: false })}", 'templat') && dibungkus('onClick={() => void simpanTemplat()}', 'templat'))
  cek('D8 editor: Buka Kembali = lantai + Finalisasi', ed.includes("{bolehBatalkanFinal(role) && ubah('finalisasi') && ("))
  cek('D9 editor: Unduh PDF/Excel/Drive & aksi dock ikut Unduh', ed.includes('{bolehUnduh && <>') && ed.includes('actions={bolehUnduh ? ['))
  for (const p of ['app/(dashboard)/iki/page.tsx', 'app/(dashboard)/iki/[id]/page.tsx']) {
    const k = kode(p)
    cek(`D10 ${p}: izin diselesaikan di server lalu dioper`, k.includes('petaIzinIki(Number(userId), role)') && k.includes('izin={izin}'))
  }
}

// ── E. Pintu lain ────────────────────────────────────────────────────────────
{
  const dt = kode('app/api/laporan-drive/tautan/route.ts')
  cek('E1 "Buka di Drive" IKI ikut menu Unduh', dt.includes("return g.ok && (await petaIzinIki(s.userId, s.role)).unduh !== 'TIDAK';"))
}

// ── F. DB sungguhan ──────────────────────────────────────────────────────────
{
  const { sql } = await import('../lib/data/db')
  const { bersihkanCacheIzin } = await import('../lib/data/menu-access')
  const { petaIzinIki } = await import('../lib/iki/izin-server')
  const { tolakKecualiEdit, tolakKecualiLihat } = await import('../app/api/iki/_guard')
  const bersih = async () => {
    await sql`DELETE FROM menu_user_access WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'uji.tk5c.%')`
    await sql`DELETE FROM users WHERE username LIKE 'uji.tk5c.%'`
  }
  const jawab = async (r: Promise<Response | null>) => { const x = await r; return x ? `${x.status}:${(await x.json() as { code?: string }).code}` : 'boleh' }
  try {
    await bersih()
    await sql`INSERT INTO users (username, email, password_hash, role, status, nama_lengkap) VALUES
      ('uji.tk5c.prog', 'uji.tk5c.prog@lokal', 'x', 'PROGRAM', 'AKTIF', 'Uji Program'),
      ('uji.tk5c.admin', 'uji.tk5c.admin@lokal', 'x', 'ADMIN', 'AKTIF', 'Uji Admin')`
    const ids = Object.fromEntries((await sql`SELECT id, username FROM users WHERE username LIKE 'uji.tk5c.%'` as { id: number; username: string }[]).map((r) => [r.username, Number(r.id)]))
    const pr = { userId: ids['uji.tk5c.prog'], username: 'uji.tk5c.prog', role: 'PROGRAM' }
    const ad = { userId: ids['uji.tk5c.admin'], username: 'uji.tk5c.admin', role: 'ADMIN' }
    bersihkanCacheIzin()
    cek('F1 tanpa pengaturan: semua menu tulis boleh, Unduh terbuka',
      await jawab(tolakKecualiEdit(pr, 'dokumen')) === 'boleh' && await jawab(tolakKecualiEdit(pr, 'finalisasi')) === 'boleh'
      && await jawab(tolakKecualiEdit(ad, 'templat')) === 'boleh' && await jawab(tolakKecualiLihat(pr, 'unduh')) === 'boleh')
    await sql`INSERT INTO menu_user_access (user_id, app_key, menu_key, izin) VALUES
      (${pr.userId}, 'iki', 'iki.finalisasi', 'LIHAT'),
      (${pr.userId}, 'iki', 'iki.dokumen', 'TIDAK'),
      (${pr.userId}, 'iki', 'iki.unduh', 'TIDAK'),
      (${ad.userId}, 'iki', 'iki.templat', 'TIDAK')`
    bersihkanCacheIzin()
    cek('F2 Finalisasi diatur Lihat → finalkan 403 MENU_BACA_SAJA; templat tetap boleh',
      await jawab(tolakKecualiEdit(pr, 'finalisasi')) === '403:MENU_BACA_SAJA' && await jawab(tolakKecualiEdit(pr, 'templat')) === 'boleh')
    const p = await petaIzinIki(pr.userId, pr.role)
    cek('F3 Dokumen yang diatur Tutup tetap terbuka (Lihat) — pintu modul', p.dokumen === 'LIHAT' && await jawab(tolakKecualiEdit(pr, 'dokumen')) === '403:MENU_BACA_SAJA')
    cek('F4 Unduh ditutup → catatan unduhan 403 MENU_TERTUTUP', await jawab(tolakKecualiLihat(pr, 'unduh')) === '403:MENU_TERTUTUP')
    cek('F5 ADMIN dipersempit Tutup di Templat → simpan templat 403 MENU_TERTUTUP', await jawab(tolakKecualiEdit(ad, 'templat')) === '403:MENU_TERTUTUP')
    const res = await tolakKecualiEdit(pr, 'finalisasi')
    const isi = res ? await res.json() as { message?: string } : {}
    cek('F6 pesan memakai kunci `message` dan menyebut menunya', !!isi.message?.includes('menu Finalisasi hanya melihat'))
  } catch (e) {
    gagal.push(`F DB: ${(e as Error).message}`)
  } finally {
    await bersih().catch(() => {})
    bersihkanCacheIzin()
  }
}

console.log(`${lulus} lulus, ${gagal.length} gagal`)
for (const g of gagal) console.log('  GAGAL', g)
process.exit(gagal.length ? 1 : 0)
