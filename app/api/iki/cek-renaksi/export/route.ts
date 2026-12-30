// app/api/iki/cek-renaksi/export/route.ts — unduh laporan Cek isian IKI vs Renaksi (Excel/PDF)
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { writeAuditLog } from '@/lib/security/auditlog';
import { TahunSchema, ikiRateLimit } from '@/lib/data/iki-schemas';
import { muatLaporanCek } from '@/lib/data/iki-cek-renaksi';
import { buildCekRenaksiExcelBytes, buildCekRenaksiPdfBytes } from '@/lib/iki/export-cek-renaksi';
import { guard, tolakKecualiLihat, type GuardedSession } from '../../_guard';

export const dynamic = 'force-dynamic';

const ExportCekQuerySchema = z.object({
  tahun: TahunSchema,
  format: z.enum(['xlsx', 'pdf']),
});

const TIPE_BERKAS: Record<'xlsx' | 'pdf', string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
};

export async function GET(req: NextRequest) {
  const g = await guard();
  if (!g.ok) return g.res;
  return tanganiExportCek(req, g.session);
}

/** Isi handler sesudah guard — diekspor supaya bisa diuji tanpa cookie sesi. */
export async function tanganiExportCek(req: NextRequest, session: GuardedSession): Promise<NextResponse> {
  const tolakMenu = await tolakKecualiLihat(session, 'unduh');
  if (tolakMenu) return tolakMenu;
  const limited = await ikiRateLimit(session.userId, 'cek-renaksi-export', 10);
  if (limited) return limited;

  const url = new URL(req.url);
  const parsed = ExportCekQuerySchema.safeParse({
    tahun: url.searchParams.get('tahun') ?? '',
    format: url.searchParams.get('format') ?? '',
  });
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: 'Parameter tahun/format tidak valid' }, { status: 400 });
  }
  const { tahun, format } = parsed.data;
  try {
    const laporan = await muatLaporanCek(tahun);
    const bytes = format === 'xlsx'
      ? await buildCekRenaksiExcelBytes(laporan)
      : await buildCekRenaksiPdfBytes(laporan);
    await writeAuditLog({
      req, eventType: 'IKI_DOWNLOAD', userId: session.userId, username: session.username,
      detail: `Export ${format.toUpperCase()} Cek Renaksi IKI tahun ${tahun}`,
    });
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        'Content-Type': TIPE_BERKAS[format],
        'Content-Disposition': `attachment; filename="Cek_Renaksi_IKI_${tahun}.${format}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    console.error('[IKI Cek Renaksi Export GET Error]', err);
    return NextResponse.json({ ok: false, message: 'Terjadi kesalahan server.' }, { status: 500 });
  }
}
