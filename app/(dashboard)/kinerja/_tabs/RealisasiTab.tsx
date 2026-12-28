'use client';
// ─── PRIMA E-Anggaran — Realisasi Tab ──────────────────────────────────────────
// O2: extract dari kinerja-client.tsx renderRealisasiPanel + 5 handler.
// State realisasi (sumber, bulan, rows) TIDAK lokal — di-share dengan CetakTab
// (rekap mode konsumsi realisasiAllRows). Tetap di shell, di-pass via props.

import { Fragment, useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { toast } from 'sonner';
import { fetchJson } from '@/lib/shared/api';
import { fmtNumDisplay as fmtNum } from '@/lib/shared/utils';
import { tulisPersen } from '@/lib/shared/desimal';
import { InputNominal } from '@/components/ui/input-nominal';
import type { SumberSSK, RealRow, SskRow, RealInputField, KelompokRekeningRow } from '../_types';
import { kelompokkanRekening } from '@/lib/kinerja/angka-rekening';
import { hitungJumlahBulan } from '@/lib/kinerja/cetak-detail';
import { MONTH_SHORT, MONTH_LABELS, recalcAllRealisasi } from '../_utils';
import { useSumberKinerja } from '../_components/SumberContext';
import { exportRealisasiExcel, exportRealisasiPdf } from '../_exports';
import { versiCetak } from '@/lib/kinerja/versi';
import { TableSkeleton } from '@/components/ui/table-skeleton';
import PrimaButton from '@/components/ui/PrimaButton';
import PillTab, { PillTabGroup } from '@/components/kinerja/PillTab';
import DownloadButton from '@/components/ui/DownloadButton';
import TombolKolom, { useKolomTabel } from '@/components/kinerja/KolomTabel';
import type { KolomTabel } from '@/lib/kinerja/kolom-tabel';
import Tip from '@/components/ui/Tip';
import DeleteButton from '@/components/ui/DeleteButton';
import DeleteIcon from '@/components/ui/DeleteIcon';
import { alasanTakBisaHapus, itemTakTerpakai, buangItemRealisasi } from '@/lib/kinerja/hapus-realisasi';
import { Wand2, Save, Upload, Equal, History, BarChart3, Lock, LockOpen, Coins, LineChart, ChevronDown } from 'lucide-react';
import { confirmDialog, pilihDialog } from '@/components/ui/ConfirmDialog';
import { laporanYatim } from '@/lib/kinerja/rekap';
import { hidrasiDariSsk, hidrasiUlang, petaHidrasi } from '@/lib/kinerja/hidrasi-ssk';
import { bisaSamakan, ringkasSamakan, samakanSatu, samakanSebulan } from '@/lib/kinerja/samakan-target';
import { konfirmasiPenurunan, type JawabanPagar } from '@/lib/kinerja/konfirmasi-simpan';
import { labelSumber } from '@/lib/kinerja/sumber';
import {
  gabungBentrok, terapkanPilihanBentrok, kalimatRingkasan, kalimatBelumTersimpan, NAMA_BULAN,
  type HasilBanding, type RingkasBulan, type PelanggaranTertutup,
} from '@/lib/kinerja/banding-realisasi';
import { alasanTolakTutup, alasanTolakBuka, type BulanTertutup } from '@/lib/kinerja/tutup-bulan';
import { kalimatVersiFinal, type VersiFinal } from '@/lib/kinerja/foto-realisasi';
import ImportRealisasiModal from '@/components/kinerja/ImportRealisasiModal';
import RiwayatSimpanModal from '@/components/kinerja/RiwayatSimpanModal';
import VersiPickerKinerja, { type VersiValue } from '@/components/kinerja/VersiPickerKinerja';
import { useDaftarVersiSsk } from '@/components/kinerja/useDaftarVersiSsk';
import { useLampir, type LampirRealisasiData } from '@/lib/sentinel/lampir-store';
import { uiTheme } from '@/lib/theme';

/** 'YYYY-MM-DD HH:MM:SS' → '12 Okt 2026 10:42'. */
function fmtStempel(s: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/.exec(s);
  return m ? `${Number(m[3])} ${MONTH_SHORT[Number(m[2]) - 1]} ${m[1]} ${m[4]}:${m[5]}` : s;
}

const KOLOM_REALISASI_MANUAL: KolomTabel[] = [
  { id: 'no', label: 'No', wajib: true },
  { id: 'keterangan', label: 'Keterangan', wajib: true },
  { id: 'pagu', label: 'Pagu' },
  { id: 'target_fisik', label: 'Target Fisik' },
  { id: 'real_fisik', label: 'Real Fisik' },
  { id: 'real_keu', label: 'Real Keuangan' },
];

const KOLOM_REALISASI_AUTO: KolomTabel[] = [
  { id: 'pct_fisik', label: '% Fisik' },
  { id: 'akum_tgt_fisik', label: 'Akum Tgt Fisik' },
  { id: 'akum_real_fisik', label: 'Akum Real Fisik' },
  { id: 'akum_pct_fisik', label: 'Akum % Fisik' },
  { id: 'pct_keu', label: '% Real Keu' },
  { id: 'akum_keu', label: 'Akum Keu' },
  { id: 'akum_pct_keu', label: 'Akum % Keu' },
  { id: 'dev_fisik', label: 'Dev Fisik %' },
  { id: 'dev_keu', label: 'Dev Keuangan %' },
];

const KOLOM_REALISASI: KolomTabel[] = [
  ...KOLOM_REALISASI_MANUAL,
  ...KOLOM_REALISASI_AUTO,
  { id: 'aksi', label: 'Aksi', wajib: true },
];

interface Props {
  userId: number;
  realisasiSumber: SumberSSK;
  setRealisasiSumber: (s: SumberSSK) => void;
  realisasiBulan: number;
  setRealisasiBulan: (n: number) => void;
  realisasiRows: RealRow[];
  setRealisasiRows: React.Dispatch<React.SetStateAction<RealRow[]>>;
  sskRows: SskRow[];   // untuk initRealisasiFromSSK
  tahun: string;
  canEdit: boolean;
  /** Menu Tutup Bulan (izin sendiri, Pusat Kendali §13.2) — bawaannya sama dengan Realisasi. */
  bolehTutup: boolean;
  loadingData: boolean;
  saving: boolean;
  setSaving: React.Dispatch<React.SetStateAction<boolean>>;
  isLight?: boolean;
  // Refactor Versi (Checkpoint C):
  sskVersi: VersiValue;
  /** Ganti versi acuan — lewat penjaga belum-tersimpan shell, karena memuat ulang layar. */
  pilihVersi: (v: VersiValue) => void;
  realVersion: number;       // V3-6 optimistic lock baseline
  setRealVersion: React.Dispatch<React.SetStateAction<number>>;
  refetchReal: () => void;
  /** Isi tersimpan terakhir — pembanding "belum tersimpan" & gabung bentrok. */
  realDasar: RealRow[];
  setRealDasar: React.Dispatch<React.SetStateAction<RealRow[]>>;
  bandingReal: HasilBanding;
  realTertutup: BulanTertutup[];
  setRealTertutup: React.Dispatch<React.SetStateAction<BulanTertutup[]>>;
  /** Acuan sudah final: angkanya foto saat Perubahan dibuat, 12 bulannya tertutup. */
  versiFinal: VersiFinal | null;
  ambilRealisasi: (sumber: SumberSSK) => Promise<
    { ok: true; rows: RealRow[]; version: number; tertutup: BulanTertutup[] } | { ok: false; message?: string }>;
  // IK-4 #5: dipicu Rima lewat /kinerja?import=realisasi → buka modal Import sekali.
  autoOpenImport?: boolean;
  onImportConsumed?: () => void;
}

export default function RealisasiTab({
  userId,
  realisasiSumber, setRealisasiSumber, realisasiBulan, setRealisasiBulan,
  realisasiRows, setRealisasiRows, sskRows, tahun, canEdit, bolehTutup, loadingData, saving, setSaving,
  isLight = false, sskVersi, pilihVersi, realVersion, setRealVersion, refetchReal,
  realDasar, setRealDasar, bandingReal, realTertutup, setRealTertutup, versiFinal, ambilRealisasi,
  autoOpenImport = false, onImportConsumed,
}: Props) {
  const { aktif, tema } = useSumberKinerja();
  const kontrolKolom = useKolomTabel('realisasi', userId, KOLOM_REALISASI);
  // ─── Tutup Bulan & belum tersimpan (docs/konsep/kinerja/CONCEPT-kinerja-simpan-realisasi.md) ──
  const tertutupSet = useMemo(() => new Set(realTertutup.map(b => b.bulan)), [realTertutup]);
  const bulanBelum  = useMemo(() => new Set(bandingReal.perBulan.map(x => x.bulan)), [bandingReal]);
  const bulanIniTertutup = tertutupSet.has(realisasiBulan);
  const infoTutupIni = realTertutup.find(b => b.bulan === realisasiBulan) ?? null;
  const namaBulanIni = MONTH_LABELS[realisasiBulan - 1];
  const alasanTutup = alasanTolakTutup([...tertutupSet], realisasiBulan)
    ?? (bulanBelum.has(realisasiBulan) ? `Simpan dulu ketikan ${namaBulanIni} — yang dikunci angka yang TERSIMPAN.` : null);
  const alasanBuka = alasanTolakBuka([...tertutupSet], realisasiBulan);
  // Bulan tertutup hanya-baca di layar juga — pagarnya tetap di server (L82).
  const bisaSunting = canEdit && !bulanIniTertutup;
  // Refactor Versi: list versi yang ada (untuk pill chip) — pemuat yang sama dengan Cetak.
  const { items: versiItems, loading: versiLoading } = useDaftarVersiSsk(tahun, realisasiSumber);
  const [showImport,   setShowImport]   = useState(false);
  const [showRiwayat,  setShowRiwayat]  = useState(false);
  // §23 Lampirkan: hasil parse dari chat Rima (RAM store) → preload modal tanpa unggah ulang.
  const lampir = useLampir();
  const [preload, setPreload] = useState<{ data: LampirRealisasiData; name: string } | null>(null);
  const [kelompokRek, setKelompokRek] = useState<KelompokRekeningRow[]>([]);
  const [grupTerbuka, setGrupTerbuka] = useState(() => new Set<string>());
  const toggleGrup = useCallback((kunci: string) => {
    setGrupTerbuka(p => {
      const n = new Set(p);
      if (n.has(kunci)) n.delete(kunci); else n.add(kunci);
      return n;
    });
  }, []);
  const muatKelompokRek = useCallback(async () => {
    try {
      const d = await fetchJson<unknown>(`/api/kinerja/kelompok-rekening?tahun=${tahun}&sumber=${realisasiSumber}`);
      if (d.ok) setKelompokRek(((d as unknown as { rows?: KelompokRekeningRow[] }).rows) ?? []);
    } catch { /* judul kelompok opsional — tabel realisasi tetap jalan */ }
  }, [tahun, realisasiSumber]);
  useEffect(() => { queueMicrotask(() => void muatKelompokRek()); }, [muatKelompokRek]);

  /**
   * Snapshot yang jadi asal isi layar — ikut body Simpan, berhenti di detail
   * audit. WAJIB dilepas di SETIAP jalur lain yang mengganti isi tabel, dan
   * sesudah Simpan berhasil: kalau tertinggal, simpan berikutnya mengaku
   * pulihan padahal bukan.
   */
  const asalPulihkanRef = useRef<{ id: number; disimpan_pada: string } | null>(null);

  // IK-4: terapkan hasil Import (sumber yang sedang dibuka) ke DRAFT realisasi —
  // isi real_keuangan baris SSK pada bulan yang sesuai, lalu recalc turunan.
  // TIDAK menyimpan: user klik "Simpan Semua" (Model A′).
  // Memulangkan jumlah baris yang BENAR-BENAR diisi — modal memakainya untuk
  // toast-nya; menghitung sendiri dari isi berkas berbunyi "4 baris diisi"
  // padahal 2 di antaranya dilewati karena bulannya tertutup.
  function applyImport(semua: { ssk_canonical_id: string; bulan_ke: number; realisasi: number; real_fisik?: number }[]): number {
    asalPulihkanRef.current = null;
    // Bulan tertutup dilewati DI SINI juga, bukan cuma ditolak server saat Simpan:
    // ditolak belakangan berarti seluruh simpanan gagal karena satu bulan yang
    // memang tidak boleh berubah.
    const items = semua.filter(it => !tertutupSet.has(it.bulan_ke));
    const dilewati = semua.length - items.length;
    if (dilewati > 0) {
      const bulan = [...new Set(semua.filter(it => tertutupSet.has(it.bulan_ke)).map(it => it.bulan_ke))]
        .sort((a, b) => a - b).map(b => MONTH_LABELS[b - 1]);
      if (items.length === 0) {
        toast.error(`Semua ${dilewati} baris berada di bulan yang sudah ditutup (${bulan.join(', ')}) — tidak ada yang diisi.`, { duration: 8000 });
        return 0;
      }
      toast.info(`${dilewati} baris di bulan yang sudah ditutup (${bulan.join(', ')}) dilewati.`, { duration: 8000 });
    }
    // Hanya yang punya baris di layar yang terisi — bulan yang belum di-Init tidak punya
    // baris, dan menghitungnya ikut "diisi" mengulang cacat toast di atas.
    const cocok = items.filter(it => realisasiRows.some(r => r.ssk_canonical_id === it.ssk_canonical_id && r.bulan === it.bulan_ke));
    const tanpaBaris = items.length - cocok.length;
    if (cocok.length === 0) {
      toast.error(`Tidak ada baris di layar untuk ${items.length} baris berkas ini — jalankan Init untuk bulannya dulu, lalu impor lagi.`, { duration: 8000 });
      return 0;
    }
    if (tanpaBaris > 0) toast.info(`${tanpaBaris} baris berkas tidak punya baris di layar (bulannya belum di-Init) — dilewati.`, { duration: 8000 });
    setRealisasiRows(p => recalcAllRealisasi(p.map(r => {
      const hit = cocok.find(it => it.ssk_canonical_id === r.ssk_canonical_id && it.bulan_ke === r.bulan);
      if (!hit) return r;
      // `real_fisik` hanya ikut pada berkas bentuk 'laporan'. Untuk laporan belanja
      // ia undefined, dan sel yang sudah diisi tangan sengaja tidak disentuh.
      return hit.real_fisik === undefined
        ? { ...r, real_keuangan: hit.realisasi }
        : { ...r, real_keuangan: hit.realisasi, real_fisik: hit.real_fisik };
    })));
    return cocok.length;
  }

  // IK-4 #5: buka modal Import sekali saat datang via ?import=realisasi. Bila ada
  // lampiran dari chat Rima (§23), konsumsi (take) → modal langsung terisi previewnya.
  useEffect(() => {
    if (!autoOpenImport) return;
    if (canEdit) {
      // queueMicrotask: hindari setState sync di effect body (react-hooks/set-state-in-effect)
      queueMicrotask(() => {
        const st = lampir.take();
        if (st?.kind === 'realisasi') setPreload({ data: st.data, name: st.fileName });
        setShowImport(true);
      });
    }
    onImportConsumed?.();
  }, [autoOpenImport, canEdit, onImportConsumed, lampir]);
  // Versi locked → realisasi yang mengacu ke versi itu jadi read-only (snapshot historis).
  // Input realisasi baru hanya boleh saat acuan = versi aktif terbaru (yg belum locked).
  const activeVersiItem = versiItems.find(i => i.versi_tipe === sskVersi.tipe && i.versi_seq === sskVersi.seq);
  const versiLocked     = !!activeVersiItem?.locked_at;
  const versiLabel      = sskVersi.tipe === 'MURNI' ? 'MURNI' : `PERUBAHAN-${sskVersi.seq}`;
  // Surface/teks dari lib/theme; aksen ungu/pink Kinerja tetap lokal.
  const t = uiTheme(isLight);
  const cSurface     = t.card;
  const cSurfaceForm = isLight ? 'rgba(139,92,246,.06)' : 'rgba(4,44,83,.8)';
  const cBorder      = isLight ? 'rgba(139,92,246,.18)' : '#0C447C';
  const cTextPrimary = t.text;
  const cTextSub     = t.textSub;
  const cTextSubAlt  = t.textSubAlt;
  const cInputBorder = isLight ? 'rgba(139,92,246,.25)' : '#0C447C';
  const cTableHeadBg = isLight ? 'linear-gradient(135deg,rgba(139,92,246,.14),rgba(236,72,153,.10))' : 'rgba(4,44,83,.9)';
  const cRowEven     = t.rowEven;
  const cRowOdd      = t.rowOdd;
  const cBoxShadow   = t.shadow;
  const cBorderHair  = isLight ? '1px solid rgba(139,92,246,.06)' : '1px solid rgba(51,65,85,.06)';
  const cAutoBg      = isLight ? 'rgba(139,92,246,.05)' : 'rgba(12,68,124,.2)';
  const theme = tema(realisasiSumber);
  const cTableSubBg = isLight ? 'rgba(139,92,246,.06)' : 'rgba(12,68,124,.5)';

  // ─── Handlers ────────────────────────────────────────────────────────────
  function updateRealInput(idx: number, field: RealInputField, val: string | number) {
    setRealisasiRows(p => recalcAllRealisasi(p.map((r,i) => i === idx ? { ...r, [field]: val } : r)));
  }

  // ─── Samakan realisasi fisik dengan target bulan ini ──────────────────────
  // Aturannya di lib/kinerja/samakan-target.ts (PURE, diuji perilakunya).
  // Di sini tinggal dialog + toast; bulan yang sedang dibuka saja, bukan
  // akumulasi — kolom akumulasi menyesuaikan sendiri lewat recalcAllRealisasi.

  function samakanBaris(idx: number) {
    setRealisasiRows(p => recalcAllRealisasi(samakanSatu(p, idx)));
  }

  async function samakanBulanIni() {
    if (bulanIniTertutup) return;
    const { kosong, sama, berbeda } = ringkasSamakan(realisasiRows, realisasiBulan);
    const namaBulan = MONTH_LABELS[realisasiBulan-1];
    const title = `Samakan dengan target ${namaBulan}`;
    const belumTersimpan = 'Belum tersimpan sampai Anda menekan Simpan Semua.';
    if (kosong === 0 && berbeda.length === 0) {
      toast.info(sama > 0
        ? `Semua ${sama} baris ${namaBulan} yang punya target sudah sama dengan targetnya.`
        : `Tidak ada baris ${namaBulan} yang punya target untuk disalin.`);
      return;
    }

    let timpa = false;
    if (berbeda.length === 0) {
      const ok = await confirmDialog({
        title,
        message: `${kosong} baris akan diisi realisasi fisiknya sama dengan target bulan ini.`
          + (sama > 0 ? ` ${sama} baris sudah sama dengan targetnya.` : '') + ` ${belumTersimpan}`,
        variant: 'primary',
        confirmLabel: 'Isi sekarang',
      });
      if (!ok) return;
    } else {
      // Yang berbeda bisa target RKO yang sudah berubah, bisa realisasi asli yang
      // diketik — sistem tidak bisa membedakannya, jadi barisnya ditunjukkan dulu.
      const daftar = berbeda.slice(0, 5).map(r => {
        const nama = r.keterangan || r.uraian_ssk || '(tanpa nama)';
        return `• ${nama.length > 60 ? `${nama.slice(0, 57)}…` : nama}: ${fmtNum(r.real_fisik)} → ${fmtNum(r.target_rp)}`;
      }).join('\n') + (berbeda.length > 5 ? `\n• … dan ${berbeda.length - 5} baris lain` : '');
      const message = `${berbeda.length} baris ${namaBulan} sudah berisi angka yang berbeda dari targetnya `
        + `(target RKO berubah, atau realisasi asli yang memang diketik):\n${daftar}\n\n`
        + (kosong > 0 ? `${kosong} baris lain masih kosong. ` : '') + belumTersimpan;
      if (kosong > 0) {
        const pilih = await pilihDialog({
          title, message,
          variant: 'primary', confirmLabel: `Isi yang kosong saja (${kosong})`,
          altVariant: 'warning', altLabel: `Samakan semua (${kosong + berbeda.length})`,
        });
        if (!pilih) return;
        timpa = pilih === 'lain';
      } else {
        if (!(await confirmDialog({
          title, message, variant: 'warning', confirmLabel: `Timpa ${berbeda.length} baris`,
        }))) return;
        timpa = true;
      }
    }
    setRealisasiRows(p => recalcAllRealisasi(samakanSebulan(p, realisasiBulan, timpa)));
    toast.success(timpa
      ? `${kosong + berbeda.length} baris disamakan dengan target ${namaBulan}`
        + (kosong > 0 ? ` (${berbeda.length} di antaranya menimpa isi lama).` : '.')
      : `${kosong} baris diisi dari target ${namaBulan}.`);
  }

  /** Init 12 bulan dari SSK — bulan Des dibulatkan supaya total 100% tepat. */
  function initRealisasiFromSSK() {
    asalPulihkanRef.current = null;
    if (!sskRows.length) { toast.error('Data SSK kosong. Isi SSK terlebih dahulu.'); return; }
    // Saringan baris acuan (nol-kan, canonical kosong) hidup di petaHidrasi —
    // sama dengan yang dipakai server, jadi bendera `yatim` tidak berbeda
    // pendapat antara layar dan hasil muat ulang.
    const petaSsk = petaHidrasi(sskRows);
    const toAdd: RealRow[] = [];
    // Hitung berapa SSK row yang di-skip karena uraian kosong → kasih warning informatif
    const skippedNoUraian = sskRows.filter(s => !s.uraian.trim()).length;
    // Duplikat diperiksa lewat canonical_id — identitas yang SAMA dengan yang
    // dipakai recalcAllRealisasi untuk mengelompokkan. Dulu diperiksa lewat nama,
    // jadi memperbaiki uraian di SSK lalu Init ulang menambahkan 12 baris baru di
    // samping 12 baris lama yang canonical_id-nya sama → akumulasinya dobel tanpa
    // satu pun peringatan. Nama tinggal cadangan untuk baris lama tanpa canonical.
    const namaBerubah: string[] = [];
    for (let b = 1; b <= 12; b++) {
      for (const s of sskRows) {
        if (!s.uraian.trim()) continue;
        const cid = s.canonical_id || '';
        const exists = cid
          ? realisasiRows.some(r => r.bulan === b && r.ssk_canonical_id === cid)
          : realisasiRows.some(r => r.bulan === b && r.keterangan === s.uraian && r.uraian_ssk === s.uraian_ssk);
        if (exists && cid && b === 1) {
          const lama = realisasiRows.find(r => r.bulan === b && r.ssk_canonical_id === cid);
          if (lama && lama.keterangan !== s.uraian) namaBerubah.push(s.uraian);
        }
        if (!exists) {
          toAdd.push({
            bulan: b,
            // Refactor Versi: link ke SSK canonical_id supaya hydrate work
            ssk_canonical_id: s.canonical_id || '',
            ssk_versi_tipe:   sskVersi.tipe,
            ssk_versi_seq:    sskVersi.seq,
            keterangan:   s.uraian,
            program:      s.program      || '',
            kegiatan:     s.kegiatan     || '',
            subkegiatan:  s.subkegiatan  || '',
            uraian_ssk:   s.uraian_ssk   || '',
            // pagu_awal / target_rp / target_fisik / yatim — rumus yang SAMA dengan
            // server saat hydrate reload (lib/kinerja/hidrasi-ssk.ts), jadi
            // angkanya tidak bergeser sebelum vs sesudah simpan.
            ...hidrasiDariSsk(petaSsk.get(cid), b),
            real_fisik: 0, pct_fisik: 0,
            akum_target_fisik: 0, akum_target_rp: 0, akum_real_fisik: 0, akum_pct_fisik: 0,
            real_keuangan: 0, pct_keuangan: 0, akum_keuangan: 0, akum_pct_keuangan: 0,
            deviasi_fisik: 0, deviasi_keuangan: 0,
          });
        }
      }
    }
    if (toAdd.length === 0) {
      if (skippedNoUraian > 0) {
        toast.error(`${skippedNoUraian} baris SSK belum punya uraian/rekening belanja — isi dulu di SSK ${sskVersi.tipe === 'MURNI' ? 'MURNI' : `PERUBAHAN-${sskVersi.seq}`} baru klik Init ulang.`, { duration: 6000 });
      } else {
        toast.info('Semua data SSK sudah ada di realisasi');
      }
      return;
    }
    setRealisasiRows(p => recalcAllRealisasi([...p, ...toAdd]));
    const itemCount = sskRows.length - skippedNoUraian;
    const msg = `${toAdd.length} baris ditambahkan dari SSK (12 bulan × ${itemCount} item)`;
    toast.success(skippedNoUraian > 0 ? `${msg}. ${skippedNoUraian} item di-skip (uraian kosong).` : msg);
    if (namaBerubah.length > 0) {
      toast.info(
        `${namaBerubah.length} rekening namanya berbeda dengan yang tersimpan di realisasi — barisnya TIDAK digandakan, ` +
        `tapi nama lama masih terpakai: ${namaBerubah.slice(0, 3).join(' · ')}`,
        { duration: 8000 },
      );
    }
  }

  /**
   * Muat snapshot ke layar. TIDAK menulis apa pun — Simpan tetap tombol biasa.
   *
   * Kolom turunan di snapshot (`pagu_awal`, `target_rp`, `yatim`, `akum_*`)
   * dihitung terhadap SSK versi SAAT ITU; kalau sejak itu ada Perubahan, angkanya
   * sudah tidak berlaku. `recalcAllRealisasi` TIDAK menutup itu — ia MEMBACA
   * `pagu_awal` & `target_rp` lalu menghitung persen dan akumulasi dari situ,
   * jadi hidrasi harus jalan lebih dulu (A4).
   *
   * Yang dipertahankan dari foto cuma yang diketik manusia: `real_fisik`,
   * `real_keuangan`, dan jangkarnya `ssk_canonical_id` (L88).
   */
  function pulihkanRealisasi(isi: unknown[], version: number | null, item: { id: number; disimpan_pada: string }) {
    // Dibatalkan, bukan diteruskan dengan 0: angka gembok yang salah membuat
    // Simpan berikutnya ditolak "diubah orang lain" — konflik yang tidak pernah
    // terjadi, dengan sebab yang menyesatkan.
    if (typeof version !== 'number') {
      toast.error('Angka kunci versi tidak terbaca, jadi pemulihan dibatalkan. Coba lagi sebentar lagi.');
      return;
    }
    const pulih = hidrasiUlang(isi as RealRow[], sskRows, sskVersi);
    // Bulan yang sudah ditutup TIDAK ikut dipulihkan — angkanya dikunci, dan memuatnya
    // hanya membuat Simpan berikutnya ditolak seluruhnya.
    const isiBaru = tertutupSet.size === 0 ? pulih : [
      ...realisasiRows.filter(r => tertutupSet.has(r.bulan)),
      ...pulih.filter(r => !tertutupSet.has(r.bulan)),
    ].sort((a, b) => a.bulan - b.bulan);
    setRealisasiRows(recalcAllRealisasi(isiBaru));
    setRealVersion(version);
    asalPulihkanRef.current = { id: item.id, disimpan_pada: item.disimpan_pada };
    const lewat = tertutupSet.size > 0
      ? ` Bulan yang sudah ditutup (${[...tertutupSet].sort((a, b) => a - b).map(b => MONTH_LABELS[b - 1]).join(', ')}) tidak ikut dipulihkan.`
      : '';
    toast.success(`${isi.length} baris dimuat ke layar — belum tersimpan, periksa lalu tekan Simpan.${lewat}`, { duration: lewat ? 9000 : 4000 });
  }

  /**
   * 409 VERSION_CONFLICT: orang lain menyimpan sumber yang sama sementara layar ini
   * diketik. Dulu layar langsung dimuat ulang dan ketikannya terbuang. Kini ketikan
   * (layar vs dasar) dipasang di atas isi terbaru; sel yang diubah dua orang dengan
   * angka berbeda ditanyakan. Tetap BERHENTI DI FORM — tidak menyimpan otomatis (L78);
   * angka kuncinya dari muatan terbaru, bukan yang lama (L77).
   */
  async function gabungSesudahBentrok(d409: { oleh?: string | null; pada?: string | null }) {
    const h = await ambilRealisasi(realisasiSumber);
    if (!h.ok) {
      toast.error('Data realisasi sudah diubah pengguna lain, dan isi terbarunya gagal dimuat. '
        + 'Ketikan Anda masih di layar — coba Simpan lagi sebentar lagi.', { duration: 9000 });
      return;
    }
    const g = gabungBentrok(realDasar, realisasiRows, h.rows, new Set(h.tertutup.map(x => x.bulan)));
    const siapa = d409.oleh ? `${d409.oleh}${d409.pada ? ` (${d409.pada})` : ''}` : 'Pengguna lain';
    const bagian = [`${siapa} menyimpan realisasi ${realisasiSumber} sementara Anda mengetik`
      + (g.orangLain.length > 0 ? ` — ${kalimatRingkasan(g.orangLain)}.` : '.')];
    if (g.dipasang > 0) bagian.push(`Ketikan Anda (${g.dipasang} baris) sudah dipasang di atas data terbaru dan BELUM tersimpan. Periksa, lalu tekan Simpan lagi.`);
    if (g.tidakBisa.length > 0) {
      const sebab = { hilang: 'barisnya sudah tidak ada', tertutup: 'bulannya baru saja ditutup', 'diubah-orang-lain': 'diubah orang lain' } as const;
      bagian.push(`Tidak bisa dipasang: ${g.tidakBisa.slice(0, 5).map(x => `${x.label} (${NAMA_BULAN[x.bulan - 1]}, ${sebab[x.alasan]})`).join('; ')}`
        + (g.tidakBisa.length > 5 ? `; dan ${g.tidakBisa.length - 5} lainnya.` : '.'));
    }
    let rows = g.rows;
    if (g.bentrok.length > 0) {
      const daftar = g.bentrok.slice(0, 8).map(b =>
        `• ${b.label} — ${NAMA_BULAN[b.bulan - 1]}, ${b.kolom === 'real_keuangan' ? 'real keuangan' : 'real fisik'}: `
        + `Anda ${fmtNum(b.milikSaya)} · tersimpan ${fmtNum(b.tersimpan)}`).join('\n');
      const pakaiSaya = await confirmDialog({
        title:   'Angka yang sama diubah dua orang',
        message: `${bagian.join('\n\n')}\n\n${g.bentrok.length} sel diubah Anda DAN orang lain dengan angka berbeda:\n${daftar}`
          + (g.bentrok.length > 8 ? `\n• dan ${g.bentrok.length - 8} lainnya` : ''),
        confirmLabel: 'Pakai angka saya',
        cancelLabel:  'Pakai angka tersimpan',
        variant:      'warning',
      });
      rows = terapkanPilihanBentrok(rows, g.bentrok, pakaiSaya ? 'saya' : 'tersimpan');
      // Dialognya tidak menyebut ini kalau satu-satunya ketikan justru sel yang bentrok.
      if (pakaiSaya || g.dipasang > 0) {
        toast.info(`${pakaiSaya ? 'Angka Anda dipasang' : 'Angka tersimpan dipertahankan; ketikan Anda yang lain tetap di layar'} — `
          + 'belum tersimpan, tekan Simpan lagi.', { duration: 7000 });
      }
    } else {
      toast.warning(bagian.join(' '), { duration: 12000 });
    }
    setRealisasiRows(recalcAllRealisasi(rows));
    setRealDasar(h.rows);
    setRealVersion(h.version);
    setRealTertutup(h.tertutup);
  }

  /** 409 BULAN_TERTUTUP: tawarkan membuang perubahan di bulan tertutup saja. */
  async function tanganiBulanTertutup(d: { message?: string; pelanggaran?: PelanggaranTertutup[] }) {
    const bulan = [...new Set((d.pelanggaran ?? []).map(p => p.bulan))].sort((a, b) => a - b);
    const nama = bulan.map(b => MONTH_LABELS[b - 1]).join(', ');
    const h = await ambilRealisasi(realisasiSumber);
    if (h.ok) setRealTertutup(h.tertutup);
    const buang = await confirmDialog({
      title:   'Bulan sudah ditutup',
      message: `${d.message ?? ''}\n\nBuang perubahan di ${nama} dan kembalikan ke angka tersimpan? Perubahan di bulan lain tetap di layar.`,
      confirmLabel: `Buang perubahan ${nama}`,
      cancelLabel:  'Biarkan dulu',
      variant:      'warning',
    });
    if (!buang) return;
    const kena = new Set(bulan);
    setRealisasiRows(p => recalcAllRealisasi([
      ...p.filter(r => !kena.has(r.bulan)),
      ...realDasar.filter(r => kena.has(r.bulan)),
    ].sort((a, b) => a.bulan - b.bulan)));
    toast.info(`Perubahan di ${nama} dibuang. Tekan Simpan lagi untuk bulan lainnya.`);
  }

  async function tutupAtauBuka(aksi: 'TUTUP' | 'BUKA') {
    const ok = await confirmDialog(aksi === 'TUTUP' ? {
      title:   `Tutup realisasi ${namaBulanIni}?`,
      message: `Angka realisasi ${namaBulanIni} ${realisasiSumber} ${tahun} dikunci: Simpan tidak bisa lagi mengubahnya `
        + `sampai bulan ini dibuka kembali.\n\nBulan ditutup berurutan, dan yang bisa dibuka hanya bulan tertutup terakhir.`,
      confirmLabel: `Tutup ${namaBulanIni}`,
      variant:      'success',
    } : {
      title:   `Buka kembali ${namaBulanIni}?`,
      message: `Angka realisasi ${namaBulanIni} ${realisasiSumber} ${tahun} bisa diubah lagi lewat Simpan. `
        + `Kalau ${namaBulanIni} sudah dilaporkan, koreksi sesudah ini tidak akan sama dengan laporannya.`,
      confirmLabel: `Buka ${namaBulanIni}`,
      variant:      'warning',
    });
    if (!ok) return;
    const d = await fetchJson<unknown>('/api/kinerja/realisasi/tutup-bulan', {
      method: 'POST',
      // Tutupan menempel pada versi yang sedang dilihat; server menolak versi yang sudah final.
      body: JSON.stringify({ tahun, sumber: realisasiSumber, versi_tipe: sskVersi.tipe, versi_seq: sskVersi.seq, bulan: realisasiBulan, aksi }),
    });
    if (d.ok) {
      setRealTertutup((d as unknown as { tertutup: BulanTertutup[] }).tertutup ?? []);
      toast.success(aksi === 'TUTUP' ? `${namaBulanIni} ditutup.` : `${namaBulanIni} dibuka kembali.`);
    } else toast.error(d.message || 'Gagal');
  }

  async function saveRealisasi(force = false) {
    setSaving(true);
    try {
      const rows = recalcAllRealisasi(realisasiRows);
      const d = await fetchJson<unknown>('/api/kinerja/realisasi', {
        method: 'PUT',
        body: JSON.stringify({ tahun, sumber: realisasiSumber, rows, expected_version: realVersion, force,
          asal_pulihkan: asalPulihkanRef.current ?? undefined }),
      });
      const kode = (d as unknown as { code?: string }).code;
      if (d.ok) {
        // Yang benar-benar berubah, bukan "180 baris": Simpan selalu mengirim setahun.
        const j = d as unknown as { tidak_berubah?: boolean; ringkasan?: RingkasBulan[] };
        if (j.tidak_berubah) toast.info('Tidak ada angka yang berubah — tidak ada yang ditulis.');
        else toast.success(`Tersimpan — ${kalimatRingkasan(j.ringkasan ?? [])}`, { duration: 6000 });
        setRealisasiRows(rows); setRealDasar(rows); refetchReal();
        // Sudah tercatat di audit simpan ini; simpan berikutnya bukan lagi pulihan.
        asalPulihkanRef.current = null;
      }
      else if (kode === 'VERSION_CONFLICT') {
        await gabungSesudahBentrok(d as unknown as { oleh?: string | null; pada?: string | null });
      }
      else if (kode === 'BULAN_TERTUTUP') {
        await tanganiBulanTertutup(d as unknown as { message?: string; pelanggaran?: PelanggaranTertutup[] });
      }
      // Pagar simpan: barisnya turun drastis / kosong. Ditanyakan, bukan ditolak
      // buntu — mengosongkan satu sumber dengan sengaja itu pekerjaan yang sah.
      else if ((d as unknown as { code?: string }).code === 'PENURUNAN_DRASTIS') {
        const ok = await konfirmasiPenurunan(`realisasi ${realisasiSumber}`, d as unknown as JawabanPagar);
        if (ok) { setSaving(false); await saveRealisasi(true); return; }
      }
      else toast.error(d.message || 'Gagal menyimpan');
    } finally { setSaving(false); }
  }

  // Layar ini menyunting SATU bulan, jadi unduhannya bulan itu juga — dulu ia
  // mengekspor setahun sementara tabel di bawahnya cuma memperlihatkan sebulan,
  // dan tidak ada apa pun di berkasnya yang menyebutkan bedanya.
  const versiUnduh = versiCetak(versiItems, sskVersi.tipe, sskVersi.seq);
  const kelompokCidRow = new Map(sskRows.filter(s => s.canonical_id).map(s => [s.canonical_id as string, s.kelompok_rekening_id ?? null]));
  const rowsExport = realisasiRows.map(r => ({
    ...r, kelompok_rekening_id: r.ssk_canonical_id ? (kelompokCidRow.get(r.ssk_canonical_id) ?? null) : null,
  }));
  const doExportRealisasiExcel = () => exportRealisasiExcel({ rows: rowsExport, sumber: realisasiSumber, tahun, bulan: [realisasiBulan], kelompokRekening: kelompokRek, versi: versiUnduh });
  const doExportRealisasiPdf   = () => exportRealisasiPdf  ({ rows: rowsExport, sumber: realisasiSumber, tahun, bulan: [realisasiBulan], kelompokRekening: kelompokRek, versi: versiUnduh });

  // ─── Render ──────────────────────────────────────────────────────────────
  const bulanRowsWithIdx = realisasiRows
    .map((r, i) => ({ row: r, idx: i }))
    .filter(({ row }) => row.bulan === realisasiBulan);
  const nomorBulan = new Map(bulanRowsWithIdx.map((x, i) => [x.idx, i]));
  // Kelompok Rekening ikut tampil sebagai baris judul + total (Opsi UI 1).
  const kelompokCid = new Map(sskRows.filter(s => s.canonical_id).map(s => [s.canonical_id as string, s.kelompok_rekening_id ?? null]));
  const grupBulan = kelompokkanRekening(
    bulanRowsWithIdx.map(({ row, idx }) => ({
      ...row, idx,
      kelompok_rekening_id: row.ssk_canonical_id ? (kelompokCid.get(row.ssk_canonical_id) ?? null) : null,
      volume: null, harga_satuan: null, jumlah: row.pagu_awal || 0, jumlah_manual: true,
    })),
    kelompokRek,
  ).map(g => ({
    ...g,
    ringkas: hitungJumlahBulan(g.anak),
  })).filter(g => g.anak.length > 0);

  // Rekening yatim dilaporkan, bukan didiamkan: uangnya nyata tapi tidak punya
  // pagu sebagai pembagi, jadi rekap Cetak mengeluarkannya dari hitungan.
  //
  // A8: `laporanYatim`, bukan `kumpulkanItem(...).yatim` — spanduk ini cuma
  // butuh bagian yatimnya, dan `kumpulkanItem` sekarang menuntut daftar item SSK
  // yang tidak dipakainya sama sekali. Daftar canonical-nya dari `sskRows`
  // dengan saringan yang SAMA (`petaHidrasi`: nol-kan & canonical kosong
  // dikecualikan), jadi baris yang baru saja dinol-kan di layar sudah terhitung
  // yatim sebelum Simpan — itu memang kabar yang berguna, bukan kejutan.
  const cidAktif = new Set(petaHidrasi(sskRows).keys());
  const yatim = laporanYatim(realisasiRows, cidAktif, 12);

  // Hapus hanya untuk item yang benar-benar tidak dipakai — aturannya di lib/kinerja/hapus-realisasi.ts.
  // `cidRko` SEMUA baris RKO acuan, termasuk yang dinol-kan (beda dengan `cidAktif` di atas).
  const konteksHapus = useMemo(() => ({
    cidRko: new Set(sskRows.map(s => s.canonical_id || '').filter(Boolean)),
    acuanTerbaru: !versiLocked,
  }), [sskRows, versiLocked]);
  const itemHapus = useMemo(() => itemTakTerpakai(realisasiRows, konteksHapus), [realisasiRows, konteksHapus]);

  async function hapusItem(cids: string[]) {
    const pilih = new Set(cids);
    const kena = realisasiRows.filter(r => pilih.has(r.ssk_canonical_id || ''));
    if (kena.length === 0) return;
    const nama = [...new Set(kena.map(r => r.keterangan || r.uraian_ssk || '(tanpa nama)'))];
    const ok = await confirmDialog({
      title: cids.length === 1 ? `Hapus "${nama[0]}"` : `Hapus ${cids.length} item tak terpakai`,
      message: `${kena.length} baris (semua bulan) dihapus dari Realisasi ${realisasiSumber} ${tahun}: `
        + `item tidak ada di RKO ${versiLabel} dan realisasinya nol di semua bulan.`
        + (cids.length > 1
          ? '\n' + nama.slice(0, 6).map(n => `• ${n}`).join('\n') + (nama.length > 6 ? `\n• … dan ${nama.length - 6} lainnya` : '')
          : '')
        + '\n\nBelum tersimpan sampai Anda menekan Simpan Semua.',
      variant: 'danger',
      confirmLabel: 'Hapus',
    });
    if (!ok) return;
    // Diperiksa ulang pada isi TERBARU: yang sempat berubah selama dialog terbuka tidak ikut.
    setRealisasiRows(p => recalcAllRealisasi(buangItemRealisasi(p,
      new Set(itemTakTerpakai(p, konteksHapus).filter(c => pilih.has(c))))));
    toast.success(`${cids.length} item (${kena.length} baris) dihapus dari layar — tekan Simpan Semua untuk menyimpan.`);
  }

  const inpBase: React.CSSProperties = {
    border:`1px solid ${cInputBorder}`, borderRadius:'5px', padding:'3px 6px',
    fontSize:'12px', color:cTextPrimary, background:cSurface,
  };
  const roCell: React.CSSProperties = {
    padding:'5px 10px', borderBottom:cBorderHair,
    textAlign:'right', color:cTextSub, background:cAutoBg, fontSize:'11px',
  };
  const jumlahKolomTampil = KOLOM_REALISASI.filter(k => k.id !== 'aksi' && kontrolKolom.tampil(k.id)).length + (canEdit ? 1 : 0);
  const kolomJudulTampil = ['no', 'keterangan'].filter(kontrolKolom.tampil).length;

  return (
    <div style={{ padding:'20px' }}>
      {/* Sumber selector */}
      <PillTabGroup isLight={isLight} ariaLabel="Sumber data" style={{ marginBottom:'14px' }}>
        {aktif.map(s => (
          <PillTab key={s.kode} active={realisasiSumber === s.kode} isLight={isLight} onClick={() => setRealisasiSumber(s.kode)}>
            {s.nama || s.kode}
          </PillTab>
        ))}
      </PillTabGroup>

      {/* Header bar */}
      <div style={{ background:cSurfaceForm, border:`1px solid ${cBorder}`, borderRadius:'12px', padding:'20px 22px', marginBottom:'18px', display:'flex', flexWrap:'wrap', gap:'10px', alignItems:'center', justifyContent:'space-between' }}>
        <div>
          <div style={{ fontSize:'13px', fontWeight:700, color:cTextPrimary, display:'flex', flexWrap:'wrap', alignItems:'center', gap:'12px' }}>
            <span>
              <BarChart3 size="1em" style={{ marginRight:'6px', color:theme.color, display:'inline', verticalAlign:'-0.125em' }} />
              Realisasi {labelSumber(realisasiSumber, aktif)} — {tahun}
            </span>
            <VersiPickerKinerja
              value={sskVersi}
              items={versiItems}
              loading={versiLoading}
              onChange={v => pilihVersi(v)}
              /* onCreatePerubahan disengaja undefined — versi baru dibuat dari SSK, bukan Realisasi */
            />
          </div>
          <div style={{ fontSize:'11px', color:cTextSub, marginTop:'12px' }}>
            {realisasiRows.length} baris total &nbsp;·&nbsp;
            <span style={{ color:theme.color, fontWeight:600 }}>{bulanRowsWithIdx.length} baris bulan ini</span>
            &nbsp;·&nbsp; Acuan: <strong style={{ color:cTextPrimary }}>{versiLabel}</strong>
            {versiLocked && (
              <span style={{ marginLeft:'10px', fontSize:'10px', fontWeight:700, color:'#B45309', background:'rgba(245,158,11,.15)', padding:'2px 8px', borderRadius:'6px', border:'1px solid rgba(245,158,11,.4)' }}>
                <Lock size="1em" style={{ marginRight:'4px', display:'inline', verticalAlign:'-0.125em' }} /> ARSIP (read-only)
              </span>
            )}
          </div>
          {/* Layar menampilkan SATU bulan tapi Simpan mengirim setahun — ketikan di bulan
              lain yang terlupa harus tetap terlihat dari sini. */}
          {bandingReal.adaPerubahan && (
            <div style={{ fontSize:'11px', fontWeight:700, marginTop:'6px', color: isLight?'#854F0B':'#FAC775' }}>
              Belum tersimpan: {kalimatBelumTersimpan(bandingReal.perBulan)}
            </div>
          )}
        </div>
        <div style={{ display:'flex', gap:'6px', flexWrap:'wrap', alignItems:'center' }}>
          {canEdit && (<>
            <Tip label={versiLocked ? `Acuan ${versiLabel} sudah diarsipkan, switch ke versi terbaru untuk input baru.` : 'Buat baris untuk semua bulan dari data SSK'}><PrimaButton variant="primary" iconLeft={<Wand2 size={14} />}
              onClick={initRealisasiFromSSK} disabled={versiLocked}>
              Init dari SSK
            </PrimaButton></Tip>
            <Tip label="Tarik realisasi dari file Excel — cocokkan ke keterangan SSK per sumber"><PrimaButton variant="purple" iconLeft={<Upload size={14} />}
              onClick={() => setShowImport(true)} disabled={versiLocked}>
              Import Excel
            </PrimaButton></Tip>
            <Tip label={versiLocked
              ? `Acuan ${versiLabel} sudah diarsipkan, tidak bisa input baru.`
              : bulanIniTertutup
                ? `${namaBulanIni} sudah ditutup — angkanya tidak bisa diubah.`
                : `Isi Real Fisik ${MONTH_LABELS[realisasiBulan-1]} sama dengan targetnya — baris yang sudah berisi angka lain ditanyakan dulu`}>
              <PrimaButton variant="warning" iconLeft={<Equal size={14} />}
                onClick={samakanBulanIni} disabled={versiLocked || bulanIniTertutup}>
                Samakan Target
              </PrimaButton>
            </Tip>
            <Tip label={versiLocked ? `Acuan ${versiLabel} sudah final — pindah ke versi terbaru untuk memulihkan simpanan.` : 'Foto tiap klik Simpan — muat salah satunya kembali ke layar'}><PrimaButton variant="ghost" iconLeft={<History size={14} />}
              onClick={() => setShowRiwayat(true)} disabled={versiLocked}>
              Riwayat Simpan
            </PrimaButton></Tip>
            <Tip label={versiLocked ? `Acuan ${versiLabel} sudah diarsipkan, tidak bisa simpan input baru.` : ''}><PrimaButton menulis variant="success" iconLeft={<Save size={14} />}
              onClick={() => saveRealisasi()} disabled={saving || versiLocked}>
              {saving ? 'Menyimpan...' : 'Simpan Semua'}
            </PrimaButton></Tip>
            <DownloadButton variant="excel" label="Excel" onClick={doExportRealisasiExcel} disabled={bulanRowsWithIdx.length === 0} />
            <DownloadButton variant="pdf" label="PDF" onClick={doExportRealisasiPdf} disabled={bulanRowsWithIdx.length === 0} />
          </>)}
          <TombolKolom kontrol={kontrolKolom} kolom={canEdit ? KOLOM_REALISASI : KOLOM_REALISASI.filter(k => k.id !== 'aksi')} isLight={isLight} />
        </div>
      </div>

      {yatim.jumlahBaris > 0 && (
        <div style={{ marginBottom:'14px', padding:'10px 14px', borderRadius:'10px', fontSize:'11px', lineHeight:1.6,
          background: isLight?'#FEF3C7':'rgba(245,158,11,.14)', border:'1px solid #FAC775', color: isLight?'#854F0B':'#FAC775' }}>
          <strong>{yatim.jumlahItem} rekening tidak ada di SSK {versiLabel}</strong> ({yatim.jumlahBaris} baris,
          realisasi keuangan {fmtNum(yatim.nominal)}). Pagu &amp; targetnya 0 sehingga persennya tidak bisa dihitung, dan
          baris ini <strong>tidak ikut</strong> dijumlah di rekap Cetak. {yatim.contoh.join(' · ')}
          {canEdit && itemHapus.length > 0 && (
            <div style={{ marginTop:'8px', display:'flex', alignItems:'center', gap:'10px', flexWrap:'wrap' }}>
              <span>{itemHapus.length} di antaranya sudah dihapus dari RKO dan realisasinya nol di semua bulan.</span>
              <PrimaButton variant="danger" iconLeft={<DeleteIcon size={13} />} onClick={() => hapusItem(itemHapus)}>
                Hapus {itemHapus.length} item tak terpakai
              </PrimaButton>
            </div>
          )}
        </div>
      )}

      {showImport && (
        <ImportRealisasiModal tahun={tahun} currentSumber={realisasiSumber} isLight={isLight}
          preload={preload?.data} preloadName={preload?.name}
          onApply={applyImport} onClose={() => { setShowImport(false); setPreload(null); }} />
      )}

      {showRiwayat && (
        <RiwayatSimpanModal jenis="REALISASI" tahun={tahun} sumber={realisasiSumber}
          barisSekarang={realisasiRows.length} isLight={isLight}
          onPulihkan={pulihkanRealisasi} onClose={() => setShowRiwayat(false)} />
      )}

      {/* Month tabs */}
      <PillTabGroup isLight={isLight} ariaLabel="Bulan realisasi" style={{ marginTop:'6px', marginBottom:'16px' }}>
        {MONTH_SHORT.map((label, i) => {
          const b = i + 1;
          const active = realisasiBulan === b;
          const count = realisasiRows.filter(r => r.bulan === b).length;
          const tutup = tertutupSet.has(b);
          const belum = bulanBelum.has(b);
          return (
            <PillTab key={b} active={active} isLight={isLight} onClick={() => setRealisasiBulan(b)}
              tooltip={[tutup ? 'Sudah ditutup' : '', belum ? 'Ada ketikan belum tersimpan' : ''].filter(Boolean).join(' · ') || undefined}
              style={{ flex:'1 0 auto', minWidth:'56px', padding:'5px 10px', position:'relative' }}>
              {tutup && <Lock size={10} style={{ display:'inline', verticalAlign:'-0.05em', marginRight:'3px' }} />}
              {label}
              {belum && (
                <span aria-label="belum tersimpan" style={{
                  position:'absolute', top:'-3px', left:'-3px', width:'9px', height:'9px', borderRadius:'50%',
                  background:'#EF9F27', border:`2px solid ${isLight?'#FFFFFF':'#020F1C'}`,
                }} />
              )}
              {count > 0 && (
                <span style={{
                  position:'absolute', top:'-4px', right:'-3px',
                  background: active ? 'white' : theme.color,
                  color: active ? theme.color : 'white',
                  borderRadius:'8px', fontSize:'9px', fontWeight:800,
                  padding:'0 4px', lineHeight:'14px', minWidth:'14px', textAlign:'center',
                }}>{count}</span>
              )}
            </PillTab>
          );
        })}
      </PillTabGroup>

      {/* Tutup Bulan — per versi, berurutan (lib/kinerja/tutup-bulan.ts). Versi final tertutup
          semua dengan sendirinya: tidak ada yang bisa dibuka atau ditutup di sana. */}
      {versiLocked ? (
        <div className="kn-tutup kn-tutup-terkunci">
          <Lock size={14} style={{ flexShrink:0 }} />
          <span>
            {versiFinal
              ? kalimatVersiFinal(versiFinal, versiLabel, fmtStempel)
              : `${versiLabel} sudah final — semua bulannya tertutup.`}
            {' '}Tutup &amp; buka bulan di versi terbaru.
          </span>
        </div>
      ) : bulanIniTertutup ? (
        <div className="kn-tutup kn-tutup-terkunci">
          <Lock size={14} style={{ flexShrink:0 }} />
          <span>
            <strong>{namaBulanIni} {tahun} sudah ditutup</strong>
            {infoTutupIni && <> oleh {infoTutupIni.ditutup_oleh ?? 'pengguna yang sudah dihapus'}, {fmtStempel(infoTutupIni.ditutup_pada)}</>}.
            {' '}Angkanya tidak bisa diubah — buka dulu bulan ini kalau memang perlu dikoreksi.
          </span>
          {bolehTutup && (
            <Tip label={alasanBuka ?? `Angka ${namaBulanIni} bisa diubah lagi lewat Simpan`}>
              <PrimaButton menulis variant="warning" iconLeft={<LockOpen size={14} />}
                onClick={() => tutupAtauBuka('BUKA')} disabled={!!alasanBuka}>
                Buka {namaBulanIni}
              </PrimaButton>
            </Tip>
          )}
        </div>
      ) : bolehTutup && (
        <div className="kn-tutup">
          <span>
            {tertutupSet.size > 0
              ? <>Tertutup s/d <strong>{MONTH_LABELS[Math.max(...tertutupSet) - 1]}</strong>. </>
              : <>Belum ada bulan yang ditutup. </>}
            Menutup bulan mengunci angka realisasinya supaya tidak berubah sesudah dilaporkan.
          </span>
          <Tip label={alasanTutup ?? `Kunci angka realisasi ${namaBulanIni} ${realisasiSumber}`}>
            <PrimaButton menulis variant="success" iconLeft={<Lock size={14} />}
              onClick={() => tutupAtauBuka('TUTUP')} disabled={!!alasanTutup}>
              Tutup {namaBulanIni}
            </PrimaButton>
          </Tip>
        </div>
      )}

      {/* Info: editable vs auto columns */}
      <div style={{ display:'flex', gap:'12px', marginBottom:'10px', fontSize:'11px' }}>
        <span style={{ display:'flex', alignItems:'center', gap:'4px' }}>
          <span style={{ width:'10px', height:'10px', background:cSurface, border:`1.5px solid ${cInputBorder}`, borderRadius:'3px', display:'inline-block' }} />
          <span style={{ color:cTextSubAlt, fontWeight:600 }}>Input manual (5 kolom)</span>
        </span>
        <span style={{ display:'flex', alignItems:'center', gap:'4px' }}>
          <span style={{ width:'10px', height:'10px', background:cAutoBg, border:`1px solid ${cBorder}`, borderRadius:'3px', display:'inline-block' }} />
          <span style={{ color:cTextSub }}>Otomatis dihitung (9 kolom)</span>
        </span>
      </div>

      {loadingData ? (
        <TableSkeleton rows={5} cols={canEdit ? 16 : 15} />
      ) : (
        <div className="kinerja-tabel-scroll" style={{ background:cSurface, border:`1px solid ${cBorder}`, borderRadius:'12px', boxShadow:cBoxShadow }}>
          <table style={{ minWidth:'max-content', borderCollapse:'collapse', fontSize:'11px', width:'100%' }}>
            <thead>
              <tr>
                {KOLOM_REALISASI_MANUAL.filter(k => kontrolKolom.tampil(k.id)).map(k => (
                  <th key={k.id} style={{ padding:'8px 10px', borderBottom:`2px solid ${cBorder}`, fontWeight:700, fontSize:'10px', textTransform:'uppercase', letterSpacing:'.03em', color: isLight?'#5B21B6':'#E6F1FB', whiteSpace:'nowrap', background:cTableHeadBg, textAlign: k.id==='no'?'center':'left' }}>{k.label}</th>
                ))}
                {KOLOM_REALISASI_AUTO.filter(k => kontrolKolom.tampil(k.id)).map(k => (
                  <th key={k.id} style={{ padding:'8px 10px', borderBottom:`2px solid ${cBorder}`, fontWeight:700, fontSize:'10px', textTransform:'uppercase', letterSpacing:'.03em', color:cTextSub, whiteSpace:'nowrap', background:cAutoBg, textAlign:'right' }}>
                    {k.label}<span style={{ display:'block', fontSize:'8px', fontWeight:500, color:cTextSub, letterSpacing:0 }}>otomatis</span>
                  </th>
                ))}
                {canEdit && <th className="kinerja-th-aksi" style={{ padding:'8px 10px', borderBottom:`2px solid ${cBorder}`, background: isLight?'rgba(255,255,255,.95)':'rgba(4,44,83,.95)', textAlign:'center', fontWeight:700, fontSize:'10px', textTransform:'uppercase', color: isLight?'#5B21B6':'#E6F1FB', position:'sticky', right:0, zIndex:2 }}>Aksi</th>}
              </tr>
            </thead>
            <tbody>
              {bulanRowsWithIdx.length === 0 && (
                <tr>
                  <td colSpan={jumlahKolomTampil} style={{ padding:'32px', textAlign:'center', color:cTextSub }}>
                    Belum ada data untuk {MONTH_LABELS[realisasiBulan-1]}.
                    {canEdit && (
                      <span> Klik <strong>&quot;Init dari SSK&quot;</strong> untuk tarik semua item × 12 bulan.</span>
                    )}
                  </td>
                </tr>
              )}
              {grupBulan.map(g => {
                const kunciGrup = String(g.id ?? 'tanpa');
                const tertutup = !grupTerbuka.has(kunciGrup);
                const j = g.ringkas;
                const tdGrup: React.CSSProperties = { padding:'6px 10px', borderBottom:cBorderHair, borderTop:`2px solid ${theme.color}`, textAlign:'right', fontWeight:800, color:cTextPrimary, background:cTableSubBg };
                return (
                <Fragment key={kunciGrup}>
                <tr style={{ background:cTableSubBg, borderTop:`2px solid ${theme.color}` }}>
                  <td colSpan={kolomJudulTampil} style={{ padding:'6px 10px', borderBottom:cBorderHair, borderTop:`2px solid ${theme.color}`, background:cTableSubBg }}>
                    <button type="button" className="kn-lipat-grup" onClick={() => toggleGrup(kunciGrup)}
                      aria-expanded={!tertutup}
                      aria-label={`${tertutup ? 'Buka' : 'Lipat'} ${g.nama}`}>
                      <ChevronDown size={15} strokeWidth={2.5} className="kn-lipat-chevron" style={{ color:theme.color }} aria-hidden="true" />
                      <span style={{ fontSize:'12px', fontWeight:800, color:cTextPrimary }}>
                        {g.nama}
                        {g.uraian_ssk && <span style={{ marginLeft:'8px', fontSize:'10px', fontWeight:500, color:cTextSub }}>Uraian SSK: {g.uraian_ssk}</span>}
                      </span>
                    </button>
                  </td>
                  {kontrolKolom.tampil('pagu') && <td style={tdGrup}>{fmtNum(j.pagu)}</td>}
                  {kontrolKolom.tampil('target_fisik') && <td style={tdGrup}>{tulisPersen(j.targetPct)}</td>}
                  {kontrolKolom.tampil('real_fisik') && <td style={tdGrup}>{fmtNum(j.realFisik)}</td>}
                  {kontrolKolom.tampil('real_keu') && <td style={tdGrup}>{fmtNum(j.realKeu)}</td>}
                  {kontrolKolom.tampil('pct_fisik') && <td style={{ ...tdGrup, fontWeight:700, color: j.pctFisik>=100?'#16a34a':j.pctFisik>=50?'#f59e0b':'#dc2626' }}>{tulisPersen(j.pctFisik)}</td>}
                  {kontrolKolom.tampil('akum_tgt_fisik') && <td style={{ ...tdGrup, fontWeight:700, color:cTextSub }}>{tulisPersen(j.akumTgtPct)}</td>}
                  {kontrolKolom.tampil('akum_real_fisik') && <td style={{ ...tdGrup, fontWeight:700, color:cTextSub }}>{fmtNum(j.akumFisik)}</td>}
                  {kontrolKolom.tampil('akum_pct_fisik') && <td style={{ ...tdGrup, fontWeight:700, color: j.akumPctF>=100?'#16a34a':j.akumPctF>=50?'#f59e0b':'#dc2626' }}>{tulisPersen(j.akumPctF)}</td>}
                  {kontrolKolom.tampil('pct_keu') && <td style={{ ...tdGrup, fontWeight:700, color: j.pctKeu>=100?'#16a34a':j.pctKeu>=50?'#f59e0b':'#dc2626' }}>{tulisPersen(j.pctKeu)}</td>}
                  {kontrolKolom.tampil('akum_keu') && <td style={{ ...tdGrup, fontWeight:700, color:cTextSub }}>{fmtNum(j.akumKeu)}</td>}
                  {kontrolKolom.tampil('akum_pct_keu') && <td style={{ ...tdGrup, fontWeight:700, color: j.akumPctKeu>=100?'#16a34a':j.akumPctKeu>=50?'#f59e0b':'#dc2626' }}>{tulisPersen(j.akumPctKeu)}</td>}
                  {kontrolKolom.tampil('dev_fisik') && <td style={{ ...tdGrup, fontWeight:600, color: j.devFisik>=0?'#16a34a':'#dc2626' }}>{tulisPersen(j.devFisik)}</td>}
                  {kontrolKolom.tampil('dev_keu') && <td style={{ ...tdGrup, fontWeight:600, color: j.devKeu>=0?'#16a34a':'#dc2626' }}>{tulisPersen(j.devKeu)}</td>}
                  {canEdit && <td style={{ ...tdGrup, position:'sticky', right:0, zIndex:1 }} />}
                </tr>
                {!tertutup && g.anak.map(row => {
                const idx = row.idx;
                const ri = nomorBulan.get(idx) ?? 0;
                return (
                <tr key={idx} style={{ background: ri%2===0 ? cRowEven : cRowOdd }}>
                  <td style={{ padding:'5px 8px', borderBottom:cBorderHair, textAlign:'center', color:cTextSub, fontWeight:600 }}>{ri+1}</td>
                  <td style={{ padding:'5px 6px', borderBottom:cBorderHair }}>
                    <span style={{ fontWeight:500, color:cTextPrimary, fontSize:'12px' }}>{row.keterangan || '-'}</span>
                  </td>
                  {kontrolKolom.tampil('pagu') && (
                    <td style={{ padding:'5px 6px', borderBottom:cBorderHair, textAlign:'right' }}>
                      <span style={{ color:cTextPrimary, fontSize:'12px' }}>{fmtNum(row.pagu_awal)}</span>
                    </td>
                  )}
                  {kontrolKolom.tampil('target_fisik') && (
                    <td style={{ padding:'5px 6px', borderBottom:cBorderHair, textAlign:'right' }}>
                      <span style={{ color:cTextSub, fontSize:'12px' }}>{tulisPersen(row.target_fisik||0)}</span>
                    </td>
                  )}
                  {kontrolKolom.tampil('real_fisik') && (
                    <td style={{ padding:'3px 6px', borderBottom:cBorderHair }}>
                      {bisaSunting
                        ? (
                          <span style={{ display:'inline-flex', alignItems:'center', gap:'4px' }}>
                            <InputNominal value={row.real_fisik||0} onChange={v => updateRealInput(idx,'real_fisik',v)}
                              style={{ ...inpBase, width:'110px', textAlign:'right', borderColor: isLight?'#10b981':'#86efac' }} />
                            {bisaSamakan(row) && (
                              <button
                                type="button"
                                onClick={() => samakanBaris(idx)}
                                data-tooltip={`Isi dengan target ${MONTH_LABELS[realisasiBulan-1]}: Rp ${fmtNum(row.target_rp)}`}
                                className="rl-samakan"
                                aria-label={`Samakan realisasi fisik dengan target ${MONTH_LABELS[realisasiBulan-1]}`}
                                style={{
                                  display:'inline-flex', alignItems:'center', justifyContent:'center',
                                  width:'24px', height:'24px', flex:'0 0 auto', cursor:'pointer',
                                  borderRadius:'6px', border:`1px solid ${isLight?'rgba(139,92,246,.35)':'#0C447C'}`,
                                  background: isLight?'#FFFFFF':'rgba(4,44,83,.6)', color: isLight?'#6D28D9':'#85B7EB',
                                }}>
                                <Equal size={12} />
                              </button>
                            )}
                          </span>
                        )
                        : <span style={{ color: isLight?'#15803D':'#16a34a', fontWeight:700 }}>{fmtNum(row.real_fisik)}</span>}
                    </td>
                  )}
                  {kontrolKolom.tampil('real_keu') && (
                    <td style={{ padding:'3px 6px', borderBottom:cBorderHair }}>
                      {bisaSunting
                        ? <InputNominal value={row.real_keuangan||0} onChange={v => updateRealInput(idx,'real_keuangan',v)}
                            style={{ ...inpBase, width:'120px', textAlign:'right', borderColor: isLight?'#10b981':'#86efac' }} />
                        : <span style={{ color: isLight?'#15803D':'#16a34a', fontWeight:700 }}>{fmtNum(row.real_keuangan)}</span>}
                    </td>
                  )}
                  {kontrolKolom.tampil('pct_fisik') && <td style={{ ...roCell, color: row.pct_fisik>=100?'#16a34a':row.pct_fisik>=50?'#f59e0b':'#dc2626', fontWeight:700 }}>{tulisPersen(row.pct_fisik)}</td>}
                  {kontrolKolom.tampil('akum_tgt_fisik') && <td style={{ ...roCell, fontWeight:700 }}>{tulisPersen(row.akum_target_fisik)}</td>}
                  {kontrolKolom.tampil('akum_real_fisik') && <td style={{ ...roCell }}>{fmtNum(row.akum_real_fisik)}</td>}
                  {kontrolKolom.tampil('akum_pct_fisik') && <td style={{ ...roCell, color: row.akum_pct_fisik>=100?'#16a34a':row.akum_pct_fisik>=50?'#f59e0b':'#dc2626', fontWeight:700 }}>{tulisPersen(row.akum_pct_fisik)}</td>}
                  {kontrolKolom.tampil('pct_keu') && <td style={{ ...roCell, color: row.pct_keuangan>=100?'#16a34a':row.pct_keuangan>=50?'#f59e0b':'#dc2626', fontWeight:700 }}>{tulisPersen(row.pct_keuangan)}</td>}
                  {kontrolKolom.tampil('akum_keu') && <td style={{ ...roCell }}>{fmtNum(row.akum_keuangan)}</td>}
                  {kontrolKolom.tampil('akum_pct_keu') && <td style={{ ...roCell, color: row.akum_pct_keuangan>=100?'#16a34a':row.akum_pct_keuangan>=50?'#f59e0b':'#dc2626', fontWeight:700 }}>{tulisPersen(row.akum_pct_keuangan)}</td>}
                  {kontrolKolom.tampil('dev_fisik') && <td style={{ ...roCell, color: row.deviasi_fisik>=0?'#16a34a':'#dc2626', fontWeight:600 }}>{tulisPersen(row.deviasi_fisik)}</td>}
                  {kontrolKolom.tampil('dev_keu') && <td style={{ ...roCell, color: row.deviasi_keuangan>=0?'#16a34a':'#dc2626', fontWeight:600 }}>{tulisPersen(row.deviasi_keuangan)}</td>}
                  {canEdit && (
                    <td style={{ padding:'5px 8px', borderBottom:cBorderHair, textAlign:'center', position:'sticky', right:0, zIndex:1, background: ri%2===0 ? cRowEven : cRowOdd }}>
                      {(() => {
                        const alasan = alasanTakBisaHapus(realisasiRows, row.ssk_canonical_id || '', konteksHapus);
                        return (
                          <Tip label={alasan ?? `Hapus "${row.keterangan || 'item ini'}" dari Realisasi — semua bulan`}>
                            <DeleteButton disabled={!!alasan} onClick={() => hapusItem([row.ssk_canonical_id || ''])} />
                          </Tip>
                        );
                      })()}
                    </td>
                  )}
                </tr>
                );
                })}
                </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ─── Summary cards: Total Realisasi bulan ini + S/D ─────────────── */}
      {!loadingData && bulanRowsWithIdx.length > 0 && (() => {
        const totalBulan = bulanRowsWithIdx.reduce((s, { row }) => s + (row.real_keuangan || 0), 0);
        const totalSd    = bulanRowsWithIdx.reduce((s, { row }) => s + (row.akum_keuangan  || 0), 0);
        const cardBase: React.CSSProperties = {
          background: cSurface, border: `1px solid ${cBorder}`,
          borderRadius: '8px', padding: '8px 12px', boxShadow: cBoxShadow,
          display:'flex', alignItems:'center', gap:'10px',
        };
        return (
          <div style={{ display:'flex', flexWrap:'wrap', gap:'8px', marginTop:'10px', justifyContent:'center' }}>
            <div style={{ ...cardBase, borderLeft:`3px solid ${theme.color}` }}>
              <Coins size={12} style={{ color:theme.color, flexShrink:0 }} />
              <div style={{ display:'flex', flexDirection:'column', lineHeight:1.2 }}>
                <span style={{ fontSize:'9px', fontWeight:700, color:cTextSub, textTransform:'uppercase', letterSpacing:'.04em' }}>
                  Total Real. Keuangan — {MONTH_LABELS[realisasiBulan-1]}
                </span>
                <span style={{ fontSize:'13px', fontWeight:800, color:cTextPrimary, fontFamily:'JetBrains Mono, monospace', marginTop:'2px' }}>
                  Rp {new Intl.NumberFormat('id-ID').format(Math.round(totalBulan))}
                </span>
              </div>
            </div>
            <div style={{ ...cardBase, borderLeft:'3px solid #10B981' }}>
              <LineChart size={12} style={{ color:'#10B981', flexShrink:0 }} />
              <div style={{ display:'flex', flexDirection:'column', lineHeight:1.2 }}>
                <span style={{ fontSize:'9px', fontWeight:700, color:cTextSub, textTransform:'uppercase', letterSpacing:'.04em' }}>
                  Total Real. Keuangan S/D {MONTH_LABELS[realisasiBulan-1]}
                </span>
                <span style={{ fontSize:'13px', fontWeight:800, color: isLight?'#047857':'#34D399', fontFamily:'JetBrains Mono, monospace', marginTop:'2px' }}>
                  Rp {new Intl.NumberFormat('id-ID').format(Math.round(totalSd))}
                </span>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
