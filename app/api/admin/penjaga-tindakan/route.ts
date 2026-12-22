// /api/admin/penjaga-tindakan — daftar tindakan Penjaga Responsif + pengaturan + pencabutan (SUPER_ADMIN saja).
// GET = daftar tindakan (rencana/aktif/selesai/dicabut) + pengaturan tindakan.
// PUT = ubah pengaturan tindakan; pelonggaran dicatat PENJAGA_ATURAN_UBAH dengan penanda yang dibaca A8.
// DELETE ?id= = cabut satu tindakan (blokir IP dicabut, kunci akun dibuka), audit PENJAGA_TINDAKAN_DICABUT.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSession } from '@/lib/security/auth';
import { checkRateLimit } from '@/lib/security/ratelimit';
import { writeAuditLog } from '@/lib/security/auditlog';
import {
  PENJAGA_TINDAKAN_BAWAAN, PenjagaTindakanAturSchema, bedaTindakan, detailTindakanUbah, longgarTindakan,
} from '@/lib/admin/penjaga-respons-aturan';
import {
  TindakanTidakBisaDicabutError, bacaAturTindakanDb, cabutTindakan, daftarTindakan, ubahAturTindakan,
} from '@/lib/admin/penjaga-respons-data';

export const dynamic = 'force-dynamic';

async function sesiSuperAdmin() {
  const s = await getSession();
  return s?.role === 'SUPER_ADMIN' ? s : null;
}

const tolak = () => NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 403 });
const galat = (where: string, e: unknown) => {
  console.error(`[penjaga-tindakan ${where}]`, e);
  const belum = (e as { code?: string })?.code === 'ER_NO_SUCH_TABLE';
  return NextResponse.json({
    ok: false,
    message: belum ? 'Tabel tindakan Penjaga belum ada. Jalankan docs/migrations/migration-penjaga-tindakan.sql di server.' : 'Terjadi kesalahan server.',
  }, { status: belum ? 503 : 500 });
};

export async function GET() {
  if (!(await sesiSuperAdmin())) return tolak();
  try {
    const [data, atur] = await Promise.all([daftarTindakan(), bacaAturTindakanDb()]);
    return NextResponse.json({
      ok: true, data, atur,
      bawaan: JSON.stringify(atur) === JSON.stringify(PENJAGA_TINDAKAN_BAWAAN),
    });
  } catch (e) { return galat('GET', e); }
}

export async function PUT(req: NextRequest) {
  const session = await sesiSuperAdmin();
  if (!session) return tolak();
  const rl = await checkRateLimit(`penjaga-tindakan-atur:${session.userId}`, 10, 60);
  if (!rl.allowed) return NextResponse.json({ ok: false, message: `Tunggu ${rl.resetIn} detik.` }, { status: 429 });
  let raw: unknown;
  try { raw = await req.json(); } catch { raw = null; }
  const p = z.object({ tindakan: PenjagaTindakanAturSchema }).safeParse(raw);
  if (!p.success) return NextResponse.json({ ok: false, message: p.error.issues[0]?.message ?? 'Isian tidak valid.' }, { status: 400 });
  try {
    const { lama, baru } = await ubahAturTindakan(() => p.data.tindakan);
    const beda = bedaTindakan(lama, baru);
    if (beda.length) {
      await writeAuditLog({
        req, eventType: 'PENJAGA_ATURAN_UBAH', userId: session.userId, username: session.username,
        detail: detailTindakanUbah(beda, longgarTindakan(lama, baru)),
      });
    }
    return NextResponse.json({
      ok: true, atur: baru,
      bawaan: JSON.stringify(baru) === JSON.stringify(PENJAGA_TINDAKAN_BAWAAN),
      berubah: beda.length,
    });
  } catch (e) { return galat('PUT', e); }
}

export async function DELETE(req: NextRequest) {
  const session = await sesiSuperAdmin();
  if (!session) return tolak();
  const rl = await checkRateLimit(`penjaga-tindakan-atur:${session.userId}`, 20, 60);
  if (!rl.allowed) return NextResponse.json({ ok: false, message: `Tunggu ${rl.resetIn} detik.` }, { status: 429 });
  const id = Number(req.nextUrl.searchParams.get('id'));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ ok: false, message: 'id tidak valid.' }, { status: 400 });
  try {
    const h = await cabutTindakan(id, session.username);
    if (!h) return NextResponse.json({ ok: false, message: 'Tindakan tidak ditemukan.' }, { status: 404 });
    await writeAuditLog({
      req, eventType: 'PENJAGA_TINDAKAN_DICABUT', userId: session.userId, username: session.username,
      detail: `Cabut tindakan #${h.id} ${h.jenis} ${h.sasaran} (Penjaga Responsif)`,
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof TindakanTidakBisaDicabutError) return NextResponse.json({ ok: false, message: e.message }, { status: 409 });
    return galat('DELETE', e);
  }
}
