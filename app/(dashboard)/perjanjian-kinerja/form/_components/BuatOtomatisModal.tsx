'use client'
// Modal "Buat otomatis Form PK": pilih unit Pihak Pertama, muat pratinjau BACA-SAJA dari
// Renaksi + Master PJ, periksa lampiran/anggaran/dilewati/perlu dicek, lalu isi form.
// Tidak ada penulisan DB di sini — menerapkan hanya mengubah state form (L78).

import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Loader2, RefreshCw, Sparkles, X } from 'lucide-react'
import PrimaButton from '@/components/ui/PrimaButton'
import { temaTerang } from '@/components/renaksi/SelarasRenaksi'
import { fetchJson } from '@/lib/shared/api'
import { fmtRp } from '../../_utils/pk-format'
import type { PkJenis, PkUnitKerja } from '../../_utils/pk-types'
import {
  PENERIMA_BLUD_DENGAN, deteksiBludOtomatis, porsiBludEntitas, susunDrafPk,
  type DrafBuatOtomatis, type HasilUnitBatch, type PratinjauBuatOtomatis, type RingkasanBatch,
  type StatusUnitBatch,
} from '@/lib/pk/buat-otomatis'
import type { ModeTerapan } from '@/lib/pk/gabung-draf'
import type { KesiapanBuatOtomatis, StatusKesiapanUnit } from '@/lib/pk/kesiapan'
import {
  NAMA_SUMBER_BLUD, labelVersiBlud, type SumberBlud, type VersiBlud,
} from '@/lib/pk/nominal-blud'

export interface DrafTerapan extends DrafBuatOtomatis {
  unit: string
  header: PratinjauBuatOtomatis['header']
  mode: ModeTerapan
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
  const [mode, setMode] = useState<'banyak' | 'satu'>('banyak')
  const [pilihanUnit, setPilihanUnit] = useState<Set<string>>(() => new Set())
  const [membuatBatch, setMembuatBatch] = useState(false)
  const [galatBatch, setGalatBatch] = useState<string | null>(null)
  const [hasilBatch, setHasilBatch] = useState<{ hasil: HasilUnitBatch[]; ringkasan: RingkasanBatch } | null>(null)
  const [unit, setUnit] = useState('')
  const [pratinjau, setPratinjau] = useState<PratinjauBuatOtomatis | null>(null)
  const [galat, setGalat] = useState<{ code?: string; message: string } | null>(null)
  const [memuat, setMemuat] = useState(false)
  const [ikut, setIkut] = useState<Set<number>>(() => new Set())
  const [penerima, setPenerima] = useState('')
  const [caraBlud, setCaraBlud] = useState<'otomatis' | 'manual'>('otomatis')
  /** null = semua entitas dicentang; Set = pilihan sebagian (checklist). */
  const [pilihSebagian, setPilihSebagian] = useState<Set<string> | null>(null)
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
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !membuatBatch && !mintaKonfirmasi) onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [membuatBatch, mintaKonfirmasi, onClose])

  const kunciVersi = (v: Pick<VersiBlud, 'sumber' | 'versi'>) => `${v.sumber}|${v.versi}`

  const semuaUnitTerpilih = unitPilihan.length > 0 && unitPilihan.every(u => pilihanUnit.has(u.nama_unit))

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

  function pilihSemuaUnit(centang: boolean) {
    setPilihanUnit(centang ? new Set(unitPilihan.map(u => u.nama_unit)) : new Set())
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
    batchJalanRef.current = true
    setMembuatBatch(true)
    setGalatBatch(null)
    setHasilBatch(null)
    try {
      const d = await fetchJson<{ hasil: HasilUnitBatch[]; ringkasan: RingkasanBatch }>(
        '/api/perjanjian-kinerja/buat-otomatis',
        {
          method: 'POST',
          body: JSON.stringify({ tahun, tanggal_dokumen: tanggalDokumen, jenis_pk: jenisPk, units: unitsDipilih }),
        },
      )
      if (!d.ok) {
        const pesan = d.message || 'Gagal membuat PK otomatis.'
        setGalatBatch(pesan)
        onToast('err', pesan)
        return
      }
      const r = d as unknown as { hasil?: HasilUnitBatch[]; ringkasan?: RingkasanBatch }
      if (!Array.isArray(r.hasil) || !r.ringkasan) {
        const pesan = 'Server tidak mengirim hasil pembuatan.'
        setGalatBatch(pesan)
        onToast('err', pesan)
        return
      }
      setHasilBatch({ hasil: r.hasil, ringkasan: r.ringkasan })
      if (r.ringkasan.dibuat > 0) {
        onToast('ok', `${r.ringkasan.dibuat} dokumen PK DRAFT dibuat. Buka menu Riwayat untuk melihat atau menyunting.`)
      } else {
        onToast('err', 'Tidak ada dokumen baru yang dibuat. Lihat hasil per unit.')
      }
    } finally {
      batchJalanRef.current = false
      setMembuatBatch(false)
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
    setVersiKey('')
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
    })
  }, [pratinjau, ikut, penerimaEfektif, caraBlud, kunciTerpilih])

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
      onTerapkan({ ...draf, unit: pratinjau.unit, header: pratinjau.header, mode: 'ganti' })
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
    onTerapkan({ ...sumber, unit: pratinjau.unit, header: pratinjau.header, mode })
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
                {unitPilihan.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: c.sub }}>
                    Belum ada unit aktif yang dapat dipilih sebagai Pihak Pertama.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, color: c.text }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                      <input type="checkbox" checked={semuaUnitTerpilih} disabled={terkunci}
                        onChange={e => pilihSemuaUnit(e.target.checked)} />
                      Pilih semua ({unitPilihan.length} unit) · {pilihanUnit.size} dipilih
                    </label>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginLeft: 20, maxHeight: 220, overflowY: 'auto' }}>
                      {unitPilihan.map(u => (
                        <label key={u.id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <input type="checkbox" checked={pilihanUnit.has(u.nama_unit)} disabled={terkunci}
                            onChange={() => toggleUnitBatch(u.nama_unit)} />
                          {u.nama_unit}
                        </label>
                      ))}
                    </div>
                  </div>
                )}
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

              {hasilBatch && (
                <Bagian judul={`Hasil (${hasilBatch.ringkasan.dibuat} dibuat, ${hasilBatch.ringkasan.sudah_ada} sudah ada, ${hasilBatch.ringkasan.dilewati} dilewati, ${hasilBatch.ringkasan.gagal} gagal)`} c={c}>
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
                        ) : entitasBlud.map(e => (
                          <div key={e.key}>
                            <span style={{ color: c.head }}>
                              {e.level === 'program' ? 'Program' : e.level === 'kegiatan' ? 'Kegiatan' : 'Sub Kegiatan'}:
                            </span>{' '}
                            <b style={{ color: c.text }}>{e.nama}</b>{' · '}
                            {e.nominal_blud > 0 ? fmtRp(e.nominal_blud) : 'porsi BLUD belum tersedia'}
                          </div>
                        ))}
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
                          <td style={{ padding: '4px 6px', borderBottom: `1px solid ${c.border}`, color: c.sub }}>{a.asal ?? 'Renaksi'}</td>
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

              {perluDicek.length > 0 && (
                <Bagian judul={`Perlu dicek (${perluDicek.length}) — bawaan tidak dicentang`} c={c}>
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
