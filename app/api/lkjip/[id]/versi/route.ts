import { NextRequest, NextResponse, after } from 'next/server';
import { safeInt } from '@/lib/data/db';
import { writeAuditLog } from '@/lib/security/auditlog';
import { VersiSaveSchema, lkjipRateLimit } from '@/lib/lkjip/schemas';
import { saveVersi, listVersi } from '@/lib/lkjip/versi';
import { arsipkanDanCatat } from '@/lib/lkjip/arsip-versi';
import { LkjipNotFoundError } from '@/lib/lkjip/data';
import { tujuanTerkonfigurasi } from '@/lib/services/drive-tujuan';
import { guard, tolakKecualiEdit } from '../../_guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs'; // googleapis & LibreOffice butuh Node runtime

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard();
  if (!g.ok) return g.res;
  const id = safeInt((await params).id, 0);
  if (id <= 0) return NextResponse.json({ ok: false, msg: 'ID tidak valid' }, { status: 400 });
  const rows = await listVersi(id);
  return NextResponse.json({ ok: true, rows });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard();
  if (!g.ok) return g.res;
  const tolakMenu = await tolakKecualiEdit(g.session, 'dokumen');
  if (tolakMenu) return tolakMenu;
  const limited = await lkjipRateLimit(g.session.userId, 'versi-save', 30); if (limited) return limited;
  const id = safeInt((await params).id, 0);
  if (id <= 0) return NextResponse.json({ ok: false, msg: 'ID tidak valid' }, { status: 400 });
  const raw = await req.json().catch(() => ({}));
  const parsed = VersiSaveSchema.safeParse(raw ?? {});
  if (!parsed.success) return NextResponse.json({ ok: false, msg: 'Data tidak valid: ' + parsed.error.issues[0].message }, { status: 400 });

  let saved: { id: number; versi_no: number };
  try {
    saved = await saveVersi(id, parsed.data.label, g.session.userId);
  } catch (err) {
    if (err instanceof LkjipNotFoundError) return NextResponse.json({ ok: false, msg: err.message }, { status: 404 });
    throw err;
  }
  await writeAuditLog({ req, eventType: 'LKJIP_VERSI_SAVE', userId: g.session.userId, username: g.session.username, detail: `LKJIP simpan versi ${saved.versi_no} doc=${id}` });

  // Arsip Word + PDF ke Drive — best-effort dan DIKERJAKAN SESUDAH jawaban (konsep kertas-margin-arsip-pdf B).
  // Dulu ditunggu di dalam request: LibreOffice + beberapa unggahan Drive bisa melewati batas waktu proksi,
  // jadi layar berbunyi "Gagal terhubung ke server" padahal versinya tersimpan dan berkasnya sudah naik.
  const arsipLatar = await tujuanTerkonfigurasi('lkjip_arsip');
  if (arsipLatar) {
    after(async () => {
      try { await arsipkanDanCatat(req, g.session, id, saved); }
      catch (e) { console.error('[LKJIP arsip latar]', e); }
    });
  }
  return NextResponse.json({ ok: true, id: saved.id, versi_no: saved.versi_no, arsipLatar });
}
