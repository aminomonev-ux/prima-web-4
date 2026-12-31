import { bulatkanDesimal, tulisDesimal } from '@/lib/shared/desimal';
import { anakMilikIndikator } from '@/lib/renaksi/rantai';
import { paguBaris, paguEntitas, type RincianPagu } from '@/lib/renaksi/pagu';

export type RaLevel = 'tujuan' | 'sasaran' | 'program' | 'kegiatan' | 'sub-kegiatan';
export type RaJenis = 'Akumulatif' | 'Progres Positif' | 'Progres Negatif' | 'Pengulangan';

export interface RaRow {
  id: number;
  tahun: number;
  level: RaLevel;
  kode: string | null;
  sasaran: string | null;
  tujuan: string | null;
  outcome_program: string | null;
  outcome_kegiatan: string | null;
  outcome_sub_kegiatan: string | null;
  program: string;
  kegiatan: string | null;
  sub_kegiatan: string | null;
  indikator: string;
  /** Soft-FK `rencana_aksi.id` — baris indikator induk yang dijabarkan. NULL = belum diisi (data lama & impor). */
  induk_indikator_id: number | null;
  /** FK `renaksi_pj.id` — tag PJ baris ini. NULL = tanpa tag (warisan dilihat saat tampil). */
  pj_id?: number | null;
  /** Nama PJ efektif (tag sendiri atau warisan leluhur) — diisi server untuk kolom Penanggung Jawab. */
  pj_nama?: string | null;
  jenis: RaJenis;
  satuan: string;
  target_rpjmd: number;
  target_tahunan: number;
  /** null = belum diisi, 0 = nol nyata — sama dengan arti null di bulanan (R3). */
  q1_target: number;  q1_realisasi: number | null;
  q2_target: number;  q2_realisasi: number | null;
  q3_target: number;  q3_realisasi: number | null;
  q4_target: number;  q4_realisasi: number | null;
  /** Total pagu berlaku — ditulis server dari `pagu_rincian`. */
  anggaran_nominal: number | null;
  /** Rincian pagu per sumber dana (hanya sub kegiatan). */
  pagu_rincian?: RincianPagu[];
  bulan_target: (number | null)[] | null;
  bulan_realisasi: (number | null)[] | null;
  version: number;
}

/** R3: null = bulan belum diisi, 0 = nol nyata (capaian terbaik Progres Negatif). */
export type MonthVal = number | null;

export const BULAN_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'] as const;

/**
 * Derive q1-q4 dari 12 target bulanan per `jenis` (Opsi A). Preview client-side;
 * server (lib/data/rencana-aksi.ts) yang otoritatif. Wajib sync dengan server.
 *   Akumulatif            → TWn = SUM 3 bulan triwulan itu
 *   Progres Pos/Neg/Ulang → TWn = bulan TERAKHIR terisi (non-null) dalam triwulan itu
 *   Triwulan yang ketiga bulannya belum diisi → null.
 */
export function deriveQuartersFromMonthly(months: MonthVal[], jenis: RaJenis): [MonthVal, MonthVal, MonthVal, MonthVal] {
  const seg = (start: number): MonthVal => {
    const part = months.slice(start, start + 3);
    if (part.every(v => v == null)) return null;
    // Menjumlah pecahan biner: 7,5 + 2,68 + 3,25 memulangkan 13,430000000000001.
    // Dibulatkan di sini, di tempat penjumlahannya, supaya angka itu tidak pernah
    // lahir — bukan disembunyikan belakangan oleh pemformat di layar.
    if (jenis === 'Akumulatif') return bulatkanDesimal(part.reduce((a: number, b) => a + (b ?? 0), 0));
    // R3: "terisi" = non-null — 0 nyata ikut terekam
    for (let i = part.length - 1; i >= 0; i--) { const v = part[i]; if (v != null) return v; }
    return null;
  };
  return [seg(0), seg(3), seg(6), seg(9)];
}

