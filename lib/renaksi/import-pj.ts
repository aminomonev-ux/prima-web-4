// lib/renaksi/import-pj.ts — Parser impor Master PJ dari Excel (.xlsx) / CSV.
// Server-only, PURE I/O: terima Buffer + daftar nama unit, balikkan baris + mapping + warnings.
// Pola sama dengan lib/pk/import-pejabat.ts (nilaiSelExcel, matchUnit fuzzy).

import ExcelJS from 'exceljs';
import { nilaiSelExcel } from '@/lib/shared/excel-sel';
import { adalahBarisHiasan, adalahBarisJudul } from '@/lib/shared/impor-tabel';
import { matchUnit, unitTokens } from '@/lib/pk/import-pejabat';
import { cocokPejabatPj, type PejabatPjRingkas, type PjInput } from '@/lib/renaksi/pj';

export type ImportPjFormat = 'xlsx' | 'csv';
export type PjField = 'nama' | 'jabatan' | 'unit_kerja' | 'nip' | 'blud_pj_label';

export interface ImportPjRow extends PjInput {
  unit_file: string;
  unitMatch: 'auto' | 'suggest' | 'unmatched' | 'pejabat';
  nama: string;
  jabatan: string;
  unit_kerja: string;
  nip: string | null;
  blud_pj_label: string | null;
  active: boolean;
  warnings: string[];
}

export interface ImportPjResult {
  rows: ImportPjRow[];
  mapping: Partial<Record<PjField, string>>;
  warnings: string[];
  source: string;
}

type Grid = string[][];
type ColMap = Partial<Record<PjField, number>>;

const MAX_SHEETS = 20;
const MAX_GRID_ROWS = 400;
const MAX_GRID_COLS = 20;
const MAX_IMPORT_ROWS = 300;

const FIELDS: PjField[] = ['nama', 'jabatan', 'unit_kerja', 'nip', 'blud_pj_label'];
const HEADER_ALIASES: Record<PjField, RegExp> = {
  nama: /\bnama\b/,
  jabatan: /\bjabatan\b/,
  unit_kerja: /\bunit(\s*kerja)?\b|\bsatuan kerja\b/,
  nip: /\bnip\b/,
  blud_pj_label: /\bblud\b|\blabel\b/,
};
const FIELD_MAXLEN: Record<PjField, number> = {
  nama: 255, jabatan: 255, unit_kerja: 255, nip: 50, blud_pj_label: 255,
};

function sanitizeText(s: string, maxLen: number): string {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 0;
    if (c < 32 || (c >= 127 && c <= 159) || (c >= 0x200B && c <= 0x200F) || (c >= 0x202A && c <= 0x202E) || (c >= 0x2066 && c <= 0x2069) || c === 0x2028 || c === 0x2029 || c === 0xFEFF) continue;
    out += ch;
  }
  return out.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function normHeader(s: string): string {
  return s.toLowerCase().replace(/[*:./\\-]/g, ' ').replace(/\s+/g, ' ').trim();
}

function detectHeaderRow(grid: Grid): { row: number; cols: ColMap } | null {
  const scanEnd = Math.min(20, grid.length);
  for (let r = 0; r < scanEnd; r++) {
    if (adalahBarisJudul(grid[r] ?? [])) continue;
    const cols: ColMap = {};
    for (let c = 0; c < (grid[r]?.length ?? 0); c++) {
      const h = normHeader(grid[r][c] ?? '');
      if (!h || h.length > 40) continue;
      for (const f of FIELDS) {
        if (cols[f] === undefined && HEADER_ALIASES[f].test(h)) { cols[f] = c; break; }
      }
    }
    if (Object.keys(cols).length >= 2 && (cols.nama !== undefined || cols.nip !== undefined)) {
      return { row: r, cols };
    }
  }
  return null;
}

function colLabel(c: number): string {
  return 'Kolom ' + (c < 26 ? String.fromCharCode(65 + c) : `#${c + 1}`);
}

