'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle, RotateCcw, X, Sparkles, AlertTriangle, ChevronLeft } from 'lucide-react';
import DownloadButton from '@/components/ui/DownloadButton';
import Sidebar from './_components/Sidebar';
import Header from './_components/Header';
import MainDashboard from './_components/MainDashboard';
import DataEntryForm from './_components/DataEntryForm';
import CetakPanel from './_components/CetakPanel';
import RabPanel from './_components/RabPanel';
import TautanIndukPanel from './_components/TautanIndukPanel';
import MasterPjPanel from './_components/MasterPjPanel';
import { QuarterModal, DetailModal, ResetRealisasiModal } from './_components/Modals';
import MatrixBulananModal from './_components/MatrixBulananModal';
import PilihTampilanSub from './_components/PilihTampilanSub';
import type { RaRow, RaLevel } from './_lib/types';
import { PenandaProvider } from './_lib/penanda';
import { LEVEL_LABELS, anggaranRollup, paguBelumTertaut } from './_lib/types';
import { ALL_LEVELS } from './_lib/cetak-filter';
import { apiList, apiUpdateBulanRealisasi, VersionConflictError } from './_lib/api';
import { exportIndikatorPdf, exportIndikatorXlsx } from './_lib/exports';
import SpandukBeku from '@/components/ui/SpandukBeku';
import type { InfoBeku } from '@/lib/security/beku';
import { KunciMenu } from '@/components/ui/KunciTulis';
import { bolehEdit as bolehEditRenaksi, type MenuRenaksi, type PetaIzinRenaksi } from '@/lib/renaksi/peran';
import { IzinRenaksiProvider, sebabLihat } from './_lib/izin';
import { bolehTinggalkanHalaman, lepaskanPengingat } from '@/lib/shared/belum-tersimpan';

type Mode = 'dashboard' | 'data-entry' | 'tautan-induk' | 'master-pj' | 'cetak' | 'rab';
const MENU_MODE: Partial<Record<Mode, MenuRenaksi>> = { 'data-entry': 'data-entry', 'tautan-induk': 'data-entry', 'master-pj': 'data-entry', cetak: 'cetak', rab: 'rab' };

// Remah jalan untuk dua tampilan Sub Kegiatan — menegaskan bahwa keduanya berada
// DI DALAM satu menu, bukan tempat terpisah, dan menyediakan jalan pulang yang
// jelas (menggantikan tombol X modal lama).
function BarisKembali({ label, onKembali }: { label: string; onKembali: () => void }) {
  return (
    <div className="flex items-center gap-2 border-b border-slate-200 bg-white px-4 py-2.5 md:px-8 shrink-0">
      <button
        onClick={onKembali}
        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-700 cursor-pointer transition-colors"
      >
        <ChevronLeft className="h-3.5 w-3.5" /> Pilih tampilan
      </button>
      <span className="text-slate-300">/</span>
      <span className="text-[12px] font-bold text-slate-700">{label}</span>
    </div>
  );
}

interface Props {
  username: string;
  role: string;
  themePreference: 'dark' | 'light';
  initialTahun: number;
  initialLevel: RaLevel;
  initialMode: Mode;
  initialRows: RaRow[];
  /** P5 — keterangan pembekuan, diselesaikan di page.tsx. */
  beku: InfoBeku;
  /** Izin per menu (Pusat Kendali §13.2), diselesaikan di page.tsx dengan aturan route. */
  izin: PetaIzinRenaksi;
}

type Notif = { type: 'success' | 'info' | 'warning' | 'error'; message: string };

