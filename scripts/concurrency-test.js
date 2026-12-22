#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports */
// scripts/concurrency-test.js — Audit Fase A (race konklusif, app-wide).
// Uji race di LAPISAN DB: mirror persis urutan query endpoint, jalankan N transaksi
// paralel, cek invarian. Data uji ber-prefix __racetest_ + auto-cleanup.
//
// USAGE: node scripts/concurrency-test.js
// AMAN: hanya menyentuh row ber-prefix __racetest_ / role __RACETEST_ROLE. Cleanup di akhir.

const fs = require('fs');
const path = require('path');

function loadEnv() {
  const p = path.join(process.cwd(), '.env.local');
  const txt = fs.readFileSync(p, 'utf8');
  for (const line of txt.split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i === -1) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (!(k in process.env)) process.env[k] = v;
  }
}
loadEnv();

const ROLE_QUOTA = 3;
const MAX_LOGIN_ATTEMPTS = 5;
const TEST_ROLE = '__RACETEST_ROLE';
const PREFIX = '__racetest_';

let mysql;
try { mysql = require('mysql2/promise'); }
catch { console.error('[FATAL] mysql2 belum terinstall.'); process.exit(1); }

if (process.env.MYSQL_PASSWORD === undefined) {
  console.error('[FATAL] MYSQL_PASSWORD belum di-set di .env.local.');
  process.exit(1);
}

const cfg = {
  host: process.env.MYSQL_HOST || 'localhost',
  port: parseInt(process.env.MYSQL_PORT || '3306', 10),
  user: process.env.MYSQL_USER || 'root',
  password: process.env.MYSQL_PASSWORD,
  database: process.env.MYSQL_DATABASE || 'prima_db',
  timezone: '+07:00',
};

const DUMMY_HASH = '$2a$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/LewKyqnM1KFMoTM.K';
const results = [];
function record(name, pass, detail) {
  results.push({ name, pass, detail });
  console.log(`${pass ? '✅ PASS' : '❌ FAIL'} — ${name}\n        ${detail}`);
}

async function cleanup(pool) {
  await pool.query(`DELETE FROM users WHERE role = ? OR username LIKE ?`, [TEST_ROLE, PREFIX + '%']);
  await pool.query(`DELETE FROM blud_locks WHERE entity LIKE ?`, [PREFIX + '%']);
  // Realisasi BLUD (T7/T8) — alokasi dulu, baru tx (FK), baru baris anggaran & lock pagu.
  await pool.query(`DELETE FROM blud_realisasi_alokasi WHERE anggaran_key LIKE ?`, [PREFIX + '%']);
  await pool.query(`DELETE FROM blud_realisasi_tx WHERE uraian LIKE ?`, [PREFIX + '%']);
  await pool.query(`DELETE FROM dpa_blud WHERE anggaran_key LIKE ?`, [PREFIX + '%']);
  await pool.query(`DELETE FROM blud_locks WHERE key_id LIKE ?`, ['%' + PREFIX + '%']);
  // Periode BLUD (T9) — tak punya kolom teks untuk di-prefix, jadi dibatasi
  // TAHUN KOTAK PASIR 2099 yang memang sudah jadi kesepakatan di seluruh repo.
  await pool.query(`DELETE FROM blud_periode WHERE tahun_anggaran = ?`, [R_TAHUN]);
  await pool.query(`DELETE FROM blud_locks WHERE entity = ? AND key_id = ?`, [PERIODE_ENTITY, String(R_TAHUN)]);
  // Izin menu (T10) — peran uji saja; peran asli tidak pernah disentuh.
  await pool.query(`DELETE FROM menu_role_access WHERE role = ?`, [TEST_ROLE]);
  await pool.query(`DELETE FROM blud_locks WHERE entity = ? AND key_id = ?`, [IZIN_ENTITY, IZIN_KEY]);
  // Kinerja SSK (T6) — tahun kotak pasir 9999; gembok dibatasi key_id, entity-nya dipakai data asli.
  await pool.query(`DELETE FROM kinerja_ssk WHERE tahun = ?`, [KIN_TAHUN]);
  await pool.query(`DELETE FROM blud_locks WHERE entity = ? AND key_id = ?`, [KIN_ENTITY, KIN_KEY]);
}

// Mirror login-fail ATOMIK (fix V3-5): satu statement increment + conditional lock.
async function failLoginAtomic(pool, userId) {
  await pool.query(
    `UPDATE users
       SET failed_attempts = failed_attempts + 1,
           locked_until = IF(failed_attempts >= ?, DATE_ADD(NOW(), INTERVAL 15 MINUTE), locked_until)
     WHERE id = ?`,
    [MAX_LOGIN_ATTEMPTS, userId]
  );
}
async function testLockoutAtomic(pool) {
  await cleanup(pool);
  await pool.query(`INSERT INTO users (username, email, password_hash, role, status, failed_attempts) VALUES (?, ?, ?, ?, 'AKTIF', 0)`,
    [`${PREFIX}lock2`, `${PREFIX}lock2@t.local`, DUMMY_HASH, TEST_ROLE]);
  const [r] = await pool.query(`SELECT id FROM users WHERE username = ?`, [`${PREFIX}lock2`]);
  const id = r[0].id;
  const N = 8;
  await Promise.all(Array.from({ length: N }, () => failLoginAtomic(pool, id)));
  const [f] = await pool.query(`SELECT failed_attempts, locked_until FROM users WHERE id = ?`, [id]);
  return { attempts: Number(f[0].failed_attempts), locked: !!f[0].locked_until, N };
}

