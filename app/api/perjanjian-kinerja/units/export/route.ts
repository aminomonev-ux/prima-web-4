// app/api/perjanjian-kinerja/units/export/route.ts
// GET berkas Master Unit Kerja (.xlsx) dari data TERSIMPAN. Pasangan layar Master Unit:
// yang terunduh adalah isi database, bukan suntingan layar yang belum disimpan.

import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/security/auth';
import { writeAuditLog } from '@/lib/security/auditlog';
import { pkRateLimit } from '@/lib/data/pk-schemas';
import { bolehBukaMenu, forbidden, pkMati } from '../../_guard';
import { getAllPkUnitKerjaWithMapping } from '@/lib/data/pk';
import {
  buatBerkasUnitKerja, namaBerkasUnitKerja, MIME_XLSX,
} from '@/lib/pk/export-unit-kerja';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  const mati = await pkMati(session.role);
  if (mati) return mati;
  // LIHAT, bukan EDIT — mengunduh tidak mengubah data. Diikat ke menu `unit-kerja`
  // karena tombolnya hanya hidup di layar Master Unit Kerja.
  if (!(await bolehBukaMenu(session.userId, session.role, 'unit-kerja'))) return forbidden();

  const limited = await pkRateLimit(session.userId, 'export-unit-kerja', 20);
  if (limited) return limited;

  const { units, mapping } = await getAllPkUnitKerjaWithMapping();
  if (units.length === 0) {
    return NextResponse.json({
      ok: false,
      message: 'Belum ada unit kerja tersimpan — tidak ada yang bisa diunduh.',
    }, { status: 404 });
  }

  const buf = await buatBerkasUnitKerja(units, mapping);
  const filename = namaBerkasUnitKerja();

  await writeAuditLog({
    req,
    eventType: 'PK_EXPORT_UNIT_KERJA',
    userId:    session.userId,
    username:  session.username,
    detail:    `Unduh Master Unit Kerja format XLSX (${units.length} unit, ${mapping.length} mapping BLUD PJ)`,
  });

  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      'Content-Type':           MIME_XLSX,
      'Content-Disposition':    `attachment; filename="${filename}"`,
      'Content-Length':         String(buf.length),
      'Cache-Control':          'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
