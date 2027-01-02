import { Ratelimit } from '@upstash/ratelimit';
import { Redis as UpstashRedis } from '@upstash/redis';
import IORedis from 'ioredis';
import { rapikanIp } from './blokir-ip';

// Backend dipilih SEKALI saat start dari env (bukan 2 Redis nyala bareng):
//  · UPSTASH_REDIS_REST_URL terisi → Upstash (cloud) — TIDAK dipakai di edisi intranet
//  · selain itu REDIS_URL terisi   → Redis lokal via ioredis — untuk PM2 mode cluster
//  · dua-duanya kosong             → fallback throttle in-memory per-proses (V5-AUTH-04),
//                                     BUKAN fail-open — throttle minimal tetap berlaku
//
// Yang KETIGA adalah keadaan normal edisi intranet, bukan darurat: PM2 jalan mode
// fork (1 proses), jadi hitungan in-memory sudah akurat. Redis baru perlu kalau
// pindah ke cluster — hitungan per-proses tidak lagi mewakili keseluruhan.
// Keputusan + alasannya: docs/panduan/PANDUAN-instalasi-prima.md §11.3.
//
// Perlu diingat saat membaca warnDegraded() di bawah: dua pengaman terpenting tidak
// lewat sini sama sekali. Kunci akun 5x salah sandi ada di MySQL (users.locked_until)
// dan kuota email dihitung dari tabel email_log — keduanya selamat dari restart
// maupun cluster. Yang hilang saat backend jatuh ke memori cuma rem tambahan
// per-menit, dan hitungannya kembali nol tiap PM2 restart.
export type Backend = 'upstash' | 'local' | 'none';
const backend: Backend =
  process.env.UPSTASH_REDIS_REST_URL ? 'upstash'
  : process.env.REDIS_URL            ? 'local'
  : 'none';

/** Dibaca tab Status Admin (Pusat Kendali S1) — tanpa menyentuh Redis. */
export function backendRateLimit(): Backend { return backend; }

// ── Upstash (cloud) ──────────────────────────────────────────────
let upstash: UpstashRedis | null = null;
const limiters = new Map<string, Ratelimit>();
function getUpstashLimiter(maxRequests: number, windowSeconds: number): Ratelimit {
  if (!upstash) {
    upstash = new UpstashRedis({
      url:   process.env.UPSTASH_REDIS_REST_URL!,
      token: process.env.UPSTASH_REDIS_REST_TOKEN!,
    });
  }
  const key = `${maxRequests}:${windowSeconds}`;
  if (!limiters.has(key)) {
    limiters.set(key, new Ratelimit({
      redis:   upstash,
      limiter: Ratelimit.slidingWindow(maxRequests, `${windowSeconds} s`),
      prefix:  'prima_rl',
    }));
  }
  return limiters.get(key)!;
}

// ── Redis lokal (server kantor) ──────────────────────────────────
// Fixed-window via INCR+EXPIRE (1-2 perintah). Lazy-init: koneksi baru dibuat
// saat panggilan pertama, jadi laptop tanpa REDIS_URL tak pernah konek.
let local: IORedis | null = null;
function getLocal(): IORedis {
  if (!local) {
    local = new IORedis(process.env.REDIS_URL!, {
      maxRetriesPerRequest: 1,
      // enableOfflineQueue: true (default) — request pertama setelah cold-start
      // buffer ~ratusan ms sampai connection ready, alih-alih langsung throw
      // "Stream isn't writeable" yang memaksa fallback in-memory di request perdana.
      // Saat Redis benar-benar down, maxRetriesPerRequest:1 tetap menjamin fail-fast.
      enableOfflineQueue: true,
    });
    local.on('error', () => {}); // swallow — checkRateLimit fail-open menangani down/error
  }
  return local;
}

