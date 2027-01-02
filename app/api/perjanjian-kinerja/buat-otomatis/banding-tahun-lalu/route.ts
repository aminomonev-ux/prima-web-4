// app/api/perjanjian-kinerja/buat-otomatis/banding-tahun-lalu/route.ts
// GET — banding draf pratinjau unit dengan PK tahun sebelumnya (baca-saja).

import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/security/auth'
import { pkRateLimit, BandingTahunLaluQuerySchema } from '@/lib/data/pk-schemas'
import { muatBandingTahunLalu } from '@/lib/data/pk-buat-otomatis'
import { pkMati, bolehEditMenu, tolakEdit } from '../../_guard'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 })

  const mati = await pkMati(session.role)
  if (mati) return mati

  if (!(await bolehEditMenu(session.userId, session.role, 'form'))) return tolakEdit('form')

  const limited = await pkRateLimit(session.userId, 'banding-tahun-lalu', 20)
  if (limited) return limited

  const { searchParams } = new URL(req.url)
  const parsed = BandingTahunLaluQuerySchema.safeParse({
    tahun: searchParams.get('tahun') ?? undefined,
    unit: searchParams.get('unit') ?? undefined,
    jenis_pk: searchParams.get('jenis_pk') ?? undefined,
  })
  if (!parsed.success) {
    return NextResponse.json({
      ok: false, message: 'Parameter tidak valid: ' + parsed.error.issues[0].message,
    }, { status: 400 })
  }

  const dokumenIdRaw = Number(searchParams.get('dokumen_id'))
  const banding = await muatBandingTahunLalu({
    tahun: Number(parsed.data.tahun),
    unit: parsed.data.unit,
    jenis_pk: parsed.data.jenis_pk,
    dokumen_id: Number.isInteger(dokumenIdRaw) && dokumenIdRaw > 0 ? dokumenIdRaw : null,
  })
  return NextResponse.json({ ok: true, banding })
}
