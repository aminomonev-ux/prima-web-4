#!/usr/bin/env npx tsx
// scripts/test-input-nominal-tempel.mts — tempelan nominal berformat Rupiah/desimal di InputNominal.
// Jalankan: npx tsx scripts/test-input-nominal-tempel.mts

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { formatNominal, parseNominal } from '../components/ui/input-nominal';
import { angkaPolosDariTempelan } from '../lib/shared/angka-tempel';

let lulus = 0;
const gagal: string[] = [];
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`); }
  else { gagal.push(nama); console.error(`  GAGAL ${nama}${ket ? ' — ' + ket : ''}`); }
}
const baca = (p: string) => readFileSync(p, 'utf8');
const normal = (p: string) => p.replace(/\\/g, '/');

console.log('\n── A. parseNominal: desimal & format Rupiah tidak 100x lipat ──');
ok('A1 1.680.026.000,00 → 1680026000 (bukan 168002600000)', parseNominal('1.680.026.000,00') === 1_680_026_000, String(parseNominal('1.680.026.000,00')));
ok('A2 variasi Rupiah/tanpa desimal/gaya Inggris terbaca sama',
  parseNominal('Rp 1.680.026.000,00') === 1_680_026_000
  && parseNominal('Rp. 1.680.026.000') === 1_680_026_000
  && parseNominal('1.680.026.000') === 1_680_026_000
  && parseNominal('1,680,026,000.00') === 1_680_026_000
  && parseNominal('1680026000,00') === 1_680_026_000);
ok('A3 desimal kecil: 1.680,00 = 1680 (bukan 168000); pembulatan 1.680,50 = 1681',
  parseNominal('1.680,00') === 1_680
  && parseNominal('1.680,50') === 1_681
  && parseNominal('1.680,49') === 1_680);
ok('A4 kosong/teks/negatif: nominal tetap angka tak negatif',
  parseNominal('') === 0 && parseNominal('abc') === 0 && parseNominal('0,00') === 0
  && parseNominal('-1.680') === 1_680);
ok('A5 formatNominal membaca string berdesimal dengan benar',
  formatNominal('1.680.026.000,00') === '1.680.026.000'
  && formatNominal(1_680_026_000) === '1.680.026.000'
  && formatNominal(0) === '');
ok('A6 angkaPolosDariTempelan mempertahankan pecahan untuk input desimal (volume)',
  angkaPolosDariTempelan('1.680.026.000,00') === '1680026000.00'
  && angkaPolosDariTempelan('Rp 1.680,50') === '1680.50'
  && angkaPolosDariTempelan('1,680.5') === '1680.5');
ok('A7 baris baru di ujung diabaikan; sel ganda tetap ditolak',
  angkaPolosDariTempelan('1.680.026.000,00\n') === '1680026000.00'
  && parseNominal('1.680.026.000,00\n') === 1_680_026_000
  && angkaPolosDariTempelan('1.680\n2.000') === null
  && angkaPolosDariTempelan('1.680\t2.000') === null);

console.log('\n── B. InputNominal: jalur tempel & ketik ───────────────────────');
const nominal = baca('components/ui/input-nominal.tsx');
ok('B1 InputNominal memakai parser tempelan bersama',
  nominal.includes("from '@/lib/shared/angka-tempel'") && nominal.includes('angkaPolosDariTempelan'));
ok('B2 ada onPaste + preventDefault; tempelan tidak jatuh ke pembuang titik lama',
  nominal.includes('function handlePaste') && nominal.includes('onPaste={handlePaste}')
  && nominal.includes("e.clipboardData.getData('text')") && nominal.includes('e.preventDefault()'));
ok('B3 onChange melindungi tempelan ber-koma/Rp sebelum jalur buang non-digit',
  /const mentah = e\.target\.value;[\s\S]{0,180}mentah\.includes\(','\)[\s\S]{0,120}terapkanTempelan\(mentah\)/.test(nominal)
  && nominal.includes('/rp/i.test(mentah)'));
ok('B4 readOnly/disabled tidak memicu perubahan lewat tempel',
  /if \(disabled \|\| readOnly\) return;/.test(nominal));

console.log('\n── C. Pemakai InputNominal di tabel & modul lain ───────────────');
const semuaFile: string[] = [];
function jelajah(dir: string) {
  for (const nama of readdirSync(dir)) {
    const p = join(dir, nama);
    if (statSync(p).isDirectory()) jelajah(p);
    else if (p.endsWith('.tsx') || p.endsWith('.ts')) semuaFile.push(normal(p));
  }
}
jelajah('app/(dashboard)');
jelajah('components');
const pemakai = semuaFile.filter(p => baca(p).includes("from '@/components/ui/input-nominal'"));
ok('C1 setiap importer InputNominal benar-benar merender <InputNominal', pemakai.length >= 15
  && pemakai.every(p => /<InputNominal[\s>]/.test(baca(p))), `${pemakai.length} file`);
const wajibAda = [
  'app/(dashboard)/kinerja/_tabs/RekeningTab.tsx',
  'app/(dashboard)/kinerja/_tabs/SskTab.tsx',
  'app/(dashboard)/kinerja/_tabs/RealisasiTab.tsx',
  'app/(dashboard)/kinerja/_tabs/PendapatanCrrTab.tsx',
  'app/(dashboard)/blud/dpa/dpa-client.tsx',
  'app/(dashboard)/blud/pergeseran/pergeseran-client.tsx',
  'components/blud/PratinjauSerapanModal.tsx',
  'components/blud/CatatanPerpindahanModal.tsx',
  'app/(dashboard)/usulan-kebutuhan/_panels/SetPaguPanel.tsx',
  'app/(dashboard)/usulan-kebutuhan/_panels/BuatPanel.tsx',
  'app/(dashboard)/usulan-kebutuhan/_modals/TelaahModal.tsx',
  'app/(dashboard)/usulan-kebutuhan/_modals/PutusanModal.tsx',
  'app/(dashboard)/usulan-kebutuhan/_modals/DetailModal.tsx',
  'app/(dashboard)/usulan-kebutuhan/_modals/BidangReviewModal.tsx',
  'app/(dashboard)/buku-besar-aset/penawaran/penawaran-client.tsx',
  'app/(dashboard)/buku-besar-aset/_components/KartuPagu.tsx',
  'app/(dashboard)/buku-besar-aset/_components/ModalItem.tsx',
  'app/(dashboard)/buku-besar-aset/_components/ModalPesan.tsx',
  'app/(dashboard)/rencana-aksi/_components/PaguSumberEditor.tsx',
];
ok('C2 daftar pemakai mencakup Rekening, RKO, Realisasi, Pendapatan/CRR, BLUD, Usulan, BBA, Renaksi',
  wajibAda.every(p => pemakai.includes(p)), wajibAda.filter(p => !pemakai.includes(p)).join(', '));

const reken = baca('app/(dashboard)/kinerja/_tabs/RekeningTab.tsx');
const rko = baca('app/(dashboard)/kinerja/_tabs/SskTab.tsx');
const real = baca('app/(dashboard)/kinerja/_tabs/RealisasiTab.tsx');
const pend = baca('app/(dashboard)/kinerja/_tabs/PendapatanCrrTab.tsx');
ok('C3 Rekening: Harga Satuan & Jumlah memakai InputNominal',
  reken.includes('<InputNominal value={angkaInput(rekForm.harga_satuan) ?? 0}')
  && reken.includes('<InputNominal value={rekForm.jumlah_manual ? (angkaInput(rekForm.jumlah) ?? 0) : jumlahHitung}'));
ok('C4 RKO: Harga Satuan, Jumlah manual, dan 12 bulan memakai InputNominal',
  rko.includes('<InputNominal value={row.harga_satuan ?? 0}')
  && rko.includes('<InputNominal value={row.pagu}')
  && rko.includes('<InputNominal value={row.months[m]||0}'));
ok('C5 Realisasi: Real Fisik & Real Keuangan memakai InputNominal',
  real.includes("<InputNominal value={row.real_fisik||0} onChange={v => updateRealInput(idx,'real_fisik',v)}")
  && real.includes("<InputNominal value={row.real_keuangan||0} onChange={v => updateRealInput(idx,'real_keuangan',v)}"));
ok('C6 Pendapatan/CRR: semua nominal memakai InputNominal',
  ['<InputNominal value={row.target} onChange={v => updatePendField(idx,\'target\', v)}',
    '<InputNominal value={row.target_perubahan ?? 0}',
    "<InputNominal value={row.realisasi} onChange={v => updatePendField(idx,'realisasi', v)}",
    "<InputNominal value={row.belanja_blud} onChange={v => updateCrrInput(idx,'belanja_blud', v)}",
    "<InputNominal value={row.belanja_daerah} onChange={v => updateCrrInput(idx,'belanja_daerah', v)}",
    '<InputNominal value={totalSebar} onChange={setTotalSebar}'].every(s => pend.includes(s)));

console.log(`\n${lulus} lulus, ${gagal.length} gagal`);
if (gagal.length) process.exit(1);
