
import { redirect } from 'next/navigation';
import { pastikanSesiHalaman } from '@/lib/security/sesi-halaman';
import { sudahBukaAdmin } from '@/lib/security/admin-unlock-server';
import { bacaStatusPassphrase } from '@/lib/security/admin-passphrase-data';
import AdminClient from './admin-client';
import GerbangAdmin from './gerbang-admin';
import { sql, queryOne } from '@/lib/data/db';

export default async function AdminPage() {
  const session = await pastikanSesiHalaman();
  // Admin Panel khusus SUPER_ADMIN (selaras proxy.ts). ADMIN kelola role user
  // via panel Kelola User di /usulan-kebutuhan (API /api/admin/users tetap terbuka utk ADMIN).
  if (session.role !== 'SUPER_ADMIN') redirect('/menu');

  const row = await queryOne<{ theme_preference: string }>(
    sql`SELECT theme_preference FROM users WHERE id = ${session.userId} LIMIT 1`
  );
  const themePreference = (row?.theme_preference ?? 'dark') as 'dark' | 'light';

  // Gerbang passphrase per akun Super Admin (berlaku 15 menit, diperpanjang tiap permintaan panel di proxy).
  if (!(await sudahBukaAdmin(session))) {
    const status = await bacaStatusPassphrase(session.userId);
    return (
      <GerbangAdmin
        username={session.username}
        diatur={status.diatur}
        adaTabel={status.adaTabel}
        sisaMenit={status.sisaMenitKunci}
        panjangMin={status.panjangMin}
      />
    );
  }

  return (
    <AdminClient
      userId={session.userId}
      username={session.username}
      role={session.role}
      sessionId={session.sessionId ?? ''}
      themePreference={themePreference}
    />
  );
}
