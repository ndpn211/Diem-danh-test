import ExcelJS from 'exceljs';
import {
  AttendanceWeekDoc,
  createEmptyTargets,
  getChurchReportMembers,
  isAttending,
  isExcludedInactiveGroup,
  isInStudentDorm,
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

/** Mục 2 — Xuất Excel Danh sách thành viên (chỉ gồm thành viên chính thức gửi Hội Thánh). */
export async function exportMembersListExcel(params: {
  members: Member[];
  year: number;
  month: number;
  workspaceLabel: string;
  workspaceSlug: string;
}): Promise<string> {
  const { members, year, month, workspaceLabel, workspaceSlug } = params;
  const monthKey = makeMonthKey(year, month);
  const official = getChurchReportMembers(members)
    .filter((m) => !isExcludedInactiveGroup(m.group))
    .sort(compareMembersByGroupThenNameAZ);

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Danh sách thành viên');
  const headers = [
    'STT',
    'Họ và tên',
    'Tổ',
    'Phân loại',
    'NSV',
    `Trạng thái T${month}/${year}`,
    'Ngày Báp-têm',
    'Số điện thoại',
    'Ghi chú',
  ];
  styleTitleRow(
    ws,
    `DANH SÁCH THÀNH VIÊN — ${workspaceLabel.toUpperCase()}`,
    `Kỳ: Tháng ${month}/${year} · Tổng: ${official.length} thành viên · Ngày xuất: ${formatDateVN(new Date())}`,
    headers.length
  );

  const headerRow = ws.getRow(4);
  headerRow.values = headers;
  styleHeaderRow(headerRow);

  official.forEach((m, idx) => {
    const st = getMemberStatusForMonth(m, monthKey);
    const statusText =
      st === 'new_transfer' ? 'Mới vào' : st === 'left' ? 'Đã rời đi' : 'Đang sinh hoạt';
    const row = ws.addRow([
      idx + 1,
      m.fullName,
      m.group || '',
      m.category || '',
      isInStudentDorm(m) ? 'Có' : '',
      statusText,
      m.baptismDate ? formatDateVN(m.baptismDate) : '',
      m.phone || '',
      m.note || '',
    ]);
    row.eachCell((cell, colNumber) => {
      cell.font = { name: 'Arial', size: 10 };
      cell.border = THIN_BORDER;
      cell.alignment = {
        vertical: 'middle',
        horizontal: colNumber === 1 || colNumber === 5 || colNumber === 7 ? 'center' : 'left',
        wrapText: true,
      };
      if (idx % 2 === 1) cell.fill = ALT_FILL;
    });
  });

  ws.columns = [
    { width: 7 },
    { width: 26 },
    { width: 12 },
    { width: 16 },
    { width: 8 },
    { width: 18 },
    { width: 15 },
    { width: 16 },
    { width: 32 },
  ];
  ws.views = [{ state: 'frozen', ySplit: 4 }];

  const mm = String(month).padStart(2, '0');
  return downloadWorkbook(wb, `DanhSachThanhVien_${workspaceSlug}_${year}-${mm}.xlsx`);
}

/** Mục 4 — Xuất Excel Báo cáo Thống kê (KPI + bảng so sánh kỳ đang chọn). */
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
  const snapshot = buildAnalyticsSnapshot({
    mode: 'month',
    selectedWeekKey,
    selectedYear: year,
    selectedMonth: month,
    yearGranularity: 'quarter',
    categoryFilter: 'ALL',
    groupFilter: 'ALL',
    members: official,
    attendance,
    targets,
  });

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Thống kê tháng');
  const cols = [
    'STT',
    'Hạng mục',
    ...snapshot.columns.map((c) => c.label),
    'TB tháng này',
    `TB ${snapshot.prevPeriodLabel}`,
    'Chênh lệch',
    'Tỷ lệ (%)',
  ];

  styleTitleRow(
    ws,
    `BÁO CÁO THỐNG KÊ — ${workspaceLabel.toUpperCase()}`,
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
    ...snapshot.columns.map(() => ({ width: 13 })),
    { width: 14 },
    { width: 16 },
    { width: 12 },
    { width: 12 },
  ];
  ws.views = [{ state: 'frozen', ySplit: 6 }];

  const mm = String(month).padStart(2, '0');
  return downloadWorkbook(wb, `BaoCaoThongKe_${workspaceSlug}_${year}-${mm}.xlsx`);
}

