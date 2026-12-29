import ExcelJS from 'exceljs';
import {
  AttendanceWeekDoc,
  createEmptyTargets,
  getChurchReportMembers,
  isAttending,
  isExcludedInactiveGroup,
  isInStudentDorm,
  isStarAuxiliaryMember,
  MEETINGS,
  Member,
  METRICS,
  TargetYearDoc,
} from '../types';
import { formatDateVN, getWeeksInMonth } from './dates';
import { buildAnalyticsSnapshot } from './statsAnalytics';
import { computeMonthlyTargetProgress } from './statistics';
import { compareGroupsNatural, compareMembersByGroupThenNameAZ } from './sort';
import { getMemberStatusForMonth, makeMonthKey } from './memberTurnover';
import {
  buildActiveMemberIdsInLastYear,
  classifyMemberActivityList,
} from './activityList';

const HEADER_FILL = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FF4F6D5A' } };
const SUBHEADER_FILL = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFE7E2D9' } };
const ALT_FILL = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFF7F5F0' } };
const BORDER_COLOR = { argb: 'FFD7D1C6' };
const THIN_BORDER = {
  top: { style: 'thin' as const, color: BORDER_COLOR },
  left: { style: 'thin' as const, color: BORDER_COLOR },
  bottom: { style: 'thin' as const, color: BORDER_COLOR },
  right: { style: 'thin' as const, color: BORDER_COLOR },
};

function styleTitleRow(sheet: ExcelJS.Worksheet, title: string, subtitle: string, colCount: number) {
  sheet.mergeCells(1, 1, 1, colCount);
  const titleCell = sheet.getCell(1, 1);
  titleCell.value = title;
  titleCell.font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FF143220' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  sheet.getRow(1).height = 28;

  sheet.mergeCells(2, 1, 2, colCount);
  const subCell = sheet.getCell(2, 1);
  subCell.value = subtitle;
  subCell.font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF4E5650' } };
  subCell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  sheet.getRow(2).height = 20;
}

function styleHeaderRow(row: ExcelJS.Row) {
  row.height = 26;
  row.eachCell((cell) => {
    cell.fill = HEADER_FILL;
    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = THIN_BORDER;
  });
}

async function downloadWorkbook(workbook: ExcelJS.Workbook, fileName: string): Promise<string> {
  const safeName = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return safeName;
}

