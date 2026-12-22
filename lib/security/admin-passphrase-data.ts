// Lapisan data passphrase Super Admin (SERVER). Aturan murni: admin-passphrase.ts.
// Tabel: `admin_passphrase` (migration-admin-passphrase.sql) — hash bcrypt per akun.
import bcrypt from 'bcryptjs';
import type { NextRequest } from 'next/server';
import { sql, sqlInt, execWrite, withTransaction } from '@/lib/data/db';
import { BCRYPT_COST } from '@/lib/constants';
import { writeAuditLog } from '@/lib/security/auditlog';
import {
  BATAS_SALAH_PASSPHRASE, PASSPHRASE_MIN, langkahSesudahSalah, periksaPassphraseBaru,
} from './admin-passphrase';

export interface StatusPassphrase {
  adaTabel: boolean;
  diatur: boolean;
  sisaMenitKunci: number;
  gagal: number;
  batasSalah: number;
  panjangMin: number;
}

export type HasilVerifikasi =
  | { ok: true }
  | { ok: false; alasan: 'MIGRASI' }
  | { ok: false; alasan: 'BELUM_DIATUR' }
  | { ok: false; alasan: 'TERKUNCI'; sisaMenit: number }
  | { ok: false; alasan: 'SALAH'; sisaPercobaan: number; dikunciSekarang: boolean; menitBeku: number };

export type HasilSimpanPassphrase =
  | { ok: true }
  | { ok: false; alasan: 'MIGRASI' }
  | { ok: false; alasan: 'LEMAH'; pesan: string }
  | { ok: false; alasan: 'SUDAH_ADA' }
  | { ok: false; alasan: 'BELUM_DIATUR' };

const kodeGalat = (e: unknown): string | undefined => (e as { code?: string } | null)?.code;

export async function bacaStatusPassphrase(userId: number): Promise<StatusPassphrase> {
  const kosong: StatusPassphrase = {
    adaTabel: true, diatur: false, sisaMenitKunci: 0, gagal: 0,
    batasSalah: BATAS_SALAH_PASSPHRASE, panjangMin: PASSPHRASE_MIN,
  };
  try {
    const rows = await sql`
      SELECT gagal,
             (kunci_sampai IS NOT NULL AND kunci_sampai > NOW()) AS terkunci,
             TIMESTAMPDIFF(SECOND, NOW(), kunci_sampai) AS sisa_detik
        FROM admin_passphrase
       WHERE user_id = ${userId}
       LIMIT 1` as Array<{ gagal: number; terkunci: number; sisa_detik: number | null }>;
    if (!rows.length) return kosong;
    const terkunci = Number(rows[0].terkunci ?? 0) === 1;
    const sisaDetik = terkunci ? Math.max(0, Number(rows[0].sisa_detik ?? 0)) : 0;
    return {
      ...kosong,
      diatur: true,
      gagal: Number(rows[0].gagal ?? 0),
      sisaMenitKunci: sisaDetik > 0 ? Math.max(1, Math.ceil(sisaDetik / 60)) : 0,
    };
  } catch (e) {
    if (kodeGalat(e) === 'ER_NO_SUCH_TABLE') return { ...kosong, adaTabel: false };
    throw e;
  }
}

