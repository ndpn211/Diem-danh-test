import {
  AttendanceWeekDoc,
  FollowUpItem,
  isAttending,
  Member,
  MEETINGS,
} from '../types';
import { StatsReport } from './statistics';
import { formatDateVN, formatWeekRangeVN, getWeekInfoFromKey } from './dates';

const GOOGLE_FONTS_CSS_URL =
  'https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&display=swap';

let cachedFontEmbedCSSPromise: Promise<string> | null = null;

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không thể đọc dữ liệu font'));
    reader.readAsDataURL(blob);
  });
}

export async function getEmbeddedFontCSS(): Promise<string> {
  if (cachedFontEmbedCSSPromise) return cachedFontEmbedCSSPromise;

  cachedFontEmbedCSSPromise = (async () => {
    try {
      const cssRes = await fetch(GOOGLE_FONTS_CSS_URL, { mode: 'cors', credentials: 'omit' });
      if (!cssRes.ok) return '';
      let cssText = await cssRes.text();

      const urls = Array.from(
        new Set(
          Array.from(cssText.matchAll(/url\((https:\/\/[^)]+)\)/g)).map((m) => m[1])
        )
      );

      await Promise.all(
        urls.map(async (url) => {
          try {
            const fontRes = await fetch(url, { mode: 'cors', credentials: 'omit' });
            if (!fontRes.ok) return;
            const dataUrl = await blobToDataUrl(await fontRes.blob());
            if (dataUrl) {
              cssText = cssText.split(url).join(dataUrl);
            }
          } catch {
            // Keep original URL as fallback
          }
        })
      );

      return cssText;
    } catch {
      return '';
    }
  })();

  const result = await cachedFontEmbedCSSPromise;
  if (!result) {
    // Allow retrying later if offline transiently
    cachedFontEmbedCSSPromise = null;
  }
  return result;
}

