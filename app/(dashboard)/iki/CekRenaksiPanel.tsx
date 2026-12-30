'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import PrimaButton from '@/components/ui/PrimaButton';
import { bolehBatalkanFinal } from '@/lib/constants';
import type { LaporanCek } from '@/lib/iki/cek-renaksi';
import CekRenaksiLaporan from './_components/CekRenaksiLaporan';
import CekRenaksiPerDokumen from './_components/CekRenaksiPerDokumen';
import { kirimTerapkanCek } from './_lib/cek-renaksi-klien';

interface Props {
  tahun: string;
  role: string;
  onClose: () => void;
}

/** Panel beranda: memuat laporan cek IKI vs Renaksi satu tahun lewat GET, lalu meneruskannya ke tampilan. */
export default function CekRenaksiPanel({ tahun, role, onClose }: Props) {
  const [memuat, setMemuat] = useState(true);
  const [laporan, setLaporan] = useState<LaporanCek | null>(null);
  const [galat, setGalat] = useState('');
  const [putaran, setPutaran] = useState(0);
  const [tampilan, setTampilan] = useState<'laporan' | 'dokumen'>('laporan');

  const muat = useCallback(async () => {
    setMemuat(true);
    setGalat('');
    try {
      const res = await fetch(`/api/iki/cek-renaksi?tahun=${encodeURIComponent(tahun)}`);
      let json: { ok?: boolean; message?: string } & Partial<LaporanCek> = {};
      try { json = await res.json(); } catch { /* bukan JSON */ }
      if (!res.ok || !json.ok || !json.dokumen) {
        setGalat(json.message ?? 'Gagal memuat laporan cek.');
        setLaporan(null);
        return;
      }
      setLaporan({
        tahun: json.tahun ?? tahun,
        dokumen: json.dokumen,
        ringkas: json.ringkas ?? {
          dokumen: 0, draft: 0, final: 0, kartu: 0, cocok: 0, belum_tertaut: 0,
          beda: 0, tidak_ketemu: 0, ambigu: 0, tingkat_belum_pasti: 0, peran_belum_ditandai: 0,
        },
        renaksi: json.renaksi ?? [],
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
            <PrimaButton variant="ghost" size="sm" iconLeft={<RefreshCw size={14} />} disabled={memuat} onClick={() => void muat()}>
              Muat ulang
            </PrimaButton>
            <button type="button" className="iki-cek-x" onClick={onClose} aria-label="Tutup panel cek">
              <X size={16} />
            </button>
          </div>
        </header>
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
                bolehBatalkanFinal={bolehBatalkanFinal(role)}
                onMuatUlang={() => void muat()}
                onTerapkan={(dokumen) => kirimTerapkanCek(tahun, dokumen)}
              />
            ) : (
              <CekRenaksiPerDokumen
                key={`${laporan.tahun}:${putaran}`}
                laporan={laporan}
                bolehBatalkanFinal={bolehBatalkanFinal(role)}
                onMuatUlang={() => void muat()}
                onTutup={onClose}
              />
            )
          ) : null}
        </div>
      </div>
    </div>
  );
}
