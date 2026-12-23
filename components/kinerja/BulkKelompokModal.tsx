'use client';

import { useMemo, useState } from 'react';
import { Tags } from 'lucide-react';
import PrimaButton from '@/components/ui/PrimaButton';
import { fmtNumDisplay as fmtNum } from '@/lib/shared/utils';
import { uiTheme } from '@/lib/theme';
import {
  JENIS_KELOMPOK_BELANJA, LABEL_JENIS_KELOMPOK_BELANJA,
  pecahKataKunci, rinciKecocokanKelompok, saranSubJenisKelompok,
  type JenisKelompokBelanja, type KelompokBelanjaRingkas, type ModeCocokKelompok,
} from '@/lib/kinerja/kelompok-belanja';
import type { SskRow } from '@/app/(dashboard)/kinerja/_types';

interface Props {
  rows: SskRow[];
  kelompok: KelompokBelanjaRingkas[];
  isLight?: boolean;
  onTerapkan: (id: number, indeks: number[]) => void;
  onClose: () => void;
}

const MODE: { id: ModeCocokKelompok; label: string }[] = [
  { id: 'rekening', label: 'Rekening Belanja' },
  { id: 'uraian', label: 'Uraian SSK' },
  { id: 'keduanya', label: 'Keduanya (salah satu cocok)' },
];

