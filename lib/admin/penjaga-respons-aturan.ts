// lib/admin/penjaga-respons-aturan.ts — aturan murni Penjaga Responsif: pengaturan tindakan, rencana per dugaan,
// pelonggaran A8, dan kalimat. DB/eksekusi ada di `penjaga-respons-data.ts`.
// Konsep: docs/konsep/sistem/CONCEPT-penjaga-respons-otomatis.md §3–§6.
// Tahap 1: semua rencana dicatat sebagai RENCANA; belum ada eksekusi otomatis.
import { z } from 'zod';
import { rapikanIp, ipSah } from '@/lib/security/blokir-ip';
import type { KodeAturan } from '@/lib/admin/penjaga-aturan';

export const KODE_TINDAKAN = ['A1a', 'A1b', 'A2', 'A4', 'A5', 'A6'] as const;
export type KodeTindakan = typeof KODE_TINDAKAN[number];

/** Aturan yang punya tindakan otomatis sungguhan (A1a hanya catatan "sudah ditangani kunci akun"). */
export const KODE_DITINDAK = ['A1b', 'A2', 'A4', 'A5', 'A6'] as const;
export type KodeDitindak = typeof KODE_DITINDAK[number];

export const JENIS_TINDAKAN = ['BLOKIR_IP', 'KUNCI_AKUN', 'LOGOUT_PAKSA', 'TAHAN_FITUR', 'CATAT_SAJA'] as const;
export type JenisTindakan = typeof JENIS_TINDAKAN[number];

export const MODE_TINDAKAN = ['LAPOR', 'AKTIF'] as const;
export type ModeTindakan = typeof MODE_TINDAKAN[number];

export const STATUS_TINDAKAN = ['RENCANA', 'AKTIF', 'SELESAI', 'DICABUT'] as const;
export type StatusTindakan = typeof STATUS_TINDAKAN[number];

export const KUNCI_ATUR_TINDAKAN = 'penjaga_tindakan_atur';

export const LABEL_JENIS_TINDAKAN: Record<JenisTindakan, string> = {
  BLOKIR_IP: 'Blokir IP',
  KUNCI_AKUN: 'Kunci akun',
  LOGOUT_PAKSA: 'Paksa logout',
  TAHAN_FITUR: 'Tahan fitur',
  CATAT_SAJA: 'Catat saja',
};

const AturanTindakan = (jenis: JenisTindakan) => z.object({
  aktif: z.boolean(),
  jenis: z.literal(jenis).default(jenis),
  lamaMenit: z.number().int().min(1, 'Lama minimal 1 menit').max(1440, 'Lama paling banyak 1440 menit (24 jam)'),
});

export const PenjagaTindakanAturSchema = z.object({
  mode: z.enum(MODE_TINDAKAN),
  aturan: z.object({
    A1b: AturanTindakan('BLOKIR_IP'),
    A2: AturanTindakan('KUNCI_AKUN'),
    A4: AturanTindakan('TAHAN_FITUR'),
    A5: AturanTindakan('TAHAN_FITUR'),
    A6: AturanTindakan('KUNCI_AKUN'),
  }),
  eskalasi: z.object({
    lipat: z.number().int().min(1).max(10),
    jendelaJam: z.number().int().min(1).max(720),
    maksMenit: z.number().int().min(1).max(43200),
  }),
});
export type PenjagaTindakanAtur = z.infer<typeof PenjagaTindakanAturSchema>;

export const PENJAGA_TINDAKAN_BAWAAN: PenjagaTindakanAtur = {
  mode: 'LAPOR',
  aturan: {
    A1b: { aktif: true, jenis: 'BLOKIR_IP', lamaMenit: 30 },
    A2: { aktif: true, jenis: 'KUNCI_AKUN', lamaMenit: 15 },
    A4: { aktif: true, jenis: 'TAHAN_FITUR', lamaMenit: 15 },
    A5: { aktif: true, jenis: 'TAHAN_FITUR', lamaMenit: 15 },
    A6: { aktif: true, jenis: 'KUNCI_AKUN', lamaMenit: 15 },
  },
  eskalasi: { lipat: 2, jendelaJam: 24, maksMenit: 1440 },
};

function salinAtur(a: PenjagaTindakanAtur): PenjagaTindakanAtur {
  return structuredClone(a);
}

