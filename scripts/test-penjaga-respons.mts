// Uji regresi Penjaga Responsif tahap 1 (aturan murni + sambungan statis, tanpa DB).
// Konsep: docs/konsep/sistem/CONCEPT-penjaga-respons-otomatis.md §3–§7.
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Penanya } from '../lib/data/db';
import {
  KODE_DITINDAK, KUNCI_ATUR_TINDAKAN, PENJAGA_TINDAKAN_BAWAAN, PenjagaTindakanAturSchema,
  bacaAturTindakan, bedaTindakan, detailTindakanUbah, fiturPenyalahgunaan, ipTunggal,
  isiLonggarTindakan, kalimatLoncengTindakan, kalimatTindakan, lamaEskalasi, longgarTindakan, rencanaUntuk,
} from '../lib/admin/penjaga-respons-aturan';
import { isiLonggar } from '../lib/admin/penjaga-aturan';
import { GOLONGAN_PANTAU } from '../lib/security/pantau-audit';
import { RETENSI_PERISTIWA } from '../lib/security/retensi-audit';
import { JENIS_AUDIT, modulAudit } from '../lib/security/jenis-audit';
import { MIGRASI_WAJIB } from '../lib/admin/migrasi-wajib';
import { mulai, majukan, KUNCI_TITIK_RESPONS } from '../lib/admin/titik-respons';

let lulus = 0;
const gagal: string[] = [];
function cek(nama: string, syarat: boolean, rincian = '') {
  if (syarat) lulus++; else gagal.push(rincian ? `${nama} — ${rincian}` : nama);
}
const baca = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const kode = (p: string) => baca(p).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');

// ─── A. Pengaturan tindakan ──────────────────────────────────────────────────
{
  cek('A1 bawaan mode LAPOR', PENJAGA_TINDAKAN_BAWAAN.mode === 'LAPOR');
  cek('A1b lima aturan ditindak aktif', KODE_DITINDAK.length === 5
    && KODE_DITINDAK.every((k) => PENJAGA_TINDAKAN_BAWAAN.aturan[k].aktif));
  cek('A1c lama bawaan A1b 30, A2/A4/A5/A6 15',
    PENJAGA_TINDAKAN_BAWAAN.aturan.A1b.lamaMenit === 30
    && PENJAGA_TINDAKAN_BAWAAN.aturan.A2.lamaMenit === 15
    && PENJAGA_TINDAKAN_BAWAAN.aturan.A4.lamaMenit === 15
    && PENJAGA_TINDAKAN_BAWAAN.aturan.A5.lamaMenit === 15
    && PENJAGA_TINDAKAN_BAWAAN.aturan.A6.lamaMenit === 15);
  cek('A2 kunci pengaturan', KUNCI_ATUR_TINDAKAN === 'penjaga_tindakan_atur');
  cek('A3 isian kosong/rusak = bawaan',
    bacaAturTindakan(null).mode === 'LAPOR' && bacaAturTindakan('').mode === 'LAPOR'
    && bacaAturTindakan('{rusak').mode === 'LAPOR');
  const sebagian = bacaAturTindakan(JSON.stringify({ mode: 'AKTIF', aturan: { A2: { lamaMenit: 20 } } }));
  cek('A4 isian sebagian digabung bawaan', sebagian.mode === 'AKTIF' && sebagian.aturan.A2.lamaMenit === 20
    && sebagian.aturan.A2.jenis === 'KUNCI_AKUN' && sebagian.aturan.A1b.lamaMenit === 30);
  cek('A5 isian tidak sah = bawaan aman',
    bacaAturTindakan(JSON.stringify({ mode: 'SALAH' })).mode === 'LAPOR'
    && bacaAturTindakan(JSON.stringify({ mode: 'AKTIF', aturan: { A2: { lamaMenit: 0 } } })).mode === 'LAPOR');
  const salin = bacaAturTindakan(null);
  salin.aturan.A2.lamaMenit = 999;
  cek('A6 bawaan tidak ikut berubah', bacaAturTindakan(null).aturan.A2.lamaMenit === 15);
  cek('A7 skema menolak lama > 1440', !PenjagaTindakanAturSchema.safeParse({
    ...PENJAGA_TINDAKAN_BAWAAN, aturan: { ...PENJAGA_TINDAKAN_BAWAAN.aturan, A2: { aktif: true, jenis: 'KUNCI_AKUN', lamaMenit: 2000 } },
  }).success);
}

