// scripts/test-pusat-kendali-tahap9.mts — regresi Pusat Kendali Tahap 9 (pelengkap): R1, R2, J1, J2, K6, jeda tugas.
//
//   npx tsx --env-file=.env.local scripts/test-pusat-kendali-tahap9.mts
//
// Konsep: docs/konsep/sistem/CONCEPT-pusat-kendali.md §2.1 K6, §2.2 J1/J2, §2.6 R1/R2, §7.1, §9 Tahap 9.
// Bagian E memakai MySQL sungguhan: `cron_jeda` & denyut `drive-arsip` disimpan lalu DIPULIHKAN di akhir.
// Tanpa DB: GAGAL (bukan dilewati).

import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import mysql from 'mysql2/promise'
import { bacaUkuranTabel, formatUkuran, JUMLAH_TABEL_TERBESAR } from '../lib/admin/ukuran-tabel'
import { BATAS_UNDUH_AUDIT, perluDipotong, kalimatSaringan, susunDokAudit, BATAS_DETAIL_RINGKAS } from '../lib/admin/audit-unduh'
import { ringkasLaporanBba, masalahLaporanBba, BATAS_TAHAN_BBA_HARI, type MasukanBbaDrive } from '../lib/admin/laporan-bba-drive'
import { bacaJedaCron, sedangDijeda, jedaBerlaku, menitLamaJeda, BISA_DIJEDA, TAK_BISA_DIJEDA, KUNCI_JEDA_CRON } from '../lib/admin/jeda-cron'
import { keadaanCron, JADWAL_CRON, JAM_KERJA_BAWAAN, jadwalCron, type JadwalCron } from '../lib/admin/jadwal-cron'
import { temuanSistem, type FaktaSistem } from '../lib/admin/kesehatan-aturan'
import { GOLONGAN_PANTAU } from '../lib/security/pantau-audit'
import { RETENSI_PERISTIWA } from '../lib/security/retensi-audit'
import { JENIS_AUDIT, modulAudit } from '../lib/security/jenis-audit'
import { barisSakelar } from '../lib/admin/penjaga-aturan'

let lulus = 0
const gagal: string[] = []
function cek(nama: string, syarat: boolean, rincian = '') { if (syarat) lulus++; else gagal.push(rincian ? `${nama} — ${rincian}` : nama) }
const akar = fileURLToPath(new URL('..', import.meta.url))
const baca = (p: string) => readFileSync(join(akar, p), 'utf8')
const kode = (p: string) => baca(p).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')

// ─── A. R1 retensi email & R2 ukuran tabel ───────────────────────────────────
{
  const purge = kode('app/api/cron/purge-retention/route.ts')
  const dalamTx = purge.slice(purge.indexOf('await withTransaction('), purge.indexOf('pangkasInsiden()'))
  cek('A1 R1: email_log dipangkas 12 bulan di transaksi retensi', /DELETE FROM email_log WHERE sent_at < NOW\(\) - INTERVAL 12 MONTH/.test(dalamTx))
  cek('A2 R1: jumlahnya ikut di jejak CRON_PURGE_RETENTION', /result\.email_log_deleted = r4\[0\]\?\.affectedRows \?\? 0/.test(purge) && /email_log_deleted: 0,/.test(purge))
  cek('A3 R1: kolom sent_at memang ada di email_log', /CREATE TABLE IF NOT EXISTS email_log \([\s\S]*?sent_at\s+DATETIME/.test(baca('docs/schema-mysql.sql')))

  const t = bacaUkuranTabel([
    { nama: 'kecil', baris: 5, data: 100, indeks: 0 }, { nama: 'besar', baris: '900', data: 5000, indeks: 3000 },
    { nama: '', baris: 1, data: 999999, indeks: 0 }, ...Array.from({ length: 12 }, (_, i) => ({ nama: `t${i}`, baris: i, data: 1000 + i, indeks: 0 })),
  ])
  cek('A4 R2: urut data+indeks menurun, paling banyak 10, nama kosong dibuang', t.length === JUMLAH_TABEL_TERBESAR && t[0].nama === 'besar'
    && t[0].baris === 900 && !t.some((x) => x.nama === '' || x.nama === 'kecil'), JSON.stringify(t.slice(0, 3)))
  const idx = bacaUkuranTabel([{ nama: 'data', data: 600, indeks: 0 }, { nama: 'indeks', data: 100, indeks: 900 }])
  cek('A4b R2: indeks ikut dihitung (tabel indeks besar di atas)', idx[0].nama === 'indeks')
  cek('A5 R2: format ukuran biner gaya Indonesia', formatUkuran(0) === '0 B' && formatUkuran(1536) === '1,5 KB' && formatUkuran(5 * 1024 ** 3) === '5 GB')
  const st = kode('app/api/admin/system-status/route.ts')
  cek('A6 R2: dari information_schema, LIMIT lewat sqlInt, tak terbaca = null', /FROM information_schema\.TABLES/.test(st)
    && /LIMIT \$\{sqlInt\(JUMLAH_TABEL_TERBESAR\)\}/.test(st) && /\} catch \{ return null; \}/.test(st) && /tabel,\n\s*\}\);/.test(st))
  cek('A7 R2: kartu Status menyebut jumlah baris perkiraan', kode('app/(dashboard)/admin/_panels/TabSecurityStatus.tsx').includes('Jumlah baris adalah perkiraan MySQL'))
}