/** Mục 2 — Xuất Excel Danh sách thành viên gồm 3 sheet: Tất cả thành viên, DS CHÍNH, DS PHỤ (theo quy tắc 12 tháng / 365 ngày). */
export async function exportMembersListExcel(params: {
  members: Member[];
  attendance?: Record<string, AttendanceWeekDoc>;
  year: number;
  month: number;
  workspaceLabel: string;
  workspaceSlug: string;
}): Promise<string> {
  const { members, attendance, year, month, workspaceLabel, workspaceSlug } = params;
  const monthKey = makeMonthKey(year, month);
  const eligible = [...members].sort(compareMembersByGroupThenNameAZ);
  const activeIds = attendance ? buildActiveMemberIdsInLastYear(attendance) : null;
  const isMainMember = (m: Member): boolean =>
    activeIds
      ? classifyMemberActivityList(m, activeIds) === 'main'
      : !isStarAuxiliaryMember(m);
  const mainList = eligible.filter((m) => isMainMember(m));
  const secondaryList = eligible.filter((m) => !isMainMember(m));

  const wb = new ExcelJS.Workbook();
  const buildMemberSheet = (
    sheetName: string,
    title: string,
    list: Member[],
    includeKindColumn: boolean
  ) => {
    const ws = wb.addWorksheet(sheetName);
    const headers = [
      'STT',
      'Họ và tên',
      'Tổ',
      ...(includeKindColumn ? ['Danh sách'] : []),
      'Phân loại',
      'Ở NSV',
      `Trạng thái T${month}/${year}`,
      'Ngày Báp-têm',
      'Số điện thoại',
      'Ghi chú',
    ];
    const currentCount = list.filter((m) => getMemberStatusForMonth(m, monthKey) !== 'left').length;
    const leftCount = list.length - currentCount;
    styleTitleRow(
      ws,
      `${title} — ${workspaceLabel.toUpperCase()}`,
      `Kỳ: Tháng ${month}/${year} · Hiện tại: ${currentCount} người · Rời đi: ${leftCount} · Tổng: ${list.length} · Quy tắc: 12 tháng (365 ngày) gần nhất · Ngày xuất: ${formatDateVN(new Date())}`,
      headers.length
    );

    const headerRow = ws.getRow(4);
    headerRow.values = headers;
    styleHeaderRow(headerRow);

    if (list.length === 0) {
      const emptyRow = ws.addRow(['—', 'Chưa có thành viên trong danh sách này.']);
      ws.mergeCells(emptyRow.number, 2, emptyRow.number, headers.length);
      emptyRow.getCell(2).font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF64748B' } };
      emptyRow.eachCell((cell) => {
        cell.border = THIN_BORDER;
      });
    } else {
      list.forEach((m, idx) => {
        const st = getMemberStatusForMonth(m, monthKey);
        const statusText =
          st === 'new_transfer' ? 'Mới vào' : st === 'left' ? 'Đã rời đi' : 'Đang sinh hoạt';
        const kindLabel = isMainMember(m) ? 'DS CHÍNH' : 'DS PHỤ';
        const row = ws.addRow([
          idx + 1,
          m.fullName,
          m.group || '',
          ...(includeKindColumn ? [kindLabel] : []),
          m.category || '',
          isInStudentDorm(m) ? 'Có' : '',
          statusText,
          m.baptismDate ? formatDateVN(m.baptismDate) : '',
          m.phone || '',
          m.note || '',
        ]);
        const nsvCol = includeKindColumn ? 6 : 5;
        const bapCol = includeKindColumn ? 8 : 7;
        row.eachCell((cell, colNumber) => {
          cell.font = { name: 'Arial', size: 10 };
          cell.border = THIN_BORDER;
          cell.alignment = {
            vertical: 'middle',
            horizontal:
              colNumber === 1 ||
              colNumber === nsvCol ||
              colNumber === bapCol ||
              (includeKindColumn && colNumber === 4)
                ? 'center'
                : 'left',
            wrapText: true,
          };
          if (idx % 2 === 1) cell.fill = ALT_FILL;
        });
      });
    }

    ws.columns = [
      { width: 7 },
      { width: 26 },
      { width: 12 },
      ...(includeKindColumn ? [{ width: 14 }] : []),
      { width: 16 },
      { width: 8 },
      { width: 18 },
      { width: 15 },
      { width: 16 },
      { width: 32 },
    ];
    ws.views = [{ state: 'frozen', ySplit: 4 }];
  };

  buildMemberSheet('Tất cả thành viên', 'DANH SÁCH TẤT CẢ THÀNH VIÊN', eligible, true);
  buildMemberSheet('DS CHÍNH', 'DANH SÁCH CHÍNH (CÓ ĐIỂM DANH TRONG 12 THÁNG)', mainList, false);
  buildMemberSheet('DS PHỤ', 'DANH SÁCH PHỤ (VẮNG TRÊN 12 THÁNG)', secondaryList, false);

  const mm = String(month).padStart(2, '0');
  return downloadWorkbook(wb, `DanhSachThanhVien_${workspaceSlug}_${year}-${mm}.xlsx`);
}

