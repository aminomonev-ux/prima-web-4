// Uji regresi blokir IP + pembacaan IP asli (tanpa DB).
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import {
  BLOKIR_BAWAAN, KUNCI_ATUR_BLOKIR, alasanPengecualian, alasanTakBisaDiblokir, bacaPolaBlokir,
  buatPenahanLog, ipDikecualikan, ipSah, kalimatBlokir, menitTersisa, rapikanIp,
} from '../lib/security/blokir-ip';
import { getClientIpFromHeaders } from '../lib/security/ratelimit';

let lulus = 0;
function uji(nama: string, fn: () => void) {
  try { fn(); lulus++; } catch (e) { console.error('FAIL:', nama); throw e; }
}

function hdr(o: Record<string, string>): Headers {
  const h = new Headers();
  for (const [k, v] of Object.entries(o)) h.set(k, v);
  return h;
}

uji('tanpa TRUST_PROXY_HEADERS header IP tidak dipercaya', () => {
  delete process.env.TRUST_PROXY_HEADERS;
  assert.equal(getClientIpFromHeaders(hdr({ 'cf-connecting-ip': '203.0.113.9', 'x-real-ip': '10.0.0.5' })), 'unknown');
});

uji('Cloudflare Tunnel: cf-connecting-ip didahulukan', () => {
  process.env.TRUST_PROXY_HEADERS = 'true';
  assert.equal(getClientIpFromHeaders(hdr({
    'cf-connecting-ip': '203.0.113.9', 'x-real-ip': '10.0.0.5', 'x-forwarded-for': '1.1.1.1, 10.0.0.5',
  })), '203.0.113.9');
});

uji('Nginx: x-real-ip dipakai bila cf tidak ada', () => {
  process.env.TRUST_PROXY_HEADERS = 'true';
  assert.equal(getClientIpFromHeaders(hdr({ 'x-real-ip': '10.67.43.25' })), '10.67.43.25');
});

uji('X-Forwarded-For: yang paling kanan (ditambahkan proxy)', () => {
  process.env.TRUST_PROXY_HEADERS = 'true';
  assert.equal(getClientIpFromHeaders(hdr({ 'x-forwarded-for': '6.6.6.6, 10.67.43.25' })), '10.67.43.25');
});

uji('header IP kepanjangan diabaikan', () => {
  process.env.TRUST_PROXY_HEADERS = 'true';
  assert.equal(getClientIpFromHeaders(hdr({ 'cf-connecting-ip': 'a'.repeat(60), 'x-real-ip': '10.1.1.1' })), '10.1.1.1');
});

uji('rapikanIp: huruf kecil, tanpa spasi, ::ffff: IPv4 dilepas', () => {
  assert.equal(rapikanIp('::FFFF:203.0.113.9'), '203.0.113.9');
  assert.equal(rapikanIp('  2001:DB8::1  '), '2001:db8::1');
  assert.equal(rapikanIp('::ffff:2001:db8::1'), '::ffff:2001:db8::1');
  assert.equal(rapikanIp(''), '');
});

uji('header IP bentuk ::ffff: dirapikan', () => {
  process.env.TRUST_PROXY_HEADERS = 'true';
  assert.equal(getClientIpFromHeaders(hdr({ 'cf-connecting-ip': '::FFFF:203.0.113.9' })), '203.0.113.9');
  assert.equal(getClientIpFromHeaders(hdr({ 'x-real-ip': '::ffff:10.67.43.25' })), '10.67.43.25');
  assert.equal(getClientIpFromHeaders(hdr({ 'x-forwarded-for': '6.6.6.6, ::ffff:10.67.43.25' })), '10.67.43.25');
});

uji('validasi IPv4/IPv6', () => {
  assert.equal(ipSah('10.67.43.25'), true);
  assert.equal(ipSah('203.0.113.200'), true);
  assert.equal(ipSah('2001:db8::1'), true);
  assert.equal(ipSah('999.1.1.1'), false);
  assert.equal(ipSah('bukan-ip'), false);
  assert.equal(ipSah(''), false);
});

uji('unknown & loopback tidak bisa diblokir', () => {
  assert.ok(alasanTakBisaDiblokir('unknown'));
  assert.ok(alasanTakBisaDiblokir(''));
  assert.ok(alasanTakBisaDiblokir('127.0.0.1'));
  assert.ok(alasanTakBisaDiblokir('::1'));
  assert.ok(alasanTakBisaDiblokir('::ffff:127.0.0.1'));
  assert.equal(alasanTakBisaDiblokir('10.67.43.25'), null);
  assert.equal(alasanTakBisaDiblokir('2001:db8::1'), null);
});