// Mirror BLUD save (L51): assertBludVersion (SELECT version [FOR UPDATE], cek == expected) -> bump.
async function bludSave(pool, entity, keyId, expected, useForUpdate) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const lock = useForUpdate ? 'FOR UPDATE' : '';
    const [rows] = await conn.query(
      `SELECT version FROM blud_locks WHERE entity = ? AND key_id = ? ${lock}`, [entity, keyId]
    );
    const current = Number(rows[0]?.version ?? 0);
    if (current !== expected) { await conn.rollback(); return 'conflict'; }
    await new Promise(r => setTimeout(r, 15)); // window race (mirror DELETE+bulkInsert)
    await conn.query(
      `INSERT INTO blud_locks (entity, key_id, version) VALUES (?, ?, 1)
       ON DUPLICATE KEY UPDATE version = version + 1`, [entity, keyId]
    );
    await conn.commit();
    return 'saved';
  } catch (e) { await conn.rollback(); throw e; }
  finally { conn.release(); }
}
async function testBludLock(pool, useForUpdate) {
  await pool.query(`DELETE FROM blud_locks WHERE entity LIKE ?`, [PREFIX + '%']);
  const entity = `${PREFIX}dpa`, keyId = '2099-01-01';
  await pool.query(`INSERT INTO blud_locks (entity, key_id, version) VALUES (?, ?, 0)`, [entity, keyId]);
  const out = await Promise.all([0, 0, 0].map(() => bludSave(pool, entity, keyId, 0, useForUpdate)));
  const saved = out.filter(x => x === 'saved').length;
  const [v] = await pool.query(`SELECT version FROM blud_locks WHERE entity = ? AND key_id = ?`, [entity, keyId]);
  return { saved, conflict: out.length - saved, version: Number(v[0].version) };
}

async function seedUsers(pool, { aktif, menunggu }) {
  await cleanup(pool);
  const rows = [];
  for (let i = 0; i < aktif; i++) rows.push([`${PREFIX}aktif_${i}`, `${PREFIX}aktif_${i}@t.local`, DUMMY_HASH, TEST_ROLE, 'AKTIF']);
  for (let i = 0; i < menunggu; i++) rows.push([`${PREFIX}wait_${i}`, `${PREFIX}wait_${i}@t.local`, DUMMY_HASH, TEST_ROLE, 'MENUNGGU']);
  await pool.query(`INSERT INTO users (username, email, password_hash, role, status) VALUES ?`, [rows]);
  const [ids] = await pool.query(`SELECT id, status FROM users WHERE role = ? ORDER BY id`, [TEST_ROLE]);
  return ids;
}

