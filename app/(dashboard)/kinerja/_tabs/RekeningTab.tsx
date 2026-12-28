'use client';
// ─── PRIMA E-Anggaran — Rekening Tab (Opsi UI 2: dua panel) ───────────────────
// Panel kiri: daftar Kelompok Rekening Belanja per tahun + sumber.
// Panel kanan: formulir judul kelompok + rincian rekening (volume/satuan/harga/jumlah).
// rekeningRows TIDAK di-lokalisasi karena di-share dengan SSK tab (Inject dari Rekening).
// Kelompok hidup di tabel + API sendiri (per tahun + sumber); angka dihitung server.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { konfirmasiPenurunan, type JawabanPagar } from '@/lib/kinerja/konfirmasi-simpan';
import { paguTerlampaui, tanyaAlasanPagu } from '@/components/renaksi/alasan-pagu';
import { fetchJson } from '@/lib/shared/api';
import { Pencil, Plus, Save, Upload, History, Search } from 'lucide-react';
import DeleteButton from '@/components/ui/DeleteButton';
import DeleteIcon from '@/components/ui/DeleteIcon';
import { TableSkeleton } from '@/components/ui/table-skeleton';
import PrimaButton from '@/components/ui/PrimaButton';
import PillTab, { PillTabGroup } from '@/components/kinerja/PillTab';
import DownloadButton from '@/components/ui/DownloadButton';
import { InputNominal } from '@/components/ui/input-nominal';
import type { SumberSSK, RekeningRow, RekForm, MasterOpts, KelompokRekeningRow } from '../_types';
import { emptyRekForm } from '../_utils';
import { useSumberKinerja } from '../_components/SumberContext';
import { exportRekeningExcel } from '../_exports';
import ImportRekeningModal from '@/components/kinerja/ImportRekeningModal';
import RiwayatSimpanModal from '@/components/kinerja/RiwayatSimpanModal';
import OpsiDiLuarMaster from '@/components/kinerja/OpsiDiLuarMaster';
import TombolKolom, { useKolomTabel } from '@/components/kinerja/KolomTabel';
import type { KolomTabel } from '@/lib/kinerja/kolom-tabel';
import LencanaRenaksi from '@/components/renaksi/LencanaRenaksi';
import { namaBertanda, tandaRantai } from '@/lib/kinerja/asal-renaksi';
import { idKelompokRekeningImpor, type BarisRekening } from '@/lib/kinerja/gabung-rekening';
import { cocokInduk, namaUnik } from '@/lib/kinerja/master-nama';
import { penandaUntukUraianSsk, opsiIndikatorMaster, labelOpsiIndikator } from '@/lib/kinerja/indikator-renaksi';
import type { MasterRow } from '../_types';
import { kalimatJalarRekening, type RingkasJalarRekening } from '@/lib/kinerja/rekening-menjalar';
import { adaJalaran, jumlahJalaran } from '@/lib/kinerja/master-ubah';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { uiTheme } from '@/lib/theme';
import { petaKelompokSsk, kelompokUntukRekening } from '@/lib/kinerja/kelompok-belanja';
import type { SskRow } from '../_types';
import {
  normalAngkaRekening, hitungJumlah, kelompokkanRekening, saranSatuan, bersihkanKelompokRekening,
  angkaPolosDariTempelan, saringBagianRekening, ringkasKelompokRekening,
} from '@/lib/kinerja/angka-rekening';
import PaguRenaksiPita, { useBahanPaguRenaksi } from '@/components/kinerja/PaguRenaksiPita';
import { kunciSub } from '@/lib/kinerja/pagu-renaksi';

const KOLOM_REKENING: KolomTabel[] = [
  { id: 'no', label: 'No', wajib: true },
  { id: 'program', label: 'Program' },
  { id: 'kegiatan', label: 'Kegiatan' },
  { id: 'subkegiatan', label: 'Sub Kegiatan' },
  { id: 'uraian_ssk', label: 'Uraian SSK' },
  { id: 'jenis', label: 'Jenis Belanja' },
  { id: 'sub_jenis', label: 'Sub-jenis Belanja' },
  { id: 'indikator', label: 'Indikator Renaksi' },
  { id: 'rekening', label: 'Rekening Belanja', wajib: true },
  { id: 'volume', label: 'Vol' },
  { id: 'satuan', label: 'Satuan' },
  { id: 'harga', label: 'Harga' },
  { id: 'jumlah', label: 'Jumlah' },
  { id: 'sumber', label: 'Sumber' },
  { id: 'aksi', label: 'Aksi', wajib: true },
];