/** Target triwulan tidak pernah kosong — bulan target yang kosong dihitung 0, seperti dulu. */
export function deriveTargetQuarters(months: MonthVal[], jenis: RaJenis): [number, number, number, number] {
  const [a, b, c, d] = deriveQuartersFromMonthly(months, jenis);
  return [a ?? 0, b ?? 0, c ?? 0, d ?? 0];
}

/**
 * R4: rumus capaian per jenis. Progres Negatif = makin kecil makin baik —
 * rumus standar LAKIP: (2 − realisasi/target) × 100 (dibatasi bawah 0),
 * jadi realisasi melampaui target tampil MERAH, bukan hijau.
 */
export function hitungCapaianPct(target: number, realisasi: number, jenis: RaJenis): number {
  if (target <= 0) return 0;
  if (jenis === 'Progres Negatif') return Math.max(0, (2 - realisasi / target) * 100);
  return (realisasi / target) * 100;
}

// ─── Ambang capaian — SUMBER TUNGGAL ────────────────────────────────────────
// Sebelum ini modul punya EMPAT skala berbeda untuk angka yang sama: Cetak
// memakai 85, MainDashboard tidak punya pita tengah sama sekali (apa pun di
// bawah 100 langsung merah), Matriks memakai 80, Sparkline hanya hijau/merah.
// Akibatnya satu indikator 88% bisa tampil emas di satu layar dan merah di
// layar sebelahnya. Ambang 80 dipilih karena itu yang sudah terdokumentasi di
// MatrixBulananModal, bukan angka baru.
//
// Arah Progres Negatif SUDAH dibalik di hitungCapaianPct, jadi di sini >=100
// selalu berarti "tercapai" tanpa perlu tahu jenisnya.
export const AMBANG_CAPAIAN = { tercapai: 100, waspada: 80 } as const;

export type NadaCapaian = 'tercapai' | 'waspada' | 'kurang' | 'kosong';

export function nadaCapaian(pct: number | null | undefined): NadaCapaian {
  if (pct == null) return 'kosong';
  if (pct >= AMBANG_CAPAIAN.tercapai) return 'tercapai';
  if (pct >= AMBANG_CAPAIAN.waspada)  return 'waspada';
  return 'kurang';
}

// Warna garis/teks per nada. 'kosong' = belum ada data, bukan nilai buruk —
// sengaja netral supaya tidak terbaca sebagai gagal.
export const WARNA_CAPAIAN: Record<NadaCapaian, string> = {
  tercapai: '#1D9E75',  // action-success
  waspada:  '#EF9F27',  // primary
  kurang:   '#E24B4A',  // action-danger
  kosong:   '#78909C',
};

export function warnaCapaian(pct: number | null | undefined): string {
  return WARNA_CAPAIAN[nadaCapaian(pct)];
}

export const LEVEL_LABELS: Record<RaLevel, string> = {
  tujuan: 'Indikator Tujuan',
  sasaran: 'Indikator Sasaran',
  program: 'Indikator Program',
  kegiatan: 'Indikator Kegiatan',
  'sub-kegiatan': 'Indikator Sub Kegiatan',
};

// Warna identitas level — sumber TUNGGAL untuk Sidebar, CetakPanel, dan layar lain.
// Semuanya token DESIGN-SYSTEM.md; sebelumnya #10B981/#EC4899/#F59E0B tersebar
// sebagai literal di beberapa berkas dan gampang menyimpang satu sama lain.
export const LEVEL_COLORS: Record<RaLevel, string> = {
  tujuan: '#7C5CFC',          // action-purple
  sasaran: '#378ADD',         // info
  program: '#1D9E75',         // action-success
  kegiatan: '#BA7517',        // action-warning
  'sub-kegiatan': '#EF9F27',  // primary
};

// Teks di ATAS warna level. Emas #EF9F27 berpasangan dengan on-primary #020F1C,
// bukan putih (putih di atas emas hanya ~2:1 — pucat di light mode).
export const LEVEL_TEXT: Record<RaLevel, string> = {
  tujuan: '#FFFFFF',
  sasaran: '#FFFFFF',
  program: '#FFFFFF',
  kegiatan: '#FFFFFF',
  'sub-kegiatan': '#020F1C',
};

