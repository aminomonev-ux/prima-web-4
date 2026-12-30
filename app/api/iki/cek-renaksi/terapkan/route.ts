// app/api/iki/cek-renaksi/terapkan/route.ts — terapkan pilihan samakan/tautkan ke dokumen IKI
import { NextRequest, NextResponse } from 'next/server';
import { writeAuditLog } from '@/lib/security/auditlog';
import { TerapkanCekSchema, ikiRateLimit } from '@/lib/data/iki-schemas';
import { PilihanTidakSahError, terapkanCek } from '@/lib/data/iki-cek-renaksi';
import { guard, tolakKecualiEdit, type GuardedSession } from '../../_guard';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const g = await guard();
  if (!g.ok) return g.res;
  return tanganiTerapkan(req, g.session);
}

/** Isi handler sesudah guard — diekspor supaya bisa diuji tanpa cookie sesi. */
export async function tanganiTerapkan(req: NextRequest, session: GuardedSession): Promise<NextResponse> {
  const tolakMenu = await tolakKecualiEdit(session, 'dokumen');
  if (tolakMenu) return tolakMenu;
  const limited = await ikiRateLimit(session.userId, 'cek-renaksi-terapkan', 5);
  if (limited) return limited;

  const raw = await req.json().catch(() => null);
  const parsed = TerapkanCekSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: 'Data tidak valid: ' + parsed.error.issues[0].message },
      { status: 400 },
    );
  }
  try {
    const { hasil } = await terapkanCek(
      parsed.data.tahun,
      parsed.data.dokumen.map(d => ({
        dokumen_id: d.dokumen_id,
        expected_version: d.expected_version,
        pilihan: d.pilihan.map(p => ({
          indeks: p.index,
          aksi: p.aksi,
          renaksi_id: p.renaksi_id ?? null,
        })),
      })),
      session.userId,
    );
    for (const h of hasil) {
      if (h.status !== 'berhasil' || ((h.samakan ?? 0) + (h.tautkan ?? 0) === 0)) continue;
      await writeAuditLog({
        req,
        eventType: 'IKI_UPDATE',
        userId: session.userId,
        username: session.username,
        detail: `Cek Renaksi ${parsed.data.tahun}: dokumen #${h.dokumen_id}, ${h.samakan ?? 0} disamakan, ${h.tautkan ?? 0} ditautkan, versi ${h.version ?? '-'}`,
      });
    }
    return NextResponse.json({ ok: true, hasil });
  } catch (err) {
    if (err instanceof PilihanTidakSahError) {
      return NextResponse.json(
        { ok: false, code: 'PILIHAN_TIDAK_SAH', message: err.message },
        { status: 400 },
      );
    }
    console.error('[IKI Cek Renaksi Terapkan POST Error]', err);
    return NextResponse.json({ ok: false, message: 'Terjadi kesalahan server.' }, { status: 500 });
  }
}
