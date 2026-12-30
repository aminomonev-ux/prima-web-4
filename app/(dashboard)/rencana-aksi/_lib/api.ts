import type { RaLevel, RaRow, RaJenis } from './types';
import type { JenisPerubahan, PemakaiNama, PemakaiId } from '@/lib/renaksi/pemakai';
import type { RincianPagu } from '@/lib/renaksi/pagu';
import type { BandingPaguSub } from '@/lib/kinerja/pagu-renaksi';
import type { BarisRab, JenisRab } from '@/lib/renaksi/rab';
import type { DirekturRab, DokumenRab } from '@/lib/data/renaksi-rab';
import type { HasilBerkasRab } from '@/lib/renaksi/rab-baca-berkas';
import type { AcuanHarga } from '@/lib/renaksi/rab-saran';

export type AgregatSubRko = BandingPaguSub;

export class VersionConflictError extends Error {
  constructor(message: string) { super(message); this.name = 'VersionConflictError'; }
}

export type PenunjukTautan = { level: RaLevel; nama: string; indikator: string };

/** Hapus ditolak karena baris lain menjadikan indikator ini induknya — layar menawarkan "Lepas tautan & hapus". */
export class TautanAnakError extends Error {
  constructor(message: string, public readonly jumlah: number, public readonly penunjuk: PenunjukTautan[]) {
    super(message); this.name = 'TautanAnakError';
  }
}

/** RKO E-Anggaran melampaui pagu sesudah simpanan ini — layar menawarkan "teruskan dengan alasan". */
export class PaguRenaksiError extends Error {
  constructor(message: string, public readonly jawaban: unknown) { super(message); this.name = 'PaguRenaksiError'; }
}

async function jsonOrThrow<T>(r: Response): Promise<T> {
  let body: { ok?: boolean; error?: string; code?: string; [k: string]: unknown } = {};
  try { body = await r.json(); } catch {/* ignore */}
  if (!r.ok || body.ok === false) {
    if (body.code === 'PAGU_RENAKSI_TERLAMPAUI') throw new PaguRenaksiError(body.error || 'Melampaui pagu Rencana Aksi.', body);
    if (r.status === 409 && body.code === 'VERSION_CONFLICT') {
      throw new VersionConflictError(body.error || 'Data sudah diubah pengguna lain.');
    }
    if (body.code === 'MASIH_DITUNJUK') {
      throw new TautanAnakError(body.error || 'Indikator masih ditunjuk baris lain.',
        Number(body.jumlah ?? 0), Array.isArray(body.penunjuk) ? body.penunjuk as PenunjukTautan[] : []);
    }
    throw new Error(body.error || `HTTP ${r.status}`);
  }
  return body as unknown as T;
}

export async function apiList(tahun: number, level: RaLevel, signal?: AbortSignal): Promise<RaRow[]> {
  const r = await fetch(`/api/rencana-aksi?tahun=${tahun}&level=${level}`, { cache: 'no-store', signal });
  const body = await jsonOrThrow<{ ok: true; data: RaRow[] }>(r);
  return body.data;
}

/** Fetch SEMUA level (4 level) untuk export gabungan / preview Cetak. Promise.all paralel. */
export async function apiListAll(tahun: number, signal?: AbortSignal): Promise<RaRow[]> {
  const levels: RaLevel[] = ['tujuan', 'sasaran', 'program', 'kegiatan', 'sub-kegiatan'];
  const results = await Promise.all(levels.map(lvl => apiList(tahun, lvl, signal)));
  return results.flat();
}

export interface UpsertPayload {
  id?: number | null;
  tahun: number;
  level: RaLevel;
  kode?: string | null;
  sasaran?: string | null;
  tujuan?: string | null;
  outcome_program?: string | null;
  outcome_kegiatan?: string | null;
  outcome_sub_kegiatan?: string | null;
  program: string;
  kegiatan?: string | null;
  sub_kegiatan?: string | null;
  indikator: string;
  jenis: RaJenis;
  satuan: string;
  target_rpjmd: number;
  target_tahunan: number;
  q1_target: number; q2_target: number; q3_target: number; q4_target: number;
  /** Rincian pagu per sumber dana (sub kegiatan). Tidak dikirim = pagu tidak disentuh. */
  pagu_rincian?: RincianPagu[];
  /** Meneruskan simpanan yang membuat RKO melampaui pagu (sesudah dialog alasan). */
  alasan_pagu_renaksi?: string | null;
  bulan_target?: (number | null)[] | null;
  /** Tautan ke baris indikator induk. null/kosong = belum diisi (data lama & impor). */
  induk_indikator_id?: number | null;
  /** Tag PJ (master global renaksi_pj). null = tanpa tag; absen = jangan sentuh. */
  pj_id?: number | null;
  // L51: wajib diisi saat edit by id — server CAS versi baris.
  expected_version?: number | null;
}

