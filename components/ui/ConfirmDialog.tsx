'use client';
// confirmDialog — pengganti native window.confirm dgn dialog design-system.
// Imperative + promise-based: if (!(await confirmDialog({ message }))) return;
// Mount portal sendiri (createRoot) → tak perlu hook / render manual di komponen.
// Tema dideteksi dari <html data-theme>. Esc / klik luar / Batal = false.
// `pilihDialog` = varian tiga tombol (lihat di bawah), badan tampilannya sama.

import { createRoot } from 'react-dom/client';
import { useEffect, useRef, useState } from 'react';
import PrimaButton from './PrimaButton';

type Variant = 'danger' | 'primary' | 'warning' | 'success' | 'purple';

export interface ConfirmOpts {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: Variant;
  /** Bila diisi, tombol utama baru hidup setelah nilai ini diketik persis (identitas sasaran, L76). */
  konfirmasiTeks?: string;
}

/** Balasan `pilihDialog`: tombol utama, tombol ketiga, atau dibatalkan (Esc/klik luar/Batal). */
export type HasilPilih = 'utama' | 'lain' | null;

function ConfirmUI({ opts, onDone }: {
  opts: ConfirmOpts & { altLabel?: string; altVariant?: Variant };
  onDone: (v: HasilPilih) => void;
}) {
  const kotakRef = useRef<HTMLDivElement>(null);
  const [teks, setTeks] = useState('');
  const perluKetik = opts.konfirmasiTeks ?? null;
  const cocok = !perluKetik || teks.trim().toUpperCase() === perluKetik.toUpperCase();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDone(null);
      if (e.key !== 'Enter') return;
      // Dialog ber-ketik: Enter di kotak isian tidak boleh langsung menyetujui.
      if (perluKetik) return;
      // Enter pada tombol dialog yang sedang difokus = tombol ITU (klik bawaan peramban).
      // Dulu Enter selalu tombol utama: Tab ke Batal lalu Enter malah menyetujui.
      const t = e.target;
      if (t instanceof HTMLElement && kotakRef.current?.contains(t) && t.closest('button')) return;
      // Fokus masih di tombol halaman yang membuka dialog ini: tanpa preventDefault,
      // Enter yang sama ikut menekan tombol itu lagi di belakang dialog.
      e.preventDefault();
      onDone('utama');
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onDone, perluKetik]);

  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  const c = {
    card: isLight ? '#FAFAFA' : '#042C53',
    text: isLight ? '#0F0F12' : '#E6F1FB',
    sub: isLight ? '#6B7280' : '#85B7EB',
    border: isLight ? 'rgba(0,0,0,.1)' : '#0C447C',
  };

  return (
    <div onClick={() => onDone(null)}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.55)', backdropFilter: 'blur(2px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 4000, padding: 16 }}>
      <div ref={kotakRef} onClick={e => e.stopPropagation()} role="alertdialog" aria-modal="true"
        style={{ background: c.card, color: c.text, border: `1px solid ${c.border}`, borderRadius: 14, padding: 22, width: 'min(420px,94vw)', boxShadow: isLight ? '0 24px 60px rgba(0,0,0,.18)' : '0 24px 60px rgba(0,0,0,.6)' }}>
        {opts.title && <h2 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 8px' }}>{opts.title}</h2>}
        <div style={{ fontSize: 13.5, lineHeight: 1.5, color: c.sub, whiteSpace: 'pre-line', marginBottom: 18 }}>{opts.message}</div>
        {perluKetik && (
          <div style={{ marginBottom: 18 }}>
            <label htmlFor="konfirmasi-teks-dialog" style={{ display: 'block', fontSize: 11, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: c.sub, marginBottom: 6 }}>
              Ketik {perluKetik} untuk melanjutkan
            </label>
            <input id="konfirmasi-teks-dialog" autoFocus value={teks} onChange={e => setTeks(e.target.value)}
              placeholder={perluKetik} autoComplete="off" spellCheck={false}
              style={{ width: '100%', boxSizing: 'border-box', background: isLight ? '#FFFFFF' : '#020F1C', color: c.text, border: `1px solid ${c.border}`, borderRadius: 6, padding: '9px 11px', fontSize: 13, outline: 'none', fontFamily: "'JetBrains Mono', monospace" }} />
          </div>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 }}>
          <PrimaButton variant="ghost" onClick={() => onDone(null)}>{opts.cancelLabel ?? 'Batal'}</PrimaButton>
          {opts.altLabel && (
            <PrimaButton variant={opts.altVariant ?? 'warning'} onClick={() => onDone('lain')}>{opts.altLabel}</PrimaButton>
          )}
          <PrimaButton variant={opts.variant ?? 'danger'} disabled={!cocok} onClick={() => onDone('utama')}
            data-tooltip={!cocok ? `Ketik ${perluKetik} dulu.` : undefined}>{opts.confirmLabel ?? 'Hapus'}</PrimaButton>
        </div>
      </div>
    </div>
  );
}

