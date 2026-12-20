// lib/security/blokir-ip.ts — aturan blokir IP (murni, aman-klien). Server: blokir-data.ts.
// Ambang bawaan & daftar IP dikecualikan bisa ditimpa lewat app_config `blokir_ip_atur` (repo ini publik).
import { z } from 'zod';

const EntriDikecualikan = z.string().trim().min(1).max(45);

export const PolaBlokirSchema = z.object({
  aktif: z.boolean(),
  ambangGagal: z.number().int().min(2).max(1000),
  jendelaMenit: z.number().int().min(1).max(1440),
  lamaBlokirMenit: z.number().int().min(1).max(43200),
  /** IP persis atau CIDR IPv4 (mis. 10.67.43.0/24) yang tidak pernah diblokir. */
  dikecualikan: z.array(EntriDikecualikan).default([]),
});
export type PolaBlokir = z.infer<typeof PolaBlokirSchema>;

export const BLOKIR_BAWAAN: PolaBlokir = {
  aktif: true, ambangGagal: 10, jendelaMenit: 10, lamaBlokirMenit: 30, dikecualikan: [],
};

export const KUNCI_ATUR_BLOKIR = 'blokir_ip_atur';

const RE_IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const RE_CIDR4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}\/(3[0-2]|[12]?\d)$/;

/** Bentuk baku: buang spasi, kecilkan huruf, lepas pemetaan IPv4 `::ffff:`. */
export function rapikanIp(ip: string): string {
  return (ip ?? '').trim().toLowerCase().replace(/^::ffff:(?=\d{1,3}(?:\.\d{1,3}){3}$)/, '');
}

export function ipSah(ip: string): boolean {
  const s = ip.trim();
  if (!s || s.length > 45) return false;
  if (RE_IPV4.test(s)) return true;
  if (!s.includes(':')) return false;
  // IPv6: cukup satu penanda, tanpa spasi/kurung; validasi penuh ada di parser MySQL.
  return /^[0-9a-fA-F:]+$/.test(s) && s.split('::').length <= 2;
}

export function entriDikecualikanSah(e: string): boolean {
  const s = e.trim();
  return ipSah(s) || RE_CIDR4.test(s);
}

export function bacaPolaBlokir(raw: unknown): PolaBlokir {
  if (typeof raw !== 'string' || !raw.trim()) return BLOKIR_BAWAAN;
  try {
    const parsed = JSON.parse(raw);
    const p = PolaBlokirSchema.safeParse({ ...BLOKIR_BAWAAN, ...(parsed && typeof parsed === 'object' ? parsed : {}) });
    if (!p.success) return BLOKIR_BAWAAN;
    return { ...p.data, dikecualikan: p.data.dikecualikan.filter(entriDikecualikanSah) };
  } catch {
    return BLOKIR_BAWAAN;
  }
}

function ipv4KeAngka(ip: string): number | null {
  if (!RE_IPV4.test(ip)) return null;
  return ip.split('.').reduce((n, o) => ((n << 8) | Number(o)) >>> 0, 0);
}

function cocokCidr4(ip: string, cidr: string): boolean {
  if (!RE_CIDR4.test(cidr)) return false;
  const [basis, prefixTeks] = cidr.split('/');
  const a = ipv4KeAngka(ip);
  const b = ipv4KeAngka(basis);
  if (a === null || b === null) return false;
  const prefix = Number(prefixTeks);
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (a & mask) === (b & mask);
}

/** Apakah IP ada di daftar pengecualian (IP persis atau CIDR IPv4). IPv4 dipetakan `::ffff:` ikut cocok. */
export function ipDikecualikan(ip: string, daftar: readonly string[]): boolean {
  const bersih = rapikanIp(ip);
  if (!bersih || !daftar.length) return false;
  for (const e of daftar) {
    const d = rapikanIp(e);
    if (!d) continue;
    if (d === bersih) return true;
    if (cocokCidr4(bersih, d)) return true;
  }
  return false;
}

/** Alamat yang TIDAK boleh diblokir: tak dikenal, loopback, atau tidak sah. */
export function alasanTakBisaDiblokir(ip: string): string | null {
  const s = rapikanIp(ip);
  if (!s || s === 'unknown') return 'Alamat IP tidak diketahui. Blokir per IP butuh alamat IP asli (lihat TRUST_PROXY_HEADERS).';
  if (!ipSah(s)) return 'Alamat IP tidak sah.';
  if (s === '::1' || s.startsWith('127.')) return 'Alamat loopback (mesin server sendiri) tidak bisa diblokir.';
  return null;
}

/** Blokir ditolak aturan pengecualian; route memakainya untuk membalas 400, bukan 500. */
export class BlokirDitolakError extends Error {
  constructor(pesan: string) { super(pesan); this.name = 'BlokirDitolakError'; }
}

/** Alasan penolakan blokir yang berasal dari konfigurasi + fakta sesi SA (murni, bisa diuji). */
export function alasanPengecualian(ip: string, atur: Pick<PolaBlokir, 'dikecualikan'>, adaSesiSuperAdmin: boolean): string | null {
  const dasar = alasanTakBisaDiblokir(ip);
  if (dasar) return dasar;
  if (ipDikecualikan(ip, atur.dikecualikan)) return 'Alamat IP ini ada di daftar pengecualian (blokir_ip_atur.dikecualikan).';
  if (adaSesiSuperAdmin) return 'Alamat IP ini sedang dipakai sesi aktif Super Admin.';
  return null;
}

/** Penahan log: benar paling banyak sekali per `jedaMs` untuk tiap kunci. Dipakai agar percobaan berulang
 *  dari IP terblokir tidak membanjiri audit_log. */
export function buatPenahanLog(jedaMs: number, batasEntri = 5000) {
  const terakhir = new Map<string, number>();
  return function bolehCatat(kunci: string, sekarangMs: number): boolean {
    if (terakhir.size > batasEntri) {
      const kedaluwarsa = sekarangMs - jedaMs;
      for (const [k, t] of terakhir) if (t <= kedaluwarsa) terakhir.delete(k);
    }
    const t = terakhir.get(kunci);
    if (t !== undefined && sekarangMs - t < jedaMs) return false;
    terakhir.set(kunci, sekarangMs);
    return true;
  };
}

export function menitTersisa(sampaiMs: number | null, sekarangMs: number): number {
  if (sampaiMs == null) return 0;
  return Math.max(0, Math.ceil((sampaiMs - sekarangMs) / 60000));
}

export type SumberBlokir = 'OTOMATIS' | 'MANUAL';

export function kalimatBlokir(ip: string, alasan: string, lamaMenit: number | null): string {
  const lama = lamaMenit == null ? 'sampai dicabut' : `${lamaMenit} menit`;
  return `IP ${ip} diblokir (${lama}): ${alasan}`.slice(0, 255);
}