export const YEAR_RANGE: number[] = (() => {
  const out: number[] = [];
  for (let y = 2026; y <= 2045; y++) out.push(y);
  return out;
})();

/**
 * Flatten 4-level rows ke 1 list hierarki untuk tabel cetak gabungan.
 * Pattern: parent kosong tree-style. Per baris cuma 1 kolom hierarki diisi
 * (sesuai level row), kolom indikator selalu diisi dari row.indikator.
 *
 * Algoritma:
 *   for sasaran in sasarans:
 *     emit row (sasaran=sas.program, others empty)
 *     for prog where prog.sasaran == sas.program:
 *       emit row (program=prog.program)
 *       for keg where keg.program == prog.program:
 *         emit row (kegiatan=keg.kegiatan)
 *         for sub where sub.kegiatan == keg.kegiatan && sub.program == prog.program:
 *           emit row (sub_kegiatan=sub.sub_kegiatan)
 *
 * Orphans (rows tanpa parent valid) di-append di akhir dgn flag isOrphan.
 * Tiap "for … where nama cocok" juga disaring `induk_indikator_id` (`anakMilikIndikator`).
 */
export interface HierarchyRow {
  no: number;
  tujuan: string;
  sasaran: string;
  program: string;
  kegiatan: string;
  sub_kegiatan: string;
  source: RaRow;        // pointer ke original row utk akses indikator, jenis, target, dll
  /** Teks indikator siap tampil (bersih, atau berpenanda) — diisi `buildCetakRows`. */
  indikator?: string;
  isOrphan?: boolean;
}

