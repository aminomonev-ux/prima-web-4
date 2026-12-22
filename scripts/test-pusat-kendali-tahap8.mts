// scripts/test-pusat-kendali-tahap8.mts — regresi Pusat Kendali Tahap 8: Hentikan penyimpanan sementara (§7.1)
//
//   npx tsx --env-file=.env.local scripts/test-pusat-kendali-tahap8.mts
//
// Konsep: docs/konsep/sistem/CONCEPT-pusat-kendali.md §7.1, §7.2, §9 Tahap 8.
// Bagian C memakai MySQL sungguhan di SATU transaksi yang di-ROLLBACK — sakelar global & jadwal asli tidak
// tersentuh. Tanpa DB: GAGAL (bukan dilewati).

import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import mysql from 'mysql2/promise'
import {
  KUNCI_JADWAL_BEKU, LAMA_BEKU_MAKS_JAM, MIN_ALASAN_BEKU, PESAN_BEKU_BAWAAN, PILIHAN_LAMA_BEKU_JAM, PILIHAN_JEDA_BEKU_MENIT,
  alasanBekuSah, alasanTolakBekukan, alasanTolakBukaBeku, bacaJadwalBeku, jatuhTempo, kalimatSelesai, keSampaiSakelar,
  langkahBeku, menitLamaBeku, rencanaPulih, ringkasBeku, statusBekuTab, type JadwalBeku, type SakelarSebelum,
} from '../lib/security/pembekuan'
import { detikAntara } from '../lib/security/jadwal-keluar'
import { KUNCI_GLOBAL, RE_SAMPAI, kunciPesan, kunciSampai } from '../lib/registry/apps'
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

