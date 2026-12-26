'use client';
// ─── PRIMA E-Anggaran — Pendapatan + CRR Tab ───────────────────────────────────
// O2: extract dari kinerja-client.tsx renderPendapatanCrrPanel.
// Gabungan 2 section di 1 tab 'pend-crr':
//   • Section 1: Pendapatan Target vs Realisasi (12 bulan)
//   • Section 2: CRR (Cost Recovery Rate) — pendapatan AUTO dari Sec.1
//
// Cross-section flow: Realisasi Sec.1 → di-derived sebagai Pendapatan Sec.2
// via getDisplayCrrRows() yang me-recalcCrr() saat render.

import { useState, useCallback, useEffect, useMemo } from 'react';
import { toast } from 'sonner';
import { fetchJson } from '@/lib/shared/api';
import { useAbortableEffect } from '@/lib/shared/hooks';
import { fmtRp } from '@/lib/shared/utils';
import { tulisPersen } from '@/lib/shared/desimal';
import PrimaButton from '@/components/ui/PrimaButton';
import DownloadButton from '@/components/ui/DownloadButton';
import TombolKolom, { useKolomTabel } from '@/components/kinerja/KolomTabel';
import type { KolomTabel } from '@/lib/kinerja/kolom-tabel';
import Tip from '@/components/ui/Tip';
import { Save } from 'lucide-react';
import { Pencil } from 'lucide-react';
import { Upload } from 'lucide-react';
import { Banknote, Loader2, ArrowDown, Percent, GitBranch, RotateCcw } from 'lucide-react';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import {
  capaianPendapatan, ringkasTargetPendapatan, buatTargetPerubahan, batalkanTargetPerubahan, sebarkanSelisih,
} from '@/lib/kinerja/pendapatan-perubahan';
import { InputNominal } from '@/components/ui/input-nominal';
import type { CrrRow, PendRow, CrrInputField } from '../_types';
import { CRR_BULAN_LABELS, initCrrRows, initPendapatanRows, recalcCrr } from '../_utils';
import { exportCrrExcel, exportPendapatanExcel } from '../_exports';
import { konfirmasiPenurunan, type JawabanPagar } from '@/lib/kinerja/konfirmasi-simpan';
import { uiTheme } from '@/lib/theme';
import ImportPendapatanModal from '@/components/kinerja/ImportPendapatanModal';
import { useLampir, type LampirPendapatanData } from '@/lib/sentinel/lampir-store';
import type { ParsedPendMonth } from '@/lib/data/kinerja-import';
import { jumlahPendapatanBerubah, jumlahCrrBerubah } from '@/lib/kinerja/banding-pendapatan';

const KOLOM_CRR: KolomTabel[] = [
  { id: 'no', label: 'No', wajib: true },
  { id: 'bulan', label: 'Bulan', wajib: true },
  { id: 'pendapatan', label: 'Pendapatan (Rp)' },
  { id: 'belanja_blud', label: 'Belanja BLUD (Rp)' },
  { id: 'belanja_daerah', label: 'Belanja Daerah (Rp)' },
  { id: 'pendapatan_sd', label: 'Pend. s/d' },
  { id: 'belanja_blud_sd', label: 'BLUD s/d' },
  { id: 'belanja_daerah_sd', label: 'Daerah s/d' },
  { id: 'crr_parsial', label: 'CRR Parsial %' },
  { id: 'crr_total', label: 'CRR Total %' },
  { id: 'aksi', label: 'Aksi', wajib: true },
];

interface Props {
  userId: number;
  tahun: string;
  canEdit: boolean;
  isLight?: boolean;
  /** IK-2: dipicu Rima lewat /kinerja?import=pendapatan → buka modal Import sekali. */
  autoOpenImport?: boolean;
  onImportConsumed?: () => void;
  /** Lapor ke penjaga shell E-Anggaran: ada isian belum tersimpan, atau null kalau aman. */
  onBelumTersimpan?: (pesan: string | null) => void;
}

