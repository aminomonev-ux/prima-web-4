'use client';

import { useCallback, useEffect, useState } from 'react';
import { FileSpreadsheet, FileText, RefreshCw, X } from 'lucide-react';
import { toast } from 'sonner';
import PrimaButton from '@/components/ui/PrimaButton';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { bolehBatalkanFinal } from '@/lib/constants';
import type { LaporanCek } from '@/lib/iki/cek-renaksi';
import {
  pulihkanVersiCek, unduhLaporanCek, type BarisHasilTerap,
} from './_lib/cek-renaksi-klien';
import CekRenaksiLaporan from './_components/CekRenaksiLaporan';
import CekRenaksiPerDokumen from './_components/CekRenaksiPerDokumen';

interface Props {
  tahun: string;
  role: string;
  onClose: () => void;
}

function teksHasil(h: BarisHasilTerap): string {
  if (h.status === 'berhasil') return `${h.nama}: ${h.samakan ?? 0} disamakan, ${h.tautkan ?? 0} ditautkan.`;
  if (h.status === 'bentrok') return `${h.nama}: versi bentrok — muat ulang laporan.`;
  if (h.status === 'terkunci') return `${h.nama}: dokumen FINAL terkunci.`;
  return `${h.nama}: ${h.pesan ?? 'pilihan ditolak.'}`;
}

