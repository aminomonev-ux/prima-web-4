// lib/lkjip/tautan.ts — tabel LKJIP yang tertaut ke modul (E-Anggaran Rekap, Renaksi Cetak).
// Konsep: docs/konsep/lkjip/CONCEPT-lkjip-tabel-tertaut.md
//
// "Salinan bertaut": blok menyimpan RESEP (`Tautan`) + hasil tarikan terakhir sebagai sel biasa,
// jadi Word (docgen) tidak perlu tahu apa pun soal tautan. Di sini badan tabel disusun dari baris
// sumber + resep, dan hasil Perbarui dibandingkan dulu sebelum ditulis. Kepala tabel (header
// bertingkat, gabung sel judul) milik pengguna — tidak pernah disentuh berkas ini.
//
// MURNI: aman klien & server, tanpa jaringan/DB.

import { nilaiRumus, colLabel, sanitizeRows, hapusKolom, angkaKetikanId, FUNCS, RUJUKAN_HILANG, BATAS_KOLOM_TABEL, BATAS_BARIS_TABEL, type TabelCell, type TabelNumFmt, type TabelAlign } from './tabel';
import { bulatkanDesimal, tulisDesimal } from '@/lib/shared/desimal';
import { rapikanNamaEntitas } from '@/lib/shared/nama-resmi';
import { hitungAngka } from '@/lib/kinerja/rekap';

export const BATAS_KOLOM = BATAS_KOLOM_TABEL;
export const BATAS_BARIS = BATAS_BARIS_TABEL;
/** Batas skema `barisTangan` — layar menolak sisipan ke-201, bukan server sesudah barisnya terlanjur tampil. */
export const BATAS_BARIS_TANGAN = 200;
/** Batas `tautan.ringkas` tersimpan — harus sama dgn `TeksRingkasSchema` supaya `metaSama` tidak selalu salah. */
export const RINGKAS_MAKS = 500;
/** Batas masukan setelan/ringkas sebelum dipotong. Cukup untuk filter banyak baris (maks. 200 × 255 huruf per lajur). */
export const BATAS_MASUKAN_TAUTAN = 250_000;
export const potongRingkas = (s: string) => (s.length > RINGKAS_MAKS ? `${s.slice(0, RINGKAS_MAKS - 1)}…` : s);
/** Sel yang tidak bisa dihitung: Progres Negatif belum diisi, rumus gagal (bagi nol, kolom kosong). */
export const KOSONG = '—';
const INDENT = '    ';

export type JenisKolomSumber = 'teks' | 'angka' | 'rp' | 'persen';
export interface KolomSumber { kunci: string; label: string; jenis: JenisKolomSumber; grup?: string }

/**
 * Kolom `no` di SEMUA sumber adalah nomor urut barisnya sendiri. Di LKJIP nomornya dihitung ulang dari
 * baris yang TAMPIL — memakai nomor sumber apa adanya melompati nomor baris yang disembunyikan
 * (dilaporkan 2026-12-14: 6 lalu 8). Baris yang nomornya memang kosong (mis. JUMLAH) tetap kosong.
 */
export const kolomNomorUrutSumber = (kunci: string): boolean => kunci === 'no';
export interface BarisSumber {
  /** Identitas yang bertahan lintas Perbarui (baris tersembunyi & ringkasan perubahan bergantung padanya). */
  kunci:  string;
  label:  string;
  sel:    Record<string, string | number | null>;
  indent?: number;
  tebal?:  boolean;
  /**
   * Nama program yang dicakup baris ini untuk pencocokan sumber kedua mode "nama program":
   * baris program = dirinya; baris Tujuan/Sasaran = program di bawahnya; baris Kegiatan/Sub Kegiatan
   * = kosong (Rekap S/D Program tidak punya angka tingkat itu). `undefined` = sumber tidak punya pohon.
   */
  programCocok?: string[];
  /**
   * Jalur nama dari akar sampai tingkat baris ini (Renaksi: [program, kegiatan, sub kegiatan]) — pencocokan
   * sumber kedua mode "nama" mengikuti tingkat: baris kegiatan dicocokkan dengan baris kegiatan Rekap
   * (kedalaman S/D Kegiatan/Subkegiatan), bukan dengan total programnya.
   */
  cocokPath?: string[];
  /** Jalur Tujuan→Sasaran→Program→Kegiatan→Sub Kegiatan untuk nomor bertingkat, termasuk saat mode flat. */
  jejak?: string[];
  /** Mode dua lajur: baris kanan (anak) di bawah baris induk ini; `undefined` = sumber biasa. */
  anak?: BarisSumber[];
}
export interface HasilTarik {
  kolom:   KolomSumber[];
  baris:   BarisSumber[];
  catatan: string[];
  /** Judul tabel otomatis untuk setelan EFEKTIF (filter yang tidak berlaku tidak disebut). Kosong = sumber tidak mengatur judul. */
  judul?:  string;
  ringkas: string;
  /** Pilihan setelan yang baru diketahui sesudah menarik (mis. Pihak Pertama PK). */
  pilihan?: Record<string, string[]>;
  /**
   * Kabar yang TIDAK mengubah angka tabel — mis. sumber sudah punya versi lebih baru dari yang
   * sengaja dipakai (Murni). Tidak ikut dibandingkan Perbarui; hanya ditampilkan sebagai lencana.
   */
  info?: string[];
}

export type IsiKolom =
  /**
   * `kunciLain` (opsional): kolom ini diisi dari beberapa kolom sumber sekaligus — yang dipakai adalah
   * nilai PERTAMA yang tidak kosong. Dipakai untuk kolom gabungan "Program/Kegiatan", sebab tiap baris
   * sumber hanya mengisi kolom tingkatnya sendiri (dilaporkan 2026-12-14).
   */
  | { jenis: 'sumber'; kunci: string; kunciLain?: string[] }
  /** Kolom dari SUMBER KEDUA (modul lain) — nilainya diambil dari baris yang cocok menurut `sumberKedua.cocok`. */
  | { jenis: 'sumber2'; kunci: string }
  | { jenis: 'nomor' }
  /** Nomor bertingkat otomatis dari jalur entitas baris sumber atau `indent` (1, 1.1, 2, 2.1, …). */
  | { jenis: 'nomorTingkat' }
  | { jenis: 'rumus'; ekspresi: string }
  /** Diketik orangnya, diingat per KUNCI baris — ikut barisnya saat Perbarui mengubah urutan. */
  | { jenis: 'tangan'; nilai: Record<string, string> };
export type FormatKolom = 'teks' | 'angka' | 'rp' | 'persen';

/** Semua kolom sumber yang mengisi satu kolom tabel, berurutan: kunci utama lalu tambahannya. */
export function kunciSumberIsi(isi: IsiKolom): string[] {
  return isi.jenis === 'sumber' ? [isi.kunci, ...(isi.kunciLain ?? [])] : [];
}
export interface KolomTaut {
  isi:         IsiKolom;
  format?:     FormatKolom;
  desimal?:    number;
  /** Gabung baris berurutan yang isinya sama — pengganti gabung sel manual di badan (konsep §6.3). */
  gabungSama?: boolean;
  /** Uraian menjorok sesuai tingkat baris sumber (Rekap E-Anggaran). */
  bertingkat?: boolean;
}

/**
 * Baris yang diketik sendiri di tabel tertaut (klik kanan → Sisip baris tangan). Ditambatkan SESUDAH
 * baris sumber `setelah` (null = paling atas badan) dan bertahan saat Perbarui; `sel` sejajar `kolom`
 * (kolom Nomor & rumus dihitung, isinya diabaikan). Kunci barisnya di `kunciBaris` = `tangan:<id>`.
 */
export interface BarisTangan { id: string; setelah: string | null; sel: string[] }
export const AWALAN_BARIS_TANGAN = 'tangan:';
export const kunciBarisTangan = (id: string) => AWALAN_BARIS_TANGAN + id;
export const adalahBarisTangan = (kunci: string | undefined): boolean => !!kunci && kunci.startsWith(AWALAN_BARIS_TANGAN);

export type SumberTaut = 'kinerja-rekap' | 'kinerja-kelompok' | 'renaksi-cetak' | 'kinerja-laporan' | 'blud-realisasi' | 'pk' | 'kinerja-detail' | 'renaksi-rab' | 'iki' | 'iki-rekap';

/**
 * Sumber kedua: tabel boleh memuat kolom dari modul lain (mis. indikator Renaksi + anggaran E-Anggaran).
 * `cocok` menentukan cara mencocokkan baris: lewat nama program atau lewat sepasang kolom pilihan orangnya.
 * Nilainya hanya dibaca — sumber kedua tidak menambah atau membuang baris.
 */
export type CocokKedua =
  | { jenis: 'program' }
  | { jenis: 'indikator' }
  | { jenis: 'kolom'; kunci1: string; kunci2: string };
export interface SumberKedua { sumber: SumberTaut; setelan: Record<string, unknown>; cocok: CocokKedua }

/** Kunci pencocokan baris: nama program, atau isi kolom yang dipilih — dibandingkan tanpa beda huruf besar/spasi ganda. */
// Bintang penanda matriks ("PROGRAM X ***" di Renaksi, "** Sub kegiatan" di Rekap) dibuang seperti di
// layar — tanpa itu baris Renaksi tidak pernah cocok dengan baris E-Anggaran yang namanya tanpa bintang.
const normalCocok = (v: unknown) => rapikanNamaEntitas(String(v ?? '')).replace(/\*/g, ' ').trim().replace(/\s+/g, ' ').toUpperCase();
/** Nama program sumber, atau `label` bila sumbernya menyebut program di uraian (E-Anggaran Rekap). */
const namaProgram = (b: BarisSumber) => normalCocok(b.sel.program) || normalCocok(b.sel.label);
export const kunciCocokBaris = (b: BarisSumber, cocok: CocokKedua, sisi: 'kunci1' | 'kunci2'): string =>
  cocok.jenis === 'program' ? namaProgram(b)
    : cocok.jenis === 'indikator' ? b.kunci
    : normalCocok(b.sel[cocok[sisi]]);

const kolomTeksPertama = (ks: KolomSumber[]): string => (ks.find(k => k.jenis === 'teks') ?? ks[0])?.kunci ?? '';

/**
 * Pasangan kolom bawaan untuk mode "kolom pilihan". Nomor baris sengaja tidak pernah dipilih: mencocokkan
 * "no" 1 dengan "no" 1 menaruh rupiah milik baris lain tanpa satu pun tanda di layar (2026-12-15).
 */
export function pasanganCocokBawaan(k1: KolomSumber[], k2: KolomSumber[]): { kunci1: string; kunci2: string } {
  const ambil = (ks: KolomSumber[], pilihan: string[]) => pilihan.find(x => ks.some(k => k.kunci === x)) ?? kolomTeksPertama(ks);
  return { kunci1: ambil(k1, ['program', 'label']), kunci2: ambil(k2, ['label', 'program']) };
}

