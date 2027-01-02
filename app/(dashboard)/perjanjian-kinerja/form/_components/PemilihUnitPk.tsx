'use client'
// Pemilih unit Pihak Pertama: kotak cari, filter level, pohon mengikuti atasan_default,
// dan tombol Pilih semua / Pilih yang tampil. Tanpa dependensi baru.

import { useMemo, useState } from 'react'
import PrimaButton from '@/components/ui/PrimaButton'
import {
  saringUnit, susunPohonUnit, type SimpulUnit, type UnitPemilih,
} from '@/lib/pk/pemilih-unit'

const LABEL_LEVEL: Record<string, string> = {
  program: 'Program', kegiatan: 'Kegiatan', subkegiatan: 'Sub Kegiatan',
}

export default function PemilihUnitPk({
  units, terpilih, onToggle, onPilihSemua, disabled, c,
}: {
  units: readonly UnitPemilih[]
  terpilih: ReadonlySet<string>
  onToggle: (nama: string) => void
  onPilihSemua: (nama: string[]) => void
  disabled: boolean
  c: { text: string; sub: string; head: string; border: string; input: string }
}) {
  const [cari, setCari] = useState('')
  const [level, setLevel] = useState('')
  const [tutup, setTutup] = useState<Set<string>>(() => new Set())

  const aktif = useMemo(() => units.filter(u => u.active && u.selectable_as_pertama), [units])
  const tampil = useMemo(() => saringUnit(units, { cari, level }), [units, cari, level])
  const pohon = useMemo(() => susunPohonUnit(tampil), [tampil])
  const terpilihTampil = tampil.filter(u => terpilih.has(u.nama_unit)).length
  const semuaTerpilih = aktif.length > 0 && aktif.every(u => terpilih.has(u.nama_unit))
  const semuaTampilTerpilih = tampil.length > 0 && terpilihTampil === tampil.length

  const toggleBuka = (nama: string) => {
    setTutup(prev => {
      const next = new Set(prev)
      if (next.has(nama)) next.delete(nama)
      else next.add(nama)
      return next
    })
  }

  function simpul(s: SimpulUnit, dalam: number) {
    const terbuka = !tutup.has(s.unit.nama_unit) || !!cari || !!level
    const punyaAnak = s.anak.length > 0
    return (
      <div key={s.unit.nama_unit} style={{ marginLeft: dalam === 0 ? 0 : 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '2px 0' }}>
          {punyaAnak ? (
            <button type="button" onClick={() => toggleBuka(s.unit.nama_unit)}
              aria-expanded={terbuka} aria-label={`${terbuka ? 'Tutup' : 'Buka'} kelompok ${s.unit.nama_unit}`}
              style={{
                background: 'none', border: 'none', padding: '0 2px', cursor: disabled ? 'not-allowed' : 'pointer',
                color: c.sub, fontFamily: 'inherit', fontSize: 12, width: 16,
              }}>
              {terbuka ? '▾' : '▸'}
            </button>
          ) : <span style={{ width: 16 }} />}
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: disabled ? 'not-allowed' : 'pointer' }}>
            <input type="checkbox" checked={terpilih.has(s.unit.nama_unit)} disabled={disabled}
              onChange={() => onToggle(s.unit.nama_unit)} />
            <span>{s.unit.nama_unit}</span>
            <span style={{ fontSize: 10.5, color: c.sub }}>{LABEL_LEVEL[s.unit.level] ?? s.unit.level}</span>
          </label>
        </div>
        {terbuka && punyaAnak && (
          <div>{s.anak.map(a => simpul(a, dalam + 1))}</div>
        )}
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12.5, color: c.text }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: '1 1 200px' }}>
          <span style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: '.04em', color: c.head }}>CARI UNIT</span>
          <input type="search" value={cari} onChange={e => setCari(e.target.value)}
            placeholder="Nama unit…" disabled={disabled}
            style={{ padding: '6px 8px', borderRadius: 6, border: `1px solid ${c.border}`, background: c.input, color: c.text, fontSize: 12.5 }} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <span style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: '.04em', color: c.head }}>LEVEL</span>
          <select value={level} onChange={e => setLevel(e.target.value)} disabled={disabled}
            style={{ padding: '6px 8px', borderRadius: 6, border: `1px solid ${c.border}`, background: c.input, color: c.text, fontSize: 12.5 }}>
            <option value="">Semua level</option>
            <option value="program">Program</option>
            <option value="kegiatan">Kegiatan</option>
            <option value="subkegiatan">Sub Kegiatan</option>
          </select>
        </label>
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <PrimaButton variant="ghost" size="sm" disabled={disabled || aktif.length === 0}
          onClick={() => onPilihSemua(semuaTerpilih ? [] : aktif.map(u => u.nama_unit))}>
          {semuaTerpilih ? 'Lepas semua' : `Pilih semua (${aktif.length} unit)`}
        </PrimaButton>
        {tampil.length > 0 && (cari || level) && (
          <PrimaButton variant="ghost" size="sm" disabled={disabled}
            onClick={() => onPilihSemua(Array.from(new Set([
              ...(semuaTampilTerpilih ? [] : tampil.map(u => u.nama_unit)),
              ...(semuaTampilTerpilih ? [...terpilih].filter(n => !tampil.some(t => t.nama_unit === n)) : [...terpilih]),
            ])))}>
            {semuaTampilTerpilih ? 'Lepas yang tampil' : `Pilih yang tampil (${tampil.length} unit)`}
          </PrimaButton>
        )}
        <span style={{ fontSize: 11.5, color: c.sub }}>
          {terpilih.size} dipilih · {tampil.length} dari {aktif.length} unit tampil
        </span>
      </div>
      {aktif.length === 0 ? (
        <div style={{ fontSize: 12.5, color: c.sub }}>
          Belum ada unit aktif yang dapat dipilih sebagai Pihak Pertama.
        </div>
      ) : pohon.length === 0 ? (
        <div style={{ fontSize: 12.5, color: c.sub }}>
          Tidak ada unit yang cocok dengan pencarian/filter.
        </div>
      ) : (
        <div aria-label="Daftar unit Pihak Pertama"
          style={{ maxHeight: 240, overflowY: 'auto', padding: '4px 6px', borderRadius: 6, border: `1px solid ${c.border}` }}>
          {pohon.map(s => simpul(s, 0))}
        </div>
      )}
    </div>
  )
}
