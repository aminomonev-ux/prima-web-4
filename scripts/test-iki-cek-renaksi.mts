#!/usr/bin/env npx tsx
// scripts/test-iki-cek-renaksi.mts — uji modul murni cek IKI vs Renaksi (rencana Task 1+).
// Jalankan: npx tsx scripts/test-iki-cek-renaksi.mts
import {
  kunciBarisRenaksi, bandingKartu, bandingIsiKartu, pasangkanSemua, petaPemakaianBaris,
  sahPilihanManual, kartuCekDariRhk, kartuCekDariTabel,
  type DokCek, type KartuCek,
} from '../lib/iki/pasangkan-renaksi'
import type { PetaPeran, BentukBerperan } from '../lib/iki/peran'
import type { TabelCell } from '../lib/lkjip/tabel'
import { susunLaporanCek, terapkanStandar } from '../lib/iki/cek-renaksi'
import type { IkiRhk, RenaksiImportRow } from '../app/(dashboard)/iki/_lib/types'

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
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`)
if (gagal.length) { console.log(gagal.map(g => `  - ${g}`).join('\n')); process.exit(1) }
process.exit(0)