export function buildHierarchyRows(allRows: RaRow[]): HierarchyRow[] {
  const out: HierarchyRow[] = [];
  const used = new Set<number>();
  let no = 0;

  const tujuans = allRows.filter(r => r.level === 'tujuan')
    .sort((a, b) => a.program.localeCompare(b.program));
  const sasarans = allRows.filter(r => r.level === 'sasaran')
    .sort((a, b) => a.program.localeCompare(b.program));
  const programs = allRows.filter(r => r.level === 'program');
  const kegiatans = allRows.filter(r => r.level === 'kegiatan');
  const subKegs  = allRows.filter(r => r.level === 'sub-kegiatan');

  // Anak dicocokkan lewat NAMA induk, lalu disaring tautan indikator induknya: anak yang tertaut
  // muncul di bawah indikator induk yang dijabarkannya, bukan selalu di bawah indikator pertama.
  // Yang belum tertaut tetap ikut indikator induk pertama (perilaku lama, dijaga `used`).
  const idSaudara = (rows: RaRow[], sama: (r: RaRow) => boolean) => new Set(rows.filter(sama).map(r => r.id));
  const milik = (anak: RaRow, induk: RaRow, saudara: ReadonlySet<number>) =>
    anakMilikIndikator(anak.induk_indikator_id, induk.id, saudara);

  // Emit 1 subtree Sasaran (Sasaran → Program → Kegiatan → Sub Kegiatan).
  // Guard `used.has` di tiap tingkat: nama parent kembar bisa match 2x → emit 2x
  // dgn source.id sama → React "duplicate key" + double row.
  const emitSasaran = (sas: RaRow): void => {
    if (used.has(sas.id)) return;
    no++;
    out.push({ no, tujuan: '', sasaran: sas.program, program: '', kegiatan: '', sub_kegiatan: '', source: sas });
    used.add(sas.id);

    const saudaraS = idSaudara(sasarans, s => s.program === sas.program);
    const childPrograms = programs.filter(p => p.sasaran === sas.program && milik(p, sas, saudaraS))
      .sort((a, b) => a.program.localeCompare(b.program));
    for (const prog of childPrograms) {
      if (used.has(prog.id)) continue;
      no++;
      out.push({ no, tujuan: '', sasaran: '', program: prog.program, kegiatan: '', sub_kegiatan: '', source: prog });
      used.add(prog.id);

      const saudaraP = idSaudara(programs, p => p.program === prog.program);
      const childKegs = kegiatans.filter(k => k.program === prog.program && milik(k, prog, saudaraP))
        .sort((a, b) => (a.kegiatan ?? '').localeCompare(b.kegiatan ?? ''));
      for (const keg of childKegs) {
        if (used.has(keg.id)) continue;
        no++;
        out.push({ no, tujuan: '', sasaran: '', program: '', kegiatan: keg.kegiatan ?? '', sub_kegiatan: '', source: keg });
        used.add(keg.id);

        const saudaraK = idSaudara(kegiatans, k => k.program === keg.program && k.kegiatan === keg.kegiatan);
        const childSubs = subKegs.filter(s => s.program === prog.program && s.kegiatan === keg.kegiatan && milik(s, keg, saudaraK))
          .sort((a, b) => (a.sub_kegiatan ?? '').localeCompare(b.sub_kegiatan ?? ''));
        for (const sub of childSubs) {
          if (used.has(sub.id)) continue;
          no++;
          out.push({ no, tujuan: '', sasaran: '', program: '', kegiatan: '', sub_kegiatan: sub.sub_kegiatan ?? '', source: sub });
          used.add(sub.id);
        }
      }
    }
  };

  // Tujuan (root) → Sasaran subtree. Sasaran match by kolom `tujuan` = nama Tujuan.
  for (const tuj of tujuans) {
    if (used.has(tuj.id)) continue;
    no++;
    out.push({ no, tujuan: tuj.program, sasaran: '', program: '', kegiatan: '', sub_kegiatan: '', source: tuj });
    used.add(tuj.id);

    const saudaraT = idSaudara(tujuans, t => t.program === tuj.program);
    const childSasarans = sasarans.filter(s => s.tujuan === tuj.program && milik(s, tuj, saudaraT))
      .sort((a, b) => a.program.localeCompare(b.program));
    for (const sas of childSasarans) emitSasaran(sas);
  }

  // Sasaran tanpa Tujuan induk (legacy / belum di-link) → tampil sbg root (backward-compat).
  for (const sas of sasarans) emitSasaran(sas);

  // Orphan rows: tidak match ke chain (parent NULL atau invalid)
  for (const r of allRows) {
    if (used.has(r.id)) continue;
    no++;
    out.push({
      no,
      tujuan: r.level === 'tujuan' ? r.program : '',
      sasaran: r.level === 'sasaran' ? r.program : '',
      program: r.level === 'program' ? r.program : '',
      kegiatan: r.level === 'kegiatan' ? (r.kegiatan ?? '') : '',
      sub_kegiatan: r.level === 'sub-kegiatan' ? (r.sub_kegiatan ?? '') : '',
      source: r,
      isOrphan: true,
    });
  }

  return out;
}

/**
 * Outcome statement per level. Untuk row sasaran (top-level), tidak ada outcome
 * separate karena `program` field row=sasaran sudah = nama sasaran itu sendiri.
 */
export function outcomeOf(row: RaRow): string {
  if (row.level === 'program')      return row.outcome_program ?? '';
  if (row.level === 'kegiatan')     return row.outcome_kegiatan ?? '';
  if (row.level === 'sub-kegiatan') return row.outcome_sub_kegiatan ?? '';
  return '';
}

export function quartersOf(row: RaRow): { id: 1 | 2 | 3 | 4; name: string; target: number; realisasi: number | null }[] {
  return [
    { id: 1, name: 'Triwulan 1', target: row.q1_target, realisasi: row.q1_realisasi },
    { id: 2, name: 'Triwulan 2', target: row.q2_target, realisasi: row.q2_realisasi },
    { id: 3, name: 'Triwulan 3', target: row.q3_target, realisasi: row.q3_realisasi },
    { id: 4, name: 'Triwulan 4', target: row.q4_target, realisasi: row.q4_realisasi },
  ];
}

