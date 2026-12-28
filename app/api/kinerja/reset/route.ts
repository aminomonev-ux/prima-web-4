// app/api/kinerja/reset/route.ts
// Reset data SSK dan/atau Realisasi untuk (tahun, sumber). Destructive — Admin (PERAN_PEMBATAL_FINAL).
// Body: { tahun, sumber, scope: 'ssk' | 'realisasi' | 'both', confirm: 'RESET' }
//
// Pattern:
//   - getSession + WAJIB bolehBatalkanFinal(role) (lebih ketat dari isKinerjaRole)
//   - Confirm phrase WAJIB === 'RESET' (defense double-confirmation)
//   - withTransaction supaya atomic
//   - writeAuditLog KINERJA_DATA_RESET dengan detail rows-affected

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSession } from '@/lib/security/auth';
import { sql, withTransaction } from '@/lib/data/db';
import { writeAuditLog } from '@/lib/security/auditlog';
import { isKinerjaRole, kinerjaRateLimit, TahunSchema, SumberSchema, VersiTipeSchema, VersiSeqSchema } from '@/lib/data/kinerja-schemas';
import { pickVersiAktif } from '@/lib/kinerja/versi';
import { kinerjaMati, tolakKecualiEdit, tolakKecualiLihat, sumberUntukBaca, jawabGalatSumber } from '../_guard';
import { hasAppAccess } from '@/lib/security/guard';
import { bolehBatalkanFinal } from '@/lib/constants';
import { acquireBludLock } from '@/lib/data/locks';
import { kunciSumber } from '@/lib/data/kinerja-sumber';
import { REALISASI_LOCK_ENTITY, realisasiLockKey, samaVersi } from '@/lib/kinerja/tutup-bulan';
import { adaBulanTertutup, versiTerbaruSsk, buangTutupVersi } from '@/lib/kinerja/tutup-bulan-data';
import { buangFotoTakFinal } from '@/lib/kinerja/foto-realisasi-data';
import { kunciVersiSsk } from '@/lib/data/kinerja';

/** Realisasi sumber ini punya bulan tertutup — Reset ditolak sampai dibuka. */
class ResetBulanTertutupError extends Error {}

