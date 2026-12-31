'use client';

// Master PJ global (docs/konsep/pk/CONCEPT-pk-buat-otomatis-pj.md §2).
// tabel inline: sunting di form, tulis hanya saat Simpan.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, RefreshCw, Save, UserPlus, Users } from 'lucide-react';
import PrimaButton from '@/components/ui/PrimaButton';
import SoftSelect from '@/components/ui/SoftSelect';
import {
  cariDuplikatPj, labelPj, peringatanTagPj,
  type PjInput, type PjMaster, type UnitPjRingkas,
} from '@/lib/renaksi/pj';
import type { ImportPjRow } from '@/lib/renaksi/import-pj';
import ImportPjModal from './ImportPjModal';

type Notif = { type: 'success' | 'info' | 'warning' | 'error'; message: string };
type BarisDraft = PjInput & { _key: string };
type UnitOpsi = UnitPjRingkas & { nama_unit: string };
type MappingBlud = { unit_pk: string; blud_pj_label: string };

interface Props {
  bolehUbah: boolean;
  notify: (message: string, type?: Notif['type']) => void;
}

const inputCls = 'w-full rounded border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-[#EF9F27] focus:outline-none';

export default function MasterPjPanel({ bolehUbah, notify }: Props) {
  const [rows, setRows] = useState<BarisDraft[]>([]);
  const [units, setUnits] = useState<UnitOpsi[]>([]);
  const [mapping, setMapping] = useState<MappingBlud[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const seq = useRef(0);
  const kunci = () => `pj-${Date.now()}-${++seq.current}`;

  const muat = useCallback(async (signal?: AbortSignal) => {
    try {
      const [rPj, rUnit] = await Promise.all([
        fetch('/api/rencana-aksi/pj?include_inactive=true', { cache: 'no-store', signal }),
        fetch('/api/rencana-aksi/pj/units', { cache: 'no-store', signal }),
      ]);
      const bPj = await rPj.json() as { ok: boolean; rows?: PjMaster[]; error?: string };
      if (!rPj.ok || !bPj.ok) throw new Error(bPj.error || 'Gagal memuat Master PJ');
      const bUnit = await rUnit.json() as { ok: boolean; units?: UnitOpsi[]; mapping?: MappingBlud[]; error?: string };
      if (!rUnit.ok || !bUnit.ok) throw new Error(bUnit.error || 'Gagal memuat unit kerja');
      if (signal?.aborted) return;
      setRows((bPj.rows ?? []).map(p => ({
        id: p.id, nama: p.nama, jabatan: p.jabatan, unit_kerja: p.unit_kerja,
        nip: p.nip, blud_pj_label: p.blud_pj_label, active: p.active, _key: kunci(),
      })));
      setUnits(bUnit.units ?? []);
      setMapping(bUnit.mapping ?? []);
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      notify((e as Error).message || 'Gagal memuat Master PJ', 'error');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    const c = new AbortController();
    queueMicrotask(() => {
      if (c.signal.aborted) return;
      setLoading(true);
      void muat(c.signal);
    });
    return () => c.abort();
  }, [muat]);

  const unitAktif = useMemo(() => units.filter(u => u.active), [units]);

  function ubah(key: string, patch: Partial<PjInput>) {
    setRows(prev => prev.map(r => r._key === key ? { ...r, ...patch } : r));
  }

  function tambah() {
    setRows(prev => [...prev, {
      nama: '', jabatan: '', unit_kerja: '', nip: null, blud_pj_label: null, active: true, _key: kunci(),
    }]);
  }

  function terapkanImpor(impor: ImportPjRow[]) {
    setRows(prev => [...prev, ...impor.map(r => ({
      nama: r.nama, jabatan: r.jabatan, unit_kerja: r.unit_kerja,
      nip: r.nip, blud_pj_label: r.blud_pj_label, active: r.active, _key: kunci(),
    }))]);
  }

  function peringatan(r: BarisDraft): string[] {
    if (!r.nama.trim() || !r.jabatan.trim() || !r.unit_kerja.trim()) return [];
    const pjMaster: PjMaster = {
      id: r.id ?? 0, nama: r.nama, jabatan: r.jabatan, unit_kerja: r.unit_kerja,
      nip: r.nip ?? null, blud_pj_label: r.blud_pj_label ?? null, active: r.active,
    };
    const lainDaftar: PjMaster[] = rows
      .filter(x => x._key !== r._key)
      .map((x, i) => ({
        id: x.id ?? -(i + 1), nama: x.nama, jabatan: x.jabatan, unit_kerja: x.unit_kerja,
        nip: x.nip ?? null, blud_pj_label: x.blud_pj_label ?? null, active: x.active,
      }));
    const dup = cariDuplikatPj(
      { id: r.id, nama: r.nama, jabatan: r.jabatan, unit_kerja: r.unit_kerja, nip: r.nip ?? null, active: r.active },
      lainDaftar,
    );
    const lain = peringatanTagPj('sub-kegiatan', pjMaster, units, mapping);
    return [...new Set([...dup, ...lain])];
  }

  async function simpan() {
    if (!bolehUbah || saving || loading) return;
    const polaBlokir = /duplikat|sudah ada|NIP sudah|tidak ada di Master Unit Kerja/i;
    const bermasalah = rows
      .map(r => ({ warn: peringatan(r) }))
      .find(x => x.warn.some(w => polaBlokir.test(w)));
    if (bermasalah) {
      const pesan = bermasalah.warn.find(w => polaBlokir.test(w)) ?? bermasalah.warn[0];
      notify(`${pesan} Perbaiki dulu sebelum menyimpan.`, 'error');
      return;
    }
    const kosong = rows.find(r => !r.nama.trim() || !r.jabatan.trim() || !r.unit_kerja.trim());
    if (kosong) {
      notify('Nama, jabatan, dan unit kerja wajib diisi untuk setiap baris.', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/rencana-aksi/pj', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rows: rows.map(r => ({
            ...(r.id != null ? { id: r.id } : {}),
            nama: r.nama.trim(), jabatan: r.jabatan.trim(), unit_kerja: r.unit_kerja,
            nip: (r.nip ?? '').trim() || null, blud_pj_label: (r.blud_pj_label ?? '').trim() || null,
            active: r.active,
          })),
        }),
      });
      const b = await res.json() as { ok: boolean; inserted?: number; updated?: number; error?: string };
      if (!res.ok || !b.ok) throw new Error(b.error || 'Gagal menyimpan Master PJ');
      notify(`Master PJ tersimpan: ${b.inserted ?? 0} baru, ${b.updated ?? 0} diubah.`, 'success');
      setLoading(true);
      await muat();
    } catch (e) {
      notify((e as Error).message || 'Gagal menyimpan Master PJ', 'error');
    } finally {
      setSaving(false);
    }
  }

  const unitLabel = (u: UnitOpsi) => `${u.nama_unit} · ${u.level}${u.active ? '' : ' (nonaktif)'}`;

  return (
    <div className="flex-1 overflow-y-auto p-4 md:p-6">
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-800">
              <Users className="h-4 w-4 shrink-0 text-[#7C5CFC]" /> Master Penanggung Jawab (PJ)
            </h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-500">
              Daftar PJ bersifat global (tidak per tahun). Nama pejabat per tahun tetap diisi di Master Pejabat PK.
              Tag PJ dipakai di Data Entry Renaksi dan menjadi dasar buat otomatis Form PK.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <PrimaButton variant="ghost" iconLeft={<RefreshCw size={14} />}
              onClick={() => { setLoading(true); void muat(); }} disabled={loading || saving}>
              Muat ulang
            </PrimaButton>
            <PrimaButton variant="ghost" iconLeft={<UserPlus size={14} />} onClick={tambah}
              disabled={!bolehUbah || loading || saving}>
              Tambah PJ
            </PrimaButton>
            <PrimaButton variant="ghost" onClick={() => setImportOpen(true)}
              disabled={!bolehUbah || loading || saving}>
              Impor
            </PrimaButton>
            <PrimaButton variant="purple" iconLeft={<Save size={14} />} onClick={() => void simpan()}
              disabled={!bolehUbah || loading || saving}
              data-tooltip={!bolehUbah ? 'Izin Data Entry Anda hanya melihat' : undefined}>
              {saving ? 'Menyimpan…' : 'Simpan'}
            </PrimaButton>
          </div>
        </div>

        {!bolehUbah && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800">
            Izin Data Entry Anda hanya melihat — perubahan Master PJ tidak bisa disimpan.
          </div>
        )}

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          {loading ? (
            <div className="p-8 text-center text-xs text-slate-500">Memuat Master PJ…</div>
          ) : rows.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Belum ada PJ. Klik Tambah PJ atau impor dari Excel/CSV.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="pj-table w-full min-w-[1120px] table-fixed border-collapse text-xs">
                <colgroup>
                  <col style={{ width: '16%' }} />
                  <col style={{ width: '12%' }} />
                  <col style={{ width: '19%' }} />
                  <col style={{ width: '11%' }} />
                  <col style={{ width: '15%' }} />
                  <col style={{ width: '10%' }} />
                  <col style={{ width: '17%' }} />
                </colgroup>
                <thead>
                  <tr className="bg-slate-50 text-left text-[10px] font-bold uppercase tracking-wide text-slate-500">
                    <th className="px-3 py-2.5">Nama</th>
                    <th className="px-3 py-2.5">Jabatan</th>
                    <th className="px-3 py-2.5">Unit Kerja</th>
                    <th className="px-3 py-2.5">NIP</th>
                    <th className="px-3 py-2.5">Label BLUD</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Pratinjau</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => {
                    const warn = peringatan(r);
                    const opsiUnit = [...unitAktif];
                    if (r.unit_kerja && !opsiUnit.some(u => u.nama_unit === r.unit_kerja)) {
                      const u = units.find(x => x.nama_unit === r.unit_kerja);
                      if (u) opsiUnit.push(u);
                    }
                    const opsiBlud = mapping.filter(m => m.unit_pk === r.unit_kerja);
                    return (
                      <tr key={r._key} className="border-t border-slate-100 align-top">
                        <td className="px-3 py-2">
                          <input className={inputCls} value={r.nama} disabled={!bolehUbah}
                            placeholder="Nama lengkap" aria-label="Nama PJ"
                            onChange={e => ubah(r._key, { nama: e.target.value })} />
                        </td>
                        <td className="px-3 py-2">
                          <input className={inputCls} value={r.jabatan} disabled={!bolehUbah}
                            placeholder="Jabatan" aria-label="Jabatan PJ"
                            onChange={e => ubah(r._key, { jabatan: e.target.value })} />
                        </td>
                        <td className="px-3 py-2">
                          <SoftSelect
                            value={r.unit_kerja}
                            options={[
                              { value: '', label: '— Pilih unit —' },
                              ...opsiUnit.map(u => ({ value: u.nama_unit, label: unitLabel(u) })),
                              ...(r.unit_kerja && !opsiUnit.some(u => u.nama_unit === r.unit_kerja)
                                ? [{ value: r.unit_kerja, label: `${r.unit_kerja} (tidak dikenali)` }]
                                : []),
                            ]}
                            onChange={v => ubah(r._key, { unit_kerja: v, blud_pj_label: '' })}
                            disabled={!bolehUbah}
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input className={inputCls} value={r.nip ?? ''} disabled={!bolehUbah}
                            placeholder="NIP (opsional)" aria-label="NIP PJ"
                            onChange={e => ubah(r._key, { nip: e.target.value || null })} />
                        </td>
                        <td className="px-3 py-2">
                          <SoftSelect
                            value={r.blud_pj_label ?? ''}
                            options={[
                              { value: '', label: '— Tanpa label —' },
                              ...opsiBlud.map(m => ({ value: m.blud_pj_label, label: m.blud_pj_label })),
                              ...(r.blud_pj_label && !opsiBlud.some(m => m.blud_pj_label === r.blud_pj_label)
                                ? [{ value: r.blud_pj_label, label: `${r.blud_pj_label} (tidak dipetakan)` }]
                                : []),
                            ]}
                            onChange={v => ubah(r._key, { blud_pj_label: v || null })}
                            disabled={!bolehUbah || !r.unit_kerja}
                          />
                        </td>
                        <td className="px-3 py-2">
                          <SoftSelect
                            value={r.active ? '1' : '0'}
                            options={[{ value: '1', label: 'Aktif' }, { value: '0', label: 'Nonaktif' }]}
                            onChange={v => ubah(r._key, { active: v === '1' })}
                            disabled={!bolehUbah}
                          />
                        </td>
                        <td className="px-3 py-2 text-[11px] leading-snug text-slate-500">
                          {r.nama && r.jabatan && r.unit_kerja
                            ? labelPj({ nama: r.nama, jabatan: r.jabatan, unit_kerja: r.unit_kerja })
                            : '—'}
                          {warn.map((w, i) => (
                            <div key={i} className="mt-1 flex items-start gap-1 text-[10px] font-medium text-amber-700">
                              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {w}
                            </div>
                          ))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {importOpen && (
        <ImportPjModal
          onClose={() => setImportOpen(false)}
          onApply={terapkanImpor}
          notify={notify}
        />
      )}
    </div>
  );
}