/** null = belum ada satu pun realisasi yang diisi (bukan nol). */
export function realisasiAkhirTahun(row: RaRow): number | null {
  const terisi = [row.q1_realisasi, row.q2_realisasi, row.q3_realisasi, row.q4_realisasi]
    .filter((q): q is number => q != null);
  if (row.jenis === 'Akumulatif') return terisi.length ? bulatkanDesimal(terisi.reduce((a, b) => a + b, 0)) : null;
  // Progres Positif/Negatif/Pengulangan: snapshot terbaru — bulan TERAKHIR non-null kalau
  // ada data bulanan (R3), selain itu triwulan terakhir yang diisi (0 nyata ikut terekam).
  if (Array.isArray(row.bulan_realisasi)) {
    for (let i = row.bulan_realisasi.length - 1; i >= 0; i--) {
      const v = row.bulan_realisasi[i];
      if (v != null) return v;
    }
    return null;
  }
  return terisi.length ? terisi[terisi.length - 1] : null;
}

/** Realisasi → teks tabel: belum diisi "—", nol tetap "0". */
export function tulisRealisasi(n: number | null): string {
  return n == null ? '—' : tulisDesimal(n);
}

/**
 * Capaian `null` ("—") bila target 0 (tak ada pembagi) atau realisasi belum diisi. Dulu realisasi kosong jadi 0%
 * (Progres Negatif malah 200%) — unduhan menulis realisasi "—" berdampingan capaian 0, dan target 0 tampil 0% merah
 * sementara PDF untuk indikator yang sama menulis "-" (laporan pemakai 2026-11-17).
 */
function capaianAtauKosong(jenis: RaJenis, target: number, realisasi: number | null): number | null {
  if (!(target > 0) || realisasi == null) return null;
  return hitungCapaianPct(target, realisasi, jenis);
}

/** Capaian akhir tahun — kolom "Capaian" menu Cetak: layar, PDF, dan Excel memanggil ini. */
export function capaianTahunan(row: RaRow): number | null {
  return capaianAtauKosong(row.jenis, row.target_tahunan, realisasiAkhirTahun(row));
}

export function capaianRpjmd(row: RaRow): number | null {
  return capaianAtauKosong(row.jenis, row.target_rpjmd, realisasiAkhirTahun(row));
}

export function capaianTriwulan(row: RaRow, triwulan: 1 | 2 | 3 | 4): number | null {
  return capaianAtauKosong(row.jenis, row[`q${triwulan}_target`], row[`q${triwulan}_realisasi`]);
}

/**
 * Pagu (Rp) baris INDIKATOR ini. Sub kegiatan = pagu berlaku miliknya; di atasnya = jumlah anak yang
 * tertaut ke indikator ini (lib/renaksi/pagu.ts — konsep renaksi-pagu-rko §6c). Dulu dijumlah lewat
 * nama entitas, jadi kegiatan berindikator dua menampilkan total yang sama di kedua barisnya.
 */
export function anggaranRollup(_level: RaLevel, row: RaRow, rows: RaRow[]): number | null {
  return paguBaris(row, rows)?.total ?? null;
}

/**
 * Pagu di bawah entitas baris ini yang tidak sampai ke indikator mana pun milik entitas itu — tautan induk
 * yang putus di tingkat MANA PUN di bawahnya (entitas berindikator banyak tidak membagi sendiri, §6c).
 * Kartu Anggaran menyebutnya supaya "Rp —"/"Rp 0" tidak terbaca "tak beranggaran".
 */
export function paguBelumTertaut(row: RaRow, rows: RaRow[]): number {
  if (row.level === 'sub-kegiatan') return 0;
  const entitas = paguEntitas(row, rows);
  if (!entitas) return 0;
  const sampai = rows
    .filter(r => r.level === row.level && paguEntitas(r, rows) === entitas)
    .reduce((a, r) => a + (paguBaris(r, rows)?.total ?? 0), 0);
  return Math.max(0, entitas.total.total - sampai);
}

