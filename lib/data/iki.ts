// ═══ PRIMA — IKI Data Layer ══════════════════════════════════════════════════
// CRUD dokumen IKI + save nested (withTransaction + bulkInsert, CQ-01) +
// optimistic lock dokumen-level (L48 CAS) + guard DRAFT.
// Konsep: docs/konsep/iki/CONCEPT-iki.md

import { sql, sqlInt, queryOne, queryMany, execWrite, withTransaction, bulkInsert, type Penanya } from '@/lib/data/db';
import type { SaveDokumenInput } from '@/lib/data/iki-schemas';
import { pilihDokumenAtasan, rencanaSalinTahun, susunPohon } from '@/lib/iki/beranda';
import { bacaTabelCustom, tabelCustomAwal, tabelSeperti, type BentukSeperti, type TabelCustom } from '@/lib/iki/custom';
import { rhkAtasanDariTabel, tautkanBarisTabel, type BentukBerperan } from '@/lib/iki/peran';
import { kartuCekDariRhk, kartuCekDariTabel, pasangkanSemua, pucukCekCustom, type DokCek } from '@/lib/iki/pasangkan-renaksi';
import { bacaRenaksiUntukIki } from '@/lib/data/iki-renaksi';
import type { IkiRhk, IkiTriwulan } from '@/app/(dashboard)/iki/_lib/types';
import type { IkiVarian } from '@/lib/iki/layout';

export class IkiVersionConflictError extends Error {
  constructor() { super('Dokumen sudah diubah pengguna lain. Muat ulang halaman.'); }
}
export class IkiFinalError extends Error {
  constructor() { super('Dokumen berstatus FINAL dan tidak bisa diubah.'); }
}
export class IkiNotFoundError extends Error {
  constructor() { super('Dokumen IKI tidak ditemukan.'); }
}
/**
 * CUSTOM ⇄ STANDAR/DIREKTUR (docs/konsep/iki/CONCEPT-iki-custom.md §9.3): simpan itu hapus-lalu-tulis-ulang, jadi
 * menukar varian membuang seluruh RHK atau seluruh tabel tanpa satu pertanyaan pun. Ditolak di sini — juga
 * menutup pintu lain yang sama (Impor Excel "timpa isi", pulihkan versi).
 */
export class IkiVarianTerkunciError extends Error {
  constructor() { super('Varian CUSTOM tidak bisa ditukar dengan STANDAR/DIREKTUR (atau sebaliknya) — isinya berbeda jenis. Buat dokumen baru dengan varian yang diinginkan.'); }
}
export class IkiTemplatTidakAdaError extends Error {
  constructor() { super('Templat tabel tidak ditemukan — mungkin baru saja dihapus.'); }
}

export type IkiDokumenRow = {
  id: number;
  tahun: string;
  varian: IkiVarian;
  jenis: 'MURNI' | 'PERUBAHAN';
  opd: string;
  nama: string;
  nip: string;
  jabatan: string;
  pangkat: string | null;
  ikhtisar: string | null;
  nama_atasan: string | null;
  nip_atasan: string | null;
  jabatan_atasan: string | null;
  pangkat_atasan: string | null;
  kota_ttd: string;
  tanggal_ttd: string | null;
  atasan_dokumen_id: number | null;
  status: 'DRAFT' | 'FINAL';
  version: number;
  /** Varian CUSTOM saja (lib/iki/custom.ts TabelCustom); NULL untuk STANDAR/DIREKTUR. */
  tabel_custom: unknown | null;
  templat_id: number | null;
};

export type IkiTriwulanRow = {
  triwulan: 1 | 2 | 3 | 4;
  target_tw: string;
  uraian: string | null;
  target_aksi: string;
};

export type IkiRhkRow = {
  id: number;
  no_urut: number;
  rhk_intervensi: string | null;
  rhk: string;
  aspek_a: string;
  aspek_b: 'Akumulatif' | 'Progres Positif' | 'Progres Negatif' | 'Pengulangan';
  aspek_c: 'Utama' | 'Penunjang';
  indikator: string;
  target_tahunan: string;
  formulasi: string | null;
  ekspektasi: string | null;
  renaksi_id: number | null;
  atasan_rhk_id: number | null;
  urutan: number;
  triwulan: IkiTriwulanRow[];
};

export type IkiDokumenDetail = IkiDokumenRow & {
  rhk: IkiRhkRow[];
  // Dokumen atasan diubah setelah save terakhir dokumen ini (peringatan lunak, DRAFT saja)
  atasan_stale: boolean;
};

export type IkiVersiPemicu = 'FINALIZE' | 'UNFINALIZE' | 'CEK_RENAKSI';

export type IkiVersiMeta = {
  id: number;
  versi_ke: number;
  pemicu: IkiVersiPemicu;
  created_by_nama: string | null;
  created_at: string;
};

/** "N RHK" di daftar; untuk CUSTOM = baris badan tabelnya (baris dikurangi kepala) — kolom `varian` yang membedakan labelnya. */
const JUMLAH_ISI = sql`CASE WHEN d.varian = 'CUSTOM'
  THEN GREATEST(COALESCE(JSON_LENGTH(d.tabel_custom, '$.rows'), 0) - CAST(COALESCE(d.tabel_custom->>'$.headerRows', '0') AS SIGNED), 0)
  ELSE COUNT(r.id) END AS jumlah_rhk`;

export async function listDokumen(tahun?: string) {
  const rows = tahun
    ? await sql`
        SELECT d.id, d.tahun, d.varian, d.jenis, d.nama, d.nip, d.jabatan, d.pangkat, d.status, d.version,
               d.atasan_dokumen_id, d.updated_at, ${JUMLAH_ISI}
        FROM iki_dokumen d
        LEFT JOIN iki_rhk r ON r.dokumen_id = d.id
        WHERE d.tahun = ${tahun}
        GROUP BY d.id
        ORDER BY d.tahun DESC, d.varian = 'DIREKTUR' DESC, d.jabatan ASC, d.jenis ASC`
    : await sql`
        SELECT d.id, d.tahun, d.varian, d.jenis, d.nama, d.nip, d.jabatan, d.pangkat, d.status, d.version,
               d.atasan_dokumen_id, d.updated_at, ${JUMLAH_ISI}
        FROM iki_dokumen d
        LEFT JOIN iki_rhk r ON r.dokumen_id = d.id
        GROUP BY d.id
        ORDER BY d.tahun DESC, d.varian = 'DIREKTUR' DESC, d.jabatan ASC, d.jenis ASC`;
  return rows;
}