uji('pola blokir: bawaan, sah, rusak -> bawaan', () => {
  assert.deepEqual(bacaPolaBlokir(null), BLOKIR_BAWAAN);
  assert.deepEqual(bacaPolaBlokir('{rusak'), BLOKIR_BAWAAN);
  assert.deepEqual(bacaPolaBlokir(JSON.stringify({ aktif: true, ambangGagal: 5, jendelaMenit: 5, lamaBlokirMenit: 15 })),
    { aktif: true, ambangGagal: 5, jendelaMenit: 5, lamaBlokirMenit: 15, dikecualikan: [] });
  assert.ok(KUNCI_ATUR_BLOKIR.length > 0);
});

uji('sisa menit & kalimat blokir', () => {
  assert.equal(menitTersisa(null, 1000), 0);
  assert.equal(menitTersisa(1000 + 61_000, 1000), 2);
  assert.equal(menitTersisa(500, 1000), 0);
  const k = kalimatBlokir('10.0.0.1', 'x'.repeat(400), 30);
  assert.ok(k.length <= 255);
  assert.ok(k.includes('10.0.0.1'));
});

uji('pengecualian IP persis & CIDR IPv4', () => {
  const daftar = ['10.67.43.10', '10.67.44.0/24', '2001:db8::5'];
  assert.equal(ipDikecualikan('10.67.43.10', daftar), true);
  assert.equal(ipDikecualikan('10.67.43.11', daftar), false);
  assert.equal(ipDikecualikan('10.67.44.77', daftar), true);
  assert.equal(ipDikecualikan('10.67.45.77', daftar), false);
  assert.equal(ipDikecualikan('2001:db8::5', daftar), true);
  assert.equal(ipDikecualikan('::ffff:10.67.43.10', daftar), true);
  assert.equal(ipDikecualikan('10.67.43.10', []), false);
});

uji('alasanPengecualian: loopback, daftar, sesi SA', () => {
  assert.ok(alasanPengecualian('127.0.0.1', { dikecualikan: [] }, false));
  assert.ok(alasanPengecualian('10.0.0.5', { dikecualikan: ['10.0.0.0/24'] }, false));
  assert.ok(alasanPengecualian('203.0.113.7', { dikecualikan: [] }, true));
  assert.equal(alasanPengecualian('203.0.113.7', { dikecualikan: ['10.0.0.1'] }, false), null);
});

uji('pola blokir: dikecualikan dibaca & entri tak sah dibuang', () => {
  const p = bacaPolaBlokir(JSON.stringify({ aktif: true, ambangGagal: 5, jendelaMenit: 5, lamaBlokirMenit: 15, dikecualikan: ['10.0.0.1', 'bukan-ip', '10.0.0.0/24'] }));
  assert.deepEqual(p.dikecualikan, ['10.0.0.1', '10.0.0.0/24']);
  const lama = bacaPolaBlokir(JSON.stringify({ aktif: true, ambangGagal: 5, jendelaMenit: 5, lamaBlokirMenit: 15 }));
  assert.deepEqual(lama.dikecualikan, []);
});

uji('penahan log: sekali per jeda, lalu boleh lagi sesudah jeda', () => {
  const boleh = buatPenahanLog(5000);
  assert.equal(boleh('1.2.3.4', 1000), true);
  assert.equal(boleh('1.2.3.4', 2000), false);
  assert.equal(boleh('1.2.3.4', 5999), false);
  assert.equal(boleh('5.6.7.8', 2000), true);
  assert.equal(boleh('1.2.3.4', 6000), true);
});

uji('blokirIp: cek pengecualian di dalam transaksi memakai tx', () => {
  const src = readFileSync(new URL('../lib/security/blokir-data.ts', import.meta.url), 'utf8');
  const badan = src.slice(src.indexOf('export async function blokirIp('), src.indexOf('export async function cabutBlokir('));
  const kunci = badan.indexOf("await acquireBludLock(tx, 'ip_blokir', bersih);");
  const cek = badan.indexOf('const ditolak = await alasanTidakBolehDiblokir(bersih, tx);');
  const tulis = badan.indexOf('INSERT INTO ip_blokir');
  assert.ok(kunci >= 0 && cek > kunci && cek < tulis, 'cek pengecualian harus sesudah kunci dan sebelum tulis');
  assert.ok(src.includes('s.ip_address = ${rapikanIp(ip)}'), 'kecocokan sesi SA memakai IP yang dirapikan');
  assert.ok(src.includes("eventType: 'IP_DIBLOKIR', ip, detail: kalimatBlokir"), 'blokir otomatis menulis audit');
  assert.ok(badan.includes('sumber = ${p.sumber}, oleh = ${p.oleh}'), 'perpanjangan ikut memperbarui sumber & oleh');
  const migrasi = readFileSync(new URL('../docs/migrations/migration-blokir-ip.sql', import.meta.url), 'utf8');
  assert.ok(migrasi.includes('CREATE TABLE IF NOT EXISTS ip_blokir'), 'migrasi aman diulang');
});

console.log(`OK test-blokir-ip: ${lulus} lulus`);
