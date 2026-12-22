// app/api/admin/menu-access/orang — tabel orang × menu satu modul (Pusat Kendali W6). SUPER_ADMIN.
// Konsep: docs/konsep/sistem/CONCEPT-pusat-kendali.md §2.4 W6.
import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/security/auth'
import { writeAuditLog } from '@/lib/security/auditlog'
import { aplikasiMenu, MENU_APP_KEYS } from '@/lib/registry/menu-apps'
import { BoronganBodySchema } from '@/lib/data/menu-access-schemas'
import { BoronganDitolakError, daftarOrangModul, simpanBorongan } from '@/lib/admin/izin-per-modul'
import { checkRateLimit, getClientIp } from '@/lib/security/ratelimit'
import { cekTahananFitur } from '@/lib/security/tahanan-fitur'
import { RATE_LIMIT_REQUESTS, RATE_LIMIT_WINDOW_SECONDS } from '@/lib/constants'

export const dynamic = 'force-dynamic'

async function jagaSA() {
  const session = await getSession()
  if (!session) return { tolak: NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 }) }
  if (session.role !== 'SUPER_ADMIN') return { tolak: NextResponse.json({ ok: false, message: 'Akses ditolak.' }, { status: 403 }) }
  return { session }
}

export async function GET(req: NextRequest) {
  const g = await jagaSA()
  if (g.tolak) return g.tolak
  const appKey = req.nextUrl.searchParams.get('appKey') ?? ''
  if (!MENU_APP_KEYS.includes(appKey)) return NextResponse.json({ ok: false, message: 'Modul tidak dikenal' }, { status: 400 })
  try {
    const app = aplikasiMenu(appKey)!
    const { orang, superAdmin } = await daftarOrangModul(appKey)
    return NextResponse.json({ ok: true, appKey, label: app.label, menus: app.menus, tugas: app.tugas, orang, superAdmin })
  } catch (err) {
    console.error('[API /admin/menu-access/orang GET]', err)
    return NextResponse.json({ ok: false, message: 'Terjadi kesalahan server.' }, { status: 500 })
  }
}

export async function PUT(req: NextRequest) {
  const g = await jagaSA()
  if (g.tolak) return g.tolak
  const session = g.session
  // A4 — tahanan perubahan wewenang sementara oleh Penjaga (Super Admin tidak ikut ditahan).
  const tahan = await cekTahananFitur('wewenang', session)
  if (tahan) return tahan
  const rl = await checkRateLimit(`admin-menu-access:${session.userId}:${getClientIp(req)}`, RATE_LIMIT_REQUESTS, RATE_LIMIT_WINDOW_SECONDS)
  if (!rl.allowed) {
    return NextResponse.json({ ok: false, message: `Terlalu cepat menyimpan berturut-turut. Tunggu ${rl.resetIn} detik.` },
      { status: 429, headers: { 'Retry-After': String(rl.resetIn) } })
  }
  let body: unknown
  try { body = await req.json() } catch { return NextResponse.json({ ok: false, message: 'Isi permintaan tidak terbaca.' }, { status: 400 }) }
  const p = BoronganBodySchema.safeParse(body)
  if (!p.success) return NextResponse.json({ ok: false, message: p.error.issues[0]?.message ?? 'Isian tidak sah.' }, { status: 400 })

  try {
    const hasil = await simpanBorongan(p.data.appKey, p.data.perubahan, session.userId)
    for (const t of hasil.ditulis) {
      await writeAuditLog({
        req, eventType: 'USER_UPDATE', userId: session.userId, username: session.username, targetUserId: t.userId,
        detail: `Akses menu ${t.username} (${p.data.appKey}, tabel per orang): ${t.sebelum === '-' ? '(ikut bawaan)' : t.sebelum} → ${t.sesudah === '-' ? '(ikut bawaan)' : t.sesudah}`,
      })
    }
    return NextResponse.json({ ok: true, ditulis: hasil.ditulis.length })
  } catch (err) {
    if (err instanceof BoronganDitolakError) {
      return NextResponse.json({ ok: false, code: err.kode, username: err.username, message: err.message },
        { status: err.kode === 'TIDAK_BISA' ? 400 : 409 })
    }
    console.error('[API /admin/menu-access/orang PUT]', err)
    return NextResponse.json({ ok: false, message: 'Terjadi kesalahan server.' }, { status: 500 })
  }
}
