// lib/lkjip/sumber/kinerja-rekap.ts — sumber "E-Anggaran · Rekap Semua Sumber" (Cetak → Rekap).
//
// Angkanya WAJIB sama dengan layar Cetak: pemuatan lewat `muatBahanRekap` dan hitungan lewat
// `hitungRekap` — dua fungsi yang sama yang dipakai layar itu. Judul kolom & kalimat catatan
// diambil dari unduhan Rekap (`REKAP_HEADER`, `catatan*`), bukan ditulis ulang.

import { muatBahanRekap } from '@/lib/kinerja/muat-rekap';
import { hitungRekap, saringItemRekap, type KedalamanRekap, type BarisRekap } from '@/lib/kinerja/rekap';
import { saringItemKelompok } from '@/lib/kinerja/kelompok-belanja';
import { saringItemKelompokRekening, KELOMPOK_REKENING_SEMUA, namaKelompokRekeningFilter, kelompokRekeningDitampilkan } from '@/lib/kinerja/angka-rekening';
import { hitungRekapIndikator } from '@/lib/kinerja/rekap-indikator';
import { ringkasVersiRekap, kalimatVersiLebihBaru, type PilihanVersiRekap } from '@/lib/kinerja/versi';
import { SUMBER_LIST, CRR_BULAN_LABELS } from '@/app/(dashboard)/kinerja/_utils';
import { REKAP_HEADER, LABEL_TOTAL_REKAP, catatanDinolkan, catatanTanpaRealisasi, catatanYatim } from '@/app/(dashboard)/kinerja/_exports';
import type { HasilTarik, JenisKolomSumber, KolomSumber } from '../tautan';
import { BATAS_FILTER_BARIS, GagalTarik, pesanDitolak, angkaDalam, type AmbilJson } from './umum';
import type { SalinanModul } from '../salinan-modul';
import { kunciIndikatorRenaksi, labelLevelIndikator, type IndikatorRenaksi, type MasterSskRingkas } from '@/lib/kinerja/indikator-renaksi';

export interface SetelanKinerjaRekap {
  tahun:     number;
  sdBulan:   number;
  versi:     PilihanVersiRekap;
  kedalaman: KedalamanRekap;
  /** hierarki = Rekap biasa; indikator = baris per indikator Renaksi bertanda (§10.4). */
  kelompok?: 'hierarki' | 'indikator';
  /** true = rollup semua level & angka inklusif (kunci ra:<id>); false = perilaku lama langsung. */
  gulung?: boolean;
  /** Penyaring baris tampil sekaligus lingkup hitung — induk = jumlah anak yang tampil (§11). Kosong = semua. */
  fProgram?: string[];
  fKegiatan?: string[];
  fSubKegiatan?: string[];
  /** Penyaring tingkat baris untuk kelompok Per Indikator Renaksi. Kosong = semua tingkat. */
  tingkat?: TingkatIndikator[];
  /** Sumber dana realisasi yang dipakai (SUMBER_LIST). Kosong = semua sumber. */
  fSumber?: string[];
  /** Saringan status capaian fisik (hierarki): di bawah target atau target kosong. */
  statusCapaian?: '' | 'bawah-target' | 'target-kosong';
  /** Filter kelompok belanja: kosong/0 = semua, -1 = belum dikelompokkan, >0 = id master. */
  kelompokBelanja?: number;
  /** Nama kelompok terpilih untuk ringkas/judul (bukan kunci filter). */
  kelompokNama?: string;
  /** Filter Kelompok Rekening Rekap: nama kelompok; kosong = semua. */
  kelompokRekening?: string;
}

export const TINGKAT_INDIKATOR = ['tujuan', 'sasaran', 'program', 'kegiatan', 'sub-kegiatan'] as const;
export type TingkatIndikator = (typeof TINGKAT_INDIKATOR)[number];
export const LABEL_TINGKAT_INDIKATOR: Record<TingkatIndikator, string> = {
  tujuan: 'Tujuan', sasaran: 'Sasaran', program: 'Program', kegiatan: 'Kegiatan', 'sub-kegiatan': 'Sub Kegiatan',
};

