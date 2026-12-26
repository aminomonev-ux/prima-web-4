// Normalisasi angka hasil tempelan Excel/id-ID untuk input angka di layar.

/**
 * Tempelan angka berformat Excel/id-ID → teks angka polos.
 * `"1.680.026.000"` → `"1680026000"`, `"Rp 1.680,50"` → `"1680.50"`, `"1,680.5"` → `"1680.5"`.
 * Spasi/baris baru di ujung diabaikan; sel ganda (tab/baris baru di tengah) ditolak.
 * null bila bukan satu angka, supaya tempelan teks lain tetap ditangani peramban.
 */
export function angkaPolosDariTempelan(teks: string): string | null {
  const bersih = teks.trim();
  if (!bersih || /[\t\r\n]/.test(bersih)) return null;
  let s = bersih.replace(/^rp\.?\s*/i, '').replace(/[\s\u00a0]/g, '');
  if (!s) return null;
  const neg = s.startsWith('-');
  if (neg) s = s.slice(1);
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const adaTitik = s.includes('.');
  const adaKoma = s.includes(',');
  let bulat: string;
  let desimal = '';
  if (adaTitik && adaKoma) {
    const dec = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
    const ribuan = dec === '.' ? ',' : '.';
    const idx = s.lastIndexOf(dec);
    bulat = s.slice(0, idx);
    desimal = s.slice(idx + 1);
    const polaRibuan = ribuan === '.' ? /^\d{1,3}(\.\d{3})+$/ : /^\d{1,3}(,\d{3})+$/;
    if (!/^\d+$/.test(desimal) || !polaRibuan.test(bulat)) return null;
    bulat = bulat.split(ribuan).join('');
  } else if (adaKoma) {
    if (/^\d{1,3}(,\d{3})+$/.test(s)) bulat = s.replace(/,/g, '');
    else {
      const bagian = s.split(',');
      if (bagian.length !== 2 || !bagian.every(x => /^\d+$/.test(x))) return null;
      [bulat, desimal] = bagian;
    }
  } else if (adaTitik) {
    if (/^\d{1,3}(\.\d{3})+$/.test(s)) bulat = s.replace(/\./g, '');
    else {
      const bagian = s.split('.');
      if (bagian.length !== 2 || !bagian.every(x => /^\d+$/.test(x))) return null;
      [bulat, desimal] = bagian;
    }
  } else {
    bulat = s;
  }
  if (!/^\d+$/.test(bulat)) return null;
  bulat = bulat.replace(/^0+(?=\d)/, '') || '0';
  const hasil = desimal ? `${bulat}.${desimal}` : bulat;
  return neg ? `-${hasil}` : hasil;
}
