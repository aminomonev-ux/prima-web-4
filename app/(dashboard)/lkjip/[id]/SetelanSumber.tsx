'use client';
// Isian sumber + setelan untuk modal Tabel dari Modul DAN modal Angka dari Modul — satu bentuk
// setelan per sumber, supaya dua modal tidak bisa berbeda pendapat soal setelan yang sama (L78).

import { useEffect, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { promptDialog } from '@/components/ui/ConfirmDialog';
import { fetchJson } from '@/lib/shared/api';
import { DAFTAR_SUMBER, URUTAN_SUMBER, type IdSumber } from '@/lib/lkjip/sumber';
import { LABEL_KEDALAMAN, TINGKAT_INDIKATOR, LABEL_TINGKAT_INDIKATOR } from '@/lib/lkjip/sumber/kinerja-rekap';
import { JENIS_KELOMPOK_BELANJA, LABEL_JENIS_KELOMPOK_BELANJA } from '@/lib/kinerja/kelompok-belanja';
import {
  LABEL_LEVEL, LABEL_MODE_RENAKSI, TAHUN_RENAKSI_MIN, TAHUN_RENAKSI_MAKS, type PilihanFokus,
} from '@/lib/lkjip/sumber/renaksi-cetak';
import { KEDALAMAN_BLUD_MAKS } from '@/lib/lkjip/sumber/blud-realisasi';
import { BATAS_FILTER_BARIS } from '@/lib/lkjip/sumber/umum';
import { kodeSumberAktif, opsiSumberTersimpan } from '@/lib/kinerja/sumber';
import { labelPilihanVersiDetail } from '@/lib/lkjip/sumber/kinerja-detail';
import { LABEL_TAMPILAN_RAB } from '@/lib/lkjip/sumber/renaksi-rab';
import type { HasilTarik } from '@/lib/lkjip/tautan';
import { CRR_BULAN_LABELS } from '@/app/(dashboard)/kinerja/_utils';
import { ALL_LEVELS } from '@/app/(dashboard)/rencana-aksi/_lib/cetak-filter';
import type { RaLevel } from '@/app/(dashboard)/rencana-aksi/_lib/types';

export type HasilSetelan = HasilTarik & { fokus?: PilihanFokus };

/** Lima tingkat fokus Renaksi, urut dari bawah pohon — orang memilih sedalam yang ia butuh. */
const FOKUS: readonly {
  kunci: 'fTujuan' | 'fSasaran' | 'fProgram' | 'fKegiatan' | 'fSubKegiatan';
  level: RaLevel;
  pilihan: keyof PilihanFokus;
}[] = [
  { kunci: 'fTujuan', level: 'tujuan', pilihan: 'tujuan' },
  { kunci: 'fSasaran', level: 'sasaran', pilihan: 'sasaran' },
  { kunci: 'fProgram', level: 'program', pilihan: 'program' },
  { kunci: 'fKegiatan', level: 'kegiatan', pilihan: 'kegiatan' },
  { kunci: 'fSubKegiatan', level: 'sub-kegiatan', pilihan: 'subKegiatan' },
];

const daftarFilter = (v: unknown): string[] => (Array.isArray(v) ? v : [v])
  .filter((x): x is string => typeof x === 'string' && x !== '');
const jumlahFilter = (setelan: Record<string, unknown>, kunci: readonly string[]) =>
  kunci.reduce((n, k) => n + daftarFilter(setelan[k]).length, 0);
const KUNCI_BARIS_REKAP = ['fProgram', 'fKegiatan', 'fSubKegiatan'] as const;

interface Props {
  sumberId:   IdSumber;
  setelan:    Record<string, unknown>;
  hasil:      HasilSetelan | null;
  onSumber:   (id: IdSumber) => void;
  onUbah:     (kunci: string, nilai: unknown) => void;
  /** Tampilan yang mengganti daftar kolom sumber — pemanggil bisa ikut menyusun ulang kolomnya. */
  onTampilan: (nilai: string) => void;
  /** Sumber kedua sudah dipilih di atasnya — pilihan Sumber di sini jadi kembar. */
  tanpaSumber?: boolean;
}

export default function SetelanSumber({ sumberId, setelan, hasil, onSumber, onUbah: onUbahAsli, onTampilan, tanpaSumber }: Props) {
  const bulan = (
    <label>S/D bulan
      <select value={Number(setelan.sdBulan)} onChange={e => onUbahAsli('sdBulan', Number(e.target.value))}>
        {CRR_BULAN_LABELS.map((b, i) => <option key={b} value={i + 1}>{b}</option>)}
      </select>
    </label>
  );
  // Renaksi hanya punya data 2026–2045; tahun di luar itu ditolak API dengan "Query tidak valid".
  // Sebabnya dijelaskan di dekat tombol Tarik (TautanModal/AngkaModal), bukan di sini — sekali saja.
  const renaksi = sumberId === 'renaksi-cetak';
  const tahunSetelan = Number(setelan.tahun);
  const modeDua = renaksi && setelan.mode === 'dua-lajur';
  const dualRaw = (setelan.duaLajur && typeof setelan.duaLajur === 'object' ? setelan.duaLajur : {}) as Record<string, unknown>;
  const dualKiri: ('tujuan' | 'sasaran')[] = (Array.isArray(dualRaw.kiri) ? dualRaw.kiri : [dualRaw.kiri])
    .filter((x): x is 'tujuan' | 'sasaran' => x === 'tujuan' || x === 'sasaran');
  const kiriDipilih = dualKiri.length ? dualKiri : ['sasaran'];
  const dualKanan: string[] = Array.isArray(dualRaw.kanan)
    ? dualRaw.kanan.filter(x => x === 'program' || x === 'kegiatan' || x === 'sub-kegiatan')
    : ['program', 'kegiatan', 'sub-kegiatan'];
  const dualBatas = typeof dualRaw.batasKolom === 'number' && Number.isFinite(dualRaw.batasKolom)
    ? Math.max(1, Math.min(12, Math.floor(dualRaw.batasKolom))) : 4;
  const dualKosong = dualRaw.tampilKosong !== false;
  const ubahDua = (patch: Record<string, unknown>) => onUbah('duaLajur', { ...dualRaw, ...patch });
  const tingkatRekap: string[] = Array.isArray(setelan.tingkat)
    ? (setelan.tingkat as unknown[]).filter((x): x is string => typeof x === 'string')
    : [];
  const fSumber: string[] = Array.isArray(setelan.fSumber)
    ? (setelan.fSumber as unknown[]).filter((x): x is string => typeof x === 'string')
    : [];
  const statusCapaian = typeof setelan.statusCapaian === 'string' ? setelan.statusCapaian : '';
  const totalBarisRekap = jumlahFilter(setelan, KUNCI_BARIS_REKAP);
  const bolehPreset = sumberId === 'renaksi-cetak' || sumberId === 'kinerja-rekap';
  const kunciFilter = sumberId === 'renaksi-cetak'
    ? ['fTujuan', 'fSasaran', 'fProgram', 'fKegiatan', 'fSubKegiatan']
    : ['tingkat', 'fProgram', 'fKegiatan', 'fSubKegiatan', 'fSumber', 'statusCapaian'];
  type PresetFilter = { id: number; nama: string; milik_saya: boolean; data: { setelan?: Record<string, unknown> } };
  const onUbah = (kunci: string, nilai: unknown) => {
    if (kunciFilter.includes(kunci)) setPresetId('');
    onUbahAsli(kunci, nilai);
  };
  const [presetFilter, setPresetFilter] = useState<PresetFilter[]>([]);
  const [presetSumber, setPresetSumber] = useState('');
  const [presetId, setPresetId] = useState('');
  const [daftarSumberAktif, setDaftarSumberAktif] = useState<string[]>([]);
  const butuhSumber = sumberId === 'kinerja-rekap' || sumberId === 'kinerja-laporan' || sumberId === 'kinerja-detail';
  useEffect(() => {
    if (!butuhSumber) return;
    let batal = false;
    fetchJson<unknown>('/api/kinerja/sumber')
      .then(d => { if (!batal) setDaftarSumberAktif(d.ok ? kodeSumberAktif((d as { sumber?: unknown }).sumber) : []); })
      .catch(() => { if (!batal) setDaftarSumberAktif([]); });
    return () => { batal = true; };
  }, [butuhSumber]);
  const sumberTersimpan = typeof setelan.sumber === 'string' ? setelan.sumber : '';
  const opsiSumber = opsiSumberTersimpan(daftarSumberAktif, sumberTersimpan ? [sumberTersimpan] : []);
  const opsiSumberRekap = opsiSumberTersimpan(daftarSumberAktif, fSumber);
  useEffect(() => {
    if (!bolehPreset) return;
    let batal = false;
    fetchJson<unknown>(`/api/lkjip/preset?jenis=filter&sumber=${sumberId}`)
      .then(j => {
        if (batal || !j.ok) return;
        setPresetFilter(((j as { rows?: PresetFilter[] }).rows ?? []));
        setPresetSumber(sumberId);
        setPresetId('');
      })
      .catch(() => { /* presets opsional */ });
    return () => { batal = true; };
  }, [sumberId, bolehPreset]);
  function terapkanPreset(id: string) {
    setPresetId(id);
    const p = presetFilter.find(x => String(x.id) === id);
    if (!p) return;
    const st = p.data?.setelan ?? {};
    for (const k of kunciFilter) {
      if (k === 'statusCapaian') onUbahAsli(k, typeof st[k] === 'string' ? st[k] : '');
      else onUbahAsli(k, Array.isArray(st[k]) ? st[k] : (typeof st[k] === 'string' && st[k] ? [st[k]] : []));
    }
  }
  async function simpanPreset() {
    const nama = await promptDialog({
      title: 'Simpan preset saringan', message: `Preset menyimpan pilihan saringan ${labelSumber()} di server — bisa dipakai Anda di perangkat lain dan pengguna LKJIP lain.`,
      label: 'Nama preset', placeholder: 'mis. Program di bawah target', minLength: 2, maxLength: 80, confirmLabel: 'Simpan',
    });
    if (!nama) return;
    const setelanFilter = Object.fromEntries(kunciFilter.map(k => [k, setelan[k] ?? (k === 'statusCapaian' ? '' : [])]));
    try {
      const r = await fetchJson<unknown>('/api/lkjip/preset', { method: 'POST', body: JSON.stringify({ jenis: 'filter', nama: nama.trim(), sumber: sumberId, data: { setelan: setelanFilter } }) });
      if (!r.ok) { toast.error(r.message || 'Gagal menyimpan preset saringan'); return; }
      const p = (r as { preset?: PresetFilter }).preset;
      if (p) { setPresetFilter(prev => [p, ...prev]); setPresetSumber(sumberId); setPresetId(String(p.id)); }
      toast.success('Preset saringan disimpan di server.');
    } catch { toast.error('Gagal terhubung ke server'); }
  }
  async function hapusPresetTerpilih() {
    const p = presetFilter.find(x => String(x.id) === presetId);
    if (!p || !p.milik_saya) return;
    try {
      const r = await fetchJson<unknown>(`/api/lkjip/preset?id=${p.id}`, { method: 'DELETE' });
      if (!r.ok) { toast.error(r.message || 'Gagal menghapus preset'); return; }
      setPresetFilter(prev => prev.filter(x => x.id !== p.id)); setPresetId('');
      toast.info('Preset saringan dihapus.');
    } catch { toast.error('Gagal terhubung ke server'); }
  }
  const labelSumber = () => DAFTAR_SUMBER[sumberId].label;
  return (
    <div className="lk-taut-grid">
      {!tanpaSumber && (
        <label>Sumber
          <select value={sumberId} onChange={e => onSumber(e.target.value as IdSumber)}>
            {URUTAN_SUMBER.map(id => <option key={id} value={id}>{DAFTAR_SUMBER[id].label}</option>)}
          </select>
        </label>
      )}
      <label>Tahun
        <input type="number" min={renaksi ? TAHUN_RENAKSI_MIN : 2000} max={renaksi ? TAHUN_RENAKSI_MAKS : 2100}
          value={tahunSetelan} onChange={e => onUbah('tahun', Number(e.target.value))} />
      </label>
      {sumberId === 'kinerja-kelompok' ? (
        <>
          {bulan}
          <label>Versi SSK
            <select value={String(setelan.versi)} onChange={e => onUbah('versi', e.target.value)}>
              <option value="berlaku">Versi Berlaku</option>
              <option value="murni">Versi Murni (sebelum perubahan)</option>
            </select>
          </label>
          <label>Tampilan
            <select value={String(setelan.tampilan ?? 'ringkas')} onChange={e => onUbah('tampilan', e.target.value)}>
              <option value="ringkas">Ringkas — 3 jenis + Belum dikelompokkan (Tabel 25)</option>
              <option value="per-jenis">Per sub-jenis — satu jenis belanja (Tabel 26–28)</option>
            </select>
          </label>
          {(setelan.tampilan ?? 'ringkas') === 'per-jenis' && (
            <label>Jenis Belanja
              <select value={String(setelan.jenis ?? 'PEGAWAI')} onChange={e => onUbah('jenis', e.target.value)}>
                {JENIS_KELOMPOK_BELANJA.map(j => <option key={j} value={j}>{LABEL_JENIS_KELOMPOK_BELANJA[j]}</option>)}
              </select>
            </label>
          )}
          <p className="lk-hint">
            Baris Belum dikelompokkan selalu tampil. Pada tampilan per sub-jenis, semua sub-jenis master untuk jenis terpilih ikut tampil walau pagunya nol.
          </p>
        </>
      ) : sumberId === 'kinerja-rekap' ? (
        <>
          {bulan}
          <label>Versi SSK
            <select value={String(setelan.versi)} onChange={e => onUbah('versi', e.target.value)}>
              <option value="berlaku">Versi Berlaku</option>
              <option value="murni">Versi Murni (sebelum perubahan)</option>
            </select>
          </label>
          <div className="lk-taut-cek">Sumber dana realisasi
            <span>
              {opsiSumberRekap.map(s => (
                <label key={s} className="lk-taut-inline">
                  <input type="checkbox" checked={fSumber.includes(s)} onChange={e => onUbah('fSumber', e.target.checked ? [...fSumber, s] : fSumber.filter(x => x !== s))} />
                  {s}
                </label>
              ))}
            </span>
          </div>
          <p className="lk-hint">Kosong = semua sumber dana. Memilih sebagian menyaring realisasi; pagu &amp; target SSK tetap seluruh sumber.</p>
          <label>Kelompok baris
            <select value={String(setelan.kelompok ?? 'hierarki')} onChange={e => onUbah('kelompok', e.target.value)}>
              <option value="hierarki">Hierarki Rekap</option>
              <option value="indikator">Per Indikator Renaksi</option>
            </select>
          </label>
          {(setelan.kelompok ?? 'hierarki') !== 'indikator' && (
            <label>Kedalaman
              <select value={String(setelan.kedalaman)} onChange={e => onUbah('kedalaman', e.target.value)}>
                {Object.entries(LABEL_KEDALAMAN).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
          )}
          {(setelan.kelompok ?? 'hierarki') === 'indikator' && (
            <div className="lk-taut-cek">Rollup angka
              <span>
                <label className="lk-taut-inline">
                  <input type="checkbox" checked={setelan.gulung === true} onChange={e => onUbah('gulung', e.target.checked)} />
                  Gulung ke indikator induk (semua level, angka inklusif)
                </label>
              </span>
            </div>
          )}
          {(setelan.kelompok ?? 'hierarki') === 'indikator' && (
            <div className="lk-taut-cek">Tingkat tampil
              <span>
                {TINGKAT_INDIKATOR.map(l => (
                  <label key={l} className="lk-taut-inline">
                    <input type="checkbox" checked={tingkatRekap.includes(l)} onChange={e => onUbah('tingkat', e.target.checked
                      ? [...tingkatRekap, l]
                      : tingkatRekap.filter(x => x !== l))} />
                    {LABEL_TINGKAT_INDIKATOR[l]}
                  </label>
                ))}
              </span>
            </div>
          )}
          {(setelan.kelompok ?? 'hierarki') !== 'indikator' && (
            <label>Status capaian fisik
              <select value={statusCapaian} onChange={e => onUbah('statusCapaian', e.target.value)}>
                <option value="">Semua baris</option>
                <option value="bawah-target">Di bawah target (capaian &lt; 100%)</option>
                <option value="target-kosong">Target fisik kosong</option>
              </select>
            </label>
          )}
          {([['fProgram', 'Program', 'program'], ['fKegiatan', 'Kegiatan', 'kegiatan'], ['fSubKegiatan', 'Sub Kegiatan', 'subKegiatan']] as const).map(([f, label, pilihan]) => {
            const daftar = hasil?.pilihan?.[pilihan] ?? [];
            const dipilih = daftarFilter(setelan[f]);
            return (
              <div key={f} className="lk-taut-cek">Baris tampil: {label}
                <span>
                  {!daftar.length ? <span className="lk-taut-inline">Tarik data dulu</span> : daftar.map(n => (
                    <label key={n} className="lk-taut-inline">
                      <input type="checkbox" checked={dipilih.includes(n)}
                        disabled={!dipilih.includes(n) && totalBarisRekap >= BATAS_FILTER_BARIS}
                        onChange={e => onUbah(f, e.target.checked
                          ? (totalBarisRekap < BATAS_FILTER_BARIS ? [...dipilih, n] : dipilih)
                          : dipilih.filter(x => x !== n))} />
                      {n}
                    </label>
                  ))}
                </span>
              </div>
            );
          })}
          <p className="lk-hint">
            {totalBarisRekap} dari maksimal {BATAS_FILTER_BARIS} baris filter dipilih. Pilihan baris membatasi yang tampil dan hitungannya — angka induk = jumlah anak yang dipilih.
          </p>
        </>
      ) : sumberId === 'kinerja-laporan' ? (
        <>
          <label>Tampilan
            <select value={String(setelan.tampilan)} onChange={e => onTampilan(e.target.value)}>
              <option value="sumber">Per sumber dana (+ jumlah)</option>
              <option value="bulanan">Per bulan, satu sumber dana</option>
            </select>
          </label>
          {setelan.tampilan === 'bulanan' && (
            <label>Sumber dana
              <select value={sumberTersimpan} onChange={e => onUbah('sumber', e.target.value)}>
                {!sumberTersimpan && <option value="">Sumber aktif pertama</option>}
                {opsiSumber.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
          )}
        </>
      ) : sumberId === 'kinerja-detail' ? (
        <>
          <label>Sumber dana
            <select value={sumberTersimpan} onChange={e => onUbah('sumber', e.target.value)}>
              {!sumberTersimpan && <option value="">Sumber aktif pertama</option>}
              {opsiSumber.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label>Bulan
            <select value={Number(setelan.bulan)} onChange={e => onUbah('bulan', Number(e.target.value))}>
              {CRR_BULAN_LABELS.map((b, i) => <option key={b} value={i + 1}>{b}</option>)}
            </select>
          </label>
          <label>Versi SSK
            <select value={String(setelan.versi)} onChange={e => onUbah('versi', e.target.value)}>
              {[...new Set(['berlaku', 'murni', String(setelan.versi)])].map(v => <option key={v} value={v}>{labelPilihanVersiDetail(v)}</option>)}
            </select>
          </label>
        </>
      ) : sumberId === 'blud-realisasi' ? (
        <>
          {bulan}
          <label>Tampilan
            <select value={String(setelan.tampilan)} onChange={e => onTampilan(e.target.value)}>
              <option value="rekening">Per rekening (bertingkat)</option>
              <option value="pj">Per Penanggung Jawab (+ jumlah)</option>
            </select>
          </label>
          {setelan.tampilan !== 'pj' && (
            <>
              <label>Sampai tingkat
                <select value={Number(setelan.kedalaman)} onChange={e => onUbah('kedalaman', Number(e.target.value))}>
                  {Array.from({ length: KEDALAMAN_BLUD_MAKS }, (_, i) => i + 1).map(n => (
                    <option key={n} value={n}>{n === 1 ? 'Tingkat 1 saja (paling atas)' : `Sampai tingkat ${n}`}</option>
                  ))}
                </select>
              </label>
              <div className="lk-taut-cek">Rekening kosong
                <span>
                  <label className="lk-taut-inline">
                    <input type="checkbox" checked={setelan.sembunyikanNol !== false} onChange={e => onUbah('sembunyikanNol', e.target.checked)} />
                    Sembunyikan yang pagu &amp; realisasinya nol
                  </label>
                </span>
              </div>
            </>
          )}
        </>
      ) : sumberId === 'renaksi-rab' ? (
        <>
          <PilihDariTarikan kunci="dokumen" label="Dokumen RAB" kosong="Belum ada dokumen RAB" setelan={setelan} hasil={hasil} onUbah={onUbah} />
          <label>Versi RAB
            <select value={String(setelan.versi)} onChange={e => onUbah('versi', e.target.value)}>
              <option value="berlaku">Berlaku (Perubahan bila ada)</option>
              <option value="murni">Murni</option>
            </select>
          </label>
          <label>Tampilan
            <select value={String(setelan.tampilan)} onChange={e => onUbah('tampilan', e.target.value)}>
              {Object.entries(LABEL_TAMPILAN_RAB).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
        </>
      ) : sumberId === 'pk' ? (
        <>
          <label>Tampilan
            <select value={String(setelan.tampilan)} onChange={e => onTampilan(e.target.value)}>
              <option value="kinerja">Sasaran, indikator &amp; target</option>
              <option value="anggaran">Anggaran (+ jumlah)</option>
            </select>
          </label>
          <PilihDariTarikan kunci="pihak" label="Pihak Pertama" kosong="Tidak ada PK FINAL" setelan={setelan} hasil={hasil} onUbah={onUbah} />
          <label>Versi PK
            <select value={String(setelan.versi)} onChange={e => onUbah('versi', e.target.value)}>
              <option value="berlaku">Berlaku (Perubahan bila ada)</option>
              <option value="murni">Murni</option>
            </select>
          </label>
          <label>Status dokumen
            <select value={String(setelan.status ?? 'FINAL')} onChange={e => onUbah('status', e.target.value)}>
              <option value="FINAL">FINAL</option>
              <option value="DRAFT">DRAFT</option>
            </select>
          </label>
        </>
      ) : sumberId === 'iki' ? (
        <>
          <label>NIP
            <input value={String(setelan.nip ?? '')} onChange={e => onUbah('nip', e.target.value)} placeholder="NIP pegawai" />
          </label>
          <label>Jabatan
            <input value={String(setelan.jabatan ?? '')} onChange={e => onUbah('jabatan', e.target.value)} placeholder="Jabatan pegawai" />
          </label>
          <label>Jenis dokumen
            <select value={String(setelan.jenis ?? '')} onChange={e => onUbah('jenis', e.target.value)}>
              <option value="">Semua jenis</option>
              <option value="MURNI">Murni</option>
              <option value="PERUBAHAN">Perubahan</option>
            </select>
          </label>
          <label>Status dokumen
            <select value={String(setelan.status ?? '')} onChange={e => onUbah('status', e.target.value)}>
              <option value="">Semua status</option>
              <option value="FINAL">FINAL</option>
              <option value="DRAFT">DRAFT</option>
            </select>
          </label>
          <label>Varian
            <select value={String(setelan.varian ?? '')} onChange={e => onUbah('varian', e.target.value)}>
              <option value="">Semua varian</option>
              <option value="STANDAR">STANDAR</option>
              <option value="DIREKTUR">DIREKTUR</option>
            </select>
          </label>
        </>
      ) : sumberId === 'iki-rekap' ? (
        <>
          <label>OPD
            <input value={String(setelan.opd ?? '')} onChange={e => onUbah('opd', e.target.value)} placeholder="Kosong = semua unit" />
          </label>
          <label>Varian
            <select value={String(setelan.varian ?? '')} onChange={e => onUbah('varian', e.target.value)}>
              <option value="">Semua varian</option>
              <option value="STANDAR">STANDAR</option>
              <option value="DIREKTUR">DIREKTUR</option>
            </select>
          </label>
          <label>Jenis dokumen
            <select value={String(setelan.jenis ?? '')} onChange={e => onUbah('jenis', e.target.value)}>
              <option value="">Semua jenis</option>
              <option value="MURNI">Murni</option>
              <option value="PERUBAHAN">Perubahan</option>
            </select>
          </label>
          <label>Status dokumen
            <select value={String(setelan.status ?? 'FINAL')} onChange={e => onUbah('status', e.target.value)}>
              <option value="FINAL">FINAL (bawaan)</option>
              <option value="DRAFT">DRAFT</option>
              <option value="">Semua status</option>
            </select>
          </label>
        </>
      ) : (
        <>
          {!modeDua && (
            <label>Jumlah tahun tabel
              <select value={typeof setelan.multiTahun === 'number' && setelan.multiTahun >= 2 ? String(setelan.multiTahun) : '1'}
                onChange={e => onUbah('multiTahun', Number(e.target.value) >= 2 ? Number(e.target.value) : 0)}>
                <option value="1">1 tahun</option>
                <option value="2">2 tahun</option>
                <option value="3">3 tahun</option>
              </select>
            </label>
          )}
          <label>Tampilan
            <select value={String(setelan.mode)} onChange={e => onUbah('mode', e.target.value)}>
              {Object.entries(LABEL_MODE_RENAKSI).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <div className="lk-fokus-bagian">Cakupan</div>
          {modeDua ? (
            <>
              <div className="lk-taut-cek">Level kiri
                <span>
                  {(['tujuan', 'sasaran'] as const).map(l => (
                    <label key={l} className="lk-taut-inline">
                      <input type="checkbox" checked={kiriDipilih.includes(l)} onChange={e => {
                        const baru = e.target.checked ? [...kiriDipilih, l] : kiriDipilih.filter(x => x !== l);
                        ubahDua({ kiri: baru.length ? baru : ['sasaran'] });
                      }} />
                      {LABEL_LEVEL[l]}
                    </label>
                  ))}
                </span>
              </div>
              <div className="lk-taut-cek">Level kanan
                <span>
                  {(['program', 'kegiatan', 'sub-kegiatan'] as const).map(l => (
                    <label key={l} className="lk-taut-inline">
                      <input type="checkbox" checked={dualKanan.includes(l)} onChange={e => {
                        const baru = e.target.checked ? [...dualKanan, l] : dualKanan.filter(x => x !== l);
                        ubahDua({ kanan: baru.length ? baru : ['program', 'kegiatan', 'sub-kegiatan'] });
                      }} />
                      {LABEL_LEVEL[l]}
                    </label>
                  ))}
                </span>
              </div>
              <label>Jumlah kolom kiri
                <input type="number" min={1} max={12} value={dualBatas}
                  onChange={e => ubahDua({ batasKolom: Math.max(1, Math.min(12, Number(e.target.value) || 1)) })} />
              </label>
              <div className="lk-taut-cek">Baris kanan kosong
                <span>
                  <label className="lk-taut-inline">
                    <input type="checkbox" checked={dualKosong} onChange={e => ubahDua({ tampilKosong: e.target.checked })} />
                    Tampilkan baris kanan &quot;—&quot; untuk induk tanpa anak
                  </label>
                </span>
              </div>
            </>
          ) : (
            <div className="lk-taut-cek">Level
              <span>
                {ALL_LEVELS.map(l => {
                  const lv = setelan.levels as Record<RaLevel, boolean>;
                  return (
                    <label key={l} className="lk-taut-inline">
                      <input type="checkbox" checked={!!lv?.[l]} onChange={e => onUbah('levels', { ...lv, [l]: e.target.checked })} />
                      {LABEL_LEVEL[l]}
                    </label>
                  );
                })}
              </span>
            </div>
          )}
          <div className="lk-taut-cek">Kolom
            <span>
              <label className="lk-taut-inline">
                <input type="checkbox" checked={setelan.showRpjmd !== false} onChange={e => onUbah('showRpjmd', e.target.checked)} />
                RPJMD
              </label>
            </span>
          </div>
          <FilterFokusRenaksi setelan={setelan} hasil={hasil} onUbah={onUbah} />
        </>
      )}
      {bolehPreset && (
        <div className="lk-taut-cek" style={{ gridColumn: '1 / -1' }}>Preset saringan
          <span>
            <select value={presetId} aria-label="Pilih preset saringan" onChange={e => terapkanPreset(e.target.value)}>
              <option value="">— Tanpa preset —</option>
              {presetSumber === sumberId && presetFilter.map(p => <option key={p.id} value={String(p.id)}>{p.nama}{p.milik_saya ? '' : ' (pengguna lain)'}</option>)}
            </select>
            <button type="button" className="lk-taut-tambah" onClick={() => void simpanPreset()}>Simpan preset</button>
            {presetFilter.find(p => String(p.id) === presetId)?.milik_saya && (
              <button type="button" className="lk-taut-tambah" onClick={() => void hapusPresetTerpilih()} aria-label="Hapus preset terpilih">Hapus</button>
            )}
          </span>
        </div>
      )}
    </div>
  );
}

const KUNCI_UI_FOKUS = 'prima:lkjip-fokus-ui-v1';
type UiFokus = { buka: Record<string, boolean>; cari: Record<string, string> };
/** Lipatan & kata cari Filter Fokus terakhir — diingat peramban, bukan disimpan ke dokumen. */
function bacaUiFokus(): UiFokus {
  const awal: UiFokus = { buka: { fTujuan: true }, cari: {} };
  if (typeof window === 'undefined') return awal;
  try {
    const o = JSON.parse(localStorage.getItem(KUNCI_UI_FOKUS) ?? 'null') as Partial<UiFokus> | null;
    if (!o || typeof o !== 'object') return awal;
    const buka = o.buka && typeof o.buka === 'object' && !Array.isArray(o.buka) ? o.buka : {};
    const cari = o.cari && typeof o.cari === 'object' && !Array.isArray(o.cari) ? o.cari : {};
    return { buka: { ...awal.buka, ...buka }, cari: { ...cari } };
  } catch { return awal; }
}

/** Pilihan fokus Renaksi: cakupan ditinggalkan di atas, tiap tingkat bisa dilipat dan dicari. */
function FilterFokusRenaksi({ setelan, hasil, onUbah }: {
  setelan: Record<string, unknown>;
  hasil: HasilSetelan | null;
  onUbah: (kunci: string, nilai: unknown) => void;
}) {
  const [buka, setBuka] = useState<Record<string, boolean>>(() => bacaUiFokus().buka);
  const [cari, setCari] = useState<Record<string, string>>(() => bacaUiFokus().cari);
  useEffect(() => {
    try { localStorage.setItem(KUNCI_UI_FOKUS, JSON.stringify({ buka, cari })); } catch { /* mode privat / kuota penuh */ }
  }, [buka, cari]);

  const tingkat = FOKUS.map(({ kunci: f, level, pilihan }) => {
    const daftar = hasil?.fokus?.[pilihan] ?? [];
    // Blok lama menyimpan fokus sebagai satu teks — dibaca sebagai daftar berisi satu.
    const dipilih = daftarFilter(setelan[f]);
    return { f, level, daftar, dipilih };
  });
  const totalDipilih = tingkat.reduce((n, t) => n + t.dipilih.length, 0);

  return (
    <div className="lk-fokus-wrap">
      <div className="lk-fokus-kepala">
        <div className="lk-fokus-judul">
          Filter Fokus
          <span className="lk-fokus-sub">Pilih satu atau lebih (maks. {BATAS_FILTER_BARIS} baris). Kosongkan = semua baris tampil.</span>
        </div>
        {totalDipilih > 0 && (
          <button type="button" className="lk-fokus-mini" onClick={() => tingkat.forEach(t => {
            if (t.dipilih.length) onUbah(t.f, []);
          })}>
            Kosongkan semua
          </button>
        )}
      </div>

      {!hasil?.fokus ? (
        <div className="lk-fokus-kosong">Tarik data dulu untuk memilih fokus.</div>
      ) : (
        <>
          <div className={`lk-fokus-chipbar ${totalDipilih === 0 ? 'kosong' : ''}`}>
            {totalDipilih === 0 ? 'Belum ada fokus dipilih — semua baris tampil.' : tingkat.flatMap(t =>
              t.dipilih.map(n => (
                <span key={`${t.f}:${n}`} className="lk-fokus-chip" data-tooltip={n}>
                  <small>{LABEL_LEVEL[t.level]}</small>
                  <span>{n}</span>
                  <button type="button" aria-label={`Hapus fokus ${n}`}
                    onClick={() => onUbah(t.f, t.dipilih.filter(x => x !== n))}>
                    <X size={11} />
                  </button>
                </span>
              ))
            )}
          </div>

          <div className="lk-fokus-daftar-blok">
            {tingkat.map(({ f, level, daftar, dipilih }) => {
              const terbuka = !!buka[f];
              const kunciCari = (cari[f] ?? '').trim().toLowerCase();
              const tampil = kunciCari
                ? daftar.filter(n => n.toLowerCase().includes(kunciCari))
                : daftar;
              const semuaTampil = tampil.length > 0 && tampil.every(n => dipilih.includes(n));
              return (
                <section key={f} className={`lk-fokus-blok ${terbuka ? 'buka' : ''}`}>
                  <button type="button" className="lk-fokus-blok-head"
                    aria-expanded={terbuka} onClick={() => setBuka(b => ({ ...b, [f]: !terbuka }))}>
                    <span className="lk-fokus-nama">
                      <ChevronDown size={14} className="lk-fokus-chev" aria-hidden />
                      {LABEL_LEVEL[level]}
                    </span>
                    <span className={`lk-fokus-count ${dipilih.length ? 'ada' : ''}`}>
                      {dipilih.length ? `${dipilih.length} dipilih` : '0 dipilih'}
                    </span>
                  </button>
                  {terbuka && (
                    <div className="lk-fokus-panel">
                      {daftar.length === 0 ? (
                        <div className="lk-fokus-kosong">Tidak ada pilihan fokus untuk tingkat ini.</div>
                      ) : (
                        <>
                          <div className="lk-fokus-alat">
                            <div className="lk-fokus-cari">
                              <Search size={13} aria-hidden />
                              <input type="text" value={cari[f] ?? ''} placeholder="Cari nama fokus…"
                                aria-label={`Cari fokus ${LABEL_LEVEL[level]}`}
                                onChange={e => setCari(c => ({ ...c, [f]: e.target.value }))} />
                            </div>
                            <button type="button" className="lk-fokus-mini" disabled={semuaTampil || totalDipilih >= BATAS_FILTER_BARIS}
                              onClick={() => {
                                const sisa = Math.max(0, BATAS_FILTER_BARIS - totalDipilih);
                                onUbah(f, [...dipilih, ...tampil.filter(n => !dipilih.includes(n)).slice(0, sisa)]);
                              }}>
                              Pilih semua
                            </button>
                            <button type="button" className="lk-fokus-mini" disabled={dipilih.length === 0}
                              onClick={() => onUbah(f, [])}>
                              Kosongkan
                            </button>
                          </div>
                          {tampil.length === 0 ? (
                            <div className="lk-fokus-kosong">Tidak ada yang cocok dengan pencarian.</div>
                          ) : (
                            <div className="lk-fokus-daftar">
                              {tampil.map(n => (
                                <label key={n} className={`lk-fokus-opsi ${dipilih.includes(n) ? 'aktif' : ''}`} data-tooltip={n}>
                                  <input type="checkbox" checked={dipilih.includes(n)}
                                    disabled={!dipilih.includes(n) && totalDipilih >= BATAS_FILTER_BARIS}
                                    onChange={e => onUbah(f, e.target.checked
                                      ? (totalDipilih < BATAS_FILTER_BARIS ? [...dipilih, n] : dipilih)
                                      : dipilih.filter(x => x !== n))} />
                                  <span>{n}</span>
                                </label>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Pilihan yang baru diketahui sesudah menarik (`HasilTarik.pilihan`): Pihak Pertama PK (dokumen FINAL yang bisa
 * dilihat akun ini), dokumen RAB setahun.
 */
function PilihDariTarikan({ kunci, label, kosong, setelan, hasil, onUbah }: Pick<Props, 'setelan' | 'hasil' | 'onUbah'> & { kunci: string; label: string; kosong: string }) {
  const terpilih = String(setelan[kunci] ?? '');
  const daftar = hasil?.pilihan?.[kunci] ?? [];
  // Pilihan tersimpan tetap tampil walau belum ditarik / tidak ada lagi di daftar.
  const semua = terpilih && !daftar.includes(terpilih) ? [terpilih, ...daftar] : daftar;
  return (
    <label>{label}
      <select value={terpilih} disabled={!hasil && !terpilih} onChange={e => onUbah(kunci, e.target.value)}>
        <option value="">{hasil ? (daftar.length ? '— Pilih —' : kosong) : 'Tarik data dulu'}</option>
        {semua.map(n => <option key={n} value={n}>{n}</option>)}
      </select>
    </label>
  );
}
