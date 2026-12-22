// Aturan MURNI passphrase Super Admin: panjang, ambang salah, dan beku berlipat.
// Aman-klien (tanpa DB / next/headers) — dipakai gerbang, panel, dan uji.
export const PASSPHRASE_MIN = 12;
export const PASSPHRASE_MAKS = 128;
export const BATAS_SALAH_PASSPHRASE = 5;
export const BEKU_DASAR_MENIT = 15;
export const BEKU_MAKS_MENIT = 1440;
/** Lama Admin Panel terbuka tanpa ditanya lagi (sliding, diperpanjang tiap permintaan panel). */
export const MENIT_BUKA_ADMIN = 15;

export function periksaPassphraseBaru(passphrase: string): string | null {
  if (passphrase.length < PASSPHRASE_MIN) return `Passphrase minimal ${PASSPHRASE_MIN} karakter.`;
  if (passphrase.length > PASSPHRASE_MAKS) return `Passphrase maksimal ${PASSPHRASE_MAKS} karakter.`;
  if (!/[A-Za-z]/.test(passphrase) || !/[0-9]/.test(passphrase)) {
    return 'Passphrase harus memuat huruf dan angka.';
  }
  return null;
}

/** Beku sesudah salah ke-5 pertama 15 menit, lalu berlipat dua sampai 24 jam. */
export function menitBekuUntuk(bekuKe: number): number {
  const n = Math.max(0, Math.floor(Number.isFinite(bekuKe) ? bekuKe : 0));
  return Math.min(BEKU_DASAR_MENIT * 2 ** n, BEKU_MAKS_MENIT);
}

export interface LangkahSalah {
  gagal: number;
  bekuKe: number;
  dikunci: boolean;
  menitBeku: number;
  sisaSebelumBeku: number;
}

export function langkahSesudahSalah(gagalSebelum: number, bekuKeSebelum: number): LangkahSalah {
  const gagal = Math.max(0, Math.floor(Number.isFinite(gagalSebelum) ? gagalSebelum : 0)) + 1;
  const bekuKeLama = Math.max(0, Math.floor(Number.isFinite(bekuKeSebelum) ? bekuKeSebelum : 0));
  const sisa = gagal % BATAS_SALAH_PASSPHRASE;
  if (sisa === 0) {
    return { gagal, bekuKe: bekuKeLama + 1, dikunci: true, menitBeku: menitBekuUntuk(bekuKeLama), sisaSebelumBeku: 0 };
  }
  return { gagal, bekuKe: bekuKeLama, dikunci: false, menitBeku: 0, sisaSebelumBeku: BATAS_SALAH_PASSPHRASE - sisa };
}

export function sisaMenitBeku(kunciSampaiMs: number | null, sekarangMs: number): number {
  if (kunciSampaiMs == null || kunciSampaiMs <= sekarangMs) return 0;
  return Math.max(1, Math.ceil((kunciSampaiMs - sekarangMs) / 60_000));
}
