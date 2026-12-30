// ═══ PRIMA — LKJIP — Zod sentral + role + rate-limit ══════════════
// Konsep: docs/session/lkjip/CONCEPT.md
import { z } from 'zod';
import { NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/security/ratelimit';
import { MAX_DEPTH } from './numbering';
import { FONT_CHOICES, HURUF_DOKUMEN_BAWAAN, RATA_HEADER, POSISI_NOMOR, hurufDariGaya } from './style-constants';
import { bolehMasukModul, peranBawaanModul } from '@/lib/registry/apps';
import { POLA_ID_ANGKA, BATAS_ANGKA, resepTerpakai } from './angka';
import { BATAS_BARIS_TANGAN, BATAS_MASUKAN_TAUTAN, potongRingkas } from './tautan';
import { labelAngkaBawaan, posisiLegendaBawaan } from './grafik';
import { BATAS_MARGIN_CM, MARGIN_BAWAAN_CM, PILIHAN_KERTAS, atributInden, atributSpasi, bacaInden, bacaSpasi } from './halaman';
import { POLA_LANJUT, POLA_MULAI, gayaDariTagDaftar, susunanDariTag, tagDaftar } from './gaya-daftar';
import { BATAS_PT, POLA_STABILO, stabiloSah } from './format-teks';
import { BATAS_ALASAN_HAPUS_FINAL } from './hapus-dokumen';
import { LEBAR_MAKS_MUTLAK_EMU, TINGGI_MAKS_MUTLAK_EMU, potonganSah } from './ukuran-gambar';
import { BATAS_SUB_GAMBAR, BATAS_TAMBAHAN_GAMBAR, RATA_GAMBAR } from './atur-gambar';

// K6: akses dasar SUPER_ADMIN + ADMIN. Role lain (mis. BIDANG_RENBANG) via
// users.app_access include 'lkjip' (diatur Admin Panel → User Management). Pola BBA/Rencana Aksi.
export const LKJIP_APP_KEY = 'lkjip';
export const LKJIP_ALLOWED_ROLES = peranBawaanModul(LKJIP_APP_KEY);

// Fase B (Tahap 2): daftar peran + aturan pintunya PINDAH ke `lib/registry/apps.ts`.
// Fungsi ini dipertahankan sebagai pembungkus tipis supaya 1 pemanggilnya tidak
// perlu disentuh — yang hilang cuma salinan aturannya, bukan bentuk pemanggilannya.
export function isLkjipRole(role: string, appAccess: string[] | null | undefined): boolean {
  return bolehMasukModul('lkjip', role, appAccess);
}

/** Rate-limit per user+action (pola bbaRateLimit). Return 429 NextResponse atau null. */
export async function lkjipRateLimit(userId: number, action: string, maxPerMinute: number): Promise<NextResponse | null> {
  const rl = await checkRateLimit(`lkjip-${action}:${userId}`, maxPerMinute, 60);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, msg: `Terlalu cepat. Coba lagi dalam ${rl.resetIn} detik.` },
      { status: 429, headers: { 'Retry-After': String(rl.resetIn) } },
    );
  }
  return null;
}

const TahunSchema = z.coerce.number().int().min(2015, 'Tahun 2015-2100').max(2100, 'Tahun 2015-2100');