async function localLimit(key: string, maxRequests: number, windowSeconds: number) {
  const redis  = getLocal();
  const nowSec = Math.floor(Date.now() / 1000);
  const bucket = Math.floor(nowSec / windowSeconds);
  const rkey   = `prima_rl:${key}:${bucket}`;
  const count  = await redis.incr(rkey);
  if (count === 1) await redis.expire(rkey, windowSeconds);
  const resetIn = (bucket + 1) * windowSeconds - nowSec;
  return {
    allowed:   count <= maxRequests,
    remaining: Math.max(0, maxRequests - count),
    resetIn:   Math.max(1, resetIn),
  };
}

// K10-2: fail-open WAJIB bersinyal — saat backend down/quota habis, rate-limit
// diam-diam mati (login throttle, lockout, email cap semua hilang tanpa jejak).
// Pakai console.warn ber-throttle (1×/menit) supaya muncul di log PM2 tanpa spam.
// TIDAK pakai writeAuditLog di sini: auditlog.ts sudah import getClientIp dari
// file ini → circular import. Surfacing via server log sudah cukup untuk ops.
//
// DEGRADED sekarang HANYA untuk backend yang seharusnya jalan lalu gagal (2026-09-16).
// Sebelumnya `backend === 'none'` ikut memakai kalimat ini, padahal kepala berkas di
// atas sudah menyatakannya keadaan NORMAL edisi intranet. Akibatnya bukan sekadar log
// berisik: panduan instalasi §11.3 menyuruh operator memakai `findstr DEGRADED` sebagai alat deteksi
// Redis mati, dan alat itu tidak bisa dipakai kalau kalimatnya sudah menyalak tiap 10
// menit di server yang sehat — keepalive tab staf memanggil checkRateLimit, dan
// throttle 1×/menit di bawah tidak menolongnya sama sekali. Pesan yang menyalak tiap
// hari melatih orang berhenti membacanya, lalu yang sungguhan lewat tanpa dilihat.
// Keadaan "memang sengaja tanpa backend" pindah ke catatSekaliModeMemori().
let _lastRlWarn = 0;
function warnDegraded(reason: string): void {
  const now = Date.now();
  if (now - _lastRlWarn < 60_000) return;
  _lastRlWarn = now;
  console.warn(`[RateLimit] DEGRADED (${reason}) — fallback limiter in-memory per-proses aktif. Cek backend Upstash/Redis.`);
}

// Bukan kegagalan, jadi bukan warn: keterangan SEKALI saja, saat rem pertama dipakai.
// Sengaja tidak di tingkat modul — berkas ini ikut ter-import perkakas & skrip uji yang
// tidak pernah membatasi laju apa pun, dan baris log di sana cuma kebisingan.
let _sudahCatatMemori = false;
function catatSekaliModeMemori(): void {
  if (_sudahCatatMemori) return;
  _sudahCatatMemori = true;
  console.info('[RateLimit] mode memori per-proses (UPSTASH/REDIS_URL kosong). Ini konfigurasi normal edisi intranet: PM2 mode fork, satu proses, jadi hitungannya akurat. Alasan lengkap: docs/panduan/PANDUAN-instalasi-prima.md §11.3.');
}

// V5-AUTH-04: fallback fixed-window IN-MEMORY (per-proses) menggantikan fail-open
// total. Saat backend Redis none/down, throttle tetap berlaku (proteksi minimal)
// alih-alih mengizinkan semua request. Catatan: counter per-proses → di mode PM2
// cluster (N proses) limit efektif ≈ N×max; tetap jauh lebih aman dari fail-open.
const _memBuckets = new Map<string, { count: number; resetAt: number }>();
function memLimit(key: string, maxRequests: number, windowSeconds: number) {
  const now   = Date.now();
  const winMs = windowSeconds * 1000;
  if (_memBuckets.size > 5000) {
    for (const [k, v] of _memBuckets) if (v.resetAt <= now) _memBuckets.delete(k);
  }
  let b = _memBuckets.get(key);
  if (!b || b.resetAt <= now) { b = { count: 0, resetAt: now + winMs }; _memBuckets.set(key, b); }
  b.count++;
  return {
    allowed:   b.count <= maxRequests,
    remaining: Math.max(0, maxRequests - b.count),
    resetIn:   Math.max(1, Math.ceil((b.resetAt - now) / 1000)),
  };
}