export async function createDokumen(input: {
  tahun: string; varian: IkiVarian; jenis?: 'MURNI' | 'PERUBAHAN';
  nama: string; nip: string; jabatan: string; pangkat?: string | null;
  templat_id?: number | null;
  bentuk_awal?: BentukSeperti | null;
}, userId: number): Promise<number> {
  const jenis = input.jenis ?? 'MURNI';
  // CUSTOM: tabel awal DISALIN dari templat (konsep §4) — mengubah templat sesudahnya tidak menggeser dokumen ini.
  let tabel: string | null = null;
  let templatId: number | null = null;
  if (input.varian === 'CUSTOM') {
    if (input.templat_id) {
      const t = await queryOne<{ payload: unknown }>(sql`SELECT payload FROM iki_templat WHERE id = ${input.templat_id} LIMIT 1`);
      if (!t) throw new IkiTemplatTidakAdaError();
      tabel = JSON.stringify(bacaTabelCustom(typeof t.payload === 'string' ? JSON.parse(t.payload) : t.payload));
      templatId = input.templat_id;
    } else {
      tabel = JSON.stringify(input.bentuk_awal ? tabelSeperti(input.bentuk_awal) : tabelCustomAwal());
    }
  }
  const label = jenis === 'PERUBAHAN' ? ' (Perubahan)' : '';
  // UNIQUE (nip, tahun, jabatan, jenis) — 1 orang boleh dokumen per jabatan (Plt.)
  // + Murni/Perubahan berdampingan
  const dup = await queryOne<{ id: number }>(
    sql`SELECT id FROM iki_dokumen WHERE nip = ${input.nip} AND tahun = ${input.tahun} AND jabatan = ${input.jabatan} AND jenis = ${jenis} LIMIT 1`,
  );
  if (dup) throw new Error(`Dokumen IKI${label} untuk NIP ${input.nip} jabatan ${input.jabatan} tahun ${input.tahun} sudah ada.`);
  try {
    const res = await execWrite(sql`
      INSERT INTO iki_dokumen (tahun, varian, jenis, tabel_custom, templat_id, nama, nip, jabatan, pangkat, created_by, updated_by)
      VALUES (${input.tahun}, ${input.varian}, ${jenis}, ${tabel}, ${templatId}, ${input.nama}, ${input.nip}, ${input.jabatan}, ${input.pangkat || null}, ${userId}, ${userId})
    `);
    return res.insertId;
  } catch (err) {
    // Race SELECT→INSERT: UNIQUE uk_iki_nip_tahun_jabatan_jenis penjaga terakhir → pesan ramah, bukan 500
    if ((err as { code?: string }).code === 'ER_DUP_ENTRY') {
      throw new Error(`Dokumen IKI${label} untuk NIP ${input.nip} jabatan ${input.jabatan} tahun ${input.tahun} sudah ada.`);
    }
    throw err;
  }
}

/** Baris RHK atasan untuk kaskade (Ambil dari IKI Atasan & penaut Impor Excel). */
export type RhkAtasanRow = { atasan_rhk_id: number | null; /** Baris Renaksi sumber RHK atasan — saringan Isi dari Renaksi bawahan. */ renaksi_id: number | null; no_urut: number; rhk: string; indikator: string; target_tahunan: string; aspek_b: string; /** Target TW I–IV (butir 20) — kosong untuk atasan CUSTOM. */ target_tw?: string[] };
export type RhkAtasanHasil = { atasan: { id: number; nama: string; jabatan: string; tahun: string; varian: IkiVarian }; rows: RhkAtasanRow[]; catatan: string | null };

/**
 * STANDAR/DIREKTUR dari `iki_rhk`; CUSTOM dari tabelnya lewat peran kolom (CONCEPT-iki-custom §11.3) — dulu atasan
 * CUSTOM selalu terbaca "belum punya baris RHK". Tabel tak punya id baris, jadi `atasan_rhk_id` kosong (kolomnya NULL-able).
 */
export async function getRhkAtasan(dokumenId: number): Promise<RhkAtasanHasil | null> {
  const atasan = await queryOne<RhkAtasanHasil['atasan'] & { tabel_custom: unknown }>(
    sql`SELECT id, nama, jabatan, tahun, varian, tabel_custom FROM iki_dokumen WHERE id = ${dokumenId} LIMIT 1`,
  );
  if (!atasan) return null;
  const { tabel_custom: tabel, ...kepala } = atasan;
  if (kepala.varian === 'CUSTOM') {
    const t = bacaTabelCustom(typeof tabel === 'string' ? JSON.parse(tabel) : tabel);
    const rows = rhkAtasanDariTabel(t).map(r => ({ atasan_rhk_id: null, renaksi_id: null, ...r }));
    const catatan = t.peran.rhk === undefined
      ? 'Dokumen atasan berbentuk tabel CUSTOM dan belum menandai kolom Rencana Hasil Kerja — minta penyusunnya menandai lewat panel Peran kolom.'
      : null;
    return { atasan: kepala, rows, catatan };
  }
  const rows = await queryMany<RhkAtasanRow>(sql`
    SELECT id AS atasan_rhk_id, renaksi_id, no_urut, rhk, indikator, target_tahunan, aspek_b
    FROM iki_rhk WHERE dokumen_id = ${kepala.id}
    ORDER BY no_urut ASC, urutan ASC`);
  // Target TW ikut dibaca untuk pembanding atasan (butir 20) — satu kueri, bukan N kueri.
  const twRows = rows.length
    ? await queryMany<{ rhk_id: number; triwulan: number; target_tw: string }>(sql`
        SELECT t.rhk_id, t.triwulan, t.target_tw
        FROM iki_rhk_triwulan t JOIN iki_rhk r ON r.id = t.rhk_id
        WHERE r.dokumen_id = ${kepala.id}`)
    : [];
  const twPer = new Map<number, Map<number, string>>();
  for (const t of twRows) {
    const m = twPer.get(t.rhk_id) ?? new Map<number, string>();
    m.set(Number(t.triwulan), t.target_tw);
    twPer.set(t.rhk_id, m);
  }
  return {
    atasan: kepala, catatan: null,
    rows: rows.map(r => ({
      ...r,
      target_tw: [1, 2, 3, 4].map(q => twPer.get(r.atasan_rhk_id ?? -1)?.get(q) ?? ''),
    })),
  };
}