const KEDALAMAN: KedalamanRekap[] = ['program', 'kegiatan', 'subkegiatan', 'ssk', 'full'];
export const LABEL_KEDALAMAN: Record<KedalamanRekap, string> = {
  program: 'S/D Program', kegiatan: 'S/D Kegiatan', subkegiatan: 'S/D Subkegiatan',
  ssk: 'S/D Uraian SSK', full: 'Termasuk Rekening Belanja',
};

/** Sejajar `REKAP_HEADER` — urutan yang sama dengan `rekapAoa`. */
const KOLOM: { kunci: keyof BarisRekap; jenis: JenisKolomSumber }[] = [
  { kunci: 'no', jenis: 'angka' }, { kunci: 'label', jenis: 'teks' }, { kunci: 'pagu', jenis: 'rp' },
  { kunci: 'targetPct', jenis: 'persen' }, { kunci: 'realFisik', jenis: 'rp' }, { kunci: 'pctFisik', jenis: 'persen' },
  { kunci: 'devFisik', jenis: 'persen' }, { kunci: 'capaianFisik', jenis: 'persen' }, { kunci: 'targetRp', jenis: 'rp' },
  { kunci: 'realKeuBulanIni', jenis: 'rp' }, { kunci: 'realKeu', jenis: 'rp' }, { kunci: 'pctKeu', jenis: 'persen' },
  { kunci: 'devKeu', jenis: 'persen' },
];
export const KOLOM_KINERJA_REKAP: KolomSumber[] =
  KOLOM.map((k, i) => ({ kunci: k.kunci, label: REKAP_HEADER[i], jenis: k.jenis }));

/** Pemetaan bawaan tabel baru: Uraian · Anggaran · Realisasi Keu s/d · % Realisasi Keu. */
export const KOLOM_BAWAAN_KINERJA = ['label', 'pagu', 'realKeu', 'pctKeu'];

/** Kolom saat `kelompok: 'indikator'` — baris per indikator Renaksi bertanda. */
export const KOLOM_KINERJA_INDIKATOR: KolomSumber[] = [
  { kunci: 'level', label: 'Tingkat', jenis: 'teks' },
  { kunci: 'label', label: 'Indikator Renaksi', jenis: 'teks' },
  { kunci: 'pagu', label: 'Pagu (Rp)', jenis: 'rp' },
  { kunci: 'realKeu', label: 'Realisasi Keuangan (Rp)', jenis: 'rp' },
  { kunci: 'pctKeu', label: '% Realisasi Keuangan', jenis: 'persen' },
  { kunci: 'sisa', label: 'Sisa (Rp)', jenis: 'rp' },
];

/** Katalog kolom mengikuti kelompok baris — salinan LKJIP & modal Tautan memakai daftar yang sama. */
export function kolomKinerjaRekap(setelan?: { kelompok?: unknown }): KolomSumber[] {
  return setelan?.kelompok === 'indikator' ? KOLOM_KINERJA_INDIKATOR : KOLOM_KINERJA_REKAP;
}

