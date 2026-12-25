'use client';

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { toast } from 'sonner';
import {
  Download, CornerDownRight, Plus, ChevronUp, ChevronDown,
  IndentIncrease, IndentDecrease, Pencil, Save, Table2, Image as ImageIcon, Type, Settings,
  BookText, CheckCircle2, History, RotateCcw, Download as DownloadIcon,
  GripVertical, Upload, BarChart3, HelpCircle, MoreVertical, Lock, RefreshCw, ClipboardPaste,
  Search, Eye, FileText, AlignLeft, AlignCenter, AlignRight,
} from 'lucide-react';
import {
  PieChart, Pie, Cell, BarChart, Bar, LineChart, Line, ComposedChart, LabelList,
  XAxis, YAxis, CartesianGrid, Tooltip as RTooltip, Legend,
} from 'recharts';
import PrimaButton from '@/components/ui/PrimaButton';
import PrimaNumberField from '@/components/ui/PrimaNumberField';
import { BATAS_INDENT_CM } from '@/lib/lkjip/halaman';
import DeleteIcon from '@/components/ui/DeleteIcon';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import ThemeToggle from '@/components/ui/ThemeToggle';
import UserBadge from '@/components/ui/UserBadge';
import FloatingDock from '@/components/ui/FloatingDock';
import { bolehEdit, sebabLihatLkjip, type MenuLkjip, type PetaIzinLkjip } from '@/lib/lkjip/izin-menu';
import type { LkjipDetail } from '@/lib/lkjip/data';
import { nomorObjek, sebutObjek, daftarObjekRujukan, type SectionNode, type BlockNode, type NomorObjek, type ObjekRujukan } from '@/lib/lkjip/numbering';
import type { VersiMeta } from '@/lib/lkjip/versi';
import { kalimatBandingVersi, type RingkasBandingVersi } from '@/lib/lkjip/banding-versi';
import { teksArsipVersi } from '@/lib/lkjip/arsip-teks';
import { lanjutanDaftar, type LanjutanBlok } from '@/lib/lkjip/lanjut-daftar';
import SpandukBeku from '@/components/ui/SpandukBeku';
import type { InfoBeku } from '@/lib/security/beku';
import { FONT_CHOICES } from '@/lib/lkjip/style-constants';
import type { StyleConfig } from '@/lib/lkjip/schemas';
import { putusanPindah, putusanHapus, type BagianRingkas, type Putusan } from '@/lib/lkjip/aturan-bab';
import { normalizeRows, tabelBelumDiisi } from '@/lib/lkjip/tabel';
import {
  GRAFIK_COLORS, TEMPLAT_GRAFIK, bacaNilaiGrafik, bangunDataTabel, formatAngkaGrafik, idSeriBaru, labelAngkaBawaan, nilaiSeri,
  normalisasiSeries, parseTempelGrafik, posisiLegendaBawaan, tulisNilaiGrafik, warnaSeri,
  type GrafikChartType, type GrafikDatum, type GrafikFormatAngka, type GrafikOrientasi,
  type GrafikPosisiLegenda, type GrafikSeries,
} from '@/lib/lkjip/grafik';
import { sidikGrafik, nilaiPerbarui, pasangBadan, type HasilTarik, type PayloadTabel, type Tautan } from '@/lib/lkjip/tautan';
import { waktuSekarangWIB } from '@/lib/shared/waktu-wib';
import {
  kumpulkanTabelTertaut, kumpulkanNarasiTertaut, periksaSemua, resepDiNaskah, ubahNarasiTertaut,
  perluPeriksaUlang, sidikTertaut, kabarBlok, kalimatKesegaran, kalimatPratinjauPerbarui,
  type HasilPeriksa, type ItemPeriksa, type KabarBlok,
} from '@/lib/lkjip/kesegaran';
import type { ResepAngka } from '@/lib/lkjip/angka';
import { kunciTarikan, bandingAngka, kalimatAngka } from '@/lib/lkjip/angka';
import { periksaKesiapan, type TemuanKesiapan } from '@/lib/lkjip/kesiapan';
import { bacaSalinan, bacaSalinanLokal, type SalinanLokal, type SalinanModul } from '@/lib/lkjip/salinan-modul';
import { fetchJson } from '@/lib/shared/api';
import { bolehTinggalkanHalaman, useIngatkanBelumTersimpan } from '@/lib/shared/belum-tersimpan';
import { cariDiDokumen, type OpsiCari, type Temuan } from '@/lib/lkjip/cari-ganti';
import { aturSorotCari } from '@/lib/lkjip/sorot-cari';
import { TANPA_UKURAN, bacaUkuran, batasGambar, lebarMaksEmu, lepasDariBerkas, type UkuranGambar } from '@/lib/lkjip/ukuran-gambar';
import { BATAS_MARGIN_CM, MARGIN_BAWAAN_CM, PILIHAN_KERTAS, UKURAN_KERTAS, cmTeks, geometri, type Geometri, type JenisKertas, type MarginCm } from '@/lib/lkjip/halaman';
import { dampakKertas, kalimatDampak } from '@/lib/lkjip/dampak-kertas';

const SISI_MARGIN: [keyof MarginCm, string][] = [['atas', 'Margin atas'], ['bawah', 'Margin bawah'], ['kiri', 'Margin kiri'], ['kanan', 'Margin kanan']];
import { BATAS_SUB_GAMBAR, BATAS_TAMBAHAN_GAMBAR, RATA_GAMBAR, bacaAturGambar, daftarGambar, type AturGambar, type RataGambar } from '@/lib/lkjip/atur-gambar';
import GambarBerukuran, { IsianLebar } from './GambarBerukuran';
import TabelEditor from '@/components/tabel/TabelEditor';
import { RowMenu, type RowMenuItem } from '@/components/tabel/RowMenu';
import { TABEL_CSS } from '@/components/tabel/tabel-css';

const CariGantiPanel = dynamic(() => import('./CariGantiPanel'), { ssr: false });
const PratinjauPdf = dynamic(() => import('./PratinjauPdf'), { ssr: false });
const TiptapNarasi = dynamic(() => import('./TiptapNarasi'), {
  ssr: false,
  loading: () => <div style={{ color: '#85B7EB', fontSize: 12.5, padding: 10 }}>Memuat editor…</div>,
});
// Dimuat saat dibuka saja: penghubung sumber menyeret kode E-Anggaran & Renaksi.
const TautanModal = dynamic(() => import('./TautanModal'), { ssr: false });
const TABEL_BARU = { judul: '', kolom: ['Kolom 1', 'Kolom 2'], align: ['left', 'left'], headerRows: 1, rows: [[{ v: 'Kolom 1' }, { v: 'Kolom 2' }], [{ v: '' }, { v: '' }]] };

interface Props {
  username: string;
  role: string;
  themePreference: 'dark' | 'light';
  initialDetail: LkjipDetail;
  /** P5 — keterangan pembekuan, diselesaikan di page.tsx. */
  beku: InfoBeku;
  /** LibreOffice terpasang di server → Pratinjau & Unduh PDF hidup. */
  pdfTersedia: boolean;
  /** Izin per menu (Pusat Kendali §13.2) — diselesaikan di page.tsx dengan aturan yang sama dengan route. */
  izin: PetaIzinLkjip;
}

const KALIMAT_PDF_MATI = 'LibreOffice belum terpasang di server, jadi Pratinjau dan PDF belum tersedia. Word tetap bisa diunduh.';

type FlatNode = { node: SectionNode; parentId: number | null; index: number; siblings: SectionNode[] };
type Tujuan = { parent: number | null; index: number };

