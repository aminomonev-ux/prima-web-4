'use client'
// components/kinerja/BerandaCharts.tsx
// Chart Beranda E-Anggaran — di bawah KPI cards + donut existing.
//   1. Pendapatan per Uraian (horizontal bar: Target vs Realisasi).
//   2. Per Sumber Anggaran (5 chart) — Target SSK (Rp) vs Realisasi (Rp) per bulan.

import { useEffect, useState } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  ResponsiveContainer,
} from 'recharts'
import { BarChart3, Loader2 } from 'lucide-react'
import { targetBerlaku } from '@/lib/kinerja/pendapatan-perubahan'
import { tulisTetap } from '@/lib/shared/desimal'
import { temaSumber, type Sumber } from '@/lib/kinerja/sumber'

interface Props {
  tahun:    string
  isLight:  boolean
  daftarSumber: Sumber[]
}

interface PendRow { keterangan: string; target: number; target_perubahan?: number | null; realisasi: number; capaian_pct: number }
interface LaporanTrend { bulan: number; real_keuangan: number; akum_keuangan: number }
interface LaporanSumber { sumber: string; total_pagu: number; total_real_keuangan: number; trend: LaporanTrend[]; target_bulan?: number[] }

const BULAN_LABEL = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']
// Realisasi memakai token action-success untuk semua sumber.
const WARNA_REAL = '#1D9E75'

const fmtRpShort = (n: number): string => {
  if (n >= 1_000_000_000) return `${tulisTetap(n / 1_000_000_000, 1)} M`
  if (n >= 1_000_000)     return `${tulisTetap(n / 1_000_000, 1)} jt`
  if (n >= 1_000)         return `${tulisTetap(n / 1_000, 0)} rb`
  return n.toString()
}
const fmtRpFull = (n: number) => 'Rp ' + new Intl.NumberFormat('id-ID').format(Math.round(n))

