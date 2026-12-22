#!/usr/bin/env npx tsx
// scripts/test-arsip-folder.mts — arsip lampiran satu folder per catatan di Drive terpusat (Tahap G BBA).
// Konsep: docs/konsep/bba/CONCEPT-bba-penawaran-master.md §5.
// Jalankan: npx tsx --env-file=.env.local scripts/test-arsip-folder.mts
// Bagian B memakai MySQL sungguhan (data "UJIG7", tahun 2060) dan Drive TIRUAN berinduk; semua yang disentuh dikembalikan.
// Tanpa MySQL = GAGAL.
import { readFileSync } from 'node:fs'
import mysql from 'mysql2/promise'
import { namaFolderAman, namaUnik, pemilikDanPintasan, keadaanArsip, type Klaim } from '../lib/shared/arsip-folder'
import { jalurSurat, jalurRencana } from '../lib/data/arsip-folder-bba'
import { idDariFileUrl, jalurUsulan, jalurLkjip } from '../lib/data/arsip-folder-usulan-lkjip'

let lulus = 0
const gagal: string[] = []
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`) }
  else { gagal.push(nama); console.log(`FAIL  ${nama}${ket ? ' — ' + ket : ''}`) }
}
const sumber = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

// ─── A. Aturan murni ─────────────────────────────────────────────────────────
console.log('\nA. Aturan murni')
{
  ok('A1 nama folder aman: / \\ : * ? " < > | jadi "-", spasi dirapikan, kosong = cadangan, dipotong 120',
    namaFolderAman('2026-10-30 610/SPH/GMP-X:2026') === '2026-10-30 610-SPH-GMP-X-2026' && namaFolderAman('  a   b  ') === 'a b'
    && namaFolderAman('') === 'tanpa nama' && namaFolderAman('x'.repeat(300)).length === 120 && namaFolderAman('a*?"<>|b') === 'a-b')
  const u = namaUnik([{ id: 9, kelompok: 'r1', nama: 'S 1' }, { id: 3, kelompok: 'r1', nama: 's 1' }, { id: 5, kelompok: 'r2', nama: 'S 1' }, { id: 7, kelompok: 'r1', nama: 'S 2' }])
  ok('A2 nama kembar sekelompok → " (2)" urut id (yang lama tidak direbut), beda kelompok tidak', u.get(3) === 's 1' && u.get(9) === 'S 1 (2)' && u.get(5) === 'S 1' && u.get(7) === 'S 2')

  const js = jalurSurat([{ id: 2, rekanan: 'PT Global Medik Persada', nomor_surat: '610/SPH', tgl: '2026-10-30' }, { id: 5, rekanan: 'PT. Global  Medik Persada', nomor_surat: '610/SPH', tgl: '2026-10-30' },
    { id: 8, rekanan: 'CV Aneka', nomor_surat: null, tgl: '2027-02-14' }])
  ok('A3 jalur surat: "PT." = "PT" satu folder rekanan (ejaan surat tertua), SETIAP surat subfolder, kembar → (2), tanpa nomor disebut',
    js.get(2)![1].kunci === js.get(5)![1].kunci && js.get(2)![1].nama === 'PT. Global Medik Persada' && js.get(2)![2].nama === '2026-10-30 610-SPH'
    && js.get(5)![2].nama === '2026-10-30 610-SPH (2)' && js.get(8)![2].nama === '2027-02-14 tanpa nomor' && js.get(8)![0].kunci === 'bba:penawaran'
    && js.get(2)![2].kunci === 'bba:penawaran:surat:2', JSON.stringify([...js]))
  const jr = jalurRencana({ id: 12, tahun: 2027, canonical_id: 'BBA-000012', uraian: 'CT Scan' })
  ok('A4 jalur rencana: "Rencana 2027" / "BBA-000012 CT Scan", kunci per id (nama boleh berubah)', jr[0].nama === 'Rencana 2027' && jr[1].nama === 'BBA-000012 CT Scan' && jr[1].kunci === 'bba:rencana:item:12')

  const k = (file_id: string, kunci: string): Klaim => ({ tujuan: 'bba', file_id, nama: file_id, jalur: [{ kunci, nama: kunci }] })
  const m = pemilikDanPintasan([k('f1', 'surat:1'), k('f1', 'rencana:4'), k('f1', 'rencana:4'), k('f1', 'surat:1'), k('f2', 'rencana:4'), { ...k('f3', 'x'), jalur: [] }])
  ok('A5 pemilik = klaim PERTAMA; klaim folder lain = pintasan (sekali); klaim ke folder pemilik/kembar dibuang; jalur kosong diabaikan',
    m.get('f1')!.pemilik.jalur[0].kunci === 'surat:1' && m.get('f1')!.pintasan.length === 1 && m.get('f1')!.pintasan[0].jalur[0].kunci === 'rencana:4'
    && m.get('f2')!.pintasan.length === 0 && !m.has('f3'))
  ok('A6 keadaan arsip dari DB saja: rapi = folder_kunci = folder pemilik; galat menang; belum = menunggu',
    keadaanArsip(k('f', 'a'), { folder_kunci: 'a', rapikan_galat: null }) === 'rapi' && keadaanArsip(k('f', 'a'), { folder_kunci: 'b', rapikan_galat: null }) === 'menunggu'
    && keadaanArsip(k('f', 'a'), { folder_kunci: 'a', rapikan_galat: 'x' }) === 'galat' && keadaanArsip(k('f', 'a'), undefined) === 'menunggu')
}

{
  ok('A7 id berkas usulan hanya dari tautan proxy PRIMA (/api/upload/download?id=…); tautan luar / Drive langsung bukan berkas PRIMA',
    idDariFileUrl('/api/upload/download?id=1AbC_def-GhIjK') === '1AbC_def-GhIjK' && idDariFileUrl('/api/upload/download?x=1&id=1AbC_def-GhIjK&y') === '1AbC_def-GhIjK'
    && idDariFileUrl('https://drive.google.com/file/d/1AbC_def-GhIjK/view') === null && idDariFileUrl('/api/upload/download?id=pendek') === null && idDariFileUrl(null) === null
    && idDariFileUrl('https://jahat.id/api/upload/download?id=1AbC_def-GhIjK') === null)
  const ju = jalurUsulan({ id: 45, tahun: '2027', no_usulan: 'USL-0045', sub_bidang: 'Instalasi Gizi' }), jl = jalurLkjip({ id: 3, tahun: 2026, judul: 'LKJIP RSJD Amino' }, 'arsip')
  ok('A8 jalur Usulan "2027/USL-0045 Instalasi Gizi", tahun kosong = "tanpa tahun"; LKJIP "2026 <judul>/Gambar · Arsip versi"',
    ju[0].nama === '2027' && ju[1].nama === 'USL-0045 Instalasi Gizi' && jalurUsulan({ id: 1, tahun: '', no_usulan: 'X', sub_bidang: 'Y' })[0].nama === 'tanpa tahun'
    && jl[0].nama === '2026 LKJIP RSJD Amino' && jl[1].nama === 'Arsip versi' && jalurLkjip({ id: 3, tahun: 2026, judul: 'x' }, 'gambar')[1].nama === 'Gambar')
}

// ─── C. Statis ───────────────────────────────────────────────────────────────
console.log('\nC. Statis')
{
  const d = sumber('lib/data/arsip-folder.ts')
  ok('C1 satu perapi (kunci NOWAIT) dan hanya di mode folder induk', /FOR UPDATE NOWAIT/.test(d) && d.indexOf("if (!(await folderInduk()).id) return { status: 'belum-diatur' }") > 0)
  ok('C2 tidak pernah menghapus berkas: tak ada files.delete / trash di perapi', !/files\.delete|trashed:\s*true/.test(d + sumber('lib/services/drive.ts').slice(sumber('lib/services/drive.ts').indexOf('Arsip lampiran per folder'))))
  ok('C5 putaran berhenti oleh batas langkah ATAU waktu (cron.ps1 memutus sesudah 120 detik)', /const habis = \(\) => h\.langkah >= batas \|\| Date\.now\(\) - mulai > batasWaktuMs;/.test(d))
  const cron = sumber('app/api/cron/drive-arsip/route.ts')
  ok('C3 cron ber-CRON_SECRET', cron.includes("verifyCronSecret(req.headers.get('authorization'))"))
  const r = sumber('app/api/buku-besar-aset/folder-drive/route.ts')
  ok('C4 tautan folder hanya bagi akun berakses Google (dinilai server), kunci folder dari penyedia yang SAMA', /bolehBukaFolder\(g\.session\.userId\)/.test(r) && /kunciFolderBba\[p\.data\.jenis\]/.test(r))
}

// ─── B. MySQL + Drive tiruan ─────────────────────────────────────────────────
console.log('\nB. MySQL sungguhan + Drive tiruan berinduk')
let c: mysql.Connection | null = null
try {
  c = await mysql.createConnection({ allowPublicKeyRetrieval: true, host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT || 3306), user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE })
} catch (e) { ok(`B0 MySQL bisa dihubungi (${(e as { code?: string }).code ?? e})`, false) }
if (c) {
  const k = c
  const T = 2060
  const CFG = ['drive_root', 'drive_subfolder_otomatis', 'drive_akses_folder']
  const [simpanan] = await k.query('SELECT `key`, value FROM app_config WHERE `key` IN (?)', [CFG]) as [Array<{ key: string; value: string }>, unknown]
  const [[kunciAda]] = await k.query("SELECT COUNT(*) AS n FROM blud_locks WHERE entity = 'drive_arsip' AND key_id = 'rapikan'") as [Array<{ n: number }>, unknown]
  const [folderAwal] = await k.query('SELECT kunci FROM drive_folder_catatan') as [Array<{ kunci: string }>, unknown]
  const ids: Record<string, number> = {}
  const bersih = async () => {
    await k.query("DELETE FROM usulan_items WHERE no_usulan LIKE 'UJIG7%'")
    await k.query("DELETE FROM usulan_headers WHERE no_usulan LIKE 'UJIG7%'")
    await k.query("DELETE FROM lkjip_dokumen WHERE judul LIKE 'UJIG7%'")
    await k.query("DELETE FROM bba_penawaran WHERE rekanan LIKE 'UJIG7%'")
    await k.query("DELETE FROM buku_besar_aset WHERE tahun_anggaran = ? AND uraian LIKE 'UJIG7%'", [T])
    await k.query("DELETE FROM bba_aset WHERE nama_resmi LIKE 'UJIG7%'")
    await k.query("DELETE FROM drive_arsip WHERE file_id LIKE 'UJIG7%'")
    await k.query("DELETE FROM drive_pintasan WHERE file_id LIKE 'UJIG7%'")
    await k.query('DELETE FROM drive_folder_catatan WHERE kunci NOT IN (?)', [folderAwal.length ? folderAwal.map(f => f.kunci) : ['-']])
    await k.query('DELETE FROM app_config WHERE `key` IN (?)', [CFG])
  }
  await bersih()
  for (const kr of ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'GOOGLE_OAUTH_REFRESH_TOKEN']) process.env[kr] = process.env[kr] || 'x'

  // Drive tiruan: berkas/folder dengan nama + SATU induk; tulisan dihitung.
  const drive = new Map<string, { name: string; parent: string; jenis: 'folder' | 'berkas' | 'pintasan'; target?: string }>()
  let urut = 0, tulis = 0, baca = 0
  const tolak403 = new Set<string>()
  const galat = (code: number) => Object.assign(new Error(code === 404 ? 'File not found' : 'Forbidden'), { code })
  const { google } = await import('googleapis')
  const asli = google.drive
  ;(google as unknown as { drive: unknown }).drive = () => ({
    files: {
      list: async (o: { q: string }) => {
        const nama = /name = '(.+?)'/.exec(o.q)?.[1], induk = /'(.+?)' in parents/.exec(o.q)?.[1]
        return { data: { files: [...drive].filter(([, f]) => f.jenis === 'folder' && f.name === nama && f.parent === induk).map(([id, f]) => ({ id, name: f.name })) } }
      },
      create: async (o: { requestBody: { name: string; mimeType?: string; parents?: string[]; shortcutDetails?: { targetId: string } } }) => {
        const id = `UJIG7D${String(++urut).padStart(6, '0')}`
        const jenis = o.requestBody.mimeType === 'application/vnd.google-apps.folder' ? 'folder' : o.requestBody.mimeType === 'application/vnd.google-apps.shortcut' ? 'pintasan' : 'berkas'
        drive.set(id, { name: o.requestBody.name, parent: o.requestBody.parents?.[0] ?? '', jenis, target: o.requestBody.shortcutDetails?.targetId })
        tulis++
        return { data: { id } }
      },
      get: async (o: { fileId: string }) => { baca++; const f = drive.get(o.fileId); if (!f) throw galat(404); return { data: { parents: [f.parent], trashed: false } } },
      update: async (o: { fileId: string; addParents?: string; removeParents?: string; requestBody?: { name?: string } }) => {
        const f = drive.get(o.fileId); if (!f) throw galat(404)
        if (o.addParents && tolak403.has(o.fileId)) throw galat(403)
        if (o.addParents) f.parent = o.addParents
        if (o.requestBody?.name) f.name = o.requestBody.name
        tulis++
        return { data: { id: o.fileId } }
      },
    },
    permissions: { list: async () => ({ data: { permissions: [{ type: 'user', emailAddress: 'Pemilik@Contoh.id' }] } }) },
  })
  const L = await import('../lib/data/arsip-folder')
  const B = await import('../lib/data/buku-besar-aset')
  const Tj = await import('../lib/services/drive-tujuan')
  const [u] = await k.query('SELECT id, email FROM users ORDER BY id LIMIT 1') as [Array<{ id: number; email: string }>, unknown]
  const uid = Number(u[0].id)
  const jalan = (f: string): string[] => { const out: string[] = []; let x = drive.get(f); while (x) { out.unshift(x.name); x = drive.get(x.parent) } return out }
  const folderDari = async (kunci: string) => (((await k.query('SELECT folder_id FROM drive_folder_catatan WHERE kunci = ?', [kunci])) as [Array<{ folder_id: string }>, unknown])[0][0])?.folder_id
  const berkasLama = (id: string, induk: string) => drive.set(id, { name: `${id}.pdf`, parent: induk, jenis: 'berkas' })
  try {
    await Tj.aturFolderInduk('UJIG7INDUK000001')
    drive.set('UJIG7INDUK000001', { name: 'PRIMA', parent: '', jenis: 'folder' })
    const lamaBba = 'UJIG7LAMA0000001'
    drive.set(lamaBba, { name: 'BBA lama', parent: '', jenis: 'folder' })
    // Data: dua surat rekanan sama (ejaan beda), satu rencana bukti + referensi yang MENYALIN lampiran surat, satu aset berfoto, satu berkas hilang.
    const [s1] = await k.query("INSERT INTO bba_penawaran (rekanan, nomor_surat, tgl_surat) VALUES ('UJIG7 PT Satu', '610/SPH', '2060-01-02')") as [{ insertId: number }, unknown]
    const [s2] = await k.query("INSERT INTO bba_penawaran (rekanan, nomor_surat, tgl_surat) VALUES ('UJIG7 PT. Satu', NULL, '2060-02-03')") as [{ insertId: number }, unknown]
    ids.s1 = s1.insertId; ids.s2 = s2.insertId
    await k.query("INSERT INTO bba_penawaran_lampiran (penawaran_id, file_id, nama, urutan) VALUES (?, 'UJIG7F1', 'surat.pdf', 1), (?, 'UJIG7F2', 'brosur.pdf', 2), (?, 'UJIG7F5', 'hilang.pdf', 1)", [ids.s1, ids.s1, ids.s2])
    const r = await B.createAset({ tahun_anggaran: T, uraian: 'UJIG7 CT Scan', sumber_anggaran: 'BLUD', vol: 1, harga: 9 }, uid)
    ids.r = r.id
    await k.query("INSERT INTO bba_lampiran (aset_id, jenis, nama, file_id) VALUES (?, 'BAST', 'bast.pdf', 'UJIG7F3')", [ids.r])
    await k.query("INSERT INTO bba_referensi_harga (aset_id, urutan, file_id) VALUES (?, 1, 'UJIG7F1')", [ids.r])
    const [a] = await k.query("INSERT INTO bba_aset (golongan, kode_barang, register, nama_resmi, kib) VALUES ('B', '1.3.2.05', '000123', 'UJIG7 Laptop', '{}')") as [{ insertId: number }, unknown]
    ids.a = a.insertId
    await k.query("INSERT INTO bba_aset_riwayat (aset_id, jenis, file_id) VALUES (?, 'KONDISI', 'UJIG7F4')", [ids.a])
    for (const f of ['UJIG7F1', 'UJIG7F2', 'UJIG7F3', 'UJIG7F4']) berkasLama(f, lamaBba)

    const h1 = await L.rapikanArsip()
    const fS1 = await folderDari(`bba:penawaran:surat:${ids.s1}`)
    ok('B1 putaran pertama: lampiran surat masuk "04 Buku Besar Aset/Penawaran/<rekanan>/<tgl nomor>"',
      h1.status === 'selesai' && JSON.stringify(jalan('UJIG7F1')) === JSON.stringify(['PRIMA', '04 Buku Besar Aset', 'Penawaran', 'UJIG7 PT Satu', '2060-01-02 610-SPH', 'UJIG7F1.pdf'])
      && drive.get('UJIG7F2')!.parent === fS1, JSON.stringify([h1, jalan('UJIG7F1')]))
    const fS2 = await folderDari(`bba:penawaran:surat:${ids.s2}`)
    ok('B2 surat kedua rekanan yang sama (ejaan "PT." beda) = folder rekanan yang SAMA, subfolder sendiri "tanpa nomor"',
      drive.get(fS2!)!.parent === drive.get(fS1!)!.parent && drive.get(fS2!)!.name === '2060-02-03 tanpa nomor')
    const fR = await folderDari(`bba:rencana:item:${ids.r}`)
    const pint = [...drive].filter(([, f]) => f.jenis === 'pintasan' && f.target === 'UJIG7F1')
    ok('B3 rencana: bukti BAST pindah ke "Rencana 2060/<kode> CT Scan"; lampiran surat yang disalin ke referensi = PINTASAN di folder rencana (asli tetap di surat)',
      drive.get('UJIG7F3')!.parent === fR && JSON.stringify(jalan('UJIG7F3').slice(1, 3)) === '["04 Buku Besar Aset","Rencana 2060"]'
      && pint.length === 1 && pint[0][1].parent === fR && drive.get('UJIG7F1')!.parent === fS1)
    ok('B4 aset: foto riwayat ke "Buku Aset/B Peralatan & Mesin/<kode register nama>"',
      JSON.stringify(jalan('UJIG7F4').slice(2, 5)) === JSON.stringify(['Buku Aset', 'B Peralatan & Mesin', '1.3.2.05 000123 UJIG7 Laptop']))
    const [[g5]] = await k.query("SELECT rapikan_galat FROM drive_arsip WHERE file_id = 'UJIG7F5'") as [Array<{ rapikan_galat: string }>, unknown]
    ok('B5 berkas yang hilang di Drive (404) dicatat tanpa menghentikan putaran; berkas lama tanpa manifest dicatat dulu', /404/.test(g5?.rapikan_galat ?? '') && h1.status === 'selesai' && h1.galat.length === 1)

    tulis = 0; baca = 0
    const h2 = await L.rapikanArsip()
    ok('B6 putaran kedua: NOL panggilan Drive — tulis maupun baca (yang sudah di tempatnya tidak ditanyakan ulang); berkas bergalat tidak dicoba ulang',
      h2.status === 'selesai' && h2.langkah === 0 && tulis === 0 && baca === 0 && h2.galat.length === 0, JSON.stringify([h2, tulis, baca]))

    const st = await L.statusArsip()
    ok('B7 status Admin Panel dari DB: 4 rapi, 1 gagal (berkas hilang)', st.rapi >= 4 && st.galat >= 1 && st.contohGalat.some(x => /404/.test(x)), JSON.stringify(st))

    // Nama rekanan surat pertama diganti → folder surat PINDAH ke folder rekanan baru; berkasnya tidak disentuh.
    await k.query("UPDATE bba_penawaran SET rekanan = 'UJIG7 CV Dua' WHERE id = ?", [ids.s1])
    await k.query("UPDATE buku_besar_aset SET uraian = 'UJIG7 CT Scan 128 slice' WHERE id = ?", [ids.r])
    tulis = 0
    const h3 = await L.rapikanArsip()
    ok('B8 rekanan diganti: folder surat pindah ke folder rekanan baru (berkas ikut di dalamnya, tidak dipindah satu-satu); folder rekanan lama dibiarkan',
      drive.get(fS1!)!.parent === await folderDari('bba:penawaran:rekanan:ujig7cvdua') && h3.status === 'selesai' && h3.dipindah === 0 && drive.get('UJIG7F1')!.parent === fS1
      && !!(await folderDari('bba:penawaran:rekanan:ujig7ptsatu')), JSON.stringify(h3))
    ok('B9 uraian rencana diganti → folder rencana diganti NAMA (bukan folder kembar)', drive.get(fR!)!.name === `${r.canonical_id} UJIG7 CT Scan 128 slice` && (await folderDari(`bba:rencana:item:${ids.r}`)) === fR)

    // Batas langkah per putaran: berkas lama ikut bertahap.
    await k.query("INSERT INTO bba_lampiran (aset_id, jenis, nama, file_id) VALUES (?, 'FOTO', 'a.jpg', 'UJIG7F6'), (?, 'FOTO', 'b.jpg', 'UJIG7F7'), (?, 'FOTO', 'c.jpg', 'UJIG7F8')", [ids.r, ids.r, ids.r])
    for (const f of ['UJIG7F6', 'UJIG7F7', 'UJIG7F8']) berkasLama(f, lamaBba)
    const h4 = await L.rapikanArsip(2)
    ok('B10 batas langkah: 2 tulisan lalu berhenti (sisa = true); putaran berikutnya melanjutkan',
      h4.status === 'selesai' && h4.langkah === 2 && h4.sisa && [...['UJIG7F6', 'UJIG7F7', 'UJIG7F8']].filter(f => drive.get(f)!.parent === fR).length === 2)
    await L.rapikanArsip()
    ok('B11 putaran lanjutan menyelesaikan sisanya', ['UJIG7F6', 'UJIG7F7', 'UJIG7F8'].every(f => drive.get(f)!.parent === fR))

    // Token tidak boleh melepas berkas dari folder buatan tangan (403) → pintasan di folder catatan, dicatat.
    await k.query("INSERT INTO bba_lampiran (aset_id, jenis, nama, file_id) VALUES (?, 'FOTO', 'd.jpg', 'UJIG7F9')", [ids.r])
    berkasLama('UJIG7F9', lamaBba); tolak403.add('UJIG7F9')
    await L.rapikanArsip()
    const [[g9]] = await k.query("SELECT rapikan_galat FROM drive_arsip WHERE file_id = 'UJIG7F9'") as [Array<{ rapikan_galat: string }>, unknown]
    ok('B12 403 saat dipindah → pintasan di folder catatan + dicatat; asli tetap di tempatnya', drive.get('UJIG7F9')!.parent === lamaBba
      && [...drive.values()].some(f => f.jenis === 'pintasan' && f.target === 'UJIG7F9' && f.parent === fR) && /403/.test(g9?.rapikan_galat ?? ''))

    // Folder catatan dihapus orang di Drive → dibuat ulang saat perlu diubah.
    drive.delete(fR!)
    await k.query("UPDATE buku_besar_aset SET uraian = 'UJIG7 CT Scan baru' WHERE id = ?", [ids.r])
    await k.query("INSERT INTO bba_lampiran (aset_id, jenis, nama, file_id) VALUES (?, 'FOTO', 'e.jpg', 'UJIG7F10')", [ids.r])
    berkasLama('UJIG7F10', lamaBba)
    const h6 = await L.rapikanArsip()
    const fR2 = await folderDari(`bba:rencana:item:${ids.r}`)
    ok('B13 folder catatan yang dihapus di Drive dibuat ulang (bukan semua berkasnya jadi gagal)', h6.status === 'selesai' && !!fR2 && fR2 !== fR && drive.get('UJIG7F10')!.parent === fR2, JSON.stringify(h6))

    // Tahap H: Usulan & LKJIP.
    const [hu] = await k.query("INSERT INTO usulan_headers (no_usulan, pengusul, sub_bidang, tahun_anggaran) VALUES ('UJIG7-USL-1', 'uji', 'Instalasi Gizi', '2060')") as [{ insertId: number }, unknown]
    await k.query("INSERT INTO usulan_items (usulan_id, no_usulan, no_item, sub_bidang, pengusul, nama_barang, file_url) VALUES (?, 'UJIG7-USL-1', 1, 'Instalasi Gizi', 'uji', 'Kompor', '/api/upload/download?id=UJIG7U1abcdef'), (?, 'UJIG7-USL-1', 2, 'Instalasi Gizi', 'uji', 'Panci', 'https://toko.id/panci')", [hu.insertId, hu.insertId])
    const [dk] = await k.query("INSERT INTO lkjip_dokumen (tahun, judul) VALUES (2060, 'UJIG7 LKJIP')") as [{ insertId: number }, unknown]
    const [sk] = await k.query("INSERT INTO lkjip_section (dokumen_id, judul) VALUES (?, 'BAB I')", [dk.insertId]) as [{ insertId: number }, unknown]
    await k.query("INSERT INTO lkjip_block (section_id, tipe, payload) VALUES (?, 'GAMBAR', ?), (?, 'GRAFIK', ?), (?, 'NARASI', ?)",
      [sk.insertId, JSON.stringify({ fileId: 'UJIG7L1abcdef', tambahan: [{ fileId: 'UJIG7L2abcdef' }] }), sk.insertId, JSON.stringify({ imageFileId: 'UJIG7L3abcdef' }), sk.insertId, JSON.stringify({ html: '<p>x</p>' })])
    await k.query("INSERT INTO lkjip_versi (dokumen_id, versi_no, snapshot, drive_file_id, pdf_file_id) VALUES (?, 1, '{}', 'UJIG7L4abcdef', 'UJIG7L5abcdef')", [dk.insertId])
    for (const f of ['UJIG7U1abcdef', 'UJIG7L1abcdef', 'UJIG7L2abcdef', 'UJIG7L3abcdef', 'UJIG7L4abcdef', 'UJIG7L5abcdef']) berkasLama(f, lamaBba)
    await L.rapikanArsip()
    ok('B16 Usulan: lampiran item ke "05 Lampiran Usulan/2060/<no> <sub bidang>"; tautan toko luar tidak disentuh',
      JSON.stringify(jalan('UJIG7U1abcdef').slice(1, 4)) === JSON.stringify(['05 Lampiran Usulan', '2060', 'UJIG7-USL-1 Instalasi Gizi']), JSON.stringify(jalan('UJIG7U1abcdef')))
    ok('B17 LKJIP: gambar (termasuk gambar TAMBAHAN) & grafik ke "02 LKJIP/2060 UJIG7 LKJIP/Gambar"; arsip Word & PDF versi ke ".../Arsip versi"',
      ['UJIG7L1abcdef', 'UJIG7L2abcdef', 'UJIG7L3abcdef'].every(f => JSON.stringify(jalan(f).slice(1, 4)) === JSON.stringify(['02 LKJIP', '2060 UJIG7 LKJIP', 'Gambar']))
      && ['UJIG7L4abcdef', 'UJIG7L5abcdef'].every(f => JSON.stringify(jalan(f).slice(1, 4)) === JSON.stringify(['02 LKJIP', '2060 UJIG7 LKJIP', 'Arsip versi'])),
      JSON.stringify(['UJIG7L1abcdef', 'UJIG7L4abcdef'].map(jalan)))
    const [[tj]] = await k.query("SELECT GROUP_CONCAT(DISTINCT tujuan ORDER BY tujuan) AS t FROM drive_arsip WHERE file_id IN ('UJIG7L1abcdef', 'UJIG7L4abcdef', 'UJIG7U1abcdef')") as [Array<{ t: string }>, unknown]
    ok('B18 berkas lama tanpa manifest dicatat dengan tujuan modulnya (lkjip, lkjip_arsip, usulan)', tj.t === 'lkjip,lkjip_arsip,usulan', tj.t)

    await L.segarkanAksesFolder()
    await k.query('UPDATE users SET email = ? WHERE id = ?', ['pemilik@contoh.id', uid]).catch(() => null)
    const boleh = await L.bolehBukaFolder(uid)
    await k.query('UPDATE users SET email = ? WHERE id = ?', [u[0].email, uid])
    const tidak = await L.bolehBukaFolder(uid)
    ok('B14 "Buka folder Drive" hanya bagi surel yang punya akses Google ke folder arsip (huruf besar/kecil sama)', boleh && (u[0].email.toLowerCase() === 'pemilik@contoh.id' || !tidak))
  } finally {
    ;(google as unknown as { drive: unknown }).drive = asli
    await bersih()
    for (const s of simpanan) await k.query('INSERT INTO app_config (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)', [s.key, s.value])
    if (Number(kunciAda.n) === 0) await k.query("DELETE FROM blud_locks WHERE entity = 'drive_arsip' AND key_id = 'rapikan'") // L92: kunci uji ini saja
    const [[x]] = await k.query("SELECT COUNT(*) AS n FROM drive_arsip WHERE file_id LIKE 'UJIG7%'") as [Array<{ n: number }>, unknown]
    ok('B15 kotak pasir bersih', Number(x.n) === 0)
    await k.end()
  }
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`)
if (gagal.length) { console.log(gagal.map(g => `  - ${g}`).join('\n')); process.exit(1) }
process.exit(0)
