// ─── PRIMA — Auth Utilities ───────────────────────────────────────────────────
import { SignJWT, jwtVerify } from 'jose';
import { cookies, headers } from 'next/headers';
import type { SessionPayload } from '@/types';
import { SESSION_DURATION_HOURS, SESSION_INACTIVE_MINUTES, SESSION_ABSOLUTE_LIFETIME_HOURS, BCRYPT_COST } from '@/lib/constants';
import { sql } from '@/lib/data/db';
import { KUNCI_JADWAL_KELUAR, bacaJadwal, sesiKenaKeluar } from '@/lib/security/jadwal-keluar';
import { getClientIpFromHeaders } from '@/lib/security/ratelimit';
import { ipDiblokir } from '@/lib/security/blokir-data';

// SEC-C1: NO fallback. Refuse to start if JWT_SECRET is missing/weak.
const _rawSecret = process.env.JWT_SECRET;
if (!_rawSecret || _rawSecret.length < 32) {
  throw new Error(
    '[FATAL] JWT_SECRET env var is required (min 32 chars). ' +
    'Generate with: node -e "console.log(crypto.randomBytes(32).toString(\'base64\'))"'
  );
}
const SECRET = new TextEncoder().encode(_rawSecret);

export const COOKIE_NAME = 'prima_session';

// ─── Create JWT token ─────────────────────────────────────────────────────────
// SEC-W3: `originalIat` (epoch seconds) di-embed untuk enforce absolute
// lifetime. Saat keepalive rotate token, **wajib** teruskan `originalIat`
// lama (jangan generate ulang), sehingga clock absolut tidak ter-reset.
export async function createToken(payload: SessionPayload, sessionId?: string): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const originalIat = payload.originalIat && payload.originalIat > 0 ? payload.originalIat : nowSec;
  return new SignJWT({
    ...payload,
    lastActive: Date.now(),
    originalIat,
    ...(sessionId ? { sessionId } : {}),
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DURATION_HOURS}h`)
    .sign(SECRET);
}

// ─── Verify JWT token ─────────────────────────────────────────────────────────
export async function verifyToken(token: string): Promise<SessionPayload | null> {
  try {
    // SEC-W7: pin algorithm to HS256 (prevent alg-confusion)
    const { payload } = await jwtVerify(token, SECRET, { algorithms: ['HS256'] });
    // Token buka-kunci Admin Panel tidak boleh diterima sebagai token sesi.
    if ((payload as { jenis?: string }).jenis === 'admin-unlock') return null;
    return payload as unknown as SessionPayload;
  } catch {
    return null;
  }
}

/**
 * T-3 (Tahap 1/A3) — status akun yang TIDAK boleh memegang sesi.
 *
 * Daftar hitam, bukan `!== 'AKTIF'`, dan itu disengaja: `users.status` bertipe
 * VARCHAR(20) bebas, jadi mensyaratkan satu nilai persis akan menendang keluar
 * status apa pun yang lahir belakangan. Yang lebih penting, kalimat ini harus SAMA
 * dengan yang dipakai `app/api/auth/login/route.ts` — dua jawaban berbeda untuk
 * "akun ini boleh masuk?" persis bentuk L88, dan yang satu akan diperbaiki tanpa
 * yang lain ikut.
 */
export const STATUS_TIDAK_BOLEH_MASUK: readonly string[] = ['NONAKTIF', 'MENUNGGU'];

export function statusMenutupSesi(status: string | null | undefined): boolean {
  return status != null && STATUS_TIDAK_BOLEH_MASUK.includes(status);
}

// Server component tidak boleh mengubah cookie — Next melempar "Cookies can only be modified in a
// Server Action or Route Handler", dan halaman yang memanggil getSession jadi 500, bukan dialihkan ke
// /login. Penolakannya tidak ikut longgar: getSession tetap memulangkan null; yang dilewati hanya
// pembersihan cookie, dan cookie basi itu dihapus proxy atau route handler berikutnya. Di route
// handler & server action penghapusannya tetap jalan. Sengaja TIDAK dipakai `clearSessionCookie`:
// Keluar yang diam-diam gagal menghapus cookie itu cacat.
function buangCookieSesi(cookieStore: Awaited<ReturnType<typeof cookies>>): void {
  try {
    cookieStore.delete(COOKIE_NAME);
  } catch { /* server component: cookie hanya-baca */ }
}

// ─── Get session dari cookie ──────────────────────────────────────────────────
export async function getSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return null;
  const payload = await verifyToken(token);
  if (!payload) return null;

  // Blokir IP berlaku untuk SEMUA route ber-sesi, bukan cuma halaman login.
  // Fail-open bila pembacaan gagal: tabel belum dimigrasi / DB sibuk tidak boleh mengunci semua orang.
  try {
    const ip = getClientIpFromHeaders(await headers());
    if ((await ipDiblokir(ip)).diblokir) {
      buangCookieSesi(cookieStore);
      return null;
    }
  } catch { /* lanjut dengan sesi yang sudah terverifikasi */ }

  // SEC-C3: enforce session revocation — invalidated session cannot resume
  //
  // T-3 (A3): status akun ikut diperiksa di sini, MENUMPANG kueri yang sudah ada lewat
  // JOIN — nol kueri tambahan pada God Node yang dipanggil setiap route. Tanpa ini,
  // menonaktifkan akun tidak menghentikan orang yang sedang login: `users.status` hanya
  // dibaca saat login, dan sesi yang terlanjur hidup tidak pernah menanyakannya lagi.
  //
  // Pencabutan sesi saat nonaktif (di `api/admin/users`) sudah menutup jalur normalnya;
  // pemeriksaan ini jaring keduanya — untuk status yang berubah lewat jalur lain
  // (SQL manual, impor, perbaikan data) yang tidak ikut mencabut sesi (L69).
  //
  // Pemeliharaan & keluar otomatis (CONCEPT-pemeliharaan-keluar): jadwalnya ikut menumpang lewat
  // LEFT JOIN `app_config` — sama-sama nol kueri tambahan. Sesi yang lahir sebelum batas ditolak
  // begitu batasnya lewat, walau tabnya tidur atau putus jaringan saat hitung mundur.
  if (payload.sessionId) {
    try {
      const rows = await sql`
        SELECT u.status, u.role,
               DATE_FORMAT(s.created_at, '%Y-%m-%d %H:%i:%s') AS dibuat,
               DATE_FORMAT(NOW(), '%Y-%m-%d %H:%i:%s')        AS sekarang,
               m.value                                        AS jadwal
        FROM user_sessions s
        JOIN users u ON u.id = s.user_id
        LEFT JOIN app_config m ON m.\`key\` = ${KUNCI_JADWAL_KELUAR}
        WHERE s.session_id = ${payload.sessionId} AND s.invalidated_at IS NULL
        LIMIT 1
      ` as { status: string; role: string; dibuat: string; sekarang: string; jadwal: string | null }[];
      if (!Array.isArray(rows) || rows.length === 0) {
        buangCookieSesi(cookieStore);
        return null;
      }
      if (statusMenutupSesi(rows[0]?.status)) {
        buangCookieSesi(cookieStore);
        return null;
      }
      const r = rows[0];
      if (sesiKenaKeluar(bacaJadwal(r.jadwal), { id: payload.sessionId, dibuat: r.dibuat, role: r.role }, r.sekarang)) {
        try {
          await sql`UPDATE user_sessions SET invalidated_at = NOW() WHERE session_id = ${payload.sessionId}`;
        } catch { /* tetap ditolak di bawah; tulisan ini hanya merapikan */ }
        buangCookieSesi(cookieStore);
        return null;
      }
    } catch {
      // DB down — fail-closed: refuse session rather than allow stale JWT
      return null;
    }
  }

  if (payload.lastActive) {
    const idleMs = SESSION_INACTIVE_MINUTES * 60 * 1000;
    if (Date.now() - payload.lastActive > idleMs) {
      buangCookieSesi(cookieStore);
      return null;
    }
  }

  // SEC-W3: enforce absolute session lifetime. Token lama (sebelum upgrade)
  // tidak punya originalIat → fallback ke `iat` (issued-at) JWT supaya tidak
  // langsung force re-login. Normalize ke payload agar keepalive teruskan
  // nilai fallback sebagai originalIat (tidak reset clock absolut).
  const originalIat = payload.originalIat ?? payload.iat;
  if (originalIat && originalIat > 0) {
    const absoluteMs = SESSION_ABSOLUTE_LIFETIME_HOURS * 60 * 60 * 1000;
    if (Date.now() - originalIat * 1000 > absoluteMs) {
      buangCookieSesi(cookieStore);
      return null;
    }
    payload.originalIat = originalIat;
  }
  return payload;
}

