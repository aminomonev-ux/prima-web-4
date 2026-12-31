// ═══ PRIMA — Cetak Gabungan: Filter bersama (layar + export) ════════════════
// Satu sumber kebenaran untuk filter Cetak Renaksi & Kinerja, dipakai oleh
// CetakPanel (render) DAN exports.ts (PDF/Excel) supaya hasil cetak = layar.

import type { RaRow, RaLevel, HierarchyRow } from './types';
import { buildHierarchyRows, outcomeOf, realisasiAkhirTahun, anggaranRollup, capaianTahunan } from './types';
import { tulisDesimal, tulisPersen } from '@/lib/shared/desimal';
import { nomorIndikator, rapikanNamaEntitas, tampilIndikator, tampilNama } from '@/lib/shared/nama-resmi';
import { daftarBelumTertaut, paguBaris, tulisPerSumber } from '@/lib/renaksi/pagu';
import { anakMilikIndikator } from '@/lib/renaksi/rantai';

export type ColMode = 'both' | 'target' | 'realisasi';

export interface CetakFilter {
  mode: 'hirarki' | 'flat';        // pohon penuh vs daftar per-level
  levels: Record<RaLevel, boolean>; // level mana yang tampil sbg baris
  colMode: ColMode;                 // kolom Target / Realisasi / keduanya
  showAnggaran: boolean;
  /** Kolom rincian pagu per sumber dana di samping Anggaran. Bawaan mati: bentuk unduhan lama tetap. */
  showSumberAnggaran?: boolean;
  showOutcome: boolean;
  /** Kolom Target RPJMD. Bawaan nyala: bentuk unduhan lama tetap. */
  showRpjmd?: boolean;
  showTw: boolean;                  // detail triwulan TW1-4
  /** Bintang tingkat & nomor "(1)" matriks resmi. Bawaan mati: hasil cetak bersih. */
  penanda?: boolean;
  /** Fokus nilai spesifik (opsional). Beberapa pilihan = gabungan cabangnya. */
  fTujuan: string[];
  fSasaran: string[];
  fProgram: string[];
  fKegiatan: string[];
  fSubKegiatan: string[];
}

export const ALL_LEVELS: RaLevel[] = ['tujuan', 'sasaran', 'program', 'kegiatan', 'sub-kegiatan'];

export const DEFAULT_CETAK_FILTER: CetakFilter = {
  mode: 'hirarki',
  levels: { tujuan: true, sasaran: true, program: true, kegiatan: true, 'sub-kegiatan': true },
  colMode: 'both',
  showAnggaran: true,
  showOutcome: true,
  showRpjmd: true,
  showTw: true,
  fTujuan: [],
  fSasaran: [],
  fProgram: [],
  fKegiatan: [],
  fSubKegiatan: [],
};

/**
 * Fokus nilai spesifik: pertahankan subtree dari node terdalam yang dipilih
 * (program > sasaran > tujuan) + leluhurnya (utk konteks pohon). Tidak ada
 * pilihan → kembalikan semua.
 */
const dipilih = (v: readonly string[] | undefined) => (v ?? []).filter(Boolean);

const TINGKAT: RaLevel[] = ['tujuan', 'sasaran', 'program', 'kegiatan', 'sub-kegiatan'];

const cocokAnakLangsung = (anak: RaRow, induk: RaRow): boolean => {
  if (anak.level === 'sasaran') return induk.level === 'tujuan' && anak.tujuan === induk.program;
  if (anak.level === 'program') return induk.level === 'sasaran' && anak.sasaran === induk.program;
  if (anak.level === 'kegiatan') return induk.level === 'program' && anak.program === induk.program;
  if (anak.level === 'sub-kegiatan') {
    return induk.level === 'kegiatan' && anak.program === induk.program && anak.kegiatan === induk.kegiatan;
  }
  return false;
};

const saudaraInduk = (semua: RaRow[], induk: RaRow): Set<number> => {
  const sama = (r: RaRow) => r.level === induk.level && r.program === induk.program
    && (induk.level !== 'kegiatan' || r.kegiatan === induk.kegiatan);
  return new Set(semua.filter(sama).map(r => r.id));
};

