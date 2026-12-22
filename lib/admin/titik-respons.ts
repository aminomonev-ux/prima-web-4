// lib/admin/titik-respons.ts — titik baca respons Penjaga: id `penjaga_insiden` terakhir yang sudah diproses.
// Menerima `Penanya` sehingga bisa diuji tanpa MySQL; orkestrator tidak tahu bentuk baris `app_config`.
import type { Penanya } from '@/lib/data/db';

export const KUNCI_TITIK_RESPONS = 'penjaga_respons_titik';

export interface TitikRespons { titik: number; pertama: boolean }

/**
 * Putaran PERTAMA (baris belum ada atau rusak) mulai dari id terbaru `penjaga_insiden`, jadi dugaan lama
 * tidak diproses ulang. `pertama` = titik belum pernah tersimpan (pemanggil wajib menulisnya).
 */
export async function mulai(pen: Penanya): Promise<TitikRespons> {
  const r = await pen`SELECT value FROM app_config WHERE \`key\` = ${KUNCI_TITIK_RESPONS} LIMIT 1` as Array<{ value: unknown }>;
  if (r.length) {
    const n = Number(r[0]?.value);
    if (Number.isFinite(n) && n >= 0) return { titik: Math.floor(n), pertama: false };
  }
  const m = await pen`SELECT COALESCE(MAX(id), 0) AS m FROM penjaga_insiden` as Array<{ m: unknown }>;
  const maxId = Number(m[0]?.m ?? 0);
  return { titik: Number.isFinite(maxId) && maxId > 0 ? Math.floor(maxId) : 0, pertama: true };
}

/** Simpan titik: id dugaan terakhir yang sudah diproses (termasuk yang dilewati). */
export async function majukan(pen: Penanya, id: number): Promise<void> {
  await pen`INSERT INTO app_config (\`key\`, value) VALUES (${KUNCI_TITIK_RESPONS}, ${String(id)})
             ON DUPLICATE KEY UPDATE value = VALUES(value)`;
}