export async function exportSectionsToPDF(
  elements: HTMLElement[],
  fileName: string,
  orientation: 'landscape' | 'portrait' = 'landscape'
): Promise<void> {
  const validElements = elements.filter(Boolean);
  if (validElements.length === 0) return;

  const [{ toPng }, { jsPDF }, fontEmbedCSS] = await Promise.all([
    import('html-to-image'),
    import('jspdf'),
    getEmbeddedFontCSS(),
  ]);

  if (document.fonts) {
    await Promise.allSettled([
      document.fonts.load('400 12px "Be Vietnam Pro"'),
      document.fonts.load('500 12px "Be Vietnam Pro"'),
      document.fonts.load('600 12px "Be Vietnam Pro"'),
      document.fonts.load('700 12px "Be Vietnam Pro"'),
    ]);
    await document.fonts.ready;
  }

  // Wait one frame after fonts settle so layout & SVG text metrics lock in
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  );

  const pdf = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 11;
  const maxW = pageWidth - margin * 2;
  const maxH = pageHeight - margin * 2;

  for (let i = 0; i < validElements.length; i++) {
    const el = validElements[i];
    const rect = el.getBoundingClientRect();
    const width = Math.ceil(Math.max(el.offsetWidth, el.scrollWidth, rect.width));
    const height = Math.ceil(Math.max(el.offsetHeight, el.scrollHeight, rect.height));

    const dataUrl = await toPng(el, {
      quality: 1,
      pixelRatio: 2.5,
      width,
      height,
      backgroundColor: '#FFFFFF',
      cacheBust: false,
      ...(fontEmbedCSS ? { fontEmbedCSS } : { skipFonts: false }),
      style: {
        margin: '0',
        transform: 'none',
        boxSizing: 'border-box',
        height: 'auto',
        overflow: 'visible',
      },
      filter: (node) => {
        if (node instanceof HTMLElement && node.dataset.exportIgnore === 'true') {
          return false;
        }
        return true;
      },
    });

    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Không thể tạo hình ảnh báo cáo PDF'));
      img.src = dataUrl;
    });

    if (i > 0) {
      pdf.addPage('a4', orientation);
    }

    const imgRatio = img.width / img.height;
    let drawW = maxW;
    let drawH = drawW / imgRatio;
    if (drawH > maxH) {
      drawH = maxH;
      drawW = drawH * imgRatio;
    }
    const offsetX = (pageWidth - drawW) / 2;
    const offsetY = Math.max(margin, (pageHeight - drawH) / 2);

    pdf.addImage(dataUrl, 'PNG', offsetX, offsetY, drawW, drawH, undefined, 'FAST');
  }

  pdf.save(fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`);
}

export async function exportReportToPDF(
  element: HTMLElement,
  fileName: string
): Promise<void> {
  return exportSectionsToPDF([element], fileName);
}

export type PdfShareResult = 'shared' | 'downloaded' | 'cancelled';

export async function exportOrShareElementToPDF(options: {
  element: HTMLElement;
  fileName: string;
  title: string;
  orientation?: 'portrait' | 'landscape';
  mode: 'share' | 'download';
}): Promise<PdfShareResult> {
  const { element, fileName, title, orientation = 'portrait', mode } = options;
  const safeName = fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`;

  const [{ toPng }, { jsPDF }, fontEmbedCSS] = await Promise.all([
    import('html-to-image'),
    import('jspdf'),
    getEmbeddedFontCSS(),
  ]);

  if (document.fonts) {
    await Promise.allSettled([
      document.fonts.load('400 12px "Be Vietnam Pro"'),
      document.fonts.load('500 12px "Be Vietnam Pro"'),
      document.fonts.load('600 12px "Be Vietnam Pro"'),
      document.fonts.load('700 12px "Be Vietnam Pro"'),
    ]);
    await document.fonts.ready;
  }

  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  );

  const pdf = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 10;
  const maxW = pageWidth - margin * 2;
  const maxH = pageHeight - margin * 2;

  const rect = element.getBoundingClientRect();
  const width = Math.ceil(Math.max(element.offsetWidth, element.scrollWidth, rect.width));
  const height = Math.ceil(Math.max(element.offsetHeight, element.scrollHeight, rect.height));

  const dataUrl = await toPng(element, {
    quality: 1,
    pixelRatio: 2.5,
    width,
    height,
    backgroundColor: '#FFFFFF',
    cacheBust: false,
    ...(fontEmbedCSS ? { fontEmbedCSS } : { skipFonts: false }),
    style: {
      margin: '0',
      transform: 'none',
      boxSizing: 'border-box',
      height: 'auto',
      overflow: 'visible',
    },
    filter: (node) => {
      if (node instanceof HTMLElement && node.dataset.exportIgnore === 'true') {
        return false;
      }
      return true;
    },
  });

  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Không thể tạo hình ảnh báo cáo PDF'));
    img.src = dataUrl;
  });

  const imgRatio = img.width / img.height;
  let drawW = maxW;
  let drawH = drawW / imgRatio;
  if (drawH > maxH) {
    drawH = maxH;
    drawW = drawH * imgRatio;
  }
  const offsetX = (pageWidth - drawW) / 2;
  const offsetY = margin;

  pdf.addImage(dataUrl, 'PNG', offsetX, offsetY, drawW, drawH, undefined, 'FAST');

  if (mode === 'share' && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    const blob = pdf.output('blob');
    const pdfFile = new File([blob], safeName, { type: 'application/pdf' });
    const canShareFiles =
      typeof navigator.canShare === 'function' && navigator.canShare({ files: [pdfFile] });
    if (canShareFiles) {
      try {
        await navigator.share({
          title,
          text: title,
          files: [pdfFile],
        });
        return 'shared';
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return 'cancelled';
        }
        // Fallback to download if share fails
      }
    }
  }

  pdf.save(safeName);
  return 'downloaded';
}