/**
 * Fokus pada tingkat lebih dalam hanya menyisakan indikator leluhur yang menaungi baris terpilih —
 * indikator program/sasaran saudara yang tidak punya anak terpilih tidak ikut tampil. Tautan
 * `induk_indikator_id` NULL tetap mempertahankan semua saudara (aturan rantai Renaksi).
 */
function sempitkanLeluhur(terpilih: RaRow[], semua: RaRow[], levelFokus: RaLevel): RaRow[] {
  let hasil = terpilih;
  for (let i = TINGKAT.indexOf(levelFokus) - 1; i >= 0; i--) {
    const level = TINGKAT[i];
    const anak = hasil.filter(r => r.level === TINGKAT[i + 1]);
    const calon = hasil.filter(r => r.level === level);
    const simpul = new Set(calon
      .filter(p => anak.some(a => cocokAnakLangsung(a, p)
        && anakMilikIndikator(a.induk_indikator_id, p.id, saudaraInduk(semua, p))))
      .map(p => p.id));
    hasil = hasil.filter(r => r.level !== level || simpul.has(r.id));
  }
  return hasil;
}

export function applyFocus(allRows: RaRow[], f: CetakFilter): RaRow[] {
  const fProgram = dipilih(f.fProgram);
  const fSasaran = dipilih(f.fSasaran);
  const fTujuan = dipilih(f.fTujuan);
  const fKegiatan = dipilih(f.fKegiatan);
  const fSubKegiatan = dipilih(f.fSubKegiatan);
  // Nama kegiatan/sub kegiatan bisa kembar di dua program, jadi cabangnya dicocokkan PASANGAN
  // (program, kegiatan) — bukan namanya saja.
  const pasangan = (baris: RaRow[]) => new Set(baris.map(r => `${r.program}\u0000${r.kegiatan ?? ''}`));
  const leluhur = (progNames: Set<string>) => {
    const sasNames = new Set(allRows.filter(r => r.level === 'program' && progNames.has(r.program))
      .map(r => r.sasaran).filter((s): s is string => !!s));
    const tujNames = new Set(allRows.filter(r => r.level === 'sasaran' && sasNames.has(r.program))
      .map(r => r.tujuan).filter((t): t is string => !!t));
    return { sasNames, tujNames };
  };
  if (fSubKegiatan.length) {
    const sub = new Set(fSubKegiatan);
    const subRows = allRows.filter(r => r.level === 'sub-kegiatan' && sub.has(r.sub_kegiatan ?? ''));
    const keg = pasangan(subRows);
    const progNames = new Set(subRows.map(r => r.program));
    const { sasNames, tujNames } = leluhur(progNames);
    return sempitkanLeluhur(allRows.filter(r =>
      (r.level === 'sub-kegiatan' && sub.has(r.sub_kegiatan ?? '')) ||
      (r.level === 'kegiatan' && keg.has(`${r.program}\u0000${r.kegiatan ?? ''}`)) ||
      (r.level === 'program' && progNames.has(r.program)) ||
      (r.level === 'sasaran' && sasNames.has(r.program)) ||
      (r.level === 'tujuan' && tujNames.has(r.program)),
    ), allRows, 'sub-kegiatan');
  }
  if (fKegiatan.length) {
    const kegNames = new Set(fKegiatan);
    const kegRows = allRows.filter(r => r.level === 'kegiatan' && kegNames.has(r.kegiatan ?? ''));
    const keg = pasangan(kegRows);
    const progNames = new Set(kegRows.map(r => r.program));
    const { sasNames, tujNames } = leluhur(progNames);
    return sempitkanLeluhur(allRows.filter(r =>
      (r.level === 'kegiatan' && kegNames.has(r.kegiatan ?? '') && progNames.has(r.program)) ||
      (r.level === 'sub-kegiatan' && keg.has(`${r.program}\u0000${r.kegiatan ?? ''}`)) ||
      (r.level === 'program' && progNames.has(r.program)) ||
      (r.level === 'sasaran' && sasNames.has(r.program)) ||
      (r.level === 'tujuan' && tujNames.has(r.program)),
    ), allRows, 'kegiatan');
  }
  if (fProgram.length) {
    const prog = new Set(fProgram);
    const progRows = allRows.filter(r => r.level === 'program' && prog.has(r.program));
    const sasNames = new Set(progRows.map(r => r.sasaran).filter((s): s is string => !!s));
    const tujNames = new Set(
      allRows.filter(r => r.level === 'sasaran' && sasNames.has(r.program))
        .map(r => r.tujuan).filter((t): t is string => !!t),
    );
    return sempitkanLeluhur(allRows.filter(r =>
      (r.level === 'program' && prog.has(r.program)) ||
      ((r.level === 'kegiatan' || r.level === 'sub-kegiatan') && prog.has(r.program)) ||
      (r.level === 'sasaran' && sasNames.has(r.program)) ||
      (r.level === 'tujuan' && tujNames.has(r.program)),
    ), allRows, 'program');
  }
  if (fSasaran.length) {
    const sas = new Set(fSasaran);
    const sasRows = allRows.filter(r => r.level === 'sasaran' && sas.has(r.program));
    const progNames = new Set(allRows.filter(r => r.level === 'program' && r.sasaran != null && sas.has(r.sasaran)).map(r => r.program));
    const tujNames = new Set(sasRows.map(r => r.tujuan).filter((t): t is string => !!t));
    return sempitkanLeluhur(allRows.filter(r =>
      (r.level === 'sasaran' && sas.has(r.program)) ||
      (r.level === 'program' && r.sasaran != null && sas.has(r.sasaran)) ||
      ((r.level === 'kegiatan' || r.level === 'sub-kegiatan') && progNames.has(r.program)) ||
      (r.level === 'tujuan' && tujNames.has(r.program)),
    ), allRows, 'sasaran');
  }
  if (fTujuan.length) {
    const tuj = new Set(fTujuan);
    const sasNames = new Set(allRows.filter(r => r.level === 'sasaran' && r.tujuan != null && tuj.has(r.tujuan)).map(r => r.program));
    const progNames = new Set(
      allRows.filter(r => r.level === 'program' && r.sasaran != null && sasNames.has(r.sasaran)).map(r => r.program),
    );
    return allRows.filter(r =>
      (r.level === 'tujuan' && tuj.has(r.program)) ||
      (r.level === 'sasaran' && sasNames.has(r.program)) ||
      (r.level === 'program' && r.sasaran != null && sasNames.has(r.sasaran)) ||
      ((r.level === 'kegiatan' || r.level === 'sub-kegiatan') && progNames.has(r.program)),
    );
  }
  return allRows;
}

