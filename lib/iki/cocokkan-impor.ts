// lib/iki/cocokkan-impor.ts — tautkan RHK hasil impor Excel IKI ke baris Renaksi (butir 9).
// PURE. Kunci sama dengan bandingKartuRenaksi (nama RHK + indikator), hanya pasangan TUNGGAL.

import { rapikanNamaEntitas } from '@/lib/shared/nama-resmi';
import { kunciBarisRenaksi } from './pasangkan-renaksi';

export interface ImporRhkMin { rhk: string; indikator: string }
export interface ImporGroupMin { rhk_intervensi?: string | null; rhkList: readonly ImporRhkMin[] }
export interface RenaksiCocokRow {
  renaksi_id: number;
  rhk: string;
  indikator: string;
  /** RHK atasan / induk (dipakai untuk membedakan pasangan STANDAR). */
  parent?: string | null;
  nama?: string | null;
}

export interface HasilCocokImpor {
  /** Peta `${grup}:${indeksRhk}` → renaksi_id untuk pasangan tunggal. */
  peta: Map<string, number>;
  cocok: number;
  total: number;
  /** Butir yang punya lebih dari satu calon (tidak ditebak). */
  ambigu: number;
}

export function cocokkanImporKeRenaksi(
  groups: readonly ImporGroupMin[],
  renaksiRows: readonly RenaksiCocokRow[],
  varian: 'STANDAR' | 'DIREKTUR' | 'CUSTOM' = 'STANDAR',
): HasilCocokImpor {
  const peta = new Map<string, number>();
  let total = 0;
  let ambigu = 0;
  if (varian === 'CUSTOM') return { peta, cocok: 0, total: 0, ambigu: 0 };

  // Hitung pemakaian tiap baris Renaksi dan tiap butir impor.
  const calonPerButir = new Map<string, RenaksiCocokRow[]>();
  const pemakaian = new Map<number, number>();
  groups.forEach((g, gi) => {
    g.rhkList.forEach((r, ri) => {
      total++;
      const k = kunciBarisRenaksi(r.rhk, r.indikator);
      let calon = renaksiRows.filter(x => kunciBarisRenaksi(x.rhk, x.indikator) === k);
      if (calon.length > 1 && varian === 'STANDAR' && (g.rhk_intervensi ?? '').trim()) {
        const atas = rapikanNamaEntitas(g.rhk_intervensi ?? '').toLowerCase();
        const persempit = calon.filter(x =>
          rapikanNamaEntitas(x.parent ?? '').toLowerCase() === atas
          || rapikanNamaEntitas(x.nama ?? '').toLowerCase() === atas);
        if (persempit.length === 1) calon = persempit;
      }
      calonPerButir.set(`${gi}:${ri}`, calon);
      if (calon.length === 1) pemakaian.set(calon[0].renaksi_id, (pemakaian.get(calon[0].renaksi_id) ?? 0) + 1);
    });
  });

  groups.forEach((g, gi) => {
    g.rhkList.forEach((_r, ri) => {
      const key = `${gi}:${ri}`;
      const calon = calonPerButir.get(key) ?? [];
      if (calon.length === 0) return;
      if (calon.length > 1) { ambigu++; return; }
      const id = calon[0].renaksi_id;
      // Satu baris Renaksi hanya boleh dipakai satu butir impor.
      if ((pemakaian.get(id) ?? 0) !== 1) { ambigu++; return; }
      peta.set(key, id);
    });
  });

  return { peta, cocok: peta.size, total, ambigu };
}
