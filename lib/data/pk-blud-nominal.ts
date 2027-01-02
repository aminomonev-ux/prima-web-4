// lib/data/pk-blud-nominal.ts — nominal BLUD untuk lampiran anggaran Form PK, dihitung LANGSUNG
// dari baris DPA / Pergeseran versi yang dipilih. Konsep: docs/konsep/pk/CONCEPT-pk-nominal-blud-langsung.md.
//
// Dulu dibaca dari foto `rekap_pk` yang hanya lahir kalau orang menekan "Simpan Rekap PK" di Cetak
// DPA — foto basi (DPA Perubahan tak pernah difoto) dan Pergeseran tak pernah bisa dipakai.
// Aturan hitungnya `nominalUntukUnit` (lib/blud/rekap-pj.ts) = aturan tabel Cetak Rekap PJ.

import { queryMany, sql } from '@/lib/data/db';
import { getDpaByDate, getDpaHistory, getPergeseranByDate, getPergeseranHistory } from '@/lib/blud/data';
import { getTutupPergeseran } from '@/lib/blud/tutup-data';
import { penandaPerubahan, sumberPaguTahun } from '@/lib/blud/sumber-pagu';
import { catatanVersi } from '@/lib/blud/tutup-pergeseran';
import { catatanBabak, keBabak } from '@/lib/blud/perubahan';
import { barisRekapDpa, barisRekapPergeseran, nominalUntukUnit, type NominalUnit } from '@/lib/blud/rekap-pj';
import type { SumberBlud, VersiBlud } from '@/lib/pk/nominal-blud';
import type { PkLevel } from './pk';
import { kunciUnit } from '@/lib/renaksi/pj';

/** Daftar versi DPA & Pergeseran tahun itu, terbaru dulu, dengan versi yang sedang jadi pagu bertanda. */
export async function pilihanVersiBlud(tahun: number): Promise<VersiBlud[]> {
  const [dpa, geser, tutup, penanda, pagu] = await Promise.all([
    getDpaHistory(tahun), getPergeseranHistory(tahun), getTutupPergeseran(tahun),
    penandaPerubahan(sql, tahun), sumberPaguTahun(sql, tahun),
  ]);
  const berlaku = (s: SumberBlud, v: string) =>
    pagu.versi === v && (s === 'dpa' ? pagu.sumber === 'DPA' : pagu.sumber === 'PERGESERAN');
  const gabung = (...xs: Array<string | undefined>) => xs.filter(Boolean).join(' · ');
  return [
    ...geser.map(g => ({
      sumber: 'pergeseran' as const, versi: g.versi_tanggal, tahun, jumlah_baris: g.jumlah_baris,
      // Babak pergeseran diturunkan dari ACUAN-nya, bukan tanggal simpannya (konsep Perubahan §9).
      catatan: gabung(catatanVersi(tutup, g.versi_tanggal), catatanBabak(penanda, g.dpa_versi_tanggal)),
      berlaku: berlaku('pergeseran', g.versi_tanggal),
    })),
    ...dpa.map(d => ({
      sumber: 'dpa' as const, versi: d.versi_tanggal, tahun, jumlah_baris: d.jumlah_baris,
      catatan: gabung(catatanBabak(penanda, d.versi_tanggal)),
      berlaku: berlaku('dpa', d.versi_tanggal),
    })),
  ];
}

export type HasilNominalBlud =
  | { status: 'UNIT_TIDAK_DIKENAL' }
  /** Unit Program/Kegiatan tanpa satu pun label PJ di Master Unit Kerja → kolom BLUD PJ. */
  | { status: 'BELUM_DIPETAKAN'; level: PkLevel }
  | { status: 'VERSI_TIDAK_ADA' }
  | ({ status: 'OK'; level: PkLevel; perubahan_ke: number | null } & NominalUnit);

/**
 * Sub kegiatan: label PJ = nama unitnya sendiri. Program/Kegiatan: label-label yang dipetakan
 * di `pk_unit_kerja_blud_pj` (unit itu menaungi beberapa PJ).
 */
interface UnitBlud { nama_unit: string; level: PkLevel; atasan_default: string | null }

const kunciNamaUnit = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const kunciLabel = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase();