// ── Style config (Item 3: formatting Word, default dokumen) ──────
// FONT_CHOICES dipindah ke ./style-constants (client-safe, dipakai editor-client).
export const StyleConfigSchema = z.object({
  fontFamily:   z.enum(FONT_CHOICES).default(HURUF_DOKUMEN_BAWAAN),
  fontSizePt:   z.coerce.number().min(9).max(16).default(12),
  lineSpacing:  z.coerce.number().refine(v => [1, 1.15, 1.5, 2].includes(v), 'Spasi 1/1.15/1.5/2').default(1.5),
  align:        z.enum(['both', 'left']).default('both'),
  spaceAfterPt: z.coerce.number().min(0).max(24).default(6),
  firstLineIndentCm: z.coerce.number().min(0).max(3).default(1.27),   // indent baris pertama paragraf isi (0 = tanpa)
  pageNumber:   z.boolean().default(true),   // nomor halaman di footer
  footerText:   z.string().max(120).default(''),   // tampil walau nomor halaman mati (konsep pratinjau-dan-word D5)
  // Header & tata footer (konsep pratinjau-dan-word §2). Bawaan = keluaran Word lama persis.
  headerText:   z.string().max(120).default(''),   // kosong = tanpa header
  headerRata:   z.enum(RATA_HEADER).default('tengah'),
  headerGaris:  z.boolean().default(false),   // garis tipis di bawah header
  footerGaris:  z.boolean().default(false),   // garis tipis di atas footer
  nomorPosisi:  z.enum(POSISI_NOMOR).default('otomatis'),   // otomatis = teks kiri + nomor kanan, tanpa teks nomor di tengah
  romanFront:   z.boolean().default(true),    // cover bebas-nomor, daftar romawi (i,ii), isi arab (1,2)
  tableHeaderFill: z.string().regex(/^[0-9a-fA-F]{6}$/).default('EDEDED'),   // warna latar header tabel (hex tanpa #)
  nomorPerBab:  z.boolean().default(false),   // "Tabel 3.1" (nomor mulai lagi tiap BAB) — konsep tabel-excel §12.5
  // Kertas & margin per dokumen (konsep kertas-margin-arsip-pdf A). Bawaan = A4 + margin lama, keluaran Word lama persis.
  kertas:       z.enum(PILIHAN_KERTAS).default('A4'),
  marginCm:     z.object({ atas: z.coerce.number().min(BATAS_MARGIN_CM.min, `Margin paling kecil ${BATAS_MARGIN_CM.min} cm`).max(BATAS_MARGIN_CM.max, `Margin paling besar ${BATAS_MARGIN_CM.max} cm`).transform(v => Math.round(v * 100) / 100), kanan: z.coerce.number().min(BATAS_MARGIN_CM.min, `Margin paling kecil ${BATAS_MARGIN_CM.min} cm`).max(BATAS_MARGIN_CM.max, `Margin paling besar ${BATAS_MARGIN_CM.max} cm`).transform(v => Math.round(v * 100) / 100), bawah: z.coerce.number().min(BATAS_MARGIN_CM.min, `Margin paling kecil ${BATAS_MARGIN_CM.min} cm`).max(BATAS_MARGIN_CM.max, `Margin paling besar ${BATAS_MARGIN_CM.max} cm`).transform(v => Math.round(v * 100) / 100), kiri: z.coerce.number().min(BATAS_MARGIN_CM.min, `Margin paling kecil ${BATAS_MARGIN_CM.min} cm`).max(BATAS_MARGIN_CM.max, `Margin paling besar ${BATAS_MARGIN_CM.max} cm`).transform(v => Math.round(v * 100) / 100) }).default(MARGIN_BAWAAN_CM),
  // Kata Pengantar (front-matter, setelah cover sebelum Daftar Isi) + blok tanda tangan
  kataPengantarHtml: z.string().max(20000).default(''),
  ttdTempatTanggal:  z.string().max(120).default(''),
  ttdJabatan:        z.string().max(300).default(''),   // boleh multi-baris (\n)
  ttdNama:           z.string().max(120).default(''),
  ttdPangkat:        z.string().max(120).default(''),
  ttdNip:            z.string().max(60).default(''),
}).transform(c => ({ ...c, kataPengantarHtml: sanitizeNarasiHtml(c.kataPengantarHtml) }));
export type StyleConfig = z.infer<typeof StyleConfigSchema>;
export const DEFAULT_STYLE: StyleConfig = { fontFamily: 'Arial', fontSizePt: 12, lineSpacing: 1.5, align: 'both', spaceAfterPt: 6, firstLineIndentCm: 1.27, pageNumber: true, footerText: '', headerText: '', headerRata: 'tengah', headerGaris: false, footerGaris: false, nomorPosisi: 'otomatis', romanFront: true, tableHeaderFill: 'EDEDED', nomorPerBab: false, kertas: 'A4', marginCm: MARGIN_BAWAAN_CM, kataPengantarHtml: '', ttdTempatTanggal: '', ttdJabatan: '', ttdNama: '', ttdPangkat: '', ttdNip: '' };

