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
};

export async function bacaRenaksiUntukIki(tahun: string | number, q: Penanya = sql): Promise<RenaksiImportRow[]> {
  const raRows = await q`
    SELECT id, level, sasaran, tujuan,
           outcome_program, outcome_kegiatan, outcome_sub_kegiatan,
           program, kegiatan, sub_kegiatan, indikator, jenis, satuan, target_tahunan,
           q1_target, q2_target, q3_target, q4_target, induk_indikator_id
    FROM rencana_aksi
    WHERE tahun = ${tahun}
    ORDER BY level, program, kegiatan, sub_kegiatan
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
    };
  });
}
