'use client';
// app/(dashboard)/admin/_panels/TabTugasTerjadwal.tsx — Pusat Kendali K1 (§4.1).
//
// Delapan tugas terjadwal + backup database, masing-masing dengan kapan terakhir jalan dan apa hasilnya. Sebelum ini
// tugas yang mati hanya ketahuan dari `cron.log` di PowerShell: tugas Drive yang diam karena sehat sama persis dengan
// tugas yang tidak pernah dipanggil Task Scheduler. Layar ini MELAPORKAN; memperbaikinya tetap di Task Scheduler.
import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Save } from 'lucide-react';
import { toast } from 'sonner';
import PrimaButton from '@/components/ui/PrimaButton';
import { fetchJson } from '@/lib/shared/api';
import { teksJamKerja, type Denyut, type JamKerja, type Keadaan } from '@/lib/admin/jadwal-cron';
import { KartuJedaTugas } from './KartuJedaTugas';

interface BarisTugas {
  endpoint: string; label: string; jadwal: string; denyut: Denyut | null; dikenal: string | null;
  keadaan: Keadaan; kalimat: string;
}
interface StatusBackup { tingkat: 'aman' | 'kuning' | 'merah' | 'belum'; kalimat: string; terakhirOk: string | null }
interface Balasan { ok: boolean; message?: string; tugas?: BarisTugas[]; backup?: StatusBackup; atur?: { jamKerja: JamKerja } }

const LENCANA: Record<Keadaan, { kelas: string; teks: string }> = {
  hijau:    { kelas: 'badge-green',  teks: 'JALAN' },
  kuning:   { kelas: 'badge-yellow', teks: 'TERLAMBAT' },
  merah:    { kelas: 'badge-red',    teks: 'BERHENTI' },
  menunggu: { kelas: 'badge-gray',   teks: 'MENUNGGU' },
};

const KEADAAN_BACKUP: Record<StatusBackup['tingkat'], Keadaan> = { aman: 'hijau', kuning: 'kuning', merah: 'merah', belum: 'kuning' };

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const HARI = [[1, 'Sen'], [2, 'Sel'], [3, 'Rab'], [4, 'Kam'], [5, 'Jum'], [6, 'Sab'], [7, 'Min']] as const;

/** 'YYYY-MM-DD HH:MM:SS' → '02 Des 07:46'. */
function waktu(w: string | null): string {
  if (!w) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(w);
  return m ? `${m[3]} ${BULAN[Number(m[2]) - 1]} ${m[4]}.${m[5]}` : w;
}

