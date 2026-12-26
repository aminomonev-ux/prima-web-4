'use client'
// Tombol "Kolom" + popover centang kolom tabel Kinerja (Rekening, RKO, Realisasi, Master,
// Pendapatan, CRR). Pilihan disimpan di localStorage per tabel dan per akun (userId).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Columns3, Lock, X } from 'lucide-react'
import PrimaButton from '@/components/ui/PrimaButton'
import { uiTheme } from '@/lib/theme'
import { bacaKolomTersembunyi, kunciKolomTabel, type KolomTabel } from '@/lib/kinerja/kolom-tabel'

export interface KontrolKolom {
  tampil: (id: string) => boolean
  atur: (id: string, nyala: boolean) => void
  semua: () => void
  reset: () => void
  jumlahTersembunyi: number
}

export function useKolomTabel(tabel: string, userId: number, kolom: readonly KolomTabel[]): KontrolKolom {
  const kunci = kunciKolomTabel(tabel, userId)
  const [tersembunyi, setTersembunyi] = useState<string[]>([])
  useEffect(() => {
    let raw: string | null = null
    try { raw = window.localStorage.getItem(kunci) } catch { /* localStorage diblokir: pakai bawaan */ }
    const awal = bacaKolomTersembunyi(raw, kolom)
    queueMicrotask(() => setTersembunyi(awal))
  }, [kunci, kolom])
  const simpan = useCallback((next: string[]) => {
    setTersembunyi(next)
    try { window.localStorage.setItem(kunci, JSON.stringify(next)) } catch { /* abaikan */ }
  }, [kunci])
  const set = useMemo(() => new Set(tersembunyi), [tersembunyi])
  const tampil = useCallback((id: string) => !set.has(id), [set])
  const atur = useCallback((id: string, nyala: boolean) => {
    const k = kolom.find(x => x.id === id)
    if (!k || k.wajib) return
    const next = nyala
      ? tersembunyi.filter(x => x !== id)
      : tersembunyi.includes(id) ? tersembunyi : [...tersembunyi, id]
    simpan(next)
  }, [kolom, tersembunyi, simpan])
  const semua = useCallback(() => simpan([]), [simpan])
  const reset = useCallback(() => {
    try { window.localStorage.removeItem(kunci) } catch { /* abaikan */ }
    setTersembunyi([])
  }, [kunci])
  return { tampil, atur, semua, reset, jumlahTersembunyi: set.size }
}

interface Props {
  kontrol: KontrolKolom
  kolom: readonly KolomTabel[]
  isLight?: boolean
}