/** Dokumen satu tahun dalam bentuk siap-cek (RHK/tabel + kedalaman pohon) — dipakai laporan & salin lintas tahun. */
export async function bacaDokCekTahun(tahun: string, q: Penanya = sql): Promise<DokCek[]> {
  type CekDokRow = {
    id: number; tahun: string; varian: IkiVarian; jenis: 'MURNI' | 'PERUBAHAN'; nama: string; nip: string; jabatan: string;
    status: 'DRAFT' | 'FINAL'; version: number; atasan_dokumen_id: number | null; tabel_custom: unknown;
  };
  type CekRhkRow = {
    id: number; dokumen_id: number; no_urut: number; rhk_intervensi: string | null; rhk: string; aspek_a: string;
    aspek_b: IkiRhk['aspek_b']; aspek_c: IkiRhk['aspek_c']; indikator: string; target_tahunan: string;
    formulasi: string | null; ekspektasi: string | null; renaksi_id: number | null; atasan_rhk_id: number | null; urutan: number;
  };
  const docs = (await q`
    SELECT id, tahun, varian, jenis, nama, nip, jabatan, status, version, atasan_dokumen_id, tabel_custom
    FROM iki_dokumen WHERE tahun = ${tahun}
  `) as unknown as CekDokRow[];
  if (!docs.length) return [];

  const rhkRows = (await q`
    SELECT r.id, r.dokumen_id, r.no_urut, r.rhk_intervensi, r.rhk, r.aspek_a, r.aspek_b, r.aspek_c,
           r.indikator, r.target_tahunan, r.formulasi, r.ekspektasi, r.renaksi_id, r.atasan_rhk_id, r.urutan
    FROM iki_rhk r JOIN iki_dokumen d ON d.id = r.dokumen_id
    WHERE d.tahun = ${tahun}
    ORDER BY r.dokumen_id, r.no_urut, r.urutan
  `) as unknown as CekRhkRow[];
  const rhkIds = rhkRows.map(r => Number(r.id));
  const twRows = rhkIds.length ? (await q`
    SELECT t.rhk_id, t.triwulan, t.target_tw, t.uraian, t.target_aksi
    FROM iki_rhk_triwulan t JOIN iki_rhk r ON r.id = t.rhk_id
    JOIN iki_dokumen d ON d.id = r.dokumen_id
    WHERE d.tahun = ${tahun}
  `) as unknown as { rhk_id: number; triwulan: number; target_tw: string; uraian: string | null; target_aksi: string }[] : [];
  const twByRhk = new Map<number, Map<number, IkiTriwulan>>();
  for (const t of twRows) {
    const id = Number(t.rhk_id);
    const m = twByRhk.get(id) ?? new Map<number, IkiTriwulan>();
    const qn = Number(t.triwulan) as 1 | 2 | 3 | 4;
    m.set(qn, { triwulan: qn, target_tw: t.target_tw ?? '', uraian: t.uraian ?? null, target_aksi: t.target_aksi ?? '' });
    twByRhk.set(id, m);
  }
  const rhkByDok = new Map<number, IkiRhk[]>();
  for (const r of rhkRows) {
    const id = Number(r.id), dokId = Number(r.dokumen_id);
    const tw = ([1, 2, 3, 4] as const).map(qn => twByRhk.get(id)?.get(qn) ?? { triwulan: qn, target_tw: '0', uraian: null, target_aksi: '0' });
    const item: IkiRhk = {
      no_urut: Number(r.no_urut), rhk_intervensi: r.rhk_intervensi ?? null, rhk: r.rhk, aspek_a: r.aspek_a,
      aspek_b: r.aspek_b, aspek_c: r.aspek_c, indikator: r.indikator, target_tahunan: r.target_tahunan,
      formulasi: r.formulasi ?? null, ekspektasi: r.ekspektasi ?? null,
      renaksi_id: r.renaksi_id == null ? null : Number(r.renaksi_id),
      atasan_rhk_id: r.atasan_rhk_id == null ? null : Number(r.atasan_rhk_id), triwulan: tw,
    };
    const list = rhkByDok.get(dokId) ?? [];
    list.push(item);
    rhkByDok.set(dokId, list);
  }

  const pohon = susunPohon(docs.map(d => ({
    id: Number(d.id), tahun: String(d.tahun), varian: d.varian, jenis: d.jenis, nama: d.nama, nip: d.nip,
    jabatan: d.jabatan, status: d.status,
    atasan_dokumen_id: d.atasan_dokumen_id == null ? null : Number(d.atasan_dokumen_id),
  })), tahun);
  const posisi = new Map<number, { kedalaman: number; pucuk: boolean }>();
  for (const b of pohon.baris) {
    for (const d of [b.murni, b.perubahan]) {
      if (d) posisi.set(Number(d.id), { kedalaman: b.kedalaman, pucuk: b.pucuk });
    }
  }

  return docs.map(d => {
    const id = Number(d.id);
    const info = posisi.get(id) ?? { kedalaman: 0, pucuk: false };
    const indukId = d.atasan_dokumen_id == null ? null : Number(d.atasan_dokumen_id);
    const status = d.status;
    if (d.varian === 'CUSTOM') {
      let tabel: TabelCustom;
      try {
        const raw = typeof d.tabel_custom === 'string' ? JSON.parse(d.tabel_custom) : d.tabel_custom;
        tabel = bacaTabelCustom(raw);
      } catch {
        tabel = bacaTabelCustom(null);
      }
      const k = kartuCekDariTabel(tabel as BentukBerperan);
      const pucuk = pucukCekCustom(tabel, indukId);
      return { id, tahun: String(d.tahun), varian: 'CUSTOM', status, pucuk, kedalaman: info.kedalaman, induk_id: indukId, customLengkap: k.lengkap, kartu: k.kartu,
        nama: d.nama, nip: d.nip, jabatan: d.jabatan, jenis: d.jenis, version: Number(d.version) };
    }
    return {
      id, tahun: String(d.tahun), varian: d.varian, status, pucuk: info.pucuk,
      kedalaman: info.kedalaman, induk_id: indukId, customLengkap: true,
      nama: d.nama, nip: d.nip, jabatan: d.jabatan, jenis: d.jenis, version: Number(d.version),
      kartu: kartuCekDariRhk(rhkByDok.get(id) ?? []),
    };
  });
}

/** Semua `rid` sel dibuang — salinan lintas tahun tidak boleh membawa tautan tahun lama. */
const tanpaSemuaRid = (t: TabelCustom): TabelCustom => ({
  ...t,
  rows: t.rows.map(row => row.map(c => { const f = { ...c }; delete f.rid; return f; })),
});

export async function getDokumen(id: number): Promise<IkiDokumenDetail | null> {
  const doc = await queryOne<IkiDokumenRow>(
    sql`SELECT id, tahun, varian, jenis, opd, nama, nip, jabatan, pangkat, ikhtisar,
               nama_atasan, nip_atasan, jabatan_atasan, pangkat_atasan, kota_ttd,
               DATE_FORMAT(tanggal_ttd, '%Y-%m-%d') AS tanggal_ttd,
               atasan_dokumen_id, status, version, tabel_custom, templat_id
        FROM iki_dokumen WHERE id = ${id} LIMIT 1`,
  );
  if (!doc) return null;
  // mysql2 memulangkan kolom JSON sudah terurai; kalau datang sebagai teks, diurai di sini — pemanggil selalu menerima objek.
  if (typeof doc.tabel_custom === 'string') doc.tabel_custom = JSON.parse(doc.tabel_custom);
  const rhkRows = await queryMany<Omit<IkiRhkRow, 'triwulan'>>(
    sql`SELECT id, no_urut, rhk_intervensi, rhk, aspek_a, aspek_b, aspek_c, indikator,
               target_tahunan, formulasi, ekspektasi, renaksi_id, atasan_rhk_id, urutan
        FROM iki_rhk WHERE dokumen_id = ${id}
        ORDER BY no_urut ASC, urutan ASC`,
  );
  const twRows = rhkRows.length
    ? await queryMany<IkiTriwulanRow & { rhk_id: number }>(
        sql`SELECT t.rhk_id, t.triwulan, t.target_tw, t.uraian, t.target_aksi
            FROM iki_rhk_triwulan t
            JOIN iki_rhk r ON r.id = t.rhk_id
            WHERE r.dokumen_id = ${id}
            ORDER BY t.triwulan ASC`,
      )
    : [];
  const twByRhk = new Map<number, IkiTriwulanRow[]>();
  for (const t of twRows) {
    const list = twByRhk.get(t.rhk_id) ?? [];
    list.push({ triwulan: t.triwulan, target_tw: t.target_tw, uraian: t.uraian, target_aksi: t.target_aksi });
    twByRhk.set(t.rhk_id, list);
  }
  // Banding di SQL (bukan JS) supaya bebas urusan timezone parsing
  let atasanStale = false;
  if (doc.atasan_dokumen_id && doc.status === 'DRAFT') {
    const stale = await queryOne<{ stale: number }>(
      sql`SELECT (a.updated_at > d.updated_at) AS stale
          FROM iki_dokumen d JOIN iki_dokumen a ON a.id = d.atasan_dokumen_id
          WHERE d.id = ${id} LIMIT 1`,
    );
    atasanStale = Number(stale?.stale ?? 0) === 1;
  }
  return {
    ...doc,
    rhk: rhkRows.map((r) => ({ ...r, triwulan: twByRhk.get(r.id) ?? [] })),
    atasan_stale: atasanStale,
  };
}

