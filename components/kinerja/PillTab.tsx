'use client';
// Pill tab E-Anggaran — satu gaya untuk semua tab menu (sumber, tipe master, bulan, tampilan).

import type { CSSProperties, ReactNode } from 'react';
import { uiTheme } from '@/lib/theme';

interface Props {
  active: boolean;
  isLight?: boolean;
  onClick: () => void;
  children: ReactNode;
  style?: CSSProperties;
  tooltip?: string;
}

export default function PillTab({ active, isLight = false, onClick, children, style, tooltip }: Props) {
  const t = uiTheme(isLight);
  const aktifBg = isLight ? 'linear-gradient(135deg,#8B5CF6,#EC4899)' : 'linear-gradient(135deg,#1855bb,#0C447C)';
  return (
    <button type="button" aria-pressed={active} onClick={onClick} data-tooltip={tooltip}
      style={{
        padding: '6px 20px',
        borderRadius: '50px',
        border: `1.5px solid ${active
          ? (isLight ? '#8B5CF6' : '#0C447C')
          : (isLight ? 'rgba(139,92,246,.25)' : 'rgba(12,68,124,.5)')}`,
        fontSize: '12px', fontWeight: 700, cursor: 'pointer', letterSpacing: '.05em',
        background: active ? aktifBg : t.card,
        color: active ? '#FFFFFF' : (isLight ? '#5B21B6' : '#B5D4F4'),
        transition: 'all .18s',
        boxShadow: active && isLight ? '0 3px 10px rgba(139,92,246,.35)' : undefined,
        ...style,
      }}>
      {children}
    </button>
  );
}
