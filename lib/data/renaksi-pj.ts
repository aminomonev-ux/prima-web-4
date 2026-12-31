// lib/data/renaksi-pj.ts — Master PJ global (docs/konsep/pk/CONCEPT-pk-buat-otomatis-pj.md).
// Tabel renaksi_pj tanpa kolom tahun; unit_kerja ber-FK ke pk_unit_kerja.

import { sql, queryMany, withTransaction, bulkInsert, type Penanya } from '@/lib/data/db';
import { cariDuplikatPj, petaPjEfektif, type BarisPjHierarki, type PjMaster, type PjInput, type PjLevel } from '@/lib/renaksi/pj';

export class PjTidakSahError extends Error {
  constructor(pesan: string) { super(pesan); this.name = 'PjTidakSahError'; }
}

export class PjTidakDikenalError extends Error {
  constructor(id: number) {
    super(`PJ #${id} tidak ditemukan di Master PJ.`);
    this.name = 'PjTidakDikenalError';
  }
}

type PjRow = {
  id: number | string;
  nama: string;
  jabatan: string;
  unit_kerja: string;
  nip: string | null;
  blud_pj_label: string | null;
  active: boolean | number;
};

function normalPj(r: PjRow): PjMaster {
  return {
    id: Number(r.id),
    nama: r.nama ?? '',
    jabatan: r.jabatan ?? '',
    unit_kerja: r.unit_kerja ?? '',
    nip: r.nip || null,
    blud_pj_label: r.blud_pj_label || null,
    active: Boolean(r.active),
  };
}

export async function listRenaksiPj(includeInactive = false, q: Penanya = sql): Promise<PjMaster[]> {
  const rows = await (includeInactive
    ? q`
        SELECT id, nama, jabatan, unit_kerja, nip, blud_pj_label, active
        FROM renaksi_pj
        ORDER BY active DESC, unit_kerja, nama
      `
    : q`
        SELECT id, nama, jabatan, unit_kerja, nip, blud_pj_label, active
        FROM renaksi_pj
        WHERE active = TRUE
        ORDER BY unit_kerja, nama
      `) as PjRow[];
  return rows.map(normalPj);
}

type BarisPjRenaksi = {
  id: number | string;
  level: PjLevel;
  program: string;
  kegiatan: string | null;
  sub_kegiatan: string | null;
  tujuan: string | null;
  sasaran: string | null;
  induk_indikator_id: number | string | null;
  pj_id: number | string | null;
};

/** Isi `pj_nama` tiap baris dengan nama PJ efektif (tag sendiri atau warisan leluhur tahun itu). */
export async function lengkapiPjEfektif<T extends { id: number; pj_nama?: string | null }>(
  rows: T[], tahun: number,
): Promise<T[]> {
  if (rows.length === 0) return rows;
  const [semua, daftar] = await Promise.all([
    queryMany<BarisPjRenaksi>(sql`
      SELECT id, level, program, kegiatan, sub_kegiatan, tujuan, sasaran, induk_indikator_id, pj_id
      FROM rencana_aksi WHERE tahun = ${Number(tahun)}
    `),
    listRenaksiPj(true),
  ]);
  const hierarki: BarisPjHierarki[] = semua.map(r => ({
    ...r,
    id: Number(r.id),
    program: r.program ?? '',
    induk_indikator_id: r.induk_indikator_id == null ? null : Number(r.induk_indikator_id),
    pj_id: r.pj_id == null ? null : Number(r.pj_id),
  }));
  const peta = petaPjEfektif(hierarki, daftar);
  for (const r of rows) r.pj_nama = peta.get(Number(r.id))?.nama ?? null;
  return rows;
}

/** Tolak pj_id yang tidak ada — FK keras juga menolak, tapi pesannya 500 tanpa cek ini. */
export async function pastikanPjSah(pjId: number | null | undefined, q: Penanya = sql): Promise<void> {
  if (pjId == null) return;
  const rows = await q`SELECT id FROM renaksi_pj WHERE id = ${pjId} LIMIT 1` as { id: number }[];
  if (rows.length === 0) throw new PjTidakDikenalError(pjId);
}