const BodySchema = z.object({
  tahun:      TahunSchema,
  sumber:     SumberSchema,
  scope:      z.enum(['ssk', 'realisasi', 'both']),
  // Versi spesifik (opsional). Kalau tidak dikirim → hapus SEMUA versi.
  versi_tipe: VersiTipeSchema.optional(),
  versi_seq:  VersiSeqSchema.optional(),
  confirm:    z.literal('RESET', { message: 'Confirm phrase tidak valid' }),
});

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  // T1: sakelar maintenance — 503 kalau modul dimatikan admin (SUPER_ADMIN tembus).
  const mati = await kinerjaMati(session.role); if (mati) return mati;

  // ROLE: Admin (SUPER_ADMIN/ADMIN) — destructive bulk delete. ADMIN ikut karena
  // dialah penanggung jawab teknis modul; lihat PERAN_PEMBATAL_FINAL di constants.
  // Pagar sebenarnya di sini bukan peran, melainkan tiga lapis lain yang TIDAK
  // dilonggarkan: frasa konfirmasi 'RESET' milik server, rate limit 5/menit, dan
  // audit log KINERJA_DATA_RESET yang mencatat berapa baris hilang.
  if (!bolehBatalkanFinal(session.role)) {
    return NextResponse.json({ ok: false, message: 'Akses ditolak. Hanya Admin yang boleh reset data.' }, { status: 403 });
  }
  const tolakMenu = await tolakKecualiEdit(session, 'pengaturan'); if (tolakMenu) return tolakMenu;
  // SDL-M14: low budget untuk destructive op (5/menit).
  const limited = await kinerjaRateLimit(session.userId, 'reset', 5); if (limited) return limited;

  const raw = await req.json().catch(() => null);
  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: 'Parameter tidak valid: ' + parsed.error.issues[0].message }, { status: 400 });
  }
  const { tahun, sumber, scope, versi_tipe, versi_seq } = parsed.data;
  // Versi filter: kalau salah satu undefined → hapus semua versi.
  const versiSpecified = versi_tipe !== undefined && versi_seq !== undefined;
  const versiLabel     = versiSpecified
    ? (versi_tipe === 'MURNI' ? 'MURNI' : `PERUBAHAN-${versi_seq}`)
    : 'SEMUA versi';

  let deletedSsk = 0;
  let deletedRealisasi = 0;

  try {
  const cek = await sumberUntukBaca(sumber);
  if (cek instanceof NextResponse) return cek;
  await withTransaction(async ({ tx }) => {
    await kunciSumber(tx, sumber);
    // L84: gembok PERTAMA, urutan sama dengan Buat Perubahan (versi → realisasi). Reset RKO
    // ikut memegang gembok realisasi karena tutupan & foto versi yang dihapus ikut dibuang.
    if (scope !== 'realisasi') await kunciVersiSsk(tx, tahun, sumber);
    await acquireBludLock(tx, REALISASI_LOCK_ENTITY, realisasiLockKey(tahun, sumber));
    // Bulan tertutup = angka yang sudah dilaporkan. Reset tidak boleh jadi pintu
    // belakangnya: buka dulu bulannya (tercatat di audit), baru Reset. Yang menjaga
    // realisasi berjalan adalah tutupan versi TERBARU; tutupan versi final yang sudah
    // digantikan Perubahan tidak menahan apa pun.
    const terbaru = await versiTerbaruSsk(tx, tahun, sumber);
    const hapusVersiTerbaru = scope !== 'realisasi'
      && (!versiSpecified || samaVersi({ tipe: versi_tipe!, seq: versi_seq! }, terbaru));
    if ((scope !== 'ssk' || hapusVersiTerbaru) && await adaBulanTertutup(tx, tahun, sumber, terbaru)) {
      throw new ResetBulanTertutupError();
    }
    // Realisasi dihapus DULU supaya tidak ada FK orphan
    if (scope === 'realisasi' || scope === 'both') {
      // L53: sql/tx wrapper return non-SELECT hasil sebagai Array<{affectedRows}>,
      // BUKAN object — akses lewat [0]. Cast object langsung diam-diam selalu 0
      // → audit log + UI tampilkan "0 baris dihapus" padahal data benar terhapus.
      const rRes = versiSpecified
        ? await tx`
            DELETE FROM kinerja_realisasi
            WHERE tahun = ${tahun} AND sumber = ${sumber}
              AND ssk_versi_tipe = ${versi_tipe} AND ssk_versi_seq = ${versi_seq}
          ` as unknown as Array<{ affectedRows: number }>
        : await tx`
            DELETE FROM kinerja_realisasi WHERE tahun = ${tahun} AND sumber = ${sumber}
          ` as unknown as Array<{ affectedRows: number }>;
      deletedRealisasi = Number(rRes[0]?.affectedRows ?? 0);
    }
    if (scope === 'ssk' || scope === 'both') {
      const sRes = versiSpecified
        ? await tx`
            DELETE FROM kinerja_ssk
            WHERE tahun = ${tahun} AND sumber = ${sumber}
              AND versi_tipe = ${versi_tipe} AND versi_seq = ${versi_seq}
          ` as unknown as Array<{ affectedRows: number }>
        : await tx`
            DELETE FROM kinerja_ssk WHERE tahun = ${tahun} AND sumber = ${sumber}
          ` as unknown as Array<{ affectedRows: number }>;
      deletedSsk = Number(sRes[0]?.affectedRows ?? 0);

      // Sesudah versi PERUBAHAN dihapus, slot terakhir yang tersisa harus dibuka
      // kuncinya supaya bisa disunting lagi. Aman dijalankan tanpa syarat — kalau
      // tabelnya kosong, UPDATE-nya no-op.
      //
      // A7: aturannya `pickVersiAktif` (lib/kinerja/versi.ts), sama dengan yang
      // dipakai `versiAktifKinerja` — dulu di sini ada `ORDER BY versi_seq DESC,
      // versi_tipe DESC LIMIT 1`, jawaban KEEMPAT untuk pertanyaan yang sudah
      // punya jawaban (L88). Ia kebetulan memberi hasil yang sama, tapi cuma
      // selama MURNI selalu ber-seq 0 dan selama urutan deklarasi ENUM-nya tidak
      // berubah — dua hal yang tidak tertulis di mana pun.
      //
      // Baris `is_nullified` SENGAJA TIDAK disaring, dan bedanya dengan
      // `versiAktifKinerja` itu disengaja: yang ditanyakan di sini "slot mana
      // yang tidak punya penerus", bukan "versi mana yang jadi pengukur". Versi
      // yang seluruh barisnya dinol-kan tetap slot yang ada di pemilih versi dan
      // tetap boleh disunting; menyaringnya justru membuka kunci versi yang
      // MASIH punya turunan — persis keadaan yang balapan 1B di
      // scripts/test-kinerja-race-versi.mjs buktikan merusak.
      //
      // Dibaca lewat `tx`, bukan `sql`: DELETE di atas belum commit, jadi
      // pembacaan lewat koneksi lain masih melihat versi yang barusan dihapus
      // (L69-b). Itu juga sebabnya `versiAktifKinerja` tidak dipanggil di sini —
      // ia bertanya lewat pool.
      const slotRows = await tx`
        SELECT versi_tipe, versi_seq
        FROM kinerja_ssk
        WHERE tahun = ${tahun} AND sumber = ${sumber}
        GROUP BY versi_tipe, versi_seq
      ` as { versi_tipe?: unknown; versi_seq?: unknown }[];
      const terakhir = pickVersiAktif(slotRows);
      if (terakhir) {
        const latestTipe = String(terakhir.versi_tipe ?? 'MURNI');
        const latestSeq  = Number(terakhir.versi_seq ?? 0);
        await tx`
          UPDATE kinerja_ssk
          SET locked_at = NULL
          WHERE tahun = ${tahun} AND sumber = ${sumber}
            AND versi_tipe = ${latestTipe} AND versi_seq = ${latestSeq}
            AND locked_at IS NOT NULL
        `;
      }
      // Versi yang dihapus membawa tutupannya pergi (kalau tertinggal, Perubahan baru bernomor
      // sama lahir dengan bulan "tertutup"). Foto versi yang dihapus atau yang kembali berjalan
      // ikut dibuang; tutupan lama versi yang kembali berjalan berlaku lagi.
      await buangTutupVersi(tx, tahun, sumber, versiSpecified ? { tipe: versi_tipe!, seq: versi_seq! } : null);
      await buangFotoTakFinal(tx, tahun, sumber);
    }
  });
  } catch (e) {
    if (e instanceof ResetBulanTertutupError) {
      return NextResponse.json({
        ok: false, code: 'BULAN_TERTUTUP',
        message: `Realisasi ${sumber} ${tahun} punya bulan yang sudah ditutup. Buka dulu bulannya di layar Realisasi (mulai dari bulan terakhir), baru Reset.`,
      }, { status: 409 });
    }
    const jawab = jawabGalatSumber(e);
    if (jawab) return jawab;
    throw e;
  }

  await writeAuditLog({
    req,
    eventType: 'KINERJA_DATA_RESET',
    userId:    session.userId,
    username:  session.username,
    detail:    `Reset Kinerja ${sumber} ${tahun} versi=${versiLabel} scope=${scope}: hapus ${deletedSsk} SSK + ${deletedRealisasi} Realisasi`,
  });

  return NextResponse.json({
    ok: true,
    scope,
    versi: versiSpecified ? { tipe: versi_tipe, seq: versi_seq } : null,
    deleted: { ssk: deletedSsk, realisasi: deletedRealisasi },
  });
}

