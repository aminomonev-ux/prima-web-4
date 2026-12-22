// Balasan standar untuk passphrase Super Admin yang gagal — satu tempat untuk tiga route
// (buka-kunci, ganti passphrase, cek IP server) supaya kalimat & kode statusnya tidak berbeda.
import { NextResponse, type NextRequest } from 'next/server';
import { catatAuditGagalPassphrase, type HasilVerifikasi } from './admin-passphrase-data';
import { BATAS_SALAH_PASSPHRASE } from './admin-passphrase';

export async function jawabGagalPassphrase(
  req: NextRequest,
  sesi: { userId: number; username: string },
  hasil: HasilVerifikasi,
  konteks: string,
): Promise<NextResponse | null> {
  if (hasil.ok) return null;
  if (hasil.alasan === 'MIGRASI') {
    return NextResponse.json({
      ok: false,
      message: 'Tabel passphrase belum ada. Jalankan docs/migrations/migration-admin-passphrase.sql di server.',
    }, { status: 503 });
  }
  if (hasil.alasan === 'BELUM_DIATUR') {
    return NextResponse.json({ ok: false, message: 'Passphrase Super Admin belum dibuat.' }, { status: 400 });
  }
  if (hasil.alasan === 'TERKUNCI') {
    return NextResponse.json({
      ok: false,
      message: `Passphrase dibekukan sementara. Coba lagi dalam ${hasil.sisaMenit} menit.`,
      sisaMenit: hasil.sisaMenit,
    }, { status: 429, headers: { 'Retry-After': String(hasil.sisaMenit * 60) } });
  }
  await catatAuditGagalPassphrase(req, sesi, hasil, konteks);
  const pesan = hasil.dikunciSekarang
    ? `Passphrase salah. Dibekukan ${hasil.menitBeku} menit karena ${BATAS_SALAH_PASSPHRASE} kali salah.`
    : `Passphrase salah. Sisa ${hasil.sisaPercobaan} percobaan sebelum dibekukan.`;
  return NextResponse.json({
    ok: false,
    message: pesan,
    sisaPercobaan: hasil.sisaPercobaan,
    sisaMenit: hasil.dikunciSekarang ? hasil.menitBeku : 0,
  }, { status: 401 });
}