/**
 * Duplikasi dokumen: header + seluruh RHK & triwulan disalin, status/version/tanggal_ttd
 * di-reset. renaksi_id dibawa hanya untuk salinan TAHUN SAMA (Murni→Perubahan) yang baris
 * Renaksinya masih ada; lintas tahun di-NULL-kan. atasan_rhk_id selalu di-NULL-kan.
 * atasan_dokumen_id di-resolve best-effort via NIP dokumen atasan lama di tahun target.
 *
 * `jenisTarget` (konsep beranda §6): tanpa itu jenis ikut sumbernya, seperti dulu. Tahun
 * baru dibuka dengan MURNI walau sumbernya Perubahan tahun lalu, dan Perubahan bisa
 * disalin dari Murni tahun yang SAMA — yang ditolak hanya tahun DAN jenis yang sama.
 */
export async function duplicateDokumen(
  id: number, tahunTarget: string, userId: number, jenisTarget?: 'MURNI' | 'PERUBAHAN',
): Promise<{ id: number; atasanLepas: boolean }> {
  const src = await getDokumen(id);
  if (!src) throw new IkiNotFoundError();
  const jenis = jenisTarget ?? src.jenis;
  if (src.tahun === tahunTarget && src.jenis === jenis) throw new Error('Tahun dan jenis tujuan sama dengan dokumen sumber.');
  const dup = await queryOne<{ id: number }>(
    sql`SELECT id FROM iki_dokumen WHERE nip = ${src.nip} AND tahun = ${tahunTarget} AND jabatan = ${src.jabatan} AND jenis = ${jenis} LIMIT 1`,
  );
  if (dup) throw new Error(`Dokumen IKI ${jenis === 'PERUBAHAN' ? 'Perubahan' : 'Murni'} untuk NIP ${src.nip} jabatan ${src.jabatan} tahun ${tahunTarget} sudah ada.`);

  // Salin Murni→Perubahan tahun yang sama: baris Renaksi tahun itu masih sah. Lintas tahun tetap NULL.
  const renaksiSah = new Set<number>();
  if (src.tahun === tahunTarget && src.varian !== 'CUSTOM') {
    const renaksiIds = [...new Set(src.rhk.map(r => r.renaksi_id).filter((v): v is number => v != null))];
    if (renaksiIds.length) {
      const found = await queryMany<{ id: number }>(
        sql`SELECT id FROM rencana_aksi WHERE tahun = ${tahunTarget} AND id IN (${renaksiIds})`,
      );
      for (const f of found) renaksiSah.add(Number(f.id));
    }
  }
  if (src.tahun === tahunTarget && src.varian === 'CUSTOM' && src.tabel_custom != null) {
    const t0 = bacaTabelCustom(src.tabel_custom);
    const ids = [...new Set(t0.rows.flat().map(c => c.rid).filter((v): v is number => v != null))];
    if (ids.length) {
      const found = await queryMany<{ id: number }>(
        sql`SELECT id FROM rencana_aksi WHERE tahun = ${tahunTarget} AND id IN (${ids})`,
      );
      for (const f of found) renaksiSah.add(Number(f.id));
    }
  }

  let tabelCustomSalinan: TabelCustom | null = null;
  if (src.varian === 'CUSTOM' && src.tabel_custom != null) {
    const t0 = bacaTabelCustom(src.tabel_custom);
    if (src.tahun !== tahunTarget) {
      tabelCustomSalinan = tanpaSemuaRid(t0);
    } else {
      tabelCustomSalinan = {
        ...t0,
        rows: t0.rows.map(row => row.map(c => {
          if (c.rid == null || renaksiSah.has(c.rid)) return c;
          const f = { ...c };
          delete f.rid;
          return f;
        })),
      };
    }
  }

  let atasanTarget: number | null = null;
  if (src.atasan_dokumen_id) {
    // Calon = dokumen orang yang sama (NIP) di tahun tujuan. Dulu `LIMIT 1` tanpa urutan:
    // pejabat Plt. memegang dua jabatan (Plt. Wadir Pelayanan + Kabid Pelayanan Medis, data
    // 2026), jadi Kabid Penunjang bisa tertaut ke jabatan atasannya yang SALAH. Pilihannya
    // di `pilihDokumenAtasan` (murni, teruji).
    const calon = await queryMany<{ id: number; jabatan: string; jenis: 'MURNI' | 'PERUBAHAN'; jabatan_lama: string }>(
      sql`SELECT b.id, b.jabatan, b.jenis, a.jabatan AS jabatan_lama FROM iki_dokumen a
          JOIN iki_dokumen b ON b.nip = a.nip AND b.tahun = ${tahunTarget}
          WHERE a.id = ${src.atasan_dokumen_id}`,
    );
    if (calon.length) atasanTarget = pilihDokumenAtasan(calon[0].jabatan_lama, calon, jenis);
  }

  let newId = 0;
  try {
    await withTransaction(async ({ tx, conn }) => {
      let petaRenaksiBaru: (number | null)[] | null = null;
      let tabelUntukSimpan: unknown = src.varian === 'CUSTOM' ? (tabelCustomSalinan ?? src.tabel_custom ?? null) : null;
      if (src.tahun !== tahunTarget) {
        // L69-b: semua baca di dalam transaksi lewat tx. Pemasangan memakai inti murni yang sama
        // dengan laporan/terapkan, termasuk pemilik baris non-pucuk yang sudah ada di tahun tujuan.
        const dokTarget = await bacaDokCekTahun(tahunTarget, tx);
        const renaksiTarget = await bacaRenaksiUntukIki(tahunTarget, tx);
        let tabelBersih: TabelCustom | null = null;
        if (src.varian === 'CUSTOM' && src.tabel_custom != null) {
          tabelBersih = tanpaSemuaRid(bacaTabelCustom(src.tabel_custom));
          tabelUntukSimpan = tabelBersih;
        }
        const kartu = src.varian === 'CUSTOM'
          ? (tabelBersih ? kartuCekDariTabel(tabelBersih as BentukBerperan) : { kartu: [], lengkap: false })
          : { kartu: kartuCekDariRhk(src.rhk.map(r => ({ ...r, renaksi_id: null }))), lengkap: true };
        const indukId = atasanTarget;
        const parent = indukId != null ? dokTarget.find(d => d.id === indukId) : null;
        const pucukSalinan = src.varian === 'DIREKTUR'
          || (src.varian === 'CUSTOM' && pucukCekCustom(tabelBersih, indukId));
        const kandidat: DokCek = {
          id: -1, tahun: tahunTarget, varian: src.varian, status: 'DRAFT', pucuk: pucukSalinan,
          kedalaman: parent ? parent.kedalaman + 1 : 0, induk_id: indukId,
          customLengkap: kartu.lengkap, kartu: kartu.kartu,
        };
        const hasil = pasangkanSemua([...dokTarget, kandidat], renaksiTarget);
        const pas = hasil.pasangan.get(-1) ?? [];
        if (src.varian !== 'CUSTOM') {
          petaRenaksiBaru = src.rhk.map((_, i) => pas.find(p => p.kartu.indeks === i)?.renaksi_id ?? null);
        } else if (tabelBersih) {
          for (const p of pas) {
            if (p.renaksi_id == null || p.kartu.baris_tabel == null) continue;
            const next = tautkanBarisTabel(tabelBersih as BentukBerperan, p.kartu.baris_tabel, p.renaksi_id);
            if (next) tabelBersih = { ...tabelBersih, rows: next.rows };
          }
          tabelUntukSimpan = tabelBersih;
        }
      }
      const ins = await tx`
        INSERT INTO iki_dokumen (tahun, varian, jenis, tabel_custom, templat_id, opd, nama, nip, jabatan, pangkat, ikhtisar,
          nama_atasan, nip_atasan, jabatan_atasan, pangkat_atasan, kota_ttd,
          atasan_dokumen_id, created_by, updated_by)
        VALUES (${tahunTarget}, ${src.varian}, ${jenis}, ${tabelUntukSimpan == null ? null : JSON.stringify(tabelUntukSimpan)}, ${src.templat_id},
          ${src.opd}, ${src.nama}, ${src.nip}, ${src.jabatan},
          ${src.pangkat}, ${src.ikhtisar}, ${src.nama_atasan}, ${src.nip_atasan},
          ${src.jabatan_atasan}, ${src.pangkat_atasan}, ${src.kota_ttd},
          ${atasanTarget}, ${userId}, ${userId})
      ` as unknown as Array<{ insertId: number }>;
      newId = Number(ins[0]?.insertId ?? 0);
      if (!newId) throw new Error('Gagal membuat dokumen duplikat.');

      if (src.rhk.length > 0) {
        const rhkRows = src.rhk.map((r, i) => [
          newId, r.no_urut, r.rhk_intervensi, r.rhk, r.aspek_a, r.aspek_b, r.aspek_c,
          r.indikator, r.target_tahunan, r.formulasi, r.ekspektasi,
          petaRenaksiBaru
            ? (petaRenaksiBaru[i] ?? null)
            : (r.renaksi_id != null && renaksiSah.has(r.renaksi_id) ? r.renaksi_id : null), null, i,
        ]);
        await bulkInsert('iki_rhk', [
          'dokumen_id', 'no_urut', 'rhk_intervensi', 'rhk', 'aspek_a', 'aspek_b', 'aspek_c',
          'indikator', 'target_tahunan', 'formulasi', 'ekspektasi', 'renaksi_id', 'atasan_rhk_id', 'urutan',
        ], rhkRows, conn);
        const inserted = await tx`
          SELECT id, urutan FROM iki_rhk WHERE dokumen_id = ${newId} ORDER BY urutan ASC
        ` as unknown as { id: number; urutan: number }[];
        const idByUrutan = new Map(inserted.map(r => [r.urutan, r.id]));
        const twRows: unknown[][] = [];
        src.rhk.forEach((r, i) => {
          const rhkId = idByUrutan.get(i);
          if (!rhkId) throw new Error('Gagal memetakan baris RHK duplikat.');
          for (const t of r.triwulan) {
            twRows.push([rhkId, t.triwulan, t.target_tw, t.uraian, t.target_aksi]);
          }
        });
        if (twRows.length) {
          await bulkInsert('iki_rhk_triwulan',
            ['rhk_id', 'triwulan', 'target_tw', 'uraian', 'target_aksi'], twRows, conn);
        }
      }
    });
  } catch (err) {
    if ((err as { code?: string }).code === 'ER_DUP_ENTRY') {
      throw new Error(`Dokumen IKI untuk NIP ${src.nip} tahun ${tahunTarget} sudah ada.`);
    }
    throw err;
  }
  return { id: newId, atasanLepas: src.atasan_dokumen_id != null && atasanTarget == null };
}

