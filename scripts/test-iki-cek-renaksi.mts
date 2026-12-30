#!/usr/bin/env npx tsx
// scripts/test-iki-cek-renaksi.mts — uji modul murni cek IKI vs Renaksi (rencana Task 1+).
// Jalankan: npx tsx scripts/test-iki-cek-renaksi.mts
import {
  kunciBarisRenaksi, bandingKartu, bandingIsiKartu, pasangkanSemua, petaPemakaianBaris,
  sahPilihanManual, sahSemuaPilihanManual, kartuCekDariRhk, kartuCekDariTabel, pucukCekCustom,
  type DokCek, type KartuCek,
} from '../lib/iki/pasangkan-renaksi'
import { readFileSync } from 'node:fs'
import mysql from 'mysql2/promise'
import type { PetaPeran, BentukBerperan } from '../lib/iki/peran'
import type { TabelCell } from '../lib/lkjip/tabel'
import { susunLaporanCek, terapkanStandar, terapkanCustom, contohSelisihTerap, type LaporanCek } from '../lib/iki/cek-renaksi'
import { samakanBarisTabel, tautkanBarisTabel, itemDariTabel, isiDariImpor } from '../lib/iki/peran'
import { bacaTabelCustom, bentukTemplat, tabelSeperti, type TabelCustom } from '../lib/iki/custom'
import { normalizeCell, sisipBarisSel, hapusBarisSel } from '../lib/lkjip/tabel'
import { buatCellSchema } from '../lib/lkjip/schemas'
import type { IkiRhk, RenaksiImportRow } from '../app/(dashboard)/iki/_lib/types'