// Sanitizer narasi (server-safe, no DOM) — whitelist tag, buang semua atribut.
// Defense-in-depth: Tiptap re-parse saat load + docgen parse ke OOXML (bukan innerHTML).
const POLA_TAB_NARASI = /(?<![-a-zA-Z])data-tab\s*=/;
const POLA_PEMISAH = /(?<![-a-zA-Z])data-halaman\s*=/;
const NARASI_ALLOWED_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'span', 'br', 'hr', 'strong', 'b', 'em', 'i', 'u', 's', 'sup', 'sub', 'mark', 'ul', 'ol', 'li']);
export function sanitizeNarasiHtml(html: string): string {
  if (!html) return '';
  let s = String(html).replace(/<(script|style)[\s\S]*?<\/\1>/gi, '');
  s = s.replace(/<\/?([a-zA-Z0-9]+)\b([^>]*)>/g, (m, tag, attrs) => {
    const t = String(tag).toLowerCase();
    if (!NARASI_ALLOWED_TAGS.has(t)) return '';
    if (t === 'br') return '<br>';
    if (t === 'hr') return POLA_PEMISAH.test(String(attrs || '')) ? '<hr data-halaman="1">' : '';
    if (m.startsWith('</')) return `</${t}>`;
    // Hanya izinkan text-align (4 nilai enum) + indent & spasi paragraf (angka) pada <p>/<hN>/<li>. Output
    // dibentuk dari literal enum & angka, bukan echo atribut user → tak ada vektor XSS. Atribut lain dibuang.
    if (t === 'p' || t === 'h1' || t === 'h2' || t === 'h3') {
      const al = /text-align\s*:\s*(left|center|right|justify)/i.exec(String(attrs || ''));
      const gaya = al ? ` style="text-align:${al[1].toLowerCase()}"` : '';
      return `<${t}${gaya}${atributInden(bacaInden(String(attrs || '')))}${atributSpasi(bacaSpasi(String(attrs || '')))}>`;
    }
    if (t === 'li') return `<li${atributInden(bacaInden(String(attrs || '')))}${atributSpasi(bacaSpasi(String(attrs || '')))}>`;
    // <span>: hanya color (hex/rgb) + font-size (pt 4-72, px 6-72 untuk isi lama) + font-family (daftar). Output dibentuk dari nilai
    // tervalidasi (hex/digit), bukan echo atribut user → tak ada vektor XSS.
    // <ol>/<ul>: format hanya dari daftar tertutup `gaya-daftar.ts`; tag dibentuk ulang dari tabelnya, bukan echo atribut.
    // `start`: daftar yang terpotong paragraf/tabel melanjutkan nomornya (impor Word) — angka saja.
    if (t === 'ol' || t === 'ul') {
      const tag = String(m);
      return tagDaftar(gayaDariTagDaftar(tag), { start: Number(POLA_MULAI.exec(tag)?.[1] ?? 0), lanjut: POLA_LANJUT.test(tag), susunan: susunanDariTag(tag) });
    }
    if (t === 'mark') {
      const k = POLA_STABILO.exec(String(attrs || ''))?.[1];
      return `<mark data-stabilo="${stabiloSah(k) ? k : 'kuning'}">`;
    }
    if (t === 'span') {
      // Angka tertaut (konsep §19.1): id dibentuk ulang dari pola sempit, gaya lain tidak ikut.
      const angka = /(?<![-a-zA-Z])data-angka\s*=\s*["']([a-z0-9]{1,12})["']/.exec(String(attrs || ''));
      if (angka) return `<span data-angka="${angka[1]}">`;
      // Rujukan silang ke Tabel/Gambar/Grafik (konsep tabel-excel §12.5): id blok, angka saja.
      const rujuk = /(?<![-a-zA-Z])data-rujuk\s*=\s*["'](\d{1,12})["']/.exec(String(attrs || ''));
      if (rujuk) return `<span data-rujuk="${rujuk[1]}">`;
      if (POLA_TAB_NARASI.test(String(attrs || ''))) return '<span data-tab="1">';
      const out: string[] = [];
      const col = /(?<![-a-zA-Z])color\s*:\s*(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\))/i.exec(String(attrs || ''));
      if (col) out.push(`color:${col[1].toLowerCase().replace(/\s+/g, '')}`);
      const fpt = /font-size\s*:\s*(\d{1,2}(?:\.\d)?)pt/i.exec(String(attrs || ''));
      const fsz = /font-size\s*:\s*(\d{1,3})px/i.exec(String(attrs || ''));
      if (fpt) out.push(`font-size:${Math.min(BATAS_PT.max, Math.max(BATAS_PT.min, parseFloat(fpt[1])))}pt`);
      else if (fsz) out.push(`font-size:${Math.min(72, Math.max(6, parseInt(fsz[1], 10)))}px`);
      // Huruf: nama dari FONT_CHOICES, bukan salinan masukan (konsep pratinjau-dan-word §3.2).
      const huruf = hurufDariGaya(String(attrs || ''));
      if (huruf) out.push(`font-family:${huruf}`);
      return out.length ? `<span style="${out.join(';')}">` : '<span>';
    }
    return `<${t}>`;
  });
  return s.slice(0, 50000);
}

// ── Dokumen ──────────────────────────────────────────────────────
export const DokumenQuerySchema = z.object({
  tahun:  TahunSchema.optional(),
  status: z.enum(['DRAFT', 'FINAL']).optional(),
  q:      z.string().max(120).optional(),
  page:   z.coerce.number().int().min(1).default(1),
  limit:  z.coerce.number().int().min(1).max(200).default(50),
});

export const DokumenCreateSchema = z.object({
  tahun: TahunSchema,
  judul: z.string().trim().min(1).max(255).optional(),
  template: z.enum(['standar', 'kosong']).default('standar'), // standar = seed BAB I-V; kosong = susun sendiri
});

export const DokumenHeaderSchema = z.object({
  id:               z.number().int().positive(),
  expected_version: z.number().int().min(0),
  judul:            z.string().trim().min(1).max(255).optional(),
  style_config:     StyleConfigSchema.optional(),
});

export const DokumenFinalizeSchema = z.object({
  id:               z.coerce.number().int().positive(),
  expected_version: z.coerce.number().int().min(0),
});

// Bentuknya saja. Syarat dokumen FINAL (alasan, arsip) dinilai `hapusDokumen` di bawah kunci baris, sebab baru
// di sana statusnya pasti.
export const DokumenDeleteSchema = z.object({
  id: z.coerce.number().int().positive(),
  alasan: z.string().trim().max(BATAS_ALASAN_HAPUS_FINAL, `Alasan paling panjang ${BATAS_ALASAN_HAPUS_FINAL} huruf.`).optional(),
  arsip_diunduh: z.boolean().optional(),
});

// ── Section ──────────────────────────────────────────────────────
export const SectionCreateSchema = z.object({
  dokumen_id: z.number().int().positive(),
  parent_id:  z.number().int().positive().nullable().default(null),
  judul:      z.string().trim().min(1, 'Judul wajib').max(255),
});

export const SectionRenameSchema = z.object({
  id:    z.number().int().positive(),
  judul: z.string().trim().min(1, 'Judul wajib').max(255),
});

// Pindah / indent / outdent / reorder dalam 1 operasi: tentukan parent baru + index posisi.
export const SectionMoveSchema = z.object({
  id:            z.number().int().positive(),
  new_parent_id: z.number().int().positive().nullable().default(null),
  new_index:     z.number().int().min(0), // posisi 0-based di antara saudara baru
});

export const SectionDeleteSchema = z.object({ id: z.coerce.number().int().positive() });

// ── Block payloads ───────────────────────────────────────────────
export const AlignSchema = z.enum(['left', 'center', 'right', 'justify']);
const VAlignSchema = z.enum(['top', 'middle', 'bottom']);
// Sel tabel: string (legacy) ATAU objek (merge/format). Selalu dinormalisasi ke objek.
// Pabrik karena batas colspan = batas kolom pemakainya: LKJIP 12, IKI CUSTOM 24 (docs/konsep/iki/CONCEPT-iki-custom.md §9.1).
export const buatCellSchema = (batasKolom: number) => z.union([
  z.string().max(2000),
  z.object({
    v:  z.string().max(2000).default(''),
    cs: z.coerce.number().int().min(1).max(batasKolom).optional(),
    rs: z.coerce.number().int().min(1).max(500).optional(),
    h:  z.boolean().optional(),
    al: AlignSchema.optional(),
    va: VAlignSchema.optional(),
    b:  z.boolean().optional(),
    fs: z.coerce.number().int().min(6).max(72).optional(),
    bd: z.object({
      t: z.coerce.number().int().min(0).max(48).optional(),
      r: z.coerce.number().int().min(0).max(48).optional(),
      b: z.coerce.number().int().min(0).max(48).optional(),
      l: z.coerce.number().int().min(0).max(48).optional(),
    }).optional(),
    nf:  z.enum(['num', 'rp', 'pct']).optional(),
    dec: z.coerce.number().int().min(0).max(6).optional(),
    bg:  z.string().regex(/^[0-9a-fA-F]{6}$/).optional(),
    rot: z.boolean().optional(),
    // Tahap B (konsep tabel-excel §5.8) — WAJIB terdaftar: Zod membuang kunci yang tak dikenalnya.
    i:   z.boolean().optional(),
    u:   z.boolean().optional(),
    fc:  z.string().regex(/^[0-9a-fA-F]{6}$/).optional(),
    // Tinggi minimal baris (px) — batasnya = TINGGI_BARIS_MIN/MAKS di tabel.ts.
    th:  z.coerce.number().int().min(16).max(600).optional(),
    // Tautan baris Renaksi IKI CUSTOM (data, bukan format).
    rid: z.coerce.number().int().positive().optional(),
  }),
]).transform(c => (typeof c === 'string' ? { v: c } : c));
const CellSchema = buatCellSchema(12);

const SUMBER_TAUTAN = ['kinerja-rekap', 'kinerja-kelompok', 'renaksi-cetak', 'kinerja-laporan', 'blud-realisasi', 'pk', 'kinerja-detail', 'renaksi-rab', 'iki', 'iki-rekap'] as const;
const SetelanTautanSchema = z.record(z.string(), z.unknown()).refine(s => JSON.stringify(s).length <= BATAS_MASUKAN_TAUTAN, 'Setelan tautan terlalu besar');
const FormatKolomSchema = z.enum(['teks', 'angka', 'rp', 'persen']);

// Ringkasan sumber bisa panjang (daftar fokus/sumber dana) — dipotong ke batas kolom, bukan ditolak.
const TeksRingkasSchema = z.string().max(BATAS_MASUKAN_TAUTAN).transform(potongRingkas);

// Resep angka sebaris — WAJIB terdaftar (alasan sama dgn TautanSchema di bawah).
const ResepAngkaSchema = z.object({
  sumber:      z.enum(SUMBER_TAUTAN),
  setelan:     SetelanTautanSchema,
  kunciBaris:  z.string().min(1).max(2000),
  kolom:       z.string().min(1).max(64),
  format:      FormatKolomSchema,
  desimal:     z.coerce.number().int().min(0).max(6).optional(),
  labelBaris:  z.string().max(500),
  labelKolom:  z.string().max(255),
  ringkas:     TeksRingkasSchema,
  ditarikPada: z.string().max(32),
});

export const NarasiPayloadSchema = z.object({
  html: z.string().max(50000).default(''),
  continueList: z.boolean().optional().default(false), // lanjutkan penomoran list dari blok sebelumnya
  angka: z.record(z.string().regex(POLA_ID_ANGKA), ResepAngkaSchema).default({})
    .refine(a => Object.keys(a).length <= BATAS_ANGKA, `Maksimal ${BATAS_ANGKA} angka tertaut per blok`),
}).transform(p => {
  const html = sanitizeNarasiHtml(p.html);
  // Resep yang span-nya sudah dihapus dari naskah dibuang — tidak menumpuk.
  return { html, continueList: p.continueList === true, angka: resepTerpakai(html, p.angka) };
});

// Tabel tertaut ke modul (docs/konsep/lkjip/CONCEPT-lkjip-tabel-tertaut.md). WAJIB terdaftar di sini: Zod
// membuang kunci yang tidak dikenalnya, jadi tanpa ini resepnya hilang diam-diam saat Simpan —
// tabelnya tampak benar, tombol Perbarui lenyap begitu halaman dimuat ulang.
const KunciBarisSchema = z.string().min(1).max(2000);
const IsiKolomSchema = z.discriminatedUnion('jenis', [
  // `kunciLain` = kolom gabungan (Program/Kegiatan): nilai pertama yang terisi yang dipakai.
  z.object({ jenis: z.literal('sumber'), kunci: z.string().min(1).max(64), kunciLain: z.array(z.string().min(1).max(64)).max(3).optional() }),
  // Kolom dari sumber kedua (modul lain) — dicocokkan per baris lewat `sumberKedua.cocok`.
  z.object({ jenis: z.literal('sumber2'), kunci: z.string().min(1).max(64) }),
  z.object({ jenis: z.literal('nomor') }),
  z.object({ jenis: z.literal('nomorTingkat') }),
  z.object({ jenis: z.literal('rumus'), ekspresi: z.string().trim().min(1).max(200) }),
  // Isian tangan per kunci baris — termasuk baris yang sedang disembunyikan.
  z.object({
    jenis: z.literal('tangan'),
    nilai: z.record(KunciBarisSchema, z.string().max(2000)).default({})
      .refine(n => Object.keys(n).length <= 2000, 'Isian tangan terlalu banyak'),
  }),
]);
export const KolomTautSchema = z.object({
  isi:        IsiKolomSchema,
  format:     FormatKolomSchema.optional(),
  desimal:    z.coerce.number().int().min(0).max(6).optional(),
  gabungSama: z.boolean().optional(),
  bertingkat: z.boolean().optional(),
});
export const TautanSchema = z.object({
  sumber:      z.enum(SUMBER_TAUTAN),
  setelan:     SetelanTautanSchema,
  kolom:       z.array(KolomTautSchema).min(1).max(12),
  kunciBaris:  z.array(KunciBarisSchema).max(500),
  sembunyi:    z.array(KunciBarisSchema).max(2000).default([]),
  tebalInduk:  z.boolean().default(true),
  tampilkanAngkaTujuan: z.boolean().optional(),
  // Sumber kedua WAJIB terdaftar di sini — kunci yang tidak dikenal Zod dibuang, dan kolom sumber kedua
  // akan berubah jadi "—" diam-diam sesudah halaman dimuat ulang.
  sumberKedua: z.object({
    sumber:  z.enum(SUMBER_TAUTAN),
    setelan: SetelanTautanSchema,
    cocok:   z.discriminatedUnion('jenis', [
      z.object({ jenis: z.literal('program') }),
      z.object({ jenis: z.literal('indikator') }),
      z.object({ jenis: z.literal('kolom'), kunci1: z.string().min(1).max(64), kunci2: z.string().min(1).max(64) }),
    ]),
  }).optional(),
  ditarikPada: z.string().max(32),
  ringkas:     TeksRingkasSchema,
  catatan:     z.array(z.string().max(1000)).max(20).default([]),
  // Baris yang diketik sendiri (klik kanan → Sisip baris tangan) — WAJIB terdaftar, alasan sama.
  barisTangan: z.array(z.object({
    id:      z.string().regex(/^[a-z0-9]{1,16}$/),
    setelah: KunciBarisSchema.nullable(),
    sel:     z.array(z.string().max(2000)).max(12),
  })).max(BATAS_BARIS_TANGAN).optional(),
  // Suntingan sel & gaya baris tertaut — WAJIB terdaftar, alasan sama dgn `barisTangan`.
  timpaan: z.record(KunciBarisSchema, z.record(
    z.string().regex(/^\d{1,2}$/),
    z.object({
      v: z.string().max(2000).optional(),
      nf: z.enum(['num', 'rp', 'pct']).optional(),
      dec: z.coerce.number().int().min(0).max(6).optional(),
    }),
  )).refine(t => Object.keys(t).length <= 500, 'Timpaan terlalu banyak').optional(),
  gayaBaris: z.record(KunciBarisSchema, z.object({
    b: z.literal(true).optional(),
    bg: z.string().regex(/^[0-9a-fA-F]{6}$/).optional(),
  })).refine(g => Object.keys(g).length <= 500, 'Gaya baris terlalu banyak').optional(),
});

export const TabelPayloadSchema = z.object({
  judul: z.string().max(255).default(''),
  kolom: z.array(z.string().max(255)).min(1, 'Minimal 1 kolom').max(12),
  align: z.array(AlignSchema).max(12).default([]),
  colWidths: z.array(z.coerce.number().int().min(24).max(2000)).max(12).default([]),
  headerRows: z.coerce.number().int().min(0).max(4).default(0),
  rows:  z.array(z.array(CellSchema).max(12)).max(500).default([]),
  tautan: TautanSchema.optional(),
  // Pengaturan cetak (Tahap W, konsep tabel-excel §12) — WAJIB terdaftar, alasan sama dgn `tautan`.
  melintang:  z.boolean().default(false),
  posisi:     z.enum(['tengah', 'kiri', 'penuh']).default('tengah'),
  gaya:       z.object({ selang: z.boolean().optional(), jumlah: z.boolean().optional(), mendatar: z.boolean().optional() }).default({}),
  sumber:     z.string().max(300).default(''),
  utuh:       z.boolean().default(false),
  ulangKepala: z.boolean().default(true),
  kolomNomor: z.number().int().min(0).max(11).nullable().default(null),
}).superRefine((p, ctx) => {
  if (!p.tautan) return;
  // Resep menempel pada KOLOM dan BARIS tabel; kalau tidak sejajar, Perbarui berikutnya
  // menaruh angka di kolom/baris yang salah tanpa galat.
  if (p.tautan.kolom.length !== p.kolom.length) {
    ctx.addIssue({ code: 'custom', message: 'Tabel tertaut tidak konsisten: jumlah kolom berbeda dari pemetaannya.' });
  }
  const badan = p.rows.length - Math.min(p.headerRows, p.rows.length);
  if (p.tautan.kunciBaris.length !== badan) {
    ctx.addIssue({ code: 'custom', message: 'Tabel tertaut tidak konsisten: jumlah baris berbeda dari hasil tarikannya.' });
  }
  // Baris tangan: isinya sejajar kolom, dan tiap `tangan:<id>` di badan punya resepnya (dan sebaliknya).
  const tangan = p.tautan.barisTangan ?? [];
  if (tangan.some(b => b.sel.length !== p.kolom.length)) {
    ctx.addIssue({ code: 'custom', message: 'Tabel tertaut tidak konsisten: isi baris tangan tidak sejajar kolomnya.' });
  }
  const diBadan = p.tautan.kunciBaris.filter(k => k.startsWith('tangan:')).map(k => k.slice(7)).sort().join('|');
  if (diBadan !== tangan.map(b => b.id).sort().join('|')) {
    ctx.addIssue({ code: 'custom', message: 'Tabel tertaut tidak konsisten: baris tangan di tabel tidak sama dengan resepnya.' });
  }
});

// Ukuran per blok (konsep ukuran-gambar §2). Tanpa kunci = otomatis, jadi foto Riwayat lama tetap sah.
const KUNCI_UKURAN_GAMBAR = {
  // Batas MUTLAK (kertas terbesar, margin terkecil): ganti kertas tidak boleh membuat simpanan lama ditolak.
  lebarEmu:  z.number().int().min(1).max(LEBAR_MAKS_MUTLAK_EMU).nullable().default(null),
  tinggiEmu: z.number().int().min(1).max(TINGGI_MAKS_MUTLAK_EMU).nullable().default(null),
  potong:    z.object({ kiri: z.number(), atas: z.number(), kanan: z.number(), bawah: z.number() }).refine(potonganSah).nullable().default(null),
};

// Perataan & bingkai (konsep pratinjau-dan-word §4.1–4.2). Tanpa kunci = tengah, tanpa bingkai (perilaku lama).
const KUNCI_ATUR_GAMBAR = {
  rata:    z.enum(RATA_GAMBAR).default('tengah'),
  bingkai: z.boolean().default(false),
};

export const GambarPayloadSchema = z.object({
  judul:   z.string().max(255).default(''),
  fileId:  z.string().max(200).default(''),
  caption: z.string().max(500).default(''),
  ...KUNCI_UKURAN_GAMBAR,
  ...KUNCI_ATUR_GAMBAR,
  // Gambar berdampingan (§4.3): gambar pertama tetap di kunci lama; `sub` = "(a) …" di bawah tiap gambar.
  sub:     z.string().max(BATAS_SUB_GAMBAR).default(''),
  tambahan: z.array(z.object({
    fileId: z.string().max(200).default(''),
    sub:    z.string().max(BATAS_SUB_GAMBAR).default(''),
    ...KUNCI_UKURAN_GAMBAR,
  })).max(BATAS_TAMBAHAN_GAMBAR).default([]),
});

// Grafik (pie/bar/line/combo). Render recharts di editor → PNG (html2canvas-pro) → imageFileId.
// imageFileId = Drive fileId, di-embed ke Word lewat pipeline gambar (sama dgn GAMBAR).
const GrafikSeriesSchema = z.object({
  id: z.string().min(1).max(40),
  nama: z.string().max(80).default(''),
  warna: z.string().max(20).default(''),
});
const GrafikDatumSchema = z.object({
  label: z.string().max(120).default(''),
  value: z.coerce.number().finite().default(0),
  values: z.record(z.string().max(40), z.coerce.number().finite()).optional(),
});
const GrafikPayloadSchemaDasar = z.object({
  judul:       z.string().max(255).default(''),
  chartType:   z.enum(['pie', 'bar', 'line', 'combo']).default('bar'),
  orientation: z.enum(['vertikal', 'horizontal']).default('vertikal'),
  stacked:     z.boolean().default(false),
  series:      z.array(GrafikSeriesSchema).max(8).default([]),
  // 'gambar' = grafik berupa gambar (impor Word, konsep impor-word D1): imageFileId dipakai apa adanya.
  source:      z.enum(['manual', 'tabel', 'gambar']).default('manual'),
  data:        z.array(GrafikDatumSchema).max(50).default([]),
  tabelBlockId: z.coerce.number().int().positive().nullable().default(null),
  labelCol:    z.coerce.number().int().min(0).max(11).default(0),
  valueCol:    z.coerce.number().int().min(0).max(11).default(1),
  valueCols:   z.array(z.coerce.number().int().min(0).max(11)).max(8).default([]),
  showDataLabels: z.boolean().default(false),
  formatAngka: z.enum(['angka', 'desimal', 'rupiah', 'persen', 'ringkas']).default('angka'),
  tampilkanJudul: z.boolean().default(false),
  posisiLegenda: z.enum(['atas', 'bawah', 'sembunyi']).default('atas'),
  tampilkanGrid: z.boolean().default(true),
  tampilkanLabelSumbu: z.boolean().default(true),
  judulSumbuX: z.string().max(80).default(''),
  judulSumbuY: z.string().max(80).default(''),
  imageFileId: z.string().max(200).default(''),
  caption:     z.string().max(500).default(''),
  // Sidik data tabel saat gambarnya dibuat — editor membandingkannya untuk menandai grafik
  // yang gambarnya sudah tidak sesuai tabelnya (mis. sesudah tabel tertaut diperbarui).
  tabelSidik:  z.string().max(64).default(''),
  ...KUNCI_UKURAN_GAMBAR,
  ...KUNCI_ATUR_GAMBAR,
});

// Payload lama tidak punya opsi tampilan: pie tetap berlabel + legenda, bar/line tanpa legenda.
export const GrafikPayloadSchema = z.preprocess(raw => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const r = raw as Record<string, unknown>;
  const tipe = typeof r.chartType === 'string' ? r.chartType : 'bar';
  return {
    ...r,
    showDataLabels: r.showDataLabels ?? labelAngkaBawaan(tipe),
    posisiLegenda: r.posisiLegenda ?? posisiLegendaBawaan(tipe),
  };
}, GrafikPayloadSchemaDasar);

