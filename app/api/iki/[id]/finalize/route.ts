// app/api/iki/[id]/finalize/route.ts — POST DRAFT→FINAL · DELETE (SUPER_ADMIN) FINAL→DRAFT
import { NextRequest, NextResponse } from 'next/server';
import { safeInt } from '@/lib/data/db';
import { writeAuditLog } from '@/lib/security/auditlog';
import { FinalizeSchema, ikiRateLimit } from '@/lib/data/iki-schemas';
import {
  finalizeDokumen, unfinalizeDokumen, snapshotVersi, getDokumen,
  IkiVersionConflictError, IkiNotFoundError,
} from '@/lib/data/iki';
import { bacaRenaksiUntukIki } from '@/lib/data/iki-renaksi';
import { bandingKartuRenaksi, jumlahPerubahanKartu } from '@/app/(dashboard)/iki/_lib/banding-renaksi';
import { guard, tolakKecualiEdit, type GuardedSession } from '../../_guard';
import { bolehBatalkanFinal } from '@/lib/constants';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard();
  if (!g.ok) return g.res;
  const tolakMenu = await tolakKecualiEdit(g.session, 'finalisasi');
  if (tolakMenu) return tolakMenu;
  const limited = await ikiRateLimit(g.session.userId, 'finalize', 20);
  if (limited) return limited;

  const id = safeInt((await params).id, 0);
  if (id <= 0) return NextResponse.json({ ok: false, message: 'ID tidak valid' }, { status: 400 });

  const raw = await req.json().catch(() => null);
  const parsed = FinalizeSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: 'Data tidak valid: ' + parsed.error.issues[0].message }, { status: 400 });
  }
  try {
    await finalizeDokumen(id, parsed.data.expected_version, g.session.userId);
  } catch (err) {
    if (err instanceof IkiVersionConflictError) {
      return NextResponse.json({ ok: false, code: 'VERSION_CONFLICT', message: err.message }, { status: 409 });
    }
    if (err instanceof IkiNotFoundError) return NextResponse.json({ ok: false, message: err.message }, { status: 404 });
    console.error('[IKI Finalize Error]', err);
    return NextResponse.json({ ok: false, message: 'Terjadi kesalahan server.' }, { status: 500 });
  }
  // Keterangan sesudah finalisasi (butir 18): kartu yang isinya masih berbeda dari Renaksi —
  // tidak menolak, hanya dicatat di audit. Gagal menghitung tidak menggagalkan finalisasi.
  let bedaRenaksi = 0;
  try {
    const dok = await getDokumen(id);
    if (dok && dok.varian !== 'CUSTOM') {
      bedaRenaksi = jumlahPerubahanKartu(bandingKartuRenaksi(dok.rhk, await bacaRenaksiUntukIki(dok.tahun)));
    }
  } catch { /* keterangan saja */ }
  // Riwayat: abadikan isi yang difinalkan — best-effort, jangan gagalkan finalize
  try { await snapshotVersi(id, 'FINALIZE', g.session.userId); }
  catch (err) { console.error('[IKI Snapshot Versi Error]', err); }
  await writeAuditLog({
    req, eventType: 'IKI_FINALIZE', userId: g.session.userId, username: g.session.username,
    detail: `Finalisasi dokumen IKI id=${id}` + (bedaRenaksi > 0 ? ` — ${bedaRenaksi} kartu berbeda dari Renaksi` : ''),
  });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard();
  if (!g.ok) return g.res;
  return tanganiBatalFinal(req, g.session, (await params).id);
}

/** Isi handler DELETE sesudah guard — diekspor supaya bisa diuji tanpa cookie sesi. */
export async function tanganiBatalFinal(req: NextRequest, session: GuardedSession, idMentah: string): Promise<NextResponse> {
  if (!bolehBatalkanFinal(session.role)) {
    return NextResponse.json({ ok: false, message: 'Hanya Admin yang bisa membuka dokumen FINAL.' }, { status: 403 });
  }
  const tolakMenu = await tolakKecualiEdit(session, 'finalisasi');
  if (tolakMenu) return tolakMenu;
  const limited = await ikiRateLimit(session.userId, 'unfinalize', 10);
  if (limited) return limited;

  const id = safeInt(idMentah, 0);
  if (id <= 0) return NextResponse.json({ ok: false, message: 'ID tidak valid' }, { status: 400 });
  try {
    await unfinalizeDokumen(id, session.userId);
  } catch (err) {
    if (err instanceof IkiNotFoundError) return NextResponse.json({ ok: false, message: err.message }, { status: 404 });
    console.error('[IKI Unfinalize Error]', err);
    return NextResponse.json({ ok: false, message: 'Terjadi kesalahan server.' }, { status: 500 });
  }
  // Riwayat: abadikan kondisi FINAL sebelum dibuka — best-effort
  try { await snapshotVersi(id, 'UNFINALIZE', session.userId); }
  catch (err) { console.error('[IKI Snapshot Versi Error]', err); }
  await writeAuditLog({
    req, eventType: 'IKI_UNFINALIZE', userId: session.userId, username: session.username,
    detail: `Buka kembali (FINAL→DRAFT) dokumen IKI id=${id}`,
  });
  return NextResponse.json({ ok: true });
}
