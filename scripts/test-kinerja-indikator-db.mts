#!/usr/bin/env npx tsx
// scripts/test-kinerja-indikator-db.mts — validasi penanda Indikator Renaksi & pembersihan
// saat pindah induk (MySQL kotak pasir 2098, dibersihkan otomatis).
// Jalankan: npx tsx --env-file=.env.local scripts/test-kinerja-indikator-db.mts
import mysql from 'mysql2/promise';

let lulus = 0;
const gagal: string[] = [];
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`); }
  else { gagal.push(nama); console.log(`FAIL  ${nama}${ket ? ' — ' + ket : ''}`); }
}

const TAHUN = '2098';
let c: mysql.Connection | null = null;
try {
  c = await mysql.createConnection({ allowPublicKeyRetrieval: true,
    host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE,
  });
} catch (er) { console.log(`DILEWATI bagian DB: MySQL tidak bisa dihubungi (${(er as { code?: string }).code ?? er})`); }

if (c) {
  const k = c;
  const q = async <T,>(teks: string, p: unknown[] = []) => ((await k.query(teks, p)) as [T[], unknown])[0];
  const n = async (teks: string, p: unknown[] = []) => Number((await q<{ n: number }>(teks, p))[0]?.n ?? 0);
  const bersih = async () => {
    await k.query('DELETE FROM kinerja_master WHERE tahun = ?', [TAHUN]);
    await k.query('DELETE FROM rencana_aksi WHERE tahun = ?', [Number(TAHUN)]);
    await k.query(`DELETE FROM blud_locks
      WHERE (entity IN ('kinerja_master','RA_TAHUN') AND key_id = ?)
         OR (entity IN ('kinerja_versi_ssk','kinerja_realisasi') AND key_id LIKE ?)`, [TAHUN, `${TAHUN}:%`]);
  };
  await bersih();
  try {
    const MU = await import('../lib/data/kinerja-master-ubah');
    const [usr] = await k.query('SELECT id FROM users ORDER BY id LIMIT 1') as [Array<{ id: number }>, unknown];
    const userId = Number(usr[0]?.id ?? 0);
    if (!userId) throw new Error('tidak ada user untuk jejak audit');

    const insRenaksi = async (level: string, program: string, kegiatan: string | null, sub: string | null, indikator: string) => {
      const [r] = await k.query(
        'INSERT INTO rencana_aksi (tahun, level, program, kegiatan, sub_kegiatan, indikator) VALUES (?, ?, ?, ?, ?, ?)',
        [Number(TAHUN), level, program, kegiatan, sub, indikator],
      ) as [{ insertId: number }, unknown];
      return r.insertId;
    };
    const indProgA = await insRenaksi('program', 'Program A', null, null, 'Indikator Program A');
    const indKegA1 = await insRenaksi('kegiatan', 'Program A', 'Kegiatan A1', null, 'Indikator Kegiatan A1');
    const indSubA1 = await insRenaksi('sub-kegiatan', 'Program A', 'Kegiatan A1', 'Sub A1', 'Indikator Sub A1');
    const indProgB = await insRenaksi('program', 'Program B', null, null, 'Indikator Program B');

    const insMaster = async (tipe: string, nama: string, p: string | null, kg: string | null, s: string | null) => {
      const [r] = await k.query(
        'INSERT INTO kinerja_master (tahun, tipe, nama, program_ref, kegiatan_ref, subkegiatan_ref) VALUES (?, ?, ?, ?, ?, ?)',
        [TAHUN, tipe, nama, p, kg, s],
      ) as [{ insertId: number }, unknown];
      return r.insertId;
    };
    await insMaster('program', 'Program A', null, null, null);
    const kegA1 = await insMaster('kegiatan', 'Kegiatan A1', 'Program A', null, null);
    await insMaster('subkegiatan', 'Sub A1', 'Program A', 'Kegiatan A1', null);
    const uraianA1 = await insMaster('uraian_ssk', 'Uraian A1', 'Program A', 'Kegiatan A1', 'Sub A1');
    await insMaster('program', 'Program B', null, null, null);
    await insMaster('kegiatan', 'Kegiatan B1', 'Program B', null, null);
    await insMaster('subkegiatan', 'Sub B1', 'Program B', 'Kegiatan B1', null);
    await insMaster('uraian_ssk', 'Uraian B1', 'Program B', 'Kegiatan B1', 'Sub B1');

    const jalurA = { nama: 'Uraian A1', program_ref: 'Program A', kegiatan_ref: 'Kegiatan A1', subkegiatan_ref: 'Sub A1' };
    const tolak = async (fn: () => Promise<unknown>) => { try { await fn(); return null; } catch (e) { return e as Error; } };

    // 1) Id yang tidak ada / milik jalur lain ditolak di pratinjau DAN penulisan.
    const e1 = await tolak(() => MU.ubahMasterMenjalar(uraianA1, { ...jalurA, renaksi_indikator_id: 9999999 }, { userId, dry: true, gabung: false }));
    ok('D1 id indikator tidak ada ditolak (KinerjaMasterTolakError)', e1 instanceof MU.KinerjaMasterTolakError, String(e1));
    const e2 = await tolak(() => MU.ubahMasterMenjalar(uraianA1, { ...jalurA, renaksi_indikator_id: indProgB }, { userId, dry: false, gabung: false }));
    ok('D2 id indikator jalur lain ditolak saat tulis', e2 instanceof MU.KinerjaMasterTolakError, String(e2));
    ok('D3 penanda di DB tetap kosong setelah penolakan', await n('SELECT COUNT(*) AS n FROM kinerja_master WHERE id = ? AND renaksi_indikator_id IS NOT NULL', [uraianA1]) === 0);

    // 2) Penanda hanya untuk uraian_ssk — baris kegiatan menolak.
    const e3 = await tolak(() => MU.ubahMasterMenjalar(kegA1, { nama: 'Kegiatan A1', program_ref: 'Program A', renaksi_indikator_id: indKegA1 }, { userId, dry: true, gabung: false }));
    ok('D4 penanda pada baris non-uraian_ssk ditolak', e3 instanceof MU.KinerjaMasterTolakError, String(e3));

    // 3) Id jalur sendiri diterima & tersimpan; laporan indikator_dari/ke benar.
    const h1 = await MU.ubahMasterMenjalar(uraianA1, { ...jalurA, renaksi_indikator_id: indSubA1 }, { userId, dry: false, gabung: false });
    ok('D5 penanda valid tersimpan: indikator_ke = id, dari = null, tidak dibersihkan',
      h1.indikator_ke === indSubA1 && h1.indikator_dari === null && h1.indikator_dibersihkan === false, JSON.stringify(h1));
    ok('D6 DB menyimpan renaksi_indikator_id', await n('SELECT COUNT(*) AS n FROM kinerja_master WHERE id = ? AND renaksi_indikator_id = ?', [uraianA1, indSubA1]) === 1);
    // Tahap 2 rollup: tanda baru non-sub-kegiatan ditolak bila sub kegiatan punya indikator.
    const e7 = await tolak(() => MU.ubahMasterMenjalar(uraianA1, { ...jalurA, renaksi_indikator_id: indKegA1 }, { userId, dry: true, gabung: false }));
    ok('D7 ubah tag ke indikator kegiatan ditolak saat sub kegiatan punya indikator',
      e7 instanceof MU.KinerjaMasterTolakError && await n('SELECT COUNT(*) AS n FROM kinerja_master WHERE id = ? AND renaksi_indikator_id = ?', [uraianA1, indSubA1]) === 1);
    // Tag lama level atas yang tidak diubah tetap diterima saat edit kolom lain.
    await k.query('UPDATE kinerja_master SET renaksi_indikator_id = ? WHERE id = ?', [indProgA, uraianA1]);
    const hLama = await MU.ubahMasterMenjalar(uraianA1, {
      ...jalurA, nama: 'Uraian A1 (lama)', renaksi_indikator_id: indProgA,
    }, { userId, dry: true, gabung: false });
    ok('D7b tag lama level Program tetap diterima selama tidak diubah & jalurnya sama',
      hLama.indikator_ke === indProgA && hLama.indikator_dari === indProgA && hLama.indikator_dibersihkan === false,
      JSON.stringify(hLama));
    await k.query('UPDATE kinerja_master SET renaksi_indikator_id = ? WHERE id = ?', [indSubA1, uraianA1]);

    // 4) Pindah induk ke Program B: penanda lama (Sub A1) tidak cocok → dikosongkan + dilaporkan.
    const h2 = await MU.ubahMasterMenjalar(uraianA1, {
      nama: 'Uraian A1', program_ref: 'Program B', kegiatan_ref: 'Kegiatan B1', subkegiatan_ref: 'Sub B1',
    }, { userId, dry: false, gabung: false });
    ok('D8 pindah induk mengosongkan penanda dan melapor indikator_dibersihkan',
      h2.indikator_dibersihkan === true && h2.indikator_ke === null && h2.indikator_dari === indSubA1, JSON.stringify(h2));
    ok('D9 DB penanda jadi NULL setelah pindah induk', await n('SELECT COUNT(*) AS n FROM kinerja_master WHERE id = ? AND renaksi_indikator_id IS NULL', [uraianA1]) === 1);

    // 5) Default hanya untuk entitas berindikator tunggal.
    const DK = await import('../lib/data/kinerja-indikator');
    await insMaster('program', 'Program C', null, null, null);
    await insMaster('kegiatan', 'Kegiatan C1', 'Program C', null, null);
    await insMaster('subkegiatan', 'Sub C1', 'Program C', 'Kegiatan C1', null);
    const uraianC1 = await insMaster('uraian_ssk', 'Uraian C1', 'Program C', 'Kegiatan C1', 'Sub C1');
    const indSubC1 = await insRenaksi('sub-kegiatan', 'Program C', 'Kegiatan C1', 'Sub C1', 'Indikator Sub Tunggal C');
    // Program D punya dua indikator → barisnya TIDAK boleh diisi default (orang memilih sendiri).
    await insMaster('program', 'Program D', null, null, null);
    await insMaster('kegiatan', 'Kegiatan D1', 'Program D', null, null);
    await insMaster('subkegiatan', 'Sub D1', 'Program D', 'Kegiatan D1', null);
    const uraianD1 = await insMaster('uraian_ssk', 'Uraian D1', 'Program D', 'Kegiatan D1', 'Sub D1');
    await insRenaksi('program', 'Program D', null, null, 'Indikator Program D');
    await insRenaksi('kegiatan', 'Program D', 'Kegiatan D1', null, 'Indikator Kegiatan D1');
    const DB = await import('../lib/data/db');
    const diisi = await DK.isiDefaultIndikatorRenaksi(DB.sql, TAHUN);
    ok('D10 default mengisi baris berindikator sub kegiatan tunggal (Sub C1)',
      diisi >= 1 && await n('SELECT COUNT(*) AS n FROM kinerja_master WHERE id = ? AND renaksi_indikator_id = ?', [uraianC1, indSubC1]) === 1, String(diisi));
    ok('D11 baris bercabang (Program D, 2 indikator) dibiarkan kosong',
      await n('SELECT COUNT(*) AS n FROM kinerja_master WHERE id = ? AND renaksi_indikator_id IS NULL', [uraianD1]) === 1);

    // Tahap 1 rollup: simpan borongan Tautan Induk memakai validasi & gembok tahun yang sama.
    const RA = await import('../lib/data/rencana-aksi');
    const tTautan = await RA.simpanTautanInduk(Number(TAHUN), [{ id: indSubA1, induk_indikator_id: indKegA1 }], userId);
    ok('D13 simpanTautanInduk menautkan sub kegiatan ke indikator kegiatan',
      tTautan.diubah === 1 && await n('SELECT COUNT(*) AS n FROM rencana_aksi WHERE id = ? AND induk_indikator_id = ?', [indSubA1, indKegA1]) === 1);
    const e13 = await tolak(() => RA.simpanTautanInduk(Number(TAHUN), [{ id: indSubA1, induk_indikator_id: indProgB }], userId));
    ok('D14 tautan induk beda entitas ditolak & tidak menulis',
      e13 instanceof RA.RaIndukIndikatorError && await n('SELECT COUNT(*) AS n FROM rencana_aksi WHERE id = ? AND induk_indikator_id = ?', [indSubA1, indKegA1]) === 1);

    // Mode timpa: penanda lama yang berbeda ikut diganti; tanpa `timpa` dibiarkan.
    await k.query('UPDATE kinerja_master SET renaksi_indikator_id = ? WHERE id = ?', [indProgB, uraianC1]);
    const tanpaTimpa = await DK.isiDefaultIndikatorRenaksi(DB.sql, TAHUN);
    ok('D15 tanpa timpa: penanda lama yang berbeda dibiarkan',
      await n('SELECT COUNT(*) AS n FROM kinerja_master WHERE id = ? AND renaksi_indikator_id = ?', [uraianC1, indProgB]) === 1, String(tanpaTimpa));
    const calonTimpa = await DK.calonDefaultIndikatorRenaksi(TAHUN, DB.sql, true);
    ok('D15b pratinjau timpa menyebut baris yang akan ditimpa beserta penanda lamanya',
      calonTimpa.some(c => c.id === uraianC1 && c.lama === indProgB && c.indikatorId === indSubC1));
    const ditimpa = await DK.isiDefaultIndikatorRenaksi(DB.sql, TAHUN, true);
    ok('D16 timpa: penanda lama berbeda diganti ke indikator jalurnya',
      ditimpa >= 1 && await n('SELECT COUNT(*) AS n FROM kinerja_master WHERE id = ? AND renaksi_indikator_id = ?', [uraianC1, indSubC1]) === 1, String(ditimpa));

    // Pasangan eksplisit hasil impor Excel (soft-FK L68: indikator harus ada di tahun itu).
    const diterapkan = await DB.withTransaction(async ({ tx }) =>
      DK.isiPasanganIndikator(tx, TAHUN, [{ id: uraianD1, indikator_id: indSubC1 }]));
    ok('D17 pasangan eksplisit diterapkan ke Master uraian_ssk',
      diterapkan === 1 && await n('SELECT COUNT(*) AS n FROM kinerja_master WHERE id = ? AND renaksi_indikator_id = ?', [uraianD1, indSubC1]) === 1);
    const e17 = await tolak(() => DB.withTransaction(async ({ tx }) =>
      DK.isiPasanganIndikator(tx, TAHUN, [{ id: uraianD1, indikator_id: 9999999 }])));
    ok('D18 pasangan dengan indikator tak ada ditolak & tidak menulis',
      e17 instanceof DK.IndikatorRenaksiTidakSahError
      && await n('SELECT COUNT(*) AS n FROM kinerja_master WHERE id = ? AND renaksi_indikator_id = ?', [uraianD1, indSubC1]) === 1);
  } finally {
    await bersih();
    const sisa = await n(`SELECT (SELECT COUNT(*) FROM kinerja_master WHERE tahun = ?) + (SELECT COUNT(*) FROM rencana_aksi WHERE tahun = ?)
      + (SELECT COUNT(*) FROM blud_locks WHERE (entity IN ('kinerja_master','RA_TAHUN') AND key_id = ?)
        OR (entity IN ('kinerja_versi_ssk','kinerja_realisasi') AND key_id LIKE ?)) AS n`, [TAHUN, Number(TAHUN), TAHUN, `${TAHUN}:%`]);
    ok('D12 kotak pasir 2098 bersih kembali', sisa === 0, String(sisa));
    await k.end();
  }
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`);
if (gagal.length) { console.error(gagal.join('\n')); process.exit(1); }
process.exit(0);