try {
  for (const b of readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split(/\r?\n/)) {
    const t = b.trim(); const i = t.indexOf('=')
    if (!t || t.startsWith('#') || i < 0) continue
    const k = t.slice(0, i).trim()
    if (process.env[k] === undefined) process.env[k] = t.slice(i + 1).trim().replace(/^["']|["']$/g, '')
  }
} catch { /* tanpa .env.local: bagian DB dilewati */ }

let lulus = 0
const gagal: string[] = []
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`) }
  else { gagal.push(nama); console.log(`FAIL  ${nama}${ket ? ' — ' + ket : ''}`) }
}

const ra = (id: number, level: RenaksiImportRow['level'], o: Partial<RenaksiImportRow> = {}): RenaksiImportRow => ({
  renaksi_id: id, induk_indikator_id: null, level, sasaran_induk: '', rhk: `RHK ${id}`, nama: `Nama ${id}`,
  parent: '', indikator: `Indikator ${id}`, jenis: 'Akumulatif', target_tahunan: '10',
  target_tw: ['2', '3', '2', '3'], ...o,
})

const kartu = (indeks: number, o: Partial<KartuCek> = {}): KartuCek => ({
  indeks, kode: `K${indeks + 1}`, no_urut: indeks + 1, baris_tabel: null, rhk_intervensi: '',
  rhk: '', indikator: '', cara: 'Akumulatif', target_tahunan: '10', tw: ['2', '3', '2', '3'],
  renaksi_id: null, punya: { cara: true, target: true, tw: true }, ...o,
})

const dok = (id: number, o: Partial<DokCek> = {}): DokCek => ({
  id, tahun: '2027', varian: 'STANDAR', status: 'DRAFT', pucuk: false, kedalaman: 1,
  induk_id: null, customLengkap: true, kartu: [], ...o,
})

const rhkIki = (noUrut: number, o: Partial<IkiRhk> = {}): IkiRhk => ({
  no_urut: noUrut, rhk_intervensi: 'Atasan', rhk: 'RHK lama', aspek_a: 'Kuantitatif', aspek_b: 'Akumulatif',
  aspek_c: 'Utama', indikator: 'Indikator lama', target_tahunan: '1', formulasi: 'formula',
  ekspektasi: 'ekspektasi', renaksi_id: null, atasan_rhk_id: 7,
  triwulan: [1, 2, 3, 4].map(q => ({ triwulan: q as 1 | 2 | 3 | 4, target_tw: '1', uraian: `uraian ${q}`, target_aksi: 'aksi' })),
  ...o,
})

const R_SAS = ra(10, 'sasaran', { rhk: 'Sasaran Mutu', nama: 'Sasaran Mutu', indikator: 'Indikator Sasaran', parent: 'Tujuan Utama' })
const R_PROG = ra(20, 'program', {
  induk_indikator_id: 10, rhk: 'Meningkatnya mutu layanan', nama: 'Program Mutu',
  indikator: 'Persentase kepatuhan SPM', parent: 'Sasaran Mutu', sasaran_induk: 'Sasaran Mutu',
})
const R_PROG2 = ra(21, 'program', {
  induk_indikator_id: 10, rhk: 'Meningkatnya tata kelola', nama: 'Program Tata Kelola',
  indikator: 'Nilai SAKIP', parent: 'Sasaran Mutu', sasaran_induk: 'Sasaran Mutu',
})
const R_KEG = ra(30, 'kegiatan', {
  induk_indikator_id: 20, rhk: 'Meningkatnya pelayanan rujukan', nama: 'Kegiatan Rujukan',
  indikator: 'Persentase rujukan ditindaklanjuti', parent: 'Program Mutu',
})
const R_SUB1 = ra(40, 'sub-kegiatan', {
  induk_indikator_id: 30, rhk: 'Meningkatnya pelayanan gawat darurat', nama: 'Sub Gawat Darurat',
  indikator: 'Persentase pasien gawat darurat', parent: 'Kegiatan Rujukan',
})
const R_SUB2 = ra(50, 'sub-kegiatan', {
  induk_indikator_id: 30, rhk: 'Meningkatnya pelayanan hemodialisis', nama: 'Sub Hemodialisis',
  indikator: 'Jumlah tindakan hemodialisis', parent: 'Kegiatan Rujukan',
})
const R_DUP1 = ra(60, 'sub-kegiatan', {
  induk_indikator_id: 30, rhk: 'Meningkatnya pelayanan gizi', nama: 'Sub Gizi A',
  indikator: 'Jumlah pasien gizi', parent: 'Kegiatan Rujukan',
})
const R_DUP2 = ra(61, 'sub-kegiatan', {
  induk_indikator_id: 30, rhk: 'Meningkatnya pelayanan gizi', nama: 'Sub Gizi B',
  indikator: 'Jumlah pasien gizi', parent: 'Kegiatan Rujukan',
})
const RENAKSI = [R_SAS, R_PROG, R_PROG2, R_KEG, R_SUB1, R_SUB2, R_DUP1, R_DUP2]

const direktur = dok(1, {
  pucuk: true, varian: 'DIREKTUR', kedalaman: 0, kartu: [
    kartu(0, { kode: 'K1', rhk: 'Meningkatnya mutu layanan', indikator: 'Persentase kepatuhan SPM' }),
    kartu(1, { kode: 'K2', rhk: 'Meningkatnya pelayanan rujukan', indikator: 'Persentase rujukan ditindaklanjuti' }),
  ],
})
const wadir = dok(2, {
  kedalaman: 1, induk_id: 1, kartu: [
    kartu(0, {
      kode: 'K1', rhk_intervensi: 'Meningkatnya mutu layanan',
      rhk: 'Meningkatnya pelayanan rujukan', indikator: 'Persentase rujukan ditindaklanjuti',
    }),
  ],
})

console.log('A. Pemasangan bertingkat, pemilik baris, pilihan manual')
{
  const h = pasangkanSemua([direktur, wadir], RENAKSI)
  const pDir = h.pasangan.get(1)!
  const pWad = h.pasangan.get(2)!

  ok('A1 pucuk memasangkan pasangan tunggal (program), turunan milik bawahan tidak diambil',
    pDir[0].status === 'belum_tertaut' && pDir[0].renaksi_id === 20 && pDir[1].status === 'tidak_ketemu' && pDir[1].renaksi_id === null,
    JSON.stringify(pDir.map(p => [p.status, p.renaksi_id])))
  ok('A11 pemilik non-pucuk menyingkirkan baris + turunannya dari calon pucuk',
    !pDir[1].calon.includes(30) && !pDir[1].calon.includes(40)
    && h.pemakaian.pemilik.get(30)?.dokumen_id === 2 && h.pemakaian.pemilik.get(20)?.dokumen_id === 1,
    JSON.stringify([...h.pemakaian.pemilik.entries()]))
  ok('A2 atasan menengah: calon turunan baris induk, baris induk sendiri ditolak',
    pWad[0].renaksi_id === 30 && !pWad[0].calon.includes(20) && pWad[0].calon.includes(30)
    && pWad[0].calon.includes(40) && pWad[0].calon.includes(50),
    JSON.stringify(pWad[0]))
}

{
  const kabid = dok(3, {
    kedalaman: 2, induk_id: 2, kartu: [
      kartu(0, {
        kode: 'K1', rhk_intervensi: 'Meningkatnya pelayanan rujukan',
        rhk: 'Meningkatnya pelayanan rujukan', indikator: 'Persentase rujukan ditindaklanjuti',
      }),
    ],
  })
  const h = pasangkanSemua([direktur, wadir, kabid], RENAKSI)
  const p = h.pasangan.get(3)![0]
  ok('A3 baris induk sendiri tidak dipakai sebagai pasangan kartu bawahan',
    p.renaksi_id !== 30 && p.status === 'tidak_ketemu' && !p.calon.includes(30) && p.calon.includes(40),
    JSON.stringify(p))
}

{
  const lepas = dok(4, {
    kedalaman: 2, induk_id: 99, kartu: [
      kartu(0, {
        kode: 'K1', rhk_intervensi: 'Meningkatnya pelayanan rujukan',
        rhk: 'Meningkatnya pelayanan gawat darurat', indikator: 'Persentase pasien gawat darurat',
      }),
    ],
  })
  const h = pasangkanSemua([lepas], RENAKSI)
  const p = h.pasangan.get(4)![0]
  ok('A4 induk tak ada/belum tertaut → tingkat_belum_pasti, kalau manual calon tetap tersaring',
    p.status === 'tingkat_belum_pasti' && p.renaksi_id === null && p.calon.includes(40) && !p.calon.includes(30),
    JSON.stringify(p))
}

{
  const ambigu = dok(5, {
    kedalaman: 2, induk_id: 2, kartu: [
      kartu(0, { kode: 'K1', rhk_intervensi: 'Meningkatnya pelayanan rujukan', rhk: 'Meningkatnya pelayanan gizi', indikator: 'Jumlah pasien gizi' }),
      kartu(1, { kode: 'K2', rhk_intervensi: 'Meningkatnya pelayanan rujukan', rhk: 'Meningkatnya pelayanan yang tidak ada', indikator: 'Tidak ada' }),
      kartu(2, { kode: 'K3', rhk_intervensi: 'Meningkatnya pelayanan rujukan', rhk: 'Meningkatnya pelayanan gizii', indikator: 'Jumlah pasien gizi' }),
    ],
  })
  const h = pasangkanSemua([direktur, wadir, ambigu], RENAKSI)
  const p = h.pasangan.get(5)!
  ok('A5 kembar → ambigu, nol → tidak_ketemu, kemiripan tidak pernah menautkan',
    p[0].status === 'ambigu' && p[0].renaksi_id === null
    && p[1].status === 'tidak_ketemu' && p[1].renaksi_id === null
    && p[2].status === 'tidak_ketemu' && p[2].renaksi_id === null,
    JSON.stringify(p.map(x => [x.status, x.renaksi_id])))
}

{
  const induk = dok(2, {
    kedalaman: 1, pucuk: false, kartu: [
      kartu(0, {
        kode: 'K1', rhk_intervensi: 'Meningkatnya mutu layanan', renaksi_id: 30,
        rhk: 'Meningkatnya pelayanan rujukan', indikator: 'Persentase rujukan ditindaklanjuti',
      }),
    ],
  })
  const dobel = dok(6, {
    kedalaman: 2, induk_id: 2, kartu: [
      kartu(0, { kode: 'K1', rhk_intervensi: 'Meningkatnya pelayanan rujukan', rhk: 'Meningkatnya pelayanan gawat darurat', indikator: 'Persentase pasien gawat darurat' }),
      kartu(1, { kode: 'K2', rhk_intervensi: 'Meningkatnya pelayanan rujukan', rhk: 'Meningkatnya pelayanan gawat darurat', indikator: 'Persentase pasien gawat darurat' }),
    ],
  })
  const h = pasangkanSemua([induk, dobel], RENAKSI)
  const p = h.pasangan.get(6)!
  ok('A6 dua kartu dokumen sama yang cocok baris sama → keduanya ambigu, baris tidak dimiliki',
    p[0].status === 'ambigu' && p[1].status === 'ambigu'
    && p[0].renaksi_id === null && p[1].renaksi_id === null
    && !h.pemakaian.pemilik.has(40),
    JSON.stringify(p.map(x => [x.status, x.renaksi_id])))
}

{
  const tertaut = dok(7, {
    kedalaman: 2, induk_id: 2, kartu: [
      kartu(0, {
        kode: 'K1', rhk_intervensi: 'Meningkatnya pelayanan rujukan', renaksi_id: 40,
        rhk: 'Meningkatnya pelayanan gawat darurat', indikator: 'Persentase pasien gawat darurat',
        target_tahunan: '99',
      }),
      kartu(1, {
        kode: 'K2', rhk_intervensi: 'Meningkatnya pelayanan rujukan', renaksi_id: 999,
        rhk: 'Meningkatnya pelayanan gawat darurat', indikator: 'Persentase pasien gawat darurat',
      }),
    ],
  })
  const h = pasangkanSemua([wadir, tertaut], RENAKSI)
  const p = h.pasangan.get(7)!
  ok('A7 kartu tertaut: beda dihitung; id hilang → tidak_ketemu dan baris lama bukan pemilik',
    p[0].status === 'beda' && p[0].renaksi_id === 40 && p[0].kolom.some(b => b.label === 'Target tahunan' && b.beda)
    && p[1].status === 'tidak_ketemu' && p[1].renaksi_id === null,
    JSON.stringify(p.map(x => [x.status, x.renaksi_id])))
}

{
  const terikat = dok(8, {
    kedalaman: 2, induk_id: 2, kartu: [
      kartu(0, {
        kode: 'K1', rhk_intervensi: 'Meningkatnya pelayanan rujukan', renaksi_id: 40,
        rhk: 'Meningkatnya pelayanan gawat darurat', indikator: 'Persentase pasien gawat darurat',
      }),
    ],
  })
  const bebas = dok(9, {
    kedalaman: 2, induk_id: 2, kartu: [
      kartu(0, {
        kode: 'K1', rhk_intervensi: 'Meningkatnya pelayanan rujukan', renaksi_id: null,
        rhk: 'Meningkatnya pelayanan hemodialisis', indikator: 'Jumlah tindakan hemodialisis',
      }),
      kartu(1, {
        kode: 'K2', rhk_intervensi: 'Meningkatnya pelayanan rujukan', renaksi_id: null,
        rhk: 'Meningkatnya pelayanan gawat darurat', indikator: 'Persentase pasien gawat darurat',
      }),
    ],
  })
  const doks = [direktur, wadir, terikat, bebas]
  ok('A8 pilih manual: terima baris bebas; tolak baris induk, baris dimiliki, dan pilihan bentrok',
    sahPilihanManual(doks, 9, 0, 50, RENAKSI) === true
    && sahPilihanManual(doks, 9, 0, 30, RENAKSI) === false
    && sahPilihanManual(doks, 9, 0, 20, RENAKSI) === false
    && sahPilihanManual(doks, 9, 1, 40, RENAKSI) === false
    && sahPilihanManual(doks, 9, 0, 50, RENAKSI, [{ dokumen_id: 8, indeks: 0, renaksi_id: 50 }]) === false
    && sahPilihanManual(doks, 9, 0, 50, RENAKSI, [{ dokumen_id: 9, indeks: 0, renaksi_id: 50 }]) === true,
    JSON.stringify({ bebas50: sahPilihanManual(doks, 9, 0, 50, RENAKSI), terpakai40: sahPilihanManual(doks, 9, 1, 40, RENAKSI) }))
}

{
  const a = dok(10, {
    kedalaman: 2, induk_id: 2, kartu: [
      kartu(0, { kode: 'K1', rhk_intervensi: 'Meningkatnya pelayanan rujukan', renaksi_id: 40, rhk: 'Meningkatnya pelayanan gawat darurat', indikator: 'Persentase pasien gawat darurat' }),
    ],
  })
  const b = dok(11, {
    kedalaman: 2, induk_id: 2, kartu: [
      kartu(0, { kode: 'K1', rhk_intervensi: 'Meningkatnya pelayanan rujukan', renaksi_id: 40, rhk: 'Meningkatnya pelayanan gawat darurat', indikator: 'Persentase pasien gawat darurat' }),
    ],
  })
  const c = dok(12, {
    kedalaman: 2, induk_id: 2, kartu: [
      kartu(0, { kode: 'K1', rhk_intervensi: 'Meningkatnya pelayanan rujukan', renaksi_id: null, rhk: 'Baru', indikator: 'Baru' }),
    ],
  })
  const h = pasangkanSemua([wadir, a, b, c], RENAKSI)
  ok('A12 dua tautan lama ke baris sama → konflik, keduanya ambigu, tidak bisa dipilih manual',
    h.pasangan.get(10)![0].status === 'ambigu' && h.pasangan.get(11)![0].status === 'ambigu'
    && h.pemakaian.konflik.has(40) && !h.pemakaian.pemilik.has(40)
    && sahPilihanManual([wadir, a, b, c], 12, 0, 40, RENAKSI) === false,
    JSON.stringify({ a: h.pasangan.get(10)![0].status, k: [...h.pemakaian.konflik] }))
}

console.log('\nB. Pembanding kolom')
{
  const row = ra(70, 'program', {
    rhk: 'RHK baru', indikator: 'Indikator baru', jenis: 'Progres Positif', target_tahunan: '20',
    target_tw: ['5', '5', '5', '5'],
  })
  const k = kartu(0, {
    rhk: 'RHK lama', indikator: 'Indikator lama', cara: 'Akumulatif', target_tahunan: '10',
    tw: ['2', '3', '2', '3'],
  })
  const kolom = bandingKartu(k, row)
  ok('A9 pembanding: label & urutan tepat, semua kolom ditandai beda',
    kolom.map(b => b.label).join() === 'RHK,Indikator,Cara hitung,Target tahunan,Target TW I,Target TW II,Target TW III,Target TW IV'
    && kolom.every(b => b.beda) && kolom[0].kartu === 'RHK lama' && kolom[0].renaksi === 'RHK baru',
    JSON.stringify(kolom))
  const tanpaTw = bandingIsiKartu({ ...k, punya: { cara: true, target: true, tw: false } }, row)
  ok('A10 kolom tanpa peran TW tidak dibandingkan',
    !tanpaTw.some(b => b.label.startsWith('Target TW')))
  const tanpaTarget = bandingIsiKartu({ ...k, punya: { cara: true, target: false, tw: true } }, row)
  ok('A10b kolom tanpa peran target tidak dibandingkan',
    !tanpaTarget.some(b => b.label === 'Target tahunan'))
}

{
  const tabel = (peran: PetaPeran): BentukBerperan => ({
    kolom: ['No', 'RHK', 'Indikator', 'Target'],
    align: ['left', 'left', 'left', 'left'],
    colWidths: [50, 250, 250, 100],
    headerRows: 1,
    rows: [
      ['No', 'RHK', 'Indikator', 'Target'].map(v => ({ v } as TabelCell)),
      ['1', 'Meningkatnya mutu layanan', 'Persentase kepatuhan SPM', '10'].map(v => ({ v } as TabelCell)),
    ],
    kolomNomor: 0,
    gaya: {},
    peran,
  })
  const lengkap = kartuCekDariTabel(tabel({ rhk: 1, indikator: 2, target_tahunan: 3 }))
  ok('A10 CUSTOM: peran rhk+indikator ada → lengkap; peran TW tak ada → punya.tw false',
    lengkap.lengkap === true && lengkap.kartu.length === 1
    && lengkap.kartu[0].rhk === 'Meningkatnya mutu layanan'
    && lengkap.kartu[0].punya.tw === false && lengkap.kartu[0].punya.target === true
    && lengkap.kartu[0].kode === 'B2' && lengkap.kartu[0].baris_tabel === 2,
    JSON.stringify(lengkap))
  const kurang = kartuCekDariTabel(tabel({ rhk: 1 }))
  const docCustom = dok(20, {
    varian: 'CUSTOM', customLengkap: kurang.lengkap,
    kartu: kurang.kartu.map(k => ({ ...k, kode: 'B2' })),
  })
  const h = pasangkanSemua([docCustom], RENAKSI)
  ok('A10c CUSTOM tanpa peran wajib → semua kartu peran_belum_ditandai',
    kurang.lengkap === false && h.pasangan.get(20)![0].status === 'peran_belum_ditandai'
    && h.pasangan.get(20)![0].renaksi_id === null && h.pasangan.get(20)![0].calon.length === 0)
}

{
  ok('A13 CUSTOM pucuk: tanpa atasan dan ttd DIREKTUR atau tanpa peran RHK atasan',
    pucukCekCustom({ ttd: 'DIREKTUR', peran: { rhk: 1, indikator: 2 } }, null) === true
    && pucukCekCustom({ ttd: 'BIASA', peran: { rhk: 1, indikator: 2 } }, null) === true
    && pucukCekCustom({ ttd: 'BIASA', peran: { rhk: 1, indikator: 2, rhk_intervensi: 0 } }, null) === false
    && pucukCekCustom({ ttd: 'DIREKTUR', peran: { rhk: 1, indikator: 2 } }, 5) === false
    && pucukCekCustom(null, null) === false)
  ok('kunci baris Renaksi: spasi & penanda dibuang',
    kunciBarisRenaksi(' Meningkatnya  Mutu ', '(1) Jumlah tindakan') === kunciBarisRenaksi('meningkatnya mutu', 'Jumlah tindakan'))
  const rhk: IkiRhk[] = [{
    no_urut: 1, rhk_intervensi: 'Atasan', rhk: 'Meningkatnya mutu layanan', aspek_a: 'Kuantitatif',
    aspek_b: 'Akumulatif', aspek_c: 'Utama', indikator: 'Persentase kepatuhan SPM', target_tahunan: '10',
    formulasi: null, ekspektasi: null, renaksi_id: null, atasan_rhk_id: null,
    triwulan: [1, 2, 3, 4].map(q => ({ triwulan: q as 1 | 2 | 3 | 4, target_tw: '2', uraian: null, target_aksi: '0' })),
  }]
  const kartuDariRhk = kartuCekDariRhk(rhk)
  ok('kartuCekDariRhk memetakan kartu RHK', kartuDariRhk.length === 1 && kartuDariRhk[0].kode === 'K1'
    && kartuDariRhk[0].rhk === 'Meningkatnya mutu layanan' && kartuDariRhk[0].cara === 'Akumulatif'
    && kartuDariRhk[0].punya.tw === true)
}

console.log('\nC. Laporan & penerapan STANDAR/DIREKTUR')
{
  const lap = susunLaporanCek('2027', [wadir, direktur], RENAKSI)
  ok('B1 laporan: urut pohon pucuk dulu, ringkas dijumlah, renaksi ringkas ikut',
    lap.tahun === '2027' && lap.dokumen.map(d => d.id).join() === '1,2'
    && lap.ringkas.dokumen === 2 && lap.ringkas.draft === 2 && lap.ringkas.final === 0 && lap.ringkas.kartu === 3
    && lap.ringkas.belum_tertaut === 2 && lap.ringkas.tidak_ketemu === 1
    && lap.dokumen[0].ringkas.kartu === 2 && lap.dokumen[1].ringkas.belum_tertaut === 1
    && lap.renaksi.length === RENAKSI.length && lap.renaksi.find(r => r.renaksi_id === 20)?.rhk === 'Meningkatnya mutu layanan',
    JSON.stringify(lap.ringkas))

  const row = ra(70, 'program', {
    rhk: 'RHK baru', indikator: 'Indikator baru', jenis: 'Progres Positif', target_tahunan: '20',
    target_tw: ['5', '5', '5', '5'],
  })
  const asli = [rhkIki(1, { renaksi_id: 70 })]
  const d70 = dok(30, { kartu: kartuCekDariRhk(asli) })
  const pas = [{ kartu: kartuCekDariRhk(asli)[0], status: 'beda' as const, renaksi_id: 70, calon: [], kolom: bandingKartu(kartuCekDariRhk(asli)[0], row) }]
  const h2 = terapkanStandar(asli, pas, [{ indeks: 0, aksi: 'samakan' }], [d70], d70, [row])
  ok('B2 samakan menimpa kolom isi & TW, mempertahankan milik kartu',
    h2.ok && h2.samakan === 1 && h2.tautkan === 0
    && h2.rhk[0].rhk === 'RHK baru' && h2.rhk[0].indikator === 'Indikator baru'
    && h2.rhk[0].aspek_b === 'Progres Positif' && h2.rhk[0].target_tahunan === '20'
    && h2.rhk[0].triwulan.every(t => t.target_tw === '5')
    && h2.rhk[0].triwulan.every((t, i) => t.uraian === `uraian ${i + 1}` && t.target_aksi === 'aksi')
    && h2.rhk[0].formulasi === 'formula' && h2.rhk[0].ekspektasi === 'ekspektasi'
    && h2.rhk[0].no_urut === 1 && h2.rhk[0].rhk_intervensi === 'Atasan' && h2.rhk[0].atasan_rhk_id === 7
    && h2.rhk[0].renaksi_id === 70,
    JSON.stringify(h2))

  const h3 = terapkanStandar(asli, pas, [{ indeks: 0, aksi: 'tautkan' }], [d70], d70, [row])
  ok('B3 tautkan hanya mengisi renaksi_id',
    h3.ok && h3.tautkan === 1 && h3.samakan === 0
    && h3.rhk[0].renaksi_id === 70 && h3.rhk[0].rhk === 'RHK lama'
    && h3.rhk[0].triwulan[0].target_tw === '1' && h3.rhk[0].triwulan[0].uraian === 'uraian 1',
    JSON.stringify(h3))

  const dManual = dok(31, {
    pucuk: true, kedalaman: 0, varian: 'DIREKTUR', kartu: [
      kartu(0, { kode: 'K1', rhk: 'Tidak ada', indikator: 'Tidak ada' }),
      kartu(1, { kode: 'K2', rhk: 'Tidak ada dua', indikator: 'Tidak ada dua' }),
    ],
  })
  const dLain = dok(32, {
    pucuk: true, kedalaman: 0, varian: 'DIREKTUR', kartu: [kartu(0, { kode: 'K1', rhk: 'Lain', indikator: 'Lain' })],
  })
  const asli2 = [
    rhkIki(1, { rhk: 'Tidak ada', indikator: 'Tidak ada' }),
    rhkIki(2, { rhk: 'Tidak ada dua', indikator: 'Tidak ada dua' }),
  ]
  const pas2 = kartuCekDariRhk(asli2).map(k => ({ kartu: k, status: 'tidak_ketemu' as const, renaksi_id: null, calon: RENAKSI.map(r => r.renaksi_id), kolom: [] }))
  const h4 = terapkanStandar(asli2, pas2, [{ indeks: 0, aksi: 'tautkan', renaksi_id: 50 }], [dManual], dManual, RENAKSI)
  ok('B4 pilihan manual sah menyambung baris bebas',
    h4.ok && h4.tautkan === 1 && h4.rhk[0].renaksi_id === 50 && h4.rhk[0].rhk === 'Tidak ada',
    JSON.stringify(h4))
  const h4b = terapkanStandar(asli2, pas2, [{ indeks: 0, aksi: 'tautkan', renaksi_id: 9999 }], [dManual], dManual, RENAKSI)
  ok('B4b pilihan manual tidak sah → ok:false', !h4b.ok && h4b.indeks === 0, JSON.stringify(h4b))

  const h5 = terapkanStandar(asli2, pas2, [
    { indeks: 0, aksi: 'tautkan', renaksi_id: 50 }, { indeks: 1, aksi: 'tautkan', renaksi_id: 50 },
  ], [dManual, dLain], dManual, RENAKSI)
  ok('B5 dua kartu memilih baris sama → pilihan kedua ditolak',
    !h5.ok && h5.indeks === 1, JSON.stringify(h5))
  const h5b = terapkanStandar(asli2, pas2, [{ indeks: 0, aksi: 'tautkan', renaksi_id: 50 }], [dManual, dLain], dManual, RENAKSI,
    [{ dokumen_id: 32, indeks: 0, renaksi_id: 50 }])
  ok('B5b baris dimiliki lewat pilihanTambahan → ditolak', !h5b.ok && h5b.indeks === 0, JSON.stringify(h5b))
  const petaGanti = petaPemakaianBaris([direktur, wadir], RENAKSI, [{ dokumen_id: 1, indeks: 0, renaksi_id: 21 }])
  ok('B6 pilihan manual kartu sendiri membebaskan pasangan otomatis lamanya',
    !petaGanti.pemilik.has(20) && petaGanti.pemilik.get(21)?.dokumen_id === 1
    && petaGanti.pemilik.get(21)?.asal === 'pilihan',
    JSON.stringify({ pemilik: [...petaGanti.pemilik.entries()] }))
}

console.log('\nD. CUSTOM — peran kolom, tautan rid per baris')
{
  const sel = (v: string, x: Partial<TabelCell> = {}): TabelCell => ({ v, ...x })
  const baris = (...v: string[]) => v.map(x => sel(x))
  const tabelC = (peran: PetaPeran, rows: TabelCell[][], o: Record<string, unknown> = {}): TabelCustom => bacaTabelCustom({
    kolom: rows[0].map((_, i) => `K${i + 1}`), headerRows: 1, rows, kolomNomor: 0, gaya: {}, kertas: 'A4',
    peran, ttd: 'BIASA', ...o,
  })

  const nc = normalizeCell({ v: 'x', rid: 12 })
  ok('C1 normalizeCell mempertahankan rid bilangan bulat positif', nc.rid === 12)
  ok('C1b rid 0/negatif/pecahan dibuang', normalizeCell({ v: 'x', rid: 0 }).rid === undefined
    && normalizeCell({ v: 'x', rid: -3 }).rid === undefined && normalizeCell({ v: 'x', rid: 1.5 }).rid === undefined)
  const skemaSel = buatCellSchema(24)
  const ps = skemaSel.safeParse({ v: 'x', rid: 12 })
  ok('C1c buatCellSchema menerima rid', ps.success && (ps.data as { rid?: number }).rid === 12)
  ok('C1d buatCellSchema menolak rid 0/negatif', !skemaSel.safeParse({ v: 'x', rid: 0 }).success && !skemaSel.safeParse({ v: 'x', rid: -1 }).success)

  const t1 = tabelC({ rhk: 1, indikator: 2, target_tahunan: 3 }, [
    baris('No', 'RHK', 'Indikator', 'Target'),
    [sel(''), sel('R1', { rid: 77 }), sel('I1'), sel('10')],
    [sel(''), sel('R2', { rid: 78 }), sel('I2'), sel('20')],
  ])
  const it1 = itemDariTabel(t1)
  ok('C2 itemDariTabel membaca renaksi_id dari sel anchor kolom rhk', it1.length === 2 && it1[0].renaksi_id === 77 && it1[1].renaksi_id === 78, JSON.stringify(it1))
  const tnr = tabelC({ indikator: 1, target_tahunan: 2 }, [baris('Indikator', 'Target'), baris('I1', '10')])
  ok('C2b tanpa peran rhk → renaksi_id null', itemDariTabel(tnr)[0].renaksi_id === null)

  const tm = tabelC({ rhk: 1, indikator: 2, target_tahunan: 3, triwulan: 4, target_tw: 5 }, [
    baris('No', 'RHK', 'Indikator', 'Target', 'TW', 'Target TW'),
    [sel(''), sel('Menurun', { rs: 4, rid: 81 }), sel('Ind A', { rs: 4 }), sel('100', { rs: 4 }), sel('I'), sel('25')],
    baris('', '', '', '', 'II', '50'),
    baris('', '', '', '', 'III', '75'),
    baris('', '', '', '', 'IV', '100'),
  ])
  ok('C2c itemDariTabel menurun membaca rid di sel pemilik gabungan', itemDariTabel(tm)[0].renaksi_id === 81 && tm.rows[2][1].h === true)

  const t3 = tabelC({ rhk: 1, indikator: 2, cara_hitung: 3, target_tahunan: 4, tw1: 5, tw2: 6, tw3: 7, tw4: 8 }, [
    baris('No', 'RHK', 'Indikator', 'Cara', 'Target', 'TW1', 'TW2', 'TW3', 'TW4', 'Lain'),
    [sel('1'), sel('lama', { b: true }), sel('ind lama'), sel('lama'), sel('1'), sel('1'), sel('1'), sel('1'), sel('1'), sel('tetap')],
  ])
  const item = { rhk: 'RHK baru', indikator: 'Ind baru', cara_hitung: 'Progres Positif', target_tahunan: '20', tw: ['5', '6', '7', '8'] }
  const s3 = samakanBarisTabel(t3, 2, item, 88)!
  const b3 = s3.rows[1]
  ok('C3 samakanBarisTabel menulis kolom berperan, format & kolom lain tetap, input tak berubah',
    b3[1].v === 'RHK baru' && b3[2].v === 'Ind baru' && b3[3].v === 'Progres Positif' && b3[4].v === '20'
    && [5, 6, 7, 8].every((c, i) => b3[c].v === String(5 + i))
    && b3[0].v === '1' && b3[9].v === 'tetap' && b3[1].b === true && b3[1].rid === 88
    && t3.rows[1][1].v === 'lama' && t3.rows[1][1].rid === undefined,
    JSON.stringify(b3))
  const tt3 = tautkanBarisTabel(t3, 2, 99)!
  ok('C3b tautkanBarisTabel hanya menulis rid, teks tetap', tt3.rows[1][1].rid === 99 && tt3.rows[1][1].v === 'lama' && tt3.rows[1][2].v === 'ind lama')
  ok('C3c tautkan null menghapus rid', tautkanBarisTabel(tt3 as unknown as Parameters<typeof tautkanBarisTabel>[0], 2, null)!.rows[1][1].rid === undefined)
  const sMen = samakanBarisTabel(tm, 2, item, 82)!
  ok('C3d menurun: 4 baris blok terisi label I–IV & target TW, gabungan tetap',
    [1, 2, 3, 4].map(q => sMen.rows[q][4].v).join() === 'I,II,III,IV'
    && [1, 2, 3, 4].map(q => sMen.rows[q][5].v).join() === '5,6,7,8'
    && sMen.rows[1][1].v === 'RHK baru' && sMen.rows[1][1].rs === 4 && sMen.rows[2][1].h === true
    && sMen.rows[1][1].rid === 82 && sMen.rows[1][4].v === 'I',
    JSON.stringify(sMen.rows.slice(1)))

  ok('C4 tanpa peran rhk: samakan & tautkan null', samakanBarisTabel(tnr, 2, item, 1) === null && tautkanBarisTabel(tnr, 2, 1) === null)
  {
    const docTanpa = dok(41, {
      varian: 'CUSTOM', customLengkap: false, pucuk: true, kedalaman: 0,
      kartu: [{ ...kartu(0, { kode: 'B2', baris_tabel: 2, rhk: 'I1', indikator: '' }), indeks: 0 }],
    })
    const pTanpa = [{ kartu: docTanpa.kartu[0], status: 'peran_belum_ditandai' as const, renaksi_id: null, calon: [], kolom: [] }]
    const hTanpa = terapkanCustom(tnr, pTanpa, [{ indeks: 0, aksi: 'samakan', renaksi_id: 20 }], [docTanpa], docTanpa, RENAKSI)
    ok('C4b terapkanCustom tanpa peran rhk → ok:false, sel tidak berubah', !hTanpa.ok && hTanpa.indeks === 0
      && tnr.rows[1][0].v === 'I1')
  }

  {
    const tDua = tabelC({ rhk: 0, indikator: 1, target_tahunan: 2, triwulan: 3, target_tw: 4 }, [
      baris('RHK', 'Indikator', 'Target', 'TW', 'Target TW'),
      [sel('A', { rs: 4, b: true }), sel('IA', { rs: 4, b: true }), sel('10', { rs: 4 }), sel('I'), sel('1')],
      baris('', '', '', 'II', '1'), baris('', '', '', 'III', '1'), baris('', '', '', 'IV', '1'),
      [sel('B', { rs: 4, b: true }), sel('IB', { rs: 4, b: true }), sel('20', { rs: 4 }), sel('I'), sel('2')],
      baris('', '', '', 'II', '2'), baris('', '', '', 'III', '2'), baris('', '', '', 'IV', '2'),
    ])
    const kDua = kartuCekDariTabel(tDua).kartu
    ok('C5 kartu CUSTOM menurun: baris_tabel butir kedua = 6', kDua.length === 2 && kDua[0].baris_tabel === 2 && kDua[1].baris_tabel === 6, JSON.stringify(kDua))
    const docDua = dok(42, {
      varian: 'CUSTOM', customLengkap: true, pucuk: true, kedalaman: 0, kartu: kDua,
    })
    const pasDua = kDua.map((k, i) => ({ kartu: k, status: 'belum_tertaut' as const, renaksi_id: i === 0 ? 20 : 21, calon: [], kolom: [] }))
    const h5 = terapkanCustom(tDua, pasDua, [{ indeks: 1, aksi: 'samakan' }], [docDua], docDua, RENAKSI)
    ok('C5b samakan butir kedua menulis blok baris 6 saja, blok pertama & gabungan tetap',
      h5.ok && h5.tabel.rows[1][0].v === 'A' && h5.tabel.rows[1][0].rid === undefined
      && h5.tabel.rows[5][0].v === 'Meningkatnya tata kelola' && h5.tabel.rows[5][0].rid === 21
      && h5.tabel.rows[5][0].rs === 4 && h5.tabel.rows[5][0].b === true
      && [5, 6, 7, 8].map(q => h5.tabel.rows[q][4].v).join() === '2,3,2,3'
      && h5.tabel.rows[2][0].h === true,
      JSON.stringify(h5.ok ? h5.tabel.rows.map(r => r.map(c => c.v)) : h5))
  }

  {
    const tRid = tabelC({ rhk: 1, indikator: 2 }, [
      baris('RHK', 'Indikator'),
      [sel('R', { rid: 77 }), sel('I')],
    ])
    const sisip = sisipBarisSel(tRid.rows, 1, 1, 2)
    ok('C6 sisipBarisSel menggeser rid bersama baris', sisip[2][0].rid === 77 && sisip[1][0].rid === undefined)
    const hapus = hapusBarisSel(sisip, 0, 0, 2)
    ok('C6b hapusBarisSel mempertahankan rid baris yang tersisa', hapus.some(r => r[0]?.rid === 77))
    ok('C6c bentukTemplat membersihkan rid (bawa isi maupun tidak)',
      bentukTemplat(tRid, false).rows.every(r => r.every(c => c.rid === undefined))
      && bentukTemplat(tRid, true).rows.every(r => r.every(c => c.rid === undefined)))
    const tKosong = tabelC({ rhk: 1, indikator: 2, target_tahunan: 3 }, [
      baris('No', 'RHK', 'Indikator', 'Target'),
      [sel('', { rid: 55 }), sel('', { rid: 55 }), sel(''), sel('')],
    ], { kolomNomor: 0 })
    const hImpor = isiDariImpor(tKosong, [{ rhk: 'R baru', indikator: 'I baru', target_tahunan: '9' }], 100)
    ok('C6d pola impor tidak mewarisi rid', hImpor.ok && hImpor.bentuk.rows.slice(1).every(r => r.every(c => c.rid === undefined)),
      JSON.stringify(hImpor.ok ? hImpor.bentuk.rows : hImpor))
  }

  {
    const t7 = tabelC({ rhk: 1, indikator: 2, target_tahunan: 3 }, [
      baris('No', 'RHK', 'Indikator', 'Target'),
      baris('', 'Meningkatnya mutu layanan', 'Persentase kepatuhan SPM', '10'),
    ], { kolomNomor: 0 })
    const k7 = kartuCekDariTabel(t7).kartu
    const doc7 = dok(43, { varian: 'CUSTOM', customLengkap: true, pucuk: true, kedalaman: 0, kartu: k7 })
    const p7 = pasangkanSemua([doc7], RENAKSI).pasangan.get(43)!
    const ht = terapkanCustom(t7, p7, [{ indeks: 0, aksi: 'tautkan' }], [doc7], doc7, RENAKSI, [{ dokumen_id: 43, indeks: 0, renaksi_id: 20 }])
    const h7 = ht.ok ? terapkanCustom(t7, p7, [{ indeks: 0, aksi: 'tautkan' }], [doc7], doc7, RENAKSI) : ht
    ok('C7 terapkanCustom tautkan menaruh rid di anchor dan itemDariTabel membacanya',
      h7.ok && h7.tabel.rows[1][1].rid === 20 && itemDariTabel(h7.tabel)[0].renaksi_id === 20
      && h7.tabel.rows[1][1].v === 'Meningkatnya mutu layanan', JSON.stringify(h7))
    const h7s = h7.ok ? terapkanCustom(t7, p7, [{ indeks: 0, aksi: 'samakan' }], [doc7], doc7, RENAKSI) : h7
    ok('C7b terapkanCustom samakan menulis kolom & rid', h7s.ok && h7s.samakan === 1
      && h7s.tabel.rows[1][1].rid === 20 && h7s.tabel.rows[1][2].v === 'Persentase kepatuhan SPM', JSON.stringify(h7s))
    const docLain = dok(44, {
      varian: 'CUSTOM', customLengkap: true, pucuk: true, kedalaman: 0,
      kartu: kartuCekDariTabel(tabelC({ rhk: 1, indikator: 2, target_tahunan: 3 }, [
        baris('No', 'RHK', 'Indikator', 'Target'),
        baris('', 'Lain', 'Lain', '1'),
      ])).kartu,
    })
    const pLain = pasangkanSemua([doc7, docLain], RENAKSI).pasangan.get(44)!
    const hTolak = terapkanCustom(tabelC({ rhk: 1, indikator: 2, target_tahunan: 3 }, [
      baris('No', 'RHK', 'Indikator', 'Target'),
      baris('', 'Lain', 'Lain', '1'),
    ]), pLain, [{ indeks: 0, aksi: 'tautkan', renaksi_id: 20 }], [doc7, docLain], docLain, RENAKSI)
    ok('C7c pilihan manual baris milik kartu lain → ok:false', !hTolak.ok && hTolak.indeks === 0, JSON.stringify(hTolak))
  }

  {
    const tA = tabelC({ rhk: 1, indikator: 2, target_tahunan: 3 }, [
      baris('No', 'RHK', 'Indikator', 'Target'),
      baris('', 'Baru', 'Baru', '1'),
    ])
    const docA = dok(45, { varian: 'CUSTOM', customLengkap: true, pucuk: true, kedalaman: 0, kartu: kartuCekDariTabel(tA).kartu })
    const pA = pasangkanSemua([docA], RENAKSI).pasangan.get(45)!
    const hA = terapkanCustom(tA, pA, [{ indeks: 0, aksi: 'tautkan', renaksi_id: 50 }], [docA], docA, RENAKSI)
    ok('C8 pilih manual CUSTOM menaruh rid=X di anchor', hA.ok && itemDariTabel(hA.tabel)[0].renaksi_id === 50, JSON.stringify(hA))
    if (!hA.ok) throw new Error('C8 persiapan gagal')
    const docA2 = { ...docA, kartu: kartuCekDariTabel(hA.tabel).kartu }
    const tB = tabelC({ rhk: 1, indikator: 2, target_tahunan: 3 }, [
      baris('No', 'RHK', 'Indikator', 'Target'),
      baris('', 'Meningkatnya pelayanan hemodialisis', 'Jumlah tindakan hemodialisis', '10'),
    ])
    const docB = dok(46, { varian: 'CUSTOM', customLengkap: true, pucuk: true, kedalaman: 0, kartu: kartuCekDariTabel(tB).kartu })
    const peta = petaPemakaianBaris([docA2, docB], RENAKSI)
    const pB = pasangkanSemua([docA2, docB], RENAKSI).pasangan.get(46)!
    ok('C8b petaPemakaian membaca rid CUSTOM sebagai pemilik X; kartu lain tidak dapat memilih X',
      peta.pemilik.get(50)?.dokumen_id === 45 && peta.pemilik.get(50)?.indeks === 0
      && sahPilihanManual([docA2, docB], 46, 0, 50, RENAKSI) === false
      && pB[0].status === 'tidak_ketemu' && pB[0].renaksi_id === null,
      JSON.stringify({ owner: peta.pemilik.get(50), b: pB[0] }))
  }
}

console.log('\nE. Auto-link salin lintas tahun (MySQL kotak pasir)')
let koneksi: mysql.Connection | null = null
try {
  koneksi = await mysql.createConnection({ allowPublicKeyRetrieval: true,
    host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE,
  })
} catch (e) {
  console.log(`DILEWATI bagian DB: MySQL tidak bisa dihubungi (${(e as { code?: string }).code ?? e})`)
}
if (koneksi) {
  const k = koneksi
  const T = '2099', S = '2098', KOSONG = '2097'
  const bersih = async () => {
    await k.query("DELETE FROM menu_user_access WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'uji.cek.%')")
    await k.query("DELETE FROM users WHERE username LIKE 'uji.cek.%'")
    await k.query("DELETE FROM iki_versi WHERE dokumen_id IN (SELECT id FROM iki_dokumen WHERE tahun IN (?,?,?) AND nip LIKE 'CEK2099%')", [T, S, KOSONG])
    await k.query("DELETE FROM iki_dokumen WHERE tahun IN (?,?,?) AND nip LIKE 'CEK2099%'", [T, S, KOSONG])
    await k.query("DELETE FROM rencana_aksi WHERE tahun IN (?,?,?) AND program LIKE 'CEK %'", [T, S, KOSONG])
    await import('../lib/data/menu-access').then(m => m.bersihkanCacheIzin()).catch(() => {})
  }
  await bersih()
  try {
    const D = await import('../lib/data/iki')
    const Sx = await import('../lib/data/iki-schemas')
    const R = await import('../lib/data/iki-renaksi')
    const [u] = await k.query('SELECT id FROM users ORDER BY id LIMIT 1') as [Array<{ id: number }>, unknown]
    const userId = Number(u[0]?.id ?? 0)
    const tambahRa = async (tahun: string, level: string, program: string, kegiatan: string | null, sub: string | null,
      outcome: string, indikator: string, induk: number | null = null) => {
      const [res] = await k.query(
        `INSERT INTO rencana_aksi (tahun, level, program, kegiatan, sub_kegiatan, outcome_program, outcome_kegiatan, outcome_sub_kegiatan,
           indikator, jenis, satuan, target_tahunan, q1_target, q2_target, q3_target, q4_target, induk_indikator_id)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [tahun, level, program, kegiatan, sub,
          level === 'program' ? outcome : null, level === 'kegiatan' ? outcome : null, level === 'sub-kegiatan' ? outcome : null,
          indikator, 'Akumulatif', '%', 10, 2, 3, 2, 3, induk],
      ) as [{ insertId: number }, unknown]
      return Number(res.insertId)
    }
    const rhkBaru = (o: { rhk: string; indikator: string; rhk_intervensi?: string | null; renaksi_id?: number | null }) => [{
      no_urut: 1, rhk_intervensi: o.rhk_intervensi ?? null, rhk: o.rhk, aspek_a: 'Kuantitatif', aspek_b: 'Akumulatif',
      aspek_c: 'Utama', indikator: o.indikator, target_tahunan: '10', formulasi: null, ekspektasi: null,
      renaksi_id: o.renaksi_id ?? null, atasan_rhk_id: null,
      triwulan: [1, 2, 3, 4].map((n, i) => ({ triwulan: n, target_tw: ['2', '3', '2', '3'][i], uraian: null, target_aksi: '0' })),
    }]
    const buatSimpan = async (o: {
      tahun: string; varian: 'STANDAR' | 'DIREKTUR' | 'CUSTOM'; nama: string; nip: string; jabatan: string;
      atasan?: number | null; rhk?: unknown[]; tabel_custom?: unknown;
    }) => {
      const id = await D.createDokumen({ tahun: o.tahun, varian: o.varian, nama: o.nama, nip: o.nip, jabatan: o.jabatan }, userId)
      const doc = await D.getDokumen(id)
      const inp = Sx.SaveDokumenSchema.parse({
        expected_version: doc!.version, varian: o.varian, jenis: 'MURNI', opd: 'RSJD', nama: o.nama, nip: o.nip, jabatan: o.jabatan,
        kota_ttd: 'Semarang', atasan_dokumen_id: o.atasan ?? null, rhk: o.rhk ?? [], tabel_custom: o.tabel_custom ?? null,
        ...(o.varian === 'STANDAR' ? { nama_atasan: 'Atasan Uji', nip_atasan: '1', jabatan_atasan: 'ATASAN' } : {}),
      })
      await D.saveDokumen(id, inp, userId)
      return id
    }

    const idProg = await tambahRa(T, 'program', 'CEK Program', null, null, 'Meningkatnya mutu layanan', 'Persentase kepatuhan SPM')
    const idKeg = await tambahRa(T, 'kegiatan', 'CEK Program', 'CEK Kegiatan', null, 'Meningkatnya pelayanan rujukan', 'Persentase rujukan ditindaklanjuti', idProg)
    const idSub = await tambahRa(T, 'sub-kegiatan', 'CEK Program', 'CEK Kegiatan', 'CEK Sub Gawat', 'Meningkatnya pelayanan gawat darurat', 'Persentase pasien gawat darurat', idKeg)

    const dirSrc = await buatSimpan({ tahun: S, varian: 'DIREKTUR', nama: 'CEK2099 Dir', nip: 'CEK2099-DIR', jabatan: 'DIREKTUR',
      rhk: rhkBaru({ rhk: 'Meningkatnya mutu layanan', indikator: 'Persentase kepatuhan SPM' }) })
    const wadSrc = await buatSimpan({ tahun: S, varian: 'STANDAR', nama: 'CEK2099 Wadir', nip: 'CEK2099-WAD', jabatan: 'WAKIL DIREKTUR', atasan: dirSrc,
      rhk: rhkBaru({ rhk_intervensi: 'Meningkatnya mutu layanan', rhk: 'Meningkatnya pelayanan rujukan', indikator: 'Persentase rujukan ditindaklanjuti' }) })
    const kabSrc = await buatSimpan({ tahun: S, varian: 'STANDAR', nama: 'CEK2099 Kabid', nip: 'CEK2099-KAB', jabatan: 'KEPALA BIDANG', atasan: wadSrc,
      rhk: rhkBaru({ rhk_intervensi: 'Meningkatnya pelayanan rujukan', rhk: 'Meningkatnya pelayanan gawat darurat', indikator: 'Persentase pasien gawat darurat' }) })

    const hDir = await D.duplicateDokumen(dirSrc, T, userId, 'MURNI')
    const hWad = await D.duplicateDokumen(wadSrc, T, userId, 'MURNI')
    const hKab = await D.duplicateDokumen(kabSrc, T, userId, 'MURNI')
    const dDir = await D.getDokumen(hDir.id), dWad = await D.getDokumen(hWad.id), dKab = await D.getDokumen(hKab.id)
    ok('D1 salin lintas tahun berantai memasang renaksi_id pasangan tunggal tahun tujuan',
      dDir?.rhk[0]?.renaksi_id === idProg && dWad?.rhk[0]?.renaksi_id === idKeg && dKab?.rhk[0]?.renaksi_id === idSub,
      JSON.stringify([dDir?.rhk[0]?.renaksi_id, dWad?.rhk[0]?.renaksi_id, dKab?.rhk[0]?.renaksi_id, idProg, idKeg, idSub]))

    const idK1 = await tambahRa(T, 'program', 'CEK Program Kembar', null, null, 'Meningkatnya pelayanan kembar', 'Indikator kembar')
    await tambahRa(T, 'program', 'CEK Program Kembar Dua', null, null, 'Meningkatnya pelayanan kembar', '(1) Indikator kembar')
    const dupSrc = await buatSimpan({ tahun: S, varian: 'DIREKTUR', nama: 'CEK2099 Dup', nip: 'CEK2099-DUP', jabatan: 'DIREKTUR',
      rhk: rhkBaru({ rhk: 'Meningkatnya pelayanan kembar', indikator: 'Indikator kembar' }) })
    const hDup = await D.duplicateDokumen(dupSrc, T, userId, 'MURNI')
    const dDup = await D.getDokumen(hDup.id)
    ok('D2 RHK kembar di Renaksi tahun tujuan → salinan renaksi_id NULL', dDup?.rhk[0]?.renaksi_id === null, JSON.stringify(dDup?.rhk[0]))
    void idK1

    const kosSrc = await buatSimpan({ tahun: S, varian: 'DIREKTUR', nama: 'CEK2099 Kosong', nip: 'CEK2099-KOSONG', jabatan: 'DIREKTUR',
      rhk: rhkBaru({ rhk: 'Meningkatnya mutu layanan', indikator: 'Persentase kepatuhan SPM' }) })
    const hKos = await D.duplicateDokumen(kosSrc, KOSONG, userId, 'MURNI')
    const dKos = await D.getDokumen(hKos.id)
    ok('D3 Renaksi tahun tujuan kosong → salin sukses, semua tautan NULL', dKos?.rhk[0]?.renaksi_id === null, JSON.stringify(dKos?.rhk[0]))

    const idKhusus = await tambahRa(T, 'program', 'CEK Program Khusus', null, null, 'Meningkatnya layanan khusus', 'Indikator khusus')
    const tDasar = tabelSeperti('DIREKTUR')
    const hIsi = isiDariImpor(tDasar as unknown as BentukBerperan, [{
      rhk: 'Meningkatnya layanan khusus', indikator: 'Indikator khusus', cara_hitung: 'Akumulatif', target_tahunan: '10', tw: ['2', '3', '2', '3'],
    }], 100)
    if (!hIsi.ok) throw new Error('D4 isi tabel gagal')
    const tIsi = bacaTabelCustom({ ...tDasar, ...hIsi.bentuk })
    const barisAnchor = itemDariTabel(tIsi)[0].baris
    tIsi.rows[barisAnchor - 1][1] = { ...tIsi.rows[barisAnchor - 1][1], rid: 999999 }
    const cusSrc = await buatSimpan({ tahun: S, varian: 'CUSTOM', nama: 'CEK2099 Custom', nip: 'CEK2099-CUS', jabatan: 'DIREKTUR',
      tabel_custom: tIsi })
    const hCus = await D.duplicateDokumen(cusSrc, T, userId, 'MURNI')
    const dCus = await D.getDokumen(hCus.id)
    const tCus = bacaTabelCustom(dCus?.tabel_custom)
    const itCus = itemDariTabel(tCus)[0]
    ok('D4 salinan lintas tahun CUSTOM: rid lama dibuang, rid baru di anchor cocok baris 2099',
      dCus?.varian === 'CUSTOM' && itCus.renaksi_id === idKhusus
      && tCus.rows.every(r => r.every(c => c.rid !== 999999)),
      JSON.stringify({ rid: itCus.renaksi_id, idKhusus, sel: tCus.rows.flat().filter(c => c.rid).map(c => c.rid) }))

    const idSama = await tambahRa(S, 'program', 'CEK Program Sama', null, null, 'Meningkatnya mutu sama', 'Indikator sama')
    const samaSrc = await buatSimpan({ tahun: S, varian: 'STANDAR', nama: 'CEK2099 Sama', nip: 'CEK2099-SAMA', jabatan: 'KASI SAMA',
      rhk: rhkBaru({ rhk_intervensi: 'Atasan Sama', rhk: 'Meningkatnya mutu sama', indikator: 'Indikator sama', renaksi_id: idSama }) })
    const hSama = await D.duplicateDokumen(samaSrc, S, userId, 'PERUBAHAN')
    const dSama = await D.getDokumen(hSama.id)
    ok('D5 salin Murni→Perubahan tahun sama tetap membawa tautan sah', dSama?.jenis === 'PERUBAHAN' && dSama.rhk[0]?.renaksi_id === idSama, JSON.stringify(dSama?.rhk[0]))

    const teksIki = readFileSync(new URL('../lib/data/iki.ts', import.meta.url), 'utf8')
    const potongDup = teksIki.slice(teksIki.indexOf('export async function duplicateDokumen'), teksIki.indexOf('export type HasilSalinTahun'))
    ok('D6 duplicateDokumen membaca Renaksi target lewat tx',
      potongDup.includes('bacaRenaksiUntukIki(tahunTarget, tx)') && potongDup.includes('bacaDokCekTahun(tahunTarget, tx)'))

    const pucukSrc = await buatSimpan({ tahun: S, varian: 'DIREKTUR', nama: 'CEK2099 Pucuk', nip: 'CEK2099-PUCUK', jabatan: 'DIREKTUR',
      rhk: rhkBaru({ rhk: 'Meningkatnya pelayanan gawat darurat', indikator: 'Persentase pasien gawat darurat' }) })
    const hPucuk = await D.duplicateDokumen(pucukSrc, T, userId, 'MURNI')
    const dPucuk = await D.getDokumen(hPucuk.id)
    const dokCek = await D.bacaDokCekTahun(T)
    const raCek = await R.bacaRenaksiUntukIki(T)
    const peta = petaPemakaianBaris(dokCek, raCek)
    ok('D7 pucuk tidak merebut baris/turunan milik dokumen non-pucuk di tahun tujuan',
      dPucuk?.rhk[0]?.renaksi_id === null && peta.pemilik.get(idSub)?.dokumen_id === hKab.id
      && peta.milikNonPucuk.has(idSub),
      JSON.stringify({ pucuk: dPucuk?.rhk[0]?.renaksi_id, pemilik: peta.pemilik.get(idSub), kab: hKab.id }))

    console.log('\nE. Modul data server — laporan & penerapan (MySQL kotak pasir)')
    const Cek = await import('../lib/data/iki-cek-renaksi')
    const idE1 = await tambahRa(T, 'program', 'CEK Program E1', null, null, 'E1 Outcome', 'E1 Indikator')
    const e1Baris = rhkBaru({ rhk: 'E1 Outcome', indikator: 'E1 Indikator' })[0]
    e1Baris.aspek_b = 'Progres Positif'; e1Baris.target_tahunan = '9'
    e1Baris.triwulan = e1Baris.triwulan.map((t, i) => ({ ...t, target_tw: ['1', '1', '1', '1'][i] }))
    const hE1 = await buatSimpan({ tahun: T, varian: 'DIREKTUR', nama: 'CEK2099 E1', nip: 'CEK2099-E1', jabatan: 'DIREKTUR', rhk: [e1Baris] })
    const lapE1 = await Cek.muatLaporanCek(T)
    const lapDokE1 = lapE1.dokumen.find(d => d.id === hE1)
    const lapKartuE1 = lapDokE1?.pasangan[0]
    const lapRenE1 = lapE1.renaksi.find(r => r.renaksi_id === idE1)
    ok('E1 muatLaporanCek: dokumen sesuai pohon, kartu tertaut, beda terhitung benar',
      lapE1.tahun === T && !!lapDokE1 && lapDokE1.kedalaman === 0 && lapDokE1.pucuk === true
      && lapKartuE1?.status === 'beda' && lapKartuE1.renaksi_id === idE1
      && lapKartuE1.kolom.filter(k => k.beda).length === 6 && lapRenE1?.target_tahunan === '10%',
      JSON.stringify({ status: lapKartuE1?.status, kolom: lapKartuE1?.kolom.filter(k => k.beda).length, renaksi: lapRenE1 }))

    const idE2Parent = await tambahRa(T, 'program', 'CEK Program E2', null, null, 'E2 Parent Outcome', 'E2 Parent Indikator')
    const idE2Child = await tambahRa(T, 'kegiatan', 'CEK Program E2', 'CEK Kegiatan E2', null, 'E2 Child Outcome', 'E2 Child Indikator', idE2Parent)
    const hE2Dir = await buatSimpan({ tahun: T, varian: 'DIREKTUR', nama: 'CEK2099 E2 Dir', nip: 'CEK2099-E2DIR', jabatan: 'DIREKTUR',
      rhk: rhkBaru({ rhk: 'E2 Parent Outcome', indikator: 'E2 Parent Indikator' }) })
    const e2Row = rhkBaru({ rhk_intervensi: 'E2 Parent Outcome', rhk: 'E2 Child Outcome', indikator: 'E2 Child Indikator' })[0] as unknown as IkiRhk
    e2Row.aspek_b = 'Progres Positif'; e2Row.target_tahunan = '1'; e2Row.formulasi = 'rumus lama'; e2Row.ekspektasi = 'ekspektasi lama'
    e2Row.triwulan = e2Row.triwulan.map((t, i) => ({ ...t, target_tw: '1', uraian: `uraian lama ${i + 1}`, target_aksi: 'aksi lama' }))
    const hE2Child = await buatSimpan({ tahun: T, varian: 'STANDAR', nama: 'CEK2099 E2 Anak', nip: 'CEK2099-E2ANAK', jabatan: 'KASI E2',
      atasan: hE2Dir, rhk: [e2Row] })
    const dE2Awal = await D.getDokumen(hE2Child)
    const resE2 = await Cek.terapkanCek(T, [{ dokumen_id: hE2Child, expected_version: dE2Awal!.version, pilihan: [{ indeks: 0, aksi: 'samakan' }] }], userId)
    const dE2Baru = await D.getDokumen(hE2Child)
    const rE2 = dE2Baru?.rhk[0]
    ok('E2 terapkanCek samakan STANDAR menulis isian, mempertahankan uraian/formulasi, versi naik 1',
      resE2.hasil[0]?.status === 'berhasil' && resE2.hasil[0].samakan === 1 && resE2.hasil[0].tautkan === 0
      && dE2Baru?.version === dE2Awal!.version + 1 && rE2?.renaksi_id === idE2Child
      && rE2.rhk === 'E2 Child Outcome' && rE2.indikator === 'E2 Child Indikator' && rE2.aspek_b === 'Akumulatif'
      && rE2.target_tahunan === '10%' && rE2.triwulan.map(t => t.target_tw).join(',') === '2%,3%,2%,3%'
      && rE2.formulasi === 'rumus lama' && rE2.ekspektasi === 'ekspektasi lama' && rE2.rhk_intervensi === 'E2 Parent Outcome'
      && rE2.triwulan[0]?.uraian === 'uraian lama 1' && rE2.triwulan[0]?.target_aksi === 'aksi lama',
      JSON.stringify({ hasil: resE2.hasil[0], versi: [dE2Awal?.version, dE2Baru?.version], r: rE2 }))

    const idE3Free = await tambahRa(T, 'program', 'CEK Program E3', null, null, 'E3 Outcome', 'E3 Indikator')
    const hE3Valid = await buatSimpan({ tahun: T, varian: 'DIREKTUR', nama: 'CEK2099 E3 Valid', nip: 'CEK2099-E3VALID', jabatan: 'DIREKTUR',
      rhk: rhkBaru({ rhk: 'E3 Doc Outcome', indikator: 'E3 Doc Indikator' }) })
    const dE3Valid = await D.getDokumen(hE3Valid)
    const resE3Valid = await Cek.terapkanCek(T, [{ dokumen_id: hE3Valid, expected_version: dE3Valid!.version, pilihan: [{ indeks: 0, aksi: 'tautkan', renaksi_id: idE3Free }] }], userId)
    const dE3ValidBaru = await D.getDokumen(hE3Valid)
    ok('E3 pilihan manual sah menyimpan renaksi_id hasil pilihan',
      resE3Valid.hasil[0]?.status === 'berhasil' && resE3Valid.hasil[0].tautkan === 1 && dE3ValidBaru?.rhk[0]?.renaksi_id === idE3Free,
      JSON.stringify({ hasil: resE3Valid.hasil[0], rid: dE3ValidBaru?.rhk[0]?.renaksi_id }))

    const hE3Invalid = await buatSimpan({ tahun: T, varian: 'DIREKTUR', nama: 'CEK2099 E3 Invalid', nip: 'CEK2099-E3INV', jabatan: 'DIREKTUR',
      rhk: rhkBaru({ rhk: 'E3 Invalid Outcome', indikator: 'E3 Invalid Indikator' }) })
    const dE3InvAwal = await D.getDokumen(hE3Invalid)
    const tangkapPilihan = async (fn: () => Promise<unknown>) => {
      try { await fn(); return null } catch (err) { return err }
    }
    const errTahun = await tangkapPilihan(() => Cek.terapkanCek(T, [{ dokumen_id: hE3Invalid, expected_version: dE3InvAwal!.version, pilihan: [{ indeks: 0, aksi: 'tautkan', renaksi_id: idSama }] }], userId))
    const dE3InvSetelahTahun = await D.getDokumen(hE3Invalid)
    const errMilik = await tangkapPilihan(() => Cek.terapkanCek(T, [{ dokumen_id: hE3Invalid, expected_version: dE3InvAwal!.version, pilihan: [{ indeks: 0, aksi: 'tautkan', renaksi_id: idE2Parent }] }], userId))
    const dE3InvSetelahMilik = await D.getDokumen(hE3Invalid)
    const hE3Anak = await buatSimpan({ tahun: T, varian: 'STANDAR', nama: 'CEK2099 E3 Anak', nip: 'CEK2099-E3ANAK', jabatan: 'KASI E3', atasan: hE2Dir,
      rhk: rhkBaru({ rhk_intervensi: 'E2 Parent Outcome', rhk: 'E3 Child Outcome', indikator: 'E3 Child Indikator' }) })
    const dE3AnakAwal = await D.getDokumen(hE3Anak)
    const errTingkat = await tangkapPilihan(() => Cek.terapkanCek(T, [{ dokumen_id: hE3Anak, expected_version: dE3AnakAwal!.version, pilihan: [{ indeks: 0, aksi: 'tautkan', renaksi_id: idE2Parent }] }], userId))
    const dE3AnakSetelah = await D.getDokumen(hE3Anak)
    const idE3Dua = await tambahRa(T, 'program', 'CEK Program E3 Dua', null, null, 'E3 Dua Outcome', 'E3 Dua Indikator')
    const hE3A = await buatSimpan({ tahun: T, varian: 'DIREKTUR', nama: 'CEK2099 E3 A', nip: 'CEK2099-E3A', jabatan: 'DIREKTUR',
      rhk: rhkBaru({ rhk: 'E3 A Outcome', indikator: 'E3 A Indikator' }) })
    const hE3B = await buatSimpan({ tahun: T, varian: 'DIREKTUR', nama: 'CEK2099 E3 B', nip: 'CEK2099-E3B', jabatan: 'DIREKTUR',
      rhk: rhkBaru({ rhk: 'E3 B Outcome', indikator: 'E3 B Indikator' }) })
    const [dE3A, dE3B] = [await D.getDokumen(hE3A), await D.getDokumen(hE3B)]
    const errDua = await tangkapPilihan(() => Cek.terapkanCek(T, [
      { dokumen_id: hE3A, expected_version: dE3A!.version, pilihan: [{ indeks: 0, aksi: 'tautkan', renaksi_id: idE3Dua }] },
      { dokumen_id: hE3B, expected_version: dE3B!.version, pilihan: [{ indeks: 0, aksi: 'tautkan', renaksi_id: idE3Dua }] },
    ], userId))
    const [dE3ASetelah, dE3BSetelah] = [await D.getDokumen(hE3A), await D.getDokumen(hE3B)]
    ok('E3 pilihan manual tidak sah → PilihanTidakSahError dan TIDAK ADA dokumen berubah',
      errTahun instanceof Cek.PilihanTidakSahError && errMilik instanceof Cek.PilihanTidakSahError
      && errTingkat instanceof Cek.PilihanTidakSahError && errDua instanceof Cek.PilihanTidakSahError
      && dE3InvSetelahTahun?.version === dE3InvAwal!.version && dE3InvSetelahTahun.rhk[0]?.renaksi_id === null
      && dE3InvSetelahMilik?.version === dE3InvAwal!.version && dE3InvSetelahMilik.rhk[0]?.renaksi_id === null
      && dE3AnakSetelah?.version === dE3AnakAwal!.version && dE3AnakSetelah.rhk[0]?.renaksi_id === null
      && dE3ASetelah?.version === dE3A!.version && dE3ASetelah.rhk[0]?.renaksi_id === null
      && dE3BSetelah?.version === dE3B!.version && dE3BSetelah.rhk[0]?.renaksi_id === null,
      JSON.stringify({ errTahun: errTahun instanceof Error ? errTahun.message : null, errMilik: errMilik instanceof Error ? errMilik.message : null,
        errTingkat: errTingkat instanceof Error ? errTingkat.message : null, errDua: errDua instanceof Error ? errDua.message : null }))

    const idE4A = await tambahRa(T, 'program', 'CEK Program E4 A', null, null, 'E4 A Outcome', 'E4 A Indikator')
    const idE4B = await tambahRa(T, 'program', 'CEK Program E4 B', null, null, 'E4 B Outcome', 'E4 B Indikator')
    const hE4Final = await buatSimpan({ tahun: T, varian: 'DIREKTUR', nama: 'CEK2099 E4 Final', nip: 'CEK2099-E4FINAL', jabatan: 'DIREKTUR',
      rhk: rhkBaru({ rhk: 'E4 Final Outcome', indikator: 'E4 Final Indikator' }) })
    const hE4Draft = await buatSimpan({ tahun: T, varian: 'DIREKTUR', nama: 'CEK2099 E4 Draft', nip: 'CEK2099-E4DRAFT', jabatan: 'DIREKTUR',
      rhk: rhkBaru({ rhk: 'E4 Draft Outcome', indikator: 'E4 Draft Indikator' }) })
    const dE4FinalV0 = await D.getDokumen(hE4Final)
    await D.finalizeDokumen(hE4Final, dE4FinalV0!.version, userId)
    const dE4Final = await D.getDokumen(hE4Final)
    const dE4Draft = await D.getDokumen(hE4Draft)
    const resE4 = await Cek.terapkanCek(T, [
      { dokumen_id: hE4Final, expected_version: dE4Final!.version, pilihan: [{ indeks: 0, aksi: 'tautkan', renaksi_id: idE4A }] },
      { dokumen_id: hE4Draft, expected_version: dE4Draft!.version, pilihan: [{ indeks: 0, aksi: 'tautkan', renaksi_id: idE4B }] },
    ], userId)
    const dE4FinalBaru = await D.getDokumen(hE4Final)
    const dE4DraftBaru = await D.getDokumen(hE4Draft)
    ok('E4 dokumen FINAL → terkunci tanpa perubahan; dokumen lain tetap berhasil',
      resE4.hasil[0]?.status === 'terkunci' && resE4.hasil[1]?.status === 'berhasil'
      && dE4FinalBaru?.version === dE4Final!.version && dE4FinalBaru.status === 'FINAL' && dE4FinalBaru.rhk[0]?.renaksi_id === null
      && dE4DraftBaru?.version === dE4Draft!.version + 1 && dE4DraftBaru.rhk[0]?.renaksi_id === idE4B,
      JSON.stringify({ hasil: resE4.hasil, final: dE4FinalBaru?.rhk[0]?.renaksi_id, draft: dE4DraftBaru?.rhk[0]?.renaksi_id }))

    const idE5 = await tambahRa(T, 'program', 'CEK Program E5', null, null, 'E5 Outcome', 'E5 Indikator')
    const hE5 = await buatSimpan({ tahun: T, varian: 'DIREKTUR', nama: 'CEK2099 E5', nip: 'CEK2099-E5', jabatan: 'DIREKTUR',
      rhk: rhkBaru({ rhk: 'E5 Doc Outcome', indikator: 'E5 Doc Indikator' }) })
    const dE5V1 = await D.getDokumen(hE5)
    const inpE5 = Cek.inputSimpanDari(dE5V1 as unknown as Parameters<typeof Cek.inputSimpanDari>[0], {}, dE5V1!.version)
    await D.saveDokumen(hE5, { ...inpE5, ikhtisar: 'diubah' }, userId)
    const dE5V2 = await D.getDokumen(hE5)
    const resE5Basi = await Cek.terapkanCek(T, [{ dokumen_id: hE5, expected_version: dE5V1!.version, pilihan: [{ indeks: 0, aksi: 'tautkan', renaksi_id: idE5 }] }], userId)
    const dE5SetelahBasi = await D.getDokumen(hE5)
    const resE5Segar = await Cek.terapkanCek(T, [{ dokumen_id: hE5, expected_version: dE5V2!.version, pilihan: [{ indeks: 0, aksi: 'tautkan', renaksi_id: idE5 }] }], userId)
    const dE5Baru = await D.getDokumen(hE5)
    ok('E5 expected_version basi → bentrok tanpa perubahan; versi segar dipakai saveDokumen',
      resE5Basi.hasil[0]?.status === 'bentrok' && resE5Basi.hasil[0].version === dE5V2!.version
      && dE5SetelahBasi?.version === dE5V2!.version && dE5SetelahBasi.ikhtisar === 'diubah' && dE5SetelahBasi.rhk[0]?.renaksi_id === null
      && resE5Segar.hasil[0]?.status === 'berhasil' && dE5Baru?.version === dE5V2!.version + 1 && dE5Baru.rhk[0]?.renaksi_id === idE5,
      JSON.stringify({ basi: resE5Basi.hasil[0], segar: resE5Segar.hasil[0], v: [dE5V1?.version, dE5V2?.version, dE5Baru?.version] }))

    const idE6Induk = await tambahRa(T, 'program', 'CEK Program E6 Induk', null, null, 'E6 Parent Outcome', 'E6 Parent Indikator')
    const idE6 = await tambahRa(T, 'kegiatan', 'CEK Program E6 Induk', 'CEK Kegiatan E6', null, 'E6 Outcome', 'E6 Indikator', idE6Induk)
    const hE6Induk = await buatSimpan({ tahun: T, varian: 'DIREKTUR', nama: 'CEK2099 E6 Induk', nip: 'CEK2099-E6INDUK', jabatan: 'DIREKTUR',
      rhk: rhkBaru({ rhk: 'E6 Parent Outcome', indikator: 'E6 Parent Indikator' }) })
    const tDasarE6 = tabelSeperti('STANDAR')
    const hIsiE6 = isiDariImpor(tDasarE6 as unknown as BentukBerperan, [{
      rhk_intervensi: 'E6 Parent Outcome', rhk: 'E6 Outcome', indikator: 'E6 Indikator', cara_hitung: 'Akumulatif', target_tahunan: '9', tw: ['1', '1', '1', '1'],
    }], 100)
    if (!hIsiE6.ok) throw new Error('E6 isi tabel gagal: ' + hIsiE6.pesan)
    const tE6 = bacaTabelCustom({ ...tDasarE6, ...hIsiE6.bentuk })
    const hE6 = await buatSimpan({ tahun: T, varian: 'CUSTOM', nama: 'CEK2099 E6 Custom', nip: 'CEK2099-E6', jabatan: 'DIREKTUR',
      atasan: hE6Induk, tabel_custom: tE6 })
    const dE6Awal = await D.getDokumen(hE6)
    const resE6 = await Cek.terapkanCek(T, [{ dokumen_id: hE6, expected_version: dE6Awal!.version, pilihan: [{ indeks: 0, aksi: 'samakan' }] }], userId)
    const dE6Baru = await D.getDokumen(hE6)
    const tE6Baru = bacaTabelCustom(dE6Baru?.tabel_custom)
    const itemE6 = itemDariTabel(tE6Baru)[0]
    const kolRhkE6 = tE6Baru.peran.rhk
    const dokE6Cek = (await D.bacaDokCekTahun(T)).find(d => d.id === hE6)
    const raE6Cek = await R.bacaRenaksiUntukIki(T)
    const petaE6 = petaPemakaianBaris(await D.bacaDokCekTahun(T), raE6Cek)
    const hE6Lain = await buatSimpan({ tahun: T, varian: 'DIREKTUR', nama: 'CEK2099 E6 Lain', nip: 'CEK2099-E6LAIN', jabatan: 'DIREKTUR',
      rhk: rhkBaru({ rhk: 'E6 Lain Outcome', indikator: 'E6 Lain Indikator' }) })
    const dE6LainAwal = await D.getDokumen(hE6Lain)
    const errE6Lain = await tangkapPilihan(() => Cek.terapkanCek(T, [{ dokumen_id: hE6Lain, expected_version: dE6LainAwal!.version, pilihan: [{ indeks: 0, aksi: 'tautkan', renaksi_id: idE6 }] }], userId))
    const dE6LainSetelah = await D.getDokumen(hE6Lain)
    const peranTidakLengkap = { ...tE6.peran } as Record<string, number>
    delete peranTidakLengkap.rhk; delete peranTidakLengkap.indikator
    const tE6Tanpa = bacaTabelCustom({ ...tE6, peran: peranTidakLengkap })
    const hE6Tanpa = await buatSimpan({ tahun: T, varian: 'CUSTOM', nama: 'CEK2099 E6 Tanpa', nip: 'CEK2099-E6TANPA', jabatan: 'DIREKTUR', tabel_custom: tE6Tanpa })
    const dE6TanpaAwal = await D.getDokumen(hE6Tanpa)
    const tabelTanpaAwal = JSON.stringify(bacaTabelCustom(dE6TanpaAwal?.tabel_custom).rows)
    const errE6Tanpa = await tangkapPilihan(() => Cek.terapkanCek(T, [{ dokumen_id: hE6Tanpa, expected_version: dE6TanpaAwal!.version, pilihan: [{ indeks: 0, aksi: 'samakan' }] }], userId))
    const dE6TanpaBaru = await D.getDokumen(hE6Tanpa)
    ok('E6 CUSTOM berperan lengkap: samakan menulis sel + rid anchor, terbaca pemakaian; CUSTOM tanpa peran tidak berubah',
      resE6.hasil[0]?.status === 'berhasil' && resE6.hasil[0].samakan === 1
      && dE6Baru?.version === dE6Awal!.version + 1 && itemE6?.renaksi_id === idE6
      && itemE6.target_tahunan === '10%' && itemE6.tw.join(',') === '2%,3%,2%,3%'
      && (kolRhkE6 !== undefined && tE6Baru.rows[itemE6.baris - 1]?.[kolRhkE6]?.rid === idE6)
      && dokE6Cek?.kartu[0]?.renaksi_id === idE6 && petaE6.pemilik.get(idE6)?.dokumen_id === hE6
      && errE6Lain instanceof Cek.PilihanTidakSahError && dE6LainSetelah?.version === dE6LainAwal!.version && dE6LainSetelah.rhk[0]?.renaksi_id === null
      && errE6Tanpa instanceof Cek.PilihanTidakSahError && dE6TanpaBaru?.version === dE6TanpaAwal!.version
      && JSON.stringify(bacaTabelCustom(dE6TanpaBaru?.tabel_custom).rows) === tabelTanpaAwal,
      JSON.stringify({ hasil: resE6.hasil[0], item: itemE6, dok: dokE6Cek?.kartu[0], pemilik: petaE6.pemilik.get(idE6),
        errLain: errE6Lain instanceof Error ? errE6Lain.message : null, errTanpa: errE6Tanpa instanceof Error ? errE6Tanpa.message : null }))

    const [dE2Snap] = await k.query('SELECT pemicu, versi_ke FROM iki_versi WHERE id = ?', [resE2.hasil[0]?.versi_id]) as [Array<{ pemicu: string; versi_ke: number }>, unknown]
    const vSebelumUndo = await D.getDokumen(hE2Child)
    await D.restoreVersi(hE2Child, Number(resE2.hasil[0]?.versi_id), userId)
    const dE2Undo = await D.getDokumen(hE2Child)
    ok('E7 terapkanCek menyimpan snapshot CEK_RENAKSI; restore versi mengembalikan isi sebelum terapkan',
      typeof resE2.hasil[0]?.versi_id === 'number' && resE2.hasil[0].versi_id > 0
      && dE2Snap[0]?.pemicu === 'CEK_RENAKSI' && dE2Snap[0].versi_ke >= 1
      && dE2Undo?.rhk[0]?.renaksi_id === null && dE2Undo?.rhk[0]?.rhk === 'E2 Child Outcome'
      && dE2Undo?.rhk[0]?.target_tahunan !== '10%' && dE2Undo!.version !== vSebelumUndo!.version,
      JSON.stringify({ versiId: resE2.hasil[0]?.versi_id, snap: dE2Snap[0], rid: dE2Undo?.rhk[0]?.renaksi_id, v: [vSebelumUndo?.version, dE2Undo?.version] }))

    console.log('\nE8. Route API cek-renaksi (kotak pasir 2099)')
    const { NextRequest } = await import('next/server')
    const { tanganiLaporanCek } = await import('../app/api/iki/cek-renaksi/route')
    const { tanganiTerapkan } = await import('../app/api/iki/cek-renaksi/terapkan/route')
    const { tanganiExportCek } = await import('../app/api/iki/cek-renaksi/export/route')
    const { tanganiBatalFinal } = await import('../app/api/iki/[id]/finalize/route')
    const { bersihkanCacheIzin } = await import('../lib/data/menu-access')
    await k.query("DELETE FROM menu_user_access WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'uji.cek.%')")
    await k.query("DELETE FROM users WHERE username LIKE 'uji.cek.%'")
    await k.query(`INSERT INTO users (username, email, password_hash, role, status, nama_lengkap) VALUES
      ('uji.cek.admin', 'uji.cek.admin@lokal', 'x', 'ADMIN', 'AKTIF', 'Uji Cek Admin'),
      ('uji.cek.lihat', 'uji.cek.lihat@lokal', 'x', 'PROGRAM', 'AKTIF', 'Uji Cek Lihat')`)
    const [barisUser] = await k.query("SELECT id, username FROM users WHERE username LIKE 'uji.cek.%'") as [Array<{ id: number; username: string }>, unknown]
    const idU = (nama: string) => Number(barisUser.find(b => b.username === nama)?.id ?? 0)
    await k.query("INSERT INTO menu_user_access (user_id, app_key, menu_key, izin) VALUES (?, 'iki', 'iki.dokumen', 'LIHAT'), (?, 'iki', 'iki.unduh', 'TIDAK')", [idU('uji.cek.lihat'), idU('uji.cek.lihat')])
    bersihkanCacheIzin()
    const sesiAdmin = { userId: idU('uji.cek.admin'), username: 'uji.cek.admin', role: 'ADMIN' }
    const sesiLihat = { userId: idU('uji.cek.lihat'), username: 'uji.cek.lihat', role: 'PROGRAM' }
    const mintaPost = (url: string, body: unknown) => new NextRequest(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
    const urlTerap = 'http://localhost/api/iki/cek-renaksi/terapkan'
    const idE8 = await tambahRa(T, 'program', 'CEK Program E8', null, null, 'E8 Outcome', 'E8 Indikator')
    const hE8 = await buatSimpan({ tahun: T, varian: 'DIREKTUR', nama: 'CEK2099 E8', nip: 'CEK2099-E8', jabatan: 'DIREKTUR',
      rhk: rhkBaru({ rhk: 'E8 Doc Outcome', indikator: 'E8 Doc Indikator' }) })
    const dE8 = await D.getDokumen(hE8)
    const kirimTerap = (sesi: typeof sesiAdmin, body: unknown) => tanganiTerapkan(mintaPost(urlTerap, body), sesi)
    const bodiSah = (expected_version: number, renaksi_id: number) => ({
      tahun: T, dokumen: [{ dokumen_id: hE8, expected_version, pilihan: [{ index: 0, aksi: 'tautkan', renaksi_id }] }],
    })
    const resE8Lihat = await kirimTerap(sesiLihat, bodiSah(dE8!.version, idE8))
    const jE8Lihat = await resE8Lihat.json() as { code?: string; message?: string }
    const dE8SetelahLihat = await D.getDokumen(hE8)
    ok('E8a route terapkan 403 untuk pemeran yang hanya Lihat di menu Dokumen (tanpa menulis)',
      resE8Lihat.status === 403 && jE8Lihat.code === 'MENU_BACA_SAJA'
      && dE8SetelahLihat?.version === dE8!.version && dE8SetelahLihat.rhk[0]?.renaksi_id === null,
      JSON.stringify({ status: resE8Lihat.status, j: jE8Lihat, v: dE8SetelahLihat?.version }))

    const resE8Tahun = await kirimTerap(sesiAdmin, bodiSah(dE8!.version, idSama))
    const jE8Tahun = await resE8Tahun.json() as { code?: string; message?: string }
    const resE8Manual = await kirimTerap(sesiAdmin, bodiSah(dE8!.version, idE1))
    const jE8Manual = await resE8Manual.json() as { code?: string; message?: string }
    const dE8SetelahTolak = await D.getDokumen(hE8)
    ok('E8b route terapkan 400 PILIHAN_TIDAK_SAH: baris Renaksi tahun lain & baris milik dokumen lain ditolak server',
      resE8Tahun.status === 400 && jE8Tahun.code === 'PILIHAN_TIDAK_SAH'
      && resE8Manual.status === 400 && jE8Manual.code === 'PILIHAN_TIDAK_SAH'
      && dE8SetelahTolak?.version === dE8!.version && dE8SetelahTolak.rhk[0]?.renaksi_id === null,
      JSON.stringify({ tahun: [resE8Tahun.status, jE8Tahun.code], manual: [resE8Manual.status, jE8Manual.code], v: dE8SetelahTolak?.version }))

    const resE8Bentrok = await kirimTerap(sesiAdmin, bodiSah(dE8!.version - 1, idE8))
    const jE8Bentrok = await resE8Bentrok.json() as { ok?: boolean; hasil?: { status?: string; version?: number }[] }
    const dE8SetelahBentrok = await D.getDokumen(hE8)
    const resE8Ok = await kirimTerap(sesiAdmin, bodiSah(dE8!.version, idE8))
    const jE8Ok = await resE8Ok.json() as { ok?: boolean; hasil?: { status?: string; versi_id?: number; version?: number }[] }
    const dE8Baru = await D.getDokumen(hE8)
    ok('E8c route terapkan: versi basi → hasil bentrok tanpa menimpa; versi segar → berhasil + versi_id untuk undo',
      resE8Bentrok.status === 200 && jE8Bentrok.ok === true && jE8Bentrok.hasil?.[0]?.status === 'bentrok'
      && jE8Bentrok.hasil[0].version === dE8!.version && dE8SetelahBentrok?.version === dE8!.version
      && dE8SetelahBentrok.rhk[0]?.renaksi_id === null
      && resE8Ok.status === 200 && jE8Ok.ok === true && jE8Ok.hasil?.[0]?.status === 'berhasil'
      && typeof jE8Ok.hasil[0].versi_id === 'number' && (jE8Ok.hasil[0].versi_id ?? 0) > 0
      && dE8Baru?.rhk[0]?.renaksi_id === idE8 && dE8Baru.version === dE8!.version + 1,
      JSON.stringify({ bentrok: jE8Bentrok.hasil?.[0], ok: jE8Ok.hasil?.[0], v: [dE8?.version, dE8Baru?.version] }))

    const resE8Get = await tanganiLaporanCek(new NextRequest(`http://localhost/api/iki/cek-renaksi?tahun=${T}`), sesiLihat)
    const jE8Get = await resE8Get.json() as { ok?: boolean; tahun?: string; dokumen?: unknown[] }
    const urlEkspor = (format: string) => new NextRequest(`http://localhost/api/iki/cek-renaksi/export?tahun=${T}&format=${format}`)
    const resE8EksporTutup = await tanganiExportCek(urlEkspor('xlsx'), sesiLihat)
    const jE8EksporTutup = await resE8EksporTutup.json() as { code?: string }
    const resE8Xlsx = await tanganiExportCek(urlEkspor('xlsx'), sesiAdmin)
    const bytesXlsx = new Uint8Array(await resE8Xlsx.arrayBuffer())
    const resE8Pdf = await tanganiExportCek(urlEkspor('pdf'), sesiAdmin)
    const bytesPdf = new Uint8Array(await resE8Pdf.arrayBuffer())
    const teksPdf = new TextDecoder().decode(bytesPdf.slice(0, 5))
    ok('E8d route export: menu Unduh ditutup → 403; Admin dapat Excel (PK) & PDF (%PDF) sebagai lampiran',
      resE8Get.status === 200 && jE8Get.ok === true && jE8Get.tahun === T && Array.isArray(jE8Get.dokumen)
      && resE8EksporTutup.status === 403 && jE8EksporTutup.code === 'MENU_TERTUTUP'
      && resE8Xlsx.status === 200 && bytesXlsx[0] === 0x50 && bytesXlsx[1] === 0x4B
      && (resE8Xlsx.headers.get('content-disposition') ?? '').includes(`Cek_Renaksi_IKI_${T}.xlsx`)
      && resE8Pdf.status === 200 && teksPdf === '%PDF-'
      && (resE8Pdf.headers.get('content-type') ?? '').includes('application/pdf'),
      JSON.stringify({ get: resE8Get.status, tutup: [resE8EksporTutup.status, jE8EksporTutup.code], xlsx: [resE8Xlsx.status, bytesXlsx.length], pdf: [resE8Pdf.status, teksPdf, bytesPdf.length] }))

    const resE8Batal = await tanganiBatalFinal(
      new NextRequest(`http://localhost/api/iki/${hE4Final}/finalize`, { method: 'DELETE' }), sesiLihat, String(hE4Final))
    const jE8Batal = await resE8Batal.json() as { message?: string }
    const dE8Final = await D.getDokumen(hE4Final)
    ok('E8e batalkan final oleh non-Admin → 403 dan dokumen tetap FINAL',
      resE8Batal.status === 403 && (jE8Batal.message ?? '').includes('Hanya Admin') && dE8Final?.status === 'FINAL',
      JSON.stringify({ status: resE8Batal.status, j: jE8Batal, statusDok: dE8Final?.status }))
  } finally {
    await bersih()
    await k.end()
  }
}