/** Panel beranda: memuat laporan cek IKI vs Renaksi satu tahun lewat GET, lalu meneruskannya ke tampilan. */
export default function CekRenaksiPanel({ tahun, role, onClose }: Props) {
  const [memuat, setMemuat] = useState(true);
  const [laporan, setLaporan] = useState<LaporanCek | null>(null);
  const [galat, setGalat] = useState('');
  const [putaran, setPutaran] = useState(0);
  const [tampilan, setTampilan] = useState<'laporan' | 'dokumen'>('laporan');
  const [aktifId, setAktifId] = useState<number | null>(null);
  const [hasilTerakhir, setHasilTerakhir] = useState<BarisHasilTerap[] | null>(null);
  const [mengunduh, setMengunduh] = useState(false);
  const [sibukUndo, setSibukUndo] = useState<number | null>(null);
  const bolehBatal = bolehBatalkanFinal(role);

  const muat = useCallback(async () => {
    setMemuat(true);
    setGalat('');
    try {
      const res = await fetch(`/api/iki/cek-renaksi?tahun=${encodeURIComponent(tahun)}`);
      let json: { ok?: boolean; message?: string } & Partial<LaporanCek> = {};
      try { json = await res.json(); } catch { /* bukan JSON */ }
      if (!res.ok || !json.ok || !json.dokumen || !json.ringkas || !json.renaksi) {
        setGalat(json.message ?? 'Gagal memuat laporan cek.');
        setLaporan(null);
        return;
      }
      setLaporan({
        tahun: json.tahun ?? tahun,
        dokumen: json.dokumen,
        ringkas: json.ringkas,
        renaksi: json.renaksi,
      });
      setPutaran(p => p + 1);
    } catch {
      setGalat('Gagal terhubung ke server.');
      setLaporan(null);
    } finally {
      setMemuat(false);
    }
  }, [tahun]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- pola muat-awal dari server
  useEffect(() => { void muat(); }, [muat]);

  async function unduh(format: 'xlsx' | 'pdf') {
    setMengunduh(true);
    try {
      const jawab = await unduhLaporanCek(tahun, format);
      if (!jawab.ok) toast.error(jawab.message ?? 'Gagal mengunduh laporan cek.');
    } finally {
      setMengunduh(false);
    }
  }

  async function batalkanHasil(h: BarisHasilTerap) {
    if (!h.versi_id || h.versi_id <= 0) return;
    const ya = await confirmDialog({
      title: 'Batalkan hasil terapkan?',
      message: `Kembalikan isi ${h.nama} ke keadaan sebelum Cek Renaksi diterapkan? Riwayat versi tetap tersimpan.`,
      confirmLabel: 'Batalkan hasil',
      variant: 'danger',
    });
    if (!ya) return;
    setSibukUndo(h.dokumen_id);
    try {
      const jawab = await pulihkanVersiCek(h.dokumen_id, h.versi_id);
      if (!jawab.ok) {
        toast.error(jawab.message ?? 'Gagal membatalkan hasil.');
        return;
      }
      toast.success(`${h.nama} dikembalikan ke isi sebelumnya.`);
      setHasilTerakhir(prev => (prev ?? []).filter(x => x.dokumen_id !== h.dokumen_id));
      await muat();
    } finally {
      setSibukUndo(null);
    }
  }

  return (
    <div className="iki-cek-overlay" onClick={() => !memuat && onClose()}>
      <div className="iki-cek-panel" onClick={e => e.stopPropagation()}>
        <header className="iki-cek-head">
          <div>
            <h2 className="iki-cek-title">Cek isian vs Renaksi {tahun}</h2>
            <p className="iki-cek-sub">Pasangkan kartu IKI ke Renaksi menurut isi dan tingkat jabatan; CUSTOM lewat peran kolom.</p>
          </div>
          <div className="iki-cek-head-actions">
            <div className="iki-cek-seg" role="group" aria-label="Tampilan cek">
              <button type="button" className={tampilan === 'laporan' ? 'on' : ''} aria-pressed={tampilan === 'laporan'}
                onClick={() => setTampilan('laporan')}>Laporan</button>
              <button type="button" className={tampilan === 'dokumen' ? 'on' : ''} aria-pressed={tampilan === 'dokumen'}
                onClick={() => setTampilan('dokumen')}>Per dokumen</button>
            </div>
            <PrimaButton variant="ghost" size="sm" iconLeft={<FileSpreadsheet size={14} />}
              disabled={mengunduh || !laporan} onClick={() => void unduh('xlsx')}>
              Excel
            </PrimaButton>
            <PrimaButton variant="ghost" size="sm" iconLeft={<FileText size={14} />}
              disabled={mengunduh || !laporan} onClick={() => void unduh('pdf')}>
              PDF
            </PrimaButton>
            <PrimaButton variant="ghost" size="sm" iconLeft={<RefreshCw size={14} />} disabled={memuat} onClick={() => void muat()}>
              Muat ulang
            </PrimaButton>
            <button type="button" className="iki-cek-x" onClick={onClose} aria-label="Tutup panel cek">
              <X size={16} />
            </button>
          </div>
        </header>
        {hasilTerakhir && hasilTerakhir.length > 0 && (
          <div className="iki-cek-hasil" role="status" aria-label="Hasil terapkan">
            <div className="iki-cek-hasil-head">
              <b>Hasil terapkan {tahun}</b>
              <button type="button" className="iki-cek-linkish" onClick={() => setHasilTerakhir(null)}>Tutup</button>
            </div>
            <ul className="iki-cek-hasil-list">
              {hasilTerakhir.map(h => (
                <li key={h.dokumen_id} className={`iki-cek-hasil-item ${h.status}`}>
                  <span>{teksHasil(h)}</span>
                  {h.status === 'berhasil' && h.versi_id != null && h.versi_id > 0 && (
                    <button type="button" className="iki-cek-linkish" disabled={sibukUndo === h.dokumen_id}
                      onClick={() => void batalkanHasil(h)}>
                      {sibukUndo === h.dokumen_id ? 'Memulihkan…' : 'Batalkan'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="iki-cek-body">
          {memuat && !laporan ? (
            <div className="iki-cek-status">Memuat laporan cek…</div>
          ) : galat ? (
            <div className="iki-cek-status iki-cek-status-galat">
              <p>{galat}</p>
              <PrimaButton variant="primary" size="sm" onClick={() => void muat()}>Coba lagi</PrimaButton>
            </div>
          ) : laporan ? (
            tampilan === 'laporan' ? (
              <CekRenaksiLaporan
                key={`${laporan.tahun}:${putaran}`}
                laporan={laporan}
                bolehBatalkanFinal={bolehBatal}
                onMuatUlang={() => void muat()}
                onHasil={setHasilTerakhir}
              />
            ) : (
              <CekRenaksiPerDokumen
                key={`${laporan.tahun}:${putaran}`}
                laporan={laporan}
                bolehBatalkanFinal={bolehBatal}
                onMuatUlang={() => void muat()}
                onTutup={onClose}
                aktifId={aktifId}
                onAktif={setAktifId}
                onHasil={setHasilTerakhir}
              />
            )
          ) : null}
        </div>
      </div>
    </div>
  );
}
