// app/api/perjanjian-kinerja/buat-otomatis/batal/route.ts
// POST — batalkan DRAFT hasil Buat otomatis milik pembuat sendiri (boleh lintas batch_id).
// Urutan gerbang: getSession → pkMati → bolehEditMenu('riwayat') → rate limit → Zod → service.

import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/security/auth'
import { writeAuditLog } from '@/lib/security/auditlog'
import { pkRateLimit, BatalBatchBodySchema } from '@/lib/data/pk-schemas'
import { batalkanBatchBuatOtomatis } from '@/lib/data/pk-buat-otomatis'
import { pkMati, bolehEditMenu, tolakEdit } from '../../_guard'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 })

  const mati = await pkMati(session.role)
  if (mati) return mati

  if (!(await bolehEditMenu(session.userId, session.role, 'riwayat'))) return tolakEdit('riwayat')

  const limited = await pkRateLimit(session.userId, 'buat-otomatis-batal', 5)
  if (limited) return limited

  const raw = await req.json().catch(() => null)
  const parsed = BatalBatchBodySchema.safeParse(raw)
  if (!parsed.success) {
    return NextResponse.json({
      ok: false, message: 'Data tidak valid: ' + parsed.error.issues[0].message,
    }, { status: 400 })
  }

  let hasil
  try {
    hasil = await batalkanBatchBuatOtomatis({
      dokumen_ids: parsed.data.dokumen_ids,
      userId: session.userId,
    })
  } catch (err) {
    console.error('[buat-otomatis/batal]', err)
    return NextResponse.json(
      { ok: false, message: 'Gagal membatalkan DRAFT hasil Buat otomatis karena kesalahan server.' },
      { status: 500 },
    )
  }

  for (const d of hasil.dihapus) {
    await writeAuditLog({
      req,
      eventType: 'PK_DOKUMEN_DELETE',
      userId: session.userId,
      username: session.username,
      detail: `Batalkan DRAFT hasil Buat otomatis PK id=${d.id} (${d.tahun}) ${d.unit}`,
    })
  }

  await writeAuditLog({
    req,
    eventType: 'PK_BUAT_OTOMATIS_BATAL',
    userId: session.userId,
    username: session.username,
    detail: `Batal DRAFT hasil Buat otomatis: ${hasil.dihapus.length} dihapus`
      + (hasil.dilewati.length > 0 ? `, ${hasil.dilewati.length} dilewati` : ''),
  })

  return NextResponse.json({ ok: true, ...hasil })
}