export interface HasilSimpanPj {
  inserted: number;
  updated: number;
}

/** Simpan batch Master PJ: validasi seluruh baris dulu, baru tulis (satu transaksi). */
export async function simpanRenaksiPj(rows: readonly PjInput[]): Promise<HasilSimpanPj> {
  return await withTransaction(async ({ tx, conn }) => {
    const existing = (await tx`
      SELECT id, nama, jabatan, unit_kerja, nip, blud_pj_label, active
      FROM renaksi_pj ORDER BY id FOR UPDATE
    ` as PjRow[]).map(normalPj);
    const unitRows = await tx`SELECT nama_unit FROM pk_unit_kerja` as { nama_unit: string }[];
    const unitSet = new Set(unitRows.map(u => u.nama_unit));

    const kerja: PjMaster[] = [...existing];
    const bersih = rows.map((r, i) => {
      const candidate: PjInput = {
        id: r.id,
        nama: (r.nama ?? '').trim(),
        jabatan: (r.jabatan ?? '').trim(),
        unit_kerja: (r.unit_kerja ?? '').trim(),
        nip: (r.nip ?? '').trim() || null,
        blud_pj_label: (r.blud_pj_label ?? '').trim() || null,
        active: Boolean(r.active),
      };
      if (!candidate.nama || !candidate.jabatan || !candidate.unit_kerja) {
        throw new PjTidakSahError(`Baris ${i + 1}: nama, jabatan, dan unit kerja wajib diisi.`);
      }
      if (!unitSet.has(candidate.unit_kerja)) {
        throw new PjTidakSahError(`Baris ${i + 1}: unit "${candidate.unit_kerja}" tidak ada di Master Unit Kerja.`);
      }
      if (candidate.id != null && !existing.some(x => x.id === candidate.id)) {
        throw new PjTidakDikenalError(candidate.id);
      }
      const dup = cariDuplikatPj(candidate, kerja);
      if (dup.length > 0) throw new PjTidakSahError(`Baris ${i + 1}: ${dup[0]}`);
      // Perbarui daftar kerja agar duplikat antar-baris baru ikut tertangkap.
      if (candidate.id != null) {
        const pos = kerja.findIndex(x => x.id === candidate.id);
        kerja[pos] = {
          id: candidate.id, nama: candidate.nama, jabatan: candidate.jabatan,
          unit_kerja: candidate.unit_kerja, nip: candidate.nip ?? null,
          blud_pj_label: candidate.blud_pj_label ?? null, active: candidate.active,
        };
      } else {
        kerja.push({
          id: -(i + 1), nama: candidate.nama, jabatan: candidate.jabatan,
          unit_kerja: candidate.unit_kerja, nip: candidate.nip ?? null,
          blud_pj_label: candidate.blud_pj_label ?? null, active: candidate.active,
        });
      }
      return candidate;
    });

    let updated = 0;
    const baru: unknown[][] = [];
    for (const r of bersih) {
      if (r.id != null) {
        await tx`
          UPDATE renaksi_pj SET
            nama = ${r.nama}, jabatan = ${r.jabatan}, unit_kerja = ${r.unit_kerja},
            nip = ${r.nip ?? null}, blud_pj_label = ${r.blud_pj_label ?? null}, active = ${r.active}
          WHERE id = ${r.id}
        `;
        updated += 1;
      } else {
        baru.push([r.nama, r.jabatan, r.unit_kerja, r.nip ?? null, r.blud_pj_label ?? null, r.active]);
      }
    }
    if (baru.length > 0) {
      await bulkInsert(
        'renaksi_pj',
        ['nama', 'jabatan', 'unit_kerja', 'nip', 'blud_pj_label', 'active'],
        baru,
        conn,
      );
    }
    return { inserted: baru.length, updated };
  });
}
