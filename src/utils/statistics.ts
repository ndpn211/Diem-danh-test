import {
  AttendanceWeekDoc,
  createEmptyTargets,
  isAttending,
  Member,
  MemberCategory,
  MEETINGS,
  MetricKey,
  METRICS,
  StatsPeriod,
  TargetYearDoc,
} from '../types';
import { getQuarterLabel, getQuarterMonths, getWeeksInMonth } from './dates';

export interface StatColumn {
  id: string;
  label: string;
  shortLabel: string;
}

export interface StatRow {
  metricKey: MetricKey;
  label: string;
  kind: 'count' | 'growth' | 'attendance';
  target2026: number;
  target2027: number | null;
  values: (number | null)[];
  average: number;
  percent: number | null;
  remaining: number | null;
}

export interface StatsReport {
  periodTitle: string;
  avgColumnLabel: string;
  columns: StatColumn[];
  rows: StatRow[];
  hasTarget2027: boolean;
  filteredMemberCount: number;
  weeksCounted: number;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function countBaptismsInMonths(members: Member[], year: number, months: number[]): number {
  const monthSet = new Set(months);
  return members.filter((m) => {
    if (!m.baptismDate) return false;
    const parts = m.baptismDate.split('-');
    if (parts.length !== 3) return false;
    return Number(parts[0]) === year && monthSet.has(Number(parts[1]));
  }).length;
}

function countBaptismsInWeek(members: Member[], start: Date, end: Date): number {
  const startTime = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime();
  const endTime = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23, 59, 59).getTime();
  return members.filter((m) => {
    if (!m.baptismDate) return false;
    const [y, mo, d] = m.baptismDate.split('-').map(Number);
    if (!y || !mo || !d) return false;
    const t = new Date(y, mo - 1, d).getTime();
    return t >= startTime && t <= endTime;
  }).length;
}

function avgAttendanceForWeeks(
  weekKeys: string[],
  attendance: Record<string, AttendanceWeekDoc>,
  memberIds: Set<string>,
  bit: number
): number | null {
  const activeWeeks = weekKeys.filter((k) => {
    const doc = attendance[k];
    return doc && Object.keys(doc.records).length > 0;
  });
  if (activeWeeks.length === 0) return null;

  let total = 0;
  activeWeeks.forEach((k) => {
    const recs = attendance[k].records;
    memberIds.forEach((mid) => {
      if (isAttending(recs[mid], bit)) total += 1;
    });
  });
  return round1(total / activeWeeks.length);
}

