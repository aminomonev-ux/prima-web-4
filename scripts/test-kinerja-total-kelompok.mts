// scripts/test-kinerja-total-kelompok.mts — baris judul kelompok RKO & Realisasi berisi angka.
// Jalankan: npx tsx scripts/test-kinerja-total-kelompok.mts
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import type { SskRow, SskMonths, RealRow } from '../app/(dashboard)/kinerja/_types';
import type { KelompokRekeningRingkas } from '../lib/kinerja/angka-rekening';
import { totalKelompokRko, labelSubtotalKelompok, adalahLabelSubtotalKelompok } from '../lib/kinerja/total-kelompok';
import { jenisBarisHiasan } from '../lib/shared/impor-tabel';

let lulus = 0;
const gagal: string[] = [];
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`); }
  else { gagal.push(nama); console.log(`FAIL  ${nama}${ket ? ' — ' + ket : ''}`); }
}
const baca = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const bulan = (v: number): SskMonths => ({ jan: v, feb: v, mar: v, apr: v, mei: v, jun: v, jul: v, agu: v, sep: v, okt: v, nov: v, des: v });
const kosong = (): SskMonths => bulan(0);

console.log('\n── A. Total kelompok murni ─────────────────────────────────────');
{
  const t = totalKelompokRko([
    { pagu: 1000, months: { ...kosong(), jan: 100, feb: 200 } },
    { pagu: 3000, months: { ...kosong(), jan: 300, feb: 0 } },
  ]);
  ok('A1 nominal RKO dijumlah, persen dihitung ulang dari total', t.pagu === 4000 && t.months.jan === 400 && t.months.feb === 200
    && t.months_pct.jan === 10 && t.months_pct.feb === 5 && t.total === 600 && t.total_pct === 15, JSON.stringify(t));
  const t2 = totalKelompokRko([
    { pagu: 300, months: { ...kosong(), jan: 100 } },
    { pagu: 300, months: { ...kosong(), jan: 100 } },
  ]);
  ok('A2 pembulatan persen dua desimal (200/600 = 33,33%)', t2.months_pct.jan === 33.33 && t2.total_pct === 33.33, JSON.stringify(t2));
  const t0 = totalKelompokRko([{ pagu: 0, months: kosong() }]);
  ok('A3 pagu nol: semua persen nol, tidak NaN', t0.total_pct === 0 && t0.months_pct.jan === 0 && Number.isFinite(t0.total_pct));
  ok('A4 label subtotal kelompok dikenali', labelSubtotalKelompok('Belanja Pegawai') === 'Subtotal kelompok: Belanja Pegawai'
    && adalahLabelSubtotalKelompok('Subtotal kelompok: Belanja Pegawai') && !adalahLabelSubtotalKelompok('Belanja Pegawai'));
  ok('A5 baris subtotal kelompok dikenali importer sebagai baris hiasan',
    jenisBarisHiasan(['', 'Subtotal kelompok: Belanja Pegawai', '', 1000, 2000]) === 'kelompok'
    && jenisBarisHiasan(['', 'Subtotal kelompok kerja', 1000]) === null);
}

console.log('\n── B. Export RKO berkelompok ──────────────────────────────────');
const kel: KelompokRekeningRingkas[] = [
  { id: 1, nama: 'Belanja Pegawai', urut: 1, uraian_ssk: 'Uraian SSK Pegawai' },
  { id: 2, nama: 'Belanja Barang', urut: 2 },
];
const ssk = (o: Partial<SskRow>): SskRow => ({
  uraian_ssk: 'Uraian SSK', uraian: 'A', program: '', kegiatan: '', subkegiatan: '',
  pagu: 0, months: kosong(), months_pct: kosong(), total: 0, total_pct: 0, ...o,
});
const rkoRows: SskRow[] = [
  ssk({ uraian: 'Rek A', pagu: 1000, months: { ...kosong(), jan: 100 }, months_pct: { ...kosong(), jan: 10 }, total: 100, total_pct: 10, kelompok_rekening_id: 1 }),
  ssk({ uraian: 'Rek B', pagu: 3000, months: { ...kosong(), jan: 300 }, months_pct: { ...kosong(), jan: 10 }, total: 300, total_pct: 10, kelompok_rekening_id: 2 }),
  ssk({ uraian: 'Rek C', pagu: 500, months: { ...kosong(), jan: 50 }, months_pct: { ...kosong(), jan: 10 }, total: 50, total_pct: 10, kelompok_rekening_id: null }),
];
{
  const X = await import('../app/(dashboard)/kinerja/_exports');
  const dok = X.dokSsk(rkoRows, 'BLUD', '2099', undefined, undefined, kel);
  const label = dok.baris.map(b => String(b.sel[1] || '').startsWith('Subtotal kelompok: ') ? String(b.sel[1]) : String(b.sel[2] ?? ''));
  ok('B1 urutan: kelompok urut, lalu Tanpa kelompok, tiap kelompok didahului baris subtotal',
    label.join('|') === 'Subtotal kelompok: Belanja Pegawai|Rek A|Subtotal kelompok: Belanja Barang|Rek B|Subtotal kelompok: Tanpa kelompok|Rek C|JUMLAH',
    label.join('|'));
  const g1 = dok.baris[0];
  ok('B2 baris kelompok RKO berisi Pagu, bulan Fisik & %, Total & Total %', g1.tebal === true
    && g1.sel[7] === 1000 && g1.sel[8] === 100 && g1.sel[9] === 10 && g1.sel[32] === 100 && g1.sel[33] === 10,
    JSON.stringify(g1.sel));
  ok('B3 anak tetap memakai nomor urut asli dan nilainya', dok.baris[1].sel[0] === 1 && dok.baris[1].sel[7] === 1000
    && dok.baris[3].sel[0] === 2 && dok.baris[5].sel[0] === 3);

  const wb = await X.buatWorkbookSsk({ rows: rkoRows, sumber: 'BLUD' as never, tahun: '2099', kelompokRekening: kel });
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  const { parseRkoImport } = await import('../lib/data/kinerja-import-rko');
  const KODE = ['GAJI', 'BLUD', 'HARLEP', 'PROMKES', 'SARPRAS', 'OBAT', 'PEMELIHARAAN', 'PEMBANGUNAN'];
  const hasil = await parseRkoImport(buf, KODE);
  ok('B4 impor balik RKO unduhan berkelompok melewati baris subtotal kelompok', hasil.rows.length === 3
    && hasil.rows.map(r => r.uraian).join('|') === 'Rek A|Rek B|Rek C', JSON.stringify(hasil.rows.map(r => r.uraian)));
}

console.log('\n── C. Export Realisasi berkelompok ────────────────────────────');
const real = (o: Partial<RealRow>): RealRow => ({
  bulan: 1, keterangan: 'Rek', program: '', kegiatan: '', subkegiatan: '', uraian_ssk: 'Uraian SSK',
  pagu_awal: 0, target_rp: 0, akum_target_rp: 0, target_fisik: 0,
  real_fisik: 0, pct_fisik: 0, akum_target_fisik: 0, akum_real_fisik: 0, akum_pct_fisik: 0,
  real_keuangan: 0, pct_keuangan: 0, akum_keuangan: 0, akum_pct_keuangan: 0, deviasi_fisik: 0, deviasi_keuangan: 0,
  ...o,
});
const realRows: RealRow[] = [
  real({ keterangan: 'Rek A', kelompok_rekening_id: 1, pagu_awal: 1000, target_rp: 100, akum_target_rp: 100, real_fisik: 50, akum_real_fisik: 50, real_keuangan: 200, akum_keuangan: 200 }),
  real({ keterangan: 'Rek B', kelompok_rekening_id: 1, pagu_awal: 1000, target_rp: 100, akum_target_rp: 100, real_fisik: 50, akum_real_fisik: 50, real_keuangan: 300, akum_keuangan: 300 }),
  real({ keterangan: 'Rek C', kelompok_rekening_id: 2, pagu_awal: 500, real_keuangan: 0 }),
];
{
  const X = await import('../app/(dashboard)/kinerja/_exports');
  const isi = X.barisBulanDetail(realRows, true, 'MURNI', kel);
  const teks = isi.map(b => String(b[1]));
  ok('C1 urutan Realisasi: subtotal kelompok lalu anggotanya, ditutup JUMLAH',
    teks.join('|') === 'Subtotal kelompok: Belanja Pegawai|Rek A|Rek B|Subtotal kelompok: Belanja Barang|Rek C|JUMLAH', teks.join('|'));
  const g = isi[0];
  ok('C2 baris kelompok Realisasi berisi Pagu, Target, Real Fisik, Real Keu, % dan deviasi dari total',
    g[3] === 2000 && g[4] === 10 && g[5] === 100 && g[6] === 5 && g[7] === 10 && g[8] === 100 && g[9] === 5
    && g[10] === 500 && g[11] === 25 && g[12] === 500 && g[13] === 25 && g[14] === -5 && g[15] === 15, JSON.stringify(g));
  const dok = X.dokDetailBulan(realRows, 'GAJI', 1, '2099', 'MURNI', false, null, kel);
  ok('C3 dokumen Excel/PDF Realisasi menebalkan baris subtotal kelompok', dok.baris[0].tebal === true
    && String(dok.baris[0].sel[1]).startsWith('Subtotal kelompok: ') && dok.baris[dok.baris.length - 1].total === true);

  // Berkas unduhan berkelompok → dibaca parser laporan realisasi: baris subtotal
  // kelompok harus dilewati, bukan menjadi baris data.
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Laporan');
  ws.addRow(['No', 'Bulan', 'Keterangan', 'Pagu', 'Target Fisik', 'Real Fisik', '% Fisik',
    'Akum Target Fisik', 'Akum Real Fisik', 'Akum % Fisik', 'Real Keuangan', '% Real Keu',
    'Akum Keuangan', 'Akum % Keuangan', 'Deviasi Fisik %', 'Deviasi Keuangan %']);
  for (const b of isi) ws.addRow([b[0], 'Januari', b[1], ...b.slice(3)]);
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  const { parseLaporanRealisasiBuffer } = await import('../lib/data/kinerja-import-laporan');
  const hasil = await parseLaporanRealisasiBuffer(buf);
  ok('C4 impor balik laporan Realisasi unduhan berkelompok melewati baris Subtotal kelompok',
    hasil.rows.length === 3
    && hasil.rows.map(r => r.keterangan).join('|') === 'Rek A|Rek B|Rek C'
    && hasil.rows.reduce((s, r) => s + r.realisasi, 0) === 500
    && hasil.warnings.length === 0,
    JSON.stringify({ rows: hasil.rows, warnings: hasil.warnings }));
}

console.log('\n── D. Layar RKO & Realisasi memakai angka per kolom ───────────');
{
  const sskTab = baca('app/(dashboard)/kinerja/_tabs/SskTab.tsx');
  const realTab = baca('app/(dashboard)/kinerja/_tabs/RealisasiTab.tsx');
  ok('D1 RKO: total kelompok lewat totalKelompokRko dan dirender per kolom', sskTab.includes('totalKelompokRko(anak)')
    && sskTab.includes('g.ringkas.pagu') && sskTab.includes('g.ringkas.months[m]') && sskTab.includes('g.ringkas.months_pct[m]')
    && sskTab.includes('g.ringkas.total') && sskTab.includes('g.ringkas.total_pct')
    && !sskTab.includes('rekening · Rp'));
  ok('D2 Realisasi: total kelompok lewat hitungJumlahBulan dan dirender per kolom', realTab.includes('hitungJumlahBulan(g.anak)')
    && realTab.includes('j.pagu') && realTab.includes('j.pctFisik') && realTab.includes('j.akumPctKeu')
    && realTab.includes('j.devFisik') && realTab.includes('j.devKeu') && !realTab.includes('rekening · Pagu Rp'));
}

console.log('\n── E. PDF unduhan berkelompok: baris subtotal utuh ───────────');
{
  const X = await import('../app/(dashboard)/kinerja/_exports');
  const { gambarTabelPdf } = await import('../lib/shared/tabel-dokumen');
  const { kakiDokPdf } = await import('../lib/shared/gaya-dokumen');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  type Pdf = Awaited<ReturnType<typeof X.loadPdf>>;
  // Gambar lewat jalur yang sama dengan unduhan: RKO dan Realisasi memakai opsiTabelPdfMuat lewat gambarDetailPdf.
  const barisPdf = async (gambar: (doc: InstanceType<Pdf['jsPDF']>, autoTable: Pdf['autoTable']) => void) => {
    const { jsPDF, autoTable } = await X.loadPdf();
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a3' });
    gambar(doc, autoTable);
    kakiDokPdf(doc, X.MODUL_KINERJA);
    const pdoc = await pdfjs.getDocument({ data: new Uint8Array(doc.output('arraybuffer')), useSystemFonts: false, verbosity: 0 }).promise;
    const rows: string[][] = [];
    for (let p = 1; p <= pdoc.numPages; p++) {
      const isi = await (await pdoc.getPage(p)).getTextContent();
      const items = (isi.items as { str?: string; transform?: number[] }[]).filter(i => i.str?.trim());
      const perY = new Map<number, { x: number; s: string }[]>();
      for (const it of items) {
        const y = Math.round((it.transform?.[5] ?? 0) * 2) / 2;
        const list = perY.get(y) ?? [];
        list.push({ x: it.transform?.[4] ?? 0, s: it.str!.trim() });
        perY.set(y, list);
      }
      for (const y of [...perY.keys()].sort((a, b) => b - a)) {
        rows.push(perY.get(y)!.sort((a, b) => a.x - b.x).map(o => o.s));
      }
    }
    return rows;
  };
  const rowsRko = await barisPdf((doc, at) => {
    const dok = X.dokSsk(rkoRows, 'BLUD', '2099', undefined, undefined, kel);
    gambarTabelPdf(doc, at, dok, X.opsiTabelPdfMuat(doc, dok));
  });
  const gRko = rowsRko.find(r => r.join(' ').includes('Subtotal kelompok: Belanja Pegawai'));
  ok('E1 PDF RKO: label subtotal kelompok utuh satu baris, angka sebaris dan tidak patah',
    !!gRko && gRko[0] === 'Subtotal kelompok: Belanja Pegawai'
    && gRko.includes('1.000') && gRko.includes('100') && gRko.includes('10,00%')
    && !gRko.some(s => s === 'Subtotal' || s === 'kelompok:' || s === '10,' || s === '%'),
    JSON.stringify(gRko));
  ok('E2 PDF RKO: tiga kelompok tercetak, nilai kelompok lain ikut benar',
    rowsRko.some(r => r.join(' ').includes('Subtotal kelompok: Belanja Barang') && r.includes('3.000') && r.includes('300'))
    && rowsRko.some(r => r.join(' ').includes('Subtotal kelompok: Tanpa kelompok') && r.includes('500') && r.includes('50')),
    JSON.stringify(rowsRko.filter(r => r.join(' ').includes('Subtotal kelompok'))));
  const rowsRl = await barisPdf((doc, at) =>
    X.gambarDetailPdf(doc, at, realRows, 'GAJI', '2099', [1], false, 'MURNI', false, null, kel));
  const gRl = rowsRl.find(r => r.join(' ').includes('Subtotal kelompok: Belanja Pegawai'));
  ok('E3 PDF Realisasi: label subtotal kelompok utuh, Pagu/Target/Real Keu/% sebaris benar',
    !!gRl && gRl[0] === 'Subtotal kelompok: Belanja Pegawai'
    && gRl.includes('2.000') && gRl.includes('10,00%') && gRl.includes('100')
    && gRl.includes('5,00%') && gRl.includes('500') && gRl.includes('25,00%')
    && gRl.includes('-5,00%') && gRl.includes('15,00%'),
    JSON.stringify(gRl));
  const realBesar: RealRow[] = [
    real({ keterangan: 'Rek A', kelompok_rekening_id: 1, pagu_awal: 400_000_000_000,
      real_keuangan: 20_000_000_000, akum_keuangan: 20_000_000_000, deviasi_keuangan: -15 }),
    real({ keterangan: 'Rek B', kelompok_rekening_id: 1, pagu_awal: 150_000_000_000,
      real_keuangan: 112_500_000_000, akum_keuangan: 112_500_000_000, deviasi_keuangan: -25 }),
  ];
  const rowsRlBesar = await barisPdf((doc, at) =>
    X.gambarDetailPdf(doc, at, realBesar, 'GAJI', '2099', [1], false, 'MURNI', false, null, kel));
  const utuh = ['400.000.000.000', '150.000.000.000', '20.000.000.000', '112.500.000.000',
    '550.000.000.000', '132.500.000.000'];
  const pecah = rowsRlBesar.flat().filter(s => /^[\d.,]+[.,]$/.test(s));
  ok('E4 PDF Realisasi 16 kolom (Kelompok Rekening): angka ratusan miliar utuh tidak patah',
    utuh.every(t => rowsRlBesar.some(r => r.includes(t))) && pecah.length === 0,
    JSON.stringify(rowsRlBesar.filter(r => r.some(s => s.includes('00.000')))));
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`);
for (const g of gagal) console.log(`  GAGAL ${g}`);
process.exit(gagal.length ? 1 : 0);
