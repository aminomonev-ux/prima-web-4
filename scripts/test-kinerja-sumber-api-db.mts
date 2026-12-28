// scripts/test-kinerja-sumber-api-db.mts — uji API tambah/aktif-nonaktif/hapus sumber
// terhadap MySQL pengembangan lewat server dev.
//
// Jalankan: npx tsx --env-file=.env.local scripts/test-kinerja-sumber-api-db.mts
// Server dev harus hidup di BASE_URL (bawaan http://127.0.0.1:3000).
// Sumber uji memakai kode unik dan dihapus lagi di akhir; jejak audit dibiarkan.
import { SignJWT } from 'jose';
import mysql from 'mysql2/promise';

const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const secret = process.env.JWT_SECRET;
if (!secret || secret.length < 32) {
  console.error('JWT_SECRET (min 32 karakter) wajib ada — jalankan dengan --env-file=.env.local.');
  process.exit(1);
}

let lulus = 0;
const gagal: string[] = [];
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`); }
  else { gagal.push(nama); console.log(`FAIL  ${nama}${ket ? ' — ' + ket : ''}`); }
}

async function adminPengembangan() {
  const c = await mysql.createConnection({
    host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE,
  });
  try {
    const [rows] = await c.query(
      "SELECT id, username, role FROM users WHERE role = 'SUPER_ADMIN' AND status NOT IN ('NONAKTIF', 'MENUNGGU') ORDER BY id LIMIT 1",
    ) as [{ id: number; username: string; role: string }[], unknown];
    return rows[0] ?? null;
  } finally {
    await c.end();
  }
}

const admin = await adminPengembangan();
if (!admin) { console.error('Tidak ada akun SUPER_ADMIN aktif di MySQL pengembangan.'); process.exit(1); }

const nowSec = Math.floor(Date.now() / 1000);
const token = await new SignJWT({
  userId: admin.id, username: admin.username, role: admin.role, email: '',
  lastActive: Date.now(), originalIat: nowSec,
}).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('1h').sign(new TextEncoder().encode(secret));

async function panggil(metode: string, path: string, body?: unknown) {
  const res = await fetch(BASE + path, {
    method: metode,
    headers: {
      cookie: `prima_session=${token}`,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json: Record<string, unknown> | null = null;
  try { json = await res.json() as Record<string, unknown>; } catch { /* bukan JSON */ }
  return { status: res.status, json };
}

const kode = `UJI_API_${Date.now().toString(36).toUpperCase()}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
const kodeAktif = `UJI_BA_A_${Date.now().toString(36).toUpperCase()}`;
const kodeNonaktif = `UJI_BA_N_${Date.now().toString(36).toUpperCase()}`;
const kodeRace = `UJI_RACE_${Date.now().toString(36).toUpperCase()}`;
const kodeRaceSimpan = `UJI_RACE_SIMPAN_${Date.now().toString(36).toUpperCase()}`;
const TAHUN_UJI = '2099';
let terhapus = false;
let db: mysql.Connection | null = null;
let connRace: mysql.Connection | null = null;