export async function checkRateLimit(
  key: string,
  maxRequests: number,
  windowSeconds: number,
): Promise<{ allowed: boolean; remaining: number; resetIn: number }> {
  try {
    if (backend === 'upstash') {
      const { success, remaining, reset } = await getUpstashLimiter(maxRequests, windowSeconds).limit(key);
      return { allowed: success, remaining, resetIn: Math.max(0, Math.ceil((reset - Date.now()) / 1000)) };
    }
    if (backend === 'local') {
      return await localLimit(key, maxRequests, windowSeconds);
    }
    catatSekaliModeMemori();
    return memLimit(key, maxRequests, windowSeconds); // none: fallback in-memory (bukan fail-open)
  } catch (e) {
    warnDegraded(`backend error: ${String(e).slice(0, 120)}`);
    return memLimit(key, maxRequests, windowSeconds); // backend down: fallback in-memory (bukan fail-open)
  }
}

// ── Rate limit berbobot (biaya per permintaan) ───────────────────
// Kuota "unit per menit" batch Buat otomatis: 1 permintaan 100 unit = biaya 100,
// bukan 1 — agar batas unit tidak bisa diakali dengan memecah permintaan.
const _memWeighted = new Map<string, { count: number; resetAt: number }>();
function memLimitWeighted(key: string, cost: number, maxRequests: number, windowSeconds: number) {
  const now = Date.now();
  const winMs = windowSeconds * 1000;
  if (_memWeighted.size > 5000) {
    for (const [k, v] of _memWeighted) if (v.resetAt <= now) _memWeighted.delete(k);
  }
  let b = _memWeighted.get(key);
  if (!b || b.resetAt <= now) { b = { count: 0, resetAt: now + winMs }; _memWeighted.set(key, b); }
  b.count += cost;
  return {
    allowed: b.count <= maxRequests,
    remaining: Math.max(0, maxRequests - b.count),
    resetIn: Math.max(1, Math.ceil((b.resetAt - now) / 1000)),
  };
}

async function localLimitWeighted(key: string, cost: number, maxRequests: number, windowSeconds: number) {
  const redis = getLocal();
  const nowSec = Math.floor(Date.now() / 1000);
  const bucket = Math.floor(nowSec / windowSeconds);
  const rkey = `prima_rl:${key}:${bucket}`;
  const count = await redis.incrby(rkey, cost);
  if (count === cost) await redis.expire(rkey, windowSeconds);
  const resetIn = (bucket + 1) * windowSeconds - nowSec;
  return {
    allowed: count <= maxRequests,
    remaining: Math.max(0, maxRequests - count),
    resetIn: Math.max(1, resetIn),
  };
}

export async function checkRateLimitWeighted(
  key: string,
  cost: number,
  maxRequests: number,
  windowSeconds: number,
): Promise<{ allowed: boolean; remaining: number; resetIn: number }> {
  const biaya = Math.max(1, Math.ceil(cost));
  try {
    if (backend === 'upstash') {
      const { success, remaining, reset } = await getUpstashLimiter(maxRequests, windowSeconds)
        .limit(key, { rate: biaya });
      return { allowed: success, remaining, resetIn: Math.max(0, Math.ceil((reset - Date.now()) / 1000)) };
    }
    if (backend === 'local') {
      return await localLimitWeighted(key, biaya, maxRequests, windowSeconds);
    }
    catatSekaliModeMemori();
    return memLimitWeighted(key, biaya, maxRequests, windowSeconds);
  } catch (e) {
    warnDegraded(`backend error: ${String(e).slice(0, 120)}`);
    return memLimitWeighted(key, biaya, maxRequests, windowSeconds);
  }
}

