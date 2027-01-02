'use client'
// app/(dashboard)/perjanjian-kinerja/form/form-client.tsx
// Sprint 6 — Form Perjanjian Kinerja: shell + 3-tab + actions.

import { useState, useEffect, useCallback, useRef } from 'react'
import { useRouter } from 'next/navigation'
import {
  User, Crown, ClipboardList, Save, FileCheck2,
  CheckCircle2, AlertCircle, Loader2, ArrowLeft, Plus, CopyPlus, Sparkles,
} from 'lucide-react'
import { fetchJson } from '@/lib/shared/api'
import DeleteIcon from '@/components/ui/DeleteIcon'
import { useAbortableEffect } from '@/lib/shared/hooks'
import { usePkYear } from '../_context/PkYearContext'
import type { PkUnitKerja, PkPejabat, PkProgramHierarchy, PkSasaranRow } from '../_utils/pk-types'
import type { PkFormState, TabKey } from './_types'
import { genRowId, emptyForm, formBerikutnya, sidikForm } from './_types'
import PihakPertamaForm from './_components/PihakPertamaForm'
import PihakKeduaForm from './_components/PihakKeduaForm'
import LampiranAnggaranSplit from './_components/LampiranAnggaranSplit'
import BuatOtomatisModal, { type DrafTerapan } from './_components/BuatOtomatisModal'
import PrimaButton from '@/components/ui/PrimaButton'
import SpandukLihat from '@/components/pk/SpandukLihat'
import DownloadButton from '@/components/ui/DownloadButton'
import SalinKeLkjip from '@/components/lkjip/SalinKeLkjip'
import { salinanPk } from '@/lib/lkjip/sumber/pk'
import { toDateStr } from '@/lib/shared/waktu-wib'
import { confirmDialog, pilihDialog } from '@/components/ui/ConfirmDialog'
import { keteranganTercetak } from '@/lib/pk/sumber-dana'
import { JUDUL_SALIN_DRAFT, pesanSalinDraft, salinDraftBaru } from '../_utils/salin-draft'
import {
  bandingLampiran, jumlahBedaLampiran, sumberDariMasterMilikUnit, type BarisLampiranSumber,
} from '@/lib/pk/banding-lampiran'
import type { BarisBandingTampil } from '@/lib/pk/banding-murni-perubahan'
import { gabungDrafForm } from '@/lib/pk/gabung-draf'
import type { AsalBuatOtomatis } from '@/lib/pk/asal-buat-otomatis'

interface Props { editId: number | null; bolehUbah: boolean }

