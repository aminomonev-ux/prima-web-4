'use client';

import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import PrimaButton from '@/components/ui/PrimaButton';
import type { PasanganKartu } from '@/lib/iki/pasangkan-renaksi';
import type { CalonMirip } from '@/lib/iki/similaritas';
import type { RenaksiRingkas } from '@/lib/iki/cek-renaksi';

interface Props {
  kartu: PasanganKartu;
  renaksi: readonly RenaksiRingkas[];
  terpakai: ReadonlySet<number>;
  /** Calon mirip dari kartu; ditaruh di atas daftar dengan label "Mirip". */
  mirip?: readonly CalonMirip[];
  onPilih: (renaksi_id: number) => void;
  onTutup: () => void;
}

/** Dialog pemilih baris Renaksi manual — hanya menawarkan `kartu.calon`, baris terpakai dimatikan. */
export default function PilihBarisRenaksi({ kartu, renaksi, terpakai, mirip, onPilih, onTutup }: Props) {
  const [cari, setCari] = useState('');
  const [pilihan, setPilihan] = useState<number | null>(null);
  const daftarMirip = useMemo(() => mirip ?? kartu.mirip ?? [], [mirip, kartu.mirip]);

  const kandidat = useMemo(() => {
    const q = cari.trim().toLowerCase();
    const urutMirip = new Map(daftarMirip.map((m, i) => [m.renaksi_id, { m, i }]));
    return renaksi
      .filter(r => kartu.calon.includes(r.renaksi_id))
      .filter(r => !q || [r.rhk, r.indikator, r.nama, r.level].join(' ').toLowerCase().includes(q))
      .sort((a, b) => {
        const ma = urutMirip.get(a.renaksi_id);
        const mb = urutMirip.get(b.renaksi_id);
        if (ma && mb) return ma.i - mb.i;
        if (ma) return -1;
        if (mb) return 1;
        return 0;
      });
  }, [renaksi, kartu.calon, cari, daftarMirip]);

  const bisaPilih = pilihan != null && !terpakai.has(pilihan);

  return (
    <div className="iki-cek-dialog-bg" onClick={onTutup}>
      <div className="iki-cek-dialog" role="dialog" aria-modal="true" aria-labelledby="iki-cek-pilih-judul" onClick={e => e.stopPropagation()}>
        <div className="iki-cek-dialog-head">
          <div>
            <h2 id="iki-cek-pilih-judul">Pilih baris Renaksi</h2>
            <p>Kartu {kartu.kartu.kode}: {kartu.kartu.rhk}</p>
          </div>
          <button type="button" className="iki-cek-x" onClick={onTutup} aria-label="Tutup pemilih baris">
            <X size={16} />
          </button>
        </div>
        <div className="iki-cek-dialog-body">
          <p className="iki-cek-note">
            Calon baris di bawah RHK atasan yang sama (tingkat sudah disaring). Baris yang sudah dimiliki kartu lain tidak bisa dipilih.
          </p>
          <label className="iki-cek-search">
            <Search size={15} />
            <input value={cari} onChange={e => setCari(e.target.value)} placeholder="Cari RHK, indikator, atau nama…" />
          </label>
          <div className="iki-cek-pick-list">
            {kandidat.length === 0 ? (
              <p className="iki-cek-empty-note">Tidak ada baris Renaksi yang cocok.</p>
            ) : kandidat.map(r => {
              const dipakai = terpakai.has(r.renaksi_id);
              const infoMirip = daftarMirip.find(m => m.renaksi_id === r.renaksi_id);
              return (
                <label key={r.renaksi_id} className={`iki-cek-pick-row${dipakai ? ' dipakai' : ''}${pilihan === r.renaksi_id ? ' on' : ''}`}>
                  <input
                    type="radio"
                    name="iki-cek-baris-renaksi"
                    value={r.renaksi_id}
                    disabled={dipakai}
                    checked={pilihan === r.renaksi_id}
                    onChange={() => setPilihan(r.renaksi_id)}
                  />
                  <span>
                    <b>Baris #{r.renaksi_id} · {r.level}</b>
                    {infoMirip && <em> · Mirip {Math.round(infoMirip.skor * 100)}% — {infoMirip.alasan.join('; ')}</em>}
                    {dipakai && <em> · sudah dipakai kartu lain</em>}
                    <span className="iki-cek-pick-meta">{r.rhk} — {r.indikator} · target {r.target_tahunan}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </div>
        <div className="iki-cek-dialog-foot">
          <PrimaButton variant="ghost" onClick={onTutup}>Batal</PrimaButton>
          <PrimaButton variant="primary" disabled={!bisaPilih} onClick={() => { if (bisaPilih && pilihan != null) onPilih(pilihan); }}>
            Pakai baris ini
          </PrimaButton>
        </div>
      </div>
    </div>
  );
}
