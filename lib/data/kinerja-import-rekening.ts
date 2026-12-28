// lib/data/kinerja-import-rekening.ts — pembaca berkas Excel tabel Rekening
// E-Anggaran. Server-only (exceljs). PURE terhadap I/O: terima Buffer, balikkan
// baris + peringatan; TIDAK menulis DB (pola kinerja-import.ts).
//
// Bentuk yang dibidik = hasil Unduh Excel tab Rekening itu sendiri:
//   No | Program | Kegiatan | Sub Kegiatan | Uraian SSK | Rekening Belanja | Sumber Anggaran
// Berkas dari sistem lain menulis kolom terakhir cukup "Sumber" — dua-duanya
// diterima, sebab yang membedakan cuma satu kata dan menolaknya tidak menjaga apa pun.

import ExcelJS from 'exceljs';
import { nilaiSelExcel } from '@/lib/shared/excel-sel';
import { sanitizeImportText } from './kinerja-import';
import { adalahBarisHiasan, adalahBarisJudul } from '@/lib/shared/impor-tabel';
import type { BarisRekening } from '@/lib/kinerja/gabung-rekening';
import type { SumberSSK } from '@/app/(dashboard)/kinerja/_types';
import { normalAngkaRekening } from '@/lib/kinerja/angka-rekening';

export interface ParseRekeningResult {
  rows:     BarisRekening[];
  warnings: string[];
  /** Sumber yang tertulis di nama sheet ("REKENING BLUD") — null kalau tak terbaca. */
  sumberSheet: SumberSSK | null;
  /** Tahun anggaran di kop berkas ("TAHUN ANGGARAN 2026") — null kalau tak tertulis. */
  tahunBerkas: string | null;
  source:   string;
  /** field → label kolom sumber, untuk panel "Pemetaan kolom" di modal. */
  mapping:  Partial<Record<Kolom, string>>;
}

type Kolom = 'program' | 'kegiatan' | 'subkegiatan' | 'uraian_ssk' | 'uraian' | 'sumber_anggaran'
  | 'kelompok' | 'volume' | 'satuan' | 'harga_satuan' | 'jumlah';
type Grid = string[][];

// L67/L-3: xlsx = kontainer zip — batasi sheet & grid supaya berkas jahat tidak
// meledakkan memori sebelum satu baris pun dibaca.
const MAX_SHEETS    = 60;
const MAX_GRID_ROWS = 6000;
const MAX_GRID_COLS = 30;
// RekeningBodySchema membatasi 5000 baris per batch — impor ikut batas yang sama,
// kalau tidak pratinjaunya menjanjikan sesuatu yang ditolak saat Simpan.
const MAX_ROWS = 5000;

const MAXLEN: Record<Kolom, number> = {
  program: 255, kegiatan: 255, subkegiatan: 255, uraian_ssk: 255, uraian: 255, sumber_anggaran: 255,
  kelompok: 255, volume: 40, satuan: 50, harga_satuan: 40, jumlah: 40,
};

function unwrap(v: unknown): unknown {
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if ('result' in o) return unwrap(o.result);
    if ('text' in o) return o.text;
    if ('richText' in o && Array.isArray(o.richText)) return (o.richText as { text: string }[]).map(t => t.text).join('');
  }
  return v;
}

function cellStr(v: unknown): string {
  const u = unwrap(v);
  if (u == null) return '';
  if (u instanceof Date) return u.toISOString().slice(0, 10); // tanggal-utc-ok: exceljs membaca sel tanggal sebagai tengah malam UTC
  return String(u).replace(/\s+/g, ' ').trim();
}

function ambil(row: string[], cols: Partial<Record<Kolom, number>>, k: Kolom): string {
  const c = cols[k];
  if (c === undefined) return '';
  return sanitizeImportText(row[c] ?? '').slice(0, MAXLEN[k]);
}