// Helper: cek dulu berapa data yang akan kehapus (preview untuk confirmation modal)
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
  // T1: sakelar maintenance — 503 kalau modul dimatikan admin (SUPER_ADMIN tembus).
  const mati = await kinerjaMati(session.role); if (mati) return mati;
  // Pratinjau tab Pengaturan: bawaan hanya SA/ADMIN (lib/kinerja/peran.ts `tertutupKecuali`), tapi Admin Panel boleh
  // membukanya LIHAT untuk orang lain — Reset-nya sendiri (POST) tetap lantai SA/ADMIN.
  if (!(await hasAppAccess(session.userId, session.role, isKinerjaRole))) {
    return NextResponse.json({ ok: false, message: 'Akses ditolak' }, { status: 403 });
  }
  const tolakMenu = await tolakKecualiLihat(session, 'pengaturan'); if (tolakMenu) return tolakMenu;

  const { searchParams } = new URL(req.url);
  const tahun  = TahunSchema.safeParse(searchParams.get('tahun') ?? undefined);
  const sumber = SumberSchema.safeParse(searchParams.get('sumber') ?? undefined);
  if (!tahun.success || !sumber.success) {
    return NextResponse.json({ ok: false, message: 'Parameter tidak valid' }, { status: 400 });
  }
  const cek = await sumberUntukBaca(sumber.data);
  if (cek instanceof NextResponse) return cek;

  const [sskCount, realisasiCount, versiList, realisasiPerVersi] = await Promise.all([
    sql`SELECT COUNT(*) AS cnt FROM kinerja_ssk WHERE tahun = ${tahun.data} AND sumber = ${sumber.data}` as unknown as Promise<{ cnt: unknown }[]>,
    sql`SELECT COUNT(*) AS cnt FROM kinerja_realisasi WHERE tahun = ${tahun.data} AND sumber = ${sumber.data}` as unknown as Promise<{ cnt: unknown }[]>,
    sql`
      SELECT versi_tipe, versi_seq, COUNT(*) AS jumlah
      FROM kinerja_ssk
      WHERE tahun = ${tahun.data} AND sumber = ${sumber.data}
      GROUP BY versi_tipe, versi_seq
      ORDER BY versi_seq, versi_tipe
    ` as unknown as Promise<Record<string, unknown>[]>,
    sql`
      SELECT ssk_versi_tipe AS versi_tipe, ssk_versi_seq AS versi_seq, COUNT(*) AS jumlah
      FROM kinerja_realisasi
      WHERE tahun = ${tahun.data} AND sumber = ${sumber.data}
      GROUP BY ssk_versi_tipe, ssk_versi_seq
      ORDER BY ssk_versi_seq, ssk_versi_tipe
    ` as unknown as Promise<Record<string, unknown>[]>,
  ]);

  return NextResponse.json({
    ok: true,
    preview: {
      ssk_total:       Number(sskCount[0]?.cnt ?? 0),
      realisasi_total: Number(realisasiCount[0]?.cnt ?? 0),
      versi: versiList.map(v => ({
        versi_tipe: String(v.versi_tipe),
        versi_seq:  Number(v.versi_seq),
        jumlah:     Number(v.jumlah),
      })),
      realisasi_per_versi: realisasiPerVersi.map(v => ({
        versi_tipe: String(v.versi_tipe ?? 'MURNI'),
        versi_seq:  Number(v.versi_seq ?? 0),
        jumlah:     Number(v.jumlah),
      })),
    },
  });
}
