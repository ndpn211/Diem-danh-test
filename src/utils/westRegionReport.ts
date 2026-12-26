import ExcelJS from 'exceljs';
import { WorkspaceReportSnapshot } from '../services/dataService';
import {
  getChurchReportMembers,
  isAttending,
  isExcludedInactiveGroup,
  isInStudentDorm,
  MeetingKey,
  MEETINGS,
  Member,
  WorkspaceId,
} from '../types';
import { getMemberStatusForMonth, makeMonthKey } from './memberTurnover';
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
export type WestRegionScope = 'all' | 'students' | 'students_plus_dorm';

export const STUDENT_CATEGORIES = ['SV1', 'SV2', 'SV3', 'SV4', 'SV5', 'SV6'] as const;
export type StudentCategoryKey = (typeof STUDENT_CATEGORIES)[number];

export function isStudentCategory(m: Pick<Member, 'category'>): boolean {
  return /^SV[1-6]$/i.test((m.category || '').trim());
}

export function isStudentMember(m: Member): boolean {
  return isInStudentDorm(m);
}

export function isOutsideStudentMember(
  m: Pick<Member, 'category' | 'inStudentDorm' | 'isActive' | 'membershipStatus'>
): boolean {
  if (m.isActive === false || m.membershipStatus === 'left') return false;
  return isStudentCategory(m) && !isInStudentDorm(m);
}

