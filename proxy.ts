// ─── PRIMA — Proxy (Route Protection + CSP) ───────────────────────────────────
// Proxy berjalan di Edge Runtime — TIDAK boleh import bcryptjs/next/headers
// Verifikasi JWT langsung pakai jose (edge-compatible)
import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import type { SessionPayload } from '@/types';
import {
  COOKIE_ADMIN_UNLOCK, buatTokenAdminUnlock, opsiCookieAdminUnlock, verifikasiTokenAdminUnlock,
} from '@/lib/security/admin-unlock-token';

const COOKIE_NAME = 'prima_session';
// SEC-C1: NO fallback. Edge Runtime — module evaluation must fail fast if secret missing.
const _rawSecret = process.env.JWT_SECRET;
if (!_rawSecret || _rawSecret.length < 32) {
  throw new Error('[FATAL] JWT_SECRET env var required (min 32 chars). See docs/audit/AUDIT_ROADMAP.md SEC-C1.');
}
const SECRET = new TextEncoder().encode(_rawSecret);
// SEC-W3: absolute session lifetime — hardcoded di edge (proxy tidak bisa
// import dari lib/constants karena edge runtime). Wajib sama dengan
// SESSION_ABSOLUTE_LIFETIME_HOURS di lib/constants.ts (7 hari).
const SESSION_ABSOLUTE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
// Batas diam — wajib sama dengan SESSION_INACTIVE_MINUTES di lib/constants.ts (60 menit).
// Dijaga `scripts/test-sesi-halaman.mts`.
const SESSION_INACTIVE_MS = 60 * 60 * 1000;

async function verifyToken(token: string): Promise<SessionPayload | null> {
  try {
    // SEC-W7: pin algorithm to HS256
    const { payload } = await jwtVerify(token, SECRET, { algorithms: ['HS256'] });
    const p = payload as unknown as SessionPayload;
    // Token buka-kunci Admin Panel tidak boleh diterima sebagai token sesi.
    if ((payload as { jenis?: string }).jenis === 'admin-unlock') return null;
    // SEC-W3: defense-in-depth — reject di edge supaya stolen JWT
    // tidak bisa lewat proxy meskipun server component tidak dipanggil.
    const originalIat = p.originalIat ?? p.iat;
    if (originalIat && originalIat > 0 && Date.now() - originalIat * 1000 > SESSION_ABSOLUTE_LIFETIME_MS) {
      return null;
    }
    return p;
  } catch {
    return null;
  }
}

