'use client';
// Panel daftar tindakan Penjaga Responsif di tab Insiden: pengaturan mode LAPOR/AKTIF + tombol CABUT.
import { useCallback, useEffect, useState } from 'react';
import { Power, RefreshCw, Unlock } from 'lucide-react';
import { toast } from 'sonner';
import PrimaButton from '@/components/ui/PrimaButton';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { fetchJson } from '@/lib/shared/api';
import {
  KODE_DITINDAK, LABEL_JENIS_TINDAKAN,
  type JenisTindakan, type ModeTindakan, type PenjagaTindakanAtur, type StatusTindakan,
} from '@/lib/admin/penjaga-respons-aturan';

interface BarisTindakan {
  id: number; kode: string; insiden_id: number | null; jenis: JenisTindakan;
  sasaran: string; fitur: string | null; alasan: string; mode: ModeTindakan;
  mulai: string; sampai: string; status: StatusTindakan; oleh: string;
  dicabut_pada: string | null;
}
interface Balasan {
  ok: boolean; message?: string; data?: BarisTindakan[];
  atur?: PenjagaTindakanAtur; bawaan?: boolean;
}

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function waktu(w: string | null): string {
  if (!w) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(w);
  return m ? `${m[3]} ${BULAN[Number(m[2]) - 1]} ${m[4]}.${m[5]}` : w;
}

