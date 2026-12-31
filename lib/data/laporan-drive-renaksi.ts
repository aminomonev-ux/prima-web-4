// lib/data/laporan-drive-renaksi.ts — penyedia laporan modul Rencana Aksi ke Drive (CONCEPT-drive-laporan-modul §14).
// Per tahun, di Rencana Aksi/<tahun>/:
//   Cetak Renaksi <tahun>.xlsx — Cetak gabungan dengan setelan bawaan layar Cetak (`DEFAULT_CETAK_FILTER`);
//   Matriks Bulanan <tahun>.xlsx — Matriks Realisasi Bulanan baris sub kegiatan (bisa diimpor balik lewat kolom ID);
//   Rekap RAB <tahun>.xlsx — rekap + satu lembar per dokumen RAB; RAB/<kode> <sub kegiatan>[ - judul].xlsx — tiap dokumen,
//   draf ikut dan namanya bertanda "(draf)" (CONCEPT-renaksi-rab §9, §20).
// Baris = `listRencanaAksi` per tingkat, digabung seperti `apiListAll` layar (GET /api/rencana-aksi memanggil fungsi
// yang sama); penyusun = `lib/renaksi/ekspor.ts` yang juga dipakai tombol Unduh (L78).
import { createHash } from 'node:crypto';
import { sql, queryMany } from '@/lib/data/db';
import { listRencanaAksi } from '@/lib/data/rencana-aksi';
import { lengkapiPjEfektif } from '@/lib/data/renaksi-pj';
import { buatWorkbookGabungan, buatWorkbookMatriks } from '@/lib/renaksi/ekspor';
import { bacaRab, bacaSemuaRab, daftarRab } from '@/lib/data/renaksi-rab';
import { OPSI_CETAK_BAWAAN, namaBerkasRab, subRekapRab } from '@/lib/renaksi/rab-cetak';
import { buatWorkbookRab, buatWorkbookRekapRab } from '@/lib/renaksi/rab-ekspor';
import { DEFAULT_CETAK_FILTER } from '@/app/(dashboard)/rencana-aksi/_lib/cetak-filter';
import type { RaLevel, RaRow } from '@/app/(dashboard)/rencana-aksi/_lib/types';
import { segmenTahun, tahunDisalin, type BerkasLaporan } from '@/lib/shared/laporan-drive';
import type { IsiLaporan, PenyediaLaporan } from '@/lib/data/laporan-drive';

const TINGKAT: RaLevel[] = ['tujuan', 'sasaran', 'program', 'kegiatan', 'sub-kegiatan'];

/** Semua baris setahun persis seperti yang diterima layar Cetak (lewat JSON, bentuk balasan route). */
export async function bacaSemuaRenaksi(tahun: number): Promise<RaRow[]> {
  const per = await Promise.all(TINGKAT.map(l => listRencanaAksi(tahun, l)));
  const rows = await lengkapiPjEfektif(per.flat(), tahun);
  return JSON.parse(JSON.stringify(rows));
}

