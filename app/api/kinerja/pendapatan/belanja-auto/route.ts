import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/security/auth';
import { sql } from '@/lib/data/db';
import { isKinerjaRole, KinerjaQuerySchema, kinerjaRateLimit } from '@/lib/data/kinerja-schemas';
import { hasAppAccess } from '@/lib/security/guard';
import { kinerjaMati } from '../../_guard';

/**
 * GET /api/kinerja/pendapatan/belanja-auto?tahun=2025&bulan=1
 * Ambil total real_keuangan dari kinerja_realisasi per bulan untuk auto-fill CRR.
 * Hanya sumber terdaftar yang AKTIF yang dijumlah; sumber nonaktif tetap utuh tapi tidak ikut.
 * - blud   : SUM(real_keuangan) WHERE sumber='BLUD' (hanya bila BLUD terdaftar & aktif)
 * - daerah : SUM(real_keuangan) semua sumber aktif (total belanja RS)
 */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  // T1: sakelar maintenance — 503 kalau modul dimatikan admin (SUPER_ADMIN tembus).
  const mati = await kinerjaMati(session.role); if (mati) return mati;
  // C-SEC-1 (Tahap 12): read endpoint juga butuh role guard — sama dengan PUT.
  if (!(await hasAppAccess(session.userId, session.role, isKinerjaRole))) return NextResponse.json({ ok: false, message: 'Akses ditolak' }, { status: 403 });

  // #12: satu-satunya endpoint kinerja tanpa rate limit — samakan dgn endpoint lain.
  const limited = await kinerjaRateLimit(session.userId, 'belanja-auto', 60);
  if (limited) return limited;

  // C-WORK-1/4 (Tahap 12): validate tahun range + bulan 1-12 via Zod
  const { searchParams } = new URL(req.url);
  const bulanRaw = searchParams.get('bulan');
  if (!bulanRaw) return NextResponse.json({ ok: false, message: 'Parameter bulan wajib diisi' }, { status: 400 });
  const q = KinerjaQuerySchema.safeParse({
    tahun: searchParams.get('tahun') ?? undefined,
    bulan: bulanRaw,
  });
  if (!q.success) return NextResponse.json({ ok: false, message: 'Parameter tidak valid: ' + q.error.issues[0].message }, { status: 400 });
  const tahun = q.data.tahun ?? new Date().getFullYear().toString();
  const bulan = q.data.bulan!;

  const [totalRow] = await sql`
    SELECT
      COALESCE(SUM(CASE WHEN r.sumber = 'BLUD' THEN r.real_keuangan ELSE 0 END), 0) AS blud,
      COALESCE(SUM(r.real_keuangan), 0) AS daerah
    FROM kinerja_realisasi r
    INNER JOIN kinerja_sumber s ON s.kode = r.sumber AND s.aktif = TRUE
    WHERE r.tahun = ${tahun} AND r.bulan = ${bulan}
  ` as Record<string, unknown>[];

  return NextResponse.json({
    ok:     true,
    blud:   Number(totalRow?.blud ?? 0),
    daerah: Number(totalRow?.daerah ?? 0),
  });
}
