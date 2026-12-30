'use client';
/* Editor dokumen IKI — Data Pribadi + grup RHK (4 baris TW per RHK) +
   import Renaksi / IKI Atasan + export PDF/Excel (lib/iki).
   Varian CUSTOM (docs/konsep/iki/CONCEPT-iki-custom.md): bagian II = editor tabel bersama (components/tabel), disimpan
   bersama Data Pribadi oleh SATU tombol Simpan halaman (§9.4). */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  ClipboardCheck, ArrowLeft, Save, Lock, Unlock, Plus, Download,
  FileSpreadsheet, FileText, Import, X,
  AlertTriangle, History, ChevronUp, ChevronDown, LayoutTemplate,
} from 'lucide-react';
import { validateRhkTargets } from '@/lib/iki/validate';
import { stripGolongan } from '@/lib/iki/layout';
import {
  bacaTabelCustom, bentukTemplat, lebarTulisPx, BATAS_KOLOM_IKI, BATAS_BARIS_IKI, DAFTAR_KERTAS, KERTAS_IKI, WARNA_KEPALA_IKI, type KertasIki, type GayaTtd,
} from '@/lib/iki/custom';
import {
  PILIHAN_PERAN, KELOMPOK_PERAN, tebakPeran, isiDariImpor, validasiTabelCustom, perluCaraHitung,
  type BentukBerperan, type HasilImpor, type ItemImpor,
} from '@/lib/iki/peran';
import TabelEditor, { type FiturPeran, type TabelEditorHandle } from '@/components/tabel/TabelEditor';
import { TABEL_CSS } from '@/components/tabel/tabel-css';
import PrimaButton from '@/components/ui/PrimaButton';
import SalinKeLkjip from '@/components/lkjip/SalinKeLkjip';
import { salinanIki } from '@/lib/lkjip/sumber/iki';
import DeleteIcon from '@/components/ui/DeleteIcon';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import ThemeToggle from '@/components/ui/ThemeToggle';
import UserBadge from '@/components/ui/UserBadge';
import FloatingDock from '@/components/ui/FloatingDock';
import SpandukBeku from '@/components/ui/SpandukBeku';
import type { InfoBeku } from '@/lib/security/beku';
import { bolehBatalkanFinal } from '@/lib/constants';
import {
  type IkiDokumen, type IkiRhk, type IkiListRow, type PejabatSuggest,
  type RenaksiImportRow, type AtasanRhkRow,
  ASPEK_B_OPTIONS, ASPEK_C_OPTIONS, emptyRhk, emptyTriwulan,
  pejabatOptionValue, resolvePejabat,
} from '../_lib/types';
import { indukRenaksiGrup, isianRenaksi, isiGrupDariRenaksi, renaksiDipakai, saringRenaksiGrup } from '../_lib/isi-renaksi';
import { bandingKartuRenaksi, terapkanBandingKartu, kunciKartu, kalimatSpandukKartu } from '../_lib/banding-renaksi';
import { bandingAtasan, terapkanBandingAtasan, kunciAtasan as pilihanAtasan, kalimatSpandukAtasan } from '@/lib/iki/banding-atasan';
import { bandingRenaksiCustom, kalimatSpandukCustom, kunciPilihCustom, terapkanBandingCustom, type HasilBandingCustom } from '@/lib/iki/banding-renaksi-custom';
import { kalimatCapaianKeuangan, type CapaianIndikator } from '@/lib/iki/capaian';
import LencanaRenaksi from '@/components/renaksi/LencanaRenaksi';
import { SpandukSelaras, DialogSelaras, type BagianSelaras } from '@/components/renaksi/SelarasRenaksi';
import { fetchJson } from '@/lib/shared/api';
import BukaDiDrive from '@/components/drive/BukaDiDrive';
import { KunciMenu } from '@/components/ui/KunciTulis';
import { bolehEdit, sebabLihatIki, type MenuIki, type PetaIzinIki } from '@/lib/iki/izin-menu';

interface Props {
  username: string;
  role: string;
  themePreference: 'dark' | 'light';
  initialDoc: IkiDokumen;
  /** P5 — keterangan pembekuan, diselesaikan di page.tsx. */
  beku: InfoBeku;
  /** Izin per menu (Pusat Kendali §13.2) — diselesaikan di page.tsx dengan aturan yang sama dengan route. */
  izin: PetaIzinIki;
}

/** Panel Peran kolom di editor tabel bersama (docs/konsep/iki/CONCEPT-iki-custom.md §11). */
const FITUR_PERAN: FiturPeran = {
  daftar: PILIHAN_PERAN,
  kelompok: KELOMPOK_PERAN,
  tebak: judul => tebakPeran(judul) as Record<string, number>,
  catatan: 'Dipakai "Ambil dari Renaksi / Atasan" dan pemeriksaan target TW. Target triwulan mendatar (4 kolom TW I–IV) ATAU menurun (Kolom TW + Target TW, 4 baris per indikator) — memilih yang satu melepas yang lain.',
};

type VersiRow = {
  id: number;
  versi_ke: number;
  pemicu: 'FINALIZE' | 'UNFINALIZE' | 'CEK_RENAKSI';
  created_by_nama: string | null;
  created_at: string;
};