/** Mục 4 — Xuất Excel Báo cáo Thống kê gồm 3 sheet: Tuần, Tháng, Năm (KPI + bảng so sánh). */
export async function exportStatsSnapshotExcel(params: {
  members: Member[];
  attendance: Record<string, AttendanceWeekDoc>;
  targets: Record<number, TargetYearDoc>;
  selectedWeekKey: string;
  year: number;
  month: number;
  workspaceLabel: string;
  workspaceSlug: string;
}): Promise<string> {
  const { members, attendance, targets, selectedWeekKey, year, month, workspaceLabel, workspaceSlug } =
    params;
  const official = getChurchReportMembers(members);
  const wb = new ExcelJS.Workbook();

  const sheetConfigs: Array<{
    mode: 'week' | 'month' | 'year';
    sheetName: string;
    currentColLabel: string;
    yearGranularity: 'month' | 'quarter';
  }> = [
    { mode: 'week', sheetName: 'Thống kê tuần', currentColLabel: 'Tuần này', yearGranularity: 'quarter' },
    { mode: 'month', sheetName: 'Thống kê tháng', currentColLabel: 'TB tháng này', yearGranularity: 'quarter' },
    { mode: 'year', sheetName: 'Thống kê năm', currentColLabel: 'TB năm nay', yearGranularity: 'month' },
  ];

  sheetConfigs.forEach(({ mode, sheetName, currentColLabel, yearGranularity }) => {
    const snapshot = buildAnalyticsSnapshot({
      mode,
      selectedWeekKey,
      selectedYear: year,
      selectedMonth: month,
      yearGranularity,
      categoryFilter: 'ALL',
      groupFilter: 'ALL',
      members: official,
      attendance,
      targets,
    });

    const ws = wb.addWorksheet(sheetName);
    const cols = [
      'STT',
      'Hạng mục',
      ...snapshot.columns.map((c) => c.label),
      currentColLabel,
      `So với ${snapshot.prevPeriodLabel}`,
      'Chênh lệch',
      'Tỷ lệ (%)',
    ];

    styleTitleRow(
      ws,
      `BÁO CÁO ${sheetName.toUpperCase()} — ${workspaceLabel.toUpperCase()}`,
      `Kỳ: ${snapshot.periodLabel} (so với ${snapshot.prevPeriodLabel}) · Thành viên: ${snapshot.kpi.totalMembers} · Tuần có số liệu: ${snapshot.recordedWeeksCount} · Ngày xuất: ${formatDateVN(new Date())}`,
      cols.length
    );

    // KPI summary band
    const kpiRow = ws.getRow(4);
    kpiRow.values = [
      'KPI',
      'Tổng thành viên',
      snapshot.kpi.totalMembers,
      'Đi nhóm TB/tuần',
      snapshot.kpi.regularValue,
      'Báp-têm mới',
      snapshot.kpi.baptismsInPeriod,
      'Bàn-Chúa TB',
      snapshot.kpi.lordsTableValue,
    ];
    kpiRow.height = 24;
    kpiRow.eachCell((cell) => {
      cell.fill = SUBHEADER_FILL;
      cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF1C1F1C' } };
      cell.border = THIN_BORDER;
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    });

    const headerRow = ws.getRow(6);
    headerRow.values = cols;
    styleHeaderRow(headerRow);

    snapshot.rows.forEach((r, idx) => {
      const row = ws.addRow([
        idx + 1,
        r.label,
        ...r.cells.map((v) => (v === null ? '' : v)),
        r.currentValue,
        r.previousValue,
        r.delta.diff,
        `${r.delta.percent}%`,
      ]);
      row.eachCell((cell, colNumber) => {
        cell.font = { name: 'Arial', size: 10, bold: colNumber === 2 };
        cell.border = THIN_BORDER;
        cell.alignment = {
          vertical: 'middle',
          horizontal: colNumber === 2 ? 'left' : 'center',
          wrapText: true,
        };
        if (idx % 2 === 1) cell.fill = ALT_FILL;
      });
    });

    ws.columns = [
      { width: 7 },
      { width: 24 },
      ...snapshot.columns.map(() => ({ width: 12 })),
      { width: 14 },
      { width: 18 },
      { width: 12 },
      { width: 12 },
    ];
    ws.views = [{ state: 'frozen', ySplit: 6 }];
  });

  const mm = String(month).padStart(2, '0');
  return downloadWorkbook(wb, `BaoCaoThongKe_${workspaceSlug}_${year}-${mm}.xlsx`);
}

