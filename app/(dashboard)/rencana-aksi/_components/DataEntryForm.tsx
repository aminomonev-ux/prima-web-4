'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import {
  Database, Plus, Sliders, Tag, AlertCircle, FileUp, AlertTriangle, X,
} from 'lucide-react';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import PrimaButton from '@/components/ui/PrimaButton';
import { tulisDesimal } from '@/lib/shared/desimal';
import PrimaNumberField from '@/components/ui/PrimaNumberField';
import DeleteIcon from '@/components/ui/DeleteIcon';
import DownloadButton from '@/components/ui/DownloadButton';
import { toast } from 'sonner';
import SoftSelect from '@/components/ui/SoftSelect';
import Tip from '@/components/ui/Tip';
import type { RaRow, RaLevel, RaJenis } from '../_lib/types';
import { usePenanda } from '../_lib/penanda';
import { deriveTargetQuarters, BULAN_LABELS, capaianTahunan } from '../_lib/types';
import {
  apiUpsert, apiDelete, apiList, apiListAll, apiPaguPerubahan, apiPaguRko, apiUbahPaguPerubahan, PaguRenaksiError, TautanAnakError,
  VersionConflictError, PAGU_RKO_KOSONG, type AgregatSubRko, type PaguRkoTahun, type UpsertPayload,
} from '../_lib/api';
import { tanyaAlasanPagu } from '@/components/renaksi/alasan-pagu';
import {
  alasanTolakRincian, jumlahPerSumber, kunciSumber, paguSendiri, rapikanSumber, totalBerlaku, type RincianPagu,
} from '@/lib/renaksi/pagu';
import { kunciSub, terpakaiRkoSub } from '@/lib/kinerja/pagu-renaksi';
import PaguSumberEditor from './PaguSumberEditor';
import { kalimatPemakai, kalimatPemakaiId } from '@/lib/renaksi/pemakai';
import { INDUK_LEVEL, namaEntitas, indikatorInduk, entitasAnak, indikatorEntitas, denganNilaiTersimpan } from '@/lib/renaksi/rantai';
import {
  pjEfektifBaris, peringatanTagPj, labelPj,
  type BarisPjHierarki, type PjMaster, type UnitPjRingkas,
} from '@/lib/renaksi/pj';
import { exportListPdf, exportListXlsx } from '../_lib/exports';
import ImportRenaksiModal from './ImportRenaksiModal';
import { useIzinRenaksi } from '../_lib/izin';
import DataEntryTabel from './DataEntryTabel';

interface Props {
  level: RaLevel;
  rows: RaRow[];
  selectedYear: number;
  onReload: () => Promise<void>;
  notify: (msg: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
  /** Baris yang harus langsung terbuka dalam mode edit — dikirim saat pengguna
   *  datang dari Realisasi Kinerja untuk mengubah Target/Jenis. Dibersihkan oleh
   *  induk saat pengguna berpindah menu, bukan oleh komponen ini. */
  fokusEditId?: number | null;
}

/** Rincian tersimpan baris; data yang belum termigrasi (angka tanpa rincian) dibaca sebagai "tanpa sumber". */
function rincianTersimpan(row: RaRow): RincianPagu[] {
  if (row.pagu_rincian?.length) return row.pagu_rincian.map(r => ({ ...r }));
  return row.anggaran_nominal != null ? [{ sumber: '', pagu: row.anggaran_nominal, pagu_perubahan: null }] : [];
}

export default function DataEntryForm({ level, rows, selectedYear, onReload, notify, fokusEditId }: Props) {
  const penanda = usePenanda();
  const izin = useIzinRenaksi();
  const [importOpen, setImportOpen] = useState(false);
  // Form hidup di panel samping supaya tabel bisa selebar halaman (konsep tabel-data-entry, pilihan B).
  const [panelTerbuka, setPanelTerbuka] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  // Potret isian saat panel dibuka; menutup panel dengan isian yang berbeda ditanya dulu.
  const dasarRef = useRef<string | null>(null);

  const [sasaran, setSasaran]       = useState('');
  const [tujuan, setTujuan]         = useState('');
  const [outcomeProgram, setOutcomeProgram]       = useState('');
  const [outcomeKegiatan, setOutcomeKegiatan]     = useState('');
  const [outcomeSubKegiatan, setOutcomeSubKegiatan] = useState('');
  const [program, setProgram]       = useState('');
  const [kegiatan, setKegiatan]     = useState('');
  const [subKegiatan, setSubKeg]    = useState('');
  const [indikator, setIndikator]   = useState('');
  const [kode, setKode]             = useState('');
  const [satuan, setSatuan]         = useState('Persen');
  const [jenis, setJenis]           = useState<RaJenis>('Akumulatif');
  const [targetRpjmd, setTargetRpjmd]   = useState(100);
  const [targetTahunan, setTargetTahunan] = useState(100);
  const [q1, setQ1] = useState(25); const [q2, setQ2] = useState(25);
  const [q3, setQ3] = useState(25); const [q4, setQ4] = useState(25);
  const [paguRincian, setPaguRincian] = useState<RincianPagu[]>([]);
  const [paguStatus, setPaguStatus] = useState<{ aktif: boolean; dimulai_pada: string | null }>({ aktif: false, dimulai_pada: null });
  const [sibukPerubahan, setSibukPerubahan] = useState(false);
  const [sumberMaster, setSumberMaster] = useState<string[]>([]);
  const [paguRko, setPaguRko] = useState<PaguRkoTahun>(PAGU_RKO_KOSONG);
  // R3: null = belum diisi, 0 = nol nyata
  const [bulanTarget, setBulanTarget] = useState<(number | null)[]>(() => Array(12).fill(null));
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingVersion, setEditingVersion] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<RaRow | null>(null);

  // Baris INDUK level ini — bukan cuma namanya. Rantai pilihan mengambil indikator induk dari
  // baris yang sama, jadi daftar induk dan daftar indikatornya tidak boleh terpisah.
  const [indukRows, setIndukRows] = useState<RaRow[]>([]);
  // Khusus sub-kegiatan: baris program dipakai menyaring kegiatan lewat indikator program.
  const [programRows, setProgramRows] = useState<RaRow[]>([]);
  // Tautan yang DISIMPAN: id baris indikator induk langsung.
  const [indukIndikatorId, setIndukIndikatorId] = useState<number | null>(null);
  const [pjId, setPjId] = useState<number | null>(null);
  const [daftarPj, setDaftarPj] = useState<PjMaster[]>([]);
  const [unitPj, setUnitPj] = useState<UnitPjRingkas[]>([]);
  const [mappingBlud, setMappingBlud] = useState<{ unit_pk: string; blud_pj_label: string }[]>([]);
  const [semuaRows, setSemuaRows] = useState<RaRow[]>([]);
  // Khusus sub-kegiatan: indikator program hanya menyaring daftar kegiatan, tidak disimpan.
  const [programIndikatorId, setProgramIndikatorId] = useState<number | null>(null);
  const [indikatorBaru, setIndikatorBaru] = useState(false);

  const levelRows = rows.filter(r => r.level === level);
  const isSub = level === 'sub-kegiatan';
  // Hanya tiga level bawah yang bernomenklatur (3/5/6 segmen kode); tujuan &
  // sasaran tidak punya kode, jadi isiannya tidak ditampilkan di sana.
  const punyaKode = level === 'program' || level === 'kegiatan' || isSub;
  // Opsi A: untuk sub-kegiatan, q1-q4 di-derive dari target bulanan (preview live).
  const derivedQ = deriveTargetQuarters(bulanTarget, jenis);

  useEffect(() => {
    // Jangan kosongkan form kalau ada permintaan membuka baris tertentu (datang
    // dari Realisasi Kinerja). Tanpa penjaga ini, di dev StrictMode efek berjalan
    // dua kali dan lintasan kedua menghapus isian yang baru saja dimuat.
    if (fokusEditId != null) return;
    resetForm();
  }, [level, fokusEditId]);

