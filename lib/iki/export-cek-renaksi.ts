// lib/iki/export-cek-renaksi.ts — ekspor hasil Cek isian IKI vs Renaksi (Excel & PDF).
import { loadExcelJs, addSheetFromAoa } from '@/lib/shared/excel-export';
import type { DokLaporanCek, LaporanCek } from './cek-renaksi';

const LABEL_STATUS: Record<string, string> = {
  cocok: 'Cocok',
  beda: 'Beda',
  belum_tertaut: 'Belum tertaut',
  tidak_ketemu: 'Tidak ketemu',
  ambigu: 'Ambigu',
  tingkat_belum_pasti: 'Tingkat belum pasti',
  peran_belum_ditandai: 'Peran belum ditandai',
};

const labelDok = (doc: Pick<DokLaporanCek, 'jabatan' | 'id'>) => doc.jabatan?.trim() || `Dokumen #${doc.id}`;

function ringkasanCekTeks(laporan: LaporanCek): string {
  const r = laporan.ringkas;
  return `Dokumen ${r.dokumen} (${r.draft} DRAFT, ${r.final} FINAL) - ${r.kartu} kartu - `
    + `cocok ${r.cocok}, belum tertaut ${r.belum_tertaut}, beda ${r.beda}, tidak ketemu ${r.tidak_ketemu}, `
    + `ambigu ${r.ambigu}, tingkat belum pasti ${r.tingkat_belum_pasti}, peran belum ditandai ${r.peran_belum_ditandai}`;
}

const KEPALA_EKSPOR_CEK = [
  'Jabatan', 'Nama', 'NIP', 'Status Dokumen', 'Kartu', 'RHK IKI', 'Indikator IKI',
  'Status Kartu', 'RHK Renaksi', 'Indikator Renaksi', 'Selisih',
];

export function aoaCekRenaksi(laporan: LaporanCek): string[][] {
  const renById = new Map(laporan.renaksi.map(r => [r.renaksi_id, r]));
  const aoa: string[][] = [
    [`CEK ISIAN IKI VS RENAKSI ${laporan.tahun}`],
    [ringkasanCekTeks(laporan)],
    [],
    [...KEPALA_EKSPOR_CEK],
  ];
  for (const doc of laporan.dokumen) {
    for (const p of doc.pasangan) {
      const row = p.renaksi_id != null ? renById.get(p.renaksi_id) : null;
      const beda = p.kolom.filter(k => k.beda).map(k => `${k.label}: ${k.kartu || '-'} -> ${k.renaksi || '-'}`).join('; ');
      aoa.push([
        labelDok(doc), doc.nama ?? '', doc.nip ?? '', doc.status, p.kartu.kode, p.kartu.rhk, p.kartu.indikator,
        LABEL_STATUS[p.status] ?? p.status, row?.rhk ?? '', row?.indikator ?? '', beda,
      ]);
    }
  }
  return aoa;
}

export async function buildCekRenaksiExcelBytes(laporan: LaporanCek): Promise<ArrayBuffer> {
  const ExcelJSLib = await loadExcelJs();
  const wb = new ExcelJSLib.Workbook();
  const ws = wb.addWorksheet(`Cek Renaksi ${laporan.tahun}`, {
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  addSheetFromAoa(ws, aoaCekRenaksi(laporan), {
    colWidths: [
      { wch: 26 }, { wch: 22 }, { wch: 18 }, { wch: 12 }, { wch: 8 }, { wch: 32 },
      { wch: 28 }, { wch: 18 }, { wch: 32 }, { wch: 28 }, { wch: 48 },
    ],
    headerRowIndex: 3,
  });
  const buf = await wb.xlsx.writeBuffer() as ArrayBuffer | Uint8Array;
  return buf instanceof Uint8Array
    ? buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer
    : buf;
}

export async function buildCekRenaksiPdfBytes(laporan: LaporanCek): Promise<ArrayBuffer> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = pdf.internal.pageSize.getWidth();
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text(`CEK ISIAN IKI VS RENAKSI ${laporan.tahun}`, pageW / 2, 12, { align: 'center' });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.text(ringkasanCekTeks(laporan), 8, 18);

  const aoa = aoaCekRenaksi(laporan);
  autoTable(pdf, {
    head: [aoa[3]],
    body: aoa.slice(4),
    startY: 22,
    margin: { left: 8, right: 8, top: 10, bottom: 10 },
    theme: 'grid',
    styles: {
      font: 'helvetica', fontSize: 6.5, cellPadding: 1.2, overflow: 'linebreak',
      textColor: [0, 0, 0], lineColor: [0, 0, 0], lineWidth: 0.15,
    },
    headStyles: { fillColor: [217, 217, 217], textColor: [0, 0, 0], fontSize: 7, fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 26 }, 1: { cellWidth: 22 }, 2: { cellWidth: 18 }, 3: { cellWidth: 12 }, 4: { cellWidth: 9 },
      5: { cellWidth: 30 }, 6: { cellWidth: 26 }, 7: { cellWidth: 18 }, 8: { cellWidth: 30 }, 9: { cellWidth: 26 },
      10: { cellWidth: 46 },
    },
  });
  return pdf.output('arraybuffer') as ArrayBuffer;
}