export const BLOCK_TIPES = ['NARASI', 'TABEL', 'GAMBAR', 'GRAFIK'] as const;
export type BlockTipe = typeof BLOCK_TIPES[number];

/** Validasi payload sesuai tipe. Throw ZodError kalau invalid. Return payload bersih. */
export function parseBlockPayload(tipe: BlockTipe, raw: unknown): unknown {
  switch (tipe) {
    case 'NARASI': return NarasiPayloadSchema.parse(raw);
    case 'TABEL':  return TabelPayloadSchema.parse(raw);
    case 'GAMBAR': return GambarPayloadSchema.parse(raw);
    case 'GRAFIK': return GrafikPayloadSchema.parse(raw);
  }
}

// Cari & Ganti seluruh dokumen (konsep daftar-word §11). Tempat sasaran hanya angka & enum, bukan teks bebas.
export const GantiTeksSchema = z.object({
  kata: z.string().min(1).max(200),
  dengan: z.string().max(500),
  hurufBesar: z.boolean().default(false),
  seluruhKata: z.boolean().default(false),
  sasaran: z.object({
    tempat: z.discriminatedUnion('jenis', [
      z.object({ jenis: z.literal('judul-bab'), sectionId: z.number().int().positive() }),
      z.object({ jenis: z.literal('pengantar') }),
      z.object({ jenis: z.literal('narasi'), blockId: z.number().int().positive() }),
      z.object({ jenis: z.literal('bidang'), blockId: z.number().int().positive(), bidang: z.enum(['judul', 'caption']) }),
      z.object({ jenis: z.literal('sub'), blockId: z.number().int().positive(), i: z.number().int().min(0).max(BATAS_TAMBAHAN_GAMBAR) }),
      z.object({ jenis: z.literal('sel'), blockId: z.number().int().positive(), r: z.number().int().min(0), c: z.number().int().min(0) }),
    ]),
    ke: z.number().int().min(0),
  }).optional(),
});

