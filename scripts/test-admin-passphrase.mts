// scripts/test-admin-passphrase.mts — regresi gerbang passphrase Super Admin + menu IP Server.
// Tanpa DB: pola murni, pembacaan jejak Cloudflare, dan pemeriksaan statis berkas/gerbang.
//   npx tsx scripts/test-admin-passphrase.mts
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BATAS_SALAH_PASSPHRASE, langkahSesudahSalah, menitBekuUntuk, periksaPassphraseBaru, sisaMenitBeku,
} from '../lib/security/admin-passphrase';
import { bacaCatatanIp, catatCekIp, parseIpDariTrace } from '../lib/admin/ip-server';
import { GOLONGAN_PANTAU } from '../lib/security/pantau-audit';
import { RETENSI_PERISTIWA } from '../lib/security/retensi-audit';
import { modulAudit } from '../lib/security/jenis-audit';
import { MIGRASI_WAJIB } from '../lib/admin/migrasi-wajib';

const AKAR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baca = (p: string) => readFileSync(path.join(AKAR, p), 'utf8');
let lulus = 0;
const gagal: string[] = [];
function cek(nama: string, syarat: boolean) { if (syarat) lulus++; else gagal.push(nama); }

// ── A. Aturan passphrase ─────────────────────────────────────────────────────
cek('A1 passphrase pendek ditolak', periksaPassphraseBaru('pendek123') !== null);
cek('A2 tanpa angka ditolak', periksaPassphraseBaru('hurufsajatanpaangka') !== null);
cek('A3 tanpa huruf ditolak', periksaPassphraseBaru('12345678901234') !== null);
cek('A4 12 karakter huruf+angka diterima', periksaPassphraseBaru('abcdefghij12') === null);
cek('A5 terlalu panjang ditolak', periksaPassphraseBaru('a1'.repeat(65)) !== null);
cek('A6 tepat 128 karakter diterima', periksaPassphraseBaru('a1'.repeat(64)) === null);

const salah1 = langkahSesudahSalah(0, 0);
cek('A7 salah pertama belum dikunci & sisa 4', !salah1.dikunci && salah1.sisaSebelumBeku === 4 && salah1.gagal === 1);
const salah4 = langkahSesudahSalah(3, 0);
cek('A8 salah ke-4 belum dikunci & sisa 1', !salah4.dikunci && salah4.sisaSebelumBeku === 1);
const salah5 = langkahSesudahSalah(4, 0);
cek('A9 salah ke-5 (batas) dikunci 15 menit', salah5.dikunci && salah5.menitBeku === 15 && salah5.bekuKe === 1 && BATAS_SALAH_PASSPHRASE === 5);
const salah10 = langkahSesudahSalah(9, 1);
cek('A10 salah ke-10 dikunci 30 menit', salah10.dikunci && salah10.menitBeku === 30 && salah10.bekuKe === 2);
cek('A11 beku berlipat: 15, 30, 60, …', menitBekuUntuk(0) === 15 && menitBekuUntuk(1) === 30 && menitBekuUntuk(2) === 60 && menitBekuUntuk(3) === 120);
cek('A12 beku maksimal 24 jam (1440 menit)', menitBekuUntuk(8) === 1440 && menitBekuUntuk(99) === 1440);
cek('A13 sisaMenitBeku 0 bila lewat', sisaMenitBeku(1_000, 2_000) === 0 && sisaMenitBeku(61_000, 1_000) === 1);

// ── B. Parsing jejak Cloudflare & catatan IP ─────────────────────────────────
const trace = 'fl=123f45\nh=www.cloudflare.com\nip=203.0.113.9\nts=1700000000.000\nvisit_scheme=https\n';
cek('B1 ip dari jejak Cloudflare terbaca', parseIpDariTrace(trace) === '203.0.113.9');
cek('B2 ::ffff: dirapikan jadi IPv4', parseIpDariTrace('ip=::ffff:203.0.113.9\n') === '203.0.113.9');
cek('B3 IPv6 dikecilkan hurufnya', parseIpDariTrace('ip=2001:DB8::1\n') === '2001:db8::1');
cek('B4 tanpa baris ip = null', parseIpDariTrace('fl=1\nh=www\n') === null);
cek('B5 ip tidak sah = null', parseIpDariTrace('ip=bukan-ip\n') === null);
cek('B6 nilai JSON rusak = null', bacaCatatanIp('{rusak') === null && bacaCatatanIp('') === null);

