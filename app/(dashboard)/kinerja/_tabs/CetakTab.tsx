'use client';
// ─── PRIMA E-Anggaran — Cetak Tab ──────────────────────────────────────────────
// O2: extract dari kinerja-client.tsx renderCetakPanel (line 1789-2213, ~425 LOC).
// View-only tab: read realisasiRows + realisasiAllRows dari shell via props.
// State lokal: cetakView, cetakBulan, rekapBulan, rekapDepth (filter UI).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchJson } from '@/lib/shared/api';
import { fmtNumDisplay as fmtNum } from '@/lib/shared/utils';
import { tulisPersen, tulisDesimal } from '@/lib/shared/desimal';
import SoftSelect from '@/components/ui/SoftSelect';
import PrimaButton from '@/components/ui/PrimaButton';
import PillTab, { PillTabGroup } from '@/components/kinerja/PillTab';
import DownloadButton from '@/components/ui/DownloadButton';
import { ChevronDown, Printer, BarChart3, GitBranch } from 'lucide-react';
import type { SumberSSK, RealRow, MasterOpts, KelompokRekeningRow } from '../_types';
import { CRR_BULAN_LABELS } from '../_utils';
import { useSumberKinerja } from '../_components/SumberContext';
import { labelSumber } from '@/lib/kinerja/sumber';
import { hitungRekap, bulanTersedia, type ItemSskAktif } from '@/lib/kinerja/rekap';
import { hitungJumlahBulan, bulanBerdata, tandaYatim, catatanYatimBulan } from '@/lib/kinerja/cetak-detail';
import { exportRealisasiExcel, exportRealisasiPdf, exportRekapExcel, exportRekapPdf,
  exportRekapIndikatorExcel, exportRekapIndikatorPdf, dokSsk, exportRkoSemuaExcel, exportRkoSemuaPdf,
  exportBundelExcel, exportBundelPdf, PENANDA_TANGAN, LABEL_TOTAL_REKAP, periodeRekap, catatanTanpaVersi, type BagianDetail } from '../_exports';
import { muatBahanRko, type BahanRko } from '@/lib/kinerja/muat-rko';
import { kolomAngka, type KolomDok, type NilaiSel } from '@/lib/shared/tabel-dokumen';
import { hitungRekapIndikator } from '@/lib/kinerja/rekap-indikator';
import BukaDiDrive from '@/components/drive/BukaDiDrive';
import { uiTheme } from '@/lib/theme';
import { ringkasVersiRekap, sumberTanpaVersi, versiCetak, labelVersi,
  type PilihanVersiRekap, type VersiSumberRekap } from '@/lib/kinerja/versi';
import VersiPickerKinerja, { type VersiValue } from '@/components/kinerja/VersiPickerKinerja';
import { useDaftarVersiSsk } from '@/components/kinerja/useDaftarVersiSsk';
import SalinKeLkjip from '@/components/lkjip/SalinKeLkjip';
import { salinanKinerjaRekap, TINGKAT_INDIKATOR, LABEL_TINGKAT_INDIKATOR, type TingkatIndikator } from '@/lib/lkjip/sumber/kinerja-rekap';
import { salinanKinerjaDetail } from '@/lib/lkjip/sumber/kinerja-detail';
import { opsiKelompokBelanja, saringItemKelompok, namaKelompokPilih } from '@/lib/kinerja/kelompok-belanja';
import { opsiKelompokRekening, saringItemKelompokRekening, namaKelompokRekeningFilter, kelompokRekeningDitampilkan, kedalamanDukungKelompokRekening } from '@/lib/kinerja/angka-rekening';

const OPSI_VERSI_REKAP: { value: PilihanVersiRekap; label: string }[] = [
  { value: 'berlaku', label: 'Versi Berlaku' },
  { value: 'murni',   label: 'Versi Murni (sebelum perubahan)' },
];

const teksSelLayar = (k: KolomDok, v: NilaiSel): string => {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  switch (k.jenis) {
    case 'rupiah': case 'angka': return fmtNum(v);
    case 'persen': return tulisPersen(v);
    case 'desimal': return tulisDesimal(v);
    default: return String(v);
  }
};

interface Props {
  realisasiRows: RealRow[];
  realisasiAllRows: RealRow[];
  /**
   * A8: item SSK versi aktif seluruh sumber — PENYEBUT rekap. Wajib, bukan
   * opsional bernilai bawaan `[]`: bawaan diam-diam mengembalikan cacatnya
   * (penyebut diambil dari baris realisasi) di pemanggil yang lupa disesuaikan,
   * dan cacat itu justru tidak menyalakan apa pun di layar.
   */
  realisasiAllItems: ItemSskAktif[];
  /** Item SSK versi aktif untuk SUMBER yang sedang dibuka — filter kelompok Detail. */
  realisasiSumberItems: ItemSskAktif[];
  realisasiSumber: SumberSSK;
  setRealisasiSumber: (s: SumberSSK) => void;
  tahun: string;
  loadingData: boolean;
  onFetchAll: () => void;
  isLight?: boolean;
  /**
   * Versi SSK acuan view Detail — state YANG SAMA dengan tab Realisasi (satu jawaban
   * untuk "versi mana", L88). `pilihVersi` = setter shell yang lewat penjaga belum-tersimpan.
   */
  sskVersi: VersiValue;
  pilihVersi: (v: VersiValue) => void;
  /**
   * A9: sumber yang versi SSK acuannya habis dinol-kan. Wajib, bukan opsional
   * bernilai `[]` — bawaan diam-diam menyembunyikan keterangannya di pemanggil
   * yang lupa disesuaikan, dan yang hilang justru satu-satunya penjelasan
   * kenapa sebuah sumber seolah tidak ada di rekap.
   */
  sumberDinolkan: SumberSSK[];
  /**
   * Pilihan versi SSK untuk Rekap + versi yang benar-benar dipakai tiap sumber.
   * Pemilihnya TIDAK memegang state sendiri: yang memuat datanya ada di
   * pemanggil, dan pemilih yang menyetel pilihannya sendiri lalu menunggu
   * pemanggil menyusul akan menampilkan label versi baru di atas angka versi
   * lama (L78b/L83).
   */
  pilihanVersi: PilihanVersiRekap;
  onGantiPilihanVersi: (v: PilihanVersiRekap) => void;
  versiRekap: VersiSumberRekap[];
  /** Master SSK + indikator Renaksi tahun terpilih untuk kelompok Per Indikator Renaksi. */
  masterOpts: MasterOpts;
}

