'use client';
// ─── PRIMA E-Anggaran — Rekening Tab ───────────────────────────────────────────
// O2: extract dari kinerja-client.tsx renderRekeningPanel (line 1235-1429).
// CRUD sederhana — form 4 dropdown hierarki (program/kegiatan/sub/uraian SSK)
// + input uraian + sumber. State lokal: rekForm + rekEditIdx.
//
// rekeningRows TIDAK di-lokalisasi karena di-share dengan SSK tab (Inject
// dari Rekening) — tetap di shell, di-pass via props.

import { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { konfirmasiPenurunan, type JawabanPagar } from '@/lib/kinerja/konfirmasi-simpan';
import { paguTerlampaui, tanyaAlasanPagu } from '@/components/renaksi/alasan-pagu';
import { fetchJson } from '@/lib/shared/api';
import { Pencil, Plus, Save, Upload, History } from 'lucide-react';
import DeleteButton from '@/components/ui/DeleteButton';
import { TableSkeleton } from '@/components/ui/table-skeleton';
import PrimaButton from '@/components/ui/PrimaButton';
import PillTab, { PillTabGroup } from '@/components/kinerja/PillTab';
import DownloadButton from '@/components/ui/DownloadButton';
import type { SumberSSK, RekeningRow, RekForm, MasterOpts } from '../_types';
import { SUMBER_LIST, emptyRekForm } from '../_utils';
import { exportRekeningExcel } from '../_exports';
import ImportRekeningModal from '@/components/kinerja/ImportRekeningModal';
import RiwayatSimpanModal from '@/components/kinerja/RiwayatSimpanModal';
import OpsiDiLuarMaster from '@/components/kinerja/OpsiDiLuarMaster';
import LencanaRenaksi from '@/components/renaksi/LencanaRenaksi';
import { namaBertanda, tandaRantai } from '@/lib/kinerja/asal-renaksi';
import type { BarisRekening } from '@/lib/kinerja/gabung-rekening';
import { cocokInduk, namaUnik } from '@/lib/kinerja/master-nama';
import { penandaUntukUraianSsk, opsiIndikatorMaster, labelOpsiIndikator } from '@/lib/kinerja/indikator-renaksi';
import type { MasterRow } from '../_types';
import { kalimatJalarRekening, type RingkasJalarRekening } from '@/lib/kinerja/rekening-menjalar';
import { adaJalaran, jumlahJalaran } from '@/lib/kinerja/master-ubah';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { uiTheme } from '@/lib/theme';
import { petaKelompokSsk, kelompokUntukRekening } from '@/lib/kinerja/kelompok-belanja';
import type { SskRow } from '../_types';

interface Props {
  rekeningRows: RekeningRow[];
  setRekeningRows: React.Dispatch<React.SetStateAction<RekeningRow[]>>;
  activeSumber: SumberSSK;
  setActiveSumber: (s: SumberSSK) => void;
  /** Isi tersimpan terakhir — diperbarui sesudah Simpan berhasil. */
  setRekeningDasar: React.Dispatch<React.SetStateAction<RekeningRow[]>>;
  /** Baris di layar yang belum sama dengan isi tersimpan (dari shell). */
  belumTersimpan?: number;
  masterOpts: MasterOpts;
  sskRows?: SskRow[];
  tahun: string;
  canEdit: boolean;
  loadingData: boolean;
  saving: boolean;
  setSaving: React.Dispatch<React.SetStateAction<boolean>>;
  /** Dipanggil setelah impor membuat entri Master — dropdown tab lain ikut disegarkan. */
  onMasterOptsRefresh: () => void;
  isLight?: boolean;
}

export default function RekeningTab({
  rekeningRows, setRekeningRows, activeSumber, setActiveSumber,
  setRekeningDasar, belumTersimpan = 0,
  masterOpts, sskRows = [], tahun, canEdit, loadingData, saving, setSaving,
  onMasterOptsRefresh, isLight = false,
}: Props) {
  // Surface/teks dari lib/theme; aksen ungu/pink Kinerja tetap lokal.
  const t = uiTheme(isLight);
  const cSurface     = t.card;
  const cSurfaceForm = isLight ? 'rgba(139,92,246,.06)' : 'rgba(4,44,83,.8)';
  const cBorder      = isLight ? 'rgba(139,92,246,.18)' : '#0C447C';
  const cTextPrimary = t.text;
  const cTextSub     = t.textSub;
  const cTextSubAlt  = t.textSubAlt;
  const cInputBorder = isLight ? 'rgba(139,92,246,.25)' : '#185FA5';
  const cTableHeadBg = isLight ? 'linear-gradient(135deg,rgba(139,92,246,.14),rgba(236,72,153,.10))' : 'rgba(4,44,83,.9)';
  const cRowEven     = t.rowEven;
  const cRowOdd      = t.rowOdd;
  const cBoxShadow   = t.shadow;
  const cBorderHair  = isLight ? '1px solid rgba(139,92,246,.06)' : '1px solid rgba(51,65,85,.06)';

  const [rekForm,    setRekForm]    = useState<RekForm>(emptyRekForm());
  const [rekEditIdx, setRekEditIdx] = useState<number | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [showRiwayat, setShowRiwayat] = useState(false);
  const [ubahInd, setUbahInd] = useState<MasterRow | null>(null);
  const [indikatorPilih, setIndikatorPilih] = useState('');
  const [simpanInd, setSimpanInd] = useState(false);
  const daftarIndikator = masterOpts.indikatorRenaksi ?? [];
  const petaKelompok = useMemo(
    () => petaKelompokSsk(sskRows, masterOpts.kelompokBelanja ?? []),
    [sskRows, masterOpts.kelompokBelanja],
  );

  const selStyle: React.CSSProperties = {
    width:'100%', border:`1.5px solid ${cInputBorder}`, borderRadius:'9px',
    padding:'7px 12px', fontSize:'13px', color:cTextPrimary, background:cSurface,
    boxSizing:'border-box', cursor:'pointer', WebkitAppearance:'none',
  };
  const lblStyle: React.CSSProperties = {
    display:'block', fontSize:'11px', fontWeight:700, color:cTextSubAlt,
    textTransform:'uppercase', letterSpacing:'.05em', marginBottom:'5px',
  };

  // Pilihan berantai lewat SATU aturan (`cocokInduk`, sama dengan tab Master). Dulu Kegiatan
  // memeriksa baris PERTAMA yang bernama sama, jadi kegiatan senama di program lain ikut
  // lenyap atau ikut tampil.
  const induk = { program: rekForm.program, kegiatan: rekForm.kegiatan, subkegiatan: rekForm.subkegiatan };
  const opsiProgram   = [...new Set(masterOpts.program)];
  const barisKegiatan = masterOpts.kegiatanRows.filter(r => cocokInduk(r, { program: induk.program }));
  const barisSub      = masterOpts.subkegiatanRows.filter(r => cocokInduk(r, { program: induk.program, kegiatan: induk.kegiatan }));
  const opsiKegiatan  = namaUnik(barisKegiatan);
  const opsiSub       = namaUnik(barisSub);
  const opsiUraianSsk = namaUnik(masterOpts.sskRows.filter(r => cocokInduk(r, induk)));
  const pilihanIndikatorUbah = ubahInd
    ? opsiIndikatorMaster(daftarIndikator,
        { program: ubahInd.program_ref, kegiatan: ubahInd.kegiatan_ref, subkegiatan: ubahInd.subkegiatan_ref },
        ubahInd.renaksi_indikator_id ?? null)
    : { opsi: [], pesan: null };
  const opsiIndikatorUbah = pilihanIndikatorUbah.opsi;
  // Tanda "Renaksi" diturunkan dari Master, tidak disimpan di rekening (konsep renaksi-terhubung §5.2).
  const bertandaProgram  = namaBertanda(masterOpts.programRows);
  const bertandaKegiatan = namaBertanda(barisKegiatan);
  const bertandaSub      = namaBertanda(barisSub);
  const masterBerasal = useMemo(
    () => [...masterOpts.programRows, ...masterOpts.kegiatanRows, ...masterOpts.subkegiatanRows],
    [masterOpts.programRows, masterOpts.kegiatanRows, masterOpts.subkegiatanRows],
  );
  const labelOpsi = (v: string, bertanda: Set<string>) => bertanda.has(v) ? `${v}  · Renaksi` : v;

  function addRekRow() {
    if (!rekForm.uraian.trim()) { toast.error('Uraian wajib diisi'); return; }
    if (rekEditIdx !== null) {
      setRekeningRows(p => p.map((r,i) => i === rekEditIdx ? { ...r, ...rekForm } : r));
      setRekEditIdx(null);
    } else {
      setRekeningRows(p => [...p, { id: 0, ...rekForm }]);
    }
    // Pertahankan pilihan program/kegiatan/subkegiatan/uraian_ssk agar tidak perlu pilih ulang
    setRekForm(p => ({ ...p, uraian: '', sumber_anggaran: '' }));
  }

  function bukaUbahIndikator(m: MasterRow) {
    setUbahInd(m);
    setIndikatorPilih(m.renaksi_indikator_id != null ? String(m.renaksi_indikator_id) : '');
  }

  async function simpanUbahIndikator() {
    if (!ubahInd) return;
    setSimpanInd(true);
    try {
      const d = await fetchJson<unknown>(`/api/kinerja/master/${ubahInd.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          nama: ubahInd.nama, program_ref: ubahInd.program_ref, kegiatan_ref: ubahInd.kegiatan_ref,
          subkegiatan_ref: ubahInd.subkegiatan_ref,
          renaksi_indikator_id: indikatorPilih ? Number(indikatorPilih) : null,
        }),
      });
      if (!d.ok) { toast.error(d.message || 'Gagal menyimpan penanda indikator'); return; }
      toast.success('Penanda indikator Renaksi tersimpan');
      setUbahInd(null);
      onMasterOptsRefresh();
    } finally { setSimpanInd(false); }
  }

  function editRekRow(idx: number) {
    const r = rekeningRows[idx];
    setRekForm({ uraian: r.uraian, uraian_ssk: r.uraian_ssk??'', sumber_anggaran: r.sumber_anggaran??'', program: r.program??'', kegiatan: r.kegiatan??'', subkegiatan: r.subkegiatan??'' });
    setRekEditIdx(idx);
  }

  function deleteRekRow(idx: number) {
    setRekeningRows(p => p.filter((_,i) => i !== idx));
  }

  /**
   * Muat snapshot ke layar. Beda dari SSK & Realisasi: tabel ini memang TIDAK
   * punya gembok optimistik, jadi `version` null di sini normal dan diabaikan —
   * bukan kelalaian yang perlu dibatalkan.
   */
  function pulihkanRekening(isi: unknown[], _version: number | null, item: { id: number; disimpan_pada: string }) {
    setRekeningRows((isi as RekeningRow[]).map(r => ({ ...r, id: 0 })));
    asalPulihkanRef.current = { id: item.id, disimpan_pada: item.disimpan_pada };
    toast.success(`${isi.length} baris dimuat ke layar — belum tersimpan, periksa lalu tekan Simpan.`);
  }

  async function saveRekening(force = false, jalarkan = false, alasanPagu: string | null = null) {
    setSaving(true);
    try {
      const d = await fetchJson<unknown>('/api/kinerja/rekening', {
        method: 'PUT',
        body: JSON.stringify({ tahun, sumber: activeSumber, rows: rekeningRows, force, jalarkan,
          alasan_pagu_renaksi: alasanPagu ?? undefined,
          asal_pulihkan: asalPulihkanRef.current ?? undefined }),
      });
      const isi = d as unknown as { code?: string; saved?: number; rows?: RekeningRow[]; jalaran?: RingkasJalarRekening };
      if (d.ok) {
        const ikut = isi.jalaran && adaJalaran(isi.jalaran.dampak) ? ` — ${jumlahJalaran(isi.jalaran.dampak)} baris RKO/Realisasi ikut berganti` : '';
        toast.success(`Tersimpan ${isi.saved} rekening${ikut}`);
        // id lama sudah tidak ada sesudah Simpan; suntingan berikutnya dipasangkan lewat id baru.
        if (isi.rows) setRekeningRows(isi.rows);
        setRekeningDasar(isi.rows ?? rekeningRows);
        // Sudah tercatat di audit simpan ini; simpan berikutnya bukan lagi pulihan.
        asalPulihkanRef.current = null;
      }
      else if (isi.code === 'PENURUNAN_DRASTIS') {
        const ok = await konfirmasiPenurunan(`rekening ${activeSumber}`, d as unknown as JawabanPagar);
        if (ok) { setSaving(false); await saveRekening(true, jalarkan, alasanPagu); return; }
      }
      else if (paguTerlampaui(d)) {
        // Sumber dana & sub kegiatan rekening menentukan ke mana pagu RKO-nya dihitung.
        const alasan = await tanyaAlasanPagu(d, 'rko');
        if (alasan) { setSaving(false); await saveRekening(force, jalarkan, alasan); return; }
      }
      else if (isi.code === 'PERLU_KONFIRMASI_JALAR' && isi.jalaran) {
        const ok = await confirmDialog({
          title: `Simpan rekening ${activeSumber}`,
          message: kalimatJalarRekening(isi.jalaran),
          variant: 'primary',
          confirmLabel: adaJalaran(isi.jalaran.dampak) ? 'Simpan & ikut ubah' : 'Simpan',
        });
        if (ok) { setSaving(false); await saveRekening(force, true, alasanPagu); return; }
      }
      else toast.error(d.message || 'Gagal menyimpan');
    } finally { setSaving(false); }
  }

  const doExportRekeningExcel = () => exportRekeningExcel({
    rows: rekeningRows, sumber: activeSumber, tahun,
    sskRows, kelompokBelanja: masterOpts.kelompokBelanja ?? [],
  });

  // Impor berhenti di FORM: tabel terisi, penulisan tetap lewat tombol Simpan.
  // Entri Master yang menyertainya sudah ditulis di dalam modal (tab Master layar
  // lain, tak bisa dititipkan ke Simpan tab ini) — dropdown perlu disegarkan.
  /**
   * Snapshot yang jadi asal isi layar — ikut body Simpan, berhenti di detail
   * audit. WAJIB dilepas di SETIAP jalur lain yang mengganti isi tabel, dan
   * sesudah Simpan berhasil: kalau tertinggal, simpan berikutnya mengaku
   * pulihan padahal bukan.
   */
  const asalPulihkanRef = useRef<{ id: number; disimpan_pada: string } | null>(null);

  function terapkanImport(rows: BarisRekening[], masterDibuat: number) {
    asalPulihkanRef.current = null;
    setRekeningRows(rows.map(r => ({ id: 0, ...r })));
    setRekForm(emptyRekForm());
    setRekEditIdx(null);
    if (masterDibuat > 0) onMasterOptsRefresh();
    toast.success(
      `${rows.length} baris masuk ke tabel${masterDibuat > 0 ? `, ${masterDibuat} entri Master dibuat` : ''}`
      + ' — periksa lalu klik Simpan',
    );
  }

  return (
    <div style={{ padding:'20px' }}>
      {/* Sumber tabs — style sama dengan Master */}
      <PillTabGroup isLight={isLight} ariaLabel="Sumber data" style={{ marginBottom:'16px' }}>
        {SUMBER_LIST.map(s => (
          <PillTab key={s} active={activeSumber === s} isLight={isLight}
            onClick={() => setActiveSumber(s)}>
            {s}
          </PillTab>
        ))}
      </PillTabGroup>

      {/* Form card */}
      {canEdit && (
        <div style={{ background:cSurfaceForm, border:`1px solid ${cBorder}`, borderRadius:'14px', padding:'18px 20px', marginBottom:'16px', boxShadow:cBoxShadow }}>

          {/* Row 1: Program | Kegiatan | Sub Kegiatan */}
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:'12px', marginBottom:'12px' }}>
            <div>
              <label style={lblStyle}>Program</label>
              <select value={rekForm.program} onChange={e => setRekForm(p => ({ ...p, program: e.target.value, kegiatan: '', subkegiatan: '', uraian_ssk: '' }))} style={selStyle}>
                <option value="">-- Pilih Program --</option>
                {opsiProgram.map(v => <option key={v} value={v}>{labelOpsi(v, bertandaProgram)}</option>)}
                <OpsiDiLuarMaster nilai={rekForm.program} opsi={opsiProgram} />
              </select>
            </div>
            <div>
              <label style={lblStyle}>Kegiatan</label>
              <select
                value={rekForm.kegiatan}
                onChange={e => setRekForm(p => ({ ...p, kegiatan: e.target.value, subkegiatan: '', uraian_ssk: '' }))}
                disabled={!rekForm.program}
                style={{ ...selStyle, opacity: rekForm.program ? 1 : 0.5, cursor: rekForm.program ? 'pointer' : 'not-allowed' }}
              >
                <option value="">{rekForm.program ? '-- Pilih Kegiatan --' : '-- Pilih Program dulu --'}</option>
                {opsiKegiatan.map(v => <option key={v} value={v}>{labelOpsi(v, bertandaKegiatan)}</option>)}
                <OpsiDiLuarMaster nilai={rekForm.kegiatan} opsi={opsiKegiatan} />
              </select>
            </div>
            <div>
              <label style={lblStyle}>Sub Kegiatan</label>
              <select
                value={rekForm.subkegiatan}
                onChange={e => setRekForm(p => ({ ...p, subkegiatan: e.target.value, uraian_ssk: '' }))}
                disabled={!rekForm.kegiatan}
                style={{ ...selStyle, opacity: rekForm.kegiatan ? 1 : 0.5, cursor: rekForm.kegiatan ? 'pointer' : 'not-allowed' }}
              >
                <option value="">{rekForm.kegiatan ? '-- Pilih Sub Kegiatan --' : '-- Pilih Kegiatan dulu --'}</option>
                {opsiSub.map(v => <option key={v} value={v}>{labelOpsi(v, bertandaSub)}</option>)}
                <OpsiDiLuarMaster nilai={rekForm.subkegiatan} opsi={opsiSub} />
              </select>
            </div>
          </div>

          {/* Row 2: Uraian SSK full width */}
          <div style={{ marginBottom:'12px' }}>
            <label style={lblStyle}>Uraian SSK</label>
            <select
              value={rekForm.uraian_ssk}
              onChange={e => setRekForm(p => ({ ...p, uraian_ssk: e.target.value }))}
              disabled={!rekForm.subkegiatan}
              style={{ ...selStyle, opacity: rekForm.subkegiatan ? 1 : 0.5, cursor: rekForm.subkegiatan ? 'pointer' : 'not-allowed' }}
            >
              <option value="">{rekForm.subkegiatan ? '-- Pilih Uraian SSK --' : '-- Pilih Sub Kegiatan dulu --'}</option>
              {opsiUraianSsk.map(v => <option key={v} value={v}>{v}</option>)}
              <OpsiDiLuarMaster nilai={rekForm.uraian_ssk} opsi={opsiUraianSsk} />
            </select>
          </div>

          {/* Row 3: Uraian (text bebas) */}
          <div style={{ marginBottom:'12px' }}>
            <label style={{ ...lblStyle, color: isLight?'#0369A1':'#7DD3FC' }}>Rekening Belanja</label>
            <input value={rekForm.uraian} onChange={e => setRekForm(p => ({ ...p, uraian: e.target.value }))}
              placeholder="Contoh: Belanja Gaji Pegawai"
              style={{ width:'100%', border:`1.5px solid ${cInputBorder}`, borderRadius:'9px', padding:'9px 14px', fontSize:'14px', color:cTextPrimary, background:cSurface, boxSizing:'border-box', outline:'none' }} />
          </div>

          {/* Row 4: Sumber Anggaran */}
          <div style={{ marginBottom:'16px' }}>
            <label style={lblStyle}>Sumber Anggaran</label>
            <select value={rekForm.sumber_anggaran} onChange={e => setRekForm(p => ({ ...p, sumber_anggaran: e.target.value }))} style={selStyle}>
              <option value="">-- Pilih Sumber --</option>
              {masterOpts.sumber_anggaran.map(v => <option key={v} value={v}>{v}</option>)}
            </select>
          </div>

          {/* Buttons */}
          <div style={{ display:'flex', justifyContent:'flex-end', gap:'8px', flexWrap:'wrap', alignItems:'center' }}>
            {belumTersimpan > 0 && (
              <span style={{ marginRight:'auto', fontSize:'12px', fontWeight:700, color: isLight?'#854F0B':'#FAC775' }}>
                {belumTersimpan} baris belum tersimpan
              </span>
            )}
            {rekEditIdx !== null && (
              <PrimaButton variant="ghost" onClick={() => { setRekForm(emptyRekForm()); setRekEditIdx(null); }}>
                Batal Edit
              </PrimaButton>
            )}
            <PrimaButton variant="purple" iconLeft={<Plus size={14} />}
              onClick={addRekRow} disabled={!rekForm.uraian.trim()}>
              {rekEditIdx !== null ? 'Update' : 'Tambah'}
            </PrimaButton>
            <PrimaButton menulis variant="success" iconLeft={<Save size={14} />}
              onClick={() => saveRekening()} disabled={saving || rekeningRows.length === 0}>
              {saving ? 'Menyimpan...' : 'Simpan'}
            </PrimaButton>
            <PrimaButton variant="ghost" iconLeft={<Upload size={14} />}
              onClick={() => setShowImport(true)} disabled={saving}>
              Import
            </PrimaButton>
            <PrimaButton variant="ghost" iconLeft={<History size={14} />}
              onClick={() => setShowRiwayat(true)} disabled={saving}>
              Riwayat Simpan
            </PrimaButton>
            <DownloadButton variant="excel" label="Excel" onClick={doExportRekeningExcel} />
          </div>
        </div>
      )}

      {showImport && (
        <ImportRekeningModal
          tahun={tahun}
          sumber={activeSumber}
          rowsSekarang={rekeningRows}
          tersedia={{
            program:         masterOpts.program,
            kegiatan:        masterOpts.kegiatan,
            subkegiatan:     masterOpts.subkegiatan,
            uraian_ssk:      masterOpts.uraian_ssk,
            sumber_anggaran: masterOpts.sumber_anggaran,
          }}
          isLight={isLight}
          onApply={terapkanImport}
          onClose={() => setShowImport(false)}
        />
      )}

      {showRiwayat && (
        <RiwayatSimpanModal jenis="REKENING" tahun={tahun} sumber={activeSumber}
          barisSekarang={rekeningRows.length} isLight={isLight}
          onPulihkan={pulihkanRekening} onClose={() => setShowRiwayat(false)} />
      )}

      {/* Tabel */}
      <div style={{ background:cSurface, border:`1px solid ${cBorder}`, borderRadius:'12px', overflowX:'auto', boxShadow:cBoxShadow }}>
        {loadingData ? (
          <TableSkeleton rows={6} cols={canEdit ? 11 : 10} />
        ) : (
          <table style={{ minWidth:'100%', borderCollapse:'collapse', fontSize:'12px' }}>
            <thead>
              <tr style={{ background:cTableHeadBg }}>
                {['No','Program','Kegiatan','Sub Kegiatan','Uraian SSK','Jenis Belanja','Sub-jenis Belanja','Indikator Renaksi','Rekening Belanja','Sumber'].map(h => (
                  <th key={h} style={{ padding:'10px 12px', borderBottom:`2px solid ${cBorder}`, fontWeight:700, fontSize:'11px', textTransform:'uppercase', letterSpacing:'.05em', color: isLight?'#5B21B6':'#E6F1FB', whiteSpace:'nowrap', textAlign:'left' }}>{h}</th>
                ))}
                {canEdit && <th style={{ padding:'10px 12px', borderBottom:`2px solid ${cBorder}`, width:'90px', textAlign:'center', fontWeight:700, fontSize:'11px', color: isLight?'#5B21B6':'#E6F1FB', textTransform:'uppercase', letterSpacing:'.05em' }}>Aksi</th>}
              </tr>
            </thead>
            <tbody>
              {rekeningRows.length === 0 && (
                <tr><td colSpan={canEdit?11:10} style={{ padding:'36px', textAlign:'center', color:cTextSub, fontSize:'13px' }}>Belum ada rekening.</td></tr>
              )}
              {rekeningRows.map((r, i) => { const tanda = tandaRantai(r, masterBerasal);
                const penanda = penandaUntukUraianSsk(masterOpts.sskRows, daftarIndikator, r);
                const kel = kelompokUntukRekening(r, petaKelompok); return (
                <tr key={i} style={{ background: i%2===0 ? cRowEven : cRowOdd }}>
                  <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color:cTextSub, textAlign:'center', fontWeight:600 }}>{i+1}</td>
                  <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color:cTextSub, maxWidth:'200px' }}>{r.program||'-'}{tanda.program && <LencanaRenaksi tahun={tahun} />}</td>
                  <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color:cTextSub, maxWidth:'180px' }}>{r.kegiatan||'-'}{tanda.kegiatan && <LencanaRenaksi tahun={tahun} />}</td>
                  <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color:cTextSub, maxWidth:'180px' }}>{r.subkegiatan||'-'}{tanda.subkegiatan && <LencanaRenaksi tahun={tahun} />}</td>
                  <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color:cTextSub }}>{r.uraian_ssk||'-'}</td>
                  <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color:cTextSub, fontSize:'11px' }}>{kel.jenis}</td>
                  <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color:cTextSub, fontSize:'11px' }}>{kel.sub}</td>
                  <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color: isLight?'#5B21B6':'#C4B5FD', fontSize:'11px', maxWidth:'200px' }}>
                    {penanda.label}
                    {canEdit && penanda.master && (
                      <button onClick={() => bukaUbahIndikator(penanda.master!)}
                        style={{ marginLeft:'6px', padding:'2px 7px', borderRadius:'6px', border:`1px solid ${isLight?'rgba(139,92,246,.35)':'#185FA5'}`, background:'transparent', cursor:'pointer', fontSize:'10px', fontWeight:700, color: isLight?'#5B21B6':'#7DD3FC' }}>
                        Ubah
                      </button>
                    )}
                  </td>
                  <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color:cTextPrimary, fontWeight:500, maxWidth:'240px' }}>{r.uraian}</td>
                  <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color:cTextSub }}>{r.sumber_anggaran||'-'}</td>
                  {canEdit && (
                    <td style={{ padding:'7px 12px', borderBottom:cBorderHair, textAlign:'center' }}>
                      <button onClick={() => editRekRow(i)}
                        style={{ display:'inline-flex', alignItems:'center', gap:'4px', padding:'5px 10px', borderRadius:'7px', border:`1.5px solid ${isLight?'rgba(125,211,252,.4)':'#185FA5'}`, background: isLight?'rgba(125,211,252,.10)':'rgba(4,44,83,.5)', cursor:'pointer', fontSize:'11px', fontWeight:700, color: isLight?'#0369A1':'#7DD3FC', marginRight:'4px' }}>
                        <Pencil size={11} /> Edit
                      </button>
                      <DeleteButton onClick={() => deleteRekRow(i)} data-tooltip="Hapus" iconSize={12} />
                    </td>
                  )}
                </tr>
              ); })}
            </tbody>
          </table>
        )}
      </div>

      {ubahInd && (
        <div role="dialog" aria-modal="true" onClick={e => { if (e.target === e.currentTarget && !simpanInd) setUbahInd(null); }}
          style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.55)', zIndex:9999, display:'flex', alignItems:'center', justifyContent:'center', padding:'20px' }}>
          <div style={{ background:cSurface, border:`1px solid ${cBorder}`, borderRadius:'14px', padding:'18px 20px', width:'100%', maxWidth:'460px', boxShadow:cBoxShadow }}>
            <div style={{ fontSize:'14px', fontWeight:700, color:cTextPrimary, marginBottom:'6px' }}>Indikator Renaksi — Uraian SSK</div>
            <div style={{ fontSize:'12px', color:cTextSub, marginBottom:'12px', lineHeight:1.5 }}>{ubahInd.nama}</div>
            <label style={lblStyle}>Indikator</label>
            <select value={indikatorPilih} onChange={e => setIndikatorPilih(e.target.value)} style={{ ...selStyle, marginBottom:'14px' }}>
              <option value="">— Tanpa indikator —</option>
              {opsiIndikatorUbah.map(x => <option key={x.id} value={x.id}>{labelOpsiIndikator(x)}</option>)}
            </select>
            {opsiIndikatorUbah.length === 0 && <div style={{ fontSize:'11px', color:cTextSub, marginBottom:'10px' }}>Belum ada indikator Renaksi di bawah jalur uraian SSK ini.</div>}
            {opsiIndikatorUbah.length > 0 && pilihanIndikatorUbah.pesan && (
              <div style={{ fontSize:'11px', color:cTextSub, marginBottom:'10px' }}>{pilihanIndikatorUbah.pesan}</div>
            )}
            <div style={{ display:'flex', justifyContent:'flex-end', gap:'8px' }}>
              <PrimaButton variant="ghost" onClick={() => setUbahInd(null)} disabled={simpanInd}>Batal</PrimaButton>
              <PrimaButton menulis variant="success" onClick={simpanUbahIndikator} disabled={simpanInd}>{simpanInd ? 'Menyimpan…' : 'Simpan'}</PrimaButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