export const BlockCreateSchema = z.object({
  section_id: z.number().int().positive(),
  tipe:       z.enum(BLOCK_TIPES),
  payload:    z.unknown(),
});

export const BlockUpdateSchema = z.object({
  id:      z.number().int().positive(),
  payload: z.unknown(),
});

export const BlockReorderSchema = z.object({
  section_id: z.number().int().positive(),
  order:      z.array(z.number().int().positive()).max(100), // id blok terurut
});

export const BlockDeleteSchema = z.object({ id: z.coerce.number().int().positive() });

// ── Preset pengguna: templat tabel & preset filter saringan (server) ──
const SumberKeduaPresetSchema = z.object({
  sumber: z.enum(SUMBER_TAUTAN),
  setelan: SetelanTautanSchema,
  cocok: z.discriminatedUnion('jenis', [
    z.object({ jenis: z.literal('program') }),
    z.object({ jenis: z.literal('indikator') }),
    z.object({ jenis: z.literal('kolom'), kunci1: z.string().min(1).max(64), kunci2: z.string().min(1).max(64) }),
  ]),
});
const NamaPresetSchema = z.string().trim().min(2, 'Nama preset minimal 2 huruf').max(80, 'Nama preset maksimal 80 huruf');
const KolomTemplatSchema = z.object({
  judul: z.string().trim().min(1).max(120),
  align: z.enum(['left', 'center', 'right']),
  taut:  KolomTautSchema,
});
export const PresetCreateSchema = z.discriminatedUnion('jenis', [
  z.object({
    jenis: z.literal('templat'), nama: NamaPresetSchema, sumber: z.enum(SUMBER_TAUTAN),
    data: z.object({
      setelan: SetelanTautanSchema,
      kolom: z.array(KolomTemplatSchema).min(1).max(12),
      sumberKedua: SumberKeduaPresetSchema.optional(),
    }),
  }),
  z.object({
    jenis: z.literal('filter'), nama: NamaPresetSchema, sumber: z.enum(SUMBER_TAUTAN),
    data: z.object({ setelan: SetelanTautanSchema }),
  }),
]);
export const PresetDeleteSchema = z.object({ id: z.coerce.number().int().positive() });

// ── Versi / Riwayat ──────────────────────────────────────────────
export const VersiSaveSchema = z.object({ label: z.string().trim().max(255).optional() });
export const VersiRestoreSchema = z.object({
  versi_id:         z.coerce.number().int().positive(),
  expected_version: z.coerce.number().int().min(0),
});

export type DokumenQuery     = z.infer<typeof DokumenQuerySchema>;
export type DokumenCreate    = z.infer<typeof DokumenCreateSchema>;
export type SectionCreate    = z.infer<typeof SectionCreateSchema>;
export type SectionMove      = z.infer<typeof SectionMoveSchema>;

export { MAX_DEPTH };