function pasang(opts: ConfirmOpts & { altLabel?: string; altVariant?: Variant }): Promise<HasilPilih> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  return new Promise<HasilPilih>(resolve => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    let selesai = false;
    const done = (val: HasilPilih) => {
      // Sekali saja: keydown dan klik bisa datang dari satu tekanan tombol.
      if (selesai) return;
      selesai = true;
      root.unmount();
      host.remove();
      resolve(val);
    };
    root.render(<ConfirmUI opts={opts} onDone={done} />);
  });
}

export function confirmDialog(opts: ConfirmOpts): Promise<boolean> {
  return pasang(opts).then(v => v === 'utama');
}

/**
 * Konfirmasi dengan TIGA jalan: tombol utama (`'utama'`, juga Enter), tombol ketiga
 * (`'lain'`), atau batal (`null`, juga Esc/klik luar). Untuk dialog yang menawarkan
 * jalan yang lebih aman di samping "tetap lanjut" — tombol utamanya jalan aman itu,
 * jadi Enter tanpa memilih tombol tidak pernah memilih yang berisiko (Enter pada tombol
 * yang SENGAJA difokus lewat Tab = tombol itu). `confirmDialog` tidak diubah bentuk
 * balasannya (30-an pemanggil mengharapkan `boolean`).
 */
export function pilihDialog(opts: ConfirmOpts & { altLabel: string; altVariant?: Variant }): Promise<HasilPilih> {
  return pasang(opts);
}

// ─── promptDialog — konfirmasi yang MEMINTA satu kalimat ─────────────────────
// P9 (Tahap 7): pemberian/pencabutan akses, ubah peran, dan hapus permanen wajib
// menyebut ALASANNYA. Audit hari ini menjawab *apa* dan *siapa*, tidak pernah *kenapa* —
// dan enam bulan kemudian tidak ada yang ingat kenapa seorang staf gudang punya akses
// BLUD.
//
// Tinggal di berkas yang SAMA dengan `confirmDialog`, bukan komponen dialog kedua: dua
// dialog dengan dua tampilan akan berbeda bunyi begitu salah satunya disunting (L78),
// dan yang paling gampang berbeda justru bagian yang paling perlu terbaca sama — tombol
// mana yang membatalkan.
//
// `confirmDialog` TIDAK diubah bentuk balasannya. Ia dipakai 30-an tempat yang
// mengharapkan `boolean`; menambah field ke sana berarti menyentuh semuanya untuk
// keperluan tiga layar.

export interface PromptOpts extends ConfirmOpts {
  /** Label di atas kotak isian. */
  label: string;
  placeholder?: string;
  maxLength?: number;
  /**
   * Kosong tidak boleh diterima. Alasan opsional = alasan yang tidak pernah diisi;
   * kalau memang boleh kosong, jangan tanyakan sama sekali.
   */
  minLength?: number;
  /**
   * Isian awal — dipakai saat alasannya SUDAH ADA dan tinggal disetujui: persetujuan
   * permintaan akses membawa kalimat yang ditulis pemohon (P4/§12 P9, "di sana
   * alasannya sudah ditulis pemohon").
   *
   * Sengaja mengisi, bukan melewati dialognya: yang dilepas adalah keharusan MENGARANG
   * kalimat (aturan 11.4), bukan kesempatan melihat pintu mana yang akan dibuka dan
   * ditutup — dan satu simpanan bisa membawa perubahan lain yang tidak diminta pemohon.
   */
  nilaiAwal?: string;
  /**
   * A7 — satu kotak centang tambahan, MATI secara bawaan. Dipakai untuk pilihan yang
   * menyertai keputusannya tapi bukan bagian wajibnya, mis. "putus sesinya sekarang"
   * saat peran diubah.
   *
   * Ditawarkan di dialognya, bukan jadi aturan di server, karena beda antara "rutin"
   * dan "mendesak" hanya diketahui orang yang sedang menekan tombolnya — pada detik
   * itu. Kalau ada, bentuk balasannya berubah jadi objek; pemanggil lama yang tidak
   * memakainya tidak tersentuh sama sekali (lihat overload di bawah).
   *
   * `wajib` = pernyataan yang harus dicentang dulu sebelum tombolnya hidup. Kotak yang bisa
   * dilewati tapi berbunyi "saya sudah …" hanya melatih orang mengabaikannya.
   */
  centang?: { label: string; keterangan?: string; wajib?: boolean };
  /** Kalimat di bawah kotak isian saat alasannya sudah cukup: ke mana kalimat itu disimpan. */
  petunjuk?: string;
}

/** `null` = dibatalkan. String = alasan yang diketik (sudah di-trim). */
export type HasilPrompt = string | null;

/** Balasan saat `centang` dipakai. `null` = dibatalkan. */
export type HasilPromptCentang = { alasan: string; centang: boolean } | null;