// Mirror verify-email activation: COUNT AKTIF [FOR UPDATE] -> if < quota set AKTIF.
async function activate(pool, userId, useForUpdate) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const lock = useForUpdate ? 'FOR UPDATE' : '';
    const [c] = await conn.query(
      `SELECT COUNT(*) AS cnt FROM users WHERE role = ? AND status = 'AKTIF' ${lock}`,
      [TEST_ROLE]
    );
    const cnt = Number(c[0].cnt);
    if (cnt < ROLE_QUOTA) {
      // jeda kecil untuk memperlebar window race (mensimulasikan latency app)
      await new Promise(r => setTimeout(r, 15));
      await conn.query(`UPDATE users SET status = 'AKTIF' WHERE id = ?`, [userId]);
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

async function testQuota(pool, useForUpdate) {
  const seeded = await seedUsers(pool, { aktif: 2, menunggu: 5 }); // 2 AKTIF + 5 mau aktivasi, quota 3
  const waiters = seeded.filter(r => r.status === 'MENUNGGU').map(r => r.id);
  await Promise.all(waiters.map(id => activate(pool, id, useForUpdate)));
  const [c] = await pool.query(`SELECT COUNT(*) AS cnt FROM users WHERE role = ? AND status = 'AKTIF'`, [TEST_ROLE]);
  return Number(c[0].cnt);
}

// Mirror generateNoUsulan + INSERT race: dua insert no_usulan sama -> UNIQUE harus tolak satu.
async function testNoUsulanUnique(pool) {
  // pakai tabel users.username (ada UNIQUE) sebagai proxy aman untuk uji constraint-race,
  // tanpa menyentuh usulan_headers real. Invarian: 2 insert username sama -> 1 sukses, 1 ER_DUP_ENTRY.
  const uname = `${PREFIX}dup_${Date.now()}`;
  const ins = () => pool.query(
    `INSERT INTO users (username, email, password_hash, role, status) VALUES (?, ?, ?, ?, 'MENUNGGU')`,
    [uname, `${uname}_${Math.random()}@t.local`, DUMMY_HASH, TEST_ROLE]
  );
  const settled = await Promise.allSettled([ins(), ins(), ins()]);
  const ok = settled.filter(s => s.status === 'fulfilled').length;
  const dup = settled.filter(s => s.status === 'rejected' && /ER_DUP_ENTRY|Duplicate/i.test(String(s.reason && s.reason.code || s.reason))).length;
  return { ok, dup, total: settled.length };
}

// Mirror login-fail (route saat ini): SELECT failed_attempts -> hitung +1 di JS -> UPDATE.
// Baca-lalu-tulis non-atomik → rawan lost-update saat banyak gagal-login barengan.
async function failLoginOnce(pool, userId) {
  const conn = await pool.getConnection();
  try {
    const [u] = await conn.query(`SELECT failed_attempts FROM users WHERE id = ?`, [userId]);
    const newAttempts = (Number(u[0].failed_attempts) || 0) + 1;
    await new Promise(r => setTimeout(r, 10)); // window race (mirror latency bcrypt compare)
    if (newAttempts >= MAX_LOGIN_ATTEMPTS) {
      await conn.query(`UPDATE users SET failed_attempts = ?, locked_until = DATE_ADD(NOW(), INTERVAL 15 MINUTE) WHERE id = ?`, [newAttempts, userId]);
    } else {
      await conn.query(`UPDATE users SET failed_attempts = ? WHERE id = ?`, [newAttempts, userId]);
    }
  } finally { conn.release(); }
}

async function testLockoutRace(pool) {
  await cleanup(pool);
  await pool.query(`INSERT INTO users (username, email, password_hash, role, status, failed_attempts) VALUES (?, ?, ?, ?, 'AKTIF', 0)`,
    [`${PREFIX}lock`, `${PREFIX}lock@t.local`, DUMMY_HASH, TEST_ROLE]);
  const [r] = await pool.query(`SELECT id FROM users WHERE username = ?`, [`${PREFIX}lock`]);
  const id = r[0].id;
  const N = 8; // 8 gagal-login barengan; benar = failed_attempts berakhir 8 (atau ter-lock)
  await Promise.all(Array.from({ length: N }, () => failLoginOnce(pool, id)));
  const [f] = await pool.query(`SELECT failed_attempts, locked_until FROM users WHERE id = ?`, [id]);
  return { attempts: Number(f[0].failed_attempts), locked: !!f[0].locked_until, N };
}

// Mirror Rencana Aksi L48 — per-row CAS: UPDATE ... version=version+1 WHERE id AND version=expected.
// Proxy via blud_locks.version (mekanisme CAS identik, tanpa menyentuh tabel rencana_aksi real).
async function raCasUpdate(pool, entity, keyId, expected) {
  const [res] = await pool.query(
    `UPDATE blud_locks SET version = version + 1 WHERE entity = ? AND key_id = ? AND version = ?`,
    [entity, keyId, expected]
  );
  return res.affectedRows === 1 ? 'saved' : 'conflict'; // affectedRows=0 → assertUpdated throw conflict
}
async function testRaCas(pool) {
  await pool.query(`DELETE FROM blud_locks WHERE entity LIKE ?`, [PREFIX + '%']);
  const entity = `${PREFIX}ra`, keyId = 'row1';
  await pool.query(`INSERT INTO blud_locks (entity, key_id, version) VALUES (?, ?, 0)`, [entity, keyId]);
  const out = await Promise.all([0, 0, 0].map(() => raCasUpdate(pool, entity, keyId, 0)));
  const saved = out.filter(x => x === 'saved').length;
  const [v] = await pool.query(`SELECT version FROM blud_locks WHERE entity = ? AND key_id = ?`, [entity, keyId]);
  return { saved, conflict: out.length - saved, version: Number(v[0].version) };
}

// Mirror Kinerja saveSskBatch (versi AKTIF): whole-replace DELETE+INSERT TANPA CAS/version-check.
// Cek apakah save barengan ke versi sama → lost-update tanpa conflict (gap vs BLUD L51).
// Mirror FIX V3-6 saveSskBatch: assert version (blud_locks FOR UPDATE) → DELETE+INSERT → bump.
const KIN_ENTITY = 'kinerja_ssk', KIN_TAHUN = '9999', KIN_KEY = `${KIN_TAHUN}:GAJI:MURNI:0`;
async function sskSave(pool, tahun, sumber, marker, expected) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [vr] = await conn.query(`SELECT version FROM blud_locks WHERE entity=? AND key_id=? FOR UPDATE`, [KIN_ENTITY, KIN_KEY]);
    const cur = Number(vr[0]?.version ?? 0);
    if (cur !== expected) { await conn.rollback(); return 'conflict:VERSION_CONFLICT'; }
    await conn.query(`DELETE FROM kinerja_ssk WHERE tahun=? AND sumber=? AND versi_tipe='MURNI' AND versi_seq=0`, [tahun, sumber]);
    await new Promise(r => setTimeout(r, 15));
    await conn.query(
      `INSERT INTO kinerja_ssk (tahun,sumber,versi_tipe,versi_seq,canonical_id,parent_versi_id,is_nullified,uraian_ssk,uraian,program,kegiatan,subkegiatan,pagu,months,months_pct,total,total_pct,urut,updated_by)
       VALUES (?,?,'MURNI',0,?,NULL,0,?,?,'','','',0,'{}','{}',0,0,1,NULL)`,
      [tahun, sumber, 'K-RT' + marker, 'racetest_' + marker, 'racetest_' + marker]
    );
    await conn.query(`INSERT INTO blud_locks (entity,key_id,version) VALUES (?,?,1) ON DUPLICATE KEY UPDATE version=version+1`, [KIN_ENTITY, KIN_KEY]);
    await conn.commit();
    return 'saved';
  } catch (e) { await conn.rollback(); return 'conflict:' + (e.code || e.message); }
  finally { conn.release(); }
}
async function testKinerjaLostUpdate(pool) {
  const tahun = KIN_TAHUN, sumber = 'GAJI';
  await pool.query(`DELETE FROM kinerja_ssk WHERE tahun=?`, [tahun]);
  // Wajib ber-key_id: `entity` saja ikut menghapus gembok SSK asli (2026-10-08: '2026:GAJI:MURNI:0' v4 hilang).
  await pool.query(`DELETE FROM blud_locks WHERE entity=? AND key_id=?`, [KIN_ENTITY, KIN_KEY]);
  await pool.query(`INSERT INTO blud_locks (entity,key_id,version) VALUES (?,?,0)`, [KIN_ENTITY, KIN_KEY]);
  // 2 writer barengan dgn baseline version=0 (FIX V3-6 aktif).
  const out = await Promise.all([1, 2].map(m => sskSave(pool, tahun, sumber, m, 0)));
  const graceful = out.filter(x => x === 'saved').length;
  const errored = out.filter(x => typeof x === 'string' && x.startsWith('conflict:'));
  const [rows] = await pool.query(`SELECT canonical_id FROM kinerja_ssk WHERE tahun=? AND sumber=?`, [tahun, sumber]);
  await pool.query(`DELETE FROM kinerja_ssk WHERE tahun=?`, [tahun]);
  await pool.query(`DELETE FROM blud_locks WHERE entity=? AND key_id=?`, [KIN_ENTITY, KIN_KEY]);
  return { graceful, errored: errored.length, errSample: errored[0] || '', surviving: rows.length };
}

// ─── Realisasi BLUD (CONCEPT-blud-realisasi §5.2 & §5.3) ─────────────────────
// Bahaya khas modul ini: dua orang mencatat transaksi BERBEDA ke rekening SAMA.
// CAS per-baris tidak menolong — barisnya memang beda. Yang bocor adalah pagunya.

const R_TAHUN = 2099;
const R_BULAN = 12;
const PAGU_ENTITY = 'realisasi_pagu';

