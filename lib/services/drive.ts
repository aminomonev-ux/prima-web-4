// ═══ PRIMA — Google Drive: SATU-SATUNYA pembuat klien Drive di app/ & lib/ ═══
// Konsep: docs/konsep/sistem/CONCEPT-drive-terpusat.md §6.1. Satu pengecualian yang disengaja:
// `scripts/backup-db.js` (CommonJS, jalan di luar Next) punya klien sendiri.
import { google } from 'googleapis';
import { PassThrough } from 'stream';

/** Panggilan Drive tanpa batas waktu bisa menggantung selamanya (googleapis tidak membatasi). */
export const BATAS_WAKTU_DRIVE_MS = 30_000;

function buatAuthDrive(clientId: string, clientSecret: string, refreshToken: string) {
  const oauth2 = new google.auth.OAuth2(clientId, clientSecret, 'https://developers.google.com/oauthplayground');
  oauth2.setCredentials({ refresh_token: refreshToken });
  return oauth2;
}
let authDrive: ReturnType<typeof buatAuthDrive> | null = null;
let kunciAuthDrive = '';

/**
 * Build Drive v3 client dari env OAuth. Throw kalau env belum lengkap.
 * Objek OAuth diingat satu proses supaya access token dipakai ulang sampai kedaluwarsa — dulu tiap panggilan
 * membuat objek baru sehingga tiap operasi meminta token baru ke oauth2.googleapis.com (sumber galat
 * "request to https://oauth2.googleapis.com/token failed" saat jaringan sedang goyah).
 */
export function getDriveClient() {
  const clientId     = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim()     ?? '';
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() ?? '';
  const refreshToken = process.env.GOOGLE_OAUTH_REFRESH_TOKEN?.trim() ?? '';
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error('Konfigurasi Google Drive belum lengkap di .env.local (CLIENT_ID / CLIENT_SECRET / REFRESH_TOKEN).');
  }
  const kunci = `${clientId}|${clientSecret}|${refreshToken}`;
  if (!authDrive || kunciAuthDrive !== kunci) {
    authDrive = buatAuthDrive(clientId, clientSecret, refreshToken);
    kunciAuthDrive = kunci;
  }
  return google.drive({ version: 'v3', auth: authDrive });
}

/**
 * Kode HTTP dari galat Google API (GaxiosError), atau null. Jangan mencocokkan pesannya:
 * berkas yang tidak ada berbunyi "File not found: <id>.", alasan `notFound` hanya ada di
 * `errors[]` — pencocokan `/notFound|404/` atas pesan dulu membuatnya jadi 500.
 */
export function kodeGalatDrive(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const e = err as { status?: unknown; code?: unknown; response?: { status?: unknown } };
  for (const v of [e.response?.status, e.status, e.code]) {
    const n = Number(v);
    if (Number.isInteger(n) && n >= 400 && n < 600) return n;
  }
  return null;
}

export type JenisGalatDrive = 'quota' | 'permission' | 'notfound' | 'token' | 'jaringan' | 'lain';

function alasanGalat(err: unknown): string[] {
  const e = err as { errors?: { reason?: unknown }[]; response?: { data?: { error?: unknown; error_description?: unknown } } };
  const dariErrors = (Array.isArray(e?.errors) ? e.errors : []).map((x) => String(x?.reason ?? ''));
  const data = e?.response?.data;
  return [...dariErrors, String(data?.error ?? '')].filter(Boolean);
}

/**
 * Golongan galat untuk kalimat operator. `kodeGalatDrive` tetap memulangkan kode HTTP
 * (dipakai pembanding 404 di route unduh) — fungsi ini di atasnya, bukan penggantinya.
 */
export function jenisGalatDrive(err: unknown): JenisGalatDrive {
  const alasan = alasanGalat(err);
  if (alasan.includes('invalid_grant') || alasan.includes('unauthorized_client')) return 'token';
  const kode = kodeGalatDrive(err);
  if (kode === 401) return 'token';
  if (kode === 403) return alasan.includes('storageQuotaExceeded') || alasan.includes('quotaExceeded') ? 'quota' : 'permission';
  if (kode === 404) return 'notfound';
  if (kode === null && kodeJaringan(err)) return 'jaringan';
  return 'lain';
}

