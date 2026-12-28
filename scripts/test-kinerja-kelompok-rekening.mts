// scripts/test-kinerja-kelompok-rekening.mts — regresi Tahap 0–1 pengelompokan rekening belanja
//
//   npx tsx scripts/test-kinerja-kelompok-rekening.mts
//
// MURNI + statis: tidak menyentuh DB maupun berkas aplikasi lain.
// Menguji lib/kinerja/angka-rekening.ts dan memastikan tiga migrasi + skema acuan +
// daftar migrasi wajib menyebut objek yang sama.

import { readFileSync, existsSync } from 'node:fs';
import {
  angkaAman, jumlahDariVolume, hitungJumlah,   normalAngkaRekening, totalJumlah, bersihkanKelompokRekening,
  kelompokkanRekening, saranSatuan, opsiKelompokRekening, saringItemKelompokRekening,
  angkaPolosDariTempelan, ringkasKelompokRekening,
  kedalamanDukungKelompokRekening, kelompokRekeningDitampilkan, namaKelompokRekeningFilter,
} from '../lib/kinerja/angka-rekening';
import { hitungRekap, type ItemSskAktif } from '../lib/kinerja/rekap';
import { MIGRASI_WAJIB } from '../lib/admin/migrasi-wajib';
import { PetaRkoSchema } from '../lib/data/kinerja-schemas';
import { bandingkanRekening } from '../lib/kinerja/gabung-rekening';
import { muatBahanRekap, type AmbilJson } from '../lib/kinerja/muat-rekap';
import { setelanKinerjaRekap, tarikKinerjaRekap, salinanKinerjaRekap } from '../lib/lkjip/sumber/kinerja-rekap';

let lulus = 0;
const gagal: string[] = [];
function cek(nama: string, syarat: boolean, rincian = '') {
  if (syarat) lulus++;
  else gagal.push(rincian ? `${nama} — ${rincian}` : nama);
}
const baca = (p: string) => readFileSync(p, 'utf8');
const tanpaKomentar = (s: string) => s.replace(/--[^\n]*/g, '');

// ── A. hitungJumlah ──────────────────────────────────────────────────────────
{
  cek('A1 volume x harga = jumlah (contoh gambar: 30 x 370.000)',
    hitungJumlah({ volume: 30, harga_satuan: 370_000 }) === 11_100_000);
  cek('A2 anak kedua: 30 x 150.000',
    hitungJumlah({ volume: 30, harga_satuan: 150_000 }) === 4_500_000);
  cek('A3 volume desimal 0,5 x 100.000 dibulatkan rupiah',
    hitungJumlah({ volume: 0.5, harga_satuan: 100_000 }) === 50_000);
  cek('A4 pembulatan pecahan: 3 x 33.333,5 -> 100.001 (dibulatkan, bukan dipotong)',
    hitungJumlah({ volume: 3, harga_satuan: 33_333.5 }) === 100_001);
  cek('A5 lumpsum: jumlah_manual TRUE memakai jumlah yang diketik',
    hitungJumlah({ volume: 2, harga_satuan: 500, jumlah: 7_500, jumlah_manual: true }) === 7_500);
  cek('A6 lumpsum menang walau vol x harga punya angka',
    hitungJumlah({ volume: 10, harga_satuan: 10, jumlah: 1, jumlah_manual: true }) === 1);
  cek('A7 tanpa jumlah_manual, jumlah yang diketik diabaikan',
    hitungJumlah({ volume: 2, harga_satuan: 500, jumlah: 99_999 }) === 1_000);
  cek('A8 kosong semua = 0', hitungJumlah({}) === 0);
  cek('A9 volume NULL = 0', hitungJumlah({ volume: null, harga_satuan: 1000 }) === 0);
  cek('A10 harga negatif dibaca 0', hitungJumlah({ volume: 5, harga_satuan: -1000 }) === 0);
  cek('A11 lumpsum negatif = 0', hitungJumlah({ jumlah: -50, jumlah_manual: true }) === 0);
  cek('A12 NaN / Infinity = 0', hitungJumlah({ volume: Number.NaN, harga_satuan: 1000 }) === 0
    && hitungJumlah({ volume: 1, harga_satuan: Number.POSITIVE_INFINITY }) === 0);
  cek('A13 angkaAman: negatif/nol/teks jadi 0', angkaAman(-1) === 0 && angkaAman(0) === 0 && angkaAman('5') === 0);
  cek('A14 jumlahDariVolume 0 x 1000 = 0', jumlahDariVolume(0, 1000) === 0);
}

