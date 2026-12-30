// lib/iki/pasangkan-renaksi.ts — modul MURNI cek IKI vs Renaksi.
// Konsep: docs/konsep/iki/CONCEPT-iki-cek-renaksi.md; rencana: docs/superpowers/plans/2026-12-30-iki-cek-renaksi.md.
//
// Aturan inti:
// - Cocok teks = RHK + Indikator (tanpa penanda matriks, huruf besar/spasi diabaikan); hanya pasangan tunggal.
// - Satu baris Renaksi = satu kartu. Tautan lama (`renaksi_id`) menang; konflik/ambigu tidak pernah ditautkan.
// - Dokumen non-pucuk memakai RHK dokumen induk (`rhk_intervensi`) untuk menyaring calon: hanya turunan
//   baris induk yang sudah dipasangkan (baris induk sendiri ditolak).
// - Pucuk tidak mengambil baris (beserta turunannya) yang sudah menjadi milik dokumen non-pucuk.
// - Modul ini tidak menulis DB; aman-klien dan dipakai uji.

import type { IkiRhk, RenaksiImportRow } from '@/app/(dashboard)/iki/_lib/types';
import { kunciNamaRenaksi } from '@/lib/kinerja/asal-renaksi';
import { rapikanIndikator } from '@/lib/shared/nama-resmi';
import { itemDariTabel, type BentukBerperan, type ItemTabel, type PetaPeran } from './peran';
import { cariMirip, type CalonMirip } from './similaritas';

export interface KartuCek {
  indeks: number;
  kode: string;
  no_urut: number;
  baris_tabel: number | null;
  rhk_intervensi: string;
  rhk: string;
  indikator: string;
  cara: string;
  target_tahunan: string;
  tw: [string, string, string, string];
  renaksi_id: number | null;
  punya: { cara: boolean; target: boolean; tw: boolean };
}

export interface DokCek {
  id: number;
  tahun: string;
  varian: 'STANDAR' | 'DIREKTUR' | 'CUSTOM';
  status: 'DRAFT' | 'FINAL';
  pucuk: boolean;
  kedalaman: number;
  induk_id: number | null;
  customLengkap: boolean;
  kartu: readonly KartuCek[];
  /** Keterangan dokumen untuk tampilan laporan (opsional di data murni/uji). */
  nama?: string;
  nip?: string;
  jabatan?: string;
  jenis?: 'MURNI' | 'PERUBAHAN';
  version?: number;
}

export type StatusKartu =
  | 'cocok'
  | 'beda'
  | 'belum_tertaut'
  | 'tidak_ketemu'
  | 'ambigu'
  | 'tingkat_belum_pasti'
  | 'peran_belum_ditandai';

export interface BarisBanding {
  label: string;
  kartu: string;
  renaksi: string;
  beda: boolean;
}

export interface PasanganKartu {
  kartu: KartuCek;
  status: StatusKartu;
  renaksi_id: number | null;
  calon: number[];
  kolom: BarisBanding[];
  /** Calon teks mirip — hanya saran, tidak pernah ditautkan otomatis. */
  mirip?: CalonMirip[];
}

export interface PemakaiBaris {
  dokumen_id: number;
  indeks: number;
  kode: string;
  asal: 'tertaut' | 'otomatis' | 'pilihan';
}

export interface PetaPemakaian {
  pemilik: Map<number, PemakaiBaris>;
  konflik: Set<number>;
  milikNonPucuk: Set<number>;
}

export interface PilihanManual {
  dokumen_id: number;
  indeks: number;
  renaksi_id: number;
}

export interface HasilPasang {
  pasangan: Map<number, PasanganKartu[]>;
  pemakaian: PetaPemakaian;
}

const TW = ['I', 'II', 'III', 'IV'] as const;
const rapat = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** Kunci pencocokan baris Renaksi: RHK + Indikator, tanpa penanda matriks & perbedaan spasi/huruf. */
export function kunciBarisRenaksi(rhk: string | null | undefined, indikator: string | null | undefined): string {
  const k = kunciNamaRenaksi(rapat(rhk));
  const i = rapikanIndikator(rapat(indikator)).toLowerCase();
  return `${k}|${i}`;
}

