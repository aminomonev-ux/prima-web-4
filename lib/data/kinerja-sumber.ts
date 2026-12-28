// lib/data/kinerja-sumber.ts — baca/tulis daftar sumber E-Anggaran (tabel kinerja_sumber).
// Semua fungsi baca menerima `Penanya` supaya bisa dipanggil di dalam transaksi (L69-b).

import { execWrite, sql, withTransaction, type Penanya, type TxSql } from './db';
import { WARNA_SUMBER_BAWAAN, type Sumber, type SumberBaru, type UbahSumber } from '@/lib/kinerja/sumber';

export class SumberTidakAdaError extends Error {
  constructor(pesan = 'Sumber tidak terdaftar.') {
    super(pesan);
    this.name = 'SumberTidakAdaError';
  }
}

export class SumberNonaktifError extends Error {
  constructor(public readonly kode: string) {
    super(`Sumber ${kode} sedang nonaktif. Aktifkan dulu di Pengaturan.`);
    this.name = 'SumberNonaktifError';
  }
}

export class SumberBerisiError extends Error {
  constructor(public readonly kode: string, public readonly jumlah: number) {
    super(`Sumber ${kode} masih punya ${jumlah} baris data di Rekening sampai Realisasi. Hapus dulu semua datanya, atau nonaktifkan sumber ini.`);
    this.name = 'SumberBerisiError';
  }
}

export class SumberSudahAdaError extends Error {
  constructor(public readonly kode: string) {
    super(`Sumber ${kode} sudah ada.`);
    this.name = 'SumberSudahAdaError';
  }
}

interface BarisSumber {
  kode: unknown;
  nama: unknown;
  warna: unknown;
  urut: unknown;
  aktif: unknown;
}

const keAktif = (nilai: unknown) => nilai === true || Number(nilai) === 1;

const petakanSumber = (r: BarisSumber): Sumber => ({
  kode: String(r.kode ?? ''),
  nama: String(r.nama ?? ''),
  warna: String(r.warna ?? WARNA_SUMBER_BAWAAN),
  urut: Number(r.urut ?? 0),
  aktif: keAktif(r.aktif),
});

export async function daftarSumber(semua = false, q: Penanya = sql): Promise<Sumber[]> {
  const rows = semua
    ? await q`
        SELECT kode, nama, warna, urut, aktif
        FROM kinerja_sumber
        ORDER BY urut, kode
      ` as BarisSumber[]
    : await q`
        SELECT kode, nama, warna, urut, aktif
        FROM kinerja_sumber
        WHERE aktif = TRUE
        ORDER BY urut, kode
      ` as BarisSumber[];
  return rows.map(petakanSumber);
}

export async function sumberAktif(q: Penanya = sql): Promise<string[]> {
  return (await daftarSumber(false, q)).map(s => s.kode);
}

export async function sumberTerdaftar(q: Penanya = sql): Promise<string[]> {
  return (await daftarSumber(true, q)).map(s => s.kode);
}

export async function sumberUtama(q: Penanya = sql): Promise<string> {
  const aktif = await sumberAktif(q);
  if (aktif.length === 0) throw new SumberTidakAdaError('Belum ada sumber aktif');
  return aktif[0];
}

export async function sumberAda(kode: string, q: Penanya = sql): Promise<Sumber> {
  const rows = await q`
    SELECT kode, nama, warna, urut, aktif
    FROM kinerja_sumber
    WHERE kode = ${kode}
    LIMIT 1
  ` as BarisSumber[];
  if (!rows[0]) throw new SumberTidakAdaError(`Sumber ${kode} tidak terdaftar.`);
  return petakanSumber(rows[0]);
}

export async function pastikanSumberAktif(kode: string, q: Penanya = sql): Promise<Sumber> {
  const sumber = await sumberAda(kode, q);
  if (!sumber.aktif) throw new SumberNonaktifError(kode);
  return sumber;
}

/**
 * Kunci bersama baris sumber di dalam transaksi tulis. `hapusSumber` memegang FOR UPDATE
 * pada baris yang sama, jadi tulis menunggu hapus selesai dan hapus menunggu tulis selesai.
 * Tanpa ini, tulis yang lolos cek di luar transaksi bisa meninggalkan baris yatim.
 */