// ── B. normalAngkaRekening ───────────────────────────────────────────────────
{
  const n = normalAngkaRekening({ volume: 30, satuan: '  Orang/Hari ', harga_satuan: 370_000, kelompok_rekening_id: 7 });
  cek('B1 normal: jumlah dihitung, satuan dirapikan, kelompok dipertahankan',
    n.jumlah === 11_100_000 && n.satuan === 'Orang/Hari' && n.kelompok_rekening_id === 7 && n.jumlah_manual === false);
  const m = normalAngkaRekening({ jumlah: 4_500_000, jumlah_manual: true, satuan: '   ' });
  cek('B2 normal lumpsum: jumlah tetap, satuan kosong jadi null',
    m.jumlah === 4_500_000 && m.jumlah_manual === true && m.volume === null && m.satuan === null);
  const k = normalAngkaRekening({ volume: 1, harga_satuan: 1, kelompok_rekening_id: 0 });
  cek('B3 kelompok 0 / negatif dibaca null', k.kelompok_rekening_id === null);
  const v = normalAngkaRekening({ volume: -5, harga_satuan: -5 });
  cek('B4 volume & harga negatif disimpan 0, bukan negatif', v.volume === 0 && v.harga_satuan === 0 && v.jumlah === 0);
}

// ── C. kelompokkanRekening + total ──────────────────────────────────────────
{
  const kel = [
    { id: 2, nama: 'Belanja Alat Tulis Kantor', urut: 2 },
    { id: 1, nama: 'Dukungan Perjalanan Dinas', urut: 1, uraian_ssk: 'Pelayanan Kesehatan' },
    { id: 3, nama: 'Kelompok Kosong', urut: 3 },
  ];
  const rows = [
    { uraian: 'A', volume: 30, harga_satuan: 370_000, kelompok_rekening_id: 1 },
    { uraian: 'B', volume: 30, harga_satuan: 150_000, kelompok_rekening_id: 1 },
    { uraian: 'C', volume: 20, harga_satuan: 40_000, kelompok_rekening_id: 2 },
    { uraian: 'D', jumlah: 10_000, jumlah_manual: true, kelompok_rekening_id: null },
    { uraian: 'E', volume: 1, harga_satuan: 5_000, kelompok_rekening_id: 99 },
  ];
  const bagian = kelompokkanRekening(rows, kel);
  cek('C1 urutan kelompok mengikuti urut (1, 2, 3), tanpa kelompok paling bawah',
    bagian.map(b => b.nama).join('|') === 'Dukungan Perjalanan Dinas|Belanja Alat Tulis Kantor|Kelompok Kosong|Tanpa kelompok');
  cek('C2 total kelompok = jumlah anak (15.600.000)', bagian[0].total === 15_600_000 && bagian[0].anak.length === 2);
  cek('C3 kelompok berisi 1 anak total 800.000', bagian[1].total === 800_000);
  cek('C4 kelompok kosong tetap tampil dengan total 0', bagian[2].anak.length === 0 && bagian[2].total === 0);
  cek('C5 id kelompok tak dikenal + null masuk "Tanpa kelompok"',
    bagian[3].anak.map((r: { uraian: string }) => r.uraian).join('') === 'DE'
    && bagian[3].total === 15_000, JSON.stringify(bagian[3]));
  cek('C6 tanpa baris tanpa kelompok: bagian "Tanpa kelompok" tidak muncul',
    kelompokkanRekening([rows[0]], kel).every(b => b.id !== null));
  cek('C7 uraian_ssk kelompok terbawa', bagian[0].uraian_ssk === 'Pelayanan Kesehatan');
  cek('C8 totalJumlah menjumlahkan manual + hitungan', totalJumlah(rows) === 15_600_000 + 800_000 + 10_000 + 5_000);
  cek('C9 kelompokkan tidak mengubah larik masukan', rows.length === 5 && rows[0].uraian === 'A');
  const ringkas = ringkasKelompokRekening(bagian);
  cek('C10 ringkasan: 3 kelompok, 3 rekening berkelompok, total 16.400.000',
    ringkas.jumlahKelompok === 3 && ringkas.jumlahRekeningBerkelompok === 3 && ringkas.totalBerkelompok === 16_400_000,
    JSON.stringify(ringkas));
  cek('C11 ringkasan: tanpa kelompok 2 rekening, total 15.000',
    ringkas.jumlahTanpaKelompok === 2 && ringkas.totalTanpaKelompok === 15_000);
  cek('C12 ringkasan: total semua 5 rekening, 16.415.000',
    ringkas.jumlahSemuaRekening === 5 && ringkas.totalSemua === 16_415_000);
  const tanpaBucket = ringkasKelompokRekening(bagian.filter(b => b.id !== null));
  cek('C13 ringkasan tanpa bagian "Tanpa kelompok": hitungannya nol',
    tanpaBucket.jumlahTanpaKelompok === 0 && tanpaBucket.totalTanpaKelompok === 0
    && tanpaBucket.jumlahSemuaRekening === 3 && tanpaBucket.totalSemua === 16_400_000);
}

// ── D. saranSatuan ───────────────────────────────────────────────────────────
{
  const s = saranSatuan([
    { satuan: 'Rim' }, { satuan: 'Orang/Hari' }, { satuan: '  Rim ' }, { satuan: '' }, { satuan: null }, { satuan: 'Buah' },
  ]);
  cek('D1 saran satuan unik, terpangkas, terurut', JSON.stringify(s) === JSON.stringify(['Buah', 'Orang/Hari', 'Rim']));
  cek('D2 tanpa satuan = larik kosong', saranSatuan([]).length === 0);
}