/** Sisi pencocok yang kuncinya tidak ada lagi di katalog sumbernya (katalog berganti, mis. ganti sumber). */
export function kunciCocokHilang(cocok: CocokKedua, k1: KolomSumber[], k2: KolomSumber[]): ('kunci1' | 'kunci2')[] {
  if (cocok.jenis !== 'kolom') return [];
  const hilang: ('kunci1' | 'kunci2')[] = [];
  if (!k1.some(k => k.kunci === cocok.kunci1)) hilang.push('kunci1');
  if (!k2.some(k => k.kunci === cocok.kunci2)) hilang.push('kunci2');
  return hilang;
}

/** Ganti sumber = katalog baru; kunci pencocok yang hilang diganti pasangan bawaannya, bukan dibiarkan kosong. */
export function cocokSetelahGantiSumber(cocok: CocokKedua, k1: KolomSumber[], k2: KolomSumber[]): CocokKedua {
  if (cocok.jenis !== 'kolom') return cocok;
  const bawaan = pasanganCocokBawaan(k1, k2);
  return { jenis: 'kolom', kunci1: k1.some(k => k.kunci === cocok.kunci1) ? cocok.kunci1 : bawaan.kunci1,
    kunci2: k2.some(k => k.kunci === cocok.kunci2) ? cocok.kunci2 : bawaan.kunci2 };
}

/** Kolom persen E-Anggaran Rekap yang diturunkan dari kolom mentah — dijumlah ulang saat barisnya banyak. */
const TURUNAN_REKAP = new Set(['targetPct', 'pctFisik', 'devFisik', 'capaianFisik', 'pctKeu', 'devKeu']);

/**
 * Nilai satu kolom sumber kedua untuk satu baris utama. Satu baris cocok = nilainya apa adanya;
 * beberapa baris cocok (baris Tujuan/Sasaran mencakup beberapa program) = rupiah/angka DIJUMLAH,
 * persen diturunkan ulang dari jumlah mentahnya; kolom teks tidak bisa dijumlah → null ("—").
 */
export function nilaiKedua(ks: KolomSumber, cocok: BarisSumber[]): string | number | null {
  if (!cocok.length) return null;
  if (cocok.length === 1) return cocok[0].sel[ks.kunci] ?? null;
  const jumlah = (k: string) => cocok.reduce((n, b) => n + (typeof b.sel[k] === 'number' ? b.sel[k] as number : 0), 0);
  if (ks.jenis === 'rp' || ks.jenis === 'angka') return jumlah(ks.kunci);
  if (ks.jenis === 'persen' && TURUNAN_REKAP.has(ks.kunci) && cocok.every(b => typeof b.sel.pagu === 'number')) {
    const h = hitungAngka(jumlah('pagu'), jumlah('targetRp'), jumlah('realFisik'), jumlah('realKeu'), jumlah('realKeuBulanIni'));
    const v = (h as unknown as Record<string, number | null>)[ks.kunci];
    return v ?? null;
  }
  return null;
}

export interface TimpaanSel {
  v?:     string;
  nf?:    TabelNumFmt;
  dec?:   number;
}
/** Suntingan sel badan tertaut per kunci baris & indeks kolom — bertahan saat Perbarui. */
export type Timpaan = Record<string, Record<number, TimpaanSel>>;
export interface GayaBaris { b?: true; bg?: string }
export type GayaBarisTaut = Record<string, GayaBaris>;

export interface Tautan {
  sumber:      SumberTaut;
  setelan:     Record<string, unknown>;
  /** Kolom tambahan dari modul lain (opsional). */
  sumberKedua?: SumberKedua;
  /** Sejajar dengan `kolom` tabel — pemetaan menempel pada KOLOM, bukan posisi. */
  kolom:       KolomTaut[];
  /** Izinkan angka sumber kedua (anggaran/realisasi) tampil di baris Tujuan; bawaan disembunyikan karena Tujuan biasanya milik Dinas. */
  tampilkanAngkaTujuan?: boolean;
  /** Sejajar dengan baris badan (sesudah `headerRows`). */
  kunciBaris:  string[];
  sembunyi:    string[];
  tebalInduk:  boolean;
  ditarikPada: string;
  ringkas:     string;
  catatan:     string[];
  barisTangan?: BarisTangan[];
  /** Suntingan sel badan tertaut (kecuali kolom nomor & rumus). */
  timpaan?:    Timpaan;
  /** Tebal & warna baris tertaut, per kunci baris. */
  gayaBaris?:  GayaBarisTaut;
}

/** Catat/timpa/hapus suntingan satu sel badan tertaut. */
export function timpaSel(t: Tautan, kunci: string, c: number, ubah: TimpaanSel | null): Tautan {
  const timpaan: Timpaan = { ...(t.timpaan ?? {}) };
  const baris = { ...(timpaan[kunci] ?? {}) };
  if (ubah === null) delete baris[c]; else baris[c] = ubah;
  if (Object.keys(baris).length) timpaan[kunci] = baris; else delete timpaan[kunci];
  const hasil = { ...t };
  if (Object.keys(timpaan).length) hasil.timpaan = timpaan; else delete hasil.timpaan;
  return hasil;
}

/** Atur tebal/latar satu baris tertaut; null = kembalikan ke gaya bawaan. */
export function gayaBarisSatu(t: Tautan, kunci: string, ubah: GayaBaris | null): Tautan {
  const gayaBaris: GayaBarisTaut = { ...(t.gayaBaris ?? {}) };
  if (ubah === null || (!ubah.b && !ubah.bg)) delete gayaBaris[kunci]; else gayaBaris[kunci] = ubah;
  const hasil = { ...t };
  if (Object.keys(gayaBaris).length) hasil.gayaBaris = gayaBaris; else delete hasil.gayaBaris;
  return hasil;
}

export function petakanTimpaan(t: Timpaan | undefined, peta: (number | null)[]): Timpaan | undefined {
  if (!t) return undefined;
  const keluar: Timpaan = {};
  for (const [kunci, kolom] of Object.entries(t)) {
    const baru: Record<number, TimpaanSel> = {};
    for (const [c, sel] of Object.entries(kolom)) {
      const tujuan = peta[Number(c)];
      if (tujuan !== null && tujuan !== undefined) baru[tujuan] = sel;
    }
    if (Object.keys(baru).length) keluar[kunci] = baru;
  }
  return Object.keys(keluar).length ? keluar : undefined;
}

export function formatBawaan(jenis: JenisKolomSumber): FormatKolom {
  return jenis === 'persen' ? 'persen' : jenis === 'teks' ? 'teks' : 'angka';
}

/** Desimal yang memang dimiliki angkanya (maks. 2) — 7,5 tetap "7,5", bukan "7,50". */
function desimalOtomatis(n: number): number {
  const s = String(bulatkanDesimal(n, 2));
  const titik = s.indexOf('.');
  return titik < 0 ? 0 : s.length - titik - 1;
}

/**
 * Satu nilai sumber → sel. Persen SUMBER disimpan ×100 (55,07) sedangkan sel `pct` LKJIP
 * beraturan Excel (0,5 → 50%), jadi dibagi 100 — tanpa itu tampil 5507%.
 */
export function selDariNilai(
  nilai: string | number | null | undefined, jenis: JenisKolomSumber, format: FormatKolom, desimal?: number,
): TabelCell {
  if (nilai == null || (typeof nilai === 'number' && !Number.isFinite(nilai))) {
    return { v: format === 'persen' || jenis === 'persen' ? KOSONG : '' };
  }
  if (typeof nilai === 'string') return { v: nilai };
  if (format === 'teks') return { v: tulisDesimal(nilai) };
  const n = format === 'persen' && jenis === 'persen' ? nilai / 100 : nilai;
  const nf: TabelNumFmt = format === 'rp' ? 'rp' : format === 'persen' ? 'pct' : 'num';
  const dec = desimal ?? (format === 'persen' ? 2 : jenis === 'rp' || format === 'rp' ? 0 : desimalOtomatis(nilai));
  return { v: String(n), nf, dec };
}

function indeksKolom(huruf: string): number {
  let c = 0;
  for (const ch of huruf.toUpperCase()) c = c * 26 + (ch.charCodeAt(0) - 64);
  return c - 1;
}

const TOKEN_RUMUS = /[A-Za-z]+\d+|[A-Za-z]+|\d+\.?\d*|\.\d+|>=|<=|<>|!=|==|[-+*/^(),:%<>=]|\S/g;
const OPERATOR = /^(>=|<=|<>|!=|==|[-+*/^(),:%<>=])$/;
const ANGKA = /^\d+\.?\d*$|^\.\d+$/;

export type PeriksaRumus = { rujukan: number[]; terjemahan: string } | { galat: string };

/**
 * T4: rumus kolom (`=C-D`) mengikuti kolomnya saat kolom dipindah atau dihapus di modal.
 * `peta[lama]` = indeks baru, `null` = kolomnya dihapus → `#REF!` (Masukkan ditahan sampai ditulis ulang).
 * Dulu memindah kolom C membuat rumus diam-diam menunjuk kolom lain.
 */
export function petakanRumusKolom(ekspresi: string, peta: (number | null)[]): string {
  const toks = ekspresi.match(TOKEN_RUMUS) ?? [];
  let keluar = '', i = 0, pos = 0;
  for (const t of toks) {
    const di = ekspresi.indexOf(t, pos);
    keluar += ekspresi.slice(pos, di);
    pos = di + t.length;
    const huruf = /^[A-Za-z]+$/.test(t) && toks[i + 1] !== '(' && !FUNCS.has(t.toUpperCase());
    i++;
    if (!huruf) { keluar += t; continue; }
    const baru = peta[indeksKolom(t)];
    keluar += baru === undefined ? t : baru === null ? RUJUKAN_HILANG : colLabel(baru);
  }
  return keluar + ekspresi.slice(pos);
}

/**
 * Rumus kolom ditulis dengan HURUF kolom tanpa nomor baris (`=C-D`), berlaku untuk tiap baris.
 * `terjemahan` = rumus sel untuk tabel satu baris (`C1-D1`), dihitung evaluator tabel yang sama.
 */