// ─── A. Aturan murni ─────────────────────────────────────────────────────────
const dasar: JadwalBeku = {
  pesan: 'Penyimpanan dihentikan.', alasan: 'Dugaan #3 unduhan beruntun', dikirim: '2026-12-04 10:00:00',
  batas: '2026-12-04 10:05:00', sampai: '2026-12-04 12:05:00', oleh: 'sa', tahap: 'MENUNGGU', sebelum: null,
  selesai_pada: '', selesai_cara: '', dibuka_oleh: '', dibuka_alasan: '',
}
const online: SakelarSebelum = { nilai: 'online', pesan: '', sampai: '' }
{
  cek('A1 jadwal utuh terbaca bolak-balik', JSON.stringify(bacaJadwalBeku(JSON.stringify(dasar))) === JSON.stringify(dasar))
  cek('A2 isi rusak/kosong = tidak ada jadwal', bacaJadwalBeku('') === null && bacaJadwalBeku('{x') === null && bacaJadwalBeku('3') === null)
  cek('A3 tenggat tidak sesudah batas = ditolak', bacaJadwalBeku(JSON.stringify({ ...dasar, sampai: dasar.batas })) === null)
  cek('A4 tahap tak dikenal = ditolak', bacaJadwalBeku(JSON.stringify({ ...dasar, tahap: 'BEKU' })) === null)
  cek('A5 waktu bukan bentuk MySQL = ditolak', bacaJadwalBeku(JSON.stringify({ ...dasar, batas: '2026-12-04T10:05' })) === null)

  cek('A6 lama 30 menit–72 jam', menitLamaBeku(0.5) === 30 && menitLamaBeku(LAMA_BEKU_MAKS_JAM) === 4320
    && menitLamaBeku(0.4) === null && menitLamaBeku(72.1) === null && menitLamaBeku(NaN) === null)
  cek('A7 semua pilihan lama sah', PILIHAN_LAMA_BEKU_JAM.every((j) => menitLamaBeku(j) !== null))
  cek('A8 jeda memakai pilihan keluar otomatis (1/5/10/15)', JSON.stringify(PILIHAN_JEDA_BEKU_MENIT) === '[1,5,10,15]')
  cek('A9 alasan minimal 10 huruf (dipangkas)', MIN_ALASAN_BEKU === 10 && !alasanBekuSah('  123456789  ') && alasanBekuSah('1234567890'))
  cek('A10 pesan bawaan jujur (§7.1)', PESAN_BEKU_BAWAAN.includes('dihentikan sementara') && PESAN_BEKU_BAWAAN.includes('membuka dan mencetak')
    && PESAN_BEKU_BAWAAN.includes('sebelum hitungan selesai'))

  cek('A11 kirim kedua ditolak selama MENUNGGU/BERLAKU, boleh sesudah SELESAI',
    alasanTolakBekukan(dasar, dasar.dikirim) !== null && alasanTolakBekukan({ ...dasar, tahap: 'BERLAKU' }, dasar.batas) !== null
    && alasanTolakBekukan({ ...dasar, tahap: 'SELESAI' }, dasar.batas) === null && alasanTolakBekukan(null, dasar.batas) === null)
  cek('A12 buka butuh jadwal berjalan + alasan',
    alasanTolakBukaBeku(null, 'alasan panjang sekali') !== null && alasanTolakBukaBeku({ ...dasar, tahap: 'SELESAI' }, 'alasan panjang sekali') !== null
    && alasanTolakBukaBeku(dasar, 'pendek') !== null && alasanTolakBukaBeku(dasar, 'alasan panjang sekali') === null)

  cek('A13 jatuh tempo: MENUNGGU di batas, BERLAKU di tenggat',
    !jatuhTempo(dasar, '2026-12-04 10:04:59') && jatuhTempo(dasar, '2026-12-04 10:05:00')
    && !jatuhTempo({ ...dasar, tahap: 'BERLAKU' }, '2026-12-04 12:04:59') && jatuhTempo({ ...dasar, tahap: 'BERLAKU' }, '2026-12-04 12:05:00')
    && !jatuhTempo({ ...dasar, tahap: 'SELESAI' }, '2026-12-05 00:00:00') && !jatuhTempo(null, '2026-12-05 00:00:00'))

  cek('A14 sebelum batas: tidak ada langkah', langkahBeku(dasar, '2026-12-04 10:04:59', online) === null)
  const mulai = langkahBeku(dasar, '2026-12-04 10:05:00', online)
  cek('A15 di batas: MULAI → HANYA BACA + pesan kita + tenggat bentuk sakelar, sebelum = sakelar saat itu',
    mulai?.jenis === 'MULAI' && mulai.nilai === 'readonly' && mulai.pesan === dasar.pesan && mulai.sampai === '2026-12-04T12:05'
    && JSON.stringify(mulai.sebelum) === JSON.stringify(online), JSON.stringify(mulai))
  cek('A16 tenggat sakelar lolos RE_SAMPAI (dibaca formatSampai)', RE_SAMPAI.test(keSampaiSakelar(dasar.sampai)))
  const manual: SakelarSebelum = { nilai: 'readonly', pesan: 'Tutup buku', sampai: '2026-12-31' }
  const mulaiManual = langkahBeku(dasar, dasar.batas, manual)
  cek('A17 sakelar sudah HANYA BACA manual: tetap diberlakukan, keadaan manual disimpan untuk dipulihkan',
    mulaiManual?.jenis === 'MULAI' && JSON.stringify(mulaiManual.sebelum) === JSON.stringify(manual))
  cek('A18 sakelar PEMELIHARAAN saat batas: DILEWATI (tidak melonggarkan)',
    JSON.stringify(langkahBeku(dasar, dasar.batas, { nilai: 'maintenance', pesan: '', sampai: '' })) === '{"jenis":"LEWATI","cara":"DILEWATI"}')
  cek('A19 nilai sakelar tak dikenal dibaca PEMELIHARAAN → DILEWATI',
    langkahBeku(dasar, dasar.batas, { nilai: 'rusak', pesan: '', sampai: '' })?.jenis === 'LEWATI')
  cek('A20 batas DAN tenggat lewat sebelum sempat diberlakukan: TERLEWAT',
    JSON.stringify(langkahBeku(dasar, '2026-12-04 13:00:00', online)) === '{"jenis":"LEWATI","cara":"TERLEWAT"}')

  const berlaku: JadwalBeku = { ...dasar, tahap: 'BERLAKU', sebelum: manual }
  const milikKita: SakelarSebelum = { nilai: 'readonly', pesan: dasar.pesan, sampai: '2026-12-04T12:05' }
  cek('A21 berlaku, belum tenggat: tidak ada langkah', langkahBeku(berlaku, '2026-12-04 12:04:59', milikKita) === null)
  const akhir = langkahBeku(berlaku, dasar.sampai, milikKita)
  cek('A22 tenggat: AKHIRI memulihkan keadaan sebelum (TENGGAT)',
    akhir?.jenis === 'AKHIRI' && akhir.cara === 'TENGGAT' && JSON.stringify(akhir.pulihkan) === JSON.stringify(manual))
  const diubahOnline = langkahBeku(berlaku, dasar.sampai, online)
  cek('A23 sakelar sudah diubah ke AKTIF di tab Sakelar: tidak ditimpa (DIUBAH)',
    diubahOnline?.jenis === 'AKHIRI' && diubahOnline.pulihkan === null && diubahOnline.cara === 'DIUBAH')
  const diubahPesan = langkahBeku(berlaku, dasar.sampai, { ...milikKita, pesan: 'Pesan lain' })
  cek('A24 HANYA BACA dengan pesan lain = sudah diubah orang: tidak ditimpa',
    diubahPesan?.jenis === 'AKHIRI' && diubahPesan.pulihkan === null)
  cek('A25 dibuka lebih awal: cara tetap DIBUKA walau sakelar sudah diubah',
    rencanaPulih(berlaku, online, 'DIBUKA').cara === 'DIBUKA' && rencanaPulih(berlaku, online, 'DIBUKA').pulihkan === null
    && JSON.stringify(rencanaPulih(berlaku, milikKita, 'DIBUKA').pulihkan) === JSON.stringify(manual))
  cek('A26 tanpa keadaan sebelum: tidak menulis apa pun', rencanaPulih({ ...berlaku, sebelum: null }, milikKita, 'TENGGAT').pulihkan === null)

  const s1 = statusBekuTab(dasar, '2026-12-04 10:04:00')
  cek('A27 tab sebelum batas: MENUNGGU, sisa ke batas', s1.aktif && s1.tahap === 'MENUNGGU' && s1.sisa_detik === 60 && s1.kunci === dasar.dikirim)
  const s2 = statusBekuTab(dasar, '2026-12-04 10:06:00')
  cek('A28 tab sesudah batas walau server belum beralih: BERLAKU, sisa ke tenggat',
    s2.aktif && s2.tahap === 'BERLAKU' && s2.sisa_detik === detikAntara('2026-12-04 10:06:00', dasar.sampai))
  cek('A29 tab sesudah tenggat / selesai: tidak aktif',
    !statusBekuTab(berlaku, dasar.sampai).aktif && !statusBekuTab({ ...dasar, tahap: 'SELESAI' }, dasar.dikirim).aktif && !statusBekuTab(null, '').aktif)
  const r = ringkasBeku(berlaku, '2026-12-04 11:05:00')
  cek('A30 ringkasan panel: sisa ke tenggat saat berlaku', r?.sisa_detik === 3600 && r.alasan === dasar.alasan)
  cek('A31 kalimat selesai menyebut cara + pembuka + alasan',
    kalimatSelesai({ ...berlaku, tahap: 'SELESAI', selesai_cara: 'DIBUKA', dibuka_oleh: 'sa2', dibuka_alasan: 'pemeriksaan selesai' })
      === 'Penghentian penyimpanan dibuka lebih awal oleh sa2 (alasan: pemeriksaan selesai).')
}

