// scripts/test-pusat-kendali-tahap4.mts — regresi Pusat Kendali Tahap 4 (izin per menu: fondasi + E-Anggaran)
//
//   npx tsx --env-file=.env.local scripts/test-pusat-kendali-tahap4.mts
//
// Konsep: docs/konsep/sistem/CONCEPT-pusat-kendali.md §13.1–13.2, §9 Tahap 4.
// Bagian G memakai MySQL sungguhan: akun uji `uji.tk4.*`, dibersihkan di awal & akhir. Tanpa DB: GAGAL.

import { readFileSync } from 'node:fs'
import { buatAturanMenu, type Izin } from '../lib/akses/aturan-menu'
import {
  ATURAN_KINERJA, MENU_KINERJA, PERAN_EDIT_KINERJA, PERAN_PENGATURAN_KINERJA, TUGAS_KINERJA, menuTab,
  izinMenu, bolehEdit, bolehBuka, type MenuKinerja,
} from '../lib/kinerja/peran'
import { MENU_APPS, aplikasiMenu, izinMenuRegistry, keyMenuKinerja } from '../lib/registry/menu-apps'
import { pilihanSah } from '../lib/admin/tabel-orang-menu'
import { peranBawaanModul } from '../lib/registry/apps'
import { PERAN_PEMBATAL_FINAL, ROLE_LABELS } from '../lib/constants'
import { MODUL_APPS_DATA } from '../lib/registry/apps-data.mjs'
import { periksaPagarMenu, PAGAR_MENU } from './_pagar-menu.mjs'
import { potongHandler } from './_potong-handler.mjs'

let lulus = 0
const gagal: string[] = []
function cek(nama: string, syarat: boolean, rincian = '') { if (syarat) lulus++; else gagal.push(rincian ? `${nama} — ${rincian}` : nama) }
const baca = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const kode = (p: string) => baca(p).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')
const ALL_ROLES = Object.keys(ROLE_LABELS)
const samaHimpunan = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x))

// ── A. Penyelesai generik ────────────────────────────────────────────────────
{
  type M = 'a' | 'b' | 'baca' | 'pintu' | 'rahasia'
  const at = buatAturanMenu<M>({
    menus: ['a', 'b', 'baca', 'pintu', 'rahasia'],
    label: { a: 'A', b: 'B', baca: 'Baca', pintu: 'Pintu', rahasia: 'Rahasia' },
    tabel: { BOS: { bawaan: 'EDIT' }, STAF: { bawaan: 'LIHAT', khusus: { a: 'EDIT' } } },
    bawaanTakTerdaftar: 'LIHAT',
    bacaSaja: ['baca'],
    selaluTerbuka: ['pintu'],
    tertutupKecuali: { rahasia: ['BOS'] },
    editHanyaPeran: { rahasia: ['BOS'] },
    tugas: [{ nama: 'Pemantau', keterangan: '', edit: [] }],
  })
  cek('A1 bawaan dari tabel: BOS EDIT, STAF khusus a EDIT & b LIHAT', at.izinMenu('BOS', 'b') === 'EDIT' && at.izinMenu('STAF', 'a') === 'EDIT' && at.izinMenu('STAF', 'b') === 'LIHAT')
  cek('A2 peran tak terdaftar = bawaanTakTerdaftar', at.izinMenu('LAIN', 'a') === 'LIHAT')
  cek('A3 penimpa menggantikan bawaan', at.izinMenu('STAF', 'b', 'EDIT') === 'EDIT' && at.izinMenu('BOS', 'a', 'TIDAK') === 'TIDAK')
  cek('A4 menu baca saja tidak pernah EDIT, walau penimpa EDIT', at.izinMenu('BOS', 'baca') === 'LIHAT' && at.izinMenu('BOS', 'baca', 'EDIT') === 'LIHAT')
  cek('A5 menu selalu terbuka tidak pernah TIDAK', at.izinMenu('BOS', 'pintu', 'TIDAK') === 'LIHAT')
  cek('A6 tertutupKecuali: bawaan TIDAK di luar daftar, penimpa tetap boleh membuka',
    at.izinMenu('STAF', 'rahasia') === 'TIDAK' && at.izinMenu('BOS', 'rahasia') === 'EDIT' && at.izinMenu('STAF', 'rahasia', 'LIHAT') === 'LIHAT')
  cek('A7 lantai tidak dinilai izinMenu (pola PK), tapi menahan bolehEdit',
    at.izinMenu('STAF', 'rahasia', 'EDIT') === 'EDIT' && !at.bolehEdit('STAF', 'rahasia', 'EDIT') && at.bolehEdit('BOS', 'rahasia'))
  cek('A8 bolehBuka = bukan TIDAK; isMenu menolak menu asing',
    at.bolehBuka('STAF', 'b') && !at.bolehBuka('STAF', 'rahasia') && at.isMenu('a') && !at.isMenu('z') && !at.isMenu(3))
  const peta = at.petaDari('STAF', (m) => (m === 'b' ? 'TIDAK' : null))
  cek('A9 petaDari & petaBawaan memakai aturan yang sama dengan izinMenu',
    peta.b === 'TIDAK' && peta.a === 'EDIT' && peta.pintu === 'LIHAT' && JSON.stringify(at.petaBawaan('BOS')) === JSON.stringify(at.petaDari('BOS', () => null)))
  const daun = baca('lib/akses/aturan-menu.ts')
  cek('A10 aturan-menu.ts berkas daun (tanpa impor)', !/^\s*import\s/m.test(daun))
}

