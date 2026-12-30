// lib/admin/migrasi-wajib.ts — migrasi yang WAJIB jalan sebelum kodenya dipasang, dan tanda bahwa ia sudah jalan
// (Pusat Kendali K3). Konsep: docs/konsep/sistem/CONCEPT-pusat-kendali.md §2.1 K3.
//
// BERKAS DAUN & MURNI. Menggantikan kebiasaan menulis `cek-migrasi-<tanggal>.sql` per rilis — daftar tangan yang
// tertinggal sehari (drive_laporan). Uji `test-pusat-kendali-tahap3` memastikan: tiap migrasi yang di CLAUDE.md
// ditandai WAJIB ada di sini, berkasnya ada, dan tiap penanda memang dibuat berkas itu & tertulis di skema acuan.
//
// Penanda = objek yang DIBUAT/DIUBAH migrasi itu. Pilih yang paling akhir di berkas: kalau migrasi berhenti di
// tengah, penanda terakhir yang tidak ada.

export type Penanda =
  | { tabel: string; kolom?: undefined; indeks?: undefined }
  | { tabel: string; kolom: string; tipeMemuat?: string; bolehNull?: boolean; indeks?: undefined }
  | { tabel: string; indeks: string; kolom?: undefined };

export interface MigrasiWajib { berkas: string; penanda: readonly Penanda[] }