export function periksaRumusKolom(ekspresi: string, ncol: number, kolomSendiri: number): PeriksaRumus {
  const teks = ekspresi.trim().replace(/^=/, '').trim();
  if (!teks) return { galat: 'Rumus masih kosong.' };
  if (teks.includes(RUJUKAN_HILANG)) return { galat: 'Rumus merujuk kolom yang sudah dihapus — tulis ulang rumusnya.' };
  const toks = teks.match(TOKEN_RUMUS) ?? [];
  const rujukan = new Set<number>();
  const keluar: string[] = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (/^[A-Za-z]+\d+$/.test(t)) {
      return { galat: `Tulis huruf kolomnya saja (mis. ${t.replace(/\d+$/, '').toUpperCase()}, bukan ${t.toUpperCase()}) — rumus berlaku untuk tiap baris.` };
    }
    if (/^[A-Za-z]+$/.test(t)) {
      const huruf = t.toUpperCase();
      if (toks[i + 1] === '(') {
        if (!FUNCS.has(huruf)) return { galat: `Fungsi ${huruf} tidak dikenal. Yang tersedia: ${[...FUNCS].join(', ')}.` };
        keluar.push(huruf);
        continue;
      }
      const c = indeksKolom(huruf);
      if (c < 0 || c >= ncol) return { galat: `Kolom ${huruf} tidak ada — tabel ini kolom A sampai ${colLabel(ncol - 1)}.` };
      if (c === kolomSendiri) return { galat: 'Rumus tidak boleh merujuk kolomnya sendiri.' };
      // Rentang C:E → semua kolom di antaranya ikut dirujuk.
      if (toks[i + 1] === ':' && /^[A-Za-z]+$/.test(toks[i + 2] ?? '')) {
        const akhir = indeksKolom(toks[i + 2]);
        if (akhir < 0 || akhir >= ncol) return { galat: `Kolom ${toks[i + 2].toUpperCase()} tidak ada — tabel ini kolom A sampai ${colLabel(ncol - 1)}.` };
        for (let k = Math.min(c, akhir); k <= Math.max(c, akhir); k++) {
          if (k === kolomSendiri) return { galat: 'Rumus tidak boleh merujuk kolomnya sendiri.' };
          rujukan.add(k);
        }
        keluar.push(`${huruf}1:${toks[i + 2].toUpperCase()}1`);
        i += 2;
        continue;
      }
      rujukan.add(c);
      keluar.push(`${huruf}1`);
      continue;
    }
    if (ANGKA.test(t) || OPERATOR.test(t)) { keluar.push(t); continue; }
    // `$` sengaja tidak diterima: rumus kolom berlaku per baris dan hurufnya diganti otomatis saat kolom
    // dipindah — rujukan absolut tidak punya arti di sini (beda dgn rumus sel, yang menerimanya).
    if (t === '$') return { galat: 'Tanda $ tidak dipakai di rumus kolom — tulis huruf kolomnya saja (mis. C-D, bukan $C-$D).' };
    return { galat: `Tanda "${t}" tidak dikenal di rumus.` };
  }
  return { rujukan: [...rujukan].sort((a, b) => a - b), terjemahan: keluar.join('') };
}

/**
 * Sel berformat menyimpan angka MESIN (tarikan modul, sel rumus, ketikan di sel berformat); sel polos
 * berisi ketikan orang — isian tangan "1.250.000" dulu dibaca `Number()` → NaN → rumusnya "—".
 */
