// lib/security/jenis-audit.ts — daftar jenis peristiwa audit yang bisa dibaca SAAT JALAN.
// Konsep: docs/konsep/sistem/CONCEPT-pusat-kendali.md §5.1 (J1, J3).
//
// BERKAS DAUN: tanpa impor DB saat jalan, jadi layar `'use client'` boleh memakainya.
// Daftarnya diturunkan dari `RETENSI_PERISTIWA` — `Record<AuditEventType, …>` yang sudah
// memaksa tiap jenis digolongkan (tsc gagal bila ada yang lupa) — bukan diketik ulang.
import type { AuditEventType } from './auditlog';
import { RETENSI_PERISTIWA } from './retensi-audit';

export type { AuditEventType };

export const JENIS_AUDIT = Object.keys(RETENSI_PERISTIWA) as AuditEventType[];

const PETA_JENIS = new Set<string>(JENIS_AUDIT);

export function isJenisAudit(v: unknown): v is AuditEventType {
  return typeof v === 'string' && PETA_JENIS.has(v);
}

export const MODUL_AUDIT = [
  { kunci: 'MASUK',     label: 'Masuk & keamanan akun' },
  { kunci: 'AKSES',     label: 'Akun & hak akses' },
  { kunci: 'PROMOSI',   label: 'Promosi peran' },
  { kunci: 'SISTEM',    label: 'Sistem & pengaturan' },
  { kunci: 'BERKAS',    label: 'Berkas' },
  { kunci: 'DRIVE',     label: 'Google Drive' },
  { kunci: 'USULAN',    label: 'Usulan Kebutuhan' },
  { kunci: 'BLUD',      label: 'BLUD' },
  { kunci: 'KINERJA',   label: 'E-Anggaran' },
  { kunci: 'RENAKSI',   label: 'Rencana Aksi' },
  { kunci: 'PK',        label: 'Perjanjian Kinerja' },
  { kunci: 'IKI',       label: 'IKI' },
  { kunci: 'LKJIP',     label: 'LKJIP' },
  { kunci: 'BBA',       label: 'Buku Besar Aset' },
  { kunci: 'RIMA',      label: 'RIMA' },
] as const;

export type ModulAudit = typeof MODUL_AUDIT[number]['kunci'];

const AWALAN: readonly (readonly [string, ModulAudit])[] = [
  ['BBA_', 'BBA'], ['BLUD_', 'BLUD'], ['KINERJA_', 'KINERJA'], ['LKJIP_', 'LKJIP'],
  ['PK_', 'PK'], ['RA_', 'RENAKSI'], ['PAGU_RENAKSI_', 'RENAKSI'], ['IKI_', 'IKI'],
  ['RIMA_', 'RIMA'], ['PROMOTION_', 'PROMOSI'], ['DRIVE_', 'DRIVE'], ['FILE_', 'BERKAS'],
  ['USULAN_', 'USULAN'], ['PUTUSAN_', 'USULAN'], ['TELAAH_USULAN', 'USULAN'], ['REVIEW_BIDANG', 'USULAN'],
  ['USER_', 'AKSES'], ['ACCESS_', 'AKSES'], ['ROLE_CHANGE', 'AKSES'],
  ['LOGIN_', 'MASUK'], ['LOGOUT', 'MASUK'], ['ACCOUNT_LOCKED', 'MASUK'], ['SIGNUP', 'MASUK'],
  ['PASSWORD_', 'MASUK'], ['SESSION_', 'MASUK'], ['BRUTE_FORCE', 'MASUK'], ['EMAIL_VERIFIED', 'MASUK'],
  ['RESEND_VERIFY', 'MASUK'],
  ['CONFIG_UPDATE', 'SISTEM'], ['PEMELIHARAAN_', 'SISTEM'], ['CRON_', 'SISTEM'], ['BROADCAST', 'SISTEM'],
  ['PENJAGA_', 'SISTEM'], ['AUDIT_LOG_', 'SISTEM'], ['IP_DIBLOKIR', 'SISTEM'], ['IP_BLOKIR_', 'SISTEM'],
  ['ADMIN_PASSPHRASE_', 'MASUK'], ['ADMIN_BUKA_KUNCI', 'MASUK'], ['IP_SERVER_', 'SISTEM'],
];

/** `null` = jenis tak dikenal (nama lama yang masih ada di tabel). Uji memastikan jenis yang dikenal selalu bermodul. */
export function modulAudit(jenis: string): ModulAudit | null {
  for (const [awal, modul] of AWALAN) if (jenis.startsWith(awal)) return modul;
  return null;
}

export function jenisMilikModul(modul: ModulAudit): AuditEventType[] {
  return JENIS_AUDIT.filter((j) => modulAudit(j) === modul);
}

export function isModulAudit(v: unknown): v is ModulAudit {
  return typeof v === 'string' && MODUL_AUDIT.some((m) => m.kunci === v);
}

/** Warna lencana: penolakan/penyalahgunaan merah, keberhasilan masuk hijau, keluar abu, sisanya kuning. */
export function nadaJenisAudit(jenis: string): 'merah' | 'hijau' | 'abu' | 'kuning' {
  if (/FAILED|BLOCKED|LOCKED|DENIED|ABUSE|BAD_|BRUTE|DITOLAK|DITEMBUS/.test(jenis)) return 'merah';
  if (jenis === 'LOGIN_SUCCESS') return 'hijau';
  if (jenis === 'LOGOUT' || jenis === 'SESSION_EXPIRED') return 'abu';
  return 'kuning';
}
