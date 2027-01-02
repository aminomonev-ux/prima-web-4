'use client'
// Kartu peringatan kecil kualitas Master Program/Sasaran (baca-saja). Dipakai di halaman
// Master Program dan Master Sasaran; tidak mengubah/menghapus Master.

import { useEffect, useState } from 'react'
import PrimaButton from '@/components/ui/PrimaButton'
import { fetchJson } from '@/lib/shared/api'
import type { HasilKualitasMaster } from '@/lib/pk/kualitas-master'
import { temaTerang } from '@/components/renaksi/SelarasRenaksi'

type Kualitas = HasilKualitasMaster & { tahun: number; dihitung_pada: string }

export default function KartuKualitasMaster({ tahun }: { tahun: string }) {
  const [data, setData] = useState<Kualitas | null>(null)
  const [galat, setGalat] = useState<string | null>(null)
  const [buka, setBuka] = useState(false)
  const terang = temaTerang()
  const c = {
    bg: terang ? 'rgba(254,243,199,.55)' : 'rgba(186,117,23,.14)',
    border: terang ? 'rgba(186,117,23,.35)' : 'rgba(250,199,117,.35)',
    text: terang ? '#854F0B' : '#FAC775',
    sub: terang ? '#6B7280' : '#85B7EB',
    card: terang ? '#FFFFFF' : '#042C53',
  }

  useEffect(() => {
    let alive = true
    ;(async () => {
      const d = await fetchJson<{ kualitas?: Kualitas }>(
        `/api/perjanjian-kinerja/buat-otomatis/kualitas-master?tahun=${encodeURIComponent(tahun)}`,
      )
      if (!alive) return
      if (!d.ok) { setGalat(d.message || 'Gagal memuat kualitas Master.'); return }
      const k = (d as unknown as { kualitas?: Kualitas }).kualitas
      if (k) setData(k)
    })().catch(() => { if (alive) setGalat('Gagal memuat kualitas Master.') })
    return () => { alive = false }
  }, [tahun])

  if (galat) return null
  if (!data) return null
  if (data.kosong) {
    return (
      <div style={{ marginBottom: 10, fontSize: 12, color: c.sub }}>
        Pemeriksaan kualitas Master: Master Program dan Master Sasaran tahun {tahun} belum diisi.
      </div>
    )
  }
  if (data.total === 0) {
    return (
      <div style={{ marginBottom: 10, fontSize: 12, color: c.sub }}>
        Pemeriksaan kualitas Master tahun {tahun}: tidak ada temuan ({data.dihitung_pada}).
      </div>
    )
  }

  return (
    <div style={{
      marginBottom: 10, padding: '8px 11px', borderRadius: 8, background: c.bg,
      border: `1px solid ${c.border}`, color: c.text, fontSize: 12.5,
      display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap',
    }}>
      <span>
        <b>Pemeriksaan kualitas Master:</b> {data.total} temuan pada {data.temuan.length} kelompok — hanya peringatan, tidak mengubah data.
      </span>
      <PrimaButton variant="ghost" size="sm" onClick={() => setBuka(true)}>Lihat detail</PrimaButton>
      {buka && (
        <div onClick={() => setBuka(false)}
          style={{
            position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(0,0,0,.55)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
          }}>
          <div role="dialog" aria-modal="true" aria-label="Detail kualitas Master"
            onClick={e => e.stopPropagation()}
            style={{
              background: c.card, border: `1px solid ${c.border}`, borderRadius: 14,
              padding: 18, width: 'min(680px, 94vw)', maxHeight: 'calc(100vh - 32px)',
              overflowY: 'auto', color: c.text, fontSize: 12.5, lineHeight: 1.55,
            }}>
            <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 6, color: terang ? '#1F2937' : '#E6F1FB' }}>
              Kualitas Master tahun {tahun}
            </div>
            <div style={{ color: c.sub, marginBottom: 10 }}>Dihitung {data.dihitung_pada}. Hanya baca.</div>
            {data.temuan.map(t => (
              <div key={t.kode} style={{ marginBottom: 10 }}>
                <div style={{ fontWeight: 800 }}>{t.judul} — {t.jumlah} baris</div>
                <div style={{ color: c.sub }}>{t.pesan}</div>
                <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
                  {t.contoh.map((x, i) => <li key={i}>{x}</li>)}
                </ul>
                {t.dibatasi && <div style={{ color: c.sub }}>…dan {t.jumlah - t.contoh.length} lainnya</div>}
              </div>
            ))}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
              <PrimaButton variant="ghost" onClick={() => setBuka(false)}>Tutup</PrimaButton>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
