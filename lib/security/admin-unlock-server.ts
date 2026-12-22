// Pembacaan cookie buka-kunci Admin Panel untuk server component (halaman /admin).
import 'server-only';
import { cookies } from 'next/headers';
import { COOKIE_ADMIN_UNLOCK, verifikasiTokenAdminUnlock } from './admin-unlock-token';

export async function sudahBukaAdmin(sesi: { userId: number; sessionId?: string | null }): Promise<boolean> {
  const token = (await cookies()).get(COOKIE_ADMIN_UNLOCK)?.value;
  if (!token) return false;
  const isi = await verifikasiTokenAdminUnlock(token);
  if (!isi) return false;
  return isi.userId === sesi.userId && isi.sessionId === String(sesi.sessionId ?? '');
}