/** Mục 5 — Xuất Excel 1 sheet: NSV + SV (tổng hợp hạng mục theo đuổi + danh sách chi tiết kèm ghi chú NSV). */
export async function exportStudentAttendanceExcel(params: {
  members: Member[];
  attendance: Record<string, AttendanceWeekDoc>;
  year: number;
  month: number;
  workspaceLabel: string;
  workspaceSlug: string;
}): Promise<string> {
  const { members, attendance, year, month, workspaceLabel, workspaceSlug } = params;
  const monthKey = makeMonthKey(year, month);
  const official = getChurchReportMembers(members)
    .filter(
      (m) =>
        m.isActive !== false &&
        getMemberStatusForMonth(m, monthKey) !== 'left'
    )
    .sort(compareMembersByGroupThenNameAZ);
  const weeks = getWeeksInMonth(year, month);

  const isSvCat = (m: Member) => /^SV[1-6]$/i.test((m.category || '').trim());
  const groupsSpec = [
    { name: 'NSV + SV', includeDormCol: true, list: official.filter((m) => isInStudentDorm(m) || isSvCat(m)) },
  ];

  const wb = new ExcelJS.Workbook();
  groupsSpec.forEach(({ name, includeDormCol, list }) => {
    const ws = wb.addWorksheet(name);
    const detailCols = [
      'STT',
      'Họ và tên',
      'Tổ',
      'Phân loại',
      ...(includeDormCol ? ['Ở NSV'] : []),
      'Báp-têm',
      ...MEETINGS.map((m) => m.label),
      'Tổng lượt',
    ];
    const summaryCols = [
      'STT',
      'Hạng mục theo đuổi',
      ...weeks.map((w, i) => `Tuần ${i + 1} (${formatDateVN(w.startDate)})`),
      'TB/tuần',
      'Tổng lượt',
    ];
    const totalCols = Math.max(detailCols.length, summaryCols.length);

    styleTitleRow(
      ws,
      `${name.toUpperCase()} — ${workspaceLabel.toUpperCase()}`,
      `Tháng ${month}/${year} · Tổng đối tượng: ${list.length} người · Ngày xuất: ${formatDateVN(new Date())}`,
      totalCols
    );

    // Section I: Summary of 7 meetings by week
    const secIRow = ws.getRow(4);
    ws.mergeCells(4, 1, 4, summaryCols.length);
    secIRow.getCell(1).value = `I. TỔNG HỢP CÁC HẠNG MỤC THEO ĐUỔI — THÁNG ${month}/${year}`;
    secIRow.getCell(1).font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FF143220' } };
    secIRow.getCell(1).fill = SUBHEADER_FILL;
    secIRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };
    secIRow.height = 22;

    const summaryHeader = ws.getRow(5);
    summaryHeader.values = summaryCols;
    styleHeaderRow(summaryHeader);

    const idSet = new Set(list.map((m) => m.id));
    MEETINGS.forEach((mt, idx) => {
      const counts = weeks.map((w) => {
        const recs = attendance[w.weekKey]?.records;
        if (!recs) return null;
        let c = 0;
        idSet.forEach((id) => {
          if (isAttending(recs[id], mt.bit)) c += 1;
        });
        return c;
      });
      const valid = counts.filter((x): x is number => x !== null);
      const total = valid.reduce((s, v) => s + v, 0);
      const avg = valid.length > 0 ? Math.round((total / valid.length) * 10) / 10 : 0;

      const row = ws.addRow([
        idx + 1,
        mt.label,
        ...counts.map((c) => (c === null ? '' : c)),
        avg,
        total,
      ]);
      row.eachCell((cell, colNumber) => {
        cell.font = { name: 'Arial', size: 10, bold: colNumber === 2 };
        cell.border = THIN_BORDER;
        cell.alignment = {
          vertical: 'middle',
          horizontal: colNumber === 2 ? 'left' : 'center',
        };
        if (idx % 2 === 1) cell.fill = ALT_FILL;
      });
    });

    // Blank spacer
    ws.addRow([]);

    // Section II: Detailed member list & individual 7-meeting attendance
    const secIIIdx = ws.lastRow ? ws.lastRow.number + 1 : 14;
    const secIIRow = ws.getRow(secIIIdx);
    ws.mergeCells(secIIIdx, 1, secIIIdx, detailCols.length);
    secIIRow.getCell(1).value = `II. DANH SÁCH ${name.toUpperCase()} (${list.length} người) & SỐ LIỆU THỰC HIỆN`;
    secIIRow.getCell(1).font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FF143220' } };
    secIIRow.getCell(1).fill = SUBHEADER_FILL;
    secIIRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };
    secIIRow.height = 22;

    const detailHeader = ws.getRow(secIIIdx + 1);
    detailHeader.values = detailCols;
    styleHeaderRow(detailHeader);

    const fixedColCount = includeDormCol ? 6 : 5;
    if (list.length === 0) {
      const emptyRow = ws.addRow(['—', `Chưa có thành viên trong nhóm ${name}.`]);
      ws.mergeCells(emptyRow.number, 2, emptyRow.number, detailCols.length);
      emptyRow.getCell(2).font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF64748B' } };
      emptyRow.eachCell((cell) => {
        cell.border = THIN_BORDER;
      });
    } else {
      const activeWeekDocs = weeks
        .map((w) => attendance[w.weekKey])
        .filter((doc): doc is AttendanceWeekDoc => Boolean(doc && doc.records && Object.keys(doc.records).length > 0));

      const meetingGrandTotals = MEETINGS.map(() => 0);
      let overallGrandTotal = 0;

      list.forEach((m, idx) => {
        let memberTotal = 0;
        const perMeeting = MEETINGS.map((mt, mIdx) => {
          let count = 0;
          activeWeekDocs.forEach((doc) => {
            if (isAttending(doc.records[m.id], mt.bit)) {
              count += 1;
            }
          });
          memberTotal += count;
          meetingGrandTotals[mIdx] += count;
          return count;
        });
        overallGrandTotal += memberTotal;

        const row = ws.addRow([
          idx + 1,
          m.fullName,
          m.group || '',
          m.category || '',
          ...(includeDormCol ? [isInStudentDorm(m) ? 'Có' : ''] : []),
          m.baptismDate ? formatDateVN(m.baptismDate) : '—',
          ...perMeeting,
          memberTotal,
        ]);
        row.eachCell((cell, colNumber) => {
          cell.font = {
            name: 'Arial',
            size: 10,
            bold: colNumber === 2 || colNumber === detailCols.length,
          };
          cell.border = THIN_BORDER;
          cell.alignment = {
            vertical: 'middle',
            horizontal: colNumber === 2 ? 'left' : 'center',
            wrapText: colNumber === 2,
          };
          if (idx % 2 === 1) cell.fill = ALT_FILL;
        });
      });

      const totalRow = ws.addRow([
        '',
        `Tổng cộng (${list.length} người)`,
        ...Array(fixedColCount - 2).fill(''),
        ...meetingGrandTotals,
        overallGrandTotal,
      ]);
      ws.mergeCells(totalRow.number, 1, totalRow.number, fixedColCount);
      totalRow.eachCell((cell, colNumber) => {
        cell.fill = SUBHEADER_FILL;
        cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF143220' } };
        cell.border = THIN_BORDER;
        cell.alignment = {
          vertical: 'middle',
          horizontal: colNumber <= fixedColCount ? 'right' : 'center',
        };
      });
    }

    ws.columns = [
      { width: 7 },
      { width: 26 },
      { width: 12 },
      { width: 14 },
      ...(includeDormCol ? [{ width: 10 }] : []),
      { width: 14 },
      ...MEETINGS.map(() => ({ width: 14 })),
      { width: 12 },
    ];
  });

  const mm = String(month).padStart(2, '0');
  return downloadWorkbook(wb, `SinhVienPhongNhom_${workspaceSlug}_${year}-${mm}.xlsx`);
}