export const MIGRASI_WAJIB: readonly MigrasiWajib[] = [
  { berkas: 'migration-kinerja-uq-versi.sql', penanda: [{ tabel: 'kinerja_ssk', indeks: 'uq_ks_canonical_versi' }] },
  { berkas: 'migration-kinerja-bulan-tutup.sql', penanda: [{ tabel: 'kinerja_bulan_tutup' }] },
  { berkas: 'migration-renaksi-ganti-nama.sql', penanda: [{ tabel: 'renaksi_ganti_nama' }] },
  { berkas: 'migration-kinerja-master-asal.sql', penanda: [{ tabel: 'kinerja_master', kolom: 'asal' }] },
  { berkas: 'migration-pk-asal.sql', penanda: [{ tabel: 'pk_program', kolom: 'asal' }, { tabel: 'pk_sasaran', kolom: 'asal' }] },
  { berkas: 'migration-renaksi-pindah-induk.sql', penanda: [{ tabel: 'renaksi_ganti_nama', kolom: 'induk_baru' }] },
  { berkas: 'migration-renaksi-induk-indikator.sql', penanda: [{ tabel: 'rencana_aksi', kolom: 'induk_indikator_id' }] },
  { berkas: 'migration-kinerja-tutup-per-versi.sql', penanda: [{ tabel: 'kinerja_bulan_tutup', kolom: 'versi_seq' }, { tabel: 'kinerja_realisasi_foto_baris' }] },
  { berkas: 'migration-kinerja-pendapatan-perubahan.sql', penanda: [{ tabel: 'kinerja_pendapatan_real', kolom: 'target_perubahan' }] },
  { berkas: 'migration-blud-dpa-perubahan.sql', penanda: [{ tabel: 'dpa_blud', kolom: 'vol_sebelum' }, { tabel: 'blud_dpa_perubahan' }] },
  { berkas: 'migration-drive-arsip-asal.sql', penanda: [{ tabel: 'drive_arsip', kolom: 'asal_file_id' }] },
  { berkas: 'migration-drive-arsip-folder.sql', penanda: [{ tabel: 'drive_folder_catatan' }, { tabel: 'drive_arsip', kolom: 'folder_kunci' }] },
  { berkas: 'migration-drive-laporan.sql', penanda: [{ tabel: 'drive_laporan' }] },
  { berkas: 'migration-pk-satuan.sql', penanda: [{ tabel: 'pk_dokumen_lampiran', kolom: 'satuan' }, { tabel: 'pk_dokumen_lampiran', kolom: 'uraian', tipeMemuat: 'varchar(500)' }] },
  { berkas: 'migration-bba-referensi-bukti.sql', penanda: [{ tabel: 'bba_referensi_harga' }, { tabel: 'bba_lampiran' }] },
  { berkas: 'migration-bba-barang-proses.sql', penanda: [{ tabel: 'bba_barang' }, { tabel: 'buku_besar_aset', kolom: 'barang_id' }] },
  { berkas: 'migration-bba-eksisting.sql', penanda: [{ tabel: 'bba_lokasi' }, { tabel: 'bba_eksisting' }] },
  { berkas: 'migration-bba-aset.sql', penanda: [{ tabel: 'bba_aset' }, { tabel: 'bba_aset_riwayat' }] },
  { berkas: 'migration-bba-ruang.sql', penanda: [{ tabel: 'bba_lokasi', kolom: 'gedung_aset_id' }] },
  { berkas: 'migration-bba-rencana.sql', penanda: [{ tabel: 'bba_rencana_aset' }, { tabel: 'bba_referensi_harga', kolom: 'merk_tipe' }] },
  { berkas: 'migration-bba-penerimaan.sql', penanda: [{ tabel: 'bba_penerimaan' }, { tabel: 'bba_aset', kolom: 'penerimaan_id' }] },
  { berkas: 'migration-bba-koreksi.sql', penanda: [{ tabel: 'bba_aset_riwayat', kolom: 'jenis', tipeMemuat: "'batal_hapus'" }] },
  { berkas: 'migration-bba-penawaran.sql', penanda: [{ tabel: 'bba_penawaran_item' }, { tabel: 'bba_referensi_harga', kolom: 'penawaran_item_id' }] },
  { berkas: 'migration-bba-penawaran-matriks.sql', penanda: [{ tabel: 'bba_penawaran', kolom: 'jenis_surat' }, { tabel: 'bba_penawaran_item', kolom: 'merk' }] },
  { berkas: 'migration-bba-penawaran-master.sql', penanda: [{ tabel: 'bba_penawaran', kolom: 'pic_nama' }, { tabel: 'bba_penawaran_lampiran' }] },
  { berkas: 'migration-bba-drive-potret.sql', penanda: [{ tabel: 'bba_drive_potret' }] },
  { berkas: 'migration-bba-master-kategori.sql', penanda: [{ tabel: 'bba_kategori_induk' }, { tabel: 'bba_kelompok_kib' }, { tabel: 'bba_barang', kolom: 'kategori_id' }] },
  { berkas: 'migration-bba-sub-kelompok.sql', penanda: [{ tabel: 'bba_kelompok_kib', kolom: 'induk_id' }] },
  { berkas: 'migration-renaksi-realisasi-null.sql', penanda: [{ tabel: 'rencana_aksi', kolom: 'q4_realisasi', bolehNull: true }] },
  { berkas: 'migration-lkjip-versi-pdf.sql', penanda: [{ tabel: 'lkjip_versi', kolom: 'pdf_file_id' }] },
  { berkas: 'migration-renaksi-pagu-sumber.sql', penanda: [{ tabel: 'rencana_aksi_pagu' }, { tabel: 'renaksi_pagu_perubahan' }] },
  { berkas: 'migration-iki-custom.sql', penanda: [{ tabel: 'iki_dokumen', kolom: 'varian', tipeMemuat: "'custom'" }, { tabel: 'iki_templat' }] },
  { berkas: 'migration-audit-email-lebar.sql', penanda: [{ tabel: 'audit_log', kolom: 'event_type', tipeMemuat: 'varchar(64)' }, { tabel: 'email_log', kolom: 'status', tipeMemuat: "'skipped_no_provider'" }] },
  { berkas: 'migration-penjaga-insiden.sql', penanda: [{ tabel: 'penjaga_insiden' }, { tabel: 'audit_log', indeks: 'idx_audit_log_event_waktu' }] },
  { berkas: 'migration-blokir-ip.sql', penanda: [{ tabel: 'ip_blokir' }] },
  { berkas: 'migration-penjaga-tindakan.sql', penanda: [{ tabel: 'penjaga_tindakan' }] },
  { berkas: 'migration-users-email-opsional.sql', penanda: [{ tabel: 'users', kolom: 'email', bolehNull: true }] },
  { berkas: 'migration-renaksi-rab.sql', penanda: [{ tabel: 'renaksi_rab' }, { tabel: 'renaksi_rab_baris' }] },
  { berkas: 'migration-renaksi-rab-uid-tingkat.sql', penanda: [{ tabel: 'renaksi_rab_baris', kolom: 'uid' }, { tabel: 'renaksi_rab_baris', kolom: 'tingkat' }, { tabel: 'renaksi_rab_baris', indeks: 'uq_rab_baris_uid' }] },
  { berkas: 'migration-kinerja-indikator-renaksi.sql', penanda: [{ tabel: 'kinerja_master', kolom: 'renaksi_indikator_id', bolehNull: true }] },
  { berkas: 'migration-pk-lampiran-renaksi.sql', penanda: [{ tabel: 'pk_dokumen_lampiran', kolom: 'renaksi_id', bolehNull: true }, { tabel: 'pk_dokumen_lampiran', indeks: 'idx_pk_lampiran_renaksi' }] },
  { berkas: 'migration-kinerja-kelompok-belanja.sql', penanda: [{ tabel: 'kinerja_kelompok_belanja' }, { tabel: 'kinerja_ssk', kolom: 'kelompok_belanja_id', bolehNull: true }, { tabel: 'kinerja_ssk', indeks: 'idx_ks_kelompok_belanja' }] },
  { berkas: 'migration-admin-passphrase.sql', penanda: [{ tabel: 'admin_passphrase' }] },
  { berkas: 'migration-kinerja-kelompok-rekening.sql', penanda: [{ tabel: 'kinerja_kelompok_rekening' }, { tabel: 'kinerja_kelompok_rekening', indeks: 'idx_kkr_tahun_sumber' }] },
  { berkas: 'migration-kinerja-rekening-angka.sql', penanda: [{ tabel: 'kinerja_rekening', kolom: 'kelompok_rekening_id', bolehNull: true }, { tabel: 'kinerja_rekening', indeks: 'idx_kr_kelompok_rekening' }] },
  { berkas: 'migration-kinerja-ssk-angka.sql', penanda: [{ tabel: 'kinerja_ssk', kolom: 'kelompok_rekening_id', bolehNull: true }, { tabel: 'kinerja_ssk', indeks: 'idx_ks_kelompok_rekening' }] },
  { berkas: 'migration-044-kinerja-sumber-dinamis.sql', penanda: [{ tabel: 'kinerja_sumber' }, { tabel: 'kinerja_realisasi_foto', kolom: 'sumber', tipeMemuat: 'varchar(30)' }, { tabel: 'kinerja_realisasi_foto_baris', kolom: 'sumber', tipeMemuat: 'varchar(30)' }] },
  { berkas: 'migration-045-renaksi-pj.sql', penanda: [{ tabel: 'renaksi_pj' }, { tabel: 'rencana_aksi', kolom: 'pj_id', bolehNull: true }, { tabel: 'rencana_aksi', indeks: 'idx_ra_pj' }] },
];