// ─── B. Rencana per dugaan (§3) ──────────────────────────────────────────────
{
  const a = PENJAGA_TINDAKAN_BAWAAN;
  const fDasar = { user_id: 5, username: 'budi' };
  const b1 = rencanaUntuk('A1b', a, { user_id: null, username: null, ip: '203.0.113.9', rinci: '5 gagal login' });
  cek('B1 A1b satu IP sah = blokir IP 30 menit', !!b1 && b1.jenis === 'BLOKIR_IP' && b1.sasaran === '203.0.113.9'
    && b1.lamaMenit === 30 && b1.alasan.includes('blokir IP 30 menit') && b1.alasan.length <= 255);
  const b2 = rencanaUntuk('A1b', a, { user_id: null, username: null, ip: null, rinci: '3 IP berbeda' });
  cek('B2 A1b banyak IP = lapor saja', !!b2 && b2.jenis === 'CATAT_SAJA' && b2.sasaran === 'ip:banyak'
    && b2.alasan.includes('lapor saja'));
  const b3 = rencanaUntuk('A1b', a, { user_id: null, username: null, ip: '10.0.0.5', tolakIp: 'Alamat IP ini ada di daftar pengecualian.' });
  cek('B3 A1b IP dikecualikan = lapor saja', !!b3 && b3.jenis === 'CATAT_SAJA' && b3.sasaran === 'ip:10.0.0.5'
    && b3.alasan.includes('daftar pengecualian'));
  const b4 = rencanaUntuk('A2', a, fDasar);
  cek('B4 A2 = kunci akun + paksa logout', !!b4 && b4.jenis === 'KUNCI_AKUN' && b4.sasaran === 'user:5'
    && b4.alasan.includes('paksa logout') && b4.lamaMenit === 15);
  const b5 = rencanaUntuk('A2', a, { user_id: null, username: 'sari' });
  cek('B5 A2 tanpa id pakai nama akun', !!b5 && b5.sasaran === 'akun:sari');
  cek('B6 A2 tanpa sasaran = skip', rencanaUntuk('A2', a, { user_id: null, username: null }) === null);
  const b7 = rencanaUntuk('A4', a, fDasar);
  cek('B7 A4 = tahan wewenang', !!b7 && b7.jenis === 'TAHAN_FITUR' && b7.fitur === 'wewenang' && b7.sasaran === 'fitur:wewenang');
  const b8 = rencanaUntuk('A5', a, fDasar);
  cek('B8 A5 = tahan sakelar', !!b8 && b8.jenis === 'TAHAN_FITUR' && b8.fitur === 'sakelar' && b8.sasaran === 'fitur:sakelar');
  const b9 = rencanaUntuk('A6', a, { ...fDasar, fitur: 'penyalahgunaan:rima' });
  cek('B9 A6 = kunci akun + fitur penyalahgunaan', !!b9 && b9.jenis === 'KUNCI_AKUN' && b9.fitur === 'penyalahgunaan:rima'
    && b9.alasan.includes('tahan fitur penyalahgunaan:rima'));
  const b10 = rencanaUntuk('A6', a, { ...fDasar, fitur: null });
  cek('B10 A6 tanpa fitur tetap kunci + logout', !!b10 && b10.fitur === null && b10.alasan.includes('paksa logout')
    && !b10.alasan.includes('tahan fitur'));
  const b11 = rencanaUntuk('A1a', a, { ...fDasar, terkunci: true });
  cek('B11 A1a terkunci = catat saja sudah ditangani kunci', !!b11 && b11.jenis === 'CATAT_SAJA'
    && b11.alasan.includes('sudah ditangani kunci akun'));
  cek('B11b A1a tidak terkunci = tanpa rencana', rencanaUntuk('A1a', a, { ...fDasar, terkunci: false }) === null);
  cek('B12 A3/A7/A8 tidak ditindak', rencanaUntuk('A3', a, fDasar) === null
    && rencanaUntuk('A7', a, fDasar) === null && rencanaUntuk('A8', a, fDasar) === null);
  const mati = structuredClone(a); mati.aturan.A2.aktif = false;
  cek('B13 tindakan dimatikan = tidak ada rencana', rencanaUntuk('A2', mati, fDasar) === null);
  const aktif = structuredClone(a); aktif.mode = 'AKTIF';
  cek('B14 mode tidak mengubah rencana', rencanaUntuk('A2', aktif, fDasar)?.jenis === 'KUNCI_AKUN');
  const b14b = rencanaUntuk('A2', a, { ...fDasar, peran: 'SUPER_ADMIN' });
  cek('B14b akun SUPER_ADMIN = lapor saja, tidak dikunci', !!b14b && b14b.jenis === 'CATAT_SAJA'
    && b14b.alasan.includes('Super Admin'));
  const b14c = rencanaUntuk('A6', a, { ...fDasar, peran: 'SUPER_ADMIN', fitur: 'penyalahgunaan:rima' });
  cek('B14c A6 Super Admin = lapor saja tanpa fitur', !!b14c && b14c.jenis === 'CATAT_SAJA' && b14c.fitur === null);
  cek('B15 ipTunggal: satu IP, ::ffff dirapikan', ipTunggal(['::FFFF:203.0.113.9', '203.0.113.9']).ip === '203.0.113.9');
  cek('B16 ipTunggal: banyak/tidak dikenal/kosong = null',
    ipTunggal(['10.0.0.1', '10.0.0.2']).ip === null && ipTunggal(['10.0.0.1', 'unknown']).ip === null
    && ipTunggal(['10.0.0.1', null]).ip === null && ipTunggal([]).ip === null);
  cek('B17 fiturPenyalahgunaan memetakan modul', fiturPenyalahgunaan(['RIMA_QUERY_ABUSE']) === 'penyalahgunaan:rima'
    && fiturPenyalahgunaan(['PROMOTION_BAD_PASSWORD']) === 'penyalahgunaan:promosi'
    && fiturPenyalahgunaan(['BRUTE_FORCE']) === 'penyalahgunaan:masuk'
    && fiturPenyalahgunaan(['LAIN']) === null);
  const k = kalimatTindakan({ id: 7, kode: 'A2', jenis: 'KUNCI_AKUN', sasaran: 'user:5', alasan: 'A2: kunci akun', mode: 'LAPOR', status: 'RENCANA' });
  cek('B18 kalimat audit menyebut RENCANA (LAPOR)', k.includes('RENCANA (LAPOR)') && k.includes('#7'));
  cek('B19 kalimat lonceng menyebut aturan & sasaran', kalimatLoncengTindakan({ kode: 'A2', alasan: 'A2: kunci akun', sasaran: 'user:5' }).includes('rencana A2'));
  cek('B19b lonceng tindakan AKTIF menyebut tindakan', kalimatLoncengTindakan({ kode: 'A2', alasan: 'A2: kunci akun', sasaran: 'user:5', status: 'AKTIF' }).startsWith('tindakan A2'));
  const esk = PENJAGA_TINDAKAN_BAWAAN.eskalasi;
  cek('B20 eskalasi 2x dari sebelumnya', lamaEskalasi(15, null, esk) === 15 && lamaEskalasi(15, 15, esk) === 30
    && lamaEskalasi(15, 30, esk) === 60);
  cek('B21 eskalasi dibatasi maksMenit', lamaEskalasi(15, 1200, esk) === 1440);
}

