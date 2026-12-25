import {
  AttendanceWeekDoc,
  getChurchReportMembers,
  isAttending,
  Member,
  MemberCategory,
  MeetingKey,
  TargetYearDoc,
} from '../types';
import {
  formatWeekRangeVN,
  getQuarterLabel,
  getQuarterMonths,
  getWeekInfoFromKey,
  getWeeksInMonth,
  shiftWeekKey,
  WeekInfo,
} from './dates';

export type AnalyticsMode = 'week' | 'month' | 'year';
export type YearGranularity = 'quarter' | 'month';
export type AnalyticsCategoryFilter = 'ALL' | 'SV' | MemberCategory;

export type AnalyticsMetricKey =
  | MeetingKey
  | 'regular'
  | 'baptism';

export interface AnalyticsMetricDef {
  key: AnalyticsMetricKey;
  label: string;
  shortLabel: string;
  color: string;
  isSumInAggregate?: boolean;
}

export const ANALYTICS_METRICS: AnalyticsMetricDef[] = [
  { key: 'prayer', label: 'Nhóm cầu nguyện', shortLabel: 'C.Nguyện', color: '#2563EB' },
  { key: 'gospel', label: 'Đi ra Phúc Âm', shortLabel: 'Phúc Âm', color: '#D97706' },
  { key: 'homeMeeting', label: 'Nhóm tư gia', shortLabel: 'Tư gia', color: '#0891B2' },
  { key: 'smallGroup', label: 'Nhóm tổ nhỏ', shortLabel: 'Tổ nhỏ', color: '#0D9488' },
  { key: 'lordsTable', label: 'Nhóm Bàn-Chúa', shortLabel: 'Bàn-Chúa', color: '#1E3A5F' },
  { key: 'prophesying', label: 'Nói tiên tri', shortLabel: 'Tiên tri', color: '#7C3AED' },
  { key: 'lifeStudy', label: 'Đọc NCSS', shortLabel: 'NCSS', color: '#4F46E5' },
  { key: 'regular', label: 'Nhóm thường xuyên', shortLabel: 'Thường xuyên', color: '#15803D' },
  { key: 'baptism', label: 'Số báp-têm', shortLabel: 'Báp-têm', color: '#DC2626', isSumInAggregate: true },
];

export const DEFAULT_TREND_METRICS: AnalyticsMetricKey[] = [
  'lordsTable',
  'homeMeeting',
  'smallGroup',
  'regular',
];

const MEETING_BITS: Record<MeetingKey, number> = {
  prayer: 1,
  gospel: 2,
  homeMeeting: 4,
  smallGroup: 8,
  lordsTable: 16,
  prophesying: 32,
  lifeStudy: 64,
};

const GROUP_BREAKDOWN_ORDER: { code: string; label: string; color: string; match: (cat: MemberCategory) => boolean }[] = [
  { code: 'SV', label: 'Sinh viên', color: '#2563EB', match: (c) => c.startsWith('SV') },
  { code: 'TNDL', label: 'TNDL', color: '#0D9488', match: (c) => c === 'TN đi làm' },
  { code: 'GDT', label: 'GDT', color: '#D97706', match: (c) => c === 'Gia đình trẻ' },
  { code: 'TLAO', label: 'TLAO', color: '#475569', match: (c) => c === 'Trung lão' },
  { code: 'TEEN', label: 'TEEN', color: '#7C3AED', match: (c) => c === 'Thiếu niên' },
  { code: 'Mới', label: 'Mới', color: '#DC2626', match: (c) => c === 'Mới' },
];

export interface DeltaInfo {
  diff: number;
  percent: number;
  direction: 'up' | 'down' | 'flat';
}

export interface ComparisonRow {
  key: AnalyticsMetricKey;
  label: string;
  shortLabel: string;
  color: string;
  cells: (number | null)[];
  currentValue: number;
  previousValue: number;
  delta: DeltaInfo;
  monthAvg?: number;   // Used in 'week' mode
  annualTarget?: number; // Used in 'year' mode
}

