'use client';
// Menu IP Server (Admin Panel → Aplikasi & Sistem): catatan IP publik server + tombol Cek IP
// yang selalu meminta passphrase Super Admin. Manual saja — tidak ada cron.
import { useCallback, useEffect, useState } from 'react';
import { Globe, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import PrimaButton from '@/components/ui/PrimaButton';
import { fetchJson } from '@/lib/shared/api';
import type { CatatanIpServer } from '@/lib/admin/ip-server';

interface BalasanMuat {
  ok: boolean; message?: string;
  data?: { catatan: CatatanIpServer | null; sumber: string };
}

interface BalasanCek {
  ok: boolean; message?: string;
  data?: { catatan: CatatanIpServer; berubah: boolean; sebelumnya: string | null };
}

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function waktu(w: string | null | undefined): string {
  if (!w) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(w);
  return m ? `${m[3]} ${BULAN[Number(m[2]) - 1]} ${m[1]} ${m[4]}.${m[5]}` : w;
}

export function IpServerPanel() {
  const [catatan, setCatatan] = useState<CatatanIpServer | null>(null);
  const [sumber, setSumber] = useState('');
  const [loading, setLoading] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState('');

  const muat = useCallback(async () => {
    setLoading(true);
    const j = await fetchJson('/api/admin/ip-server') as BalasanMuat;
    setLoading(false);
    if (j.ok && j.data) {
      setCatatan(j.data.catatan);
      setSumber(j.data.sumber);
      setGalat('');
    } else {
      setGalat(j.message ?? 'Gagal memuat catatan IP server.');
    }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- pola muat-awal panel Admin
  useEffect(() => { void muat(); }, [muat]);

  async function cekIp(e: React.FormEvent) {
    e.preventDefault();
    if (!passphrase.trim()) { toast.error('Passphrase Super Admin wajib diisi untuk Cek IP.'); return; }
    setSibuk(true);
    setGalat('');
    const j = await fetchJson('/api/admin/ip-server', {
      method: 'POST', body: JSON.stringify({ passphrase }),
    }) as BalasanCek;
    setSibuk(false);
    setPassphrase('');
    if (!j.ok || !j.data) { setGalat(j.message ?? 'Gagal mengecek IP server.'); return; }
    const { catatan: baru, berubah, sebelumnya } = j.data;
    setCatatan(baru);
    if (berubah) toast.success(`IP server berubah: ${sebelumnya ?? '—'} → ${baru.ip}`);
    else if (!sebelumnya) toast.success(`IP server tercatat: ${baru.ip}`);
    else toast.success(`IP server belum berubah (${baru.ip}).`);
  }

  const riwayat = catatan?.riwayat ?? [];

  return (
    <div>
      <div className="ap-pm-kepala">
        <div className="ap-section-title" style={{ margin: 0, border: 'none', padding: 0 }}>IP SERVER</div>
        <PrimaButton variant="ghost" size="sm" iconLeft={<RefreshCw size={12} />} disabled={loading} onClick={() => void muat()}>
          {loading ? 'MEMUAT…' : 'MUAT ULANG'}
        </PrimaButton>
      </div>

      <div className="ap-card" style={{ marginBottom: 16 }}>
        <div className="ap-card-title" style={{ marginBottom: 10 }}>
          <Globe size={14} /> IP PUBLIK SERVER
        </div>
        <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 26, fontWeight: 700, color: 'var(--ap-fg)', letterSpacing: 0.5, marginBottom: 12 }}>
          {catatan?.ip ?? 'Belum pernah dicek'}
        </div>
        <div className="ap-grid4" style={{ marginBottom: 14 }}>
          <div>
            <div className="ap-tt-ep">TERAKHIR DICEK</div>
            <div className="ap-tt-nama">{waktu(catatan?.dicek_pada)}</div>
          </div>
          <div>
            <div className="ap-tt-ep">TERAKHIR BERUBAH</div>
            <div className="ap-tt-nama">{waktu(catatan?.berubah_pada)}</div>
          </div>
          <div>
            <div className="ap-tt-ep">DICEK OLEH</div>
            <div className="ap-tt-nama">{catatan?.oleh ?? '—'}</div>
          </div>
        </div>

        <p className="ap-tt-teks">
          Server berada di belakang NAT, jadi IP publik dibaca dengan bertanya ke layanan luar dari server
          (<span className="mono">{sumber || 'Cloudflare trace'}</span>). Pemeriksaan hanya manual lewat tombol di bawah
          dan selalu meminta passphrase Super Admin. Catatan ini hanya informasi — tidak mengubah daftar pengecualian blokir IP.
        </p>

        <form onSubmit={(e) => void cekIp(e)} className="ap-row" style={{ alignItems: 'flex-end', gap: 8 }}>
          <label className="ap-tt-label" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4, flex: '1 1 220px', maxWidth: 320 }}>
            Passphrase Super Admin
            <input
              className="ap-input" type="password" autoComplete="current-password"
              value={passphrase} onChange={(e) => setPassphrase(e.target.value)} placeholder="Wajib tiap kali Cek IP"
            />
          </label>
          <PrimaButton type="submit" variant="primary" iconLeft={<RefreshCw size={13} />} disabled={sibuk || !passphrase.trim()}>
            {sibuk ? 'MENGECEK…' : 'CEK IP'}
          </PrimaButton>
        </form>

        {galat && <div className="ap-sk-ingat" style={{ marginTop: 12 }}>{galat}</div>}
      </div>

      <div className="ap-card">
        <div className="ap-card-title">RIWAYAT PERUBAHAN IP</div>
        {riwayat.length > 0 ? (
          <div className="ap-table-wrap">
            <table className="ap-table ap-tt-tabel">
              <thead><tr><th>WAKTU</th><th>ALAMAT IP</th><th>OLEH</th></tr></thead>
              <tbody>
                {riwayat.map((r, i) => (
                  <tr key={`${r.pada}:${r.ip}:${i}`}>
                    <td className="mono" data-label="Waktu">{waktu(r.pada)}</td>
                    <td className="mono" data-label="Alamat IP">{r.ip}</td>
                    <td data-label="Oleh">{r.oleh}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="ap-pm-bersih">
            Belum ada riwayat. Tekan Cek IP untuk mencatat IP publik server saat ini.
          </div>
        )}
      </div>
    </div>
  );
}