function angkaSel(sel: TabelCell | undefined): number | null {
  const v = (sel?.v ?? '').trim();
  if (v === '' || v === KOSONG) return null;
  if (!sel?.nf) return angkaKetikanId(v);
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Kolom rumus satu baris. Dihitung saat ditarik dan disimpan sebagai ANGKA (Word tidak pernah
 * menerima rumus). Rujukan kosong atau gagal hitung → "—", bukan 0 dan bukan "#ERR": `#ERR` dari
 * `displayValue` akan tercetak di dokumen resmi, 0 menyamarkan data yang belum ada.
 */
function hitungRumusBaris(baris: TabelCell[], kolom: KolomTaut[]): void {
  const ncol = kolom.length;
  const periksa = kolom.map((k, c) => (k.isi.jenis === 'rumus' ? periksaRumusKolom(k.isi.ekspresi, ncol, c) : null));
  const selesai = new Set<number>();
  kolom.forEach((k, c) => { if (k.isi.jenis !== 'rumus') selesai.add(c); });
  let maju = true;
  while (maju) {
    maju = false;
    periksa.forEach((p, c) => {
      if (!p || selesai.has(c)) return;
      if ('galat' in p) { baris[c] = { v: KOSONG }; selesai.add(c); maju = true; return; }
      if (!p.rujukan.every(r => selesai.has(r))) return;
      selesai.add(c); maju = true;
      if (p.rujukan.some(r => angkaSel(baris[r]) === null)) { baris[c] = { v: KOSONG }; return; }
      // Sel bantu berformat angka → dibaca sebagai angka MESIN ("0.125" bukan "125" gaya ribuan).
      const satuBaris: TabelCell[][] = [baris.map((s, i) => (i === c ? { v: `=${p.terjemahan}` } : { v: String(angkaSel(s) ?? ''), nf: 'num' as const }))];
      const hasil = nilaiRumus(satuBaris, 0, c);
      const k = kolom[c];
      baris[c] = Number.isFinite(hasil)
        ? selDariNilai(hasil, 'angka', k.format ?? 'angka', k.desimal)
        : { v: KOSONG };
    });
  }
  // Yang tersisa saling merujuk (siklus) — tak punya jawaban.
  periksa.forEach((p, c) => { if (p && !selesai.has(c)) baris[c] = { v: KOSONG }; });
}

/**
 * Gabung otomatis gaya pivot: hanya baris BERURUTAN yang isinya sama & tidak kosong, dan hanya di
 * dalam gabungan kolom ber-gabung di KIRINYA — dua kegiatan bernama sama di bawah dua program
 * berbeda tidak tergabung. Dihitung ulang tiap Perbarui, jadi tidak bisa salah tempat seperti
 * gabungan manual "baris 1 s/d 3".
 */
function gabungOtomatis(rows: TabelCell[][], kolom: KolomTaut[], mulai = 0): void {
  let segmen: [number, number][] = rows.length ? [[0, rows.length]] : [];
  kolom.forEach((k, c) => {
    if (c < mulai) return;
    // Isian tangan tidak digabung: sel yang tertutup gabungan akan kehilangan ketikannya.
    if (!k.gabungSama || k.isi.jenis === 'tangan') return;
    const baru: [number, number][] = [];
    for (const [awal, akhir] of segmen) {
      let i = awal;
      while (i < akhir) {
        const v = rows[i][c].v;
        let j = i + 1;
        const kosong = v === '' || v === KOSONG;
        // Baris kosong berurutan tetap satu segmen supaya kolom gabung di kanannya masih bisa
        // bergabung (mis. Tujuan/Sasaran kosong di baris program tidak memutus Program/Kegiatan).
        if (kosong) while (j < akhir && (rows[j][c].v === '' || rows[j][c].v === KOSONG)) j++;
        else while (j < akhir && rows[j][c].v === v) j++;
        if (!kosong && j - i > 1) {
          rows[i][c] = { ...rows[i][c], rs: j - i };
          for (let r = i + 1; r < j; r++) rows[r][c] = { v: '', h: true };
        }
        baru.push([i, j]);
        i = j;
      }
    }
    segmen = baru;
  });
}

export interface HasilBadan {
  rows:        TabelCell[][];
  kunciBaris:  string[];
  /** Indeks kolom LKJIP yang menunjuk kolom sumber yang tidak ada lagi (mis. setelan Renaksi berubah). */
  kolomHilang: number[];
  galatRumus:  { kolom: number; pesan: string }[];
  /** Baris tangan yang baris tambatannya sudah tidak ada di sumber — ditaruh di akhir badan. */
  barisTanganPindah: string[];
}

type BarisBadan = { jenis: 'sumber'; b: BarisSumber } | { jenis: 'tangan'; t: BarisTangan };
type BarisDua = { jenis: 'dua'; kiri: BarisSumber; kanan: BarisSumber | null; ke: number; jumlah: number };
type BarisTampil = BarisBadan | BarisDua;

/**
 * Urutan badan: baris tangan berjangkar `null` paling atas, lalu tiap baris sumber diikuti baris
 * tangan yang ditambatkan padanya — termasuk baris sumber yang DISEMBUNYIKAN, jadi menyembunyikan
 * baris tidak memindahkan ketikan orang. Jangkar yang hilang dari sumber → akhir badan.
 */
function urutanBadan(hasil: HasilTarik, sembunyi: Set<string>, tangan: readonly BarisTangan[]): { urut: BarisBadan[]; pindah: string[] } {
  const perJangkar = new Map<string | null, BarisTangan[]>();
  for (const t of tangan) perJangkar.set(t.setelah, [...(perJangkar.get(t.setelah) ?? []), t]);
  const ikut = (k: string | null) => (perJangkar.get(k) ?? []).map(t => ({ jenis: 'tangan' as const, t }));
  const urut: BarisBadan[] = [...ikut(null)];
  for (const b of hasil.baris) {
    if (!sembunyi.has(b.kunci)) urut.push({ jenis: 'sumber', b });
    urut.push(...ikut(b.kunci));
  }
  const ada = new Set(hasil.baris.map(b => b.kunci));
  const yatim = tangan.filter(t => t.setelah !== null && !ada.has(t.setelah));
  urut.push(...yatim.map(t => ({ jenis: 'tangan' as const, t })));
  return { urut, pindah: yatim.map(t => t.id) };
}

interface KonfigurasiDuaLajur { batasKolom: number; tampilKosong: boolean }

function bacaKonfigurasiDuaLajur(setelan: Record<string, unknown> | undefined, ncol: number): KonfigurasiDuaLajur {
  const mentah = setelan?.duaLajur;
  const o = (mentah && typeof mentah === 'object' ? mentah : {}) as Record<string, unknown>;
  const batas = typeof o.batasKolom === 'number' && Number.isFinite(o.batasKolom)
    ? Math.max(0, Math.min(ncol, Math.floor(o.batasKolom))) : Math.min(4, ncol);
  return { batasKolom: batas, tampilKosong: o.tampilKosong !== false };
}

/** Dua lajur: tiap baris kiri diulang sebanyak anaknya; baris tangan tetap menempel pada kunci anak. */
function urutanBadanDua(
  hasil: HasilTarik, sembunyi: Set<string>, tangan: readonly BarisTangan[], tampilKosong: boolean,
): { urut: BarisTampil[]; pindah: string[] } {
  const perJangkar = new Map<string | null, BarisTangan[]>();
  for (const t of tangan) perJangkar.set(t.setelah, [...(perJangkar.get(t.setelah) ?? []), t]);
  const ikut = (k: string | null) => (perJangkar.get(k) ?? []).map(t => ({ jenis: 'tangan' as const, t }));
  const urut: BarisTampil[] = [...ikut(null)];
  const ada = new Set<string>();
  for (const b of hasil.baris) {
    ada.add(b.kunci);
    for (const a of b.anak ?? []) ada.add(a.kunci);
  }
  for (const b of hasil.baris) {
    const anak = b.anak ?? [];
    const tampak = anak.filter(a => !sembunyi.has(a.kunci));
    if (!sembunyi.has(b.kunci)) {
      if (tampak.length) {
        // Baris tangan di antara anak ikut dihitung di blok kiri; yang menempel sesudah anak
        // terakhir tetap di luar gabungan. Tanpa ini rowSpan kurang dan anak terakhir lepas saat Perbarui.
        const ikutAnak = tampak.map(a => ikut(a.kunci));
        const jumlah = ikutAnak.reduce((n, t, i) => n + 1 + (i < ikutAnak.length - 1 ? t.length : 0), 0);
        tampak.forEach((a, i) => {
          urut.push({ jenis: 'dua', kiri: b, kanan: a, ke: i, jumlah });
          urut.push(...ikutAnak[i]);
        });
      } else if (tampilKosong) {
        urut.push({ jenis: 'dua', kiri: b, kanan: null, ke: 0, jumlah: 1 });
      }
    }
    for (const a of anak) if (sembunyi.has(a.kunci)) urut.push(...ikut(a.kunci));
    urut.push(...ikut(b.kunci));
  }
  const yatim = tangan.filter(t => t.setelah !== null && !ada.has(t.setelah));
  urut.push(...yatim.map(t => ({ jenis: 'tangan' as const, t })));
  return { urut, pindah: yatim.map(t => t.id) };
}

function petaNomorTingkat(
  daftar: readonly (BarisSumber | null)[], jejakBaris: (b: BarisSumber) => string[],
): Map<number, string> {
  const keluar = new Map<number, string>();
  if (daftar.some(b => b && jejakBaris(b).length > 0)) {
    const nomorJalur = new Map<string, string>();
    const hitungJalur = new Map<string, number>();
    daftar.forEach((b, urut) => {
      if (!b) { keluar.set(urut, ''); return; }
      const jalur = jejakBaris(b);
      if (!jalur.length) { keluar.set(urut, ''); return; }
      const kunciJalur = JSON.stringify(jalur);
      let nomor = nomorJalur.get(kunciJalur);
      if (!nomor) {
        const kunciInduk = JSON.stringify(jalur.slice(0, -1));
        const n = (hitungJalur.get(kunciInduk) ?? 0) + 1;
        hitungJalur.set(kunciInduk, n);
        const nomorInduk = jalur.length > 1 ? nomorJalur.get(kunciInduk) ?? '' : '';
        nomor = nomorInduk ? `${nomorInduk}.${n}` : String(n);
        nomorJalur.set(kunciJalur, nomor);
      }
      keluar.set(urut, nomor);
    });
  } else {
    const penghitung: number[] = [];
    daftar.forEach((b, urut) => {
      if (!b) { keluar.set(urut, ''); return; }
      const d = Math.max(0, b.indent ?? 0);
      penghitung.length = Math.max(penghitung.length, d + 1);
      penghitung[d] = (penghitung[d] ?? 0) + 1;
      for (let i = d + 1; i < penghitung.length; i++) penghitung[i] = 0;
      keluar.set(urut, penghitung.slice(0, d + 1).join('.'));
    });
  }
  return keluar;
}

/**
 * Sel baris tangan di kolom sumber memakai format angka kolomnya (dari sel sumber pertama yang
 * berformat) — tanpa itu ketikan 250000000 tampil mentah di samping 1.800.000.000. Dipakai bangun
 * ulang DAN aksi lokal: `selSama` membandingkan nf/dec, beda format = lencana "berubah" palsu.
 */
function pasangFormatTangan(rows: TabelCell[][], kunciBaris: readonly string[], kolom: readonly KolomTaut[]): void {
  kolom.forEach((k, c) => {
    if (k.isi.jenis !== 'sumber') return;
    const contoh = rows.find((r, i) => !adalahBarisTangan(kunciBaris[i]) && r[c]?.nf && !r[c].h)?.[c];
    if (!contoh) return;
    rows.forEach((r, i) => {
      if (!adalahBarisTangan(kunciBaris[i])) return;
      r[c] = { ...r[c], nf: contoh.nf };
      if (contoh.dec === undefined) delete r[c].dec; else r[c].dec = contoh.dec;
    });
  });
}

/** Hasil tarikan SUMBER KEDUA + cara mencocokkan barisnya. null/absen = tabel hanya satu sumber. */
export interface TarikanKedua { hasil: HasilTarik; cocok: CocokKedua }

/** Tingkat terdalam yang punya identitas di baris ini (Tujuan/Sasaran/Program/Kegiatan/Sub). */
function tingkatEntitasIndikator(b: BarisSumber): string | null {
  return ['sub_kegiatan', 'kegiatan', 'program', 'sasaran', 'tujuan']
    .find(k => typeof b.sel[k] === 'string' && String(b.sel[k]).trim() !== '') ?? null;
}

/** Kunci kelompok indikator seentitas: tingkat (kolom identitas terdalam) + jalur induk. */
function kunciEntitasIndikator(b: BarisSumber): string | null {
  const tingkat = tingkatEntitasIndikator(b);
  const jalur = b.cocokPath?.length ? b.cocokPath.map(normalCocok).join('\u0000') : '';
  if (tingkat) {
    if (jalur) return `${tingkat}|${jalur}`;
    const rantai = tingkat === 'sub_kegiatan' ? [b.sel.program, b.sel.kegiatan, b.sel.sub_kegiatan]
      : tingkat === 'kegiatan' ? [b.sel.program, b.sel.kegiatan]
      : tingkat === 'program' ? [b.sel.program]
      : tingkat === 'sasaran' ? [b.sel.tujuan, b.sel.sasaran]
      : [b.sel.tujuan];
    return `${tingkat}|${rantai.map(normalCocok).join('\u0000')}`;
  }
  if (jalur) return `jalur${b.cocokPath!.length}|${jalur}`;
  const prog = normalCocok(b.sel.program);
  return prog ? `program|${prog}` : null;
}

export function bangunBadan(
  hasil: HasilTarik,
  resep: Pick<Tautan, 'kolom' | 'sembunyi' | 'tebalInduk' | 'barisTangan' | 'timpaan' | 'gayaBaris' | 'tampilkanAngkaTujuan'> & { setelan?: Record<string, unknown> },
  kedua?: TarikanKedua | null,
): HasilBadan {
  const ncol = resep.kolom.length;
  const sumber = new Map(hasil.kolom.map(k => [k.kunci, k]));
  const sumber2 = new Map((kedua?.hasil.kolom ?? []).map(k => [k.kunci, k]));
  // Satu kunci bisa dimiliki beberapa baris (mis. satu program punya beberapa indikator) — untuk mode
  // kolom yang dipakai yang PERTAMA; untuk mode nama semuanya, sebab baris Tujuan/Sasaran menjumlahkan
  // seluruh program di bawahnya (dilaporkan 2026-12-15: realisasi kosong di pohon).
  const peta2 = new Map<string, BarisSumber[]>();
  const petaJalur2 = new Map<string, BarisSumber[]>();
  const dorong = (peta: Map<string, BarisSumber[]>, k: string, b: BarisSumber) => {
    const d = peta.get(k);
    if (d) d.push(b); else peta.set(k, [b]);
  };
  let tumpuk: string[] = [];
  // Cocokkan hanya baris yang tampil: saringan sumber kedua memotong baris sekaligus angka induknya,
  // jadi jumlah Tujuan/Sasaran sama dengan anak yang tampil (§11).
  for (const b of kedua?.hasil.baris ?? []) {
    const k = kunciCocokBaris(b, kedua!.cocok, 'kunci2');
    if (k) dorong(peta2, k, b);
    // Jalur nama menurut indentasi sumber berhierarki (mis. Rekap): baris kegiatan dicocokkan dengan
    // kegiatan bernama sama di bawah program yang sama, bukan total programnya. Didaftarkan sebagai
    // AKHIRAN jalur supaya baris akar sumber (mis. baris JUMLAH Rekap) tidak menggeser kedalamannya.
    if (typeof b.indent === 'number') {
      tumpuk = tumpuk.slice(0, b.indent);
      tumpuk[b.indent] = normalCocok(b.label);
      for (let i = 0; i <= b.indent; i++) {
        const potong = tumpuk.slice(i);
        if (potong.every(Boolean)) dorong(petaJalur2, potong.join('\u0000'), b);
      }
    }
  }
  const cocokUntuk = (b: BarisSumber): BarisSumber[] => {
    if (!kedua) return [];
    if (kedua.cocok.jenis === 'program') {
      if (b.cocokPath?.length && petaJalur2.size) {
        return petaJalur2.get(b.cocokPath.map(normalCocok).join('\u0000')) ?? [];
      }
      if (b.programCocok) {
        const lihat = new Set<string>();
        const keluar: BarisSumber[] = [];
        for (const nama of b.programCocok) {
          for (const c of peta2.get(normalCocok(nama)) ?? []) {
            if (lihat.has(c.kunci)) continue;
            lihat.add(c.kunci); keluar.push(c);
          }
        }
        return keluar;
      }
    }
    const satu = peta2.get(kunciCocokBaris(b, kedua.cocok, 'kunci1'));
    return satu ? [satu[0]] : [];
  };
  const sembunyi = new Set(resep.sembunyi);
  const adaDua = hasil.baris.some(b => b.anak !== undefined);
  const dua = adaDua ? bacaKonfigurasiDuaLajur(resep.setelan, ncol) : null;
  const { urut: tampil, pindah }: { urut: BarisTampil[]; pindah: string[] } = dua
    ? urutanBadanDua(hasil, sembunyi, resep.barisTangan ?? [], dua.tampilKosong)
    : urutanBadan(hasil, sembunyi, resep.barisTangan ?? []);
  const kolomHilang: number[] = [];
  const galatRumus: HasilBadan['galatRumus'] = [];
  resep.kolom.forEach((k, i) => {
    if (k.isi.jenis === 'sumber' && kunciSumberIsi(k.isi).some(kunci => !sumber.has(kunci))) kolomHilang.push(i);
    if (k.isi.jenis === 'sumber2' && !sumber2.has(k.isi.kunci)) kolomHilang.push(i);
    if (k.isi.jenis === 'rumus') {
      const p = periksaRumusKolom(k.isi.ekspresi, ncol, i);
      if ('galat' in p) galatRumus.push({ kolom: i, pesan: p.galat });
    }
  });
  const kunciBaris = tampil.map(x => (x.jenis === 'tangan' ? kunciBarisTangan(x.t.id)
    : x.jenis === 'dua' ? (x.kanan?.kunci ?? x.kiri.kunci) : x.b.kunci));
  const nomorSumber = resep.kolom.map(k => (k.isi.jenis === 'sumber' && kolomNomorUrutSumber(k.isi.kunci)));
  // Program berindikator banyak: rupiah E-Anggaran menempel ke indikator yang memang beranggaran di
  // sumber utama (anggaran per indikator Renaksi); saudaranya ditulis "—" supaya satu pagu program
  // tidak terbaca dobel di tiap indikator. Hanya berlaku bila sumber utama punya kolom anggaran.
  const tanpaRupiah = new Set<string>();
  const beranggaranSendiri = (b: BarisSumber) => {
    const v = b.sel.anggaran;
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
    return Number.isFinite(n) && n > 0;
  };
  const barisSumberTampil = (): BarisSumber[] => {
    const peta = new Map<string, BarisSumber>();
    for (const x of tampil) {
      if (x.jenis === 'sumber') peta.set(x.b.kunci, x.b);
      else if (x.jenis === 'dua') {
        peta.set(x.kiri.kunci, x.kiri);
        if (x.kanan) peta.set(x.kanan.kunci, x.kanan);
      }
    }
    return [...peta.values()];
  };
  // Hanya bermakna bila baris yang TAMPIL memang punya anggaran sendiri: tabel Tujuan/Sasaran (Tabel 20)
  // memakai kolom anggaran katalog tanpa nilainya, jadi aturan ini tak boleh menyembunyikan angka E-Anggaran.
  const barisSumber = barisSumberTampil();
  const adaAnggaranUtama = barisSumber.some(beranggaranSendiri);
  // Baris Tujuan biasanya milik Dinas, sedangkan RS biasanya berhenti di Sasaran — angka sumber
  // kedua di baris Tujuan disembunyikan kecuali diminta lewat "Tampilkan anggaran & realisasi di Tujuan".
  const tujuanDisembunyikan = (b: BarisSumber) => tingkatEntitasIndikator(b) === 'tujuan';
  if (kedua && !resep.tampilkanAngkaTujuan) {
    for (const b of barisSumber) if (tujuanDisembunyikan(b)) tanpaRupiah.add(b.kunci);
  }
  // Mode rollup per indikator: tiap baris adalah indikator sendiri dengan angka inklusif, jadi
  // aturan "satu pemilik rupiah" tidak berlaku (angka sasaran/indikator saudara tidak disembunyikan).
  if (kedua && adaAnggaranUtama && kedua.cocok.jenis !== 'indikator') {
    const perEntitas = new Map<string, BarisSumber[]>();
    for (const b of barisSumber) {
      if (resep.tampilkanAngkaTujuan && tujuanDisembunyikan(b)) continue;
      const kunci = kunciEntitasIndikator(b);
      if (!kunci) continue;
      const d = perEntitas.get(kunci);
      if (d) d.push(b); else perEntitas.set(kunci, [b]);
    }
    for (const isi of perEntitas.values()) {
      const pemilik = isi.filter(beranggaranSendiri);
      if (pemilik.length === 0) {
        // Entitas tanpa anggaran: jangan menampilkan angka sumber kedua yang bukan miliknya.
        for (const b of isi) tanpaRupiah.add(b.kunci);
        continue;
      }
      if (isi.length < 2 || pemilik.length !== 1) continue;
      for (const b of isi) if (b !== pemilik[0]) tanpaRupiah.add(b.kunci);
    }
  }
  const timpaan = resep.timpaan ?? {};
  const gayaBaris = resep.gayaBaris ?? {};
  let nomorBerjalan = 0;
  const jejakBaris = (b: BarisSumber): string[] => {
    if (b.jejak?.length) return b.jejak;
    const hasil: string[] = [];
    for (const k of ['tujuan', 'sasaran', 'program', 'kegiatan', 'sub_kegiatan']) {
      const v = b.sel[k];
      if (typeof v === 'string' && v.trim()) hasil.push(v.trim());
    }
    return hasil;
  };
  // Gabung sama lintas celah hierarki: pohon Renaksi menaruh baris kegiatan di antara dua baris
  // program (indikator program 1, kegiatannya, indikator program 2, …), jadi nama program yang sama
  // tidak pernah bersebelahan dan Gabung sama diam. Baris sesama jalur yang namanya sama ditarik
  // berurutan di atas anak-anaknya supaya jadi SATU sel (bentuk tabel hierarki biasa). Hanya berlaku
  // bila baris di antaranya memang turunan baris itu — program lain di sasaran sama tidak ikut.
  const kolomGabung = resep.kolom.map((k, c) => ({ k, c }))
    .filter(({ k }) => k.gabungSama && k.isi.jenis === 'sumber' && !kolomNomorUrutSumber(k.isi.kunci));
  if (kolomGabung.length && tampil.length > 1 && tampil.every(x => x.jenis === 'sumber')) {
    const barisTampil = tampil.map(x => (x as { jenis: 'sumber'; b: BarisSumber }).b);
    const jejak = barisTampil.map(jejakBaris);
    if (jejak.some(j => j.length > 0)) {
      const nilaiKolom = (b: BarisSumber, k: KolomTaut): string => {
        if (k.isi.jenis !== 'sumber') return '';
        for (const kunci of kunciSumberIsi(k.isi)) {
          const v = b.sel[kunci];
          if (v !== null && v !== undefined && String(v).trim() !== '') return String(v).trim();
        }
        return '';
      };
      const jalurSama = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);
      const turunan = (anak: string[], induk: string[]) => anak.length > induk.length && induk.every((v, i) => anak[i] === v);
      const pindahBaris = (dari: number, ke: number) => {
        const [x] = tampil.splice(dari, 1); tampil.splice(ke, 0, x);
        const [b] = barisTampil.splice(dari, 1); barisTampil.splice(ke, 0, b);
        const [j] = jejak.splice(dari, 1); jejak.splice(ke, 0, j);
      };
      for (const { k } of kolomGabung) {
        let i = 0;
        while (i < tampil.length) {
          const jt = jejak[i];
          const vt = nilaiKolom(barisTampil[i], k);
          if (!vt || !jt.length) { i++; continue; }
          let pindah = -1;
          for (let j = i + 1; j < tampil.length; j++) {
            if (jalurSama(jejak[j], jt)) {
              if (nilaiKolom(barisTampil[j], k) === vt) pindah = j;
              break;
            }
            if (!turunan(jejak[j], jt)) break;
          }
          if (pindah < 0) { i++; continue; }
          pindahBaris(pindah, i + 1);
          i++;
        }
      }
    }
  }
  const nomorTingkat = petaNomorTingkat(tampil.map(x => x.jenis === 'sumber' ? x.b : null), jejakBaris);
  const nomorTingkatKiri = dua
    ? petaNomorTingkat(tampil.map(x => x.jenis === 'dua' ? x.kiri : x.jenis === 'sumber' ? x.b : null), jejakBaris)
    : nomorTingkat;
  const nomorTingkatKanan = dua
    ? petaNomorTingkat(tampil.map(x => x.jenis === 'dua' ? x.kanan : null), jejakBaris)
    : nomorTingkat;
  const isiSelSumber = (b: BarisSumber, k: KolomTaut, c: number, nomorTingkatNilai: string, urut: number): TabelCell => {
    if (k.isi.jenis === 'nomor') return { v: String(urut + 1) };
    if (k.isi.jenis === 'nomorTingkat') return { v: nomorTingkatNilai };
    if (k.isi.jenis === 'rumus') return { v: '' };
    if (k.isi.jenis === 'tangan') return { v: k.isi.nilai[b.kunci] ?? '' };
    let sel: TabelCell;
    if (k.isi.jenis === 'sumber2') {
      const ks2 = sumber2.get(k.isi.kunci);
      if (!ks2) sel = { v: KOSONG };
      else if (tanpaRupiah.has(b.kunci) && ks2.jenis !== 'teks') sel = { v: KOSONG };
      else {
        const nilai = nilaiKedua(ks2, cocokUntuk(b));
        sel = nilai === null ? { v: KOSONG } : selDariNilai(nilai, ks2.jenis, k.format ?? formatBawaan(ks2.jenis), k.desimal);
      }
    } else {
      const ks = sumber.get(k.isi.kunci);
      if (!ks) sel = { v: '' };
      else if (kolomNomorUrutSumber(ks.kunci)) {
        // Nomor sumber hanya penanda "baris ini bernomor" — angkanya milik urutan baris yang tampil.
        sel = String(b.sel[ks.kunci] ?? '').trim() === '' ? { v: '' } : { v: String(++nomorBerjalan) };
      } else {
        sel = selDariNilai(b.sel[ks.kunci], ks.jenis, k.format ?? formatBawaan(ks.jenis), k.desimal);
        // Kolom gabungan (Program/Kegiatan): nilai pertama yang terisi yang dipakai, urut sesuai resep.
        for (const lain of k.isi.kunciLain ?? []) {
          if (sel.v !== '' && sel.v !== KOSONG) break;
          const kl = sumber.get(lain);
          if (!kl) continue;
          const s2 = selDariNilai(b.sel[kl.kunci], kl.jenis, k.format ?? formatBawaan(kl.jenis), k.desimal);
          if (s2.v !== '' && s2.v !== KOSONG) sel = s2;
        }
        if (k.bertingkat && b.indent && !sel.nf && sel.v) sel.v = INDENT.repeat(b.indent) + sel.v;
      }
    }
    const tp = timpaan[b.kunci]?.[c];
    if (tp) {
      sel = { ...sel };
      if (tp.v !== undefined) sel.v = tp.v;
      if (tp.nf !== undefined) sel.nf = tp.nf;
      if (tp.dec !== undefined) sel.dec = tp.dec;
      else if (tp.nf !== undefined) delete sel.dec;
    }
    return sel;
  };
  const rows = tampil.map((x, urut): TabelCell[] => {
    if (x.jenis === 'tangan') {
      return resep.kolom.map((k, c): TabelCell => (
        k.isi.jenis === 'nomor' ? { v: String(urut + 1) }
          : k.isi.jenis === 'nomorTingkat' ? { v: '' }
          : nomorSumber[c] ? { v: String(++nomorBerjalan) }
            : k.isi.jenis === 'rumus' ? { v: '' } : { v: x.t.sel[c] ?? '' }));
    }
    if (x.jenis === 'dua') {
      const { kiri, kanan, ke, jumlah } = x;
      const batas = dua?.batasKolom ?? ncol;
      if (kanan === null) {
        const baris = resep.kolom.map((k, c): TabelCell => {
          if (c < batas) return isiSelSumber(kiri, k, c, nomorTingkatKiri.get(urut) ?? '', urut);
          if (k.isi.jenis === 'nomor') return { v: String(urut + 1) };
          if (k.isi.jenis === 'nomorTingkat') return { v: '' };
          if (k.isi.jenis === 'rumus') return { v: '' };
          if (k.isi.jenis === 'tangan') return { v: k.isi.nilai[kiri.kunci] ?? '' };
          const sel: TabelCell = { v: KOSONG };
          const tp = timpaan[kiri.kunci]?.[c];
          if (tp) {
            if (tp.v !== undefined) sel.v = tp.v;
            if (tp.nf !== undefined) sel.nf = tp.nf;
            if (tp.dec !== undefined) sel.dec = tp.dec;
          }
          return sel;
        });
        hitungRumusBaris(baris, resep.kolom);
        if (resep.tebalInduk && kiri.tebal) baris.forEach(s => { s.b = true; });
        const gaya = gayaBaris[kiri.kunci];
        if (gaya) baris.forEach(s => { if (gaya.b) s.b = true; if (gaya.bg) s.bg = gaya.bg; });
        return baris;
      }
      const baris = resep.kolom.map((k, c): TabelCell => {
        if (c < batas) return ke > 0 ? { v: '', h: true } : isiSelSumber(kiri, k, c, nomorTingkatKiri.get(urut) ?? '', urut);
        return isiSelSumber(kanan, k, c, nomorTingkatKanan.get(urut) ?? '', urut);
      });
      hitungRumusBaris(baris, resep.kolom);
      if (ke > 0) for (let c = 0; c < batas; c++) baris[c] = { v: '', h: true };
      if (ke === 0 && jumlah > 1) for (let c = 0; c < batas; c++) if (!baris[c].h) baris[c] = { ...baris[c], rs: jumlah };
      if (resep.tebalInduk && kiri.tebal) for (let c = 0; c < batas; c++) if (!baris[c].h) baris[c].b = true;
      if (resep.tebalInduk && kanan.tebal) for (let c = batas; c < ncol; c++) baris[c].b = true;
      const gayaKiri = gayaBaris[kiri.kunci];
      if (gayaKiri) for (let c = 0; c < batas; c++) if (!baris[c].h) { if (gayaKiri.b) baris[c].b = true; if (gayaKiri.bg) baris[c].bg = gayaKiri.bg; }
      const gayaKanan = gayaBaris[kanan.kunci];
      if (gayaKanan) for (let c = batas; c < ncol; c++) { if (gayaKanan.b) baris[c].b = true; if (gayaKanan.bg) baris[c].bg = gayaKanan.bg; }
      return baris;
    }
    const b = x.b;
    const baris = resep.kolom.map((k, c) => isiSelSumber(b, k, c, nomorTingkat.get(urut) ?? '', urut));
    hitungRumusBaris(baris, resep.kolom);
    if (resep.tebalInduk && b.tebal) baris.forEach(s => { s.b = true; });
    const gaya = gayaBaris[b.kunci];
    if (gaya) baris.forEach(s => { if (gaya.b) s.b = true; if (gaya.bg) s.bg = gaya.bg; });
    return baris;
  });
  pasangFormatTangan(rows, kunciBaris, resep.kolom);
  rows.forEach((r, i) => { if (adalahBarisTangan(kunciBaris[i])) hitungRumusBaris(r, resep.kolom); });
  gabungOtomatis(rows, resep.kolom, dua?.batasKolom ?? 0);
  return { rows, kolomHilang, galatRumus, barisTanganPindah: pindah, kunciBaris };
}

