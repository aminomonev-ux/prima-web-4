// lib/security/blokir-data.ts — daftar blokir IP (SERVER). Aturan murni: blokir-ip.ts.
import { sql, sqlInt, queryMany, withTransaction, toMysqlDatetime, type Penanya } from '@/lib/data/db';
import { acquireBludLock } from '@/lib/data/locks';
import { writeAuditLogSistem } from '@/lib/security/auditlog';
import { addNotif, NOTIF_SUPER_ADMIN } from '@/lib/services/notifications';
import { toDatetimeStr } from '@/lib/shared/waktu-wib';
import { SESSION_INACTIVE_MINUTES } from '@/lib/constants';
import {
  alasanPengecualian, alasanTakBisaDiblokir, bacaPolaBlokir, ipSah, kalimatBlokir, KUNCI_ATUR_BLOKIR, rapikanIp,
  BlokirDitolakError, type PolaBlokir, type SumberBlokir,
} from './blokir-ip';

export interface BarisBlokir {
  id: number; ip: string; alasan: string; sumber: SumberBlokir;
  sampai: string | null; oleh: string | null; created_at: string; dicabut_pada: string | null;
}

export interface StatusBlokir { diblokir: boolean; sampai: string | null; sisaMenit: number }

const SEGAR_MS = 15_000;
let cache: { pada: number; peta: Map<string, number | null> } | null = null;

function invalidasi() { cache = null; }

/** Buang cache blokir (dipakai modul lain sesudah mengubah ip_blokir di transaksinya sendiri). */
export function invalidasiBlokir() { invalidasi(); }

export async function bacaAturBlokir(pen: Penanya = sql): Promise<PolaBlokir> {
  try {
    const r = await pen`SELECT value FROM app_config WHERE \`key\` = ${KUNCI_ATUR_BLOKIR} LIMIT 1` as Array<{ value: unknown }>;
    return bacaPolaBlokir(r[0]?.value);
  } catch { return bacaPolaBlokir(null); }
}

async function muatPeta(): Promise<Map<string, number | null>> {
  const now = Date.now();
  if (cache && now - cache.pada < SEGAR_MS) return cache.peta;
  const peta = new Map<string, number | null>();
  try {
    const rows = await queryMany<{ ip: string; sampai: unknown }>(sql`
      SELECT ip, UNIX_TIMESTAMP(sampai) AS sampai
        FROM ip_blokir
       WHERE dicabut_pada IS NULL AND (sampai IS NULL OR sampai > NOW())`);
    for (const r of rows) {
      const s = r.sampai == null ? null : Number(r.sampai) * 1000;
      if (s === null || s > now) peta.set(rapikanIp(String(r.ip)), s);
    }
  } catch { /* tabel belum ada (migrasi belum jalan) = belum ada blokir, aplikasi tetap jalan */ }
  cache = { pada: now, peta };
  return peta;
}

export async function ipDiblokir(ip: string): Promise<StatusBlokir> {
  const bersih = rapikanIp(ip);
  if (!bersih || bersih === 'unknown') return { diblokir: false, sampai: null, sisaMenit: 0 };
  const peta = await muatPeta();
  if (!peta.has(bersih)) return { diblokir: false, sampai: null, sisaMenit: 0 };
  const sampaiMs = peta.get(bersih) ?? null;
  const now = Date.now();
  if (sampaiMs != null && sampaiMs <= now) {
    peta.delete(bersih);
    return { diblokir: false, sampai: null, sisaMenit: 0 };
  }
  return {
    diblokir: true,
    sampai: sampaiMs == null ? null : toMysqlDatetime(new Date(sampaiMs)),
    sisaMenit: sampaiMs == null ? 0 : Math.max(1, Math.ceil((sampaiMs - now) / 60000)),
  };
}

async function punyaSesiSuperAdminAktif(ip: string, pen: Penanya = sql): Promise<boolean> {
  try {
    const r = await pen`
      SELECT 1 AS x
        FROM user_sessions s
        JOIN users u ON u.id = s.user_id
       WHERE s.ip_address = ${rapikanIp(ip)}
         AND s.invalidated_at IS NULL
         AND s.last_active >= NOW() - INTERVAL ${sqlInt(SESSION_INACTIVE_MINUTES)} MINUTE
         AND u.role = 'SUPER_ADMIN' AND u.status = 'AKTIF'
       LIMIT 1` as Array<{ x: unknown }>;
    return r.length > 0;
  } catch { return false; }
}