// ─── B. J1 unduh Excel & J2 detail ───────────────────────────────────────────
{
  cek('B1 J2: detail pendek tidak dipotong, panjang/berbaris dipotong', !perluDipotong('singkat') && !perluDipotong(null)
    && perluDipotong('x'.repeat(BATAS_DETAIL_RINGKAS + 1)) && !perluDipotong('x'.repeat(BATAS_DETAIL_RINGKAS)) && perluDipotong('a\nb'))
  cek('B2 J1: kalimat saringan', kalimatSaringan({}) === 'tanpa saringan'
    && kalimatSaringan({ modul: 'SISTEM', event: 'CONFIG_UPDATE', from: '2026-12-01' }) === 'modul Sistem & pengaturan · jenis CONFIG_UPDATE · 2026-12-01 s.d. kini')
  const baris = [{ id: 2, created_at: '2026-12-04 10:00:00', event_type: 'LOGIN_FAILED', username: 'budi', ip_address: null, detail: 'x' }]
  const utuh = susunDokAudit(baris, {}, 1, '2026-12-04')
  const potong = susunDokAudit(baris, { q: 'sandi' }, 9000, '2026-12-04')
  cek('B3 J1: dokumen memuat baris + kop menyebut saringan', utuh.baris.length === 1 && utuh.baris[0].sel[2] === 'LOGIN_FAILED'
    && utuh.baris[0].sel[4] === '' && potong.kop.keterangan === 'Saringan: detail memuat "sandi"')
  cek('B4 J1: berkas terpotong MENYEBUT kekurangannya', /memuat 1 entri terbaru dari 9\.000/.test(potong.catatan![0]) && /seluruh 1 entri/.test(utuh.catatan![0]))
  const rute = kode('app/api/admin/audit-log/route.ts')
  cek('B5 J1: unduh = semua yang cocok (≤ 5.000), halaman 1', /const limit\s+= unduh \? BATAS_UNDUH_AUDIT :/.test(rute) && /const page\s+= unduh \? 1 :/.test(rute) && BATAS_UNDUH_AUDIT === 5000)
  cek('B6 J1: unduhan tercatat AUDIT_LOG_UNDUH + dibatasi laju', /eventType: 'AUDIT_LOG_UNDUH', userId: session\.userId/.test(rute) && /checkRateLimit\(`audit-unduh:/.test(rute))
  cek('B7 J1: unduh tetap hanya SUPER_ADMIN', /session\.role !== 'SUPER_ADMIN'/.test(rute) && rute.indexOf("session.role !== 'SUPER_ADMIN'") < rute.indexOf('if (unduh)'))
  const tab = kode('app/(dashboard)/admin/_panels/TabAuditTrail.tsx')
  cek('B8 J1: layar & unduhan memakai saringan yang SAMA', (tab.match(/const p = saringan\(\);/g) ?? []).length === 2 && /susunDokAudit\(r\.data,/.test(tab))
  cek('B9 jenis AUDIT_LOG_UNDUH: Sistem, 5 tahun, dipantau UNDUHAN', JENIS_AUDIT.includes('AUDIT_LOG_UNDUH') && modulAudit('AUDIT_LOG_UNDUH') === 'SISTEM'
    && RETENSI_PERISTIWA.AUDIT_LOG_UNDUH === RETENSI_PERISTIWA.CONFIG_UPDATE && GOLONGAN_PANTAU.AUDIT_LOG_UNDUH === 'UNDUHAN')

  // Berkas sungguhan: kepala di baris 7, isi di bawahnya, catatan ikut.
  const { tulisTabelExcel } = await import('../lib/shared/tabel-dokumen')
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Jejak Audit')
  const letak = tulisTabelExcel(ws, potong)
  const kepala = (ws.getRow(letak.kepalaAwal).values as unknown[]).map(String)
  const semuaTeks = (() => { const x: string[] = []; ws.eachRow((r) => r.eachCell((c) => x.push(String(c.value ?? '')))); return x.join('|') })()
  cek('B10 J1: Excel sungguhan — kepala Keterangan, baris data, catatan terpotong', kepala.includes('Keterangan') && kepala.includes('Peristiwa')
    && String(ws.getRow(letak.dataAwal).getCell(3).value) === 'LOGIN_FAILED' && semuaTeks.includes('9.000'))
}

// ─── C. K6 laporan BBA di Drive ──────────────────────────────────────────────
{
  const kini = Date.parse('2026-12-10T00:00:00Z')
  const m = (kunci: string, status: MasukanBbaDrive['status'], aktif = true): MasukanBbaDrive => ({ kunci, judul: kunci, status, aktif })
  const luar = (pada: string | null) => ({ revisi: 'r', md5: null, oleh: 'ani@x', pada, tertimpa: false })
  const b = ringkasLaporanBba([
    m('aman', { sidik_terkirim: 'a', sidik_terlihat: 'a', terkirim_pada: '2026-12-09 10:00:00' }),
    m('tunggu', { sidik_terkirim: 'a', sidik_terlihat: 'b' }),
    m('tahan', { luar: luar('2026-12-05T00:00:00Z') }),
    m('gagal', { galat: 'Kuota habis' }),
    m('usang', { sidik_terkirim: 'a', sidik_terlihat: 'b' }, false),
    m('usangTahan', { luar: luar('2026-12-09T12:00:00Z') }, false),
  ], kini)
  const k = (x: string) => b.find((r) => r.kunci === x)
  cek('C1 keadaan: aman/menunggu/ditahan/galat', k('aman')?.keadaan === 'aman' && k('tunggu')?.keadaan === 'menunggu'
    && k('tahan')?.keadaan === 'ditahan' && k('gagal')?.keadaan === 'galat')
  cek('C2 berkas tak dijaga lagi hanya tampil bila masih ditahan/galat', !k('usang') && k('usangTahan')?.keadaan === 'ditahan')
  cek('C3 urut: ditahan dulu, aman terakhir', b[0].keadaan === 'ditahan' && b[b.length - 1].keadaan === 'aman')
  cek('C4 hari ditahan dari waktu suntingan Drive', k('tahan')?.hari_ditahan === 5 && k('tahan')?.oleh === 'ani@x')
  const mas = masalahLaporanBba(b)
  cek('C5 temuan: ditahan ≥ 3 hari & galat; ditahan baru tidak', BATAS_TAHAN_BBA_HARI === 3 && mas.lama.map((x) => x.kunci).join() === 'tahan'
    && mas.galat.map((x) => x.kunci).join() === 'gagal')
  const tepat = ringkasLaporanBba([m('tiga', { luar: luar('2026-12-07T00:00:00Z') }), m('dua', { luar: luar('2026-12-08T00:00:00Z') })], kini)
  cek('C5b tepat 3 hari = temuan, 2 hari belum', masalahLaporanBba(tepat).lama.map((x) => x.kunci).join() === 'tiga')
  const tanpaTanggal = ringkasLaporanBba([m('x', { luar: luar(null) })], kini)
  cek('C6 waktu tahan tak terbaca dihitung lama (diam ≠ baru)', masalahLaporanBba(tanpaTanggal).lama.length === 1)

  const dasar: FaktaSistem = {
    versi: { build: { commit: 'a'.repeat(40), waktu_build: '2026-12-04 06:00:00' }, folder: 'a'.repeat(40), prosesMulai: '2026-12-04 07:00:00' },
    migrasiBelum: [], libreOffice: { pk: '/x', lkjip: '/y' }, tugas: [],
    backup: { tingkat: 'aman', kalimat: '', terakhirOk: '2026-12-04 12:01:00' }, driveGagal: [], laporanGalat: [],
    bbaDrive: null, driveUji: { waktu: '2026-12-01 09:00:00', berbagi: { diperiksa: 3, takTerbaca: 0, publik: [] } }, sekarang: '2026-12-04 13:00:00',
  }
  const t0 = temuanSistem(dasar).find((x) => x.id === 'bba-drive')
  const t1 = temuanSistem({ ...dasar, bbaDrive: b }).find((x) => x.id === 'bba-drive')
  cek('C7 Pemeriksaan: tak terbaca/belum diatur = aman; ditahan lama = kuning ke Drive & Backup', t0?.keparahan === 'aman'
    && t1?.keparahan === 'kuning' && t1.jumlah === 2 && t1.keTab === 'drive-backup' && !t1.kabar)
  const data = kode('lib/admin/kesehatan-sistem.ts')
  const t2 = temuanSistem({ ...dasar, bbaDrive: ringkasLaporanBba([m('gagal', { galat: 'Kuota habis' })], kini) }).find((x) => x.id === 'bba-drive')
  cek('C7b galat saja (tanpa tahanan) tetap kuning', t2?.keparahan === 'kuning' && t2.jumlah === 1)
  cek('C8 folder induk belum diatur = bukan temuan', /bbaDrive: bba\?\.diatur \? bba\.baris : null,/.test(data))
  const rd = kode('lib/admin/laporan-bba-drive-data.ts')
  cek('C9 bahan = fungsi status BBA yang sama dengan BbaNav (tanpa Google)', /bacaStatusDrive\(\), kunciBerkasAktif\(\), tujuanTerkonfigurasi\('bba_laporan'\)/.test(rd)
    && !/metadataBerkasDrive|daftarRevisiDrive|unduhRevisiDrive/.test(rd))
  const tabDrive = kode('app/(dashboard)/admin/_panels/TabDriveBackup.tsx')
  const kartu = tabDrive.slice(tabDrive.indexOf('function LaporanBba('), tabDrive.indexOf('export function TabDriveBackup('))
  cek('C10 kartu Admin hanya membaca (tanpa tombol/permintaan tulis)', kartu.length > 200 && !/fetchJson|method:|PrimaButton|onClick/.test(kartu))
  cek('C11 route Drive Admin memulangkan laporanBba', /laporanBba \}\);/.test(kode('app/api/admin/drive/route.ts')))
}

// ─── D. Jeda tugas terjadwal (aturan murni & sambungan) ──────────────────────
{
  const j = { tugas: ['drive-arsip', 'penjaga', 'tak-dikenal', 'drive-arsip'], sampai: '2026-12-04 12:00:00', oleh: 'sa', alasan: 'pindah server', pada: '2026-12-04 10:00:00' }
  const b = bacaJedaCron(JSON.stringify(j))
  cek('D1 penjaga & tugas tak dikenal dibuang, kembar disatukan', JSON.stringify(b?.tugas) === '["drive-arsip"]')
  cek('D2 penjaga tidak bisa dijeda', TAK_BISA_DIJEDA.includes('penjaga') && !BISA_DIJEDA.includes('penjaga') && BISA_DIJEDA.length === JADWAL_CRON.length - TAK_BISA_DIJEDA.length)
  cek('D2b pencabut wewenang kedaluwarsa tidak bisa dijeda', (['akses-kedaluwarsa', 'promotion-expire'] as const).every((e) => TAK_BISA_DIJEDA.includes(e) && !BISA_DIJEDA.includes(e))
    && bacaJedaCron(JSON.stringify({ tugas: ['akses-kedaluwarsa', 'promotion-expire'], sampai: '2099-01-01 00:00:00' })) === null)
  cek('D3 isi rusak / tanpa tugas / tanpa tenggat = tidak ada jeda', bacaJedaCron('') === null && bacaJedaCron('{x') === null
    && bacaJedaCron(JSON.stringify({ ...j, tugas: ['penjaga'] })) === null && bacaJedaCron(JSON.stringify({ ...j, sampai: '' })) === null)
  cek('D4 berlaku sebelum tenggat, berhenti sendiri di tenggat', sedangDijeda(b, 'drive-arsip', '2026-12-04 11:59:59')
    && !sedangDijeda(b, 'drive-arsip', '2026-12-04 12:00:00') && !sedangDijeda(b, 'bba-drive', '2026-12-04 11:00:00')
    && jedaBerlaku(b, '2026-12-04 12:00:00') === null)
  cek('D5 lama 30 menit–72 jam', menitLamaJeda(0.5) === 30 && menitLamaJeda(72) === 4320 && menitLamaJeda(0.4) === null && menitLamaJeda(73) === null)
  const jd = jadwalCron('drive-arsip') as JadwalCron
  const denyut = { mulai: '2026-12-04 09:00:00', selesai: '2026-12-04 09:00:01', ok: true, kode: 200, ringkas: '', terakhirOk: '2026-12-04 09:00:01' }
  const dijeda = keadaanCron(jd, denyut, null, '2026-12-04 11:00:00', JAM_KERJA_BAWAAN, { sampai: '2026-12-04 12:00:00', oleh: 'sa' })
  const tanpa = keadaanCron(jd, denyut, null, '2026-12-04 11:00:00', JAM_KERJA_BAWAAN)
  cek('D6 dijeda = kuning dengan kalimat, bukan merah walau "terlambat"', dijeda.keadaan === 'kuning' && dijeda.kalimat.startsWith('Dijeda sampai 2026-12-04 12:00')
    && tanpa.keadaan === 'merah')
  const dc = kode('lib/admin/denyut-cron.ts')
  const badan = dc.slice(dc.indexOf('export async function denganDenyut('), dc.indexOf('// ─── Pengaturan Pusat Kendali'))
  cek('D7 denganDenyut: jeda diperiksa SEBELUM pekerjaan, denyut tetap ditulis bertanda dijeda',
    badan.indexOf('sedangDijeda(jeda, endpoint, mulai)') > 0 && badan.indexOf('sedangDijeda(jeda, endpoint, mulai)') < badan.indexOf('res = await kerja()')
    && /dijeda: true \}\);\s*return NextResponse\.json\(\{ ok: true, status: 'dijeda'/.test(badan))
  cek('D8 jeda tak terbaca = tugas jalan biasa', /\} catch \{ jeda = null; \}/.test(badan))
  cek('D9 baris jeda dikunci INSERT IGNORE + FOR UPDATE', /INSERT IGNORE INTO app_config[^\n]*KUNCI_JEDA_CRON/.test(dc) && /KUNCI_JEDA_CRON\} FOR UPDATE/.test(dc))
  const rute = kode('app/api/admin/tugas-terjadwal/route.ts')
  cek('D10 route: tugas harus BISA_DIJEDA, alasan min, tenggat wajib, tercatat CRON_JEDA', /BISA_DIJEDA as readonly string\[\]\)\.includes\(t\)/.test(rute)
    && (rute.match(/\.min\(MIN_ALASAN_JEDA, PESAN_ALASAN_JEDA\)/g) ?? []).length === 2 && /jam: z\.number\(\)\.refine\(\(j\) => menitLamaJeda\(j\) !== null/.test(rute)
    && !/jam:[^\n]*\.default\(/.test(rute) && /eventType: 'CRON_JEDA'/.test(rute))
  cek('D11 jenis CRON_JEDA: Sistem, 5 tahun, dipantau SAKELAR & dihitung A5', modulAudit('CRON_JEDA') === 'SISTEM'
    && RETENSI_PERISTIWA.CRON_JEDA === RETENSI_PERISTIWA.CONFIG_UPDATE && GOLONGAN_PANTAU.CRON_JEDA === 'SAKELAR'
    && barisSakelar({ id: 1, user_id: 3, username: 'sa', event_type: 'CRON_JEDA', waktu: '2026-12-04 10:00:00', target_user_id: null, detail: '' }))
  // Pindah 7 Des: kartu jeda di Tugas terjadwal (akibatnya tampil di tabel itu), Pemeliharaan hanya menunjuk ke sana.
  cek('D12 kartu jeda dipasang di Tugas terjadwal (tabel ikut dimuat ulang) & teks P1 Pemeliharaan menunjuk ke sana',
    kode('app/(dashboard)/admin/_panels/TabTugasTerjadwal.tsx').includes('<KartuJedaTugas onBerubah={() => void muat()} />')
    && !kode('app/(dashboard)/admin/_panels/TabPemeliharaan.tsx').includes('KartuJedaTugas')
    && kode('app/(dashboard)/admin/_panels/KartuJedaTugas.tsx').includes('onBerubah?.();')
    && baca('app/(dashboard)/admin/_panels/TabPemeliharaan.tsx').includes('pakai Jeda tugas terjadwal di menu Tugas terjadwal'))
}

// ─── E. MySQL: jeda sungguhan lewat denganDenyut ─────────────────────────────
if (!process.env.MYSQL_HOST) {
  cek('E0 butuh MySQL (jalankan dengan --env-file=.env.local)', false)
} else {
  const c = await mysql.createConnection({ allowPublicKeyRetrieval: true,
    host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE, timezone: '+07:00',
  })
  const KUNCI = [KUNCI_JEDA_CRON, 'cron_denyut:drive-arsip']
  const [awal] = await c.query('SELECT `key`, value FROM app_config WHERE `key` IN (?)', [KUNCI]) as unknown as [{ key: string; value: string }[]]
  const { denganDenyut, jedaTugas, lanjutkanTugas, bacaJedaSekarang, bacaStatusTugas } = await import('../lib/admin/denyut-cron')
  const { NextResponse } = await import('next/server')
  const { waktuSekarangWIB } = await import('../lib/shared/waktu-wib')
  try {
    await c.query('DELETE FROM app_config WHERE `key` = ?', [KUNCI_JEDA_CRON])
    let dipanggil = 0
    const kerja = async () => { dipanggil++; return NextResponse.json({ ok: true, dipindah: 3 }) }

    await denganDenyut('drive-arsip', kerja)
    cek('E1 tanpa jeda: pekerjaan jalan', dipanggil === 1)

    const { lama, baru } = await jedaTugas({ tugas: ['drive-arsip'], menit: 60, alasan: 'Uji tahap 9 pusat kendali', oleh: 'uji.tk9' })
    cek('E2 jeda tersimpan, tenggat = +60 menit', lama === null && baru?.tugas.join() === 'drive-arsip' && !!baru && baru.sampai > waktuSekarangWIB())
    const res = await denganDenyut('drive-arsip', kerja)
    const isi = await res.json() as { status?: string }
    cek('E3 dijeda: pekerjaan TIDAK dipanggil, balasan "dijeda"', dipanggil === 1 && isi.status === 'dijeda')
    const [[d]] = await c.query('SELECT value FROM app_config WHERE `key` = ?', ['cron_denyut:drive-arsip']) as unknown as [[{ value: string }]]
    const den = JSON.parse(d.value) as { ok: boolean; dijeda?: boolean; ringkas: string }
    cek('E4 denyut tetap ditulis, ok + bertanda dijeda', den.ok && den.dijeda === true && den.ringkas.startsWith('dijeda sampai'))
    const st = (await bacaStatusTugas()).find((t) => t.endpoint === 'drive-arsip')
    cek('E5 tab Tugas terjadwal: kuning "Dijeda"', st?.keadaan === 'kuning' && st.kalimat.startsWith('Dijeda sampai'), JSON.stringify(st))
    await denganDenyut('bba-drive', async () => { dipanggil++; return NextResponse.json({ ok: true }) })
    cek('E6 tugas lain tidak ikut dijeda', dipanggil === 2)

    // Tenggat lewat = jalan lagi tanpa siapa pun mencabutnya.
    await c.query('UPDATE app_config SET value = ? WHERE `key` = ?', [JSON.stringify({ ...baru, sampai: '2000-01-01 00:00:00' }), KUNCI_JEDA_CRON])
    await denganDenyut('drive-arsip', kerja)
    cek('E7 tenggat lewat: pekerjaan jalan lagi, bacaJedaSekarang kosong', dipanggil === 3 && (await bacaJedaSekarang()) === null)

    await jedaTugas({ tugas: ['drive-arsip', 'bba-drive'], menit: 30, alasan: 'Uji tahap 9 pusat kendali', oleh: 'uji.tk9' })
    const cabut = await lanjutkanTugas()
    cek('E8 dicabut lebih awal: jeda lama dipulangkan untuk jejak, sesudahnya kosong', cabut.lama?.tugas.length === 2 && cabut.baru === null && (await bacaJedaSekarang()) === null)
    const lagi = await lanjutkanTugas()
    cek('E9 mencabut saat tidak ada jeda: lama null (route menjawab 409)', lagi.lama === null)
  } catch (e) {
    cek('E99 bagian DB berjalan tanpa galat', false, e instanceof Error ? e.message : String(e))
  } finally {
    await c.query('DELETE FROM app_config WHERE `key` IN (?)', [KUNCI])
    for (const r of awal) await c.query('INSERT INTO app_config (`key`, value) VALUES (?, ?)', [r.key, r.value])
    const [akhir] = await c.query('SELECT `key`, value FROM app_config WHERE `key` IN (?) ORDER BY `key`', [KUNCI]) as unknown as [{ key: string; value: string }[]]
    cek('E10 nilai asli dipulihkan', JSON.stringify(akhir) === JSON.stringify([...awal].sort((a, b) => a.key.localeCompare(b.key))))
    await c.end()
  }
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`)
for (const g of gagal) console.log(`  GAGAL ${g}`)
process.exit(gagal.length ? 1 : 0)
