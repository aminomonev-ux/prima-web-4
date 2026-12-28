'use client';
// ─── PRIMA E-Anggaran — Laporan Konsolidasi Tab ────────────────────────────────
// O2: extract dari kinerja-client.tsx renderLaporanPanel (line 2000-2212).
// View-only tab: state laporan + fetcher hanya dipakai panel ini → dipindah lokal.

import { useState, useCallback, useEffect, useMemo } from 'react';
import { toast } from 'sonner';
import { fetchJson } from '@/lib/shared/api';
import { useAbortableEffect } from '@/lib/shared/hooks';
import { fmtRp, fmtNumDisplay as fmtNum } from '@/lib/shared/utils';
import { tulisPersen } from '@/lib/shared/desimal';
import type { SumberSSK, LaporanSumber, MasterOpts } from '../_types';
import { CRR_BULAN_LABELS, MONTH_SHORT } from '../_utils';
import { useSumberKinerja } from '../_components/SumberContext';
import { exportLaporanExcel, exportLaporanPdf, exportLaporanIndikatorExcel, exportLaporanIndikatorPdf } from '../_exports';
import { hitungRekapIndikator, type HasilRekapIndikator } from '@/lib/kinerja/rekap-indikator';
import { muatBahanRekap } from '@/lib/kinerja/muat-rekap';
import { labelSumber } from '@/lib/kinerja/sumber';
import PrimaButton from '@/components/ui/PrimaButton';
import PillTab, { PillTabGroup } from '@/components/kinerja/PillTab';
import DownloadButton from '@/components/ui/DownloadButton';
import SalinKeLkjip from '@/components/lkjip/SalinKeLkjip';
import BukaDiDrive from '@/components/drive/BukaDiDrive';
import { salinanKinerjaLaporan } from '@/lib/lkjip/sumber/kinerja-laporan';
import { salinanKinerjaRekap, TINGKAT_INDIKATOR, LABEL_TINGKAT_INDIKATOR, type TingkatIndikator } from '@/lib/lkjip/sumber/kinerja-rekap';
import { RefreshCw, LineChart, Loader2, Wallet, Coins, Percent, ListChecks, BarChart3, Layers, Table } from 'lucide-react';
import { uiTheme } from '@/lib/theme';

interface Props {
  tahun: string;
  isLight?: boolean;
  masterOpts: MasterOpts;
}

