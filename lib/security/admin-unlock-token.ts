// Token cookie "Admin Panel terbuka" — edge-safe (jose saja), dipakai proxy.ts DAN route handler.
// Terikat userId + sessionId: token sesi lama tidak berlaku lagi sesudah login ulang.
import { SignJWT, jwtVerify } from 'jose';
import { MENIT_BUKA_ADMIN } from './admin-passphrase';

export const COOKIE_ADMIN_UNLOCK = 'prima_admin_unlock';

export interface MuatanBukaAdmin {
  userId: number;
  sessionId: string;
}

function kunci(): Uint8Array {
  const s = process.env.JWT_SECRET;
  if (!s || s.length < 32) {
    throw new Error('[FATAL] JWT_SECRET env var is required (min 32 chars).');
  }
  // Domain separation: kunci turunan, jadi token buka-kunci tidak pernah sah sebagai token sesi
  // (dan sebaliknya) walau memakai env JWT_SECRET yang sama.
  return new TextEncoder().encode(`prima-admin-unlock:${s}`);
}

export async function buatTokenAdminUnlock(userId: number, sessionId: string): Promise<string> {
  return new SignJWT({ userId, sessionId, jenis: 'admin-unlock' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${MENIT_BUKA_ADMIN}m`)
    .sign(kunci());
}

export async function verifikasiTokenAdminUnlock(token: string): Promise<MuatanBukaAdmin | null> {
  try {
    const { payload } = await jwtVerify(token, kunci(), { algorithms: ['HS256'] });
    if (payload.jenis !== 'admin-unlock') return null;
    const userId = Number(payload.userId);
    const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : '';
    if (!Number.isInteger(userId) || userId <= 0) return null;
    return { userId, sessionId };
  } catch {
    return null;
  }
}

/** Sama dengan syarat `cookieSesiSecure()`/`setSessionCookie` di auth.ts. */
export function opsiCookieAdminUnlock() {
  return {
    httpOnly: true,
    secure: process.env.COOKIE_SECURE !== 'false' && process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    maxAge: MENIT_BUKA_ADMIN * 60,
    path: '/',
  };
}