/** Alasan IP tidak boleh diblokir sekarang (null = boleh). Dipakai jalur otomatis DAN manual. */
export async function alasanTidakBolehDiblokir(ip: string, pen: Penanya = sql): Promise<string | null> {
  const atur = await bacaAturBlokir(pen);
  const dasar = alasanTakBisaDiblokir(ip);
  if (dasar) return dasar;
  const sesiSa = await punyaSesiSuperAdminAktif(ip, pen);
  return alasanPengecualian(ip, atur, sesiSa);
}

export async function blokirIp(ip: string, p: {
  alasan: string; sumber: SumberBlokir; lamaMenit: number | null; oleh: string | null;
}): Promise<{ id: number; baru: boolean }> {
  const bersih = rapikanIp(ip);
  const tolak = alasanTakBisaDiblokir(bersih);
  if (tolak) throw new BlokirDitolakError(tolak);
  const alasan = p.alasan.trim().slice(0, 255) || 'Diblokir';
  const baruSampaiMs = p.lamaMenit == null ? null : Date.now() + p.lamaMenit * 60_000;
  const hasil = await withTransaction(async ({ tx }) => {
    // Serialisasi per IP: dua kegagalan bersamaan tidak boleh melahirkan dua baris aktif.
    await acquireBludLock(tx, 'ip_blokir', bersih);
    // L69: cek pengecualian di bawah kunci & di transaksi yang sama, memakai tx (bukan koneksi lain).
    const ditolak = await alasanTidakBolehDiblokir(bersih, tx);
    if (ditolak) throw new BlokirDitolakError(ditolak);
    const aktif = await tx`
      SELECT id, UNIX_TIMESTAMP(sampai) AS sampai
        FROM ip_blokir
       WHERE ip = ${bersih} AND dicabut_pada IS NULL AND (sampai IS NULL OR sampai > NOW())
       ORDER BY id DESC LIMIT 1 FOR UPDATE` as Array<{ id: number; sampai: number | null }>;
    if (aktif.length) {
      const id = Number(aktif[0].id);
      const lamaMs = aktif[0].sampai == null ? null : Number(aktif[0].sampai) * 1000;
      // Permanen menang; sesama sementara ambil tenggat terjauh (perpanjangan tidak memperpendek).
      const akhirMs = lamaMs === null || baruSampaiMs === null ? null : Math.max(lamaMs, baruSampaiMs);
      await tx`UPDATE ip_blokir SET sampai = ${akhirMs === null ? null : toMysqlDatetime(new Date(akhirMs))}, alasan = ${alasan}, sumber = ${p.sumber}, oleh = ${p.oleh} WHERE id = ${id}`;
      return { id, baru: false };
    }
    const res = await tx`
      INSERT INTO ip_blokir (ip, alasan, sumber, sampai, oleh)
      VALUES (${bersih}, ${alasan}, ${p.sumber}, ${baruSampaiMs === null ? null : toMysqlDatetime(new Date(baruSampaiMs))}, ${p.oleh})` as Array<{ insertId?: number }>;
    return { id: Number(res[0]?.insertId ?? 0), baru: true };
  });
  invalidasi();
  return hasil;
}


export async function cabutBlokir(id: number, oleh: string): Promise<string | null> {
  const r = await queryMany<{ ip: string }>(sql`SELECT ip FROM ip_blokir WHERE id = ${id} AND dicabut_pada IS NULL LIMIT 1`);
  if (!r.length) return null;
  await sql`UPDATE ip_blokir SET dicabut_pada = NOW(), dicabut_oleh = ${oleh} WHERE id = ${id} AND dicabut_pada IS NULL`;
  invalidasi();
  return r[0].ip;
}

export async function daftarBlokir(batas = 100): Promise<BarisBlokir[]> {
  const rows = await queryMany<Record<string, unknown>>(sql`
    SELECT id, ip, alasan, sumber,
           DATE_FORMAT(sampai, '%Y-%m-%d %H:%i:%s') AS sampai,
           oleh, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
           DATE_FORMAT(dicabut_pada, '%Y-%m-%d %H:%i:%s') AS dicabut_pada
      FROM ip_blokir
     ORDER BY (dicabut_pada IS NULL AND (sampai IS NULL OR sampai > NOW())) DESC, id DESC
     LIMIT ${sqlInt(batas)}`);
  return rows.map((r) => ({
    id: Number(r.id), ip: String(r.ip), alasan: String(r.alasan), sumber: String(r.sumber) as SumberBlokir,
    sampai: r.sampai == null ? null : toDatetimeStr(r.sampai), oleh: r.oleh == null ? null : String(r.oleh),
    created_at: toDatetimeStr(r.created_at), dicabut_pada: r.dicabut_pada == null ? null : toDatetimeStr(r.dicabut_pada),
  }));
}

