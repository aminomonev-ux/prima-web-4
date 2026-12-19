// Cloudflare Turnstile — verifikasi token di server (siteverify).
// Edisi publik (prima-web-4): CAPTCHA AKTIF. Gagal-tertutup: token kosong,
// TURNSTILE_SECRET_KEY kosong, atau Cloudflare tak bisa dihubungi = tolak.
// TURNSTILE_FAILOPEN="true" hanya untuk pengembangan tanpa internet.

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/api/siteverify';
const TIMEOUT_MS = 8000;

function failOpen(): boolean {
  return process.env.TURNSTILE_FAILOPEN === 'true';
}

export async function verifyTurnstile(token: string): Promise<{ ok: boolean; score: number }> {
  if (!token) return { ok: false, score: 0 };

  const secret = process.env.TURNSTILE_SECRET_KEY ?? '';
  if (!secret) {
    console.error('[Turnstile] TURNSTILE_SECRET_KEY kosong — token ditolak.');
    return { ok: failOpen(), score: 0 };
  }

  try {
    const res = await fetch(VERIFY_URL, {
      method: 'POST',
      body: new URLSearchParams({ secret, response: token }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
    if (!res.ok) {
      console.error(`[Turnstile] siteverify HTTP ${res.status}`);
      return { ok: failOpen(), score: 0 };
    }
    const data = (await res.json()) as { success?: boolean; score?: number; 'error-codes'?: string[] };
    if (data.success) {
      return { ok: true, score: typeof data.score === 'number' ? data.score : 1 };
    }
    console.warn('[Turnstile] token ditolak:', data['error-codes']?.join(',') ?? 'tanpa kode');
    return { ok: false, score: 0 };
  } catch (err) {
    console.error('[Turnstile] gagal menghubungi Cloudflare:', err instanceof Error ? err.message : err);
    return { ok: failOpen(), score: 0 };
  }
}
