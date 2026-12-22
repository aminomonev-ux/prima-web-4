
import { NextRequest, NextResponse } from 'next/server';
import { sql, sqlInt, safeInt, escapeLike, withTransaction, execWrite, queryOne } from '@/lib/data/db';
import { getSession, hashPassword } from '@/lib/security/auth';
import { tolakKecualiEdit } from '@/app/api/usulan/_guard';
import { writeAuditLog } from '@/lib/security/auditlog';
import { AdminUsersPatchBodySchema, AdminUserCreateBodySchema } from '@/lib/data/admin-schemas';
import { assertQuotaAvailableTx, QuotaFullError } from '@/lib/security/promotion';
import { checkRateLimit, getClientIp } from '@/lib/security/ratelimit';
import { hapusIzinOrang } from '@/lib/data/menu-access';
import { RATE_LIMIT_REQUESTS, RATE_LIMIT_WINDOW_SECONDS } from '@/lib/constants';
import { putusSesiPengguna } from '@/lib/security/sesi';
import { cekTahananFitur } from '@/lib/security/tahanan-fitur';

// Marker untuk membedakan konflik dup (409) dari error lain di dalam transaksi create-user.
class DuplicateUserError extends Error {}

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });

    const isAdmin = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN';
    if (!isAdmin) return NextResponse.json({ ok: false, message: 'Akses ditolak.' }, { status: 403 });

    const { searchParams: p } = req.nextUrl;
    const status = p.get('status') ?? '';
    const search = p.get('search') ?? '';
    const page   = Math.max(1, safeInt(p.get('page'), 1));
    const limit  = 20;
    const offset = (page - 1) * limit;

    const whereStatus = status ? sql`AND u.status = ${status}` : sql``;
    // O5: escapeLike supaya % atau _ di input tidak diperlakukan sebagai wildcard MySQL.
    const searchEsc = search ? escapeLike(search) : '';
    const whereSearch = searchEsc ? sql`AND (u.username LIKE ${'%'+searchEsc+'%'} OR u.nama_lengkap LIKE ${'%'+searchEsc+'%'} OR u.email LIKE ${'%'+searchEsc+'%'})` : sql``;

    const [countRows, dataRows] = await Promise.all([
      sql`SELECT COUNT(*) as total FROM users u WHERE 1=1 ${whereStatus} ${whereSearch}`,
      sql`
        SELECT u.id, u.username, u.nama_lengkap, u.email, u.role, u.status, u.email_verified, u.app_access,
               u.created_at, u.updated_at,
               u.promotion_locked_until, u.probationary_until, u.probationary_from_role,
               -- Dipakai modal ROLE untuk memperingatkan bahwa perkecualian akses menu
               -- akan ikut terhapus. Subquery, bukan JOIN + GROUP BY: ONLY_FULL_GROUP_BY.
               (SELECT COUNT(*) FROM menu_user_access ma WHERE ma.user_id = u.id) AS menu_exceptions
        FROM users u WHERE 1=1 ${whereStatus} ${whereSearch}
        ORDER BY
          CASE status WHEN 'MENUNGGU' THEN 0 WHEN 'AKTIF' THEN 1 ELSE 2 END,
          created_at DESC
        LIMIT ${sqlInt(limit)} OFFSET ${sqlInt(offset)}
      `,
    ]);

    const total      = parseInt((countRows[0] as Record<string,string>)?.total ?? '0');
    const totalPages = Math.ceil(total / limit);

    return NextResponse.json({ ok: true, data: dataRows, pagination: { page, limit, total, totalPages } });

  } catch (error) {
    console.error('[Admin Users GET Error]', error);
    return NextResponse.json({ ok: false, message: 'Terjadi kesalahan server.' }, { status: 500 });
  }
}

