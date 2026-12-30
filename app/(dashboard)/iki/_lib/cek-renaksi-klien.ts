// Helper klien bersama untuk panel cek IKI vs Renaksi (Opsi 1 laporan & Opsi 2 per dokumen).
import { toast } from 'sonner';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import type { DokLaporanCek } from '@/lib/iki/cek-renaksi';
import type { PasanganKartu, StatusKartu } from '@/lib/iki/pasangkan-renaksi';

type AksiCek = 'samakan' | 'tautkan' | 'biarkan';

export const KELAS_STATUS: Record<StatusKartu, string> = {
  beda: 'beda',
  belum_tertaut: 'belum',
  tidak_ketemu: 'tidak',
  ambigu: 'ambigu',
  tingkat_belum_pasti: 'tingkat',
  peran_belum_ditandai: 'peran',
  cocok: 'cocok',
};

export const kunciKartu = (dokumenId: number, indeks: number) => `${dokumenId}:${indeks}`;

export function labelDok(doc: Pick<DokLaporanCek, 'jabatan' | 'id'>): string {
  return doc.jabatan?.trim() || `Dokumen #${doc.id}`;
}

export function petaPemilik(
  dokumen: readonly DokLaporanCek[],
  manual: readonly { kunci: string; renaksi_id: number }[] = [],
): Map<number, string> {
  const peta = new Map<number, string>();
  for (const doc of dokumen) {
    for (const p of doc.pasangan) {
      if (p.renaksi_id != null) peta.set(p.renaksi_id, kunciKartu(doc.id, p.kartu.indeks));
    }
  }
  for (const m of manual) peta.set(m.renaksi_id, m.kunci);
  return peta;
}

export function terpakaiUntuk(pemilik: ReadonlyMap<number, string>, kunciSendiri: string): Set<number> {
  const set = new Set<number>();
  for (const [id, pemilikKunci] of pemilik) {
    if (pemilikKunci !== kunciSendiri) set.add(id);
  }
  return set;
}

export interface PilihanKirim {
  index: number;
  aksi: AksiCek;
  renaksi_id?: number | null;
}

export interface DokumenKirim {
  dokumen_id: number;
  expected_version: number;
  pilihan: PilihanKirim[];
}

export interface HasilTerap {
  dokumen_id: number;
  status: 'berhasil' | 'bentrok' | 'terkunci' | 'ditolak';
  version?: number;
  samakan?: number;
  tautkan?: number;
  pesan?: string;
  versi_id?: number;
}

/** Satu baris laporan hasil terapkan yang bertahan lintas muat ulang panel. */
export interface BarisHasilTerap {
  dokumen_id: number;
  nama: string;
  status: HasilTerap['status'];
  samakan?: number;
  tautkan?: number;
  pesan?: string;
  versi_id?: number;
}

export const bolehUbahDok = (doc: Pick<DokLaporanCek, 'status' | 'customLengkap'>) =>
  doc.status === 'DRAFT' && doc.customLengkap;

export const bisaPilihBarisManual = (
  doc: Pick<DokLaporanCek, 'status' | 'customLengkap'>,
  p: Pick<PasanganKartu, 'status'>,
) => bolehUbahDok(doc) && (p.status === 'tidak_ketemu' || p.status === 'ambigu' || p.status === 'tingkat_belum_pasti');

export interface JawabTerap {
  status: number;
  ok: boolean;
  code?: string;
  message?: string;
  hasil?: HasilTerap[];
}

export interface JawabBatalFinal {
  status: number;
  ok: boolean;
  message?: string;
}

