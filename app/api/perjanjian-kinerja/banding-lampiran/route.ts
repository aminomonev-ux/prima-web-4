// GET /api/perjanjian-kinerja/banding-lampiran?tahun= — bahan pembanding lampiran dokumen PK DRAFT
// dengan Rencana Aksi (docs/konsep/pk/CONCEPT-pk-draft-selaras.md butir 12 & 14).
// Hanya membaca; pencocokan dihitung di layar terhadap ISI FORM. Pagar = menu Form PK.

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { sql } from '@/lib/data/db';
import { getSession } from '@/lib/security/auth';
import { pkRateLimit, TahunSchema } from '@/lib/data/pk-schemas';
import { sumberDariRenaksi } from '@/lib/pk/banding-lampiran';
import { muatKonteksUnitBanding } from '@/lib/data/pk-buat-otomatis';
import type { RaSasaranSrc } from '@/lib/pk/selaras-renaksi';
import { bolehBukaMenu, forbidden, pkMati } from '../_guard';

export const dynamic = 'force-dynamic';

const QuerySchema = z.object({
  tahun: TahunSchema,
  unit: z.string().trim().min(1).optional(),
});

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  const mati = await pkMati(session.role);
  if (mati) return mati;

  const q = QuerySchema.safeParse({
    tahun: req.nextUrl.searchParams.get('tahun'),
    unit: req.nextUrl.searchParams.get('unit') ?? undefined,
  });
  if (!q.success) return NextResponse.json({ ok: false, message: 'Parameter tidak valid' }, { status: 400 });
  if (!(await bolehBukaMenu(session.userId, session.role, 'form'))) return forbidden();

  const limited = await pkRateLimit(session.userId, 'banding-lampiran', 60);
  if (limited) return limited;

  const tahun = q.data.tahun;
  let raRows: RaSasaranSrc[];
  let milikUnit: ReadonlySet<number> | null = null;
  if (q.data.unit) {
    const konteks = await muatKonteksUnitBanding(Number(tahun), q.data.unit);
    if (!konteks.unitLevel) {
      return NextResponse.json({ ok: false, message: 'Unit Pihak Pertama tidak dikenal' }, { status: 400 });
    }
    raRows = konteks.raRows;
    milikUnit = konteks.milikUnit;
  } else {
    raRows = await sql`
      SELECT id, level, outcome_program, outcome_kegiatan, outcome_sub_kegiatan,
             program, kegiatan, sub_kegiatan, indikator, satuan, target_tahunan, induk_indikator_id
      FROM rencana_aksi
      WHERE tahun = ${Number(tahun)} AND level IN ('program','kegiatan','sub-kegiatan')
    ` as RaSasaranSrc[];
  }
  const semua = sumberDariRenaksi(raRows);
  const renaksi = milikUnit ? sumberDariRenaksi(raRows, { milikUnit }) : semua;

  return NextResponse.json({ ok: true, tahun, renaksi, renaksiSemua: semua });
}