function gridToPj(
  grid: Grid,
  canonicals: { name: string; tokens: Set<string> }[],
  source: string,
  pejabat: readonly PejabatPjRingkas[],
): ImportPjResult {
  const warnings: string[] = [];
  const header = detectHeaderRow(grid);
  if (!header) return { rows: [], mapping: {}, warnings: [], source };
  const cols = header.cols;
  const mapping: Partial<Record<PjField, string>> = {};
  for (const f of FIELDS) if (cols[f] !== undefined) mapping[f] = colLabel(cols[f]!);

  const get = (row: string[], f: PjField): string => {
    const c = cols[f];
    if (c === undefined) return '';
    return sanitizeText(row[c] ?? '', FIELD_MAXLEN[f]);
  };

  const rows: ImportPjRow[] = [];
  let truncated = false;
  for (let r = header.row + 1; r < grid.length; r++) {
    const nama = get(grid[r], 'nama');
    const jabatan = get(grid[r], 'jabatan');
    const unitFile = get(grid[r], 'unit_kerja');
    const nip = get(grid[r], 'nip');
    const blud = get(grid[r], 'blud_pj_label');
    if (!nama && !jabatan && !unitFile) continue;
    if (adalahBarisHiasan(grid[r])) continue;
    if (rows.length >= MAX_IMPORT_ROWS) { truncated = true; break; }

    const match = matchUnit(unitFile, canonicals);
    let unitKerja = match.canonical ?? unitFile;
    let unitMatch: ImportPjRow['unitMatch'] = match.status;
    let dasarPejabat: 'nip' | 'nama' | null = null;
    if (unitFile && match.status !== 'auto' && pejabat.length > 0) {
      const cocok = cocokPejabatPj({ nama, nip }, pejabat, canonicals.map(c => c.name));
      if (cocok) {
        unitKerja = cocok.unit_kerja;
        unitMatch = 'pejabat';
        dasarPejabat = cocok.dasar;
      }
    }
    const w: string[] = [];
    if (!nama) w.push('Nama kosong — wajib diisi');
    if (!jabatan) w.push('Jabatan kosong — wajib diisi');
    if (!unitFile) w.push('Unit kerja kosong');
    if (unitMatch === 'unmatched') w.push(`Unit "${unitFile}" tidak dikenali — pilih unit manual`);
    if (unitMatch === 'suggest') w.push(`Unit "${unitFile}" mirip "${match.canonical}" — mohon dicek`);
    if (unitMatch === 'pejabat') {
      w.push(`Unit "${unitFile}" tidak dikenali — dicocokkan lewat ${dasarPejabat === 'nip' ? 'NIP' : 'nama'} pejabat ke "${unitKerja}" — mohon dicek`);
    }
    if (nip && nip.replace(/\D/g, '').length !== 18) w.push('NIP bukan 18 digit');
    if (!cols.unit_kerja) w.push('Kolom unit kerja tidak ditemukan');

    rows.push({
      id: undefined,
      nama, jabatan,
      unit_file: unitFile,
      unitMatch,
      unit_kerja: unitKerja,
      nip: nip || null,
      blud_pj_label: blud || null,
      active: true,
      warnings: w,
    });
  }
  if (truncated) warnings.push(`File berisi lebih dari ${MAX_IMPORT_ROWS} baris — hanya ${MAX_IMPORT_ROWS} pertama yang diambil.`);

  // Duplikat di dalam file.
  const seen = new Map<string, number>();
  for (const row of rows) {
    const k = `${normHeader(row.nama)}|${normHeader(row.jabatan)}|${normHeader(row.unit_kerja)}`;
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    if (n > 1) row.warnings.push('Duplikat di file (nama + jabatan + unit sama)');
  }
  return { rows, mapping, warnings, source };
}

function unwrapCell(v: unknown): unknown {
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if ('result' in o) return unwrapCell(o.result);
    if ('text' in o) return o.text;
    if ('richText' in o && Array.isArray(o.richText)) return (o.richText as { text: string }[]).map(t => t.text).join('');
  }
  return v;
}

function cellStr(v: unknown): string {
  const u = unwrapCell(v);
  if (u == null) return '';
  if (u instanceof Date) return u.toISOString().slice(0, 10); // tanggal-utc-ok: exceljs membaca sel tanggal sebagai tengah malam UTC
  return String(u).replace(/\s+/g, ' ').trim();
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

async function xlsxGrids(buf: Buffer): Promise<{ grid: Grid; source: string }[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  if ((wb.worksheets?.length ?? 0) > MAX_SHEETS)
    throw new Error(`File punya terlalu banyak sheet (maks ${MAX_SHEETS}).`);
  return wb.worksheets.map(ws => ({ grid: sheetGrid(ws), source: `Sheet "${ws.name}"` }));
}

function csvGrid(text: string): Grid {
  const clean = text.replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/).slice(0, MAX_GRID_ROWS);
  const sample = lines.filter(l => l.trim()).slice(0, 5).join('\n');
  const delim = [';', ',', '\t']
    .map(d => ({ d, n: (sample.match(new RegExp(d === '\t' ? '\t' : `\\${d}`, 'g')) ?? []).length }))
    .sort((a, b) => b.n - a.n)[0].d;
  return lines.map(line => {
    const out: string[] = [];
    let cur = '';
    let inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQ) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') inQ = false;
        else cur += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === delim) { out.push(cur); cur = ''; }
      else cur += ch;
      if (out.length >= MAX_GRID_COLS) break;
    }
    out.push(cur);
    return out;
  });
}

export async function parsePjImport(
  buf: Buffer,
  format: ImportPjFormat,
  unitNames: string[],
  pejabat: readonly PejabatPjRingkas[] = [],
): Promise<ImportPjResult> {
  const canonicals = unitNames.map(name => ({ name, tokens: unitTokens(name) }));

  if (format === 'xlsx') {
    const grids = await xlsxGrids(buf);
    let best: ImportPjResult | null = null;
    for (const { grid, source } of grids) {
      const parsed = gridToPj(grid, canonicals, source, pejabat);
      if (!best || parsed.rows.length > best.rows.length) best = parsed;
    }
    if (!best || best.rows.length === 0)
      throw new Error('Tidak ada data PJ terdeteksi di file Excel. Pastikan ada kolom Nama/Jabatan/Unit Kerja.');
    return best;
  }

  const parsed = gridToPj(csvGrid(buf.toString('utf8')), canonicals, 'CSV', pejabat);
  if (parsed.rows.length === 0)
    throw new Error('Tidak ada data PJ terdeteksi di file CSV.');
  return parsed;
}