async function seedBarisAnggaran(pool, keySuffix, pagu) {
  const key = `${PREFIX}${keySuffix}`;
  await pool.query(
    `INSERT INTO dpa_blud (tahun_anggaran, versi_tanggal, kode_rekening, uraian, jumlah, tipe_baris, row_id, anggaran_key, urutan)
     VALUES (?, '2099-01-01', ?, ?, ?, 'CHILD', ?, ?, 1)`,
    [R_TAHUN, `5.1.${keySuffix}`, `${PREFIX}baris ${keySuffix}`, pagu, `${PREFIX}row_${keySuffix}`, key]
  );
  return key;
}

// Mirror kunciDanPeriksaPagu + INSERT di realisasi-data.ts.
// pakaiKunci=false → baseline "baca sisa lalu tulis" (anti-pattern L55).
async function catatBelanja(pool, key, nilai, pakaiKunci) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [p] = await conn.query(
      `SELECT jumlah FROM dpa_blud WHERE tahun_anggaran = ? AND anggaran_key = ?`, [R_TAHUN, key]
    );
    const pagu = Number(p[0]?.jumlah ?? 0);
    if (pakaiKunci) {
      await conn.query(`INSERT IGNORE INTO blud_locks (entity, key_id, version) VALUES (?, ?, 0)`,
        [PAGU_ENTITY, `${R_TAHUN}:${key}`]);
      await conn.query(`SELECT version FROM blud_locks WHERE entity = ? AND key_id = ? FOR UPDATE`,
        [PAGU_ENTITY, `${R_TAHUN}:${key}`]);
    }
    // FOR UPDATE bukan sekadar mengunci: di REPEATABLE READ, SELECT biasa membaca
    // snapshot dari pembacaan pertama transaksi (sebelum kunci didapat) → angka basi.
    const [s] = await conn.query(
      `SELECT COALESCE(SUM(nilai), 0) AS n FROM blud_realisasi_alokasi WHERE tahun_anggaran = ? AND anggaran_key = ?${pakaiKunci ? ' FOR UPDATE' : ''}`,
      [R_TAHUN, key]
    );
    const terserap = Number(s[0].n);
    await new Promise(r => setTimeout(r, 15)); // window race
    if (terserap + nilai > pagu) { await conn.rollback(); return 'ditolak'; }
    const [ins] = await conn.query(
      `INSERT INTO blud_realisasi_tx (tahun_anggaran, bulan, tanggal, jenis, uraian, kas_keluar)
       VALUES (?, ?, '2099-12-01', 'BELANJA', ?, ?)`,
      [R_TAHUN, R_BULAN, `${PREFIX}tx ${nilai}`, nilai]
    );
    await conn.query(
      `INSERT INTO blud_realisasi_alokasi (tx_id, tahun_anggaran, anggaran_key, nilai) VALUES (?, ?, ?, ?)`,
      [ins.insertId, R_TAHUN, key, nilai]
    );
    await conn.commit();
    return 'tersimpan';
  } catch (e) { await conn.rollback(); throw e; }
  finally { conn.release(); }
}

async function testPaguRace(pool, pakaiKunci) {
  await cleanup(pool);
  const key = await seedBarisAnggaran(pool, 'pagu', 5000000);
  const out = await Promise.all([4000000, 3000000].map(n => catatBelanja(pool, key, n, pakaiKunci)));
  const [s] = await pool.query(
    `SELECT COALESCE(SUM(nilai), 0) AS n FROM blud_realisasi_alokasi WHERE tahun_anggaran = ? AND anggaran_key = ?`,
    [R_TAHUN, key]
  );
  return { tersimpan: out.filter(x => x === 'tersimpan').length, terserap: Number(s[0].n), pagu: 5000000 };
}

// §5.3 — satu transaksi bisa mengunci beberapa rekening (alokasi terbagi).
// Urutan kunci acak → lingkaran tunggu → InnoDB melempar 1213. Urutan menaik → mustahil.
async function kunciBanyak(pool, keys) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (const k of keys) {
      await conn.query(`INSERT IGNORE INTO blud_locks (entity, key_id, version) VALUES (?, ?, 0)`, [PAGU_ENTITY, `${R_TAHUN}:${k}`]);
      await conn.query(`SELECT version FROM blud_locks WHERE entity = ? AND key_id = ? FOR UPDATE`, [PAGU_ENTITY, `${R_TAHUN}:${k}`]);
      await new Promise(r => setTimeout(r, 60));
    }
    await conn.commit();
    return 'ok';
  } catch (e) { await conn.rollback(); return `err:${e.code || e.message}`; }
  finally { conn.release(); }
}

async function testUrutanKunci(pool, urutkan) {
  await cleanup(pool);
  const a = await seedBarisAnggaran(pool, 'aaa', 1000000);
  const b = await seedBarisAnggaran(pool, 'zzz', 1000000);
  const sesi1 = urutkan ? [a, b].sort() : [a, b];
  const sesi2 = urutkan ? [b, a].sort() : [b, a];
  const out = await Promise.all([kunciBanyak(pool, sesi1), kunciBanyak(pool, sesi2)]);
  return { deadlock: out.filter(x => String(x).includes('ER_LOCK_DEADLOCK')).length, out };
}

// ─── Periode BLUD (N1 — audit putaran 4) ────────────────────────────────────
// Bahaya khas di sini beda dari pagu: yang berebut BUKAN baris yang sama.
// A membuka Mei, B menutup Juni — dua baris berbeda, jadi kunci per-baris tidak
// menolong sama sekali. Yang dilanggar aturan yang jangkauannya SETAHUN:
// "tidak boleh ada bulan tertutup di atas bulan yang terbuka".
//
// Karena itu perbaikannya kunci per-TAHUN (`BLUD_PERIODE_ENTITY`), bukan per-bulan.
const PERIODE_ENTITY = 'realisasi_periode';

async function seedPeriode(pool, tutupSampai) {
  await pool.query(`DELETE FROM blud_periode WHERE tahun_anggaran = ?`, [R_TAHUN]);
  await pool.query(`DELETE FROM blud_locks WHERE entity = ? AND key_id = ?`, [PERIODE_ENTITY, String(R_TAHUN)]);
  const rows = [];
  for (let b = 1; b <= 6; b++) rows.push([R_TAHUN, b, b <= tutupSampai ? 'TUTUP' : 'BUKA']);
  await pool.query(`INSERT INTO blud_periode (tahun_anggaran, bulan, status) VALUES ?`, [rows]);
}