const t1 = '2026-12-22 10:00:00';
const c1 = catatCekIp(null, '203.0.113.9', 'superadmin', t1);
cek('B7 pertama: belum berubah, berubah_pada null, riwayat 1', !c1.berubah && c1.sebelumnya === null && c1.catatan.berubah_pada === null && c1.catatan.riwayat.length === 1);
const t2 = '2026-12-22 10:05:00';
const c2 = catatCekIp(c1.catatan, '203.0.113.9', 'superadmin', t2);
cek('B8 sama: tidak berubah, dicek_pada maju, riwayat tetap 1', !c2.berubah && c2.catatan.dicek_pada === t2 && c2.catatan.riwayat.length === 1 && c2.catatan.berubah_pada === null);
const t3 = '2026-12-22 11:00:00';
const c3 = catatCekIp(c2.catatan, '198.51.100.7', 'superadmin', t3);
cek('B9 beda: berubah, sebelumnya lama, berubah_pada terisi, riwayat 2 terbaru di atas', c3.berubah && c3.sebelumnya === '203.0.113.9' && c3.catatan.berubah_pada === t3 && c3.catatan.riwayat.length === 2 && c3.catatan.riwayat[0].ip === '198.51.100.7');
let berjalan = c3.catatan;
for (let i = 0; i < 25; i++) berjalan = catatCekIp(berjalan, `203.0.113.${i + 20}`, 'superadmin', `2026-12-23 10:${String(i).padStart(2, '0')}:00`).catatan;
cek('B10 riwayat dibatasi 20 baris', berjalan.riwayat.length === 20);

// ── C. Statis: migrasi, audit, gerbang ──────────────────────────────────────
cek('C1 migrasi admin_passphrase ada', existsSync(path.join(AKAR, 'docs/migrations/migration-admin-passphrase.sql')));
cek('C2 migrasi memakai CREATE TABLE IF NOT EXISTS admin_passphrase',
  baca('docs/migrations/migration-admin-passphrase.sql').includes('CREATE TABLE IF NOT EXISTS admin_passphrase'));
cek('C3 skema acuan memuat tabel admin_passphrase', baca('docs/schema-mysql.sql').includes('CREATE TABLE IF NOT EXISTS admin_passphrase'));
cek('C4 MIGRASI_WAJIB memuat migration-admin-passphrase.sql',
  MIGRASI_WAJIB.some((m) => m.berkas === 'migration-admin-passphrase.sql' && m.penanda.some((p) => p.tabel === 'admin_passphrase')));
