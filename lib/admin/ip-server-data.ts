// Lapisan data IP publik server (SERVER): baca/tulis app_config + panggilan layanan luar.
import { sql, withTransaction } from '@/lib/data/db';
import { waktuSekarangWIB } from '@/lib/shared/waktu-wib';
import {
  KUNCI_IP_SERVER, URL_CEK_IP, bacaCatatanIp, catatCekIp, parseIpDariTrace,
  type CatatanIpServer, type HasilCekIp,
} from './ip-server';

export async function bacaIpServer(): Promise<CatatanIpServer | null> {
  const rows = await sql`
    SELECT value FROM app_config WHERE \`key\` = ${KUNCI_IP_SERVER} LIMIT 1` as Array<{ value: string }>;
  return rows.length ? bacaCatatanIp(rows[0].value) : null;
}

export async function ambilIpPublikInternet(): Promise<string> {
  let res: Response;
  try {
    res = await fetch(URL_CEK_IP, {
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
      headers: { Accept: 'text/plain' },
    });
  } catch {
    throw new Error('Tidak bisa menghubungi layanan cek IP. Pastikan server punya akses internet keluar.');
  }
  if (!res.ok) throw new Error(`Layanan cek IP menjawab ${res.status}.`);
  const teks = await res.text();
  const ip = parseIpDariTrace(teks);
  if (!ip) throw new Error('Jawaban layanan cek IP tidak memuat alamat IP yang dikenali.');
  return ip;
}

export async function perbaruiIpServer(ipBaru: string, oleh: string): Promise<HasilCekIp> {
  const waktu = waktuSekarangWIB();
  return withTransaction(async ({ tx }) => {
    // L69: baris kunci dipastikan ada dulu sebelum dikunci FOR UPDATE.
    await tx`INSERT IGNORE INTO app_config (\`key\`, value) VALUES (${KUNCI_IP_SERVER}, '')`;
    const rows = await tx`
      SELECT value FROM app_config WHERE \`key\` = ${KUNCI_IP_SERVER} LIMIT 1 FOR UPDATE` as Array<{ value: string }>;
    const lama = bacaCatatanIp(rows[0]?.value);
    const hasil = catatCekIp(lama, ipBaru, oleh, waktu);
    await tx`
      UPDATE app_config SET value = ${JSON.stringify(hasil.catatan)}
       WHERE \`key\` = ${KUNCI_IP_SERVER}`;
    return hasil;
  });
}
