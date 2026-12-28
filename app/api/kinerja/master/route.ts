import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/security/auth';
import { getMasterRows, createMasterRow } from '@/lib/data/kinerja';
import { daftarIndikatorRenaksi } from '@/lib/data/kinerja-indikator';
import { idIndikatorTunggal, indikatorSahUntukJalur, indikatorSubKegiatanUntukJalur } from '@/lib/kinerja/indikator-renaksi';
import { jalurAdaDiRenaksiTahun } from '@/lib/data/kinerja-master-ubah';
import { writeAuditLog } from '@/lib/security/auditlog';
import { isKinerjaRole, kinerjaRateLimit, KinerjaQuerySchema, MasterCreateBodySchema } from '@/lib/data/kinerja-schemas';
import { hasAppAccess } from '@/lib/security/guard';
import { kinerjaMati, tolakKecualiEdit, sumberUntukBaca, jawabGalatSumber } from '../_guard';

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  // T1: sakelar maintenance — 503 kalau modul dimatikan admin (SUPER_ADMIN tembus).
  const mati = await kinerjaMati(session.role); if (mati) return mati;
  // C-SEC-1 (Tahap 12): read endpoint juga butuh role guard — sama dengan POST.
  if (!(await hasAppAccess(session.userId, session.role, isKinerjaRole))) return NextResponse.json({ ok: false, message: 'Akses ditolak' }, { status: 403 });

  // C-WORK-1/2 (Tahap 12): validate tahun range + tipe enum via Zod
  const { searchParams } = new URL(req.url);
  const q = KinerjaQuerySchema.safeParse({
    tahun:  searchParams.get('tahun') ?? undefined,
    tipe:   searchParams.get('tipe')  ?? undefined,
    sumber: searchParams.get('sumber') ?? undefined,
  });
  if (!q.success) return NextResponse.json({ ok: false, message: 'Parameter tidak valid: ' + q.error.issues[0].message }, { status: 400 });
  const tahun  = q.data.tahun ?? new Date().getFullYear().toString();
  const tipe   = q.data.tipe ?? 'program';
  const sumber = q.data.sumber ?? null;
  if (sumber) {
    const cek = await sumberUntukBaca(sumber);
    if (cek instanceof NextResponse) return cek;
  }

  const rows = await getMasterRows(tahun, tipe, sumber);
  return NextResponse.json({ ok: true, rows });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  // T1: sakelar maintenance — 503 kalau modul dimatikan admin (SUPER_ADMIN tembus).
  const mati = await kinerjaMati(session.role); if (mati) return mati;
  if (!(await hasAppAccess(session.userId, session.role, isKinerjaRole))) return NextResponse.json({ ok: false, message: 'Akses ditolak' }, { status: 403 });
  const tolakMenu = await tolakKecualiEdit(session, 'master'); if (tolakMenu) return tolakMenu;
  const limited = await kinerjaRateLimit(session.userId, 'save-master', 30); if (limited) return limited;

  // C-SEC-2 (Tahap 12): Zod validation untuk body
  const raw = await req.json().catch(() => null);
  const parsed = MasterCreateBodySchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ ok: false, message: 'Data tidak valid: ' + parsed.error.issues[0].message }, { status: 400 });
  const { tahun, tipe, nama, sumber, program_ref, kegiatan_ref, subkegiatan_ref, asal } = parsed.data;
  let indikatorId = parsed.data.renaksi_indikator_id ?? null;
  if (sumber) {
    const cek = await sumberUntukBaca(sumber);
    if (cek instanceof NextResponse) return cek;
  }

  // Tanda Renaksi hanya untuk jalur yang memang ada di Renaksi tahun itu — klien tidak dipercaya (L68).
  if (asal === 'RENAKSI' && !(await jalurAdaDiRenaksiTahun(tahun, {
    tipe, nama, program_ref: program_ref ?? null, kegiatan_ref: kegiatan_ref ?? null, subkegiatan_ref: null,
  }))) {
    return NextResponse.json({ ok: false, code: 'BUKAN_DARI_RENAKSI', message: `"${nama}" tidak ada di Rencana Aksi ${tahun} — simpan sebagai entri manual.` }, { status: 400 });
  }

  // Penanda indikator hanya untuk uraian_ssk; validasi id + jalur (L68), lalu isi bawaan
  // hanya bila entitas Renaksi di bawah jalurnya punya tepat satu indikator (§10.2).
  if (tipe === 'uraian_ssk') {
    const jalur = {
      program: program_ref ?? null, kegiatan: kegiatan_ref ?? null, subkegiatan: subkegiatan_ref ?? null,
    };
    const daftar = await daftarIndikatorRenaksi(tahun, undefined, jalur);
    if (indikatorId != null) {
      // L68: tanda baru harus indikator sub-kegiatan di jalur ini; cadangan level atas hanya
      // boleh selama sub kegiatan belum punya indikator sama sekali.
      if (!indikatorSahUntukJalur(daftar, jalur, indikatorId)) {
        return NextResponse.json({ ok: false, message: 'Indikator Renaksi tidak sesuai jalur: pilih indikator Sub Kegiatan di bawah sub kegiatan ini (cadangan level atas hanya bila sub kegiatan belum punya indikator).' }, { status: 400 });
      }
    } else if (parsed.data.renaksi_indikator_id === undefined) {
      indikatorId = idIndikatorTunggal(indikatorSubKegiatanUntukJalur(daftar, jalur));
    }
  } else {
    indikatorId = null;
  }

  let id: number | undefined;
  try {
    id = await createMasterRow(tahun, tipe, nama, sumber ?? null, session.userId, program_ref ?? null, kegiatan_ref ?? null, subkegiatan_ref ?? null, asal ?? 'MANUAL', indikatorId);
  } catch (e) {
    const jawab = jawabGalatSumber(e);
    if (jawab) return jawab;
    throw e;
  }

  await writeAuditLog({
    req,
    eventType: 'KINERJA_SAVE_MASTER',
    userId:    session.userId,
    username:  session.username,
    detail:    `Tambah master ${tipe}${sumber ? ` [${sumber}]` : ''}: "${nama}" (tahun ${tahun})${asal === 'RENAKSI' ? ' — dari Rencana Aksi' : ''}${indikatorId != null ? ` — indikator Renaksi #${indikatorId}` : ''}`,
  });

  return NextResponse.json({ ok: true, id });
}
