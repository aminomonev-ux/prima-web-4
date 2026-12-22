// Uji regresi Penjaga Responsif dengan MySQL sungguhan: migrasi, putaran pertama, pencatatan RENCANA,
// titik maju, eksekusi mode AKTIF (kunci akun + paksa logout, blokir IP, tahan fitur, eskalasi, pencabutan),
// audit, lonceng, dan pembersihan data uji.
// USAGE: npx tsx --env-file=.env.local scripts/test-penjaga-respons-db.mts
// Tabel `penjaga_tindakan` WAJIB sudah dimigrasi (docs/migrations/migration-penjaga-tindakan.sql).
// Data uji memakai username & IP dokumentasi unik lalu dibersihkan persis di akhir.
import mysql from 'mysql2/promise';
import crypto from 'node:crypto';

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  process.env.JWT_SECRET = 'uji-penjaga-respons-db-jwt-secret-minimal-32-karakter';
}

const RX = crypto.randomBytes(4).toString('hex');
const UNAME = `uji-penjaga-${RX}`;
const IP1 = '203.0.113.201';
const IP2 = '203.0.113.202';
const SESSION_ID = `uji-penjaga-${RX}`;
const SESSION_ID2 = `uji-penjaga2-${RX}`;

let lulus = 0, gagal = 0;
function cek(nama: string, syarat: boolean, catatan = '') {
  if (syarat) { lulus++; console.log(`  ok    ${nama.padEnd(62)} ${catatan}`); }
  else { gagal++; console.log(`  GAGAL ${nama.padEnd(62)} ${catatan}`); }
}

let conn: mysql.Connection;
try {
  conn = await mysql.createConnection({ allowPublicKeyRetrieval: true,
    host: process.env.MYSQL_HOST || 'localhost',
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD,
    database: process.env.MYSQL_DATABASE,
    timezone: '+07:00',
    connectTimeout: 5000,
  });
} catch (e) {
  console.error('GAGAL koneksi MySQL (jalankan dengan --env-file=.env.local dan pastikan MySQL hidup):', e instanceof Error ? e.message : e);
  process.exit(1);
}

const {
  jalankanResponsPenjaga, ubahAturTindakan, bacaAturTindakanDb, cabutTindakan, TindakanTidakBisaDicabutError,
} = await import('../lib/admin/penjaga-respons-data');
const { PENJAGA_TINDAKAN_BAWAAN, KUNCI_ATUR_TINDAKAN } = await import('../lib/admin/penjaga-respons-aturan');
const { fiturDitahan, cekTahananFitur, invalidasiTahanan } = await import('../lib/security/tahanan-fitur');
const { ipDiblokir, alasanTidakBolehDiblokir } = await import('../lib/security/blokir-data');

const insidenUji: number[] = [];
const klaimKeys = ['A2', 'A1b', 'A4', 'A6'].map((k) => `kabar_lonceng:penjaga-respons:${k}`);
const backupConfig = new Map<string, string | null>();
let uid = 0;
let auditMulai = 0;
let notifMulai = 0;
let saId = 0;
let saNama = '';

