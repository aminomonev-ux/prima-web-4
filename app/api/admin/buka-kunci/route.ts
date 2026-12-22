// POST /api/admin/buka-kunci — buka gerbang passphrase Super Admin (cookie 15 menit, sliding di proxy).
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSession } from '@/lib/security/auth';
import { checkRateLimit } from '@/lib/security/ratelimit';
import { writeAuditLog } from '@/lib/security/auditlog';
import { verifikasiPassphraseAdmin } from '@/lib/security/admin-passphrase-data';
import { jawabGagalPassphrase } from '@/lib/security/admin-gerbang-http';
import {
  COOKIE_ADMIN_UNLOCK, buatTokenAdminUnlock, opsiCookieAdminUnlock,
} from '@/lib/security/admin-unlock-token';

export const dynamic = 'force-dynamic';

const BodySchema = z.object({
  passphrase: z.string().min(1, 'Passphrase wajib diisi.').max(200, 'Passphrase terlalu panjang.'),
});

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session || session.role !== 'SUPER_ADMIN') {
    return NextResponse.json({ ok: false, message: 'Akses ditolak.' }, { status: 403 });
  }
  const rl = await checkRateLimit(`buka-kunci:${session.userId}`, 12, 60);
  if (!rl.allowed) {
    return NextResponse.json({ ok: false, message: `Tunggu ${rl.resetIn} detik.` }, { status: 429 });
  }
  let raw: unknown;
  try { raw = await req.json(); } catch { raw = null; }
  const p = BodySchema.safeParse(raw);
  if (!p.success) {
    return NextResponse.json({ ok: false, message: p.error.issues[0]?.message ?? 'Isian tidak valid.' }, { status: 400 });
  }

  let hasil;
  try {
    hasil = await verifikasiPassphraseAdmin(session.userId, p.data.passphrase);
  } catch {
    return NextResponse.json({ ok: false, message: 'Gagal memeriksa passphrase.' }, { status: 500 });
  }
  const gagal = await jawabGagalPassphrase(req, session, hasil, 'Buka Admin Panel');
  if (gagal) return gagal;

  const token = await buatTokenAdminUnlock(session.userId, String(session.sessionId ?? ''));
  await writeAuditLog({
    req, eventType: 'ADMIN_BUKA_KUNCI', userId: session.userId, username: session.username,
    detail: 'Admin Panel dibuka dengan passphrase Super Admin',
  });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE_ADMIN_UNLOCK, token, opsiCookieAdminUnlock());
  return res;
}
