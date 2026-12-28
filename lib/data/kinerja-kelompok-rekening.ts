// lib/data/kinerja-kelompok-rekening.ts — CRUD Kelompok Rekening Belanja per tahun + sumber.
// Konsep: pengelompokan rekening belanja (Opsi UI 2 di tab Rekening).

import { sql, withTransaction, type TxSql } from './db';
import type { SumberSSK } from './kinerja';
import { kunciSumberAktif } from './kinerja-sumber';

export interface KelompokRekeningRow {
  id: number;
  tahun: string;
  sumber: SumberSSK;
  nama: string;
  uraian_ssk: string | null;
  urut: number;
}

export class KinerjaKelompokRekeningTidakAdaError extends Error {
  constructor() { super('Kelompok rekening tidak ditemukan.'); this.name = 'KinerjaKelompokRekeningTidakAdaError'; }
}

export class KinerjaKelompokRekeningDuplikatError extends Error {
  constructor(nama: string) {
    super(`Kelompok rekening "${nama}" sudah ada di tahun & sumber ini.`);
    this.name = 'KinerjaKelompokRekeningDuplikatError';
  }
}

export async function getKelompokRekeningRows(tahun: string, sumber: SumberSSK): Promise<KelompokRekeningRow[]> {
  const rows = await sql`
    SELECT id, tahun, sumber, nama, uraian_ssk, urut
    FROM kinerja_kelompok_rekening
    WHERE tahun = ${tahun} AND sumber = ${sumber}
    ORDER BY urut, nama, id
  ` as { id: unknown; tahun: unknown; sumber: unknown; nama: unknown; uraian_ssk: unknown; urut: unknown }[];
  return rows.map(r => ({
    id: Number(r.id),
    tahun: String(r.tahun ?? tahun),
    sumber: String(r.sumber ?? sumber) as SumberSSK,
    nama: String(r.nama ?? ''),
    uraian_ssk: r.uraian_ssk == null ? null : String(r.uraian_ssk),
    urut: Number(r.urut ?? 0),
  }));
}

export async function createKelompokRekeningRow(
  tahun: string, sumber: SumberSSK, nama: string,
  uraianSsk: string | null, urut: number | null, userId: number,
): Promise<number> {
  let id = 0;
  try {
    await withTransaction(async ({ tx }) => {
      await kunciSumberAktif(tx, sumber);
      const [dup] = await tx`
        SELECT id FROM kinerja_kelompok_rekening
        WHERE tahun = ${tahun} AND sumber = ${sumber} AND nama = ${nama} LIMIT 1
      ` as { id: unknown }[];
      if (dup) throw new KinerjaKelompokRekeningDuplikatError(nama);
      let urutPakai = urut;
      if (urutPakai == null) {
        const [mx] = await tx`
          SELECT COALESCE(MAX(urut), 0) + 1 AS next
          FROM kinerja_kelompok_rekening WHERE tahun = ${tahun} AND sumber = ${sumber}
        ` as { next: unknown }[];
        urutPakai = Number(mx?.next ?? 1);
      }
      const [r] = await tx`
        INSERT INTO kinerja_kelompok_rekening (tahun, sumber, nama, uraian_ssk, urut, created_by, updated_by)
        VALUES (${tahun}, ${sumber}, ${nama}, ${uraianSsk}, ${urutPakai}, ${userId}, ${userId})
      ` as { insertId: number }[];
      id = Number(r?.insertId ?? 0);
    });
  } catch (e) {
    if ((e as { code?: string }).code === 'ER_DUP_ENTRY') throw new KinerjaKelompokRekeningDuplikatError(nama);
    throw e;
  }
  return id;
}

export async function updateKelompokRekeningRow(
  id: number, nama: string, uraianSsk: string | null, urut: number | null,
  userId: number,
): Promise<{ nama_lama: string }> {
  let hasil: { nama_lama: string } | null = null;
  try {
    await withTransaction(async ({ tx }) => {
      const [row] = await tx`
        SELECT nama, tahun, sumber, urut FROM kinerja_kelompok_rekening WHERE id = ${id} FOR UPDATE
      ` as { nama: unknown; tahun: unknown; sumber: unknown; urut: unknown }[];
      if (!row) throw new KinerjaKelompokRekeningTidakAdaError();
      await kunciSumberAktif(tx, String(row.sumber));
      const [dup] = await tx`
        SELECT id FROM kinerja_kelompok_rekening
        WHERE tahun = ${String(row.tahun)} AND sumber = ${String(row.sumber)} AND nama = ${nama} AND id <> ${id} LIMIT 1
      ` as { id: unknown }[];
      if (dup) throw new KinerjaKelompokRekeningDuplikatError(nama);
      const urutPakai = urut ?? Number(row.urut ?? 0);
      await tx`
        UPDATE kinerja_kelompok_rekening
        SET nama = ${nama}, uraian_ssk = ${uraianSsk}, urut = ${urutPakai}, updated_by = ${userId}
        WHERE id = ${id}
      `;
      hasil = { nama_lama: String(row.nama) };
    });
  } catch (e) {
    if ((e as { code?: string }).code === 'ER_DUP_ENTRY') throw new KinerjaKelompokRekeningDuplikatError(nama);
    throw e;
  }
  return hasil!;
}

/** Hapus kelompok — anak-anaknya dilepas (FK ON DELETE SET NULL), tidak ikut terhapus. */
export async function deleteKelompokRekeningRow(id: number): Promise<{ nama: string }> {
  let hasil: { nama: string } | null = null;
  await withTransaction(async ({ tx }) => {
    const [row] = await tx`
      SELECT nama, sumber FROM kinerja_kelompok_rekening WHERE id = ${id} FOR UPDATE
    ` as { nama: unknown; sumber: unknown }[];
    if (!row) throw new KinerjaKelompokRekeningTidakAdaError();
    await kunciSumberAktif(tx, String(row.sumber));
    await tx`DELETE FROM kinerja_kelompok_rekening WHERE id = ${id}`;
    hasil = { nama: String(row.nama) };
  });
  return hasil!;
}

/** Soft-FK check (L68): semua id kelompok wajib ada di tahun + sumber yang sama. */
export async function pastikanKelompokRekeningSah(
  tx: TxSql, tahun: string, sumber: SumberSSK, ids: readonly (number | null | undefined)[],
): Promise<void> {
  const unik = [...new Set(ids.filter((v): v is number => typeof v === 'number' && v > 0))];
  if (unik.length === 0) return;
  // FOR SHARE: Hapus kelompok menunggu sampai transaksi ini selesai, jadi tidak ada
  // celah "lolos cek lalu dihapus" yang berujung FK error 500 saat INSERT.
  const ada = await tx`
    SELECT id FROM kinerja_kelompok_rekening
    WHERE tahun = ${tahun} AND sumber = ${sumber} AND id IN (${unik})
    FOR SHARE
  ` as { id: unknown }[];
  const sah = new Set(ada.map(r => Number(r.id)));
  if (unik.some(id => !sah.has(id))) throw new KinerjaKelompokRekeningTidakAdaError();
}