export default function BulkKelompokModal({ rows, kelompok, isLight = false, onTerapkan, onClose }: Props) {
  const t = uiTheme(isLight);
  const cSurface = t.card;
  const cBorder = isLight ? 'rgba(139,92,246,.18)' : '#0C447C';
  const cInputBorder = isLight ? 'rgba(139,92,246,.25)' : '#0C447C';
  const cTextPrimary = t.text;
  const cTextSub = t.textSub;
  const lblStyle: React.CSSProperties = {
    display: 'block', fontSize: '11px', fontWeight: 700, color: t.textSubAlt,
    textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: '5px',
  };
  const selStyle: React.CSSProperties = {
    width: '100%', border: `1.5px solid ${cInputBorder}`, borderRadius: '9px', padding: '8px 11px',
    fontSize: '13px', color: cTextPrimary, background: t.input, boxSizing: 'border-box',
  };

  const awalJenis = JENIS_KELOMPOK_BELANJA.find(j => kelompok.some(k => k.jenis === j)) ?? 'PEGAWAI';
  const [jenis, setJenis] = useState<JenisKelompokBelanja>(awalJenis);
  const [subId, setSubId] = useState<number | ''>(() => kelompok.find(k => k.jenis === awalJenis)?.id ?? '');
  const [mode, setMode] = useState<ModeCocokKelompok>('rekening');
  const [cari, setCari] = useState('');
  const [hanyaBelum, setHanyaBelum] = useState(true);

  const opsiSub = useMemo(() => kelompok.filter(k => k.jenis === jenis), [kelompok, jenis]);
  const rinci = useMemo(
    () => rinciKecocokanKelompok(rows, { cari, mode, hanyaBelum, kelompok }),
    [rows, cari, mode, hanyaBelum, kelompok],
  );
  const cocok = rinci.dipilih;
  const paguCocok = useMemo(() => cocok.reduce((s, i) => s + (rows[i]?.pagu || 0), 0), [cocok, rows]);
  const contoh = cocok.slice(0, 5).map(i => rows[i]?.uraian || rows[i]?.uraian_ssk || '(tanpa nama)');
  const kataAda = useMemo(() => pecahKataKunci(cari).length > 0, [cari]);
  const saranSub = useMemo(() => saranSubJenisKelompok(kelompok, cari), [kelompok, cari]);
  const target = opsiSub.find(k => k.id === Number(subId)) ?? null;

  function gantiJenis(j: JenisKelompokBelanja) {
    setJenis(j);
    setSubId(kelompok.find(k => k.jenis === j)?.id ?? '');
  }

  function pakaiSaran(k: KelompokBelanjaRingkas) {
    setJenis(k.jenis);
    setSubId(k.id);
  }

  function terapkan() {
    if (subId === '' || cocok.length === 0) return;
    onTerapkan(Number(subId), cocok);
  }

  return (
    <div role="dialog" aria-modal="true" onClick={onClose}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div onClick={e => e.stopPropagation()}
        style={{ background: cSurface, border: `1px solid ${cBorder}`, borderRadius: '14px', padding: '20px', maxWidth: '520px', width: '100%', maxHeight: '90vh', overflowY: 'auto', boxShadow: t.shadow }}>
        <div style={{ fontSize: '15px', fontWeight: 800, color: cTextPrimary, marginBottom: '6px' }}>
          <Tags size="1em" style={{ marginRight: '8px', display: 'inline', verticalAlign: '-0.125em' }} />
          Kelompokkan Massal Baris SSK
        </div>
        <div style={{ fontSize: '12px', color: cTextSub, lineHeight: 1.6, marginBottom: '14px' }}>
          Pasang satu sub-jenis ke semua baris yang cocok dengan kata kunci. Penanda hanya berubah di layar — tekan Simpan Semua sesudahnya.
        </div>

        {kelompok.length === 0 ? (
          <div style={{ fontSize: '12px', color: cTextPrimary, lineHeight: 1.6, marginBottom: '16px' }}>
            Belum ada sub-jenis di master. Tambahkan daftar resmi Tabel 26–28 di Master → Kelompok Belanja lebih dulu.
          </div>
        ) : (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '12px' }}>
              <div>
                <label style={lblStyle}>Jenis Belanja</label>
                <select value={jenis} onChange={e => gantiJenis(e.target.value as JenisKelompokBelanja)} style={selStyle}>
                  {JENIS_KELOMPOK_BELANJA.map(j => <option key={j} value={j}>{LABEL_JENIS_KELOMPOK_BELANJA[j]}</option>)}
                </select>
              </div>
              <div>
                <label style={lblStyle}>Sub-jenis Belanja</label>
                <select value={subId} onChange={e => setSubId(e.target.value ? Number(e.target.value) : '')} style={selStyle}
                  disabled={opsiSub.length === 0}>
                  {opsiSub.length === 0 && <option value="">Belum ada sub-jenis</option>}
                  {opsiSub.map(k => <option key={k.id} value={k.id}>{k.nama}</option>)}
                </select>
              </div>
            </div>
            {opsiSub.length === 0 && (
              <div style={{ fontSize: '11px', color: cTextSub, marginBottom: '12px' }}>
                Jenis ini belum punya sub-jenis. Tambahkan lewat Master → Kelompok Belanja.
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '12px' }}>
              <div>
                <label style={lblStyle}>Cari Berdasarkan</label>
                <select value={mode} onChange={e => setMode(e.target.value as ModeCocokKelompok)} style={selStyle}>
                  {MODE.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
              </div>
              <div>
                <label style={lblStyle}>Kata Kunci</label>
                <input value={cari} onChange={e => setCari(e.target.value)} autoFocus
                  placeholder="mis. perjalanan, honor"
                  style={selStyle} />
              </div>
            </div>

            <div style={{ fontSize: '11px', color: cTextSub, lineHeight: 1.55, margin: '0 0 10px' }}>
              Dicocokkan per kata di awal kata (urutan bebas). Beberapa kata kunci dipisah koma — salah satu cocok sudah masuk.
            </div>

            {cari.trim() !== '' && !kataAda && (
              <div style={{ fontSize: '11px', color: '#BA7517', marginBottom: '10px', lineHeight: 1.55 }}>
                Kata kunci minimal 2 huruf per kata — yang lebih pendek diabaikan supaya tidak salah cocok.
              </div>
            )}

            {saranSub.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', marginBottom: '10px', fontSize: '11px', color: cTextSub }}>
                <span>Kata kunci mirip sub-jenis:</span>
                {saranSub.map(k => (
                  <button key={k.id} type="button" onClick={() => pakaiSaran(k)}
                    style={{ padding: '3px 9px', borderRadius: '999px', border: `1px solid ${cBorder}`, background: 'transparent', color: cTextPrimary, fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}>
                    {k.nama}
                  </button>
                ))}
              </div>
            )}

            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: cTextPrimary, marginBottom: '12px', cursor: 'pointer' }}>
              <input type="checkbox" checked={hanyaBelum} onChange={e => setHanyaBelum(e.target.checked)} />
              Hanya baris yang belum dikelompokkan
            </label>

            <div style={{ background: isLight ? 'rgba(139,92,246,.06)' : 'rgba(4,44,83,.8)', border: `1px solid ${cBorder}`, borderRadius: '10px', padding: '12px', marginBottom: '14px' }}>
              <div style={{ fontSize: '13px', fontWeight: 700, color: cTextPrimary }}>
                {cocok.length} baris cocok · pagu Rp {fmtNum(paguCocok)}
              </div>
              {cocok.length > 0 && (
                <div style={{ fontSize: '11px', color: cTextSub, lineHeight: 1.6, marginTop: '4px' }}>
                  {cocok.length - rinci.diganti.length} belum dikelompokkan
                  {rinci.diganti.length > 0 ? ` · ${rinci.diganti.length} sudah berkelompok lain` : ''}
                  {target ? ` → akan dipasang ${target.nama}` : ''}
                </div>
              )}
              {rinci.diganti.length > 0 && (
                <div style={{ fontSize: '11px', color: '#BA7517', lineHeight: 1.55, marginTop: '5px' }}>
                  {rinci.diganti.length} baris sudah punya kelompok lain dan akan diganti.
                  {' '}Centang “Hanya baris yang belum dikelompokkan” untuk melewatinya.
                </div>
              )}
              {rinci.tertinggal.length > 0 && (
                <div style={{ fontSize: '11px', color: '#BA7517', lineHeight: 1.55, marginTop: '5px' }}>
                  {rinci.tertinggal.length} baris lain dengan rekening yang sama sudah berkelompok lain dan tidak ikut —
                  {' '}Rekening & LKJIP akan menandainya “Campur”. Matikan centang di atas untuk menyamakannya juga.
                </div>
              )}
              {contoh.length > 0 && (
                <div style={{ fontSize: '11px', color: cTextSub, lineHeight: 1.6, marginTop: '5px' }}>
                  {contoh.map((n, i) => <div key={i}>• {n}</div>)}
                  {cocok.length > contoh.length && <div>• … dan {cocok.length - contoh.length} lainnya</div>}
                </div>
              )}
            </div>
          </>
        )}

        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
          <PrimaButton variant="ghost" onClick={onClose}>Batal</PrimaButton>
          {kelompok.length > 0 && (
            <PrimaButton variant="purple" onClick={terapkan} disabled={subId === '' || cocok.length === 0}>
              Kelompokkan {cocok.length > 0 ? `${cocok.length} Baris` : ''}{rinci.diganti.length > 0 ? ' (Ganti)' : ''}
            </PrimaButton>
          )}
        </div>
      </div>
    </div>
  );
}
