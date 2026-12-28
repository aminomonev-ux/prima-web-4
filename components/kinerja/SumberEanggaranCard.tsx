'use client';
// components/kinerja/SumberEanggaranCard.tsx — kelola daftar sumber E-Anggaran (tabel kinerja_sumber).

import { useState, type CSSProperties } from 'react';
import { toast } from 'sonner';
import { Plus, Pencil, Power } from 'lucide-react';
import { fetchJson } from '@/lib/shared/api';
import { alasanKodeTidakSah, alasanWarnaTidakSah, type Sumber } from '@/lib/kinerja/sumber';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import PrimaButton from '@/components/ui/PrimaButton';
import DeleteIcon from '@/components/ui/DeleteIcon';
import { uiTheme } from '@/lib/theme';

interface Props {
  daftar: Sumber[];
  bolehUbah: boolean;
  onBerubah: () => Promise<void> | void;
  isLight?: boolean;
}

type Mode = 'tambah' | { ubah: Sumber } | null;

const MONO = "'JetBrains Mono', monospace";
const ALASAN_TULIS = 'Izin Anda di menu Pengaturan hanya melihat. Ubah sumber hanya untuk Super Admin atau Admin dengan izin ubah.';
const alamatSumber = (kode: string) => `/api/kinerja/sumber/${encodeURIComponent(kode)}`;

