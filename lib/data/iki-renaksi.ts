// lib/data/iki-renaksi.ts — baris Renaksi untuk IKI: "Isi dari Renaksi", pantau DRAFT, dan hitungan
// kartu berbeda saat Finalisasi. Satu penyusun (L69): route import-renaksi dan route finalize
// membaca baris yang sama.
import { sql, type Penanya } from './db';
import { fmtTarget } from '@/lib/shared/target-renaksi';
import { rapikanIndikator, rapikanNamaEntitas } from '@/lib/shared/nama-resmi';
import type { RenaksiImportRow } from '@/app/(dashboard)/iki/_lib/types';

type RaSrc = {
  id: number;
  level: 'tujuan' | 'sasaran' | 'program' | 'kegiatan' | 'sub-kegiatan';
  sasaran: string | null;
  tujuan: string | null;
  outcome_program: string | null;
  outcome_kegiatan: string | null;
  outcome_sub_kegiatan: string | null;
  program: string;
  kegiatan: string | null;
  sub_kegiatan: string | null;
  indikator: string;
  jenis: 'Akumulatif' | 'Progres Positif' | 'Progres Negatif' | 'Pengulangan';
  satuan: string;
  target_tahunan: number;
  q1_target: number; q2_target: number; q3_target: number; q4_target: number;
  induk_indikator_id: number | null;
  pj_id: number | null;
  pj_nama: string | null;
  pj_jabatan: string | null;
  unit_pj: string | null;
};

export async function bacaRenaksiUntukIki(tahun: string | number, q: Penanya = sql): Promise<RenaksiImportRow[]> {
  const raRows = await q`
    SELECT ra.id, ra.level, ra.sasaran, ra.tujuan,
           ra.outcome_program, ra.outcome_kegiatan, ra.outcome_sub_kegiatan,
           ra.program, ra.kegiatan, ra.sub_kegiatan, ra.indikator, ra.jenis, ra.satuan,
           ra.target_tahunan, ra.q1_target, ra.q2_target, ra.q3_target, ra.q4_target,
           ra.induk_indikator_id, ra.pj_id,
           pj.nama AS pj_nama, pj.jabatan AS pj_jabatan, pj.unit_kerja AS unit_pj
    FROM rencana_aksi ra
    LEFT JOIN renaksi_pj pj ON pj.id = ra.pj_id
    WHERE ra.tahun = ${tahun}
    ORDER BY ra.level, ra.program, ra.kegiatan, ra.sub_kegiatan
  ` as RaSrc[];

  return raRows.map((r) => {
    const outcome =
      r.level === 'program' ? r.outcome_program
      : r.level === 'kegiatan' ? r.outcome_kegiatan
      : r.level === 'sub-kegiatan' ? r.outcome_sub_kegiatan
      : null;
    const nama =
      r.level === 'kegiatan' ? (r.kegiatan ?? r.program)
      : r.level === 'sub-kegiatan' ? (r.sub_kegiatan ?? r.program)
      : r.program;
    const parent =
      r.level === 'program' ? (r.sasaran ?? '')
      : r.level === 'kegiatan' ? r.program
      : r.level === 'sub-kegiatan' ? (r.kegiatan ?? r.program)
      : r.level === 'sasaran' ? (r.tujuan ?? '')
      : '';
    return {
      renaksi_id: r.id,
      induk_indikator_id: r.induk_indikator_id == null ? null : Number(r.induk_indikator_id),
      level: r.level,
      sasaran_induk: rapikanNamaEntitas(r.level === 'program' ? (r.sasaran ?? '') : ''),
      rhk: rapikanNamaEntitas(outcome ?? nama),
      nama: rapikanNamaEntitas(nama),
      parent: rapikanNamaEntitas(parent),
      indikator: rapikanIndikator(r.indikator),
      jenis: r.jenis,
      target_tahunan: fmtTarget((r.target_tahunan), r.satuan),
      target_tw: [
        fmtTarget((r.q1_target), r.satuan),
        fmtTarget((r.q2_target), r.satuan),
        fmtTarget((r.q3_target), r.satuan),
        fmtTarget((r.q4_target), r.satuan),
      ],
      pj_id: r.pj_id == null ? null : Number(r.pj_id),
      pj_nama: r.pj_nama ?? null,
      pj_jabatan: r.pj_jabatan ?? null,
      unit_pj: r.unit_pj ?? null,
    };
  });
}