const LEVEL_ORDER: Record<RaLevel, number> = { tujuan: 0, sasaran: 1, program: 2, kegiatan: 3, 'sub-kegiatan': 4 };

function flatRow(no: number, r: RaRow): HierarchyRow {
  return {
    no,
    tujuan: r.level === 'tujuan' ? r.program : '',
    sasaran: r.level === 'sasaran' ? r.program : '',
    program: r.level === 'program' ? r.program : '',
    kegiatan: r.level === 'kegiatan' ? (r.kegiatan ?? '') : '',
    sub_kegiatan: r.level === 'sub-kegiatan' ? (r.sub_kegiatan ?? '') : '',
    source: r,
  };
}

/**
 * Nama & indikator siap tampil. Dikerjakan PALING AKHIR: fokus dan penyusunan pohon mencocokkan
 * nama mentah yang tersimpan. Penanda dihitung dari tingkat & urutan, tidak dibaca dari teksnya.
 */
function pasangTampilan(hier: HierarchyRow[], allRows: RaRow[], penanda: boolean): HierarchyRow[] {
  const nomor = nomorIndikator(allRows);
  return hier.map(h => ({
    ...h,
    tujuan: h.tujuan && tampilNama(h.tujuan, 'tujuan', penanda),
    sasaran: h.sasaran && tampilNama(h.sasaran, 'sasaran', penanda),
    program: h.program && tampilNama(h.program, 'program', penanda),
    kegiatan: h.kegiatan && tampilNama(h.kegiatan, 'kegiatan', penanda),
    sub_kegiatan: h.sub_kegiatan && tampilNama(h.sub_kegiatan, 'sub-kegiatan', penanda),
    indikator: tampilIndikator(h.source.indikator, h.source.level, nomor.get(h.source.id), penanda),
  }));
}