export function PenjagaTindakanPanel() {
  const [rows, setRows] = useState<BarisTindakan[]>([]);
  const [atur, setAtur] = useState<PenjagaTindakanAtur | null>(null);
  const [loading, setLoading] = useState(false);
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState('');

  const muat = useCallback(async () => {
    setLoading(true);
    const j = await fetchJson('/api/admin/penjaga-tindakan') as Balasan;
    setLoading(false);
    if (j.ok && j.data) { setRows(j.data); setAtur(j.atur ?? null); setGalat(''); }
    else setGalat(j.message ?? 'Gagal memuat tindakan Penjaga.');
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- pola muat-awal panel Admin
  useEffect(() => { void muat(); }, [muat]);

  const mode = atur?.mode ?? 'LAPOR';
  const ringkasAturan = atur
    ? KODE_DITINDAK.filter((k) => atur.aturan[k].aktif)
      .map((k) => `${k} ${LABEL_JENIS_TINDAKAN[atur.aturan[k].jenis].toLowerCase()} ${atur.aturan[k].lamaMenit}m`)
      .join(' · ')
    : '';

  async function ubahMode() {
    if (!atur) return;
    const ke: ModeTindakan = mode === 'AKTIF' ? 'LAPOR' : 'AKTIF';
    const ya = await confirmDialog({
      title: ke === 'AKTIF' ? 'Aktifkan mode AKTIF?' : 'Kembalikan ke mode LAPOR?',
      message: ke === 'AKTIF'
        ? 'Mode AKTIF membuat Penjaga benar-benar memblokir IP, mengunci akun, memaksa logout, dan menahan fitur sementara (bawaan 15–30 menit) untuk dugaan A1b, A2, A4, A5, A6. Setiap tindakan tercatat dan bisa dicabut.'
        : 'Mode LAPOR hanya mencatat rencana; tidak ada tindakan yang dieksekusi.',
      confirmLabel: ke === 'AKTIF' ? 'Aktifkan mode AKTIF' : 'Pakai mode LAPOR',
    });
    if (!ya) return;
    setSibuk(true);
    const j = await fetchJson('/api/admin/penjaga-tindakan', {
      method: 'PUT',
      body: JSON.stringify({ tindakan: { ...atur, mode: ke } }),
    });
    setSibuk(false);
    if (!j.ok) { toast.error(j.message ?? 'Gagal mengubah mode.'); return; }
    toast.success(ke === 'AKTIF' ? 'Mode AKTIF dipasang.' : 'Mode LAPOR dipasang.');
    void muat();
  }

  async function cabut(b: BarisTindakan) {
    const ya = await confirmDialog({
      title: `Cabut tindakan #${b.id}?`,
      message: `Tindakan ${LABEL_JENIS_TINDAKAN[b.jenis] ?? b.jenis} untuk ${b.sasaran} akan dihentikan. Blokir IP dicabut dan kunci akun dibuka; sesi yang sudah diputus tidak bisa dihidupkan lagi.`,
      confirmLabel: 'Cabut tindakan',
    });
    if (!ya) return;
    setSibuk(true);
    const j = await fetchJson(`/api/admin/penjaga-tindakan?id=${b.id}`, { method: 'DELETE' });
    setSibuk(false);
    if (!j.ok) { toast.error(j.message ?? 'Gagal mencabut tindakan.'); return; }
    toast.success(`Tindakan #${b.id} dicabut.`);
    void muat();
  }

  return (
    <div className="ap-card" style={{ marginBottom: 16 }}>
      <div className="ap-pm-kepala">
        <div className="ap-card-title" style={{ margin: 0 }}>TINDAKAN PENJAGA RESPONSIF</div>
        <div className="ap-row" style={{ gap: 6 }}>
          {atur && (
            <PrimaButton
              variant={mode === 'AKTIF' ? 'ghost' : 'danger'} size="sm" iconLeft={<Power size={12} />}
              disabled={sibuk} onClick={() => void ubahMode()}
            >
              {mode === 'AKTIF' ? 'KEMBALIKAN KE LAPOR' : 'AKTIFKAN MODE AKTIF'}
            </PrimaButton>
          )}
          <PrimaButton variant="ghost" size="sm" iconLeft={<RefreshCw size={12} />} disabled={loading} onClick={() => void muat()}>
            {loading ? 'MEMUAT…' : 'MUAT ULANG'}
          </PrimaButton>
        </div>
      </div>
      <p className="ap-tt-teks">
        Penjaga Responsif mengubah dugaan berbahaya menjadi tindakan sementara yang tercatat. Mode{' '}
        <b>{mode === 'LAPOR' ? 'LAPOR' : 'AKTIF'}</b>
        {mode === 'LAPOR'
          ? ': mesin hanya mencatat rencana, belum memblokir atau mengunci apa pun.'
          : ': mesin mengeksekusi tindakan sementara (blokir IP, kunci akun, paksa logout, tahan fitur) sesuai aturan aktif.'}
        {ringkasAturan && <> Rencana aturan aktif: <span className="mono">{ringkasAturan}</span>.</>}
      </p>
      {galat && <div className="ap-sk-ingat">{galat}</div>}
      {rows.length > 0 && (
        <div className="ap-table-wrap">
          <table className="ap-table ap-tt-tabel">
            <thead><tr><th>WAKTU</th><th>ATURAN</th><th>TINDAKAN</th><th>SASARAN</th><th>ALASAN</th><th>STATUS</th><th /></tr></thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id}>
                  <td className="mono" data-label="Waktu">{waktu(b.mulai)}<div className="ap-tt-ep">sampai {waktu(b.sampai)}</div></td>
                  <td><div className="ap-tt-nama">{b.kode}</div><div className="ap-tt-ep">dugaan #{b.insiden_id ?? '—'}</div></td>
                  <td data-label="Tindakan">
                    <div className="ap-tt-nama">{LABEL_JENIS_TINDAKAN[b.jenis] ?? b.jenis}</div>
                    <div className="ap-tt-ep mono">{b.jenis}</div>
                  </td>
                  <td className="mono" data-label="Sasaran">
                    {b.sasaran}
                    {b.fitur && <div className="ap-tt-ep">fitur {b.fitur}</div>}
                  </td>
                  <td style={{ fontSize: 11 }} data-label="Alasan">{b.alasan}</td>
                  <td data-label="Status">
                    <span className={`ap-badge ${b.status === 'RENCANA' ? 'badge-yellow' : b.status === 'AKTIF' ? 'badge-red' : 'badge-gray'}`}>
                      {b.status}
                    </span>
                    <div className="ap-tt-ep">{b.mode}{b.oleh ? ` · ${b.oleh}` : ''}</div>
                    {b.dicabut_pada && <div className="ap-tt-ep">dicabut {waktu(b.dicabut_pada)}</div>}
                  </td>
                  <td>
                    {(b.status === 'RENCANA' || b.status === 'AKTIF') && (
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
      {rows.length === 0 && !loading && !galat && (
        <div className="ap-pm-bersih">
          Belum ada tindakan. Penjaga Responsif mencatat rencana atau menjalankan tindakan sesudah cron Penjaga menemukan dugaan yang bisa ditindak.
        </div>
      )}
    </div>
  );
}
