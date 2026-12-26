'use client';
// ─── PRIMA E-Anggaran — Master Rekening Tab ────────────────────────────────────
// O2: extract dari kinerja-client.tsx renderMasterPanel + 6 handler CRUD.
// State hierarki kompleks: masterTipe (program/kegiatan/subkegiatan/uraian_ssk/sumber)
// + 3 ref state (programRef/kegiatanRef/subkegiatanRef untuk dropdown filter).
//
// masterRows + semua state master FULL ke MasterTab (tidak shared dengan tab lain).
// Shell di-notify via `onBelumTersimpan` untuk penjaga belum-tersimpan.
// Shell di-notify via `onMasterOptsRefresh` saat save/delete supaya tab lain
// (Rekening/SSK) refresh dropdown options.

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { toast } from 'sonner';
import { fetchJson } from '@/lib/shared/api';
import { useAbortableEffect } from '@/lib/shared/hooks';
import { Pencil, Plus, Save, Download, AlertTriangle, X, Upload, Eraser, ListPlus, ListChecks } from 'lucide-react';
import DeleteIcon from '@/components/ui/DeleteIcon';
import PrimaButton from '@/components/ui/PrimaButton';
import DownloadButton from '@/components/ui/DownloadButton';
import TombolKolom, { useKolomTabel } from '@/components/kinerja/KolomTabel';
import type { KolomTabel } from '@/lib/kinerja/kolom-tabel';
import { confirmDialog, pilihDialog } from '@/components/ui/ConfirmDialog';
import { simpanMasterBaru } from '@/components/kinerja/simpan-master-baru';
import ImportMasterModal from '@/components/kinerja/ImportMasterModal';
import PillTab, { PillTabGroup } from '@/components/kinerja/PillTab';
import KelompokBelanjaPanel from './KelompokBelanjaPanel';
import OpsiDiLuarMaster from '@/components/kinerja/OpsiDiLuarMaster';
import LencanaRenaksi from '@/components/renaksi/LencanaRenaksi';
import { dariRenaksi } from '@/lib/kinerja/asal-renaksi';
import { opsiIndikatorMaster, labelOpsiIndikator, labelIndikator } from '@/lib/kinerja/indikator-renaksi';
import { exportMasterExcel } from '../_exports';
import { TableSkeleton } from '@/components/ui/table-skeleton';
import type { MasterTipe, MasterRow, MasterOpts } from '../_types';
import { MASTER_TIPE_LIST } from '../_utils';
import { uiTheme } from '@/lib/theme';
import { buangBintang, cocokInduk, namaUnik } from '@/lib/kinerja/master-nama';
import {
  kalimatJalaran, adaJalaran, labelTipeMaster, jumlahJalaran,
  type DampakData, type ContohRapikan, type EntriBaru,
} from '@/lib/kinerja/master-ubah';

interface Props {
  userId: number;
  tahun: string;
  canEdit: boolean;
  masterOpts: MasterOpts;
  showConfirm: (msg: string, action: () => void) => void;
  /** Lapor ke penjaga shell E-Anggaran: ada isian belum tersimpan, atau null kalau aman. */
  onBelumTersimpan?: (pesan: string | null) => void;
  onMasterOptsRefresh: () => void;
  /** Naik sesudah dialog Perbarui dari Rencana Aksi: muat ulang, baris baru yang belum disimpan tetap. */
  segarkanKe?: number;
  isLight?: boolean;
}

interface InitRenaksiResp {
  ok: boolean;
  raTotal: number;
  programInserted: number;
  programSkipped: number;
  kegiatanInserted: number;
  kegiatanSkipped: number;
  subkegiatanInserted: number;
  subkegiatanSkipped: number;
  message?: string;
}

interface HasilUbahResp {
  tipe: MasterTipe; nama_lama: string; nama_baru: string; berubah: boolean;
  gabung_ke: string | null; anak: number; dihapus: number; data: DampakData;
  indikator_dari?: number | null; indikator_ke?: number | null; indikator_dibersihkan?: boolean;
}
interface HasilRapikanResp {
  master_tulis: number; master_hapus: number; induk_saja: number;
  contoh: ContohRapikan[]; data: DampakData; kembar_rekening: number;
}
interface HasilLengkapiResp { baru: EntriBaru[]; berbintang: number }
interface HasilIsiIndikatorResp { jumlah: number; jumlahKosong?: number; jumlahTimpa?: number; contoh: { nama: string; indikator: string; timpa?: boolean }[] }
interface HasilImporPenandaResp {
  cocok: { id: number; nama: string; indikator_id: number; indikator: string }[];
  tidakCocok: { baris: number; nama: string; alasan: string }[];
}

const daftarTerbatas = (baris: string[], batas: number) =>
  baris.slice(0, batas).join('\n') + (baris.length > batas ? `\n• … dan ${baris.length - batas} lainnya` : '');

function kalimatUbah(h: HasilUbahResp): string {
  const label = labelTipeMaster(h.tipe);
  const kepala = h.gabung_ke
    ? `${label} "${h.nama_lama}" digabung ke "${h.gabung_ke}" yang sudah ada di induk yang sama — entri "${h.nama_lama}" dihapus dari Master.`
    : h.nama_lama === h.nama_baru
      ? `${label} "${h.nama_lama}" dipindah ke induk yang dipilih.`
      : `${label} "${h.nama_lama}" diganti jadi "${h.nama_baru}".`;
  const anak = h.anak > 0 ? `\n${h.anak} entri Master di bawahnya ikut pindah (yang jadi kembar digabung).` : '';
  const jalar = adaJalaran(h.data)
    ? `\n\nIkut berganti nama — angka tidak berubah:\n${kalimatJalaran(h.data)}\n\n`
      + 'RKO semua versi ikut, termasuk yang terkunci. Tab lain yang sedang membuka RKO/Realisasi diminta memuat ulang saat menyimpan.'
    : '';
  return kepala + anak + jalar;
}