  // Fetch baris induk sesuai level: nama untuk dropdown, indikator untuk rantai pilihan.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const levelInduk = INDUK_LEVEL[level];
        const [induk, programs] = await Promise.all([
          levelInduk ? apiList(selectedYear, levelInduk) : Promise.resolve([] as RaRow[]),
          level === 'sub-kegiatan' ? apiList(selectedYear, 'program') : Promise.resolve([] as RaRow[]),
        ]);
        if (!cancelled) { setIndukRows(induk); setProgramRows(programs); }
      } catch (err) {
        if (!cancelled) notify((err as Error).message || 'Gagal muat opsi parent', 'error');
      }
    })();
    return () => { cancelled = true; };
  }, [level, selectedYear, notify]);

  // Master PJ global + unit/peta BLUD.
  useEffect(() => {
    const ac = new AbortController();
    void (async () => {
      try {
        const r = await fetch('/api/rencana-aksi/pj?include_inactive=true', { cache: 'no-store', signal: ac.signal });
        const b = r.ok ? await r.json() as { ok?: boolean; rows?: PjMaster[] } : null;
        if (!ac.signal.aborted) setDaftarPj(b?.rows ?? []);
      } catch { /* daftar PJ opsional — dropdown tetap kosong bila gagal */ }
      try {
        const r = await fetch('/api/rencana-aksi/pj/units', { cache: 'no-store', signal: ac.signal });
        const b = r.ok ? await r.json() as {
          ok?: boolean; units?: Array<{ nama_unit: string; level: UnitPjRingkas['level']; active: boolean }>;
          mapping?: { unit_pk: string; blud_pj_label: string }[];
        } : null;
        if (!ac.signal.aborted) {
          setUnitPj(b?.units ?? []);
          setMappingBlud(b?.mapping ?? []);
        }
      } catch { /* peringatan unit opsional */ }
    })();
    return () => ac.abort();
  }, [selectedYear]);

  // Seluruh baris tahun ini untuk pratinjau warisan PJ — dimuat ulang saat `rows` berubah
  // (sesudah Simpan/Reload), agar baris yang baru disimpan langsung terbaca sebagai leluhur.
  useEffect(() => {
    const ac = new AbortController();
    void (async () => {
      try {
        const all = await apiListAll(selectedYear, ac.signal);
        if (!ac.signal.aborted) setSemuaRows(all);
      } catch { /* pratinjau warisan opsional */ }
    })();
    return () => ac.abort();
  }, [selectedYear, rows]);

  // Status anggaran perubahan tahun ini + daftar sumber dana Master Rekening E-Anggaran (konsep
  // renaksi-pagu-rko §6a). Master hanya bahan pilihan: tanpa akses E-Anggaran daftarnya kosong dan
  // sumber tetap bisa diketik — Renaksi yang jadi sumber besarnya.
  useEffect(() => {
    if (!isSub) return;
    const ac = new AbortController();
    void (async () => {
      try { setPaguStatus(await apiPaguPerubahan(selectedYear, ac.signal)); }
      catch (err) { if (!ac.signal.aborted) notify((err as Error).message || 'Gagal memuat status Pagu Perubahan', 'error'); }
      // Hanya keterangan: gagal memuatnya tidak menghalangi mengisi pagu.
      try { setPaguRko(await apiPaguRko(selectedYear, ac.signal)); } catch { if (!ac.signal.aborted) setPaguRko(PAGU_RKO_KOSONG); }
      try {
        const r = await fetch(`/api/kinerja/master?tahun=${selectedYear}&tipe=sumber_anggaran`, { cache: 'no-store', signal: ac.signal });
        const b = r.ok ? await r.json() as { rows?: Array<{ nama?: string }> } : null;
        if (!ac.signal.aborted) setSumberMaster((b?.rows ?? []).map(x => rapikanSumber(x.nama)).filter(Boolean));
      } catch { if (!ac.signal.aborted) setSumberMaster([]); }
    })();
    return () => ac.abort();
  }, [isSub, selectedYear, notify]);

  const opsiSumber = (() => {
    const peta = new Map<string, string>();
    for (const s of [...sumberMaster, ...rows.flatMap(r => (r.pagu_rincian ?? []).map(x => x.sumber))]) {
      const k = kunciSumber(s);
      if (k && !peta.has(k)) peta.set(k, rapikanSumber(s));
    }
    return [...peta.values()].sort((a, b) => a.localeCompare(b, 'id'));
  })();

  async function ubahBabakPerubahan(aksi: 'mulai' | 'batal') {
    const ok = await confirmDialog(aksi === 'mulai'
      ? {
          title: `Mulai Pagu Perubahan ${selectedYear}?`,
          message: `Pagu Murni seluruh sub kegiatan ${selectedYear} dibekukan. Perubahan anggaran diisi di kolom Perubahan; `
            + 'baris yang kolom Perubahannya kosong tetap memakai angka Murni.\n\nBisa dibatalkan selama belum ada pagu Perubahan yang diisi.',
          confirmLabel: 'Mulai Perubahan', variant: 'warning',
        }
      : {
          title: `Batalkan Pagu Perubahan ${selectedYear}?`,
          message: 'Kolom Perubahan hilang dan pagu Murni bisa disunting lagi.',
          confirmLabel: 'Batalkan Perubahan', variant: 'warning',
        });
    if (!ok) return;
    setSibukPerubahan(true);
    try {
      setPaguStatus(await apiUbahPaguPerubahan(selectedYear, aksi));
      notify(aksi === 'mulai' ? `Anggaran perubahan ${selectedYear} dimulai. Pagu murni tidak bisa diubah lagi.` : `Anggaran perubahan ${selectedYear} dibatalkan.`, 'success');
    } catch (err) {
      notify((err as Error).message || 'Gagal mengubah status anggaran perubahan', 'error');
    } finally {
      setSibukPerubahan(false);
    }
  }

  const namaOpsiInduk = Array.from(new Set(indukRows.map(namaEntitas).filter(Boolean)));
  const namaOpsiProgram = Array.from(new Set(programRows.map(namaEntitas).filter(Boolean)));
  const opsiProgramSelect = level === 'sub-kegiatan' ? namaOpsiProgram : namaOpsiInduk;

  // ── Rantai pilihan (lib/renaksi/rantai.ts, konsep §4–§5) ─────────────────
  const konteksInduk = level === 'sasaran' ? { nama: tujuan }
    : level === 'program' ? { nama: sasaran }
    : level === 'kegiatan' ? { nama: program }
    : level === 'sub-kegiatan' ? { nama: kegiatan, program }
    : { nama: '' };
  const indukIndikatorLabel = level === 'sasaran' ? 'Indikator Tujuan'
    : level === 'program' ? 'Indikator Sasaran'
    : level === 'kegiatan' ? 'Indikator Program'
    : 'Indikator Kegiatan';

  // Indikator induk yang boleh dipilih untuk entitas yang sedang diisi.
  const opsiIndukIndikator = level === 'tujuan' ? [] : indikatorInduk(indukRows, level, konteksInduk);
  // Sub-kegiatan: indikator PROGRAM menyaring kegiatan; indikator KEGIATAN yang disimpan.
  const opsiProgramIndikator = level === 'sub-kegiatan'
    ? indikatorInduk(programRows, 'kegiatan', { nama: program }) : [];
  const opsiProgramUntukLevel = level === 'sub-kegiatan' ? opsiProgramIndikator : opsiIndukIndikator;
  // Kegiatan tersimpan tetap tampil walau di luar daftar tersaring (baris lama bertautan kosong
  // membuka Edit tanpa Indikator Program) — kalau tidak, pemilihnya terbaca kosong padahal terisi.
  const opsiKegiatan = denganNilaiTersimpan(
    level === 'sub-kegiatan' && programIndikatorId != null
      ? entitasAnak(indukRows, 'kegiatan', programIndikatorId, program)
      : [],
    level === 'sub-kegiatan' ? kegiatan : '');

  // Indikator milik entitas ini (opsi "indikator sendiri"). `uk_tahun_level_ind` membuat tiap
  // teks di daftar ini = SATU baris yang sudah ada. Saat Edit, memilih indikator baris lain
  // menabrak kunci unik, jadi hanya indikator baris ini sendiri yang ditawarkan; saat Tambah,
  // memilihnya membuka baris itu untuk disunting (onChange pemilih indikator di bawah).
  const namaEntitasSendiri = (level === 'kegiatan' ? kegiatan
    : level === 'sub-kegiatan' ? subKegiatan : program).trim();
  const indikatorBarisDiedit = editingId != null ? rows.find(r => r.id === editingId)?.indikator ?? '' : null;
  const opsiIndikatorSendiri = level === 'tujuan' ? []
    : indikatorBarisDiedit != null ? (indikatorBarisDiedit ? [indikatorBarisDiedit] : [])
    : indikatorEntitas(rows, level, { nama: namaEntitasSendiri, program });
  const opsiIndikatorTampil = denganNilaiTersimpan(opsiIndikatorSendiri, indikator);

  /** Opsi select indikator induk; nilai tersimpan yang tak ada di daftar tetap ditampilkan. */
  function opsiSelect(o: { id: number; indikator: string }[], terpilih: number | null) {
    const daftar = [{ value: '', label: '— Pilih Indikator —' },
      ...o.map(x => ({ value: String(x.id), label: x.indikator }))];
    if (terpilih != null && !o.some(x => x.id === terpilih)) {
      daftar.splice(1, 0, { value: String(terpilih), label: '(tersimpan) indikator induk ini tidak ada di daftar' });
    }
    return daftar;
  }

  function resetForm() {
    setSasaran(''); setTujuan(''); setProgram(''); setKegiatan(''); setSubKeg(''); setIndikator('');
    setOutcomeProgram(''); setOutcomeKegiatan(''); setOutcomeSubKegiatan('');
    setKode('');
    setSatuan('Persen'); setJenis('Akumulatif');
    setTargetRpjmd(100); setTargetTahunan(100);
    setQ1(25); setQ2(25); setQ3(25); setQ4(25);
    setPaguRincian([]);
    setBulanTarget(Array(12).fill(0));
    setIndukIndikatorId(null);
    setProgramIndikatorId(null);
    setIndikatorBaru(false);
    setPjId(null);
    setEditingId(null);
    setEditingVersion(null);
    setPanelTerbuka(false);
    dasarRef.current = null;
  }

  const potretForm = JSON.stringify([
    sasaran, tujuan, outcomeProgram, outcomeKegiatan, outcomeSubKegiatan, program, kegiatan, subKegiatan,
    indikator, kode, satuan, jenis, targetRpjmd, targetTahunan, q1, q2, q3, q4, paguRincian, bulanTarget,
    indukIndikatorId, programIndikatorId, pjId,
  ]);
  useEffect(() => {
    if (panelTerbuka && dasarRef.current === null) dasarRef.current = potretForm;
  }, [panelTerbuka, potretForm]);

  function bukaTambah() {
    resetForm();
    setPanelTerbuka(true);
  }

  async function tutupPanel() {
    if (busy) return;
    if (dasarRef.current !== null && dasarRef.current !== potretForm) {
      const buang = await confirmDialog({
        title: 'Buang isian yang belum disimpan?',
        message: 'Isian di form ini belum disimpan. Kalau panel ditutup, isian itu hilang.',
        confirmLabel: 'Buang isian', cancelLabel: 'Kembali ke form', variant: 'warning',
      });
      if (!buang) return;
    }
    resetForm();
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const nm = indikator.trim();
    if (!nm) { toast.error('Nama indikator tidak boleh kosong!'); return; }
    if (!program.trim()) {
      toast.error(level === 'sasaran' ? 'Nama sasaran tidak boleh kosong!' : 'Nama program tidak boleh kosong!');
      return;
    }
    if (level === 'sasaran' && !tujuan.trim()) {
      toast.error('Tujuan wajib diisi untuk Sasaran!'); return;
    }
    if (level === 'program' && !sasaran.trim()) {
      toast.error('Sasaran wajib diisi untuk Program!'); return;
    }
    if ((level === 'kegiatan' || level === 'sub-kegiatan') && !kegiatan.trim()) {
      toast.error('Nama kegiatan tidak boleh kosong!'); return;
    }
    if (level === 'sub-kegiatan' && !subKegiatan.trim()) {
      toast.error('Nama sub kegiatan tidak boleh kosong!'); return;
    }
    // Konsep §6.1: baris BARU wajib tertaut. Baris lama yang tautannya kosong tidak dipaksa —
    // "perbaiki satu angka" tidak boleh berubah jadi "petakan setahun".
    if (level !== 'tujuan' && editingId == null && indukIndikatorId == null) {
      toast.error(`Pilih ${indukIndikatorLabel} dulu — itu yang menentukan baris ini menjabarkan indikator induk yang mana.`);
      return;
    }
    if (isSub) {
      const alasanPagu = alasanTolakRincian(paguRincian, paguLama, paguStatus.aktif);
      if (alasanPagu) { toast.error(alasanPagu); return; }
    }

    // Jenis mengubah CARA realisasi dihitung, bukan sekadar angkanya: Akumulatif
    // menjumlah empat triwulan, Progres Positif/Negatif mengambil nilai terakhir,
    // dan Progres Negatif membalik arah penilaian. Satu indikator hijau bisa
    // langsung jadi merah tanpa satu data pun disentuh — jadi tunjukkan angka
    // sebelum–sesudahnya, bukan kalimat teori tentang rumus.
    if (barisAsli && jenis !== barisAsli.jenis) {
      const sebelum = capaianTahunan(barisAsli);
      const sesudah = capaianTahunan({ ...barisAsli, jenis, target_tahunan: targetTahunan });
      const persen = (p: number | null) => p === null ? '— (realisasi belum diisi)' : `${p.toFixed(2)}%`;
      // Kalau target ikut diubah, angka "sesudah" memuat KEDUA perubahan. Tanpa
      // catatan ini orang akan mengira seluruh lonjakannya akibat jenis saja.
      const catatanTarget = targetBerubah
        ? `\n\n(Angka "setelah" sudah termasuk target tahunan yang Anda ubah jadi ${tulisDesimal(targetTahunan)}.)`
        : '';
      const ok = await confirmDialog({
        title: 'Ubah jenis indikator?',
        message:
          `${barisAsli.jenis} → ${jenis}\n\n` +
          `Cara realisasi dihitung ikut berubah, padahal datanya tidak Anda sentuh.\n\n` +
          `Capaian sekarang : ${persen(sebelum)}\n` +
          `Setelah diubah   : ${persen(sesudah)}\n\n` +
          `Angka ini juga yang muncul di Realisasi Kinerja dan di laporan cetak.` +
          catatanTarget,
        confirmLabel: 'Ya, ubah jenisnya',
        cancelLabel: 'Batal',
        variant: 'warning',
      });
      if (!ok) return;
    }

    setBusy(true);
    try {
      const muatan: UpsertPayload = {
        id: editingId,
        expected_version: editingVersion,
        tahun: selectedYear,
        level,
        sasaran: level === 'program' ? sasaran.trim() : null,
        tujuan: level === 'sasaran' ? tujuan.trim() : null,
        outcome_program:      level === 'program'      ? (outcomeProgram.trim()    || null) : null,
        outcome_kegiatan:     level === 'kegiatan'     ? (outcomeKegiatan.trim()   || null) : null,
        outcome_sub_kegiatan: level === 'sub-kegiatan' ? (outcomeSubKegiatan.trim()|| null) : null,
        program: program.trim(),
        kegiatan: (level === 'kegiatan' || level === 'sub-kegiatan') ? kegiatan.trim() : null,
        sub_kegiatan: level === 'sub-kegiatan' ? subKegiatan.trim() : null,
        indikator: nm,
        // Tujuan & sasaran tidak bernomenklatur — kirim null, jangan sisa ketikan
        // dari level lain yang kebetulan masih ada di state.
        kode: punyaKode ? (kode.trim() || null) : null,
        jenis, satuan: satuan.trim(),
        target_rpjmd: targetRpjmd, target_tahunan: targetTahunan,
        q1_target: q1, q2_target: q2, q3_target: q3, q4_target: q4,
        pagu_rincian: isSub ? paguRincian : undefined,
        bulan_target: isSub ? bulanTarget : null,
        // Hanya tautan INDUK LANGSUNG yang disimpan; indikator program di level sub hanya
        // menyaring daftar kegiatan, tidak pernah jadi isi kolom.
        induk_indikator_id: level === 'tujuan' ? null : indukIndikatorId,
        pj_id: pjId,
      };
      // Pagu yang diturunkan sampai di bawah RKO E-Anggaran ditahan server; bisa diteruskan dengan
      // alasan (konsep renaksi-pagu-rko Tahap D). Batal = isian tetap di form.
      let jawab: Awaited<ReturnType<typeof apiUpsert>>;
      try {
        jawab = await apiUpsert(muatan);
      } catch (e) {
        if (!(e instanceof PaguRenaksiError)) throw e;
        const alasan = await tanyaAlasanPagu(e.jawaban, 'renaksi');
        if (!alasan) return;
        jawab = await apiUpsert({ ...muatan, alasan_pagu_renaksi: alasan });
      }
      const { dipakai, perubahan } = jawab;
      notify(
        (editingId ? `Berhasil memperbarui data entry: ${nm}` : `Berhasil menambah data entry baru: ${nm}`)
        + (namaEntitasBerubah
          ? ` — nama ${level.replace('-', ' ')} ikut diperbarui di seluruh baris turunannya.`
          : '')
        + (perubahan === 'induk' || perubahan === 'nama-induk'
          ? ` — ${level.replace('-', ' ')} ini beserta baris indikator lain & turunannya ikut pindah ke induk baru.`
          : ''),
        'success',
      );
      const kalimatDipakai = kalimatPemakai(dipakai, perubahan ?? 'nama');
      if (kalimatDipakai) notify(kalimatDipakai, 'info');
      resetForm();
      await onReload();
    } catch (err) {
      notify((err as Error).message || 'Gagal menyimpan', 'error');
      // L51: versi baris berubah di server — refresh list; form dibiarkan terisi
      // supaya user bisa banding & terapkan ulang perubahannya.
      if (err instanceof VersionConflictError) await onReload();
    } finally {
      setBusy(false);
    }
  };

  // useCallback, bukan fungsi biasa: efek "mendarat dari Realisasi Kinerja" memanggilnya, dan
  // sejak baris induk ikut dibaca (untuk menurunkan Indikator Program di level sub-kegiatan)
  // identitasnya berubah setiap render — tanpa ini daftar dependensi efek itu tidak bisa jujur.
  const handleEdit = useCallback((row: RaRow) => {
    setEditingId(row.id);
    setEditingVersion(row.version);
    setSasaran(row.sasaran ?? '');
    setTujuan(row.tujuan ?? '');
    setOutcomeProgram(row.outcome_program ?? '');
    setOutcomeKegiatan(row.outcome_kegiatan ?? '');
    setOutcomeSubKegiatan(row.outcome_sub_kegiatan ?? '');
    setProgram(row.program);
    setKegiatan(row.kegiatan ?? '');
    setSubKeg(row.sub_kegiatan ?? '');
    setIndikator(row.indikator);
    setIndukIndikatorId(row.induk_indikator_id ?? null);
    setPjId(row.pj_id ?? null);
    // Sub-kegiatan: indikator program hanya bisa ditebak lewat induk dari baris kegiatan.
    setProgramIndikatorId(level === 'sub-kegiatan'
      ? (indukRows.find(r => r.id === row.induk_indikator_id)?.induk_indikator_id ?? null)
      : null);
    setIndikatorBaru(false);
    setKode(row.kode ?? '');
    setSatuan(row.satuan); setJenis(row.jenis);
    setTargetRpjmd(row.target_rpjmd); setTargetTahunan(row.target_tahunan);
    setQ1(row.q1_target); setQ2(row.q2_target);
    setQ3(row.q3_target); setQ4(row.q4_target);
    setPaguRincian(rincianTersimpan(row));
    setBulanTarget(Array.isArray(row.bulan_target) && row.bulan_target.length === 12
      ? row.bulan_target.slice() : Array(12).fill(null));
    // Potret baru diambil sesudah isian baris ini terpasang (efek di atas).
    dasarRef.current = null;
    setPanelTerbuka(true);
    panelRef.current?.scrollTo({ top: 0 });
  }, [level, indukRows]);

  const pjTerpilih = pjId != null ? (daftarPj.find(p => p.id === pjId) ?? null) : null;
  const pjEfektif = (() => {
    if (pjId != null || semuaRows.length === 0) return null;
    if (!program.trim() && !kegiatan.trim() && !subKegiatan.trim()) return null;
    const barisKini: BarisPjHierarki = {
      id: editingId ?? -1,
      level,
      program: program.trim(),
      kegiatan: (level === 'kegiatan' || level === 'sub-kegiatan') ? (kegiatan.trim() || null) : null,
      sub_kegiatan: level === 'sub-kegiatan' ? (subKegiatan.trim() || null) : null,
      tujuan: level === 'sasaran' ? (tujuan.trim() || null) : null,
      sasaran: level === 'program' ? (sasaran.trim() || null) : null,
      induk_indikator_id: indukIndikatorId,
      pj_id: null,
    };
    return pjEfektifBaris(barisKini, semuaRows.map(r => ({
      id: r.id, level: r.level, program: r.program, kegiatan: r.kegiatan, sub_kegiatan: r.sub_kegiatan,
      tujuan: r.tujuan, sasaran: r.sasaran, induk_indikator_id: r.induk_indikator_id, pj_id: r.pj_id ?? null,
    })));
  })();
  const peringatanPj = pjTerpilih ? peringatanTagPj(level, pjTerpilih, unitPj, mappingBlud) : [];

  // Baris asli yang sedang diedit — pembanding untuk memberi tahu akibat perubahan
  // Target/Jenis. null saat menambah data baru (tidak ada "sebelum"-nya).
  const barisAsli = editingId != null ? (rows.find(r => r.id === editingId) ?? null) : null;
  const paguLama = barisAsli ? rincianTersimpan(barisAsli) : [];
  // Pagu milik indikator (konsep §2 no. 5): sub kegiatan = Σ indikatornya, isian layar menggantikan baris ini.
  const saudaraSub = isSub && subKegiatan.trim()
    ? rows.filter(r => r.level === 'sub-kegiatan' && r.id !== editingId
        && r.program === program.trim() && (r.kegiatan ?? '') === kegiatan.trim() && (r.sub_kegiatan ?? '') === subKegiatan.trim())
    : [];
  // "Terpakai di RKO": RKO sub kegiatan ini dari server, pagunya dari ISI LAYAR — dinilai aturan yang
  // sama dengan pita RKO & pagar server (lib/kinerja/pagu-renaksi.ts). Kolom Murni dipasangkan dengan
  // RKO versi murni, kolom Perubahan dengan RKO yang berlaku (docs/konsep/renaksi/CONCEPT-renaksi-rko-murni-perubahan.md).
  const terpakaiRko = (() => {
    if (!isSub || !subKegiatan.trim()) return null;
    const kunci = kunciSub(program.trim(), kegiatan.trim(), subKegiatan.trim());
    const cari = (xs: AgregatSubRko[]) => xs.find(b => b.kunci === kunci);
    const rkoBerlaku = cari(paguRko.berlaku);
    const rkoMurni = cari(paguRko.murni);
    const contoh = rkoBerlaku ?? rkoMurni;
    if (!contoh) return null;
    const layar = (isiSendiri: { sumber: string; nilai: number }[], jenis: 'murni' | 'berlaku') => {
      const isi = [...isiSendiri, ...saudaraSub.flatMap(r => paguSendiri(r, jenis)?.perSumber ?? [])];
      return isi.length ? jumlahPerSumber(isi) : null;
    };
    return terpakaiRkoSub({
      sub: { program: contoh.program, kegiatan: contoh.kegiatan, sub_kegiatan: contoh.sub_kegiatan },
      layarMurni: layar(paguRincian.filter(r => r.pagu != null).map(r => ({ sumber: r.sumber, nilai: r.pagu ?? 0 })), 'murni'),
      layarBerlaku: layar(paguRincian.filter(r => r.pagu != null || r.pagu_perubahan != null)
        .map(r => ({ sumber: r.sumber, nilai: r.pagu_perubahan ?? r.pagu ?? 0 })), 'berlaku'),
      rkoMurni, rkoBerlaku, rkoKetat: cari(paguRko.ketat),
      // Status dari form, bukan dari muatan RKO: tombol Mulai/Batal Perubahan mengubahnya tanpa memuat ulang.
      renaksiPerubahan: paguStatus.aktif, tabPerubahan: paguRko.tabPerubahan,
    });
  })();
  const totalSubKegiatan = isSub ? (() => {
    const nilai = [totalBerlaku(paguRincian), ...saudaraSub.map(r => paguSendiri(r)?.total ?? null)];
    return {
      total: nilai.some(v => v != null) ? nilai.reduce<number>((a, v) => a + (v ?? 0), 0) : null,
      indikator: saudaraSub.length + 1,
    };
  })() : null;
  const targetBerubah = barisAsli != null
    && (targetTahunan !== barisAsli.target_tahunan || targetRpjmd !== barisAsli.target_rpjmd);

  // Nama entitas level ini bisa berubah di form; server menjalarkannya ke seluruh
  // baris turunan (hierarki Renaksi disambung teks nama). Perubahan yang tidak
  // diketik langsung itu dinyatakan di toast, jangan tampil seperti sulap.
  const namaBaruLevel = (level === 'tujuan' || level === 'sasaran' || level === 'program'
    ? program
    : level === 'kegiatan' ? kegiatan : subKegiatan).trim();
  const namaLamaLevel = barisAsli
    ? (level === 'tujuan' || level === 'sasaran' || level === 'program'
        ? barisAsli.program
        : level === 'kegiatan' ? (barisAsli.kegiatan ?? '') : (barisAsli.sub_kegiatan ?? '')).trim()
    : null;
  const namaEntitasBerubah = namaLamaLevel !== null && namaLamaLevel !== namaBaruLevel;

  // Mendarat dari Realisasi Kinerja: buka baris yang dimaksud, jangan tinggalkan
  // orang di puncak tabel. Ref penanda supaya hanya jalan sekali per kiriman —
  // kalau tidak, tiap render ulang akan menimpa ketikan yang sedang berjalan.
  const fokusTerpakaiRef = useRef<number | null>(null);
  useEffect(() => {
    if (fokusEditId == null || fokusTerpakaiRef.current === fokusEditId) return;
    const target = rows.find(r => r.id === fokusEditId);
    if (!target) return;              // baris belum termuat — coba lagi saat rows datang
    fokusTerpakaiRef.current = fokusEditId;
    // Mengisi form dari baris terpilih memang menulis banyak state sekaligus —
    // itu inti "buka baris ini", bukan efek samping yang tak disengaja.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    handleEdit(target);
    // fokusEditId TIDAK dibersihkan dari sini — pembersihannya milik induk saat
    // pengguna berpindah menu. Kalau dibersihkan sekarang, efek reset di atas
    // langsung berjalan dan mengosongkan form yang baru saja dibuka.
  }, [fokusEditId, rows, handleEdit]);

  const handleDelete = async (row: RaRow) => {
    setBusy(true);
    // Menghapus indikator sub kegiatan ikut membuang pagunya — kalau RKO jadi melampaui, server
    // menahan dan layar menanyakan alasan (konsep renaksi-pagu-rko Tahap D). `null` = batal.
    const hapus = async (lepasTautan: boolean): Promise<Awaited<ReturnType<typeof apiDelete>> | null> => {
      try {
        return await apiDelete(row.id, lepasTautan);
      } catch (e) {
        if (!(e instanceof PaguRenaksiError)) throw e;
        setConfirmDelete(null);
        const alasan = await tanyaAlasanPagu(e.jawaban, 'renaksi', 'hapus');
        return alasan ? apiDelete(row.id, lepasTautan, alasan) : null;
      }
    };
    try {
      let lepas = 0;
      let dipakaiId: Awaited<ReturnType<typeof apiDelete>>['dipakaiId'] = null;
      try {
        const h = await hapus(false);
        if (!h) return;
        ({ lepas, dipakaiId } = h);
      } catch (err) {
        if (!(err instanceof TautanAnakError)) throw err;
        setConfirmDelete(null);
        // §5 tautan-lanjutan: sebut barisnya, lalu lepas tautan + hapus dalam satu langkah server.
        const daftar = err.penunjuk.map(p =>
          `• ${p.level.replace('-', ' ')} ${penanda.nama(p.nama, p.level)} — ${penanda.labelIndikator(p.level, p.indikator)}`).join('\n');
        const sisa = err.jumlah - err.penunjuk.length;
        const ok = await confirmDialog({
          title: 'Indikator ini masih jadi induk',
          message:
            `${err.jumlah} baris menjadikan indikator ini indikator induknya:\n\n${daftar}` +
            (sisa > 0 ? `\n• … dan ${sisa} baris lain` : '') +
            `\n\nTautan baris itu akan dilepas (indikator induknya jadi kosong, isinya tidak berubah), ` +
            `lalu indikator ini dihapus. Tautannya bisa dipilih ulang di Data Entry.`,
          confirmLabel: `Lepas tautan ${err.jumlah} baris & hapus`,
          cancelLabel: 'Batal',
          variant: 'danger',
        });
        if (!ok) return;
        const h = await hapus(true);
        if (!h) return;
        ({ lepas, dipakaiId } = h);
      }
      notify(lepas ? `Berhasil menghapus entri — tautan ${lepas} baris dilepas.` : 'Berhasil menghapus entri.', 'warning');
      const kalimatId = kalimatPemakaiId(dipakaiId);
      if (kalimatId) notify(kalimatId, 'info');
      if (editingId === row.id) resetForm();
      await onReload();
    } catch (err) {
      notify((err as Error).message || 'Gagal hapus', 'error');
    } finally {
      setBusy(false);
      setConfirmDelete(null);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#EEF2F6] px-4 py-8 md:px-8">
      {/* View Header */}
      <div className="mb-6">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EF9F27]/10 text-[#EF9F27]">
            <Database className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-800 md:text-3xl uppercase">
              Renaksi & Kinerja Data Entry {selectedYear}: {level.replace('-', ' ')}
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              Form input terstruktur untuk penyesuaian target tahunan, RPJMD, dan rincian realisasi triwulan.
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-4">
        <DataEntryTabel
          key={level}
          level={level}
          rows={levelRows}
          busy={busy}
          onEdit={handleEdit}
          onHapus={izin.ubah('data-entry') ? (row => setConfirmDelete(row)) : null}
          aksiKepala={<>
            {izin.ubah('data-entry') && <PrimaButton variant="purple" size="sm" iconLeft={<Plus size={14} />} onClick={bukaTambah}>
              Tambah Data
            </PrimaButton>}
            {izin.ubah('impor') && <Tip label={`Import file untuk level ${level.replace('-', ' ')}`}>
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#7C5CFC]/45 px-2.5 py-1.5 text-[11px] font-bold text-[#6D28D9] transition-colors hover:bg-[#7C5CFC]/8 cursor-pointer"
              >
                <FileUp className="h-3.5 w-3.5" />
                Import
              </button>
            </Tip>}
            {/* Unduhan selalu SEMUA baris level ini, bukan hasil saringan — angkanya disebut di tombol
                supaya tidak ada dokumen yang diam-diam kurang (keputusan pemilik). */}
            <DownloadButton
              variant="excel"
              label={`Excel (${levelRows.length})`}
              disabled={!levelRows.length}
              onClick={async () => {
                try { await exportListXlsx(levelRows, selectedYear, level, indukRows); notify('Excel diunduh', 'success'); }
                catch (e) { notify((e as Error).message, 'error'); }
              }}
            />
            <DownloadButton
              variant="pdf"
              label={`PDF (${levelRows.length})`}
              disabled={!levelRows.length}
              onClick={async () => {
                try { await exportListPdf(levelRows, selectedYear, level); notify('PDF diunduh', 'success'); }
                catch (e) { notify((e as Error).message, 'error'); }
              }}
            />
          </>}
        />

        {/* Info board */}
        <div className="rounded-2xl bg-[#378ADD]/5 p-4 border border-[#378ADD]/20 flex gap-3 text-[#1F3F73]">
          <AlertCircle className="h-5 w-5 text-[#378ADD] mt-0.5 shrink-0" />
          <div className="text-xs space-y-1">
            <strong className="block text-slate-900">Hubungan Data Kinerja:</strong>
            <p className="leading-relaxed">
              Setiap data yang Anda tambahkan/edit di sini otomatis terhubung ke menu <strong>Realisasi Kinerja</strong>. Ketika Anda buka tab Kinerja dan memilih Indikator yang sudah Anda tambahkan, angka realisasi, target tahunan, target RPJMD, hingga triwulanan yang ditampilkan adalah data kustomisasi Anda.
            </p>
          </div>
        </div>
      </div>

      {panelTerbuka && (
        <div className="fixed inset-0 z-[55] flex justify-end">
          <div className="absolute inset-0 bg-[#0f172a]/55" onClick={() => void tutupPanel()} />
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label={editingId ? 'Ubah indikator' : 'Tambah indikator'}
            className="relative h-full w-full max-w-[640px] overflow-y-auto bg-[#EEF2F6] shadow-2xl"
          >
          <form onSubmit={handleSubmit} className="min-h-full bg-white p-5 space-y-4 md:p-6">
            <div className="sticky top-0 z-[5] -mx-5 -mt-5 flex items-center justify-between border-b border-slate-100 bg-white px-5 py-3 md:-mx-6 md:-mt-6 md:px-6">
              <span className="text-sm font-bold text-slate-700 flex items-center gap-2">
                <Sliders className="h-4 w-4 text-[#EF9F27]" />
                {editingId ? `Ubah ${level.replace('-', ' ')}` : `Tambah ${level.replace('-', ' ')}`}
              </span>
              <button
                type="button"
                onClick={() => void tutupPanel()}
                aria-label="Tutup panel"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-50 hover:text-[#E24B4A]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Sasaran — dropdown utk level=program (parent reference dari menu Sasaran) */}
            {level === 'program' && (
              <div className="space-y-1 ra-cascade-cell">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Sasaran (Pilih dari Menu Sasaran)
                </label>
                <SoftSelect
                  value={sasaran}
                  options={[{ value: '', label: '— Pilih Sasaran —' }, ...namaOpsiInduk.map(s => ({ value: s, label: s }))]}
                  onChange={(v) => { setSasaran(v); setIndukIndikatorId(null); }}
                  placeholder="— Pilih Sasaran —"
                />
                {!namaOpsiInduk.length && (
                  <p className="text-[10px] text-[#E24B4A] font-medium">Belum ada data Sasaran. Isi menu Data Entry Sasaran dulu.</p>
                )}
              </div>
            )}

            {/* Tujuan (level=tujuan) input manual — nama tujuan disimpan di kolom program (mirror sasaran) */}
            {level === 'tujuan' && (
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Tujuan (Input Manual)
                </label>
                <input
                  type="text"
                  required
                  value={program}
                  onChange={(e) => setProgram(e.target.value)}
                  className="w-full rounded border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 focus:border-[#EF9F27] focus:outline-none"
                  placeholder="Ketik nama tujuan..."
                />
              </div>
            )}

            {/* Tujuan — dropdown induk utk level=sasaran (parent reference dari menu Tujuan) */}
            {level === 'sasaran' && (
              <div className="space-y-1 ra-cascade-cell">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Tujuan (Pilih dari Menu Tujuan)
                </label>
                <SoftSelect
                  value={tujuan}
                  options={[{ value: '', label: '— Pilih Tujuan —' }, ...namaOpsiInduk.map(t => ({ value: t, label: t }))]}
                  onChange={(v) => { setTujuan(v); setIndukIndikatorId(null); }}
                  placeholder="— Pilih Tujuan —"
                />
                {!namaOpsiInduk.length && (
                  <p className="text-[10px] text-[#E24B4A] font-medium">Belum ada data Tujuan. Isi menu Data Entry Tujuan dulu.</p>
                )}
              </div>
            )}

            {/* Indikator Tujuan — induk yang dijabarkan sasaran ini (konsep §4) */}
            {level === 'sasaran' && (
              <div className="space-y-1 ra-cascade-cell">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Indikator Tujuan (Pilih)
                </label>
                <SoftSelect
                  value={String(indukIndikatorId ?? '')}
                  options={opsiSelect(opsiIndukIndikator, indukIndikatorId)}
                  onChange={(v) => setIndukIndikatorId(v ? Number(v) : null)}
                  placeholder="— Pilih Indikator Tujuan —"
                  disabled={!tujuan}
                />
                {!tujuan && (
                  <p className="text-[10px] text-slate-400 font-medium">Pilih Tujuan dulu — daftar indikatornya mengikuti tujuan itu.</p>
                )}
              </div>
            )}

            {/* Sasaran (level=sasaran) input manual */}
            {level === 'sasaran' && (
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Sasaran (Input Manual)
                </label>
                <input
                  type="text"
                  required
                  value={program}
                  onChange={(e) => setProgram(e.target.value)}
                  className="w-full rounded border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 focus:border-[#EF9F27] focus:outline-none"
                  placeholder="Ketik nama sasaran..."
                />
              </div>
            )}

            {/* Indikator Sasaran — induk yang dijabarkan program ini */}
            {level === 'program' && (
              <div className="space-y-1 ra-cascade-cell">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Indikator Sasaran (Pilih)
                </label>
                <SoftSelect
                  value={String(indukIndikatorId ?? '')}
                  options={opsiSelect(opsiIndukIndikator, indukIndikatorId)}
                  onChange={(v) => setIndukIndikatorId(v ? Number(v) : null)}
                  placeholder="— Pilih Indikator Sasaran —"
                  disabled={!sasaran}
                />
                {!sasaran && (
                  <p className="text-[10px] text-slate-400 font-medium">Pilih Sasaran dulu — daftar indikatornya mengikuti sasaran itu.</p>
                )}
              </div>
            )}

            {/* Program — input manual utk level=program, dropdown utk kegiatan/sub-kegiatan */}
            {level === 'program' && (
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Program (Input Manual)
                </label>
                <input
                  type="text"
                  required
                  value={program}
                  onChange={(e) => setProgram(e.target.value)}
                  className="w-full rounded border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 focus:border-[#EF9F27] focus:outline-none"
                  placeholder="Ketik nama program..."
                />
              </div>
            )}

            {/* Sasaran Program — outcome statement (level=program). Dipakai oleh Import Renaksi → PK Master Sasaran. */}
            {level === 'program' && (
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Sasaran Program (Outcome)
                </label>
                <input
                  type="text"
                  value={outcomeProgram}
                  onChange={(e) => setOutcomeProgram(e.target.value)}
                  className="w-full rounded border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 focus:border-[#EF9F27] focus:outline-none"
                  placeholder="Mis: Meningkatnya kualitas pelayanan administrasi..."
                />
              </div>
            )}

            {(level === 'kegiatan' || level === 'sub-kegiatan') && (
              <div className="space-y-1 ra-cascade-cell">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Program (Pilih dari Menu Program)
                </label>
                <SoftSelect
                  value={program}
                  options={[{ value: '', label: '— Pilih Program —' }, ...opsiProgramSelect.map(p => ({ value: p, label: p }))]}
                  onChange={(v) => {
                    setProgram(v);
                    setIndukIndikatorId(null);
                    setProgramIndikatorId(null);
                    if (level === 'sub-kegiatan') setKegiatan('');
                  }}
                  placeholder="— Pilih Program —"
                />
                {!opsiProgramSelect.length && (
                  <p className="text-[10px] text-[#E24B4A] font-medium">Belum ada data Program. Isi menu Data Entry Program dulu.</p>
                )}
              </div>
            )}

            {/* Indikator Program — kegiatan: jadi tautan tersimpan; sub: hanya menyaring kegiatan */}
            {(level === 'kegiatan' || level === 'sub-kegiatan') && (
              <div className="space-y-1 ra-cascade-cell">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Indikator Program (Pilih)
                </label>
                <SoftSelect
                  value={String((level === 'sub-kegiatan' ? programIndikatorId : indukIndikatorId) ?? '')}
                  options={opsiSelect(opsiProgramUntukLevel,
                    level === 'sub-kegiatan' ? programIndikatorId : indukIndikatorId)}
                  onChange={(v) => {
                    const id = v ? Number(v) : null;
                    if (level === 'sub-kegiatan') {
                      // Kegiatan & indikator kegiatannya mengikuti indikator program yang baru.
                      setProgramIndikatorId(id); setKegiatan(''); setIndukIndikatorId(null);
                    } else {
                      setIndukIndikatorId(id);
                    }
                  }}
                  placeholder="— Pilih Indikator Program —"
                  disabled={!program}
                />
                {!program && (
                  <p className="text-[10px] text-slate-400 font-medium">Pilih Program dulu — daftar indikatornya mengikuti program itu.</p>
                )}
              </div>
            )}

            {/* Kegiatan — input manual utk level=kegiatan, dropdown utk sub-kegiatan */}
            {level === 'kegiatan' && (
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Kegiatan (Input Manual)
                </label>
                <input
                  type="text"
                  required
                  value={kegiatan}
                  onChange={(e) => setKegiatan(e.target.value)}
                  className="w-full rounded border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 focus:border-[#EF9F27] focus:outline-none"
                  placeholder="Ketik nama kegiatan..."
                />
              </div>
            )}

            {/* Sasaran Kegiatan — outcome statement (level=kegiatan). */}
            {level === 'kegiatan' && (
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Sasaran Kegiatan (Outcome)
                </label>
                <input
                  type="text"
                  value={outcomeKegiatan}
                  onChange={(e) => setOutcomeKegiatan(e.target.value)}
                  className="w-full rounded border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 focus:border-[#EF9F27] focus:outline-none"
                  placeholder="Mis: Tersedianya layanan administrasi yang tepat waktu..."
                />
              </div>
            )}

            {level === 'sub-kegiatan' && (
              <div className="space-y-1 ra-cascade-cell">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Kegiatan (Pilih dari Menu Kegiatan)
                </label>
                <SoftSelect
                  value={kegiatan}
                  options={[{ value: '', label: '— Pilih Kegiatan —' }, ...opsiKegiatan.map(k => ({ value: k, label: k }))]}
                  onChange={(v) => { setKegiatan(v); setIndukIndikatorId(null); }}
                  placeholder="— Pilih Kegiatan —"
                  disabled={!program || programIndikatorId == null}
                />
                {program && programIndikatorId == null && (
                  <p className="text-[10px] text-slate-400 font-medium">Pilih Indikator Program dulu — daftar kegiatan mengikuti indikator itu.</p>
                )}
                {program && programIndikatorId != null && !opsiKegiatan.length && (
                  <p className="text-[10px] text-[#E24B4A] font-medium">Belum ada Kegiatan di bawah indikator program ini.</p>
                )}
              </div>
            )}

            {/* Indikator Kegiatan — tautan yang DISIMPAN untuk sub kegiatan ini */}
            {level === 'sub-kegiatan' && (
              <div className="space-y-1 ra-cascade-cell">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Indikator Kegiatan (Pilih)
                </label>
                <SoftSelect
                  value={String(indukIndikatorId ?? '')}
                  options={opsiSelect(opsiIndukIndikator, indukIndikatorId)}
                  onChange={(v) => setIndukIndikatorId(v ? Number(v) : null)}
                  placeholder="— Pilih Indikator Kegiatan —"
                  disabled={!kegiatan}
                />
                {!kegiatan && (
                  <p className="text-[10px] text-slate-400 font-medium">Pilih Kegiatan dulu — daftar indikatornya mengikuti kegiatan itu.</p>
                )}
              </div>
            )}

            {level === 'sub-kegiatan' && (
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Sub Kegiatan (Input Manual)
                </label>
                <input
                  type="text"
                  required
                  value={subKegiatan}
                  onChange={(e) => setSubKeg(e.target.value)}
                  className="w-full rounded border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 focus:border-[#EF9F27] focus:outline-none"
                  placeholder="Ketik nama sub kegiatan..."
                />
              </div>
            )}

            {/* Sasaran Sub Kegiatan — outcome statement (level=sub-kegiatan). */}
            {level === 'sub-kegiatan' && (
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Sasaran Sub Kegiatan (Outcome)
                </label>
                <input
                  type="text"
                  value={outcomeSubKegiatan}
                  onChange={(e) => setOutcomeSubKegiatan(e.target.value)}
                  className="w-full rounded border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 focus:border-[#EF9F27] focus:outline-none"
                  placeholder="Mis: Terlaksananya pengelolaan ATK..."
                />
              </div>
            )}

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                Penanggung Jawab (opsional)
              </label>
              <SoftSelect
                value={pjId != null ? String(pjId) : ''}
                options={[
                  { value: '', label: '— Tanpa PJ (warisan bila ada) —' },
                  ...daftarPj
                    .filter(p => p.active || p.id === pjId)
                    .map(p => ({ value: String(p.id), label: `${labelPj(p)}${p.active ? '' : ' (nonaktif)'}` })),
                ]}
                onChange={(v) => setPjId(v ? Number(v) : null)}
                placeholder="— Tanpa PJ —"
              />
              {peringatanPj.map((w, i) => (
                <p key={i} className="flex items-start gap-1 text-[10px] font-medium text-amber-700">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {w}
                </p>
              ))}
              {pjId == null && pjEfektif?.asal === 'warisan' && (
                <p className="text-[10px] font-medium text-slate-500">
                  PJ efektif: warisan dari {pjEfektif.dari?.level} {pjEfektif.dari?.nama}
                  {(() => {
                    const p = daftarPj.find(x => x.id === pjEfektif.pj_id);
                    return p ? ` — ${labelPj(p)}` : pjEfektif.pj_id ? ` — PJ #${pjEfektif.pj_id}` : '';
                  })()}
                </p>
              )}
              {pjId == null && pjEfektif?.asal === 'konflik' && (
                <p className="flex items-start gap-1 text-[10px] font-medium text-amber-700">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                  Tag PJ leluhur berbeda ({pjEfektif.kandidat.map(id => {
                    const p = daftarPj.find(x => x.id === id);
                    return p ? p.nama : `#${id}`;
                  }).join(', ')}) — pilih PJ di baris ini agar jelas.
                </p>
              )}
              {pjId == null && pjEfektif?.asal === 'tidak_ada' && (
                <p className="text-[10px] text-slate-400">Belum ada tag PJ sendiri maupun warisan.</p>
              )}
            </div>

            {punyaKode && (
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Kode Nomenklatur <span className="normal-case tracking-normal text-slate-300">(opsional)</span>
                </label>
                <input
                  type="text"
                  value={kode}
                  onChange={(e) => setKode(e.target.value)}
                  maxLength={60}
                  className="w-full rounded border border-slate-200 px-3.5 py-2 font-mono text-xs font-semibold text-slate-700 focus:border-[#EF9F27] focus:outline-none"
                  placeholder="Contoh: 1.02.02.2.01"
                />
                <p className="text-[10px] text-slate-400">
                  Dipakai sebagai penanda tetap saat nama {level.replace('-', ' ')} diperbaiki.
                </p>
              </div>
            )}

            {/* Tujuan tetap manual — dialah sumber kosakata. Mulai sasaran, indikator DIPILIH dari
                milik entitas itu sendiri; "tulis baru" tetap tersedia (konsep §4). */}
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                {level === 'tujuan' ? 'Nama Indikator Kinerja (Input Manual)' : 'Nama Indikator Kinerja'}
              </label>
              {level === 'tujuan' ? (
                <input
                  type="text"
                  required
                  value={indikator}
                  onChange={(e) => setIndikator(e.target.value)}
                  className="w-full rounded border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 focus:border-[#EF9F27] focus:outline-none"
                  placeholder="Ketik nama indikator..."
                />
              ) : (
                <>
                  <SoftSelect
                    value={indikatorBaru ? '__baru__' : indikator}
                    options={[
                      { value: '', label: '— Pilih Indikator —' },
                      ...opsiIndikatorTampil.map(o => ({ value: o, label: o })),
                      { value: '__baru__', label: '＋ Tulis indikator baru' },
                    ]}
                    onChange={(v) => {
                      if (v === '__baru__') { setIndikatorBaru(true); setIndikator(''); return; }
                      // Tambah + indikator yang sudah ada = server menimpa baris itu (ON DUPLICATE
                      // KEY) dengan target bawaan form. Barisnya dibuka untuk disunting saja.
                      const ada = editingId == null && v
                        ? rows.find(r => r.level === level && r.indikator.trim() === v.trim())
                        : undefined;
                      if (ada) {
                        handleEdit(ada);
                        toast.info('Indikator ini sudah ada — barisnya dibuka untuk disunting, bukan ditambah lagi.');
                        return;
                      }
                      setIndikatorBaru(false);
                      setIndikator(v);
                    }}
                    placeholder="— Pilih Indikator —"
                    disabled={!namaEntitasSendiri}
                  />
                  {(indikatorBaru || !opsiIndikatorTampil.length) && (
                    <input
                      type="text"
                      required
                      value={indikator}
                      onChange={(e) => setIndikator(e.target.value)}
                      className="mt-2 w-full rounded border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 focus:border-[#EF9F27] focus:outline-none"
                      placeholder="Ketik indikator baru..."
                    />
                  )}
                  {!namaEntitasSendiri && (
                    <p className="text-[10px] text-slate-400 font-medium">Isi nama {level.replace('-', ' ')} dulu — daftar indikatornya mengikuti nama itu.</p>
                  )}
                  {namaEntitasSendiri && !opsiIndikatorTampil.length && (
                    <p className="text-[10px] text-slate-400 font-medium">Belum ada indikator untuk entitas ini — tulis yang baru.</p>
                  )}
                </>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3.5">
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Satuan Kinerja</label>
                <input
                  type="text"
                  required
                  value={satuan}
                  onChange={(e) => setSatuan(e.target.value)}
                  className="w-full rounded border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700"
                  placeholder="Contoh: Dokumen, Laporan, %"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Jenis Evaluasi</label>
                <select
                  value={jenis}
                  onChange={(e) => setJenis(e.target.value as RaJenis)}
                  className="w-full rounded border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                  style={{ colorScheme: 'light' }}
                >
                  <option value="Akumulatif">Akumulatif</option>
                  <option value="Progres Positif">Progres Positif</option>
                  <option value="Progres Negatif">Progres Negatif</option>
                  <option value="Pengulangan">Pengulangan</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3.5 pt-1.5">
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Target RPJMD</label>
                <PrimaNumberField
                  size="sm"
                  min={0}
                  desimal={2}
                  /* Tanpa `required`: nilai 0 sengaja ditampilkan kosong (placeholder "0"),
                     dan field `required` yang kosong membuat browser menolak submit — form
                     seolah tidak melakukan apa pun saat Simpan ditekan. 0 tetap terkirim
                     karena state-nya memang 0. */
                  value={targetRpjmd === 0 ? '' : targetRpjmd}
                  placeholder="0"
                  onChange={(e) => setTargetRpjmd(e.target.value === '' ? 0 : (parseFloat(e.target.value) || 0))}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Target Tahunan</label>
                <PrimaNumberField
                  size="sm"
                  min={0}
                  desimal={2}
                  /* Lihat catatan di Target RPJMD — alasan yang sama. */
                  value={targetTahunan === 0 ? '' : targetTahunan}
                  placeholder="0"
                  onChange={(e) => setTargetTahunan(e.target.value === '' ? 0 : (parseFloat(e.target.value) || 0))}
                />
              </div>
            </div>

            {/* Satu-satunya tempat di modul ini yang menyebut rumus capaian. Ikut
                pindah ke sini saat TargetsModal dibuang — tempatnya memang menempel
                pada kedua field pembagi di atas, bukan di modal terpisah. */}
            <p className="text-[10.5px] leading-relaxed text-slate-500">
              Kedua angka di atas adalah pembagi capaian: capaian akhir tahun = total realisasi
              triwulan ÷ target tahunan, capaian RPJMD = total realisasi ÷ target RPJMD.
            </p>

            {/* Target adalah PEMBAGI capaian. Menggantinya menulis ulang seluruh
                persentase yang pernah ada — termasuk laporan yang sudah dicetak,
                padahal tidak ada realisasi yang berubah. Panel ini muncul hanya
                saat angkanya benar-benar berbeda dari yang tersimpan. */}
            {targetBerubah && barisAsli && (
              <div className="rounded-xl border border-[#BA7517]/30 bg-[#BA7517]/5 p-3.5">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#BA7517] mt-0.5" />
                  <div className="space-y-1.5">
                    <p className="text-[11.5px] font-bold text-[#BA7517]">Target diubah — capaian dihitung ulang</p>
                    <p className="text-[11px] leading-relaxed text-slate-600">
                      Tahunan{' '}
                      <b className="font-mono">{tulisDesimal(barisAsli.target_tahunan)}</b> → <b className="font-mono">{tulisDesimal(targetTahunan)}</b>
                      {targetRpjmd !== barisAsli.target_rpjmd && (
                        <> · RPJMD <b className="font-mono">{tulisDesimal(barisAsli.target_rpjmd)}</b> → <b className="font-mono">{tulisDesimal(targetRpjmd)}</b></>
                      )}
                      . Realisasinya tidak berubah, tapi persentase capaian di Realisasi Kinerja
                      dan laporan cetak akan ikut bergeser — termasuk laporan periode sebelumnya
                      yang sudah terlanjur dicetak.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Target bulanan (sub kegiatan saja) — sumber TW I–IV di bawahnya */}
            {isSub && (
              <div className="rounded-xl border border-[#7C5CFC]/20 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100 bg-[#7C5CFC]/5 flex items-start justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold text-slate-700 flex items-center gap-2">
                      <Tag className="h-3.5 w-3.5 text-[#7C5CFC]" />
                      Target Bulanan
                    </span>
                    <p className="text-[10.5px] text-slate-400 font-medium">
                      TW I–IV dihitung otomatis sesuai jenis evaluasi (<strong>{jenis}</strong>). Tahunan/RPJMD tetap diisi sendiri.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setBulanTarget(Array(12).fill(null))}
                    className="text-[10px] font-bold text-[#E24B4A] hover:underline shrink-0"
                  >
                    Kosongkan
                  </button>
                </div>
                <div className="p-4 grid grid-cols-3 sm:grid-cols-4 gap-3">
                  {BULAN_LABELS.map((bln, i) => (
                    <div key={bln} className="space-y-1">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">{bln}</label>
                      <PrimaNumberField
                        size="sm"
                        min={0}
                        desimal={2}
                        value={bulanTarget[i] == null ? '' : bulanTarget[i]}
                        placeholder="—"
                        inputClassName="text-right"
                        onChange={(e) => {
                          // R3: kosong = belum diisi (null); "0" = nol nyata. R6: desimal boleh.
                          const v = e.target.value === '' ? null : (parseFloat(e.target.value) || 0);
                          setBulanTarget(prev => prev.map((x, idx) => (idx === i ? v : x)));
                        }}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-xl border border-slate-100 bg-slate-50/50 p-4 space-y-3">
              <span className="text-[9.5px] font-bold text-slate-500 uppercase tracking-widest block border-b border-slate-100 pb-1">
                📅 TARGET TRIWULANAN{isSub && <span className="ml-1 text-[#7C5CFC] normal-case tracking-normal">— otomatis dari target bulanan</span>}
              </span>
              <div className="grid grid-cols-2 gap-3.5">
                {isSub
                  ? (['TW I', 'TW II', 'TW III', 'TW IV'] as const).map((lbl, i) => (
                      <div key={lbl} className="space-y-1">
                        <span className="text-[10px] font-semibold text-slate-500 block">{lbl}</span>
                        <div
                          className="w-full rounded border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-600 text-center"
                          style={{ fontFamily: 'JetBrains Mono, ui-monospace, monospace' }}
                        >
                          {tulisDesimal(derivedQ[i])}
                        </div>
                      </div>
                    ))
                  : [
                      { lbl: 'TW I', val: q1, set: setQ1 },
                      { lbl: 'TW II', val: q2, set: setQ2 },
                      { lbl: 'TW III', val: q3, set: setQ3 },
                      { lbl: 'TW IV', val: q4, set: setQ4 },
                    ].map(({ lbl, val, set }) => (
                      <div key={lbl} className="space-y-1">
                        <span className="text-[10px] font-semibold text-slate-500 block">{lbl}</span>
                        <PrimaNumberField
                          size="sm"
                          min={0}
                          desimal={2}
                          value={val === 0 ? '' : val}
                          placeholder="0"
                          onChange={(e) => set(e.target.value === '' ? 0 : (parseFloat(e.target.value) || 0))}
                        />
                      </div>
                    ))}
              </div>
            </div>

            {level === 'sub-kegiatan' && (
              <PaguSumberEditor
                tahun={selectedYear}
                rincian={paguRincian}
                onChange={setPaguRincian}
                lama={paguLama}
                perubahanAktif={paguStatus.aktif}
                dimulaiPada={paguStatus.dimulai_pada}
                opsiSumber={opsiSumber}
                totalSubKegiatan={totalSubKegiatan}
                terpakaiRko={terpakaiRko}
                onMulaiPerubahan={() => void ubahBabakPerubahan('mulai')}
                onBatalPerubahan={() => void ubahBabakPerubahan('batal')}
                sibukPerubahan={sibukPerubahan}
                bolehUbahBabak={izin.ubah('pagu-perubahan')}
              />
            )}

            {isSub && (
              <p className="text-[10.5px] text-slate-500">
                {jenis === 'Akumulatif' ? 'Total setahun' : 'Target akhir'} dari target bulanan:{' '}
                <b className="font-mono text-[#7C5CFC]">
                  {jenis === 'Akumulatif'
                    ? tulisDesimal(derivedQ.reduce((a, b) => a + b, 0))
                    : tulisDesimal((() => { for (let i = 11; i >= 0; i--) { const v = bulanTarget[i]; if (v != null) return v; } return 0; })())}
                </b>
              </p>
            )}

            <div className="sticky bottom-0 z-[5] -mx-5 -mb-5 flex justify-end gap-2 border-t border-slate-100 bg-white px-5 py-3 md:-mx-6 md:-mb-6 md:px-6">
              <PrimaButton variant="ghost" size="md" onClick={() => void tutupPanel()} disabled={busy}>
                Batal
              </PrimaButton>
              <PrimaButton menulis
                type="submit"
                variant={editingId ? 'primary' : 'purple'}
                size="md"
                iconLeft={<Plus size={14} />}
                disabled={busy}
              >
                {editingId ? 'Simpan' : 'Tambah Data'}
              </PrimaButton>
            </div>
          </form>
          </div>
        </div>
      )}

      {importOpen && (
        <ImportRenaksiModal
          tahun={selectedYear}
          levelHint={level}
          onClose={() => setImportOpen(false)}
          onDone={() => { setImportOpen(false); void onReload(); }}
          notify={notify}
        />
      )}

      {/* Delete confirm */}
      {confirmDelete && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-[#0f172a]/70" onClick={() => setConfirmDelete(null)} />
          <div className="relative w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl border border-slate-100">
            <div className="h-1.5 w-full bg-gradient-to-r from-[#EF9F27] to-[#E24B4A]" />
            <div className="p-6 space-y-4">
              <h3 className="font-bold text-slate-800 text-base">Hapus Indikator?</h3>
              <p className="text-xs text-slate-600">
                Indikator <strong>&quot;{confirmDelete.indikator}&quot;</strong> beserta seluruh target & realisasi triwulan akan dihapus permanen.
              </p>
              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <PrimaButton variant="ghost" size="sm" onClick={() => setConfirmDelete(null)}>Batal</PrimaButton>
                <PrimaButton variant="danger" size="sm" iconLeft={<DeleteIcon size={12} />} onClick={() => handleDelete(confirmDelete)}>
                  Ya, Hapus
                </PrimaButton>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
