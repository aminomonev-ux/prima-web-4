'use client'
// Modal "Buat otomatis Form PK": pilih unit Pihak Pertama, muat pratinjau BACA-SAJA dari
// Renaksi + Master PJ, periksa lampiran/anggaran/dilewati/perlu dicek, lalu isi form.
// Tidak ada penulisan DB di sini — menerapkan hanya mengubah state form (L78).

import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Download, Loader2, RefreshCw, Sparkles, Trash2, X } from 'lucide-react'
import PrimaButton from '@/components/ui/PrimaButton'
import { temaTerang } from '@/components/renaksi/SelarasRenaksi'
import { fetchJson } from '@/lib/shared/api'
import { fmtRp } from '../../_utils/pk-format'
import type { PkJenis, PkUnitKerja } from '../../_utils/pk-types'
import {
  PENERIMA_BLUD_DENGAN, POTONGAN_UNIT_BATCH, deteksiBludOtomatis, porsiBludEntitas, ringkasBatch, susunDrafPk,
  type DrafBuatOtomatis, type HasilUnitBatch, type PratinjauBuatOtomatis, type RingkasanBatch,
  type StatusUnitBatch,
} from '@/lib/pk/buat-otomatis'
import type { ModeTerapan } from '@/lib/pk/gabung-draf'
import type { KesiapanBuatOtomatis, StatusKesiapanUnit } from '@/lib/pk/kesiapan'
import {
  gabungHasilBatch, kelompokkanPerluDicek, unitGagalDariHasil,
} from '@/lib/pk/tindak-lanjut'
import type { AsalBuatOtomatis } from '@/lib/pk/asal-buat-otomatis'
import type { HasilBandingTahunLalu } from '@/lib/pk/banding-pk-tahun-lalu'
import type { HasilKualitasMaster } from '@/lib/pk/kualitas-master'
import { bentukCsvRingkasanBatch, namaBerkasCsv } from '@/lib/pk/ringkasan-csv'
import PemilihUnitPk from './PemilihUnitPk'
import {
  NAMA_SUMBER_BLUD, labelVersiBlud, type SumberBlud, type VersiBlud,
} from '@/lib/pk/nominal-blud'

export interface DrafTerapan extends DrafBuatOtomatis {
  unit: string
  header: PratinjauBuatOtomatis['header']
  mode: ModeTerapan
  asal_buat_otomatis?: AsalBuatOtomatis
  sidik_sumber?: string
  pratinjau_pada?: string
}

const KUNCI_SESI = (tahun: string, jenisPk: string) => `pk-buat-otomatis:${tahun}:${jenisPk}`
const LABEL_KODE_DICEK: Record<string, string> = {
  beda_cabang: 'Unit PJ beda cabang',
  level_lebih_dalam: 'Unit PJ lebih dalam dari level unit',
  konflik_leluhur: 'Konflik dengan unit leluhur',
  pj_nonaktif: 'PJ nonaktif',
  entitas_hilang: 'Entitas tidak ada di Master',
}

interface SesiTersimpan {
  mode: 'banyak' | 'satu'
  unit: string
  pilihanUnit: string[]
  ikut: number[]
  penerima: string
  caraBlud: 'otomatis' | 'manual'
  pilihSebagian: string[] | null
  bludDilepas: string[]
}

/** Baca pilihan terakhir dari sessionStorage — hanya nama/ID/boolean, tanpa nominal/NIP/token. */
function bacaSesi(tahun: string, jenisPk: string, units: PkUnitKerja[]): SesiTersimpan {
  const kosong: SesiTersimpan = {
    mode: 'banyak', unit: '', pilihanUnit: [], ikut: [], penerima: '',
    caraBlud: 'otomatis', pilihSebagian: null, bludDilepas: [],
  }
  try {
    const mentah = window.sessionStorage.getItem(KUNCI_SESI(tahun, jenisPk))
    if (!mentah) return kosong
    const s = JSON.parse(mentah) as Record<string, unknown>
    const namaUnitSah = new Set(units.filter(u => u.active && u.selectable_as_pertama).map(u => u.nama_unit))
    const teks = (x: unknown): x is string => typeof x === 'string'
    return {
      mode: s.mode === 'satu' ? 'satu' : 'banyak',
      unit: teks(s.unit) && namaUnitSah.has(s.unit) ? s.unit : '',
      pilihanUnit: Array.isArray(s.pilihanUnit) ? s.pilihanUnit.filter(teks).filter(x => namaUnitSah.has(x)) : [],
      ikut: Array.isArray(s.ikut) ? s.ikut.filter((x): x is number => typeof x === 'number') : [],
      penerima: teks(s.penerima) ? s.penerima.slice(0, 500) : '',
      caraBlud: s.caraBlud === 'manual' ? 'manual' : 'otomatis',
      pilihSebagian: Array.isArray(s.pilihSebagian) ? s.pilihSebagian.filter(teks) : null,
      bludDilepas: Array.isArray(s.bludDilepas) ? s.bludDilepas.filter(teks) : [],
    }
  } catch {
    return kosong
  }
}

const LABEL_STATUS_BATCH: Record<StatusUnitBatch, string> = {
  dibuat: 'DIBUAT', sudah_ada: 'SUDAH ADA', dilewati: 'DILEWATI', gagal: 'GAGAL',
}

const LABEL_KESIAPAN: Record<StatusKesiapanUnit, string> = {
  siap: 'SIAP', ada_catatan: 'ADA CATATAN', sudah_ada: 'SUDAH ADA', perlu_data: 'PERLU DATA',
}

