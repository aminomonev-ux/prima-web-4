#!/usr/bin/env npx tsx
// scripts/test-pk-banding-lampiran.mts — lampiran dokumen PK DRAFT dibandingkan dengan Renaksi &
// Master Sasaran (ide 12, 14) + penjaga Finalisasi PK (ide 18 bagian PK).
// Konsep: docs/konsep/pk/CONCEPT-pk-draft-selaras.md · docs/konsep/renaksi/CONCEPT-penjaga-finalisasi-selaras.md
// Jalankan: npx tsx scripts/test-pk-banding-lampiran.mts (murni + pemeriksaan sambungan, tanpa DB).
import { readFileSync } from 'node:fs'
import {
  bandingLampiran, terapkanBandingLampiran, kunciPilihLampiran, kalimatSpandukLampiran, jumlahBedaLampiran,
  sumberDariRenaksi, sumberDariMaster, sumberDariMasterMilikUnit, cariRenaksiIdTunggal,
  type BarisLampiranKonten, type BarisMasterLampiran,
} from '../lib/pk/banding-lampiran'
import type { RaSasaranSrc } from '../lib/pk/selaras-renaksi'
import { DokumenCreateBodySchema } from '../lib/data/pk-schemas'

let lulus = 0
const gagal: string[] = []
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`) }
  else { gagal.push(nama); console.log(`FAIL  ${nama}${ket ? ' — ' + ket : ''}`) }
}
const sumber = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

const raRow = (id: number, level: string, isi: Partial<RaSasaranSrc> = {}): RaSasaranSrc => ({
  id, induk_indikator_id: null,
  level,
  outcome_program: 'Sasaran Prog', outcome_kegiatan: null, outcome_sub_kegiatan: null,
  program: 'Prog', kegiatan: null, sub_kegiatan: null,
  indikator: 'Ind A', satuan: 'Persen', target_tahunan: '12.00',
  ...isi,
})
const RA: RaSasaranSrc[] = [
  raRow(1, 'program'),
  raRow(2, 'kegiatan', { outcome_kegiatan: 'Sasaran Keg', kegiatan: 'Keg', indikator: 'Ind B', satuan: 'Orang', target_tahunan: '100' }),
  raRow(3, 'sub-kegiatan', { outcome_kegiatan: 'Sasaran Keg', kegiatan: 'Keg', sub_kegiatan: 'Sub', outcome_sub_kegiatan: 'Sasaran Sub', indikator: 'Ind C', satuan: 'Dokumen', target_tahunan: '5' }),
]
const SUMBER = sumberDariRenaksi(RA)
const baris = (isi: Partial<BarisLampiranKonten>): BarisLampiranKonten => ({
  level: 'program', program: 'Sasaran Prog', kegiatan: null, subkegiatan: null,
  uraian: 'Sasaran Prog', indikator: 'Ind A', target: '12', satuan: '%', ...isi,
})
const DOK: BarisLampiranKonten[] = [
  baris({}),
  baris({ level: 'kegiatan', kegiatan: 'Sasaran Keg', uraian: 'Sasaran Keg', indikator: 'Ind B', target: '100', satuan: 'Orang' }),
  baris({ level: 'subkegiatan', kegiatan: 'Sasaran Keg', subkegiatan: 'Sasaran Sub', uraian: 'Sasaran Sub', indikator: 'Ind C', target: '5', satuan: 'Dokumen' }),
]

console.log('A. Baris sumber & pembanding')
ok('A1 sumber Renaksi: 3 baris (program/kegiatan/sub), target & satuan dirapikan, penanda bintang/"(1)" dibuang',
  SUMBER.length === 3
  && SUMBER[0].uraian === 'Sasaran Prog' && SUMBER[0].indikator === 'Ind A' && SUMBER[0].target === '12' && SUMBER[0].satuan === '%'
  && SUMBER[1].level === 'kegiatan' && SUMBER[1].uraian === 'Sasaran Keg' && SUMBER[1].target === '100' && SUMBER[1].satuan === 'Orang'
  && SUMBER[2].level === 'subkegiatan' && SUMBER[2].subkegiatan === 'Sasaran Sub' && SUMBER[2].target === '5',
  JSON.stringify(SUMBER))
ok('A2 dokumen sama persis dengan sumber → tidak ada perubahan',
  jumlahBedaLampiran(bandingLampiran(DOK, SUMBER)) === 0 && kalimatSpandukLampiran(bandingLampiran(DOK, SUMBER), 'Rencana Aksi', 2026) === null)
const samaFormat = bandingLampiran([baris({ program: 'SASARAN PROG ***', indikator: '(1) ind a', target: '12,0', satuan: 'Persen' })], SUMBER)
ok('A3 beda spasi/huruf besar/penanda & target format Indonesia sama nilainya → tetap sama',
  samaFormat.berubah.length === 0 && samaFormat.targetBeda === 0 && samaFormat.takBerpasangan === 0)

const bedaTarget = bandingLampiran([baris({ target: '10' })], SUMBER)
ok('A4 target berbeda → disebut "Target: 10 → 12" dan dihitung targetBeda',
  bedaTarget.berubah.length === 1 && bedaTarget.berubah[0].kolom.length === 1
  && bedaTarget.berubah[0].kolom[0].label === 'Target' && bedaTarget.berubah[0].kolom[0].lama === '10' && bedaTarget.berubah[0].kolom[0].baru === '12'
  && bedaTarget.targetBeda === 1 && bedaTarget.berubah[0].targetBeda === true,
  JSON.stringify(bedaTarget.berubah))

const bedaSatuan = bandingLampiran([baris({ satuan: 'Orang' })], SUMBER)
ok('A5 satuan berbeda → kolom Satuan & targetBeda',
  bedaSatuan.berubah[0].kolom.map(k => k.kolom).join() === 'satuan'
  && bedaSatuan.berubah[0].kolom[0].lama === 'Orang' && bedaSatuan.berubah[0].kolom[0].baru === '%' && bedaSatuan.targetBeda === 1)

const kurang = bandingLampiran(DOK.slice(0, 2), SUMBER)
ok('A6 baris sumber belum ada di dokumen → "baru" (ditawarkan tambah)',
  kurang.baru.length === 1 && kurang.baru[0].baris.uraian === 'Sasaran Sub' && kurang.baru[0].kunci === 'r2',
  JSON.stringify(kurang.baru))

const lebih = bandingLampiran([...DOK, baris({ program: 'Manual', uraian: 'Manual', indikator: 'Ind X' })], SUMBER)
ok('A7 baris dokumen tak ada di sumber → "hilang" (tidak dihapus otomatis)',
  lebih.hilang.join() === '3' && lebih.berubah.length === 0 && lebih.baru.length === 0)

const kembar = bandingLampiran([DOK[0], DOK[0], DOK[1], DOK[2]], SUMBER)
ok('A8 baris kembar/ambigu tidak dinilai: 1 baris tak berpasangan, bukan dihapus/baru',
  kembar.takBerpasangan === 1 && kembar.hilang.length === 0 && kembar.baru.length === 0 && kembar.berubah.length === 0,
  JSON.stringify({ t: kembar.takBerpasangan, h: kembar.hilang, b: kembar.baru.length }))

const hapus = bandingLampiran([{ ...baris({ target: '10' }), _deleted: true }, ...DOK.slice(1)], SUMBER)
ok('A9 baris ditandai hapus dilewati; idx hasil tetap indeks asli array',
  hapus.berubah.length === 0 && hapus.hilang.length === 0 && hapus.takBerpasangan === 0
  && bandingLampiran([{ ...DOK[0], target: '10', _deleted: true }, DOK[1], DOK[2]], SUMBER).berubah.length === 0)

const targetSeribu = sumberDariRenaksi([raRow(1, 'program', { target_tahunan: '1250.00' })])
ok('A10 "1.250" dokumen = 1250 Renaksi (gaya ribuan Indonesia)',
  jumlahBedaLampiran(bandingLampiran([baris({ target: '1.250' })], targetSeribu)) === 0)

console.log('B. Master & penerapan ke form')
const MASTER: BarisMasterLampiran[] = [
  { program: 'Sasaran Prog', indikator_program: 'Ind A ***', target_program: '12', satuan_program: 'Persen',
    kegiatan: 'Sasaran Keg', indikator_kegiatan: 'Ind B', target_kegiatan: '100', satuan_kegiatan: 'Orang',
    subkegiatan: 'Sasaran Sub', indikator_subkegiatan: 'Ind C', target_subkegiatan: '5', satuan_subkegiatan: 'Dokumen' },
]
const M = sumberDariMaster(MASTER)
ok('B1 sumber Master: 3 baris dari 1 baris rantai; nama sama dengan Renaksi → tidak ada beda',
  M.length === 3 && jumlahBedaLampiran(bandingLampiran(DOK, M)) === 0, JSON.stringify(M))
const masterBeda = bandingLampiran(DOK, sumberDariMaster([{ ...MASTER[0], target_kegiatan: '120' }]))
ok('B2 Master berubah → baris kegiatan berubah Target 100 → 120',
  masterBeda.berubah.length === 1 && masterBeda.berubah[0].idx === 1 && masterBeda.berubah[0].kolom[0].baru === '120')

const k = kunciPilihLampiran('r')
const semuaKunci = [k.berubah(0), k.berubah(1), k.baru('r2'), k.hilang(0), k.hilang(1)]
ok('B2b kunci centang berubah/baru/hilang tidak bentrok (termasuk beda awalan Renaksi vs Master)',
  new Set(semuaKunci).size === semuaKunci.length
  && k.hilang(0) !== k.berubah(0)
  && kunciPilihLampiran('r').berubah(0) !== kunciPilihLampiran('m').berubah(0))
const pilih = new Set([k.berubah(0), k.baru('r2')])
const h = bandingLampiran([baris({ target: '10' }), DOK[1]], SUMBER)
const buat = (b: { level: 'program' | 'kegiatan' | 'subkegiatan'; program: string | null; kegiatan: string | null; subkegiatan: string | null; uraian: string; indikator: string | null; target: string | null; satuan: string | null }) => baris({ ...b })
const hasil = terapkanBandingLampiran([baris({ target: '10' }), DOK[1]], h, pilih, buat, 'r')
ok('B3 disamakan: target ikut sumber; baris baru ditambahkan; yang tidak dipilih tetap',
  hasil[0].target === '12' && hasil[1] === DOK[1] && hasil.length === 3 && hasil[2].uraian === 'Sasaran Sub',
  JSON.stringify(hasil))
ok('B4 sesudah diterapkan tidak ada beda tersisa',
  bandingLampiran(hasil, SUMBER).berubah.length === 0 && bandingLampiran(hasil, SUMBER).baru.length === 0)
const tanpaPilih = terapkanBandingLampiran([baris({ target: '10' })], h, new Set(), buat, 'r')
ok('B5 pilihan kosong = tidak ada yang berubah', tanpaPilih.length === 1 && tanpaPilih[0].target === '10')
const pilihHilang = terapkanBandingLampiran([baris({ target: '10' })], h, new Set([k.hilang(0)]), buat, 'r')
ok('B5b kunci baris hilang tidak pernah mengubah/menghapus baris', pilihHilang.length === 1 && pilihHilang[0].target === '10')
ok('B6 kalimat spanduk', kalimatSpandukLampiran(h, 'Rencana Aksi', 2026) === 'Lampiran dokumen berbeda dari Rencana Aksi 2026: 2 baris berbeda, 1 target berbeda.'
  && kalimatSpandukLampiran(h, 'Master Sasaran', 2026, false) === 'Lampiran dokumen berbeda dari Master Sasaran 2026: 1 baris berbeda, 1 target berbeda.',
  kalimatSpandukLampiran(h, 'Rencana Aksi', 2026) ?? '')

console.log('D. Tautan renaksi_id (butir 19)')
ok('D1 baris sumber Renaksi membawa renaksi_id barisnya',
  SUMBER[0].renaksi_id === 1 && SUMBER[1].renaksi_id === 2 && SUMBER[2].renaksi_id === 3, JSON.stringify(SUMBER.map(s => s.renaksi_id)))
const idBedaEjaan = bandingLampiran([baris({ renaksi_id: 1, program: 'EJAAN LAMA', uraian: 'Ejaan lama', target: '10' })], SUMBER)
ok('D2 baris ber-renaksi_id dipasangkan lewat id walau ejaan/uraian berbeda',
  idBedaEjaan.berubah.length === 1 && idBedaEjaan.berubah[0].kolom.some(k => k.kolom === 'program' && k.baru === 'Sasaran Prog')
  && idBedaEjaan.hilang.length === 0 && idBedaEjaan.baru.length === 2, JSON.stringify(idBedaEjaan))
const idYatim = bandingLampiran([baris({ renaksi_id: 999, program: 'Sasaran Prog' })], SUMBER)
ok('D3 renaksi_id yang sudah tidak ada di Renaksi → baris "hilang", tidak ditebak lewat nama',
  idYatim.hilang.join() === '0' && idYatim.berubah.length === 0 && idYatim.baru.length === 2, JSON.stringify(idYatim))
const terapId = terapkanBandingLampiran([baris({ renaksi_id: 1, target: '10' })], idBedaEjaan, new Set([k.berubah(0)]), buat, 'r')
ok('D4 menerapkan baris ber-id ikut membawa renaksi_id sumber', terapId[0].renaksi_id === 1 && terapId[0].target === '12')
ok('D5 cariRenaksiIdTunggal: pasangan tunggal dapat id, kembar tidak ditebak',
  cariRenaksiIdTunggal(SUMBER, baris({})) === 1
  && cariRenaksiIdTunggal([...SUMBER, { ...SUMBER[0] }], baris({})) === null
  && cariRenaksiIdTunggal(SUMBER, baris({ indikator: 'Tidak ada' })) === null)
ok('D6 skema lampiran menerima renaksi_id & mempertahankannya', (() => {
  const p = DokumenCreateBodySchema.safeParse({ tahun: '2026', tanggal_dokumen: '2026-01-02', jenis_pk: 'MURNI',
    unit_pertama: 'A', nama_pertama: 'A', jabatan_pertama: 'A', unit_kedua: 'B', nama_kedua: 'B', jabatan_kedua: 'B',
    lampiran: [{ unit_kerja: 'A', level: 'program', uraian: 'S', renaksi_id: 17, urutan: 0 }], anggaran: [] })
  return p.success && p.data.lampiran[0].renaksi_id === 17
})())
const PKLIB = sumber('lib/data/pk.ts')
ok('D7 jalur tulis membawa renaksi_id & memeriksa id yatim (L69/L68)',
  PKLIB.includes("'renaksi_id'") && PKLIB.includes('l.renaksi_id ?? null')
  && PKLIB.includes('pastikanRenaksiLampiranSah') && PKLIB.includes('PkRenaksiTidakDitemukanError'))
const RUTE_DOC = sumber('app/api/perjanjian-kinerja/dokumen/route.ts')
const RUTE_ID = sumber('app/api/perjanjian-kinerja/dokumen/[id]/route.ts')
ok('D8 POST & PATCH menolak renaksi_id yatim dengan 400 RENAKSI_TIDAK_DITEMUKAN',
  RUTE_DOC.includes("code: 'RENAKSI_TIDAK_DITEMUKAN'") && RUTE_ID.includes("code: 'RENAKSI_TIDAK_DITEMUKAN'")
  && RUTE_ID.includes('satuan, renaksi_id, urutan'))
const FORM19 = sumber('app/(dashboard)/perjanjian-kinerja/form/form-client.tsx')
ok('D9 form memuat & mengirim renaksi_id', FORM19.includes('renaksi_id: typeof l.renaksi_id') && FORM19.includes('renaksi_id: l.renaksi_id ?? null'))
ok('D10 dokumen konsep butir 19 diberi status pelaksanaan', sumber('docs/konsep/pk/CONCEPT-pk-tautan-indikator-renaksi.md').includes('Status pelaksanaan'))

console.log('E. Konteks unit: Wadir Umum & Wadir Pelayanan')
{
  const rowsUnit: RaSasaranSrc[] = [
    raRow(101, 'program', { program: 'PROGRAM PEMBERDAYAAN', outcome_program: 'Meningkatnya Promosi dan Advokasi masyarakat', indikator: 'Persentase peningkatan masyarakat penerima promosi', target_tahunan: '100' }),
    raRow(102, 'program', { program: 'PROGRAM PEMENUHAN', outcome_program: 'Meningkatnya Standarisasi pelayanan', indikator: 'Persentase penyediaan fasilitas sarana prasarana', target_tahunan: '50' }),
    raRow(201, 'program', { program: 'PROGRAM PEMBERDAYAAN', outcome_program: 'Meningkatnya Promosi dan Advokasi masyarakat', indikator: 'Persentase peningkatan masyarakat penerima pemberdayaan', target_tahunan: '80' }),
    raRow(202, 'program', { program: 'PROGRAM PEMENUHAN', outcome_program: 'Meningkatnya Standarisasi pelayanan', indikator: 'Persentase Penyediaan Fasilitas Alat Kesehatan', target_tahunan: '30' }),
    raRow(203, 'program', { program: 'PROGRAM PEMENUHAN', outcome_program: 'Meningkatnya Standarisasi pelayanan', indikator: 'Persentase penyediaan layanan dan penunjang layanan RS', target_tahunan: '40' }),
    raRow(204, 'program', { program: 'PROGRAM PEMENUHAN', outcome_program: 'Meningkatnya Standarisasi pelayanan', indikator: 'Persentase pasien jiwa bunuh diri', target_tahunan: '10' }),
  ]
  const semuaUnit = sumberDariRenaksi(rowsUnit)
  const milikUmum = new Set([101, 102])
  const milikPelayanan = new Set([201, 202, 203, 204])
  const sumberUmum = sumberDariRenaksi(rowsUnit, { milikUnit: milikUmum })
  const sumberPelayanan = sumberDariRenaksi(rowsUnit, { milikUnit: milikPelayanan })
  const masterUnit: BarisMasterLampiran[] = rowsUnit.map(r => ({
    program: r.outcome_program ?? r.program,
    indikator_program: r.indikator, target_program: String(r.target_tahunan), satuan_program: r.satuan,
    kegiatan: null, indikator_kegiatan: null, target_kegiatan: null, satuan_kegiatan: null,
    subkegiatan: null, indikator_subkegiatan: null, target_subkegiatan: null, satuan_subkegiatan: null,
  }))
  const masterUmum = sumberDariMasterMilikUnit(masterUnit, sumberUmum, semuaUnit, 'program') ?? []
  const masterPelayanan = sumberDariMasterMilikUnit(masterUnit, sumberPelayanan, semuaUnit, 'program') ?? []
  const dokUmum = sumberUmum.filter(r => r.level === 'program').map(r => ({ ...r }))
  const dokPelayanan = sumberPelayanan.filter(r => r.level === 'program').map(r => ({ ...r }))

  ok('E1 sumber Renaksi per unit memisahkan 4 baris Wadir Pelayanan dari 2 baris Wadir Umum',
    semuaUnit.length === 6 && sumberUmum.length === 2 && sumberPelayanan.length === 4
    && sumberUmum.every(r => [101, 102].includes(r.renaksi_id ?? -1))
    && sumberPelayanan.every(r => [201, 202, 203, 204].includes(r.renaksi_id ?? -1)),
    JSON.stringify({ semua: semuaUnit.length, umum: sumberUmum.length, pelayanan: sumberPelayanan.length }))
  ok('E2 Wadir Umum tidak lagi melihat 4 baris Renaksi Wadir Pelayanan sebagai baru',
    bandingLampiran(dokUmum, sumberUmum).baru.length === 0
    && bandingLampiran(dokUmum, sumberUmum).berubah.length === 0
    && bandingLampiran(dokUmum, sumberUmum).hilang.length === 0,
    JSON.stringify(bandingLampiran(dokUmum, sumberUmum)))
  ok('E3 Wadir Pelayanan tidak melihat 2 baris Renaksi Wadir Umum sebagai baru',
    bandingLampiran(dokPelayanan, sumberPelayanan).baru.length === 0
    && bandingLampiran(dokPelayanan, sumberPelayanan).berubah.length === 0
    && bandingLampiran(dokPelayanan, sumberPelayanan).hilang.length === 0,
    JSON.stringify(bandingLampiran(dokPelayanan, sumberPelayanan)))
  ok('E4 sumber Master per unit ikut disaring ke indikator milik unitnya',
    masterUmum.length === 2 && masterPelayanan.length === 4
    && masterUmum.every(r => !/pemberdayaan|Alat Kesehatan|layanan dan penunjang|pasien jiwa/i.test(r.indikator ?? ''))
    && masterPelayanan.every(r => !/penerima promosi|sarana prasarana/i.test(r.indikator ?? '')),
    JSON.stringify({ umum: masterUmum.map(r => r.indikator), pelayanan: masterPelayanan.map(r => r.indikator) }))
  ok('E5 Wadir Umum cocok dengan Master unitnya → tidak ada "tidak ada lagi" dari baris unit lain',
    bandingLampiran(dokUmum, masterUmum).berubah.length === 0
    && bandingLampiran(dokUmum, masterUmum).hilang.length === 0,
    JSON.stringify(bandingLampiran(dokUmum, masterUmum)))
  ok('E6 Wadir Pelayanan cocok dengan Master unitnya → tidak ada warning dari baris unit lain',
    bandingLampiran(dokPelayanan, masterPelayanan).berubah.length === 0
    && bandingLampiran(dokPelayanan, masterPelayanan).hilang.length === 0,
    JSON.stringify(bandingLampiran(dokPelayanan, masterPelayanan)))
  const dokUmumBeda = dokUmum.map((r, i) => i === 0 ? { ...r, target: '999' } : r)
  ok('E7 perubahan nyata pada baris milik unit tetap terdeteksi',
    bandingLampiran(dokUmumBeda, sumberUmum).berubah.length === 1
    && bandingLampiran(dokUmumBeda, sumberUmum).berubah[0]?.targetBeda === true
    && bandingLampiran(dokUmumBeda, masterUmum).berubah.length === 1,
    JSON.stringify(bandingLampiran(dokUmumBeda, sumberUmum)))

  const anakUnit: RaSasaranSrc[] = [
    raRow(301, 'program', { program: 'PROG INDUK', outcome_program: 'Prog Induk', indikator: 'Ind Prog' }),
    raRow(302, 'kegiatan', { program: 'PROG INDUK', outcome_program: 'Prog Induk', kegiatan: 'KEG ANAK', outcome_kegiatan: 'Keg Anak', indikator: 'Ind Keg' }),
  ]
  const sumberAnakUnit = sumberDariRenaksi(anakUnit, { milikUnit: new Set([302]) })
  ok('E8 sumber Renaksi unit level kegiatan tetap membawa jalur induk dari baris yang bukan milik unit',
    sumberAnakUnit.length === 1 && sumberAnakUnit[0]?.level === 'kegiatan'
    && sumberAnakUnit[0]?.program === 'Prog Induk' && sumberAnakUnit[0]?.kegiatan === 'Keg Anak'
    && sumberAnakUnit[0]?.renaksi_id === 302,
    JSON.stringify(sumberAnakUnit))
  ok('E9 unit tanpa baris Renaksi di level itu → pembanding Master tidak dipakai (null)',
    sumberDariMasterMilikUnit(masterUnit, [], semuaUnit, 'program') === null,
    JSON.stringify(sumberDariMasterMilikUnit(masterUnit, [], semuaUnit, 'program')))
}

console.log('C. Sambungan kode')
const LIB = sumber('lib/pk/banding-lampiran.ts')
ok('C1 modul murni: tanpa fetch/sql/hex warna', !/fetch\(|from ['"]@\/lib\/data\/db|#[0-9A-Fa-f]{6}|use client/.test(LIB))
const ROUTE = sumber('app/api/perjanjian-kinerja/banding-lampiran/route.ts')
ok('C2 route baca baru: pagar menu form + sakelar modul + rate limit + tanpa tulis + konteks unit',
  ROUTE.includes("bolehBukaMenu(session.userId, session.role, 'form')") && ROUTE.includes('await pkMati(session.role)')
  && ROUTE.includes("pkRateLimit(session.userId, 'banding-lampiran', 60)")
  && !/INSERT|UPDATE|DELETE|writeAuditLog/.test(ROUTE)
  && ROUTE.includes('muatKonteksUnitBanding') && ROUTE.includes('renaksiSemua')
  && ROUTE.includes('Unit Pihak Pertama tidak dikenal'))
const FORM = sumber('app/(dashboard)/perjanjian-kinerja/form/form-client.tsx')
ok('C3 form DRAFT memuat pembanding unit + sumber semua untuk Master; FINAL diam',
  FORM.includes('/api/perjanjian-kinerja/banding-lampiran?') && FORM.includes('renaksiSemua')
  && FORM.includes('renaksiLampiranSemua') && FORM.includes("qs.set('unit', form.unit_pertama)")
  && FORM.includes("form.status === 'FINAL' || !form.tahun"))
ok('C4 penjaga Finalisasi menyebut beda Renaksi/Master & target tanpa memblokir, memakai konteks unit',
  FORM.includes('Catatan: lampiran dokumen masih') && FORM.includes('baris berbeda dari Rencana Aksi')
  && FORM.includes('target berbeda dari Rencana Aksi') && FORM.includes('Lanjutkan?')
  && FORM.includes("bandingLampiran(form.lampiran, renaksiLampiran.filter(r => r.level === unitLevel))")
  && FORM.includes('sumberDariMasterMilikUnit(sasaranRows, renaksiLampiran, renaksiLampiranSemua, unitLevel)')
  && FORM.includes('const tahunSasaran = form.id ? form.tahun : tahun'))
const LAMP = sumber('app/(dashboard)/perjanjian-kinerja/form/_components/LampiranAnggaranSplit.tsx')
const terap = LAMP.slice(LAMP.indexOf('function terapkanPerbarui'), LAMP.indexOf('return (\n    <div style={panelStyle}>'))
ok('C5 spanduk + dialog SelarasRenaksi; terapkan berhenti di form (tanpa fetch, lewat setForm)',
  LAMP.includes('<SpandukSelaras') && LAMP.includes('<DialogSelaras') && !terap.includes('fetch(')
  && terap.includes('setForm(') && terap.includes("terapkanBandingLampiran(lampiran, hasilRa, pilihRa, buat, 'r')")
  && terap.includes('Periksa, lalu klik Simpan')
  && LAMP.includes('r.level === unitLevel') && LAMP.includes('kunciRa.hilang(idx)') && LAMP.includes('kunciMaster.hilang(idx)')
  && LAMP.includes('sumberDariMasterMilikUnit(sasaranRows, renaksiLampiran, renaksiSemua, unitLevel)')
  && !LAMP.includes('sumberDariMaster(sasaranRows)')
  && !LAMP.includes('kunciRa.berubah(idx), bawaan: false')
  && LAMP.indexOf('terapkanBandingLampiran(lampiran, hasilMaster') < LAMP.indexOf('terapkanBandingLampiran(lampiran, hasilRa'))
const FIN = sumber('app/api/perjanjian-kinerja/dokumen/[id]/finalize/route.ts')
ok('C6 finalize mencatat bedaRenaksi & bedaMaster di audit, tetap tidak menolak, memakai konteks unit',
  FIN.includes('let bedaRenaksi = 0') && FIN.includes('bedaRenaksi = jumlahBedaLampiran') && FIN.includes('baris berbeda dari Renaksi')
  && FIN.includes('FROM pk_sasaran WHERE tahun') && FIN.includes('muatKonteksUnitBanding')
  && FIN.includes('sumberDariRenaksi(konteks.raRows, { milikUnit: konteks.milikUnit })')
  && FIN.includes('sumberDariMasterMilikUnit(master, renaksiUnit, renaksiSemua, unitLevel)')
  && FIN.includes('if (master.length && masterSumber)')
  && !FIN.includes("Lampiran masih berbeda"))
const DOC = sumber('docs/konsep/pk/CONCEPT-pk-draft-selaras.md')
ok('C7 dokumen konsep diberi status pelaksanaan', DOC.includes('Status pelaksanaan'))

console.log(`\n${lulus} lulus, ${gagal.length} gagal`)
if (gagal.length) process.exit(1)