async function nilaiConfig(kunci: string): Promise<string | null> {
  const [r] = await conn.query('SELECT value FROM app_config WHERE `key` = ? LIMIT 1', [kunci]);
  const baris = (r as Array<{ value: string }>)[0];
  return baris ? String(baris.value) : null;
}
async function tulisConfig(kunci: string, nilai: string | null) {
  if (nilai === null) await conn.query('DELETE FROM app_config WHERE `key` = ?', [kunci]);
  else await conn.query('INSERT INTO app_config (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)', [kunci, nilai]);
}
async function angka(q: string, p: unknown[] = []): Promise<number> {
  const [r] = await conn.query(q, p);
  return Number((r as Array<Record<string, unknown>>)[0]?.n ?? 0);
}
async function bacaTitik(): Promise<number> {
  return Number(await nilaiConfig('penjaga_respons_titik') ?? -1);
}
async function insiden(kode: string, userId: number | null, username: string | null, awal: number, akhir: number, jumlah = 1): Promise<number> {
  const [r] = await conn.query(
    `INSERT INTO penjaga_insiden (kode, tingkat, status, user_id, username, jumlah, audit_awal, audit_akhir, jendela_mulai, jendela_akhir, ringkasan)
     VALUES (?, 'SEDANG', 'BARU', ?, ?, ?, ?, ?, NOW(), NOW(), ?)`,
    [kode, userId, username, jumlah, awal, akhir, `uji penjaga ${kode}`],
  );
  const id = Number((r as mysql.ResultSetHeader).insertId);
  insidenUji.push(id);
  return id;
}
async function auditLogin(ip: string, n: number): Promise<[number, number]> {
  const rows = Array.from({ length: n }, () => [null, 'uji-penjaga', 'LOGIN_FAILED', ip, 'uji', 'uji penjaga']);
  const [r] = await conn.query('INSERT INTO audit_log (user_id, username, event_type, ip_address, user_agent, detail) VALUES ?', [rows]);
  const pertama = Number((r as mysql.ResultSetHeader).insertId);
  return [pertama, pertama + n - 1];
}
async function auditJenis(eventType: string, userId: number, username: string, ip: string | null = null): Promise<[number, number]> {
  const [r] = await conn.query(
    'INSERT INTO audit_log (user_id, username, event_type, ip_address, user_agent, detail) VALUES (?, ?, ?, ?, ?, ?)',
    [userId, username, eventType, ip, 'uji', `uji penjaga ${eventType}`],
  );
  const id = Number((r as mysql.ResultSetHeader).insertId);
  return [id, id];
}
async function barisTindakan(insidenId: number) {
  const [r] = await conn.query(
    `SELECT id, kode, insiden_id, jenis, sasaran, fitur, alasan, mode, status, oleh,
            DATE_FORMAT(mulai, '%Y-%m-%d %H:%i:%s') AS mulai,
            DATE_FORMAT(sampai, '%Y-%m-%d %H:%i:%s') AS sampai,
            TIMESTAMPDIFF(MINUTE, mulai, sampai) AS lama,
            DATE_FORMAT(dicabut_pada, '%Y-%m-%d %H:%i:%s') AS dicabut_pada, dicabut_oleh
       FROM penjaga_tindakan WHERE insiden_id = ? ORDER BY id DESC`,
    [insidenId],
  );
  return r as Array<Record<string, unknown>>;
}
async function buatSesi(sessionId: string) {
  await conn.query(
    'INSERT INTO user_sessions (session_id, user_id, username, role, ip_address, user_agent) VALUES (?, ?, ?, ?, ?, ?)',
    [sessionId, uid, UNAME, 'UMUM', IP1, 'uji-penjaga'],
  );
}
async function kunciSesi(sessionId: string): Promise<{ lock: string | null; invalid: string | null }> {
  const [[lk]] = await conn.query('SELECT DATE_FORMAT(locked_until, \'%Y-%m-%d %H:%i:%s\') AS locked_until FROM users WHERE id = ?', [uid]) as unknown as [[{ locked_until: string | null }]];
  const [[ss]] = await conn.query('SELECT DATE_FORMAT(invalidated_at, \'%Y-%m-%d %H:%i:%s\') AS invalidated_at FROM user_sessions WHERE session_id = ?', [sessionId]) as unknown as [[{ invalidated_at: string | null }]];
  return { lock: lk?.locked_until ?? null, invalid: ss?.invalidated_at ?? null };
}
async function aktifkanMode(mode: 'LAPOR' | 'AKTIF') {
  return ubahAturTindakan((l) => ({ ...l, mode }));
}