export default function BuatOtomatisModal({
  tahun, jenisPk, units, tanggalDokumen, jumlahLampiranLama, jumlahAnggaranLama,
  onClose, onTerapkan, onToast,
}: {
  tahun: string
  jenisPk: PkJenis
  units: PkUnitKerja[]
  tanggalDokumen: string
  jumlahLampiranLama: number
  jumlahAnggaranLama: number
  onClose: () => void
  onTerapkan: (draf: DrafTerapan) => void
  onToast: (kind: 'ok' | 'err', msg: string) => void
}) {
  const sesiAwal = useMemo(() => bacaSesi(tahun, jenisPk, units), [tahun, jenisPk, units])
  const [mode, setMode] = useState<'banyak' | 'satu'>(() => sesiAwal.mode)
  const [pilihanUnit, setPilihanUnit] = useState<Set<string>>(() => new Set(sesiAwal.pilihanUnit))
  const [bludDilepas, setBludDilepas] = useState<Set<string>>(() => new Set(sesiAwal.bludDilepas))
  const [rincianIdx, setRincianIdx] = useState<number | null>(null)
  const [membuatBatch, setMembuatBatch] = useState(false)
  const [galatBatch, setGalatBatch] = useState<string | null>(null)
  const [hasilBatch, setHasilBatch] = useState<{ hasil: HasilUnitBatch[]; ringkasan: RingkasanBatch } | null>(null)
  const [progresBatch, setProgresBatch] = useState<{ mulai: number; selesai: number; total: number } | null>(null)
  const [batchIds, setBatchIds] = useState<string[]>([])
  const [batalDilewati, setBatalDilewati] = useState<number[]>([])
  const [batalDialog, setBatalDialog] = useState<{
    buka: boolean; jalan: boolean; galat: string | null;
    hasil: { dihapus: Array<{ id: number; unit: string; tahun: string }>; dilewati: Array<{ id: number; alasan: string }> } | null
  } | null>(null)
  const [banding, setBanding] = useState<{
    buka: boolean; muat: boolean; galat: string | null;
    data: (HasilBandingTahunLalu & { tahun_lalu: number }) | null
  } | null>(null)
  const [kualitas, setKualitas] = useState<(HasilKualitasMaster & { tahun: number; dihitung_pada: string }) | null>(null)
  const [kualitasBuka, setKualitasBuka] = useState(false)
  const [unit, setUnit] = useState(() => sesiAwal.unit)
  const [pratinjau, setPratinjau] = useState<PratinjauBuatOtomatis | null>(null)
  const [galat, setGalat] = useState<{ code?: string; message: string } | null>(null)
  const [memuat, setMemuat] = useState(false)
  const [ikut, setIkut] = useState<Set<number>>(() => new Set(sesiAwal.ikut))
  const [penerima, setPenerima] = useState(() => sesiAwal.penerima)
  const [caraBlud, setCaraBlud] = useState<'otomatis' | 'manual'>(() => sesiAwal.caraBlud)
  /** null = semua entitas dicentang; Set = pilihan sebagian (checklist). */
  const [pilihSebagian, setPilihSebagian] = useState<Set<string> | null>(
    () => (sesiAwal.pilihSebagian ? new Set(sesiAwal.pilihSebagian) : null),
  )
  const [versiKey, setVersiKey] = useState('')
  const [kesiapanBuka, setKesiapanBuka] = useState(false)
  const [kesiapan, setKesiapan] = useState<KesiapanBuatOtomatis | null>(null)
  const [memuatKesiapan, setMemuatKesiapan] = useState(false)
  const [galatKesiapan, setGalatKesiapan] = useState<string | null>(null)
  const [mintaKonfirmasi, setMintaKonfirmasi] = useState<{
    draf: DrafBuatOtomatis; lamaLampiran: number; lamaAnggaran: number
  } | null>(null)
  const seqRef = useRef(0)
  const batchJalanRef = useRef(false)
  const transisiTerapkanRef = useRef(false)
  const terkunci = membuatBatch || hasilBatch !== null

  const unitPilihan = useMemo(
    () => units.filter(u => u.active && u.selectable_as_pertama),
    [units],
  )

  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (rincianIdx !== null) { setRincianIdx(null); return }
      if (e.key === 'Escape' && !membuatBatch && !mintaKonfirmasi) onClose()
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [membuatBatch, mintaKonfirmasi, rincianIdx, onClose])

  useEffect(() => {
    try {
      window.sessionStorage.setItem(KUNCI_SESI(tahun, jenisPk), JSON.stringify({
        mode, unit, pilihanUnit: [...pilihanUnit], ikut: [...ikut], penerima, caraBlud,
        pilihSebagian: pilihSebagian ? [...pilihSebagian] : null,
        bludDilepas: [...bludDilepas],
      }))
    } catch { /* abaikan */ }
  }, [tahun, jenisPk, mode, unit, pilihanUnit, ikut, penerima, caraBlud, pilihSebagian, bludDilepas])

  const kunciVersi = (v: Pick<VersiBlud, 'sumber' | 'versi'>) => `${v.sumber}|${v.versi}`

  function toggleUnitBatch(nama: string) {
    setPilihanUnit(prev => {
      const next = new Set(prev)
      if (next.has(nama)) next.delete(nama)
      else next.add(nama)
      return next
    })
    setHasilBatch(null)
    setGalatBatch(null)
  }

  async function buatBatch() {
    if (batchJalanRef.current || terkunci) return
    const unitsDipilih = unitPilihan
      .filter(u => pilihanUnit.has(u.nama_unit))
      .map(u => u.nama_unit)
    if (unitsDipilih.length === 0) {
      setGalatBatch('Pilih minimal satu unit Pihak Pertama dulu.')
      return
    }
    if (!tanggalDokumen) {
      setGalatBatch('Tanggal dokumen belum terisi di form.')
      return
    }
    await jalankanBatch(unitsDipilih, false)
  }

  async function cobaLagiGagal() {
    if (batchJalanRef.current) return
    const unitsKirim = unitGagalDariHasil(hasilBatch?.hasil ?? [])
    if (unitsKirim.length === 0) return
    if (!tanggalDokumen) {
      setGalatBatch('Tanggal dokumen belum terisi di form.')
      return
    }
    await jalankanBatch(unitsKirim, true)
  }

  async function jalankanBatch(unitsDipilih: string[], retry: boolean) {
    batchJalanRef.current = true
    setMembuatBatch(true)
    setGalatBatch(null)
    if (!retry) { setHasilBatch(null); setBatchIds([]); setBatalDilewati([]) }
    setProgresBatch(null)
    const PT = POTONGAN_UNIT_BATCH
    let kumpulan: HasilUnitBatch[] = retry ? [...(hasilBatch?.hasil ?? [])] : []
    let gagalJaringan = false
    try {
      for (let i = 0; i < unitsDipilih.length; i += PT) {
        const potongan = unitsDipilih.slice(i, i + PT)
        setProgresBatch({ mulai: i + 1, selesai: i + potongan.length, total: unitsDipilih.length })
        const d = await fetchJson<{ hasil: HasilUnitBatch[]; ringkasan: RingkasanBatch }>(
          '/api/perjanjian-kinerja/buat-otomatis',
          {
            method: 'POST',
            body: JSON.stringify({ tahun, tanggal_dokumen: tanggalDokumen, jenis_pk: jenisPk, units: potongan }),
          },
        )
        if (!d.ok) {
          const pesan = d.message || 'Gagal membuat PK otomatis.'
          setGalatBatch(pesan)
          onToast('err', pesan)
          gagalJaringan = true
          break
        }
        const r = d as unknown as { hasil?: HasilUnitBatch[]; ringkasan?: RingkasanBatch; batch_id?: string }
        if (!Array.isArray(r.hasil) || !r.ringkasan) {
          const pesan = 'Server tidak mengirim hasil pembuatan.'
          setGalatBatch(pesan)
          onToast('err', pesan)
          gagalJaringan = true
          break
        }
        kumpulan = gabungHasilBatch(kumpulan, r.hasil)
        setHasilBatch({ hasil: [...kumpulan], ringkasan: ringkasBatch(kumpulan) })
        if (typeof r.batch_id === 'string') {
          const bid = r.batch_id
          setBatchIds(prev => (prev.includes(bid) ? prev : [...prev, bid]))
        }
      }
      const ringkas = ringkasBatch(kumpulan)
      if (!gagalJaringan && kumpulan.length > 0) {
        if (ringkas.dibuat > 0) {
          onToast('ok', `${ringkas.dibuat} dokumen PK DRAFT dibuat. Buka menu Riwayat untuk melihat atau menyunting.`)
        } else {
          onToast('err', 'Tidak ada dokumen baru yang dibuat. Lihat hasil per unit.')
        }
      }
    } finally {
      batchJalanRef.current = false
      setMembuatBatch(false)
      setProgresBatch(null)
    }
  }

  function pesanPenolakan(code: string | undefined, message: string): string {
    if (code === 'MASTER_BELUM_LENGKAP') {
      return `${message} Buka menu Import Renaksi untuk mengisi Master Program/Sasaran.`
    }
    if (code === 'PK_SUDAH_ADA') {
      return `${message} Buka menu Riwayat untuk menyunting dokumen tersebut.`
    }
    return message
  }

  async function muat(
    targetUnit: string,
    mode: 'baru' | 'versi',
    pilihVersi?: { sumber: SumberBlud; versi: string },
  ) {
    if (!targetUnit) {
      setGalat({ message: 'Pilih unit Pihak Pertama dulu.' })
      return
    }
    const seq = ++seqRef.current
    setMemuat(true)
    setGalat(null)
    const qs = new URLSearchParams({ tahun, unit: targetUnit, jenis_pk: jenisPk })
    if (pilihVersi) {
      qs.set('sumber_blud', pilihVersi.sumber)
      qs.set('versi_blud', pilihVersi.versi)
    }
    const d = await fetchJson<{ pratinjau: PratinjauBuatOtomatis }>(
      `/api/perjanjian-kinerja/buat-otomatis?${qs.toString()}`,
    )
    if (seq !== seqRef.current) return
    setMemuat(false)
    if (!d.ok) {
      const pesan = pesanPenolakan(d.code, d.message || 'Gagal memuat pratinjau.')
      setGalat({ code: d.code, message: pesan })
      if (mode === 'baru') setPratinjau(null)
      else if (pratinjau?.blud.sumber && pratinjau.blud.versi) {
        setVersiKey(kunciVersi({ sumber: pratinjau.blud.sumber, versi: pratinjau.blud.versi }))
      }
      onToast('err', pesan)
      return
    }
    const baru = (d as unknown as { pratinjau?: PratinjauBuatOtomatis }).pratinjau
    if (!baru) {
      const pesan = 'Server tidak mengirim pratinjau.'
      setGalat({ message: pesan })
      onToast('err', pesan)
      return
    }
    setPratinjau(baru)
    setUnit(baru.unit)
    setVersiKey(baru.blud.sumber && baru.blud.versi
      ? kunciVersi({ sumber: baru.blud.sumber, versi: baru.blud.versi })
      : '')
    if (mode === 'baru') {
      setIkut(new Set())
      setPenerima(baru.penerimaBludBawaan ?? '')
      setCaraBlud('otomatis')
    } else {
      setIkut(prev => new Set([...prev].filter(id =>
        baru.klasifikasi.some(k => k.renaksi_id === id && k.status === 'perlu_dicek'))))
    }
    setPilihSebagian(null)
  }

  function handleUnitChange(v: string) {
    setUnit(v)
    setPratinjau(null)
    setGalat(null)
    setIkut(new Set())
    setPenerima('')
    setCaraBlud('otomatis')
    setPilihSebagian(null)
    setBludDilepas(new Set())
    setRincianIdx(null)
    setVersiKey('')
  }

  function toggleBludDilepas(key: string) {
    setBludDilepas(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function handleVersiChange(value: string) {
    setVersiKey(value)
    if (!value) return
    const [sumber, versi] = value.split('|') as [SumberBlud, string]
    void muat(unit, 'versi', { sumber, versi })
  }

  function toggleIkut(renaksiId: number) {
    const k = pratinjau?.klasifikasi.find(x => x.renaksi_id === renaksiId)
    const akanDicentang = !ikut.has(renaksiId)
    setIkut(prev => {
      const next = new Set(prev)
      if (next.has(renaksiId)) next.delete(renaksiId)
      else next.add(renaksiId)
      return next
    })
    // Entitas yang baru dicentang lewat "Perlu dicek" ikut terpilih di checklist.
    if (akanDicentang && k && pilihSebagian) {
      setPilihSebagian(baru => baru ? new Set([...baru, k.entitas_key]) : baru)
    }
  }

  const entitasLevel = useMemo(() => {
    if (!pratinjau) return []
    const peta = new Map<string, { key: string; nama: string }>()
    for (const k of pratinjau.klasifikasi) {
      if (k.level_pk != null && k.level_pk !== pratinjau.level) continue
      const hilang = k.alasan.some(a => a.kode === 'entitas_hilang')
      const boleh = !hilang && (
        k.status === 'cocok'
        || (k.status === 'perlu_dicek' && ikut.has(Number(k.renaksi_id)))
      )
      if (!boleh || peta.has(k.entitas_key)) continue
      peta.set(k.entitas_key, { key: k.entitas_key, nama: k.nama })
    }
    return [...peta.values()]
  }, [pratinjau, ikut])

  const entitasBlud = useMemo(
    () => (pratinjau ? porsiBludEntitas(pratinjau) : []),
    [pratinjau],
  )

  const entitasKandidat = useMemo(() => {
    if (!pratinjau) return []
    const peta = new Map<string, { key: string; nama: string; sumberBlud: boolean }>()
    for (const e of entitasLevel) peta.set(e.key, { key: e.key, nama: e.nama, sumberBlud: false })
    for (const e of entitasBlud) {
      const ada = peta.get(e.key)
      if (ada) ada.sumberBlud = true
      else peta.set(e.key, { key: e.key, nama: e.nama, sumberBlud: true })
    }
    return [...peta.values()]
  }, [pratinjau, entitasLevel, entitasBlud])

  const kunciTerpilih = useMemo(() => {
    if (pilihSebagian == null) return new Set(entitasKandidat.map(e => e.key))
    return new Set(entitasKandidat.filter(e => pilihSebagian.has(e.key)).map(e => e.key))
  }, [entitasKandidat, pilihSebagian])

  const semuaTerpilih = entitasKandidat.length > 0 && kunciTerpilih.size === entitasKandidat.length

  function toggleEntitas(key: string) {
    const dasar = new Set(kunciTerpilih)
    if (dasar.has(key)) dasar.delete(key)
    else dasar.add(key)
    setPilihSebagian(entitasKandidat.every(e => dasar.has(e.key)) ? null : dasar)
  }

  function pilihSemuaEntitas(centang: boolean) {
    setPilihSebagian(centang ? null : new Set())
  }

  const deteksiBludAuto = useMemo(() => {
    if (!pratinjau || caraBlud !== 'otomatis') return null
    return deteksiBludOtomatis(pratinjau, kunciTerpilih)
  }, [pratinjau, caraBlud, kunciTerpilih])

  const penerimaEfektif = useMemo(() => {
    if (penerima === PENERIMA_BLUD_DENGAN) return PENERIMA_BLUD_DENGAN
    const cocok = entitasLevel.find(e => e.key === penerima || e.nama === penerima)
    return cocok?.key ?? ''
  }, [entitasLevel, penerima])

  const draf = useMemo(() => {
    if (!pratinjau) return null
    return susunDrafPk(pratinjau, {
      ikut_perlu_dicek: ikut,
      penerima_blud: caraBlud === 'manual' ? (penerimaEfektif || null) : null,
      entitas_dipilih: caraBlud === 'otomatis' ? kunciTerpilih : null,
      blud_otomatis: caraBlud === 'otomatis',
      blud_dilepas: caraBlud === 'manual' ? bludDilepas : undefined,
    })
  }, [pratinjau, ikut, penerimaEfektif, caraBlud, kunciTerpilih, bludDilepas])

  const kelompokDicek = useMemo(
    () => (pratinjau ? kelompokkanPerluDicek(pratinjau.klasifikasi) : []),
    [pratinjau],
  )

  const unitGagal = useMemo(
    () => (hasilBatch ? unitGagalDariHasil(hasilBatch.hasil) : []),
    [hasilBatch],
  )

  const perluDicek = useMemo(
    () => (pratinjau ? pratinjau.klasifikasi.filter(k => k.status === 'perlu_dicek') : []),
    [pratinjau],
  )

  const daftarVersi = pratinjau?.blud.tersedia ?? []
  const terang = temaTerang()
  const c = {
    surface: terang ? '#FFFFFF' : '#042C53',
    border: terang ? 'rgba(139,92,246,.18)' : '#0C447C',
    text: terang ? '#1F2937' : '#E6F1FB',
    sub: terang ? '#6B7280' : '#85B7EB',
    head: terang ? '#5B21B6' : '#FAC775',
    input: terang ? '#FFFFFF' : 'rgba(2,15,28,.45)',
    warnBg: terang ? '#FEF3C7' : 'rgba(186,117,23,.14)',
    warnText: terang ? '#854F0B' : '#FAC775',
    box: terang ? 'rgba(139,92,246,.05)' : 'rgba(2,15,28,.28)',
  }

  function terapkan() {
    if (!draf || !pratinjau || transisiTerapkanRef.current || mintaKonfirmasi) return
    const perluTanya = (jumlahLampiranLama > 0 && draf.lampiran.length > 0)
      || (jumlahAnggaranLama > 0 && draf.anggaran.length > 0)
    if (!perluTanya) {
      transisiTerapkanRef.current = true
      terapkanKeForm(draf, 'ganti')
      return
    }
    setMintaKonfirmasi({
      draf, lamaLampiran: jumlahLampiranLama, lamaAnggaran: jumlahAnggaranLama,
    })
  }

  function terapkanDenganMode(mode: ModeTerapan) {
    if (transisiTerapkanRef.current) return
    const sumber = mintaKonfirmasi?.draf ?? draf
    if (!sumber || !pratinjau) return
    transisiTerapkanRef.current = true
    setMintaKonfirmasi(null)
    terapkanKeForm(sumber, mode)
  }

  function terapkanKeForm(sumber: DrafBuatOtomatis, modeTerapan: ModeTerapan) {
    if (!pratinjau) return
    const asal: AsalBuatOtomatis = {
      unit: pratinjau.unit,
      mode: caraBlud === 'otomatis' ? 'otomatis' : 'manual',
      blud: { mode: caraBlud, sumber: pratinjau.blud.sumber, versi: pratinjau.blud.versi },
      entitas: [...new Set(sumber.anggaran.map(a => a.uraian))]
        .map(s => s.slice(0, 180)).slice(0, 100),
      ikut_perlu_dicek: [...ikut].slice(0, 100),
      dilewati: sumber.dilewati.map(d => String(d.renaksi_id)).slice(0, 100),
      ...(pratinjau.sidik_sumber ? { sidik_sumber: pratinjau.sidik_sumber } : {}),
      ...(pratinjau.pratinjau_pada ? { pratinjau_pada: pratinjau.pratinjau_pada } : {}),
    }
    try { window.sessionStorage.removeItem(KUNCI_SESI(tahun, jenisPk)) } catch { /* abaikan */ }
    onTerapkan({
      ...sumber,
      unit: pratinjau.unit,
      header: pratinjau.header,
      mode: modeTerapan,
      asal_buat_otomatis: asal,
      sidik_sumber: pratinjau.sidik_sumber,
      pratinjau_pada: pratinjau.pratinjau_pada,
    })
  }

  function batalKonfirmasi() {
    transisiTerapkanRef.current = false
    setMintaKonfirmasi(null)
  }

  async function muatKesiapan() {
    if (memuatKesiapan) return
    setMemuatKesiapan(true)
    setGalatKesiapan(null)
    try {
      const d = await fetchJson<{ kesiapan: KesiapanBuatOtomatis }>(
        `/api/perjanjian-kinerja/buat-otomatis/kesiapan?tahun=${encodeURIComponent(tahun)}&jenis_pk=${encodeURIComponent(jenisPk)}`,
      )
      if (!d.ok) {
        setGalatKesiapan(d.message || 'Gagal memuat kesiapan unit.')
        return
      }
      const isi = (d as unknown as { kesiapan?: KesiapanBuatOtomatis }).kesiapan
      if (!isi) {
        setGalatKesiapan('Server tidak mengirim data kesiapan.')
        return
      }
      setKesiapan(isi)
      const dk = await fetchJson<{ kualitas?: HasilKualitasMaster & { tahun: number; dihitung_pada: string } }>(
        `/api/perjanjian-kinerja/buat-otomatis/kualitas-master?tahun=${encodeURIComponent(tahun)}`,
      ).catch(() => null)
      if (dk && dk.ok) {
        const k = (dk as unknown as { kualitas?: HasilKualitasMaster & { tahun: number; dihitung_pada: string } }).kualitas
        if (k) setKualitas(k)
      }
    } catch {
      setGalatKesiapan('Gagal memuat kesiapan unit.')
    } finally {
      setMemuatKesiapan(false)
    }
  }

  function bukaPratinjauUnit(namaUnit: string) {
    setMode('satu')
    handleUnitChange(namaUnit)
    void muat(namaUnit, 'baru')
  }

  function unduhCsv() {
    if (!hasilBatch) return
    try {
      const csv = bentukCsvRingkasanBatch({
        tahun, jenis_pk: jenisPk, hasil: hasilBatch.hasil,
        waktu_proses: new Intl.DateTimeFormat('id-ID', {
          timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short',
        }).format(new Date()) + ' WIB',
      })
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = namaBerkasCsv(tahun, jenisPk)
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch {
      onToast('err', 'Gagal membuat berkas CSV.')
    }
  }

  function draftBisaDibatalkan(): HasilUnitBatch[] {
    return (hasilBatch?.hasil ?? []).filter(h =>
      h.status === 'dibuat' && typeof h.dokumen_id === 'number'
      && !batalDilewati.includes(Number(h.dokumen_id)))
  }

  function bukaBatalDialog() {
    if (!hasilBatch) return
    if (draftBisaDibatalkan().length === 0) {
      onToast('err', 'Tidak ada DRAFT buatan aksi ini yang bisa dibatalkan.')
      return
    }
    setBatalDialog({ buka: true, jalan: false, galat: null, hasil: null })
  }

  async function konfirmasiBatalBatch() {
    if (!hasilBatch || !batalDialog || batalDialog.jalan) return
    const ids = draftBisaDibatalkan().map(h => h.dokumen_id as number)
    if (ids.length === 0) return
    setBatalDialog(prev => (prev ? { ...prev, jalan: true, galat: null } : prev))
    const d = await fetchJson<{
      dihapus: Array<{ id: number; unit: string; tahun: string }>;
      dilewati: Array<{ id: number; alasan: string }>
    }>('/api/perjanjian-kinerja/buat-otomatis/batal', {
      method: 'POST', body: JSON.stringify({ dokumen_ids: ids }),
    })
    if (!d.ok) {
      setBatalDialog(prev => (prev ? { ...prev, jalan: false, galat: d.message || 'Gagal membatalkan DRAFT hasil Buat otomatis.' } : prev))
      return
    }
    const r = d as unknown as {
      dihapus?: Array<{ id: number; unit: string; tahun: string }>;
      dilewati?: Array<{ id: number; alasan: string }>
    }
    const dihapus = r.dihapus ?? []
    const dilewati = r.dilewati ?? []
    const idDihapus = new Set(dihapus.map(x => Number(x.id)))
    setHasilBatch(prev => {
      if (!prev) return prev
      const sisa = prev.hasil.filter(h => !(h.status === 'dibuat' && h.dokumen_id != null && idDihapus.has(Number(h.dokumen_id))))
      return { hasil: sisa, ringkasan: ringkasBatch(sisa) }
    })
    setBatalDilewati(prev => [...new Set([...prev, ...dilewati.map(d => Number(d.id))])])
    setBatalDialog(prev => (prev ? { ...prev, jalan: false, galat: null, hasil: { dihapus, dilewati } } : prev))
    if (dihapus.length > 0) onToast('ok', `${dihapus.length} DRAFT hasil Buat otomatis dihapus.`)
  }

  async function muatBanding() {
    if (!unit || banding?.muat) return
    setBanding({ buka: true, muat: true, galat: null, data: null })
    const d = await fetchJson<{ banding?: HasilBandingTahunLalu & { tahun_lalu: number } }>(
      `/api/perjanjian-kinerja/buat-otomatis/banding-tahun-lalu?tahun=${encodeURIComponent(tahun)}&unit=${encodeURIComponent(unit)}&jenis_pk=${encodeURIComponent(jenisPk)}`,
    )
    if (!d.ok) {
      setBanding({ buka: true, muat: false, galat: d.message || 'Gagal memuat pembanding tahun lalu.', data: null })
      return
    }
    const b = (d as unknown as { banding?: HasilBandingTahunLalu & { tahun_lalu: number } }).banding
    if (!b) {
      setBanding({ buka: true, muat: false, galat: 'Server tidak mengirim data pembanding.', data: null })
      return
    }
    setBanding({ buka: true, muat: false, galat: null, data: b })
  }

  function tutup() {
    if (!membuatBatch) onClose()
  }

  return (
    <div
      role="dialog" aria-modal="true" aria-label="Buat otomatis Form PK" aria-busy={membuatBatch}
      onClick={e => { if (e.target === e.currentTarget) tutup() }}
      style={{
        position: 'fixed', inset: 0, zIndex: 9998, background: 'rgba(0,0,0,.55)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
      }}
    >
      <div style={{
        background: c.surface, border: `1px solid ${c.border}`, borderRadius: 14,
        width: '100%', maxWidth: 980, maxHeight: 'calc(100vh - 32px)',
        display: 'flex', flexDirection: 'column', boxShadow: '0 24px 80px rgba(0,0,0,.45)',
      }}>
        <div style={{
          padding: '14px 18px', borderBottom: `1px solid ${c.border}`,
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 15, color: c.text }}>
            <Sparkles size={17} />
            Buat otomatis Form PK
            <span style={{ fontSize: 11.5, fontWeight: 600, color: c.sub }}>
              tahun {tahun} · {jenisPk}
            </span>
          </div>
          <button onClick={tutup} disabled={membuatBatch} aria-label="Tutup"
            style={{
              background: 'none', border: 'none', color: c.sub, display: 'flex',
              cursor: membuatBatch ? 'not-allowed' : 'pointer', opacity: membuatBatch ? 0.4 : 1,
            }}>
            <X size={18} />
          </button>
        </div>

        <div style={{ padding: '12px 18px 14px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{
            display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap',
            padding: '7px 9px', borderRadius: 8, border: `1px solid ${c.border}`,
          }}>
            <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: '.04em', color: c.head }}>MODE</span>
            <button type="button" onClick={() => setMode('banyak')} aria-pressed={mode === 'banyak'}
              disabled={terkunci}
              style={{
                padding: '5px 9px', borderRadius: 6, cursor: terkunci ? 'not-allowed' : 'pointer', fontFamily: 'inherit', fontSize: 12,
                fontWeight: 700, border: `1px solid ${c.border}`,
                background: mode === 'banyak' ? 'rgba(139,92,246,.18)' : 'transparent', color: c.text,
              }}>
              Banyak unit (buat langsung)
            </button>
            <button type="button" onClick={() => setMode('satu')} aria-pressed={mode === 'satu'}
              disabled={terkunci}
              style={{
                padding: '5px 9px', borderRadius: 6, cursor: terkunci ? 'not-allowed' : 'pointer', fontFamily: 'inherit', fontSize: 12,
                fontWeight: 700, border: `1px solid ${c.border}`,
                background: mode === 'satu' ? 'rgba(139,92,246,.18)' : 'transparent', color: c.text,
              }}>
              Satu unit (pratinjau ke form)
            </button>
            <span style={{ fontSize: 11.5, color: c.sub }}>
              {mode === 'banyak'
                ? 'Pilih beberapa unit atau centang semua, lalu buat semua dokumen DRAFT sekaligus.'
                : 'Pratinjau satu unit lalu isi form untuk diperiksa sebelum Simpan.'}
            </span>
          </div>

          {mode === 'banyak' && (
            <>
              <div style={{
                padding: '10px 12px', borderRadius: 8, border: `1px solid ${c.border}`,
                background: c.box, fontSize: 12.5, color: c.text, lineHeight: 1.65,
              }}>
                <div style={{ fontWeight: 800, color: c.head, marginBottom: 4 }}>Buat PK otomatis untuk beberapa Pihak Pertama</div>
                <div>Dokumen dibuat sebagai <b>DRAFT</b> dengan tanggal dokumen <b>{tanggalDokumen || '(belum diisi di form)'}</b>.</div>
                <div style={{ color: c.sub }}>
                  Aturan sama dengan pratinjau satu unit: tiap outcome program terpisah, BLUD hanya ke entitas
                  bersumber BLUD, dan anggaran tetap satu baris per program. Baris &quot;Perlu dicek&quot; tidak ikut otomatis.
                  BLUD memakai versi DPA/Pergeseran yang berlaku untuk tahun ini.
                </div>
              </div>

              <div style={{ padding: '9px 11px', borderRadius: 8, border: `1px solid ${c.border}` }}>
                <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '.04em', color: c.head, marginBottom: 6 }}>
                  PILIH UNIT PIHAK PERTAMA — centang beberapa atau semua
                </div>
                <PemilihUnitPk
                  units={units}
                  terpilih={pilihanUnit}
                  disabled={terkunci}
                  onToggle={toggleUnitBatch}
                  onPilihSemua={nama => {
                    setPilihanUnit(new Set(nama))
                    setHasilBatch(null)
                    setGalatBatch(null)
                  }}
                  c={c}
                />
              </div>

              <div style={{ padding: '9px 11px', borderRadius: 8, border: `1px solid ${c.border}` }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <PrimaButton variant="ghost" size="sm"
                    iconLeft={memuatKesiapan ? <Loader2 size={13} /> : <RefreshCw size={13} />}
                    onClick={() => {
                      if (!kesiapanBuka) setKesiapanBuka(true)
                      void muatKesiapan()
                    }}
                    disabled={memuatKesiapan}>
                    {kesiapanBuka ? 'Muat ulang' : 'Kesiapan unit'}
                  </PrimaButton>
                  <span style={{ fontSize: 11.5, color: c.sub }}>
                    Pemberitahuan sebelum memilih unit — data bisa berubah sesudah panel dimuat.
                  </span>
                </div>
                {kesiapanBuka && (
                  <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12.5, color: c.text }}>
                    {galatKesiapan && (
                      <div style={{ color: c.warnText }}>{galatKesiapan}</div>
                    )}
                    {kesiapan && (
                      <>
                        <div style={{ fontSize: 11.5, color: c.sub }}>
                          Dihitung {kesiapan.dihitung_pada} · Master Program {kesiapan.master.program ? 'siap' : 'kosong'}
                          {' '}· Master Sasaran {kesiapan.master.sasaran ? 'siap' : 'kosong'}
                          {' '}· {kesiapan.unit.length} dari {kesiapan.total_unit} unit
                        </div>
                        {kualitas && (
                          <div style={{ fontSize: 12, color: c.sub }}>
                            Kualitas Master:{' '}
                            {kualitas.kosong
                              ? 'Master Program/Sasaran tahun ini belum diisi.'
                              : kualitas.total === 0
                                ? 'tidak ada temuan.'
                                : `${kualitas.total} temuan pada ${kualitas.temuan.length} kelompok — hanya peringatan.`}{' '}
                            {!kualitas.kosong && kualitas.total > 0 && (
                              <button type="button" onClick={() => setKualitasBuka(true)}
                                style={{
                                  background: 'none', border: 'none', padding: 0, cursor: 'pointer',
                                  fontFamily: 'inherit', fontSize: 12, fontWeight: 700, color: c.head, textDecoration: 'underline',
                                }}>
                                Lihat detail
                              </button>
                            )}
                          </div>
                        )}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 260, overflowY: 'auto' }}>
                          {kesiapan.unit.map(k => (
                            <div key={k.unit} style={{
                              padding: '6px 8px', borderRadius: 8, border: `1px solid ${c.border}`,
                              display: 'flex', flexDirection: 'column', gap: 3,
                            }}>
                              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                                <b>{k.unit}</b>
                                <span style={{ fontWeight: 800, fontSize: 11.5, color: k.status === 'siap' ? c.head : c.warnText }}>
                                  {LABEL_KESIAPAN[k.status]}
                                </span>
                                {k.dokumen_id != null && <span style={{ color: c.sub }}>· dokumen #{k.dokumen_id}</span>}
                              </div>
                              <div style={{ color: c.sub }}>
                                {k.cocok} cocok · {k.perlu_dicek} perlu dicek · {k.tanpa_pj} tanpa PJ · {k.bukan_wilayah} bukan wilayah
                                {k.alasan_utama.length > 0 && ` · ${k.alasan_utama.map(a => `${a.kode} (${a.jumlah})`).join(', ')}`}
                              </div>
                              <div style={{ color: c.sub }}>
                                {!k.pejabat_pertama_lengkap && 'Pihak Pertama belum lengkap · '}
                                {!k.pejabat_kedua_lengkap && 'Pihak Kedua belum lengkap · '}
                                {!k.master_cocok && 'ada entitas tidak cocok di Master · '}
                                {k.jumlah_lampiran} lampiran · {k.jumlah_dilewati} dilewati
                                {' '}· BLUD {k.blud.status}{k.blud.versi ? ` ${k.blud.versi}` : ''}
                                {k.blud.total > 0 ? ` (${fmtRp(k.blud.total)})` : ''}
                              </div>
                              <div>
                                <PrimaButton variant="ghost" size="sm" disabled={terkunci}
                                  onClick={() => bukaPratinjauUnit(k.unit)}>
                                  Buka pratinjau satu unit
                                </PrimaButton>
                              </div>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>

              {galatBatch && (
                <div style={{
                  display: 'flex', gap: 8, alignItems: 'flex-start', padding: '9px 11px', borderRadius: 8,
                  background: c.warnBg, color: c.warnText, fontSize: 12.5, lineHeight: 1.5,
                }}>
                  <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>{galatBatch}</div>
                </div>
              )}

              {progresBatch && (
                <div style={{ fontSize: 12.5, color: c.sub }} aria-live="polite">
                  Memproses {progresBatch.mulai}–{progresBatch.selesai} dari {progresBatch.total} unit…
                </div>
              )}

              {hasilBatch && (
                <Bagian judul={`Hasil (${hasilBatch.ringkasan.dibuat} dibuat, ${hasilBatch.ringkasan.sudah_ada} sudah ada, ${hasilBatch.ringkasan.dilewati} dilewati, ${hasilBatch.ringkasan.gagal} gagal)`} c={c}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <PrimaButton variant="ghost" size="sm" iconLeft={<Download size={13} />}
                      onClick={unduhCsv}>
                      Unduh ringkasan CSV
                    </PrimaButton>
                    {draftBisaDibatalkan().length > 0 && (
                      <PrimaButton variant="danger" size="sm" iconLeft={<Trash2 size={13} />}
                        onClick={bukaBatalDialog} disabled={membuatBatch}>
                        Batalkan DRAFT hasil aksi ini ({draftBisaDibatalkan().length})
                      </PrimaButton>
                    )}
                    {batchIds.length > 0 && (
                      <span style={{ fontSize: 11.5, color: c.sub }}>
                        {batchIds.length} panggilan server tercatat
                      </span>
                    )}
                  </div>
                  {unitGagal.length > 0 && (
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <PrimaButton variant="ghost" size="sm"
                        iconLeft={membuatBatch ? <Loader2 size={13} /> : <RefreshCw size={13} />}
                        onClick={() => void cobaLagiGagal()}
                        disabled={membuatBatch || !tanggalDokumen}>
                        Coba lagi yang gagal ({unitGagal.length})
                      </PrimaButton>
                      <span style={{ fontSize: 11.5, color: c.sub }}>
                        Hanya unit berstatus GAGAL yang dikirim ulang.
                      </span>
                    </div>
                  )}
                  {hasilBatch.hasil.map(h => (
                    <div key={h.unit} style={{
                      padding: '7px 9px', borderRadius: 8, border: `1px solid ${c.border}`,
                      fontSize: 12.5, color: c.text, lineHeight: 1.5,
                    }}>
                      <div>
                        <b>{h.unit}</b> —{' '}
                        <span style={{ fontWeight: 800, color: h.status === 'dibuat' ? c.head : h.status === 'gagal' ? c.warnText : c.sub }}>
                          {LABEL_STATUS_BATCH[h.status]}
                        </span>
                        {h.dokumen_id ? ` · #${h.dokumen_id}` : ''}
                      </div>
                      <div>{h.message}</div>
                      {(h.jumlah_lampiran != null || h.jumlah_anggaran != null) && (
                        <div style={{ color: c.sub }}>
                          {h.jumlah_lampiran ?? 0} lampiran · {h.jumlah_anggaran ?? 0} anggaran
                          {h.jumlah_dilewati != null ? ` · ${h.jumlah_dilewati} dilewati` : ''}
                        </div>
                      )}
                      {h.peringatan && h.peringatan.length > 0 && (
                        <div style={{ color: c.sub }}>{h.peringatan.join(' ')}</div>
                      )}
                    </div>
                  ))}
                </Bagian>
              )}
            </>
          )}

          {mode === 'satu' && (
            <>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 260px' }}>
              <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: '.04em', color: c.head }}>UNIT PIHAK PERTAMA</span>
              <select value={unit} onChange={e => handleUnitChange(e.target.value)} disabled={memuat}
                style={{ padding: '8px 10px', borderRadius: 6, border: `1px solid ${c.border}`, background: c.input, color: c.text, fontSize: 13 }}>
                <option value="">— Pilih unit aktif (dapat dipilih sebagai Pihak Pertama) —</option>
                {unitPilihan.map(u => <option key={u.id} value={u.nama_unit}>{u.nama_unit}</option>)}
              </select>
            </label>
            <PrimaButton variant="primary" iconLeft={memuat ? <Loader2 size={14} /> : <RefreshCw size={14} />}
              onClick={() => void muat(unit, 'baru')} disabled={memuat || !unit}>
              {memuat ? 'Memuat…' : 'Muat pratinjau'}
            </PrimaButton>
            <PrimaButton variant="ghost" onClick={() => void muatBanding()}
              disabled={!unit || memuat || !!banding?.muat}>
              {banding?.muat ? 'Memuat…' : 'Banding tahun lalu'}
            </PrimaButton>
          </div>

          {galat && (
            <div style={{
              display: 'flex', gap: 8, alignItems: 'flex-start', padding: '9px 11px', borderRadius: 8,
              background: c.warnBg, color: c.warnText, fontSize: 12.5, lineHeight: 1.5,
            }}>
              <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>{galat.message}</div>
            </div>
          )}

          {pratinjau && draf && (
            <>
              <div style={{ padding: '10px 12px', borderRadius: 8, border: `1px solid ${c.border}`, background: c.box, fontSize: 12.5, color: c.text, lineHeight: 1.65 }}>
                <div style={{ fontWeight: 800, color: c.head, marginBottom: 4 }}>Ringkasan unit &amp; pejabat</div>
                <div><b>Pihak Pertama:</b> {pratinjau.unit} — {pratinjau.header.nama_pertama || '(nama belum ada)'}
                  {pratinjau.header.jabatan_pertama ? `, ${pratinjau.header.jabatan_pertama}` : ''}
                  {pratinjau.header.nip_pertama ? ` · NIP ${pratinjau.header.nip_pertama}` : ''}</div>
                <div><b>Pihak Kedua:</b> {pratinjau.header.unit_kedua || '(unit atasan belum ada)'} — {pratinjau.header.nama_kedua || '(nama belum ada)'}
                  {pratinjau.header.jabatan_kedua ? `, ${pratinjau.header.jabatan_kedua}` : ''}
                  {pratinjau.header.nip_kedua ? ` · NIP ${pratinjau.header.nip_kedua}` : ''}</div>
                <div style={{ color: c.sub }}>
                  {pratinjau.klasifikasi.filter(k => k.status === 'cocok').length} baris cocok ·
                  {' '}{perluDicek.length} perlu dicek ·
                  {' '}{draf.lampiran.length} lampiran · {draf.anggaran.length} anggaran ·
                  {' '}{draf.dilewati.length} dilewati
                </div>
              </div>

              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 320px' }}>
                  <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: '.04em', color: c.head }}>VERSI BLUD</span>
                  <select value={versiKey} onChange={e => handleVersiChange(e.target.value)}
                    disabled={memuat || daftarVersi.length === 0}
                    style={{ padding: '8px 10px', borderRadius: 6, border: `1px solid ${c.border}`, background: c.input, color: c.text, fontSize: 12.5 }}>
                    {daftarVersi.length === 0 && <option value="">— Tidak ada versi DPA/Pergeseran —</option>}
                    {(['pergeseran', 'dpa'] as const).map(s => {
                      const xs = daftarVersi.filter(v => v.sumber === s)
                      if (!xs.length) return null
                      return (
                        <optgroup key={s} label={`${NAMA_SUMBER_BLUD[s]} ${tahun}`}>
                          {xs.map(v => <option key={kunciVersi(v)} value={kunciVersi(v)}>{labelVersiBlud(v)}</option>)}
                        </optgroup>
                      )
                    })}
                  </select>
                </label>
                <div style={{ fontSize: 12, color: c.sub, flex: '1 1 260px' }}>
                  <div><b>BLUD:</b> {pratinjau.blud.label}</div>
                  <div>Total BLUD versi ini: <b style={{ color: c.text }}>{fmtRp(pratinjau.blud.total)}</b></div>
                </div>
              </div>

              <div style={{
                display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap',
                padding: '7px 9px', borderRadius: 8, border: `1px solid ${c.border}`,
              }}>
                <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: '.04em', color: c.head }}>CARA ISI BLUD</span>
                <button type="button" onClick={() => setCaraBlud('otomatis')}
                  aria-pressed={caraBlud === 'otomatis'}
                  style={{
                    padding: '5px 9px', borderRadius: 6, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12,
                    fontWeight: 700, border: `1px solid ${c.border}`,
                    background: caraBlud === 'otomatis' ? 'rgba(139,92,246,.18)' : 'transparent',
                    color: c.text,
                  }}>
                  Otomatis (checklist)
                </button>
                <button type="button" onClick={() => setCaraBlud('manual')}
                  aria-pressed={caraBlud === 'manual'}
                  style={{
                    padding: '5px 9px', borderRadius: 6, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12,
                    fontWeight: 700, border: `1px solid ${c.border}`,
                    background: caraBlud === 'manual' ? 'rgba(139,92,246,.18)' : 'transparent',
                    color: c.text,
                  }}>
                  Manual (pilih penerima)
                </button>
                <span style={{ fontSize: 11.5, color: c.sub }}>
                  {caraBlud === 'otomatis'
                    ? 'BLUD dideteksi dari unit/atasan di Master Unit dan entitas Renaksi bersumber BLUD.'
                    : 'Versi manual: pilih Tanpa BLUD, Dengan BLUD, atau satu entitas penerima.'}
                </span>
              </div>

              {caraBlud === 'otomatis' && (
                <div style={{ padding: '9px 11px', borderRadius: 8, border: `1px solid ${c.border}` }}>
                  <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '.04em', color: c.head, marginBottom: 6 }}>
                    PILIH ENTITAS — centang semua atau sebagian
                  </div>
                  {entitasKandidat.length === 0 ? (
                    <div style={{ fontSize: 12.5, color: c.sub }}>
                      Belum ada entitas yang bisa dibuat dari Renaksi + Master Sasaran untuk unit ini.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, color: c.text }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                        <input type="checkbox" checked={semuaTerpilih}
                          onChange={e => pilihSemuaEntitas(e.target.checked)} />
                        Pilih semua ({entitasKandidat.length} entitas) · {kunciTerpilih.size} dipilih
                      </label>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginLeft: 20 }}>
                        {entitasKandidat.map(e => (
                          <label key={e.key} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <input type="checkbox" checked={kunciTerpilih.has(e.key)}
                              onChange={() => toggleEntitas(e.key)} />
                            {e.nama}
                            {e.sumberBlud && <span style={{ color: c.sub, fontSize: 11.5 }}>sumber BLUD</span>}
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                  {deteksiBludAuto && (
                    <div style={{ marginTop: 7, paddingTop: 7, borderTop: `1px solid ${c.border}`, fontSize: 12.5, color: c.text, lineHeight: 1.55 }}>
                      <b style={{ color: c.head }}>BLUD otomatis:</b>{' '}
                      {deteksiBludAuto.mode === 'penerima' ? (
                        <span>menempel ke entitas bersumber BLUD yang dicentang.</span>
                      ) : deteksiBludAuto.mode === 'dengan_blud' ? (
                        <span>
                          Dengan BLUD — porsi {fmtRp(pratinjau.blud.total)} masuk otomatis bila tepat satu entitas dicentang.
                          {kunciTerpilih.size > 1 ? ' Bila lebih dari satu, centang satu entitas atau pakai cara Manual.' : ''}
                        </span>
                      ) : deteksiBludAuto.sumber_blud_tidak_terpakai ? (
                        <span>entitas bersumber BLUD tidak dicentang atau tidak bisa dibuat — porsi BLUD tidak dipindahkan ke entitas lain.</span>
                      ) : (
                        <span>tidak ada BLUD — {pratinjau.blud.label}.</span>
                      )}
                      {deteksiBludAuto.mode === 'penerima' && deteksiBludAuto.porsi.map(e => (
                        <div key={e.key} style={{ marginLeft: 12, color: c.sub }}>
                          <b style={{ color: c.text }}>{e.nama}</b>{' · '}
                          {e.nominal_blud > 0 ? fmtRp(e.nominal_blud) : 'porsi BLUD belum tersedia'}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {caraBlud === 'manual' && (entitasLevel.length > 0 || entitasBlud.length > 0) && (
                <div style={{ padding: '9px 11px', borderRadius: 8, border: `1px solid ${c.border}` }}>
                  <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '.04em', color: c.head, marginBottom: 6 }}>
                    PENERIMA PORSI BLUD (satu entitas level unit)
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, color: c.text }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <input type="radio" name="penerima-blud" checked={penerimaEfektif === ''} onChange={() => setPenerima('')} />
                      Tanpa BLUD
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <input type="radio" name="penerima-blud" checked={penerimaEfektif === PENERIMA_BLUD_DENGAN}
                        onChange={() => setPenerima(PENERIMA_BLUD_DENGAN)} />
                      Dengan BLUD
                    </label>
                    {penerimaEfektif === PENERIMA_BLUD_DENGAN && (
                      <div style={{ marginLeft: 20, fontSize: 12, color: c.sub, lineHeight: 1.55 }}>
                        {entitasBlud.length === 0 ? (
                          <span>Tidak ada entitas Renaksi bersumber dana BLUD yang bisa masuk di level unit ini.</span>
                        ) : (
                          <>
                            <div>Centang entitas yang porsi BLUD-nya dimasukkan — yang dilepas tidak dipindahkan ke entitas lain.</div>
                            {entitasBlud.map(e => (
                              <label key={e.key} style={{ display: 'flex', alignItems: 'flex-start', gap: 6, color: c.text }}>
                                <input type="checkbox" checked={!bludDilepas.has(e.key)}
                                  onChange={() => toggleBludDilepas(e.key)} style={{ marginTop: 3 }} />
                                <span>
                                  <span style={{ color: c.head }}>
                                    {e.level === 'program' ? 'Program' : e.level === 'kegiatan' ? 'Kegiatan' : 'Sub Kegiatan'}:
                                  </span>{' '}
                                  <b>{e.nama}</b>{' · '}
                                  {e.nominal_blud > 0 ? fmtRp(e.nominal_blud) : 'porsi BLUD belum tersedia'}
                                  {bludDilepas.has(e.key) && <span style={{ color: c.warnText }}> (dilepas — tidak dimasukkan)</span>}
                                </span>
                              </label>
                            ))}
                          </>
                        )}
                      </div>
                    )}
                    {entitasLevel.map(e => (
                      <label key={e.key} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <input type="radio" name="penerima-blud" checked={penerimaEfektif === e.key}
                          onChange={() => setPenerima(e.key)} />
                        {e.nama}
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {draf.lampiran.length > 0 && (
                <Bagian judul={`Lampiran (${draf.lampiran.length})`} c={c}>
                  {draf.lampiran.map((l, i) => (
                    <div key={i} style={{ display: 'flex', gap: 8, fontSize: 12.5, color: c.text, lineHeight: 1.5 }}>
                      <span style={{ color: c.sub, minWidth: 22, textAlign: 'right' }}>{i + 1}.</span>
                      <div>
                        <b>{l.uraian}</b>
                        {l.indikator && <span style={{ color: c.sub }}> — {l.indikator}</span>}
                        {(l.target || l.satuan) && (
                          <span style={{ color: c.sub }}> · Target {l.target ?? '—'} {l.satuan ?? ''}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </Bagian>
              )}

              {draf.anggaran.length > 0 && (
                <Bagian judul={`Anggaran (${draf.anggaran.length})`} c={c}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, color: c.text }}>
                    <thead>
                      <tr style={{ color: c.sub, textAlign: 'left' }}>
                        <th style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}` }}>Uraian</th>
                        <th style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}` }}>Sumber</th>
                        <th style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}` }}>Asal angka</th>
                        <th style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}`, textAlign: 'right' }}>Nominal</th>
                      </tr>
                    </thead>
                    <tbody>
                      {draf.anggaran.map((a, i) => (
                        <tr key={i}>
                          <td style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}` }}>{a.uraian}</td>
                          <td style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}` }}>{a.keterangan_sumber || '(tanpa label)'}</td>
                          <td style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}`, color: c.sub }}>
                            {a.asal ?? 'Renaksi'}{' '}
                            {((a.rincian?.length ?? 0) > 0 || a.blud_rincian) && (
                              <button type="button" onClick={() => setRincianIdx(i)}
                                style={{
                                  background: 'none', border: 'none', padding: 0, cursor: 'pointer',
                                  fontFamily: 'inherit', fontSize: 11.5, fontWeight: 700, color: c.head,
                                  textDecoration: 'underline',
                                }}>
                                Lihat rincian
                              </button>
                            )}
                          </td>
                          <td style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}`, textAlign: 'right', fontFamily: 'JetBrains Mono, ui-monospace, monospace' }}>{fmtRp(a.nominal)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Bagian>
              )}

              {draf.dilewati.length > 0 && (
                <Bagian judul={`Dilewati (${draf.dilewati.length})`} c={c}>
                  {draf.dilewati.map((d, i) => (
                    <div key={i} style={{ fontSize: 12, color: c.sub, lineHeight: 1.5 }}>
                      <b style={{ color: c.text }}>Renaksi #{d.renaksi_id}</b> — {d.alasan}
                    </div>
                  ))}
                </Bagian>
              )}

              {pratinjau.bentrok && pratinjau.bentrok.bentrok.length > 0 && (
                <Bagian judul={`Bentrok dengan PK lain (${pratinjau.bentrok.total}) — peringatan saja`} c={c}>
                  <div style={{ fontSize: 12, color: c.sub }}>
                    Peringatan saja — tidak memblokir Terapkan atau Simpan.
                  </div>
                  {pratinjau.bentrok.bentrok.map((b, i) => (
                    <div key={i} style={{ fontSize: 12.5, color: c.text, lineHeight: 1.5 }}>
                      <b>{b.jenis === 'pasti' ? 'PASTI' : b.jenis === 'kemungkinan' ? 'KEMUNGKINAN' : 'INFO BLUD'}</b>
                      {' '}· {b.unit} (dok #{b.dokumen_id}, {b.status}) — {b.entitas} · {b.dasar}
                    </div>
                  ))}
                  {pratinjau.bentrok.sisa > 0 && (
                    <div style={{ fontSize: 11.5, color: c.sub }}>+{pratinjau.bentrok.sisa} lainnya</div>
                  )}
                </Bagian>
              )}

              {perluDicek.length > 0 && (
                <Bagian judul={`Perlu dicek (${perluDicek.length}) — bawaan tidak dicentang`} c={c}>
                  {kelompokDicek.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: c.sub }}>
                      {kelompokDicek.map(g => (
                        <div key={g.kode}>
                          <b style={{ color: c.text }}>{LABEL_KODE_DICEK[g.kode] ?? g.kode}</b>
                          {' '}({g.jumlah} baris) ·{' '}
                          {g.kode === 'entitas_hilang' ? (
                            <>
                              lengkapi di{' '}
                              <a href={`/perjanjian-kinerja/program?tahun=${encodeURIComponent(tahun)}`} target="_blank" rel="noopener noreferrer"
                                style={{ color: c.head, fontWeight: 700 }}>
                                Master Program
                              </a>
                              {' '}atau{' '}
                              <a href={`/perjanjian-kinerja/sasaran?tahun=${encodeURIComponent(tahun)}`} target="_blank" rel="noopener noreferrer"
                                style={{ color: c.head, fontWeight: 700 }}>
                                Master Sasaran
                              </a>
                            </>
                          ) : (
                            <>
                              perbaiki di{' '}
                              <a href={`/rencana-aksi?tahun=${encodeURIComponent(tahun)}`} target="_blank" rel="noopener noreferrer"
                                style={{ color: c.head, fontWeight: 700 }}>
                                Renaksi tahun {tahun}
                              </a>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {perluDicek.map(k => {
                    const hilang = k.alasan.some(a => a.kode === 'entitas_hilang')
                    return (
                      <label key={k.renaksi_id}
                        style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12.5, color: c.text, lineHeight: 1.5 }}>
                        <input type="checkbox" checked={ikut.has(k.renaksi_id)} disabled={hilang}
                          onChange={() => toggleIkut(k.renaksi_id)} style={{ marginTop: 2 }} />
                        <span>
                          <b>Renaksi #{k.renaksi_id}</b> — {k.nama}
                          {k.unit_pj ? ` · unit PJ ${k.unit_pj}` : ''}
                          {hilang && <span style={{ color: c.sub }}> (entitas hilang — selalu dilewati)</span>}
                          <span style={{ display: 'block', color: c.sub }}>
                            {k.alasan.map(a => a.pesan).join(' ')}
                          </span>
                        </span>
                      </label>
                    )
                  })}
                </Bagian>
              )}

              {draf.peringatan.length > 0 && (
                <Bagian judul={`Peringatan (${draf.peringatan.length})`} c={c}>
                  {draf.peringatan.map((p, i) => (
                    <div key={i} style={{
                      display: 'flex', gap: 8, alignItems: 'flex-start', padding: '8px 10px', borderRadius: 8,
                      background: c.warnBg, color: c.warnText, fontSize: 12.5, lineHeight: 1.5,
                    }}>
                      <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                      <div>{p}</div>
                    </div>
                  ))}
                </Bagian>
              )}
            </>
          )}
            </>
          )}
        </div>

        <div style={{
          padding: '12px 18px', borderTop: `1px solid ${c.border}`,
          display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap',
        }}>
          <PrimaButton variant="ghost" onClick={tutup} disabled={membuatBatch}>
            {mode === 'banyak' && hasilBatch ? 'Tutup' : 'Batal'}
          </PrimaButton>
          {mode === 'satu' ? (
            <PrimaButton variant="purple" iconLeft={<Sparkles size={14} />}
              onClick={terapkan}
              disabled={!draf || !pratinjau || memuat || mintaKonfirmasi !== null || (caraBlud === 'otomatis' && kunciTerpilih.size === 0)}>
              Terapkan ke form
            </PrimaButton>
          ) : (
            <PrimaButton variant="primary" iconLeft={membuatBatch ? <Loader2 size={14} /> : <Sparkles size={14} />}
              onClick={() => void buatBatch()}
              disabled={terkunci || pilihanUnit.size === 0 || !tanggalDokumen}>
              {membuatBatch ? 'Membuat…' : hasilBatch ? 'Selesai' : `Buat otomatis (${pilihanUnit.size} unit)`}
            </PrimaButton>
          )}
        </div>
      </div>

      {kualitasBuka && kualitas && (
        <div onClick={() => setKualitasBuka(false)}
          style={{
            position: 'fixed', inset: 0, zIndex: 10001, background: 'rgba(0,0,0,.55)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
          }}>
          <div role="dialog" aria-modal="true" aria-label="Kualitas Master"
            onClick={e => e.stopPropagation()}
            style={{
              background: c.surface, border: `1px solid ${c.border}`, borderRadius: 14,
              padding: 18, width: 'min(680px, 94vw)', maxHeight: 'calc(100vh - 32px)', overflowY: 'auto',
              color: c.text, fontSize: 12.5, lineHeight: 1.55,
            }}>
            <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 4 }}>Kualitas Master tahun {kualitas.tahun}</div>
            <div style={{ color: c.sub, marginBottom: 10 }}>Dihitung {kualitas.dihitung_pada}. Hanya peringatan; tidak mengubah Master.</div>
            {kualitas.temuan.map(t => (
              <div key={t.kode} style={{ marginBottom: 10 }}>
                <div style={{ fontWeight: 800 }}>{t.judul} — {t.jumlah} baris</div>
                <div style={{ color: c.sub }}>{t.pesan}</div>
                <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
                  {t.contoh.map((x, i) => <li key={i}>{x}</li>)}
                </ul>
                {t.dibatasi && <div style={{ color: c.sub }}>…dan {t.jumlah - t.contoh.length} lainnya</div>}
              </div>
            ))}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
              <PrimaButton variant="ghost" onClick={() => setKualitasBuka(false)}>Tutup</PrimaButton>
            </div>
          </div>
        </div>
      )}

      {banding?.buka && (
        <div onClick={() => setBanding(null)}
          style={{
            position: 'fixed', inset: 0, zIndex: 10001, background: 'rgba(0,0,0,.55)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
          }}>
          <div role="dialog" aria-modal="true" aria-label="Banding tahun lalu"
            onClick={e => e.stopPropagation()}
            style={{
              background: c.surface, border: `1px solid ${c.border}`, borderRadius: 14,
              padding: 18, width: 'min(720px, 94vw)', maxHeight: 'calc(100vh - 32px)', overflowY: 'auto',
              color: c.text, fontSize: 12.5, lineHeight: 1.55,
            }}>
            <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 4 }}>Banding dengan PK tahun lalu</div>
            {banding.muat ? (
              <div style={{ color: c.sub }}>Memuat pembanding…</div>
            ) : banding.galat ? (
              <div style={{ color: c.warnText }}>{banding.galat}</div>
            ) : banding.data && !banding.data.dokumen ? (
              <div style={{ color: c.sub }}>
                Belum ada dokumen PK tahun {banding.data.tahun_lalu} untuk unit ini — tidak ada pembanding.
              </div>
            ) : banding.data && banding.data.dokumen ? (
              <>
                <div style={{ color: c.sub, marginBottom: 8 }}>
                  Pembanding: dokumen #{banding.data.dokumen.id} ({banding.data.dokumen.status}, {banding.data.dokumen.tanggal_dokumen}).
                  {' '}Hanya baca — tidak mengubah draf.
                </div>
                <div style={{ marginBottom: 8 }}>
                  <b>{banding.data.ringkasan.baru}</b> baru · <b>{banding.data.ringkasan.hilang}</b> hilang ·{' '}
                  <b>{banding.data.ringkasan.berubah}</b> berubah · <b>{banding.data.ringkasan.sama}</b> sama
                </div>
                {banding.data.pilihan.length > 1 && (
                  <div style={{ fontSize: 11.5, color: c.sub, marginBottom: 8 }}>
                    Dokumen pembanding dipilih otomatis: utamakan FINAL, lalu tanggal terbaru.
                  </div>
                )}
                {banding.data.baris.map((b, i) => (
                  <div key={i} style={{ display: 'flex', gap: 8, padding: '3px 0', borderBottom: `1px solid ${c.border}` }}>
                    <span style={{ fontWeight: 800, minWidth: 70, color: b.status === 'sama' ? c.sub : b.status === 'baru' ? c.head : c.warnText }}>
                      {b.status.toUpperCase()}
                    </span>
                    <div>
                      <span style={{ color: c.sub }}>{b.jenis === 'lampiran' ? 'Lampiran' : 'Anggaran'}:</span>{' '}
                      <b>{b.uraian}</b>
                      {b.detail && <div style={{ color: c.warnText }}>{b.detail}</div>}
                      {b.catatan && <div style={{ color: c.sub }}>{b.catatan}</div>}
                    </div>
                  </div>
                ))}
              </>
            ) : null}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
              <PrimaButton variant="ghost" onClick={() => setBanding(null)}>Tutup</PrimaButton>
            </div>
          </div>
        </div>
      )}

      {batalDialog?.buka && hasilBatch && (() => {
        const draft = draftBisaDibatalkan()
        return (
          <div onClick={() => { if (!batalDialog.jalan) setBatalDialog(null) }}
            style={{
              position: 'fixed', inset: 0, zIndex: 10002, background: 'rgba(0,0,0,.55)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
            }}>
            <div role="alertdialog" aria-modal="true" aria-label="Batalkan DRAFT hasil Buat otomatis"
              onClick={e => e.stopPropagation()}
              style={{
                background: c.surface, border: `1px solid ${c.border}`, borderRadius: 14,
                padding: 20, width: 'min(480px, 94vw)', color: c.text, fontSize: 13, lineHeight: 1.55,
              }}>
              <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 6 }}>Batalkan DRAFT hasil Buat otomatis?</div>
              {batalDialog.hasil ? (
                <>
                  <div>Dihapus: {batalDialog.hasil.dihapus.length} DRAFT</div>
                  {batalDialog.hasil.dilewati.length > 0 && (
                    <div style={{ color: c.warnText, marginTop: 6 }}>
                      Dilewati: {batalDialog.hasil.dilewati.length} dokumen
                      <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
                        {batalDialog.hasil.dilewati.map(d => <li key={d.id}>#{d.id} — {d.alasan}</li>)}
                      </ul>
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
                    <PrimaButton variant="ghost" onClick={() => setBatalDialog(null)}>Tutup</PrimaButton>
                  </div>
                </>
              ) : (
                <>
                  <div style={{ color: c.sub, marginBottom: 8 }}>
                    {draft.length} dokumen DRAFT berikut akan dihapus permanen (FINAL, dokumen manual, dan milik orang lain dilewati):
                  </div>
                  <ul style={{ margin: '0 0 10px 18px', padding: 0, maxHeight: 180, overflowY: 'auto' }}>
                    {draft.map(h => <li key={h.dokumen_id}>{h.unit} (#{h.dokumen_id})</li>)}
                  </ul>
                  {batalDialog.galat && <div style={{ color: c.warnText, marginBottom: 8 }}>{batalDialog.galat}</div>}
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
                    <PrimaButton variant="ghost" disabled={batalDialog.jalan} onClick={() => setBatalDialog(null)}>Batal</PrimaButton>
                    <PrimaButton variant="danger" disabled={batalDialog.jalan} onClick={() => void konfirmasiBatalBatch()}>
                      {batalDialog.jalan ? 'Menghapus…' : `Hapus ${draft.length} DRAFT`}
                    </PrimaButton>
                  </div>
                </>
              )}
            </div>
          </div>
        )
      })()}

      {rincianIdx !== null && draf && draf.anggaran[rincianIdx] && (() => {
        const a = draf.anggaran[rincianIdx]
        const dihitung = (a.rincian ?? []).filter(r => r.dihitung)
        const dilepas = (a.rincian ?? []).filter(r => !r.dihitung)
        const totalNon = dihitung.reduce((s, r) => s + r.pagu, 0)
        const totalBlud = a.blud_rincian?.porsi ?? 0
        return (
          <div onClick={() => setRincianIdx(null)}
            style={{
              position: 'fixed', inset: 0, zIndex: 10001, background: 'rgba(0,0,0,.55)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
            }}>
            <div role="dialog" aria-modal="true" aria-label={`Rincian anggaran ${a.uraian}`}
              onClick={e => e.stopPropagation()}
              style={{
                background: c.surface, border: `1px solid ${c.border}`, borderRadius: 14,
                padding: 18, width: 'min(680px, 94vw)', maxHeight: 'calc(100vh - 32px)', overflowY: 'auto',
                boxShadow: '0 24px 60px rgba(0,0,0,.45)', color: c.text,
              }}>
              <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 4 }}>Rincian anggaran</div>
              <div style={{ fontSize: 12.5, color: c.sub, marginBottom: 10 }}>
                {a.uraian} · {a.keterangan_sumber || '(tanpa label)'} · total {fmtRp(a.nominal)}
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, color: c.text }}>
                <thead>
                  <tr style={{ color: c.sub, textAlign: 'left' }}>
                    <th style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}` }}>Status</th>
                    <th style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}` }}>Sub-kegiatan / sumber</th>
                    <th style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}` }}>Sumber dana</th>
                    <th style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}`, textAlign: 'right' }}>Pagu</th>
                  </tr>
                </thead>
                <tbody>
                  {dihitung.map((r, i) => (
                    <tr key={`d${i}`}>
                      <td style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}`, color: c.head, fontWeight: 700 }}>Dihitung</td>
                      <td style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}` }}>
                        {r.uraian}{r.renaksi_id != null ? ` (Renaksi #${r.renaksi_id})` : ''}
                      </td>
                      <td style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}` }}>{r.sumber}</td>
                      <td style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}`, textAlign: 'right', fontFamily: 'JetBrains Mono, ui-monospace, monospace' }}>{fmtRp(r.pagu)}</td>
                    </tr>
                  ))}
                  {a.blud_rincian && (
                    <tr>
                      <td style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}`, color: c.head, fontWeight: 700 }}>Dihitung</td>
                      <td style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}` }}>BLUD — {a.blud_rincian.dasar} ({a.blud_rincian.sumber} {a.blud_rincian.versi})</td>
                      <td style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}` }}>BLUD</td>
                      <td style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}`, textAlign: 'right', fontFamily: 'JetBrains Mono, ui-monospace, monospace' }}>{fmtRp(a.blud_rincian.porsi)}</td>
                    </tr>
                  )}
                  {dilepas.map((r, i) => (
                    <tr key={`t${i}`}>
                      <td style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}`, color: c.warnText, fontWeight: 700 }}>Tidak dihitung</td>
                      <td style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}` }}>
                        {r.uraian}{r.renaksi_id != null ? ` (Renaksi #${r.renaksi_id})` : ''}
                        {r.alasan ? <span style={{ color: c.sub }}> — {r.alasan}</span> : null}
                      </td>
                      <td style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}` }}>{r.sumber}</td>
                      <td style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}`, textAlign: 'right', fontFamily: 'JetBrains Mono, ui-monospace, monospace' }}>{fmtRp(r.pagu)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div style={{ marginTop: 10, fontSize: 12.5, color: c.sub, lineHeight: 1.6 }}>
                Terpakai: {fmtRp(totalNon)} non-BLUD + {fmtRp(totalBlud)} BLUD = <b style={{ color: c.text }}>{fmtRp(totalNon + totalBlud)}</b>
                {' '}· nominal baris: <b style={{ color: c.text }}>{fmtRp(a.nominal)}</b>
                {totalNon + totalBlud === a.nominal
                  ? ' (cocok)'
                  : ` (selisih ${fmtRp(a.nominal - (totalNon + totalBlud))})`}
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
                <PrimaButton variant="ghost" onClick={() => setRincianIdx(null)}>Tutup</PrimaButton>
              </div>
            </div>
          </div>
        )
      })()}

      {mintaKonfirmasi && (
        <div onClick={batalKonfirmasi}
          style={{
            position: 'fixed', inset: 0, zIndex: 10001, background: 'rgba(0,0,0,.55)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
          }}>
          <div role="alertdialog" aria-modal="true" aria-label="Terapkan hasil buat otomatis"
            onClick={e => e.stopPropagation()}
            onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); batalKonfirmasi() } }}
            style={{
              background: c.surface, border: `1px solid ${c.border}`, borderRadius: 14,
              padding: 22, width: 'min(460px, 94vw)', boxShadow: '0 24px 60px rgba(0,0,0,.45)',
              color: c.text,
            }}>
            <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 8 }}>Terapkan hasil ke form?</div>
            <div style={{ fontSize: 13.5, lineHeight: 1.55, color: c.sub, whiteSpace: 'pre-line', marginBottom: 16 }}>
              {`Form sudah berisi ${mintaKonfirmasi.lamaLampiran} baris lampiran dan ${mintaKonfirmasi.lamaAnggaran} baris anggaran.\n`
                + `Hasil buat otomatis membawa ${mintaKonfirmasi.draf.lampiran.length} lampiran dan ${mintaKonfirmasi.draf.anggaran.length} anggaran.\n\n`
                + 'Tambahkan yang belum ada: baris lama dipertahankan, baris baru yang belum ada ditambahkan, baris sama dilewati.\n'
                + 'Ganti semua: baris lama di bagian yang berisi diganti hasil buat otomatis.'}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
              <PrimaButton variant="ghost" onClick={batalKonfirmasi}>Batal</PrimaButton>
              <PrimaButton variant="danger" onClick={() => terapkanDenganMode('ganti')}>Ganti semua</PrimaButton>
              <PrimaButton variant="purple" autoFocus onClick={() => terapkanDenganMode('tambah')}>
                Tambahkan yang belum ada
              </PrimaButton>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Bagian({
  judul, c, children,
}: {
  judul: string
  c: { text: string; sub: string; head: string; border: string }
  children: React.ReactNode
}) {
  return (
    <section style={{ padding: '9px 11px', borderRadius: 8, border: `1px solid ${c.border}`, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: '.03em', color: c.head }}>{judul}</div>
      {children}
    </section>
  )
}
