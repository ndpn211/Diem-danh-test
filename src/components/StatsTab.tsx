import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileDown,
  FileSpreadsheet,
  Filter,
  GitCompareArrows,
  Loader2,
  RotateCcw,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  AttendanceWeekDoc,
  FollowUpItem,
  isInStudentDorm,
  Member,
  TargetYearDoc,
} from '../types';
import { exportSectionsToPDF } from '../utils/export';
import { DisplayPreferences } from '../hooks/useDisplayPrefs';
import { useBackButton } from '../hooks/useBackButton';
import { GroupChartExportModal } from './GroupChartExportModal';
import { MonthlyReportExportModal } from './MonthlyReportExportModal';
import { StatsCharts, StatsChartsPdfSheet } from './StatsCharts';
import { PeriodEvaluationBlock } from './PeriodEvaluationBlock';
import { buildPeriodStatsFromSnapshot } from '../utils/periodEvaluation';
import {
  AnalyticsCategoryFilter,
  AnalyticsMetricKey,
  AnalyticsMode,
  buildAnalyticsSnapshot,
  DEFAULT_TREND_METRICS,
  DeltaInfo,
  YearGranularity,
} from '../utils/statsAnalytics';
import {
  formatDateVN,
  getWeekInfoFromKey,
  getWeeksInYear,
  shiftWeekKey,
} from '../utils/dates';
import { computeMonthlyTurnover, getMemberStatusForMonth, makeMonthKey } from '../utils/memberTurnover';

interface StatsTabProps {
  members: Member[];
  groups: string[];
  attendance: Record<string, AttendanceWeekDoc>;
  targets: Record<number, TargetYearDoc>;
  followups: FollowUpItem[];
  selectedWeekKey: string;
  onSelectWeekKey: (wk: string) => void;
  selectedYear: number;
  onSelectYear: (y: number) => void;
  selectedMonth: number;
  onSelectMonth: (m: number) => void;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
  displayPrefs: DisplayPreferences;
  workspaceLabel?: string;
  workspaceShortName?: string;
  workspaceSlug?: string;
  exportPdfTrigger?: number;
  onExportPdfTriggerHandled?: () => void;
}

const MODE_BUTTONS: { id: AnalyticsMode; label: string }[] = [
  { id: 'week', label: 'Theo Tuần' },
  { id: 'month', label: 'Theo Tháng' },
  { id: 'year', label: 'Theo Năm' },
];

const STATS_CATEGORY_OPTIONS: { id: AnalyticsCategoryFilter; label: string }[] = [
  { id: 'ALL', label: 'Tất cả' },
  { id: 'Thiếu niên', label: 'Thiếu niên' },
  { id: 'SV', label: 'Sinh viên (SV1–SV6)' },
  { id: 'SV1', label: 'SV1' },
  { id: 'SV2', label: 'SV2' },
  { id: 'SV3', label: 'SV3' },
  { id: 'SV4', label: 'SV4' },
  { id: 'SV5', label: 'SV5' },
  { id: 'SV6', label: 'SV6' },
  { id: 'TN đi làm', label: 'TN đi làm' },
  { id: 'Gia đình trẻ', label: 'Gia đình trẻ' },
  { id: 'Trung lão', label: 'Trung lão' },
  { id: 'Mới', label: 'Mới' },
  { id: 'Thành viên phụ', label: 'Thành viên phụ' },
];

function formatSignedNumber(n: number): string {
  return n > 0 ? `+${n}` : `${n}`;
}

const DeltaText: React.FC<{ delta: DeltaInfo; compact?: boolean }> = ({ delta, compact }) => {
  if (delta.direction === 'up') {
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-m3-primary tabular-nums whitespace-nowrap">
        <span>▲ {formatSignedNumber(Math.round(delta.diff))}</span>
        {!compact && <span>({formatSignedNumber(delta.percent)}%)</span>}
      </span>
    );
  }
  if (delta.direction === 'down') {
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-m3-error tabular-nums whitespace-nowrap">
        <span>▼ {formatSignedNumber(Math.round(delta.diff))}</span>
        {!compact && <span>({formatSignedNumber(delta.percent)}%)</span>}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 font-medium text-m3-on-variant tabular-nums whitespace-nowrap">
      <span>— 0</span>
      {!compact && <span>(0%)</span>}
    </span>
  );
};

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function getPrevComparisonBadge(currentVal: number, prevVal: number | null | undefined, palette: { up: string; down: string; subtle: string }) {
  const hasPrev = typeof prevVal === 'number' && prevVal > 0;
  if (!hasPrev) return { text: '—', color: palette.subtle };
  const curRounded = Math.round(currentVal);
  const prevRounded = Math.round(prevVal);
  const deltaPrev = curRounded - prevRounded;
  const pctPrev = round1(((currentVal - prevVal) / prevVal) * 100);
  if (deltaPrev > 0) return { text: `▲ +${deltaPrev} (+${pctPrev}%)`, color: palette.up };
  if (deltaPrev < 0) return { text: `▼ ${deltaPrev} (${pctPrev}%)`, color: palette.down };
  return { text: '= 0 (0%)', color: palette.subtle };
}

function resolvePeriodTarget(params: {
  mode: AnalyticsMode;
  annualTarget: number;
  monthlyTarget: number;
  weeklyTarget?: number;
  weeksInMonth: number;
}): { label: string; value: number } {
  const { mode, annualTarget, monthlyTarget, weeklyTarget, weeksInMonth } = params;
  if (mode === 'year') {
    return { label: 'MT năm', value: annualTarget > 0 ? Math.round(annualTarget) : 0 };
  }
  if (mode === 'month') {
    const val =
      monthlyTarget > 0
        ? monthlyTarget
        : annualTarget > 0
        ? annualTarget / 12
        : 0;
    return { label: 'MT tháng', value: val > 0 ? Math.round(val) : 0 };
  }
  if (weeklyTarget && weeklyTarget > 0) {
    return { label: 'MT tuần', value: Math.round(weeklyTarget) };
  }
  const divisor = weeksInMonth > 0 ? weeksInMonth : 4;
  const val =
    monthlyTarget > 0
      ? monthlyTarget / divisor
      : annualTarget > 0
      ? annualTarget / 52
      : 0;
  return { label: 'MT tuần', value: val > 0 ? Math.round(val) : 0 };
}

const TargetComparisonCell: React.FC<{
  mode: AnalyticsMode;
  actual: number;
  annualTarget: number;
  monthlyTarget: number;
  weeklyTarget?: number;
  weeksInMonth: number;
  palette: { up: string; down: string; subtle: string; muted: string };
}> = ({ mode, actual, annualTarget, monthlyTarget, weeklyTarget, weeksInMonth, palette }) => {
  const { label, value: targetVal } = resolvePeriodTarget({
    mode,
    annualTarget,
    monthlyTarget,
    weeklyTarget,
    weeksInMonth,
  });

  if (targetVal <= 0) {
    return (
      <span style={{ color: palette.subtle, fontWeight: 500, whiteSpace: 'nowrap' }}>
        Chưa đặt MT
      </span>
    );
  }

  const actualRounded = Math.round(actual);
  const diff = actualRounded - targetVal;
  const pct = round1((actual / targetVal) * 100);
  const isUnder = diff < 0;
  const isOver = diff > 0;
  const statusColor = isUnder ? palette.down : palette.up;
  const statusText = isUnder
    ? `▼ Thiếu ${diff} (${pct}%)`
    : isOver
    ? `▲ Vượt +${diff} (${pct}%)`
    : `= Đạt 0 (100%)`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', lineHeight: 1.25 }}>
      <span style={{ fontSize: '0.6rem', fontWeight: 600, color: palette.muted, whiteSpace: 'nowrap' }}>
        {label}: {targetVal}
      </span>
      <span style={{ fontWeight: 700, color: statusColor, whiteSpace: 'nowrap' }}>
        {statusText}
      </span>
    </div>
  );
};