/** Baris akhir utk render & export, sesuai mode + level + fokus. */
export function buildCetakRows(allRows: RaRow[], f: CetakFilter): HierarchyRow[] {
  return pasangTampilan(susunCetakRows(allRows, f), allRows, !!f.penanda);
}

function susunCetakRows(allRows: RaRow[], f: CetakFilter): HierarchyRow[] {
  const focused = applyFocus(allRows, f);
  if (f.mode === 'flat') {
    const rows = focused
      .filter(r => f.levels[r.level])
      .sort((a, b) =>
        LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] ||
        a.program.localeCompare(b.program) ||
        (a.kegiatan ?? '').localeCompare(b.kegiatan ?? '') ||
        (a.sub_kegiatan ?? '').localeCompare(b.sub_kegiatan ?? '') ||
        a.indikator.localeCompare(b.indikator));
    return rows.map((r, i) => flatRow(i + 1, r));
  }
  let hier = buildHierarchyRows(focused);
  if (!ALL_LEVELS.every(l => f.levels[l])) {
    hier = hier.filter(h => f.levels[h.source.level]).map((h, i) => ({ ...h, no: i + 1 }));
  }
  return hier;
}

/**
 * Base rows utk roll-up anggaran: mengikuti fokus yang sama dengan baris tampil, jadi nominal induk
 * = jumlah anak yang ditampilkan (§11).
 */
export function cetakRollupBase(allRows: RaRow[], f: CetakFilter): RaRow[] {
  return applyFocus(allRows, f);
}

// ─── Kolom spec (dipakai export PDF/Excel; layar render JSX terpisah) ────────

export interface CetakColumn {
  key: string;
  header: string;
  align: 'left' | 'right' | 'center';
  money?: boolean;
  persen?: boolean;
  /** Kolom realisasi: `null` = belum diisi → ditulis "—", beda dari nol. */
  realisasi?: boolean;
  value: (h: HierarchyRow, rollup: RaRow[]) => string | number | null;
}

/** Teks capaian — layar Cetak & PDF. `null` = Progres Negatif belum diisi (`capaianTahunan`). */
export function tulisCapaian(p: number | null): string {
  return p === null ? '—' : tulisPersen(p);
}

/** Teks sel PDF — format yang sama dengan sel di layar Cetak. */
export function tulisSelCetak(c: CetakColumn, v: string | number | null): string {
  if (c.persen && typeof v !== 'string') return tulisCapaian(v);
  if (v == null) return c.realisasi ? '—' : '';
  if (typeof v !== 'number') return v;
  if (c.money) return v.toLocaleString('id-ID');
  return tulisDesimal(v);
}

// Header bergrup: lead (rowSpan 2) · grup TW (colSpan = jumlah sub T/R) · tail.
// `flat` = urutan kolom lengkap utk isi baris (body) & lebar kolom.
export interface CetakHeader {
  lead: CetakColumn[];
  twQuarters: { q: number; sub: CetakColumn[] }[];
  tail: CetakColumn[];
  flat: CetakColumn[];
}

export type KunciIdentitas = 'tujuan' | 'sasaran' | 'program' | 'kegiatan' | 'sub_kegiatan';

