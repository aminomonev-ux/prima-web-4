'use client'
// app/(dashboard)/blud/pengaturan/pengaturan-client.tsx
// Pengaturan BLUD: hapus versi DPA & Pergeseran dari history.
// - 2 section: DPA BLUD + Pergeseran DPA, dikelompokkan per TAHUN ANGGARAN
// - Tahun jadi kepala grup, bukan subtitle. Layar ini memuat dua angka tahun yang
//   artinya jauh berbeda — tanggal SIMPAN ("26 Agu 2026") dan tahun ANGGARAN
//   ("2027") — dan yang ditebalkan dulu justru tanggal simpannya, sementara
//   semua tahun dituang ke satu daftar tanpa pemisah. Akibatnya nyata: versi
//   2027 terhapus karena dikira 2026.
// - Konfirmasi = ketik TAHUN ANGGARAN-nya, bukan kode acak. Kode acak menjaga
//   dari salah PENCET; mengetik tahunnya menjaga dari salah SASARAN, dan itu
//   kesalahan yang benar-benar terjadi.
// - Audit log via API DELETE handler

import { useState, useEffect, useCallback, useMemo } from 'react'
import { toast } from 'sonner'
import { AlertTriangle, FileText, Shuffle, RefreshCw, X, UploadCloud } from 'lucide-react'
import DeleteIcon from '@/components/ui/DeleteIcon'
import PrimaButton from '@/components/ui/PrimaButton'
import PejabatSpjPanel from '@/components/blud/PejabatSpjPanel'
import SpandukLihat from '@/components/blud/SpandukLihat'
import { kelompokkanPerTahun, type GrupTahun } from '@/lib/blud/pengaturan-grup'
import { catatanBabak, catatanDasar, babakIkutDihapus, pergeseranBerlaku } from '@/lib/blud/perubahan'
import type { PenandaPerubahan, SumberPagu } from '@/lib/blud/sumber-pagu'
// Dari `riwayat-konstanta`, BUKAN `riwayat-simpan`: berkas kedua mengimpor
// mysql2, dan satu angka yang ditarik dari sana menyeret seluruh driver MySQL ke
// bundel peramban ("Can't resolve 'net'"). Karena layout dashboard ada di jejak
// impornya, yang mati seluruh rute dashboard — bukan cuma halaman ini.
import { RIWAYAT_RETENSI } from '@/lib/blud/riwayat-konstanta'
// Tipe saja — `cadangan-json.ts` menyentuh mysql2 & googleapis, jadi nilai
// apa pun dari sana akan menyeretnya ke bundel peramban (alasan yang sama
// dengan `RIWAYAT_RETENSI` di atas).
import type { StatusCadangan } from '@/lib/blud/cadangan-json'

interface DpaVersi {
  tahun_anggaran: number
  versi_tanggal: string
  jumlah_baris:  number
}
interface PergeseranVersi {
  tahun_anggaran:    number
  versi_tanggal:     string
  dpa_versi_tanggal: string
  jumlah_baris:      number
}

type DeleteTarget =
  | { kind: 'dpa'; tahun: number; versi: string; baris: number }
  | { kind: 'pergeseran'; tahun: number; versi: string; baris: number; dpaVersi: string }

/** Baris yang jadi minus kalau versi ini dihapus — bentuknya sama dgn pagar §4.3. */
interface BentrokPagu {
  kode_rekening: string
  uraian:        string
  pagu_baru:     number
  terserap:      number
  minus:         number
  hilang:        boolean
}
/** T1: hapus ditahan server. Daftar barisnya tidak muat di toast — dipanel-kan. */
type Tertahan =
  | { kode: 'VERSI_TERPAKAI'; pesan: string; detail: BentrokPagu[]; penerus: string | null }
  | { kode: 'VERSI_DIRUJUK';  pesan: string; perujuk: string[] }
  /** DPA Perubahan §6 — versi dasar dikunci. Kalimatnya menyuruh langkah tertentu (hapus
   *  Perubahan-nya dulu); di toast 4 detik ia lenyap sementara "Hapus Permanen" tetap menyala. */
  | { kode: 'VERSI_DASAR_PERUBAHAN'; pesan: string }

const ID_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
function formatTanggal(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  if (!m) return iso
  return `${m[3]} ${ID_MONTHS[Number(m[2]) - 1] ?? m[2]} ${m[1]}`
}
const keterangan = (...bagian: (string | undefined)[]) => bagian.filter(Boolean).join(' · ')


