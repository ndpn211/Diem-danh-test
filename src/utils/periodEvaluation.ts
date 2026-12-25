import { MEETINGS } from '../types';
import type { AnalyticsMode, AnalyticsSnapshot } from './statsAnalytics';

export type Granularity = 'week' | 'month' | 'year';

export interface ContentMetric {
  id: number;
  name: string;
  avg: number | null;       // TB/buổi (hoặc TB/tuần/tháng)
  total: number | null;     // Tổng lượt
  deltaPct: number | null;  // % so với kỳ trước
}

export interface PeriodStats {
  granularity: Granularity;
  periodKey: string;        // VD: "2026-W52", "2026-12", "2026"
  periodLabel: string;      // VD: "Tuần 52/2026", "Tháng 12/2026", "Năm 2026"
  syncedCount: number;      // số tuần/đơn vị có dữ liệu trong kỳ
  expectedCount: number;    // tổng số tuần/đơn vị dự kiến trong kỳ
  items: ContentMetric[];   // 7 nội dung
}

export interface EvaluationTableRow {
  metricId: number;     // Mã gốc 1..7 để đối chiếu xuất file
  metricName: string;
  avgText: string;
  totalText: string;
  deltaText: string;
  statusLabel: string;
  statusTone: 'empty' | 'strong-down' | 'down' | 'flat' | 'up';
  actionText: string;
}

export interface RankedEvaluationRow extends EvaluationTableRow {
  stt: number;          // STT hiển thị: 1, 2, 3...
}

export type EvaluationSortBy = 'default' | 'deltaAsc' | 'deltaDesc';

export function withDisplayStt(
  rows: EvaluationTableRow[],
  options?: {
    sortBy?: EvaluationSortBy;
    parseDelta?: (deltaText: string) => number;
  }
): RankedEvaluationRow[] {
  const sortBy = options?.sortBy ?? 'default';
  const parseDelta = options?.parseDelta ?? ((t: string) => Number.parseFloat(t));

  const list = [...rows];

  if (sortBy === 'deltaAsc' || sortBy === 'deltaDesc') {
    list.sort((a, b) => {
      const da = parseDelta(a.deltaText);
      const db = parseDelta(b.deltaText);
      const aValid = Number.isFinite(da);
      const bValid = Number.isFinite(db);

      // Đưa "Chưa có dữ liệu" xuống cuối để STT top 1..n phản ánh đúng số liệu
      if (!aValid && !bValid) return a.metricId - b.metricId;
      if (!aValid) return 1;
      if (!bValid) return -1;

      return sortBy === 'deltaAsc' ? da - db : db - da;
    });
  } else {
    list.sort((a, b) => a.metricId - b.metricId);
  }

  return list.map((row, idx) => ({
    ...row,
    stt: idx + 1,
  }));
}

export interface PeriodEvaluation {
  hasData: boolean;
  periodKey: string;
  periodLabel: string;
  highlightSummary: string;
  coverageText: string;
  rows: EvaluationTableRow[];
}

const EMPTY_TEXT = 'Chưa có dữ liệu';