/** Aturan pucuk CUSTOM (konsep §3): tanpa atasan dan ttd DIREKTUR atau kolom RHK atasan tidak ditandai. */
export function pucukCekCustom(
  tabel: { ttd: string; peran: PetaPeran } | null | undefined,
  indukId: number | null,
): boolean {
  if (!tabel) return false;
  return indukId == null && (tabel.ttd === 'DIREKTUR' || tabel.peran.rhk_intervensi === undefined);
}

const kunciTeks = (s: string | null | undefined) => kunciNamaRenaksi(rapat(s));

/** Perbandingan isi kartu vs baris Renaksi; `kolom` memuat semua kolom yang dibandingkan. */
export function bandingIsiKartu(
  kartu: Pick<KartuCek, 'rhk' | 'indikator' | 'cara' | 'target_tahunan' | 'tw' | 'punya'>,
  src: RenaksiImportRow,
): BarisBanding[] {
  const out: BarisBanding[] = [];
  const tambah = (label: string, lama: string, baru: string, beda: boolean) => out.push({ label, kartu: lama, renaksi: baru, beda });
  tambah('RHK', kartu.rhk, src.rhk, kunciNamaRenaksi(rapat(kartu.rhk)) !== kunciNamaRenaksi(rapat(src.rhk)));
  tambah(
    'Indikator', kartu.indikator, src.indikator,
    rapikanIndikator(rapat(kartu.indikator)).toLowerCase() !== rapikanIndikator(rapat(src.indikator)).toLowerCase(),
  );
  if (kartu.punya.cara) tambah('Cara hitung', kartu.cara, src.jenis, rapat(kartu.cara) !== rapat(src.jenis));
  if (kartu.punya.target) {
    tambah('Target tahunan', kartu.target_tahunan, src.target_tahunan, rapat(kartu.target_tahunan) !== rapat(src.target_tahunan));
  }
  if (kartu.punya.tw) {
    for (let i = 0; i < 4; i++) {
      const lama = kartu.tw[i] ?? '';
      const baru = src.target_tw[i] ?? '';
      tambah(`Target TW ${TW[i]}`, lama, baru, rapat(lama) !== rapat(baru));
    }
  }
  return out;
}

export const bandingKartu = (kartu: KartuCek, src: RenaksiImportRow): BarisBanding[] => bandingIsiKartu(kartu, src);

// ── Hirarki Renaksi ──────────────────────────────────────────────────────────

const URUT_LEVEL: Record<RenaksiImportRow['level'], number> = {
  tujuan: 0, sasaran: 1, program: 2, kegiatan: 3, 'sub-kegiatan': 4,
};

interface Konteks {
  semuaDok: readonly DokCek[];
  renaksi: readonly RenaksiImportRow[];
  byId: Map<number, RenaksiImportRow>;
  dokById: Map<number, DokCek>;
}

/** Apakah `anak` turunan dari `induk` (rantai induk_indikator_id; data lama NULL pakai nama induk). */
function turunanDari(anak: RenaksiImportRow, induk: RenaksiImportRow, ctx: Konteks): boolean {
  if (anak.renaksi_id === induk.renaksi_id) return false;
  if (URUT_LEVEL[anak.level] <= URUT_LEVEL[induk.level]) return false;
  const cur0 = anak.induk_indikator_id;
  if (cur0 != null && ctx.byId.has(cur0)) {
    let cur: number | null = cur0;
    const dilihat = new Set<number>([anak.renaksi_id]);
    while (cur != null && ctx.byId.has(cur) && !dilihat.has(cur)) {
      if (cur === induk.renaksi_id) return true;
      dilihat.add(cur);
      cur = ctx.byId.get(cur)!.induk_indikator_id;
    }
    return false;
  }
  // Tautan kosong/usang: cocokkan nama induk langsung yang tercatat di baris.
  const namaInduk = kunciTeks(anak.parent || anak.sasaran_induk);
  if (!namaInduk) return false;
  return namaInduk === kunciTeks(induk.nama) || namaInduk === kunciTeks(induk.rhk);
}