export type HasilSalinTahun = {
  dibuat: { id: number; sumber_id: number; jabatan: string; atasan_lepas: boolean }[];
  dilewati: { sumber_id: number; jabatan: string; alasan: string }[];
};

/** Galat yang boleh diteruskan apa adanya ke pengguna (bukan galat server). */
export function galatDuplikatDikenal(err: unknown): string | null {
  const m = err instanceof Error ? err.message : '';
  return m.includes('sudah ada') || m.includes('sama dengan dokumen sumber') ? m : null;
}

/**
 * "Salin semua dari {tahun lalu}" (konsep beranda §4): tiap jabatan tahun sumber yang belum
 * punya Murni di tahun tujuan dibuatkan MURNI. Daftar & urutannya dari `rencanaSalinTahun`
 * — fungsi yang SAMA dengan yang menghitung angka di tombolnya.
 *
 * Satu transaksi per dokumen, berurutan, bukan satu transaksi besar: penaut atasan di
 * `duplicateDokumen` membaca dokumen atasan yang barusan dibuat, dan ia memakai koneksi
 * pool (L69-b). Akibatnya gagal di tengah meninggalkan sebagian — aman, karena menjalankan
 * ulang melewati yang sudah ada (jabatan yang sudah punya Murni tidak masuk rencana).
 */
export async function salinTahun(tahunSumberIki: string, tahunTarget: string, userId: number): Promise<HasilSalinTahun> {
  const baca = async (t: string) => ((await listDokumen(t)) as Record<string, unknown>[]).map(r => ({
    id: Number(r.id), tahun: String(r.tahun), varian: r.varian as IkiVarian,
    jenis: r.jenis as 'MURNI' | 'PERUBAHAN', nama: String(r.nama), nip: String(r.nip),
    jabatan: String(r.jabatan), status: r.status as 'DRAFT' | 'FINAL',
    atasan_dokumen_id: r.atasan_dokumen_id == null ? null : Number(r.atasan_dokumen_id),
  }));
  const rencana = rencanaSalinTahun([...await baca(tahunSumberIki), ...await baca(tahunTarget)], tahunSumberIki, tahunTarget);
  const hasil: HasilSalinTahun = { dibuat: [], dilewati: [] };
  for (const s of rencana) {
    try {
      const r = await duplicateDokumen(s.id, tahunTarget, userId, 'MURNI');
      hasil.dibuat.push({ id: r.id, sumber_id: s.id, jabatan: s.jabatan, atasan_lepas: r.atasanLepas });
    } catch (err) {
      const dikenal = galatDuplikatDikenal(err);
      if (!dikenal) console.error('[IKI Salin Tahun Error]', err);
      hasil.dilewati.push({ sumber_id: s.id, jabatan: s.jabatan, alasan: dikenal ?? 'Terjadi kesalahan server.' });
    }
  }
  return hasil;
}

/**
 * Save nested replace-all: update header (CAS version) + DELETE seluruh RHK
 * lama + bulkInsert RHK & triwulan baru — all-or-nothing (CQ-01/V5).
 * Mapping rhk_id triwulan: SELECT ulang id by urutan (bukan asumsi insertId
 * berurutan — innodb_autoinc_lock_mode=2 bisa interleaved).
 */
