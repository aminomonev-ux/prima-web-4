'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Monitor, Shield, Activity, Users,
  Radio, Search, Mail,
  Power, ShieldCheck, MessageSquareWarning, ListChecks, Menu, Stethoscope,
  ClipboardCheck, Wrench, HardDrive, Timer, User, Table, Globe, KeyRound,
} from 'lucide-react';
import { ROLE_LABELS } from '@/lib/constants';
import ThemeToggle from '@/components/ui/ThemeToggle';
// U1: lencana profil bersama — Menu aplikasi, Ganti Password, Keluar, ketiganya bertanya dulu
// (`bolehTinggalkanHalaman`). Menu pengguna buatan sendiri yang dulu di sini memindah ke /menu
// TANPA bertanya, padahal Pusat Akses memasang pengingat belum-tersimpan.
import UserBadge from '@/components/ui/UserBadge';
import type { Role } from '@/types';
import { PromotionRequestsPanel } from './_panels/PromotionRequestsPanel';
import { RimaFeedbackPanel } from './_panels/RimaFeedbackPanel';
import { MenuAccessRoleTab } from './_panels/MenuAccessPanel';
import { TabSessions } from './_panels/TabSessions';
import { TabAppControl } from './_panels/TabAppControl';
import { TabInsiden } from './_panels/TabInsiden';
import { TabPusatAkses, type TampilanAkses } from './_panels/TabPusatAkses';
import { TabTinjauan } from './_panels/TabTinjauan';
import { TabSecurityStatus } from './_panels/TabSecurityStatus';
import { TabBroadcast } from './_panels/TabBroadcast';
import { TabAuditTrail } from './_panels/TabAuditTrail';
import { TabEmailNotif } from './_panels/TabEmailNotif';
import { TabPemeriksaan } from './_panels/TabPemeriksaan';
import { TabPemeliharaan } from './_panels/TabPemeliharaan';
import { TabDriveBackup } from './_panels/TabDriveBackup';
import { TabTugasTerjadwal } from './_panels/TabTugasTerjadwal';
import { IpServerPanel } from './_panels/IpServerPanel';
import { PassphrasePanel } from './_panels/PassphrasePanel';
import { fetchJson } from '@/lib/shared/api';
import { bolehTinggalkanHalaman } from '@/lib/shared/belum-tersimpan';
import { useKabarInsiden, useMerahSistem } from '@/lib/shared/kabar-sa';
import type { Temuan } from '@/lib/admin/pemeriksaan';
// Berkas DAUN — tipe saja, tapi jalurnya tetap penting: lapisan servernya menyeret
// mysql2 ke bundel peramban lewat satu impor NILAI (preseden Tahap 5).
import type { BarisAntrean } from '@/lib/admin/permintaan-baris';
import './admin.css';

interface Props { userId: number; username: string; role: Role; sessionId: string; themePreference: 'dark' | 'light'; }

type Tab = 'sessions'|'app-control'|'insiden'|'pusat-akses'|'menu-access'|'security-status'|'broadcast'|'audit-trail'|'email-notif'|'promotion'|'rima-feedback'|'pemeriksaan'|'tinjauan'|'pemeliharaan'|'drive-backup'|'tugas-terjadwal'|'ip-server'|'passphrase';

/**
 * Rel diringkas 2026-12-07 (CONCEPT-pusat-kendali §2.4b): 16 menu jadi 10. Yang digabung WADAH-nya saja —
 * `Tab` tetap enam belas tujuan, jadi tiap pintasan (`setTab('pemeliharaan')`, `keTab` temuan Pemeriksaan)
 * mendarat di tempat yang sama. Satu menu rel = satu atau beberapa tujuan (`subs`), dipilih lewat deret
 * tombol di atas isi. `sa` = khusus Super Admin: tujuan yang tidak boleh dilihat tidak ditawarkan, dan menu
 * yang semua tujuannya tertutup tidak tampil di rel. Halaman /admin sendiri sudah khusus SUPER_ADMIN
 * (`page.tsx` + `proxy.ts`), jadi `sa` jaring kedua — menjaga rel tetap jujur kalau pagar halamannya
 * suatu saat dibuka untuk peran lain.
 */
