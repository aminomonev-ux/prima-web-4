// lib/data/laporan-drive-kinerja.ts — penyedia laporan modul E-Anggaran ke Drive (CONCEPT-drive-laporan-modul §14).
// Per tahun, di E-Anggaran/<tahun>/:
//   Rekap (versi berlaku) · Rekap - Murni (bila ada sumber ber-Perubahan) · Realisasi/<sumber> · RKO/<sumber> (versi
//   terbaru) · RKO/<sumber> - Murni (bila sumber itu ber-Perubahan).
// Bahan dibaca `muatBahanRekap` dengan `ambilKinerjaServer` — fungsi yang SAMA dengan route GET layar — lalu dihitung
// `hitungRekap` dan disusun `buatWorkbook*` tombol Unduh (L78). Tidak ada rumus kedua.
import { createHash } from 'node:crypto';
import { sql, queryMany } from '@/lib/data/db';
import { getMasterRows, getSskRows, getKelompokBelanjaRows } from '@/lib/data/kinerja';
import { getKelompokRekeningRows } from '@/lib/data/kinerja-kelompok-rekening';
import { ambilKinerjaServer, bacaVersiListSsk } from '@/lib/data/kinerja-baca';
import { daftarIndikatorRenaksiRollup } from '@/lib/data/kinerja-indikator';
import { muatBahanRekap, type BahanRekap } from '@/lib/kinerja/muat-rekap';
import { hitungRekap } from '@/lib/kinerja/rekap';
import { hitungRekapIndikator } from '@/lib/kinerja/rekap-indikator';
import { bulanBerdata } from '@/lib/kinerja/cetak-detail';
import { labelVersi, pickVersiAktif, type PilihanVersiRekap } from '@/lib/kinerja/versi';
import { CRR_BULAN_LABELS } from '@/app/(dashboard)/kinerja/_utils';
import { sumberTerdaftar, sumberAda } from '@/lib/data/kinerja-sumber';
import { buatWorkbookRekap, buatWorkbookRekapIndikator, buatWorkbookRealisasi, buatWorkbookSsk, LABEL_TOTAL_REKAP } from '@/app/(dashboard)/kinerja/_exports';
import type { SumberSSK } from '@/app/(dashboard)/kinerja/_types';
import { tanggalHariIniWIB } from '@/lib/shared/waktu-wib';
import { segmenTahun, tahunDisalin, type BerkasLaporan } from '@/lib/shared/laporan-drive';
import type { IsiLaporan, PenyediaLaporan } from '@/lib/data/laporan-drive';

/** Kedalaman bawaan layar Cetak → Rekap ("S/D Uraian SSK"). */
const KEDALAMAN_REKAP = 'ssk' as const;

/** Rekap & Detail: tahun berjalan s.d. bulan ini, tahun lain s.d. Desember (tahun depan = target setahun). */
export function bulanRekapKinerja(tahun: number, tahunIni: number, bulanIni = Number(tanggalHariIniWIB().slice(5, 7))): number {
  return tahun === tahunIni ? bulanIni : 12;
}

/** `berPerubahan` = sumber yang punya versi MURNI **dan** PERUBAHAN — hanya di situ Murni berbeda dari versi berlaku.
 *  Sumber yang lahir langsung di Perubahan (RKO kosong di murni, mis. OBAT 2026 di server) tidak punya Murni untuk disalin. */
type Ringkas = { tahun: number; jejak: string; sumberSsk: Set<SumberSSK>; sumberReal: Set<SumberSSK>; berPerubahan: Set<SumberSSK> };

/**
 * Satu jejak per TAHUN untuk semua berkas E-Anggaran: Simpan RKO & Realisasi menulis ulang barisnya (id baru, `updated_at`
 * baris tak berubah dipertahankan), Buat Perubahan memotret realisasi versi final. Terlalu peka itu murah — sidik isi
 * berkas yang memutuskan unggah; terlalu tumpul = berkas basi.
 */