export const StatsTab: React.FC<StatsTabProps> = ({
  members,
  groups,
  attendance,
  targets,
  selectedWeekKey,
  onSelectWeekKey,
  selectedYear,
  onSelectYear,
  selectedMonth,
  onSelectMonth,
  onToast,
  displayPrefs,
  workspaceLabel = 'PN Tân Phú',
  workspaceShortName = 'Tân Phú',
  workspaceSlug = 'PNTanPhu',
  exportPdfTrigger = 0,
  onExportPdfTriggerHandled,
}) => {
  const [mode, setMode] = useState<AnalyticsMode>('month');
  const [yearGranularity, setYearGranularity] = useState<YearGranularity>('quarter');
  const [showCompare, setShowCompare] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState<AnalyticsCategoryFilter>('ALL');
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [nsvOnly, setNsvOnly] = useState(false);
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  useBackButton(filterModalOpen, () => setFilterModalOpen(false));
  const [timePicker, setTimePicker] = useState<null | 'week' | 'month' | 'year'>(null);
  useBackButton(Boolean(timePicker), () => setTimePicker(null));
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  useBackButton(pdfModalOpen, () => setPdfModalOpen(false));
  const [pdfIncludeKpi, setPdfIncludeKpi] = useState(true);
  const [pdfIncludeTable, setPdfIncludeTable] = useState(true);
  const [pdfIncludeCharts, setPdfIncludeCharts] = useState(true);
  const lastExportTriggerRef = useRef(0);
  useEffect(() => {
    if (!exportPdfTrigger || exportPdfTrigger === lastExportTriggerRef.current) return;
    lastExportTriggerRef.current = exportPdfTrigger;
    setPdfModalOpen(true);
    onExportPdfTriggerHandled?.();
  }, [exportPdfTrigger, onExportPdfTriggerHandled]);
  const [selectedTrendKeys, setSelectedTrendKeys] = useState<AnalyticsMetricKey[]>(
    DEFAULT_TREND_METRICS
  );

  const pdfPage1Ref = useRef<HTMLDivElement>(null);
  const pdfPage2Ref = useRef<HTMLDivElement>(null);

  const currentWeekInfo = useMemo(
    () => getWeekInfoFromKey(selectedWeekKey),
    [selectedWeekKey]
  );

  const yearWeekOptions = useMemo(() => {
    return getWeeksInYear(currentWeekInfo.year);
  }, [currentWeekInfo.year]);

  const effectiveMembers = useMemo(
    () => (nsvOnly ? members.filter((m) => isInStudentDorm(m)) : members),
    [members, nsvOnly]
  );

  const snapshot = useMemo(
    () =>
      buildAnalyticsSnapshot({
        mode,
        selectedWeekKey,
        selectedYear,
        selectedMonth,
        yearGranularity,
        categoryFilter,
        groupFilter,
        members: effectiveMembers,
        attendance,
        targets,
      }),
    [
      mode,
      selectedWeekKey,
      selectedYear,
      selectedMonth,
      yearGranularity,
      categoryFilter,
      groupFilter,
      effectiveMembers,
      attendance,
      targets,
    ]
  );

  const periodStats = useMemo(
    () =>
      buildPeriodStatsFromSnapshot({
        snapshot,
        mode,
        selectedWeekKey,
        selectedYear,
        selectedMonth,
      }),
    [snapshot, mode, selectedWeekKey, selectedYear, selectedMonth]
  );

  const monthlyTurnover = useMemo(() => {
    const scopedMembers =
      categoryFilter === 'ALL'
        ? effectiveMembers
        : categoryFilter === 'SV'
        ? effectiveMembers.filter((m) => /^SV[1-6]$/.test(m.category))
        : effectiveMembers.filter((m) => m.category === categoryFilter);
    return computeMonthlyTurnover({
      members: scopedMembers,
      attendance,
      year: selectedYear,
      month: selectedMonth,
      groupFilter,
    });
  }, [effectiveMembers, attendance, selectedYear, selectedMonth, groupFilter, categoryFilter]);

  const hasMonthlyTurnoverData = mode === 'month' && monthlyTurnover.currentMembers.length > 0;
  const effectiveTotalMembers = hasMonthlyTurnoverData
    ? monthlyTurnover.currentMembers.length
    : snapshot.kpi.totalMembers;

  const kpiListSummary = useMemo(() => {
    const selectedMonthKey = makeMonthKey(selectedYear, selectedMonth);
    const scopedMembers = effectiveMembers.filter((m) => {
      if (groupFilter !== 'ALL' && m.group !== groupFilter) return false;
      if (categoryFilter === 'SV') return /^SV[1-6]$/.test(m.category);
      if (categoryFilter !== 'ALL') return m.category === categoryFilter;
      return true;
    });
    const statusOf = (m: Member) => getMemberStatusForMonth(m, selectedMonthKey);
    const newTransferCount = scopedMembers.filter((m) => statusOf(m) === 'new_transfer').length;
    const leftStatusCount = scopedMembers.filter((m) => statusOf(m) === 'left').length;
    const hasExplicitStatus = newTransferCount > 0 || leftStatusCount > 0;
    const netListCount = hasExplicitStatus
      ? scopedMembers.filter((m) => {
          const st = statusOf(m);
          return st === 'active' || st === 'new_transfer';
        }).length
      : snapshot.kpi.totalMembers;
    const plusCount = hasExplicitStatus ? newTransferCount : monthlyTurnover.joined.length;
    const minusCount = hasExplicitStatus ? leftStatusCount : monthlyTurnover.left.length;
    const showDelta = hasExplicitStatus || hasMonthlyTurnoverData;

    return {
      netListCount,
      plusCount,
      minusCount,
      showDelta,
    };
  }, [
    effectiveMembers,
    selectedYear,
    selectedMonth,
    groupFilter,
    categoryFilter,
    snapshot.kpi.totalMembers,
    monthlyTurnover.joined.length,
    monthlyTurnover.left.length,
    hasMonthlyTurnoverData,
  ]);

  const categoryLabel =
    categoryFilter === 'ALL'
      ? 'Tất cả phân loại'
      : categoryFilter === 'SV'
      ? 'Sinh viên (SV1–SV6)'
      : categoryFilter;
  const groupLabel = nsvOnly
    ? groupFilter === 'ALL'
      ? 'Nhà sinh viên'
      : `Nhà sinh viên · ${groupFilter}`
    : groupFilter === 'ALL'
    ? 'Tất cả các tổ'
    : groupFilter;

  const handleShiftWeek = (delta: number) => {
    const nextKey = shiftWeekKey(selectedWeekKey, delta);
    const info = getWeekInfoFromKey(nextKey);
    onSelectWeekKey(nextKey);
    onSelectYear(info.year);
    onSelectMonth(info.month);
  };

  const handleSelectWeekOption = (wk: string) => {
    const info = getWeekInfoFromKey(wk);
    onSelectWeekKey(wk);
    onSelectYear(info.year);
    onSelectMonth(info.month);
  };

  const handleToggleTrendKey = (key: AnalyticsMetricKey) => {
    setSelectedTrendKeys((prev) => {
      if (prev.includes(key)) {
        if (prev.length === 1) return prev;
        return prev.filter((k) => k !== key);
      }
      return [...prev, key];
    });
  };

  const handleExportPDF = async () => {
    if (!pdfIncludeKpi && !pdfIncludeTable && !pdfIncludeCharts) {
      onToast('Vui lòng chọn ít nhất 1 mục để xuất PDF.', 'error');
      return;
    }
    setPdfModalOpen(false);
    setExportingPdf(true);
    try {
      // Allow off-screen PDF sheets (including Recharts SVGs) to mount and paint completely
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 160)))
      );

      const candidates: (HTMLDivElement | null)[] = [];
      if (pdfIncludeKpi || pdfIncludeTable) candidates.push(pdfPage1Ref.current);
      if (pdfIncludeCharts) candidates.push(pdfPage2Ref.current);
      const pages = candidates.filter((el): el is HTMLDivElement => el !== null);
      if (pages.length === 0) {
        throw new Error('Chưa sẵn sàng dữ liệu xuất PDF');
      }

      const safeTitle = snapshot.periodLabel.replace(/[^a-zA-Z0-9\u00C0-\u024F\u1EA0-\u1EF9_-]/g, '-');
      await exportSectionsToPDF(pages, `BaoCao_ThongKe_${workspaceSlug}_${safeTitle}.pdf`);
      onToast(`Đã xuất PDF Thống kê (${pages.length} trang A4 ngang).`);
    } catch (err) {
      console.error(err);
      onToast('Không thể xuất PDF trên trình duyệt này.', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const renderComparisonTable = (isForExport = false) => {
    const compact = !isForExport && displayPrefs.compactMobile;
    const stickyFirst = !isForExport && displayPrefs.stickyFirstCol;
    const isDenseExport = isForExport && mode === 'year' && yearGranularity === 'month';
    const headPad = isForExport
      ? isDenseExport
        ? '4.5px 3px'
        : '5px 6px'
      : compact
      ? '7px 6px'
      : '10px 8px';
    const cellPad = isForExport
      ? isDenseExport
        ? '3.5px 3px'
        : '4px 6px'
      : compact
      ? '6px 6px'
      : '9px 8px';
    const firstHeadPad = isForExport ? '5px 9px' : compact ? '7px 10px' : '10px 14px';
    const firstCellPad = isForExport ? '4px 9px' : compact ? '6px 10px' : '9px 14px';

    const showPeriodCols = mode !== 'week';
    const visibleColumnIndices = snapshot.columns
      .map((col, idx) => {
        if (mode === 'month' && /tuần\s*5/i.test(col.label)) {
          const hasAnyData = snapshot.rows.some((r) => {
            const v = r.cells[idx];
            return typeof v === 'number' && v > 0;
          });
          if (!hasAnyData) return -1;
        }
        return idx;
      })
      .filter((i) => i >= 0);
    const avgColTitle =
      mode === 'month' ? 'TB Tháng này' : 'TB Năm nay';
    const prevColTitle =
      mode === 'month' ? 'TB Tháng trước' : 'TB Năm trước';

    const p = isForExport
      ? {
          border: '#CBD5E1',
          text: '#0F172A',
          muted: '#475569',
          subtle: '#64748B',
          empty: '#94A3B8',
          headBg: '#F1F5F9',
          subHeadBg: '#F8FAFC',
          rowBg: '#FFFFFF',
          rowAltBg: '#FAFBFD',
          accentBg: '#E8F0FE',
          accentText: '#1E3A8A',
          accentSubText: '#3B5EA8',
          warmBg: '#FDF3E3',
          warmText: '#8C5319',
          up: '#15803D',
          down: '#DC2626',
        }
      : {
          border: 'var(--m3-outline-variant)',
          text: 'var(--m3-on-surface)',
          muted: 'var(--m3-on-surface-variant)',
          subtle: 'var(--m3-on-surface-variant)',
          empty: 'var(--m3-outline)',
          headBg: 'var(--m3-surface)',
          subHeadBg: 'var(--m3-surface-low)',
          rowBg: 'var(--m3-surface-low)',
          rowAltBg: 'var(--m3-surface)',
          accentBg: 'var(--m3-primary-container)',
          accentText: 'var(--m3-on-primary-container)',
          accentSubText: 'var(--m3-on-primary-container)',
          warmBg: 'var(--m3-tertiary-container)',
          warmText: 'var(--m3-on-tertiary-container)',
          up: 'var(--m3-primary)',
          down: 'var(--m3-error)',
        };

    return (
      <table
        style={{
          width: '100%',
          borderCollapse: 'collapse',
          tableLayout: isForExport ? 'auto' : undefined,
          fontFamily: isForExport
            ? '"Be Vietnam Pro", "Segoe UI", Arial, sans-serif'
            : undefined,
          fontSize: isForExport
            ? isDenseExport
              ? '9.5px'
              : '10.5px'
            : compact
            ? 'calc(12.5px * var(--app-font-scale, 1))'
            : 'calc(13.5px * var(--app-font-scale, 1))',
          lineHeight: isForExport ? 1.32 : undefined,
          letterSpacing: isForExport ? '0px' : undefined,
          fontVariantNumeric: isForExport ? 'tabular-nums' : undefined,
          color: p.text,
          backgroundColor: p.rowBg,
        }}
      >
        <thead>
          <tr>
            <th
              style={{
                border: `1px solid ${p.border}`,
                backgroundColor: p.headBg,
                color: p.text,
                fontWeight: 700,
                textAlign: 'left',
                padding: firstHeadPad,
                minWidth: isForExport ? (isDenseExport ? '146px' : '162px') : compact ? '126px' : '142px',
                position: stickyFirst ? 'sticky' : 'static',
                left: 0,
                zIndex: 10,
                whiteSpace: 'nowrap',
              }}
            >
              Hạng mục
            </th>

            {mode === 'week' ? (
              <>
                <th
                  style={{
                    border: `1px solid ${p.border}`,
                    backgroundColor: p.accentBg,
                    color: p.accentText,
                    fontWeight: 700,
                    textAlign: 'center',
                    padding: headPad,
                    minWidth: compact ? '78px' : '96px',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <div>Tuần này</div>
                  {snapshot.columns[0]?.subLabel && (
                    <div style={{ fontSize: '10.5px', fontWeight: 500, color: p.accentSubText, opacity: 0.85 }}>
                      {snapshot.columns[0].subLabel}
                    </div>
                  )}
                </th>
                {showCompare && (
                  <>
                    <th
                      style={{
                        border: `1px solid ${p.border}`,
                        backgroundColor: p.subHeadBg,
                        color: p.muted,
                        fontWeight: 600,
                        textAlign: 'center',
                        padding: headPad,
                        minWidth: compact ? '78px' : '96px',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <div>Tuần trước</div>
                      {snapshot.columns[1]?.subLabel && (
                        <div style={{ fontSize: '10.5px', fontWeight: 500, color: p.subtle, opacity: 0.85 }}>
                          {snapshot.columns[1].subLabel}
                        </div>
                      )}
                    </th>
                    <th
                      style={{
                        border: `1px solid ${p.border}`,
                        backgroundColor: p.subHeadBg,
                        color: p.text,
                        fontWeight: 700,
                        textAlign: 'center',
                        padding: headPad,
                        minWidth: '118px',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      So với tuần trước
                    </th>
                  </>
                )}
                <th
                  style={{
                    border: `1px solid ${p.border}`,
                    backgroundColor: p.warmBg,
                    color: p.warmText,
                    fontWeight: 700,
                    textAlign: 'center',
                    padding: headPad,
                    minWidth: '124px',
                    whiteSpace: 'nowrap',
                  }}
                >
                  So với MT
                </th>
              </>
            ) : (
              <>
                {showPeriodCols &&
                  visibleColumnIndices.map((cIdx) => {
                    const col = snapshot.columns[cIdx];
                    return (
                    <th
                      key={col.id}
                      style={{
                        border: `1px solid ${p.border}`,
                        backgroundColor: p.subHeadBg,
                        color: p.text,
                        fontWeight: 600,
                        textAlign: 'center',
                        padding: headPad,
                        minWidth:
                          mode === 'year' && yearGranularity === 'month'
                            ? isForExport
                              ? '38px'
                              : '48px'
                            : isForExport
                            ? '64px'
                            : compact
                            ? '60px'
                            : '74px',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <div>{col.label}</div>
                      {col.subLabel && (
                        <div
                          style={{
                            fontSize: isForExport ? '8.5px' : '9.5px',
                            fontWeight: 400,
                            color: p.subtle,
                            marginTop: '1px',
                            lineHeight: 1.25,
                          }}
                        >
                          {mode === 'month' && col.subLabel.includes(' – ') ? (
                            <>
                              <div>{col.subLabel.split(' – ')[0]}</div>
                              <div>{col.subLabel.split(' – ')[1]}</div>
                            </>
                          ) : (
                            col.subLabel
                          )}
                        </div>
                      )}
                    </th>
                    );
                  })}
                <th
                  style={{
                    border: `1px solid ${p.border}`,
                    backgroundColor: p.accentBg,
                    color: p.accentText,
                    fontWeight: 700,
                    textAlign: 'center',
                    padding: headPad,
                    minWidth: isForExport ? (isDenseExport ? '72px' : '86px') : compact ? '78px' : '94px',
                    whiteSpace: isDenseExport ? 'normal' : 'nowrap',
                  }}
                >
                  {avgColTitle}
                </th>
                {showCompare && (
                  <>
                    <th
                      style={{
                        border: `1px solid ${p.border}`,
                        backgroundColor: p.headBg,
                        color: p.muted,
                        fontWeight: 600,
                        textAlign: 'center',
                        padding: headPad,
                        minWidth: isForExport ? (isDenseExport ? '74px' : '90px') : compact ? '78px' : '96px',
                        whiteSpace: isDenseExport ? 'normal' : 'nowrap',
                      }}
                    >
                      {prevColTitle}
                    </th>
                    <th
                      style={{
                        border: `1px solid ${p.border}`,
                        backgroundColor: p.subHeadBg,
                        color: p.text,
                        fontWeight: 700,
                        textAlign: 'center',
                        padding: headPad,
                        minWidth: isForExport ? (isDenseExport ? '94px' : '116px') : '124px',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {mode === 'month' ? 'So với T. trước' : 'So với năm trước'}
                    </th>
                  </>
                )}
                <th
                  style={{
                    border: `1px solid ${p.border}`,
                    backgroundColor: p.warmBg,
                    color: p.warmText,
                    fontWeight: 700,
                    textAlign: 'center',
                    padding: headPad,
                    minWidth: isForExport ? (isDenseExport ? '88px' : '108px') : '116px',
                    whiteSpace: 'nowrap',
                  }}
                >
                  So với MT
                </th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {snapshot.rows.map((row, idx) => {
            const isEven = idx % 2 === 1;
            const rowBg = isEven ? p.rowAltBg : p.rowBg;
            const dColor =
              row.delta.direction === 'up'
                ? p.up
                : row.delta.direction === 'down'
                ? p.down
                : p.subtle;
            const arrow =
              row.delta.direction === 'up'
                ? '▲'
                : row.delta.direction === 'down'
                ? '▼'
                : '—';

            return (
              <tr key={row.key}>
                <td
                  style={{
                    border: `1px solid ${p.border}`,
                    backgroundColor: rowBg,
                    color: p.text,
                    fontWeight: 600,
                    padding: firstCellPad,
                    position: stickyFirst ? 'sticky' : 'static',
                    left: 0,
                    zIndex: 5,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {row.label}
                </td>

                {mode === 'week' ? (
                  <>
                    <td
                      className="tabular-nums"
                      style={{
                        border: `1px solid ${p.border}`,
                        backgroundColor: p.accentBg,
                        color: p.accentText,
                        fontWeight: 700,
                        textAlign: 'center',
                        padding: cellPad,
                      }}
                    >
                      {row.cells[0] === null ? '—' : Math.round(row.cells[0])}
                    </td>
                    {showCompare && (
                      <>
                        <td
                          className="tabular-nums"
                          style={{
                            border: `1px solid ${p.border}`,
                            backgroundColor: rowBg,
                            color: p.muted,
                            fontWeight: 500,
                            textAlign: 'center',
                            padding: cellPad,
                          }}
                        >
                          {row.cells[1] === null ? '—' : Math.round(row.cells[1])}
                        </td>
                        <td
                          className="tabular-nums"
                          style={{
                            border: `1px solid ${p.border}`,
                            backgroundColor: rowBg,
                            color: getPrevComparisonBadge(row.currentValue, row.cells[1], p).color,
                            fontWeight: 700,
                            textAlign: 'center',
                            padding: cellPad,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {getPrevComparisonBadge(row.currentValue, row.cells[1], p).text}
                        </td>
                      </>
                    )}
                    <td
                      className="tabular-nums"
                      style={{
                        border: `1px solid ${p.border}`,
                        backgroundColor: p.warmBg,
                        textAlign: 'center',
                        padding: cellPad,
                      }}
                    >
                      {(() => {
                        const targetItems = targets[selectedYear]?.items as
                          | Record<string, { annual: number; monthly: number; weekly?: number } | undefined>
                          | undefined;
                        const targetKey = row.key === 'regular' ? 'totalMembers' : row.key;
                        const pair = targetItems?.[targetKey];
                        return (
                          <TargetComparisonCell
                            mode="week"
                            actual={row.currentValue}
                            annualTarget={pair?.annual ?? 0}
                            monthlyTarget={pair?.monthly ?? 0}
                            weeklyTarget={pair?.weekly}
                            weeksInMonth={4}
                            palette={p}
                          />
                        );
                      })()}
                    </td>
                  </>
                ) : (
                  <>
                    {showPeriodCols &&
                      visibleColumnIndices.map((cIdx) => {
                        const val = row.cells[cIdx];
                        return (
                        <td
                          key={cIdx}
                          className="tabular-nums"
                          style={{
                            border: `1px solid ${p.border}`,
                            backgroundColor: rowBg,
                            color: val === null ? p.empty : p.text,
                            fontWeight: 500,
                            textAlign: 'center',
                            padding: cellPad,
                          }}
                        >
                          {val === null ? '—' : Math.round(val)}
                        </td>
                        );
                      })}
                    <td
                      className="tabular-nums"
                      style={{
                        border: `1px solid ${p.border}`,
                        backgroundColor: p.accentBg,
                        color: p.accentText,
                        fontWeight: 700,
                        textAlign: 'center',
                        padding: cellPad,
                      }}
                    >
                      {Math.round(row.currentValue)}
                    </td>
                    {showCompare && (() => {
                      const prevVal = row.previousValue;
                      const hasPrev = typeof prevVal === 'number' && prevVal > 0;
                      const deltaPrev = hasPrev ? Math.round(row.currentValue) - Math.round(prevVal) : 0;
                      const pctPrev = hasPrev ? Math.round(((row.currentValue - prevVal) / prevVal) * 1000) / 10 : 0;
                      const prevColor = !hasPrev ? p.subtle : deltaPrev > 0 ? p.up : deltaPrev < 0 ? p.down : p.subtle;
                      const prevBadgeText = !hasPrev
                        ? '—'
                        : deltaPrev > 0
                        ? `▲ +${deltaPrev} (+${pctPrev}%)`
                        : deltaPrev < 0
                        ? `▼ ${deltaPrev} (${pctPrev}%)`
                        : '= 0 (0%)';

                      return (
                        <>
                          <td
                            className="tabular-nums"
                            style={{
                              border: `1px solid ${p.border}`,
                              backgroundColor: p.subHeadBg,
                              color: p.muted,
                              fontWeight: 500,
                              textAlign: 'center',
                              padding: cellPad,
                            }}
                          >
                            {Math.round(row.previousValue)}
                          </td>
                          <td
                            className="tabular-nums"
                            style={{
                              border: `1px solid ${p.border}`,
                              backgroundColor: rowBg,
                              color: prevColor,
                              fontWeight: 700,
                              textAlign: 'center',
                              padding: cellPad,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {prevBadgeText}
                          </td>
                        </>
                      );
                    })()}
                    <td
                      className="tabular-nums"
                      style={{
                        border: `1px solid ${p.border}`,
                        backgroundColor: p.warmBg,
                        textAlign: 'center',
                        padding: cellPad,
                      }}
                    >
                      {(() => {
                        const targetItems = targets[selectedYear]?.items as
                          | Record<string, { annual: number; monthly: number } | undefined>
                          | undefined;
                        const targetKey = row.key === 'regular' ? 'totalMembers' : row.key;
                        const pair = targetItems?.[targetKey];
                        return (
                          <TargetComparisonCell
                            mode={mode}
                            actual={row.currentValue}
                            annualTarget={row.annualTarget ?? pair?.annual ?? 0}
                            monthlyTarget={pair?.monthly ?? 0}
                            weeksInMonth={4}
                            palette={p}
                          />
                        );
                      })()}
                    </td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    );
  };

  return (
    <div className="space-y-4">
      {/* 1. Control Bar */}
      <div className="print-hidden bg-m3-surface-low rounded-2xl p-2.5 sm:p-3.5 space-y-2 sm:space-y-2.5 m3-transition">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 sm:gap-2.5">
          {/* 3-mode switch: Theo Tuần | Theo Tháng | Theo Năm */}
          <div
            role="tablist"
            aria-label="Chế độ xem thống kê"
            className="grid grid-cols-3 w-full sm:w-auto sm:inline-flex items-center p-0.5 bg-m3-surface-high rounded-full"
          >
            {MODE_BUTTONS.map((btn) => {
              const active = mode === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMode(btn.id)}
                  className={`min-h-[32px] px-2 sm:px-3.5 rounded-full text-[0.6875rem] sm:text-[0.725rem] font-semibold m3-transition whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-m3-primary text-m3-on-primary'
                      : 'text-m3-on-variant hover:text-m3-on-surface'
                  }`}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Time picker + Compare toggle + Group filter */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 sm:flex-wrap pt-2 border-t border-m3-outline-variant/60">
          {mode === 'week' && (
            <div className="flex items-center gap-1.5 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => handleShiftWeek(-1)}
                aria-label="Tuần trước"
                className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-full bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest m3-transition shrink-0"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setTimePicker('week')}
                aria-haspopup="dialog"
                aria-label="Chọn tuần"
                className="flex-1 min-w-0 sm:flex-none min-h-[32px] inline-flex items-center justify-between gap-1.5 rounded-full bg-m3-surface-high hover:bg-m3-surface-highest border border-m3-outline-variant/50 px-3 text-[0.6875rem] font-medium text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40 sm:max-w-[230px] m3-transition"
              >
                <span className="truncate tabular-nums">
                  {yearWeekOptions.find((w) => w.weekKey === selectedWeekKey)?.label ?? selectedWeekKey}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-m3-on-variant shrink-0" />
              </button>
              <button
                type="button"
                onClick={() => handleShiftWeek(1)}
                aria-label="Tuần sau"
                className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-full bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest m3-transition shrink-0"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {mode === 'month' && (
            <div className="flex items-center gap-1.5 w-full sm:w-auto flex-wrap">
              <div className="inline-flex items-center rounded-full bg-m3-surface-high border border-m3-outline-variant/40 p-0.5 flex-1 sm:flex-none">
                <button
                  type="button"
                  onClick={() => {
                    if (selectedMonth === 1) {
                      onSelectMonth(12);
                      onSelectYear(selectedYear - 1);
                    } else {
                      onSelectMonth(selectedMonth - 1);
                    }
                  }}
                  aria-label="Tháng trước"
                  className="h-7 w-7 inline-flex items-center justify-center rounded-full text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 m3-transition shrink-0"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setTimePicker('month')}
                  aria-haspopup="dialog"
                  aria-label="Chọn tháng"
                  className="flex-1 sm:flex-none min-h-[28px] inline-flex items-center justify-center gap-1 rounded-full px-2.5 text-[0.6875rem] font-semibold text-m3-on-surface hover:bg-m3-surface-highest focus:outline-none focus:ring-2 focus:ring-m3-primary/40 tabular-nums whitespace-nowrap m3-transition"
                >
                  <span>Tháng {selectedMonth}</span>
                  <ChevronDown className="w-3 h-3 text-m3-on-variant shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (selectedMonth === 12) {
                      onSelectMonth(1);
                      onSelectYear(selectedYear + 1);
                    } else {
                      onSelectMonth(selectedMonth + 1);
                    }
                  }}
                  aria-label="Tháng sau"
                  className="h-7 w-7 inline-flex items-center justify-center rounded-full text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 m3-transition shrink-0"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="inline-flex items-center rounded-full bg-m3-surface-high border border-m3-outline-variant/40 p-0.5 flex-1 sm:flex-none">
                <button
                  type="button"
                  onClick={() => onSelectYear(selectedYear - 1)}
                  aria-label="Năm trước"
                  className="h-7 w-7 inline-flex items-center justify-center rounded-full text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 m3-transition shrink-0"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setTimePicker('year')}
                  aria-haspopup="dialog"
                  aria-label="Chọn năm"
                  className="flex-1 sm:flex-none min-h-[28px] inline-flex items-center justify-center gap-1 rounded-full px-2.5 text-[0.6875rem] font-semibold text-m3-on-surface hover:bg-m3-surface-highest focus:outline-none focus:ring-2 focus:ring-m3-primary/40 tabular-nums whitespace-nowrap m3-transition"
                >
                  <span>Năm {selectedYear}</span>
                  <ChevronDown className="w-3 h-3 text-m3-on-variant shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => onSelectYear(selectedYear + 1)}
                  aria-label="Năm sau"
                  className="h-7 w-7 inline-flex items-center justify-center rounded-full text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 m3-transition shrink-0"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {mode === 'year' && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 w-full sm:w-auto">
              <div className="inline-flex items-center rounded-full bg-m3-surface-high border border-m3-outline-variant/40 p-0.5 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => onSelectYear(selectedYear - 1)}
                  aria-label="Năm trước"
                  className="h-7 w-7 inline-flex items-center justify-center rounded-full text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 m3-transition shrink-0"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setTimePicker('year')}
                  aria-haspopup="dialog"
                  aria-label="Chọn năm"
                  className="flex-1 sm:flex-none min-h-[28px] inline-flex items-center justify-center gap-1 rounded-full px-2.5 text-[0.6875rem] font-semibold text-m3-on-surface hover:bg-m3-surface-highest focus:outline-none focus:ring-2 focus:ring-m3-primary/40 tabular-nums whitespace-nowrap m3-transition"
                >
                  <span>Năm {selectedYear}</span>
                  <ChevronDown className="w-3 h-3 text-m3-on-variant shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => onSelectYear(selectedYear + 1)}
                  aria-label="Năm sau"
                  className="h-7 w-7 inline-flex items-center justify-center rounded-full text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 m3-transition shrink-0"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-2 sm:inline-flex items-center p-0.5 bg-m3-surface-high rounded-full w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setYearGranularity('quarter')}
                  className={`min-h-[28px] px-2.5 rounded-full text-[0.65rem] font-medium whitespace-nowrap m3-transition ${
                    yearGranularity === 'quarter'
                      ? 'bg-m3-primary-container text-m3-on-primary-container font-semibold'
                      : 'text-m3-on-variant hover:text-m3-on-surface'
                  }`}
                >
                  4 Quý (Q1–Q4)
                </button>
                <button
                  type="button"
                  onClick={() => setYearGranularity('month')}
                  className={`min-h-[28px] px-2.5 rounded-full text-[0.65rem] font-medium whitespace-nowrap m3-transition ${
                    yearGranularity === 'month'
                      ? 'bg-m3-primary-container text-m3-on-primary-container font-semibold'
                      : 'text-m3-on-variant hover:text-m3-on-surface'
                  }`}
                >
                  12 Tháng
                </button>
              </div>
            </div>
          )}

          {/* Compare toggle button */}
          <button
            type="button"
            onClick={() => setShowCompare((v) => !v)}
            className={`w-full sm:w-auto min-h-[32px] inline-flex items-center justify-center gap-1.5 rounded-full px-3 text-[0.6875rem] sm:text-[0.6875rem] font-medium m3-transition whitespace-nowrap shrink-0 ${
              showCompare
                ? 'bg-m3-primary-container text-m3-on-primary-container'
                : 'bg-m3-surface-high text-m3-on-variant hover:bg-m3-surface-highest'
            }`}
          >
            <GitCompareArrows className="w-3.5 h-3.5 shrink-0" />
            <span>{showCompare ? 'Đang so sánh kỳ trước' : 'Bật so sánh kỳ trước'}</span>
          </button>

          {/* Unified Bộ lọc button (matching MembersTab) */}
          {(() => {
            const activeCount =
              (groupFilter !== 'ALL' ? 1 : 0) +
              (categoryFilter !== 'ALL' ? 1 : 0) +
              (nsvOnly ? 1 : 0);
            return (
              <button
                type="button"
                onClick={() => setFilterModalOpen(true)}
                className={`w-full sm:w-auto min-h-[32px] inline-flex items-center justify-center gap-1.5 rounded-full px-3.5 text-[0.6875rem] font-semibold m3-transition whitespace-nowrap shrink-0 ${
                  activeCount > 0
                    ? 'bg-m3-primary-container text-m3-on-primary-container ring-1 ring-m3-primary/40'
                    : 'bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest'
                }`}
              >
                <Filter className="w-3.5 h-3.5 shrink-0" />
                <span>Bộ lọc{activeCount > 0 ? ` (${activeCount})` : ''}</span>
              </button>
            );
          })()}
        </div>
      </div>

      {/* 2. 4 KPI Summary Cards (2x2 grid on mobile portrait) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* KPI 1: Tổng danh sách */}
        <div className="bg-m3-surface-lowest dark:bg-m3-surface rounded-2xl p-4 flex flex-col justify-between gap-2 min-w-0 m3-transition">
          <div className="text-[0.65rem] sm:text-xs font-medium text-m3-on-variant truncate">
            Tổng danh sách
          </div>
          <div className="text-2xl sm:text-[1.75rem] font-bold text-m3-on-surface tabular-nums leading-none">
            {kpiListSummary.netListCount}
          </div>
          <div
            className="text-[0.65rem] sm:text-[0.65rem] text-m3-on-variant flex items-center gap-1 flex-wrap"
            title={
              kpiListSummary.showDelta
                ? `+${kpiListSummary.plusCount} mới chuyển vào, -${kpiListSummary.minusCount} rời đi / chuyển phòng nhóm`
                : undefined
            }
          >
            {kpiListSummary.showDelta ? (
              <>
                <span className="font-semibold text-m3-primary tabular-nums whitespace-nowrap">
                  ▲ +{kpiListSummary.plusCount}
                </span>
                <span>·</span>
                <span className="font-semibold text-m3-error tabular-nums whitespace-nowrap">
                  ▼ -{kpiListSummary.minusCount}
                </span>
              </>
            ) : (
              <>
                <span>Báp-têm:</span>
                <DeltaText delta={snapshot.kpi.baptismsDelta} compact />
              </>
            )}
          </div>
        </div>

        {/* KPI 2: TB Bàn-Chúa */}
        <div className="bg-m3-surface-lowest dark:bg-m3-surface rounded-2xl p-4 flex flex-col justify-between gap-2 min-w-0 m3-transition">
          <div className="text-[0.65rem] sm:text-xs font-medium text-m3-on-variant truncate">
            {mode === 'week' ? 'Nhóm Bàn-Chúa' : 'TB Bàn-Chúa'}
          </div>
          <div className="text-2xl sm:text-[1.75rem] font-bold text-m3-primary tabular-nums leading-none">
            {Math.round(snapshot.kpi.lordsTableValue)}
          </div>
          <div className="text-[0.65rem] sm:text-[0.65rem] text-m3-on-variant flex items-center gap-1 flex-wrap">
            <DeltaText delta={snapshot.kpi.lordsTableDelta} />
          </div>
        </div>

        {/* KPI 3: Nhóm thường xuyên */}
        <div className="bg-m3-surface-lowest dark:bg-m3-surface rounded-2xl p-4 flex flex-col justify-between gap-2 min-w-0 m3-transition">
          <div className="text-[0.65rem] sm:text-xs font-medium text-m3-on-variant truncate">Nhóm thường xuyên</div>
          <div className="text-2xl sm:text-[1.75rem] font-bold text-m3-secondary tabular-nums leading-none">
            {Math.round(snapshot.kpi.regularValue)}
          </div>
          <div className="text-[0.65rem] sm:text-[0.65rem] text-m3-on-variant flex items-center gap-1 flex-wrap">
            <DeltaText delta={snapshot.kpi.regularDelta} />
          </div>
        </div>

        {/* KPI 4: Biến động nổi bật */}
        <div className="bg-m3-surface-lowest dark:bg-m3-surface rounded-2xl p-4 flex flex-col justify-between gap-2 min-w-0 m3-transition">
          <div className="text-[0.65rem] sm:text-xs font-medium text-m3-on-variant truncate">Biến động nổi bật</div>
          <div className="space-y-1.5 text-[0.65rem] sm:text-xs">
            <div className="flex items-center justify-between gap-1.5 min-w-0">
              <span className="inline-flex items-center gap-1 text-m3-primary font-medium min-w-0">
                <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {snapshot.kpi.topGainer
                    ? snapshot.kpi.topGainer.shortLabel
                    : 'Chưa tăng'}
                </span>
              </span>
              {snapshot.kpi.topGainer ? (
                <span className="font-bold text-m3-primary tabular-nums shrink-0">
                  ▲{formatSignedNumber(snapshot.kpi.topGainer.delta.percent)}%
                </span>
              ) : (
                <span className="text-m3-on-variant/60">—</span>
              )}
            </div>
            <div className="flex items-center justify-between gap-1.5 pt-1.5 border-t border-m3-outline-variant/50 min-w-0">
              <span className="inline-flex items-center gap-1 text-m3-error font-medium min-w-0">
                <TrendingDown className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {snapshot.kpi.topDropper
                    ? snapshot.kpi.topDropper.shortLabel
                    : 'Chưa giảm'}
                </span>
              </span>
              {snapshot.kpi.topDropper ? (
                <span className="font-bold text-m3-error tabular-nums shrink-0">
                  ▼{formatSignedNumber(snapshot.kpi.topDropper.delta.percent)}%
                </span>
              ) : (
                <span className="text-m3-on-variant/60">—</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 3. Multi-Dimensional Comparison Table */}
      <div className="bg-m3-surface-low rounded-2xl overflow-hidden m3-transition">
        <div className="px-4 sm:px-5 py-3.5 border-b border-m3-outline-variant/60 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-m3-on-surface">
              1. Bảng so sánh chi tiết — {snapshot.periodLabel}
            </h2>
            <p className="mt-0.5 text-[0.65rem] sm:text-xs text-m3-on-variant">
              {categoryLabel} · {groupLabel} · {kpiListSummary.netListCount} thành viên
              {hasMonthlyTurnoverData && (
                <>
                  {' · '}
                  {effectiveTotalMembers} đi nhóm
                  {(monthlyTurnover.joined.length > 0 || monthlyTurnover.left.length > 0) && (
                    <>
                      {' ('}
                      <span className="font-semibold text-m3-primary tabular-nums">
                        ▲ +{monthlyTurnover.joined.length}
                      </span>
                      {', '}
                      <span className="font-semibold text-m3-error tabular-nums">
                        ▼ -{monthlyTurnover.left.length}
                      </span>
                      {')'}
                    </>
                  )}
                </>
              )}
              {showCompare ? ` · So với ${snapshot.prevPeriodLabel}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-3 text-[0.65rem] flex-wrap text-m3-on-variant shrink-0">
            <span className="font-semibold text-m3-primary">▲ Tăng</span>
            <span className="font-semibold text-m3-error">▼ Giảm</span>
            <span className="font-medium">— Không đổi</span>
          </div>
        </div>

        <div className={`w-full overflow-x-auto scroll-smooth-x ${displayPrefs.compactMobile ? 'p-2 sm:p-3' : 'p-3 sm:p-4'}`}>
          {renderComparisonTable(false)}
        </div>

        {snapshot.prevRecordedWeeksCount === 0 && showCompare && (
          <div className="px-4 sm:px-5 py-2.5 border-t border-m3-outline-variant/50 bg-m3-surface text-xs text-m3-on-variant">
            Lưu ý: {snapshot.prevPeriodLabel} chưa có dữ liệu điểm danh trên hệ thống, nên số liệu kỳ trước hiển thị bằng 0.
          </div>
        )}
      </div>

      {/* 3b. Per-Period Evaluation Table (strictly "Chưa có dữ liệu" when empty) */}
      <PeriodEvaluationBlock stats={periodStats} />

      {/* 4. 3 Interactive Recharts Visualizations */}
      <StatsCharts
        snapshot={snapshot}
        showCompare={showCompare}
        selectedTrendKeys={selectedTrendKeys}
        onToggleTrendKey={handleToggleTrendKey}
        onResetTrendKeys={() => setSelectedTrendKeys(DEFAULT_TREND_METRICS)}
      />

      {/* Dedicated Off-screen 1-page A4 Landscape Snapshot Node for Crisp Full PDF Export */}
      {exportingPdf && (
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            left: '-12000px',
            top: 0,
            width: '1200px',
            pointerEvents: 'none',
            opacity: 1,
            zIndex: -1,
            fontFamily: '"Be Vietnam Pro", "Segoe UI", Arial, sans-serif',
            letterSpacing: '0px',
            wordSpacing: 'normal',
            lineHeight: 1.35,
            fontKerning: 'normal',
            textRendering: 'geometricPrecision',
            WebkitFontSmoothing: 'antialiased',
          }}
        >
          {/* PAGE 1 (A4 LANDSCAPE): Header + 4 KPI Cards + Comparison Table */}
          <div
            ref={pdfPage1Ref}
            style={{
              width: '1200px',
              height: 'auto',
              overflow: 'visible',
              boxSizing: 'border-box',
              backgroundColor: '#FFFFFF',
              padding: '20px 24px',
              fontFamily: '"Be Vietnam Pro", "Segoe UI", Arial, sans-serif',
              color: '#0F172A',
              letterSpacing: '0px',
              lineHeight: 1.35,
            }}
          >
            {/* Header */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
                width: '100%',
                height: 'auto',
                boxSizing: 'border-box',
                borderBottom: '2px solid #4F6D5A',
                paddingBottom: '10px',
                marginBottom: '14px',
                breakInside: 'avoid',
                pageBreakInside: 'avoid',
              }}
            >
              <div
                style={{
                  fontSize: '19px',
                  fontWeight: 700,
                  color: '#143220',
                  lineHeight: 1.35,
                  whiteSpace: 'nowrap',
                  margin: 0,
                  padding: 0,
                }}
              >
                {`BÁO CÁO THỐNG KÊ SO SÁNH – ${workspaceLabel.toUpperCase()}`}
              </div>
              <div
                style={{
                  fontSize: '11.5px',
                  color: '#475569',
                  lineHeight: 1.45,
                  whiteSpace: 'nowrap',
                  margin: 0,
                  padding: 0,
                }}
              >
                {`Kỳ báo cáo: ${snapshot.periodLabel}${showCompare ? ` (so với ${snapshot.prevPeriodLabel})` : ''}  ·  Phân loại: ${categoryLabel}  ·  Tổ: ${groupLabel}`}
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'nowrap',
                  gap: '12px',
                  width: '100%',
                  fontSize: '10.5px',
                  color: '#64748B',
                  lineHeight: 1.4,
                  margin: 0,
                  padding: 0,
                }}
              >
                <div style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
                  {`Thành viên lọc: ${kpiListSummary.netListCount}  ·  Tuần có số liệu: ${snapshot.recordedWeeksCount}`}
                </div>
                <div style={{ whiteSpace: 'nowrap', flexShrink: 0, textAlign: 'right' }}>
                  {`Ngày xuất: ${formatDateVN(new Date())}  ·  Trang 1/2`}
                </div>
              </div>
            </div>

            {/* 4 KPI Summary Cards for PDF */}
            {pdfIncludeKpi && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                gap: '10px',
                marginBottom: '8px',
                breakInside: 'avoid',
                pageBreakInside: 'avoid',
              }}
            >
              <div
                style={{
                  border: '1px solid #CBD5E1',
                  borderRadius: '8px',
                  padding: '8px 12px',
                  backgroundColor: '#F8FAFC',
                  breakInside: 'avoid',
                }}
              >
                <div style={{ fontSize: '10px', color: '#64748B', fontWeight: 600, whiteSpace: 'nowrap' }}>Tổng danh sách</div>
                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '8px', marginTop: '3px' }}>
                  <span style={{ fontSize: '20px', fontWeight: 700, color: '#0F172A', lineHeight: 1.15 }}>
                    {kpiListSummary.netListCount}
                  </span>
                  <span
                    style={{
                      fontSize: '10px',
                      fontWeight: 700,
                      whiteSpace: 'nowrap',
                      color:
                        snapshot.kpi.baptismsDelta.direction === 'up'
                          ? '#15803D'
                          : snapshot.kpi.baptismsDelta.direction === 'down'
                          ? '#DC2626'
                          : '#64748B',
                    }}
                  >
                    {snapshot.kpi.baptismsDelta.direction === 'up'
                      ? `Báp-têm ▲ +${snapshot.kpi.baptismsDelta.diff}`
                      : snapshot.kpi.baptismsDelta.direction === 'down'
                      ? `Báp-têm ▼ ${snapshot.kpi.baptismsDelta.diff}`
                      : 'Báp-têm — 0'}
                  </span>
                </div>
              </div>

              <div
                style={{
                  border: '1px solid #CBD5E1',
                  borderRadius: '8px',
                  padding: '8px 12px',
                  backgroundColor: '#F8FAFC',
                  breakInside: 'avoid',
                }}
              >
                <div style={{ fontSize: '10px', color: '#64748B', fontWeight: 600, whiteSpace: 'nowrap' }}>
                  {mode === 'week' ? 'Nhóm Bàn-Chúa' : 'TB Bàn-Chúa'}
                </div>
                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '8px', marginTop: '3px' }}>
                  <span style={{ fontSize: '20px', fontWeight: 700, color: '#1E3A5F', lineHeight: 1.15 }}>
                    {Math.round(snapshot.kpi.lordsTableValue)}
                  </span>
                  <span
                    style={{
                      fontSize: '10px',
                      fontWeight: 700,
                      whiteSpace: 'nowrap',
                      color:
                        snapshot.kpi.lordsTableDelta.direction === 'up'
                          ? '#15803D'
                          : snapshot.kpi.lordsTableDelta.direction === 'down'
                          ? '#DC2626'
                          : '#64748B',
                    }}
                  >
                    {snapshot.kpi.lordsTableDelta.direction === 'up'
                      ? `▲ +${Math.round(snapshot.kpi.lordsTableDelta.diff)} (+${snapshot.kpi.lordsTableDelta.percent}%)`
                      : snapshot.kpi.lordsTableDelta.direction === 'down'
                      ? `▼ ${Math.round(snapshot.kpi.lordsTableDelta.diff)} (${snapshot.kpi.lordsTableDelta.percent}%)`
                      : '— 0 (0%)'}
                  </span>
                </div>
              </div>

              <div
                style={{
                  border: '1px solid #CBD5E1',
                  borderRadius: '8px',
                  padding: '8px 12px',
                  backgroundColor: '#F8FAFC',
                  breakInside: 'avoid',
                }}
              >
                <div style={{ fontSize: '10px', color: '#64748B', fontWeight: 600, whiteSpace: 'nowrap' }}>Nhóm thường xuyên</div>
                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '8px', marginTop: '3px' }}>
                  <span style={{ fontSize: '20px', fontWeight: 700, color: '#166534', lineHeight: 1.15 }}>
                    {Math.round(snapshot.kpi.regularValue)}
                  </span>
                  <span
                    style={{
                      fontSize: '10px',
                      fontWeight: 700,
                      whiteSpace: 'nowrap',
                      color:
                        snapshot.kpi.regularDelta.direction === 'up'
                          ? '#15803D'
                          : snapshot.kpi.regularDelta.direction === 'down'
                          ? '#DC2626'
                          : '#64748B',
                    }}
                  >
                    {snapshot.kpi.regularDelta.direction === 'up'
                      ? `▲ +${snapshot.kpi.regularDelta.diff} (+${snapshot.kpi.regularDelta.percent}%)`
                      : snapshot.kpi.regularDelta.direction === 'down'
                      ? `▼ ${snapshot.kpi.regularDelta.diff} (${snapshot.kpi.regularDelta.percent}%)`
                      : '— 0 (0%)'}
                  </span>
                </div>
              </div>

              <div
                style={{
                  border: '1px solid #CBD5E1',
                  borderRadius: '8px',
                  padding: '8px 12px',
                  backgroundColor: '#F8FAFC',
                  breakInside: 'avoid',
                }}
              >
                <div style={{ fontSize: '10px', color: '#64748B', fontWeight: 600, whiteSpace: 'nowrap' }}>Biến động nổi bật</div>
                <div style={{ fontSize: '10px', color: '#15803D', fontWeight: 700, marginTop: '3px', whiteSpace: 'nowrap' }}>
                  {`▲ ${
                    snapshot.kpi.topGainer
                      ? `${snapshot.kpi.topGainer.shortLabel} (+${snapshot.kpi.topGainer.delta.percent}%)`
                      : 'Chưa có tăng'
                  }`}
                </div>
                <div style={{ fontSize: '10px', color: '#DC2626', fontWeight: 700, marginTop: '2px', whiteSpace: 'nowrap' }}>
                  {`▼ ${
                    snapshot.kpi.topDropper
                      ? `${snapshot.kpi.topDropper.shortLabel} (${snapshot.kpi.topDropper.delta.percent}%)`
                      : 'Không có giảm'
                  }`}
                </div>
              </div>
            </div>
            )}

            {/* Comparison Table */}
            {pdfIncludeTable && (
              <div style={{ marginTop: '6px', marginBottom: '10px', breakInside: 'avoid', pageBreakInside: 'avoid' }}>
                {renderComparisonTable(true)}
              </div>
            )}

            {/* Footer Page 1 */}
            <div
              style={{
                marginTop: '14px',
                paddingTop: '8px',
                borderTop: '1px solid #e2e8f0',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'nowrap',
                gap: '12px',
                fontSize: '10px',
                color: '#64748B',
                lineHeight: 1.35,
                breakInside: 'avoid',
                pageBreakInside: 'avoid',
              }}
            >
              <div style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
                Chú thích: ▲ Xanh lá = Tăng · ▼ Đỏ = Giảm · — Xám = Không đổi
              </div>
              <div style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
                {workspaceLabel} — Trang 1/2
              </div>
            </div>
          </div>

          {/* PAGE 2 (A4 LANDSCAPE): Charts Header + 4 Charts in 2x2 Grid + Footer */}
          <div
            ref={pdfPage2Ref}
            style={{
              width: '1200px',
              height: 'auto',
              overflow: 'visible',
              boxSizing: 'border-box',
              backgroundColor: '#FFFFFF',
              padding: '20px 24px',
              fontFamily: '"Be Vietnam Pro", "Segoe UI", Arial, sans-serif',
              color: '#0F172A',
              letterSpacing: '0px',
              lineHeight: 1.35,
              marginTop: '24px',
            }}
          >
            {/* Header Page 2 */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-end',
                borderBottom: '2px solid #4F6D5A',
                paddingBottom: '8px',
                marginBottom: '14px',
                gap: '12px',
              }}
            >
              <div>
                <div style={{ fontSize: '17px', fontWeight: 700, color: '#143220', whiteSpace: 'nowrap' }}>
                  {`BIỂU ĐỒ THỐNG KÊ – ${workspaceLabel.toUpperCase()}`}
                </div>
                <div style={{ fontSize: '11px', color: '#475569', marginTop: '2px', whiteSpace: 'nowrap' }}>
                  {`Kỳ báo cáo: ${snapshot.periodLabel}${showCompare ? ` (so với ${snapshot.prevPeriodLabel})` : ''}  ·  Phân loại: ${categoryLabel}  ·  Tổ: ${groupLabel}`}
                </div>
              </div>
              <div style={{ fontSize: '10.5px', color: '#64748B', whiteSpace: 'nowrap', textAlign: 'right' }}>
                {`Ngày xuất: ${formatDateVN(new Date())}  ·  Trang 2/2`}
              </div>
            </div>

            {/* All 4 Charts in 2x2 Grid */}
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <StatsChartsPdfSheet
                snapshot={snapshot}
                showCompare={showCompare}
                selectedTrendKeys={selectedTrendKeys}
              />
            </div>

            {/* Footer Page 2 */}
            <div
              style={{
                marginTop: '14px',
                paddingTop: '8px',
                borderTop: '1px solid #e2e8f0',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'nowrap',
                gap: '12px',
                fontSize: '10px',
                color: '#64748B',
                lineHeight: 1.35,
              }}
            >
              <div style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
                Chú thích: ▲ Xanh lá = Tăng · ▼ Đỏ = Giảm · — Xám = Không đổi
              </div>
              <div style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
                {workspaceLabel} — Trang 2/2
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PDF Section Selection Modal */}
      {pdfModalOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-3 sm:p-4"
          onClick={() => setPdfModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-m3-surface-low text-m3-on-surface shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-m3-outline-variant/50 flex items-center justify-between gap-3 bg-m3-surface">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-m3-on-surface">
                  Xuất PDF Thống kê
                </h2>
                <p className="text-xs text-m3-on-variant mt-0.5">
                  Chọn các mục bạn muốn đưa vào báo cáo PDF ({snapshot.periodLabel})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPdfModalOpen(false)}
                className="w-9 h-9 flex items-center justify-center rounded-full text-m3-on-variant hover:bg-m3-surface-high"
                aria-label="Đóng"
              >
                <span className="text-lg leading-none">×</span>
              </button>
            </div>

            <div className="p-5 space-y-3">
              {/* Period Mode Selector: Tuần / Tháng / Năm */}
              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-m3-on-surface">
                  Kỳ báo cáo
                </span>
                <div className="grid grid-cols-3 gap-1.5 rounded-full bg-m3-surface-high p-1">
                  {(
                    [
                      { id: 'week', label: 'Tuần' },
                      { id: 'month', label: 'Tháng' },
                      { id: 'year', label: 'Năm' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setMode(opt.id)}
                      className={`min-h-[34px] rounded-full text-xs font-semibold m3-transition ${
                        mode === opt.id
                          ? 'bg-m3-primary text-m3-on-primary shadow-sm'
                          : 'text-m3-on-variant hover:text-m3-on-surface'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-semibold text-m3-on-surface">
                  Mục đưa vào PDF
                </span>
              {(
                [
                  {
                    checked: pdfIncludeKpi,
                    toggle: () => setPdfIncludeKpi((v) => !v),
                    title: '4 thẻ KPI tổng quan',
                    desc: 'Tổng danh sách, TB Bàn-Chúa, Nhóm thường xuyên, Biến động nổi bật',
                  },
                  {
                    checked: pdfIncludeTable,
                    toggle: () => setPdfIncludeTable((v) => !v),
                    title: 'Bảng so sánh chi tiết',
                    desc: 'Bảng số liệu từng hạng mục, so với kỳ trước và so với mục tiêu',
                  },
                  {
                    checked: pdfIncludeCharts,
                    toggle: () => setPdfIncludeCharts((v) => !v),
                    title: 'Biểu đồ phân tích (Trang 2)',
                    desc: 'Các biểu đồ xu hướng và so sánh Tư gia / Tổ nhỏ / Bàn-Chúa',
                  },
                ] as const
              ).map((item) => (
                <label
                  key={item.title}
                  className={`flex items-start gap-3 rounded-2xl p-3.5 cursor-pointer select-none m3-transition border ${
                    item.checked
                      ? 'bg-m3-primary-container/60 border-m3-primary/40'
                      : 'bg-m3-surface border-m3-outline-variant/40 hover:bg-m3-surface-high/60'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={item.checked}
                    onChange={item.toggle}
                    className="mt-0.5 h-4 w-4 rounded accent-[#4F6D5A] shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-semibold text-m3-on-surface">
                      {item.title}
                    </div>
                    <div className="text-[0.6875rem] text-m3-on-variant mt-0.5">
                      {item.desc}
                    </div>
                  </div>
                </label>
              ))}
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPdfModalOpen(false)}
                  className="min-h-[40px] px-4 rounded-full bg-m3-surface-high text-xs sm:text-sm font-medium text-m3-on-surface hover:bg-m3-surface-highest"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={!pdfIncludeKpi && !pdfIncludeTable && !pdfIncludeCharts}
                  onClick={() => void handleExportPDF()}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-5 rounded-full bg-m3-primary-container text-m3-on-primary-container hover:brightness-95 text-xs sm:text-sm font-semibold disabled:opacity-50 m3-transition"
                >
                  <FileDown className="w-4 h-4 shrink-0" />
                  <span>Xuất PDF Thống kê</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {filterModalOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={() => setFilterModalOpen(false)}
        >
          <div
            className="w-full sm:max-w-lg max-h-[88dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-m3-surface-low text-m3-on-surface shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-m3-outline-variant/50 flex items-center justify-between gap-3 bg-m3-surface shrink-0">
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-m3-on-surface">
                  Bộ lọc thống kê
                </h2>
                <p className="text-xs text-m3-on-variant mt-0.5">
                  Đồng bộ theo bộ lọc Thành viên · Tự động cập nhật bảng &amp; biểu đồ
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFilterModalOpen(false)}
                className="w-9 h-9 flex items-center justify-center rounded-full text-m3-on-variant hover:bg-m3-surface-high"
                aria-label="Đóng"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* 1. Phân loại / Tổ */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-m3-on-surface">
                  Phân loại / Tổ
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { value: 'ALL', label: 'Tất cả các tổ' },
                    { value: '__NSV__', label: 'Nhà sinh viên' },
                    ...groups.map((g) => ({ value: g, label: g })),
                  ].map((opt) => {
                    const currentVal =
                      nsvOnly && groupFilter === 'ALL' ? '__NSV__' : groupFilter;
                    const selected =
                      opt.value === '__NSV__' ? nsvOnly && groupFilter === 'ALL' : currentVal === opt.value && !nsvOnly;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          if (opt.value === '__NSV__') {
                            setGroupFilter('ALL');
                            setNsvOnly(true);
                          } else {
                            setGroupFilter(opt.value);
                            setNsvOnly(false);
                          }
                        }}
                        className={`min-h-[32px] px-3 rounded-full text-xs font-medium m3-transition whitespace-nowrap ${
                          selected
                            ? 'bg-m3-primary text-m3-on-primary'
                            : 'bg-m3-surface-high text-m3-on-variant hover:text-m3-on-surface'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Phân loại / Độ tuổi */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-m3-on-surface">
                  Phân loại / Độ tuổi
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {STATS_CATEGORY_OPTIONS.map((opt) => {
                    const selected = categoryFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setCategoryFilter(opt.id)}
                        className={`min-h-[32px] px-3 rounded-full text-xs font-medium m3-transition whitespace-nowrap ${
                          selected
                            ? 'bg-m3-primary text-m3-on-primary'
                            : 'bg-m3-surface-high text-m3-on-variant hover:text-m3-on-surface'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="shrink-0 px-5 py-3.5 border-t border-m3-outline-variant/50 bg-m3-surface flex items-center justify-between gap-2 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
              <button
                type="button"
                onClick={() => {
                  setGroupFilter('ALL');
                  setCategoryFilter('ALL');
                  setNsvOnly(false);
                }}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 rounded-full bg-m3-surface-high text-xs sm:text-sm font-medium text-m3-on-variant hover:text-m3-on-surface m3-transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Đặt lại</span>
              </button>
              <button
                type="button"
                onClick={() => setFilterModalOpen(false)}
                className="min-h-[40px] px-6 rounded-full bg-m3-primary text-xs sm:text-sm font-semibold text-m3-on-primary hover:bg-m3-primary-hover m3-transition"
              >
                Áp dụng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Themed M3 Time Picker Modal (replaces dark native mobile <select> popups) */}
      {timePicker && (
        <div
          className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={() => setTimePicker(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={
              timePicker === 'week'
                ? 'Chọn tuần'
                : timePicker === 'month'
                ? 'Chọn tháng'
                : 'Chọn năm'
            }
            className="w-full sm:max-w-sm max-h-[75dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-m3-surface-low text-m3-on-surface shadow-2xl border border-m3-outline-variant/50 overflow-hidden m3-transition"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-3.5 border-b border-m3-outline-variant/50 bg-m3-surface">
              <h3 className="text-sm sm:text-base font-semibold text-m3-on-surface">
                {timePicker === 'week'
                  ? `Chọn tuần · Năm ${selectedYear}`
                  : timePicker === 'month'
                  ? 'Chọn tháng'
                  : 'Chọn năm'}
              </h3>
              <button
                type="button"
                onClick={() => setTimePicker(null)}
                aria-label="Đóng"
                className="w-9 h-9 -mr-1.5 flex items-center justify-center rounded-full text-m3-on-variant hover:bg-m3-surface-high m3-transition shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 sm:p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {timePicker === 'month' ? (
                <div className="grid grid-cols-3 gap-2">
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => {
                    const active = m === selectedMonth;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          onSelectMonth(m);
                          setTimePicker(null);
                        }}
                        className={`min-h-[44px] rounded-2xl text-xs sm:text-sm tabular-nums m3-transition ${
                          active
                            ? 'bg-m3-primary-container text-m3-on-primary-container font-bold ring-1 ring-m3-primary/40'
                            : 'bg-m3-surface text-m3-on-surface hover:bg-m3-surface-high font-medium'
                        }`}
                      >
                        Tháng {m}
                      </button>
                    );
                  })}
                </div>
              ) : timePicker === 'year' ? (
                <div className="grid grid-cols-2 gap-2">
                  {[2024, 2025, 2026, 2027, 2028].map((y) => {
                    const active = y === selectedYear;
                    return (
                      <button
                        key={y}
                        type="button"
                        onClick={() => {
                          onSelectYear(y);
                          setTimePicker(null);
                        }}
                        className={`min-h-[44px] rounded-2xl text-xs sm:text-sm tabular-nums m3-transition ${
                          active
                            ? 'bg-m3-primary-container text-m3-on-primary-container font-bold ring-1 ring-m3-primary/40'
                            : 'bg-m3-surface text-m3-on-surface hover:bg-m3-surface-high font-medium'
                        }`}
                      >
                        Năm {y}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {yearWeekOptions.map((w) => {
                    const active = w.weekKey === selectedWeekKey;
                    return (
                      <button
                        key={w.weekKey}
                        type="button"
                        onClick={() => {
                          handleSelectWeekOption(w.weekKey);
                          setTimePicker(null);
                        }}
                        className={`w-full min-h-[42px] px-4 rounded-2xl text-left text-xs sm:text-sm tabular-nums m3-transition ${
                          active
                            ? 'bg-m3-primary-container text-m3-on-primary-container font-bold ring-1 ring-m3-primary/40'
                            : 'bg-m3-surface text-m3-on-surface hover:bg-m3-surface-high font-medium'
                        }`}
                      >
                        {w.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