export async function exportStatsToExcel(params: {
  report: StatsReport;
  year: number;
  categoryLabel: string;
  groupLabel: string;
  members: Member[];
  attendance: Record<string, AttendanceWeekDoc>;
  followups: FollowUpItem[];
}): Promise<void> {
  const XLSX = await import('xlsx');
  const { report, year, categoryLabel, groupLabel, members, attendance, followups } = params;
  const wb = XLSX.utils.book_new();

  // Sheet 1: Báo cáo Thống kê
  const headerRow = [
    'Hạng mục',
    `M.Tiêu ${year}`,
    ...report.columns.map((c) => c.label),
    ...(report.hasTarget2027 ? [`M.Tiêu ${year + 1}`] : []),
    report.avgColumnLabel,
    'Đạt %',
    'Còn lại',
  ];

  const statsAoA: (string | number)[][] = [
    ['BÁO CÁO THỐNG KÊ ĐIỂM DANH TÂN PHÚ'],
    [`Kỳ báo cáo: ${report.periodTitle} | Phân loại: ${categoryLabel} | Tổ: ${groupLabel}`],
    [`Ngày xuất: ${formatDateVN(new Date())} | Số thành viên lọc: ${report.filteredMemberCount}`],
    [],
    headerRow,
    ...report.rows.map((r) => [
      r.label,
      r.target2026 || '—',
      ...r.values.map((v) => (v === null ? '—' : v)),
      ...(report.hasTarget2027 ? [r.target2027 ?? '—'] : []),
      r.average,
      r.percent === null ? '—' : `${r.percent}%`,
      r.remaining === null ? '—' : r.remaining === 0 ? 'Đạt' : r.remaining,
    ]),
  ];

  const wsStats = XLSX.utils.aoa_to_sheet(statsAoA);
  wsStats['!cols'] = [
    { wch: 24 },
    { wch: 13 },
    ...report.columns.map(() => ({ wch: 11 })),
    ...(report.hasTarget2027 ? [{ wch: 13 }] : []),
    { wch: 11 },
    { wch: 10 },
    { wch: 10 },
  ];
  wsStats['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: headerRow.length - 1 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: headerRow.length - 1 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: headerRow.length - 1 } },
  ];
  XLSX.utils.book_append_sheet(wb, wsStats, 'Thống kê');

  // Sheet 2: Danh sách thành viên
  const memAoA: (string | number)[][] = [
    ['STT', 'Họ và tên', 'Tổ', 'Phân loại', 'Ngày báp-têm', 'Điện thoại', 'Ghi chú'],
    ...members.map((m, i) => [
      i + 1,
      m.fullName,
      m.group,
      m.category,
      formatDateVN(m.baptismDate),
      m.phone || '',
      m.note || '',
    ]),
  ];
  const wsMembers = XLSX.utils.aoa_to_sheet(memAoA);
  wsMembers['!cols'] = [
    { wch: 6 },
    { wch: 24 },
    { wch: 12 },
    { wch: 15 },
    { wch: 14 },
    { wch: 15 },
    { wch: 28 },
  ];
  XLSX.utils.book_append_sheet(wb, wsMembers, 'Thành viên');

  // Sheet 3: Điểm danh gần nhất
  const weekKeys = Object.keys(attendance).sort().reverse().slice(0, 12);
  const memberMap = new Map(members.map((m) => [m.id, m]));
  const attAoA: (string | number)[][] = [
    ['Tuần', 'Họ và tên', 'Tổ', 'Phân loại', ...MEETINGS.map((mt) => mt.label)],
  ];
  weekKeys.forEach((wk) => {
    const doc = attendance[wk];
    const wInfo = getWeekInfoFromKey(wk);
    const weekLabel = `Tuần ${wInfo.weekNumber} (${formatWeekRangeVN(wInfo.startDate, wInfo.endDate)})`;
    Object.entries(doc.records).forEach(([mid, mask]) => {
      const m = memberMap.get(mid);
      if (!m) return;
      attAoA.push([
        weekLabel,
        m.fullName,
        m.group,
        m.category,
        ...MEETINGS.map((mt) => (isAttending(mask, mt.bit) ? 'x' : '')),
      ]);
    });
  });
  const wsAtt = XLSX.utils.aoa_to_sheet(attAoA);
  wsAtt['!cols'] = [
    { wch: 30 },
    { wch: 24 },
    { wch: 10 },
    { wch: 14 },
    ...MEETINGS.map(() => ({ wch: 12 })),
  ];
  XLSX.utils.book_append_sheet(wb, wsAtt, 'Điểm danh');

  // Sheet 4: Chăm sóc (Thực hiện)
  const fuAoA: (string | number)[][] = [
    ['STT', 'Họ và tên', 'Tổ', 'Phân loại', 'Buổi vắng', 'Phương cách', 'Người phụ trách', 'Trạng thái', 'Ghi chú'],
    ...followups.map((f, i) => [
      i + 1,
      f.memberName,
      f.group,
      f.category,
      f.absentMeetings.join(', '),
      f.method,
      f.assignee,
      f.status === 'done' ? 'Đã hoàn thành' : 'Chưa thực hiện',
      f.note,
    ]),
  ];
  const wsFu = XLSX.utils.aoa_to_sheet(fuAoA);
  wsFu['!cols'] = [
    { wch: 6 },
    { wch: 24 },
    { wch: 10 },
    { wch: 14 },
    { wch: 26 },
    { wch: 28 },
    { wch: 20 },
    { wch: 16 },
    { wch: 24 },
  ];
  XLSX.utils.book_append_sheet(wb, wsFu, 'Chăm sóc');

  const safePeriod = report.periodTitle.replace(/[^a-zA-Z0-9\u00C0-\u024F\u1EA0-\u1EF9_-]/g, '-');
  XLSX.writeFile(wb, `DiemDanhTanPhu_${safePeriod}.xlsx`);
}
