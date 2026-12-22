'use client';
// app/(dashboard)/admin/_panels/TabInsiden.tsx — tab Insiden (Pusat Kendali §6.4): dugaan Penjaga + kartu login 24 jam
// (bekas Monitor) + pengaturan ambang (§5.2).
//
// Layar ini MELAPORKAN dan menyediakan pintasan; tidak ada tindakan yang dijalankan mesin tanpa manusia (§7.2).
import { Fragment, useCallback, useEffect, useState } from 'react';
import { RefreshCw, Save, Users, Monitor, Wrench, PauseCircle } from 'lucide-react';
import { toast } from 'sonner';
import PrimaButton from '@/components/ui/PrimaButton';
import { promptDialog } from '@/components/ui/ConfirmDialog';
import { fetchJson } from '@/lib/shared/api';
import {
  ATURAN_PENJAGA, KODE_BISA_DIATUR, MIN_ALASAN_ABAIKAN, tujuanStatus,
  type KodeAturan, type PenjagaAtur, type StatusInsiden, type Tingkat,
} from '@/lib/admin/penjaga-aturan';
import type { Keadaan } from '@/lib/admin/jadwal-cron';
import { KartuLogin } from './KartuLogin';
import { BlokirIpPanel } from './BlokirIpPanel';
import { PenjagaTindakanPanel } from './PenjagaTindakanPanel';

interface BarisInsiden {
  id: number; kode: KodeAturan; label: string; tingkat: Tingkat; status: StatusInsiden;
  user_id: number | null; username: string | null; jumlah: number;
  jendela_mulai: string; jendela_akhir: string; ringkasan: string; catatan: string | null;
  ditangani_oleh: string | null; ditangani_pada: string | null; kabar_saja: boolean;
}
interface BarisRincian { id: number; waktu: string; username: string | null; event_type: string; ip_address: string | null; detail: string | null }
interface Balasan {
  ok: boolean; message?: string; data?: BarisInsiden[]; atur?: PenjagaAtur; bawaan?: boolean;
  cron?: { keadaan: Keadaan; kalimat: string; terakhir: string | null } | null;
}

const LENCANA_TINGKAT: Record<Tingkat, string> = { RENDAH: 'badge-gray', SEDANG: 'badge-yellow', TINGGI: 'badge-red', KRITIS: 'badge-red' };
const LABEL_STATUS: Record<StatusInsiden, string> = { BARU: 'BARU', DIPERIKSA: 'DIPERIKSA', SELESAI: 'SELESAI', DIABAIKAN: 'DIABAIKAN' };
const LABEL_TOMBOL: Record<StatusInsiden, string> = { BARU: '', DIPERIKSA: 'PERIKSA', SELESAI: 'SELESAI', DIABAIKAN: 'ABAIKAN' };
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function waktu(w: string | null): string {
  if (!w) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(w);
  return m ? `${m[3]} ${BULAN[Number(m[2]) - 1]} ${m[4]}.${m[5]}` : w;
}

export interface PintasanInsiden {
  keAkses: (userId: number) => void;
  keSesi: () => void;
  kePemeliharaan: (pesan: string) => void;
  /** Tahap 8 — tingkat 2 §7.2: alasan terisi "Dugaan #id …", pesan bawaan yang jujur dipakai apa adanya. */
  keHentikanSimpan: (alasan: string) => void;
}