/** Mục 6 — Xuất Excel Mục tiêu năm & thực hiện TB cả phòng nhóm. */
export async function exportTargetsYearExcel(params: {
  targets: Record<number, TargetYearDoc>;
  members: Member[];
  attendance: Record<string, AttendanceWeekDoc>;
  year: number;
  workspaceLabel: string;
  workspaceSlug: string;
}): Promise<string> {
  const { targets, members, attendance, year, workspaceLabel, workspaceSlug } = params;
  const official = getChurchReportMembers(members);
  const yearDoc = targets[year] ?? createEmptyTargets(year);
  const progress = computeMonthlyTargetProgress({
    year,
    members: official,
    attendance,
    targetDoc: yearDoc,
  });
  const targetMetrics = METRICS.filter((m) => m.key !== 'newBelievers');

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`Mục tiêu ${year}`);
  const cols = [
    'STT',
    'Hạng mục',
    `MT Năm ${year}`,
    'MT Tháng',
    'MT Tuần',
    'Thực hiện TB',
    'Tỷ lệ đạt (%)',
  ];

  styleTitleRow(
    ws,
    `BẢNG MỤC TIÊU NĂM ${year} — ${workspaceLabel.toUpperCase()}`,
    `Số tuần đã ghi nhận: ${progress.weeksCounted} · Ngày xuất: ${formatDateVN(new Date())}`,
    cols.length
  );

  const headerRow = ws.getRow(4);
  headerRow.values = cols;
  styleHeaderRow(headerRow);

  targetMetrics.forEach((m, idx) => {
    const pair = yearDoc.items[m.key] ?? { annual: 0, monthly: 0, weekly: 0 };
    const prog = progress.rows.find((it) => it.metricKey === m.key);
    const actual = prog?.actualMonthlyAvg ?? 0;
    const baseTarget = pair.monthly > 0 ? pair.monthly : pair.annual > 0 ? pair.annual : 0;
    const pct = baseTarget > 0 ? `${Math.round((actual / baseTarget) * 100)}%` : '—';

    const row = ws.addRow([
      idx + 1,
      m.label,
      Math.round(pair.annual || 0),
      Math.round(pair.monthly || 0),
      Math.round(pair.weekly || 0),
      actual,
      pct,
    ]);
    row.eachCell((cell, colNumber) => {
      cell.font = { name: 'Arial', size: 10, bold: colNumber === 2 };
      cell.border = THIN_BORDER;
      cell.alignment = {
        vertical: 'middle',
        horizontal: colNumber === 2 ? 'left' : 'center',
      };
      if (idx % 2 === 1) cell.fill = ALT_FILL;
    });
  });

  ws.columns = [
    { width: 7 },
    { width: 26 },
    { width: 14 },
    { width: 13 },
    { width: 13 },
    { width: 15 },
    { width: 15 },
  ];
  ws.views = [{ state: 'frozen', ySplit: 4 }];

  return downloadWorkbook(wb, `MucTieuNam_${workspaceSlug}_${year}.xlsx`);
}

