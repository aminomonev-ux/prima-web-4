// lib/kinerja/angka-rekening.ts — aturan angka & pengelompokan Rekening Belanja.
//
// PURE: tidak menyentuh DB, berkas, maupun React. Dipakai server (saveRekeningBatch,
// saveSskBatch), layar Rekening/RKO/Cetak, dan uji regresi — supaya rumusnya satu.
//
// Aturan yang dijaga di sini:
//   - jumlah = round(volume x harga_satuan), KECUALI `jumlah_manual` TRUE (lumpsum):
//     angka Jumlah yang diketik yang dipakai.
//   - nilai negatif / NaN / kosong dibaca 0; tidak pernah menghasilkan -0 atau pecahan rupiah.
//   - total kelompok = penjumlahan jumlah anak (induk tidak pernah disimpan).
//   - kelompok yang tidak dikenal (id tak ada di daftar tahun+sumber itu) jatuh ke "Tanpa kelompok".

export interface BarisAngkaRekening {
  volume?: number | null;
  satuan?: string | null;
  harga_satuan?: number | null;
  jumlah?: number | null;
  jumlah_manual?: boolean | null;
  kelompok_rekening_id?: number | null;
}

export interface AngkaRekeningTernormal {
  volume: number | null;
  satuan: string | null;
  harga_satuan: number | null;
  jumlah: number;
  jumlah_manual: boolean;
  kelompok_rekening_id: number | null;
}

export interface KelompokRekeningRingkas {
  id: number;
  nama: string;
  urut: number;
  uraian_ssk?: string | null;
}

export interface BagianKelompokRekening<T> {
  id: number | null;
  nama: string;
  uraian_ssk: string | null;
  urut: number;
  anak: T[];
  total: number;
}

/** Angka aman: kosong, negatif, NaN, atau tak terhingga dibaca 0. */
export function angkaAman(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
}

export { angkaPolosDariTempelan } from '@/lib/shared/angka-tempel';

/** Jumlah dari rincian: volume x harga satuan, dibulatkan ke rupiah. */
export function jumlahDariVolume(volume: number | null | undefined, hargaSatuan: number | null | undefined): number {
  return Math.round(angkaAman(volume) * angkaAman(hargaSatuan));
}

/** Jumlah sebuah baris: manual (lumpsum) bila `jumlah_manual`, selain itu volume x harga satuan. */
export function hitungJumlah(r: Pick<BarisAngkaRekening, 'volume' | 'harga_satuan' | 'jumlah' | 'jumlah_manual'>): number {
  if (r.jumlah_manual) return Math.round(angkaAman(r.jumlah));
  return jumlahDariVolume(r.volume, r.harga_satuan);
}

/** Bentuk baku satu baris sebelum ditulis ke DB atau dibandingkan. */
export function normalAngkaRekening(r: BarisAngkaRekening): AngkaRekeningTernormal {
  const manual = r.jumlah_manual === true;
  const volume = r.volume == null ? null : angkaAman(r.volume);
  const harga = r.harga_satuan == null ? null : angkaAman(r.harga_satuan);
  const satuan = (r.satuan ?? '').trim() || null;
  const jumlah = manual ? Math.round(angkaAman(r.jumlah)) : jumlahDariVolume(volume, harga);
  const kelompok = typeof r.kelompok_rekening_id === 'number' && r.kelompok_rekening_id > 0
    ? r.kelompok_rekening_id : null;
  return { volume, satuan, harga_satuan: harga, jumlah, jumlah_manual: manual, kelompok_rekening_id: kelompok };
}

export function totalJumlah(rows: readonly BarisAngkaRekening[]): number {
  return rows.reduce((s, r) => s + hitungJumlah(r), 0);
}

/**
 * Buang id kelompok yang sudah tidak ada dari baris snapshot (mis. kelompok dihapus
 * setelah snapshot dibuat), supaya pemulihan tidak membawa id basi yang ditolak saat Simpan.
 * `sah === null` = daftar belum termuat → baris dibiarkan apa adanya.
 */