function gabungBawaan(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const o = raw as Record<string, unknown>;
  const a = o.aturan && typeof o.aturan === 'object' && !Array.isArray(o.aturan)
    ? o.aturan as Record<string, unknown> : {};
  const e = o.eskalasi && typeof o.eskalasi === 'object' && !Array.isArray(o.eskalasi)
    ? o.eskalasi as Record<string, unknown> : {};
  return {
    ...PENJAGA_TINDAKAN_BAWAAN,
    ...o,
    aturan: Object.fromEntries(KODE_DITINDAK.map((k) => {
      const isi = a[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) ? a[k] as Record<string, unknown> : {};
      return [k, { ...PENJAGA_TINDAKAN_BAWAAN.aturan[k], ...isi }];
    })),
    eskalasi: { ...PENJAGA_TINDAKAN_BAWAAN.eskalasi, ...e },
  };
}

/** Isian kosong/rusak/tidak lengkap = bawaan aman (mode LAPOR), bukan galat. */
export function bacaAturTindakan(raw: unknown): PenjagaTindakanAtur {
  let isi: unknown = raw;
  if (typeof raw === 'string') {
    if (!raw.trim()) return salinAtur(PENJAGA_TINDAKAN_BAWAAN);
    try { isi = JSON.parse(raw); } catch { return salinAtur(PENJAGA_TINDAKAN_BAWAAN); }
  }
  const p = PenjagaTindakanAturSchema.safeParse(gabungBawaan(isi));
  return p.success ? p.data : salinAtur(PENJAGA_TINDAKAN_BAWAAN);
}

/** Kalimat lama → baru untuk audit `PENJAGA_ATURAN_UBAH` — hanya yang berubah. */
export function bedaTindakan(lama: PenjagaTindakanAtur, baru: PenjagaTindakanAtur): string[] {
  const out: string[] = [];
  if (lama.mode !== baru.mode) out.push(`mode ${lama.mode} → ${baru.mode}`);
  for (const k of KODE_DITINDAK) {
    const a = lama.aturan[k], b = baru.aturan[k];
    if (a.aktif !== b.aktif) out.push(`${k} tindakan ${b.aktif ? 'DINYALAKAN' : 'DIMATIKAN'}`);
    if (a.jenis !== b.jenis) out.push(`${k} jenis ${a.jenis} → ${b.jenis}`);
    if (a.lamaMenit !== b.lamaMenit) out.push(`${k} lama ${a.lamaMenit} → ${b.lamaMenit} menit`);
  }
  if (lama.eskalasi.lipat !== baru.eskalasi.lipat) out.push(`lipat eskalasi ${lama.eskalasi.lipat} → ${baru.eskalasi.lipat}`);
  if (lama.eskalasi.jendelaJam !== baru.eskalasi.jendelaJam) out.push(`jendela eskalasi ${lama.eskalasi.jendelaJam} → ${baru.eskalasi.jendelaJam} jam`);
  if (lama.eskalasi.maksMenit !== baru.eskalasi.maksMenit) out.push(`batas eskalasi ${lama.eskalasi.maksMenit} → ${baru.eskalasi.maksMenit} menit`);
  return out;
}

/**
 * A8 — perubahan pengaturan tindakan yang MELONGGARKAN: mode AKTIF kembali ke LAPOR, tindakan aturan dimatikan,
 * tahanan diperpendek, eskalasi dilonggarkan (batas naik, jendela naik, lipat turun). Mengetatkan tidak dihitung.
 */
export function longgarTindakan(lama: PenjagaTindakanAtur, baru: PenjagaTindakanAtur): string[] {
  const out: string[] = [];
  if (lama.mode === 'AKTIF' && baru.mode === 'LAPOR') out.push('mode AKTIF → LAPOR');
  for (const k of KODE_DITINDAK) {
    const a = lama.aturan[k], b = baru.aturan[k];
    if (a.aktif && !b.aktif) out.push(`${k} tindakan dimatikan`);
    if (b.lamaMenit < a.lamaMenit) out.push(`${k} lama ${a.lamaMenit} → ${b.lamaMenit} menit`);
  }
  if (baru.eskalasi.maksMenit > lama.eskalasi.maksMenit) {
    out.push(`batas eskalasi ${lama.eskalasi.maksMenit} → ${baru.eskalasi.maksMenit} menit`);
  }
  if (baru.eskalasi.jendelaJam > lama.eskalasi.jendelaJam) {
    out.push(`jendela eskalasi ${lama.eskalasi.jendelaJam} → ${baru.eskalasi.jendelaJam} jam`);
  }
  if (baru.eskalasi.lipat < lama.eskalasi.lipat) {
    out.push(`lipat eskalasi ${lama.eskalasi.lipat} → ${baru.eskalasi.lipat}`);
  }
  return out;
}

const RE_LONGGAR = /^\[MELONGGARKAN: ([^\]]*)\] /;

