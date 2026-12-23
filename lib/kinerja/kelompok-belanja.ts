// lib/kinerja/kelompok-belanja.ts — aturan murni pengelompokan belanja (tabel LKJIP 25–28).
// Satu tempat untuk kunci pencocokan Rekening↔SSK, status turunan, dan label jenis.

export type JenisKelompokBelanja = 'PEGAWAI' | 'BARANG_JASA' | 'MODAL';

export const JENIS_KELOMPOK_BELANJA: readonly JenisKelompokBelanja[] = ['PEGAWAI', 'BARANG_JASA', 'MODAL'];

export const LABEL_JENIS_KELOMPOK_BELANJA: Record<JenisKelompokBelanja, string> = {
  PEGAWAI: 'Pegawai',
  BARANG_JASA: 'Barang dan Jasa',
  MODAL: 'Modal',
};

export interface KelompokBelanjaRingkas {
  id: number;
  jenis: JenisKelompokBelanja;
  nama: string;
  urut: number;
}

export interface BarisKelompokSsk {
  uraian_ssk?: string | null;
  uraian?: string | null;
  kelompok_belanja_id?: number | null;
}

export interface BarisKelompokRekening {
  uraian_ssk?: string | null;
  uraian?: string | null;
}

export const kunciKelompokRekening = (r: BarisKelompokRekening): string =>
  `${r.uraian_ssk ?? ''}||${r.uraian ?? ''}`;

export type ModeCocokKelompok = 'rekening' | 'uraian' | 'keduanya';

/** Huruf kecil, tanda baca jadi spasi, aksen dilipat — "Obat-obatan" dan "obat obatan" sama. */
export const normalKataKelompok = (s: string | null | undefined): string =>
  String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Satu huruf terlalu mudah salah cocok ("a" cocok dengan hampir semua kata). */
export const PANJANG_KATA_KUNCI_MIN = 2;

/**
 * Kata kunci dipecah per koma / titik koma / baris baru (boleh beberapa kata kunci sekaligus, salah satu
 * cocok = masuk). Tiap kelompok kata: semua kata wajib ada, urutan bebas. Kata < 2 huruf dibuang.
 */
export function pecahKataKunci(cari: string): string[][] {
  return String(cari).split(/[,;\n]+/)
    .map(g => normalKataKelompok(g).split(' ').filter(w => w.length >= PANJANG_KATA_KUNCI_MIN))
    .filter(g => g.length > 0);
}

/** Kata kunci cocok di AWAL salah satu kata ("honor" → "Honorarium", "gaji" bukan → "Penggajian"). */
const adaKataMulai = (kataTeks: readonly string[], kata: string): boolean =>
  kataTeks.some(w => w.startsWith(kata));

const kataTeks = (s: string | null | undefined): string[] => normalKataKelompok(s).split(' ').filter(Boolean);

export interface OpsiCocokKelompok {
  cari: string;
  mode: ModeCocokKelompok;
  hanyaBelum: boolean;
  /** Master sub-jenis — id yang sudah tidak ada di master dianggap belum dikelompokkan. */
  kelompok?: readonly KelompokBelanjaRingkas[];
}

export const sudahBerkelompok = (r: BarisKelompokSsk, kelompok?: readonly KelompokBelanjaRingkas[]): boolean =>
  r.kelompok_belanja_id != null && (!kelompok || kelompok.some(k => k.id === r.kelompok_belanja_id));

/** Cocokkan kata kunci dengan uraian rekening dan/atau uraian SSK — per kata, batas kata, urutan bebas. */
export function cocokCariKelompok(r: BarisKelompokSsk, cari: string, mode: ModeCocokKelompok): boolean {
  const grup = pecahKataKunci(cari);
  if (grup.length === 0) return false;
  const rek = kataTeks(r.uraian);
  const usk = kataTeks(r.uraian_ssk);
  const teks = mode === 'rekening' ? rek : mode === 'uraian' ? usk : [...usk, ...rek];
  return grup.some(g => g.every(k => adaKataMulai(teks, k)));
}

/** Indeks baris yang cocok untuk pengelompokan massal; kata kunci kosong = tidak ada yang cocok. */
export function indeksCocokKelompok(
  rows: readonly BarisKelompokSsk[],
  opsi: OpsiCocokKelompok,
): number[] {
  if (pecahKataKunci(opsi.cari).length === 0) return [];
  const hasil: number[] = [];
  rows.forEach((r, i) => {
    if (opsi.hanyaBelum && sudahBerkelompok(r, opsi.kelompok)) return;
    if (cocokCariKelompok(r, opsi.cari, opsi.mode)) hasil.push(i);
  });
  return hasil;
}

export interface RinciKelompok {
  /** Baris yang akan dipasangi sub-jenis. */
  dipilih: number[];
  /** Bagian dari `dipilih` yang sudah berkelompok lain — penandanya akan DITIMPA. */
  diganti: number[];
  /**
   * Baris lain dengan rekening yang sama (`uraian_ssk||uraian`) yang cocok tetapi dilewati "Hanya belum"
   * karena sudah berkelompok lain. Membiarkannya berbeda membuat Rekening/LKJIP menandai "Campur".
   */
  tertinggal: number[];
}