// Satu daftar: menentukan `<th>`/`<td>` layar DAN kolom PDF/Excel. LEVEL yang dimatikan = kolomnya hilang.
const IDENTITAS: readonly { level: RaLevel; key: KunciIdentitas; header: string }[] = [
  { level: 'tujuan', key: 'tujuan', header: 'Tujuan' },
  { level: 'sasaran', key: 'sasaran', header: 'Sasaran' },
  { level: 'program', key: 'program', header: 'Program' },
  { level: 'kegiatan', key: 'kegiatan', header: 'Kegiatan' },
  { level: 'sub-kegiatan', key: 'sub_kegiatan', header: 'Sub Kegiatan' },
];

/** Kolom identitas yang tampil menurut LEVEL — dipakai `cetakHeader` dan tabel layar. */
export function identitasTampil(f: CetakFilter): KunciIdentitas[] {
  return IDENTITAS.filter(k => f.levels[k.level]).map(k => k.key);
}

export function kolomIdentitas(f: CetakFilter): CetakColumn[] {
  const tampil = new Set(identitasTampil(f));
  const kolom: CetakColumn[] = [{ key: 'no', header: 'No', align: 'right', value: h => h.no }];
  for (const k of IDENTITAS) {
    if (tampil.has(k.key)) kolom.push({ key: k.key, header: k.header, align: 'left', value: h => h[k.key] });
  }
  return kolom;
}

export function cetakHeader(f: CetakFilter): CetakHeader {
  const showT = f.colMode !== 'realisasi';
  const showR = f.colMode !== 'target';
  const showReal = f.colMode !== 'target';

  const lead: CetakColumn[] = kolomIdentitas(f);
  if (f.showOutcome) {
    lead.push({ key: 'outcome', header: 'Sasaran (Outcome)', align: 'left', value: h => outcomeOf(h.source) });
  }
  lead.push(
    { key: 'indikator', header: 'Indikator', align: 'left', value: h => (h.indikator ?? h.source.indikator) + (h.isOrphan ? ' (orphan)' : '') },
    { key: 'jenis', header: 'Jenis', align: 'center', value: h => h.source.jenis },
    { key: 'satuan', header: 'Satuan', align: 'center', value: h => h.source.satuan },
  );
  if (f.showRpjmd !== false) {
    lead.push({ key: 'rpjmd', header: 'RPJMD', align: 'right', value: h => h.source.target_rpjmd });
  }
  lead.push({ key: 'tahunan', header: 'Tahunan', align: 'right', value: h => h.source.target_tahunan });

  const twQuarters: { q: number; sub: CetakColumn[] }[] = [];
  if (f.showTw) {
    for (const q of [1, 2, 3, 4] as const) {
      const sub: CetakColumn[] = [];
      if (showT) sub.push({ key: `tw${q}t`, header: 'T', align: 'right', value: h => h.source[`q${q}_target`] });
      if (showR) sub.push({ key: `tw${q}r`, header: 'R', align: 'right', realisasi: true, value: h => h.source[`q${q}_realisasi`] });
      twQuarters.push({ q, sub });
    }
  }

  const tail: CetakColumn[] = [];
  if (showReal) {
    tail.push(
      { key: 'akhir', header: 'Real Akhir', align: 'right', realisasi: true, value: h => realisasiAkhirTahun(h.source) },
      // Kolom ini dulu hanya ada di tabel layar — PDF & Excel melompat dari Real Akhir ke Anggaran.
      { key: 'capaian', header: 'Capaian', align: 'right', persen: true, value: h => capaianTahunan(h.source) },
    );
  }
  if (f.showAnggaran) {
    tail.push({ key: 'anggaran', header: 'Anggaran (Rp)', align: 'right', money: true,
      value: (h, rollup) => anggaranRollup(h.source.level, h.source, rollup) });
    if (f.showSumberAnggaran) {
      tail.push({ key: 'sumber_anggaran', header: 'Sumber Dana', align: 'left',
        value: (h, rollup) => tulisPerSumber(paguBaris(h.source, rollup)) });
    }
  }
  tail.push({ key: 'pj', header: 'Penanggung Jawab', align: 'left', value: h => h.source.pj_nama ?? '' });

  const flat = [...lead, ...twQuarters.flatMap(t => t.sub), ...tail];
  return { lead, twQuarters, tail, flat };
}

