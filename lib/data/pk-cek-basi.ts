// lib/data/pk-cek-basi.ts — deteksi data sumber Buat otomatis sudah berubah sebelum Simpan.
// Mengembalikan sidik terbaru bila berbeda; route yang memutuskan 409 PK_DATA_BASI.

import { sidikTerkiniBuatOtomatis } from '@/lib/data/pk-buat-otomatis'

export async function sidikBerbedaBuatOtomatis(d: {
  tahun: string | number
  unit_pertama: string
  jenis_pk: 'MURNI' | 'PERUBAHAN'
  sidik_buat_otomatis?: string
  konfirmasi_data_basi?: boolean
}): Promise<{ sidik_baru: string } | null> {
  if (!d.sidik_buat_otomatis || d.konfirmasi_data_basi) return null
  const sidikBaru = await sidikTerkiniBuatOtomatis({
    tahun: Number(d.tahun),
    unit: d.unit_pertama,
    jenis_pk: d.jenis_pk,
  })
  return sidikBaru === d.sidik_buat_otomatis ? null : { sidik_baru: sidikBaru }
}

export const PESAN_DATA_BASI =
  'Data sumber (Renaksi, Master Program/Sasaran, PJ, pejabat, atau BLUD) sudah berubah sejak pratinjau dibuat. '
  + 'Muat ulang pratinjau agar dokumen memakai data terbaru, atau tetap simpan data lama bila memang disengaja.'
