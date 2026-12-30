// app/api/rencana-aksi/pj/route.ts — Master PJ global (migration-045).
//   GET  ?include_inactive=true  daftar PJ (default hanya aktif & tampil di dropdown)
//   POST { rows: [...] }         simpan batch (tambah / ubah); validasi di data layer

import { NextRequest, NextResponse } from 'next/server';
import { writeAuditLog } from '@/lib/security/auditlog';
import { PjBodySchema, rencanaAksiRateLimit } from '@/lib/data/rencana-aksi-schemas';
import { listRenaksiPj, simpanRenaksiPj, PjTidakDikenalError, PjTidakSahError } from '@/lib/data/renaksi-pj';
import { guard, tolakKecualiEdit, tolakKecualiLihat } from '../_guard';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const g = await guard();
  if (!g.ok) return g.res;
  const tolakMenu = await tolakKecualiLihat(g.session, 'data-entry'); if (tolakMenu) return tolakMenu;
  const limited = await rencanaAksiRateLimit(g.session.userId, 'pj-list', 60);
  if (limited) return limited;

  const includeInactive = new URL(req.url).searchParams.get('include_inactive') === 'true';
  try {
    const rows = await listRenaksiPj(includeInactive);
    return NextResponse.json({ ok: true, rows });
  } catch (e) {
    console.error('[RA PJ GET]', e);
    return NextResponse.json({ ok: false, error: 'Server error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const g = await guard();
  if (!g.ok) return g.res;
  const tolakMenu = await tolakKecualiEdit(g.session, 'data-entry'); if (tolakMenu) return tolakMenu;
  const limited = await rencanaAksiRateLimit(g.session.userId, 'save-pj', 20);
  if (limited) return limited;

  const parsed = PjBodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: 'Data tidak valid: ' + parsed.error.issues[0].message },
      { status: 400 },
    );
  }
  try {
    const hasil = await simpanRenaksiPj(parsed.data.rows);
    await writeAuditLog({
      req,
      eventType: 'RA_SAVE_PJ',
      userId: g.session.userId,
      username: g.session.username,
      detail: `Simpan Master PJ: ${hasil.inserted} baru, ${hasil.updated} diubah`,
    });
    return NextResponse.json({ ok: true, ...hasil });
  } catch (e) {
    if (e instanceof PjTidakSahError || e instanceof PjTidakDikenalError) {
      return NextResponse.json({ ok: false, error: e.message }, { status: 400 });
    }
    console.error('[RA PJ POST]', e);
    return NextResponse.json({ ok: false, error: 'Server error' }, { status: 500 });
  }
}