export function setelanKinerjaRekap(raw: unknown, tahunDokumen: number): SetelanKinerjaRekap {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const daftar = (v: unknown): string[] =>
    (Array.isArray(v) ? v : [v]).filter((x): x is string => typeof x === 'string' && !!x.trim())
      .slice(0, BATAS_FILTER_BARIS).map(x => x.slice(0, 255));
  return {
    tahun:     angkaDalam(o.tahun, 2000, 2100, tahunDokumen),
    // LKJIP itu laporan SETAHUN — bawaannya s/d Desember, bukan bulan berjalan seperti layar Cetak.
    sdBulan:   angkaDalam(o.sdBulan, 1, 12, 12),
    versi:     o.versi === 'murni' ? 'murni' : 'berlaku',
    kedalaman: KEDALAMAN.includes(o.kedalaman as KedalamanRekap) ? o.kedalaman as KedalamanRekap : 'program',
    kelompok:  o.kelompok === 'indikator' ? 'indikator' : 'hierarki',
    gulung:    o.gulung === true,
    fProgram:  daftar(o.fProgram),
    fKegiatan: daftar(o.fKegiatan),
    fSubKegiatan: daftar(o.fSubKegiatan),
    tingkat:   (Array.isArray(o.tingkat) ? o.tingkat : [o.tingkat]).filter((x): x is TingkatIndikator => typeof x === 'string' && (TINGKAT_INDIKATOR as readonly string[]).includes(x)),
    fSumber:   daftar(o.fSumber),
    statusCapaian: o.statusCapaian === 'bawah-target' || o.statusCapaian === 'target-kosong' ? o.statusCapaian : '',
    kelompokBelanja: typeof o.kelompokBelanja === 'number' && Number.isInteger(o.kelompokBelanja)
      && (o.kelompokBelanja === -1 || o.kelompokBelanja > 0) ? o.kelompokBelanja : undefined,
    kelompokNama: typeof o.kelompokNama === 'string' && o.kelompokNama.trim() ? o.kelompokNama.trim().slice(0, 255) : undefined,
    kelompokRekening: typeof o.kelompokRekening === 'string' && o.kelompokRekening.trim() ? o.kelompokRekening.trim().slice(0, 255) : undefined,
  };
}

