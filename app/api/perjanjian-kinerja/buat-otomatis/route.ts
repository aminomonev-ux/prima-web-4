// app/api/perjanjian-kinerja/buat-otomatis/route.ts
// GET pratinjau "Buat otomatis Form PK" — BACA-SAJA, tanpa menulis data apa pun.
// Urutan gerbang: getSession → pkMati → bolehEditMenu('form') → pkRateLimit → service.

import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/security/auth'
import { writeAuditLog } from '@/lib/security/auditlog'
import { pkRateLimit, BuatOtomatisQuerySchema } from '@/lib/data/pk-schemas'
import { muatPratinjauBuatOtomatis } from '@/lib/data/pk-buat-otomatis'
import { pkMati, bolehEditMenu, tolakEdit } from '../_guard'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 })

  const mati = await pkMati(session.role)
  if (mati) return mati

  if (!(await bolehEditMenu(session.userId, session.role, 'form'))) return tolakEdit('form')

  const limited = await pkRateLimit(session.userId, 'buat-otomatis', 30)
  if (limited) return limited

  const { searchParams } = new URL(req.url)
  const parsed = BuatOtomatisQuerySchema.safeParse({
    tahun: searchParams.get('tahun') ?? undefined,
    unit: searchParams.get('unit') ?? undefined,
    jenis_pk: searchParams.get('jenis_pk') ?? undefined,
    penerima_blud: searchParams.get('penerima_blud') ?? undefined,
    sumber_blud: searchParams.get('sumber_blud') ?? undefined,
    versi_blud: searchParams.get('versi_blud') ?? undefined,
  })
  if (!parsed.success) {
    return NextResponse.json({
      ok: false, message: 'Parameter tidak valid: ' + parsed.error.issues[0].message,
    }, { status: 400 })
  }
  const { tahun, unit, jenis_pk, penerima_blud, sumber_blud, versi_blud } = parsed.data

  const hasil = await muatPratinjauBuatOtomatis({
    tahun: Number(tahun), unit, jenis_pk,
    penerima_blud: penerima_blud ?? null,
    sumber_blud, versi_blud,
  })

  if (!hasil.ok) {
    return NextResponse.json(hasil, { status: hasil.code === 'PK_SUDAH_ADA' ? 409 : 400 })
  }

  const cocok = hasil.pratinjau.klasifikasi.filter(k => k.status === 'cocok').length
  const perluDicek = hasil.pratinjau.klasifikasi.filter(k => k.status === 'perlu_dicek').length
  await writeAuditLog({
    req,
    eventType: 'PK_BUAT_OTOMATIS_PREVIEW',
    userId: session.userId,
    username: session.username,
    detail: `Pratinjau Buat otomatis PK ${tahun} unit ${unit} ${jenis_pk}: `
      + `${cocok} baris cocok, ${perluDicek} perlu dicek, BLUD ${hasil.pratinjau.blud.versi ?? '-'}`
      + (hasil.pratinjau.blud.sumber ? ` (${hasil.pratinjau.blud.sumber})` : ''),
  })

  return NextResponse.json({ ok: true, pratinjau: hasil.pratinjau })
}