export interface PayloadTabel {
  judul: string;
  kolom: string[];
  align: string[];
  colWidths?: number[];
  headerRows?: number;
  rows: TabelCell[][];
  tautan?: Tautan;
}

/**
 * Label kolom sumber bisa bergantung setelan ("Realisasi s/d Desember" BLUD). Judul yang masih
 * sama persis dengan label LAMA ikut label baru — tanpa ini tabel s/d April terbit berjudul
 * "s/d Desember". Judul yang sudah diketik orangnya dibiarkan. Tak ada yang berubah → larik sama.
 */
export function judulIkutSetelan<K extends { judul: string; taut: KolomTaut | null }>(
  kolom: K[], lama: readonly KolomSumber[], baru: readonly KolomSumber[],
): K[] {
  const labelLama = new Map(lama.map(k => [k.kunci, k.label]));
  const labelBaru = new Map(baru.map(k => [k.kunci, k.label]));
  let berubah = false;
  const hasil = kolom.map(k => {
    if (k.taut?.isi.jenis !== 'sumber') return k;
    const l = labelLama.get(k.taut.isi.kunci);
    const b = labelBaru.get(k.taut.isi.kunci);
    if (!l || !b || l === b || k.judul.trim() !== l) return k;
    berubah = true;
    return { ...k, judul: b };
  });
  return berubah ? hasil : kolom;
}