console.log('\nF. Route API cek-renaksi (statis + skema)')
const Sx2 = await import('../lib/data/iki-schemas')
const srcGet = readFileSync(new URL('../app/api/iki/cek-renaksi/route.ts', import.meta.url), 'utf8')
const srcPost = readFileSync(new URL('../app/api/iki/cek-renaksi/terapkan/route.ts', import.meta.url), 'utf8')
const srcDataCek = readFileSync(new URL('../lib/data/iki-cek-renaksi.ts', import.meta.url), 'utf8')
const urut = (src: string, ...needles: string[]) => {
  const pos = needles.map(n => src.indexOf(n))
  return pos.every(p => p >= 0) && pos.every((p, i) => i === 0 || p > pos[i - 1])
}
ok('F1 GET: guard < ikiRateLimit < query schema; hanya baca, tanpa penulisan',
  urut(srcGet, 'await guard()', 'ikiRateLimit(session.userId, \'cek-renaksi\', 10)', 'CekRenaksiQuerySchema.safeParse')
  && srcGet.includes('muatLaporanCek') && srcGet.includes("export const dynamic = 'force-dynamic'")
  && srcGet.includes('NextResponse.json({ ok: true, ...laporan })')
  && !srcGet.includes('writeAuditLog') && !srcGet.includes('saveDokumen') && !srcGet.includes('withTransaction') && !/\b(INSERT|UPDATE|DELETE)\b/i.test(srcGet),
  JSON.stringify({ urut: urut(srcGet, 'await guard()', 'ikiRateLimit(session.userId, \'cek-renaksi\', 10)', 'CekRenaksiQuerySchema.safeParse') }))