/** `dipakai` terisi bila simpanan ini mengganti nama / memindah induk entitas (renaksi-terhubung Tahap F/H). */
export async function apiUpsert(p: UpsertPayload): Promise<{ id: number; dipakai: PemakaiNama[]; perubahan: JenisPerubahan | null }> {
  const r = await fetch('/api/rencana-aksi', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(p),
  });
  const body = await jsonOrThrow<{ ok: true; id: number; dipakai?: PemakaiNama[]; perubahan?: JenisPerubahan | null }>(r);
  return { id: body.id, dipakai: body.dipakai ?? [], perubahan: body.perubahan ?? null };
}

export interface StatusPaguPerubahan { aktif: boolean; dimulai_pada: string | null }

export async function apiPaguPerubahan(tahun: number, signal?: AbortSignal): Promise<StatusPaguPerubahan> {
  const r = await fetch(`/api/rencana-aksi/pagu-perubahan?tahun=${tahun}`, { cache: 'no-store', signal });
  const b = await jsonOrThrow<{ ok: true } & StatusPaguPerubahan>(r);
  return { aktif: b.aktif, dimulai_pada: b.dimulai_pada };
}

/**
 * Agregat RKO E-Anggaran per sub kegiatan — "Terpakai di RKO". `berlaku` = versi terbaru tiap tab,
 * `murni` = versi murni tiap tab, `ketat` = tab yang sudah perubahan saja
 * (docs/konsep/renaksi/CONCEPT-renaksi-rko-murni-perubahan.md).
 */
export interface PaguRkoTahun {
  berlaku: AgregatSubRko[];
  murni: AgregatSubRko[];
  ketat: AgregatSubRko[];
  renaksiPerubahan: boolean;
  tabPerubahan: string[];
}

export const PAGU_RKO_KOSONG: PaguRkoTahun = { berlaku: [], murni: [], ketat: [], renaksiPerubahan: false, tabPerubahan: [] };

export async function apiPaguRko(tahun: number, signal?: AbortSignal): Promise<PaguRkoTahun> {
  const r = await fetch(`/api/rencana-aksi/pagu-rko?tahun=${tahun}`, { cache: 'no-store', signal });
  const b = await jsonOrThrow<{
    ok: true; sub: AgregatSubRko[]; murni?: AgregatSubRko[]; ketat?: AgregatSubRko[];
    renaksi_perubahan?: boolean; tab_perubahan?: string[];
  }>(r);
  return {
    berlaku: b.sub, murni: b.murni ?? b.sub, ketat: b.ketat ?? [],
    renaksiPerubahan: !!b.renaksi_perubahan, tabPerubahan: b.tab_perubahan ?? [],
  };
}

export async function apiUbahPaguPerubahan(tahun: number, aksi: 'mulai' | 'batal'): Promise<StatusPaguPerubahan> {
  const r = await fetch('/api/rencana-aksi/pagu-perubahan', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tahun, aksi }),
  });
  const b = await jsonOrThrow<{ ok: true } & StatusPaguPerubahan>(r);
  return { aktif: b.aktif, dimulai_pada: b.dimulai_pada };
}

/** `lepasTautan`: baris yang menjadikan indikator ini induknya dilepas tautannya di transaksi yang sama. */
export async function apiDelete(id: number, lepasTautan = false, alasanPagu: string | null = null): Promise<{ lepas: number; dipakaiId: PemakaiId | null }> {
  // Alasan lewat badan, bukan alamat (alamat masuk log server).
  const r = await fetch(`/api/rencana-aksi?id=${id}${lepasTautan ? '&lepas_tautan=1' : ''}`, {
    method: 'DELETE',
    ...(alasanPagu ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ alasan_pagu_renaksi: alasanPagu }) } : {}),
  });
  const body = await jsonOrThrow<{ ok: true; lepas?: number; dipakaiId?: PemakaiId | null }>(r);
  return { lepas: body.lepas ?? 0, dipakaiId: body.dipakaiId ?? null };
}

export async function apiUpdateQuarter(id: number, quarter: 1 | 2 | 3 | 4, target: number, realisasi: number | null, expected_version: number): Promise<void> {
  const r = await fetch('/api/rencana-aksi', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'quarter', payload: { id, quarter, target, realisasi, expected_version } }),
  });
  await jsonOrThrow(r);
}

export async function apiUpdateBulanRealisasi(id: number, bulan_realisasi: (number | null)[], expected_version: number): Promise<void> {
  const r = await fetch('/api/rencana-aksi', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'bulan-realisasi', payload: { id, bulan_realisasi, expected_version } }),
  });
  await jsonOrThrow(r);
}

