'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, ExternalLink, Lock, Search } from 'lucide-react';
import { toast } from 'sonner';
import PrimaButton from '@/components/ui/PrimaButton';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import type { LaporanCek, DokLaporanCek, PilihanKartu } from '@/lib/iki/cek-renaksi';
import type { PasanganKartu, StatusKartu } from '@/lib/iki/pasangkan-renaksi';
import PilihBarisRenaksi from './PilihBarisRenaksi';
import {
  batalFinalDokumen, type DokumenKirim, type JawabTerap, type PilihanKirim,
} from '../_lib/cek-renaksi-klien';

interface Props {
  laporan: LaporanCek;
  bolehBatalkanFinal: boolean;
  onMuatUlang: () => void;
  onTerapkan: (dokumen: DokumenKirim[]) => Promise<JawabTerap>;
}

type Saring = 'semua' | 'beda' | 'belum_tertaut' | 'tidak_ketemu' | 'ambigu'
  | 'tingkat_belum_pasti' | 'peran_belum_ditandai' | 'cocok';

interface PilihanLokal {
  dipilih: boolean;
  manual?: number;
}

const LABEL_STATUS: Record<StatusKartu, string> = {
  beda: 'Beda',
  belum_tertaut: 'Belum tertaut',
  tidak_ketemu: 'Tidak ketemu',
  ambigu: 'Ambigu',
  tingkat_belum_pasti: 'Tingkat belum pasti',
  peran_belum_ditandai: 'Peran belum ditandai',
  cocok: 'Cocok',
};

const KELAS_STATUS: Record<StatusKartu, string> = {
  beda: 'beda',
  belum_tertaut: 'belum',
  tidak_ketemu: 'tidak',
  ambigu: 'ambigu',
  tingkat_belum_pasti: 'tingkat',
  peran_belum_ditandai: 'peran',
  cocok: 'cocok',
};

const kunciKartu = (dokumenId: number, indeks: number) => `${dokumenId}:${indeks}`;

function labelDok(doc: DokLaporanCek) {
  return doc.jabatan?.trim() || `Dokumen #${doc.id}`;
}

