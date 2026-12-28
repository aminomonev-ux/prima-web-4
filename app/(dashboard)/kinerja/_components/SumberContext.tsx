'use client';
// Konteks daftar sumber E-Anggaran — dimuat sekali oleh kinerja-client dari server.

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { temaSumber, type Sumber, type TemaSumber } from '@/lib/kinerja/sumber';

interface NilaiSumberKinerja {
  aktif: Sumber[];
  tema: (kode: string) => TemaSumber;
}

const SumberKinerjaContext = createContext<NilaiSumberKinerja>({
  aktif: [],
  tema: (k: string) => temaSumber(k, []),
});

export function KinerjaSumberProvider({ daftar, children }: { daftar: Sumber[]; children: ReactNode }) {
  const nilai = useMemo<NilaiSumberKinerja>(() => ({
    aktif: daftar.filter(s => s.aktif),
    tema: (k: string) => temaSumber(k, daftar),
  }), [daftar]);
  return <SumberKinerjaContext.Provider value={nilai}>{children}</SumberKinerjaContext.Provider>;
}

export function useSumberKinerja(): NilaiSumberKinerja {
  return useContext(SumberKinerjaContext);
}