export default function TombolKolom({ kontrol, kolom, isLight = false }: Props) {
  const t = uiTheme(isLight)
  const [buka, setBuka] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number; lebar: number; listMax: number } | null>(null)
  const pemicuRef = useRef<HTMLSpanElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  // Posisi dihitung dari visualViewport (bukan innerHeight): keyboard ponsel ikut memendekkan
  // ruang yang terlihat, dan posisi tetap menempel pada tombol saat halaman digulir/di-resize.
  const hitungPosisi = useCallback((el: HTMLElement) => {
    const r = el.getBoundingClientRect()
    const vv = window.visualViewport
    const vw = vv?.width ?? document.documentElement.clientWidth
    const vh = vv?.height ?? window.innerHeight
    const vx = vv?.offsetLeft ?? 0
    const vy = vv?.offsetTop ?? 0
    if (r.bottom < vy || r.top > vy + vh) return null
    const lebar = Math.max(180, Math.min(248, vw - 16))
    const left = Math.max(vx + 8, Math.min(r.right - lebar, vx + vw - lebar - 8))
    const ruangBawah = vy + vh - r.bottom - 14
    const ruangAtas = r.top - vy - 14
    const bukaAtas = ruangBawah < 150 && ruangAtas > ruangBawah
    const ruang = Math.max(60, bukaAtas ? ruangAtas : ruangBawah)
    const listMax = Math.max(48, Math.min(300, kolom.length * 31 + 4, ruang - 104))
    const panelH = 104 + listMax
    const top = bukaAtas
      ? Math.max(vy + 8, r.top - 6 - panelH)
      : Math.min(r.bottom + 6, vy + vh - panelH - 8)
    return { top, left, lebar, listMax }
  }, [kolom.length])

  useEffect(() => {
    if (!buka) return
    const hitungUlang = () => {
      const el = pemicuRef.current
      if (!el) return
      const p = hitungPosisi(el)
      if (!p) { setBuka(false); return }
      setPos(p)
    }
    const turun = (e: PointerEvent) => {
      const target = e.target as Node
      if (!panelRef.current?.contains(target) && !pemicuRef.current?.contains(target)) setBuka(false)
    }
    const tombol = (e: KeyboardEvent) => { if (e.key === 'Escape') setBuka(false) }
    document.addEventListener('pointerdown', turun)
    document.addEventListener('keydown', tombol)
    window.addEventListener('scroll', hitungUlang, true)
    window.addEventListener('resize', hitungUlang)
    const vv = window.visualViewport
    vv?.addEventListener('resize', hitungUlang)
    vv?.addEventListener('scroll', hitungUlang)
    return () => {
      document.removeEventListener('pointerdown', turun)
      document.removeEventListener('keydown', tombol)
      window.removeEventListener('scroll', hitungUlang, true)
      window.removeEventListener('resize', hitungUlang)
      vv?.removeEventListener('resize', hitungUlang)
      vv?.removeEventListener('scroll', hitungUlang)
    }
  }, [buka, hitungPosisi])

  function klik() {
    const el = pemicuRef.current
    if (!el) return
    if (buka) { setBuka(false); return }
    const p = hitungPosisi(el)
    if (!p) return
    setPos(p)
    setBuka(true)
  }

  return (
    <>
      <span ref={pemicuRef} style={{ display: 'inline-flex' }}>
        <PrimaButton
          variant="ghost"
          iconLeft={<Columns3 size={14} />}
          iconRight={kontrol.jumlahTersembunyi > 0 ? (
            <span aria-label={`${kontrol.jumlahTersembunyi} kolom disembunyikan`}
              style={{ display:'inline-flex', alignItems:'center', justifyContent:'center', minWidth:'16px', height:'16px', padding:'0 4px', borderRadius:'999px', background:'#EF9F27', color:'#020F1C', fontSize:'10px', fontWeight:800, lineHeight:1 }}>
              {kontrol.jumlahTersembunyi}
            </span>
          ) : undefined}
          onClick={klik}
          aria-expanded={buka}
          aria-haspopup="dialog"
          data-tooltip="Pilih kolom yang ditampilkan"
        >
          Kolom
        </PrimaButton>
      </span>
      {buka && pos && createPortal(
        <div ref={panelRef} role="dialog" aria-label="Pilih kolom tabel"
          style={{ position:'fixed', top:pos.top, left:pos.left, width:`${pos.lebar}px`, zIndex:10000,
            background:t.card, color:t.text, border:`1px solid ${t.hairline}`, borderRadius:'10px',
            boxShadow:t.shadow, padding:'10px' }}>
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:'8px', marginBottom:'8px' }}>
            <span style={{ fontSize:'11px', fontWeight:800, letterSpacing:'.05em', textTransform:'uppercase', color:t.textSubAlt }}>
              Tampilkan kolom
            </span>
            <button type="button" onClick={() => setBuka(false)} aria-label="Tutup pilihan kolom"
              style={{ display:'inline-flex', alignItems:'center', justifyContent:'center', width:'22px', height:'22px',
                padding:0, border:'none', background:'transparent', color:t.textSub, cursor:'pointer', borderRadius:'6px' }}>
              <X size={14} />
            </button>
          </div>
          <div style={{ maxHeight:`${pos.listMax}px`, overflowY:'auto', display:'flex', flexDirection:'column', gap:'2px' }}>
            {kolom.map(k => {
              const nyala = k.wajib ? true : kontrol.tampil(k.id)
              return (
                <label key={k.id}
                  style={{ display:'flex', alignItems:'center', gap:'8px', padding:'5px 4px', borderRadius:'6px',
                    fontSize:'12px', cursor:k.wajib ? 'not-allowed' : 'pointer', color:k.wajib ? t.textSub : t.text }}>
                  <input type="checkbox" checked={nyala} disabled={k.wajib}
                    onChange={e => kontrol.atur(k.id, e.target.checked)}
                    style={{ accentColor:'#EF9F27', margin:0 }} />
                  <span style={{ flex:1 }}>{k.label}</span>
                  {k.wajib && <Lock size={11} style={{ color:t.textSub, flexShrink:0 }} aria-label="Wajib tampil" />}
                </label>
              )
            })}
          </div>
          <div style={{ display:'flex', gap:'6px', marginTop:'8px', paddingTop:'8px', borderTop:`1px solid ${t.hairline}` }}>
            <button type="button" onClick={kontrol.semua}
              style={{ flex:1, padding:'5px 8px', borderRadius:'6px', border:`1px solid ${t.hairline}`,
                background:'transparent', color:t.text, fontSize:'11px', fontWeight:700, cursor:'pointer' }}>
              Semua
            </button>
            <button type="button" onClick={kontrol.reset}
              style={{ flex:1, padding:'5px 8px', borderRadius:'6px', border:`1px solid ${t.hairline}`,
                background:'transparent', color:t.textSubAlt, fontSize:'11px', fontWeight:700, cursor:'pointer' }}>
              Reset
            </button>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
