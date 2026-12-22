
import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { clearSessionCookie, getSession } from '@/lib/security/auth';
import { writeAuditLog } from '@/lib/security/auditlog';
import { COOKIE_ADMIN_UNLOCK } from '@/lib/security/admin-unlock-token';
import { sql } from '@/lib/data/db';

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (session?.sessionId) {
    try {
      await sql`UPDATE user_sessions SET invalidated_at = NOW() WHERE session_id = ${session.sessionId}`;
    } catch (e) {
      console.error('[Logout] Gagal invalidate sesi:', e);
    }
  }
  await writeAuditLog({ req, eventType: 'LOGOUT', userId: session?.userId, username: session?.username });
  await clearSessionCookie();
  (await cookies()).delete(COOKIE_ADMIN_UNLOCK);
  return NextResponse.json({ ok: true });
}