export async function saveDokumen(id: number, input: SaveDokumenInput, userId: number): Promise<number> {
  const current = await queryOne<{ status: string; version: number; varian: IkiVarian }>(
    sql`SELECT status, version, varian FROM iki_dokumen WHERE id = ${id} LIMIT 1`,
  );
  if (!current) throw new IkiNotFoundError();
  if (current.status === 'FINAL') throw new IkiFinalError();
  if (current.version !== input.expected_version) throw new IkiVersionConflictError();
  if ((current.varian === 'CUSTOM') !== (input.varian === 'CUSTOM')) throw new IkiVarianTerkunciError();

  // L68: soft-FK existence checks di luar transaksi (read-only)
  if (input.atasan_dokumen_id) {
    const atasan = await queryOne<{ id: number }>(
      sql`SELECT id FROM iki_dokumen WHERE id = ${input.atasan_dokumen_id} LIMIT 1`,
    );
    if (!atasan) throw new Error('Dokumen atasan tidak ditemukan.');
    if (input.atasan_dokumen_id === id) throw new Error('Dokumen tidak bisa menjadi atasan dirinya sendiri.');
  }
  const renaksiIds = [...new Set(input.rhk.map(r => r.renaksi_id).filter((v): v is number => !!v))];
  if (renaksiIds.length) {
    const found = await queryMany<{ id: number }>(
      sql`SELECT id FROM rencana_aksi WHERE id IN (${renaksiIds})`,
    );
    if (found.length !== renaksiIds.length) throw new Error('Sebagian referensi Rencana Aksi tidak ditemukan.');
  }
  // L68: atasan_rhk_id hanya jejak; id RHK atasan berubah tiap save replace-all
  // dokumen atasan, jadi referensi basi di-NULL-kan (bukan reject) agar save tidak macet
  const atasanRhkIds = [...new Set(input.rhk.map(r => r.atasan_rhk_id).filter((v): v is number => !!v))];
  const validAtasanRhk = new Set<number>();
  if (atasanRhkIds.length) {
    const found = await queryMany<{ id: number }>(
      sql`SELECT id FROM iki_rhk WHERE id IN (${atasanRhkIds})`,
    );
    for (const f of found) validAtasanRhk.add(f.id);
  }

  const newVersion = input.expected_version + 1;
  await withTransaction(async ({ tx, conn }) => {
    const upd = await tx`
      UPDATE iki_dokumen SET
        varian = ${input.varian},
        jenis = ${input.jenis ?? 'MURNI'},
        tabel_custom = ${input.varian === 'CUSTOM' && input.tabel_custom ? JSON.stringify(bacaTabelCustom(input.tabel_custom)) : null},
        opd = ${input.opd},
        nama = ${input.nama},
        nip = ${input.nip},
        jabatan = ${input.jabatan},
        pangkat = ${input.pangkat ?? null},
        ikhtisar = ${input.ikhtisar ?? null},
        nama_atasan = ${input.varian === 'DIREKTUR' ? null : (input.nama_atasan ?? null)},
        nip_atasan = ${input.varian === 'DIREKTUR' ? null : (input.nip_atasan ?? null)},
        jabatan_atasan = ${input.varian === 'DIREKTUR' ? null : (input.jabatan_atasan ?? null)},
        pangkat_atasan = ${input.varian === 'DIREKTUR' ? null : (input.pangkat_atasan ?? null)},
        kota_ttd = ${input.kota_ttd},
        tanggal_ttd = ${input.tanggal_ttd ?? null},
        atasan_dokumen_id = ${input.varian === 'DIREKTUR' ? null : (input.atasan_dokumen_id ?? null)},
        version = ${newVersion},
        updated_by = ${userId}
      WHERE id = ${id} AND version = ${input.expected_version} AND status = 'DRAFT'
    ` as unknown as Array<{ affectedRows: number }>;
    // L53: tx wrapper return Array<{affectedRows}>, akses lewat [0]
    if (Number(upd[0]?.affectedRows ?? 0) === 0) throw new IkiVersionConflictError();

    await tx`DELETE FROM iki_rhk WHERE dokumen_id = ${id}`;

    if (input.rhk.length > 0) {
      const rhkRows = input.rhk.map((r, i) => [
        id, r.no_urut,
        input.varian === 'DIREKTUR' ? null : (r.rhk_intervensi ?? null),
        r.rhk, r.aspek_a, r.aspek_b, r.aspek_c, r.indikator, r.target_tahunan,
        r.formulasi ?? null,
        input.varian === 'DIREKTUR' ? null : (r.ekspektasi ?? null),
        r.renaksi_id ?? null,
        r.atasan_rhk_id && validAtasanRhk.has(r.atasan_rhk_id) ? r.atasan_rhk_id : null, i,
      ]);
      await bulkInsert('iki_rhk', [
        'dokumen_id', 'no_urut', 'rhk_intervensi', 'rhk', 'aspek_a', 'aspek_b', 'aspek_c',
        'indikator', 'target_tahunan', 'formulasi', 'ekspektasi', 'renaksi_id', 'atasan_rhk_id', 'urutan',
      ], rhkRows, conn);

      const inserted = await tx`
        SELECT id, urutan FROM iki_rhk WHERE dokumen_id = ${id} ORDER BY urutan ASC
      ` as unknown as { id: number; urutan: number }[];
      const idByUrutan = new Map(inserted.map(r => [r.urutan, r.id]));

      const twRows: unknown[][] = [];
      input.rhk.forEach((r, i) => {
        const rhkId = idByUrutan.get(i);
        if (!rhkId) throw new Error('Gagal memetakan baris RHK tersimpan.');
        for (const t of r.triwulan) {
          twRows.push([rhkId, t.triwulan, t.target_tw, t.uraian ?? null, t.target_aksi]);
        }
      });
      if (twRows.length) {
        await bulkInsert('iki_rhk_triwulan',
          ['rhk_id', 'triwulan', 'target_tw', 'uraian', 'target_aksi'], twRows, conn);
      }
    }
  }).catch((err: unknown) => {
    // Ganti jenis/jabatan bentrok dgn dokumen lain (UNIQUE nip+tahun+jabatan+jenis)
    if ((err as { code?: string }).code === 'ER_DUP_ENTRY') {
      throw new Error('Sudah ada dokumen IKI lain dengan NIP, tahun, jabatan, dan jenis yang sama.');
    }
    throw err;
  });
  return newVersion;
}

export async function deleteDokumen(id: number): Promise<void> {
  // Anti-TOCTOU: guard FINAL di klausa DELETE (pola sama dgn finalizeDokumen)
  const res = await execWrite(sql`DELETE FROM iki_dokumen WHERE id = ${id} AND status <> 'FINAL'`);
  if (res.affectedRows === 0) {
    const exists = await queryOne<{ id: number }>(sql`SELECT id FROM iki_dokumen WHERE id = ${id} LIMIT 1`);
    if (!exists) throw new IkiNotFoundError();
    throw new IkiFinalError();
  }
}

/**
 * Hapus banyak dokumen sekaligus. `allowFinal` (SUPER_ADMIN) menghapus DRAFT+FINAL;
 * kalau false, FINAL dilewati dan dilaporkan. Anak (iki_rhk/triwulan/versi) ikut
 * terhapus via ON DELETE CASCADE. Satu statement DELETE = atomik, tak perlu transaksi.
 */
export async function bulkDeleteDokumen(
  ids: number[],
  allowFinal: boolean,
): Promise<{ deleted: number; skippedFinal: number }> {
  if (ids.length === 0) return { deleted: 0, skippedFinal: 0 };
  if (allowFinal) {
    const res = await execWrite(sql`DELETE FROM iki_dokumen WHERE id IN (${ids})`);
    return { deleted: res.affectedRows, skippedFinal: 0 };
  }
  const finalRows = await queryMany<{ id: number }>(
    sql`SELECT id FROM iki_dokumen WHERE id IN (${ids}) AND status = 'FINAL'`,
  );
  const res = await execWrite(sql`DELETE FROM iki_dokumen WHERE id IN (${ids}) AND status <> 'FINAL'`);
  return { deleted: res.affectedRows, skippedFinal: finalRows.length };
}

export async function finalizeDokumen(id: number, expectedVersion: number, userId: number): Promise<void> {
  const res = await execWrite(sql`
    UPDATE iki_dokumen
    SET status = 'FINAL', version = ${expectedVersion + 1}, updated_by = ${userId}
    WHERE id = ${id} AND version = ${expectedVersion} AND status = 'DRAFT'
  `);
  if (res.affectedRows === 0) {
    const exists = await queryOne<{ id: number }>(sql`SELECT id FROM iki_dokumen WHERE id = ${id} LIMIT 1`);
    if (!exists) throw new IkiNotFoundError();
    throw new IkiVersionConflictError();
  }
}

