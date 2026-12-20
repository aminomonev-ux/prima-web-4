// /api/admin/ip-blokir — kelola blokir IP (SUPER_ADMIN saja). Lihat: tab Insiden.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSession } from '@/lib/security/auth';
import { checkRateLimit, getClientIp } from '@/lib/security/ratelimit';
import { writeAuditLog } from '@/lib/security/auditlog';
import { kalimatBlokir, BLOKIR_BAWAAN, rapikanIp, BlokirDitolakError } from '@/lib/security/blokir-ip';
import { alasanTidakBolehDiblokir, blokirIp, cabutBlokir, daftarBlokir, bacaAturBlokir } from '@/lib/security/blokir-data';

export const dynamic = 'force-dynamic';

async function sesiSuperAdmin() {
  const s = await getSession();
  return s?.role === 'SUPER_ADMIN' ? s : null;
}

const tolak = () => NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 403 });

const PostSchema = z.object({
  ip: z.string().trim().min(1, 'Alamat IP wajib diisi.').max(45, 'Alamat IP terlalu panjang.'),
  alasan: z.string().trim().min(4, 'Tulis alasan, minimal 4 huruf.').max(255, 'Alasan terlalu panjang.'),
  lamaMenit: z.union([z.number().int().min(1).max(43200), z.null()]).default(60),
});

export async function GET() {
  if (!(await sesiSuperAdmin())) return tolak();
  try {
    return NextResponse.json({ ok: true, data: await daftarBlokir(), bawaan: BLOKIR_BAWAAN, atur: await bacaAturBlokir() });
  } catch (e) {
    const belum = (e as { code?: string })?.code === 'ER_NO_SUCH_TABLE';
    return NextResponse.json({
      ok: false,
      message: belum ? 'Tabel blokir IP belum ada. Jalankan docs/migrations/migration-blokir-ip.sql di server.' : 'Gagal memuat daftar blokir IP.',
    }, { status: belum ? 503 : 500 });
  }
}

export async function POST(req: NextRequest) {
  const session = await sesiSuperAdmin();
  if (!session) return tolak();
  const rl = await checkRateLimit(`ip-blokir:${session.userId}`, 20, 60);
  if (!rl.allowed) return NextResponse.json({ ok: false, message: `Tunggu ${rl.resetIn} detik.` }, { status: 429 });
  let raw: unknown;
  try { raw = await req.json(); } catch { raw = null; }
  const p = PostSchema.safeParse(raw);
  if (!p.success) return NextResponse.json({ ok: false, message: p.error.issues[0]?.message ?? 'Isian tidak valid.' }, { status: 400 });
  const ip = rapikanIp(p.data.ip);
  if (ip === rapikanIp(getClientIp(req))) return NextResponse.json({ ok: false, message: 'Jangan blokir alamat IP Anda sendiri.' }, { status: 400 });
  const tolakIp = await alasanTidakBolehDiblokir(ip);
  if (tolakIp) return NextResponse.json({ ok: false, message: tolakIp }, { status: 400 });
  try {
    const { id } = await blokirIp(ip, {
      alasan: p.data.alasan, sumber: 'MANUAL', lamaMenit: p.data.lamaMenit, oleh: session.username,
    });
    await writeAuditLog({
      req, eventType: 'IP_DIBLOKIR', userId: session.userId, username: session.username,
      detail: kalimatBlokir(ip, p.data.alasan, p.data.lamaMenit),
    });
    return NextResponse.json({ ok: true, id });
  } catch (e) {
    if (e instanceof BlokirDitolakError) return NextResponse.json({ ok: false, message: e.message }, { status: 400 });
    const belum = (e as { code?: string })?.code === 'ER_NO_SUCH_TABLE';
    return NextResponse.json({
      ok: false,
      message: belum ? 'Tabel blokir IP belum ada. Jalankan docs/migrations/migration-blokir-ip.sql di server.' : 'Gagal memblokir IP.',
    }, { status: belum ? 503 : 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const session = await sesiSuperAdmin();
  if (!session) return tolak();
  const rl = await checkRateLimit(`ip-blokir:${session.userId}`, 20, 60);
  if (!rl.allowed) return NextResponse.json({ ok: false, message: `Tunggu ${rl.resetIn} detik.` }, { status: 429 });
  const id = Number(req.nextUrl.searchParams.get('id'));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ ok: false, message: 'id tidak valid.' }, { status: 400 });
  try {
    const ip = await cabutBlokir(id, session.username);
    if (!ip) return NextResponse.json({ ok: false, message: 'Blokir tidak ditemukan atau sudah dicabut.' }, { status: 404 });
    await writeAuditLog({
      req, eventType: 'IP_BLOKIR_DICABUT', userId: session.userId, username: session.username,
      detail: `Blokir IP ${ip} dicabut (blokir #${id})`,
    });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false, message: 'Gagal mencabut blokir.' }, { status: 500 });
  }
}