/**
 * Header IP hanya dipercaya kalau memang ADA proxy yang memasangnya.
 *
 * Alasan aslinya (SEC-W6) menyebut Vercel: di sana `x-real-ip` disetel platform ke
 * IP TCP sumber dan klien tidak bisa menimpanya. PRIMA tidak jalan di Vercel. Ia
 * jalan di PM2 yang mendengarkan `0.0.0.0:3000` langsung di LAN, dan pada
 * pemasangan seperti itu `x-real-ip` cuma sebuah header biasa — siapa pun bisa
 * mengarangnya, dan `proxy.ts` tidak menyaringnya (ia hanya menyaring `x-user-*`
 * dan `x-prima-metode`).
 *
 * Akibatnya BUKAN sekadar catatan audit yang keliru. Setiap rem yang berkunci IP
 * bisa ditembus dengan mengirim nilai acak tiap permintaan, karena embernya ikut
 * berganti: `login-ip:` (rem kasar yang menjaga CPU dari bcrypt cost 12),
 * `upload:`, `admin-create:<user>:<ip>`, `admin-menu-access:<user>:<ip>`. Yang
 * pertama itu yang paling nyata — ia satu-satunya yang menahan banjir bcrypt.
 *
 * Bawaannya `false`, dan itu MEMULIHKAN anggapan yang sudah tertulis di
 * `lib/constants.ts` (`LOGIN_IP_BURST` sengaja dibuat longgar "karena tanpa
 * reverse-proxy `getClientIp` mengembalikan 'unknown' untuk SEMUA orang"). Jadi
 * angkanya memang sudah disetel untuk keadaan ini; yang selama ini tidak benar
 * adalah anggapan bahwa keadaan itu berlaku.
 *
 * Setel `true` HANYA kalau Nginx berdiri di depan dan port 3000 tertutup dari
 * jaringan — dua syarat sekaligus, sebab Nginx yang memasang `X-Real-IP` tidak
 * menolong kalau orang masih bisa melewatinya.
 */
const PERCAYA_HEADER_PROXY = process.env.TRUST_PROXY_HEADERS === 'true';

function percayaProxy(): boolean {
  return process.env.TRUST_PROXY_HEADERS === 'true' || PERCAYA_HEADER_PROXY;
}

/**
 * Alamat IP klien dari header. Cloudflare Tunnel MENIMPA `cf-connecting-ip` dengan IP asli
 * (klien tidak bisa memalsukannya lewat tunnel), jadi ia didahulukan sebelum `x-real-ip`
 * (Nginx) dan X-Forwarded-For paling kanan (entry yang ditambahkan proxy terdekat).
 * Tanpa proxy tepercaya hasilnya selalu 'unknown' — header IP bisa dikarang klien LAN.
 * Hasil dirapikan lewat `rapikanIp` supaya `::ffff:1.2.3.4` dan `1.2.3.4` jadi satu bentuk.
 */
export function getClientIpFromHeaders(headers: Headers): string {
  if (!percayaProxy()) return 'unknown';
  const ambil = (nama: string) => {
    const v = headers.get(nama);
    const s = v ? v.split(',')[0].trim() : '';
    return s && s.length <= 45 ? s : '';
  };
  const cf = ambil('cf-connecting-ip');
  if (cf) return rapikanIp(cf);
  const realIp = ambil('x-real-ip');
  if (realIp) return rapikanIp(realIp);
  const xff = headers.get('x-forwarded-for');
  if (xff) {
    const parts = xff.split(',').map(s => s.trim()).filter(Boolean);
    if (parts.length) return rapikanIp(parts[parts.length - 1]); // rightmost = trusted-by-proxy
  }
  return 'unknown';
}

// Tidak pakai `request.ip` karena dihapus di Next.js 15+.
export function getClientIp(req: Request): string {
  return getClientIpFromHeaders(req.headers as Headers);
}