export function jumlahBarisKepala(p: Pick<PayloadTabel, 'headerRows' | 'rows'>): number {
  return Math.max(0, Math.min(p.headerRows ?? 0, p.rows.length));
}

/** Kepala tabel milik pengguna + badan hasil tarikan. `null` = melewati batas baris blok tabel. */
export function pasangBadan(payload: PayloadTabel, badan: HasilBadan): TabelCell[][] | null {
  const hr = jumlahBarisKepala(payload);
  if (hr + badan.rows.length > BATAS_BARIS) return null;
  return sanitizeRows([...payload.rows.slice(0, hr), ...badan.rows], payload.kolom.length);
}

export function pesanLewatBatas(jumlahBadan: number, jumlahKepala: number): string {
  return `Tabel jadi ${jumlahBadan + jumlahKepala} baris, batas satu tabel ${BATAS_BARIS}. `
    + 'Pilih kedalaman yang lebih dangkal atau sembunyikan sebagian baris.';
}

export interface RingkasPerbarui {
  angkaBerubah: number;
  barisBaru:    string[];
  barisHilang:  string[];
  /** Baris yang sama hadir tapi urutannya bergeser (mis. nama program diurutkan ulang di sumber). */
  urutanBerubah: boolean;
  /** Kunci & urutan sama, tak satu sel pun berbeda — Perbarui tidak perlu menulis apa pun. */
  sama:         boolean;
}

const labelBaris = (row: TabelCell[]): string =>
  row.map(s => s.v.trim()).find(v => v !== '' && v !== KOSONG && !Number.isFinite(Number(v))) ?? '(tanpa uraian)';
const selSama = (a: TabelCell | undefined, b: TabelCell | undefined) =>
  (a?.v ?? '') === (b?.v ?? '') && (a?.nf ?? null) === (b?.nf ?? null) && (a?.dec ?? null) === (b?.dec ?? null)
  && (a?.rs ?? 1) === (b?.rs ?? 1) && !!a?.h === !!b?.h && !!a?.b === !!b?.b;

/**
 * Badan lama vs baru, dicocokkan per KUNCI baris (bukan nomor urut). Kolom Nomor urut tidak
 * dihitung: ia bergeser sendiri begitu ada baris hilang, dan "3 sel berubah" untuk satu baris
 * yang hilang menyesatkan pembacanya.
 */
export function bandingPerbarui(
  lama: { rows: TabelCell[][]; kunciBaris: string[] },
  baru: { rows: TabelCell[][]; kunciBaris: string[] },
  kolom: KolomTaut[] = [],
): RingkasPerbarui {
  // Kolom Nomor urut (jenis `nomor` maupun kolom sumber `no`) tidak dihitung: ia bergeser sendiri
  // begitu ada baris hilang/disembunyikan, dan "9 sel berubah" untuk itu menyesatkan pembacanya.
  const nomor = new Set(kolom.flatMap((k, i) => (
    k.isi.jenis === 'nomor' || k.isi.jenis === 'nomorTingkat' || (k.isi.jenis === 'sumber' && kolomNomorUrutSumber(k.isi.kunci)) ? [i] : [])));
  const posLama = new Map(lama.kunciBaris.map((k, i) => [k, i]));
  const posBaru = new Map(baru.kunciBaris.map((k, i) => [k, i]));
  let angkaBerubah = 0;
  const barisBaru: string[] = [];
  baru.kunciBaris.forEach((k, i) => {
    const j = posLama.get(k);
    if (j === undefined) { barisBaru.push(labelBaris(baru.rows[i])); return; }
    const a = lama.rows[j] ?? [], b = baru.rows[i] ?? [];
    for (let c = 0; c < Math.max(a.length, b.length); c++) if (!nomor.has(c) && !selSama(a[c], b[c])) angkaBerubah++;
  });
  const barisHilang = lama.kunciBaris.filter(k => !posBaru.has(k)).map(k => labelBaris(lama.rows[posLama.get(k)!] ?? []));
  const urutanSama = lama.kunciBaris.length === baru.kunciBaris.length && lama.kunciBaris.every((k, i) => baru.kunciBaris[i] === k);
  const bertahan = baru.kunciBaris.filter(k => posLama.has(k));
  const urutanBerubah = bertahan.some((k, i) => i > 0 && posLama.get(k)! < posLama.get(bertahan[i - 1])!);
  return { angkaBerubah, barisBaru, barisHilang, urutanBerubah, sama: urutanSama && angkaBerubah === 0 };
}

/**
 * Sebab urutan Renaksi Cetak bergeser tanpa angka berubah: tautan indikator induk menaruh kegiatan
 * di bawah indikator program yang dijabarkannya (konsep tautan-lanjutan §8).
 */
export const KALIMAT_URUTAN_RENAKSI =
  'Urutan baris mengikuti Rencana Aksi (kegiatan kini di bawah indikator program yang dijabarkannya). Angka tidak berubah.';

/** Hanya urutan yang bergeser: tak ada sel berubah, baris baru, maupun baris hilang. */
export function hanyaUrutan(r: RingkasPerbarui): boolean {
  return r.urutanBerubah && !r.angkaBerubah && !r.barisBaru.length && !r.barisHilang.length;
}

/** Kalimat ringkasan Perbarui — satu fungsi untuk dialog, pengingat, & uji. */
export function kalimatPerbarui(r: RingkasPerbarui, sumber?: Tautan['sumber']): string {
  if (sumber === 'renaksi-cetak' && hanyaUrutan(r)) return KALIMAT_URUTAN_RENAKSI;
  const bagian: string[] = [];
  if (r.angkaBerubah) bagian.push(`${r.angkaBerubah} sel berubah`);
  if (r.barisBaru.length) bagian.push(`${r.barisBaru.length} baris baru (${r.barisBaru.slice(0, 3).join('; ')}${r.barisBaru.length > 3 ? '; …' : ''})`);
  if (r.barisHilang.length) bagian.push(`${r.barisHilang.length} baris hilang (${r.barisHilang.slice(0, 3).join('; ')}${r.barisHilang.length > 3 ? '; …' : ''})`);
  if (r.urutanBerubah) bagian.push('urutan baris berubah');
  return bagian.length ? bagian.join(' · ') : 'Tidak ada yang berubah.';
}

/**
 * Resep dengan isian tangan yang SEKARANG ada di badan tabel (`badan` = baris sesudah kepala,
 * sejajar `kunciBaris`). Baris yang disembunyikan tidak ada di badan, jadi isiannya dibiarkan
 * apa adanya di peta — menampilkannya lagi memunculkan ketikannya lagi.
 */