function turunan(ctx: Konteks, roots: readonly number[]): number[] {
  if (!roots.length) return [];
  const rootSet = new Set(roots);
  const out: number[] = [];
  for (const r of ctx.renaksi) {
    if (rootSet.has(r.renaksi_id)) continue;
    for (const id of roots) {
      const root = ctx.byId.get(id);
      if (root && turunanDari(r, root, ctx)) { out.push(r.renaksi_id); break; }
    }
  }
  return out;
}

interface Analisis extends HasilPasang {
  resolved: Map<string, number>;
}

const keyKartu = (dok: DokCek, kartu: KartuCek) => `${dok.id}:${kartu.indeks}`;

function analisis(
  semuaDok: readonly DokCek[],
  renaksi: readonly RenaksiImportRow[],
  pilihanTambahan: readonly PilihanManual[] = [],
): Analisis {
  const ctx: Konteks = {
    semuaDok, renaksi,
    byId: new Map(renaksi.map(r => [r.renaksi_id, r])),
    dokById: new Map(semuaDok.map(d => [d.id, d])),
  };
  const eligible = (dok: DokCek) => dok.customLengkap;
  const pemilik = new Map<number, PemakaiBaris>();
  const konflik = new Set<number>();
  const kartuKonflik = new Set<string>();
  const kartuAmbigu = new Set<string>();
  const resolved = new Map<string, number>();
  const nonPucukOwned = new Set<number>();

  const cocokKunci = (kartu: KartuCek, row: RenaksiImportRow) =>
    kunciBarisRenaksi(kartu.rhk, kartu.indikator) === kunciBarisRenaksi(row.rhk, row.indikator);

  // 1. Tautan lama (renaksi_id yang masih ada di Renaksi tahun itu).
  const tautan = new Map<number, Array<{ dok: DokCek; kartu: KartuCek }>>();
  for (const dok of semuaDok) {
    if (!eligible(dok)) continue;
    for (const kartu of dok.kartu) {
      if (kartu.renaksi_id != null && ctx.byId.has(kartu.renaksi_id)) {
        const arr = tautan.get(kartu.renaksi_id) ?? [];
        arr.push({ dok, kartu });
        tautan.set(kartu.renaksi_id, arr);
      }
    }
  }
  for (const [rowId, arr] of tautan) {
    if (arr.length === 1) {
      const { dok, kartu } = arr[0];
      pemilik.set(rowId, { dokumen_id: dok.id, indeks: kartu.indeks, kode: kartu.kode, asal: 'tertaut' });
      resolved.set(keyKartu(dok, kartu), rowId);
      if (!dok.pucuk) nonPucukOwned.add(rowId);
    } else {
      konflik.add(rowId);
      for (const { dok, kartu } of arr) {
        kartuKonflik.add(keyKartu(dok, kartu));
        if (!dok.pucuk) nonPucukOwned.add(rowId);
      }
    }
  }

  const siapAuto = (dok: DokCek, kartu: KartuCek) =>
    eligible(dok) && kartu.renaksi_id == null && !kartuKonflik.has(keyKartu(dok, kartu));

  const indukDikenal = (dok: DokCek, kartu: KartuCek): number[] => {
    if (dok.pucuk || dok.induk_id == null) return [];
    const parent = ctx.dokById.get(dok.induk_id);
    if (!parent || !eligible(parent)) return [];
    const teks = kunciTeks(kartu.rhk_intervensi);
    if (!teks) return [];
    const rows: number[] = [];
    for (const pk of parent.kartu) {
      const rid = resolved.get(keyKartu(parent, pk));
      if (rid == null || !ctx.byId.has(rid) || konflik.has(rid)) continue;
      const row = ctx.byId.get(rid)!;
      if (kunciTeks(pk.rhk) === teks || kunciTeks(row.rhk) === teks || kunciTeks(row.nama) === teks) {
        rows.push(rid);
      }
    }
    return [...new Set(rows)];
  };

  const indukCadangan = (kartu: KartuCek): number[] => {
    const teks = kunciTeks(kartu.rhk_intervensi);
    if (!teks) return [];
    return ctx.renaksi
      .filter(r => kunciTeks(r.rhk) === teks || kunciTeks(r.nama) === teks)
      .map(r => r.renaksi_id);
  };

  // 2. Pucuk sementara: supaya dokumen anak bisa memakai baris induk sebagai akar calon.
  //    Kepemilikan pucuk ditetapkan ulang sesudah non-pucuk selesai (aturan non-pucuk menang).
  const pucukDocs = semuaDok.filter(d => d.pucuk && eligible(d));
  const tawaranPucukAwal = new Map<number, Array<{ dok: DokCek; kartu: KartuCek }>>();
  for (const dok of pucukDocs) {
    for (const kartu of dok.kartu) {
      if (!siapAuto(dok, kartu)) continue;
      const cocok = renaksi
        .filter(r => !pemilik.has(r.renaksi_id) && !konflik.has(r.renaksi_id) && cocokKunci(kartu, r))
        .map(r => r.renaksi_id);
      if (cocok.length === 1) {
        const arr = tawaranPucukAwal.get(cocok[0]) ?? [];
        arr.push({ dok, kartu });
        tawaranPucukAwal.set(cocok[0], arr);
      }
    }
  }
  for (const [rowId, arr] of tawaranPucukAwal) {
    if (arr.length === 1) {
      const { dok, kartu } = arr[0];
      resolved.set(keyKartu(dok, kartu), rowId);
    }
  }

  // 3. Non-pucuk: dari tingkat paling atas ke bawah, klaim per tingkat (deteksi rebutan).
  const nonPucukDocs = semuaDok
    .filter(d => !d.pucuk && eligible(d))
    .sort((a, b) => a.kedalaman - b.kedalaman || a.id - b.id);
  const perTingkat = new Map<number, DokCek[]>();
  for (const d of nonPucukDocs) {
    const arr = perTingkat.get(d.kedalaman) ?? [];
    arr.push(d);
    perTingkat.set(d.kedalaman, arr);
  }
  for (const kedalaman of [...perTingkat.keys()].sort((a, b) => a - b)) {
    const tawaran = new Map<number, Array<{ dok: DokCek; kartu: KartuCek }>>();
    for (const dok of perTingkat.get(kedalaman)!) {
      for (const kartu of dok.kartu) {
        if (!siapAuto(dok, kartu)) continue;
        const induk = indukDikenal(dok, kartu);
        if (!induk.length) continue; // nanti tingkat_belum_pasti
        const desc = turunan(ctx, induk).filter(id => !pemilik.has(id) && !konflik.has(id));
        const cocok = desc.filter(id => cocokKunci(kartu, ctx.byId.get(id)!));
        if (cocok.length > 1) { kartuAmbigu.add(keyKartu(dok, kartu)); continue; }
        if (cocok.length === 1) {
          const arr = tawaran.get(cocok[0]) ?? [];
          arr.push({ dok, kartu });
          tawaran.set(cocok[0], arr);
        }
      }
    }
    for (const [rowId, arr] of tawaran) {
      if (arr.length > 1) {
        for (const { dok, kartu } of arr) kartuAmbigu.add(keyKartu(dok, kartu));
      } else {
        const { dok, kartu } = arr[0];
        pemilik.set(rowId, { dokumen_id: dok.id, indeks: kartu.indeks, kode: kartu.kode, asal: 'otomatis' });
        resolved.set(keyKartu(dok, kartu), rowId);
        nonPucukOwned.add(rowId);
      }
    }
  }

  // 4. Baris milik non-pucuk + semua turunannya tidak boleh diambil pucuk / dipilih manual pucuk.
  const milikNonPucuk = new Set<number>(nonPucukOwned);
  for (const r of renaksi) {
    if (milikNonPucuk.has(r.renaksi_id)) continue;
    for (const ownedId of nonPucukOwned) {
      const owned = ctx.byId.get(ownedId);
      if (owned && turunanDari(r, owned, ctx)) { milikNonPucuk.add(r.renaksi_id); break; }
    }
  }

  // 5. Pucuk final: buang resolved sementara, hitung ulang dari baris bebas.
  for (const dok of pucukDocs) {
    for (const kartu of dok.kartu) {
      if (kartu.renaksi_id == null) resolved.delete(keyKartu(dok, kartu));
    }
  }
  const tawaranPucuk = new Map<number, Array<{ dok: DokCek; kartu: KartuCek }>>();
  for (const dok of pucukDocs) {
    for (const kartu of dok.kartu) {
      if (!siapAuto(dok, kartu)) continue;
      const bebas = renaksi.filter(r =>
        !milikNonPucuk.has(r.renaksi_id) && !pemilik.has(r.renaksi_id) && !konflik.has(r.renaksi_id));
      const cocok = bebas.filter(r => cocokKunci(kartu, r)).map(r => r.renaksi_id);
      if (cocok.length > 1) { kartuAmbigu.add(keyKartu(dok, kartu)); continue; }
      if (cocok.length === 1) {
        const arr = tawaranPucuk.get(cocok[0]) ?? [];
        arr.push({ dok, kartu });
        tawaranPucuk.set(cocok[0], arr);
      }
    }
  }
  for (const [rowId, arr] of tawaranPucuk) {
    if (arr.length > 1) {
      for (const { dok, kartu } of arr) kartuAmbigu.add(keyKartu(dok, kartu));
    } else {
      const { dok, kartu } = arr[0];
      pemilik.set(rowId, { dokumen_id: dok.id, indeks: kartu.indeks, kode: kartu.kode, asal: 'otomatis' });
      resolved.set(keyKartu(dok, kartu), rowId);
    }
  }

  // 6. Pilihan manual dari pemanggil (dipakai untuk validasi pilihan ganda).
  for (const p of pilihanTambahan) {
    if (!ctx.byId.has(p.renaksi_id)) continue;
    const dok = ctx.dokById.get(p.dokumen_id);
    const kartu = dok?.kartu.find(k => k.indeks === p.indeks);
    if (!dok || !kartu) continue;
    const key = keyKartu(dok, kartu);
    const lama = resolved.get(key);
    for (const [rowId, owner] of pemilik) {
      if (rowId !== p.renaksi_id && owner.dokumen_id === p.dokumen_id && owner.indeks === p.indeks) {
        pemilik.delete(rowId);
      }
    }
    if (lama != null && lama !== p.renaksi_id) resolved.delete(key);
    const ada = pemilik.get(p.renaksi_id);
    if (ada) {
      if (ada.dokumen_id === p.dokumen_id && ada.indeks === p.indeks) continue;
      konflik.add(p.renaksi_id);
      pemilik.delete(p.renaksi_id);
      continue;
    }
    if (konflik.has(p.renaksi_id)) continue;
    pemilik.set(p.renaksi_id, { dokumen_id: p.dokumen_id, indeks: p.indeks, kode: kartu.kode, asal: 'pilihan' });
    resolved.set(key, p.renaksi_id);
  }

  // 7. Susun pasangan & calon per kartu.
  const pemilikKartu = new Map<string, number>();
  for (const [rowId, o] of pemilik) pemilikKartu.set(`${o.dokumen_id}:${o.indeks}`, rowId);

  const calonBaris = (dok: DokCek, kartu: KartuCek): number[] => {
    if (!eligible(dok)) return [];
    if (dok.pucuk) {
      return renaksi
        .filter(r => !milikNonPucuk.has(r.renaksi_id) && !konflik.has(r.renaksi_id))
        .map(r => r.renaksi_id);
    }
    const dikenal = indukDikenal(dok, kartu);
    const roots = dikenal.length ? dikenal : indukCadangan(kartu);
    return turunan(ctx, roots).filter(id => !konflik.has(id));
  };

  const pasangan = new Map<number, PasanganKartu[]>();
  for (const dok of semuaDok) {
    const list: PasanganKartu[] = [];
    // Penguat PJ per dokumen: baris Renaksi yang nama/jabatan PJ-nya sama dengan pejabat dokumen.
    const namaDok = (dok.nama ?? '').trim().toLowerCase();
    const jabatanDok = (dok.jabatan ?? '').trim().toLowerCase();
    const barisPenguat = (namaDok || jabatanDok)
      ? renaksi.find(r => r.pj_id != null && (
          (namaDok && (r.pj_nama ?? '').trim().toLowerCase() === namaDok)
          || (jabatanDok && (r.pj_jabatan ?? '').trim().toLowerCase() === jabatanDok)))
      : undefined;
    const penguat = barisPenguat
      ? { pj_id: barisPenguat.pj_id ?? null, unit_kerja: barisPenguat.unit_pj ?? null }
      : null;
    for (const kartu of dok.kartu) {
      const key = keyKartu(dok, kartu);
      const calon = eligible(dok) ? calonBaris(dok, kartu) : [];
      let status: StatusKartu = 'tidak_ketemu';
      let renaksi_id: number | null = null;
      let kolom: BarisBanding[] = [];

      if (!eligible(dok)) {
        status = 'peran_belum_ditandai';
      } else if (kartuKonflik.has(key)) {
        status = 'ambigu';
      } else if (kartu.renaksi_id != null && !ctx.byId.has(kartu.renaksi_id)) {
        status = 'tidak_ketemu';
      } else {
        const rowId = pemilikKartu.get(key);
        if (rowId != null && !kartuAmbigu.has(key)) {
          const row = ctx.byId.get(rowId)!;
          renaksi_id = rowId;
          kolom = bandingKartu(kartu, row);
          const beda = kolom.some(b => b.beda);
          if (beda) status = 'beda';
          else status = kartu.renaksi_id === rowId ? 'cocok' : 'belum_tertaut';
        } else if (kartuAmbigu.has(key)) {
          status = 'ambigu';
        } else if (!dok.pucuk && indukDikenal(dok, kartu).length === 0) {
          status = 'tingkat_belum_pasti';
        } else {
          status = 'tidak_ketemu';
        }
      }
      const mirip = (status === 'tidak_ketemu' || status === 'ambigu')
        ? cariMirip(
            { rhk: kartu.rhk, indikator: kartu.indikator },
            renaksi.filter(r => !pemilik.has(r.renaksi_id) && !konflik.has(r.renaksi_id)),
            { penguat },
          )
        : [];
      list.push({ kartu, status, renaksi_id, calon, kolom, mirip });
    }
    pasangan.set(dok.id, list);
  }

  return { pasangan, pemakaian: { pemilik, konflik, milikNonPucuk }, resolved };
}