export function makePeriodKey(
  mode: AnalyticsMode,
  selectedWeekKey: string,
  selectedYear: number,
  selectedMonth: number
): string {
  if (mode === 'week') return selectedWeekKey;
  if (mode === 'month') return `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
  return String(selectedYear);
}

/**
 * Converts an AnalyticsSnapshot into strict per-period stats for the 7 meetings.
 * Never fabricates 0s or falls back to another period when recordedWeeksCount === 0.
 */
export function buildPeriodStatsFromSnapshot(params: {
  snapshot: AnalyticsSnapshot;
  mode: AnalyticsMode;
  selectedWeekKey: string;
  selectedYear: number;
  selectedMonth: number;
}): PeriodStats {
  const { snapshot, mode, selectedWeekKey, selectedYear, selectedMonth } = params;
  const periodKey = makePeriodKey(mode, selectedWeekKey, selectedYear, selectedMonth);
  const syncedCount = snapshot.recordedWeeksCount;
  const expectedCount =
    mode === 'week'
      ? 1
      : Math.max(snapshot.columns.length, syncedCount, 1);

  const hasCurrentData = syncedCount > 0;
  const hasPrevData = snapshot.prevRecordedWeeksCount > 0;

  const items: ContentMetric[] = MEETINGS.map((meeting, idx) => {
    const row = snapshot.rows.find((r) => r.key === meeting.key);
    if (!hasCurrentData || !row) {
      return {
        id: idx + 1,
        name: meeting.label,
        avg: null,
        total: null,
        deltaPct: null,
      };
    }

    const numericCells = row.cells.filter(
      (c): c is number => c !== null && Number.isFinite(c)
    );
    const total =
      mode === 'week'
        ? (Number.isFinite(row.currentValue) ? row.currentValue : null)
        : numericCells.length > 0
          ? numericCells.reduce((sum, v) => sum + v, 0)
          : (Number.isFinite(row.currentValue) ? row.currentValue : null);
    const avg = Number.isFinite(row.currentValue)
      ? Math.round(row.currentValue * 10) / 10
      : null;

    let deltaPct: number | null = null;
    if (
      hasPrevData &&
      Number.isFinite(row.previousValue) &&
      row.previousValue > 0 &&
      Number.isFinite(row.currentValue)
    ) {
      deltaPct = ((row.currentValue - row.previousValue) / row.previousValue) * 100;
    }

    return {
      id: idx + 1,
      name: meeting.label,
      avg,
      total,
      deltaPct,
    };
  });

  return {
    granularity: mode,
    periodKey,
    periodLabel: snapshot.periodLabel,
    syncedCount,
    expectedCount,
    items,
  };
}

export function buildPeriodEvaluation(stats?: PeriodStats | null): PeriodEvaluation {
  if (!stats || !stats.items || stats.items.length === 0) {
    return {
      hasData: false,
      periodKey: stats?.periodKey ?? '',
      periodLabel: stats?.periodLabel ?? EMPTY_TEXT,
      highlightSummary: EMPTY_TEXT,
      coverageText: EMPTY_TEXT,
      rows: [],
    };
  }

  const unitLabel = stats.granularity === 'year' ? 'tháng' : 'tuần';
  const validItems = stats.items.filter(
    (x) => x.total !== null && Number.isFinite(x.total)
  );

  if (validItems.length === 0 || stats.syncedCount === 0) {
    return {
      hasData: false,
      periodKey: stats.periodKey,
      periodLabel: stats.periodLabel,
      highlightSummary: `${stats.periodLabel}: ${EMPTY_TEXT}.`,
      coverageText: `0/${stats.expectedCount} ${unitLabel} có dữ liệu`,
      rows: stats.items.map((item) => ({
        metricId: item.id,
        metricName: item.name,
        avgText: EMPTY_TEXT,
        totalText: EMPTY_TEXT,
        deltaText: EMPTY_TEXT,
        statusLabel: EMPTY_TEXT,
        statusTone: 'empty',
        actionText: 'Chờ đồng bộ số liệu trước khi đánh giá',
      })),
    };
  }

  const withDelta = validItems.filter(
    (x) => x.deltaPct !== null && Number.isFinite(x.deltaPct)
  );
  const sortedByDelta = [...withDelta].sort((a, b) => a.deltaPct! - b.deltaPct!);
  const worst = sortedByDelta[0];
  const best = sortedByDelta.length > 0 ? sortedByDelta[sortedByDelta.length - 1] : undefined;

  const rows: EvaluationTableRow[] = stats.items.map((item) => {
    const hasItemData = item.total !== null && Number.isFinite(item.total);
    if (!hasItemData) {
      return {
        metricId: item.id,
        metricName: item.name,
        avgText: EMPTY_TEXT,
        totalText: EMPTY_TEXT,
        deltaText: EMPTY_TEXT,
        statusLabel: EMPTY_TEXT,
        statusTone: 'empty',
        actionText: 'Kiểm tra nguồn nhập của mục này',
      };
    }

    const delta = item.deltaPct;
    let statusLabel = EMPTY_TEXT;
    let statusTone: EvaluationTableRow['statusTone'] = 'empty';
    let actionText = 'Theo dõi thêm kỳ sau';

    if (delta !== null && Number.isFinite(delta)) {
      if (delta <= -15) {
        statusLabel = 'Giảm mạnh';
        statusTone = 'strong-down';
        actionText = 'Ưu tiên thăm viếng / rà soát nhóm vắng';
      } else if (delta < 0) {
        statusLabel = 'Giảm nhẹ';
        statusTone = 'down';
        actionText = 'Nhắc tham dự & giữ nhịp nhóm';
      } else if (delta === 0) {
        statusLabel = 'Đi ngang';
        statusTone = 'flat';
        actionText = 'Duy trì ổn định';
      } else {
        statusLabel = 'Tăng';
        statusTone = 'up';
        actionText = 'Giữ đà & nhân rộng cách làm';
      }
    }

    return {
      metricId: item.id,
      metricName: item.name,
      avgText: item.avg !== null ? `${item.avg}` : EMPTY_TEXT,
      totalText: `${item.total}`,
      deltaText:
        delta !== null && Number.isFinite(delta)
          ? `${delta > 0 ? '+' : ''}${delta.toFixed(1)}%`
          : EMPTY_TEXT,
      statusLabel,
      statusTone,
      actionText,
    };
  });

  let highlightSummary = `${stats.periodLabel}: đã có số liệu, chưa đủ kỳ trước để so sánh.`;
  if (worst && worst.deltaPct !== null) {
    if (worst.deltaPct < 0) {
      const bestSuffix =
        best && best.deltaPct !== null && best.deltaPct > 0 && best.name !== worst.name
          ? ` Tích cực nhất: ${best.name} (+${best.deltaPct.toFixed(1)}%).`
          : '';
      highlightSummary = `${stats.periodLabel}: giảm sâu nhất là ${worst.name} (${worst.deltaPct.toFixed(1)}%).${bestSuffix}`;
    } else if (best && best.deltaPct !== null && best.deltaPct > 0) {
      highlightSummary = `${stats.periodLabel}: không có mục giảm; tăng tốt nhất là ${best.name} (+${best.deltaPct.toFixed(1)}%).`;
    } else {
      highlightSummary = `${stats.periodLabel}: các nội dung đi ngang so với kỳ trước.`;
    }
  }

  return {
    hasData: true,
    periodKey: stats.periodKey,
    periodLabel: stats.periodLabel,
    highlightSummary,
    coverageText: `${stats.syncedCount}/${stats.expectedCount} ${unitLabel} có dữ liệu`,
    rows,
  };
}