interface Props {
  userId: number;
  rekeningRows: RekeningRow[];
  setRekeningRows: React.Dispatch<React.SetStateAction<RekeningRow[]>>;
  activeSumber: SumberSSK;
  setActiveSumber: (s: SumberSSK) => void;
  /** Isi tersimpan terakhir — diperbarui sesudah Simpan berhasil. */
  setRekeningDasar: React.Dispatch<React.SetStateAction<RekeningRow[]>>;
  /** Baris di layar yang belum sama dengan isi tersimpan (dari shell). */
  belumTersimpan?: number;
  /** Lapor ke penjaga shell E-Anggaran: ada isian belum tersimpan, atau null kalau aman. */
  onBelumTersimpan?: (pesan: string | null) => void;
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

interface KelEdit { id: number; nama: string; uraian_ssk: string; urut: string; }

function angkaInput(teks: string): number | null {
  const t = teks.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function formDariRekening(r: RekeningRow): RekForm {
  return {
    uraian: r.uraian, uraian_ssk: r.uraian_ssk ?? '', sumber_anggaran: r.sumber_anggaran ?? '',
    program: r.program ?? '', kegiatan: r.kegiatan ?? '', subkegiatan: r.subkegiatan ?? '',
    kelompok_rekening_id: r.kelompok_rekening_id != null ? String(r.kelompok_rekening_id) : '0',
    volume: r.volume != null ? String(r.volume) : '',
    satuan: r.satuan ?? '',
    harga_satuan: r.harga_satuan != null ? String(r.harga_satuan) : '',
    jumlah: r.jumlah != null ? String(r.jumlah) : '',
    jumlah_manual: r.jumlah_manual === true,
  };
}

export default function RekeningTab({
  userId,
  rekeningRows, setRekeningRows, activeSumber, setActiveSumber,
  setRekeningDasar, belumTersimpan = 0, onBelumTersimpan,
  masterOpts, sskRows = [], tahun, canEdit, loadingData, saving, setSaving,
  onMasterOptsRefresh, isLight = false,
}: Props) {
  const { aktif } = useSumberKinerja();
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
  const cGold        = isLight ? '#854F0B' : '#EF9F27';
  const cAccent      = isLight ? '#5B21B6' : '#C4B5FD';
  const kontrolKolom = useKolomTabel('rekening', userId, KOLOM_REKENING);
  const kolomTampil = KOLOM_REKENING.filter(k => k.id !== 'aksi' && kontrolKolom.tampil(k.id));
  const jumlahKolomTampil = kolomTampil.length + (canEdit ? 1 : 0);

  const [rekForm,    setRekForm]    = useState<RekForm>(emptyRekForm());
  const [rekEditIdx, setRekEditIdx] = useState<number | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [showRiwayat, setShowRiwayat] = useState(false);
  const [ubahInd, setUbahInd] = useState<MasterRow | null>(null);
  const [indikatorPilih, setIndikatorPilih] = useState('');
  const [simpanInd, setSimpanInd] = useState(false);
  const [kelompok, setKelompok] = useState<KelompokRekeningRow[]>([]);
  const [memuatKelompok, setMemuatKelompok] = useState(false);
  const [kelompokSiap, setKelompokSiap] = useState(false);
  const [pilihKelompok, setPilihKelompok] = useState<number | 'tanpa' | ''>('');
  const [kelEdit, setKelEdit] = useState<KelEdit | null>(null);
  const [simpanKel, setSimpanKel] = useState(false);
  const [cari, setCari] = useState('');
  const [paguMuatUlang, setPaguMuatUlang] = useState(0);
  const formRekRef = useRef<HTMLDivElement>(null);
  const formKelRef = useRef<HTMLDivElement>(null);
  const modalIndRef = useRef<HTMLDivElement>(null);
  const selectIndRef = useRef<HTMLSelectElement>(null);
  const pemicuUbahRef = useRef<HTMLElement | null>(null);
  const daftarIndikator = masterOpts.indikatorRenaksi ?? [];
  const petaKelompok = useMemo(
    () => petaKelompokSsk(sskRows, masterOpts.kelompokBelanja ?? []),
    [sskRows, masterOpts.kelompokBelanja],
  );
  const kelEditDirty = useMemo(() => {
    if (!kelEdit) return false;
    if (kelEdit.id === 0) {
      return kelEdit.nama.trim() !== '' || kelEdit.uraian_ssk !== '' || kelEdit.urut !== String(kelompok.length + 1);
    }
    const asli = kelompok.find(k => k.id === kelEdit.id);
    return !asli || asli.nama !== kelEdit.nama || (asli.uraian_ssk ?? '') !== kelEdit.uraian_ssk || String(asli.urut) !== kelEdit.urut;
  }, [kelEdit, kelompok]);
  const rekFormDirty = useMemo(() => {
    if (rekEditIdx !== null) {
      const asli = rekeningRows[rekEditIdx];
      if (!asli) return false;
      const formAsli = formDariRekening(asli);
      return (Object.keys(formAsli) as (keyof RekForm)[]).some(k => rekForm[k] !== formAsli[k]);
    }
    return [rekForm.uraian, rekForm.sumber_anggaran, rekForm.volume, rekForm.satuan, rekForm.harga_satuan, rekForm.jumlah]
      .some(v => v.trim() !== '') || rekForm.jumlah_manual;
  }, [rekForm, rekEditIdx, rekeningRows]);
  const laporanLokal = useMemo(() => {
    const pesan: string[] = [];
    if (kelEditDirty) pesan.push(kelEdit?.id ? 'perubahan judul kelompok belum disimpan' : 'kelompok rekening baru belum disimpan');
    if (rekFormDirty) pesan.push(rekEditIdx !== null ? 'suntingan rekening di form belum di-update' : 'isian rekening baru belum ditambahkan');
    return pesan.length ? `Rekening ${activeSumber}: ${pesan.join('; ')}` : null;
  }, [kelEditDirty, kelEdit?.id, rekFormDirty, rekEditIdx, activeSumber]);

  useEffect(() => {
    onBelumTersimpan?.(laporanLokal);
  }, [laporanLokal, onBelumTersimpan]);
  useEffect(() => () => { onBelumTersimpan?.(null); }, [onBelumTersimpan]);

  useEffect(() => {
    if (!ubahInd) return;
    const pemicu = pemicuUbahRef.current;
    const overflowSebelum = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    selectIndRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const fokusable = modalIndRef.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), select:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!fokusable || fokusable.length === 0) return;
      const pertama = fokusable[0], terakhir = fokusable[fokusable.length - 1];
      const aktif = document.activeElement;
      const diLuar = !modalIndRef.current?.contains(aktif);
      if (e.shiftKey && (aktif === pertama || diLuar)) { e.preventDefault(); terakhir.focus(); }
      else if (!e.shiftKey && (aktif === terakhir || diLuar)) { e.preventDefault(); pertama.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflowSebelum;
      if (pemicu?.isConnected) pemicu.focus();
    };
  }, [ubahInd]);

