#!/usr/bin/env npx tsx
// scripts/test-pk-buat-otomatis.mts — uji modul murni + server Buat otomatis Form PK.
// Jalankan: npx tsx scripts/test-pk-buat-otomatis.mts
import { readFileSync, existsSync } from 'node:fs'

let lulus = 0
const gagal: string[] = []
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`) }
  else { gagal.push(nama); console.log(`FAIL  ${nama}${ket ? ' — ' + ket : ''}`) }
}

console.log('A. Klasifikasi, lampiran, dan anggaran murni')
{
  const {
    kunciEntitasBaris, klasifikasiBarisRenaksi, susunDrafPk, idBarisMilikUnit, namaUnitDasar,
    entitasSumberBlud, PENERIMA_BLUD_DENGAN, porsiBludEntitas, deteksiBludOtomatis,
    idBarisSumberBlud, ringkasBatch, BATAS_UNIT_BATCH,
  } = await import('../lib/pk/buat-otomatis')
  type BarisPjHierarki = import('../lib/renaksi/pj').BarisPjHierarki

  type UnitUji = { nama_unit: string; level: 'program' | 'kegiatan' | 'subkegiatan'; atasan_default: string | null; active: boolean }
  const units: UnitUji[] = [
    { nama_unit: 'Wadir', level: 'program', atasan_default: null, active: true },
    { nama_unit: 'Program A', level: 'program', atasan_default: 'Wadir', active: true },
    { nama_unit: 'Kegiatan A', level: 'kegiatan', atasan_default: 'Program A', active: true },
    { nama_unit: 'Sub A', level: 'subkegiatan', atasan_default: 'Kegiatan A', active: true },
    { nama_unit: 'Cabang X', level: 'program', atasan_default: null, active: true },
  ]
  const pj = [
    { id: 1, nama: 'Budi', jabatan: 'Kabag', unit_kerja: 'Wadir', nip: null, blud_pj_label: null, active: true },
    { id: 2, nama: 'Ani', jabatan: 'Kasubbag', unit_kerja: 'Wadir', nip: null, blud_pj_label: null, active: true },
    { id: 3, nama: 'Citra', jabatan: 'Kabag', unit_kerja: 'Program A', nip: null, blud_pj_label: null, active: true },
    { id: 4, nama: 'Dedi', jabatan: 'Kabag', unit_kerja: 'Cabang X', nip: null, blud_pj_label: null, active: true },
    { id: 5, nama: 'Eka', jabatan: 'Kabag', unit_kerja: 'Program A', nip: null, blud_pj_label: null, active: false },
    { id: 6, nama: 'Fajar', jabatan: 'Kasubbag', unit_kerja: 'Sub A', nip: null, blud_pj_label: null, active: true },
  ]
  const masterProgram = [
    { program: 'Program A', kegiatan: 'Kegiatan A', subkegiatan: 'Sub A', level: 'subkegiatan' as const },
    { program: 'Program A', kegiatan: 'Kegiatan A', subkegiatan: null, level: 'kegiatan' as const },
    { program: 'Program A', kegiatan: null, subkegiatan: null, level: 'program' as const },
    { program: 'Program Atasan', kegiatan: null, subkegiatan: null, level: 'program' as const },
    { program: 'Program Cabang', kegiatan: null, subkegiatan: null, level: 'program' as const },
    { program: 'Program Konflik', kegiatan: null, subkegiatan: null, level: 'program' as const },
    { program: 'Program Tanpa', kegiatan: null, subkegiatan: null, level: 'program' as const },
  ]
  const barisSasaran = (program: string) => ({
    program, indikator_program: `Indikator ${program}`, target_program: '100', satuan_program: '%',
    kegiatan: null, indikator_kegiatan: null, target_kegiatan: null,
    subkegiatan: null, indikator_subkegiatan: null, target_subkegiatan: null,
  })
  const masterSasaran = ['Program A', 'Program Atasan', 'Program Cabang', 'Program Konflik', 'Program Tanpa'].map(barisSasaran)

  const b = (id: number, level: BarisPjHierarki['level'], x: Partial<BarisPjHierarki> = {}): BarisPjHierarki => ({
    id, level, program: `Program ${id}`, kegiatan: null, sub_kegiatan: null,
    tujuan: null, sasaran: null, induk_indikator_id: null, pj_id: null, ...x,
  })
  const rowsPj: BarisPjHierarki[] = [
    b(1, 'tujuan', { program: 'Tujuan X', pj_id: 1 }),
    b(2, 'sasaran', { program: 'Sasaran X', tujuan: 'Tujuan X', pj_id: 2 }),
    b(101, 'sasaran', { program: 'Sasaran X', tujuan: 'Tujuan X', pj_id: 1 }),
    b(3, 'program', { program: 'Program A', sasaran: 'Sasaran Aman', pj_id: 3 }),
    b(4, 'program', { program: 'Program Atasan', sasaran: 'Sasaran Aman', pj_id: 1 }),
    b(5, 'program', { program: 'Program Cabang', sasaran: 'Sasaran Aman', pj_id: 4 }),
    b(6, 'program', { program: 'Program Tanpa', sasaran: 'Sasaran Aman', pj_id: null }),
    b(7, 'program', { program: 'Program Hilang', sasaran: 'Sasaran Aman', pj_id: 3 }),
    b(8, 'program', { program: 'Program Konflik', sasaran: 'Sasaran X', pj_id: null }),
    b(9, 'program', { program: 'Program A', sasaran: 'Sasaran Aman', pj_id: 6 }),
    b(10, 'program', { program: 'Program A', sasaran: 'Sasaran Aman', pj_id: 5 }),
  ]
  const kl = klasifikasiBarisRenaksi({
    rows: rowsPj, pj, units, unit_terpilih: 'Program A', level_unit: 'program',
    masterProgram, masterSasaran,
  })
  const oleh = (id: number) => kl.find(x => x.renaksi_id === id)
  ok('A1 hanya baris level PK yang sesuai level unit diklasifikasikan',
    kl.length === 8 && kl.every(x => x.level === 'program') && !oleh(1) && !oleh(2), JSON.stringify(kl.map(x => x.renaksi_id)))
  ok('A2 unit PJ = unit terpilih → cocok',
    oleh(3)?.status === 'cocok' && oleh(3)?.unit_pj === 'Program A' && oleh(3)?.milik_subunit == null,
    JSON.stringify(oleh(3)))
  ok('A3 unit PJ atasan → bukan_wilayah',
    oleh(4)?.status === 'bukan_wilayah', JSON.stringify(oleh(4)))
  ok('A4 unit PJ cabang lain → perlu_dicek beda_cabang',
    oleh(5)?.status === 'perlu_dicek' && oleh(5)?.alasan.some(a => a.kode === 'beda_cabang'),
    JSON.stringify(oleh(5)))
  ok('A5 tanpa PJ → tanpa_pj',
    oleh(6)?.status === 'tanpa_pj' && oleh(6)?.pj_id === null, JSON.stringify(oleh(6)))
  ok('A6 entitas hilang di Master → perlu_dicek entitas_hilang',
    oleh(7)?.status === 'perlu_dicek' && oleh(7)?.alasan.some(a => a.kode === 'entitas_hilang'),
    JSON.stringify(oleh(7)))
  ok('A7 warisan konflik → perlu_dicek konflik_leluhur',
    oleh(8)?.status === 'perlu_dicek' && oleh(8)?.alasan.some(a => a.kode === 'konflik_leluhur'),
    JSON.stringify(oleh(8)))
  ok('A8 unit PJ lebih dalam daripada baris & bawahan → perlu_dicek level_lebih_dalam + milik_subunit',
    oleh(9)?.status === 'perlu_dicek' && oleh(9)?.milik_subunit === 'Sub A'
    && oleh(9)?.alasan.some(a => a.kode === 'level_lebih_dalam'), JSON.stringify(oleh(9)))
  ok('A9 PJ nonaktif → perlu_dicek pj_nonaktif',
    oleh(10)?.status === 'perlu_dicek' && oleh(10)?.alasan.some(a => a.kode === 'pj_nonaktif'),
    JSON.stringify(oleh(10)))

  // Bintang penanda matriks: Master PK bersih (Import Renaksi), Renaksi hasil impor masih berbintang.
  const klBintang = klasifikasiBarisRenaksi({
    rows: [b(30, 'program', { program: 'Program A ***', sasaran: 'Sasaran A **', pj_id: 3 })],
    pj, units, unit_terpilih: 'Program A', level_unit: 'program', masterProgram, masterSasaran,
  })
  ok('A9a program Renaksi berbintang tetap cocok dengan Master Program bersih',
    klBintang[0]?.status === 'cocok' && !klBintang[0]?.alasan.some(a => a.kode === 'entitas_hilang'),
    JSON.stringify(klBintang[0]))
  const masterSasaranKeg = [
    ...masterSasaran,
    {
      program: 'Program A', indikator_program: null, target_program: null, satuan_program: null,
      kegiatan: 'Kegiatan A', indikator_kegiatan: 'Indikator Kegiatan A', target_kegiatan: '100', satuan_kegiatan: '%',
      subkegiatan: null, indikator_subkegiatan: null, target_subkegiatan: null,
    },
  ]
  const klBintangKeg = klasifikasiBarisRenaksi({
    rows: [b(31, 'kegiatan', { program: 'Program A ***', kegiatan: 'Kegiatan A ****', pj_id: 6 })],
    pj, units, unit_terpilih: 'Kegiatan A', level_unit: 'kegiatan', masterProgram, masterSasaran: masterSasaranKeg,
  })
  ok('A9b kegiatan Renaksi berbintang tetap ketemu di Master Program & Sasaran',
    !klBintangKeg[0]?.alasan.some(a => a.kode === 'entitas_hilang'), JSON.stringify(klBintangKeg[0]))

  const pjUnitHilang = {
    id: 11, nama: 'Master Lama', jabatan: 'Kabag', unit_kerja: 'Unit Lama',
    nip: '199001012020011001', blud_pj_label: null, active: true,
  }
  const pejabatFallback = [
    { nama: 'Master Lama', nip: '199001012020011001', unit_kerja: 'Program A', tahun: '2026' },
  ]
  const klFallback = klasifikasiBarisRenaksi({
    rows: [b(40, 'program', { program: 'Program A', pj_id: 11 })],
    pj: [...pj, pjUnitHilang], units, unit_terpilih: 'Program A', level_unit: 'program',
    masterProgram, masterSasaran, pejabat: pejabatFallback,
  })
  ok('A11 unit PJ tidak dikenal → fallback NIP pejabat ke unit terpilih jadi cocok',
    klFallback[0]?.status === 'cocok' && klFallback[0]?.unit_pj === 'Program A'
    && klFallback[0]?.milik_subunit == null, JSON.stringify(klFallback[0]))
  const klTanpaFallback = klasifikasiBarisRenaksi({
    rows: [b(40, 'program', { program: 'Program A', pj_id: 11 })],
    pj: [...pj, pjUnitHilang], units, unit_terpilih: 'Program A', level_unit: 'program',
    masterProgram, masterSasaran,
  })
  ok('A12 tanpa pejabat, unit PJ tidak dikenal tetap perlu_dicek',
    klTanpaFallback[0]?.status === 'perlu_dicek'
    && klTanpaFallback[0]?.alasan.some(a => a.kode === 'beda_cabang'), JSON.stringify(klTanpaFallback[0]))
  const klUnitUtama = klasifikasiBarisRenaksi({
    rows: [b(41, 'program', { program: 'Program A', pj_id: 3 })],
    pj, units, unit_terpilih: 'Program A', level_unit: 'program',
    masterProgram, masterSasaran,
    pejabat: [{ nama: 'Citra', nip: null, unit_kerja: 'Cabang X', tahun: '2026' }],
  })
  ok('A13 pencocokan unit kerja tetap utama, fallback pejabat tidak menimpanya',
    klUnitUtama[0]?.status === 'cocok' && klUnitUtama[0]?.unit_pj === 'Program A', JSON.stringify(klUnitUtama[0]))
  const pjUnitHilangPlt = { ...pjUnitHilang, id: 12, nip: '199001012020011002' }
  const klFallbackPlt = klasifikasiBarisRenaksi({
    rows: [b(42, 'program', { program: 'Program A', pj_id: 12 })],
    pj: [...pj, pjUnitHilangPlt], units, unit_terpilih: 'Program A', level_unit: 'program',
    masterProgram, masterSasaran,
    pejabat: [{ nama: 'Master Lama', nip: '199001012020011002', unit_kerja: 'Plt. Program A', tahun: '2026' }],
  })
  ok('A13a fallback pejabat menormalkan Plt. ke unit definitif, bukan jatuh ke Perlu dicek',
    klFallbackPlt[0]?.status === 'cocok' && klFallbackPlt[0]?.unit_pj === 'Program A',
    JSON.stringify(klFallbackPlt[0]))

  const rawProgramPeta = 'PROGRAM PENUNJANG URUSAN PEMERINTAHAN DAERAH PROVINSI ***'
  const rawKegiatanPeta = 'Administrasi Keuangan Perangkat Daerah ****'
  const rawSubPeta = 'Koordinasi dan Penyusunan Laporan Keuangan Akhir Tahun SKPD *****'
  const rowsPeta: BarisPjHierarki[] = [
    b(502, 'program', { program: rawProgramPeta, outcome_program: 'Meningkatnya kualitas pelayanan umum, kepegawaian, dan keuangan', pj_id: null }),
    b(501, 'program', { program: rawProgramPeta, outcome_program: 'Meningkatnya kualitas kinerja pelayanan rumah sakit', pj_id: null }),
    b(504, 'kegiatan', { program: rawProgramPeta, kegiatan: rawKegiatanPeta, outcome_kegiatan: 'Meningkatnya layanan administrasi keuangan B', pj_id: null }),
    b(503, 'kegiatan', { program: rawProgramPeta, kegiatan: rawKegiatanPeta, outcome_kegiatan: 'Meningkatnya layanan administrasi keuangan A', pj_id: null }),
    b(505, 'sub-kegiatan', {
      program: rawProgramPeta, kegiatan: rawKegiatanPeta, sub_kegiatan: rawSubPeta,
      outcome_sub_kegiatan: 'Tersedianya Laporan Keuangan Akhir Tahun SKPD',
      induk_indikator_id: 503, pj_id: 6,
    }),
  ]
  const masterProgramPeta = [
    { program: 'PROGRAM PENUNJANG URUSAN PEMERINTAHAN DAERAH PROVINSI', kegiatan: 'Administrasi Keuangan Perangkat Daerah', subkegiatan: 'Koordinasi dan Penyusunan Laporan Keuangan Akhir Tahun SKPD', level: 'subkegiatan' as const },
    { program: 'PROGRAM PENUNJANG URUSAN PEMERINTAHAN DAERAH PROVINSI', kegiatan: 'Administrasi Keuangan Perangkat Daerah', subkegiatan: null, level: 'kegiatan' as const },
    { program: 'PROGRAM PENUNJANG URUSAN PEMERINTAHAN DAERAH PROVINSI', kegiatan: null, subkegiatan: null, level: 'program' as const },
  ]
  const sasaranPeta = (
    program: string, kegiatan: string | null, indikatorKegiatan: string | null,
    subkegiatan: string | null, indikatorSub: string | null,
  ) => ({
    program, indikator_program: 'Indikator Program', target_program: '100', satuan_program: '%',
    kegiatan, indikator_kegiatan: indikatorKegiatan, target_kegiatan: kegiatan ? '50' : null, satuan_kegiatan: kegiatan ? '%' : null,
    subkegiatan, indikator_subkegiatan: indikatorSub, target_subkegiatan: subkegiatan ? '1' : null, satuan_subkegiatan: subkegiatan ? 'Laporan' : null,
  })
  const masterSasaranPeta = [
    sasaranPeta('Meningkatnya kualitas pelayanan umum, kepegawaian, dan keuangan', null, null, null, null),
    sasaranPeta('Meningkatnya kualitas kinerja pelayanan rumah sakit', null, null, null, null),
    sasaranPeta('Meningkatnya kualitas pelayanan umum, kepegawaian, dan keuangan', 'Meningkatnya layanan administrasi keuangan B', 'Indikator Kegiatan B', null, null),
    sasaranPeta('Meningkatnya kualitas kinerja pelayanan rumah sakit', 'Meningkatnya layanan administrasi keuangan A', 'Indikator Kegiatan A', null, null),
    sasaranPeta('Meningkatnya kualitas kinerja pelayanan rumah sakit', 'Meningkatnya layanan administrasi keuangan A', 'Indikator Kegiatan A', 'Tersedianya Laporan Keuangan Akhir Tahun SKPD', 'Indikator Sub'),
  ]
  const klPetaProgram = klasifikasiBarisRenaksi({
    rows: rowsPeta, pj, units, unit_terpilih: 'Program A', level_unit: 'program',
    masterProgram: masterProgramPeta, masterSasaran: masterSasaranPeta,
  })
  const klPetaKegiatan = klasifikasiBarisRenaksi({
    rows: rowsPeta, pj, units, unit_terpilih: 'Kegiatan A', level_unit: 'kegiatan',
    masterProgram: masterProgramPeta, masterSasaran: masterSasaranPeta,
  })
  const klPetaSub = klasifikasiBarisRenaksi({
    rows: rowsPeta, pj, units, unit_terpilih: 'Sub A', level_unit: 'subkegiatan',
    masterProgram: masterProgramPeta, masterSasaran: masterSasaranPeta,
  })
  ok('A13b beberapa outcome program dengan nama program sama tetap dikenali di level program/kegiatan/sub-kegiatan',
    klPetaProgram.length === 2 && klPetaProgram.every(k => !k.alasan.some(a => a.kode === 'entitas_hilang'))
    && klPetaKegiatan.length === 2 && klPetaKegiatan.every(k => !k.alasan.some(a => a.kode === 'entitas_hilang'))
    && klPetaSub.length === 1 && klPetaSub.every(k => !k.alasan.some(a => a.kode === 'entitas_hilang')),
    JSON.stringify({ program: klPetaProgram, kegiatan: klPetaKegiatan, sub: klPetaSub }))

  // milik_subunit: unit bawahan sederajat (level sama) pada unit terpilih atasan.
  const klBawahan = klasifikasiBarisRenaksi({
    rows: [b(20, 'program', { program: 'Program A', pj_id: 3 })],
    pj, units, unit_terpilih: 'Wadir', level_unit: 'program', masterProgram, masterSasaran,
  })
  ok('A10 bawahan unit terpilih dengan level sama → cocok + milik_subunit',
    klBawahan[0]?.status === 'cocok' && klBawahan[0]?.milik_subunit === 'Program A',
    JSON.stringify(klBawahan[0]))

  // Helper pratinjau untuk susunDrafPk.
  type RenaksiUji = import('../lib/pk/buat-otomatis').BarisPkSumber
  const ra = (id: number, level: RenaksiUji['level'], x: Partial<RenaksiUji> = {}): RenaksiUji => ({
    id, level, program: 'Program A', kegiatan: null, sub_kegiatan: null, sasaran: 'Sasaran A', tujuan: null,
    induk_indikator_id: null, anggaran_nominal: null, outcome_program: null, outcome_kegiatan: null,
    outcome_sub_kegiatan: null, indikator: `Indikator ${id}`, ...x,
  })
  const bludOk = {
    status: 'OK' as const, total: 500, sumber: 'dpa' as const, versi: '2026-01-01',
    perubahan_ke: null, label: 'DPA 01-01-2026', tersedia: [],
  }
  const pratinjauDasar = (x: Record<string, unknown> = {}) => ({
    tahun: 2026, unit: 'Program A', level: 'program' as const, jenis_pk: 'MURNI' as const,
    header: {
      unit_kedua: 'Wadir', nama_pertama: '', jabatan_pertama: '', pangkat_pertama: '', nip_pertama: '',
      nama_kedua: '', jabatan_kedua: '', pangkat_kedua: '', nip_kedua: '',
    },
    klasifikasi: [{
      renaksi_id: 12, entitas_key: kunciEntitasBaris('program', { program: 'Program A' }),
      level: 'program' as const, level_pk: 'program' as const, nama: 'Program A', pj_id: 3,
      unit_pj: 'Program A', status: 'cocok' as const, alasan: [], milik_subunit: null,
    }],
    renaksi: [
      ra(10, 'sub-kegiatan', {
        kegiatan: 'Kegiatan A', sub_kegiatan: 'Sub A',
        pagu_rincian: [
          { sumber: 'APBD', pagu: 1000, pagu_perubahan: null },
          { sumber: 'BLUD', pagu: 999, pagu_perubahan: null },
        ],
      }),
      ra(11, 'kegiatan', { kegiatan: 'Kegiatan A' }),
      ra(12, 'program', { indikator: 'Indikator Program A' }),
    ],
    masterProgram: [{ program: 'Program A', kegiatan: null, subkegiatan: null, level: 'program' as const }],
    masterSasaran: [{
      program: 'Program A', indikator_program: 'Indikator Program A', target_program: '100', satuan_program: '%',
      kegiatan: null, indikator_kegiatan: null, target_kegiatan: null,
      subkegiatan: null, indikator_subkegiatan: null, target_subkegiatan: null,
    }],
    blud: bludOk, penerimaBludBawaan: 'Program A', peringatan: [], ...x,
  }) as import('../lib/pk/buat-otomatis').PratinjauBuatOtomatis

  const draf1 = susunDrafPk(pratinjauDasar(), { ikut_perlu_dicek: new Set<number>(), penerima_blud: 'Program A' })
  ok('A11 program APBD + penerima BLUD → satu baris "APBD & BLUD" (sumber BLUD Renaksi diabaikan)',
    draf1.anggaran.length === 1 && draf1.anggaran[0].keterangan_sumber === 'APBD & BLUD'
    && draf1.anggaran[0].nominal === 1500 && draf1.anggaran[0].auto_filled_from_blud === true,
    JSON.stringify(draf1.anggaran))
  ok('A12 lampiran program mengambil sasaran & indikator Master Sasaran + renaksi_id tunggal',
    draf1.lampiran.length === 1 && draf1.lampiran[0].uraian === 'Program A'
    && draf1.lampiran[0].indikator === 'Indikator Program A' && draf1.lampiran[0].renaksi_id === 12,
    JSON.stringify(draf1.lampiran))

  // Kegiatan dengan 2 sub-kegiatan APBD & DBHCHT.
  const kunciKeg = kunciEntitasBaris('kegiatan', { program: 'Program B', kegiatan: 'Kegiatan B' })
  const pratinjauKeg = pratinjauDasar({
    level: 'kegiatan' as const, unit: 'Kegiatan B',
    klasifikasi: [{
      renaksi_id: 20, entitas_key: kunciKeg, level: 'kegiatan' as const, level_pk: 'kegiatan' as const,
      nama: 'Kegiatan B', pj_id: 3, unit_pj: 'Kegiatan B', status: 'cocok' as const, alasan: [], milik_subunit: null,
    }],
    renaksi: [
      ra(20, 'kegiatan', { program: 'Program B', kegiatan: 'Kegiatan B', sasaran: 'Sasaran B', outcome_kegiatan: 'Kegiatan B', indikator: 'Indikator Kegiatan B' }),
      ra(21, 'sub-kegiatan', { program: 'Program B', kegiatan: 'Kegiatan B', sub_kegiatan: 'Sub 1', sasaran: 'Sasaran B', pagu_rincian: [{ sumber: 'APBD', pagu: 100, pagu_perubahan: null }] }),
      ra(22, 'sub-kegiatan', { program: 'Program B', kegiatan: 'Kegiatan B', sub_kegiatan: 'Sub 2', sasaran: 'Sasaran B', pagu_rincian: [{ sumber: 'DBHCHT', pagu: 200, pagu_perubahan: null }] }),
    ],
    masterProgram: [{ program: 'Program B', kegiatan: 'Kegiatan B', subkegiatan: null, level: 'kegiatan' as const }],
    masterSasaran: [{
      program: 'Program B', indikator_program: 'Indikator Program B', target_program: '100', satuan_program: '%',
      kegiatan: 'Kegiatan B', indikator_kegiatan: 'Indikator Kegiatan B', target_kegiatan: '50', satuan_kegiatan: '%',
      subkegiatan: null, indikator_subkegiatan: null, target_subkegiatan: null, satuan_subkegiatan: null,
    }],
    blud: { ...bludOk, status: 'BELUM_DIPETAKAN' as const, total: 0, label: 'Belum dipetakan' },
    penerimaBludBawaan: null,
  })
  const drafKeg = susunDrafPk(pratinjauKeg, { ikut_perlu_dicek: new Set<number>(), penerima_blud: null })
  ok('A13 kegiatan dengan 2 sub-kegiatan APBD & DBHCHT → satu baris "APBD & DBHCHT"',
    drafKeg.anggaran.length === 1 && drafKeg.anggaran[0].keterangan_sumber === 'APBD & DBHCHT'
    && drafKeg.anggaran[0].nominal === 300,
    JSON.stringify(drafKeg.anggaran))

  // Dua program masing-masing satu sumber (APBD dan BLUD) → dua baris terpisah.
  const kA = kunciEntitasBaris('program', { program: 'Program A' })
  const kB = kunciEntitasBaris('program', { program: 'Program B' })
  const pratinjauDua = pratinjauDasar({
    klasifikasi: [
      { renaksi_id: 12, entitas_key: kA, level: 'program' as const, level_pk: 'program' as const, nama: 'Program A', pj_id: 3, unit_pj: 'Program A', status: 'cocok' as const, alasan: [], milik_subunit: null },
      { renaksi_id: 30, entitas_key: kB, level: 'program' as const, level_pk: 'program' as const, nama: 'Program B', pj_id: 3, unit_pj: 'Program A', status: 'cocok' as const, alasan: [], milik_subunit: null },
    ],
    renaksi: [
      ra(10, 'sub-kegiatan', { kegiatan: 'Kegiatan A', sub_kegiatan: 'Sub A', pagu_rincian: [{ sumber: 'APBD', pagu: 1000, pagu_perubahan: null }] }),
      ra(11, 'kegiatan', { kegiatan: 'Kegiatan A' }),
      ra(12, 'program', { indikator: 'Indikator Program A' }),
      ra(30, 'program', { program: 'Program B', sasaran: 'Sasaran B', indikator: 'Indikator Program B' }),
    ],
    masterSasaran: [
      { program: 'Program A', indikator_program: 'Indikator Program A', target_program: '100', satuan_program: '%', kegiatan: null, indikator_kegiatan: null, target_kegiatan: null, subkegiatan: null, indikator_subkegiatan: null, target_subkegiatan: null },
      { program: 'Program B', indikator_program: 'Indikator Program B', target_program: '100', satuan_program: '%', kegiatan: null, indikator_kegiatan: null, target_kegiatan: null, subkegiatan: null, indikator_subkegiatan: null, target_subkegiatan: null },
    ],
  })
  const drafDua = susunDrafPk(pratinjauDua, { ikut_perlu_dicek: new Set<number>(), penerima_blud: 'Program B' })
  ok('A14 dua program satu sumber masing-masing → dua baris terpisah "APBD" dan "BLUD"',
    drafDua.anggaran.length === 2
    && drafDua.anggaran.find(a => a.uraian === 'Program A')?.keterangan_sumber === 'APBD'
    && drafDua.anggaran.find(a => a.uraian === 'Program A')?.auto_filled_from_blud === false
    && drafDua.anggaran.find(a => a.uraian === 'Program B')?.keterangan_sumber === 'BLUD'
    && drafDua.anggaran.find(a => a.uraian === 'Program B')?.nominal === 500
    && drafDua.anggaran.find(a => a.uraian === 'Program B')?.auto_filled_from_blud === true,
    JSON.stringify(drafDua.anggaran))

  const drafBelum = susunDrafPk(pratinjauDasar({
    blud: { ...bludOk, status: 'BELUM_DIPETAKAN' as const, total: 0, label: 'Belum dipetakan' },
  }), { ikut_perlu_dicek: new Set<number>(), penerima_blud: 'Program A' })
  ok('A15 BLUD belum dipetakan → hanya non-BLUD + peringatan',
    drafBelum.anggaran.length === 1 && drafBelum.anggaran[0].keterangan_sumber === 'APBD'
    && drafBelum.anggaran[0].nominal === 1000 && drafBelum.anggaran[0].auto_filled_from_blud === false
    && drafBelum.peringatan.some(p => /BLUD/i.test(p)),
    JSON.stringify([drafBelum.anggaran, drafBelum.peringatan]))

  const sumurPanjang = 'SUMBER DANA YANG SANGAT PANJANG SEKALI SAMPAI MELEBIHI BATAS LIMA PULUH HURUF'
  const pratinjauPanjang = pratinjauDasar({
    renaksi: [
      ra(10, 'sub-kegiatan', {
        kegiatan: 'Kegiatan A', sub_kegiatan: 'Sub A',
        pagu_rincian: [{ sumber: sumurPanjang, pagu: 1000, pagu_perubahan: null }],
      }),
      ra(11, 'kegiatan', { kegiatan: 'Kegiatan A' }),
      ra(12, 'program', { indikator: 'Indikator Program A' }),
    ],
  })
  const drafPanjang = susunDrafPk(pratinjauPanjang, { ikut_perlu_dicek: new Set<number>(), penerima_blud: null })
  ok('A16 label > 50 huruf tidak masuk anggaran + peringatan',
    drafPanjang.anggaran.length === 0 && drafPanjang.peringatan.some(p => /50/.test(p)),
    JSON.stringify(drafPanjang))

  // Entitas hilang selalu dilewati meski dicentang.
  const pratinjauHilang = pratinjauDasar({
    klasifikasi: [{
      renaksi_id: 99, entitas_key: kunciEntitasBaris('program', { program: 'Program Hilang' }),
      level: 'program' as const, level_pk: 'program' as const, nama: 'Program Hilang', pj_id: 3,
      unit_pj: 'Program A', status: 'perlu_dicek' as const,
      alasan: [{ kode: 'entitas_hilang' as const, pesan: 'Entitas tidak ada di Master' }], milik_subunit: null,
    }],
    renaksi: [ra(99, 'program', { program: 'Program Hilang', indikator: 'Indikator Hilang' })],
    masterSasaran: [],
  })
  const drafHilang = susunDrafPk(pratinjauHilang, { ikut_perlu_dicek: new Set([99]), penerima_blud: null })
  ok('A17 entitas_hilang selalu dilewati meski dicentang',
    drafHilang.lampiran.length === 0 && drafHilang.anggaran.length === 0
    && drafHilang.dilewati.some(d => d.renaksi_id === 99), JSON.stringify(drafHilang))

  // Perlu dicek bawaan tidak ikut; dicentang ikut.
  const pratinjauCek = pratinjauDasar({
    klasifikasi: [{
      renaksi_id: 12, entitas_key: kA, level: 'program' as const, level_pk: 'program' as const,
      nama: 'Program A', pj_id: 3, unit_pj: 'Cabang X', status: 'perlu_dicek' as const,
      alasan: [{ kode: 'beda_cabang' as const, pesan: 'Unit PJ cabang lain' }], milik_subunit: null,
    }],
  })
  const drafCek0 = susunDrafPk(pratinjauCek, { ikut_perlu_dicek: new Set<number>(), penerima_blud: null })
  const drafCek1 = susunDrafPk(pratinjauCek, { ikut_perlu_dicek: new Set([12]), penerima_blud: null })
  ok('A18 perlu_dicek bawaan dilewati, ikut hanya bila dicentang',
    drafCek0.lampiran.length === 0 && drafCek0.anggaran.length === 0
    && drafCek1.lampiran.length === 1 && drafCek1.anggaran.length === 1,
    JSON.stringify([drafCek0, drafCek1]))

  // Pagu tanpa sumber dana tidak boleh menghasilkan baris berlabel kosong (tak lolos Zod).
  const pratinjauTanpaSumber = pratinjauDasar({
    renaksi: [
      ra(10, 'sub-kegiatan', {
        kegiatan: 'Kegiatan A', sub_kegiatan: 'Sub A',
        pagu_rincian: [{ sumber: '', pagu: 1000, pagu_perubahan: null }],
      }),
      ra(11, 'kegiatan', { kegiatan: 'Kegiatan A' }),
      ra(12, 'program', { indikator: 'Indikator Program A' }),
    ],
  })
  const drafTanpaSumber = susunDrafPk(pratinjauTanpaSumber, { ikut_perlu_dicek: new Set<number>(), penerima_blud: null })
  ok('A19 pagu tanpa sumber dana dilewati dengan peringatan, bukan baris berlabel kosong',
    drafTanpaSumber.anggaran.length === 0 && drafTanpaSumber.peringatan.some(p => /tanpa sumber dana/i.test(p)),
    JSON.stringify(drafTanpaSumber))
  ok('A19a entitas berpagu tanpa sumber dana tetap masuk lampiran, tidak masuk anggaran',
    drafTanpaSumber.lampiran.length === 1 && drafTanpaSumber.anggaran.length === 0
    && drafTanpaSumber.dilewati.length === 0,
    JSON.stringify(drafTanpaSumber))

  // Entitas tanpa pagu tidak boleh ikut lampiran meski entitas lain punya pagu.
  const pratinjauTanpaPagu = pratinjauDasar({
    klasifikasi: [
      { renaksi_id: 12, entitas_key: kA, level: 'program' as const, level_pk: 'program' as const, nama: 'Program A', pj_id: 3, unit_pj: 'Program A', status: 'cocok' as const, alasan: [], milik_subunit: null },
      { renaksi_id: 30, entitas_key: kB, level: 'program' as const, level_pk: 'program' as const, nama: 'Program B', pj_id: 3, unit_pj: 'Program A', status: 'cocok' as const, alasan: [], milik_subunit: null },
    ],
    renaksi: [
      ra(10, 'sub-kegiatan', {
        kegiatan: 'Kegiatan A', sub_kegiatan: 'Sub A',
        pagu_rincian: [{ sumber: 'APBD', pagu: 1000, pagu_perubahan: null }],
      }),
      ra(11, 'kegiatan', { kegiatan: 'Kegiatan A' }),
      ra(12, 'program', { indikator: 'Indikator Program A' }),
      ra(30, 'program', { program: 'Program B', sasaran: 'Sasaran B', indikator: 'Indikator Program B' }),
    ],
    masterSasaran: [
      { program: 'Program A', indikator_program: 'Indikator Program A', target_program: '100', satuan_program: '%', kegiatan: null, indikator_kegiatan: null, target_kegiatan: null, subkegiatan: null, indikator_subkegiatan: null, target_subkegiatan: null },
      { program: 'Program B', indikator_program: 'Indikator Program B', target_program: '100', satuan_program: '%', kegiatan: null, indikator_kegiatan: null, target_kegiatan: null, subkegiatan: null, indikator_subkegiatan: null, target_subkegiatan: null },
    ],
    blud: { ...bludOk, status: 'BELUM_DIPETAKAN' as const, total: 0, label: 'Belum dipetakan' },
    penerimaBludBawaan: null,
  })
  const drafTanpaPagu = susunDrafPk(pratinjauTanpaPagu, { ikut_perlu_dicek: new Set<number>(), penerima_blud: null })
  ok('A19b entitas tanpa pagu tetap masuk lampiran, hanya baris anggaran dilewati + peringatan',
    drafTanpaPagu.lampiran.length === 2
    && drafTanpaPagu.lampiran.some(l => l.uraian === 'Program B' && l.indikator === 'Indikator Program B')
    && drafTanpaPagu.anggaran.length === 1 && drafTanpaPagu.anggaran[0]?.uraian === 'Program A'
    && drafTanpaPagu.dilewati.length === 0
    && drafTanpaPagu.peringatan.some(p => /Program B/.test(p) && /tidak punya nominal pagu/.test(p)
      && /lampiran tetap diisi/.test(p)),
    JSON.stringify(drafTanpaPagu))

  // Data nyata: Master Sasaran menyimpan outcome tiap level; baris anak hanya membawa outcome levelnya.
  const rowsAnak: BarisPjHierarki[] = [
    b(50, 'program', { program: 'Program Induk', outcome_program: 'Outcome Program Induk', pj_id: null }),
    b(51, 'kegiatan', {
      program: 'Program Induk', kegiatan: 'Kegiatan Anak',
      outcome_kegiatan: 'Outcome Kegiatan Anak', pj_id: null,
    }),
    b(52, 'sub-kegiatan', {
      program: 'Program Induk', kegiatan: 'Kegiatan Anak', sub_kegiatan: 'Sub Anak',
      outcome_sub_kegiatan: 'Outcome Sub Anak', pj_id: 6,
    }),
  ]
  const masterProgramAnak = [
    { program: 'Program Induk', kegiatan: 'Kegiatan Anak', subkegiatan: 'Sub Anak', level: 'subkegiatan' as const },
    { program: 'Program Induk', kegiatan: 'Kegiatan Anak', subkegiatan: null, level: 'kegiatan' as const },
    { program: 'Program Induk', kegiatan: null, subkegiatan: null, level: 'program' as const },
  ]
  const masterSasaranAnak = [{
    program: 'Outcome Program Induk', indikator_program: 'Indikator Program Induk', target_program: '100', satuan_program: '%',
    kegiatan: 'Outcome Kegiatan Anak', indikator_kegiatan: 'Indikator Kegiatan Anak', target_kegiatan: '50', satuan_kegiatan: '%',
    subkegiatan: 'Outcome Sub Anak', indikator_subkegiatan: 'Indikator Sub Anak', target_subkegiatan: '25', satuan_subkegiatan: 'Dokumen',
  }]
  const klAnak = klasifikasiBarisRenaksi({
    rows: rowsAnak, pj, units, unit_terpilih: 'Sub A', level_unit: 'subkegiatan',
    masterProgram: masterProgramAnak, masterSasaran: masterSasaranAnak,
  })
  ok('A20 baris sub-kegiatan cocok dengan Master Sasaran memakai outcome leluhur program & kegiatan',
    klAnak.length === 1 && klAnak[0]?.status === 'cocok' && klAnak[0]?.alasan.length === 0,
    JSON.stringify(klAnak))

  const pratinjauAnak = pratinjauDasar({
    level: 'subkegiatan' as const, unit: 'Sub A',
    klasifikasi: klAnak,
    renaksi: [
      ra(50, 'program', { program: 'Program Induk', outcome_program: 'Outcome Program Induk' }),
      ra(51, 'kegiatan', {
        program: 'Program Induk', kegiatan: 'Kegiatan Anak', outcome_kegiatan: 'Outcome Kegiatan Anak',
      }),
      ra(52, 'sub-kegiatan', {
        program: 'Program Induk', kegiatan: 'Kegiatan Anak', sub_kegiatan: 'Sub Anak',
        outcome_sub_kegiatan: 'Outcome Sub Anak', indikator: 'Indikator Sub Anak',
        pagu_rincian: [{ sumber: 'APBD', pagu: 1000, pagu_perubahan: null }],
      }),
    ],
    masterProgram: masterProgramAnak,
    masterSasaran: masterSasaranAnak,
    blud: { ...bludOk, status: 'BELUM_DIPETAKAN' as const, total: 0, label: 'Belum dipetakan' },
    penerimaBludBawaan: null,
  })
  const drafAnak = susunDrafPk(pratinjauAnak, { ikut_perlu_dicek: new Set<number>(), penerima_blud: null })
  ok('A21 lampiran & anggaran sub-kegiatan terisi dari Master Sasaran ber-outcome leluhur + renaksi_id tertaut',
    drafAnak.lampiran.length === 1 && drafAnak.lampiran[0]?.uraian === 'Outcome Sub Anak'
    && drafAnak.lampiran[0]?.indikator === 'Indikator Sub Anak' && drafAnak.lampiran[0]?.renaksi_id === 52
    && drafAnak.anggaran.length === 1 && drafAnak.anggaran[0]?.uraian === 'Sub Anak'
    && drafAnak.anggaran[0]?.nominal === 1000 && drafAnak.anggaran[0]?.keterangan_sumber === 'APBD',
    JSON.stringify({ lampiran: drafAnak.lampiran, anggaran: drafAnak.anggaran }))

  const renaksiPeta = [
    ra(502, 'program', { program: rawProgramPeta, outcome_program: 'Meningkatnya kualitas pelayanan umum, kepegawaian, dan keuangan', indikator: 'Indikator Program' }),
    ra(501, 'program', { program: rawProgramPeta, outcome_program: 'Meningkatnya kualitas kinerja pelayanan rumah sakit', indikator: 'Indikator Program' }),
    ra(504, 'kegiatan', { program: rawProgramPeta, kegiatan: rawKegiatanPeta, outcome_kegiatan: 'Meningkatnya layanan administrasi keuangan B', indikator: 'Indikator Kegiatan B' }),
    ra(503, 'kegiatan', { program: rawProgramPeta, kegiatan: rawKegiatanPeta, outcome_kegiatan: 'Meningkatnya layanan administrasi keuangan A', indikator: 'Indikator Kegiatan A' }),
    ra(505, 'sub-kegiatan', {
      program: rawProgramPeta, kegiatan: rawKegiatanPeta, sub_kegiatan: rawSubPeta,
      outcome_sub_kegiatan: 'Tersedianya Laporan Keuangan Akhir Tahun SKPD', indikator: 'Indikator Sub',
      pagu_rincian: [{ sumber: 'APBD', pagu: 1000, pagu_perubahan: null }],
    }),
  ]
  const pratinjauPeta = pratinjauDasar({
    level: 'subkegiatan' as const, unit: 'Sub A', klasifikasi: klPetaSub,
    renaksi: renaksiPeta, masterProgram: masterProgramPeta, masterSasaran: masterSasaranPeta,
    blud: { ...bludOk, status: 'BELUM_DIPETAKAN' as const, total: 0, label: 'Belum dipetakan' },
    penerimaBludBawaan: null,
  })
  const drafPeta = susunDrafPk(pratinjauPeta, { ikut_perlu_dicek: new Set<number>(), penerima_blud: null })
  ok('A13c outcome ganda: lampiran sub-kegiatan tertaut ke baris Renaksi yang cocok walau outcome pertama berbeda',
    drafPeta.lampiran.length === 1
    && drafPeta.lampiran[0]?.uraian === 'Tersedianya Laporan Keuangan Akhir Tahun SKPD'
    && drafPeta.lampiran[0]?.indikator === 'Indikator Sub'
    && drafPeta.lampiran[0]?.renaksi_id === 505
    && drafPeta.lampiran[0]?.program === 'Meningkatnya kualitas kinerja pelayanan rumah sakit'
    && drafPeta.lampiran[0]?.kegiatan === 'Meningkatnya layanan administrasi keuangan A',
    JSON.stringify(drafPeta.lampiran))

  // Plt. Wadir Pelayanan = Wadir Pelayanan; entitas bersama dua unit dipisah per indikator & pagu.
  const unitsPlt: UnitUji[] = [
    { nama_unit: 'Direktur', level: 'program', atasan_default: null, active: true },
    { nama_unit: 'Wadir Pelayanan', level: 'program', atasan_default: 'Direktur', active: true },
    { nama_unit: 'Plt. Wadir Pelayanan', level: 'program', atasan_default: 'Direktur', active: true },
    { nama_unit: 'Wadir Umum dan Keuangan', level: 'program', atasan_default: 'Direktur', active: true },
    { nama_unit: 'Kabid Pelayanan Medis', level: 'kegiatan', atasan_default: 'Plt. Wadir Pelayanan', active: true },
    { nama_unit: 'Kabag Umum', level: 'kegiatan', atasan_default: 'Wadir Umum dan Keuangan', active: true },
    { nama_unit: 'Kasubbag TU', level: 'subkegiatan', atasan_default: 'Kabag Umum', active: true },
  ]
  const pjPlt = [
    { id: 21, nama: 'dr. RETNO WURYAN', jabatan: 'KABID PELAYANAN MEDIS', unit_kerja: 'Kabid Pelayanan Medis', nip: null, blud_pj_label: null, active: true },
    { id: 22, nama: 'Plt. Wadir', jabatan: 'Plt. WADIR PELAYANAN', unit_kerja: 'Plt. Wadir Pelayanan', nip: null, blud_pj_label: null, active: true },
    { id: 23, nama: 'KABUL SUTRIYONO', jabatan: 'WADIR UMUM DAN KEUANGAN', unit_kerja: 'Wadir Umum dan Keuangan', nip: null, blud_pj_label: null, active: true },
    { id: 24, nama: 'FERY YUDATAMA', jabatan: 'KABAG UMUM', unit_kerja: 'Kabag Umum', nip: null, blud_pj_label: null, active: true },
    { id: 25, nama: 'KELIK PRAMUDYA', jabatan: 'KASUBBAG TU', unit_kerja: 'Kasubbag TU', nip: null, blud_pj_label: null, active: true },
  ]
  const progSama = 'PROGRAM PEMBERDAYAAN MASYARAKAT BIDANG KESEHATAN ***'
  const outPromosi = 'Meningkatnya Promosi dan Advokasi masyarakat di RSJD Dr. Amino Gondohutomo'
  const rowsDuaUnit: BarisPjHierarki[] = [
    b(301, 'program', { program: progSama, outcome_program: outPromosi, pj_id: 22 }),
    b(302, 'kegiatan', {
      program: progSama, kegiatan: 'Kegiatan Advokasi',
      outcome_kegiatan: 'Outcome Kegiatan Advokasi', pj_id: 21,
    }),
    b(303, 'sub-kegiatan', {
      program: progSama, kegiatan: 'Kegiatan Advokasi', sub_kegiatan: 'Sub Advokasi',
      outcome_sub_kegiatan: 'Outcome Sub Advokasi', pj_id: 21,
    }),
    b(304, 'program', { program: progSama, outcome_program: outPromosi, pj_id: 23 }),
    b(305, 'kegiatan', {
      program: progSama, kegiatan: 'Kegiatan Promosi',
      outcome_kegiatan: 'Outcome Kegiatan Promosi', pj_id: 24,
    }),
    b(306, 'sub-kegiatan', {
      program: progSama, kegiatan: 'Kegiatan Promosi', sub_kegiatan: 'Sub Promosi',
      outcome_sub_kegiatan: 'Outcome Sub Promosi', pj_id: 25,
    }),
    b(307, 'program', { program: 'PROGRAM TANPA PAGU ***', outcome_program: 'Outcome Tanpa Pagu', pj_id: 22 }),
  ]
  const masterProgramDua = [
    { program: 'PROGRAM PEMBERDAYAAN MASYARAKAT BIDANG KESEHATAN', kegiatan: 'Kegiatan Advokasi', subkegiatan: 'Sub Advokasi', level: 'subkegiatan' as const },
    { program: 'PROGRAM PEMBERDAYAAN MASYARAKAT BIDANG KESEHATAN', kegiatan: 'Kegiatan Advokasi', subkegiatan: null, level: 'kegiatan' as const },
    { program: 'PROGRAM PEMBERDAYAAN MASYARAKAT BIDANG KESEHATAN', kegiatan: 'Kegiatan Promosi', subkegiatan: 'Sub Promosi', level: 'subkegiatan' as const },
    { program: 'PROGRAM PEMBERDAYAAN MASYARAKAT BIDANG KESEHATAN', kegiatan: 'Kegiatan Promosi', subkegiatan: null, level: 'kegiatan' as const },
    { program: 'PROGRAM PEMBERDAYAAN MASYARAKAT BIDANG KESEHATAN', kegiatan: null, subkegiatan: null, level: 'program' as const },
    { program: 'PROGRAM TANPA PAGU', kegiatan: null, subkegiatan: null, level: 'program' as const },
  ]
  const sasaranProgram = (program: string, indikator: string) => ({
    program, indikator_program: indikator, target_program: '10', satuan_program: '%',
    kegiatan: null, indikator_kegiatan: null, target_kegiatan: null,
    subkegiatan: null, indikator_subkegiatan: null, target_subkegiatan: null,
  })
  const masterSasaranDua = [
    sasaranProgram(outPromosi, '(1) Persentase peningkatan masyarakat penerima pemberdayaan dari RSJD Dr. Amino Gondohutomo ***'),
    sasaranProgram(outPromosi, '(2) Persentase peningkatan masyarakat penerima promosi dari RSJD Dr. Amino Gondohutomo ***'),
    sasaranProgram('Outcome Tanpa Pagu', 'Indikator Tanpa Pagu'),
  ]
  ok('A22 nama unit berawalan Plt. disamakan dengan unit definitifnya',
    namaUnitDasar('Plt. Wadir Pelayanan') === 'Wadir Pelayanan'
    && namaUnitDasar('Wadir Pelayanan') === 'Wadir Pelayanan', namaUnitDasar('Plt. Wadir Pelayanan'))

  const klPlt = klasifikasiBarisRenaksi({
    rows: rowsDuaUnit, pj: pjPlt, units: unitsPlt, unit_terpilih: 'Wadir Pelayanan',
    level_unit: 'program', masterProgram: masterProgramDua, masterSasaran: masterSasaranDua,
  })
  const olehPlt = (id: number) => klPlt.find(x => x.renaksi_id === id)
  ok('A23 PJ Plt. Wadir Pelayanan cocok langsung untuk unit Wadir Pelayanan',
    olehPlt(301)?.status === 'cocok' && olehPlt(301)?.unit_pj === 'Plt. Wadir Pelayanan'
    && olehPlt(307)?.status === 'cocok' && olehPlt(304)?.status === 'perlu_dicek'
    && olehPlt(304)?.alasan.some(a => a.kode === 'beda_cabang'), JSON.stringify(klPlt))

  const milikPelayanan = new Set(idBarisMilikUnit({
    rows: rowsDuaUnit, pj: pjPlt, units: unitsPlt, unit_terpilih: 'Wadir Pelayanan',
  }))
  const milikUmum = new Set(idBarisMilikUnit({
    rows: rowsDuaUnit, pj: pjPlt, units: unitsPlt, unit_terpilih: 'Wadir Umum dan Keuangan',
  }))
  ok('A24 baris milik unit mengikuti wilayah PJ termasuk aturan Plt.',
    [301, 302, 303, 307].every(id => milikPelayanan.has(id)) && !milikPelayanan.has(304)
    && !milikPelayanan.has(306) && [304, 305, 306].every(id => milikUmum.has(id))
    && !milikUmum.has(301) && !milikUmum.has(307), JSON.stringify([...milikPelayanan]))

  const klUmum = klasifikasiBarisRenaksi({
    rows: rowsDuaUnit, pj: pjPlt, units: unitsPlt, unit_terpilih: 'Wadir Umum dan Keuangan',
    level_unit: 'program', masterProgram: masterProgramDua, masterSasaran: masterSasaranDua,
  })
  const renaksiDua = [
    ra(301, 'program', { program: progSama, outcome_program: outPromosi, indikator: '(1) Persentase peningkatan masyarakat penerima pemberdayaan dari RSJD Dr. Amino Gondohutomo ***' }),
    ra(302, 'kegiatan', { program: progSama, kegiatan: 'Kegiatan Advokasi', outcome_kegiatan: 'Outcome Kegiatan Advokasi' }),
    ra(303, 'sub-kegiatan', {
      program: progSama, kegiatan: 'Kegiatan Advokasi', sub_kegiatan: 'Sub Advokasi',
      outcome_sub_kegiatan: 'Outcome Sub Advokasi',
      pagu_rincian: [{ sumber: 'APBD', pagu: 210_000_000, pagu_perubahan: null }],
    }),
    ra(304, 'program', { program: progSama, outcome_program: outPromosi, indikator: '(2) Persentase peningkatan masyarakat penerima promosi dari RSJD Dr. Amino Gondohutomo ***' }),
    ra(305, 'kegiatan', { program: progSama, kegiatan: 'Kegiatan Promosi', outcome_kegiatan: 'Outcome Kegiatan Promosi' }),
    ra(306, 'sub-kegiatan', {
      program: progSama, kegiatan: 'Kegiatan Promosi', sub_kegiatan: 'Sub Promosi',
      outcome_sub_kegiatan: 'Outcome Sub Promosi', pagu_rincian: null,
    }),
    ra(307, 'program', { program: 'PROGRAM TANPA PAGU ***', outcome_program: 'Outcome Tanpa Pagu', indikator: 'Indikator Tanpa Pagu' }),
  ]
  const pratinjauPelayanan = pratinjauDasar({
    unit: 'Wadir Pelayanan', klasifikasi: klPlt, renaksi: renaksiDua,
    masterProgram: masterProgramDua, masterSasaran: masterSasaranDua,
    blud: { ...bludOk, status: 'BELUM_DIPETAKAN' as const, total: 0, label: 'Belum dipetakan' },
    penerimaBludBawaan: null, barisMilikUnit: [...milikPelayanan],
  })
  const drafPlt = susunDrafPk(pratinjauPelayanan, { ikut_perlu_dicek: new Set<number>(), penerima_blud: null })
  ok('A25 Wadir Pelayanan hanya mengambil indikator & pagu miliknya, entitas tanpa pagu tetap masuk lampiran',
    drafPlt.lampiran.some(l => l.uraian === outPromosi && /pemberdayaan/i.test(l.indikator ?? ''))
    && !drafPlt.lampiran.some(l => /promosi/i.test(l.indikator ?? ''))
    && drafPlt.lampiran.some(l => l.uraian === 'Outcome Tanpa Pagu' && l.indikator === 'Indikator Tanpa Pagu')
    && drafPlt.anggaran.length === 1 && drafPlt.anggaran[0]?.nominal === 210_000_000
    && drafPlt.anggaran[0]?.keterangan_sumber === 'APBD',
    JSON.stringify({ lampiran: drafPlt.lampiran, anggaran: drafPlt.anggaran }))

  const pratinjauUmum = pratinjauDasar({
    unit: 'Wadir Umum dan Keuangan', klasifikasi: klUmum, renaksi: renaksiDua,
    masterProgram: masterProgramDua, masterSasaran: masterSasaranDua,
    blud: { ...bludOk, status: 'BELUM_DIPETAKAN' as const, total: 0, label: 'Belum dipetakan' },
    penerimaBludBawaan: null, barisMilikUnit: [...milikUmum],
  })
  const drafUmum = susunDrafPk(pratinjauUmum, { ikut_perlu_dicek: new Set<number>(), penerima_blud: null })
  ok('A26 Wadir Umum tidak mendapat indikator/pagu Wadir Pelayanan; tanpa pagu tetap masuk lampiran',
    drafUmum.lampiran.length === 1
    && /promosi/i.test(drafUmum.lampiran[0]?.indikator ?? '')
    && !/pemberdayaan/i.test(drafUmum.lampiran[0]?.indikator ?? '')
    && drafUmum.anggaran.length === 0
    && !drafUmum.dilewati.some(d => d.renaksi_id === 304)
    && drafUmum.peringatan.some(p => /tidak punya nominal pagu/.test(p) && /lampiran tetap diisi/.test(p)),
    JSON.stringify({ lampiran: drafUmum.lampiran, anggaran: drafUmum.anggaran, peringatan: drafUmum.peringatan }))

  // Hierarki Master Unit: Kabid Pelayanan vs Kabid Penunjang bersaudara di bawah Plt. Wadir Pelayanan.
  const unitsKabid: UnitUji[] = [
    { nama_unit: 'Direktur', level: 'program', atasan_default: null, active: true },
    { nama_unit: 'Wadir Pelayanan', level: 'program', atasan_default: 'Direktur', active: true },
    { nama_unit: 'Plt. Wadir Pelayanan', level: 'program', atasan_default: 'Direktur', active: true },
    { nama_unit: 'Kabid Pelayanan', level: 'kegiatan', atasan_default: 'Plt. Wadir Pelayanan', active: true },
    { nama_unit: 'Kabid Keperawatan', level: 'kegiatan', atasan_default: 'Plt. Wadir Pelayanan', active: true },
    { nama_unit: 'Kabid Penunjang', level: 'kegiatan', atasan_default: 'Plt. Wadir Pelayanan', active: true },
    { nama_unit: 'Plt. Kabid Penunjang', level: 'kegiatan', atasan_default: 'Plt. Wadir Pelayanan', active: true },
    { nama_unit: 'Kasi Penunjang Medis', level: 'subkegiatan', atasan_default: 'Plt. Kabid Penunjang', active: true },
  ]
  const pjKabid = [
    { id: 41, nama: 'dr. RETNO WURYAN', jabatan: 'KABID PELAYANAN', unit_kerja: 'Kabid Pelayanan', nip: null, blud_pj_label: null, active: true },
    { id: 42, nama: 'LIARSIH', jabatan: 'Plt. KABID PENUNJANG', unit_kerja: 'Plt. Kabid Penunjang', nip: null, blud_pj_label: null, active: true },
    { id: 43, nama: 'Plt. Wadir', jabatan: 'Plt. WADIR PELAYANAN', unit_kerja: 'Plt. Wadir Pelayanan', nip: null, blud_pj_label: null, active: true },
  ]
  const progKeg = 'PROGRAM PEMENUHAN UPAYA KESEHATAN PERORANGAN DAN UPAYA KESEHATAN MASYARAKAT ***'
  const kegBersama = 'PENYEDIAAN FASILITAS PELAYANAN KESEHATAN ***'
  const outProgramKeg = 'Outcome Program Pemenuhan'
  const outKegiatanBersama = 'Outcome Kegiatan Bersama'
  const rowsKabid: BarisPjHierarki[] = [
    b(400, 'program', { program: progKeg, outcome_program: outProgramKeg, pj_id: 43 }),
    b(401, 'kegiatan', {
      program: progKeg, kegiatan: kegBersama, outcome_kegiatan: outKegiatanBersama, pj_id: 41,
    }),
    b(402, 'sub-kegiatan', {
      program: progKeg, kegiatan: kegBersama, sub_kegiatan: 'Sub Kegiatan Pelayanan',
      outcome_sub_kegiatan: 'Outcome Sub Pelayanan', pj_id: 41,
    }),
    b(403, 'kegiatan', {
      program: progKeg, kegiatan: kegBersama, outcome_kegiatan: outKegiatanBersama, pj_id: 42,
    }),
    b(404, 'sub-kegiatan', {
      program: progKeg, kegiatan: kegBersama, sub_kegiatan: 'Sub Kegiatan Penunjang',
      outcome_sub_kegiatan: 'Outcome Sub Penunjang', pj_id: 42,
    }),
  ]
  const masterProgramKabid = [
    { program: 'PROGRAM PEMENUHAN UPAYA KESEHATAN PERORANGAN DAN UPAYA KESEHATAN MASYARAKAT', kegiatan: 'PENYEDIAAN FASILITAS PELAYANAN KESEHATAN', subkegiatan: 'Sub Kegiatan Pelayanan', level: 'subkegiatan' as const },
    { program: 'PROGRAM PEMENUHAN UPAYA KESEHATAN PERORANGAN DAN UPAYA KESEHATAN MASYARAKAT', kegiatan: 'PENYEDIAAN FASILITAS PELAYANAN KESEHATAN', subkegiatan: 'Sub Kegiatan Penunjang', level: 'subkegiatan' as const },
    { program: 'PROGRAM PEMENUHAN UPAYA KESEHATAN PERORANGAN DAN UPAYA KESEHATAN MASYARAKAT', kegiatan: 'PENYEDIAAN FASILITAS PELAYANAN KESEHATAN', subkegiatan: null, level: 'kegiatan' as const },
    { program: 'PROGRAM PEMENUHAN UPAYA KESEHATAN PERORANGAN DAN UPAYA KESEHATAN MASYARAKAT', kegiatan: null, subkegiatan: null, level: 'program' as const },
  ]
  const sasaranKegiatan = (indikator: string) => ({
    program: outProgramKeg, indikator_program: null, target_program: null, satuan_program: null,
    kegiatan: outKegiatanBersama, indikator_kegiatan: indikator, target_kegiatan: '100', satuan_kegiatan: '%',
    subkegiatan: null, indikator_subkegiatan: null, target_subkegiatan: null,
  })
  const masterSasaranKabid = [
    sasaranKegiatan('Indikator Kegiatan Pelayanan'),
    sasaranKegiatan('Indikator Kegiatan Penunjang'),
    sasaranKegiatan('Indikator Manual Kabid Pelayanan'),
  ]
  const renaksiKabid = [
    ra(400, 'program', { program: progKeg, outcome_program: outProgramKeg, indikator: 'Indikator Program' }),
    ra(401, 'kegiatan', {
      program: progKeg, kegiatan: kegBersama, outcome_kegiatan: outKegiatanBersama,
      indikator: 'Indikator Kegiatan Pelayanan', target_tahunan: '100', satuan: '%',
    }),
    ra(402, 'sub-kegiatan', {
      program: progKeg, kegiatan: kegBersama, sub_kegiatan: 'Sub Kegiatan Pelayanan',
      outcome_sub_kegiatan: 'Outcome Sub Pelayanan',
      pagu_rincian: [{ sumber: 'DBHCHT', pagu: 20_600_000_000, pagu_perubahan: null }],
    }),
    ra(403, 'kegiatan', {
      program: progKeg, kegiatan: kegBersama, outcome_kegiatan: outKegiatanBersama,
      indikator: 'Indikator Kegiatan Penunjang', target_tahunan: '50', satuan: '%',
    }),
    ra(404, 'sub-kegiatan', {
      program: progKeg, kegiatan: kegBersama, sub_kegiatan: 'Sub Kegiatan Penunjang',
      outcome_sub_kegiatan: 'Outcome Sub Penunjang',
      pagu_rincian: [{ sumber: 'APBD', pagu: 3_000_000_000, pagu_perubahan: null }],
    }),
  ]
  const klKabidPelayanan = klasifikasiBarisRenaksi({
    rows: rowsKabid, pj: pjKabid, units: unitsKabid, unit_terpilih: 'Kabid Pelayanan',
    level_unit: 'kegiatan', masterProgram: masterProgramKabid, masterSasaran: masterSasaranKabid,
  })
  const klKabidPenunjang = klasifikasiBarisRenaksi({
    rows: rowsKabid, pj: pjKabid, units: unitsKabid, unit_terpilih: 'Kabid Penunjang',
    level_unit: 'kegiatan', masterProgram: masterProgramKabid, masterSasaran: masterSasaranKabid,
  })
  const milikKabidPelayanan = idBarisMilikUnit({
    rows: rowsKabid, pj: pjKabid, units: unitsKabid, unit_terpilih: 'Kabid Pelayanan',
  })
  const milikKabidPenunjang = idBarisMilikUnit({
    rows: rowsKabid, pj: pjKabid, units: unitsKabid, unit_terpilih: 'Kabid Penunjang',
  })
  ok('A27 Kabid Pelayanan vs Kabid Penunjang: baris PJ PLT. Kabid Penunjang dikenali milik Kabid Penunjang',
    klKabidPelayanan.find(x => x.renaksi_id === 401)?.status === 'cocok'
    && klKabidPelayanan.find(x => x.renaksi_id === 403)?.status === 'perlu_dicek'
    && klKabidPelayanan.find(x => x.renaksi_id === 403)?.alasan.some(a => a.kode === 'beda_cabang')
    && klKabidPenunjang.find(x => x.renaksi_id === 403)?.status === 'cocok'
    && klKabidPenunjang.find(x => x.renaksi_id === 403)?.unit_pj === 'Plt. Kabid Penunjang'
    && klKabidPenunjang.find(x => x.renaksi_id === 401)?.status === 'perlu_dicek',
    JSON.stringify({ pelayanan: klKabidPelayanan, penunjang: klKabidPenunjang }))
  ok('A28 baris milik Kabid Pelayanan tidak memuat sub-kegiatan Kabid Penunjang (dan sebaliknya)',
    [401, 402].every(id => milikKabidPelayanan.includes(id))
    && ![403, 404].some(id => milikKabidPelayanan.includes(id))
    && [403, 404].every(id => milikKabidPenunjang.includes(id))
    && ![401, 402].some(id => milikKabidPenunjang.includes(id)),
    JSON.stringify({ pelayanan: milikKabidPelayanan, penunjang: milikKabidPenunjang }))

  const pratinjauKabidPelayanan = pratinjauDasar({
    level: 'kegiatan' as const, unit: 'Kabid Pelayanan', klasifikasi: klKabidPelayanan,
    renaksi: renaksiKabid, masterProgram: masterProgramKabid, masterSasaran: masterSasaranKabid,
    blud: { ...bludOk, status: 'BELUM_DIPETAKAN' as const, total: 0, label: 'Belum dipetakan' },
    penerimaBludBawaan: null, barisMilikUnit: milikKabidPelayanan,
  })
  const drafKabidPelayanan = susunDrafPk(pratinjauKabidPelayanan, {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: null,
  })
  ok('A29 Kabid Pelayanan hanya mendapat indikator & pagu kegiatannya, bukan milik Kabid Penunjang',
    drafKabidPelayanan.lampiran.some(l => l.indikator === 'Indikator Kegiatan Pelayanan')
    && !drafKabidPelayanan.lampiran.some(l => l.indikator === 'Indikator Kegiatan Penunjang')
    && drafKabidPelayanan.anggaran.length === 1
    && drafKabidPelayanan.anggaran[0]?.uraian === 'PENYEDIAAN FASILITAS PELAYANAN KESEHATAN'
    && drafKabidPelayanan.anggaran[0]?.nominal === 20_600_000_000
    && drafKabidPelayanan.anggaran[0]?.keterangan_sumber === 'DBHCHT'
    && drafKabidPelayanan.anggaran[0]?.program === 'PROGRAM PEMENUHAN UPAYA KESEHATAN PERORANGAN DAN UPAYA KESEHATAN MASYARAKAT'
    && drafKabidPelayanan.anggaran[0]?.kegiatan === 'PENYEDIAAN FASILITAS PELAYANAN KESEHATAN'
    && !/\*/.test(JSON.stringify(drafKabidPelayanan.anggaran[0] ?? {})),
    JSON.stringify({ lampiran: drafKabidPelayanan.lampiran, anggaran: drafKabidPelayanan.anggaran }))

  const pratinjauKabidPenunjang = pratinjauDasar({
    level: 'kegiatan' as const, unit: 'Kabid Penunjang', klasifikasi: klKabidPenunjang,
    renaksi: renaksiKabid, masterProgram: masterProgramKabid, masterSasaran: masterSasaranKabid,
    blud: { ...bludOk, status: 'BELUM_DIPETAKAN' as const, total: 0, label: 'Belum dipetakan' },
    penerimaBludBawaan: null, barisMilikUnit: milikKabidPenunjang,
  })
  const drafKabidPenunjang = susunDrafPk(pratinjauKabidPenunjang, {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: null,
  })
  ok('A30 Kabid Penunjang hanya mendapat indikator & pagu miliknya, bukan milik Kabid Pelayanan',
    drafKabidPenunjang.lampiran.some(l => l.indikator === 'Indikator Kegiatan Penunjang')
    && !drafKabidPenunjang.lampiran.some(l => l.indikator === 'Indikator Kegiatan Pelayanan')
    && drafKabidPenunjang.anggaran.length === 1
    && drafKabidPenunjang.anggaran[0]?.nominal === 3_000_000_000
    && drafKabidPenunjang.anggaran[0]?.keterangan_sumber === 'APBD',
    JSON.stringify({ lampiran: drafKabidPenunjang.lampiran, anggaran: drafKabidPenunjang.anggaran }))

  // Data 2027: sub-kegiatan DBHCHT tanpa PJ di bawah kegiatan bernama sama (PJ berbeda).
  const sasaranProgramPemenuhan = {
    program: outProgramKeg, indikator_program: 'Indikator Program Pemenuhan', target_program: '100', satuan_program: '%',
    kegiatan: null, indikator_kegiatan: null, target_kegiatan: null,
    subkegiatan: null, indikator_subkegiatan: null, target_subkegiatan: null,
  }
  const rowsSubKembar: BarisPjHierarki[] = [
    b(14, 'program', { program: progKeg, outcome_program: outProgramKeg, pj_id: 43 }),
    b(15, 'kegiatan', { program: progKeg, kegiatan: kegBersama, outcome_kegiatan: outKegiatanBersama, pj_id: 41 }),
    b(16, 'sub-kegiatan', {
      program: progKeg, kegiatan: kegBersama, sub_kegiatan: 'Sub Kegiatan Pelayanan',
      outcome_sub_kegiatan: 'Outcome Sub Pelayanan', pj_id: null,
    }),
    b(17, 'program', { program: progKeg, outcome_program: outProgramKeg, pj_id: 43 }),
    b(18, 'kegiatan', { program: progKeg, kegiatan: kegBersama, outcome_kegiatan: outKegiatanBersama, pj_id: 42 }),
    b(19, 'sub-kegiatan', {
      program: progKeg, kegiatan: kegBersama, sub_kegiatan: 'Sub Kegiatan Penunjang',
      outcome_sub_kegiatan: 'Outcome Sub Penunjang', pj_id: 42,
    }),
  ]
  const milikWadirSubKembar = new Set(idBarisMilikUnit({
    rows: rowsSubKembar, pj: pjKabid, units: unitsKabid, unit_terpilih: 'Wadir Pelayanan',
  }))
  const klWadirSubKembar = klasifikasiBarisRenaksi({
    rows: rowsSubKembar, pj: pjKabid, units: unitsKabid, unit_terpilih: 'Wadir Pelayanan',
    level_unit: 'program', masterProgram: masterProgramKabid,
    masterSasaran: [...masterSasaranKabid, sasaranProgramPemenuhan],
  })
  const renaksiSubKembar = [
    ra(14, 'program', { program: progKeg, outcome_program: outProgramKeg, indikator: 'Indikator Program Pemenuhan 1' }),
    ra(15, 'kegiatan', { program: progKeg, kegiatan: kegBersama, outcome_kegiatan: outKegiatanBersama }),
    ra(16, 'sub-kegiatan', {
      program: progKeg, kegiatan: kegBersama, sub_kegiatan: 'Sub Kegiatan Pelayanan',
      outcome_sub_kegiatan: 'Outcome Sub Pelayanan',
      pagu_rincian: [{ sumber: 'DBHCHT', pagu: 20_600_000_000, pagu_perubahan: null }],
    }),
    ra(17, 'program', { program: progKeg, outcome_program: outProgramKeg, indikator: 'Indikator Program Pemenuhan 2' }),
    ra(18, 'kegiatan', { program: progKeg, kegiatan: kegBersama, outcome_kegiatan: outKegiatanBersama }),
    ra(19, 'sub-kegiatan', {
      program: progKeg, kegiatan: kegBersama, sub_kegiatan: 'Sub Kegiatan Penunjang',
      outcome_sub_kegiatan: 'Outcome Sub Penunjang',
      pagu_rincian: [{ sumber: 'APBD', pagu: 3_000_000_000, pagu_perubahan: null }],
    }),
  ]
  const pratinjauSubKembar = pratinjauDasar({
    unit: 'Wadir Pelayanan', klasifikasi: klWadirSubKembar, renaksi: renaksiSubKembar,
    masterProgram: masterProgramKabid,
    masterSasaran: [...masterSasaranKabid, sasaranProgramPemenuhan],
    blud: { ...bludOk, status: 'BELUM_DIPETAKAN' as const, total: 0, label: 'Belum dipetakan' },
    penerimaBludBawaan: null, barisMilikUnit: [...milikWadirSubKembar], subPjTidakJelas: [],
  })
  const drafSubKembar = susunDrafPk(pratinjauSubKembar, {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: null,
  })
  ok('A31 sub-kegiatan tanpa PJ di bawah kegiatan bernama sama ikut kegiatan terdekat sebelumnya sehingga pagu DBHCHT masuk',
    milikWadirSubKembar.has(16) && milikWadirSubKembar.has(19)
    && drafSubKembar.anggaran.length === 1
    && drafSubKembar.anggaran[0]?.keterangan_sumber === 'APBD & DBHCHT'
    && drafSubKembar.anggaran[0]?.nominal === 23_600_000_000,
    JSON.stringify({ milik: [...milikWadirSubKembar], anggaran: drafSubKembar.anggaran, peringatan: drafSubKembar.peringatan }))

  const pratinjauPeringatan = {
    ...pratinjauPelayanan,
    subPjTidakJelas: [303],
    barisMilikUnit: [...milikPelayanan].filter(id => id !== 303),
  }
  const drafPeringatan = susunDrafPk(pratinjauPeringatan, {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: null,
  })
  ok('A32 sub-kegiatan yang pagunya tidak terhitung karena PJ bentrok/tidak jelas memberi peringatan bernominal',
    drafPeringatan.peringatan.some(p => /Sub Advokasi/.test(p) && /210\.000\.000/.test(p)
      && /tidak dihitung/i.test(p) && /bentrok|tidak jelas/i.test(p)),
    JSON.stringify(drafPeringatan.peringatan))
  ok('A33 sub-kegiatan yang pagunya sudah terhitung tidak memicu peringatan pagu hilang',
    !drafPlt.peringatan.some(p => /tidak dihitung/i.test(p)),
    JSON.stringify(drafPlt.peringatan))

  const kBlud = kunciEntitasBaris('program', { program: 'Program BLUD', outcome_program: 'Outcome Program BLUD' })
  const pratinjauBlud = pratinjauDasar({
    klasifikasi: [
      { renaksi_id: 12, entitas_key: kA, level: 'program' as const, level_pk: 'program' as const, nama: 'Program A', pj_id: 3, unit_pj: 'Program A', status: 'cocok' as const, alasan: [], milik_subunit: null },
      { renaksi_id: 30, entitas_key: kBlud, level: 'program' as const, level_pk: 'program' as const, nama: 'Program BLUD', pj_id: 1, unit_pj: 'Wadir', status: 'bukan_wilayah' as const, alasan: [], milik_subunit: null },
    ],
    renaksi: [
      ra(10, 'sub-kegiatan', { kegiatan: 'Kegiatan A', sub_kegiatan: 'Sub A', pagu_rincian: [{ sumber: 'APBD', pagu: 1000, pagu_perubahan: null }] }),
      ra(11, 'kegiatan', { kegiatan: 'Kegiatan A' }),
      ra(12, 'program', { indikator: 'Indikator Program A' }),
      ra(30, 'program', { program: 'Program BLUD', sasaran: 'Sasaran B', outcome_program: 'Outcome Program BLUD', indikator: 'Indikator BLUD' }),
      ra(32, 'kegiatan', { program: 'Program BLUD', kegiatan: 'Kegiatan BLUD', sasaran: 'Sasaran B', outcome_kegiatan: 'Outcome Kegiatan BLUD' }),
      ra(31, 'sub-kegiatan', {
        program: 'Program BLUD', kegiatan: 'Kegiatan BLUD', sub_kegiatan: 'Sub BLUD', sasaran: 'Sasaran B',
        pagu_rincian: [{ sumber: 'BLUD', pagu: 500, pagu_perubahan: null }],
      }),
    ],
    masterProgram: [
      { program: 'Program A', kegiatan: null, subkegiatan: null, level: 'program' as const },
      { program: 'Program BLUD', kegiatan: 'Kegiatan BLUD', subkegiatan: 'Sub BLUD', level: 'subkegiatan' as const },
      { program: 'Program BLUD', kegiatan: 'Kegiatan BLUD', subkegiatan: null, level: 'kegiatan' as const },
      { program: 'Program BLUD', kegiatan: null, subkegiatan: null, level: 'program' as const },
    ],
    masterSasaran: [
      {
        program: 'Program A', indikator_program: 'Indikator Program A', target_program: '100', satuan_program: '%',
        kegiatan: null, indikator_kegiatan: null, target_kegiatan: null, satuan_kegiatan: null,
        subkegiatan: null, indikator_subkegiatan: null, target_subkegiatan: null, satuan_subkegiatan: null,
      },
      {
        program: 'Outcome Program BLUD', indikator_program: 'Indikator BLUD', target_program: '50', satuan_program: '%',
        kegiatan: null, indikator_kegiatan: null, target_kegiatan: null, satuan_kegiatan: null,
        subkegiatan: null, indikator_subkegiatan: null, target_subkegiatan: null, satuan_subkegiatan: null,
      },
    ],
    blud: { ...bludOk, status: 'OK' as const, total: 800, label: 'DPA 2027 · 31-12-2026' },
    penerimaBludBawaan: null,
  })
  const daftarBlud = entitasSumberBlud(pratinjauBlud.renaksi, 'program')
  ok('A34 entitasSumberBlud menemukan program yang punya sub-kegiatan bersumber BLUD beserta nominalnya',
    daftarBlud.length === 1 && daftarBlud[0]?.nama === 'Program BLUD' && daftarBlud[0]?.nominal_blud === 500,
    JSON.stringify(daftarBlud))
  const daftarBludKeg = entitasSumberBlud(pratinjauBlud.renaksi, 'kegiatan')
  ok('A34a entitasSumberBlud level kegiatan menemukan kegiatan BLUD',
    daftarBludKeg.length === 1 && daftarBludKeg[0]?.nama === 'Kegiatan BLUD' && daftarBludKeg[0]?.nominal_blud === 500,
    JSON.stringify(daftarBludKeg))
  const drafBlud = susunDrafPk(pratinjauBlud, {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: PENERIMA_BLUD_DENGAN,
  })
  ok('A35 pilihan Dengan BLUD menambah lampiran & anggaran BLUD dengan nominal Rekap PJ BLUD versi terpilih (bukan pagu BLUD Renaksi)',
    drafBlud.lampiran.some(l => l.uraian === 'Outcome Program BLUD' && l.indikator === 'Indikator BLUD' && l.renaksi_id === 30)
    && drafBlud.lampiran.some(l => l.uraian === 'Program A' && l.indikator === 'Indikator Program A')
    && drafBlud.anggaran.some(a => a.uraian === 'Program BLUD' && a.keterangan_sumber === 'BLUD' && a.nominal === 800 && a.auto_filled_from_blud === true)
    && !drafBlud.anggaran.some(a => a.uraian === 'Program BLUD' && a.nominal === 500)
    && drafBlud.anggaran.some(a => a.uraian === 'Program A' && a.keterangan_sumber === 'APBD' && a.nominal === 1000)
    && !drafBlud.dilewati.some(d => d.renaksi_id === 30)
    && !drafBlud.peringatan.some(p => /Porsi BLUD tidak diisi/i.test(p)),
    JSON.stringify(drafBlud))
  const drafTanpaBlud = susunDrafPk(pratinjauBlud, {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: null,
  })
  ok('A36 tanpa pilihan Dengan BLUD entitas BLUD di luar wilayah tetap dilewati',
    !drafTanpaBlud.lampiran.some(l => l.indikator === 'Indikator BLUD')
    && drafTanpaBlud.dilewati.some(d => d.renaksi_id === 30),
    JSON.stringify(drafTanpaBlud))
  const drafTanpaEntitasBlud = susunDrafPk(pratinjauDasar({
    renaksi: [
      ra(10, 'sub-kegiatan', { kegiatan: 'Kegiatan A', sub_kegiatan: 'Sub A', pagu_rincian: [{ sumber: 'APBD', pagu: 1000, pagu_perubahan: null }] }),
      ra(11, 'kegiatan', { kegiatan: 'Kegiatan A' }),
      ra(12, 'program', { indikator: 'Indikator Program A' }),
    ],
  }), {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: PENERIMA_BLUD_DENGAN,
  })
  ok('A37 Dengan BLUD tanpa entitas BLUD di Renaksi memberi peringatan',
    drafTanpaEntitasBlud.peringatan.some(p => /tidak ada entitas Renaksi bersumber dana BLUD/i.test(p)),
    JSON.stringify(drafTanpaEntitasBlud.peringatan))

  const pratinjauBludBelum = {
    ...pratinjauBlud,
    blud: { ...bludOk, status: 'BELUM_DIPETAKAN' as const, total: 0, label: 'Belum dipetakan' },
  }
  const drafBludBelum = susunDrafPk(pratinjauBludBelum, {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: PENERIMA_BLUD_DENGAN,
  })
  ok('A38 Dengan BLUD tanpa angka DPA (unit belum dipetakan) tidak memakai pagu BLUD Renaksi: lampiran tetap ada, anggaran BLUD dilewati + peringatan',
    drafBludBelum.lampiran.some(l => l.uraian === 'Outcome Program BLUD')
    && !drafBludBelum.anggaran.some(a => a.uraian === 'Program BLUD')
    && !drafBludBelum.anggaran.some(a => a.nominal === 500)
    && drafBludBelum.anggaran.some(a => a.uraian === 'Program A' && a.nominal === 1000)
    && drafBludBelum.peringatan.some(p => /Porsi BLUD tidak diisi/i.test(p)),
    JSON.stringify(drafBludBelum))

  const kbl1 = kunciEntitasBaris('program', { program: 'Program BLUD', outcome_program: 'Outcome Program BLUD' })
  const kbl2 = kunciEntitasBaris('program', { program: 'Program BLUD 2', outcome_program: 'Outcome Program BLUD 2' })
  const pratinjauBludDua = pratinjauDasar({
    klasifikasi: [
      { renaksi_id: 30, entitas_key: kbl1, level: 'program' as const, level_pk: 'program' as const, nama: 'Program BLUD', pj_id: 1, unit_pj: 'Wadir', status: 'bukan_wilayah' as const, alasan: [], milik_subunit: null },
      { renaksi_id: 40, entitas_key: kbl2, level: 'program' as const, level_pk: 'program' as const, nama: 'Program BLUD 2', pj_id: 1, unit_pj: 'Wadir', status: 'bukan_wilayah' as const, alasan: [], milik_subunit: null },
    ],
    renaksi: [
      ra(30, 'program', { program: 'Program BLUD', sasaran: 'Sasaran B1', outcome_program: 'Outcome Program BLUD', indikator: 'Indikator BLUD' }),
      ra(32, 'kegiatan', { program: 'Program BLUD', kegiatan: 'Kegiatan BLUD', sasaran: 'Sasaran B1', outcome_kegiatan: 'Outcome Kegiatan BLUD' }),
      ra(31, 'sub-kegiatan', {
        program: 'Program BLUD', kegiatan: 'Kegiatan BLUD', sub_kegiatan: 'Sub BLUD', sasaran: 'Sasaran B1',
        pagu_rincian: [{ sumber: 'BLUD', pagu: 500, pagu_perubahan: null }],
      }),
      ra(40, 'program', { program: 'Program BLUD 2', sasaran: 'Sasaran B2', outcome_program: 'Outcome Program BLUD 2', indikator: 'Indikator BLUD 2' }),
      ra(42, 'kegiatan', { program: 'Program BLUD 2', kegiatan: 'Kegiatan BLUD 2', sasaran: 'Sasaran B2', outcome_kegiatan: 'Outcome Kegiatan BLUD 2' }),
      ra(41, 'sub-kegiatan', {
        program: 'Program BLUD 2', kegiatan: 'Kegiatan BLUD 2', sub_kegiatan: 'Sub BLUD 2', sasaran: 'Sasaran B2',
        pagu_rincian: [{ sumber: 'BLUD', pagu: 1500, pagu_perubahan: null }],
      }),
    ],
    masterProgram: [
      { program: 'Program BLUD', kegiatan: null, subkegiatan: null, level: 'program' as const },
      { program: 'Program BLUD 2', kegiatan: null, subkegiatan: null, level: 'program' as const },
    ],
    masterSasaran: [
      {
        program: 'Outcome Program BLUD', indikator_program: 'Indikator BLUD', target_program: '50', satuan_program: '%',
        kegiatan: null, indikator_kegiatan: null, target_kegiatan: null, satuan_kegiatan: null,
        subkegiatan: null, indikator_subkegiatan: null, target_subkegiatan: null, satuan_subkegiatan: null,
      },
      {
        program: 'Outcome Program BLUD 2', indikator_program: 'Indikator BLUD 2', target_program: '50', satuan_program: '%',
        kegiatan: null, indikator_kegiatan: null, target_kegiatan: null, satuan_kegiatan: null,
        subkegiatan: null, indikator_subkegiatan: null, target_subkegiatan: null, satuan_subkegiatan: null,
      },
    ],
    blud: { ...bludOk, status: 'OK' as const, total: 800, label: 'DPA 2027 · 31-12-2026' },
    penerimaBludBawaan: null,
  })
  const porsiBludDua = porsiBludEntitas(pratinjauBludDua)
  const drafBludDua = susunDrafPk(pratinjauBludDua, {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: PENERIMA_BLUD_DENGAN,
  })
  ok('A39 dua entitas BLUD membagi total DPA sebanding pagu Renaksi — jumlah baris anggaran tetap sama dengan total DPA (tanpa dobel)',
    porsiBludDua.length === 2
    && porsiBludDua[0]?.nominal_blud === 200 && porsiBludDua[1]?.nominal_blud === 600
    && drafBludDua.anggaran.find(a => a.uraian === 'Program BLUD')?.nominal === 200
    && drafBludDua.anggaran.find(a => a.uraian === 'Program BLUD 2')?.nominal === 600
    && drafBludDua.anggaran.reduce((s, a) => s + a.nominal, 0) === 800,
    JSON.stringify({ porsi: porsiBludDua, anggaran: drafBludDua.anggaran }))

  const pratinjauBludHilang = {
    ...pratinjauBludDua,
    klasifikasi: pratinjauBludDua.klasifikasi.map(k => k.entitas_key === kbl2
      ? {
          ...k, status: 'perlu_dicek' as const,
          alasan: [{ kode: 'entitas_hilang' as const, pesan: 'Entitas "Program BLUD 2" tidak ada di Master Program & Master Sasaran.' }],
        }
      : k),
  }
  const porsiBludHilang = porsiBludEntitas(pratinjauBludHilang)
  const drafBludHilang = susunDrafPk(pratinjauBludHilang, {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: PENERIMA_BLUD_DENGAN,
  })
  ok('A40 entitas BLUD yang dilewati (entitas_hilang) tidak ikut pembagian porsi — total DPA tetap masuk ke entitas yang dipakai',
    porsiBludHilang.length === 1 && porsiBludHilang[0]?.key === kbl1 && porsiBludHilang[0]?.nominal_blud === 800
    && drafBludHilang.anggaran.find(a => a.uraian === 'Program BLUD')?.nominal === 800
    && !drafBludHilang.anggaran.some(a => a.uraian === 'Program BLUD 2'),
    JSON.stringify({ porsi: porsiBludHilang, anggaran: drafBludHilang.anggaran }))

  const pratinjauBludTanpaSasaran = {
    ...pratinjauBludDua,
    masterSasaran: pratinjauBludDua.masterSasaran.filter(s => s.program !== 'Outcome Program BLUD 2'),
  }
  const porsiBludTanpaSasaran = porsiBludEntitas(pratinjauBludTanpaSasaran)
  const drafBludTanpaSasaran = susunDrafPk(pratinjauBludTanpaSasaran, {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: PENERIMA_BLUD_DENGAN,
  })
  ok('A41 entitas BLUD tanpa sasaran di Master Sasaran tidak ikut pembagian porsi dan dilaporkan dilewati',
    porsiBludTanpaSasaran.length === 1 && porsiBludTanpaSasaran[0]?.key === kbl1
    && porsiBludTanpaSasaran[0]?.nominal_blud === 800
    && drafBludTanpaSasaran.anggaran.find(a => a.uraian === 'Program BLUD')?.nominal === 800
    && !drafBludTanpaSasaran.anggaran.some(a => a.uraian === 'Program BLUD 2')
    && drafBludTanpaSasaran.dilewati.some(d => d.renaksi_id === 40 && /tidak punya sasaran/i.test(d.alasan)),
    JSON.stringify({ porsi: porsiBludTanpaSasaran, draf: drafBludTanpaSasaran }))

  // ── §8: checklist semua/sebagian + BLUD otomatis ──
  const drafSebagian = susunDrafPk(pratinjauDua, {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: null,
    entitas_dipilih: new Set([kA]), blud_otomatis: false,
  })
  ok('A42 checklist sebagian: entitas yang tidak dicentang tidak masuk lampiran/anggaran dan dilaporkan dilewati',
    drafSebagian.lampiran.length === 1 && drafSebagian.lampiran[0]?.uraian === 'Program A'
    && drafSebagian.anggaran.length === 1 && drafSebagian.anggaran[0]?.uraian === 'Program A'
    && drafSebagian.dilewati.some(d => d.renaksi_id === 30 && /dicentang/i.test(d.alasan)),
    JSON.stringify(drafSebagian))

  const deteksiTanpaBludTerpilih = deteksiBludOtomatis(pratinjauBlud, new Set([kA]))
  ok('A43 unit punya entitas bersumber BLUD tetapi tidak dicentang → tidak fallback ke entitas lain',
    deteksiTanpaBludTerpilih.mode === 'tanpa' && deteksiTanpaBludTerpilih.sumber_blud_tidak_terpakai === true,
    JSON.stringify(deteksiTanpaBludTerpilih))
  const drafAutoTanpaBludTerpilih = susunDrafPk(pratinjauBlud, {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: null,
    entitas_dipilih: new Set([kA]), blud_otomatis: true,
  })
  ok('A43a BLUD tidak dipindahkan ke entitas non-BLUD yang dicentang saat entitas bersumber BLUD tidak dicentang',
    drafAutoTanpaBludTerpilih.lampiran.length === 1 && drafAutoTanpaBludTerpilih.lampiran[0]?.uraian === 'Program A'
    && drafAutoTanpaBludTerpilih.anggaran.length === 1
    && drafAutoTanpaBludTerpilih.anggaran[0]?.uraian === 'Program A'
    && drafAutoTanpaBludTerpilih.anggaran[0]?.keterangan_sumber === 'APBD'
    && drafAutoTanpaBludTerpilih.anggaran[0]?.nominal === 1000
    && drafAutoTanpaBludTerpilih.anggaran[0]?.auto_filled_from_blud === false
    && drafAutoTanpaBludTerpilih.peringatan.some(p => /bersumber dana BLUD/i.test(p) && /tidak dicentang/i.test(p)),
    JSON.stringify(drafAutoTanpaBludTerpilih))

  const deteksiPenerima = deteksiBludOtomatis(pratinjauBlud, new Set([kBlud]))
  ok('A44 deteksi otomatis entitas bersumber BLUD terpilih → menempel ke entitas itu (penerima entitas)',
    deteksiPenerima.mode === 'penerima' && deteksiPenerima.kunci_penerima.includes(kBlud)
    && !deteksiPenerima.kunci_penerima.includes(kA), JSON.stringify(deteksiPenerima))
  const drafAutoPenerima = susunDrafPk(pratinjauBlud, {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: null,
    entitas_dipilih: new Set([kBlud]), blud_otomatis: true,
  })
  ok('A44a BLUD otomatis pada entitas bersumber BLUD memakai total DPA unit utuh ke entitas terpilih',
    drafAutoPenerima.lampiran.some(l => l.uraian === 'Outcome Program BLUD')
    && !drafAutoPenerima.lampiran.some(l => l.uraian === 'Program A')
    && drafAutoPenerima.anggaran.length === 1
    && drafAutoPenerima.anggaran[0]?.uraian === 'Program BLUD'
    && drafAutoPenerima.anggaran[0]?.keterangan_sumber === 'BLUD'
    && drafAutoPenerima.anggaran[0]?.nominal === 800
    && drafAutoPenerima.dilewati.some(d => d.renaksi_id === 12 && /dicentang/i.test(d.alasan)),
    JSON.stringify(drafAutoPenerima))

  // Fallback tanpa sumber BLUD Renaksi dengan dua entitas terpilih: porsi dibagi sebanding pagu Renaksi.
  const kC = kunciEntitasBaris('program', { program: 'Program C' })
  const sasaranC = {
    program: 'Program C', indikator_program: 'Indikator Program C', target_program: '100', satuan_program: '%',
    kegiatan: null, indikator_kegiatan: null, target_kegiatan: null, satuan_kegiatan: null,
    subkegiatan: null, indikator_subkegiatan: null, target_subkegiatan: null, satuan_subkegiatan: null,
  }
  const pratinjauFallbackDua = pratinjauDasar({
    klasifikasi: [
      { renaksi_id: 12, entitas_key: kA, level: 'program' as const, level_pk: 'program' as const, nama: 'Program A', pj_id: 3, unit_pj: 'Program A', status: 'cocok' as const, alasan: [], milik_subunit: null },
      { renaksi_id: 60, entitas_key: kC, level: 'program' as const, level_pk: 'program' as const, nama: 'Program C', pj_id: 3, unit_pj: 'Program A', status: 'cocok' as const, alasan: [], milik_subunit: null },
    ],
    renaksi: [
      ra(10, 'sub-kegiatan', { kegiatan: 'Kegiatan A', sub_kegiatan: 'Sub A', pagu_rincian: [{ sumber: 'APBD', pagu: 1000, pagu_perubahan: null }] }),
      ra(11, 'kegiatan', { kegiatan: 'Kegiatan A' }),
      ra(12, 'program', { indikator: 'Indikator Program A' }),
      ra(60, 'program', { program: 'Program C', sasaran: 'Sasaran C', indikator: 'Indikator Program C' }),
      ra(62, 'kegiatan', { program: 'Program C', kegiatan: 'Kegiatan C', sasaran: 'Sasaran C' }),
      ra(61, 'sub-kegiatan', { program: 'Program C', kegiatan: 'Kegiatan C', sub_kegiatan: 'Sub C', pagu_rincian: [{ sumber: 'APBD', pagu: 3000, pagu_perubahan: null }] }),
    ],
    masterProgram: [
      { program: 'Program A', kegiatan: null, subkegiatan: null, level: 'program' as const },
      { program: 'Program C', kegiatan: 'Kegiatan C', subkegiatan: 'Sub C', level: 'subkegiatan' as const },
      { program: 'Program C', kegiatan: 'Kegiatan C', subkegiatan: null, level: 'kegiatan' as const },
      { program: 'Program C', kegiatan: null, subkegiatan: null, level: 'program' as const },
    ],
    masterSasaran: [
      { program: 'Program A', indikator_program: 'Indikator Program A', target_program: '100', satuan_program: '%', kegiatan: null, indikator_kegiatan: null, target_kegiatan: null, satuan_kegiatan: null, subkegiatan: null, indikator_subkegiatan: null, target_subkegiatan: null, satuan_subkegiatan: null },
      sasaranC,
    ],
    blud: { ...bludOk, status: 'OK' as const, total: 800 },
    penerimaBludBawaan: null,
  })
  const deteksiFallbackDua = deteksiBludOtomatis(pratinjauFallbackDua, new Set([kA, kC]))
  const drafFallbackDua = susunDrafPk(pratinjauFallbackDua, {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: null,
    entitas_dipilih: new Set([kA, kC]), blud_otomatis: true,
  })
  ok('A45 fallback Dengan BLUD otomatis beberapa entitas tidak membagi nominal secara kira-kira: BLUD tidak masuk, muncul peringatan pilih satu entitas/Manual',
    deteksiFallbackDua.mode === 'dengan_blud'
    && drafFallbackDua.anggaran.find(a => a.uraian === 'Program A')?.nominal === 1000
    && drafFallbackDua.anggaran.find(a => a.uraian === 'Program A')?.keterangan_sumber === 'APBD'
    && drafFallbackDua.anggaran.find(a => a.uraian === 'Program C')?.nominal === 3000
    && drafFallbackDua.anggaran.find(a => a.uraian === 'Program C')?.keterangan_sumber === 'APBD'
    && drafFallbackDua.anggaran.every(a => !a.auto_filled_from_blud)
    && drafFallbackDua.peringatan.some(p => /tidak ada entitas Renaksi bersumber dana BLUD/i.test(p)
      && /satu entitas|Manual/i.test(p)),
    JSON.stringify({ deteksi: deteksiFallbackDua, draf: drafFallbackDua }))
  const drafFallbackSatuDariDua = susunDrafPk(pratinjauFallbackDua, {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: null,
    entitas_dipilih: new Set([kA]), blud_otomatis: true,
  })
  ok('A45a fallback Dengan BLUD otomatis dengan tepat satu entitas dicentang: seluruh porsi DPA unit masuk ke entitas itu',
    drafFallbackSatuDariDua.anggaran.length === 1
    && drafFallbackSatuDariDua.anggaran[0]?.uraian === 'Program A'
    && drafFallbackSatuDariDua.anggaran[0]?.keterangan_sumber === 'APBD & BLUD'
    && drafFallbackSatuDariDua.anggaran[0]?.nominal === 1800
    && drafFallbackSatuDariDua.anggaran[0]?.auto_filled_from_blud === true
    && !drafFallbackSatuDariDua.peringatan.some(p => /tidak ada entitas Renaksi bersumber dana BLUD/i.test(p)),
    JSON.stringify(drafFallbackSatuDariDua))

  const pratinjauTanpaBludAuto = pratinjauDasar({
    renaksi: [
      ra(10, 'sub-kegiatan', { kegiatan: 'Kegiatan A', sub_kegiatan: 'Sub A', pagu_rincian: [{ sumber: 'APBD', pagu: 1000, pagu_perubahan: null }] }),
      ra(11, 'kegiatan', { kegiatan: 'Kegiatan A' }),
      ra(12, 'program', { indikator: 'Indikator Program A' }),
    ],
    blud: { ...bludOk, status: 'BELUM_DIPETAKAN' as const, total: 0, label: 'Belum dipetakan' },
  })
  const deteksiTanpa = deteksiBludOtomatis(pratinjauTanpaBludAuto, new Set([kA]))
  const drafTanpaBludAuto = susunDrafPk(pratinjauTanpaBludAuto, {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: null,
    entitas_dipilih: new Set([kA]), blud_otomatis: true,
  })
  ok('A46 otomatis tanpa porsi DPA BLUD → tanpa BLUD, angka non-BLUD tetap dipakai',
    deteksiTanpa.mode === 'tanpa'
    && drafTanpaBludAuto.anggaran.length === 1
    && drafTanpaBludAuto.anggaran[0]?.keterangan_sumber === 'APBD'
    && drafTanpaBludAuto.anggaran[0]?.nominal === 1000
    && drafTanpaBludAuto.anggaran[0]?.auto_filled_from_blud === false,
    JSON.stringify({ deteksi: deteksiTanpa, anggaran: drafTanpaBludAuto.anggaran }))
  ok('A47 checklist kosong → mode BLUD otomatis tanpa',
    deteksiBludOtomatis(pratinjauBlud, new Set<string>()).mode === 'tanpa')

  // ── §8.3: BLUD hanya untuk baris outcome yang benar-benar bersumber BLUD ──
  const progX = 'Program X'
  const kCRR = kunciEntitasBaris('program', { program: progX, outcome_program: 'Outcome BLUD CRR' })
  const kAPBD = kunciEntitasBaris('program', { program: progX, outcome_program: 'Outcome APBD' })
  const kKosong = kunciEntitasBaris('program', { program: progX, outcome_program: 'Outcome Tanpa Anggaran' })
  const sasaranX = (outcome: string, indikator: string) => ({
    program: outcome, indikator_program: indikator, target_program: '100', satuan_program: '%',
    kegiatan: null, indikator_kegiatan: null, target_kegiatan: null, satuan_kegiatan: null,
    subkegiatan: null, indikator_subkegiatan: null, target_subkegiatan: null, satuan_subkegiatan: null,
  })
  const renaksiCampur = [
    ra(1, 'program', { program: progX, outcome_program: 'Outcome BLUD CRR', indikator: 'Indikator CRR' }),
    ra(2, 'kegiatan', { program: progX, kegiatan: 'Kegiatan BLUD', outcome_kegiatan: 'Outcome Kegiatan BLUD' }),
    ra(3, 'sub-kegiatan', {
      program: progX, kegiatan: 'Kegiatan BLUD', sub_kegiatan: 'Sub BLUD',
      outcome_sub_kegiatan: 'Outcome Sub BLUD', indikator: 'Indikator Sub BLUD',
      pagu_rincian: [{ sumber: 'BLUD', pagu: 500, pagu_perubahan: null }],
    }),
    ra(4, 'program', { program: progX, outcome_program: 'Outcome APBD', indikator: 'Indikator APBD' }),
    ra(5, 'kegiatan', { program: progX, kegiatan: 'Kegiatan APBD', outcome_kegiatan: 'Outcome Kegiatan APBD' }),
    ra(6, 'sub-kegiatan', {
      program: progX, kegiatan: 'Kegiatan APBD', sub_kegiatan: 'Sub APBD',
      outcome_sub_kegiatan: 'Outcome Sub APBD', indikator: 'Indikator Sub APBD',
      pagu_rincian: [{ sumber: 'APBD', pagu: 1000, pagu_perubahan: null }],
    }),
    ra(7, 'program', { program: progX, outcome_program: 'Outcome Tanpa Anggaran', indikator: 'Indikator Kosong' }),
  ]
  ok('A48 idBarisSumberBlud menemukan baris BLUD di level program, kegiatan, dan sub-kegiatan',
    [...idBarisSumberBlud(renaksiCampur, 'program')].join(',') === '1'
    && [...idBarisSumberBlud(renaksiCampur, 'kegiatan')].join(',') === '2'
    && [...idBarisSumberBlud(renaksiCampur, 'subkegiatan')].join(',') === '3')
  const tautanBlud = [
    ra(10, 'program', { program: 'Program T', outcome_program: 'Outcome A' }),
    ra(20, 'program', { program: 'Program T', outcome_program: 'Outcome B' }),
    ra(15, 'kegiatan', { program: 'Program T', kegiatan: 'Kegiatan T', induk_indikator_id: 20 }),
    ra(12, 'sub-kegiatan', {
      program: 'Program T', kegiatan: 'Kegiatan T', sub_kegiatan: 'Sub T', induk_indikator_id: 15,
      pagu_rincian: [{ sumber: 'BLUD', pagu: 10, pagu_perubahan: null }],
    }),
  ]
  ok('A49 tautan induk Renaksi menentukan baris BLUD, bukan urutan id',
    [...idBarisSumberBlud(tautanBlud, 'program')].join(',') === '20')
  const pratinjauCampur = pratinjauDasar({
    klasifikasi: [
      { renaksi_id: 1, entitas_key: kCRR, level: 'program' as const, level_pk: 'program' as const, nama: 'Outcome BLUD CRR', pj_id: 1, unit_pj: 'Wadir', status: 'bukan_wilayah' as const, alasan: [], milik_subunit: null },
      { renaksi_id: 4, entitas_key: kAPBD, level: 'program' as const, level_pk: 'program' as const, nama: 'Outcome APBD', pj_id: 1, unit_pj: 'Wadir', status: 'perlu_dicek' as const, alasan: [], milik_subunit: null },
      { renaksi_id: 7, entitas_key: kKosong, level: 'program' as const, level_pk: 'program' as const, nama: 'Outcome Tanpa Anggaran', pj_id: 1, unit_pj: 'Wadir', status: 'perlu_dicek' as const, alasan: [], milik_subunit: null },
    ],
    renaksi: renaksiCampur,
    masterProgram: [{ program: progX, kegiatan: null, subkegiatan: null, level: 'program' as const }],
    masterSasaran: [
      sasaranX('Outcome BLUD CRR', 'Indikator CRR'),
      sasaranX('Outcome APBD', 'Indikator APBD'),
      sasaranX('Outcome Tanpa Anggaran', 'Indikator Kosong'),
    ],
    blud: { ...bludOk, status: 'OK' as const, total: 800, label: 'DPA 2027 · 31-12-2026' },
    penerimaBludBawaan: null,
    barisMilikUnit: [3, 6],
    subPjTidakJelas: [],
  })
  const daftarCampur = entitasSumberBlud(pratinjauCampur.renaksi, 'program')
  ok('A50 entitasSumberBlud memisahkan outcome: hanya outcome BLUD yang jadi entitas BLUD',
    daftarCampur.length === 1 && daftarCampur[0]?.key === kCRR
    && daftarCampur[0]?.nama === 'Outcome BLUD CRR' && daftarCampur[0]?.nominal_blud === 500,
    JSON.stringify(daftarCampur))
  const drafCampurAuto = susunDrafPk(pratinjauCampur, {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: null,
    entitas_dipilih: new Set([kCRR]), blud_otomatis: true,
  })
  ok('A51 BLUD otomatis satu program dengan 3 outcome dan hanya outcome BLUD dicentang → lampiran & BLUD hanya outcome CRR',
    drafCampurAuto.lampiran.length === 1
    && drafCampurAuto.lampiran[0]?.uraian === 'Outcome BLUD CRR'
    && drafCampurAuto.anggaran.length === 1
    && drafCampurAuto.anggaran[0]?.keterangan_sumber === 'BLUD'
    && drafCampurAuto.anggaran[0]?.nominal === 800
    && drafCampurAuto.dilewati.some(d => d.renaksi_id === 4 && /dicentang/i.test(d.alasan))
    && drafCampurAuto.dilewati.some(d => d.renaksi_id === 7 && /dicentang/i.test(d.alasan)),
    JSON.stringify(drafCampurAuto))
  const drafCampurManual = susunDrafPk(pratinjauCampur, {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: PENERIMA_BLUD_DENGAN,
  })
  ok('A52 Dengan BLUD manual juga hanya memasukkan sasaran bersumber BLUD, bukan semua outcome satu program',
    drafCampurManual.lampiran.length === 1
    && drafCampurManual.lampiran[0]?.uraian === 'Outcome BLUD CRR'
    && drafCampurManual.anggaran.length === 1
    && drafCampurManual.anggaran[0]?.keterangan_sumber === 'BLUD'
    && drafCampurManual.anggaran[0]?.nominal === 800
    && drafCampurManual.dilewati.some(d => d.renaksi_id === 4),
    JSON.stringify(drafCampurManual))
  const pratinjauCampurCocok = {
    ...pratinjauCampur,
    klasifikasi: pratinjauCampur.klasifikasi.map(k => k.renaksi_id === 1
      ? { ...k, status: 'cocok' as const }
      : k.renaksi_id === 4 || k.renaksi_id === 7
        ? { ...k, status: 'cocok' as const }
        : k),
  }
  const drafCampurSemua = susunDrafPk(pratinjauCampurCocok, {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: null,
  })
  ok('A53 program dengan 3 outcome cocok: tiap outcome jadi entitas terpisah; anggaran tetap satu baris program',
    drafCampurSemua.lampiran.length === 3
    && drafCampurSemua.lampiran.some(l => l.uraian === 'Outcome BLUD CRR')
    && drafCampurSemua.lampiran.some(l => l.uraian === 'Outcome APBD')
    && drafCampurSemua.lampiran.some(l => l.uraian === 'Outcome Tanpa Anggaran')
    && drafCampurSemua.anggaran.length === 1
    && drafCampurSemua.anggaran[0]?.uraian === progX
    && drafCampurSemua.anggaran[0]?.keterangan_sumber === 'APBD'
    && drafCampurSemua.anggaran[0]?.nominal === 1000,
    JSON.stringify(drafCampurSemua))
  const kunciSemua = new Set([kCRR, kAPBD, kKosong])
  const drafCampurAutoSemua = susunDrafPk(pratinjauCampurCocok, {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: null,
    entitas_dipilih: kunciSemua, blud_otomatis: true,
  })
  const deteksiCampurSemua = deteksiBludOtomatis(pratinjauCampurCocok, kunciSemua)
  const drafCampurAutoBludSaja = susunDrafPk(pratinjauCampurCocok, {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: null,
    entitas_dipilih: new Set([kCRR]), blud_otomatis: true,
  })
  ok('A54 semua outcome cocok: deteksi BLUD hanya ke outcome CRR; cek semua → 3 lampiran + 1 baris APBD & BLUD; cek CRR saja → 1 lampiran BLUD',
    kunciSemua.size === 3
    && deteksiCampurSemua.mode === 'penerima'
    && deteksiCampurSemua.porsi.length === 1 && deteksiCampurSemua.porsi[0]?.key === kCRR
    && drafCampurAutoSemua.lampiran.length === 3
    && drafCampurAutoSemua.anggaran.length === 1
    && drafCampurAutoSemua.anggaran[0]?.keterangan_sumber === 'APBD & BLUD'
    && drafCampurAutoSemua.anggaran[0]?.nominal === 1800
    && drafCampurAutoBludSaja.lampiran.length === 1
    && drafCampurAutoBludSaja.lampiran[0]?.uraian === 'Outcome BLUD CRR'
    && drafCampurAutoBludSaja.anggaran.length === 1
    && drafCampurAutoBludSaja.anggaran[0]?.keterangan_sumber === 'BLUD'
    && drafCampurAutoBludSaja.anggaran[0]?.nominal === 800,
    JSON.stringify({ deteksi: deteksiCampurSemua, semua: drafCampurAutoSemua, blud: drafCampurAutoBludSaja }))

  const ringkasanUji = ringkasBatch([
    { unit: 'A', status: 'dibuat', message: 'ok' },
    { unit: 'B', status: 'sudah_ada', message: 'ada' },
    { unit: 'C', status: 'dilewati', message: 'kosong' },
    { unit: 'D', status: 'gagal', message: 'gagal' },
    { unit: 'E', status: 'dibuat', message: 'ok' },
  ])
  ok('A55 ringkasan hasil batch menghitung tiap status',
    ringkasanUji.dibuat === 2 && ringkasanUji.sudah_ada === 1
    && ringkasanUji.dilewati === 1 && ringkasanUji.gagal === 1
    && BATAS_UNIT_BATCH === 100)

  // Jalur yang dipakai batch harus sama dengan mode otomatis satu unit: semua entitas,
  // BLUD otomatis, "Perlu dicek" tidak ikut. Pemisahan outcome tetap terjaga karena
  // batch tidak menyusun ulang lampiran/anggaran.
  const drafBatchSetara = susunDrafPk(pratinjauCampurCocok, {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: null,
    entitas_dipilih: null, blud_otomatis: true,
  })
  ok('A56 draf batch (tanpa filter entitas + BLUD otomatis) menjaga outcome terpisah, BLUD hanya ke CRR, anggaran satu baris program',
    drafBatchSetara.lampiran.length === 3
    && drafBatchSetara.lampiran.some(l => l.uraian === 'Outcome BLUD CRR')
    && drafBatchSetara.lampiran.some(l => l.uraian === 'Outcome APBD')
    && drafBatchSetara.lampiran.some(l => l.uraian === 'Outcome Tanpa Anggaran')
    && drafBatchSetara.anggaran.length === 1
    && drafBatchSetara.anggaran[0]?.uraian === progX
    && drafBatchSetara.anggaran[0]?.keterangan_sumber === 'APBD & BLUD'
    && drafBatchSetara.anggaran[0]?.nominal === 1800,
    JSON.stringify(drafBatchSetara))
}

console.log('\nB. Server pratinjau Buat otomatis (statis + skema)')
{
  const { BuatOtomatisQuerySchema } = await import('../lib/data/pk-schemas')
  const q0 = BuatOtomatisQuerySchema.safeParse({ tahun: '2026', unit: 'Program A', jenis_pk: 'MURNI' })
  ok('B1 skema query menerima input dasar', q0.success, JSON.stringify(q0.success ? q0.data : q0.error.issues))
  ok('B2 skema menolak sumber/versi BLUD yang tidak berpasangan',
    !BuatOtomatisQuerySchema.safeParse({ tahun: '2026', unit: 'Program A', jenis_pk: 'MURNI', sumber_blud: 'dpa' }).success)
  ok('B3 skema menerima sumber+versi BLUD berpasangan',
    BuatOtomatisQuerySchema.safeParse({ tahun: '2026', unit: 'Program A', jenis_pk: 'PERUBAHAN', sumber_blud: 'dpa', versi_blud: '2026-01-05' }).success)
  ok('B4 skema menolak tahun/versi tidak sah',
    !BuatOtomatisQuerySchema.safeParse({ tahun: '1999', unit: 'Program A', jenis_pk: 'MURNI' }).success
    && !BuatOtomatisQuerySchema.safeParse({ tahun: '2026', unit: 'Program A', jenis_pk: 'MURNI', sumber_blud: 'dpa', versi_blud: '5-1-2026' }).success)

  const routePath = 'app/api/perjanjian-kinerja/buat-otomatis/route.ts'
  const servicePath = 'lib/data/pk-buat-otomatis.ts'
  const routeSrc = existsSync(routePath) ? readFileSync(routePath, 'utf8') : ''
  const serviceSrc = existsSync(servicePath) ? readFileSync(servicePath, 'utf8') : ''
  const urut = ['getSession', 'pkMati', "bolehEditMenu", "'form'", 'pkRateLimit', "'buat-otomatis'", 'muatPratinjauBuatOtomatis({']
  const posisi = urut.map(s => routeSrc.indexOf(s))
  ok('B5 route ada dan memakai urutan getSession→pkMati→bolehEditMenu(form)→rate limit→service',
    routeSrc !== '' && posisi.every(p => p >= 0) && posisi.every((p, i) => i === 0 || p > posisi[i - 1]), JSON.stringify(posisi))
  ok('B6 route menjawab 409 untuk PK_SUDAH_ADA dan menulis audit PK_BUAT_OTOMATIS_PREVIEW',
    /PK_BUAT_OTOMATIS_PREVIEW/.test(routeSrc) && /409/.test(routeSrc) && /muatPratinjauBuatOtomatis/.test(routeSrc))
  ok('B7 service ada dan menolak Master kosong + dokumen ganda dengan dokumen_id',
    /MASTER_BELUM_LENGKAP/.test(serviceSrc) && /kurang/.test(serviceSrc)
    && /PK_SUDAH_ADA/.test(serviceSrc) && /dokumen_id/.test(serviceSrc)
    && /getPejabatByUnit/.test(serviceSrc) && /klasifikasiBarisRenaksi/.test(serviceSrc))
  ok('B8 service memakai pilihanVersiBlud, sumberPaguTahun, dan nominalBludUnit',
    /pilihanVersiBlud/.test(serviceSrc) && /sumberPaguTahun/.test(serviceSrc) && /nominalBludUnit/.test(serviceSrc))
  const auditSrc = readFileSync('lib/security/auditlog.ts', 'utf8')
  ok('B9 event audit PK_BUAT_OTOMATIS_PREVIEW terdaftar', auditSrc.includes("'PK_BUAT_OTOMATIS_PREVIEW'"))
  ok('B10 service mengirim barisMilikUnit dan memakai pagu per wilayah unit + pejabat Plt',
    /idBarisMilikUnit/.test(serviceSrc) && /barisMilikUnit:/.test(serviceSrc)
    && /barisSubMilikEntitas/.test(serviceSrc) && /pejabatUnitAtauPlt/.test(serviceSrc))
  ok('B11 service mengirim daftar sub-kegiatan ber-PJ bentrok/tidak jelas untuk peringatan pratinjau',
    /idSubPjTidakJelas/.test(serviceSrc) && /subPjTidakJelas:/.test(serviceSrc), serviceSrc.slice(0, 200))

  const { BuatOtomatisBatchBodySchema } = await import('../lib/data/pk-schemas')
  const batchDasar = {
    tahun: '2027', tanggal_dokumen: '2027-01-02', jenis_pk: 'MURNI',
    units: ['Wadir Umum dan Keuangan', 'Wadir Pelayanan'],
  }
  ok('B12 skema batch menerima beberapa unit dan menolak daftar kosong/ganda/tanggal salah',
    BuatOtomatisBatchBodySchema.safeParse(batchDasar).success
    && !BuatOtomatisBatchBodySchema.safeParse({ ...batchDasar, units: [] }).success
    && !BuatOtomatisBatchBodySchema.safeParse({ ...batchDasar, units: ['A', 'A'] }).success
    && !BuatOtomatisBatchBodySchema.safeParse({ ...batchDasar, tanggal_dokumen: '2-1-2027' }).success
    && !BuatOtomatisBatchBodySchema.safeParse({ ...batchDasar, units: Array.from({ length: 101 }, (_, i) => `U${i}`) }).success)
  ok('B13 route POST batch memakai guard, rate limit, service batch, dan audit batch',
    /export async function POST/.test(routeSrc)
    && /'buat-otomatis-batch'/.test(routeSrc)
    && /buatBatchBuatOtomatis\(/.test(routeSrc)
    && /PK_BUAT_OTOMATIS_BATCH/.test(routeSrc)
    && /PK_DOKUMEN_CREATE/.test(routeSrc)
    && /ringkasBatch\(/.test(routeSrc))
  const pkDataSrc = readFileSync('lib/data/pk.ts', 'utf8')
  const dokRouteSrc = readFileSync('app/api/perjanjian-kinerja/dokumen/route.ts', 'utf8')
  ok('B14 batch memakai satu jalur tulis dokumen: buatDokumenBaru dipakai POST dokumen & batch',
    /export async function buatDokumenBaru/.test(pkDataSrc)
    && /buatDokumenBaru\(d, session\.userId\)/.test(dokRouteSrc)
    && !/await withTransaction\(/.test(dokRouteSrc)
    && /buatDokumenBaru\(parsed\.data, input\.userId, \{ tolakGanda: true, batchId \}\)/.test(serviceSrc))
  ok('B15 service batch memakai muatPratinjauBuatOtomatis + susunDrafPk mode otomatis tanpa menyusun ulang aturan',
    /buatBatchBuatOtomatis/.test(serviceSrc)
    && /susunDrafPk\(pratinjau, \{[\s\S]*?ikut_perlu_dicek: new Set<number>\(\)[\s\S]*?entitas_dipilih: null[\s\S]*?blud_otomatis: true/.test(serviceSrc)
    && /pastikanRenaksiLampiranSah\(parsed\.data\.tahun, parsed\.data\.lampiran\)/.test(serviceSrc))
  ok('B17 pembuatan dokumen mengunci tahun + cek ulang ganda di transaksi yang sama (cegah dua DRAFT dari klik/permintaan bersamaan)',
    /acquireBludLock\(tx, 'pk_dokumen', String\(d\.tahun\)\)/.test(pkDataSrc)
    && /if \(opsi\.tolakGanda\)/.test(pkDataSrc)
    && /PkDokumenSudahAdaError/.test(pkDataSrc)
    && /PkDokumenSudahAdaError[\s\S]*?'sudah_ada'/.test(serviceSrc))
  ok('B18 kegagalan server tak terduga tidak membocorkan pesan DB ke layar dan dicatat di log server',
    !/Gagal membuat dokumen: \$\{err instanceof Error/.test(serviceSrc)
    && /console\.error\('\[buatBatchBuatOtomatis\]'/.test(serviceSrc)
    && /Gagal membuat dokumen karena kesalahan server\./.test(serviceSrc))
  const retensiSrc = readFileSync('lib/security/retensi-audit.ts', 'utf8')
  const pantauSrc = readFileSync('lib/security/pantau-audit.ts', 'utf8')
  ok('B16 event audit PK_BUAT_OTOMATIS_BATCH terdaftar di tipe, retensi, dan pantau',
    auditSrc.includes("'PK_BUAT_OTOMATIS_BATCH'")
    && /PK_BUAT_OTOMATIS_BATCH:\s*P/.test(retensiSrc)
    && /PK_BUAT_OTOMATIS_BATCH:\s*null/.test(pantauSrc))
}

console.log('\nC. Modal Buat otomatis dan pemasangan di Form PK (statis)')
{
  const modalPath = 'app/(dashboard)/perjanjian-kinerja/form/_components/BuatOtomatisModal.tsx'
  const formPath = 'app/(dashboard)/perjanjian-kinerja/form/form-client.tsx'
  const modalSrc = existsSync(modalPath) ? readFileSync(modalPath, 'utf8') : ''
  const formSrc = existsSync(formPath) ? readFileSync(formPath, 'utf8') : ''
  const tanpaKomentar = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
  const modalKode = tanpaKomentar(modalSrc)

  ok('C1 modal ada dan memanggil endpoint buat-otomatis + memakai susunDrafPk',
    modalSrc !== '' && /\/api\/perjanjian-kinerja\/buat-otomatis/.test(modalSrc) && /susunDrafPk\(/.test(modalSrc))
  ok('C2 modal menampilkan "Perlu dicek" dan centang bawaan kosong',
    /Perlu dicek/.test(modalSrc) && /useState<Set<number>>\(\(\) => new Set\(sesiAwal\.ikut\)\)/.test(modalSrc)
    && /ikut_perlu_dicek/.test(modalSrc) && /sessionStorage/.test(modalSrc))
  ok('C3 modal memakai PrimaButton, POST hanya ke endpoint buat-otomatis batch, tanpa window.alert/confirm',
    /PrimaButton/.test(modalSrc) && /method\s*:\s*'POST'/.test(modalKode)
    && /\/api\/perjanjian-kinerja\/buat-otomatis/.test(modalKode)
    && !/\/api\/perjanjian-kinerja\/dokumen/.test(modalKode)
    && !/window\.(alert|confirm)\s*\(/.test(modalSrc))
  ok('C4 modal tidak memakai atribut title= native',
    modalSrc !== '' && !/\btitle\s*=/.test(modalKode))

  ok('C5 form-client memasang tombol Buat otomatis hanya saat form baru & bolehUbah',
    /BuatOtomatisModal/.test(formSrc) && /form\.id === null && bolehUbah/.test(formSrc)
    && /Buat otomatis/.test(formSrc))
  ok('C6 form-client onTerapkan mengisi header lalu menggabungkan lampiran & anggaran lewat gabungDrafForm',
    /onTerapkan/.test(formSrc) && /unit_pertama:\s*draf\.unit/.test(formSrc)
    && /gabungDrafForm\(/.test(formSrc) && /genRowId\(\)/.test(formSrc)
    && /mode:\s*draf\.mode/.test(formSrc)
    && /Form terisi — periksa lalu klik Simpan/.test(formSrc))
  ok('C7 form-client tidak memakai window.alert/confirm baru',
    !/window\.(alert|confirm)\s*\(/.test(formSrc))
  ok('C8 modal punya pilihan Dengan BLUD dan menampilkan porsi BLUD entitas dari versi DPA/Pergeseran terpilih',
    /Dengan BLUD/.test(modalSrc) && /PENERIMA_BLUD_DENGAN/.test(modalSrc)
    && /porsiBludEntitas\(pratinjau\)/.test(modalSrc) && /entitasBlud/.test(modalSrc)
    && /entitasLevel\.length > 0 \|\| entitasBlud\.length > 0/.test(modalSrc)
    && /fmtRp\(e\.nominal_blud\)/.test(modalSrc))

  ok('C9 modal menyediakan checklist semua/sebagian entitas sebelum generate',
    /Pilih semua|Semua entitas|centang semua/i.test(modalSrc)
    && /type="checkbox"/.test(modalSrc) && /entitas_dipilih/.test(modalSrc)
    && /pilihSebagian|entitasDipilih/.test(modalSrc))
  ok('C10 modal memakai deteksi BLUD otomatis + fallback Dengan BLUD, mode manual tetap ada',
    /deteksiBludOtomatis/.test(modalSrc) && /blud_otomatis/.test(modalSrc)
    && /mode.*otomatis|otomatis.*manual/i.test(modalSrc)
    && /PENERIMA_BLUD_DENGAN/.test(modalSrc) && /Tanpa BLUD/.test(modalSrc))
  ok('C11 modal menjelaskan BLUD yang tidak dicentang tidak dipindahkan ke entitas lain',
    /sumber_blud_tidak_terpakai/.test(modalSrc))
  ok('C12 modal punya mode banyak unit: centang beberapa/semua lalu buat otomatis semuanya',
    /Banyak unit/.test(modalSrc) && /PILIH UNIT PIHAK PERTAMA/.test(modalSrc)
    && /PemilihUnitPk/.test(modalSrc) && /Pilih semua/.test(readFileSync('app/(dashboard)/perjanjian-kinerja/form/_components/PemilihUnitPk.tsx', 'utf8'))
    && /pilihanUnit/.test(modalSrc) && /onPilihSemua/.test(modalSrc)
    && /buatBatch/.test(modalSrc)
    && /Buat otomatis \(\$\{pilihanUnit\.size\} unit\)/.test(modalSrc)
    && /hasilBatch/.test(modalSrc) && /ringkasan\.dibuat/.test(modalSrc))
  ok('C13 form-client mengirim tanggal dokumen form ke modal batch (tampil, bukan dipilih modal)',
    /tanggalDokumen=\{form\.tanggal_dokumen\}/.test(formSrc))
  ok('C14 modal terkunci saat proses batch: Esc, klik luar, tombol X, dan tombol Tutup/Batal tidak menutup',
    /if \(e\.key === 'Escape' && !membuatBatch && !mintaKonfirmasi\) onClose\(\)/.test(modalSrc)
    && /function tutup\(\) \{\s*if \(!membuatBatch\) onClose\(\)\s*\}/.test(modalSrc)
    && /e\.target === e\.currentTarget\) tutup\(\)/.test(modalSrc)
    && /<button onClick=\{tutup\} disabled=\{membuatBatch\}/.test(modalSrc)
    && /<PrimaButton variant="ghost" onClick=\{tutup\} disabled=\{membuatBatch\}>/.test(modalSrc))
  ok('C15 tombol buat dinonaktifkan setelah hasil muncul + penjaga klik ganda + pilihan unit terkunci',
    /const terkunci = membuatBatch \|\| hasilBatch !== null/.test(modalSrc)
    && /batchJalanRef\.current \|\| terkunci\) return/.test(modalSrc)
    && /disabled=\{terkunci \|\| pilihanUnit\.size === 0 \|\| !tanggalDokumen\}/.test(modalSrc)
    && /hasilBatch \? 'Selesai' :/.test(modalSrc)
    && /disabled=\{terkunci\}/.test(modalSrc))
}

console.log('\nD. Konfirmasi Terapkan: Tambahkan yang belum ada / Ganti semua')
{
  const { gabungDrafForm } = await import('../lib/pk/gabung-draf')
  const lamaL = [{
    unit_kerja: 'Unit Lama', level: 'program' as const, program: 'Program A', kegiatan: null, subkegiatan: null,
    uraian: 'Uraian Lama', indikator: 'Ind 1', target: '100', satuan: '%', renaksi_id: 5,
    urutan: 0, _id: 'lama-1',
  }]
  const lamaA = [{
    unit_kerja: 'Unit Lama', level: 'program' as const, program: 'Program A', kegiatan: null, subkegiatan: null,
    uraian: 'Program A', keterangan_sumber: 'APBD', nominal: 999, auto_filled_from_blud: false,
    urutan: 0, _id: 'ang-1',
  }]
  const draftL = [
    { level: 'program' as const, program: 'Program A', kegiatan: null, subkegiatan: null, uraian: 'Uraian Lama', indikator: 'Ind 1', target: '100', satuan: '%', renaksi_id: 5 },
    { level: 'program' as const, program: 'Program A', kegiatan: null, subkegiatan: null, uraian: 'Uraian Baru', indikator: 'Ind 2', target: '50', satuan: '%', renaksi_id: 7 },
  ]
  const draftA = [
    { level: 'program' as const, program: 'Program A', kegiatan: null, subkegiatan: null, uraian: 'Program A', keterangan_sumber: 'APBD', nominal: 1000, auto_filled_from_blud: false },
    { level: 'program' as const, program: 'Program B', kegiatan: null, subkegiatan: null, uraian: 'Program B', keterangan_sumber: 'BLUD', nominal: 2000, auto_filled_from_blud: true, asal: 'Rekap PJ BLUD' },
  ]
  let n = 0
  const buatId = () => `baru-${++n}`

  const ganti = gabungDrafForm({ lama: { lampiran: lamaL, anggaran: lamaA }, baru: { lampiran: draftL, anggaran: draftA }, unit: 'Unit Baru', mode: 'ganti', buatId })
  ok('D1 Ganti semua mengganti bagian berisi dengan draf; baris baru dapat _id, unit draf, urutan baru',
    ganti.lampiran.length === 2 && ganti.lampiran[0]?._id !== 'lama-1'
    && ganti.lampiran.every((r, i) => r._id === `baru-${i + 1}` && r.urutan === i && r.unit_kerja === 'Unit Baru')
    && ganti.anggaran.length === 2 && ganti.anggaran[1]?.auto_filled_from_blud === true
    && ganti.ringkasan.lampiranDiganti === true && ganti.ringkasan.anggaranDiganti === true,
    JSON.stringify(ganti))

  const gantiKosong = gabungDrafForm({ lama: { lampiran: lamaL, anggaran: lamaA }, baru: { lampiran: [], anggaran: [] }, unit: 'Unit Baru', mode: 'ganti', buatId })
  ok('D2 draf kosong tidak menghapus isian lama',
    gantiKosong.lampiran === lamaL || JSON.stringify(gantiKosong.lampiran) === JSON.stringify(lamaL)
    && gantiKosong.anggaran.length === 1 && gantiKosong.anggaran[0]?._id === 'ang-1',
    JSON.stringify(gantiKosong))

  let m = 100
  const tambah = gabungDrafForm({ lama: { lampiran: lamaL, anggaran: lamaA }, baru: { lampiran: draftL, anggaran: draftA }, unit: 'Unit Baru', mode: 'tambah', buatId: () => `t-${++m}` })
  ok('D3 Tambahkan mempertahankan baris lama, menambah yang belum ada, dan menyebut jumlah baris sama dilewati',
    tambah.lampiran.length === 2 && tambah.lampiran[0]?._id === 'lama-1'
    && tambah.lampiran[0]?.uraian === 'Uraian Lama' && tambah.lampiran[1]?.uraian === 'Uraian Baru'
    && tambah.lampiran[1]?.renaksi_id === 7 && tambah.lampiran.map(r => r.urutan).join(',') === '0,1'
    && tambah.ringkasan.lampiranDilewati === 1 && tambah.ringkasan.lampiranDitambah === 1
    && tambah.anggaran.length === 2 && tambah.anggaran[0]?._id === 'ang-1'
    && tambah.anggaran[0]?.nominal === 999 && tambah.anggaran[1]?.uraian === 'Program B'
    && tambah.anggaran[1]?.auto_filled_from_blud === true
    && tambah.ringkasan.anggaranDilewati === 1 && tambah.ringkasan.anggaranDitambah === 1,
    JSON.stringify(tambah))

  const draftSpasi = [
    { level: 'program' as const, program: '  program   a ', kegiatan: null, subkegiatan: null, uraian: 'URAIAN  lama', indikator: ' ind  1 ', target: '999', satuan: 'orang', renaksi_id: 5 },
  ]
  const tambahNormal = gabungDrafForm({ lama: { lampiran: lamaL, anggaran: [] }, baru: { lampiran: draftSpasi, anggaran: [] }, unit: 'Unit Baru', mode: 'tambah', buatId })
  ok('D4 kunci duplikat menormalkan spasi & huruf besar; target/satuan lama tidak ditimpa',
    tambahNormal.lampiran.length === 1 && tambahNormal.lampiran[0]?._id === 'lama-1'
    && tambahNormal.lampiran[0]?.target === '100' && tambahNormal.ringkasan.lampiranDilewati === 1,
    JSON.stringify(tambahNormal))

  const draftRenaksiBeda = [
    { level: 'program' as const, program: 'Program A', kegiatan: null, subkegiatan: null, uraian: 'Uraian Lama', indikator: 'Ind 1', target: '100', satuan: '%', renaksi_id: 99 },
  ]
  const tambahRenaksi = gabungDrafForm({ lama: { lampiran: lamaL, anggaran: [] }, baru: { lampiran: draftRenaksiBeda, anggaran: [] }, unit: 'Unit Baru', mode: 'tambah', buatId })
  ok('D5 lampiran dengan renaksi_id berbeda tidak dianggap duplikat (tautan Renaksi tidak hilang)',
    tambahRenaksi.lampiran.length === 2 && tambahRenaksi.lampiran[1]?.renaksi_id === 99
    && tambahRenaksi.ringkasan.lampiranDilewati === 0, JSON.stringify(tambahRenaksi))

  const draftSumberBeda = [
    { level: 'program' as const, program: 'Program A', kegiatan: null, subkegiatan: null, uraian: 'Program A', keterangan_sumber: 'APBD', nominal: 1000, auto_filled_from_blud: false },
    { level: 'program' as const, program: 'Program A', kegiatan: null, subkegiatan: null, uraian: 'Program A', keterangan_sumber: 'BLUD', nominal: 500, auto_filled_from_blud: true },
  ]
  const tambahSumber = gabungDrafForm({ lama: { lampiran: [], anggaran: lamaA }, baru: { lampiran: [], anggaran: draftSumberBeda }, unit: 'Unit Baru', mode: 'tambah', buatId })
  ok('D6 anggaran dengan keterangan_sumber berbeda dianggap baris lain',
    tambahSumber.anggaran.length === 2 && tambahSumber.anggaran[1]?.keterangan_sumber === 'BLUD'
    && tambahSumber.ringkasan.anggaranDilewati === 1, JSON.stringify(tambahSumber))

  const draftGanda = [...draftA, { ...draftA[1] }]
  const tambahGanda = gabungDrafForm({ lama: { lampiran: [], anggaran: [] }, baru: { lampiran: [], anggaran: draftGanda }, unit: 'Unit Baru', mode: 'tambah', buatId })
  ok('D7 baris kembar di dalam draf hanya ditambahkan sekali',
    tambahGanda.anggaran.length === 2 && tambahGanda.ringkasan.anggaranDilewati === 1,
    JSON.stringify(tambahGanda))

  const modalPathD = 'app/(dashboard)/perjanjian-kinerja/form/_components/BuatOtomatisModal.tsx'
  const formPathD = 'app/(dashboard)/perjanjian-kinerja/form/form-client.tsx'
  const modalD = readFileSync(modalPathD, 'utf8')
  const formD = readFileSync(formPathD, 'utf8')
  const tanpaKomentarD = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
  const modalKodeD = tanpaKomentarD(modalD)
  ok('D8 form-client memakai gabungDrafForm + jumlah baris lama, tanpa window.confirm/alert',
    /gabungDrafForm\(/.test(formD) && /jumlahLampiranLama=\{form\.lampiran\.length\}/.test(formD)
    && /jumlahAnggaranLama=\{form\.anggaran\.length\}/.test(formD)
    && /draf\.mode/.test(formD) && !/window\.(alert|confirm)\s*\(/.test(formD))
  ok('D9 modal menampilkan dialog tiga pilihan sebelum Terapkan ke form',
    /jumlahLampiranLama/.test(modalD) && /jumlahAnggaranLama/.test(modalD)
    && /Tambahkan yang belum ada/.test(modalD) && /Ganti semua/.test(modalD)
    && /role="alertdialog"/.test(modalD) && /variant="danger"/.test(modalD)
    && /autoFocus/.test(modalD) && /mode:\s*'tambah'|'tambah'/.test(modalKodeD)
    && !/window\.(alert|confirm)\s*\(/.test(modalD))
  ok('D10 Esc dialog tidak ikut menutup modal; Transisi Terapkan dijaga dari klik ganda',
    /!membuatBatch && !mintaKonfirmasi/.test(modalD)
    &&     /transisiTerapkanRef\.current/.test(modalD) && /batalKonfirmasi/.test(modalD))
  ok('D11 modal tidak memakai atribut title= native',
    !/\btitle\s*=/.test(modalKodeD))
}

console.log('\nE. Panel Kesiapan semua unit (butir 2 konsep lanjutan)')
{
  const { ringkasKesiapanUnit, BATAS_UNIT_KESIAPAN } = await import('../lib/pk/kesiapan')
  const k = (status: 'cocok' | 'perlu_dicek' | 'tanpa_pj' | 'bukan_wilayah', alasan: string[] = []) => ({
    renaksi_id: 1, entitas_key: 'e', level: 'program' as const, level_pk: 'program' as const,
    nama: 'N', pj_id: 1, unit_pj: 'U', status, alasan: alasan.map(kode => ({ kode, pesan: kode })),
    milik_subunit: null,
  }) as never
  const dasar = {
    master_lengkap: true, pejabat_pertama_lengkap: true, pejabat_kedua_lengkap: true,
    jumlah_lampiran: 2, jumlah_dilewati: 0, ada_peringatan: false, master_cocok: true,
  }
  const siap = ringkasKesiapanUnit({ ...dasar, klasifikasi: [k('cocok'), k('cocok')] })
  ok('E1 unit dengan semua baris cocok → siap', siap.status === 'siap' && siap.cocok === 2 && siap.alasan_utama.length === 0, JSON.stringify(siap))
  const catatan = ringkasKesiapanUnit({
    ...dasar,
    klasifikasi: [k('cocok'), k('perlu_dicek', ['beda_cabang']), k('perlu_dicek', ['beda_cabang']), k('perlu_dicek', ['pj_nonaktif']), k('tanpa_pj'), k('bukan_wilayah')],
  })
  ok('E2 ada perlu dicek/tanpa PJ/bukan wilayah → ada_catatan dengan hitungan dan alasan utama terurut',
    catatan.status === 'ada_catatan' && catatan.cocok === 1 && catatan.perlu_dicek === 3
    && catatan.tanpa_pj === 1 && catatan.bukan_wilayah === 1
    && catatan.alasan_utama[0]?.kode === 'beda_cabang' && catatan.alasan_utama[0]?.jumlah === 2
    && catatan.alasan_utama.length === 2, JSON.stringify(catatan))
  const sudah = ringkasKesiapanUnit({ ...dasar, dokumen_id: 44, klasifikasi: [k('cocok')] })
  ok('E3 unit dengan dokumen → sudah_ada + dokumen_id', sudah.status === 'sudah_ada' && sudah.dokumen_id === 44)
  const perluPejabat = ringkasKesiapanUnit({ ...dasar, pejabat_kedua_lengkap: false, klasifikasi: [k('cocok')] })
  const perluMaster = ringkasKesiapanUnit({ ...dasar, master_lengkap: false, klasifikasi: [] })
  const perluKosong = ringkasKesiapanUnit({ ...dasar, jumlah_lampiran: 0, klasifikasi: [k('cocok')] })
  ok('E4 pejabat kosong / master belum lengkap / tidak ada lampiran → perlu_data',
    perluPejabat.status === 'perlu_data' && perluMaster.status === 'perlu_data'
    && perluKosong.status === 'perlu_data' && BATAS_UNIT_KESIAPAN === 200)

  const kesPath = 'lib/data/pk-buat-otomatis.ts'
  const kesSrc = readFileSync(kesPath, 'utf8')
  const routeKes = 'app/api/perjanjian-kinerja/buat-otomatis/kesiapan/route.ts'
  ok('E5 service kesiapan memakai klasifikasiBarisRenaksi + susunDrafPk mesin yang sama dengan batch',
    /export async function muatKesiapanBuatOtomatis/.test(kesSrc)
    && /klasifikasiBarisRenaksi\(/.test(kesSrc) && /susunDrafPk\(/.test(kesSrc)
    && /ringkasKesiapanUnit\(/.test(kesSrc), kesSrc.slice(0, 120))
  const routeKesSrc = existsSync(routeKes) ? readFileSync(routeKes, 'utf8') : ''
  ok('E6 route kesiapan ada dengan guard berurutan + rate limit + audit + Zod',
    routeKesSrc !== '' && /getSession/.test(routeKesSrc) && /pkMati/.test(routeKesSrc)
    && /bolehEditMenu/.test(routeKesSrc) && /'form'/.test(routeKesSrc)
    && /pkRateLimit\(session\.userId, 'buat-otomatis-kesiapan', 20\)/.test(routeKesSrc)
    && /KesiapanQuerySchema\.safeParse/.test(routeKesSrc)
    && /PK_BUAT_OTOMATIS_KESIAPAN/.test(routeKesSrc)
    && routeKesSrc.indexOf('getSession') < routeKesSrc.indexOf('pkRateLimit')
    && routeKesSrc.indexOf('bolehEditMenu') < routeKesSrc.indexOf('pkRateLimit'))
  const { KesiapanQuerySchema } = await import('../lib/data/pk-schemas')
  ok('E7 skema query kesiapan menerima tahun+jenis dan menolak tahun/jenis tidak sah',
    KesiapanQuerySchema.safeParse({ tahun: '2027', jenis_pk: 'MURNI' }).success
    && !KesiapanQuerySchema.safeParse({ tahun: '1999', jenis_pk: 'MURNI' }).success
    && !KesiapanQuerySchema.safeParse({ tahun: '2027', jenis_pk: 'LAIN' }).success)
  const auditSrcE = readFileSync('lib/security/auditlog.ts', 'utf8')
  const retensiSrcE = readFileSync('lib/security/retensi-audit.ts', 'utf8')
  const pantauSrcE = readFileSync('lib/security/pantau-audit.ts', 'utf8')
  ok('E8 event audit PK_BUAT_OTOMATIS_KESIAPAN terdaftar di tipe, retensi S, dan pantau',
    auditSrcE.includes("'PK_BUAT_OTOMATIS_KESIAPAN'")
    && /PK_BUAT_OTOMATIS_KESIAPAN:\s*S/.test(retensiSrcE)
    && /PK_BUAT_OTOMATIS_KESIAPAN:\s*null/.test(pantauSrcE))
  const modalKes = readFileSync('app/(dashboard)/perjanjian-kinerja/form/_components/BuatOtomatisModal.tsx', 'utf8')
  ok('E9 modal punya panel kesiapan baca-saja dengan muat ulang dan pratinjau satu unit',
    /kesiapan\?tahun=/.test(modalKes) && /Kesiapan unit/.test(modalKes)
    && /Muat ulang/.test(modalKes) && /Buka pratinjau satu unit/.test(modalKes)
    && /dihitung_pada/.test(modalKes) && /perlu_data/.test(modalKes))
  ok('E10 panel kesiapan tidak memuat window.alert/confirm dan tidak memakai title= native',
    !/window\.(alert|confirm)\s*\(/.test(modalKes)
    && !/\btitle\s*=/.test(modalKes.replace(/\/\*[\s\S]*?\*\//g, '')))
}

console.log('\nF. Percepat batch besar + deteksi bentrok antar-PK (butir 3–4)')
{
  const {
    POTONGAN_UNIT_BATCH, BATAS_UNIT_PER_MENIT_BATCH,
  } = await import('../lib/pk/buat-otomatis')
  ok('F1 potongan layar 20 unit, kuota unit per menit 300, batas server tetap 100',
    POTONGAN_UNIT_BATCH === 20 && BATAS_UNIT_PER_MENIT_BATCH === 300)
  const svcF = readFileSync('lib/data/pk-buat-otomatis.ts', 'utf8')
  ok('F2 service punya konteks tahunan bersama; pratinjau satu unit dan batch memakai konteks itu',
    /export async function muatKonteksTahunBuatOtomatis/.test(svcF)
    && /export async function muatPratinjauDariKonteks/.test(svcF)
    && /muatKonteksTahunBuatOtomatis\(Number\(input\.tahun\)\)/.test(svcF)
    && /buatBatchBuatOtomatis[\s\S]*?muatKonteksTahunBuatOtomatis\(input\.tahun\)/.test(svcF)
    && /cacheBlud/.test(svcF) && /muatNominalBludTahun\(input\.tahun/.test(svcF))
  const modalF = readFileSync('app/(dashboard)/perjanjian-kinerja/form/_components/BuatOtomatisModal.tsx', 'utf8')
  ok('F3 modal mengirim unit bertahap per potongan dan menampilkan progres',
    /POTONGAN_UNIT_BATCH/.test(modalF) && /progresBatch/.test(modalF)
    && /Memproses \{progresBatch\.mulai\}/.test(modalF)
    && /slice\(i, i \+ PT\)/.test(modalF) && /ringkasBatch\(/.test(modalF))

  const { cariBentrokPk, BATAS_BENTROK_PK } = await import('../lib/pk/bentrok-pk')
  const drafUji = {
    lampiran: [
      { level: 'program' as const, program: 'P', kegiatan: null, subkegiatan: null, uraian: 'U1', indikator: null, target: null, satuan: null, renaksi_id: 11 },
    ],
    anggaran: [
      { level: 'program' as const, program: 'P', kegiatan: null, subkegiatan: null, uraian: 'Entitas APBD', keterangan_sumber: 'APBD', nominal: 100, auto_filled_from_blud: false },
      { level: 'program' as const, program: 'PB', kegiatan: null, subkegiatan: null, uraian: 'Entitas BLUD', keterangan_sumber: 'BLUD', nominal: 200, auto_filled_from_blud: true },
    ],
  }
  const lainUji = [{
    id: 9, unit_pertama: 'Unit Lain', status: 'DRAFT' as const, jenis_pk: 'MURNI',
    lampiran: [{ renaksi_id: 11, uraian: 'U1' }],
    anggaran: [
      { level: 'program', program: 'P', kegiatan: null, subkegiatan: null, uraian: 'Entitas APBD', auto_filled_from_blud: false, keterangan_sumber: 'APBD' },
      { level: 'program', program: 'PB', kegiatan: null, subkegiatan: null, uraian: 'Entitas BLUD', auto_filled_from_blud: true, keterangan_sumber: 'BLUD' },
    ],
  }]
  const bend = cariBentrokPk({ draf: drafUji, dokumen_lain: lainUji })
  ok('F4 renaksi_id sama → bentrok pasti; entitas non-BLUD sama → kemungkinan; BLUD hanya info',
    bend.bentrok.some(b => b.jenis === 'pasti' && b.dokumen_id === 9)
    && bend.bentrok.some(b => b.jenis === 'kemungkinan' && b.entitas === 'Entitas APBD')
    && bend.bentrok.some(b => b.jenis === 'info_blud' && b.entitas === 'Entitas BLUD')
    && !bend.bentrok.some(b => b.jenis === 'kemungkinan' && b.entitas === 'Entitas BLUD'),
    JSON.stringify(bend))
  const dokTahunBeda = { ...lainUji[0], id: 10, unit_pertama: 'Unit Beda', lampiran: [], anggaran: [] }
  const bendKosong = cariBentrokPk({ draf: drafUji, dokumen_lain: [dokTahunBeda] })
  ok('F5 dokumen tanpa baris terkait tidak dihitung bentrok; hasil dibatasi 50 + sisa',
    bendKosong.total === 0 && bendKosong.bentrok.length === 0 && BATAS_BENTROK_PK === 50
    && cariBentrokPk({
      draf: drafUji,
      dokumen_lain: Array.from({ length: 60 }, (_, i) => ({
        id: i + 1, unit_pertama: `Unit ${i}`, status: 'DRAFT' as const, jenis_pk: 'MURNI',
        lampiran: [{ renaksi_id: 11, uraian: 'U1' }], anggaran: [],
      })),
    }).bentrok.length === 50)
  ok('F6 service memasang hasil bentrok di pratinjau dan melewatinya untuk batch',
    /cariBentrokPk\(/.test(svcF) && /pratinjau\.bentrok =/.test(svcF)
    && /tanpaBentrok: true/.test(svcF) && /idx_pk\.lampiran|pk_dokumen_lampiran/.test(svcF))
  ok('F7 modal menampilkan peringatan bentrok tanpa memblokir Terapkan',
    /Bentrok dengan PK lain/.test(modalF) && /tidak memblokir/.test(modalF)
    && /pratinjau\.bentrok/.test(modalF))
}

console.log('\nG. Butir 5–16: audit, rincian, tindak lanjut, data basi, BLUD, kualitas, banding, pemilih, batal, CSV, bobot')
{
  const {
    susunDrafPk, kunciEntitasBaris, PENERIMA_BLUD_DENGAN,
  } = await import('../lib/pk/buat-otomatis')
  type RenaksiUji = import('../lib/pk/buat-otomatis').BarisPkSumber
  const raU = (id: number, level: RenaksiUji['level'], x: Partial<RenaksiUji> = {}): RenaksiUji => ({
    id, level, program: 'Program A', kegiatan: null, sub_kegiatan: null, sasaran: 'Sasaran A', tujuan: null,
    induk_indikator_id: null, anggaran_nominal: null, outcome_program: null, outcome_kegiatan: null,
    outcome_sub_kegiatan: null, indikator: `Indikator ${id}`, ...x,
  })
  const kA = kunciEntitasBaris('program', { program: 'Program A' })
  const bludU = {
    status: 'OK' as const, total: 500, sumber: 'dpa' as const, versi: '2026-01-01',
    perubahan_ke: null, label: 'DPA 01-01-2026', tersedia: [],
  }
  const pratinjauG = (x: Record<string, unknown> = {}) => ({
    tahun: 2026, unit: 'Program A', level: 'program' as const, jenis_pk: 'MURNI' as const,
    header: {
      unit_kedua: 'Wadir', nama_pertama: 'A', jabatan_pertama: 'Kabag', pangkat_pertama: '', nip_pertama: '',
      nama_kedua: 'B', jabatan_kedua: 'Wadir', pangkat_kedua: '', nip_kedua: '',
    },
    klasifikasi: [{
      renaksi_id: 12, entitas_key: kA, level: 'program' as const, level_pk: 'program' as const,
      nama: 'Program A', pj_id: 3, unit_pj: 'Program A', status: 'cocok' as const,
      alasan: [], milik_subunit: null,
    }],
    renaksi: [
      raU(10, 'sub-kegiatan', {
        kegiatan: 'Kegiatan A', sub_kegiatan: 'Sub A',
        pagu_rincian: [
          { sumber: 'APBD', pagu: 1000, pagu_perubahan: null },
          { sumber: 'BLUD', pagu: 999, pagu_perubahan: null },
        ],
      }),
      raU(11, 'kegiatan', { kegiatan: 'Kegiatan A' }),
      raU(12, 'program', { indikator: 'Indikator Program A' }),
    ],
    masterProgram: [{ program: 'Program A', kegiatan: null, subkegiatan: null, level: 'program' as const }],
    masterSasaran: [{
      program: 'Program A', indikator_program: 'Indikator Program A', target_program: '100', satuan_program: '%',
      kegiatan: null, indikator_kegiatan: null, target_kegiatan: null,
      subkegiatan: null, indikator_subkegiatan: null, target_subkegiatan: null,
    }],
    blud: bludU, penerimaBludBawaan: 'Program A', peringatan: [], ...x,
  }) as import('../lib/pk/buat-otomatis').PratinjauBuatOtomatis

  const drafRinci = susunDrafPk(pratinjauG(), { ikut_perlu_dicek: new Set<number>(), penerima_blud: 'Program A' })
  const aR = drafRinci.anggaran[0]
  const totalRinci = (aR?.rincian ?? []).filter(r => r.dihitung).reduce((s, r) => s + r.pagu, 0)
    + (aR?.blud_rincian?.porsi ?? 0)
  ok('G1 rincian anggaran: pagu sub + porsi BLUD sama dengan nominal baris; baris BLUD punya blud_rincian',
    !!aR && Array.isArray(aR.rincian) && aR.rincian.length === 1
    && aR.rincian[0].renaksi_id === 10 && aR.rincian[0].pagu === 1000 && aR.rincian[0].dihitung
    && aR.blud_rincian?.porsi === 500 && totalRinci === aR.nominal,
    JSON.stringify(aR))
  const drafLepas = susunDrafPk(pratinjauG(), {
    ikut_perlu_dicek: new Set<number>(), penerima_blud: PENERIMA_BLUD_DENGAN,
    blud_dilepas: new Set([kA]),
  })
  ok('G2 melepas entitas BLUD: porsi BLUD tidak dimasukkan/tidak dipindah, non-BLUD tetap, ada peringatan',
    !(drafLepas.anggaran[0]?.auto_filled_from_blud ?? false)
    && drafLepas.anggaran[0]?.nominal === 1000
    && drafLepas.peringatan.some(p => /dilepas/i.test(p)),
    JSON.stringify(drafLepas))

  const {
    kelompokkanPerluDicek, unitGagalDariHasil, gabungHasilBatch,
  } = await import('../lib/pk/tindak-lanjut')
  const kel = kelompokkanPerluDicek([
    { renaksi_id: 1, entitas_key: 'a', level: 'program', level_pk: 'program', nama: 'A', pj_id: 1, unit_pj: 'X', status: 'perlu_dicek', alasan: [{ kode: 'beda_cabang', pesan: 'x' }], milik_subunit: null },
    { renaksi_id: 2, entitas_key: 'b', level: 'program', level_pk: 'program', nama: 'B', pj_id: 1, unit_pj: 'X', status: 'perlu_dicek', alasan: [{ kode: 'beda_cabang', pesan: 'x' }, { kode: 'entitas_hilang', pesan: 'y' }], milik_subunit: null },
    { renaksi_id: 3, entitas_key: 'c', level: 'program', level_pk: 'program', nama: 'C', pj_id: 1, unit_pj: 'X', status: 'cocok', alasan: [], milik_subunit: null },
  ] as never)
  const hGagal = [
    { unit: 'A', status: 'dibuat' as const, message: 'ok', dokumen_id: 1 },
    { unit: 'B', status: 'gagal' as const, message: 'gagal' },
  ]
  const gab = gabungHasilBatch(hGagal, [{ unit: 'B', status: 'dibuat' as const, message: 'ok', dokumen_id: 2 }])
  ok('G3 tindak lanjut: kelompok perlu dicek, unit gagal, dan penggabungan hasil retry',
    kel.length === 2 && kel.find(k => k.kode === 'beda_cabang')?.jumlah === 2
    && kel.find(k => k.kode === 'entitas_hilang')?.jumlah === 1
    && unitGagalDariHasil(hGagal).join(',') === 'B'
    && gab.length === 2 && gab.find(x => x.unit === 'B')?.status === 'dibuat', JSON.stringify({ kel, gab }))

  const { hitungSidikSumber } = await import('../lib/pk/sidik-sumber')
  const bahanSidik = {
    tahun: 2027, jenis_pk: 'MURNI', unit: 'Unit A',
    units: [{ nama_unit: 'Unit A', level: 'program' }, { nama_unit: 'Unit B', level: 'kegiatan' }],
    masterProgram: [{ program: 'P', level: 'program' }], masterSasaran: [{ program: 'P', indikator_program: 'I' }],
    pjMaster: [{ id: 1, nama: 'X', active: true }], pejabat: [{ unit: 'Unit A', nama: 'Y' }],
    renaksi: [{ id: 1, program: 'P', pagu: 100 }], tersedia: [{ sumber: 'dpa', versi: '2026-01-01' }],
    pagu: { sumber: 'DPA', versi: '2026-01-01' },
  }
  const s1 = hitungSidikSumber(bahanSidik)
  const s2 = hitungSidikSumber({ ...bahanSidik, units: [...bahanSidik.units].reverse(), renaksi: [...bahanSidik.renaksi] })
  const s3 = hitungSidikSumber({ ...bahanSidik, renaksi: [{ id: 1, program: 'P', pagu: 200 }] })
  const { AsalBuatOtomatisSchema, BatalBatchBodySchema } = await import('../lib/data/pk-schemas')
  const { ringkasAsalBuatOtomatis } = await import('../lib/pk/asal-buat-otomatis')
  const ringkasA = ringkasAsalBuatOtomatis({
    unit: 'Unit A', mode: 'otomatis', entitas: Array.from({ length: 20 }, (_, i) => `Entitas ${i}`),
    blud: { mode: 'otomatis', sumber: 'dpa', versi: '2026-01-01' }, ikut_perlu_dicek: [5],
    sidik_sumber: s1, pratinjau_pada: '2 Jan 2027, 10.00 WIB',
  })
  ok('G4 sidik sumber deterministik/urutan-independen, berubah bila data berubah; skema metadata ketat',
    /^[a-f0-9]{32}$/.test(s1) && s1 === s2 && s1 !== s3
    && AsalBuatOtomatisSchema.safeParse({ unit: 'Unit A', mode: 'otomatis', entitas: ['E1'], ikut_perlu_dicek: [1] }).success
    && !AsalBuatOtomatisSchema.safeParse({ unit: 'Unit A', mode: 'lain' }).success
    && !AsalBuatOtomatisSchema.safeParse({ unit: 'Unit A', mode: 'otomatis', rahasia: 'x' }).success
    && !AsalBuatOtomatisSchema.safeParse({ unit: 'Unit A', mode: 'otomatis', sidik_sumber: 'zzz' }).success
    && BatalBatchBodySchema.safeParse({ dokumen_ids: [1, 2] }).success
    && !BatalBatchBodySchema.safeParse({ dokumen_ids: [1, 1] }).success
    && !BatalBatchBodySchema.safeParse({ dokumen_ids: [] }).success)
  ok('G5 ringkasan asal Buat otomatis untuk audit tanpa PII, daftar panjang dipotong',
    ringkasA.includes('unit=Unit A') && ringkasA.includes('mode=otomatis') && ringkasA.includes('BLUD=otomatis:dpa@2026-01-01')
    && ringkasA.includes('entitas=20') && ringkasA.includes('+15') && ringkasA.includes(`sidik=${s1}`)
    && ringkasA.length <= 900)
  const auditG = readFileSync('lib/security/auditlog.ts', 'utf8')
  const retensiG = readFileSync('lib/security/retensi-audit.ts', 'utf8')
  const pantauG = readFileSync('lib/security/pantau-audit.ts', 'utf8')
  const routeCreateG = readFileSync('app/api/perjanjian-kinerja/dokumen/route.ts', 'utf8')
  const routeUpdateG = readFileSync('app/api/perjanjian-kinerja/dokumen/[id]/route.ts', 'utf8')
  const formG = readFileSync('app/(dashboard)/perjanjian-kinerja/form/form-client.tsx', 'utf8')
  ok('G6 event audit Simpan/Batal terdaftar di tiga tempat; route Simpan mencatat Simpan + 409 PK_DATA_BASI',
    auditG.includes("'PK_BUAT_OTOMATIS_SIMPAN'") && auditG.includes("'PK_BUAT_OTOMATIS_BATAL'")
    && /PK_BUAT_OTOMATIS_SIMPAN:\s*P/.test(retensiG) && /PK_BUAT_OTOMATIS_BATAL:\s*P/.test(retensiG)
    && /PK_BUAT_OTOMATIS_SIMPAN:\s*null/.test(pantauG) && /PK_BUAT_OTOMATIS_BATAL:\s*null/.test(pantauG)
    && /PK_BUAT_OTOMATIS_SIMPAN/.test(routeCreateG) && /PK_BUAT_OTOMATIS_SIMPAN/.test(routeUpdateG)
    && /PK_DATA_BASI/.test(routeCreateG) && /PK_DATA_BASI/.test(routeUpdateG)
    && /sidikBerbedaBuatOtomatis/.test(routeCreateG) && /konfirmasi_data_basi/.test(routeCreateG)
    && /PK_DATA_BASI/.test(formG) && /konfirmasi_data_basi/.test(formG)
    && /Muat ulang halaman/.test(formG) && /Tetap simpan data lama/.test(formG)
    && /asal_buat_otomatis/.test(formG))

  const { periksaKualitasMaster } = await import('../lib/pk/kualitas-master')
  const mp = [{ program: 'Program A', level: 'program' as const }]
  const ms1 = [{
    program: 'Program A', indikator_program: 'Ind 1', target_program: '10', satuan_program: '%',
    kegiatan: null, indikator_kegiatan: null, target_kegiatan: null,
    subkegiatan: null, indikator_subkegiatan: null, target_subkegiatan: null,
  }]
  const msGanda = [
    ...ms1,
    { ...ms1[0], indikator_program: 'Ind 2' },
  ]
  const k1 = periksaKualitasMaster({ masterProgram: mp, masterSasaran: ms1 as never, renaksi: [{ program: 'Program A' }] })
  const k2 = periksaKualitasMaster({ masterProgram: mp, masterSasaran: msGanda as never, renaksi: [{ program: ' Program  A ' }] })
  const k3 = periksaKualitasMaster({
    masterProgram: mp, masterSasaran: ms1 as never, renaksi: [{ program: 'Program Lain' }],
  })
  const k4 = periksaKualitasMaster({ masterProgram: [], masterSasaran: [], renaksi: [] })
  ok('G7 kualitas Master: satu outcome tidak memicu, dua outcome memicu, baris cocok tidak dilaporkan, master kosong dibedakan',
    k1.temuan.length === 0 && k2.temuan.some(t => t.kode === 'struktur_ganda' && t.jumlah === 1)
    && k3.temuan.some(t => t.kode === 'master_tidak_cocok') && k4.kosong === true)
  const tmpKm = 'app/api/perjanjian-kinerja/buat-otomatis/kualitas-master/route.ts'
  const routeKm = existsSync(tmpKm) ? readFileSync(tmpKm, 'utf8') : ''
  ok('G8 route kualitas Master ada dengan guard + rate limit + Zod; halaman Master memasang kartu',
    routeKm.includes('getSession') && routeKm.includes('pkMati') && routeKm.includes('bolehEditMenu')
    && /KualitasMasterQuerySchema/.test(routeKm) && /pkRateLimit/.test(routeKm)
    && readFileSync('app/(dashboard)/perjanjian-kinerja/program/program-client.tsx', 'utf8').includes('KartuKualitasMaster')
    && readFileSync('app/(dashboard)/perjanjian-kinerja/sasaran/sasaran-client.tsx', 'utf8').includes('KartuKualitasMaster')
    && readFileSync('app/(dashboard)/perjanjian-kinerja/_components/KartuKualitasMaster.tsx', 'utf8').includes('kualitas-master'))

  const { bandingDrafTahunLalu, pilihDokumenPembanding } = await import('../lib/pk/banding-pk-tahun-lalu')
  const dokLama = [
    { id: 1, jenis_pk: 'MURNI', status: 'DRAFT' as const, tanggal_dokumen: '2026-06-01', lampiran: [], anggaran: [] },
    {
      id: 2, jenis_pk: 'MURNI', status: 'FINAL' as const, tanggal_dokumen: '2026-01-01',
      lampiran: [
        { uraian: 'Sasaran A', indikator: 'Ind A', target: '100', satuan: '%' },
        { uraian: 'Sasaran B', indikator: 'Ind B', target: '10', satuan: 'Unit' },
      ],
      anggaran: [
        { program: 'P', kegiatan: null, subkegiatan: null, uraian: 'Program P', keterangan_sumber: 'APBD', nominal: 1000, auto_filled_from_blud: false },
        { program: 'P2', kegiatan: null, subkegiatan: null, uraian: 'Program P2', keterangan_sumber: 'BLUD', nominal: 500, auto_filled_from_blud: true },
      ],
    },
  ]
  const pilihB = pilihDokumenPembanding(dokLama)
  const bandB = bandingDrafTahunLalu({
    draf: {
      lampiran: [
        { uraian: 'Sasaran A', indikator: 'Ind A', target: '100', satuan: '%' },
        { uraian: 'Sasaran B', indikator: 'Ind B', target: '20', satuan: 'Kali' },
        { uraian: 'Sasaran C', indikator: 'Ind C', target: '5', satuan: 'Kali' },
      ],
      anggaran: [
        { program: 'P', kegiatan: null, subkegiatan: null, uraian: 'Program P', keterangan_sumber: 'APBD', nominal: 1200, auto_filled_from_blud: false },
        { program: 'P2', kegiatan: null, subkegiatan: null, uraian: 'Program P2', keterangan_sumber: 'BLUD', nominal: 500, auto_filled_from_blud: true },
      ],
    },
    dokumen_lain: dokLama,
  })
  ok('G9 banding tahun lalu: FINAL diprioritaskan, status lampiran/anggaran benar, BLUD diberi catatan',
    pilihB.terpilih?.id === 2 && bandB.dokumen?.id === 2
    && bandB.ringkasan.sama === 2 && bandB.ringkasan.berubah === 2 && bandB.ringkasan.baru === 1 && bandB.ringkasan.hilang === 0
    && bandB.baris.some(b => b.jenis === 'lampiran' && b.status === 'berubah' && /target/.test(b.detail ?? '') && /satuan/.test(b.detail ?? ''))
    && bandB.baris.some(b => b.jenis === 'anggaran' && b.status === 'berubah' && /nominal/.test(b.detail ?? ''))
    && bandB.baris.some(b => b.catatan && /BLUD/.test(b.catatan)),
    JSON.stringify(bandB))
  const banyakDok = Array.from({ length: 12 }, (_, i) => ({
    ...dokLama[1], id: 10 + i, status: 'DRAFT' as const, tanggal_dokumen: `2026-0${(i % 9) + 1}-01`,
  }))
  const pilihBanyak = pilihDokumenPembanding(banyakDok)
  ok('G10 pembanding dibatasi 10 pilihan; tahun tanpa dokumen → hasil kosong tanpa perubahan',
    pilihBanyak.pilihan.length === 10
    && bandingDrafTahunLalu({ draf: { lampiran: [], anggaran: [] }, dokumen_lain: [] }).dokumen === null)
  const routeBand = readFileSync('app/api/perjanjian-kinerja/buat-otomatis/banding-tahun-lalu/route.ts', 'utf8')
  const modalG = readFileSync('app/(dashboard)/perjanjian-kinerja/form/_components/BuatOtomatisModal.tsx', 'utf8')
  ok('G11 route banding tahun lalu ber-guard + rate limit + Zod; modal punya tombol + dialog baca-saja',
    routeBand.includes('getSession') && routeBand.includes('pkMati') && routeBand.includes('bolehEditMenu')
    && /pkRateLimit\(session\.userId, 'banding-tahun-lalu', 20\)/.test(routeBand)
    && /BandingTahunLaluQuerySchema/.test(routeBand)
    && /Banding tahun lalu/.test(modalG) && /banding-tahun-lalu\?tahun=/.test(modalG)
    && /tidak mengubah draf/.test(modalG))

  const { saringUnit, susunPohonUnit, unitTerakhirSah } = await import('../lib/pk/pemilih-unit')
  const unitP = [
    { nama_unit: 'Wadir', level: 'program', atasan_default: null, active: true, selectable_as_pertama: false, urutan: 1 },
    { nama_unit: 'Program A', level: 'program', atasan_default: 'Wadir', active: true, selectable_as_pertama: true, urutan: 2 },
    { nama_unit: 'Kegiatan A', level: 'kegiatan', atasan_default: 'Program A', active: true, selectable_as_pertama: true, urutan: 3 },
    { nama_unit: 'Program B', level: 'program', atasan_default: 'Wadir', active: true, selectable_as_pertama: true, urutan: 4 },
    { nama_unit: 'Unit Mati', level: 'program', atasan_default: null, active: false, selectable_as_pertama: true },
    { nama_unit: 'Unit Larangan', level: 'program', atasan_default: null, active: true, selectable_as_pertama: false },
  ]
  const pohonP = susunPohonUnit(unitP)
  ok('G12 pemilih unit: cari tanpa beda huruf/spasi, filter level, pohon mengikuti atasan, nonaktif tidak muncul',
    saringUnit(unitP, { cari: 'programa' }).map(u => u.nama_unit).join(',') === 'Program A'
    && saringUnit(unitP, { level: 'kegiatan' }).map(u => u.nama_unit).join(',') === 'Kegiatan A'
    && pohonP.length === 2 && pohonP.some(n => n.unit.nama_unit === 'Program A' && n.anak[0]?.unit.nama_unit === 'Kegiatan A')
    && pohonP.some(n => n.unit.nama_unit === 'Program B')
    && !saringUnit(unitP).some(u => u.nama_unit === 'Unit Mati' || u.nama_unit === 'Unit Larangan')
    && unitTerakhirSah('Program A', unitP) && !unitTerakhirSah('Unit Mati', unitP) && !unitTerakhirSah('X', unitP))
  const pemilihSrc = readFileSync('app/(dashboard)/perjanjian-kinerja/form/_components/PemilihUnitPk.tsx', 'utf8')
  ok('G13 komponen pemilih unit: cari, filter level, Pilih semua/Pilih yang tampil, tanpa title= native',
    /Pilih semua/.test(pemilihSrc) && /Pilih yang tampil/.test(pemilihSrc)
    && /type="search"/.test(pemilihSrc) && /aria-expanded/.test(pemilihSrc)
    && !/\btitle\s*=/.test(pemilihSrc) && /PemilihUnitPk/.test(modalG))

  const migrasi = 'docs/migrations/migration-pk-buat-otomatis-lanjutan.sql'
  const migrasiSrc = existsSync(migrasi) ? readFileSync(migrasi, 'utf8') : ''
  const schemaSql = readFileSync('docs/schema-mysql.sql', 'utf8')
  const pkSrc = readFileSync('lib/data/pk.ts', 'utf8')
  const svcG = readFileSync('lib/data/pk-buat-otomatis.ts', 'utf8')
  const routeBatchG = readFileSync('app/api/perjanjian-kinerja/buat-otomatis/route.ts', 'utf8')
  const routeBatal = 'app/api/perjanjian-kinerja/buat-otomatis/batal/route.ts'
  const routeBatalSrc = existsSync(routeBatal) ? readFileSync(routeBatal, 'utf8') : ''
  ok('G14 batch_id: migrasi + schema + buatDokumenBaru + service UUID + respons batch',
    /ADD COLUMN batch_id CHAR\(36\) NULL/.test(migrasiSrc)
    && /ADD INDEX idx_pk_dokumen_batch \(batch_id, created_by\)/.test(migrasiSrc)
    && !/IF NOT EXISTS/.test(migrasiSrc.split('\n').filter(l => !l.trim().startsWith('--')).join('\n'))
    && /batch_id\s+CHAR\(36\) NULL/.test(schemaSql) && /idx_pk_dokumen_batch/.test(schemaSql)
    && /batch_id/.test(pkSrc) && /opsi\.batchId/.test(pkSrc)
    && /randomUUID\(\)/.test(svcG) && /batch_id: batchId/.test(svcG) && /batchId/.test(svcG)
    && /batch_id/.test(routeBatchG) && /batch_id/.test(modalG))
  ok('G15 endpoint batal: guard berurutan, rate limit 5/menit, Zod ketat, hanya DRAFT batch milik sendiri, audit, transaksi terkunci',
    routeBatalSrc !== '' && routeBatalSrc.includes('getSession') && routeBatalSrc.includes('pkMati')
    && /bolehEditMenu\(session\.userId, session\.role, 'riwayat'\)/.test(routeBatalSrc)
    && /pkRateLimit\(session\.userId, 'buat-otomatis-batal', 5\)/.test(routeBatalSrc)
    && /BatalBatchBodySchema/.test(routeBatalSrc)
    && routeBatalSrc.indexOf('getSession') < routeBatalSrc.indexOf('pkRateLimit')
    && /PK_BUAT_OTOMATIS_BATAL/.test(routeBatalSrc) && /PK_DOKUMEN_DELETE/.test(routeBatalSrc)
    && /withTransaction/.test(svcG) && /batch_id IS NOT NULL AND status = 'DRAFT'/.test(svcG)
    && /created_by = \$\{input\.userId\}/.test(svcG) && /acquireBludLock\(tx, 'pk_dokumen'/.test(svcG)
    && /affectedRows/.test(svcG) && /Bukan DRAFT hasil Buat otomatis/.test(svcG) && /sudah FINAL/.test(svcG)
    && svcG.indexOf('const tahunAwal = await tx') < svcG.indexOf('FROM pk_dokumen WHERE id IN (${ids}) FOR UPDATE')
    && /batalDilewati/.test(modalG))
  const konsepG = readFileSync('docs/konsep/pk/CONCEPT-pk-buat-otomatis-lanjutan.md', 'utf8')
  ok('G15c istilah batal konsisten: aksi vs batch server di tombol, dialog, audit, dan dokumen',
    /Batalkan DRAFT hasil aksi ini/.test(modalG)
    && /Batalkan DRAFT hasil Buat otomatis\?/.test(modalG)
    && /panggilan server tercatat/.test(modalG)
    && !/Batalkan DRAFT batch ini/.test(modalG) && !/DRAFT batch\./.test(modalG)
    && !/DRAFT batch dihapus/.test(modalG) && !/buatan batch ini/.test(modalG)
    && !/Batal batch Buat otomatis/.test(routeBatalSrc)
    && !/Batalkan DRAFT batch PK/.test(routeBatalSrc)
    && /hasil Buat otomatis/.test(routeBatalSrc)
    && !/satu batch/.test(routeBatalSrc) && !/satu batch/.test(svcG)
    && !/Bukan hasil batch/.test(svcG)
    && /batch server/.test(konsepG) && /aksi Buat otomatis/.test(konsepG)
    && /boleh lintas `batch_id`/.test(konsepG))
  ok('G15b pembanding tahun lalu tidak memuat bentrok/sidik pratinjau dan memakai konteks tahunan',
    /muatBandingTahunLalu[\s\S]*?muatKonteksTahunBuatOtomatis\(input\.tahun\)[\s\S]*?muatPratinjauDariKonteks[\s\S]*?tanpaBentrok: true, tanpaSidik: true/.test(svcG))

  const { bentukCsvRingkasanBatch, selCsvAman, namaBerkasCsv, KOLOM_CSV_RINGKASAN } = await import('../lib/pk/ringkasan-csv')
  const csvG = bentukCsvRingkasanBatch({
    tahun: 2027, jenis_pk: 'MURNI', waktu_proses: '2 Jan 2027 10:00 WIB',
    hasil: [
      { unit: '=Unit A', status: 'dibuat', dokumen_id: 7, message: 'ok, "kutip"\nbaris', jumlah_lampiran: 2, jumlah_anggaran: 3 },
      { unit: 'Unit B', status: 'gagal', message: '+jumlah' },
    ],
  })
  const barisCsv = csvG.replace(/^\uFEFF/, '').trim().split('\r\n')
  ok('G16 CSV: BOM UTF-8, urutan kolom, sel koma/kutip/baris baru, formula injection diamankan, nilai kosong benar',
    csvG.startsWith('\uFEFF') && barisCsv[0] === KOLOM_CSV_RINGKASAN.join(',')
    && selCsvAman('=1+2') === "'=1+2" && selCsvAman('+x') === "'+x" && selCsvAman('-x') === "'-x" && selCsvAman('@x') === "'@x"
    && selCsvAman('a"b') === '"a""b"' && selCsvAman('a,b') === '"a,b"' && selCsvAman('a\nb') === 'a b'
    && barisCsv[1].includes("'=Unit A") && barisCsv[1].includes('"ok, ""kutip"" baris"')
    && barisCsv[2].includes("' +jumlah") === false && barisCsv[2].includes("'+jumlah")
    && barisCsv[2].split(',').slice(4, 8).join('|') === '|||'
    && namaBerkasCsv(2027, 'MURNI') === 'ringkasan-buat-otomatis-2027-MURNI.csv'
    && /Unduh ringkasan CSV/.test(modalG) && /URL\.revokeObjectURL/.test(modalG) && /new Blob\(/.test(modalG)
    && /bentukCsvRingkasanBatch/.test(modalG))

  const { checkRateLimitWeighted } = await import('../lib/security/ratelimit')
  const kunciBobot = `uji-bobot-${Date.now()}-${Math.floor(Math.random() * 1e6)}`
  const w1 = await checkRateLimitWeighted(kunciBobot, 100, 300, 60)
  const w2 = await checkRateLimitWeighted(kunciBobot, 100, 300, 60)
  const w3 = await checkRateLimitWeighted(kunciBobot, 100, 300, 60)
  const w4 = await checkRateLimitWeighted(kunciBobot, 100, 300, 60)
  const w5 = await checkRateLimitWeighted(`uji-bobot-kecil-${Date.now()}`, 1, 300, 60)
  ok('G17 rate limit berbobot: 3×100 unit lolos, ke-4 kena tolak, Retry-After bulat positif, 1 unit tetap lolos',
    w1.allowed && w2.allowed && w3.allowed && !w4.allowed && w4.resetIn >= 1
    && Number.isInteger(w4.resetIn) && w5.allowed)
  ok('G18 route batch memakai kuota berbobot setelah Zod; 429 membawa Retry-After',
    /checkRateLimitWeighted/.test(routeBatchG) && /BATAS_UNIT_PER_MENIT_BATCH/.test(routeBatchG)
    && /Retry-After/.test(routeBatchG) && /status: 429/.test(routeBatchG)
    && routeBatchG.indexOf('BuatOtomatisBatchBodySchema.safeParse') < routeBatchG.indexOf('const bobot = await checkRateLimitWeighted')
    && routeBatchG.indexOf('pkMati') < routeBatchG.indexOf('const bobot = await checkRateLimitWeighted'))

  const e2ePath = 'scripts/test-ui-buat-otomatis.mjs'
  const e2eSrc = existsSync(e2ePath) ? readFileSync(e2ePath, 'utf8') : ''
  ok('G19 skrip E2E Chrome CDP alur batch ada: env kredensial, tanpa dependensi baru, bersihkan DRAFT lewat batal di finally',
    e2eSrc !== '' && /UI_SMOKE_USERNAME/.test(e2eSrc) && /UI_SMOKE_PASSWORD/.test(e2eSrc)
    && /UI_SMOKE_CHROME/.test(e2eSrc) && /Chrome tidak ditemukan/.test(e2eSrc)
    && /remote-debugging-port=0/.test(e2eSrc) && /aria-busy/.test(e2eSrc)
    && /Selesai/.test(e2eSrc) && /Klik ganda/.test(e2eSrc)
    && /buat-otomatis\/batal/.test(e2eSrc) && /finally/.test(e2eSrc)
    && /Ketik tahun lain lalu tekan Enter/.test(e2eSrc) && /Batch menghasilkan minimal satu DRAFT/.test(e2eSrc)
    && /UI_SMOKE_TURNSTILE_TOKEN/.test(e2eSrc)
    && !/from 'puppeteer'/.test(e2eSrc) && !/from 'playwright'/.test(e2eSrc))
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`)
if (gagal.length) { console.log(gagal.map(g => '  - ' + g).join('\n')); process.exit(1) }