// Mirror `kunciPeriode` di lib/blud/tutup-kas.ts.
async function kunciTahun(conn) {
  await conn.query(`INSERT IGNORE INTO blud_locks (entity, key_id, version) VALUES (?, ?, 0)`,
    [PERIODE_ENTITY, String(R_TAHUN)]);
  await conn.query(`SELECT version FROM blud_locks WHERE entity = ? AND key_id = ? FOR UPDATE`,
    [PERIODE_ENTITY, String(R_TAHUN)]);
}

// Mirror `bukaPeriode`: tolak selama masih ada bulan > N yang TUTUP (S2).
async function bukaBulan(pool, bulan, pakaiKunci) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    if (pakaiKunci) await kunciTahun(conn);
    const [s] = await conn.query(
      `SELECT bulan FROM blud_periode WHERE tahun_anggaran = ? AND bulan > ? AND status = 'TUTUP'`,
      [R_TAHUN, bulan]
    );
    if (s.length) { await conn.rollback(); return 'ditolak'; }
    await new Promise(r => setTimeout(r, 20)); // window race
    await conn.query(`UPDATE blud_periode SET status = 'BUKA' WHERE tahun_anggaran = ? AND bulan = ?`,
      [R_TAHUN, bulan]);
    await conn.commit();
    return 'dibuka';
  } catch (e) { await conn.rollback(); return `err:${e.code || e.message}`; }
  finally { conn.release(); }
}

// Mirror `tutupPeriode` + `kumpulkanPenghalang`: tolak kalau ada bulan < N yang
// belum tutup — saldo awal bulan ini diturunkan dari bulan-bulan itu (§4.6).
async function tutupBulan(pool, bulan, pakaiKunci) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    if (pakaiKunci) await kunciTahun(conn);
    const [s] = await conn.query(
      `SELECT bulan FROM blud_periode WHERE tahun_anggaran = ? AND bulan < ? AND status <> 'TUTUP'`,
      [R_TAHUN, bulan]
    );
    if (s.length) { await conn.rollback(); return 'ditolak'; }
    await new Promise(r => setTimeout(r, 20)); // window race
    await conn.query(`UPDATE blud_periode SET status = 'TUTUP' WHERE tahun_anggaran = ? AND bulan = ?`,
      [R_TAHUN, bulan]);
    await conn.commit();
    return 'ditutup';
  } catch (e) { await conn.rollback(); return `err:${e.code || e.message}`; }
  finally { conn.release(); }
}

/** Invarian §4.6: tidak boleh ada bulan TUTUP yang di bawahnya masih ada bulan BUKA. */
async function periodeBolong(pool) {
  const [rows] = await pool.query(
    `SELECT bulan, status FROM blud_periode WHERE tahun_anggaran = ? ORDER BY bulan`, [R_TAHUN]
  );
  const bolong = [];
  for (const r of rows) {
    if (r.status !== 'TUTUP') continue;
    const lebihAwalTerbuka = rows.filter(x => x.bulan < r.bulan && x.status !== 'TUTUP').map(x => x.bulan);
    if (lebihAwalTerbuka.length) bolong.push(`${r.bulan} TUTUP di atas ${lebihAwalTerbuka.join('/')} BUKA`);
  }
  return { bolong, peta: rows.map(r => `${r.bulan}:${r.status === 'TUTUP' ? 'T' : 'B'}`).join(' ') };
}

async function testPeriodeRace(pool, pakaiKunci) {
  await seedPeriode(pool, 5); // 1–5 TUTUP, 6 BUKA
  const out = await Promise.all([
    bukaBulan(pool, 5, pakaiKunci),   // A: membuka Mei
    tutupBulan(pool, 6, pakaiKunci),  // B: menutup Juni
  ]);
  const { bolong, peta } = await periodeBolong(pool);
  return { out, lolos: out.filter(x => x === 'dibuka' || x === 'ditutup').length, bolong, peta };
}

// ─── K1: bulan yang BELUM punya baris `blud_periode` ────────────────────────
// Bulan berjalan yang belum pernah disentuh Tutup Kas tidak punya barisnya, dan
// `SELECT … FOR UPDATE` pada baris yang tidak ada tidak mengunci baris apa pun.
//
// Yang diuji di sini BUKAN "apakah hari ini bocor" — gap lock InnoDB pada
// REPEATABLE READ membuat baseline pun lulus, dan justru itu isi temuan K1:
// perlindungannya nyata tapi bertumpu pada perilaku yang tidak dijanjikan.
// Yang memang bisa berubah dan karena itu diuji: apakah `INSERT IGNORE` yang baru
// menimbulkan deadlock 1213 (konstruksi inilah yang disalahkan locks.ts pada
// T10a/T10b), dan apakah urutan commit tetap masuk akal — pencatatan tidak boleh
// commit SESUDAH bulannya ditutup.
const BULAN_KOSONG = 9;

async function seedPeriodeTanpaBaris(pool) {
  await pool.query(`DELETE FROM blud_periode WHERE tahun_anggaran = ?`, [R_TAHUN]);
  await pool.query(`DELETE FROM blud_locks WHERE entity = ? AND key_id = ?`, [PERIODE_ENTITY, String(R_TAHUN)]);
}

// Mirror `kunciBarisPeriode` di lib/blud/realisasi-data.ts (jalur createTx).
async function catatBku(pool, bulan, pakaiInsertIgnore) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    if (pakaiInsertIgnore) {
      await conn.query(`INSERT IGNORE INTO blud_periode (tahun_anggaran, bulan, status) VALUES (?, ?, 'BUKA')`,
        [R_TAHUN, bulan]);
    }
    const [p] = await conn.query(
      `SELECT status FROM blud_periode WHERE tahun_anggaran = ? AND bulan = ? FOR UPDATE`,
      [R_TAHUN, bulan]
    );
    if (p[0] && p[0].status === 'TUTUP') { await conn.rollback(); return { hasil: 'ditolak', at: 0 }; }
    await new Promise(r => setTimeout(r, 20)); // window race
    await conn.commit();
    return { hasil: 'tercatat', at: Date.now() };
  } catch (e) { await conn.rollback(); return { hasil: `err:${e.code || e.message}`, at: 0 }; }
  finally { conn.release(); }
}