export default function CetakTab({
  realisasiRows, realisasiAllRows, realisasiAllItems, realisasiSumberItems, realisasiSumber, setRealisasiSumber,
  tahun, loadingData, onFetchAll,
  isLight = false, sskVersi, pilihVersi, sumberDinolkan,
  pilihanVersi, onGantiPilihanVersi, versiRekap, masterOpts,
}: Props) {
  const { aktif, tema } = useSumberKinerja();
  const kodeAktif = useMemo(() => aktif.map(s => s.kode), [aktif]);
  const ringkasVersi = ringkasVersiRekap(versiRekap, pilihanVersi);
  const tanpaVersi   = sumberTanpaVersi(versiRekap);
  const { items: versiItems, loading: versiLoading } = useDaftarVersiSsk(tahun, realisasiSumber);
  // Satu sumber untuk label layar, kop berkas, dan nama berkas (CONCEPT-kinerja-versi-cetak §1.3).
  const versiDetail = versiCetak(versiItems, sskVersi.tipe, sskVersi.seq);
  const versiLabel  = versiDetail.label;
  // Surface/teks dari lib/theme; aksen ungu/pink Kinerja tetap lokal.
  const t = uiTheme(isLight);
  const cSurface     = t.card;
  const cSurfaceForm = isLight ? 'rgba(139,92,246,.06)' : 'rgba(4,44,83,.8)';
  const cBorder      = isLight ? 'rgba(139,92,246,.18)' : '#0C447C';
  const cTextPrimary = t.text;
  const cTextSub     = t.textSub;
  const cTextSubAlt  = t.textSubAlt;
  const cTableHeadBg = isLight ? 'linear-gradient(135deg,rgba(139,92,246,.14),rgba(236,72,153,.10))' : 'rgba(4,44,83,.9)';
  const theme = tema(realisasiSumber);

  // State lokal panel (filter UI)
  const [cetakView, setCetakView] = useState<'detail'|'rekap'|'indikator'|'rko'>('detail');
  const [rkoBahan, setRkoBahan] = useState<BahanRko | null>(null);
  const [rkoLoading, setRkoLoading] = useState(false);
  const rkoGiliranRef = useRef(0);
  // null = semua tab; array = tab yang dicentang (kode sumber).
  const [rkoTabPilih, setRkoTabPilih] = useState<string[] | null>(null);
  const [bukaTabRko, setBukaTabRko] = useState(false);
  const tabRkoRef = useRef<HTMLDivElement>(null);
  const [cetakBulan, setCetakBulan] = useState<number | 'semua'>('semua');
  const [rekapBulan, setRekapBulan] = useState<number>(0);
  const [rekapDepth, setRekapDepth] = useState<'program'|'kegiatan'|'subkegiatan'|'ssk'|'full'>('ssk');
  const [kelompokPilih, setKelompokPilih] = useState<number>(0);
  // Filter Kelompok Rekening Rekap (gabungan semua sumber, berdampingan dengan Kelompok Belanja).
  const [kelRekPilih, setKelRekPilih] = useState<string>('');
  const [indikatorTingkat, setIndikatorTingkat] = useState<TingkatIndikator[]>([]);
  // Kolom tanda tangan ikut atau tidak — satu centang untuk Rekap & Detail, layar & berkas (keputusan pemilik 2026-12-02).
  const [pakaiTtd, setPakaiTtd] = useState(true);
  // Bundel: sumber yang ikut diunduh + cakupan bulan bagian detailnya.
  const [bundelSumber, setBundelSumber] = useState<SumberSSK[]>([]);
  const [bundelBulan,  setBundelBulan]  = useState<'ikut'|'semua'|number>('ikut');
  const [bukaPilihan,  setBukaPilihan]  = useState(false);
  const pilihanRef = useRef<HTMLDivElement>(null);
  const [kelompokRekMap, setKelompokRekMap] = useState<Partial<Record<SumberSSK, KelompokRekeningRow[]>>>({});
  const muatKelompokRek = useCallback(async () => {
    // Kosongkan dulu: selama daftar tahun ini belum termuat, filter kelompok rekening tidak boleh memakai nama tahun lalu.
    setKelompokRekMap({});
    // Nama kelompok per sumber dibaca untuk Detail aktif DAN Detail bundel (sumber lain).
    const hasil = await Promise.all(kodeAktif.map(async sm => {
      try {
        const d = await fetchJson<unknown>(`/api/kinerja/kelompok-rekening?tahun=${encodeURIComponent(tahun)}&sumber=${sm}`);
        return [sm, d.ok ? (((d as unknown as { rows?: KelompokRekeningRow[] }).rows) ?? []) : []] as const;
      } catch { return [sm, []] as const; }
    }));
    setKelompokRekMap(Object.fromEntries(hasil) as Partial<Record<SumberSSK, KelompokRekeningRow[]>>);
  }, [tahun, kodeAktif]);
  useEffect(() => { queueMicrotask(() => void muatKelompokRek()); }, [muatKelompokRek]);
  // Bahan Cetak RKO semua tab dimuat saat view RKO dibuka (atau tahun/sumber aktif berubah).
  const muatRko = useCallback(async () => {
    const giliran = ++rkoGiliranRef.current;
    setRkoLoading(true);
    setRkoBahan(null);
    try {
      const bahan = await muatBahanRko(tahun, kodeAktif, pilihanVersi, url => fetchJson<unknown>(url));
      if (giliran !== rkoGiliranRef.current) return;
      setRkoBahan(bahan);
    } catch {
      if (giliran === rkoGiliranRef.current) setRkoBahan({ bagian: [], gagal: [] });
    } finally {
      if (giliran === rkoGiliranRef.current) setRkoLoading(false);
    }
  }, [tahun, kodeAktif, pilihanVersi]);
  useEffect(() => {
    if (cetakView !== 'rko') return;
    let batal = false;
    queueMicrotask(() => { if (!batal) void muatRko(); });
    return () => { batal = true; };
  }, [cetakView, muatRko]);
  // Kode sumber yang dinonaktifkan/dihapus tidak ikut bundel.
  useEffect(() => {
    queueMicrotask(() => setBundelSumber(prev => prev.filter(sm => kodeAktif.includes(sm))));
  }, [kodeAktif]);
  const kelompokRek = useMemo(() => kelompokRekMap[realisasiSumber] ?? [], [kelompokRekMap, realisasiSumber]);

  // Pola penutupan dropdown se-repo (OpsiDropdown, SoftSelect): klik di luar +
  // Escape. Panelnya bersarang di wrapper yang sama dengan tombolnya, jadi satu
  // ref cukup — tidak ada portal yang harus diperiksa terpisah.
  useEffect(() => {
    if (!bukaPilihan && !bukaTabRko) return;
    const klikLuar = (e: MouseEvent) => {
      if (bukaPilihan && !pilihanRef.current?.contains(e.target as Node)) setBukaPilihan(false);
      if (bukaTabRko && !tabRkoRef.current?.contains(e.target as Node)) setBukaTabRko(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setBukaPilihan(false);
      setBukaTabRko(false);
    };
    document.addEventListener('mousedown', klikLuar);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', klikLuar);
      document.removeEventListener('keydown', esc);
    };
  }, [bukaPilihan, bukaTabRko]);

  // Rekap dihitung SEKALI di sini, dipakai bilah alat (unduh) DAN tabel. Dua
  // pemanggilan = dua jawaban kalau salah satunya kelewat disesuaikan, dan yang
  // diunduh wajib memuat angka yang persis sama dengan yang dilihat di layar.
  const bulanRekapAda   = bulanTersedia(realisasiAllRows);
  // Pemilih bulan menawarkan Jan–Des TANPA SYARAT. Dulu ia cuma menawarkan bulan
  // yang punya baris realisasi, jadi tahun yang SSK-nya sudah terisi tapi
  // realisasinya belum di-Init sama sekali tidak bisa direkap — padahal pagu &
  // targetnya sudah ada, dan "berapa yang seharusnya sudah terserap" itu
  // pertanyaan yang sah sebelum realisasi pertama masuk.
  //
  // Harganya satu: "Realisasi Rp 0" jadi mungkin muncul di dokumen. Karena itu
  // ia TIDAK dibiarkan berdiri sendiri — `hasil.tanpaRealisasi` memasang catatan
  // di bawah tabel, di layar DAN di berkasnya.
  const bulanBawaan = () => {
    if (bulanRekapAda.length > 0) return Math.max(...bulanRekapAda);
    // Belum ada realisasi sama sekali. Tahun berjalan → bulan ini; tahun lain →
    // Desember, sebab tahun yang sudah lewat (atau belum mulai) tidak punya
    // "bulan ini" yang berarti apa pun.
    const kini = new Date();
    return tahun === String(kini.getFullYear()) ? kini.getMonth() + 1 : 12;
  };
  const bulanRekapPilih = rekapBulan === 0 ? bulanBawaan() : rekapBulan;
  const masterKelompok = useMemo(() => masterOpts.kelompokBelanja ?? [], [masterOpts.kelompokBelanja]);
  const rkoBagian = rkoBahan?.bagian ?? [];
  const rkoAda = rkoBagian.length > 0;
  const rkoBagianTampil = rkoTabPilih === null ? rkoBagian : rkoBagian.filter(b => rkoTabPilih.includes(b.sumber));
  const rkoTampilAda = rkoBagianTampil.length > 0;
  const rkoVersi = rkoBagianTampil.filter(b => b.versiLabel !== '—' || b.tanpaVersiMurni)
    .map(b => `${labelSumber(b.sumber, aktif)} ${b.tanpaVersiMurni ? 'tidak punya versi Murni' : b.versiLabel}`).join(' · ');
  const centangTabRko = (sumber: string, nyala: boolean) => {
    const sekarang = rkoTabPilih ?? rkoBagian.map(b => b.sumber);
    setRkoTabPilih(nyala ? [...sekarang, sumber] : sekarang.filter(x => x !== sumber));
  };
  const paramRko = () => ({
    bagian: rkoBagianTampil.map(b => ({
      sumber: b.sumber, label: labelSumber(b.sumber, aktif), rows: b.rows,
      ...(b.versiLabel !== '—' ? { versi: b.versiLabel } : {}),
      kelompokRekening: b.kelompokRekening,
    })),
    tahun, kelompokBelanja: masterKelompok,
  });
  const doExportRkoExcel = () => exportRkoSemuaExcel(paramRko());
  const doExportRkoPdf   = () => exportRkoSemuaPdf(paramRko());
  const opsiKelompok = useMemo(() => opsiKelompokBelanja(masterKelompok), [masterKelompok]);
  const labelKelompok = namaKelompokPilih(kelompokPilih, masterKelompok);
  // Pilihan Kelompok Rekening Rekap = gabungan master semua sumber.
  const semuaKelompokRek = useMemo(
    () => kodeAktif.flatMap(sm => kelompokRekMap[sm] ?? []),
    [kelompokRekMap, kodeAktif],
  );
  const opsiKelRek = useMemo(() => opsiKelompokRekening(semuaKelompokRek), [semuaKelompokRek]);
  // Pilihan yang tidak ada di daftar (mis. daftar kelompok belum termuat/gagal) = tanpa filter.
  const kelRekEfektif = useMemo(
    () => (opsiKelRek.some(o => o.value === kelRekPilih) ? kelRekPilih : ''),
    [opsiKelRek, kelRekPilih],
  );
  const labelKelRek = namaKelompokRekeningFilter(kelRekEfektif);
  const kelompokRekeningBisa = kedalamanDukungKelompokRekening(rekapDepth);
  const kelompokRekAktif = kelompokRekeningDitampilkan(kelRekEfektif, rekapDepth);
  const itemsKelompokBelanja = useMemo(
    () => saringItemKelompok(realisasiAllItems, kelompokPilih),
    [realisasiAllItems, kelompokPilih],
  );
  // `realisasiAllItems` sudah membawa nama & urutan Kelompok Rekening dari muatBahanRekap.
  const itemsKelompok = useMemo(
    () => saringItemKelompokRekening(itemsKelompokBelanja, kelRekEfektif),
    [itemsKelompokBelanja, kelRekEfektif],
  );
  const cidKelompok = useMemo(() => new Set(itemsKelompok.map(it => it.canonical_id)), [itemsKelompok]);
  const adaFilterKelompok = kelompokPilih !== 0 || labelKelRek !== null;
  const rowsKelompok = useMemo(
    () => adaFilterKelompok ? realisasiAllRows.filter(r => cidKelompok.has(r.ssk_canonical_id || '')) : realisasiAllRows,
    [realisasiAllRows, adaFilterKelompok, cidKelompok],
  );
  const cidKelompokDetail = useMemo(
    () => new Set(saringItemKelompok(realisasiSumberItems, kelompokPilih).map(it => it.canonical_id)),
    [realisasiSumberItems, kelompokPilih],
  );
  const rowsDetail = useMemo(
    () => kelompokPilih === 0 ? realisasiRows : realisasiRows.filter(r => cidKelompokDetail.has(r.ssk_canonical_id || '')),
    [realisasiRows, kelompokPilih, cidKelompokDetail],
  );
  // Kelompok Rekening tiap baris Detail (dari item SSK sumber yang dibuka).
  const kelompokCidDetail = useMemo(
    () => new Map(realisasiSumberItems.map(it => [it.canonical_id, it.kelompok_rekening_id ?? null])),
    [realisasiSumberItems],
  );
  const rowsDetailKel = useMemo(
    () => rowsDetail.map(r => ({
      ...r, kelompok_rekening_id: r.ssk_canonical_id ? (kelompokCidDetail.get(r.ssk_canonical_id) ?? null) : null,
    })),
    [rowsDetail, kelompokCidDetail],
  );
  const petaNamaKelompok = useMemo(() => new Map(kelompokRek.map(k => [k.id, k.nama])), [kelompokRek]);
  const pakaiKelompokDetail = kelompokRek.length > 0;
  const rekap = useMemo(
    () => bulanRekapPilih === 0
      ? null
      : hitungRekap(rowsKelompok, itemsKelompok, bulanRekapPilih, rekapDepth, LABEL_TOTAL_REKAP, kelompokRekAktif),
    [rowsKelompok, itemsKelompok, bulanRekapPilih, rekapDepth, kelompokRekAktif],
  );
  const rekapIndikator = useMemo(
    () => bulanRekapPilih === 0 || masterOpts.sskRows.length === 0
      ? null
      : hitungRekapIndikator({
          items: realisasiAllItems, rows: realisasiAllRows, sdBulan: bulanRekapPilih,
          sskRows: masterOpts.sskRows, daftarIndikator: masterOpts.indikatorRenaksi ?? [],
        }),
    [realisasiAllRows, realisasiAllItems, bulanRekapPilih, masterOpts.sskRows, masterOpts.indikatorRenaksi],
  );
  // Saring tingkat untuk tampilan, unduhan, dan salinan LKJIP — total & angka induk tetap dari seluruh tingkat.
  const rekapIndikatorTampil = useMemo(
    () => rekapIndikator && indikatorTingkat.length
      ? { ...rekapIndikator, baris: rekapIndikator.baris.filter(b => indikatorTingkat.some(t => t === b.level)) }
      : rekapIndikator,
    [rekapIndikator, indikatorTingkat],
  );

  // Sumber yang benar-benar ada datanya — bawaan pilihan, supaya bundel tidak
  // berisi sheet kosong yang membuat berkasnya lebih sulit dibaca, bukan lebih
  // lengkap. "Semua sumber" tetap tersedia.
  const sumberBerdata = kodeAktif.filter(sm => rowsKelompok.some(r => r.sumber === sm));

  const bagianDetail = (): BagianDetail[] => bundelSumber.map(sm => {
    const rows = rowsKelompok.filter(r => r.sumber === sm);
    const ada  = bulanBerdata(rows);
    const bulan = bundelBulan === 'semua' ? ada
      : bundelBulan === 'ikut' ? ada.filter(x => x <= bulanRekapPilih)
      : ada.filter(x => x === bundelBulan);
    // Versi bagian detail = versi yang dipakai REKAP untuk sumber itu, bukan pemilih view Detail.
    // Sumber tanpa versi untuk pilihan ini tidak punya baris, jadi labelnya tak pernah tercetak.
    const v = versiRekap.find(x => x.sumber === sm);
    const kel = kelompokRekMap[sm] ?? [];
    return {
      sumber: sm, rows, bulan, versi: v?.tipe ? labelVersi(v.tipe, v.seq) : '—',
      ...(kel.length > 0 ? { kelompokRekening: kel } : {}),
    };
  });

  const paramRekap = () => ({
    baris: rekap!.baris, yatim: rekap!.yatim, tanpaRealisasi: rekap!.tanpaRealisasi,
    sumberDinolkan, versiRekap, pilihanVersi, tahun, ttd: pakaiTtd,
    namaBulan: CRR_BULAN_LABELS[bulanRekapPilih-1],
    kelompok: labelKelompok,
    kelompokRekening: labelKelRek,
  });
  // Dropdown MENGUBAH hasil dua tombol yang sudah ada — tidak menambah tombol.
  // Tanpa sumber dicentang, hasilnya persis seperti sebelumnya: rekap saja.
  const doExportRekapExcel = () => { if (!rekap) return;
    const d = bagianDetail();
    return d.length ? exportBundelExcel({ ...paramRekap(), detail: d }) : exportRekapExcel(paramRekap()); };
  const doExportRekapPdf = () => { if (!rekap) return;
    const d = bagianDetail();
    return d.length ? exportBundelPdf({ ...paramRekap(), detail: d }) : exportRekapPdf(paramRekap()); };
  const paramIndikator = () => ({
    hasil: rekapIndikatorTampil!, tahun, ttd: pakaiTtd,
    namaBulan: CRR_BULAN_LABELS[bulanRekapPilih - 1] ?? '-',
    versiRekap, pilihanVersi, sumberDinolkan,
  });
  const doExportIndikatorExcel = () => { if (!rekapIndikatorTampil) return; return exportRekapIndikatorExcel(paramIndikator()); };
  const doExportIndikatorPdf   = () => { if (!rekapIndikatorTampil) return; return exportRekapIndikatorPdf(paramIndikator()); };

  // Group rows by bulan
  const grouped: Record<number, RealRow[]> = {};
  for (let b = 1; b <= 12; b++) {
    const rows = rowsDetailKel.filter(r => r.bulan === b);
    if (rows.length > 0) grouped[b] = rows;
  }
  const bulanAda = Object.keys(grouped).map(Number).sort((a,b) => a-b);

  // Pilihan bulan itu milik SUMBER yang sedang dibuka — memilih Februari di GAJI
  // lalu pindah ke BLUD (yang cuma punya Januari) meninggalkan angka 2 yang tidak
  // ada di daftar bulan mana pun: pemilihnya jatuh ke placeholder "—" dan tabelnya
  // kosong, padahal sumbernya berdata. Diturunkan, BUKAN disetel ulang lewat efek —
  // efek baru berjalan setelah satu render memakai nilai basi, dan gampang
  // berkelahi dengan pilihan yang baru saja ditekan orangnya.
  const bulanEfektif = typeof cetakBulan === 'number' && bulanAda.includes(cetakBulan)
    ? cetakBulan
    : 'semua';
  const bulanTampil = bulanEfektif === 'semua'
    ? bulanAda
    : bulanAda.filter(b => b === bulanEfektif);

  // Table columns definition
  const tHead = ['No','Uraian Kegiatan', ...(pakaiKelompokDetail ? ['Kelompok Rekening'] : []), 'Pagu (Rp)','Target Fisik','Real Fisik','% Fisik',
    'Akum. Target','Akum. Real Fisik','Akum. % Fisik',
    'Real Keuangan (Rp)','% Real Keu','Akum. Keuangan (Rp)','Akum. % Keuangan','Deviasi Fisik %','Deviasi Keuangan %'];

  const thPrint: React.CSSProperties = {
    padding:'5px 7px', border:`1px solid ${cBorder}`,
    fontWeight:700, fontSize:'10px', textTransform:'uppercase',
    color: isLight?'#5B21B6':'#E6F1FB', background:cTableHeadBg, whiteSpace:'nowrap', textAlign:'center',
  };
  const tdP = (align: 'left'|'right'|'center' = 'right'): React.CSSProperties => ({
    padding:'5px 7px', border:`1px solid ${cBorder}`, fontSize:'11px',
    color:cTextPrimary, textAlign: align, verticalAlign:'middle',
  });

  // Export wrappers (pure call to _exports.ts). `bulanTampil` dioper supaya
  // berkasnya memuat bulan yang SAMA dengan tabel di layar — Print sudah begitu
  // sejak awal (ia mencetak DOM), jadi tanpa ini tiga tombol di satu bilah
  // berbeda pendapat soal bulan mana yang dimaksud.
  const kelExport = pakaiKelompokDetail ? kelompokRek : undefined;
  const doExportRealisasiExcel = () => exportRealisasiExcel({ rows: rowsDetailKel, sumber: realisasiSumber, tahun, bulan: bulanTampil, versi: versiDetail, ttd: pakaiTtd, kelompok: labelKelompok, kelompokRekening: kelExport });
  const doExportRealisasiPdf   = () => exportRealisasiPdf  ({ rows: rowsDetailKel, sumber: realisasiSumber, tahun, bulan: bulanTampil, versi: versiDetail, ttd: pakaiTtd, kelompok: labelKelompok, kelompokRekening: kelExport });

  return (
    <div id="cetak-area" style={{ padding:'20px' }}>
      {/* Sumber selector + Tab Rekap dalam 1 baris — selalu tampil */}
      <div className="no-print" style={{ display:'flex', flexWrap:'wrap', gap:'8px', marginBottom:'14px', alignItems:'center' }}>
        <PillTabGroup isLight={isLight} ariaLabel="Sumber data">
          {aktif.map(s => (
            <PillTab key={s.kode} active={cetakView === 'detail' && realisasiSumber === s.kode} isLight={isLight}
              onClick={() => { setRealisasiSumber(s.kode); setCetakView('detail'); }}
              style={cetakView !== 'detail' ? { opacity: .55 } : undefined}>
              {s.nama || s.kode}
            </PillTab>
          ))}
        </PillTabGroup>
        <PillTabGroup isLight={isLight} ariaLabel="Tampilan cetak">
          <PillTab active={cetakView === 'rekap'} isLight={isLight}
            onClick={() => { const next = cetakView === 'rekap' ? 'detail' : 'rekap'; setCetakView(next); if (next === 'rekap') onFetchAll(); }}>
            Rekap
          </PillTab>
          <PillTab active={cetakView === 'indikator'} isLight={isLight}
            onClick={() => { const next = cetakView === 'indikator' ? 'detail' : 'indikator'; setCetakView(next); if (next === 'indikator') onFetchAll(); }}>
            Per Indikator Renaksi
          </PillTab>
          <PillTab active={cetakView === 'rko'} isLight={isLight}
            onClick={() => setCetakView(cetakView === 'rko' ? 'detail' : 'rko')}>
            RKO
          </PillTab>
        </PillTabGroup>
      </div>

      {/* Toolbar */}
      {cetakView === 'rekap' ? (() => {
        const allBulanRekap = Array.from({ length: 12 }, (_, i) => i + 1);
        const selectedBulan = bulanRekapPilih;
        return (
          <div className="no-print" style={{ background:cSurfaceForm, border:'1px solid #0891b2', borderRadius:'12px', padding:'12px 16px', marginBottom:'14px', display:'flex', flexDirection:'column', gap:'8px' }}>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:'8px' }}>
              <div>
                <div style={{ fontSize:'13px', fontWeight:700, color:cTextPrimary }}>
                  <BarChart3 size="1em" style={{ marginRight:'6px', color:'#0891b2', display:'inline', verticalAlign:'-0.125em' }} />
                  Rekap Semua Sumber — {tahun}
                </div>
                <div style={{ fontSize:'11px', color:cTextSub, marginTop:'2px' }}>
                  S/D Bulan {selectedBulan > 0 ? CRR_BULAN_LABELS[selectedBulan-1] : '—'}
                  {labelKelompok ? ` · Kelompok Belanja: ${labelKelompok}` : ''}
                  {labelKelRek ? ` · Kelompok Rekening: ${labelKelRek}` : ''}
                </div>
                {/* Versinya disebut di bilah alat JUGA, bukan cuma di kop yang
                    tercetak: yang memilih perlu melihat akibat pilihannya
                    sebelum menekan unduh. */}
                <div style={{ fontSize:'10px', color:cTextSub, marginTop:'2px' }}>
                  <GitBranch size="1em" style={{ marginRight:'4px', display:'inline', verticalAlign:'-0.125em' }} />{ringkasVersi}
                </div>
              </div>
              <div style={{ display:'flex', gap:'6px', flexWrap:'wrap', alignItems:'center' }}>
                {/* Dua keadaan, bukan pemilih per sumber: Rekap menjumlah SEMUA
                    sumber dan tiap sumber punya riwayat versinya sendiri.
                    Sumber yang belum berperubahan memberi angka yang sama di
                    kedua pilihan, jadi pilihan ini tidak pernah menyesatkan
                    untuk sumber itu. */}
                <SoftSelect<PilihanVersiRekap>
                  value={pilihanVersi}
                  onChange={(v) => onGantiPilihanVersi(v)}
                  minWidth={210}
                  options={OPSI_VERSI_REKAP}
                />
                <SoftSelect
                  value={rekapBulan}
                  onChange={(v) => setRekapBulan(v)}
                  minWidth={190}
                  options={[
                    { value: 0, label: 'S/D Bulan Terakhir' },
                    ...allBulanRekap.map(b => ({
                      value: b,
                      // Bulan yang belum punya baris realisasi tetap ditawarkan,
                      // tapi ditandai — supaya orang tidak menyangka angkanya
                      // hilang, dan tahu apa yang akan ia dapat sebelum memilih.
                      label: `S/D ${CRR_BULAN_LABELS[b-1]}${bulanRekapAda.includes(b) ? '' : ' (belum ada realisasi)'}`,
                    })),
                  ]}
                />
                <SoftSelect
                  value={rekapDepth}
                  onChange={(v) => setRekapDepth(v as 'program'|'kegiatan'|'subkegiatan'|'ssk'|'full')}
                  minWidth={200}
                  options={[
                    { value: 'program',     label: 'S/D Program' },
                    { value: 'kegiatan',    label: 'S/D Kegiatan' },
                    { value: 'subkegiatan', label: 'S/D Subkegiatan' },
                    { value: 'ssk',         label: 'S/D Uraian SSK' },
                    { value: 'full',        label: 'Termasuk Rekening Belanja' },
                  ]}
                />
                <span style={{ display:'inline-flex', alignItems:'center', gap:'6px' }}>
                  <span style={{ fontSize:'10px', fontWeight:700, color:cTextSubAlt, textTransform:'uppercase' }}>Kelompok Belanja</span>
                  <SoftSelect
                    value={kelompokPilih}
                    onChange={(v) => setKelompokPilih(Number(v))}
                    minWidth={200}
                    disabled={rekapDepth !== 'full'}
                    options={opsiKelompok}
                  />
                </span>
                {opsiKelRek.length > 1 && (
                  <span style={{ display:'inline-flex', alignItems:'center', gap:'6px' }}>
                    <span style={{ fontSize:'10px', fontWeight:700, color:cTextSubAlt, textTransform:'uppercase' }}>Kelompok Rekening</span>
                    <SoftSelect
                      value={kelRekEfektif}
                      onChange={(v) => setKelRekPilih(String(v))}
                      minWidth={200}
                      disabled={!kelompokRekeningBisa}
                      options={opsiKelRek}
                    />
                  </span>
                )}
                <div ref={pilihanRef} style={{ position:'relative' }}>
                  <button type="button" onClick={() => setBukaPilihan(v => !v)}
                    aria-haspopup="true" aria-expanded={bukaPilihan}
                    style={{ display:'inline-flex', alignItems:'center', gap:'6px',
                      padding:'7px 14px', borderRadius:'8px', fontSize:'11px', fontWeight:700, cursor:'pointer',
                      border:`1.5px solid ${bundelSumber.length ? '#0891b2' : cBorder}`, color: bundelSumber.length ? '#0891b2' : cTextSub,
                      background: isLight?'#FFFFFF':'rgba(4,44,83,.6)' }}>
                    {bundelSumber.length === 0 ? 'Sertakan detail…' : `Detail: ${bundelSumber.length} sumber`}
                    <ChevronDown size={12} style={{ transition:'transform .2s', transform: bukaPilihan ? 'rotate(180deg)' : 'none', flexShrink:0 }} />
                  </button>
                  {bukaPilihan && (
                    <div style={{ position:'absolute', top:'calc(100% + 6px)', right:0, zIndex:30, minWidth:'250px',
                      background:cSurface, border:`1px solid ${cBorder}`, borderRadius:'10px', padding:'10px 12px',
                      boxShadow:'0 8px 24px rgba(0,0,0,.18)' }}>
                      <div style={{ fontSize:'10px', fontWeight:700, color:cTextSubAlt, textTransform:'uppercase', marginBottom:'6px' }}>
                        Sumber yang ikut diunduh
                      </div>
                      {kodeAktif.map(sm => {
                        const kosong = !sumberBerdata.includes(sm);
                        return (
                          <label key={sm} style={{ display:'flex', alignItems:'center', gap:'8px', padding:'3px 0',
                            fontSize:'11px', color: kosong ? cTextSub : cTextPrimary, cursor:'pointer' }}>
                            <input type="checkbox" checked={bundelSumber.includes(sm)}
                              onChange={e => setBundelSumber(p => e.target.checked ? [...p, sm] : p.filter(x => x !== sm))} />
                            {labelSumber(sm, aktif)}{kosong && <span style={{ fontSize:'10px' }}>(belum ada data)</span>}
                          </label>
                        );
                      })}
                      <div style={{ display:'flex', gap:'6px', margin:'8px 0' }}>
                        <button type="button" onClick={() => setBundelSumber(sumberBerdata)}
                          style={{ fontSize:'10px', padding:'4px 8px', borderRadius:'6px', cursor:'pointer',
                            border:`1px solid ${cBorder}`, background:'transparent', color:cTextSub }}>Yang ada datanya</button>
                        <button type="button" onClick={() => setBundelSumber([])}
                          style={{ fontSize:'10px', padding:'4px 8px', borderRadius:'6px', cursor:'pointer',
                            border:`1px solid ${cBorder}`, background:'transparent', color:cTextSub }}>Kosongkan</button>
                      </div>
                      <div style={{ fontSize:'10px', fontWeight:700, color:cTextSubAlt, textTransform:'uppercase', margin:'8px 0 4px' }}>
                        Bulan bagian detail
                      </div>
                      <SoftSelect
                        value={bundelBulan as string | number}
                        onChange={(v) => setBundelBulan(v === 'ikut' || v === 'semua' ? v : Number(v))}
                        minWidth={220}
                        options={[
                          { value: 'ikut'  as string|number, label: `Ikut rekap (s/d ${CRR_BULAN_LABELS[bulanRekapPilih-1] ?? '—'})` },
                          { value: 'semua' as string|number, label: 'Semua bulan berdata' },
                          ...bulanRekapAda.map(bl => ({ value: bl as string|number, label: `Hanya ${CRR_BULAN_LABELS[bl-1]}` })),
                        ]}
                      />
                    </div>
                  )}
                </div>
                <label className="no-print" data-tooltip="Sertakan kolom tanda tangan (Mengetahui & Yang membuat) di cetakan, Excel, dan PDF"
                  style={{ display:'inline-flex', alignItems:'center', gap:'6px', fontSize:'11px', fontWeight:600, color:cTextSub, cursor:'pointer', userSelect:'none' }}>
                  <input type="checkbox" checked={pakaiTtd} onChange={e => setPakaiTtd(e.target.checked)} />
                  Tanda tangan
                </label>
                <PrimaButton variant="purple" iconLeft={<Printer size={14} />} onClick={() => window.print()}>
                  Print
                </PrimaButton>
                <DownloadButton variant="excel" label="Excel" onClick={doExportRekapExcel} disabled={!rekap} />
                <DownloadButton variant="pdf"   label="PDF"   onClick={doExportRekapPdf}   disabled={!rekap} />
                {/* Salinan Drive = s.d. bulan berjalan, kedalaman S/D Uraian SSK (konsep §14) — versinya ikut pilihan layar. */}
                <BukaDiDrive kunci={adaFilterKelompok ? null : `kinerja:${tahun}:${pilihanVersi === 'murni' ? 'rekap-murni' : 'rekap'}`} />
                <SalinKeLkjip
                  salinan={rekap ? salinanKinerjaRekap({ tahun: Number(tahun), sdBulan: bulanRekapPilih, versi: pilihanVersi, kedalaman: rekapDepth,
                    ...(kelompokPilih !== 0 ? { kelompokBelanja: kelompokPilih, kelompokNama: labelKelompok ?? undefined } : {}),
                    ...(kelRekEfektif ? { kelompokRekening: kelRekEfektif } : {}) }) : null}
                  tabel={() => document.querySelector<HTMLTableElement>('table[data-salin-lkjip="kinerja-rekap"]')}
                  alasanMati="Muat rekapnya dulu." />
              </div>
            </div>
          </div>
        );
      })() : cetakView === 'rko' ? (
      <div className="no-print" style={{ background:cSurfaceForm, border:`1px solid ${cBorder}`, borderRadius:'12px', padding:'12px 16px', marginBottom:'14px', display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:'8px' }}>
        <div>
          <div style={{ fontSize:'13px', fontWeight:700, color:cTextPrimary }}>
            <Printer size="1em" style={{ marginRight:'6px', color:theme.color, display:'inline', verticalAlign:'-0.125em' }} />
            Cetak RKO Semua Tab — {tahun}
          </div>
          <div style={{ fontSize:'11px', color:cTextSub, marginTop:'2px' }}>
            {rkoAda ? `${rkoBagianTampil.length} dari ${rkoBagian.length} tab RKO · ${pilihanVersi === 'murni' ? 'versi Murni' : 'versi berlaku'} tiap sumber` : 'Belum ada sumber E-Anggaran aktif'}
          </div>
          {rkoVersi && (
            <div style={{ fontSize:'10px', color:cTextSub, marginTop:'2px' }}>
              <GitBranch size="1em" style={{ marginRight:'4px', display:'inline', verticalAlign:'-0.125em' }} />{rkoVersi}
            </div>
          )}
          {rkoBahan && rkoBahan.gagal.length > 0 && (
            <div style={{ fontSize:'10px', color:'#B45309', marginTop:'2px' }}>
              Gagal dimuat: {rkoBahan.gagal.map(g => labelSumber(g.sumber, aktif)).join(', ')}
            </div>
          )}
        </div>
        <div style={{ display:'flex', gap:'6px', flexWrap:'wrap', alignItems:'center' }}>
          <SoftSelect<PilihanVersiRekap>
            value={pilihanVersi}
            onChange={(v) => onGantiPilihanVersi(v)}
            minWidth={210}
            options={OPSI_VERSI_REKAP}
          />
          <div ref={tabRkoRef} style={{ position:'relative' }}>
            <button type="button" onClick={() => setBukaTabRko(v => !v)} disabled={!rkoAda || rkoLoading}
              aria-haspopup="true" aria-expanded={bukaTabRko}
              style={{ display:'inline-flex', alignItems:'center', gap:'6px', padding:'7px 14px', borderRadius:'8px', fontSize:'11px', fontWeight:700, cursor: rkoAda ? 'pointer' : 'default',
                border:`1.5px solid ${rkoTabPilih === null ? cBorder : theme.color}`, color: rkoTabPilih === null ? cTextSub : theme.color,
                background: isLight ? '#FFFFFF' : 'rgba(4,44,83,.6)', opacity: rkoAda ? 1 : .6 }}>
              Tab: {rkoBagianTampil.length}/{rkoBagian.length}
              <ChevronDown size={12} style={{ transition:'transform .2s', transform: bukaTabRko ? 'rotate(180deg)' : 'none', flexShrink:0 }} />
            </button>
            {bukaTabRko && (
              <div style={{ position:'absolute', top:'calc(100% + 6px)', right:0, zIndex:30, minWidth:'240px', background:cSurface, border:`1px solid ${cBorder}`, borderRadius:'10px', padding:'10px 12px', boxShadow:'0 8px 24px rgba(0,0,0,.18)' }}>
                <div style={{ fontSize:'10px', fontWeight:700, color:cTextSubAlt, textTransform:'uppercase', marginBottom:'6px' }}>Tab yang ikut dicetak</div>
                {rkoBagian.map(b => {
                  const nyala = rkoTabPilih === null || rkoTabPilih.includes(b.sumber);
                  return (
                    <label key={b.sumber} style={{ display:'flex', alignItems:'center', gap:'8px', padding:'3px 0', fontSize:'11px', color: b.rows.length === 0 ? cTextSub : cTextPrimary, cursor:'pointer' }}>
                      <input type="checkbox" checked={nyala} onChange={e => centangTabRko(b.sumber, e.target.checked)} />
                      <span>{labelSumber(b.sumber, aktif)}</span>
                      {b.tanpaVersiMurni && <span style={{ fontSize:'10px', color:cTextSub }}>(tanpa versi Murni)</span>}
                      {!b.tanpaVersiMurni && b.rows.length === 0 && <span style={{ fontSize:'10px', color:cTextSub }}>(belum ada data)</span>}
                    </label>
                  );
                })}
                <div style={{ display:'flex', gap:'6px', marginTop:'8px' }}>
                  <button type="button" onClick={() => setRkoTabPilih(null)}
                    style={{ fontSize:'10px', padding:'4px 8px', borderRadius:'6px', cursor:'pointer', border:`1px solid ${cBorder}`, background:'transparent', color:cTextSub }}>Semua</button>
                  <button type="button" onClick={() => setRkoTabPilih([])}
                    style={{ fontSize:'10px', padding:'4px 8px', borderRadius:'6px', cursor:'pointer', border:`1px solid ${cBorder}`, background:'transparent', color:cTextSub }}>Kosongkan</button>
                </div>
              </div>
            )}
          </div>
          <PrimaButton variant="purple" iconLeft={<Printer size={14} />} onClick={() => window.print()} disabled={!rkoTampilAda || rkoLoading}>Print</PrimaButton>
          <DownloadButton variant="excel" label="Excel" onClick={doExportRkoExcel} disabled={!rkoTampilAda || rkoLoading} />
          <DownloadButton variant="pdf" label="PDF" onClick={doExportRkoPdf} disabled={!rkoTampilAda || rkoLoading} />
        </div>
      </div>
      ) : cetakView === 'detail' ? (
      <div className="no-print" style={{ background:cSurfaceForm, border:`1px solid ${cBorder}`, borderRadius:'12px', padding:'12px 16px', marginBottom:'14px', display:'flex', flexDirection:'column', gap:'8px' }}>
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:'8px' }}>
          <div>
            <div style={{ fontSize:'13px', fontWeight:700, color:cTextPrimary, display:'flex', flexWrap:'wrap', alignItems:'center', gap:'10px' }}>
              <span>
                <Printer size="1em" style={{ marginRight:'6px', color:theme.color, display:'inline', verticalAlign:'-0.125em' }} />
                Cetak Realisasi {labelSumber(realisasiSumber, aktif)} — {tahun}
              </span>
              {/* Pemilih yang sama dengan tab Realisasi, tanpa "Buat Perubahan" — versi baru lahir di RKO. */}
              <VersiPickerKinerja
                value={sskVersi}
                items={versiItems}
                loading={versiLoading}
                onChange={v => pilihVersi(v)}
              />
            </div>
            <div style={{ fontSize:'11px', color:cTextSub, marginTop:'2px' }}>
              {bulanAda.length} bulan memiliki data &nbsp;·&nbsp; Berdasarkan SSK <strong style={{ color:cTextPrimary }}>{versiLabel}</strong>
              {labelKelompok ? <> &nbsp;·&nbsp; Kelompok <strong style={{ color:cTextPrimary }}>{labelKelompok}</strong></> : null}
            </div>
          </div>
          <div style={{ display:'flex', gap:'6px', flexWrap:'wrap', alignItems:'center' }}>
            <SoftSelect
              value={bulanEfektif}
              onChange={(v) => setCetakBulan(v === 'semua' ? 'semua' : Number(v))}
              minWidth={150}
              options={[
                { value: 'semua' as string | number, label: 'Semua Bulan' },
                ...bulanAda.map(b => ({ value: b as string | number, label: CRR_BULAN_LABELS[b-1] })),
              ]}
            />
            <SoftSelect
              value={kelompokPilih}
              onChange={(v) => setKelompokPilih(Number(v))}
              minWidth={230}
              options={opsiKelompok}
            />
            <label className="no-print" data-tooltip="Sertakan kolom tanda tangan (Mengetahui & Yang membuat) di cetakan, Excel, dan PDF"
              style={{ display:'inline-flex', alignItems:'center', gap:'6px', fontSize:'11px', fontWeight:600, color:cTextSub, cursor:'pointer', userSelect:'none' }}>
              <input type="checkbox" checked={pakaiTtd} onChange={e => setPakaiTtd(e.target.checked)} />
              Tanda tangan
            </label>
            <PrimaButton variant="primary" iconLeft={<Printer size={14} />} onClick={() => window.print()}>
              Print
            </PrimaButton>
            <DownloadButton variant="excel" label="Excel" onClick={doExportRealisasiExcel} disabled={bulanTampil.length === 0} />
            <DownloadButton variant="pdf" label="PDF" onClick={doExportRealisasiPdf} disabled={bulanTampil.length === 0} />
            {/* Drive hanya menyimpan Realisasi versi berlaku. */}
            <BukaDiDrive kunci={versiDetail.terbaru && kelompokPilih === 0 ? `kinerja:${tahun}:realisasi:${realisasiSumber}` : null} />
            {/* Satu tabel LKJIP = satu bulan; versi terbaru disalin sebagai Versi Berlaku supaya ikut Perubahan berikutnya. */}
            <SalinKeLkjip
              salinan={bulanEfektif === 'semua' ? null : salinanKinerjaDetail({ tahun: Number(tahun), sumber: realisasiSumber, bulan: bulanEfektif,
                versi: versiDetail.terbaru ? 'berlaku' : `${sskVersi.tipe}:${sskVersi.seq}`,
                ...(kelompokPilih !== 0 ? { kelompokBelanja: kelompokPilih, kelompokNama: labelKelompok ?? undefined } : {}) })}
              tabel={() => document.querySelector<HTMLTableElement>('table[data-salin-lkjip="kinerja-detail"]')}
              alasanMati="Pilih satu bulan dulu: satu tabel LKJIP memuat satu bulan." />
          </div>
        </div>
      </div>
      ) : null}

      {cetakView === 'rko' ? (() => {
        if (rkoLoading) return (
          <div style={{ padding:'40px', textAlign:'center', color:cTextSub, background:cSurface, borderRadius:'12px', border:`1px solid ${cBorder}` }}>Memuat data RKO semua tab...</div>
        );
        if (!rkoBahan || rkoBagian.length === 0) return (
          <div style={{ padding:'40px', textAlign:'center', color:cTextSub, background:cSurface, borderRadius:'12px', border:`1px solid ${cBorder}` }}>
            Belum ada sumber E-Anggaran aktif. Aktifkan sumber di menu Pengaturan.
          </div>
        );
        if (rkoBagianTampil.length === 0) return (
          <div style={{ padding:'40px', textAlign:'center', color:cTextSub, background:cSurface, borderRadius:'12px', border:`1px solid ${cBorder}` }}>
            Tidak ada tab RKO yang dipilih. Centang minimal satu tab di tombol &ldquo;Tab&rdquo;.
          </div>
        );
        const thK: React.CSSProperties = { padding:'5px 7px', border:`1px solid ${cBorder}`, fontWeight:700, fontSize:'10px', color: isLight?'#5B21B6':'#E6F1FB', background:cTableHeadBg, whiteSpace:'nowrap', textAlign:'center' };
        const tdK = (align: 'left'|'right'|'center' = 'right', tebal = false): React.CSSProperties => ({
          padding:'5px 7px', border:`1px solid ${cBorder}`, fontSize:'10px', color:cTextPrimary, textAlign: align, fontWeight: tebal ? 800 : 400, verticalAlign:'middle',
        });
        return (
          <div>
            {rkoBagianTampil.map(b => {
              const label = labelSumber(b.sumber, aktif);
              const dok = dokSsk(b.rows, b.sumber, tahun, b.versiLabel === '—' ? undefined : b.versiLabel, masterKelompok, b.kelompokRekening, label);
              return (
                <div key={b.sumber} className="print-page" style={{ background:cSurface, border:`1px solid ${cBorder}`, borderRadius:'12px', padding:'20px', marginBottom:'20px', boxShadow: isLight?'0 4px 16px rgba(0,0,0,.06)':'0 4px 16px rgba(0,0,0,.3)' }}>
                  <div style={{ textAlign:'center', marginBottom:'14px', borderBottom:`2px solid ${theme.color}`, paddingBottom:'12px' }}>
                    <div style={{ fontSize:'13px', fontWeight:800, color:cTextPrimary, textTransform:'uppercase' }}>RUMAH SAKIT JIWA DAERAH DR. AMINO GONDOHUTOMO</div>
                    <div style={{ fontSize:'11px', color:cTextSub, marginTop:'2px' }}>PROVINSI JAWA TENGAH</div>
                    <div style={{ fontSize:'13px', fontWeight:800, color:theme.color, marginTop:'8px', textTransform:'uppercase' }}>RENCANA KERJA DAN ANGGARAN (RKO) {label}</div>
                    <div style={{ fontSize:'11px', color:cTextSub, marginTop:'2px' }}>TAHUN {tahun} · {b.tanpaVersiMurni ? 'tanpa versi Murni' : `SSK ${b.versiLabel}`}</div>
                  </div>
                  {b.rows.length === 0 ? (
                    <div style={{ padding:'24px', textAlign:'center', color:cTextSub, fontSize:'12px' }}>
                      {b.tanpaVersiMurni
                        ? `${label} tidak punya versi Murni tahun ${tahun}.`
                        : b.versiLabel === '—' ? `Belum ada RKO untuk ${label} tahun ${tahun}.` : `Belum ada baris RKO ${label} versi ${b.versiLabel} tahun ${tahun}.`}
                    </div>
                  ) : (
                    <div className="kinerja-tabel-scroll">
                      <table style={{ minWidth:'max-content', borderCollapse:'collapse', fontSize:'10px' }}>
                        <thead>
                          <tr>{dok.kolom.map((k, i) => <th key={i} style={{ ...thK, textAlign: k.jenis === 'uraian' || k.jenis === 'teks' ? 'left' : 'center' }}>{k.judul}</th>)}</tr>
                        </thead>
                        <tbody>
                          {dok.baris.map((baris, ri) => {
                            const n = Math.min(baris.gabungKiri ?? 0, dok.kolom.length);
                            const tebal = !!baris.total || !!baris.tebal;
                            return (
                              <tr key={ri} style={{ background: baris.total ? 'rgba(12,68,124,.4)' : cSurface }}>
                                {n >= 2 ? (
                                  <>
                                    <td colSpan={n} style={tdK('left', tebal)}>
                                      {String(baris.sel.slice(0, n).find(v => v != null && v !== '') ?? '')}
                                    </td>
                                    {dok.kolom.slice(n).map((k, ci) => (
                                      <td key={ci} style={tdK(kolomAngka(k) ? 'right' : 'left', tebal)}>{teksSelLayar(k, baris.sel[ci + n])}</td>
                                    ))}
                                  </>
                                ) : dok.kolom.map((k, ci) => (
                                  <td key={ci} style={tdK(k.jenis === 'nomor' ? 'center' : kolomAngka(k) ? 'right' : 'left', tebal)}>{teksSelLayar(k, baris.sel[ci])}</td>
                                ))}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
      })() : cetakView === 'indikator' ? (() => {
        // ── PER INDIKATOR RENAKSI (§10.3): item SSK bertanda dikelompokkan per indikator ──
        if (bulanRekapPilih === 0 || !rekapIndikatorTampil) return (
          <div style={{ padding:'40px', textAlign:'center', color:cTextSub, background:cSurface, borderRadius:'12px', border:`1px solid ${cBorder}` }}>
            {loadingData ? 'Memuat data rekap...' : 'Belum ada data untuk tahun ' + tahun + '.'}
          </div>
        );
        const hasilInd = rekapIndikatorTampil;
        const thI: React.CSSProperties = { padding:'6px 8px', border:`1px solid ${cBorder}`, fontWeight:700, fontSize:'10px', color: isLight?'#5B21B6':'#E6F1FB', background:cTableHeadBg, whiteSpace:'nowrap', textAlign:'center' };
        const tdI = (align: 'left'|'right'|'center' = 'right', extra?: React.CSSProperties): React.CSSProperties => ({ padding:'5px 8px', border:`1px solid ${cBorder}`, fontSize:'11px', color:cTextPrimary, textAlign: align, ...extra });
        const warnaPctI = (v: number) => v >= 100 ? '#16a34a' : v >= 50 ? '#f59e0b' : '#dc2626';
        return (
          <div style={{ background:cSurface, border:`1px solid ${cBorder}`, borderRadius:'12px', padding:'20px' }}>
            <div className="no-print" style={{ background:cSurfaceForm, border:'1px solid #7c3aed', borderRadius:'12px', padding:'12px 16px', marginBottom:'14px', display:'flex', flexWrap:'wrap', gap:'8px', alignItems:'center', justifyContent:'space-between' }}>
              <div>
                <div style={{ fontSize:'13px', fontWeight:700, color:cTextPrimary }}>Rekap per Indikator Renaksi — {tahun}</div>
                <div style={{ fontSize:'11px', color:cTextSub, marginTop:'2px' }}>S/D Bulan {CRR_BULAN_LABELS[bulanRekapPilih - 1] ?? '—'}</div>
              </div>
              <div style={{ display:'flex', gap:'6px', flexWrap:'wrap', alignItems:'center' }}>
                <SoftSelect<PilihanVersiRekap>
                  value={pilihanVersi}
                  onChange={(v) => onGantiPilihanVersi(v)}
                  minWidth={210}
                  options={[
                    { value: 'berlaku', label: 'Versi Berlaku' },
                    { value: 'murni', label: 'Versi Murni (sebelum perubahan)' },
                  ]}
                />
                <SoftSelect
                  value={rekapBulan}
                  onChange={(v) => setRekapBulan(v)}
                  minWidth={190}
                  options={[
                    { value: 0, label: 'S/D Bulan Terakhir' },
                    ...Array.from({ length: 12 }, (_, i) => i + 1).map(b => ({ value: b, label: `S/D ${CRR_BULAN_LABELS[b - 1]}` })),
                  ]}
                />
                <span className="no-print" style={{ display:'inline-flex', gap:'6px', flexWrap:'wrap', alignItems:'center' }}>
                  <span style={{ fontSize:'11px', fontWeight:600, color:cTextSub }}>Tingkat:</span>
                  {TINGKAT_INDIKATOR.map(l => (
                    <label key={l} style={{ display:'inline-flex', alignItems:'center', gap:'4px', fontSize:'11px', fontWeight:600, color:cTextSub, cursor:'pointer', userSelect:'none' }}>
                      <input type="checkbox" checked={indikatorTingkat.includes(l)} onChange={e => setIndikatorTingkat(p => e.target.checked ? [...p, l] : p.filter(x => x !== l))} />
                      {LABEL_TINGKAT_INDIKATOR[l]}
                    </label>
                  ))}
                </span>
                <label className="no-print" data-tooltip="Sertakan kolom tanda tangan di cetakan, Excel, dan PDF"
                  style={{ display:'inline-flex', alignItems:'center', gap:'6px', fontSize:'11px', fontWeight:600, color:cTextSub, cursor:'pointer', userSelect:'none' }}>
                  <input type="checkbox" checked={pakaiTtd} onChange={e => setPakaiTtd(e.target.checked)} />
                  Tanda tangan
                </label>
                <PrimaButton variant="purple" iconLeft={<Printer size={14} />} onClick={() => window.print()}>Print</PrimaButton>
                <DownloadButton variant="excel" label="Excel" onClick={doExportIndikatorExcel} disabled={!rekapIndikatorTampil} />
                <DownloadButton variant="pdf" label="PDF" onClick={doExportIndikatorPdf} disabled={!rekapIndikatorTampil} />
                <BukaDiDrive kunci={rekapIndikator ? `kinerja:${tahun}:rekap-indikator${pilihanVersi === 'murni' ? '-murni' : ''}${indikatorTingkat.length ? `-${indikatorTingkat.join('_')}` : ''}` : null} />
                <SalinKeLkjip
                  salinan={rekapIndikatorTampil ? salinanKinerjaRekap({ tahun: Number(tahun), sdBulan: bulanRekapPilih, versi: pilihanVersi, kedalaman: 'ssk', kelompok: 'indikator', ...(indikatorTingkat.length ? { tingkat: indikatorTingkat } : {}) }) : null}
                  tabel={() => document.querySelector<HTMLTableElement>('table[data-salin-lkjip="kinerja-rekap-indikator"]')}
                  alasanMati="Muat rekapnya dulu." />
              </div>
            </div>
            <div style={{ textAlign:'center', marginBottom:'14px', borderBottom:`2px solid ${theme.color}`, paddingBottom:'12px' }}>
              <div style={{ fontSize:'13px', fontWeight:800, color:cTextPrimary, textTransform:'uppercase' }}>RUMAH SAKIT JIWA DAERAH DR. AMINO GONDOHUTOMO</div>
              <div style={{ fontSize:'11px', color:cTextSub, marginTop:'2px' }}>PROVINSI JAWA TENGAH</div>
              <div style={{ fontSize:'13px', fontWeight:800, color:theme.color, marginTop:'8px', textTransform:'uppercase' }}>REKAP REALISASI ANGGARAN PER INDIKATOR RENAKSI</div>
              <div style={{ fontSize:'11px', color:cTextSub, marginTop:'2px' }}>S/D {CRR_BULAN_LABELS[bulanRekapPilih - 1] ?? '—'} TAHUN {tahun}</div>
            </div>
            {hasilInd.baris.length === 0 ? (
              <div style={{ padding:'28px', textAlign:'center', color:cTextSub, fontSize:'12px' }}>
                {indikatorTingkat.length
                  ? `Tidak ada indikator untuk tingkat yang dipilih (${indikatorTingkat.map(l => LABEL_TINGKAT_INDIKATOR[l]).join(', ')}) pada tahun ${tahun}.`
                  : `Belum ada item SSK bertanda Indikator Renaksi untuk tahun ${tahun}. Tandai di tab Rekening.`}
              </div>
            ) : (
              <div className="kinerja-tabel-scroll">
                <table data-salin-lkjip="kinerja-rekap-indikator" style={{ width:'100%', borderCollapse:'collapse', fontSize:'11px' }}>
                  <thead>
                    <tr>{['No','Tingkat','Indikator Renaksi','Pagu (Rp)','Realisasi Keu (Rp)','% Realisasi Keu','Sisa (Rp)'].map((h,i) => (
                      <th key={h} style={{ ...thI, textAlign: i===2?'left':'center' }}>{h}</th>
                    ))}</tr>
                  </thead>
                  <tbody>
                    {hasilInd.baris.map((b, i) => (
                      <tr key={b.id}>
                        <td style={tdI('center')}>{i + 1}</td>
                        <td style={tdI('left', { whiteSpace:'nowrap' })}>{b.levelLabel}</td>
                        <td style={tdI('left', { fontWeight:600 })}>{b.indikator}</td>
                        <td style={tdI()}>{fmtNum(b.pagu)}</td>
                        <td style={tdI()}>{fmtNum(b.realKeu)}</td>
                        <td style={tdI('right', { color: warnaPctI(b.pctKeu), fontWeight:700 })}>{tulisPersen(b.pctKeu)}</td>
                        <td style={tdI()}>{fmtNum(b.sisa)}</td>
                      </tr>
                    ))}
                    <tr style={{ background: isLight?'#EDE9FE':'rgba(124,58,237,.18)', fontWeight:800 }}>
                      <td style={tdI('center')} colSpan={3}>JUMLAH</td>
                      <td style={tdI()}>{fmtNum(hasilInd.total.pagu)}</td>
                      <td style={tdI()}>{fmtNum(hasilInd.total.realKeu)}</td>
                      <td style={tdI('right', { color: warnaPctI(hasilInd.total.pctKeu) })}>{tulisPersen(hasilInd.total.pctKeu)}</td>
                      <td style={tdI()}>{fmtNum(hasilInd.total.sisa)}</td>
                    </tr>
                  </tbody>
                </table>
                <div style={{ marginTop:'8px', fontSize:'11px', color:cTextSub }}>
                  Angka indikator induk sudah termasuk indikator anak. JUMLAH = total Rekap Semua, bukan penjumlahan semua baris.
                  {indikatorTingkat.length > 0 && ' Filter tingkat aktif — angka induk & JUMLAH tetap dari seluruh tingkat.'}
                </div>
                {hasilInd.tanpaPenanda.jumlahItem > 0 && (
                  <div style={{ marginTop:'6px', fontSize:'11px', color:cTextSub }}>
                    {hasilInd.tanpaPenanda.jumlahItem} item SSK (pagu {fmtNum(hasilInd.tanpaPenanda.pagu)}, realisasi {fmtNum(hasilInd.tanpaPenanda.realKeu)}) belum bertanda Indikator Renaksi dan tidak ikut dikelompokkan.
                  </div>
                )}
                {hasilInd.belumTertaut.length > 0 && (
                  <div style={{ marginTop:'6px', fontSize:'11px', color:'#B45309' }}>
                    Belum tertaut (tidak dibagi ke indikator berindikator banyak): {hasilInd.belumTertaut.slice(0, 5).map(g => `${g.level} ${g.nama}${g.induk ? ` › ${g.induk}` : ''} — pagu ${fmtNum(g.pagu)}, realisasi ${fmtNum(g.realKeu)}`).join('; ')}{hasilInd.belumTertaut.length > 5 ? '; …' : ''}.
                  </div>
                )}
                {hasilInd.tautanTidakSah.length > 0 && (
                  <div style={{ marginTop:'6px', fontSize:'11px', color:'#B91C1C' }}>
                    {hasilInd.tautanTidakSah.length} tautan induk indikator tidak sah (beda level/entitas) dan diabaikan saat rollup.
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })() : cetakView === 'rekap' ? (() => {
        // ── REKAP: semua sumber, S/D bulan yang dipilih ──
        // Seluruh rumusnya pindah ke lib/kinerja/rekap.ts supaya bisa diuji;
        // di sini tinggal menggambar.
        const bulanTerpilih = bulanRekapPilih;
        if (bulanTerpilih === 0 || !rekap) return (
          <div style={{ padding:'40px', textAlign:'center', color:cTextSub, background:cSurface, borderRadius:'12px', border:`1px solid ${cBorder}` }}>
            {loadingData ? 'Memuat data rekap...' : 'Belum ada data realisasi untuk tahun ' + tahun + '.'}
          </div>
        );

        const hasil = rekap;
        // Sesudah A8 penyebutnya datang dari SSK, jadi tabel kosong berarti
        // SSK-nya yang kosong — bukan realisasinya. Kalimat lamanya menyuruh
        // orang mencari masalah di tempat yang salah.
        if (hasil.baris.length === 0) return (
          <div style={{ padding:'40px', textAlign:'center', color:cTextSub, background:cSurface, borderRadius:'12px', border:`1px solid ${cBorder}` }}>
            {loadingData ? 'Memuat data rekap...' : labelKelompok && itemsKelompokBelanja.length === 0
              ? <>Tidak ada item SSK untuk kelompok belanja <strong>{labelKelompok}</strong> di tahun {tahun}.</>
              : labelKelRek && itemsKelompok.length === 0
                ? <>Tidak ada item SSK untuk kelompok rekening <strong>{labelKelRek}</strong> di tahun {tahun}.</>
              : sumberDinolkan.length > 0
              ? <>Seluruh baris SSK {sumberDinolkan.join(', ')} sudah dinol-kan, jadi tidak ada pagu &amp; target untuk direkap.
                  Kalau maksudnya membatalkan Perubahannya, hapus versinya di <strong>Pengaturan → Reset</strong>.</>
              : tanpaVersi.length > 0
                /* SSK-nya ADA, cuma versi yang diminta tidak. Kalimat "isi
                   RKO/SSK dulu" di sini menyuruh orang membereskan data yang
                   sudah benar. */
                ? <>{tanpaVersi.join(', ')} tidak punya RKO murni — tidak dianggarkan di murni, atau versinya dihapus di
                    Pengaturan → Reset. Yang ada versi Perubahan; pilih <strong>Versi Berlaku</strong> di atas untuk memakainya.</>
                : <>Belum ada item SSK untuk tahun {tahun} — isi RKO/SSK dulu, rekap mengambil pagu &amp; targetnya dari sana.</>}
          </div>
        );

        const warna = (v: number) => v >= 100 ? '#16a34a' : v >= 50 ? '#f59e0b' : '#dc2626';
        const thR: React.CSSProperties = { padding:'6px 8px', border:`1px solid ${cBorder}`, fontWeight:700, fontSize:'10px', color: isLight?'#5B21B6':'#E6F1FB', background:cTableHeadBg, whiteSpace:'nowrap', textAlign:'center' };
        const tdR = (align: 'left'|'right'|'center' = 'right', extra?: React.CSSProperties): React.CSSProperties => ({ padding:'5px 8px', border:`1px solid ${cBorder}`, fontSize:'11px', color:cTextPrimary, textAlign: align, ...extra });
        const latar = (indent: number) => indent === 0 ? 'rgba(12,68,124,.5)'
          : indent === 1 ? (isLight?'rgba(139,92,246,.18)':'rgba(24,95,165,.25)')
          : indent === 2 ? (isLight?'rgba(139,92,246,.10)':'rgba(4,44,83,.7)')
          : indent === 3 ? (isLight?'rgba(139,92,246,.06)':'rgba(4,44,83,.4)')
          : indent === 4 ? (isLight?'rgba(139,92,246,.03)':'rgba(4,44,83,.2)')
          : indent === 5 ? (isLight?'rgba(139,92,246,.02)':'rgba(4,44,83,.12)')
          : cSurface;

        return (
          <div style={{ background:cSurface, border:`1px solid ${cBorder}`, borderRadius:'12px', padding:'20px' }}>
            {/* Kop */}
            <div style={{ textAlign:'center', marginBottom:'14px', borderBottom:`2px solid ${theme.color}`, paddingBottom:'12px' }}>
              <div style={{ fontSize:'13px', fontWeight:800, color:cTextPrimary, textTransform:'uppercase' }}>RUMAH SAKIT JIWA DAERAH DR. AMINO GONDOHUTOMO</div>
              <div style={{ fontSize:'11px', color:cTextSub, marginTop:'2px' }}>PROVINSI JAWA TENGAH</div>
              <div style={{ fontSize:'13px', fontWeight:800, color:theme.color, marginTop:'8px', textTransform:'uppercase' }}>
                LAPORAN PERKEMBANGAN PELAKSANAAN BELANJA — REKAP
              </div>
              <div style={{ fontSize:'12px', fontWeight:600, color:cTextSubAlt, marginTop:'2px' }}>
                {/* Satu rumusan dengan kop Excel/PDF; daftar versi per sumber tidak dicetak (ada di bilah alat). */}
                {periodeRekap(CRR_BULAN_LABELS[bulanTerpilih-1], tahun, pilihanVersi)}
              </div>
              {labelKelompok && (
                <div style={{ fontSize:'11px', fontWeight:600, color:cTextSub, marginTop:'2px' }}>
                  Kelompok Belanja: {labelKelompok}
                </div>
              )}
              {labelKelRek && (
                <div style={{ fontSize:'11px', fontWeight:600, color:cTextSub, marginTop:'2px' }}>
                  Kelompok Rekening: {labelKelRek}
                </div>
              )}
            </div>

            {/* A9 — IKUT TERCETAK. Sumber yang habis dinol-kan menyumbang Rp 0 ke
                total, dan pembaca yang cuma memegang berkasnya tidak punya cara
                menebak kenapa sumber itu seolah tidak ada. Di ATAS catatan
                "belum ada realisasi": ini sebab, itu akibat. */}
            {/* IKUT TERCETAK — kalimat yang sama dengan Excel & PDF. */}
            {catatanTanpaVersi(versiRekap, pilihanVersi) && (
              <div style={{ marginBottom:'12px', padding:'8px 12px', borderRadius:'8px', fontSize:'11px', lineHeight:1.5,
                background: isLight?'#FEF3C7':'rgba(245,158,11,.14)', border:'1px solid #FAC775', color: isLight?'#854F0B':'#FAC775' }}>
                {catatanTanpaVersi(versiRekap, pilihanVersi)}
              </div>
            )}
            {sumberDinolkan.length > 0 && (
              <div style={{ marginBottom:'12px', padding:'8px 12px', borderRadius:'8px', fontSize:'11px', lineHeight:1.5,
                background: isLight?'#FEF3C7':'rgba(245,158,11,.14)', border:'1px solid #FAC775', color: isLight?'#854F0B':'#FAC775' }}>
                <strong>Seluruh baris SSK {sumberDinolkan.join(', ')} dinol-kan.</strong>{' '}
                Pagu &amp; targetnya Rp 0, jadi sumber itu tidak menyumbang apa pun ke total di atas — disengaja, bukan data yang belum diisi.
              </div>
            )}

            {/* IKUT TERCETAK (tanpa `no-print`), berbeda dari spanduk yatim/kembar di
                bawah: yang dua itu instruksi kerja untuk operatornya, yang ini
                keterangan tentang isi dokumennya sendiri. Angka "Rp 0" yang
                beredar tanpa keterangan ini akan dibaca sebagai "anggarannya
                belum dipakai" — padahal dokumen ini tidak punya cara
                membedakannya dari "datanya belum dimasukkan". */}
            {hasil.tanpaRealisasi && (
              <div style={{ marginBottom:'12px', padding:'8px 12px', borderRadius:'8px', fontSize:'11px', lineHeight:1.5,
                background: isLight?'#FEF3C7':'rgba(245,158,11,.14)', border:'1px solid #FAC775', color: isLight?'#854F0B':'#FAC775' }}>
                <strong>Belum ada data realisasi yang diisi s/d {CRR_BULAN_LABELS[bulanTerpilih-1]} {tahun}.</strong>{' '}
                Angka Realisasi Rp 0 di atas berarti datanya belum dimasukkan ke sistem — bukan berarti anggarannya belum dipakai.
              </div>
            )}

            {(hasil.yatim.jumlahBaris > 0 || hasil.dobel.jumlahItem > 0) && (
              <div className="no-print" style={{ marginBottom:'12px', display:'flex', flexDirection:'column', gap:'6px' }}>
                {hasil.yatim.jumlahBaris > 0 && (
                  <div style={{ padding:'8px 12px', borderRadius:'8px', fontSize:'11px', lineHeight:1.5,
                    background: isLight?'#FEF3C7':'rgba(245,158,11,.14)', border:'1px solid #FAC775', color: isLight?'#854F0B':'#FAC775' }}>
                    <strong>{hasil.yatim.jumlahItem} rekening yatim</strong> ({hasil.yatim.jumlahBaris} baris, realisasi keuangan {fmtNum(hasil.yatim.nominal)}) tidak ikut dihitung — rekeningnya sudah tidak ada di SSK acuan, jadi tidak punya pagu sebagai pembagi. {hasil.yatim.contoh.join(' · ')}
                  </div>
                )}
                {hasil.dobel.jumlahItem > 0 && (
                  <div style={{ padding:'8px 12px', borderRadius:'8px', fontSize:'11px', lineHeight:1.5,
                    background: isLight?'#FEE2E2':'rgba(226,75,74,.14)', border:'1px solid #E24B4A', color: isLight?'#991B1B':'#FCA5A5' }}>
                    <strong>{hasil.dobel.jumlahItem} rekening punya baris kembar</strong> di bulan yang sama — realisasinya terhitung dobel. Buka tab Realisasi dan hapus salah satunya. {hasil.dobel.contoh.join(' · ')}
                  </div>
                )}
              </div>
            )}

            <div className="kinerja-tabel-scroll">
              <table data-salin-lkjip="kinerja-rekap" style={{ width:'100%', borderCollapse:'collapse', fontSize:'11px' }}>
                <thead>
                  <tr>
                    {['No','Uraian','Anggaran (Rp)','Target s/d Bln Ini (%)','Realisasi Fisik s/d Bln Ini (Rp)','Realisasi Fisik s/d Bln Ini (%)','Deviasi Fisik (%)','Tingkat Capaian Fisik (%)','Target Keu s/d Bln Ini (Rp)','Bulan Ini (Rp)','Realisasi Keu s/d Bln Ini (Rp)','Realisasi Keu s/d Bln Ini (%)','Deviasi Keu (%)'].map((h,i) => (
                      <th key={i} style={{ ...thR, textAlign: i===1?'left':'center' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {hasil.baris.map(b => (
                    <tr key={`${b.no}-${b.label}`} style={{ background: latar(b.indent) }}>
                      <td style={{ ...tdR('center'), fontWeight: b.tebal?800:400 }}>{b.no}</td>
                      <td style={{ ...tdR('left'), paddingLeft: `${8 + b.indent*16}px`, fontWeight: b.tebal?700:400 }}>{b.label}</td>
                      <td style={{ ...tdR(), fontWeight: b.tebal?700:400 }}>{fmtNum(b.pagu)}</td>
                      <td style={{ ...tdR(), fontWeight: b.tebal?700:400 }}>{tulisPersen(b.targetPct)}</td>
                      <td style={{ ...tdR(), fontWeight: b.tebal?700:400 }}>{fmtNum(b.realFisik)}</td>
                      <td style={{ ...tdR(), fontWeight: b.tebal?700:400, color: warna(b.pctFisik) }}>{tulisPersen(b.pctFisik)}</td>
                      <td style={{ ...tdR(), fontWeight: b.tebal?700:400, color: b.devFisik>=0?'#16a34a':'#dc2626' }}>{tulisPersen(b.devFisik)}</td>
                      {/* Target 0 -> "—", bukan 0%: "0% dari rencana nol" tidak berarti apa-apa. */}
                      <td style={{ ...tdR(), fontWeight: b.tebal?700:400, color: b.capaianFisik === null ? cTextSub : warna(b.capaianFisik) }}>
                        {b.capaianFisik === null ? '—' : tulisPersen(b.capaianFisik)}
                      </td>
                      <td style={{ ...tdR(), fontWeight: b.tebal?700:400, color: '#b45309' }}>{fmtNum(b.targetRp)}</td>
                      <td style={{ ...tdR(), fontWeight: b.tebal?700:400 }}>{fmtNum(b.realKeuBulanIni)}</td>
                      <td style={{ ...tdR(), fontWeight: b.tebal?700:400 }}>{fmtNum(b.realKeu)}</td>
                      <td style={{ ...tdR(), fontWeight: b.tebal?700:400, color: warna(b.pctKeu) }}>{tulisPersen(b.pctKeu)}</td>
                      <td style={{ ...tdR(), fontWeight: b.tebal?700:400, color: b.devKeu>=0?'#16a34a':'#dc2626' }}>{tulisPersen(b.devKeu)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })() : rowsDetail.length === 0 ? (
        <div style={{ padding:'40px', textAlign:'center', color:cTextSub, background:cSurface, borderRadius:'12px', border:`1px solid ${cBorder}` }}>
          {loadingData ? 'Memuat data realisasi...' : labelKelompok && realisasiRows.length > 0
            ? <>Tidak ada realisasi {labelSumber(realisasiSumber, aktif)} untuk kelompok belanja <strong>{labelKelompok}</strong> di tahun {tahun}.</>
            : <>Belum ada data realisasi untuk {labelSumber(realisasiSumber, aktif)} tahun {tahun}.</>}
        </div>
      ) : (
        <div>
          {bulanTampil.map(b => {
            const rows = grouped[b];
            if (!rows || rows.length === 0) return null;
            // Baris JUMLAH: rumusnya di lib/kinerja/cetak-detail.ts supaya layar,
            // Excel, dan PDF memakai satu definisi. Di situ pula dua cacat yang
            // luput dari audit dibereskan — target dari RUPIAH (bukan persen
            // bulat) dan deviasi dari rasio mentah.
            const jml = hitungJumlahBulan(rows);

            return (
              <div key={b} className="print-page" style={{ background:cSurface, border:`1px solid ${cBorder}`, borderRadius:'12px', padding:'20px', marginBottom:'20px', boxShadow: isLight?'0 4px 16px rgba(0,0,0,.06)':'0 4px 16px rgba(0,0,0,.3)' }}>

                {/* ── Kop surat resmi ── */}
                <div style={{ textAlign:'center', marginBottom:'14px', borderBottom:`2px solid ${theme.color}`, paddingBottom:'12px' }}>
                  <div style={{ fontSize:'13px', fontWeight:800, color:cTextPrimary, textTransform:'uppercase', letterSpacing:'.04em' }}>
                    RUMAH SAKIT JIWA DAERAH DR. AMINO GONDOHUTOMO
                  </div>
                  <div style={{ fontSize:'11px', color:cTextSub, marginTop:'2px' }}>
                    PROVINSI JAWA TENGAH
                  </div>
                  <div style={{ fontSize:'14px', fontWeight:800, color:theme.color, marginTop:'10px', textTransform:'uppercase' }}>
                    LAPORAN REALISASI KINERJA {labelSumber(realisasiSumber, aktif)}
                  </div>
                  <div style={{ fontSize:'12px', fontWeight:600, color:cTextSubAlt, marginTop:'2px' }}>
                    BULAN {CRR_BULAN_LABELS[b-1].toUpperCase()} TAHUN {tahun} · SSK {versiLabel}
                    {labelKelompok ? ` · Kelompok Belanja: ${labelKelompok}` : ''}
                  </div>
                </div>

                {/* ── Tabel ── */}
                <div className="kinerja-tabel-scroll">
                  <table data-salin-lkjip="kinerja-detail" style={{ width:'100%', borderCollapse:'collapse', fontSize:'11px' }}>
                    <thead>
                      <tr>
                        {tHead.map((h,hi) => (
                          <th key={hi} style={{ ...thPrint, textAlign: hi === 1 ? 'left' : 'center' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r, ri) => {
                        const pctF  = r.pct_fisik >= 100 ? '#16a34a' : r.pct_fisik >= 50 ? '#f59e0b' : '#dc2626';
                        const apctF = r.akum_pct_fisik >= 100 ? '#16a34a' : r.akum_pct_fisik >= 50 ? '#f59e0b' : '#dc2626';
                        const apctK = r.akum_pct_keuangan >= 100 ? '#16a34a' : r.akum_pct_keuangan >= 50 ? '#f59e0b' : '#dc2626';
                        return (
                          <tr key={ri} style={{ background: ri%2===0 ? cSurface : (isLight?'#F8F9FC':'rgba(4,44,83,.6)') }}>
                            <td style={{ ...tdP('center'), width:'30px' }}>{ri+1}</td>
                            <td style={{ ...tdP('left'), minWidth:'200px', fontWeight:500 }}>
                              {r.keterangan||'-'}
                              {r.yatim && (
                                <span style={{ fontSize:'10px', fontWeight:600, color: isLight?'#854F0B':'#FAC775' }}> ({tandaYatim(versiLabel)})</span>
                              )}
                            </td>
                            {pakaiKelompokDetail && (
                              <td style={{ ...tdP('left'), fontSize:'10px' }}>
                                {r.kelompok_rekening_id != null ? (petaNamaKelompok.get(r.kelompok_rekening_id) ?? '') : 'Tanpa kelompok'}
                              </td>
                            )}
                            <td style={tdP()}>{fmtNum(r.pagu_awal)}</td>
                            {/* #7: target_fisik satuannya % — format konsisten dgn baris JUMLAH */}
                            <td style={tdP()}>{tulisPersen(r.target_fisik)}</td>
                            <td style={{ ...tdP(), color:'#16a34a', fontWeight:700 }}>{fmtNum(r.real_fisik)}</td>
                            <td style={{ ...tdP(), color:pctF, fontWeight:700 }}>{tulisPersen(r.pct_fisik)}</td>
                            <td style={tdP()}>{tulisPersen(r.akum_target_fisik)}</td>
                            <td style={tdP()}>{fmtNum(r.akum_real_fisik)}</td>
                            <td style={{ ...tdP(), color:apctF, fontWeight:700 }}>{tulisPersen(r.akum_pct_fisik)}</td>
                            <td style={{ ...tdP(), color:'#16a34a', fontWeight:700 }}>{fmtNum(r.real_keuangan)}</td>
                            <td style={{ ...tdP(), color: r.pct_keuangan>=100?'#16a34a':r.pct_keuangan>=50?'#f59e0b':'#dc2626', fontWeight:700 }}>{tulisPersen(r.pct_keuangan)}</td>
                            <td style={tdP()}>{fmtNum(r.akum_keuangan)}</td>
                            <td style={{ ...tdP(), color:apctK, fontWeight:700 }}>{tulisPersen(r.akum_pct_keuangan)}</td>
                            {/* #12: warna deviasi ikut tanda (positif = melampaui = hijau) */}
                            <td style={{ ...tdP(), color: r.deviasi_fisik >= 0 ? '#16a34a' : '#dc2626', fontWeight:600 }}>{tulisPersen(r.deviasi_fisik)}</td>
                            <td style={{ ...tdP(), color: r.deviasi_keuangan >= 0 ? '#16a34a' : '#dc2626', fontWeight:600 }}>{tulisPersen(r.deviasi_keuangan)}</td>
                          </tr>
                        );
                      })}
                      {/* Total row */}
                      <tr style={{ background:'rgba(12,68,124,.4)', fontWeight:800 }}>
                        <td colSpan={2} style={{ ...tdP('center'), fontWeight:800, color:cTextPrimary }}>JUMLAH</td>
                        {pakaiKelompokDetail && <td style={tdP('left')} />}
                        <td style={{ ...tdP(), fontWeight:800 }}>{fmtNum(jml.pagu)}</td>
                        <td style={{ ...tdP(), fontWeight:800 }}>{tulisPersen(jml.targetPct)}</td>
                        <td style={{ ...tdP(), fontWeight:800, color:'#16a34a' }}>{fmtNum(jml.realFisik)}</td>
                        <td style={{ ...tdP(), fontWeight:800, color: jml.pctFisik>=100?'#16a34a':jml.pctFisik>=50?'#f59e0b':'#dc2626' }}>{tulisPersen(jml.pctFisik)}</td>
                        <td style={{ ...tdP(), fontWeight:800 }}>{tulisPersen(jml.akumTgtPct)}</td>
                        <td style={{ ...tdP(), fontWeight:800 }}>{fmtNum(jml.akumFisik)}</td>
                        <td style={{ ...tdP(), fontWeight:800, color: jml.akumPctF>=100?'#16a34a':jml.akumPctF>=50?'#f59e0b':'#dc2626' }}>{tulisPersen(jml.akumPctF)}</td>
                        <td style={{ ...tdP(), fontWeight:800, color:'#16a34a' }}>{fmtNum(jml.realKeu)}</td>
                        <td style={{ ...tdP(), fontWeight:800, color: jml.pctKeu>=100?'#16a34a':jml.pctKeu>=50?'#f59e0b':'#dc2626' }}>{tulisPersen(jml.pctKeu)}</td>
                        <td style={{ ...tdP(), fontWeight:800 }}>{fmtNum(jml.akumKeu)}</td>
                        <td style={{ ...tdP(), fontWeight:800, color: jml.akumPctKeu>=100?'#16a34a':jml.akumPctKeu>=50?'#f59e0b':'#dc2626' }}>{tulisPersen(jml.akumPctKeu)}</td>
                        <td style={{ ...tdP(), fontWeight:800, color: jml.devFisik>=0?'#16a34a':'#dc2626' }}>{tulisPersen(jml.devFisik)}</td>
                        <td style={{ ...tdP(), fontWeight:800, color: jml.devKeu>=0?'#16a34a':'#dc2626' }}>{tulisPersen(jml.devKeu)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* IKUT TERCETAK — kalimat yang sama dengan Excel & PDF (`catatanYatimBulan`). */}
                {catatanYatimBulan(jml, versiLabel) && (
                  <div style={{ marginTop:'10px', padding:'8px 12px', borderRadius:'8px', fontSize:'11px', lineHeight:1.5,
                    background: isLight?'#FEF3C7':'rgba(245,158,11,.14)', border:'1px solid #FAC775', color: isLight?'#854F0B':'#FAC775' }}>
                    {catatanYatimBulan(jml, versiLabel)}
                  </div>
                )}

                {/* ── Blok tanda tangan ── nama jabatan dari PENANDA_TANGAN,
                     satu daftar yang sama dengan berkas PDF & Excel; ikut centang "Tanda tangan". */}
                {pakaiTtd && <div style={{ display:'flex', justifyContent:'flex-end', marginTop:'28px', gap:'60px', paddingRight:'20px' }}>
                  {PENANDA_TANGAN.map(pj => (
                  <div key={pj.jabatan} style={{ textAlign:'center', minWidth:'160px' }}>
                    <div style={{ fontSize:'11px', color:cTextSubAlt }}>
                      Semarang, {CRR_BULAN_LABELS[b-1]} {tahun}
                    </div>
                    <div style={{ fontSize:'11px', fontWeight:600, color:cTextSubAlt, marginTop:'2px' }}>
                      {pj.peran}
                    </div>
                    <div style={{ marginTop:'48px', borderTop:`1px solid ${cBorder}`, paddingTop:'4px', fontSize:'11px', fontWeight:700, color:cTextPrimary }}>
                      {pj.jabatan}
                    </div>
                  </div>
                  ))}
                </div>}

              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