ok('F2 POST: guard < tolakKecualiEdit(dokumen) < ikiRateLimit < safeParse < terapkanCek; audit IKI_UPDATE Cek Renaksi',
  urut(srcPost, 'await guard()', "tolakKecualiEdit(session, 'dokumen')", 'ikiRateLimit(session.userId, \'cek-renaksi-terapkan\', 5)', 'TerapkanCekSchema.safeParse', 'terapkanCek(')
  && !srcPost.includes('saveDokumen') && !srcPost.includes("@/lib/data/db") && !/\b(INSERT|UPDATE|DELETE)\b/i.test(srcPost)
  && srcPost.includes('writeAuditLog') && srcPost.includes("eventType: 'IKI_UPDATE'") && srcPost.includes('Cek Renaksi '),
  JSON.stringify({ urut: urut(srcPost, 'await guard()', "tolakKecualiEdit(session, 'dokumen')", 'ikiRateLimit(session.userId, \'cek-renaksi-terapkan\', 5)', 'TerapkanCekSchema.safeParse', 'terapkanCek(') }))
const dok101 = Array.from({ length: 101 }, (_, i) => ({ dokumen_id: i + 1, expected_version: 0, pilihan: [] }))
const pilih501 = Array.from({ length: 501 }, () => ({ index: 0, aksi: 'biarkan' as const }))
ok('F3 route GET bukan penulis; skema menolak index negatif, aksi asing, dokumen > 100, pilihan > 500',
  srcGet.includes('export async function GET') && !/export async function (POST|PUT|PATCH|DELETE)/.test(srcGet)
  && Sx2.CekRenaksiQuerySchema.safeParse({ tahun: '2027' }).success && !Sx2.CekRenaksiQuerySchema.safeParse({ tahun: '1999' }).success
  && !Sx2.PilihanCekSchema.safeParse({ index: -1, aksi: 'samakan' }).success
  && !Sx2.PilihanCekSchema.safeParse({ index: 0, aksi: 'hapus' }).success
  && Sx2.PilihanCekSchema.safeParse({ index: 0, aksi: 'biarkan' }).success
  && !Sx2.TerapkanCekSchema.safeParse({ tahun: '2027', dokumen: [] }).success
  && Sx2.TerapkanCekSchema.safeParse({ tahun: '2027', dokumen: [{ dokumen_id: 1, expected_version: 0, pilihan: [{ index: 0, aksi: 'biarkan' }] }] }).success
  && !Sx2.TerapkanCekSchema.safeParse({ tahun: '2027', dokumen: dok101 }).success
  && !Sx2.TerapkanCekSchema.safeParse({ tahun: '2027', dokumen: [{ dokumen_id: 1, expected_version: 0, pilihan: pilih501 }] }).success)