export function bersihkanKelompokRekening<T extends { kelompok_rekening_id?: number | null }>(
  rows: readonly T[],
  sah: ReadonlySet<number> | null,
): { rows: T[]; dilepas: number } {
  if (!sah) return { rows: rows.slice(), dilepas: 0 };
  let dilepas = 0;
  const out = rows.map(r => {
    const id = r.kelompok_rekening_id;
    if (id != null && !sah.has(id)) {
      dilepas++;
      return { ...r, kelompok_rekening_id: null } as T;
    }
    return r;
  });
  return { rows: out, dilepas };
}

/**
 * Bagi baris ke kelompoknya, urut `urut` lalu nama. Kelompok kosong tetap tampil
 * (supaya bisa diisi); "Tanpa kelompok" selalu paling bawah dan hanya muncul bila ada isinya.
 */
export function kelompokkanRekening<T extends BarisAngkaRekening>(
  rows: readonly T[],
  kelompok: readonly KelompokRekeningRingkas[],
): BagianKelompokRekening<T>[] {
  const urut = [...kelompok].sort((a, b) => (a.urut - b.urut) || a.nama.localeCompare(b.nama));
  const sah = new Set(urut.map(k => k.id));
  const perId = new Map<number, T[]>();
  const tanpa: T[] = [];
  for (const r of rows) {
    const id = r.kelompok_rekening_id;
    if (id != null && sah.has(id)) {
      const isi = perId.get(id);
      if (isi) isi.push(r); else perId.set(id, [r]);
    } else tanpa.push(r);
  }
  const out: BagianKelompokRekening<T>[] = urut.map(k => {
    const anak = perId.get(k.id) ?? [];
    return { id: k.id, nama: k.nama, uraian_ssk: k.uraian_ssk ?? null, urut: k.urut, anak, total: totalJumlah(anak) };
  });
  if (tanpa.length > 0) {
    out.push({ id: null, nama: 'Tanpa kelompok', uraian_ssk: null, urut: Number.MAX_SAFE_INTEGER, anak: tanpa, total: totalJumlah(tanpa) });
  }
  return out;
}

export interface RingkasanKelompokRekening {
  jumlahKelompok: number;
  jumlahRekeningBerkelompok: number;
  totalBerkelompok: number;
  jumlahTanpaKelompok: number;
  totalTanpaKelompok: number;
  jumlahSemuaRekening: number;
  totalSemua: number;
}

/** Jumlah kelompok, rekening berkelompok, dan rekening "Tanpa kelompok" untuk keterangan panel kiri. */
export function ringkasKelompokRekening(
  bagian: readonly { id: number | null; anak: readonly unknown[]; total: number }[],
): RingkasanKelompokRekening {
  const ringkas: RingkasanKelompokRekening = {
    jumlahKelompok: 0, jumlahRekeningBerkelompok: 0, totalBerkelompok: 0,
    jumlahTanpaKelompok: 0, totalTanpaKelompok: 0, jumlahSemuaRekening: 0, totalSemua: 0,
  };
  for (const b of bagian) {
    if (b.id === null) {
      ringkas.jumlahTanpaKelompok += b.anak.length;
      ringkas.totalTanpaKelompok += b.total;
    } else {
      ringkas.jumlahKelompok++;
      ringkas.jumlahRekeningBerkelompok += b.anak.length;
      ringkas.totalBerkelompok += b.total;
    }
  }
  ringkas.jumlahSemuaRekening = ringkas.jumlahRekeningBerkelompok + ringkas.jumlahTanpaKelompok;
  ringkas.totalSemua = ringkas.totalBerkelompok + ringkas.totalTanpaKelompok;
  return ringkas;
}

export const KELOMPOK_REKENING_TANPA = '';
export const KELOMPOK_REKENING_SEMUA = '__semua__';
export const LABEL_TANPA_PENGELOMPOKAN_REKENING = 'Tanpa Pengelompokan Rekening';
export const LABEL_SEMUA_KELOMPOK_REKENING = 'Semua Kelompok Rekening';
export const LABEL_REKENING_LAINNYA = 'Rekening Lainnya';

