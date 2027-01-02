// app/api/perjanjian-kinerja/buat-otomatis/kesiapan/route.ts
// GET panel kesiapan semua unit Pihak Pertama — BACA-SAJA, tanpa menulis data apa pun.
// Urutan gerbang: getSession → pkMati → bolehEditMenu('form') → pkRateLimit → Zod → service.

import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/security/auth'
import { writeAuditLog } from '@/lib/security/auditlog'
import { pkRateLimit, KesiapanQuerySchema } from '@/lib/data/pk-schemas'
import { muatKesiapanBuatOtomatis } from '@/lib/data/pk-buat-otomatis'
import { pkMati, bolehEditMenu, tolakEdit } from '../../_guard'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 })

  const mati = await pkMati(session.role)
  if (mati) return mati

  if (!(await bolehEditMenu(session.userId, session.role, 'form'))) return tolakEdit('form')

  const limited = await pkRateLimit(session.userId, 'buat-otomatis-kesiapan', 20)
  if (limited) return limited

  const { searchParams } = new URL(req.url)
  const parsed = KesiapanQuerySchema.safeParse({
    tahun: searchParams.get('tahun') ?? undefined,
    jenis_pk: searchParams.get('jenis_pk') ?? undefined,
  })
  if (!parsed.success) {
    return NextResponse.json({
      ok: false, message: 'Parameter tidak valid: ' + parsed.error.issues[0].message,
    }, { status: 400 })
  }
  const { tahun, jenis_pk } = parsed.data

  const kesiapan = await muatKesiapanBuatOtomatis({ tahun: Number(tahun), jenis_pk })

  const hitungStatus = (s: string) => kesiapan.unit.filter(u => u.status === s).length
  await writeAuditLog({
    req,
    eventType: 'PK_BUAT_OTOMATIS_KESIAPAN',
    userId: session.userId,
    username: session.username,
    detail: `Kesiapan Buat otomatis PK ${tahun} ${jenis_pk}: ${kesiapan.unit.length} unit `
      + `(siap ${hitungStatus('siap')}, ada catatan ${hitungStatus('ada_catatan')}, `
      + `sudah ada ${hitungStatus('sudah_ada')}, perlu data ${hitungStatus('perlu_data')})`,
  })

  return NextResponse.json({ ok: true, kesiapan })
}