export function TabInsiden({ pintasan }: { pintasan: PintasanInsiden }) {
  const [saring, setSaring] = useState<'terbuka' | 'ditutup' | 'semua'>('terbuka');
  const [data, setData] = useState<Balasan | null>(null);
  const [loading, setLoading] = useState(false);
  const [buka, setBuka] = useState<number | null>(null);
  const [rincian, setRincian] = useState<{ id: number; baris: BarisRincian[]; terpangkas: boolean } | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const [atur, setAtur] = useState<PenjagaAtur | null>(null);
  const [simpanAtur, setSimpanAtur] = useState(false);
  const [segarLogin, setSegarLogin] = useState(0);

  const muat = useCallback(async (s: typeof saring) => {
    setLoading(true);
    const j = await fetchJson(`/api/admin/insiden?saring=${s}`) as Balasan;
    setLoading(false);
    setData(j);
    if (j.ok && j.atur) setAtur(j.atur);
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- pola muat-awal panel Admin
  useEffect(() => { void muat(saring); }, [muat, saring]);

  async function bukaRincian(id: number) {
    if (buka === id) { setBuka(null); return; }
    setBuka(id); setRincian(null);
    const j = await fetchJson(`/api/admin/insiden?id=${id}`) as { ok: boolean; message?: string; baris?: BarisRincian[]; terpangkas?: boolean };
    if (!j.ok) { toast.error(j.message ?? 'Gagal memuat rincian.'); return; }
    setRincian({ id, baris: j.baris ?? [], terpangkas: !!j.terpangkas });
  }

  async function ubah(i: BarisInsiden, ke: StatusInsiden) {
    let catatan = '';
    if (ke === 'DIABAIKAN') {
      const lama = i.kode === 'A3' ? ` Akun ini tidak akan dilaporkan lagi untuk aturan ini selama ${data?.atur?.abaikanA3Hari ?? 7} hari.` : '';
      const r = await promptDialog({
        title: 'Abaikan dugaan', label: 'Alasan', minLength: MIN_ALASAN_ABAIKAN, maxLength: 500,
        message: `${i.ringkasan}\n\nDugaan yang diabaikan tidak dimunculkan lagi sampai masa tenang berakhir.${lama}`,
        confirmLabel: 'Abaikan', placeholder: 'misalnya akun uji coba, sudah dikonfirmasi ke orangnya',
      });
      if (r === null) return;
      catatan = r;
    } else if (ke === 'SELESAI') {
      const r = await promptDialog({
        title: 'Tandai selesai', label: 'Catatan penanganan', minLength: 0, maxLength: 500,
        message: `${i.ringkasan}\n\nTulis apa yang sudah dilakukan (boleh kosong).`, confirmLabel: 'Selesai',
      });
      if (r === null) return;
      catatan = r;
    }
    setSibuk(true);
    const j = await fetchJson('/api/admin/insiden', { method: 'PATCH', body: JSON.stringify({ id: i.id, dari: i.status, ke, catatan }) });
    setSibuk(false);
    if (!j.ok) { toast.error(j.message ?? 'Gagal mengubah status.'); if (j.status === 409) void muat(saring); return; }
    toast.success(`Dugaan #${i.id}: ${LABEL_STATUS[ke].toLowerCase()}.`);
    void muat(saring);
  }

  const ubahAmbang = (k: KodeAturan, p: Partial<PenjagaAtur['aturan']['A1a']>) =>
    setAtur((a) => (a ? { ...a, aturan: { ...a.aturan, [k]: { ...a.aturan[k as keyof PenjagaAtur['aturan']], ...p } } } : a));
  const berubahAtur = !!atur && !!data?.atur && JSON.stringify(atur) !== JSON.stringify(data.atur);

  async function simpanAmbang() {
    if (!atur) return;
    setSimpanAtur(true);
    const j = await fetchJson('/api/admin/insiden', { method: 'PUT', body: JSON.stringify({ penjaga: atur }) });
    setSimpanAtur(false);
    if (!j.ok) { toast.error(j.message ?? 'Gagal menyimpan ambang.'); return; }
    toast.success('Ambang Penjaga disimpan dan tercatat di Jejak Audit.');
    void muat(saring);
  }

  const daftar = data?.data ?? [];
  const cron = data?.cron;

  return (
    <div>
      <div className="ap-pm-kepala">
        <div className="ap-section-title" style={{ margin: 0, border: 'none', padding: 0 }}>INSIDEN</div>
        <PrimaButton variant="ghost" size="sm" iconLeft={<RefreshCw size={12} />} disabled={loading}
          onClick={() => { void muat(saring); setSegarLogin((n) => n + 1); }}>
          {loading ? 'MEMUAT…' : 'MUAT ULANG'}
        </PrimaButton>
      </div>

      <KartuLogin segarkan={segarLogin} />

      <BlokirIpPanel />

      <PenjagaTindakanPanel />

      {cron && cron.keadaan !== 'hijau' && (
        <div className="ap-sk-ingat">
          <span>
            Tugas terjadwal <b>penjaga</b> {cron.keadaan === 'menunggu' ? 'belum pernah jalan' : 'tidak jalan sesuai jadwal'}
            {cron.kalimat ? `: ${cron.kalimat}` : '.'} Dugaan baru tidak tercatat selama tugas ini mati. Pasang di Task
            Scheduler (panduan instalasi §9.2).
          </span>
        </div>
      )}
      {data && !data.ok && <div className="ap-sk-ingat">{data.message ?? 'Gagal memuat.'}</div>}

      <div className="ap-tt-hari" role="group" aria-label="Saring dugaan" style={{ marginBottom: 12 }}>
        {([['terbuka', 'Perlu ditangani'], ['ditutup', 'Sudah ditutup'], ['semua', 'Semua']] as const).map(([k, l]) => (
          <button key={k} type="button" className={`ap-tt-chip${saring === k ? ' aktif' : ''}`} aria-pressed={saring === k} onClick={() => setSaring(k)}>{l}</button>
        ))}
        {cron?.terakhir && <span className="ap-pm-jam" style={{ alignSelf: 'center', marginLeft: 6 }}>Penjaga terakhir membaca {waktu(cron.terakhir)}</span>}
      </div>

      {data?.ok && daftar.length === 0 && (
        <div className="ap-pm-bersih" style={{ marginBottom: 14 }}>
          {saring === 'terbuka' ? 'Tidak ada dugaan yang perlu ditangani.' : 'Belum ada dugaan di daftar ini.'}
        </div>
      )}

      {daftar.length > 0 && (
        <div className="ap-table-wrap" style={{ marginBottom: 16 }}>
          <table className="ap-table ap-tt-tabel">
            <thead><tr><th>TINGKAT</th><th>DUGAAN</th><th>AKUN</th><th>JENDELA</th><th>STATUS</th><th /></tr></thead>
            <tbody>
              {daftar.map((i) => (
                <Fragment key={i.id}>
                  <tr>
                    <td>
                      <span className={`ap-badge ${LENCANA_TINGKAT[i.tingkat]}`}>{i.tingkat}</span>
                      {i.kabar_saja && <div className="ap-tt-ep">kabar saja</div>}
                    </td>
                    <td>
                      <div className="ap-tt-nama">{i.kode} · {i.label}</div>
                      <div className="ap-tt-kalimat">{i.ringkasan}</div>
                    </td>
                    <td data-label="Akun">{i.username ?? (i.kode === 'A1b' ? 'banyak akun' : '—')}</td>
                    <td className="mono" data-label="Jendela">{waktu(i.jendela_mulai)} – {waktu(i.jendela_akhir)}</td>
                    <td data-label="Status">
                      <span className={`ap-badge ${i.status === 'BARU' ? 'badge-yellow' : 'badge-gray'}`}>{LABEL_STATUS[i.status]}</span>
                      {i.ditangani_oleh && <div className="ap-tt-ep">{i.ditangani_oleh}{i.ditangani_pada ? ` · ${waktu(i.ditangani_pada)}` : ''}</div>}
                      {i.catatan && <div className="ap-tt-kalimat">{i.catatan}</div>}
                    </td>
                    <td>
                      <PrimaButton variant="ghost" size="sm" onClick={() => void bukaRincian(i.id)} aria-expanded={buka === i.id}>
                        {buka === i.id ? 'TUTUP' : 'RINCIAN'}
                      </PrimaButton>
                    </td>
                  </tr>
                  {buka === i.id && (
                    <tr>
                      <td colSpan={6} style={{ background: 'var(--ap-aksen-bg)' }}>
                        <div className="ap-row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                          {tujuanStatus(i.status).map((ke) => (
                            <PrimaButton key={ke} size="sm" disabled={sibuk}
                              variant={ke === 'SELESAI' ? 'success' : ke === 'DIABAIKAN' ? 'ghost' : 'purple'}
                              onClick={() => void ubah(i, ke)}>
                              {ke === 'DIABAIKAN' && i.kode === 'A3' ? `ABAIKAN AKUN INI ${data?.atur?.abaikanA3Hari ?? 7} HARI` : LABEL_TOMBOL[ke]}
                            </PrimaButton>
                          ))}
                          {i.user_id != null && (
                            <PrimaButton size="sm" variant="ghost" iconLeft={<Users size={12} />} onClick={() => pintasan.keAkses(i.user_id!)}>
                              BUKA DI PUSAT AKSES
                            </PrimaButton>
                          )}
                          <PrimaButton size="sm" variant="ghost" iconLeft={<Monitor size={12} />} onClick={pintasan.keSesi}>
                            SESI AKTIF
                          </PrimaButton>
                          <PrimaButton size="sm" variant="ghost" iconLeft={<Wrench size={12} />}
                            onClick={() => pintasan.kePemeliharaan(`Pemeriksaan keamanan: ${i.label.toLowerCase()}. Simpan pekerjaan Anda. Aplikasi ditutup sementara.`)}>
                            PEMELIHARAAN
                          </PrimaButton>
                          <PrimaButton size="sm" variant="ghost" iconLeft={<PauseCircle size={12} />}
                            onClick={() => pintasan.keHentikanSimpan(`Dugaan #${i.id}: ${i.label.toLowerCase()}${i.username ? ` (${i.username})` : ''}`)}>
                            HENTIKAN PENYIMPANAN
                          </PrimaButton>
                        </div>
                        {!rincian || rincian.id !== i.id ? (
                          <div style={{ color: 'var(--ap-dim)', fontSize: 11 }}>MEMUAT…</div>
                        ) : (
                          <>
                            {rincian.terpangkas && (
                              <div className="ap-sk-ingat">Sebagian rincian sudah melewati masa simpan jejak audit dan tidak bisa dibaca lagi.</div>
                            )}
                            <table className="ap-table">
                              <thead><tr><th>WAKTU</th><th>AKUN</th><th>PERISTIWA</th><th>IP</th><th>KETERANGAN</th></tr></thead>
                              <tbody>
                                {rincian.baris.length === 0 && (
                                  <tr><td colSpan={5} style={{ color: 'var(--ap-dim)' }}>Tidak ada baris yang masih tersimpan.</td></tr>
                                )}
                                {rincian.baris.map((b) => (
                                  <tr key={b.id}>
                                    <td className="mono" style={{ whiteSpace: 'nowrap' }}>{b.waktu}</td>
                                    <td>{b.username ?? '—'}</td>
                                    <td className="mono">{b.event_type}</td>
                                    <td className="mono">{b.ip_address ?? '—'}</td>
                                    <td style={{ fontSize: 11 }}>{b.detail ?? '—'}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {atur && (
        <div className="ap-card">
          <div className="ap-card-title">Ambang Penjaga</div>
          <p className="ap-tt-teks">
            Dugaan dicatat bila jumlah kejadian dalam rentang waktu tertentu mencapai ambangnya. Setiap perubahan ambang tercatat di Jejak Audit. Dua aturan selalu dilaporkan dan tidak bisa diatur: A7 (Super Admin baru) dan A8 (pemantauan dilonggarkan, yaitu aturan dimatikan, ambang dinaikkan, rentang waktu dipendekkan, atau masa tenang dipanjangkan).
          </p>
          {data?.bawaan && (
            <div className="ap-sk-ingat">
              Ambang masih memakai angka bawaan aplikasi. Kode PRIMA bisa dibaca orang lain, jadi angka bawaan bisa diketahui lalu dihindari. Ubah sedikit sesuai kebiasaan kantor.
            </div>
          )}
          <div className="ap-table-wrap">
            <table className="ap-table">
              <thead><tr><th>ATURAN</th><th>NYALA</th><th>AMBANG</th><th>JENDELA (MENIT)</th></tr></thead>
              <tbody>
                {KODE_BISA_DIATUR.map((k) => {
                  const a = atur.aturan[k];
                  return (
                    <tr key={k}>
                      <td><div className="ap-tt-nama">{k} · {ATURAN_PENJAGA[k].label}</div><div className="ap-tt-ep">tingkat {ATURAN_PENJAGA[k].tingkat.toLowerCase()}{ATURAN_PENJAGA[k].kabarSaja ? ', kabar saja' : ''}</div></td>
                      <td><input type="checkbox" checked={a.aktif} aria-label={`Nyalakan ${k}`} onChange={(e) => ubahAmbang(k, { aktif: e.target.checked })} /></td>
                      <td>
                        <label className="ap-tt-label">
                          <input className="ap-input" style={{ width: 80 }} type="number" min={1} max={1000} value={a.ambang}
                            onChange={(e) => ubahAmbang(k, { ambang: Number(e.target.value) })} />
                          {ATURAN_PENJAGA[k].satuan}
                        </label>
                      </td>
                      <td>
                        <input className="ap-input" style={{ width: 80 }} type="number" min={1} max={1440} value={a.jendelaMenit}
                          aria-label={`Jendela ${k} dalam menit`} onChange={(e) => ubahAmbang(k, { jendelaMenit: Number(e.target.value) })} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="ap-row" style={{ gap: 12, marginTop: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <label className="ap-tt-label">Masa tenang
              <input className="ap-input" style={{ width: 70 }} type="number" min={1} max={720} value={atur.masaTenangJam}
                onChange={(e) => setAtur({ ...atur, masaTenangJam: Number(e.target.value) })} /> jam
            </label>
            <label className="ap-tt-label">Abaikan A3
              <input className="ap-input" style={{ width: 70 }} type="number" min={1} max={90} value={atur.abaikanA3Hari}
                onChange={(e) => setAtur({ ...atur, abaikanA3Hari: Number(e.target.value) })} /> hari
            </label>
            <label className="ap-tt-label">Notifikasi paling sering tiap
              <input className="ap-input" style={{ width: 70 }} type="number" min={1} max={72} value={atur.selangLoncengJam}
                onChange={(e) => setAtur({ ...atur, selangLoncengJam: Number(e.target.value) })} /> jam
            </label>
            <PrimaButton variant="primary" size="sm" iconLeft={<Save size={12} />} disabled={!berubahAtur || simpanAtur} onClick={() => void simpanAmbang()}>
              {simpanAtur ? 'MENYIMPAN…' : 'SIMPAN'}
            </PrimaButton>
          </div>
        </div>
      )}
    </div>
  );
}