/** Kode jaringan bisa bersarang di `cause` atau `errors[]` (AggregateError IPv4+IPv6 dari fetch). */
const POLA_KODE_JARINGAN = /^(ENOTFOUND|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ECONNABORTED|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|UND_ERR_SOCKET)$/;
function kodeJaringan(err: unknown, kedalaman = 0): string | null {
  if (!err || typeof err !== 'object' || kedalaman > 3) return null;
  const e = err as { code?: unknown; cause?: unknown; errors?: unknown };
  if (typeof e.code === 'string' && POLA_KODE_JARINGAN.test(e.code)) return e.code;
  if (Array.isArray(e.errors)) {
    for (const x of e.errors) { const k = kodeJaringan(x, kedalaman + 1); if (k) return k; }
  }
  if (e.cause) return kodeJaringan(e.cause, kedalaman + 1);
  return null;
}

/** Penanda isi & revisi berkas biner (xlsx) — dasar deteksi "diubah di luar PRIMA" (CONCEPT-bba-drive-balik §3). */
export type JejakIsiDrive = { md5: string | null; revisi: string | null; diubahPada: string | null };
const jejakIsi = (d: { md5Checksum?: string | null; headRevisionId?: string | null; modifiedTime?: string | null }): JejakIsiDrive =>
  ({ md5: d.md5Checksum ?? null, revisi: d.headRevisionId ?? null, diubahPada: d.modifiedTime ?? null });

/** Upload buffer ke folder Drive. `size` dari Drive (null bila tak dilaporkan). */
export async function uploadBufferToDrive(opts: {
  buffer: Buffer; name: string; mimeType: string; folderId: string;
}): Promise<{ fileId: string; name: string; size: number | null } & JejakIsiDrive> {
  const drive = getDriveClient();
  const stream = new PassThrough();
  stream.end(opts.buffer);
  const res = await drive.files.create({
    requestBody: { name: opts.name, parents: [opts.folderId] },
    media:       { mimeType: opts.mimeType, body: stream },
    fields:      'id,name,size,md5Checksum,headRevisionId,modifiedTime',
  }, { timeout: BATAS_WAKTU_DRIVE_MS });
  const size = res.data.size == null ? null : Number(res.data.size);
  return { fileId: res.data.id ?? '', name: res.data.name ?? opts.name, size: Number.isFinite(size) ? size : null, ...jejakIsi(res.data) };
}

/**
 * Timpa ISI berkas yang sudah ada (laporan yang diperbarui berkala, CONCEPT-bba-revamp-alur §5B.2) — folder tetap
 * berisi satu berkas per jenis; Drive menyimpan riwayat revisinya sendiri ("Kelola versi").
 */
export async function perbaruiBerkasDrive(opts: { fileId: string; buffer: Buffer; mimeType: string }): Promise<{ fileId: string; size: number | null; trashed: boolean; parents: string[] | null } & JejakIsiDrive> {
  const stream = new PassThrough();
  stream.end(opts.buffer);
  const res = await getDriveClient().files.update({ fileId: opts.fileId, media: { mimeType: opts.mimeType, body: stream }, fields: 'id,size,trashed,parents,md5Checksum,headRevisionId,modifiedTime' }, { timeout: BATAS_WAKTU_DRIVE_MS });
  const size = res.data.size == null ? null : Number(res.data.size);
  return { fileId: res.data.id ?? opts.fileId, size: Number.isFinite(size) ? size : null, trashed: res.data.trashed === true, parents: res.data.parents ?? null, ...jejakIsi(res.data) };
}

/** Metadata tanpa isi: satu panggilan murah tiap putaran cron. 404 dilempar apa adanya (pemanggil memakai `kodeGalatDrive`). */
export async function metadataBerkasDrive(fileId: string): Promise<JejakIsiDrive & { trashed: boolean; oleh: string | null; olehKami: boolean | null }> {
  const r = await getDriveClient().files.get({ fileId, fields: 'md5Checksum,headRevisionId,modifiedTime,trashed,lastModifyingUser(displayName,me)' }, { timeout: BATAS_WAKTU_DRIVE_MS });
  return { ...jejakIsi(r.data), trashed: r.data.trashed === true, oleh: r.data.lastModifyingUser?.displayName ?? null, olehKami: r.data.lastModifyingUser?.me ?? null };
}

export type RevisiDrive = { id: string; md5: string | null; diubahPada: string | null; oleh: string | null; olehKami: boolean | null };

