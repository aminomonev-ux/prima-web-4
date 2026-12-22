// lib/admin/penjaga-respons-data.ts — Penjaga Responsif: membaca dugaan yang belum punya tindakan,
// mencatat rencana/tindakan (mode LAPOR/AKTIF), mengeksekusi tindakan sementara, mencabut, audit + lonceng. SERVER.
// Konsep: docs/konsep/sistem/CONCEPT-penjaga-respons-otomatis.md §3–§6. Aturan murni di `penjaga-respons-aturan.ts`.
import { sql, sqlInt, queryMany, execWrite, withTransaction, type Penanya, type TxSql } from '@/lib/data/db';
import { acquireBludLock } from '@/lib/data/locks';
import { writeAuditLogSistem } from '@/lib/security/auditlog';
import { addNotif, NOTIF_SUPER_ADMIN } from '@/lib/services/notifications';
import { klaimLonceng } from '@/lib/admin/kesehatan-sistem';
import { bacaAturPusatKendali } from '@/lib/admin/denyut-cron';
import { alasanTidakBolehDiblokir, blokirIp, invalidasiBlokir } from '@/lib/security/blokir-data';
import { jenisGolongan } from '@/lib/security/pantau-audit';
import { toDatetimeStr, waktuSekarangWIB } from '@/lib/shared/waktu-wib';
import { tambahMenit } from '@/lib/security/jadwal-keluar';
import { invalidasiTahanan } from '@/lib/security/tahanan-fitur';
import type { KodeAturan } from '@/lib/admin/penjaga-aturan';
import {
  KUNCI_ATUR_TINDAKAN, PENJAGA_TINDAKAN_BAWAAN, PenjagaTindakanAturSchema, bacaAturTindakan,
  fiturPenyalahgunaan, ipTunggal, kalimatLoncengTindakan, kalimatTindakan, lamaEskalasi, rencanaUntuk,
  type FaktaTindakan, type JenisTindakan, type ModeTindakan, type PenjagaTindakanAtur, type RencanaTindakan,
  type StatusTindakan,
} from '@/lib/admin/penjaga-respons-aturan';

const BATAS_DUGAAN = 100;
export const KUNCI_TITIK_RESPONS = 'penjaga_respons_titik';

export interface HasilRespons {
  diperiksa: number;
  rencana: number;
  /** Baris yang benar-benar dieksekusi (status AKTIF) pada mode AKTIF. */
  aktif: number;
  lonceng: number;
  /** false = tabel penjaga_tindakan belum dimigrasi (fail-open, tidak melempar galat). */
  tabelSiap: boolean;
}

export interface BarisTindakan {
  id: number; kode: string; insiden_id: number | null; jenis: JenisTindakan;
  sasaran: string; fitur: string | null; alasan: string; mode: ModeTindakan;
  mulai: string; sampai: string; status: StatusTindakan; oleh: string;
  dicabut_pada: string | null; dicabut_oleh: string | null; created_at: string;
}

interface AksiTercatat {
  id: number; kode: string; jenis: JenisTindakan; sasaran: string; alasan: string;
  mode: ModeTindakan; status: StatusTindakan; fitur: string | null;
  /** BLOKIR_IP dijalankan sesudah transaksi utama (blokirIp memakai transaksi + kunci sendiri). */
  tundaBlokir: boolean; lamaMenit: number;
}

export class TindakanTidakBisaDicabutError extends Error {}

/**
 * Titik respons: nilai terakhir yang sudah diproses. Putaran PERTAMA (baris belum ada) mulai dari id terbaru
 * `penjaga_insiden`, jadi dugaan lama tidak diproses ulang — hanya dugaan yang lahir sesudah titik dibuat.
 */
async function bacaTitikRespons(pen: Penanya): Promise<{ ada: boolean; nilai: number }> {
  const r = await pen`SELECT value FROM app_config WHERE \`key\` = ${KUNCI_TITIK_RESPONS} LIMIT 1` as Array<{ value: unknown }>;
  if (r.length) {
    const n = Number(r[0]?.value);
    if (Number.isFinite(n) && n >= 0) return { ada: true, nilai: Math.floor(n) };
  }
  const m = await pen`SELECT COALESCE(MAX(id), 0) AS m FROM penjaga_insiden` as Array<{ m: unknown }>;
  const maxId = Number(m[0]?.m ?? 0);
  return { ada: false, nilai: Number.isFinite(maxId) && maxId > 0 ? Math.floor(maxId) : 0 };
}

