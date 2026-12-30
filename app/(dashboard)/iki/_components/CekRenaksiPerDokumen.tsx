'use client';

import { useMemo, useState } from 'react';
import { Lock } from 'lucide-react';
import { toast } from 'sonner';
import PrimaButton from '@/components/ui/PrimaButton';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import type { LaporanCek, DokLaporanCek } from '@/lib/iki/cek-renaksi';
import type { PasanganKartu, StatusKartu } from '@/lib/iki/pasangkan-renaksi';
import PilihBarisRenaksi from './PilihBarisRenaksi';
import {
  batalFinalDokumenTerpilih, bisaPilihBarisManual, bolehUbahDok, KELAS_STATUS, kirimTerapkanCek,
  kunciKartu, labelDok, petaPemilik, terpakaiUntuk, type BarisHasilTerap, type PilihanKirim,
} from '../_lib/cek-renaksi-klien';

interface Props {
  laporan: LaporanCek;
  bolehBatalkanFinal: boolean;
  onMuatUlang: () => void;
  onTutup: () => void;
  /** Dokumen aktif dikendalikan Panel supaya tidak hilang sesudah Simpan/muat ulang. */
  aktifId: number | null;
  onAktif: (id: number) => void;
  onHasil: (hasil: BarisHasilTerap[]) => void;
}

interface PilihanLokal {
  aksi: 'samakan' | 'tautkan' | 'biarkan';
  renaksi_id?: number | null;
  manual?: boolean;
}

const LABEL_STATUS: Record<StatusKartu, string> = {
  beda: 'Beda',
  belum_tertaut: 'Cocok · belum tertaut',
  tidak_ketemu: 'Tidak ketemu',
  ambigu: 'Ambigu',
  tingkat_belum_pasti: 'Tingkat belum pasti',
  peran_belum_ditandai: 'Peran belum ditandai',
  cocok: 'Cocok · tertaut',
};

const TW_LABEL = ['I', 'II', 'III', 'IV'];

