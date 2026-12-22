// SDL-L5: Cron endpoint untuk retention purge — UU PDP Pasal 16 + ISO 27001 A.5.34.
// Dipanggil mingguan via MySQL EVENT / crontab on-prem (bukan Vercel).
// Auth: header `Authorization: Bearer <CRON_SECRET>` (env var).

import { NextRequest, NextResponse } from 'next/server';
import { withTransaction, sqlInt } from '@/lib/data/db';
import { writeAuditLog } from '@/lib/security/auditlog';
import { verifyCronSecret } from '@/lib/security/cron-auth';
import { denganDenyut } from '@/lib/admin/denyut-cron';
import { SESSION_DURATION_HOURS } from '@/lib/constants';
import { pangkasAuditLog } from '@/lib/security/retensi-audit';
import { pangkasInsiden } from '@/lib/admin/penjaga-data';
import { pangkasTindakan } from '@/lib/admin/penjaga-respons-data';

export async function POST(req: NextRequest) {
  // V4K-1: cron secret guard constant-time.
  const auth = verifyCronSecret(req.headers.get('authorization'));
  if (!auth.ok) return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  // K1: tanda hidup ditulis sesudah rahasia diperiksa — permintaan tanpa rahasia tidak menulis apa pun.
  return denganDenyut('purge-retention', () => kerjakan(req));
}

async function kerjakan(req: NextRequest) {

  const startedAt = Date.now();
  const result = {
    audit_log_deleted: 0,
    audit_log_ip_dikosongkan: 0,
    user_sessions_ghost_invalidated: 0,
    user_sessions_deleted: 0,
    notifications_deleted: 0,
    users_anonymized: 0,
    penjaga_insiden_deleted: 0,
    penjaga_tindakan_deleted: 0,
    email_log_deleted: 0,
  };

  try {
    await withTransaction(async ({ tx }) => {
      // L53: sql/tx wrapper return non-SELECT result sebagai array [{affectedRows}],
      // bukan object. Cast hati-hati. Lihat docs/audit/AUDIT_LESSONS_LEARNED.md L53.

      // N-2: ghost-session invalidate dipindah ke sini dari GET /api/admin/sessions
      // (sebelumnya write-on-read tiap request). Row aktif yg JWT-nya sudah lewat
      // SESSION_DURATION_HOURS ditandai invalidated; deletion final oleh r2 (90 hari).
      const r0 = await tx`
        UPDATE user_sessions SET invalidated_at = NOW()
        WHERE invalidated_at IS NULL
          AND last_active < NOW() - INTERVAL ${sqlInt(SESSION_DURATION_HOURS)} HOUR
      ` as unknown as Array<{ affectedRows: number }>;
      result.user_sessions_ghost_invalidated = r0[0]?.affectedRows ?? 0;

      // I1 (keputusan 30 Sep): retensi per jenis peristiwa — perubahan data & akses 5 tahun
      // (IP/peramban dikosongkan sesudah 12 bulan), sisanya 12 bulan. lib/security/retensi-audit.ts
      const audit = await pangkasAuditLog(tx);
      result.audit_log_deleted = audit.dihapus;
      result.audit_log_ip_dikosongkan = audit.dianonimkan;

      const r2 = await tx`DELETE FROM user_sessions WHERE invalidated_at IS NOT NULL AND invalidated_at < NOW() - INTERVAL 90 DAY` as unknown as Array<{ affectedRows: number }>;
      result.user_sessions_deleted = r2[0]?.affectedRows ?? 0;

      // B7 (audit 2026-09-29): status baca kini per orang (`notifikasi_dibaca`), jadi
      // "sudah dibaca" bukan lagi satu nilai per notifikasi — aturan dua jalur 6/12 bulan
      // diganti satu aturan umur. Baris `notifikasi_dibaca` ikut terhapus (FK CASCADE).
      const r3 = await tx`DELETE FROM notifications WHERE created_at < NOW() - INTERVAL 12 MONTH` as unknown as Array<{ affectedRows: number }>;
      result.notifications_deleted = r3[0]?.affectedRows ?? 0;

      // Pusat Kendali R1: sejak E2 (Tahap 1) log email benar-benar tumbuh — tiap kirim mencatat alamat penerima.
      // 12 bulan, sama dengan notifikasi; kuota harian/bulanan email hanya membaca bulan berjalan.
      const r4 = await tx`DELETE FROM email_log WHERE sent_at < NOW() - INTERVAL 12 MONTH` as unknown as Array<{ affectedRows: number }>;
      result.email_log_deleted = r4[0]?.affectedRows ?? 0;

      // Anonimisasi users NONAKTIF >5 tahun (preserve FK, hapus PII).
      const r5 = await tx`
        UPDATE users SET
          email = CONCAT('deleted-', id, '@anonymized.local'),
          nama_lengkap = NULL,
          reset_token = NULL,
          email_verify_token = NULL,
          deleted_at = NOW()
        WHERE status = 'NONAKTIF'
          AND deleted_at IS NULL
          AND updated_at < NOW() - INTERVAL 5 YEAR
      ` as unknown as Array<{ affectedRows: number }>;
      result.users_anonymized = r5[0]?.affectedRows ?? 0;
    });

    // Pusat Kendali Tahap 7 (keputusan #5): dugaan Penjaga disimpan 1 tahun. Di luar transaksi di atas — tabel yang
    // belum dibuat (migrasi belum jalan) tidak boleh menggagalkan pemangkasan data pribadi.
    try { result.penjaga_insiden_deleted = await pangkasInsiden(); }
    catch (e) { console.error('[CronPurgeRetention] penjaga_insiden', e); }
    try { result.penjaga_tindakan_deleted = await pangkasTindakan(); }
    catch (e) { console.error('[CronPurgeRetention] penjaga_tindakan', e); }

    await writeAuditLog({
      req,
      eventType: 'CRON_PURGE_RETENTION',
      detail: JSON.stringify(result),
    });

    return NextResponse.json({
      ok: true,
      duration_ms: Date.now() - startedAt,
      ...result,
    });
  } catch (error) {
    console.error('[CronPurgeRetention Error]', error);
    return NextResponse.json({ ok: false, message: 'Gagal menjalankan purge retention.' }, { status: 500 });
  }
}