export async function bacaAturTindakanDb(pen: Penanya = sql): Promise<PenjagaTindakanAtur> {
  try {
    const r = await pen`SELECT value FROM app_config WHERE \`key\` = ${KUNCI_ATUR_TINDAKAN} LIMIT 1` as Array<{ value: unknown }>;
    return bacaAturTindakan(r[0]?.value);
  } catch {
    return bacaAturTindakan(null);
  }
}

/** Ubah pengaturan tindakan di bawah kunci baris (L69-a: INSERT IGNORE dulu, baru FOR UPDATE). */
export async function ubahAturTindakan(
  ubah: (lama: PenjagaTindakanAtur) => PenjagaTindakanAtur,
): Promise<{ lama: PenjagaTindakanAtur; baru: PenjagaTindakanAtur }> {
  return withTransaction(async ({ tx }) => {
    await tx`INSERT IGNORE INTO app_config (\`key\`, value) VALUES (${KUNCI_ATUR_TINDAKAN}, ${JSON.stringify(PENJAGA_TINDAKAN_BAWAAN)})`;
    const r = await tx`SELECT value FROM app_config WHERE \`key\` = ${KUNCI_ATUR_TINDAKAN} FOR UPDATE` as Array<{ value: unknown }>;
    const lama = bacaAturTindakan(r[0]?.value);
    const baru = PenjagaTindakanAturSchema.parse(ubah(lama));
    await tx`UPDATE app_config SET value = ${JSON.stringify(baru)} WHERE \`key\` = ${KUNCI_ATUR_TINDAKAN}`;
    return { lama, baru };
  });
}