export const penyediaRenaksi: PenyediaLaporan = {
  async daftar(tahunIni) {
    // Satu jejak per tahun: Simpan/Impor/Duplikasi menaikkan `version`/`updated_at` baris; rincian pagu & babak
    // Perubahan ikut tercetak (kolom anggaran & catatan pagu), jadi dibaca isinya.
    const rows = await queryMany<{ tahun: number; n: number; sub: number; a: string | null; b: string | Date | null; p: string | null; pb: string | null }>(sql`
      SELECT r.tahun, COUNT(*) AS n, SUM(r.level = 'sub-kegiatan') AS sub, CONCAT(MAX(r.id), '/', SUM(r.version)) AS a, MAX(r.updated_at) AS b,
             (SELECT MD5(GROUP_CONCAT(CONCAT_WS('|', p.id, p.rencana_aksi_id, p.sumber, p.pagu, p.pagu_perubahan, p.urutan) ORDER BY p.id))
                FROM rencana_aksi_pagu p JOIN rencana_aksi x ON x.id = p.rencana_aksi_id WHERE x.tahun = r.tahun) AS p,
             (SELECT dimulai_pada FROM renaksi_pagu_perubahan pp WHERE pp.tahun = r.tahun) AS pb
        FROM rencana_aksi r GROUP BY r.tahun`);
    const daftar: BerkasLaporan[] = [];
    const jejakTahun = new Map<number, string>();
    for (const r of rows) {
      const tahun = Number(r.tahun);
      if (!tahunDisalin(tahun, tahunIni) || Number(r.n) === 0) continue;
      const waktu = r.b instanceof Date ? r.b.getTime() : r.b ?? '';
      const jejak = createHash('md5').update(`${r.n}:${r.a}:${waktu}:${r.p ?? '-'}:${r.pb ?? '-'}`).digest('hex');
      jejakTahun.set(tahun, jejak);
      const dasar = { modul: 'renaksi' as const, jenis: 'xlsx' as const, tahun, jejak, jalur: [segmenTahun('renaksi', tahun)] };
      daftar.push({ ...dasar, kunci: `renaksi:${tahun}:cetak`, nama: `Cetak Renaksi ${tahun}.xlsx` });
      if (Number(r.sub) > 0) daftar.push({ ...dasar, kunci: `renaksi:${tahun}:matriks`, nama: `Matriks Bulanan ${tahun}.xlsx` });
    }

    // Dokumen RAB: satu berkas per dokumen + Rekap setahun. Jejak dokumen = angka kunci + waktu ubah + status + nama
    // entitasnya (ganti nama sub kegiatan menjalar ke dokumen TANPA menaikkan angka kunci). Rekap juga memuat pagu
    // Renaksi, jadi jejaknya ikut jejak tahun itu.
    const tahunRab = (await queryMany<{ tahun: number }>(sql`SELECT DISTINCT tahun FROM renaksi_rab`)).map(r => Number(r.tahun));
    for (const tahun of tahunRab) {
      if (!tahunDisalin(tahun, tahunIni)) continue;
      const dokumen = await daftarRab(tahun);
      if (!dokumen.length) continue;
      const jalur = [segmenTahun('renaksi', tahun), { kunci: `laporan:renaksi:${tahun}:rab`, nama: 'RAB' }];
      const jejakDok = dokumen.map(d => createHash('md5')
        .update([d.id, d.version, d.diubah_pada ?? '', d.status, d.program, d.kegiatan, d.sub_kegiatan, d.kode_sub ?? ''].join('\u0000')).digest('hex'));
      dokumen.forEach((d, i) => daftar.push({
        modul: 'renaksi', jenis: 'xlsx', tahun, jejak: jejakDok[i], jalur,
        kunci: `renaksi:${tahun}:rab:${d.id}`, nama: `${namaBerkasRab(d, d.kode_sub)}.xlsx`,
      }));
      daftar.push({
        modul: 'renaksi', jenis: 'xlsx', tahun, jalur: [segmenTahun('renaksi', tahun)],
        jejak: createHash('md5').update(`${jejakTahun.get(tahun) ?? '-'}:${jejakDok.join('')}`).digest('hex'),
        kunci: `renaksi:${tahun}:rab-rekap`, nama: `Rekap RAB ${tahun}.xlsx`,
      });
    }
    return daftar;
  },

  async tulis(b): Promise<IsiLaporan> {
    const [, tahunTeks, jenis, idTeks] = b.kunci.split(':');
    const tahun = Number(tahunTeks);
    if (jenis === 'rab') {
      const isi = await bacaRab(tahun, Number(idTeks));
      if (!isi) return { lewat: 'dokumen RAB sudah tidak ada' };
      return {
        wb: await buatWorkbookRab(isi.dokumen, isi.baris, OPSI_CETAK_BAWAAN, isi.dokumen.kode_sub),
        catatan: 'Isi lengkap (semua tingkat), tanpa tanda tangan. Berkas ini bisa dimasukkan lagi lewat "Impor berkas" di editor RAB PRIMA.',
      };
    }
    const semua = await bacaSemuaRenaksi(tahun);
    if (jenis === 'rab-rekap') {
      const { dokumen, baris } = await bacaSemuaRab(tahun);
      if (!dokumen.length) return { lewat: 'belum ada dokumen RAB' };
      return {
        wb: await buatWorkbookRekapRab(tahun, subRekapRab(semua, dokumen), dokumen.map(d => ({ dokumen: d, baris: baris.get(d.id) ?? [], kodeSub: d.kode_sub }))),
        catatan: 'Lembar Rekap membandingkan RAB Murni dengan pagu Murni Rencana Aksi, RAB Perubahan dengan pagu berlaku. Lembar berikutnya = tiap dokumen.',
      };
    }
    if (jenis === 'cetak') {
      if (semua.length === 0) return { lewat: 'belum ada data Rencana Aksi' };
      return {
        wb: await buatWorkbookGabungan(semua, DEFAULT_CETAK_FILTER, tahun),
        catatan: 'Setelan cetak bawaan layar Cetak Rencana Aksi: semua tingkat, Target & Realisasi, anggaran, outcome, triwulan.',
      };
    }
    if (jenis === 'matriks') {
      const sub = semua.filter(r => r.level === 'sub-kegiatan');
      if (sub.length === 0) return { lewat: 'belum ada sub kegiatan' };
      return {
        wb: await buatWorkbookMatriks(sub, tahun),
        catatan: 'Berkas ini bisa diunduh, diisi, lalu dimasukkan lewat Impor di Matriks Bulanan PRIMA (baris dicocokkan lewat kolom ID).',
      };
    }
    throw new Error(`Berkas Rencana Aksi tidak dikenal: ${b.kunci}`);
  },
};