/** Mục 5 — Xuất Excel chuyên cần NSV / Sinh viên ngoài / Cả hai. */
export async function exportStudentAttendanceExcel(params: {
  members: Member[];
  attendance: Record<string, AttendanceWeekDoc>;
  year: number;
  month: number;
  workspaceLabel: string;
  workspaceSlug: string;
}): Promise<string> {
  const { members, attendance, year, month, workspaceLabel, workspaceSlug } = params;
  const official = getChurchReportMembers(members).filter(
    (m) => m.isActive !== false && !isExcludedInactiveGroup(m.group)
  );
  const weeks = getWeeksInMonth(year, month);

  const isSvCat = (m: Member) => /^SV[1-6]$/i.test((m.category || '').trim());
  const groupsSpec = [
    { name: 'Chỉ NSV', list: official.filter((m) => isInStudentDorm(m)) },
    { name: 'SV ngoài', list: official.filter((m) => isSvCat(m) && !isInStudentDorm(m)) },
    { name: 'NSV + SV', list: official.filter((m) => isInStudentDorm(m) || isSvCat(m)) },
  ];

  const wb = new ExcelJS.Workbook();
  groupsSpec.forEach(({ name, list }) => {
    const ws = wb.addWorksheet(name);
    const cols = ['STT', 'Hạng mục', ...weeks.map((w, i) => `Tuần ${i + 1} (${formatDateVN(w.startDate)})`), 'TB/tuần', 'Tổng lượt'];
    styleTitleRow(
      ws,
      `CHUYÊN CẦN ${name.toUpperCase()} — ${workspaceLabel.toUpperCase()}`,
      `Tháng ${month}/${year} · Tổng đối tượng: ${list.length} người · Ngày xuất: ${formatDateVN(new Date())}`,
      cols.length
    );

    const headerRow = ws.getRow(4);
    headerRow.values = cols;
    styleHeaderRow(headerRow);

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

    ws.columns = [
      { width: 7 },
      { width: 22 },
      ...weeks.map(() => ({ width: 16 })),
      { width: 12 },
      { width: 12 },
    ];
    ws.views = [{ state: 'frozen', ySplit: 4 }];
  });

  const mm = String(month).padStart(2, '0');
  return downloadWorkbook(wb, `ChuyenCan_NSV_SV_${workspaceSlug}_${year}-${mm}.xlsx`);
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

/** Mục 7 — Xuất Excel chi tiết Mục tiêu theo từng Tổ (Tuần / Tháng / Năm). */
export async function exportTargetsGroupExcel(params: {
  targets: Record<number, TargetYearDoc>;
  members: Member[];
  year: number;
  workspaceLabel: string;
  workspaceSlug: string;
}): Promise<string> {
  const { targets, members, year, workspaceLabel, workspaceSlug } = params;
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

  const wb = new ExcelJS.Workbook();
  const periods: { field: 'weekly' | 'monthly' | 'annual'; label: string }[] = [
    { field: 'weekly', label: 'Tuần' },
    { field: 'monthly', label: 'Tháng' },
    { field: 'annual', label: 'Năm' },
  ];

  periods.forEach(({ field, label }) => {
    const ws = wb.addWorksheet(`Mục tiêu Tổ (${label})`);
    const cols = ['STT', 'Hạng mục', 'Mục tiêu gốc', 'Tổng các Tổ', ...activeGroups];
    styleTitleRow(
      ws,
      `MỤC TIÊU THEO TỪNG TỔ (${label.toUpperCase()}) — ${workspaceLabel.toUpperCase()}`,
      `Năm ${year} · Gồm ${activeGroups.length} tổ · Ngày xuất: ${formatDateVN(new Date())}`,
      cols.length
    );

    const headerRow = ws.getRow(4);
    headerRow.values = cols;
    styleHeaderRow(headerRow);

    targetMetrics.forEach((m, idx) => {
      const baseTarget = Math.round(yearDoc.items[m.key]?.[field] ?? 0);
      const groupVals = activeGroups.map((g) =>
        Math.round(yearDoc.groupTargets?.[g]?.[m.key]?.[field] ?? 0)
      );
      const groupSum = groupVals.reduce((s, v) => s + v, 0);

      const row = ws.addRow([idx + 1, m.label, baseTarget, groupSum, ...groupVals]);
      row.eachCell((cell, colNumber) => {
        cell.font = { name: 'Arial', size: 10, bold: colNumber === 2 || colNumber === 3 };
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
      { width: 25 },
      { width: 15 },
      { width: 15 },
      ...activeGroups.map(() => ({ width: 12 })),
    ];
    ws.views = [{ state: 'frozen', ySplit: 4 }];
  });

  return downloadWorkbook(wb, `MucTieuTo_${workspaceSlug}_${year}.xlsx`);
}