// Lebar kolom PDF Gabungan (mm). Dulu hanya kolom No yang diberi lebar dan jsPDF membagi sisanya
// sendiri: kolom angka TW/Anggaran merebut tempat sehingga Indikator tinggal ± 6 mm dan katanya
// patah per huruf ("Usi / a H / ara / pan"). Kini tiap kolom paling sempit selebar kata terpanjangnya
// (`minKata`, diukur pembuat PDF di ukuran huruf tabel); kolom angka berhenti di situ (bobot 0) dan
// sisa lebar halaman dibagi ke kolom uraian.
const KOLOM_ANGKA_PDF = new Set(['no', 'rpjmd', 'tahunan', 'akhir', 'capaian', 'anggaran', 'jenis', 'satuan']);
const BOBOT_TEKS_PDF: Record<string, number> = { indikator: 3, outcome: 2, sumber_anggaran: 1.5, pj: 1.5 };
export const LEBAR_MIN_TEKS_PDF = 10;
const LEBAR_MIN_ANGKA_PDF = 6;
/** Satu "kata" sepanjang tautan tidak boleh merebut seluruh halaman. */
export const LEBAR_MAKS_KATA_PDF = 30;

export function lebarKolomPdf(flat: readonly CetakColumn[], lebarTersedia: number, minKata: readonly number[] = []): number[] {
  const angka = (c: CetakColumn) => KOLOM_ANGKA_PDF.has(c.key) || /^tw\d[tr]$/.test(c.key);
  const min = flat.map((c, i) => Math.max(angka(c) ? LEBAR_MIN_ANGKA_PDF : LEBAR_MIN_TEKS_PDF,
    Math.min(minKata[i] ?? 0, LEBAR_MAKS_KATA_PDF)));
  const bobot = (c: CetakColumn) => (angka(c) ? 0 : BOBOT_TEKS_PDF[c.key] ?? 1);
  const totalBobot = flat.reduce((s, c) => s + bobot(c), 0);
  const sisa = lebarTersedia - min.reduce((s, v) => s + v, 0);
  const lebar = flat.map((c, i) => min[i] + Math.max(0, sisa) * bobot(c) / (totalBobot || 1));
  // Kolom terlalu banyak untuk satu halaman: seluruh lebar disusutkan sebanding supaya tabel tetap
  // muat (kata panjang boleh patah, tapi tidak ada kolom yang terpotong di tepi kertas).
  const jumlah = lebar.reduce((s, v) => s + v, 0);
  return jumlah > lebarTersedia ? lebar.map(v => v * lebarTersedia / jumlah) : lebar;
}

export function cetakColumns(f: CetakFilter): CetakColumn[] {
  return cetakHeader(f).flat;
}

/**
 * Pagu yang tidak masuk angka indikator mana pun (anak belum tertaut di entitas berindikator banyak)
 * — kalimat yang SAMA untuk spanduk layar, PDF, dan Excel. Tanpa ini jumlah kolom Anggaran lebih kecil
 * dari pagu yang diisi, dan pemegang berkas tidak bisa tahu kenapa.
 */
export function catatanPaguCetak(rollup: RaRow[], f: CetakFilter): string[] {
  if (!f.showAnggaran) return [];
  const label: Record<string, string> = { tujuan: 'Tujuan', sasaran: 'Sasaran', program: 'Program', kegiatan: 'Kegiatan' };
  return daftarBelumTertaut(rollup).map(b =>
    `Pagu Rp ${b.pagu.total.toLocaleString('id-ID')} di bawah ${label[b.level]} "${rapikanNamaEntitas(b.nama)}"`
    + (b.induk ? ` (Program "${rapikanNamaEntitas(b.induk)}")` : '')
    + ' belum tertaut ke salah satu indikatornya, jadi tidak masuk angka indikator mana pun.'
    + ' Tautkan lewat Data Entry (pilih indikator induk).');
}