export interface GroupDetailTargetRow {
  metricKey: string;
  label: string;
  weeklyTarget: number;
  monthlyTarget: number;
  annualTarget: number;
  actualMonthlyAvg: number;
  monthlyPercent: number | null;
  annualPercent: number | null;
}

export interface GroupDetailExportSection {
  groupName: string;
  members: Member[];
  nsvCount: number;
  targetRows: GroupDetailTargetRow[];
  monthsSampled: number;
}

function sanitizeSheetName(raw: string, usedNames: Set<string>): string {
  const cleaned = raw
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31) || 'To';
  let candidate = cleaned;
  let counter = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const suffix = ` (${counter})`;
    candidate = `${cleaned.slice(0, 31 - suffix.length)}${suffix}`;
    counter++;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

/** Xây dựng dữ liệu chi tiết từng tổ (danh sách thành viên + mục tiêu & thực hiện) dùng chung cho cả Excel và PDF (mục 7). */
export function buildGroupDetailExportData(params: {
  targets: Record<number, TargetYearDoc>;
  members: Member[];
  attendance: Record<string, AttendanceWeekDoc>;
  year: number;
}): GroupDetailExportSection[] {
  const { targets, members, attendance, year } = params;
  const official = getChurchReportMembers(members);
  const yearDoc = targets[year] ?? createEmptyTargets(year);
  const groupSet = new Set<string>();
  official.forEach((m) => {
    const g = (m.group || '').trim();
    if (g && !isExcludedInactiveGroup(g)) groupSet.add(g);
  });
  Object.keys(yearDoc.groupTargets ?? {}).forEach((g) => {
    if (g && !isExcludedInactiveGroup(g)) groupSet.add(g);
  });
  const activeGroups = Array.from(groupSet).sort(compareGroupsNatural);
  const targetMetrics = METRICS.filter((m) => m.key !== 'newBelievers');

  return activeGroups.map((groupName) => {
    const groupMembers = official
      .filter((m) => (m.group || '').trim() === groupName)
      .sort(compareMembersByGroupThenNameAZ);
    const nsvCount = groupMembers.filter((m) => isInStudentDorm(m)).length;
    const rawGroupTargets = yearDoc.groupTargets?.[groupName] ?? {};

    const groupTargetDoc = createEmptyTargets(year);
    METRICS.forEach((m) => {
      const entry = rawGroupTargets[m.key];
      groupTargetDoc.items[m.key] = {
        weekly: Math.round(entry?.weekly ?? 0),
        monthly: Math.round(entry?.monthly ?? 0),
        annual: Math.round(entry?.annual ?? 0),
      };
    });

    const progress = computeMonthlyTargetProgress({
      year,
      members: groupMembers,
      attendance,
      targetDoc: groupTargetDoc,
    });
    const rowByKey = new Map(progress.rows.map((r) => [r.metricKey, r]));

    const targetRows: GroupDetailTargetRow[] = targetMetrics.map((m) => {
      const entry = rawGroupTargets[m.key];
      const progRow = rowByKey.get(m.key);
      return {
        metricKey: m.key,
        label: m.label,
        weeklyTarget: Math.round(entry?.weekly ?? 0),
        monthlyTarget: Math.round(entry?.monthly ?? 0),
        annualTarget: Math.round(entry?.annual ?? 0),
        actualMonthlyAvg: progRow?.actualMonthlyAvg ?? 0,
        monthlyPercent: progRow?.monthlyPercent ?? null,
        annualPercent: progRow?.annualPercent ?? null,
      };
    });

    return {
      groupName,
      members: groupMembers,
      nsvCount,
      targetRows,
      monthsSampled: progress.activeMonths.length,
    };
  });
}