// ── E. Migrasi + skema acuan + daftar migrasi wajib ─────────────────────────
{
  const m1 = 'docs/migrations/migration-kinerja-kelompok-rekening.sql';
  const m2 = 'docs/migrations/migration-kinerja-rekening-angka.sql';
  const m3 = 'docs/migrations/migration-kinerja-ssk-angka.sql';
  for (const f of [m1, m2, m3]) cek(`E1 ${f} ada`, existsSync(f));
  const t1 = tanpaKomentar(baca(m1)).toLowerCase();
  const t2 = tanpaKomentar(baca(m2)).toLowerCase();
  const t3 = tanpaKomentar(baca(m3)).toLowerCase();
  cek('E2 migrasi 1 membuat kinerja_kelompok_rekening + indeks + unique',
    t1.includes('create table if not exists kinerja_kelompok_rekening')
    && t1.includes('idx_kkr_tahun_sumber') && t1.includes('uq_kkr_tahun_sumber_nama'));
  cek('E3 migrasi 2 menambah kolom angka di kinerja_rekening + FK SET NULL',
    ['kelompok_rekening_id', 'volume', 'satuan', 'harga_satuan', 'jumlah', 'jumlah_manual']
      .every(k => t2.includes(`add column ${k}`)) && t2.includes('on delete set null'));
  cek('E4 migrasi 3 menambah kolom angka di kinerja_ssk + backfill lumpsum',
    ['kelompok_rekening_id', 'volume', 'satuan', 'harga_satuan', 'jumlah', 'jumlah_manual']
      .every(k => t3.includes(`add column ${k}`))
    && /update\s+kinerja_ssk\s+set\s+jumlah\s*=\s*pagu\s*,\s*jumlah_manual\s*=\s*true\s*;/.test(t3));
  cek('E5 tidak ada ADD COLUMN IF NOT EXISTS (MySQL menolaknya)',
    !/add column if not exists/i.test(t2) && !/add column if not exists/i.test(t3));

  const skema = baca('docs/schema-mysql.sql').toLowerCase();
  cek('E6 skema acuan memuat tabel kinerja_kelompok_rekening',
    skema.includes('create table if not exists kinerja_kelompok_rekening'));
  cek('E7 skema acuan: kinerja_rekening punya kolom angka',
    ['kelompok_rekening_id', 'volume', 'satuan', 'harga_satuan', 'jumlah', 'jumlah_manual'].every(k => skema.includes(k)));
  cek('E8 skema acuan: kinerja_ssk punya kelompok_rekening_id + indeks',
    skema.includes('idx_ks_kelompok_rekening') && skema.includes('idx_kr_kelompok_rekening'));

  const daftar = MIGRASI_WAJIB.map(m => m.berkas);
  for (const f of ['migration-kinerja-kelompok-rekening.sql', 'migration-kinerja-rekening-angka.sql', 'migration-kinerja-ssk-angka.sql']) {
    cek(`E9 ${f} terdaftar di MIGRASI_WAJIB`, daftar.includes(f));
  }
  const entri = MIGRASI_WAJIB.find(m => m.berkas === 'migration-kinerja-ssk-angka.sql');
  cek('E10 penanda migrasi 3 menyebut kolom boleh kosong + indeks',
    !!entri && entri.penanda.some(p => p.tabel === 'kinerja_ssk' && p.kolom === 'kelompok_rekening_id' && p.bolehNull === true)
    && entri.penanda.some(p => p.tabel === 'kinerja_ssk' && p.indeks === 'idx_ks_kelompok_rekening'));
}

