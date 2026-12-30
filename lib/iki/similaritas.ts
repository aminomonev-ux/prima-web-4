// lib/iki/similaritas.ts — normalisasi teks & calon "Mirip" cek IKI vs Renaksi.
// MURNI, aman-klien. Tidak pernah menautkan; hanya menyarankan calon dengan skor + alasan.
// Konsep: docs/konsep/pk/CONCEPT-pk-buat-otomatis-pj.md §4.

import type { RenaksiImportRow } from '@/app/(dashboard)/iki/_lib/types';

export interface CalonMirip {
  renaksi_id: number;
  skor: number;
  alasan: string[];
  pj_id: number | null;
  unit_pj: string | null;
}

export interface PenguatPj {
  pj_id: number | null;
  unit_kerja: string | null;
}

/**
 * Normalisasi teks IKI: huruf kecil, buang penanda matriks (***), nomor urut,
 * tanda baca, dan spasi berlebih. Isi di dalam kurung dipertahankan; hasil berupa
 * himpunan kata terurut sehingga urutan kata & singkatan dalam kurung tidak berpengaruh.
 */
export function normalTeksIki(s: string): string {
  let t = (s ?? '').toLowerCase();
  t = t.replace(/\*\*\*/g, ' ');
  t = t.replace(/(^|\s)\(\d{1,2}\)(?=\s|$)/g, ' ');
  t = t.replace(/(^|\s)\d{1,2}\s*[.)](?=\s|$)/g, ' ');
  t = t.replace(/(^|\s)[a-z]\s*[.)](?=\s|$)/g, ' ');
  t = t.replace(/[^a-z0-9]+/g, ' ').trim();
  const tokens = [...new Set(t.split(/\s+/).filter(Boolean))];
  return tokens.sort().join(' ');
}

const tokenSet = (s: string): Set<string> => new Set(normalTeksIki(s).split(' ').filter(Boolean));

function kemiripan(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const w of a) if (b.has(w)) inter += 1;
  const dice = (2 * inter) / (a.size + b.size);
  const contain = inter / Math.min(a.size, b.size);
  const containScore = contain >= 0.8 && Math.min(a.size, b.size) >= 2 ? 0.75 + 0.1 * contain : 0;
  return Math.max(dice, containScore);
}

const rapikan = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

/**
 * Cari baris Renaksi yang teksnya mirip dengan kartu. Tidak pernah menautkan.
 * Penguat PJ: PJ sama menaikkan skor lebih besar; satu unit kerja yang sama juga menaikkan.
 * Calon dari unit lain tetap muncul, hanya diurut belakang.
 */
export function cariMirip(
  kartu: { rhk: string; indikator: string },
  renaksi: readonly RenaksiImportRow[],
  opsi: { penguat?: PenguatPj | null; batas?: number; ambang?: number } = {},
): CalonMirip[] {
  const ambang = opsi.ambang ?? 0.55;
  const batas = opsi.batas ?? 5;
  const penguat = opsi.penguat ?? null;
  const kR = tokenSet(kartu.rhk);
  const kI = tokenSet(kartu.indikator);
  const out: CalonMirip[] = [];

  for (const row of renaksi) {
    const sR = kemiripan(kR, tokenSet(row.rhk));
    const sI = kemiripan(kI, tokenSet(row.indikator));
    const skorTeks = 0.45 * sR + 0.55 * sI;
    if (skorTeks < ambang) continue;

    let skor = skorTeks;
    const alasan = [`teks mirip ${Math.round(skorTeks * 100)}%`];
    if (penguat) {
      if (penguat.pj_id != null && row.pj_id != null && penguat.pj_id === row.pj_id) {
        skor = Math.min(1, skor + 0.15);
        alasan.push(`PJ sama: ${row.pj_nama ?? `#${row.pj_id}`}`);
      } else if (penguat.unit_kerja && row.unit_pj && rapikan(penguat.unit_kerja) === rapikan(row.unit_pj)) {
        skor = Math.min(1, skor + 0.08);
        alasan.push(`satu rantai unit: ${row.unit_pj}`);
      }
    }
    out.push({
      renaksi_id: row.renaksi_id,
      skor: Math.round(skor * 1000) / 1000,
      alasan,
      pj_id: row.pj_id ?? null,
      unit_pj: row.unit_pj ?? null,
    });
  }

  return out
    .sort((a, b) => b.skor - a.skor || a.renaksi_id - b.renaksi_id)
    .slice(0, Math.max(0, batas));
}
