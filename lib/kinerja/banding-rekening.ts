// lib/kinerja/banding-rekening.ts — berapa baris Rekening di layar yang belum tersimpan.
//
// Dipakai pengingat "belum tersimpan" shell E-Anggaran. Tab Rekening berhenti di FORM:
// Import, Tambah, Edit, Hapus, dan Pulihkan hanya mengubah layar sampai Simpan ditekan.
// Tanpa pembanding ini, pindah tab / ganti sumber / ganti tahun membuang isian diam-diam
// (hasil impor 15 baris misalnya). MURNI — aman dipakai di layar 'use client'.

export interface BarisRekeningBanding {
  uraian?:          string | null
  uraian_ssk?:      string | null
  sumber_anggaran?: string | null
  program?:         string | null
  kegiatan?:        string | null
  subkegiatan?:     string | null
  kelompok_rekening_id?: number | null
  volume?:          number | null
  satuan?:          string | null
  harga_satuan?:    number | null
  jumlah?:          number | null
  jumlah_manual?:   boolean | null
}

/** Kolom yang diketik/diimpor orang. `id` diabaikan — server memberinya ulang tiap Simpan. */
function sidik(r: BarisRekeningBanding): string {
  return JSON.stringify([
    String(r.uraian ?? ''), String(r.uraian_ssk ?? ''), String(r.sumber_anggaran ?? ''),
    String(r.program ?? ''), String(r.kegiatan ?? ''), String(r.subkegiatan ?? ''),
    r.kelompok_rekening_id ?? null, r.volume ?? null, String(r.satuan ?? ''),
    r.harga_satuan ?? null, r.jumlah ?? null, r.jumlah_manual === true,
  ])
}

/**
 * Jumlah baris yang berbeda dari isi tersimpan. Dicocokkan sebagai himpunan-ganda, bukan
 * per posisi: menyisipkan satu baris di tengah tidak boleh terbaca "semua baris sesudahnya
 * berubah". Baris yang disunting = satu sidik hilang + satu sidik baru → dihitung satu.
 */
export function jumlahRekeningBerubah(
  dasar: readonly BarisRekeningBanding[],
  layar: readonly BarisRekeningBanding[],
): number {
  const sisa = new Map<string, number>()
  for (const r of dasar) { const s = sidik(r); sisa.set(s, (sisa.get(s) ?? 0) + 1) }
  let baru = 0
  for (const r of layar) {
    const s = sidik(r)
    const n = sisa.get(s) ?? 0
    if (n > 0) sisa.set(s, n - 1)
    else baru++
  }
  let hilang = 0
  for (const n of sisa.values()) hilang += n
  return Math.max(baru, hilang)
}