export async function apiUpdateTargets(id: number, target_rpjmd: number, target_tahunan: number, expected_version: number): Promise<void> {
  const r = await fetch('/api/rencana-aksi', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'targets', payload: { id, target_rpjmd, target_tahunan, expected_version } }),
  });
  await jsonOrThrow(r);
}

export async function apiUpdateJenis(id: number, jenis: RaJenis, expected_version: number): Promise<void> {
  const r = await fetch('/api/rencana-aksi', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'jenis', payload: { id, jenis, expected_version } }),
  });
  await jsonOrThrow(r);
}

export interface BulanBulkItem { id: number; bulan_realisasi: (number | null)[]; expected_version: number }
export interface BulanBulkResult { saved: number; failed: { id: number; error: string }[] }

export async function apiUpdateBulanBulk(items: BulanBulkItem[]): Promise<BulanBulkResult> {
  const r = await fetch('/api/rencana-aksi', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'bulan-bulk', payload: { items } }),
  });
  const body = await jsonOrThrow<{ ok: true; saved: number; failed: { id: number; error: string }[] }>(r);
  return { saved: body.saved, failed: body.failed };
}

export async function apiDuplikasiTahun(dariTahun: number, keTahun: number, ikutRab = false): Promise<{ inserted: number; rab: { dokumen: number; baris: number; dilewati: number } | null; catatan: string | null }> {
  const r = await fetch('/api/rencana-aksi/duplikasi', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dari_tahun: dariTahun, ke_tahun: keTahun, ...(ikutRab ? { ikut_rab: true } : {}) }),
  });
  const body = await jsonOrThrow<{ ok: true; inserted: number; rab?: { dokumen: number; baris: number; dilewati: number } | null; catatan?: string }>(r);
  return { inserted: body.inserted, rab: body.rab ?? null, catatan: body.catatan ?? null };
}

export async function apiGetLock(tahun: number): Promise<number> {
  const r = await fetch(`/api/rencana-aksi/lock?tahun=${tahun}`, { cache: 'no-store' });
  const body = await jsonOrThrow<{ ok: true; bulan: number }>(r);
  return body.bulan;
}

export async function apiSetLock(tahun: number, bulan: number): Promise<void> {
  const r = await fetch('/api/rencana-aksi/lock', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tahun, bulan }),
  });
  await jsonOrThrow(r);
}

// ─── RAB sub kegiatan (docs/konsep/renaksi/CONCEPT-renaksi-rab.md) ───────────

/** Galat RAB yang layarnya punya jawaban sendiri (bentrok versi, baris berkurang banyak). */
export class RabApiError extends Error {
  constructor(message: string, public readonly kode: string, public readonly data: Record<string, unknown>, public readonly status = 0) {
    super(message); this.name = 'RabApiError';
  }
}

async function rabJson<T>(r: Response): Promise<T> {
  let body: { ok?: boolean; error?: string; code?: string; [k: string]: unknown } = {};
  try { body = await r.json(); } catch {/* dijawab di bawah */}
  if (!r.ok || body.ok === false) throw new RabApiError(body.error || `HTTP ${r.status}`, body.code ?? '', body, r.status);
  return body as unknown as T;
}

export async function apiRabDaftar(tahun: number, signal?: AbortSignal): Promise<DokumenRab[]> {
  const r = await fetch(`/api/rencana-aksi/rab?tahun=${tahun}`, { cache: 'no-store', signal });
  return (await rabJson<{ data: DokumenRab[] }>(r)).data;
}

export async function apiRabBaca(tahun: number, id: number, signal?: AbortSignal): Promise<{ dokumen: DokumenRab; baris: BarisRab[] }> {
  const r = await fetch(`/api/rencana-aksi/rab?tahun=${tahun}&id=${id}`, { cache: 'no-store', signal });
  return rabJson<{ dokumen: DokumenRab; baris: BarisRab[] }>(r);
}

/** Semua dokumen setahun + barisnya — bahan Rekap RAB. */
export async function apiRabSemua(tahun: number): Promise<{ dokumen: DokumenRab[]; baris: Record<string, BarisRab[]> }> {
  const r = await fetch(`/api/rencana-aksi/rab?tahun=${tahun}&semua=1`, { cache: 'no-store' });
  return rabJson<{ dokumen: DokumenRab[]; baris: Record<string, BarisRab[]> }>(r);
}

/** Direktur tahun itu dari Master Pejabat PK; null = belum diisi. */
export async function apiRabDirektur(tahun: number): Promise<DirekturRab | null> {
  const r = await fetch(`/api/rencana-aksi/rab?tahun=${tahun}&direktur=1`, { cache: 'no-store' });
  return (await rabJson<{ direktur: DirekturRab | null }>(r)).direktur;
}