/** Penanda pelonggaran di depan kalimat, bentuk yang sama dengan `detailAturUbah` (dibaca A8). */
export function detailTindakanUbah(beda: readonly string[], longgar: readonly string[]): string {
  const awal = longgar.length ? `[MELONGGARKAN: ${longgar.join('; ').replace(/\]/g, ')')}] ` : '';
  return `${awal}Pengaturan tindakan Penjaga: ${beda.join('; ')}`.slice(0, 2000);
}

export function isiLonggarTindakan(detail: string | null): string | null {
  return RE_LONGGAR.exec(detail ?? '')?.[1] ?? null;
}

// ─── Rencana tindakan per dugaan (§3) ───────────────────────────────────────

export interface FaktaTindakan {
  user_id: number | null;
  username: string | null;
  /** A2/A6: peran akun target (SUPER_ADMIN tidak pernah dikunci otomatis). */
  peran?: string | null;
  /** A1a: akun sedang terkunci akun (users.locked_until > NOW()). */
  terkunci?: boolean;
  /** A1b: satu IP sah yang dipakai semua kegagalan; null bila banyak/tidak dikenal. */
  ip?: string | null;
  /** A1b: alasan IP tidak boleh diblokir (dikecualikan, loopback, sesi SA aktif). */
  tolakIp?: string | null;
  /** A1b: rincian dugaan untuk kalimat alasan. */
  rinci?: string;
  /** A6: fitur penyalahgunaan terkait. */
  fitur?: string | null;
}

export interface RencanaTindakan {
  kode: KodeTindakan;
  jenis: JenisTindakan;
  sasaran: string;
  fitur: string | null;
  alasan: string;
  lamaMenit: number;
}

const potong = (s: string, n: number) => s.trim().slice(0, n);

function sasaranAkun(f: FaktaTindakan): string | null {
  if (f.user_id != null) return `user:${f.user_id}`;
  const nama = f.username?.trim();
  return nama ? potong(`akun:${nama}`, 100) : null;
}

function kalimatLapor(kode: string, sebab: string): string {
  return potong(`${kode}: lapor saja — ${sebab}`, 255);
}

function kalimatA1bLapor(sebab: string): string {
  return kalimatLapor('A1b', sebab);
}

/** IP tunggal yang sah dari semua baris kegagalan; selain itu null beserta alasannya. */
export function ipTunggal(daftar: readonly (string | null | undefined)[]): { ip: string | null; rinci: string } {
  if (!daftar.length) return { ip: null, rinci: 'tidak ada baris gagal login' };
  const sah = new Set<string>();
  let takDikenal = 0;
  for (const mentah of daftar) {
    const ip = rapikanIp(String(mentah ?? ''));
    if (!ip || ip === 'unknown' || !ipSah(ip)) { takDikenal++; continue; }
    sah.add(ip);
  }
  if (takDikenal) return { ip: null, rinci: 'ada IP tidak dikenal' };
  if (sah.size !== 1) return { ip: null, rinci: `${sah.size} IP berbeda` };
  return { ip: [...sah][0], rinci: '' };
}

/** A6: petakan jenis audit penyalahgunaan ke nama fitur yang bisa ditahan (null = tidak bisa ditentukan). */
export function fiturPenyalahgunaan(eventTypes: readonly string[]): string | null {
  if (eventTypes.some((e) => e.startsWith('RIMA_'))) return 'penyalahgunaan:rima';
  if (eventTypes.some((e) => e.startsWith('PROMOTION_'))) return 'penyalahgunaan:promosi';
  if (eventTypes.some((e) => e === 'BRUTE_FORCE')) return 'penyalahgunaan:masuk';
  return null;
}

/** Lama tindakan sesudah eskalasi: lama sebelumnya × lipat, minimal lama bawaan, maksimal batas eskalasi. */
export function lamaEskalasi(
  baseMenit: number, lamaSebelum: number | null, eskalasi: PenjagaTindakanAtur['eskalasi'],
): number {
  if (lamaSebelum == null || !Number.isFinite(lamaSebelum) || lamaSebelum <= 0) return baseMenit;
  return Math.min(Math.max(baseMenit, Math.floor(lamaSebelum) * eskalasi.lipat), eskalasi.maksMenit);
}

/**
 * Rencana untuk satu dugaan. Null = aturan itu tidak ditindak (A3/A7/A8), tindakannya dimatikan, atau
 * sasarannya tidak bisa ditentukan. Mode tidak mengubah rencana; mode menentukan eksekusi di lapisan data.
 */