/** Mục 7 — Xuất Excel chi tiết các tổ nhỏ và mục tiêu (1 sheet tổng hợp + mỗi tổ 1 sheet riêng). */
export async function exportTargetsGroupExcel(params: {
  targets: Record<number, TargetYearDoc>;
  members: Member[];
  attendance?: Record<string, AttendanceWeekDoc>;
  year: number;
  workspaceLabel: string;
  workspaceSlug: string;
}): Promise<string> {
  const { targets, members, attendance = {}, year, workspaceLabel, workspaceSlug } = params;
  const sections = buildGroupDetailExportData({ targets, members, attendance, year });
  const targetMetrics = METRICS.filter((m) => m.key !== 'newBelievers');

  const wb = new ExcelJS.Workbook();
  const usedNames = new Set<string>();

  // Sheet 1: Tổng hợp các Tổ
  const summaryName = sanitizeSheetName('Tổng hợp các Tổ', usedNames);
  const summaryWs = wb.addWorksheet(summaryName);
  const summaryCols = [
    'STT',
    'Tổ',
    'Số TV',
    'NSV',
    ...targetMetrics.map((m) => `${m.label} (MT tháng)`),
  ];
  styleTitleRow(
    summaryWs,
    `TỔNG HỢP CÁC TỔ NHỎ VÀ MỤC TIÊU — ${workspaceLabel.toUpperCase()}`,
    `Năm ${year} · Gồm ${sections.length} tổ · Ngày xuất: ${formatDateVN(new Date())}`,
    summaryCols.length
  );

  const summaryHeaderRow = summaryWs.getRow(4);
  summaryHeaderRow.values = summaryCols;
  styleHeaderRow(summaryHeaderRow);

  sections.forEach((sec, idx) => {
    const metricTargets = targetMetrics.map((m) => {
      const r = sec.targetRows.find((tr) => tr.metricKey === m.key);
      return r ? r.monthlyTarget : 0;
    });
    const row = summaryWs.addRow([
      idx + 1,
      sec.groupName,
      sec.members.length,
      sec.nsvCount,
      ...metricTargets,
    ]);
    row.eachCell((cell, colNumber) => {
      cell.font = { name: 'Arial', size: 10, bold: colNumber === 2 };
      cell.border = THIN_BORDER;
      cell.alignment = {
        vertical: 'middle',
        horizontal: colNumber === 2 ? 'left' : 'center',
      };
      if (idx % 2 === 1) cell.fill = ALT_FILL;
    });
  });

  summaryWs.columns = [
    { width: 7 },
    { width: 20 },
    { width: 10 },
    { width: 10 },
    ...targetMetrics.map(() => ({ width: 16 })),
  ];
  summaryWs.views = [{ state: 'frozen', ySplit: 4 }];

  // Per-group sheets (1 sheet per group)
  sections.forEach((sec) => {
    const sheetName = sanitizeSheetName(sec.groupName, usedNames);
    const ws = wb.addWorksheet(sheetName);
    const totalCols = 7;

    styleTitleRow(
      ws,
      `CHI TIẾT ${sec.groupName.toUpperCase()} — ${workspaceLabel.toUpperCase()}`,
      `Năm ${year} · Thành viên: ${sec.members.length} (NSV: ${sec.nsvCount}) · Ngày xuất: ${formatDateVN(new Date())}`,
      totalCols
    );

    // Section A: Targets & Performance
    const secATitle = ws.getRow(4);
    ws.mergeCells(4, 1, 4, totalCols);
    secATitle.getCell(1).value = `I. MỤC TIÊU & THỰC HIỆN — ${sec.groupName.toUpperCase()} (${year})`;
    secATitle.getCell(1).font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FF143220' } };
    secATitle.getCell(1).fill = SUBHEADER_FILL;
    secATitle.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };
    secATitle.height = 22;

    const targetHeader = ws.getRow(5);
    targetHeader.values = [
      'STT',
      'Hạng mục',
      'MT Tuần',
      'MT Tháng',
      'MT Năm',
      'TB Thực hiện/tháng',
      'Tỷ lệ đạt (Tháng)',
    ];
    styleHeaderRow(targetHeader);

    sec.targetRows.forEach((tr, idx) => {
      const pctText = tr.monthlyPercent !== null ? `${tr.monthlyPercent}%` : '—';
      const row = ws.addRow([
        idx + 1,
        tr.label,
        tr.weeklyTarget,
        tr.monthlyTarget,
        tr.annualTarget,
        tr.actualMonthlyAvg,
        pctText,
      ]);
      row.eachCell((cell, colNumber) => {
        cell.font = { name: 'Arial', size: 10, bold: colNumber === 2 || colNumber === 7 };
        cell.border = THIN_BORDER;
        cell.alignment = {
          vertical: 'middle',
          horizontal: colNumber === 2 ? 'left' : 'center',
        };
        if (idx % 2 === 1) cell.fill = ALT_FILL;
      });
    });

    // Blank spacer
    ws.addRow([]);

    // Section B: Member list
    const memberSectionRowIdx = ws.lastRow ? ws.lastRow.number + 1 : 17;
    const secBTitle = ws.getRow(memberSectionRowIdx);
    ws.mergeCells(memberSectionRowIdx, 1, memberSectionRowIdx, totalCols);
    secBTitle.getCell(1).value = `II. DANH SÁCH THÀNH VIÊN — ${sec.groupName.toUpperCase()} (${sec.members.length} người)`;
    secBTitle.getCell(1).font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FF143220' } };
    secBTitle.getCell(1).fill = SUBHEADER_FILL;
    secBTitle.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };
    secBTitle.height = 22;

    const memberHeader = ws.getRow(memberSectionRowIdx + 1);
    memberHeader.values = [
      'STT',
      'Họ và tên',
      'Phân loại',
      'NSV',
      'Ngày Báp-têm',
      'Số điện thoại',
      'Ghi chú',
    ];
    styleHeaderRow(memberHeader);

    if (sec.members.length === 0) {
      const emptyRow = ws.addRow(['—', 'Chưa có thành viên chính thức trong tổ này.', '', '', '', '', '']);
      ws.mergeCells(emptyRow.number, 2, emptyRow.number, totalCols);
      emptyRow.getCell(2).font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF64748B' } };
      emptyRow.eachCell((cell) => {
        cell.border = THIN_BORDER;
      });
    } else {
      sec.members.forEach((m, idx) => {
        const row = ws.addRow([
          idx + 1,
          m.fullName,
          m.category || '',
          isInStudentDorm(m) ? 'Có' : '',
          m.baptismDate ? formatDateVN(m.baptismDate) : '',
          m.phone || '',
          m.note || '',
        ]);
        row.eachCell((cell, colNumber) => {
          cell.font = { name: 'Arial', size: 10, bold: colNumber === 2 };
          cell.border = THIN_BORDER;
          cell.alignment = {
            vertical: 'middle',
            horizontal: colNumber === 2 || colNumber === 7 ? 'left' : 'center',
            wrapText: colNumber === 2 || colNumber === 7,
          };
          if (idx % 2 === 1) cell.fill = ALT_FILL;
        });
      });
    }

    ws.columns = [
      { width: 7 },
      { width: 28 },
      { width: 15 },
      { width: 11 },
      { width: 14 },
      { width: 16 },
      { width: 28 },
    ];
  });

  return downloadWorkbook(wb, `ChiTietCacToVaMucTieu_${workspaceSlug}_${year}.xlsx`);
}