export default function MasterTab({
  userId,
  tahun, canEdit, masterOpts, showConfirm, onBelumTersimpan, onMasterOptsRefresh,
  segarkanKe = 0, isLight = false,
}: Props) {
  // Token surface per tema
  // Surface & teks dari token terpusat (lib/theme); aksen ungu/pink Kinerja tetap lokal.
  const t = uiTheme(isLight);
  const cSurface     = t.card;
  const cSurfaceForm = isLight ? 'rgba(139,92,246,.06)' : 'rgba(4,44,83,.8)';
  const cBorder      = isLight ? 'rgba(139,92,246,.18)' : '#0C447C';
  const cTextPrimary = t.text;
  const cTextSub     = t.textSub;
  const cTextSubAlt  = t.textSubAlt;
  const cInputBg     = t.input;
  const cTableHeadBg = isLight ? 'linear-gradient(135deg,rgba(139,92,246,.14),rgba(236,72,153,.10))' : 'rgba(4,44,83,.9)';
  const cRowEven     = t.rowEven;
  const cRowOdd      = t.rowOdd;
  const cRowNew      = isLight ? 'rgba(186,117,23,.10)' : 'rgba(186,117,23,.1)';
  const cBoxShadow   = t.shadow;
  const cBorderHair  = isLight ? '1px solid rgba(139,92,246,.06)' : '1px solid rgba(51,65,85,.06)';
  // ─── State lokal panel ───────────────────────────────────────────────────
  const [masterTipe,           setMasterTipe]           = useState<MasterTipe>('program');
  const [panelKelompok,        setPanelKelompok]        = useState(false);
  const [masterRows,           setMasterRows]           = useState<MasterRow[]>([]);
  const [showImportMaster, setShowImportMaster] = useState(false);
  const [masterInput,          setMasterInput]          = useState('');
  const [masterEditId,         setMasterEditId]         = useState<number|null>(null);
  const [masterProgramRef,     setMasterProgramRef]     = useState('');
  const [masterKegiatanRef,    setMasterKegiatanRef]    = useState('');
  const [masterSubkegiatanRef, setMasterSubkegiatanRef] = useState('');
  const [masterIndikatorId,    setMasterIndikatorId]    = useState('');
  const [loading,              setLoading]              = useState(false);
  const [saving,               setSaving]               = useState(false);
  const [imporPenandaSibuk,    setImporPenandaSibuk]    = useState(false);
  const filePenandaRef = useRef<HTMLInputElement>(null);
  const formMasterRef = useRef<HTMLDivElement>(null);

  const [initOpen,     setInitOpen]     = useState(false);
  const [initLoading,  setInitLoading]  = useState(false);
  const [initPreview,  setInitPreview]  = useState<InitRenaksiResp | null>(null);

  // ─── Fetch master rows ───────────────────────────────────────────────────
  // O8: useAbortableEffect cegah stale data saat user ganti masterTipe cepat
  // (response lama datang setelah response baru → state overwrite).
  // fetchMaster (callback) untuk manual refetch setelah save/delete.
  const fetchMaster = useCallback(async (tipe: MasterTipe) => {
    setLoading(true);
    try {
      const q = new URLSearchParams({ tahun, tipe });
      const d = await fetchJson<unknown>(`/api/kinerja/master?${q}`);
      if (d.ok) setMasterRows((d as unknown as { rows: MasterRow[] }).rows);
      else toast.error(d.message || 'Gagal memuat master');
    } finally { setLoading(false); }
  }, [tahun]);

  useAbortableEffect(async (signal) => {
    setLoading(true);
    try {
      const q = new URLSearchParams({ tahun, tipe: masterTipe });
      const d = await fetchJson<unknown>(`/api/kinerja/master?${q}`, { signal });
      if (signal.aborted) return;
      if (d.ok) setMasterRows((d as unknown as { rows: MasterRow[] }).rows);
      else toast.error(d.message || 'Gagal memuat master');
    } finally { if (!signal.aborted) setLoading(false); }
  }, [masterTipe, tahun]);

  useAbortableEffect(async (signal) => {
    if (segarkanKe === 0) return;
    const q = new URLSearchParams({ tahun, tipe: masterTipe });
    const d = await fetchJson<unknown>(`/api/kinerja/master?${q}`, { signal });
    if (signal.aborted || !d.ok) return;
    const rows = (d as unknown as { rows: MasterRow[] }).rows;
    setMasterRows(p => [...rows, ...p.filter(r => r.id === 0)]);
  }, [segarkanKe]);

  // ─── Lapor shell saat ada baris baru belum tersimpan ─────────────────────
  const jumlahBarisBaru = masterRows.filter(r => r.id === 0).length;
  useEffect(() => {
    onBelumTersimpan?.(jumlahBarisBaru > 0 ? `Master Rekening: ${jumlahBarisBaru} data baru` : null);
  }, [jumlahBarisBaru, onBelumTersimpan]);
  useEffect(() => () => { onBelumTersimpan?.(null); }, [onBelumTersimpan]);

  // ─── Helper guard pending sebelum switch tab ─────────────────────────────
  function guardPendingLocal(action: () => void) {
    if (jumlahBarisBaru > 0) {
      showConfirm(`Ada ${jumlahBarisBaru} data baru di Master Rekening yang belum disimpan.\nAbaikan dan lanjutkan?`, action);
    } else action();
  }

  // ─── CRUD Handlers ───────────────────────────────────────────────────────
  function selesaiEdit() { setMasterInput(''); setMasterEditId(null); setMasterIndikatorId(''); }

  /**
   * Induk yang dipilih di form IKUT dikirim — dulu hanya `nama`, jadi pindah induk
   * dibuang diam-diam padahal toast berbunyi berhasil. Pratinjau dulu: perubahan yang
   * menjalar ke Rekening/RKO/Realisasi atau menggabungkan entri ditanyakan, dengan
   * jumlah barisnya; ganti nama yang tidak menyentuh apa pun langsung disimpan.
   */
  async function saveMaster() {
    if (!masterInput.trim() || masterEditId === null) return;
    const punyaProgram = ['kegiatan', 'subkegiatan', 'uraian_ssk'].includes(masterTipe);
    const punyaKegiatan = ['subkegiatan', 'uraian_ssk'].includes(masterTipe);
    const body = {
      nama: masterInput.trim(),
      ...(punyaProgram ? { program_ref: masterProgramRef || null } : {}),
      ...(punyaKegiatan ? { kegiatan_ref: masterKegiatanRef || null } : {}),
      ...(masterTipe === 'uraian_ssk' ? { subkegiatan_ref: masterSubkegiatanRef || null } : {}),
      ...(masterTipe === 'uraian_ssk' ? { renaksi_indikator_id: masterIndikatorId ? Number(masterIndikatorId) : null } : {}),
    };
    const url = `/api/kinerja/master/${masterEditId}`;
    setSaving(true);
    try {
      const cek = await fetchJson<unknown>(url, { method: 'PUT', body: JSON.stringify({ ...body, dry: true }) });
      if (!cek.ok) { toast.error(cek.message || 'Gagal memeriksa perubahan', { duration: 9000 }); return; }
      const p = cek as unknown as HasilUbahResp;
      if (!p.berubah) { toast.info('Tidak ada yang berubah.'); selesaiEdit(); return; }

      const gabung = p.gabung_ke !== null;
      if (gabung || p.anak > 0 || adaJalaran(p.data)) {
        const ok = await confirmDialog({
          title: `${gabung ? 'Gabungkan' : 'Simpan'} ${labelTipeMaster(p.tipe)}`,
          message: kalimatUbah(p),
          variant: gabung ? 'warning' : 'primary',
          confirmLabel: gabung ? 'Gabungkan' : 'Simpan & terapkan',
        });
        if (!ok) return;
      }

      const d = await fetchJson<unknown>(url, { method: 'PUT', body: JSON.stringify({ ...body, gabung }) });
      if (!d.ok) { toast.error(d.message || 'Gagal menyimpan', { duration: 9000 }); return; }
      const h = d as unknown as HasilUbahResp;
      const jalar = jumlahJalaran(h.data);
      toast.success((h.gabung_ke ? `Digabung ke "${h.gabung_ke}"` : 'Tersimpan')
        + (h.anak > 0 ? ` — ${h.anak} entri di bawahnya ikut pindah` : '')
        + (jalar > 0 ? `${h.anak > 0 ? ',' : ' —'} ${jalar} baris Rekening/RKO/Realisasi ikut berganti nama` : '')
        + (h.indikator_dibersihkan ? ' — penanda indikator Renaksi dikosongkan karena pindah induk' : ''));
      selesaiEdit();
      fetchMaster(masterTipe);
      onMasterOptsRefresh();
    } finally { setSaving(false); }
  }

  // ─── Rapikan Bintang & Lengkapi Master (seluruh tahun) ────────────────────
  async function rapikanBintang() {
    const url = '/api/kinerja/master/rapikan';
    setSaving(true);
    try {
      const cek = await fetchJson<unknown>(url, { method: 'POST', body: JSON.stringify({ tahun, dry: true }) });
      if (!cek.ok) { toast.error(cek.message || 'Gagal memeriksa', { duration: 9000 }); return; }
      const p = cek as unknown as HasilRapikanResp;
      if (p.master_tulis + p.master_hapus === 0 && !adaJalaran(p.data)) {
        toast.info(`Tidak ada nama berbintang di tahun ${tahun}.`);
        return;
      }
      const contoh = daftarTerbatas(p.contoh.map(c => `• ${c.lama} → ${c.baru}${c.gabung ? ' (digabung)' : ''}`), 6);
      const ok = await confirmDialog({
        title: `Rapikan bintang ${tahun}`,
        message: `Bintang penanda di ujung nama dibuang dari Master, Rekening, RKO (semua versi, termasuk yang terkunci), dan Realisasi tahun ${tahun}.`
          + `\n\nMaster: ${p.contoh.length} nama berganti`
          + (p.master_hapus ? `, ${p.master_hapus} digabung ke entri tanpa bintang yang sudah ada` : '')
          + (p.induk_saja ? `; ${p.induk_saja} entri lain ikut dirapikan induknya` : '') + '.'
          + (contoh ? `\n${contoh}` : '')
          + (adaJalaran(p.data) ? `\n\nIkut berganti nama — angka tidak berubah:\n${kalimatJalaran(p.data)}` : '')
          + (p.kembar_rekening ? `\n\nPerhatian: ${p.kembar_rekening} rekening jadi bernama sama di Uraian SSK yang sama — periksa di tab Rekening.` : ''),
        variant: 'warning',
        confirmLabel: 'Rapikan',
      });
      if (!ok) return;
      const d = await fetchJson<unknown>(url, { method: 'POST', body: JSON.stringify({ tahun }) });
      if (!d.ok) { toast.error(d.message || 'Gagal merapikan', { duration: 9000 }); return; }
      const h = d as unknown as HasilRapikanResp;
      toast.success(`Bintang dirapikan: ${h.contoh.length} nama Master (${h.master_hapus} digabung), `
        + `${jumlahJalaran(h.data)} baris Rekening/RKO/Realisasi.`);
      selesaiEdit();
      fetchMaster(masterTipe);
      onMasterOptsRefresh();
    } finally { setSaving(false); }
  }

  async function lengkapiMaster() {
    const url = '/api/kinerja/master/lengkapi';
    setSaving(true);
    try {
      const cek = await fetchJson<unknown>(url, { method: 'POST', body: JSON.stringify({ tahun, dry: true }) });
      if (!cek.ok) { toast.error(cek.message || 'Gagal memeriksa', { duration: 9000 }); return; }
      const p = cek as unknown as HasilLengkapiResp;
      if (p.baru.length === 0) { toast.info('Semua nama di Rekening & RKO sudah ada di Master.'); return; }
      const ok = await confirmDialog({
        title: `Lengkapi Master ${tahun}`,
        message: `${p.baru.length} entri Master dibuat dari nama yang dipakai di Rekening & RKO tahun ${tahun}:\n`
          + daftarTerbatas(p.baru.map(e => `• ${labelTipeMaster(e.tipe)}: ${e.nama}`), 8)
          + '\n\nTidak ada yang dihapus atau diubah.'
          + (p.berbintang ? `\n\nPerhatian: ${p.berbintang} di antaranya masih berbintang — jalankan Rapikan Bintang dulu supaya tidak ikut dibuat.` : ''),
        variant: 'primary',
        confirmLabel: 'Buat entri',
      });
      if (!ok) return;
      const d = await fetchJson<unknown>(url, { method: 'POST', body: JSON.stringify({ tahun }) });
      if (!d.ok) { toast.error(d.message || 'Gagal melengkapi', { duration: 9000 }); return; }
      toast.success(`${(d as unknown as HasilLengkapiResp).baru.length} entri Master dibuat.`);
      fetchMaster(masterTipe);
      onMasterOptsRefresh();
    } finally { setSaving(false); }
  }

  // ─── Isi penanda Indikator Renaksi massal (Uraian SSK yang jalurnya punya 1 indikator) ───
  async function isiPenandaIndikator() {
    const url = '/api/kinerja/master/isi-indikator';
    setSaving(true);
    try {
      const cek = await fetchJson<unknown>(url, { method: 'POST', body: JSON.stringify({ tahun, dry: true, timpa: true }) });
      if (!cek.ok) { toast.error(cek.message || 'Gagal memeriksa', { duration: 9000 }); return; }
      const p = cek as unknown as HasilIsiIndikatorResp;
      if (p.jumlah === 0) {
        toast.info(`Tidak ada entri Uraian SSK yang perlu diberi atau ditimpa penanda indikator Renaksi di tahun ${tahun}.`);
        return;
      }
      const jumlahKosong = p.jumlahKosong ?? p.jumlah;
      const jumlahTimpa = p.jumlahTimpa ?? 0;
      const pilihan = await pilihDialog({
        title: `Isi penanda Indikator Renaksi ${tahun}`,
        message: `${jumlahKosong} entri Uraian SSK belum bertanda dan ${jumlahTimpa} penanda lama berbeda dari indikator jalurnya. Aturan: jalurnya harus punya TEPAT SATU indikator Renaksi.`
          + (p.contoh.length ? `\n${daftarTerbatas(p.contoh.map(c => `• ${c.nama} → ${c.indikator}${c.timpa ? ' (timpa)' : ''}`), 8)}` : '')
          + '\n\nPilih "Isi yang kosong" untuk membiarkan penanda lama, atau "Timpa semua" untuk mengganti yang berbeda juga.',
        confirmLabel: `Isi yang kosong (${jumlahKosong})`, altLabel: `Timpa semua (${p.jumlah})`,
        variant: 'primary', altVariant: 'warning',
      });
      if (!pilihan) return;
      const timpa = pilihan === 'lain';
      const d = await fetchJson<unknown>(url, { method: 'POST', body: JSON.stringify({ tahun, timpa }) });
      if (!d.ok) { toast.error(d.message || 'Gagal mengisi penanda', { duration: 9000 }); return; }
      const h = d as unknown as HasilIsiIndikatorResp;
      if (h.jumlah === 0) toast.info('Tidak ada penanda yang perlu diisi — mungkin sudah diubah dari tab lain.');
      else toast.success(`${h.jumlah} entri Master diberi penanda Indikator Renaksi${timpa ? ' (penanda lama ikut ditimpa)' : ''}.`);
      fetchMaster(masterTipe);
      onMasterOptsRefresh();
    } finally { setSaving(false); }
  }

  async function imporPenandaExcel(file: File) {
    setImporPenandaSibuk(true);
    try {
      const fd = new FormData();
      fd.append('file', file); fd.append('tahun', tahun);
      const res = await fetch('/api/kinerja/master/isi-indikator/import', { method: 'POST', body: fd });
      const j = await res.json().catch(() => null) as ({ ok?: boolean; message?: string } & Partial<HasilImporPenandaResp>) | null;
      if (!res.ok || !j?.ok) { toast.error(j?.message || 'Gagal membaca berkas Excel penanda', { duration: 9000 }); return; }
      const cocok = j.cocok ?? [];
      const tidak = j.tidakCocok ?? [];
      if (cocok.length === 0) {
        toast.error(`Tidak ada baris yang cocok (${tidak.length} dilewati). Contoh: ${tidak[0]?.alasan ?? 'periksa nama & indikatornya.'}`, { duration: 9000 });
        return;
      }
      const ok = await confirmDialog({
        title: `Impor penanda dari ${file.name}`,
        message: `${cocok.length} entri Uraian SSK akan diberi penanda Indikator Renaksi (mengganti penanda lama bila berbeda).`
          + (tidak.length ? `\n${tidak.length} baris dilewati: ${tidak.slice(0, 3).map(x => `baris ${x.baris} — ${x.alasan}`).join('; ')}${tidak.length > 3 ? '; …' : ''}` : '')
          + `\n${daftarTerbatas(cocok.map(c => `• ${c.nama} → ${c.indikator}`), 8)}`,
        variant: 'warning', confirmLabel: `Terapkan ${cocok.length} penanda`,
      });
      if (!ok) return;
      const d = await fetchJson<unknown>('/api/kinerja/master/isi-indikator', {
        method: 'POST', body: JSON.stringify({ tahun, pasangan: cocok.map(c => ({ id: c.id, indikator_id: c.indikator_id })) }),
      });
      if (!d.ok) { toast.error(d.message || 'Gagal menerapkan penanda', { duration: 9000 }); return; }
      const h = d as unknown as HasilIsiIndikatorResp;
      toast.success(`${h.jumlah} penanda Indikator Renaksi diterapkan dari Excel${tidak.length ? ` · ${tidak.length} baris dilewati` : ''}.`);
      fetchMaster(masterTipe);
      onMasterOptsRefresh();
    } catch { toast.error('Gagal terhubung ke server'); }
    finally { setImporPenandaSibuk(false); }
  }

  function addMasterLocal() {
    const nama = masterInput.trim();
    if (!nama) return;
    if (masterTipe === 'kegiatan' && !masterProgramRef)       { toast.error('Pilih Program terlebih dahulu'); return; }
    if (masterTipe === 'subkegiatan' && !masterProgramRef)    { toast.error('Pilih Program terlebih dahulu'); return; }
    if (masterTipe === 'subkegiatan' && !masterKegiatanRef)   { toast.error('Pilih Kegiatan terlebih dahulu'); return; }
    if (masterTipe === 'uraian_ssk' && !masterProgramRef)     { toast.error('Pilih Program terlebih dahulu'); return; }
    if (masterTipe === 'uraian_ssk' && !masterKegiatanRef)    { toast.error('Pilih Kegiatan terlebih dahulu'); return; }
    if (masterTipe === 'uraian_ssk' && !masterSubkegiatanRef) { toast.error('Pilih Sub Kegiatan terlebih dahulu'); return; }
    const pRef  = ['kegiatan','subkegiatan','uraian_ssk'].includes(masterTipe) ? masterProgramRef     : null;
    const kRef  = ['subkegiatan','uraian_ssk'].includes(masterTipe)            ? masterKegiatanRef    : null;
    const sRef  = masterTipe === 'uraian_ssk'                                  ? masterSubkegiatanRef : null;
    if (masterRows.some(r => r.nama.toLowerCase() === nama.toLowerCase() && r.program_ref === pRef && r.kegiatan_ref === kRef)) {
      toast.error('Data sudah ada di daftar'); return;
    }
    setMasterRows(p => [...p, {
      id: 0, nama, tipe: masterTipe, sumber: null,
      program_ref: pRef, kegiatan_ref: kRef, subkegiatan_ref: sRef,
      renaksi_indikator_id: masterTipe === 'uraian_ssk' && masterIndikatorId ? Number(masterIndikatorId) : null,
      urut: p.length + 1,
    }]);
    setMasterInput('');
    setMasterIndikatorId('');
  }

  /**
   * Entri ketikan yang jalurnya sudah ada di Rencana Aksi ditanyakan dulu: pakai versi
   * Renaksi (nama persis + tanda) atau tetap manual (docs/konsep/renaksi/CONCEPT-renaksi-terhubung.md §5.1).
   * Pemeriksaan gagal dimuat = disimpan seperti biasa, tanpa pertanyaan.
   */
  async function saveAllMaster() {
    const newRows = masterRows.filter(r => r.id === 0);
    if (newRows.length === 0) { toast.error('Tidak ada data baru untuk disimpan'); return; }
    setSaving(true);
    try {
      const hasil = await simpanMasterBaru(tahun, newRows.map(row => ({
        tipe: masterTipe, nama: row.nama,
        program_ref: row.program_ref ?? null, kegiatan_ref: row.kegiatan_ref ?? null, subkegiatan_ref: row.subkegiatan_ref ?? null,
        ...(masterTipe === 'uraian_ssk' ? { renaksi_indikator_id: row.renaksi_indikator_id ?? null } : {}),
      })));
      if (hasil.dibuat === null) return;
      const tertanda = hasil.dariRenaksi;
      if (hasil.gagal.length === 0) {
        toast.success(`${newRows.length} data berhasil disimpan${tertanda ? `, ${tertanda} dari Rencana Aksi` : ''}`);
      } else {
        toast.error(`${hasil.dibuat} tersimpan, ${hasil.gagal.length} gagal: ${hasil.gagal[0].pesan}`, { duration: 9000 });
      }
      fetchMaster(masterTipe);
      onMasterOptsRefresh();
    } finally { setSaving(false); }
  }

  async function deleteMaster(id: number) {
    showConfirm('Hapus item ini?', async () => {
      const pendingRows = masterRows.filter(r => r.id === 0);
      const del = await fetchJson(`/api/kinerja/master/${id}`, { method: 'DELETE' });
      if (!del.ok) { toast.error(del.message || 'Gagal menghapus'); return; }
      toast.success('Berhasil dihapus');
      const url = `/api/kinerja/master?tahun=${tahun}&tipe=${masterTipe}`;
      const d = await fetchJson<unknown>(url);
      if (d.ok) setMasterRows([...(d as unknown as { rows: MasterRow[] }).rows, ...pendingRows]);
      onMasterOptsRefresh();
    });
  }

  function editMaster(row: MasterRow) {
    formMasterRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setMasterInput(row.nama);
    setMasterEditId(row.id);
    if (['kegiatan','subkegiatan','uraian_ssk'].includes(row.tipe)) setMasterProgramRef(row.program_ref ?? '');
    if (['subkegiatan','uraian_ssk'].includes(row.tipe))            setMasterKegiatanRef(row.kegiatan_ref ?? '');
    if (row.tipe === 'uraian_ssk')                                  setMasterSubkegiatanRef(row.subkegiatan_ref ?? '');
    setMasterIndikatorId(row.tipe === 'uraian_ssk' && row.renaksi_indikator_id != null ? String(row.renaksi_indikator_id) : '');
  }

  async function deleteAllMaster() {
    const savedRows   = masterRows.filter(r => r.id !== 0);
    const pendingRows = masterRows.filter(r => r.id === 0);
    if (masterRows.length === 0) { toast.error('Tidak ada data untuk dihapus'); return; }
    if (savedRows.length === 0) {
      showConfirm(`Hapus ${pendingRows.length} data baru yang belum disimpan?`, () => {
        setMasterRows([]); setMasterInput(''); setMasterEditId(null);
      });
      return;
    }
    const msg = pendingRows.length > 0
      ? `Hapus ${savedRows.length} data tersimpan?\n(${pendingRows.length} data baru yang belum disimpan akan dipertahankan)`
      : `Hapus semua ${savedRows.length} data ${masterTipe}?\nTindakan ini tidak bisa dibatalkan.`;
    showConfirm(msg, async () => {
      setSaving(true);
      try {
        await Promise.all(savedRows.map(r => fetch(`/api/kinerja/master/${r.id}`, { method: 'DELETE' })));
        toast.success(`${savedRows.length} data berhasil dihapus`);
        setMasterRows(pendingRows);
        setMasterInput(''); setMasterEditId(null);
        onMasterOptsRefresh();
      } catch { toast.error('Gagal menghapus'); }
      finally { setSaving(false); }
    });
  }

  // ─── Init Renaksi ────────────────────────────────────────────────────────
  async function openInitRenaksi() {
    setInitOpen(true);
    setInitPreview(null);
    setInitLoading(true);
    try {
      const d = await fetchJson<unknown>('/api/kinerja/master/init-renaksi', {
        method: 'POST',
        body: JSON.stringify({ tahun, dry: true }),
      });
      if (d.ok) setInitPreview(d as unknown as InitRenaksiResp);
      else { toast.error(d.message || 'Gagal memuat preview'); setInitOpen(false); }
    } finally { setInitLoading(false); }
  }

  async function confirmInitRenaksi() {
    if (!initPreview) return;
    setInitLoading(true);
    try {
      const d = await fetchJson<unknown>('/api/kinerja/master/init-renaksi', {
        method: 'POST',
        body: JSON.stringify({ tahun, dry: false }),
      });
      if (d.ok) {
        const r = d as unknown as InitRenaksiResp;
        const totalIns = r.programInserted + r.kegiatanInserted + r.subkegiatanInserted;
        if (totalIns === 0) toast.info('Tidak ada data baru — semua sudah ada di Master.');
        else toast.success(`Init Renaksi selesai: +${r.programInserted} program, +${r.kegiatanInserted} kegiatan, +${r.subkegiatanInserted} sub kegiatan.`);
        setInitOpen(false);
        fetchMaster(masterTipe);
        onMasterOptsRefresh();
      } else toast.error(d.message || 'Gagal init renaksi');
    } finally { setInitLoading(false); }
  }

  // ─── Render ──────────────────────────────────────────────────────────────
  const activeTipeInfo = MASTER_TIPE_LIST.find(t => t.tipe === masterTipe)!;
  const kolomMaster = useMemo<KolomTabel[]>(() => [
    { id: 'no', label: 'No', wajib: true },
    ...(['kegiatan', 'subkegiatan', 'uraian_ssk'].includes(masterTipe) ? [{ id: 'program', label: 'Program' }] : []),
    ...(['subkegiatan', 'uraian_ssk'].includes(masterTipe) ? [{ id: 'kegiatan', label: 'Kegiatan' }] : []),
    ...(masterTipe === 'uraian_ssk' ? [{ id: 'subkegiatan', label: 'Sub Kegiatan' }] : []),
    { id: 'nama', label: activeTipeInfo.label, wajib: true },
    ...(masterTipe === 'uraian_ssk' ? [{ id: 'indikator', label: 'Indikator Renaksi' }] : []),
    ...(canEdit ? [{ id: 'aksi', label: 'Aksi', wajib: true }] : []),
  ], [masterTipe, activeTipeInfo.label, canEdit]);
  const kontrolKolom = useKolomTabel('master', userId, kolomMaster);
  const jumlahKolomTampil = kolomMaster.filter(k => kontrolKolom.tampil(k.id)).length;
  const opsiProgram  = [...new Set(masterOpts.program)];
  const opsiKegiatan = namaUnik(masterOpts.kegiatanRows.filter(r => cocokInduk(r, { program: masterProgramRef })));
  const opsiSub      = namaUnik(masterOpts.subkegiatanRows.filter(r => cocokInduk(r, { program: masterProgramRef, kegiatan: masterKegiatanRef })));
  const daftarIndikator = masterOpts.indikatorRenaksi ?? [];
  const pilihanIndikator = opsiIndikatorMaster(daftarIndikator,
    { program: masterProgramRef, kegiatan: masterKegiatanRef, subkegiatan: masterSubkegiatanRef },
    masterIndikatorId ? Number(masterIndikatorId) : null);
  const opsiIndikator = pilihanIndikator.opsi;

  const gayaLabelGrup = {
    fontSize: '10px', fontWeight: 700, color: cTextSubAlt,
    textTransform: 'uppercase' as const, letterSpacing: '.08em',
  };
  const gayaGrupAksi = { display: 'flex', flexWrap: 'wrap' as const, alignItems: 'center', gap: '8px' };
  const gayaGrup = { display: 'flex', flexDirection: 'column' as const, gap: '4px' };
  const gayaPemisah = { width: '1px', alignSelf: 'stretch' as const, background: cBorder, opacity: .7 };

  return (
    <div style={{ padding:'20px' }}>
      <div style={{ marginBottom:'16px' }}>
        <div style={{ display:'flex', flexWrap:'wrap', alignItems:'center', gap:'12px', marginBottom:'12px' }}>
          <span style={{ ...gayaLabelGrup, width:'110px' }}>Tipe Master</span>
          <PillTabGroup isLight={isLight} ariaLabel="Tipe master">
            {MASTER_TIPE_LIST.map(t => (
              <PillTab key={t.tipe} active={masterTipe === t.tipe && !panelKelompok} isLight={isLight}
                onClick={() => guardPendingLocal(() => { setPanelKelompok(false); setMasterTipe(t.tipe); setMasterInput(''); setMasterEditId(null); setMasterProgramRef(''); setMasterKegiatanRef(''); setMasterSubkegiatanRef(''); setMasterIndikatorId(''); })}>
                {t.label.toUpperCase()}
              </PillTab>
            ))}
            <PillTab active={panelKelompok} isLight={isLight}
              onClick={() => guardPendingLocal(() => { setPanelKelompok(true); setMasterInput(''); setMasterEditId(null); })}>
              KELOMPOK BELANJA
            </PillTab>
          </PillTabGroup>
        </div>
        {!panelKelompok && (
          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:'12px', padding:'12px 16px', borderRadius:'12px', background:cSurface, border:`1px solid ${cBorder}`, boxShadow:cBoxShadow }}>
            <div style={{ display:'flex', flexWrap:'wrap', alignItems:'center', gap:'16px', flex:'1 1 auto', minWidth:0 }}>
              {canEdit && (
                <>
                  <div style={gayaGrup}>
                    <span style={gayaLabelGrup}>Sumber Data</span>
                    <div style={gayaGrupAksi}>
                      <PrimaButton variant="purple" size="sm" iconLeft={<Download size={14} />} onClick={openInitRenaksi} disabled={initLoading}>
                        Init Renaksi
                      </PrimaButton>
                      <PrimaButton variant="ghost" size="sm" iconLeft={<Upload size={14} />} onClick={() => setShowImportMaster(true)} disabled={saving}>
                        Import
                      </PrimaButton>
                    </div>
                  </div>
                  <span aria-hidden style={gayaPemisah} />
                  <div style={gayaGrup}>
                    <span style={gayaLabelGrup}>Perawatan Master</span>
                    <div style={gayaGrupAksi}>
                      <PrimaButton variant="ghost" size="sm" iconLeft={<Eraser size={14} />} onClick={rapikanBintang} disabled={saving}
                        data-tooltip="Buang bintang penanda dari nama Master, Rekening, RKO, Realisasi — entri kembar digabung">
                        Rapikan Bintang
                      </PrimaButton>
                      <PrimaButton variant="ghost" size="sm" iconLeft={<ListPlus size={14} />} onClick={lengkapiMaster} disabled={saving}
                        data-tooltip="Buat entri Master yang belum ada dari nama yang dipakai di Rekening & RKO">
                        Lengkapi Master
                      </PrimaButton>
                    </div>
                  </div>
                  <span aria-hidden style={gayaPemisah} />
                  <div style={gayaGrup}>
                    <span style={gayaLabelGrup}>Penanda Indikator</span>
                    <div style={gayaGrupAksi}>
                      <PrimaButton variant="ghost" size="sm" iconLeft={<ListChecks size={14} />} onClick={isiPenandaIndikator} disabled={saving || imporPenandaSibuk}
                        data-tooltip="Isi penanda Indikator Renaksi di Uraian SSK — hanya bila jalurnya punya tepat satu indikator; bisa juga menimpa penanda lama">
                        Isi Penanda
                      </PrimaButton>
                      <PrimaButton variant="ghost" size="sm" iconLeft={<Download size={14} />} onClick={() => window.open(`/api/kinerja/master/isi-indikator/import?tahun=${encodeURIComponent(tahun)}`, '_blank')}
                        data-tooltip="Unduh templat Excel penanda: daftar Uraian SSK tahun ini, tinggal isi kolom Indikator Renaksi lalu impor balik">
                        Templat
                      </PrimaButton>
                      <PrimaButton variant="ghost" size="sm" iconLeft={<Upload size={14} />} onClick={() => filePenandaRef.current?.click()} disabled={saving || imporPenandaSibuk}
                        data-tooltip="Impor penanda Indikator Renaksi dari Excel: kolom Nama Uraian SSK & Indikator Renaksi (id atau teks)">
                        {imporPenandaSibuk ? 'Membaca…' : 'Impor Penanda'}
                      </PrimaButton>
                      <input ref={filePenandaRef} type="file" accept=".xlsx" style={{ display: 'none' }}
                        onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void imporPenandaExcel(f); }} />
                    </div>
                  </div>
                </>
              )}
            </div>
            {/* Unduh di luar `canEdit`: mengunduh tidak mengubah apa pun. */}
            <div style={{ display:'flex', gap:'8px', flexWrap:'wrap', alignItems:'center' }}>
              <DownloadButton variant="excel" label="Excel"
                onClick={() => exportMasterExcel({ opts: masterOpts, tahun })} />
              <TombolKolom kontrol={kontrolKolom} kolom={kolomMaster} isLight={isLight} />
            </div>
          </div>
        )}
      </div>

      {panelKelompok ? (
        <KelompokBelanjaPanel canEdit={canEdit} isLight={isLight} onChanged={onMasterOptsRefresh} />
      ) : (
      <>
      {showImportMaster && (
        <ImportMasterModal
          tahun={tahun}
          tersedia={{
            program:         masterOpts.program,
            kegiatan:        masterOpts.kegiatan,
            subkegiatan:     masterOpts.subkegiatan,
            uraian_ssk:      masterOpts.uraian_ssk,
            sumber_anggaran: masterOpts.sumber_anggaran,
          }}
          isLight={isLight}
          onSelesai={(dibuat) => {
            toast.success(`${dibuat} entri Master dibuat`);
            fetchMaster(masterTipe);
            onMasterOptsRefresh();
          }}
          onClose={() => setShowImportMaster(false)}
        />
      )}

      {/* Form tambah/edit */}
      {canEdit && (
        <div ref={formMasterRef} style={{ background:cSurfaceForm, border:`1px solid ${cBorder}`, borderRadius:'14px', padding:'18px 20px', marginBottom:'16px', boxShadow:cBoxShadow }}>
          <div style={{ fontSize:'12px', fontWeight:800, color:cTextSubAlt, textTransform:'uppercase', letterSpacing:'.07em', marginBottom:'8px', textAlign:'center' }}>
            {masterEditId ? `Edit ${activeTipeInfo.label}` : activeTipeInfo.label}
            {' '}<span style={{ color:'#E24B4A' }}>*</span>
          </div>

          {/* Dropdown Program */}
          {['kegiatan','subkegiatan','uraian_ssk'].includes(masterTipe) && (
            <div style={{ marginBottom:'10px' }}>
              <label style={{ display:'block', fontSize:'11px', fontWeight: isLight ? 800 : 700, color: isLight ? '#B45309' : '#FAC775', textTransform:'uppercase', letterSpacing:'.05em', marginBottom:'5px' }}>
                Program Induk <span style={{ color:'#E24B4A' }}>*</span>
              </label>
              <select
                value={masterProgramRef}
                onChange={e => { setMasterProgramRef(e.target.value); setMasterKegiatanRef(''); setMasterSubkegiatanRef(''); setMasterIndikatorId(''); }}
                style={{ width:'100%', border:`1.5px solid ${masterProgramRef ? '#EF9F27' : '#E24B4A'}`, borderRadius:'9px', padding:'8px 12px', fontSize:'13px', color:cTextPrimary, background:cInputBg, boxSizing:'border-box', cursor:'pointer', WebkitAppearance:'none', marginBottom:'4px' }}
              >
                <option value="">-- Pilih Program --</option>
                {opsiProgram.map(p => <option key={p} value={p}>{p}</option>)}
                <OpsiDiLuarMaster nilai={masterProgramRef} opsi={opsiProgram} />
              </select>
              {!masterProgramRef && <div style={{ fontSize:'11px', color:'#FCA5A5', marginTop:'3px' }}>Wajib pilih program</div>}
            </div>
          )}

          {/* Dropdown Kegiatan */}
          {['subkegiatan','uraian_ssk'].includes(masterTipe) && (
            <div style={{ marginBottom:'10px' }}>
              <label style={{ display:'block', fontSize:'11px', fontWeight: isLight ? 800 : 700, color: isLight ? '#0C4A6E' : '#7DD3FC', textTransform:'uppercase', letterSpacing:'.05em', marginBottom:'5px' }}>
                Kegiatan Induk <span style={{ color:'#E24B4A' }}>*</span>
              </label>
              <select
                value={masterKegiatanRef}
                onChange={e => { setMasterKegiatanRef(e.target.value); setMasterSubkegiatanRef(''); setMasterIndikatorId(''); }}
                disabled={!masterProgramRef}
                style={{ width:'100%', border:`1.5px solid ${masterKegiatanRef ? '#7DD3FC' : (masterProgramRef ? '#E24B4A' : '#0C447C')}`, borderRadius:'9px', padding:'8px 12px', fontSize:'13px', color:cTextPrimary, background:cInputBg, boxSizing:'border-box', cursor: masterProgramRef ? 'pointer':'not-allowed', WebkitAppearance:'none', marginBottom:'4px', opacity: masterProgramRef ? 1 : 0.5 }}
              >
                <option value="">{masterProgramRef ? '-- Pilih Kegiatan --' : '-- Pilih Program dulu --'}</option>
                {opsiKegiatan.map(n => <option key={n} value={n}>{n}</option>)}
                <OpsiDiLuarMaster nilai={masterKegiatanRef} opsi={opsiKegiatan} />
              </select>
              {masterProgramRef && !masterKegiatanRef && <div style={{ fontSize:'11px', color:'#FCA5A5', marginTop:'3px' }}>Wajib pilih kegiatan</div>}
            </div>
          )}

          {/* Dropdown Sub Kegiatan */}
          {masterTipe === 'uraian_ssk' && (
            <div style={{ marginBottom:'10px' }}>
              <label style={{ display:'block', fontSize:'11px', fontWeight: isLight ? 800 : 700, color: isLight ? '#14532D' : '#86EFAC', textTransform:'uppercase', letterSpacing:'.05em', marginBottom:'5px' }}>
                Sub Kegiatan Induk <span style={{ color:'#E24B4A' }}>*</span>
              </label>
              <select
                value={masterSubkegiatanRef}
                onChange={e => { setMasterSubkegiatanRef(e.target.value); setMasterIndikatorId(''); }}
                disabled={!masterKegiatanRef}
                style={{ width:'100%', border:`1.5px solid ${masterSubkegiatanRef ? '#86EFAC' : (masterKegiatanRef ? '#E24B4A' : '#0C447C')}`, borderRadius:'9px', padding:'8px 12px', fontSize:'13px', color:cTextPrimary, background:cInputBg, boxSizing:'border-box', cursor: masterKegiatanRef ? 'pointer':'not-allowed', WebkitAppearance:'none', marginBottom:'4px', opacity: masterKegiatanRef ? 1 : 0.5 }}
              >
                <option value="">{masterKegiatanRef ? '-- Pilih Sub Kegiatan --' : '-- Pilih Kegiatan dulu --'}</option>
                {opsiSub.map(n => <option key={n} value={n}>{n}</option>)}
                <OpsiDiLuarMaster nilai={masterSubkegiatanRef} opsi={opsiSub} />
              </select>
              {masterKegiatanRef && !masterSubkegiatanRef && <div style={{ fontSize:'11px', color:'#FCA5A5', marginTop:'3px' }}>Wajib pilih sub kegiatan</div>}
            </div>
          )}

          {/* Label per-tipe — hanya muncul saat ada parent dropdown di atasnya,
              biar tidak duplikat dengan judul form (program & sumber_anggaran). */}
          {['kegiatan','subkegiatan','uraian_ssk'].includes(masterTipe) && (() => {
            const labelColorMap: Record<string, { dark: string; light: string }> = {
              kegiatan:        { dark: '#7DD3FC', light: '#0C4A6E' }, // sky
              subkegiatan:     { dark: '#86EFAC', light: '#14532D' }, // green
              uraian_ssk:      { dark: '#C4B5FD', light: '#5B21B6' }, // violet
            }
            const tone = labelColorMap[masterTipe] ?? { dark: '#B5D4F4', light: '#374151' }
            return (
              <label style={{ display:'block', fontSize:'11px', fontWeight: isLight ? 800 : 700, color: isLight ? tone.light : tone.dark, textTransform:'uppercase', letterSpacing:'.05em', marginBottom:'5px' }}>
                {activeTipeInfo.label} <span style={{ color:'#E24B4A' }}>*</span>
              </label>
            )
          })()}
          <input
            value={masterInput}
            onChange={e => setMasterInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && saveMaster()}
            placeholder={`Isi ${activeTipeInfo.label.toLowerCase()}...`}
            style={{ width:'100%', border:`1.5px solid ${cBorder}`, borderRadius:'10px', padding:'10px 14px', fontSize:'14px', color:cTextPrimary, background:cInputBg, boxSizing:'border-box', outline:'none', marginBottom:'12px' }}
          />

          {masterTipe === 'uraian_ssk' && (
            <div style={{ marginBottom:'12px' }}>
              <label style={{ display:'block', fontSize:'11px', fontWeight: isLight ? 800 : 700, color: isLight ? '#5B21B6' : '#C4B5FD', textTransform:'uppercase', letterSpacing:'.05em', marginBottom:'5px' }}>
                Indikator Renaksi
              </label>
              <select value={masterIndikatorId} onChange={e => setMasterIndikatorId(e.target.value)}
                disabled={!masterSubkegiatanRef}
                style={{ width:'100%', border:`1.5px solid ${cBorder}`, borderRadius:'9px', padding:'8px 12px', fontSize:'13px', color:cTextPrimary, background:cInputBg, cursor: masterSubkegiatanRef ? 'pointer' : 'not-allowed', opacity: masterSubkegiatanRef ? 1 : 0.5 }}>
                <option value="">— Tanpa indikator —</option>
                {opsiIndikator.map(x => <option key={x.id} value={x.id}>{labelOpsiIndikator(x)}</option>)}
              </select>
              <div style={{ fontSize:'11px', color:cTextSub, marginTop:'3px' }}>
                {!masterSubkegiatanRef ? 'Pilih sub kegiatan dulu untuk melihat indikator Renaksi.'
                  : opsiIndikator.length === 0 ? 'Belum ada indikator Renaksi di bawah jalur ini.'
                  : pilihanIndikator.pesan
                    ? pilihanIndikator.pesan
                    : 'Satu indikator Sub Kegiatan untuk semua rekening di bawah uraian SSK ini.'}
              </div>
            </div>
          )}

          {/* Tombol bawah — PrimaButton (Concept 4 Sci-Fi Engraved) */}
          <div style={{ display:'flex', justifyContent:'flex-end', gap:'8px', flexWrap:'wrap' }}>
            {masterInput.trim() && buangBintang(masterInput) !== masterInput.trim() && (
              <PrimaButton variant="ghost" iconLeft={<Eraser size={14} />} onClick={() => setMasterInput(buangBintang(masterInput))}
                data-tooltip="Bintang di ujung nama hanya penanda tingkat dari matriks Renaksi">
                Buang bintang
              </PrimaButton>
            )}
            {masterEditId && (
              <PrimaButton variant="ghost" onClick={selesaiEdit}>
                Batal
              </PrimaButton>
            )}
            {masterEditId ? (
              <PrimaButton menulis variant="success" iconLeft={<Save size={14} />}
                onClick={saveMaster} disabled={saving || !masterInput.trim()}>
                Simpan Perubahan
              </PrimaButton>
            ) : (
              <>
                <PrimaButton variant="purple" iconLeft={<Plus size={14} />}
                  onClick={addMasterLocal} disabled={saving || !masterInput.trim()}>
                  Tambah
                </PrimaButton>
                {(() => {
                  const hasNew = masterRows.some(r => r.id === 0);
                  return (
                    <PrimaButton menulis variant="success" iconLeft={<Save size={14} />}
                      onClick={saveAllMaster} disabled={saving || !hasNew}>
                      Simpan
                    </PrimaButton>
                  );
                })()}
                <PrimaButton variant="danger" iconLeft={<DeleteIcon size={14} />}
                  onClick={deleteAllMaster} disabled={saving || masterRows.length === 0}>
                  Hapus Semua
                </PrimaButton>
              </>
            )}
          </div>
        </div>
      )}

      {/* Tabel */}
      <div className="kinerja-tabel-scroll" style={{ background:cSurface, border:`1px solid ${cBorder}`, borderRadius:'12px', boxShadow:cBoxShadow }}>
        {loading ? (
          <TableSkeleton rows={6} cols={masterTipe === 'uraian_ssk' ? 7 : masterTipe === 'subkegiatan' ? 5 : masterTipe === 'kegiatan' ? 4 : 3} />
        ) : (
          <table style={{ width:'100%', borderCollapse:'collapse', fontSize:'13px' }}>
            <thead>
              <tr style={{ background:cTableHeadBg }}>
                <th style={{ padding:'10px 14px', borderBottom:`2px solid ${cBorder}`, fontWeight:700, fontSize:'11px', textTransform:'uppercase', letterSpacing:'.05em', color: isLight?'#5B21B6':'#E6F1FB', textAlign:'center', width:'60px' }}>No</th>
                {['kegiatan','subkegiatan','uraian_ssk'].includes(masterTipe) && kontrolKolom.tampil('program') && (
                  <th style={{ padding:'10px 14px', borderBottom:`2px solid ${cBorder}`, fontWeight:700, fontSize:'11px', textTransform:'uppercase', letterSpacing:'.05em', color: isLight?'#B45309':'#FAC775', textAlign:'left', minWidth:'160px' }}>Program</th>
                )}
                {['subkegiatan','uraian_ssk'].includes(masterTipe) && kontrolKolom.tampil('kegiatan') && (
                  <th style={{ padding:'10px 14px', borderBottom:`2px solid ${cBorder}`, fontWeight:700, fontSize:'11px', textTransform:'uppercase', letterSpacing:'.05em', color: isLight?'#0369A1':'#7DD3FC', textAlign:'left', minWidth:'160px' }}>Kegiatan</th>
                )}
                {masterTipe === 'uraian_ssk' && kontrolKolom.tampil('subkegiatan') && (
                  <th style={{ padding:'10px 14px', borderBottom:`2px solid ${cBorder}`, fontWeight:700, fontSize:'11px', textTransform:'uppercase', letterSpacing:'.05em', color: isLight?'#047857':'#86EFAC', textAlign:'left', minWidth:'160px' }}>Sub Kegiatan</th>
                )}
                <th style={{ padding:'10px 14px', borderBottom:`2px solid ${cBorder}`, fontWeight:700, fontSize:'11px', textTransform:'uppercase', letterSpacing:'.05em', color: isLight?'#5B21B6':'#E6F1FB', textAlign:'left' }}>{activeTipeInfo.label}</th>
                {masterTipe === 'uraian_ssk' && kontrolKolom.tampil('indikator') && (
                  <th style={{ padding:'10px 14px', borderBottom:`2px solid ${cBorder}`, fontWeight:700, fontSize:'11px', textTransform:'uppercase', letterSpacing:'.05em', color: isLight?'#5B21B6':'#E6F1FB', textAlign:'left', minWidth:'180px' }}>Indikator Renaksi</th>
                )}
                {canEdit && <th style={{ padding:'10px 14px', borderBottom:`2px solid ${cBorder}`, width:'110px', textAlign:'center', fontWeight:700, fontSize:'11px', color: isLight?'#5B21B6':'#E6F1FB', textTransform:'uppercase', letterSpacing:'.05em' }}>Aksi</th>}
              </tr>
            </thead>
            <tbody>
              {masterRows.length === 0 && (
                <tr>
                  <td colSpan={jumlahKolomTampil} style={{ padding:'36px', textAlign:'center', color:cTextSub, fontSize:'13px' }}>
                    Belum ada data. {canEdit && 'Tambahkan di atas.'}
                  </td>
                </tr>
              )}
              {masterRows.map((r, i) => {
                const isNew = r.id === 0;
                const badgeStyle = (color: string, bg: string): React.CSSProperties => ({
                  background: bg, border:`1px solid ${color}40`, borderRadius:'6px',
                  padding:'3px 8px', fontSize:'11px', fontWeight:700, color,
                });
                return (
                  <tr key={`${r.id}-${i}`} style={{ background: isNew ? cRowNew : i%2===0 ? cRowEven : cRowOdd }}>
                    <td style={{ padding:'10px 14px', borderBottom:cBorderHair, textAlign:'center', color:cTextSub, fontWeight:600 }}>{i+1}</td>
                    {['kegiatan','subkegiatan','uraian_ssk'].includes(masterTipe) && kontrolKolom.tampil('program') && (
                      <td style={{ padding:'10px 14px', borderBottom:cBorderHair }}>
                        {r.program_ref ? <span style={badgeStyle(isLight?'#B45309':'#FAC775', isLight?'rgba(239,159,39,.12)':'rgba(239,159,39,.15)')}>{r.program_ref}</span> : <span style={{ color: isLight?'#6B7280':'#64748b', fontSize:'11px' }}>—</span>}
                      </td>
                    )}
                    {['subkegiatan','uraian_ssk'].includes(masterTipe) && kontrolKolom.tampil('kegiatan') && (
                      <td style={{ padding:'10px 14px', borderBottom:cBorderHair }}>
                        {r.kegiatan_ref ? <span style={badgeStyle(isLight?'#0369A1':'#7DD3FC', isLight?'rgba(125,211,252,.18)':'rgba(125,211,252,.1)')}>{r.kegiatan_ref}</span> : <span style={{ color: isLight?'#6B7280':'#64748b', fontSize:'11px' }}>—</span>}
                      </td>
                    )}
                    {masterTipe === 'uraian_ssk' && kontrolKolom.tampil('subkegiatan') && (
                      <td style={{ padding:'10px 14px', borderBottom:cBorderHair }}>
                        {r.subkegiatan_ref ? <span style={badgeStyle(isLight?'#047857':'#86EFAC', isLight?'rgba(134,239,172,.18)':'rgba(134,239,172,.1)')}>{r.subkegiatan_ref}</span> : <span style={{ color: isLight?'#6B7280':'#64748b', fontSize:'11px' }}>—</span>}
                      </td>
                    )}
                    <td style={{ padding:'10px 14px', borderBottom:cBorderHair, color:cTextPrimary, fontWeight:500, fontSize:'14px' }}>
                      {r.nama}
                      {dariRenaksi(r) && <LencanaRenaksi tahun={tahun} />}
                      {isNew && <span style={{ marginLeft:'8px', fontSize:'10px', fontWeight:700, background: isLight?'#B45309':'rgba(239,159,39,.8)', color: isLight?'#FFFFFF':'#020F1C', padding:'2px 7px', borderRadius:'50px', verticalAlign:'middle' }}>BARU</span>}
                    </td>
                    {masterTipe === 'uraian_ssk' && kontrolKolom.tampil('indikator') && (
                      <td style={{ padding:'10px 14px', borderBottom:cBorderHair, color: isLight?'#5B21B6':'#C4B5FD', fontSize:'12px' }}>
                        {labelIndikator(r.renaksi_indikator_id, daftarIndikator)}
                      </td>
                    )}
                    {canEdit && (
                      <td style={{ padding:'8px 14px', borderBottom:cBorderHair, textAlign:'center' }}>
                        {!isNew && (
                          <button onClick={() => editMaster(r)}
                            style={{ display:'inline-flex', alignItems:'center', gap:'4px', padding:'5px 10px', borderRadius:'7px', border:`1.5px solid ${isLight?'rgba(125,211,252,.4)':'#185FA5'}`, background: isLight?'rgba(125,211,252,.10)':'rgba(4,44,83,.5)', cursor:'pointer', fontSize:'12px', fontWeight:700, color: isLight?'#0369A1':'#7DD3FC', marginRight:'5px' }}>
                            <Pencil size={12} /> Edit
                          </button>
                        )}
                        <button onClick={() => isNew
                          ? setMasterRows(p => p.filter((_, idx) => idx !== i))
                          : deleteMaster(r.id)
                        }
                          style={{ display:'inline-flex', alignItems:'center', gap:'4px', padding:'5px 10px', borderRadius:'7px', border:`1.5px solid ${isLight?'rgba(226,75,74,.4)':'rgba(226,75,74,.5)'}`, background:'rgba(226,75,74,.1)', cursor:'pointer', fontSize:'12px', fontWeight:700, color: isLight?'#B91C1C':'#FCA5A5' }}>
                          <DeleteIcon size={12} /> Hapus
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* ── Init Renaksi Preview Modal ──────────────────────────────────── */}
      {initOpen && (
        <div
          role="dialog" aria-modal="true"
          onClick={(e) => { if (e.target === e.currentTarget && !initLoading) setInitOpen(false); }}
          style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.55)', zIndex:9999, display:'flex', alignItems:'center', justifyContent:'center', padding:'20px' }}
        >
          <div style={{ background:cSurface, border:`1px solid ${cBorder}`, borderRadius:'14px', boxShadow:'0 24px 80px rgba(0,0,0,.45)', width:'100%', maxWidth:'480px', overflow:'hidden' }}>
            <div style={{ padding:'16px 20px', borderBottom:`1px solid ${cBorder}`, display:'flex', alignItems:'center', justifyContent:'space-between', background:cTableHeadBg }}>
              <div style={{ display:'flex', alignItems:'center', gap:'10px' }}>
                <Download size={18} style={{ color: isLight ? '#5B21B6' : '#B8A7FE' }} />
                <div style={{ fontSize:'14px', fontWeight:700, color: isLight ? '#0F0F12' : '#E6F1FB', letterSpacing:'.02em' }}>
                  Init Master dari Renaksi & Kinerja
                </div>
              </div>
              <button onClick={() => { if (!initLoading) setInitOpen(false); }}
                style={{ background:'transparent', border:'none', cursor: initLoading ? 'not-allowed' : 'pointer', color: cTextSub, padding:'4px', borderRadius:'6px', display:'inline-flex' }}
                aria-label="Tutup">
                <X size={18} />
              </button>
            </div>

            <div style={{ padding:'20px' }}>
              {initLoading && !initPreview && (
                <div style={{ textAlign:'center', padding:'24px', color:cTextSub, fontSize:'13px' }}>
                  Memuat preview…
                </div>
              )}
              {initPreview && initPreview.raTotal === 0 && (
                <div style={{ display:'flex', gap:'12px', padding:'14px', background: isLight ? 'rgba(186,117,23,.10)' : 'rgba(186,117,23,.15)', border:`1px solid ${isLight ? 'rgba(186,117,23,.35)' : 'rgba(251,191,36,.35)'}`, borderRadius:'10px' }}>
                  <AlertTriangle size={20} style={{ color: isLight ? '#B45309' : '#FBBF24', flexShrink:0, marginTop:'2px' }} />
                  <div style={{ fontSize:'13px', color:cTextPrimary, lineHeight:1.55 }}>
                    Tidak ada data Renaksi & Kinerja untuk tahun <strong>{tahun}</strong>. Pastikan Anda sudah input data di modul <em>Renaksi & Kinerja</em> untuk tahun tersebut sebelum init.
                  </div>
                </div>
              )}
              {initPreview && initPreview.raTotal > 0 && (
                <>
                  <div style={{ fontSize:'13px', color:cTextSubAlt, marginBottom:'14px', lineHeight:1.55 }}>
                    Mengimpor struktur Program / Kegiatan / Sub Kegiatan dari Renaksi tahun <strong style={{ color:cTextPrimary }}>{tahun}</strong> ke Master Rekening. Yang sudah ada akan dilewati (skip), <strong>tidak ditimpa</strong>. Kolom <em>Sumber</em> diset NULL — assign manual setelah init.
                  </div>
                  <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:'10px', marginBottom:'14px' }}>
                    {[
                      { label:'Program', ins:initPreview.programInserted, skip:initPreview.programSkipped, accent: isLight?'#B45309':'#FAC775' },
                      { label:'Kegiatan', ins:initPreview.kegiatanInserted, skip:initPreview.kegiatanSkipped, accent: isLight?'#0369A1':'#7DD3FC' },
                      { label:'Sub Kegiatan', ins:initPreview.subkegiatanInserted, skip:initPreview.subkegiatanSkipped, accent: isLight?'#047857':'#86EFAC' },
                    ].map(c => (
                      <div key={c.label} style={{ background: cSurfaceForm, border:`1px solid ${cBorder}`, borderRadius:'10px', padding:'10px 12px' }}>
                        <div style={{ fontSize:'10px', fontWeight:800, textTransform:'uppercase', letterSpacing:'.06em', color:c.accent, marginBottom:'6px' }}>{c.label}</div>
                        <div style={{ fontSize:'18px', fontWeight:700, color:cTextPrimary, fontFamily:'JetBrains Mono, monospace' }}>+{c.ins}</div>
                        <div style={{ fontSize:'10px', color:cTextSub, marginTop:'2px' }}>skip {c.skip}</div>
                      </div>
                    ))}
                  </div>
                  <div style={{ fontSize:'11px', color:cTextSub, fontStyle:'italic' }}>
                    Total baris Renaksi terbaca: {initPreview.raTotal}
                  </div>
                </>
              )}
            </div>

            <div style={{ padding:'12px 20px', borderTop:`1px solid ${cBorder}`, display:'flex', justifyContent:'flex-end', gap:'8px', background: isLight ? '#FAFAFA' : 'rgba(2,15,28,.4)' }}>
              <PrimaButton variant="ghost" onClick={() => setInitOpen(false)} disabled={initLoading}>
                Batal
              </PrimaButton>
              <PrimaButton
                variant="success"
                iconLeft={<Download size={14} />}
                onClick={confirmInitRenaksi}
                disabled={initLoading || !initPreview || initPreview.raTotal === 0 || (initPreview.programInserted + initPreview.kegiatanInserted + initPreview.subkegiatanInserted) === 0}
              >
                {initLoading ? 'Memproses…' : 'Lanjutkan Init'}
              </PrimaButton>
            </div>
          </div>
        </div>
      )}
      </>
      )}
    </div>
  );
}
