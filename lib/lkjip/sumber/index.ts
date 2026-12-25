// lib/lkjip/sumber/index.ts — daftar sumber tabel tertaut LKJIP.
// Menambah sumber = satu berkas penghubung + satu entri di sini (pola penyedia RIMA).

import type { HasilTarik, Tautan } from '../tautan';
import type { AmbilJson } from './umum';
import { setelanKinerjaRekap, tarikKinerjaRekap, judulKinerjaRekap, KOLOM_BAWAAN_KINERJA, kolomKinerjaRekap } from './kinerja-rekap';
import { setelanKinerjaLaporan, tarikKinerjaLaporan, kolomBawaanLaporan, kolomLaporan } from './kinerja-laporan';
import { setelanKinerjaDetail, tarikKinerjaDetail, KOLOM_KINERJA_DETAIL, KOLOM_BAWAAN_DETAIL } from './kinerja-detail';
import { setelanRenaksiCetak, tarikRenaksiCetak, KOLOM_BAWAAN_RENAKSI, kolomRenaksi } from './renaksi-cetak';
import { setelanPk, tarikPk, kolomPk, kolomBawaanPk } from './pk';
import { setelanIki, tarikIki, kolomIki, KOLOM_BAWAAN_IKI } from './iki';
import { setelanIkiRekap, tarikIkiRekap, kolomIkiRekap, KOLOM_BAWAAN_IKI_REKAP } from './iki-rekap';
import { setelanRenaksiRab, tarikRenaksiRab, KOLOM_RENAKSI_RAB, KOLOM_BAWAAN_RENAKSI_RAB } from './renaksi-rab';
import { setelanBludRealisasi, tarikBludRealisasi, kolomBlud, kolomBawaanBlud } from './blud-realisasi';
import type { KolomSumber } from '../tautan';
import { setelanKinerjaKelompok, tarikKinerjaKelompok, kolomKinerjaKelompok, KOLOM_BAWAAN_KINERJA_KELOMPOK } from './kinerja-kelompok';

export type IdSumber = Tautan['sumber'];

export interface SumberTabel {
  id:          IdSumber;
  label:       string;
  modul:       string;
  /** Normalisasi setelan tersimpan (masukan bisa dari payload lama/rusak). */
  setelan:     (raw: unknown, tahunDokumen: number) => Record<string, unknown>;
  tarik:       (setelan: Record<string, unknown>, ambil: AmbilJson, tahunDokumen: number) => Promise<HasilTarik>;
  /** Kolom yang tersedia tanpa perlu menarik data — untuk pemetaan sebelum pratinjau. Bisa bergantung setelan. */
  kolom:       (setelan?: Record<string, unknown>) => KolomSumber[];
  /** Pemetaan bawaan tabel baru (kunci kolom sumber). */
  kolomBawaan: (setelan?: Record<string, unknown>) => string[];
  /** Judul tabel otomatis dari setelan tersimpan — pembanding judul yang belum disunting manual saat Perbarui. */
  judulOtomatis?: (setelan: Record<string, unknown>, tahunDokumen: number) => string;
}

