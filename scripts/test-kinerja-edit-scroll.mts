// scripts/test-kinerja-edit-scroll.mts — regresi tombol Edit/Ubah E-Anggaran (2026-12-26).
//
// Komponen 'use client' tidak bisa dijalankan dari Node, jadi perilaku scroll/modal
// diperiksa dari sumber (komentar dibuang dulu, kutipan utuh sesuai L82c) ditambah
// uji murni untuk saringan Cari Rekening.
//
//   npx tsx scripts/test-kinerja-edit-scroll.mts

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MASTER_TIPE_LIST } from '../app/(dashboard)/kinerja/_utils';
import { saringBagianRekening, cocokCariRekening } from '../lib/kinerja/angka-rekening';

const AKAR = fileURLToPath(new URL('..', import.meta.url));
const baca = (p: string) => readFileSync(join(AKAR, p), 'utf8').replace(/\r\n/g, '\n');
const kode = (p: string) => baca(p).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');

let lulus = 0;
const gagal: string[] = [];
function cek(nama: string, syarat: boolean, rincian = '') {
  if (syarat) lulus++;
  else gagal.push(rincian ? `${nama} — ${rincian}` : nama);
}

function badan(src: string, penanda: string): string {
  const i = src.indexOf(penanda);
  if (i < 0) return '';
  const buka = src.indexOf('{', i + penanda.length);
  let dalam = 0;
  for (let j = buka; j >= 0 && j < src.length; j++) {
    if (src[j] === '{') dalam++;
    else if (src[j] === '}' && --dalam === 0) return src.slice(buka, j + 1);
  }
  return '';
}

function urut(teks: string, ...potongan: string[]): boolean {
  let posisi = -1;
  for (const p of potongan) {
    posisi = teks.indexOf(p, posisi + 1);
    if (posisi < 0) return false;
  }
  return true;
}

const SCROLL = "scrollIntoView({ behavior: 'smooth', block: 'start' })";

// ── A. Master: 5 tipe memakai Edit yang sama, semuanya menggulir ke form ──────
{
  const m = kode('app/(dashboard)/kinerja/_tabs/MasterTab.tsx');
  cek('A1 lima tipe Master lengkap',
    MASTER_TIPE_LIST.map(t => t.tipe).join(',') === 'program,kegiatan,subkegiatan,uraian_ssk,sumber_anggaran');
  cek('A2 semua tipe dirender dari daftar yang sama',
    m.includes('MASTER_TIPE_LIST.map(t =>') && m.includes('Edit ${activeTipeInfo.label}'));
  cek('A3 tombol Edit Master memanggil editMaster',
    m.includes('onClick={() => editMaster(r)}') && m.includes('<Pencil size={12} /> Edit'));
  const edit = badan(m, 'function editMaster(');
  cek('A4 editMaster menggulir ke form sebelum mengisi state',
    urut(edit, 'formMasterRef.current?.' + SCROLL, 'setMasterInput(row.nama)', 'setMasterEditId(row.id)'));
  cek('A5 form Master terpasang ref formMasterRef', m.includes('ref={formMasterRef}'));
}

// ── B. Kelompok Belanja: Edit menggulir ke form ────────────────────────────────
{
  const k = kode('app/(dashboard)/kinerja/_tabs/KelompokBelanjaPanel.tsx');
  const tombol = k.slice(k.indexOf('<Pencil size={12} /> Edit') - 900, k.indexOf('<Pencil size={12} /> Edit'));
  cek('B1 Edit Kelompok Belanja menggulir ke form sebelum setEditId',
    urut(tombol, 'formRef.current?.' + SCROLL, 'setEditId(r.id)', 'setNama(r.nama)'));
  cek('B2 form Kelompok Belanja terpasang ref formRef', k.includes('ref={formRef}'));
}

