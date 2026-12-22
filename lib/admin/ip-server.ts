// Catatan IP publik server — aturan MURNI (tanpa DB), dipakai route, panel, dan uji.
import { z } from 'zod';
import { ipSah, rapikanIp } from '@/lib/security/blokir-ip';

export const KUNCI_IP_SERVER = 'ip_server_publik';
export const URL_CEK_IP = 'https://www.cloudflare.com/cdn-cgi/trace';
export const MAKS_RIWAYAT_IP = 20;

const RiwayatIpSchema = z.object({
  ip: z.string(),
  pada: z.string(),
  oleh: z.string(),
});

const CatatanIpSchema = z.object({
  ip: z.string(),
  dicek_pada: z.string().nullable().default(null),
  berubah_pada: z.string().nullable().default(null),
  oleh: z.string().nullable().default(null),
  riwayat: z.array(RiwayatIpSchema).default([]),
});

export type CatatanIpServer = z.infer<typeof CatatanIpSchema>;

export function parseIpDariTrace(teks: string): string | null {
  for (const baris of teks.split(/\r?\n/)) {
    const m = /^ip=(.+)$/.exec(baris.trim());
    if (!m) continue;
    const ip = rapikanIp(m[1].trim());
    return ipSah(ip) ? ip : null;
  }
  return null;
}

export function bacaCatatanIp(mentah: unknown): CatatanIpServer | null {
  if (typeof mentah !== 'string' || !mentah.trim()) return null;
  try {
    const p = CatatanIpSchema.safeParse(JSON.parse(mentah));
    return p.success ? p.data : null;
  } catch {
    return null;
  }
}

export interface HasilCekIp {
  catatan: CatatanIpServer;
  berubah: boolean;
  sebelumnya: string | null;
}

export function catatCekIp(
  lama: CatatanIpServer | null,
  ipBaru: string,
  oleh: string,
  waktu: string,
): HasilCekIp {
  const ip = rapikanIp(ipBaru);
  if (!ipSah(ip)) throw new Error('Alamat IP hasil cek tidak sah.');
  const sebelumnya = lama?.ip ?? null;
  if (lama && lama.ip === ip) {
    return { catatan: { ...lama, dicek_pada: waktu }, berubah: false, sebelumnya };
  }
  const riwayat = [{ ip, pada: waktu, oleh }, ...(lama?.riwayat ?? [])].slice(0, MAKS_RIWAYAT_IP);
  const catatan: CatatanIpServer = {
    ip,
    dicek_pada: waktu,
    berubah_pada: lama ? waktu : null,
    oleh,
    riwayat,
  };
  return { catatan, berubah: !!lama && lama.ip !== ip, sebelumnya };
}
