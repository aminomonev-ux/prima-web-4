'use client';

// Widget Cloudflare Turnstile (mode explicit). Token dikirim ke induk lewat onToken;
// induk memanggil handle reset() sesudah percobaan gagal. Tanpa site key, widget
// tidak dirender (server tetap menolak token kosong kecuali TURNSTILE_FAILOPEN).

import Script from 'next/script';
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';

export interface TurnstileHandle {
  reset: () => void;
}

interface TurnstileApi {
  render: (
    el: HTMLElement,
    opts: {
      sitekey: string;
      theme?: 'light' | 'dark' | 'auto';
      language?: string;
      callback: (token: string) => void;
      'expired-callback'?: () => void;
      'error-callback'?: () => void;
    },
  ) => string;
  reset: (id?: string) => void;
  remove: (id: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '';
export const turnstileAktif = SITE_KEY.length > 0;

interface Props {
  onToken: (token: string) => void;
  ref?: Ref<TurnstileHandle>;
}

export function TurnstileWidget({ onToken, ref }: Props) {
  const wadah = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const onTokenRef = useRef(onToken);
  const [siap, setSiap] = useState(false);

  useEffect(() => {
    onTokenRef.current = onToken;
  }, [onToken]);

  useEffect(() => {
    if (!SITE_KEY || !siap || !wadah.current || !window.turnstile || widgetId.current) return;
    widgetId.current = window.turnstile.render(wadah.current, {
      sitekey: SITE_KEY,
      theme: 'dark',
      language: 'id',
      callback: (token) => onTokenRef.current(token),
      'expired-callback': () => onTokenRef.current(''),
      'error-callback': () => onTokenRef.current(''),
    });
    return () => {
      const id = widgetId.current;
      widgetId.current = null;
      if (id && window.turnstile) {
        try {
          window.turnstile.remove(id);
        } catch {
          /* widget sudah dilepas halaman */
        }
      }
    };
  }, [siap]);

  useImperativeHandle(ref, () => ({
    reset() {
      if (widgetId.current && window.turnstile) window.turnstile.reset(widgetId.current);
      onTokenRef.current('');
    },
  }), []);

  if (!SITE_KEY) return null;

  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onLoad={() => setSiap(true)}
        onReady={() => setSiap(true)}
      />
      <div ref={wadah} style={{ marginBottom: 12, minHeight: 65 }} />
    </>
  );
}