// ── C. Rekening: Edit baris, form kelompok, dan Ubah indikator ─────────────────
{
  const r = kode('app/(dashboard)/kinerja/_tabs/RekeningTab.tsx');

  cek('C1 tombol Edit baris Rekening memanggil editRekRow',
    r.includes('onClick={() => editRekRow(i)}') && r.includes('<Pencil size={11} /> Edit'));
  const editRek = badan(r, 'function editRekRow(');
  cek('C2 editRekRow menggulir ke form sebelum mengisi form & mode edit',
    urut(editRek, 'formRekRef.current?.' + SCROLL, 'setRekForm(formDariRekening(rekeningRows[idx]))', 'setRekEditIdx(idx)'));
  cek('C3 form Rekening terpasang ref formRekRef', r.includes('ref={formRekRef}'));

  const bukaKel = badan(r, 'function bukaFormKelompok(');
  cek('C4 bukaFormKelompok menggulir ke formJudul Kelompok',
    bukaKel.includes('setKelEdit(next)')
    && bukaKel.includes('requestAnimationFrame(() => formKelRef.current?.' + SCROLL + ')'));
  cek('C5 form kelompok terpasang ref formKelRef', r.includes('ref={formKelRef}'));
  cek('C6 pilihBagian memakai bukaFormKelompok',
    badan(r, 'function pilihBagian(').includes('bukaFormKelompok(k ?'));
  cek('C7 tombol Kelompok membuka form baru lewat bukaKelompokBaru',
    r.includes('onClick={() => { void bukaKelompokBaru(); }}')
    && badan(r, 'function bukaKelompokBaru(').includes('bukaFormKelompok({ id: 0'));

  // Ubah indikator: modal terbuka, fokus awal, Esc, Tab terkunci, latar tidak bergulir.
  cek('C8 tombol Ubah indikator memanggil bukaUbahIndikator',
    r.includes('onClick={e => bukaUbahIndikator(penanda.master!, e.currentTarget)}') && />\s*Ubah\s*<\/button>/.test(r));
  cek('C9 bukaUbahIndikator mengisi state modal & pilihan indikator',
    urut(badan(r, 'function bukaUbahIndikator('), 'setUbahInd(m)', 'setIndikatorPilih('));
  cek('C10 modal Ubah indikator ber-peran dialog dan terpasang ref fokus',
    r.includes('role="dialog" aria-modal="true"') && r.includes('ref={modalIndRef}') && r.includes('ref={selectIndRef}'));
  cek('C11 modal mengunci gulir latar dan memulihkannya',
    r.includes("document.body.style.overflow = 'hidden'")
    && r.includes('document.body.style.overflow = overflowSebelum')
    && r.includes('const pemicu = pemicuUbahRef.current;')
    && r.includes('if (pemicu?.isConnected) pemicu.focus()'));
  cek('C12 modal memfokuskan select saat dibuka',
    urut(r, 'if (!ubahInd) return;', 'selectIndRef.current?.focus()'));
  cek('C13 Escape menutup modal kecuali sedang menyimpan',
    r.includes("if (e.key !== 'Escape' || simpanInd) return;") && r.includes('setUbahInd(null);'));
  cek('C14 Tab & Shift+Tab terkunci di dalam modal',
    urut(r, "if (e.key !== 'Tab') return;", 'modalIndRef.current?.querySelectorAll<HTMLElement>(',
      'e.shiftKey && (aktif === pertama || diLuar)', 'e.preventDefault(); terakhir.focus()',
      '!e.shiftKey && (aktif === terakhir || diLuar)', 'e.preventDefault(); pertama.focus()'));
}

// ── D. Cari Rekening: tabel utama ikut tersaring ───────────────────────────────
{
  const baris = [
    { uraian: 'Uang Harian Perjalanan Dinas', uraian_ssk: 'Perjalanan Dinas', program: 'Penunjang', kegiatan: 'Keuangan', subkegiatan: 'Gaji' },
    { uraian: 'Belanja Alat Tulis', uraian_ssk: 'Administrasi', program: 'Penunjang', kegiatan: 'Umum', subkegiatan: 'Kantor' },
  ];
  const bagian = [
    { id: 1, nama: 'Dukungan Perjalanan', anak: [baris[0]] },
    { id: 2, nama: 'Belanja Kantor', anak: [baris[1]] },
  ];
  cek('D1 cocokCariRekening: kosong = cocok', cocokCariRekening(baris[0], '   '));
  cek('D2 cocokCariRekening: uraian tidak peka huruf besar', cocokCariRekening(baris[0], 'uang harian'));
  cek('D3 cocokCariRekening: mencari di uraian_ssk, program, kegiatan, subkegiatan',
    cocokCariRekening(baris[1], 'administrasi') && cocokCariRekening(baris[1], 'umum')
    && cocokCariRekening(baris[1], 'kantor') && cocokCariRekening(baris[1], 'penunjang'));
  cek('D4 cocokCariRekening: tidak cocok = false', !cocokCariRekening(baris[0], 'alat tulis'));
  cek('D5 query kosong mengembalikan semua kelompok', saringBagianRekening(bagian, '  ').length === 2);
  cek('D6 query rekening menyaring anak kelompok lain',
    saringBagianRekening(bagian, 'alat tulis').map(b => b.id).join(',') === '2'
    && saringBagianRekening(bagian, 'alat tulis')[0].anak.length === 1);
  cek('D7 query nama kelompok menampilkan semua anaknya',
    saringBagianRekening(bagian, 'dukungan')[0].anak.length === 1);
  cek('D8 query tak cocok = daftar kosong', saringBagianRekening(bagian, 'tidak ada').length === 0);

  const r = kode('app/(dashboard)/kinerja/_tabs/RekeningTab.tsx');
  cek('D9 panel kiri memakai hasil saringan', r.includes('tampilBagian.map(b =>'));
  cek('D10 tabel utama memakai bagianAktifTampil', r.includes('if (!bagianAktifTampil) return [];'))
  cek('D11 tabel tidak lagi memakai bagianAktif.anak tanpa saringan',
    !r.includes('return bagianAktif.anak'));
}