export default function LaporanTab({ tahun, isLight = false, masterOpts }: Props) {
  const { aktif, tema } = useSumberKinerja();
  const kodeAktif = aktif.map(s => s.kode);
  // Surface/teks dari lib/theme; aksen ungu/pink Kinerja tetap lokal.
  const t = uiTheme(isLight);
  const cSurface     = t.card;
  const cBorder      = isLight ? 'rgba(139,92,246,.18)' : '#0C447C';
  const cTextPrimary = t.text;
  const cTextSub     = t.textSub;
  const cTextSubAlt  = t.textSubAlt;
  const cAccent      = isLight ? '#7C3AED' : '#A78BFA';
  const cToolbarBg   = isLight ? 'rgba(139,92,246,.06)' : 'rgba(4,44,83,.8)';
  const cTrackBg     = isLight ? 'rgba(139,92,246,.10)' : 'rgba(12,68,124,.3)';
  const cTableHeadBg = isLight ? 'linear-gradient(135deg,rgba(139,92,246,.14),rgba(236,72,153,.10))' : 'rgba(4,44,83,.9)';
  const cRowEven     = t.rowEven;
  const cRowOdd      = t.rowOdd;
  const cTotalRowBg  = isLight ? 'rgba(139,92,246,.10)' : 'rgba(12,68,124,.4)';
  const cAccentSoft  = isLight ? 'rgba(124,92,252,.10)' : 'rgba(124,92,252,.1)';
  const cBoxShadow   = t.shadow;
  const [laporanSumber, setLaporanSumber] = useState<SumberSSK>(aktif[0]?.kode ?? '');
  const [laporanData,   setLaporanData]   = useState<LaporanSumber | null>(null);
  const [laporanAll,    setLaporanAll]    = useState<LaporanSumber[]>([]);
  const [loadingData,   setLoadingData]   = useState(false);
  const [laporanView,   setLaporanView]   = useState<'sumber'|'indikator'>('sumber');
  const [indikatorData, setIndikatorData] = useState<HasilRekapIndikator | null>(null);
  const [indikatorDinolkan, setIndikatorDinolkan] = useState<string[]>([]);
  const [loadingIndikator, setLoadingIndikator] = useState(false);
  const [indikatorBulan, setIndikatorBulan] = useState<number>(12);
  const [indikatorTingkat, setIndikatorTingkat] = useState<TingkatIndikator[]>([]);
  const [indikatorReload, setIndikatorReload] = useState(0);

  // Pilihan sumber mengikuti daftar aktif: pindah ke aktif pertama bila kode hilang.
  useEffect(() => {
    if (aktif.some(s => s.kode === laporanSumber)) return;
    const kode = aktif[0]?.kode ?? '';
    queueMicrotask(() => setLaporanSumber(kode));
  }, [aktif, laporanSumber]);

  const fetchLaporan = useCallback(async (sumber: SumberSSK) => {
    if (!sumber) return;
    setLoadingData(true);
    try {
      const d = await fetchJson<LaporanSumber>(`/api/kinerja/laporan?tahun=${tahun}&sumber=${sumber}`);
      if (d.ok && d.data) setLaporanData(d.data);
      else if (!d.ok) toast.error(d.message || 'Gagal memuat laporan');
    } finally { setLoadingData(false); }
  }, [tahun]);

  const fetchLaporanSemua = useCallback(async () => {
    setLoadingData(true);
    try {
      const d = await fetchJson<LaporanSumber[]>(`/api/kinerja/laporan?tahun=${tahun}`);
      if (d.ok && d.data) setLaporanAll(d.data);
      else if (!d.ok) toast.error(d.message || 'Gagal memuat laporan');
    } finally { setLoadingData(false); }
  }, [tahun]);

  // O8: useAbortableEffect cegah stale data saat user ganti laporanSumber cepat.
  // fetchLaporan + fetchLaporanSemua callback tetap untuk tombol Refresh manual.
  useAbortableEffect(async (signal) => {
    if (!laporanSumber) return;
    setLoadingData(true);
    try {
      const [d1, d2] = await Promise.all([
        fetchJson<LaporanSumber>(`/api/kinerja/laporan?tahun=${tahun}&sumber=${laporanSumber}`, { signal }),
        fetchJson<LaporanSumber[]>(`/api/kinerja/laporan?tahun=${tahun}`, { signal }),
      ]);
      if (signal.aborted) return;
      if (d1.ok && d1.data) setLaporanData(d1.data);
      else if (!d1.ok) toast.error(d1.message || 'Gagal memuat laporan');
      if (d2.ok && d2.data) setLaporanAll(d2.data);
    } finally { if (!signal.aborted) setLoadingData(false); }
  }, [laporanSumber, tahun]);
  useAbortableEffect(async (signal) => {
    if (laporanView !== 'indikator') return;
    setLoadingIndikator(true);
    try {
      // Kelompok Per Indikator Renaksi memakai bahan Rekap yang sama dengan Cetak +
      // penanda yang sama dengan tab Master/Rekening (L78/L88).
      const bahan = await muatBahanRekap(tahun, 'berlaku', (url) => fetchJson<unknown>(url));
      if (signal.aborted) return;
      const sdBulan = bahan.rows.reduce((m, r) => Math.max(m, r.bulan), 0) || 12;
      setIndikatorDinolkan(bahan.dinolkan);
      setIndikatorBulan(sdBulan);
      setIndikatorData(hitungRekapIndikator({
        items: bahan.items, rows: bahan.rows, sdBulan,
        sskRows: masterOpts.sskRows, daftarIndikator: masterOpts.indikatorRenaksi ?? [],
      }));
    } finally { if (!signal.aborted) setLoadingIndikator(false); }
  }, [laporanView, tahun, masterOpts.sskRows, masterOpts.indikatorRenaksi, indikatorReload]);
  // Hindari unused warning untuk callback yang tetap di-export untuk tombol Refresh
  void fetchLaporan; void fetchLaporanSemua;

  const d = laporanData;
  const indikatorTampil = useMemo(
    () => indikatorData && indikatorTingkat.length
      ? { ...indikatorData, baris: indikatorData.baris.filter(b => indikatorTingkat.some(t => t === b.level)) }
      : indikatorData,
    [indikatorData, indikatorTingkat],
  );

  const doExportLaporanExcel = () => { if (d) return exportLaporanExcel({ data: d, tahun }); };
  const doExportLaporanPdf   = () => { if (d) return exportLaporanPdf  ({ data: d, tahun }); };
  const paramIndikatorLaporan = indikatorTampil ? {
    hasil: indikatorTampil, tahun,
    namaBulan: CRR_BULAN_LABELS[indikatorBulan - 1] ?? 'Desember',
    sumberDinolkan: indikatorDinolkan,
  } : null;
  const doExportLaporanIndikatorExcel = () => paramIndikatorLaporan && exportLaporanIndikatorExcel(paramIndikatorLaporan);
  const doExportLaporanIndikatorPdf   = () => paramIndikatorLaporan && exportLaporanIndikatorPdf(paramIndikatorLaporan);
  const salinanIndikator = indikatorTampil ? salinanKinerjaRekap({
    tahun: Number(tahun), sdBulan: indikatorBulan, versi: 'berlaku', kedalaman: 'ssk', kelompok: 'indikator',
    ...(indikatorTingkat.length ? { tingkat: indikatorTingkat } : {}),
  }) : null;

  return (
    <div style={{ padding:'20px' }}>
      {/* Mode laporan: per sumber (konsolidasi) atau per Indikator Renaksi (§10.3) */}
      <PillTabGroup isLight={isLight} ariaLabel="Tampilan laporan" style={{ marginBottom:'12px' }}>
        {([['sumber', 'Per Sumber'], ['indikator', 'Per Indikator Renaksi']] as const).map(([v, label]) => (
          <PillTab key={v} active={laporanView === v} isLight={isLight} onClick={() => setLaporanView(v)}>
            {label}
          </PillTab>
        ))}
      </PillTabGroup>

      {/* Sumber tabs */}
      {laporanView === 'sumber' && (
      <PillTabGroup isLight={isLight} ariaLabel="Sumber data" style={{ marginBottom:'16px' }}>
        {aktif.map(s => (
          <PillTab key={s.kode} active={laporanSumber === s.kode} isLight={isLight} onClick={() => setLaporanSumber(s.kode)}>
            {s.nama || s.kode}
          </PillTab>
        ))}
      </PillTabGroup>
      )}

      {/* Toolbar */}
      <div style={{ background:cToolbarBg, border:`1px solid ${cBorder}`, borderRadius:'12px', padding:'12px 16px', marginBottom:'16px', display:'flex', flexWrap:'wrap', gap:'8px', alignItems:'center', justifyContent:'space-between' }}>
        <div style={{ fontSize:'13px', fontWeight:700, color:cTextPrimary }}>
          <LineChart size="1em" style={{ marginRight:'6px', color:cAccent, display:'inline', verticalAlign:'-0.125em' }} />
          {laporanView === 'indikator' ? `Laporan per Indikator Renaksi — ${tahun}` : `Laporan Konsolidasi ${labelSumber(laporanSumber, aktif)} — ${tahun}`}
        </div>
        <div style={{ display:'flex', gap:'6px', flexWrap:'wrap', alignItems:'center' }}>
          {laporanView === 'indikator' && (
            <span style={{ display:'inline-flex', gap:'6px', flexWrap:'wrap', alignItems:'center' }}>
              <span style={{ fontSize:'11px', fontWeight:600, color:cTextSub }}>Tingkat:</span>
              {TINGKAT_INDIKATOR.map(l => (
                <label key={l} style={{ display:'inline-flex', alignItems:'center', gap:'4px', fontSize:'11px', fontWeight:600, color:cTextSub, cursor:'pointer', userSelect:'none' }}>
                  <input type="checkbox" checked={indikatorTingkat.includes(l)} onChange={e => setIndikatorTingkat(p => e.target.checked ? [...p, l] : p.filter(x => x !== l))} />
                  {LABEL_TINGKAT_INDIKATOR[l]}
                </label>
              ))}
            </span>
          )}
          <PrimaButton variant="purple" iconLeft={<RefreshCw size={14} className={(laporanView === 'indikator' ? loadingIndikator : loadingData) ? 'animate-spin' : ''} />}
            onClick={() => { if (laporanView === 'indikator') setIndikatorReload(n => n + 1); else { fetchLaporan(laporanSumber); fetchLaporanSemua(); } }}
            disabled={laporanView === 'indikator' ? loadingIndikator : loadingData}>
            Refresh
          </PrimaButton>
          {laporanView === 'indikator' ? (
            <>
              <DownloadButton variant="excel" label="Excel" onClick={doExportLaporanIndikatorExcel} disabled={!indikatorTampil} />
              <DownloadButton variant="pdf" label="PDF" onClick={doExportLaporanIndikatorPdf} disabled={!indikatorTampil} />
              <BukaDiDrive kunci={indikatorTampil ? `kinerja:${tahun}:rekap-indikator${indikatorTingkat.length ? `-${indikatorTingkat.join('_')}` : ''}` : null} />
              <SalinKeLkjip salinan={salinanIndikator}
                tabel={() => document.querySelector<HTMLTableElement>('table[data-salin-lkjip="kinerja-laporan-indikator"]')}
                alasanMati="Tunggu datanya termuat." />
            </>
          ) : (
            <>
              <DownloadButton variant="excel" label="Excel" onClick={doExportLaporanExcel} disabled={!d} />
              <DownloadButton variant="pdf" label="PDF" onClick={doExportLaporanPdf} disabled={!d} />
            </>
          )}
        </div>
      </div>

      {laporanView === 'indikator' ? (
        loadingIndikator ? (
          <div style={{ padding:'40px', textAlign:'center', color:cTextSub }}><Loader2 size="1em" className="animate-spin" style={{ marginRight:'8px', display:'inline', verticalAlign:'-0.125em' }} />Memuat laporan indikator...</div>
        ) : !indikatorTampil ? (
          <div style={{ padding:'40px', textAlign:'center', color:cTextSub, background:cSurface, borderRadius:'12px', border:`1px solid ${cBorder}` }}>
            Belum ada data per indikator untuk tahun {tahun}.
          </div>
        ) : (
          <div style={{ background:cSurface, border:`1px solid ${cBorder}`, borderRadius:'12px', overflow:'hidden', boxShadow:cBoxShadow }}>
            <div style={{ padding:'12px 16px', borderBottom:`1px solid ${cBorder}`, fontWeight:700, fontSize:'13px', color:cTextPrimary }}>
              Realisasi per Indikator Renaksi — S/D {CRR_BULAN_LABELS[indikatorBulan - 1] ?? '—'} {tahun}
            </div>
            <div className="kinerja-tabel-scroll">
              <table data-salin-lkjip="kinerja-laporan-indikator" style={{ width:'100%', borderCollapse:'collapse', fontSize:'12px' }}>
                <thead>
                  <tr style={{ background:cTableHeadBg }}>
                    {['No','Tingkat','Indikator Renaksi','Pagu (Rp)','Realisasi Keu (Rp)','% Realisasi Keu','Sisa (Rp)'].map((h, i) => (
                      <th key={h} style={{ padding:'9px 12px', borderBottom: isLight ? `2px solid ${cBorder}` : '2px solid #cbd5e1', fontWeight:700, fontSize:'11px', textTransform:'uppercase', color: isLight ? '#5B21B6' : '#E6F1FB', textAlign: i===2?'left':(i===1?'left':'right'), whiteSpace:'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {indikatorTampil.baris.length === 0 ? (
                    <tr><td colSpan={7} style={{ padding:'24px', textAlign:'center', color:cTextSub }}>{indikatorTingkat.length ? `Tidak ada indikator untuk tingkat yang dipilih (${indikatorTingkat.map(l => LABEL_TINGKAT_INDIKATOR[l]).join(', ')}) pada tahun ${tahun}.` : 'Belum ada item SSK bertanda Indikator Renaksi. Tandai di tab Rekening.'}</td></tr>
                  ) : indikatorTampil.baris.map((b, i) => (
                    <tr key={b.id} style={{ background: i%2===0?cRowEven:cRowOdd }}>
                      <td style={{ padding:'8px 12px', borderBottom:'1px solid rgba(51,65,85,.06)', textAlign:'right', color:cTextSub }}>{i + 1}</td>
                      <td style={{ padding:'8px 12px', borderBottom:'1px solid rgba(51,65,85,.06)', color:cTextSub, whiteSpace:'nowrap' }}>{b.levelLabel}</td>
                      <td style={{ padding:'8px 12px', borderBottom:'1px solid rgba(51,65,85,.06)', fontWeight:600, color:cTextPrimary }}>{b.indikator}</td>
                      <td style={{ padding:'8px 12px', borderBottom:'1px solid rgba(51,65,85,.06)', textAlign:'right', color:cTextPrimary }}>{fmtRp(b.pagu)}</td>
                      <td style={{ padding:'8px 12px', borderBottom:'1px solid rgba(51,65,85,.06)', textAlign:'right', color:cTextPrimary }}>{fmtRp(b.realKeu)}</td>
                      <td style={{ padding:'8px 12px', borderBottom:'1px solid rgba(51,65,85,.06)', textAlign:'right', fontWeight:700, color: b.pctKeu>=80?'#16a34a':b.pctKeu>=50?'#f59e0b':'#dc2626' }}>{tulisPersen(b.pctKeu)}</td>
                      <td style={{ padding:'8px 12px', borderBottom:'1px solid rgba(51,65,85,.06)', textAlign:'right', color:cTextSub }}>{fmtRp(b.sisa)}</td>
                    </tr>
                  ))}
                  {indikatorTampil.baris.length > 0 && (
                    <tr style={{ background:cTotalRowBg, fontWeight:700 }}>
                      <td colSpan={3} style={{ padding:'8px 12px', borderTop:`2px solid ${cBorder}`, color:cTextPrimary }}>TOTAL</td>
                      <td style={{ padding:'8px 12px', borderTop:`2px solid ${cBorder}`, textAlign:'right', color:cTextPrimary }}>{fmtRp(indikatorTampil.total.pagu)}</td>
                      <td style={{ padding:'8px 12px', borderTop:`2px solid ${cBorder}`, textAlign:'right', color:cTextPrimary }}>{fmtRp(indikatorTampil.total.realKeu)}</td>
                      <td style={{ padding:'8px 12px', borderTop:`2px solid ${cBorder}`, textAlign:'right', color: indikatorTampil.total.pctKeu>=80?'#16a34a':indikatorTampil.total.pctKeu>=50?'#f59e0b':'#dc2626' }}>{tulisPersen(indikatorTampil.total.pctKeu)}</td>
                      <td style={{ padding:'8px 12px', borderTop:`2px solid ${cBorder}`, textAlign:'right', color:cTextPrimary }}>{fmtRp(indikatorTampil.total.sisa)}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {indikatorTingkat.length > 0 && (
              <div style={{ padding:'10px 16px 0', fontSize:'11px', color:cTextSub }}>
                Filter tingkat aktif — angka induk & TOTAL tetap dari seluruh tingkat.
              </div>
            )}
            {indikatorTampil.tanpaPenanda.jumlahItem > 0 && (
              <div style={{ padding:'10px 16px', fontSize:'11px', color:cTextSub, borderTop:`1px solid ${cBorder}` }}>
                {indikatorTampil.tanpaPenanda.jumlahItem} item SSK (pagu {fmtRp(indikatorTampil.tanpaPenanda.pagu)}, realisasi {fmtRp(indikatorTampil.tanpaPenanda.realKeu)}) belum bertanda Indikator Renaksi dan tidak ikut dikelompokkan.
              </div>
            )}
          </div>
        )
      ) : loadingData ? (
        <div style={{ padding:'40px', textAlign:'center', color:cTextSub }}><Loader2 size="1em" className="animate-spin" style={{ marginRight:'8px', display:'inline', verticalAlign:'-0.125em' }} />Memuat laporan...</div>
      ) : !d ? (
        <div style={{ padding:'40px', textAlign:'center', color:cTextSub, background:cSurface, borderRadius:'12px', border:`1px solid ${cBorder}` }}>
          Belum ada data untuk {labelSumber(laporanSumber, aktif)} tahun {tahun}.
        </div>
      ) : (
        <>
          {/* A9: pagu Rp 0 yang tidak menjelaskan diri akan dilaporkan sebagai
              kerusakan, lalu orang belajar bahwa angka di layar tidak bisa
              dipercaya. Kalimatnya menyebut JALAN KELUARNYA (hapus versinya di
              Reset), sebab itu memang yang seharusnya dilakukan orang yang
              maksudnya membatalkan Perubahan — dan itu lebih berguna daripada
              memberi tahu bahwa angkanya nol. Ia berdiri di ATAS spanduk yatim:
              yatim adalah AKIBAT dari keadaan ini, jadi sebabnya dibaca dulu. */}
          {d.versi_dinolkan && (
            <div style={{ marginBottom:'14px', padding:'10px 14px', borderRadius:'10px', fontSize:'11px', lineHeight:1.6,
              background: isLight?'#FEF3C7':'rgba(245,158,11,.14)', border:'1px solid #FAC775', color: isLight?'#854F0B':'#FAC775' }}>
              <strong>Seluruh baris SSK {d.versi_aktif ? (d.versi_aktif.tipe === 'MURNI' ? 'MURNI' : `PERUBAHAN-${d.versi_aktif.seq}`) : ''} dinol-kan</strong>,
              jadi pagu {d.sumber} tahun {tahun} memang Rp 0 — bukan karena datanya belum diisi.
              Kalau maksudnya membatalkan Perubahan itu, hapus versinya di <strong>Pengaturan → Reset</strong>,
              bukan menol-kan barisnya.
            </div>
          )}

          {/* A2: yatim dilaporkan, bukan didiamkan. Nominalnya TIDAK ikut kartu
              Real Keuangan — kalau ikut, persennya berdiri di atas penyebut yang
              tidak memuat pagunya. Warna & kalimatnya menyalin spanduk yang sudah
              ada di tab Realisasi supaya orang mengenalinya sebagai hal yang sama. */}
          {d.yatim.jumlahBaris > 0 && (
            <div style={{ marginBottom:'14px', padding:'10px 14px', borderRadius:'10px', fontSize:'11px', lineHeight:1.6,
              background: isLight?'#FEF3C7':'rgba(245,158,11,.14)', border:'1px solid #FAC775', color: isLight?'#854F0B':'#FAC775' }}>
              <strong>{d.yatim.jumlahItem} rekening tidak ada di SSK acuan</strong> ({d.yatim.jumlahBaris} baris,
              realisasi keuangan {fmtRp(d.yatim.nominal)}). Rekeningnya sudah tidak punya pagu sebagai pembagi, jadi
              angka di halaman ini <strong>tidak memuatnya</strong>. {d.yatim.contoh.join(' · ')}
            </div>
          )}

          {/* KPI Summary Cards */}
          <div style={{ display:'grid', gridTemplateColumns:'repeat(4,1fr)', gap:'14px', marginBottom:'20px' }}>
            {[
              { label:'Total Pagu',         value: fmtRp(d.total_pagu),               icon:Wallet,
                bg:    isLight ? 'rgba(55,138,221,.14)' : 'rgba(55,138,221,.12)',
                color: isLight ? '#0369A1' : '#7DD3FC' },
              { label:'Real Keuangan',      value: fmtRp(d.total_real_keuangan),      icon:Coins,
                bg:    isLight ? 'rgba(29,158,117,.14)' : 'rgba(29,158,117,.12)',
                color: isLight ? '#047857' : '#6EE7B7' },
              { label:'Serapan Keuangan',   value: tulisPersen(d.pct_serapan),      icon:Percent, pct: d.pct_serapan,
                bg:    d.pct_serapan>=80 ? (isLight?'rgba(29,158,117,.14)':'rgba(29,158,117,.12)')
                     : d.pct_serapan>=50 ? (isLight?'rgba(186,117,23,.14)':'rgba(186,117,23,.12)')
                                         : (isLight?'rgba(226,75,74,.14)':'rgba(226,75,74,.12)'),
                color: d.pct_serapan>=80 ? (isLight?'#047857':'#6EE7B7')
                     : d.pct_serapan>=50 ? (isLight?'#B45309':'#FAC775')
                                         : (isLight?'#B91C1C':'#FCA5A5') },
              { label:'Capaian Fisik',      value: tulisPersen(d.pct_fisik),        icon:ListChecks, pct: d.pct_fisik,
                bg:    d.pct_fisik>=80 ? (isLight?'rgba(29,158,117,.14)':'rgba(29,158,117,.12)')
                     : d.pct_fisik>=50 ? (isLight?'rgba(186,117,23,.14)':'rgba(186,117,23,.12)')
                                       : (isLight?'rgba(226,75,74,.14)':'rgba(226,75,74,.12)'),
                color: d.pct_fisik>=80 ? (isLight?'#047857':'#6EE7B7')
                     : d.pct_fisik>=50 ? (isLight?'#B45309':'#FAC775')
                                       : (isLight?'#B91C1C':'#FCA5A5') },
            ].map(c => (
              <div key={c.label} style={{ borderRadius:'14px', padding:'16px 18px', background:c.bg, border: isLight ? '1px solid rgba(0,0,0,.06)' : '1px solid rgba(255,255,255,.5)', boxShadow: isLight ? '0 4px 14px rgba(0,0,0,.05)' : '0 4px 14px rgba(24,85,187,.1)', color:c.color }}>
                <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between' }}>
                  <div>
                    <div style={{ fontSize:'11px', fontWeight:700, textTransform:'uppercase', letterSpacing:'.05em', opacity: isLight ? 1 : .8 }}>{c.label}</div>
                    <div style={{ fontSize:'18px', fontWeight:800, margin:'4px 0', lineHeight:1.2 }}>{c.value}</div>
                    <div style={{ fontSize:'11px', opacity: isLight ? .8 : .65 }}>
                      {c.label==='Total Pagu' ? `Target Fisik: ${fmtRp(d.total_target_fisik)}` :
                       c.label==='Real Keuangan' ? `Real Fisik: ${fmtRp(d.total_real_fisik)}` :
                       c.label==='Serapan Keuangan' ? `Sisa: ${fmtRp(d.total_pagu - d.total_real_keuangan)}` :
                       `Bulan ke-${d.bulan_terakhir} (${CRR_BULAN_LABELS[d.bulan_terakhir-1]??'-'})`}
                    </div>
                  </div>
                  <div style={{ width:'38px', height:'38px', borderRadius:'10px', background: isLight ? 'rgba(255,255,255,.7)' : 'rgba(255,255,255,.4)', display:'flex', alignItems:'center', justifyContent:'center', fontSize:'16px' }}>
                    <c.icon size={16} />
                  </div>
                </div>
                {/* Lebar dari angkanya, bukan parseFloat(c.value): "1.234,56%" terbaca 1,234. */}
                {c.pct !== undefined && (
                  <div style={{ marginTop:'8px', height:'5px', background: isLight ? 'rgba(255,255,255,.7)' : 'rgba(255,255,255,.4)', borderRadius:'99px', overflow:'hidden' }}>
                    <div style={{ height:'100%', width:`${Math.min(c.pct,100)}%`, background:c.color, borderRadius:'99px', transition:'width .6s' }} />
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Dua kolom: chart bar + ringkasan semua sumber */}
          <div style={{ display:'grid', gridTemplateColumns:'2fr 1fr', gap:'16px', marginBottom:'20px' }}>
            {/* Trend Bar Chart */}
            <div style={{ background:cSurface, border:`1px solid ${cBorder}`, borderRadius:'12px', padding:'16px 18px', boxShadow:cBoxShadow }}>
              <div style={{ fontWeight:700, fontSize:'13px', color:cTextPrimary, marginBottom:'14px' }}>
                <BarChart3 size="1em" style={{ marginRight:'6px', color:tema(laporanSumber).color, display:'inline', verticalAlign:'-0.125em' }} />
                Trend Realisasi Keuangan per Bulan
              </div>
              {d.trend.length === 0 ? (
                <div style={{ padding:'24px', textAlign:'center', color:cTextSub, fontSize:'12px' }}>Belum ada data trend.</div>
              ) : (
                <div style={{ display:'flex', gap:'6px', alignItems:'flex-end', height:'140px' }}>
                  {CRR_BULAN_LABELS.map((_, i) => {
                    const t = d.trend.find(x => x.bulan === i+1);
                    const val = t?.real_keuangan ?? 0;
                    const maxVal = Math.max(...d.trend.map(x => x.real_keuangan), 1);
                    const pct = (val / maxVal) * 100;
                    return (
                      <div key={i} style={{ flex:1, display:'flex', flexDirection:'column', alignItems:'center', gap:'3px' }}>
                        <div style={{ fontSize:'9px', color:cTextSub, fontWeight:600 }}>{val>0?fmtNum(Math.round(val/1e6))+'jt':''}</div>
                        <div style={{ width:'100%', height:`${Math.max(pct,2)}%`, background: val>0 ? tema(laporanSumber).grad : cTrackBg, borderRadius:'4px 4px 0 0', transition:'height .4s' }} />
                        <div style={{ fontSize:'9px', color:cTextSub, fontWeight:600 }}>{MONTH_SHORT[i]}</div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Ringkasan semua sumber */}
            <div style={{ background:cSurface, border:`1px solid ${cBorder}`, borderRadius:'12px', padding:'16px 18px', boxShadow:cBoxShadow }}>
              <div style={{ fontWeight:700, fontSize:'13px', color:cTextPrimary, marginBottom:'12px', display:'flex', alignItems:'center', justifyContent:'space-between', gap:'8px', flexWrap:'wrap' }}>
                <span>
                  <Layers size="1em" style={{ marginRight:'6px', color:cTextSubAlt, display:'inline', verticalAlign:'-0.125em' }} />
                  Serapan per Sumber
                </span>
                {/* Di layar berupa bilah; di LKJIP jadi tabel per sumber dana + JUMLAH. */}
                <SalinKeLkjip salinan={laporanAll.length ? salinanKinerjaLaporan({ tahun: Number(tahun), tampilan: 'sumber', sumber: laporanSumber }) : null}
                  tabel={() => null} alasanMati="Tunggu datanya termuat." />
              </div>
              {laporanAll.length === 0 ? (
                <div style={{ fontSize:'12px', color:cTextSub }}>Memuat...</div>
              ) : (
                kodeAktif.map(s => {
                  const ld = laporanAll.find(x => x.sumber === s);
                  const pct = ld?.pct_serapan ?? 0;
                  return (
                    <div key={s} style={{ marginBottom:'10px' }}>
                      <div style={{ display:'flex', justifyContent:'space-between', fontSize:'11px', marginBottom:'3px' }}>
                        <span style={{ fontWeight:700, color:tema(s).color }}>{labelSumber(s, aktif)}</span>
                        <span style={{ fontWeight:600, color:cTextSub }}>{tulisPersen(pct, 1)}</span>
                      </div>
                      <div style={{ height:'7px', background:cTrackBg, borderRadius:'99px', overflow:'hidden' }}>
                        <div style={{ height:'100%', width:`${Math.min(pct,100)}%`, background:tema(s).grad, borderRadius:'99px', transition:'width .5s' }} />
                      </div>
                      <div style={{ fontSize:'10px', color:cTextSub, marginTop:'2px' }}>{fmtRp(ld?.total_real_keuangan??0)} / {fmtRp(ld?.total_pagu??0)}</div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Tabel trend detail */}
          <div style={{ background:cSurface, border:`1px solid ${cBorder}`, borderRadius:'12px', overflow:'hidden', boxShadow:cBoxShadow }}>
            <div style={{ padding:'12px 16px', borderBottom:`1px solid ${cBorder}`, fontWeight:700, fontSize:'13px', color:cTextPrimary, display:'flex', alignItems:'center', justifyContent:'space-between', gap:'8px', flexWrap:'wrap' }}>
              <span>
                <Table size="1em" style={{ marginRight:'6px', color:cTextSubAlt, display:'inline', verticalAlign:'-0.125em' }} />
                Detail Trend Bulanan — {labelSumber(laporanSumber, aktif)}
              </span>
              <SalinKeLkjip salinan={salinanKinerjaLaporan({ tahun: Number(tahun), tampilan: 'bulanan', sumber: laporanSumber })}
                tabel={() => document.querySelector<HTMLTableElement>('table[data-salin-lkjip="kinerja-laporan"]')} />
            </div>
            <div className="kinerja-tabel-scroll">
              <table data-salin-lkjip="kinerja-laporan" style={{ width:'100%', borderCollapse:'collapse', fontSize:'12px' }}>
                <thead>
                  <tr style={{ background:cTableHeadBg }}>
                    {['No','Bulan','Real Keuangan','Akum Keuangan','Akum % Keuangan','Real Fisik','Akum % Fisik'].map(h => (
                      <th key={h} style={{ padding:'9px 12px', borderBottom: isLight ? `2px solid ${cBorder}` : '2px solid #cbd5e1', fontWeight:700, fontSize:'11px', textTransform:'uppercase', color: isLight ? '#5B21B6' : '#E6F1FB', textAlign: ['No'].includes(h)?'center':'right', whiteSpace:'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {CRR_BULAN_LABELS.map((bulanLabel, i) => {
                    const t = d.trend.find(x => x.bulan === i+1);
                    const isEmpty = !t;
                    return (
                      <tr key={i} style={{ background: isEmpty ? (isLight?'rgba(139,92,246,.03)':'rgba(4,44,83,.3)') : i%2===0?cRowEven:cRowOdd, opacity: isEmpty?.6:1 }}>
                        <td style={{ padding:'7px 12px', borderBottom: isLight ? '1px solid rgba(139,92,246,.06)' : '1px solid rgba(51,65,85,.06)', textAlign:'center', color:cTextSub }}>{i+1}</td>
                        <td style={{ padding:'7px 12px', borderBottom: isLight ? '1px solid rgba(139,92,246,.06)' : '1px solid rgba(51,65,85,.06)', fontWeight:700, color: isEmpty ? (isLight?'#6B7280':'#94a3b8') : tema(laporanSumber).color }}>{bulanLabel}</td>
                        <td style={{ padding:'7px 12px', borderBottom: isLight ? '1px solid rgba(139,92,246,.06)' : '1px solid rgba(51,65,85,.06)', textAlign:'right', color:cTextPrimary, fontWeight:600 }}>{isEmpty?'-':fmtRp(t.real_keuangan)}</td>
                        <td style={{ padding:'7px 12px', borderBottom: isLight ? '1px solid rgba(139,92,246,.06)' : '1px solid rgba(51,65,85,.06)', textAlign:'right', color:cTextSub }}>{isEmpty?'-':fmtRp(t.akum_keuangan)}</td>
                        <td style={{ padding:'7px 12px', borderBottom: isLight ? '1px solid rgba(139,92,246,.06)' : '1px solid rgba(51,65,85,.06)', textAlign:'right' }}>
                          {isEmpty ? '-' : (
                            <span style={{ fontWeight:700, color: t.akum_pct_keuangan>=80?'#16a34a':t.akum_pct_keuangan>=50?'#f59e0b':'#dc2626' }}>
                              {tulisPersen(t.akum_pct_keuangan)}
                            </span>
                          )}
                        </td>
                        <td style={{ padding:'7px 12px', borderBottom: isLight ? '1px solid rgba(139,92,246,.06)' : '1px solid rgba(51,65,85,.06)', textAlign:'right', color:cTextSub }}>{isEmpty?'-':fmtRp(t.real_fisik)}</td>
                        <td style={{ padding:'7px 12px', borderBottom: isLight ? '1px solid rgba(139,92,246,.06)' : '1px solid rgba(51,65,85,.06)', textAlign:'right' }}>
                          {isEmpty ? '-' : (
                            <span style={{ fontWeight:700, color: t.akum_pct_fisik>=80?'#16a34a':t.akum_pct_fisik>=50?'#f59e0b':'#dc2626' }}>
                              {tulisPersen(t.akum_pct_fisik)}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {/* Total row */}
                  <tr style={{ background:cTotalRowBg, fontWeight:700 }}>
                    <td colSpan={2} style={{ padding:'8px 12px', borderTop:`2px solid ${cBorder}`, color:cTextPrimary }}>TOTAL</td>
                    <td style={{ padding:'8px 12px', borderTop:`2px solid ${cBorder}`, textAlign:'right', color:cTextPrimary }}>{fmtRp(d.total_real_keuangan)}</td>
                    <td style={{ padding:'8px 12px', borderTop:`2px solid ${cBorder}`, textAlign:'right', color:cTextSub }}>—</td>
                    <td style={{ padding:'8px 12px', borderTop: isLight ? `2px solid ${cBorder}` : '2px solid #cbd5e1', textAlign:'right', color: d.pct_serapan>=80?'#16a34a':d.pct_serapan>=50?'#f59e0b':'#dc2626' }}>{tulisPersen(d.pct_serapan)}</td>
                    <td style={{ padding:'8px 12px', borderTop:`2px solid ${cBorder}`, textAlign:'right', color:cTextPrimary }}>{fmtRp(d.total_real_fisik)}</td>
                    <td style={{ padding:'8px 12px', borderTop: isLight ? `2px solid ${cBorder}` : '2px solid #cbd5e1', textAlign:'right', color: d.pct_fisik>=80?'#16a34a':d.pct_fisik>=50?'#f59e0b':'#dc2626' }}>{tulisPersen(d.pct_fisik)}</td>
                  </tr>
                  {/* Perbandingan dengan pagu */}
                  <tr style={{ background:cAccentSoft, fontWeight:700, fontSize:'11px' }}>
                    <td colSpan={2} style={{ padding:'8px 12px', color:cAccent }}>PAGU (Rencana)</td>
                    <td style={{ padding:'8px 12px', textAlign:'right', color:cAccent }}>{fmtRp(d.total_pagu)}</td>
                    <td colSpan={4} style={{ padding:'8px 12px', textAlign:'right', color:cAccent }}>
                      Selisih: {fmtRp(d.total_pagu - d.total_real_keuangan)}
                      <span style={{ marginLeft:'12px', fontSize:'12px', background:d.pct_serapan>=80?'#16a34a':d.pct_serapan>=50?'#f59e0b':'#dc2626', color:'white', padding:'2px 8px', borderRadius:'20px' }}>
                        {tulisPersen(d.pct_serapan)} terserap
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