export function petaPemakaianBaris(
  semuaDok: readonly DokCek[],
  renaksi: readonly RenaksiImportRow[],
  pilihanTambahan: readonly PilihanManual[] = [],
): PetaPemakaian {
  return analisis(semuaDok, renaksi, pilihanTambahan).pemakaian;
}

export function pasangkanSemua(
  semuaDok: readonly DokCek[],
  renaksi: readonly RenaksiImportRow[],
  pilihanTambahan: readonly PilihanManual[] = [],
): HasilPasang {
  const { pasangan, pemakaian } = analisis(semuaDok, renaksi, pilihanTambahan);
  return { pasangan, pemakaian };
}

function sahDiHasil(
  h: { pasangan: HasilPasang['pasangan']; pemakaian: PetaPemakaian },
  dokumenId: number,
  indeksKartu: number,
  renaksiId: number,
): boolean {
  const p = h.pasangan.get(dokumenId)?.find(x => x.kartu.indeks === indeksKartu);
  if (!p || !p.calon.includes(renaksiId)) return false;
  if (h.pemakaian.konflik.has(renaksiId)) return false;
  const owner = h.pemakaian.pemilik.get(renaksiId);
  return !owner || (owner.dokumen_id === dokumenId && owner.indeks === indeksKartu);
}