function PromptUI({ opts, onDone }: { opts: PromptOpts; onDone: (v: HasilPrompt | HasilPromptCentang) => void }) {
  const [teks, setTeks] = useState(opts.nilaiAwal ?? '');
  const [centang, setCentang] = useState(false);
  const selesai = () => onDone(opts.centang ? { alasan: teks.trim(), centang } : teks.trim());
  const maks = opts.maxLength ?? 140;
  const min = opts.minLength ?? 4;
  const cukup = teks.trim().length >= min;
  const belumDicentang = opts.centang?.wajib === true && !centang;

  useEffect(() => {
    // Enter TIDAK menyetujui di sini — kursornya ada di kotak isian, dan menekan Enter
    // sambil mengetik alasan akan mengirim kalimat setengah jadi.
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onDone(null); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onDone]);

  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  const c = {
    card: isLight ? '#FAFAFA' : '#042C53',
    text: isLight ? '#0F0F12' : '#E6F1FB',
    sub: isLight ? '#6B7280' : '#85B7EB',
    border: isLight ? 'rgba(0,0,0,.1)' : '#0C447C',
    field: isLight ? '#FFFFFF' : '#020F1C',
  };

  return (
    <div onClick={() => onDone(null)}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.55)', backdropFilter: 'blur(2px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 4000, padding: 16 }}>
      <div onClick={e => e.stopPropagation()} role="alertdialog" aria-modal="true"
        style={{ background: c.card, color: c.text, border: `1px solid ${c.border}`, borderRadius: 14, padding: 22, width: 'min(460px,94vw)', boxShadow: isLight ? '0 24px 60px rgba(0,0,0,.18)' : '0 24px 60px rgba(0,0,0,.6)' }}>
        {opts.title && <h2 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 8px' }}>{opts.title}</h2>}
        <div style={{ fontSize: 13.5, lineHeight: 1.5, color: c.sub, whiteSpace: 'pre-line', marginBottom: 16 }}>{opts.message}</div>

        <label style={{ display: 'block', fontSize: 11, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: c.sub, marginBottom: 6 }}>
          {opts.label}
        </label>
        <textarea
          autoFocus rows={2} maxLength={maks} value={teks}
          onChange={e => setTeks(e.target.value)}
          placeholder={opts.placeholder}
          style={{ width: '100%', background: c.field, color: c.text, border: `1px solid ${c.border}`, borderRadius: 6, padding: '9px 11px', fontSize: 13, lineHeight: 1.55, resize: 'vertical', outline: 'none', fontFamily: 'inherit' }}
        />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 6, marginBottom: 16 }}>
          <span style={{ fontSize: 11, color: c.sub }}>
            {cukup ? (opts.petunjuk ?? 'Tersimpan di jejak audit dan garis waktu orang ini.') : `Minimal ${min} huruf.`}
          </span>
          <span style={{ fontSize: 11, color: c.sub, fontFamily: "'JetBrains Mono',monospace" }}>{teks.length}/{maks}</span>
        </div>

        {opts.centang && (
          <label style={{ display: 'flex', gap: 9, alignItems: 'flex-start', marginBottom: 16, cursor: 'pointer' }}>
            <input type="checkbox" checked={centang} onChange={e => setCentang(e.target.checked)}
              style={{ marginTop: 2, accentColor: '#EF9F27', width: 15, height: 15, flex: '0 0 auto' }} />
            <span style={{ fontSize: 12.5, lineHeight: 1.5 }}>
              {opts.centang.label}
              {opts.centang.keterangan && (
                <span style={{ display: 'block', fontSize: 11.5, color: c.sub, marginTop: 2 }}>
                  {opts.centang.keterangan}
                </span>
              )}
            </span>
          </label>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <PrimaButton variant="ghost" onClick={() => onDone(null)}>{opts.cancelLabel ?? 'Batal'}</PrimaButton>
          <PrimaButton variant={opts.variant ?? 'warning'} disabled={!cukup || belumDicentang} onClick={selesai}
            data-tooltip={!cukup ? `Tulis dulu minimal ${min} huruf.` : belumDicentang ? 'Centang dulu pernyataan di atas.' : undefined}>
            {opts.confirmLabel ?? 'Lanjut'}
          </PrimaButton>
        </div>
      </div>
    </div>
  );
}

export function promptDialog(
  opts: PromptOpts & { centang: NonNullable<PromptOpts['centang']> },
): Promise<HasilPromptCentang>;
export function promptDialog(opts: PromptOpts): Promise<HasilPrompt>;
export function promptDialog(opts: PromptOpts): Promise<HasilPrompt | HasilPromptCentang> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  return new Promise<HasilPrompt | HasilPromptCentang>(resolve => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const done = (val: HasilPrompt | HasilPromptCentang) => {
      root.unmount();
      host.remove();
      resolve(val);
    };
    root.render(<PromptUI opts={opts} onDone={done} />);
  });
}