function buildCSP(nonce: string): string {
  const isProd    = process.env.NODE_ENV === 'production';
  // V5-CFG-01: 'unsafe-inline' DIHAPUS dari script-src. Dengan 'strict-dynamic'
  // + nonce, browser modern sudah mengabaikannya; menghapusnya menutup celah di
  // browser lawas (tanpa strict-dynamic) yang menerima inline script.
  // style-src TETAP 'unsafe-inline' (app penuh inline style={{}} — by design).
  // Edisi publik (prima-web-4): challenges.cloudflare.com WAJIB di script/connect/
  // frame-src supaya widget Turnstile bisa dimuat dan memverifikasi tantangan.
  const scriptSrc = [
    "'self'",
    `'nonce-${nonce}'`,
    "'strict-dynamic'",
    "https://challenges.cloudflare.com",
    ...(isProd ? [] : ["'unsafe-eval'"]),
  ].join(' ');
  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data: blob:",
    "img-src 'self' data: blob: https:",
    "connect-src 'self' https://challenges.cloudflare.com",
    "frame-src 'self' blob: https://challenges.cloudflare.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

// Routes yang TIDAK butuh auth
const PUBLIC_ROUTES = [
  '/login',
  '/api/auth/login',
  // Q5 — kelima route di bawah SUDAH PENSIUN (D5–D8): semuanya memulangkan 410 Gone
  // tanpa membaca body dan tanpa menyentuh basis data. Mereka batu nisan, bukan
  // permukaan yang hidup.
  //
  // Tetap didaftar di sini dengan sengaja: 410 harus bisa dijangkau TANPA sesi. Kalau
  // dikeluarkan, penanda halaman lama dan tautan di email lama menghasilkan lemparan
  // ke /login — orangnya mengira harus masuk dulu, lalu mencoba lagi, dan tidak pernah
  // mendapat jawaban bahwa fiturnya memang sudah tidak ada.
  '/api/auth/register',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/auth/resend-verification',
  '/api/auth/verify-email',
  '/api/cron/',           // Cron endpoints — auth via Bearer header (CRON_SECRET), bukan cookie session
  '/reset-password',
  '/verify-email',
  '/maintenance',
];

// Routes yang butuh role tertentu
const ROLE_ROUTES: Record<string, string[]> = {
  '/admin':         ['SUPER_ADMIN'],
  '/menu/admin':    ['ADMIN', 'SUPER_ADMIN'],
  '/menu/kasubag':  ['ADMIN_KASUBAG', 'SUPER_ADMIN'],
  '/menu/kabag':    ['ADMIN_KABAG', 'SUPER_ADMIN'],
};

// GET berkala latar di panel (email, pemeliharaan) TIDAK memperpanjang kunci 15 menit:
// tab yang ditinggal terbuka tidak boleh membuat Admin Panel tetap terbuka tanpa batas.
const ADMIN_API_TANPA_PERPANJANG = new Set([
  '/api/admin/email-log', '/api/admin/email-quota', '/api/admin/pemeliharaan',
]);

// API baca di luar panel (menu, kill-switch, kuota peran) dan endpoint gerbang sendiri.
// `/api/admin/users` SENGAJA tidak dikecualikan: untuk SUPER_ADMIN ia ikut digerbang;
// ADMIN tetap bebas (gerbang hanya untuk SUPER_ADMIN), SA di Kelola User Usulan memasukkan passphrase inline.
function apiAdminBebasKunci(pathname: string, method: string): boolean {
  if (pathname === '/api/admin/buka-kunci' || pathname === '/api/admin/passphrase') return true;
  if (pathname === '/api/admin/role-quota-stats' && method === 'GET') return true;
  if (pathname === '/api/admin/app-status' && method === 'GET') return true;
  return false;
}

export async function proxy(req: NextRequest) {
  const nonce     = crypto.randomUUID().replace(/-/g, '');
  const csp       = buildCSP(nonce);
  const { pathname } = req.nextUrl;

  const reqHeaders = new Headers(req.headers);
  reqHeaders.set('x-nonce', nonce);

  // P5 — metode permintaan dipasang di REQUEST header supaya `modulMati` bisa
  // membedakan membaca dari menulis saat modul dibekukan (mode baca-saja).
  //
  // Di sini, bukan dioper tiap route: satu route yang lupa mengoper `req.method`
  // berarti tulisan lolos saat modulnya beku — cacat senyap yang bentuknya persis
  // T-1/L69. Dipasang sebelum cabang mana pun supaya route publik & yang tanpa sesi
  // ikut membawanya.
  //
  // Di-strip dulu (V3-1/L54): tanpa itu klien bisa mengirim `x-prima-metode: GET`
  // pada sebuah POST dan menembus pembekuan.
  reqHeaders.delete('x-prima-metode');
  reqHeaders.set('x-prima-metode', req.method);

  function nextWithNonce(): NextResponse {
    return NextResponse.next({ request: { headers: reqHeaders } });
  }

  // Izinkan static files & Next.js internals
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/favicon') ||
    pathname.startsWith('/api/auth/logout')
  ) {
    return NextResponse.next();
  }

  // Izinkan public routes
  if (PUBLIC_ROUTES.some(r => pathname.startsWith(r))) {
    const res = nextWithNonce();
    res.headers.set('Content-Security-Policy', csp);
    return res;
  }

  // Cek session token dari cookie
  const token = req.cookies.get(COOKIE_NAME)?.value;
  // API tanpa sesi valid → 401 JSON, bukan redirect 302 (fetch klien dapat status jelas).
  const isApi = pathname.startsWith('/api/');
  if (!token) {
    if (isApi) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
    return NextResponse.redirect(new URL('/login', req.url));
  }

  const session = await verifyToken(token);
  if (!session) {
    const response = isApi
      ? NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 })
      : NextResponse.redirect(new URL('/login', req.url));
    response.cookies.delete(COOKIE_NAME);
    return response;
  }

  // Diam lewat 60 menit (sama dengan getSession). Layout dashboard, /menu, dan layar BLUD hanya membaca x-user-* yang dipasang
  // di bawah — tanpa penolakan di sini sesi diam tetap membuka layarnya, dan halaman yang memanggil
  // getSession tidak bisa menghapus cookie-nya sendiri. API sengaja diserahkan ke getSession (semua
  // route memanggilnya): keepalive & status pemeliharaan menjawab 401 dengan `alasan` PEMELIHARAAN,
  // yang tidak bisa diketahui dari sini.
  if (!isApi && session.lastActive && Date.now() - session.lastActive > SESSION_INACTIVE_MS) {
    const response = NextResponse.redirect(new URL('/login?reason=expired', req.url));
    response.cookies.delete(COOKIE_NAME);
    return response;
  }

  // Cek role-based access
  for (const [route, allowedRoles] of Object.entries(ROLE_ROUTES)) {
    if (pathname.startsWith(route)) {
      if (!allowedRoles.includes(session.role)) {
        return NextResponse.redirect(new URL('/menu', req.url));
      }
    }
  }

  // Gerbang passphrase Super Admin. Halaman /admin yang belum terbuka dibiarkan lewat supaya
  // page.tsx menggambar layar gerbang; API panel ditolak 403 ADMIN_TERKUNCI. Cookie buka-kunci
  // ditandatangani & terikat sesi, berlaku 15 menit sejak terakhir dipakai (sliding diperpanjang di sini).
  let tokenUnlockBaru: string | null = null;
  if (session.role === 'SUPER_ADMIN') {
    const halamanAdmin = pathname === '/admin' || pathname.startsWith('/admin/');
    const apiAdmin = pathname.startsWith('/api/admin/');
    if ((halamanAdmin || apiAdmin) && !(apiAdmin && apiAdminBebasKunci(pathname, req.method))) {
      const tokenLama = req.cookies.get(COOKIE_ADMIN_UNLOCK)?.value;
      const isi = tokenLama ? await verifikasiTokenAdminUnlock(tokenLama) : null;
      const sesiCocok = !!isi
        && isi.userId === session.userId
        && isi.sessionId === String(session.sessionId ?? '');
      if (!sesiCocok) {
        if (apiAdmin) {
          return NextResponse.json(
            { ok: false, code: 'ADMIN_TERKUNCI', message: 'Admin Panel terkunci. Masukkan passphrase Super Admin.' },
            { status: 403 },
          );
        }
        // Hanya halaman /admin yang boleh menggambar gerbang sendiri; subpath lain dialihkan ke sana.
        if (pathname !== '/admin') return NextResponse.redirect(new URL('/admin', req.url));
      } else if (!(req.method === 'GET' && ADMIN_API_TANPA_PERPANJANG.has(pathname))) {
        tokenUnlockBaru = await buatTokenAdminUnlock(session.userId, String(session.sessionId ?? ''));
      }
    }
  }

  // V3-1: set identitas terverifikasi di REQUEST header (bukan response) +
  // strip header klien dulu — cegah spoofing x-user-* untuk privilege escalation/IDOR.
  reqHeaders.delete('x-user-id');
  reqHeaders.delete('x-user-role');
  reqHeaders.delete('x-username');
  reqHeaders.set('x-user-id',   String(session.userId));
  reqHeaders.set('x-user-role', session.role);
  reqHeaders.set('x-username',  session.username);

  const response = nextWithNonce();
  response.headers.set('Content-Security-Policy', csp);
  if (tokenUnlockBaru) response.cookies.set(COOKIE_ADMIN_UNLOCK, tokenUnlockBaru, opsiCookieAdminUnlock());
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