export function TabTugasTerjadwal() {
  const [data, setData] = useState<Balasan | null>(null);
  const [loading, setLoading] = useState(false);
  const [jam, setJam] = useState('');
  const [jk, setJk] = useState<JamKerja | null>(null);
  const [simpan, setSimpan] = useState(false);

  const muat = useCallback(async () => {
    setLoading(true);
    const j = await fetchJson('/api/admin/tugas-terjadwal') as Balasan;
    setLoading(false);
    setData(j);
    if (j.ok && j.atur) setJk(j.atur.jamKerja);
    setJam(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false }));
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- pola muat-awal panel Admin
  useEffect(() => { void muat(); }, [muat]);

  const ubahJk = (p: Partial<JamKerja>) => setJk((l) => (l ? { ...l, ...p } : l));
  const tersimpan = data?.atur?.jamKerja;
  const berubah = !!jk && !!tersimpan && JSON.stringify(jk) !== JSON.stringify(tersimpan);

  async function simpanJamKerja() {
    if (!jk) return;
    setSimpan(true);
    const j = await fetchJson('/api/admin/tugas-terjadwal', { method: 'PUT', body: JSON.stringify({ jamKerja: jk }) });
    setSimpan(false);
    if (!j.ok) { toast.error(j.message ?? 'Gagal menyimpan jam kerja.'); return; }
    toast.success(`Jam kerja disimpan: ${teksJamKerja(jk)}.`);
    void muat();
  }

  const tugas = data?.tugas ?? [];
  const backup = data?.backup;
  const merah = tugas.filter((t) => t.keadaan === 'merah').length + (backup?.tingkat === 'merah' ? 1 : 0);
  const kuning = tugas.filter((t) => t.keadaan === 'kuning').length + (backup && KEADAAN_BACKUP[backup.tingkat] === 'kuning' ? 1 : 0);

  return (
    <div>
      <div className="ap-pm-kepala">
        <div className="ap-section-title" style={{ margin: 0, border: 'none', padding: 0 }}>TUGAS TERJADWAL</div>
        <div className="ap-row" style={{ gap: 10 }}>
          {jam && <span className="ap-pm-jam">data per {jam}</span>}
          <PrimaButton variant="ghost" size="sm" iconLeft={<RefreshCw size={12} />} onClick={() => void muat()} disabled={loading}>
            {loading ? 'MEMUAT…' : 'MUAT ULANG'}
          </PrimaButton>
        </div>
      </div>

      {data && !data.ok && <div className="ap-sk-ingat" style={{ marginBottom: 12 }}>{data.message ?? 'Gagal memuat.'}</div>}

      {data?.ok && (
        <div className={merah || kuning ? 'ap-sk-ingat' : 'ap-pm-bersih'} style={{ marginBottom: 12 }}>
          <span>
            {merah ? `${merah} tugas berhenti atau gagal. ` : ''}
            {kuning ? `${kuning} tugas terlambat. ` : ''}
            {!merah && !kuning ? 'Semua tugas jalan sesuai jadwal. ' : ''}
            Keterlambatan dihitung hanya di jam kerja ({jk ? teksJamKerja(tersimpan ?? jk) : '…'}).
          </span>
        </div>
      )}

      <div className="ap-table-wrap">
        <table className="ap-table ap-tt-tabel">
          <thead>
            <tr><th>TUGAS</th><th>JADWAL</th><th>TERAKHIR</th><th>HASIL</th><th>KEADAAN</th></tr>
          </thead>
          <tbody>
            {tugas.map((t) => (
              <tr key={t.endpoint}>
                <td>
                  <div className="ap-tt-nama">{t.label}</div>
                  <div className="ap-tt-ep">/api/cron/{t.endpoint}</div>
                </td>
                <td data-label="Jadwal">{t.jadwal}</td>
                <td className="mono" data-label="Terakhir">
                  {waktu(t.denyut?.selesai ?? null)}
                  {t.denyut && !t.denyut.ok && t.denyut.terakhirOk && <div className="ap-tt-ep">berhasil terakhir {waktu(t.denyut.terakhirOk)}</div>}
                </td>
                <td className="ap-tt-hasil" data-label="Hasil">{t.denyut?.ringkas ?? '—'}</td>
                <td>
                  <span className={`ap-badge ${LENCANA[t.keadaan].kelas}`}>{LENCANA[t.keadaan].teks}</span>
                  {t.kalimat && <div className="ap-tt-kalimat">{t.kalimat}</div>}
                </td>
              </tr>
            ))}
            {backup && (
              <tr>
                <td>
                  <div className="ap-tt-nama">Backup database</div>
                  <div className="ap-tt-ep">node scripts/backup-db.js</div>
                </td>
                <td data-label="Jadwal">harian 12.00</td>
                <td className="mono" data-label="Terakhir">{waktu(backup.terakhirOk)}</td>
                <td className="ap-tt-hasil" data-label="Hasil">rincian di tab Drive &amp; Backup</td>
                <td>
                  <span className={`ap-badge ${LENCANA[KEADAAN_BACKUP[backup.tingkat]].kelas}`}>{LENCANA[KEADAAN_BACKUP[backup.tingkat]].teks}</span>
                  {backup.kalimat && <div className="ap-tt-kalimat">{backup.kalimat}</div>}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Jeda diletakkan di sini (dulu di Pemeliharaan): akibatnya — baris kuning "dijeda" — tampil di tabel di atas. */}
      <div style={{ marginTop: 16 }}><KartuJedaTugas onBerubah={() => void muat()} /></div>

      <div className="ap-tt-bawah">
        <div className="ap-card">
          <div className="ap-card-title">Jam kerja</div>
          <p className="ap-tt-teks">
            Server dimatikan di luar jam kerja, jadi keterlambatan hanya dihitung di jam ini. Tanpa itu, semua tugas akan tampil berhenti setiap pagi.
          </p>
          {jk && (
            <>
              <div className="ap-tt-hari" role="group" aria-label="Hari kerja">
                {HARI.map(([n, nama]) => {
                  const aktif = jk.hari.includes(n);
                  return (
                    <button key={n} type="button" className={`ap-tt-chip${aktif ? ' aktif' : ''}`} aria-pressed={aktif}
                      onClick={() => ubahJk({ hari: aktif ? jk.hari.filter((x) => x !== n) : [...jk.hari, n].sort((a, b) => a - b) })}>
                      {nama}
                    </button>
                  );
                })}
              </div>
              <div className="ap-row" style={{ gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <label className="ap-tt-label">Mulai
                  <input className="ap-input" style={{ width: 110 }} type="time" value={jk.mulai} onChange={(e) => ubahJk({ mulai: e.target.value })} />
                </label>
                <label className="ap-tt-label">Selesai
                  <input className="ap-input" style={{ width: 110 }} type="time" value={jk.selesai} onChange={(e) => ubahJk({ selesai: e.target.value })} />
                </label>
                <PrimaButton variant="primary" size="sm" iconLeft={<Save size={12} />} onClick={() => void simpanJamKerja()}
                  disabled={!berubah || simpan || jk.hari.length === 0}>
                  {simpan ? 'MENYIMPAN…' : 'SIMPAN'}
                </PrimaButton>
              </div>
            </>
          )}
        </div>

        <div className="ap-card">
          <div className="ap-card-title">Memeriksa di server</div>
          <p className="ap-tt-teks">
            Tugas berhenti biasanya belum didaftarkan di crontab, atau aplikasinya (PM2) mati saat jadwal jatuh.
            Jalankan di server Ubuntu (panduan instalasi Ubuntu §10.5):
          </p>
          <pre className="ap-tt-kode">{`crontab -l | grep /opt/prima/cron.sh
tail -n 20 /opt/prima/logs/cron.log`}</pre>
          <p className="ap-tt-teks">Tugas yang tidak ada di daftar itu belum terpasang: pasang dengan crontab (§10.3).</p>
        </div>
      </div>
    </div>
  );
}