export async function verifikasiPassphraseAdmin(userId: number, passphrase: string): Promise<HasilVerifikasi> {
  try {
    return await withTransaction(async ({ tx }) => {
      const rows = await tx`
        SELECT hash, gagal, beku_ke,
               (kunci_sampai IS NOT NULL AND kunci_sampai > NOW()) AS terkunci,
               TIMESTAMPDIFF(SECOND, NOW(), kunci_sampai) AS sisa_detik
          FROM admin_passphrase
         WHERE user_id = ${userId}
         LIMIT 1
           FOR UPDATE` as Array<{
        hash: string; gagal: number; beku_ke: number; terkunci: number; sisa_detik: number | null;
      }>;
      if (!rows.length) return { ok: false, alasan: 'BELUM_DIATUR' } as const;
      const r = rows[0];
      if (Number(r.terkunci ?? 0) === 1) {
        const sisaDetik = Math.max(0, Number(r.sisa_detik ?? 0));
        return { ok: false, alasan: 'TERKUNCI', sisaMenit: Math.max(1, Math.ceil(sisaDetik / 60)) } as const;
      }
      const cocok = await bcrypt.compare(passphrase, String(r.hash));
      if (cocok) {
        await tx`UPDATE admin_passphrase SET gagal = 0, beku_ke = 0, kunci_sampai = NULL WHERE user_id = ${userId}`;
        return { ok: true } as const;
      }
      const langkah = langkahSesudahSalah(Number(r.gagal ?? 0), Number(r.beku_ke ?? 0));
      if (langkah.dikunci) {
        await tx`
          UPDATE admin_passphrase
             SET gagal = ${langkah.gagal},
                 beku_ke = ${langkah.bekuKe},
                 kunci_sampai = DATE_ADD(NOW(), INTERVAL ${sqlInt(langkah.menitBeku)} MINUTE)
           WHERE user_id = ${userId}`;
        return { ok: false, alasan: 'SALAH', sisaPercobaan: 0, dikunciSekarang: true, menitBeku: langkah.menitBeku } as const;
      }
      await tx`UPDATE admin_passphrase SET gagal = ${langkah.gagal} WHERE user_id = ${userId}`;
      return { ok: false, alasan: 'SALAH', sisaPercobaan: langkah.sisaSebelumBeku, dikunciSekarang: false, menitBeku: 0 } as const;
    });
  } catch (e) {
    if (kodeGalat(e) === 'ER_NO_SUCH_TABLE') return { ok: false, alasan: 'MIGRASI' };
    throw e;
  }
}

export async function buatPassphraseAdmin(userId: number, passphrase: string): Promise<HasilSimpanPassphrase> {
  const lemah = periksaPassphraseBaru(passphrase);
  if (lemah) return { ok: false, alasan: 'LEMAH', pesan: lemah };
  const hash = await bcrypt.hash(passphrase, BCRYPT_COST);
  try {
    const res = await execWrite(sql`
      INSERT IGNORE INTO admin_passphrase (user_id, hash) VALUES (${userId}, ${hash})`);
    if (res.affectedRows === 0) return { ok: false, alasan: 'SUDAH_ADA' };
    return { ok: true };
  } catch (e) {
    if (kodeGalat(e) === 'ER_NO_SUCH_TABLE') return { ok: false, alasan: 'MIGRASI' };
    throw e;
  }
}

export async function gantiPassphraseAdmin(userId: number, passphraseBaru: string): Promise<HasilSimpanPassphrase> {
  const lemah = periksaPassphraseBaru(passphraseBaru);
  if (lemah) return { ok: false, alasan: 'LEMAH', pesan: lemah };
  const hash = await bcrypt.hash(passphraseBaru, BCRYPT_COST);
  try {
    const res = await execWrite(sql`
      UPDATE admin_passphrase
         SET hash = ${hash}, gagal = 0, beku_ke = 0, kunci_sampai = NULL
       WHERE user_id = ${userId}`);
    if (res.affectedRows === 0) return { ok: false, alasan: 'BELUM_DIATUR' };
    return { ok: true };
  } catch (e) {
    if (kodeGalat(e) === 'ER_NO_SUCH_TABLE') return { ok: false, alasan: 'MIGRASI' };
    throw e;
  }
}

/** Jejak audit untuk passphrase yang salah/dibekukan. Diam saja bila bukan kegagalan "SALAH". */
export async function catatAuditGagalPassphrase(
  req: NextRequest,
  sesi: { userId: number; username: string },
  hasil: HasilVerifikasi,
  konteks: string,
): Promise<void> {
  if (hasil.ok || hasil.alasan !== 'SALAH') return;
  const detail = hasil.dikunciSekarang
    ? `${konteks}: passphrase Super Admin salah berulang; dibekukan ${hasil.menitBeku} menit`
    : `${konteks}: passphrase Super Admin salah (sisa ${hasil.sisaPercobaan} percobaan)`;
  await writeAuditLog({
    req, eventType: 'ADMIN_PASSPHRASE_DITOLAK',
    userId: sesi.userId, username: sesi.username, detail,
  });
  if (hasil.dikunciSekarang) {
    await writeAuditLog({
      req, eventType: 'ADMIN_PASSPHRASE_DIKUNCI',
      userId: sesi.userId, username: sesi.username,
      detail: `Passphrase Super Admin dibekukan ${hasil.menitBeku} menit`,
    });
  }
}
