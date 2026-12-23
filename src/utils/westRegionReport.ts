import ExcelJS from 'exceljs';
import { WorkspaceReportSnapshot } from '../services/dataService';
import { isAttending, MeetingKey, MEETINGS, Member, WorkspaceId } from '../types';
import {
  formatDateVN,
  getQuarterLabel,
  getQuarterMonths,
  getWeekInfoFromKey,
  getWeeksInMonth,
  getWeeksInYear,
  WeekInfo,
} from './dates';
import { buildTrendMetrics, TrendMetrics } from '../components/TrendSparkline';

export type WestRegionPeriodMode = 'month' | 'quarter' | 'year';
export type WestRegionScope = 'all' | 'students';

export const STUDENT_CATEGORIES = ['SV1', 'SV2', 'SV3', 'SV4', 'SV5', 'SV6'] as const;
export type StudentCategoryKey = (typeof STUDENT_CATEGORIES)[number];

export function isStudentMember(m: Member): boolean {
  const cat = (m.category || '').trim().toUpperCase();
  return /^SV[1-6]$/.test(cat);
}

export interface MeetingStatsBlock {
  meetingAverages: Record<MeetingKey, number>;
  meetingTotals: Record<MeetingKey, number>;
  weeksWithData: number;
  totalWeeksInPeriod: number;
  weeklyRows: Array<{
    weekKey: string;
    label: string;
    shortLabel: string;
    hasData: boolean;
    counts: Record<MeetingKey, number>;
  }>;
}

export interface StudentRoomSummary extends MeetingStatsBlock {
  workspaceId: WorkspaceId;
  workspaceName: string;
  totalStudents: number;
  activeStudents: number;
  inactiveStudents: number;
  baptismsInPeriod: number;
  byCategory: Record<StudentCategoryKey, number>;
}

export interface WorkspacePeriodSummary extends MeetingStatsBlock {
  workspaceId: WorkspaceId;
  workspaceName: string;
  totalMembers: number;
  activeMembers: number;
  inactiveMembers: number;
  baptismsInPeriod: number;
  students: StudentRoomSummary;
}

export interface WestRegionReportSummary {
  mode: WestRegionPeriodMode;
  year: number;
  month: number;
  quarter: 1 | 2 | 3 | 4;
  periodLabel: string;
  filePeriodSlug: string;
  rooms: WorkspacePeriodSummary[];
  combined: {
    totalMembers: number;
    activeMembers: number;
    inactiveMembers: number;
    baptismsInPeriod: number;
    meetingAverages: Record<MeetingKey, number>;
    meetingTotals: Record<MeetingKey, number>;
    meetingTrends: Record<MeetingKey, TrendMetrics>;
  };
  combinedStudents: {
    totalStudents: number;
    activeStudents: number;
    inactiveStudents: number;
    baptismsInPeriod: number;
    byCategory: Record<StudentCategoryKey, number>;
    meetingAverages: Record<MeetingKey, number>;
    meetingTotals: Record<MeetingKey, number>;
    meetingTrends: Record<MeetingKey, TrendMetrics>;
  };
  allWeekKeys: Array<{ weekKey: string; shortLabel: string; label: string }>;
}

function emptyMeetingRecord(): Record<MeetingKey, number> {
  return {
    prayer: 0,
    gospel: 0,
    homeMeeting: 0,
    smallGroup: 0,
    lordsTable: 0,
    prophesying: 0,
    lifeStudy: 0,
  };
}

