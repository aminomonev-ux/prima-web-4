// lib/data/iki-cek-renaksi.ts — lapis data server cek IKI vs Renaksi.
// Validasi pilihan memakai pemakaian baris bersama; penyimpanan tetap lewat `saveDokumen` (L78).
import type { IkiDokumen, IkiRhk, RenaksiImportRow } from '@/app/(dashboard)/iki/_lib/types';
import type { SaveDokumenInput } from '@/lib/data/iki-schemas';
import { bacaTabelCustom, type TabelCustom } from '@/lib/iki/custom';
import {
  pasangkanSemua, sahPilihanManual, type DokCek, type PilihanManual,
} from '@/lib/iki/pasangkan-renaksi';
import {
  susunLaporanCek, terapkanCustom, terapkanStandar, type LaporanCek, type PilihanKartu,
} from '@/lib/iki/cek-renaksi';
import { bacaRenaksiUntukIki } from './iki-renaksi';
import {
  bacaDokCekTahun, getDokumen, saveDokumen,
  IkiFinalError, IkiVersionConflictError,
} from './iki';

export { bacaDokCekTahun };

export async function muatLaporanCek(tahun: string): Promise<LaporanCek> {
  const [renaksi, dok] = await Promise.all([
    bacaRenaksiUntukIki(tahun),
    bacaDokCekTahun(tahun),
  ]);
  return susunLaporanCek(tahun, dok, renaksi);
}

export interface PermintaanTerapDok {
  dokumen_id: number;
  expected_version: number;
  pilihan: PilihanKartu[];
}

export interface HasilTerapDok {
  dokumen_id: number;
  status: 'berhasil' | 'bentrok' | 'terkunci' | 'ditolak';
  version?: number;
  samakan?: number;
  tautkan?: number;
  pesan?: string;
}

export class PilihanTidakSahError extends Error {
  constructor(public dokumen_id: number, public indeks: number, pesan: string) {
    super(pesan);
  }
}

export function inputSimpanDari(
  dok: IkiDokumen,
  kebaruan: { rhk?: IkiRhk[]; tabel_custom?: TabelCustom | null },
  expectedVersion: number,
): SaveDokumenInput {
  return {
    expected_version: expectedVersion,
    varian: dok.varian,
    jenis: dok.jenis,
    opd: dok.opd,
    nama: dok.nama,
    nip: dok.nip,
    jabatan: dok.jabatan,
    pangkat: dok.pangkat,
    ikhtisar: dok.ikhtisar,
    nama_atasan: dok.nama_atasan,
    nip_atasan: dok.nip_atasan,
    jabatan_atasan: dok.jabatan_atasan,
    pangkat_atasan: dok.pangkat_atasan,
    kota_ttd: dok.kota_ttd,
    tanggal_ttd: dok.tanggal_ttd,
    atasan_dokumen_id: dok.atasan_dokumen_id,
    rhk: (kebaruan.rhk ?? dok.rhk) as SaveDokumenInput['rhk'],
    tabel_custom: (kebaruan.tabel_custom !== undefined
      ? kebaruan.tabel_custom
      : (dok.varian === 'CUSTOM' ? dok.tabel_custom ?? null : null)) as SaveDokumenInput['tabel_custom'],
  };
}

