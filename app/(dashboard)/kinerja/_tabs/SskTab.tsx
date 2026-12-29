'use client';
// ─── PRIMA E-Anggaran — SSK Tab ────────────────────────────────────────────────
// O2: extract dari kinerja-client.tsx renderSskPanel + 5 handler.
// Refactor Versi (Checkpoint C Task #19): integrate VersiPicker + handle save versi-aware.

import { useEffect, useState, useCallback, useRef, useMemo, Fragment } from 'react';
import { toast } from 'sonner';
import { konfirmasiPenurunan, type JawabanPagar } from '@/lib/kinerja/konfirmasi-simpan';
import { fetchJson } from '@/lib/shared/api';
import { fmtNumDisplay as fmtNum } from '@/lib/shared/utils';
import { tulisPersen } from '@/lib/shared/desimal';
import { InputNominal } from '@/components/ui/input-nominal';
import type { SumberSSK, SskRow, RekeningRow, MonthKey, KelompokRekeningRow } from '../_types';
import { kelompokkanRekening, normalAngkaRekening, saranSatuan, bersihkanKelompokRekening, angkaPolosDariTempelan } from '@/lib/kinerja/angka-rekening';
import { totalKelompokRko } from '@/lib/kinerja/total-kelompok';
import { MONTHS_KEYS, MONTH_SHORT, emptyMonths } from '../_utils';
import { useSumberKinerja } from '../_components/SumberContext';
import { labelSumber } from '@/lib/kinerja/sumber';
import { exportSskExcel, exportSskPdf } from '../_exports';
import BukaDiDrive from '@/components/drive/BukaDiDrive';
import ImportRkoModal from '@/components/kinerja/ImportRkoModal';
import BulkKelompokModal from '@/components/kinerja/BulkKelompokModal';
import RiwayatSimpanModal from '@/components/kinerja/RiwayatSimpanModal';
import { hitungTurunanRko } from '@/lib/kinerja/gabung-rko';
import { gabungBentrokSsk, terapkanPilihanBentrokSsk, kalimatSelBentrokSsk } from '@/lib/kinerja/bentrok-ssk';
import { jumlahSskBerubah } from '@/lib/kinerja/sunting-ssk';
import { nolkanBaris, aktifkanBaris, sudahDinolkan, perluPeriksaHapus, pesanHapusSsk } from '@/lib/kinerja/nol-kan';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { TableSkeleton } from '@/components/ui/table-skeleton';
import VersiPickerKinerja, { type VersiKinerja, type VersiValue } from '@/components/kinerja/VersiPickerKinerja';
import PrimaButton from '@/components/ui/PrimaButton';
import PillTab, { PillTabGroup } from '@/components/kinerja/PillTab';
import DownloadButton from '@/components/ui/DownloadButton';
import TombolKolom, { useKolomTabel } from '@/components/kinerja/KolomTabel';
import type { KolomTabel } from '@/lib/kinerja/kolom-tabel';
import DeleteIcon from '@/components/ui/DeleteIcon';
import Tip from '@/components/ui/Tip';
import { Download, Save, Check, Upload, History, Ban, Undo2, Table, Lock, Calculator, GitBranch, ListPlus, ChevronDown } from 'lucide-react';
import { uiTheme } from '@/lib/theme';
import { pickVersiAktif } from '@/lib/kinerja/versi';
import PaguRenaksiPita, { useBahanPaguRenaksi } from '@/components/kinerja/PaguRenaksiPita';
import { kalimatBelumPerubahanBuat } from '@/lib/kinerja/pagu-renaksi';
import { paguTerlampaui, tanyaAlasanPagu } from '@/components/renaksi/alasan-pagu';
import {
  JENIS_KELOMPOK_BELANJA, LABEL_JENIS_KELOMPOK_BELANJA,
  type JenisKelompokBelanja, type KelompokBelanjaRingkas,
} from '@/lib/kinerja/kelompok-belanja';

const KOLOM_RKO: KolomTabel[] = [
  { id: 'no', label: 'No', wajib: true },
  { id: 'program', label: 'Program / Kegiatan / Sub Kegiatan' },
  { id: 'uraian_ssk', label: 'Uraian SSK' },
  { id: 'jenis', label: 'Jenis Belanja' },
  { id: 'sub_jenis', label: 'Sub-jenis Belanja' },
  { id: 'rekening', label: 'Rekening Belanja', wajib: true },
  { id: 'volume', label: 'Volume' },
  { id: 'satuan', label: 'Satuan' },
  { id: 'harga', label: 'Harga Satuan' },
  { id: 'jumlah', label: 'Jumlah = Pagu (Rp)' },
  ...MONTH_SHORT.map((m, i) => ({ id: `b${i + 1}`, label: `Bulan ${m}` })),
  { id: 'total', label: 'Total (Rp)' },
  { id: 'total_pct', label: 'Total %' },
  { id: 'aksi', label: 'Aksi', wajib: true },
];

interface Props {
  userId: number;
  sskRows: SskRow[];
  setSskRows: React.Dispatch<React.SetStateAction<SskRow[]>>;
  activeSumber: SumberSSK;
  setActiveSumber: (s: SumberSSK) => void;
  rekeningRows: RekeningRow[];
  kelompokBelanja: KelompokBelanjaRingkas[];
  tahun: string;
  canEdit: boolean;
  loadingData: boolean;
  saving: boolean;
  setSaving: React.Dispatch<React.SetStateAction<boolean>>;
  isLight?: boolean;
  // Refactor Versi (Checkpoint C):
  sskVersi: VersiValue;
  setSskVersi: React.Dispatch<React.SetStateAction<VersiValue>>;
  /** Ganti versi lewat pemilih — melalui penjaga belum-tersimpan shell. */
  pilihVersi: (v: VersiValue) => void;
  sskVersion: number; // V3-6 optimistic lock baseline
  setSskVersion: React.Dispatch<React.SetStateAction<number>>;
  refetchSsk: () => void;
  /** Baris yang berbeda dari isi tersimpan (lib/kinerja/sunting-ssk.ts). */
  sskBerubah: number;
  /** Isi terakhir dari server — pembanding "ketikan saya" saat bentrok 409. */
  sskDasar: SskRow[];
  setSskDasar: React.Dispatch<React.SetStateAction<SskRow[]>>;
  ambilSsk: (sumber: SumberSSK, versiTipe?: 'MURNI' | 'PERUBAHAN', versiSeq?: number) =>
    Promise<{ ok: true; rows: SskRow[]; version: number } | { ok: false; message?: string }>;
}