// ── F. Regresi review: pemetaan RKO, banding rekening, API, layar, Drive ─────
{
  const peta = {
    sheet: 'SSK BLUD', header: 6, dua: false, uraian: 0, kode: null, pagu: 1,
    bulan: Array(12).fill(null), kelompok: 2, volume: 3, satuan: 4, harga: 5,
  };
  cek('F1 PetaRkoSchema menerima kolom opsional kelompok/volume/satuan/harga',
    PetaRkoSchema.safeParse(peta).success);
  cek('F2 PetaRkoSchema tetap menolak kunci asing',
    !PetaRkoSchema.safeParse({ ...peta, asing: 9 }).success);
  cek('F3 PetaRkoSchema menerima pemetaan lama tanpa kolom opsional',
    PetaRkoSchema.safeParse({ sheet: 'S', header: 0, dua: false, uraian: 0, kode: null, pagu: null, bulan: Array(12).fill(null) }).success);

  const dasar = [{ program: 'P', kegiatan: 'K', subkegiatan: 'S', uraian_ssk: 'U', uraian: 'Rek',
    sumber_anggaran: 'BLUD', volume: 2, satuan: 'Rim', harga_satuan: 1000, jumlah: 2000, jumlah_manual: false }];
  const status = (berkas: Parameters<typeof bandingkanRekening>[1][number]) => bandingkanRekening(dasar, [berkas])[0].status;
  cek('F4 bandingkanRekening: berkas lama tanpa kolom rincian tetap sama',
    status({ program: 'P', kegiatan: 'K', subkegiatan: 'S', uraian_ssk: 'U', uraian: 'Rek', sumber_anggaran: 'BLUD' }) === 'sama');
  cek('F5 bandingkanRekening: perubahan volume di berkas terdeteksi berubah',
    status({ ...dasar[0], volume: 3 }) === 'berubah');
  cek('F6 bandingkanRekening: perubahan kelompok di berkas terdeteksi berubah',
    bandingkanRekening([{ ...dasar[0], kelompok: 'Lama' }], [{ ...dasar[0], kelompok: 'Baru' }])[0].status === 'berubah');
  cek('F7 bandingkanRekening: rincian sama tetap sama', status({ ...dasar[0] }) === 'sama');

  const routeRek = baca('app/api/kinerja/rekening/route.ts');
  const routeSsk = baca('app/api/kinerja/ssk/route.ts');
  const dataKin = baca('lib/data/kinerja.ts');
  const blokSsk = routeSsk.slice(routeSsk.indexOf('KinerjaKelompokRekeningTidakAdaError', routeSsk.indexOf('catch (err)')));
  cek('F8 API Rekening & RKO menangkap kelompok rekening tidak ada sebagai 400',
    routeRek.includes('KinerjaKelompokRekeningTidakAdaError') && routeRek.includes('{ status: 400 }')
    && routeSsk.includes('KinerjaKelompokBelanjaTidakAdaError || err instanceof KinerjaKelompokRekeningTidakAdaError')
    && blokSsk.slice(0, 220).includes('{ status: 400 }')
    && dataKin.split('\n').some(l => l.includes('export {') && l.includes('KinerjaKelompokRekeningTidakAdaError') && l.includes("from './kinerja-kelompok-rekening'")));

  const tabRek = baca('app/(dashboard)/kinerja/_tabs/RekeningTab.tsx');
  const tabSsk = baca('app/(dashboard)/kinerja/_tabs/SskTab.tsx');
  const irm = baca('components/kinerja/ImportRekeningModal.tsx');
  cek('F9 jalur impor & pulihkan memakai pemetaan/pembersih kelompok yang diuji',
    tabRek.includes('idKelompokRekeningImpor(') && tabRek.includes('bersihkanKelompokRekening(')
    && tabSsk.includes('bersihkanKelompokRekening(')
    && irm.includes('kelompokAsingImpor(') && tabRek.includes('kelompokRekening={kelompok}'));
  cek('F9b tombol Import menunggu daftar kelompok termuat dan pemetaan memakai daftar siap',
    tabRek.includes('disabled={saving || !kelompokSiap}')
    && tabRek.includes('kelompokSiap ? kelompok : null')
    && tabRek.includes('kelompokSiap ? new Set(kelompok.map(k => k.id)) : null')
    && tabSsk.includes('kelompokRekSiap ? new Set(kelompokRek.map(k => k.id)) : null'));

  const drive = baca('lib/data/laporan-drive-kinerja.ts');
  const cetak = baca('app/(dashboard)/kinerja/_tabs/CetakTab.tsx');
  const exp = baca('app/(dashboard)/kinerja/_exports.ts');
  cek('F10 Drive membawa kelompok rekening + jejaknya ikut berubah',
    drive.includes('kinerja_kelompok_rekening') && drive.includes('getKelompokRekeningRows')
    && /buatWorkbookSsk\(\{[^}]*kelompokRekening/.test(drive)
    && /getKelompokRekeningRows\(String\(tahun\), sumber\)[\s\S]*?buatWorkbookRealisasi\(\{[\s\S]*?kelompokRekening/.test(drive));
  cek('F11 Bundel Cetak meneruskan kelompok rekening tiap sumber',
    exp.includes('kelompokRekening?: KelompokRekeningRingkas[];')
    && exp.includes('bagian.kelompokRekening')
    && cetak.includes('kelompokRekening: kel') && cetak.includes('kelompokRekMap[sm]'));
  cek('F12 Kolom Harga Satuan & Jumlah unduhan berjenis rupiah, Volume desimal',
    /kolom\('Volume', 'desimal', 12\)[\s\S]*?kolom\('Harga Satuan', 'rupiah', 16\)/.test(exp)
    && /kolom\('Harga Satuan', 'rupiah', 16\), kolom\('Jumlah', 'rupiah', 18\)/.test(exp));

  const dataKkr = baca('lib/data/kinerja-kelompok-rekening.ts');
  cek('F13 soft-FK kelompok rekening mengunci FOR SHARE di transaksi',
    /id IN \(\$\{unik\}\)\s+FOR SHARE/.test(dataKkr));
}

// ── G. Snapshot: kelompok yang sudah dihapus tidak ikut dipulihkan ───────────
{
  const rows = [
    { uraian: 'A', kelompok_rekening_id: 1 },
    { uraian: 'B', kelompok_rekening_id: 2 },
    { uraian: 'C', kelompok_rekening_id: null },
    { uraian: 'D' },
  ];
  const h = bersihkanKelompokRekening(rows, new Set([1]));
  cek('G1 id kelompok yang sudah dihapus dilepas, id sah & kosong tetap',
    h.dilepas === 1 && h.rows[0].kelompok_rekening_id === 1 && h.rows[1].kelompok_rekening_id === null
    && h.rows[2].kelompok_rekening_id === null && h.rows[3].kelompok_rekening_id === undefined);
  const belum = bersihkanKelompokRekening(rows, null);
  cek('G2 daftar kelompok belum termuat: tidak ada id yang dibuang',
    belum.dilepas === 0 && belum.rows.every((r, i) => r.kelompok_rekening_id === rows[i].kelompok_rekening_id));
}

// ── H. Rekap: Kelompok Rekening jadi judul + total kelompok ─────────────────
{
  const kel = [
    { id: 1, nama: 'Belanja Pegawai', urut: 1 },
    { id: 2, nama: 'Belanja Barang', urut: 2 },
    { id: 3, nama: 'Belanja Pegawai', urut: 1 },
  ];
  const opsi = opsiKelompokRekening(kel);
  cek('H1 opsi kelompok rekening: tanpa pengelompokan (bawaan), semua, lalu nama unik urut',
    opsi.map(o => o.value).join('|') === ['', '__semua__', 'Belanja Pegawai', 'Belanja Barang'].join('|')
    && opsi[0].label === 'Tanpa Pengelompokan Rekening'
    && opsi[1].label === 'Semua Kelompok Rekening'
    && opsi[2].label === 'Belanja Pegawai' && opsi.length === 4);
  cek('H1b daftar kelompok kosong/belum termuat: hanya pilihan tanpa pengelompokan',
    opsiKelompokRekening([]).length === 1 && opsiKelompokRekening([])[0].value === ''
    && opsiKelompokRekening([])[0].label === 'Tanpa Pengelompokan Rekening');

  const items: ItemSskAktif[] = [
    { canonical_id: 'a', program: 'Program A', kegiatan: 'Kegiatan A', subkegiatan: 'Sub A', uraian_ssk: 'SSK A', uraian: 'Rek A', pagu: 100, months: null,
      kelompok_rekening_nama: 'Belanja Barang', kelompok_rekening_urut: 2 },
    { canonical_id: 'b', program: 'Program A', kegiatan: 'Kegiatan A', subkegiatan: 'Sub A', uraian_ssk: 'SSK B', uraian: 'Rek B', pagu: 50, months: null,
      kelompok_rekening_nama: 'Belanja Pegawai', kelompok_rekening_urut: 1 },
    { canonical_id: 'c', program: 'Program A', kegiatan: 'Kegiatan A', subkegiatan: 'Sub A', uraian_ssk: 'SSK C', uraian: 'Rek C', pagu: 25, months: null,
      kelompok_rekening_nama: null, kelompok_rekening_urut: null },
  ];
  cek('H2 saring item per nama kelompok rekening; kosong & semua = semua item',
    saringItemKelompokRekening(items, 'Belanja Pegawai').map(i => i.canonical_id).join() === 'b'
    && saringItemKelompokRekening(items, 'Tidak Ada').length === 0
    && saringItemKelompokRekening(items, '').length === 3
    && saringItemKelompokRekening(items, '__semua__').length === 3
    && namaKelompokRekeningFilter('') === null && namaKelompokRekeningFilter('__semua__') === null
    && namaKelompokRekeningFilter('Belanja Pegawai') === 'Belanja Pegawai');
  cek('H2b baris kelompok hanya aktif di kedalaman ssk/full',
    kedalamanDukungKelompokRekening('ssk') && kedalamanDukungKelompokRekening('full')
    && !kedalamanDukungKelompokRekening('program') && !kedalamanDukungKelompokRekening('kegiatan')
    && !kedalamanDukungKelompokRekening('subkegiatan')
    && kelompokRekeningDitampilkan('__semua__', 'ssk') && !kelompokRekeningDitampilkan('', 'full')
    && !kelompokRekeningDitampilkan('__semua__', 'program'));

  const itemsGrup: ItemSskAktif[] = [
    { canonical_id: 'a', program: 'Program A', kegiatan: 'Kegiatan A', subkegiatan: 'Sub A', uraian_ssk: 'SSK A', uraian: 'Rek A', pagu: 100, months: null,
      kelompok_rekening_nama: 'Belanja Barang', kelompok_rekening_urut: 2 },
    { canonical_id: 'b', program: 'Program A', kegiatan: 'Kegiatan A', subkegiatan: 'Sub A', uraian_ssk: 'SSK A', uraian: 'Rek B', pagu: 50, months: null,
      kelompok_rekening_nama: 'Belanja Pegawai', kelompok_rekening_urut: 1 },
    { canonical_id: 'c', program: 'Program A', kegiatan: 'Kegiatan A', subkegiatan: 'Sub A', uraian_ssk: 'SSK A', uraian: 'Rek C', pagu: 25, months: null,
      kelompok_rekening_nama: null, kelompok_rekening_urut: null },
  ];
  const hDefault = hitungRekap([], itemsGrup, 12, 'full', 'TOTAL');
  cek('H4 bawaan tanpa pengelompokan: bentuk lama, tanpa baris kelompok, rekening di takuk 5',
    hDefault.baris.filter(b => b.indent === 1).length === 1 && hDefault.baris[1].label === 'Program A'
    && !hDefault.baris.some(b => b.label === 'Belanja Pegawai' || b.label === 'Rekening Lainnya')
    && hDefault.baris.some(b => b.indent === 5 && b.label === 'Rek A'));
  const hSsk = hitungRekap([], itemsGrup, 12, 'ssk', 'TOTAL', true);
  cek('H5 pengelompokan di S/D Uraian SSK: hierarki satu kali, baris kelompok di bawah SSK, tanpa baris rekening',
    hSsk.baris.filter(b => b.label === 'Program A').length === 1
    && hSsk.baris.filter(b => b.label === 'Kegiatan A').length === 1
    && hSsk.baris.filter(b => b.label === '** Sub A').length === 1
    && hSsk.baris.filter(b => b.label === 'SSK A').length === 1
    && hSsk.baris.filter(b => b.indent === 5).map(b => `${b.label}:${b.pagu}`).join('|') === 'Belanja Pegawai:50|Belanja Barang:100|Rekening Lainnya:25'
    && !hSsk.baris.some(b => b.indent === 6));
  const hFullKel = hitungRekap([], itemsGrup, 12, 'full', 'TOTAL', true);
  const idxGrupPegawai = hFullKel.baris.findIndex(b => b.label === 'Belanja Pegawai');
  cek('H5b pengelompokan di Termasuk Rekening Belanja: rekening di bawah kelompoknya (takuk 6)',
    hFullKel.baris.filter(b => b.indent === 5).map(b => `${b.label}:${b.pagu}`).join('|') === 'Belanja Pegawai:50|Belanja Barang:100|Rekening Lainnya:25'
    && hFullKel.baris.findIndex(b => b.label === 'Rek B') === idxGrupPegawai + 1
    && hFullKel.baris.findIndex(b => b.label === 'Rek C') === hFullKel.baris.findIndex(b => b.label === 'Rekening Lainnya') + 1);
  const hProgram = hitungRekap([], itemsGrup, 12, 'program', 'TOTAL', true);
  cek('H5c di luar S/D Uraian SSK & Termasuk Rekening Belanja, baris kelompok tidak tampil',
    !hProgram.baris.some(b => b.label === 'Belanja Pegawai' || b.label === 'Rekening Lainnya')
    && hProgram.baris[1].label === 'Program A');
  const tanpaNama = items.map(it => ({ ...it, kelompok_rekening_nama: null, kelompok_rekening_urut: null }));
  const hLama = hitungRekap([], tanpaNama, 12, 'ssk', 'TOTAL');
  cek('H6 tanpa nama kelompok & tanpa pengelompokan, bentuk lama dipertahankan (program di takuk 1)',
    hLama.baris[1].indent === 1 && hLama.baris[1].label === 'Program A'
    && !hLama.baris.some(b => b.label === 'Belanja Pegawai' || b.label === 'Rekening Lainnya'));
  const hTanpaNama = hitungRekap([], tanpaNama, 12, 'ssk', 'TOTAL', true);
  cek('H6b pengelompokan dengan semua item tanpa kelompok: "Rekening Lainnya" di takuk 5',
    hTanpaNama.baris.some(b => b.indent === 5 && b.label === 'Rekening Lainnya')
    && hTanpaNama.baris.filter(b => b.indent === 5).every(b => b.label === 'Rekening Lainnya'));

  const ctH = baca('app/(dashboard)/kinerja/_tabs/CetakTab.tsx');
  cek('H7 Rekap: filter Kelompok Belanja dan Kelompok Rekening berdampingan & jelas',
    ctH.includes('opsiKelompokRekening(') && ctH.includes('saringItemKelompokRekening(')
    && ctH.includes('Kelompok Belanja</span>') && ctH.includes('Kelompok Rekening</span>')
    && ctH.includes('kelompokRekening: labelKelRek') && ctH.includes('kelompokRekening: kelRekEfektif'));
  cek('H7b daftar kelompok dikosongkan sebelum dimuat; pilihan di luar daftar = tanpa filter',
    ctH.indexOf('setKelompokRekMap({})') > 0
    && ctH.indexOf('setKelompokRekMap({})') < ctH.indexOf('/api/kinerja/kelompok-rekening')
    && ctH.includes('opsiKelRek.some(o => o.value === kelRekPilih)')
    && ctH.includes('opsiKelRek.length > 1'));
  cek('H7c dropdown Kelompok Rekening nonaktif di luar ssk/full & Kelompok Belanja nonaktif di luar full',
    ctH.includes("disabled={rekapDepth !== 'full'}")
    && ctH.includes('disabled={!kelompokRekeningBisa}')
    && ctH.includes('kelompokRekeningBisa = kedalamanDukungKelompokRekening(rekapDepth)')
    && ctH.includes('const adaFilterKelompok = kelompokPilih !== 0 || labelKelRek !== null;'));
  const muatH = baca('lib/kinerja/muat-rekap.ts');
  const bacaH = baca('lib/data/kinerja-baca.ts');
  cek('H8 Drive/LKJIP ikut membawa nama Kelompok Rekening (muat-rekap + pembaca server)',
    muatH.includes('kelompok_rekening_nama') && muatH.includes('/api/kinerja/kelompok-rekening')
    && bacaH.includes("'/api/kinerja/kelompok-rekening'") && bacaH.includes('getKelompokRekeningRows'));

  const itemTanpaKel: ItemSskAktif = {
    canonical_id: 'x', program: 'Program X', kegiatan: 'Kegiatan X', subkegiatan: 'Sub X',
    uraian_ssk: 'SSK X', uraian: 'Rek X', pagu: 100, months: null,
  };
  const daftarSumberUji = { ok: true as const, sumber: [{ kode: 'GAJI', nama: 'GAJI', warna: '#2563eb', urut: 1, aktif: true }] };
  const ambilDengan = (adaMaster: boolean): AmbilJson => async (url) => {
    if (new URL(url, 'http://x').pathname === '/api/kinerja/sumber') return daftarSumberUji;
    if (url.includes('/kelompok-rekening')) {
      return { ok: true, rows: adaMaster ? [{ id: 1, nama: 'Belanja Pegawai', urut: 1 }] : [] };
    }
    if (url.includes('/realisasi')) {
      const sumber = new URL(url, 'http://x').searchParams.get('sumber');
      return { ok: true, rows: [], itemSsk: sumber === 'GAJI' ? [itemTanpaKel] : [], versi: { tipe: 'MURNI', seq: 0, dinolkan: false } };
    }
    return { ok: true, rows: [], itemSsk: [], versi: { tipe: 'MURNI', seq: 0, dinolkan: false } };
  };
  const sKelRek = setelanKinerjaRekap({ tahun: 2099, sdBulan: 12, versi: 'berlaku', kedalaman: 'ssk',
    kelompokRekening: 'Belanja Pegawai' }, 2099);
  const bahanAda = await muatBahanRekap('2099', 'berlaku', ambilDengan(true));
  cek('H9 daftar kelompok ada walau item SSK belum masuk kelompok: nama kelompok jadi pilihan filter',
    JSON.stringify(bahanAda.kelompokRekeningNama) === JSON.stringify(['Belanja Pegawai'])
    && bahanAda.items.length === 1 && !bahanAda.items[0].kelompok_rekening_nama);
  const tarikAda = await tarikKinerjaRekap(sKelRek, ambilDengan(true));
  cek('H10 tarik LKJIP tetap menerapkan filter Kelompok Rekening saat daftar ada tapi item belum berkelompok',
    tarikAda.baris.length === 0
    && tarikAda.catatan.some(c => c.includes('Filter kelompok rekening: Belanja Pegawai'))
    && !tarikAda.catatan.some(c => c.includes('tidak diterapkan'))
    && tarikAda.ringkas.includes('kelompok rekening Belanja Pegawai'));
  const tarikTanpa = await tarikKinerjaRekap(sKelRek, ambilDengan(false));
  cek('H10b tanpa daftar kelompok, filter tidak diterapkan dan hasil tetap semua item',
    tarikTanpa.baris.length > 0
    && tarikTanpa.catatan.some(c => c.includes('Filter kelompok rekening tidak diterapkan'))
    && !tarikTanpa.ringkas.includes('kelompok rekening'));
  const sKelRekAsing = setelanKinerjaRekap({ tahun: 2099, sdBulan: 12, versi: 'berlaku', kedalaman: 'ssk',
    kelompokRekening: 'Kelompok Lama' }, 2099);
  const tarikAsing = await tarikKinerjaRekap(sKelRekAsing, ambilDengan(true));
  cek('H10c nama kelompok yang tidak ada di daftar master (layar: tanpa filter) tidak diterapkan juga di LKJIP',
    tarikAsing.baris.length > 0
    && tarikAsing.catatan.some(c => c.includes('Filter kelompok rekening tidak diterapkan'))
    && !tarikAsing.ringkas.includes('kelompok rekening'));
  cek('H10d tarik LKJIP membawa judul otomatis yang hanya menyebut Kelompok Rekening bila filternya efektif',
    tarikAda.judul === 'Rekap Realisasi Anggaran s/d Desember Tahun 2099 · Kelompok Rekening: Belanja Pegawai'
    && tarikTanpa.judul === 'Rekap Realisasi Anggaran s/d Desember Tahun 2099'
    && tarikAsing.judul === 'Rekap Realisasi Anggaran s/d Desember Tahun 2099');
  const itemBerGrup: ItemSskAktif = { ...itemTanpaKel,
    kelompok_rekening_nama: 'Belanja Pegawai', kelompok_rekening_urut: 1 };
  const ambilBerGrup: AmbilJson = async (url) => {
    if (new URL(url, 'http://x').pathname === '/api/kinerja/sumber') return daftarSumberUji;
    if (url.includes('/kelompok-rekening')) {
      return { ok: true, rows: [{ id: 1, nama: 'Belanja Pegawai', urut: 1 }] };
    }
    if (url.includes('/realisasi')) {
      const sumber = new URL(url, 'http://x').searchParams.get('sumber');
      return { ok: true, rows: [], itemSsk: sumber === 'GAJI' ? [itemBerGrup] : [], versi: { tipe: 'MURNI', seq: 0, dinolkan: false } };
    }
    return { ok: true, rows: [], itemSsk: [], versi: { tipe: 'MURNI', seq: 0, dinolkan: false } };
  };
  const sKelSemua = setelanKinerjaRekap({ tahun: 2099, sdBulan: 12, versi: 'berlaku', kedalaman: 'ssk',
    kelompokRekening: '__semua__' }, 2099);
  const tarikKelSemua = await tarikKinerjaRekap(sKelSemua, ambilBerGrup);
  const tarikKelDefault = await tarikKinerjaRekap({ ...sKelSemua, kelompokRekening: undefined }, ambilBerGrup);
  const tarikKelProgram = await tarikKinerjaRekap({ ...sKelSemua, kedalaman: 'program' }, ambilBerGrup);
  cek('H10e tarik LKJIP: pengelompokan rekening hanya aktif saat diminta & di ssk/full',
    tarikKelSemua.baris.some(b => b.indent === 5 && b.label === 'Belanja Pegawai')
    && !tarikKelDefault.baris.some(b => b.label === 'Belanja Pegawai')
    && !tarikKelProgram.baris.some(b => b.label === 'Belanja Pegawai')
    && !tarikKelSemua.catatan.some(c => c.includes('tidak diterapkan')));
  const ambilYatim: AmbilJson = async (url) => {
    if (new URL(url, 'http://x').pathname === '/api/kinerja/sumber') return daftarSumberUji;
    if (url.includes('/realisasi') && new URL(url, 'http://x').searchParams.get('sumber') === 'GAJI') {
      return { ok: true, rows: [{ bulan: 1, ssk_canonical_id: 'YATIM', keterangan: 'Rek Yatim', real_fisik: 1, real_keuangan: 1000 }],
        itemSsk: [itemBerGrup], versi: { tipe: 'MURNI', seq: 0, dinolkan: false } };
    }
    if (url.includes('/kelompok-rekening')) return { ok: true, rows: [{ id: 1, nama: 'Belanja Pegawai', urut: 1 }] };
    return { ok: true, rows: [], itemSsk: [], versi: { tipe: 'MURNI', seq: 0, dinolkan: false } };
  };
  const tarikKelYatim = await tarikKinerjaRekap(sKelSemua, ambilYatim);
  cek('H10f LKJIP "Semua Kelompok Rekening" tidak menyaring baris, catatan rekening yatim tetap muncul',
    tarikKelYatim.catatan.some(c => c.includes('TIDAK ikut dihitung')));
  cek('H11 judul salinan LKJIP mencantumkan Kelompok Rekening hanya bila filternya ikut disalin',
    salinanKinerjaRekap(sKelRek).judul.includes(' · Kelompok Rekening: Belanja Pegawai')
    && !salinanKinerjaRekap(setelanKinerjaRekap({ tahun: 2099 }, 2099)).judul.includes('Kelompok Rekening'));
}

// ── I. Tempelan angka berformat Excel ke Rekening & RKO ─────────────────────
{
  cek('I1 tempelan "1.680.026.000" (gambar PAGU Excel) jadi angka bulat, bukan desimal',
    angkaPolosDariTempelan('1.680.026.000') === '1680026000');
  cek('I2 tempelan ber-Rp / desimal / gaya Inggris tetap terbaca',
    angkaPolosDariTempelan('Rp 1.680.026.000') === '1680026000'
    && angkaPolosDariTempelan('1.680.026.000,00') === '1680026000.00'
    && angkaPolosDariTempelan('1.680,5') === '1680.5'
    && angkaPolosDariTempelan('1,680.5') === '1680.5'
    && angkaPolosDariTempelan('1.680') === '1680'
    && angkaPolosDariTempelan('1680.5') === '1680.5'
    && angkaPolosDariTempelan('1,5') === '1.5');
  cek('I3 teks bukan angka / multi-sel ditolak (tempelan biasa tetap ditangani peramban)',
    angkaPolosDariTempelan('abc') === null
    && angkaPolosDariTempelan('') === null
    && angkaPolosDariTempelan('1.2.3') === null
    && angkaPolosDariTempelan('1.680\n2.000') === null);
  const tabRek = baca('app/(dashboard)/kinerja/_tabs/RekeningTab.tsx');
  const tabSsk = baca('app/(dashboard)/kinerja/_tabs/SskTab.tsx');
  cek('I4 Rekening memakai InputNominal untuk Harga Satuan & Jumlah, volume memakai parser tempelan',
    /harga_satuan: v > 0 \? String\(v\) : ''/.test(tabRek)
    && /jumlah: v > 0 \? String\(v\) : ''/.test(tabRek)
    && tabRek.includes('angkaPolosDariTempelan(e.clipboardData.getData(\'text\'))'));
  cek('I5 RKO memakai InputNominal untuk Harga Satuan & Jumlah, volume memakai parser tempelan',
    tabSsk.includes('<InputNominal value={row.harga_satuan ?? 0}')
    && tabSsk.includes('<InputNominal value={row.pagu}')
    && tabSsk.includes('angkaPolosDariTempelan(e.clipboardData.getData(\'text\'))'));
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`);
for (const g of gagal) console.log('  GAGAL ' + g);
process.exit(gagal.length ? 1 : 0);
