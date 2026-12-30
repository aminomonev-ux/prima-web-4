// Helper klien bersama untuk panel cek IKI vs Renaksi (Opsi 1 laporan & Opsi 2 per dokumen).
export type AksiCek = 'samakan' | 'tautkan' | 'biarkan';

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
}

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
