import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/security/auth';
import { getKelompokRekeningRows, createKelompokRekeningRow, KinerjaKelompokRekeningDuplikatError } from '@/lib/data/kinerja-kelompok-rekening';
import { writeAuditLog } from '@/lib/security/auditlog';
import { isKinerjaRole, kinerjaRateLimit, KinerjaQuerySchema, KelompokRekeningCreateBodySchema } from '@/lib/data/kinerja-schemas';
import { hasAppAccess } from '@/lib/security/guard';
import { kinerjaMati, tolakKecualiEdit, jawabGalatSumber, sumberUntukBaca } from '../_guard';
import { pastikanSumberAktif } from '@/lib/data/kinerja-sumber';

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  // T1: sakelar maintenance — 503 kalau modul dimatikan admin (SUPER_ADMIN tembus).
  const mati = await kinerjaMati(session.role); if (mati) return mati;
  if (!(await hasAppAccess(session.userId, session.role, isKinerjaRole))) return NextResponse.json({ ok: false, message: 'Akses ditolak' }, { status: 403 });

  const { searchParams } = new URL(req.url);
  const q = KinerjaQuerySchema.safeParse({
    tahun:  searchParams.get('tahun')  ?? undefined,
    sumber: searchParams.get('sumber') ?? undefined,
  });
  if (!q.success) return NextResponse.json({ ok: false, message: 'Parameter tidak valid: ' + q.error.issues[0].message }, { status: 400 });
  const tahun  = q.data.tahun ?? new Date().getFullYear().toString();
  const sumber = await sumberUntukBaca(q.data.sumber);
  if (sumber instanceof NextResponse) return sumber;

  const rows = await getKelompokRekeningRows(tahun, sumber);
  return NextResponse.json({ ok: true, rows });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  const mati = await kinerjaMati(session.role); if (mati) return mati;
  if (!(await hasAppAccess(session.userId, session.role, isKinerjaRole))) return NextResponse.json({ ok: false, message: 'Akses ditolak' }, { status: 403 });
  const tolakMenu = await tolakKecualiEdit(session, 'rekening'); if (tolakMenu) return tolakMenu;
  const limited = await kinerjaRateLimit(session.userId, 'save-kelompok-rekening', 30); if (limited) return limited;

  const raw = await req.json().catch(() => null);
  const parsed = KelompokRekeningCreateBodySchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ ok: false, message: 'Data tidak valid: ' + parsed.error.issues[0].message }, { status: 400 });
  const { tahun, sumber, nama, uraian_ssk, urut } = parsed.data;

  let id: number;
  try {
    await pastikanSumberAktif(sumber);
    id = await createKelompokRekeningRow(tahun, sumber, nama, uraian_ssk ?? null, urut ?? null, session.userId);
  } catch (e) {
    const jawab = jawabGalatSumber(e);
    if (jawab) return jawab;
    if (e instanceof KinerjaKelompokRekeningDuplikatError) return NextResponse.json({ ok: false, message: e.message }, { status: 409 });
    throw e;
  }

  await writeAuditLog({
    req, eventType: 'KINERJA_SAVE_KELOMPOK_REKENING', userId: session.userId, username: session.username,
    detail: `Tambah kelompok rekening ${sumber} ${tahun}: "${nama}"`,
  });
  return NextResponse.json({ ok: true, id });
}