// ─── B. Sambungan ────────────────────────────────────────────────────────────
{
  cek('B1 jenis audit PEMELIHARAAN_BEKU terdaftar, modul Sistem', JENIS_AUDIT.includes('PEMELIHARAAN_BEKU') && modulAudit('PEMELIHARAAN_BEKU') === 'SISTEM')
  cek('B2 retensi = perubahan data/akses (5 tahun)', RETENSI_PERISTIWA.PEMELIHARAAN_BEKU === RETENSI_PERISTIWA.PEMELIHARAAN_KELUAR)
  cek('B3 golongan pantau SAKELAR', GOLONGAN_PANTAU.PEMELIHARAAN_BEKU === 'SAKELAR')
  const baris = (user_id: number | null) => ({ id: 1, user_id, username: user_id ? 'sa' : 'SISTEM', event_type: 'PEMELIHARAAN_BEKU', waktu: '2026-12-04 10:00:00', target_user_id: null, detail: 'x' })
  cek('B4 A5 menghitung kirim/buka SA, tidak menghitung peralihan SISTEM', barisSakelar(baris(5)) && !barisSakelar(baris(null)))

  const rute = kode('app/api/admin/pemeliharaan/route.ts')
  cek('B5 route: alasan min 10 di Zod untuk bekukan & buka', (rute.match(/alasan: z\.string\(\)\.trim\(\)\.min\(MIN_ALASAN_BEKU, PESAN_ALASAN_BEKU\)/g) ?? []).length === 2)
  cek('B6 route: tenggat wajib, tanpa nilai cadangan', /lama_jam: z\.number\(\)\.refine\(j => menitLamaBeku\(j\) !== null, PESAN_LAMA_BEKU_TIDAK_SAH\),/.test(rute)
    && !/lama_jam:[^\n]*\.default\(/.test(rute))
  cek('B7 route: tindakan SA tercatat PEMELIHARAAN_BEKU atas namanya', /eventType: 'PEMELIHARAAN_BEKU', userId: session\.userId, username: session\.username/.test(rute))
  cek('B8 route: hanya SUPER_ADMIN', /session\?\.role === 'SUPER_ADMIN' \? session : null/.test(rute) && (rute.match(/await sesiSuperAdmin\(\)/g) ?? []).length === 2)
  cek('B9 GET panel menjalankan peralihan jatuh tempo', /const beku = await terapkanPembekuan\(true\);/.test(rute))

  const tanya = kode('app/api/auth/pemeliharaan/route.ts')
  cek('B10 tanya tab: transaksi HANYA bila jatuh tempo', /if \(jatuhTempo\(jadwalBeku, sekarang\)\) \{\s*try \{ \(\{ jadwal: jadwalBeku, sekarang: kiniBeku \} = await terapkanPembekuan\(\)\); \}/.test(tanya))
  cek('B11 tanya tab: tembus dari PERAN_TEMBUS_SAKELAR (bukan daftar sendiri)', /tembus: PERAN_TEMBUS_SAKELAR\.includes\(session\.role\)/.test(tanya))
  const sesi = kode('lib/security/jadwal-keluar-data.ts')
  cek('B12 jadwal penghentian menumpang kueri sesi (satu kueri)', /LEFT JOIN app_config b ON b\.\\`key\\` = \$\{KUNCI_JADWAL_BEKU\}/.test(sesi) && /b\.value\s+AS beku/.test(sesi))

  const cron = kode('app/api/cron/penjaga/route.ts')
  cek('B13 cron penjaga = cadangan pemicu, terpisah dari pemantau',
    /try \{ await terapkanPembekuan\(true\); \} catch/.test(cron) && cron.indexOf('terapkanPembekuan(true)') < cron.indexOf('jalankanPenjaga()'))

  const data = kode('lib/security/pembekuan-data.ts')
  cek('B14 baris jadwal dikunci: INSERT IGNORE lalu FOR UPDATE (L69-a)',
    /INSERT IGNORE INTO app_config[^\n]*KUNCI_JADWAL_BEKU/.test(data) && /WHERE \\`key\\` = \$\{KUNCI_JADWAL_BEKU\}\s*FOR UPDATE/.test(data))
  cek('B15 jejak SISTEM ditulis SESUDAH transaksi', /const hasil = await withTransaction\(\(\{ tx \}\) => terapkanDalam\(tx\)\);\s*await catatSistem\(hasil\.jejak\);/.test(data))
  cek('B16 sakelar ditulis tiga kunci (nilai, pesan, tenggat)', data.includes('[[KUNCI_GLOBAL, s.nilai], [kunciPesan(KUNCI_GLOBAL), s.pesan], [kunciSampai(KUNCI_GLOBAL), s.sampai]]'))

  const guard = kode('lib/security/guard.ts')
  cek('B17 penghentian = sakelar global HANYA BACA yang sudah ada (guard tidak disentuh)',
    /export const PERAN_TEMBUS_SAKELAR: readonly string\[\] = \['SUPER_ADMIN'\];/.test(guard) && guard.includes("'MODUL_BACA_SAJA'") && !guard.includes('pembekuan'))

  const tab = kode('components/guards/PenjagaPemeliharaan.tsx')
  cek('B18 tab: hitungan habis → bertanya lagi (pemicu server)', /if \(s <= 0\) \{ clearInterval\(detak\); setTimeout\(\(\) => \{ void tanya\(\); \}, 1500\); \}/.test(tab))
  cek('B19 tab: keluar otomatis didahulukan', tab.includes('if (!hitung && beku) {'))
  const kartu = kode('app/(dashboard)/admin/_panels/KartuPembekuan.tsx')
  for (const [n, t] of [['tab', tab], ['panel', kartu]] as const) {
    // Panel SA berbunyi sehari-hari sejak perapian kalimat 7 Des; modal di tab pemakai tetap kalimat lamanya.
    cek(`B20 ${n}: menyebut tidak berlaku untuk SUPER_ADMIN`,
      t.includes(n === 'panel' ? 'Akun Super Admin tetap bisa menyimpan.' : 'tidak berlaku untuk akun SUPER_ADMIN'))
    // Aturan pemilik: kata "beku" tidak tampil di layar (nama di kode boleh).
    // Teks = literal berspasi (tanpa sisipan `${…}`) + teks JSX di antara tag (tanpa `{…}`); nama kelas `pml-beku` bukan teks.
    const tanpaSisipan = (x: string) => x.replace(/\$\{[^}]*\}/g, ' ').replace(/\{[^}]*\}/g, ' ').replace(/\\n/g, ' ')
    const teksLayar = [...t.matchAll(/(['"`])([^'"`\n]* [^'"`\n]*)\1/g)].map((m) => tanpaSisipan(m[2]))
      // Teks JSX boleh lintas baris; `=>`/`->` bukan penutup tag, dan potongan berisi kode (`=`, `&&`, `||`) bukan teks.
      .concat([...t.matchAll(/(?<![=-])>([^<>]+)</g)].map((m) => tanpaSisipan(m[1])).filter((x) => !/=|&&|\|\|/.test(x)))
    const kena = teksLayar.filter((x) => /(^|[\s(])beku/i.test(x))
    cek(`B21 ${n}: tidak ada kata "beku" di teks layar`, kena.length === 0, kena.join(' | '))
  }
  cek('B22 panel: buka/batal minta alasan ≥ 10 lewat promptDialog', /minLength: MIN_ALASAN_BEKU/.test(kartu) && /aksi: 'buka_beku', alasan: isi\.trim\(\)/.test(kartu))
  cek('B23 panel dipasang di tab Pemeliharaan', kode('app/(dashboard)/admin/_panels/TabPemeliharaan.tsx').includes('<KartuPembekuan beku={k?.beku ?? null}'))
  const ins = kode('app/(dashboard)/admin/_panels/TabInsiden.tsx')
  cek('B24 pintasan dari Insiden mengisi alasan "Dugaan #id"', /pintasan\.keHentikanSimpan\(`Dugaan #\$\{i\.id\}/.test(ins)
    && kode('app/(dashboard)/admin/admin-client.tsx').includes("keHentikanSimpan: (alasan) => { setAlasanBeku(alasan); setTab('pemeliharaan'); },"))
}

// ─── C. MySQL (satu transaksi, di-ROLLBACK) ─────────────────────────────────
if (!process.env.MYSQL_HOST) {
  cek('C0 butuh MySQL (jalankan dengan --env-file=.env.local)', false)
} else {
  const { terapkanDalam, bekukanDalam, bukaBekuDalam, bacaBekuSekarang, PembekuanError } = await import('../lib/security/pembekuan-data')
  const { sql } = await import('../lib/data/db')
  const c = await mysql.createConnection({ allowPublicKeyRetrieval: true,
    host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE, timezone: '+07:00',
  })
  const tx = async (strings: TemplateStringsArray, ...values: Parameters<typeof sql>[1][]) => {
    const f = sql(strings, ...values)
    const [r] = await c.execute(f.query, f.params as never)
    return Array.isArray(r) ? r as unknown[] : [r]
  }
  const KUNCI = [KUNCI_JADWAL_BEKU, KUNCI_GLOBAL, kunciPesan(KUNCI_GLOBAL), kunciSampai(KUNCI_GLOBAL)]
  const potret = async () => {
    const [rows] = await c.query('SELECT `key`, value FROM app_config WHERE `key` IN (?) ORDER BY `key`', [KUNCI])
    return JSON.stringify(rows)
  }
  const asli = await potret()
  const global = async () => {
    const [rows] = await c.query('SELECT `key`, value FROM app_config WHERE `key` IN (?)', [KUNCI.slice(1)])
    const m = new Map((rows as { key: string; value: string }[]).map((r) => [r.key, r.value]))
    return { nilai: m.get(KUNCI_GLOBAL) ?? '', pesan: m.get(kunciPesan(KUNCI_GLOBAL)) ?? '', sampai: m.get(kunciSampai(KUNCI_GLOBAL)) ?? '' }
  }
  const setGlobal = async (g: SakelarSebelum) => {
    for (const [k, v] of [[KUNCI_GLOBAL, g.nilai], [kunciPesan(KUNCI_GLOBAL), g.pesan], [kunciSampai(KUNCI_GLOBAL), g.sampai]]) {
      await c.query('INSERT INTO app_config (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)', [k, v])
    }
  }
  /** Menggeser jam jadwal relatif terhadap NOW() MySQL (menit; negatif = lampau). */
  const geser = async (ubah: { batas?: number; sampai?: number; dikirim?: number; tahap?: string }) => {
    const [[w]] = await c.query(`SELECT DATE_FORMAT(NOW() + INTERVAL ? MINUTE, '%Y-%m-%d %H:%i:%s') AS b,
      DATE_FORMAT(NOW() + INTERVAL ? MINUTE, '%Y-%m-%d %H:%i:%s') AS s, DATE_FORMAT(NOW() + INTERVAL ? MINUTE, '%Y-%m-%d %H:%i:%s') AS d`,
      [ubah.batas ?? 0, ubah.sampai ?? 0, ubah.dikirim ?? -120]) as unknown as [[{ b: string; s: string; d: string }]]
    const { jadwal } = await bacaBekuSekarang(tx)
    const j = { ...jadwal!, dikirim: w.d, ...(ubah.batas !== undefined ? { batas: w.b } : {}), ...(ubah.sampai !== undefined ? { sampai: w.s } : {}), ...(ubah.tahap ? { tahap: ubah.tahap } : {}) }
    await c.query('UPDATE app_config SET value = ? WHERE `key` = ?', [JSON.stringify(j), KUNCI_JADWAL_BEKU])
  }
  const coba = async <T,>(f: () => Promise<T>): Promise<T | Error> => { try { return await f() } catch (e) { return e as Error } }
  const opsi = { pesan: 'Uji tahap 8: penyimpanan dihentikan.', alasan: 'Uji regresi tahap 8 pusat kendali', menit: 5, lamaJam: 2, oleh: 'uji.tk8' }
  try {
    await c.beginTransaction()
    await c.query('DELETE FROM app_config WHERE `key` = ?', [KUNCI_JADWAL_BEKU])
    const awalGlobal: SakelarSebelum = { nilai: 'online', pesan: 'pesan lama global', sampai: '' }
    await setGlobal(awalGlobal)

    const { hasil: j } = await bekukanDalam(tx, opsi)
    cek('C1 kirim: MENUNGGU, batas = +5 menit, tenggat = batas + 2 jam (jam MySQL)',
      j.tahap === 'MENUNGGU' && detikAntara(j.dikirim, j.batas) === 300 && detikAntara(j.batas, j.sampai) === 7200, JSON.stringify(j))
    cek('C2 kirim belum menyentuh sakelar', JSON.stringify(await global()) === JSON.stringify(awalGlobal))
    cek('C3 kirim kedua ditolak 409', ((e) => e instanceof PembekuanError && e.status === 409)(await coba(() => bekukanDalam(tx, opsi))))
    const jalan = await terapkanDalam(tx)
    cek('C4 sebelum batas: peralihan tidak menulis apa pun', jalan.jejak.length === 0 && JSON.stringify(await global()) === JSON.stringify(awalGlobal))

    await geser({ batas: -1, sampai: 60 })
    const mulai = await terapkanDalam(tx)
    const g1 = await global()
    cek('C5 batas lewat: sakelar global HANYA BACA + pesan kita + tenggat', g1.nilai === 'readonly' && g1.pesan === opsi.pesan
      && g1.sampai === keSampaiSakelar(mulai.jadwal!.sampai) && RE_SAMPAI.test(g1.sampai), JSON.stringify(g1))
    cek('C6 jadwal BERLAKU, keadaan sebelum tersimpan, satu jejak', mulai.jadwal?.tahap === 'BERLAKU'
      && JSON.stringify(mulai.jadwal.sebelum) === JSON.stringify(awalGlobal) && mulai.jejak.length === 1, JSON.stringify(mulai))
    const ulang = await terapkanDalam(tx)
    cek('C7 dijalankan lagi: tidak berlaku dua kali', ulang.jejak.length === 0 && JSON.stringify(await global()) === JSON.stringify(g1))
    cek('C8 buka dengan alasan pendek ditolak 400, sakelar tetap', ((e) => e instanceof PembekuanError && e.status === 400)(
      await coba(() => bukaBekuDalam(tx, { oleh: 'uji.tk8', alasan: 'pendek' }))) && (await global()).nilai === 'readonly')
    const { hasil: dibuka } = await bukaBekuDalam(tx, { oleh: 'uji.tk8b', alasan: 'Pemeriksaan sudah selesai lebih cepat' })
    cek('C9 dibuka lebih awal: sakelar kembali persis seperti sebelum, SELESAI DIBUKA + pembuka',
      JSON.stringify(await global()) === JSON.stringify(awalGlobal) && dibuka.tahap === 'SELESAI' && dibuka.selesai_cara === 'DIBUKA'
      && dibuka.dibuka_oleh === 'uji.tk8b')
    cek('C10 buka kedua ditolak (tidak ada yang berjalan)', (await coba(() => bukaBekuDalam(tx, { oleh: 'x', alasan: 'alasan yang cukup panjang' }))) instanceof PembekuanError)

    // Tenggat: kembali sendiri, termasuk ke keadaan HANYA BACA manual yang sudah ada sebelumnya.
    const manual: SakelarSebelum = { nilai: 'readonly', pesan: 'Tutup buku akhir tahun', sampai: '2026-12-31' }
    await setGlobal(manual)
    await bekukanDalam(tx, opsi)
    await geser({ batas: -1, sampai: 60 })
    await terapkanDalam(tx)
    cek('C11 di atas HANYA BACA manual: pesan kita yang tampil selama berlaku', (await global()).pesan === opsi.pesan)
    await geser({ batas: -61, sampai: -1 })
    const tenggat = await terapkanDalam(tx)
    cek('C12 tenggat lewat: keadaan manual dipulihkan utuh, TENGGAT', JSON.stringify(await global()) === JSON.stringify(manual)
      && tenggat.jadwal?.selesai_cara === 'TENGGAT' && tenggat.jejak.length === 1)

    // Sakelar diubah di tab Sakelar selama berlaku → tenggat tidak menimpanya.
    await setGlobal(awalGlobal)
    await bekukanDalam(tx, opsi)
    await geser({ batas: -1, sampai: 60 })
    await terapkanDalam(tx)
    const ubahSa: SakelarSebelum = { nilai: 'maintenance', pesan: 'Migrasi basis data', sampai: '' }
    await setGlobal(ubahSa)
    await geser({ batas: -61, sampai: -1 })
    const diubah = await terapkanDalam(tx)
    cek('C13 sakelar diubah orang di tengah jalan: dibiarkan, DIUBAH', JSON.stringify(await global()) === JSON.stringify(ubahSa)
      && diubah.jadwal?.selesai_cara === 'DIUBAH')

    // Batas jatuh saat sakelar PEMELIHARAAN → tidak dilonggarkan.
    await bekukanDalam(tx, opsi)
    await geser({ batas: -1, sampai: 60 })
    const lewati = await terapkanDalam(tx)
    cek('C14 batas saat PEMELIHARAAN: DILEWATI, sakelar tetap PEMELIHARAAN', lewati.jadwal?.selesai_cara === 'DILEWATI'
      && JSON.stringify(await global()) === JSON.stringify(ubahSa))

    // Server mati sepanjang jendela.
    await setGlobal(awalGlobal)
    await bekukanDalam(tx, opsi)
    await geser({ batas: -61, sampai: -1 })
    const terlewat = await terapkanDalam(tx)
    cek('C15 batas DAN tenggat lewat: TERLEWAT, sakelar tidak pernah disentuh', terlewat.jadwal?.selesai_cara === 'TERLEWAT'
      && JSON.stringify(await global()) === JSON.stringify(awalGlobal))

    // Dibatalkan sebelum mulai.
    await bekukanDalam(tx, opsi)
    const { hasil: batal } = await bukaBekuDalam(tx, { oleh: 'uji.tk8', alasan: 'Salah kirim, dibatalkan' })
    cek('C16 dibatalkan sebelum batas: DIBATALKAN, sakelar tak tersentuh', batal.selesai_cara === 'DIBATALKAN'
      && JSON.stringify(await global()) === JSON.stringify(awalGlobal))
    await geser({ batas: -1, sampai: 60, tahap: 'SELESAI' })
    cek('C17 jadwal SELESAI tidak berlaku walau batasnya lewat', (await terapkanDalam(tx)).jejak.length === 0 && (await global()).nilai === 'online')

    // Lama di luar batas ditolak oleh jalur tulis sendiri (bukan hanya Zod).
    const kelamaan = await coba(() => bekukanDalam(tx, { ...opsi, lamaJam: 100 }))
    const alasanPendek = await coba(() => bekukanDalam(tx, { ...opsi, alasan: 'pendek' }))
    cek('C18 lama > 72 jam & alasan pendek ditolak 400 tanpa menulis', kelamaan instanceof PembekuanError && kelamaan.status === 400
      && alasanPendek instanceof PembekuanError && alasanPendek.status === 400
      && (await bacaBekuSekarang(tx)).jadwal?.tahap === 'SELESAI')

    // Langkah jatuh tempo yang terselesaikan di dalam tombol panel ikut dipulangkan jejaknya (dicatat SISTEM).
    await setGlobal(awalGlobal)
    await bekukanDalam(tx, opsi)
    await geser({ batas: -1, sampai: 60 })
    const buka = await bukaBekuDalam(tx, { oleh: 'uji.tk8', alasan: 'Selesai sebelum tenggat, dibuka' })
    cek('C19 buka di tengah: peralihan MULAI yang tertunda ikut jejak, lalu DIBUKA & sakelar pulih',
      buka.jejak.length === 1 && buka.jejak[0].startsWith('Penyimpanan dihentikan') && buka.hasil.selesai_cara === 'DIBUKA'
      && JSON.stringify(await global()) === JSON.stringify(awalGlobal), JSON.stringify(buka.jejak))
    await bekukanDalam(tx, opsi)
    await geser({ batas: -61, sampai: -1 })
    const kirimLagi = await bekukanDalam(tx, opsi)
    cek('C19b kirim baru menuntaskan jadwal lama yang tenggatnya lewat + jejaknya ikut',
      kirimLagi.jejak.length === 1 && kirimLagi.hasil.tahap === 'MENUNGGU', JSON.stringify(kirimLagi.jejak))
    await bukaBekuDalam(tx, { oleh: 'uji.tk8', alasan: 'Membersihkan jadwal uji C19b' })
    const pd = kode('lib/security/pembekuan-data.ts')
    cek('C20 tombol panel mencatat jejak yang dipulangkan *Dalam',
      pd.includes('withTransaction(({ tx }) => bekukanDalam(tx, o));\n  await catatSistem(jejak);')
      && pd.includes('withTransaction(({ tx }) => bukaBekuDalam(tx, o));\n  await catatSistem(jejak);'))
  } catch (e) {
    cek('C99 bagian DB berjalan tanpa galat', false, e instanceof Error ? e.message : String(e))
  } finally {
    await c.rollback()
    cek('C19 sesudah ROLLBACK: sakelar & jadwal asli utuh', (await potret()) === asli)
    await c.end()
  }
  const { pool } = await import('../lib/data/db') as unknown as { pool?: { end: () => Promise<void> } }
  await pool?.end?.()
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`)
for (const g of gagal) console.log(`  GAGAL ${g}`)
process.exit(gagal.length ? 1 : 0)
