'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Pencil, Plus, Save } from 'lucide-react';
import { fetchJson } from '@/lib/shared/api';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import PrimaButton from '@/components/ui/PrimaButton';
import DeleteIcon from '@/components/ui/DeleteIcon';
import { TableSkeleton } from '@/components/ui/table-skeleton';
import { uiTheme } from '@/lib/theme';
import {
  JENIS_KELOMPOK_BELANJA, LABEL_JENIS_KELOMPOK_BELANJA,
  type JenisKelompokBelanja, type KelompokBelanjaRingkas,
} from '@/lib/kinerja/kelompok-belanja';

interface Props {
  canEdit: boolean;
  isLight?: boolean;
  onChanged: () => void;
}

export default function KelompokBelanjaPanel({ canEdit, isLight = false, onChanged }: Props) {
  const t = uiTheme(isLight);
  const cSurface = t.card;
  const cSurfaceForm = isLight ? 'rgba(139,92,246,.06)' : 'rgba(4,44,83,.8)';
  const cBorder = isLight ? 'rgba(139,92,246,.18)' : '#0C447C';
  const cTextPrimary = t.text;
  const cTextSub = t.textSub;
  const cTextSubAlt = t.textSubAlt;
  const cInputBg = t.input;
  const cTableHeadBg = isLight ? 'linear-gradient(135deg,rgba(139,92,246,.14),rgba(236,72,153,.10))' : 'rgba(4,44,83,.9)';
  const cRowEven = t.rowEven;
  const cRowOdd = t.rowOdd;
  const cBoxShadow = t.shadow;
  const cBorderHair = isLight ? '1px solid rgba(139,92,246,.06)' : '1px solid rgba(51,65,85,.06)';

  const [rows, setRows] = useState<KelompokBelanjaRingkas[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [jenis, setJenis] = useState<JenisKelompokBelanja>('PEGAWAI');
  const [nama, setNama] = useState('');
  const [editId, setEditId] = useState<number | null>(null);
  const formRef = useRef<HTMLDivElement>(null);

  const fetchRows = useCallback(async () => {
    setLoading(true);
    try {
      const d = await fetchJson<unknown>('/api/kinerja/kelompok-belanja');
      if (d.ok) setRows(((d as unknown as { rows?: KelompokBelanjaRingkas[] }).rows) ?? []);
      else toast.error(d.message || 'Gagal memuat kelompok belanja');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void fetchRows(), 0);
    return () => clearTimeout(t);
  }, [fetchRows]);

  function selesaiEdit() { setNama(''); setEditId(null); }

  async function simpan() {
    if (!nama.trim()) return;
    setSaving(true);
    try {
      const d = editId !== null
        ? await fetchJson<unknown>(`/api/kinerja/kelompok-belanja/${editId}`, {
            method: 'PUT', body: JSON.stringify({ nama: nama.trim() }),
          })
        : await fetchJson<unknown>('/api/kinerja/kelompok-belanja', {
            method: 'POST', body: JSON.stringify({ jenis, nama: nama.trim() }),
          });
      if (!d.ok) { toast.error(d.message || 'Gagal menyimpan kelompok belanja'); return; }
      toast.success(editId !== null ? 'Sub-jenis diperbarui' : 'Sub-jenis ditambahkan');
      selesaiEdit();
      await fetchRows();
      onChanged();
    } finally { setSaving(false); }
  }

  async function hapus(r: KelompokBelanjaRingkas) {
    const ok = await confirmDialog({
      title: 'Hapus sub-jenis belanja?',
      message: `"${r.nama}" (${LABEL_JENIS_KELOMPOK_BELANJA[r.jenis]}) akan dihapus dari master. Sub-jenis yang masih dipakai baris SSK tidak bisa dihapus.`,
      confirmLabel: 'Hapus', cancelLabel: 'Batal', variant: 'danger',
    });
    if (!ok) return;
    setSaving(true);
    try {
      const d = await fetchJson<unknown>(`/api/kinerja/kelompok-belanja/${r.id}`, { method: 'DELETE' });
      if (!d.ok) { toast.error(d.message || 'Gagal menghapus kelompok belanja', { duration: 9000 }); return; }
      toast.success('Sub-jenis dihapus');
      await fetchRows();
      onChanged();
    } finally { setSaving(false); }
  }

  return (
    <div>
      {canEdit && (
        <div ref={formRef} style={{ background: cSurfaceForm, border: `1px solid ${cBorder}`, borderRadius: '14px', padding: '18px 20px', marginBottom: '16px', boxShadow: cBoxShadow }}>
          <div style={{ fontSize: '12px', fontWeight: 800, color: cTextSubAlt, textTransform: 'uppercase', letterSpacing: '.07em', marginBottom: '10px', textAlign: 'center' }}>
            {editId !== null ? 'Edit Sub-jenis Belanja' : 'Tambah Sub-jenis Belanja'}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'flex-end' }}>
            <div style={{ minWidth: '180px' }}>
              <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: cTextSubAlt, textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: '5px' }}>Jenis Belanja</label>
              <select value={jenis} onChange={e => setJenis(e.target.value as JenisKelompokBelanja)} disabled={editId !== null}
                style={{ width: '100%', border: `1.5px solid ${cBorder}`, borderRadius: '9px', padding: '8px 12px', fontSize: '13px', color: cTextPrimary, background: cInputBg, boxSizing: 'border-box', cursor: editId !== null ? 'not-allowed' : 'pointer', opacity: editId !== null ? .6 : 1 }}>
                {JENIS_KELOMPOK_BELANJA.map(j => <option key={j} value={j}>{LABEL_JENIS_KELOMPOK_BELANJA[j]}</option>)}
              </select>
            </div>
            <div style={{ flex: '1 1 260px' }}>
              <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: cTextSubAlt, textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: '5px' }}>Nama Sub-jenis</label>
              <input value={nama} onChange={e => setNama(e.target.value)} onKeyDown={e => e.key === 'Enter' && void simpan()}
                placeholder="Nama sub-jenis sesuai Tabel 26–28"
                style={{ width: '100%', border: `1.5px solid ${cBorder}`, borderRadius: '10px', padding: '9px 12px', fontSize: '13px', color: cTextPrimary, background: cInputBg, boxSizing: 'border-box', outline: 'none' }} />
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {editId !== null && <PrimaButton variant="ghost" onClick={selesaiEdit} disabled={saving}>Batal</PrimaButton>}
              <PrimaButton menulis variant="success" iconLeft={editId !== null ? <Save size={14} /> : <Plus size={14} />}
                onClick={() => void simpan()} disabled={saving || !nama.trim()}>
                {editId !== null ? 'Simpan Perubahan' : 'Tambah'}
              </PrimaButton>
            </div>
          </div>
          <div style={{ fontSize: '11px', color: cTextSub, marginTop: '8px' }}>
            Master ini global untuk semua tahun. Ganti nama di sini otomatis ikut di baris SSK dan tabel LKJIP yang memakai id ini.
          </div>
        </div>
      )}

      <div className="kinerja-tabel-scroll" style={{ background: cSurface, border: `1px solid ${cBorder}`, borderRadius: '12px', boxShadow: cBoxShadow }}>
        {loading ? (
          <TableSkeleton rows={6} cols={canEdit ? 4 : 3} />
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            <thead>
              <tr style={{ background: cTableHeadBg }}>
                <th style={{ padding: '10px 14px', borderBottom: `2px solid ${cBorder}`, fontWeight: 700, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '.05em', color: isLight ? '#5B21B6' : '#E6F1FB', textAlign: 'center', width: '60px' }}>No</th>
                <th style={{ padding: '10px 14px', borderBottom: `2px solid ${cBorder}`, fontWeight: 700, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '.05em', color: isLight ? '#5B21B6' : '#E6F1FB', textAlign: 'left', minWidth: '150px' }}>Jenis Belanja</th>
                <th style={{ padding: '10px 14px', borderBottom: `2px solid ${cBorder}`, fontWeight: 700, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '.05em', color: isLight ? '#5B21B6' : '#E6F1FB', textAlign: 'left' }}>Sub-jenis Belanja</th>
                {canEdit && <th style={{ padding: '10px 14px', borderBottom: `2px solid ${cBorder}`, width: '150px', textAlign: 'center', fontWeight: 700, fontSize: '11px', color: isLight ? '#5B21B6' : '#E6F1FB', textTransform: 'uppercase', letterSpacing: '.05em' }}>Aksi</th>}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr><td colSpan={canEdit ? 4 : 3} style={{ padding: '36px', textAlign: 'center', color: cTextSub, fontSize: '13px' }}>
                  {canEdit
                    ? 'Belum ada sub-jenis belanja. Isi daftar resmi Tabel 26–28 lewat formulir di atas.'
                    : 'Belum ada sub-jenis belanja. Minta admin mengisi daftar resmi di panel Master → Kelompok Belanja.'}
                </td></tr>
              )}
              {rows.map((r, i) => (
                <tr key={r.id} style={{ background: i % 2 === 0 ? cRowEven : cRowOdd }}>
                  <td style={{ padding: '10px 14px', borderBottom: cBorderHair, textAlign: 'center', color: cTextSub, fontWeight: 600 }}>{i + 1}</td>
                  <td style={{ padding: '10px 14px', borderBottom: cBorderHair, color: cTextSub }}>{LABEL_JENIS_KELOMPOK_BELANJA[r.jenis]}</td>
                  <td style={{ padding: '10px 14px', borderBottom: cBorderHair, color: cTextPrimary, fontWeight: 500 }}>{r.nama}</td>
                  {canEdit && (
                    <td style={{ padding: '8px 14px', borderBottom: cBorderHair, textAlign: 'center' }}>
                      <button onClick={() => { formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); setEditId(r.id); setJenis(r.jenis); setNama(r.nama); }}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '5px 10px', borderRadius: '7px', border: `1.5px solid ${isLight ? 'rgba(125,211,252,.4)' : '#185FA5'}`, background: isLight ? 'rgba(125,211,252,.10)' : 'rgba(4,44,83,.5)', cursor: 'pointer', fontSize: '12px', fontWeight: 700, color: isLight ? '#0369A1' : '#7DD3FC', marginRight: '5px' }}>
                        <Pencil size={12} /> Edit
                      </button>
                      <button onClick={() => void hapus(r)} disabled={saving}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '5px 10px', borderRadius: '7px', border: `1.5px solid ${isLight ? 'rgba(226,75,74,.4)' : 'rgba(226,75,74,.5)'}`, background: 'rgba(226,75,74,.1)', cursor: saving ? 'not-allowed' : 'pointer', fontSize: '12px', fontWeight: 700, color: isLight ? '#B91C1C' : '#FCA5A5', opacity: saving ? .5 : 1 }}>
                        <DeleteIcon size={12} /> Hapus
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