ok('F4 PilihanTidakSahError → 400 PILIHAN_TIDAK_SAH; konflik/final ditangani hasil per dokumen',
  srcPost.includes('err instanceof PilihanTidakSahError') && srcPost.includes("code: 'PILIHAN_TIDAK_SAH'")
  && /PilihanTidakSahError[\s\S]*?status:\s*400/.test(srcPost)
  && !srcPost.includes('IkiVersionConflictError') && !srcPost.includes('IkiFinalError')
  && srcDataCek.includes('err instanceof IkiVersionConflictError') && srcDataCek.includes('err instanceof IkiFinalError'))

console.log('\nG. UI panel cek Renaksi — Opsi 1 laporan (statis)')
const srcIkiClient = readFileSync(new URL('../app/(dashboard)/iki/iki-client.tsx', import.meta.url), 'utf8')
const srcPanel = readFileSync(new URL('../app/(dashboard)/iki/CekRenaksiPanel.tsx', import.meta.url), 'utf8')
const srcLap = readFileSync(new URL('../app/(dashboard)/iki/_components/CekRenaksiLaporan.tsx', import.meta.url), 'utf8')
const srcPicker = readFileSync(new URL('../app/(dashboard)/iki/_components/PilihBarisRenaksi.tsx', import.meta.url), 'utf8')
const srcPer = readFileSync(new URL('../app/(dashboard)/iki/_components/CekRenaksiPerDokumen.tsx', import.meta.url), 'utf8')
const srcKlien = readFileSync(new URL('../app/(dashboard)/iki/_lib/cek-renaksi-klien.ts', import.meta.url), 'utf8')
const srcGlobals = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8')
ok('G1 iki-client memuat tombol Cek isian vs Renaksi dan CekRenaksiPanel',
  srcIkiClient.includes("import CekRenaksiPanel from './CekRenaksiPanel'")
  && srcIkiClient.includes('Cek isian vs Renaksi {tahun}')
  && srcIkiClient.includes('cekOpen && <CekRenaksiPanel tahun={tahun} role={role}')
  && srcIkiClient.includes('const [cekOpen, setCekOpen] = useState(false)'))
