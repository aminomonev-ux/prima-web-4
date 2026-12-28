#!/usr/bin/env npx tsx
// scripts/test-kinerja-kelompok.mts — regresi kelompok belanja (LKJIP Tabel 25–28).
// Jalankan: npx tsx scripts/test-kinerja-kelompok.mts

import {
  petaKelompokSsk, kelompokUntukRekening, kunciKelompokRekening,
  cocokCariKelompok, indeksCocokKelompok, opsiKelompokBelanja, saringItemKelompok, namaKelompokPilih,
  rinciKecocokanKelompok, saranSubJenisKelompok,
  type KelompokBelanjaRingkas,
} from '../lib/kinerja/kelompok-belanja';
import { kalimatSelBentrokSsk } from '../lib/kinerja/bentrok-ssk';
import { jumlahkan, kumpulkanItem, type ItemSskAktif } from '../lib/kinerja/rekap';
import {
  setelanKinerjaKelompok, tarikKinerjaKelompok, kolomKinerjaKelompok,
  salinanKinerjaKelompok,
} from '../lib/lkjip/sumber/kinerja-kelompok';
import { DAFTAR_SUMBER, URUTAN_SUMBER } from '../lib/lkjip/sumber';
import { DAFTAR_TEMPLAT } from '../lib/lkjip/sumber/templat';
import { setelanKinerjaRekap, salinanKinerjaRekap } from '../lib/lkjip/sumber/kinerja-rekap';
import { setelanKinerjaDetail, tarikKinerjaDetail, salinanKinerjaDetail } from '../lib/lkjip/sumber/kinerja-detail';
import { htmlSalinan, bacaSalinan } from '../lib/lkjip/salinan-modul';
import { dokRekening, dokSsk, teksBarisPdf, kopRekap, kopDetail } from '../app/(dashboard)/kinerja/_exports';
import type { RealRow, RekeningRow, SskRow, SumberSSK } from '../app/(dashboard)/kinerja/_types';
import { readFileSync } from 'node:fs';