export async function tarikKinerjaRekap(s: SetelanKinerjaRekap, ambil: AmbilJson): Promise<HasilTarik> {
  const tahun = String(s.tahun);
  const bahan = await muatBahanRekap(tahun, s.versi, ambil);
  const gagalSumber = new Set(bahan.gagal.map(g => g.sumber));
  // Semua sumber ditolak = penarikannya yang gagal, bukan "datanya kosong". Sebagian saja =
  // sumber lain tetap dipakai (perilaku layar Cetak) dan disebut di catatan.
  if (gagalSumber.size >= SUMBER_LIST.length) {
    const g = bahan.gagal.find(x => x.status === 403) ?? bahan.gagal.find(x => x.status === 503) ?? bahan.gagal[0];
    throw new GagalTarik(pesanDitolak('E-Anggaran', g?.status, g?.message ?? ''));
  }
  const namaBulan = CRR_BULAN_LABELS[s.sdBulan - 1];
  const pilihKelompok = s.kelompokBelanja ?? 0;
  const namaKelompok = pilihKelompok === 0 ? null
    : s.kelompokNama ?? (pilihKelompok === -1 ? 'Belum dikelompokkan' : `Kelompok #${pilihKelompok}`);
  const dimintaKelRek = s.kelompokRekening ?? '';
  // Sejajar layar Cetak: nama kelompok baru sah jadi filter bila ada di daftar master tahun ini,
  // walau belum ada item SSK yang masuk kelompok (hasilnya kosong, bukan tanpa filter).
  // `__semua__` = pengelompokan tanpa filter, selalu sah.
  const pilihKelRek = dimintaKelRek === KELOMPOK_REKENING_SEMUA
    ? KELOMPOK_REKENING_SEMUA
    : bahan.kelompokRekeningNama.includes(dimintaKelRek) ? dimintaKelRek : '';
  const namaKelRek = namaKelompokRekeningFilter(pilihKelRek);
  const kelompokkanRek = kelompokRekeningDitampilkan(pilihKelRek, s.kedalaman);
  const ringkasKelompok = namaKelompok ? ` · kelompok belanja ${namaKelompok}` : '';
  const ringkasKelRek = namaKelRek ? ` · kelompok rekening ${namaKelRek}` : '';
  const catatanFilterKelompok = [
    namaKelompok ? `Filter kelompok belanja: ${namaKelompok} — hanya item SSK kelompok itu yang dihitung.` : null,
    namaKelRek ? `Filter kelompok rekening: ${namaKelRek} — hanya item SSK kelompok itu yang dihitung.` : null,
    dimintaKelRek && !pilihKelRek ? 'Filter kelompok rekening tidak diterapkan: daftar kelompok rekening belum ada atau belum termuat.' : null,
  ].filter((c): c is string => c !== null);
  const adaSaring = pilihKelompok !== 0 || namaKelRek !== null || [s.fProgram, s.fKegiatan, s.fSubKegiatan].some(v => (v ?? []).some(Boolean));
  const items = saringItemKelompokRekening(saringItemKelompok(
    saringItemRekap(bahan.items, { program: s.fProgram, kegiatan: s.fKegiatan, subkegiatan: s.fSubKegiatan }),
    pilihKelompok,
  ), pilihKelRek);
  const cidPilih = new Set(items.map(i => i.canonical_id));
  const rowsSaring = adaSaring ? bahan.rows.filter(r => cidPilih.has(r.ssk_canonical_id || '')) : bahan.rows;
  const rows = s.fSumber?.length
    ? rowsSaring.filter(r => s.fSumber!.includes(String((r as { sumber?: string }).sumber ?? '')))
    : rowsSaring;
  const namaUnik = (ambil: (i: (typeof bahan.items)[number]) => string) =>
    [...new Set(bahan.items.map(ambil).filter(v => v && v !== '-'))].sort((a, b) => a.localeCompare(b));
  if (s.kelompok === 'indikator') {
    const [dMaster, dIndikator] = await Promise.all([
      ambil(`/api/kinerja/master?tahun=${tahun}&tipe=uraian_ssk`),
      ambil(`/api/kinerja/master/indikator-renaksi?tahun=${tahun}&semua=1`),
    ]);
    if (!dMaster.ok) throw new GagalTarik(pesanDitolak('E-Anggaran', dMaster.status, dMaster.message));
    if (!dIndikator.ok) throw new GagalTarik(pesanDitolak('E-Anggaran', dIndikator.status, dIndikator.message));
    const masterSsk = ((dMaster as { rows?: MasterSskRingkas[] }).rows ?? []);
    const daftarIndikator = ((dIndikator as { rows?: IndikatorRenaksi[] }).rows ?? []);
    const hasil = hitungRekapIndikator({ items, rows, sdBulan: s.sdBulan, sskRows: masterSsk, daftarIndikator, gulung: s.gulung === true });
    const pilihTingkat = s.tingkat ?? [];
    const barisTampil = pilihTingkat.length ? hasil.baris.filter(b => pilihTingkat.some(t => t === b.level)) : hasil.baris;
    const barisIndikator = barisTampil.map(b => ({
      kunci: kunciIndikatorRenaksi(b.id),
      label: b.indikator,
      sel: {
        level: labelLevelIndikator(b.level), label: b.indikator, program: b.program, kegiatan: b.kegiatan, sub_kegiatan: b.subKegiatan,
        pagu: b.pagu, realKeu: b.realKeu, pctKeu: b.pctKeu, sisa: b.sisa,
      },
    }));
    const fokusInd = [...(s.fSubKegiatan ?? []), ...(s.fKegiatan ?? []), ...(s.fProgram ?? [])].join(', ');
    const rpTeks = (n: number) => `Rp ${Math.round(n).toLocaleString('id-ID')}`;
    const catatanInd = [
      catatanDinolkan(bahan.dinolkan),
      catatanTanpaRealisasi(hasil.tanpaRealisasi, namaBulan, tahun),
      catatanYatim(hasil.yatim),
      ...catatanFilterKelompok,
      pilihTingkat.length ? `Filter tingkat: hanya ${pilihTingkat.map(t => LABEL_TINGKAT_INDIKATOR[t]).join(', ')} yang tampil; angka induk dan total tetap dari seluruh tingkat.` : null,
      gagalSumber.size > 0 ? `Sumber ${[...gagalSumber].join(', ')} gagal dimuat, jadi tidak ikut dihitung.` : null,
      hasil.tanpaPenanda.jumlahItem > 0
        ? `Catatan: ${hasil.tanpaPenanda.jumlahItem} item SSK (pagu ${rpTeks(hasil.tanpaPenanda.pagu)}, realisasi ${rpTeks(hasil.tanpaPenanda.realKeu)}) belum bertanda indikator Renaksi dan tidak ikut dikelompokkan.`
        : null,
      s.gulung === true && hasil.belumTertaut.length > 0
        ? `Catatan: ${hasil.belumTertaut.length} entitas menahan angka belum tertaut ke indikator induk (pagu ${rpTeks(hasil.belumTertaut.reduce((n, x) => n + x.pagu, 0))}, realisasi ${rpTeks(hasil.belumTertaut.reduce((n, x) => n + x.realKeu, 0))}) — tidak dibagi ke indikator berindikator banyak. ${hasil.belumTertaut.slice(0, 3).map(x => `${x.level} ${x.nama}${x.induk ? ` › ${x.induk}` : ''} (${rpTeks(x.pagu)})`).join('; ')}${hasil.belumTertaut.length > 3 ? '; …' : ''}`
        : null,
      s.gulung === true && hasil.tautanTidakSah.length > 0
        ? `Catatan: ${hasil.tautanTidakSah.length} tautan induk indikator tidak sah (beda level/entitas) dan diabaikan saat rollup.`
        : null,
      s.gulung === true
        ? `Angka indikator induk sudah termasuk indikator anak. Total Rekap Semua = ${rpTeks(hasil.total.pagu)} (realisasi ${rpTeks(hasil.total.realKeu)}), bukan penjumlahan semua baris tampil.`
        : 'Baris per indikator Renaksi hanya memuat anggaran yang bertanda indikator (tab Master/Rekening E-Anggaran); indikator tanpa anggaran bertanda tidak punya angka.',
    ].filter((c): c is string => c !== null);
    return {
      kolom: KOLOM_KINERJA_INDIKATOR,
      baris: barisIndikator,
      catatan: catatanInd,
      judul: judulKinerjaRekap(s, namaKelRek),
      ringkas: `E-Anggaran · Rekap s/d ${namaBulan} ${tahun} · per Indikator Renaksi${s.gulung === true ? ' (gulung ke induk)' : ''}${pilihTingkat.length ? ` · tingkat ${pilihTingkat.map(t => LABEL_TINGKAT_INDIKATOR[t]).join(', ')}` : ''} · ${ringkasVersiRekap(bahan.versiRekap, s.versi)}${ringkasKelompok}${ringkasKelRek}${fokusInd ? ` · fokus \"${fokusInd}\"` : ''}`,
      info: [kalimatVersiLebihBaru(bahan.versiLebihBaru, 'versi Murni')].filter((c): c is string => c !== null),
      pilihan: {
        program: namaUnik(i => i.program), kegiatan: namaUnik(i => i.kegiatan), subKegiatan: namaUnik(i => i.subkegiatan),
      },
    };
  }
  const rekap = hitungRekap(rows, items, s.sdBulan, s.kedalaman, LABEL_TOTAL_REKAP, kelompokkanRek);
  const barisTampil = s.statusCapaian === 'bawah-target'
    ? rekap.baris.filter(b => b.capaianFisik !== null && b.capaianFisik < 100)
    : s.statusCapaian === 'target-kosong'
      ? rekap.baris.filter(b => b.capaianFisik === null)
      : rekap.baris;
  const keBaris = (b: BarisRekap) => ({
    kunci: b.kunci, label: b.label, indent: b.indent, tebal: b.tebal,
    sel: Object.fromEntries(KOLOM.map(k => [k.kunci, b[k.kunci] as string | number | null])),
  });
  const fokus = [...(s.fSubKegiatan ?? []), ...(s.fKegiatan ?? []), ...(s.fProgram ?? [])].join(', ');
  const catatanStatus = s.statusCapaian === 'bawah-target'
    ? 'Filter capaian: hanya baris dengan capaian fisik di bawah 100% target.'
    : s.statusCapaian === 'target-kosong' ? 'Filter capaian: hanya baris yang target fisiknya kosong (capaian tidak bisa dihitung).' : null;
  const catatanSumber = s.fSumber?.length ? `Filter sumber dana realisasi: ${s.fSumber.join(', ')}; pagu & target SSK tetap seluruh sumber.` : null;
  const catatan = [
    catatanDinolkan(bahan.dinolkan),
    catatanTanpaRealisasi(rekap.tanpaRealisasi, namaBulan, tahun),
    catatanYatim(rekap.yatim),
    ...catatanFilterKelompok,
    catatanSumber,
    catatanStatus,
    rekap.dobel.jumlahItem > 0
      ? `Catatan: ${rekap.dobel.jumlahItem} rekening punya baris kembar di bulan yang sama — realisasinya terhitung dobel. Bereskan di tab Realisasi E-Anggaran.`
      : null,
    gagalSumber.size > 0 ? `Sumber ${[...gagalSumber].join(', ')} gagal dimuat, jadi tidak ikut dihitung.` : null,
  ].filter((c): c is string => c !== null);
  return {
    kolom: KOLOM_KINERJA_REKAP,
    baris: barisTampil.map(keBaris),
    catatan,
    judul: judulKinerjaRekap(s, namaKelRek),
    ringkas: `E-Anggaran · Rekap s/d ${namaBulan} ${tahun} · ${LABEL_KEDALAMAN[s.kedalaman]} · ${ringkasVersiRekap(bahan.versiRekap, s.versi)}${ringkasKelompok}${ringkasKelRek}${fokus ? ` · fokus "${fokus}"` : ''}${s.fSumber?.length ? ` · sumber ${s.fSumber.join(', ')}` : ''}${s.statusCapaian ? ` · ${s.statusCapaian === 'bawah-target' ? 'capaian di bawah target' : 'target kosong'}` : ''}`,
    info: [kalimatVersiLebihBaru(bahan.versiLebihBaru, 'versi Murni')].filter((c): c is string => c !== null),
    pilihan: {
      program: namaUnik(i => i.program), kegiatan: namaUnik(i => i.kegiatan), subKegiatan: namaUnik(i => i.subkegiatan),
    },
  };
}

