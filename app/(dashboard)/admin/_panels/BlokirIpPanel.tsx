'use client';
// Panel blokir IP di tab Insiden: blokir otomatis sesudah ambang gagal login + blokir manual SA.
import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldBan, Unlock } from 'lucide-react';
import { toast } from 'sonner';
import PrimaButton from '@/components/ui/PrimaButton';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { fetchJson } from '@/lib/shared/api';

interface BarisBlokir {
  id: number; ip: string; alasan: string; sumber: 'OTOMATIS' | 'MANUAL';
  sampai: string | null; oleh: string | null; created_at: string; dicabut_pada: string | null;
}
interface Balasan { ok: boolean; message?: string; data?: BarisBlokir[] }

const aktif = (b: BarisBlokir) => !b.dicabut_pada && (!b.sampai || new Date(b.sampai.replace(' ', 'T')).getTime() > Date.now());

export function BlokirIpPanel() {
  const [rows, setRows] = useState<BarisBlokir[]>([]);
  const [loading, setLoading] = useState(false);
  const [ip, setIp] = useState('');
  const [alasan, setAlasan] = useState('');
  const [lama, setLama] = useState('60');
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState('');

  const muat = useCallback(async () => {
    setLoading(true);
    const j = await fetchJson('/api/admin/ip-blokir') as Balasan;
    setLoading(false);
    if (j.ok && j.data) { setRows(j.data); setGalat(''); }
    else setGalat(j.message ?? 'Gagal memuat daftar blokir IP.');
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- pola muat-awal panel Admin
  useEffect(() => { void muat(); }, [muat]);

  async function blokirManual() {
    if (!ip.trim() || alasan.trim().length < 4) { toast.error('Isi alamat IP dan alasan (minimal 4 huruf).'); return; }
    setSibuk(true);
    const j = await fetchJson('/api/admin/ip-blokir', {
      method: 'POST',
      body: JSON.stringify({ ip: ip.trim(), alasan: alasan.trim(), lamaMenit: lama === '' ? null : Number(lama) }),
    });
    setSibuk(false);
    if (!j.ok) { toast.error(j.message ?? 'Gagal memblokir IP.'); return; }
    toast.success(`IP ${ip.trim()} diblokir.`);
    setIp(''); setAlasan('');
    void muat();
  }

  async function cabut(b: BarisBlokir) {
    const ya = await confirmDialog({
      title: `Cabut blokir ${b.ip}?`,
      message: `Blokir ini berasal dari ${b.sumber.toLowerCase()}: ${b.alasan}. Setelah dicabut, alamat itu bisa mengakses PRIMA lagi.`,
      confirmLabel: 'Cabut blokir',
    });
    if (!ya) return;
    setSibuk(true);
    const j = await fetchJson(`/api/admin/ip-blokir?id=${b.id}`, { method: 'DELETE' });
    setSibuk(false);
    if (!j.ok) { toast.error(j.message ?? 'Gagal mencabut blokir.'); return; }
    toast.success(`Blokir ${b.ip} dicabut.`);
    void muat();
  }

  return (
    <div className="ap-card" style={{ marginBottom: 16 }}>
      <div className="ap-pm-kepala">
        <div className="ap-card-title" style={{ margin: 0 }}>BLOKIR IP</div>
        <PrimaButton variant="ghost" size="sm" iconLeft={<RefreshCw size={12} />} disabled={loading} onClick={() => void muat()}>
          {loading ? 'MEMUAT…' : 'MUAT ULANG'}
        </PrimaButton>
      </div>
      <p className="ap-tt-teks">
        Alamat IP yang gagal login berulang diblokir otomatis, dan aksesnya ditolak sebelum kata sandi diperiksa. Alamat IP hanya terbaca bila
        <b> TRUST_PROXY_HEADERS=true</b> dan aplikasi hanya dicapai lewat Cloudflare Tunnel/Nginx. Alamat yang sedang dipakai sesi aktif Super Admin
        atau terdaftar di <span className="mono">blokir_ip_atur.dikecualikan</span> tidak bisa diblokir.
      </p>
      <div className="ap-row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 12 }}>
        <label className="ap-tt-label">Alamat IP
          <input className="ap-input" style={{ width: 170 }} value={ip} onChange={(e) => setIp(e.target.value)} placeholder="mis. 10.67.43.25" />
        </label>
        <label className="ap-tt-label">Alasan
          <input className="ap-input" style={{ width: 240 }} value={alasan} onChange={(e) => setAlasan(e.target.value)} placeholder="mis. percobaan login berulang" />
        </label>
        <label className="ap-tt-label">Lama (menit)
          <input className="ap-input" style={{ width: 80 }} type="number" min={1} max={43200} value={lama} onChange={(e) => setLama(e.target.value)} />
        </label>
        <PrimaButton variant="danger" size="sm" iconLeft={<ShieldBan size={12} />} disabled={sibuk} onClick={() => void blokirManual()}>
          BLOKIR
        </PrimaButton>
      </div>
      {galat && <div className="ap-sk-ingat">{galat}</div>}
      {rows.length > 0 && (
        <div className="ap-table-wrap">
          <table className="ap-table ap-tt-tabel">
            <thead><tr><th>IP</th><th>ALASAN</th><th>SUMBER</th><th>BERAKHIR</th><th>STATUS</th><th /></tr></thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id}>
                  <td className="mono">{b.ip}</td>
                  <td>{b.alasan}</td>
                  <td>{b.sumber}{b.oleh ? ` · ${b.oleh}` : ''}</td>
                  <td className="mono" data-label="Berakhir">{b.sampai ?? 'sampai dicabut'}</td>
                  <td data-label="Status">
                    <span className={`ap-badge ${aktif(b) ? 'badge-red' : 'badge-gray'}`}>
                      {aktif(b) ? 'DIBLOKIR' : b.dicabut_pada ? 'DICABUT' : 'KEDALUWARSA'}
                    </span>
                  </td>
                  <td>
                    {aktif(b) && (
                      <PrimaButton variant="ghost" size="sm" iconLeft={<Unlock size={12} />} disabled={sibuk} onClick={() => void cabut(b)}>
                        CABUT
                      </PrimaButton>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length === 0 && !loading && !galat && <div className="ap-pm-bersih">Belum ada alamat IP yang diblokir.</div>}
    </div>
  );
}