function normHeader(s: string): string {
  return s.toLowerCase().replace(/[*:./\\-]/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Satu sel judul → kolom mana. URUTANNYA MENGIKAT, bukan selera:
 * "Sub Kegiatan" juga mengandung kata "kegiatan", dan "Uraian SSK" juga
 * mengandung "uraian". Yang lebih khusus wajib diperiksa lebih dulu, kalau
 * tidak kolom Sub Kegiatan terbaca sebagai Kegiatan dan seluruh baris melenceng.
 */
function kolomDariJudul(h: string): Kolom | null {
  if (!h || h.length > 40) return null;
  // Kolom baru (opsional, hasil unduhan PRIMA baru). Diperiksa SEBELUM "rekening/belanja"
  // supaya "Kelompok Rekening" tidak terbaca sebagai uraian rekening.
  // Kolom opsional dicocokkan ketat sebagai JUDUL (bukan sekadar memuat kata):
  // "Kelompok ATK" di sel data tidak boleh dikira judul kolom — bila ikut dihitung,
  // barisJudul bisa membuang baris data sebagai echo kepala berulang.
  if (/^kelompok(\s+(rekening|belanja))*$/.test(h)) return 'kelompok';
  if (/^(volume|vol|qty)(\s|$)/.test(h))            return 'volume';
  if (/^harga(\s|$)/.test(h))                       return 'harga_satuan';
  if (/^satuan(\s|$)/.test(h))                      return 'satuan';
  if (/^jumlah(\s|$)/.test(h))                      return 'jumlah';
  if (/\bsub\s*keg/.test(h))                    return 'subkegiatan';
  if (/\bssk\b/.test(h))                        return 'uraian_ssk';
  // "Jenis Belanja" / "Sub-jenis Belanja" BUKAN Rekening Belanja: keduanya kolom
  // tetangga di unduhan PRIMA sendiri (nilainya "Pegawai", "Gaji dan Tunjangan PNS").
  // Kalau ikut cocok, seluruh baris terbaca beruraian "Pegawai" lalu 14 dari 15
  // baris jadi "kembar di berkas".
  if (/\bjenis\b/.test(h))                      return null;
  if (/\brekening\b|\bbelanja\b/.test(h))       return 'uraian';
  if (/\bprogram\b/.test(h))                    return 'program';
  if (/\bkegiatan\b/.test(h))                   return 'kegiatan';
  if (/\bsumber\b/.test(h))                     return 'sumber_anggaran';
  return null;
}

function colLabel(c: number): string {
  return 'Kolom ' + (c < 26 ? String.fromCharCode(65 + c) : `#${c + 1}`);
}

/** Angka dari sel teks Excel: ribuan titik ("370.000") atau desimal koma ("0,5"). */
function parseAngkaSel(teks: string): number | null {
  const bersih = teks.replace(/rp\.?/i, '').replace(/\s/g, '');
  if (!bersih) return null;
  let n: number;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(bersih)) n = Number(bersih.replace(/\./g, '').replace(',', '.'));
  else if (/^-?\d+(,\d+)?$/.test(bersih)) n = Number(bersih.replace(',', '.'));
  else n = Number(bersih.replace(/,/g, ''));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Baris yang isinya judul kolom, bukan data: minimal 3 sel mengenai kolom berbeda. */
function barisJudul(row: string[]): boolean {
  const kena = new Set<Kolom>();
  for (const sel of row) {
    const k = kolomDariJudul(normHeader(sel ?? ''));
    if (k) kena.add(k);
  }
  return kena.size >= 3;
}

function cariHeader(grid: Grid): { row: number; cols: Partial<Record<Kolom, number>> } | null {
  const batas = Math.min(20, grid.length);
  for (let r = 0; r < batas; r++) {
    if (adalahBarisJudul(grid[r] ?? [])) continue;   // kop unduhan PRIMA (sel gabung)
    const cols: Partial<Record<Kolom, number>> = {};
    for (let c = 0; c < (grid[r]?.length ?? 0); c++) {
      const h = normHeader(grid[r][c] ?? '');
      const k = kolomDariJudul(h);
      if (!k) continue;
      if (cols[k] === undefined) { cols[k] = c; continue; }
      // Dua kolom cocok: yang judulnya menyebut "rekening" menang.
      if (k === 'uraian' && /\brekening\b/.test(h)
          && !/\brekening\b/.test(normHeader(grid[r][cols[k]!] ?? ''))) cols[k] = c;
    }
    // Kolom Rekening Belanja itu isi barisnya; tanpa dia tidak ada yang bisa diimpor.
    // Syarat kedua (satu kolom hierarki) menolak baris judul dokumen yang kebetulan
    // memuat kata "belanja".
    const punyaHierarki = ['program', 'kegiatan', 'subkegiatan', 'uraian_ssk']
      .some(k => cols[k as Kolom] !== undefined);
    if (cols.uraian !== undefined && punyaHierarki) return { row: r, cols };
  }
  return null;
}

function sheetGrid(ws: ExcelJS.Worksheet): Grid {
  const grid: Grid = [];
  const maxC = Math.min(ws.columnCount || 0, MAX_GRID_COLS);
  const maxR = Math.min(ws.rowCount || 0, MAX_GRID_ROWS);
  for (let r = 1; r <= maxR; r++) {
    const row = ws.getRow(r);
    const arr: string[] = [];
    for (let c = 1; c <= maxC; c++) arr.push(cellStr(nilaiSelExcel(row.getCell(c))));
    grid.push(arr);
  }
  return grid;
}

/**
 * "REKENING BLUD" / "REKENING_BLUD_2026-09-02" → 'BLUD'. Dipakai untuk
 * memperingatkan berkas yang dibuka di tab yang salah. Garis bawah & tanda baca
 * dijadikan spasi lebih dulu: `_` termasuk karakter kata, jadi `\bPROMKES\b`
 * tidak pernah cocok di dalam "REKENING_PROMKES_2026".
 */
export function sumberDariNama(teks: string, daftarKode: readonly string[]): SumberSSK | null {
  const t = teks.toUpperCase().replace(/[^A-Z0-9]+/g, ' ');
  const urut = [...daftarKode]
    .map(kode => ({ kode, pola: kode.toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim() }))
    .filter(x => x.pola.length > 0)
    .sort((a, b) => b.pola.length - a.pola.length);
  return urut.find(x => new RegExp(`\\b${x.pola}\\b`).test(t))?.kode ?? null;
}

/** Tahun anggaran di kop ("TAHUN ANGGARAN 2026") — dibaca dari atas tabel saja. */
function tahunDariKop(grid: Grid, batas: number): string | null {
  for (let r = 0; r < Math.min(batas, grid.length); r++) {
    for (const sel of grid[r] ?? []) {
      const m = /tahun\s+anggaran\s+(\d{4})/i.exec(sel ?? '');
      if (m) return m[1];
    }
  }
  return null;
}

function gridKeBaris(grid: Grid, source: string, sumberSheet: SumberSSK | null): ParseRekeningResult {
  const warnings: string[] = [];
  const header = cariHeader(grid);
  if (!header) return { rows: [], warnings, sumberSheet, tahunBerkas: null, source, mapping: {} };

  const { cols } = header;
  const tahunBerkas = tahunDariKop(grid, header.row);
  const mapping: Partial<Record<Kolom, string>> = {};
  for (const k of Object.keys(cols) as Kolom[]) mapping[k] = colLabel(cols[k]!);

  const rows: BarisRekening[] = [];
  let terpotong = false;
  for (let r = header.row + 1; r < grid.length; r++) {
    const uraian = ambil(grid[r], cols, 'uraian');
    const ssk    = ambil(grid[r], cols, 'uraian_ssk');
    const prog   = ambil(grid[r], cols, 'program');
    if (!uraian && !ssk && !prog) continue;                       // baris kosong / pemisah
    if (adalahBarisHiasan(grid[r])) continue;                     // (1)(2)…, JUMLAH, catatan, tanda tangan
    if (!uraian) { warnings.push(`Baris ${r + 1} dilewati — kolom Rekening Belanja kosong.`); continue; }
    // Echo header berulang (berkas gabungan multi-halaman). Diperiksa dari SELURUH
    // baris, bukan dari sel Rekening Belanja saja: hampir setiap rekening memang
    // berbunyi "Belanja ..." dan akan mencocoki alias kolom itu — memeriksanya
    // sendirian membuang semua baris dan berkasnya terbaca kosong.
    if (barisJudul(grid[r])) continue;
    if (rows.length >= MAX_ROWS) { terpotong = true; break; }

    const volume = parseAngkaSel(ambil(grid[r], cols, 'volume'));
    const harga = parseAngkaSel(ambil(grid[r], cols, 'harga_satuan'));
    const jumlahFile = parseAngkaSel(ambil(grid[r], cols, 'jumlah'));
    const satuan = ambil(grid[r], cols, 'satuan') || null;
    const kelompok = ambil(grid[r], cols, 'kelompok') || null;
    const adaAngka = volume !== null || harga !== null || jumlahFile !== null || satuan !== null;
    const angka = adaAngka ? normalAngkaRekening({
      volume, satuan, harga_satuan: harga,
      jumlah: jumlahFile ?? undefined,
      // Jumlah berkas yang tidak sama dengan volume x harga = lumpsum (angka berkas dipakai).
      jumlah_manual: jumlahFile !== null && (volume === null || harga === null
        || Math.round((volume ?? 0) * (harga ?? 0)) !== jumlahFile),
    }) : null;
    rows.push({
      program:         prog || null,
      kegiatan:        ambil(grid[r], cols, 'kegiatan') || null,
      subkegiatan:     ambil(grid[r], cols, 'subkegiatan') || null,
      uraian_ssk:      ssk || null,
      uraian,
      sumber_anggaran: ambil(grid[r], cols, 'sumber_anggaran') || null,
      ...(kelompok ? { kelompok } : {}),
      ...(angka ? {
        volume: angka.volume, satuan: angka.satuan, harga_satuan: angka.harga_satuan,
        jumlah: angka.jumlah, jumlah_manual: angka.jumlah_manual,
      } : {}),
    });
  }
  if (terpotong) warnings.push(`Berkas berisi lebih dari ${MAX_ROWS} baris — hanya ${MAX_ROWS} pertama yang diambil.`);

  const hilang = (['program', 'kegiatan', 'subkegiatan', 'uraian_ssk', 'sumber_anggaran'] as Kolom[])
    .filter(k => cols[k] === undefined);
  if (hilang.length > 0) {
    warnings.push(`Kolom tidak ditemukan di berkas: ${hilang.join(', ')} — baris tetap masuk, isian itu dikosongkan.`);
  }
  return { rows, warnings, sumberSheet, tahunBerkas, source, mapping };
}

export async function parseRekeningImport(buf: Buffer, daftarKode: readonly string[]): Promise<ParseRekeningResult> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  if ((wb.worksheets?.length ?? 0) > MAX_SHEETS) {
    throw new Error(`Berkas punya terlalu banyak sheet (maks ${MAX_SHEETS}).`);
  }

  // Sheet dengan baris terbanyak yang menang — berkas nyata sering membawa sheet
  // catatan/kosong di sampingnya.
  let terbaik: ParseRekeningResult | null = null;
  for (const ws of wb.worksheets) {
    const hasil = gridKeBaris(sheetGrid(ws), `Sheet "${sanitizeImportText(ws.name)}"`, sumberDariNama(ws.name, daftarKode));
    if (!terbaik || hasil.rows.length > terbaik.rows.length) terbaik = hasil;
  }
  if (!terbaik || terbaik.rows.length === 0) {
    throw new Error('Tidak ada baris rekening terdeteksi. Pastikan ada kolom "Rekening Belanja" beserta kolom Program/Kegiatan/Sub Kegiatan/Uraian SSK.');
  }
  return terbaik;
}