export function buildStatsReport(params: {
  members: Member[];
  attendance: Record<string, AttendanceWeekDoc>;
  targets: Record<number, TargetYearDoc>;
  year: number;
  period: StatsPeriod;
  selectedMonth: number; // 1..12
  categoryFilter: 'ALL' | MemberCategory;
  groupFilter: string;
}): StatsReport {
  const {
    members,
    attendance,
    targets,
    year,
    period,
    selectedMonth,
    categoryFilter,
    groupFilter,
  } = params;

  const filteredMembers = members.filter((m) => {
    if (!m.isActive) return false;
    if (categoryFilter !== 'ALL' && m.category !== categoryFilter) return false;
    if (groupFilter !== 'ALL' && m.group !== groupFilter) return false;
    return true;
  });
  const memberIds = new Set(filteredMembers.map((m) => m.id));

  const target2026Doc = targets[year] ?? createEmptyTargets(year);
  const target2027Doc = targets[year + 1];
  const hasTarget2027 =
    !!target2027Doc &&
    METRICS.some((m) => {
      const p = target2027Doc.items[m.key];
      return p && (p.annual > 0 || p.monthly > 0);
    });

  const isMonthlyView = period === 'monthly';
  const isYearlyView = period === 'year';

  let columns: StatColumn[] = [];
  let periodTitle = '';
  let avgColumnLabel = 'TB quý';
  let weekBuckets: string[][] = [];
  let monthBuckets: number[][] = [];
  let monthWeekInfos: ReturnType<typeof getWeeksInMonth> = [];

  if (isMonthlyView) {
    monthWeekInfos = getWeeksInMonth(year, selectedMonth);
    columns = monthWeekInfos.map((w, idx) => ({
      id: w.weekKey,
      label: `Tuần ${idx + 1}`,
      shortLabel: `Tuần ${idx + 1}`,
    }));
    weekBuckets = monthWeekInfos.map((w) => [w.weekKey]);
    periodTitle = `Tháng ${selectedMonth}/${year}`;
    avgColumnLabel = 'TB tháng';
  } else if (isYearlyView) {
    const quarters: (1 | 2 | 3 | 4)[] = [1, 2, 3, 4];
    columns = quarters.map((q) => ({
      id: `q${q}`,
      label: getQuarterLabel(q),
      shortLabel: `Q${q}`,
    }));
    monthBuckets = quarters.map((q) => getQuarterMonths(q));
    weekBuckets = monthBuckets.map((months) =>
      months.flatMap((mo) => getWeeksInMonth(year, mo).map((w) => w.weekKey))
    );
    periodTitle = `Cả năm ${year}`;
    avgColumnLabel = 'TB năm';
  } else {
    const qMap: Record<'q1' | 'q2' | 'q3' | 'q4', 1 | 2 | 3 | 4> = {
      q1: 1,
      q2: 2,
      q3: 3,
      q4: 4,
    };
    const q = qMap[period];
    const months = getQuarterMonths(q);
    columns = months.map((mo) => ({
      id: `m${mo}`,
      label: `Tháng ${mo}`,
      shortLabel: `T${mo}`,
    }));
    monthBuckets = months.map((mo) => [mo]);
    weekBuckets = months.map((mo) => getWeeksInMonth(year, mo).map((w) => w.weekKey));
    periodTitle = `${getQuarterLabel(q)} / ${year}`;
    avgColumnLabel = 'TB quý';
  }

  const allWeeksSet = new Set<string>();
  weekBuckets.forEach((wkList) =>
    wkList.forEach((k) => {
      if (attendance[k] && Object.keys(attendance[k].records).length > 0) {
        allWeeksSet.add(k);
      }
    })
  );

  const meetingBitMap = new Map(MEETINGS.map((mt) => [mt.key, mt.bit]));

  const rows: StatRow[] = METRICS.map((metric) => {
    const pairCurrent = target2026Doc.items[metric.key] ?? { annual: 0, monthly: 0 };
    const pairNext = target2027Doc?.items[metric.key] ?? { annual: 0, monthly: 0 };

    const targetCurrent = isYearlyView ? pairCurrent.annual : pairCurrent.monthly || pairCurrent.annual;
    const targetNext = hasTarget2027
      ? isYearlyView
        ? pairNext.annual
        : pairNext.monthly || pairNext.annual
      : null;

    let values: (number | null)[] = [];
    let average = 0;

    if (metric.key === 'totalMembers') {
      const count = filteredMembers.length;
      values = columns.map(() => count);
      average = count;
    } else if (metric.key === 'newBelievers') {
      const count = filteredMembers.filter(
        (m) => m.category === 'Mới' || m.group === 'Người mới' || m.note.includes('Người mới')
      ).length;
      values = columns.map(() => count);
      average = count;
    } else if (metric.key === 'baptism') {
      if (isMonthlyView) {
        values = monthWeekInfos.map((w) => countBaptismsInWeek(filteredMembers, w.startDate, w.endDate));
        average = values.reduce<number>((sum, v) => sum + (v ?? 0), 0);
      } else {
        values = monthBuckets.map((months) => countBaptismsInMonths(filteredMembers, year, months));
        average = values.reduce<number>((sum, v) => sum + (v ?? 0), 0);
      }
    } else {
      const bit = meetingBitMap.get(metric.key) ?? 0;
      values = weekBuckets.map((wkList) =>
        avgAttendanceForWeeks(wkList, attendance, memberIds, bit)
      );
      const nonNull = values.filter((v): v is number => v !== null);
      average =
        nonNull.length > 0
          ? round1(nonNull.reduce((sum, v) => sum + v, 0) / nonNull.length)
          : 0;
    }

    const percent = targetCurrent > 0 ? Math.round((average / targetCurrent) * 100) : null;
    const remaining =
      targetCurrent > 0 ? round1(Math.max(0, targetCurrent - average)) : null;

    return {
      metricKey: metric.key,
      label: metric.label,
      kind: metric.kind,
      target2026: targetCurrent,
      target2027: targetNext,
      values,
      average,
      percent,
      remaining,
    };
  });

  return {
    periodTitle,
    avgColumnLabel,
    columns,
    rows,
    hasTarget2027,
    filteredMemberCount: filteredMembers.length,
    weeksCounted: allWeeksSet.size,
  };
}