// ── B. E-Anggaran: pembanding perilaku hari ini (§13.1 no. 1) ─────────────────
const MENU_TULIS: MenuKinerja[] = ['master', 'rekening', 'rko', 'realisasi', 'tutup-bulan', 'pendapatan']
{
  cek('B1 peran Ubah = peranBawaan registry E-Anggaran (salinan dijaga)', samaHimpunan(PERAN_EDIT_KINERJA, peranBawaanModul('new_econtrolling')))
  cek('B2 lantai Pengaturan = PERAN_PEMBATAL_FINAL', samaHimpunan(PERAN_PENGATURAN_KINERJA, PERAN_PEMBATAL_FINAL))
  cek('B3 sembilan menu sesuai §13.2', MENU_KINERJA.length === 9 && samaHimpunan(MENU_KINERJA, [...MENU_TULIS, 'laporan', 'cetak', 'pengaturan']))
  // Hari ini: 7 peran bawaan bisa mengubah semua jalur tulis (layar `canEdit` + API); Reset hanya SA/ADMIN.
  for (const r of PERAN_EDIT_KINERJA) {
    const tulis = MENU_TULIS.filter((m) => !bolehEdit(r, m))
    cek(`B4 ${r}: semua menu tulis tetap Ubah`, tulis.length === 0, tulis.join(','))
    const admin = (PERAN_PEMBATAL_FINAL as readonly string[]).includes(r)
    cek(`B5 ${r}: Pengaturan ${admin ? 'Ubah' : 'tertutup'} seperti hari ini`,
      admin ? bolehEdit(r, 'pengaturan') : izinMenu(r, 'pengaturan') === 'TIDAK' && !bolehEdit(r, 'pengaturan'))
    cek(`B6 ${r}: Laporan & Cetak terbuka, hanya lihat`, izinMenu(r, 'laporan') === 'LIHAT' && izinMenu(r, 'cetak') === 'LIHAT')
  }
  // Keputusan pemilik 3 Des: akun grant di luar 7 peran = LIHAT (ikut layar hari ini).
  const luar = (ALL_ROLES as readonly string[]).filter((r) => !(PERAN_EDIT_KINERJA as readonly string[]).includes(r))
  const bocor = luar.filter((r) => MENU_KINERJA.some((m) => bolehEdit(r, m)))
  cek(`B7 ${luar.length} peran di luar bawaan: tak satu menu pun Ubah`, luar.length > 10 && bocor.length === 0, bocor.join(','))
  cek('B8 peran luar: menu tulis Lihat, Pengaturan tertutup', luar.every((r) => MENU_TULIS.every((m) => izinMenu(r, m) === 'LIHAT') && izinMenu(r, 'pengaturan') === 'TIDAK'))
  cek('B9 penimpa EDIT di Pengaturan untuk KEUANGAN tidak menembus lantai', izinMenu('KEUANGAN', 'pengaturan', 'EDIT') === 'EDIT' && !bolehEdit('KEUANGAN', 'pengaturan', 'EDIT'))
  cek('B10 Laporan & Beranda tidak bisa ditutup (pintu modul); Cetak bisa', bolehBuka('PROGRAM', 'laporan', 'TIDAK') && !bolehBuka('PROGRAM', 'cetak', 'TIDAK'))
  cek('B11 tugas sesuai draf yang disetujui (keputusan #14)',
    JSON.stringify(TUGAS_KINERJA.map((t) => [t.nama, [...t.edit]])) === JSON.stringify([
      ['Operator Realisasi', ['realisasi', 'tutup-bulan', 'pendapatan']], ['Penyusun RKO', ['master', 'rekening', 'rko']], ['Pemantau', []],
    ]))
  const tabTipe = /type KTab\s*=\s*([^;]+);/.exec(baca('app/(dashboard)/kinerja/_types.ts'))?.[1] ?? ''
  const tab = [...tabTipe.matchAll(/'([a-z-]+)'/g)].map((m) => m[1])
  const tanpaMenu = tab.filter((t) => !menuTab(t))
  cek(`B12 tiap tab layar (${tab.length}) punya menu`, tab.length >= 9 && tanpaMenu.length === 0, tanpaMenu.join(','))
  const tanpaTab = MENU_KINERJA.filter((m) => m !== 'tutup-bulan' && !tab.some((t) => menuTab(t) === m))
  cek('B13 tiap menu punya tab (kecuali Tutup Bulan yang hidup di tab Realisasi)', tanpaTab.length === 0, tanpaTab.join(','))
  cek('B14 peran.ts daun: hanya mengimpor penyelesai generik', [...baca('lib/kinerja/peran.ts').matchAll(/^import .* from '([^']+)'/gm)].every((m) => m[1] === '@/lib/akses/aturan-menu'))
}

// ── C. Registry & Admin Panel ────────────────────────────────────────────────
{
  const app = aplikasiMenu('new_econtrolling')
  cek('C1 E-Anggaran terdaftar di MENU_APPS dengan 9 menu berkunci new_econtrolling.*',
    !!app && app.menus.length === 9 && app.menus.every((m) => m.key.startsWith('new_econtrolling.')) && keyMenuKinerja('tutup-bulan') === 'new_econtrolling.tutup_bulan')
  const beda: string[] = []
  for (const r of ALL_ROLES as readonly string[]) for (const m of MENU_KINERJA) for (const p of [null, 'EDIT', 'LIHAT', 'TIDAK'] as (Izin | null)[]) {
    if (izinMenuRegistry('new_econtrolling', keyMenuKinerja(m), r, p) !== ATURAN_KINERJA.izinMenu(r, m, p)) beda.push(`${r}/${m}/${p}`)
  }
  cek('C2 registry = aturan modul untuk semua peran × menu × penimpa', beda.length === 0, beda.slice(0, 5).join(','))
  cek('C3 Admin Panel: Pengaturan tanpa pilihan Ubah untuk KEUANGAN, bisa Lihat/Tutup',
    JSON.stringify(pilihanSah('new_econtrolling', keyMenuKinerja('pengaturan'), 'KEUANGAN')) === JSON.stringify(['LIHAT', 'TIDAK'])
    && pilihanSah('new_econtrolling', keyMenuKinerja('pengaturan'), 'ADMIN').includes('EDIT'))
  cek('C4 Laporan tidak menawarkan Ubah maupun Tutup; Cetak tidak menawarkan Ubah',
    JSON.stringify(pilihanSah('new_econtrolling', keyMenuKinerja('laporan'), 'PROGRAM')) === JSON.stringify(['LIHAT'])
    && !pilihanSah('new_econtrolling', keyMenuKinerja('cetak'), 'PROGRAM').includes('EDIT'))
  cek('C5 registry modul: punyaMenu E-Anggaran true (Pusat Akses menampilkan menunya)',
    (MODUL_APPS_DATA as readonly { kunci: string; punyaMenu: boolean }[]).find((m) => m.kunci === 'new_econtrolling')?.punyaMenu === true)
  const ma = kode('app/api/admin/menu-access/route.ts')
  // Sejak Tahap 6 baris terkunci diturunkan dari WEWENANG_KHUSUS (W1).
  cek('C6 baris terkunci Admin Panel menyebut Pengaturan & hapus Master', ma.includes('wewenangModul(appKey)') && kode('lib/akses/wewenang-khusus.ts').includes("app: APP_KINERJA, aksi: 'Ubah Pengaturan (Reset dan hapus versi)', peran: PERAN_PENGATURAN_KINERJA,") && kode('lib/akses/wewenang-khusus.ts').includes("app: APP_KINERJA, aksi: 'Hapus entri Master Rekening', peran: MASTER_HAPUS_ROLES,"))
  cek('C7 MENU_APPS: tiap modul ber-punyaMenu terdaftar & sebaliknya',
    samaHimpunan(MENU_APPS.map((a) => a.key), (MODUL_APPS_DATA as readonly { kunci: string; punyaMenu: boolean }[]).filter((m) => m.punyaMenu).map((m) => m.kunci)))
}

// ── D. Pemindai route generik (§13.1 no. 2) ──────────────────────────────────
{
  for (const k of Object.keys(PAGAR_MENU)) {
    const r = periksaPagarMenu(k)
    cek(`D1 ${k}: semua handler tulis (${r.handler.length}) berpagar menu`, r.handler.length > 0 && r.salah.length === 0, r.salah.join('; '))
    cek(`D2 ${k}: tidak ada pengecualian basi`, r.kecualiBasi.length === 0, r.kecualiBasi.join(','))
  }
  // Menu yang benar per handler (§13.2) — pemindai di atas hanya tahu "ada pagar", bukan "pagar yang tepat".
  const HARAP: Record<string, MenuKinerja> = {
    'master POST': 'master', 'master/[id] PUT': 'master', 'master/[id] DELETE': 'master', 'master/asal POST': 'master',
    'master/import POST': 'master', 'master/init-renaksi POST': 'master', 'master/lengkapi POST': 'master', 'master/rapikan POST': 'master',
    'master/isi-indikator POST': 'master', 'master/isi-indikator/import POST': 'master',
    'kelompok-belanja POST': 'master', 'kelompok-belanja/[id] PUT': 'master', 'kelompok-belanja/[id] DELETE': 'master',
    'rekening PUT': 'rekening', 'rekening/import POST': 'rekening',
    'kelompok-rekening POST': 'rekening', 'kelompok-rekening/[id] PUT': 'rekening', 'kelompok-rekening/[id] DELETE': 'rekening',
    'ssk PUT': 'rko', 'ssk/perubahan POST': 'rko', 'ssk/import POST': 'rko',
    'realisasi PUT': 'realisasi', 'realisasi/import POST': 'realisasi', 'realisasi/nomen PUT': 'realisasi',
    'realisasi/tutup-bulan POST': 'tutup-bulan', 'pendapatan PUT': 'pendapatan', 'pendapatan/import POST': 'pendapatan', 'reset POST': 'pengaturan',
    'sumber POST': 'pengaturan', 'sumber/[kode] PATCH': 'pengaturan', 'sumber/[kode] DELETE': 'pengaturan',
  }
  const r = periksaPagarMenu('new_econtrolling')
  const salahMenu: string[] = []
  for (const h of r.handler) {
    const m = /tolakKecualiEdit\(session, '([a-z-]+)'\)/.exec(h.badan)?.[1]
    if (HARAP[h.id] !== m) salahMenu.push(`${h.id}=${m ?? '-'} (harap ${HARAP[h.id] ?? 'tak terdaftar'})`)
  }
  cek(`D3 tiap handler tulis E-Anggaran memakai menu yang benar (${Object.keys(HARAP).length})`, salahMenu.length === 0 && r.handler.length === Object.keys(HARAP).length, salahMenu.join('; '))
  const urutan: string[] = []
  for (const h of r.handler) {
    const iMati = h.badan.indexOf('kinerjaMati('), iMenu = h.badan.indexOf('tolakKecualiEdit(')
    const iAkses = Math.max(h.badan.indexOf('hasAppAccess('), h.badan.indexOf('bolehHapusMaster('), h.badan.indexOf('bolehBatalkanFinal('))
    const iIsi = ['req.json(', 'req.formData(', 'kinerjaRateLimit('].map((t) => h.badan.indexOf(t)).filter((i) => i >= 0)
    if (!(iMati >= 0 && iAkses > iMati && iMenu > iAkses && iIsi.every((i) => i > iMenu))) urutan.push(h.id)
  }
  cek('D4 urutan: sakelar → akses modul/lantai → izin menu → batas laju & isian', urutan.length === 0, urutan.join(','))
  const reset = kode('app/api/kinerja/reset/route.ts')
  const [, get] = potongHandler(reset).filter((h) => h.nama === 'POST' || h.nama === 'GET').map((h) => h.badan)
  cek('D5 pratinjau Reset (GET) = izin Lihat Pengaturan + akses modul, POST tetap lantai SA/ADMIN',
    !!get && get.includes("tolakKecualiLihat(session, 'pengaturan')") && get.includes('hasAppAccess(') && !get.includes('bolehBatalkanFinal(')
    && reset.includes('if (!bolehBatalkanFinal(session.role))'))
  cek('D6 cek-urutan-penjaga menimbang tolakKecualiEdit', baca('scripts/cek-urutan-penjaga.mjs').includes("'tolakKecualiEdit('"))
}

// ── E. Layar ─────────────────────────────────────────────────────────────────
{
  const kl = kode('app/(dashboard)/kinerja/kinerja-client.tsx')
  cek('E1 daftar peran `canEdit` lama hilang', !kl.includes("['SUPER_ADMIN','ADMIN','ADMIN_KASUBAG'") && !/\bcanEdit\s*=\s*\[/.test(kl))
  const TAB: [string, MenuKinerja][] = [['<MasterTab', 'master'], ['<RekeningTab', 'rekening'], ['<SskTab', 'rko'], ['<RealisasiTab', 'realisasi'], ['<PendapatanCrrTab', 'pendapatan'], ['<PerbaruiRenaksiModal', 'master']]
  for (const [t, m] of TAB) {
    const i = kl.indexOf(t)
    const j = kl.indexOf('canEdit=', i)
    cek(`E2 ${t.slice(1)} memakai izin ${m}`, i > 0 && kl.slice(j, j + 40).startsWith(`canEdit={ubah('${m}')}`))
  }
  cek('E3 Tutup Bulan pakai izinnya sendiri', kl.includes("bolehTutup={ubah('tutup-bulan')}")
    && (kode('app/(dashboard)/kinerja/_tabs/RealisasiTab.tsx').match(/bolehTutup && \(/g) ?? []).length === 2)
  cek('E4 ubah() memperhitungkan lantai lewat bolehEdit modul', kl.includes('bolehEditKinerja(role, m, izin[m])'))
  cek('E5 tab tertutup tidak bisa dibuka lewat sidebar, ?tab=, maupun ?import=',
    kl.includes('if (!tabTerbuka(tab)) return;') && kl.includes("tabTerbuka(tabParam)") && kl.includes("wantImportPend && tabTerbuka('pend-crr')") && kl.includes("wantImportReal && tabTerbuka('realisasi')"))
  cek('E6 Pengaturan: Lihat & Ubah terpisah', kl.includes("bolehLihat={tabTerbuka('pengaturan')} bolehUbah={ubah('pengaturan')}")
    && kode('app/(dashboard)/kinerja/_tabs/PengaturanTab.tsx').includes('disabled={!bolehUbah || !preview'))
  const sb = kode('app/(dashboard)/kinerja/_components/Sidebar.tsx')
  const sembunyi = (['master', 'rekening', 'rko', 'realisasi', 'cetak', 'pendapatan', 'pengaturan'] as const).filter((m) => !sb.includes(`buka('${m}') &&`))
  cek('E7 sidebar menyembunyikan menu tertutup', sembunyi.length === 0 && !sb.includes('bolehBatalkanFinal'), sembunyi.join(','))
  const pg = kode('app/(dashboard)/kinerja/page.tsx')
  cek('E8 halaman menyelesaikan izin di server dengan aturan route', pg.includes('petaIzinKinerja(Number(userId), role)') && pg.includes('izin={izin}'))
}

// ── F. Pintu lain (L69) ──────────────────────────────────────────────────────
{
  const dt = kode('app/api/laporan-drive/tautan/route.ts')
  cek('F1 "Buka di Drive" E-Anggaran ikut menu: RKO → rko, Rekap/Realisasi → cetak',
    dt.includes("return jenis.startsWith('rko') ? 'rko' : 'cetak';") && dt.includes('petaIzinKinerja(s.userId, s.role)')
    && dt.includes("modul === 'kinerja' ? `kinerja:${menuKinerja(jenis)}`"))
  const mm = kode('lib/sentinel/module-menus.ts')
  cek('F2 RIMA: Pengaturan disebut menurut aturan modul, bukan SUPER_ADMIN saja', mm.includes("bolehBukaKinerja(role, 'pengaturan')") && !mm.includes("role === 'SUPER_ADMIN' ? ['Pengaturan']"))
}

// ── G. DB sungguhan ──────────────────────────────────────────────────────────
{
  const { sql } = await import('../lib/data/db')
  const { bersihkanCacheIzin } = await import('../lib/data/menu-access')
  const { petaIzinKinerja } = await import('../lib/kinerja/izin-server')
  const { tolakKecualiEdit, tolakKecualiLihat } = await import('../app/api/kinerja/_guard')
  const bersih = async () => {
    await sql`DELETE FROM menu_user_access WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'uji.tk4.%')`
    await sql`DELETE FROM users WHERE username LIKE 'uji.tk4.%'`
  }
  const kodeJawab = async (r: Promise<Response | null>) => { const x = await r; return x ? `${x.status}:${(await x.json() as { code?: string }).code}` : 'boleh' }
  try {
    await bersih()
    await sql`INSERT INTO users (username, email, password_hash, role, status, nama_lengkap) VALUES
      ('uji.tk4.keu', 'uji.tk4.keu@lokal', 'x', 'KEUANGAN', 'AKTIF', 'Uji Keuangan'),
      ('uji.tk4.admin', 'uji.tk4.admin@lokal', 'x', 'ADMIN', 'AKTIF', 'Uji Admin'),
      ('uji.tk4.grant', 'uji.tk4.grant@lokal', 'x', 'PERBENDAHARAAN', 'AKTIF', 'Uji Grant')`
    const ids = Object.fromEntries((await sql`SELECT id, username FROM users WHERE username LIKE 'uji.tk4.%'` as { id: number; username: string }[]).map((r) => [r.username, Number(r.id)]))
    const keu = { userId: ids['uji.tk4.keu'], role: 'KEUANGAN' }
    const adm = { userId: ids['uji.tk4.admin'], role: 'ADMIN' }
    const gr = { userId: ids['uji.tk4.grant'], role: 'PERBENDAHARAAN' }
    bersihkanCacheIzin()
    const p0 = await petaIzinKinerja(keu.userId, keu.role)
    cek('G1 KEUANGAN tanpa pengaturan admin: menu tulis Ubah, Pengaturan tertutup', MENU_TULIS.every((m) => p0[m] === 'EDIT') && p0.pengaturan === 'TIDAK')
    cek('G2 tanpa penimpa, pagar route membolehkan', await kodeJawab(tolakKecualiEdit(keu, 'realisasi')) === 'boleh')

    await sql`INSERT INTO menu_user_access (user_id, app_key, menu_key, izin) VALUES
      (${keu.userId}, 'new_econtrolling', 'new_econtrolling.realisasi', 'LIHAT'),
      (${keu.userId}, 'new_econtrolling', 'new_econtrolling.pengaturan', 'EDIT'),
      (${adm.userId}, 'new_econtrolling', 'new_econtrolling.pengaturan', 'LIHAT')`
    bersihkanCacheIzin()
    cek('G3 Realisasi diatur Lihat per orang → simpan realisasi 403 MENU_BACA_SAJA', await kodeJawab(tolakKecualiEdit(keu, 'realisasi')) === '403:MENU_BACA_SAJA')
    cek('G4 …Tutup Bulan (menu sendiri) tetap boleh', await kodeJawab(tolakKecualiEdit(keu, 'tutup-bulan')) === 'boleh')
    cek('G5 Pengaturan Ubah untuk KEUANGAN: bisa melihat, tapi Reset tetap ditolak (lantai)',
      await kodeJawab(tolakKecualiLihat(keu, 'pengaturan')) === 'boleh' && await kodeJawab(tolakKecualiEdit(keu, 'pengaturan')) === '403:MENU_BACA_SAJA')
    cek('G6 ADMIN dipersempit Lihat di Pengaturan → Reset 403', await kodeJawab(tolakKecualiEdit(adm, 'pengaturan')) === '403:MENU_BACA_SAJA')
    const pg = await petaIzinKinerja(gr.userId, gr.role)
    cek('G7 akun grant di luar 7 peran: semua Lihat, simpan Master ditolak',
      MENU_TULIS.every((m) => pg[m] === 'LIHAT') && await kodeJawab(tolakKecualiEdit(gr, 'master')) === '403:MENU_BACA_SAJA')
    cek('G8 tolakKecualiLihat menolak menu tertutup', await kodeJawab(tolakKecualiLihat(gr, 'pengaturan')) === '403:MENU_TERTUTUP')
  } catch (e) {
    gagal.push(`G DB: ${(e as Error).message}`)
  } finally {
    await bersih().catch(() => {})
    bersihkanCacheIzin()
  }
}

console.log(`${lulus} lulus, ${gagal.length} gagal`)
for (const g of gagal) console.log('  GAGAL', g)
process.exit(gagal.length ? 1 : 0)