export type KedalamanKelompokRekening = 'program' | 'kegiatan' | 'subkegiatan' | 'ssk' | 'full';

/** Kedalaman yang bisa memakai Kelompok Rekening: S/D Uraian SSK dan Termasuk Rekening Belanja. */
export function kedalamanDukungKelompokRekening(kedalaman: KedalamanKelompokRekening): boolean {
  return kedalaman === 'ssk' || kedalaman === 'full';
}

/** Baris kelompok rekening hanya tampil bila pilihannya bukan "Tanpa" dan kedalamannya mendukung. */
export function kelompokRekeningDitampilkan(pilih: string, kedalaman: KedalamanKelompokRekening): boolean {
  return pilih !== KELOMPOK_REKENING_TANPA && kedalamanDukungKelompokRekening(kedalaman);
}

/** Nama kelompok yang dipakai sebagai filter; "Semua Kelompok Rekening" bukan filter. */
export function namaKelompokRekeningFilter(pilih: string): string | null {
  return pilih && pilih !== KELOMPOK_REKENING_SEMUA ? pilih : null;
}

// Rekap menjumlah semua sumber, jadi pilihan Kelompok Rekening digabung per nama.
// Pilihan bawaan = tanpa pengelompokan (bentuk lama, sebelum fitur kelompok rekening).
export function opsiKelompokRekening(
  kelompok: readonly KelompokRekeningRingkas[],
): { value: string; label: string }[] {
  const namaUnik = [...new Set(
    [...kelompok]
      .sort((a, b) => (a.urut - b.urut) || a.nama.localeCompare(b.nama))
      .map(k => k.nama)
      .filter(Boolean),
  )];
  if (namaUnik.length === 0) return [{ value: KELOMPOK_REKENING_TANPA, label: LABEL_TANPA_PENGELOMPOKAN_REKENING }];
  return [
    { value: KELOMPOK_REKENING_TANPA, label: LABEL_TANPA_PENGELOMPOKAN_REKENING },
    { value: KELOMPOK_REKENING_SEMUA, label: LABEL_SEMUA_KELOMPOK_REKENING },
    ...namaUnik.map(nama => ({ value: nama, label: nama })),
  ];
}

export function saringItemKelompokRekening<T extends { kelompok_rekening_nama?: string | null }>(
  items: readonly T[],
  pilih: string,
): T[] {
  const nama = namaKelompokRekeningFilter(pilih);
  return nama ? items.filter(it => it.kelompok_rekening_nama === nama) : [...items];
}

export interface BarisCariRekening {
  uraian?: string | null;
  uraian_ssk?: string | null;
  program?: string | null;
  kegiatan?: string | null;
  subkegiatan?: string | null;
}

/** Kata kunci cocok dengan salah satu teks rekening yang tampil di tabel. */
export function cocokCariRekening(r: BarisCariRekening, cari: string): boolean {
  const q = cari.trim().toLowerCase();
  if (!q) return true;
  return [r.uraian, r.uraian_ssk, r.program, r.kegiatan, r.subkegiatan]
    .some(v => (v ?? '').toLowerCase().includes(q));
}

/** Saring daftar kelompok untuk panel kiri dan tabel: nama kelompok cocok = semua anaknya ikut. */
export function saringBagianRekening<T extends BarisCariRekening, B extends { nama: string; anak: T[] }>(
  bagian: readonly B[],
  cari: string,
): B[] {
  const q = cari.trim().toLowerCase();
  if (!q) return [...bagian];
  return bagian.flatMap(b => {
    if (b.nama.toLowerCase().includes(q)) return [b];
    const anak = b.anak.filter(r => cocokCariRekening(r, q));
    return anak.length ? [{ ...b, anak }] : [];
  });
}

/** Satuan yang pernah dipakai — saran datalist, diurutkan alfabetis. */
export function saranSatuan(rows: readonly { satuan?: string | null }[]): string[] {
  const set = new Set<string>();
  for (const r of rows) {
    const s = (r.satuan ?? '').trim();
    if (s) set.add(s);
  }
  return [...set].sort((a, b) => a.localeCompare(b));
}