export async function terapkanCek(
  tahun: string,
  permintaan: readonly PermintaanTerapDok[],
  userId: number,
): Promise<{ hasil: HasilTerapDok[]; renaksi: readonly RenaksiImportRow[] }> {
  const semuaDok = await bacaDokCekTahun(tahun);
  const renaksi = await bacaRenaksiUntukIki(tahun);
  const perDok = new Map(semuaDok.map(d => [d.id, d]));
  const perRenaksi = new Set(renaksi.map(r => r.renaksi_id));

  // 1. Validasi semua pilihan manual lebih dulu — tidak ada dokumen ditulis bila ada yang tidak sah.
  const validasiTambahan: PilihanManual[] = [];
  for (const req of permintaan) {
    const dokCek = perDok.get(req.dokumen_id);
    if (!dokCek) throw new PilihanTidakSahError(req.dokumen_id, 0, 'Dokumen tidak ada di tahun Renaksi.');
    for (const pilih of req.pilihan) {
      const kartu = dokCek.kartu.find(k => k.indeks === pilih.indeks);
      if (!kartu) throw new PilihanTidakSahError(req.dokumen_id, pilih.indeks, 'Kartu tidak ditemukan di dokumen.');
      if (pilih.aksi === 'biarkan') continue;
      if (!dokCek.customLengkap) {
        throw new PilihanTidakSahError(req.dokumen_id, pilih.indeks, 'Peran kolom RHK dan Indikator belum ditandai.');
      }
      if (pilih.renaksi_id != null) {
        const rowId = pilih.renaksi_id;
        if (!perRenaksi.has(rowId)) {
          throw new PilihanTidakSahError(req.dokumen_id, pilih.indeks, 'Baris Renaksi tidak ditemukan di tahun dokumen.');
        }
        if (!sahPilihanManual(semuaDok, req.dokumen_id, pilih.indeks, rowId, renaksi, validasiTambahan)) {
          throw new PilihanTidakSahError(req.dokumen_id, pilih.indeks, 'Baris Renaksi tidak sah atau sudah dimiliki kartu lain.');
        }
        validasiTambahan.push({ dokumen_id: req.dokumen_id, indeks: pilih.indeks, renaksi_id: rowId });
      }
    }
  }

  // 2. Proses tiap dokumen dengan versi segar dari server.
  const hasil: HasilTerapDok[] = [];
  const pilihanSukses: PilihanManual[] = [];
  for (const req of permintaan) {
    const dokCek = perDok.get(req.dokumen_id)!;
    const adaKerja = req.pilihan.some(p => p.aksi !== 'biarkan');
    const fresh = await getDokumen(req.dokumen_id);
    if (!fresh) {
      hasil.push({ dokumen_id: req.dokumen_id, status: 'ditolak', pesan: 'Dokumen tidak ditemukan.' });
      continue;
    }
    if (String(fresh.tahun) !== String(tahun)) {
      hasil.push({ dokumen_id: req.dokumen_id, status: 'ditolak', pesan: 'Dokumen bukan milik tahun Renaksi.' });
      continue;
    }
    if (fresh.status === 'FINAL') {
      hasil.push({ dokumen_id: req.dokumen_id, status: 'terkunci', version: fresh.version, pesan: 'Dokumen berstatus FINAL.' });
      continue;
    }
    if (Number(fresh.version) !== req.expected_version) {
      hasil.push({ dokumen_id: req.dokumen_id, status: 'bentrok', version: fresh.version, pesan: 'Dokumen sudah diubah pengguna lain. Muat ulang laporan.' });
      continue;
    }
    if (!adaKerja) {
      hasil.push({ dokumen_id: req.dokumen_id, status: 'berhasil', version: fresh.version, samakan: 0, tautkan: 0 });
      continue;
    }
    const { pasangan } = pasangkanSemua(semuaDok, renaksi);
    const pasanganDok = pasangan.get(req.dokumen_id) ?? [];
    try {
      if (dokCek.varian === 'CUSTOM') {
        const tabel = bacaTabelCustom(typeof fresh.tabel_custom === 'string' ? JSON.parse(fresh.tabel_custom) : fresh.tabel_custom);
        const res = terapkanCustom(tabel, pasanganDok, req.pilihan, semuaDok, dokCek, renaksi, pilihanSukses);
        if (!res.ok) {
          hasil.push({ dokumen_id: req.dokumen_id, status: 'ditolak', pesan: res.pesan });
          continue;
        }
        const input = inputSimpanDari(fresh as unknown as IkiDokumen, { tabel_custom: res.tabel }, Number(fresh.version));
        const version = await saveDokumen(req.dokumen_id, input, userId);
        hasil.push({ dokumen_id: req.dokumen_id, status: 'berhasil', version, samakan: res.samakan, tautkan: res.tautkan });
        for (const p of req.pilihan) {
          if (p.aksi !== 'biarkan' && p.renaksi_id != null) {
            pilihanSukses.push({ dokumen_id: req.dokumen_id, indeks: p.indeks, renaksi_id: p.renaksi_id });
          }
        }
      } else {
        const rhkAsli = fresh.rhk as unknown as IkiRhk[];
        const res = terapkanStandar(rhkAsli, pasanganDok, req.pilihan, semuaDok, dokCek, renaksi, pilihanSukses);
        if (!res.ok) {
          hasil.push({ dokumen_id: req.dokumen_id, status: 'ditolak', pesan: res.pesan });
          continue;
        }
        const input = inputSimpanDari(fresh as unknown as IkiDokumen, { rhk: res.rhk }, Number(fresh.version));
        const version = await saveDokumen(req.dokumen_id, input, userId);
        hasil.push({ dokumen_id: req.dokumen_id, status: 'berhasil', version, samakan: res.samakan, tautkan: res.tautkan });
        for (const p of req.pilihan) {
          if (p.aksi !== 'biarkan' && p.renaksi_id != null) {
            pilihanSukses.push({ dokumen_id: req.dokumen_id, indeks: p.indeks, renaksi_id: p.renaksi_id });
          }
        }
      }
    } catch (err) {
      if (err instanceof IkiVersionConflictError) {
        hasil.push({ dokumen_id: req.dokumen_id, status: 'bentrok', pesan: err.message });
      } else if (err instanceof IkiFinalError) {
        hasil.push({ dokumen_id: req.dokumen_id, status: 'terkunci', pesan: err.message });
      } else {
        throw err;
      }
    }
  }
  return { hasil, renaksi };
}
