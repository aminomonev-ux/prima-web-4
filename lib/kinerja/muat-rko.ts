// lib/kinerja/muat-rko.ts — bahan view "Cetak RKO" semua sumber aktif.
//
// Aman-klien: tidak menyentuh DB; `ambil` adalah fetchJson pemanggil.
// Versi acuan tiap sumber mengikuti pilihan layar (Berlaku / Murni).

import type { SskRow } from '@/app/(dashboard)/kinerja/_types';
import type { KelompokRekeningRingkas } from './angka-rekening';
import { versiUntukPilihan, labelVersi, type PilihanVersiRekap, type SlotVersiSsk } from './versi';
import type { AmbilJson } from './muat-rekap';

export interface BagianRko {
  sumber: string;
  rows: SskRow[];
  /** null = sumber belum punya versi RKO untuk pilihan ini. */
  versi: { tipe: 'MURNI' | 'PERUBAHAN'; seq: number } | null;
  versiLabel: string;
  /** Sumber punya versi lain, tetapi tidak punya versi Murni. */
  tanpaVersiMurni: boolean;
  kelompokRekening: KelompokRekeningRingkas[];
}

export interface GagalMuatRko {
  sumber: string;
  status?: number;
  message: string;
}

export interface BahanRko {
  bagian: BagianRko[];
  gagal: GagalMuatRko[];
}

export async function muatBahanRko(
  tahun: string,
  daftarSumber: readonly string[],
  pilihan: PilihanVersiRekap,
  ambil: AmbilJson,
): Promise<BahanRko> {
  if (daftarSumber.length === 0) return { bagian: [], gagal: [] };
  const gagal: GagalMuatRko[] = [];
  const bagian = await Promise.all(daftarSumber.map(async (sumber): Promise<BagianRko> => {
    const kosong: BagianRko = { sumber, rows: [], versi: null, versiLabel: '—', tanpaVersiMurni: false, kelompokRekening: [] };
    const [dv, dk] = await Promise.all([
      ambil(`/api/kinerja/ssk/versi-list?tahun=${tahun}&sumber=${sumber}`),
      ambil(`/api/kinerja/kelompok-rekening?tahun=${tahun}&sumber=${sumber}`),
    ]);
    if (!dv.ok) gagal.push({ sumber, status: dv.status, message: dv.message });
    const slot = dv.ok ? ((dv as { items?: SlotVersiSsk[] }).items ?? []) : [];
    const versi = versiUntukPilihan(slot, pilihan);
    const kelompokRekening: KelompokRekeningRingkas[] = dk.ok
      ? ((dk as { rows?: { id?: unknown; nama?: unknown; urut?: unknown }[] }).rows ?? [])
          .map(k => ({ id: Number(k.id), nama: String(k.nama ?? ''), urut: Number(k.urut ?? 0) }))
          .filter(k => Number.isFinite(k.id) && k.id > 0 && k.nama !== '')
      : [];
    const tanpaVersiMurni = !versi && pilihan === 'murni' && slot.length > 0;
    if (!versi) return { ...kosong, kelompokRekening, tanpaVersiMurni };
    const versiLabel = labelVersi(versi.tipe, versi.seq);
    const d = await ambil(`/api/kinerja/ssk?tahun=${tahun}&sumber=${sumber}&versi_tipe=${versi.tipe}&versi_seq=${versi.seq}`);
    if (!d.ok) {
      gagal.push({ sumber, status: d.status, message: d.message });
      return { ...kosong, versi, versiLabel, kelompokRekening };
    }
    return {
      sumber,
      rows: ((d as { rows?: SskRow[] }).rows ?? []),
      versi,
      versiLabel,
      tanpaVersiMurni: false,
      kelompokRekening,
    };
  }));
  return { bagian, gagal };
}