/** Uraian · satuan · harga terakhir dari dokumen RAB lain (tahun ini & tahun lalu). */
export async function apiRabAcuan(tahun: number, kecualiId: number, signal?: AbortSignal): Promise<AcuanHarga[]> {
  const r = await fetch(`/api/rencana-aksi/rab?tahun=${tahun}&acuan=${kecualiId}`, { cache: 'no-store', signal });
  return (await rabJson<{ acuan: AcuanHarga[] }>(r)).acuan;
}

/** Dari kode yang ditanyakan, mana yang tidak ada di Master Akun. */
export async function apiRabKodeAsing(kode: string[]): Promise<string[]> {
  if (!kode.length) return [];
  const r = await fetch(`/api/rencana-aksi/rab?${kode.map(k => `kode=${encodeURIComponent(k)}`).join('&')}`, { cache: 'no-store' });
  return (await rabJson<{ asing: string[] }>(r)).asing;
}

export interface BuatRabPayload {
  tahun: number; program: string; kegiatan: string; sub_kegiatan: string;
  jenis: JenisRab; judul: string; sumber: string; pagu: number | null;
}

export async function apiRabBuat(p: BuatRabPayload): Promise<number> {
  const r = await fetch('/api/rencana-aksi/rab', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) });
  return (await rabJson<{ id: number }>(r)).id;
}

export interface SimpanRabPayload {
  id: number; tahun: number; expected_version: number;
  judul: string; sumber: string; pagu: number | null; catatan: string | null;
  baris: BarisRab[]; force?: boolean;
}

export async function apiRabSimpan(p: SimpanRabPayload): Promise<{ berubah: boolean; version: number; total: number }> {
  const r = await fetch('/api/rencana-aksi/rab', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) });
  return rabJson<{ berubah: boolean; version: number; total: number }>(r);
}

export async function apiRabHapus(tahun: number, id: number, expected_version: number): Promise<void> {
  const r = await fetch('/api/rencana-aksi/rab', {
    method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tahun, id, expected_version }),
  });
  await rabJson(r);
}

export async function apiRabFinal(tahun: number, id: number, expected_version: number): Promise<number> {
  const r = await fetch('/api/rencana-aksi/rab/final', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tahun, id, expected_version }),
  });
  return (await rabJson<{ version: number }>(r)).version;
}

export async function apiRabBuka(tahun: number, id: number, expected_version: number, alasan: string): Promise<number> {
  const r = await fetch('/api/rencana-aksi/rab/final', {
    method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tahun, id, expected_version, alasan }),
  });
  return (await rabJson<{ version: number }>(r)).version;
}

export type HasilImporRab = HasilBerkasRab & { nama: string };

/** Membaca berkas di server dan memulangkan isinya; tidak menyimpan apa pun. */
export async function apiRabImpor(file: File): Promise<HasilImporRab> {
  const fd = new FormData();
  fd.append('file', file);
  const r = await fetch('/api/rencana-aksi/rab/impor', { method: 'POST', body: fd });
  return rabJson<HasilImporRab>(r);
}

export async function apiRabSaranRekening(cari: string, signal?: AbortSignal): Promise<{ kode: string; uraian: string }[]> {
  const r = await fetch(`/api/rencana-aksi/rab?rekening=${encodeURIComponent(cari)}`, { cache: 'no-store', signal });
  return (await rabJson<{ saran: { kode: string; uraian: string }[] }>(r)).saran;
}

// T4: kode 4-digit acaknya diperiksa di browser dan berhenti di sana — dulu ikut
// dikirim BESERTA kunci jawabannya, jadi server cuma membandingkan dua nilai dari
// pengirim yang sama. Yang naik ke server sekarang konstanta yang dikenali skema.
// ─── Tautan Induk (Tahap 1 rollup indikator) ─────────────────────────────────

export async function apiTautanInduk(tahun: number, signal?: AbortSignal): Promise<import('@/lib/renaksi/tautan-induk').BarisTautanInduk[]> {
  const r = await fetch(`/api/rencana-aksi/tautan-induk?tahun=${tahun}`, { cache: 'no-store', signal });
  const body = await jsonOrThrow<{ ok: true; rows: import('@/lib/renaksi/tautan-induk').BarisTautanInduk[] }>(r);
  return body.rows;
}

export async function apiSimpanTautanInduk(
  tahun: number, items: { id: number; induk_indikator_id: number | null }[],
): Promise<{ diubah: number; dilewati: number }> {
  const r = await fetch('/api/rencana-aksi/tautan-induk', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tahun, items }),
  });
  const body = await jsonOrThrow<{ ok: true; diubah: number; dilewati: number }>(r);
  return { diubah: body.diubah, dilewati: body.dilewati };
}

export async function apiResetRealisasi(id: number): Promise<void> {
  const r = await fetch('/api/rencana-aksi', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'reset-realisasi',
      payload: { id, confirm: 'RESET_REALISASI' },
    }),
  });
  await jsonOrThrow(r);
}
