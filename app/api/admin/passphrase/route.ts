// POST /api/admin/passphrase — buat passphrase Super Admin pertama kali, atau ganti yang sudah ada.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSession } from '@/lib/security/auth';
import { checkRateLimit } from '@/lib/security/ratelimit';
import { writeAuditLog } from '@/lib/security/auditlog';
import {
  buatPassphraseAdmin, gantiPassphraseAdmin, verifikasiPassphraseAdmin,
} from '@/lib/security/admin-passphrase-data';
import { jawabGagalPassphrase } from '@/lib/security/admin-gerbang-http';
import {
  COOKIE_ADMIN_UNLOCK, buatTokenAdminUnlock, opsiCookieAdminUnlock,
} from '@/lib/security/admin-unlock-token';

export const dynamic = 'force-dynamic';

const BodySchema = z.object({
  mode: z.enum(['buat', 'ganti']),
  baru: z.string().min(1, 'Passphrase baru wajib diisi.').max(200, 'Passphrase terlalu panjang.'),
  lama: z.string().max(200, 'Passphrase lama terlalu panjang.').optional(),
});

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session || session.role !== 'SUPER_ADMIN') {
    return NextResponse.json({ ok: false, message: 'Akses ditolak.' }, { status: 403 });
  }
  const rl = await checkRateLimit(`passphrase-admin:${session.userId}`, 10, 60);
  if (!rl.allowed) {
    return NextResponse.json({ ok: false, message: `Tunggu ${rl.resetIn} detik.` }, { status: 429 });
  }
  let raw: unknown;
  try { raw = await req.json(); } catch { raw = null; }
  const p = BodySchema.safeParse(raw);
  if (!p.success) {
    return NextResponse.json({ ok: false, message: p.error.issues[0]?.message ?? 'Isian tidak valid.' }, { status: 400 });
  }

  try {
    if (p.data.mode === 'buat') {
      const r = await buatPassphraseAdmin(session.userId, p.data.baru);
      if (!r.ok) {
        if (r.alasan === 'LEMAH') return NextResponse.json({ ok: false, message: r.pesan }, { status: 400 });
        if (r.alasan === 'SUDAH_ADA') return NextResponse.json({ ok: false, message: 'Passphrase Super Admin sudah ada. Masuk dengan passphrase itu dulu.' }, { status: 409 });
        return NextResponse.json({ ok: false, message: 'Tabel passphrase belum ada. Jalankan docs/migrations/migration-admin-passphrase.sql di server.' }, { status: 503 });
      }
      await writeAuditLog({
        req, eventType: 'ADMIN_PASSPHRASE_SET', userId: session.userId, username: session.username,
        detail: 'Passphrase Super Admin dibuat',
      });
    } else {
      if (!p.data.lama) {
        return NextResponse.json({ ok: false, message: 'Passphrase lama wajib diisi.' }, { status: 400 });
      }
      const v = await verifikasiPassphraseAdmin(session.userId, p.data.lama);
      const gagal = await jawabGagalPassphrase(req, session, v, 'Ganti passphrase Super Admin');
      if (gagal) return gagal;
      const r = await gantiPassphraseAdmin(session.userId, p.data.baru);
      if (!r.ok) {
        if (r.alasan === 'LEMAH') return NextResponse.json({ ok: false, message: r.pesan }, { status: 400 });
        if (r.alasan === 'BELUM_DIATUR') return NextResponse.json({ ok: false, message: 'Passphrase Super Admin belum dibuat.' }, { status: 400 });
        return NextResponse.json({ ok: false, message: 'Tabel passphrase belum ada. Jalankan docs/migrations/migration-admin-passphrase.sql di server.' }, { status: 503 });
      }
      await writeAuditLog({
        req, eventType: 'ADMIN_PASSPHRASE_SET', userId: session.userId, username: session.username,
        detail: 'Passphrase Super Admin diganti',
      });
    }
  } catch {
    return NextResponse.json({ ok: false, message: 'Gagal menyimpan passphrase.' }, { status: 500 });
  }

  const token = await buatTokenAdminUnlock(session.userId, String(session.sessionId ?? ''));
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE_ADMIN_UNLOCK, token, opsiCookieAdminUnlock());
  return res;
}