export default function RaClient({
  username, role, themePreference,
  initialTahun, initialLevel, initialMode, initialRows, beku, izin,
}: Props) {
  const router = useRouter();

  // T3: sama persis dengan `isAdminTools` di Header.tsx — Reset Realisasi dulu
  // satu-satunya tombol destruktif yang tidak ikut dipagari. Ini hanya
  // menyembunyikan; pagarnya di PATCH /api/rencana-aksi.
  const isAdminTools = role === 'ADMIN' || role === 'SUPER_ADMIN';
  const ubahMenu = (m: MenuRenaksi) => bolehEditRenaksi(role, m, izin[m]);
  const bukaMenu = (m: MenuRenaksi) => izin[m] !== 'TIDAK';

  const [tahun, setTahun]   = useState(initialTahun);
  const [level, setLevel]   = useState<RaLevel>(initialLevel);
  // Menu tertutup tidak bisa dibuka lewat ?mode= (alamat lama/bookmark) — jatuh ke Indikator, pintu modul.
  const [mode, setMode]     = useState<Mode>(() => {
    const menu = MENU_MODE[initialMode];
    return menu && izin[menu] === 'TIDAK' ? 'dashboard' : initialMode;
  });
  const [rows, setRows]     = useState<RaRow[]>(initialRows);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [notif, setNotif]   = useState<Notif | null>(null);

  const [selectedSasaran, setSelectedSasaran]       = useState('');
  const [selectedProgram, setSelectedProgram]       = useState('');
  const [selectedKegiatan, setSelectedKegiatan]     = useState('');
  const [selectedSubKegiatan, setSelectedSubKegiatan] = useState('');
  const [selectedIndicator, setSelectedIndicator]   = useState('');

  const [activeQuarter, setActiveQuarter] = useState<1 | 2 | 3 | 4 | null>(null);
  const [isDetailOpen, setIsDetailOpen]   = useState(false);
  const [isResetOpen, setIsResetOpen]     = useState(false);
  // Menu Sub Kegiatan punya dua tampilan sederajat. 'pilih' = halaman pemilih,
  // dan itu SELALU pintu masuknya. Sengaja tidak diingat: berpindah menu atau
  // keluar akan mengembalikan ke pemilih, bukan ke tampilan terakhir.
  const [subView, setSubView] = useState<'pilih' | 'detail' | 'matriks'>('pilih');
  // Baris yang harus langsung dibuka saat mendarat di Data Entry. Tanpa ini,
  // pengalihan cuma memindahkan orang ke puncak tabel berisi puluhan baris —
  // menukar satu modal dengan perburuan.
  const [fokusEditId, setFokusEditId] = useState<number | null>(null);

  const initials = (username || 'U').slice(0, 2).toUpperCase();

  const notify = useCallback((message: string, type: Notif['type'] = 'success') => {
    setNotif({ message, type });
  }, []);

  useEffect(() => {
    if (!notif) return;
    const t = setTimeout(() => setNotif(null), 5000);
    return () => clearTimeout(t);
  }, [notif]);

  // Sync URL
  useEffect(() => {
    const sp = new URLSearchParams();
    sp.set('tahun', String(tahun));
    sp.set('level', level);
    sp.set('mode', mode);
    router.replace(`/rencana-aksi?${sp.toString()}`, { scroll: false });
  }, [tahun, level, mode, router]);

  // Active row
  const activeRow = useMemo(() =>
    rows.find(r => r.level === level && r.indikator === selectedIndicator) ?? null,
  [rows, level, selectedIndicator]);

  // Pagu tersimpan di sub kegiatan dan naik SATU tingkat demi satu (sub → kegiatan → program → …), jadi kelima
  // level wajib dimuat. Dulu hanya program + sub: kegiatan tak pernah dapat pagu, program pun ikut kosong.
  const [rollupRows, setRollupRows] = useState<RaRow[]>([]);
  useEffect(() => {
    if (mode !== 'dashboard') return;
    let cancelled = false;
    void (async () => {
      try {
        const per = await Promise.all(ALL_LEVELS.map(lv => apiList(tahun, lv)));
        if (!cancelled) setRollupRows(per.flat());
      } catch { /* anggaran rollup opsional — abaikan error */ }
    })();
    return () => { cancelled = true; };
  }, [mode, tahun]);

  const activeAnggaran = useMemo(
    () => (activeRow ? anggaranRollup(level, activeRow, rollupRows) : null),
    [activeRow, level, rollupRows],
  );
  const anggaranBelumTertaut = useMemo(
    () => (activeRow ? paguBelumTertaut(activeRow, rollupRows) : 0),
    [activeRow, rollupRows],
  );

  // Safety reset saat data kosong utk level aktif — selectors selalu kembali ke
  // '— Pilih —'. TIDAK auto-pick first row (UX: user explicit memilih).
  useEffect(() => {
    const lvlRows = rows.filter(r => r.level === level);
    if (lvlRows.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedSasaran(''); setSelectedProgram(''); setSelectedKegiatan(''); setSelectedSubKegiatan(''); setSelectedIndicator('');
    }
  }, [rows, level]);

  const reloadCtrlRef = useRef<AbortController | null>(null);
  const reloadRows = useCallback(async (yr: number, lvl: RaLevel) => {
    reloadCtrlRef.current?.abort();
    const ctrl = new AbortController();
    reloadCtrlRef.current = ctrl;
    try {
      const data = await apiList(yr, lvl, ctrl.signal);
      if (ctrl.signal.aborted) return;
      setRows(data);
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      notify((err as Error).message || 'Gagal memuat data', 'error');
    }
  }, [notify]);

  // Editor RAB menahan isian di form sampai Simpan; tiap perpindahan lewat shell bertanya dulu.
  const handleYearChange = async (newYear: number) => {
    if (!(await bolehTinggalkanHalaman('Ganti tahun?'))) return;
    setTahun(newYear);
    setSelectedSasaran(''); setSelectedProgram(''); setSelectedKegiatan(''); setSelectedSubKegiatan(''); setSelectedIndicator('');
    await reloadRows(newYear, level);
    notify(`Pindah ke periode rencana aksi tahun ${newYear}`, 'info');
  };

  const handleSelectMenu = async (m: RaLevel) => {
    if (!(await bolehTinggalkanHalaman('Pindah menu?'))) return;
    setMode('dashboard');
    setLevel(m);
    setSelectedSasaran(''); setSelectedProgram(''); setSelectedKegiatan(''); setSelectedSubKegiatan(''); setSelectedIndicator('');
    setSubView('pilih');   // pindah menu = kembali ke pemilih tampilan, bukan ke tampilan terakhir
    setFokusEditId(null);  // permintaan "buka baris ini" selesai begitu menu ditinggalkan
    setIsSidebarOpen(false);
    await reloadRows(tahun, m);
    notify(`Navigasi beralih ke menu: ${LEVEL_LABELS[m].toUpperCase()}`, 'info');
  };

  const handleSelectDataEntry = async (m: RaLevel) => {
    if (!bukaMenu('data-entry') || !(await bolehTinggalkanHalaman('Pindah menu?'))) return;
    setMode('data-entry');
    setLevel(m);
    setSelectedSasaran(''); setSelectedProgram(''); setSelectedKegiatan(''); setSelectedSubKegiatan(''); setSelectedIndicator('');
    setSubView('pilih');   // pindah menu = kembali ke pemilih tampilan, bukan ke tampilan terakhir
    setFokusEditId(null);  // permintaan "buka baris ini" selesai begitu menu ditinggalkan
    setIsSidebarOpen(false);
    await reloadRows(tahun, m);
    notify(`Navigasi beralih ke entri data: DATA ENTRY ${m.toUpperCase()}`, 'info');
  };

  // Jenis & Target milik Data Entry. Dari Realisasi Kinerja kita antar ke sana,
  // bukan menyediakan pintu kedua di layar ini.
  const handleUbahDiDataEntry = () => {
    if (!activeRow || !bukaMenu('data-entry')) return;
    setFokusEditId(activeRow.id);
    setMode('data-entry');
    setSubView('pilih');
    notify(`Membuka "${activeRow.indikator}" di Data Entry — target & jenis diubah di sini`, 'info');
  };

  const handleSelectTautanInduk = async () => {
    if (!bukaMenu('data-entry') || !(await bolehTinggalkanHalaman('Pindah menu?'))) return;
    setMode('tautan-induk');
    setSubView('pilih');
    setFokusEditId(null);
    setIsSidebarOpen(false);
  };

  const handleSelectMasterPj = async () => {
    if (!bukaMenu('data-entry') || !(await bolehTinggalkanHalaman('Pindah menu?'))) return;
    setMode('master-pj');
    setSubView('pilih');
    setFokusEditId(null);
    setIsSidebarOpen(false);
  };

  const handleSelectCetak = async () => {
    if (!bukaMenu('cetak') || !(await bolehTinggalkanHalaman('Pindah menu?'))) return;
    setMode('cetak');
    setSubView('pilih');
    setFokusEditId(null);
    setIsSidebarOpen(false);
    notify('Mode Cetak Gabungan aktif', 'info');
  };

  const handleSelectRab = () => {
    if (!bukaMenu('rab')) return;
    setMode('rab');
    setSubView('pilih');
    setFokusEditId(null);
    setIsSidebarOpen(false);
  };

  // handleChangeJenis dihapus: Jenis kini hanya diubah dari Data Entry, lewat form
  // yang sama dengan definisi indikator lainnya — apiUpsert() mengirim jenis dan
  // target sekaligus. Akibatnya apiUpdateJenis() di _lib/api.ts tidak punya
  // pemanggil lagi; dibiarkan karena route PATCH action 'jenis' masih ada, BUKAN
  // karena masih terpakai.

  const bulanRealisasiSubmittingRef = useRef(false);
  const handleSaveBulanRealisasi = async (months: (number | null)[]) => {
    if (!activeRow || bulanRealisasiSubmittingRef.current) return;
    bulanRealisasiSubmittingRef.current = true;
    try {
      await apiUpdateBulanRealisasi(activeRow.id, months, activeRow.version);
      notify('Realisasi bulanan tersimpan. Triwulan terhitung otomatis.', 'success');
      await reloadRows(tahun, level);
    } catch (err) {
      if (err instanceof VersionConflictError) {
        notify('⚠️ Data sudah diubah pengguna lain. Memuat versi terbaru…', 'warning');
        await reloadRows(tahun, level);
      } else {
        notify((err as Error).message || 'Gagal simpan realisasi bulanan', 'error');
      }
    } finally {
      bulanRealisasiSubmittingRef.current = false;
    }
  };

  const handleExportPdf = async () => {
    if (!activeRow) { notify('Pilih indikator terlebih dahulu', 'warning'); return; }
    try { await exportIndikatorPdf(activeRow); notify('PDF berhasil diunduh', 'success'); }
    catch (err) { notify((err as Error).message || 'Gagal export PDF', 'error'); }
  };

  const handleExportXlsx = async () => {
    if (!activeRow) { notify('Pilih indikator terlebih dahulu', 'warning'); return; }
    try { await exportIndikatorXlsx(activeRow); notify('Excel berhasil diunduh', 'success'); }
    catch (err) { notify((err as Error).message || 'Gagal export Excel', 'error'); }
  };

  const handleResetRealisasi = () => {
    if (!activeRow) { notify('Pilih indikator terlebih dahulu', 'warning'); return; }
    setIsResetOpen(true);
  };

  // Bertanya SEBELUM sesi dimatikan, lalu melepas pengingat: terbalik, "tetap di sini" = tertinggal di
  // halaman yang Simpan-nya 401.
  async function handleLogout() {
    if (!(await bolehTinggalkanHalaman())) return;
    await fetch('/api/auth/logout', { method: 'POST' });
    lepaskanPengingat();
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Keluar wajib muat ulang penuh: sisa sesi ikut terbuang
    window.location.href = '/login';
  }

  return (
    <IzinRenaksiProvider peta={izin} role={role}>
    <PenandaProvider rows={rows}>
    <div className="ra-scope flex h-screen w-full overflow-hidden bg-[#EEF2F6] antialiased text-slate-800"
         style={{ fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif' }}>
      {/* Dark/Light theme overrides — default = dark; data-theme="light" disables overrides */}
      <style>{`
        html:not([data-theme="light"]) .ra-scope {
          background-color: #020F1C !important; color: #E6F1FB;
          --ra-text: #E6F1FB;
          --ra-text-muted: #85B7EB;
          --ra-card: #042C53;
          --ra-border: #0C447C;
        }

        /* Backgrounds */
        html:not([data-theme="light"]) .ra-scope .bg-white { background-color: #042C53 !important; }
        html:not([data-theme="light"]) .ra-scope .bg-white\\/95 { background-color: rgba(4,44,83,0.95) !important; }
        html:not([data-theme="light"]) .ra-scope .bg-\\[\\#EEF2F6\\] { background-color: #020F1C !important; }
        html:not([data-theme="light"]) .ra-scope .bg-slate-50 { background-color: #031628 !important; }
        html:not([data-theme="light"]) .ra-scope .bg-slate-50\\/50 { background-color: rgba(3,22,40,0.5) !important; }
        html:not([data-theme="light"]) .ra-scope .bg-slate-50\\/70 { background-color: rgba(3,22,40,0.7) !important; }
        html:not([data-theme="light"]) .ra-scope .bg-slate-100 { background-color: #073064 !important; }
        html:not([data-theme="light"]) .ra-scope .bg-slate-200 { background-color: #0C447C !important; }
        html:not([data-theme="light"]) .ra-scope .bg-gray-100 { background-color: #073064 !important; }

        /* Borders */
        html:not([data-theme="light"]) .ra-scope .border-slate-200 { border-color: #0C447C !important; }
        html:not([data-theme="light"]) .ra-scope .border-slate-100 { border-color: #0C447C !important; }
        html:not([data-theme="light"]) .ra-scope .border-slate-50 { border-color: #073064 !important; }

        /* Text */
        /* Hardcoded hex text fixes (info banner navy text invisible di dark) */
        html:not([data-theme="light"]) .ra-scope .text-\\[\\#1F3F73\\] { color: #B5D4F4 !important; }
        /* Rekomendasi Evaluasi (DetailModal): dark-amber #7A4D0A invisible di dark canvas */
        html:not([data-theme="light"]) .ra-scope .text-\\[\\#7A4D0A\\] { color: #F4C77A !important; }
        html:not([data-theme="light"]) .ra-scope .text-slate-900 { color: #FFFFFF !important; }
        html:not([data-theme="light"]) .ra-scope .text-slate-800 { color: #E6F1FB !important; }
        html:not([data-theme="light"]) .ra-scope .text-slate-700 { color: #C5D7E5 !important; }
        html:not([data-theme="light"]) .ra-scope .text-slate-600 { color: #B0C5D6 !important; }
        html:not([data-theme="light"]) .ra-scope .text-slate-500 { color: #94B0C7 !important; }
        html:not([data-theme="light"]) .ra-scope .text-slate-400 { color: #7090A8 !important; }
        html:not([data-theme="light"]) .ra-scope .text-slate-300 { color: #506D85 !important; }
        html:not([data-theme="light"]) .ra-scope .text-gray-800 { color: #E6F1FB !important; }
        html:not([data-theme="light"]) .ra-scope .text-gray-500 { color: #94B0C7 !important; }
        html:not([data-theme="light"]) .ra-scope .text-gray-400 { color: #7090A8 !important; }
        html:not([data-theme="light"]) .ra-scope .text-gray-900 { color: #FFFFFF !important; }

        /* Inputs */
        html:not([data-theme="light"]) .ra-scope input,
        html:not([data-theme="light"]) .ra-scope select,
        html:not([data-theme="light"]) .ra-scope textarea {
          background-color: #031628 !important;
          color: #E6F1FB !important;
          border-color: #0C447C !important;
        }
        html:not([data-theme="light"]) .ra-scope input::placeholder,
        html:not([data-theme="light"]) .ra-scope textarea::placeholder { color: #506D85 !important; }
        html:not([data-theme="light"]) .ra-scope select option { background-color: #042C53 !important; color: #E6F1FB !important; }

        /* Hover states */
        html:not([data-theme="light"]) .ra-scope .hover\\:bg-slate-50:hover { background-color: rgba(3,22,40,0.6) !important; }
        html:not([data-theme="light"]) .ra-scope .hover\\:bg-slate-50\\/70:hover { background-color: rgba(3,22,40,0.7) !important; }
        html:not([data-theme="light"]) .ra-scope .hover\\:bg-gray-100:hover { background-color: rgba(12,68,124,0.4) !important; }

        /* Header & Footer */
        html:not([data-theme="light"]) .ra-scope header { background-color: rgba(2,15,28,0.95) !important; border-color: #0C447C !important; }
        html:not([data-theme="light"]) .ra-scope footer { background-color: #042C53 !important; border-color: #0C447C !important; color: #94B0C7 !important; }

        /* Table */
        html:not([data-theme="light"]) .ra-scope thead tr { background-color: #031628 !important; }
        html:not([data-theme="light"]) .ra-scope tbody tr { border-color: #0C447C !important; }

        /* Modal — backdrop sudah dark, body card pakai bg-white → di-darken */
        /* (sudah ditangani oleh .bg-white override di atas) */

        /* Theme toggle pill — pakai dark variant */
        html:not([data-theme="light"]) .ra-scope .theme-toggle-pill {
          --theme-toggle-track: rgba(4,44,83,0.6);
          --theme-toggle-border: #0C447C;
          --theme-toggle-inactive-text: rgba(230,241,251,0.5);
        }
        html[data-theme="light"] .ra-scope .theme-toggle-pill {
          --theme-toggle-track: #F1F5F9;
          --theme-toggle-border: #E2E8F0;
          --theme-toggle-inactive-text: #64748B;
        }

        /* SIDEBAR — light mode override: sidebar default dark, follow theme saat light */
        html[data-theme="light"] .ra-scope .ra-sidebar { background-color: #FAFAFA !important; color: #475569 !important; }
        /* Brand lockup seragam (icon container + judul gradient) — theme-aware */
        .ra-scope .ra-brand-icon { background: linear-gradient(135deg,#633806,#EF9F27); border: 1.5px solid rgba(239,159,39,.4); color: #020F1C; box-shadow: 0 4px 12px rgba(239,159,39,.2); }
        .ra-scope .ra-brand-title { background: linear-gradient(135deg,#EF9F27,#FAC775); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; }
        html[data-theme="light"] .ra-scope .ra-brand-icon { background: linear-gradient(135deg,#8B5CF6,#EC4899) !important; border-color: rgba(139,92,246,.4) !important; color: #FFFFFF !important; box-shadow: 0 4px 12px rgba(139,92,246,.25) !important; }
        html[data-theme="light"] .ra-scope .ra-brand-title { background: linear-gradient(135deg,#8B5CF6,#EC4899); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; }
        html[data-theme="light"] .ra-scope .ra-sidebar .border-\\[\\#0C447C\\] { border-color: #E2E8F0 !important; }
        html[data-theme="light"] .ra-scope .ra-sidebar .border-\\[\\#0C447C\\]\\/60 { border-color: #E2E8F0 !important; }
        html[data-theme="light"] .ra-scope .ra-sidebar .bg-\\[\\#020916\\]\\/90 { background-color: #F8FAFC !important; }
        html[data-theme="light"] .ra-scope .ra-sidebar .text-white { color: #1E293B !important; }
        html[data-theme="light"] .ra-scope .ra-sidebar .text-gray-300 { color: #475569 !important; }
        html[data-theme="light"] .ra-scope .ra-sidebar .text-gray-400 { color: #64748B !important; }
        html[data-theme="light"] .ra-scope .ra-sidebar .text-gray-500 { color: #94A3B8 !important; }
        html[data-theme="light"] .ra-scope .ra-sidebar .text-gray-100 { color: #1E293B !important; }
        html[data-theme="light"] .ra-scope .ra-sidebar .text-gray-200 { color: #1E293B !important; }
        html[data-theme="light"] .ra-scope .ra-sidebar .hover\\:bg-\\[\\#0C447C\\]\\/30:hover { background-color: #F1F5F9 !important; }
        html[data-theme="light"] .ra-scope .ra-sidebar .hover\\:bg-\\[\\#0C447C\\]\\/20:hover { background-color: #F1F5F9 !important; }
        html[data-theme="light"] .ra-scope .ra-sidebar .hover\\:bg-\\[\\#0C447C\\]\\/40:hover { background-color: #F1F5F9 !important; }
        /* /25 dipakai sub-item nav tapi belum punya padanan light — tanpa ini
           hover sub-item memunculkan bercak navy di atas sidebar putih. */
        html[data-theme="light"] .ra-scope .ra-sidebar .hover\\:bg-\\[\\#0C447C\\]\\/25:hover { background-color: #F1F5F9 !important; }
        /* Latar item aktif (gradien dibuang → warna rata + garis kiri emas). */
        html[data-theme="light"] .ra-scope .ra-sidebar .bg-\\[\\#0C447C\\]\\/45 { background-color: #EEF2F7 !important; }
        html[data-theme="light"] .ra-scope .ra-sidebar .hover\\:text-white:hover { color: #1E293B !important; }
        html[data-theme="light"] .ra-scope .ra-sidebar .hover\\:text-gray-100:hover { color: #1E293B !important; }
        html[data-theme="light"] .ra-scope .ra-sidebar .hover\\:text-gray-200:hover { color: #334155 !important; }
        /* Active item gradient — keep accent colors, swap text + border */
        html[data-theme="light"] .ra-scope .ra-sidebar button[class*="from-[#EF9F27]/15"] { color: #1E293B !important; }
        html[data-theme="light"] .ra-scope .ra-sidebar button[class*="from-[#378ADD]/15"] { color: #1E293B !important; }

        /* ═══ LIGHT MODE — PRIMA PINK/UNGU ACCENT (mirror BLUD/Usulan/Admin) ═══ */
        /* Canvas align dengan PRIMA standard */
        html[data-theme="light"] .ra-scope .bg-\\[\\#EEF2F6\\] { background-color: #F5F5F7 !important; }
        /* Off-white surface (kurangi silau light) — mirror PRIMA #FAFAFA, simetris dgn dark .bg-white override */
        html[data-theme="light"] .ra-scope .bg-white { background-color: #FAFAFA !important; }
        html[data-theme="light"] .ra-scope .bg-white\\/95 { background-color: rgba(250,250,250,0.95) !important; }


        /* Sidebar accent "2026" + active dot — amber → ungu */
        html[data-theme="light"] .ra-scope .ra-sidebar .text-\\[\\#EF9F27\\] { color: #7C3AED !important; }

        /* Sidebar active item Data Entry (amber gradient) → purple gradient */
        html[data-theme="light"] .ra-scope .ra-sidebar button.bg-gradient-to-r.from-\\[\\#EF9F27\\]\\/15.to-\\[\\#BA7517\\]\\/15 {
          background-image: linear-gradient(to right, rgba(139,92,246,0.15), rgba(236,72,153,0.15)) !important;
          border-left-color: #8B5CF6 !important;
        }
        html[data-theme="light"] .ra-scope .ra-sidebar button.bg-gradient-to-r.from-\\[\\#EF9F27\\]\\/15.to-\\[\\#BA7517\\]\\/15 svg { color: #8B5CF6 !important; }
        /* Sidebar active item Kinerja (blue gradient) → purple gradient juga di light */
        html[data-theme="light"] .ra-scope .ra-sidebar button.bg-gradient-to-r.from-\\[\\#378ADD\\]\\/15.to-\\[\\#1D9E75\\]\\/15 {
          background-image: linear-gradient(to right, rgba(139,92,246,0.15), rgba(236,72,153,0.15)) !important;
          border-left-color: #EC4899 !important;
        }
        html[data-theme="light"] .ra-scope .ra-sidebar button.bg-gradient-to-r.from-\\[\\#378ADD\\]\\/15.to-\\[\\#1D9E75\\]\\/15 svg { color: #EC4899 !important; }

        /* Main card top stripe gradient (amber→purple→blue) → ungu→pink */
        html[data-theme="light"] .ra-scope .bg-gradient-to-r.from-\\[\\#EF9F27\\].via-\\[\\#7C5CFC\\].to-\\[\\#378ADD\\] {
          background-image: linear-gradient(to right, #8B5CF6, #EC4899) !important;
        }

        /* Indikator Utama title amber stripe + numeric accent */
        html[data-theme="light"] .ra-scope .text-\\[\\#EF9F27\\] { color: #7C3AED !important; }

        /* Backgrounds & borders amber → ungu */
        html[data-theme="light"] .ra-scope .bg-\\[\\#EF9F27\\]\\/5 { background-color: rgba(139,92,246,0.05) !important; }
        html[data-theme="light"] .ra-scope .bg-\\[\\#EF9F27\\]\\/10 { background-color: rgba(139,92,246,0.10) !important; }
        html[data-theme="light"] .ra-scope .bg-\\[\\#EF9F27\\]\\/15 { background-color: rgba(139,92,246,0.15) !important; }
        html[data-theme="light"] .ra-scope .border-\\[\\#EF9F27\\] { border-color: #8B5CF6 !important; }
        html[data-theme="light"] .ra-scope .border-\\[\\#EF9F27\\]\\/20 { border-color: rgba(139,92,246,0.20) !important; }
        html[data-theme="light"] .ra-scope .border-\\[\\#EF9F27\\]\\/40 { border-color: rgba(139,92,246,0.40) !important; }

        /* Hover & focus accents */
        html[data-theme="light"] .ra-scope .hover\\:text-\\[\\#EF9F27\\]:hover { color: #7C3AED !important; }
        html[data-theme="light"] .ra-scope .hover\\:bg-\\[\\#EF9F27\\]\\/5:hover { background-color: rgba(139,92,246,0.05) !important; }
        html[data-theme="light"] .ra-scope .hover\\:bg-\\[\\#EF9F27\\]\\/10:hover { background-color: rgba(139,92,246,0.10) !important; }
        html[data-theme="light"] .ra-scope .hover\\:border-\\[\\#EF9F27\\]:hover { border-color: #8B5CF6 !important; }
        html[data-theme="light"] .ra-scope .hover\\:text-\\[\\#BA7517\\]:hover { color: #6D28D9 !important; }
        html[data-theme="light"] .ra-scope .focus\\:border-\\[\\#EF9F27\\]:focus { border-color: #8B5CF6 !important; }
        html[data-theme="light"] .ra-scope .focus\\:ring-\\[\\#EF9F27\\]:focus { --tw-ring-color: #8B5CF6 !important; }
        html[data-theme="light"] .ra-scope input:focus,
        html[data-theme="light"] .ra-scope select:focus,
        html[data-theme="light"] .ra-scope textarea:focus {
          border-color: #8B5CF6 !important;
          box-shadow: 0 0 0 3px rgba(139,92,246,0.15) !important;
        }

        /* PrimaButton primary di light mode — solid gradient ungu→pink (mirror BLUD btn-primary) */
        html[data-theme="light"] .ra-scope .btn-prima[data-variant="primary"] {
          background: linear-gradient(135deg, #8B5CF6, #EC4899) !important;
          color: #FFFFFF !important;
          border-left: 3px solid transparent !important;
          border: none !important;
        }
        html[data-theme="light"] .ra-scope .btn-prima[data-variant="primary"]:hover:not(:disabled) {
          filter: brightness(1.05);
          box-shadow: 0 4px 12px rgba(139,92,246,0.35) !important;
        }
        html[data-theme="light"] .ra-scope .btn-prima[data-variant="purple"] {
          background: linear-gradient(135deg, #7C3AED, #DB2777) !important;
          color: #FFFFFF !important;
          border-left: 3px solid transparent !important;
          border: none !important;
        }
        html[data-theme="light"] .ra-scope .btn-prima[data-variant="purple"]:hover:not(:disabled) {
          filter: brightness(1.05);
          box-shadow: 0 4px 12px rgba(124,58,237,0.35) !important;
        }

        /* Anggaran chip (MainDashboard) — amber di dark, ungu/pink (tema light) di light */
        .ra-scope .ra-anggaran-chip {
          border: 2px solid #EF9F27; border-radius: 4px;
          box-shadow: 3px 3px 0 rgba(239,159,39,.40);
          background: rgba(239,159,39,.12); padding: 5px 12px;
        }
        html[data-theme="light"] .ra-scope .ra-anggaran-chip {
          border-color: #8B5CF6;
          box-shadow: 3px 3px 0 rgba(139,92,246,.30);
          background: rgba(139,92,246,.10);
        }
        html[data-theme="light"] .ra-scope .ra-anggaran-label { color: #7C3AED !important; }
        html[data-theme="light"] .ra-scope .ra-anggaran-val { color: #6D28D9 !important; }
        html[data-theme="light"] .ra-scope .ra-anggaran-catatan { color: #7C3AED !important; }

        /* User chip avatar gradient (header) → ungu/pink */
        html[data-theme="light"] .ra-scope header [style*="EF9F27"][style*="BA7517"],
        html[data-theme="light"] .ra-scope header div[style*="linear-gradient(135deg, #EF9F27, #BA7517)"] {
          background: linear-gradient(135deg, #8B5CF6, #EC4899) !important;
        }

        /* Periode RKPD year picker — green keep, OK */

        /* PDF/Excel/Reset pill quick actions — keep semantic (red/green/amber-warning) */
        /* PDF icon merah, Excel hijau — biarkan. Reset Realisasi pakai amber=warning, biarkan untuk semantic */

        /* SoftSelect full-width override untuk cascading dropdown cell (grid layout).
           DESIGN-SYSTEM rule: native <select> di dark theme WAJIB pakai SoftSelect.
           Default .soft-select = inline-block + minWidth 160px. Override jadi block full-width. */
        .ra-scope .ra-cascade-cell .soft-select { display: block; width: 100%; min-width: 0 !important; }
        .ra-scope .ra-cascade-cell .soft-select-trigger { width: 100%; }
        .ra-scope .pj-table .soft-select { display: block; width: 100%; min-width: 0 !important; }
        .ra-scope .pj-table .soft-select-trigger { width: 100%; }
      `}</style>

      {/* Sidebar */}
      <Sidebar
        currentMenu={level}
        viewMode={mode}
        onSelectMenu={handleSelectMenu}
        onSelectDataEntry={handleSelectDataEntry}
        onSelectTautanInduk={() => { void handleSelectTautanInduk(); }}
        onSelectMasterPj={() => { void handleSelectMasterPj(); }}
        onSelectCetak={() => { void handleSelectCetak(); }}
        onSelectRab={handleSelectRab}
        bukaDataEntry={bukaMenu('data-entry')}
        bolehMasterPj={ubahMenu('data-entry')}
        bukaCetak={bukaMenu('cetak')}
        bukaRab={bukaMenu('rab')}
        isOpen={isSidebarOpen}
        onToggle={() => setIsSidebarOpen(!isSidebarOpen)}
        collapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
      />

      {/* Main workspace */}
      <div className="relative flex flex-1 flex-col overflow-hidden min-w-0">
        <Header
          onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
          selectedYear={tahun}
          onYearChange={handleYearChange}
          username={username}
          role={role}
          initials={initials}
          themePreference={themePreference}
          onLogout={() => { void handleLogout(); }}
          notify={notify}
          onDataChanged={() => { void reloadRows(tahun, level); }}
        />

        {/* Centered quick actions pill — Posisi sama dengan source's "Reporting + Reset Data".
            Source: 1 tombol Reporting → diganti 2 tombol (PDF + Excel).
            Source: tombol Reset Data → diganti Reset Realisasi (per indikator aktif, kode 4-digit). */}
        {mode === 'dashboard' && (
          <div className="flex justify-center w-full pt-1.5 pb-0.5 px-4 bg-[#EEF2F6] shrink-0">
            <div className="prima-glowbar">
              <span className="prima-glowbar-clip" aria-hidden="true">
                <span className="prima-glowbar-glow" />
              </span>
              <div className="prima-glowbar-row">
                <DownloadButton
                  variant="pdf"
                  label="PDF"
                  onClick={handleExportPdf}
                  disabled={!activeRow}
                  data-tooltip="Unduh PDF indikator yang dipilih"
                  data-tooltip-pos="below"
                />

                <div className="prima-glowbar-sep" />

                <DownloadButton
                  variant="excel"
                  label="Excel"
                  onClick={handleExportXlsx}
                  disabled={!activeRow}
                  data-tooltip="Unduh Excel indikator yang dipilih"
                  data-tooltip-pos="below"
                />

                {isAdminTools && ubahMenu('realisasi') && (
                  <>
                    <div className="prima-glowbar-sep" />

                    <button
                      onClick={handleResetRealisasi}
                      disabled={!activeRow}
                      className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-gray-500 hover:bg-[#F5F7FA] hover:text-[#BA7517] disabled:opacity-40 disabled:cursor-not-allowed transition-all"
                      data-tooltip="Reset realisasi indikator aktif (TW I-IV → 0)"
                      data-tooltip-pos="below"
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-[#EF9F27]" />
                      <span>Reset Realisasi</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Notification */}
        {notif && (
          <div className="fixed top-20 right-6 z-40 max-w-sm">
            <div className={`flex items-start gap-3 rounded-2xl p-4 shadow-xl border ${
              notif.type === 'success' ? 'bg-slate-900 border-[#1D9E75]/30 text-white'
              : notif.type === 'warning' ? 'bg-[#BA7517] border-[#EF9F27]/40 text-amber-50'
              : notif.type === 'error' ? 'bg-[#E24B4A] border-[#E24B4A]/40 text-white'
              : 'bg-slate-900 border-[#378ADD]/30 text-sky-50'
            }`}>
              {notif.type === 'success' && <CheckCircle className="h-5 w-5 text-[#1D9E75] shrink-0" />}
              {notif.type === 'warning' && <RotateCcw className="h-5 w-5 text-amber-200 shrink-0" />}
              {notif.type === 'error'   && <AlertTriangle className="h-5 w-5 text-white shrink-0" />}
              {notif.type === 'info'    && <Sparkles className="h-5 w-5 text-[#378ADD] shrink-0" />}
              <div className="flex-1 text-xs font-semibold leading-relaxed">{notif.message}</div>
              <button onClick={() => setNotif(null)} className="text-gray-300 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* P5 — `shrink-0` WAJIB: kolom ini `flex flex-col overflow-hidden`, jadi tanpa
            itu spanduk ikut diperas sampai kalimatnya terpotong saat tabel panjang. */}
        {beku.beku && <div className="shrink-0 px-4 pt-2"><SpandukBeku {...beku}/></div>}

        {/* Content */}
        {mode === 'cetak' ? (
          <CetakPanel tahun={tahun} notify={notify} />
        ) : mode === 'rab' ? (
          <KunciMenu boleh={ubahMenu('rab')} sebab={sebabLihat('rab')}>
            <RabPanel key={tahun} tahun={tahun} bolehUbah={ubahMenu('rab')} notify={notify} namaSaya={username}
              izinFinal={!bukaMenu('rab-final') ? 'tutup' : ubahMenu('rab-final') ? 'ubah' : 'lihat'}
              bolehBukaFinal={isAdminTools && ubahMenu('rab-final')} />
          </KunciMenu>
        ) : mode === 'tautan-induk' ? (
          <KunciMenu boleh={ubahMenu('data-entry')} sebab={sebabLihat('data-entry')}>
            <TautanIndukPanel tahun={tahun} bolehUbah={ubahMenu('data-entry')} notify={notify}
              onSaved={() => { void reloadRows(tahun, level); }} />
          </KunciMenu>
        ) : mode === 'master-pj' ? (
          <KunciMenu boleh={ubahMenu('data-entry')} sebab={sebabLihat('data-entry')}>
            <MasterPjPanel bolehUbah={ubahMenu('data-entry')} notify={notify} />
          </KunciMenu>
        ) : mode === 'data-entry' ? (
          <KunciMenu boleh={ubahMenu('data-entry')} sebab={sebabLihat('data-entry')}>
          <DataEntryForm
            level={level}
            rows={rows}
            selectedYear={tahun}
            onReload={() => reloadRows(tahun, level)}
            notify={notify}
            fokusEditId={fokusEditId}
          />
          </KunciMenu>
        ) : level === 'sub-kegiatan' && subView === 'pilih' ? (
          <PilihTampilanSub
            tahun={tahun}
            jumlahIndikator={rows.filter(r => r.level === 'sub-kegiatan').length}
            onPilih={setSubView}
          />
        ) : level === 'sub-kegiatan' && subView === 'matriks' ? (
          <>
            <BarisKembali label="Matriks Semua Indikator" onKembali={() => setSubView('pilih')} />
            <KunciMenu boleh={ubahMenu('realisasi')} sebab={sebabLihat('realisasi')}>
            <MatrixBulananModal
              variant="halaman"
              isOpen
              tahun={tahun}
              rows={rows.filter(r => r.level === 'sub-kegiatan')}
              onClose={() => setSubView('pilih')}
              onSaved={async () => { await reloadRows(tahun, level); }}
              notify={notify}
            />
            </KunciMenu>
          </>
        ) : (
          <>
            {level === 'sub-kegiatan' && (
              <BarisKembali label="Detail Indikator" onKembali={() => setSubView('pilih')} />
            )}
          <KunciMenu boleh={ubahMenu('realisasi')} sebab={sebabLihat('realisasi')}>
          <MainDashboard
            level={level}
            rows={rows}
            selectedYear={tahun}
            selectedSasaran={selectedSasaran}
            selectedProgram={selectedProgram}
            selectedKegiatan={selectedKegiatan}
            selectedSubKegiatan={selectedSubKegiatan}
            selectedIndicator={selectedIndicator}
            setSelectedSasaran={setSelectedSasaran}
            setSelectedProgram={setSelectedProgram}
            setSelectedKegiatan={setSelectedKegiatan}
            setSelectedSubKegiatan={setSelectedSubKegiatan}
            setSelectedIndicator={setSelectedIndicator}
            onOpenQuarterModal={(q) => setActiveQuarter(q.id)}
            onUbahDiDataEntry={bukaMenu('data-entry') ? handleUbahDiDataEntry : null}
            onOpenDetailModal={() => setIsDetailOpen(true)}
            onSaveBulanRealisasi={handleSaveBulanRealisasi}
            anggaran={activeAnggaran}
            anggaranBelumTertaut={anggaranBelumTertaut}
            /* Matriks tidak lagi dibuka dari sini — ia tampilan sederajat di
               halaman pemilih, bukan jendela yang menumpang layar ini. */
          />
          </KunciMenu>
          </>
        )}

        {/* Footer */}
        <footer className="bg-white border-t border-slate-200 px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs text-slate-500 shrink-0">
          <div>
            <strong>{tahun} © PRIMA</strong>, RSJD Dr. Amino Gondohutomo
          </div>
          <div className="flex items-center gap-1">
            <span>Modul Renaksi & Kinerja</span>
            <span className="text-slate-300">•</span>
            <span className="font-semibold text-[#EF9F27]">PRIMA v1.0</span>
          </div>
        </footer>
      </div>

      {/* Modals */}
      <KunciMenu boleh={ubahMenu('realisasi')} sebab={sebabLihat('realisasi')}>
      <QuarterModal
        row={activeRow}
        quarterId={activeQuarter}
        onClose={() => setActiveQuarter(null)}
        onSaved={async () => { setActiveQuarter(null); await reloadRows(tahun, level); }}
        notify={notify}
      />
      </KunciMenu>

      <DetailModal
        row={activeRow}
        isOpen={isDetailOpen}
        onClose={() => setIsDetailOpen(false)}
        anggaran={activeAnggaran}
      />

      <ResetRealisasiModal
        row={activeRow}
        isOpen={isResetOpen}
        onClose={() => setIsResetOpen(false)}
        onConfirmed={async () => { setIsResetOpen(false); await reloadRows(tahun, level); }}
        notify={notify}
      />

      {/* Matriks tidak lagi dipasang sebagai modal di sini — ia dirender sebagai
          tampilan halaman di percabangan konten (variant="halaman"). */}
    </div>
    </PenandaProvider>
    </IzinRenaksiProvider>
  );
}