export async function kunciSumber(tx: TxSql, kode: string): Promise<Sumber> {
  const rows = await tx`
    SELECT kode, nama, warna, urut, aktif
    FROM kinerja_sumber
    WHERE kode = ${kode}
    FOR SHARE
  ` as BarisSumber[];
  if (!rows[0]) throw new SumberTidakAdaError(`Sumber ${kode} tidak terdaftar.`);
  return petakanSumber(rows[0]);
}

export async function kunciSumberAktif(tx: TxSql, kode: string): Promise<Sumber> {
  const sumber = await kunciSumber(tx, kode);
  if (!sumber.aktif) throw new SumberNonaktifError(kode);
  return sumber;
}

export async function tambahSumber(input: SumberBaru): Promise<Sumber> {
  const urut = input.urut ?? 0;
  try {
    await execWrite(sql`
      INSERT INTO kinerja_sumber (kode, nama, warna, urut, aktif)
      VALUES (${input.kode}, ${input.nama}, ${input.warna}, ${urut}, 1)
    `);
  } catch (e) {
    if ((e as { code?: string }).code === 'ER_DUP_ENTRY') throw new SumberSudahAdaError(input.kode);
    throw e;
  }
  return { kode: input.kode, nama: input.nama, warna: input.warna, urut, aktif: true };
}

export async function ubahSumber(kode: string, ubah: UbahSumber): Promise<Sumber> {
  return withTransaction(async ({ tx }) => {
    const rows = await tx`
      SELECT kode, nama, warna, urut, aktif
      FROM kinerja_sumber
      WHERE kode = ${kode}
      FOR UPDATE
    ` as BarisSumber[];
    const lama = rows[0];
    if (!lama) throw new SumberTidakAdaError(`Sumber ${kode} tidak terdaftar.`);
    const baru: Sumber = {
      kode,
      nama: ubah.nama ?? String(lama.nama ?? ''),
      warna: ubah.warna ?? String(lama.warna ?? WARNA_SUMBER_BAWAAN),
      urut: ubah.urut ?? Number(lama.urut ?? 0),
      aktif: ubah.aktif ?? keAktif(lama.aktif),
    };
    await tx`
      UPDATE kinerja_sumber
      SET nama = ${baru.nama}, warna = ${baru.warna}, urut = ${baru.urut}, aktif = ${baru.aktif ? 1 : 0}
      WHERE kode = ${kode}
    `;
    return baru;
  });
}

export async function hapusSumber(kode: string): Promise<void> {
  await withTransaction(async ({ tx }) => {
    const ada = await tx`
      SELECT kode FROM kinerja_sumber WHERE kode = ${kode} FOR UPDATE
    ` as { kode: unknown }[];
    if (!ada[0]) throw new SumberTidakAdaError(`Sumber ${kode} tidak terdaftar.`);

    const hitung = await tx`
      SELECT (
        (SELECT COUNT(*) FROM kinerja_master WHERE sumber = ${kode}) +
        (SELECT COUNT(*) FROM kinerja_kelompok_rekening WHERE sumber = ${kode}) +
        (SELECT COUNT(*) FROM kinerja_rekening WHERE sumber = ${kode}) +
        (SELECT COUNT(*) FROM kinerja_ssk WHERE sumber = ${kode}) +
        (SELECT COUNT(*) FROM kinerja_realisasi_nomen WHERE sumber = ${kode}) +
        (SELECT COUNT(*) FROM kinerja_realisasi WHERE sumber = ${kode}) +
        (SELECT COUNT(*) FROM kinerja_realisasi_map WHERE sumber = ${kode}) +
        (SELECT COUNT(*) FROM kinerja_riwayat_simpan WHERE sumber = ${kode}) +
        (SELECT COUNT(*) FROM kinerja_bulan_tutup WHERE sumber = ${kode}) +
        (SELECT COUNT(*) FROM kinerja_realisasi_foto WHERE sumber = ${kode}) +
        (SELECT COUNT(*) FROM kinerja_realisasi_foto_baris WHERE sumber = ${kode})
      ) AS jumlah
    ` as { jumlah: unknown }[];
    const jumlah = Number(hitung[0]?.jumlah ?? 0);
    if (jumlah > 0) throw new SumberBerisiError(kode, jumlah);

    await tx`DELETE FROM kinerja_sumber WHERE kode = ${kode}`;
  });
}