/** Judul tabel E-Anggaran Rekap; Kelompok Rekening hanya disebut bila filternya benar-benar berlaku. */
export function judulKinerjaRekap(s: SetelanKinerjaRekap, namaKelRek: string | null): string {
  const teks = s.kelompok === 'indikator'
    ? `Realisasi Anggaran per Indikator Renaksi s/d ${CRR_BULAN_LABELS[s.sdBulan - 1]} Tahun ${s.tahun}`
    : `Rekap Realisasi Anggaran s/d ${CRR_BULAN_LABELS[s.sdBulan - 1]} Tahun ${s.tahun}`
      + `${s.kelompokBelanja ? ` · Kelompok Belanja: ${s.kelompokNama ?? (s.kelompokBelanja === -1 ? 'Belum dikelompokkan' : `Kelompok #${s.kelompokBelanja}`)}` : ''}`
      + `${namaKelRek ? ` · Kelompok Rekening: ${namaKelRek}` : ''}`;
  return teks.slice(0, 255);
}

/** Resep "Salin ke LKJIP" dari layar Cetak → Rekap: semua kolom, setelan persis layarnya. */
export function salinanKinerjaRekap(s: SetelanKinerjaRekap): SalinanModul {
  const indikator = s.kelompok === 'indikator';
  return {
    v: 1, sumber: 'kinerja-rekap', setelan: { ...s, ...(indikator ? { gulung: true } : {}) },
    kolom: (indikator ? KOLOM_KINERJA_INDIKATOR : KOLOM_KINERJA_REKAP).map(k => k.kunci),
    judul: judulKinerjaRekap(s, s.kelompokRekening ?? null),
  };
}
