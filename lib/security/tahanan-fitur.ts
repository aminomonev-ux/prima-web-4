// lib/security/tahanan-fitur.ts — tahan fitur sementara oleh Penjaga Responsif (TAHAN_FITUR A4/A5, fitur A6).
// Membaca `penjaga_tindakan` berstatus AKTIF yang `sampai > NOW()`; cache 15 detik seperti `blokir-data.ts`.
// Tahanan TIDAK menahan aksi Super Admin maupun aksi SISTEM (konsep §6.6).
import { NextResponse } from 'next/server';
import { sql, type Penanya } from '@/lib/data/db';

export const SEGAR_TAHANAN_MS = 15_000;

export interface TahananFitur { fitur: string; sampai: string; alasan: string }

let cache: { pada: number; peta: Map<string, TahananFitur> } | null = null;

/** Buang cache tahanan (dipanggil sesudah tahanan dibuat/dicabut). */
export function invalidasiTahanan() { cache = null; }

async function muatTahanan(pen: Penanya): Promise<Map<string, TahananFitur>> {
  const now = Date.now();
  if (pen === sql && cache && now - cache.pada < SEGAR_TAHANAN_MS) return cache.peta;
  const peta = new Map<string, TahananFitur>();
  try {
    const rows = await pen`
      SELECT fitur, DATE_FORMAT(sampai, '%Y-%m-%d %H:%i:%s') AS sampai, alasan
        FROM penjaga_tindakan
       WHERE status = 'AKTIF' AND fitur IS NOT NULL AND sampai > NOW()
       ORDER BY sampai DESC` as Array<{ fitur: string; sampai: string; alasan: string }>;
    for (const r of rows) {
      const f = String(r.fitur);
      if (!peta.has(f)) peta.set(f, { fitur: f, sampai: String(r.sampai), alasan: String(r.alasan) });
    }
  } catch { /* tabel belum ada (migrasi belum jalan) = tidak ada tahanan, aplikasi tetap jalan */ }
  if (pen === sql) cache = { pada: now, peta };
  return peta;
}

/** Tahanan aktif untuk satu nama fitur, atau null. */
export async function fiturDitahan(fitur: string): Promise<TahananFitur | null> {
  const peta = await muatTahanan(sql);
  return peta.get(fitur) ?? null;
}

/** Semua tahanan aktif (untuk uji/panel). */
export async function daftarTahananFitur(): Promise<TahananFitur[]> {
  return [...(await muatTahanan(sql)).values()];
}

const FITUR_LABEL: Record<string, string> = {
  wewenang: 'Perubahan wewenang',
  sakelar: 'Perubahan sakelar',
  'penyalahgunaan:rima': 'Pertanyaan Rima',
  'penyalahgunaan:promosi': 'Permohonan promosi',
};

/**
 * Tolak 423 (Locked) bila fitur sedang ditahan Penjaga. Super Admin selalu lolos (tidak terkunci dari panel
 * saat insiden). Null = boleh lanjut. Semua route tulis fitur terkait wajib memanggil ini.
 */
export async function cekTahananFitur(
  fitur: string, session: { role?: string | null } | null,
): Promise<NextResponse | null> {
  if (session?.role === 'SUPER_ADMIN') return null;
  const t = await fiturDitahan(fitur);
  if (!t) return null;
  const sampaiMs = new Date(t.sampai.replace(' ', 'T')).getTime();
  const sisa = Number.isFinite(sampaiMs) ? Math.max(1, Math.ceil((sampaiMs - Date.now()) / 1000)) : 60;
  const jam = t.sampai.slice(11, 16);
  const label = FITUR_LABEL[fitur] ?? `Fitur ${fitur}`;
  return NextResponse.json({
    ok: false,
    message: `${label} ditahan sementara oleh Penjaga sampai ${jam} WIB karena ${t.alasan}.`,
  }, { status: 423, headers: { 'Retry-After': String(Math.min(sisa, 86400)) } });
}