export function sahPilihanManual(
  semuaDok: readonly DokCek[],
  dokumenId: number,
  indeksKartu: number,
  renaksiId: number,
  renaksi: readonly RenaksiImportRow[],
  pilihanTambahan: readonly PilihanManual[] = [],
): boolean {
  const dok = semuaDok.find(d => d.id === dokumenId);
  if (!dok || !dok.customLengkap) return false;
  if (!dok.kartu.some(k => k.indeks === indeksKartu)) return false;
  if (!renaksi.some(r => r.renaksi_id === renaksiId)) return false;
  return sahDiHasil(analisis(semuaDok, renaksi, pilihanTambahan), dokumenId, indeksKartu, renaksiId);
}

export type HasilSahManual =
  | { ok: true }
  | { ok: false; dokumen_id: number; indeks: number; pesan: string };

/** Validasi sekumpulan pilihan manual sekali analisis — ganti `sahPilihanManual` per pilihan (mahal O(n)). */
export function sahSemuaPilihanManual(
  semuaDok: readonly DokCek[],
  pilihan: readonly PilihanManual[],
  renaksi: readonly RenaksiImportRow[],
): HasilSahManual {
  if (!pilihan.length) return { ok: true };
  const perId = new Set(renaksi.map(r => r.renaksi_id));
  const perDok = new Map(semuaDok.map(d => [d.id, d]));
  for (const p of pilihan) {
    if (!perId.has(p.renaksi_id)) {
      return { ok: false, dokumen_id: p.dokumen_id, indeks: p.indeks, pesan: 'Baris Renaksi tidak ditemukan di tahun dokumen.' };
    }
    const dok = perDok.get(p.dokumen_id);
    if (!dok || !dok.customLengkap || !dok.kartu.some(k => k.indeks === p.indeks)) {
      return { ok: false, dokumen_id: p.dokumen_id, indeks: p.indeks, pesan: 'Baris Renaksi tidak sah atau sudah dimiliki kartu lain.' };
    }
  }
  const h = analisis(semuaDok, renaksi, pilihan);
  for (const p of pilihan) {
    if (!sahDiHasil(h, p.dokumen_id, p.indeks, p.renaksi_id)) {
      return { ok: false, dokumen_id: p.dokumen_id, indeks: p.indeks, pesan: 'Baris Renaksi tidak sah atau sudah dimiliki kartu lain.' };
    }
  }
  return { ok: true };
}