  useEffect(() => {
    if (!ubahInd) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || simpanInd) return;
      e.preventDefault();
      setUbahInd(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [ubahInd, simpanInd]);

  const selStyle: React.CSSProperties = {
    width:'100%', border:`1.5px solid ${cInputBorder}`, borderRadius:'9px',
    padding:'7px 12px', fontSize:'13px', color:cTextPrimary, background:cSurface,
    boxSizing:'border-box', cursor:'pointer', WebkitAppearance:'none',
  };
  const lblStyle: React.CSSProperties = {
    display:'block', fontSize:'11px', fontWeight:700, color:cTextSubAlt,
    textTransform:'uppercase', letterSpacing:'.05em', marginBottom:'5px',
  };
  const inputStyle: React.CSSProperties = {
    width:'100%', border:`1.5px solid ${cInputBorder}`, borderRadius:'9px',
    padding:'8px 12px', fontSize:'13px', color:cTextPrimary, background:cSurface,
    boxSizing:'border-box', outline:'none',
  };
  const rp = (n: number) => (n || 0).toLocaleString('id-ID');

  // ─── Kelompok: muat per tahun + sumber ─────────────────────────────────────
  const muatKelompokKeRef = useRef(0);
  const muatKelompok = useCallback(async () => {
    const ke = ++muatKelompokKeRef.current;
    setMemuatKelompok(true);
    setKelompokSiap(false);
    try {
      const d = await fetchJson<unknown>(`/api/kinerja/kelompok-rekening?tahun=${encodeURIComponent(tahun)}&sumber=${activeSumber}`);
      if (ke !== muatKelompokKeRef.current) return;
      if (d.ok) {
        setKelompok(((d as unknown as { rows?: KelompokRekeningRow[] }).rows) ?? []);
        setKelompokSiap(true);
      }
      else toast.error(d.message || 'Gagal memuat kelompok rekening');
    } catch {
      if (ke === muatKelompokKeRef.current) toast.error('Gagal memuat kelompok rekening');
    } finally {
      if (ke === muatKelompokKeRef.current) setMemuatKelompok(false);
    }
  }, [tahun, activeSumber]);

  useEffect(() => {
    // Ganti tahun/sumber = ganti konteks: pilihan kelompok & form ikut disetel ulang.
    const keRef = muatKelompokKeRef;
    const t = setTimeout(() => {
      setKelEdit(null);
      setPilihKelompok('');
      setRekEditIdx(null);
      setRekForm(emptyRekForm());
      void muatKelompok();
    }, 0);
    return () => { clearTimeout(t); keRef.current++; };
  }, [muatKelompok]);

  const bagian = useMemo(() => {
    const b = kelompokkanRekening(rekeningRows, kelompok);
    if (!b.some(x => x.id === null)) {
      b.push({ id: null, nama: 'Tanpa kelompok', uraian_ssk: null, urut: 0, anak: [], total: 0 });
    }
    return b;
  }, [rekeningRows, kelompok]);
  const pilihAktif: number | null = pilihKelompok === '' ? (kelompok[0]?.id ?? null)
    : pilihKelompok === 'tanpa' ? null : pilihKelompok;
  const bagianAktif = bagian.find(b => b.id === pilihAktif);
  const ringkasanKelompok = useMemo(() => ringkasKelompokRekening(bagian), [bagian]);
  const kunciSubKelompok = useMemo(
    () => new Set((bagianAktif?.anak ?? [])
      .filter(r => (r.subkegiatan ?? '').trim() !== '')
      .map(r => kunciSub(r.program, r.kegiatan, r.subkegiatan))),
    [bagianAktif],
  );
  const bahanPagu = useBahanPaguRenaksi(tahun, paguMuatUlang);
  const tampilBagian = useMemo(() => saringBagianRekening(bagian, cari), [bagian, cari]);
  const bagianAktifTampil = tampilBagian.find(b => b.id === pilihAktif);
  const barisTampil = useMemo(() => {
    if (!bagianAktifTampil) return [];
    return bagianAktifTampil.anak
      .map(r => ({ r, idx: rekeningRows.indexOf(r) }))
      .filter(x => x.idx >= 0);
  }, [bagianAktifTampil, rekeningRows]);

  /** Pindah kelompok aktif: baris baru ikut kelompok baru, suntingan baris lama dibatalkan. */
  function arahkanKeKelompok(target: number | 'tanpa') {
    if (pilihKelompok === target) return;
    setPilihKelompok(target);
    setRekEditIdx(null);
    setRekForm(p => (rekEditIdx !== null ? emptyRekForm() : { ...p, kelompok_rekening_id: '' }));
  }

  function bukaFormKelompok(next: KelEdit | null) {
    setKelEdit(next);
    if (!next) return;
    // Form dibuka dari daftar kiri; gulir agar tidak tersembunyi di atas layar.
    requestAnimationFrame(() => formKelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  async function konfirmasiBuangIsian(pesan: string | null, pertanyaan: string): Promise<boolean> {
    if (!pesan) return true;
    return confirmDialog({
      title: 'Ada isian yang belum disimpan',
      message: `${pesan}\n\n${pertanyaan}`,
      confirmLabel: 'Abaikan & lanjutkan',
      cancelLabel: 'Batal',
      variant: 'danger',
    });
  }

  async function pilihBagian(id: number | null) {
    const buangForm = rekFormDirty;
    if (!(await konfirmasiBuangIsian(laporanLokal, 'Abaikan dan pindah kelompok?'))) return;
    arahkanKeKelompok(id === null ? 'tanpa' : id);
    if (buangForm) {
      setRekEditIdx(null);
      setRekForm(emptyRekForm());
    }
    const k = id !== null ? kelompok.find(x => x.id === id) : null;
    bukaFormKelompok(k ? { id: k.id, nama: k.nama, uraian_ssk: k.uraian_ssk ?? '', urut: String(k.urut) } : null);
  }

  async function bukaKelompokBaru() {
    const pesan = kelEditDirty
      ? `Rekening ${activeSumber}: ${kelEdit?.id ? 'perubahan judul kelompok belum disimpan' : 'kelompok rekening baru belum disimpan'}`
      : null;
    if (!(await konfirmasiBuangIsian(pesan, 'Abaikan dan buka kelompok baru?'))) return;
    bukaFormKelompok({ id: 0, nama: '', uraian_ssk: '', urut: String(kelompok.length + 1) });
  }

  async function simpanKelompok() {
    if (!kelEdit || !kelEdit.nama.trim()) { toast.error('Nama kelompok wajib diisi'); return; }
    setSimpanKel(true);
    try {
      const urutAngka = kelEdit.urut.trim() === '' ? undefined : Number(kelEdit.urut);
      const isi = {
        nama: kelEdit.nama.trim(),
        uraian_ssk: kelEdit.uraian_ssk || null,
        urut: urutAngka !== undefined && Number.isFinite(urutAngka) ? urutAngka : undefined,
      };
      const d = kelEdit.id > 0
        ? await fetchJson<unknown>(`/api/kinerja/kelompok-rekening/${kelEdit.id}`, { method: 'PUT', body: JSON.stringify(isi) })
        : await fetchJson<unknown>('/api/kinerja/kelompok-rekening', { method: 'POST', body: JSON.stringify({ tahun, sumber: activeSumber, ...isi }) });
      if (!d.ok) { toast.error(d.message || 'Gagal menyimpan kelompok rekening'); return; }
      const idSimpan = kelEdit.id > 0 ? kelEdit.id : Number((d as unknown as { id?: number }).id ?? 0);
      toast.success(kelEdit.id > 0 ? 'Kelompok diperbarui' : 'Kelompok ditambahkan');
      setKelEdit(null);
      if (idSimpan > 0) arahkanKeKelompok(idSimpan);
      await muatKelompok();
    } catch {
      toast.error('Gagal menyimpan kelompok rekening');
    } finally { setSimpanKel(false); }
  }

  async function hapusKelompok() {
    if (!kelEdit || kelEdit.id <= 0) return;
    const idHapus = kelEdit.id;
    const jumlahAnak = rekeningRows.filter(r => r.kelompok_rekening_id === idHapus).length;
    const ok = await confirmDialog({
      title: 'Hapus kelompok rekening?',
      message: `Kelompok "${kelEdit.nama}" akan dihapus.`
        + (jumlahAnak > 0
          ? ` ${jumlahAnak} rekening di dalamnya TIDAK ikut terhapus — rekening itu jadi tanpa kelompok.`
          : ''),
      confirmLabel: 'Hapus', cancelLabel: 'Batal', variant: 'danger',
    });
    if (!ok) return;
    setSimpanKel(true);
    try {
      const d = await fetchJson<unknown>(`/api/kinerja/kelompok-rekening/${idHapus}`, { method: 'DELETE' });
      if (!d.ok) { toast.error(d.message || 'Gagal menghapus kelompok rekening'); return; }
      const lepas = (r: RekeningRow) => r.kelompok_rekening_id === idHapus ? { ...r, kelompok_rekening_id: null } : r;
      setKelompok(p => p.filter(k => k.id !== idHapus));
      setRekeningRows(p => p.map(lepas));
      setRekeningDasar(p => p.map(lepas));
      toast.success('Kelompok dihapus — rekening di dalamnya jadi tanpa kelompok');
      setKelEdit(null);
      arahkanKeKelompok('tanpa');
      await muatKelompok();
    } catch {
      toast.error('Gagal menghapus kelompok rekening');
    } finally { setSimpanKel(false); }
  }

  // Pilihan berantai lewat SATU aturan (`cocokInduk`, sama dengan tab Master).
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

  const saran = useMemo(() => saranSatuan(rekeningRows), [rekeningRows]);
  const jumlahHitung = hitungJumlah({
    volume: angkaInput(rekForm.volume),
    harga_satuan: angkaInput(rekForm.harga_satuan),
    jumlah: angkaInput(rekForm.jumlah),
    jumlah_manual: rekForm.jumlah_manual,
  });

  function addRekRow() {
    if (!rekForm.uraian.trim()) { toast.error('Uraian wajib diisi'); return; }
    const kelompokId = rekForm.kelompok_rekening_id === ''
      ? (typeof pilihAktif === 'number' ? pilihAktif : null)
      : rekForm.kelompok_rekening_id === '0' ? null : Number(rekForm.kelompok_rekening_id);
    const angka = normalAngkaRekening({
      kelompok_rekening_id: kelompokId,
      volume: angkaInput(rekForm.volume),
      satuan: rekForm.satuan,
      harga_satuan: angkaInput(rekForm.harga_satuan),
      jumlah: angkaInput(rekForm.jumlah) ?? undefined,
      jumlah_manual: rekForm.jumlah_manual,
    });
    const isiBaru = {
      uraian: rekForm.uraian, uraian_ssk: rekForm.uraian_ssk, sumber_anggaran: rekForm.sumber_anggaran,
      program: rekForm.program, kegiatan: rekForm.kegiatan, subkegiatan: rekForm.subkegiatan,
      ...angka,
    };
    if (rekEditIdx !== null) {
      setRekeningRows(p => p.map((r, i) => i === rekEditIdx ? { ...r, ...isiBaru } : r));
      setRekEditIdx(null);
    } else {
      setRekeningRows(p => [...p, { id: 0, ...isiBaru }]);
    }
    // Pertahankan pilihan program/kegiatan/subkegiatan/uraian_ssk/kelompok agar tidak perlu pilih ulang
    setRekForm(p => ({
      ...p, uraian: '', sumber_anggaran: '', volume: '', satuan: '', harga_satuan: '', jumlah: '', jumlah_manual: false,
    }));
  }

  function bukaUbahIndikator(m: MasterRow, pemicu: HTMLElement) {
    pemicuUbahRef.current = pemicu;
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
    formRekRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setRekForm(formDariRekening(rekeningRows[idx]));
    setRekEditIdx(idx);
  }

  function deleteRekRow(idx: number) {
    setRekeningRows(p => p.filter((_, i) => i !== idx));
  }

  /**
   * Muat snapshot ke layar. Beda dari SSK & Realisasi: tabel ini memang TIDAK
   * punya gembok optimistik, jadi `version` null di sini normal dan diabaikan —
   * bukan kelalaian yang perlu dibatalkan.
   */
  function pulihkanRekening(isi: unknown[], _version: number | null, item: { id: number; disimpan_pada: string }) {
    // Kelompok yang sudah dihapus setelah snapshot dibuat tidak boleh ikut kembali:
    // id basi membuat Simpan ditolak 400 walau di layar tampak "Tanpa kelompok".
    const bersih = bersihkanKelompokRekening(
      isi as RekeningRow[],
      kelompokSiap ? new Set(kelompok.map(k => k.id)) : null,
    );
    setRekeningRows(bersih.rows.map(r => ({ ...r, id: 0 })));
    asalPulihkanRef.current = { id: item.id, disimpan_pada: item.disimpan_pada };
    toast.success(`${isi.length} baris dimuat ke layar — belum tersimpan, periksa lalu tekan Simpan.`
      + (bersih.dilepas > 0 ? ` ${bersih.dilepas} baris memakai kelompok yang sudah dihapus sehingga dilepas.` : ''));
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
        setPaguMuatUlang(n => n + 1);
        // Sudah tercatat di audit simpan ini; simpan berikutnya bukan lagi pulihan.
        asalPulihkanRef.current = null;
      }
      else if (isi.code === 'PENURUNAN_DRASTIS') {
        const ok = await konfirmasiPenurunan(`rekening ${activeSumber}`, d as unknown as JawabanPagar);
        if (ok) { setSaving(false); await saveRekening(true, jalarkan, alasanPagu); return; }
      }
      else if (paguTerlampaui(d)) {
        const alasan = await tanyaAlasanPagu(d, 'rekening');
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
    kelompokRekening: kelompok,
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
    const dasar = rows.map(r => ({ id: 0, ...r }));
    // Bila daftar kelompok belum termuat (tombol Import dijaga, ini jaring kedua),
    // jangan buang id kelompok baris lama yang masih sah.
    const daftarKelompok = kelompokSiap ? kelompok : null;
    setRekeningRows(dasar.map(r => {
      const { kelompok: namaKelompok, ...sisa } = r;
      // Baris lama (hasil mode Tambah) tidak membawa `kelompok` — pertahankan
      // kelompok_rekening_id-nya. Baris baru dari berkas membawa `kelompok` (nama).
      const idLama = (sisa as { kelompok_rekening_id?: unknown }).kelompok_rekening_id;
      const idKel = idKelompokRekeningImpor(namaKelompok, idLama, daftarKelompok);
      const angka = normalAngkaRekening({
        kelompok_rekening_id: idKel,
        volume: sisa.volume ?? null,
        satuan: sisa.satuan ?? null,
        harga_satuan: sisa.harga_satuan ?? null,
        jumlah: sisa.jumlah,
        jumlah_manual: sisa.jumlah_manual,
      });
      return { ...sisa, ...angka, id: 0 };
    }));
    setRekForm(emptyRekForm());
    setRekEditIdx(null);
    if (masterDibuat > 0) onMasterOptsRefresh();
    toast.success(
      `${rows.length} baris masuk ke tabel${masterDibuat > 0 ? `, ${masterDibuat} entri Master dibuat` : ''}`
      + ' — periksa lalu klik Simpan',
    );
  }

  return (
    <div className="rek-root">
      <style>{`
        .rek-root{padding:20px;}
        .rek-layout{display:grid;grid-template-columns:320px minmax(0,1fr);gap:16px;align-items:start;}
        .rek-panel-kiri{position:relative;min-width:0;align-self:stretch;}
        .rek-grid-3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin-bottom:12px;}
        .rek-grid-2{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px;}
        .rek-grid-rincian{display:grid;grid-template-columns:90px 120px 130px minmax(0,1fr) auto;gap:12px;align-items:end;margin-bottom:16px;}
        @media (min-width:901px){.rek-panel-kiri-isi--penuh{position:absolute;inset:0;}}
        @media (max-width:1100px){
          .rek-grid-rincian{grid-template-columns:repeat(2,minmax(0,1fr));}
          .rek-grid-rincian > :last-child{grid-column:1/-1;}
        }
        @media (max-width:900px){
          .rek-layout{grid-template-columns:minmax(0,1fr);}
          .rek-panel-kiri-isi{max-height:46vh;}
        }
        @media (max-width:640px){
          .rek-root{padding:14px;}
          .rek-grid-3,.rek-grid-2{grid-template-columns:minmax(0,1fr);}
        }
      `}</style>
      {/* Sumber tabs — style sama dengan Master */}
      <PillTabGroup isLight={isLight} ariaLabel="Sumber data" style={{ marginBottom:'16px' }}>
        {aktif.map(s => (
          <PillTab key={s.kode} active={activeSumber === s.kode} isLight={isLight}
            onClick={() => setActiveSumber(s.kode)}>
            {s.nama || s.kode}
          </PillTab>
        ))}
      </PillTabGroup>

      {!loadingData && (
        <PaguRenaksiPita tahun={tahun} tab={activeSumber} mode="rekening" rekeningRows={rekeningRows}
          bahan={bahanPagu} kunciTampil={kunciSubKelompok} isLight={isLight} />
      )}

      <div className="rek-layout">
        {/* ─── Panel kiri: daftar kelompok ─────────────────────────────────── */}
        {/* Panel kiri ikut tinggi form kanan saat mode ubah; daftarnya yang bergulir. */}
        <div className="rek-panel-kiri">
          <div className={`rek-panel-kiri-isi${canEdit ? ' rek-panel-kiri-isi--penuh' : ''}`} style={{
            display:'flex', flexDirection:'column', boxSizing:'border-box',
            background:cSurface, border:`1px solid ${cBorder}`, borderRadius:'12px', padding:'14px', boxShadow:cBoxShadow,
          }}>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:'8px', marginBottom:'10px' }}>
            <div style={{ fontSize:'11px', fontWeight:800, color:cTextSubAlt, textTransform:'uppercase', letterSpacing:'.05em' }}>
              Kelompok Rekening
            </div>
            {canEdit && (
              <PrimaButton variant="purple" size="sm" iconLeft={<Plus size={13} />}
                onClick={() => { void bukaKelompokBaru(); }}>
                Kelompok
              </PrimaButton>
            )}
          </div>
          <div style={{ padding:'8px 10px', borderRadius:'8px', border:`1px solid ${cBorderHair}`, background: isLight?'rgba(139,92,246,.06)':'rgba(12,68,124,.35)', marginBottom:'10px', fontSize:'11px', color:cTextSub, lineHeight:1.55 }}>
            <div>
              Semua kelompok: <b style={{ color:cTextPrimary }}>{ringkasanKelompok.jumlahKelompok} kelompok</b>
              {' · '}{ringkasanKelompok.jumlahRekeningBerkelompok} rekening ·{' '}
              <span className="mono" style={{ color:cGold, fontWeight:700 }}>Rp {rp(ringkasanKelompok.totalBerkelompok)}</span>
            </div>
            <div>
              Tanpa kelompok: <b style={{ color:cTextPrimary }}>{ringkasanKelompok.jumlahTanpaKelompok} rekening</b>
              {' · '}<span className="mono" style={{ color:cGold, fontWeight:700 }}>Rp {rp(ringkasanKelompok.totalTanpaKelompok)}</span>
            </div>
            <div>
              Total: <b style={{ color:cTextPrimary }}>{ringkasanKelompok.jumlahSemuaRekening} rekening</b>
              {' · '}<span className="mono" style={{ color:cGold, fontWeight:700 }}>Rp {rp(ringkasanKelompok.totalSemua)}</span>
            </div>
          </div>
          <div style={{ position:'relative', marginBottom:'10px' }}>
            <Search size={13} style={{ position:'absolute', left:'10px', top:'50%', transform:'translateY(-50%)', color:cTextSub, display:'inline' }} />
            <input value={cari} onChange={e => setCari(e.target.value)} placeholder="Cari kelompok atau rekening…"
              style={{ ...inputStyle, paddingLeft:'30px', fontSize:'12px' }} />
          </div>
          <div style={{ display:'flex', flexDirection:'column', gap:'6px', flex:1, minHeight:0, overflowY:'auto', paddingRight:'4px' }}>
            {memuatKelompok && kelompok.length === 0 ? (
              <div style={{ fontSize:'12px', color:cTextSub, padding:'10px 2px' }}>Memuat kelompok…</div>
            ) : (
              tampilBagian.map(b => {
                const aktif = pilihAktif === b.id && kelEdit?.id !== 0;
                return (
                  <button key={b.id ?? 'tanpa'} type="button" onClick={() => { void pilihBagian(b.id); }}
                    style={{
                      textAlign:'left', cursor:'pointer', borderRadius:'10px', padding:'9px 11px',
                      border:`1px solid ${aktif ? cInputBorder : 'transparent'}`,
                      borderLeft:`3px solid ${aktif ? cGold : 'transparent'}`,
                      background: aktif ? (isLight ? 'rgba(139,92,246,.10)' : 'rgba(12,68,124,.55)') : 'transparent',
                      color:cTextPrimary,
                    }}>
                    <div style={{ fontSize:'12.5px', fontWeight:600, lineHeight:1.35 }}>
                      {b.nama}
                    </div>
                    <div style={{ fontSize:'12px', fontWeight:700, color:cGold, marginTop:'4px' }} className="mono">
                      {rp(b.total)}
                    </div>
                    <div style={{ fontSize:'11px', color:cTextSub, marginTop:'2px' }}>
                      {b.anak.length} rekening{b.uraian_ssk ? ` · ${b.uraian_ssk}` : ''}
                    </div>
                  </button>
                );
              })
            )}
          </div>
          </div>
        </div>

        {/* ─── Panel kanan ─────────────────────────────────────────────────── */}
        <div style={{ display:'flex', flexDirection:'column', gap:'16px', minWidth:0 }}>
          {/* Form kelompok aktif / kelompok baru */}
          {canEdit && kelEdit && (
            <div ref={formKelRef} style={{ background:cSurfaceForm, border:`1px solid ${cBorder}`, borderRadius:'14px', padding:'16px 18px', boxShadow:cBoxShadow }}>
              <div style={{ fontSize:'11px', fontWeight:800, color:cTextSubAlt, textTransform:'uppercase', letterSpacing:'.05em', marginBottom:'12px' }}>
                {kelEdit.id > 0 ? 'Judul Kelompok' : 'Kelompok Rekening Baru'}
              </div>
              <div style={{ display:'grid', gridTemplateColumns:'minmax(0,1fr) 96px', gap:'12px', marginBottom:'12px' }}>
                <div>
                  <label style={lblStyle}>Nama kelompok</label>
                  <input value={kelEdit.nama} onChange={e => setKelEdit(p => p ? { ...p, nama: e.target.value } : p)}
                    placeholder="Contoh: Dukungan Perjalanan Dinas Tenaga Medis…"
                    style={inputStyle} />
                </div>
                <div>
                  <label style={lblStyle}>Urutan</label>
                  <input type="number" min={0} value={kelEdit.urut}
                    onChange={e => setKelEdit(p => p ? { ...p, urut: e.target.value } : p)}
                    style={{ ...inputStyle, textAlign:'right' }} />
                </div>
              </div>
              <div style={{ marginBottom:'14px' }}>
                <label style={lblStyle}>Uraian SSK (opsional)</label>
                <select value={kelEdit.uraian_ssk}
                  onChange={e => setKelEdit(p => p ? { ...p, uraian_ssk: e.target.value } : p)} style={selStyle}>
                  <option value="">— Tanpa Uraian SSK —</option>
                  {masterOpts.uraian_ssk.map(v => <option key={v} value={v}>{v}</option>)}
                </select>
              </div>
              <div style={{ display:'flex', justifyContent:'flex-end', gap:'8px', flexWrap:'wrap', alignItems:'center' }}>
                {kelEdit.id > 0 && (
                  <div style={{ marginRight:'auto' }}>
                    <PrimaButton variant="danger" size="sm" iconLeft={<DeleteIcon size={13} />}
                      onClick={() => void hapusKelompok()} disabled={simpanKel}>
                      Hapus Kelompok
                    </PrimaButton>
                  </div>
                )}
                <PrimaButton variant="ghost" size="sm" onClick={() => setKelEdit(null)} disabled={simpanKel}>Batal</PrimaButton>
                <PrimaButton menulis variant="success" size="sm" iconLeft={<Save size={13} />}
                  onClick={() => void simpanKelompok()} disabled={simpanKel || !kelEdit.nama.trim()}>
                  {simpanKel ? 'Menyimpan…' : 'Simpan Kelompok'}
                </PrimaButton>
              </div>
            </div>
          )}

          {/* Form rekening */}
          {canEdit && (
            <div ref={formRekRef} style={{ background:cSurfaceForm, border:`1px solid ${cBorder}`, borderRadius:'14px', padding:'18px 20px', boxShadow:cBoxShadow }}>

              {/* Row 1: Program | Kegiatan | Sub Kegiatan */}
              <div className="rek-grid-3">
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
                  placeholder="Contoh: Uang Harian Perjalanan Dinas Luar Kota"
                  style={{ ...inputStyle, padding:'9px 14px', fontSize:'14px' }} />
              </div>

              {/* Row 4: Kelompok & Sumber Anggaran */}
              <div className="rek-grid-2">
                <div>
                  <label style={lblStyle}>Kelompok</label>
                  <select value={rekForm.kelompok_rekening_id}
                    onChange={e => setRekForm(p => ({ ...p, kelompok_rekening_id: e.target.value }))} style={selStyle}>
                    {typeof pilihAktif === 'number' && (
                      <option value="">{`Ikut kelompok aktif: ${kelompok.find(k => k.id === pilihAktif)?.nama ?? ''}`}</option>
                    )}
                    <option value="0">— Tanpa kelompok —</option>
                    {kelompok.map(k => <option key={k.id} value={String(k.id)}>{k.nama}</option>)}
                  </select>
                </div>
                <div>
                  <label style={lblStyle}>Sumber Anggaran</label>
                  <select value={rekForm.sumber_anggaran} onChange={e => setRekForm(p => ({ ...p, sumber_anggaran: e.target.value }))} style={selStyle}>
                    <option value="">-- Pilih Sumber --</option>
                    {masterOpts.sumber_anggaran.map(v => <option key={v} value={v}>{v}</option>)}
                  </select>
                </div>
              </div>

              {/* Row 5: rincian RKA */}
              <div className="rek-grid-rincian">
                <div>
                  <label style={lblStyle}>Volume</label>
                  <input type="number" min={0} step="any" value={rekForm.volume}
                    onChange={e => setRekForm(p => ({ ...p, volume: e.target.value }))}
                    onPaste={e => {
                      const polos = angkaPolosDariTempelan(e.clipboardData.getData('text'));
                      if (polos === null) return;
                      e.preventDefault();
                      setRekForm(p => ({ ...p, volume: polos }));
                    }}
                    style={{ ...inputStyle, textAlign:'right' }} />
                </div>
                <div>
                  <label style={lblStyle}>Satuan</label>
                  <input value={rekForm.satuan} list="rek-satuan-saran"
                    onChange={e => setRekForm(p => ({ ...p, satuan: e.target.value }))}
                    placeholder="Orang/Hari" style={inputStyle} />
                  <datalist id="rek-satuan-saran">
                    {saran.map(s => <option key={s} value={s} />)}
                  </datalist>
                </div>
                <div>
                  <label style={lblStyle}>Harga Satuan</label>
                  <InputNominal value={angkaInput(rekForm.harga_satuan) ?? 0}
                    onChange={v => setRekForm(p => ({ ...p, harga_satuan: v > 0 ? String(v) : '' }))}
                    style={{ ...inputStyle, textAlign:'right' }} />
                </div>
                <div>
                  <label style={lblStyle}>Jumlah {rekForm.jumlah_manual ? '(lumpsum)' : '(otomatis)'}</label>
                  <InputNominal value={rekForm.jumlah_manual ? (angkaInput(rekForm.jumlah) ?? 0) : jumlahHitung}
                    onChange={v => { if (rekForm.jumlah_manual) setRekForm(p => ({ ...p, jumlah: v > 0 ? String(v) : '' })); }}
                    readOnly={!rekForm.jumlah_manual}
                    style={{ ...inputStyle, textAlign:'right', fontWeight:700, color:cGold,
                      opacity: rekForm.jumlah_manual ? 1 : .85, cursor: rekForm.jumlah_manual ? 'text' : 'not-allowed' }} />
                </div>
                <label style={{ display:'flex', alignItems:'center', gap:'7px', fontSize:'12px', color:cTextSub, cursor:'pointer', paddingBottom:'8px' }}>
                  <input type="checkbox" checked={rekForm.jumlah_manual}
                    onChange={e => setRekForm(p => ({
                      ...p, jumlah_manual: e.target.checked,
                      jumlah: e.target.checked ? (p.jumlah || (jumlahHitung > 0 ? String(jumlahHitung) : '')) : p.jumlah,
                    }))} />
                  Lumpsum
                </label>
              </div>

              {/* Buttons */}
              <div style={{ display:'flex', justifyContent:'flex-end', gap:'8px', flexWrap:'wrap', alignItems:'center' }}>
                {belumTersimpan > 0 && (
                  <span style={{ marginRight:'auto', fontSize:'12px', fontWeight:700, color:cGold }}>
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
                  onClick={() => setShowImport(true)} disabled={saving || !kelompokSiap}>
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
              kelompokRekening={kelompok}
              rowsSekarang={rekeningRows.map(r => ({
                ...r,
                kelompok: r.kelompok_rekening_id != null
                  ? (kelompok.find(k => k.id === r.kelompok_rekening_id)?.nama ?? null)
                  : undefined,
              }))}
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
        </div>

        {/* Tabel anak kelompok aktif — selebar panel, memakai kolom kiri yang kosong */}
        <div className="kinerja-tabel-scroll" style={{ gridColumn:'1 / -1', background:cSurface, border:`1px solid ${cBorder}`, borderRadius:'12px', boxShadow:cBoxShadow }}>
            <div style={{ display:'flex', flexWrap:'wrap', justifyContent:'space-between', alignItems:'center', gap:'8px', padding:'10px 14px', borderBottom:`1px solid ${cBorder}` }}>
              <div style={{ fontSize:'12.5px', fontWeight:700, color:cTextPrimary }}>
                {bagianAktif?.nama ?? 'Tanpa kelompok'}
                {bagianAktif?.uraian_ssk && (
                  <span style={{ fontWeight:400, color:cTextSub }}> · {bagianAktif.uraian_ssk}</span>
                )}
              </div>
              <div style={{ display:'flex', alignItems:'center', gap:'10px', flexWrap:'wrap' }}>
                <div style={{ fontSize:'12px', color:cTextSub }}>
                  Total kelompok: <b className="mono" style={{ color:cGold }}>Rp {rp(bagianAktif?.total ?? 0)}</b>
                </div>
                <TombolKolom kontrol={kontrolKolom} kolom={canEdit ? KOLOM_REKENING : KOLOM_REKENING.filter(k => k.id !== 'aksi')} isLight={isLight} />
              </div>
            </div>
            {loadingData ? (
              <TableSkeleton rows={6} cols={canEdit ? 15 : 14} />
            ) : (
              <table style={{ minWidth:'100%', borderCollapse:'collapse', fontSize:'12px' }}>
                <thead>
                  <tr style={{ background:cTableHeadBg }}>
                    {kolomTampil.map(k => (
                      <th key={k.id} style={{ padding:'10px 12px', borderBottom:`2px solid ${cBorder}`, fontWeight:700, fontSize:'11px', textTransform:'uppercase', letterSpacing:'.05em', color: isLight?'#5B21B6':'#E6F1FB', whiteSpace:'nowrap', textAlign:'left' }}>{k.label}</th>
                    ))}
                    {canEdit && <th style={{ padding:'10px 12px', borderBottom:`2px solid ${cBorder}`, width:'90px', textAlign:'center', fontWeight:700, fontSize:'11px', color: isLight?'#5B21B6':'#E6F1FB', textTransform:'uppercase', letterSpacing:'.05em' }}>Aksi</th>}
                  </tr>
                </thead>
                <tbody>
                  {barisTampil.length === 0 && (
                    <tr>
                      <td colSpan={jumlahKolomTampil} style={{ padding:'36px', textAlign:'center', color:cTextSub, fontSize:'13px' }}>
                        {bagianAktif?.anak.length === 0
                          ? 'Belum ada rekening di bagian ini.'
                          : 'Tidak ada rekening yang cocok dengan pencarian.'}
                      </td>
                    </tr>
                  )}
                  {barisTampil.map(({ r, idx: i }, urutan) => {
                    const tanda = tandaRantai(r, masterBerasal);
                    const penanda = penandaUntukUraianSsk(masterOpts.sskRows, daftarIndikator, r);
                    const kel = kelompokUntukRekening(r, petaKelompok);
                    return (
                      <tr key={i} style={{ background: urutan%2===0 ? cRowEven : cRowOdd }}>
                        <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color:cTextSub, textAlign:'center', fontWeight:600 }}>{urutan+1}</td>
                        {kontrolKolom.tampil('program') && <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color:cTextSub, maxWidth:'200px' }}>{r.program||'-'}{tanda.program && <LencanaRenaksi tahun={tahun} />}</td>}
                        {kontrolKolom.tampil('kegiatan') && <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color:cTextSub, maxWidth:'180px' }}>{r.kegiatan||'-'}{tanda.kegiatan && <LencanaRenaksi tahun={tahun} />}</td>}
                        {kontrolKolom.tampil('subkegiatan') && <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color:cTextSub, maxWidth:'180px' }}>{r.subkegiatan||'-'}{tanda.subkegiatan && <LencanaRenaksi tahun={tahun} />}</td>}
                        {kontrolKolom.tampil('uraian_ssk') && <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color:cTextSub }}>{r.uraian_ssk||'-'}</td>}
                        {kontrolKolom.tampil('jenis') && <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color:cTextSub, fontSize:'11px' }}>{kel.jenis}</td>}
                        {kontrolKolom.tampil('sub_jenis') && <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color:cTextSub, fontSize:'11px' }}>{kel.sub}</td>}
                        {kontrolKolom.tampil('indikator') && (
                          <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color:cAccent, fontSize:'11px', maxWidth:'200px' }}>
                            {penanda.label}
                            {canEdit && penanda.master && (
                              <button onClick={e => bukaUbahIndikator(penanda.master!, e.currentTarget)}
                                style={{ marginLeft:'6px', padding:'2px 7px', borderRadius:'6px', border:`1px solid ${isLight?'rgba(139,92,246,.35)':'#185FA5'}`, background:'transparent', cursor:'pointer', fontSize:'10px', fontWeight:700, color: isLight?'#5B21B6':'#7DD3FC' }}>
                                Ubah
                              </button>
                            )}
                          </td>
                        )}
                        <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color:cTextPrimary, fontWeight:500, maxWidth:'240px' }}>{r.uraian}</td>
                        {kontrolKolom.tampil('volume') && <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color:cTextSub, textAlign:'right' }} className="mono">{r.volume ?? '—'}</td>}
                        {kontrolKolom.tampil('satuan') && <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color:cTextSub }}>{r.satuan || '—'}</td>}
                        {kontrolKolom.tampil('harga') && <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color:cTextSub, textAlign:'right' }} className="mono">{r.harga_satuan != null ? rp(r.harga_satuan) : '—'}</td>}
                        {kontrolKolom.tampil('jumlah') && (
                          <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color:cGold, fontWeight:700, textAlign:'right', whiteSpace:'nowrap' }} className="mono">
                            {rp(r.jumlah ?? 0)}
                            {r.jumlah_manual && (
                              <span style={{ marginLeft:'5px', fontSize:'9.5px', fontWeight:700, color:cTextSub }}>Lumpsum</span>
                            )}
                          </td>
                        )}
                        {kontrolKolom.tampil('sumber') && <td style={{ padding:'8px 12px', borderBottom:cBorderHair, color:cTextSub }}>{r.sumber_anggaran||'-'}</td>}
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
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
      </div>

      {ubahInd && (
        <div role="dialog" aria-modal="true" onClick={e => { if (e.target === e.currentTarget && !simpanInd) setUbahInd(null); }}
          style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.55)', zIndex:9999, display:'flex', alignItems:'center', justifyContent:'center', padding:'20px' }}>
          <div ref={modalIndRef} style={{ background:cSurface, border:`1px solid ${cBorder}`, borderRadius:'14px', padding:'18px 20px', width:'100%', maxWidth:'460px', maxHeight:'90vh', overflowY:'auto', boxShadow:cBoxShadow }}>
            <div style={{ fontSize:'14px', fontWeight:700, color:cTextPrimary, marginBottom:'6px' }}>Indikator Renaksi — Uraian SSK</div>
            <div style={{ fontSize:'12px', color:cTextSub, marginBottom:'12px', lineHeight:1.5 }}>{ubahInd.nama}</div>
            <label style={lblStyle}>Indikator</label>
            <select ref={selectIndRef} value={indikatorPilih} onChange={e => setIndikatorPilih(e.target.value)} style={{ ...selStyle, marginBottom:'14px' }}>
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