type Sub = {
  id: Tab; label: string; icon: React.ReactNode; sa?: boolean;
  /** Dua tujuan pertama Pusat Akses berbagi satu tab; yang membedakan tampilannya. */
  tampilan?: TampilanAkses;
  lencana?: number; ket?: string;
};
type MenuRel = {
  label: string; icon: React.ReactNode; subs: Sub[];
  /** Semua tujuannya digambar di SATU halaman (Pemeriksaan di atas, Status di bawah) — tanpa deret tombol. */
  satuHalaman?: boolean;
  lencana?: number; merah?: boolean;
};

const JUDUL_BUANG = 'Buang perubahan yang belum disimpan?';

export default function AdminClient({ userId, username, role, sessionId, themePreference }: Props) {
  void userId;
  const isSA      = role === 'SUPER_ADMIN';
  const [tab, setTab]           = useState<Tab>(isSA ? 'pusat-akses' : 'menu-access');
  // Siapa yang sedang dibuka di Pusat Akses. Dipegang di SINI, bukan di dalam tabnya,
  // karena tombol ATUR di layar Tinjauan memindahkan orangnya ke sana — dan prop yang
  // disalin ke state lokal lewat efek berarti dua salinan satu fakta plus satu efek
  // yang harus menjaganya tetap sama.
  const [pilihOrang, setPilihOrang] = useState<number | null>(null);
  // Tampilan Pusat Akses (berkas satu orang | tabel semua orang) — di sini karena alasan yang sama:
  // tab Peran membukanya langsung di "Semua orang", pintasan ATUR selalu di "Satu orang".
  const [tampilanAkses, setTampilanAkses] = useState<TampilanAkses>('satu');
  const bukaOrang = useCallback((id: number) => { setPilihOrang(id); setTampilanAkses('satu'); setTab('pusat-akses'); }, []);
  // Hanya berarti di bawah 720px, tempat rel berubah jadi laci. Di lebar lain kelasnya
  // tidak dipakai CSS mana pun, jadi tidak perlu dijaga per ukuran layar.
  const [railOpen, setRail]     = useState(false);
  const [currentTheme, setCurrentTheme] = useState<'dark' | 'light'>(themePreference);
  // Pintasan "Pemeliharaan" dari tab Insiden membawa pesan yang sudah terisi (§6.4).
  const [pesanPemeliharaan, setPesanPemeliharaan] = useState<string | undefined>(undefined);
  const [alasanBeku, setAlasanBeku] = useState<string | undefined>(undefined);
  // §5.3 — dugaan Penjaga berstatus BARU, dari tanya 30 detik yang sama dengan lencana Kesehatan Sistem.
  const kabarInsiden = useKabarInsiden();

  // P10 — datanya dipegang di sini, bukan di dalam tabnya, karena lencana angka di rel
  // harus menyala tanpa tabnya pernah dibuka. Itu seluruh alasan §16.3 memindahkan
  // tab mendatar jadi rel: sesuatu yang menunggu tidak boleh cuma diketahui oleh yang
  // kebetulan mengklik.
  const [temuan, setTemuan]     = useState<Temuan[]>([]);
  const [pmLoad, setPmLoad]     = useState(false);
  const [pmJam, setPmJam]       = useState('');
  const [pmErr, setPmErr]       = useState('');

  const muatPemeriksaan = useCallback(async () => {
    setPmLoad(true); setPmErr('');
    const j = await fetchJson('/api/admin/pemeriksaan') as { ok: boolean; data?: Temuan[]; message?: string };
    setPmLoad(false);
    if (j.ok && j.data) {
      setTemuan(j.data);
      // Jam distempel saat balasan tiba, bukan saat tombol ditekan — ia menyatakan
      // "angka ini dari jam berapa", bukan "saya menekan jam berapa".
      setPmJam(new Date().toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}));
    } else {
      setPmErr(j.message ?? 'Gagal memuat pemeriksaan.');
    }
  }, []);

  // Pemuatan awal. `muatPemeriksaan` menyalakan penanda sibuk sebelum `await` — dan itu
  // memang yang dibutuhkan tombol Periksa Ulang yang memanggil fungsi yang sama. Pola
  // muat-awal yang sama dipakai seluruh panel di folder ini.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (isSA) void muatPemeriksaan(); }, [isSA, muatPemeriksaan]);

  const perluDilihat = temuan.filter(t => t.keparahan !== 'aman').length;
  const adaMerah = temuan.some(t => t.keparahan === 'merah');

  // §5.3 — tanya 30 detik PenjagaPemeliharaan membawa jumlah merah Kesehatan Sistem. Kalau berbeda dengan daftar yang
  // sedang dipegang, daftar dimuat ulang: lencana rel tidak boleh tertinggal dari kenyataan sampai orang menekan Periksa.
  const merahSistem = useMerahSistem();
  const merahDipegang = temuan.filter(t => t.golongan === 'sistem' && t.keparahan === 'merah').length;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- kabar dari luar (tanya 30 detik) memicu pemuatan, pola muat-awal panel ini
    if (isSA && merahSistem !== null && !pmLoad && pmJam && merahSistem !== merahDipegang) void muatPemeriksaan();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hanya saat kabar berubah, bukan tiap kali daftar dimuat
  }, [merahSistem]);

  // P4 — antrean permintaan akses. Dipegang di sini karena alasan yang persis sama
  // dengan `temuan`: lencana angkanya harus menyala tanpa tab Pusat Akses pernah
  // dibuka. Permintaan yang cuma terlihat oleh yang kebetulan mengklik adalah
  // permintaan yang tetap dikejar lewat WhatsApp.
  const [antrean, setAntrean] = useState<BarisAntrean[]>([]);
  const muatAntrean = useCallback(async () => {
    const j = await fetchJson('/api/admin/permintaan-akses') as { ok: boolean; data?: BarisAntrean[] };
    if (j.ok && j.data) setAntrean(j.data);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (isSA) void muatAntrean(); }, [isSA, muatAntrean]);

  // Permohonan promosi yang menunggu — sejak Promosi jadi tampilan di dalam Pusat Akses ia tidak punya
  // baris rel sendiri, jadi jumlahnya ikut lencana Pusat Akses (alasan yang sama dengan `antrean`).
  const [promosiMenunggu, setPromosiMenunggu] = useState(0);
  useEffect(() => {
    if (!isSA) return;
    let batal = false;
    void (fetchJson('/api/admin/promotion/list?status=PENDING') as Promise<{ ok: boolean; data?: unknown[] }>)
      .then(j => { if (!batal && j.ok && j.data) setPromosiMenunggu(j.data.length); });
    return () => { batal = true; };
  }, [isSA]);

  // Pintasan temuan "Buka Status" mendarat di halaman Pemeriksaan & Status — digulir ke bagian Status-nya.
  useEffect(() => {
    if (tab === 'security-status' && isSA) document.getElementById('ap-status')?.scrollIntoView({ block: 'start' });
  }, [tab, isSA]);

  // Apply theme dari DB ke <html> + sync cookie. Selaras menu-client.tsx —
  // cegah Admin Panel pakai cookie stale (mis. light) saat DB preference dark.
  useEffect(() => {
    if (themePreference === 'light') {
      document.documentElement.setAttribute('data-theme', 'light');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    document.cookie = `prima_theme=${themePreference};path=/;max-age=31536000;SameSite=Lax`;
  }, [themePreference]);

  // Escape menutup laci. Ia menutupi seluruh layar di lebar ponsel, jadi tanpa ini
  // satu-satunya jalan keluar adalah menemukan tirainya — preseden yang sama dengan
  // modal Riwayat Simpan BLUD, yang juga baru ketahuan waktu dicoba, bukan dibaca.
  useEffect(() => {
    if (!railOpen) return;
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') setRail(false); };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [railOpen]);

  const roleLabel = ROLE_LABELS[role] ?? role;

  // Pindah bagian lewat rel membongkar tabnya — isian Pusat Akses yang belum disimpan ikut hilang.
  // Tombol rel bukan <a href>, jadi jaring klik `belum-tersimpan.ts` tidak melihatnya: ditanya di sini.
  async function pindahTab(id: Tab) {
    if (id !== tab && !(await bolehTinggalkanHalaman())) return;
    setTab(id); setRail(false);
  }

  /**
   * Tahap 5 langkah 7 (§17.4) — tab USER MANAGEMENT DIMATIKAN di commit yang sama
   * dengan lahirnya Pusat Akses, bukan sebagai pekerjaan susulan. Dua pintu ke
   * pengaturan yang sama berarti dua admin bisa saling menimpa tanpa satu pun 409
   * berbunyi: layar lama menyimpan lewat tiga endpoint terpisah tanpa sidik jari,
   * jadi ia akan menghapus pekerjaan Pusat Akses tanpa suara.
   *
   * Tab AKSES MENU TETAP ADA, berganti nama jadi **Peran**. Ia bukan pintu kedua ke
   * pengaturan yang sama: yang diatur di sana aturan sebuah PERAN (mengenai semua
   * pemegangnya sekaligus), bukan wewenang satu orang. Perkecualian per-ORANG yang
   * dulu dibuka dari tab Pengguna sekarang hidup di dalam Pusat Akses, bersarang di
   * bawah modulnya. Sejak 2026-12-07 tabel orang × menu (W6) ikut pindah ke sana sebagai
   * tampilan "Semua orang": semua yang menyangkut ORANG satu menu, Peran tinggal aturan bawaan.
   *
   * R2 — sebelas tujuan yang sama, dikelompokkan empat. Yang berubah cuma WADAH-nya:
   * `id` tiap tujuan tidak disentuh, dan isi tabnya tidak dibuka sama sekali. Kalau
   * ada yang rusak sesudah commit ini, penyebabnya hanya bisa satu hal.
   *
   * 2026-12-07 (§2.4b) — rel diringkas 16 → 10 dengan cara yang sama: wadahnya saja. Tinjauan &
   * Promosi jadi tujuan di dalam Pusat Akses, Sakelar + Pemeliharaan satu menu, Pemeriksaan + Status
   * satu halaman, Broadcast/Email/RIMA satu menu "Komunikasi". Keamanan (Sesi Aktif, Insiden, Jejak
   * Audit) dan Peran sengaja tetap sendiri — keputusan pemilik.
   *
   * Kelompoknya mengikuti maket (§16.3). Ketiga tujuan yang di maket bernama Pusat
   * Akses / Pemeriksaan / Tinjauan sekarang SUDAH ada — lahir berturut-turut di Tahap
   * 5, 4, dan 8. Sampai layarnya benar-benar bisa dibuka, namanya sengaja tidak
   * dipasang di rel: nama untuk layar yang belum ada cuma menjanjikan sesuatu yang
   * tidak bisa ditekan.
   */
  const GRUP: { judul: string; items: MenuRel[] }[] = [
    { judul: 'Akun & Akses', items: [
      // Semua yang menyangkut ORANG: berkasnya, tabelnya, tinjauan berkalanya, dan permohonan naik perannya.
      { label: 'Pusat Akses', icon: <Users size={15}/>, lencana: antrean.length + promosiMenunggu, subs: [
        { id: 'pusat-akses', tampilan: 'satu',  label: 'Satu orang',  icon: <User size={13}/>, sa: true, lencana: antrean.length,
          ket: 'Lihat dan atur satu orang: peran, status, akses modul, dan izin menunya.' },
        { id: 'pusat-akses', tampilan: 'semua', label: 'Semua orang', icon: <Table size={13}/>, sa: true,
          ket: 'Bandingkan dan atur izin menu banyak orang sekaligus dalam satu modul.' },
        { id: 'tinjauan',  label: 'Tinjauan', icon: <ClipboardCheck size={13}/>, sa: true,
          ket: 'Periksa secara berkala siapa saja yang memegang akses khusus dan siapa yang bisa membuka folder Drive.' },
        // W4: dulu "Permintaan", lalu "Promosi Peran" di rel. `id` tetap.
        { id: 'promotion', label: 'Promosi',  icon: <ShieldCheck size={13}/>, sa: true, lencana: promosiMenunggu,
          ket: 'Permohonan naik peran yang menunggu keputusan, yang sedang dalam masa tunggu, dan riwayatnya.' },
      ]},
      { label: 'Peran', icon: <ListChecks size={15}/>, subs: [{ id: 'menu-access', label: 'Peran', icon: <ListChecks size={13}/> }] },
      { label: 'Passphrase Admin', icon: <KeyRound size={15}/>, subs: [
        { id: 'passphrase', label: 'Passphrase Admin', icon: <KeyRound size={13}/>, sa: true,
          ket: 'Ganti passphrase yang diminta saat membuka Admin Panel.' },
      ]},
    ]},
    // §3 Pusat Kendali (Tahap 3): kesehatan mesin dipisah dari keamanan akun.
    { judul: 'Aplikasi & Sistem', items: [
      { label: 'Sakelar & Pemeliharaan', icon: <Power size={15}/>, subs: [
        { id: 'app-control',  label: 'Sakelar',      icon: <Power size={13}/>,
          ket: 'Buka, tutup, atau jadikan hanya baca tiap modul maupun seluruh aplikasi.' },
        { id: 'pemeliharaan', label: 'Pemeliharaan', icon: <Wrench size={13}/>, sa: true,
          ket: 'Keluarkan semua pengguna dengan pesan, atau hentikan penyimpanan untuk sementara.' },
      ]},
      // Nama pendek: "Pemeriksaan & Status" + lencana tidak muat sebaris di rel 208px.
      { label: 'Pemeriksaan', icon: <Stethoscope size={15}/>, satuHalaman: true, lencana: perluDilihat, merah: adaMerah, subs: [
        { id: 'pemeriksaan',     label: 'Pemeriksaan', icon: <Stethoscope size={13}/>, sa: true },
        { id: 'security-status', label: 'Status',      icon: <Shield size={13}/> },
      ]},
      { label: 'Tugas terjadwal', icon: <Timer size={15}/>, subs: [{ id: 'tugas-terjadwal', label: 'Tugas terjadwal', icon: <Timer size={13}/>, sa: true }] },
      { label: 'Drive & Backup',  icon: <HardDrive size={15}/>, subs: [{ id: 'drive-backup', label: 'Drive & Backup', icon: <HardDrive size={13}/>, sa: true }] },
      { label: 'IP Server', icon: <Globe size={15}/>, subs: [
        { id: 'ip-server', label: 'IP Server', icon: <Globe size={13}/>, sa: true,
          ket: 'Lihat IP publik server dan periksa apakah sudah berubah.' },
      ]},
    ]},
    { judul: 'Keamanan', items: [
      { label: 'Sesi Aktif', icon: <Monitor size={15}/>, subs: [{ id: 'sessions', label: 'Sesi Aktif', icon: <Monitor size={13}/> }] },
      // Tahap 7: Insiden menyerap Monitor — grafik login 24 jamnya jadi kartu di atas daftar dugaan.
      { label: 'Insiden', icon: <Activity size={15}/>, lencana: kabarInsiden?.baru ?? 0, merah: (kabarInsiden?.baruTinggi ?? 0) > 0,
        subs: [{ id: 'insiden', label: 'Insiden', icon: <Activity size={13}/>, sa: true }] },
      { label: 'Jejak Audit', icon: <Search size={15}/>, subs: [{ id: 'audit-trail', label: 'Jejak Audit', icon: <Search size={13}/> }] },
    ]},
    { judul: 'Lainnya', items: [
      { label: 'Komunikasi', icon: <Radio size={15}/>, subs: [
        { id: 'broadcast',     label: 'Pengumuman', icon: <Radio size={13}/>, ket: 'Kirim pengumuman ke semua pengguna.' },
        { id: 'email-notif',   label: 'Email',     icon: <Mail size={13}/>,  ket: 'Pengaturan dan riwayat email notifikasi.' },
        { id: 'rima-feedback', label: 'RIMA',      icon: <MessageSquareWarning size={13}/>, ket: 'Pertanyaan yang belum bisa dijawab RIMA.' },
      ]},
    ]},
  ];

  /** Tujuan yang boleh dilihat akun ini. Menu tanpa satu pun tujuan tidak digambar di rel. */
  const terlihat = (m: MenuRel) => m.subs.filter(s => isSA || !s.sa);
  /** Kalau hanya satu tujuan yang tersisa, rel menyebut tujuan itu apa adanya ("Sakelar", bukan "Sakelar & Pemeliharaan"). */
  const labelRel = (m: MenuRel) => { const v = terlihat(m); return v.length === 1 && m.subs.length > 1 ? v[0].label : m.label; };
  const subAktif = (s: Sub) => s.id === tab && (!s.tampilan || s.tampilan === tampilanAkses);
  const menuAktif = GRUP.flatMap(g => g.items).find(m => m.subs.some(s => s.id === tab));
  const deret = menuAktif && !menuAktif.satuHalaman ? terlihat(menuAktif) : [];

  async function bukaMenu(m: MenuRel) {
    const v = terlihat(m);
    if (v.some(s => s.id === tab)) { setRail(false); return; }
    await pindahTab(v[0].id);
  }

  /** Deret tombol di atas isi. Bertanya dulu: tujuan yang ditinggalkan bisa memegang isian belum tersimpan. */
  async function pilihSub(s: Sub) {
    if (subAktif(s)) return;
    if (!(await bolehTinggalkanHalaman(JUDUL_BUANG))) return;
    if (s.tampilan) setTampilanAkses(s.tampilan);
    setTab(s.id);
  }

  return (
    <div className="ap-body">
      <header className="ap-top">
        <button
          className="ap-menu-btn"
          type="button"
          aria-label={railOpen ? 'Tutup daftar bagian' : 'Buka daftar bagian'}
          aria-expanded={railOpen}
          onClick={()=>setRail(!railOpen)}
        >
          <Menu size={16}/>
        </button>
        <div className="ap-brand">
          <div className="ap-brand-icon"><Shield size={16}/></div>
          <div className="ap-brand-title">PRIMA · Pusat Kendali</div>
        </div>
        <AdminClock/>
        <div className="ap-top-kanan">
          <ThemeToggle initialTheme={themePreference} onThemeChange={setCurrentTheme} />
          <div className="ap-profil">
            <UserBadge username={username} role={roleLabel.toUpperCase()} isLight={currentTheme === 'light'} />
          </div>
        </div>
      </header>

      <div className="ap-shell">
        {/* Tirai hanya lahir saat laci terbuka — di lebar layar lain `.ap-menu-btn`
            tersembunyi, jadi `railOpen` tidak pernah menyala. */}
        {railOpen && (
          <button className="ap-tirai-rail" type="button" aria-label="Tutup daftar bagian" onClick={()=>setRail(false)}/>
        )}
        <nav className={`ap-rail${railOpen?' buka':''}`} aria-label="Bagian Pusat Kendali">
          {GRUP.map(g => ({ ...g, items: g.items.filter(m => terlihat(m).length > 0) })).filter(g => g.items.length > 0).map(g => (
            <div key={g.judul}>
              <div className="ap-rg-t">{g.judul}</div>
              <div className="ap-rg">
                {g.items.map(m => (
                  <button
                    key={m.label}
                    className={`ap-ri${m === menuAktif ? ' active' : ''}`}
                    type="button"
                    aria-current={m === menuAktif ? 'page' : undefined}
                    onClick={() => void bukaMenu(m)}
                  >
                    {m.icon}<span className="ap-lbl">{labelRel(m)}</span>
                    {m.lencana ? <span className={`ap-ri-lencana${m.merah ? ' merah' : ''}`}>{m.lencana}</span> : null}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <main className="ap-content">
        {deret.length > 1 && menuAktif && (
          <div className="ap-pa-atas">
            <div className="ap-tom-mode" role="tablist" aria-label={`Bagian ${menuAktif.label}`}>
              {deret.map(s => (
                <button key={`${s.id}:${s.tampilan ?? ''}`} type="button" role="tab" aria-selected={subAktif(s)}
                  className={subAktif(s) ? 'aktif' : ''} onClick={() => void pilihSub(s)}>
                  {s.icon} {s.label}
                  {s.lencana ? <span className="ap-ri-lencana">{s.lencana}</span> : null}
                </button>
              ))}
            </div>
            <span className="ap-pa-atas-ket">{deret.find(subAktif)?.ket}</span>
          </div>
        )}
        {tab === 'sessions'        && <TabSessions     selfSessionId={sessionId} isSA={isSA}/>}
        {tab === 'app-control'     && <TabAppControl   isSA={isSA}/>}
        {tab === 'insiden'         && isSA && (
          <TabInsiden pintasan={{
            keAkses: bukaOrang,
            keSesi: () => setTab('sessions'),
            kePemeliharaan: (pesan) => { setPesanPemeliharaan(pesan); setTab('pemeliharaan'); },
            keHentikanSimpan: (alasan) => { setAlasanBeku(alasan); setTab('pemeliharaan'); },
          }}/>
        )}
        {tab === 'pusat-akses'     && isSA && (
          <TabPusatAkses pilih={pilihOrang} setPilih={setPilihOrang}
            tampilan={tampilanAkses} setTampilan={setTampilanAkses}
            antrean={antrean} muatAntrean={muatAntrean}/>
        )}
        {tab === 'pusat-akses'     && !isSA && <div style={{padding:24,color:'var(--ap-dim)'}}>Hanya Super Admin.</div>}
        {tab === 'menu-access'     && (
          <MenuAccessRoleTab isSA={isSA}
            keSemuaOrang={isSA ? () => { setTampilanAkses('semua'); setTab('pusat-akses'); } : undefined}/>
        )}
        {tab === 'broadcast'       && <TabBroadcast/>}
        {tab === 'pemeliharaan'    && isSA && <TabPemeliharaan keSakelar={()=>setTab('app-control')} pesanAwal={pesanPemeliharaan} alasanBekuAwal={alasanBeku}/>}
        {tab === 'drive-backup'    && isSA && <TabDriveBackup/>}
        {tab === 'tugas-terjadwal' && isSA && <TabTugasTerjadwal/>}
        {tab === 'ip-server' && isSA && <IpServerPanel/>}
        {tab === 'passphrase' && isSA && <PassphrasePanel/>}
        {tab === 'audit-trail'     && <TabAuditTrail/>}
        {tab === 'email-notif'     && <TabEmailNotif   isSA={isSA}/>}
        {tab === 'promotion'       && isSA && <PromotionRequestsPanel onJumlahMenunggu={setPromosiMenunggu}/>}
        {tab === 'promotion'       && !isSA && <div style={{padding:24,color:'var(--ap-dim)'}}>Hanya Super Admin.</div>}
        {tab === 'rima-feedback'   && <RimaFeedbackPanel/>}
        {tab === 'tinjauan'        && isSA && (
          // Tautan ATUR memindahkan orangnya ke Pusat Akses, bukan membuka layar
          // pengaturan kedua di sini: mencabut akses butuh alasan (P9) dan pembersihan
          // izin menu (L69), dan dua salinan aturan itu pasti mulai berbeda.
          <TabTinjauan onKeAkses={bukaOrang}/>
        )}
        {/* Satu halaman, dua tujuan: temuan yang perlu tindakan di atas, daftar periksa & keadaan mesin di bawah. */}
        {(tab === 'pemeriksaan' || tab === 'security-status') && (
          <>
            {isSA && (
              <TabPemeriksaan temuan={temuan} loading={pmLoad} jam={pmJam} err={pmErr} onMuat={()=>void muatPemeriksaan()}
                onKeAkses={bukaOrang}
                onKeTab={(t) => {
                  setTab(t as Tab);
                  // Klik kedua "Buka Status" tidak mengubah `tab`, jadi efek penggulirnya tidak jalan lagi.
                  if (t === 'security-status') document.getElementById('ap-status')?.scrollIntoView({ block: 'start' });
                }}/>
            )}
            <div id="ap-status" className={isSA ? 'ap-status-bawah' : undefined}><TabSecurityStatus/></div>
          </>
        )}
        </main>
      </div>
    </div>
  );
}

function AdminClock() {
  const [t, setT] = useState('');
  useEffect(()=>{
    const tick = ()=>setT(new Date().toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}));
    tick(); const id=setInterval(tick,1000); return ()=>clearInterval(id);
  },[]);
  return <div className="ap-clock">{t}</div>;
}