async function ringkasTahun(tahunIni: number): Promise<Ringkas[]> {
  const rows = await queryMany<{ tahun: string; t: string; sumber: SumberSSK; vt: string | null; n: number; a: string | null; b: string | Date | null }>(sql`
    SELECT tahun, 'ssk' AS t, sumber, CONCAT(versi_tipe, '-', versi_seq) AS vt, COUNT(*) AS n,
           CONCAT(MAX(id), '/', SUM(is_nullified), '/', COALESCE(MAX(locked_at), '')) AS a, MAX(updated_at) AS b
      FROM kinerja_ssk GROUP BY tahun, sumber, versi_tipe, versi_seq
    UNION ALL SELECT tahun, 'real', sumber, NULL, COUNT(*), MAX(id), MAX(updated_at) FROM kinerja_realisasi GROUP BY tahun, sumber
    UNION ALL SELECT tahun, 'foto', sumber, CONCAT(versi_tipe, '-', versi_seq), 1, asal, difoto_pada FROM kinerja_realisasi_foto
    UNION ALL SELECT tahun, 'kelompok_rek', sumber, NULL, COUNT(*),
           CONCAT(COALESCE(MAX(id), 0), '/', COALESCE(MAX(updated_at), ''), '/', COALESCE(MAX(nama), ''),
                  '/', COALESCE(MAX(uraian_ssk), ''), '/', COALESCE(MAX(urut), 0)), MAX(updated_at)
      FROM kinerja_kelompok_rekening GROUP BY tahun, sumber`);
  const per = new Map<number, typeof rows>();
  for (const r of rows) {
    const t = Number(r.tahun);
    if (!Number.isInteger(t) || !tahunDisalin(t, tahunIni)) continue;
    per.set(t, [...(per.get(t) ?? []), r]);
  }
  return [...per].sort((a, b) => a[0] - b[0]).map(([tahun, rs]) => ({
    tahun,
    jejak: createHash('md5').update(rs.map(r => `${r.t}:${r.sumber}:${r.vt ?? ''}:${r.n}:${r.a ?? ''}:${r.b instanceof Date ? r.b.getTime() : r.b ?? ''}`).sort().join('\n')).digest('hex'),
    sumberSsk: new Set(rs.filter(r => r.t === 'ssk').map(r => r.sumber)),
    sumberReal: new Set(rs.filter(r => r.t === 'real' && Number(r.n) > 0).map(r => r.sumber)),
    berPerubahan: new Set(rs.filter(r => r.t === 'ssk' && r.vt?.startsWith('PERUBAHAN') && rs.some(x => x.t === 'ssk' && x.sumber === r.sumber && x.vt?.startsWith('MURNI'))).map(r => r.sumber)),
  }));
}

/**
 * Satu putaran menyusun Rekap + Detail per sumber dari bahan yang SAMA — dimuat sekali per (tahun, pilihan, jejak). Jejak ikut kunci:
 * data yang berubah melahirkan jejak baru, jadi tembolok tidak pernah menyajikan bahan basi untuk berkas yang jejaknya baru.
 */
const tembolok = new Map<string, { pada: number; bahan: Promise<BahanRekap> }>();
const UMUR_TEMBOLOK_MS = 120_000;
function bahan(tahun: number, pilihan: PilihanVersiRekap, jejak: string, kodeSumber?: readonly string[]): Promise<BahanRekap> {
  const kini = Date.now();
  for (const [k, v] of tembolok) if (kini - v.pada > UMUR_TEMBOLOK_MS) tembolok.delete(k);
  const kunci = `${tahun}:${pilihan}:${jejak}:${kodeSumber ? kodeSumber.join(',') : 'aktif'}`;
  const ada = tembolok.get(kunci);
  if (ada) return ada.bahan;
  const baru = muatBahanRekap(String(tahun), pilihan, ambilKinerjaServer, kodeSumber);
  tembolok.set(kunci, { pada: kini, bahan: baru });
  baru.catch(() => tembolok.delete(kunci));
  return baru;
}

function gagalSemua(b: BahanRekap): string | null {
  if (b.jumlahSumber === 0) return null;
  if (b.gagal.length < b.jumlahSumber) return null;
  return `E-Anggaran gagal dibaca: ${b.gagal[0]?.message ?? 'tanpa keterangan'}`;
}

/** Jejak indikator ikut perubahan penanda Master & label indikator Renaksi — dua hal yang mengubah isi rekap indikator. */
async function ringkasIndikator(): Promise<Map<number, { ada: boolean; jejak: string }>> {
  const master = await queryMany<{ tahun: string; id: number; nama: string; program_ref: string | null; kegiatan_ref: string | null; subkegiatan_ref: string | null; renaksi_indikator_id: number | null }>(sql`
    SELECT tahun, id, nama, program_ref, kegiatan_ref, subkegiatan_ref, renaksi_indikator_id
      FROM kinerja_master WHERE tipe = 'uraian_ssk' ORDER BY tahun, id`);
  const renaksi = await queryMany<{ id: number; tahun: number; level: string; program: string | null; kegiatan: string | null; sub_kegiatan: string | null; indikator: string | null }>(sql`
    SELECT id, tahun, level, program, kegiatan, sub_kegiatan, indikator
      FROM rencana_aksi WHERE level IN ('program','kegiatan','sub-kegiatan') ORDER BY tahun, id`);
  const per = new Map<number, { baris: string[]; jejakMaster: Set<number> }>();
  for (const r of master) {
    const t = Number(r.tahun);
    if (!Number.isInteger(t)) continue;
    const x = per.get(t) ?? { baris: [], jejakMaster: new Set<number>() };
    x.baris.push(['m', String(r.id), r.nama, r.program_ref ?? '', r.kegiatan_ref ?? '', r.subkegiatan_ref ?? '', String(r.renaksi_indikator_id ?? '')].join('|'));
    if (r.renaksi_indikator_id != null) x.jejakMaster.add(Number(r.renaksi_indikator_id));
    per.set(t, x);
  }
  for (const r of renaksi) {
    const t = Number(r.tahun);
    const x = per.get(t);
    if (x) x.baris.push(['r', String(r.id), r.level, r.program ?? '', r.kegiatan ?? '', r.sub_kegiatan ?? '', r.indikator ?? ''].join('|'));
  }
  const indPerTahun = new Map<number, { id: number; indikator: string | null }>();
  for (const r of renaksi) indPerTahun.set(Number(r.id), { id: Number(r.id), indikator: r.indikator });
  return new Map([...per].map(([tahun, x]) => [tahun, {
    ada: [...x.jejakMaster].some(id => indPerTahun.has(id)),
    jejak: createHash('md5').update(x.baris.sort().join('\n')).digest('hex').slice(0, 16),
  }]));
}

