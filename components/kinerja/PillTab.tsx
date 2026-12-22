'use client';
// Tab E-Anggaran — gaya kelompok pill: satu baris berkotak, tab aktif bergradasi, nonaktif teks saja.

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

interface GroupProps {
  isLight?: boolean;
  ariaLabel?: string;
  children: ReactNode;
  style?: CSSProperties;
}

export function PillTabGroup({ isLight = false, ariaLabel, children, style }: GroupProps) {
  const t = uiTheme(isLight);
  return (
    <div role="group" aria-label={ariaLabel}
      style={{
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px',
        padding: '4px', borderRadius: '12px',
        background: t.card,
        border: `1px solid ${isLight ? 'rgba(139,92,246,.18)' : '#0C447C'}`,
        boxShadow: t.shadow,
        ...style,
      }}>
      {children}
    </div>
  );
}

export default function PillTab({ active, isLight = false, onClick, children, style, tooltip }: Props) {
  const aktifBg = isLight ? 'linear-gradient(135deg,#8B5CF6,#EC4899)' : 'linear-gradient(135deg,#1855bb,#0C447C)';
  return (
    <button type="button" aria-pressed={active} onClick={onClick} data-tooltip={tooltip}
      style={{
        padding: '8px 16px',
        borderRadius: '8px',
        border: '1px solid transparent',
        fontSize: '12px', fontWeight: 700, cursor: 'pointer', letterSpacing: '.05em',
        background: active ? aktifBg : 'transparent',
        color: active ? '#FFFFFF' : (isLight ? '#5B21B6' : '#B5D4F4'),
        transition: 'all .18s',
        boxShadow: active && isLight ? '0 3px 10px rgba(139,92,246,.35)' : undefined,
        ...style,
      }}>
      {children}
    </button>
  );
}
