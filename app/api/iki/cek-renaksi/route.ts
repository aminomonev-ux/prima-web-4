// app/api/iki/cek-renaksi/route.ts — laporan cek isian IKI vs Renaksi satu tahun (baca saja)
import { NextRequest, NextResponse } from 'next/server';
import { CekRenaksiQuerySchema, ikiRateLimit } from '@/lib/data/iki-schemas';
import { muatLaporanCek } from '@/lib/data/iki-cek-renaksi';
import { guard, type GuardedSession } from '../_guard';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const g = await guard();
  if (!g.ok) return g.res;
  return tanganiLaporanCek(req, g.session);
}

/** Isi handler sesudah guard — diekspor supaya bisa diuji tanpa cookie sesi. */
export async function tanganiLaporanCek(req: NextRequest, session: GuardedSession): Promise<NextResponse> {
  const limited = await ikiRateLimit(session.userId, 'cek-renaksi', 10);
  if (limited) return limited;

  const parsed = CekRenaksiQuerySchema.safeParse({
    tahun: new URL(req.url).searchParams.get('tahun') ?? '',
  });
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: 'Parameter tahun tidak valid' }, { status: 400 });
  }
  try {
    const laporan = await muatLaporanCek(parsed.data.tahun);
    return NextResponse.json({ ok: true, ...laporan });
  } catch (err) {
    console.error('[IKI Cek Renaksi GET Error]', err);
    return NextResponse.json({ ok: false, message: 'Terjadi kesalahan server.' }, { status: 500 });
  }
}