export interface ComparisonColumnDef {
  id: string;
  label: string;
  subLabel?: string;
}

export interface TrendPoint {
  label: string;
  fullLabel: string;
  prayer: number | null;
  gospel: number | null;
  homeMeeting: number | null;
  smallGroup: number | null;
  lordsTable: number | null;
  prophesying: number | null;
  lifeStudy: number | null;
  regular: number | null;
  baptism: number;
}

export interface BarComparePoint {
  key: AnalyticsMetricKey;
  name: string;
  fullName: string;
  current: number;
  previous: number;
  diff: number;
  percent: number;
  direction: 'up' | 'down' | 'flat';
}

export interface GroupContributionSlice {
  code: string;
  label: string;
  value: number; // attendance participations OR member count fallback
  memberCount: number;
  percent: number;
  color: string;
}

export interface KpiSummary {
  totalMembers: number;
  baptismsInPeriod: number;
  baptismsPrevPeriod: number;
  baptismsDelta: DeltaInfo;
  lordsTableValue: number;
  lordsTableDelta: DeltaInfo;
  regularValue: number;
  regularDelta: DeltaInfo;
  topGainer: ComparisonRow | null;
  topDropper: ComparisonRow | null;
}

export interface CoreMeetingsWeekPoint {
  weekKey: string;
  weekLabel: string;
  dateRange: string;
  hasData: boolean;
  homeMeeting: number | null;
  smallGroup: number | null;
  lordsTable: number | null;
}

export interface CoreMeetingsComparison {
  monthLabel: string;
  prevMonthLabel: string;
  recordedWeeks: number;
  prevMonthRecordedWeeks: number;
  weeks: CoreMeetingsWeekPoint[];
  curMonthAvg: {
    homeMeeting: number;
    smallGroup: number;
    lordsTable: number;
  };
  prevMonthAvg: {
    homeMeeting: number;
    smallGroup: number;
    lordsTable: number;
  };
  monthDelta: {
    homeMeeting: DeltaInfo;
    smallGroup: DeltaInfo;
    lordsTable: DeltaInfo;
  };
}