let lulus = 0;
const gagal: string[] = [];
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`); }
  else { gagal.push(nama); console.error(`  GAGAL ${nama}${ket ? ' — ' + ket : ''}`); }
}

const master: KelompokBelanjaRingkas[] = [
  { id: 1, jenis: 'PEGAWAI', nama: 'Gaji', urut: 1 },
  { id: 2, jenis: 'PEGAWAI', nama: 'Tunjangan', urut: 2 },
  { id: 3, jenis: 'BARANG_JASA', nama: 'Jasa', urut: 1 },
  { id: 4, jenis: 'MODAL', nama: 'Tanah', urut: 1 },
];
const item = (cid: string, pagu: number, kelompok_belanja_id: number | null): ItemSskAktif => ({
  canonical_id: cid, program: 'P', kegiatan: 'K', subkegiatan: 'S', uraian_ssk: 'U-' + cid,
  uraian: 'Uraian ' + cid, pagu, months: null, kelompok_belanja_id,
});
const items = [item('a', 1_000_000, 1), item('b', 500_000, 2), item('c', 300_000, 3), item('d', 200_000, null)];

console.log('\n── A. Peta turunan Rekening ───────────────────────────────────');
const peta = petaKelompokSsk([
  { uraian_ssk: 'U-a', uraian: 'Uraian a', kelompok_belanja_id: 1 },
  { uraian_ssk: 'U-b', uraian: 'Uraian b', kelompok_belanja_id: null },
  { uraian_ssk: 'U-c', uraian: 'Uraian c', kelompok_belanja_id: 3 },
  { uraian_ssk: 'U-c', uraian: 'Uraian c', kelompok_belanja_id: 4 },
  { uraian_ssk: 'U-d', uraian: 'Uraian d', kelompok_belanja_id: 999 },
], master);
const tampil = (u: string, n: string) => JSON.stringify(kelompokUntukRekening({ uraian_ssk: u, uraian: n }, peta));
ok('A1 cocok → jenis & sub-jenis dari master', tampil('U-a', 'Uraian a') === JSON.stringify({ jenis: 'Pegawai', sub: 'Gaji' }));
ok('A2 null → Belum dikelompokkan', tampil('U-b', 'Uraian b') === JSON.stringify({ jenis: 'Belum dikelompokkan', sub: 'Belum dikelompokkan' }));
ok('A3 duplikat beda id → Campur', tampil('U-c', 'Uraian c') === JSON.stringify({ jenis: 'Campur', sub: 'Campur' }));
ok('A4 id master hilang → Belum dikelompokkan', tampil('U-d', 'Uraian d') === JSON.stringify({ jenis: 'Belum dikelompokkan', sub: 'Belum dikelompokkan' }));
ok('A5 tidak ada pasangan SSK → —', tampil('U-x', 'Uraian x') === JSON.stringify({ jenis: '—', sub: '—' }));
ok('A6 kunci memakai uraian_ssk || uraian', kunciKelompokRekening({ uraian_ssk: 'A', uraian: 'B' }) === 'A||B');

console.log('\n── B. Setelan ─────────────────────────────────────────────────');
const sRingkas = setelanKinerjaKelompok({ tahun: 2027, tampilan: 'ringkas', jenis: 'MODAL' }, 2026);
ok('B1 ringkas: jenis tetap tersimpan, default bulan 12', sRingkas.tahun === 2027 && sRingkas.sdBulan === 12 && sRingkas.tampilan === 'ringkas' && sRingkas.jenis === 'MODAL');
const sPer = setelanKinerjaKelompok({ tampilan: 'per-jenis', jenis: 'BARANG_JASA', versi: 'murni' }, 2026);
ok('B2 per-jenis: jenis & versi murni', sPer.tampilan === 'per-jenis' && sPer.jenis === 'BARANG_JASA' && sPer.versi === 'murni');
const sRusak = setelanKinerjaKelompok({ tampilan: 'aneh', jenis: 'X' }, 2026);
ok('B3 masukan rusak → ringkas/PEGAWAI', sRusak.tampilan === 'ringkas' && sRusak.jenis === 'PEGAWAI');
ok('B4 kolom per-jenis berlabel Sub-jenis Belanja', kolomKinerjaKelompok({ tampilan: 'per-jenis' })[0].label === 'Sub-jenis Belanja');

console.log('\n── C. Tarik: ringkas & per-jenis ──────────────────────────────');
const SUMBER_UJI = ['GAJI', 'BLUD', 'HARLEP', 'PROMKES', 'SARPRAS', 'OBAT', 'PEMELIHARAAN', 'PEMBANGUNAN'];
const ambil = async (url: string) => {
  if (url === '/api/kinerja/kelompok-belanja') return { ok: true, rows: master } as never;
  if (url === '/api/kinerja/sumber') return { ok: true, sumber: SUMBER_UJI.map((kode, i) => ({ kode, nama: kode, warna: '#2563eb', urut: i + 1, aktif: true })) } as never;
  const u = new URL(url, 'http://x');
  if (u.pathname === '/api/kinerja/realisasi') {
    const sumber = u.searchParams.get('sumber');
    return { ok: true, rows: [], itemSsk: sumber === 'GAJI' ? items : [] } as never;
  }
  return { ok: false, status: 404, message: 'tidak ada' } as never;
};
const total = jumlahkan(kumpulkanItem([], items, 12).items);
const tarikRingkas = await tarikKinerjaKelompok(setelanKinerjaKelompok({ tampilan: 'ringkas' }, 2026), ambil as never);
const labelRingkas = tarikRingkas.baris.map(b => b.label);
ok('C1 ringkas: 3 jenis + Belum + Jumlah', JSON.stringify(labelRingkas) === JSON.stringify(['Pegawai', 'Barang dan Jasa', 'Modal', 'Belum dikelompokkan', 'Jumlah']), JSON.stringify(labelRingkas));
ok('C2 Pegawai = Gaji + Tunjangan', tarikRingkas.baris[0].sel.pagu === 1_500_000);
ok('C3 Modal nol tetap tampil', tarikRingkas.baris[2].sel.pagu === 0);
ok('C4 Belum = item tanpa kelompok', tarikRingkas.baris[3].sel.pagu === 200_000);
ok('C5 Jumlah = total Rekap (paritas)', tarikRingkas.baris[4].sel.pagu === total.pagu && total.pagu === 2_000_000);

const tarikPegawai = await tarikKinerjaKelompok(setelanKinerjaKelompok({ tampilan: 'per-jenis', jenis: 'PEGAWAI' }, 2026), ambil as never);
const labelPegawai = tarikPegawai.baris.map(b => b.label);
ok('C6 per-jenis PEGAWAI: semua sub-jenis master berurutan + Belum + Jumlah', JSON.stringify(labelPegawai) === JSON.stringify(['Gaji', 'Tunjangan', 'Belum dikelompokkan', 'Jumlah']), JSON.stringify(labelPegawai));
const tarikModal = await tarikKinerjaKelompok(setelanKinerjaKelompok({ tampilan: 'per-jenis', jenis: 'MODAL' }, 2026), ambil as never);
ok('C7 sub-jenis nol tetap tampil', tarikModal.baris.map(b => b.label).includes('Tanah') && tarikModal.baris[0].sel.pagu === 0);
ok('C8 Jumlah PEGAWAI = jenis PEGAWAI + Belum (tanpa Barang dan Jasa)', tarikPegawai.baris[3].sel.pagu === 1_700_000, String(tarikPegawai.baris[3].sel.pagu));
ok('C9 catatan per-jenis menyebut jenis lain dikecualikan', tarikPegawai.catatan.some(c => c.includes('jenis belanja lain tidak dihitung')));

console.log('\n── D. Katalog, templat, salinan, Rekening ─────────────────────');
ok('D1 sumber terdaftar di registry + urutan', URUTAN_SUMBER.includes('kinerja-kelompok') && DAFTAR_SUMBER['kinerja-kelompok'].modul === 'E-Anggaran');
ok('D2 kolom bawaan = label, pagu, realKeu, pctKeu', JSON.stringify(DAFTAR_SUMBER['kinerja-kelompok'].kolomBawaan()) === JSON.stringify(['label', 'pagu', 'realKeu', 'pctKeu']));
const ids = ['tabel-25-kelompok-belanja', 'tabel-26-belanja-pegawai', 'tabel-27-belanja-barang-jasa', 'tabel-28-belanja-modal'];
const tpl = (id: string) => DAFTAR_TEMPLAT.find(t => t.id === id);
ok('D3 empat templat 25–28 ada dan bersumber kinerja-kelompok', ids.every(id => tpl(id)?.sumber === 'kinerja-kelompok'));
ok('D4 Tabel 25 ringkas; 26–28 per-jenis sesuai jenisnya',
  tpl(ids[0])?.setelan?.tampilan === 'ringkas'
  && tpl(ids[1])?.setelan?.jenis === 'PEGAWAI' && tpl(ids[1])?.setelan?.tampilan === 'per-jenis'
  && tpl(ids[2])?.setelan?.jenis === 'BARANG_JASA'
  && tpl(ids[3])?.setelan?.jenis === 'MODAL');
const salinan = salinanKinerjaKelompok(setelanKinerjaKelompok({ tampilan: 'per-jenis', jenis: 'MODAL' }, 2026));
ok('D5 salinan sumber kinerja-kelompok diterima bacaSalinan', bacaSalinan(htmlSalinan(salinan, '<table></table>'))?.sumber === 'kinerja-kelompok');

const rek: RekeningRow[] = [
  { id: 1, program: 'P', kegiatan: 'K', subkegiatan: 'S', uraian_ssk: 'U-a', uraian: 'Uraian a', sumber_anggaran: 'BLUD' },
  { id: 2, program: 'P', kegiatan: 'K', subkegiatan: 'S', uraian_ssk: 'U-b', uraian: 'Uraian b', sumber_anggaran: 'BLUD' },
];
const ssk = [
  { uraian_ssk: 'U-a', uraian: 'Uraian a', kelompok_belanja_id: 1 },
  { uraian_ssk: 'U-b', uraian: 'Uraian b', kelompok_belanja_id: null },
];
const dok = dokRekening(rek, 'BLUD' as SumberSSK, '2026', { sskRows: ssk, kelompokBelanja: master });
ok('D6 dokRekening dengan opsi menambah 2 kolom turunan', dok.kolom.some(k => k.judul === 'Jenis Belanja') && dok.kolom.some(k => k.judul === 'Sub-jenis Belanja') && dok.kolom.length === 9);
ok('D7 nilai turunan terisi sesuai peta', dok.baris[0].sel.includes('Pegawai') && dok.baris[0].sel.includes('Gaji') && dok.baris[1].sel.includes('Belum dikelompokkan'));
ok('D8 tanpa opsi bentuk lama tidak berubah', dokRekening(rek, 'BLUD' as SumberSSK, '2026').kolom.length === 7);
const bulan0 = { jan: 0, feb: 0, mar: 0, apr: 0, mei: 0, jun: 0, jul: 0, agu: 0, sep: 0, okt: 0, nov: 0, des: 0 };
const sskRow = (uraian: string, kelompok_belanja_id: number | null, pagu: number): SskRow => ({
  uraian_ssk: 'U', uraian, program: 'P', kegiatan: 'K', subkegiatan: 'S', kelompok_belanja_id,
  pagu, months: { ...bulan0 }, months_pct: { ...bulan0 }, total: 0, total_pct: 0,
});
const sskDok = [sskRow('Uraian a', 1, 100), sskRow('Uraian b', null, 100), sskRow('Uraian c', 999, 0)];
const dokS = dokSsk(sskDok, 'BLUD' as SumberSSK, '2026', 'MURNI', master);
ok('D9 dokSsk dengan master menambah Jenis & Sub-jenis setelah Uraian',
  dokS.kolom.findIndex(k => k.judul === 'Jenis Belanja') === 3
  && dokS.kolom.findIndex(k => k.judul === 'Sub-jenis Belanja') === 4
  && dokS.kolom.findIndex(k => k.judul === 'Pagu (Rp)') === 5 && dokS.kolom.length === 32);
ok('D10 dokSsk mengisi jenis & sub-jenis dari master; kosong/id hilang = Belum dikelompokkan',
  dokS.baris[0].sel[3] === 'Pegawai' && dokS.baris[0].sel[4] === 'Gaji'
  && dokS.baris[1].sel[3] === 'Belum dikelompokkan' && dokS.baris[1].sel[4] === 'Belum dikelompokkan'
  && dokS.baris[2].sel[3] === 'Belum dikelompokkan');
ok('D11 baris JUMLAH dokSsk tetap sejajar kolom',
  dokS.baris[3].sel[2] === 'JUMLAH' && dokS.baris[3].sel[3] === '' && dokS.baris[3].sel[4] === '' && dokS.baris[3].sel[5] === 200);
ok('D12 dokSsk tanpa master bentuk lama tidak berubah',
  dokSsk(sskDok, 'BLUD' as SumberSSK, '2026').kolom.length === 30
  && !dokSsk(sskDok, 'BLUD' as SumberSSK, '2026').kolom.some(k => k.judul === 'Jenis Belanja'));
const barisPdf = teksBarisPdf(dokSsk(sskDok, 'BLUD' as SumberSSK, '2026', undefined, master)).slice(0, sskDok.length);
ok('D13 teks PDF SSK membawa kolom kelompok', barisPdf.length === 3 && barisPdf[0][3] === 'Pegawai' && barisPdf[0][4] === 'Gaji' && barisPdf[0].length === 32);

console.log('\n── D14. Filter kelompok Rekap & Cetak ────────────────────────');
const opsiKel = opsiKelompokBelanja(master);
ok('D14 opsi kelompok: semua, master urut jenis/urut, belum dikelompokkan',
  JSON.stringify(opsiKel.map(o => o.value)) === JSON.stringify([0, 1, 2, 3, 4, -1])
  && opsiKel[1].label === 'Pegawai — Gaji' && opsiKel.at(-1)?.label === 'Belum dikelompokkan');
ok('D15 saringItemKelompok: id master, belum dikelompokkan, semua',
  saringItemKelompok(items, 1).map(i => i.canonical_id).join() === 'a'
  && saringItemKelompok(items, -1).map(i => i.canonical_id).join() === 'd'
  && saringItemKelompok(items, 0).length === 4);
ok('D16 namaKelompokPilih: null untuk semua, label untuk id & belum',
  namaKelompokPilih(0, master) === null && namaKelompokPilih(3, master) === 'Barang dan Jasa — Jasa'
  && namaKelompokPilih(-1, master) === 'Belum dikelompokkan');
ok('D17 kop Rekap & Detail mencantumkan kelompok terpilih, tanpa filter tetap null',
  kopRekap('Januari', '2026', 'berlaku', 'Pegawai — Gaji').keterangan === 'Kelompok Belanja: Pegawai — Gaji'
  && /Kelompok Belanja: Pegawai — Gaji/.test(kopDetail('GAJI', 1, '2026', 'MURNI', 'Pegawai — Gaji').keterangan ?? '')
  && kopRekap('Januari', '2026', 'berlaku').keterangan === null);


console.log('\n── D18. Salinan LKJIP & tarik ulang ikut filter kelompok ─────');
const sKr = setelanKinerjaRekap({ tahun: 2026, kelompokBelanja: 1, kelompokNama: 'Pegawai — Gaji' }, 2026);
ok('D18 setelan LKJIP Rekap menyimpan filter kelompok; 0/rusak = tanpa filter',
  sKr.kelompokBelanja === 1 && sKr.kelompokNama === 'Pegawai — Gaji'
  && setelanKinerjaRekap({ kelompokBelanja: 0 }, 2026).kelompokBelanja === undefined
  && setelanKinerjaRekap({ kelompokBelanja: 'x' }, 2026).kelompokBelanja === undefined);
const sKd = setelanKinerjaDetail({ tahun: 2026, sumber: 'GAJI', bulan: 2, kelompokBelanja: -1, kelompokNama: 'Belum dikelompokkan' }, 2026);
ok('D19 setelan LKJIP Detail menyimpan filter kelompok', sKd.kelompokBelanja === -1 && sKd.kelompokNama === 'Belum dikelompokkan');
ok('D20 judul salinan LKJIP menyebut kelompok terpilih, tanpa filter tidak',
  salinanKinerjaRekap({ ...sKr, kedalaman: 'ssk' }).judul.includes('Pegawai — Gaji')
  && salinanKinerjaDetail(sKd).judul.includes('Belum dikelompokkan')
  && !salinanKinerjaDetail(setelanKinerjaDetail({ tahun: 2026, sumber: 'GAJI', bulan: 2, versi: 'berlaku' }, 2026)).judul.includes('Kelompok'));

const rrD = (cid: string, ket: string, real: number): RealRow => ({
  bulan: 2, keterangan: ket, program: 'P', kegiatan: 'K', subkegiatan: 'S', uraian_ssk: 'U', ssk_canonical_id: cid,
  pagu_awal: 1_000_000, target_fisik: 0, target_rp: 0, real_fisik: 0, pct_fisik: 0, akum_target_fisik: 0, akum_target_rp: 0,
  akum_real_fisik: 0, akum_pct_fisik: 0, real_keuangan: real, pct_keuangan: 0, akum_keuangan: 0, akum_pct_keuangan: 0,
  deviasi_fisik: 0, deviasi_keuangan: 0,
});
const ambilDetail = async (url: string) => {
  if (url.includes('/ssk/versi-list')) return { ok: true, items: [{ versi_tipe: 'MURNI', versi_seq: 0 }] } as never;
  return { ok: true, rows: [rrD('a', 'Gaji', 100), rrD('d', 'Honor', 200)], itemSsk: items } as never;
};
const tarikKel = await tarikKinerjaDetail(setelanKinerjaDetail({ tahun: 2026, sumber: 'GAJI', bulan: 2, versi: 'berlaku', kelompokBelanja: 1, kelompokNama: 'Pegawai — Gaji' }, 2026), ambilDetail as never);
ok('D21 tarik ulang LKJIP Detail tersaring ke rekening kelompok terpilih, JUMLAH ikut tersaring',
  tarikKel.baris.map(b => b.kunci).join() === 'cid:a,r:jumlah'
  && tarikKel.baris.at(-1)?.sel.realKeu === 100 && tarikKel.ringkas.includes('kelompok Pegawai — Gaji')
  && tarikKel.catatan.some(c => c.includes('Filter kelompok belanja: Pegawai — Gaji')));

const kcSrc = readFileSync('app/(dashboard)/kinerja/kinerja-client.tsx', 'utf8');
const ctSrc = readFileSync('app/(dashboard)/kinerja/_tabs/CetakTab.tsx', 'utf8');
ok('D22 filter Detail memakai itemSsk sumber yang dibuka, bukan item Rekap',
  /setRealisasiSumberItems\(h\.itemSsk\)/.test(kcSrc)
  && /realisasiSumberItems=\{realisasiSumberItems\}/.test(kcSrc)
  && /saringItemKelompok\(realisasiSumberItems, kelompokPilih\)/.test(ctSrc)
  && /cidKelompokDetail\.has\(r\.ssk_canonical_id/.test(ctSrc));
const css = readFileSync('app/globals.css', 'utf8');
const blokCetak = css.slice(css.indexOf('body:has(#cetak-area)'), css.indexOf('.print-page { page-break-after'));
ok('D23 cetak E-Anggaran: shell disembunyikan display, #cetak-area tidak position fixed',
  /display: none !important/.test(blokCetak) && !/position:\s*fixed/.test(blokCetak));
ok('D24 pesan kosong Rekap & Detail tidak tampil saat data masih dimuat',
  /loadingData \? 'Memuat data rekap\.\.\.' : labelKelompok && itemsKelompokBelanja\.length === 0/.test(ctSrc)
  && /labelKelRek && itemsKelompok\.length === 0/.test(ctSrc)
  && /loadingData \? 'Memuat data realisasi\.\.\.' : labelKelompok && realisasiRows\.length > 0/.test(ctSrc));

console.log('\n── E. Pengelompokan massal & dialog bentrok ──────────────────');
const barisBulk = [
  { uraian_ssk: 'Belanja Jasa', uraian: 'Honorarium Narasumber', kelompok_belanja_id: null, pagu: 100 },
  { uraian_ssk: 'Belanja Jasa', uraian: 'Belanja Perjalanan Dinas', kelompok_belanja_id: 3, pagu: 200 },
  { uraian_ssk: 'Belanja Modal', uraian: 'Perjalanan Dinas Dalam Daerah', kelompok_belanja_id: null, pagu: 300 },
];
ok('E1 cocok rekening tanpa peduli huruf besar/kecil', cocokCariKelompok(barisBulk[0], 'HONORARIUM', 'rekening'));
ok('E2 pencarian Uraian SSK', JSON.stringify(indeksCocokKelompok(barisBulk, { cari: 'jasa', mode: 'uraian', hanyaBelum: false })) === '[0,1]');
ok('E3 keduanya = rekening atau uraian SSK', JSON.stringify(indeksCocokKelompok(barisBulk, { cari: 'perjalanan', mode: 'keduanya', hanyaBelum: false })) === '[1,2]');
ok('E4 hanyaBelum menyisihkan baris yang sudah berkelompok',
  JSON.stringify(indeksCocokKelompok(barisBulk, { cari: 'perjalanan', mode: 'rekening', hanyaBelum: true })) === '[2]'
  && JSON.stringify(indeksCocokKelompok(barisBulk, { cari: 'perjalanan', mode: 'rekening', hanyaBelum: false })) === '[1,2]');
ok('E5 kata kunci kosong tidak memilih semua', indeksCocokKelompok(barisBulk, { cari: '  ', mode: 'keduanya', hanyaBelum: false }).length === 0);
ok('E8 batas kata: "gaji" tidak menyasar "Penggajian", tetapi "honor" tetap menyasar "Honorarium"',
  !cocokCariKelompok({ uraian: 'Penggajian Pegawai', uraian_ssk: '' }, 'gaji', 'rekening')
  && cocokCariKelompok({ uraian: 'Gaji Pokok', uraian_ssk: '' }, 'gaji', 'rekening')
  && cocokCariKelompok(barisBulk[0], 'honor', 'rekening'));
ok('E9 beberapa kata: urutan bebas, semua kata wajib ada',
  cocokCariKelompok(barisBulk[2], 'dinas perjalanan', 'rekening') && !cocokCariKelompok(barisBulk[2], 'dinas honor', 'rekening'));
ok('E10 tanda baca & spasi diabaikan: "obat obatan" cocok "Obat-obatan"',
  cocokCariKelompok({ uraian: 'Belanja Obat-obatan', uraian_ssk: '' }, 'obat obatan', 'rekening'));
ok('E11 beberapa kata kunci dipisah koma: salah satu cocok sudah masuk',
  JSON.stringify(indeksCocokKelompok(barisBulk, { cari: 'honor, dinas', mode: 'rekening', hanyaBelum: false })) === '[0,1,2]');
ok('E12 kata kunci 1 huruf diabaikan supaya tidak salah cocok; kata kunci lain tetap jalan',
  indeksCocokKelompok(barisBulk, { cari: 'a', mode: 'rekening', hanyaBelum: false }).length === 0
  && JSON.stringify(indeksCocokKelompok(barisBulk, { cari: 'a, jasa', mode: 'uraian', hanyaBelum: false })) === '[0,1]');
{
  const kembar = [...barisBulk, { uraian_ssk: 'Belanja Modal', uraian: 'Perjalanan Dinas Dalam Daerah', kelompok_belanja_id: 1, pagu: 400 }];
  const r1 = rinciKecocokanKelompok(kembar, { cari: 'perjalanan', mode: 'rekening', hanyaBelum: true });
  ok('E13 "Hanya belum": baris kembar berkelompok lain dilaporkan tertinggal (bisa jadi Campur), yang belum tetap dipilih',
    JSON.stringify(r1.dipilih) === '[2]' && r1.diganti.length === 0 && JSON.stringify(r1.tertinggal) === '[3]', JSON.stringify(r1));
  const r2 = rinciKecocokanKelompok(kembar, { cari: 'perjalanan', mode: 'rekening', hanyaBelum: false });
  ok('E14 tanpa "Hanya belum": baris yang sudah berkelompok lain dilaporkan akan diganti',
    JSON.stringify(r2.dipilih) === '[1,2,3]' && JSON.stringify(r2.diganti) === '[1,3]' && r2.tertinggal.length === 0, JSON.stringify(r2));
}
ok('E15 id kelompok yang sudah tidak ada di master dianggap belum dikelompokkan',
  JSON.stringify(indeksCocokKelompok([{ uraian: 'Gaji Honor', uraian_ssk: '', kelompok_belanja_id: 999 }],
    { cari: 'gaji', mode: 'rekening', hanyaBelum: true, kelompok: master })) === '[0]'
  && indeksCocokKelompok([{ uraian: 'Gaji Honor', uraian_ssk: '', kelompok_belanja_id: 999 }],
    { cari: 'gaji', mode: 'rekening', hanyaBelum: true }).length === 0);
{
  const lebih: KelompokBelanjaRingkas[] = [
    ...master,
    { id: 5, jenis: 'BARANG_JASA', nama: 'Perjalanan Dinas', urut: 2 },
    { id: 6, jenis: 'BARANG_JASA', nama: 'Obat-obatan', urut: 3 },
  ];
  ok('E16 saran sub-jenis dari kata kunci (hanya saran): "perjalanan" → Perjalanan Dinas, "obat obatan" → Obat-obatan',
    saranSubJenisKelompok(lebih, 'perjalanan').map(k => k.nama).join() === 'Perjalanan Dinas'
    && saranSubJenisKelompok(lebih, 'obat obatan').map(k => k.nama).join() === 'Obat-obatan'
    && saranSubJenisKelompok(lebih, '').length === 0);
}
ok('E6 kalimat bentrok kelompok memakai nama sub-jenis',
  kalimatSelBentrokSsk({ kunci: 'c:1', label: 'Rek A', kolom: 'kelompok_belanja_id', milikSaya: 4, tersimpan: 3 },
    n => 'Rp ' + n, id => id === 4 ? 'Tanah' : 'Gaji')
  === '• Rek A — kelompok belanja: Anda Tanah · tersimpan Gaji');
ok('E7 tanpa resolver: kosong disebut Belum dikelompokkan, id disebut #id',
  kalimatSelBentrokSsk({ kunci: 'c:1', label: 'Rek A', kolom: 'kelompok_belanja_id', milikSaya: 0, tersimpan: 3 }, n => 'Rp ' + n)
  === '• Rek A — kelompok belanja: Anda Belum dikelompokkan · tersimpan #3');

console.log(`\n${lulus} lulus, ${gagal.length} gagal`);
if (gagal.length) process.exit(1);