/** POST pilihan ke route terapkan; response JSON selalu dipisah try/catch. */
export async function kirimTerapkanCek(tahun: string, dokumen: DokumenKirim[]): Promise<JawabTerap> {
  try {
    const res = await fetch('/api/iki/cek-renaksi/terapkan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tahun, dokumen }),
    });
    let json: unknown = null;
    try { json = await res.json(); } catch { /* bukan JSON */ }
    const j = (json && typeof json === 'object' ? json : {}) as {
      ok?: boolean; code?: string; message?: string; hasil?: HasilTerap[];
    };
    return {
      status: res.status,
      ok: res.ok && j.ok === true,
      code: j.code,
      message: j.message,
      hasil: Array.isArray(j.hasil) ? j.hasil : undefined,
    };
  } catch {
    return { status: 0, ok: false, message: 'Gagal terhubung ke server.' };
  }
}

/** DELETE /api/iki/<id>/finalize — batalkan final (route memeriksa peran Admin). */
export async function batalFinalDokumen(id: number): Promise<JawabBatalFinal> {
  try {
    const res = await fetch(`/api/iki/${id}/finalize`, { method: 'DELETE' });
    let json: unknown = null;
    try { json = await res.json(); } catch { /* bukan JSON */ }
    const j = (json && typeof json === 'object' ? json : {}) as { ok?: boolean; message?: string };
    return { status: res.status, ok: res.ok && j.ok === true, message: j.message };
  } catch {
    return { status: 0, ok: false, message: 'Gagal terhubung ke server.' };
  }
}

export async function konfirmasiBatalFinal(nama: string, tahun: string): Promise<boolean> {
  return confirmDialog({
    title: 'Batalkan final dokumen ini?',
    message: `Dokumen ${nama} ${tahun} akan kembali menjadi DRAFT. Riwayat versi FINAL tetap disimpan. Hanya Admin; tindakan tercatat di audit.`,
    confirmLabel: 'Batalkan final',
    variant: 'danger',
  });
}

export async function jalankanBatalFinal(id: number): Promise<boolean> {
  const jawab = await batalFinalDokumen(id);
  if (!jawab.ok) {
    toast.error(jawab.message ?? 'Gagal membatalkan final.');
    return false;
  }
  toast.success('Status final dibatalkan.');
  return true;
}

/** Konfirmasi lalu batalkan final satu dokumen — dipakai kedua tampilan cek. */
export async function batalFinalDokumenTerpilih(doc: DokLaporanCek, tahun: string): Promise<boolean> {
  const ya = await konfirmasiBatalFinal(labelDok(doc), tahun);
  if (!ya) return false;
  return jalankanBatalFinal(doc.id);
}

/** POST /api/iki/<id>/versi/<versiId>/restore — pulihkan snapshot sebelum Cek Renaksi diterapkan. */
export async function pulihkanVersiCek(
  dokumenId: number,
  versiId: number,
): Promise<{ ok: boolean; message?: string }> {
  try {
    const res = await fetch(`/api/iki/${dokumenId}/versi/${versiId}/restore`, { method: 'POST' });
    let json: unknown = null;
    try { json = await res.json(); } catch { /* bukan JSON */ }
    const j = (json && typeof json === 'object' ? json : {}) as { ok?: boolean; message?: string };
    return { ok: res.ok && j.ok === true, message: j.message };
  } catch {
    return { ok: false, message: 'Gagal terhubung ke server.' };
  }
}

/** GET /api/iki/cek-renaksi/export — unduh hasil cek sebagai Excel/PDF. */
export async function unduhLaporanCek(
  tahun: string,
  format: 'xlsx' | 'pdf',
): Promise<{ ok: boolean; message?: string }> {
  try {
    const res = await fetch(`/api/iki/cek-renaksi/export?tahun=${encodeURIComponent(tahun)}&format=${format}`);
    if (!res.ok) {
      let pesan = 'Gagal mengunduh laporan cek.';
      try {
        const j = await res.json() as { message?: string };
        if (j.message) pesan = j.message;
      } catch { /* bukan JSON */ }
      return { ok: false, message: pesan };
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Cek_Renaksi_IKI_${tahun}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
    return { ok: true };
  } catch {
    return { ok: false, message: 'Gagal terhubung ke server.' };
  }
}
