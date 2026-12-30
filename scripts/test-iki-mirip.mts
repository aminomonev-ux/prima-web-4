#!/usr/bin/env npx tsx
// scripts/test-iki-mirip.mts — uji calon "Mirip" cek IKI vs Renaksi dengan penguat PJ.
// Jalankan: npx tsx scripts/test-iki-mirip.mts
import { readFileSync, existsSync } from 'node:fs'
import { normalTeksIki, cariMirip } from '../lib/iki/similaritas'
import { pasangkanSemua, type DokCek, type KartuCek } from '../lib/iki/pasangkan-renaksi'
import type { RenaksiImportRow } from '../app/(dashboard)/iki/_lib/types'

let lulus = 0
const gagal: string[] = []
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`) }
  else { gagal.push(nama); console.log(`FAIL  ${nama}${ket ? ' — ' + ket : ''}`) }
}

const ra = (id: number, o: Partial<RenaksiImportRow> = {}): RenaksiImportRow => ({
  renaksi_id: id, induk_indikator_id: null, level: 'sub-kegiatan', sasaran_induk: '',
  rhk: `RHK ${id}`, nama: `Nama ${id}`, parent: '', indikator: `Indikator ${id}`,
  jenis: 'Akumulatif', target_tahunan: '10', target_tw: ['2', '3', '2', '3'], ...o,
})

const kartu = (indeks: number, o: Partial<KartuCek> = {}): KartuCek => ({
  indeks, kode: `K${indeks + 1}`, no_urut: indeks + 1, baris_tabel: null, rhk_intervensi: '',
  rhk: '', indikator: '', cara: 'Akumulatif', target_tahunan: '10', tw: ['2', '3', '2', '3'],
  renaksi_id: null, punya: { cara: true, target: true, tw: true }, ...o,
})

const dok = (id: number, o: Partial<DokCek> = {}): DokCek => ({
  id, tahun: '2027', varian: 'STANDAR', status: 'DRAFT', pucuk: true, kedalaman: 0,
  induk_id: null, customLengkap: true, kartu: [], ...o,
})

console.log('A. Normalisasi teks')
ok('A1 NDR (Net Death Rate) = Net Death Rate (NDR) setelah normalisasi',
  normalTeksIki('*** 1. NDR (Net Death Rate)') === normalTeksIki('2) Net Death Rate (NDR)'),
  JSON.stringify([normalTeksIki('*** 1. NDR (Net Death Rate)'), normalTeksIki('2) Net Death Rate (NDR)')]))
ok('A2 penanda matriks, nomor urut, tanda baca, huruf besar & spasi berlebih hilang',
  normalTeksIki('  ***(3)  Jumlah   Laporan, Keuangan!! ') === 'jumlah keuangan laporan',
  JSON.stringify(normalTeksIki('  ***(3)  Jumlah   Laporan, Keuangan!! ')))
ok('A3 urutan kata diabaikan',
  normalTeksIki('Indeks Kepuasan Masyarakat (IKM)') === normalTeksIki('IKM (Indeks Kepuasan Masyarakat)'))

console.log('B. Calon Mirip murni')
const ROWS: RenaksiImportRow[] = [
  ra(1, { rhk: 'Meningkatnya mutu pelayanan', indikator: 'Net Death Rate (NDR)' }),
  ra(2, { rhk: 'Meningkatnya kepuasan masyarakat', indikator: 'Indeks Kepuasan Masyarakat (IKM)' }),
  ra(3, { rhk: 'Meningkatnya pengelolaan keuangan', indikator: 'Jumlah laporan keuangan tepat waktu' }),
]
{
  const ndr = cariMirip({ rhk: 'Meningkatnya mutu pelayanan', indikator: 'NDR (Net Death Rate)' }, ROWS)
  const kandidat = ndr.find(m => m.renaksi_id === 1)
  ok('B1 contoh NDR mendapat calon mirip dengan skor lewat ambang',
    !!kandidat && kandidat.skor >= 0.55 && kandidat.alasan.some(a => /^teks mirip \d+%$/.test(a)),
    JSON.stringify(ndr))
  ok('B2 baris yang sama sekali beda tidak muncul', !ndr.some(m => m.renaksi_id === 3), JSON.stringify(ndr))
  const ikm = cariMirip({ rhk: 'Meningkatnya kepuasan masyarakat', indikator: 'IKM (Indeks Kepuasan Masyarakat)' }, ROWS)
  ok('B3 contoh IKM mendapat calon mirip', ikm.some(m => m.renaksi_id === 2 && m.skor >= 0.55), JSON.stringify(ikm))
  const satu = cariMirip({ rhk: 'Meningkatnya mutu pelayanan', indikator: 'NDR (Net Death Rate)' }, ROWS, { batas: 1 })
  ok('B4 batas jumlah calon dihormati', satu.length <= 1)
  const beda = cariMirip({ rhk: 'Pengadaan alat kesehatan', indikator: 'Jumlah alat kesehatan terdistribusi' }, ROWS, { ambang: 0.9 })
  ok('B5 ambang tinggi tidak memunculkan yang tidak mirip', beda.length === 0, JSON.stringify(beda))
}

console.log('C. Penguat PJ')
{
  const rowsPj: RenaksiImportRow[] = [
    ra(10, { rhk: 'Meningkatnya mutu pelayanan kesehatan', indikator: 'Net Death Rate (NDR)', pj_id: 1, pj_nama: 'Budi', unit_pj: 'Kabag Umum' }),
    ra(11, { rhk: 'Meningkatnya mutu pelayanan kesehatan', indikator: 'Net Death Rate (NDR)', pj_id: 2, pj_nama: 'Ani', unit_pj: 'Kabag Lain' }),
  ]
  const kartuUji = { rhk: 'Meningkatnya mutu pelayanan', indikator: 'Net Death Rate' }
  const tanpa = cariMirip(kartuUji, rowsPj)
  const dengan = cariMirip(kartuUji, rowsPj, { penguat: { pj_id: 2, unit_kerja: 'Kabag Lain' } })
  const awal11 = tanpa.find(m => m.renaksi_id === 11)!
  const akhir11 = dengan.find(m => m.renaksi_id === 11)!
  ok('C1 penguat PJ menaikkan skor & alasan menyebut PJ sama',
    dengan[0].renaksi_id === 11 && akhir11.skor > awal11.skor
    && akhir11.alasan.some(a => /PJ sama: Ani/.test(a)), JSON.stringify(dengan))
  const unitSaja = cariMirip(kartuUji, rowsPj, { penguat: { pj_id: null, unit_kerja: 'Kabag Umum' } })
  const k10 = unitSaja.find(m => m.renaksi_id === 10)!
  ok('C2 satu rantai unit diakui sebagai penguat',
    unitSaja[0].renaksi_id === 10 && k10.skor > tanpa.find(m => m.renaksi_id === 10)!.skor
    && k10.alasan.some(a => /satu rantai unit: Kabag Umum/.test(a)), JSON.stringify(unitSaja))
  ok('C3 calon dari unit lain tidak dihilangkan', dengan.some(m => m.renaksi_id === 10))
  ok('C4 field pj ikut di hasil calon', k10.pj_id === 1 && k10.unit_pj === 'Kabag Umum')
}

console.log('D. Pasangkan tidak mengubah status/pemilik karena Mirip')
{
  const d = dok(1, { kartu: [kartu(0, {
    rhk: 'Meningkatnya mutu pelayanan', indikator: 'NDR (Net Death Rate)',
  })] })
  const h = pasangkanSemua([d], ROWS)
  const p = h.pasangan.get(1)![0]
  ok('D1 kartu tanpa pasangan persis tetap tidak_ketemu & tidak punya pemilik',
    p.status === 'tidak_ketemu' && p.renaksi_id === null && !h.pemakaian.pemilik.has(1)
    && !h.pemakaian.pemilik.has(2), JSON.stringify([p.status, p.renaksi_id]))
  ok('D2 kartu menampilkan calon mirip tanpa menautkannya',
    (p.mirip ?? []).some(m => m.renaksi_id === 1), JSON.stringify(p.mirip))
  const dPersis = dok(2, { kartu: [kartu(0, {
    rhk: 'Meningkatnya mutu pelayanan', indikator: 'Net Death Rate (NDR)',
  })] })
  const h2 = pasangkanSemua([dPersis], ROWS)
  const p2 = h2.pasangan.get(2)![0]
  ok('D3 pasangan persis tetap mengikuti aturan lama (tidak berubah oleh fitur mirip)',
    p2.status === 'belum_tertaut' && p2.renaksi_id === 1 && (p2.mirip ?? []).length === 0, JSON.stringify([p2.status, p2.renaksi_id, p2.mirip]))
}

console.log('E. Sambungan data & UI (statis)')
{
  const baca = (f: string) => existsSync(new URL(`../${f}`, import.meta.url))
    ? readFileSync(new URL(`../${f}`, import.meta.url), 'utf8') : ''
  const data = baca('lib/data/iki-renaksi.ts')
  ok('E1 bacaRenaksiUntukIki membaca pj_id dan left join renaksi_pj',
    data.includes('pj_id') && /LEFT JOIN\s+renaksi_pj/.test(data) && data.includes('pj_nama'))
  const pasang = baca('lib/iki/pasangkan-renaksi.ts')
  ok('E2 pasangkan-renaksi mengisi mirip untuk kartu tanpa pemilik',
    pasang.includes('cariMirip') && /mirip/.test(pasang))
  const picker = baca('app/(dashboard)/iki/_components/PilihBarisRenaksi.tsx')
  ok('E3 pemilih baris menerima mirip, menaruh di atas dengan label Mirip, tetap memakai calon',
    picker.includes('mirip') && picker.includes('Mirip') && picker.includes('kartu.calon.includes(r.renaksi_id)'))
  const lap = baca('app/(dashboard)/iki/_components/CekRenaksiLaporan.tsx')
  const per = baca('app/(dashboard)/iki/_components/CekRenaksiPerDokumen.tsx')
  ok('E4 kedua tampilan menampilkan bagian Mirip', lap.includes('mirip') && per.includes('mirip'))
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`)
if (gagal.length) { console.log(gagal.map(g => '  - ' + g).join('\n')); process.exit(1) }