try {
  try {
    const cek = await fetch(BASE + '/login');
    if (!cek.ok) throw new Error(`GET /login ${cek.status}`);
  } catch (e) {
    console.error(`Server dev tidak dapat dihubungi di ${BASE}. Jalankan dulu dev server. (${String(e)})`);
    process.exit(1);
  }

  console.log(`\n── Uji API sumber di MySQL pengembangan (${kode}) ─────────────────`);

  const tambah = await panggil('POST', '/api/kinerja/sumber', { kode, nama: 'Uji API Sumber', warna: '#0ea5e9', urut: 987 });
  const sTambah = (tambah.json?.sumber ?? {}) as Record<string, unknown>;
  ok('T1 POST tambah sumber → 201, tersimpan aktif', tambah.status === 201 && tambah.json?.ok === true
    && sTambah.kode === kode && sTambah.nama === 'Uji API Sumber' && sTambah.warna === '#0ea5e9'
    && sTambah.urut === 987 && sTambah.aktif === true, JSON.stringify(tambah));

  const ganda = await panggil('POST', '/api/kinerja/sumber', { kode, nama: 'Uji Ganda', warna: '#0ea5e9', urut: 1 });
  ok('T2 POST kode yang sama → 409 SUMBER_ADA', ganda.status === 409 && ganda.json?.code === 'SUMBER_ADA', JSON.stringify(ganda));

  const daftar1 = await panggil('GET', '/api/kinerja/sumber');
  const baris1 = ((daftar1.json?.sumber ?? []) as { kode: string; aktif: boolean }[]).find(s => s.kode === kode);
  ok('T3 GET daftar memuat sumber baru sebagai aktif', daftar1.status === 200 && baris1?.aktif === true, JSON.stringify(baris1));

  const nonaktif = await panggil('PATCH', `/api/kinerja/sumber/${encodeURIComponent(kode)}`, { aktif: false });
  const sNon = (nonaktif.json?.sumber ?? {}) as Record<string, unknown>;
  ok('T4 PATCH aktif:false → sumber nonaktif', nonaktif.status === 200 && sNon.aktif === false, JSON.stringify(nonaktif));

  const daftar2 = await panggil('GET', '/api/kinerja/sumber');
  const baris2 = ((daftar2.json?.sumber ?? []) as { kode: string; aktif: boolean }[]).find(s => s.kode === kode);
  ok('T5 GET daftar tetap menampilkan sumber nonaktif', daftar2.status === 200 && baris2?.aktif === false, JSON.stringify(baris2));

  const aktifLagi = await panggil('PATCH', `/api/kinerja/sumber/${encodeURIComponent(kode)}`, { aktif: true, nama: 'Uji API Aktif' });
  const sAktif = (aktifLagi.json?.sumber ?? {}) as Record<string, unknown>;
  ok('T6 PATCH aktif:true + nama → aktif kembali dan nama berubah',
    aktifLagi.status === 200 && sAktif.aktif === true && sAktif.nama === 'Uji API Aktif', JSON.stringify(aktifLagi));

  const hapus = await panggil('DELETE', `/api/kinerja/sumber/${encodeURIComponent(kode)}`);
  ok('T7 DELETE sumber tanpa data → 200', hapus.status === 200 && hapus.json?.ok === true, JSON.stringify(hapus));
  if (hapus.status === 200) terhapus = true;

  const daftar3 = await panggil('GET', '/api/kinerja/sumber');
  const masihAda = ((daftar3.json?.sumber ?? []) as { kode: string }[]).some(s => s.kode === kode);
  ok('T8 GET daftar sesudah hapus tidak memuat sumber uji', daftar3.status === 200 && !masihAda);

  db = await mysql.createConnection({
    host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE,
  });

  // ── T9: belanja-auto hanya menjumlah sumber aktif ────────────────────────
  const tambahA = await panggil('POST', '/api/kinerja/sumber', { kode: kodeAktif, nama: 'Uji Aktif BA', warna: '#0ea5e9', urut: 990 });
  const tambahN = await panggil('POST', '/api/kinerja/sumber', { kode: kodeNonaktif, nama: 'Uji Nonaktif BA', warna: '#64748b', urut: 991 });
  const matikanN = await panggil('PATCH', `/api/kinerja/sumber/${encodeURIComponent(kodeNonaktif)}`, { aktif: false });
  ok('[setup T9] sumber uji aktif/nonaktif siap',
    tambahA.status === 201 && tambahN.status === 201 && matikanN.status === 200, JSON.stringify([tambahA.status, tambahN.status, matikanN.status]));

  const [bludRows] = await db.query("SELECT aktif FROM kinerja_sumber WHERE kode = 'BLUD'") as [{ aktif: unknown }[], unknown];
  const adaBlud = bludRows.length > 0;
  const bludAktif = adaBlud && (bludRows[0].aktif === true || Number(bludRows[0].aktif) === 1);
  const [dasarRows] = await db.query(
    `SELECT COALESCE(SUM(CASE WHEN r.sumber = 'BLUD' THEN r.real_keuangan ELSE 0 END), 0) AS blud,
            COALESCE(SUM(r.real_keuangan), 0) AS daerah
     FROM kinerja_realisasi r JOIN kinerja_sumber s ON s.kode = r.sumber AND s.aktif = TRUE
     WHERE r.tahun = ? AND r.bulan = 12`,
    [TAHUN_UJI],
  ) as [{ blud: unknown; daerah: unknown }[], unknown];
  const dasarBlud = Number(dasarRows[0]?.blud ?? 0);
  const dasarDaerah = Number(dasarRows[0]?.daerah ?? 0);

  const insertRealisasi = async (sumber: string, nilai: number) => {
    await db!.execute(
      `INSERT INTO kinerja_realisasi
         (tahun, sumber, bulan, ssk_canonical_id, ssk_versi_tipe, ssk_versi_seq, keterangan, real_fisik, real_keuangan)
       VALUES (?, ?, 12, '', 'MURNI', 0, 'UJI_BELANJA_AUTO', 0, ?)`,
      [TAHUN_UJI, sumber, nilai],
    );
  };
  await insertRealisasi(kodeAktif, 1000);
  await insertRealisasi(kodeNonaktif, 2000);
  if (adaBlud) await insertRealisasi('BLUD', 500);

  const auto = await panggil('GET', `/api/kinerja/pendapatan/belanja-auto?tahun=${TAHUN_UJI}&bulan=12`);
  const harapBlud = dasarBlud + (bludAktif ? 500 : 0);
  const harapDaerah = dasarDaerah + 1000 + (bludAktif ? 500 : 0);
  ok('T9 belanja-auto tidak menjumlah sumber nonaktif',
    auto.status === 200 && auto.json?.ok === true
      && Number(auto.json?.blud) === harapBlud && Number(auto.json?.daerah) === harapDaerah,
    `dapat=${JSON.stringify(auto.json)} harap blud=${harapBlud} daerah=${harapDaerah}`);

  // ── T10: hapus sumber menunggu transaksi tulis yang memegang kunci sumber ──
  const tambahRace = await panggil('POST', '/api/kinerja/sumber', { kode: kodeRace, nama: 'Uji Race Sumber', warna: '#f59e0b', urut: 992 });
  ok('[setup T10] sumber race siap', tambahRace.status === 201, JSON.stringify(tambahRace));

  connRace = await mysql.createConnection({
    host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE,
  });
  await connRace.query('START TRANSACTION');
  await connRace.execute('SELECT kode FROM kinerja_sumber WHERE kode = ? FOR UPDATE', [kodeRace]);

  let selesaiDini = false;
  const janjiKelompok = panggil('POST', '/api/kinerja/kelompok-rekening', {
    tahun: TAHUN_UJI, sumber: kodeRace, nama: 'UJI RACE SUMBER',
  }).then((r) => { selesaiDini = true; return r; });
  await new Promise((r) => setTimeout(r, 700));
  const tertahan = !selesaiDini;
  if (tertahan) {
    await connRace.execute('DELETE FROM kinerja_sumber WHERE kode = ?', [kodeRace]);
    await connRace.query('COMMIT');
  } else {
    await connRace.query('ROLLBACK');
  }
  const balasKelompok = await janjiKelompok;
  ok('T10 tulis menunggu kunci sumber, lalu ditolak setelah sumber dihapus',
    tertahan && balasKelompok.status === 400 && balasKelompok.json?.code === 'SUMBER_TIDAK_ADA',
    `tertahan=${tertahan} balasan=${JSON.stringify(balasKelompok)}`);

  const [sisaKelompok] = await db.query(
    'SELECT COUNT(*) AS n FROM kinerja_kelompok_rekening WHERE tahun = ? AND sumber = ?',
    [TAHUN_UJI, kodeRace],
  ) as [{ n: unknown }[], unknown];
  ok('T11 tidak ada baris kelompok yatim setelah hapus sumber', Number(sisaKelompok[0]?.n ?? 0) === 0, JSON.stringify(sisaKelompok));

  // ── T12: hapus sumber menunggu transaksi Simpan Realisasi yang memegang kunci sumber ──
  const pemanasan = await panggil('PUT', '/api/kinerja/realisasi', {
    tahun: TAHUN_UJI, sumber: 'SUMBER_UJI_TIDAK_ADA', rows: [],
  });
  ok('[setup T12] rute simpan realisasi siap',
    pemanasan.status === 400 && pemanasan.json?.code === 'SUMBER_TIDAK_ADA', JSON.stringify(pemanasan));
  const tambahRaceSimpan = await panggil('POST', '/api/kinerja/sumber', {
    kode: kodeRaceSimpan, nama: 'Uji Race Simpan Realisasi', warna: '#14b8a6', urut: 993,
  });
  ok('[setup T12] sumber race simpan realisasi siap', tambahRaceSimpan.status === 201, JSON.stringify(tambahRaceSimpan));

  await connRace.query('START TRANSACTION');
  await connRace.execute('SELECT kode FROM kinerja_sumber WHERE kode = ? FOR UPDATE', [kodeRaceSimpan]);
  let selesaiSimpanDini = false;
  const janjiSimpan = panggil('PUT', '/api/kinerja/realisasi', {
    tahun: TAHUN_UJI,
    sumber: kodeRaceSimpan,
    rows: [{
      bulan: 1, ssk_canonical_id: 'UJI-RACE-SIMPAN', ssk_versi_tipe: 'MURNI', ssk_versi_seq: 0,
      keterangan: 'UJI RACE SIMPAN REALISASI', program: '', kegiatan: '', subkegiatan: '', uraian_ssk: '',
      real_fisik: 0, real_keuangan: 123456,
    }],
  }).then((r) => { selesaiSimpanDini = true; return r; });
  await new Promise((r) => setTimeout(r, 1000));
  const tertahanSimpan = !selesaiSimpanDini;
  if (tertahanSimpan) {
    await connRace.execute('DELETE FROM kinerja_sumber WHERE kode = ?', [kodeRaceSimpan]);
    await connRace.query('COMMIT');
  } else {
    await connRace.query('ROLLBACK');
  }
  const balasSimpan = await janjiSimpan;
  ok('T12 simpan realisasi menunggu kunci sumber, lalu ditolak setelah sumber dihapus',
    tertahanSimpan && balasSimpan.status === 400 && balasSimpan.json?.code === 'SUMBER_TIDAK_ADA',
    `tertahan=${tertahanSimpan} balasan=${JSON.stringify(balasSimpan)}`);

  const [sisaRealisasi] = await db.query(
    'SELECT COUNT(*) AS n FROM kinerja_realisasi WHERE tahun = ? AND sumber = ?',
    [TAHUN_UJI, kodeRaceSimpan],
  ) as [{ n: unknown }[], unknown];
  ok('T13 tidak ada baris realisasi yatim setelah hapus sumber', Number(sisaRealisasi[0]?.n ?? 0) === 0, JSON.stringify(sisaRealisasi));
} finally {
  if (connRace) {
    try { await connRace.query('ROLLBACK'); } catch { /* sudah commit */ }
    try { await connRace.end(); } catch { /* tutup */ }
  }
  if (db) {
    try {
      await db.execute("DELETE FROM kinerja_kelompok_rekening WHERE tahun = ? AND sumber = ?", [TAHUN_UJI, kodeRace]);
      await db.execute("DELETE FROM kinerja_realisasi WHERE tahun = ? AND sumber IN (?, ?)", [TAHUN_UJI, kodeRace, kodeRaceSimpan]);
      await db.execute("DELETE FROM kinerja_realisasi WHERE tahun = ? AND keterangan = 'UJI_BELANJA_AUTO'", [TAHUN_UJI]);
      await db.execute("DELETE FROM kinerja_riwayat_simpan WHERE tahun = ? AND sumber IN (?, ?)", [TAHUN_UJI, kodeRace, kodeRaceSimpan]);
      await db.execute("DELETE FROM blud_locks WHERE entity = 'kinerja_realisasi' AND key_id IN (?, ?)", [`${TAHUN_UJI}:${kodeRace}`, `${TAHUN_UJI}:${kodeRaceSimpan}`]);
      await db.query('DELETE FROM kinerja_sumber WHERE kode IN (?, ?, ?, ?)', [kodeAktif, kodeNonaktif, kodeRace, kodeRaceSimpan]);
    } catch { /* bersihkan */ }
    try { await db.end(); } catch { /* tutup */ }
  }
  if (!terhapus) {
    try { await panggil('DELETE', `/api/kinerja/sumber/${encodeURIComponent(kode)}`); } catch { /* bersihkan */ }
  }
}

console.log(`\n${gagal.length === 0 ? 'LULUS' : 'GAGAL'} — ${lulus} lulus, ${gagal.length} gagal`);
if (gagal.length > 0) { console.log('Gagal: ' + gagal.join(', ')); process.exit(1); }
process.exit(0);