// ─── C. A8 — pelonggaran tindakan (§5) ───────────────────────────────────────
{
  const ketat = structuredClone(PENJAGA_TINDAKAN_BAWAAN);
  ketat.aturan.A2.lamaMenit = 30; ketat.eskalasi.maksMenit = 1440;
  cek('C1 mengetatkan bukan pelonggaran', longgarTindakan(PENJAGA_TINDAKAN_BAWAAN, ketat).length === 0);
  const lg = structuredClone(PENJAGA_TINDAKAN_BAWAAN);
  lg.mode = 'AKTIF';
  const dariAktif = structuredClone(lg);
  dariAktif.mode = 'LAPOR'; dariAktif.aturan.A2.aktif = false; dariAktif.aturan.A1b.lamaMenit = 10;
  dariAktif.eskalasi.maksMenit = 2880; dariAktif.eskalasi.jendelaJam = 48; dariAktif.eskalasi.lipat = 1;
  const isi = longgarTindakan(lg, dariAktif);
  cek('C2 enam bentuk pelonggaran dikenali', isi.length === 6 && isi.includes('mode AKTIF → LAPOR')
    && isi.includes('A2 tindakan dimatikan') && isi.includes('A1b lama 30 → 10 menit')
    && isi.some((x) => x.startsWith('batas eskalasi')) && isi.some((x) => x.startsWith('jendela eskalasi'))
    && isi.some((x) => x.startsWith('lipat eskalasi')), isi.join('; '));
  const matiA2 = structuredClone(PENJAGA_TINDAKAN_BAWAAN);
  matiA2.aturan.A2.aktif = false;
  cek('C3 menyalakan/mengetatkan tidak dihitung', longgarTindakan(matiA2, PENJAGA_TINDAKAN_BAWAAN).length === 0);
  const beda = bedaTindakan(lg, dariAktif);
  const detail = detailTindakanUbah(beda, isi);
  cek('C4 penanda pelonggaran dibaca A8', isiLonggar({ event_type: 'PENJAGA_ATURAN_UBAH', detail })?.includes('A2 tindakan dimatikan') === true
    && isiLonggarTindakan(detail)?.includes('mode AKTIF → LAPOR') === true);
  const detailKetat = detailTindakanUbah(bedaTindakan(PENJAGA_TINDAKAN_BAWAAN, ketat), []);
  cek('C5 perubahan mengetatkan tanpa penanda', isiLonggar({ event_type: 'PENJAGA_ATURAN_UBAH', detail: detailKetat }) === null
    && detailKetat.startsWith('Pengaturan tindakan Penjaga: '));
  cek('C6 jenis lain tidak memicu A8', isiLonggar({ event_type: 'CONFIG_UPDATE', detail }) === null);
}