export default function FormClient({ editId, bolehUbah }: Props) {
  const { tahun } = usePkYear()
  const router = useRouter()

  const [form, setForm] = useState<PkFormState>(() => emptyForm(tahun))
  const [tab, setTab] = useState<TabKey>('pihak1')
  const [units, setUnits] = useState<PkUnitKerja[]>([])
  const [hierarchy, setHierarchy] = useState<PkProgramHierarchy | null>(null)
  const [sasaranRows, setSasaranRows] = useState<PkSasaranRow[]>([])
  const [renaksiLampiran, setRenaksiLampiran] = useState<BarisLampiranSumber[] | null>(null)
  const [renaksiLampiranSemua, setRenaksiLampiranSemua] = useState<BarisLampiranSumber[] | null>(null)
  const [loadingInit, setLoadingInit] = useState(true)
  const [loadingEdit, setLoadingEdit] = useState(!!editId)
  const [buatOtomatisBuka, setBuatOtomatisBuka] = useState(false)
  const [saving, setSaving] = useState(false)
  // Metadata keputusan Buat otomatis (item 5 & 8): ikut dikirim saat Simpan sampai berhasil.
  const [buatOtomatisMeta, setBuatOtomatisMeta] = useState<{
    asal: AsalBuatOtomatis; sidik?: string
  } | null>(null)
  const [finalizing, setFinalizing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [menyalin, setMenyalin] = useState(false)
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; msg: string } | null>(null)
  // Banding PK Murni ↔ Perubahan (butir 13): baca-saja versi tersimpan.
  const [banding, setBanding] = useState<{
    buka: boolean; muat: boolean; tanpaMurni: boolean; galat: string | null;
    data: { murniId: number; ringkas: string; baris: BarisBandingTampil[] } | null;
  }>({ buka: false, muat: false, tanpaMurni: false, galat: null, data: null })
  // Modal konfirmasi (replace native window.confirm — ikut design system PRIMA)
  const [confirm, setConfirm] = useState<{
    title: string
    message: string
    confirmLabel: string
    confirmKind: 'purple' | 'danger'
    onConfirm: () => void
  } | null>(null)
  // Track auto-fill status pejabat untuk feedback UI (loading/found/notfound)
  const [pejabatStatusPertama, setPejabatStatusPertama] = useState<'idle' | 'loading' | 'found' | 'notfound'>('idle')
  const [pejabatStatusKedua,   setPejabatStatusKedua]   = useState<'idle' | 'loading' | 'found' | 'notfound'>('idle')
  const lastAutoSuggestRef = useRef<string>('')
  // Ref ke form terbaru — dibutuhkan karena setForm updater di React 18 dijalankan lazy
  // (state read di dalam updater tidak ke-flush sebelum baris berikutnya jalan).
  const formRef = useRef<PkFormState>(form)
  /** Sidik isi dokumen yang terakhir dimuat/tersimpan — "+ PK Baru" bertanya bila isi layar sudah bergeser. */
  const dasarRef = useRef<string | null>(null)

  function showToast(kind: 'ok' | 'err', msg: string) {
    setToast({ kind, msg })
    window.setTimeout(() => setToast(null), 4000)
  }

  useAbortableEffect(async (signal) => {
    setLoadingInit(true)
    const [u, p] = await Promise.all([
      fetchJson<unknown>(`/api/perjanjian-kinerja/units?as_pertama=false`, { signal }),
      fetchJson<unknown>(`/api/perjanjian-kinerja/program?tahun=${tahun}`, { signal }),
    ])
    if (signal.aborted) return
    if (u.ok) {
      const r = u as unknown as { units: PkUnitKerja[] }
      setUnits(r.units ?? [])
    }
    if (p.ok) {
      const r = p as unknown as { hierarchy: PkProgramHierarchy }
      setHierarchy(r.hierarchy ?? { programs: [], kegiatanByProgram: {}, subByKegiatan: {} })
    }
    setLoadingInit(false)
  }, [tahun])

  // Master Sasaran mengikuti TAHUN DOKUMEN saat membuka dokumen lama, bukan tahun aktif layar.
  const tahunSasaran = form.id ? form.tahun : tahun
  useAbortableEffect(async (signal) => {
    const s = await fetchJson<unknown>(`/api/perjanjian-kinerja/sasaran?tahun=${tahunSasaran}`, { signal })
    if (signal.aborted) return
    if (s.ok) {
      const r = s as unknown as { rows: PkSasaranRow[] }
      setSasaranRows(r.rows ?? [])
    }
  }, [tahunSasaran])

  // Bahan pembanding lampiran (butir 12 & 14) — hanya untuk DRAFT; FINAL diam.
  // `renaksi` sudah dikunci ke unit Pihak Pertama; `renaksiSemua` untuk menyaring Master per unit.
  useAbortableEffect(async (signal) => {
    if (form.status === 'FINAL' || !form.tahun) {
      setRenaksiLampiran(null); setRenaksiLampiranSemua(null); return
    }
    const qs = new URLSearchParams({ tahun: form.tahun })
    if (form.unit_pertama) qs.set('unit', form.unit_pertama)
    const d = await fetchJson<unknown>(`/api/perjanjian-kinerja/banding-lampiran?${qs.toString()}`, { signal })
    if (signal.aborted) return
    const r = d as unknown as { renaksi?: BarisLampiranSumber[]; renaksiSemua?: BarisLampiranSumber[] }
    const semua = d.ok && Array.isArray(r.renaksiSemua) ? r.renaksiSemua : null
    setRenaksiLampiran(d.ok && Array.isArray(r.renaksi) ? r.renaksi : null)
    setRenaksiLampiranSemua(semua ?? (d.ok && Array.isArray(r.renaksi) ? r.renaksi : null))
  }, [form.tahun, form.status, form.unit_pertama])

  // Async-post pattern: cegah cascading render warning saat sync tahun → form.
  useEffect(() => {
    Promise.resolve().then(() => setForm(f => (f.tahun === tahun ? f : { ...f, tahun })))
  }, [tahun])

  // Sync formRef tiap render → handler async bisa baca state terbaru tanpa stale closure
  useEffect(() => { formRef.current = form }, [form])

  useAbortableEffect(async (signal) => {
    if (!editId) { setLoadingEdit(false); return }
    setLoadingEdit(true)
    const d = await fetchJson<unknown>(`/api/perjanjian-kinerja/dokumen/${editId}`, { signal })
    if (signal.aborted) return
    if (d.ok) {
      const r = d as unknown as {
        header: Record<string, unknown>
        lampiran: Array<Record<string, unknown>>
        anggaran: Array<Record<string, unknown>>
      }
      const h = r.header
      const dimuat: PkFormState = {
        id: editId,
        status: (h.status as 'DRAFT' | 'FINAL') ?? 'DRAFT',
        version: Number(h.version ?? 0),
        tahun: String(h.tahun),
        tanggal_dokumen: toDateStr(h.tanggal_dokumen),
        jenis_pk: (h.jenis_pk as 'MURNI' | 'PERUBAHAN') ?? 'MURNI',
        unit_pertama: String(h.unit_pertama ?? ''),
        nama_pertama: String(h.nama_pertama ?? ''),
        jabatan_pertama: String(h.jabatan_pertama ?? ''),
        pangkat_pertama: String(h.pangkat_pertama ?? ''),
        nip_pertama: String(h.nip_pertama ?? ''),
        unit_kedua: String(h.unit_kedua ?? ''),
        nama_kedua: String(h.nama_kedua ?? ''),
        jabatan_kedua: String(h.jabatan_kedua ?? ''),
        pangkat_kedua: String(h.pangkat_kedua ?? ''),
        nip_kedua: String(h.nip_kedua ?? ''),
        lampiran: r.lampiran.map(l => ({
          unit_kerja: String(l.unit_kerja ?? ''),
          level: (l.level as 'program' | 'kegiatan' | 'subkegiatan') ?? 'subkegiatan',
          program: (l.program as string) ?? null,
          kegiatan: (l.kegiatan as string) ?? null,
          subkegiatan: (l.subkegiatan as string) ?? null,
          uraian: String(l.uraian ?? ''),
          indikator: (l.indikator as string) ?? null,
          target: (l.target as string) ?? null,
          satuan: (l.satuan as string) ?? null,
          renaksi_id: typeof l.renaksi_id === 'number' ? l.renaksi_id : null,
          urutan: Number(l.urutan ?? 0),
          _id: genRowId(),
        })),
        anggaran: r.anggaran.map(a => ({
          unit_kerja: String(a.unit_kerja ?? ''),
          level: (a.level as 'program' | 'kegiatan' | 'subkegiatan') ?? 'subkegiatan',
          program: (a.program as string) ?? null,
          kegiatan: (a.kegiatan as string) ?? null,
          subkegiatan: (a.subkegiatan as string) ?? null,
          uraian: String(a.uraian ?? ''),
          // Baris lama: BLUD yang dijumlahkan lewat ✎ ke sumber lain belum tertulis di labelnya.
          keterangan_sumber: keteranganTercetak(String(a.keterangan_sumber ?? 'BLUD'), !!a.auto_filled_from_blud),
          nominal: Number(a.nominal ?? 0),
          urutan: Number(a.urutan ?? 0),
          auto_filled_from_blud: !!a.auto_filled_from_blud,
          _id: genRowId(),
        })),
      }
      dasarRef.current = sidikForm(dimuat)
      setForm(dimuat)
    } else {
      showToast('err', d.message)
    }
    setLoadingEdit(false)
  }, [editId])

  const handleUnitKeduaChange = useCallback(async (newUnit: string) => {
    setForm(f => ({ ...f, unit_kedua: newUnit, nama_kedua: '', jabatan_kedua: '', pangkat_kedua: '', nip_kedua: '' }))
    if (!newUnit) { setPejabatStatusKedua('idle'); return }
    setPejabatStatusKedua('loading')
    const p = await fetchJson<unknown>(`/api/perjanjian-kinerja/pejabat?unit=${encodeURIComponent(newUnit)}&tahun=${tahun}`)
    if (p.ok) {
      const r = p as unknown as { pejabat: PkPejabat | null }
      if (r.pejabat) {
        setForm(f => ({
          ...f,
          nama_kedua: r.pejabat!.nama,
          jabatan_kedua: r.pejabat!.jabatan,
          pangkat_kedua: r.pejabat!.pangkat ?? '',
          nip_kedua: r.pejabat!.nip ?? '',
        }))
        setPejabatStatusKedua('found')
      } else {
        // Master Pejabat null → default jabatan = nama unit uppercase (mis. "Plt. Wadir Pelayanan"
        // → "PLT. WADIR PELAYANAN"). Saat di-generate Word, fmtJabatan() di docgen akan
        // title-case + append RSJD → "Plt. Wadir Pelayanan RSJD Dr. Amino Gondohutomo".
        setForm(f => ({ ...f, jabatan_kedua: newUnit.toUpperCase() }))
        setPejabatStatusKedua('notfound')
      }
    } else {
      setForm(f => ({ ...f, jabatan_kedua: newUnit.toUpperCase() }))
      setPejabatStatusKedua('notfound')
    }
  }, [tahun])

  const handleUnitPertamaChange = useCallback(async (newUnit: string) => {
    setForm(f => ({ ...f, unit_pertama: newUnit, nama_pertama: '', jabatan_pertama: '', pangkat_pertama: '', nip_pertama: '' }))
    if (!newUnit) { setPejabatStatusPertama('idle'); return }
    setPejabatStatusPertama('loading')
    const p = await fetchJson<unknown>(`/api/perjanjian-kinerja/pejabat?unit=${encodeURIComponent(newUnit)}&tahun=${tahun}`)
    if (p.ok) {
      const r = p as unknown as { pejabat: PkPejabat | null }
      if (r.pejabat) {
        setForm(f => ({
          ...f,
          nama_pertama: r.pejabat!.nama,
          jabatan_pertama: r.pejabat!.jabatan,
          pangkat_pertama: r.pejabat!.pangkat ?? '',
          nip_pertama: r.pejabat!.nip ?? '',
        }))
        setPejabatStatusPertama('found')
      } else {
        // Default jabatan = nama unit uppercase (konsisten dgn handleUnitKeduaChange)
        setForm(f => ({ ...f, jabatan_pertama: newUnit.toUpperCase() }))
        setPejabatStatusPertama('notfound')
      }
    } else {
      setForm(f => ({ ...f, jabatan_pertama: newUnit.toUpperCase() }))
      setPejabatStatusPertama('notfound')
    }
    const s = await fetchJson<unknown>(`/api/perjanjian-kinerja/units/${encodeURIComponent(newUnit)}/atasan-suggest`)
    if (s.ok) {
      const r = s as unknown as { atasan: string | null }
      const newAtasan = r.atasan ?? ''
      // Baca unit_kedua via ref — kalau pakai updater setForm, callback dijalankan lazy
      // sehingga trigger handleUnitKeduaChange ke-skip (nama/jabatan/pangkat tidak auto-fill).
      const currentKedua = formRef.current.unit_kedua
      const wasAuto = currentKedua === '' || currentKedua === lastAutoSuggestRef.current
      if (wasAuto && newAtasan) {
        lastAutoSuggestRef.current = newAtasan
        // handleUnitKeduaChange handle setForm(unit_kedua) + fetch pejabat + fill nama/jabatan/pangkat/NIP
        void handleUnitKeduaChange(newAtasan)
      }
    }
  }, [tahun, handleUnitKeduaChange])

  function validate(): string | null {
    if (!form.unit_pertama) return 'Pihak Pertama: unit kerja wajib dipilih'
    if (!form.nama_pertama) return 'Pihak Pertama: nama wajib diisi'
    if (!form.jabatan_pertama) return 'Pihak Pertama: jabatan wajib diisi'
    if (!form.unit_kedua) return 'Pihak Kedua: unit kerja wajib dipilih'
    if (!form.nama_kedua) return 'Pihak Kedua: nama wajib diisi'
    if (!form.jabatan_kedua) return 'Pihak Kedua: jabatan wajib diisi'
    if (!form.tanggal_dokumen) return 'Tanggal dokumen wajib diisi'
    const lampInvalid = form.lampiran.filter(l => !l._deleted).findIndex(l => !l.uraian?.trim())
    if (lampInvalid !== -1) return `Lampiran baris ${lampInvalid + 1}: uraian wajib diisi`
    const angInvalid = form.anggaran.filter(a => !a._deleted).findIndex(a => !a.uraian?.trim())
    if (angInvalid !== -1) return `Anggaran baris ${angInvalid + 1}: uraian wajib diisi`
    return null
  }

  async function handleSave() {
    const err = validate()
    if (err) { showToast('err', err); return }
    await kirimSimpan(false)
  }

  async function kirimSimpan(konfirmasiDataBasi: boolean) {
    setSaving(true)
    const body = {
      tahun: form.tahun,
      tanggal_dokumen: form.tanggal_dokumen,
      jenis_pk: form.jenis_pk,
      unit_pertama: form.unit_pertama, nama_pertama: form.nama_pertama, jabatan_pertama: form.jabatan_pertama,
      pangkat_pertama: form.pangkat_pertama || null, nip_pertama: form.nip_pertama || null,
      unit_kedua: form.unit_kedua, nama_kedua: form.nama_kedua, jabatan_kedua: form.jabatan_kedua,
      pangkat_kedua: form.pangkat_kedua || null, nip_kedua: form.nip_kedua || null,
      lampiran: form.lampiran.filter(l => !l._deleted).map((l, i) => ({
        unit_kerja: l.unit_kerja, level: l.level,
        program: l.program, kegiatan: l.kegiatan, subkegiatan: l.subkegiatan,
        uraian: l.uraian, indikator: l.indikator, target: l.target, satuan: l.satuan,
        renaksi_id: l.renaksi_id ?? null,
        urutan: i,
      })),
      anggaran: form.anggaran.filter(a => !a._deleted).map((a, i) => ({
        unit_kerja: a.unit_kerja, level: a.level,
        program: a.program, kegiatan: a.kegiatan, subkegiatan: a.subkegiatan,
        uraian: a.uraian, keterangan_sumber: a.keterangan_sumber,
        nominal: a.nominal, urutan: i,
        auto_filled_from_blud: a.auto_filled_from_blud,
      })),
      ...(buatOtomatisMeta ? {
        asal_buat_otomatis: buatOtomatisMeta.asal,
        ...(buatOtomatisMeta.sidik ? { sidik_buat_otomatis: buatOtomatisMeta.sidik } : {}),
        ...(konfirmasiDataBasi ? { konfirmasi_data_basi: true } : {}),
      } : {}),
    }
    const url = form.id ? `/api/perjanjian-kinerja/dokumen/${form.id}` : '/api/perjanjian-kinerja/dokumen'
    const method = form.id ? 'PATCH' : 'POST'
    // I4: angka kunci versi yang DIBUKA; server menolak kalau sudah ada simpanan lain.
    const kirim = form.id ? { ...body, expected_version: form.version } : body
    const d = await fetchJson<unknown>(url, { method, body: JSON.stringify(kirim) })
    setSaving(false)
    if (!d.ok && d.code === 'PK_DATA_BASI' && !konfirmasiDataBasi) {
      const pilih = await pilihDialog({
        title: 'Data sumber sudah berubah',
        message: d.message || 'Data sumber (Renaksi/Master/PJ/BLUD) berubah sejak pratinjau dibuat.',
        confirmLabel: 'Muat ulang halaman', altLabel: 'Tetap simpan data lama', variant: 'warning',
      })
      if (pilih === 'utama') window.location.reload()
      else if (pilih === 'lain') void kirimSimpan(true)
      return
    }
    if (d.ok) {
      setBuatOtomatisMeta(null)
      const r = d as unknown as { id: number; version?: number }
      dasarRef.current = sidikForm(form)
      if (typeof r.version === 'number') setForm(f => ({ ...f, version: r.version as number }))
      if (!form.id) {
        // Dokumen baru: lanjut mengisi PK berikutnya (bawaan, Enter) atau tetap di dokumen ini untuk
        // Finalisasi/koreksi — tombol Finalisasi baru ada sesudah dokumen punya id.
        const pilih = await pilihDialog({
          title: `Dokumen #${r.id} tersimpan`,
          message: 'Isi PK berikutnya? Form dikosongkan; tahun, tanggal dokumen, dan jenis tetap.\n\nPilih "Tetap di dokumen ini" untuk Finalisasi atau koreksi.',
          confirmLabel: 'Isi PK berikutnya', altLabel: 'Tetap di dokumen ini', variant: 'success',
        })
        if (pilih === 'utama') {
          mulaiPkBaru(form)
          showToast('ok', `Dokumen #${r.id} tersimpan sebagai DRAFT. Form siap untuk PK berikutnya.`)
        } else {
          router.replace(`/perjanjian-kinerja/form?id=${r.id}`)
          showToast('ok', `Dokumen tersimpan (id #${r.id}). Anda sekarang di mode edit.`)
        }
      } else {
        showToast('ok', 'Perubahan tersimpan')
      }
    } else {
      showToast('err', d.message)
    }
  }

  /** Form kosong untuk PK berikutnya — sumber tetap (tahun/tanggal/jenis) dari `dari`, keadaan bantu ikut diulang. */
  function mulaiPkBaru(dari: PkFormState) {
    const baru = formBerikutnya(dari)
    dasarRef.current = null
    setBuatOtomatisMeta(null)
    lastAutoSuggestRef.current = ''
    setPejabatStatusPertama('idle')
    setPejabatStatusKedua('idle')
    setTab('pihak1')
    setForm(baru)
  }

  /** "+ PK Baru" dari dokumen yang sedang dibuka. Ditanya dulu bila isinya belum tersimpan. */
  async function handlePkBaru() {
    const belumTersimpan = dasarRef.current !== null && sidikForm(form) !== dasarRef.current
    if (belumTersimpan && !(await confirmDialog({
      title: 'Buang perubahan yang belum disimpan?',
      message: `Isian dokumen #${form.id} ada yang belum disimpan. Form akan dikosongkan untuk PK baru.`,
      confirmLabel: 'Buang & buat PK baru', variant: 'danger',
    }))) return
    mulaiPkBaru(form)
    router.push('/perjanjian-kinerja/form')
  }

  async function doFinalize() {
    if (!form.id) return
    setFinalizing(true)
    const d = await fetchJson<unknown>(`/api/perjanjian-kinerja/dokumen/${form.id}/finalize`, { method: 'POST', body: JSON.stringify({ expected_version: form.version }) })
    setFinalizing(false)
    if (d.ok) {
      showToast('ok', 'Dokumen difinalisasi & Word digenerate. Klik Unduh untuk mendapatkan file.')
      setForm(f => ({ ...f, status: 'FINAL', version: f.version + 1 }))
    } else {
      showToast('err', d.message)
    }
  }

  function handleFinalize() {
    if (!form.id) { showToast('err', 'Simpan dokumen terlebih dahulu sebelum finalisasi'); return }
    // Penjaga selaras (ide 18 bagian PK): sebut lampiran yang masih berbeda, tidak memblokir.
    let catatan = ''
    const unitLevel = units.find(u => u.nama_unit === form.unit_pertama)?.level
    if (form.lampiran.some(l => !l._deleted) && unitLevel) {
      const ra = renaksiLampiran ? bandingLampiran(form.lampiran, renaksiLampiran.filter(r => r.level === unitLevel)) : null
      const masterSumber = renaksiLampiran && renaksiLampiranSemua
        ? sumberDariMasterMilikUnit(sasaranRows, renaksiLampiran, renaksiLampiranSemua, unitLevel)
        : null
      const master = masterSumber ? bandingLampiran(form.lampiran, masterSumber) : null
      const bedaRa = ra ? jumlahBedaLampiran(ra) : 0
      const bedaMaster = master ? jumlahBedaLampiran(master, false) : 0
      const target = ra?.targetBeda ?? 0
      const bagian = [
        bedaRa ? `${bedaRa} baris berbeda dari Rencana Aksi` : '',
        bedaMaster ? `${bedaMaster} baris berbeda dari Master Sasaran` : '',
        target ? `${target} target berbeda dari Rencana Aksi` : '',
      ].filter(Boolean)
      if (bagian.length) catatan = `Catatan: lampiran dokumen masih ${bagian.join(', ')}. `
    }
    setConfirm({
      title: 'Finalisasi Dokumen PK',
      message: `${catatan}Finalisasi akan generate dokumen Word dan mengunci dokumen ke status FINAL. Setelah final, dokumen tidak bisa diedit lagi. Lanjutkan?`,
      confirmLabel: 'Ya, Finalisasi',
      confirmKind: 'purple',
      onConfirm: () => { setConfirm(null); void doFinalize() },
    })
  }

  /** Dokumen FINAL terkunci; salinannya yang disunting, dokumen lama tetap arsip. */
  async function handleSalinDraft() {
    if (!form.id) return
    if (!(await confirmDialog({
      title: JUDUL_SALIN_DRAFT,
      message: pesanSalinDraft(form.id, form.unit_pertama),
      confirmLabel: 'Salin jadi DRAFT', variant: 'purple',
    }))) return

    setMenyalin(true)
    const d = await salinDraftBaru(form.id)
    setMenyalin(false)
    if (d.ok && d.id) {
      showToast('ok', `DRAFT baru #${d.id} dibuat dari dokumen FINAL #${form.id}`)
      router.push(`/perjanjian-kinerja/form?id=${d.id}`)
    } else {
      showToast('err', d.message ?? 'Gagal menyalin dokumen')
    }
  }

  async function doDelete() {
    if (!form.id) return
    setDeleting(true)
    const d = await fetchJson<unknown>(`/api/perjanjian-kinerja/dokumen/${form.id}`, { method: 'DELETE' })
    setDeleting(false)
    if (d.ok) {
      showToast('ok', 'Dokumen dihapus')
      router.push('/perjanjian-kinerja/riwayat')
    } else {
      showToast('err', d.message)
    }
  }

  function handleDelete() {
    if (!form.id) { setForm(emptyForm(tahun)); showToast('ok', 'Form direset'); return }
    setConfirm({
      title: 'Hapus Dokumen PK',
      message: `Dokumen #${form.id} akan dihapus permanen termasuk semua lampiran dan anggaran. Aksi ini tidak bisa di-undo. Lanjutkan?`,
      confirmLabel: 'Ya, Hapus',
      confirmKind: 'danger',
      onConfirm: () => { setConfirm(null); void doDelete() },
    })
  }

  function handleDownload() {
    if (!form.id) return
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- unduhan berkas: router.push tidak bisa mengunduh
    window.location.href = `/api/perjanjian-kinerja/dokumen/${form.id}/download`
  }

  const isFinal = form.status === 'FINAL'
  const isLoading = loadingInit || loadingEdit

  const muatBanding = useCallback(async (id: number, diam = false) => {
    if (!diam) setBanding(b => ({ ...b, buka: true, muat: true, galat: null }))
    try {
      const res = await fetch(`/api/perjanjian-kinerja/dokumen/${id}/banding-murni`)
      let json: { ok?: boolean; code?: string; message?: string; murni?: { id: number }; ringkas?: string; baris?: BarisBandingTampil[] } = {}
      try { json = await res.json() } catch { /* bukan JSON */ }
      if (res.status === 404 && json.code === 'TANPA_MURNI') {
        setBanding(b => ({ ...b, muat: false, tanpaMurni: true, galat: diam ? null : (json.message ?? 'Tidak ada PK Murni tahun ini') }))
        return
      }
      if (!res.ok || !json.ok) {
        setBanding(b => ({ ...b, muat: false, galat: json.message ?? 'Gagal memuat banding.' }))
        return
      }
      setBanding({ buka: !diam, muat: false, tanpaMurni: false, galat: null,
        data: { murniId: json.murni?.id ?? 0, ringkas: json.ringkas ?? '', baris: json.baris ?? [] } })
    } catch {
      setBanding(b => ({ ...b, muat: false, galat: 'Gagal terhubung ke server.' }))
    }
  }, [])

  const idBanding = form.jenis_pk === 'PERUBAHAN' ? form.id : null
  useEffect(() => {
    if (!idBanding) return
    let alive = true
    ;(async () => {
      try {
        const res = await fetch(`/api/perjanjian-kinerja/dokumen/${idBanding}/banding-murni`)
        let json: { ok?: boolean; code?: string; message?: string; murni?: { id: number }; ringkas?: string; baris?: BarisBandingTampil[] } = {}
        try { json = await res.json() } catch { /* bukan JSON */ }
        if (!alive) return
        if (res.status === 404 && json.code === 'TANPA_MURNI') {
          setBanding(b => ({ ...b, tanpaMurni: true }))
          return
        }
        if (!res.ok || !json.ok) return
        setBanding(b => ({ ...b, tanpaMurni: false, data: { murniId: json.murni?.id ?? 0, ringkas: json.ringkas ?? '', baris: json.baris ?? [] } }))
      } catch { /* tombol tetap bisa mencoba lagi */ }
    })()
    return () => { alive = false }
  }, [idBanding])
  const lampActiveCount = form.lampiran.filter(l => !l._deleted).length
  const angActiveCount = form.anggaran.filter(a => !a._deleted).length

  return (
    <div style={{ maxWidth: 1400, margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button onClick={() => router.push('/perjanjian-kinerja')} style={btnGhost(false)} data-tooltip="Kembali ke Beranda" data-tooltip-pos="below">
            <ArrowLeft size={14} />
          </button>
          <div>
            <h1 style={{ fontSize: 20, fontWeight: 800, color: '#E6F1FB', margin: 0 }}>
              Form Perjanjian Kinerja
              {form.id && <span style={{ marginLeft: 10, fontSize: 13, color: '#85B7EB', fontFamily: 'JetBrains Mono, ui-monospace, monospace', fontWeight: 700 }}>#{form.id}</span>}
            </h1>
            <p style={{ fontSize: 12, color: '#85B7EB', margin: '4px 0 0' }}>
              Tahun <strong style={{ color: '#FAC775', fontFamily: 'JetBrains Mono, ui-monospace, monospace' }}>{form.tahun}</strong>
              {' · Jenis '}
              <strong style={{ color: '#FAC775' }}>{form.jenis_pk}</strong>
              {' · Status '}
              <span style={{
                display: 'inline-block', padding: '2px 8px', borderRadius: 6,
                fontSize: 10.5, fontWeight: 800, letterSpacing: '.5px',
                background: isFinal ? 'rgba(29,158,117,.18)' : 'rgba(239,159,39,.18)',
                color: isFinal ? '#6EE7B7' : '#FAC775',
                border: `1px solid ${isFinal ? 'rgba(29,158,117,.4)' : 'rgba(239,159,39,.4)'}`,
              }}>{form.status}</span>
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {form.id && isFinal && bolehUbah && (
            <PrimaButton menulis variant="purple" iconLeft={<CopyPlus size={14} />}
              onClick={handleSalinDraft} disabled={menyalin || loadingEdit}
              data-tooltip="Salin seluruh isi dokumen FINAL ke DRAFT baru — dokumen lama tetap arsip" data-tooltip-pos="below">
              {menyalin ? 'Menyalin…' : 'Salin jadi DRAFT'}
            </PrimaButton>
          )}
          {form.id && isFinal && (
            <DownloadButton variant="word" label="Unduh Word" onClick={handleDownload}
              data-tooltip="Unduh dokumen Word" data-tooltip-pos="below" />
          )}
          {form.id && form.jenis_pk === 'PERUBAHAN' && (
            <PrimaButton variant="ghost" iconLeft={<ClipboardList size={14} />}
              onClick={() => { if (form.id) void muatBanding(form.id) }}
              disabled={banding.muat || banding.tanpaMurni}
              data-tooltip={banding.tanpaMurni ? 'Tidak ada PK Murni tahun ini' : 'Bandingkan dokumen tersimpan dengan PK Murni tahun ini'} data-tooltip-pos="below">
              {banding.muat ? 'Memuat…' : 'Banding dengan Murni'}
            </PrimaButton>
          )}
          {form.id && (
            <SalinKeLkjip
              salinan={salinanPk({
                tahun: Number(form.tahun),
                pihak: form.unit_pertama,
                versi: form.jenis_pk === 'PERUBAHAN' ? 'berlaku' : 'murni',
                tampilan: tab === 'lampiran' ? 'anggaran' : 'kinerja',
                status: form.status === 'FINAL' ? 'FINAL' : 'DRAFT',
                dokumen_id: form.id,
              })}
              tabel={() => null}
              alasanMati="Simpan dokumen dulu sebelum menyalin ke LKJIP"
            />
          )}
          {form.id === null && bolehUbah && (
            <PrimaButton variant="purple" iconLeft={<Sparkles size={14} />}
              onClick={() => setBuatOtomatisBuka(true)} disabled={saving || finalizing || deleting || isLoading}
              data-tooltip="Isi lampiran & anggaran otomatis dari Renaksi + Master PJ" data-tooltip-pos="below">
              Buat otomatis
            </PrimaButton>
          )}
          {bolehUbah && (
            <>
              {form.id && (
                <PrimaButton variant="purple" iconLeft={<Plus size={14} />}
                  onClick={handlePkBaru} disabled={saving || finalizing || deleting}
                  data-tooltip="Kosongkan form untuk PK baru (tahun, tanggal, jenis tetap)" data-tooltip-pos="below">
                  PK Baru
                </PrimaButton>
              )}
              <PrimaButton variant="danger" iconLeft={<DeleteIcon size={14} />}
                onClick={handleDelete} disabled={deleting || isFinal}
                data-tooltip={isFinal ? 'Dokumen FINAL dihapus lewat Riwayat (khusus SUPER_ADMIN/ADMIN)' : 'Hapus dokumen / reset form'} data-tooltip-pos="below">
                {deleting ? 'Menghapus…' : (form.id ? 'Hapus' : 'Reset')}
              </PrimaButton>
              <PrimaButton menulis variant="primary" iconLeft={<Save size={14} />}
                onClick={handleSave} disabled={saving || isFinal || isLoading}
                data-tooltip={isFinal ? 'Dokumen sudah FINAL — pakai "Salin jadi DRAFT" untuk menyunting salinannya' : 'Simpan ke server'} data-tooltip-pos="below">
                {saving ? 'Menyimpan…' : 'Simpan'}
              </PrimaButton>
              {form.id && !isFinal && (
                <PrimaButton menulis variant="success" iconLeft={<FileCheck2 size={14} />}
                  onClick={handleFinalize} disabled={finalizing || isLoading}
                  data-tooltip="Generate Word + kunci dokumen FINAL" data-tooltip-pos="below">
                  {finalizing ? 'Memproses…' : 'Finalisasi'}
                </PrimaButton>
              )}
            </>
          )}
        </div>
      </div>

      {/* Unduh Word tetap ada di atas — mengunduh bukan mengubah. */}
      {!bolehUbah && <SpandukLihat menu="form" />}

      {toast && (
        <div style={{
          marginBottom: 12, padding: '10px 14px', borderRadius: 8,
          display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 600,
          background: toast.kind === 'ok' ? 'rgba(29,158,117,.15)' : 'rgba(226,75,74,.15)',
          border: `1px solid ${toast.kind === 'ok' ? 'rgba(29,158,117,.4)' : 'rgba(226,75,74,.4)'}`,
          color: toast.kind === 'ok' ? '#6EE7B7' : '#FCA5A5',
        }}>
          {toast.kind === 'ok' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          {toast.msg}
        </div>
      )}

      {isLoading && (
        <div style={{
          padding: 40, textAlign: 'center', borderRadius: 10,
          background: '#042C53', border: '1px solid #0C447C', color: '#85B7EB', fontSize: 13,
        }}>
          <Loader2 size={28} style={{ animation: 'pk-spin 1s linear infinite', marginBottom: 8 }} />
          <div>Memuat data…</div>
          <style>{`@keyframes pk-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
        </div>
      )}

      {!isLoading && (
        <>
          <div style={{
            display: 'flex', gap: 8, marginBottom: 12, padding: 4, borderRadius: 10,
            background: 'rgba(12,68,124,.25)', border: '1px solid #0C447C',
            width: 'fit-content',
          }}>
            <TabPill active={tab === 'pihak1'} onClick={() => setTab('pihak1')} color="#3B82F6" icon={User}
              label="Pihak Pertama" sub="(Bawahan)" badge={form.unit_pertama ? '✓' : null} />
            <TabPill active={tab === 'pihak2'} onClick={() => setTab('pihak2')} color="#8B5CF6" icon={Crown}
              label="Pihak Kedua" sub="(Atasan)" badge={form.unit_kedua ? '✓' : null} />
            <TabPill active={tab === 'lampiran'} onClick={() => setTab('lampiran')} color="#EF9F27" icon={ClipboardList}
              label="Lampiran" sub="& Anggaran" badge={`${lampActiveCount}+${angActiveCount}`} />
          </div>

          <div style={{ background: '#042C53', border: '1px solid #0C447C', borderRadius: 10, padding: 16 }}>
            {tab === 'pihak1' && (
              <PihakPertamaForm
                form={form} setForm={setForm} units={units}
                disabled={isFinal}
                onUnitChange={handleUnitPertamaChange}
                pejabatStatus={pejabatStatusPertama}
              />
            )}
            {tab === 'pihak2' && (
              <PihakKeduaForm
                form={form} setForm={setForm} units={units}
                disabled={isFinal}
                onUnitChange={handleUnitKeduaChange}
                pejabatStatus={pejabatStatusKedua}
              />
            )}
            {tab === 'lampiran' && (
              <LampiranAnggaranSplit
                form={form} setForm={setForm}
                units={units}
                hierarchy={hierarchy}
                sasaranRows={sasaranRows}
                renaksiLampiran={renaksiLampiran}
                renaksiSemua={renaksiLampiranSemua}
                bolehUbah={bolehUbah}
                disabled={isFinal}
              />
            )}
          </div>
        </>
      )}

      {banding.buka && (
        <div role="dialog" aria-modal="true" aria-label="Banding PK Murni dan Perubahan"
          onClick={() => setBanding(b => ({ ...b, buka: false }))}
          style={{
            position: 'fixed', inset: 0, zIndex: 1000,
            background: 'rgba(2,15,28,.72)', backdropFilter: 'blur(4px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
          }}>
          <div onClick={e => e.stopPropagation()} style={{
            background: '#042C53', borderRadius: 14, border: '1px solid rgba(24,95,165,.5)',
            boxShadow: '0 20px 60px rgba(0,0,0,.5)', maxWidth: 900, width: '100%',
            maxHeight: '85vh', overflow: 'auto', padding: 22, color: '#E6F1FB',
            display: 'flex', flexDirection: 'column', gap: 12,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div style={{ fontSize: 16, fontWeight: 800 }}>Banding PK Murni ↔ Perubahan</div>
              <PrimaButton variant="ghost" size="sm" onClick={() => setBanding(b => ({ ...b, buka: false }))}>Tutup</PrimaButton>
            </div>
            <div style={{ fontSize: 12, color: '#85B7EB' }}>
              Membandingkan versi tersimpan dokumen ini dengan PK Murni FINAL tahun ini{banding.data?.murniId ? ` (#${banding.data.murniId})` : ''}.
            </div>
            {banding.galat && <div style={{ fontSize: 12.5, color: '#FCA5A5' }}>{banding.galat}</div>}
            {!banding.galat && banding.data && (
              <>
                <div style={{ fontSize: 13, fontWeight: 600 }}>{banding.data.ringkas}</div>
                {banding.data.baris.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: '#85B7EB' }}>Tidak ada perbedaan antara PK Murni dan PK Perubahan.</div>
                ) : (
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                    <thead>
                      <tr style={{ textAlign: 'left', color: '#85B7EB' }}>
                        <th style={{ padding: '6px 8px' }}>Bagian</th>
                        <th style={{ padding: '6px 8px' }}>Jenis</th>
                        <th style={{ padding: '6px 8px' }}>Uraian</th>
                        <th style={{ padding: '6px 8px' }}>Perubahan</th>
                      </tr>
                    </thead>
                    <tbody>
                      {banding.data.baris.map((b, i) => (
                        <tr key={i} style={{ borderTop: '1px solid rgba(24,95,165,.45)', verticalAlign: 'top' }}>
                          <td style={{ padding: '6px 8px' }}>{b.bagian === 'lampiran' ? 'Lampiran' : 'Anggaran'}</td>
                          <td style={{ padding: '6px 8px', fontWeight: 700, color: b.jenis === 'baru' ? '#6EE7B7' : b.jenis === 'hilang' ? '#FCA5A5' : '#FAC775' }}>
                            {b.jenis === 'baru' ? 'BARU' : b.jenis === 'hilang' ? 'HILANG' : 'BERUBAH'}
                          </td>
                          <td style={{ padding: '6px 8px' }}>{b.label}</td>
                          <td style={{ padding: '6px 8px', whiteSpace: 'pre-line' }}>
                            {b.kolom.length === 0 ? '—' : b.kolom.map(([label, murni, ubah]) => `${label}: ${murni || '—'} → ${ubah || '—'}`).join('\n')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {buatOtomatisBuka && (
        <BuatOtomatisModal
          tahun={form.tahun}
          jenisPk={form.jenis_pk}
          units={units}
          tanggalDokumen={form.tanggal_dokumen}
          jumlahLampiranLama={form.lampiran.length}
          jumlahAnggaranLama={form.anggaran.length}
          onClose={() => setBuatOtomatisBuka(false)}
          onToast={showToast}
          onTerapkan={(draf: DrafTerapan) => {
            const hasil = gabungDrafForm({
              lama: { lampiran: form.lampiran, anggaran: form.anggaran },
              baru: { lampiran: draf.lampiran, anggaran: draf.anggaran },
              unit: draf.unit,
              mode: draf.mode,
              buatId: () => genRowId(),
            })
            setForm(f => ({
              ...f,
              unit_pertama: draf.unit || f.unit_pertama,
              nama_pertama: draf.header.nama_pertama || f.nama_pertama,
              jabatan_pertama: draf.header.jabatan_pertama || f.jabatan_pertama,
              pangkat_pertama: draf.header.pangkat_pertama || f.pangkat_pertama,
              nip_pertama: draf.header.nip_pertama || f.nip_pertama,
              unit_kedua: draf.header.unit_kedua || f.unit_kedua,
              nama_kedua: draf.header.nama_kedua || f.nama_kedua,
              jabatan_kedua: draf.header.jabatan_kedua || f.jabatan_kedua,
              pangkat_kedua: draf.header.pangkat_kedua || f.pangkat_kedua,
              nip_kedua: draf.header.nip_kedua || f.nip_kedua,
              lampiran: hasil.lampiran,
              anggaran: hasil.anggaran,
            }))
            if (draf.asal_buat_otomatis) {
              setBuatOtomatisMeta({ asal: draf.asal_buat_otomatis, sidik: draf.sidik_sumber })
            }
            setBuatOtomatisBuka(false)
            const dilewati = hasil.ringkasan.lampiranDilewati + hasil.ringkasan.anggaranDilewati
            showToast('ok', dilewati > 0
              ? `Form terisi — periksa lalu klik Simpan (${dilewati} baris sama dilewati)`
              : 'Form terisi — periksa lalu klik Simpan')
          }}
        />
      )}

      {confirm && (
        <ConfirmDialog
          title={confirm.title}
          message={confirm.message}
          confirmLabel={confirm.confirmLabel}
          confirmKind={confirm.confirmKind}
          onConfirm={confirm.onConfirm}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  )
}

function TabPill({
  active, onClick, color, icon: Icon, label, sub, badge,
}: {
  active: boolean; onClick: () => void; color: string
  icon: React.ElementType; label: string; sub: string
  badge: string | null
}) {
  return (
    <button onClick={onClick}
      style={{
        display: 'flex', alignItems: 'center', gap: 8,
        padding: '8px 14px', borderRadius: 7, cursor: 'pointer',
        border: active ? `1.5px solid ${color}` : '1.5px solid transparent',
        background: active ? `linear-gradient(135deg, ${color}33, ${color}11)` : 'transparent',
        color: active ? color : '#85B7EB',
        fontSize: 12.5, fontWeight: active ? 800 : 600,
        fontFamily: 'inherit', transition: 'all .15s',
      }}>
      <Icon size={15} />
      <span>{label} <span style={{ opacity: .6, fontSize: 11, fontWeight: 600 }}>{sub}</span></span>
      {badge && (
        <span style={{
          display: 'inline-block', padding: '1px 7px', borderRadius: 4,
          fontSize: 10, fontWeight: 800,
          background: active ? `${color}33` : 'rgba(133,183,235,.18)',
          color: active ? color : '#85B7EB',
          fontFamily: 'JetBrains Mono, ui-monospace, monospace',
        }}>{badge}</span>
      )}
    </button>
  )
}

function btnBase(disabled: boolean, bg: string, color: string, border?: string): React.CSSProperties {
  return {
    display: 'inline-flex', alignItems: 'center', gap: 6,
    padding: '7px 12px', borderRadius: 6,
    background: bg, color, border: border ?? 'none',
    fontSize: 12, fontWeight: 700, fontFamily: 'inherit',
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.5 : 1, transition: 'all .15s',
  }
}
function btnGhost(d: boolean): React.CSSProperties { return btnBase(d, 'transparent', '#B5D4F4', '1px solid #185FA5') }

// Modal konfirmasi sesuai design-system PRIMA (canvas-dark overlay + surface-card panel).
// Purple kind = aksi review/ajukan (mis. finalisasi). Danger kind = aksi hapus.
function ConfirmDialog({
  title, message, confirmLabel, confirmKind, onConfirm, onCancel,
}: {
  title: string
  message: string
  confirmLabel: string
  confirmKind: 'purple' | 'danger'
  onConfirm: () => void
  onCancel: () => void
}) {
  const confirmBg = confirmKind === 'purple' ? '#7C5CFC' : '#E24B4A'
  const confirmShadow = confirmKind === 'purple' ? 'rgba(124,92,252,.35)' : 'rgba(226,75,74,.35)'
  return (
    <div
      onClick={onCancel}
      style={{
        position: 'fixed', inset: 0, zIndex: 1000,
        background: 'rgba(2,15,28,.72)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 20, animation: 'pkConfirmFade .18s ease-out',
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          background: '#042C53', borderRadius: 14,
          border: '1px solid rgba(24,95,165,.5)',
          boxShadow: '0 20px 60px rgba(0,0,0,.5)',
          maxWidth: 460, width: '100%',
          padding: 22, display: 'flex', flexDirection: 'column', gap: 14,
          color: '#E6F1FB',
        }}
      >
        <div style={{ fontSize: 16, fontWeight: 800, letterSpacing: '.2px' }}>{title}</div>
        <div style={{ fontSize: 13, lineHeight: 1.6, color: '#B5D4F4' }}>{message}</div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
          <button onClick={onCancel} style={{
            padding: '9px 16px', borderRadius: 6,
            background: 'transparent', color: '#B5D4F4',
            border: '1px solid #185FA5', fontSize: 12.5, fontWeight: 700,
            fontFamily: 'inherit', cursor: 'pointer', transition: 'all .15s',
          }}>Batal</button>
          <button onClick={onConfirm} autoFocus style={{
            padding: '9px 16px', borderRadius: 6,
            background: confirmBg, color: '#FFFFFF',
            border: 'none', fontSize: 12.5, fontWeight: 800,
            fontFamily: 'inherit', cursor: 'pointer', transition: 'all .15s',
            boxShadow: `0 4px 12px ${confirmShadow}`,
          }}>{confirmLabel}</button>
        </div>
      </div>
      <style>{`@keyframes pkConfirmFade { from { opacity: 0 } to { opacity: 1 } }`}</style>
    </div>
  )
}