export interface AnalyticsSnapshot {
  mode: AnalyticsMode;
  periodLabel: string;
  prevPeriodLabel: string;
  recordedWeeksCount: number;
  prevRecordedWeeksCount: number;
  columns: ComparisonColumnDef[];
  rows: ComparisonRow[];
  barData: BarComparePoint[];
  trendData: TrendPoint[];
  trendSubtitle: string;
  pieData: GroupContributionSlice[];
  pieBasis: 'attendance' | 'members';
  kpi: KpiSummary;
  filteredMemberCount: number;
  coreMeetingsCompare: CoreMeetingsComparison;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function computeDelta(current: number, previous: number): DeltaInfo {
  const diff = round1(current - previous);
  let percent = 0;
  if (previous > 0) {
    percent = Math.round(((current - previous) / previous) * 100);
  } else if (current > 0) {
    percent = 100;
  } else {
    percent = 0;
  }

  const direction: 'up' | 'down' | 'flat' =
    diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat';

  return { diff, percent, direction };
}

function isRecordedWeek(attendance: Record<string, AttendanceWeekDoc>, weekKey: string): boolean {
  const doc = attendance[weekKey];
  return !!doc && Object.keys(doc.records).length > 0;
}

function countBaptismsInDateRange(members: Member[], start: Date, end: Date): number {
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

function countBaptismsInMonths(members: Member[], year: number, months: number[]): number {
  const set = new Set(months);
  return members.filter((m) => {
    if (!m.baptismDate) return false;
    const parts = m.baptismDate.split('-');
    if (parts.length !== 3) return false;
    return Number(parts[0]) === year && set.has(Number(parts[1]));
  }).length;
}

function computeSingleWeekMetrics(
  weekInfo: WeekInfo,
  attendance: Record<string, AttendanceWeekDoc>,
  filteredMembers: Member[],
  memberIds: Set<string>
): Record<AnalyticsMetricKey, number | null> & { hasData: boolean } {
  const hasData = isRecordedWeek(attendance, weekInfo.weekKey);
  const bap = countBaptismsInDateRange(filteredMembers, weekInfo.startDate, weekInfo.endDate);

  if (!hasData) {
    return {
      hasData: false,
      prayer: null,
      gospel: null,
      homeMeeting: null,
      smallGroup: null,
      lordsTable: null,
      prophesying: null,
      lifeStudy: null,
      regular: null,
      baptism: bap,
    };
  }

  const recs = attendance[weekInfo.weekKey].records;
  const counts: Record<MeetingKey, number> = {
    prayer: 0,
    gospel: 0,
    homeMeeting: 0,
    smallGroup: 0,
    lordsTable: 0,
    prophesying: 0,
    lifeStudy: 0,
  };
  let regularCount = 0;

  memberIds.forEach((mid) => {
    const mask = recs[mid];
    if (mask && mask > 0) {
      regularCount += 1;
      (Object.keys(MEETING_BITS) as MeetingKey[]).forEach((mk) => {
        if (isAttending(mask, MEETING_BITS[mk])) {
          counts[mk] += 1;
        }
      });
    }
  });

  return {
    hasData: true,
    ...counts,
    regular: regularCount,
    baptism: bap,
  };
}

function averagePositive(values: (number | null)[]): number {
  const valid = values.filter((v): v is number => v !== null && v > 0);
  if (valid.length === 0) return 0;
  if (valid.length >= 3) {
    const sorted = [...valid].sort((a, b) => a - b);
    const trimmed = sorted.slice(1, sorted.length - 1);
    return round1(trimmed.reduce((sum, v) => sum + v, 0) / trimmed.length);
  }
  return round1(valid.reduce((sum, v) => sum + v, 0) / valid.length);
}

function computeRegularUniqueForWeeks(
  weeks: WeekInfo[],
  attendance: Record<string, AttendanceWeekDoc>,
  memberIds: Set<string>
): number {
  const set = new Set<string>();
  weeks.forEach((w) => {
    const doc = attendance[w.weekKey];
    if (!doc) return;
    memberIds.forEach((mid) => {
      const mask = doc.records[mid];
      if (mask && mask > 0) set.add(mid);
    });
  });
  return set.size;
}

function countParticipationsForMembers(
  weeks: WeekInfo[],
  attendance: Record<string, AttendanceWeekDoc>,
  memberIds: Set<string>
): number {
  let total = 0;
  weeks.forEach((w) => {
    const doc = attendance[w.weekKey];
    if (!doc) return;
    memberIds.forEach((mid) => {
      const mask = doc.records[mid];
      if (!mask) return;
      (Object.keys(MEETING_BITS) as MeetingKey[]).forEach((mk) => {
        if (isAttending(mask, MEETING_BITS[mk])) {
          total += 1;
        }
      });
    });
  });
  return total;
}

function computePieBreakdown(
  filteredMembers: Member[],
  weeks: WeekInfo[],
  attendance: Record<string, AttendanceWeekDoc>
): { data: GroupContributionSlice[]; basis: 'attendance' | 'members' } {
  const rawSlices = GROUP_BREAKDOWN_ORDER.map((g) => {
    const grpMembers = filteredMembers.filter((m) => g.match(m.category));
    const grpIds = new Set(grpMembers.map((m) => m.id));
    const participations = countParticipationsForMembers(weeks, attendance, grpIds);
    return {
      code: g.code,
      label: g.label,
      color: g.color,
      memberCount: grpMembers.length,
      participations,
    };
  });

  const totalParticipations = rawSlices.reduce((s, x) => s + x.participations, 0);
  const basis: 'attendance' | 'members' = totalParticipations > 0 ? 'attendance' : 'members';

  const nonZero = rawSlices
    .map((x) => ({
      code: x.code,
      label: x.label,
      color: x.color,
      memberCount: x.memberCount,
      value: basis === 'attendance' ? x.participations : x.memberCount,
    }))
    .filter((x) => x.value > 0);

  const denom = nonZero.reduce((s, x) => s + x.value, 0);
  const data: GroupContributionSlice[] = nonZero
    .map((x) => ({
      ...x,
      percent: denom > 0 ? Math.round((x.value / denom) * 100) : 0,
    }))
    .sort((a, b) => b.value - a.value);

  return { data, basis };
}

function buildMeetingAggregateForWeeks(
  weeks: WeekInfo[],
  attendance: Record<string, AttendanceWeekDoc>,
  filteredMembers: Member[],
  memberIds: Set<string>,
  baptismCountOverride?: number
): { values: Record<AnalyticsMetricKey, number>; recordedWeeks: number } {
  const perWeek = weeks.map((w) =>
    computeSingleWeekMetrics(w, attendance, filteredMembers, memberIds)
  );
  const recordedWeeks = perWeek.filter((w) => w.hasData).length;

  const values: Record<AnalyticsMetricKey, number> = {
    prayer: averagePositive(perWeek.map((w) => w.prayer)),
    gospel: averagePositive(perWeek.map((w) => w.gospel)),
    homeMeeting: averagePositive(perWeek.map((w) => w.homeMeeting)),
    smallGroup: averagePositive(perWeek.map((w) => w.smallGroup)),
    lordsTable: averagePositive(perWeek.map((w) => w.lordsTable)),
    prophesying: averagePositive(perWeek.map((w) => w.prophesying)),
    lifeStudy: averagePositive(perWeek.map((w) => w.lifeStudy)),
    regular: computeRegularUniqueForWeeks(weeks, attendance, memberIds),
    baptism:
      baptismCountOverride !== undefined
        ? baptismCountOverride
        : perWeek.reduce((sum, w) => sum + (w.baptism ?? 0), 0),
  };

  return { values, recordedWeeks };
}

function getPreviousMonth(year: number, month: number): { year: number; month: number } {
  if (month === 1) return { year: year - 1, month: 12 };
  return { year, month: month - 1 };
}

function mapTargetKey(key: AnalyticsMetricKey): MeetingKey | 'baptism' | 'totalMembers' | null {
  if (key === 'regular') return 'totalMembers';
  return key;
}

export function buildAnalyticsSnapshot(params: {
  mode: AnalyticsMode;
  selectedWeekKey: string;
  selectedYear: number;
  selectedMonth: number;
  yearGranularity: YearGranularity;
  categoryFilter: AnalyticsCategoryFilter;
  groupFilter: string;
  members: Member[];
  attendance: Record<string, AttendanceWeekDoc>;
  targets: Record<number, TargetYearDoc>;
}): AnalyticsSnapshot {
  const {
    mode,
    selectedWeekKey,
    selectedYear,
    selectedMonth,
    yearGranularity,
    categoryFilter,
    groupFilter,
    members,
    attendance,
    targets,
  } = params;

  const filteredMembers = getChurchReportMembers(members).filter((m) => {
    if (!m.isActive) return false;
    if (categoryFilter === 'SV') {
      if (!m.category.startsWith('SV')) return false;
    } else if (categoryFilter !== 'ALL' && m.category !== categoryFilter) {
      return false;
    }
    if (groupFilter !== 'ALL' && m.group !== groupFilter) return false;
    return true;
  });
  const memberIds = new Set(filteredMembers.map((m) => m.id));

  let periodLabel = '';
  let prevPeriodLabel = '';
  let recordedWeeksCount = 0;
  let prevRecordedWeeksCount = 0;
  let columns: ComparisonColumnDef[] = [];
  let rows: ComparisonRow[] = [];
  let trendData: TrendPoint[] = [];
  let trendSubtitle = '';
  let pieWeeks: WeekInfo[] = [];

  if (mode === 'week') {
    const curWeek = getWeekInfoFromKey(selectedWeekKey);
    const prevWeekKey = shiftWeekKey(selectedWeekKey, -1);
    const prevWeek = getWeekInfoFromKey(prevWeekKey);
    const monthWeeks = getWeeksInMonth(curWeek.year, curWeek.month);

    const curData = computeSingleWeekMetrics(curWeek, attendance, filteredMembers, memberIds);
    const prevData = computeSingleWeekMetrics(prevWeek, attendance, filteredMembers, memberIds);
    const monthAgg = buildMeetingAggregateForWeeks(
      monthWeeks,
      attendance,
      filteredMembers,
      memberIds,
      countBaptismsInMonths(filteredMembers, curWeek.year, [curWeek.month])
    );

    periodLabel = `Tuần ${curWeek.weekNumber} (${formatWeekRangeVN(curWeek.startDate, curWeek.endDate)})`;
    prevPeriodLabel = `Tuần ${prevWeek.weekNumber} (${formatWeekRangeVN(prevWeek.startDate, prevWeek.endDate)})`;
    recordedWeeksCount = curData.hasData ? 1 : 0;
    prevRecordedWeeksCount = prevData.hasData ? 1 : 0;
    pieWeeks = [curWeek];

    columns = [
      { id: 'current', label: 'Tuần này', subLabel: formatWeekRangeVN(curWeek.startDate, curWeek.endDate) },
      { id: 'prev', label: 'Tuần trước', subLabel: formatWeekRangeVN(prevWeek.startDate, prevWeek.endDate) },
    ];

    rows = ANALYTICS_METRICS.map((def) => {
      const currentValue = curData[def.key] ?? 0;
      const previousValue = prevData[def.key] ?? 0;
      return {
        key: def.key,
        label: def.label,
        shortLabel: def.shortLabel,
        color: def.color,
        cells: [curData[def.key], prevData[def.key]],
        currentValue,
        previousValue,
        delta: computeDelta(currentValue, previousValue),
        monthAvg: monthAgg.values[def.key],
      };
    });

    trendData = monthWeeks.map((w, idx) => {
      const d = computeSingleWeekMetrics(w, attendance, filteredMembers, memberIds);
      return {
        label: `Tuần ${idx + 1}`,
        fullLabel: `Tuần ${idx + 1} (${formatWeekRangeVN(w.startDate, w.endDate)})`,
        prayer: d.prayer,
        gospel: d.gospel,
        homeMeeting: d.homeMeeting,
        smallGroup: d.smallGroup,
        lordsTable: d.lordsTable,
        prophesying: d.prophesying,
        lifeStudy: d.lifeStudy,
        regular: d.regular,
        baptism: d.baptism ?? 0,
      };
    });
    trendSubtitle = `Xu hướng qua các tuần trong Tháng ${curWeek.month}/${curWeek.year}`;
  } else if (mode === 'month') {
    const curWeeks = getWeeksInMonth(selectedYear, selectedMonth);
    const prevRef = getPreviousMonth(selectedYear, selectedMonth);
    const prevWeeks = getWeeksInMonth(prevRef.year, prevRef.month);

    const perWeek = Array.from({ length: 5 }, (_, i) => {
      const w = curWeeks[i];
      return w ? computeSingleWeekMetrics(w, attendance, filteredMembers, memberIds) : null;
    });

    const curAgg = buildMeetingAggregateForWeeks(
      curWeeks,
      attendance,
      filteredMembers,
      memberIds,
      countBaptismsInMonths(filteredMembers, selectedYear, [selectedMonth])
    );
    const prevAgg = buildMeetingAggregateForWeeks(
      prevWeeks,
      attendance,
      filteredMembers,
      memberIds,
      countBaptismsInMonths(filteredMembers, prevRef.year, [prevRef.month])
    );

    periodLabel = `Tháng ${selectedMonth}/${selectedYear}`;
    prevPeriodLabel = `Tháng ${prevRef.month}/${prevRef.year}`;
    recordedWeeksCount = curAgg.recordedWeeks;
    prevRecordedWeeksCount = prevAgg.recordedWeeks;
    pieWeeks = curWeeks;

    columns = Array.from({ length: 5 }, (_, i) => {
      const w = curWeeks[i];
      return {
        id: `w${i + 1}`,
        label: `Tuần ${i + 1}`,
        subLabel: w ? formatWeekRangeVN(w.startDate, w.endDate) : undefined,
      };
    });

    rows = ANALYTICS_METRICS.map((def) => {
      const cells = perWeek.map((pw) => (pw ? pw[def.key] : null));
      const currentValue = curAgg.values[def.key];
      const previousValue = prevAgg.values[def.key];
      return {
        key: def.key,
        label: def.label,
        shortLabel: def.shortLabel,
        color: def.color,
        cells,
        currentValue,
        previousValue,
        delta: computeDelta(currentValue, previousValue),
      };
    });

    trendData = curWeeks.map((w, idx) => {
      const d = computeSingleWeekMetrics(w, attendance, filteredMembers, memberIds);
      return {
        label: `Tuần ${idx + 1}`,
        fullLabel: `Tuần ${idx + 1} (${formatWeekRangeVN(w.startDate, w.endDate)})`,
        prayer: d.prayer,
        gospel: d.gospel,
        homeMeeting: d.homeMeeting,
        smallGroup: d.smallGroup,
        lordsTable: d.lordsTable,
        prophesying: d.prophesying,
        lifeStudy: d.lifeStudy,
        regular: d.regular,
        baptism: d.baptism ?? 0,
      };
    });
    trendSubtitle = `Xu hướng qua ${curWeeks.length} tuần của Tháng ${selectedMonth}/${selectedYear}`;
  } else {
    // Year mode
    const curMonths = Array.from({ length: 12 }, (_, i) => i + 1);
    const curMonthWeeks = curMonths.map((mo) => getWeeksInMonth(selectedYear, mo));
    const prevMonthWeeks = curMonths.map((mo) => getWeeksInMonth(selectedYear - 1, mo));

    const allCurWeeks = curMonthWeeks.flat();
    const allPrevWeeks = prevMonthWeeks.flat();

    const curMonthAggs = curMonths.map((mo, idx) =>
      buildMeetingAggregateForWeeks(
        curMonthWeeks[idx],
        attendance,
        filteredMembers,
        memberIds,
        countBaptismsInMonths(filteredMembers, selectedYear, [mo])
      )
    );

    const curYearAgg = buildMeetingAggregateForWeeks(
      allCurWeeks,
      attendance,
      filteredMembers,
      memberIds,
      countBaptismsInMonths(filteredMembers, selectedYear, curMonths)
    );
    const prevYearAgg = buildMeetingAggregateForWeeks(
      allPrevWeeks,
      attendance,
      filteredMembers,
      memberIds,
      countBaptismsInMonths(filteredMembers, selectedYear - 1, curMonths)
    );

    periodLabel = `Năm ${selectedYear}`;
    prevPeriodLabel = `Năm ${selectedYear - 1}`;
    recordedWeeksCount = curYearAgg.recordedWeeks;
    prevRecordedWeeksCount = prevYearAgg.recordedWeeks;
    pieWeeks = allCurWeeks;

    const targetDoc = targets[selectedYear];

    if (yearGranularity === 'quarter') {
      const quarters: (1 | 2 | 3 | 4)[] = [1, 2, 3, 4];
      columns = quarters.map((q) => ({
        id: `q${q}`,
        label: `Q${q}`,
        subLabel: getQuarterLabel(q),
      }));
      const qAggs = quarters.map((q) => {
        const ms = getQuarterMonths(q);
        const ws = ms.flatMap((mo) => curMonthWeeks[mo - 1]);
        return buildMeetingAggregateForWeeks(
          ws,
          attendance,
          filteredMembers,
          memberIds,
          countBaptismsInMonths(filteredMembers, selectedYear, ms)
        );
      });

      rows = ANALYTICS_METRICS.map((def) => {
        const cells = qAggs.map((qa) => {
          if (def.key === 'baptism') return qa.values.baptism;
          return qa.recordedWeeks > 0 ? qa.values[def.key] : null;
        });
        const tk = mapTargetKey(def.key);
        const annualTarget = tk && targetDoc?.items[tk] ? targetDoc.items[tk].annual : 0;
        return {
          key: def.key,
          label: def.label,
          shortLabel: def.shortLabel,
          color: def.color,
          cells,
          currentValue: curYearAgg.values[def.key],
          previousValue: prevYearAgg.values[def.key],
          delta: computeDelta(curYearAgg.values[def.key], prevYearAgg.values[def.key]),
          annualTarget,
        };
      });
    } else {
      columns = curMonths.map((mo) => ({
        id: `m${mo}`,
        label: `T${mo}`,
      }));

      rows = ANALYTICS_METRICS.map((def) => {
        const cells = curMonthAggs.map((ma) => {
          if (def.key === 'baptism') return ma.values.baptism;
          return ma.recordedWeeks > 0 ? ma.values[def.key] : null;
        });
        const tk = mapTargetKey(def.key);
        const annualTarget = tk && targetDoc?.items[tk] ? targetDoc.items[tk].annual : 0;
        return {
          key: def.key,
          label: def.label,
          shortLabel: def.shortLabel,
          color: def.color,
          cells,
          currentValue: curYearAgg.values[def.key],
          previousValue: prevYearAgg.values[def.key],
          delta: computeDelta(curYearAgg.values[def.key], prevYearAgg.values[def.key]),
          annualTarget,
        };
      });
    }

    trendData = curMonths.map((mo, idx) => {
      const ma = curMonthAggs[idx];
      const hasRec = ma.recordedWeeks > 0;
      return {
        label: `T${mo}`,
        fullLabel: `Tháng ${mo}/${selectedYear}`,
        prayer: hasRec ? ma.values.prayer : null,
        gospel: hasRec ? ma.values.gospel : null,
        homeMeeting: hasRec ? ma.values.homeMeeting : null,
        smallGroup: hasRec ? ma.values.smallGroup : null,
        lordsTable: hasRec ? ma.values.lordsTable : null,
        prophesying: hasRec ? ma.values.prophesying : null,
        lifeStudy: hasRec ? ma.values.lifeStudy : null,
        regular: hasRec ? ma.values.regular : null,
        baptism: ma.values.baptism,
      };
    });
    trendSubtitle = `Xu hướng qua 12 tháng trong Năm ${selectedYear}`;
  }

  const barData: BarComparePoint[] = rows.map((r) => ({
    key: r.key,
    name: r.shortLabel,
    fullName: r.label,
    current: r.currentValue,
    previous: r.previousValue,
    diff: r.delta.diff,
    percent: r.delta.percent,
    direction: r.delta.direction,
  }));

  const pie = computePieBreakdown(filteredMembers, pieWeeks, attendance);

  // KPI calculations
  const lordsRow = rows.find((r) => r.key === 'lordsTable');
  const regularRow = rows.find((r) => r.key === 'regular');
  const baptismRow = rows.find((r) => r.key === 'baptism');

  const gainers = rows
    .filter((r) => r.delta.diff > 0)
    .sort((a, b) => b.delta.percent - a.delta.percent || b.delta.diff - a.delta.diff);
  const droppers = rows
    .filter((r) => r.delta.diff < 0)
    .sort((a, b) => a.delta.percent - b.delta.percent || a.delta.diff - b.delta.diff);

  const kpi: KpiSummary = {
    totalMembers: filteredMembers.length,
    baptismsInPeriod: baptismRow?.currentValue ?? 0,
    baptismsPrevPeriod: baptismRow?.previousValue ?? 0,
    baptismsDelta: baptismRow?.delta ?? { diff: 0, percent: 0, direction: 'flat' },
    lordsTableValue: lordsRow?.currentValue ?? 0,
    lordsTableDelta: lordsRow?.delta ?? { diff: 0, percent: 0, direction: 'flat' },
    regularValue: regularRow?.currentValue ?? 0,
    regularDelta: regularRow?.delta ?? { diff: 0, percent: 0, direction: 'flat' },
    topGainer: gainers[0] ?? null,
    topDropper: droppers[0] ?? null,
  };

  // Dedicated 3-column comparison: Tư gia, Nhóm tổ, Bàn-Chúa across all weeks of the active month vs previous month average
  const activeMonthRef =
    mode === 'week'
      ? (() => {
          const w = getWeekInfoFromKey(selectedWeekKey);
          return { year: w.year, month: w.month };
        })()
      : { year: selectedYear, month: selectedMonth };

  const prevMonthRef = getPreviousMonth(activeMonthRef.year, activeMonthRef.month);
  const activeMonthWeeks = getWeeksInMonth(activeMonthRef.year, activeMonthRef.month);
  const prevMonthWeeks = getWeeksInMonth(prevMonthRef.year, prevMonthRef.month);

  const activeMonthAgg = buildMeetingAggregateForWeeks(
    activeMonthWeeks,
    attendance,
    filteredMembers,
    memberIds,
    0
  );
  const prevMonthAgg = buildMeetingAggregateForWeeks(
    prevMonthWeeks,
    attendance,
    filteredMembers,
    memberIds,
    0
  );

  const coreMeetingsCompare: CoreMeetingsComparison = {
    monthLabel: `Tháng ${activeMonthRef.month}/${activeMonthRef.year}`,
    prevMonthLabel: `Tháng ${prevMonthRef.month}/${prevMonthRef.year}`,
    recordedWeeks: activeMonthAgg.recordedWeeks,
    prevMonthRecordedWeeks: prevMonthAgg.recordedWeeks,
    weeks: activeMonthWeeks.map((w, idx) => {
      const d = computeSingleWeekMetrics(w, attendance, filteredMembers, memberIds);
      return {
        weekKey: w.weekKey,
        weekLabel: `Tuần ${idx + 1}`,
        dateRange: formatWeekRangeVN(w.startDate, w.endDate),
        hasData: d.hasData,
        homeMeeting: d.homeMeeting,
        smallGroup: d.smallGroup,
        lordsTable: d.lordsTable,
      };
    }),
    curMonthAvg: {
      homeMeeting: activeMonthAgg.values.homeMeeting,
      smallGroup: activeMonthAgg.values.smallGroup,
      lordsTable: activeMonthAgg.values.lordsTable,
    },
    prevMonthAvg: {
      homeMeeting: prevMonthAgg.values.homeMeeting,
      smallGroup: prevMonthAgg.values.smallGroup,
      lordsTable: prevMonthAgg.values.lordsTable,
    },
    monthDelta: {
      homeMeeting: computeDelta(
        activeMonthAgg.values.homeMeeting,
        prevMonthAgg.values.homeMeeting
      ),
      smallGroup: computeDelta(
        activeMonthAgg.values.smallGroup,
        prevMonthAgg.values.smallGroup
      ),
      lordsTable: computeDelta(
        activeMonthAgg.values.lordsTable,
        prevMonthAgg.values.lordsTable
      ),
    },
  };

  return {
    mode,
    periodLabel,
    prevPeriodLabel,
    recordedWeeksCount,
    prevRecordedWeeksCount,
    columns,
    rows,
    barData,
    trendData,
    trendSubtitle,
    pieData: pie.data,
    pieBasis: pie.basis,
    kpi,
    filteredMemberCount: filteredMembers.length,
    coreMeetingsCompare,
  };
}