ok('G2 CekRenaksiPanel memanggil /api/iki/cek-renaksi?tahun= dan memisahkan res.json() dalam try/catch',
  srcPanel.includes('/api/iki/cek-renaksi?tahun=')
  && /try\s*\{\s*json = await res\.json\(\);\s*\}\s*catch/.test(srcPanel)
  && /try\s*\{[\s\S]*?await fetch\(/.test(srcPanel)
  && srcPanel.includes('muatLaporan') === false && srcPanel.includes('api/iki/cek-renaksi/terapkan') === false)
ok('G3 CekRenaksiLaporan memakai confirmDialog, toast, PrimaButton; tanpa window.confirm/alert/title=',
  srcLap.includes('confirmDialog') && srcLap.includes('toast.') && srcLap.includes('PrimaButton')
  && srcLap.includes('confirmDialog({') && !srcLap.includes('window.confirm') && !srcLap.includes('window.alert')
  && !/\balert\(/.test(srcLap) && !/\btitle=/.test(srcLap)
  && srcPicker.includes('PrimaButton') && !srcPicker.includes('window.confirm') && !/\btitle=/.test(srcPicker))
ok('G4 Batalkan final hanya di balik bolehBatalkanFinal dan memanggil DELETE /api/iki/<id>/finalize',
  srcLap.includes('bolehBatalkanFinal &&') && srcLap.includes('Batalkan final')
  && srcLap.includes('batalFinalDokumenTerpilih(doc, laporan.tahun)')
  && srcKlien.includes('jalankanBatalFinal(doc.id)')
  && srcKlien.includes("fetch(`/api/iki/${id}/finalize`, { method: 'DELETE' })"))
ok('G5 picker hanya menawarkan kartu.calon, menolak terpakai, pilihan manual mengirim renaksi_id',
  srcPicker.includes('kartu.calon.includes(r.renaksi_id)') && srcPicker.includes('terpakai.has(r.renaksi_id)')
  && srcPicker.includes('disabled={dipakai}') && srcPicker.includes('onPilih(pilihan)')
  && srcLap.includes('renaksi_id: manualId') && srcLap.includes('const pemilik = useMemo')
  && srcKlien.includes('export function petaPemilik') && srcKlien.includes('peta.set')
  && srcLap.includes("import PilihBarisRenaksi from './PilihBarisRenaksi'")
  && srcDataCek.includes('sahSemuaPilihanManual('))
const blokCek = (() => {
  const a = srcGlobals.indexOf('/* iki-cek mulai')
  const b = srcGlobals.indexOf('/* iki-cek selesai */')
  return a >= 0 && b > a ? srcGlobals.slice(a, b) : ''
})()
ok('G6 blok .iki-cek-* di globals.css tidak memuat hex baru',
  blokCek.length > 0 && blokCek.includes('.iki-cek-panel') && !/#[0-9a-f]{6}/i.test(blokCek))
ok('G7 PilihBarisRenaksi dipakai di kedua tampilan (Laporan dan PerDokumen) — komponen yang sama',
  srcLap.includes("import PilihBarisRenaksi from './PilihBarisRenaksi'") && srcLap.includes('<PilihBarisRenaksi')
  && srcPer.includes("import PilihBarisRenaksi from './PilihBarisRenaksi'") && srcPer.includes('<PilihBarisRenaksi')
  && srcPicker.includes('kartu.calon.includes'))

console.log('\nH. UI cek Renaksi — Opsi 2 modal per dokumen (statis)')
ok('H1 CekRenaksiPerDokumen memakai PilihBarisRenaksi sama dan radio aksi per status',
  srcPer.includes("import PilihBarisRenaksi from './PilihBarisRenaksi'") && srcPer.includes('<PilihBarisRenaksi')
  && srcPer.includes("label: 'Samakan + tautkan'") && srcPer.includes("label: 'Tautkan saja'")
  && srcPer.includes("label: 'Biarkan'") && srcPer.includes("label: 'Tautkan'")
  && srcPer.includes('type="radio"') && srcPer.includes('role="radiogroup"'))
const bagianSimpan = srcPer.slice(srcPer.indexOf('async function simpanDokumen'), srcPer.indexOf('async function batalkanFinal'))
ok('H2 Simpan dokumen ini hanya POST satu dokumen dan mengambil version segar lewat GET /api/iki/<id>',
  srcPer.includes('Simpan dokumen ini')
  && bagianSimpan.includes('await fetch(`/api/iki/${doc.id}`)')
  && bagianSimpan.includes('const versiSegar = detail.data?.version')
  && bagianSimpan.includes('expected_version: versiSegar')
  && bagianSimpan.includes('kirimTerapkanCek(laporan.tahun, [{')
  && bagianSimpan.indexOf('await fetch(`/api/iki/${doc.id}`)') >= 0
  && bagianSimpan.indexOf('await fetch(`/api/iki/${doc.id}`)') < bagianSimpan.indexOf('kirimTerapkanCek(laporan.tahun, [{')
  && !bagianSimpan.includes('dokumen.map'))
ok('H3 dokumen FINAL tidak punya input pilihan aktif; Batalkan final hanya untuk bolehBatalkanFinal',
  srcPer.includes("if (doc.status !== 'DRAFT' || !doc.customLengkap) return []")
  && srcPer.includes("aktif.status !== 'DRAFT' ?")
  && srcPer.includes("aktif.status === 'FINAL' &&")
  && srcPer.includes('bolehBatalkanFinal &&') && srcPer.includes('Batalkan final')
  && srcPer.includes('batalFinalDokumenTerpilih(doc, laporan.tahun)'))
ok('H4 tanpa window.confirm/alert/title=; tombol utama PrimaButton; toast dan confirmDialog dipakai',
  !srcPer.includes('window.confirm') && !srcPer.includes('window.alert') && !/\balert\(/.test(srcPer)
  && !/\btitle=/.test(srcPer) && srcPer.includes('PrimaButton')
  && srcPer.includes('toast.') && srcPer.includes('confirmDialog({'))
ok('H5 CekRenaksiPanel menukar Laporan/PerDokumen tanpa fetch ulang',
  srcPanel.includes("useState<'laporan' | 'dokumen'>('laporan')")
  && srcPanel.includes("import CekRenaksiPerDokumen from './_components/CekRenaksiPerDokumen'")
  && srcPanel.includes("onClick={() => setTampilan('laporan')}>Laporan</button>")
  && srcPanel.includes("onClick={() => setTampilan('dokumen')}>Per dokumen</button>")
  && srcPanel.includes("tampilan === 'laporan' ?")
  && srcPanel.includes('<CekRenaksiPerDokumen')
  && (srcPanel.match(/fetch\(/g) ?? []).length === 1)
const bagianBiarkan = srcPer.slice(srcPer.indexOf('function biarkanSemua'), srcPer.indexOf('function pilihManual'))
ok('H6 Biarkan semua mematikan centang bawaan (beda/belum tertaut/manual), bukan hanya pilihan yang sudah disentuh',
  bagianBiarkan.includes("p.status === 'beda' || p.status === 'belum_tertaut' || pilih?.manual === true")
  && !bagianBiarkan.includes('?.aksi &&'), JSON.stringify(bagianBiarkan.slice(0, 200)))

console.log('\nI. Tindak lanjut cek Renaksi (unit + statis)')
{
  const bebas = dok(90, {
    kedalaman: 2, induk_id: 2, kartu: [
      kartu(0, { kode: 'K1', rhk_intervensi: 'Meningkatnya pelayanan rujukan', rhk: 'Meningkatnya pelayanan hemodialisis', indikator: 'Jumlah tindakan hemodialisis' }),
      kartu(1, { kode: 'K2', rhk_intervensi: 'Meningkatnya pelayanan rujukan', rhk: 'Meningkatnya pelayanan gawat darurat', indikator: 'Persentase pasien gawat darurat' }),
    ],
  })
  const doks = [direktur, wadir, bebas]
  const sah = { dokumen_id: 90, indeks: 0, renaksi_id: 50 }
  const hBatch = sahSemuaPilihanManual(doks, [sah], RENAKSI)
  const hBentrok = sahSemuaPilihanManual(doks, [sah, { dokumen_id: 90, indeks: 1, renaksi_id: 50 }], RENAKSI)
  const hMilik = sahSemuaPilihanManual(doks, [sah, { ...sah, renaksi_id: 20 }], RENAKSI)
  const hKartu = sahSemuaPilihanManual(doks, [sah, { ...sah, indeks: 9 }], RENAKSI)
  ok('I1 sahSemuaPilihanManual satu analisis: set sah lolos; bentrok, baris dimiliki, kartu asing ditolak',
    hBatch.ok === true && hBentrok.ok === false && hMilik.ok === false && hKartu.ok === false
    && sahPilihanManual(doks, 90, 0, 50, RENAKSI) === true,
    JSON.stringify({ batch: hBatch, bentrok: hBentrok, milik: hMilik, kartu: hKartu }))
}
{
  const dokLap = {
    id: 1, jabatan: 'KEPALA BAGIAN', nama: 'Uji', nip: '1', status: 'DRAFT', varian: 'STANDAR', jenis: 'MURNI',
    pucuk: false, kedalaman: 1, induk_id: null, customLengkap: true, version: 1,
    ringkas: { kartu: 1, cocok: 0, beda: 1, belum_tertaut: 0, tidak_ketemu: 0, ambigu: 0, tingkat_belum_pasti: 0, peran_belum_ditandai: 0 },
    pasangan: [{
      kartu: { indeks: 0, kode: 'K1', rhk: 'RHK IKI', indikator: 'Indikator IKI' }, status: 'beda', renaksi_id: 7, calon: [7],
      kolom: [
        { label: 'Target tahunan', kartu: '1', renaksi: '10%', beda: true },
        { label: 'RHK (outcome)', kartu: 'Sama', renaksi: 'Sama', beda: false },
      ],
    }],
  }
  const laporanUji = {
    tahun: '2099', dokumen: [dokLap],
    ringkas: { dokumen: 1, draft: 1, final: 0, kartu: 1, cocok: 0, beda: 1, belum_tertaut: 0, tidak_ketemu: 0, ambigu: 0, tingkat_belum_pasti: 0, peran_belum_ditandai: 0 },
    renaksi: [],
  } as unknown as LaporanCek
  const cSamakan = contohSelisihTerap(laporanUji, [{ dokumen_id: 1, pilihan: [{ index: 0, aksi: 'samakan' }] }])
  const cBiarkan = contohSelisihTerap(laporanUji, [{ dokumen_id: 1, pilihan: [{ index: 0, aksi: 'biarkan' }] }])
  const cTautkan = contohSelisihTerap(laporanUji, [{ dokumen_id: 1, pilihan: [{ index: 0, aksi: 'tautkan' }] }])
  ok('I2 contohSelisihTerap menyebut selisih nyata yang akan ditimpa; nol untuk biarkan & tautkan saja',
    cSamakan.total === 1 && cSamakan.baris.length === 1 && cSamakan.baris[0].includes('KEPALA BAGIAN')
    && cSamakan.baris[0].includes('K1') && cSamakan.baris[0].includes('Target tahunan')
    && cSamakan.baris[0].includes('10%') && cBiarkan.total === 0 && cBiarkan.baris.length === 0
    && cTautkan.total === 0 && cTautkan.baris.length === 0,
    JSON.stringify({ cSamakan, cBiarkan, cTautkan }))
  const Ekspor = await import('../lib/iki/export-cek-renaksi')
  const aoa = Ekspor.aoaCekRenaksi(laporanUji)
  const xlsx = await Ekspor.buildCekRenaksiExcelBytes(laporanUji)
  const pdf = await Ekspor.buildCekRenaksiPdfBytes(laporanUji)
  const bX = new Uint8Array(xlsx), bP = new Uint8Array(pdf)
  ok('I3 ekspor Excel & PDF: AOA memuat kepala+baris, berkas PK/%PDF valid',
    aoa[3]?.[0] === 'Jabatan' && aoa[4]?.[0] === 'KEPALA BAGIAN' && aoa[4]?.[7] === 'Beda'
    && aoa[4]?.[10]?.includes('Target tahunan') && bX[0] === 0x50 && bX[1] === 0x4B
    && new TextDecoder().decode(bP.slice(0, 5)) === '%PDF-' && bP.length > 500,
    JSON.stringify({ aoa: aoa.slice(3, 5), xlen: bX.length, plen: bP.length }))
}
{
  const srcCocok = readFileSync(new URL('../lib/iki/cocokkan-impor.ts', import.meta.url), 'utf8')
  const srcEksporRoute = readFileSync(new URL('../app/api/iki/cek-renaksi/export/route.ts', import.meta.url), 'utf8')
  const srcEditor2 = readFileSync(new URL('../app/(dashboard)/iki/[id]/editor-client.tsx', import.meta.url), 'utf8')
  ok('I4 cocokkan-impor memakai kunciBarisRenaksi inti yang sama (tanpa kunci lokal duplikat)',
    srcCocok.includes("from './pasangkan-renaksi'") && srcCocok.includes('kunciBarisRenaksi(')
    && !srcCocok.includes('kunciNamaRenaksi') && !srcCocok.includes('const kunci ='))
  ok('I5 route export: guard < tolakKecualiLihat(unduh) < rate limit < schema; audit IKI_DOWNLOAD; xlsx/pdf saja',
    urut(srcEksporRoute, 'await guard()', "tolakKecualiLihat(session, 'unduh')",
      "ikiRateLimit(session.userId, 'cek-renaksi-export', 10)", 'ExportCekQuerySchema.safeParse')
    && srcEksporRoute.includes("eventType: 'IKI_DOWNLOAD'") && srcEksporRoute.includes("z.enum(['xlsx', 'pdf'])")
    && !srcEksporRoute.includes('saveDokumen') && !srcEksporRoute.includes('withTransaction'))
  ok('I6 UI tindak lanjut: unduh, hasil persisten+undo, pilih semua beda, dokumen aktif terkendali, lencana selisih',
    srcPanel.includes('unduhLaporanCek') && srcPanel.includes('pulihkanVersiCek') && srcPanel.includes('versi_id')
    && srcPanel.includes('onHasil={setHasilTerakhir}') && srcPanel.includes('aktifId={aktifId}')
    && srcLap.includes('pilihSemuaDok') && srcLap.includes('contohSelisihTerap') && srcLap.includes('onHasil(jawab.hasil.map(barisHasil))')
    && srcPer.includes('pilihSemuaBeda') && srcPer.includes('biarkanSemua') && srcPer.includes('onHasil([')
    && srcKlien.includes('bolehUbahDok') && srcKlien.includes('bisaPilihBarisManual')
    && srcIkiClient.includes('setCekPerlu') && srcIkiClient.includes('className="iki-badge ubah"')
    && srcEditor2.includes('Sebelum Cek Renaksi') && srcGlobals.includes('.iki-cek-hasil'))
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`)
if (gagal.length) { console.log(gagal.map(g => `  - ${g}`).join('\n')); process.exit(1) }
process.exit(0)