// ── E. Penjaga isian lokal saat pindah kelompok/sumber ────────────────────────
{
  const r = kode('app/(dashboard)/kinerja/_tabs/RekeningTab.tsx');
  const shell = kode('app/(dashboard)/kinerja/kinerja-client.tsx');
  cek('E1 rekFormDirty membandingkan form edit dengan baris asli',
    badan(r, 'const rekFormDirty = useMemo(').includes('formDariRekening(asli)'));
  cek('E2 rekFormDirty mendeteksi isian baru', r.includes("rekForm.uraian, rekForm.sumber_anggaran, rekForm.volume, rekForm.satuan, rekForm.harga_satuan, rekForm.jumlah"));
  cek('E3 kelEditDirty mendeteksi judul kelompok berubah',
    badan(r, 'const kelEditDirty = useMemo(').includes('asli.nama !== kelEdit.nama'));
  cek('E4 laporan lokal dikirim ke penjaga shell',
    r.includes('onBelumTersimpan?.(laporanLokal)') && shell.includes('const laporRekening = useCallback(')
    && shell.includes('onBelumTersimpan={laporRekening}'));
  cek('E5 laporan dibersihkan saat RekeningTab dilepas',
    r.includes("onBelumTersimpan?.(null)"));
  const pilih = badan(r, 'function pilihBagian(');
  cek('E6 pindah kelompok bertanya dulu sebelum mengganti form',
    urut(pilih, 'konfirmasiBuangIsian(laporanLokal', 'arahkanKeKelompok(', 'bukaFormKelompok('));
  cek('E7 konfirmasi memakai confirmDialog, bukan window.confirm',
    badan(r, 'function konfirmasiBuangIsian(').includes('return confirmDialog({')
    && !r.includes('window.confirm'));
  cek('E8 kelompok baru juga bertanya bila judul kelompok berubah',
    urut(badan(r, 'function bukaKelompokBaru('), 'konfirmasiBuangIsian(pesan', 'bukaFormKelompok({ id: 0'));
  const buang = pilih.slice(pilih.indexOf('if (buangForm)'));
  cek('E9 buang isian lewat pilihBagian membatalkan mode edit juga',
    buang !== '' && urut(buang, 'setRekEditIdx(null)', 'setRekForm(emptyRekForm())'));
}

// ── F. Tata letak ponsel Rekening ──────────────────────────────────────────────
{
  const r = kode('app/(dashboard)/kinerja/_tabs/RekeningTab.tsx');
  cek('F1 grid Rekening punya kelas responsif', r.includes('className="rek-layout"'));
  cek('F2 layar <=900px menumpuk panel kiri di atas form',
    r.includes('@media (max-width:900px){') && r.includes('.rek-layout{grid-template-columns:minmax(0,1fr);}')
    && r.includes('.rek-panel-kiri-isi{max-height:46vh;}'));
  cek('F3 layar <=640px menumpuk kolom form',
    r.includes('@media (max-width:640px){') && r.includes('.rek-grid-3,.rek-grid-2{grid-template-columns:minmax(0,1fr);}'));
  cek('F4 layar <=1100px membungkus rincian RKA dua kolom',
    r.includes('@media (max-width:1100px){') && r.includes('.rek-grid-rincian{grid-template-columns:repeat(2,minmax(0,1fr));}')
    && r.includes('.rek-grid-rincian > :last-child{grid-column:1/-1;}'));
}