cek('C5 CLAUDE.md menandai migrasi WAJIB', /migration-admin-passphrase\.sql`\s*—\s*\*\*WAJIB dijalankan/.test(baca('CLAUDE.md')));

const baru = ['ADMIN_PASSPHRASE_SET', 'ADMIN_BUKA_KUNCI', 'ADMIN_PASSPHRASE_DITOLAK', 'ADMIN_PASSPHRASE_DIKUNCI', 'IP_SERVER_BERUBAH'] as const;
cek('C6 jenis audit baru punya retensi', baru.every((j) => RETENSI_PERISTIWA[j] === 'PANJANG' || RETENSI_PERISTIWA[j] === 'PENDEK'));
cek('C7 jenis audit baru punya golongan pantau', baru.every((j) => j in GOLONGAN_PANTAU));
cek('C8 passphrase salah dipantau sebagai LOGIN_GAGAL', GOLONGAN_PANTAU.ADMIN_PASSPHRASE_DITOLAK === 'LOGIN_GAGAL');
cek('C9 jenis audit baru punya modul filter', baru.every((j) => modulAudit(j) !== null));

const proxy = baca('proxy.ts');
cek('C10 proxy memeriksa token buka-kunci', proxy.includes('verifikasiTokenAdminUnlock') && proxy.includes('COOKIE_ADMIN_UNLOCK'));
cek('C11 proxy menolak API panel dengan ADMIN_TERKUNCI', proxy.includes("code: 'ADMIN_TERKUNCI'"));
cek('C12 proxy mengecualikan API baca di luar panel & endpoint gerbang, TIDAK /api/admin/users',
  proxy.includes("'/api/admin/buka-kunci'") && proxy.includes("'/api/admin/passphrase'")
  && proxy.includes("'/api/admin/role-quota-stats'") && proxy.includes("'/api/admin/app-status'")
  && !proxy.includes("pathname === '/api/admin/users'"));
cek('C13 halaman admin memakai sudahBukaAdmin + GerbangAdmin',
  baca('app/(dashboard)/admin/page.tsx').includes('sudahBukaAdmin') && baca('app/(dashboard)/admin/page.tsx').includes('<GerbangAdmin'));
cek('C14 route gerbang & IP server ada',
  existsSync(path.join(AKAR, 'app/api/admin/buka-kunci/route.ts'))
  && existsSync(path.join(AKAR, 'app/api/admin/passphrase/route.ts'))
  && existsSync(path.join(AKAR, 'app/api/admin/ip-server/route.ts')));
const ruteIp = baca('app/api/admin/ip-server/route.ts');
cek('C15 cek IP memeriksa passphrase SEBELUM memanggil layanan luar',
  ruteIp.indexOf('verifikasiPassphraseAdmin') > 0 && ruteIp.indexOf('ambilIpPublikInternet') > ruteIp.indexOf('verifikasiPassphraseAdmin'));
cek('C16 cek IP mencatat audit saat berubah', ruteIp.includes("'IP_SERVER_BERUBAH'"));
const panelIp = baca('app/(dashboard)/admin/_panels/IpServerPanel.tsx');
cek('C17 panel IP Server meminta passphrase & punya tombol CEK IP', panelIp.includes('Passphrase Super Admin') && panelIp.includes('CEK IP'));
const admin = baca('app/(dashboard)/admin/admin-client.tsx');
cek('C18 Admin Panel punya menu ip-server & passphrase', admin.includes("'ip-server'") && admin.includes("'passphrase'") && admin.includes('<IpServerPanel') && admin.includes('<PassphrasePanel'));
cek('C19 skrip reset passphrase ada', baca('scripts/reset-passphrase-admin.mjs').includes('DELETE FROM admin_passphrase'));
const dataPass = baca('lib/security/admin-passphrase-data.ts');
cek('C20 verifikasi memakai transaksi + FOR UPDATE', dataPass.includes('withTransaction') && dataPass.includes('FOR UPDATE'));
cek('C21 respons ADMIN_TERKUNCI hanya memuat ulang di dalam /admin', baca('lib/shared/api.ts').includes("code === 'ADMIN_TERKUNCI'") && baca('lib/shared/api.ts').includes("pathname.startsWith('/admin')"));
cek('C22 GET berkala latar tidak memperpanjang kunci', proxy.includes('ADMIN_API_TANPA_PERPANJANG') && proxy.includes("'/api/admin/email-log'"));
const kelola = baca('app/(dashboard)/usulan-kebutuhan/_panels/KelolaUserPanel.tsx');
cek('C23 Kelola User SA punya gerbang passphrase inline',
  kelola.includes('/api/admin/buka-kunci') && kelola.includes('terkunci') && baca('app/(dashboard)/usulan-kebutuhan/usulan-client.tsx').includes("ADMIN_TERKUNCI"));
cek('C24 token buka-kunci dipisah dari token sesi',
  baca('lib/security/admin-unlock-token.ts').includes('prima-admin-unlock:') && baca('lib/security/auth.ts').includes("jenis === 'admin-unlock'"));
cek('C25 logout menghapus cookie buka-kunci', baca('app/api/auth/logout/route.ts').includes('COOKIE_ADMIN_UNLOCK'));

// ── D. Semua skrip yang membuka koneksi MySQL sendiri punya opsi public key ──
cek('D1 pool aplikasi memakai allowPublicKeyRetrieval saat non-TLS',
  baca('lib/data/db.ts').includes('allowPublicKeyRetrieval: !ssl'));
function daftarSkrip(dir: string): string[] {
  const hasil: string[] = [];
  for (const nama of readdirSync(dir)) {
    const p = path.join(dir, nama);
    if (statSync(p).isDirectory()) { if (nama !== 'node_modules') hasil.push(...daftarSkrip(p)); continue; }
    if (/\.(mjs|mts|js)$/.test(nama)) hasil.push(p);
  }
  return hasil;
}
const tanpaOpsi = daftarSkrip(path.join(AKAR, 'scripts')).filter((p) => {
  const s = readFileSync(p, 'utf8');
  const panggilan = (s.match(/mysql\.(createConnection|createPool)\(/g) ?? []).length;
  if (!panggilan) return false;
  const opsi = (s.match(/allowPublicKeyRetrieval/g) ?? []).length;
  return opsi < panggilan;
});
cek('D2 semua skrip yang konek MySQL sendiri memuat allowPublicKeyRetrieval', tanpaOpsi.length === 0);
if (tanpaOpsi.length) console.log('  tanpa opsi:', tanpaOpsi.join(', '));

console.log(`\n${lulus} lulus, ${gagal.length} gagal`);
if (gagal.length) { for (const g of gagal) console.log('  GAGAL:', g); process.exit(1); }