async function gagalDariIp(ip: string, jendelaMenit: number): Promise<number> {
  const r = await queryMany<{ n: unknown }>(sql`
    SELECT COUNT(*) AS n FROM audit_log
     WHERE ip_address = ${ip}
       AND event_type IN ('LOGIN_FAILED', 'LOGIN_BLOCKED', 'ACCOUNT_LOCKED')
       AND created_at >= NOW() - INTERVAL ${sqlInt(jendelaMenit)} MINUTE`);
  return Number(r[0]?.n ?? 0);
}

async function catatBlokirBaru(ip: string, jumlah: number, alasan: string, atur: PolaBlokir): Promise<void> {
  await writeAuditLogSistem({
    eventType: 'IP_DIBLOKIR', ip, detail: kalimatBlokir(ip, alasan, atur.lamaBlokirMenit),
  });
  await addNotif(
    NOTIF_SUPER_ADMIN, 'SUPER_ADMIN', 'IP_DIBLOKIR',
    `<b>Blokir otomatis:</b> IP ${ip} diblokir ${atur.lamaBlokirMenit} menit (${jumlah} gagal login dalam ${atur.jendelaMenit} menit).`,
  );
}

/** Blokir otomatis bila IP sudah melampaui ambang gagal login. Dipanggil tepat sesudah satu kegagalan. */
export async function blokirBilaMelewatiAmbang(ip: string): Promise<{ diblokir: boolean; jumlah: number }> {
  const bersih = rapikanIp(ip);
  const tolak = await alasanTidakBolehDiblokir(bersih);
  if (tolak) return { diblokir: false, jumlah: 0 };
  const atur = await bacaAturBlokir();
  if (!atur.aktif) return { diblokir: false, jumlah: 0 };
  try {
    const jumlah = await gagalDariIp(bersih, atur.jendelaMenit);
    if (jumlah < atur.ambangGagal) return { diblokir: false, jumlah };
    const alasan = `${jumlah} gagal login dalam ${atur.jendelaMenit} menit`;
    const { baru } = await blokirIp(bersih, { alasan, sumber: 'OTOMATIS', lamaMenit: atur.lamaBlokirMenit, oleh: 'SISTEM' });
    if (baru) await catatBlokirBaru(bersih, jumlah, alasan, atur);
    return { diblokir: true, jumlah };
  } catch (e) {
    if (!(e instanceof BlokirDitolakError)) console.error('[blokir-ip] periksa ambang', e);
    return { diblokir: false, jumlah: 0 };
  }
}

/** Sapu audit_log untuk IP yang sudah kelewatan ambang tanpa sempat terblokir di jalur login. */
export async function jalankanSapuBlokir(): Promise<{ diblokir: number }> {
  const atur = await bacaAturBlokir();
  if (!atur.aktif) return { diblokir: 0 };
  let diblokir = 0;
  try {
    const rows = await queryMany<{ ip_address: string | null; n: unknown }>(sql`
      SELECT ip_address, COUNT(*) AS n FROM audit_log
       WHERE event_type IN ('LOGIN_FAILED', 'LOGIN_BLOCKED', 'ACCOUNT_LOCKED')
         AND created_at >= NOW() - INTERVAL ${sqlInt(atur.jendelaMenit)} MINUTE
         AND ip_address IS NOT NULL
       GROUP BY ip_address HAVING COUNT(*) >= ${atur.ambangGagal}`);
    for (const r of rows) {
      const ip = rapikanIp(String(r.ip_address ?? ''));
      if (!ipSah(ip)) continue;
      const tolak = await alasanTidakBolehDiblokir(ip);
      if (tolak) continue;
      const jumlah = Number(r.n);
      const alasan = `${jumlah} gagal login dalam ${atur.jendelaMenit} menit`;
      try {
        const { baru } = await blokirIp(ip, { alasan, sumber: 'OTOMATIS', lamaMenit: atur.lamaBlokirMenit, oleh: 'SISTEM' });
        if (baru) {
          diblokir++;
          await catatBlokirBaru(ip, jumlah, alasan, atur);
        }
      } catch (e) {
        if (!(e instanceof BlokirDitolakError)) throw e;
      }
    }
  } catch (e) {
    console.error('[blokir-ip] sapu', e);
  }
  return { diblokir };
}
