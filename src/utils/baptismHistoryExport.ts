import ExcelJS from 'exceljs';
import { Member, MembershipStatus } from '../types';
import { formatDateVN, formatFullDateVN } from './dates';
import { getEmbeddedFontCSS } from './export';
import { getMemberStatusForMonth } from './memberTurnover';

export interface BaptismHistoryExportOptions {
  members: Member[];
  year: number;
  groupFilter: string; // 'ALL' or specific group name
  format: 'excel' | 'pdf';
  workspaceLabel?: string;
  workspaceSlug?: string;
  referenceMonthKey?: string;
}

const STATUS_LABELS: Record<MembershipStatus, string> = {
  active: 'Đang sinh hoạt',
  new_transfer: 'Mới chuyển vào',
  paused: 'Tạm ngưng',
  left: 'Rời đi / chuyển PN',
};

export function parseBaptismDateParts(
  rawInput: string | undefined | null
): { year: number; month: number; dateIso: string } | null {
  const raw = (rawInput || '').trim();
  if (!raw) return null;

  // 1. ISO full date: YYYY-MM-DD
  let m = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (y >= 1900 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return {
        year: y,
        month: mo,
        dateIso: `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      };
    }
    return null;
  }

  // 2. ISO month only: YYYY-MM or YYYY/MM
  m = raw.match(/^(\d{4})[-/](\d{1,2})$/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    if (y >= 1900 && y <= 2100 && mo >= 1 && mo <= 12) {
      return {
        year: y,
        month: mo,
        dateIso: `${y}-${String(mo).padStart(2, '0')}-01`,
      };
    }
    return null;
  }

  // 3. Slash/dash ISO full date: YYYY/MM/DD
  m = raw.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (y >= 1900 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return {
        year: y,
        month: mo,
        dateIso: `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      };
    }
    return null;
  }

  // 4. VN full date: DD/MM/YYYY or D-M-YYYY
  m = raw.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (m) {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    const y = Number(m[3]);
    if (y >= 1900 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return {
        year: y,
        month: mo,
        dateIso: `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      };
    }
    return null;
  }

  // 5. VN month/year: MM/YYYY or M-YYYY
  m = raw.match(/^(\d{1,2})[/\-.](\d{4})$/);
  if (m) {
    const mo = Number(m[1]);
    const y = Number(m[2]);
    if (y >= 1900 && y <= 2100 && mo >= 1 && mo <= 12) {
      return {
        year: y,
        month: mo,
        dateIso: `${y}-${String(mo).padStart(2, '0')}-01`,
      };
    }
    return null;
  }

  // 6. Year only: YYYY (unknown month -> month = 0)
  m = raw.match(/^(\d{4})$/);
  if (m) {
    const y = Number(m[1]);
    if (y >= 1900 && y <= 2100) {
      return { year: y, month: 0, dateIso: `${y}-00-00` };
    }
  }

  return null;
}

function formatMonthYearBT(dateIso: string, month: number): string {
  if (month === 0) {
    const y = (dateIso || '').slice(0, 4);
    return y ? `${y} (Chưa rõ tháng)` : 'Chưa rõ tháng';
  }
  const m = (dateIso || '').trim().match(/^(\d{4})-(\d{2})/);
  if (!m) return formatFullDateVN(dateIso);
  return `${m[2]}/${m[1]}`;
}

function getDisplayStatusLabel(m: Member, referenceMonthKey?: string): string {
  const status: MembershipStatus = referenceMonthKey
    ? getMemberStatusForMonth(m, referenceMonthKey)
    : m.membershipStatus ?? (m.isActive ? 'active' : 'left');
  return STATUS_LABELS[status] ?? 'Đang sinh hoạt';
}

export function getBaptizedMembersForYear(
  members: Member[],
  year: number,
  groupFilter: string
): { member: Member; month: number; dateIso: string }[] {
  const result: { member: Member; month: number; dateIso: string }[] = [];

  for (const m of members) {
    if (groupFilter !== 'ALL' && m.group !== groupFilter) continue;
    const parsed = parseBaptismDateParts(m.baptismDate);
    if (!parsed || parsed.year !== year) continue;
    result.push({ member: m, month: parsed.month, dateIso: parsed.dateIso });
  }

  result.sort((a, b) => {
    // Put known months T1..T12 in order, and unknown month (0) at the end
    const ma = a.month === 0 ? 13 : a.month;
    const mb = b.month === 0 ? 13 : b.month;
    if (ma !== mb) return ma - mb;
    const cmp = a.dateIso.localeCompare(b.dateIso);
    if (cmp !== 0) return cmp;
    return a.member.fullName.localeCompare(b.member.fullName, 'vi');
  });

  return result;
}

export function getMonthlyBaptismCounts(
  list: { month: number }[]
): number[] {
  const counts = Array(12).fill(0) as number[];
  for (const item of list) {
    if (item.month >= 1 && item.month <= 12) {
      counts[item.month - 1] += 1;
    }
  }
  return counts;
}

export function getUnknownMonthBaptismCount(list: { month: number }[]): number {
  return list.filter((item) => item.month === 0).length;
}

export async function exportBaptismHistoryExcel(
  options: BaptismHistoryExportOptions
): Promise<{ count: number; fileName: string }> {
  const {
    members,
    year,
    groupFilter,
    workspaceLabel = 'PN Tân Phú',
    workspaceSlug = 'PNTanPhu',
    referenceMonthKey,
  } = options;

  const list = getBaptizedMembersForYear(members, year, groupFilter);
  const monthlyCounts = getMonthlyBaptismCounts(list);
  const unknownMonthCount = getUnknownMonthBaptismCount(list);
  const groupLabel = groupFilter === 'ALL' ? 'Tất cả các tổ' : groupFilter;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Điểm Danh Hội Thánh';
  wb.created = new Date();

  const fontName = 'Arial';
  const borderThin: Partial<ExcelJS.Border> = {
    style: 'thin',
    color: { argb: 'FFCBD5E1' },
  };
  const cellBorder: Partial<ExcelJS.Borders> = {
    top: borderThin,
    left: borderThin,
    bottom: borderThin,
    right: borderThin,
  };

  // Sheet 1: Danh sách Báp-têm
  const ws = wb.addWorksheet(`BapTem_${year}`);
  ws.columns = [
    { width: 6 },  // STT
    { width: 28 }, // Họ và tên
    { width: 18 }, // Tháng/Năm BT
    { width: 14 }, // Tháng
    { width: 14 }, // Tổ
    { width: 15 }, // Phân loại
    { width: 20 }, // Trạng thái hiện tại
    { width: 15 }, // Điện thoại
    { width: 32 }, // Ghi chú
  ];

  ws.mergeCells('A1:I1');
  const titleCell = ws.getCell('A1');
  titleCell.value = `LỊCH SỬ BÁP-TÊM NĂM ${year} – ${workspaceLabel.toUpperCase()}`;
  titleCell.font = { name: fontName, size: 15, bold: true, color: { argb: 'FF1E3A5F' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 28;

  ws.mergeCells('A2:I2');
  const subCell = ws.getCell('A2');
  subCell.value = `Phạm vi: ${groupLabel} · Tổng cộng: ${list.length} người · Ngày xuất: ${formatDateVN(new Date())}`;
  subCell.font = { name: fontName, size: 10, italic: true, color: { argb: 'FF475569' } };
  subCell.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(2).height = 20;

  ws.addRow([]);

  const headers = [
    'STT',
    'Họ và tên',
    'Tháng/Năm BT',
    'Tháng',
    'Tổ',
    'Phân loại',
    'Trạng thái hiện tại',
    'Điện thoại',
    'Ghi chú',
  ];
  const headerRow = ws.addRow(headers);
  headerRow.height = 26;
  headerRow.eachCell((cell) => {
    cell.font = { name: fontName, size: 10.5, bold: true, color: { argb: 'FF0F172A' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2ECE5' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = cellBorder;
  });

  list.forEach((item, idx) => {
    const m = item.member;
    const row = ws.addRow([
      idx + 1,
      m.fullName,
      formatMonthYearBT(item.dateIso, item.month),
      item.month === 0 ? 'Chưa rõ tháng' : `T${item.month}`,
      m.group || 'Chưa phân tổ',
      m.category || '—',
      getDisplayStatusLabel(m, referenceMonthKey),
      m.phone || '',
      m.note || '',
    ]);
    row.height = 22;
    row.eachCell((cell, colNumber) => {
      cell.font = { name: fontName, size: 10, color: { argb: 'FF1E293B' } };
      cell.alignment = {
        horizontal: colNumber === 2 || colNumber === 9 ? 'left' : 'center',
        vertical: 'middle',
        wrapText: true,
      };
      cell.border = cellBorder;
      if (idx % 2 === 1) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
    });
  });

  // Total & monthly breakdown row
  ws.addRow([]);
  const totalRow = ws.addRow([
    '',
    `Tổng số người báp-têm năm ${year}: ${list.length}`,
    '',
    '',
    '',
    '',
    '',
    '',
    '',
  ]);
  ws.mergeCells(`B${totalRow.number}:I${totalRow.number}`);
  totalRow.getCell(2).font = { name: fontName, size: 11, bold: true, color: { argb: 'FF047857' } };
  totalRow.getCell(2).alignment = { horizontal: 'left', vertical: 'middle' };
  totalRow.height = 24;

  const breakdownParts = monthlyCounts.map((c, i) => `T${i + 1}: ${c}`);
  if (unknownMonthCount > 0) {
    breakdownParts.push(`Chưa rõ tháng: ${unknownMonthCount}`);
  }
  const breakdownLine = breakdownParts.join('  |  ');
  const breakdownRow = ws.addRow(['', `Phân bổ theo tháng: ${breakdownLine}`]);
  ws.mergeCells(`B${breakdownRow.number}:I${breakdownRow.number}`);
  breakdownRow.getCell(2).font = { name: fontName, size: 10, color: { argb: 'FF334155' } };
  breakdownRow.getCell(2).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
  breakdownRow.height = 22;

  // Sheet 2: Tổng hợp theo tháng
  const wsSum = wb.addWorksheet(`TongHop_T1_T12_${year}`);
  wsSum.columns = [{ width: 16 }, { width: 18 }, { width: 14 }];

  wsSum.mergeCells('A1:C1');
  const sumTitle = wsSum.getCell('A1');
  sumTitle.value = `TỔNG HỢP BÁP-TÊM THEO THÁNG (${year})`;
  sumTitle.font = { name: fontName, size: 13, bold: true, color: { argb: 'FF1E3A5F' } };
  sumTitle.alignment = { horizontal: 'center', vertical: 'middle' };
  wsSum.getRow(1).height = 26;

  const sumHeader = wsSum.addRow(['Tháng', 'Số lượng báp-têm', 'Tỷ lệ (%)']);
  sumHeader.height = 24;
  sumHeader.eachCell((cell) => {
    cell.font = { name: fontName, size: 10.5, bold: true, color: { argb: 'FF0F172A' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2ECE5' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = cellBorder;
  });

  monthlyCounts.forEach((cnt, idx) => {
    const pct = list.length > 0 ? Math.round((cnt / list.length) * 1000) / 10 : 0;
    const r = wsSum.addRow([`Tháng ${idx + 1}`, cnt, `${pct}%`]);
    r.height = 20;
    r.eachCell((cell) => {
      cell.font = { name: fontName, size: 10 };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = cellBorder;
    });
  });

  if (unknownMonthCount > 0) {
    const pct = list.length > 0 ? Math.round((unknownMonthCount / list.length) * 1000) / 10 : 0;
    const r = wsSum.addRow(['Chưa rõ tháng', unknownMonthCount, `${pct}%`]);
    r.height = 20;
    r.eachCell((cell) => {
      cell.font = { name: fontName, size: 10, italic: true, color: { argb: 'FF92400E' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = cellBorder;
    });
  }

  const sumTotal = wsSum.addRow([`Tổng năm ${year}`, list.length, list.length > 0 ? '100%' : '0%']);
  sumTotal.height = 24;
  sumTotal.eachCell((cell) => {
    cell.font = { name: fontName, size: 10.5, bold: true, color: { argb: 'FF047857' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = cellBorder;
  });

  const fileName = `LichSu_BapTem_${year}_${workspaceSlug}${groupFilter === 'ALL' ? '' : `_${groupFilter.replace(/\s+/g, '')}`}.xlsx`;
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return { count: list.length, fileName };
}

export async function exportBaptismHistoryPDF(
  options: BaptismHistoryExportOptions
): Promise<{ count: number; fileName: string }> {
  const {
    members,
    year,
    groupFilter,
    workspaceLabel = 'PN Tân Phú',
    workspaceSlug = 'PNTanPhu',
    referenceMonthKey,
  } = options;

  const list = getBaptizedMembersForYear(members, year, groupFilter);
  const monthlyCounts = getMonthlyBaptismCounts(list);
  const groupLabel = groupFilter === 'ALL' ? 'Tất cả các tổ' : groupFilter;

  const [{ toPng }, { jsPDF }, fontEmbedCSS] = await Promise.all([
    import('html-to-image'),
    import('jspdf'),
    getEmbeddedFontCSS(),
  ]);

  if (document.fonts) {
    await Promise.allSettled([
      document.fonts.load('400 11px "Be Vietnam Pro"'),
      document.fonts.load('600 11px "Be Vietnam Pro"'),
      document.fonts.load('700 11px "Be Vietnam Pro"'),
    ]);
    await document.fonts.ready;
  }

  const container = document.createElement('div');
  container.style.cssText =
    'position:fixed;left:-99999px;top:0;width:1123px;padding:24px 28px;background:#FFFFFF;color:#0F172A;font-family:"Be Vietnam Pro",system-ui,sans-serif;box-sizing:border-box;';

  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const rowsHtml = list
    .map((item, idx) => {
      const m = item.member;
      const bg = idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
      const cellBase =
        'padding:6px 6px;border:1px solid #CBD5E1;vertical-align:middle;line-height:1.35;box-sizing:border-box;';
      return `<tr style="background:${bg};">
        <td style="${cellBase}text-align:center;color:#475569;white-space:nowrap;">${idx + 1}</td>
        <td style="${cellBase}font-weight:600;color:#0F172A;word-break:break-word;">${esc(m.fullName)}</td>
        <td style="${cellBase}text-align:center;white-space:nowrap;font-variant-numeric:tabular-nums;">${esc(formatMonthYearBT(item.dateIso, item.month))}</td>
        <td style="${cellBase}text-align:center;font-weight:600;white-space:nowrap;">${item.month === 0 ? 'Chưa rõ' : `T${item.month}`}</td>
        <td style="${cellBase}text-align:center;white-space:nowrap;">${esc(m.group || 'Chưa phân tổ')}</td>
        <td style="${cellBase}text-align:center;white-space:nowrap;">${esc(m.category || '—')}</td>
        <td style="${cellBase}text-align:center;white-space:nowrap;">${esc(getDisplayStatusLabel(m, referenceMonthKey))}</td>
        <td style="${cellBase}text-align:center;white-space:nowrap;font-variant-numeric:tabular-nums;">${esc(m.phone || '—')}</td>
        <td style="${cellBase}font-size:9.5px;color:#334155;word-break:break-word;">${esc(m.note || '')}</td>
      </tr>`;
    })
    .join('');

  const monthlyCellsHtml = monthlyCounts
    .map(
      (c, i) =>
        `<td style="padding:5px 4px;border:1px solid #CBD5E1;text-align:center;font-size:10px;line-height:1.3;vertical-align:middle;">
          <div style="color:#64748B;font-size:9px;white-space:nowrap;">T${i + 1}</div>
          <div style="font-weight:700;color:${c > 0 ? '#047857' : '#94A3B8'};white-space:nowrap;">${c}</div>
        </td>`
    )
    .join('');

  const thBase =
    'padding:7px 6px;border:1px solid #CBD5E1;vertical-align:middle;line-height:1.3;white-space:nowrap;box-sizing:border-box;';

  container.innerHTML = `
    <div style="border-bottom:2px solid #4F6D5A;padding-bottom:10px;margin-bottom:12px;">
      <div style="font-size:18px;font-weight:700;color:#1E3A5F;line-height:1.35;">LỊCH SỬ BÁP-TÊM NĂM ${year} – ${esc(workspaceLabel.toUpperCase())}</div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px;font-size:10.5px;color:#475569;line-height:1.35;">
        <span style="white-space:nowrap;">Phạm vi: <strong>${esc(groupLabel)}</strong> · Tổng cộng: <strong>${list.length} người</strong> (bao gồm cả người đã chuyển PN / rời đi)</span>
        <span style="white-space:nowrap;">Ngày xuất: ${esc(formatDateVN(new Date()))}</span>
      </div>
    </div>
    <table style="width:100%;border-collapse:collapse;table-layout:fixed;font-size:10px;margin-bottom:14px;">
      <colgroup>
        <col style="width:38px;" />
        <col style="width:190px;" />
        <col style="width:88px;" />
        <col style="width:50px;" />
        <col style="width:82px;" />
        <col style="width:94px;" />
        <col style="width:138px;" />
        <col style="width:102px;" />
        <col />
      </colgroup>
      <thead>
        <tr style="background:#E2ECE5;color:#0F172A;">
          <th style="${thBase}text-align:center;">STT</th>
          <th style="${thBase}text-align:left;">Họ và tên</th>
          <th style="${thBase}text-align:center;">Tháng/Năm</th>
          <th style="${thBase}text-align:center;">Tháng</th>
          <th style="${thBase}text-align:center;">Tổ</th>
          <th style="${thBase}text-align:center;">Phân loại</th>
          <th style="${thBase}text-align:center;">Trạng thái hiện tại</th>
          <th style="${thBase}text-align:center;">Điện thoại</th>
          <th style="${thBase}text-align:left;">Ghi chú</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml || `<tr><td colspan="9" style="padding:18px;text-align:center;border:1px solid #CBD5E1;color:#64748B;">Không có thành viên nào có báp-têm trong năm ${year}.</td></tr>`}
      </tbody>
    </table>
    <div style="font-size:11px;font-weight:700;color:#047857;margin-bottom:6px;line-height:1.35;">
      Tổng kết năm ${year}: ${list.length} người báp-têm — Phân bổ theo tháng (T1 → T12)
    </div>
    <table style="width:100%;border-collapse:collapse;table-layout:fixed;">
      <tr>${monthlyCellsHtml}</tr>
    </table>
  `;

  document.body.appendChild(container);
  try {
    const imgData = await toPng(container, {
      cacheBust: true,
      pixelRatio: 2,
      backgroundColor: '#FFFFFF',
      ...(fontEmbedCSS ? { fontEmbedCSS } : {}),
    });
    const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const imgH = (container.scrollHeight * pageW) / container.scrollWidth;

    let remaining = imgH;
    let offsetY = 0;
    while (remaining > 0) {
      if (offsetY > 0) pdf.addPage();
      pdf.addImage(imgData, 'PNG', 0, -offsetY, pageW, imgH, undefined, 'FAST');
      remaining -= pageH;
      offsetY += pageH;
    }

    const fileName = `LichSu_BapTem_${year}_${workspaceSlug}${groupFilter === 'ALL' ? '' : `_${groupFilter.replace(/\s+/g, '')}`}.pdf`;
    pdf.save(fileName);
    return { count: list.length, fileName };
  } finally {
    document.body.removeChild(container);
  }
}
