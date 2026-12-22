'use client';
// Layar gerbang passphrase Super Admin — tampil di /admin sebelum panel dibuka (berlaku 15 menit).
import { useState } from 'react';
import { KeyRound, Shield } from 'lucide-react';
import PrimaButton from '@/components/ui/PrimaButton';
import { fetchJson } from '@/lib/shared/api';
import { PASSPHRASE_MAKS, periksaPassphraseBaru } from '@/lib/security/admin-passphrase';
import './admin.css';

interface Props {
  username: string;
  diatur: boolean;
  adaTabel: boolean;
  sisaMenit: number;
  panjangMin: number;
}

interface BalasanGerbang {
  ok: boolean;
  message?: string;
  sisaMenit?: number;
  sisaPercobaan?: number;
}

export default function GerbangAdmin({ username, diatur, adaTabel, sisaMenit, panjangMin }: Props) {
  const [passphrase, setPassphrase] = useState('');
  const [ulang, setUlang] = useState('');
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState('');
  const [kunciMenit, setKunciMenit] = useState(sisaMenit);

  async function kirim(e: React.FormEvent) {
    e.preventDefault();
    setGalat('');
    if (!diatur) {
      const tolak = periksaPassphraseBaru(passphrase);
      if (tolak) { setGalat(tolak); return; }
      if (passphrase !== ulang) { setGalat('Ulangi passphrase belum sama.'); return; }
    } else if (!passphrase) {
      setGalat('Passphrase wajib diisi.');
      return;
    }
    setSibuk(true);
    const j = diatur
      ? await fetchJson('/api/admin/buka-kunci', { method: 'POST', body: JSON.stringify({ passphrase }) }) as BalasanGerbang
      : await fetchJson('/api/admin/passphrase', {
        method: 'POST', body: JSON.stringify({ mode: 'buat', baru: passphrase }),
      }) as BalasanGerbang;
    setSibuk(false);
    if (j.ok) { window.location.reload(); return; }
    setGalat(j.message ?? 'Gagal membuka Admin Panel.');
    if (typeof j.sisaMenit === 'number' && j.sisaMenit > 0) setKunciMenit(j.sisaMenit);
    setPassphrase('');
    setUlang('');
  }

  return (
    <div className="ap-body" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div className="ap-card" style={{ width: 'min(440px, 100%)', padding: 24 }}>
        <div className="ap-card-title" style={{ marginBottom: 10 }}>
          <Shield size={14} /> PRIMA · PUSAT KENDALI
        </div>
        <h1 style={{ fontSize: 17, fontWeight: 700, margin: '0 0 6px', color: 'var(--ap-fg)' }}>
          {!adaTabel ? 'Gerbang passphrase belum siap' : diatur ? 'Admin Panel terkunci' : 'Buat passphrase Super Admin'}
        </h1>
        <p className="ap-tt-teks">
          {!adaTabel
            ? 'Tabel passphrase belum ada di basis data. Jalankan docs/migrations/migration-admin-passphrase.sql di server, lalu muat ulang halaman ini.'
            : diatur
              ? `Halo ${username}. Masukkan passphrase Super Admin untuk membuka Admin Panel. Kunci berlaku 15 menit sejak terakhir dipakai.`
              : `Halo ${username}. Passphrase ini khusus akun Anda dan diminta setiap kali membuka Admin Panel. Minimal ${panjangMin} karakter, memuat huruf dan angka.`}
        </p>

        {adaTabel && (
          <form onSubmit={(e) => void kirim(e)} style={{ display: 'grid', gap: 10, marginTop: 14 }}>
            {kunciMenit > 0 && (
              <div className="ap-sk-ingat">
                Passphrase dibekukan sementara. Coba lagi dalam {kunciMenit} menit.
              </div>
            )}
            <label className="ap-tt-label" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4 }}>
              {diatur ? 'Passphrase Super Admin' : 'Passphrase baru'}
              <input
                className="ap-input" type="password" autoFocus autoComplete={diatur ? 'current-password' : 'new-password'}
                value={passphrase} maxLength={PASSPHRASE_MAKS} onChange={(e) => setPassphrase(e.target.value)}
                placeholder={diatur ? 'Masukkan passphrase' : `Minimal ${panjangMin} karakter`}
              />
            </label>
            {!diatur && (
              <label className="ap-tt-label" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4 }}>
                Ulangi passphrase
                <input
                  className="ap-input" type="password" autoComplete="new-password"
                  value={ulang} maxLength={PASSPHRASE_MAKS} onChange={(e) => setUlang(e.target.value)}
                  placeholder="Ketik ulang passphrase"
                />
              </label>
            )}
            {galat && <div className="ap-sk-ingat">{galat}</div>}
            <div className="ap-row" style={{ justifyContent: 'flex-end', marginTop: 4 }}>
              <PrimaButton type="submit" variant="primary" iconLeft={<KeyRound size={13} />} disabled={sibuk}>
                {sibuk ? 'MEMERIKSA…' : diatur ? 'BUKA' : 'BUAT PASSPHRASE'}
              </PrimaButton>
            </div>
          </form>
        )}

        {adaTabel && diatur && (
          <p className="ap-tt-teks" style={{ margin: '14px 0 0', fontSize: 11 }}>
            Lupa passphrase? Reset lewat server: <span style={{ fontFamily: "'JetBrains Mono',monospace" }}>node scripts/reset-passphrase-admin.mjs {username}</span>
          </p>
        )}
      </div>
    </div>
  );
}