/** Lama tindakan sebelumnya untuk (kode, sasaran) yang masih aktif atau dalam jendela eskalasi. */
async function lamaSebelumnya(tx: TxSql, kode: string, sasaran: string, jendelaJam: number): Promise<number | null> {
  const r = await tx`
    SELECT TIMESTAMPDIFF(MINUTE, mulai, sampai) AS lama
      FROM penjaga_tindakan
     WHERE kode = ${kode} AND sasaran = ${sasaran} AND status <> 'RENCANA'
       AND ((status = 'AKTIF' AND sampai > NOW()) OR created_at >= NOW() - INTERVAL ${sqlInt(jendelaJam)} HOUR)
     ORDER BY id DESC LIMIT 1` as Array<{ lama: unknown }>;
  if (!r.length) return null;
  const n = Number(r[0].lama);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Jalankan tindakan nyata di dalam transaksi. Gagal aman = kembalikan sebab (baris dicatat lapor saja). */
async function eksekusiTindakan(
  tx: TxSql, r: RencanaTindakan, o: { userId: number | null; lamaMenit: number },
): Promise<{ ok: true } | { ok: false; sebab: string }> {
  if (r.jenis === 'BLOKIR_IP') return { ok: false, sebab: 'blokir IP dijalankan sesudah commit' };
  if (r.jenis === 'KUNCI_AKUN') {
    if (o.userId == null) return { ok: false, sebab: 'akun belum dikenali' };
    const u = await tx`SELECT role FROM users WHERE id = ${o.userId} LIMIT 1` as Array<{ role: string }>;
    if (!u.length) return { ok: false, sebab: 'akun tidak ditemukan' };
    if (u[0].role === 'SUPER_ADMIN') return { ok: false, sebab: 'akun Super Admin tidak ditindak otomatis' };
    await tx`
      UPDATE users
         SET locked_until = GREATEST(COALESCE(locked_until, NOW()), DATE_ADD(NOW(), INTERVAL ${sqlInt(o.lamaMenit)} MINUTE))
       WHERE id = ${o.userId}`;
    if (r.kode === 'A2' || r.kode === 'A6') {
      await tx`UPDATE user_sessions SET invalidated_at = NOW() WHERE user_id = ${o.userId} AND invalidated_at IS NULL`;
    }
    return { ok: true };
  }
  if (r.jenis === 'TAHAN_FITUR') {
    if (!r.fitur) return { ok: false, sebab: 'fitur tidak dikenal' };
    // Baris AKTIF (fitur + sampai) adalah tahanannya sendiri; `fiturDitahan` membaca baris ini.
    return { ok: true };
  }
  return { ok: false, sebab: 'jenis tindakan belum didukung' };
}

/**
 * Satu putaran respons Penjaga. Mode LAPOR hanya MENCATAT rencana (status RENCANA). Mode AKTIF mengeksekusi
 * tindakan sementara (blokir IP, kunci akun + paksa logout, tahan fitur) di transaksi yang sama; gagal satu
 * tindakan tidak menghentikan tindakan lain. Galat tabel belum dimigrasi ditelan (fail-open).
 */
export async function jalankanResponsPenjaga(opsi: { sekarang?: string } = {}): Promise<HasilRespons> {
  const hasil: HasilRespons = { diperiksa: 0, rencana: 0, aktif: 0, lonceng: 0, tabelSiap: true };
  const sekarang = opsi.sekarang ?? waktuSekarangWIB();
  let aksi: AksiTercatat[] = [];
  let selangLoncengJam = 6;

  try {
    const aturPusat = await bacaAturPusatKendali();
    selangLoncengJam = aturPusat.penjaga.selangLoncengJam;
    const putaran = await withTransaction(async ({ tx }) => {
      await acquireBludLock(tx, 'penjaga', 'respons');
      const titikInfo = await bacaTitikRespons(tx);
      const titik = titikInfo.nilai;
      if (!titikInfo.ada) {
        await tx`INSERT INTO app_config (\`key\`, value) VALUES (${KUNCI_TITIK_RESPONS}, ${String(titik)})
                 ON DUPLICATE KEY UPDATE value = VALUES(value)`;
      }
      const atur = await bacaAturTindakanDb(tx);
      const dugaan = await tx`
        SELECT id, kode, user_id, username, jumlah, audit_awal, audit_akhir
          FROM penjaga_insiden i
         WHERE i.id > ${titik} AND i.kode IN ('A1a','A1b','A2','A3','A4','A5','A6','A7','A8')
           AND NOT EXISTS (SELECT 1 FROM penjaga_tindakan t WHERE t.insiden_id = i.id)
         ORDER BY i.id
         LIMIT ${sqlInt(BATAS_DUGAAN)}` as Array<Record<string, unknown>>;
      const out: AksiTercatat[] = [];
      let diperiksa = 0;

      for (const row of dugaan) {
        diperiksa++;
        const kode = String(row.kode) as KodeAturan;
        const userId = row.user_id == null ? null : Number(row.user_id);
        const username = row.username == null ? null : String(row.username);
        const awal = Number(row.audit_awal), akhir = Number(row.audit_akhir);
        const fakta: FaktaTindakan = { user_id: userId, username };

        if (kode === 'A1a' && userId != null) {
          const lk = await tx`SELECT locked_until IS NOT NULL AND locked_until > NOW() AS k FROM users WHERE id = ${userId} LIMIT 1` as Array<{ k: unknown }>;
          fakta.terkunci = Number(lk[0]?.k ?? 0) === 1;
        }
        if ((kode === 'A2' || kode === 'A6') && userId != null) {
          const u = await tx`SELECT role FROM users WHERE id = ${userId} LIMIT 1` as Array<{ role: string }>;
          fakta.peran = u[0]?.role ?? null;
        }
        if (kode === 'A1b') {
          const logs = await tx`
            SELECT ip_address FROM audit_log
             WHERE id BETWEEN ${awal} AND ${akhir}
               AND event_type IN ('LOGIN_FAILED','LOGIN_BLOCKED','ACCOUNT_LOCKED')` as Array<{ ip_address: string | null }>;
          const ipInfo = ipTunggal(logs.map((x) => x.ip_address));
          fakta.ip = ipInfo.ip;
          fakta.rinci = ipInfo.rinci || `${logs.length} gagal login`;
          if (ipInfo.ip) fakta.tolakIp = await alasanTidakBolehDiblokir(ipInfo.ip, tx);
        }
        if (kode === 'A6') {
          const jenis = jenisGolongan('PENYALAHGUNAAN');
          const logs = await tx`
            SELECT event_type FROM audit_log
             WHERE id BETWEEN ${awal} AND ${akhir} AND event_type IN (${jenis})` as Array<{ event_type: string }>;
          fakta.fitur = fiturPenyalahgunaan(logs.map((x) => String(x.event_type)));
        }

        const rencana = rencanaUntuk(kode, atur, fakta);
        if (!rencana) continue;

        let jenis = rencana.jenis;
        let alasan = rencana.alasan;
        let fitur = rencana.fitur;
        let status: StatusTindakan;
        let lamaMenit = rencana.lamaMenit;
        let tundaBlokir = false;

        if (atur.mode === 'LAPOR') {
          status = 'RENCANA';
        } else if (jenis === 'CATAT_SAJA') {
          status = 'SELESAI';
        } else {
          const prev = await lamaSebelumnya(tx, rencana.kode, rencana.sasaran, atur.eskalasi.jendelaJam);
          lamaMenit = lamaEskalasi(rencana.lamaMenit, prev, atur.eskalasi);
          if (jenis === 'BLOKIR_IP') {
            // blokirIp memakai transaksi + kunci ip_blokir sendiri: jalankan sesudah commit.
            status = 'RENCANA';
            tundaBlokir = true;
          } else {
            const ex = await eksekusiTindakan(tx, rencana, { userId, lamaMenit });
            if (ex.ok) {
              status = 'AKTIF';
            } else {
              jenis = 'CATAT_SAJA';
              fitur = null;
              status = 'SELESAI';
              alasan = `${rencana.kode}: lapor saja — ${ex.sebab}`.slice(0, 255);
            }
          }
        }

        const insidenId = Number(row.id);
        const sampai = tambahMenit(sekarang, lamaMenit);
        const res = await tx`
          INSERT INTO penjaga_tindakan
            (kode, insiden_id, jenis, sasaran, fitur, alasan, mode, mulai, sampai, status, oleh)
          VALUES (${rencana.kode}, ${insidenId}, ${jenis}, ${rencana.sasaran}, ${fitur},
                  ${alasan}, ${atur.mode}, ${sekarang}, ${sampai}, ${status}, 'SISTEM')` as Array<{ insertId?: number }>;
        const id = Number(res[0]?.insertId ?? 0);
        out.push({ id, kode: rencana.kode, jenis, sasaran: rencana.sasaran, alasan, mode: atur.mode, status, fitur, tundaBlokir, lamaMenit });
      }
      if (dugaan.length) {
        const titikBaru = Number(dugaan[dugaan.length - 1].id);
        await tx`INSERT INTO app_config (\`key\`, value) VALUES (${KUNCI_TITIK_RESPONS}, ${String(titikBaru)})
                 ON DUPLICATE KEY UPDATE value = VALUES(value)`;
      }
      return { out, diperiksa };
    });
    aksi = putaran.out;
    hasil.diperiksa = putaran.diperiksa;
  } catch (e) {
    if ((e as { code?: string })?.code === 'ER_NO_SUCH_TABLE') {
      hasil.tabelSiap = false;
      return hasil;
    }
    throw e;
  }

  // Blokir IP dijalankan sesudah transaksi utama (blokirIp memakai transaksi + kunci ip_blokir sendiri).
  for (const a of aksi) {
    if (!a.tundaBlokir) continue;
    try {
      await blokirIp(a.sasaran, { alasan: a.alasan, sumber: 'OTOMATIS', lamaMenit: a.lamaMenit, oleh: 'SISTEM' });
      await execWrite(sql`UPDATE penjaga_tindakan SET status = 'AKTIF' WHERE id = ${a.id} AND status = 'RENCANA'`);
      a.status = 'AKTIF';
    } catch (e) {
      const sebab = e instanceof Error ? e.message.slice(0, 180) : 'galat';
      a.jenis = 'CATAT_SAJA';
      a.fitur = null;
      a.status = 'SELESAI';
      a.alasan = `${a.kode}: lapor saja — ${sebab}`.slice(0, 255);
      console.error('[penjaga respons] blokir ip', a.sasaran, e);
      await execWrite(sql`UPDATE penjaga_tindakan
                            SET jenis = 'CATAT_SAJA', fitur = NULL, status = 'SELESAI', alasan = ${a.alasan}
                          WHERE id = ${a.id}`);
    }
  }
  hasil.rencana = aksi.filter((a) => a.status === 'RENCANA').length;
  hasil.aktif = aksi.filter((a) => a.status === 'AKTIF').length;

  if (aksi.some((a) => a.jenis === 'TAHAN_FITUR' || a.fitur || a.status === 'AKTIF')) invalidasiTahanan();

  for (const a of aksi) {
    await writeAuditLogSistem({
      eventType: 'PENJAGA_TINDAKAN',
      ip: a.jenis === 'BLOKIR_IP' ? a.sasaran : null,
      detail: `[SISTEM] ${kalimatTindakan(a)}`,
    });
  }
  for (const kode of new Set(aksi.map((a) => a.kode))) {
    const pertama = aksi.find((a) => a.kode === kode)!;
    try {
      if (await klaimLonceng(`penjaga-respons:${kode}`, sekarang, selangLoncengJam)) {
        await addNotif(
          NOTIF_SUPER_ADMIN, 'SUPER_ADMIN', 'PENJAGA_INSIDEN',
          `Penjaga: ${kalimatLoncengTindakan(pertama)}`,
        );
        hasil.lonceng++;
      }
    } catch (e) { console.error('[penjaga respons] lonceng', kode, e); }
  }
  return hasil;
}

export async function daftarTindakan(batas = 100): Promise<BarisTindakan[]> {
  const rows = await queryMany<Record<string, unknown>>(sql`
    SELECT id, kode, insiden_id, jenis, sasaran, fitur, alasan, mode,
           DATE_FORMAT(mulai, '%Y-%m-%d %H:%i:%s') AS mulai,
           DATE_FORMAT(sampai, '%Y-%m-%d %H:%i:%s') AS sampai,
           status, oleh,
           DATE_FORMAT(dicabut_pada, '%Y-%m-%d %H:%i:%s') AS dicabut_pada,
           dicabut_oleh,
           DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
      FROM penjaga_tindakan
     ORDER BY FIELD(status, 'AKTIF', 'RENCANA', 'SELESAI', 'DICABUT'), id DESC
     LIMIT ${sqlInt(batas)}`);
  return rows.map((r) => ({
    id: Number(r.id), kode: String(r.kode), insiden_id: r.insiden_id == null ? null : Number(r.insiden_id),
    jenis: String(r.jenis) as JenisTindakan, sasaran: String(r.sasaran),
    fitur: r.fitur == null ? null : String(r.fitur), alasan: String(r.alasan),
    mode: String(r.mode) as ModeTindakan, mulai: toDatetimeStr(r.mulai), sampai: toDatetimeStr(r.sampai),
    status: String(r.status) as StatusTindakan, oleh: String(r.oleh),
    dicabut_pada: r.dicabut_pada == null ? null : toDatetimeStr(r.dicabut_pada),
    dicabut_oleh: r.dicabut_oleh == null ? null : String(r.dicabut_oleh),
    created_at: toDatetimeStr(r.created_at),
  }));
}

/**
 * Cabut satu tindakan (SA): baris ditandai DICABUT, efeknya ikut dilepas — blokir IP aktif dicabut dan
 * kunci akun yang masih berlaku dibuka. Sesi yang sudah diputus tidak bisa dihidupkan lagi (LOGOUT_PAKSA).
 */
export async function cabutTindakan(id: number, oleh: string): Promise<{ id: number; jenis: JenisTindakan; sasaran: string } | null> {
  const hasil = await withTransaction(async ({ tx }) => {
    const r = await tx`
      SELECT id, jenis, sasaran, status FROM penjaga_tindakan WHERE id = ${id} FOR UPDATE` as Array<{
        id: number; jenis: JenisTindakan; sasaran: string; status: StatusTindakan;
      }>;
    if (!r.length) return null;
    const row = r[0];
    if (row.status !== 'RENCANA' && row.status !== 'AKTIF') {
      throw new TindakanTidakBisaDicabutError(`Tindakan berstatus ${row.status} tidak bisa dicabut.`);
    }
    await tx`UPDATE penjaga_tindakan
                SET status = 'DICABUT', dicabut_pada = NOW(), dicabut_oleh = ${oleh}
              WHERE id = ${id}`;
    if (row.jenis === 'KUNCI_AKUN' && row.sasaran.startsWith('user:')) {
      const uid = Number(row.sasaran.slice(5));
      if (Number.isInteger(uid) && uid > 0) {
        const u = await tx`SELECT role FROM users WHERE id = ${uid} LIMIT 1` as Array<{ role: string }>;
        if (u.length && u[0].role !== 'SUPER_ADMIN') {
          await tx`UPDATE users SET locked_until = NULL WHERE id = ${uid} AND locked_until IS NOT NULL`;
        }
      }
    }
    if (row.jenis === 'BLOKIR_IP') {
      const b = await tx`
        SELECT id FROM ip_blokir
         WHERE ip = ${row.sasaran} AND dicabut_pada IS NULL AND (sampai IS NULL OR sampai > NOW())
         ORDER BY id DESC LIMIT 1` as Array<{ id: number }>;
      if (b.length) {
        await tx`UPDATE ip_blokir SET dicabut_pada = NOW(), dicabut_oleh = ${oleh}
                  WHERE id = ${Number(b[0].id)} AND dicabut_pada IS NULL`;
      }
    }
    return { id: Number(row.id), jenis: row.jenis, sasaran: String(row.sasaran) };
  });
  if (hasil?.jenis === 'BLOKIR_IP') invalidasiBlokir();
  if (hasil) invalidasiTahanan();
  return hasil;
}

/** Retensi 1 tahun: hanya baris yang sudah selesai/dicabut atau rencana kedaluwarsa; AKTIF tidak disentuh. */
export async function pangkasTindakan(): Promise<number> {
  const res = await execWrite(sql`
    DELETE FROM penjaga_tindakan
     WHERE created_at < NOW() - INTERVAL 1 YEAR
       AND (status IN ('SELESAI', 'DICABUT') OR (status = 'RENCANA' AND sampai < NOW()))`);
  return res.affectedRows;
}
