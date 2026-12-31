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
  PENERIMA_BLUD_DENGAN, porsiBludEntitas, susunDrafPk,
  type DrafBuatOtomatis, type PratinjauBuatOtomatis,
} from '@/lib/pk/buat-otomatis'
import {
  NAMA_SUMBER_BLUD, labelVersiBlud, type SumberBlud, type VersiBlud,
} from '@/lib/pk/nominal-blud'

export interface DrafTerapan extends DrafBuatOtomatis {
  unit: string
  header: PratinjauBuatOtomatis['header']
}

export default function BuatOtomatisModal({
  tahun, jenisPk, units, onClose, onTerapkan, onToast,
}: {
  tahun: string
  jenisPk: PkJenis
  units: PkUnitKerja[]
  onClose: () => void
  onTerapkan: (draf: DrafTerapan) => void
  onToast: (kind: 'ok' | 'err', msg: string) => void
}) {
  const [unit, setUnit] = useState('')
  const [pratinjau, setPratinjau] = useState<PratinjauBuatOtomatis | null>(null)
  const [galat, setGalat] = useState<{ code?: string; message: string } | null>(null)
  const [memuat, setMemuat] = useState(false)
  const [ikut, setIkut] = useState<Set<number>>(() => new Set())
  const [penerima, setPenerima] = useState('')
  const [versiKey, setVersiKey] = useState('')
  const seqRef = useRef(0)

  const unitPilihan = useMemo(
    () => units.filter(u => u.active && u.selectable_as_pertama),
    [units],
  )

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])

  const kunciVersi = (v: Pick<VersiBlud, 'sumber' | 'versi'>) => `${v.sumber}|${v.versi}`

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
    } else {
      setIkut(prev => new Set([...prev].filter(id =>
        baru.klasifikasi.some(k => k.renaksi_id === id && k.status === 'perlu_dicek'))))
    }
  }

  function handleUnitChange(v: string) {
    setUnit(v)
    setPratinjau(null)
    setGalat(null)
    setIkut(new Set())
    setPenerima('')
    setVersiKey('')
  }

  function handleVersiChange(value: string) {
    setVersiKey(value)
    if (!value) return
    const [sumber, versi] = value.split('|') as [SumberBlud, string]
    void muat(unit, 'versi', { sumber, versi })
  }

  function toggleIkut(renaksiId: number) {
    setIkut(prev => {
      const next = new Set(prev)
      if (next.has(renaksiId)) next.delete(renaksiId)
      else next.add(renaksiId)
      return next
    })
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

  const penerimaEfektif = useMemo(() => {
    if (penerima === PENERIMA_BLUD_DENGAN) return PENERIMA_BLUD_DENGAN
    const cocok = entitasLevel.find(e => e.key === penerima || e.nama === penerima)
    return cocok?.key ?? ''
  }, [entitasLevel, penerima])

  const draf = useMemo(() => {
    if (!pratinjau) return null
    return susunDrafPk(pratinjau, {
      ikut_perlu_dicek: ikut,
      penerima_blud: penerimaEfektif || null,
    })
  }, [pratinjau, ikut, penerimaEfektif])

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
    if (!draf || !pratinjau) return
    onTerapkan({ ...draf, unit: pratinjau.unit, header: pratinjau.header })
  }

  return (
    <div
      role="dialog" aria-modal="true" aria-label="Buat otomatis Form PK"
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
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
          <button onClick={onClose} aria-label="Tutup"
            style={{ background: 'none', border: 'none', color: c.sub, cursor: 'pointer', display: 'flex' }}>
            <X size={18} />
          </button>
        </div>

        <div style={{ padding: '12px 18px 14px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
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

              {(entitasLevel.length > 0 || entitasBlud.length > 0) && (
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
        </div>

        <div style={{
          padding: '12px 18px', borderTop: `1px solid ${c.border}`,
          display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap',
        }}>
          <PrimaButton variant="ghost" onClick={onClose}>Batal</PrimaButton>
          <PrimaButton variant="purple" iconLeft={<Sparkles size={14} />}
            onClick={terapkan} disabled={!draf || !pratinjau || memuat}>
            Terapkan ke form
          </PrimaButton>
        </div>
      </div>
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