try {
  // ── A. Migrasi ───────────────────────────────────────────────────────────────
  const tabel = await angka("SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'penjaga_tindakan'");
  cek('A1 tabel penjaga_tindakan sudah dimigrasi', tabel === 1, `ada=${tabel}`);
  if (tabel !== 1) throw new Error('Tabel penjaga_tindakan belum ada. Jalankan docs/migrations/migration-penjaga-tindakan.sql dulu.');
  const kolom = await angka(
    "SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'penjaga_tindakan' AND COLUMN_NAME IN ('kode','insiden_id','jenis','sasaran','fitur','alasan','mode','mulai','sampai','status','oleh','dicabut_pada','dicabut_oleh')",
  );
  cek('A2 kolom tabel lengkap', kolom === 13, `kolom=${kolom}`);
  const jenisKol = await angka(
    "SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'penjaga_tindakan' AND COLUMN_NAME = 'jenis' AND COLUMN_TYPE LIKE '%BLOKIR_IP%KUNCI_AKUN%LOGOUT_PAKSA%TAHAN_FITUR%CATAT_SAJA%'",
  );
  cek('A3 enum jenis sesuai konsep', jenisKol === 1);
  const indeks = await angka(
    "SELECT COUNT(DISTINCT INDEX_NAME) AS n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'penjaga_tindakan' AND INDEX_NAME IN ('idx_pt_status','idx_pt_sasaran','idx_pt_eskalasi','idx_pt_insiden')",
  );
  cek('A4 indeks status/sasaran/eskalasi/insiden ada', indeks === 4, `indeks=${indeks}`);
  const aturMentah = await nilaiConfig(KUNCI_ATUR_TINDAKAN);
  let aturJson: { mode?: string } = {};
  try { aturJson = JSON.parse(aturMentah ?? '{}'); } catch { aturJson = {}; }
  cek('A5 migrasi menanam pengaturan bawaan LAPOR', aturJson.mode === 'LAPOR', String(aturMentah).slice(0, 40));

  // Backup app_config yang akan disentuh uji.
  const kunciBackup = [KUNCI_ATUR_TINDAKAN, 'penjaga_respons_titik', ...klaimKeys];
  for (const k of kunciBackup) backupConfig.set(k, await nilaiConfig(k));
  const auditMax = await angka('SELECT COALESCE(MAX(id), 0) AS n FROM audit_log');
  auditMulai = auditMax;
  const notifMax = await angka('SELECT COALESCE(MAX(id), 0) AS n FROM notifications');
  notifMulai = notifMax;

  // Pengguna uji + data acuan.
  await conn.query('DELETE FROM users WHERE username = ?', [UNAME]);
  const [u] = await conn.query(
    "INSERT INTO users (username, password_hash, role, status, email_verified) VALUES (?, 'x', 'UMUM', 'AKTIF', 1)",
    [UNAME],
  );
  uid = Number((u as mysql.ResultSetHeader).insertId);
  const [[sa]] = await conn.query("SELECT id, username FROM users WHERE role = 'SUPER_ADMIN' LIMIT 1") as unknown as [[{ id: number; username: string } | undefined]];
  saId = sa?.id ?? 0;
  saNama = sa?.username ?? '';

  cek('A6 IP uji tidak dikecualikan blokir', (await alasanTidakBolehDiblokir(IP1)) === null && (await alasanTidakBolehDiblokir(IP2)) === null);
  await conn.query('DELETE FROM ip_blokir WHERE ip IN (?, ?)', [IP1, IP2]);
  for (const k of klaimKeys) await conn.query('DELETE FROM app_config WHERE `key` = ?', [k]);
  await conn.query('DELETE FROM penjaga_tindakan WHERE sasaran = ?', [`user:${uid}`]);

  // ── B. Putaran pertama: mulai dari id terbaru, dugaan lama tidak diproses ───
  await conn.query("DELETE FROM app_config WHERE `key` = 'penjaga_respons_titik'");
  const lama1 = await insiden('A2', uid, UNAME, 1, 1);
  const lama2 = await insiden('A4', uid, UNAME, 1, 1);
  const maxInsiden = await angka('SELECT COALESCE(MAX(id), 0) AS n FROM penjaga_insiden');
  const putaran0 = await jalankanResponsPenjaga();
  cek('B1 putaran pertama tidak memproses dugaan lama', putaran0.tabelSiap && putaran0.diperiksa === 0
    && (await barisTindakan(lama1)).length === 0 && (await barisTindakan(lama2)).length === 0, JSON.stringify(putaran0));
  cek('B2 titik dibuat di id terbaru penjaga_insiden', (await bacaTitik()) === maxInsiden, `${await bacaTitik()} vs ${maxInsiden}`);

  // ── C. Mode LAPOR: RENCANA, titik maju, audit, lonceng ───────────────────────
  await ubahAturTindakan(() => structuredClone(PENJAGA_TINDAKAN_BAWAAN));
  cek('C0 mode LAPOR terbaca dari DB', (await bacaAturTindakanDb()).mode === 'LAPOR');
  const insC = await insiden('A2', uid, UNAME, 1, 1);
  const putaranC = await jalankanResponsPenjaga();
  const tC = await barisTindakan(insC);
  cek('C1 mode LAPOR mencatat tepat satu RENCANA', putaranC.tabelSiap && putaranC.rencana === 1 && putaranC.aktif === 0 && tC.length === 1,
    JSON.stringify(putaranC));
  const rowC = tC[0] ?? {};
  cek('C2 isi baris: KUNCI_AKUN user, mode LAPOR, status RENCANA', rowC.jenis === 'KUNCI_AKUN' && rowC.sasaran === `user:${uid}`
    && rowC.mode === 'LAPOR' && rowC.status === 'RENCANA' && String(rowC.alasan).includes('A2') && rowC.oleh === 'SISTEM',
    JSON.stringify(rowC));
  cek('C3 titik maju ke insiden yang diproses', (await bacaTitik()) === insC, `${await bacaTitik()} vs ${insC}`);
  const auditC = await angka(
    "SELECT COUNT(*) AS n FROM audit_log WHERE id > ? AND event_type = 'PENJAGA_TINDAKAN' AND username = 'SISTEM' AND detail LIKE ?",
    [auditMulai, `%RENCANA (LAPOR)%user:${uid}%`],
  );
  cek('C4 audit PENJAGA_TINDAKAN dicatat SISTEM', auditC === 1, `audit=${auditC}`);
  const loncengC = await angka(
    "SELECT COUNT(*) AS n FROM notifications WHERE id > ? AND type = 'PENJAGA_INSIDEN' AND pesan LIKE ?",
    [notifMulai, `%user:${uid}%`],
  );
  cek('C5 lonceng PENJAGA_INSIDEN berbunyi sekali', loncengC === 1, `lonceng=${loncengC}`);
  // Putaran ulang: tidak ada baris/audit/lonceng ganda.
  await jalankanResponsPenjaga();
  cek('C6 putaran ulang tidak menggandakan baris, audit, lonceng',
    (await barisTindakan(insC)).length === 1
    && (await angka("SELECT COUNT(*) AS n FROM audit_log WHERE id > ? AND event_type = 'PENJAGA_TINDAKAN' AND detail LIKE ?", [auditMulai, `%user:${uid}%`])) === 1
    && (await angka("SELECT COUNT(*) AS n FROM notifications WHERE id > ? AND type = 'PENJAGA_INSIDEN' AND pesan LIKE ?", [notifMulai, `%user:${uid}%`])) === 1);

  // Dugaan yang tidak ditindak (A3) tetap melewati titik.
  const insSkip = await insiden('A3', uid, UNAME, 1, 1);
  const putaranSkip = await jalankanResponsPenjaga();
  cek('C7 dugaan A3 dilewati tetapi titik tetap maju', putaranSkip.diperiksa === 1 && putaranSkip.rencana === 0
    && (await barisTindakan(insSkip)).length === 0 && (await bacaTitik()) === insSkip);

  // A1b mode LAPOR: satu IP sah → rencana BLOKIR_IP.
  const [a1bAwal, a1bAkhir] = await auditLogin(IP1, 3);
  const insA1b = await insiden('A1b', null, null, a1bAwal, a1bAkhir, 3);
  await jalankanResponsPenjaga();
  const tA1b = (await barisTindakan(insA1b))[0] ?? {};
  cek('C8 A1b satu IP sah = RENCANA BLOKIR_IP', tA1b.jenis === 'BLOKIR_IP' && tA1b.sasaran === IP1
    && tA1b.status === 'RENCANA' && String(tA1b.alasan).includes('blokir IP 30 menit'), JSON.stringify(tA1b));

  // ── D. Mode AKTIF: kunci akun + paksa logout (A2) + eskalasi + cabut ─────────
  await aktifkanMode('AKTIF');
  await buatSesi(SESSION_ID);
  const insD = await insiden('A2', uid, UNAME, 1, 1);
  const putaranD = await jalankanResponsPenjaga();
  const tD = (await barisTindakan(insD))[0] ?? {};
  const sesiD = await kunciSesi(SESSION_ID);
  cek('D1 A2 mode AKTIF mengeksekusi KUNCI_AKUN (status AKTIF)', putaranD.aktif === 1 && tD.jenis === 'KUNCI_AKUN'
    && tD.status === 'AKTIF' && Number(tD.lama) === 15, JSON.stringify({ putaranD, tD }));
  cek('D2 akun terkunci 15 menit', !!sesiD.lock, String(sesiD.lock));
  cek('D3 sesi akun diputus (paksa logout)', !!sesiD.invalid, String(sesiD.invalid));
  const auditD = await angka(
    "SELECT COUNT(*) AS n FROM audit_log WHERE id > ? AND event_type = 'PENJAGA_TINDAKAN' AND detail LIKE ?",
    [auditMulai, `%AKTIF KUNCI_AKUN user:${uid}%`],
  );
  cek('D4 audit tindakan AKTIF dicatat', auditD >= 1, `audit=${auditD}`);

  // Cabut: status DICABUT + kunci akun dibuka.
  const cabutD = await cabutTindakan(Number(tD.id), 'uji-sa');
  const sesiCabut = await kunciSesi(SESSION_ID);
  const tCabut = (await barisTindakan(insD))[0] ?? {};
  cek('D5 cabut menandai DICABUT + jejak pencabut', cabutD?.jenis === 'KUNCI_AKUN' && tCabut.status === 'DICABUT'
    && !!tCabut.dicabut_pada && tCabut.dicabut_oleh === 'uji-sa', JSON.stringify(tCabut));
  cek('D6 cabut membuka kunci akun', sesiCabut.lock === null, String(sesiCabut.lock));
  let tolakCabutLagi = false;
  try { await cabutTindakan(Number(tD.id), 'uji-sa'); } catch (e) { tolakCabutLagi = e instanceof TindakanTidakBisaDicabutError; }
  cek('D7 mencabut dua kali ditolak', tolakCabutLagi);

  // Eskalasi: tindakan A2 kedua dalam jendela → 2× lama (30 menit).
  await buatSesi(SESSION_ID2);
  const insE = await insiden('A2', uid, UNAME, 1, 1);
  await jalankanResponsPenjaga();
  const tE = (await barisTindakan(insE))[0] ?? {};
  cek('D8 eskalasi A2 berulang = 30 menit', tE.status === 'AKTIF' && Number(tE.lama) === 30, String(tE.lama));
  await cabutTindakan(Number(tE.id), 'uji-sa');

  // ── E. Mode AKTIF: blokir IP (A1b) + cabut ───────────────────────────────────
  const [a2Awal, a2Akhir] = await auditLogin(IP2, 4);
  const insB = await insiden('A1b', null, null, a2Awal, a2Akhir, 4);
  const putaranB = await jalankanResponsPenjaga();
  const tB = (await barisTindakan(insB))[0] ?? {};
  const blokAktif = await angka('SELECT COUNT(*) AS n FROM ip_blokir WHERE ip = ? AND dicabut_pada IS NULL AND sampai > NOW()', [IP2]);
  cek('E1 A1b mode AKTIF memblokir IP', putaranB.aktif === 1 && tB.jenis === 'BLOKIR_IP' && tB.status === 'AKTIF'
    && (await ipDiblokir(IP2)).diblokir && blokAktif === 1, JSON.stringify(tB));
  const cabutB = await cabutTindakan(Number(tB.id), 'uji-sa');
  const blokSesudah = await angka('SELECT COUNT(*) AS n FROM ip_blokir WHERE ip = ? AND dicabut_pada IS NULL', [IP2]);
  cek('E2 cabut tindakan BLOKIR_IP mencabut blokir IP-nya', cabutB?.jenis === 'BLOKIR_IP' && blokSesudah === 0
    && !(await ipDiblokir(IP2)).diblokir, `aktif=${blokSesudah}`);

  // ── F. Mode AKTIF: tahan fitur (A4) + cek 423 + SA lolos ────────────────────
  const insF = await insiden('A4', uid, UNAME, 1, 1);
  const putaranF = await jalankanResponsPenjaga();
  const tF = (await barisTindakan(insF))[0] ?? {};
  invalidasiTahanan();
  const tahanF = await fiturDitahan('wewenang');
  const nonSa = await cekTahananFitur('wewenang', { role: 'ADMIN' });
  const saLolos = await cekTahananFitur('wewenang', { role: 'SUPER_ADMIN' });
  cek('F1 A4 mode AKTIF = TAHAN_FITUR wewenang', putaranF.aktif === 1 && tF.jenis === 'TAHAN_FITUR' && tF.fitur === 'wewenang'
    && tF.status === 'AKTIF' && !!tahanF, JSON.stringify(tF));
  cek('F2 fitur ditahan menolak non-SA dengan 423 + Retry-After', nonSa?.status === 423 && !!nonSa.headers.get('retry-after')
    && /ditahan sementara/.test(JSON.stringify(await nonSa.clone().json())));
  cek('F3 Super Admin tidak ikut ditahan', saLolos === null);
  await cabutTindakan(Number(tF.id), 'uji-sa');
  invalidasiTahanan();
  cek('F4 cabut tahanan melepas fitur', (await fiturDitahan('wewenang')) === null);

  // ── G. A6: kunci akun + paksa logout + fitur penyalahgunaan ──────────────────
  const sesiG = `uji-penjaga3-${RX}`;
  await buatSesi(sesiG);
  const [a6Awal, a6Akhir] = await auditJenis('RIMA_QUERY_ABUSE', uid, UNAME);
  const insG = await insiden('A6', uid, UNAME, a6Awal, a6Akhir, 1);
  await jalankanResponsPenjaga();
  const tG = (await barisTindakan(insG))[0] ?? {};
  const statusG = await kunciSesi(sesiG);
  invalidasiTahanan();
  cek('G1 A6 = kunci akun + fitur penyalahgunaan:rima', tG.jenis === 'KUNCI_AKUN' && tG.fitur === 'penyalahgunaan:rima'
    && tG.status === 'AKTIF' && !!statusG.lock && !!statusG.invalid, JSON.stringify(tG));
  cek('G2 A6 menahan fitur Rima', (await fiturDitahan('penyalahgunaan:rima')) !== null);
  await cabutTindakan(Number(tG.id), 'uji-sa');

  // ── H. Akun Super Admin tidak pernah ditindak otomatis ──────────────────────
  if (!saId) {
    cek('H0 pengguna SUPER_ADMIN tersedia untuk uji', false, 'tidak ada SUPER_ADMIN');
  } else {
    const sebelumLock = await angka('SELECT COUNT(*) AS n FROM users WHERE id = ? AND locked_until IS NOT NULL', [saId]);
    const insH = await insiden('A2', saId, saNama, 1, 1);
    await jalankanResponsPenjaga();
    const tH = (await barisTindakan(insH))[0] ?? {};
    const sesudahLock = await angka('SELECT COUNT(*) AS n FROM users WHERE id = ? AND locked_until IS NOT NULL', [saId]);
    cek('H1 A2 untuk SUPER_ADMIN = CATAT_SAJA, tidak dikunci', tH.jenis === 'CATAT_SAJA' && tH.status === 'SELESAI'
      && String(tH.alasan).includes('Super Admin') && sebelumLock === sesudahLock, JSON.stringify(tH));
  }
} finally {
  try {
    for (const id of insidenUji) {
      await conn.query('DELETE FROM penjaga_tindakan WHERE insiden_id = ?', [id]);
    }
    if (insidenUji.length) {
      await conn.query('DELETE FROM penjaga_insiden WHERE id IN (?)', [insidenUji]);
    }
    await conn.query('DELETE FROM penjaga_tindakan WHERE sasaran = ?', [`user:${uid}`]);
    await conn.query(
      "DELETE FROM audit_log WHERE id > ? AND (event_type = 'PENJAGA_TINDAKAN' OR username = 'uji-penjaga' OR ip_address IN (?, ?))",
      [auditMulai, IP1, IP2],
    );
    await conn.query("DELETE FROM notifications WHERE id > ? AND type IN ('PENJAGA_INSIDEN','IP_DIBLOKIR')", [notifMulai]);
    await conn.query('DELETE FROM ip_blokir WHERE ip IN (?, ?)', [IP1, IP2]);
    await conn.query("DELETE FROM blud_locks WHERE entity = 'ip_blokir' AND key_id IN (?, ?)", [IP1, IP2]);
    if (uid) {
      await conn.query('DELETE FROM user_sessions WHERE user_id = ?', [uid]);
      await conn.query('DELETE FROM users WHERE id = ?', [uid]);
    }
    for (const [k, v] of backupConfig) await tulisConfig(k, v);
  } catch (e) {
    console.error('cleanup gagal', e);
  }
  try { await conn.end(); } catch { /* sudah tertutup */ }
}

console.log(`\n${gagal === 0 ? 'OK' : 'GAGAL'} test-penjaga-respons-db: ${lulus} lulus, ${gagal} gagal`);
process.exit(gagal === 0 ? 0 : 1);