/** Rincian kecocokan untuk ditampilkan sebelum diterapkan (supaya tidak ada kejutan). */
export function rinciKecocokanKelompok(
  rows: readonly BarisKelompokSsk[],
  opsi: OpsiCocokKelompok,
): RinciKelompok {
  const dipilih = indeksCocokKelompok(rows, opsi);
  const kunciDipilih = new Set(dipilih.map(i => kunciKelompokRekening(rows[i])));
  const semua = indeksCocokKelompok(rows, { ...opsi, hanyaBelum: false });
  const dipilihSet = new Set(dipilih);
  return {
    dipilih,
    diganti: dipilih.filter(i => sudahBerkelompok(rows[i], opsi.kelompok)),
    tertinggal: semua.filter(i => !dipilihSet.has(i) && kunciDipilih.has(kunciKelompokRekening(rows[i]))),
  };
}

/** Sub-jenis yang namanya cocok dengan kata kunci — hanya saran, pilihan di layar tidak diubah otomatis. */
export function saranSubJenisKelompok(
  kelompok: readonly KelompokBelanjaRingkas[],
  cari: string,
): KelompokBelanjaRingkas[] {
  const grup = pecahKataKunci(cari);
  if (grup.length === 0) return [];
  return kelompok.filter(k => {
    const kata = kataTeks(k.nama);
    return grup.some(g => g.every(t => adaKataMulai(kata, t)));
  }).slice(0, 3);
}

export type StatusKelompok =
  | { status: 'cocok'; jenis: JenisKelompokBelanja; nama: string }
  | { status: 'belum' }
  | { status: 'campur' }
  | { status: 'tanpa' };

export function petaKelompokSsk(
  sskRows: readonly BarisKelompokSsk[],
  master: readonly KelompokBelanjaRingkas[],
): Map<string, StatusKelompok> {
  const perKunci = new Map<string, Set<number | null>>();
  for (const r of sskRows) {
    const k = kunciKelompokRekening(r);
    const set = perKunci.get(k) ?? new Set<number | null>();
    set.add(r.kelompok_belanja_id ?? null);
    perKunci.set(k, set);
  }
  const perId = new Map(master.map(m => [m.id, m]));
  const hasil = new Map<string, StatusKelompok>();
  for (const [k, set] of perKunci) {
    if (set.size > 1) { hasil.set(k, { status: 'campur' }); continue; }
    const id = [...set][0];
    if (id == null) { hasil.set(k, { status: 'belum' }); continue; }
    const m = perId.get(id);
    hasil.set(k, m ? { status: 'cocok', jenis: m.jenis, nama: m.nama } : { status: 'belum' });
  }
  return hasil;
}

export function kelompokUntukSsk(
  r: { kelompok_belanja_id?: number | null },
  master: readonly KelompokBelanjaRingkas[],
): { jenis: string; sub: string } {
  const id = r.kelompok_belanja_id;
  const m = id != null ? master.find(x => x.id === id) : null;
  if (!m) return { jenis: 'Belum dikelompokkan', sub: 'Belum dikelompokkan' };
  return { jenis: LABEL_JENIS_KELOMPOK_BELANJA[m.jenis], sub: m.nama };
}

/** Pilihan filter kelompok belanja: 0 = semua, -1 = belum dikelompokkan, >0 = id master. */
export const KELOMPOK_SEMUA = 0;
export const KELOMPOK_BELUM = -1;

export function opsiKelompokBelanja(master: readonly KelompokBelanjaRingkas[]): { value: number; label: string }[] {
  const urutanJenis: Record<JenisKelompokBelanja, number> = { PEGAWAI: 0, BARANG_JASA: 1, MODAL: 2 };
  return [
    { value: KELOMPOK_SEMUA, label: 'Semua Kelompok Belanja' },
    ...master
      .slice()
      .sort((a, b) => (urutanJenis[a.jenis] - urutanJenis[b.jenis]) || (a.urut - b.urut) || a.nama.localeCompare(b.nama))
      .map(m => ({ value: m.id, label: `${LABEL_JENIS_KELOMPOK_BELANJA[m.jenis]} — ${m.nama}` })),
    { value: KELOMPOK_BELUM, label: 'Belum dikelompokkan' },
  ];
}

export function cocokKelompokPilih(id: number | null | undefined, pilih: number): boolean {
  if (pilih === KELOMPOK_SEMUA) return true;
  if (pilih === KELOMPOK_BELUM) return id == null;
  return id === pilih;
}

export function saringItemKelompok<T extends { kelompok_belanja_id?: number | null }>(items: readonly T[], pilih: number): T[] {
  return pilih === KELOMPOK_SEMUA ? [...items] : items.filter(it => cocokKelompokPilih(it.kelompok_belanja_id, pilih));
}

/** Nama kelompok terpilih untuk kop dokumen; null = tanpa filter (semua). */
export function namaKelompokPilih(pilih: number, master: readonly KelompokBelanjaRingkas[]): string | null {
  if (pilih === KELOMPOK_SEMUA) return null;
  if (pilih === KELOMPOK_BELUM) return 'Belum dikelompokkan';
  const m = master.find(x => x.id === pilih);
  return m ? `${LABEL_JENIS_KELOMPOK_BELANJA[m.jenis]} — ${m.nama}` : `Kelompok #${pilih}`;
}

export function kelompokUntukRekening(
  r: BarisKelompokRekening,
  peta: ReadonlyMap<string, StatusKelompok>,
): { jenis: string; sub: string } {
  const s = peta.get(kunciKelompokRekening(r));
  if (!s || s.status === 'tanpa') return { jenis: '—', sub: '—' };
  if (s.status === 'belum') return { jenis: 'Belum dikelompokkan', sub: 'Belum dikelompokkan' };
  if (s.status === 'campur') return { jenis: 'Campur', sub: 'Campur' };
  return { jenis: LABEL_JENIS_KELOMPOK_BELANJA[s.jenis], sub: s.nama };
}
