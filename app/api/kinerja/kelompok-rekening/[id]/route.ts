import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/security/auth';
import { safeInt } from '@/lib/data/db';
import {
  updateKelompokRekeningRow, deleteKelompokRekeningRow,
  KinerjaKelompokRekeningTidakAdaError, KinerjaKelompokRekeningDuplikatError,
} from '@/lib/data/kinerja-kelompok-rekening';
import { writeAuditLog } from '@/lib/security/auditlog';
import { isKinerjaRole, kinerjaRateLimit, KelompokRekeningUpdateBodySchema } from '@/lib/data/kinerja-schemas';
import { hasAppAccess } from '@/lib/security/guard';
import { kinerjaMati, tolakKecualiEdit, jawabGalatSumber } from '../../_guard';

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  const mati = await kinerjaMati(session.role); if (mati) return mati;
  if (!(await hasAppAccess(session.userId, session.role, isKinerjaRole))) return NextResponse.json({ ok: false, message: 'Akses ditolak' }, { status: 403 });
  const tolakMenu = await tolakKecualiEdit(session, 'rekening'); if (tolakMenu) return tolakMenu;
  const limited = await kinerjaRateLimit(session.userId, 'update-kelompok-rekening', 30); if (limited) return limited;

  const { id: idRaw } = await params;
  const id = safeInt(idRaw, 0);
  if (id <= 0) return NextResponse.json({ ok: false, message: 'ID kelompok rekening tidak valid' }, { status: 400 });
  const raw = await req.json().catch(() => null);
  const parsed = KelompokRekeningUpdateBodySchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ ok: false, message: 'Data tidak valid: ' + parsed.error.issues[0].message }, { status: 400 });

  let hasil: { nama_lama: string };
  try {
    hasil = await updateKelompokRekeningRow(
      id, parsed.data.nama, parsed.data.uraian_ssk ?? null, parsed.data.urut ?? null, session.userId,
    );
  } catch (e) {
    const jawab = jawabGalatSumber(e);
    if (jawab) return jawab;
    if (e instanceof KinerjaKelompokRekeningTidakAdaError) return NextResponse.json({ ok: false, message: e.message }, { status: 404 });
    if (e instanceof KinerjaKelompokRekeningDuplikatError) return NextResponse.json({ ok: false, message: e.message }, { status: 409 });
    throw e;
  }

  await writeAuditLog({
    req, eventType: 'KINERJA_SAVE_KELOMPOK_REKENING', userId: session.userId, username: session.username,
    detail: `Ubah kelompok rekening id=${id}: "${hasil.nama_lama}" -> "${parsed.data.nama}"`,
  });
  return NextResponse.json({ ok: true, nama: parsed.data.nama });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  const mati = await kinerjaMati(session.role); if (mati) return mati;
  if (!(await hasAppAccess(session.userId, session.role, isKinerjaRole))) return NextResponse.json({ ok: false, message: 'Akses ditolak' }, { status: 403 });
  const tolakMenu = await tolakKecualiEdit(session, 'rekening'); if (tolakMenu) return tolakMenu;
  const limited = await kinerjaRateLimit(session.userId, 'delete-kelompok-rekening', 20); if (limited) return limited;

  const { id: idRaw } = await params;
  const id = safeInt(idRaw, 0);
  if (id <= 0) return NextResponse.json({ ok: false, message: 'ID kelompok rekening tidak valid' }, { status: 400 });

  let dihapus: { nama: string };
  try {
    dihapus = await deleteKelompokRekeningRow(id);
  } catch (e) {
    const jawab = jawabGalatSumber(e);
    if (jawab) return jawab;
    if (e instanceof KinerjaKelompokRekeningTidakAdaError) return NextResponse.json({ ok: false, message: e.message }, { status: 404 });
    throw e;
  }

  await writeAuditLog({
    req, eventType: 'KINERJA_SAVE_KELOMPOK_REKENING', userId: session.userId, username: session.username,
    detail: `Hapus kelompok rekening id=${id}: "${dihapus.nama}" (anaknya dilepas jadi tanpa kelompok)`,
  });
  return NextResponse.json({ ok: true });
}
