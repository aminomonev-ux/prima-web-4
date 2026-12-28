// scripts/test-kinerja-sumber-dinamis.mts — sumber E-Anggaran dinamis, Tahap 1.
// Jalankan: npx tsx scripts/test-kinerja-sumber-dinamis.mts
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import {
  alasanKodeTidakSah, alasanWarnaTidakSah, gelapkanHex, temaSumber, opsiSumberTersimpan,
} from '../lib/kinerja/sumber';
import { muatBahanRekap, type AmbilJson } from '../lib/kinerja/muat-rekap';
import {
  daftarSumber, sumberAktif, sumberTerdaftar, sumberUtama, sumberAda,
  pastikanSumberAktif, SumberTidakAdaError, SumberNonaktifError,
  SumberBerisiError, SumberSudahAdaError,
} from '../lib/data/kinerja-sumber';
import type { Penanya } from '../lib/data/db';
import { SumberSchema, SumberBaruSchema, UbahSumberSchema } from '../lib/data/kinerja-schemas';
import { potongHandler } from './_potong-handler.mjs';

let lulus = 0;
const gagal: string[] = [];
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`); }
  else { gagal.push(nama); console.log(`FAIL  ${nama}${ket ? ' — ' + ket : ''}`); }
}
const baca = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const tanpaKomentar = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');
const handlerDi = (berkas: string) => Object.fromEntries(
  potongHandler(tanpaKomentar(baca(berkas))).map(h => [h.nama, h.badan]),
);
const urut = (badan: string, potongan: string[]) => potongan.every(p => badan.includes(p))
  && potongan.map(p => badan.indexOf(p)).every((i, k, a) => k === 0 || i > a[k - 1]);

const MIGRASI = 'docs/migrations/migration-044-kinerja-sumber-dinamis.sql';
const SKEMA = 'docs/schema-mysql.sql';
const SUMBER_DATA = 'lib/data/kinerja-sumber.ts';
const KODE_LAMA = ['GAJI', 'BLUD', 'HARLEP', 'PROMKES', 'SARPRAS', 'OBAT', 'PEMELIHARAAN', 'PEMBANGUNAN'];
const TABEL_SUMBER = [
  'kinerja_master', 'kinerja_kelompok_rekening', 'kinerja_rekening', 'kinerja_ssk',
  'kinerja_realisasi_nomen', 'kinerja_realisasi', 'kinerja_realisasi_map',
  'kinerja_riwayat_simpan', 'kinerja_bulan_tutup', 'kinerja_realisasi_foto', 'kinerja_realisasi_foto_baris',
];

function penanyaPalsu(jawab: (query: string, nilai: unknown[]) => unknown[]) {
  const kueri: string[] = [];
  const q = ((strings: TemplateStringsArray, ...nilai: unknown[]) => {
    const teks = strings.join('?');
    kueri.push(teks);
    return Promise.resolve(jawab(teks, nilai));
  }) as unknown as Penanya;
  return { q, kueri };
}

const barisContoh = [
  { kode: 'GAJI', nama: 'GAJI', warna: '#2563eb', urut: 1, aktif: 1 },
  { kode: 'BLUD', nama: 'BLUD', warna: '#16a34a', urut: 2, aktif: 0 },
];

console.log('\n── A. Modul sumber, skema, migrasi, audit ───────────────────────────');
{
  const skema = baca(SKEMA);
  const migrasi = baca(MIGRASI);
  const modul = baca(SUMBER_DATA);

  ok('A1 kode sah & tolak spasi/kecil/kosong',
    alasanKodeTidakSah('GAJI_NEW') === null
    && ['Hingga Pembangunan', 'gaji', '', 'A', 'GAJI-1'].every(k => alasanKodeTidakSah(k) !== null));
  ok('A2 warna wajib #rrggbb',
    ['#2563eb', '#EF9F27'].every(w => alasanWarnaTidakSah(w) === null)
    && ['biru', '#12345', '2563eb'].every(w => alasanWarnaTidakSah(w) !== null));
  ok('A3 gelapkanHex(#2563eb) = #1c4ab0', gelapkanHex('#2563eb') === '#1c4ab0', gelapkanHex('#2563eb'));
  {
    const t = temaSumber('HARLEP', [{ kode: 'HARLEP', warna: '#f97316' }]);
    ok('A4 temaSumber label SSK, warna baris, fallback abu',
      t.label === 'SSK HARLEP' && t.color === '#f97316' && t.grad.includes('#f97316')
      && temaSumber('X', []).color === '#64748b' && temaSumber('X', []).label === 'SSK X',
      JSON.stringify(t));
  }
  ok('A5 schema punya kinerja_sumber & tanpa ENUM sumber lama',
    /CREATE TABLE IF NOT EXISTS kinerja_sumber/.test(skema) && !/sumber\s+ENUM\('GAJI'/.test(skema));
  ok('A6 migrasi ubah 11 kolom sumber jadi VARCHAR(30)',
    (migrasi.match(/MODIFY COLUMN sumber VARCHAR\(30\)/g) ?? []).length === 11);
  ok('A7 seed 8 kode lama dengan warna tema lama',
    KODE_LAMA.every(k => migrasi.includes(`'${k}'`) && skema.includes(`'${k}'`))
    && ['#2563eb', '#16a34a', '#f97316', '#7c3aed', '#0891b2', '#EF9F27', '#BA7517', '#7C5CFC']
      .every(w => migrasi.includes(w) && skema.includes(w)));
  {
    const auditlog = baca('lib/security/auditlog.ts');
    const retensi = baca('lib/security/retensi-audit.ts');
    const pantau = baca('lib/security/pantau-audit.ts');
    ok('A8 tiga event audit terdaftar di auditlog, retensi P, pantau',
      ['KINERJA_SUMBER_TAMBAH', 'KINERJA_SUMBER_UBAH', 'KINERJA_SUMBER_HAPUS'].every(e =>
        auditlog.includes(`'${e}'`) && retensi.includes(`${e}: P`) && pantau.includes(`${e}: null`)));
  }
  ok('A9 hitung hapus mencakup 11 tabel sumber',
    TABEL_SUMBER.every(t => modul.includes(`FROM ${t} WHERE sumber =`)));
  ok('A10 galat membawa kode/jumlah',
    new SumberNonaktifError('BLUD').kode === 'BLUD'
    && new SumberNonaktifError('BLUD').message.includes('Aktifkan dulu di Pengaturan.')
    && new SumberBerisiError('BLUD', 7).jumlah === 7
    && new SumberBerisiError('BLUD', 7).message.includes('Rekening sampai Realisasi')
    && new SumberBerisiError('BLUD', 7).message.includes('Hapus dulu semua datanya')
    && new SumberSudahAdaError('GAJI').kode === 'GAJI');
}
{
  const palsu = penanyaPalsu(teks => teks.includes('WHERE aktif = TRUE') ? barisContoh.filter(r => r.aktif === 1) : barisContoh);
  ok('A11 daftarSumber() hanya aktif & urut, daftarSumber(true) memuat nonaktif',
    JSON.stringify(await daftarSumber(false, palsu.q)) === '[{"kode":"GAJI","nama":"GAJI","warna":"#2563eb","urut":1,"aktif":true}]'
    && palsu.kueri[0].includes('WHERE aktif = TRUE')
    && JSON.stringify((await daftarSumber(true, palsu.q)).map(s => [s.kode, s.aktif])) === '[["GAJI",true],["BLUD",false]]'
    && !palsu.kueri[1].includes('WHERE aktif'));
  ok('A12 sumberAktif / sumberTerdaftar',
    JSON.stringify(await sumberAktif(palsu.q)) === '["GAJI"]'
    && JSON.stringify(await sumberTerdaftar(palsu.q)) === '["GAJI","BLUD"]');
  ok('A13 sumberUtama = sumber aktif pertama', await sumberUtama(palsu.q) === 'GAJI');
  {
    const kosong = penanyaPalsu(() => []);
    let galat: unknown = null;
    try { await sumberUtama(kosong.q); } catch (e) { galat = e; }
    ok('A14 sumberUtama tanpa sumber aktif -> SumberTidakAdaError', galat instanceof SumberTidakAdaError);
  }
  {
    const satu = penanyaPalsu((_teks, nilai) => barisContoh.filter(r => r.kode === String(nilai[0])));
    ok('A15 sumberAda menemukan & menolak kode asing',
      (await sumberAda('GAJI', satu.q)).nama === 'GAJI'
      && await sumberAda('X', satu.q).then(() => false, e => e instanceof SumberTidakAdaError));
    ok('A16 pastikanSumberAktif meloloskan aktif, menolak nonaktif dengan kode',
      (await pastikanSumberAktif('GAJI', satu.q)).kode === 'GAJI'
      && await pastikanSumberAktif('BLUD', satu.q).then(() => false, e => e instanceof SumberNonaktifError && e.kode === 'BLUD'));
  }
}

console.log('\n── B. API sumber & validasi ──────────────────────────────────────────');
{
  const rSumber = handlerDi('app/api/kinerja/sumber/route.ts');
  const rKode = handlerDi('app/api/kinerja/sumber/[kode]/route.ts');
  const PAGAR_MODUL = [
    "if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });",
    'const mati = await kinerjaMati(session.role); if (mati) return mati;',
    'if (!(await hasAppAccess(session.userId, session.role, isKinerjaRole))) return NextResponse.json({ ok: false, message: \'Akses ditolak\' }, { status: 403 });',
  ];
  const PAGAR_TULIS = [
    ...PAGAR_MODUL,
    "const tolakMenu = await tolakKecualiEdit(session, 'pengaturan'); if (tolakMenu) return tolakMenu;",
    "const limited = await kinerjaRateLimit(session.userId, 'sumber-ubah', 30); if (limited) return limited;",
  ];
  ok('B1 kode sah dinormalkan trim, tolak spasi/kecil',
    SumberSchema.safeParse(' GAJI ').success && SumberSchema.safeParse(' GAJI ').data === 'GAJI'
    && !SumberSchema.safeParse('Hingga Pembangunan').success && !SumberSchema.safeParse('gaji').success);
  ok('B2 SumberBaruSchema menolak warna salah, menerima isian sah',
    !SumberBaruSchema.safeParse({ kode: 'X1', nama: 'X1', warna: 'biru' }).success
    && SumberBaruSchema.safeParse({ kode: 'X1', nama: 'X1', warna: '#123456' }).success
    && !SumberBaruSchema.safeParse({ kode: 'X1', nama: ' ', warna: '#123456' }).success);
  ok('B3 UbahSumberSchema menolak patch kosong & menerima perubahan',
    !UbahSumberSchema.safeParse({}).success
    && UbahSumberSchema.safeParse({ aktif: false }).success
    && !UbahSumberSchema.safeParse({ warna: 'merah' }).success);
  ok('B4 GET sumber berpagar modul', !!rSumber.GET && urut(rSumber.GET, PAGAR_MODUL));
  ok('B5 POST sumber: pagar urut + menu + laju + audit + 409',
    !!rSumber.POST && urut(rSumber.POST, PAGAR_TULIS)
    && rSumber.POST.includes("eventType: 'KINERJA_SUMBER_TAMBAH'")
    && rSumber.POST.includes("code: 'SUMBER_ADA'"));
  for (const [metode, audit, kode] of [
    ['PATCH', 'KINERJA_SUMBER_UBAH', 'SUMBER_TIDAK_ADA'],
    ['DELETE', 'KINERJA_SUMBER_HAPUS', 'SUMBER_BERISI'],
  ] as const) {
    const b = rKode[metode];
    ok(`B6 ${metode} sumber: pagar urut + menu + laju + audit + 404/409`, !!b && urut(b, PAGAR_TULIS)
      && b.includes(`eventType: '${audit}'`) && b.includes(`code: '${kode}'`));
  }
  ok('B7 PATCH/DELETE menolak kode tidak sah & kode tak terdaftar -> 404',
    ['PATCH', 'DELETE'].every(m => {
      const b = rKode[m] ?? '';
      return b.includes('SumberSchema.safeParse(kode)') && b.includes("code: 'SUMBER_TIDAK_ADA'")
        && b.includes('{ status: 400 }') && b.includes('{ status: 404 }');
    }));
  const pusat = baca('scripts/test-pusat-kendali-tahap4.mts');
  ok('B8 uji pusat kendali mendaftar ketiga handler tulis sumber',
    ["'sumber POST': 'pengaturan'", "'sumber/[kode] PATCH': 'pengaturan'", "'sumber/[kode] DELETE': 'pengaturan'"]
      .every(t => pusat.includes(t)));
  ok('B9 isian POST/PATCH dibaca SESUDAH pagar; DELETE memanggil hapus sesudah pagar',
    ['POST', 'PATCH'].every(m => {
      const b = m === 'POST' ? rSumber.POST : rKode.PATCH;
      return !!b && b.indexOf("tolakKecualiEdit(session, 'pengaturan')") < b.indexOf('req.json(');
    })
    && !!rKode.DELETE
    && rKode.DELETE.indexOf("tolakKecualiEdit(session, 'pengaturan')") < rKode.DELETE.indexOf('hapusSumber('));
}

console.log('\n── C. Route data memakai daftar DB ─────────────────────────────────');
{
  const bacaRute = (r: string) => tanpaKomentar(baca(`app/api/kinerja/${r}/route.ts`));
  const guard = tanpaKomentar(baca('app/api/kinerja/_guard.ts'));
  const rute = ['rekening','ssk','ssk/perubahan','ssk/versi-list','realisasi','realisasi/nomen','realisasi/tutup-bulan','kelompok-rekening','riwayat-simpan','reset','laporan','master'];
  ok('C1 tak ada default GAJI', rute.every(r => !/q\.data\.sumber\s*\?\?\s*'GAJI'/.test(bacaRute(r))));
  ok('C2 baca tanpa sumber pakai sumberUtama', ['rekening','ssk','realisasi','realisasi/nomen','kelompok-rekening','riwayat-simpan']
    .every(r => bacaRute(r).includes('await sumberUntukBaca(q.data.sumber)'))
    && guard.includes('sumber ?? await sumberUtama()'));
  ok('C2b laporan tanpa sumber tidak dijadikan satu sumber', bacaRute('laporan').includes('q.data.sumber ?? null')
    && bacaRute('laporan').includes('getLaporanSemua(tahun)'));
  ok('C2c baca eksplisit memeriksa sumberAda (nonaktif boleh)',
    ['laporan','master','ssk/versi-list'].every(r => bacaRute(r).includes('sumberUntukBaca(sumber)'))
    && guard.includes('await sumberAda(kode)') && !guard.includes('pastikanSumberAktif'));
  const dataKelompok = tanpaKomentar(baca('lib/data/kinerja-kelompok-rekening.ts'));
  ok('C3 tulis data wajib aktif (per handler)',
    [['rekening','PUT'],['ssk','PUT'],['ssk/perubahan','POST'],['realisasi','PUT'],['realisasi/nomen','PUT'],['realisasi/tutup-bulan','POST'],['kelompok-rekening','POST']]
      .every(([r, m]) => handlerDi(`app/api/kinerja/${r}/route.ts`)[m]?.includes('await pastikanSumberAktif(sumber)'))
    && ['PUT','DELETE'].every(m => handlerDi('app/api/kinerja/kelompok-rekening/[id]/route.ts')[m]?.includes('jawabGalatSumber(e)'))
    && (dataKelompok.match(/await kunciSumberAktif\(tx, String\(row\.sumber\)\)/g) ?? []).length === 2);
  const rReset = bacaRute('reset');
  ok('C4 reset boleh nonaktif', rReset.includes('await sumberUntukBaca(sumber.data)') && rReset.includes('await sumberUntukBaca(sumber)')
    && !rReset.includes('pastikanSumberAktif('));
  const imp = bacaRute('realisasi/import');
  ok('C5 peta realisasi cek sumber terdaftar', imp.includes('const terdaftar = await sumberTerdaftar();')
    && imp.includes('pairs.map(p => p.sumber)') && imp.includes("code: 'SUMBER_TIDAK_ADA'"));
  ok('C6 jawabGalatSumber memetakan dua galat sumber', guard.includes('export function jawabGalatSumber(err: unknown): NextResponse | null')
    && guard.includes("code: 'SUMBER_TIDAK_ADA'") && guard.includes("code: 'SUMBER_NONAKTIF'")
    && guard.includes('export async function sumberUntukBaca('));
}

console.log('\n── D. Server membaca daftar sumber dari DB ───────────────────────────');
{
  const kKinerja = tanpaKomentar(baca('lib/data/kinerja.ts'));
  const kMuat = tanpaKomentar(baca('lib/kinerja/muat-rekap.ts'));
  const kDrive = tanpaKomentar(baca('lib/data/laporan-drive-kinerja.ts'));
  const kUbah = tanpaKomentar(baca('lib/data/kinerja-master-ubah.ts'));
  const kServerBaca = tanpaKomentar(baca('lib/data/kinerja-baca.ts'));
  const fungsi = (src: string, nama: string) => {
    const i = src.indexOf(`export async function ${nama}(`);
    if (i < 0) return '';
    const j = src.indexOf('\nexport ', i + 1);
    return src.slice(i, j < 0 ? src.length : j);
  };
  ok('D1 kinerja.ts tanpa SUMBER_LIST', !kKinerja.includes('export const SUMBER_LIST'));
  const fLap = fungsi(kKinerja, 'getLaporanSemua');
  ok('D2 laporan semua hanya sumber aktif', fLap.includes('const kodeAktif = (await daftarSumber()).map(s => s.kode);')
    && fLap.includes('for (const sumber of kodeAktif) {') && fLap.includes('return kodeAktif.map(sumber => {'));
  const fKpi = fungsi(kKinerja, 'getKinerjaKpi');
  ok('D3 KPI hanya menghitung sumber aktif di semua agregat',
    fKpi.includes('const kodeAktif = aktif.map(s => s.kode);')
    && fKpi.includes('const himpunanAktif = new Set(kodeAktif);')
    && fKpi.includes('if (!himpunanAktif.has(String(r.sumber))) continue;')
    && fKpi.includes('for (const kode of kodeAktif) {')
    && fKpi.includes('AND sumber IN (${kodeAktif})'));
  ok('D3b getKinerjaKpi mengosongkan diri saat tak ada sumber aktif', fKpi.includes('if (kodeAktif.length === 0)'));
  ok('D4 drive: daftar file pakai sumber terdaftar, Rekap pakai jumlah aktif',
    kDrive.includes('const terdaftar = await sumberTerdaftar();')
    && kDrive.includes('for (const s of terdaftar) {')
    && kDrive.includes('if (b.gagal.length < b.jumlahSumber) return null;')
    && kDrive.includes('muatBahanRekap(String(tahun), pilihan, ambilKinerjaServer, kodeSumber)'));
  ok('D5 master kunci semua terdaftar lewat tx',
    kUbah.includes('const semua = await sumberTerdaftar(tx);')
    && kUbah.includes('for (const s of semua) await kunciVersiSsk(tx, tahun, s);')
    && kUbah.indexOf('for (const s of semua) await kunciVersiSsk(tx, tahun, s);') < kUbah.indexOf('for (const s of semua) await acquireBludLock(tx, REALISASI_LOCK_ENTITY, realisasiLockKey(tahun, s));'));
  ok('D6 muat rekap: parameter kode eksplisit + jumlah aktif',
    kMuat.includes('kodeSumber?: readonly string[]')
    && kMuat.includes("const ds = await ambil('/api/kinerja/sumber');")
    && kMuat.includes('filter(s => s.aktif === true && typeof s.kode === \'string\')')
    && kMuat.includes('daftarSumber: daftar,') && kMuat.includes('jumlahSumber: daftar.length,')
    && kMuat.includes('kelompokRekeningNama'));
  ok('D7 pembaca server mengenali /api/kinerja/sumber sebelum parse kueri',
    kServerBaca.indexOf("u.pathname === '/api/kinerja/sumber'") < kServerBaca.indexOf('KinerjaQuerySchema.safeParse')
    && kServerBaca.includes("if (u.pathname === '/api/kinerja/sumber') return { ok: true, sumber: await daftarSumber(true) };"));
  ok('D8 drive memuat satu sumber eksplisit untuk detail realisasi',
    kDrive.includes("const bh = await bahan(tahun, 'berlaku', b.jejak, [sumber]);"));
  ok('D9 drive gagalSemua tidak menyala saat daftar sumber aktif kosong', kDrive.includes('if (b.jumlahSumber === 0) return null;'));
  ok('D10 transaksi tulis data mengunci baris sumber (FOR SHARE)',
    ['saveRekeningBatch','saveSskBatch','saveNomenBatch','saveRealisasiBatch','buatVersiPerubahan']
      .every(n => fungsi(kKinerja, n).includes('await kunciSumberAktif(tx, sumber);'))
    && fungsi(kKinerja, 'createMasterRow').includes('await kunciSumber(tx, sumber);'));
  ok('D11 peta, reset, tutup/buka bulan, kelompok, master mengunci sumber',
    tanpaKomentar(baca('app/api/kinerja/realisasi/import/route.ts')).includes('await kunciSumber(tx, s)')
    && tanpaKomentar(baca('app/api/kinerja/reset/route.ts')).includes('await kunciSumber(tx, sumber)')
    && tanpaKomentar(baca('lib/kinerja/tutup-bulan-data.ts')).includes('await kunciSumberAktif(tx, sumber)')
    && (tanpaKomentar(baca('lib/data/kinerja-kelompok-rekening.ts')).match(/await kunciSumberAktif\(tx, /g) ?? []).length >= 3
    && kUbah.includes('for (const s of semua) await kunciSumber(tx, s);'));
  const kSumberData = tanpaKomentar(baca(SUMBER_DATA));
  ok('D12 kunciSumber FOR SHARE, hapusSumber FOR UPDATE baris yang sama',
    /export async function kunciSumber\([\s\S]*?FOR SHARE/.test(kSumberData)
    && /export async function hapusSumber\([\s\S]*?FOR UPDATE/.test(kSumberData));
  ok('D13 rute pemakai kunci memetakan galat sumber ke 400',
    ['app/api/kinerja/master/route.ts', 'app/api/kinerja/master/[id]/route.ts',
     'app/api/kinerja/master/rapikan/route.ts', 'app/api/kinerja/reset/route.ts',
     'app/api/kinerja/realisasi/import/route.ts']
      .every(f => tanpaKomentar(baca(f)).includes('jawabGalatSumber(')));
}

console.log('\n── E. Layar E-Anggaran memakai daftar dinamis ───────────────────────');
{
  const teks = (f: string) => tanpaKomentar(baca(f));
  const layar = [
    'app/(dashboard)/kinerja/kinerja-client.tsx', 'app/(dashboard)/kinerja/_utils.ts',
    'app/(dashboard)/kinerja/_components/Sidebar.tsx', 'app/(dashboard)/kinerja/_components/Topbar.tsx',
    'components/kinerja/BerandaCharts.tsx',
    'app/(dashboard)/kinerja/_tabs/CetakTab.tsx', 'app/(dashboard)/kinerja/_tabs/LaporanTab.tsx',
    'app/(dashboard)/kinerja/_tabs/DashboardTab.tsx', 'app/(dashboard)/kinerja/_tabs/RealisasiTab.tsx',
    'app/(dashboard)/kinerja/_tabs/SskTab.tsx', 'app/(dashboard)/kinerja/_tabs/RekeningTab.tsx',
    'app/(dashboard)/kinerja/_tabs/PengaturanTab.tsx',
  ].map(f => [f, teks(f)] as const);
  ok('E1 tak ada SUMBER_LIST/SSK_THEME', layar.every(([, t]) => !t.includes('SUMBER_LIST') && !t.includes('SSK_THEME')));
  ok('E2 tak ada default GAJI di layar', layar.every(([, t]) => !/\?\?\s*['\"]GAJI['\"]/.test(t)
    && !/\|\|\s*['\"]GAJI['\"]/.test(t) && !/useState<[^>]*>\(['\"]GAJI['\"]\)/.test(t)));
  ok('E3 klien memuat daftar server', teks('app/(dashboard)/kinerja/kinerja-client.tsx').includes("fetchJson<unknown>('/api/kinerja/sumber')"));
  ok('E4 konteks menyediakan tema', teks('app/(dashboard)/kinerja/_components/SumberContext.tsx').includes('temaSumber(k, daftar)'));
  ok('E5 BerandaCharts tanpa palet tetap', !teks('components/kinerja/BerandaCharts.tsx').includes('SUMBER_COLOR'));
  ok('E6 kinerja-client memindahkan pilihan saat sumber aktif berubah/hilang',
    teks('app/(dashboard)/kinerja/kinerja-client.tsx').includes('aktif[0]?.kode ?? \'\''));
  ok('E7 CetakTab/LaporanTab/DashboardTab memakai daftar aktif dari konteks',
    ['CetakTab', 'LaporanTab', 'DashboardTab'].every(n => teks(`app/(dashboard)/kinerja/_tabs/${n}.tsx`).includes('useSumberKinerja()')));
}

console.log('\n── F. Kartu Sumber E-Anggaran di Pengaturan ─────────────────────────');
{
  const kartu = tanpaKomentar(baca('components/kinerja/SumberEanggaranCard.tsx'));
  const peng = tanpaKomentar(baca('app/(dashboard)/kinerja/_tabs/PengaturanTab.tsx'));
  ok('F1 kartu ada + primitives', kartu.includes('confirmDialog({') && kartu.includes("variant: 'danger'")
    && kartu.includes('PrimaButton') && kartu.includes('DeleteIcon') && !/window\.(confirm|alert)/.test(kartu));
  ok('F2 endpoint kartu benar', kartu.includes("'/api/kinerja/sumber'") && kartu.includes('/api/kinerja/sumber/${encodeURIComponent(kode)}'));
  ok('F3 pesan 409', kartu.includes("case 'SUMBER_BERISI'") || kartu.includes("code === 'SUMBER_BERISI'"));
  ok('F4 Pengaturan memasang kartu', peng.includes('<SumberEanggaranCard') && peng.includes('daftarSumber'));
  ok('F5 validasi kartu memakai modul murni', kartu.includes('alasanKodeTidakSah') && kartu.includes('alasanWarnaTidakSah'));
  ok('F6 kartu memuat ulang daftar sesudah sukses', kartu.includes('await onBerubah()'));
  const dialog = tanpaKomentar(baca('components/ui/ConfirmDialog.tsx'));
  ok('F7 hapus sumber minta ketik kode + pesan hapus data dulu',
    kartu.includes('konfirmasiTeks: kodeHapus')
    && kartu.includes('Rekening sampai Realisasi')
    && dialog.includes('konfirmasiTeks')
    && dialog.includes('disabled={!cocok}'));
}

console.log('\n── G. Uji penutup: tak ada daftar tetap tersisa ────────────────────');
{
  const g1 = tanpaKomentar(baca('scripts/test-kinerja-master-menjalar.mts'));
  ok('G1 uji kunci semua sumber lewat tx', g1.includes('sumberTerdaftar(tx)')
    && g1.includes('for (const s of semua) await kunciVersiSsk(tx, tahun, s)'));
  const kumpul = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? kumpul(path.join(dir, e.name))
      : /\.(ts|tsx)$/.test(e.name) ? [path.join(dir, e.name)] : []);
  const folder = ['app/(dashboard)/kinerja', 'lib/data', 'lib/kinerja', 'lib/lkjip', 'components/kinerja'];
  const berkasTersisa = folder.flatMap(kumpul);
  ok('G2 tak ada daftar tetap tersisa (komentar dibuang dulu, L82c)',
    berkasTersisa.every(f => !/SUMBER_LIST|SSK_THEME|SUMBER_VALID/.test(tanpaKomentar(readFileSync(f, 'utf8')))));
  const skemaK = tanpaKomentar(baca('lib/data/kinerja-schemas.ts'));
  ok('G3 SumberSchema bukan enum dan memakai alasanKodeTidakSah',
    !/export const SumberSchema[^\n]*z\.enum/.test(skemaK) && /export const SumberSchema[^\n]*superRefine\(/.test(skemaK)
    && skemaK.includes('alasanKodeTidakSah('));
}

console.log('\n── H. Sumber nonaktif di form LKJIP, Pengaturan, dan unduhan ────────');
{
  ok('H1 opsi pemilih sumber: aktif dulu, nilai tersimpan nonaktif tetap ada, tanpa duplikat',
    JSON.stringify(opsiSumberTersimpan(['GAJI', 'BLUD'], ['HARLEP', 'GAJI', ''])) === '["GAJI","BLUD","HARLEP"]'
    && JSON.stringify(opsiSumberTersimpan([], [])) === '[]');
  const setelan = tanpaKomentar(baca('app/(dashboard)/lkjip/[id]/SetelanSumber.tsx'));
  ok('H2 form LKJIP memakai opsi aktif + tersimpan untuk Laporan/Detail dan centang Rekap',
    setelan.includes('opsiSumberTersimpan(daftarSumberAktif, sumberTersimpan ? [sumberTersimpan] : [])')
    && setelan.includes('opsiSumberTersimpan(daftarSumberAktif, fSumber)')
    && setelan.includes('checked={fSumber.includes(s)}'));
  const kartu = tanpaKomentar(baca('components/kinerja/SumberEanggaranCard.tsx'));
  ok('H3 kartu Pengaturan menampilkan sumber nonaktif + tombol Aktifkan',
    kartu.includes("{s.aktif ? 'Aktif' : 'Nonaktif'}") && kartu.includes("{s.aktif ? 'Nonaktifkan' : 'Aktifkan'}")
    && kartu.includes('daftar.map(s => ('));
  const klien = tanpaKomentar(baca('app/(dashboard)/kinerja/kinerja-client.tsx'));
  const peng = tanpaKomentar(baca('app/(dashboard)/kinerja/_tabs/PengaturanTab.tsx'));
  ok('H4 daftar Pengaturan memuat nonaktif; reset hanya aktif dan pindah ke aktif pertama',
    klien.includes("rows.filter(s => s && typeof s.kode === 'string')")
    && peng.includes('<SumberEanggaranCard daftar={daftarSumber}')
    && peng.includes('daftarSumber.filter(s => s.aktif)')
    && peng.includes('{aktif.map(s => <option key={s.kode} value={s.kode}>{s.kode}</option>)}')
    && peng.includes('const kode = aktif[0]?.kode ?? \'\';'));
  const diminta: string[] = [];
  const ambil: AmbilJson = async url => {
    diminta.push(url);
    if (new URL(url, 'http://x').pathname === '/api/kinerja/sumber') {
      return { ok: true, sumber: [
        { kode: 'GAJI', nama: 'GAJI', warna: '#2563eb', urut: 1, aktif: true },
        { kode: 'BLUD', nama: 'BLUD', warna: '#16a34a', urut: 2, aktif: false },
      ] };
    }
    if (url.includes('/kelompok-rekening')) return { ok: true, rows: [] };
    return { ok: true, rows: [], itemSsk: [], versi: { tipe: 'MURNI', seq: 0, dinolkan: false } };
  };
  const bahan = await muatBahanRekap('2099', 'berlaku', ambil);
  ok('H5 rekap/unduhan hanya memuat sumber aktif; nonaktif tidak diminta',
    bahan.daftarSumber.join() === 'GAJI' && bahan.jumlahSumber === 1
    && diminta.some(u => u.includes('sumber=GAJI')) && !diminta.some(u => u.includes('sumber=BLUD')));
  diminta.length = 0;
  const eksplisit = await muatBahanRekap('2099', 'berlaku', ambil, ['BLUD']);
  ok('H6 baca eksplisit (Drive/detail) tetap memuat sumber nonaktif',
    eksplisit.daftarSumber.join() === 'BLUD' && eksplisit.jumlahSumber === 1
    && diminta.some(u => u.includes('sumber=BLUD')) && !diminta.some(u => u.includes('/api/kinerja/sumber')));
  const cetak = tanpaKomentar(baca('app/(dashboard)/kinerja/_tabs/CetakTab.tsx'));
  const ekspor = tanpaKomentar(baca('app/(dashboard)/kinerja/_exports.ts'));
  ok('H7 unduhan E-Anggaran memakai daftar aktif, tanpa daftar sumber tetap',
    cetak.includes('kodeAktif.filter(sm => rowsKelompok.some(r => r.sumber === sm))')
    && cetak.includes('setBundelSumber(prev => prev.filter(sm => kodeAktif.includes(sm)))')
    && !/SUMBER_LIST|SSK_THEME|SUMBER_VALID/.test(ekspor));
}

console.log(`\n${gagal.length === 0 ? 'LULUS' : 'GAGAL'} — ${lulus} lulus, ${gagal.length} gagal`);
if (gagal.length > 0) { console.log('Gagal: ' + gagal.join(', ')); process.exit(1); }