/**
 * Pembacaan bendera `secure` cookie sesi untuk tab Status Admin (Pusat Kendali S1).
 * `setSessionCookie` sengaja tidak disentuh (fungsi kritis); syaratnya WAJIB sama persis —
 * dijaga scripts/test-pusat-kendali-tahap1.mts.
 */
export function cookieSesiSecure(): boolean {
  return process.env.COOKIE_SECURE !== 'false' && process.env.NODE_ENV === 'production';
}

// ─── Set session cookie (HTTP-only, Secure) ───────────────────────────────────
export async function setSessionCookie(token: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,           // tidak bisa diakses JS (XSS proof)
    secure: process.env.COOKIE_SECURE !== 'false' && process.env.NODE_ENV === 'production', // HTTPS only; set COOKIE_SECURE=false utk intranet HTTP
    sameSite: 'lax',          // CSRF protection
    maxAge: SESSION_DURATION_HOURS * 60 * 60,
    path: '/',
  });
}

// ─── Clear session cookie ─────────────────────────────────────────────────────
export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(COOKIE_NAME);
}

// ─── Password hash (bcrypt) ───────────────────────────────────────────────────
import bcrypt from 'bcryptjs';

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_COST);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

// ─── Role helpers ─────────────────────────────────────────────────────────────
import { ADMIN_ROLES, BIDANG_ROLES, SUBBIDANG_ROLES } from '@/lib/constants';

export function isAdminRole(role: string): boolean {
  return ADMIN_ROLES.includes(role as typeof ADMIN_ROLES[number]);
}

export function isBidangRole(role: string): boolean {
  return BIDANG_ROLES.includes(role as typeof BIDANG_ROLES[number]);
}

export function isSubBidangRole(role: string): boolean {
  return SUBBIDANG_ROLES.includes(role as typeof SUBBIDANG_ROLES[number]);
}