function emptyStudentCategories(): Record<StudentCategoryKey, number> {
  return {
    SV1: 0,
    SV2: 0,
    SV3: 0,
    SV4: 0,
    SV5: 0,
    SV6: 0,
  };
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function isDateInPeriod(
  isoDate: string | undefined,
  mode: WestRegionPeriodMode,
  year: number,
  month: number,
  quarter: 1 | 2 | 3 | 4
): boolean {
  if (!isoDate) return false;
  const match = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return false;
  const y = Number(match[1]);
  const m = Number(match[2]);
  if (y !== year) return false;
  if (mode === 'year') return true;
  if (mode === 'quarter') return getQuarterMonths(quarter).includes(m);
  return m === month;
}

function getWeeksForPeriod(
  mode: WestRegionPeriodMode,
  year: number,
  month: number,
  quarter: 1 | 2 | 3 | 4
): WeekInfo[] {
  if (mode === 'month') return getWeeksInMonth(year, month);
  if (mode === 'year') return getWeeksInYear(year);
  const qMonths = new Set(getQuarterMonths(quarter));
  return getWeeksInYear(year).filter((w) => qMonths.has(w.month));
}

function computeMeetingStatsForMembers(
  attendance: WorkspaceReportSnapshot['attendance'],
  weeksInPeriod: WeekInfo[],
  allowedMemberIds?: Set<string>
): MeetingStatsBlock {
  const meetingTotals = emptyMeetingRecord();
  let weeksWithData = 0;

  const weeklyRows = weeksInPeriod.map((w) => {
    const attDoc = attendance[w.weekKey];
    const counts = emptyMeetingRecord();
    let weekHasAny = false;

    if (attDoc && attDoc.records) {
      Object.entries(attDoc.records).forEach(([memberId, mask]) => {
        if (allowedMemberIds && !allowedMemberIds.has(memberId)) return;
        const m = Number(mask) || 0;
        if (m <= 0) return;
        weekHasAny = true;
        for (const mt of MEETINGS) {
          if (isAttending(m, mt.bit)) {
            counts[mt.key] += 1;
          }
        }
      });
    }

    if (weekHasAny) {
      weeksWithData += 1;
      for (const mt of MEETINGS) {
        meetingTotals[mt.key] += counts[mt.key];
      }
    }

    return {
      weekKey: w.weekKey,
      label: w.label,
      shortLabel: w.shortLabel,
      hasData: weekHasAny,
      counts,
    };
  });

  const meetingAverages = emptyMeetingRecord();
  for (const mt of MEETINGS) {
    meetingAverages[mt.key] =
      weeksWithData > 0 ? round1(meetingTotals[mt.key] / weeksWithData) : 0;
  }

  return {
    meetingAverages,
    meetingTotals,
    weeksWithData,
    totalWeeksInPeriod: weeksInPeriod.length,
    weeklyRows,
  };
}

export function computeWestRegionReport(params: {
  snapshots: WorkspaceReportSnapshot[];
  mode: WestRegionPeriodMode;
  year: number;
  month: number;
  quarter?: 1 | 2 | 3 | 4;
}): WestRegionReportSummary {
  const { snapshots, mode, year, month, quarter = 1 } = params;
  const weeksInPeriod = getWeeksForPeriod(mode, year, month, quarter);

  const rooms: WorkspacePeriodSummary[] = snapshots.map((snap) => {
    const activeMembers = snap.members.filter((m) => m.isActive !== false);
    const inactiveMembers = snap.members.length - activeMembers.length;
    const baptismsInPeriod = snap.members.filter((m) =>
      isDateInPeriod(m.baptismDate, mode, year, month, quarter)
    ).length;

    const allStats = computeMeetingStatsForMembers(snap.attendance, weeksInPeriod);

    // Student-only (SV1–SV6) breakdown
    const studentMembers = snap.members.filter(isStudentMember);
    const activeStudents = studentMembers.filter((m) => m.isActive !== false);
    const studentIds = new Set(studentMembers.map((m) => m.id));
    const studentBaptisms = studentMembers.filter((m) =>
      isDateInPeriod(m.baptismDate, mode, year, month, quarter)
    ).length;
    const byCategory = emptyStudentCategories();
    activeStudents.forEach((m) => {
      const cat = (m.category || '').trim().toUpperCase() as StudentCategoryKey;
      if (cat in byCategory) {
        byCategory[cat] += 1;
      }
    });
    const studentStats = computeMeetingStatsForMembers(
      snap.attendance,
      weeksInPeriod,
      studentIds
    );

    return {
      workspaceId: snap.workspaceId,
      workspaceName: snap.workspaceName,
      totalMembers: snap.members.length,
      activeMembers: activeMembers.length,
      inactiveMembers,
      baptismsInPeriod,
      ...allStats,
      students: {
        workspaceId: snap.workspaceId,
        workspaceName: snap.workspaceName,
        totalStudents: studentMembers.length,
        activeStudents: activeStudents.length,
        inactiveStudents: studentMembers.length - activeStudents.length,
        baptismsInPeriod: studentBaptisms,
        byCategory,
        ...studentStats,
      },
    };
  });

  const computeCombinedMeetingTrends = (
    activeBase: number,
    isStudents: boolean
  ): Record<MeetingKey, TrendMetrics> => {
    const getBucketAvgRate = (weeks: WeekInfo[], meetingKey: MeetingKey): number | null => {
      if (activeBase <= 0 || weeks.length === 0) return null;
      let totalAvg = 0;
      let anyData = false;
      for (const snap of snapshots) {
        const ids = isStudents
          ? new Set(snap.members.filter(isStudentMember).map((m) => m.id))
          : undefined;
        const stats = computeMeetingStatsForMembers(snap.attendance, weeks, ids);
        if (stats.weeksWithData > 0) {
          anyData = true;
          totalAvg += stats.meetingAverages[meetingKey];
        }
      }
      if (!anyData) return null;
      return round1((totalAvg / activeBase) * 100);
    };

    const buckets: Array<{ label: string; weeks: WeekInfo[] }> = [];
    if (mode === 'month') {
      for (let offset = 3; offset >= 0; offset--) {
        let m = month - offset;
        let y = year;
        while (m <= 0) {
          m += 12;
          y -= 1;
        }
        buckets.push({
          label: `T${m}`,
          weeks: getWeeksInMonth(y, m),
        });
      }
    } else if (mode === 'quarter') {
      for (let offset = 3; offset >= 0; offset--) {
        let q = quarter - offset;
        let y = year;
        while (q <= 0) {
          q += 4;
          y -= 1;
        }
        buckets.push({
          label: `Q${q}`,
          weeks: getWeeksForPeriod('quarter', y, month, q as 1 | 2 | 3 | 4),
        });
      }
    } else {
      // Year mode: show 4 latest months with data in `year` (fallback to T9..T12)
      let latestMonthWithData = 0;
      for (let m = 12; m >= 1; m--) {
        const mw = getWeeksInMonth(year, m);
        const hasAny = snapshots.some((snap) =>
          mw.some((w) => {
            const rec = snap.attendance[w.weekKey]?.records;
            return rec && Object.values(rec).some((mask) => (Number(mask) || 0) > 0);
          })
        );
        if (hasAny) {
          latestMonthWithData = m;
          break;
        }
      }
      const endMonth = latestMonthWithData > 0 ? latestMonthWithData : 12;
      for (let offset = 3; offset >= 0; offset--) {
        let m = endMonth - offset;
        let y = year;
        while (m <= 0) {
          m += 12;
          y -= 1;
        }
        buckets.push({
          label: `T${m}`,
          weeks: getWeeksInMonth(y, m),
        });
      }
    }

    const result = {} as Record<MeetingKey, TrendMetrics>;
    const prevYearWeeks = mode === 'year' ? getWeeksInYear(year - 1) : [];

    for (const mt of MEETINGS) {
      const points = buckets.map((b) => ({
        label: b.label,
        rate: getBucketAvgRate(b.weeks, mt.key),
      }));

      let overrideDelta: number | null | undefined = undefined;
      if (mode === 'year') {
        const curYrRate = getBucketAvgRate(weeksInPeriod, mt.key);
        const prevYrRate = getBucketAvgRate(prevYearWeeks, mt.key);
        overrideDelta =
          curYrRate !== null && prevYrRate !== null
            ? round1(curYrRate - prevYrRate)
            : null;
      }

      result[mt.key] = buildTrendMetrics(points, overrideDelta);
    }

    return result;
  };

  const combined = {
    totalMembers: rooms.reduce((s, r) => s + r.totalMembers, 0),
    activeMembers: rooms.reduce((s, r) => s + r.activeMembers, 0),
    inactiveMembers: rooms.reduce((s, r) => s + r.inactiveMembers, 0),
    baptismsInPeriod: rooms.reduce((s, r) => s + r.baptismsInPeriod, 0),
    meetingAverages: emptyMeetingRecord(),
    meetingTotals: emptyMeetingRecord(),
    meetingTrends: {} as Record<MeetingKey, TrendMetrics>,
  };

  const combinedStudents = {
    totalStudents: rooms.reduce((s, r) => s + r.students.totalStudents, 0),
    activeStudents: rooms.reduce((s, r) => s + r.students.activeStudents, 0),
    inactiveStudents: rooms.reduce((s, r) => s + r.students.inactiveStudents, 0),
    baptismsInPeriod: rooms.reduce((s, r) => s + r.students.baptismsInPeriod, 0),
    byCategory: emptyStudentCategories(),
    meetingAverages: emptyMeetingRecord(),
    meetingTotals: emptyMeetingRecord(),
    meetingTrends: {} as Record<MeetingKey, TrendMetrics>,
  };

  for (const cat of STUDENT_CATEGORIES) {
    combinedStudents.byCategory[cat] = rooms.reduce(
      (s, r) => s + r.students.byCategory[cat],
      0
    );
  }

  for (const mt of MEETINGS) {
    combined.meetingAverages[mt.key] = round1(
      rooms.reduce((s, r) => s + r.meetingAverages[mt.key], 0)
    );
    combined.meetingTotals[mt.key] = rooms.reduce(
      (s, r) => s + r.meetingTotals[mt.key],
      0
    );
    combinedStudents.meetingAverages[mt.key] = round1(
      rooms.reduce((s, r) => s + r.students.meetingAverages[mt.key], 0)
    );
    combinedStudents.meetingTotals[mt.key] = rooms.reduce(
      (s, r) => s + r.students.meetingTotals[mt.key],
      0
    );
  }

  combined.meetingTrends = computeCombinedMeetingTrends(combined.activeMembers, false);
  combinedStudents.meetingTrends = computeCombinedMeetingTrends(
    combinedStudents.activeStudents,
    true
  );

  const periodLabel =
    mode === 'month'
      ? `Tháng ${month}/${year}`
      : mode === 'quarter'
      ? `${getQuarterLabel(quarter)}/${year}`
      : `Năm ${year}`;
  const filePeriodSlug =
    mode === 'month'
      ? `T${month}_${year}`
      : mode === 'quarter'
      ? `Q${quarter}_${year}`
      : `Nam_${year}`;

  return {
    mode,
    year,
    month,
    quarter,
    periodLabel,
    filePeriodSlug,
    rooms,
    combined,
    combinedStudents,
    allWeekKeys: weeksInPeriod.map((w) => ({
      weekKey: w.weekKey,
      shortLabel: w.shortLabel,
      label: w.label,
    })),
  };
}

function safeSheetName(name: string): string {
  return name.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Sheet';
}

export async function exportWestRegionExcel(
  report: WestRegionReportSummary
): Promise<string> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Hệ thống Điểm Danh Hội Thánh - Khu vực Phía Tây';
  wb.created = new Date();

  const headerFill: ExcelJS.FillPattern = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF4F6D5A' },
  };
  const studentHeaderFill: ExcelJS.FillPattern = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1E3A5F' },
  };
  const subHeaderFill: ExcelJS.FillPattern = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFD3E6D8' },
  };
  const totalFill: ExcelJS.FillPattern = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFEFE0D1' },
  };
  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFD7D1C6' } },
    left: { style: 'thin', color: { argb: 'FFD7D1C6' } },
    bottom: { style: 'thin', color: { argb: 'FFD7D1C6' } },
    right: { style: 'thin', color: { argb: 'FFD7D1C6' } },
  };

  const colCount = 3 + report.rooms.length;

  const buildSummarySheet = (
    sheetName: string,
    title: string,
    subtitle: string,
    hdrFill: ExcelJS.FillPattern,
    addContent: (
      ws: ExcelJS.Worksheet,
      addDataRow: (
        label: string,
        values: Array<number | string>,
        isHighlight?: boolean,
        trendDelta?: number | null
      ) => void,
      addSection: (label: string) => void
    ) => void
  ) => {
    const ws = wb.addWorksheet(safeSheetName(sheetName), {
      views: [{ showGridLines: true }],
    });

    ws.mergeCells(1, 1, 1, colCount);
    const titleCell = ws.getCell(1, 1);
    titleCell.value = title;
    titleCell.font = { name: 'Arial', size: 15, bold: true, color: { argb: 'FF143220' } };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(1).height = 30;

    ws.mergeCells(2, 1, 2, colCount);
    const subCell = ws.getCell(2, 1);
    subCell.value = subtitle;
    subCell.font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF4E5650' } };
    subCell.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(2).height = 20;

    ws.addRow([]);

    const hdrRow = ws.addRow([
      'Hạng mục',
      ...report.rooms.map((r) => r.workspaceName),
      'Tổng KV Phía Tây',
      'Xu hướng',
    ]);
    hdrRow.height = 24;
    hdrRow.eachCell((cell) => {
      cell.fill = hdrFill;
      cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = thinBorder;
    });
    hdrRow.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };

    const addDataRow = (
      label: string,
      values: Array<number | string>,
      isHighlight = false,
      trendDelta?: number | null
    ) => {
      const totalCol = colCount - 1;
      const row = ws.addRow([label, ...values]);
      row.height = 21;
      row.eachCell((cell, colNumber) => {
        cell.border = thinBorder;
        let textColor = 'FF1C1F1C';
        if (colNumber === colCount) {
          if (trendDelta !== undefined && trendDelta !== null) {
            if (trendDelta > 0) textColor = 'FF15803D';
            else if (trendDelta < 0) textColor = 'FFDC2626';
            else textColor = 'FF6B7280';
          } else {
            textColor = 'FF6B7280';
          }
        }
        cell.font = {
          name: 'Arial',
          size: 10,
          bold:
            isHighlight ||
            colNumber === totalCol ||
            (colNumber === colCount && trendDelta !== undefined && trendDelta !== null && trendDelta !== 0),
          color: { argb: textColor },
        };
        if (isHighlight) {
          cell.fill = totalFill;
        } else if (colNumber === totalCol) {
          cell.fill = subHeaderFill;
        }
        cell.alignment = {
          horizontal: colNumber === 1 ? 'left' : colNumber === colCount ? 'center' : 'right',
          vertical: 'middle',
        };
      });
    };

    const addSection = (label: string) => {
      ws.addRow([]);
      const sRow = ws.addRow([label, ...report.rooms.map(() => ''), '', '']);
      ws.mergeCells(sRow.number, 1, sRow.number, colCount);
      sRow.getCell(1).font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF143220' } };
      sRow.getCell(1).fill = subHeaderFill;
      sRow.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };
      sRow.height = 22;
    };

    addContent(ws, addDataRow, addSection);

    ws.getColumn(1).width = 38;
    for (let i = 2; i < colCount; i++) {
      ws.getColumn(i).width = 20;
    }
    ws.getColumn(colCount).width = 14;
  };

  // ---------- SHEET 1: TỔNG HỢP KHU VỰC PHÍA TÂY (TOÀN BỘ THÀNH VIÊN) ----------
  buildSummarySheet(
    'Tổng hợp KV Phía Tây',
    'BÁO CÁO TỔNG HỢP KHU VỰC PHÍA TÂY (TOÀN BỘ)',
    `Kỳ báo cáo: ${report.periodLabel}  •  Gồm: ${report.rooms.map((r) => r.workspaceName).join(', ')}  •  Xuất ngày: ${formatDateVN(new Date())}`,
    headerFill,
    (_ws, addDataRow, addSection) => {
      addDataRow(
        'Tổng số thành viên (đang sinh hoạt)',
        [...report.rooms.map((r) => r.activeMembers), report.combined.activeMembers, '—'],
        true
      );
      addDataRow(
        'Tổng hồ sơ (gồm tạm ngưng)',
        [...report.rooms.map((r) => r.totalMembers), report.combined.totalMembers, '—']
      );
      addDataRow(
        'Thành viên tạm ngưng',
        [...report.rooms.map((r) => r.inactiveMembers), report.combined.inactiveMembers, '—']
      );
      addDataRow(
        `Báp-têm mới (${report.periodLabel})`,
        [...report.rooms.map((r) => r.baptismsInPeriod), report.combined.baptismsInPeriod, '—'],
        true
      );
      addDataRow(
        'Số tuần đã có dữ liệu điểm danh',
        [...report.rooms.map((r) => `${r.weeksWithData}/${r.totalWeeksInPeriod}`), '—', '—']
      );

      addSection('1. Trung bình sinh hoạt / tuần theo 7 buổi nhóm');
      for (const mt of MEETINGS) {
        const trend = report.combined.meetingTrends[mt.key];
        addDataRow(
          `TB ${mt.label}`,
          [
            ...report.rooms.map((r) => r.meetingAverages[mt.key]),
            report.combined.meetingAverages[mt.key],
            trend.trendText,
          ],
          false,
          trend.delta
        );
      }

      addSection(`2. Tổng số lượt tham dự cộng dồn (${report.periodLabel})`);
      for (const mt of MEETINGS) {
        const trend = report.combined.meetingTrends[mt.key];
        addDataRow(
          `Tổng lượt ${mt.label}`,
          [
            ...report.rooms.map((r) => r.meetingTotals[mt.key]),
            report.combined.meetingTotals[mt.key],
            trend.trendText,
          ],
          false,
          trend.delta
        );
      }
    }
  );

  // ---------- SHEET 2: TỔNG HỢP SINH VIÊN (SV1–SV6) 3 PHÒNG NHÓM ----------
  buildSummarySheet(
    'Sinh viên KV Phía Tây',
    'BÁO CÁO CHI TIẾT SINH VIÊN (SV1–SV6) — KHU VỰC PHÍA TÂY',
    `Kỳ báo cáo: ${report.periodLabel}  •  Phạm vi: Sinh viên (SV1, SV2, SV3, SV4, SV5, SV6)  •  Xuất ngày: ${formatDateVN(new Date())}`,
    studentHeaderFill,
    (_ws, addDataRow, addSection) => {
      addDataRow(
        'Tổng Sinh viên (đang sinh hoạt)',
        [
          ...report.rooms.map((r) => r.students.activeStudents),
          report.combinedStudents.activeStudents,
          '—',
        ],
        true
      );
      addDataRow(
        'Tổng hồ sơ Sinh viên (gồm tạm ngưng)',
        [
          ...report.rooms.map((r) => r.students.totalStudents),
          report.combinedStudents.totalStudents,
          '—',
        ]
      );
      addDataRow(
        `Sinh viên báp-têm mới (${report.periodLabel})`,
        [
          ...report.rooms.map((r) => r.students.baptismsInPeriod),
          report.combinedStudents.baptismsInPeriod,
          '—',
        ],
        true
      );
      addDataRow(
        'Số tuần có dữ liệu Sinh viên',
        [
          ...report.rooms.map(
            (r) => `${r.students.weeksWithData}/${r.students.totalWeeksInPeriod}`
          ),
          '—',
          '—',
        ]
      );

      addSection('1. Cơ cấu Sinh viên đang sinh hoạt theo khối (SV1–SV6)');
      for (const cat of STUDENT_CATEGORIES) {
        addDataRow(cat, [
          ...report.rooms.map((r) => r.students.byCategory[cat]),
          report.combinedStudents.byCategory[cat],
          '—',
        ]);
      }

      addSection('2. Trung bình Sinh viên tham dự / tuần (7 buổi nhóm)');
      for (const mt of MEETINGS) {
        const trend = report.combinedStudents.meetingTrends[mt.key];
        addDataRow(
          `TB SV ${mt.label}`,
          [
            ...report.rooms.map((r) => r.students.meetingAverages[mt.key]),
            report.combinedStudents.meetingAverages[mt.key],
            trend.trendText,
          ],
          false,
          trend.delta
        );
      }

      addSection(`3. Tổng lượt Sinh viên tham dự cộng dồn (${report.periodLabel})`);
      for (const mt of MEETINGS) {
        const trend = report.combinedStudents.meetingTrends[mt.key];
        addDataRow(
          `Tổng lượt SV ${mt.label}`,
          [
            ...report.rooms.map((r) => r.students.meetingTotals[mt.key]),
            report.combinedStudents.meetingTotals[mt.key],
            trend.trendText,
          ],
          false,
          trend.delta
        );
      }
    }
  );

  // ---------- SHEET 3: CHI TIẾT SINH VIÊN TỪNG TUẦN (CẢ 3 PN) ----------
  {
    const svWeekWs = wb.addWorksheet('Chi tiết SV từng tuần', {
      views: [{ showGridLines: true }],
    });
    const cols = 2 + MEETINGS.length;
    svWeekWs.mergeCells(1, 1, 1, cols);
    const t = svWeekWs.getCell(1, 1);
    t.value = `CHI TIẾT SINH VIÊN (SV1–SV6) TỪNG TUẦN — 3 PHÒNG NHÓM (${report.periodLabel})`;
    t.font = { name: 'Arial', size: 13, bold: true, color: { argb: 'FF1E3A5F' } };
    t.alignment = { horizontal: 'center', vertical: 'middle' };
    svWeekWs.getRow(1).height = 26;

    svWeekWs.addRow([]);
    const hdr = svWeekWs.addRow(['Phòng nhóm', 'Tuần', ...MEETINGS.map((m) => m.label)]);
    hdr.height = 24;
    hdr.eachCell((cell) => {
      cell.fill = studentHeaderFill;
      cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = thinBorder;
    });
    hdr.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };
    hdr.getCell(2).alignment = { horizontal: 'left', vertical: 'middle' };

    for (const room of report.rooms) {
      for (const wk of room.students.weeklyRows) {
        const info = getWeekInfoFromKey(wk.weekKey);
        const row = svWeekWs.addRow([
          room.workspaceName,
          `${wk.shortLabel} (${formatDateVN(info.startDate).slice(0, 5)}–${formatDateVN(info.endDate).slice(0, 5)})`,
          ...MEETINGS.map((m) => (wk.hasData ? wk.counts[m.key] : 0)),
        ]);
        row.height = 20;
        row.eachCell((cell, colNumber) => {
          cell.border = thinBorder;
          cell.font = {
            name: 'Arial',
            size: 10,
            color: { argb: wk.hasData ? 'FF1C1F1C' : 'FF9CA3AF' },
          };
          cell.alignment = {
            horizontal: colNumber <= 2 ? 'left' : 'right',
            vertical: 'middle',
          };
        });
      }
      const avgRow = svWeekWs.addRow([
        `${room.workspaceName} — TB/tuần`,
        `${room.students.weeksWithData} tuần`,
        ...MEETINGS.map((m) => room.students.meetingAverages[m.key]),
      ]);
      avgRow.height = 21;
      avgRow.eachCell((cell, colNumber) => {
        cell.fill = totalFill;
        cell.border = thinBorder;
        cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF1C1F1C' } };
        cell.alignment = {
          horizontal: colNumber <= 2 ? 'left' : 'right',
          vertical: 'middle',
        };
      });
    }

    svWeekWs.getColumn(1).width = 24;
    svWeekWs.getColumn(2).width = 24;
    for (let i = 3; i <= cols; i++) {
      svWeekWs.getColumn(i).width = 14;
    }
  }

  // ---------- SHEETS 4..6: CHI TIẾT TỪNG PHÒNG NHÓM (TOÀN BỘ) ----------
  for (const room of report.rooms) {
    const ws = wb.addWorksheet(safeSheetName(room.workspaceName), {
      views: [{ showGridLines: true }],
    });

    const cols = 1 + MEETINGS.length;
    ws.mergeCells(1, 1, 1, cols);
    const t = ws.getCell(1, 1);
    t.value = `CHI TIẾT ĐIỂM DANH — ${room.workspaceName.toUpperCase()} (${report.periodLabel})`;
    t.font = { name: 'Arial', size: 13, bold: true, color: { argb: 'FF143220' } };
    t.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(1).height = 26;

    ws.mergeCells(2, 1, 2, cols);
    const s = ws.getCell(2, 1);
    s.value = `Đang sinh hoạt: ${room.activeMembers} (SV: ${room.students.activeStudents})  •  Báp-têm mới: ${room.baptismsInPeriod} (SV: ${room.students.baptismsInPeriod})  •  Tuần có dữ liệu: ${room.weeksWithData}/${room.totalWeeksInPeriod}`;
    s.font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF4E5650' } };
    s.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(2).height = 20;

    ws.addRow([]);

    const rHdr = ws.addRow(['Tuần', ...MEETINGS.map((m) => m.label)]);
    rHdr.height = 24;
    rHdr.eachCell((cell) => {
      cell.fill = headerFill;
      cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = thinBorder;
    });
    rHdr.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };

    for (const wk of room.weeklyRows) {
      const info = getWeekInfoFromKey(wk.weekKey);
      const row = ws.addRow([
        `${wk.shortLabel} (${formatDateVN(info.startDate).slice(0, 5)}–${formatDateVN(info.endDate).slice(0, 5)})`,
        ...MEETINGS.map((m) => (wk.hasData ? wk.counts[m.key] : 0)),
      ]);
      row.height = 20;
      row.eachCell((cell, colNumber) => {
        cell.border = thinBorder;
        cell.font = {
          name: 'Arial',
          size: 10,
          color: { argb: wk.hasData ? 'FF1C1F1C' : 'FF9CA3AF' },
        };
        cell.alignment = { horizontal: colNumber === 1 ? 'left' : 'right', vertical: 'middle' };
      });
    }

    const avgRow = ws.addRow([
      'Trung bình / tuần có dữ liệu',
      ...MEETINGS.map((m) => room.meetingAverages[m.key]),
    ]);
    avgRow.height = 22;
    avgRow.eachCell((cell, colNumber) => {
      cell.fill = totalFill;
      cell.border = thinBorder;
      cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF1C1F1C' } };
      cell.alignment = { horizontal: colNumber === 1 ? 'left' : 'right', vertical: 'middle' };
    });

    const totalRow = ws.addRow([
      'Tổng cộng lượt tham dự',
      ...MEETINGS.map((m) => room.meetingTotals[m.key]),
    ]);
    totalRow.height = 22;
    totalRow.eachCell((cell, colNumber) => {
      cell.fill = subHeaderFill;
      cell.border = thinBorder;
      cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF143220' } };
      cell.alignment = { horizontal: colNumber === 1 ? 'left' : 'right', vertical: 'middle' };
    });

    ws.getColumn(1).width = 28;
    for (let i = 2; i <= cols; i++) {
      ws.getColumn(i).width = 16;
    }
  }

  const fileName = `BaoCao_KhuVucPhiaTay_${report.filePeriodSlug}.xlsx`;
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
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);

  return fileName;
}