// ── Pembentuk kartu ──────────────────────────────────────────────────────────

export function kartuCekDariRhk(rhk: readonly IkiRhk[]): KartuCek[] {
  return rhk.map((r, i) => ({
    indeks: i,
    kode: `K${i + 1}`,
    no_urut: r.no_urut,
    baris_tabel: null,
    rhk_intervensi: r.rhk_intervensi ?? '',
    rhk: r.rhk,
    indikator: r.indikator,
    cara: r.aspek_b,
    target_tahunan: r.target_tahunan,
    tw: [0, 1, 2, 3].map(q => r.triwulan[q]?.target_tw ?? '') as [string, string, string, string],
    renaksi_id: r.renaksi_id,
    punya: { cara: true, target: true, tw: true },
  }));
}

/** CUSTOM lengkap bila peran RHK dan Indikator ditandai; tanpa peran itu tidak ada pencocokan. */
export function lengkapPeran(peran: PetaPeran): boolean {
  return peran.rhk !== undefined && peran.indikator !== undefined;
}

function renaksiIdItem(it: ItemTabel): number | null {
  return typeof it.renaksi_id === 'number' && Number.isFinite(it.renaksi_id) ? it.renaksi_id : null;
}

export function kartuCekDariTabel(t: BentukBerperan): { kartu: KartuCek[]; lengkap: boolean } {
  const p = t.peran;
  const lengkap = lengkapPeran(p);
  const items = itemDariTabel(t);
  const punya = {
    cara: p.cara_hitung !== undefined || p.aspek !== undefined,
    target: p.target_tahunan !== undefined,
    tw: p.tw1 !== undefined || p.tw2 !== undefined || p.tw3 !== undefined || p.tw4 !== undefined || p.target_tw !== undefined,
  };
  const kartu: KartuCek[] = items.map((it, i) => ({
    indeks: i,
    kode: `B${it.baris}`,
    no_urut: i + 1,
    baris_tabel: it.baris,
    rhk_intervensi: it.rhk_intervensi,
    rhk: it.rhk,
    indikator: it.indikator,
    cara: it.cara_hitung,
    target_tahunan: it.target_tahunan,
    tw: [0, 1, 2, 3].map(q => it.tw[q] ?? '') as [string, string, string, string],
    renaksi_id: renaksiIdItem(it),
    punya,
  }));
  return { kartu, lengkap };
}