// ── G. Ringkasan kelompok & pita Pagu Renaksi di layar Rekening ───────────────
{
  const r = kode('app/(dashboard)/kinerja/_tabs/RekeningTab.tsx');
  const pita = kode('components/kinerja/PaguRenaksiPita.tsx');
  cek('G1 panel kiri menampilkan keterangan semua kelompok, tanpa kelompok, dan total',
    r.includes('ringkasKelompokRekening(bagian)')
    && r.includes('Semua kelompok:') && r.includes('Tanpa kelompok:') && r.includes('Total:'));
  cek('G2 Rekening memakai pita Pagu Renaksi dengan jumlah rekening tab ini, bukan baris RKO',
    r.includes('useBahanPaguRenaksi(tahun, paguMuatUlang)')
    && r.includes('<PaguRenaksiPita') && r.includes('mode="rekening"')
    && r.includes('rekeningRows={rekeningRows}') && !r.includes('rows={sskRows}')
    && r.includes('kunciTampil={kunciSubKelompok}'));
  const kunciKelompok = r.slice(
    r.indexOf('const kunciSubKelompok = useMemo('),
    r.indexOf('const bahanPagu = useBahanPaguRenaksi('),
  );
  cek('G3 pita mengikuti sub kegiatan kelompok yang sedang dipilih',
    urut(kunciKelompok, '(bagianAktif?.anak ?? [])', 'kunciSub(r.program, r.kegiatan, r.subkegiatan)', '[bagianAktif],')
    && !r.includes('kunciSubRekening') && !r.includes('kunciSubKelompok.size'));
  cek('G4 pita menerima kunciTampil dan tidak tampil bila tidak ada sub yang cocok',
    pita.includes('kunciTampil?: ReadonlySet<string>')
    && pita.includes('const kunciLayar = kunciTampil ?? new Set(rows.map(')
    && pita.includes('if (!hasil || (hasil.sub.length === 0 && hasil.diLuar.length === 0)) return null;'));
  cek('G5 pita dimuat ulang sesudah simpan rekening berhasil',
    urut(badan(r, 'async function saveRekening('), 'if (d.ok) {', 'setPaguMuatUlang(n => n + 1)'));
}

// ── H. Lipat/buka kelompok di tabel RKO & Realisasi ──────────────────────────
{
  const ssk = kode('app/(dashboard)/kinerja/_tabs/SskTab.tsx');
  const real = kode('app/(dashboard)/kinerja/_tabs/RealisasiTab.tsx');
  const shell = kode('app/(dashboard)/kinerja/kinerja-client.tsx');
  for (const [nama, src] of [['RKO', ssk], ['Realisasi', real]] as const) {
    cek(`H1 ${nama}: tombol lipat ada di judul kelompok & Tanpa kelompok; default semua terlipat`,
      src.includes('className="kn-lipat-grup"') && src.includes('aria-expanded={!tertutup}')
      && src.includes("const kunciGrup = String(g.id ?? 'tanpa');")
      && src.includes('const [grupTerbuka, setGrupTerbuka] = useState(() => new Set<string>());')
      && src.includes('const tertutup = !grupTerbuka.has(kunciGrup);'));
    cek(`H2 ${nama}: baris anak disembunyikan saat kelompok dilipat`,
      src.includes('{!tertutup && g.anak.map('));
    cek(`H3 ${nama}: ikon chevron memakai kelas animasi`,
      src.includes('<ChevronDown') && src.includes('className="kn-lipat-chevron"'));
  }
  cek('H4 chevron berputar halus dengan transisi CSS dan menghormati reduced-motion',
    shell.includes('.kn-lipat-chevron{flex-shrink:0;transition:transform .28s cubic-bezier(.4,0,.2,1);}')
    && shell.includes('.kn-lipat-grup[aria-expanded="false"] .kn-lipat-chevron{transform:rotate(-90deg);}')
    && shell.includes('@media (prefers-reduced-motion:reduce){.kn-lipat-chevron{transition:none;}}'));
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`);
for (const g of gagal) console.log(`  GAGAL ${g}`);
process.exit(gagal.length ? 1 : 0);