/** Hasil `information_schema` untuk skema yang sedang dipakai. Kunci kolom/indeks = 'tabel.nama', huruf kecil. */
export interface FaktaSkema {
  tabel: ReadonlySet<string>;
  kolom: ReadonlyMap<string, { tipe: string; bolehNull: boolean }>;
  indeks: ReadonlySet<string>;
}

export function teksPenanda(p: Penanda): string {
  if (p.indeks) return `indeks ${p.tabel}.${p.indeks}`;
  if (p.kolom) return `kolom ${p.tabel}.${p.kolom}${p.tipeMemuat ? ` (${p.tipeMemuat})` : ''}${p.bolehNull ? ' boleh kosong' : ''}`;
  return `tabel ${p.tabel}`;
}

export function penandaAda(p: Penanda, f: FaktaSkema): boolean {
  const t = p.tabel.toLowerCase();
  if (p.indeks) return f.indeks.has(`${t}.${p.indeks.toLowerCase()}`);
  if (p.kolom) {
    const k = f.kolom.get(`${t}.${p.kolom.toLowerCase()}`);
    if (!k) return false;
    if (p.tipeMemuat && !k.tipe.toLowerCase().includes(p.tipeMemuat.toLowerCase())) return false;
    if (p.bolehNull && !k.bolehNull) return false;
    return true;
  }
  return f.tabel.has(t);
}

/** Migrasi yang belum jalan beserta penanda yang tidak ditemukan. Urutan = urutan daftar. */
export function migrasiBelumJalan(f: FaktaSkema, daftar: readonly MigrasiWajib[] = MIGRASI_WAJIB): { berkas: string; hilang: string[] }[] {
  const out: { berkas: string; hilang: string[] }[] = [];
  for (const m of daftar) {
    const hilang = m.penanda.filter((p) => !penandaAda(p, f)).map(teksPenanda);
    if (hilang.length) out.push({ berkas: m.berkas, hilang });
  }
  return out;
}

/** Tabel yang perlu dibaca dari `information_schema` (memperkecil kueri). */
export function tabelPenanda(daftar: readonly MigrasiWajib[] = MIGRASI_WAJIB): string[] {
  return [...new Set(daftar.flatMap((m) => m.penanda.map((p) => p.tabel.toLowerCase())))];
}
