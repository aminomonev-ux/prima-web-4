// Uji regresi blokir IP dengan MySQL sungguhan.
// USAGE: npx tsx --env-file=.env.local scripts/test-blokir-ip-db.mts
// Tabel `ip_blokir` WAJIB sudah dimigrasi (docs/migrations/migration-blokir-ip.sql).
// Data uji memakai rentang dokumentasi 203.0.113.x dan dibersihkan persis di awal & akhir.
import mysql from 'mysql2/promise';
import crypto from 'node:crypto';

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  process.env.JWT_SECRET = 'uji-blokir-ip-db-jwt-secret-minimal-32-karakter';
}
process.env.TRUST_PROXY_HEADERS = 'true';

const IP_A = '203.0.113.77';
const IP_B = '203.0.113.78';
const IP_C = '203.0.113.88';
const IP_LOOP = '127.0.0.1';
const IP_UNKNOWN = 'unknown';
const SEMUA_IP = [IP_A, IP_B, IP_C, IP_LOOP, IP_UNKNOWN];
const SESSION_UJI = `uji-blokir-${crypto.randomBytes(6).toString('hex')}`;

let lulus = 0, gagal = 0;
function cek(nama: string, syarat: boolean, catatan = '') {
  if (syarat) { lulus++; console.log(`  ok    ${nama.padEnd(58)} ${catatan}`); }
  else { gagal++; console.log(`  GAGAL ${nama.padEnd(58)} ${catatan}`); }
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

async function siapkanTabel() {
  const [t] = await conn.query("SHOW TABLES LIKE 'ip_blokir'");
  if (!Array.isArray(t) || t.length === 0) {
    throw new Error('Tabel ip_blokir belum ada. Jalankan docs/migrations/migration-blokir-ip.sql dulu.');
  }
}

async function bersihkan(ipList: string[], sessionId: string) {
  if (ipList.length) {
    await conn.query('DELETE FROM ip_blokir WHERE ip IN (?)', [ipList]);
    await conn.query('DELETE FROM audit_log WHERE ip_address IN (?)', [ipList]);
    await conn.query('DELETE FROM blud_locks WHERE entity = ? AND key_id IN (?)', ['ip_blokir', ipList]);
    for (const ip of ipList) {
      await conn.query("DELETE FROM notifications WHERE type = 'IP_DIBLOKIR' AND pesan LIKE ?", [`%${ip}%`]);
    }
  }
  if (sessionId) await conn.query('DELETE FROM user_sessions WHERE session_id = ?', [sessionId]);
  await conn.query('DELETE FROM ip_blokir WHERE ip IN (?) AND alasan LIKE ?', [[IP_A, IP_B, IP_C], 'uji %']);
}

async function gagalLogin(ip: string, n: number) {
  const rows = Array.from({ length: n }, () => [null, 'uji-blokir', 'LOGIN_FAILED', ip, 'uji', 'uji blokir ip']);
  if (!rows.length) return;
  await conn.query('INSERT INTO audit_log (user_id, username, event_type, ip_address, user_agent, detail) VALUES ?', [rows]);
}

const {
  ipDiblokir, blokirBilaMelewatiAmbang, blokirIp, cabutBlokir, alasanTidakBolehDiblokir, bacaAturBlokir,
} = await import('../lib/security/blokir-data');

let aturLama: string | null = null;
let adaAturLama = false;

async function bacaAturLama() {
  const [rows] = await conn.query("SELECT value FROM app_config WHERE `key` = 'blokir_ip_atur' LIMIT 1");
  const r = (rows as Array<{ value: string }>)[0];
  if (r) { adaAturLama = true; aturLama = String(r.value); }
}

async function pasangAturUji() {
  const atur = JSON.stringify({ aktif: true, ambangGagal: 3, jendelaMenit: 10, lamaBlokirMenit: 30, dikecualikan: [IP_C] });
  await conn.query("INSERT INTO app_config (`key`, value) VALUES ('blokir_ip_atur', ?) ON DUPLICATE KEY UPDATE value = VALUES(value)", [atur]);
}

async function pulihkanAtur() {
  if (adaAturLama && aturLama !== null) {
    await conn.query("UPDATE app_config SET value = ? WHERE `key` = 'blokir_ip_atur'", [aturLama]);
  } else {
    await conn.query("DELETE FROM app_config WHERE `key` = 'blokir_ip_atur'");
  }
}

async function jumlahNotif(ip: string): Promise<number> {
  const [r] = await conn.query("SELECT COUNT(*) AS n FROM notifications WHERE type = 'IP_DIBLOKIR' AND pesan LIKE ?", [`%${ip}%`]);
  return Number((r as Array<{ n: number }>)[0]?.n ?? 0);
}

async function barisBlokir(ip: string) {
  const [r] = await conn.query("SELECT id, DATE_FORMAT(sampai, '%Y-%m-%d %H:%i:%s') AS sampai, sumber, oleh, DATE_FORMAT(dicabut_pada, '%Y-%m-%d %H:%i:%s') AS dicabut_pada FROM ip_blokir WHERE ip = ? ORDER BY id DESC", [ip]);
  return r as Array<{ id: number; sampai: string | null; sumber: string; oleh: string | null; dicabut_pada: string | null }>;
}

try {
  await siapkanTabel();
  await bacaAturLama();
  await bersihkan(SEMUA_IP, SESSION_UJI);

  // ── A. Gagal login sampai ambang → IP terblokir + satu notifikasi
  await pasangAturUji();
  await gagalLogin(IP_A, 3);
  const hasilA = await blokirBilaMelewatiAmbang(IP_A);
  cek('A1 gagal login mencapai ambang → diblokir', hasilA.diblokir && hasilA.jumlah >= 3, JSON.stringify(hasilA));
  const statusA = await ipDiblokir(IP_A);
  cek('A2 ipDiblokir memulangkan diblokir + sisa menit', statusA.diblokir && statusA.sisaMenit > 0, JSON.stringify(statusA));
  cek('A3 satu baris blokir aktif', (await barisBlokir(IP_A)).filter((b) => !b.dicabut_pada).length === 1);
  cek('A4 notifikasi IP_DIBLOKIR terkirim sekali', (await jumlahNotif(IP_A)) === 1, String(await jumlahNotif(IP_A)));
  const { n: auditA } = ((await conn.query(
    "SELECT COUNT(*) AS n FROM audit_log WHERE ip_address = ? AND event_type = 'IP_DIBLOKIR' AND username = 'SISTEM'", [IP_A],
  ))[0] as Array<{ n: number }>)[0];
  cek('A5 blokir otomatis tercatat di audit_log', Number(auditA) === 1, String(auditA));

  // ── B. Login berikutnya dari IP terblokir ditolak 403 lewat route login (header Cf-Connecting-Ip)
  const { POST: loginPost } = await import('../app/api/auth/login/route');
  const { NextRequest } = await import('next/server');
  const reqLogin = (ip: string) => new NextRequest('http://localhost/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
    body: '{}',
  });
  const resBlok = await loginPost(reqLogin(IP_A));
  cek('B1 POST login dari IP terblokir → 403', resBlok.status === 403, `status=${resBlok.status}`);
  // Percobaan kedua dari IP terblokir tidak menambah baris LOGIN_BLOCKED (penahan log 5 menit).
  const { count: blokSebelum } = ((await conn.query(
    "SELECT COUNT(*) AS count FROM audit_log WHERE ip_address = ? AND event_type = 'LOGIN_BLOCKED'", [IP_A],
  ))[0] as Array<{ count: number }>)[0];
  const resBlok2 = await loginPost(reqLogin(IP_A));
  const { count: blokSesudah } = ((await conn.query(
    "SELECT COUNT(*) AS count FROM audit_log WHERE ip_address = ? AND event_type = 'LOGIN_BLOCKED'", [IP_A],
  ))[0] as Array<{ count: number }>)[0];
  cek('B2 percobaan berulang tetap 403 tanpa baris LOGIN_BLOCKED baru', resBlok2.status === 403 && blokSesudah === blokSebelum,
    `${blokSebelum}→${blokSesudah}`);

  // ── C. Perpanjangan blokir: tenggat terjauh menang, baris tetap satu, notifikasi tidak berulang
  const awal = (await barisBlokir(IP_A))[0];
  cek('C1 baris blokir awal ada', !!awal?.sampai, String(awal?.sampai));
  const ext = await blokirIp(IP_A, { alasan: 'uji perpanjangan', sumber: 'MANUAL', lamaMenit: 120, oleh: 'uji' });
  const setelahExt = (await barisBlokir(IP_A))[0];
  cek('C2 perpanjangan tidak melahirkan baris baru', ext.baru === false && setelahExt.id === awal.id);
  cek('C3 sampai bertambah jauh (120 menit)', !!setelahExt.sampai && new Date(setelahExt.sampai.replace(' ', 'T')).getTime() > Date.now() + 110 * 60_000, String(setelahExt.sampai));
  cek('C3b perpanjangan manual mengganti sumber & oleh', setelahExt.sumber === 'MANUAL' && setelahExt.oleh === 'uji', `${setelahExt.sumber}·${setelahExt.oleh}`);
  const pendek = await blokirIp(IP_A, { alasan: 'uji lebih pendek', sumber: 'MANUAL', lamaMenit: 5, oleh: 'uji' });
  const setelahPendek = (await barisBlokir(IP_A))[0];
  cek('C4 perpanjangan pendek tidak memperpendek tenggat', pendek.baru === false && setelahPendek.sampai === setelahExt.sampai);
  await blokirBilaMelewatiAmbang(IP_A);
  cek('C5 notifikasi tidak berulang saat blokir diperpanjang', (await jumlahNotif(IP_A)) === 1, String(await jumlahNotif(IP_A)));
  const { n: auditExt } = ((await conn.query(
    "SELECT COUNT(*) AS n FROM audit_log WHERE ip_address = ? AND event_type = 'IP_DIBLOKIR' AND username = 'SISTEM'", [IP_A],
  ))[0] as Array<{ n: number }>)[0];
  cek('C5b audit blokir otomatis tidak berulang saat diperpanjang', Number(auditExt) === 1, String(auditExt));

  // ── D. Pencabutan bekerja & login tidak lagi 403
  const dicabut = await cabutBlokir(awal.id, 'uji');
  cek('D1 cabutBlokir memulangkan IP', dicabut === IP_A);
  cek('D2 sesudah dicabut ipDiblokir false', (await ipDiblokir(IP_A)).diblokir === false);
  const resTerbuka = await loginPost(reqLogin(IP_A));
  cek('D3 login dari IP dicabut tidak lagi 403', resTerbuka.status !== 403, `status=${resTerbuka.status}`);

  // ── E. 'unknown' & loopback tidak pernah terblokir
  await gagalLogin(IP_UNKNOWN, 5);
  await gagalLogin(IP_LOOP, 5);
  cek('E1 unknown tidak diblokir', !(await blokirBilaMelewatiAmbang(IP_UNKNOWN)).diblokir);
  cek('E2 loopback tidak diblokir', !(await blokirBilaMelewatiAmbang(IP_LOOP)).diblokir);
  let tolakUnknown = false, tolakLoop = false;
  try { await blokirIp(IP_UNKNOWN, { alasan: 'uji', sumber: 'MANUAL', lamaMenit: 5, oleh: 'uji' }); } catch { tolakUnknown = true; }
  try { await blokirIp(IP_LOOP, { alasan: 'uji', sumber: 'MANUAL', lamaMenit: 5, oleh: 'uji' }); } catch { tolakLoop = true; }
  cek('E3 blokirIp menolak unknown & loopback', tolakUnknown && tolakLoop);
  cek('E4 tidak ada baris ip_blokir untuk keduanya', (await barisBlokir(IP_UNKNOWN)).length === 0 && (await barisBlokir(IP_LOOP)).length === 0);

  // ── F. Daftar pengecualian: IP dikecualikan tidak diblokir otomatis
  await gagalLogin(IP_C, 3);
  const tolakC = await alasanTidakBolehDiblokir(IP_C);
  const hasilC = await blokirBilaMelewatiAmbang(IP_C);
  cek('F1 alasan pengecualian menyebut daftar', !!tolakC && /pengecualian/i.test(tolakC), String(tolakC));
  cek('F2 IP dikecualikan tidak diblokir otomatis', !hasilC.diblokir && (await barisBlokir(IP_C)).length === 0);
  let tolakManualC = false;
  try {
    await blokirIp(IP_C, { alasan: 'uji manual dikecualikan', sumber: 'MANUAL', lamaMenit: 5, oleh: 'uji' });
  } catch (e) { tolakManualC = e instanceof Error && /pengecualian/i.test(e.message); }
  cek('F3 blokirIp menolak IP dikecualikan (cek di dalam transaksi)', tolakManualC && (await barisBlokir(IP_C)).length === 0);

  // ── G. Pengecualian sesi aktif Super Admin
  const [saRows] = await conn.query("SELECT id, username FROM users WHERE role = 'SUPER_ADMIN' LIMIT 1");
  const sa = (saRows as Array<{ id: number; username: string }>)[0];
  if (!sa) {
    cek('G0 pengguna SUPER_ADMIN tersedia untuk uji', false, 'tidak ada SUPER_ADMIN di users');
  } else {
    await conn.query(
      'INSERT INTO user_sessions (session_id, user_id, username, role, ip_address, user_agent) VALUES (?, ?, ?, ?, ?, ?)',
      [SESSION_UJI, sa.id, sa.username, 'SUPER_ADMIN', IP_B, 'uji-blokir'],
    );
    await gagalLogin(IP_B, 3);
    const tolakB = await alasanTidakBolehDiblokir(IP_B);
    const hasilB = await blokirBilaMelewatiAmbang(IP_B);
    cek('G1 IP dengan sesi aktif Super Admin tidak diblokir', !hasilB.diblokir && /Super Admin/.test(String(tolakB)), String(tolakB));
    cek('G2 tidak ada baris blokir untuk IP tersebut', (await barisBlokir(IP_B)).length === 0);
    let tolakManualB = false;
    try {
      await blokirIp(IP_B, { alasan: 'uji manual sesi SA', sumber: 'MANUAL', lamaMenit: 5, oleh: 'uji' });
    } catch (e) { tolakManualB = e instanceof Error && /Super Admin/.test(e.message); }
    cek('G2b blokirIp menolak IP dengan sesi aktif Super Admin', tolakManualB && (await barisBlokir(IP_B)).length === 0);
    await conn.query('UPDATE user_sessions SET invalidated_at = NOW() WHERE session_id = ?', [SESSION_UJI]);
    const hasilB2 = await blokirBilaMelewatiAmbang(IP_B);
    cek('G3 sesudah sesi SA berakhir, ambang kembali memblokir', hasilB2.diblokir && (await ipDiblokir(IP_B)).diblokir);
    cek('G4 notifikasi blokir IP_B terkirim sekali', (await jumlahNotif(IP_B)) === 1, String(await jumlahNotif(IP_B)));
  }

  // ── H. Atur dibaca ulang sesuai app_config
  const aturTerbaca = await bacaAturBlokir();
  cek('H1 atur blokir terbaca dari app_config', aturTerbaca.ambangGagal === 3 && aturTerbaca.dikecualikan.includes(IP_C), JSON.stringify(aturTerbaca));

  // ── I. Bentuk IPv4 terpetakan ::ffff: diseragamkan
  await blokirIp(`::ffff:${IP_A}`, { alasan: 'uji bentuk ipv4 terpetakan', sumber: 'MANUAL', lamaMenit: 5, oleh: 'uji' });
  cek('I1 ::ffff: IP_A disimpan sebagai IPv4 biasa & terbaca diblokir',
    (await barisBlokir(IP_A)).filter((b) => !b.dicabut_pada).length === 1
    && (await ipDiblokir(IP_A)).diblokir && (await ipDiblokir(`::ffff:${IP_A}`)).diblokir);
  cek('I2 tidak ada baris terpisah untuk bentuk ::ffff:', (await barisBlokir(`::ffff:${IP_A}`)).length === 0);
} finally {
  try { await bersihkan(SEMUA_IP, SESSION_UJI); await pulihkanAtur(); } catch (e) { console.error('cleanup gagal', e); }
  try { await conn.end(); } catch { /* sudah tertutup */ }
}

console.log(`\n${gagal === 0 ? 'OK' : 'GAGAL'} test-blokir-ip-db: ${lulus} lulus, ${gagal} gagal`);
process.exit(gagal === 0 ? 0 : 1);