export const penyediaKinerja: PenyediaLaporan = {
  async daftar(tahunIni) {
    const daftar: BerkasLaporan[] = [];
    const indikator = await ringkasIndikator();
    const terdaftar = await sumberTerdaftar();
    for (const t of await ringkasTahun(tahunIni)) {
      if (t.sumberSsk.size === 0 && t.sumberReal.size === 0) continue;
      const bln = bulanRekapKinerja(t.tahun, tahunIni);
      // Bulan ikut jejak: awal bulan baru menggeser "s.d. bulan" walau tak ada data yang berubah.
      const dasar = { modul: 'kinerja' as const, jenis: 'xlsx' as const, tahun: t.tahun, jejak: `${t.jejak}:${bln}`, param: bln };
      const thn = segmenTahun('kinerja', t.tahun);
      const folderRko = { kunci: `laporan:kinerja:${t.tahun}:rko`, nama: 'RKO' };
      const folderReal = { kunci: `laporan:kinerja:${t.tahun}:realisasi`, nama: 'Realisasi' };
      daftar.push({ ...dasar, kunci: `kinerja:${t.tahun}:rekap`, jalur: [thn], nama: `Rekap E-Anggaran ${t.tahun}.xlsx` });
      if (t.berPerubahan.size > 0) daftar.push({ ...dasar, kunci: `kinerja:${t.tahun}:rekap-murni`, jalur: [thn], nama: `Rekap E-Anggaran ${t.tahun} - Murni.xlsx` });
      const ind = indikator.get(t.tahun);
      if (ind?.ada) {
        const dasarInd = { ...dasar, jejak: `${t.jejak}:${bln}:${ind.jejak}` };
        daftar.push({ ...dasarInd, kunci: `kinerja:${t.tahun}:rekap-indikator`, jalur: [thn], nama: `Rekap Indikator E-Anggaran ${t.tahun}.xlsx` });
        if (t.berPerubahan.size > 0) daftar.push({ ...dasarInd, kunci: `kinerja:${t.tahun}:rekap-indikator-murni`, jalur: [thn], nama: `Rekap Indikator E-Anggaran ${t.tahun} - Murni.xlsx` });
      }
      for (const s of terdaftar) {
        if (t.sumberReal.has(s)) daftar.push({ ...dasar, kunci: `kinerja:${t.tahun}:realisasi:${s}`, jalur: [thn, folderReal], nama: `Realisasi ${s} ${t.tahun}.xlsx` });
        if (t.sumberSsk.has(s)) daftar.push({ ...dasar, kunci: `kinerja:${t.tahun}:rko:${s}`, jalur: [thn, folderRko], nama: `RKO ${s} ${t.tahun}.xlsx` });
        if (t.berPerubahan.has(s)) daftar.push({ ...dasar, kunci: `kinerja:${t.tahun}:rko-murni:${s}`, jalur: [thn, folderRko], nama: `RKO ${s} ${t.tahun} - Murni.xlsx` });
      }
    }
    return daftar;
  },

  async tulis(b): Promise<IsiLaporan> {
    const [, tahunTeks, jenis, sumberTeks] = b.kunci.split(':');
    const tahun = Number(tahunTeks);
    const sdBulan = b.param ?? 12;
    const namaBulan = CRR_BULAN_LABELS[sdBulan - 1];

    if (jenis === 'rekap' || jenis === 'rekap-murni') {
      const pilihan: PilihanVersiRekap = jenis === 'rekap' ? 'berlaku' : 'murni';
      const bh = await bahan(tahun, pilihan, b.jejak);
      const gagal = gagalSemua(bh);
      if (gagal) throw new Error(gagal);
      if (bh.items.length === 0 && bh.rows.length === 0 && bh.dinolkan.length === 0) return { lewat: 'belum ada RKO untuk pilihan versi ini' };
      const rekap = hitungRekap(bh.rows, bh.items, sdBulan, KEDALAMAN_REKAP, LABEL_TOTAL_REKAP);
      return {
        wb: await buatWorkbookRekap({
          baris: rekap.baris, yatim: rekap.yatim, tanpaRealisasi: rekap.tanpaRealisasi,
          sumberDinolkan: bh.dinolkan, versiRekap: bh.versiRekap, pilihanVersi: pilihan, tahun: String(tahun), namaBulan,
        }),
        catatan: `Rekap s.d. ${namaBulan} ${tahun}, kedalaman S/D Uraian SSK — sama dengan Cetak → Rekap di PRIMA.`,
      };
    }

    if (jenis === 'rekap-indikator' || jenis === 'rekap-indikator-murni') {
      const pilihan: PilihanVersiRekap = jenis === 'rekap-indikator' ? 'berlaku' : 'murni';
      const bh = await bahan(tahun, pilihan, b.jejak);
      const gagal = gagalSemua(bh);
      if (gagal) throw new Error(gagal);
      const [master, daftarIndikator] = await Promise.all([
        getMasterRows(String(tahun), 'uraian_ssk', null),
        daftarIndikatorRenaksiRollup(String(tahun)),
      ]);
      const hasil = hitungRekapIndikator({ items: bh.items, rows: bh.rows, sdBulan, sskRows: master, daftarIndikator });
      if (hasil.baris.length === 0) return { lewat: 'belum ada item SSK bertanda Indikator Renaksi' };
      const wb = await buatWorkbookRekapIndikator({
        hasil, tahun: String(tahun), namaBulan, versiRekap: bh.versiRekap, pilihanVersi: pilihan,
        sumberDinolkan: bh.dinolkan,
      });
      return {
        wb,
        catatan: `Rekap per Indikator Renaksi s.d. ${namaBulan} ${tahun}, versi ${pilihan === 'murni' ? 'Murni' : 'berlaku'} — sama dengan Cetak → Rekap per Indikator Renaksi di PRIMA.`,
      };
    }

    const sumber = sumberTeks as SumberSSK;
    const terdaftar = await sumberTerdaftar();
    if (!terdaftar.includes(sumber)) throw new Error(`Sumber E-Anggaran tidak dikenal: ${b.kunci}`);

    if (jenis === 'realisasi') {
      // Detail = bagian sumber itu dari bahan Rekap versi berlaku — persis isi unduhan bundel layar Cetak.
      const bh = await bahan(tahun, 'berlaku', b.jejak, [sumber]);
      const gagal = bh.gagal.find(g => g.sumber === sumber);
      if (gagal) throw new Error(`Realisasi ${sumber} gagal dibaca: ${gagal.message}`);
      const rows = bh.rows.filter(r => r.sumber === sumber);
      const bulan = bulanBerdata(rows).filter(x => x <= sdBulan);
      if (bulan.length === 0) return { lewat: `belum ada realisasi s.d. ${namaBulan}` };
      const v = bh.versiRekap.find(x => x.sumber === sumber);
      const label = v?.tipe ? labelVersi(v.tipe, v.seq) : '—';
      const kelompokRekening = await getKelompokRekeningRows(String(tahun), sumber);
      const { wb } = await buatWorkbookRealisasi({
        rows, sumber, tahun: String(tahun), bulan, versi: { label, terbaru: true },
        ...(kelompokRekening.length > 0 ? { kelompokRekening } : {}),
      });
      return { wb };
    }

    if (jenis === 'rko' || jenis === 'rko-murni') {
      const slot = await bacaVersiListSsk(String(tahun), sumber);
      const versi = jenis === 'rko' ? pickVersiAktif(slot) : slot.find(x => x.versi_tipe === 'MURNI') ?? null;
      if (!versi) return { lewat: jenis === 'rko' ? 'RKO belum ada' : 'tidak punya versi Murni' };
      const [rows, kelompokBelanja, kelompokRekening, infoSumber] = await Promise.all([
        getSskRows(String(tahun), sumber, versi.versi_tipe, versi.versi_seq),
        getKelompokBelanjaRows(),
        getKelompokRekeningRows(String(tahun), sumber),
        sumberAda(sumber),
      ]);
      if (rows.length === 0) return { lewat: 'RKO kosong' };
      const label = infoSumber.nama.trim() || undefined;
      return { wb: await buatWorkbookSsk({ rows, sumber, tahun: String(tahun), versi: labelVersi(versi.versi_tipe, versi.versi_seq), kelompokBelanja, kelompokRekening, label }) };
    }

    throw new Error(`Berkas E-Anggaran tidak dikenal: ${b.kunci}`);
  },
};
