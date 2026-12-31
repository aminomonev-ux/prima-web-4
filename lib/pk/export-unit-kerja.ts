// lib/pk/export-unit-kerja.ts — Unduh Master Unit Kerja sebagai .xlsx.
// Server-only, murni terhadap I/O: terima baris unit + mapping BLUD PJ, balikkan Buffer.
// Memakai gaya tabel resmi bersama supaya kop, kepala, dan lebar kolomnya seragam.

import ExcelJS from 'exceljs';
import { tulisTabelExcel } from '@/lib/shared/tabel-dokumen';

export interface ExportUnitKerjaRow {
  nama_unit: string;
  level: string;
  atasan_default: string | null;
  selectable_as_pertama: boolean | number;
  urutan: number;
  active: boolean | number;
}

export interface ExportUnitKerjaMapping {
  unit_pk: string;
  blud_pj_label: string;
}

/** Urutan & bunyi judul kolom Master Unit Kerja. */
export const HEADER_UNIT_KERJA = [
  'No', 'Nama Unit', 'Level', 'Atasan Default', 'Pihak Pertama',
  'Urutan', 'Status', 'Jumlah BLUD PJ', 'Label BLUD PJ',
] as const;

const LEBAR_KOLOM = [6, 34, 14, 30, 14, 9, 11, 14, 44];

export const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function namaBerkasUnitKerja(): string {
  return 'Master-Unit-Kerja.xlsx';
}

const LABEL_LEVEL: Record<string, string> = {
  program: 'PROGRAM',
  kegiatan: 'KEGIATAN',
  subkegiatan: 'SUB-KEG',
};

function labelPihakPertama(aktif: boolean | number): string {
  return Number(aktif) ? 'Ya' : 'Tidak';
}

function petaLabel(mapping: readonly ExportUnitKerjaMapping[]): Map<string, string[]> {
  const peta = new Map<string, string[]>();
  for (const m of mapping) {
    const kunci = m.unit_pk.trim();
    const label = m.blud_pj_label.trim();
    if (!kunci || !label) continue;
    const daftar = peta.get(kunci) ?? [];
    if (!daftar.includes(label)) daftar.push(label);
    peta.set(kunci, daftar);
  }
  for (const daftar of peta.values()) daftar.sort((a, b) => a.localeCompare(b, 'id'));
  return peta;
}

function barisUnit(
  r: ExportUnitKerjaRow,
  i: number,
  labelBlud: Map<string, string[]>,
): string[] {
  const labels = labelBlud.get(r.nama_unit.trim()) ?? [];
  const aktif = Boolean(Number(r.active));
  return [
    String(i + 1),
    r.nama_unit,
    LABEL_LEVEL[r.level] ?? r.level.toUpperCase(),
    r.atasan_default?.trim() || '— top (Direktur) —',
    labelPihakPertama(r.selectable_as_pertama),
    String(r.urutan),
    aktif ? 'AKTIF' : 'NONAKTIF',
    String(labels.length),
    labels.join('; '),
  ];
}

export async function buatBerkasUnitKerja(
  units: readonly ExportUnitKerjaRow[],
  mapping: readonly ExportUnitKerjaMapping[] = [],
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Master Unit Kerja');
  const labelBlud = petaLabel(mapping);

  tulisTabelExcel(ws, {
    kop: {
      judul: 'MASTER UNIT KERJA',
      subjudul: 'PERJANJIAN KINERJA',
      keterangan: 'Hierarki atasan default + level + pemetaan BLUD PJ',
      modul: 'PERJANJIAN KINERJA',
    },
    kolom: HEADER_UNIT_KERJA.map((judulKolom, i) => ({
      judul: judulKolom,
      jenis: i === 0 ? 'nomor' as const : (i === 5 || i === 7) ? 'angka' as const : 'teks' as const,
      lebar: LEBAR_KOLOM[i],
    })),
    baris: units.map((r, i) => ({ sel: barisUnit(r, i, labelBlud) })),
    catatan: [
      'Pihak Pertama = unit yang dapat dipilih sebagai Pihak Pertama pada Form PK.',
      'Label BLUD PJ = pemetaan label penanggung jawab untuk agregasi nominal BLUD.',
    ],
    mendatar: true,
  });

  const out = await wb.xlsx.writeBuffer();
  return Buffer.isBuffer(out) ? out : Buffer.from(out as ArrayBuffer);
}
