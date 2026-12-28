// app/api/kinerja/_guard.ts — sakelar maintenance modul E-Anggaran (Kinerja).
//
// T1: sebelum ini, mematikan modul dari Admin Panel hanya membuat kartunya abu di
// /menu. Mengetik /kinerja langsung — atau tab yang memang sudah terbuka — tetap
// bisa baca DAN tulis lewat 15 route di folder ini. Menyembunyikan menu bukan
// keamanan; pelajaran V3-1 yang sudah dipetik BLUD tapi tidak pernah menular ke sini.
//
// Kinerja sengaja TIDAK dipindah ke `buatGuardModul` seperti empat modul lain.
// Alasannya bukan kemalasan: 15 route di sini punya pagar peran yang lebih ketat di
// atas pagar modul (`SUPER_ADMIN` di /reset, `DELETE_ONLY_ROLES` di /master/[id]),
// dan migrasi mekanis 15 berkas adalah tempat paling mudah untuk tanpa sengaja
// melonggarkan salah satunya. Menambah satu baris ke tiap route tidak menyentuh
// logika peran yang sudah ada sama sekali. Penyeragaman ke pabrik guard boleh
// menyusul sebagai pekerjaan tersendiri, dengan pemeriksaan per-route.

import { modulMati } from '@/lib/security/guard';
import { NextResponse } from 'next/server';
import { petaIzinKinerja } from '@/lib/kinerja/izin-server';
import { bolehEdit, LABEL_MENU_KINERJA, type MenuKinerja } from '@/lib/kinerja/peran';
import { APP_KINERJA, getPetaPenimpa } from '@/lib/data/menu-access';
import { keyMenuKinerja } from '@/lib/registry/menu-apps';
import { SumberTidakAdaError, SumberNonaktifError, sumberAda, sumberUtama } from '@/lib/data/kinerja-sumber';

export const FLAG_KINERJA = 'app_status_new_econtrolling';

/** Galat sumber dari lapis data → 400 dengan kode; galat lain → null (dilempar lagi). */
export function jawabGalatSumber(err: unknown): NextResponse | null {
  if (err instanceof SumberTidakAdaError) {
    return NextResponse.json({ ok: false, code: 'SUMBER_TIDAK_ADA', message: err.message }, { status: 400 });
  }
    if (err instanceof SumberNonaktifError) {
    return NextResponse.json({ ok: false, code: 'SUMBER_NONAKTIF', message: err.message }, { status: 400 });
  }
  return null;
}

/**
 * Sumber untuk endpoint baca: tanpa kode pakai sumber aktif pertama; kode asing → 400.
 * Sumber nonaktif tetap boleh dibaca eksplisit. Hasil `NextResponse` = tolak, kembalikan langsung.
 */
export async function sumberUntukBaca(sumber?: string): Promise<string | NextResponse> {
  try {
    const kode = sumber ?? await sumberUtama();
    await sumberAda(kode);
    return kode;
  } catch (err) {
    const jawab = jawabGalatSumber(err);
    if (jawab) return jawab;
    throw err;
  }
}

/**
 * Dipanggil di TIAP route, sesudah `getSession()` dan sebelum apa pun yang
 * menyentuh data:
 *
 *   const mati = await kinerjaMati(session.role);
 *   if (mati) return mati;
 *
 * `role` dioper supaya PERAN_TEMBUS_SAKELAR (SUPER_ADMIN) tetap bisa masuk saat
 * maintenance — sama seperti di layar. Lupa mengopernya tidak menimbulkan error,
 * cuma membuat SUPER_ADMIN ikut tertolak 503.
 *
 * Balasannya 503, bukan 403: "modul sedang dimatikan admin" akan hilang sendiri,
 * "Anda tidak berhak" perlu minta akses. Dua hal berbeda, dua kode berbeda.
 */
export function kinerjaMati(role?: string) {
  return modulMati([FLAG_KINERJA], { role });
}

// ─── Izin per menu (Pusat Kendali W3, §13.2) ─────────────────────────────────
// Lapis KEDUA, sesudah `kinerjaMati` + `hasAppAccess`: di dalam modul, menu ini boleh diubah?
// Dipanggil di SETIAP handler tulis sebelum membaca isian — tombol mati di layar hanya cerminnya (L82).
// Uji pemindai `test-pusat-kendali-tahap4` gagal bila ada handler tulis di folder ini yang tidak memanggilnya.


type Sesi = { userId: number; role: string };

/** `null` = boleh. Beberapa menu = cukup salah satu EDIT. 403 menyebut menunya — "Akses ditolak" polos membuat orang mengira akunnya rusak. */
export async function tolakKecualiEdit(s: Sesi, ...menus: MenuKinerja[]): Promise<NextResponse | null> {
  const penimpa = await getPetaPenimpa(s.userId, s.role, APP_KINERJA);
  if (menus.some((m) => bolehEdit(s.role, m, penimpa.get(keyMenuKinerja(m)) ?? null))) return null;
  const nama = menus.map((m) => LABEL_MENU_KINERJA[m]).join(' atau ');
  return NextResponse.json({
    ok: false, code: 'MENU_BACA_SAJA',
    message: `Izin Anda di menu ${nama} hanya melihat, jadi perubahan tidak disimpan. Hubungi Admin kalau memang perlu mengubahnya.`,
  }, { status: 403 });
}

/** Endpoint BACA milik satu layar saja: menu itu harus terbuka (bukan TIDAK). */
export async function tolakKecualiLihat(s: Sesi, ...menus: MenuKinerja[]): Promise<NextResponse | null> {
  const peta = await petaIzinKinerja(s.userId, s.role);
  if (menus.some((m) => peta[m] !== 'TIDAK')) return null;
  return NextResponse.json({
    ok: false, code: 'MENU_TERTUTUP',
    message: `Menu ${menus.map((m) => LABEL_MENU_KINERJA[m]).join(' atau ')} tidak dibuka untuk akun Anda.`,
  }, { status: 403 });
}