export const DAFTAR_SUMBER: Record<IdSumber, SumberTabel> = {
  'kinerja-kelompok': {
    id: 'kinerja-kelompok',
    label: 'E-Anggaran · Kelompok Belanja',
    modul: 'E-Anggaran',
    setelan: (raw, tahun) => ({ ...setelanKinerjaKelompok(raw, tahun) }),
    tarik: (s, ambil, tahun) => tarikKinerjaKelompok(setelanKinerjaKelompok(s, tahun), ambil),
    kolom: s => kolomKinerjaKelompok(setelanKinerjaKelompok(s, 0)),
    kolomBawaan: () => KOLOM_BAWAAN_KINERJA_KELOMPOK,
  },
  'kinerja-rekap': {
    id: 'kinerja-rekap',
    label: 'E-Anggaran · Rekap Semua Sumber',
    modul: 'E-Anggaran',
    setelan: (raw, tahun) => ({ ...setelanKinerjaRekap(raw, tahun) }),
    tarik: (s, ambil, tahun) => tarikKinerjaRekap(setelanKinerjaRekap(s, tahun), ambil),
    kolom: s => kolomKinerjaRekap(setelanKinerjaRekap(s, 0)),
    kolomBawaan: () => KOLOM_BAWAAN_KINERJA,
    judulOtomatis: (raw, tahun) => {
      const s = setelanKinerjaRekap(raw, tahun);
      return judulKinerjaRekap(s, s.kelompokRekening ?? null);
    },
  },
  'kinerja-laporan': {
    id: 'kinerja-laporan',
    label: 'E-Anggaran · Laporan per Sumber Dana',
    modul: 'E-Anggaran',
    setelan: (raw, tahun) => ({ ...setelanKinerjaLaporan(raw, tahun) }),
    tarik: (s, ambil, tahun) => tarikKinerjaLaporan(setelanKinerjaLaporan(s, tahun), ambil),
    kolom: s => kolomLaporan(s),
    kolomBawaan: s => kolomBawaanLaporan(s),
  },
  'kinerja-detail': {
    id: 'kinerja-detail',
    label: 'E-Anggaran · Cetak Detail per Sumber',
    modul: 'E-Anggaran',
    setelan: (raw, tahun) => ({ ...setelanKinerjaDetail(raw, tahun) }),
    tarik: (s, ambil, tahun) => tarikKinerjaDetail(setelanKinerjaDetail(s, tahun), ambil),
    kolom: () => KOLOM_KINERJA_DETAIL,
    kolomBawaan: () => KOLOM_BAWAAN_DETAIL,
  },
  'renaksi-cetak': {
    id: 'renaksi-cetak',
    label: 'Renaksi · Cetak (Target & Realisasi Indikator)',
    modul: 'Rencana Aksi',
    setelan: (raw, tahun) => ({ ...setelanRenaksiCetak(raw, tahun) }),
    tarik: (s, ambil, tahun) => tarikRenaksiCetak(setelanRenaksiCetak(s, tahun), ambil),
    kolom: s => kolomRenaksi(s),
    kolomBawaan: () => KOLOM_BAWAAN_RENAKSI,
  },
  'renaksi-rab': {
    id: 'renaksi-rab',
    label: 'Renaksi · RAB Sub Kegiatan',
    modul: 'Rencana Aksi',
    setelan: (raw, tahun) => ({ ...setelanRenaksiRab(raw, tahun) }),
    tarik: (s, ambil, tahun) => tarikRenaksiRab(setelanRenaksiRab(s, tahun), ambil),
    kolom: () => KOLOM_RENAKSI_RAB,
    kolomBawaan: () => KOLOM_BAWAAN_RENAKSI_RAB,
  },
  'blud-realisasi': {
    id: 'blud-realisasi',
    label: 'BLUD · Realisasi Anggaran',
    modul: 'BLUD Realisasi',
    setelan: (raw, tahun) => ({ ...setelanBludRealisasi(raw, tahun) }),
    tarik: (s, ambil, tahun) => tarikBludRealisasi(setelanBludRealisasi(s, tahun), ambil),
    kolom: s => kolomBlud(s),
    kolomBawaan: s => kolomBawaanBlud(s),
  },
  'pk': {
    id: 'pk',
    label: 'PK · Perjanjian Kinerja',
    modul: 'Perjanjian Kinerja',
    setelan: (raw, tahun) => ({ ...setelanPk(raw, tahun) }),
    tarik: (s, ambil, tahun) => tarikPk(setelanPk(s, tahun), ambil),
    kolom: s => kolomPk(s),
    kolomBawaan: s => kolomBawaanPk(s),
  },
  'iki': {
    id: 'iki',
    label: 'IKI · Indikator Kinerja Individu',
    modul: 'IKI',
    setelan: (raw, tahun) => ({ ...setelanIki(raw, tahun) }),
    tarik: (s, ambil, tahun) => tarikIki(setelanIki(s, tahun), ambil),
    kolom: () => kolomIki(),
    kolomBawaan: () => KOLOM_BAWAAN_IKI,
  },
  'iki-rekap': {
    id: 'iki-rekap',
    label: 'IKI · Rekap per Unit',
    modul: 'IKI',
    setelan: (raw, tahun) => ({ ...setelanIkiRekap(raw, tahun) }),
    tarik: (s, ambil, tahun) => tarikIkiRekap(setelanIkiRekap(s, tahun), ambil),
    kolom: () => kolomIkiRekap(),
    kolomBawaan: () => KOLOM_BAWAAN_IKI_REKAP,
  },
};

export const URUTAN_SUMBER: IdSumber[] = ['kinerja-rekap', 'kinerja-kelompok', 'kinerja-laporan', 'kinerja-detail', 'renaksi-cetak', 'renaksi-rab', 'blud-realisasi', 'pk', 'iki', 'iki-rekap'];
