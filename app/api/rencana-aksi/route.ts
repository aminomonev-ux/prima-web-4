import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { writeAuditLog } from '@/lib/security/auditlog';
import { pemakaiNamaRenaksi, pemakaiIdRenaksi } from '@/lib/data/renaksi-pemakai';
import { notifGantiNamaRenaksi, notifHapusRenaksi } from '@/lib/data/renaksi-notif';
import { jumlahPenandaUntukIndikator } from '@/lib/data/kinerja-indikator';
import { sql } from '@/lib/data/db';
import { jenisPerubahan } from '@/lib/renaksi/pemakai';
import type { GantiNama } from '@/lib/renaksi/ganti-nama';
import { RaMasihPunyaRabError } from '@/lib/data/renaksi-rab-kait';
import { PjTidakDikenalError, lengkapiPjEfektif } from '@/lib/data/renaksi-pj';
import {
  ListQuerySchema,
  UpsertRencanaAksiSchema,
  UpdateQuarterSchema,
  UpdateBulanRealisasiSchema,
  BulanBulkSchema,
  UpdateTargetsSchema,
  UpdateJenisSchema,
  ResetRealisasiSchema,
  rencanaAksiRateLimit,
} from '@/lib/data/rencana-aksi-schemas';
import {
  listRencanaAksi,
  upsertRencanaAksi,
  deleteRencanaAksi,
  updateQuarter,
  updateBulanRealisasi,
  updateBulanRealisasiBulk,
  updateTargets,
  updateJenis,
  resetRealisasi,
  getRencanaAksiById,
  RaVersionConflictError,
  RaMonthlyManagedError,
  RaPeriodLockedError,
  RaPunyaAnakError,
  RaIndukIndikatorError,
  RaTautanAnakError,
} from '@/lib/data/rencana-aksi';
import { RaPaguError } from '@/lib/data/renaksi-pagu';
import { PaguRenaksiTerlampauiError, detailPaguDitembus, jawabPaguTerlampaui } from '@/lib/data/pagu-renaksi-rko';
import { PANJANG_ALASAN_PAGU, type PelanggaranPagu } from '@/lib/kinerja/pagu-renaksi';
import { guard, tolakKecualiEdit } from './_guard';
import type { MenuRenaksi } from '@/lib/renaksi/peran';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const g = await guard();
  if (!g.ok) return g.res;

  const u = new URL(req.url);
  const parsed = ListQuerySchema.safeParse({
    tahun: u.searchParams.get('tahun'),
    level: u.searchParams.get('level'),
  });
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: 'Query tidak valid' }, { status: 400 });
  }

  try {
    const data = await lengkapiPjEfektif(await listRencanaAksi(parsed.data.tahun, parsed.data.level), parsed.data.tahun);
    return NextResponse.json({ ok: true, data });
  } catch (e) {
    console.error('[RA GET]', e);
    return NextResponse.json({ ok: false, error: 'Server error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const g = await guard();
  if (!g.ok) return g.res;
  const tolakMenu = await tolakKecualiEdit(g.session, 'data-entry'); if (tolakMenu) return tolakMenu;

  const limited = await rencanaAksiRateLimit(g.session.userId, 'upsert', 30);
  if (limited) return limited;

  const raw = await req.json().catch(() => null);
  const parsed = UpsertRencanaAksiSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: 'Data tidak valid: ' + parsed.error.issues[0].message },
      { status: 400 },
    );
  }

  try {
    const info: { gantiNama: GantiNama | null; paguDitembus?: PelanggaranPagu[] } = { gantiNama: null };
    const id = await upsertRencanaAksi(parsed.data, g.session.userId, info);
    await writeAuditLog({
      req,
      eventType: 'RA_UPSERT',
      userId: g.session.userId,
      username: g.session.username,
      detail: `Rencana Aksi ${parsed.data.tahun}/${parsed.data.level}: ${parsed.data.indikator}`,
    });
    if (info.paguDitembus?.length) {
      await writeAuditLog({
        req, eventType: 'PAGU_RENAKSI_DITEMBUS', userId: g.session.userId, username: g.session.username,
        detail: `Simpan Rencana Aksi ${parsed.data.tahun} "${parsed.data.indikator}": ${detailPaguDitembus(info.paguDitembus, parsed.data.alasan_pagu_renaksi)}`,
      });
    }
    // Tahap F/H renaksi-terhubung: sesudah ganti nama / pindah induk, sebut modul yang masih
    // memegang yang lama. Hanya keterangan — gagal membacanya tidak menggagalkan simpanan.
    const dipakai = info.gantiNama
      ? await pemakaiNamaRenaksi(parsed.data.tahun, info.gantiNama).catch(() => [])
      : [];
    const perubahan = info.gantiNama ? jenisPerubahan(info.gantiNama) : null;
    if (info.gantiNama) await notifGantiNamaRenaksi(Number(parsed.data.tahun), [info.gantiNama], g.session.username);
    return NextResponse.json({ ok: true, id, dipakai, perubahan });
  } catch (e) {
    if (e instanceof RaVersionConflictError) {
      return NextResponse.json({ ok: false, error: e.message, code: 'VERSION_CONFLICT' }, { status: 409 });
    }
    // T2: simpan form bisa tertolak kunci periode sekarang — hanya kalau `jenis`
    // berubah, karena itu yang menghitung ulang realisasi. Tanpa cabang ini
    // pesannya jatuh jadi "Server error" 500 dan pengguna tak tahu harus apa.
    if (e instanceof RaPeriodLockedError) {
      return NextResponse.json({ ok: false, error: e.message, code: 'PERIOD_LOCKED' }, { status: 400 });
    }
    // Tautan indikator induk yang tidak sah ditolak dengan pesan yang menyebut sebabnya —
    // 500 akan membuat orang mengira fiturnya rusak, padahal pilihannya yang salah.
    if (e instanceof RaIndukIndikatorError) {
      return NextResponse.json({ ok: false, error: e.message, code: 'INDUK_INDIKATOR_TIDAK_SAH' }, { status: 400 });
    }
    if (e instanceof PjTidakDikenalError) {
      return NextResponse.json({ ok: false, error: e.message, code: 'PJ_TIDAK_DIKENAL' }, { status: 400 });
    }
    // Pagu Murni yang dibekukan babak Perubahan = 409 (keadaan tahunnya), sisanya isian yang salah.
    if (e instanceof RaPaguError) {
      return NextResponse.json({ ok: false, error: e.message, code: e.kode }, { status: e.kode === 'PAGU_TIDAK_SAH' ? 400 : 409 });
    }
    if (e instanceof PaguRenaksiTerlampauiError) return jawabPaguTerlampaui(e, 'error');
    console.error('[RA POST]', e);
    return NextResponse.json({ ok: false, error: 'Server error' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const g = await guard();
  if (!g.ok) return g.res;
  const tolakMenu = await tolakKecualiEdit(g.session, 'data-entry'); if (tolakMenu) return tolakMenu;

  const limited = await rencanaAksiRateLimit(g.session.userId, 'delete', 30);
  if (limited) return limited;

  const u = new URL(req.url);
  const id = Number(u.searchParams.get('id'));
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ ok: false, error: 'id tidak valid' }, { status: 400 });
  }

  try {
    const row = await getRencanaAksiById(id);
    if (!row) return NextResponse.json({ ok: false, error: 'Tidak ditemukan' }, { status: 404 });
    // "Lepas tautan & hapus" (§5 tautan-lanjutan): penanda saja, bukan isian.
    const lepasTautan = u.searchParams.get('lepas_tautan') === '1';
    // Alasan meneruskan (Tahap D) lewat BADAN, bukan alamat — alamat masuk log Nginx/PM2.
    const badan = await req.json().catch(() => null) as { alasan_pagu_renaksi?: unknown } | null;
    const alasanPagu = typeof badan?.alasan_pagu_renaksi === 'string' ? badan.alasan_pagu_renaksi.trim().slice(0, PANJANG_ALASAN_PAGU) : null;
    const { lepas, paguDitembus } = await deleteRencanaAksi(row, { lepasTautan, alasanPagu });
    // Penanda indikator di E-Anggaran tidak ikut terhapus (soft-FK): laporkan baris yang
    // kehilangan tujuan agar bisa dipilih ulang di tab Master/Rekening.
    const penandaYatim = await jumlahPenandaUntukIndikator(sql, id);
    const dipakaiId = await pemakaiIdRenaksi(Number(row.tahun), [id]).catch(() => null);
    await writeAuditLog({
      req,
      eventType: 'RA_DELETE',
      userId: g.session.userId,
      username: g.session.username,
      detail: `Hapus indikator ${row.tahun}/${row.level}: ${row.indikator}`
        + (lepas ? ` — melepas tautan indikator induk ${lepas} baris` : '')
        + (penandaYatim > 0 ? ` — ${penandaYatim} baris Master E-Anggaran kehilangan tujuan penanda indikator` : ''),
    });
    if (paguDitembus.length) {
      await writeAuditLog({
        req, eventType: 'PAGU_RENAKSI_DITEMBUS', userId: g.session.userId, username: g.session.username,
        detail: `Hapus indikator Rencana Aksi ${row.tahun} "${row.indikator}": ${detailPaguDitembus(paguDitembus, alasanPagu)}`,
      });
    }
    await notifHapusRenaksi(Number(row.tahun), [id], g.session.username);
    return NextResponse.json({ ok: true, lepas, dipakaiId });
  } catch (e) {
    if (e instanceof PaguRenaksiTerlampauiError) return jawabPaguTerlampaui(e, 'error');
    if (e instanceof RaPeriodLockedError) {
      return NextResponse.json({ ok: false, error: e.message, code: 'PERIOD_LOCKED' }, { status: 400 });
    }
    // T7: penolakan karena masih punya anak — pesannya menyebut jumlahnya, jadi
    // diteruskan apa adanya, bukan diringkas jadi "Server error".
    if (e instanceof RaPunyaAnakError) {
      return NextResponse.json({ ok: false, error: e.message, code: 'MASIH_PUNYA_ANAK' }, { status: 400 });
    }
    if (e instanceof RaMasihPunyaRabError) {
      return NextResponse.json({ ok: false, error: e.message, code: 'MASIH_PUNYA_RAB', jumlah: e.jumlah }, { status: 400 });
    }
    // Induk indikator yang masih ditunjuk baris lain: jumlah + daftar penunjuknya ikut, supaya
    // layar bisa menyebutnya dan menawarkan "Lepas tautan & hapus".
    if (e instanceof RaTautanAnakError) {
      return NextResponse.json(
        { ok: false, error: e.message, code: 'MASIH_DITUNJUK', jumlah: e.jumlah, penunjuk: e.penunjuk },
        { status: 400 },
      );
    }
    console.error('[RA DELETE]', e);
    return NextResponse.json({ ok: false, error: 'Server error' }, { status: 500 });
  }
}

const PatchBodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('quarter'), payload: UpdateQuarterSchema }),
  z.object({ action: z.literal('bulan-realisasi'), payload: UpdateBulanRealisasiSchema }),
  z.object({ action: z.literal('bulan-bulk'), payload: BulanBulkSchema }),
  z.object({ action: z.literal('targets'), payload: UpdateTargetsSchema }),
  z.object({ action: z.literal('jenis'), payload: UpdateJenisSchema }),
  z.object({ action: z.literal('reset-realisasi'), payload: ResetRealisasiSchema }),
]);

const MENU_AKSI_PATCH: Record<z.infer<typeof PatchBodySchema>['action'], MenuRenaksi> = {
  quarter: 'realisasi', 'bulan-realisasi': 'realisasi', 'bulan-bulk': 'realisasi', 'reset-realisasi': 'realisasi',
  targets: 'data-entry', jenis: 'data-entry',
};

export async function PATCH(req: NextRequest) {
  const g = await guard();
  if (!g.ok) return g.res;

  const raw = await req.json().catch(() => null);
  const parsed = PatchBodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: 'Data tidak valid: ' + parsed.error.issues[0].message },
      { status: 400 },
    );
  }

  const action = parsed.data.action;

  // T3: sekelas Duplikasi Tahun & Kunci Periode — menolkan TW I-IV sekaligus
  // menghapus 12 nilai bulanan, permanen, tanpa riwayat versi di Renaksi. Dulu
  // satu-satunya tombol destruktif modul ini yang terbuka untuk semua pemegang
  // app_access; bukan keputusan, cuma tidak pernah dipagari. Layar ikut
  // menyembunyikan tombolnya, tapi pagar yang berlaku adalah yang di sini.
  if (action === 'reset-realisasi'
      && g.session.role !== 'ADMIN' && g.session.role !== 'SUPER_ADMIN') {
    return NextResponse.json(
      { ok: false, error: 'Reset realisasi khusus Admin' },
      { status: 403 },
    );
  }
  // Menunya mengikuti `action`, jadi baru bisa dinilai sesudah badan dibaca. Menu = layar tempat tombolnya
  // berada (§13.2): TW/bulanan/Matriks/Reset di layar Indikator = Realisasi; targets/jenis = definisi = Data Entry.
  const tolakMenu = await tolakKecualiEdit(g.session, MENU_AKSI_PATCH[action]); if (tolakMenu) return tolakMenu;

  const limited = await rencanaAksiRateLimit(
    g.session.userId,
    action,
    action === 'reset-realisasi' || action === 'bulan-bulk' ? 10 : 30,
  );
  if (limited) return limited;

  try {
    if (action === 'quarter') {
      const p = parsed.data.payload;
      await updateQuarter(p.id, p.quarter as 1 | 2 | 3 | 4, p.target, p.realisasi, g.session.userId, p.expected_version);
      await writeAuditLog({
        req, eventType: 'RA_UPDATE_QUARTER',
        userId: g.session.userId, username: g.session.username,
        detail: `id=${p.id} TW${p.quarter}: target=${p.target} realisasi=${p.realisasi ?? 'kosong'}`,
      });
    } else if (action === 'bulan-realisasi') {
      const p = parsed.data.payload;
      await updateBulanRealisasi(p.id, p.bulan_realisasi, g.session.userId, p.expected_version);
      await writeAuditLog({
        req, eventType: 'RA_UPDATE_BULAN_REALISASI',
        userId: g.session.userId, username: g.session.username,
        detail: `id=${p.id} realisasi bulanan=[${p.bulan_realisasi.join(',')}]`,
      });
    } else if (action === 'bulan-bulk') {
      const p = parsed.data.payload;
      const result = await updateBulanRealisasiBulk(p.items, g.session.userId);
      await writeAuditLog({
        req, eventType: 'RA_UPDATE_BULAN_REALISASI',
        userId: g.session.userId, username: g.session.username,
        detail: `Matriks bulanan: ${result.saved}/${p.items.length} baris tersimpan${result.failed.length ? ` · gagal id=[${result.failed.slice(0, 10).map(f => f.id).join(',')}${result.failed.length > 10 ? ',…' : ''}]` : ''}`,
      });
      return NextResponse.json({ ok: true, ...result });
    } else if (action === 'targets') {
      const p = parsed.data.payload;
      await updateTargets(p.id, p.target_rpjmd, p.target_tahunan, g.session.userId, p.expected_version);
      await writeAuditLog({
        req, eventType: 'RA_UPDATE_TARGETS',
        userId: g.session.userId, username: g.session.username,
        detail: `id=${p.id} rpjmd=${p.target_rpjmd} tahunan=${p.target_tahunan}`,
      });
    } else if (action === 'jenis') {
      const p = parsed.data.payload;
      await updateJenis(p.id, p.jenis, g.session.userId, p.expected_version);
      await writeAuditLog({
        req, eventType: 'RA_UPDATE_JENIS',
        userId: g.session.userId, username: g.session.username,
        detail: `id=${p.id} jenis=${p.jenis}`,
      });
    } else {
      const p = parsed.data.payload;
      const row = await getRencanaAksiById(p.id);
      if (!row) return NextResponse.json({ ok: false, error: 'Tidak ditemukan' }, { status: 404 });
      await resetRealisasi(p.id, g.session.userId);
      await writeAuditLog({
        req, eventType: 'RA_RESET_REALISASI',
        userId: g.session.userId, username: g.session.username,
        detail: `Reset realisasi id=${p.id} (${row.indikator})`,
      });
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof RaVersionConflictError) {
      return NextResponse.json({ ok: false, error: e.message, code: 'VERSION_CONFLICT' }, { status: 409 });
    }
    if (e instanceof RaMonthlyManagedError) {
      return NextResponse.json({ ok: false, error: e.message, code: 'MONTHLY_MANAGED' }, { status: 400 });
    }
    if (e instanceof RaPeriodLockedError) {
      return NextResponse.json({ ok: false, error: e.message, code: 'PERIOD_LOCKED' }, { status: 400 });
    }
    console.error('[RA PATCH]', e);
    return NextResponse.json({ ok: false, error: 'Server error' }, { status: 500 });
  }
}
