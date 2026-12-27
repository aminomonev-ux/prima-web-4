#!/usr/bin/env npx tsx
// scripts/test-kinerja-kolom-tabel.mts — preferensi tampil/sembunyi kolom tabel Kinerja.
// Jalankan: npx tsx scripts/test-kinerja-kolom-tabel.mts

import { readFileSync } from 'node:fs';
import {
  bacaKolomTersembunyi, kunciKolomTabel, type KolomTabel,
} from '../lib/kinerja/kolom-tabel';

let lulus = 0;
const gagal: string[] = [];
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`); }
  else { gagal.push(nama); console.error(`  GAGAL ${nama}${ket ? ' — ' + ket : ''}`); }
}
const baca = (p: string) => readFileSync(p, 'utf8');

console.log('\n── A. Kunci & pembacaan preferensi ────────────────────────────');
ok('A1 kunci memuat tabel dan akun (dua user tidak saling menimpa)',
  kunciKolomTabel('rko', 7) === 'kinerja:kolom:rko:7'
  && kunciKolomTabel('rko', 8) !== kunciKolomTabel('rko', 7)
  && kunciKolomTabel('rekening', 7) !== kunciKolomTabel('rko', 7));

const KOLOM: KolomTabel[] = [
  { id: 'no', label: 'No', wajib: true },
  { id: 'uraian', label: 'Uraian', wajib: true },
  { id: 'pagu', label: 'Pagu' },
  { id: 'bulan1', label: 'Jan' },
];
ok('A2 baca daftar sah, buang duplikat', JSON.stringify(bacaKolomTersembunyi('["pagu","bulan1","pagu"]', KOLOM)) === '["pagu","bulan1"]');
ok('A3 kolom wajib tidak bisa disembunyikan dari simpanan lama',
  JSON.stringify(bacaKolomTersembunyi('["no","uraian","pagu"]', KOLOM)) === '["pagu"]');
ok('A4 id asing / bukan teks dibuang', JSON.stringify(bacaKolomTersembunyi('["pagu",123,null,"z"]', KOLOM)) === '["pagu"]');
ok('A5 JSON rusak / bukan larik / kosong → tanpa kolom tersembunyi',
  bacaKolomTersembunyi('{rusak', KOLOM).length === 0
  && bacaKolomTersembunyi('{"a":1}', KOLOM).length === 0
  && bacaKolomTersembunyi(null, KOLOM).length === 0);

console.log('\n── B. Tombol Kolom & penyimpanan ───────────────────────────────');
const komponen = baca('components/kinerja/KolomTabel.tsx');
ok('B1 popover punya tombol Semua & Reset', /Semua\s*<\/button>/.test(komponen) && /Reset\s*<\/button>/.test(komponen));
ok('B2 pilihan disimpan ke localStorage per kunci akun',
  komponen.includes('window.localStorage.getItem(kunci)') && komponen.includes('window.localStorage.setItem(kunci, JSON.stringify(next))')
  && komponen.includes('window.localStorage.removeItem(kunci)'));
ok('B3 kolom wajib dicentang mati + ikon gembok', komponen.includes('disabled={k.wajib}') && komponen.includes('aria-label="Wajib tampil"'));
ok('B4 lencana jumlah kolom tersembunyi tampil saat > 0',
  komponen.includes('kontrol.jumlahTersembunyi > 0') && komponen.includes('aria-label={`${kontrol.jumlahTersembunyi} kolom disembunyikan`}'));
ok('B5 tidak ada tooltip title= bawaan', !/\btitle=/.test(komponen));
ok('B6 posisi popover dihitung ulang saat gulir/resize dan mengikuti visualViewport (keyboard ponsel)',
  komponen.includes('window.visualViewport') && komponen.includes("window.addEventListener('scroll', hitungUlang, true)")
  && komponen.includes("window.addEventListener('resize', hitungUlang)")
  && komponen.includes("vv?.addEventListener('resize', hitungUlang)")
  && komponen.includes('listMax'));

console.log('\n── C. Pemasangan di Rekening, RKO, Realisasi ──────────────────');
const reken = baca('app/(dashboard)/kinerja/_tabs/RekeningTab.tsx');
const rko = baca('app/(dashboard)/kinerja/_tabs/SskTab.tsx');
const real = baca('app/(dashboard)/kinerja/_tabs/RealisasiTab.tsx');
const shell = baca('app/(dashboard)/kinerja/kinerja-client.tsx');
ok('C1 Rekening: setelan per tabel + kolom wajib No/Rekening Belanja/Aksi',
  reken.includes("useKolomTabel('rekening', userId, KOLOM_REKENING)")
  && reken.includes("id: 'no', label: 'No', wajib: true")
  && reken.includes("id: 'rekening', label: 'Rekening Belanja', wajib: true")
  && reken.includes("id: 'aksi', label: 'Aksi', wajib: true")
  && reken.includes('<TombolKolom kontrol={kontrolKolom}'));
ok('C2 RKO: setelan per tabel + bulan tampil berpasangan (Fisik & %)',
  rko.includes("useKolomTabel('rko', userId, KOLOM_RKO)")
  && rko.includes("id: 'no', label: 'No', wajib: true")
  && rko.includes("id: 'rekening', label: 'Rekening Belanja', wajib: true")
  && rko.includes("id: 'aksi', label: 'Aksi', wajib: true")
  && (rko.match(/kontrolKolom\.tampil\(`b\$\{i \+ 1\}`\)/g) ?? []).length >= 4);
ok('C3 Realisasi: setelan per tabel + kolom wajib No/Keterangan/Aksi',
  real.includes("useKolomTabel('realisasi', userId, KOLOM_REALISASI)")
  && real.includes("id: 'no', label: 'No', wajib: true")
  && real.includes("id: 'keterangan', label: 'Keterangan', wajib: true")
  && real.includes("id: 'aksi', label: 'Aksi', wajib: true")
  && real.includes('<TombolKolom kontrol={kontrolKolom}'));
ok('C4 shell mengoper userId ke ketiga tab',
  shell.includes('<RekeningTab\n                  key={activeSumber}\n                  userId={userId}')
  && shell.includes('<SskTab\n                  userId={userId}')
  && shell.includes('<RealisasiTab\n                  userId={userId}'));
ok('C5 unduhan Excel/PDF tetap memakai seluruh baris (tidak ikut kolom tersembunyi)',
  reken.includes('exportRekeningExcel({') && !/exportRekeningExcel\(\{[^}]*kontrolKolom/.test(reken)
  && rko.includes('exportSskExcel({ rows: sskRows') && !/exportSskExcel\(\{[^}]*kontrolKolom/.test(rko)
  && real.includes('exportRealisasiExcel({ rows: rowsExport') && !/exportRealisasiExcel\(\{[^}]*kontrolKolom/.test(real));
ok('C6 colspan baris kosong mengikuti jumlah kolom tampil; judul kelompok mengikuti kolom kiri',
  reken.includes('colSpan={jumlahKolomTampil}')
  && rko.includes('colSpan={kolomTotal}') && rko.includes('const kolomTotal = KOLOM_RKO')
  && rko.includes('colSpan={kolomKiriTampil}') && rko.includes('const kolomKiriTampil =')
  && real.includes('colSpan={jumlahKolomTampil}') && real.includes('colSpan={kolomJudulTampil}')
  && real.includes('const kolomJudulTampil ='));

console.log('\n── D. Pemasangan di Master Rekening & Pendapatan/CRR ─────────');
const master = baca('app/(dashboard)/kinerja/_tabs/MasterTab.tsx');
const pend = baca('app/(dashboard)/kinerja/_tabs/PendapatanCrrTab.tsx');
ok('D1 Master: setelan per tabel + kolom wajib No/nama tipe/Aksi',
  master.includes("useKolomTabel('master', userId, kolomMaster)")
  && master.includes("id: 'no', label: 'No', wajib: true")
  && master.includes("id: 'nama', label: activeTipeInfo.label, wajib: true")
  && master.includes("id: 'aksi', label: 'Aksi', wajib: true")
  && master.includes('<TombolKolom kontrol={kontrolKolom} kolom={kolomMaster}'));
ok('D2 Master: kolom Program/Kegiatan/Sub/Indikator dijaga di header & sel + colspan baris kosong dinamis',
  ['program', 'kegiatan', 'subkegiatan', 'indikator'].every(id => master.includes(`kontrolKolom.tampil('${id}')`))
  && (master.match(/kontrolKolom\.tampil\(/g) ?? []).length >= 8
  && master.includes('colSpan={jumlahKolomTampil}') && master.includes('const jumlahKolomTampil = kolomMaster'));
ok('D3 Pendapatan: setelan tabel sendiri (pendapatan) + wajib No/Bulan',
  pend.includes("useKolomTabel('pendapatan', userId, kolomPendapatan)")
  && pend.includes("id: 'no', label: 'No', wajib: true")
  && pend.includes("id: 'bulan', label: 'Bulan', wajib: true")
  && pend.includes('<TombolKolom kontrol={kontrolPend} kolom={kolomPendapatan}')
  && pend.includes("kontrolPend.tampil('target_perubahan')")
  && (pend.match(/kontrolPend\.tampil\(/g) ?? []).length >= 8);
ok('D4 CRR: setelan tabel sendiri (crr) + wajib No/Bulan/Aksi, kolom lain bisa disembunyikan',
  pend.includes("useKolomTabel('crr', userId, KOLOM_CRR)")
  && pend.includes('<TombolKolom kontrol={kontrolCrr} kolom={kolomCrrTampil}')
  && pend.includes("canEdit ? KOLOM_CRR : KOLOM_CRR.filter(k => k.id !== 'aksi')")
  && pend.includes("id: 'aksi', label: 'Aksi', wajib: true")
  && ['pendapatan', 'belanja_blud', 'belanja_daerah', 'pendapatan_sd', 'belanja_blud_sd', 'belanja_daerah_sd', 'crr_parsial', 'crr_total']
    .every(id => pend.includes(`kontrolCrr.tampil('${id}')`))
  && (pend.match(/kontrolCrr\.tampil\(/g) ?? []).length >= 16);
ok('D5 shell mengoper userId ke MasterTab & PendapatanCrrTab',
  shell.includes('<MasterTab\n                  userId={userId}')
  && shell.includes('<PendapatanCrrTab userId={userId}'));
ok('D6 unduhan Master/Pendapatan/CRR tidak ikut kolom tersembunyi',
  master.includes('exportMasterExcel({ opts: masterOpts, tahun })')
  && pend.includes('exportPendapatanExcel({ rows: pendapatanRows, tahun })')
  && pend.includes('exportCrrExcel({ rows: crrRows, tahun })')
  && !/export(Master|Pendapatan|Crr)Excel\(\{[^}]*kontrol/.test(master + pend));
ok('D7 CRR: auto-isi Belanja BLUD/Daerah ada di kolom Aksi, tetap ada saat kolom Belanja Daerah disembunyikan',
  (() => {
    const daerahMulai = pend.indexOf("{kontrolCrr.tampil('belanja_daerah') && (");
    const daerahSelesai = pend.indexOf("{kontrolCrr.tampil('pendapatan_sd')", daerahMulai);
    const daerahBlok = daerahMulai >= 0 && daerahSelesai > daerahMulai ? pend.slice(daerahMulai, daerahSelesai) : '';
    const aksiMulai = pend.indexOf("{canEdit && kontrolCrr.tampil('aksi') && (");
    const aksiSelesai = aksiMulai >= 0 ? pend.indexOf('</tr>', aksiMulai) : -1;
    const aksiBlok = aksiMulai >= 0 && aksiSelesai > aksiMulai ? pend.slice(aksiMulai, aksiSelesai) : '';
    return !!daerahBlok && !daerahBlok.includes('autoFillBelanja(idx)')
      && !!aksiBlok && aksiBlok.includes('autoFillBelanja(idx)')
      && pend.includes("kontrolCrr.tampil('aksi')");
  })());
ok('D8 CRR ponsel: tabel bergulir horizontal (minWidth max-content), kolom Aksi sticky kanan berkelas kinerja-th-aksi',
  (() => {
    const crr = pend.slice(pend.indexOf('Section 2 — CRR'));
    return crr.includes("minWidth:'max-content'")
      && !crr.includes("tableLayout:'fixed'")
      && /className="kinerja-th-aksi"[\s\S]{0,220}position:'sticky', right:0/.test(crr);
  })());

console.log(`\n${lulus} lulus, ${gagal.length} gagal`);
if (gagal.length) process.exit(1);