export default function BerandaCharts({ tahun, isLight, daftarSumber }: Props) {
  const [pendRows,    setPendRows]    = useState<PendRow[]>([])
  const [laporanData, setLaporanData] = useState<LaporanSumber[]>([])
  const [loading,     setLoading]     = useState(true)

  // Target per bulan ikut balasan Laporan — versi acuan yang SAMA dengan pagu & realisasinya.
  // Dulu RKO dibaca sendiri tanpa versi (= MURNI-0): sumber yang hanya punya PERUBAHAN
  // tampil kosong, sumber yang sudah Perubahan menampilkan target murni (L88).
  useEffect(() => {
    let alive = true
    queueMicrotask(() => { if (alive) setLoading(true) })
    Promise.all([
      fetch(`/api/kinerja/pendapatan?type=pendapatan&tahun=${tahun}`).then(r => r.json()).catch(() => ({ rows: [] })),
      fetch(`/api/kinerja/laporan?tahun=${tahun}`).then(r => r.json()).catch(() => ({ data: [] })),
    ]).then(([pendJson, lapJson]: [{ rows?: PendRow[] }, { data?: LaporanSumber[] }]) => {
      if (!alive) return
      setPendRows(pendJson?.rows ?? [])
      setLaporanData(lapJson?.data ?? [])
      setLoading(false)
    })
    return () => { alive = false }
  }, [tahun])

  // ─── Theme tokens ──────────────────────────────────────────────────────────
  const cSurface     = isLight ? '#FFFFFF' : '#042C53'
  const cBorder      = isLight ? 'rgba(139,92,246,.18)' : '#0C447C'
  const cText        = isLight ? '#0F0F12' : '#E6F1FB'
  const cTextSub     = isLight ? '#6B7280' : '#85B7EB'
  const cGrid        = isLight ? '#E5E7EB' : 'rgba(133,183,235,.15)'
  const cTooltipBg   = isLight ? '#FFFFFF' : '#0B1F3D'
  const cTooltipBd   = isLight ? '#E5E7EB' : '#185FA5'
  const cardSx: React.CSSProperties = {
    background: cSurface,
    border: `1px solid ${cBorder}`,
    borderRadius: '12px',
    padding: '16px 18px',
    boxShadow: isLight ? '0 4px 16px rgba(0,0,0,.06)' : '0 4px 16px rgba(0,0,0,.3)',
  }
  const titleSx: React.CSSProperties = {
    fontWeight: 800,
    fontSize: '13px',
    color: cText,
    marginBottom: '12px',
    letterSpacing: '.02em',
  }
  const tooltipStyle: React.CSSProperties = {
    background: cTooltipBg, border: `1px solid ${cTooltipBd}`,
    borderRadius: '8px', fontSize: '12px',
  }

  // ─── Data Chart 1: Pendapatan per Uraian ────────────────────────────────────
  // Target BERLAKU (Perubahan bila ada) — angka yang sama dengan capaian di tab Pendapatan.
  const chart1Data = pendRows
    .filter(r => targetBerlaku(r) > 0 || r.realisasi > 0)
    .slice(0, 12)
    .map(r => ({
      keterangan: r.keterangan.length > 28 ? r.keterangan.slice(0, 25) + '…' : r.keterangan,
      Target: targetBerlaku(r),
      Realisasi: r.realisasi,
    }))

  // ─── Data Chart per Sumber: Target SSK vs Realisasi per Bulan ─────────────
  const realBySumber = (() => {
    const m: Record<string, number[]> = {}
    for (const s of laporanData) {
      const arr = new Array(12).fill(0)
      for (const t of s.trend ?? []) {
        if (t.bulan >= 1 && t.bulan <= 12) arr[t.bulan - 1] = t.real_keuangan ?? 0
      }
      m[s.sumber] = arr
    }
    return m
  })()

  if (loading) {
    return (
      <div style={{ ...cardSx, marginTop: '14px', textAlign: 'center', padding: '40px', color: cTextSub }}>
        <Loader2 size="1em" className="animate-spin" style={{ marginRight: '8px', display: 'inline', verticalAlign: '-0.125em' }} />
        Memuat chart...
      </div>
    )
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '14px', marginTop: '14px' }}>

      {/* ─── Chart 1: Pendapatan per Uraian ─────────────────────────────────── */}
      <div style={cardSx}>
        <div style={titleSx}>
          <BarChart3 size="1em" style={{ marginRight: '8px', color: '#7C3AED', display: 'inline', verticalAlign: '-0.125em' }} />
          Pendapatan per Uraian — Target vs Realisasi
        </div>
        {chart1Data.length === 0 ? (
          <div style={{ color: cTextSub, fontSize: '12px', padding: '24px', textAlign: 'center' }}>
            Belum ada data pendapatan untuk tahun {tahun}.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={Math.max(220, chart1Data.length * 36)}>
            <BarChart data={chart1Data} layout="vertical" margin={{ top: 8, right: 24, left: 8, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={cGrid} />
              <XAxis type="number" tickFormatter={fmtRpShort} tick={{ fill: cTextSub, fontSize: 11 }} />
              <YAxis type="category" dataKey="keterangan" tick={{ fill: cText, fontSize: 11 }} width={180} />
              <Tooltip
                contentStyle={tooltipStyle}
                labelStyle={{ color: cText, fontWeight: 700 }}
                formatter={(v) => fmtRpFull(Number(v))}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="Target"    fill="#06B6D4" radius={[0, 4, 4, 0]} />
              <Bar dataKey="Realisasi" fill="#10B981" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* ─── Chart per Sumber — Target SSK vs Realisasi per Bulan ──────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: '14px' }}>
        {daftarSumber.map(s => {
          const kode = s.kode
          const targetArr = laporanData.find(x => x.sumber === kode)?.target_bulan ?? new Array(12).fill(0)
          const realArr   = realBySumber[kode]  ?? new Array(12).fill(0)
          const data = BULAN_LABEL.map((bln, i) => ({
            bulan: bln,
            Target:    targetArr[i] || 0,
            Realisasi: realArr[i]   || 0,
          }))
          const hasData = data.some(d => d.Target > 0 || d.Realisasi > 0)
          const warnaTarget = temaSumber(kode, daftarSumber).color
          return (
            <div key={kode} style={cardSx}>
              <div style={titleSx}>
                <BarChart3 size="1em" style={{ marginRight: '8px', color: warnaTarget, display: 'inline', verticalAlign: '-0.125em' }} />
                {s.nama || kode} — Target vs Realisasi per Bulan
              </div>
              {!hasData ? (
                <div style={{ color: cTextSub, fontSize: '12px', padding: '24px', textAlign: 'center' }}>
                  Belum ada data untuk {s.nama || kode} tahun {tahun}.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={data} margin={{ top: 8, right: 16, left: 8, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={cGrid} />
                    <XAxis dataKey="bulan" tick={{ fill: cTextSub, fontSize: 10 }} />
                    <YAxis tickFormatter={fmtRpShort} tick={{ fill: cTextSub, fontSize: 10 }} width={60} />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      labelStyle={{ color: cText, fontWeight: 700 }}
                      formatter={(v) => fmtRpFull(Number(v))}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="Target"    fill={warnaTarget} radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Realisasi" fill={WARNA_REAL}   radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