export function isCombinedStudentOrDormMember(
  m: Pick<Member, 'category' | 'inStudentDorm' | 'isActive' | 'membershipStatus'>
): boolean {
  if (m.isActive === false || m.membershipStatus === 'left') return false;
  return isStudentCategory(m) || isInStudentDorm(m);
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

export interface CombinedStudentDormRoomSummary extends StudentRoomSummary {
  outsideStudentsCount: number;
  dormMembersCount: number;
}

export interface WorkspacePeriodSummary extends MeetingStatsBlock {
  workspaceId: WorkspaceId;
  workspaceName: string;
  totalMembers: number;
  activeMembers: number;
  inactiveMembers: number;
  baptismsInPeriod: number;
  students: StudentRoomSummary;
  studentsPlusDorm: CombinedStudentDormRoomSummary;
}

export interface WestRegionDormStudentDetail {
  id: string;
  fullName: string;
  workspaceId: WorkspaceId;
  workspaceName: string;
  group: string;
  category: string;
  inDorm: boolean;
  baptismDate: string;
  meetingCounts: Record<MeetingKey, number>;
  totalVisits: number;
  weeksWithData: number;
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
  combinedStudentsPlusDorm: {
    totalStudents: number;
    activeStudents: number;
    inactiveStudents: number;
    outsideStudentsCount: number;
    dormMembersCount: number;
    baptismsInPeriod: number;
    byCategory: Record<StudentCategoryKey, number>;
    meetingAverages: Record<MeetingKey, number>;
    meetingTotals: Record<MeetingKey, number>;
    meetingTrends: Record<MeetingKey, TrendMetrics>;
  };
  dormStudentDetails: WestRegionDormStudentDetail[];
  combinedStudentDormDetails: WestRegionDormStudentDetail[];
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
  const { snapshots: rawSnapshots, mode, year, month, quarter = 1 } = params;
  const snapshots = rawSnapshots.map((snap) => ({
    ...snap,
    members: getChurchReportMembers(snap.members),
  }));
  const weeksInPeriod = getWeeksForPeriod(mode, year, month, quarter);

  const monthKey = mode === 'month' ? makeMonthKey(year, month) : null;
  const isMemberActiveForReport = (m: Member): boolean => {
    if (m.isActive === false || isExcludedInactiveGroup(m.group)) return false;
    if (monthKey) return getMemberStatusForMonth(m, monthKey) !== 'left';
    return m.membershipStatus !== 'left';
  };

  const rooms: WorkspacePeriodSummary[] = snapshots.map((snap) => {
    const officialIds = new Set(snap.members.map((m) => m.id));
    const activeMembers = snap.members.filter((m) => m.isActive !== false);
    const inactiveMembers = snap.members.length - activeMembers.length;
    const baptismsInPeriod = snap.members.filter((m) =>
      isDateInPeriod(m.baptismDate, mode, year, month, quarter)
    ).length;

    const allStats = computeMeetingStatsForMembers(snap.attendance, weeksInPeriod, officialIds);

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

    // Combined: SV ở ngoài (active, category SV1–SV6, not in dorm) + NSV (active, inStudentDorm) — deduplicated & excluding inactive/left
    const combinedSvDormActive = snap.members.filter(
      (m) => isMemberActiveForReport(m) && (isStudentCategory(m) || isInStudentDorm(m))
    );
    const outsideStudentsCount = snap.members.filter(
      (m) => isMemberActiveForReport(m) && isStudentCategory(m) && !isInStudentDorm(m)
    ).length;
    const dormMembersCount = snap.members.filter(
      (m) => isMemberActiveForReport(m) && isInStudentDorm(m)
    ).length;
    const combinedSvDormIds = new Set(combinedSvDormActive.map((m) => m.id));
    const combinedSvDormBaptisms = combinedSvDormActive.filter((m) =>
      isDateInPeriod(m.baptismDate, mode, year, month, quarter)
    ).length;
    const combinedByCategory = emptyStudentCategories();
    combinedSvDormActive.forEach((m) => {
      const cat = (m.category || '').trim().toUpperCase() as StudentCategoryKey;
      if (cat in combinedByCategory) {
        combinedByCategory[cat] += 1;
      }
    });
    const combinedSvDormStats = computeMeetingStatsForMembers(
      snap.attendance,
      weeksInPeriod,
      combinedSvDormIds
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
      studentsPlusDorm: {
        workspaceId: snap.workspaceId,
        workspaceName: snap.workspaceName,
        totalStudents: combinedSvDormActive.length,
        activeStudents: combinedSvDormActive.length,
        inactiveStudents: 0,
        outsideStudentsCount,
        dormMembersCount,
        baptismsInPeriod: combinedSvDormBaptisms,
        byCategory: combinedByCategory,
        ...combinedSvDormStats,
      },
    };
  });

  const computeCombinedMeetingTrends = (
    activeBase: number,
    scopeMode: WestRegionScope
  ): Record<MeetingKey, TrendMetrics> => {
    const getBucketAvgRate = (weeks: WeekInfo[], meetingKey: MeetingKey): number | null => {
      if (activeBase <= 0 || weeks.length === 0) return null;
      let totalAvg = 0;
      let anyData = false;
      for (const snap of snapshots) {
        const ids =
          scopeMode === 'students'
            ? new Set(snap.members.filter(isStudentMember).map((m) => m.id))
            : scopeMode === 'students_plus_dorm'
            ? new Set(snap.members.filter(isCombinedStudentOrDormMember).map((m) => m.id))
            : new Set(snap.members.map((m) => m.id));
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

  const combinedStudentsPlusDorm = {
    totalStudents: rooms.reduce((s, r) => s + r.studentsPlusDorm.totalStudents, 0),
    activeStudents: rooms.reduce((s, r) => s + r.studentsPlusDorm.activeStudents, 0),
    inactiveStudents: 0,
    outsideStudentsCount: rooms.reduce((s, r) => s + r.studentsPlusDorm.outsideStudentsCount, 0),
    dormMembersCount: rooms.reduce((s, r) => s + r.studentsPlusDorm.dormMembersCount, 0),
    baptismsInPeriod: rooms.reduce((s, r) => s + r.studentsPlusDorm.baptismsInPeriod, 0),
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
    combinedStudentsPlusDorm.byCategory[cat] = rooms.reduce(
      (s, r) => s + r.studentsPlusDorm.byCategory[cat],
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
    combinedStudentsPlusDorm.meetingAverages[mt.key] = round1(
      rooms.reduce((s, r) => s + r.studentsPlusDorm.meetingAverages[mt.key], 0)
    );
    combinedStudentsPlusDorm.meetingTotals[mt.key] = rooms.reduce(
      (s, r) => s + r.studentsPlusDorm.meetingTotals[mt.key],
      0
    );
  }

  combined.meetingTrends = computeCombinedMeetingTrends(combined.activeMembers, 'all');
  combinedStudents.meetingTrends = computeCombinedMeetingTrends(
    combinedStudents.activeStudents,
    'students'
  );
  combinedStudentsPlusDorm.meetingTrends = computeCombinedMeetingTrends(
    combinedStudentsPlusDorm.activeStudents,
    'students_plus_dorm'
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

  const buildMemberDetails = (
    predicate: (m: Member) => boolean
  ): WestRegionDormStudentDetail[] => {
    const list: WestRegionDormStudentDetail[] = [];
    for (const snap of snapshots) {
      const matched = snap.members.filter(predicate);
      const activeWeekDocs = weeksInPeriod
        .map((w) => snap.attendance[w.weekKey])
        .filter((doc): doc is NonNullable<typeof doc> => Boolean(doc && doc.records && Object.keys(doc.records).length > 0));
      const roomWeeksWithData = activeWeekDocs.length;

      for (const member of matched) {
        const meetingCounts = emptyMeetingRecord();
        let totalVisits = 0;
        for (const attDoc of activeWeekDocs) {
          const mask = Number(attDoc.records[member.id]) || 0;
          if (mask <= 0) continue;
          for (const mt of MEETINGS) {
            if (isAttending(mask, mt.bit)) {
              meetingCounts[mt.key] += 1;
              totalVisits += 1;
            }
          }
        }
        list.push({
          id: `${snap.workspaceId}:${member.id}`,
          fullName: member.fullName,
          workspaceId: snap.workspaceId,
          workspaceName: snap.workspaceName,
          group: (member.group || '').trim(),
          category: (member.category || '').trim(),
          inDorm: isInStudentDorm(member),
          baptismDate: member.baptismDate || '',
          meetingCounts,
          totalVisits,
          weeksWithData: roomWeeksWithData,
        });
      }
    }
    list.sort((a, b) => {
      const wsCmp = a.workspaceName.localeCompare(b.workspaceName, 'vi');
      if (wsCmp !== 0) return wsCmp;
      const grpCmp = a.group.localeCompare(b.group, 'vi', { numeric: true });
      if (grpCmp !== 0) return grpCmp;
      return a.fullName.localeCompare(b.fullName, 'vi');
    });
    return list;
  };

  const dormStudentDetails = buildMemberDetails(
    (m) => isMemberActiveForReport(m) && isInStudentDorm(m)
  );
  const combinedStudentDormDetails = buildMemberDetails(
    (m) => isMemberActiveForReport(m) && (isStudentCategory(m) || isInStudentDorm(m))
  );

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
    combinedStudentsPlusDorm,
    dormStudentDetails,
    combinedStudentDormDetails,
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
    'Nhà SV KV Phía Tây',
    'BÁO CÁO CHI TIẾT NHÀ SINH VIÊN (NSV) — KHU VỰC PHÍA TÂY',
    `Kỳ báo cáo: ${report.periodLabel}  •  Phạm vi: Thành viên đang ở Nhà Sinh Viên (cả sinh viên & người đi làm)  •  Xuất ngày: ${formatDateVN(new Date())}`,
    studentHeaderFill,
    (_ws, addDataRow, addSection) => {
      addDataRow(
        'Tổng thành viên ở Nhà Sinh Viên',
        [
          ...report.rooms.map((r) => r.students.activeStudents),
          report.combinedStudents.activeStudents,
          '—',
        ],
        true
      );
      addDataRow(
        'Tổng hồ sơ Nhà SV (gồm tạm ngưng)',
        [
          ...report.rooms.map((r) => r.students.totalStudents),
          report.combinedStudents.totalStudents,
          '—',
        ]
      );
      addDataRow(
        `Nhà SV báp-têm mới (${report.periodLabel})`,
        [
          ...report.rooms.map((r) => r.students.baptismsInPeriod),
          report.combinedStudents.baptismsInPeriod,
          '—',
        ],
        true
      );
      addDataRow(
        'Số tuần có dữ liệu Nhà SV',
        [
          ...report.rooms.map(
            (r) => `${r.students.weeksWithData}/${r.students.totalWeeksInPeriod}`
          ),
          '—',
          '—',
        ]
      );

      addSection('1. Cơ cấu khối Sinh viên (SV1–SV6) trong Nhà SV');
      for (const cat of STUDENT_CATEGORIES) {
        addDataRow(cat, [
          ...report.rooms.map((r) => r.students.byCategory[cat]),
          report.combinedStudents.byCategory[cat],
          '—',
        ]);
      }

      addSection('2. Trung bình Nhà SV tham dự / tuần (7 buổi nhóm)');
      for (const mt of MEETINGS) {
        const trend = report.combinedStudents.meetingTrends[mt.key];
        addDataRow(
          `TB Nhà SV ${mt.label}`,
          [
            ...report.rooms.map((r) => r.students.meetingAverages[mt.key]),
            report.combinedStudents.meetingAverages[mt.key],
            trend.trendText,
          ],
          false,
          trend.delta
        );
      }

      addSection(`3. Tổng lượt Nhà SV tham dự cộng dồn (${report.periodLabel})`);
      for (const mt of MEETINGS) {
        const trend = report.combinedStudents.meetingTrends[mt.key];
        addDataRow(
          `Tổng lượt Nhà SV ${mt.label}`,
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

  // ---------- SHEET 2B: BÁO CÁO TỔNG HỢP - SV Ở NGOÀI + NSV ----------
  buildSummarySheet(
    'SV ngoài + NSV',
    'BÁO CÁO TỔNG HỢP — SV Ở NGOÀI + NSV',
    `Kỳ báo cáo: ${report.periodLabel}  •  Gồm: SV1–SV6 ở ngoài + thành viên đang ở Nhà SV (đã loại trùng & người rời đi)  •  Xuất ngày: ${formatDateVN(new Date())}`,
    studentHeaderFill,
    (_ws, addDataRow, addSection) => {
      addDataRow(
        'Tổng SV ở ngoài + NSV (đang sinh hoạt)',
        [
          ...report.rooms.map((r) => r.studentsPlusDorm.activeStudents),
          report.combinedStudentsPlusDorm.activeStudents,
          '—',
        ],
        true
      );
      addDataRow(
        '• Trong đó: SV ở ngoài (chưa ở NSV)',
        [
          ...report.rooms.map((r) => r.studentsPlusDorm.outsideStudentsCount),
          report.combinedStudentsPlusDorm.outsideStudentsCount,
          '—',
        ]
      );
      addDataRow(
        '• Trong đó: Đang ở Nhà Sinh Viên (NSV)',
        [
          ...report.rooms.map((r) => r.studentsPlusDorm.dormMembersCount),
          report.combinedStudentsPlusDorm.dormMembersCount,
          '—',
        ]
      );
      addDataRow(
        `Báp-têm mới (${report.periodLabel})`,
        [
          ...report.rooms.map((r) => r.studentsPlusDorm.baptismsInPeriod),
          report.combinedStudentsPlusDorm.baptismsInPeriod,
          '—',
        ],
        true
      );
      addDataRow(
        'Số tuần có dữ liệu điểm danh',
        [
          ...report.rooms.map(
            (r) => `${r.studentsPlusDorm.weeksWithData}/${r.studentsPlusDorm.totalWeeksInPeriod}`
          ),
          '—',
          '—',
        ]
      );

      addSection('1. Cơ cấu khối Sinh viên (SV1–SV6) trong nhóm gộp');
      for (const cat of STUDENT_CATEGORIES) {
        addDataRow(cat, [
          ...report.rooms.map((r) => r.studentsPlusDorm.byCategory[cat]),
          report.combinedStudentsPlusDorm.byCategory[cat],
          '—',
        ]);
      }

      addSection('2. Trung bình SV ngoài + NSV tham dự / tuần (7 buổi nhóm)');
      for (const mt of MEETINGS) {
        const trend = report.combinedStudentsPlusDorm.meetingTrends[mt.key];
        const rate =
          report.combinedStudentsPlusDorm.activeStudents > 0
            ? round1(
                (report.combinedStudentsPlusDorm.meetingAverages[mt.key] /
                  report.combinedStudentsPlusDorm.activeStudents) *
                  100
              )
            : 0;
        addDataRow(
          `TB ${mt.label} (${rate}%)`,
          [
            ...report.rooms.map((r) => r.studentsPlusDorm.meetingAverages[mt.key]),
            report.combinedStudentsPlusDorm.meetingAverages[mt.key],
            trend.trendText,
          ],
          false,
          trend.delta
        );
      }

      addSection(`3. Tổng lượt SV ngoài + NSV tham dự cộng dồn (${report.periodLabel})`);
      for (const mt of MEETINGS) {
        const trend = report.combinedStudentsPlusDorm.meetingTrends[mt.key];
        addDataRow(
          `Tổng lượt ${mt.label}`,
          [
            ...report.rooms.map((r) => r.studentsPlusDorm.meetingTotals[mt.key]),
            report.combinedStudentsPlusDorm.meetingTotals[mt.key],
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

export async function exportWestRegionScopedExcel(
  report: WestRegionReportSummary,
  scope: WestRegionScope
): Promise<string> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Hệ thống Điểm Danh Hội Thánh - Khu vực Phía Tây';
  wb.created = new Date();

  const headerArgb =
    scope === 'all' ? 'FF4F6D5A' : scope === 'students' ? 'FF1E3A5F' : 'FF7A4E1D';
  const titleArgb =
    scope === 'all' ? 'FF143220' : scope === 'students' ? 'FF1E3A5F' : 'FF5C3A14';
  const subArgb =
    scope === 'all' ? 'FFD3E6D8' : scope === 'students' ? 'FFDBEAFE' : 'FFFEF3C7';

  const headerFill: ExcelJS.FillPattern = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: headerArgb },
  };
  const subHeaderFill: ExcelJS.FillPattern = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: subArgb },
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
  const totalLabel =
    scope === 'all'
      ? 'Tổng KV Phía Tây'
      : scope === 'students'
      ? 'Tổng chỉ NSV'
      : 'NSV + Sinh viên';

  const sheetTitle =
    scope === 'all'
      ? 'BÁO CÁO TỔNG HỢP KHU VỰC PHÍA TÂY — SỐ LIỆU THỰC HIỆN CỦA KHU VỰC'
      : scope === 'students'
      ? 'BÁO CÁO TỔNG HỢP KHU VỰC PHÍA TÂY — NHÀ SINH VIÊN KHU VỰC'
      : 'BÁO CÁO TỔNG HỢP KHU VỰC PHÍA TÂY — SINH VIÊN KHU VỰC';

  const wsName =
    scope === 'all'
      ? 'Số liệu thực hiện của khu vực'
      : scope === 'students'
      ? 'Nhà sinh viên khu vực'
      : 'Sinh viên khu vực';

  const subtitle =
    scope === 'all'
      ? `Kỳ: ${report.periodLabel}  •  Tất cả thành viên đang sinh hoạt ở 3 PN  •  Xuất ngày: ${formatDateVN(new Date())}`
      : scope === 'students'
      ? `Kỳ: ${report.periodLabel}  •  Tất cả thành viên đang ở Nhà Sinh Viên tại 3 PN (loại trừ người đã rời đi)  •  Xuất ngày: ${formatDateVN(new Date())}`
      : `Kỳ: ${report.periodLabel}  •  Gộp NSV + sinh viên các độ tuổi bên ngoài tại 3 PN (không đếm trùng, loại trừ người đã rời đi)  •  Xuất ngày: ${formatDateVN(new Date())}`;

  const ws = wb.addWorksheet(safeSheetName(wsName), {
    views: [{ showGridLines: true }],
  });

  ws.mergeCells(1, 1, 1, colCount);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = sheetTitle;
  titleCell.font = { name: 'Arial', size: 14, bold: true, color: { argb: titleArgb } };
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
    totalLabel,
    'Xu hướng',
  ]);
  hdrRow.height = 24;
  hdrRow.eachCell((cell) => {
    cell.fill = headerFill;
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
      if (isHighlight) cell.fill = totalFill;
      else if (colNumber === totalCol) cell.fill = subHeaderFill;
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
    sRow.getCell(1).font = { name: 'Arial', size: 10, bold: true, color: { argb: titleArgb } };
    sRow.getCell(1).fill = subHeaderFill;
    sRow.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };
    sRow.height = 22;
  };

  if (scope === 'all') {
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
      `Báp-têm mới (${report.periodLabel})`,
      [...report.rooms.map((r) => r.baptismsInPeriod), report.combined.baptismsInPeriod, '—'],
      true
    );
    addSection('1. Trung bình sinh hoạt / tuần (7 buổi nhóm)');
    for (const mt of MEETINGS) {
      const tr = report.combined.meetingTrends[mt.key];
      addDataRow(
        `TB ${mt.label}`,
        [...report.rooms.map((r) => r.meetingAverages[mt.key]), report.combined.meetingAverages[mt.key], tr.trendText],
        false,
        tr.delta
      );
    }
    addSection(`2. Tổng lượt tham dự cộng dồn (${report.periodLabel})`);
    for (const mt of MEETINGS) {
      const tr = report.combined.meetingTrends[mt.key];
      addDataRow(
        `Tổng lượt ${mt.label}`,
        [...report.rooms.map((r) => r.meetingTotals[mt.key]), report.combined.meetingTotals[mt.key], tr.trendText],
        false,
        tr.delta
      );
    }
  } else if (scope === 'students') {
    addDataRow(
      'Tổng thành viên đang ở NSV',
      [...report.rooms.map((r) => r.students.activeStudents), report.combinedStudents.activeStudents, '—'],
      true
    );
    addDataRow(
      `Báp-têm mới (${report.periodLabel})`,
      [...report.rooms.map((r) => r.students.baptismsInPeriod), report.combinedStudents.baptismsInPeriod, '—'],
      true
    );
    addSection('1. Cơ cấu khối Sinh viên (SV1–SV6) trong NSV');
    for (const cat of STUDENT_CATEGORIES) {
      addDataRow(cat, [
        ...report.rooms.map((r) => r.students.byCategory[cat]),
        report.combinedStudents.byCategory[cat],
        '—',
      ]);
    }
    addSection('2. Trung bình NSV tham dự / tuần (7 buổi nhóm)');
    for (const mt of MEETINGS) {
      const tr = report.combinedStudents.meetingTrends[mt.key];
      addDataRow(
        `TB ${mt.label}`,
        [...report.rooms.map((r) => r.students.meetingAverages[mt.key]), report.combinedStudents.meetingAverages[mt.key], tr.trendText],
        false,
        tr.delta
      );
    }
    addSection(`3. Tổng lượt NSV tham dự cộng dồn (${report.periodLabel})`);
    for (const mt of MEETINGS) {
      const tr = report.combinedStudents.meetingTrends[mt.key];
      addDataRow(
        `Tổng lượt ${mt.label}`,
        [...report.rooms.map((r) => r.students.meetingTotals[mt.key]), report.combinedStudents.meetingTotals[mt.key], tr.trendText],
        false,
        tr.delta
      );
    }
  } else {
    const comb = report.combinedStudentsPlusDorm;
    addDataRow(
      'Tổng NSV + Sinh viên các độ tuổi',
      [...report.rooms.map((r) => r.studentsPlusDorm.activeStudents), comb.activeStudents, '—'],
      true
    );
    addDataRow(
      '• Trong đó: SV ở ngoài (chưa ở NSV)',
      [...report.rooms.map((r) => r.studentsPlusDorm.outsideStudentsCount), comb.outsideStudentsCount, '—']
    );
    addDataRow(
      '• Trong đó: Đang ở Nhà Sinh Viên (NSV)',
      [...report.rooms.map((r) => r.studentsPlusDorm.dormMembersCount), comb.dormMembersCount, '—']
    );
    addDataRow(
      `Báp-têm mới (${report.periodLabel})`,
      [...report.rooms.map((r) => r.studentsPlusDorm.baptismsInPeriod), comb.baptismsInPeriod, '—'],
      true
    );
    addSection('1. Cơ cấu khối Sinh viên (SV1–SV6)');
    for (const cat of STUDENT_CATEGORIES) {
      addDataRow(cat, [
        ...report.rooms.map((r) => r.studentsPlusDorm.byCategory[cat]),
        comb.byCategory[cat],
        '—',
      ]);
    }
    addSection('2. Trung bình tham dự / tuần (7 buổi nhóm)');
    for (const mt of MEETINGS) {
      const tr = comb.meetingTrends[mt.key];
      const rate = comb.activeStudents > 0 ? round1((comb.meetingAverages[mt.key] / comb.activeStudents) * 100) : 0;
      addDataRow(
        `TB ${mt.label} (${rate}%)`,
        [...report.rooms.map((r) => r.studentsPlusDorm.meetingAverages[mt.key]), comb.meetingAverages[mt.key], tr.trendText],
        false,
        tr.delta
      );
    }
    addSection(`3. Tổng lượt tham dự cộng dồn (${report.periodLabel})`);
    for (const mt of MEETINGS) {
      const tr = comb.meetingTrends[mt.key];
      addDataRow(
        `Tổng lượt ${mt.label}`,
        [...report.rooms.map((r) => r.studentsPlusDorm.meetingTotals[mt.key]), comb.meetingTotals[mt.key], tr.trendText],
        false,
        tr.delta
      );
    }
  }

  ws.getColumn(1).width = 38;
  for (let i = 2; i < colCount; i++) {
    ws.getColumn(i).width = 18;
  }
  ws.getColumn(colCount).width = 14;

  // Sheet 2 for scope === 'students' & 'students_plus_dorm': Detailed list of members & their 7-meeting attendance
  if (scope === 'students' || scope === 'students_plus_dorm') {
    const isCombined = scope === 'students_plus_dorm';
    const detailRows = isCombined ? report.combinedStudentDormDetails : report.dormStudentDetails;
    const sheetTitleText = isCombined
      ? 'DANH SÁCH SINH VIÊN KHU VỰC PHÍA TÂY & SỐ LIỆU THỰC HIỆN'
      : 'DANH SÁCH NHÀ SINH VIÊN KHU VỰC PHÍA TÂY & SỐ LIỆU THỰC HIỆN';
    const detailSheetName = isCombined ? 'Danh sách SV khu vực' : 'Danh sách NSV khu vực';
    const detailSubtitleText = isCombined
      ? `Kỳ: ${report.periodLabel}  •  Tổng: ${detailRows.length} thành viên (NSV + sinh viên bên ngoài, không đếm trùng, loại trừ người đã rời đi)  •  Xuất ngày: ${formatDateVN(new Date())}`
      : `Kỳ: ${report.periodLabel}  •  Tổng: ${detailRows.length} thành viên đang ở NSV (loại trừ người đã rời đi)  •  Xuất ngày: ${formatDateVN(new Date())}`;

    const detailCols = [
      'STT',
      'Họ và tên',
      'Phòng nhóm',
      'Tổ',
      'Phân loại',
      ...(isCombined ? ['Ở NSV'] : []),
      'Báp-têm',
      ...MEETINGS.map((m) => m.label),
      'Tổng lượt',
    ];
    const fixedColCount = isCombined ? 7 : 6;
    const detailWs = wb.addWorksheet(safeSheetName(detailSheetName), {
      views: [{ state: 'frozen', ySplit: 4 }],
    });

    detailWs.mergeCells(1, 1, 1, detailCols.length);
    const dTitle = detailWs.getCell(1, 1);
    dTitle.value = sheetTitleText;
    dTitle.font = { name: 'Arial', size: 13, bold: true, color: { argb: titleArgb } };
    dTitle.alignment = { horizontal: 'center', vertical: 'middle' };
    detailWs.getRow(1).height = 28;

    detailWs.mergeCells(2, 1, 2, detailCols.length);
    const dSub = detailWs.getCell(2, 1);
    dSub.value = detailSubtitleText;
    dSub.font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF4E5650' } };
    dSub.alignment = { horizontal: 'center', vertical: 'middle' };
    detailWs.getRow(2).height = 20;

    detailWs.addRow([]);
    const dHeader = detailWs.addRow(detailCols);
    dHeader.height = 28;
    dHeader.eachCell((cell) => {
      cell.fill = headerFill;
      cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = thinBorder;
    });

    if (detailRows.length === 0) {
      const emptyRow = detailWs.addRow([
        '—',
        isCombined
          ? 'Chưa có thành viên thuộc nhóm Sinh viên khu vực trong kỳ báo cáo.'
          : 'Chưa có thành viên đang ở Nhà Sinh Viên trong kỳ báo cáo.',
      ]);
      detailWs.mergeCells(emptyRow.number, 2, emptyRow.number, detailCols.length);
      emptyRow.eachCell((cell) => {
        cell.border = thinBorder;
      });
    } else {
      const altFill: ExcelJS.FillPattern = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: isCombined ? 'FFFFFBEB' : 'FFF4F7FB' },
      };
      detailRows.forEach((st, idx) => {
        const row = detailWs.addRow([
          idx + 1,
          st.fullName,
          st.workspaceName,
          st.group,
          st.category,
          ...(isCombined ? [st.inDorm ? 'Có' : ''] : []),
          st.baptismDate ? formatDateVN(st.baptismDate) : '—',
          ...MEETINGS.map((m) => st.meetingCounts[m.key] ?? 0),
          st.totalVisits,
        ]);
        row.eachCell((cell, colNumber) => {
          cell.font = {
            name: 'Arial',
            size: 10,
            bold: colNumber === 2 || colNumber === detailCols.length,
          };
          cell.border = thinBorder;
          cell.alignment = {
            vertical: 'middle',
            horizontal: colNumber === 2 || colNumber === 3 ? 'left' : 'center',
            wrapText: colNumber === 2,
          };
          if (idx % 2 === 1) cell.fill = altFill;
        });
      });

      const totalRow = detailWs.addRow([
        '',
        `Tổng cộng (${detailRows.length} người)`,
        ...Array(fixedColCount - 2).fill(''),
        ...MEETINGS.map((m) =>
          detailRows.reduce((s, st) => s + (st.meetingCounts[m.key] ?? 0), 0)
        ),
        detailRows.reduce((s, st) => s + st.totalVisits, 0),
      ]);
      detailWs.mergeCells(totalRow.number, 1, totalRow.number, fixedColCount);
      totalRow.eachCell((cell, colNumber) => {
        cell.fill = totalFill;
        cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF1C1F1C' } };
        cell.border = thinBorder;
        cell.alignment = {
          vertical: 'middle',
          horizontal: colNumber <= fixedColCount ? 'right' : 'center',
        };
      });
    }

    detailWs.columns = [
      { width: 6 },
      { width: 26 },
      { width: 17 },
      { width: 10 },
      { width: 13 },
      ...(isCombined ? [{ width: 10 }] : []),
      { width: 13 },
      ...MEETINGS.map(() => ({ width: 14 })),
      { width: 12 },
    ];
  }

  const fileSlug =
    scope === 'all'
      ? `BaoCao_Tong_3PN_${report.filePeriodSlug}.xlsx`
      : scope === 'students'
      ? `BaoCao_Nha_Sinh_Vien_Khu_Vuc_${report.filePeriodSlug}.xlsx`
      : `BaoCao_Sinh_Vien_Khu_Vuc_${report.filePeriodSlug}.xlsx`;

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileSlug;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);

  return fileSlug;
}
