#!/usr/bin/env npx tsx
// scripts/test-kinerja-indikator-renaksi.mts — Tahap 5: penanda indikator Renaksi di E-Anggaran
// dan sumber kedua LKJIP per indikator (konsep LKJIP §10).
// Jalankan: npx tsx scripts/test-kinerja-indikator-renaksi.mts
import {
  indikatorUntukJalur, idIndikatorTunggal, labelIndikator, penandaUntukUraianSsk,
  kunciIndikatorRenaksi, type IndikatorRenaksi, type MasterSskRingkas,
} from '../lib/kinerja/indikator-renaksi';
import { bangunBadan, kunciCocokBaris, type HasilTarik } from '../lib/lkjip/tautan';
import { setelanKinerjaRekap, tarikKinerjaRekap, salinanKinerjaRekap, KOLOM_KINERJA_INDIKATOR } from '../lib/lkjip/sumber/kinerja-rekap';
import { DAFTAR_SUMBER } from '../lib/lkjip/sumber';
import type { RealRow } from '../app/(dashboard)/kinerja/_types';

let lulus = 0;
const gagal: string[] = [];
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`); }
  else { gagal.push(nama); console.log(`FAIL  ${nama}${ket ? ' — ' + ket : ''}`); }
}

const IND: IndikatorRenaksi[] = [
  { id: 10, level: 'program', program: 'PROGRAM X ***', kegiatan: null, sub_kegiatan: null, indikator: 'Indikator Program X' },
  { id: 11, level: 'kegiatan', program: 'PROGRAM X', kegiatan: 'Kegiatan A', sub_kegiatan: null, indikator: 'Indikator Kegiatan A' },
  { id: 12, level: 'sub-kegiatan', program: 'PROGRAM X', kegiatan: 'Kegiatan A', sub_kegiatan: 'Sub A **', indikator: 'Indikator Sub A' },
  { id: 20, level: 'program', program: 'PROGRAM Y', kegiatan: null, sub_kegiatan: null, indikator: 'Indikator Program Y' },
];

console.log('A. Aturan murni penanda');
const jalurA = indikatorUntukJalur(IND, { program: 'PROGRAM X', kegiatan: 'Kegiatan A', subkegiatan: 'Sub A' });
ok('A1 daftar indikator mengikuti jalur program/kegiatan/sub kegiatan (bintang diabaikan)',
  jalurA.map(x => x.id).join() === '10,11,12', jalurA.map(x => x.id).join());
ok('A2 jalur lengkap tanpa indikator / program lain tidak bocor',
  indikatorUntukJalur(IND, { program: 'PROGRAM X', kegiatan: 'Kegiatan A', subkegiatan: 'Sub B' }).map(x => x.id).join() === '10,11'
  && indikatorUntukJalur(IND, { program: 'PROGRAM Y' }).map(x => x.id).join() === '20');
const satu: IndikatorRenaksi[] = [{ id: 20, level: 'program', program: 'PROGRAM Y', kegiatan: null, sub_kegiatan: null, indikator: 'Satu' }];
ok('A3 satu indikator → otomatis; beberapa indikator → null (tidak menebak)',
  idIndikatorTunggal(satu) === 20 && idIndikatorTunggal(jalurA) === null && idIndikatorTunggal([]) === null);
const ssk: MasterSskRingkas[] = [
  { id: 1, nama: 'Uraian SSK A', program_ref: 'PROGRAM X', kegiatan_ref: 'Kegiatan A', subkegiatan_ref: 'Sub A', renaksi_indikator_id: 12 },
  { id: 2, nama: 'Uraian SSK B', program_ref: 'PROGRAM X', kegiatan_ref: 'Kegiatan A', subkegiatan_ref: 'Sub A', renaksi_indikator_id: null },
];
const pA = penandaUntukUraianSsk(ssk, IND, { program: 'PROGRAM X', kegiatan: 'Kegiatan A', subkegiatan: 'Sub A', uraian_ssk: 'Uraian SSK A' });
ok('A4 penanda Rekening diturunkan dari baris Master uraian_ssk yang jalurnya cocok',
  pA.master?.id === 1 && pA.id === 12 && pA.label === 'Indikator Sub A');
ok('A5 tidak bertanda → —; id hilang → "Indikator tidak ditemukan"',
  penandaUntukUraianSsk(ssk, IND, { program: 'PROGRAM X', kegiatan: 'Kegiatan A', subkegiatan: 'Sub A', uraian_ssk: 'Uraian SSK B' }).label === '—'
  && labelIndikator(999, IND) === 'Indikator tidak ditemukan');
ok('A6 kunci baris indikator = ra:<id>', kunciIndikatorRenaksi(12) === 'ra:12');

console.log('B. Pencocokan sumber kedua lewat id indikator');
const barisRenaksi = { kunci: 'ra:12', label: 'Indikator Sub A', sel: { indikator: 'Indikator Sub A' } };
const barisAnggaran = {
  kunci: 'ra:12', label: 'Indikator Sub A',
  sel: { label: 'Indikator Sub A', pagu: 1000, realKeu: 250, pctKeu: 25 },
};
ok('B1 kunciCocokBaris mode indikator memakai kunci baris (ra:id), bukan nama',
  kunciCocokBaris(barisRenaksi, { jenis: 'indikator' }, 'kunci1') === 'ra:12'
  && kunciCocokBaris(barisAnggaran, { jenis: 'indikator' }, 'kunci2') === 'ra:12');
const hasil1: HasilTarik = {
  kolom: [{ kunci: 'indikator', label: 'Indikator', jenis: 'teks' }],
  baris: [barisRenaksi, { kunci: 'ra:99', label: 'Tanpa anggaran', sel: { indikator: 'Tanpa anggaran' } }],
  catatan: [], ringkas: 'uji',
};
const hasil2: HasilTarik = {
  kolom: KOLOM_KINERJA_INDIKATOR,
  baris: [barisAnggaran],
  catatan: [], ringkas: 'uji',
};
const bd = bangunBadan(hasil1, {
  kolom: [{ isi: { jenis: 'sumber', kunci: 'indikator' } }, { isi: { jenis: 'sumber2', kunci: 'pagu' } }],
  sembunyi: [], tebalInduk: true,
}, { hasil: hasil2, cocok: { jenis: 'indikator' } });
ok('B2 baris indikator Renaksi yang cocok mengambil pagu; yang tidak bertanda tetap —',
  String(bd.rows[0][1].v) === '1000' && (bd.rows[1][1].v ?? '—') === '—', JSON.stringify(bd.rows));

console.log('C. Sumber kinerja-rekap kelompok indikator');
ok('C1 setelan kelompok bawaan hierarki; nilai indikator dipertahankan',
  setelanKinerjaRekap({ tahun: 2026 }, 2026).kelompok === 'hierarki'
  && setelanKinerjaRekap({ tahun: 2026, kelompok: 'indikator' }, 2026).kelompok === 'indikator');
const item = {
  canonical_id: 'c1', program: 'PROGRAM X', kegiatan: 'Kegiatan A', subkegiatan: 'Sub A',
  uraian_ssk: 'Uraian SSK A', uraian: 'Rekening 1', pagu: 1000, months: null,
};
const real = {
  bulan: 1, keterangan: 'Rekening 1', program: 'PROGRAM X', kegiatan: 'Kegiatan A', subkegiatan: 'Sub A',
  uraian_ssk: 'Uraian SSK A', ssk_canonical_id: 'c1', real_keuangan: 250, real_fisik: 0,
} as unknown as RealRow;
const ambil = async (url: string) => {
  if (url.includes('/api/kinerja/sumber')) return { ok: true as const, sumber: [{ kode: 'GAJI', aktif: true }] };
  if (url.includes('/api/kinerja/realisasi?')) {
    const sumber = new URL('http://x' + url).searchParams.get('sumber');
    return { ok: true as const, rows: sumber === 'GAJI' ? [real] : [], itemSsk: sumber === 'GAJI' ? [item] : [], versi: { tipe: 'MURNI', seq: 0 } };
  }
  if (url.includes('/api/kinerja/master/indikator-renaksi')) return { ok: true as const, rows: IND };
  if (url.includes('/api/kinerja/master?') && url.includes('tipe=uraian_ssk')) {
    return { ok: true as const, rows: [{ id: 1, nama: 'Uraian SSK A', program_ref: 'PROGRAM X', kegiatan_ref: 'Kegiatan A', subkegiatan_ref: 'Sub A', renaksi_indikator_id: 12 }] };
  }
  return { ok: true as const, rows: [] };
};
const h = await tarikKinerjaRekap(setelanKinerjaRekap({ tahun: 2026, kelompok: 'indikator' }, 2026), ambil);
ok('C2 baris per indikator Renaksi bertanda: pagu 1000, realisasi 250, 25%',
  h.baris.length === 1 && h.baris[0].kunci === 'ra:12' && h.baris[0].label === 'Indikator Sub A'
  && h.baris[0].sel.pagu === 1000 && h.baris[0].sel.realKeu === 250 && h.baris[0].sel.pctKeu === 25,
  JSON.stringify(h.baris));
ok('C3 indikator tanpa anggaran bertanda tidak dibuatkan baris nol; catatan menjelaskan',
  !h.baris.some(b => b.kunci === 'ra:10' || b.kunci === 'ra:11')
  && h.catatan.some(c => c.includes('bertanda indikator')));
ok('C4 baris sumber membawa sisa, dan katalog mengikuti kelompok setelan',
  h.baris[0].sel.sisa === 750
  && DAFTAR_SUMBER['kinerja-rekap'].kolom({ kelompok: 'indikator' }).some(k => k.kunci === 'sisa')
  && salinanKinerjaRekap({ tahun: 2026, sdBulan: 12, versi: 'berlaku', kedalaman: 'ssk', kelompok: 'indikator' }).kolom.includes('sisa'));

console.log(`\n${lulus} lulus, ${gagal.length} gagal`);
if (gagal.length) { console.error(gagal.join('\n')); process.exit(1); }
