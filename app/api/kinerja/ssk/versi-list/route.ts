// app/api/kinerja/ssk/versi-list/route.ts
// Refactor Versi E-Anggaran — Checkpoint C support.
// List semua versi SSK yang tersimpan untuk (tahun, sumber).
// Reference: docs/lain/KINERJA_VERSI_REFACTOR.md
//
// Query: ?tahun=2026&sumber=GAJI
// Response: { ok: true, items: VersiKinerja[] }

import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/security/auth';
import { bacaVersiListSsk } from '@/lib/data/kinerja-baca';
import { isKinerjaRole, KinerjaQuerySchema } from '@/lib/data/kinerja-schemas';
import { hasAppAccess } from '@/lib/security/guard';
import { kinerjaMati, sumberUntukBaca } from '../../_guard';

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
  const sumber = q.data.sumber;
  if (!sumber) return NextResponse.json({ ok: false, message: 'sumber wajib' }, { status: 400 });
  const cek = await sumberUntukBaca(sumber);
  if (cek instanceof NextResponse) return cek;

  const items = await bacaVersiListSsk(tahun, sumber);

  return NextResponse.json({ ok: true, items });
}