// ─── D. Audit, migrasi, dan sambungan ────────────────────────────────────────
{
  cek('D1 audit PENJAGA_TINDAKAN digolongkan PENJAGA', GOLONGAN_PANTAU.PENJAGA_TINDAKAN === 'PENJAGA'
    && GOLONGAN_PANTAU.PENJAGA_TINDAKAN_DICABUT === 'PENJAGA');
  cek('D2 retensi keduanya PANJANG', RETENSI_PERISTIWA.PENJAGA_TINDAKAN === 'PANJANG'
    && RETENSI_PERISTIWA.PENJAGA_TINDAKAN_DICABUT === 'PANJANG');
  cek('D3 jenis audit terbaca & modul SISTEM', JENIS_AUDIT.includes('PENJAGA_TINDAKAN')
    && JENIS_AUDIT.includes('PENJAGA_TINDAKAN_DICABUT') && modulAudit('PENJAGA_TINDAKAN') === 'SISTEM');

  const mig = baca('docs/migrations/migration-penjaga-tindakan.sql');
  cek('D4 migrasi membuat tabel penjaga_tindakan', /CREATE TABLE IF NOT EXISTS penjaga_tindakan/.test(mig)
    && mig.includes("ENUM('BLOKIR_IP','KUNCI_AKUN','LOGOUT_PAKSA','TAHAN_FITUR','CATAT_SAJA')")
    && mig.includes('idx_pt_status') && mig.includes('idx_pt_sasaran') && mig.includes('idx_pt_eskalasi'));
  cek('D5 migrasi menanam pengaturan bawaan LAPOR', mig.includes("INSERT IGNORE INTO app_config") && mig.includes("'penjaga_tindakan_atur'")
    && mig.includes('"mode":"LAPOR"'));
  cek('D6 migrasi tanpa ADD COLUMN IF NOT EXISTS', !/ADD COLUMN IF NOT EXISTS/i.test(mig));
  const skema = baca('docs/schema-mysql.sql');
  cek('D7 skema acuan memuat penjaga_tindakan', /CREATE TABLE IF NOT EXISTS penjaga_tindakan/.test(skema));
  cek('D8 MIGRASI_WAJIB memuat migration-penjaga-tindakan.sql', MIGRASI_WAJIB.some((m) => m.berkas === 'migration-penjaga-tindakan.sql'
    && m.penanda.some((p) => p.tabel === 'penjaga_tindakan' && !p.kolom && !p.indeks)));

  const cron = kode('app/api/cron/penjaga/route.ts');
  const urut = ['terapkanPembekuan(true)', 'jalankanPenjaga()', 'jalankanResponsPenjaga()', 'jalankanSapuBlokir()']
    .map((s) => cron.indexOf(s));
  cek('D9 urutan cron: beku → penjaga → respons → sapu blokir', urut.every((x) => x >= 0) && urut.every((x, i) => i === 0 || x > urut[i - 1]));
  cek('D10 respons gagal tidak menghentikan sapu blokir', /try \{ respons = await jalankanResponsPenjaga\(\); \}[\s\S]{0,300}jalankanSapuBlokir\(\)/.test(cron));

  const data = kode('lib/admin/penjaga-respons-data.ts');
  const jr = data.slice(data.indexOf('export async function jalankanResponsPenjaga'));
  cek('D11 kunci penjaga/respons diambil sebelum baca dugaan', jr.indexOf("acquireBludLock(tx, 'penjaga', 'respons')") >= 0
    && jr.indexOf("acquireBludLock(tx, 'penjaga', 'respons')") < jr.indexOf('FROM penjaga_insiden'));
  cek('D12 dugaan yang sudah punya tindakan tidak dibuat ulang', jr.includes('NOT EXISTS (SELECT 1 FROM penjaga_tindakan t WHERE t.insiden_id = i.id)'));
  const titikModul = kode('lib/admin/titik-respons.ts');
  cek('D12b titik baca respons maju per putaran', titikModul.includes("KUNCI_TITIK_RESPONS = 'penjaga_respons_titik'")
    && titikModul.includes('ON DUPLICATE KEY UPDATE value = VALUES(value)')
    && jr.includes('i.id > ${titik}')
    && jr.includes('await majukan(tx, Number(dugaan[dugaan.length - 1].id))') && !data.includes('bacaTitikRespons'));
  cek('D12c putaran pertama mulai dari id terbaru penjaga_insiden', titikModul.includes('COALESCE(MAX(id), 0) AS m FROM penjaga_insiden')
    && jr.includes('if (pertama) await majukan(tx, titik)'));
  cek('D13 mode LAPOR = RENCANA, mode AKTIF = eksekusi', jr.includes("atur.mode === 'LAPOR'") && jr.includes("status = 'RENCANA'")
    && jr.includes('status = \'AKTIF\'') && jr.includes('eksekusiTindakan(tx, rencana'));
  cek('D13b eksekusi: blokirIp, kunci akun + putus sesi, tahan fitur', data.includes('blokirIp(a.sasaran')
    && data.includes('locked_until = GREATEST') && data.includes("UPDATE user_sessions SET invalidated_at")
    && data.includes("r.jenis === 'TAHAN_FITUR'"));
  cek('D13c eskalasi baca lama sebelumnya + batas maksMenit', data.includes('lamaSebelumnya(tx, rencana.kode, rencana.sasaran')
    && data.includes('lamaEskalasi(rencana.lamaMenit, prev, atur.eskalasi)'));
  cek('D13d cabutTindakan lepas blokir & kunci akun', data.includes('export async function cabutTindakan')
    && data.includes('UPDATE ip_blokir SET dicabut_pada') && data.includes('SET locked_until = NULL')
    && data.includes("status = 'DICABUT'"));
  cek('D14 audit & lonceng sesudah transaksi', jr.indexOf('aksi = putaran.out') > 0
    && jr.indexOf('writeAuditLogSistem') > jr.indexOf('aksi = putaran.out')
    && jr.indexOf('klaimLonceng') > jr.indexOf('aksi = putaran.out'));
  cek('D15 audit PENJAGA_TINDAKAN + lonceng PENJAGA_INSIDEN', data.includes("eventType: 'PENJAGA_TINDAKAN'")
    && data.includes("'PENJAGA_INSIDEN'") && data.includes('penjaga-respons:${kode}'));
  cek('D16 tabel belum ada = fail-open', jr.includes("=== 'ER_NO_SUCH_TABLE'") && jr.includes('hasil.tabelSiap = false'));
  cek('D17 retensi 1 tahun hanya yang tidak aktif', data.includes('INTERVAL 1 YEAR') && data.includes("status IN ('SELESAI', 'DICABUT')")
    && data.includes("status = 'RENCANA' AND sampai < NOW()"));
  const purge = kode('app/api/cron/purge-retention/route.ts');
  const tutupTx = purge.indexOf('});', purge.indexOf('withTransaction'));
  cek('D18 pangkasTindakan dipanggil di luar transaksi purge', purge.includes('pangkasTindakan()')
    && purge.indexOf('pangkasTindakan()') > tutupTx && purge.includes('penjaga_tindakan_deleted'));

  const rute = kode('app/api/admin/penjaga-tindakan/route.ts');
  cek('D19 route khusus SA + rate limit', rute.includes("s?.role === 'SUPER_ADMIN'") && rute.includes('checkRateLimit(')
    && (rute.match(/await sesiSuperAdmin\(\)/g) ?? []).length === 3);
  cek('D20 PUT mencatat pelonggaran lewat PENJAGA_ATURAN_UBAH', rute.includes("eventType: 'PENJAGA_ATURAN_UBAH'")
    && rute.includes('detailTindakanUbah(beda, longgarTindakan(lama, baru))'));
  cek('D20b PUT tidak lagi menolak mode AKTIF', !rute.includes('Mode AKTIF belum tersedia')
    && !rute.includes("mode === 'AKTIF'"));
  cek('D20c DELETE mencabut tindakan + audit PENJAGA_TINDAKAN_DICABUT', rute.includes('export async function DELETE')
    && rute.includes('cabutTindakan(id, session.username)') && rute.includes("eventType: 'PENJAGA_TINDAKAN_DICABUT'"));
  cek('D21 GET menampilkan galat tabel belum dimigrasi', rute.includes('migration-penjaga-tindakan.sql') && rute.includes('status: belum ? 503 : 500'));

  const tab = kode('app/(dashboard)/admin/_panels/TabInsiden.tsx');
  const panel = kode('app/(dashboard)/admin/_panels/PenjagaTindakanPanel.tsx');
  cek('D22 panel dipasang di tab Insiden', tab.includes("import { PenjagaTindakanPanel } from './PenjagaTindakanPanel'")
    && tab.includes('<PenjagaTindakanPanel />'));
  cek('D23 panel memuat daftar lewat API + tanpa confirm/alert native', panel.includes("fetchJson('/api/admin/penjaga-tindakan')")
    && !/\bwindow\.(confirm|alert)\(/.test(panel) && !/\bconfirm\(/.test(panel));
  cek('D24 panel tidak memakai title= native', !/\btitle=/.test(panel));
  cek('D24b panel punya tombol CABUT + ubah mode lewat confirmDialog', panel.includes("method: 'DELETE'")
    && panel.includes('confirmDialog(') && panel.includes("method: 'PUT'") && panel.includes('AKTIFKAN MODE AKTIF'));

  const tahan = baca('lib/security/tahanan-fitur.ts');
  cek('D25 tahanan fitur baca AKTIF & sampai > NOW + cache', tahan.includes("status = 'AKTIF'")
    && tahan.includes('sampai > NOW()') && tahan.includes('SEGAR_TAHANAN_MS = 15_000') && tahan.includes('invalidasiTahanan'));
  cek('D26 tahanan fitur tidak menahan Super Admin & jawab 423', tahan.includes("session?.role === 'SUPER_ADMIN'")
    && tahan.includes('status: 423') && tahan.includes('Retry-After'));
  const ruteWewenang = [
    'app/api/admin/pusat-akses/route.ts', 'app/api/admin/users/route.ts', 'app/api/admin/menu-access/route.ts',
    'app/api/admin/menu-access/orang/route.ts', 'app/api/admin/promotion/[id]/approve/route.ts',
    'app/api/admin/users/[id]/unlock-promotion/route.ts', 'app/api/admin/users/[id]/revoke-probation/route.ts',
  ];
  cek('D27 semua route wewenang memeriksa tahanan wewenang', ruteWewenang.every((p) => kode(p).includes("cekTahananFitur('wewenang', session)")));
  const ruteSakelar = [
    'app/api/config/route.ts', 'app/api/admin/app-status/route.ts', 'app/api/admin/pemeliharaan/route.ts',
    'app/api/admin/tugas-terjadwal/route.ts',
  ];
  cek('D28 semua route sakelar memeriksa tahanan sakelar', ruteSakelar.every((p) => kode(p).includes("cekTahananFitur('sakelar', session)")));
  cek('D29 route modul penyalahgunaan memeriksa tahanannya',
    kode('app/api/rima/query/route.ts').includes("cekTahananFitur('penyalahgunaan:rima', session)")
    && kode('app/api/rima/summary/route.ts').includes("cekTahananFitur('penyalahgunaan:rima', session)")
    && kode('app/api/auth/promotion/submit/route.ts').includes("cekTahananFitur('penyalahgunaan:promosi', session)"));
  const enkripsi = baca('lib/data/admin-schemas.ts');
  cek('D30 pengaturan tindakan tidak bisa ditulis lewat /api/config', !enkripsi.includes('penjaga_tindakan_atur'));
}

// ─── E. Titik respons (modul murni, tanpa MySQL) ─────────────────────────────
{
  function penPalsu(jawab: (q: string) => Array<Record<string, unknown>>) {
    const panggil: Array<{ q: string; nilai: unknown[] }> = [];
    const pen = (async (strings: TemplateStringsArray, ...nilai: unknown[]) => {
      const q = strings.join('?');
      panggil.push({ q, nilai });
      return jawab(q);
    }) as unknown as Penanya;
    return { pen, panggil };
  }
  const penConfig = (v: string) => (q: string) => q.includes('FROM app_config') ? [{ value: v }] : [{ m: 42 }];
  const penKosong = (q: string) => q.includes('FROM app_config') ? [] : [{ m: 42 }];

  const e1 = await mulai(penPalsu(penConfig('17')).pen);
  cek('E1 nilai tersimpan dipakai apa adanya', e1.titik === 17 && e1.pertama === false, JSON.stringify(e1));
  const e1b = await mulai(penPalsu(penConfig('0')).pen);
  cek('E1b titik 0 tersimpan sah, bukan putaran pertama', e1b.titik === 0 && e1b.pertama === false, JSON.stringify(e1b));
  const p2 = penPalsu(penKosong);
  const e2 = await mulai(p2.pen);
  cek('E2 putaran pertama mulai dari id terbaru penjaga_insiden', e2.titik === 42 && e2.pertama === true
    && p2.panggil.some((x) => x.q.includes('COALESCE(MAX(id), 0) AS m FROM penjaga_insiden')), JSON.stringify(e2));
  const e3 = await mulai(penPalsu(penConfig('rusak')).pen);
  cek('E3 nilai rusak = putaran pertama', e3.titik === 42 && e3.pertama === true, JSON.stringify(e3));
  const e3b = await mulai(penPalsu(penConfig('-5')).pen);
  cek('E3b nilai negatif = putaran pertama', e3b.titik === 42 && e3b.pertama === true, JSON.stringify(e3b));
  const e4 = await mulai(penPalsu((q) => q.includes('FROM app_config') ? [] : [{ m: 0 }]).pen);
  cek('E4 tabel insiden kosong = titik 0, putaran pertama', e4.titik === 0 && e4.pertama === true, JSON.stringify(e4));
  const p5 = penPalsu(() => []);
  await majukan(p5.pen, 77);
  cek('E5 majukan menulis kunci + id ke app_config', p5.panggil.length === 1
    && p5.panggil[0].q.includes('INSERT INTO app_config')
    && p5.panggil[0].q.includes('ON DUPLICATE KEY UPDATE value = VALUES(value)')
    && p5.panggil[0].nilai.includes(KUNCI_TITIK_RESPONS) && p5.panggil[0].nilai.includes('77'), JSON.stringify(p5.panggil));
}

// ─── F. Uji cakupan route tulis (pindai route, bukan daftar tangan) ──────────
{
  const FITUR_JENIS: Record<string, string> = {
    CONFIG_UPDATE: 'sakelar', PEMELIHARAAN_KELUAR: 'sakelar', PEMELIHARAAN_BEKU: 'sakelar', CRON_JEDA: 'sakelar',
    ROLE_CHANGE: 'wewenang', ACCESS_GRANT: 'wewenang', ACCESS_REVOKE: 'wewenang', ACCESS_REQUEST_APPROVED: 'wewenang',
    USER_CREATE: 'wewenang', USER_DELETE: 'wewenang', USER_ARCHIVE: 'wewenang',
    PROMOTION_LOCK_RESET: 'wewenang', PROMOTION_APPROVED: 'wewenang', PROMOTION_PROBATION_REVOKED: 'wewenang',
  };
  // Paket akses dicatat sebagai CONFIG_UPDATE, tetapi isinya perubahan wewenang.
  const FITUR_ROUTE: Record<string, string> = { 'app/api/admin/pusat-akses/route.ts POST': 'wewenang' };
  // Tanpa sesi pengguna: cron memakai rahasia sendiri; login/reset/promosi publik punya pagar sendiri.
  const LEWATI = ['app/api/cron/', 'app/api/auth/'];
  const akarRepo = fileURLToPath(new URL('../', import.meta.url));
  const daftarRoute = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return daftarRoute(p);
    return e.name === 'route.ts' ? [p] : [];
  });
  const kurang: string[] = [];
  const diperiksa: string[] = [];
  for (const file of daftarRoute(path.join(akarRepo, 'app', 'api'))) {
    const rel = path.relative(akarRepo, file).split(path.sep).join('/');
    if (LEWATI.some((p) => rel.startsWith(p))) continue;
    const isi = kode(rel);
    for (const bagian of isi.split(/(?:^|\n)export\s+/)) {
      const m = bagian.match(/^async function (POST|PUT|PATCH|DELETE)\s*\(/);
      if (!m) continue;
      const metode = m[1];
      const jenis = [...bagian.matchAll(/eventType:\s*'([A-Z_]+)'/g)].map((x) => x[1]);
      const wajib = new Set(jenis.map((j) => FITUR_JENIS[j]).filter((f): f is string => !!f));
      const ganti = FITUR_ROUTE[`${rel} ${metode}`];
      if (ganti) { wajib.clear(); wajib.add(ganti); }
      for (const fitur of wajib) {
        diperiksa.push(`${rel} ${metode} → ${fitur}`);
        if (!bagian.includes(`cekTahananFitur('${fitur}'`)) kurang.push(`${rel} ${metode} → ${fitur}`);
      }
    }
  }
  cek('F1 pindaian menemukan route tulis terkait, termasuk POST /api/config',
    diperiksa.includes('app/api/config/route.ts POST → sakelar') && diperiksa.length >= 10, `${diperiksa.length} route`);
  cek('F2 semua route tulis sakelar/wewenang di pindaian memeriksa tahanannya', kurang.length === 0, kurang.join('; '));

  const potongHandler = (p: string, metode: string) => kode(p).split(/(?:^|\n)export\s+/)
    .find((b) => b.startsWith(`async function ${metode}(`)) ?? '';
  const patchUsers = potongHandler('app/api/admin/users/route.ts', 'PATCH');
  const idxTahanUsers = patchUsers.indexOf("cekTahananFitur('wewenang', session)");
  cek('F3 PATCH /api/admin/users menahan semua aksi termasuk aktifkan & ubah-role', idxTahanUsers >= 0
    && idxTahanUsers < patchUsers.indexOf("data.action === 'aktifkan'")
    && idxTahanUsers < patchUsers.indexOf("data.action === 'ubah-role'")
    && (patchUsers.match(/cekTahananFitur\('wewenang'/g) ?? []).length === 1);
  const postConfig = potongHandler('app/api/config/route.ts', 'POST');
  const idxTahanConfig = postConfig.indexOf("cekTahananFitur('sakelar', session)");
  cek('F4 POST /api/config menahan sebelum menulis app_config', idxTahanConfig >= 0
    && idxTahanConfig < postConfig.indexOf('INSERT INTO app_config'));
}

console.log(`OK test-penjaga-respons: ${lulus} lulus, ${gagal.length} gagal`);
for (const g of gagal) console.log('  ✗', g);
if (gagal.length) process.exit(1);
assert.equal(gagal.length, 0);
