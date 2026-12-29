// scripts/test-kinerja-cetak-rko.mts — Cetak RKO semua tab (sumber dinamis).
// Jalankan: npx tsx scripts/test-kinerja-cetak-rko.mts
import { readFileSync } from 'node:fs';
import { muatBahanRko } from '../lib/kinerja/muat-rko';
import type { AmbilJson } from '../lib/kinerja/muat-rekap';
import type { SskRow } from '../app/(dashboard)/kinerja/_types';
import { loadExcelJs } from '../lib/shared/excel-export';

let lulus = 0;
const gagal: string[] = [];
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`); }
  else { gagal.push(nama); console.log(`FAIL  ${nama}${ket ? ' — ' + ket : ''}`); }
}
const baca = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const tanpaKomentar = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');

const bulanNol = (): SskRow['months'] => ({ jan: 0, feb: 0, mar: 0, apr: 0, mei: 0, jun: 0, jul: 0, agu: 0, sep: 0, okt: 0, nov: 0, des: 0 });
const rko = (uraian: string, pagu: number, patch: Partial<SskRow> = {}): SskRow => ({
  uraian_ssk: 'Belanja', uraian, program: 'P', kegiatan: 'K', subkegiatan: 'S', pagu,
  months: { ...bulanNol(), jan: pagu }, months_pct: { ...bulanNol(), jan: 100 }, total: pagu, total_pct: 100,
  volume: 1, satuan: 'Unit', harga_satuan: pagu, ...patch,
});

console.log('\n── A. muatBahanRko: sumber dinamis, versi berlaku, kelompok rekening ──');
{
  const URL_SSK_GAJI = '/api/kinerja/ssk?tahun=2026&sumber=GAJI&versi_tipe=MURNI&versi_seq=0';
  const URL_SSK_OPS = '/api/kinerja/ssk?tahun=2026&sumber=OPERASIONAL_28122026&versi_tipe=PERUBAHAN&versi_seq=1';
  const dipanggil: string[] = [];
  const jawab = (url: string) => {
    if (url === '/api/kinerja/ssk/versi-list?tahun=2026&sumber=GAJI') return { ok: true, items: [{ versi_tipe: 'MURNI', versi_seq: 0 }] };
    if (url === '/api/kinerja/ssk/versi-list?tahun=2026&sumber=OPERASIONAL_28122026') {
      return { ok: true, items: [{ versi_tipe: 'MURNI', versi_seq: 0 }, { versi_tipe: 'PERUBAHAN', versi_seq: 1 }] };
    }
    if (url === '/api/kinerja/ssk/versi-list?tahun=2026&sumber=KOSONG') return { ok: true, items: [] };
    if (url.startsWith('/api/kinerja/kelompok-rekening?tahun=2026&sumber=GAJI')) {
      return { ok: true, rows: [{ id: 2, nama: 'Belanja Barang', urut: 2 }, { id: 1, nama: 'Belanja Pegawai', urut: 1 }] };
    }
    if (url.startsWith('/api/kinerja/kelompok-rekening')) return { ok: true, rows: [] };
    if (url === URL_SSK_GAJI) return { ok: true, rows: [rko('Gaji Dokter', 100, { kelompok_rekening_id: 1 })] };
    if (url === URL_SSK_OPS) return { ok: true, rows: [rko('Lain-lain', 200)] };
    if (url === '/api/kinerja/ssk?tahun=2026&sumber=OPERASIONAL_28122026&versi_tipe=MURNI&versi_seq=0') return { ok: true, rows: [rko('Lain-lain Murni', 150)] };
    return { ok: false, status: 404, message: 'tidak dikenal: ' + url };
  };
  const ambil: AmbilJson = async (url) => { dipanggil.push(url); return jawab(url) as never; };
  const b = await muatBahanRko('2026', ['GAJI', 'OPERASIONAL_28122026', 'KOSONG'], 'berlaku', ambil);
  ok('A1 urutan bagian = urutan tab dinamis, semua ikut', JSON.stringify(b.bagian.map(x => x.sumber)) === '["GAJI","OPERASIONAL_28122026","KOSONG"]');
  ok('A2 versi berlaku: GAJI MURNI, OPS ambil PERUBAHAN-1 (bukan MURNI)', b.bagian[0].versiLabel === 'MURNI'
    && b.bagian[1].versiLabel === 'PERUBAHAN-1' && b.bagian[1].versi?.tipe === 'PERUBAHAN' && b.bagian[1].versi?.seq === 1);
  ok('A3 baris tiap tab terpisah sesuai versinya', b.bagian[0].rows[0].uraian === 'Gaji Dokter' && b.bagian[1].rows[0].uraian === 'Lain-lain');
  ok('A4 kelompok rekening tiap tab ikut, urutan & nama utuh', b.bagian[0].kelompokRekening.length === 2
    && b.bagian[0].kelompokRekening[0].nama === 'Belanja Barang' && b.bagian[0].kelompokRekening[1].urut === 1);
  ok('A5 sumber tanpa versi: kosong, label —, tanpa permintaan SSK', b.bagian[2].rows.length === 0
    && b.bagian[2].versi === null && b.bagian[2].versiLabel === '—' && !dipanggil.some(u => u.includes('sumber=KOSONG&versi_tipe')));
  ok('A6 tidak ada yang gagal', b.gagal.length === 0, JSON.stringify(b.gagal));
  const kosong = await muatBahanRko('2026', [], 'berlaku', async () => { throw new Error('tidak boleh dipanggil'); });
  ok('A7 tanpa sumber aktif: tanpa permintaan apa pun', kosong.bagian.length === 0 && kosong.gagal.length === 0);
  const ambilGagal: AmbilJson = async (url) => (url.includes('versi-list')
    ? { ok: true, items: [{ versi_tipe: 'MURNI', versi_seq: 0 }] }
    : url.includes('/api/kinerja/ssk?')
      ? { ok: false, status: 500, message: 'rusak' }
      : { ok: true, rows: [] }) as never;
  const bg = await muatBahanRko('2026', ['BLUD'], 'berlaku', ambilGagal);
  ok('A8 gagal muat satu sumber: tercatat, versi tetap terbaca, baris kosong',
    bg.gagal.length === 1 && bg.gagal[0].sumber === 'BLUD' && bg.bagian[0].versiLabel === 'MURNI' && bg.bagian[0].rows.length === 0);
  const bMurni = await muatBahanRko('2026', ['OPERASIONAL_28122026'], 'murni', ambil);
  ok('A9 pilihan Murni mengambil versi MURNI tiap sumber', bMurni.bagian[0].versiLabel === 'MURNI'
    && bMurni.bagian[0].versi?.seq === 0 && bMurni.bagian[0].rows[0].uraian === 'Lain-lain Murni');
  const dipanggilTanpaMurni: string[] = [];
  const ambilTanpaMurni: AmbilJson = async (url) => {
    dipanggilTanpaMurni.push(url);
    return (url.includes('versi-list')
      ? { ok: true, items: [{ versi_tipe: 'PERUBAHAN', versi_seq: 1 }] }
      : { ok: true, rows: [] }) as never;
  };
  const bt = await muatBahanRko('2026', ['OBAT'], 'murni', ambilTanpaMurni);
  ok('A10 sumber tanpa versi Murni ditandai, tanpa permintaan SSK',
    bt.bagian[0].versi === null && bt.bagian[0].versiLabel === '—' && bt.bagian[0].tanpaVersiMurni === true
    && !dipanggilTanpaMurni.some(u => u.includes('/api/kinerja/ssk?')));
}

console.log('\n── B. Nama sheet, nama berkas, label kop ──');
{
  const X = await import('../app/(dashboard)/kinerja/_exports');
  const dipakai = new Set<string>();
  const s1 = X.namaSheetRko('GAJI', dipakai);
  const s2 = X.namaSheetRko('gaji', dipakai);
  ok('B1 nama tab jadi nama sheet; duplikat beda huruf diberi akhiran', s1 === 'GAJI' && s2 === 'gaji (2)');
  const s3 = X.namaSheetRko('A/B:C*D?E[F]G', new Set());
  ok('B2 karakter terlarang Excel dibuang', s3 === 'A B C D E F G', s3);
  const panjang = 'X'.repeat(40);
  const s4 = X.namaSheetRko(panjang, dipakai);
  const s5 = X.namaSheetRko(panjang, dipakai);
  ok('B3 nama panjang dipotong 31 huruf dan tetap unik', s4.length === 31 && s5.length === 31 && s5.endsWith(' (2)'), `${s4} / ${s5}`);
  ok('B4 nama kosong jatuh ke RKO', X.namaSheetRko('   ', new Set()) === 'RKO');
  ok('B5 nama berkas Excel & PDF satu aturan', X.namaBerkasRkoSemua('2026', 'xlsx') === 'RKO-SemuaSumber-2026.xlsx'
    && X.namaBerkasRkoSemua('2026', 'pdf') === 'RKO-SemuaSumber-2026.pdf');
  const baris = [rko('Belanja A', 1000)];
  const d0 = X.dokSsk(baris, 'OPERASIONAL_28122026', '2026', 'MURNI');
  const d1 = X.dokSsk(baris, 'OPERASIONAL_28122026', '2026', 'MURNI', undefined, [], 'LAINNYA');
  ok('B6 dokSsk tanpa label tetap RKO kode (bentuk lama tidak berubah)', d0.kop.judul === 'RKO OPERASIONAL_28122026');
  ok('B7 dokSsk dengan label tab: kop pakai nama tab', d1.kop.judul === 'RKO LAINNYA');
  const wbLabel = await X.buatWorkbookSsk({ rows: baris, sumber: 'OPERASIONAL_28122026', tahun: '2026', versi: 'MURNI', label: 'LAINNYA' });
  const isiLabel: string[] = [];
  wbLabel.worksheets[0].eachRow(r => r.eachCell(c => isiLabel.push(String(c.value ?? ''))));
  ok('B8 RKO satuan berlabel: nama sheet & kop memakai nama tab', wbLabel.worksheets[0].name === 'SSK LAINNYA'
    && isiLabel.includes('RKO LAINNYA') && !isiLabel.some(v => v.includes('OPERASIONAL_28122026')));
  const wbTanpaLabel = await X.buatWorkbookSsk({ rows: baris, sumber: 'BLUD', tahun: '2026' });
  ok('B9 RKO satuan tanpa label tetap bentuk lama', wbTanpaLabel.worksheets[0].name === 'SSK BLUD');
}

console.log('\n── C. Berkas sungguhan: Excel banyak sheet, PDF satu halaman awal per tab ──');
{
  const X = await import('../app/(dashboard)/kinerja/_exports');
  const ExcelJS = await loadExcelJs();
  const bagian = [
    { sumber: 'GAJI', label: 'GAJI', rows: [rko('Gaji Dokter', 700, { kelompok_rekening_id: 1 })], versi: 'MURNI', kelompokRekening: [{ id: 1, nama: 'Belum dikelompokkan', urut: 1 }] },
    { sumber: 'OPERASIONAL_28122026', label: 'OPERASIONAL', rows: [rko('Belanja Lain', 900)], versi: 'PERUBAHAN-1', kelompokRekening: [] },
    { sumber: 'BLUD', label: 'BLUD', rows: [], versi: undefined, kelompokRekening: [] },
  ];
  const wb = await X.buatWorkbookRkoSemua({ bagian, tahun: '2099' });
  ok('C1 satu sheet per tab, nama sheet dari nama tab, urutan sama',
    JSON.stringify(wb.worksheets.map(w => w.name)) === '["GAJI","OPERASIONAL","BLUD"]',
    JSON.stringify(wb.worksheets.map(w => w.name)));
  const teksSheet = (nama: string) => {
    const ws = wb.getWorksheet(nama); const t: string[] = [];
    ws!.eachRow(r => r.eachCell(c => t.push(String(c.value ?? ''))));
    return t;
  };
  const g = teksSheet('GAJI'), o = teksSheet('OPERASIONAL'), b = teksSheet('BLUD');
  ok('C2 sheet GAJI memuat kop, uraian, dan angka tab GAJI saja',
    g.includes('RKO GAJI') && g.includes('Gaji Dokter') && !g.includes('Belanja Lain'));
  ok('C3 sheet OPERASIONAL memuat kop & versinya, tanpa data GAJI',
    o.includes('RKO OPERASIONAL') && o.includes('SSK PERUBAHAN-1') && o.includes('Belanja Lain') && !o.includes('Gaji Dokter'));
  ok('C4 tab kosong tetap punya sheet dengan kop sendiri', b.includes('RKO BLUD') && !b.includes('Gaji Dokter'));
  // Round-trip XLSX: nama sheet tidak rusak setelah ditulis & dibaca ulang.
  const ulang = new ExcelJS.Workbook();
  await ulang.xlsx.load(Buffer.from(await wb.xlsx.writeBuffer()) as never);
  ok('C5 nama sheet bertahan setelah dibaca ulang', JSON.stringify(ulang.worksheets.map(w => w.name)) === '["GAJI","OPERASIONAL","BLUD"]');

  const { jsPDF, autoTable } = await X.loadPdf();
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a3' });
  X.gambarRkoSemuaPdf(doc as never, autoTable, { bagian: bagian.slice(0, 2), tahun: '2099' });
  const isi = doc.output();
  ok('C6 PDF satu berkas: tiap tab mulai di halaman sendiri (2 halaman untuk 2 tab)',
    doc.getNumberOfPages() === 2, String(doc.getNumberOfPages()));
  ok('C7 PDF memuat kop & data kedua tab', isi.includes('RKO GAJI') && isi.includes('RKO OPERASIONAL')
    && isi.includes('Gaji Dokter') && isi.includes('Belanja Lain'));
}

console.log('\n── D. Layar Cetak: tab RKO, preview, unduhan memakai sumber dinamis ──');
{
  const ct = tanpaKomentar(baca('app/(dashboard)/kinerja/_tabs/CetakTab.tsx'));
  ok('D1 view RKO ada dan memuat bahan RKO saat dibuka',
    /cetakView === 'rko'/.test(ct) && /muatBahanRko\(tahun, kodeAktif/.test(ct) && /setCetakView\(cetakView === 'rko' \? 'detail' : 'rko'\)/.test(ct));
  ok('D2 semua tab dinamis dirender di preview (bukan daftar tetap)',
    /rkoBagianTampil\.map\(b =>/.test(ct) && /labelSumber\(b\.sumber, aktif\)/.test(ct)
    && /dokSsk\(b\.rows, b\.sumber, tahun/.test(ct));
  ok('D3 tombol Excel, PDF, Print tersedia di toolbar RKO',
    /doExportRkoExcel/.test(ct) && /doExportRkoPdf/.test(ct) && /exportRkoSemuaExcel\(paramRko\(\)\)/.test(ct)
    && /exportRkoSemuaPdf\(paramRko\(\)\)/.test(ct));
  const ex = tanpaKomentar(baca('app/(dashboard)/kinerja/_exports.ts'));
  ok('D4 Excel: satu sheet per bagian; PDF: halamanBaru untuk bagian berikutnya',
    /for \(const bagian of params\.bagian\) \{[\s\S]{0,220}?wb\.addWorksheet\(nama\)/.test(ex)
    && /gambarTabelPdf\(doc, autoTable, dok, \{ halamanBaru: !pertama/.test(ex));
  const doc = baca('docs/konsep/kinerja/CONCEPT-kinerja-cetak-rko.md');
  ok('D5 konsep Cetak RKO terdokumentasi', doc.includes('Cetak RKO') && doc.includes('satu sheet per tab'));
  ok('D6 RKO: pemilih versi Berlaku/Murni + pemilih tab membatasi preview & unduhan',
    /SoftSelect<PilihanVersiRekap>/.test(ct) && /onGantiPilihanVersi\(v\)/.test(ct)
    && /rkoBagianTampil = rkoTabPilih === null/.test(ct) && /centangTabRko/.test(ct)
    && /muatBahanRko\(tahun, kodeAktif, pilihanVersi/.test(ct));
}

console.log('\n── E. RKO satuan memakai nama tab; impor tetap mengenali sumber ──');
{
  const { sumberRkoDariNama, parseRkoImport } = await import('../lib/data/kinerja-import-rko');
  const alias = [{ kode: 'OPERASIONAL_28122026', nama: 'LAINNYA' }];
  ok('E1 nama tab dikenali sebagai sumber saat impor',
    sumberRkoDariNama('SSK LAINNYA', ['OPERASIONAL_28122026'], alias) === 'OPERASIONAL_28122026');
  const X = await import('../app/(dashboard)/kinerja/_exports');
  const wb = await X.buatWorkbookSsk({ rows: [rko('Belanja Lain', 500)], sumber: 'OPERASIONAL_28122026', tahun: '2026', label: 'LAINNYA' });
  const hasil = await parseRkoImport(Buffer.from(await wb.xlsx.writeBuffer()), ['OPERASIONAL_28122026'], undefined, alias);
  ok('E2 impor berkas RKO satuan bernama tab: sumber terbaca', hasil.rows.length === 1 && hasil.sumberSheet === 'OPERASIONAL_28122026',
    JSON.stringify({ n: hasil.rows.length, sumberSheet: hasil.sumberSheet }));
  const SskTab = tanpaKomentar(baca('app/(dashboard)/kinerja/_tabs/SskTab.tsx'));
  ok('E3 tombol Excel/PDF RKO satuan mengirim nama tab',
    /labelSumber\(activeSumber, aktif\)/.test(SskTab)
    && /exportSskExcel\(\{ rows: sskRows,[^\n]*label: labelEkspor/.test(SskTab)
    && /exportSskPdf\s*\(\{ rows: sskRows,[^\n]*label: labelEkspor/.test(SskTab));
  const drv = baca('lib/data/laporan-drive-kinerja.ts');
  ok('E4 salinan Drive RKO ikut memakai nama sumber', /buatWorkbookSsk\(\{[^\n]*label \}\)/.test(drv));
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`);
if (gagal.length) { console.log('GAGAL: ' + gagal.join('; ')); process.exit(1); }
