// lib/kinerja/sumber.ts — aturan murni sumber E-Anggaran dinamis.
// Dipakai server (validasi, tema) dan layar (warna/gradien tab sumber).

export const POLA_KODE_SUMBER = /^[A-Z0-9_]{2,30}$/;
export const POLA_WARNA_HEX = /^#[0-9a-fA-F]{6}$/;
export const WARNA_SUMBER_BAWAAN = '#64748b';

export interface Sumber {
  kode: string;
  nama: string;
  warna: string;
  urut: number;
  aktif: boolean;
}

export interface SumberBaru {
  kode: string;
  nama: string;
  warna: string;
  urut?: number;
}

export interface UbahSumber {
  nama?: string;
  warna?: string;
  urut?: number;
  aktif?: boolean;
}

export interface TemaSumber {
  label: string;
  color: string;
  grad: string;
  gradActive: string;
}

/** Kode sumber aktif dari balasan GET /api/kinerja/sumber, urutan dipertahankan. */
export function kodeSumberAktif(daftar: unknown): string[] {
  if (!Array.isArray(daftar)) return [];
  return daftar
    .filter((s): s is { kode: string } =>
      !!s && typeof s === 'object'
      && (s as { aktif?: unknown }).aktif === true
      && typeof (s as { kode?: unknown }).kode === 'string')
    .map(s => s.kode);
}

/** Nama tampilan sumber: `nama` bila terisi, kalau tidak kodenya. */
export function labelSumber(kode: string, daftar: readonly (Pick<Sumber, 'kode'> & { nama?: string })[]): string {
  const nama = daftar.find(s => s.kode === kode)?.nama?.trim();
  return nama || kode;
}

/** Opsi pemilih sumber: sumber aktif dulu, lalu kode tersimpan yang sudah nonaktif (tetap tampil). */
export function opsiSumberTersimpan(aktif: readonly string[], tersimpan: readonly string[] = []): string[] {
  return [...new Set([...aktif, ...tersimpan])].filter(s => s !== '');
}

/** Null bila sah; selain itu alasan singkat untuk pesan galat API/UI. */
export function alasanKodeTidakSah(kode: string): string | null {
  if (!POLA_KODE_SUMBER.test(kode)) {
    return 'Kode sumber harus 2–30 karakter, berisi huruf besar, angka, atau garis bawah, tanpa spasi.';
  }
  return null;
}

/** Null bila sah (#rrggbb); selain itu alasan singkat. */
export function alasanWarnaTidakSah(warna: string): string | null {
  if (!POLA_WARNA_HEX.test(warna)) return 'Warna harus berbentuk #rrggbb.';
  return null;
}

/** Gelapkan warna hex #rrggbb — tiap kanal dikali `faktor`, dibulatkan, dijepit 0..255. */
export function gelapkanHex(hex: string, faktor = 0.75): string {
  if (!POLA_WARNA_HEX.test(hex)) return hex;
  const kanal = [1, 3, 5].map(i => {
    const nilai = Math.round(parseInt(hex.slice(i, i + 2), 16) * faktor);
    return Math.max(0, Math.min(255, nilai)).toString(16).padStart(2, '0');
  });
  return `#${kanal.join('')}`;
}

/** Tema tab sumber: cocokkan `kode` ke daftar; kode tak dikenal pakai warna abu netral. */
export function temaSumber(
  kode: string,
  daftar: readonly (Pick<Sumber, 'kode' | 'warna'> & { nama?: string })[] = [],
): TemaSumber {
  const baris = daftar.find(s => s.kode === kode);
  const warna = baris?.warna ?? WARNA_SUMBER_BAWAAN;
  return {
    label: `SSK ${baris?.nama?.trim() || kode}`,
    color: warna,
    grad: `linear-gradient(135deg, ${warna}, ${gelapkanHex(warna)})`,
    gradActive: `linear-gradient(135deg, ${gelapkanHex(warna)}, ${gelapkanHex(warna, 0.55)})`,
  };
}
