'use client';
// Panel ganti passphrase Super Admin (Admin Panel → Akun & Akses → Passphrase Admin).
import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { toast } from 'sonner';
import PrimaButton from '@/components/ui/PrimaButton';
import { fetchJson } from '@/lib/shared/api';
import { PASSPHRASE_MAKS, periksaPassphraseBaru } from '@/lib/security/admin-passphrase';

export function PassphrasePanel() {
  const [lama, setLama] = useState('');
  const [baru, setBaru] = useState('');
  const [ulang, setUlang] = useState('');
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState('');

  async function simpan(e: React.FormEvent) {
    e.preventDefault();
    setGalat('');
    if (!lama) { setGalat('Passphrase lama wajib diisi.'); return; }
    const tolak = periksaPassphraseBaru(baru);
    if (tolak) { setGalat(tolak); return; }
    if (baru !== ulang) { setGalat('Ulangi passphrase baru belum sama.'); return; }
    setSibuk(true);
    const j = await fetchJson('/api/admin/passphrase', {
      method: 'POST', body: JSON.stringify({ mode: 'ganti', lama, baru }),
    }) as { ok: boolean; message?: string };
    setSibuk(false);
    if (!j.ok) { setGalat(j.message ?? 'Gagal mengganti passphrase.'); return; }
    toast.success('Passphrase Super Admin diganti.');
    setLama(''); setBaru(''); setUlang('');
  }

  return (
    <div className="ap-card" style={{ maxWidth: 520 }}>
      <div className="ap-pm-kepala">
        <div className="ap-card-title" style={{ margin: 0 }}>PASSPHRASE ADMIN PANEL</div>
      </div>
      <p className="ap-tt-teks">
        Passphrase ini khusus akun Anda dan diminta setiap kali membuka Admin Panel (berlaku 15 menit sejak
        terakhir dipakai). Salah 5 kali membekukan passphrase 15 menit; salah 5 kali lagi membekukan 30 menit,
        berlipat sampai 24 jam.
      </p>
      <form onSubmit={(e) => void simpan(e)} style={{ display: 'grid', gap: 10 }}>
        <label className="ap-tt-label" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4 }}>
          Passphrase sekarang
          <input className="ap-input" type="password" autoComplete="current-password" value={lama}
            maxLength={PASSPHRASE_MAKS} onChange={(e) => setLama(e.target.value)} />
        </label>
        <label className="ap-tt-label" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4 }}>
          Passphrase baru
          <input className="ap-input" type="password" autoComplete="new-password" value={baru}
            maxLength={PASSPHRASE_MAKS} onChange={(e) => setBaru(e.target.value)} placeholder="Minimal 12 karakter, huruf dan angka" />
        </label>
        <label className="ap-tt-label" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4 }}>
          Ulangi passphrase baru
          <input className="ap-input" type="password" autoComplete="new-password" value={ulang}
            maxLength={PASSPHRASE_MAKS} onChange={(e) => setUlang(e.target.value)} />
        </label>
        {galat && <div className="ap-sk-ingat">{galat}</div>}
        <div className="ap-row" style={{ justifyContent: 'flex-end' }}>
          <PrimaButton type="submit" variant="primary" iconLeft={<KeyRound size={13} />} disabled={sibuk}>
            {sibuk ? 'MENYIMPAN…' : 'SIMPAN PASSPHRASE'}
          </PrimaButton>
        </div>
      </form>
    </div>
  );
}