export default function PengaturanClient(
  { bolehHapus, bolehUbah, bolehCadang }:
  { bolehHapus: boolean; bolehUbah: boolean; bolehCadang: boolean },
) {
  const [dpaList,   setDpaList]   = useState<DpaVersi[]>([])
  const [pergList,  setPergList]  = useState<PergeseranVersi[]>([])
  // Penanda DPA Perubahan per tahun anggaran — sumber lencana babak & peringatan hapus.
  const [penanda,   setPenanda]   = useState<Record<number, PenandaPerubahan[]>>({})
  const [sumberPagu, setSumberPagu] = useState<Record<number, SumberPagu | null>>({})
  const [loading,   setLoading]   = useState(true)
  const [err,       setErr]       = useState<string | null>(null)

  // Modal state
  const [target,       setTarget]       = useState<DeleteTarget | null>(null)
  const [tahunDiketik, setTahunDiketik] = useState('')
  const [deleting,     setDeleting]     = useState(false)
  const [tertahan,     setTertahan]     = useState<Tertahan | null>(null)
  const [alasan,       setAlasan]       = useState('')
  // Tidak ada state "kode harusnya" — jawabannya sudah ada di target. Satu state
  // yang tidak perlu disinkronkan adalah satu state yang tidak bisa basi.
  const tahunCocok  = useMemo(
    () => target !== null && tahunDiketik === String(target.tahun),
    [tahunDiketik, target],
  )
  const alasanCukup = alasan.trim().length >= 10
  const babakDibuang = target?.kind === 'dpa'
    ? babakIkutDihapus(
        penanda[target.tahun] ?? [],
        dpaList.filter(v => v.tahun_anggaran === target.tahun).map(v => v.versi_tanggal),
        target.versi,
      )
    : []

  // Lencana babak & tanda dasar ikut di keterangan baris — di layar PENGHAPUSAN orang
  // harus tahu versi mana yang membawa Perubahan dan mana yang dikunci sebagai dasarnya.
  const dpaGrup  = useMemo(
    () => kelompokkanPerTahun(dpaList, v => keterangan(
      `${v.jumlah_baris} baris`,
      catatanBabak(penanda[v.tahun_anggaran] ?? [], v.versi_tanggal),
      catatanDasar(penanda[v.tahun_anggaran] ?? [], 'DPA', v.versi_tanggal),
    )),
    [dpaList, penanda],
  )
  // Babak pergeseran diturunkan dari ACUAN-nya (konsep §9), bukan dari tanggal simpannya.
  // BERLAKU pergeseran = yang jadi acuan realisasi, rumus yang sama dgn layar Pergeseran:
  // sesudah Perubahan, pergeseran terbaru bisa babak lama yang tidak lagi menentukan pagu.
  const pergGrup = useMemo(
    () => kelompokkanPerTahun(pergList, v => keterangan(
      `${v.jumlah_baris} baris · mengacu DPA yang disimpan ${formatTanggal(v.dpa_versi_tanggal)}`,
      catatanBabak(penanda[v.tahun_anggaran] ?? [], v.dpa_versi_tanggal),
      catatanDasar(penanda[v.tahun_anggaran] ?? [], 'PERGESERAN', v.versi_tanggal),
    )).map(g => {
      const berlaku = pergeseranBerlaku(penanda[g.tahun] ?? [], sumberPagu[g.tahun] ?? null, g.rows[0]?.versi)
      return { ...g, rows: g.rows.map(r => ({ ...r, berlaku: r.versi === berlaku })) }
    }),
    [pergList, penanda, sumberPagu],
  )

  // ─── Data fetch ────────────────────────────────────────────────────────────
  const loadAll = useCallback(async () => {
    setLoading(true)
    setErr(null)
    try {
      // History kini per-tahun → ambil daftar tahun dulu, lalu gabung semua tahun
      // (urut DESC). Tiap item ditandai tahun-nya utk grouping + DELETE.
      const tRes  = await fetch('/api/blud/dpa?mode=tahun-list', { cache: 'no-store' })
      const tJson = await tRes.json()
      const years: number[] = (tRes.ok && tJson.ok && Array.isArray(tJson.data)) ? tJson.data : []
      const dpaAll:  DpaVersi[]        = []
      const pergAll: PergeseranVersi[] = []
      const penandaAll: Record<number, PenandaPerubahan[]> = {}
      const sumberAll:  Record<number, SumberPagu | null> = {}
      for (const y of years) {
        const [dRes, pRes, bRes] = await Promise.all([
          fetch(`/api/blud/dpa?mode=history&tahun=${y}`, { cache: 'no-store' }),
          fetch(`/api/blud/pergeseran?mode=history&tahun=${y}`, { cache: 'no-store' }),
          fetch(`/api/blud/dpa?mode=babak&tahun=${y}`, { cache: 'no-store' }),
        ])
        const [dJson, pJson, bJson] = await Promise.all([dRes.json(), pRes.json(), bRes.json()])
        if (dRes.ok && dJson.ok) for (const v of (dJson.data ?? [])) dpaAll.push({ ...v, tahun_anggaran: y })
        if (pRes.ok && pJson.ok) for (const v of (pJson.data ?? [])) pergAll.push({ ...v, tahun_anggaran: y })
        // Gagal dimuat = tanpa lencana; server tetap memegang pagarnya.
        if (bRes.ok && bJson.ok && Array.isArray(bJson.penanda)) {
          penandaAll[y] = bJson.penanda
          sumberAll[y]  = bJson.sumber ?? null
        }
      }
      setDpaList(dpaAll)
      setPergList(pergAll)
      setPenanda(penandaAll)
      setSumberPagu(sumberAll)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { queueMicrotask(() => loadAll()) }, [loadAll])

  // ─── Toast helper (3s auto-dismiss) ─────────────────────────────────────────
  // L58: notif standar sonner (richColors dari Toaster global)
  function showToast(msg: string, ok: boolean) {
    if (ok) toast.success(msg)
    else toast.error(msg)
  }

  // ─── Delete action ─────────────────────────────────────────────────────────
  async function executeDelete() {
    if (!target || !tahunCocok || !alasanCukup) return
    setDeleting(true)
    setTertahan(null)
    try {
      const path = target.kind === 'dpa' ? '/api/blud/dpa' : '/api/blud/pergeseran'
      const q = `tahun=${target.tahun}&versi=${encodeURIComponent(target.versi)}`
        + `&alasan=${encodeURIComponent(alasan.trim())}`
      const res  = await fetch(`${path}?${q}`, { method: 'DELETE' })
      const json = await res.json()
      if (!res.ok || !json.ok) {
        if (res.status === 429) throw new Error(json.error || 'Terlalu banyak permintaan')
        // T1: ditahan pagar hapus. Tidak ada tombol paksa — versi yang menyangga
        // realisasi memang tidak boleh hilang, jadi yang ditampilkan adalah
        // barisnya, bukan tawaran untuk menembusnya.
        if (res.status === 409 && json.code === 'VERSI_TERPAKAI') {
          setTertahan({ kode: 'VERSI_TERPAKAI', pesan: json.error, detail: json.detail ?? [], penerus: json.penerus ?? null })
          return
        }
        if (res.status === 409 && json.code === 'VERSI_DIRUJUK') {
          setTertahan({ kode: 'VERSI_DIRUJUK', pesan: json.error, perujuk: json.perujuk ?? [] })
          return
        }
        if (res.status === 409 && json.code === 'VERSI_DASAR_PERUBAHAN') {
          setTertahan({ kode: 'VERSI_DASAR_PERUBAHAN', pesan: json.error })
          return
        }
        throw new Error(json.error || 'Versi belum terhapus. Coba lagi sebentar lagi.')
      }
      showToast((json.message || 'Versi berhasil dihapus')
        + (Number(json.penanda_dibuang) > 0 ? ' — DPA Perubahan-nya ikut dibatalkan, pagu kembali ke versi sebelum Perubahan.' : ''), true)
      closeModal()
      await loadAll()
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e), false)
    } finally {
      setDeleting(false)
    }
  }

  function closeModal() {
    setTarget(null)
    setTahunDiketik('')
    setTertahan(null)
    setAlasan('')
  }
  function openDeleteDpa(v: DpaVersi) {
    setTarget({ kind: 'dpa', tahun: v.tahun_anggaran, versi: v.versi_tanggal, baris: v.jumlah_baris })
    setTahunDiketik('')
    setTertahan(null)
    setAlasan('')
  }
  function openDeletePerg(v: PergeseranVersi) {
    setTarget({ kind: 'pergeseran', tahun: v.tahun_anggaran, versi: v.versi_tanggal, baris: v.jumlah_baris, dpaVersi: v.dpa_versi_tanggal })
    setTahunDiketik('')
    setTertahan(null)
    setAlasan('')
  }

  // ─── Render ────────────────────────────────────────────────────────────────
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header */}
      <div style={{
        background: '#042C53', border: '1px solid #0C447C', borderRadius: 10,
        padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 12,
      }}>
        <Settings_Icon />
        <div style={{ flex: 1 }}>
          <h1 style={{ fontWeight: 800, fontSize: 15, color: '#E6F1FB', marginBottom: 2 }}>Pengaturan</h1>
          <p style={{ fontSize: 11.5, color: '#85B7EB' }}>
            Pejabat penanda tangan SPJ &amp; pengelolaan versi tabel DPA/Pergeseran.
          </p>
        </div>
        <PrimaButton variant="purple" iconLeft={<RefreshCw size={13} className={loading ? 'animate-spin' : ''} />}
          onClick={loadAll} disabled={loading} data-tooltip="Muat ulang">
          Refresh
        </PrimaButton>
      </div>

      {!bolehUbah && <SpandukLihat menu="pengaturan" />}

      <PejabatSpjPanel bolehUbah={bolehUbah} />

      <CadanganPanel bolehCadang={bolehCadang} />

      {/* Warning banner — solid red full (request user: merah full, text putih) */}
      <div style={{
        background: '#E24B4A', border: '1px solid #B91C1C',
        borderRadius: 10, padding: '10px 14px', display: 'flex', gap: 10, alignItems: 'flex-start',
        fontSize: 11.5, color: '#FFFFFF',
      }}>
        <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
        <div>
          {bolehHapus ? (
            <>
              {/* Sejak riwayat simpan ada, "tidak bisa dikembalikan" berhenti benar:
                  snapshot TIDAK ikut terhapus. Yang hilang barisnya, bukan angkanya. */}
              <strong style={{ color: '#FFFFFF' }}>Perhatian:</strong> baris versi yang dihapus <strong>hilang dari tabel</strong>.
              Hapus DPA juga otomatis menghapus Rekap Penanggung Jawab terkait versi tsb.
              Versi yang masih dipakai transaksi akan ditolak sistem.
              {' '}Riwayat simpannya <strong>tidak ikut terhapus</strong> — di dropdown versi layar
              DPA/Pergeseran, tanggalnya pindah ke bagian <strong>&ldquo;Versi terhapus&rdquo;</strong> dan
              angkanya masih bisa dipulihkan jadi versi baru. Riwayat itu sendiri dibatasi
              {' '}{RIWAYAT_RETENSI} simpanan terakhir per versi.
            </>
          ) : (
            <>
              <strong style={{ color: '#FFFFFF' }}>Catatan:</strong> Hapus versi anggaran hanya bisa dilakukan
              <strong> Super Admin</strong> atau <strong>Admin Staff</strong>. Daftar di bawah tetap bisa Anda lihat.
            </>
          )}
        </div>
      </div>

      {err && (
        <div style={{
          background: '#E24B4A', border: '1px solid #B91C1C',
          borderRadius: 8, padding: '10px 14px', color: '#FFFFFF', fontSize: 12,
        }}>{err}</div>
      )}

      {/* DPA section — boleh hapus semua versi (user bisa re-build via Kode Besar) */}
      <VersiSection
        title="DPA BLUD"
        icon={<FileText size={16} />}
        color="#8B5CF6"
        loading={loading}
        grup={dpaGrup}
        onDelete={(tahun, versi) => {
          const v = dpaList.find(x => x.tahun_anggaran === tahun && x.versi_tanggal === versi)
          if (v) openDeleteDpa(v)
        }}
        bolehHapus={bolehHapus}
      />

      {/* Pergeseran section */}
      <VersiSection
        title="Pergeseran DPA"
        icon={<Shuffle size={16} />}
        color="#EC4899"
        loading={loading}
        grup={pergGrup}
        onDelete={(tahun, versi) => {
          const v = pergList.find(x => x.tahun_anggaran === tahun && x.versi_tanggal === versi)
          if (v) openDeletePerg(v)
        }}
        bolehHapus={bolehHapus}
      />

      {/* Confirm modal — ketik kode random untuk konfirmasi */}
      {target && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => { if (e.target === e.currentTarget && !deleting) closeModal() }}
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,.65)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            zIndex: 200, padding: 16,
          }}>
          <div style={{
            background: '#042C53', border: '1px solid rgba(239,68,68,.45)',
            borderRadius: 12, padding: 20, maxWidth: 460, width: '100%',
            boxShadow: '0 20px 60px rgba(0,0,0,.7)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
              <div style={{
                width: 36, height: 36, borderRadius: 10,
                background: 'rgba(239,68,68,.20)', color: '#FCA5A5',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <AlertTriangle size={18} />
              </div>
              {/* Judul menyebut sasarannya. Ini satu-satunya baris yang pasti
                  dibaca semua orang, jadi di situlah tahun anggaran harus ada. */}
              <h2 style={{ fontWeight: 800, color: '#E6F1FB', fontSize: 15 }}>
                Hapus {target.kind === 'dpa' ? 'DPA BLUD' : 'Pergeseran DPA'} Tahun Anggaran {target.tahun}?
              </h2>
              <button
                onClick={() => !deleting && closeModal()}
                disabled={deleting}
                style={{
                  marginLeft: 'auto', background: 'transparent', border: 'none',
                  color: '#85B7EB', cursor: deleting ? 'not-allowed' : 'pointer', padding: 4,
                }}>
                <X size={18} />
              </button>
            </div>

            <div style={{
              background: 'rgba(0,0,0,.20)', borderRadius: 8, padding: 12, marginBottom: 12,
              fontSize: 12.5, color: '#B5D4F4', lineHeight: 1.6,
            }}>
              <div><strong style={{ color: '#E6F1FB' }}>
                {target.kind === 'dpa' ? 'DPA BLUD' : 'Pergeseran DPA'}
              </strong></div>
              {/* Tahun anggaran dibuat paling besar, tanggal simpan sengaja
                  dikecilkan — kebalikan dari daftar lama yang menebalkan tanggal. */}
              <div style={{ marginTop: 4 }}>Tahun Anggaran:{' '}
                <strong style={{
                  color: '#FBBF24', fontSize: 20, fontWeight: 800,
                  fontFamily: 'var(--font-jetbrains-mono, ui-monospace, monospace)',
                }}>{target.tahun}</strong>
              </div>
              <div>Disimpan: <strong>{formatTanggal(target.versi)}</strong></div>
              <div>Jumlah baris: <strong>{target.baris}</strong></div>
              {target.kind === 'pergeseran' && (
                <div>Mengacu DPA yang disimpan: <strong>{formatTanggal(target.dpaVersi)}</strong></div>
              )}
              {target.kind === 'dpa' && (
                <div style={{ marginTop: 6, color: '#FCA5A5', fontSize: 11.5 }}>
                  ⚠ Rekap Penanggung Jawab untuk versi ini juga akan ikut terhapus.
                </div>
              )}
              {target.kind === 'dpa' && babakDibuang.length > 0 && (
                <div style={{ marginTop: 6, color: '#FCA5A5', fontSize: 11.5 }}>
                  ⚠ Ini versi terakhir DPA Perubahan ke-{babakDibuang.join(', ke-')}. Menghapusnya ikut
                  membatalkan Perubahan itu: pagu tahun {target.tahun} kembali ke versi sebelum Perubahan.
                </div>
              )}
            </div>

            {tertahan ? (
              <TertahanPanel data={tertahan} />
            ) : (
            <>
            {/* Yang diketik adalah TAHUN ANGGARAN, bukan angka acak. Angka acak
                membuktikan "saya tidak salah pencet" — dan itu bukan kesalahan yang
                terjadi. Yang terjadi: tindakan benar, sasaran salah. Satu-satunya
                gesekan yang menolong di situ adalah gesekan yang memaksa
                menyebutkan sasarannya. */}
            <div style={{ marginBottom: 4, fontSize: 12, color: '#B5D4F4', fontWeight: 600 }}>
              Untuk konfirmasi, ketik tahun anggaran yang akan dihapus:
            </div>
            <div style={{
              display: 'flex', alignItems: 'center', gap: 12,
              padding: '12px 14px', borderRadius: 10,
              background: 'rgba(239,68,68,.10)', border: '1px solid rgba(239,68,68,.35)',
              marginBottom: 10,
            }}>
              <code style={{
                fontFamily: 'var(--font-jetbrains-mono, ui-monospace, monospace)',
                fontSize: 22, fontWeight: 800, letterSpacing: '4px',
                color: '#FCA5A5', userSelect: 'none',
                background: 'rgba(0,0,0,.30)', padding: '4px 12px', borderRadius: 6,
                flexShrink: 0,
              }}>{target.tahun}</code>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={4}
                value={tahunDiketik}
                onChange={(e) => setTahunDiketik(e.target.value.replace(/\D/g, ''))}
                disabled={deleting}
                autoFocus
                placeholder="ketik tahunnya"
                style={{
                  flex: 1, fontFamily: 'var(--font-jetbrains-mono, ui-monospace, monospace)',
                  fontSize: 18, fontWeight: 700, letterSpacing: '4px',
                  textAlign: 'center',
                  padding: '8px 10px', borderRadius: 8,
                  background: '#020F1C',
                  border: `1.5px solid ${tahunCocok ? '#10B981' : '#185FA5'}`,
                  color: tahunCocok ? '#6EE7B7' : '#E6F1FB',
                  outline: 'none', transition: 'border-color .15s, color .15s',
                }}
              />
            </div>
            {tahunDiketik.length === 4 && !tahunCocok && (
              <div style={{ fontSize: 11.5, color: '#FCA5A5', marginBottom: 8 }}>
                Bukan tahun ini. Yang akan dihapus tahun anggaran <strong>{target.tahun}</strong> —
                periksa lagi, jangan tertukar dengan tanggal simpannya.
              </div>
            )}

            {/* Kode membuktikan "tidak salah klik"; alasan menjawab "kenapa" —
                dan enam bulan lagi hanya yang kedua yang masih berguna. */}
            <div style={{ marginBottom: 4, fontSize: 12, color: '#B5D4F4', fontWeight: 600 }}>
              Alasan menghapus <span style={{ fontWeight: 400 }}>(minimal 10 karakter, masuk audit log)</span>
            </div>
            <textarea
              rows={2}
              value={alasan}
              onChange={(e) => setAlasan(e.target.value)}
              disabled={deleting}
              placeholder="mis. versi salah simpan, tertukar dengan DPA murni 2027"
              style={{
                width: '100%', padding: '8px 10px', borderRadius: 8, resize: 'vertical',
                background: '#020F1C', border: '1.5px solid #185FA5',
                color: '#E6F1FB', fontSize: 12.5, lineHeight: 1.5, outline: 'none',
                fontFamily: 'inherit',
              }}
            />
            {/* Sisa karakter ditulis, bukan diwarnai: tema terang menimpa warna
                border tiap input lewat aturan global ber-!important, jadi isyarat
                warna di sini tidak akan pernah terlihat. */}
            {!alasanCukup && (
              <div style={{ fontSize: 11.5, color: '#85B7EB', marginTop: 4 }}>
                Kurang {10 - alasan.trim().length} karakter lagi.
              </div>
            )}
            </>
            )}

            <div style={{ display: 'flex', gap: 8, marginTop: 16, justifyContent: 'flex-end' }}>
              <PrimaButton variant="ghost" onClick={closeModal} disabled={deleting}>
                {tertahan ? 'Tutup' : 'Batal'}
              </PrimaButton>
              {!tertahan && (
                <PrimaButton variant="danger" iconLeft={<DeleteIcon size={13} />}
                  onClick={executeDelete} disabled={!tahunCocok || !alasanCukup || deleting}>
                  {deleting ? 'Menghapus...' : 'Hapus Permanen'}
                </PrimaButton>
              )}
            </div>
          </div>
        </div>
      )}

      <style>{`
        @keyframes spin { from { transform: rotate(0); } to { transform: rotate(360deg); } }
        @keyframes fadeInRight { from { opacity: 0; transform: translateX(20px); } to { opacity: 1; transform: translateX(0); } }
      `}</style>
    </div>
  )
}

