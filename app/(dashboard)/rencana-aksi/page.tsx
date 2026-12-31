import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { pastikanSesiHalaman } from '@/lib/security/sesi-halaman';
import { sql, queryOne } from '@/lib/data/db';
import { isRencanaAksiRole } from '@/lib/data/rencana-aksi-schemas';
import { modulSedangMati } from '@/lib/security/guard';
import { urlPemeliharaan } from '@/lib/registry/apps';
import { bekuLayarModul } from '@/lib/security/penjaga-layar';
import { KunciTulisProvider } from '@/components/ui/KunciTulis';
import { listRencanaAksi } from '@/lib/data/rencana-aksi';
import { lengkapiPjEfektif } from '@/lib/data/renaksi-pj';
import type { RaLevel } from '@/lib/data/rencana-aksi-schemas';
import RaClient from './ra-client';
import { petaIzinRenaksi } from '@/lib/renaksi/izin-server';

export const dynamic = 'force-dynamic';

const VALID_LEVELS = ['tujuan', 'sasaran', 'program', 'kegiatan', 'sub-kegiatan'] as const;

export default async function RencanaAksiPage({
  searchParams,
}: {
  searchParams: Promise<{ tahun?: string; level?: string; mode?: string }>;
}) {
  const h = await headers();
  const userId = h.get('x-user-id');
  const role = h.get('x-user-role');
  const username = h.get('x-username');
  if (!userId || !role || !username) redirect('/login');
  await pastikanSesiHalaman();

  const row = await queryOne<{ app_access: string[] | null; theme_preference: string }>(
    sql`SELECT app_access, theme_preference FROM users WHERE id = ${Number(userId)} LIMIT 1`,
  );
  if (!isRencanaAksiRole(role, row?.app_access ?? null)) {
    redirect('/menu');
  }

  // T1 — kartu Renaksi di /menu memang sudah abu saat maintenance, tapi itu cuma
  // menutup SATU pintu. Mengetik /rencana-aksi langsung dan FloatingDock
  // antar-modul melewatinya. Diperiksa di sini, bukan di layout.tsx, karena di
  // sinilah peran sudah dibaca — pengecualian SUPER_ADMIN butuh `role`.
  // Pagar APInya terpisah dan tidak menggantung pada layar ini (lihat _guard.ts).
  if (await modulSedangMati(['app_status_rencana_aksi'], { role })) {
    redirect(urlPemeliharaan('app_status_rencana_aksi'));
  }

  const sp = await searchParams;
  const now = new Date().getFullYear();
  const tahunRaw = Number(sp.tahun);
  const tahun = Number.isInteger(tahunRaw) && tahunRaw >= 2026 && tahunRaw <= 2045
    ? tahunRaw
    : Math.min(Math.max(now, 2026), 2045);
  const level: RaLevel = (VALID_LEVELS as readonly string[]).includes(sp.level ?? '')
    ? (sp.level as RaLevel)
    : 'sub-kegiatan';
  const mode: 'dashboard' | 'data-entry' | 'tautan-induk' | 'master-pj' | 'cetak' | 'rab' =
    sp.mode === 'data-entry' ? 'data-entry' :
    sp.mode === 'tautan-induk' ? 'tautan-induk' :
    sp.mode === 'master-pj' ? 'master-pj' :
    sp.mode === 'cetak' ? 'cetak' :
    sp.mode === 'rab' ? 'rab' : 'dashboard';

  const beku = await bekuLayarModul('rencana_aksi');
  const initialRows = await lengkapiPjEfektif(await listRencanaAksi(tahun, level), tahun);
  // Izin per menu (Pusat Kendali §13.2) — aturan yang sama dengan pagar route `app/api/rencana-aksi/_guard.ts`.
  const izin = await petaIzinRenaksi(Number(userId), role);
  const themePreference = (row?.theme_preference ?? 'dark') as 'dark' | 'light';

  return (
    <KunciTulisProvider beku={beku}>
      <RaClient
        username={username}
        role={role}
        themePreference={themePreference}
        initialTahun={tahun}
        initialLevel={level}
        initialMode={mode}
        initialRows={initialRows}
        beku={beku}
        izin={izin}
      />
    </KunciTulisProvider>
  );
}
