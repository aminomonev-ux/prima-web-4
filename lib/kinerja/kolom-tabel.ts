// Preferensi tampil/sembunyi kolom tabel Kinerja — kunci & pembacaan berbasis akun.

export interface KolomTabel {
  id: string
  label: string
  /** Wajib tampil: tidak bisa disembunyikan. */
  wajib?: boolean
}

export function kunciKolomTabel(tabel: string, userId: number): string {
  return `kinerja:kolom:${tabel}:${userId}`
}

export function bacaKolomTersembunyi(raw: string | null | undefined, kolom: readonly KolomTabel[]): string[] {
  if (!raw) return []
  try {
    const data: unknown = JSON.parse(raw)
    if (!Array.isArray(data)) return []
    const boleh = new Set(kolom.filter(k => !k.wajib).map(k => k.id))
    const hasil: string[] = []
    for (const x of data) {
      if (typeof x === 'string' && boleh.has(x) && !hasil.includes(x)) hasil.push(x)
    }
    return hasil
  } catch {
    return []
  }
}