/** Riwayat revisi berkas biner, lama → baru. */
export async function daftarRevisiDrive(fileId: string): Promise<RevisiDrive[]> {
  const hasil: RevisiDrive[] = [];
  let pageToken: string | undefined;
  do {
    const r = await getDriveClient().revisions.list({ fileId, pageSize: 200, pageToken, fields: 'nextPageToken,revisions(id,md5Checksum,modifiedTime,lastModifyingUser(displayName,me))' }, { timeout: BATAS_WAKTU_DRIVE_MS });
    for (const v of r.data.revisions ?? []) {
      if (v.id) hasil.push({ id: v.id, md5: v.md5Checksum ?? null, diubahPada: v.modifiedTime ?? null, oleh: v.lastModifyingUser?.displayName ?? null, olehKami: v.lastModifyingUser?.me ?? null });
    }
    pageToken = r.data.nextPageToken ?? undefined;
  } while (pageToken);
  return hasil;
}

/** Isi satu revisi (bukan "versi terbaru apa pun") — pratinjau & terapkan membaca revisi yang SAMA. `null` = kepala berkas. */
export async function unduhRevisiDrive(fileId: string, revisi: string | null): Promise<Buffer> {
  const d = getDriveClient();
  const r = revisi
    ? await d.revisions.get({ fileId, revisionId: revisi, alt: 'media' }, { responseType: 'arraybuffer', timeout: BATAS_WAKTU_DRIVE_MS })
    : await d.files.get({ fileId, alt: 'media' }, { responseType: 'arraybuffer', timeout: BATAS_WAKTU_DRIVE_MS });
  return Buffer.from(r.data as ArrayBuffer);
}

/** Akun & kuota token yang terpasang. `batas` null = tanpa batas (Workspace). */
export async function infoKuota(): Promise<{ email: string | null; terpakai: number | null; batas: number | null }> {
  const r = await getDriveClient().about.get({ fields: 'user(emailAddress),storageQuota(limit,usage)' }, { timeout: BATAS_WAKTU_DRIVE_MS });
  const angka = (v: unknown) => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);
  return { email: r.data.user?.emailAddress ?? null, terpakai: angka(r.data.storageQuota?.usage), batas: angka(r.data.storageQuota?.limit) };
}

const MIME_FOLDER = 'application/vnd.google-apps.folder';