/** SUPER_ADMIN only (dicek di route): buka kembali dokumen FINAL → DRAFT. */
export async function unfinalizeDokumen(id: number, userId: number): Promise<void> {
  const res = await execWrite(sql`
    UPDATE iki_dokumen
    SET status = 'DRAFT', version = version + 1, updated_by = ${userId}
    WHERE id = ${id} AND status = 'FINAL'
  `);
  if (res.affectedRows === 0) throw new IkiNotFoundError();
}

// ─── Riwayat versi (snapshot JSON, pola ringkas lkjip_versi) ─────────────────

const VERSI_RETENTION = 20;

/**
 * Snapshot isi dokumen ke iki_versi. Dipanggil setelah FINALIZE/UNFINALIZE
 * sukses (terserialisasi oleh CAS di caller). Best-effort: gagal snapshot
 * tidak boleh menggagalkan aksi utamanya — caller membungkus try/catch.
 */
export async function snapshotVersi(
  dokumenId: number,
  pemicu: IkiVersiPemicu,
  userId: number,
): Promise<number> {
  const detail = await getDokumen(dokumenId);
  if (!detail) return 0;

  // L8/CQ-01 — memberi nomor lalu menyisipkannya itu DUA pernyataan, jadi keduanya
  // wajib di dalam satu transaksi dan di bawah satu kunci. Yang dikunci baris
  // DOKUMENNYA, bukan baris versinya: `SELECT … FOR UPDATE` pada baris yang belum ada
  // tidak mengunci apa pun (L69-a), dan dokumen yang belum punya versi justru keadaan
  // paling mungkin untuk dua klik berbarengan. Baris dokumennya pasti ada —
  // `getDokumen` di atas baru saja membacanya.
  //
  // Tanpa ini akibatnya BUKAN dua baris ber-`versi_ke` sama: `uk_iki_versi
  // (dokumen_id, versi_ke)` di skema sudah menolaknya (diperiksa di MySQL, indeksnya
  // memang terpasang). Yang terjadi INSERT kedua melempar ER_DUP_ENTRY, lalu
  // lemparannya ditelan try/catch best-effort di route finalize — jadi sebuah
  // snapshot LENYAP tanpa ada yang tahu, sementara orangnya mengira versinya
  // tersimpan. Jendelanya baru benar-benar terbuka sejak retensi di bawah berhenti
  // selalu melempar (L66).
  let idSnapshot = 0;
  await withTransaction(async ({ tx }) => {
    await tx`SELECT id FROM iki_dokumen WHERE id = ${dokumenId} FOR UPDATE`;
    const mx = await tx`
      SELECT COALESCE(MAX(versi_ke), 0) + 1 AS n FROM iki_versi WHERE dokumen_id = ${dokumenId}
    ` as Array<{ n: number }>;
    const versiKe = Number(mx[0]?.n ?? 1);

    const ins = await tx`
      INSERT INTO iki_versi (dokumen_id, versi_ke, pemicu, snapshot, created_by)
      VALUES (${dokumenId}, ${versiKe}, ${pemicu}, ${JSON.stringify(detail)}, ${userId})
    ` as unknown as Array<{ insertId?: number }>;
    idSnapshot = Number(ins[0]?.insertId ?? 0);

    // L66 — `sqlInt` WAJIB di LIMIT. mysql2 menolak `LIMIT ?` pada prepared statement
    // (ER_WRONG_ARGUMENTS); diuji ke MySQL yang dipakai, bukan diduga. Sampai
    // 2026-09-16 baris ini satu-satunya `LIMIT ${...}` telanjang di seluruh repo, dan
    // akibatnya senyap sempurna: INSERT di atas berhasil, DELETE ini SELALU melempar,
    // dan lemparannya ditelan try/catch best-effort di route finalize. Retensinya
    // tidak pernah jalan sekali pun dan `iki_versi` tumbuh tanpa satu gejala.
    await tx`
      DELETE FROM iki_versi WHERE dokumen_id = ${dokumenId} AND id NOT IN (
        SELECT id FROM (
          SELECT id FROM iki_versi WHERE dokumen_id = ${dokumenId}
          ORDER BY versi_ke DESC LIMIT ${sqlInt(VERSI_RETENTION)}
        ) keep
      )
    `;
  });
  return idSnapshot;
}

/** List riwayat metadata-only (anti-lemot — snapshot JSON tidak ikut). */
export async function listVersi(dokumenId: number): Promise<IkiVersiMeta[]> {
  return queryMany<IkiVersiMeta>(
    sql`SELECT v.id, v.versi_ke, v.pemicu, u.username AS created_by_nama, v.created_at
        FROM iki_versi v
        LEFT JOIN users u ON u.id = v.created_by
        WHERE v.dokumen_id = ${dokumenId}
        ORDER BY v.versi_ke DESC`,
  );
}

/**
 * Pulihkan isi dokumen dari snapshot — hanya DRAFT, replace-all lewat jalur
 * saveDokumen yang sudah ber-CAS (data ikut tervalidasi guard yang sama).
 */
export async function restoreVersi(dokumenId: number, versiId: number, userId: number): Promise<number> {
  const row = await queryOne<{ snapshot: string | object }>(
    sql`SELECT snapshot FROM iki_versi WHERE id = ${versiId} AND dokumen_id = ${dokumenId} LIMIT 1`,
  );
  if (!row) throw new Error('Versi tidak ditemukan.');
  const cur = await queryOne<{ version: number }>(
    sql`SELECT version FROM iki_dokumen WHERE id = ${dokumenId} LIMIT 1`,
  );
  if (!cur) throw new IkiNotFoundError();
  // mysql2 kolom JSON bisa datang sudah ter-parse
  const snap = (typeof row.snapshot === 'string' ? JSON.parse(row.snapshot) : row.snapshot) as IkiDokumenDetail;
  const input: SaveDokumenInput = {
    expected_version: cur.version,
    varian: snap.varian,
    jenis: snap.jenis,
    opd: snap.opd,
    nama: snap.nama,
    nip: snap.nip,
    jabatan: snap.jabatan,
    pangkat: snap.pangkat,
    ikhtisar: snap.ikhtisar,
    nama_atasan: snap.nama_atasan,
    nip_atasan: snap.nip_atasan,
    jabatan_atasan: snap.jabatan_atasan,
    pangkat_atasan: snap.pangkat_atasan,
    kota_ttd: snap.kota_ttd,
    tanggal_ttd: snap.tanggal_ttd,
    atasan_dokumen_id: snap.atasan_dokumen_id,
    // Foto sebelum varian CUSTOM ada tidak punya kolom ini — mereka memang STANDAR/DIREKTUR.
    tabel_custom: snap.varian === 'CUSTOM' ? (snap.tabel_custom as SaveDokumenInput['tabel_custom']) ?? null : null,
    rhk: snap.rhk.map((r) => ({
      no_urut: r.no_urut,
      rhk_intervensi: r.rhk_intervensi,
      rhk: r.rhk,
      aspek_a: r.aspek_a,
      aspek_b: r.aspek_b,
      aspek_c: r.aspek_c,
      indikator: r.indikator,
      target_tahunan: r.target_tahunan,
      formulasi: r.formulasi,
      ekspektasi: r.ekspektasi,
      renaksi_id: r.renaksi_id,
      atasan_rhk_id: r.atasan_rhk_id,
      urutan: r.urutan,
      triwulan: r.triwulan.map((t) => ({
        triwulan: t.triwulan,
        target_tw: t.target_tw,
        uraian: t.uraian,
        target_aksi: t.target_aksi,
      })),
    })),
  };
  return saveDokumen(dokumenId, input, userId);
}