async function tutupBulanKosong(pool, bulan, pakaiInsertIgnore) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    if (pakaiInsertIgnore) {
      await conn.query(`INSERT IGNORE INTO blud_periode (tahun_anggaran, bulan, status) VALUES (?, ?, 'BUKA')`,
        [R_TAHUN, bulan]);
    }
    await conn.query(
      `SELECT status FROM blud_periode WHERE tahun_anggaran = ? AND bulan = ? FOR UPDATE`,
      [R_TAHUN, bulan]
    );
    await new Promise(r => setTimeout(r, 20)); // window race
    await conn.query(
      `INSERT INTO blud_periode (tahun_anggaran, bulan, status) VALUES (?, ?, 'TUTUP')
       ON DUPLICATE KEY UPDATE status = 'TUTUP'`,
      [R_TAHUN, bulan]
    );
    await conn.commit();
    return { hasil: 'ditutup', at: Date.now() };
  } catch (e) { await conn.rollback(); return { hasil: `err:${e.code || e.message}`, at: 0 }; }
  finally { conn.release(); }
}

async function testPeriodeKosongRace(pool, pakaiInsertIgnore) {
  await seedPeriodeTanpaBaris(pool);
  const [a, b] = await Promise.all([
    catatBku(pool, BULAN_KOSONG, pakaiInsertIgnore),
    tutupBulanKosong(pool, BULAN_KOSONG, pakaiInsertIgnore),
  ]);
  const deadlock = [a, b].filter(x => String(x.hasil).includes('DEADLOCK')).length;
  // Selipan = pencatatan commit SESUDAH penutupan. Itulah kerusakan yang dicegah:
  // transaksi masuk ke bulan yang neracanya sudah ditandatangani.
  const selipan = a.hasil === 'tercatat' && b.hasil === 'ditutup' && a.at > b.at;
  return { out: [a.hasil, b.hasil], deadlock, selipan };
}

// ─── Izin menu (Fase 2 menu-access) ─────────────────────────────────────────
// Bahaya khas di sini: keadaan awalnya KOSONG. Dua admin membuka layar yang sama,
// dua-duanya membaca "belum ada pengaturan", lalu dua-duanya menyimpan peta yang
// BERBEDA. Sidik jari saja tidak cukup — pada tabel kosong `SELECT … FOR UPDATE`
// tidak mengunci baris apa pun (L69-a), jadi barisnya harus di-INSERT IGNORE dulu.
// Yang diuji: apakah admin kedua ditolak 409, atau perubahan admin pertama hilang
// tanpa suara.
const IZIN_ENTITY = 'menu_access';
const IZIN_APP = 'blud';
const IZIN_KEY = `${IZIN_APP}:role:${TEST_ROLE}`;

function sidikJari(peta) {
  const isi = Object.entries(peta);
  if (isi.length === 0) return '-';
  return isi.sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join(',');
}

// Mirror `simpanIzinPeran` di lib/data/menu-access.ts.
// pakaiKunci=false → baseline "baca sidik jari lalu ganti-semua" tanpa kunci.
async function simpanIzin(pool, peta, harap, jeda, pakaiKunci) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    if (pakaiKunci) {
      await conn.query(`INSERT IGNORE INTO blud_locks (entity, key_id, version) VALUES (?, ?, 0)`,
        [IZIN_ENTITY, IZIN_KEY]);
      await conn.query(`SELECT version FROM blud_locks WHERE entity = ? AND key_id = ? FOR UPDATE`,
        [IZIN_ENTITY, IZIN_KEY]);
    }
    const [rows] = await conn.query(
      `SELECT menu_key, izin FROM menu_role_access WHERE app_key = ? AND role = ? ${pakaiKunci ? 'FOR UPDATE' : ''}`,
      [IZIN_APP, TEST_ROLE]
    );
    const kini = {};
    for (const r of rows) kini[r.menu_key] = r.izin;
    if (sidikJari(kini) !== harap) { await conn.rollback(); return 'berubah'; }
    await new Promise(r => setTimeout(r, jeda)); // window race — baca dulu, tulis belakangan
    await conn.query(`DELETE FROM menu_role_access WHERE app_key = ? AND role = ?`, [IZIN_APP, TEST_ROLE]);
    const baris = Object.entries(peta).map(([k, v]) => [IZIN_APP, TEST_ROLE, k, v, null]);
    if (baris.length) {
      await conn.query(
        `INSERT INTO menu_role_access (app_key, role, menu_key, izin, updated_by) VALUES ?`, [baris]
      );
    }
    await conn.commit();
    return 'tersimpan';
  } catch (e) { await conn.rollback(); return `err:${e.code || e.message}`; }
  finally { conn.release(); }
}

async function testIzinRace(pool, pakaiKunci) {
  await pool.query(`DELETE FROM menu_role_access WHERE role = ?`, [TEST_ROLE]);
  await pool.query(`DELETE FROM blud_locks WHERE entity = ? AND key_id = ?`, [IZIN_ENTITY, IZIN_KEY]);
  const petaA = { 'blud.dpa': 'EDIT' };
  const petaB = { 'blud.buku_kas': 'EDIT', 'blud.tutup_kas': 'LIHAT' };
  // Dua-duanya berangkat dari sidik jari '-' (tabel kosong) — persis keadaan sesudah
  // migration. Jeda berbeda supaya urutan tulis pasti, bukan diundi InnoDB.
  const out = await Promise.all([
    simpanIzin(pool, petaA, '-', 0, pakaiKunci),
    simpanIzin(pool, petaB, '-', 150, pakaiKunci),
  ]);
  const [rows] = await pool.query(
    `SELECT menu_key, izin FROM menu_role_access WHERE app_key = ? AND role = ?`, [IZIN_APP, TEST_ROLE]
  );
  const kini = {};
  for (const r of rows) kini[r.menu_key] = r.izin;
  return {
    out,
    tersimpan: out.filter(x => x === 'tersimpan').length,
    berubah: out.filter(x => x === 'berubah').length,
    akhir: sidikJari(kini),
    hrpA: sidikJari(petaA),
    hrpB: sidikJari(petaB),
  };
}