/** Opsi 1 — laporan penuh cek IKI vs Renaksi: ringkasan, saring, kartu per dokumen, aksi terapkan. */
export default function CekRenaksiLaporan({ laporan, bolehBatalkanFinal, onMuatUlang, onTerapkan }: Props) {
  const [saring, setSaring] = useState<Saring>('semua');
  const [cari, setCari] = useState('');
  const [lipat, setLipat] = useState<Set<number>>(new Set());
  const [pilihan, setPilihan] = useState<Record<string, PilihanLokal>>({});
  const [picker, setPicker] = useState<{ doc: DokLaporanCek; p: PasanganKartu } | null>(null);
  const [sibuk, setSibuk] = useState(false);

  const renaksiById = useMemo(
    () => new Map(laporan.renaksi.map(r => [r.renaksi_id, r])),
    [laporan.renaksi],
  );

  const pemilik = useMemo(() => {
    const peta = new Map<number, string>();
    for (const doc of laporan.dokumen) {
      for (const p of doc.pasangan) {
        if (p.renaksi_id != null) peta.set(p.renaksi_id, kunciKartu(doc.id, p.kartu.indeks));
      }
    }
    for (const [k, v] of Object.entries(pilihan)) {
      if (v.manual != null) peta.set(v.manual, k);
    }
    return peta;
  }, [laporan.dokumen, pilihan]);

  function defaultDipilih(doc: DokLaporanCek, p: PasanganKartu) {
    return doc.status === 'DRAFT' && doc.customLengkap && (p.status === 'beda' || p.status === 'belum_tertaut');
  }

  function dipilihKartu(doc: DokLaporanCek, p: PasanganKartu) {
    const k = kunciKartu(doc.id, p.kartu.indeks);
    return pilihan[k]?.dipilih ?? defaultDipilih(doc, p);
  }

  function manualKartu(doc: DokLaporanCek, p: PasanganKartu) {
    return pilihan[kunciKartu(doc.id, p.kartu.indeks)]?.manual ?? null;
  }

  function setCentang(doc: DokLaporanCek, p: PasanganKartu, nilai: boolean) {
    const k = kunciKartu(doc.id, p.kartu.indeks);
    setPilihan(prev => ({ ...prev, [k]: { ...prev[k], dipilih: nilai } }));
  }

  function pilihManual(doc: DokLaporanCek, p: PasanganKartu, rowId: number) {
    const k = kunciKartu(doc.id, p.kartu.indeks);
    setPilihan(prev => ({ ...prev, [k]: { dipilih: true, manual: rowId } }));
    setPicker(null);
  }

  function terpakaiUntuk(kunciSendiri: string) {
    const set = new Set<number>();
    for (const [id, pemilikKunci] of pemilik) {
      if (pemilikKunci !== kunciSendiri) set.add(id);
    }
    return set;
  }

  function cocokSaring(p: PasanganKartu) {
    return saring === 'semua' || p.status === saring;
  }

  function cocokCari(doc: DokLaporanCek, p: PasanganKartu) {
    const q = cari.trim().toLowerCase();
    if (!q) return true;
    const row = p.renaksi_id != null ? renaksiById.get(p.renaksi_id) : null;
    const calon = p.calon.map(id => {
      const r = renaksiById.get(id);
      return r ? `${r.rhk} ${r.indikator} ${r.nama}` : '';
    }).join(' ');
    return [doc.jabatan, doc.nama, doc.nip, p.kartu.kode, p.kartu.rhk, p.kartu.indikator, row?.rhk, row?.indikator, calon]
      .join(' ').toLowerCase().includes(q);
  }

  function barisTampil(doc: DokLaporanCek) {
    return doc.pasangan.filter(p => cocokSaring(p) && cocokCari(doc, p));
  }

  function susunDokumen(mode: 'samakan' | 'tautkan'): DokumenKirim[] {
    const hasil: DokumenKirim[] = [];
    for (const doc of laporan.dokumen) {
      if (doc.status !== 'DRAFT' || !doc.customLengkap) continue;
      const pilihanKirim: PilihanKirim[] = [];
      for (const p of doc.pasangan) {
        if (!dipilihKartu(doc, p)) continue;
        const manualId = manualKartu(doc, p);
        const biasa = p.status === 'beda' || p.status === 'belum_tertaut';
        if (!biasa && manualId == null) continue;
        const aksi: PilihanKartu['aksi'] = (mode === 'tautkan' || p.status === 'belum_tertaut') ? 'tautkan' : 'samakan';
        pilihanKirim.push({
          index: p.kartu.indeks,
          aksi,
          ...(manualId != null ? { renaksi_id: manualId } : {}),
        });
      }
      if (pilihanKirim.length) {
        hasil.push({
          dokumen_id: doc.id,
          expected_version: doc.version ?? 0,
          pilihan: pilihanKirim,
        });
      }
    }
    return hasil;
  }

  async function terapkan(mode: 'samakan' | 'tautkan') {
    const dokumen = susunDokumen(mode);
    if (!dokumen.length) {
      toast.info('Belum ada kartu dipilih. Centang kartu DRAFT yang mau diterapkan.');
      return;
    }
    const rincian = dokumen.map(d => {
      const doc = laporan.dokumen.find(x => x.id === d.dokumen_id);
      const samakan = d.pilihan.filter(x => x.aksi === 'samakan').length;
      const tautkan = d.pilihan.length - samakan;
      return `${doc ? labelDok(doc) : `Dokumen #${d.dokumen_id}`} — ${d.pilihan.length} kartu: ${samakan} disamakan, ${tautkan} ditautkan`;
    });
    const ya = await confirmDialog({
      title: `Terapkan ke dokumen DRAFT?`,
      message: `Perubahan berikut akan ditulis ke dokumen IKI ${laporan.tahun}. Kartu yang disamakan ikut ditautkan ke baris Renaksi ${laporan.tahun}.\n\n${rincian.join('\n')}`,
      confirmLabel: mode === 'tautkan' ? 'Tautkan sekarang' : 'Terapkan sekarang',
      variant: mode === 'tautkan' ? 'primary' : 'warning',
    });
    if (!ya) return;
    setSibuk(true);
    try {
      const jawab = await onTerapkan(dokumen);
      if (jawab.ok && jawab.hasil) {
        for (const h of jawab.hasil) {
          const doc = laporan.dokumen.find(d => d.id === h.dokumen_id);
          const nama = doc ? labelDok(doc) : `Dokumen #${h.dokumen_id}`;
          if (h.status === 'berhasil') {
            toast.success(`${nama}: ${h.samakan ?? 0} disamakan, ${h.tautkan ?? 0} ditautkan.`);
          } else if (h.status === 'bentrok') {
            toast.warning(`${nama}: versi bentrok — muat ulang laporan.`);
          } else if (h.status === 'terkunci') {
            toast.warning(`${nama}: dokumen FINAL terkunci.`);
          } else {
            toast.error(`${nama}: ${h.pesan ?? 'pilihan ditolak.'}`);
          }
        }
      } else {
        toast.error(jawab.message ?? 'Gagal menerapkan pilihan.');
      }
      if (jawab.status !== 400) onMuatUlang();
    } catch {
      toast.error('Gagal terhubung ke server.');
    } finally {
      setSibuk(false);
    }
  }

  async function batalkanFinal(doc: DokLaporanCek) {
    const ya = await confirmDialog({
      title: 'Batalkan final dokumen ini?',
      message: `Dokumen ${labelDok(doc)} ${laporan.tahun} akan kembali menjadi DRAFT. Riwayat versi FINAL tetap disimpan. Hanya Admin; tindakan tercatat di audit.`,
      confirmLabel: 'Batalkan final',
      variant: 'danger',
    });
    if (!ya) return;
    setSibuk(true);
    try {
      const jawab = await batalFinalDokumen(doc.id);
      if (!jawab.ok) {
        toast.error(jawab.message ?? 'Gagal membatalkan final.');
        return;
      }
      toast.success('Status final dibatalkan.');
      onMuatUlang();
    } catch {
      toast.error('Gagal terhubung ke server.');
    } finally {
      setSibuk(false);
    }
  }

  const semuaChip: { id: Saring; label: string; n: number }[] = [
    { id: 'semua', label: 'Semua', n: laporan.ringkas.kartu },
    { id: 'beda', label: 'Beda', n: laporan.ringkas.beda },
    { id: 'belum_tertaut', label: 'Belum tertaut', n: laporan.ringkas.belum_tertaut },
    { id: 'tidak_ketemu', label: 'Tidak ketemu', n: laporan.ringkas.tidak_ketemu },
    { id: 'ambigu', label: 'Ambigu', n: laporan.ringkas.ambigu },
    { id: 'tingkat_belum_pasti', label: 'Tingkat belum pasti', n: laporan.ringkas.tingkat_belum_pasti },
    { id: 'peran_belum_ditandai', label: 'Peran belum ditandai', n: laporan.ringkas.peran_belum_ditandai },
    { id: 'cocok', label: 'Cocok', n: laporan.ringkas.cocok },
  ];
  const chips = semuaChip.filter(c => c.id === 'semua' || c.n > 0);

  const dokTampil = laporan.dokumen
    .map(doc => ({ doc, baris: barisTampil(doc) }))
    .filter(x => x.baris.length > 0 || saring === 'semua' && cari.trim() === '');

  const rencanaKirim = susunDokumen('samakan');
  const jumlahDipilih = rencanaKirim.reduce((a, d) => a + d.pilihan.length, 0);
  const jumlahDok = rencanaKirim.length;
  const perluTindakan = laporan.ringkas.beda + laporan.ringkas.tidak_ketemu + laporan.ringkas.ambigu
    + laporan.ringkas.tingkat_belum_pasti + laporan.ringkas.peran_belum_ditandai;

  return (
    <div className="iki-cek-laporan">
      <section className="iki-cek-overview" aria-label="Ringkasan hasil cek">
        <div className="iki-cek-stat">
          <span className="iki-cek-stat-k">Dokumen</span>
          <span className="iki-cek-stat-v">{laporan.ringkas.dokumen}</span>
          <span className="iki-cek-stat-d">{laporan.ringkas.draft} DRAFT · {laporan.ringkas.final} FINAL</span>
        </div>
        <div className="iki-cek-stat">
          <span className="iki-cek-stat-k">Kartu diperiksa</span>
          <span className="iki-cek-stat-v">{laporan.ringkas.kartu}</span>
          <span className="iki-cek-stat-d">{laporan.ringkas.belum_tertaut} kartu belum tertaut</span>
        </div>
        <div className="iki-cek-stat">
          <span className="iki-cek-stat-k">Sesuai</span>
          <span className="iki-cek-stat-v">{laporan.ringkas.cocok + laporan.ringkas.belum_tertaut}</span>
          <span className="iki-cek-stat-d">{laporan.ringkas.cocok} tertaut · {laporan.ringkas.belum_tertaut} belum tertaut</span>
        </div>
        <div className="iki-cek-stat">
          <span className="iki-cek-stat-k">Perlu tindakan</span>
          <span className="iki-cek-stat-v iki-cek-stat-gold">{perluTindakan}</span>
          <span className="iki-cek-stat-d">{laporan.ringkas.beda} beda · {laporan.ringkas.tidak_ketemu} tidak ketemu · {laporan.ringkas.ambigu} ambigu</span>
        </div>
      </section>

      <div className="iki-cek-filterbar">
        <div className="iki-cek-chips" role="group" aria-label="Saring status kartu">
          {chips.map(c => (
            <button key={c.id} type="button" className={`iki-cek-chip${saring === c.id ? ' on' : ''}`} onClick={() => setSaring(c.id)}>
              {c.label} <b>{c.n}</b>
            </button>
          ))}
        </div>
        <label className="iki-cek-search">
          <Search size={15} />
          <input value={cari} onChange={e => setCari(e.target.value)} placeholder="Cari jabatan, RHK, atau indikator…" />
        </label>
      </div>

      {dokTampil.length === 0 ? (
        <p className="iki-cek-empty-note">
          {laporan.dokumen.length === 0 ? `Belum ada dokumen IKI ${laporan.tahun}.` : 'Tidak ada kartu yang cocok dengan saringan ini.'}
        </p>
      ) : dokTampil.map(({ doc, baris }) => {
        const tertutup = lipat.has(doc.id);
        const s = doc.ringkas;
        return (
          <article key={doc.id} className={`iki-cek-doc${doc.status === 'FINAL' ? ' final' : ''}`} data-depth={Math.min(doc.kedalaman, 2)}>
            <div className="iki-cek-doc-head">
              <button
                type="button"
                className="iki-cek-doc-toggle"
                aria-expanded={!tertutup}
                onClick={() => setLipat(prev => {
                  const next = new Set(prev);
                  if (next.has(doc.id)) next.delete(doc.id); else next.add(doc.id);
                  return next;
                })}
              >
                {tertutup ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                <span className="iki-cek-doc-id">
                  <span className="iki-cek-doc-jab">
                    <span>{labelDok(doc)}</span>
                    {doc.pucuk && <span className="iki-cek-badge pucuk">PUCUK</span>}
                    {doc.varian === 'CUSTOM' && <span className="iki-cek-badge custom">CUSTOM</span>}
                    {doc.varian === 'DIREKTUR' && <span className="iki-cek-badge dir">DIREKTUR</span>}
                    {doc.jenis === 'PERUBAHAN' && <span className="iki-cek-badge ubah">PERUBAHAN</span>}
                    {doc.induk_id != null && <span className="iki-cek-badge tkt">di bawah atasan</span>}
                    <span className={`iki-cek-badge ${doc.status === 'FINAL' ? 'final' : 'draft'}`}>{doc.status}</span>
                    {doc.status === 'FINAL' && <span className="iki-cek-badge locked"><Lock size={11} /> Terkunci</span>}
                  </span>
                  <span className="iki-cek-doc-nama">
                    {doc.nama?.trim() || `Dokumen #${doc.id}`}{doc.nip ? ` · NIP ${doc.nip}` : ''}
                  </span>
                </span>
                <span className="iki-cek-doc-sum">
                  {s.kartu} kartu · {s.cocok} cocok · {s.beda} beda · {s.belum_tertaut} belum tertaut
                </span>
              </button>
              <a className="iki-cek-doc-open" href={`/iki/${doc.id}`}>
                Buka dokumen <ExternalLink size={13} />
              </a>
            </div>
            {!tertutup && (
              <div className="iki-cek-doc-body">
                {doc.status === 'FINAL' && (
                  <div className="iki-cek-locked-note">
                    <Lock size={13} />
                    <span>Dokumen FINAL tidak bisa diubah dari sini. Selisih ditampilkan untuk dilihat saja.</span>
                    {bolehBatalkanFinal && (
                      <button type="button" className="iki-cek-linkish" disabled={sibuk} onClick={() => void batalkanFinal(doc)}>
                        Batalkan final
                      </button>
                    )}
                  </div>
                )}
                {doc.varian === 'CUSTOM' && !doc.customLengkap && (
                  <div className="iki-cek-locked-note">
                    <span>Peran kolom RHK dan Indikator belum ditandai. Tandai kolomnya lebih dulu di dokumen.</span>
                  </div>
                )}
                {baris.length === 0 ? (
                  <p className="iki-cek-note">Tidak ada kartu yang cocok dengan saringan ini.</p>
                ) : (
                  <div className="iki-cek-table-wrap">
                    <table className="iki-cek-tbl">
                      <thead>
                        <tr>
                          <th className="iki-cek-col-check">Pilih</th>
                          <th>Kartu IKI {laporan.tahun}</th>
                          <th>Renaksi {laporan.tahun}</th>
                          <th>Selisih</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {baris.map(p => {
                          const kartu = p.kartu;
                          const kunci = kunciKartu(doc.id, kartu.indeks);
                          const manualId = manualKartu(doc, p);
                          const row = manualId != null ? renaksiById.get(manualId) : (p.renaksi_id != null ? renaksiById.get(p.renaksi_id) : null);
                          const tampilBisa = doc.status === 'DRAFT' && doc.customLengkap
                            && (p.status === 'beda' || p.status === 'belum_tertaut' || manualId != null);
                          const bisaPilihManual = doc.status === 'DRAFT' && doc.customLengkap
                            && (p.status === 'tidak_ketemu' || p.status === 'ambigu' || p.status === 'tingkat_belum_pasti');
                          const beda = p.kolom.filter(k => k.beda);
                          return (
                            <tr key={kunci}>
                              <td className="iki-cek-col-check">
                                {tampilBisa ? (
                                  <input
                                    type="checkbox"
                                    className="iki-cek-check"
                                    checked={dipilihKartu(doc, p)}
                                    onChange={e => setCentang(doc, p, e.target.checked)}
                                    aria-label={`Pilih kartu ${kartu.kode} ${labelDok(doc)}`}
                                  />
                                ) : null}
                              </td>
                              <td>
                                <div className="iki-cek-cell-m">{kartu.kode}</div>
                                <div className="iki-cek-cell-t">{kartu.rhk}</div>
                                <div className="iki-cek-cell-s">Indikator: {kartu.indikator}</div>
                                {kartu.rhk_intervensi && <div className="iki-cek-cell-m">RHK atasan: {kartu.rhk_intervensi}</div>}
                              </td>
                              <td>
                                {row ? (
                                  <>
                                    <div className="iki-cek-cell-m">baris #{row.renaksi_id} · {row.level}{manualId != null ? ' · pilihan manual' : ''}</div>
                                    <div className="iki-cek-cell-t">{row.rhk}</div>
                                    <div className="iki-cek-cell-s">Indikator: {row.indikator} · target {row.target_tahunan}</div>
                                  </>
                                ) : p.calon.length > 0 ? (
                                  <>
                                    <div className="iki-cek-cell-m">{p.calon.length} calon baris</div>
                                    {p.calon.slice(0, 3).map(id => {
                                      const r = renaksiById.get(id);
                                      return r ? (
                                        <div key={id} className="iki-cek-cell-s">#{r.renaksi_id} · {r.level} — {r.indikator} · target {r.target_tahunan}</div>
                                      ) : null;
                                    })}
                                  </>
                                ) : (
                                  <div className="iki-cek-cell-s">
                                    {p.status === 'tingkat_belum_pasti'
                                      ? 'Tingkat belum pasti — pilih baris manual.'
                                      : p.status === 'ambigu'
                                        ? 'Beberapa baris cocok — pilih baris manual.'
                                        : p.status === 'peran_belum_ditandai'
                                          ? 'Tandai peran kolom RHK dan Indikator lebih dulu.'
                                          : 'Tidak ada baris Renaksi yang cocok.'}
                                  </div>
                                )}
                                {bisaPilihManual && (
                                  <div className="iki-cek-row-actions">
                                    <button type="button" className="iki-cek-linkish" onClick={() => setPicker({ doc, p })}>
                                      Pilih baris Renaksi…
                                    </button>
                                  </div>
                                )}
                              </td>
                              <td>
                                {p.status === 'cocok' ? (
                                  <span className="iki-cek-cell-s">Tidak ada selisih.</span>
                                ) : p.status === 'belum_tertaut' && beda.length === 0 ? (
                                  <span className="iki-cek-cell-s">Isi sama. Tautan Renaksi belum terpasang.</span>
                                ) : beda.length > 0 ? (
                                  beda.map(k => (
                                    <span key={k.label} className="iki-cek-diff">
                                      <b>{k.label}</b> {k.kartu || '—'} <span className="iki-cek-arrow">→</span> {k.renaksi || '—'}
                                    </span>
                                  ))
                                ) : (
                                  <span className="iki-cek-cell-s">{p.status === 'beda' ? 'Pilih baris Renaksi dulu.' : '—'}</span>
                                )}
                              </td>
                              <td>
                                <span className={`iki-cek-badge ${KELAS_STATUS[p.status]}`}>{LABEL_STATUS[p.status]}</span>
                                {doc.status === 'FINAL' && <span className="iki-cek-badge locked"><Lock size={11} /> Terkunci</span>}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </article>
        );
      })}

      <footer className="iki-cek-actionbar" aria-label="Aksi terapkan">
        <div className="iki-cek-action-info">
          <b>{jumlahDipilih} kartu di {jumlahDok} dokumen DRAFT dipilih</b>
          <span>Hanya DRAFT yang bisa diubah · FINAL terkunci · Uraian &amp; Target Aksi TW tidak disentuh</span>
        </div>
        <div className="iki-cek-action-acts">
          <PrimaButton variant="ghost" disabled={jumlahDipilih === 0 || sibuk} onClick={() => void terapkan('tautkan')}>
            Tautkan saja ({jumlahDipilih})
          </PrimaButton>
          <PrimaButton variant="primary" disabled={jumlahDipilih === 0 || sibuk} onClick={() => void terapkan('samakan')}>
            {sibuk ? 'Memproses…' : `Terapkan & timpa (${jumlahDipilih})`}
          </PrimaButton>
        </div>
      </footer>

      {picker && (
        <PilihBarisRenaksi
          kartu={picker.p}
          renaksi={laporan.renaksi}
          terpakai={terpakaiUntuk(kunciKartu(picker.doc.id, picker.p.kartu.indeks))}
          onPilih={id => pilihManual(picker.doc, picker.p, id)}
          onTutup={() => setPicker(null)}
        />
      )}
    </div>
  );
}