// ─── Sub: TertahanPanel (T1) ──────────────────────────────────────────────────
const rp = (n: number) => `Rp ${n.toLocaleString('id-ID')}`

function TertahanPanel({ data }: { data: Tertahan }) {
  return (
    <div style={{
      background: 'rgba(239,68,68,.10)', border: '1px solid rgba(239,68,68,.35)',
      borderRadius: 10, padding: 12,
    }}>
      <div style={{ fontSize: 12.5, color: '#FCA5A5', fontWeight: 700, marginBottom: 6 }}>
        Hapus ditahan
      </div>
      <div style={{ fontSize: 12, color: '#E6F1FB', lineHeight: 1.6, marginBottom: data.kode === 'VERSI_TERPAKAI' ? 10 : 0 }}>
        {data.pesan}
      </div>

      {data.kode === 'VERSI_TERPAKAI' && data.detail.length > 0 && (
        <div style={{ maxHeight: 200, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
          {data.detail.map((b) => (
            <div key={b.kode_rekening + b.uraian} style={{
              background: 'rgba(0,0,0,.25)', borderRadius: 8, padding: '7px 10px', fontSize: 11.5,
            }}>
              <div style={{
                color: '#FBBF24', fontWeight: 700,
                fontFamily: 'var(--font-jetbrains-mono, ui-monospace, monospace)',
              }}>{b.kode_rekening}</div>
              <div style={{ color: '#B5D4F4', marginBottom: 3 }}>{b.uraian}</div>
              <div style={{ color: '#E6F1FB' }}>
                {b.hilang ? 'Hilang di versi penerus' : `Pagu jadi ${rp(b.pagu_baru)}`}
                {' · terserap '}
                <strong style={{ fontFamily: 'var(--font-jetbrains-mono, ui-monospace, monospace)' }}>{rp(b.terserap)}</strong>
                {' · minus '}
                <strong style={{ color: '#FCA5A5', fontFamily: 'var(--font-jetbrains-mono, ui-monospace, monospace)' }}>{rp(b.minus)}</strong>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Sub: VersiSection ────────────────────────────────────────────────────────
function VersiSection({ title, icon, color, loading, grup, onDelete, bolehHapus }: {
  title:   string
  icon:    React.ReactNode
  color:   string
  loading: boolean
  grup:    GrupTahun[]
  onDelete: (tahun: number, versi: string) => void
  /** S5 — tombolnya tidak dirender sama sekali, bukan sekadar dinonaktifkan. */
  bolehHapus: boolean
}) {
  const totalVersi = grup.reduce((n, g) => n + g.rows.length, 0)
  return (
    <div style={{ background: '#042C53', border: '1px solid #0C447C', borderRadius: 10, overflow: 'hidden' }}>
      <div style={{
        padding: '10px 16px', display: 'flex', alignItems: 'center', gap: 8,
        borderBottom: '1px solid #0C447C',
        background: `linear-gradient(90deg, ${color}22, transparent)`,
      }}>
        <span style={{ color, display: 'inline-flex' }}>{icon}</span>
        <h2 style={{ fontWeight: 700, fontSize: 13, color: '#E6F1FB' }}>{title}</h2>
        {/* Jumlah tahun ikut disebut: "3 versi" saja pernah berarti 2 tahun
            berbeda, dan tidak ada apa pun di layar yang membocorkannya. */}
        <span style={{ marginLeft: 'auto', fontSize: 11, color: '#85B7EB', fontWeight: 500 }}>
          {loading ? '—' : `${totalVersi} versi · ${grup.length} tahun`}
          {!bolehHapus && ' · hanya bisa dilihat'}
        </span>
      </div>
      {loading ? (
        <div style={{ padding: 40, textAlign: 'center' }}>
          <div className="animate-spin" style={{
            width: 24, height: 24, borderRadius: '50%',
            border: '2px solid rgba(133,183,235,.25)', borderTopColor: '#85B7EB',
            margin: '0 auto',
          }} />
        </div>
      ) : totalVersi === 0 ? (
        <div style={{ padding: '32px 16px', textAlign: 'center', color: '#85B7EB', fontSize: 12 }}>
          Belum ada versi tersimpan
        </div>
      ) : (
        grup.map(g => (
          <div key={g.tahun}>
            {/* Kepala grup: tahun anggaran, sekali dan lantang. Di dalamnya
                tanggal tidak pernah lagi berdiri tanpa tahunnya. */}
            <div style={{
              display: 'flex', alignItems: 'baseline', gap: 8,
              padding: '7px 16px',
              background: 'rgba(12,68,124,.45)',
              borderTop: '1px solid #0C447C', borderBottom: '1px solid #0C447C',
            }}>
              <span style={{
                fontSize: 9.5, fontWeight: 800, letterSpacing: '.8px', color: '#85B7EB',
              }}>TAHUN ANGGARAN</span>
              <span style={{
                fontSize: 16, fontWeight: 800, color: '#E6F1FB',
                fontFamily: 'var(--font-jetbrains-mono, ui-monospace, monospace)',
              }}>{g.tahun}</span>
              <span style={{ marginLeft: 'auto', fontSize: 11, color: '#85B7EB' }}>
                {g.rows.length} versi
              </span>
            </div>

            {g.rows.map((r, i) => (
              <div key={r.key} style={{
                display: 'flex', alignItems: 'center', gap: 12,
                padding: '10px 16px',
                borderBottom: i < g.rows.length - 1 ? '1px solid rgba(12,68,124,.4)' : 'none',
                transition: 'background .12s',
              }}
              onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(12,68,124,.25)'}
              onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#E6F1FB' }}>
                    {/* Kata "Disimpan" yang menghentikan mata membaca tahun di
                        tanggal ini sebagai tahun anggaran. */}
                    <span style={{ fontWeight: 500, color: '#85B7EB' }}>Disimpan </span>
                    {formatTanggal(r.versi)}
                    {r.berlaku && (
                      <span style={{
                        marginLeft: 8, fontSize: 9, fontWeight: 800, letterSpacing: '.4px',
                        padding: '2px 6px', borderRadius: 999,
                        background: '#10B981', color: '#FFFFFF',
                      }}>BERLAKU</span>
                    )}
                  </div>
                  <div style={{ fontSize: 11, color: '#85B7EB', marginTop: 2 }}>{r.meta}</div>
                </div>
                {bolehHapus && (
                <button
                  onClick={() => onDelete(g.tahun, r.versi)}
                  data-tooltip={`Hapus versi ${formatTanggal(r.versi)} — tahun anggaran ${g.tahun}`}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: 6,
                    padding: '6px 12px', borderRadius: 8, fontSize: 11.5, fontWeight: 600,
                    background: 'transparent',
                    border: '1px solid rgba(226,75,74,.4)',
                    color: '#FCA5A5',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    transition: 'all .15s',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = '#E24B4A'
                    e.currentTarget.style.color = '#FFFFFF'
                    e.currentTarget.style.borderColor = '#E24B4A'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'transparent'
                    e.currentTarget.style.color = '#FCA5A5'
                    e.currentTarget.style.borderColor = 'rgba(226,75,74,.4)'
                  }}>
                  <DeleteIcon size={12} /> Hapus
                </button>
                )}
              </div>
            ))}
          </div>
        ))
      )}
    </div>
  )
}

// Tiny inline Settings icon component to avoid extra import
function Settings_Icon() {
  return (
    <div style={{
      width: 36, height: 36, borderRadius: 10,
      background: 'rgba(100,116,139,.20)', color: '#94A3B8',
      display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
    }}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/>
        <circle cx="12" cy="12" r="3"/>
      </svg>
    </div>
  )
}

/**
 * Cadangan JSON ke Google Drive — foto per-simpan DPA/Pergeseran.
 * Konsep: docs/konsep/blud/CONCEPT-blud-cadangan-json.md §4 Tahap 2
 *
 * Bagian terpentingnya BUKAN tombolnya, melainkan baris "Terakhir berhasil".
 * Cadangan basis data di server ini berhenti dua bulan tanpa ada yang sadar,
 * karena satu-satunya tanda hidupnya ada di berkas log yang tidak pernah dibuka.
 * Angkanya dibaca dari kolom penanda tiap foto, bukan dari catatan terpisah yang
 * bisa berbeda pendapat dengan kenyataan.
 */
async function ambilStatusCadangan(): Promise<StatusCadangan | null> {
  try {
    const res = await fetch('/api/blud/cadangan-json', { cache: 'no-store' })
    if (!res.ok) return null
    const json = await res.json()
    return json?.ok ? (json.data as StatusCadangan) : null
  } catch { return null }
}

function CadanganPanel({ bolehCadang }: { bolehCadang: boolean }) {
  const [status, setStatus] = useState<StatusCadangan | null>(null)
  const [jalan, setJalan]   = useState(false)
  const [periksa, setPeriksa] = useState(false)

  useEffect(() => {
    let hidup = true
    ambilStatusCadangan().then((s) => { if (hidup && s) setStatus(s) })
    return () => { hidup = false }
  }, [])

  async function periksaStatusSetelahGagal(sebelum: number | null, pesanServer: string | null) {
    setPeriksa(true)
    try {
      let terakhir: StatusCadangan | null = null
      let acuan = sebelum
      let turun = false
      let samaSetelahTurun = 0
      for (let i = 0; i < 6; i++) {
        await new Promise((r) => setTimeout(r, 2500))
        const s = await ambilStatusCadangan()
        if (!s) continue
        terakhir = s
        if (s.belum === 0) break
        if (acuan === null) { acuan = s.belum; continue }
        if (s.belum < acuan) { turun = true; acuan = s.belum; samaSetelahTurun = 0 }
        else if (turun && s.belum === acuan) {
          samaSetelahTurun++
          if (samaSetelahTurun >= 2) break
        }
      }
      if (terakhir) setStatus(terakhir)
      const awal = sebelum ?? terakhir?.belum ?? 0
      const naik = terakhir ? Math.max(0, awal - terakhir.belum) : 0
      if (naik > 0) {
        if (terakhir!.belum === 0) toast.success(`${naik} berkas naik ke Drive. Semua sudah tercadang.`)
        else toast.warning(`${naik} berkas naik ke Drive, tetapi masih ada ${terakhir!.belum} belum naik — cek lagi sebentar lagi atau tekan Cadangkan sekarang.`, { duration: 9000 })
      } else if (terakhir && terakhir.belum === 0) {
        toast.success('Semua sudah ada di Drive — tidak ada yang perlu diunggah.')
      } else if (pesanServer) {
        toast.warning(`${pesanServer} Status cadangan sudah diperiksa ulang.`, { duration: 9000 })
      } else {
        toast.warning('Jawaban server belum diterima. Status cadangan sudah diperiksa ulang — proses mungkin masih berjalan, cek lagi beberapa saat lagi.', { duration: 9000 })
      }
    } finally { setPeriksa(false) }
  }

  async function cadangkan() {
    if (jalan) return
    setJalan(true)
    try {
      const segar = await ambilStatusCadangan()
      const awal = segar ?? status
      const sebelum = awal?.belum ?? null
      if (awal) setStatus(awal)

      let res: Response
      try {
        res = await fetch('/api/blud/cadangan-json', { method: 'POST' })
      } catch {
        await periksaStatusSetelahGagal(sebelum, null)
        return
      }

      let json: { ok?: boolean; data?: unknown; error?: unknown } | null = null
      try { json = await res.json() } catch { json = null }

      if (res.ok && json?.ok) {
        const h = json.data as StatusCadangan & { diunggah: number; gagal: number; pesan: string | null }
        setStatus(h)
        if (h.gagal > 0) {
          toast.warning(`${h.diunggah} berkas naik, ${h.gagal} gagal — ${h.pesan ?? 'sebabnya tidak diketahui'}.`, { duration: 9000 })
        } else if (h.diunggah === 0) {
          if (h.belum === 0) toast.success('Semua sudah ada di Drive — tidak ada yang perlu diunggah.')
          else toast.warning(h.pesan ?? 'Tidak ada yang diunggah.', { duration: 9000 })
        } else {
          // Sisa disebut supaya orangnya tahu harus menekan lagi, bukan mengira beres.
          toast.success(`${h.diunggah} berkas naik ke Drive.${h.belum > 0 ? ` Masih ada ${h.belum} yang belum naik — tekan lagi.` : ''}`)
        }
        return
      }

      const pesanServer = typeof json?.error === 'string' ? json.error : null
      if (res.status < 500 && pesanServer) { toast.error(pesanServer); return }
      await periksaStatusSetelahGagal(sebelum, pesanServer)
    } finally { setJalan(false) }
  }

  const belumSiap = status && !status.aktif

  return (
    <div style={{
      background: '#042C53', border: '1px solid #0C447C', borderRadius: 10,
      padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
    }}>
      <UploadCloud size={16} color="#85B7EB" style={{ flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 220 }}>
        <div style={{ fontWeight: 800, fontSize: 13, color: '#E6F1FB', marginBottom: 2 }}>
          Cadangan ke Google Drive
        </div>
        <div style={{ fontSize: 11.5, color: '#85B7EB' }}>
          {belumSiap
            ? 'Folder Drive-nya belum dikonfigurasi di server.'
            : status
              ? <>
                  {/* "Aman sampai", bukan "terakhir berhasil": angkanya waktu SIMPAN foto
                      terbaru yang sudah naik, bukan waktu unggahnya. Karena unggahan
                      dikerjakan dari yang paling tua, kalimat itu benar apa adanya —
                      dan ia menjawab pertanyaan yang sebenarnya, "sejauh mana saya
                      terlindungi", bukan "jam berapa mesinnya jalan". */}
                  Aman sampai: <strong style={{ color: '#E6F1FB' }}>
                    {status.terakhir ? formatTanggal(status.terakhir.slice(0, 10)) + ' ' + status.terakhir.slice(11, 16) : 'belum ada yang naik'}
                  </strong>
                  {' · '}{status.sudah} sudah di Drive
                  {status.belum > 0 && <> · <strong style={{ color: '#FCD34D' }}>{status.belum} belum naik</strong></>}
                </>
              : 'Memuat…'}
        </div>
      </div>
      {bolehCadang && (
        <PrimaButton variant="success" iconLeft={<UploadCloud size={13} />}
          onClick={cadangkan} disabled={jalan || !!belumSiap}
          data-tooltip={belumSiap ? 'Folder Drive belum diatur di .env (GOOGLE_DRIVE_FOLDER_ID_ROOT atau _BLUD_JSON)' : 'Unggah simpanan yang belum naik ke Drive'}>
          {jalan ? (periksa ? 'Memeriksa…' : 'Mengunggah…') : 'Cadangkan sekarang'}
        </PrimaButton>
      )}
    </div>
  )
}
