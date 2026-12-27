// lib/kinerja/total-kelompok.ts — baris total kelompok rekening (RKO & Realisasi).
// PURE: nominal dijumlah dari anggota, persen diturunkan ulang dari total itu.

import type { SskMonths } from '@/app/(dashboard)/kinerja/_types';
import { MONTHS_KEYS } from '@/app/(dashboard)/kinerja/_utils';
import { hitungTurunanRko } from './gabung-rko';

export interface BarisKelompokRko {
  pagu?: number | null;
  months?: Partial<SskMonths> | null;
}

export type TotalKelompokRko = Pick<ReturnType<typeof hitungTurunanRko>, 'months_pct' | 'total' | 'total_pct'> & {
  pagu: number;
  months: SskMonths;
};

export function totalKelompokRko(anak: readonly BarisKelompokRko[]): TotalKelompokRko {
  const pagu = anak.reduce((s, r) => s + (Number(r.pagu) || 0), 0);
  const months = MONTHS_KEYS.reduce((acc, m) => {
    acc[m] = anak.reduce((s, r) => s + (Number(r.months?.[m]) || 0), 0);
    return acc;
  }, {} as SskMonths);
  return { pagu, months, ...hitungTurunanRko(pagu, months) };
}

export const PREFIX_SUBTOTAL_KELOMPOK = 'Subtotal kelompok: ';

export const labelSubtotalKelompok = (nama: string): string => `${PREFIX_SUBTOTAL_KELOMPOK}${nama}`;

export const adalahLabelSubtotalKelompok = (v: unknown): boolean =>
  typeof v === 'string' && v.startsWith(PREFIX_SUBTOTAL_KELOMPOK);
