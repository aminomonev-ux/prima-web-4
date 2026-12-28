import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/security/auth';
import { ubahSumber, hapusSumber, SumberTidakAdaError, SumberBerisiError } from '@/lib/data/kinerja-sumber';
import { writeAuditLog } from '@/lib/security/auditlog';
import { isKinerjaRole, kinerjaRateLimit, SumberSchema, UbahSumberSchema } from '@/lib/data/kinerja-schemas';
import { hasAppAccess } from '@/lib/security/guard';
import { kinerjaMati, tolakKecualiEdit } from '../../_guard';

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ kode: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  const mati = await kinerjaMati(session.role); if (mati) return mati;
  if (!(await hasAppAccess(session.userId, session.role, isKinerjaRole))) return NextResponse.json({ ok: false, message: 'Akses ditolak' }, { status: 403 });
  const tolakMenu = await tolakKecualiEdit(session, 'pengaturan'); if (tolakMenu) return tolakMenu;
  const limited = await kinerjaRateLimit(session.userId, 'sumber-ubah', 30); if (limited) return limited;

  const { kode } = await params;
  const kodeSah = SumberSchema.safeParse(kode);
  if (!kodeSah.success) return NextResponse.json({ ok: false, message: 'Kode sumber tidak valid: ' + kodeSah.error.issues[0].message }, { status: 400 });
  const raw = await req.json().catch(() => null);
  const parsed = UbahSumberSchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ ok: false, message: 'Data tidak valid: ' + parsed.error.issues[0].message }, { status: 400 });

  let sumber;
  try {
    sumber = await ubahSumber(kodeSah.data, parsed.data);
  } catch (err) {
    if (err instanceof SumberTidakAdaError) {
      return NextResponse.json({ ok: false, code: 'SUMBER_TIDAK_ADA', message: err.message }, { status: 404 });
    }
    throw err;
  }

  await writeAuditLog({
    req,
    eventType: 'KINERJA_SUMBER_UBAH',
    userId: session.userId,
    username: session.username,
    detail: `Ubah sumber ${kodeSah.data}: ${JSON.stringify(parsed.data)}`,
  });
  return NextResponse.json({ ok: true, sumber });
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ kode: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  const mati = await kinerjaMati(session.role); if (mati) return mati;
  if (!(await hasAppAccess(session.userId, session.role, isKinerjaRole))) return NextResponse.json({ ok: false, message: 'Akses ditolak' }, { status: 403 });
  const tolakMenu = await tolakKecualiEdit(session, 'pengaturan'); if (tolakMenu) return tolakMenu;
  const limited = await kinerjaRateLimit(session.userId, 'sumber-ubah', 30); if (limited) return limited;

  const { kode } = await params;
  const kodeSah = SumberSchema.safeParse(kode);
  if (!kodeSah.success) return NextResponse.json({ ok: false, message: 'Kode sumber tidak valid: ' + kodeSah.error.issues[0].message }, { status: 400 });

  try {
    await hapusSumber(kodeSah.data);
  } catch (err) {
    if (err instanceof SumberTidakAdaError) {
      return NextResponse.json({ ok: false, code: 'SUMBER_TIDAK_ADA', message: err.message }, { status: 404 });
    }
    if (err instanceof SumberBerisiError) {
      return NextResponse.json({
        ok: false,
        code: 'SUMBER_BERISI',
        message: `Sumber ${err.kode} masih punya ${err.jumlah} baris data. Nonaktifkan saja supaya datanya tetap ada.`,
      }, { status: 409 });
    }
    throw err;
  }

  await writeAuditLog({
    req: _req,
    eventType: 'KINERJA_SUMBER_HAPUS',
    userId: session.userId,
    username: session.username,
    detail: `Hapus sumber ${kodeSah.data}`,
  });
  return NextResponse.json({ ok: true });
}
