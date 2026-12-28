// scripts/test-kinerja-race-kelompok.mts — balapan hapus kelompok rekening × Simpan Rekening/RKO.
// Jalankan: npx tsx --env-file=.env.local scripts/test-kinerja-race-kelompok.mts
// MySQL kotak pasir tahun 2098; membersihkan datanya sendiri di awal dan akhir.

import mysql from 'mysql2/promise';
import { sql } from '../lib/data/db';
import {
  saveRekeningBatch, saveSskBatch, KinerjaKelompokRekeningTidakAdaError,
} from '../lib/data/kinerja';
import {
  createKelompokRekeningRow, deleteKelompokRekeningRow, getKelompokRekeningRows,
} from '../lib/data/kinerja-kelompok-rekening';

const TAHUN = '2098';
const SUMBER = 'GAJI' as const;
let lulus = 0;
const gagal: string[] = [];
const cek = (nama: string, syarat: boolean, catatan = '') => {
  if (syarat) { lulus++; console.log(`  ok    ${nama}`); }
  else { gagal.push(nama); console.log(`  GAGAL ${nama}${catatan ? ` — ${catatan}` : ''}`); }
};
const tidur = (ms: number) => new Promise(r => setTimeout(r, ms));

const cfg = {
  host: process.env.MYSQL_HOST ?? 'localhost',
  port: Number(process.env.MYSQL_PORT ?? 3306),
  user: process.env.MYSQL_USER,
  password: process.env.MYSQL_PASSWORD,
  database: process.env.MYSQL_DATABASE,
  allowPublicKeyRetrieval: true,
};

async function bersih() {
  await sql`DELETE FROM kinerja_riwayat_simpan WHERE tahun = ${TAHUN}`;
  await sql`DELETE FROM kinerja_rekening WHERE tahun = ${TAHUN}`;
  await sql`DELETE FROM kinerja_ssk WHERE tahun = ${TAHUN}`;
  await sql`DELETE FROM kinerja_kelompok_rekening WHERE tahun = ${TAHUN}`;
  await sql`DELETE FROM kinerja_bulan_tutup WHERE tahun = ${TAHUN}`;
  await sql`DELETE FROM kinerja_realisasi WHERE tahun = ${TAHUN}`;
  // L92: kunci uji tahun kotak pasir saja, bukan seluruh entity.
  await sql`DELETE FROM blud_locks
    WHERE (entity = 'RA_TAHUN' AND key_id = ${TAHUN})
       OR (entity IN ('kinerja_versi_ssk', 'kinerja_realisasi') AND key_id = ${`${TAHUN}:${SUMBER}`})
       OR (entity = 'kinerja_ssk' AND key_id LIKE ${`${TAHUN}:${SUMBER}:%`})`;
}

async function jumlahWaitTabel(c: mysql.Connection, tabel: string): Promise<number> {
  const [r] = await c.query(
    `SELECT COUNT(*) AS n
       FROM performance_schema.data_lock_waits w
       JOIN performance_schema.data_locks l
         ON l.ENGINE_LOCK_ID = w.REQUESTING_ENGINE_LOCK_ID
      WHERE l.OBJECT_SCHEMA = DATABASE() AND l.OBJECT_NAME = ?`,
    [tabel]) as unknown as [Array<{ n: number }>];
  return Number(r[0]?.n ?? 0);
}

async function tungguWaitTabel(c: mysql.Connection, tabel: string, minimal = 1, ms = 5000): Promise<boolean> {
  const batas = Date.now() + ms;
  while (Date.now() < batas) {
    if (await jumlahWaitTabel(c, tabel) >= minimal) return true;
    await tidur(50);
  }
  return false;
}

const bulanNol = { jan: 0, feb: 0, mar: 0, apr: 0, mei: 0, jun: 0, jul: 0, agu: 0, sep: 0, okt: 0, nov: 0, des: 0 };

function barisRekening(kelId: number) {
  return [{
    uraian: 'UJI RACE REKENING', uraian_ssk: 'UJI SSK', sumber_anggaran: 'APBD',
    program: 'PROG UJI', kegiatan: 'KEG UJI', subkegiatan: 'SUB UJI',
    kelompok_rekening_id: kelId, volume: 1, satuan: 'Unit', harga_satuan: 1000,
    jumlah: 1000, jumlah_manual: false,
  }];
}

