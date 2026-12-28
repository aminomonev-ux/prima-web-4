import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/security/auth';
import { daftarSumber, tambahSumber, SumberSudahAdaError } from '@/lib/data/kinerja-sumber';
import { writeAuditLog } from '@/lib/security/auditlog';
import { isKinerjaRole, kinerjaRateLimit, SumberBaruSchema } from '@/lib/data/kinerja-schemas';
import { hasAppAccess } from '@/lib/security/guard';
import { kinerjaMati, tolakKecualiEdit } from '../_guard';

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  const mati = await kinerjaMati(session.role); if (mati) return mati;
  if (!(await hasAppAccess(session.userId, session.role, isKinerjaRole))) return NextResponse.json({ ok: false, message: 'Akses ditolak' }, { status: 403 });

  const sumber = await daftarSumber(true);
  return NextResponse.json({ ok: true, sumber });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  const mati = await kinerjaMati(session.role); if (mati) return mati;
  if (!(await hasAppAccess(session.userId, session.role, isKinerjaRole))) return NextResponse.json({ ok: false, message: 'Akses ditolak' }, { status: 403 });
  const tolakMenu = await tolakKecualiEdit(session, 'pengaturan'); if (tolakMenu) return tolakMenu;
  const limited = await kinerjaRateLimit(session.userId, 'sumber-ubah', 30); if (limited) return limited;

  const raw = await req.json().catch(() => null);
  const parsed = SumberBaruSchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ ok: false, message: 'Data tidak valid: ' + parsed.error.issues[0].message }, { status: 400 });

  let sumber;
  try {
    sumber = await tambahSumber(parsed.data);
  } catch (err) {
    if (err instanceof SumberSudahAdaError) {
      return NextResponse.json({ ok: false, code: 'SUMBER_ADA', message: err.message }, { status: 409 });
    }
    throw err;
  }

  await writeAuditLog({
    req,
    eventType: 'KINERJA_SUMBER_TAMBAH',
    userId: session.userId,
    username: session.username,
    detail: `Tambah sumber ${sumber.kode} (${sumber.nama})`,
  });
  return NextResponse.json({ ok: true, sumber }, { status: 201 });
}