/** Isi sel seperti yang terlihat: sel yang tertutup gabung-sama (`h`, isinya kosong) = isi sel puncaknya. */
function nilaiTampak(badan: TabelCell[][], r: number, c: number): string {
  for (let i = r; i >= 0; i--) {
    const s = badan[i]?.[c];
    if (!s) return '';
    if (!s.h) return i === r || (s.rs ?? 1) > r - i ? s.v : '';
  }
  return '';
}

/**
 * Kolom rumus di baris tangan dihitung dari ketikannya saat itu juga, dengan fungsi yang sama dgn
 * bangun ulang — menunggu Perbarui membuat Periksa otomatis melapor "berubah" palsu.
 */
export function hitungRumusTangan(rows: TabelCell[][], headerRows: number, t: Pick<Tautan, 'kolom' | 'kunciBaris'>): TabelCell[][] {
  if (!t.kolom.some(k => k.isi.jenis === 'rumus') || !t.kunciBaris.some(adalahBarisTangan)) return rows;
  return rows.map((r, i) => {
    if (i < headerRows || !adalahBarisTangan(t.kunciBaris[i - headerRows])) return r;
    const baris = r.map(s => ({ ...s }));
    hitungRumusBaris(baris, t.kolom);
    return baris;
  });
}

export function ambilIsianTangan(t: Tautan, badan: TabelCell[][]): Tautan {
  const adaTangan = t.kolom.some(k => k.isi.jenis === 'tangan');
  if (!adaTangan && !t.barisTangan?.length) return t;
  // Baris tangan menyimpan ketikannya di `barisTangan[].sel` — termasuk sel di kolom isian tangan.
  const posTangan = new Map(t.kunciBaris.map((k, i) => [k, i]));
  const barisTangan = t.barisTangan?.map(bt => {
    const i = posTangan.get(kunciBarisTangan(bt.id));
    if (i === undefined) return bt;
    return { ...bt, sel: t.kolom.map((k, c) => (k.isi.jenis === 'nomor' || k.isi.jenis === 'rumus' ? '' : nilaiTampak(badan, i, c))) };
  });
  return {
    ...t,
    ...(barisTangan ? { barisTangan } : {}),
    kolom: !adaTangan ? t.kolom : t.kolom.map((k, c) => {
      if (k.isi.jenis !== 'tangan') return k;
      const nilai = { ...k.isi.nilai };
      t.kunciBaris.forEach((kunci, i) => {
        if (adalahBarisTangan(kunci)) return;
        const v = badan[i]?.[c]?.v ?? '';
        if (v.trim()) nilai[kunci] = v; else delete nilai[kunci];
      });
      return { ...k, isi: { jenis: 'tangan' as const, nilai } };
    }),
  };
}

export const jumlahIsianTangan = (k: KolomTaut | null | undefined): number =>
  k?.isi.jenis === 'tangan' ? Object.keys(k.isi.nilai).length : 0;

export interface IsianYatim { kolom: number; kunci: string; nilai: string }

/** Isian tangan yang barisnya sudah tidak ada di sumber (bukan sekadar disembunyikan). */
export function isianYatim(t: Pick<Tautan, 'kolom'>, kunciSumber: Set<string>): IsianYatim[] {
  return t.kolom.flatMap((k, c) => (k.isi.jenis !== 'tangan' ? []
    : Object.entries(k.isi.nilai).filter(([kunci]) => !kunciSumber.has(kunci)).map(([kunci, nilai]) => ({ kolom: c, kunci, nilai }))));
}

function buangIsianYatim(t: Tautan, kunciSumber: Set<string>): Tautan {
  return {
    ...t,
    kolom: t.kolom.map(k => (k.isi.jenis !== 'tangan' ? k : {
      ...k, isi: { jenis: 'tangan' as const, nilai: Object.fromEntries(Object.entries(k.isi.nilai).filter(([kunci]) => kunciSumber.has(kunci))) },
    })),
  };
}

const potong = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Kalimat dialog Perbarui untuk isian tangan yang akan dibuang — ketikan orang tidak boleh hilang diam-diam. */
export function kalimatIsianYatim(yatim: IsianYatim[], lama: { rows: TabelCell[][]; kunciBaris: string[] }): string {
  if (!yatim.length) return '';
  const pos = new Map(lama.kunciBaris.map((k, i) => [k, i]));
  const contoh = yatim.slice(0, 3).map(y => {
    const i = pos.get(y.kunci);
    return `${i === undefined ? '(baris tersembunyi)' : labelBaris(lama.rows[i] ?? [])}: "${potong(y.nilai, 60)}"`;
  });
  return `${yatim.length} isian tangan kehilangan barisnya dan akan dibuang — salin dulu kalau masih perlu: `
    + `${contoh.join('; ')}${yatim.length > 3 ? '; …' : ''}`;
}

export interface PenilaianPerbarui {
  badan:     HasilBadan;
  ringkas:   RingkasPerbarui;
  /** Judul tabel sesudah Perbarui: judul otomatis sumber yang belum disunting manual ikut menyesuaikan. */
  judulBaru: string;
  /** Keterangan & catatan sumber sama dengan tarikan terakhir. */
  metaSama:  boolean;
  yatim:     IsianYatim[];
  /** Sel tertaut yang disunting tangan — nilainya tetap saat Perbarui. */
  disunting: number;
  /** Tidak ada apa pun yang perlu ditulis. */
  sama:      boolean;
  /** Resep sesudah Perbarui (tanpa `ditarikPada` baru — jamnya milik pemanggil). */
  tautanBaru: Tautan;
}

/**
 * Satu penilaian untuk tombol Perbarui di tabel DAN Periksa Kesegaran se-dokumen — dua salinan
 * aturan "apa yang dianggap berubah" pasti berbeda pendapat suatu hari (L78).
 */
export function nilaiPerbarui(
  payload: PayloadTabel & { tautan: Tautan }, hasil: HasilTarik, kedua?: TarikanKedua | null,
  /** Judul otomatis dari setelan tersimpan — dipakai memisahkan judul otomatis dari suntingan manual. */
  judulOtomatisLama?: string,
): PenilaianPerbarui {
  const judulBaru = judulOtomatisLama !== undefined && hasil.judul !== undefined
    && payload.judul.trim() === judulOtomatisLama.trim()
    ? hasil.judul : payload.judul;
  const hr = jumlahBarisKepala(payload);
  const badanLama = payload.rows.slice(hr);
  const t = ambilIsianTangan(payload.tautan, badanLama);
  const badan = bangunBadan(hasil, t, kedua);
  const ringkas = bandingPerbarui({ rows: badanLama, kunciBaris: t.kunciBaris }, badan, t.kolom);
  const metaSama = potongRingkas(hasil.ringkas) === t.ringkas && JSON.stringify(hasil.catatan) === JSON.stringify(t.catatan);
  const kunciSumber = new Set<string>();
  for (const b of hasil.baris) {
    kunciSumber.add(b.kunci);
    for (const a of b.anak ?? []) kunciSumber.add(a.kunci);
  }
  const yatim = isianYatim(t, kunciSumber);
  // Baris tangan yang jangkarnya hilang ditambatkan ulang ke baris sumber terakhir — posisinya
  // (akhir badan) tetap sama, dan Perbarui berikutnya tidak menyebutnya lagi.
  const pindah = new Set(badan.barisTanganPindah);
  const jangkarAkhir = hasil.baris.at(-1)?.kunci ?? null;
  const barisTangan = t.barisTangan?.map(bt => (pindah.has(bt.id) ? { ...bt, setelah: jangkarAkhir } : bt));
  const petaKunci = new Set([...kunciSumber, ...(t.barisTangan ?? []).map(bt => kunciBarisTangan(bt.id))]);
  const timpaan = t.timpaan ? Object.fromEntries(Object.entries(t.timpaan).filter(([k]) => petaKunci.has(k))) : undefined;
  const gayaBaris = t.gayaBaris ? Object.fromEntries(Object.entries(t.gayaBaris).filter(([k]) => petaKunci.has(k))) : undefined;
  const timpaanHilang = t.timpaan ? Object.keys(t.timpaan).filter(k => !petaKunci.has(k)).length : 0;
  const disunting = Object.entries(t.timpaan ?? {}).reduce((n, [k, sel]) => n + (petaKunci.has(k) ? Object.keys(sel).length : 0), 0);
  return {
    badan, ringkas, judulBaru, metaSama, yatim, disunting,
    sama: ringkas.sama && metaSama && judulBaru === payload.judul && !badan.kolomHilang.length && !yatim.length && !pindah.size && timpaanHilang === 0,
    tautanBaru: {
      ...buangIsianYatim(t, kunciSumber), ...(barisTangan ? { barisTangan } : {}),
      ...(timpaan && Object.keys(timpaan).length ? { timpaan } : {}),
      ...(gayaBaris && Object.keys(gayaBaris).length ? { gayaBaris } : {}),
      kunciBaris: badan.kunciBaris, ringkas: potongRingkas(hasil.ringkas), catatan: hasil.catatan,
    },
  };
}

/**
 * Sidik data grafik yang mengambil dari blok tabel. Gambar grafik (PNG di Word) dibuat saat
 * Simpan; sidik yang disimpan bersamanya membuat editor bisa menandai grafik yang gambarnya
 * sudah tidak sesuai tabelnya — mis. sesudah tabel tertaut diperbarui.
 */
export function sidikGrafik(data: { label: string; value: number; values?: Record<string, number> }[]): string {
  let h = 5381;
  // Sidik lama (satu seri) tetap sama agar grafik tersimpan tidak dianggap basi setelah pembaruan.
  const multi = data.some(d => d.values && Object.keys(d.values).length > 1);
  const kanon = data.map(d => multi
    ? [d.label, d.value, d.values ? Object.keys(d.values).sort().map(k => [k, d.values![k]]) : null]
    : [d.label, d.value]);
  for (const ch of JSON.stringify(kanon)) h = ((h << 5) + h + ch.charCodeAt(0)) >>> 0;
  return h.toString(16);
}