/** Nama di dalam kueri Drive: kutip tunggal & garis miring terbalik wajib di-escape. */
export function kutipKueriDrive(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/**
 * Folder bernama `nama` di dalam `induk` — dicari dulu, dibuat bila tidak ada. Lebih dari
 * satu (dibuat dua proses bersamaan, atau salah operator) → yang TERTUA, supaya semua
 * pemanggil berikutnya sepakat pada folder yang sama.
 *
 * Token `drive.file` hanya melihat folder buatan aplikasi ini sendiri: subfolder buatan
 * tangan dengan nama sama tidak ditemukan dan folder kedua dibuat (konsep §7.3).
 */
export async function cariAtauBuatFolder(induk: string, nama: string): Promise<{ id: string; dibuat: boolean }> {
  const drive = getDriveClient();
  const ada = await drive.files.list({
    q: `'${kutipKueriDrive(induk)}' in parents and mimeType = '${MIME_FOLDER}' and name = '${kutipKueriDrive(nama)}' and trashed = false`,
    orderBy: 'createdTime',
    pageSize: 10,
    fields: 'files(id,name)',
  }, { timeout: BATAS_WAKTU_DRIVE_MS });
  const pertama = ada.data.files?.[0]?.id;
  if (pertama) {
    if ((ada.data.files?.length ?? 0) > 1) console.warn(`[drive] folder "${nama}" kembar di induk ${induk} — dipakai yang tertua (${pertama}).`);
    return { id: pertama, dibuat: false };
  }
  const baru = await drive.files.create({
    requestBody: { name: nama, mimeType: MIME_FOLDER, parents: [induk] },
    fields: 'id',
  }, { timeout: BATAS_WAKTU_DRIVE_MS });
  if (!baru.data.id) throw new Error(`Drive tidak mengembalikan id folder "${nama}".`);
  return { id: baru.data.id, dibuat: true };
}

// ─── Arsip lampiran per folder catatan (CONCEPT-bba-penawaran-master §5) ─────
// Hanya dipanggil cron "rapikan arsip" (lib/data/arsip-folder.ts). Tidak pernah menghapus berkas.

/** Folder BARU (tanpa mencari nama): folder arsip diingat lewat kunci catatan — nama sama milik catatan lain bukan foldernya. */
/**
 * Berkas (bukan folder) bernama persis `nama` di `folderId`, terbaru dulu. Dipakai laporan modul untuk mengambil
 * kembali berkas yang sempat terunggah tapi tak tercatat (konsep laporan modul §14, butir berkas yatim).
 */
export async function cariBerkasDiFolder(folderId: string, nama: string): Promise<string[]> {
  const r = await getDriveClient().files.list({
    q: `'${kutipKueriDrive(folderId)}' in parents and mimeType != '${MIME_FOLDER}' and name = '${kutipKueriDrive(nama)}' and trashed = false`,
    orderBy: 'modifiedTime desc',
    pageSize: 10,
    fields: 'files(id)',
  }, { timeout: BATAS_WAKTU_DRIVE_MS });
  return (r.data.files ?? []).map(f => f.id).filter((x): x is string => !!x);
}

export async function buatFolderDrive(induk: string, nama: string): Promise<string> {
  const r = await getDriveClient().files.create({ requestBody: { name: nama, mimeType: MIME_FOLDER, parents: [induk] }, fields: 'id' }, { timeout: BATAS_WAKTU_DRIVE_MS });
  if (!r.data.id) throw new Error(`Drive tidak mengembalikan id folder "${nama}".`);
  return r.data.id;
}

export async function ubahNamaDrive(fileId: string, nama: string): Promise<void> {
  await getDriveClient().files.update({ fileId, requestBody: { name: nama }, fields: 'id' }, { timeout: BATAS_WAKTU_DRIVE_MS });
}

/** Pindahkan berkas/folder ke `keFolder` (Drive: satu induk per berkas — induk lama dilepas). Sudah di sana = tanpa tulisan. */
export async function pindahkanDrive(fileId: string, keFolder: string): Promise<{ dipindah: boolean }> {
  const drive = getDriveClient();
  const r = await drive.files.get({ fileId, fields: 'parents,trashed' }, { timeout: BATAS_WAKTU_DRIVE_MS });
  const induk = r.data.parents ?? [];
  if (induk.length === 1 && induk[0] === keFolder) return { dipindah: false };
  await drive.files.update({ fileId, addParents: keFolder, removeParents: induk.filter(x => x !== keFolder).join(',') || undefined, fields: 'id' }, { timeout: BATAS_WAKTU_DRIVE_MS });
  return { dipindah: true };
}

/** Pintasan ke `targetId` di `folderId` — catatan kedua yang memakai berkas yang sama (P9). */
export async function buatPintasanDrive(targetId: string, folderId: string, nama: string): Promise<string> {
  const r = await getDriveClient().files.create({
    requestBody: { name: nama, mimeType: 'application/vnd.google-apps.shortcut', parents: [folderId], shortcutDetails: { targetId } }, fields: 'id',
  }, { timeout: BATAS_WAKTU_DRIVE_MS });
  if (!r.data.id) throw new Error('Drive tidak mengembalikan id pintasan.');
  return r.data.id;
}

/** Alamat surel yang punya akses ke folder (diwarisi dari folder induk). `null` = tidak bisa dibaca (izin token). */
export async function aksesFolderDrive(folderId: string): Promise<{ semua: boolean; email: string[] } | null> {
  try {
    const r = await getDriveClient().permissions.list({ fileId: folderId, fields: 'permissions(type,emailAddress)', pageSize: 100 }, { timeout: BATAS_WAKTU_DRIVE_MS });
    const p = r.data.permissions ?? [];
    return { semua: p.some(x => x.type === 'anyone'), email: p.map(x => (x.emailAddress ?? '').toLowerCase()).filter(Boolean) };
  } catch { return null; }
}

/** Folder induk LANGSUNG sebuah folder. `null` = tidak bisa dibaca. Dipakai Uji untuk memastikan subfolder masih di dalam folder induk. */
export async function indukFolderDrive(folderId: string): Promise<string[] | null> {
  try {
    const r = await getDriveClient().files.get({ fileId: folderId, fields: 'parents' }, { timeout: BATAS_WAKTU_DRIVE_MS });
    return r.data.parents ?? [];
  } catch { return null; }
}
