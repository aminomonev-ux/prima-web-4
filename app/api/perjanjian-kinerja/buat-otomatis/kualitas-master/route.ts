// app/api/perjanjian-kinerja/buat-otomatis/kualitas-master/route.ts
// GET — diagnostik baca-saja kualitas Master Program/Sasaran tahun itu.

import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/security/auth'
import { pkRateLimit, KualitasMasterQuerySchema } from '@/lib/data/pk-schemas'
import { muatKualitasMaster } from '@/lib/data/pk-buat-otomatis'
import { pkMati, bolehEditMenu, tolakEdit } from '../../_guard'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 })

  const mati = await pkMati(session.role)
  if (mati) return mati

  if (!(await bolehEditMenu(session.userId, session.role, 'form'))) return tolakEdit('form')

  const limited = await pkRateLimit(session.userId, 'kualitas-master', 20)
  if (limited) return limited

  const { searchParams } = new URL(req.url)
  const parsed = KualitasMasterQuerySchema.safeParse({ tahun: searchParams.get('tahun') ?? undefined })
  if (!parsed.success) {
    return NextResponse.json({
      ok: false, message: 'Parameter tidak valid: ' + parsed.error.issues[0].message,
    }, { status: 400 })
  }

  const kualitas = await muatKualitasMaster(Number(parsed.data.tahun))
  return NextResponse.json({ ok: true, kualitas })
}