export default function SskTab({
  userId,
  sskRows, setSskRows, activeSumber, setActiveSumber,
  rekeningRows, kelompokBelanja, tahun, canEdit, loadingData, saving, setSaving,
  isLight = false, sskVersi, setSskVersi, pilihVersi, sskVersion, setSskVersion, refetchSsk,
  sskBerubah, sskDasar, setSskDasar, ambilSsk,
}: Props) {
  const { aktif, tema } = useSumberKinerja();
  // ─── Versi list + locked detect ─────────────────────────────────────────
  const kontrolKolom = useKolomTabel('rko', userId, KOLOM_RKO);
  const [showImport,    setShowImport]    = useState(false);
  const [showRiwayat,   setShowRiwayat]   = useState(false);
  const [versiItems,    setVersiItems]    = useState<VersiKinerja[]>([]);
  const [versiLoading,  setVersiLoading]  = useState(false);
  const [confirmCreate, setConfirmCreate] = useState(false);
  const [hanyaBelum,    setHanyaBelum]    = useState(false);
  const [showBulk,      setShowBulk]      = useState(false);
  const [jenisDraft,    setJenisDraft]    = useState<Record<string, JenisKelompokBelanja>>({});
  const [kelompokRek,   setKelompokRek]   = useState<KelompokRekeningRow[]>([]);
  const [kelompokRekSiap, setKelompokRekSiap] = useState(false);
  const [grupTerbuka, setGrupTerbuka] = useState(() => new Set<string>());
  const toggleGrup = useCallback((kunci: string) => {
    setGrupTerbuka(p => {
      const n = new Set(p);
      if (n.has(kunci)) n.delete(kunci); else n.add(kunci);
      return n;
    });
  }, []);

  const muatKelompokRekKeRef = useRef(0);
  const muatKelompokRek = useCallback(async () => {
    const ke = ++muatKelompokRekKeRef.current;
    setKelompokRekSiap(false);
    try {
      const d = await fetchJson<unknown>(`/api/kinerja/kelompok-rekening?tahun=${tahun}&sumber=${activeSumber}`);
      if (ke !== muatKelompokRekKeRef.current) return;
      if (d.ok) {
        setKelompokRek(((d as unknown as { rows?: KelompokRekeningRow[] }).rows) ?? []);
        setKelompokRekSiap(true);
      }
    } catch { /* judul kelompok opsional — tabel RKO tetap jalan tanpanya */ }
  }, [tahun, activeSumber]);
  useEffect(() => {
    let batal = false;
    const keRef = muatKelompokRekKeRef;
    queueMicrotask(() => { if (!batal) void muatKelompokRek(); });
    return () => { batal = true; keRef.current++; };
  }, [muatKelompokRek]);

  const fetchVersiList = useCallback(async () => {
    setVersiLoading(true);
    try {
      const d = await fetchJson<unknown>(`/api/kinerja/ssk/versi-list?tahun=${tahun}&sumber=${activeSumber}`);
      if (d.ok) setVersiItems(((d as unknown as { items: VersiKinerja[] }).items) ?? []);
    } finally { setVersiLoading(false); }
  }, [tahun, activeSumber]);

  useEffect(() => { queueMicrotask(() => fetchVersiList()); }, [fetchVersiList]);

  const activeVersiItem = versiItems.find(i => i.versi_tipe === sskVersi.tipe && i.versi_seq === sskVersi.seq);
  const versiLocked     = !!activeVersiItem?.locked_at;
  const versiTerbaru    = pickVersiAktif(versiItems);
  /** Belum ada versi berbaris sama sekali (mis. tidak dianggarkan di murni) — cermin syarat server. */
  const rkoKosong       = !versiLoading && versiItems.length === 0;
  // Pagu Rencana Aksi pembanding RKO — pita & dialog Buat Perubahan (apakah Renaksi sudah perubahan).
  const bahanPagu = useBahanPaguRenaksi(tahun, sskVersion);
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
  const cTableSubBg  = isLight ? 'rgba(139,92,246,.06)' : 'rgba(12,68,124,.5)';
  const cRowEven     = t.rowEven;
  const cRowOdd      = t.rowOdd;
  const cBoxShadow   = t.shadow;
  const cBorderHair  = isLight ? '1px solid rgba(139,92,246,.08)' : '1px solid rgba(12,68,124,.2)';
  const cPctBg       = isLight ? 'rgba(139,92,246,.04)' : 'rgba(12,68,124,.2)';
  const theme = tema(activeSumber);
  const cGold = isLight ? '#854F0B' : '#FAC775';
  const kelompokById = useMemo(() => new Map(kelompokBelanja.map(k => [k.id, k])), [kelompokBelanja]);
  const kunciDraft = (row: SskRow, idx: number) => row.canonical_id || `${row.uraian_ssk}||${row.uraian}||${idx}`;
  const jenisBaris = (row: SskRow, idx: number): JenisKelompokBelanja | '' => {
    const m = row.kelompok_belanja_id != null ? kelompokById.get(row.kelompok_belanja_id) : null;
    return m?.jenis ?? jenisDraft[kunciDraft(row, idx)] ?? '';
  };
  function ubahJenis(idx: number, jenis: JenisKelompokBelanja | '') {
    const k = kunciDraft(sskRows[idx], idx);
    setJenisDraft(p => {
      if (!jenis) { const sisa = { ...p }; delete sisa[k]; return sisa; }
      return { ...p, [k]: jenis };
    });
    setSskRows(p => p.map((r, i) => {
      if (i !== idx) return r;
      const m = r.kelompok_belanja_id != null ? kelompokById.get(r.kelompok_belanja_id) : null;
      if (!jenis || (m && m.jenis !== jenis)) return { ...r, kelompok_belanja_id: null };
      return r;
    }));
  }
  function ubahSubJenis(idx: number, id: number | null) {
    setSskRows(p => p.map((r, i) => (i === idx ? { ...r, kelompok_belanja_id: id } : r)));
    if (id != null) {
      const m = kelompokById.get(id);
      if (m) setJenisDraft(p => ({ ...p, [kunciDraft(sskRows[idx], idx)]: m.jenis }));
    }
  }

  function terapkanBulkKelompok(id: number, indeks: number[]) {
    const dipilih = new Set(indeks);
    const kunci = new Set(indeks.map(i => (sskRows[i] ? kunciDraft(sskRows[i], i) : '')).filter(Boolean));
    const nama = kelompokById.get(id)?.nama ?? 'Sub-jenis';
    setSskRows(p => p.map((r, i) => (dipilih.has(i) ? { ...r, kelompok_belanja_id: id } : r)));
    setJenisDraft(p => {
      const sisa = { ...p };
      for (const k of kunci) delete sisa[k];
      return sisa;
    });
    setShowBulk(false);
    toast.success(`${nama} dipasang ke ${indeks.length} baris di layar — tekan Simpan Semua untuk menyimpan.`);
  }

  // ─── Handlers ────────────────────────────────────────────────────────────

  /**
   * Snapshot yang jadi asal isi layar — ikut body Simpan, berhenti di detail
   * audit. WAJIB dilepas di SETIAP jalur lain yang mengganti isi tabel, dan
   * sesudah Simpan berhasil: kalau tertinggal, simpan berikutnya mengaku
   * pulihan padahal bukan.
   */
  const asalPulihkanRef = useRef<{ id: number; disimpan_pada: string } | null>(null);

  function injectRekening() {
    asalPulihkanRef.current = null;
    const existingKeys = new Set(sskRows.map(r => `${r.uraian_ssk}||${r.uraian}`));
    const toInject = rekeningRows
      .filter(r => r.uraian.trim())
      .filter(r => !existingKeys.has(`${r.uraian_ssk||''}||${r.uraian}`))
      .map(r => {
        // Inject menyalin angka & kelompok rekening; pagu RKO = Jumlah (terkunci).
        const angka = normalAngkaRekening({
          kelompok_rekening_id: r.kelompok_rekening_id ?? null,
          volume: r.volume ?? null, satuan: r.satuan ?? null,
          harga_satuan: r.harga_satuan ?? null, jumlah: r.jumlah, jumlah_manual: r.jumlah_manual,
        });
        const months = emptyMonths();
        return {
          uraian_ssk:   r.uraian_ssk  || '',
          uraian:       r.uraian,
          program:      r.program     || '',
          kegiatan:     r.kegiatan    || '',
          subkegiatan:  r.subkegiatan || '',
          kelompok_belanja_id: null,
          ...angka,
          pagu:         angka.jumlah,
          months, ...hitungTurunanRko(angka.jumlah, months),
        };
      });
    if (toInject.length === 0) {
      toast.error('Semua rekening sudah ada di tabel SSK ini');
      return;
    }
    setSskRows(p => [...p, ...toInject]);
    toast.success(`${toInject.length} rekening berhasil diinjeksi`);
  }

  /**
   * Nol-kan / Aktifkan — mengubah ISI LAYAR saja. Yang menulis tetap tombol
   * Simpan, jadi pagar `locked_at` dan gembok optimistik berlaku otomatis dan
   * tidak ada jalur tulis kedua yang bisa ditimpa balik oleh Simpan sesudahnya.
   */
  async function toggleNolkan(idx: number) {
    if (versiLocked) return;
    const row = sskRows[idx];
    const nama = (row.uraian || row.uraian_ssk || 'baris ini').slice(0, 60);

    if (sudahDinolkan(row)) {
      const lanjut = await confirmDialog({
        title:   'Aktifkan kembali item ini?',
        message: `"${nama}" akan aktif lagi.\n\n`
          + 'Pagu dan target bulanannya TETAP NOL — angka lamanya tidak dikembalikan. '
          + 'Isi ulang lalu tekan Simpan Semua.',
        confirmLabel: 'Aktifkan',
        cancelLabel:  'Batal',
        variant:      'warning',
      });
      if (!lanjut) return;
      setSskRows(p => aktifkanBaris(p, idx));
      toast.success('Item diaktifkan — pagu & target masih nol, isi lalu Simpan.');
      return;
    }

    const lanjut = await confirmDialog({
      title:   'Nol-kan item ini?',
      message: `Pagu dan seluruh target bulanan "${nama}" akan jadi nol, `
        + 'tapi rekeningnya TETAP ADA di versi ini.\n\n'
        + 'Bedanya dengan menghapus: baris realisasi yang menunjuk item ini tidak kehilangan '
        + 'pagu sebagai pembagi, jadi angkanya tetap ikut dihitung.\n\n'
        + 'Belum tersimpan sampai Anda menekan Simpan Semua.',
      confirmLabel: 'Nol-kan',
      cancelLabel:  'Batal',
      variant:      'warning',
    });
    if (!lanjut) return;
    setSskRows(p => nolkanBaris(p, idx));
    toast.success('Target dinol-kan — belum tersimpan, tekan Simpan Semua.');
  }

  /**
   * A1: baris SSK yang sudah dirujuk realisasi tidak boleh lenyap tanpa ada yang
   * tahu apa yang ikut lepas. Menghapusnya membuat `canonical_id`-nya hilang dari
   * versi ini, dan setiap baris realisasi yang menunjuknya jadi YATIM — pagu 0,
   * target 0, dan `pagarReplace` tidak menyalak karena jumlah barisnya cuma turun
   * satu.
   *
   * Bukan diblokir buntu: menghapus item salah ketik yang belum dipakai itu
   * pekerjaan sah. Yang salah "hapus tanpa ada yang tahu", bukan "boleh hapus".
   */
  async function deleteSskRow(idx: number) {
    if (versiLocked) return;
    const row = sskRows[idx];
    const buang = () => setSskRows(p => p.filter((_, i) => i !== idx));

    // Belum tersimpan → tidak ada yang bisa merujuknya. Langsung buang.
    if (!perluPeriksaHapus(row)) { buang(); return; }

    let d: { ok?: boolean; deletable?: boolean; count?: number; nominal?: number; message?: string };
    try {
      const res = await fetch(
        `/api/kinerja/ssk/check-deletable?tahun=${tahun}&canonical_id=${encodeURIComponent(row.canonical_id!)}`);
      d = await res.json();
      if (!res.ok || !d?.ok) throw new Error(d?.message || 'gagal');
    } catch {
      // DIBATALKAN, bukan diteruskan. Meneruskan dengan asumsi "mungkin aman"
      // adalah cara pagar ini kehilangan gunanya justru di hari tersibuk.
      toast.error('Belum bisa memastikan item ini dipakai realisasi atau tidak — penghapusan dibatalkan. Coba lagi sebentar lagi.');
      return;
    }

    if (d.deletable) { buang(); return; }

    const nama = (row.uraian || row.uraian_ssk || 'baris ini').slice(0, 60);
    const lanjut = await confirmDialog({
      title:   'Hapus item yang sudah punya realisasi?',
      message: pesanHapusSsk(nama, { count: d.count ?? 0, nominal: d.nominal ?? 0 }),
      confirmLabel: 'Hapus saja',
      cancelLabel:  'Batal',
      variant:      'danger',
    });
    if (!lanjut) return;
    buang();
  }

  // Rumus turunan dipusatkan di `hitungTurunanRko` — sebelumnya ditulis dua kali
  // di berkas ini, dan impor RKO akan jadi salinan ketiga.
  // Pagu RKO terkunci ke Jumlah: rincian dinormalkan, pagu = jumlah, turunan dihitung ulang.
  function ubahRincian(idx: number, patch: Partial<Pick<SskRow, 'volume' | 'satuan' | 'harga_satuan' | 'jumlah' | 'jumlah_manual'>>) {
    setSskRows(p => p.map((r, i) => {
      if (i !== idx) return r;
      const calon = { ...r, ...patch };
      const angka = normalAngkaRekening({
        kelompok_rekening_id: r.kelompok_rekening_id ?? null,
        volume: calon.volume ?? null, satuan: calon.satuan ?? null,
        harga_satuan: calon.harga_satuan ?? null, jumlah: calon.jumlah, jumlah_manual: calon.jumlah_manual === true,
      });
      const pagu = angka.jumlah;
      return { ...calon, ...angka, pagu, ...hitungTurunanRko(pagu, r.months) };
    }));
  }

  function updateSskMonth(idx: number, m: MonthKey, val: number) {
    setSskRows(p => p.map((r,i) => {
      if (i !== idx) return r;
      const months = { ...r.months, [m]: val };
      return { ...r, months, ...hitungTurunanRko(r.pagu, months) };
    }));
  }

  /**
   * Muat snapshot ke layar. TIDAK menulis apa pun — Simpan tetap tombol biasa.
   * Riwayatnya per (tahun, sumber, versi), jadi yang dimuat pasti milik versi
   * yang sedang dibuka; tidak ada snapshot versi lain yang bisa nyasar ke sini.
   */
  function pulihkanSsk(isi: unknown[], version: number | null, item: { id: number; disimpan_pada: string }) {
    // Dibatalkan, bukan diteruskan dengan 0 — angka gembok yang salah membuat
    // Simpan berikutnya ditolak "diubah orang lain", konflik yang tidak terjadi.
    if (typeof version !== 'number') {
      toast.error('Angka kunci versi tidak terbaca, jadi pemulihan dibatalkan. Coba lagi sebentar lagi.');
      return;
    }
    // Kelompok yang sudah dihapus setelah snapshot dibuat tidak boleh ikut kembali:
    // id basi membuat Simpan ditolak 400 walau di layar tampak "Tanpa kelompok".
    const bersih = bersihkanKelompokRekening(
      isi as SskRow[],
      kelompokRekSiap ? new Set(kelompokRek.map(k => k.id)) : null,
    );
    setSskRows(bersih.rows);
    setSskVersion(version);
    asalPulihkanRef.current = { id: item.id, disimpan_pada: item.disimpan_pada };
    toast.success(`${isi.length} baris dimuat ke layar — belum tersimpan, periksa lalu tekan Simpan.`
      + (bersih.dilepas > 0 ? ` ${bersih.dilepas} baris memakai kelompok yang sudah dihapus sehingga dilepas.` : ''));
  }

  /**
   * 409 VERSION_CONFLICT: orang lain menyimpan versi RKO yang sama sementara layar ini
   * diketik. Dulu layar langsung dimuat ulang dan ketikannya terbuang. Kini ketikan
   * (layar vs dasar) dipasang di atas isi terbaru (lib/kinerja/bentrok-ssk.ts); sel yang
   * diubah dua orang dengan angka berbeda ditanyakan. Tetap BERHENTI DI FORM (L78);
   * angka kunci dari muatan terbaru (L77). Cermin `gabungSesudahBentrok` Realisasi.
   */
  async function gabungSesudahBentrok(d409: { oleh?: string | null; pada?: string | null }) {
    const h = await ambilSsk(activeSumber, sskVersi.tipe, sskVersi.seq);
    if (!h.ok) {
      toast.error(`RKO ${activeSumber} ${versiLabel} sudah diubah pengguna lain, dan isi terbarunya gagal dimuat. `
        + 'Ketikan Anda masih di layar — coba Simpan lagi sebentar lagi.', { duration: 9000 });
      return;
    }
    const g = gabungBentrokSsk(sskDasar, sskRows, h.rows);
    const orangLain = jumlahSskBerubah(sskDasar, h.rows);
    const siapa = d409.oleh ? `${d409.oleh}${d409.pada ? ` (${d409.pada})` : ''}` : 'Pengguna lain';
    const bagian = [`${siapa} menyimpan RKO ${activeSumber} ${versiLabel} sementara Anda mengetik`
      + (orangLain > 0 ? ` — ${orangLain} baris berubah.` : '.')];
    if (g.dipasang > 0) bagian.push(`Ketikan Anda (${g.dipasang} baris) sudah dipasang di atas data terbaru dan BELUM tersimpan. Periksa, lalu tekan Simpan lagi.`);
    if (g.tidakBisa.length > 0) {
      const sebab = {
        hilang:              'barisnya sudah dihapus orang lain',
        'diubah-orang-lain': 'Anda menghapusnya, tapi orang lain baru mengubahnya — barisnya dipertahankan',
      } as const;
      bagian.push(`Tidak bisa dipasang: ${g.tidakBisa.slice(0, 5).map(x => `${x.label} (${sebab[x.alasan]})`).join('; ')}`
        + (g.tidakBisa.length > 5 ? `; dan ${g.tidakBisa.length - 5} lainnya.` : '.'));
    }
    let rows = g.rows;
    if (g.bentrok.length > 0) {
      const namaKelompok = (id: number) => kelompokById.get(id)?.nama ?? ('#' + id);
      const namaKelompokRekening = (id: number) => kelompokRek.find(k => k.id === id)?.nama ?? ('#' + id);
      const daftar = g.bentrok.slice(0, 8).map(b => kalimatSelBentrokSsk(b, fmtNum, namaKelompok, namaKelompokRekening)).join('\n');
      const pakaiSaya = await confirmDialog({
        title:   'Angka yang sama diubah dua orang',
        message: `${bagian.join('\n\n')}\n\n${g.bentrok.length} sel diubah Anda DAN orang lain dengan angka berbeda:\n${daftar}`
          + (g.bentrok.length > 8 ? `\n• dan ${g.bentrok.length - 8} lainnya` : ''),
        confirmLabel: 'Pakai angka saya',
        cancelLabel:  'Pakai angka tersimpan',
        variant:      'warning',
      });
      rows = terapkanPilihanBentrokSsk(rows, g.bentrok, pakaiSaya ? 'saya' : 'tersimpan');
      if (pakaiSaya || g.dipasang > 0) {
        toast.info(`${pakaiSaya ? 'Angka Anda dipasang' : 'Angka tersimpan dipertahankan; ketikan Anda yang lain tetap di layar'} — `
          + 'belum tersimpan, tekan Simpan lagi.', { duration: 7000 });
      }
    } else {
      toast.warning(bagian.join(' '), { duration: 12000 });
    }
    // Rincian yang dipasang dari bentrok bisa mengubah volume/harga/lumpsum — normalkan
    // ulang supaya pagu tetap terkunci ke Jumlah sebelum turunan bulan dihitung.
    setSskRows(rows.map(r => {
      const angka = normalAngkaRekening({
        kelompok_rekening_id: r.kelompok_rekening_id ?? null,
        volume: r.volume ?? null, satuan: r.satuan ?? null,
        harga_satuan: r.harga_satuan ?? null, jumlah: r.jumlah, jumlah_manual: r.jumlah_manual === true,
      });
      const pagu = angka.jumlah;
      return { ...r, ...angka, pagu, ...hitungTurunanRko(pagu, r.months) };
    }));
    setSskDasar(h.rows);
    setSskVersion(h.version);
    fetchVersiList();
  }

  async function saveSsk(force = false, setujuBulanTertutup = false, alasanPagu: string | null = null) {
    if (versiLocked) { toast.error(`Versi ${versiLabel} sudah dikunci, tidak bisa diubah.`); return; }
    setSaving(true);
    try {
      const d = await fetchJson<unknown>('/api/kinerja/ssk', {
        method: 'PUT',
        body: JSON.stringify({
          tahun, sumber: activeSumber, rows: sskRows,
          versi_tipe: sskVersi.tipe, versi_seq: sskVersi.seq,
          expected_version: sskVersion, // V3-6 optimistic lock
          force,
          setuju_bulan_tertutup: setujuBulanTertutup,
          alasan_pagu_renaksi: alasanPagu ?? undefined,
          asal_pulihkan: asalPulihkanRef.current ?? undefined,
        }),
      });
      if (d.ok) {
        toast.success(`Tersimpan ${(d as unknown as { saved: number }).saved} baris SSK ${versiLabel}`);
        setSskDasar(sskRows);
        // Refetch versi-list + rows (sinkron baseline version terbaru)
        fetchVersiList();
        refetchSsk();
        // Sudah tercatat di audit simpan ini; simpan berikutnya bukan lagi pulihan.
        asalPulihkanRef.current = null;
      } else if ((d as unknown as { code?: string }).code === 'VERSION_CONFLICT') {
        await gabungSesudahBentrok(d as unknown as { oleh?: string | null; pada?: string | null });
      } else if ((d as unknown as { code?: string }).code === 'VERSI_TERKUNCI') {
        // "Buat Perubahan" orang lain terselip saat layar ini diketik. Ketikannya SENGAJA
        // tetap di layar — memuat ulang di sini membuangnya tanpa jalan kembali.
        toast.error(`Versi ${versiLabel} baru saja dikunci — sudah ada versi Perubahan yang lebih baru. `
          + 'Isian di layar BELUM tersimpan dan tidak bisa disimpan ke versi ini. Unduh Excel dulu bila perlu, '
          + 'lalu buka versi Perubahan terbaru dan masukkan lagi di sana.', { duration: 15000 });
        fetchVersiList();
      } else if ((d as unknown as { code?: string }).code === 'PENURUNAN_DRASTIS') {
        const ok = await konfirmasiPenurunan(`SSK ${activeSumber} ${versiLabel}`, d as unknown as JawabanPagar);
        if (ok) { setSaving(false); await saveSsk(true, setujuBulanTertutup, alasanPagu); return; }
      } else if (paguTerlampaui(d)) {
        // Ketikan tetap di layar bila dibatalkan — pitanya sudah menyebut sub kegiatan yang lewat.
        const alasan = await tanyaAlasanPagu(d, 'rko');
        if (alasan) { setSaving(false); await saveSsk(force, setujuBulanTertutup, alasan); return; }
      } else if ((d as unknown as { code?: string }).code === 'TARGET_BULAN_TERTUTUP') {
        // Peringatan, bukan penolakan: koreksi RKO itu sah, tapi laporan bulan yang
        // realisasinya sudah ditutup ikut bergeser bila versi ini jadi pembanding.
        const ok = await confirmDialog({
          title:        'Target bulan yang sudah ditutup ikut berubah',
          message:      `${d.message}\n\nTetap simpan?`,
          confirmLabel: 'Tetap simpan',
          cancelLabel:  'Batal',
          variant:      'warning',
        });
        if (ok) { setSaving(false); await saveSsk(force, true, alasanPagu); return; }
      } else toast.error(d.message || 'Gagal menyimpan');
    } finally { setSaving(false); }
  }

  async function createPerubahan() {
    setConfirmCreate(false);
    try {
      const d = await fetchJson<unknown>('/api/kinerja/ssk/perubahan', {
        method: 'POST',
        body: JSON.stringify({
          tahun, sumber: activeSumber,
          from_versi_tipe: sskVersi.tipe, from_versi_seq: sskVersi.seq,
        }),
      });
      if (d.ok) {
        const { new_versi_seq: newSeq, copied } = d as unknown as { new_versi_seq: number; copied: number };
        if (copied > 0) toast.success(`PERUBAHAN-${newSeq} dibuat. ${versiLabel} dikunci.`);
        // Versi baru "ada" begitu punya baris — sebelum Simpan pertama, muat ulang halaman
        // memulangkan layar ke MURNI. Tanpa kalimat terakhir orang mengira Perubahan-nya hilang.
        else toast.success(`PERUBAHAN-${newSeq} disiapkan. RKO ${activeSumber} murni kosong, jadi tidak ada yang disalin. `
          + 'Isi lewat Inject Rekening atau Import, lalu Simpan — versi ini baru tercatat sesudah disimpan.', { duration: 12000 });
        setSskVersi({ tipe: 'PERUBAHAN', seq: newSeq });
        await fetchVersiList();
        refetchSsk();
      } else if ((d as unknown as { code?: string }).code === 'VERSI_BENTROK') {
        // A6: dua "Buat Perubahan" berbarengan, yang kalah ditolak `uq_ks_canonical_versi`.
        // Daftar versi di layar SUDAH basi begitu itu terjadi, jadi disegarkan di
        // sini — menyuruh orang "muat ulang halaman" untuk sesuatu yang bisa kita
        // kerjakan sendiri itu melempar pekerjaan.
        toast.error(
          `${d.message} Daftar versinya disegarkan — periksa dulu, baru buat lagi kalau memang perlu.`,
          { duration: 9000 },
        );
        await fetchVersiList();
        refetchSsk();
      } else toast.error(d.message || 'Gagal membuat versi baru');
    } catch { toast.error('Gagal membuat versi baru'); }
  }

  // Drive menyimpan RKO versi terbaru + RKO Murni (bila sudah ada Perubahan); versi Perubahan antara tidak disalin.
  const kunciDriveRko = versiTerbaru && versiTerbaru.versi_tipe === sskVersi.tipe && versiTerbaru.versi_seq === sskVersi.seq
    ? `kinerja:${tahun}:rko:${activeSumber}`
    : sskVersi.tipe === 'MURNI' ? `kinerja:${tahun}:rko-murni:${activeSumber}` : null;
  const labelEkspor = labelSumber(activeSumber, aktif);
  const doExportSskExcel = () => exportSskExcel({ rows: sskRows, sumber: activeSumber, tahun, versi: versiLabel, kelompokBelanja, kelompokRekening: kelompokRek, label: labelEkspor });
  const doExportSskPdf   = () => exportSskPdf  ({ rows: sskRows, sumber: activeSumber, tahun, versi: versiLabel, kelompokBelanja, kelompokRekening: kelompokRek, label: labelEkspor });

  // ─── Render ──────────────────────────────────────────────────────────────
  const thStyle: React.CSSProperties = { padding:'8px 10px', borderBottom:`2px solid ${cBorder}`, fontWeight:700, fontSize:'10px', textTransform:'uppercase', letterSpacing:'.04em', color: isLight?'#5B21B6':'#E6F1FB', whiteSpace:'nowrap', verticalAlign:'bottom' };
  const thSub:   React.CSSProperties = { padding:'5px 6px', borderBottom:`2px solid ${cBorder}`, borderTop:`1px solid ${cBorder}`, fontWeight:700, fontSize:'9px', color:cTextSub, whiteSpace:'nowrap', textAlign:'center' };
  const tdBase:  React.CSSProperties = { padding:'5px 8px', borderBottom:cBorderHair, color:cTextPrimary, verticalAlign:'middle' };
  const tdRight: React.CSSProperties = { ...tdBase, textAlign:'right' };
  const tdCenter:React.CSSProperties = { ...tdBase, textAlign:'center', color:cTextSub };
  const inputNum:React.CSSProperties = { border:`1px solid ${cInputBorder}`, borderRadius:'6px', padding:'3px 6px', fontSize:'11px', color:cTextPrimary, background:cSurface, outline:'none', width:'90px', textAlign:'right' };
  const selKelompok:React.CSSProperties = { border:`1px solid ${cInputBorder}`, borderRadius:'6px', padding:'3px 6px', fontSize:'11px', color:cTextPrimary, background:cSurface, outline:'none', width:'100%', minWidth:'120px' };
  const belum = sskRows.filter(r => r.kelompok_belanja_id == null);
  const belumPagu = belum.reduce((s, r) => s + (r.pagu || 0), 0);
  const saranSatuanSsk = saranSatuan(sskRows);
  // Kelompok Rekening jadi baris judul + total di tabel (Opsi UI 1); "Tanpa kelompok" di bawah.
  const barisGrup = kelompokkanRekening(sskRows.map((row, idx) => ({ ...row, idx })), kelompokRek)
    .map(g => {
      const anak = g.anak.filter(a => !hanyaBelum || a.kelompok_belanja_id == null);
      return { ...g, anak, ringkas: totalKelompokRko(anak) };
    })
    .filter(g => g.anak.length > 0);
  const kolomTotal = KOLOM_RKO
    .filter(k => k.id !== 'aksi' && kontrolKolom.tampil(k.id))
    .reduce((n, k) => n + (/^b\d+$/.test(k.id) ? 2 : 1), 0) + (canEdit ? 1 : 0);
  const kolomKiriTampil = ['no', 'program', 'uraian_ssk', 'jenis', 'sub_jenis', 'rekening', 'volume', 'satuan', 'harga']
    .filter(kontrolKolom.tampil).length;

  return (
    <div style={{ padding:'20px' }}>
      {/* Sumber tabs */}
      <PillTabGroup isLight={isLight} ariaLabel="Sumber data" style={{ marginBottom:'16px' }}>
        {aktif.map(s => (
          <PillTab key={s.kode} active={activeSumber === s.kode} isLight={isLight} onClick={() => setActiveSumber(s.kode)}>
            {s.nama || s.kode}
          </PillTab>
        ))}
      </PillTabGroup>

      {/* Toolbar */}
      {canEdit && (
        <div style={{ background:cSurfaceForm, border:`1px solid ${cBorder}`, borderRadius:'12px', padding:'12px 16px', marginBottom:'14px', display:'flex', flexWrap:'wrap', gap:'8px', alignItems:'center', justifyContent:'space-between' }}>
          <div style={{ fontSize:'13px', fontWeight:700, color:cTextPrimary, display:'flex', flexWrap:'wrap', alignItems:'center', gap:'10px' }}>
            <span>
              <Table size="1em" style={{ marginRight:'6px', color:theme.color, display:'inline', verticalAlign:'-0.125em' }} />
              {theme.label} — {tahun}
            </span>
            <VersiPickerKinerja
              value={sskVersi}
              items={versiItems}
              loading={versiLoading}
              onChange={v => pilihVersi(v)}
              onCreatePerubahan={() => {
                // Buat Perubahan menyalin isi TERSIMPAN. Suntingan yang belum disimpan
                // tidak ikut tersalin, lalu terbuang saat layar pindah ke versi baru — dan
                // versi ini sudah terkunci, jadi tidak bisa disimpan lagi ke sana.
                if (sskBerubah > 0) {
                  // RKO kosong: menyuruh "Simpan dulu" mendorong anggaran Perubahan masuk ke MURNI.
                  toast.error(rkoKosong
                    ? `Ada ${sskBerubah} baris RKO ${versiLabel} yang belum disimpan. Kalau ini anggaran Perubahan, buang dulu `
                      + 'isiannya (muat ulang halaman), Buat Perubahan, lalu isi di PERUBAHAN-1. Kalau memang anggaran murni, Simpan di sini.'
                    : `Ada ${sskBerubah} baris RKO ${versiLabel} yang belum disimpan. Buat Perubahan menyalin isi yang `
                      + 'TERSIMPAN, jadi suntingan itu tidak akan ikut. Simpan dulu, baru buat Perubahan.', { duration: 12000 });
                  return;
                }
                setConfirmCreate(true);
              }}
            />
            <span style={{ fontSize:'11px', fontWeight:500, color:cTextSub }}>{sskRows.length} baris</span>
            <span style={{ fontSize:'11px', fontWeight:700, color: belum.length > 0 ? (isLight?'#854F0B':'#FAC775') : cTextSub }}>
              {belum.length} baris belum dikelompokkan (Rp {fmtNum(belumPagu)})
            </span>
            <button onClick={() => setHanyaBelum(v => !v)}
              style={{ padding:'3px 10px', borderRadius:'999px', border:`1px solid ${hanyaBelum ? theme.color : cBorder}`, background: hanyaBelum ? theme.color : 'transparent', color: hanyaBelum ? '#fff' : cTextSub, fontSize:'10px', fontWeight:700, cursor:'pointer' }}>
              {hanyaBelum ? 'Tampilkan semua' : 'Hanya belum dikelompokkan'}
            </button>
            {sskBerubah > 0 && (
              <span style={{ fontSize:'11px', fontWeight:700, color: isLight?'#854F0B':'#FAC775' }}>
                · {sskBerubah} baris belum tersimpan
              </span>
            )}
            {versiLocked && (
              <span style={{ fontSize:'10px', fontWeight:700, color:'#B45309', background:'rgba(245,158,11,.15)', padding:'2px 8px', borderRadius:'6px', border:'1px solid rgba(245,158,11,.4)' }}>
                <Lock size="1em" style={{ marginRight:'4px', display:'inline', verticalAlign:'-0.125em' }} /> TERKUNCI (read-only)
              </span>
            )}
          </div>
          <div style={{ display:'flex', gap:'6px', flexWrap:'wrap' }}>
            <Tip label={versiLocked ? 'Versi terkunci' : 'Pasang satu sub-jenis ke banyak baris sekaligus'}>
              <PrimaButton variant="purple" iconLeft={<ListPlus size={14} />} onClick={() => setShowBulk(true)} disabled={versiLocked}>
                Kelompok Massal
              </PrimaButton>
            </Tip>
            <Tip label={versiLocked ? 'Versi terkunci' : 'Inject dari Master Rekening'}><PrimaButton variant="primary" iconLeft={<Download size={14} />}
              onClick={injectRekening} disabled={versiLocked}>
              Inject Rekening
            </PrimaButton></Tip>
            <Tip label={versiLocked ? 'Versi terkunci' : 'Isi dari berkas Excel RKO'}><PrimaButton variant="purple" iconLeft={<Upload size={14} />}
              onClick={() => setShowImport(true)} disabled={versiLocked}>
              Import
            </PrimaButton></Tip>
            <Tip label="Foto tiap klik Simpan — muat salah satunya kembali ke layar"><PrimaButton variant="ghost" iconLeft={<History size={14} />}
              onClick={() => setShowRiwayat(true)}>
              Riwayat Simpan
            </PrimaButton></Tip>
            <Tip label={versiLocked ? 'Versi terkunci, tidak bisa disimpan' : ''}><PrimaButton menulis variant="success" iconLeft={<Save size={14} />}
              onClick={() => saveSsk()} disabled={saving || versiLocked}>
              {saving ? 'Menyimpan...' : 'Simpan Semua'}
            </PrimaButton></Tip>
            <DownloadButton variant="excel" label="Excel" onClick={doExportSskExcel} />
            <DownloadButton variant="pdf" label="PDF" onClick={doExportSskPdf} />
            <BukaDiDrive kunci={kunciDriveRko} />
          </div>
        </div>
      )}
      {showImport && (
        <ImportRkoModal
          tahun={tahun}
          sumber={activeSumber}
          versiLabel={versiLabel}
          rowsSekarang={sskRows}
          rekeningRows={rekeningRows}
          kelompokRekening={kelompokRek}
          isLight={isLight}
          onApply={(rows) => {
            asalPulihkanRef.current = null;
            setSskRows(rows);
            toast.success(`${rows.length} baris masuk ke tabel — periksa lalu klik Simpan Semua`);
          }}
          onClose={() => setShowImport(false)}
        />
      )}

      {showBulk && (
        <BulkKelompokModal rows={sskRows} kelompok={kelompokBelanja} isLight={isLight}
          onTerapkan={terapkanBulkKelompok} onClose={() => setShowBulk(false)} />
      )}

      {showRiwayat && (
        <RiwayatSimpanModal jenis="SSK" tahun={tahun} sumber={activeSumber}
          versiTipe={sskVersi.tipe} versiSeq={sskVersi.seq}
          barisSekarang={sskRows.length} isLight={isLight}
          onPulihkan={pulihkanSsk} onClose={() => setShowRiwayat(false)} />
      )}


      {!loadingData && (
        <PaguRenaksiPita tahun={tahun} tab={activeSumber} rows={sskRows} bahan={bahanPagu} versiTipe={sskVersi.tipe}
          layarTerbaru={!versiLocked && !!versiTerbaru && versiTerbaru.versi_tipe === sskVersi.tipe && versiTerbaru.versi_seq === sskVersi.seq}
          isLight={isLight} />
      )}

      <div style={{ display:'flex', justifyContent:'flex-end', marginBottom:'8px' }}>
        <TombolKolom kontrol={kontrolKolom} kolom={canEdit ? KOLOM_RKO : KOLOM_RKO.filter(k => k.id !== 'aksi')} isLight={isLight} />
      </div>

      {/* Tabel SSK — wide, horizontal scroll */}
      {loadingData ? (
        <TableSkeleton rows={6} cols={8} />
      ) : (
        <div className="kinerja-tabel-scroll" style={{ background:cSurface, border:`1px solid ${cBorder}`, borderRadius:'12px', boxShadow:cBoxShadow }}>
          <datalist id="ssk-satuan-saran">
            {saranSatuanSsk.map(s => <option key={s} value={s} />)}
          </datalist>
          <table style={{ minWidth:'max-content', borderCollapse:'collapse', fontSize:'11px' }}>
            <thead>
              <tr style={{ background:cTableHeadBg }}>
                <th rowSpan={2} style={thStyle}>No</th>
                {kontrolKolom.tampil('program') && <th rowSpan={2} style={{ ...thStyle, minWidth:'220px' }}>Program / Kegiatan / Sub Kegiatan</th>}
                {kontrolKolom.tampil('uraian_ssk') && <th rowSpan={2} style={{ ...thStyle, minWidth:'150px' }}>Uraian SSK</th>}
                {kontrolKolom.tampil('jenis') && <th rowSpan={2} style={{ ...thStyle, minWidth:'130px' }}>Jenis Belanja</th>}
                {kontrolKolom.tampil('sub_jenis') && <th rowSpan={2} style={{ ...thStyle, minWidth:'170px' }}>Sub-jenis Belanja</th>}
                <th rowSpan={2} style={{ ...thStyle, minWidth:'200px' }}>Rekening Belanja</th>
                {kontrolKolom.tampil('volume') && <th rowSpan={2} style={{ ...thStyle, minWidth:'60px', textAlign:'right' }}>Volume</th>}
                {kontrolKolom.tampil('satuan') && <th rowSpan={2} style={{ ...thStyle, minWidth:'82px' }}>Satuan</th>}
                {kontrolKolom.tampil('harga') && <th rowSpan={2} style={{ ...thStyle, minWidth:'110px', textAlign:'right' }}>Harga Satuan</th>}
                {kontrolKolom.tampil('jumlah') && <th rowSpan={2} style={{ ...thStyle, minWidth:'140px', textAlign:'right' }}>Jumlah = Pagu (Rp)</th>}
                {MONTH_SHORT.map((m, i) => !kontrolKolom.tampil(`b${i + 1}`) ? null : (
                  <th key={m} colSpan={2} style={{ ...thStyle, textAlign:'center', color:theme.color }}>{m}</th>
                ))}
                {kontrolKolom.tampil('total') && <th rowSpan={2} style={{ ...thStyle, minWidth:'150px', textAlign:'right' }}>Total (Rp)</th>}
                {kontrolKolom.tampil('total_pct') && <th rowSpan={2} style={{ ...thStyle, minWidth:'70px' }}>Total %</th>}
                {canEdit && <th rowSpan={2} className="kinerja-th-aksi" style={{ ...thStyle, minWidth:'92px', position:'sticky', right:0, background: isLight?'rgba(255,255,255,.95)':'rgba(4,44,83,.95)', zIndex:2 }}>Aksi</th>}
              </tr>
              <tr style={{ background:cTableSubBg }}>
                {/* Garis per sisi, bukan `borderColor` di atas shorthand thSub: campuran itu memicu
                    peringatan React saat tema berganti dan bisa salah gambar sesudah render ulang. */}
                {MONTH_SHORT.map((m, i) => {
                  if (!kontrolKolom.tampil(`b${i + 1}`)) return null;
                  const garis = { borderBottom: `2px solid ${theme.color}`, borderTop: `1px solid ${theme.color}` };
                  return [
                    <th key={`${m}-f`} style={{ ...thSub, ...garis }}>Fisik (Rp)</th>,
                    <th key={`${m}-p`} style={{ ...thSub, ...garis, color:cTextSub, background:cPctBg }}>% <span style={{ fontSize:'8px', fontWeight:500 }}>otomatis</span></th>,
                  ];
                })}
              </tr>
            </thead>
            <tbody>
              {sskRows.length === 0 && (
                <tr><td colSpan={kolomTotal} style={{ padding:'32px', textAlign:'center', color:cTextSub }}>
                  Belum ada data SSK. {canEdit && 'Klik "Inject Rekening" untuk tarik item dari Master Rekening.'}
                </td></tr>
              )}
              {barisGrup.map(g => {
                const kunciGrup = String(g.id ?? 'tanpa');
                const tertutup = !grupTerbuka.has(kunciGrup);
                return (
                <Fragment key={kunciGrup}>
                {/* Baris judul kelompok: judul di kolom kiri, angka sejajar kolom masing-masing. */}
                <tr style={{ background:cTableSubBg, borderTop:`2px solid ${theme.color}` }}>
                  <td colSpan={kolomKiriTampil} style={{ ...tdBase, padding:'6px 10px', background:cTableSubBg, borderTop:`2px solid ${theme.color}` }}>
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
                  {kontrolKolom.tampil('jumlah') && (
                    <td style={{ ...tdRight, fontWeight:800, color:cTextPrimary, background:cTableSubBg, borderTop:`2px solid ${theme.color}` }}>{fmtNum(g.ringkas.pagu)}</td>
                  )}
                  {MONTHS_KEYS.map((m, i) => !kontrolKolom.tampil(`b${i + 1}`) ? null : [
                    <td key={`g-${kunciGrup}-${m}-f`} style={{ ...tdRight, fontWeight:700, background:cTableSubBg, borderTop:`2px solid ${theme.color}` }}>{fmtNum(g.ringkas.months[m] || 0)}</td>,
                    <td key={`g-${kunciGrup}-${m}-p`} style={{ ...tdRight, fontWeight:600, color:cTextSub, background:cPctBg, borderTop:`2px solid ${theme.color}`, fontSize:'11px' }}>{tulisPersen(g.ringkas.months_pct[m] || 0)}</td>,
                  ])}
                  {kontrolKolom.tampil('total') && (
                    <td style={{ ...tdRight, fontWeight:800, color:cTextPrimary, background:cTableSubBg, borderTop:`2px solid ${theme.color}` }}>{fmtNum(g.ringkas.total)}</td>
                  )}
                  {kontrolKolom.tampil('total_pct') && (
                    <td style={{ ...tdRight, fontWeight:800, background:cTableSubBg, borderTop:`2px solid ${theme.color}`, color: g.ringkas.total_pct >= 100 ? '#16a34a' : g.ringkas.total_pct >= 50 ? '#f59e0b' : '#dc3545' }}>
                      {tulisPersen(g.ringkas.total_pct)}
                    </td>
                  )}
                  {canEdit && (
                    <td style={{ ...tdCenter, background:cTableSubBg, borderTop:`2px solid ${theme.color}`, position:'sticky', right:0, zIndex:1 }} />
                  )}
                </tr>
                {!tertutup && g.anak.map(rowWrapped => {
                const row = rowWrapped;
                const idx = rowWrapped.idx;
                const dinolkan = sudahDinolkan(row);
                const jenisAktif = jenisBaris(row, idx);
                const opsiSub = jenisAktif ? kelompokBelanja.filter(k => k.jenis === jenisAktif) : [];
                const masterSub = row.kelompok_belanja_id != null ? kelompokById.get(row.kelompok_belanja_id) : null;
                return (
                <tr key={idx} style={{ background: idx%2===0 ? cRowEven : cRowOdd,
                  // Pudar supaya barisnya terbaca "sengaja dimatikan", bukan
                  // "belum diisi" — dua keadaan yang sama-sama berpagu nol.
                  opacity: dinolkan ? .55 : 1 }}>
                  <td style={tdCenter}>{idx+1}</td>
                  {kontrolKolom.tampil('program') && (
                    <td style={{ ...tdBase, minWidth:'220px' }}>
                      <div style={{ fontSize:'10px', color: isLight?'#B45309':'#FAC775', fontWeight:600, lineHeight:'1.5' }}>{row.program||'-'}</div>
                      <div style={{ fontSize:'10px', color: isLight?'#0369A1':'#7DD3FC', lineHeight:'1.5' }}>{row.kegiatan||'-'}</div>
                      <div style={{ fontSize:'10px', color: isLight?'#047857':'#86EFAC', lineHeight:'1.5' }}>{row.subkegiatan||'-'}</div>
                    </td>
                  )}
                  {kontrolKolom.tampil('uraian_ssk') && <td style={{ ...tdBase, minWidth:'150px', fontSize:'11px', color:cTextSubAlt }}>{row.uraian_ssk||'-'}</td>}
                  {kontrolKolom.tampil('jenis') && (
                    <td style={{ ...tdBase, minWidth:'130px' }}>
                      {canEdit && !versiLocked ? (
                        <select value={jenisAktif} onChange={e => ubahJenis(idx, e.target.value as JenisKelompokBelanja | '')} style={selKelompok}>
                          <option value="">— Jenis —</option>
                          {JENIS_KELOMPOK_BELANJA.map(j => <option key={j} value={j}>{LABEL_JENIS_KELOMPOK_BELANJA[j]}</option>)}
                        </select>
                      ) : (
                        <span style={{ fontSize:'10px', color: masterSub ? cTextPrimary : cTextSub }}>{masterSub ? LABEL_JENIS_KELOMPOK_BELANJA[masterSub.jenis] : 'Belum dikelompokkan'}</span>
                      )}
                    </td>
                  )}
                  {kontrolKolom.tampil('sub_jenis') && (
                    <td style={{ ...tdBase, minWidth:'170px' }}>
                      {canEdit && !versiLocked ? (
                        <select value={row.kelompok_belanja_id ?? ''} onChange={e => ubahSubJenis(idx, e.target.value ? Number(e.target.value) : null)} disabled={!jenisAktif} style={{ ...selKelompok, opacity: jenisAktif ? 1 : .55 }}>
                          <option value="">— Pilih sub-jenis —</option>
                          {opsiSub.map(k => <option key={k.id} value={k.id}>{k.nama}</option>)}
                        </select>
                      ) : (
                        <span style={{ fontSize:'10px', color: masterSub ? cTextPrimary : cTextSub }}>{masterSub ? masterSub.nama : 'Belum dikelompokkan'}</span>
                      )}
                    </td>
                  )}
                  <td style={{ ...tdBase, minWidth:'200px', fontSize:'11px', color:cTextPrimary, fontWeight:500 }}>
                    {row.uraian||'-'}
                    {/* Tanpa lencana, baris berpagu nol tidak bisa dibedakan dari
                        baris yang belum diisi — dan orang akan mengisinya lagi. */}
                    {dinolkan && (
                      <span style={{ marginLeft:'6px', fontSize:'9px', fontWeight:800, letterSpacing:'.04em',
                        padding:'1px 6px', borderRadius:'999px', whiteSpace:'nowrap',
                        background: isLight?'#FEF3C7':'rgba(245,158,11,.18)',
                        color: isLight?'#854F0B':'#FAC775' }}>DINOL-KAN</span>
                    )}
                  </td>
                  {kontrolKolom.tampil('volume') && (
                    <td style={tdRight}>
                      {canEdit ? (
                        <input type="number" min={0} step="any" value={row.volume ?? ''}
                          onChange={e => ubahRincian(idx, { volume: e.target.value === '' ? null : Number(e.target.value) })}
                          onPaste={e => {
                            const polos = angkaPolosDariTempelan(e.clipboardData.getData('text'));
                            if (polos === null) return;
                            e.preventDefault();
                            ubahRincian(idx, { volume: Number(polos) });
                          }}
                          style={{ ...inputNum, width:'66px' }} />
                      ) : (row.volume != null ? String(row.volume) : '—')}
                    </td>
                  )}
                  {kontrolKolom.tampil('satuan') && (
                    <td style={tdBase}>
                      {canEdit ? (
                        <input value={row.satuan ?? ''} list="ssk-satuan-saran"
                          onChange={e => ubahRincian(idx, { satuan: e.target.value || null })}
                          style={{ ...inputNum, width:'82px', textAlign:'left' }} />
                      ) : (row.satuan || '—')}
                    </td>
                  )}
                  {kontrolKolom.tampil('harga') && (
                    <td style={tdRight}>
                      {canEdit ? (
                        <InputNominal value={row.harga_satuan ?? 0}
                          onChange={v => ubahRincian(idx, { harga_satuan: v })}
                          style={{ ...inputNum, width:'104px' }} className="text-right" />
                      ) : (row.harga_satuan != null ? fmtNum(row.harga_satuan) : '—')}
                    </td>
                  )}
                  {kontrolKolom.tampil('jumlah') && (
                    <td style={tdRight}>
                      <div style={{ display:'flex', alignItems:'center', justifyContent:'flex-end', gap:'4px' }}>
                        {canEdit && row.jumlah_manual ? (
                          <InputNominal value={row.pagu} onChange={v => ubahRincian(idx, { jumlah: v })}
                            style={{ ...inputNum, width:'104px', fontWeight:700 }} className="text-right" />
                        ) : (
                          <span style={{ fontWeight:700 }}>{fmtNum(row.pagu)}</span>
                        )}
                        {canEdit && (
                          <Tip label={row.jumlah_manual
                            ? 'Lumpsum: Jumlah diketik manual. Klik untuk kembali Volume x Harga Satuan.'
                            : 'Jumlah = Volume x Harga Satuan. Klik untuk mengisi Jumlah manual (lumpsum).'}>
                            <button onClick={() => ubahRincian(idx, row.jumlah_manual
                              ? { jumlah_manual: false, jumlah: row.pagu }
                              : { jumlah_manual: true, jumlah: row.pagu })}
                              aria-pressed={!!row.jumlah_manual}
                              style={{ padding:'2px 5px', borderRadius:'5px', fontSize:'9px', fontWeight:800, cursor:'pointer',
                                border:`1px solid ${row.jumlah_manual ? cGold : cBorder}`,
                                background: row.jumlah_manual ? 'rgba(239,159,39,.15)' : 'transparent',
                                color: row.jumlah_manual ? cGold : cTextSub }}>L</button>
                          </Tip>
                        )}
                      </div>
                    </td>
                  )}
                  {MONTHS_KEYS.map((m, i) => !kontrolKolom.tampil(`b${i + 1}`) ? null : [
                    <td key={`${m}-f`} style={tdRight}>
                      {canEdit
                        ? <InputNominal value={row.months[m]||0} onChange={v => updateSskMonth(idx, m, v)} style={inputNum} className="text-right" />
                        : fmtNum(row.months[m]||0)}
                    </td>,
                    <td key={`${m}-p`} style={{ ...tdRight, color:cTextSub, background:cPctBg, fontSize:'11px' }}>
                      {tulisPersen(row.months_pct[m]||0)}
                    </td>,
                  ])}
                  {kontrolKolom.tampil('total') && <td style={{ ...tdRight, fontWeight:700, color:cTextPrimary }}>{fmtNum(row.total)}</td>}
                  {kontrolKolom.tampil('total_pct') && (
                    <td style={{ ...tdRight, fontWeight:700, color: row.total_pct >= 100 ? '#16a34a' : row.total_pct >= 50 ? '#f59e0b':'#dc3545' }}>
                      {tulisPersen(row.total_pct)}
                    </td>
                  )}
                  {canEdit && (
                    <td style={{ ...tdCenter, position:'sticky', right:0, zIndex:1, display:'flex', gap:'4px', justifyContent:'center',
                      background: idx%2===0 ? cRowEven : cRowOdd }}>
                      {/* Nol-kan/Aktifkan lebih dulu: ia jalan keluar yang tidak
                          merusak, dan tombol yang merusak tidak pantas jadi yang
                          paling dekat jempol. */}
                      <Tip label={versiLocked
                        ? 'Versi terkunci, tidak bisa diubah'
                        : dinolkan
                          ? 'Aktifkan kembali — pagu & target tetap nol'
                          : 'Nol-kan target, rekeningnya tetap ada'}>
                        <button onClick={() => toggleNolkan(idx)} disabled={versiLocked}
                          style={{ padding:'3px 8px', borderRadius:'6px', border:'1.5px solid rgba(186,117,23,.5)',
                            background:'rgba(186,117,23,.12)', cursor: versiLocked?'not-allowed':'pointer',
                            fontSize:'12px', fontWeight:700, color: isLight?'#B45309':'#FAC775',
                            opacity: versiLocked?.35:1 }}>
                          {dinolkan ? <Undo2 size={13} /> : <Ban size={13} />}
                        </button>
                      </Tip>
                      <Tip label={versiLocked ? 'Versi terkunci, tidak bisa diubah' : 'Hapus baris'}><button onClick={() => deleteSskRow(idx)} disabled={versiLocked}
                        style={{ padding:'3px 8px', borderRadius:'6px', border:'1.5px solid rgba(226,75,74,.5)', background:'rgba(226,75,74,.1)', cursor: versiLocked?'not-allowed':'pointer', fontSize:'12px', fontWeight:700, color: isLight?'#B91C1C':'#FCA5A5', opacity: versiLocked?.35:1 }}>
                        <DeleteIcon size={13} />
                      </button></Tip>
                    </td>
                  )}
                </tr>
                );
                })}
                </Fragment>
                );
              })}
            </tbody>
            {sskRows.length > 0 && (() => {
              const totalPagu = sskRows.reduce((s, r) => s + (r.pagu || 0), 0);
              const totalPerMonth = MONTHS_KEYS.map(m => sskRows.reduce((s, r) => s + (r.months[m] || 0), 0));
              const totalGrand    = sskRows.reduce((s, r) => s + (r.total || 0), 0);
              const totalGrandPct = totalPagu > 0 ? (totalGrand / totalPagu) * 100 : 0;
              const tfBase: React.CSSProperties = {
                padding:'8px 10px', borderTop:`2px solid ${cBorder}`,
                background: isLight ? 'rgba(139,92,246,.08)' : 'rgba(12,68,124,.45)',
                fontWeight:800, fontSize:'11px', color:cTextPrimary, whiteSpace:'nowrap',
              };
              const tfRight: React.CSSProperties = { ...tfBase, textAlign:'right', fontFamily:'JetBrains Mono, monospace' };
              return (
                <tfoot>
                  <tr>
                    <td colSpan={kolomKiriTampil} style={{ ...tfBase, textAlign:'right', textTransform:'uppercase', letterSpacing:'.04em', color: isLight?'#5B21B6':theme.color }}>
                      <Calculator size="1em" style={{ marginRight:'6px', display:'inline', verticalAlign:'-0.125em' }} />
                      Grand Total
                    </td>
                    {kontrolKolom.tampil('jumlah') && <td style={tfRight}>{fmtNum(totalPagu)}</td>}
                    {totalPerMonth.map((v, i) => !kontrolKolom.tampil(`b${i + 1}`) ? null : [
                      <td key={`gt-${i}-f`} style={{ ...tfRight, color:theme.color }}>{fmtNum(v)}</td>,
                      <td key={`gt-${i}-p`} style={{ ...tfBase, background:cPctBg }} />,
                    ])}
                    {kontrolKolom.tampil('total') && <td style={{ ...tfRight, color:theme.color }}>{fmtNum(totalGrand)}</td>}
                    {kontrolKolom.tampil('total_pct') && (
                      <td style={{ ...tfRight, color: totalGrandPct >= 100 ? '#16a34a' : totalGrandPct >= 50 ? '#f59e0b' : '#dc3545' }}>
                        {tulisPersen(totalGrandPct)}
                      </td>
                    )}
                    {canEdit && <td style={{ ...tfBase, position:'sticky', right:0, background: isLight?'rgba(139,92,246,.12)':'rgba(12,68,124,.6)' }} />}
                  </tr>
                </tfoot>
              );
            })()}
          </table>
        </div>
      )}

      {/* Modal konfirmasi buat PERUBAHAN baru */}
      {confirmCreate && (
        <div onClick={() => setConfirmCreate(false)} style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.5)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000 }}>
          <div onClick={e => e.stopPropagation()} style={{ background:cSurface, border:`1px solid ${cBorder}`, borderRadius:'14px', padding:'24px', maxWidth:'440px', width:'90%', boxShadow:'0 20px 60px rgba(0,0,0,.4)' }}>
            <div style={{ fontSize:'15px', fontWeight:800, color:cTextPrimary, marginBottom:'10px' }}>
              <GitBranch size="1em" style={{ marginRight:'8px', color:'#7C5CFC', display:'inline', verticalAlign:'-0.125em' }} />
              Buat Perubahan Baru
            </div>
            <div style={{ fontSize:'12px', color:cTextSub, lineHeight:1.7, marginBottom:'18px' }}>
              {rkoKosong ? (
                <>
                  RKO <strong style={{ color:cTextPrimary }}>{activeSumber}</strong> belum berisi di versi mana pun — misalnya tidak dianggarkan di murni.
                  Akan disiapkan <strong style={{ color:cTextPrimary }}>PERUBAHAN-1</strong> yang masih kosong; tidak ada yang disalin.
                </>
              ) : (
                <>
                  Akan dibuat versi <strong style={{ color:cTextPrimary }}>PERUBAHAN baru</strong> dengan menyalin semua data dari <strong style={{ color:cTextPrimary }}>{versiLabel}</strong>.
                  <br /><br />
                  Versi <strong style={{ color:cTextPrimary }}>{versiLabel}</strong> akan <strong style={{ color:'#B45309' }}>otomatis dikunci</strong> (tidak bisa diedit lagi).
                  <br /><br />
                  Realisasinya difoto dan <strong style={{ color:cTextPrimary }}>semua bulan {versiLabel} tertutup</strong> — laporan {versiLabel} tidak bergeser lagi.
                  Di versi Perubahan semua bulan mulai terbuka; tutup lagi di sana bila sudah dilaporkan.
                </>
              )}
              {bahanPagu && !bahanPagu.renaksiPerubahan && (
                <><br /><br /><span style={{ color:'#BA7517' }}>{kalimatBelumPerubahanBuat(tahun)}</span></>
              )}
              <br /><br />
              Lanjutkan?
            </div>
            <div style={{ display:'flex', gap:'8px', justifyContent:'flex-end' }}>
              <PrimaButton variant="ghost" onClick={() => setConfirmCreate(false)}>
                Batal
              </PrimaButton>
              <PrimaButton variant="purple" iconLeft={<Check size={14} />} onClick={createPerubahan}>
                Ya, Buat Perubahan
              </PrimaButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