export default function PendapatanCrrTab({ userId, tahun, canEdit, isLight = false, autoOpenImport = false, onImportConsumed, onBelumTersimpan }: Props) {
  // Surface/teks dari lib/theme; aksen ungu/pink Kinerja tetap lokal.
  const t = uiTheme(isLight);
  const cSurface     = t.card;
  const cBorder      = isLight ? 'rgba(139,92,246,.18)' : '#0C447C';
  const cTextPrimary = t.text;
  const cTextSub     = t.textSub;
  // const cTextSubAlt  = isLight ? '#374151' : '#B5D4F4'; // unused
  const cTableHeadBg = isLight ? 'linear-gradient(135deg,rgba(139,92,246,.14),rgba(236,72,153,.10))' : 'rgba(4,44,83,.9)';
  const cRowEven     = t.rowEven;
  const cRowOdd      = t.rowOdd;
  const cBoxShadow   = t.shadow;
  const cBorderHair  = isLight ? '1px solid rgba(139,92,246,.06)' : '1px solid rgba(51,65,85,.06)';
  const cAutoBg      = isLight ? 'rgba(139,92,246,.05)' : 'rgba(12,68,124,.2)';

  const [crrRows,         setCrrRows]         = useState<CrrRow[]>([]);
  const [pendapatanRows,  setPendapatanRows]  = useState<PendRow[]>([]);
  /** Isi tersimpan terakhir — pembanding "belum tersimpan". */
  const [crrDasar,        setCrrDasar]        = useState<CrrRow[]>([]);
  const [pendDasar,       setPendDasar]       = useState<PendRow[]>([]);
  const [crrAutoFilling,  setCrrAutoFilling]  = useState<boolean[]>(Array(12).fill(false));
  const [loading,         setLoading]         = useState(false);
  const [saving,          setSaving]          = useState(false);
  const [showImport,      setShowImport]      = useState(false);
  // §23 Lampirkan: hasil parse dari chat Rima (RAM store) → preload modal tanpa unggah ulang.
  const lampir = useLampir();
  const [preload, setPreload] = useState<{ data: LampirPendapatanData; name: string } | null>(null);

  // IK-2: Rima pemicu — buka modal Import sekali saat datang via ?import=pendapatan,
  // lalu beritahu parent agar flag dikonsumsi (tidak membuka berulang). Bila ada
  // lampiran dari chat Rima (§23), konsumsi (take) → modal langsung terisi previewnya.
  useEffect(() => {
    if (!autoOpenImport) return;
    if (canEdit) {
      // queueMicrotask: hindari setState sync di effect body (react-hooks/set-state-in-effect)
      queueMicrotask(() => {
        const st = lampir.take();
        if (st?.kind === 'pendapatan') setPreload({ data: st.data, name: st.fileName });
        setShowImport(true);
      });
    }
    onImportConsumed?.();
  }, [autoOpenImport, canEdit, onImportConsumed, lampir]);

  // ─── Fetchers ────────────────────────────────────────────────────────────
  const fetchCrr = useCallback(async () => {
    setLoading(true);
    try {
      const d = await fetchJson<unknown>(`/api/kinerja/pendapatan?tahun=${tahun}&type=crr`);
      if (d.ok) {
        const rows = (d as unknown as { rows: CrrRow[] }).rows;
        setCrrRows(rows); setCrrDasar(rows);
      }
      else toast.error(d.message || 'Gagal memuat CRR');
    } finally { setLoading(false); }
  }, [tahun]);

  const fetchPendapatan = useCallback(async () => {
    setLoading(true);
    try {
      const d = await fetchJson<unknown>(`/api/kinerja/pendapatan?tahun=${tahun}&type=pendapatan`);
      if (d.ok) {
        const rows = (d as unknown as { rows: PendRow[] }).rows;
        setPendapatanRows(rows); setPendDasar(rows);
      }
      else toast.error(d.message || 'Gagal memuat pendapatan');
    } finally { setLoading(false); }
  }, [tahun]);

  // O8: useAbortableEffect cegah stale data saat user ganti tahun.
  // fetchPendapatan + fetchCrr callback tetap untuk save handler.
  useAbortableEffect(async (signal) => {
    setLoading(true);
    try {
      const [dPend, dCrr] = await Promise.all([
        fetchJson<unknown>(`/api/kinerja/pendapatan?tahun=${tahun}&type=pendapatan`, { signal }),
        fetchJson<unknown>(`/api/kinerja/pendapatan?tahun=${tahun}&type=crr`, { signal }),
      ]);
      if (signal.aborted) return;
      if (dPend.ok) {
        const rows = (dPend as unknown as { rows: PendRow[] }).rows;
        setPendapatanRows(rows); setPendDasar(rows);
      }
      else toast.error(dPend.message || 'Gagal memuat pendapatan');
      if (dCrr.ok) {
        const rows = (dCrr as unknown as { rows: CrrRow[] }).rows;
        setCrrRows(rows); setCrrDasar(rows);
      }
      else toast.error(dCrr.message || 'Gagal memuat CRR');
    } finally { if (!signal.aborted) setLoading(false); }
  }, [tahun]);
  void fetchPendapatan; void fetchCrr;

  // ─── Derive CRR display rows (pendapatan override dari Sec.1) ────────────
  function getDisplayCrrRows(): CrrRow[] {
    const base = crrRows.length === 12 ? crrRows : initCrrRows();
    const withPend = base.map((r, i) => ({
      ...r,
      pendapatan: pendapatanRows[i]?.realisasi ?? 0,
    }));
    return recalcCrr(withPend);
  }

  // ─── Handlers ────────────────────────────────────────────────────────────
  function updateCrrInput(idx: number, field: CrrInputField, val: number) {
    setCrrRows((p: CrrRow[]) => {
      const base = p.length === 12 ? p : initCrrRows();
      return base.map((r: CrrRow, i: number) => i === idx ? { ...r, [field]: val } : r);
    });
  }

  async function saveCrr(force = false) {
    const rows = getDisplayCrrRows();
    setSaving(true);
    try {
      const d = await fetchJson<unknown>('/api/kinerja/pendapatan', {
        method: 'PUT',
        body: JSON.stringify({ tahun, type: 'crr', rows, force }),
      });
      if (d.ok) {
        setCrrDasar(crrRows.length === 12 ? crrRows : initCrrRows());
        toast.success(`Tersimpan ${(d as unknown as { saved: number }).saved} baris CRR`);
      }
      else if ((d as unknown as { code?: string }).code === 'PENURUNAN_DRASTIS') {
        const ok = await konfirmasiPenurunan(`CRR ${tahun}`, d as unknown as JawabanPagar);
        if (ok) { setSaving(false); await saveCrr(true); return; }
      }
      else toast.error(d.message || 'Gagal menyimpan');
    } finally { setSaving(false); }
  }

  async function autoFillBelanja(idx: number) {
    const bulanKe = idx + 1;
    setCrrAutoFilling((p: boolean[]) => p.map((v, i) => i === idx ? true : v));
    try {
      const d = await fetchJson<unknown>(`/api/kinerja/pendapatan/belanja-auto?tahun=${tahun}&bulan=${bulanKe}`);
      if (d.ok) {
        const body = d as unknown as { blud: number; daerah: number };
        if (body.blud === 0 && body.daerah === 0) {
          toast.error(`Belum ada data Realisasi ${CRR_BULAN_LABELS[idx]} — isi dulu di tab Realisasi`);
        } else {
          setCrrRows((p: CrrRow[]) => {
            const base = p.length === 12 ? p : initCrrRows();
            return base.map((row: CrrRow, i: number) => i === idx ? { ...row, belanja_blud: body.blud, belanja_daerah: body.daerah } : row);
          });
          toast.success(`${CRR_BULAN_LABELS[idx]}: BLUD ${fmtRp(body.blud)} · Daerah ${fmtRp(body.daerah)}`);
        }
      } else toast.error(d.message || 'Gagal mengambil data realisasi');
    } finally { setCrrAutoFilling((p: boolean[]) => p.map((v, i) => i === idx ? false : v)); }
  }

  function updatePendField<K extends keyof PendRow>(idx: number, field: K, val: PendRow[K]) {
    setPendapatanRows((p: PendRow[]) => {
      const base = p.length === 12 ? p : initPendapatanRows();
      return base.map((r: PendRow, i: number) => {
        if (i !== idx) return r;
        const updated = { ...r, [field]: val };
        if (field === 'target' || field === 'target_perubahan' || field === 'realisasi') {
          updated.capaian_pct = capaianPendapatan(updated);
        }
        return updated;
      });
    });
  }

  async function savePendapatan(force = false) {
    setSaving(true);
    try {
      const d = await fetchJson<unknown>('/api/kinerja/pendapatan', {
        method: 'PUT',
        body: JSON.stringify({ tahun, type: 'pendapatan', force, rows: pendapatanRows.length === 12 ? pendapatanRows : initPendapatanRows() }),
      });
      if (d.ok) {
        setPendDasar(pendapatanRows.length === 12 ? pendapatanRows : initPendapatanRows());
        toast.success(`Tersimpan ${(d as unknown as { saved: number }).saved} item pendapatan`);
      }
      else if ((d as unknown as { code?: string }).code === 'PENURUNAN_DRASTIS') {
        const ok = await konfirmasiPenurunan(`pendapatan ${tahun}`, d as unknown as JawabanPagar);
        if (ok) { setSaving(false); await savePendapatan(true); return; }
      }
      else toast.error(d.message || 'Gagal menyimpan');
    } finally { setSaving(false); }
  }

  // IK-1: terapkan hasil Import Excel ke DRAFT Section 1 (realisasi bulanan saja).
  // TIDAK menyimpan — user klik "Simpan Pendapatan" sesudah memeriksa (Model A′).
  function applyImport(months: ParsedPendMonth[]) {
    setPendapatanRows((prev: PendRow[]) => {
      const base = prev.length === 12 ? [...prev] : initPendapatanRows();
      for (const m of months) {
        const i = m.bulan_ke - 1;
        if (i < 0 || i > 11) continue;
        const capaian_pct = capaianPendapatan({ ...base[i], realisasi: m.realisasi });
        base[i] = { ...base[i], realisasi: m.realisasi, capaian_pct };
      }
      return base;
    });
  }

  const doExportPendapatanExcel = () => exportPendapatanExcel({ rows: pendapatanRows, tahun });
  const doExportCrrExcel        = () => exportCrrExcel({ rows: crrRows, tahun });

  // ─── Belum tersimpan: laporkan ke penjaga shell ──────────────────────────
  const pendapatanBerubah = jumlahPendapatanBerubah(pendDasar, pendapatanRows);
  const crrBerubah        = jumlahCrrBerubah(crrDasar, crrRows);
  useEffect(() => {
    const bagian: string[] = [];
    if (pendapatanBerubah > 0) bagian.push(`Pendapatan ${tahun}: ${pendapatanBerubah} bulan`);
    if (crrBerubah > 0) bagian.push(`CRR ${tahun}: ${crrBerubah} bulan`);
    onBelumTersimpan?.(bagian.length > 0 ? bagian.join('\n') : null);
  }, [pendapatanBerubah, crrBerubah, tahun, onBelumTersimpan]);
  useEffect(() => () => { onBelumTersimpan?.(null); }, [onBelumTersimpan]);

  // ─── Compute display data ────────────────────────────────────────────────
  const pendRows = pendapatanRows.length === 12
    ? pendapatanRows
    : CRR_BULAN_LABELS.map((b, i) => ({
        keterangan: b, target: pendapatanRows[i]?.target ?? 0,
        target_perubahan: pendapatanRows[i]?.target_perubahan ?? null,
        realisasi: pendapatanRows[i]?.realisasi ?? 0,
        capaian_pct: pendapatanRows[i]?.capaian_pct ?? 0,
      }));
  const crrDisplay = getDisplayCrrRows();
  const ringkas = ringkasTargetPendapatan(pendRows);
  const adaPerubahan = ringkas.perubahan !== null;
  const kolomPendapatan = useMemo<KolomTabel[]>(() => [
    { id: 'no', label: 'No', wajib: true },
    { id: 'bulan', label: 'Bulan', wajib: true },
    { id: 'target', label: adaPerubahan ? 'Target Murni (Rp)' : 'Target (Rp)' },
    ...(adaPerubahan ? [{ id: 'target_perubahan', label: 'Target Perubahan (Rp)' }] : []),
    { id: 'realisasi', label: 'Realisasi (Rp)' },
    { id: 'capaian', label: 'Capaian %' },
  ], [adaPerubahan]);
  const kontrolPend = useKolomTabel('pendapatan', userId, kolomPendapatan);
  const kontrolCrr = useKolomTabel('crr', userId, KOLOM_CRR);
  const kolomCrrTampil = useMemo<KolomTabel[]>(() => (
    canEdit ? KOLOM_CRR : KOLOM_CRR.filter(k => k.id !== 'aksi')
  ), [canEdit]);
  const totalReal    = ringkas.realisasi;
  const totalCapaian = ringkas.capaian;

  // Berhenti di FORM: mengisi/membuang kolom Perubahan di layar; yang menulis tetap Simpan.
  async function mulaiTargetPerubahan() {
    const ok = await confirmDialog({
      title: `Buat Target Perubahan ${tahun}?`,
      message: 'Target murni tiap bulan disalin ke kolom Target Perubahan. Ketik ulang bulan yang berubah, lalu Simpan.'
        + '\n\nSesudah tersimpan, Target Murni tidak bisa diubah lagi dan capaian dihitung dari Target Perubahan.',
      confirmLabel: 'Buat Target Perubahan',
      variant: 'primary',
    });
    if (ok) setPendapatanRows(p => buatTargetPerubahan(p.length === 12 ? p : initPendapatanRows()));
  }
  async function hapusTargetPerubahan() {
    const ok = await confirmDialog({
      title: `Batalkan Target Perubahan ${tahun}?`,
      message: `Kolom Target Perubahan (${fmtRp(ringkas.perubahan ?? 0)}) dikosongkan dan capaian kembali dihitung dari Target Murni. `
        + 'Berlaku sesudah Simpan.',
      confirmLabel: 'Batalkan Target Perubahan',
      variant: 'warning',
    });
    if (ok) setPendapatanRows(p => batalkanTargetPerubahan(p.length === 12 ? p : initPendapatanRows()));
  }
  const [totalSebar, setTotalSebar] = useState(0);
  function sebarkan() {
    const hasil = sebarkanSelisih(pendRows, totalSebar);
    if (typeof hasil === 'string') { toast.error(hasil); return; }
    setPendapatanRows(hasil);
    toast.success(`Selisih dibagi ke bulan yang belum ada realisasinya — total Perubahan ${fmtRp(totalSebar)}. Periksa, lalu Simpan.`);
  }

  const inpStyle: React.CSSProperties = { border:`1px solid ${cBorder}`, borderRadius:'5px', padding:'3px 6px', fontSize:'11px', color:cTextPrimary, background:cSurface, textAlign:'right' };
  const roStyle:  React.CSSProperties = { padding:'5px 10px', borderBottom:cBorderHair, textAlign:'right', background:cAutoBg, color:cTextSub, fontSize:'11px' };
  const thBase:   React.CSSProperties = { padding:'8px 10px', borderBottom:`2px solid ${cBorder}`, fontWeight:700, fontSize:'10px', textTransform:'uppercase', whiteSpace:'nowrap', background:cTableHeadBg };
  const thAuto:   React.CSSProperties = { ...thBase, color:cTextSub, background:cAutoBg, borderBottomColor:cBorder, textAlign:'right' };

  return (
    <div style={{ padding:'20px', display:'flex', flexDirection:'column', gap:'24px' }}>

      {/* ══ SECTION 1 — Pendapatan Target vs Realisasi ══ */}
      <div>
        <div style={{ background: isLight?'rgba(55,138,221,.14)':'rgba(55,138,221,.12)', border:'1px solid rgba(55,138,221,.3)', borderRadius:'12px', padding:'12px 16px', marginBottom:'12px', display:'flex', flexWrap:'wrap', gap:'8px', alignItems:'center', justifyContent:'space-between' }}>
          <div style={{ fontSize:'13px', fontWeight:700, color:cTextPrimary }}>
            <Banknote size="1em" style={{ marginRight:'6px', color: isLight?'#0369A1':'#7DD3FC', display:'inline', verticalAlign:'-0.125em' }} />
            Section 1 — Pendapatan (Target vs Realisasi) — {tahun}
          </div>
          <div style={{ display:'flex', gap:'6px', flexWrap:'wrap', alignItems:'center' }}>
            <span style={{ padding:'4px 10px', borderRadius:'20px', background: isLight?'rgba(29,158,117,.16)':'rgba(29,158,117,.15)', color: isLight?'#047857':'#6EE7B7', fontSize:'11px', fontWeight:700 }}>
              {adaPerubahan ? 'Target Murni' : 'Target'}: {fmtRp(ringkas.murni)}
            </span>
            {ringkas.perubahan !== null && (
              <span style={{ padding:'4px 10px', borderRadius:'20px', background: isLight?'rgba(124,92,252,.14)':'rgba(124,92,252,.15)', color: isLight?'#5B21B6':'#C4B5FD', fontSize:'11px', fontWeight:700 }}>
                Target Perubahan: {fmtRp(ringkas.perubahan)} ({ringkas.perubahan >= ringkas.murni ? '+' : '−'}{fmtRp(Math.abs(ringkas.perubahan - ringkas.murni))})
              </span>
            )}
            <span style={{ padding:'4px 10px', borderRadius:'20px', background: isLight?'rgba(55,138,221,.16)':'rgba(55,138,221,.15)', color: isLight?'#0369A1':'#7DD3FC', fontSize:'11px', fontWeight:700 }}>
              Realisasi: {fmtRp(totalReal)}
            </span>
            <span style={{ padding:'4px 10px', borderRadius:'20px', background: totalCapaian>=100?(isLight?'rgba(29,158,117,.16)':'rgba(29,158,117,.15)'):totalCapaian>=80?(isLight?'rgba(186,117,23,.16)':'rgba(186,117,23,.15)'):(isLight?'rgba(226,75,74,.16)':'rgba(226,75,74,.15)'), color: totalCapaian>=100?(isLight?'#047857':'#6EE7B7'):totalCapaian>=80?(isLight?'#B45309':'#FAC775'):(isLight?'#B91C1C':'#FCA5A5'), fontSize:'11px', fontWeight:700 }}>
              {tulisPersen(totalCapaian, 1)}
            </span>
            {canEdit && !adaPerubahan && (
              <PrimaButton variant="purple" iconLeft={<GitBranch size={14} />}
                onClick={() => mulaiTargetPerubahan()} disabled={saving}>
                Buat Target Perubahan
              </PrimaButton>
            )}
            {canEdit && adaPerubahan && (
              <PrimaButton variant="warning" iconLeft={<RotateCcw size={14} />}
                onClick={() => hapusTargetPerubahan()} disabled={saving}>
                Batalkan Target Perubahan
              </PrimaButton>
            )}
            {canEdit && (
              <PrimaButton variant="purple" iconLeft={<Upload size={14} />}
                onClick={() => setShowImport(true)} disabled={saving}>
                Import Excel
              </PrimaButton>
            )}
            {pendapatanBerubah > 0 && (
              <span style={{ alignSelf:'center', fontSize:'11px', fontWeight:700, color: isLight?'#854F0B':'#FAC775' }}>
                {pendapatanBerubah} bulan belum tersimpan
              </span>
            )}
            {canEdit && (
              <PrimaButton menulis variant="success" iconLeft={<Save size={14} />}
                onClick={() => savePendapatan()} disabled={saving}>
                {saving ? 'Menyimpan...' : 'Simpan Pendapatan'}
              </PrimaButton>
            )}
            <DownloadButton variant="excel" label="Excel" onClick={doExportPendapatanExcel} />
            <TombolKolom kontrol={kontrolPend} kolom={kolomPendapatan} isLight={isLight} />
          </div>
        </div>

        {loading ? (
          <div style={{ padding:'30px', textAlign:'center', color:cTextSub }}><Loader2 size="1em" className="animate-spin" style={{ marginRight:'8px', display:'inline', verticalAlign:'-0.125em' }} />Memuat...</div>
        ) : (
          <div className="kinerja-tabel-scroll" style={{ background:cSurface, border:`1px solid ${cBorder}`, borderRadius:'12px', boxShadow:cBoxShadow }}>
            <table style={{ width:'100%', borderCollapse:'collapse', fontSize:'12px' }}>
              <thead>
                <tr>
                  <th style={{ ...thBase, color: isLight?'#5B21B6':'#E6F1FB', textAlign:'center', width:'40px' }}>No</th>
                  <th style={{ ...thBase, color: isLight?'#5B21B6':'#E6F1FB', textAlign:'left', width:'140px' }}>Bulan</th>
                  {kontrolPend.tampil('target') && <th style={{ ...thBase, color: isLight?'#5B21B6':'#E6F1FB', textAlign:'right' }}>{adaPerubahan ? 'Target Murni (Rp)' : 'Target (Rp)'}</th>}
                  {adaPerubahan && kontrolPend.tampil('target_perubahan') && <th style={{ ...thBase, color: isLight?'#5B21B6':'#E6F1FB', textAlign:'right' }}>Target Perubahan (Rp)</th>}
                  {kontrolPend.tampil('realisasi') && <th style={{ ...thBase, color: isLight?'#5B21B6':'#E6F1FB', textAlign:'right' }}>Realisasi (Rp)</th>}
                  {kontrolPend.tampil('capaian') && <th style={{ ...thAuto, width:'100px' }}>Capaian %<span style={{ display:'block', fontSize:'8px', fontWeight:500 }}>otomatis</span></th>}
                </tr>
              </thead>
              <tbody>
                {pendRows.map((row, idx) => (
                  <tr key={idx} style={{ background: idx%2===0 ? cRowEven : cRowOdd }}>
                    <td style={{ padding:'5px 8px', borderBottom:cBorderHair, textAlign:'center', color:cTextSub }}>{idx+1}</td>
                    <td style={{ padding:'5px 8px', borderBottom:cBorderHair, fontWeight:700, color:cTextPrimary }}>{CRR_BULAN_LABELS[idx]}</td>
                    {kontrolPend.tampil('target') && (
                      <td style={{ padding:'3px 6px', borderBottom:cBorderHair, textAlign:'right' }}>
                        {/* Murni final sejak ada Perubahan — server juga menolaknya (TARGET_MURNI_FINAL). */}
                        {canEdit && !adaPerubahan
                          ? <InputNominal value={row.target} onChange={v => updatePendField(idx,'target', v)} style={{ ...inpStyle, width:'130px' }} />
                          : <span style={{ color: isLight?'#0369A1':'#7DD3FC', fontWeight:600 }}>{fmtRp(row.target)}</span>}
                      </td>
                    )}
                    {adaPerubahan && kontrolPend.tampil('target_perubahan') && (
                      <td style={{ padding:'3px 6px', borderBottom:cBorderHair, textAlign:'right' }}>
                        {canEdit
                          ? <InputNominal value={row.target_perubahan ?? 0} onChange={v => updatePendField(idx,'target_perubahan', v)} style={{ ...inpStyle, width:'130px' }} />
                          : <span style={{ color: isLight?'#5B21B6':'#C4B5FD', fontWeight:600 }}>{fmtRp(row.target_perubahan ?? 0)}</span>}
                      </td>
                    )}
                    {kontrolPend.tampil('realisasi') && (
                      <td style={{ padding:'3px 6px', borderBottom:cBorderHair, textAlign:'right' }}>
                        {canEdit
                          ? <InputNominal value={row.realisasi} onChange={v => updatePendField(idx,'realisasi', v)} style={{ ...inpStyle, width:'130px' }} />
                          : <span style={{ color: isLight?'#047857':'#6EE7B7', fontWeight:600 }}>{fmtRp(row.realisasi)}</span>}
                      </td>
                    )}
                    {kontrolPend.tampil('capaian') && (
                      <td style={{ ...roStyle }}>
                        <span style={{ fontWeight:800, color: row.capaian_pct>=100?'#16a34a':row.capaian_pct>=80?'#f59e0b':'#dc2626' }}>
                          {tulisPersen(row.capaian_pct)}
                        </span>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {adaPerubahan && canEdit && (
          <div style={{ marginTop:'10px', padding:'8px 14px', borderRadius:'8px', border:`1px solid ${cBorder}`, background:cSurface, fontSize:'11px', color:cTextSub, display:'flex', flexWrap:'wrap', alignItems:'center', gap:'8px' }}>
            <span>Total Target Perubahan yang diinginkan:</span>
            <InputNominal value={totalSebar} onChange={setTotalSebar} style={{ ...inpStyle, width:'150px' }} />
            <PrimaButton variant="ghost" onClick={sebarkan} disabled={saving || totalSebar <= 0}>
              Sebarkan selisih ke bulan tanpa realisasi
            </PrimaButton>
            <span>Bulan yang sudah ada realisasinya tidak diubah.</span>
          </div>
        )}

        <div style={{ marginTop:'10px', padding:'8px 14px', borderRadius:'8px', background: isLight?'rgba(124,92,252,.10)':'rgba(124,92,252,.1)', border:'1px solid rgba(124,92,252,.25)', fontSize:'11px', color: isLight?'#5B21B6':'#C4B5FD', display:'flex', alignItems:'center', gap:'8px' }}>
          <ArrowDown size="1em" style={{ flexShrink:0 }} />
          Kolom <strong>Realisasi</strong> Section 1 di atas otomatis mengisi kolom <strong>Pendapatan</strong> di Section 2 (CRR) di bawah.
        </div>
      </div>

      {/* ══ SECTION 2 — CRR ══ */}
      <div>
        <div style={{ background: isLight?'rgba(186,117,23,.12)':'rgba(186,117,23,.1)', border:'1px solid rgba(186,117,23,.3)', borderRadius:'12px', padding:'12px 16px', marginBottom:'12px', display:'flex', flexWrap:'wrap', gap:'8px', alignItems:'center', justifyContent:'space-between' }}>
          <div style={{ fontSize:'13px', fontWeight:700, color:cTextPrimary }}>
            <Percent size="1em" style={{ marginRight:'6px', color:'#f59e0b', display:'inline', verticalAlign:'-0.125em' }} />
            Section 2 — CRR (Cost Recovery Rate) — {tahun}
            <span style={{ marginLeft:'10px', fontSize:'11px', fontWeight:500, color:cTextSub }}>Belanja BLUD & Daerah input · Pendapatan &amp; CRR otomatis</span>
          </div>
          <div style={{ display:'flex', gap:'6px', flexWrap:'wrap', alignItems:'center' }}>
            {crrBerubah > 0 && (
              <span style={{ fontSize:'11px', fontWeight:700, color: isLight?'#854F0B':'#FAC775' }}>
                {crrBerubah} bulan belum tersimpan
              </span>
            )}
            {canEdit && (
              <PrimaButton menulis variant="success" iconLeft={<Save size={14} />}
                onClick={() => saveCrr()} disabled={saving}>
                {saving ? 'Menyimpan...' : 'Simpan CRR'}
              </PrimaButton>
            )}
            <DownloadButton variant="excel" label="Excel" onClick={doExportCrrExcel} />
            <TombolKolom kontrol={kontrolCrr} kolom={kolomCrrTampil} isLight={isLight} />
          </div>
        </div>

        {loading ? (
          <div style={{ padding:'30px', textAlign:'center', color:cTextSub }}><Loader2 size="1em" className="animate-spin" style={{ marginRight:'8px', display:'inline', verticalAlign:'-0.125em' }} />Memuat CRR...</div>
        ) : (
          <div className="kinerja-tabel-scroll" style={{ background:cSurface, border:`1px solid ${cBorder}`, borderRadius:'12px', boxShadow:cBoxShadow }}>
            <table style={{ minWidth:'max-content', borderCollapse:'collapse', fontSize:'11px', width:'100%' }}>
              <thead>
                <tr>
                  <th style={{ ...thBase, color: isLight?'#5B21B6':'#E6F1FB', textAlign:'center', minWidth:'36px' }}>No</th>
                  <th style={{ ...thBase, color: isLight?'#5B21B6':'#E6F1FB', textAlign:'left', minWidth:'84px' }}>Bulan</th>
                  {kontrolCrr.tampil('pendapatan') && <th style={{ ...thAuto, minWidth:'116px' }}>Pendapatan (Rp)<span style={{ display:'block', fontSize:'8px', fontWeight:500 }}>dari Sec.1</span></th>}
                  {kontrolCrr.tampil('belanja_blud') && <th style={{ ...thBase, color: isLight?'#5B21B6':'#E6F1FB', textAlign:'right', minWidth:'132px' }}>Belanja BLUD (Rp)</th>}
                  {kontrolCrr.tampil('belanja_daerah') && <th style={{ ...thBase, color: isLight?'#5B21B6':'#E6F1FB', textAlign:'right', minWidth:'132px' }}>Belanja Daerah (Rp)</th>}
                  {kontrolCrr.tampil('pendapatan_sd') && <th style={{ ...thAuto, minWidth:'102px' }}>Pend. s/d<span style={{ display:'block', fontSize:'8px', fontWeight:500 }}>otomatis</span></th>}
                  {kontrolCrr.tampil('belanja_blud_sd') && <th style={{ ...thAuto, minWidth:'102px' }}>BLUD s/d<span style={{ display:'block', fontSize:'8px', fontWeight:500 }}>otomatis</span></th>}
                  {kontrolCrr.tampil('belanja_daerah_sd') && <th style={{ ...thAuto, minWidth:'102px' }}>Daerah s/d<span style={{ display:'block', fontSize:'8px', fontWeight:500 }}>otomatis</span></th>}
                  {kontrolCrr.tampil('crr_parsial') && <th style={{ ...thAuto, minWidth:'78px' }}>CRR Parsial %<span style={{ display:'block', fontSize:'8px', fontWeight:500 }}>otomatis</span></th>}
                  {kontrolCrr.tampil('crr_total') && <th style={{ ...thAuto, minWidth:'78px' }}>CRR Total %<span style={{ display:'block', fontSize:'8px', fontWeight:500 }}>otomatis</span></th>}
                  {canEdit && kontrolCrr.tampil('aksi') && <th className="kinerja-th-aksi" style={{ ...thBase, color: isLight?'#5B21B6':'#E6F1FB', textAlign:'center', minWidth:'48px', position:'sticky', right:0, background: isLight?'rgba(255,255,255,.95)':'rgba(4,44,83,.95)', zIndex:2 }}>Aksi</th>}
                </tr>
              </thead>
              <tbody>
                {crrDisplay.map((row, idx) => {
                  const hasData = row.pendapatan > 0 || row.belanja_blud > 0 || row.belanja_daerah > 0;
                  const filling = crrAutoFilling[idx];
                  return (
                    <tr key={idx} style={{ background: idx%2===0 ? cRowEven : cRowOdd }}>
                      <td style={{ padding:'5px 8px', borderBottom:cBorderHair, textAlign:'center', color:cTextSub }}>{idx+1}</td>
                      <td style={{ padding:'5px 8px', borderBottom:cBorderHair, fontWeight:700, color:cTextPrimary }}>{row.bulan}</td>

                      {kontrolCrr.tampil('pendapatan') && (
                        <td style={{ ...roStyle, color: row.pendapatan > 0 ? (isLight?'#047857':'#6EE7B7') : cTextSub }}>
                          {row.pendapatan > 0 ? fmtRp(row.pendapatan) : <span style={{ opacity:.5 }}>—</span>}
                        </td>
                      )}

                      {kontrolCrr.tampil('belanja_blud') && (
                        <td style={{ padding:'3px 6px', borderBottom:cBorderHair, textAlign:'right' }}>
                          {canEdit
                            ? <InputNominal value={row.belanja_blud} onChange={v => updateCrrInput(idx,'belanja_blud', v)} style={{ ...inpStyle, width:'100%' }} />
                            : <span style={{ color: isLight?'#B45309':'#FAC775', fontWeight:600 }}>{fmtRp(row.belanja_blud)}</span>}
                        </td>
                      )}

                      {kontrolCrr.tampil('belanja_daerah') && (
                        <td style={{ padding:'3px 6px', borderBottom:cBorderHair, textAlign:'right' }}>
                          {canEdit
                            ? <InputNominal value={row.belanja_daerah} onChange={v => updateCrrInput(idx,'belanja_daerah', v)} style={{ ...inpStyle, width:'100%' }} />
                            : <span style={{ color: isLight?'#B91C1C':'#FCA5A5', fontWeight:600 }}>{fmtRp(row.belanja_daerah)}</span>}
                        </td>
                      )}

                      {kontrolCrr.tampil('pendapatan_sd') && <td style={roStyle}>{hasData ? fmtRp(row.pendapatan_sd) : <span style={{ opacity:.4 }}>—</span>}</td>}
                      {kontrolCrr.tampil('belanja_blud_sd') && <td style={roStyle}>{hasData ? fmtRp(row.belanja_blud_sd) : <span style={{ opacity:.4 }}>—</span>}</td>}
                      {kontrolCrr.tampil('belanja_daerah_sd') && <td style={roStyle}>{hasData ? fmtRp(row.belanja_daerah_sd) : <span style={{ opacity:.4 }}>—</span>}</td>}

                      {kontrolCrr.tampil('crr_parsial') && (
                        <td style={{ ...roStyle, fontWeight:700, color: !hasData ? cTextSub : row.crr_parsial_pct >= 100 ? '#16a34a' : row.crr_parsial_pct >= 80 ? '#f59e0b' : '#dc2626' }}>
                          {hasData ? tulisPersen(row.crr_parsial_pct) : '—'}
                        </td>
                      )}
                      {kontrolCrr.tampil('crr_total') && (
                        <td style={{ ...roStyle, fontWeight:700, color: !hasData ? cTextSub : row.crr_total_pct >= 100 ? '#16a34a' : row.crr_total_pct >= 80 ? '#f59e0b' : '#dc2626' }}>
                          {hasData ? tulisPersen(row.crr_total_pct) : '—'}
                        </td>
                      )}
                      {canEdit && kontrolCrr.tampil('aksi') && (
                        <td style={{ padding:'3px 6px', borderBottom:cBorderHair, textAlign:'center', position:'sticky', right:0, zIndex:1, background: idx%2===0 ? cRowEven : cRowOdd }}>
                          <Tip label={`Auto-isi BLUD & Daerah dari Realisasi ${row.bulan}`}>
                            <button
                              type="button"
                              onClick={() => autoFillBelanja(idx)}
                              disabled={filling}
                              aria-label={`Auto-isi BLUD & Daerah dari Realisasi ${row.bulan}`}
                              style={{ width:'30px', height:'30px', borderRadius:'6px', border:`1.5px solid ${isLight?'#D97706':'#F59E0B'}`, background: filling ? (isLight?'#FBBF24':'rgba(245,158,11,.2)') : (isLight?'#F59E0B':'rgba(245,158,11,.3)'), cursor: filling ? 'not-allowed':'pointer', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0, transition:'all .18s', opacity: filling ? 0.6 : 1, boxShadow: isLight?'0 1px 3px rgba(217,119,6,.45)':'0 0 8px rgba(245,158,11,.4)' }}>
                              {filling
                                ? <Loader2 size={13} className="animate-spin" color={isLight?'#FFFFFF':'#FCD34D'} />
                                : <Pencil size={13} color={isLight?'#FFFFFF':'#FCD34D'} />}
                            </button>
                          </Tip>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showImport && (
        <ImportPendapatanModal isLight={isLight} preload={preload?.data} preloadName={preload?.name}
          onApply={applyImport} onClose={() => { setShowImport(false); setPreload(null); }} />
      )}
    </div>
  );
}