export function rencanaUntuk(kode: KodeAturan, atur: PenjagaTindakanAtur, f: FaktaTindakan): RencanaTindakan | null {
  if (kode === 'A1a') {
    if (!f.terkunci) return null;
    const sasaran = sasaranAkun(f);
    if (!sasaran) return null;
    return {
      kode, jenis: 'CATAT_SAJA', sasaran, fitur: null,
      alasan: 'A1a: sudah ditangani kunci akun', lamaMenit: 15,
    };
  }
  if (!(KODE_DITINDAK as readonly string[]).includes(kode)) return null;
  const k = kode as KodeDitindak;
  const a = atur.aturan[k];
  if (!a.aktif) return null;
  const sasaranAkunIni = sasaranAkun(f);

  if (k === 'A1b') {
    const ip = f.ip ? rapikanIp(f.ip) : null;
    if (f.tolakIp) {
      return {
        kode: k, jenis: 'CATAT_SAJA', sasaran: potong(ip ? `ip:${ip}` : 'ip:banyak', 100), fitur: null,
        alasan: kalimatA1bLapor(f.tolakIp), lamaMenit: a.lamaMenit,
      };
    }
    if (!ip) {
      return {
        kode: k, jenis: 'CATAT_SAJA', sasaran: 'ip:banyak', fitur: null,
        alasan: kalimatA1bLapor(f.rinci || 'kegagalan datang dari banyak IP atau IP tidak dikenal'), lamaMenit: a.lamaMenit,
      };
    }
    const rinci = f.rinci ? ` (${f.rinci})` : '';
    return {
      kode: k, jenis: a.jenis, sasaran: potong(ip, 100), fitur: null,
      alasan: potong(`A1b: blokir IP ${a.lamaMenit} menit${rinci}`, 255), lamaMenit: a.lamaMenit,
    };
  }

  if (k === 'A2') {
    if (!sasaranAkunIni) return null;
    if (f.peran === 'SUPER_ADMIN') {
      return {
        kode: k, jenis: 'CATAT_SAJA', sasaran: sasaranAkunIni, fitur: null,
        alasan: kalimatLapor(k, 'akun Super Admin tidak ditindak otomatis'), lamaMenit: a.lamaMenit,
      };
    }
    return {
      kode: k, jenis: a.jenis, sasaran: sasaranAkunIni, fitur: null,
      alasan: potong(`A2: kunci akun + paksa logout ${a.lamaMenit} menit`, 255), lamaMenit: a.lamaMenit,
    };
  }

  if (k === 'A4') {
    return {
      kode: k, jenis: a.jenis, sasaran: 'fitur:wewenang', fitur: 'wewenang',
      alasan: potong(`A4: tahan fitur wewenang ${a.lamaMenit} menit`, 255), lamaMenit: a.lamaMenit,
    };
  }

  if (k === 'A5') {
    return {
      kode: k, jenis: a.jenis, sasaran: 'fitur:sakelar', fitur: 'sakelar',
      alasan: potong(`A5: tahan fitur sakelar ${a.lamaMenit} menit`, 255), lamaMenit: a.lamaMenit,
    };
  }

  if (!sasaranAkunIni) return null;
  if (f.peran === 'SUPER_ADMIN') {
    return {
      kode: 'A6', jenis: 'CATAT_SAJA', sasaran: sasaranAkunIni, fitur: null,
      alasan: kalimatLapor('A6', 'akun Super Admin tidak ditindak otomatis'), lamaMenit: a.lamaMenit,
    };
  }
  const fitur = f.fitur ? potong(f.fitur, 50) : null;
  return {
    kode: 'A6', jenis: a.jenis, sasaran: sasaranAkunIni, fitur,
    alasan: potong(`A6: kunci akun + paksa logout${fitur ? ` + tahan fitur ${fitur}` : ''} ${a.lamaMenit} menit`, 255),
    lamaMenit: a.lamaMenit,
  };
}

export function kalimatTindakan(p: {
  id?: number; kode: string; jenis: string; sasaran: string; alasan: string;
  mode: ModeTindakan; status: StatusTindakan;
}): string {
  const status = p.status === 'RENCANA' && p.mode === 'LAPOR' ? 'RENCANA (LAPOR)' : p.status;
  const id = p.id ? ` (#${p.id})` : '';
  return `${status} ${p.jenis} ${p.sasaran} · ${p.alasan}${id}`.slice(0, 2000);
}

export function kalimatLoncengTindakan(p: {
  kode: string; alasan: string; sasaran: string; status?: StatusTindakan;
}): string {
  const awal = !p.status || p.status === 'RENCANA' ? 'rencana'
    : p.status === 'AKTIF' ? 'tindakan' : 'catatan';
  return `${awal} ${p.kode} — ${p.alasan} [${p.sasaran}]`.slice(0, 220);
}