function barisRko(kelId: number, canonical = 'UJI-RACE-RKO-1') {
  return [{
    canonical_id: canonical, uraian_ssk: 'UJI SSK', uraian: 'UJI RACE RKO',
    program: 'PROG UJI', kegiatan: 'KEG UJI', subkegiatan: 'SUB UJI',
    kelompok_belanja_id: null, kelompok_rekening_id: kelId,
    volume: 1, satuan: 'Unit', harga_satuan: 1000, jumlah: 1000, jumlah_manual: false,
    pagu: 1000, months: bulanNol, months_pct: bulanNol, total: 0, total_pct: 0,
    is_nullified: false, urut: 1,
  }];
}

async function main() {
  await bersih();
  const c = await mysql.createConnection({ ...cfg, multipleStatements: false });
  const [u] = await c.query('SELECT id FROM users LIMIT 1') as unknown as [Array<{ id: number }>];
  if (!u[0]) throw new Error('Tidak ada user untuk uji.');
  const uid = Number(u[0].id);
  await c.query('SET SESSION innodb_lock_wait_timeout = 10');

  try {
    // ── 1. Simpan Rekening memegang FOR SHARE, Hapus menunggu ───────────────────
    console.log('\n1. Simpan Rekening × Hapus kelompok (validasi Simpan lebih dulu)');
    await bersih();
    {
      const kelId = await createKelompokRekeningRow(TAHUN, SUMBER, 'UJI RACE REKENING 1', null, null, uid);
      await c.beginTransaction();
      // Gap lock pada insert riwayat: Simpan tertahan SESUDAH validasi kelompok (FOR SHARE).
      await c.query(
        `SELECT id FROM kinerja_riwayat_simpan
          WHERE jenis = ? AND tahun = ? AND sumber = ? FOR UPDATE`,
        ['REKENING', TAHUN, SUMBER]);
      let simpanSelesai = false;
      const janjiSimpan = saveRekeningBatch(TAHUN, SUMBER, barisRekening(kelId) as never, uid, false, false, null)
        .then(r => ({ ok: true as const, rows: r.rows }))
        .catch(e => ({ ok: false as const, galat: e as Error }))
        .finally(() => { simpanSelesai = true; });

      // Simpan tertahan di INSERT riwayat; belum ada baris rekening yang ditulis,
      // jadi S-lock yang dipegangnya pasti berasal dari validasi FOR SHARE.
      const simpanMenunggu = await tungguWaitTabel(c, 'kinerja_riwayat_simpan', 1, 4000);
      cek('1a Simpan Rekening tertahan sesudah validasi kelompok', simpanMenunggu && !simpanSelesai);

      let hapusSelesai = false;
      const janjiHapus = deleteKelompokRekeningRow(kelId)
        .then(r => ({ ok: true as const, hasil: r }))
        .catch(e => ({ ok: false as const, galat: e as Error }))
        .finally(() => { hapusSelesai = true; });

      const hapusMenunggu = await tungguWaitTabel(c, 'kinerja_kelompok_rekening', 1, 4000);
      cek('1b Hapus kelompok menunggu FOR SHARE kelompok', hapusMenunggu && !hapusSelesai && !simpanSelesai);
      cek('1c Sebelum dilepas, kelompok masih ada', (await getKelompokRekeningRows(TAHUN, SUMBER)).some(k => k.id === kelId));

      await c.commit();
      const [hs, hh] = await Promise.all([janjiSimpan, janjiHapus]);
      cek('1d Simpan Rekening berhasil', hs.ok, hs.ok ? '' : String(hs.galat));
      cek('1e Hapus kelompok berhasil', hh.ok, hh.ok ? '' : String(hh.galat));

      const [rows] = await c.query('SELECT kelompok_rekening_id FROM kinerja_rekening WHERE tahun = ? AND sumber = ?', [TAHUN, SUMBER]) as unknown as [Array<{ kelompok_rekening_id: number | null }>];
      const [kel] = await c.query('SELECT COUNT(*) AS n FROM kinerja_kelompok_rekening WHERE id = ?', [kelId]) as unknown as [Array<{ n: number }>];
      cek('1f Baris tersimpan dan dilepas jadi tanpa kelompok (FK SET NULL)',
        rows.length === 1 && rows[0].kelompok_rekening_id === null, JSON.stringify(rows));
      cek('1g Kelompok sudah terhapus', Number(kel[0]?.n ?? 0) === 0);
    }

    // ── 2. Simpan RKO memegang FOR SHARE, Hapus menunggu ────────────────────────
    console.log('\n2. Simpan RKO × Hapus kelompok (validasi Simpan lebih dulu)');
    await bersih();
    {
      const kelId = await createKelompokRekeningRow(TAHUN, SUMBER, 'UJI RACE RKO 2', null, null, uid);
      await c.beginTransaction();
      await c.query(
        `SELECT id FROM kinerja_riwayat_simpan
          WHERE jenis = ? AND tahun = ? AND sumber = ? FOR UPDATE`,
        ['SSK', TAHUN, SUMBER]);

      let simpanSelesai = false;
      const janjiSimpan = saveSskBatch(TAHUN, SUMBER, barisRko(kelId) as never, uid, 'MURNI', 0, undefined, false, false, null)
        .then(r => ({ ok: true as const, rows: r }))
        .catch(e => ({ ok: false as const, galat: e as Error }))
        .finally(() => { simpanSelesai = true; });

      // Simpan RKO menulis baris anak lalu tertahan di INSERT riwayat; Hapus
      // menunggu kunci kelompok (FOR SHARE validasi / FK baris anak yang baru ditulis).
      const simpanMenunggu = await tungguWaitTabel(c, 'kinerja_riwayat_simpan', 1, 4000);
      cek('2a Simpan RKO tertahan sesudah validasi kelompok', simpanMenunggu && !simpanSelesai);

      let hapusSelesai = false;
      const janjiHapus = deleteKelompokRekeningRow(kelId)
        .then(r => ({ ok: true as const, hasil: r }))
        .catch(e => ({ ok: false as const, galat: e as Error }))
        .finally(() => { hapusSelesai = true; });

      const hapusMenunggu = await tungguWaitTabel(c, 'kinerja_kelompok_rekening', 1, 4000);
      cek('2b Hapus kelompok menunggu Simpan RKO', hapusMenunggu && !hapusSelesai && !simpanSelesai);

      await c.commit();
      const [hs, hh] = await Promise.all([janjiSimpan, janjiHapus]);
      cek('2c Simpan RKO berhasil', hs.ok, hs.ok ? '' : String(hs.galat));
      cek('2d Hapus kelompok berhasil', hh.ok, hh.ok ? '' : String(hh.galat));

      const [rows] = await c.query('SELECT kelompok_rekening_id FROM kinerja_ssk WHERE tahun = ? AND sumber = ?', [TAHUN, SUMBER]) as unknown as [Array<{ kelompok_rekening_id: number | null }>];
      const [kel] = await c.query('SELECT COUNT(*) AS n FROM kinerja_kelompok_rekening WHERE id = ?', [kelId]) as unknown as [Array<{ n: number }>];
      cek('2e Baris RKO tersimpan dan dilepas jadi tanpa kelompok (FK SET NULL)',
        rows.length === 1 && rows[0].kelompok_rekening_id === null, JSON.stringify(rows));
      cek('2f Kelompok sudah terhapus', Number(kel[0]?.n ?? 0) === 0);
    }

    // ── 3. Hapus menang lebih dulu → Simpan Rekening ditolak rapi ───────────────
    console.log('\n3. Hapus Rekening lebih dulu × Simpan Rekening');
    await bersih();
    {
      const kelId = await createKelompokRekeningRow(TAHUN, SUMBER, 'UJI RACE REKENING 3', null, null, uid);
      await c.beginTransaction();
      await c.query('SELECT id FROM kinerja_kelompok_rekening WHERE id = ? FOR UPDATE', [kelId]);

      let simpanSelesai = false;
      const janjiSimpan = saveRekeningBatch(TAHUN, SUMBER, barisRekening(kelId) as never, uid, false, false, null)
        .then(r => ({ ok: true as const, rows: r.rows }))
        .catch(e => ({ ok: false as const, galat: e as Error }))
        .finally(() => { simpanSelesai = true; });

      const simpanMenunggu = await tungguWaitTabel(c, 'kinerja_kelompok_rekening', 1, 4000);
      cek('3a Simpan Rekening menunggu kunci kelompok yang dipegang Hapus', simpanMenunggu && !simpanSelesai);

      await c.query('DELETE FROM kinerja_kelompok_rekening WHERE id = ?', [kelId]);
      await c.commit();

      const hs = await janjiSimpan;
      cek('3b Simpan Rekening ditolak KinerjaKelompokRekeningTidakAdaError',
        !hs.ok && hs.galat instanceof KinerjaKelompokRekeningTidakAdaError, hs.ok ? 'berhasil' : String(hs.galat));
      const [rows] = await c.query('SELECT COUNT(*) AS n FROM kinerja_rekening WHERE tahun = ? AND sumber = ?', [TAHUN, SUMBER]) as unknown as [Array<{ n: number }>];
      cek('3c Tidak ada baris rekening yang tertulis', Number(rows[0]?.n ?? 0) === 0);
    }

    // ── 4. Hapus menang lebih dulu → Simpan RKO ditolak rapi ────────────────────
    console.log('\n4. Hapus RKO lebih dulu × Simpan RKO');
    await bersih();
    {
      const kelId = await createKelompokRekeningRow(TAHUN, SUMBER, 'UJI RACE RKO 4', null, null, uid);
      await c.beginTransaction();
      await c.query('SELECT id FROM kinerja_kelompok_rekening WHERE id = ? FOR UPDATE', [kelId]);

      let simpanSelesai = false;
      const janjiSimpan = saveSskBatch(TAHUN, SUMBER, barisRko(kelId, 'UJI-RACE-RKO-4') as never, uid, 'MURNI', 0, undefined, false, false, null)
        .then(r => ({ ok: true as const, rows: r }))
        .catch(e => ({ ok: false as const, galat: e as Error }))
        .finally(() => { simpanSelesai = true; });

      const simpanMenunggu = await tungguWaitTabel(c, 'kinerja_kelompok_rekening', 1, 4000);
      cek('4a Simpan RKO menunggu kunci kelompok yang dipegang Hapus', simpanMenunggu && !simpanSelesai);

      await c.query('DELETE FROM kinerja_kelompok_rekening WHERE id = ?', [kelId]);
      await c.commit();

      const hs = await janjiSimpan;
      cek('4b Simpan RKO ditolak KinerjaKelompokRekeningTidakAdaError',
        !hs.ok && hs.galat instanceof KinerjaKelompokRekeningTidakAdaError, hs.ok ? 'berhasil' : String(hs.galat));
      const [rows] = await c.query('SELECT COUNT(*) AS n FROM kinerja_ssk WHERE tahun = ? AND sumber = ?', [TAHUN, SUMBER]) as unknown as [Array<{ n: number }>];
      cek('4c Tidak ada baris RKO yang tertulis', Number(rows[0]?.n ?? 0) === 0);
    }
  } finally {
    await c.rollback().catch(() => {});
    await c.end().catch(() => {});
    await bersih();
  }

  const cekBersih = await mysql.createConnection({ ...cfg, multipleStatements: false });
  const [sisa] = await cekBersih.query(
    `SELECT
       (SELECT COUNT(*) FROM kinerja_rekening WHERE tahun = ?) +
       (SELECT COUNT(*) FROM kinerja_ssk WHERE tahun = ?) +
       (SELECT COUNT(*) FROM kinerja_riwayat_simpan WHERE tahun = ?) +
       (SELECT COUNT(*) FROM kinerja_kelompok_rekening WHERE tahun = ?) +
       (SELECT COUNT(*) FROM kinerja_bulan_tutup WHERE tahun = ?) +
       (SELECT COUNT(*) FROM kinerja_realisasi WHERE tahun = ?) AS n`,
    [TAHUN, TAHUN, TAHUN, TAHUN, TAHUN, TAHUN]) as unknown as [Array<{ n: number }>];
  const [sisaLock] = await cekBersih.query(
    `SELECT COUNT(*) AS n FROM blud_locks
      WHERE (entity = 'RA_TAHUN' AND key_id = ?)
         OR (entity IN ('kinerja_versi_ssk','kinerja_realisasi') AND key_id = ?)
         OR (entity = 'kinerja_ssk' AND key_id LIKE ?)`,
    [TAHUN, `${TAHUN}:${SUMBER}`, `${TAHUN}:${SUMBER}:%`]) as unknown as [Array<{ n: number }>];
  await cekBersih.end();
  cek('Bersih: nol sisa baris uji di tahun kotak pasir', Number(sisa[0]?.n ?? 0) === 0, String(sisa[0]?.n));
  cek('Bersih: nol sisa kunci uji di blud_locks', Number(sisaLock[0]?.n ?? 0) === 0, String(sisaLock[0]?.n));

  console.log(`\n${lulus} lulus, ${gagal.length} gagal`);
  if (gagal.length) console.log(gagal.map(g => `  - ${g}`).join('\n'));
  process.exit(gagal.length ? 1 : 0);
}

await main();