// INTRANET EDITION (D9 · docs/konsep/sistem/INTRANET-DELTA.md): pembuatan akun oleh SUPER_ADMIN.
// Registrasi publik dimatikan → ini satu-satunya jalur create. Akun langsung AKTIF
// + email_verified (tanpa alur email). Kuota role di-enforce (V4D-1/L55 reuse).
export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session || session.role !== 'SUPER_ADMIN') {
      return NextResponse.json({ ok: false, message: 'Hanya Super Admin yang dapat membuat akun.' }, { status: 403 });
    }
    // A4 — membuat akun adalah perubahan wewenang; ditahan bersama jalur wewenang lain.
    const tahan = await cekTahananFitur('wewenang', session);
    if (tahan) return tahan;

    // L-2: throttle endpoint create-user (defense-in-depth bila sesi SA disalahgunakan).
    const rl = await checkRateLimit(`admin-create:${session.userId}:${getClientIp(req)}`, RATE_LIMIT_REQUESTS, RATE_LIMIT_WINDOW_SECONDS);
    if (!rl.allowed) {
      return NextResponse.json({ ok: false, message: `Terlalu banyak pembuatan akun. Coba lagi dalam ${rl.resetIn} detik.` }, { status: 429, headers: { 'Retry-After': String(rl.resetIn) } });
    }

    const raw    = await req.json().catch(() => null);
    const parsed = AdminUserCreateBodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, message: parsed.error.issues[0]?.message ?? 'Data tidak valid.' }, { status: 400 });
    }
    const { username, email, password, role, nama_lengkap } = parsed.data;

    // Hash di luar transaksi — bcrypt lambat, jangan tahan koneksi/lock.
    const hash = await hashPassword(password);

    // L-1 (V3-4): dup-check + kuota FOR UPDATE + INSERT dalam satu transaksi —
    // serialisasi anti-race lewati cap. UNIQUE(username/email) jadi backstop terakhir.
    try {
      await withTransaction(async ({ tx }) => {
        const dupUser  = await tx`SELECT id FROM users WHERE LOWER(username) = LOWER(${username}) LIMIT 1`;
        // Email opsional: tanpa email tidak ada yang bisa kembar (kolom unik mengizinkan banyak NULL).
        const dupEmail = email ? await tx`SELECT id FROM users WHERE LOWER(email) = LOWER(${email}) LIMIT 1` : [];
        if (dupUser.length || dupEmail.length) throw new DuplicateUserError();
        await assertQuotaAvailableTx(role, tx);
        await tx`
          INSERT INTO users (username, email, password_hash, role, status, email_verified, nama_lengkap)
          VALUES (${username}, ${email ? email.toLowerCase() : null}, ${hash}, ${role}, 'AKTIF', TRUE, ${nama_lengkap ?? null})
        `;
      });
    } catch (e) {
      if (e instanceof DuplicateUserError) {
        return NextResponse.json({ ok: false, message: 'Username atau email sudah terdaftar.' }, { status: 409 });
      }
      // Kolom masih NOT NULL = migrasinya belum dijalankan di server ini. Disebut, bukan jadi galat 500 tanpa sebab.
      if (!email && (e as { code?: string }).code === 'ER_BAD_NULL_ERROR') {
        return NextResponse.json({
          ok: false, code: 'MIGRASI_BELUM',
          message: 'Akun tanpa email belum bisa dibuat di server ini. Jalankan dulu docs/migrations/migration-users-email-opsional.sql, atau isi emailnya.',
        }, { status: 409 });
      }
      if (e instanceof QuotaFullError) {
        return NextResponse.json({ ok: false, message: `Kuota peran ${role} sudah penuh. Nonaktifkan dulu akun lain di peran itu.` }, { status: 409 });
      }
      throw e;
    }
    const baruUntukJejak = await queryOne<{ id: number }>(sql`SELECT id FROM users WHERE username = ${username} LIMIT 1`);
    await writeAuditLog({ req, eventType: 'USER_CREATE', userId: session.userId, username: session.username, targetUserId: baruUntukJejak?.id, detail: `Buat akun ${username} role=${role}` });

    // Id-nya dipulangkan supaya Pusat Akses bisa langsung membuka berkas orang yang
    // baru dibuat — memberi akses adalah langkah berikutnya yang hampir selalu
    // dikerjakan, dan menyuruh orang mencarinya lagi di daftar adalah pintu kedua yang
    // tidak perlu. Dibaca ulang, bukan dari `insertId`: baris INSERT-nya dibungkus
    // `withTransaction` yang memulangkan larik, bukan header hasil.
    return NextResponse.json({ ok: true, message: `Akun ${username} dibuat dan langsung aktif.`, data: { id: baruUntukJejak?.id ?? 0 } });

  } catch (error) {
    console.error('[Admin Users POST Error]', error);
    return NextResponse.json({ ok: false, message: 'Terjadi kesalahan server.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });

    const isAdmin = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN';
    if (!isAdmin) return NextResponse.json({ ok: false, message: 'Akses ditolak.' }, { status: 403 });

    // SDL-M12 + SDL-L4: Zod discriminated union — runtime validation, app_access whitelist.
    const raw    = await req.json().catch(() => null);
    const parsed = AdminUsersPatchBodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, message: parsed.error.issues[0]?.message ?? 'Data tidak valid.' }, { status: 400 });
    }
    const data = parsed.data;
    const { id } = data;

    // T-16 (Tahap 1/A7, keputusan §9-1) — lantai per-aksi.
    //
    // Admin Panel adalah layar SUPER_ADMIN (`proxy.ts:82` + `admin/page.tsx`), tapi
    // PATCH ini terbuka untuk ADMIN sejak awal. Akibatnya ADMIN memegang tiga wewenang
    // yang tidak punya satu pun layar untuknya: menonaktifkan/mengaktifkan akun dan
    // mengatur `app_access` orang lain — termasuk menonaktifkan akun ADMIN_KABAG, yang
    // lewat `ubah-role` justru ditolak `ADMIN_TIER_ROLES` di bawah. Tombol yang tidak
    // ada di layar bukan berarti jalurnya tertutup (L82).
    //
    // `ubah-role` SENGAJA tetap terbuka: panel Kelola User di /usulan-kebutuhan berdiri
    // di atasnya (`usulan-client.tsx` → `doChangeRole`), dan panel itu memang
    // diperlukan. Batasan tier di dalam cabangnya yang menjaga ADMIN tidak naik pangkat
    // sendiri. GET juga tetap terbuka — panel yang sama memakainya untuk daftar user.
    const AKSI_TERBUKA_UNTUK_ADMIN: readonly string[] = ['ubah-role'];
    if (session.role !== 'SUPER_ADMIN' && !AKSI_TERBUKA_UNTUK_ADMIN.includes(data.action)) {
      return NextResponse.json(
        { ok: false, message: 'Hanya Super Admin yang boleh melakukan tindakan ini.' },
        { status: 403 },
      );
    }
    // A4 — satu tahanan untuk SEMUA aksi PATCH (termasuk aktifkan, nonaktif, ubah-role, putus-sesi, reset-password).
    const tahan = await cekTahananFitur('wewenang', session);
    if (tahan) return tahan;
    // ADMIN mengubah peran hanya dari panel Kelola User Usulan, jadi izinnya ikut menu itu (Pusat Kendali Tahap 5b).
    // SUPER_ADMIN tidak — ia juga memakai Admin Panel, dan menu modul tidak pernah mengatur SUPER_ADMIN.
    if (session.role !== 'SUPER_ADMIN') {
      const tolakMenu = await tolakKecualiEdit(session, 'kelola-user');
      if (tolakMenu) return tolakMenu;
    }

    const target = await sql`SELECT role, status, probationary_until FROM users WHERE id = ${id} LIMIT 1`;
    if (!target.length) return NextResponse.json({ ok: false, message: 'User tidak ditemukan.' }, { status: 404 });
    const targetCurrentRole = (target[0] as Record<string,unknown>).role as string;
    const targetCurrentStatus = (target[0] as Record<string,unknown>).status as string;
    const targetProbationUntil = (target[0] as Record<string,unknown>).probationary_until as Date | null;
    if (targetCurrentRole === 'SUPER_ADMIN' && session.role !== 'SUPER_ADMIN') {
      return NextResponse.json({ ok: false, message: 'Tidak dapat mengubah Super Admin.' }, { status: 403 });
    }

    if (data.action === 'nonaktif') {
      // T-3 (A3): status DAN sesi dalam SATU transaksi. Mengubah statusnya saja tidak
      // menghentikan orang yang sedang login — sesi hidup dari JWT, dan sampai A3
      // `getSession()` tidak pernah menanyakan status. Tombol ini dipakai persis pada
      // hari seseorang berhenti; kalau sesinya dibiarkan, ia bekerja sampai sore.
      //
      // Satu transaksi, bukan dua perintah berurutan: "status sudah NONAKTIF tapi
      // sesinya masih hidup" adalah keadaan setengah jalan yang justru mau dihindari.
      // Polanya sudah ada di `revokeProbation` (lib/data/promotion.ts) — di sini ia
      // menular ke jalur tulis kedua yang selama ini terlewat (L69).
      await withTransaction(async ({ tx }) => {
        await tx`UPDATE users SET status = 'NONAKTIF', updated_at = NOW() WHERE id = ${id}`;
        await tx`UPDATE user_sessions SET invalidated_at = NOW() WHERE user_id = ${id} AND invalidated_at IS NULL`;
      });
      // P8: `userId` PELAKU, `targetUserId` SASARAN. Tanpa yang kedua, "akses Sari
      // pernah diubah siapa" cuma bisa dicari lewat `detail LIKE '%id=12%'` — yang ikut
      // cocok dengan id=120, id=123, id=127 (T-15).
      await writeAuditLog({ req, eventType: 'USER_UPDATE', userId: session.userId, username: session.username, targetUserId: id, detail: `Nonaktifkan user id=${id} [sesi aktif dicabut]` });
      return NextResponse.json({ ok: true, message: 'Akun dinonaktifkan. Sesi yang sedang berjalan ikut dihentikan.' });
    }

    if (data.action === 'aktifkan') {
      // T-7 (A4): kuota diperiksa di sini juga. Kuota dihitung real-time dari
      // `COUNT(*) WHERE role = ? AND status = 'AKTIF'` (CLAUDE.md §Role Quota), jadi
      // mengaktifkan kembali akun MENAMBAH satu — sama persis dampaknya dengan
      // register / ubah-role / verify-email yang ketiganya sudah memeriksa. Jalur ini
      // pintu keempat, dan satu-satunya yang tidak pernah didaftarkan (L69).
      //
      // Perannya `targetCurrentRole`, bukan peran baru: aksi ini tidak mengubah peran.
      //
      // Dilewati kalau akunnya MEMANG SUDAH aktif — `assertQuotaAvailableTx` menghitung
      // `COUNT(*) … status='AKTIF'` yang SUDAH memuat akun ini, jadi memeriksanya pada
      // peran yang kuotanya pas-pasan akan menolak aksi yang tidak mengubah apa pun,
      // lalu menyuruh admin menonaktifkan akun lain untuk masalah yang tidak ada.
      // Bentuknya sama dengan `if (role !== targetCurrentRole)` di cabang ubah-role.
      try {
        await withTransaction(async ({ tx }) => {
          if (targetCurrentStatus !== 'AKTIF') await assertQuotaAvailableTx(targetCurrentRole, tx);
          await tx`UPDATE users SET status = 'AKTIF', updated_at = NOW() WHERE id = ${id}`;
        });
      } catch (e) {
        if (e instanceof QuotaFullError) {
          return NextResponse.json({ ok: false, message: `Kuota peran ${targetCurrentRole} sudah penuh. Nonaktifkan dulu akun lain di peran itu.` }, { status: 409 });
        }
        throw e;
      }
      await writeAuditLog({ req, eventType: 'USER_UPDATE', userId: session.userId, username: session.username, targetUserId: id, detail: `Aktifkan user id=${id} (role ${targetCurrentRole})` });
      return NextResponse.json({ ok: true, message: 'Akun diaktifkan.' });
    }

    if (data.action === 'ubah-role') {
      const { role } = data;
      // SEC-W5: ADMIN tier roles hanya boleh di-assign oleh SUPER_ADMIN.
      // Tanpa guard ini, ADMIN biasa bisa promote user lain ke ADMIN_KASUBAG/
      // ADMIN_KABAG → privilege escalation. Termasuk juga: ADMIN biasa tidak
      // boleh mengubah role user yang saat ini sudah di tier ADMIN_*.
      const ADMIN_TIER_ROLES = ['ADMIN','ADMIN_KASUBAG','ADMIN_KABAG'];
      if (session.role !== 'SUPER_ADMIN' &&
          (ADMIN_TIER_ROLES.includes(role) || ADMIN_TIER_ROLES.includes(targetCurrentRole))) {
        return NextResponse.json(
          { ok: false, message: 'Hanya Super Admin yang boleh menetapkan atau mengubah peran tingkat admin.' },
          { status: 403 }
        );
      }
      // V4D-1 + L-1: enforce ROLE_QUOTA di entry point ini (CLAUDE.md §Role Quota
      // sebut "edit role (User Management Admin Panel)"). Kuota FOR UPDATE + UPDATE
      // role dalam satu transaksi → anti-race lewati cap. assertQuotaAvailableTx
      // no-op untuk role tak ber-cap.
      // Ubah-role manual = override otoritatif → batalkan probation promosi yang
      // sedang berjalan: `from_role` lama jadi basi (rollback REVOKE akan lompat ke
      // role 2 langkah ke belakang). promotion_locked_until SENGAJA tidak di-clear —
      // itu penalti rate-limit perilaku (Tahap 15 L4), punya tombol UNLOCK sendiri.
      const probationWasActive = targetProbationUntil != null && new Date(targetProbationUntil).getTime() > Date.now();
      // Perkecualian akses menu diberikan dalam konteks jabatan tertentu ("boleh ubah
      // DPA selagi ia PROGRAM"). Dibiarkan menempel saat orangnya pindah jabatan, ia
      // jadi kewenangan yang ikut berpindah diam-diam. Dihapus di transaksi yang sama
      // dengan perubahan perannya supaya tidak pernah ada keadaan setengah jalan.
      let izinDihapus = 0;
      let sesiDiputus = 0;
      try {
        await withTransaction(async ({ tx }) => {
          if (role !== targetCurrentRole) await assertQuotaAvailableTx(role, tx);
          await tx`UPDATE users SET role = ${role}, probationary_until = NULL, probationary_from_role = NULL, updated_at = NOW() WHERE id = ${id}`;
          if (role !== targetCurrentRole) izinDihapus = await hapusIzinOrang(tx, id);
          // A7 — pintu KEDUA yang mengubah users.role. Dipasang di sini juga, bukan
          // hanya di Pusat Akses: pilihan yang cuma ada di satu pintu adalah pilihan
          // yang berlaku saat orangnya kebetulan lewat pintu itu (L69).
          if (data.putus_sesi && role !== targetCurrentRole) sesiDiputus = await putusSesiPengguna(tx, id);
        });
      } catch (e) {
        if (e instanceof QuotaFullError) {
          return NextResponse.json({ ok: false, message: `Kuota peran ${role} sudah penuh. Nonaktifkan dulu akun lain di peran itu.` }, { status: 409 });
        }
        throw e;
      }
      // Jenisnya ROLE_CHANGE, bukan USER_UPDATE (C6): "siapa mengubah peran siapa bulan
      // lalu" harus bisa disaring, bukan dibaca satu per satu dari kolom `detail`.
      await writeAuditLog({ req, eventType: 'ROLE_CHANGE', userId: session.userId, username: session.username, targetUserId: id, detail: `user id=${id}: ${targetCurrentRole} → ${role}${probationWasActive ? ' [probation dibatalkan]' : ''}${izinDihapus ? ` [${izinDihapus} perkecualian menu dihapus]` : ''}${sesiDiputus ? ` [${sesiDiputus} sesi diputus]` : ''} · alasan: ${data.alasan}` });
      return NextResponse.json({
        ok: true,
        message: `Peran diubah menjadi ${role}.`
          + (izinDihapus ? ` ${izinDihapus} pengaturan menu khusus miliknya ikut terhapus.` : '')
          + (sesiDiputus ? ` ${sesiDiputus} sesi aktifnya diputus, jadi ia harus masuk lagi.` : ''),
        izinDihapus,
      });
    }

    // Cabang `set-app-access` DIBUANG di Tahap 7. Layarnya (tab User Management) sudah
    // dimatikan Tahap 5, jadi sejak itu ia jalur tulis tanpa satu pun pintu — dan yang
    // lebih menentukan: ia memberi & mencabut akses TANPA melewati kewajiban alasan
    // yang dipasang P9. Pintu kedua yang melewati aturan barunya membuat aturan itu
    // jadi hiasan. Sekarang satu jalur: `PUT /api/admin/pusat-akses`.

    if (data.action === 'putus-sesi') {
      // Statusnya TIDAK disentuh: memutus sesi dan menonaktifkan akun dua maksud yang
      // berbeda, dan menggabungkannya membuat "lupa logout di komputer bersama" harus
      // dibayar dengan slot kuota (akun nonaktif tidak bisa selalu diaktifkan kembali
      // kalau perannya sudah penuh — T-7).
      const res = await execWrite(sql`
        UPDATE user_sessions SET invalidated_at = NOW()
        WHERE user_id = ${id} AND invalidated_at IS NULL
      `);
      await writeAuditLog({ req, eventType: 'USER_UPDATE', userId: session.userId, username: session.username, targetUserId: id, detail: `Putus ${res.affectedRows} sesi aktif user id=${id}` });
      return NextResponse.json({ ok: true, message: res.affectedRows ? `${res.affectedRows} sesi dihentikan.` : 'Tidak ada sesi aktif.' });
    }

    if (data.action === 'reset-password') {
      if (session.role !== 'SUPER_ADMIN') return NextResponse.json({ ok: false, message: 'Hanya Super Admin.' }, { status: 403 });
      const hash = await hashPassword(data.password);
      await sql`UPDATE users SET password_hash = ${hash}, updated_at = NOW() WHERE id = ${id}`;
      await sql`UPDATE user_sessions SET invalidated_at = NOW() WHERE user_id = ${id} AND invalidated_at IS NULL`;
      await writeAuditLog({ req, eventType: 'USER_UPDATE', userId: session.userId, username: session.username, targetUserId: id, detail: `Reset password user id=${id}` });
      return NextResponse.json({ ok: true, message: 'Kata sandi berhasil direset. Semua sesinya dihentikan.' });
    }

    // discriminated union exhaustive: unreachable
    return NextResponse.json({ ok: false, message: 'Tindakan tidak dikenal.' }, { status: 400 });

  } catch (error) {
    console.error('[Admin Users PATCH Error]', error);
    return NextResponse.json({ ok: false, message: 'Terjadi kesalahan server.' }, { status: 500 });
  }
}

// `DELETE` DIBUANG di Fase F Tahap 15a (T5). Ia menghapus akun tanpa `mode` (arsip atau
// hapus permanen) dan tanpa `alasan` P9, dua hal yang diwajibkan satu-satunya layar hapus
// (Pusat Akses → `DELETE /api/admin/pusat-akses`). Nol pemanggil sejak tab User Management
// dimatikan, tapi route yang masih menjawab tetap pintu (L82). Pintu hapus kedua berarti
// dua set aturan; `scripts/test-tahap-15.mts` menjaga `DELETE FROM users` tetap satu tempat.