/** Opsi 2 — modal per dokumen: pohon kiri, perbandingan Sekarang | Renaksi, radio aksi, simpan satu dokumen. */
export default function CekRenaksiPerDokumen({
  laporan, bolehBatalkanFinal, onMuatUlang, onTutup, aktifId: aktifIdProp, onAktif, onHasil,
}: Props) {
  const [pilihan, setPilihan] = useState<Record<number, Record<number, PilihanLokal>>>({});
  const [picker, setPicker] = useState<{ doc: DokLaporanCek; p: PasanganKartu } | null>(null);
  const [sibuk, setSibuk] = useState(false);

  const aktifId = aktifIdProp ?? laporan.dokumen.find(d => d.status === 'DRAFT')?.id ?? laporan.dokumen[0]?.id ?? 0;
  const aktif = laporan.dokumen.find(d => d.id === aktifId) ?? laporan.dokumen[0] ?? null;
  const induk = aktif?.induk_id != null ? laporan.dokumen.find(d => d.id === aktif.induk_id) ?? null : null;
  const renaksiById = useMemo(
    () => new Map(laporan.renaksi.map(r => [r.renaksi_id, r])),
    [laporan.renaksi],
  );

  function pilihanKartu(docId: number, indeks: number): PilihanLokal | undefined {
    return pilihan[docId]?.[indeks];
  }

  function manualKartu(doc: DokLaporanCek, p: PasanganKartu) {
    const pilih = pilihanKartu(doc.id, p.kartu.indeks);
    return pilih?.manual ? pilih.renaksi_id ?? null : null;
  }

  function aksiKartu(doc: DokLaporanCek, p: PasanganKartu): PilihanLokal['aksi'] {
    const pilih = pilihanKartu(doc.id, p.kartu.indeks);
    if (pilih) return pilih.aksi;
    if (doc.status !== 'DRAFT' || !doc.customLengkap) return 'biarkan';
    if (p.status === 'beda') return 'samakan';
    if (p.status === 'belum_tertaut') return 'tautkan';
    return 'biarkan';
  }

  function setAksi(docId: number, indeks: number, aksi: PilihanLokal['aksi']) {
    setPilihan(prev => ({
      ...prev,
      [docId]: { ...prev[docId], [indeks]: { ...prev[docId]?.[indeks], aksi } },
    }));
  }

  function pilihSemuaBeda(doc: DokLaporanCek) {
    if (!bolehUbahDok(doc)) return;
    setPilihan(prev => {
      const per = { ...prev[doc.id] };
      for (const p of doc.pasangan) {
        if (p.status === 'beda' || p.status === 'belum_tertaut') {
          per[p.kartu.indeks] = {
            ...per[p.kartu.indeks],
            aksi: p.status === 'beda' ? 'samakan' : 'tautkan',
          };
        }
      }
      return { ...prev, [doc.id]: per };
    });
  }

  function biarkanSemua(doc: DokLaporanCek) {
    if (!bolehUbahDok(doc)) return;
    setPilihan(prev => {
      const per = { ...prev[doc.id] };
      for (const p of doc.pasangan) {
        const pilih = per[p.kartu.indeks];
        if (p.status === 'beda' || p.status === 'belum_tertaut' || pilih?.manual === true) {
          per[p.kartu.indeks] = { ...pilih, aksi: 'biarkan' };
        }
      }
      return { ...prev, [doc.id]: per };
    });
  }

  function pilihManual(doc: DokLaporanCek, p: PasanganKartu, rowId: number) {
    setPilihan(prev => ({
      ...prev,
      [doc.id]: {
        ...prev[doc.id],
        [p.kartu.indeks]: { aksi: 'tautkan', renaksi_id: rowId, manual: true },
      },
    }));
    setPicker(null);
  }

  const pemilik = useMemo(() => {
    const manual: { kunci: string; renaksi_id: number }[] = [];
    for (const [docId, perKartu] of Object.entries(pilihan)) {
      for (const [indeks, pilih] of Object.entries(perKartu)) {
        if (pilih.aksi !== 'biarkan' && pilih.manual && pilih.renaksi_id != null) {
          manual.push({ kunci: kunciKartu(Number(docId), Number(indeks)), renaksi_id: pilih.renaksi_id });
        }
      }
    }
    return petaPemilik(laporan.dokumen, manual);
  }, [laporan.dokumen, pilihan]);

  function opsiKartu(doc: DokLaporanCek, p: PasanganKartu): { nilai: PilihanLokal['aksi']; label: string }[] {
    if (doc.status !== 'DRAFT' || !doc.customLengkap) return [];
    const manual = manualKartu(doc, p) != null;
    if (p.status === 'beda' || manual) {
      return [
        { nilai: 'samakan', label: 'Samakan + tautkan' },
        { nilai: 'tautkan', label: 'Tautkan saja' },
        { nilai: 'biarkan', label: 'Biarkan' },
      ];
    }
    if (p.status === 'belum_tertaut') {
      return [
        { nilai: 'tautkan', label: 'Tautkan' },
        { nilai: 'biarkan', label: 'Biarkan' },
      ];
    }
    return [];
  }

  function susunPilihan(doc: DokLaporanCek): PilihanKirim[] {
    if (doc.status !== 'DRAFT' || !doc.customLengkap) return [];
    const hasil: PilihanKirim[] = [];
    for (const p of doc.pasangan) {
      const pilih = pilihanKartu(doc.id, p.kartu.indeks);
      const manualId = pilih?.manual ? pilih.renaksi_id ?? null : null;
      const aksi = aksiKartu(doc, p);
      const bisa = p.status === 'beda' || p.status === 'belum_tertaut' || manualId != null;
      if (!bisa || aksi === 'biarkan') continue;
      hasil.push({
        index: p.kartu.indeks,
        aksi,
        ...(manualId != null ? { renaksi_id: manualId } : {}),
      });
    }
    return hasil;
  }

  async function simpanDokumen() {
    const doc = aktif;
    if (!doc || doc.status !== 'DRAFT') return;
    const pilihanKirim = susunPilihan(doc);
    if (!pilihanKirim.length) {
      toast.info('Tidak ada pilihan perubahan untuk disimpan.');
      return;
    }
    setSibuk(true);
    try {
      // L75/L77: ambil versi segar dari server, bukan versi laporan lama.
      const res = await fetch(`/api/iki/${doc.id}`);
      let detail: { ok?: boolean; message?: string; data?: { version?: number } } = {};
      try { detail = await res.json(); } catch { /* bukan JSON */ }
      const versiSegar = detail.data?.version;
      if (!res.ok || !detail.ok || versiSegar == null) {
        toast.error(detail.message ?? 'Gagal mengambil versi segar dokumen.');
        return;
      }
      if (doc.version != null && versiSegar !== doc.version) {
        toast.warning(`${labelDok(doc)}: dokumen sudah diubah — muat ulang laporan.`);
        onMuatUlang();
        return;
      }
      const ya = await confirmDialog({
        title: 'Simpan perubahan dokumen?',
        message: `${labelDok(doc)} — ${pilihanKirim.length} kartu akan diterapkan ke dokumen IKI ${laporan.tahun}. Bila dokumen sudah diubah atau difinalisasi orang lain, tidak ada yang ditimpa paksa.`,
        confirmLabel: 'Simpan dokumen',
        variant: 'warning',
      });
      if (!ya) return;
      const jawab = await kirimTerapkanCek(laporan.tahun, [{
        dokumen_id: doc.id,
        expected_version: versiSegar,
        pilihan: pilihanKirim,
      }]);
      const h = jawab.hasil?.[0];
      onHasil([{
        dokumen_id: doc.id,
        nama: labelDok(doc),
        status: h?.status ?? 'ditolak',
        samakan: h?.samakan,
        tautkan: h?.tautkan,
        pesan: h?.pesan ?? jawab.message,
        versi_id: h?.versi_id,
      }]);
      if (jawab.ok && h?.status === 'berhasil') {
        toast.success(`${labelDok(doc)}: ${h.samakan ?? 0} disamakan, ${h.tautkan ?? 0} ditautkan.`);
        onMuatUlang();
      } else if (h?.status === 'bentrok' || h?.status === 'terkunci') {
        toast.warning(`${labelDok(doc)}: ${h.status === 'bentrok' ? 'versi bentrok' : 'dokumen FINAL terkunci'} — muat ulang laporan.`);
        onMuatUlang();
      } else if (h?.status === 'ditolak') {
        toast.error(`${labelDok(doc)}: ${h.pesan ?? 'pilihan ditolak.'}`);
      } else {
        toast.error(jawab.message ?? 'Gagal menyimpan dokumen.');
        if (jawab.status !== 400) onMuatUlang();
      }
    } catch {
      toast.error('Gagal terhubung ke server.');
    } finally {
      setSibuk(false);
    }
  }

  async function batalkanFinal(doc: DokLaporanCek) {
    setSibuk(true);
    try {
      if (await batalFinalDokumenTerpilih(doc, laporan.tahun)) onMuatUlang();
    } finally {
      setSibuk(false);
    }
  }

  const jumlahPilihan = aktif ? susunPilihan(aktif).length : 0;

  return (
    <div className="iki-cek-dok-layout">
      <aside className="iki-cek-tree" aria-label="Pohon dokumen">
        <div className="iki-cek-tree-head">
          <span>Dokumen {laporan.tahun}</span>
          <span>{laporan.dokumen.length}</span>
        </div>
        <div className="iki-cek-tree-list">
          {laporan.dokumen.map(doc => {
            const s = doc.ringkas;
            const meta: string[] = [];
            if (s.beda) meta.push(`${s.beda} beda`);
            if (s.belum_tertaut) meta.push(`${s.belum_tertaut} belum tertaut`);
            if (s.tidak_ketemu) meta.push(`${s.tidak_ketemu} tak ketemu`);
            if (s.ambigu) meta.push(`${s.ambigu} ambigu`);
            if (!meta.length) meta.push('sesuai semua');
            return (
              <button
                key={doc.id}
                type="button"
                className={`iki-cek-doc-item${doc.id === aktif?.id ? ' on' : ''}`}
                data-depth={Math.min(doc.kedalaman, 2)}
                aria-current={doc.id === aktif?.id ? 'true' : undefined}
                onClick={() => onAktif(doc.id)}
              >
                <span className="iki-cek-tree-jab">
                  {labelDok(doc)}
                  {doc.pucuk && <span className="iki-cek-badge pucuk">PUCUK</span>}
                  {doc.status === 'FINAL' && <span className="iki-cek-badge locked"><Lock size={10} /> FINAL</span>}
                  {doc.varian === 'CUSTOM' && <span className="iki-cek-badge custom">CUSTOM</span>}
                </span>
                <span className="iki-cek-tree-nama">{doc.nama?.trim() || `Dokumen #${doc.id}`}</span>
                <span className="iki-cek-tree-meta">{meta.join(' · ')}</span>
              </button>
            );
          })}
        </div>
        <div className="iki-cek-tree-foot">
          Pilih dokumen di kiri. Perubahan hanya dikirim untuk dokumen yang sedang dibuka.
        </div>
      </aside>

      <section className="iki-cek-detail">
        {!aktif ? (
          <p className="iki-cek-empty-note">Belum ada dokumen IKI {laporan.tahun}.</p>
        ) : (
          <>
            <div className="iki-cek-d-head">
              <div className="iki-cek-d-path">
                {aktif.pucuk ? 'Pucuk' : induk ? <>di bawah <b>{labelDok(induk)}</b></> : 'Tingkat belum pasti'}
              </div>
              <div className="iki-cek-d-title">
                <div>
                  <h3>{labelDok(aktif)}</h3>
                  <div className="iki-cek-d-nama">
                    {aktif.nama?.trim() || `Dokumen #${aktif.id}`}{aktif.nip ? ` · NIP ${aktif.nip}` : ''}
                  </div>
                </div>
                <div className="iki-cek-d-id">#{aktif.id}</div>
              </div>
              <div className="iki-cek-d-badges">
                {aktif.pucuk && <span className="iki-cek-badge pucuk">PUCUK</span>}
                {aktif.varian === 'CUSTOM' && <span className="iki-cek-badge custom">CUSTOM</span>}
                {aktif.varian === 'DIREKTUR' && <span className="iki-cek-badge dir">DIREKTUR</span>}
                {aktif.jenis === 'PERUBAHAN' && <span className="iki-cek-badge ubah">PERUBAHAN</span>}
                <span className={`iki-cek-badge ${aktif.status === 'FINAL' ? 'final' : 'draft'}`}>{aktif.status}</span>
                {aktif.status === 'FINAL' && <span className="iki-cek-badge locked"><Lock size={11} /> Terkunci</span>}
              </div>
            </div>

            {aktif.status === 'FINAL' && (
              <div className="iki-cek-locked-note">
                <Lock size={13} />
                <span>Dokumen FINAL terkunci — tidak bisa diubah dari sini. Selisih ditampilkan untuk dilihat saja.</span>
                {bolehBatalkanFinal && (
                  <button type="button" className="iki-cek-linkish" disabled={sibuk} onClick={() => void batalkanFinal(aktif)}>
                    Batalkan final
                  </button>
                )}
              </div>
            )}
            {aktif.varian === 'CUSTOM' && !aktif.customLengkap && (
              <div className="iki-cek-locked-note">
                <span>Peran kolom RHK dan Indikator belum ditandai. Tandai kolomnya lebih dulu di dokumen.</span>
              </div>
            )}

            {bolehUbahDok(aktif) && aktif.pasangan.some(p => p.status === 'beda' || p.status === 'belum_tertaut') && (
              <div className="iki-cek-doc-bulk">
                <button type="button" className="iki-cek-linkish" onClick={() => pilihSemuaBeda(aktif)}>
                  Pilih semua beda
                </button>
                <button type="button" className="iki-cek-linkish" onClick={() => biarkanSemua(aktif)}>
                  Biarkan semua
                </button>
              </div>
            )}

            {aktif.pasangan.length === 0 ? (
              <p className="iki-cek-empty-note">Dokumen ini belum punya kartu.</p>
            ) : aktif.pasangan.map(p => {
              const kartu = p.kartu;
              const kunci = kunciKartu(aktif.id, kartu.indeks);
              const manualId = manualKartu(aktif, p);
              const rowId = manualId != null ? manualId : p.renaksi_id;
              const row = rowId != null ? renaksiById.get(rowId) : null;
              const opsi = opsiKartu(aktif, p);
              const aksi = aksiKartu(aktif, p);
              const bisaPilihManual = bisaPilihBarisManual(aktif, p);
              const kolom = p.kolom.length ? p.kolom : [
                { label: 'RHK (outcome)', kartu: kartu.rhk, renaksi: row?.rhk ?? '', beda: Boolean(row && kartu.rhk.trim() !== row.rhk.trim()) },
                { label: 'Indikator', kartu: kartu.indikator, renaksi: row?.indikator ?? '', beda: Boolean(row && kartu.indikator.trim() !== row.indikator.trim()) },
                { label: 'Target tahunan', kartu: kartu.target_tahunan, renaksi: row?.target_tahunan ?? '', beda: Boolean(row && kartu.target_tahunan.trim() !== row.target_tahunan.trim()) },
                { label: 'Target TW', kartu: kartu.tw.join(' / '), renaksi: row ? row.target_tw.join(' / ') : '', beda: Boolean(row && kartu.tw.join('|') !== row.target_tw.join('|')) },
              ];
              return (
                <article key={kunci} className="iki-cek-kartu">
                  <div className="iki-cek-kartu-head">
                    <span className="iki-cek-kode">{kartu.kode}</span>
                    <div className="iki-cek-kartu-judul">
                      <div className="iki-cek-kartu-nama">{kartu.rhk}</div>
                      <div className="iki-cek-kartu-meta">
                        {kartu.indikator}
                        {row && manualId != null ? ` · baris #${row.renaksi_id} (pilihan manual)` : row ? ` · baris #${row.renaksi_id}` : ''}
                      </div>
                    </div>
                    <span className={`iki-cek-badge ${manualId != null ? 'beda' : KELAS_STATUS[p.status]}`}>
                      {manualId != null ? 'Dipilih manual' : LABEL_STATUS[p.status]}
                    </span>
                  </div>

                  {(p.status !== 'cocok' || p.kolom.some(k => k.beda)) && (
                    <table className="iki-cek-cmp">
                      <thead>
                        <tr>
                          <th>Kolom</th>
                          <th>Sekarang (IKI)</th>
                          <th>Renaksi {laporan.tahun}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {kolom.map((k, i) => {
                          const label = String(k.label);
                          const beda = Boolean(k.beda);
                          if (label.toLowerCase().startsWith('target tw')) {
                            const twKartu = kartu.tw;
                            const twRenaksi = row?.target_tw ?? ['', '', '', ''];
                            return (
                              <tr key={`${label}-${i}`}>
                                <td className="iki-cek-cmp-lbl">{label}</td>
                                <td className={beda ? 'iki-cek-cmp-old' : ''}>
                                  {TW_LABEL.map((q, qi) => (
                                    <span key={q} className={`iki-cek-tw${beda && twKartu[qi] !== twRenaksi[qi] ? ' old' : ''}`}>
                                      <span className="iki-cek-tw-q">{q}</span>{twKartu[qi] || '—'}
                                    </span>
                                  ))}
                                </td>
                                <td className={beda ? 'iki-cek-cmp-new' : ''}>
                                  {TW_LABEL.map((q, qi) => (
                                    <span key={q} className={`iki-cek-tw${beda && twKartu[qi] !== twRenaksi[qi] ? ' new' : ''}`}>
                                      <span className="iki-cek-tw-q">{q}</span>{twRenaksi[qi] || '—'}
                                    </span>
                                  ))}
                                </td>
                              </tr>
                            );
                          }
                          return (
                            <tr key={`${label}-${i}`}>
                              <td className="iki-cek-cmp-lbl">{label}</td>
                              <td className={beda ? 'iki-cek-cmp-old' : ''}>{String(k.kartu) || '—'}</td>
                              <td className={beda ? 'iki-cek-cmp-new' : ''}>{String(k.renaksi) || '—'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}

                  {(p.mirip ?? []).length > 0 && (
                    <div className="iki-cek-kartu-mirip">
                      <div className="iki-cek-cell-m">Mirip</div>
                      {(p.mirip ?? []).map(m => {
                        const mr = renaksiById.get(m.renaksi_id);
                        if (!mr) return null;
                        const bisaPilihMirip = bolehUbahDok(aktif) && p.renaksi_id == null
                          && p.calon.includes(m.renaksi_id);
                        return (
                          <div key={m.renaksi_id} className="iki-cek-cell-s">
                            #{mr.renaksi_id} · {mr.level} — {mr.indikator} · {Math.round(m.skor * 100)}%
                            {' '}({m.alasan.join('; ')})
                            {bisaPilihMirip && (
                              <button type="button" className="iki-cek-linkish" onClick={() => setPicker({ doc: aktif, p })}>
                                Pilih
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="iki-cek-kartu-foot">
                    {aktif.status !== 'DRAFT' ? (
                      <span className="iki-cek-kartu-hint">
                        <Lock size={12} /> Terkunci — dokumen FINAL tidak bisa diubah dari sini
                      </span>
                    ) : !aktif.customLengkap ? (
                      <span className="iki-cek-kartu-hint">Peran kolom RHK dan Indikator belum ditandai.</span>
                    ) : p.status === 'cocok' ? (
                      <span className="iki-cek-kartu-hint">Isi dan tautan sudah sesuai.</span>
                    ) : opsi.length > 0 ? (
                      <>
                        <span className="iki-cek-kartu-hint">
                          {p.status === 'beda' ? 'Pilih tindakan untuk kartu ini.' : 'Tautkan kartu ke baris Renaksi.'}
                        </span>
                        <div className="iki-cek-pilih" role="radiogroup" aria-label={`Aksi kartu ${kartu.kode}`}>
                          {opsi.map(o => (
                            <label key={o.nilai} className="iki-cek-opt">
                              <input
                                type="radio"
                                name={`cek-${aktif.id}-${kartu.indeks}`}
                                value={o.nilai}
                                checked={aksi === o.nilai}
                                onChange={() => setAksi(aktif.id, kartu.indeks, o.nilai)}
                              />
                              <span>{o.label}</span>
                            </label>
                          ))}
                        </div>
                      </>
                    ) : bisaPilihManual ? (
                      <>
                        <span className="iki-cek-kartu-hint">
                          {p.status === 'ambigu'
                            ? 'Beberapa baris Renaksi cocok — pilih baris manual.'
                            : p.status === 'tingkat_belum_pasti'
                              ? 'Tingkat belum pasti — pilih baris manual.'
                              : 'Belum ada baris Renaksi yang cocok — pilih baris manual.'}
                        </span>
                        <button type="button" className="iki-cek-linkish" onClick={() => setPicker({ doc: aktif, p })}>
                          Pilih baris Renaksi…
                        </button>
                      </>
                    ) : (
                      <span className="iki-cek-kartu-hint">Tidak ada tindakan untuk kartu ini.</span>
                    )}
                  </div>
                </article>
              );
            })}
          </>
        )}
      </section>

      <footer className="iki-cek-dok-foot">
        <div className="iki-cek-action-info">
          <b>{jumlahPilihan} pilihan perubahan</b>
          <span>{aktif ? `${labelDok(aktif)} · ${aktif.status}${aktif.status === 'FINAL' ? ' (terkunci)' : ''}` : 'Pilih dokumen'}</span>
        </div>
        <div className="iki-cek-action-acts">
          <PrimaButton variant="ghost" onClick={onTutup} disabled={sibuk}>Tutup</PrimaButton>
          <PrimaButton
            variant="primary"
            disabled={sibuk || !aktif || aktif.status !== 'DRAFT' || !aktif.customLengkap || jumlahPilihan === 0}
            onClick={() => void simpanDokumen()}
          >
            {sibuk ? 'Menyimpan…' : 'Simpan dokumen ini'}
          </PrimaButton>
        </div>
      </footer>

      {picker && (
        <PilihBarisRenaksi
          kartu={picker.p}
          renaksi={laporan.renaksi}
          mirip={picker.p.mirip ?? []}
          terpakai={terpakaiUntuk(pemilik, kunciKartu(picker.doc.id, picker.p.kartu.indeks))}
          onPilih={id => pilihManual(picker.doc, picker.p, id)}
          onTutup={() => setPicker(null)}
        />
      )}
    </div>
  );
}