const BULAN_SINGKAT =['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

/** '2026-10-14 10:12' (WIB, seperti tersimpan) → '14 Okt 2026 10.12' — tanpa geser zona waktu. */
export function tulisWaktuTarik(s: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(s);
  return m ? `${Number(m[3])} ${BULAN_SINGKAT[Number(m[2]) - 1]} ${m[1]} ${m[4]}.${m[5]}` : s;
}

export function lepasTautan<T extends { tautan?: unknown }>(payload: T): Omit<T, 'tautan'> {
  const salin = { ...payload };
  delete salin.tautan;
  return salin;
}

// ── Klik kanan di tabel tertaut: ubah bentuk TANPA menarik ulang (konsep tabel-dari-modul §4) ──
// Perbarui tetap tombolnya sendiri — operasi di sini hanya memindah/membuang baris & kolom yang
// sudah ada, lalu merapikan nomor urut dan gabung-sama persis seperti `bangunBadan` menyusunnya.

export type PayloadTertaut = PayloadTabel & { tautan: Tautan };

export const kalimatBarisTanganPindah = (n: number) =>
  `${n} baris tangan kehilangan baris tambatannya dan dipindah ke akhir tabel`;

/** Kebalikan `gabungOtomatis`: sel tertutup diisi lagi isi puncaknya supaya baris bisa disisip/dibuang. */
function bukaGabungOtomatis(rows: TabelCell[][], kolom: KolomTaut[], mulai = 0): void {
  kolom.forEach((k, c) => {
    if (c < mulai || !k.gabungSama || k.isi.jenis === 'tangan') return;
    let puncak = '', sisa = 0;
    for (const r of rows) {
      const s = r[c];
      if (s.h && sisa > 0) { r[c] = { v: puncak }; sisa--; continue; }
      if ((s.rs ?? 1) > 1) { puncak = s.v; sisa = (s.rs ?? 1) - 1; r[c] = { ...s }; delete r[c].rs; continue; }
      sisa = 0;
    }
  });
}

function rapikanBadan(rows: TabelCell[][], kolom: KolomTaut[], mulai = 0): void {
  rows.forEach((r, i) => kolom.forEach((k, c) => { if (k.isi.jenis === 'nomor') r[c] = { ...r[c], v: String(i + 1) }; }));
  gabungOtomatis(rows, kolom, mulai);
}

/** Batas kolom kiri dua lajur (null bila tabel bukan mode dua lajur). */
function batasDuaPayload(p: Pick<PayloadTertaut, 'tautan'>): number | null {
  const s = p.tautan.setelan as Record<string, unknown> | undefined;
  if (s?.mode !== 'dua-lajur') return null;
  const o = s.duaLajur && typeof s.duaLajur === 'object' ? s.duaLajur as Record<string, unknown> : {};
  const ncol = p.tautan.kolom.length;
  const b = typeof o.batasKolom === 'number' && Number.isFinite(o.batasKolom) ? Math.floor(o.batasKolom) : Math.min(4, ncol);
  return Math.max(0, Math.min(ncol, b));
}

/** Buang baris pada dua lajur: rowSpan/gabung kolom kiri ikut menyusut, bukan meninggalkan sel yatim. */
function buangBarisDua(rows: TabelCell[][], i: number, batas: number): void {
  const row = rows[i];
  if (!row || batas <= 0) { rows.splice(i, 1); return; }
  if (row.slice(0, batas).some(s => s?.h)) {
    let top = i - 1;
    while (top >= 0 && rows[top].slice(0, batas).some(s => s?.h)) top--;
    if (top >= 0) {
      rows[top] = rows[top].map((s, c) => {
        if (c >= batas || (s.rs ?? 1) <= 1) return s;
        if ((s.rs ?? 1) === 2) { const sisa = { ...s }; delete sisa.rs; return sisa; }
        return { ...s, rs: (s.rs ?? 1) - 1 };
      });
    }
    rows.splice(i, 1);
    return;
  }
  const rs = Math.max(1, ...row.slice(0, batas).map(s => s?.rs ?? 1));
  if (rs > 1 && rows[i + 1]) {
    rows[i + 1] = rows[i + 1].map((s, c) => {
      if (c >= batas) return s;
      const sel: TabelCell = { ...row[c] };
      if (rs - 1 > 1) sel.rs = rs - 1; else delete sel.rs;
      delete sel.h;
      return sel;
    });
  }
  rows.splice(i, 1);
}

/** Sisip baris pada dua lajur: di tengah blok kiri, baris baru ikut digabung & rowSpan bertambah. */
function sisipBarisDua(rows: TabelCell[][], pos: number, baru: TabelCell[], batas: number): void {
  if (batas <= 0 || pos <= 0 || pos >= rows.length) return;
  if (!rows[pos].slice(0, batas).some(s => s?.h)) return;
  let top = pos - 1;
  while (top >= 0 && rows[top].slice(0, batas).some(s => s?.h)) top--;
  if (top < 0) return;
  rows[top] = rows[top].map((s, c) => (c < batas && !s?.h ? { ...s, rs: (s.rs ?? 1) + 1 } : s));
  for (let c = 0; c < batas; c++) baru[c] = { v: '', h: true };
}

function ubahBadan(p: PayloadTertaut, ubah: (badan: TabelCell[][], kunci: string[]) => void): { rows: TabelCell[][]; kunciBaris: string[] } {
  const hr = jumlahBarisKepala(p);
  const badan = p.rows.slice(hr).map(r => r.map(s => ({ ...s })));
  const kunci = [...p.tautan.kunciBaris];
  const batas = batasDuaPayload(p);
  bukaGabungOtomatis(badan, p.tautan.kolom, batas ?? 0);
  ubah(badan, kunci);
  pasangFormatTangan(badan, kunci, p.tautan.kolom);
  rapikanBadan(badan, p.tautan.kolom, batas ?? 0);
  return { rows: [...p.rows.slice(0, hr), ...badan], kunciBaris: kunci };
}

export function alasanTakBisaSisipTangan(p: { rows: readonly unknown[]; tautan: Pick<Tautan, 'barisTangan'> }): string | null {
  if (p.rows.length >= BATAS_BARIS) return `Satu tabel paling banyak ${BATAS_BARIS} baris.`;
  if ((p.tautan.barisTangan?.length ?? 0) >= BATAS_BARIS_TANGAN) return `Satu tabel tertaut paling banyak ${BATAS_BARIS_TANGAN} baris tangan.`;
  return null;
}

/**
 * Sisip baris tangan tepat di bawah baris badan ke-`iBadan` (-1 = paling atas). Di bawah baris
 * sumber → ditambatkan padanya, mendahului baris tangan lain yang sudah tertambat di situ; di bawah
 * baris tangan → ikut jangkarnya, tepat sesudahnya. `null` = melewati batas (`alasanTakBisaSisipTangan`).
 */
export function sisipBarisTangan(p: PayloadTertaut, iBadan: number, id: string): PayloadTertaut | null {
  if (alasanTakBisaSisipTangan(p)) return null;
  const t = ambilIsianTangan(p.tautan, p.rows.slice(jumlahBarisKepala(p)));
  const daftar = [...(t.barisTangan ?? [])];
  const kunci = iBadan >= 0 ? t.kunciBaris[iBadan] : undefined;
  const asal = adalahBarisTangan(kunci) ? daftar.findIndex(b => kunciBarisTangan(b.id) === kunci) : -1;
  const setelah = asal >= 0 ? daftar[asal].setelah : (kunci ?? null);
  const pertama = daftar.findIndex(b => b.setelah === setelah);
  const di = asal >= 0 ? asal + 1 : pertama >= 0 ? pertama : daftar.length;
  daftar.splice(di, 0, { id, setelah, sel: t.kolom.map(() => '') });
  const batas = batasDuaPayload(p);
  const { rows, kunciBaris } = ubahBadan({ ...p, tautan: t }, (badan, k) => {
    const baru: TabelCell[] = t.kolom.map(() => ({ v: '' }));
    hitungRumusBaris(baru, t.kolom);
    if (batas !== null) sisipBarisDua(badan, iBadan + 1, baru, batas);
    badan.splice(iBadan + 1, 0, baru);
    k.splice(iBadan + 1, 0, kunciBarisTangan(id));
  });
  return { ...p, rows, tautan: { ...t, barisTangan: daftar, kunciBaris } };
}

/** Baris sumber → disembunyikan (bisa ditampilkan lagi lewat Atur Bentuk); baris tangan → dibuang. */
export function buangBarisTertaut(p: PayloadTertaut, iBadan: number): PayloadTertaut {
  const t = ambilIsianTangan(p.tautan, p.rows.slice(jumlahBarisKepala(p)));
  const kunci = t.kunciBaris[iBadan];
  if (kunci === undefined) return p;
  const tangan = adalahBarisTangan(kunci);
  const batas = batasDuaPayload(p);
  const { rows, kunciBaris } = ubahBadan({ ...p, tautan: t }, (badan, k) => {
    if (batas !== null) buangBarisDua(badan, iBadan, batas); else badan.splice(iBadan, 1);
    k.splice(iBadan, 1);
  });
  return {
    ...p, rows,
    tautan: tangan
      ? { ...t, kunciBaris, barisTangan: (t.barisTangan ?? []).filter(b => kunciBarisTangan(b.id) !== kunci) }
      : { ...t, kunciBaris, sembunyi: [...new Set([...t.sembunyi, kunci])] },
  };
}

/**
 * Kolom tabel tertaut dihapus langsung. Ditolak (pesan) kalau tinggal satu kolom atau kolom itu
 * dirujuk rumus kolom lain — rumusnya akan jadi #REF! tanpa ada yang menulisnya ulang.
 */
export function hapusKolomTertaut(p: PayloadTertaut, c: number): PayloadTertaut | string {
  const t = p.tautan;
  if (t.kolom.length <= 1) return 'Tabel harus punya minimal 1 kolom.';
  const perujuk = t.kolom.findIndex((k, i) => i !== c && k.isi.jenis === 'rumus'
    && petakanRumusKolom(k.isi.ekspresi, t.kolom.map((_, j) => (j === c ? null : j))) !== k.isi.ekspresi);
  if (perujuk >= 0) return `Kolom ${colLabel(c)} dipakai rumus kolom ${colLabel(perujuk)} — ubah rumusnya lewat Atur Bentuk dulu.`;
  const isi = ambilIsianTangan(t, p.rows.slice(jumlahBarisKepala(p)));
  const peta = isi.kolom.map((_, j) => (j < c ? j : j === c ? null : j - 1));
  const kolom = isi.kolom.filter((_, j) => j !== c).map(k => (k.isi.jenis === 'rumus'
    ? { ...k, isi: { jenis: 'rumus' as const, ekspresi: petakanRumusKolom(k.isi.ekspresi, peta) } } : k));
  const bentuk = hapusKolom({
    rows: p.rows, kolom: p.kolom, align: p.align as TabelAlign[], colWidths: p.colWidths ?? [], headerRows: jumlahBarisKepala(p),
  }, c, c);
  const timpaan = petakanTimpaan(isi.timpaan, peta);
  return {
    ...p, rows: bentuk.rows, kolom: bentuk.kolom, align: bentuk.align, colWidths: bentuk.colWidths,
    tautan: {
      ...isi, kolom,
      ...(timpaan && Object.keys(timpaan).length ? { timpaan } : {}),
      ...(isi.barisTangan ? { barisTangan: isi.barisTangan.map(b => ({ ...b, sel: b.sel.filter((_, j) => j !== c) })) } : {}),
    },
  };
}
