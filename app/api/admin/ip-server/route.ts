// /api/admin/ip-server — catatan IP publik server & tombol Cek IP (SUPER_ADMIN, Admin Panel → IP Server).
// Pemeriksaan memanggil layanan luar DARI SERVER; tiap cek wajib passphrase Super Admin.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSession } from '@/lib/security/auth';
import { checkRateLimit } from '@/lib/security/ratelimit';
import { writeAuditLog } from '@/lib/security/auditlog';
import { verifikasiPassphraseAdmin } from '@/lib/security/admin-passphrase-data';
import { jawabGagalPassphrase } from '@/lib/security/admin-gerbang-http';
import { URL_CEK_IP } from '@/lib/admin/ip-server';
import { ambilIpPublikInternet, bacaIpServer, perbaruiIpServer } from '@/lib/admin/ip-server-data';

export const dynamic = 'force-dynamic';

async function sesiSuperAdmin() {
  const s = await getSession();
  return s?.role === 'SUPER_ADMIN' ? s : null;
}

const tolak = () => NextResponse.json({ ok: false, message: 'Akses ditolak.' }, { status: 403 });

const PostSchema = z.object({
  passphrase: z.string().min(1, 'Passphrase wajib diisi.').max(200, 'Passphrase terlalu panjang.'),
});

export async function GET() {
  if (!(await sesiSuperAdmin())) return tolak();
  try {
    return NextResponse.json({ ok: true, data: { catatan: await bacaIpServer(), sumber: URL_CEK_IP } });
  } catch {
    return NextResponse.json({ ok: false, message: 'Gagal memuat catatan IP server.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const session = await sesiSuperAdmin();
  if (!session) return tolak();
  const rl = await checkRateLimit(`ip-server:${session.userId}`, 10, 60);
  if (!rl.allowed) {
    return NextResponse.json({ ok: false, message: `Tunggu ${rl.resetIn} detik.` }, { status: 429 });
  }
  let raw: unknown;
  try { raw = await req.json(); } catch { raw = null; }
  const p = PostSchema.safeParse(raw);
  if (!p.success) {
    return NextResponse.json({ ok: false, message: p.error.issues[0]?.message ?? 'Isian tidak valid.' }, { status: 400 });
  }

  let v;
  try {
    v = await verifikasiPassphraseAdmin(session.userId, p.data.passphrase);
  } catch {
    return NextResponse.json({ ok: false, message: 'Gagal memeriksa passphrase.' }, { status: 500 });
  }
  const gagal = await jawabGagalPassphrase(req, session, v, 'Cek IP server');
  if (gagal) return gagal;

  let ip: string;
  try {
    ip = await ambilIpPublikInternet();
  } catch (e) {
    return NextResponse.json({
      ok: false,
      message: e instanceof Error ? e.message : 'Gagal menghubungi layanan cek IP.',
    }, { status: 502 });
  }

  try {
    const hasil = await perbaruiIpServer(ip, session.username);
    if (hasil.berubah) {
      await writeAuditLog({
        req, eventType: 'IP_SERVER_BERUBAH', userId: session.userId, username: session.username,
        detail: `IP publik server berubah: ${hasil.sebelumnya ?? '—'} → ${hasil.catatan.ip}`,
      });
    }
    return NextResponse.json({
      ok: true,
      data: { catatan: hasil.catatan, berubah: hasil.berubah, sebelumnya: hasil.sebelumnya },
    });
  } catch {
    return NextResponse.json({ ok: false, message: 'Gagal menyimpan catatan IP server.' }, { status: 500 });
  }
}
