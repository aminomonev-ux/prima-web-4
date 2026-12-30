// app/api/rencana-aksi/pj/units/route.ts — opsi unit kerja & peta label BLUD untuk layar Master PJ.
import { NextResponse } from 'next/server';
import { sql } from '@/lib/data/db';
import { rencanaAksiRateLimit } from '@/lib/data/rencana-aksi-schemas';
import { guard, tolakKecualiLihat } from '../../_guard';

export const dynamic = 'force-dynamic';

export async function GET() {
  const g = await guard();
  if (!g.ok) return g.res;
  const tolakMenu = await tolakKecualiLihat(g.session, 'data-entry'); if (tolakMenu) return tolakMenu;
  const limited = await rencanaAksiRateLimit(g.session.userId, 'pj-units', 60);
  if (limited) return limited;

  try {
    const units = await sql`
      SELECT nama_unit, level, active
      FROM pk_unit_kerja
      ORDER BY active DESC, urutan, nama_unit
    ` as { nama_unit: string; level: string; active: boolean | number }[];
    const mapping = await sql`
      SELECT unit_pk, blud_pj_label FROM pk_unit_kerja_blud_pj ORDER BY unit_pk, blud_pj_label
    ` as { unit_pk: string; blud_pj_label: string }[];
    return NextResponse.json({
      ok: true,
      units: units.map(u => ({ ...u, active: Boolean(u.active) })),
      mapping,
    });
  } catch (e) {
    console.error('[RA PJ UNITS GET]', e);
    return NextResponse.json({ ok: false, error: 'Server error' }, { status: 500 });
  }
}