export default function SumberEanggaranCard({ daftar, bolehUbah, onBerubah, isLight = false }: Props) {
  const t = uiTheme(isLight);
  const cSurface = t.card;
  const cBorder = isLight ? 'rgba(139,92,246,.18)' : '#0C447C';
  const cField = isLight ? '#FFFFFF' : 'rgba(12,68,124,.3)';

  const [mode, setMode] = useState<Mode>(null);
  const [kode, setKode] = useState('');
  const [nama, setNama] = useState('');
  const [warna, setWarna] = useState('#2563eb');
  const [urut, setUrut] = useState('0');
  const [sibuk, setSibuk] = useState(false);

  function bukaTambah() {
    setKode(''); setNama(''); setWarna('#2563eb'); setUrut('0');
    setMode('tambah');
  }
  function bukaUbah(s: Sumber) {
    setKode(s.kode); setNama(s.nama); setWarna(s.warna); setUrut(String(s.urut));
    setMode({ ubah: s });
  }
  function tutup() { setMode(null); }

  async function kirim(url: string, init: RequestInit, pesanGagal: string): Promise<boolean> {
    setSibuk(true);
    try {
      const d = await fetchJson<unknown>(url, init);
      if (!d.ok) {
        if (d.code === 'SUMBER_BERISI') toast.error(d.message);
        else toast.error(d.message || pesanGagal);
        return false;
      }
      await onBerubah();
      return true;
    } catch {
      toast.error(pesanGagal);
      return false;
    } finally {
      setSibuk(false);
    }
  }

  async function simpan() {
    const kodeBersih = kode.trim().toUpperCase();
    const namaBersih = nama.trim();
    const warnaBersih = warna.trim();
    const angkaUrut = Number(urut);
    if (mode === 'tambah') {
      const alasanKode = alasanKodeTidakSah(kodeBersih);
      if (alasanKode) { toast.error(alasanKode); return; }
    }
    const alasanWarna = alasanWarnaTidakSah(warnaBersih);
    if (alasanWarna) { toast.error(alasanWarna); return; }
    if (!namaBersih) { toast.error('Nama sumber wajib diisi.'); return; }
    if (!Number.isFinite(angkaUrut)) { toast.error('Urut harus berupa angka.'); return; }

    const ok = mode === 'tambah'
      ? await kirim('/api/kinerja/sumber', {
          method: 'POST',
          body: JSON.stringify({ kode: kodeBersih, nama: namaBersih, warna: warnaBersih, urut: angkaUrut }),
        }, 'Gagal menyimpan sumber.')
      : await kirim(alamatSumber(kode), {
          method: 'PATCH',
          body: JSON.stringify({ nama: namaBersih, warna: warnaBersih, urut: angkaUrut }),
        }, 'Gagal menyimpan sumber.');
    if (!ok) return;
    toast.success(mode === 'tambah' ? `Sumber ${kodeBersih} ditambahkan.` : `Sumber ${kode} diperbarui.`);
    setMode(null);
  }

  async function ubahAktif(s: Sumber) {
    const ok = await kirim(alamatSumber(s.kode), {
      method: 'PATCH',
      body: JSON.stringify({ aktif: !s.aktif }),
    }, 'Gagal mengubah status sumber.');
    if (ok) toast.success(`Sumber ${s.kode} ${s.aktif ? 'dinonaktifkan' : 'diaktifkan'}.`);
  }

  async function hapus(s: Sumber) {
    const kodeHapus = s.kode;
    if (!(await confirmDialog({
      title: `Hapus sumber ${kodeHapus}?`,
      message: 'Sumber hanya bisa dihapus bila semua datanya di menu Rekening sampai Realisasi sudah dihapus. Bila masih ada data, penghapusan ditolak — hapus dulu semua datanya, atau pakai Nonaktifkan.',
      variant: 'danger',
      konfirmasiTeks: kodeHapus,
    }))) return;
    const ok = await kirim(alamatSumber(kodeHapus), { method: 'DELETE' }, 'Gagal menghapus sumber.');
    if (!ok) return;
    toast.success(`Sumber ${kodeHapus} dihapus.`);
    setMode(m => (m && m !== 'tambah' && m.ubah.kode === kodeHapus ? null : m));
  }

  const th: CSSProperties = {
    padding: '8px 8px', fontSize: '10px', fontWeight: 700, textTransform: 'uppercase',
    letterSpacing: '.05em', color: t.textSub, textAlign: 'left',
  };
  const td: CSSProperties = {
    padding: '7px 8px', fontSize: '12px', color: t.text,
    borderTop: `1px solid ${cBorder}`, verticalAlign: 'middle',
  };
  const label: CSSProperties = {
    display: 'block', fontSize: '10px', fontWeight: 700, textTransform: 'uppercase',
    letterSpacing: '.05em', color: t.textSub, marginBottom: '4px',
  };
  const input: CSSProperties = {
    width: '100%', padding: '7px 9px', borderRadius: '6px', border: `1px solid ${cBorder}`,
    background: cField, fontSize: '12px', color: t.text, outline: 'none',
  };

  return (
    <div style={{ background: cSurface, border: `1px solid ${cBorder}`, borderRadius: '14px', padding: '24px', boxShadow: t.shadow, maxWidth: '920px', marginBottom: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', marginBottom: '6px' }}>
        <div style={{ fontSize: '15px', fontWeight: 800, color: t.text }}>Sumber E-Anggaran</div>
        <PrimaButton variant="primary" size="sm" iconLeft={<Plus size={14} />}
          onClick={bukaTambah} disabled={!bolehUbah || sibuk}
          data-tooltip={!bolehUbah ? ALASAN_TULIS : undefined}>
          Tambah Sumber
        </PrimaButton>
      </div>
      <div style={{ fontSize: '12px', color: t.textSub, marginBottom: '16px' }}>
        Daftar sumber dipakai seluruh layar E-Anggaran. Nonaktifkan sumber supaya datanya tetap ada tetapi tidak tampil.
      </div>

      {mode !== null && (
        <div style={{ background: isLight ? '#F4F5F8' : 'rgba(12,68,124,.3)', border: `1px solid ${cBorder}`, borderRadius: '10px', padding: '14px', marginBottom: '16px' }}>
          <div style={{ fontSize: '12px', fontWeight: 800, color: t.text, marginBottom: '10px' }}>
            {mode === 'tambah' ? 'Tambah sumber baru' : `Ubah sumber ${mode.ubah.kode}`}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '10px', marginBottom: '12px' }}>
            <div>
              <label style={label} htmlFor="sumber-kode">Kode</label>
              <input id="sumber-kode" value={kode} onChange={e => setKode(e.target.value.toUpperCase())}
                disabled={mode !== 'tambah'} placeholder="GAJI_NEW"
                style={{ ...input, fontFamily: MONO, textTransform: 'uppercase', opacity: mode !== 'tambah' ? .7 : 1 }} />
            </div>
            <div>
              <label style={label} htmlFor="sumber-nama">Nama</label>
              <input id="sumber-nama" value={nama} onChange={e => setNama(e.target.value)} style={input} />
            </div>
            <div>
              <label style={label} htmlFor="sumber-warna">Warna (#RRGGBB)</label>
              <input id="sumber-warna" value={warna} onChange={e => setWarna(e.target.value)}
                placeholder="#2563eb" style={{ ...input, fontFamily: MONO }} />
            </div>
            <div>
              <label style={label} htmlFor="sumber-urut">Urut</label>
              <input id="sumber-urut" type="number" value={urut} onChange={e => setUrut(e.target.value)}
                style={{ ...input, fontFamily: MONO }} />
            </div>
          </div>
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
            <PrimaButton variant="ghost" onClick={tutup} disabled={sibuk}>Batal</PrimaButton>
            <PrimaButton variant="primary" onClick={simpan} disabled={!bolehUbah || sibuk}
              data-tooltip={!bolehUbah ? ALASAN_TULIS : undefined}>
              {sibuk ? 'Menyimpan...' : 'Simpan'}
            </PrimaButton>
          </div>
        </div>
      )}

      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={th}>Kode</th>
              <th style={th}>Nama</th>
              <th style={th}>Warna</th>
              <th style={th}>Urut</th>
              <th style={th}>Status</th>
              <th style={{ ...th, textAlign: 'right' }}>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {daftar.map(s => (
              <tr key={s.kode}>
                <td style={{ ...td, fontFamily: MONO, fontWeight: 700 }}>{s.kode}</td>
                <td style={td}>{s.nama}</td>
                <td style={td}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontFamily: MONO, fontSize: '11px' }}>
                    <span style={{ width: '14px', height: '14px', borderRadius: '4px', background: s.warna, border: `1px solid ${cBorder}` }} />
                    {s.warna}
                  </span>
                </td>
                <td style={{ ...td, fontFamily: MONO }}>{s.urut}</td>
                <td style={td}>
                  <span style={{ fontSize: '11px', fontWeight: 700, color: s.aktif ? '#1D9E75' : t.textSub }}>
                    {s.aktif ? 'Aktif' : 'Nonaktif'}
                  </span>
                </td>
                <td style={td}>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap' }}>
                    <PrimaButton variant="ghost" size="sm" iconLeft={<Pencil size={13} />}
                      onClick={() => bukaUbah(s)} disabled={!bolehUbah || sibuk}
                      data-tooltip={!bolehUbah ? ALASAN_TULIS : undefined}>
                      Ubah
                    </PrimaButton>
                    <PrimaButton variant={s.aktif ? 'warning' : 'success'} size="sm" iconLeft={<Power size={13} />}
                      onClick={() => ubahAktif(s)} disabled={!bolehUbah || sibuk}
                      data-tooltip={!bolehUbah ? ALASAN_TULIS : undefined}>
                      {s.aktif ? 'Nonaktifkan' : 'Aktifkan'}
                    </PrimaButton>
                    <PrimaButton variant="danger" size="sm" iconLeft={<DeleteIcon size={13} />}
                      onClick={() => hapus(s)} disabled={!bolehUbah || sibuk}
                      data-tooltip={!bolehUbah ? ALASAN_TULIS : undefined}>
                      Hapus
                    </PrimaButton>
                  </div>
                </td>
              </tr>
            ))}
            {daftar.length === 0 && (
              <tr>
                <td colSpan={6} style={{ ...td, textAlign: 'center', color: t.textSub }}>Belum ada sumber terdaftar.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