function buatPencariLabel(
  units: readonly UnitBlud[],
  mappings: ReadonlyArray<{ unit_pk: string; blud_pj_label: string }>,
): (unit: UnitBlud) => string[] {
  const petaUnit = new Map<string, UnitBlud>();
  for (const u of units) petaUnit.set(kunciNamaUnit(u.nama_unit), u);
  const mappingByUnit = new Map<string, string[]>();
  for (const m of mappings) {
    const daftar = mappingByUnit.get(m.unit_pk) ?? [];
    daftar.push(m.blud_pj_label);
    mappingByUnit.set(m.unit_pk, daftar);
  }
  const labelDasar = (u: UnitBlud): string[] => u.level === 'subkegiatan'
    ? [u.nama_unit]
    : (mappingByUnit.get(u.nama_unit) ?? []);
  const anakByAtasan = new Map<string, UnitBlud[]>();
  for (const u of units) {
    const k = kunciNamaUnit(u.atasan_default);
    if (!k) continue;
    anakByAtasan.set(k, [...(anakByAtasan.get(k) ?? []), u]);
  }

  return (unit: UnitBlud): string[] => {
    const labelSendiri = labelDasar(unit);
    if (labelSendiri.length > 0) return labelSendiri;

    const kunciSendiri = kunciUnit(unit.nama_unit);
    const labelAlias = new Map<string, string>();
    for (const u of units) {
      if (u.nama_unit === unit.nama_unit || kunciUnit(u.nama_unit) !== kunciSendiri) continue;
      for (const l of labelDasar(u)) labelAlias.set(kunciLabel(l), l);
    }
    if (labelAlias.size > 0) return [...labelAlias.values()];

    // Peta atasan hanya dipakai bila punya label yang memang menunjuk unit ini, bukan seluruh total atasan.
    const labelAtasanCocok = new Map<string, string>();
    const dilihat = new Set<string>([kunciNamaUnit(unit.nama_unit)]);
    let atasan = unit.atasan_default;
    for (let i = 0; i < 20 && atasan; i++) {
      const kunciAtasan = kunciNamaUnit(atasan);
      if (!kunciAtasan || dilihat.has(kunciAtasan)) break;
      dilihat.add(kunciAtasan);
      const u = petaUnit.get(kunciAtasan);
      if (!u) break;
      for (const l of mappingByUnit.get(u.nama_unit) ?? []) {
        if (kunciUnit(l) === kunciSendiri) labelAtasanCocok.set(kunciLabel(l), l);
      }
      atasan = u.atasan_default;
    }
    if (labelAtasanCocok.size > 0) return [...labelAtasanCocok.values()];

    // Unit tanpa peta sendiri boleh memakai peta unit bawahannya (labelnya memang milik sub-unit).
    const labelBawahan = new Map<string, string>();
    const antre = [...(anakByAtasan.get(kunciNamaUnit(unit.nama_unit)) ?? [])];
    const dikunjungi = new Set<string>([kunciNamaUnit(unit.nama_unit)]);
    while (antre.length > 0) {
      const u = antre.shift()!;
      const k = kunciNamaUnit(u.nama_unit);
      if (dikunjungi.has(k)) continue;
      dikunjungi.add(k);
      for (const l of labelDasar(u)) labelBawahan.set(kunciLabel(l), l);
      antre.push(...(anakByAtasan.get(k) ?? []));
    }
    return [...labelBawahan.values()];
  };
}

/**
 * Muat data BLUD satu tahun sekali (unit, peta label PJ, baris DPA/Pergeseran, penanda perubahan)
 * lalu kembalikan penghitung per unit — dipakai panel kesiapan supaya tidak query ulang per unit.
 */
export async function muatNominalBludTahun(
  tahun: number, sumber: SumberBlud, versi: string,
): Promise<(unitKerja: string) => HasilNominalBlud> {
  const [units, mappings, rows, penanda] = await Promise.all([
    queryMany<UnitBlud>(sql`SELECT nama_unit, level, atasan_default FROM pk_unit_kerja ORDER BY urutan, nama_unit`),
    queryMany<{ unit_pk: string; blud_pj_label: string }>(sql`SELECT unit_pk, blud_pj_label FROM pk_unit_kerja_blud_pj ORDER BY unit_pk, blud_pj_label`),
    sumber === 'dpa'
      ? getDpaByDate(tahun, versi).then(barisRekapDpa)
      : getPergeseranByDate(tahun, versi).then(r => ({ rows: barisRekapPergeseran(r), acuan: r[0]?.dpa_versi_tanggal ?? '' })),
    penandaPerubahan(sql, tahun),
  ]);
  const baris = Array.isArray(rows) ? rows : rows.rows;
  const versiBabak = Array.isArray(rows) ? versi : rows.acuan;
  const perubahanKe = versiBabak ? keBabak(penanda, versiBabak) : null;
  const petaUnit = new Map(units.map(u => [u.nama_unit, u]));
  const cariLabel = buatPencariLabel(units, mappings);

  return (unitKerja: string): HasilNominalBlud => {
    const unit = petaUnit.get(unitKerja);
    if (!unit) return { status: 'UNIT_TIDAK_DIKENAL' };
    const labels = cariLabel(unit);
    if (labels.length === 0) return { status: 'BELUM_DIPETAKAN', level: unit.level };
    if (baris.length === 0) return { status: 'VERSI_TIDAK_ADA' };
    return {
      status: 'OK', level: unit.level,
      perubahan_ke: perubahanKe,
      ...nominalUntukUnit(baris, labels),
    };
  };
}

export async function nominalBludUnit(
  unitKerja: string, tahun: number, sumber: SumberBlud, versi: string,
): Promise<HasilNominalBlud> {
  const hitung = await muatNominalBludTahun(tahun, sumber, versi);
  return hitung(unitKerja);
}
