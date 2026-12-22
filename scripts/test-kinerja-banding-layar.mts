#!/usr/bin/env npx tsx
// scripts/test-kinerja-banding-layar.mts — pembanding "belum tersimpan" tab Rekening & Pendapatan/CRR.
// Jalankan: npx tsx scripts/test-kinerja-banding-layar.mts
import { jumlahRekeningBerubah } from '../lib/kinerja/banding-rekening'
import { jumlahPendapatanBerubah, jumlahCrrBerubah } from '../lib/kinerja/banding-pendapatan'

let lulus = 0
const gagal: string[] = []
function ok(nama: string, syarat: unknown, ket = '') {
  if (syarat) { lulus++; console.log(`  ok  ${nama}`) }
  else { gagal.push(nama); console.log(`FAIL  ${nama}${ket ? ' — ' + ket : ''}`) }
}

// ── Rekening ─────────────────────────────────────────────────────────────────
const R = (uraian: string) => ({
  uraian, uraian_ssk: 'Belanja Gaji', sumber_anggaran: 'APBD', program: 'P', kegiatan: 'K', subkegiatan: 'S',
})
const dasarRek = [R('Gaji Jan'), R('Gaji Feb'), R('Gaji Mar')]
ok('R1 isi sama = 0', jumlahRekeningBerubah(dasarRek, dasarRek.map(r => ({ ...r }))) === 0)
ok('R2 hasil impor 15 baris baru terhitung 15', jumlahRekeningBerubah(dasarRek, Array.from({ length: 15 }, (_, i) => R(`Baru ${i}`))) === 15)
ok('R3 id diabaikan (server memberi ulang id)', jumlahRekeningBerubah(dasarRek, dasarRek.map((r, i) => ({ ...r, id: i + 100 } as never))) === 0)
ok('R4 satu baris disunting = 1', jumlahRekeningBerubah(dasarRek, [R('Gaji Jan'), R('Gaji Feb'), R('Gaji Mar 2')]) === 1)
ok('R5 satu baris dihapus = 1', jumlahRekeningBerubah(dasarRek, [dasarRek[0], dasarRek[2]]) === 1)
ok('R6 sisip di tengah tidak menghitung semua sesudahnya',
  jumlahRekeningBerubah(dasarRek, [R('Gaji Jan'), R('Sisipan'), R('Gaji Feb'), R('Gaji Mar')]) === 1)

// ── Pendapatan ───────────────────────────────────────────────────────────────
const BULAN = Array.from({ length: 12 }, (_, i) => i + 1)
const P = (realisasi = 0) => BULAN.map((_, i) => ({ target: 10_000_000, target_perubahan: null as number | null, realisasi: i === 1 ? realisasi : 0 }))
const dasarPend = P(5_000_000)
ok('P1 isi sama = 0', jumlahPendapatanBerubah(dasarPend, P(5_000_000)) === 0)
ok('P2 ganti satu realisasi = 1 bulan', jumlahPendapatanBerubah(dasarPend, P(7_000_000)) === 1)
ok('P3 ganti target satu bulan = 1 bulan',
  jumlahPendapatanBerubah(dasarPend, dasarPend.map((r, i) => i === 5 ? { ...r, target: 12_000_000 } : r)) === 1)
ok('P4 isi Target Perubahan (null -> angka) terdeteksi',
  jumlahPendapatanBerubah(dasarPend, dasarPend.map(r => ({ ...r, target_perubahan: 10_000_000 }))) === 12)
ok('P5 angka nol yang sah beda dari null',
  jumlahPendapatanBerubah([{ target: 1, target_perubahan: 0, realisasi: 0 }], [{ target: 1, target_perubahan: null, realisasi: 0 }]) === 1)
ok('P6 nilai string dari desimal server dibandingkan sebagai angka',
  jumlahPendapatanBerubah([{ target: '1000.00', realisasi: '0.00' }], [{ target: 1000, realisasi: 0 }]) === 0)

// ── CRR ──────────────────────────────────────────────────────────────────────
const C = (blud = 0, daerah = 0) => BULAN.map((_, i) => ({ belanja_blud: i === 0 ? blud : 0, belanja_daerah: i === 0 ? daerah : 0 }))
const dasarCrr = C(1_000_000, 2_000_000)
ok('C1 isi sama = 0', jumlahCrrBerubah(dasarCrr, C(1_000_000, 2_000_000)) === 0)
ok('C2 ubah belanja satu bulan = 1', jumlahCrrBerubah(dasarCrr, C(1_500_000, 2_000_000)) === 1)

console.log(`\n${gagal.length === 0 ? 'LULUS' : 'GAGAL'}: ${lulus} lulus, ${gagal.length} gagal`)
process.exit(gagal.length === 0 ? 0 : 1)