/** Ringkasan blok yang ikut hilang bersama bagiannya — ditulis di dialog Hapus. */
function ringkasIsi(blocks: BlockNode[]): string {
  const jumlah: Record<BlockNode['tipe'], number> = { NARASI: 0, TABEL: 0, GAMBAR: 0, GRAFIK: 0 };
  for (const b of blocks) jumlah[b.tipe]++;
  const daftar = ([['narasi', jumlah.NARASI], ['tabel', jumlah.TABEL], ['gambar', jumlah.GAMBAR], ['grafik', jumlah.GRAFIK]] as const)
    .filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`);
  return daftar.length ? `Ikut terhapus: ${daftar.join(', ')}.` : 'Bagian ini belum berisi blok.';
}

function flatten(tree: SectionNode[]): FlatNode[] {
  const out: FlatNode[] = [];
  const walk = (arr: SectionNode[], parentId: number | null) => {
    arr.forEach((node, index) => {
      out.push({ node, parentId, index, siblings: arr });
      walk(node.children, node.id);
    });
  };
  walk(tree, null);
  return out;
}

function fmtDate(s: string): string {
  const d = new Date(String(s).replace(' ', 'T'));
  if (isNaN(d.getTime())) return s;
  const bln = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Ags', 'Sep', 'Okt', 'Nov', 'Des'];
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getDate()} ${bln[d.getMonth()]} ${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export default function EditorClient({ initialDetail, username, role, themePreference, beku, pdfTersedia, izin }: Props) {
  const ubah = (m: MenuLkjip) => bolehEdit(role, m, izin[m]);
  const bolehUnduh = izin.unduh !== 'TIDAK';
  const router = useRouter();
  const [theme, setTheme] = useState<'dark' | 'light'>(themePreference);
  const isLight = theme === 'light';
  const [detail, setDetail] = useState<LkjipDetail>(initialDetail);
  const [selectedId, setSelectedId] = useState<number | null>(initialDetail.tree[0]?.id ?? null);
  const [busy, setBusy] = useState(false);
  // Simpan Versi bisa makan belasan detik (Word + Drive); tanpa tanda di dock orang mengira kliknya tidak masuk.
  const [versiSibuk, setVersiSibuk] = useState(false);
  const [versiSelesai, setVersiSelesai] = useState(false);
  const [addModal, setAddModal] = useState<{ parentId: number | null; label: string } | null>(null);
  const [addJudul, setAddJudul] = useState('');
  const [renameModal, setRenameModal] = useState<{ id: number; judul: string } | null>(null);
  const [styleModal, setStyleModal] = useState(false);
  const [styleForm, setStyleForm] = useState<StyleConfig>(initialDetail.style_config);
  const geoForm = useMemo(() => geometri(styleForm), [styleForm]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [versiList, setVersiList] = useState<VersiMeta[]>([]);
  const [panduanOpen, setPanduanOpen] = useState(false);
  const [rowMenu, setRowMenu] = useState<{ x: number; y: number; f: FlatNode } | null>(null);

  const final = detail.status === 'FINAL';
  // Menu Dokumen Lihat = mode baca yang sama dengan FINAL: semua alat sunting (kerangka, blok, Simpan Versi,
  // Pengaturan, Pulihkan) sudah bergantung pada satu bendera ini, jadi tidak ada tombol tulis yang terlewat.
  const sebabBaca = final ? null : ubah('dokumen') ? null : sebabLihatLkjip('dokumen');
  const readOnly = final || sebabBaca !== null;
  const flat = useMemo(() => flatten(detail.tree), [detail.tree]);
  // Nomor Tabel/Gambar/Grafik = fungsi yang sama dengan cache field SEQ di Word (§12.4).
  const nomorBlok = useMemo(() => nomorObjek(detail.tree, detail.style_config.nomorPerBab), [detail.tree, detail.style_config.nomorPerBab]);
  // Tujuan rujukan silang di narasi (§12.5) — urut seperti di dokumen, nomornya SEKARANG.
  const daftarObjek = useMemo(() => daftarObjekRujukan(detail.tree, nomorBlok), [detail.tree, nomorBlok]);
  // Nomor "Lanjut daftar" = hitungan yang sama dengan berkas Word, dari isi TERSIMPAN (yang ikut tercetak).
  const lanjutanBlok = useMemo(() => lanjutanDaftar(detail.tree, detail.style_config.kataPengantarHtml), [detail.tree, detail.style_config.kataPengantarHtml]);
  // B12: aturan BAB dinilai dengan fungsi yang SAMA dengan pagar di lib/lkjip/data.ts.
  const bagian = useMemo<BagianRingkas[]>(
    () => flat.map(f => ({ id: f.node.id, parent_id: f.parentId, urutan: f.node.urutan, locked: f.node.locked })),
    [flat],
  );
  const selected = useMemo(() => flat.find(f => f.node.id === selectedId)?.node ?? null, [flat, selectedId]);
  // Tabel & angka sebaris tertaut se-dokumen, dari isi yang TERSIMPAN (sama dengan yang akan difinalkan & dicetak).
  const tertaut = useMemo(() => kumpulkanTabelTertaut(flat.map(f => f.node)), [flat]);
  const narasiTertaut = useMemo(() => kumpulkanNarasiTertaut(flat.map(f => f.node)), [flat]);
  const semuaTertaut = useMemo<ItemPeriksa[]>(() => [...tertaut, ...narasiTertaut], [tertaut, narasiTertaut]);
  const [periksa, setPeriksa] = useState<{ daftar: ItemPeriksa[]; hasil: HasilPeriksa[] | null } | null>(null);
  const [kesiapan, setKesiapan] = useState<{ temuan: TemuanKesiapan[]; sibuk: boolean } | null>(null);
  const [sorotBlok, setSorotBlok] = useState<number | null>(null);
  // Hasil pemeriksaan terakhir (otomatis saat dibuka, atau lewat tombol) + jejak isi blok saat diperiksa.
  const [kabar, setKabar] = useState<Map<number, { hasil: HasilPeriksa; sidik: string }>>(new Map());
  const kabarPadaRef = useRef<number | null>(null);
  const sidikSekarang = useMemo(
    () => new Map([...tertaut, ...narasiTertaut].map(t => [t.blockId, sidikTertaut(t)])),
    [tertaut, narasiTertaut],
  );
  const kabarAktif = useCallback((blockId: number) => {
    const k = kabar.get(blockId);
    return k && k.sidik === sidikSekarang.get(blockId) ? k.hasil : undefined;
  }, [kabar, sidikSekarang]);
  const jumlahBerubah = useMemo(
    () => [...sidikSekarang.keys()].filter(id => kabarAktif(id)?.status === 'berubah').length,
    [sidikSekarang, kabarAktif],
  );

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/lkjip/${detail.id}`);
      const json = await res.json();
      if (json.ok) setDetail(json.dokumen);
    } catch { /* silent */ }
  }, [detail.id]);

  async function call(url: string, method: string, body?: unknown): Promise<boolean> {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await res.json();
      if (!json.ok) { toast.error(json.msg ?? 'Operasi gagal'); return false; }
      return true;
    } catch { toast.error('Gagal terhubung ke server'); return false; }
    finally { setBusy(false); }
  }

  // ── Section ops ──
  async function submitAdd() {
    if (!addModal || !addJudul.trim()) return;
    const ok = await call('/api/lkjip/section', 'POST', { dokumen_id: detail.id, parent_id: addModal.parentId, judul: addJudul.trim() });
    if (ok) { setAddModal(null); setAddJudul(''); await refresh(); toast.success('Section ditambahkan'); }
  }
  async function submitRename() {
    if (!renameModal || !renameModal.judul.trim()) return;
    const ok = await call('/api/lkjip/section', 'PATCH', { action: 'rename', id: renameModal.id, judul: renameModal.judul.trim() });
    if (ok) { setRenameModal(null); await refresh(); }
  }
  async function delSection(f: FlatNode) {
    if (kotorRef.current.size) { toast.error('Simpan dulu blok yang sedang disunting sebelum menghapus bagian.'); return; }
    if (!(await confirmDialog({ title: 'Hapus bagian', message: `Hapus "${f.node.nomor} ${f.node.judul}"?\n\n${ringkasIsi(f.node.blocks)}`, variant: 'danger' }))) return;
    const ok = await call(`/api/lkjip/section?id=${f.node.id}`, 'DELETE');
    if (ok) { if (selectedId === f.node.id) setSelectedId(null); await refresh(); }
  }
  async function move(id: number, newParentId: number | null, newIndex: number) {
    const ok = await call('/api/lkjip/section', 'PATCH', { action: 'move', id, new_parent_id: newParentId, new_index: newIndex });
    if (ok) await refresh();
  }
  // Tujuan tiap aksi pindah — dipakai untuk MENGIRIM dan untuk MENILAI (putusanPindah),
  // jadi tombol yang menyala pasti mengirim pindah yang diterima server.
  const tujuanNaik    = (f: FlatNode): Tujuan | null => (f.index > 0 ? { parent: f.parentId, index: f.index - 1 } : null);
  const tujuanTurun   = (f: FlatNode): Tujuan | null => (f.index < f.siblings.length - 1 ? { parent: f.parentId, index: f.index + 1 } : null);
  const tujuanIndent  = (f: FlatNode): Tujuan | null => {
    if (f.index === 0) return null;
    const prev = f.siblings[f.index - 1];
    return { parent: prev.id, index: prev.children.length };
  };
  const tujuanOutdent = (f: FlatNode): Tujuan | null => {
    if (f.parentId == null) return null;
    const parentFlat = flat.find(x => x.node.id === f.parentId);
    return parentFlat ? { parent: parentFlat.parentId, index: parentFlat.index + 1 } : null;
  };
  const putusanTujuan = (f: FlatNode, t: Tujuan | null): Putusan | null =>
    t ? putusanPindah(bagian, f.node.id, t.parent, t.index) : null;
  function pindahKe(f: FlatNode, t: Tujuan | null) { if (t) void move(f.node.id, t.parent, t.index); }

  // ── Block ops ──
  // "Tempel dari Modul": tabel yang disalin lewat "Salin ke LKJIP" di layar modul → blok TABEL baru yang
  // langsung membuka modal tautan berisi salinannya. Masukkan di modal itu yang menulis isinya (L78).
  const [tempelModal, setTempelModal] = useState(false);
  const [salinanLokal, setSalinanLokal] = useState<SalinanLokal | null>(null);
  const [salinanBaru, setSalinanBaru] = useState<{ blockId: number; salinan: SalinanModul } | null>(null);
  async function pasangSalinanModul(salinan: SalinanModul) {
    if (!selected) return;
    setTempelModal(false);
    setBusy(true);
    try {
      const r = await fetchJson<unknown>('/api/lkjip/block', { method: 'POST', body: JSON.stringify({ section_id: selected.id, tipe: 'TABEL', payload: TABEL_BARU }) });
      if (!r.ok) { toast.error(r.message); return; }
      setSalinanBaru({ blockId: Number(r.id), salinan });
      await refresh();
    } finally { setBusy(false); }
  }
  async function tempelDariModul(e: React.ClipboardEvent) {
    e.preventDefault();
    const salinan = bacaSalinan(e.clipboardData.getData('text/html'));
    if (!salinan) { toast.error('Yang ditempel bukan tabel dari modul PRIMA. Di layar modul tekan "Salin ke LKJIP" dulu.'); return; }
    if (!selected) return;
    await pasangSalinanModul(salinan);
  }
  // Batal (atau tarikan gagal) di modal itu: blok yang dibuat untuknya dibuang — kalau dibiarkan, tabel kosong
  // itu ikut bernomor "Tabel n" di Word dan menggeser nomor tabel sesudahnya. Blok yang sudah diisi tidak disentuh.
  async function buangBlokTempelBatal(id: number) {
    const b = flat.flatMap(f => f.node.blocks).find(x => x.id === id);
    if (!b || !tabelBelumDiisi(b.payload)) return;
    const ok = await call(`/api/lkjip/block?id=${id}`, 'DELETE');
    if (ok) { await refresh(); toast.info('Tempel dibatalkan — tabel kosongnya tidak disimpan.'); }
  }
  async function addBlock(tipe: 'NARASI' | 'TABEL' | 'GAMBAR' | 'GRAFIK') {
    if (!selected) return;
    const payload =
      tipe === 'NARASI' ? { html: '' }
      : tipe === 'TABEL' ? TABEL_BARU
      : tipe === 'GRAFIK' ? { judul: '', chartType: 'bar', source: 'manual', data: [{ label: 'Kategori 1', value: 10 }, { label: 'Kategori 2', value: 20 }, { label: 'Kategori 3', value: 15 }], tabelBlockId: null, labelCol: 0, valueCol: 1, imageFileId: '', caption: '' }
      : { judul: '', fileId: '', caption: '' };
    const ok = await call('/api/lkjip/block', 'POST', { section_id: selected.id, tipe, payload });
    if (ok) await refresh();
  }
  // Paste gambar dari clipboard (Ctrl+V) → unggah ke Drive → blok GAMBAR baru di section terpilih.
  async function pasteImageBlock(e: React.ClipboardEvent) {
    if (readOnly || !selected) return;
    const items = e.clipboardData?.items ? Array.from(e.clipboardData.items) : [];
    const imgItem = items.find(it => it.kind === 'file' && it.type.startsWith('image/'));
    const file = imgItem?.getAsFile();
    if (!file) return;
    e.preventDefault();
    try {
      const fd = new FormData();
      fd.append('file', file, file.name || 'tempel.png');
      fd.append('modul', 'lkjip');
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      const json = await res.json();
      if (json.ok && json.fileId) {
        const ok = await call('/api/lkjip/block', 'POST', { section_id: selected.id, tipe: 'GAMBAR', payload: { judul: '', fileId: json.fileId, caption: '' } });
        if (ok) { await refresh(); toast.success('Gambar ditempel sebagai blok'); }
      } else toast.error(json.msg ?? 'Gagal mengunggah gambar tempel');
    } catch { toast.error('Gagal terhubung ke server'); }
  }
  // ── Perbarui semua tabel & angka narasi tertaut (dari panel Periksa) ──────
  const [perbaruiSemuaSibuk, setPerbaruiSemuaSibuk] = useState(false);
  async function perbaruiSemuaTabel() {
    if (perbaruiSemuaSibuk) return;
    if (kotorRef.current.size) { toast.error('Simpan dulu blok yang sedang disunting. Perbarui semua bekerja pada isi tersimpan.'); return; }
    const targetTabel = flat.flatMap(f => f.node.blocks).flatMap(blk => {
      if (blk.tipe !== 'TABEL') return [];
      const p = blk.payload as Partial<PayloadTabel> | null;
      if (!p?.tautan || !Array.isArray(p.rows) || !Array.isArray(p.kolom)) return [];
      return [{ id: blk.id, payload: p as PayloadTabel & { tautan: Tautan } }];
    });
    const targetNarasi = flat.flatMap(f => f.node.blocks).flatMap(blk => {
      if (blk.tipe !== 'NARASI') return [];
      const p = blk.payload as { html?: unknown; angka?: unknown } | null;
      if (typeof p?.html !== 'string' || !p.angka || typeof p.angka !== 'object') return [];
      const angka = p.angka as Record<string, ResepAngka>;
      const dipakai = resepDiNaskah(p.html, angka);
      if (!dipakai.length) return [];
      return [{ id: blk.id, payload: p, html: p.html, angka, judul: `Narasi · ${dipakai.length} angka tertaut` }];
    });
    if (!targetTabel.length && !targetNarasi.length) { toast.info('Dokumen ini belum punya tabel atau angka yang tertaut.'); return; }
    setPerbaruiSemuaSibuk(true);
    const cek = toast.loading(`Memeriksa ${targetTabel.length} tabel & ${targetNarasi.length} narasi tertaut…`);
    try {
      const { DAFTAR_SUMBER } = await import('@/lib/lkjip/sumber');
      const cache = new Map<string, Promise<HasilTarik>>();
      const tarikSekali = (sumber: Tautan['sumber'], setelan: Record<string, unknown>) => {
        const kunci = JSON.stringify([sumber, setelan]);
        let p = cache.get(kunci);
        if (!p) { p = DAFTAR_SUMBER[sumber].tarik(setelan, url => fetchJson<unknown>(url), detail.tahun); cache.set(kunci, p); }
        return p;
      };
      let sama = 0; const gagal: string[] = [];
      const pratinjau: { judul: string; ringkas: string }[] = [];
      const rencanaTabel: {
        id: number; payload: PayloadTabel & { tautan: Tautan }; nilai: ReturnType<typeof nilaiPerbarui>;
        rowsBaru: NonNullable<ReturnType<typeof pasangBadan>>; judul: string;
      }[] = [];
      const rencanaNarasi: { n: (typeof targetNarasi)[number]; hasilPer: Map<string, HasilTarik> }[] = [];
      for (const t of targetTabel) {
        const { payload } = t; const tautan = payload.tautan;
        const judulTabel = payload.judul?.trim() || 'Tabel tanpa judul';
        try {
          const hasil = await tarikSekali(tautan.sumber, tautan.setelan);
          const k2 = tautan.sumberKedua;
          const hasil2 = k2 ? await tarikSekali(k2.sumber, k2.setelan) : null;
          const nilai = nilaiPerbarui(payload, hasil, hasil2 && k2 ? { hasil: hasil2, cocok: k2.cocok } : null, DAFTAR_SUMBER[tautan.sumber].judulOtomatis?.(tautan.setelan, detail.tahun));
          if (nilai.sama) { sama++; continue; }
          const rowsBaru = pasangBadan(payload, nilai.badan);
          if (!rowsBaru) { gagal.push(`${judulTabel} (baris melewati batas)`); continue; }
          rencanaTabel.push({ id: t.id, payload, nilai, rowsBaru, judul: judulTabel });
          pratinjau.push({ judul: judulTabel, ringkas: kalimatKesegaran(nilai, tautan.sumber) });
        } catch (e) { gagal.push(`${judulTabel}: ${e instanceof Error ? e.message : 'gagal'}`); }
      }
      for (const n of targetNarasi) {
        try {
          const hasilPer = new Map<string, HasilTarik>();
          for (const r of resepDiNaskah(n.html, n.angka)) {
            const k = kunciTarikan(r);
            if (!hasilPer.has(k)) hasilPer.set(k, await tarikSekali(r.sumber, r.setelan));
          }
          const ubah = ubahNarasiTertaut({ html: n.html, angka: n.angka }, hasilPer, '');
          if (!ubah) { sama++; continue; }
          rencanaNarasi.push({ n, hasilPer });
          pratinjau.push({ judul: n.judul, ringkas: kalimatAngka(bandingAngka(n.html, n.angka, hasilPer)) });
        } catch (e) { gagal.push(`${n.judul}: ${e instanceof Error ? e.message : 'gagal'}`); }
      }
      toast.dismiss(cek);
      if (!rencanaTabel.length && !rencanaNarasi.length) {
        if (gagal.length) toast.warning(`Tidak ada perubahan yang bisa ditulis — ${gagal.length} blok gagal ditarik: ${gagal.slice(0, 3).join('; ')}${gagal.length > 3 ? '; …' : ''}`, { duration: 9000 });
        else toast.info('Semua tabel dan angka tertaut sudah sama dengan sumbernya — tidak ada yang perlu diperbarui.');
        return;
      }
      if (!(await confirmDialog({
        title: 'Perbarui semua data tertaut?',
        message: `${rencanaTabel.length} tabel dan ${rencanaNarasi.length} narasi tertaut akan berubah dari ${targetTabel.length} tabel & ${targetNarasi.length} narasi yang diperiksa. Yang isinya sudah sama tidak disentuh; sisanya ditulis dengan angka terbaru. Kepala tabel, pilihan kolom, baris tersembunyi, dan teks narasi tetap.\n\nYang akan ditulis:\n${kalimatPratinjauPerbarui(pratinjau, gagal.length)}\n\nKeadaan sekarang disimpan otomatis ke Riwayat sebelum ditulis, jadi bisa dipulihkan dari sana.`,
        confirmLabel: 'Perbarui semua', variant: 'warning',
      }))) return;
      const tunggu = toast.loading(`Memperbarui ${rencanaTabel.length} tabel & ${rencanaNarasi.length} narasi tertaut…`);
      try {
        const snapRes = await fetch(`/api/lkjip/${detail.id}/versi`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ label: 'Sebelum perbarui semua' }),
        });
        const snap = await snapRes.json().catch(() => ({ ok: false })) as { ok?: boolean; msg?: string; versi_no?: number };
        if (!snapRes.ok || !snap.ok) throw new Error(snap.msg || 'Gagal menyimpan versi sebelum memperbarui. Tidak ada data yang diubah.');
        let tabelDiubah = 0, narasiDiubah = 0, angkaDiubah = 0;
        const idTabelBerubah = new Set<number>();
        for (const p of rencanaTabel) {
          try {
            const baru = { ...p.payload, judul: p.nilai.judulBaru, rows: p.rowsBaru, tautan: { ...p.nilai.tautanBaru, ditarikPada: waktuSekarangWIB().slice(0, 16) } };
            const res = await fetch('/api/lkjip/block', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: p.id, payload: baru }) });
            const json = await res.json().catch(() => ({ ok: false })) as { ok?: boolean; msg?: string };
            if (json.ok) { tabelDiubah++; idTabelBerubah.add(p.id); } else gagal.push(`${p.judul}${json.msg ? `: ${json.msg}` : ''}`);
          } catch (e) { gagal.push(`${p.judul}: ${e instanceof Error ? e.message : 'gagal'}`); }
        }
        const waktu = waktuSekarangWIB().slice(0, 16);
        for (const p of rencanaNarasi) {
          const n = p.n;
          try {
            const ubah = ubahNarasiTertaut({ html: n.html, angka: n.angka }, p.hasilPer, waktu);
            if (!ubah) { sama++; continue; }
            const payloadBaru = { ...n.payload, html: ubah.html, angka: ubah.angka };
            const res = await fetch('/api/lkjip/block', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: n.id, payload: payloadBaru }) });
            const json = await res.json().catch(() => ({ ok: false })) as { ok?: boolean; msg?: string };
            if (json.ok) { narasiDiubah++; angkaDiubah += ubah.berubah; } else gagal.push(`${n.judul}${json.msg ? `: ${json.msg}` : ''}`);
          } catch (e) { gagal.push(`${n.judul}: ${e instanceof Error ? e.message : 'gagal'}`); }
        }
        const grafikBasi = idTabelBerubah.size
          ? flat.flatMap(f => f.node.blocks).filter(b => {
              if (b.tipe !== 'GRAFIK') return false;
              const p = b.payload as { source?: string; tabelBlockId?: number | null; imageFileId?: string } | null;
              return p?.source === 'tabel' && !!p.imageFileId && !!p.tabelBlockId && idTabelBerubah.has(p.tabelBlockId);
            }).length : 0;
        if (tabelDiubah > 0 || narasiDiubah > 0) { await refresh(); setGenerasi(g => g + 1); }
        setPeriksa(null);
        setKabar(new Map());
        toast.dismiss(tunggu);
        const bagian = [tabelDiubah ? `${tabelDiubah} tabel` : '', narasiDiubah ? `${narasiDiubah} narasi (${angkaDiubah} angka)` : ''].filter(Boolean).join(' · ');
        const ringkas = `${bagian || '0 diperbarui'} · ${sama} sudah sama${gagal.length ? ` · ${gagal.length} gagal` : ''}`;
        const catatan = `Versi ${snap.versi_no ?? ''} (sebelum perbarui) tersimpan di Riwayat.${grafikBasi ? ` ${grafikBasi} grafik perlu dibuka & disimpan ulang agar gambarnya ikut baru.` : ''}`;
        if (gagal.length) toast.warning(`Perbarui semua selesai: ${ringkas} — ${gagal.slice(0, 3).join('; ')}${gagal.length > 3 ? '; …' : ''}. ${catatan}`, { duration: 10000 });
        else toast.success(`Perbarui semua selesai: ${ringkas}. ${catatan}`, { duration: 8000 });
      } catch (e) {
        toast.dismiss(tunggu);
        throw e;
      }
    } catch (e) {
      toast.dismiss(cek);
      toast.error(e instanceof Error ? e.message : 'Gagal memperbarui data tertaut.');
    } finally { setPerbaruiSemuaSibuk(false); }
  }
  async function saveBlock(id: number, payload: unknown): Promise<boolean> {
    const ok = await call('/api/lkjip/block', 'PATCH', { id, payload });
    if (ok) {
      kotorRef.current.delete(id);
      setJumlahKotor(kotorRef.current.size);
      await refresh();
      toast.success('Blok disimpan');
    }
    return ok;
  }
  async function delBlock(id: number) {
    if (!(await confirmDialog({ title: 'Hapus blok', message: 'Hapus blok ini?', variant: 'danger' }))) return;
    const ok = await call(`/api/lkjip/block?id=${id}`, 'DELETE');
    if (ok) await refresh();
  }
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  // ── Cari & Ganti seluruh dokumen ──
  const [cariBuka, setCariBuka] = useState(false);
  // Editor blok memegang ketikan di state lokal: sesudah server mengganti isi, editor di layar wajib dimuat ulang.
  const [generasi, setGenerasi] = useState(0);
  const kotorRef = useRef(new Set<number>());
  const [jumlahKotor, setJumlahKotor] = useState(0);
  const tandaiKotor = useCallback((id: number, kotor: boolean) => {
    if (kotor) kotorRef.current.add(id);
    else kotorRef.current.delete(id);
    setJumlahKotor(kotorRef.current.size);
  }, []);
  useIngatkanBelumTersimpan(jumlahKotor > 0
    ? `${jumlahKotor} blok di dokumen ini belum disimpan. Kalau halaman ditinggalkan, perubahan itu hilang.`
    : null);
  const pindahDaftar = async () => {
    if (await bolehTinggalkanHalaman()) router.push('/lkjip');
  };
  const bolehPindahBagian = async (id: number) => id === selectedId || bolehTinggalkanHalaman('Pindah bagian?');
  const pilihBagian = async (id: number) => {
    if (await bolehPindahBagian(id)) setSelectedId(id);
  };
  const dataCari = useMemo(() => ({ tree: detail.tree, kataPengantarHtml: detail.style_config.kataPengantarHtml ?? '' }), [detail.tree, detail.style_config.kataPengantarHtml]);
  const tutupCari = useCallback(() => { setCariBuka(false); aturSorotCari(null); }, []);
  // Sorotan disimpan di luar komponen: keluar dari dokumen tidak boleh membawanya ke dokumen berikutnya.
  useEffect(() => () => aturSorotCari(null), []);
  useEffect(() => {
    // Tabel menangani Ctrl+F/H-nya sendiri dan menandai peristiwanya; Ctrl+F di luar narasi tetap pencarian peramban.
    const tekan = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.defaultPrevented) return;
      const kunci = e.key.toLowerCase();
      if (kunci === 'h' || (kunci === 'f' && (e.target as Element | null)?.closest?.('.ProseMirror'))) {
        e.preventDefault();
        setCariBuka(true);
      }
    };
    document.addEventListener('keydown', tekan);
    return () => document.removeEventListener('keydown', tekan);
  }, []);
  async function gantiTeks(o: OpsiCari, dengan: string, sasaran?: Temuan) {
    if (kotorRef.current.size) { toast.error('Simpan dulu blok yang sedang disunting. Penggantian bekerja pada isi tersimpan, dan ketikan yang belum disimpan akan hilang.'); return; }
    if (!sasaran) {
      const jumlah = cariDiDokumen(dataCari, o).filter(t => !t.alasan).length;
      const akibat = dengan ? `diganti menjadi "${dengan}"` : 'dihapus';
      if (!(await confirmDialog({ title: 'Ganti semua', message: `${jumlah} kecocokan "${o.kata}" di seluruh dokumen akan ${akibat}.\n\nTidak bisa dibatalkan dengan Undo. Keadaan sekarang disimpan dulu ke Riwayat, jadi bisa dipulihkan dari sana.`, confirmLabel: 'Ganti semua', variant: 'warning' }))) return;
    }
    setBusy(true);
    try {
      const r = await fetchJson<unknown>(`/api/lkjip/${detail.id}/ganti`, {
        method: 'POST',
        body: JSON.stringify({ ...o, dengan, ...(sasaran ? { sasaran: { tempat: sasaran.tempat, ke: sasaran.ke } } : {}) }),
      });
      if (!r.ok) { toast.error(r.message); return; }
      await refresh();
      setGenerasi(g => g + 1);
      const ditahan = Number(r.ditahan) || 0;
      toast.success(`${Number(r.jumlah) || 0} diganti${ditahan ? `, ${ditahan} tidak bisa diganti` : ''}${r.versi_no ? `. Keadaan sebelumnya ada di Riwayat, versi ${String(r.versi_no)}.` : '.'}`);
    } finally { setBusy(false); }
  }
  async function reorderBlocks(sectionId: number, order: number[]) {
    const ok = await call('/api/lkjip/block', 'PATCH', { action: 'reorder', section_id: sectionId, order });
    if (ok) await refresh();
  }

  async function saveVersi() {
    if (versiSibuk) return;
    setBusy(true);
    setVersiSibuk(true);
    try {
      const res = await fetch(`/api/lkjip/${detail.id}/versi`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
      const json = await res.json().catch(() => null) as { ok?: boolean; msg?: string; versi_no?: number; arsipLatar?: boolean } | null;
      if (!json?.ok) { toast.error(json?.msg ?? 'Gagal menyimpan versi'); return; }
      toast.success(`Versi ${json.versi_no} tersimpan · ${json.arsipLatar ? 'arsip Drive diproses di latar belakang' : 'Drive belum diatur — tanpa arsip'}`);
      setVersiSelesai(true);
      setTimeout(() => setVersiSelesai(false), 2600);
    } catch { toast.error('Gagal terhubung ke server'); }
    finally { setBusy(false); setVersiSibuk(false); }
  }

  async function openHistory() {
    setHistoryOpen(true);
    try {
      const res = await fetch(`/api/lkjip/${detail.id}/versi`);
      const json = await res.json();
      if (json.ok) setVersiList(json.rows);
    } catch { toast.error('Gagal memuat riwayat'); }
  }

  async function restoreVersi(v: VersiMeta) {
    if (readOnly) { toast.error(sebabBaca ?? 'Dokumen final tidak bisa dipulihkan.'); return; }
    if (kotorRef.current.size) { toast.error('Simpan dulu blok yang sedang disunting sebelum memulihkan versi.'); return; }
    let banding: RingkasBandingVersi;
    setBusy(true);
    try {
      const res = await fetch(`/api/lkjip/${detail.id}/versi/${v.id}/banding`);
      const json = await res.json().catch(() => null) as { ok?: boolean; msg?: string; banding?: RingkasBandingVersi } | null;
      if (!res.ok || !json?.ok || !json.banding) { toast.error(json?.msg ?? 'Gagal membandingkan versi dengan isi sekarang'); return; }
      banding = json.banding;
    } catch { toast.error('Gagal terhubung ke server'); return; }
    finally { setBusy(false); }
    if (!(await confirmDialog({
      title: 'Pulihkan versi',
      message: `Pulihkan ke Versi ${v.versi_no}? Seluruh isi editor saat ini akan DIGANTI dengan snapshot versi ini.\n\nPerbedaan dengan isi sekarang:\n${kalimatBandingVersi(banding)}`,
      variant: 'warning', confirmLabel: 'Pulihkan',
    }))) return;
    const ok = await call(`/api/lkjip/${detail.id}/versi/${v.id}/restore`, 'POST', { expected_version: detail.version });
    if (ok) { setHistoryOpen(false); setSelectedId(null); await refresh(); toast.success(`Dipulihkan ke versi ${v.versi_no}`); }
  }

  async function saveStyle() {
    const ok = await call(`/api/lkjip/${detail.id}`, 'PATCH', { expected_version: detail.version, style_config: styleForm });
    if (!ok) return;
    setStyleModal(false);
    await refresh();
    // A.3: isi yang jadi lebih lebar dari bidang tulis disebut — datanya tidak diubah, Word yang mengecilkan.
    const dampak = kalimatDampak(dampakKertas(detail.tree, geometri(styleForm)));
    if (dampak) toast.warning(`Pengaturan dokumen disimpan · ${dampak}`); else toast.success('Pengaturan dokumen disimpan');
  }

  // ── Tabel & angka tertaut: periksa kesegaran (hanya membaca; memperbarui lewat tombol di bloknya) ──
  async function jalankanPeriksa(): Promise<HasilPeriksa[]> {
    const { DAFTAR_SUMBER } = await import('@/lib/lkjip/sumber');
    // Jejak diambil SEBELUM menarik: yang dibandingkan adalah isi blok saat pemeriksaan dimulai.
    const sidik = sidikSekarang;
    const hasil = await periksaSemua(tertaut, narasiTertaut, (sumber, setelan) => DAFTAR_SUMBER[sumber].tarik(setelan, url => fetchJson<unknown>(url), detail.tahun));
    kabarPadaRef.current = Date.now();
    setKabar(new Map(hasil.map(h => [h.blockId, { hasil: h, sidik: sidik.get(h.blockId) ?? '' }])));
    return hasil;
  }
  async function bukaPeriksa() {
    if (!semuaTertaut.length) { toast.info('Dokumen ini belum punya tabel atau angka yang tertaut ke modul.'); return; }
    setPeriksa({ daftar: semuaTertaut, hasil: null });
    try { setPeriksa({ daftar: semuaTertaut, hasil: await jalankanPeriksa() }); }
    catch { setPeriksa(null); toast.error('Gagal memeriksa data modul. Coba lagi.'); }
  }
  // Seperti tabel Google Docs yang bersumber dari Sheets: dokumen yang dibuka memeriksa sendiri, di
  // latar belakang, lalu menandai bloknya. Hanya membaca — Perbarui tetap tombol di bloknya.
  const periksaOtomatis = useEffectEvent(() => {
    if (readOnly || !semuaTertaut.length) return;
    void jalankanPeriksa().catch(() => { /* diam: tombol Periksa Data Modul tetap ada */ });
  });
  useEffect(() => {
    const awal = setTimeout(() => periksaOtomatis(), 1500);
    const onLihat = () => {
      if (document.visibilityState === 'visible' && perluPeriksaUlang(kabarPadaRef.current, Date.now())) periksaOtomatis();
    };
    document.addEventListener('visibilitychange', onLihat);
    return () => { clearTimeout(awal); document.removeEventListener('visibilitychange', onLihat); };
  }, [detail.id]);
  async function lompatKeBlok(sectionId: number, blockId: number | null) {
    if (!(await bolehPindahBagian(sectionId))) return;
    setSelectedId(sectionId);
    if (blockId === null) return;
    setSorotBlok(blockId);
    setTimeout(() => document.getElementById(`lk-blok-${blockId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
    setTimeout(() => setSorotBlok(b => (b === blockId ? null : b)), 2600);
  }
  function bukaTabel(t: ItemPeriksa) {
    setPeriksa(null);
    void lompatKeBlok(t.sectionId, t.blockId);
  }
  function bukaTemuan(t: Temuan) {
    if (t.sectionId === null) { toast.info('Kecocokan ini ada di Kata Pengantar. Buka lewat Pengaturan.'); return; }
    void lompatKeBlok(t.sectionId, t.blockId);
  }

  async function kirimFinal() {
    setBusy(true);
    try {
      const res = await fetch(`/api/lkjip/${detail.id}/finalize`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: detail.id, expected_version: detail.version }) });
      const json = await res.json().catch(() => null) as { ok?: boolean; msg?: string; versi_no?: number | null; arsipLatar?: boolean } | null;
      if (!json?.ok) { toast.error(json?.msg ?? 'Operasi gagal'); return; }
      await refresh();
      // K7: Finalisasi ikut membuat versi "Final" + arsip Word & PDF di latar belakang; yang tidak jadi disebut.
      if (json.versi_no == null) toast.warning('Dokumen difinalisasi · foto versi Final gagal dibuat — tekan Simpan Versi');
      else toast.success(`Dokumen difinalisasi · versi ${json.versi_no} (Final)${json.arsipLatar ? ' · arsip Drive diproses di latar belakang' : ' · Drive belum diatur — tanpa arsip'}`);
    } catch { toast.error('Gagal terhubung ke server'); }
    finally { setBusy(false); }
  }
  async function jalankanKesiapan(): Promise<TemuanKesiapan[]> {
    const temuan = periksaKesiapan(detail.tree, new Set(nomorBlok.keys()));
    if (semuaTertaut.length) {
      try {
        const hasil = await periksaSemua(tertaut, narasiTertaut, (sumber, setelan) =>
          import('@/lib/lkjip/sumber').then(m => m.DAFTAR_SUMBER[sumber].tarik(setelan, url => fetchJson<unknown>(url), detail.tahun)));
        for (const h of hasil) {
          if (h.status === 'sama') continue;
          const t = semuaTertaut.find(x => x.blockId === h.blockId);
          if (!t) continue;
          temuan.push({
            kode: `basi-${h.status}`, sectionId: t.sectionId, blockId: t.blockId, letak: t.letak, judul: t.judul,
            pesan: h.status === 'gagal' ? `Tidak bisa diperiksa: ${h.pesan}` : `Data modul berbeda dari sumbernya: ${h.ringkas}`,
          });
        }
      } catch { /* gagal memeriksa bukan penghalang finalisasi */ }
    }
    return temuan;
  }
  async function bukaKesiapan() {
    if (kotorRef.current.size) { toast.error('Simpan dulu blok yang sedang disunting. Pemeriksaan finalisasi memakai isi tersimpan.'); return; }
    setKesiapan({ temuan: [], sibuk: true });
    try { setKesiapan({ temuan: await jalankanKesiapan(), sibuk: false }); }
    catch { setKesiapan(null); toast.error('Gagal memeriksa kesiapan dokumen. Coba lagi.'); }
  }

  // Pratinjau & PDF memakai isi TERSIMPAN (sama dgn Unduh Word) — tanpa pertanyaan ini orang melihat
  // hasil lama dan mengira suntingannya hilang.
  async function bolehPakaiTersimpan(): Promise<boolean> {
    if (!pdfTersedia) { toast.error(KALIMAT_PDF_MATI); return false; }
    const n = kotorRef.current.size;
    if (!n) return true;
    return confirmDialog({
      title: 'Ada blok belum disimpan',
      message: `${n} blok belum disimpan. Pratinjau dan PDF memakai isi yang sudah tersimpan, jadi suntingan itu belum terlihat.`,
      variant: 'warning', confirmLabel: 'Lanjutkan',
    });
  }
  const [pratinjauBuka, setPratinjauBuka] = useState(false);
  const pdfMati = pdfTersedia ? undefined : KALIMAT_PDF_MATI;
  const aksiPdf = [
    { icon: <Eye size={17} />, label: 'Pratinjau', mati: pdfMati, onClick: () => void bolehPakaiTersimpan().then(ok => { if (ok) setPratinjauBuka(true); }) },
    { icon: <FileText size={17} />, label: 'Unduh PDF', mati: pdfMati, onClick: () => void bolehPakaiTersimpan().then(async ok => { if (ok) (await import('./PratinjauPdf')).unduhPdf(detail.id); }) },
  ];

  const aksiUnduh = bolehUnduh ? [
    ...aksiPdf,
    { icon: <Download size={17} />, label: 'Unduh Word', onClick: () => window.open(`/api/lkjip/${detail.id}/generate`, '_blank') },
  ] : [];
  // Finalisasi menu sendiri: tetap ditawarkan pada DRAFT walau Dokumen hanya Lihat; mati dengan sebab bila Lihat.
  const aksiFinal = final ? [] : [
    { icon: <CheckCircle2 size={17} />, label: 'Finalisasi', mati: ubah('finalisasi') ? undefined : sebabLihatLkjip('finalisasi'), onClick: () => void bukaKesiapan() },
  ];
  const dockActions = readOnly
    ? [
        ...aksiUnduh,
        { icon: <History size={17} />, label: 'Riwayat', onClick: () => void openHistory() },
        { icon: <Search size={17} />, label: 'Cari', onClick: () => setCariBuka(true) },
        ...aksiFinal,
        { icon: <HelpCircle size={17} />, label: 'Panduan', onClick: () => setPanduanOpen(true) },
      ]
    : [
        { icon: <Save size={17} />, label: 'Simpan Versi', sibuk: versiSibuk ? 'Menyimpan…' : undefined, selesai: versiSelesai ? 'Tersimpan' : undefined, onClick: () => void saveVersi() },
        { icon: <History size={17} />, label: 'Riwayat', onClick: () => void openHistory() },
        ...(semuaTertaut.length ? [{ icon: <RefreshCw size={17} />, label: jumlahBerubah ? `Periksa Data Modul (${jumlahBerubah})` : 'Periksa Data Modul', onClick: () => void bukaPeriksa() }] : []),
        { icon: <Search size={17} />, label: 'Cari & Ganti', onClick: () => setCariBuka(true) },
        { icon: <Settings size={17} />, label: 'Pengaturan', onClick: () => { setStyleForm(detail.style_config); setStyleModal(true); } },
        ...aksiUnduh,
        ...aksiFinal,
        { icon: <HelpCircle size={17} />, label: 'Panduan', onClick: () => setPanduanOpen(true) },
      ];

  return (
    <div className={`lk-ed-body${isLight ? ' light' : ''}`}>
      <style>{ED_CSS}</style>

      {/* Topbar */}
      <header className="lk-ed-top">
        <div className="lk-ed-title">
          <BookText size={17} /> <span className="lk-ed-judul">{detail.judul}</span>
          <span className={`lk-badge ${final ? 'final' : 'draft'}`}>{detail.status}</span>
        </div>
        <div className="lk-ed-topright">
          <ThemeToggle initialTheme={themePreference} onThemeChange={setTheme} />
          <UserBadge username={username} role={role} isLight={isLight} />
        </div>
      </header>

      {/* P5 — di atas kisi 3 panel, bukan di dalam panel tengah: panel itu KOSONG
          sampai sebuah bab dipilih, jadi spanduk di sana tidak terlihat saat editor
          baru dibuka. `flexShrink` 0 supaya tidak diperas oleh kisi yang `flex:1`. */}
      {beku.beku && (
        <div style={{ flexShrink: 0, padding: '12px 18px 0' }}><SpandukBeku {...beku}/></div>
      )}
      {sebabBaca && (
        <div className="lk-izin-baca" role="status">{sebabBaca} Dokumen dibuka dalam mode baca; hubungi Admin kalau perlu menyunting.</div>
      )}

      <div className="lk-ed-grid">
        {/* Outline tree */}
        <aside className="lk-tree" data-rima="lkjip.editor-tree">
          <div className="lk-tree-head">Kerangka</div>
          <div className="lk-tree-list">
            {flat.map(f => (
              <div
                key={f.node.id}
                className={`lk-node${selectedId === f.node.id ? ' active' : ''}`}
                style={{ paddingLeft: 8 + f.node.depth * 14 }}
                onClick={() => void pilihBagian(f.node.id)}
              >
                <span className="lk-node-num">{f.node.nomor}</span>
                {f.node.locked ? (
                  <span className="lk-node-lock" data-tooltip="BAB wajib — tidak bisa dipindah, judulnya boleh diubah" data-tooltip-pos="right"><Lock size={11} /></span>
                ) : null}
                <span className="lk-node-judul">{f.node.judul}</span>
                <span className="lk-node-dot">{f.node.blocks.length > 0 ? '●' : '○'}</span>
                {!readOnly && (
                  <button className="lk-node-kebab" data-tooltip="Aksi bagian" data-tooltip-pos="left"
                    onClick={e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); setRowMenu({ x: r.right + 4, y: r.top, f }); }}>
                    <MoreVertical size={15} />
                  </button>
                )}
              </div>
            ))}
          </div>
          {!readOnly && (
            <div className="lk-tree-foot" data-rima="lkjip.editor-tambah-bab">
              <PrimaButton variant="purple" size="sm" iconLeft={<Plus size={14} />} onClick={() => { setAddModal({ parentId: null, label: 'Bab baru' }); setAddJudul(''); }}>Tambah Bab</PrimaButton>
            </div>
          )}
        </aside>

        {/* Section editor */}
        <main className="lk-editor" data-rima="lkjip.editor-blok" onPaste={pasteImageBlock}>
          {!selected ? (
            <div className="lk-editor-empty">Pilih bab/sub-bab di kiri untuk mengisi.</div>
          ) : (
            <>
              <div className="lk-editor-head">
                <span className="lk-editor-num">{selected.nomor}</span> {selected.judul}
              </div>
              {selected.blocks.length === 0 && <div className="lk-noblock">Belum ada blok. Tambah blok di bawah.</div>}
              {selected.blocks.map((b, idx) => (
                <div key={b.id} id={`lk-blok-${b.id}`} className={`lk-block-wrap${dragIdx !== null ? ' dragmode' : ''}${dragIdx === idx ? ' dragging' : ''}${sorotBlok === b.id ? ' sorot' : ''}`}
                  onDragOver={e => { if (dragIdx !== null && dragIdx !== idx) e.preventDefault(); }}
                  onDrop={e => {
                    e.preventDefault();
                    if (dragIdx === null || dragIdx === idx) { setDragIdx(null); return; }
                    const ids = selected.blocks.map(x => x.id);
                    const [moved] = ids.splice(dragIdx, 1);
                    ids.splice(idx, 0, moved);
                    setDragIdx(null);
                    void reorderBlocks(selected.id, ids);
                  }}>
                  <BlockEditor block={b} key={`${b.id}:${generasi}`} onKotor={tandaiKotor} readOnly={readOnly} tahunDokumen={detail.tahun} warnaKepalaTabel={detail.style_config.tableHeaderFill} onSave={p => saveBlock(b.id, p)} onDelete={() => delBlock(b.id)} tableBlocks={selected.blocks.filter(x => x.tipe === 'TABEL')}
                    kabar={kabarBlok(kabarAktif(b.id), b.tipe === 'NARASI')}
                    salinanAwal={salinanBaru?.blockId === b.id ? salinanBaru.salinan : undefined} onSalinanDipakai={() => setSalinanBaru(null)}
                    onSalinanBatal={() => void buangBlokTempelBatal(b.id)}
                    nomor={nomorBlok.get(b.id)} nomorBlok={nomorBlok} daftarObjek={daftarObjek} lanjutan={lanjutanBlok.get(b.id)} gaya={detail.style_config}
                    dragHandle={!readOnly && (
                      <button className="lk-block-grip" draggable data-tooltip="Seret untuk pindah blok" data-tooltip-pos="below"
                        onDragStart={e => { setDragIdx(idx); e.dataTransfer.effectAllowed = 'move'; }}
                        onDragEnd={() => setDragIdx(null)}><GripVertical size={14} /></button>
                    )} />
                </div>
              ))}
              {!readOnly && (
                <div className="lk-addblock" data-rima="lkjip.editor-addblock">
                  <span>+ Tambah blok:</span>
                  <button className="lk-ab narasi" onClick={() => addBlock('NARASI')}><Type size={14} /> Narasi</button>
                  <button className="lk-ab tabel" onClick={() => addBlock('TABEL')}><Table2 size={14} /> Tabel</button>
                  <button className="lk-ab gambar" onClick={() => addBlock('GAMBAR')}><ImageIcon size={14} /> Gambar</button>
                  <button className="lk-ab grafik" onClick={() => addBlock('GRAFIK')}><BarChart3 size={14} /> Grafik</button>
                  <button className="lk-ab tempel" onClick={() => { setSalinanLokal(bacaSalinanLokal()); setTempelModal(true); }}
                    data-tooltip="Tabel yang disalin lewat tombol Salin ke LKJIP di layar modul. Tabelnya tetap tersambung dan bisa diperbarui." data-tooltip-pos="above">
                    <ClipboardPaste size={14} /> Tempel dari Modul
                  </button>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* Add modal */}
      {addModal && (
        <div className="lk-modal-bg" onClick={() => !busy && setAddModal(null)}>
          <div className="lk-modal" onClick={e => e.stopPropagation()}>
            <h3>Tambah Section</h3>
            <p className="lk-hint">Posisi: {addModal.label}</p>
            <input autoFocus value={addJudul} placeholder="Judul section" onChange={e => setAddJudul(e.target.value)} onKeyDown={e => e.key === 'Enter' && submitAdd()} />
            <div className="lk-modal-actions">
              <PrimaButton variant="ghost" size="sm" onClick={() => setAddModal(null)} disabled={busy}>Batal</PrimaButton>
              <PrimaButton variant="purple" size="sm" onClick={submitAdd} disabled={busy || !addJudul.trim()}>Tambah</PrimaButton>
            </div>
          </div>
        </div>
      )}

      {/* Tempel dari Modul — peramban di http tidak memberi isi papan klip tanpa Ctrl+V, jadi ditangkap di sini. */}
      {tempelModal && (
        <div className="lk-modal-bg" onClick={() => setTempelModal(false)}>
          <div className="lk-modal" role="dialog" aria-label="Tempel tabel dari modul" onClick={e => e.stopPropagation()}>
            <h3>Tempel dari Modul</h3>
            <p className="lk-hint">Di layar modul (Cetak E-Anggaran, Cetak Renaksi, atau Laporan) tekan <b>Salin ke LKJIP</b>, lalu klik kotak di bawah dan tekan <b>Ctrl+V</b>.</p>
            {salinanLokal && bacaSalinan(salinanLokal.html) && (
              <div style={{ marginBottom: 10 }}>
                <PrimaButton variant="primary" size="sm" iconLeft={<ClipboardPaste size={14} />} disabled={busy}
                  onClick={() => { const s = salinanLokal ? bacaSalinan(salinanLokal.html) : null; if (s) void pasangSalinanModul(s); }}>
                  Pakai salinan terakhir{salinanLokal.judul ? `: ${salinanLokal.judul}` : ''}
                </PrimaButton>
                <p className="lk-hint">Salinan dari tombol Salin ke LKJIP yang terakhir di peramban ini — tanpa Ctrl+V.</p>
              </div>
            )}
            <textarea className="lk-tempel-tangkap" autoFocus readOnly placeholder="Klik di sini lalu tekan Ctrl+V" aria-label="Tempat menempel tabel dari modul"
              onPaste={e => void tempelDariModul(e)} />
            <div className="lk-modal-actions">
              <PrimaButton variant="ghost" size="sm" onClick={() => setTempelModal(false)}>Batal</PrimaButton>
            </div>
          </div>
        </div>
      )}

      {/* Periksa tabel & angka tertaut */}
      {periksa && (
        <div className="lk-modal-bg" onClick={() => setPeriksa(null)}>
          <div className="lk-modal lk-modal-wide" role="dialog" aria-label="Periksa data modul" onClick={e => e.stopPropagation()}>
            <h3>Periksa Data Modul</h3>
            <p className="lk-hint">Tabel dan angka tertaut yang sudah tersimpan dibandingkan dengan modul sumbernya sekarang. Tidak ada yang diubah — tekan <b>Perbarui Semua</b> untuk menarik ulang semuanya, atau buka bloknya lalu tekan <b>Perbarui</b>/<b>Perbarui angka</b>.</p>
            {periksa.hasil && (
              <p className="lk-hint"><b>Ringkasan data basi:</b>{' '}
                {periksa.hasil.filter(h => h.status === 'sama').length} sudah sama ·{' '}
                {periksa.hasil.filter(h => h.status === 'berubah').length} berbeda ·{' '}
                {periksa.hasil.filter(h => h.status === 'gagal').length} gagal.
              </p>
            )}
            {!periksa.hasil ? (
              <div className="lk-hint">Menarik data sumber…</div>
            ) : (
              <ul className="lk-periksa">
                {periksa.daftar.map(t => {
                  const h = periksa.hasil!.find(x => x.blockId === t.blockId);
                  return (
                    <li key={t.blockId} className={h?.status}>
                      <div className="lk-periksa-info">
                        <b>{t.judul}</b>
                        <span>{t.letak} · {t.ringkas}</span>
                        <span className="lk-periksa-status">
                          {h?.status === 'sama' ? 'Sudah sama dengan sumbernya.' : h?.status === 'berubah' ? `Berbeda: ${h.ringkas}.` : h?.pesan}
                        </span>
                        {h && h.status !== 'gagal' && h.info?.map(i => <span key={i} className="lk-periksa-kabar">{i}</span>)}
                      </div>
                      <button onClick={() => bukaTabel(t)}>Buka</button>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="lk-modal-actions">
              <PrimaButton variant="ghost" size="sm" onClick={() => setPeriksa(null)}>Tutup</PrimaButton>
              <PrimaButton variant="primary" size="sm" iconLeft={<RefreshCw size={14} />} disabled={!periksa.hasil || readOnly || perbaruiSemuaSibuk}
                data-tooltip={readOnly ? 'Dokumen ini hanya bisa dibaca' : 'Tarik ulang semua tabel & angka narasi tertaut, simpan versi sebelumnya, lalu tulis yang berubah'}
                onClick={() => void perbaruiSemuaTabel()}>
                {perbaruiSemuaSibuk ? 'Memperbarui…' : 'Perbarui Semua'}
              </PrimaButton>
              <PrimaButton variant="purple" size="sm" iconLeft={<RefreshCw size={14} />} disabled={!periksa.hasil} onClick={() => void bukaPeriksa()}>Periksa Ulang</PrimaButton>
            </div>
          </div>
        </div>
      )}

      {/* Gerbang kesiapan Finalisasi */}
      {kesiapan && (
        <div className="lk-modal-bg" onClick={() => !kesiapan.sibuk && setKesiapan(null)}>
          <div className="lk-modal lk-modal-wide" role="dialog" aria-label="Kesiapan finalisasi" onClick={e => e.stopPropagation()}>
            <h3>Kesiapan Finalisasi</h3>
            <p className="lk-hint">Pemeriksaan memakai isi yang sudah tersimpan: bagian dan blok kosong, judul tabel, sel rumus galat, rujukan putus, gambar grafik yang basi, serta tabel dan angka yang berbeda dari modul sumbernya.</p>
            {kesiapan.sibuk ? (
              <div className="lk-hint">Memeriksa dokumen…</div>
            ) : kesiapan.temuan.length === 0 ? (
              <p className="lk-hint">Semua pemeriksaan lolos. Dokumen siap difinalisasi.</p>
            ) : (
              <ul className="lk-periksa">
                {kesiapan.temuan.map((t, i) => (
                  <li key={`${t.kode}-${t.blockId ?? t.sectionId}-${i}`} className="berubah">
                    <div className="lk-periksa-info">
                      <b>{t.judul}</b>
                      <span>{t.letak}</span>
                      <span className="lk-periksa-status">{t.pesan}</span>
                    </div>
                    <button onClick={() => { if (t.sectionId > 0) lompatKeBlok(t.sectionId, t.blockId); setKesiapan(null); }}>Buka</button>
                  </li>
                ))}
              </ul>
            )}
            <div className="lk-modal-actions">
              <PrimaButton variant="ghost" size="sm" onClick={() => setKesiapan(null)} disabled={kesiapan.sibuk}>Tutup</PrimaButton>
              <PrimaButton variant="purple" size="sm" iconLeft={<RefreshCw size={14} />} disabled={kesiapan.sibuk} onClick={() => void bukaKesiapan()}>Periksa Ulang</PrimaButton>
              <PrimaButton variant="success" size="sm" iconLeft={<CheckCircle2 size={14} />} disabled={kesiapan.sibuk}
                onClick={() => void (async () => {
                  const n = kesiapan.temuan.length;
                  const pesan = n
                    ? `Masih ada ${n} temuan pada pemeriksaan kesiapan. Dokumen akan dikunci dan tidak bisa diubah lagi. Lanjutkan finalisasi?`
                    : 'Dokumen akan dikunci dan tidak bisa diubah lagi. Lanjutkan?';
                  if (!(await confirmDialog({ title: 'Finalisasi dokumen', message: pesan, variant: 'warning', confirmLabel: 'Finalisasi' }))) return;
                  setKesiapan(null);
                  await kirimFinal();
                })()}>
                {kesiapan.temuan.length === 0 ? 'Finalisasi' : 'Tetap Finalisasi'}
              </PrimaButton>
            </div>
          </div>
        </div>
      )}

      {/* Rename modal */}
      {renameModal && (
        <div className="lk-modal-bg" onClick={() => !busy && setRenameModal(null)}>
          <div className="lk-modal" onClick={e => e.stopPropagation()}>
            <h3>Ubah Judul</h3>
            <input autoFocus value={renameModal.judul} onChange={e => setRenameModal({ ...renameModal, judul: e.target.value })} onKeyDown={e => e.key === 'Enter' && submitRename()} />
            <div className="lk-modal-actions">
              <PrimaButton variant="ghost" size="sm" onClick={() => setRenameModal(null)} disabled={busy}>Batal</PrimaButton>
              <PrimaButton menulis variant="primary" size="sm" onClick={submitRename} disabled={busy || !renameModal.judul.trim()}>Simpan</PrimaButton>
            </div>
          </div>
        </div>
      )}

      {/* Pengaturan Dokumen */}
      {styleModal && (
        <div className="lk-modal-bg" onClick={() => !busy && setStyleModal(false)}>
          <div className="lk-modal" onClick={e => e.stopPropagation()}>
            <h3>Pengaturan Dokumen</h3>
            <p className="lk-hint">Berlaku ke seluruh paragraf di Word (font, ukuran, spasi, perataan).</p>
            <div className="lk-sf">
              <label>Font
                <select value={styleForm.fontFamily} onChange={e => setStyleForm({ ...styleForm, fontFamily: e.target.value as StyleConfig['fontFamily'] })}>
                  {FONT_CHOICES.map(f => <option key={f} value={f}>{f}</option>)}
                </select>
              </label>
              <label>Ukuran
                <select value={styleForm.fontSizePt} onChange={e => setStyleForm({ ...styleForm, fontSizePt: Number(e.target.value) })}>
                  {[11, 12, 13].map(s => <option key={s} value={s}>{s} pt</option>)}
                </select>
              </label>
              <label>Spasi baris
                <select value={styleForm.lineSpacing} onChange={e => setStyleForm({ ...styleForm, lineSpacing: Number(e.target.value) })}>
                  {[1, 1.15, 1.5, 2].map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <label>Perataan
                <select value={styleForm.align} onChange={e => setStyleForm({ ...styleForm, align: e.target.value as StyleConfig['align'] })}>
                  <option value="both">Justify</option>
                  <option value="left">Kiri</option>
                </select>
              </label>
              <label>Jarak antar-paragraf
                <select value={styleForm.spaceAfterPt} onChange={e => setStyleForm({ ...styleForm, spaceAfterPt: Number(e.target.value) })}>
                  {[0, 6, 12].map(s => <option key={s} value={s}>{s} pt</option>)}
                </select>
              </label>
              {/* Bawaan paragraf isi; paragraf yang diatur lewat penggaris memakai angkanya sendiri.
                  Nilai di luar daftar (mis. 1,35 cm, atau hasil Impor Word) tetap harus tampil. */}
              <label>Indent baris pertama (bawaan)
                <select value={styleForm.firstLineIndentCm} onChange={e => setStyleForm({ ...styleForm, firstLineIndentCm: Number(e.target.value) })}>
                  <option value={0}>Tanpa</option>
                  <option value={1}>1 cm</option>
                  <option value={1.27}>1,27 cm (default)</option>
                  <option value={1.5}>1,5 cm</option>
                  {![0, 1, 1.27, 1.5].includes(styleForm.firstLineIndentCm) && (
                    <option value={styleForm.firstLineIndentCm}>{String(styleForm.firstLineIndentCm).replace('.', ',')} cm</option>
                  )}
                </select>
              </label>
              <label>Indent lain (cm, 0–3)
                {/* Bukan type="number": mengetik "1,35" di sana mengosongkan isinya tanpa pesan. */}
                <PrimaNumberField desimal={2} min={0} max={BATAS_INDENT_CM} step={0.05} value={styleForm.firstLineIndentCm}
                  onChange={e => {
                    const v = Number(e.target.value);
                    if (!Number.isFinite(v)) return;
                    setStyleForm({ ...styleForm, firstLineIndentCm: Math.min(BATAS_INDENT_CM, Math.max(0, v)) });
                  }} />
              </label>
              {/* Kertas & margin per dokumen (konsep kertas-margin-arsip-pdf A). Satu geometri untuk Word, penggaris, tabel, gambar. */}
              <label>Ukuran kertas
                <select value={styleForm.kertas ?? 'A4'} onChange={e => setStyleForm({ ...styleForm, kertas: e.target.value as JenisKertas })}>
                  {PILIHAN_KERTAS.map(k => <option key={k} value={k}>{k} ({UKURAN_KERTAS[k].cm})</option>)}
                </select>
              </label>
              {SISI_MARGIN.map(([sisi, label]) => (
                <label key={sisi}>{label} (cm)
                  <PrimaNumberField desimal={2} min={BATAS_MARGIN_CM.min} max={BATAS_MARGIN_CM.max} step={0.1} value={(styleForm.marginCm ?? MARGIN_BAWAAN_CM)[sisi]}
                    onChange={e => {
                      const v = Number(e.target.value);
                      if (!Number.isFinite(v)) return;
                      setStyleForm({ ...styleForm, marginCm: { ...(styleForm.marginCm ?? MARGIN_BAWAAN_CM), [sisi]: Math.min(BATAS_MARGIN_CM.max, Math.max(BATAS_MARGIN_CM.min, v)) } });
                    }} />
                </label>
              ))}
              <p className="lk-hint">
                Bidang tulis {cmTeks(geoForm.lebarTulis)} × {cmTeks(geoForm.tinggiTulis)} cm (halaman melintang: lebar {cmTeks(geoForm.lebarTulisMelintang)} cm). Margin {BATAS_MARGIN_CM.min}–{BATAS_MARGIN_CM.max} cm tiap sisi.{' '}
                <button type="button" className="lk-tautan-kecil" onClick={() => setStyleForm({ ...styleForm, kertas: 'A4', marginCm: { ...MARGIN_BAWAAN_CM } })}>Kembalikan bawaan (A4, 2,5 / 2,5 / 2,5 / 3 cm)</button>
              </p>
              <label>Nomor halaman
                <select value={styleForm.pageNumber ? '1' : '0'} onChange={e => setStyleForm({ ...styleForm, pageNumber: e.target.value === '1' })}>
                  <option value="1">Aktif</option>
                  <option value="0">Nonaktif</option>
                </select>
              </label>
              <label>Penomoran depan
                <select value={styleForm.romanFront ? '1' : '0'} disabled={!styleForm.pageNumber} onChange={e => setStyleForm({ ...styleForm, romanFront: e.target.value === '1' })}>
                  <option value="1">Romawi (i, ii) lalu Arab (1, 2)</option>
                  <option value="0">Arab semua (1, 2, 3)</option>
                </select>
              </label>
              {/* Teks footer tetap tampil walau nomor halaman mati (konsep pratinjau-dan-word D5). */}
              <label>Teks footer
                <input type="text" value={styleForm.footerText} maxLength={120} placeholder="mis. RSJD Dr. Amino Gondohutomo" onChange={e => setStyleForm({ ...styleForm, footerText: e.target.value })} />
              </label>
              <label>Letak nomor halaman
                <select value={styleForm.nomorPosisi} disabled={!styleForm.pageNumber} onChange={e => setStyleForm({ ...styleForm, nomorPosisi: e.target.value as StyleConfig['nomorPosisi'] })}>
                  <option value="otomatis">Otomatis</option>
                  <option value="tengah">Tengah</option>
                  <option value="kanan">Kanan</option>
                </select>
              </label>
              <label>Garis di atas footer
                <select value={styleForm.footerGaris ? '1' : '0'} onChange={e => setStyleForm({ ...styleForm, footerGaris: e.target.value === '1' })}>
                  <option value="0">Tidak</option>
                  <option value="1">Ya</option>
                </select>
              </label>
              <label>Teks header
                <input type="text" value={styleForm.headerText} maxLength={120} placeholder="kosong = tanpa header" onChange={e => setStyleForm({ ...styleForm, headerText: e.target.value })} />
              </label>
              <label>Rata header
                <select value={styleForm.headerRata} disabled={!styleForm.headerText.trim()} onChange={e => setStyleForm({ ...styleForm, headerRata: e.target.value as StyleConfig['headerRata'] })}>
                  <option value="kiri">Kiri</option>
                  <option value="tengah">Tengah</option>
                  <option value="kanan">Kanan</option>
                </select>
              </label>
              <label>Garis di bawah header
                <select value={styleForm.headerGaris ? '1' : '0'} disabled={!styleForm.headerText.trim()} onChange={e => setStyleForm({ ...styleForm, headerGaris: e.target.value === '1' })}>
                  <option value="0">Tidak</option>
                  <option value="1">Ya</option>
                </select>
              </label>
              <p className="lk-hint">Nomor halaman Otomatis = di kanan bila ada teks footer, di tengah bila tidak. Header & footer tampil di halaman daftar dan isi; sampul tidak memakai keduanya. Cek hasilnya lewat Pratinjau.</p>
              <label>Warna header tabel
                <select value={styleForm.tableHeaderFill} onChange={e => setStyleForm({ ...styleForm, tableHeaderFill: e.target.value })}>
                  <option value="EDEDED">Abu-abu</option>
                  <option value="F6B26B">Oranye</option>
                  <option value="D9D9D9">Abu tua</option>
                  <option value="DDEBF7">Biru muda</option>
                  <option value="E2EFDA">Hijau muda</option>
                  <option value="FFF2CC">Kuning muda</option>
                </select>
              </label>
              <label>Nomor tabel, gambar &amp; grafik
                <select value={styleForm.nomorPerBab ? '1' : '0'} onChange={e => setStyleForm({ ...styleForm, nomorPerBab: e.target.value === '1' })}>
                  <option value="0">Berurutan (Tabel 1, 2, 3)</option>
                  <option value="1">Per BAB (Tabel 3.1, 3.2)</option>
                </select>
              </label>
            </div>

            <div className="lk-sf-divider">Kata Pengantar &amp; Tanda Tangan (opsional — tampil setelah cover, sebelum Daftar Isi)</div>
            <textarea className="lk-kp-text" rows={6} placeholder="Tulis kata pengantar — satu paragraf per baris…"
              value={kpHtmlToText(styleForm.kataPengantarHtml)}
              onChange={e => setStyleForm({ ...styleForm, kataPengantarHtml: kpTextToHtml(e.target.value) })} />
            <div className="lk-sf">
              <label>Tempat &amp; tanggal
                <input type="text" value={styleForm.ttdTempatTanggal} maxLength={120} placeholder="mis. Semarang, 20 Februari 2026" onChange={e => setStyleForm({ ...styleForm, ttdTempatTanggal: e.target.value })} />
              </label>
              <label>Nama penanda tangan
                <input type="text" value={styleForm.ttdNama} maxLength={120} placeholder="mis. dr. ALEK JUSRAN, M.Kes" onChange={e => setStyleForm({ ...styleForm, ttdNama: e.target.value })} />
              </label>
              <label>Pangkat
                <input type="text" value={styleForm.ttdPangkat} maxLength={120} placeholder="mis. Pembina Utama Muda" onChange={e => setStyleForm({ ...styleForm, ttdPangkat: e.target.value })} />
              </label>
              <label>NIP
                <input type="text" value={styleForm.ttdNip} maxLength={60} placeholder="mis. NIP. 19690211 200701 1 007" onChange={e => setStyleForm({ ...styleForm, ttdNip: e.target.value })} />
              </label>
            </div>
            <label className="lk-sf-full">Jabatan (boleh 2 baris — pisahkan dgn Enter)
              <textarea className="lk-kp-text" rows={2} maxLength={300} placeholder={'DIREKTUR RSJD dr. AMINO GONDOHUTOMO\nPROVINSI JAWA TENGAH'}
                value={styleForm.ttdJabatan} onChange={e => setStyleForm({ ...styleForm, ttdJabatan: e.target.value })} />
            </label>

            <div className="lk-modal-actions">
              <PrimaButton variant="ghost" size="sm" onClick={() => setStyleModal(false)} disabled={busy}>Batal</PrimaButton>
              <PrimaButton menulis variant="primary" size="sm" onClick={saveStyle} disabled={busy}>Simpan</PrimaButton>
            </div>
          </div>
        </div>
      )}

      {/* Riwayat versi */}
      {historyOpen && (
        <div className="lk-modal-bg" onClick={() => setHistoryOpen(false)}>
          <div className="lk-modal lk-modal-wide" onClick={e => e.stopPropagation()}>
            <h3>Riwayat Versi</h3>
            <p className="lk-hint">Snapshot tersimpan (maks 20 terakhir). Pulihkan untuk mengganti isi editor dengan versi terpilih.</p>
            {versiList.length === 0 ? (
              <p className="lk-hint" style={{ textAlign: 'center', padding: '20px 0' }}>Belum ada versi. Klik <b>Simpan Versi</b> di dock untuk membuat checkpoint.</p>
            ) : (
              <div className="lk-versi-list">
                {versiList.map(v => (
                  <div key={v.id} className="lk-versi-row">
                    <div className="lk-versi-info">
                      <span className="lk-versi-no">Versi {v.versi_no}</span>
                      <span className="lk-versi-meta">{fmtDate(v.created_at)} · {v.created_by_name ?? '—'}{v.label ? ` · ${v.label}` : ''}{teksArsipVersi(v)}</span>
                    </div>
                    <div className="lk-versi-acts">
                      {/* Lewat route arsip LKJIP, bukan /api/upload/download: arsip tak tercatat di uploaded_files (konsep kertas-margin-arsip-pdf B.1). */}
                      {v.drive_file_id && bolehUnduh && (
                        <button className="lk-vact" data-tooltip="Unduh arsip Word" data-tooltip-pos="above" aria-label="Unduh arsip Word" onClick={() => window.open(`/api/lkjip/${detail.id}/versi/${v.id}/arsip?jenis=word`, '_blank')}><DownloadIcon size={14} /></button>
                      )}
                      {v.pdf_file_id && bolehUnduh && (
                        <button className="lk-vact" data-tooltip="Buka arsip PDF" data-tooltip-pos="above" aria-label="Buka arsip PDF" onClick={() => window.open(`/api/lkjip/${detail.id}/versi/${v.id}/arsip?jenis=pdf`, '_blank')}><FileText size={14} /></button>
                      )}
                      {!readOnly && (
                        <button className="lk-vact warn" data-tooltip="Pulihkan ke editor" data-tooltip-pos="above" onClick={() => restoreVersi(v)}><RotateCcw size={14} /></button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="lk-modal-actions">
              <PrimaButton variant="ghost" size="sm" onClick={() => setHistoryOpen(false)}>Tutup</PrimaButton>
            </div>
          </div>
        </div>
      )}

      {/* Menu aksi bagian (popover overlay) */}
      {rowMenu && (() => {
        const f = rowMenu.f;
        const close = () => setRowMenu(null);
        const run = (fn: () => void) => { fn(); close(); };
        // Tombol mati BESERTA sebabnya (data-tooltip). Pagarnya tetap di server (L82).
        const aksiPindah = (t: Tujuan | null) => {
          const p = putusanTujuan(f, t);
          return { disabled: !p || !p.boleh, alasan: p && !p.boleh ? p.alasan : undefined, onClick: () => run(() => pindahKe(f, t)) };
        };
        const pHapus = putusanHapus(bagian, f.node.id);
        const parentNomor = f.parentId == null ? '' : (flat.find(x => x.node.id === f.parentId)?.node.nomor ?? '');
        const items: RowMenuItem[] = [
          { icon: <Pencil size={15} />, label: 'Ubah judul', onClick: () => run(() => setRenameModal({ id: f.node.id, judul: f.node.judul })) },
          { icon: <CornerDownRight size={15} />, label: 'Tambah sub-bab', onClick: () => run(() => { setAddModal({ parentId: f.node.id, label: `di akhir sub-bab ${f.node.nomor}` }); setAddJudul(''); }) },
          // Bagian baru selalu ditaruh DI AKHIR saudaranya (addSection) — bab baru otomatis
          // sesudah BAB wajib. Label lama "setelah ini" tidak pernah benar.
          { icon: <Plus size={15} />, label: f.parentId == null ? 'Tambah bab (di akhir)' : 'Tambah setingkat (di akhir)', onClick: () => run(() => { setAddModal({ parentId: f.parentId, label: f.parentId == null ? 'di akhir daftar bab' : `di akhir sub-bab ${parentNomor}` }); setAddJudul(''); }) },
          { icon: <ChevronUp size={15} />, label: 'Naik', ...aksiPindah(tujuanNaik(f)) },
          { icon: <ChevronDown size={15} />, label: 'Turun', ...aksiPindah(tujuanTurun(f)) },
          { icon: <IndentIncrease size={15} />, label: 'Jadikan sub-bab (indent)', ...aksiPindah(tujuanIndent(f)) },
          { icon: <IndentDecrease size={15} />, label: f.parentId == null ? 'Sudah di tingkat bab' : (f.node.depth === 1 ? 'Jadikan bab' : 'Naikkan satu tingkat'), ...aksiPindah(tujuanOutdent(f)) },
          { icon: <DeleteIcon size={15} />, label: 'Hapus bagian ini', danger: true, disabled: !pHapus.boleh, alasan: pHapus.boleh ? undefined : pHapus.alasan, onClick: () => run(() => delSection(f)) },
        ];
        return <RowMenu x={rowMenu.x} y={rowMenu.y} items={items} onClose={close} />;
      })()}

      {cariBuka && <CariGantiPanel data={dataCari} readOnly={readOnly} busy={busy} onOpsi={aturSorotCari} onBuka={bukaTemuan} onGanti={(o, d, s) => void gantiTeks(o, d, s)} onTutup={tutupCari} />}

      {/* Panduan penggunaan */}
      {panduanOpen && (
        <div className="lk-modal-bg" onClick={() => setPanduanOpen(false)}>
          <div className="lk-modal lk-modal-wide lk-panduan" onClick={e => e.stopPropagation()}>
            <h3><HelpCircle size={18} style={{ verticalAlign: '-3px', marginRight: 6 }} />Panduan Penyusun LKJIP</h3>
            <p className="lk-hint">Langkah demi langkah memakai editor. Klik tiap bagian untuk membuka.</p>
            <div className="lk-pd-list">
              {PANDUAN.map((s, i) => (
                <details key={i} className="lk-pd-item" open={i === 0}>
                  <summary><span className="lk-pd-no">{i + 1}</span>{s.t}</summary>
                  <div className="lk-pd-body">{s.b}</div>
                </details>
              ))}
            </div>
            <div className="lk-modal-actions">
              <PrimaButton variant="ghost" size="sm" onClick={() => setPanduanOpen(false)}>Tutup</PrimaButton>
            </div>
          </div>
        </div>
      )}

      {pratinjauBuka && <PratinjauPdf dokumenId={detail.id} judul={detail.judul} onTutup={() => setPratinjauBuka(false)} />}

      <FloatingDock isLight={isLight} limelight
        nav={[
          { icon: <BookText size={17} />, label: 'Daftar', onClick: () => void pindahDaftar() },
        ]}
        actions={dockActions}
      />
    </div>
  );
}

// ════════════════════════════════════════════════════════════════
// Panduan penggunaan (modal accordion) — step-by-step untuk penyusun
// ════════════════════════════════════════════════════════════════
const PANDUAN: { t: string; b: React.ReactNode }[] = [
  { t: 'Struktur Outline (panel kiri)', b: (
    <ol>
      <li>Panel kiri menampilkan pohon bab. <b>BAB I–IV wajib</b> (ikon gembok): tidak bisa dipindah atau dijadikan sub-bab, tapi <b>judulnya boleh diubah</b>.</li>
      <li><b>Klik</b> judul bab / sub-bab → isinya tampil di panel tengah untuk diedit.</li>
      <li>Semua aksi ada di tombol <b>⋮</b> di ujung kanan baris: <b>Ubah judul</b>, <b>Tambah sub-bab</b>, <b>Naik / Turun</b>, <b>Jadikan sub-bab</b> (mis. 1.3 → 1.2.1) atau <b>Jadikan bab</b>.</li>
      <li><b>Bab tambahan</b> (mis. LAMPIRAN) selalu berada <b>sesudah BAB IV</b>, supaya nomor BAB I–IV tidak bergeser. Sub-bab bebas diatur.</li>
      <li><b>Hapus</b>: bagian yang masih punya sub-bagian tidak bisa dihapus — hapus atau pindahkan sub-bagiannya dulu. Dialog hapus menyebut blok isi yang ikut terhapus.</li>
      <li>Aksi yang sedang tidak boleh tampil redup; arahkan kursor ke sana untuk membaca sebabnya.</li>
      <li>Nomor (1, 1.1, 1.1.1) <b>dihitung otomatis</b> — jangan diketik manual.</li>
    </ol>
  ) },
  { t: 'Menambah Blok Isi (panel tengah)', b: (
    <ol>
      <li>Pilih dulu bab-nya di panel kiri.</li>
      <li>Di atas area isi ada 4 tombol blok: <b>Narasi</b> (teks), <b>Tabel</b>, <b>Gambar</b>, <b>Grafik</b>.</li>
      <li>Klik salah satu → blok baru muncul di bawah.</li>
      <li><b>Pindah urutan</b>: seret ikon <b>grip</b> (titik-titik) di kiri header blok.</li>
      <li><b>Hapus blok</b>: klik ikon <b>tong sampah</b> di kanan header blok.</li>
    </ol>
  ) },
  { t: 'Menulis Narasi & Format Teks', b: (
    <ol>
      <li>Klik di dalam blok <b>Narasi</b> untuk mulai mengetik.</li>
      <li>Toolbar: <b>B</b> tebal, <b>I</b> miring, <b>U</b> garis bawah, <b>S</b> coret.</li>
      <li>Perataan: rata kiri / tengah / kanan / kiri-kanan (justify).</li>
      <li>Warna teks (kotak warna) dan ukuran huruf (<b>A±</b>).</li>
      <li>Sub-judul di dalam blok: tombol <b>H2</b> / <b>H3</b>.</li>
      <li><b>WAJIB</b> klik tombol <b>Simpan</b> (hijau, muncul di kanan bawah blok) — jika tidak, perubahan hilang.</li>
    </ol>
  ) },
  { t: 'Daftar Bernomor (1,2,3) & Huruf (a,b,c)', b: (
    <ol>
      <li>Letakkan kursor di satu baris, atau seleksi beberapa baris.</li>
      <li>Klik <b>1.</b> untuk angka, <b>a,b</b> untuk huruf, atau <b>•</b> untuk bullet.</li>
      <li><b>Enter</b> membuat item berikutnya; <b>Enter 2×</b> untuk keluar dari daftar.</li>
    </ol>
  ) },
  { t: 'Penggaris — mengatur indent tiap paragraf', b: (
    <>
      <p className="lk-pd-note">Seperti di Word: penggaris menampilkan indent <b>paragraf tempat kursor berada</b>. Pilih beberapa paragraf untuk mengubah sekaligus.</p>
      <ul>
        <li><b>▽ atas</b> — baris pertama saja.</li>
        <li><b>△ bawah</b> — gantung: baris berikutnya pindah, baris pertama tetap.</li>
        <li><b>▭ paling bawah</b> — seluruh paragraf pindah bersama.</li>
        <li><b>△ kanan</b> — batas kanan paragraf.</li>
      </ul>
      <ol>
        <li>Seret penanda; garis putus-putus menunjukkan posisinya, teks berubah saat dilepas (<b>Ctrl+Z</b> membatalkan).</li>
        <li>Tombol <b>Angka</b> untuk ukuran persis; <b>Bawaan</b> mengembalikan paragraf ke setelan dokumen.</li>
        <li>Tekan <b>Simpan</b> di blok seperti suntingan lain. Hasilnya sama dengan di Word.</li>
      </ol>
      <p className="lk-pd-note">Pengaturan Dokumen → “Indent baris pertama” adalah <b>bawaan</b>: berlaku untuk paragraf yang belum diatur sendiri.</p>
    </>
  ) },
  { t: '"Lanjut daftar" — daftar yang terputus tabel/gambar', b: (
    <>
      <p className="lk-pd-note">Masalah: bila satu daftar terpotong blok Tabel/Gambar, tiap blok mulai ulang dari 1 / a. Cara menyambungkannya:</p>
      <ol>
        <li>Buat daftar di <b>blok pertama</b> seperti biasa (jangan dicentang).</li>
        <li>Di tiap blok narasi <b>lanjutan</b> (setelah tabel/gambar), buat daftar dengan <b>jenis yang sama</b>.</li>
        <li>Centang <b>“Lanjut daftar”</b> di header blok lanjutan tersebut.</li>
        <li>Nomornya langsung menyambung di editor <b>dan</b> di <b>Unduh Word</b> (1→2→3 / a→b→c) menyeberangi tabel/gambar — nomor di editor sudah sama dengan hasil Word.</li>
      </ol>
      <p className="lk-pd-note">Yang disambung: daftar sejenis <b>terakhir</b> sebelum blok itu, di bab mana pun (termasuk Kata Pengantar). Jangan centang daftar yang memang mulai baru.</p>
      <p className="lk-pd-note">Syarat: jenis daftar harus sama (angka dengan angka, huruf dengan huruf). Contoh nyata: §2.5 Instrumen Pendukung — 5 aplikasi bernomor <b>1–5</b> meski diselingi 5 gambar.</p>
    </>
  ) },
  { t: 'Tabel', b: (
    <ol>
      <li>Tambah blok <b>Tabel</b>.</li>
      <li>Baris paling atas adalah <b>kepala tabel</b> — ketik judul kolom di sana. Jumlah baris kepala (1–3) diatur di bilah alat; baris disisip/dibuang tepat di atas isi tabel.</li>
      <li>Seperti Excel: <b>seret</b> untuk memblok, panah/Tab/Enter untuk berpindah, langsung mengetik untuk menimpa, <b>F2</b>/dobel-klik untuk menyunting, <b>Esc</b> membatalkan.</li>
      <li><b>Delete</b> mengosongkan isi blok (formatnya tetap). Klik huruf kolom / nomor baris untuk memilih satu kolom/baris penuh, lalu <b>Sisip ▾ / Hapus ▾</b> (atau Ctrl+Shift+= / Ctrl+−) — sebanyak yang dipilih.</li>
      <li><b>Lebar kolom</b>: seret garis di antara huruf kolom (lebarnya tampil dalam cm); dobel-klik garis = paskan ke isi. Garis putus-putus = batas kertas.</li>
      <li><b>Menempel data dari Excel</b> didukung. Rumus (mis. <code>=A2+B2</code>) ikut bergeser saat baris/kolom disisip atau dihapus.</li>
    </ol>
  ) },
  { t: 'Gambar & Grafik', b: (
    <>
      <p className="lk-pd-note"><b>Gambar:</b></p>
      <ol>
        <li>Tambah blok <b>Gambar</b>.</li>
        <li>Unggah file gambar, atau tempel dengan <b>Ctrl+V</b>.</li>
        <li>Atur <b>Lebar (cm)</b> bila perlu. Tinggi mengikuti, kosong = otomatis. Kotak pratinjau mewakili lebar halaman.</li>
        <li>Isi caption (otomatis bernomor “Gambar N”).</li>
      </ol>
      <p className="lk-pd-note"><b>Grafik:</b></p>
      <ol>
        <li>Tambah blok <b>Grafik</b>.</li>
        <li>Pilih jenis: <b>pie / bar / line</b>.</li>
        <li>Isi data manual, atau ambil otomatis dari blok <b>Tabel</b>.</li>
        <li>Isi caption (otomatis “Grafik N”).</li>
      </ol>
    </>
  ) },
  { t: 'Pengaturan Dokumen (ikon ⚙ di dock)', b: (
    <>
      <p className="lk-pd-note">Berlaku untuk <b>seluruh dokumen</b>:</p>
      <ul>
        <li>Font, ukuran, spasi baris, indent baris pertama, dan perataan.</li>
        <li>Kata Pengantar + blok tanda tangan.</li>
        <li>Warna header tabel.</li>
        <li>Nomor halaman dan teks footer.</li>
        <li>Angka romawi (i, ii) untuk halaman depan.</li>
      </ul>
    </>
  ) },
  { t: 'Cari & Ganti, Pemisah Halaman', b: (
    <ol>
      <li><b>Cari &amp; Ganti</b> (dock, atau <b>Ctrl+H</b>) mencari di seluruh dokumen: Kata Pengantar, judul bab, narasi, judul &amp; keterangan, serta isi tabel. Klik hasilnya untuk melompat ke sana.</li>
      <li>Yang dicari isi yang <b>sudah disimpan</b>. Simpan dulu blok yang sedang disunting sebelum mengganti.</li>
      <li><b>Ganti semua</b> menyimpan keadaan sekarang ke <b>Riwayat</b> dulu, jadi bisa dipulihkan dari sana. Sel tabel tertaut, kolom No., dan hasil rumus terbaca tapi tidak diganti.</li>
      <li><b>Ctrl+Enter</b> di narasi menyisipkan <b>pemisah halaman</b>: teks sesudahnya pindah ke halaman baru di Word.</li>
    </ol>
  ) },
  { t: 'Simpan Versi & Riwayat', b: (
    <ol>
      <li><b>Simpan Versi</b> (dock) = membuat checkpoint seluruh dokumen (disimpan maks 20 terakhir + arsip Word & PDF di Drive bila tersedia) dan memperbarui berkas <b>terkini</b> di folder <i>08 Laporan Modul/LKJIP</i>; <b>Finalisasi</b> otomatis membuat versi <b>Final</b> dan menaruh Word + PDF <b>FINAL</b> di folder yang sama.</li>
      <li><b>Riwayat</b> (dock) → lihat daftar versi → <b>Pulihkan</b> untuk kembali ke versi lama.</li>
      <li>Beda dengan tombol <b>Simpan</b> di blok (hanya menyimpan 1 blok): Simpan Versi memotret seluruh dokumen.</li>
    </ol>
  ) },
  { t: 'Finalisasi & Unduh Word', b: (
    <ol>
      <li><b>Unduh Word</b> (dock) menghasilkan file .docx kapan saja.</li>
      <li>Buka di Microsoft Word → tekan <b>Ctrl+A lalu F9</b> (atau klik kanan → <b>Update Field</b>) agar Daftar Isi / Tabel / Gambar dan nomor halaman termuat.</li>
      <li><b>Finalisasi</b> mengunci dokumen menjadi status <b>FINAL</b> (tidak bisa diedit lagi) — lakukan hanya jika sudah benar-benar selesai.</li>
    </ol>
  ) },
];

// ════════════════════════════════════════════════════════════════
// Block editor — switch per tipe
// ════════════════════════════════════════════════════════════════
type NomorBlok = Map<number, NomorObjek>;
function BlockEditor({ block, readOnly, tahunDokumen, warnaKepalaTabel, onSave, onKotor, onDelete, dragHandle, tableBlocks, nomor, nomorBlok, daftarObjek, lanjutan, gaya, kabar, salinanAwal, onSalinanDipakai, onSalinanBatal }: { block: BlockNode; onKotor?: (id: number, kotor: boolean) => void; readOnly: boolean; tahunDokumen: number; warnaKepalaTabel?: string; onSave: (p: unknown) => Promise<boolean>; onDelete: () => void; dragHandle?: React.ReactNode; tableBlocks?: BlockNode[]; nomor?: NomorObjek; nomorBlok?: NomorBlok; daftarObjek?: ObjekRujukan[]; lanjutan?: LanjutanBlok; gaya?: StyleConfig; kabar?: KabarBlok[]; salinanAwal?: SalinanModul; onSalinanDipakai?: () => void; onSalinanBatal?: () => void }) {
  const [continueList, setContinueList] = useState<boolean>(block.tipe === 'NARASI' && (block.payload as { continueList?: boolean })?.continueList === true);
  const ubahLanjut = (v: boolean) => { setContinueList(v); void onSave({ ...(block.payload as object), continueList: v }); };
  const laporKotor = useCallback((kotor: boolean) => onKotor?.(block.id, kotor), [block.id, onKotor]);
  // Pindah bab melepas editornya, jadi ketikannya memang sudah tak ada lagi di layar.
  useEffect(() => () => onKotor?.(block.id, false), [block.id, onKotor]);
  // Kertas & margin dokumen (konsep kertas-margin A): satu geometri untuk penggaris, tabel, dan gambar — sama dengan Word.
  const geo = useMemo(() => geometri(gaya), [gaya]);
  return (
    <div className="lk-block">
      <div className="lk-block-head">
        <span className="lk-block-headl">{dragHandle}<span className="lk-block-tag">{block.tipe}</span>
          {nomor && <span className="lk-block-nomor">{sebutObjek(nomor)}</span>}
          {kabar?.map(k => (
            <span key={k.jenis + k.rinci} className={`lk-kabar ${k.jenis}`} data-tooltip={k.rinci} data-tooltip-pos="below">{k.label}</span>
          ))}
          {block.tipe === 'NARASI' && !readOnly && (
            <label className="lk-block-cont" data-tooltip="Lanjutkan penomoran daftar (1,2,3 / a,b,c) dari daftar sejenis terakhir sebelum blok ini — untuk daftar yang terpotong tabel/gambar" data-tooltip-pos="below">
              <input type="checkbox" checked={continueList} onChange={e => ubahLanjut(e.target.checked)} />
              Lanjut daftar
            </label>
          )}
        </span>
        {!readOnly && <button className="lk-block-del" data-tooltip="Hapus blok" data-tooltip-pos="below" onClick={onDelete}><DeleteIcon size={13} /></button>}
      </div>
      {block.tipe === 'NARASI' && (
        <TiptapNarasi initialHtml={(block.payload as { html?: string })?.html ?? ''} initialAngka={(block.payload as { angka?: Record<string, ResepAngka> })?.angka}
          tahunDokumen={tahunDokumen} readOnly={readOnly} objek={daftarObjek} lanjutan={lanjutan} continueList={continueList} onLanjutDaftar={ubahLanjut} onKotor={laporKotor}
          gaya={gaya}
          onSave={(html, angka) => onSave({ html, continueList, angka })} />
      )}
      {block.tipe === 'TABEL'  && <TabelEditor payload={block.payload} readOnly={readOnly} warnaKepala={warnaKepalaTabel} onSave={onSave} onUbah={() => laporKotor(true)} lkjip={{ tahunDokumen, TautanModal, salinanAwal, onSalinanDipakai, onSalinanBatal, lebarTulis: { tegak: geo.lebarTulis, melintang: geo.lebarTulisMelintang } }} />}
      {block.tipe === 'GAMBAR' && <GambarEditor block={block} readOnly={readOnly} onSave={onSave} onKotor={laporKotor} geo={geo} />}
      {block.tipe === 'GRAFIK' && <GrafikEditor block={block} readOnly={readOnly} onSave={onSave} onKotor={laporKotor} tableBlocks={tableBlocks ?? []} nomorBlok={nomorBlok} geo={geo} />}
    </div>
  );
}

/** Unggah satu gambar ke Drive (modul LKJIP) → id berkas, atau null bila gagal (pesan sudah ditampilkan). */
async function unggahGambar(file: File): Promise<string | null> {
  try {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('modul', 'lkjip');
    const res = await fetch('/api/upload', { method: 'POST', body: fd });
    const json = await res.json();
    if (json.ok && json.fileId) return String(json.fileId);
    toast.error(json.msg ?? 'Gagal mengunggah gambar');
  } catch { toast.error('Gagal terhubung ke server'); }
  return null;
}

/** Perataan & bingkai — dipakai blok Gambar dan Grafik (konsep pratinjau-dan-word §4.1–4.2). */
// Perubahan dikirim sebagai sebagian: dua klik cepat tidak saling menimpa lewat salinan tur milik render yang sama.
function IsianAturGambar({ atur, onUbah, readOnly, sebaris }: { atur: AturGambar; onUbah: (ubah: Partial<AturGambar>) => void; readOnly: boolean; sebaris?: boolean }) {
  const ikon: Record<RataGambar, typeof AlignLeft> = { kiri: AlignLeft, tengah: AlignCenter, kanan: AlignRight };
  return (
    <div className="lk-gbr-atur">
      <span className="lk-gbr-atur-label">Letak</span>
      {RATA_GAMBAR.map(r => {
        const Ikon = ikon[r];
        return (
          <button key={r} type="button" className={`lk-gbr-rata${atur.rata === r ? ' on' : ''}`} aria-pressed={atur.rata === r} disabled={readOnly}
            aria-label={`Rata ${r}`} data-tooltip={sebaris ? `Deretan gambar & keterangan rata ${r}` : `Gambar & keterangan rata ${r}`} data-tooltip-pos="below"
            onClick={() => onUbah({ rata: r })}><Ikon size={14} /></button>
        );
      })}
      <label className="lk-gbr-cek">
        <input type="checkbox" checked={atur.bingkai} disabled={readOnly} onChange={e => onUbah({ bingkai: e.target.checked })} />
        Bingkai garis tipis
      </label>
    </div>
  );
}

type GambarIsian = { fileId: string; ukuran: UkuranGambar; sub: string };
function GambarEditor({ block, readOnly, onSave, onKotor, geo }: { block: BlockNode; readOnly: boolean; onSave: (p: unknown) => Promise<boolean>; onKotor: (kotor: boolean) => void; geo: Geometri }) {
  const p0 = block.payload as { judul?: string; caption?: string };
  const [judul, setJudul] = useState(p0.judul ?? '');
  const [caption, setCaption] = useState(p0.caption ?? '');
  // Gambar pertama = kunci lama blok; sisanya `tambahan` (§4.3).
  const [gambar, setGambar] = useState<GambarIsian[]>(() => daftarGambar(block.payload));
  const [atur, setAtur] = useState(() => bacaAturGambar(block.payload));
  const [mengunggah, setMengunggah] = useState<number | null>(null);
  const sidikIsi = JSON.stringify({ judul, caption, gambar, atur });
  const sidikSimpan = useRef(sidikIsi);
  useEffect(() => { onKotor(sidikIsi !== sidikSimpan.current); }, [sidikIsi, onKotor]);
  const ubah = (i: number, isi: Partial<GambarIsian>) => setGambar(g => g.map((x, k) => (k === i ? { ...x, ...isi } : x)));
  const pilihBerkas = (i: number) => async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMengunggah(i);
    const id = await unggahGambar(file);
    setMengunggah(null);
    if (!id) return;
    if (i >= gambar.length) setGambar(g => [...g, { fileId: id, ukuran: TANPA_UKURAN, sub: '' }]);
    else setGambar(g => g.map((x, k) => (k === i ? { ...x, fileId: id, ukuran: lepasDariBerkas(x.ukuran) } : x)));
    toast.success('Gambar terunggah');
  };
  const simpan = async () => {
    const [pertama, ...lain] = gambar;
    const ok = await onSave({
      judul, caption, ...atur, fileId: pertama.fileId, sub: pertama.sub, ...pertama.ukuran,
      tambahan: lain.map(t => ({ fileId: t.fileId, sub: t.sub, ...t.ukuran })),
    });
    if (!ok) return;
    sidikSimpan.current = sidikIsi;
    onKotor(false);
  };
  const sebaris = gambar.length > 1;
  const lebarMaks = lebarMaksEmu(gambar.length, geo.lebarTulis);
  const { tinggiMaks } = batasGambar(geo);
  const tombolBerkas = (i: number, teks: string) => (
    <label className="lk-upbtn">
      <Upload size={14} /> {mengunggah === i ? 'Mengunggah…' : teks}
      <input type="file" accept="image/png,image/jpeg,image/gif" hidden disabled={mengunggah !== null} onChange={pilihBerkas(i)} />
    </label>
  );
  return (
    <div className="lk-gambar-ed">
      <input value={judul} readOnly={readOnly} placeholder="Judul gambar (tanpa nomor — nomor otomatis)" onChange={e => setJudul(e.target.value)} />
      <input value={caption} readOnly={readOnly} placeholder="Keterangan / caption" onChange={e => setCaption(e.target.value)} />
      <IsianAturGambar atur={atur} onUbah={u => setAtur(a => ({ ...a, ...u }))} readOnly={readOnly} sebaris={sebaris} />
      <div className={sebaris ? 'lk-gbr-sebaris' : undefined} style={sebaris ? { gridTemplateColumns: `repeat(${gambar.length}, minmax(0, 1fr))` } : undefined}>
        {gambar.map((g, i) => (
          <div key={i} className="lk-gbr-kolom">
            {!readOnly && (
              <div className="lk-gambar-up">
                {tombolBerkas(i, g.fileId ? 'Ganti gambar' : 'Pilih gambar')}
                {i > 0 && <button type="button" className="lk-gbr-lepas" onClick={() => setGambar(x => x.filter((_, k) => k !== i))}>Lepas</button>}
                {!g.fileId && <span className="lk-uphint">Belum ada gambar — placeholder di Word</span>}
              </div>
            )}
            {g.fileId && <GambarBerukuran key={`${g.fileId}-${gambar.length}`} fileId={g.fileId} ukuran={g.ukuran} onUbah={u => ubah(i, { ukuran: u })} readOnly={readOnly} alt={judul || 'Gambar'} atur={sebaris ? { ...atur, rata: 'tengah' } : atur} lebarMaks={lebarMaks} tinggiMaks={tinggiMaks} />}
            {(sebaris || g.sub) && (
              <input className="lk-gbr-sub" value={g.sub} readOnly={readOnly} maxLength={BATAS_SUB_GAMBAR} placeholder={`Teks di bawah gambar, mis. (${String.fromCharCode(97 + i)}) Rapat koordinasi`} onChange={e => ubah(i, { sub: e.target.value })} />
            )}
          </div>
        ))}
      </div>
      {!readOnly && gambar.length <= BATAS_TAMBAHAN_GAMBAR && gambar[0].fileId && (
        <div className="lk-gambar-up">
          {tombolBerkas(gambar.length, 'Tambah gambar di sampingnya')}
          <span className="lk-uphint">Sampai 3 gambar sebaris, satu nomor “Gambar n”.</span>
        </div>
      )}
      {!readOnly && <div className="lk-save-row"><PrimaButton menulis variant="primary" size="sm" iconLeft={<Save size={14} />} onClick={() => void simpan()}>Simpan</PrimaButton></div>}
    </div>
  );
}

// ── Grafik (pie/bar/line/combo, multi-seri) — recharts → PNG (html2canvas-pro) → embed Word ──
type SumberGrafik = 'manual' | 'tabel' | 'gambar';
type GrafikP = {
  judul: string; chartType: GrafikChartType; orientation?: GrafikOrientasi; stacked?: boolean;
  series?: GrafikSeries[]; source: SumberGrafik; data: GrafikDatum[]; tabelBlockId: number | null;
  labelCol: number; valueCol: number; valueCols?: number[];
  showDataLabels?: boolean; formatAngka?: GrafikFormatAngka; tampilkanJudul?: boolean;
  posisiLegenda?: GrafikPosisiLegenda; tampilkanGrid?: boolean; tampilkanLabelSumbu?: boolean;
  judulSumbuX?: string; judulSumbuY?: string;
  imageFileId: string; caption: string; tabelSidik?: string;
};

function GrafikRender({ type, data, series, orientation, stacked, showDataLabels, formatAngka, tampilkanJudul, judul, posisiLegenda, tampilkanGrid, tampilkanLabelSumbu, judulSumbuX, judulSumbuY }: {
  type: GrafikChartType; data: GrafikDatum[]; series: GrafikSeries[]; orientation: GrafikOrientasi; stacked: boolean;
  showDataLabels: boolean; formatAngka: GrafikFormatAngka; tampilkanJudul: boolean; judul: string;
  posisiLegenda: GrafikPosisiLegenda; tampilkanGrid: boolean; tampilkanLabelSumbu: boolean;
  judulSumbuX: string; judulSumbuY: string;
}) {
  const W = 520;
  const seriesAktif = normalisasiSeries(series);
  const horizontal = type === 'bar' && orientation === 'horizontal';
  const H = horizontal ? Math.max(300, 76 + data.length * 48) : 300;
  const axisTick = { fontSize: 11, fill: '#334155' };
  const rows = data.map(row => {
    const o: Record<string, string | number> = { label: row.label || '-' };
    seriesAktif.forEach((s, i) => { o[s.id] = nilaiSeri(row, s.id, i); });
    return o;
  });
  const pieData = data.map(row => ({ label: row.label || '-', value: nilaiSeri(row, seriesAktif[0].id, 0) }));
  const maxTeks = Math.max(...rows.flatMap(r => seriesAktif.map(s => formatAngkaGrafik(Number(r[s.id]) || 0, formatAngka).length)), 1);
  const sumbuLebar = Math.min(120, 14 + 7 * maxTeks);
  const legend = posisiLegenda === 'sembunyi' ? null : (
    <Legend verticalAlign={posisiLegenda === 'bawah' ? 'bottom' : 'top'} align="center" wrapperStyle={{ fontSize: 11, color: '#334155' }} />
  );
  const grid = tampilkanGrid ? <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" /> : null;
  const tick = tampilkanLabelSumbu ? axisTick : false;
  const tooltip = <RTooltip formatter={(v) => formatAngkaGrafik(Number(v), formatAngka)} />;
  const labelList = (dataKey: string) => showDataLabels ? (
    <LabelList dataKey={dataKey} position={horizontal ? 'right' : 'top'} formatter={(v) => formatAngkaGrafik(Number(v), formatAngka)} style={{ fontSize: 10, fill: '#334155' }} />
  ) : null;
  const judulEl = tampilkanJudul && judul.trim() ? <div className="lk-grafik-judul">{judul}</div> : null;
  const margin = { top: posisiLegenda === 'atas' ? 28 : 16, right: 28, left: 8, bottom: posisiLegenda === 'bawah' ? 24 : 8 };
  const labelX = tampilkanLabelSumbu && judulSumbuX.trim() ? { value: judulSumbuX, position: 'insideBottom' as const, offset: -4, fontSize: 11, fill: '#475569' } : undefined;
  const labelY = tampilkanLabelSumbu && judulSumbuY.trim() ? { value: judulSumbuY, angle: -90, position: 'insideLeft' as const, fontSize: 11, fill: '#475569' } : undefined;

  if (type === 'pie') {
    return (
      <>
        {judulEl}
        <PieChart width={W} height={H}>
          <Pie data={pieData} dataKey="value" nameKey="label" cx="50%" cy="50%" outerRadius={96}
            label={showDataLabels ? ({ name, value }) => `${name}: ${formatAngkaGrafik(Number(value), formatAngka)}` : false}>
            {pieData.map((_, i) => <Cell key={i} fill={GRAFIK_COLORS[i % GRAFIK_COLORS.length]} />)}
          </Pie>
          {tooltip}{legend}
        </PieChart>
      </>
    );
  }

  if (type === 'line') {
    return (
      <>
        {judulEl}
        <LineChart width={W} height={H} data={rows} margin={margin}>
          {grid}
          <XAxis dataKey="label" tick={tick} label={labelX} />
          <YAxis tick={tick} tickFormatter={(v) => formatAngkaGrafik(Number(v), formatAngka)} width={sumbuLebar} label={labelY} />
          {tooltip}{legend}
          {seriesAktif.map((s, i) => (
            <Line key={s.id} type="monotone" dataKey={s.id} name={s.nama} stroke={warnaSeri(s, i)} strokeWidth={2} dot={{ r: 3 }}>
              {labelList(s.id)}
            </Line>
          ))}
        </LineChart>
      </>
    );
  }

  if (type === 'combo') {
    return (
      <>
        {judulEl}
        <ComposedChart width={W} height={H} data={rows} margin={margin}>
          {grid}
          <XAxis dataKey="label" tick={tick} label={labelX} />
          <YAxis tick={tick} tickFormatter={(v) => formatAngkaGrafik(Number(v), formatAngka)} width={sumbuLebar} label={labelY} />
          {tooltip}{legend}
          {seriesAktif.map((s, i) => i === 0 ? (
            <Bar key={s.id} dataKey={s.id} name={s.nama} fill={warnaSeri(s, i)} radius={[4, 4, 0, 0]}>{labelList(s.id)}</Bar>
          ) : (
            <Line key={s.id} type="monotone" dataKey={s.id} name={s.nama} stroke={warnaSeri(s, i)} strokeWidth={2} dot={{ r: 3 }}>{labelList(s.id)}</Line>
          ))}
        </ComposedChart>
      </>
    );
  }

  return (
    <>
      {judulEl}
      <BarChart width={W} height={H} data={rows} layout={horizontal ? 'vertical' : 'horizontal'} margin={margin}>
        {grid}
        {horizontal ? (
          <>
            <XAxis type="number" tick={tick} tickFormatter={(v) => formatAngkaGrafik(Number(v), formatAngka)} label={labelX} />
            <YAxis type="category" dataKey="label" tick={tick} width={90} label={labelY} />
          </>
        ) : (
          <>
            <XAxis dataKey="label" tick={tick} label={labelX} />
            <YAxis tick={tick} tickFormatter={(v) => formatAngkaGrafik(Number(v), formatAngka)} width={sumbuLebar} label={labelY} />
          </>
        )}
        {tooltip}{legend}
        {seriesAktif.map((s, i) => (
          <Bar key={s.id} dataKey={s.id} name={s.nama} fill={warnaSeri(s, i)} stackId={stacked ? 'a' : undefined}
            radius={horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]}>
            {labelList(s.id)}
          </Bar>
        ))}
      </BarChart>
    </>
  );
}

// recharts butuh DOM → render client-only (cegah SSR; section pertama auto-terpilih saat load).
const GrafikRenderClient = dynamic(() => Promise.resolve({ default: GrafikRender }), { ssr: false });

/**
 * Isian nilai satu baris data grafik manual. `type="number"` dulu menolak ketikan bergaya Indonesia:
 * "59.182.235.000" tetap dianggap desimal (59182235), dan koma yang tak terbaca browser menghapus isinya.
 */
function IsianNilaiGrafik({ nilai, onUbah, label }: { nilai: number; onUbah: (n: number) => void; label: string }) {
  const [teks, setTeks] = useState(() => tulisNilaiGrafik(nilai));
  const fokus = useRef(false);
  // Sinkron dari induk hanya saat tidak diketik; "59.182." setengah jadi tidak boleh dirapikan di depan mata.
  useEffect(() => { if (!fokus.current) setTeks(tulisNilaiGrafik(nilai)); }, [nilai]);
  return (
    <input
      className="lk-grafik-nilai"
      placeholder="Nilai"
      aria-label={label}
      inputMode="decimal"
      value={teks}
      onFocus={() => { fokus.current = true; }}
      onChange={e => {
        const t = e.target.value;
        setTeks(t);
        const n = bacaNilaiGrafik(t);
        if (n != null) onUbah(n);
        else if (t.trim() === '') onUbah(0);
      }}
      onBlur={e => {
        fokus.current = false;
        setTeks(tulisNilaiGrafik(bacaNilaiGrafik(e.currentTarget.value) ?? nilai));
      }}
    />
  );
}

function GrafikEditor({ block, readOnly, onSave, onKotor, tableBlocks, nomorBlok, geo }: { block: BlockNode; readOnly: boolean; onSave: (p: unknown) => Promise<boolean>; onKotor: (kotor: boolean) => void; tableBlocks: BlockNode[]; nomorBlok?: NomorBlok; geo: Geometri }) {
  const p0 = block.payload as Partial<GrafikP>;
  const seriesAwal = normalisasiSeries(p0.series);
  const dataAwal: GrafikDatum[] = p0.data?.length
    ? p0.data.map(d => ({ ...d, values: d.values ?? { [seriesAwal[0].id]: Number(d.value) || 0 } }))
    : [
        { label: 'Kategori 1', value: 10, values: { [seriesAwal[0].id]: 10 } },
        { label: 'Kategori 2', value: 20, values: { [seriesAwal[0].id]: 20 } },
      ];
  const tipeAwal = p0.chartType ?? 'bar';
  const [judul, setJudul] = useState(p0.judul ?? '');
  const [caption, setCaption] = useState(p0.caption ?? '');
  const [chartType, setChartType] = useState<GrafikChartType>(tipeAwal);
  const [orientation, setOrientation] = useState<GrafikOrientasi>(p0.orientation ?? 'vertikal');
  const [stacked, setStacked] = useState(!!p0.stacked);
  const [series, setSeries] = useState<GrafikSeries[]>(seriesAwal);
  const [source, setSource] = useState<SumberGrafik>(p0.source ?? 'manual');
  const [data, setData] = useState<GrafikDatum[]>(dataAwal);
  const [tabelBlockId, setTabelBlockId] = useState<number | null>(p0.tabelBlockId ?? (tableBlocks[0]?.id ?? null));
  const [labelCol, setLabelCol] = useState(p0.labelCol ?? 0);
  const [valueCols, setValueCols] = useState<number[]>(p0.valueCols?.length ? p0.valueCols : [p0.valueCol ?? 1]);
  const [showDataLabels, setShowDataLabels] = useState(p0.showDataLabels ?? labelAngkaBawaan(tipeAwal));
  const [formatAngka, setFormatAngka] = useState<GrafikFormatAngka>(p0.formatAngka ?? 'angka');
  const [tampilkanJudul, setTampilkanJudul] = useState(!!p0.tampilkanJudul);
  const [posisiLegenda, setPosisiLegenda] = useState<GrafikPosisiLegenda>(p0.posisiLegenda ?? posisiLegendaBawaan(tipeAwal));
  const labelDiubah = useRef(false);
  const legendaDiubah = useRef(false);
  const [tampilkanGrid, setTampilkanGrid] = useState(p0.tampilkanGrid ?? true);
  const [tampilkanLabelSumbu, setTampilkanLabelSumbu] = useState(p0.tampilkanLabelSumbu ?? true);
  const [judulSumbuX, setJudulSumbuX] = useState(p0.judulSumbuX ?? '');
  const [judulSumbuY, setJudulSumbuY] = useState(p0.judulSumbuY ?? '');
  const [modeTempel, setModeTempel] = useState(false);
  const [teksTempel, setTeksTempel] = useState('');
  const [saving, setSaving] = useState(false);
  const [ukuranIsian, setUkuran] = useState(() => bacaUkuran(block.payload));
  // Grafik bersumber data digambar PRIMA: proporsinya sendiri, tinggi & potongan dari Word tidak berlaku.
  const ukuran = source === 'gambar' ? ukuranIsian : lepasDariBerkas(ukuranIsian);
  const [atur, setAtur] = useState(() => bacaAturGambar(block.payload));
  const sidikIsi = JSON.stringify({
    judul, caption, chartType, orientation, stacked, series, source, data, tabelBlockId, labelCol, valueCols,
    showDataLabels, formatAngka, tampilkanJudul, posisiLegenda, tampilkanGrid, tampilkanLabelSumbu,
    judulSumbuX, judulSumbuY, ukuran, atur,
  });
  const sidikSimpan = useRef(sidikIsi);
  useEffect(() => { onKotor(sidikIsi !== sidikSimpan.current); }, [sidikIsi, onKotor]);
  const chartRef = useRef<HTMLDivElement | null>(null);
  const fileIdRef = useRef(p0.imageFileId ?? '');
  // Sumber 'gambar' (grafik berupa gambar, mis. hasil impor Word): gambarnya dipakai apa adanya.
  const [gambarKini, setGambarKini] = useState(p0.imageFileId ?? '');
  const [mengunggah, setMengunggah] = useState(false);
  const unggahGambar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMengunggah(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('modul', 'lkjip');
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      const json = await res.json();
      if (json.ok && json.fileId) { fileIdRef.current = json.fileId; setGambarKini(json.fileId); setUkuran(lepasDariBerkas); toast.success('Gambar terunggah — tekan Simpan Grafik'); }
      else toast.error(json.message ?? json.msg ?? 'Gagal mengunggah gambar');
    } catch { toast.error('Gagal terhubung ke server'); }
    finally { setMengunggah(false); }
  };

  const selTable = tableBlocks.find(b => b.id === tabelBlockId);
  const tableKolom = ((selTable?.payload as { kolom?: string[] })?.kolom) ?? [];
  const tableRows = source === 'tabel' && selTable ? normalizeRows((selTable.payload as { rows?: unknown }).rows) : [];
  // Baris kepala (header bertingkat) bukan data — dulu ikut tergambar sebagai batang bernilai 0.
  const kepalaGrafik = Math.max(0, Math.min(Number((selTable?.payload as { headerRows?: number })?.headerRows) || 0, tableRows.length));
  const hasilTabel = source === 'tabel' && selTable
    ? bangunDataTabel(tableRows, kepalaGrafik, labelCol, valueCols, tableKolom)
    : null;
  const seriesAktif = source === 'manual' ? normalisasiSeries(series) : (hasilTabel?.series ?? normalisasiSeries(series));
  const chartData: GrafikDatum[] = source === 'manual'
    ? data.map(d => {
        const values: Record<string, number> = {};
        seriesAktif.forEach((s, i) => { values[s.id] = nilaiSeri(d, s.id, i); });
        return { label: d.label || '-', value: values[seriesAktif[0].id] ?? 0, values };
      }).filter(d => d.label !== '-' || Object.values(d.values ?? {}).some(v => v !== 0))
    : (hasilTabel?.data ?? []);

  const addRow = () => setData(d => [...d, {
    label: `Kategori ${d.length + 1}`, value: 0,
    values: Object.fromEntries(seriesAktif.map(s => [s.id, 0])),
  }]);
  const delRow = (i: number) => setData(d => (d.length > 1 ? d.filter((_, j) => j !== i) : d));
  const setRow = (i: number, ubah: Partial<GrafikDatum>) =>
    setData(d => d.map((row, j) => (j === i ? { ...row, ...ubah } : row)));
  const setNilai = (i: number, seriesId: string, v: number) =>
    setData(d => d.map((row, j) => (j === i ? {
      ...row,
      value: seriesId === seriesAktif[0]?.id ? v : row.value,
      values: { ...(row.values ?? {}), [seriesId]: v },
    } : row)));
  const pindahBaris = (i: number, arah: -1 | 1) => setData(d => {
    const j = i + arah;
    if (j < 0 || j >= d.length) return d;
    const c = [...d];
    [c[i], c[j]] = [c[j], c[i]];
    return c;
  });
  const setSeri = (i: number, ubah: Partial<GrafikSeries>) =>
    setSeries(s => s.map((x, j) => (j === i ? { ...x, ...ubah } : x)));
  const tambahSeri = () => setSeries(s => (s.length >= 8 ? s : [...s, { id: idSeriBaru(s), nama: `Seri ${s.length + 1}`, warna: '' }]));
  const hapusSeri = (i: number) => setSeries(s => (s.length > 1 ? s.filter((_, j) => j !== i) : s));
  const terapkanTempel = () => {
    const hasil = parseTempelGrafik(teksTempel, series);
    if (!hasil) { toast.error('Data tempel tidak terbaca'); return; }
    setSeries(hasil.series);
    setData(hasil.data);
    setTeksTempel('');
    setModeTempel(false);
    toast.success(`${hasil.data.length} baris dan ${hasil.series.length} seri diterapkan`);
  };
  const terapkanTemplat = (kunci: string) => {
    if (!kunci || !(kunci in TEMPLAT_GRAFIK)) return;
    const t = TEMPLAT_GRAFIK[kunci as keyof typeof TEMPLAT_GRAFIK];
    labelDiubah.current = true;
    legendaDiubah.current = true;
    setJudul(t.judul);
    setChartType(t.chartType);
    setOrientation(t.orientation);
    setStacked(t.stacked);
    setSeries(t.series.map(s => ({ ...s })));
    setData(t.data.map(d => ({ label: d.label, value: d.value, values: { ...(d.values ?? {}) } })));
    setShowDataLabels(t.showDataLabels);
    setFormatAngka(t.formatAngka);
    setTampilkanJudul(t.tampilkanJudul);
    setPosisiLegenda(t.posisiLegenda);
    setTampilkanGrid(t.tampilkanGrid);
    setTampilkanLabelSumbu(t.tampilkanLabelSumbu);
    setJudulSumbuX(t.judulSumbuX);
    setJudulSumbuY(t.judulSumbuY);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      let imageFileId = fileIdRef.current;
      const el = chartRef.current?.querySelector('.lk-grafik-canvas') as HTMLElement | null;
      if (source !== 'gambar' && el && chartData.length) {
        try {
          const html2canvas = (await import('html2canvas-pro')).default;
          const canvas = await html2canvas(el, { backgroundColor: '#ffffff', scale: 2 });
          const blob = await new Promise<Blob | null>(res => canvas.toBlob(b => res(b), 'image/png'));
          if (blob) {
            const fd = new FormData();
            fd.append('file', new File([blob], 'grafik.png', { type: 'image/png' }));
            fd.append('modul', 'lkjip');
            const res = await fetch('/api/upload', { method: 'POST', body: fd });
            const j = await res.json();
            if (j.ok && j.fileId) { imageFileId = j.fileId; fileIdRef.current = j.fileId; }
            else toast.error(j.msg ?? 'Gagal render grafik ke gambar');
          }
        } catch { toast.error('Gagal membuat gambar grafik'); }
      }
      const ok = await onSave({
        judul, chartType, orientation, stacked, series: seriesAktif, source,
        data: source === 'manual' ? chartData : data, tabelBlockId, labelCol,
        valueCol: valueCols[0] ?? 1, valueCols, showDataLabels, formatAngka, tampilkanJudul,
        posisiLegenda, tampilkanGrid, tampilkanLabelSumbu, judulSumbuX, judulSumbuY,
        imageFileId, caption,
        tabelSidik: source === 'tabel' ? sidikGrafik(chartData) : '', ...ukuran, ...atur,
      });
      if (!ok) return;
      sidikSimpan.current = sidikIsi;
      onKotor(false);
    } finally { setSaving(false); }
  };
  // Gambar di Word dibuat saat Simpan — kalau data tabelnya berubah sesudahnya (mis. tabel tertaut
  // diperbarui), gambar itu basi walau pratinjau di sini sudah ikut berubah.
  const gambarBasi = source === 'tabel' && !!p0.imageFileId && !!p0.tabelSidik
    && p0.source === 'tabel' && p0.tabelBlockId === tabelBlockId && p0.tabelSidik !== sidikGrafik(chartData);

  return (
    <div className="lk-grafik-ed">
      <input className="lk-tabel-judul" value={judul} readOnly={readOnly} placeholder="Judul grafik (tanpa nomor — nomor otomatis)" onChange={e => setJudul(e.target.value)} />
      {gambarBasi && (
        <div className="lk-grafik-basi">
          Data tabelnya sudah berubah sejak grafik ini disimpan — gambar di Word masih memakai data lama.
          {!readOnly && ' Tekan Simpan pada grafik ini untuk menggambar ulang.'}
        </div>
      )}
      {!readOnly && (
        <div className="lk-grafik-tools">
          {source !== 'gambar' && (
            <>
              <label>Jenis
                <select value={chartType} onChange={e => {
                  const t = e.target.value as GrafikChartType;
                  setChartType(t);
                  if (p0.showDataLabels === undefined && !labelDiubah.current) setShowDataLabels(labelAngkaBawaan(t));
                  if (p0.posisiLegenda === undefined && !legendaDiubah.current) setPosisiLegenda(posisiLegendaBawaan(t));
                }}>
                  <option value="bar">Bar / Kolom</option><option value="line">Line / Garis</option>
                  <option value="pie">Pie / Donat</option><option value="combo">Kombinasi (bar + garis)</option>
                </select>
              </label>
              {chartType === 'bar' && (
                <label>Orientasi
                  <select value={orientation} onChange={e => setOrientation(e.target.value as GrafikOrientasi)}>
                    <option value="vertikal">Vertikal</option><option value="horizontal">Horizontal</option>
                  </select>
                </label>
              )}
              {chartType === 'bar' && seriesAktif.length > 1 && (
                <label className="lk-grafik-cek"><input type="checkbox" checked={stacked} onChange={e => setStacked(e.target.checked)} /> Tumpuk</label>
              )}
              <label className="lk-grafik-cek"><input type="checkbox" checked={showDataLabels} onChange={e => { labelDiubah.current = true; setShowDataLabels(e.target.checked); }} /> Label angka</label>
              <label>Format
                <select value={formatAngka} onChange={e => setFormatAngka(e.target.value as GrafikFormatAngka)}>
                  <option value="angka">Angka</option><option value="desimal">2 desimal</option>
                  <option value="rupiah">Rupiah</option><option value="persen">Persen</option><option value="ringkas">Ringkas (rb/jt)</option>
                </select>
              </label>
              <label className="lk-grafik-cek"><input type="checkbox" checked={tampilkanJudul} onChange={e => setTampilkanJudul(e.target.checked)} /> Judul di grafik</label>
              <label>Legenda
                <select value={posisiLegenda} onChange={e => { legendaDiubah.current = true; setPosisiLegenda(e.target.value as GrafikPosisiLegenda); }}>
                  <option value="atas">Atas</option><option value="bawah">Bawah</option><option value="sembunyi">Sembunyi</option>
                </select>
              </label>
              <label className="lk-grafik-cek"><input type="checkbox" checked={tampilkanGrid} onChange={e => setTampilkanGrid(e.target.checked)} /> Grid</label>
              <label className="lk-grafik-cek"><input type="checkbox" checked={tampilkanLabelSumbu} onChange={e => setTampilkanLabelSumbu(e.target.checked)} /> Label sumbu</label>
              {tampilkanLabelSumbu && (
                <>
                  <label>Judul X<input className="lk-grafik-teks" value={judulSumbuX} onChange={e => setJudulSumbuX(e.target.value)} /></label>
                  <label>Judul Y<input className="lk-grafik-teks" value={judulSumbuY} onChange={e => setJudulSumbuY(e.target.value)} /></label>
                </>
              )}
            </>
          )}
          <label>Sumber
            <select value={source} onChange={e => setSource(e.target.value as SumberGrafik)}>
              <option value="manual">Data manual</option>
              <option value="tabel" disabled={tableBlocks.length === 0}>Dari blok tabel</option>
              <option value="gambar">Gambar (unggah / dari Word)</option>
            </select>
          </label>
          {source === 'gambar' && (
            <label className="lk-upbtn">
              <Upload size={14} /> {mengunggah ? 'Mengunggah…' : (gambarKini ? 'Ganti gambar' : 'Pilih gambar')}
              <input type="file" accept="image/png,image/jpeg,image/gif" hidden disabled={mengunggah} onChange={unggahGambar} />
            </label>
          )}
          {source === 'tabel' && tableBlocks.length > 0 && (
            <>
              <label>Tabel
                <select value={tabelBlockId ?? ''} onChange={e => { setTabelBlockId(e.target.value ? Number(e.target.value) : null); setValueCols([1]); }}>
                  {tableBlocks.map((b, i) => {
                    const judul = (b.payload as { judul?: string })?.judul;
                    const label = `Tabel ${nomorBlok?.get(b.id)?.label ?? i + 1}`;
                    return <option key={b.id} value={b.id}>{judul ? `${label} · ${judul}` : label}</option>;
                  })}
                </select>
              </label>
              <label>Label
                <select value={labelCol} onChange={e => setLabelCol(Number(e.target.value))}>{tableKolom.map((k, i) => <option key={i} value={i}>{k || `Kolom ${i + 1}`}</option>)}</select>
              </label>
              <div className="lk-grafik-kolom">
                <span>Nilai</span>
                {tableKolom.map((k, i) => (
                  <label key={i} className="lk-grafik-cek">
                    <input type="checkbox" checked={valueCols.includes(i)} onChange={e => setValueCols(v => {
                      if (e.target.checked) return [...new Set([...v, i])].sort((a, b) => a - b);
                      return v.length > 1 ? v.filter(x => x !== i) : v;
                    })} />
                    {k || `Kolom ${i + 1}`}
                  </label>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {!readOnly && source === 'manual' && (
        <>
          <div className="lk-grafik-tools">
            <label>Templat
              <select value="" onChange={e => terapkanTemplat(e.target.value)}>
                <option value="">Pilih templat…</option>
                <option value="anggaran-realisasi">Anggaran vs Realisasi (bar horizontal)</option>
                <option value="bulan">Realisasi per Bulan (garis)</option>
              </select>
            </label>
            <button className="lk-grafik-add" onClick={() => setModeTempel(v => !v)}>Tempel dari Excel</button>
          </div>
          {modeTempel && (
            <div className="lk-grafik-tempel">
              <textarea rows={4} value={teksTempel} onChange={e => setTeksTempel(e.target.value)}
                placeholder="Tempel kolom dari Excel: kolom pertama label, kolom berikutnya nilai seri. Baris pertama boleh nama seri." />
              <div>
                <button className="lk-grafik-add" onClick={terapkanTempel}>Terapkan</button>
                <button className="lk-grafik-add" onClick={() => { setModeTempel(false); setTeksTempel(''); }}>Batal</button>
              </div>
            </div>
          )}
          <div className="lk-grafik-series">
            {series.map((s, i) => (
              <div key={s.id} className="lk-grafik-seri">
                <input value={s.nama} placeholder={`Nama seri ${i + 1}`} aria-label={`Nama seri ${i + 1}`} onChange={e => setSeri(i, { nama: e.target.value })} />
                <input type="color" value={warnaSeri(s, i)} aria-label={`Warna seri ${s.nama || i + 1}`} onChange={e => setSeri(i, { warna: e.target.value })} />
                <button data-tooltip="Hapus seri" data-tooltip-pos="below" onClick={() => hapusSeri(i)} disabled={series.length <= 1}>×</button>
              </div>
            ))}
            <button className="lk-grafik-add" onClick={tambahSeri} disabled={series.length >= 8}>+ Seri</button>
          </div>
          <div className="lk-grafik-data">
            {data.map((row, i) => (
              <div key={i} className="lk-grafik-row">
                <input placeholder="Label" value={row.label} onChange={e => setRow(i, { label: e.target.value })} />
                {seriesAktif.map((s, j) => (
                  <IsianNilaiGrafik key={s.id} nilai={nilaiSeri(row, s.id, j)} onUbah={v => setNilai(i, s.id, v)} label={`Nilai ${s.nama} ${row.label || `baris ${i + 1}`}`} />
                ))}
                <button className="urut" data-tooltip="Naikkan baris" data-tooltip-pos="below" onClick={() => pindahBaris(i, -1)} disabled={i === 0} aria-label="Naikkan baris"><ChevronUp size={13} /></button>
                <button className="urut" data-tooltip="Turunkan baris" data-tooltip-pos="below" onClick={() => pindahBaris(i, 1)} disabled={i === data.length - 1} aria-label="Turunkan baris"><ChevronDown size={13} /></button>
                <button data-tooltip="Hapus baris" data-tooltip-pos="below" onClick={() => delRow(i)} disabled={data.length <= 1} aria-label="Hapus baris">×</button>
              </div>
            ))}
            <button className="lk-grafik-add" onClick={addRow}>+ Baris data</button>
          </div>
        </>
      )}

      <IsianAturGambar atur={atur} onUbah={u => setAtur(a => ({ ...a, ...u }))} readOnly={readOnly} />
      {source === 'gambar' && gambarKini
        ? <GambarBerukuran key={gambarKini} fileId={gambarKini} ukuran={ukuran} onUbah={setUkuran} readOnly={readOnly} alt={judul || 'Grafik'} atur={atur} {...batasGambar(geo)} />
        : (
          <>
            <div className="lk-grafik-preview" ref={chartRef} style={{ justifyContent: atur.rata === 'kiri' ? 'flex-start' : atur.rata === 'kanan' ? 'flex-end' : 'center' }}>
              {source === 'gambar'
                ? <div className="lk-grafik-empty">Belum ada gambar — pilih gambar, atau ganti Sumber ke data manual / blok tabel.</div>
                : chartData.length === 0
                  ? <div className="lk-grafik-empty">Belum ada data untuk grafik.</div>
                  // Garis bingkai di pembungkus, bukan di kanvas: kanvas itu yang difoto jadi gambar Word, bingkainya ditulis Word sendiri.
                  : <div className={atur.bingkai ? 'lk-gbr-garis' : undefined}><div className="lk-grafik-canvas"><GrafikRenderClient type={chartType} data={chartData} series={seriesAktif} orientation={orientation} stacked={stacked} showDataLabels={showDataLabels} formatAngka={formatAngka} tampilkanJudul={tampilkanJudul} judul={judul} posisiLegenda={posisiLegenda} tampilkanGrid={tampilkanGrid} tampilkanLabelSumbu={tampilkanLabelSumbu} judulSumbuX={judulSumbuX} judulSumbuY={judulSumbuY} /></div></div>}
            </div>
            {source !== 'gambar' && !readOnly && <IsianLebar ukuran={ukuran} onUbah={setUkuran} alami={null} readOnly={readOnly} petunjuk="Tinggi mengikuti grafik. Kosong = otomatis." {...batasGambar(geo)} />}
          </>
        )}
      {source === 'gambar' && !readOnly && (
        <div className="lk-uphint">Grafik ini berupa gambar. Untuk grafik yang ikut berubah bersama angkanya, ganti Sumber ke Dari blok tabel lalu Simpan Grafik.</div>
      )}

      {!readOnly && (
        <>
          <input className="lk-tabel-judul" value={caption} placeholder="Keterangan / caption (opsional)" onChange={e => setCaption(e.target.value)} />
          <div className="lk-save-row">
            <PrimaButton menulis variant="primary" size="sm" iconLeft={<Save size={14} />} disabled={saving} onClick={handleSave}>{saving ? 'Menyimpan…' : 'Simpan Grafik'}</PrimaButton>
          </div>
        </>
      )}
    </div>
  );
}

// Konversi kata pengantar: HTML <p> ↔ teks polos (1 paragraf per baris) untuk textarea.
function kpHtmlToText(h: string): string {
  return (h || '').replace(/<\/p>\s*<p[^>]*>/gi, '\n').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim();
}
function kpTextToHtml(t: string): string {
  return t.split(/\n+/).map(l => l.trim()).filter(Boolean).map(l => `<p>${l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`).join('');
}

const ED_CSS = `
  .lk-ed-body { min-height: 100vh; background: #020F1C; color: #E6F1FB; font-family: 'Inter', ui-sans-serif, system-ui, sans-serif; display: flex; flex-direction: column; }
  .lk-izin-baca { flex-shrink: 0; margin: 12px 18px 0; padding: 9px 14px; border-left: 3px solid #BA7517; border-radius: 6px; background: rgba(186,117,23,.12); color: #FAC775; font-size: 13px; }
  .lk-ed-top { position: sticky; top: 0; z-index: 20; display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 9px 18px; min-height: 56px; background: rgba(4,44,83,0.92); backdrop-filter: blur(16px); border-bottom: 1px solid #0C447C; }
  .lk-ed-title { display: inline-flex; align-items: center; gap: 9px; font-weight: 700; font-size: 14px; min-width: 0; }
  .lk-ed-judul { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 48vw; }
  .lk-ed-topright { display: flex; align-items: center; gap: 12px; flex-shrink: 0; }
  .lk-badge { font-size: 10px; font-weight: 800; letter-spacing: .08em; padding: 2px 8px; border-radius: 99px; flex-shrink: 0; }
  .lk-badge.draft { background: rgba(124,92,252,0.16); color: #B9A6FF; border: 1px solid rgba(124,92,252,0.4); }
  .lk-badge.final { background: rgba(29,158,117,0.16); color: #7BE0BD; border: 1px solid rgba(29,158,117,0.4); }
  .lk-ed-grid { flex: 1; display: grid; grid-template-columns: 320px 1fr; min-height: 0; }

  .lk-tree { border-right: 1px solid #0C447C; display: flex; flex-direction: column; min-height: 0; background: #02152a; }
  .lk-tree-head { padding: 12px 14px; font-size: 11px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; color: #85B7EB; border-bottom: 1px solid #0C447C; }
  .lk-tree-list { flex: 1; overflow-y: auto; padding: 6px 0 100px; }
  .lk-node { display: flex; align-items: center; gap: 6px; padding: 6px 10px 6px 8px; font-size: 12.5px; cursor: pointer; border-left: 2px solid transparent; }
  .lk-node:hover { background: rgba(255,255,255,0.04); }
  .lk-node.active { background: rgba(124,92,252,0.12); border-left-color: #7C5CFC; }
  .lk-node-num { font-family: 'JetBrains Mono', monospace; font-size: 11px; color: #EF9F27; font-weight: 700; flex-shrink: 0; }
  .lk-node-judul { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #D6E6F7; }
  .lk-lock { color: #85B7EB; flex-shrink: 0; }
  .lk-node-dot { font-size: 9px; color: #5E8BBE; flex-shrink: 0; }
  .lk-node-lock { display: inline-flex; flex-shrink: 0; color: #85B7EB; opacity: .75; }
  .lk-node-kebab { background: none; border: none; color: #85B7EB; cursor: pointer; padding: 4px; border-radius: 6px; display: inline-flex; flex-shrink: 0; opacity: .42; transition: opacity .15s, background .15s, color .15s; }
  .lk-node:hover .lk-node-kebab, .lk-node.active .lk-node-kebab { opacity: 1; }
  .lk-node-kebab:hover { background: rgba(124,92,252,0.22); color: #C9BCFF; opacity: 1; }

${TABEL_CSS}
  .lk-tree-foot { padding: 10px 12px; border-top: 1px solid #0C447C; }

  .lk-editor { overflow-y: auto; padding: 22px 26px 120px; min-height: 0; }
  .lk-editor-empty, .lk-noblock { color: #85B7EB; padding: 40px 0; text-align: center; }
  .lk-editor-head { font-size: 17px; font-weight: 800; margin-bottom: 18px; padding-bottom: 12px; border-bottom: 1px solid #0C447C; }
  .lk-editor-num { font-family: 'JetBrains Mono', monospace; color: #EF9F27; margin-right: 8px; }

  .lk-block { background: #042C53; border: 1px solid #0C447C; border-radius: 10px; padding: 12px 14px; margin-bottom: 16px; }
  .lk-block-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
  .lk-block-tag { font-size: 10px; font-weight: 800; letter-spacing: .1em; color: #85B7EB; }
  .lk-block-del { background: none; border: none; color: #85B7EB; cursor: pointer; padding: 3px; }
  .lk-block-del:hover { color: #FCA5A5; }
  .lk-block-headl { display: inline-flex; align-items: center; gap: 8px; }
  .lk-block-cont { display: inline-flex; align-items: center; gap: 4px; font-size: 10.5px; font-weight: 600; color: #B5D4F4; cursor: pointer; user-select: none; }
  .lk-block-cont input { accent-color: #7C5CFC; cursor: pointer; margin: 0; }
  [data-theme="light"] .lk-block-cont { color: #4B5563; }

  .lk-panduan { width: 760px; max-width: 94vw; max-height: 88vh; display: flex; flex-direction: column; }
  .lk-panduan h3 { flex: 0 0 auto; }
  .lk-panduan > .lk-hint { flex: 0 0 auto; }
  .lk-panduan .lk-modal-actions { flex: 0 0 auto; margin-top: 14px; }
  .lk-panduan .lk-pd-list { display: flex; flex-direction: column; gap: 7px; flex: 1 1 auto; min-height: 0; overflow-y: auto; padding-right: 6px; }
  .lk-pd-item { border: 1px solid #0C447C; border-radius: 8px; background: #020F1C; overflow: hidden; flex: 0 0 auto; }
  .lk-pd-item > summary { list-style: none; cursor: pointer; display: flex; align-items: center; gap: 9px; padding: 11px 13px; font-size: 13px; font-weight: 700; color: #E6F1FB; user-select: none; }
  .lk-pd-item > summary::-webkit-details-marker { display: none; }
  .lk-pd-item > summary:hover { background: rgba(124,92,252,0.10); }
  .lk-pd-no { display: inline-flex; align-items: center; justify-content: center; width: 21px; height: 21px; border-radius: 50%; background: #7C5CFC; color: #fff; font-size: 11px; font-weight: 800; flex: 0 0 auto; }
  .lk-pd-item[open] > summary { border-bottom: 1px solid #0C447C; color: #C9BCFF; }
  .lk-pd-body { padding: 10px 16px 14px 44px; font-size: 12.5px; line-height: 1.7; color: #B5D4F4; }
  .lk-pd-body ol, .lk-pd-body ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 5px; }
  .lk-pd-body ol { list-style: decimal; }
  .lk-pd-body ul { list-style: disc; }
  .lk-pd-body li { padding-left: 2px; }
  .lk-pd-body li::marker { color: #7C5CFC; font-weight: 700; }
  .lk-pd-note { margin: 0 0 7px; }
  .lk-pd-body ol + .lk-pd-note, .lk-pd-body ul + .lk-pd-note { margin-top: 9px; }
  .lk-pd-body b { color: #E6F1FB; font-weight: 700; }
  [data-theme="light"] .lk-pd-item { border-color: rgba(0,0,0,.12); background: #F9FAFB; }
  [data-theme="light"] .lk-pd-item > summary { color: #111827; }
  [data-theme="light"] .lk-pd-item[open] > summary { border-color: rgba(0,0,0,.10); color: #6D28D9; }
  [data-theme="light"] .lk-pd-body { color: #4B5563; }
  [data-theme="light"] .lk-pd-body b { color: #111827; }
  .lk-block-grip { background: none; border: none; color: #5E8BBE; cursor: grab; padding: 2px; display: inline-flex; }
  .lk-block-grip:active { cursor: grabbing; }
  .lk-block-grip:hover { color: #B5D4F4; }
  .lk-block-wrap { border-radius: 10px; transition: box-shadow .12s; }
  .lk-block-wrap.dragging { opacity: .45; }
  .lk-block-wrap.dragmode:not(.dragging):hover { box-shadow: 0 0 0 2px #7C5CFC; }

  .lk-narasi { width: 100%; background: #020F1C; border: 1px solid #0C447C; border-radius: 6px; color: #E6F1FB; padding: 10px 12px; font-family: inherit; font-size: 13.5px; line-height: 1.6; resize: vertical; }
  .lk-narasi:focus { outline: none; border-color: #185FA5; }
  .lk-save-row { margin-top: 10px; display: flex; justify-content: flex-end; }

  .lk-tabel-judul { width: 100%; background: #020F1C; border: 1px solid #0C447C; border-radius: 6px; color: #E6F1FB; padding: 8px 10px; font-size: 13px; font-weight: 600; margin-bottom: 10px; }
  .lk-sf-divider { margin: 16px 0 8px; font-size: 12px; font-weight: 800; letter-spacing: .03em; color: #85B7EB; border-top: 1px solid #0C447C; padding-top: 12px; }
  .lk-kp-text { width: 100%; background: #020F1C; border: 1px solid #0C447C; border-radius: 6px; color: #E6F1FB; padding: 8px 10px; font-size: 13px; font-family: inherit; line-height: 1.55; resize: vertical; }
  .lk-kp-text:focus { outline: none; border-color: #185FA5; }
  .lk-sf-full { display: flex; flex-direction: column; gap: 5px; margin-top: 10px; font-size: 12px; color: #85B7EB; }
  [data-theme="light"] .lk-kp-text { background: #FFFFFF; border-color: rgba(0,0,0,.15); color: #0F0F12; }
  [data-theme="light"] .lk-sf-divider { color: #6B7280; border-color: rgba(0,0,0,.12); }
  .lk-gambar-up { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .lk-upbtn { display: inline-flex; align-items: center; gap: 6px; padding: 7px 12px; background: rgba(124,92,252,0.16); border: 1px solid rgba(124,92,252,0.5); color: #B9A6FF; border-radius: 7px; cursor: pointer; font-size: 12px; font-weight: 700; }
  .lk-upbtn:hover { filter: brightness(1.12); }
  .lk-upok { color: #7BE0BD; font-size: 12px; }
  .lk-uphint { color: #85B7EB; font-size: 12px; }
  .lk-grafik-ed { display: flex; flex-direction: column; gap: 10px; }
  .lk-grafik-tools { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; padding: 8px; background: rgba(255,255,255,0.03); border: 1px solid #0C447C; border-radius: 8px; }
  .lk-grafik-tools label { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; color: #85B7EB; font-weight: 600; }
  .lk-grafik-tools select { background: #020F1C; color: #E6F1FB; border: 1px solid #0C447C; border-radius: 6px; font-size: 12px; padding: 4px 6px; }
  .lk-grafik-data { display: flex; flex-direction: column; gap: 6px; max-width: 680px; }
  .lk-grafik-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .lk-grafik-row input { background: #020F1C; border: 1px solid #0C447C; border-radius: 6px; color: #E6F1FB; padding: 6px 8px; font-size: 12.5px; }
  .lk-grafik-row input:first-child { flex: 1; min-width: 110px; }
  .lk-grafik-row input.lk-grafik-nilai { width: 96px; flex: 0 0 96px; font-family: 'JetBrains Mono', monospace; }
  .lk-grafik-row input:focus { outline: none; border-color: #185FA5; }
  .lk-grafik-row button { background: none; border: none; color: #FCA5A5; cursor: pointer; font-size: 16px; line-height: 1; padding: 2px 6px; }
  .lk-grafik-row button.urut { color: #85B7EB; font-size: 12px; }
  .lk-grafik-row button:disabled { opacity: .35; cursor: not-allowed; }
  .lk-grafik-series { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .lk-grafik-seri { display: inline-flex; align-items: center; gap: 5px; padding: 4px 6px; border: 1px solid #0C447C; border-radius: 7px; background: rgba(255,255,255,0.03); }
  .lk-grafik-seri input:not([type=color]) { background: #020F1C; border: 1px solid #0C447C; border-radius: 5px; color: #E6F1FB; padding: 4px 6px; font-size: 12px; width: 120px; }
  .lk-grafik-seri input[type=color] { width: 26px; height: 24px; padding: 0; border: 1px solid #0C447C; border-radius: 5px; background: transparent; cursor: pointer; }
  .lk-grafik-seri button { background: none; border: none; color: #FCA5A5; cursor: pointer; font-size: 15px; line-height: 1; padding: 0 2px; }
  .lk-grafik-seri button:disabled { opacity: .35; cursor: not-allowed; }
  .lk-grafik-kolom { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 11.5px; color: #85B7EB; font-weight: 600; }
  .lk-grafik-cek { display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px; color: #85B7EB; font-weight: 600; cursor: pointer; }
  .lk-grafik-cek input { accent-color: #7C5CFC; }
  .lk-grafik-tools input.lk-grafik-teks { background: #020F1C; color: #E6F1FB; border: 1px solid #0C447C; border-radius: 6px; font-size: 12px; padding: 4px 6px; width: 110px; }
  .lk-grafik-tempel { display: flex; flex-direction: column; gap: 6px; max-width: 680px; }
  .lk-grafik-tempel textarea { background: #020F1C; border: 1px solid #0C447C; border-radius: 6px; color: #E6F1FB; padding: 8px; font: inherit; font-size: 12.5px; resize: vertical; }
  .lk-grafik-tempel textarea:focus { outline: none; border-color: #185FA5; }
  .lk-grafik-tempel > div { display: flex; gap: 6px; }
  .lk-grafik-judul { font-size: 13px; font-weight: 700; color: #0F172A; text-align: center; padding: 2px 4px 6px; }
  .lk-grafik-add { align-self: flex-start; background: rgba(255,255,255,0.05); border: 1px solid #0C447C; color: #B5D4F4; padding: 5px 12px; border-radius: 6px; cursor: pointer; font-size: 12px; }
  .lk-grafik-add:hover { border-color: #185FA5; color: #E6F1FB; }
  .lk-grafik-preview { display: flex; justify-content: center; padding: 10px; background: rgba(255,255,255,0.02); border: 1px solid #0C447C; border-radius: 8px; }
  .lk-grafik-canvas { background: #ffffff; border-radius: 6px; padding: 8px; }
  .lk-grafik-empty { color: #85B7EB; font-size: 12.5px; padding: 40px; text-align: center; }
  .lk-ab.grafik { color: #14B8A6; border-color: #14B8A6; }
  .lk-ab.tempel { color: #85B7EB; border-color: #85B7EB; }
  .lk-tempel-tangkap { width: 100%; min-height: 110px; resize: none; border: 2px dashed #85B7EB; border-radius: 10px; background: transparent;
    color: #E6F1FB; padding: 14px; font: inherit; font-size: 13px; text-align: center; }
  .lk-tempel-tangkap:focus { outline: none; border-color: #EF9F27; }
  [data-theme="light"] .lk-tempel-tangkap { color: #0F0F12; }
  [data-theme="light"] .lk-grafik-tools, [data-theme="light"] .lk-grafik-preview { background: #F9FAFB; border-color: rgba(0,0,0,.12); }
  [data-theme="light"] .lk-grafik-tools select, [data-theme="light"] .lk-grafik-row input, [data-theme="light"] .lk-grafik-seri input:not([type=color]), [data-theme="light"] .lk-grafik-tools input.lk-grafik-teks, [data-theme="light"] .lk-grafik-tempel textarea { background: #FFFFFF; border-color: rgba(0,0,0,.15); color: #0F0F12; }
  [data-theme="light"] .lk-grafik-add { background: #FFFFFF; border-color: rgba(0,0,0,.15); color: #374151; }
  [data-theme="light"] .lk-grafik-seri { background: #F9FAFB; border-color: rgba(0,0,0,.12); }
  .lk-grafik-basi { padding: 7px 10px; border-radius: 8px; font-size: 11.5px; line-height: 1.5; background: rgba(239,159,39,0.12); border: 1px solid #EF9F27; color: #FBBF24; }
  [data-theme="light"] .lk-grafik-basi { color: #B45309; }
  .lk-block-nomor { font-size: 11px; font-weight: 700; color: #E6F1FB; }
  .lk-kabar { font-size: 10.5px; font-weight: 700; padding: 2px 8px; border-radius: 999px; cursor: help; white-space: nowrap; }
  .lk-kabar.berubah { background: rgba(239,159,39,.16); color: #FBBF24; border: 1px solid rgba(239,159,39,.45); }
  .lk-kabar.info { background: rgba(133,183,235,.14); color: #85B7EB; border: 1px solid rgba(133,183,235,.4); }
  [data-theme="light"] .lk-kabar.berubah { background: #FFFBEB; color: #B45309; border-color: #F59E0B; }
  [data-theme="light"] .lk-kabar.info { background: #EFF6FF; color: #185FA5; border-color: #85B7EB; }
  .lk-periksa-kabar { font-size: 11.5px; color: #85B7EB; }
  [data-theme="light"] .lk-periksa-kabar { color: #185FA5; }
  .lk-block-wrap.sorot { box-shadow: 0 0 0 2px #7C5CFC; }
  .lk-periksa { list-style: none; margin: 0 0 16px; padding: 0; display: flex; flex-direction: column; gap: 8px; max-height: 52vh; overflow-y: auto; }
  .lk-periksa li { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 12px; background: #020F1C; border: 1px solid #0C447C; border-left-width: 3px; border-radius: 8px; }
  .lk-periksa li.sama { border-left-color: #1D9E75; }
  .lk-periksa li.berubah { border-left-color: #EF9F27; }
  .lk-periksa li.gagal { border-left-color: #E24B4A; }
  .lk-periksa-info { display: flex; flex-direction: column; gap: 3px; min-width: 0; font-size: 12px; color: #85B7EB; }
  .lk-periksa-info b { color: #E6F1FB; font-size: 13px; }
  .lk-periksa li.sama .lk-periksa-status { color: #7BE0BD; }
  .lk-periksa li.berubah .lk-periksa-status { color: #FBBF24; }
  .lk-periksa li.gagal .lk-periksa-status { color: #FCA5A5; }
  .lk-periksa button { flex-shrink: 0; background: rgba(255,255,255,0.05); border: 1px solid #0C447C; color: #B5D4F4; padding: 5px 12px; border-radius: 6px; cursor: pointer; font-size: 12px; }
  .lk-periksa button:hover { border-color: #185FA5; color: #E6F1FB; }
  [data-theme="light"] .lk-periksa li { background: #F9FAFB; border-color: rgba(0,0,0,.12); }
  [data-theme="light"] .lk-periksa li.sama { border-left-color: #1D9E75; }
  [data-theme="light"] .lk-periksa li.berubah { border-left-color: #EF9F27; }
  [data-theme="light"] .lk-periksa li.gagal { border-left-color: #E24B4A; }
  [data-theme="light"] .lk-periksa-info { color: #6B7280; }
  [data-theme="light"] .lk-periksa-info b { color: #0F0F12; }
  [data-theme="light"] .lk-periksa li.sama .lk-periksa-status { color: #0E7A55; }
  [data-theme="light"] .lk-periksa li.berubah .lk-periksa-status { color: #B45309; }
  [data-theme="light"] .lk-periksa li.gagal .lk-periksa-status { color: #B91C1C; }
  [data-theme="light"] .lk-periksa button { background: #FFFFFF; border-color: rgba(0,0,0,.15); color: #374151; }
  .lk-collabel { font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 700; color: #EF9F27; padding: 0 1px; }


  .lk-gambar-ed { display: flex; flex-direction: column; gap: 8px; }
  .lk-gambar-ed > input { background: #020F1C; border: 1px solid #0C447C; border-radius: 6px; color: #E6F1FB; padding: 8px 10px; font-size: 13px; }
  .lk-gambar-ed > input:focus { outline: none; border-color: #185FA5; }
  .lk-gbr { display: flex; flex-direction: column; gap: 8px; }
  /* Kotak ini mewakili lebar bidang tulis: besar gambar terhadap halaman terbaca sebelum diunduh. */
  .lk-gbr-lembar { display: flex; justify-content: center; width: min(100%, 420px); margin: 0 auto; background: #FFFFFF; border: 1px dashed #0C447C; border-radius: 6px; }
  .lk-gbr-bingkai { position: relative; overflow: hidden; }
  .lk-gbr-bingkai img { position: absolute; max-width: none; }
  .lk-gbr-pesan { padding: 24px; color: #6B7280; font-size: 12px; text-align: center; }
  .lk-gbr-isian { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; font-size: 12px; color: #85B7EB; }
  .lk-gbr-isian label { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; white-space: nowrap; }
  .lk-gbr-lebar { width: 96px; }
  .lk-gbr-angka { font-family: 'JetBrains Mono', monospace; font-weight: 600; }
  .lk-gbr-atur { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 12px; color: #85B7EB; }
  .lk-gbr-atur-label { margin-right: 2px; }
  .lk-gbr-rata { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 26px; background: #020F1C; border: 1px solid #0C447C; border-radius: 6px; color: #85B7EB; cursor: pointer; }
  .lk-gbr-rata.on { border-color: #EF9F27; color: #EF9F27; }
  .lk-gbr-rata:disabled { cursor: default; opacity: .6; }
  .lk-gbr-cek { display: inline-flex; align-items: center; gap: 6px; margin-left: 10px; cursor: pointer; }
  .lk-gbr-garis { box-shadow: 0 0 0 1px #000000; }
  .lk-gbr-sebaris { display: grid; gap: 10px; }
  .lk-gbr-sebaris .lk-gbr-lembar { width: 100%; }
  .lk-gbr-kolom { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .lk-gbr-sub { background: #020F1C; border: 1px solid #0C447C; border-radius: 6px; color: #E6F1FB; padding: 6px 8px; font-size: 12px; font-style: italic; }
  .lk-gbr-sub:focus { outline: none; border-color: #185FA5; }
  .lk-gbr-lepas { background: transparent; border: 1px solid #0C447C; border-radius: 6px; color: #85B7EB; font-size: 12px; padding: 4px 10px; cursor: pointer; }
  .lk-gbr-lepas:hover { border-color: #E24B4A; color: #E24B4A; }
  [data-theme="light"] .lk-gbr-atur { color: #374151; }
  [data-theme="light"] .lk-gbr-rata, [data-theme="light"] .lk-gbr-lepas { background: #FFFFFF; border-color: rgba(0,0,0,.15); color: #374151; }
  [data-theme="light"] .lk-gbr-rata.on { border-color: #BA7517; color: #BA7517; }
  [data-theme="light"] .lk-gbr-sub { background: #F9FAFB; border-color: rgba(0,0,0,.12); color: #0F0F12; }
  .lk-gbr-gepeng { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
  [data-theme="light"] .lk-gbr-lembar { border-color: rgba(0,0,0,.15); }
  [data-theme="light"] .lk-gbr-isian { color: #374151; }

  .lk-addblock { display: flex; align-items: center; gap: 8px; padding: 12px; border: 1px dashed #0C447C; border-radius: 10px; color: #85B7EB; font-size: 12.5px; flex-wrap: wrap; }
  .lk-ab { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border-radius: 7px; cursor: pointer; font-size: 12px; font-weight: 700; border: 1.5px solid; transition: filter .12s, transform .08s; }
  .lk-ab:hover { filter: brightness(1.18); transform: translateY(-1px); }
  .lk-ab.narasi { background: rgba(124,92,252,0.22); border-color: #7C5CFC; color: #D9CCFF; }
  .lk-ab.tabel  { background: rgba(55,138,221,0.22); border-color: #378ADD; color: #BFE0FF; }
  .lk-ab.gambar { background: rgba(29,158,117,0.22); border-color: #1D9E75; color: #A7ECCF; }

  /* Cari & Ganti: panel, bukan modal. 420: di atas FloatingDock, di bawah modal & konfirmasi yang dibukanya. */
  .lk-cg { position: fixed; top: 64px; right: 14px; bottom: 14px; width: 360px; max-width: calc(100vw - 16px); z-index: 420; display: flex; flex-direction: column; gap: 8px; background: #042C53; border: 1px solid #0C447C; border-radius: 10px; padding: 12px; box-shadow: 0 14px 34px rgba(0,0,0,.5); color: #E6F1FB; }
  .lk-cg-head { display: flex; align-items: center; justify-content: space-between; font-size: 13px; font-weight: 700; }
  .lk-cg-head span { display: inline-flex; align-items: center; gap: 6px; }
  .lk-cg-x, .lk-cg-nav { background: none; border: 1px solid #0C447C; color: #B5D4F4; border-radius: 6px; width: 26px; height: 26px; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }
  .lk-cg-x { border: none; }
  .lk-cg-nav:disabled { opacity: .4; cursor: default; }
  .lk-cg-label { display: block; font-size: 11.5px; color: #85B7EB; }
  .lk-cg-label input { display: block; width: 100%; margin-top: 3px; background: #020F1C; border: 1px solid #0C447C; border-radius: 6px; padding: 7px 9px; color: #E6F1FB; font-size: 13px; }
  .lk-cg-label input:focus { outline: none; border-color: #185FA5; }
  .lk-cg-opsi { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 11.5px; color: #B5D4F4; }
  .lk-cg-opsi label { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; }
  .lk-cg-aksi { display: flex; align-items: center; gap: 4px; }
  .lk-cg-jumlah { flex: 1; font-size: 11.5px; color: #85B7EB; }
  .lk-cg-tombol { display: flex; gap: 6px; flex-wrap: wrap; }
  .lk-cg-daftar { list-style: none; margin: 0; padding: 0; flex: 1; min-height: 60px; overflow-y: auto; display: flex; flex-direction: column; gap: 2px; }
  .lk-cg-daftar button { display: block; width: 100%; text-align: left; background: none; border: 1px solid transparent; border-radius: 6px; padding: 6px 8px; color: #D6E6F7; cursor: pointer; }
  .lk-cg-daftar button:hover { background: rgba(124,92,252,0.14); }
  .lk-cg-daftar button.aktif { background: rgba(124,92,252,0.22); border-color: rgba(124,92,252,0.45); }
  .lk-cg-letak { display: block; font-size: 10.5px; color: #85B7EB; margin-bottom: 1px; }
  .lk-cg-teks { display: block; font-size: 12px; overflow-wrap: anywhere; }
  .lk-cg-teks mark { background: #FAC775; color: #0F0F12; border-radius: 2px; padding: 0 1px; }
  .lk-cg-alasan { display: block; font-size: 10.5px; color: #FAC775; margin-top: 2px; }
  .lk-cg-catatan { font-size: 10.5px; color: #85B7EB; }
  [data-theme="light"] .lk-cg { background: #FFFFFF; border-color: rgba(0,0,0,.12); color: #0F0F12; }
  [data-theme="light"] .lk-cg-x, [data-theme="light"] .lk-cg-nav { color: #4B5563; border-color: rgba(0,0,0,.12); }
  [data-theme="light"] .lk-cg-x { border: none; }
  [data-theme="light"] .lk-cg-label, [data-theme="light"] .lk-cg-jumlah, [data-theme="light"] .lk-cg-letak, [data-theme="light"] .lk-cg-catatan { color: #1E5FA5; }
  [data-theme="light"] .lk-cg-label input { background: #F9FAFB; border-color: rgba(0,0,0,.12); color: #0F0F12; }
  [data-theme="light"] .lk-cg-opsi { color: #374151; }
  [data-theme="light"] .lk-cg-daftar button { color: #374151; }
  [data-theme="light"] .lk-cg-alasan { color: #854F0B; }
  @media (max-width: 560px) { .lk-cg { top: auto; left: 8px; right: 8px; bottom: 8px; width: auto; max-height: 72vh; } }
  /* 450: di atas FloatingDock (400) — dulu 100, jadi di ponsel kaki modal yang tinggi (Simpan/Batal) tertutup dock; di bawah confirmDialog (4000). */
  .lk-modal-bg { position: fixed; inset: 0; background: rgba(2,15,28,0.7); backdrop-filter: blur(4px); display: flex; align-items: center; justify-content: center; z-index: 450; }
  /* Dibatasi tinggi layar & bisa digulir: modal Pengaturan Dokumen setinggi ± 1.180 px, dulu di layar laptop
     (768–950 px) judul dan tombol Simpan/Batal-nya terpotong tanpa bisa digulir (terukur 2026-10-20). */
  .lk-modal { background: #042C53; border: 1px solid #0C447C; border-radius: 14px; padding: 22px; width: 400px; max-width: 92vw; max-height: calc(100vh - 24px); overflow-y: auto; }
  .lk-modal h3 { margin: 0 0 12px; font-size: 16px; font-weight: 800; }
  .lk-modal input { width: 100%; background: #020F1C; border: 1px solid #0C447C; border-radius: 6px; padding: 9px 11px; color: #E6F1FB; font-size: 14px; margin-bottom: 14px; }
  .lk-modal input:focus { outline: none; border-color: #185FA5; }
  .lk-hint { font-size: 11.5px; color: #85B7EB; line-height: 1.5; margin: 0 0 14px; }
  .lk-tautan-kecil { background: none; border: none; padding: 0; color: #EF9F27; font-size: 11.5px; text-decoration: underline; cursor: pointer; }
  [data-theme="light"] .lk-tautan-kecil { color: #BA7517; }
  .lk-modal-actions { display: flex; justify-content: flex-end; gap: 10px; }
  .lk-modal-wide { width: 560px; }
  .lk-versi-list { display: flex; flex-direction: column; gap: 8px; max-height: 52vh; overflow-y: auto; margin-bottom: 16px; }
  .lk-versi-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 12px; background: #020F1C; border: 1px solid #0C447C; border-radius: 8px; }
  .lk-versi-info { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .lk-versi-no { font-weight: 800; font-size: 13px; color: #E6F1FB; }
  .lk-versi-meta { font-size: 11.5px; color: #85B7EB; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lk-versi-acts { display: flex; gap: 6px; flex-shrink: 0; }
  .lk-vact { background: rgba(255,255,255,0.05); border: 1px solid #0C447C; color: #B5D4F4; width: 32px; height: 32px; border-radius: 7px; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; transition: all .12s; }
  .lk-vact:hover { border-color: #185FA5; color: #E6F1FB; background: rgba(255,255,255,0.09); }
  .lk-vact.warn { color: #FBBF24; }
  .lk-vact.warn:hover { border-color: #BA7517; background: rgba(186,117,23,0.14); }
  .lk-sf { display: flex; flex-direction: column; gap: 10px; margin-bottom: 16px; }
  .lk-sf label { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 12.5px; color: #B5D4F4; }
  .lk-sf select, .lk-sf input { background: #020F1C; border: 1px solid #0C447C; border-radius: 6px; color: #E6F1FB; padding: 7px 10px; font-size: 13px; min-width: 200px; max-width: 230px; }
  .lk-sf select:focus, .lk-sf input:focus { outline: none; border-color: #185FA5; }
  .lk-sf select:disabled, .lk-sf input:disabled { opacity: .5; cursor: not-allowed; }

  /* ════ LIGHT THEME ════ */
  [data-theme="light"] .lk-ed-body { background: #F5F5F7; color: #0F0F12; }
  [data-theme="light"] .lk-ed-top { background: rgba(255,255,255,0.92); border-bottom-color: rgba(0,0,0,.1); box-shadow: 0 2px 12px rgba(15,15,18,.06); }
  [data-theme="light"] .lk-izin-baca { color: #854F0B; background: rgba(186,117,23,.08); }
  [data-theme="light"] .lk-tree { background: #FFFFFF; border-right-color: rgba(0,0,0,.1); }
  [data-theme="light"] .lk-tree-head { color: #6B7280; border-bottom-color: rgba(0,0,0,.1); }
  [data-theme="light"] .lk-node:hover { background: rgba(0,0,0,0.04); }
  [data-theme="light"] .lk-node.active { background: rgba(124,92,252,0.1); }
  [data-theme="light"] .lk-node-judul { color: #1F2937; }
  [data-theme="light"] .lk-node-num { color: #B26B00; }
  [data-theme="light"] .lk-node-kebab { color: #6B7280; }
  [data-theme="light"] .lk-node-lock { color: #6B7280; }
  [data-theme="light"] .lk-node-kebab:hover { background: rgba(124,92,252,0.14); color: #6D28D9; }
  [data-theme="light"] .lk-tree-foot { border-top-color: rgba(0,0,0,.1); }
  [data-theme="light"] .lk-editor-head { border-bottom-color: rgba(0,0,0,.1); }
  [data-theme="light"] .lk-editor-num { color: #B26B00; }
  [data-theme="light"] .lk-editor-empty, [data-theme="light"] .lk-noblock { color: #6B7280; }
  [data-theme="light"] .lk-block { background: #FFFFFF; border-color: rgba(0,0,0,.1); box-shadow: 0 1px 3px rgba(15,15,18,.05); }
  [data-theme="light"] .lk-block-tag { color: #6B7280; }
  [data-theme="light"] .lk-block-nomor { color: #0F0F12; }
  [data-theme="light"] .lk-tabel-judul, [data-theme="light"] .lk-gambar-ed > input { background: #F9FAFB; border-color: rgba(0,0,0,.12); color: #0F0F12; }
  [data-theme="light"] .lk-collabel { color: #7C5CFC; }
  [data-theme="light"] .lk-addblock { border-color: rgba(0,0,0,.15); color: #6B7280; }
  [data-theme="light"] .lk-ab.narasi { background: #EDE7FE; border-color: #7C5CFC; color: #5B21B6; }
  [data-theme="light"] .lk-ab.tabel  { background: #E0EDFB; border-color: #378ADD; color: #1E5FA5; }
  [data-theme="light"] .lk-ab.gambar { background: #D6F0E6; border-color: #1D9E75; color: #0E7A55; }
  [data-theme="light"] .lk-modal { background: #FFFFFF; border-color: rgba(0,0,0,.1); }
  [data-theme="light"] .lk-modal input { background: #F9FAFB; border-color: rgba(0,0,0,.12); color: #0F0F12; }
  [data-theme="light"] .lk-hint, [data-theme="light"] .lk-sf label { color: #6B7280; }
  [data-theme="light"] .lk-sf select, [data-theme="light"] .lk-sf input { background: #F9FAFB; border-color: rgba(0,0,0,.12); color: #0F0F12; }
  /* PrimaButton kontras di light */
  [data-theme="light"] .lk-ed-body .btn-prima { border-color: rgba(15,15,18,.18); }
  [data-theme="light"] .lk-ed-body .btn-prima[data-variant="purple"] { background: #EDE7FE; border-color: rgba(124,92,252,.55); color: #5B21B6; }
  [data-theme="light"] .lk-ed-body .btn-prima[data-variant="purple"]:hover:not(:disabled) { background: #E2D8FC; }
  [data-theme="light"] .lk-versi-row { background: #F9FAFB; border-color: rgba(0,0,0,.12); }
  [data-theme="light"] .lk-versi-no { color: #0F0F12; }
  [data-theme="light"] .lk-versi-meta { color: #6B7280; }
  [data-theme="light"] .lk-vact { background: #F3F4F6; border-color: rgba(0,0,0,.12); color: #4B5563; }
  [data-theme="light"] .lk-vact:hover { border-color: #8B5CF6; color: #0F0F12; background: #EDE9FE; }
  [data-theme="light"] .lk-vact.warn { color: #B45309; }

  /* Layar sempit: kerangka 320 px dulu menyisakan ± 55 px untuk isi di 375 px. Kerangka naik ke
     atas, tingginya dibatasi & bisa digulir sendiri, isi mendapat seluruh lebar layar. Ditaruh paling
     akhir supaya menang atas aturan berkekhususan sama di atas. */
  @media (max-width: 760px) {
    .lk-ed-grid { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto 1fr; }
    .lk-gbr-sebaris { grid-template-columns: minmax(0, 1fr) !important; }
    .lk-tree { border-right: none; border-bottom: 1px solid #0C447C; max-height: 34vh; }
    [data-theme="light"] .lk-tree { border-bottom-color: rgba(0,0,0,.1); }
    .lk-tree-list { padding-bottom: 8px; }
    .lk-editor { padding: 14px 12px 120px; }
    /* Tombol tema + lencana akun memakan ± 266 px — judul dokumen dulu terjepit sampai lebar 0. */
    .lk-ed-top { padding: 8px 12px; flex-wrap: wrap; row-gap: 6px; }
    .lk-ed-title { flex: 1 1 100%; }
    .lk-ed-judul { max-width: none; }
    .lk-ed-topright { margin-left: auto; }
  }
`;