// ─── Templat tabel CUSTOM (docs/konsep/iki/CONCEPT-iki-custom.md §4) ────────────────────
// Dikelola semua pemegang akses IKI (keputusan #2). Dokumen MENYALIN payload saat dibuat, jadi
// mengubah/menghapus templat tidak menyentuh dokumen mana pun — `iki_dokumen.templat_id` cuma jejak.

export type IkiTemplatRow = { id: number; nama: string; ncol: number; nrow: number; updated_at: string };

export class IkiTemplatNamaDipakaiError extends Error {
  constructor(nama: string) { super(`Nama templat "${nama}" sudah dipakai — pilih nama lain.`); }
}

export async function listTemplat(): Promise<IkiTemplatRow[]> {
  return queryMany<IkiTemplatRow>(sql`
    SELECT id, nama, JSON_LENGTH(payload, '$.kolom') AS ncol, JSON_LENGTH(payload, '$.rows') AS nrow,
           DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i') AS updated_at
    FROM iki_templat ORDER BY nama ASC`);
}

const dupNama = (err: unknown) => (err as { code?: string }).code === 'ER_DUP_ENTRY';

export async function buatTemplat(nama: string, payload: unknown, userId: number): Promise<number> {
  try {
    const res = await execWrite(sql`
      INSERT INTO iki_templat (nama, payload, created_by, updated_by)
      VALUES (${nama}, ${JSON.stringify(bacaTabelCustom(payload))}, ${userId}, ${userId})`);
    return res.insertId;
  } catch (err) {
    if (dupNama(err)) throw new IkiTemplatNamaDipakaiError(nama);
    throw err;
  }
}

export async function ubahNamaTemplat(id: number, nama: string, userId: number): Promise<void> {
  try {
    const res = await execWrite(sql`UPDATE iki_templat SET nama = ${nama}, updated_by = ${userId} WHERE id = ${id}`);
    if (res.affectedRows === 0) throw new IkiTemplatTidakAdaError();
  } catch (err) {
    if (dupNama(err)) throw new IkiTemplatNamaDipakaiError(nama);
    throw err;
  }
}

/** Memulangkan nama templat yang dihapus (untuk jejak audit). */
export async function hapusTemplat(id: number): Promise<string> {
  const t = await queryOne<{ nama: string }>(sql`SELECT nama FROM iki_templat WHERE id = ${id} LIMIT 1`);
  if (!t) throw new IkiTemplatTidakAdaError();
  await execWrite(sql`DELETE FROM iki_templat WHERE id = ${id}`);
  return t.nama;
}

// ─── Rekap IKI per unit (butir 21) ───────────────────────────────────────────

export interface BarisRekapIki {
  rhk_id: number;
  dokumen_id: number;
  tahun: string;
  opd: string;
  nama: string;
  nip: string;
  jabatan: string;
  varian: string;
  jenis: string;
  status: string;
  no_urut: number;
  rhk_intervensi: string | null;
  rhk: string;
  aspek_b: string;
  indikator: string;
  target_tahunan: string;
  target_tw: [string, string, string, string];
  renaksi_id: number | null;
}

/**
 * Semua kartu RHK IKI setahun (butir 21) dalam tiga kueri — bukan N panggilan detail.
 * CUSTOM dilewati dan disebut di catatan; batas 1000 baris dengan catatan "persempit".
 */
export async function rekapIki(filter: {
  tahun: string; opd?: string; varian?: string; jenis?: string; status?: string;
}): Promise<{ rows: BarisRekapIki[]; catatan: string[] }> {
  const docs = await queryMany<{
    id: number; tahun: string; opd: string; nama: string; nip: string; jabatan: string; varian: string; jenis: string; status: string;
  }>(sql`
    SELECT id, tahun, opd, nama, nip, jabatan, varian, jenis, status
    FROM iki_dokumen
    WHERE tahun = ${filter.tahun}
      ${filter.opd ? sql`AND opd LIKE ${'%' + filter.opd + '%'}` : sql``}
      ${filter.varian ? sql`AND varian = ${filter.varian}` : sql``}
      ${filter.jenis ? sql`AND jenis = ${filter.jenis}` : sql``}
      ${filter.status ? sql`AND status = ${filter.status}` : sql``}
    ORDER BY varian = 'DIREKTUR' DESC, jabatan ASC, jenis ASC, nama ASC, id ASC
  `);
  const catatan: string[] = [];
  const custom = docs.filter(d => d.varian === 'CUSTOM').length;
  if (custom > 0) catatan.push(`${custom} dokumen CUSTOM dilewati — tabel bebas tidak punya baris RHK yang seragam.`);
  const sah = docs.filter(d => d.varian !== 'CUSTOM');
  if (!sah.length) {
    if (docs.length === 0) catatan.push('Tidak ada dokumen IKI yang cocok dengan saringan ini.');
    return { rows: [], catatan };
  }
  const ids = sah.map(d => Number(d.id));
  const rhk = await queryMany<{
    id: number; dokumen_id: number; no_urut: number; rhk_intervensi: string | null; rhk: string;
    aspek_b: string; indikator: string; target_tahunan: string; renaksi_id: number | null;
  }>(sql`
    SELECT id, dokumen_id, no_urut, rhk_intervensi, rhk, aspek_b, indikator, target_tahunan, renaksi_id
    FROM iki_rhk WHERE dokumen_id IN (${ids})
    ORDER BY dokumen_id ASC, no_urut ASC, urutan ASC, id ASC
  `);
  const twRows = rhk.length
    ? await queryMany<{ rhk_id: number; triwulan: number; target_tw: string }>(sql`
        SELECT t.rhk_id, t.triwulan, t.target_tw
        FROM iki_rhk_triwulan t JOIN iki_rhk r ON r.id = t.rhk_id
        WHERE r.dokumen_id IN (${ids})
      `)
    : [];
  const twPer = new Map<number, Map<number, string>>();
  for (const t of twRows) {
    const m = twPer.get(Number(t.rhk_id)) ?? new Map<number, string>();
    m.set(Number(t.triwulan), t.target_tw);
    twPer.set(Number(t.rhk_id), m);
  }
  const urutDok = new Map(sah.map((d, i) => [Number(d.id), i]));
  const dokPer = new Map(sah.map(d => [Number(d.id), d]));
  const semua: BarisRekapIki[] = [...rhk]
    .sort((a, b) => (urutDok.get(Number(a.dokumen_id)) ?? 0) - (urutDok.get(Number(b.dokumen_id)) ?? 0)
      || Number(a.no_urut) - Number(b.no_urut) || Number(a.id) - Number(b.id))
    .map(r => {
      const d = dokPer.get(Number(r.dokumen_id))!;
      const tw = twPer.get(Number(r.id));
      return {
        rhk_id: Number(r.id), dokumen_id: Number(r.dokumen_id), tahun: d.tahun, opd: d.opd,
        nama: d.nama, nip: d.nip, jabatan: d.jabatan, varian: d.varian, jenis: d.jenis, status: d.status,
        no_urut: Number(r.no_urut), rhk_intervensi: r.rhk_intervensi, rhk: r.rhk, aspek_b: r.aspek_b,
        indikator: r.indikator, target_tahunan: r.target_tahunan,
        target_tw: [1, 2, 3, 4].map(q => tw?.get(q) ?? '') as [string, string, string, string],
        renaksi_id: r.renaksi_id == null ? null : Number(r.renaksi_id),
      };
    });
  if (semua.length > 1000) {
    catatan.push(`Hanya 1000 baris pertama yang ditampilkan (total ${semua.length}) — persempit OPD/varian/jenis.`);
    return { rows: semua.slice(0, 1000), catatan };
  }
  return { rows: semua, catatan };
}