(async () => {
  const pool = await mysql.createPool({ allowPublicKeyRetrieval: true, ...cfg, connectionLimit: 12, waitForConnections: true });
  try {
    console.log('=== Audit Fase A — Race Konklusif (DB-layer) ===\n');

    // T1a: TANPA FOR UPDATE (baseline — harus bocor > quota untuk membuktikan race nyata)
    const withoutFU = await testQuota(pool, false);
    record(
      'T1a Kuota TANPA FOR UPDATE (baseline race)',
      withoutFU > ROLE_QUOTA,
      `AKTIF akhir = ${withoutFU} (quota ${ROLE_QUOTA}). Diharapkan >${ROLE_QUOTA} → membuktikan TOCTOU nyata kalau tanpa lock.`
    );

    // T1b: DENGAN FOR UPDATE (fix V3-4 — harus tepat = quota, tidak bocor)
    const withFU = await testQuota(pool, true);
    record(
      'T1b Kuota DENGAN FOR UPDATE (fix V3-4)',
      withFU === ROLE_QUOTA,
      `AKTIF akhir = ${withFU} (quota ${ROLE_QUOTA}). Diharapkan tepat ${ROLE_QUOTA} → fix menahan luapan saat verifikasi barengan.`
    );

    // T2: UNIQUE constraint race (proxy no_usulan / username)
    const t2 = await testNoUsulanUnique(pool);
    record(
      'T2 UNIQUE constraint race (proxy no_usulan)',
      t2.ok === 1 && t2.dup === t2.total - 1,
      `${t2.total} insert nilai sama → ${t2.ok} sukses, ${t2.dup} ditolak ER_DUP_ENTRY. Diharapkan 1 sukses sisanya ditolak.`
    );

    // T3a: race lockout login LAMA (baseline — harus bocor, membuktikan lost-update)
    const t3a = await testLockoutRace(pool);
    record(
      'T3a Lockout login LAMA (baseline lost-update)',
      t3a.attempts < t3a.N && !t3a.locked,
      `${t3a.N} gagal-login barengan → failed_attempts=${t3a.attempts}, locked=${t3a.locked}. Diharapkan counter < ${t3a.N} → membuktikan lost-update kalau non-atomik.`
    );

    // T3b: race lockout login ATOMIK (fix V3-5 — counter harus tepat N + ter-lock)
    const t3b = await testLockoutAtomic(pool);
    record(
      'T3b Lockout login ATOMIK (fix V3-5)',
      t3b.attempts === t3b.N && t3b.locked,
      `${t3b.N} gagal-login barengan → failed_attempts=${t3b.attempts}, locked=${t3b.locked}. Diharapkan tepat ${t3b.N} + locked → increment atomik tahan lost-update.`
    );

    // T4a: BLUD optimistic-lock TANPA FOR UPDATE (baseline — banyak save lolos = lost update)
    const t4a = await testBludLock(pool, false);
    record(
      'T4a BLUD lock TANPA FOR UPDATE (baseline race)',
      t4a.saved > 1,
      `3 save expected=0 barengan → ${t4a.saved} "saved", ${t4a.conflict} conflict, version=${t4a.version}. Diharapkan >1 saved → membuktikan lost-update tanpa lock.`
    );

    // T4b: BLUD optimistic-lock DENGAN FOR UPDATE (L51 — tepat 1 saved, sisanya conflict)
    const t4b = await testBludLock(pool, true);
    record(
      'T4b BLUD lock DENGAN FOR UPDATE (L51)',
      t4b.saved === 1 && t4b.conflict === 2 && t4b.version === 1,
      `3 save expected=0 barengan → ${t4b.saved} saved, ${t4b.conflict} conflict, version=${t4b.version}. Diharapkan 1 saved / 2 conflict / version=1.`
    );

    // T5: Rencana Aksi L48 — per-row CAS optimistic lock (harus 1 saved / 2 conflict)
    const t5 = await testRaCas(pool);
    record(
      'T5 Rencana Aksi L48 — per-row CAS (proxy)',
      t5.saved === 1 && t5.conflict === 2 && t5.version === 1,
      `3 update expected=0 barengan → ${t5.saved} saved, ${t5.conflict} conflict, version=${t5.version}. Diharapkan 1/2/1 → CAS (WHERE version=expected) tahan lost-update.`
    );

    // T6: Kinerja SSK versi aktif — FIX V3-6 (optimistic lock via blud_locks, pola L51).
    // PASS = 1 commit + 1 graceful VERSION_CONFLICT (bukan deadlock, bukan lost-update senyap).
    const t6 = await testKinerjaLostUpdate(pool);
    record(
      'T6 Kinerja SSK optimistic-lock (fix V3-6)',
      t6.graceful === 1 && t6.errored === 1 && t6.errSample.includes('VERSION_CONFLICT') && t6.surviving === 1,
      `2 save barengan versi sama → ${t6.graceful} commit, ${t6.errored} conflict(${t6.errSample}), surviving=${t6.surviving}. Diharapkan 1 commit / 1 VERSION_CONFLICT anggun (≠ deadlock/lost-update).`
    );

    // T7a: pagu Realisasi TANPA kunci (baseline — dua-duanya lolos, pagu jebol)
    const t7a = await testPaguRace(pool, false);
    record(
      'T7a Pagu Realisasi TANPA kunci (baseline race)',
      t7a.tersimpan === 2 && t7a.terserap > t7a.pagu,
      `pagu 5jt, dua transaksi 4jt+3jt barengan → ${t7a.tersimpan} tersimpan, terserap=${t7a.terserap}. Diharapkan 2 tersimpan & terserap > pagu → membuktikan lost-update baca-lalu-tulis.`
    );

    // T7b: pagu Realisasi DENGAN kunci per-anggaran_key (§5.2 — tepat 1 lolos)
    const t7b = await testPaguRace(pool, true);
    record(
      'T7b Pagu Realisasi DENGAN FOR UPDATE per rekening (§5.2)',
      t7b.tersimpan === 1 && t7b.terserap <= t7b.pagu,
      `pagu 5jt, dua transaksi 4jt+3jt barengan → ${t7b.tersimpan} tersimpan, terserap=${t7b.terserap}. Diharapkan 1 tersimpan & terserap ≤ pagu.`
    );

    // T8a: urutan kunci ACAK (baseline — lingkaran tunggu → 1213)
    const t8a = await testUrutanKunci(pool, false);
    record(
      'T8a Urutan kunci ACAK (baseline deadlock)',
      t8a.deadlock >= 1,
      `2 sesi mengunci 2 rekening dengan urutan terbalik → ${t8a.deadlock} deadlock (${t8a.out.join(', ')}). Diharapkan ≥1 → membuktikan urutan acak berbahaya.`
    );

    // T8b: urutan kunci MENAIK (§5.3 — lingkaran mustahil, 0 deadlock)
    const t8b = await testUrutanKunci(pool, true);
    record(
      'T8b Urutan kunci MENAIK (§5.3)',
      t8b.deadlock === 0,
      `2 sesi mengunci 2 rekening dgn urutan key menaik → ${t8b.deadlock} deadlock (${t8b.out.join(', ')}). Diharapkan 0.`
    );

    // T9a: periode TANPA kunci setahun (baseline — dua-duanya lolos, urutan bolong)
    const t9a = await testPeriodeRace(pool, false);
    record(
      'T9a Periode TANPA kunci setahun (baseline race)',
      t9a.lolos === 2 && t9a.bolong.length > 0,
      `buka Mei + tutup Juni barengan → ${t9a.out.join(', ')}; peta ${t9a.peta}; bolong: ${t9a.bolong.join('; ') || '-'}. `
      + `Diharapkan 2 lolos & bolong ≥1 → membuktikan kunci per-BARIS tak menolong (barisnya memang beda).`
    );

    // T9b: periode DENGAN kunci setahun (N1 — tepat 1 lolos, urutan tetap utuh)
    const t9b = await testPeriodeRace(pool, true);
    record(
      'T9b Periode DENGAN kunci setahun (N1)',
      t9b.lolos === 1 && t9b.bolong.length === 0,
      `buka Mei + tutup Juni barengan → ${t9b.out.join(', ')}; peta ${t9b.peta}; bolong: ${t9b.bolong.join('; ') || '-'}. `
      + `Diharapkan 1 lolos & 0 bolong → yang kedua membaca ulang setelah yang pertama commit, lalu ditolak.`
    );

    // T10a: izin menu TANPA kunci (baseline — dua-duanya "tersimpan", satu hilang senyap)
    const t10a = await testIzinRace(pool, false);
    record(
      'T10a Izin menu TANPA kunci (baseline lost-update)',
      t10a.tersimpan === 2 && t10a.berubah === 0 && t10a.akhir === t10a.hrpB,
      `dua admin menyimpan peta berbeda dari tabel kosong → ${t10a.out.join(', ')}; akhir "${t10a.akhir}". `
      + `Diharapkan 2 tersimpan & yang bertahan hanya peta kedua → pengaturan admin pertama hilang tanpa 409.`
    );

    // T10b: izin menu DENGAN acquireBludLock (L69-a — tepat 1 lolos, 1 ditolak 409)
    const t10b = await testIzinRace(pool, true);
    record(
      'T10b Izin menu DENGAN acquireBludLock (L69-a)',
      t10b.tersimpan === 1 && t10b.berubah === 1 && t10b.akhir === t10b.hrpA,
      `dua admin menyimpan peta berbeda dari tabel kosong → ${t10b.out.join(', ')}; akhir "${t10b.akhir}". `
      + `Diharapkan 1 tersimpan / 1 berubah & peta pertama utuh → INSERT IGNORE lebih dulu bikin barisnya ADA, jadi FOR UPDATE punya yang dikunci.`
    );

    // T11a: bulan tanpa baris periode, TANPA INSERT IGNORE (keadaan sebelum K1)
    const t11a = await testPeriodeKosongRace(pool, false);
    record(
      'T11a Bulan tanpa baris periode TANPA INSERT IGNORE (K1 baseline)',
      t11a.deadlock === 0 && !t11a.selipan,
      `catat BKU + tutup bulan ${BULAN_KOSONG} barengan, barisnya belum ada → ${t11a.out.join(', ')}. `
      + `Diharapkan lulus juga — yang menjaganya gap lock InnoDB, bukan kunci baris. Itulah sebabnya K1 soal ketahanan, bukan kebocoran.`
    );

    // T11b: DENGAN INSERT IGNORE (K1 — barisnya ada dulu, kuncinya mengunci sesuatu)
    const t11b = await testPeriodeKosongRace(pool, true);
    record(
      'T11b Bulan tanpa baris periode DENGAN INSERT IGNORE (K1)',
      t11b.deadlock === 0 && !t11b.selipan,
      `sama, tapi barisnya dimaterialisasi dulu → ${t11b.out.join(', ')}. `
      + `Diharapkan 0 deadlock & 0 selipan → konstruksi barunya mengunci baris sungguhan tanpa menambah lingkaran tunggu.`
    );

    console.log('\n=== RINGKASAN ===');
    const failed = results.filter(r => !r.pass);
    console.log(`${results.length - failed.length}/${results.length} PASS.`);
    if (failed.length) console.log('GAGAL:', failed.map(f => f.name).join('; '));
  } finally {
    await cleanup(pool);
    console.log('\n[cleanup] semua row __racetest dihapus.');
    await pool.end();
  }
})().catch(e => { console.error('[ERROR]', e); process.exit(1); });
