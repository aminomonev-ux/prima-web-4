'use client';
// Lonceng keamanan global untuk SUPER_ADMIN: lonceng bawaan PRIMA hanya ada di halaman Usulan
// (polling 30 detik), jadi peringatan blokir IP tidak terlihat dari halaman lain.
// Komponen ini polling /api/notifications tiap 10 detik (berhenti saat tab tersembunyi) dan
// membunyikan toast begitu notifikasi keamanan baru masuk.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, ExternalLink, X } from 'lucide-react';
import { toast } from 'sonner';
import { fetchJson } from '@/lib/shared/api';

interface NotifRow { id: number; type: string; pesan: string; created_at: string; dibaca: boolean }
interface Balasan { ok: boolean; data?: NotifRow[]; unread?: number }

const JENIS_KEAMANAN = new Set(['IP_DIBLOKIR', 'PENJAGA_INSIDEN', 'BRUTE_FORCE']);
const SELANG_MS = 10_000;

function teksPolos(html: string): string {
  return html.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

export function LoncengKeamanan() {
  const [daftar, setDaftar] = useState<NotifRow[]>([]);
  const [buka, setBuka] = useState(false);
  const sudahDiingatkan = useRef<Set<number> | null>(null);

  const muat = useCallback(async (signal?: AbortSignal) => {
    const j = await fetchJson('/api/notifications', { signal }) as Balasan;
    if (!j.ok || !j.data) return;
    const keamanan = j.data.filter((n) => JENIS_KEAMANAN.has(n.type) && !n.dibaca);
    if (sudahDiingatkan.current === null) {
      sudahDiingatkan.current = new Set(keamanan.map((n) => n.id));
    } else {
      const baru = keamanan.filter((n) => !sudahDiingatkan.current!.has(n.id));
      for (const n of baru) {
        sudahDiingatkan.current.add(n.id);
        toast.warning(`Notifikasi keamanan baru: ${teksPolos(n.pesan)}`);
      }
    }
    setDaftar(keamanan);
  }, []);

  useEffect(() => {
    let ctrl: AbortController | null = null;
    const tick = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      ctrl?.abort();
      ctrl = new AbortController();
      void muat(ctrl.signal);
    };
    tick();
    const t = setInterval(tick, SELANG_MS);
    const onVis = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis); ctrl?.abort(); };
  }, [muat]);

  async function tandaiDibaca(id: number) {
    const j = await fetchJson(`/api/notifications/${id}`, { method: 'PATCH' });
    if (!j.ok) { toast.error(j.message ?? 'Gagal menandai notifikasi.'); return; }
    setDaftar((d) => d.filter((n) => n.id !== id));
  }

  return (
    <div className="lk-lonceng">
      <button type="button" className="lk-tombol" aria-label="Notifikasi keamanan" onClick={() => setBuka((b) => !b)}>
        <Bell size={16} />
        {daftar.length > 0 && <span className="lk-lencana">{daftar.length > 99 ? '99+' : daftar.length}</span>}
      </button>
      {buka && (
        <div className="lk-panel">
          <div className="lk-kepala">
            <span>NOTIFIKASI KEAMANAN</span>
            <button type="button" className="lk-tutup" aria-label="Tutup" onClick={() => setBuka(false)}><X size={13} /></button>
          </div>
          {daftar.length === 0
            ? <div className="lk-kosong">Tidak ada peringatan keamanan yang belum dibaca.</div>
            : daftar.map((n) => (
              <div key={n.id} className="lk-item">
                <div className="lk-pesan" dangerouslySetInnerHTML={{ __html: n.pesan }} />
                <div className="lk-meta">
                  <span>{new Date(n.created_at).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                  <button type="button" onClick={() => void tandaiDibaca(n.id)}>Tandai dibaca</button>
                </div>
              </div>
            ))}
          <a className="lk-tautan" href="/admin"><ExternalLink size={12} /> Buka Admin Panel</a>
        </div>
      )}
      <style jsx>{`
        .lk-lonceng{position:fixed;bottom:18px;right:16px;z-index:150;}
        .lk-tombol{position:relative;width:36px;height:36px;border-radius:10px;border:1px solid #0C447C;background:#042C53;color:#E6F1FB;display:flex;align-items:center;justify-content:center;cursor:pointer;}
        .lk-tombol:hover{color:#EF9F27;}
        .lk-lencana{position:absolute;top:-5px;right:-5px;min-width:17px;height:17px;border-radius:9px;background:#E24B4A;color:#FFFFFF;font-size:9px;font-weight:800;display:flex;align-items:center;justify-content:center;padding:0 4px;}
        .lk-panel{position:absolute;bottom:44px;right:0;width:330px;max-width:calc(100vw - 24px);background:#042C53;border:1px solid #0C447C;border-radius:14px;overflow:hidden;box-shadow:0 16px 48px rgba(0,0,0,.45);}
        .lk-kepala{display:flex;align-items:center;justify-content:space-between;padding:10px 12px;border-bottom:1px solid #0C447C;font-size:10px;font-weight:700;letter-spacing:1.5px;color:#85B7EB;}
        .lk-tutup{background:none;border:none;color:#85B7EB;cursor:pointer;display:flex;padding:2px;}
        .lk-item{padding:10px 12px;border-bottom:1px solid #0C447C;}
        .lk-pesan{font-size:11px;color:#E6F1FB;line-height:1.45;overflow-wrap:anywhere;}
        .lk-meta{display:flex;align-items:center;justify-content:space-between;margin-top:5px;font-size:10px;color:#85B7EB;}
        .lk-meta button{background:none;border:none;color:#EF9F27;cursor:pointer;font-size:10px;padding:0;}
        .lk-kosong{padding:14px 12px;font-size:11px;color:#85B7EB;}
        .lk-tautan{display:flex;align-items:center;gap:6px;padding:10px 12px;font-size:11px;font-weight:700;color:#EF9F27;text-decoration:none;}
        :global(html[data-theme="light"]) .lk-tombol{background:#FAFAFA;border-color:#D3D1C7;color:#042C53;}
        :global(html[data-theme="light"]) .lk-panel{background:#FAFAFA;border-color:#D3D1C7;}
        :global(html[data-theme="light"]) .lk-kepala,
        :global(html[data-theme="light"]) .lk-item{border-color:#D3D1C7;color:#042C53;}
        :global(html[data-theme="light"]) .lk-pesan{color:#042C53;}
      `}</style>
    </div>
  );
}
