import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/security/auth';
import { safeInt } from '@/lib/data/db';
import { deleteMasterRow, KinerjaMasterTidakAdaError, KinerjaMasterPunyaAnakError } from '@/lib/data/kinerja';
import {
  ubahMasterMenjalar, KinerjaMasterTolakError, KinerjaMasterPerluGabungError,
} from '@/lib/data/kinerja-master-ubah';
import { writeAuditLog } from '@/lib/security/auditlog';
import { isKinerjaRole, kinerjaRateLimit, MasterUpdateBodySchema, bolehHapusMaster } from '@/lib/data/kinerja-schemas';
import { hasAppAccess } from '@/lib/security/guard';
import { kinerjaMati, tolakKecualiEdit, jawabGalatSumber } from '../../_guard';

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  // T1: sakelar maintenance — 503 kalau modul dimatikan admin (SUPER_ADMIN tembus).
  const mati = await kinerjaMati(session.role); if (mati) return mati;
  if (!(await hasAppAccess(session.userId, session.role, isKinerjaRole))) return NextResponse.json({ ok: false, message: 'Akses ditolak' }, { status: 403 });
  const tolakMenu = await tolakKecualiEdit(session, 'master'); if (tolakMenu) return tolakMenu;
  const limited = await kinerjaRateLimit(session.userId, 'update-master', 30); if (limited) return limited;

  // C-BUG-2 (Tahap 12): safeInt guard untuk NaN. /api/.../abc → 400, bukan silent fail.
  const { id: idRaw } = await params;
  const id = safeInt(idRaw, 0);
  if (id <= 0) return NextResponse.json({ ok: false, message: 'ID master tidak valid' }, { status: 400 });

  // C-SEC-2 (Tahap 12): Zod validation untuk body
  const raw = await req.json().catch(() => null);
  const parsed = MasterUpdateBodySchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ ok: false, message: 'Data tidak valid: ' + parsed.error.issues[0].message }, { status: 400 });
  const { dry, gabung, ...masukan } = parsed.data;

  let hasil;
  try {
    hasil = await ubahMasterMenjalar(id, masukan, { userId: session.userId, dry, gabung });
  } catch (e) {
    // T12: id yang tidak ada dulu tetap dijawab ok:true — pemanggil tidak pernah
    // tahu perubahannya tidak mendarat di baris mana pun.
    if (e instanceof KinerjaMasterTidakAdaError) {
      return NextResponse.json({ ok: false, message: e.message }, { status: 404 });
    }
    if (e instanceof KinerjaMasterTolakError) {
      return NextResponse.json({ ok: false, code: 'MASTER_DITOLAK', message: e.message }, { status: 400 });
    }
    if (e instanceof KinerjaMasterPerluGabungError) {
      return NextResponse.json({ ok: false, code: 'PERLU_GABUNG', message: e.message, tujuan: e.tujuan }, { status: 409 });
    }
    const jawab = jawabGalatSumber(e);
    if (jawab) return jawab;
    throw e;
  }

  if (!dry && hasil.berubah) {
    const induk = (j: (string | null)[]) => (j.length ? ` [${j.map(v => v ?? '-').join(' › ')}]` : '');
    const d = hasil.data;
    await writeAuditLog({
      req,
      eventType: 'KINERJA_SAVE_MASTER',
      userId:    session.userId,
      username:  session.username,
      // Nama & induk LAMA ikut dicatat — "id=42 jadi X" tidak memberi tahu X tadinya apa.
      detail:    `${hasil.gabung_ke ? 'Gabung' : 'Ubah'} master ${hasil.tipe} id=${id}: `
        + `"${hasil.nama_lama}"${induk(hasil.induk_lama)} -> "${hasil.nama_baru}"${induk(hasil.induk_baru)}`
        + (hasil.anak ? `; ${hasil.anak} entri di bawahnya ikut` : '')
        + (hasil.dihapus ? `; ${hasil.dihapus} entri kembar dihapus` : '')
        + `; ikut berganti nama: rekening ${d.rekening}, RKO ${d.rko.reduce((n, v) => n + v.baris, 0)}`
        + ` (${d.rko.map(v => `${v.sumber} ${v.versi_tipe}-${v.versi_seq}`).join(', ') || '-'}), realisasi ${d.realisasi}`
        + (hasil.indikator_dari !== hasil.indikator_ke
          ? `; indikator Renaksi: ${hasil.indikator_dari ?? '-'} -> ${hasil.indikator_ke ?? '-'}${hasil.indikator_dibersihkan ? ' (dikosongkan: tujuan tidak cocok)' : ''}`
          : ''),
    });
  }

  return NextResponse.json({ ok: true, ...hasil });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  // T1: sakelar maintenance — 503 kalau modul dimatikan admin (SUPER_ADMIN tembus).
  const mati = await kinerjaMati(session.role); if (mati) return mati;
  if (!bolehHapusMaster(session.role)) {
    return NextResponse.json({ ok: false, message: 'Hanya SUPER_ADMIN/ADMIN yang dapat menghapus master' }, { status: 403 });
  }
  const tolakMenu = await tolakKecualiEdit(session, 'master'); if (tolakMenu) return tolakMenu;
  const limited = await kinerjaRateLimit(session.userId, 'delete-master', 10); if (limited) return limited;

  // C-BUG-2 (Tahap 12): safeInt guard
  const { id: idRaw } = await params;
  const id = safeInt(idRaw, 0);
  if (id <= 0) return NextResponse.json({ ok: false, message: 'ID master tidak valid' }, { status: 400 });

  let dihapus;
  try {
    dihapus = await deleteMasterRow(id);
  } catch (e) {
    if (e instanceof KinerjaMasterTidakAdaError) {
      return NextResponse.json({ ok: false, message: e.message }, { status: 404 });
    }
    // T12: pesannya menyebut berapa baris yang masih menggantung — diteruskan apa
    // adanya supaya pengguna tahu harus menghapus apa dulu.
    if (e instanceof KinerjaMasterPunyaAnakError) {
      return NextResponse.json({ ok: false, message: e.message }, { status: 400 });
    }
    throw e;
  }

  await writeAuditLog({
    req,
    eventType: 'KINERJA_DELETE_MASTER',
    userId:    session.userId,
    username:  session.username,
    // T12: nama ikut dicatat. Barisnya sudah lenyap saat log ini dibaca ulang —
    // "id=42" saja tidak bisa dipulihkan jadi informasi oleh siapa pun.
    detail:    `Hapus master ${dihapus.tipe} ${dihapus.tahun} id=${id}: "${dihapus.nama}"`,
  });

  return NextResponse.json({ ok: true });
}
