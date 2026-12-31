'use client';

// Modal pratinjau impor Master PJ (.xlsx/.csv). Tidak menulis DB — hasil
// dikembalikan ke MasterPjPanel lewat onApply, disimpan hanya saat klik Simpan.

import { useRef, useState } from 'react';
import { AlertTriangle, FileUp, Upload, X } from 'lucide-react';
import PrimaButton from '@/components/ui/PrimaButton';
import type { ImportPjRow, ImportPjResult } from '@/lib/renaksi/import-pj';

interface Props {
  onClose: () => void;
  onApply: (rows: ImportPjRow[]) => void;
  notify: (message: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

const BADGE: Record<ImportPjRow['unitMatch'], { label: string; cls: string }> = {
  auto: { label: 'cocok', cls: 'bg-emerald-50 text-emerald-700' },
  suggest: { label: 'mirip — cek', cls: 'bg-amber-50 text-amber-700' },
  pejabat: { label: 'dari pejabat — cek', cls: 'bg-amber-50 text-amber-700' },
  unmatched: { label: 'tidak dikenali', cls: 'bg-rose-50 text-rose-700' },
};

export default function ImportPjModal({ onClose, onApply, notify }: Props) {
  const [busy, setBusy] = useState(false);
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<ImportPjResult | null>(null);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  async function upload(f: File) {
    setBusy(true);
    setError('');
    setPreview(null);
    setFileName(f.name);
    const fd = new FormData();
    fd.append('file', f);
    try {
      const res = await fetch('/api/rencana-aksi/pj/import', { method: 'POST', body: fd });
      const json = await res.json() as ({ ok: true } & ImportPjResult) | { ok: false; error?: string };
      if (!res.ok || !json.ok) {
        const pesan = 'error' in json && json.error ? json.error : 'Gagal membaca berkas.';
        setError(pesan);
        notify(pesan, 'error');
      } else {
        setPreview({ rows: json.rows, mapping: json.mapping, warnings: json.warnings, source: json.source });
        notify(`${json.rows.length} baris terbaca. Periksa lalu terapkan ke form.`, 'info');
      }
    } catch {
      const pesan = 'Gagal menghubungi server saat membaca berkas.';
      setError(pesan);
      notify(pesan, 'error');
    } finally {
      setBusy(false);
    }
  }

  function terapkan() {
    if (!preview) return;
    onApply(preview.rows);
    notify(`${preview.rows.length} baris impor masuk ke form — periksa lalu klik Simpan.`, 'info');
    onClose();
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-[#0f172a]/55" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label="Impor Master PJ"
        className="relative flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <FileUp className="h-4 w-4 text-[#7C5CFC]" /> Impor Master PJ
          </h3>
          <button type="button" onClick={onClose} aria-label="Tutup modal impor PJ"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-50 hover:text-[#E24B4A]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-3">
            <input ref={fileRef} type="file" accept=".xlsx,.csv" className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void upload(f);
                e.target.value = '';
              }} />
            <PrimaButton variant="purple" iconLeft={<Upload size={14} />} disabled={busy}
              onClick={() => fileRef.current?.click()}>
              {busy ? 'Membaca…' : 'Pilih berkas .xlsx / .csv'}
            </PrimaButton>
            <p className="text-[11px] text-slate-500">
              Kolom: Nama, Jabatan, Unit Kerja, NIP, Label BLUD.
              {fileName ? ` Berkas: ${fileName}` : ''}
            </p>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
            </div>
          )}

          {preview && (
            <>
              {preview.warnings.map((w, i) => (
                <div key={i} className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-800">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {w}
                </div>
              ))}
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[820px] border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-left text-[10px] font-bold uppercase tracking-wide text-slate-500">
                      <th className="px-3 py-2">Nama</th>
                      <th className="px-3 py-2">Jabatan</th>
                      <th className="px-3 py-2">Unit Kerja</th>
                      <th className="px-3 py-2">NIP</th>
                      <th className="px-3 py-2">Label BLUD</th>
                      <th className="px-3 py-2">Status / Catatan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.map((r, i) => {
                      const b = BADGE[r.unitMatch];
                      return (
                        <tr key={i} className="border-t border-slate-100 align-top">
                          <td className="px-3 py-2 font-semibold text-slate-700">{r.nama || '—'}</td>
                          <td className="px-3 py-2 text-slate-600">{r.jabatan || '—'}</td>
                          <td className="px-3 py-2 text-slate-600">
                            <div className="font-semibold text-slate-700">{r.unit_kerja || '—'}</div>
                            {r.unit_file && r.unit_file !== r.unit_kerja && (
                              <div className="text-[10px] text-slate-400">dari: {r.unit_file}</div>
                            )}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] text-slate-600">{r.nip || '—'}</td>
                          <td className="px-3 py-2 text-slate-600">{r.blud_pj_label || '—'}</td>
                          <td className="px-3 py-2">
                            <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${b.cls}`}>{b.label}</span>
                            {r.warnings.map((w, wi) => (
                              <div key={wi} className="mt-1 text-[10px] leading-snug text-amber-700">• {w}</div>
                            ))}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3">
          <PrimaButton variant="ghost" onClick={onClose}>Batal</PrimaButton>
          <PrimaButton variant="purple" onClick={terapkan} disabled={!preview || preview.rows.length === 0 || busy}>
            Terapkan ke form{preview ? ` (${preview.rows.length})` : ''}
          </PrimaButton>
        </div>
      </div>
    </div>
  );
}