export default function EditorClient({ username, role, themePreference, initialDoc, beku, izin }: Props) {
  const ubah = (m: MenuIki) => bolehEdit(role, m, izin[m]);
  const bolehUnduh = izin.unduh !== 'TIDAK';
  const router = useRouter();
  const [theme, setTheme] = useState<'dark' | 'light'>(themePreference);
  const isLight = theme === 'light';
  const [doc, setDoc] = useState<IkiDokumen>(initialDoc);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [showImport, setShowImport] = useState(false);
  /** Grup yang sedang diisi lewat "Isi dari Renaksi" (null = jendela tertutup). */
  const [isiGrupNo, setIsiGrupNo] = useState<number | null>(null);
  const [pejabat, setPejabat] = useState<PejabatSuggest[]>([]);
  const [atasanCandidates, setAtasanCandidates] = useState<IkiListRow[]>([]);
  const [staleDismissed, setStaleDismissed] = useState(false);
  const [showRiwayat, setShowRiwayat] = useState(false);
  const [riwayat, setRiwayat] = useState<VersiRow[] | null>(null);

  const readOnly = doc.status === 'FINAL';
  const isDir = doc.varian === 'DIREKTUR';
  const isCustom = doc.varian === 'CUSTOM';
  const tabel = useMemo(() => (isCustom ? bacaTabelCustom(doc.tabel_custom) : null), [isCustom, doc.tabel_custom]);
  const kertas: KertasIki = tabel?.kertas ?? 'A4';
  /** Tanda tangan bergaya DIREKTUR (varian DIREKTUR, atau CUSTOM "Seperti DIREKTUR") — tanpa blok atasan. */
  const ttdDir = isDir || tabel?.ttd === 'DIREKTUR';
  const tabelRef = useRef<TabelEditorHandle>(null);
  /** Impor butuh minimal satu kolom isian bertanda — Kolom TW (I–IV) saja tidak mengisi apa pun. */
  const adaPeranIsi = !!tabel && Object.keys(tabel.peran).some(k => k !== 'triwulan');
  const [modalTemplat, setModalTemplat] = useState<{ nama: string; bawaIsi: boolean; menyimpan: boolean } | null>(null);

  // Rencana Aksi berubah? Hanya DRAFT (FINAL diam — keputusan pemilik). STANDAR lewat
  // bandingRa, CUSTOM lewat bandingCustom (tautan `rid` per baris).
  const [renaksiKini, setRenaksiKini] = useState<{ tahun: string; rows: RenaksiImportRow[] } | null>(null);
  const [perbaruiBuka, setPerbaruiBuka] = useState(false);
  const [perbaruiAtasanBuka, setPerbaruiAtasanBuka] = useState(false);
  const [atasanKini, setAtasanKini] = useState<{ dokumenId: number; rows: AtasanRhkRow[] } | null>(null);
  const [capaian, setCapaian] = useState<Record<number, CapaianIndikator>>({});
  const pantauRenaksi = !readOnly;
  useEffect(() => {
    if (!pantauRenaksi) return;
    let alive = true;
    (async () => {
      const d = await fetchJson<unknown>(`/api/iki/import-renaksi?tahun=${doc.tahun}&pantau=1`);
      if (alive && d.ok) setRenaksiKini({ tahun: doc.tahun, rows: (d as unknown as { rows: RenaksiImportRow[] }).rows });
    })();
    return () => { alive = false; };
  }, [pantauRenaksi, doc.tahun]);
  const bandingRa = useMemo(
    () => (pantauRenaksi && !isCustom && renaksiKini?.tahun === doc.tahun ? bandingKartuRenaksi(doc.rhk, renaksiKini.rows) : null),
    [pantauRenaksi, isCustom, renaksiKini, doc.tahun, doc.rhk],
  );
  const bandingCustom = useMemo<HasilBandingCustom | null>(
    () => (pantauRenaksi && isCustom && tabel && renaksiKini?.tahun === doc.tahun
      ? bandingRenaksiCustom(tabel as unknown as BentukBerperan, renaksiKini.rows) : null),
    [pantauRenaksi, isCustom, tabel, renaksiKini, doc.tahun],
  );
  const kalimatRa = bandingCustom ? kalimatSpandukCustom(bandingCustom, doc.tahun) : bandingRa ? kalimatSpandukKartu(bandingRa, doc.tahun) : null;

  // Capaian keuangan E-Anggaran (butir 11): baca-saja, gagal = diam.
  const kunciIdsCapaian = [...new Set(doc.rhk.map(r => r.renaksi_id).filter((x): x is number => x != null))].sort((a, b) => a - b).join(',');
  useEffect(() => {
    if (isCustom || readOnly || !kunciIdsCapaian) return;
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`/api/iki/capaian-renaksi?tahun=${doc.tahun}&ids=${kunciIdsCapaian}`);
        const json = await res.json() as { ok?: boolean; rows?: { id: number; pagu: number; realKeu: number; persen: number | null }[] };
        if (alive && json.ok) {
          const peta: Record<number, CapaianIndikator> = {};
          for (const r of json.rows ?? []) peta[r.id] = { pagu: r.pagu, realKeu: r.realKeu, persen: r.persen };
          setCapaian(peta);
        }
      } catch { /* diam — editor tidak boleh terhambat */ }
    })();
    return () => { alive = false; };
  }, [doc.tahun, kunciIdsCapaian, readOnly, isCustom]);

  // Dokumen atasan berubah (butir 20): rincian kartu diambil hanya saat spanduk tampil (DRAFT,
  // bukan CUSTOM, ada atasan tertaut). Gagal memuat = spanduk lama tanpa rincian tetap tampil.
  useEffect(() => {
    if (readOnly || isCustom || !doc.atasan_dokumen_id || !doc.atasan_stale) return;
    let alive = true;
    (async () => {
      try {
        const d = await fetchJson<unknown>(`/api/iki/import-atasan?dokumen_id=${doc.atasan_dokumen_id}`);
        if (alive && d.ok) {
          setAtasanKini({ dokumenId: doc.atasan_dokumen_id as number, rows: (d as unknown as { rows: AtasanRhkRow[] }).rows });
        }
      } catch { /* rincian opsional */ }
    })();
    return () => { alive = false; };
  }, [readOnly, isCustom, doc.atasan_dokumen_id, doc.atasan_stale]);
  const bandingAtasanHasil = useMemo(
    () => (!readOnly && !isCustom && doc.atasan_stale && atasanKini?.dokumenId === doc.atasan_dokumen_id
      ? bandingAtasan(doc.rhk, atasanKini.rows) : null),
    [readOnly, isCustom, doc.atasan_stale, atasanKini, doc.atasan_dokumen_id, doc.rhk],
  );
  const kalimatAtasan = bandingAtasanHasil ? kalimatSpandukAtasan(bandingAtasanHasil) : null;
  function terapkanPerbarui(pilih: Set<string>) {
    if (isCustom && bandingCustom && tabel) {
      const baru = terapkanBandingCustom(tabel as unknown as BentukBerperan, bandingCustom, pilih);
      ubahTabel(baru);
      setPerbaruiBuka(false);
      toast.success(`${pilih.size} perubahan dari Rencana Aksi diterapkan ke tabel. Periksa, lalu Simpan.`);
      return;
    }
    if (!bandingRa) return;
    setDoc(d => ({ ...d, rhk: terapkanBandingKartu(d.rhk, bandingRa, pilih) }));
    setDirty(true);
    setPerbaruiBuka(false);
    toast.success(`${pilih.size} perubahan dari Rencana Aksi diterapkan ke form. Periksa, lalu Simpan.`);
  }
  const judulKartu = (i: number) => `Grup ${doc.rhk[i]?.no_urut} · ${doc.rhk[i]?.rhk || doc.rhk[i]?.indikator || 'kartu'}`;
  /** Berhenti di form (L78): hanya state layar; yang menulis tetap Simpan halaman. */
  function terapkanPerbaruiAtasan(pilih: Set<string>) {
    if (!bandingAtasanHasil) return;
    setDoc(d => {
      let noMaks = d.rhk.reduce((m, r) => Math.max(m, r.no_urut), 0);
      const rhk = terapkanBandingAtasan(d.rhk, bandingAtasanHasil, pilih, b => {
        const ke = b.ke;
        const noGrup = d.rhk.find(r => r.rhk_intervensi === b.grup)?.no_urut ?? ++noMaks;
        return {
          ...emptyRhk(noGrup),
          rhk_intervensi: b.grup,
          rhk: ke.rhk,
          indikator: ke.indikator,
          aspek_b: (ke.aspek_b ?? 'Akumulatif') as IkiRhk['aspek_b'],
          target_tahunan: ke.target_tahunan ?? '',
          atasan_rhk_id: ke.atasan_rhk_id ?? null,
          renaksi_id: null,
          triwulan: [0, 1, 2, 3].map(i => ({
            triwulan: (i + 1) as 1 | 2 | 3 | 4,
            target_tw: ke.target_tw?.[i] ?? '0',
            uraian: null,
            target_aksi: '0',
          })),
        };
      });
      return { ...d, rhk };
    });
    setDirty(true);
    setPerbaruiAtasanBuka(false);
    toast.success(`${pilih.size} perubahan dari dokumen atasan diterapkan ke form. Periksa, lalu Simpan.`);
  }
  const bagianPerbaruiAtasan: BagianSelaras[] = bandingAtasanHasil ? [
    { judul: 'Isinya berbeda dari dokumen atasan', ket: 'Kartu disamakan dengan atasan. Uraian & target aksi kartu tidak disentuh.',
      items: bandingAtasanHasil.berubah.map(b => ({ kunci: pilihanAtasan.samakan(b.index), bawaan: true, isi: judulKartu(b.index),
        ket: b.kolom.map(([l, a, c]) => `${l}: ${a || '—'} → ${c || '—'}`).join('\n') })) },
    ...(bandingAtasanHasil.baruDiAtasan.length ? [{
      judul: 'Kartu baru dari atasan', ket: 'Ditambahkan ke form di grup yang cocok. Periksa, lalu klik Simpan.',
      items: bandingAtasanHasil.baruDiAtasan.map(b => ({ kunci: pilihanAtasan.tambah(b.kunci), bawaan: true,
        isi: `${b.ke.rhk} — ${b.ke.indikator}`, ket: `Grup: ${b.grup}` })),
    }] : []),
  ] : [];
  const bagianPerbarui: BagianSelaras[] = bandingCustom ? (bandingCustom.tanpaPeran.length
    ? [{ judul: 'Kolom peran belum lengkap', ket: `Tandai dulu kolom ${bandingCustom.tanpaPeran.join(' & ')} lewat panel "Peran kolom" di bawah tabel.`, items: [] }]
    : [{ judul: 'Isinya berbeda dari Rencana Aksi', ket: 'Sel disamakan dengan Rencana Aksi. Uraian & Target Aksi milik pegawai tidak disentuh.',
        items: bandingCustom.berubah.map(b => ({ kunci: kunciPilihCustom(b.indeksItem), bawaan: true, isi: `Baris ${b.baris}`, ket: b.kolom.map(([l, a, c]) => `${l}: ${a || '—'} → ${c || '—'}`).join('\n') })) }])
    : bandingRa ? [
    { judul: 'Isinya berbeda dari Rencana Aksi', ket: 'Kartu disamakan dengan Rencana Aksi. Uraian & target aksi kartu tidak disentuh.',
      items: bandingRa.berubah.map(b => ({ kunci: kunciKartu.samakan(b.index), bawaan: true, isi: judulKartu(b.index),
        ket: b.kolom.map(([l, a, c]) => `${l}: ${a || '—'} → ${c || '—'}`).join('\n') })) },
    { judul: 'Tidak ada lagi di Rencana Aksi', ket: 'Baris Renaksi-nya sudah dihapus. Kartu tidak dihapus; centang untuk melepas tautannya.',
      items: bandingRa.hilang.map(i => ({ kunci: kunciKartu.lepas(i), bawaan: false, isi: judulKartu(i) })) },
    { judul: 'Tidak ingin mengikuti Rencana Aksi?', ket: 'Lepas tautan kartu yang memang sengaja dibuat berbeda — pengingat berhenti untuk kartu itu.',
      items: bandingRa.berubah.map(b => ({ kunci: kunciKartu.lepas(b.index), bawaan: false, isi: judulKartu(b.index) })) },
  ] : [];

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`/api/iki/pejabat?tahun=${doc.tahun}`);
        const json = await res.json();
        if (alive && json.ok) setPejabat(json.rows);
      } catch { /* suggest opsional — form tetap manual */ }
      try {
        const res = await fetch(`/api/iki?tahun=${doc.tahun}`);
        const json = await res.json();
        if (alive && json.ok) setAtasanCandidates((json.data as IkiListRow[]).filter(r => r.id !== doc.id));
      } catch { /* dropdown atasan opsional */ }
    })();
    return () => { alive = false; };
  }, [doc.tahun, doc.id]);

  function patchDoc(patch: Partial<IkiDokumen>) {
    setDoc(d => ({ ...d, ...patch }));
    setDirty(true);
  }
  function patchRhk(index: number, patch: Partial<IkiRhk>) {
    setDoc(d => ({ ...d, rhk: d.rhk.map((r, i) => i === index ? { ...r, ...patch } : r) }));
    setDirty(true);
  }
  function patchTw(rhkIndex: number, twIndex: number, patch: Partial<IkiRhk['triwulan'][number]>) {
    setDoc(d => ({
      ...d,
      rhk: d.rhk.map((r, i) => i !== rhkIndex ? r : {
        ...r,
        triwulan: r.triwulan.map((t, ti) => ti === twIndex ? { ...t, ...patch } : t),
      }),
    }));
    setDirty(true);
  }

  const groups = useMemo(() => {
    const map = new Map<number, { rhk: IkiRhk; index: number }[]>();
    doc.rhk.forEach((r, index) => {
      const list = map.get(r.no_urut) ?? [];
      list.push({ rhk: r, index });
      map.set(r.no_urut, list);
    });
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [doc.rhk]);

  // Satu daftar peringatan untuk layar & dialog Finalisasi; CUSTOM membaca tabel lewat peran kolom (§11.4).
  const targetWarnings = useMemo(() => (tabel ? validasiTabelCustom(tabel) : validateRhkTargets(doc.rhk)), [tabel, doc.rhk]);
  const warnByGroup = useMemo(() => new Set(targetWarnings.map(w => w.no_urut)), [targetWarnings]);

  // No grup dihitung DI DALAM functional updater — nextNoUrut dari closure doc
  // stale kalau dipanggil beruntun dalam 1 event (bug import: semua jadi 1 grup).
  function addGroup(prefill?: Partial<IkiRhk>) {
    addGroups([prefill ? [prefill] : [{}]]);
  }
  function addGroups(groups: Partial<IkiRhk>[][]) {
    setDoc(d => {
      let no = d.rhk.length ? Math.max(...d.rhk.map(r => r.no_urut)) : 0;
      const added: IkiRhk[] = [];
      for (const grup of groups) {
        no += 1;
        for (const prefill of grup) added.push({ ...emptyRhk(no), ...prefill, no_urut: no });
      }
      return { ...d, rhk: [...d.rhk, ...added] };
    });
    setDirty(true);
  }
  function isiGrupRenaksi(noUrut: number, pilihan: RenaksiImportRow[]) {
    const { diisi, baru, dilewati } = isiGrupDariRenaksi(doc.rhk, noUrut, pilihan);
    setDoc(d => ({ ...d, rhk: isiGrupDariRenaksi(d.rhk, noUrut, pilihan).rhk }));
    setDirty(true);
    setIsiGrupNo(null);
    const rincian = [diisi && `${diisi} kartu diisi`, baru && `${baru} kartu baru`].filter(Boolean).join(', ');
    toast.success(`Grup ${noUrut}: ${rincian}${dilewati ? ` · ${dilewati} kartu yang sudah berisi tidak disentuh` : ''}`);
  }
  function addRhkToGroup(noUrut: number) {
    setDoc(d => {
      const group = d.rhk.filter(r => r.no_urut === noUrut);
      const proto = group[0];
      const fresh = { ...emptyRhk(noUrut), rhk_intervensi: proto?.rhk_intervensi ?? null };
      const lastIdx = d.rhk.map(r => r.no_urut).lastIndexOf(noUrut);
      const next = [...d.rhk];
      next.splice(lastIdx + 1, 0, fresh);
      return { ...d, rhk: next };
    });
    setDirty(true);
  }
  async function removeRhk(index: number) {
    const r = doc.rhk[index];
    if (r.rhk.trim() || r.indikator.trim()) {
      if (!(await confirmDialog({
        title: 'Hapus baris RHK',
        message: `Hapus RHK "${r.rhk || '(kosong)'}" beserta 4 baris triwulannya?`,
        variant: 'danger',
      }))) return;
    }
    setDoc(d => {
      const next = d.rhk.filter((_, i) => i !== index);
      // Renumber grup agar No. tetap berurutan 1..n
      const order = [...new Set(next.map(x => x.no_urut))].sort((a, b) => a - b);
      const renum = new Map(order.map((no, i) => [no, i + 1]));
      return { ...d, rhk: next.map(x => ({ ...x, no_urut: renum.get(x.no_urut) ?? x.no_urut })) };
    });
    setDirty(true);
  }

  // Pindah GRUP (dir -1 naik / +1 turun): tukar no_urut dgn grup tetangga → No. otomatis
  // ikut bertukar (groups di-sort by no_urut). Seluruh baris RH dalam grup ikut sbg 1 blok.
  function moveGroup(noUrut: number, dir: -1 | 1) {
    setDoc(d => {
      const order = [...new Set(d.rhk.map(r => r.no_urut))].sort((a, b) => a - b);
      const pos = order.indexOf(noUrut);
      const swap = pos + dir;
      if (swap < 0 || swap >= order.length) return d;
      const a = noUrut, b = order[swap];
      return { ...d, rhk: d.rhk.map(r => ({ ...r, no_urut: r.no_urut === a ? b : r.no_urut === b ? a : r.no_urut })) };
    });
    setDirty(true);
  }

  // Pindah BARIS RH DI DALAM grup (dir -1 naik / +1 turun). Baris se-grup kontiguous di
  // array, jadi tetangga index±1 yg no_urut sama = tetangga dlm grup. Tak lintas grup.
  function moveRhkInGroup(index: number, dir: -1 | 1) {
    setDoc(d => {
      const swap = index + dir;
      if (swap < 0 || swap >= d.rhk.length) return d;
      if (d.rhk[swap].no_urut !== d.rhk[index].no_urut) return d;
      const next = [...d.rhk];
      [next[index], next[swap]] = [next[swap], next[index]];
      return { ...d, rhk: next };
    });
    setDirty(true);
  }

  // Editor tabel melaporkan tiap perubahan; kertas & gaya tanda tangan dipilih di luar editor, jadi dipertahankan di sini.
  function ubahTabel(p: unknown) {
    setDoc(d => {
      const luar = bacaTabelCustom(d.tabel_custom);
      return { ...d, tabel_custom: { ...(p as object), kertas: luar.kertas, ttd: luar.ttd } };
    });
    setDirty(true);
  }
  function gantiTtd(g: GayaTtd) {
    setDoc(d => ({ ...d, tabel_custom: { ...(d.tabel_custom as object), ttd: g } }));
    setDirty(true);
  }
  function gantiKertas(k: KertasIki) {
    setDoc(d => ({ ...d, tabel_custom: { ...(d.tabel_custom as object), kertas: k } }));
    setDirty(true);
  }

  /** Templat = BENTUK tabel saat ini (termasuk yang belum disimpan) — dokumen tidak ikut ditulis (konsep §4). */
  async function simpanTemplat() {
    if (!modalTemplat?.nama.trim()) { toast.error('Nama templat wajib diisi'); return; }
    setModalTemplat(m => (m ? { ...m, menyimpan: true } : m));
    try {
      const res = await fetch('/api/iki/templat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nama: modalTemplat.nama.trim(), payload: bentukTemplat(bacaTabelCustom(doc.tabel_custom), modalTemplat.bawaIsi) }),
      });
      const json = await res.json();
      if (!json.ok) { toast.error(json.message ?? 'Gagal menyimpan templat'); setModalTemplat(m => (m ? { ...m, menyimpan: false } : m)); return; }
      toast.success(`Templat "${modalTemplat.nama.trim()}" tersimpan — bisa dipilih saat Buat IKI varian Custom`);
      setModalTemplat(null);
    } catch {
      toast.error('Gagal terhubung ke server');
      setModalTemplat(m => (m ? { ...m, menyimpan: false } : m));
    }
  }

  function imporKeTabel(groups: Partial<IkiRhk>[][]) {
    const items: ItemImpor[] = groups.flat().map(r => ({
      rhk_intervensi: r.rhk_intervensi, rhk: r.rhk, indikator: r.indikator, cara_hitung: r.aspek_b,
      target_tahunan: r.target_tahunan, tw: r.triwulan?.map(t => t.target_tw),
    }));
    const keluar: { hasil?: HasilImpor } = {};
    tabelRef.current?.ubahBentuk(b => {
      keluar.hasil = isiDariImpor(b as BentukBerperan, items, BATAS_BARIS_IKI);
      return keluar.hasil.ok ? keluar.hasil.bentuk : null;
    });
    const h = keluar.hasil;
    if (!h) { toast.error('Tabel sedang tidak bisa diubah.'); return; }
    if (!h.ok) { toast.error(h.pesan, { duration: 8000 }); return; }
    setShowImport(false);
    const lewat = h.tanpaKolom.length ? ` Tidak dimasukkan karena tabel ini tidak punya kolom bertanda untuknya: ${h.tanpaKolom.join(', ')}.` : '';
    toast.success(`${h.baris} butir masuk ke tabel — periksa lalu Simpan. Ctrl+Z di tabel membatalkannya.${lewat}`, { duration: lewat ? 10000 : 5000 });
  }

  function applyPejabat(p: PejabatSuggest, target: 'diri' | 'atasan') {
    const pangkat = stripGolongan(p.pangkat) || null;
    if (target === 'diri') {
      patchDoc({ nama: p.nama, nip: p.nip ?? '', jabatan: p.jabatan, pangkat });
    } else {
      patchDoc({ nama_atasan: p.nama, nip_atasan: p.nip ?? '', jabatan_atasan: p.jabatan, pangkat_atasan: pangkat });
    }
  }

  async function handleSave(silent = false): Promise<boolean> {
    setBusy(true);
    try {
      const payload = {
        expected_version: doc.version,
        varian: doc.varian,
        jenis: doc.jenis,
        opd: doc.opd,
        nama: doc.nama,
        nip: doc.nip,
        jabatan: doc.jabatan,
        pangkat: doc.pangkat,
        ikhtisar: doc.ikhtisar,
        nama_atasan: doc.nama_atasan,
        nip_atasan: doc.nip_atasan,
        jabatan_atasan: doc.jabatan_atasan,
        pangkat_atasan: doc.pangkat_atasan,
        kota_ttd: doc.kota_ttd,
        tanggal_ttd: doc.tanggal_ttd,
        atasan_dokumen_id: doc.atasan_dokumen_id,
        rhk: isCustom ? [] : doc.rhk,
        tabel_custom: isCustom ? doc.tabel_custom : null,
      };
      const res = await fetch(`/api/iki/${doc.id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!json.ok) {
        if (json.code === 'VERSION_CONFLICT') {
          toast.error('Dokumen diubah pengguna lain — muat ulang halaman.');
        } else if (json.code === 'VARIAN_TERKUNCI') {
          toast.error(json.message, { duration: 8000 });
        } else {
          toast.error(json.message ?? 'Gagal menyimpan');
        }
        return false;
      }
      setDoc(d => ({ ...d, version: json.version }));
      setDirty(false);
      if (!silent) toast.success('Dokumen tersimpan');
      return true;
    } catch {
      toast.error('Gagal terhubung ke server');
      return false;
    } finally { setBusy(false); }
  }

  async function handleFinalize() {
    if (dirty && !(await handleSave(true))) return;
    // Validasi lunak (lib/iki/validate) — daftar peringatan ikut dialog, tidak memblokir
    const warnMsg = targetWarnings.length
      ? `\n\n⚠ Peringatan target (${targetWarnings.length}):\n` +
        targetWarnings.slice(0, 5).map(w => `• ${w.message}`).join('\n') +
        (targetWarnings.length > 5 ? `\n… dan ${targetWarnings.length - 5} lainnya` : '')
      : '';
    // Butir 18: peringatan lunak bila kartu masih berbeda dari Rencana Aksi — tidak memblokir.
    const isiBeda = bandingRa
      ? [
          bandingRa.berubah.length ? `${bandingRa.berubah.length} kartu isinya berbeda` : '',
          bandingRa.hilang.length ? `${bandingRa.hilang.length} kartu tidak ada lagi di Rencana Aksi` : '',
        ].filter(Boolean)
      : [];
    const warnRa = isiBeda.length
      ? `\n\n⚠ Rencana Aksi ${doc.tahun}: ${isiBeda.join(', ')}. Samakan atau lepas tautannya dulu bila perlu — lanjutkan tetap bisa.`
      : '';
    if (!(await confirmDialog({
      title: 'Finalisasi dokumen',
      message: `Dokumen FINAL tidak bisa diubah lagi (hanya SUPER_ADMIN yang bisa membuka kembali). Lanjutkan?${warnRa}${warnMsg}`,
      variant: 'warning', confirmLabel: 'Finalisasi',
    }))) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/iki/${doc.id}/finalize`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expected_version: doc.version }),
      });
      const json = await res.json();
      if (!json.ok) { toast.error(json.message ?? 'Gagal finalisasi'); return; }
      setDoc(d => ({ ...d, status: 'FINAL', version: d.version + 1 }));
      toast.success('Dokumen difinalisasi');
    } catch { toast.error('Gagal terhubung ke server'); }
    finally { setBusy(false); }
  }

  async function handleUnfinalize() {
    if (!(await confirmDialog({
      title: 'Buka dokumen FINAL',
      message: 'Kembalikan dokumen ke DRAFT agar bisa diedit lagi?',
      variant: 'warning', confirmLabel: 'Buka kembali',
    }))) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/iki/${doc.id}/finalize`, { method: 'DELETE' });
      const json = await res.json();
      if (!json.ok) { toast.error(json.message ?? 'Gagal membuka dokumen'); return; }
      router.refresh();
      setDoc(d => ({ ...d, status: 'DRAFT', version: d.version + 1 }));
      toast.success('Dokumen kembali DRAFT');
    } catch { toast.error('Gagal terhubung ke server'); }
    finally { setBusy(false); }
  }

  async function handleExport(format: 'pdf' | 'xlsx') {
    if (dirty && !readOnly && !(await handleSave(true))) return;
    setBusy(true);
    try {
      if (format === 'pdf') {
        const { exportIkiPdf } = await import('@/lib/iki/export-pdf');
        await exportIkiPdf(doc, doc.tahun);
      } else {
        const { exportIkiExcel } = await import('@/lib/iki/export-excel');
        await exportIkiExcel(doc, doc.tahun);
      }
      toast.success(format === 'pdf' ? 'PDF diunduh' : 'Excel diunduh');
      // Audit IKI_DOWNLOAD — fire-and-forget (export digenerate client-side)
      fetch('/api/iki/export-log', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format, dokumen_id: doc.id }),
      }).catch(() => {});
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal export');
    } finally { setBusy(false); }
  }

  async function openRiwayat() {
    setShowRiwayat(true);
    setRiwayat(null);
    try {
      const res = await fetch(`/api/iki/${doc.id}/versi`);
      const json = await res.json();
      setRiwayat(json.ok ? json.rows : []);
    } catch { setRiwayat([]); }
  }

  async function handleRestore(v: VersiRow) {
    if (!(await confirmDialog({
      title: 'Pulihkan versi',
      message: `Ganti seluruh isi dokumen dengan snapshot versi #${v.versi_ke} (${v.pemicu === 'FINALIZE' ? 'saat finalisasi' : v.pemicu === 'CEK_RENAKSI' ? 'sebelum Cek Renaksi diterapkan' : 'sebelum dibuka kembali'})? Isi saat ini akan tertimpa.`,
      variant: 'warning', confirmLabel: 'Pulihkan',
    }))) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/iki/${doc.id}/versi/${v.id}/restore`, { method: 'POST' });
      const json = await res.json();
      if (!json.ok) { toast.error(json.message ?? 'Gagal memulihkan'); return; }
      toast.success(`Versi #${v.versi_ke} dipulihkan`);
      window.location.reload();
    } catch { toast.error('Gagal terhubung ke server'); }
    finally { setBusy(false); }
  }

  return (
    <div className={`iki-ed-body${isLight ? ' light' : ''}`}>
      {/* Satu string: dua anak teks di <style> dirangkai beda oleh SSR & klien → hydration mismatch. */}
      <style>{isCustom ? ED_CSS + TABEL_CSS : ED_CSS}</style>

      <header className="iki-topbar">
        <div className="iki-brand">
          <button className="iki-back" onClick={() => router.push(`/iki?tahun=${doc.tahun}`)} data-tooltip="Kembali ke daftar" data-tooltip-pos="below"><ArrowLeft size={17} /></button>
          <ClipboardCheck size={18} /> IKI {doc.tahun}
          <span className="iki-brand-sub">{doc.jabatan || '—'}</span>
          <span className={`iki-badge ${readOnly ? 'final' : 'draft'}`}>{doc.status}</span>
          {isDir && <span className="iki-badge dir">DIREKTUR</span>}
          {isCustom && <span className="iki-badge custom">CUSTOM</span>}
          {doc.jenis === 'PERUBAHAN' && <span className="iki-badge ubah">PERUBAHAN</span>}
        </div>
        <div className="iki-topbar-right">
          <ThemeToggle initialTheme={themePreference} onThemeChange={setTheme} />
          <UserBadge username={username} role={role} isLight={isLight} />
        </div>
      </header>

      <main className="iki-ed-main">
        <SpandukBeku {...beku}/>
        {readOnly && (
          <div className="iki-final-banner">
            <Lock size={15} /> Dokumen FINAL — hanya baca.
            {bolehBatalkanFinal(role) && ubah('finalisasi') && (
              <PrimaButton variant="warning" size="sm" menulis iconLeft={<Unlock size={14} />} onClick={handleUnfinalize} disabled={busy}>Buka Kembali</PrimaButton>
            )}
          </div>
        )}

        {!readOnly && doc.atasan_stale && !staleDismissed && (
          kalimatAtasan ? (
            <div style={{ marginBottom: 10 }}>
              <SpandukSelaras kalimat={kalimatAtasan} onBuka={() => setPerbaruiAtasanBuka(true)} />
            </div>
          ) : (
            <div className="iki-stale-banner">
              <AlertTriangle size={15} />
              <span>Dokumen IKI <b>atasan berubah</b> setelah save terakhir dokumen ini — tinjau ulang {isCustom ? 'isian tabel yang merujuk RHK atasan' : <>kolom &ldquo;RHK yang diintervensi&rdquo;</>}.</span>
              <PrimaButton variant="warning" size="sm" onClick={() => setShowImport(true)}>Tinjau Import Atasan</PrimaButton>
              <button className="iki-stale-x" data-tooltip="Abaikan" data-tooltip-pos="below" onClick={() => setStaleDismissed(true)}><X size={14} /></button>
            </div>
          )
        )}
        {perbaruiAtasanBuka && bandingAtasanHasil && (
          <DialogSelaras judul="Perbarui dari dokumen atasan"
            pengantar="Mengubah isi form ini saja — baru tersimpan setelah Anda klik Simpan. Tidak ada kartu yang dihapus."
            bagian={bagianPerbaruiAtasan} isLight={isLight} canEdit={!readOnly} labelTerapkan="Terapkan ke form"
            onTutup={() => setPerbaruiAtasanBuka(false)} onTerapkan={terapkanPerbaruiAtasan} />
        )}

        {pantauRenaksi && kalimatRa && <SpandukSelaras kalimat={kalimatRa} onBuka={() => setPerbaruiBuka(true)} />}
        {perbaruiBuka && (bandingRa || bandingCustom) && (
          <DialogSelaras judul={`Perbarui dari Rencana Aksi ${doc.tahun}`}
            pengantar={isCustom ? 'Mengubah isi tabel ini saja — baru tersimpan setelah Anda klik Simpan. Uraian & Target Aksi milik pegawai tidak disentuh.' : 'Mengubah isi form ini saja — baru tersimpan setelah Anda klik Simpan. Tidak ada kartu yang dihapus.'}
            bagian={bagianPerbarui} isLight={isLight} canEdit={!readOnly} labelTerapkan={isCustom ? 'Terapkan ke tabel' : 'Terapkan ke form'}
            onTutup={() => setPerbaruiBuka(false)} onTerapkan={terapkanPerbarui} />
        )}

        {/* ── I. DATA PRIBADI ── */}
        <section className="iki-sec">
          <h2 className="iki-sec-title">I · Data Pribadi</h2>
          <div className="iki-form-grid">
            <label className="iki-f wide"><span>OPD</span>
              <input value={doc.opd} disabled={readOnly} onChange={e => patchDoc({ opd: e.target.value })} />
            </label>
            <label className="iki-f"><span>Varian Form</span>
              {/* CUSTOM ⇄ lainnya tidak bisa ditukar (konsep §9.3) — server menolaknya juga. */}
              {isCustom ? (
                <select value="CUSTOM" disabled><option value="CUSTOM">CUSTOM (tabel sendiri)</option></select>
              ) : (
                <select value={doc.varian} disabled={readOnly} onChange={e => patchDoc({ varian: e.target.value as IkiDokumen['varian'] })}>
                  <option value="STANDAR">STANDAR (11 kolom)</option>
                  <option value="DIREKTUR">DIREKTUR (8 kolom)</option>
                </select>
              )}
            </label>
            <label className="iki-f"><span>Jenis Dokumen</span>
              <select value={doc.jenis} disabled={readOnly} onChange={e => patchDoc({ jenis: e.target.value as IkiDokumen['jenis'] })}>
                <option value="MURNI">Murni</option>
                <option value="PERUBAHAN">Perubahan</option>
              </select>
            </label>
            <label className="iki-f"><span>Nama (+ gelar)</span>
              <input value={doc.nama} disabled={readOnly} list="iki-pejabat-nama" onChange={e => {
                const p = resolvePejabat(e.target.value, pejabat);
                if (p) applyPejabat(p, 'diri'); else patchDoc({ nama: e.target.value });
              }} />
              <datalist id="iki-pejabat-nama">
                {pejabat.map((p, i) => <option key={i} value={pejabatOptionValue(p)} />)}
              </datalist>
            </label>
            <label className="iki-f"><span>NIP</span>
              <input value={doc.nip} disabled={readOnly} className="mono" onChange={e => patchDoc({ nip: e.target.value })} />
            </label>
            <label className="iki-f"><span>Jabatan</span>
              <input value={doc.jabatan} disabled={readOnly} onChange={e => patchDoc({ jabatan: e.target.value })} />
            </label>
            <label className="iki-f"><span>Pangkat</span>
              <input value={doc.pangkat ?? ''} disabled={readOnly} placeholder="Pembina Tingkat I" onChange={e => patchDoc({ pangkat: e.target.value || null })} />
            </label>
            <label className="iki-f wide"><span>Ikhtisar Jabatan</span>
              <textarea rows={2} value={doc.ikhtisar ?? ''} disabled={readOnly} onChange={e => patchDoc({ ikhtisar: e.target.value || null })} />
            </label>
          </div>
        </section>

        {/* ── Atasan + TTD ── */}
        <section className="iki-sec">
          <h2 className="iki-sec-title">{ttdDir ? 'Tanda Tangan' : isCustom ? 'Atasan (blok "Mengetahui", opsional) & Tanda Tangan' : 'Atasan (blok "Mengetahui") & Tanda Tangan'}</h2>
          {isCustom && (
            <p className="iki-sec-hint">{ttdDir
              ? 'Tanda tangan seperti DIREKTUR: satu blok "Mengetahui, tanggal / jabatan / OPD" di kanan, tanpa atasan — ubah lewat pilihan "Tanda tangan" di bagian II.'
              : 'Nama Atasan diisi = dua tanda tangan (Mengetahui atasan + pegawai). Dikosongkan = satu tanda tangan pegawai di kanan.'}</p>
          )}
          <div className="iki-form-grid">
            {!ttdDir && (<>
              <label className="iki-f"><span>Dokumen IKI Atasan (kaskade)</span>
                <select value={doc.atasan_dokumen_id ?? ''} disabled={readOnly}
                  onChange={e => {
                    const id = e.target.value ? Number(e.target.value) : null;
                    const a = id ? atasanCandidates.find(c => c.id === id) : undefined;
                    // Pilih dokumen = aksi eksplisit → blok atasan ikut terisi;
                    // lepas tautan TIDAK menghapus isian (mungkin diisi manual).
                    if (a) {
                      patchDoc({
                        atasan_dokumen_id: id,
                        nama_atasan: a.nama,
                        nip_atasan: a.nip,
                        jabatan_atasan: a.jabatan,
                        pangkat_atasan: stripGolongan(a.pangkat) || null,
                      });
                    } else {
                      patchDoc({ atasan_dokumen_id: id });
                    }
                  }}>
                  <option value="">— tidak ditautkan —</option>
                  {atasanCandidates.map(a => <option key={a.id} value={a.id}>{a.jabatan} · {a.nama}</option>)}
                </select>
              </label>
              <label className="iki-f"><span>Nama Atasan</span>
                <input value={doc.nama_atasan ?? ''} disabled={readOnly} list="iki-pejabat-atasan" onChange={e => {
                  const p = resolvePejabat(e.target.value, pejabat);
                  if (p) applyPejabat(p, 'atasan'); else patchDoc({ nama_atasan: e.target.value || null });
                }} />
                <datalist id="iki-pejabat-atasan">
                  {pejabat.map((p, i) => <option key={i} value={pejabatOptionValue(p)} />)}
                </datalist>
              </label>
              <label className="iki-f"><span>NIP Atasan</span>
                <input value={doc.nip_atasan ?? ''} disabled={readOnly} className="mono" onChange={e => patchDoc({ nip_atasan: e.target.value || null })} />
              </label>
              <label className="iki-f"><span>Jabatan Atasan</span>
                <input value={doc.jabatan_atasan ?? ''} disabled={readOnly} onChange={e => patchDoc({ jabatan_atasan: e.target.value || null })} />
              </label>
              <label className="iki-f"><span>Pangkat Atasan</span>
                <input value={doc.pangkat_atasan ?? ''} disabled={readOnly} onChange={e => patchDoc({ pangkat_atasan: e.target.value || null })} />
              </label>
            </>)}
            <label className="iki-f"><span>Kota TTD</span>
              <input value={doc.kota_ttd} disabled={readOnly} onChange={e => patchDoc({ kota_ttd: e.target.value })} />
            </label>
            <label className="iki-f"><span>Tanggal TTD</span>
              <input type="date" value={doc.tanggal_ttd ?? ''} disabled={readOnly} onChange={e => patchDoc({ tanggal_ttd: e.target.value || null })} />
            </label>
          </div>
        </section>

        {/* ── II. TABEL CUSTOM ── */}
        {isCustom && (
          <section className="iki-sec">
            <div className="iki-sec-head">
              <h2 className="iki-sec-title">II · Form Indikator Kinerja Individu</h2>
              <div className="iki-sec-actions">
                <label className="iki-kertas">
                  <span>Kertas</span>
                  <select value={kertas} disabled={readOnly} onChange={e => gantiKertas(e.target.value as KertasIki)}>
                    {DAFTAR_KERTAS.map(k => <option key={k} value={k}>{KERTAS_IKI[k].nama}</option>)}
                  </select>
                </label>
                <label className="iki-kertas">
                  <span>Tanda tangan</span>
                  <select value={tabel?.ttd ?? 'BIASA'} disabled={readOnly} onChange={e => gantiTtd(e.target.value as GayaTtd)}>
                    <option value="BIASA">Seperti STANDAR (atasan + pegawai)</option>
                    <option value="DIREKTUR">Seperti DIREKTUR (satu blok)</option>
                  </select>
                </label>
                <KunciMenu boleh={ubah('templat')} sebab={sebabLihatIki('templat')}>
                  <PrimaButton variant="ghost" size="sm" menulis iconLeft={<LayoutTemplate size={15} />}
                    onClick={() => setModalTemplat({ nama: '', bawaIsi: false, menyimpan: false })}>Simpan sebagai templat</PrimaButton>
                </KunciMenu>
                {!readOnly && (
                  <PrimaButton variant="success" size="sm" iconLeft={<Import size={15} />} onClick={() => setShowImport(true)} disabled={!adaPeranIsi}
                    data-tooltip={adaPeranIsi ? undefined : 'Tandai dulu kolom mana yang berisi RHK, indikator, atau target — panel "Peran kolom" di bawah tabel'}>
                    Ambil dari Renaksi / Atasan
                  </PrimaButton>
                )}
              </div>
            </div>
            {!readOnly && targetWarnings.length > 0 && (
              <div className="iki-warn-box">
                <AlertTriangle size={14} />
                <div>
                  <b>Target triwulan tidak konsisten ({targetWarnings.length}):</b>
                  {targetWarnings.map((w, i) => <div key={i} className="iki-warn-item">{w.message}</div>)}
                </div>
              </div>
            )}
            {!readOnly && tabel && perluCaraHitung(tabel.peran) && (
              <p className="iki-sec-hint">Kolom <b>Cara hitung</b> belum ditandai, jadi target TW belum bisa diperiksa terhadap target tahunan (Akumulatif = jumlah TW, Progres = TW IV).</p>
            )}
            <TabelEditor
              ref={tabelRef}
              payload={doc.tabel_custom}
              readOnly={readOnly}
              warnaKepala={WARNA_KEPALA_IKI}
              batasKolom={BATAS_KOLOM_IKI}
              kertas={{ px: lebarTulisPx(kertas), nama: KERTAS_IKI[kertas].nama }}
              onUbah={ubahTabel}
              peranKolom={FITUR_PERAN}
            />
          </section>
        )}

        {/* ── II. FORM RHK ── */}
        {!isCustom && (
        <section className="iki-sec">
          <div className="iki-sec-head">
            <h2 className="iki-sec-title">II · Form Indikator Kinerja Individu</h2>
            {!readOnly && (
              <div className="iki-sec-actions">
                <PrimaButton variant="success" size="sm" iconLeft={<Import size={15} />} onClick={() => setShowImport(true)}>Ambil dari Renaksi / Atasan</PrimaButton>
                <PrimaButton variant="purple" size="sm" iconLeft={<Plus size={15} />} onClick={() => addGroup()}>Tambah Grup RHK</PrimaButton>
              </div>
            )}
          </div>

          {!readOnly && targetWarnings.length > 0 && (
            <div className="iki-warn-box">
              <AlertTriangle size={14} />
              <div>
                <b>Target triwulan tidak konsisten ({targetWarnings.length}):</b>
                {targetWarnings.map((w, i) => <div key={i} className="iki-warn-item">{w.message}</div>)}
              </div>
            </div>
          )}

          {groups.length === 0 && (
            <div className="iki-empty-rhk">Belum ada baris RHK. Tambahkan manual atau ambil dari Rencana Aksi / IKI Atasan.</div>
          )}

          {groups.map(([noUrut, items], gi) => (
            <div key={noUrut} className="iki-group">
              <div className="iki-group-head">
                <span className="iki-group-no">{noUrut}</span>
                {!readOnly && (
                  <span className="iki-move">
                    <button className="iki-move-btn" disabled={gi === 0} data-tooltip="Pindah grup ke atas" data-tooltip-pos="above" onClick={() => moveGroup(noUrut, -1)}><ChevronUp size={15} /></button>
                    <button className="iki-move-btn" disabled={gi === groups.length - 1} data-tooltip="Pindah grup ke bawah" data-tooltip-pos="above" onClick={() => moveGroup(noUrut, 1)}><ChevronDown size={15} /></button>
                  </span>
                )}
                {!readOnly && warnByGroup.has(noUrut) && (
                  <span className="iki-warn-ico" data-tooltip="Target TW tidak konsisten dengan target tahunan" data-tooltip-pos="above"><AlertTriangle size={14} /></span>
                )}
                {!isDir && (
                  <label className="iki-f grow"><span>Rencana Hasil Kerja yang diintervensi (RHK atasan)</span>
                    <textarea rows={2} value={items[0].rhk.rhk_intervensi ?? ''} disabled={readOnly}
                      onChange={e => {
                        // RHKI dishare 1 grup — update semua RHK dalam grup
                        const v = e.target.value || null;
                        setDoc(d => ({ ...d, rhk: d.rhk.map(r => r.no_urut === noUrut ? { ...r, rhk_intervensi: v } : r) }));
                        setDirty(true);
                      }} />
                  </label>
                )}
                {!readOnly && (
                  <span className="iki-group-aksi">
                    <PrimaButton variant="ghost" size="sm" iconLeft={<Import size={14} />} onClick={() => setIsiGrupNo(noUrut)}
                      data-tooltip="Isi RHK, indikator, cara hitung, target tahunan & TW dari Rencana Aksi — kartu yang sudah berisi tidak disentuh">
                      Isi dari Renaksi
                    </PrimaButton>
                    <PrimaButton variant="ghost" size="sm" iconLeft={<Plus size={14} />} onClick={() => addRhkToGroup(noUrut)}>RHK</PrimaButton>
                  </span>
                )}
              </div>

              {items.map(({ rhk: r, index }, ri) => (
                <div key={index} className="iki-rhk">
                  <div className="iki-rhk-grid">
                    <label className="iki-f wide"><span>Rencana Hasil Kerja{r.renaksi_id != null && <LencanaRenaksi tahun={String(doc.tahun)} />}</span>
                      <textarea rows={2} value={r.rhk} disabled={readOnly} onChange={e => patchRhk(index, { rhk: e.target.value })} />
                    </label>
                    <label className="iki-f wide"><span>Indikator Kinerja Individu</span>
                      <textarea rows={2} value={r.indikator} disabled={readOnly} onChange={e => patchRhk(index, { indikator: e.target.value })} />
                    </label>
                    <label className="iki-f"><span>Aspek a</span>
                      <input value={r.aspek_a} disabled={readOnly} onChange={e => patchRhk(index, { aspek_a: e.target.value })} />
                    </label>
                    <label className="iki-f"><span>Aspek b (cara hitung)</span>
                      <select value={r.aspek_b} disabled={readOnly} onChange={e => patchRhk(index, { aspek_b: e.target.value as IkiRhk['aspek_b'] })}>
                        {ASPEK_B_OPTIONS.map(o => <option key={o} value={o}>{o}</option>)}
                      </select>
                    </label>
                    <label className="iki-f"><span>Aspek c</span>
                      <select value={r.aspek_c} disabled={readOnly} onChange={e => patchRhk(index, { aspek_c: e.target.value as IkiRhk['aspek_c'] })}>
                        {ASPEK_C_OPTIONS.map(o => <option key={o} value={o}>{o}</option>)}
                      </select>
                    </label>
                    <label className="iki-f"><span>Target Tahunan</span>
                      <input value={r.target_tahunan} disabled={readOnly} className="mono" placeholder="100% / 1 Dok / 2 keg" onChange={e => patchRhk(index, { target_tahunan: e.target.value })} />
                    </label>
                    {r.renaksi_id != null && capaian[r.renaksi_id] && (
                      <div className="iki-src" style={{ gridColumn: '1 / -1' }}>{kalimatCapaianKeuangan(capaian[r.renaksi_id])}</div>
                    )}
                    <label className="iki-f wide"><span>Formulasi</span>
                      <textarea rows={2} value={r.formulasi ?? ''} disabled={readOnly} onChange={e => patchRhk(index, { formulasi: e.target.value || null })} />
                    </label>
                    {!isDir && (
                      <label className="iki-f wide"><span>Ekspektasi Pimpinan</span>
                        <textarea rows={2} value={r.ekspektasi ?? ''} disabled={readOnly} onChange={e => patchRhk(index, { ekspektasi: e.target.value || null })} />
                      </label>
                    )}
                  </div>

                  <table className="iki-tw">
                    <thead>
                      <tr><th>TW</th><th>Target TW</th><th>Rencana Aksi — Uraian</th><th>Target Aksi</th></tr>
                    </thead>
                    <tbody>
                      {r.triwulan.map((t, ti) => (
                        <tr key={t.triwulan}>
                          <td className="iki-tw-rom">{['I', 'II', 'III', 'IV'][t.triwulan - 1]}</td>
                          <td><input value={t.target_tw} disabled={readOnly} className="mono" onChange={e => patchTw(index, ti, { target_tw: e.target.value })} /></td>
                          <td><input value={t.uraian ?? ''} disabled={readOnly} onChange={e => patchTw(index, ti, { uraian: e.target.value || null })} /></td>
                          <td><input value={t.target_aksi} disabled={readOnly} className="mono" onChange={e => patchTw(index, ti, { target_aksi: e.target.value })} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  {!readOnly && (
                    <div className="iki-rhk-foot">
                      {r.renaksi_id && <span className="iki-src">↳ dari Renaksi #{r.renaksi_id}</span>}
                      {r.atasan_rhk_id && <span className="iki-src">↳ dari IKI Atasan #{r.atasan_rhk_id}</span>}
                      {items.length > 1 && (
                        <span className="iki-move">
                          <button className="iki-move-btn" disabled={ri === 0} data-tooltip="Naikkan RHK dalam grup" data-tooltip-pos="above" onClick={() => moveRhkInGroup(index, -1)}><ChevronUp size={14} /></button>
                          <button className="iki-move-btn" disabled={ri === items.length - 1} data-tooltip="Turunkan RHK dalam grup" data-tooltip-pos="above" onClick={() => moveRhkInGroup(index, 1)}><ChevronDown size={14} /></button>
                        </span>
                      )}
                      <button className="iki-act danger" data-tooltip="Hapus baris RHK" data-tooltip-pos="above" onClick={() => removeRhk(index)}><DeleteIcon size={15} /></button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ))}
        </section>
        )}

        {/* ── Aksi bawah ── */}
        <div className="iki-actions-bar">
          <div className="iki-actions-left">
            {bolehUnduh && <>
              <PrimaButton variant="success" size="sm" iconLeft={<FileText size={15} />} onClick={() => handleExport('pdf')} disabled={busy}>Unduh PDF</PrimaButton>
              <PrimaButton variant="success" size="sm" iconLeft={<FileSpreadsheet size={15} />} onClick={() => handleExport('xlsx')} disabled={busy}>Unduh Excel</PrimaButton>
              <BukaDiDrive kunci={`iki:${doc.id}`} />
            </>}
            {doc.id && !isCustom && (
              <SalinKeLkjip
                salinan={salinanIki({
                  tahun: Number(doc.tahun),
                  dokumen_id: doc.id,
                  nip: doc.nip,
                  jabatan: doc.jabatan,
                  jenis: doc.jenis === 'PERUBAHAN' ? 'PERUBAHAN' : 'MURNI',
                  status: doc.status === 'FINAL' ? 'FINAL' : 'DRAFT',
                  varian: doc.varian === 'DIREKTUR' ? 'DIREKTUR' : 'STANDAR',
                })}
                tabel={() => null}
                alasanMati="Dokumen IKI disimpan dulu sebelum disalin ke LKJIP"
              />
            )}
            <PrimaButton variant="ghost" size="sm" iconLeft={<History size={15} />} onClick={openRiwayat} disabled={busy}>Riwayat</PrimaButton>
          </div>
          {!readOnly && (
            <div className="iki-actions-right">
              <KunciMenu boleh={ubah('finalisasi')} sebab={sebabLihatIki('finalisasi')}>
                <PrimaButton menulis variant="warning" size="sm" iconLeft={<Lock size={15} />} onClick={handleFinalize} disabled={busy}>Finalisasi</PrimaButton>
              </KunciMenu>
              <KunciMenu boleh={ubah('dokumen')} sebab={sebabLihatIki('dokumen')}>
                <PrimaButton menulis variant="primary" iconLeft={<Save size={16} />} onClick={() => handleSave()} disabled={busy || !dirty}>
                  {busy ? 'Menyimpan…' : dirty ? 'Simpan' : 'Tersimpan'}
                </PrimaButton>
              </KunciMenu>
            </div>
          )}
        </div>
      </main>

      <FloatingDock isLight={isLight} limelight
        nav={[
          { icon: <ClipboardCheck size={17} />, label: 'Daftar IKI', onClick: () => router.push(`/iki?tahun=${doc.tahun}`) },
        ]}
        actions={bolehUnduh ? [
          { icon: <Download size={17} />, label: 'PDF', onClick: () => void handleExport('pdf') },
          { icon: <FileSpreadsheet size={17} />, label: 'Excel', onClick: () => void handleExport('xlsx') },
        ] : []}
      />

      {showImport && !readOnly && (
        <ImportModal
          tahun={doc.tahun}
          atasanDokumenId={doc.atasan_dokumen_id}
          atasanCandidates={atasanCandidates}
          custom={isCustom}
          dipakai={renaksiDipakai(doc.rhk)}
          onClose={() => setShowImport(false)}
          onImport={(groups) => {
            if (isCustom) { imporKeTabel(groups); return; }
            addGroups(groups);
            setShowImport(false);
            toast.success(`${groups.length} grup RHK ditambahkan`);
          }}
        />
      )}

      {isiGrupNo !== null && !readOnly && !isCustom && (
        <ImportModal
          tahun={doc.tahun}
          atasanDokumenId={doc.atasan_dokumen_id}
          atasanCandidates={atasanCandidates}
          custom={false}
          dipakai={renaksiDipakai(doc.rhk)}
          isiGrup={{
            noUrut: isiGrupNo,
            rhkAtasan: doc.rhk.find(r => r.no_urut === isiGrupNo)?.rhk_intervensi ?? null,
            semua: doc.rhk,
            onIsi: rows => isiGrupRenaksi(isiGrupNo, rows),
          }}
          onClose={() => setIsiGrupNo(null)}
        />
      )}

      {modalTemplat && (
        <div className="iki-modal-bg" onClick={() => !modalTemplat.menyimpan && setModalTemplat(null)}>
          <div className="iki-modal" onClick={e => e.stopPropagation()}>
            <div className="iki-versi-head">
              <h3><LayoutTemplate size={16} /> Simpan sebagai Templat</h3>
              <button className="iki-act" aria-label="Tutup" onClick={() => setModalTemplat(null)} disabled={modalTemplat.menyimpan}><X size={15} /></button>
            </div>
            <p className="iki-versi-hint">
              Menyimpan BENTUK tabel ini (kepala, lebar & rata kolom, gaya, kertas) supaya dokumen lain bisa dibuat darinya.
              Dokumen yang sudah dibuat dari templat tidak ikut berubah kalau templatnya diubah atau dihapus.
            </p>
            <label className="iki-f"><span>Nama templat</span>
              <input autoFocus value={modalTemplat.nama} maxLength={150} placeholder="mis. IKI Kepala Seksi 2027"
                onChange={e => setModalTemplat(m => (m ? { ...m, nama: e.target.value } : m))}
                onKeyDown={e => { if (e.key === 'Enter') void simpanTemplat(); }} />
            </label>
            <label className="iki-cek">
              <input type="checkbox" checked={modalTemplat.bawaIsi} onChange={e => setModalTemplat(m => (m ? { ...m, bawaIsi: e.target.checked } : m))} />
              Bawa juga isi baris (tanpa centang: kepala tabel + satu baris kosong berformat)
            </label>
            <div className="iki-modal-actions">
              <PrimaButton variant="ghost" size="sm" onClick={() => setModalTemplat(null)} disabled={modalTemplat.menyimpan}>Batal</PrimaButton>
              <KunciMenu boleh={ubah('templat')} sebab={sebabLihatIki('templat')}>
                <PrimaButton variant="purple" size="sm" menulis onClick={() => void simpanTemplat()} disabled={modalTemplat.menyimpan}>
                  {modalTemplat.menyimpan ? 'Menyimpan…' : 'Simpan Templat'}
                </PrimaButton>
              </KunciMenu>
            </div>
          </div>
        </div>
      )}

      {showRiwayat && (
        <div className="iki-modal-bg" onClick={() => setShowRiwayat(false)}>
          <div className="iki-modal" onClick={e => e.stopPropagation()}>
            <div className="iki-versi-head">
              <h3><History size={16} /> Riwayat Versi</h3>
              <button className="iki-act" onClick={() => setShowRiwayat(false)}><X size={15} /></button>
            </div>
            {riwayat === null ? (
              <p className="iki-versi-hint">Memuat…</p>
            ) : riwayat.length === 0 ? (
              <p className="iki-versi-hint">Belum ada versi tersimpan. Snapshot dibuat otomatis saat dokumen difinalisasi atau dibuka kembali dari FINAL.</p>
            ) : (
              riwayat.map(v => (
                <div key={v.id} className="iki-versi-row">
                  <div>
                    <b>#{v.versi_ke}</b> · {v.pemicu === 'FINALIZE' ? 'Finalisasi' : v.pemicu === 'CEK_RENAKSI' ? 'Sebelum Cek Renaksi' : 'Dibuka kembali'}
                    <div className="iki-versi-meta">
                      {new Date(v.created_at).toLocaleString('id-ID')}{v.created_by_nama ? ` · ${v.created_by_nama}` : ''}
                    </div>
                  </div>
                  {!readOnly && (
                    <KunciMenu boleh={ubah('dokumen')} sebab={sebabLihatIki('dokumen')}>
                      <PrimaButton variant="warning" size="sm" menulis onClick={() => handleRestore(v)} disabled={busy}>Pulihkan</PrimaButton>
                    </KunciMenu>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Modal import: 2 tab (Renaksi / IKI Atasan) ─────────────────────────────── */

/** Kunci pilihan baris atasan: id RHK, atau urutan bila atasannya CUSTOM (tabel tak punya id baris). */
const kunciAtasan = (a: AtasanRhkRow, i: number) => (a.atasan_rhk_id != null ? `a${a.atasan_rhk_id}` : `ai${i}`);

function ImportModal({ tahun, atasanDokumenId, atasanCandidates, custom, dipakai, isiGrup, onClose, onImport }: {
  tahun: string;
  atasanDokumenId: number | null;
  atasanCandidates: IkiListRow[];
  /** Dokumen CUSTOM: hasilnya jadi baris tabel lewat peran kolom, bukan grup RHK. */
  custom: boolean;
  /** renaksi_id → grup yang sudah memakainya (tanda saja, tetap bisa dipilih). */
  dipakai: Map<number, number>;
  /** Mode "Isi dari Renaksi": hanya tab Renaksi, hasilnya mengisi grup itu (`isiGrupDariRenaksi`), bukan grup baru. */
  isiGrup?: { noUrut: number; rhkAtasan: string | null; semua: IkiRhk[]; onIsi: (rows: RenaksiImportRow[]) => void };
  onClose: () => void;
  onImport?: (groups: Partial<IkiRhk>[][]) => void;
}) {
  const [tab, setTab] = useState<'renaksi' | 'atasan'>('renaksi');
  const [loading, setLoading] = useState(false);
  const [renaksiRows, setRenaksiRows] = useState<RenaksiImportRow[] | null>(null);
  const [atasanRows, setAtasanRows] = useState<AtasanRhkRow[] | null>(null);
  const [catatanAtasan, setCatatanAtasan] = useState<string | null>(null);
  const [atasanId, setAtasanId] = useState<number | ''>(atasanDokumenId ?? '');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  /** Isi dari Renaksi: RHK atasan dokumen atasan (sumber `renaksi_id` induk grup) + sakelar saringan. */
  const [atasanGrup, setAtasanGrup] = useState<AtasanRhkRow[] | null>(null);
  const [semuaRenaksi, setSemuaRenaksi] = useState(false);

  const loadRenaksi = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/iki/import-renaksi?tahun=${tahun}`);
      const json = await res.json();
      if (json.ok) setRenaksiRows(json.rows);
      else toast.error(json.message ?? 'Gagal memuat Renaksi');
    } catch { toast.error('Gagal terhubung ke server'); }
    finally { setLoading(false); }
  }, [tahun]);

  const loadAtasan = useCallback(async (dokumenId: number) => {
    setLoading(true);
    setAtasanRows(null);
    setCatatanAtasan(null);
    try {
      const res = await fetch(`/api/iki/import-atasan?dokumen_id=${dokumenId}`);
      const json = await res.json();
      if (json.ok) { setAtasanRows(json.rows); setCatatanAtasan(json.catatan ?? null); }
      else toast.error(json.message ?? 'Gagal memuat IKI atasan');
    } catch { toast.error('Gagal terhubung ke server'); }
    finally { setLoading(false); }
  }, []);

  // Fetch-on-open modal (preseden menu-client/lkjip): setLoading di awal loader
  // memang sinkron — aman, hanya sekali per perubahan tab/dokumen.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (tab === 'renaksi' && renaksiRows === null) void loadRenaksi();
  }, [tab, renaksiRows, loadRenaksi]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (tab === 'atasan' && atasanId) void loadAtasan(atasanId);
  }, [tab, atasanId, loadAtasan]);

  const adaIsiGrup = !!isiGrup;
  useEffect(() => {
    if (!adaIsiGrup || !atasanDokumenId) return;
    let batal = false;
    (async () => {
      try {
        const res = await fetch(`/api/iki/import-atasan?dokumen_id=${atasanDokumenId}`);
        const json = await res.json();
        if (!batal && json.ok) setAtasanGrup(json.rows);
      } catch { /* saringan hanya bantuan — gagal = tampil semua */ }
    })();
    return () => { batal = true; };
  }, [adaIsiGrup, atasanDokumenId]);

  function toggle(key: string) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  function submit() {
    if (isiGrup) {
      const rows = (renaksiRows ?? []).filter(r => selected.has(`r${r.renaksi_id}`));
      if (rows.length === 0) { toast.error('Belum ada baris dipilih'); return; }
      isiGrup.onIsi(rows);
      return;
    }
    const groups: Partial<IkiRhk>[][] = [];
    if (tab === 'renaksi') {
      for (const r of renaksiRows ?? []) {
        if (!selected.has(`r${r.renaksi_id}`)) continue;
        groups.push([{ rhk_intervensi: r.sasaran_induk || r.parent || null, ...isianRenaksi(r, emptyTriwulan()) }]);
      }
    } else {
      // Grup ikut struktur atasan: item se-no_urut atasan → 1 grup (share RHK-diintervensi),
      // no_urut atasan beda → grup terpisah.
      const byNoUrut = new Map<number, AtasanRhkRow[]>();
      for (const [i, a] of (atasanRows ?? []).entries()) {
        if (!selected.has(kunciAtasan(a, i))) continue;
        const list = byNoUrut.get(a.no_urut) ?? [];
        list.push(a);
        byNoUrut.set(a.no_urut, list);
      }
      for (const [, list] of [...byNoUrut.entries()].sort((x, y) => x[0] - y[0])) {
        groups.push(list.map(a => ({
          rhk_intervensi: a.rhk,
          atasan_rhk_id: a.atasan_rhk_id,
          aspek_b: a.aspek_b,
        })));
      }
    }
    if (groups.length === 0) { toast.error('Belum ada baris dipilih'); return; }
    onImport?.(groups);
  }

  const q = search.trim().toLowerCase();
  const indukGrup = isiGrup && atasanGrup ? indukRenaksiGrup(isiGrup.semua, isiGrup.noUrut, atasanGrup) : new Set<number>();
  const disaring = indukGrup.size > 0 && !semuaRenaksi;
  const pilihanRenaksi = disaring ? saringRenaksiGrup(renaksiRows ?? [], indukGrup) : (renaksiRows ?? []);
  const shownRenaksi = pilihanRenaksi.filter(r =>
    r.level !== 'tujuan' &&
    (!q || r.rhk.toLowerCase().includes(q) || r.indikator.toLowerCase().includes(q) || r.nama.toLowerCase().includes(q)));
  const shownAtasan = (atasanRows ?? []).map((a, i) => ({ a, k: kunciAtasan(a, i) })).filter(({ a }) =>
    !q || a.rhk.toLowerCase().includes(q) || a.indikator.toLowerCase().includes(q));

  return (
    <div className="iki-modal-bg" onClick={onClose}>
      <div className="iki-modal iki-modal-lg" onClick={e => e.stopPropagation()}>
        <div className="iki-modal-head">
          <h3>{isiGrup ? `Isi Grup ${isiGrup.noUrut} dari Rencana Aksi` : 'Ambil Rencana Hasil Kerja'}</h3>
          <button className="iki-act" onClick={onClose}><X size={15} /></button>
        </div>
        {isiGrup ? (
          isiGrup.rhkAtasan && <p className="iki-modal-ctx"><span>RHK atasan grup ini</span>{isiGrup.rhkAtasan}</p>
        ) : (
          <div className="iki-tabs">
            <button className={`iki-tab${tab === 'renaksi' ? ' on' : ''}`} onClick={() => { setTab('renaksi'); setSelected(new Set()); }}>Dari Rencana Aksi</button>
            <button className={`iki-tab${tab === 'atasan' ? ' on' : ''}`} onClick={() => { setTab('atasan'); setSelected(new Set()); }}>Dari IKI Atasan</button>
          </div>
        )}

        {tab === 'atasan' && (
          <select className="iki-modal-select" value={atasanId} onChange={e => setAtasanId(e.target.value ? Number(e.target.value) : '')}>
            <option value="">— pilih dokumen IKI atasan —</option>
            {atasanCandidates.map(a => <option key={a.id} value={a.id}>{a.jabatan} · {a.nama} ({a.tahun})</option>)}
          </select>
        )}

        {indukGrup.size > 0 && (
          <p className="iki-modal-saring">
            {disaring
              ? 'Hanya indikator yang tertaut ke indikator RHK atasan grup ini (ditambah yang belum tertaut).'
              : 'Menampilkan semua indikator Renaksi.'}
            <button type="button" className="iki-link" onClick={() => setSemuaRenaksi(v => !v)}>
              {disaring ? 'Tampilkan semua' : 'Saring lagi'}
            </button>
          </p>
        )}

        <input className="iki-modal-search" placeholder="Cari…" value={search} onChange={e => setSearch(e.target.value)} />

        <div className="iki-modal-list">
          {loading && <div className="iki-modal-info">Memuat…</div>}
          {!loading && tab === 'renaksi' && shownRenaksi.length === 0 && (
            <div className="iki-modal-info">Tidak ada data Renaksi tahun {tahun}.</div>
          )}
          {!loading && tab === 'renaksi' && shownRenaksi.map(r => (
            <label key={r.renaksi_id} className="iki-modal-row">
              <input type="checkbox" checked={selected.has(`r${r.renaksi_id}`)} onChange={() => toggle(`r${r.renaksi_id}`)} />
              <div>
                <div className="iki-modal-row-title"><span className={`iki-lvl lvl-${r.level}`}>{r.level}</span> {r.rhk}</div>
                <div className="iki-modal-row-sub">{r.indikator} · <b className="mono">{r.target_tahunan}</b> · {r.jenis}</div>
                {dipakai.has(r.renaksi_id) && <div className="iki-src">↳ sudah dipakai di grup {dipakai.get(r.renaksi_id)}</div>}
              </div>
            </label>
          ))}
          {!loading && tab === 'atasan' && !atasanId && (
            <div className="iki-modal-info">Pilih dokumen IKI atasan dulu. RHK atasan menjadi kolom &quot;RHK yang diintervensi&quot;.</div>
          )}
          {!loading && tab === 'atasan' && atasanId !== '' && shownAtasan.length === 0 && atasanRows !== null && (
            <div className="iki-modal-info">{catatanAtasan ?? 'Dokumen atasan belum punya baris RHK.'}</div>
          )}
          {!loading && tab === 'atasan' && shownAtasan.map(({ a, k }) => (
            <label key={k} className="iki-modal-row">
              <input type="checkbox" checked={selected.has(k)} onChange={() => toggle(k)} />
              <div>
                <div className="iki-modal-row-title"><span className="iki-lvl lvl-atasan">No.{a.no_urut}</span> {a.rhk}</div>
                <div className="iki-modal-row-sub">{a.indikator} · <b className="mono">{a.target_tahunan}</b></div>
              </div>
            </label>
          ))}
        </div>

        <p className="iki-hint">
          {isiGrup
            ? 'Kartu kosong di grup ini diisi lebih dulu — RHK, indikator, cara hitung (ikut jenis indikator Renaksi), target tahunan & target TW; sisanya jadi kartu baru di grup yang sama. Kartu yang sudah berisi dan RHK atasan grup tidak disentuh.'
            : custom
            ? (tab === 'renaksi'
              ? 'Tiap baris terpilih menjadi baris tabel: kolom bertanda peran (RHK, indikator, cara hitung, target) terisi otomatis — tetap bisa diedit. Baris berurutan dengan RHK atasan yang sama digabung.'
              : 'RHK atasan terpilih masuk ke kolom bertanda "RHK yang diintervensi" sebagai baris baru — isi RHK Anda sendiri setelahnya.')
            : tab === 'renaksi'
              ? 'Tiap baris terpilih menjadi 1 grup RHK: teks RHK/indikator/cara hitung/target TW terisi otomatis — tetap bisa diedit.'
              : 'RHK atasan terpilih menjadi kolom "RHK yang diintervensi" grup baru — isi RHK Anda sendiri setelahnya.'}
        </p>
        <div className="iki-modal-actions">
          <PrimaButton variant="ghost" size="sm" onClick={onClose}>Batal</PrimaButton>
          <PrimaButton variant="success" size="sm" iconLeft={<Import size={14} />} onClick={submit}>{isiGrup ? 'Isi' : 'Tambahkan'} ({selected.size})</PrimaButton>
        </div>
      </div>
    </div>
  );
}

const ED_CSS = `
  .iki-ed-body { min-height: 100vh; background: #020F1C; color: #E6F1FB; font-family: 'Inter', ui-sans-serif, system-ui, sans-serif; padding-bottom: 120px; }
  .iki-topbar { position: sticky; top: 0; z-index: 200; display: flex; align-items: center; justify-content: space-between; padding: 10px 22px; min-height: 56px; background: rgba(4,44,83,0.92); backdrop-filter: blur(16px); border-bottom: 1px solid #0C447C; }
  .iki-brand { display: inline-flex; align-items: center; gap: 9px; font-weight: 800; font-size: 15px; color: #EF9F27; flex-wrap: wrap; }
  .iki-brand-sub { font-weight: 500; font-size: 11.5px; color: #85B7EB; max-width: 340px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .iki-back { background: rgba(255,255,255,0.06); border: 1px solid #0C447C; color: #B5D4F4; width: 30px; height: 30px; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }
  .iki-back:hover { border-color: #185FA5; color: #E6F1FB; }
  .iki-topbar-right { display: flex; align-items: center; gap: 12px; }
  .iki-badge { font-size: 10px; font-weight: 800; letter-spacing: .07em; padding: 3px 9px; border-radius: 99px; }
  .iki-badge.draft { background: rgba(124,92,252,0.16); color: #B9A6FF; border: 1px solid rgba(124,92,252,0.4); }
  .iki-badge.final { background: rgba(29,158,117,0.16); color: #7BE0BD; border: 1px solid rgba(29,158,117,0.4); }
  .iki-badge.dir { background: rgba(239,159,39,0.14); color: #F5C77E; border: 1px solid rgba(239,159,39,0.4); }
  .iki-badge.ubah { background: rgba(186,117,23,0.16); color: #FAC775; border: 1px solid rgba(186,117,23,0.45); }
  .iki-badge.custom { background: rgba(55,138,221,0.15); color: #8FC1F2; border: 1px solid rgba(55,138,221,0.4); }
  .iki-ed-main { max-width: 1120px; margin: 0 auto; padding: 26px 22px; }
  .iki-final-banner { display: flex; align-items: center; gap: 10px; background: rgba(29,158,117,0.1); border: 1px solid rgba(29,158,117,0.4); color: #7BE0BD; border-radius: 10px; padding: 10px 14px; font-size: 12.5px; font-weight: 600; margin-bottom: 18px; }
  .iki-stale-banner { display: flex; align-items: center; gap: 10px; background: rgba(186,117,23,0.12); border: 1px solid rgba(186,117,23,0.45); color: #F5C77E; border-radius: 10px; padding: 10px 14px; font-size: 12.5px; margin-bottom: 18px; }
  .iki-stale-banner span { flex: 1; line-height: 1.5; }
  .iki-stale-x { background: transparent; border: none; color: inherit; cursor: pointer; display: inline-flex; padding: 4px; border-radius: 6px; }
  .iki-stale-x:hover { background: rgba(255,255,255,0.08); }
  .iki-warn-box { display: flex; gap: 10px; background: rgba(186,117,23,0.1); border: 1px solid rgba(186,117,23,0.4); color: #F5C77E; border-radius: 10px; padding: 10px 14px; font-size: 12px; margin-bottom: 14px; line-height: 1.6; }
  .iki-warn-box svg { flex-shrink: 0; margin-top: 2px; }
  .iki-warn-item { color: #E8C9A0; }
  .iki-warn-ico { display: inline-flex; align-items: center; color: #F5C77E; }
  .iki-versi-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
  .iki-versi-head h3 { display: inline-flex; align-items: center; gap: 8px; margin: 0; font-size: 15px; font-weight: 800; }
  .iki-versi-hint { font-size: 12px; color: #85B7EB; line-height: 1.6; margin: 6px 0; }
  .iki-versi-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px; border: 1px solid #0C447C; border-radius: 8px; margin-bottom: 8px; font-size: 12.5px; }
  .iki-versi-meta { font-family: 'JetBrains Mono', monospace; font-size: 10.5px; color: #85B7EB; margin-top: 3px; }
  .iki-sec { background: #042C53; border: 1px solid #0C447C; border-radius: 12px; padding: 18px; margin-bottom: 18px; }
  .iki-sec-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 4px; }
  .iki-sec-actions { display: flex; gap: 8px; flex-wrap: wrap; }
  .iki-sec-title { font-size: 14px; font-weight: 800; margin: 0 0 14px; color: #EF9F27; letter-spacing: .02em; }
  .iki-sec-head .iki-sec-title { margin-bottom: 10px; }
  .iki-form-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
  .iki-f { display: flex; flex-direction: column; gap: 5px; font-size: 11.5px; color: #85B7EB; }
  .iki-f.wide { grid-column: 1 / -1; }
  .iki-f.grow { flex: 1; }
  .iki-f input, .iki-f textarea, .iki-f select { background: #020F1C; border: 1px solid #0C447C; border-radius: 6px; padding: 8px 10px; color: #E6F1FB; font-size: 12.5px; font-family: inherit; resize: vertical; }
  .iki-f input:focus, .iki-f textarea:focus, .iki-f select:focus { outline: none; border-color: #185FA5; }
  .iki-f input:disabled, .iki-f textarea:disabled, .iki-f select:disabled { opacity: .55; cursor: not-allowed; }
  .iki-f .mono, .iki-tw .mono { font-family: 'JetBrains Mono', monospace; }
  .iki-empty-rhk { border: 1px dashed #0C447C; border-radius: 10px; padding: 26px; text-align: center; color: #85B7EB; font-size: 12.5px; }
  .iki-group { border: 1px solid #0C447C; border-radius: 10px; padding: 14px; margin-bottom: 14px; background: rgba(2,15,28,0.45); }
  .iki-group-head { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 12px; }
  .iki-group-no { flex: none; width: 30px; height: 30px; border-radius: 8px; background: rgba(239,159,39,0.14); border: 1px solid rgba(239,159,39,0.4); color: #F5C77E; font-family: 'JetBrains Mono', monospace; font-weight: 800; display: inline-flex; align-items: center; justify-content: center; margin-top: 18px; }
  .iki-move { display: inline-flex; gap: 3px; }
  .iki-group-head .iki-move { flex-direction: column; gap: 2px; margin-top: 15px; }
  .iki-group-aksi { flex: none; display: flex; flex-direction: column; align-items: stretch; gap: 6px; }
  .iki-move-btn { width: 26px; height: 19px; padding: 0; display: inline-flex; align-items: center; justify-content: center; background: rgba(255,255,255,0.05); border: 1px solid #0C447C; color: #B5D4F4; border-radius: 6px; cursor: pointer; transition: all .12s; }
  .iki-move-btn:hover:not(:disabled) { border-color: #185FA5; color: #E6F1FB; background: rgba(255,255,255,0.09); }
  .iki-move-btn:disabled { opacity: .35; cursor: not-allowed; }
  .iki-rhk { border: 1px solid rgba(12,68,124,.6); border-radius: 8px; padding: 12px; margin-bottom: 10px; background: rgba(4,44,83,0.35); }
  .iki-rhk-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 10px; }
  .iki-rhk-grid .iki-f.wide { grid-column: span 2; }
  .iki-tw { width: 100%; border-collapse: collapse; font-size: 12px; }
  .iki-tw th { text-align: left; font-size: 10.5px; letter-spacing: .05em; color: #85B7EB; padding: 4px 6px; border-bottom: 1px solid #0C447C; }
  .iki-tw td { padding: 3px 4px; }
  .iki-tw td input { width: 100%; background: #020F1C; border: 1px solid #0C447C; border-radius: 5px; padding: 6px 8px; color: #E6F1FB; font-size: 12px; }
  .iki-tw td input:focus { outline: none; border-color: #185FA5; }
  .iki-tw td input:disabled { opacity: .55; }
  .iki-tw-rom { font-family: 'JetBrains Mono', monospace; font-weight: 700; color: #F5C77E; width: 34px; text-align: center; }
  .iki-tw td:nth-child(2) { width: 120px; }
  .iki-tw td:nth-child(4) { width: 130px; }
  .iki-rhk-foot { display: flex; align-items: center; justify-content: flex-end; gap: 10px; margin-top: 8px; }
  .iki-src { font-size: 10.5px; color: #7BE0BD; font-family: 'JetBrains Mono', monospace; margin-right: auto; }
  .iki-act { background: rgba(255,255,255,0.05); border: 1px solid #0C447C; color: #B5D4F4; width: 30px; height: 30px; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; transition: all .12s; }
  .iki-act:hover { border-color: #185FA5; color: #E6F1FB; }
  .iki-act.danger:hover { border-color: #E24B4A; color: #FCA5A5; background: rgba(226,75,74,0.1); }
  .iki-actions-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-top: 6px; }
  .iki-actions-left, .iki-actions-right { display: flex; gap: 8px; flex-wrap: wrap; }
  .iki-modal-bg { position: fixed; inset: 0; background: rgba(2,15,28,0.7); backdrop-filter: blur(4px); display: flex; align-items: center; justify-content: center; z-index: 1000; }
  .iki-modal { background: #042C53; border: 1px solid #0C447C; border-radius: 14px; padding: 20px; width: 430px; max-width: 94vw; max-height: 88vh; overflow-y: auto; display: flex; flex-direction: column; }
  .iki-modal-lg { width: 640px; }
  .iki-modal-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
  .iki-modal h3 { margin: 0; font-size: 15px; font-weight: 800; }
  .iki-tabs { display: flex; gap: 6px; margin-bottom: 12px; }
  .iki-modal-ctx { margin: 0 0 12px; padding: 8px 10px; border: 1px solid rgba(124,92,252,0.4); border-radius: 8px; background: rgba(124,92,252,0.1); font-size: 12px; line-height: 1.5; }
  .iki-modal-ctx span { display: block; font-size: 10px; font-weight: 800; letter-spacing: .05em; text-transform: uppercase; color: #B9A6FF; margin-bottom: 2px; }
  .iki-modal-saring { margin: 0 0 10px; font-size: 11.5px; line-height: 1.5; color: #85B7EB; }
  .iki-link { background: none; border: 0; padding: 0; margin-left: 8px; color: #EF9F27; font-weight: 700; font-size: 11.5px; cursor: pointer; text-decoration: underline; }
  .iki-tab { flex: 1; background: #020F1C; border: 1px solid #0C447C; color: #B5D4F4; border-radius: 8px; padding: 8px 10px; font-size: 12px; font-weight: 700; cursor: pointer; }
  .iki-tab.on { border-color: #1D9E75; color: #7BE0BD; background: rgba(29,158,117,0.1); }
  .iki-modal-select, .iki-modal-search { background: #020F1C; border: 1px solid #0C447C; border-radius: 6px; padding: 8px 10px; color: #E6F1FB; font-size: 12.5px; margin-bottom: 10px; width: 100%; }
  .iki-modal-select:focus, .iki-modal-search:focus { outline: none; border-color: #185FA5; }
  .iki-modal-list { flex: 1; min-height: 180px; max-height: 44vh; overflow-y: auto; border: 1px solid rgba(12,68,124,.6); border-radius: 8px; padding: 6px; margin-bottom: 10px; }
  .iki-modal-info { color: #85B7EB; font-size: 12px; text-align: center; padding: 30px 10px; }
  .iki-modal-row { display: flex; gap: 10px; align-items: flex-start; padding: 8px; border-radius: 6px; cursor: pointer; }
  .iki-modal-row:hover { background: rgba(255,255,255,0.04); }
  .iki-modal-row input { margin-top: 3px; }
  .iki-modal-row-title { font-size: 12.5px; font-weight: 600; line-height: 1.4; }
  .iki-modal-row-sub { font-size: 11px; color: #85B7EB; margin-top: 2px; }
  .iki-lvl { font-size: 9px; font-weight: 800; letter-spacing: .05em; text-transform: uppercase; padding: 2px 6px; border-radius: 5px; background: rgba(55,138,221,0.15); color: #8FC1F2; border: 1px solid rgba(55,138,221,0.4); margin-right: 4px; }
  .iki-lvl.lvl-sasaran { background: rgba(239,159,39,0.14); color: #F5C77E; border-color: rgba(239,159,39,0.4); }
  .iki-lvl.lvl-atasan { background: rgba(124,92,252,0.15); color: #B9A6FF; border-color: rgba(124,92,252,0.4); }
  .iki-hint { font-size: 11px; color: #85B7EB; line-height: 1.5; margin: 0 0 14px; }
  .iki-modal-actions { display: flex; justify-content: flex-end; gap: 10px; }
  .iki-sec-hint { font-size: 11.5px; color: #85B7EB; line-height: 1.5; margin: -6px 0 12px; }
  .iki-kertas { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; color: #85B7EB; }
  .iki-kertas select { background: #020F1C; border: 1px solid #0C447C; border-radius: 6px; padding: 6px 8px; color: #E6F1FB; font-size: 12px; font-family: inherit; }
  .iki-kertas select:disabled { opacity: .55; cursor: not-allowed; }
  .iki-cek { display: flex; align-items: flex-start; gap: 8px; font-size: 12px; color: #B5D4F4; margin: 12px 0 16px; cursor: pointer; line-height: 1.45; }
  .iki-cek input { margin-top: 2px; accent-color: #7C5CFC; }

  /* ── LIGHT THEME ── */
  [data-theme="light"] .iki-ed-body { background: #F5F5F7; color: #0F0F12; }
  [data-theme="light"] .iki-topbar { background: rgba(255,255,255,0.92); border-bottom-color: rgba(0,0,0,.1); box-shadow: 0 2px 12px rgba(15,15,18,.06); }
  [data-theme="light"] .iki-brand { color: #B26B00; }
  [data-theme="light"] .iki-brand-sub { color: #6B7280; }
  [data-theme="light"] .iki-back { background: #F3F4F6; border-color: rgba(0,0,0,.1); color: #4B5563; }
  [data-theme="light"] .iki-sec { background: #FFFFFF; border-color: rgba(0,0,0,.1); box-shadow: 0 1px 3px rgba(15,15,18,.06); }
  [data-theme="light"] .iki-sec-title { color: #B26B00; }
  [data-theme="light"] .iki-f { color: #6B7280; }
  [data-theme="light"] .iki-f input, [data-theme="light"] .iki-f textarea, [data-theme="light"] .iki-f select { background: #F9FAFB; border-color: rgba(0,0,0,.12); color: #0F0F12; }
  [data-theme="light"] .iki-badge.custom { background: #E0EDFB; color: #1E5FA5; border-color: rgba(55,138,221,.45); }
  [data-theme="light"] .iki-sec-hint, [data-theme="light"] .iki-kertas { color: #6B7280; }
  [data-theme="light"] .iki-kertas select { background: #F9FAFB; border-color: rgba(0,0,0,.12); color: #0F0F12; }
  [data-theme="light"] .iki-cek { color: #374151; }
  [data-theme="light"] .iki-group { background: #FAFAFB; border-color: rgba(0,0,0,.09); }
  [data-theme="light"] .iki-rhk { background: #FFFFFF; border-color: rgba(0,0,0,.09); }
  [data-theme="light"] .iki-tw th { color: #6B7280; border-bottom-color: rgba(0,0,0,.1); }
  [data-theme="light"] .iki-tw td input { background: #F9FAFB; border-color: rgba(0,0,0,.12); color: #0F0F12; }
  [data-theme="light"] .iki-empty-rhk { border-color: rgba(0,0,0,.12); color: #6B7280; }
  [data-theme="light"] .iki-act { background: #F3F4F6; border-color: rgba(0,0,0,.1); color: #4B5563; }
  [data-theme="light"] .iki-move-btn { background: #F3F4F6; border-color: rgba(0,0,0,.1); color: #4B5563; }
  [data-theme="light"] .iki-move-btn:hover:not(:disabled) { border-color: #185FA5; color: #0F0F12; background: #E8EEF6; }
  [data-theme="light"] .iki-modal { background: #FFFFFF; border-color: rgba(0,0,0,.1); }
  [data-theme="light"] .iki-tab { background: #F9FAFB; border-color: rgba(0,0,0,.12); color: #4B5563; }
  [data-theme="light"] .iki-tab.on { border-color: #1D9E75; color: #067154; background: rgba(29,158,117,0.08); }
  [data-theme="light"] .iki-modal-select, [data-theme="light"] .iki-modal-search { background: #F9FAFB; border-color: rgba(0,0,0,.12); color: #0F0F12; }
  [data-theme="light"] .iki-modal-list { border-color: rgba(0,0,0,.1); }
  [data-theme="light"] .iki-modal-row:hover { background: #F3F4F6; }
  [data-theme="light"] .iki-modal-row-sub, [data-theme="light"] .iki-modal-info, [data-theme="light"] .iki-hint { color: #6B7280; }
  [data-theme="light"] .iki-src { color: #067154; }
  [data-theme="light"] .iki-modal-ctx { background: rgba(124,92,252,0.06); }
  [data-theme="light"] .iki-modal-ctx span { color: #5B21B6; }
  [data-theme="light"] .iki-modal-saring { color: #475569; }
  [data-theme="light"] .iki-link { color: #BA7517; }
  [data-theme="light"] .iki-stale-banner { background: #FEF6E7; border-color: rgba(186,117,23,0.4); color: #92610A; }
  [data-theme="light"] .iki-warn-box { background: #FEF6E7; border-color: rgba(186,117,23,0.4); color: #92610A; }
  [data-theme="light"] .iki-warn-item { color: #A16207; }
  [data-theme="light"] .iki-warn-ico { color: #B26B00; }
  [data-theme="light"] .iki-versi-hint, [data-theme="light"] .iki-versi-meta { color: #6B7280; }
  [data-theme="light"] .iki-versi-row { border-color: rgba(0,0,0,.12); }

  /* Layar sempit: kisi Data Pribadi 3 kolom (dan RHK 4 kolom) dulu memaksa halaman selebar ± 572 px di
     ponsel 375 px — sejak awal, semua varian (terukur 2026-10-21). Ditaruh paling akhir supaya menang. */
  @media (max-width: 760px) {
    .iki-ed-main { padding: 16px 12px; }
    .iki-form-grid, .iki-rhk-grid { grid-template-columns: minmax(0, 1fr); }
    .iki-topbar { padding: 10px 14px; flex-wrap: wrap; row-gap: 6px; }
    .iki-brand-sub { display: none; }
    .iki-sec { padding: 14px 12px; }
    /* Dua tombol bertumpuk (Isi dari Renaksi + RHK) selebar 122 px mendesak kepala grup keluar kartu → baris sendiri. */
    .iki-group-head { flex-wrap: wrap; }
    .iki-group-aksi { flex-direction: row; flex-basis: 100%; justify-content: flex-end; flex-wrap: wrap; }
  }
`;
