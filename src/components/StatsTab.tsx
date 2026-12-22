import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileDown,
  FileSpreadsheet,
  GitCompareArrows,
  Loader2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  AttendanceWeekDoc,
  FollowUpItem,
  Member,
  TargetYearDoc,
} from '../types';
import { exportSectionsToPDF } from '../utils/export';
import { DisplayPreferences } from '../hooks/useDisplayPrefs';
import { MonthlyReportExportModal } from './MonthlyReportExportModal';
import { StatsCharts, StatsChartsPdfSheet } from './StatsCharts';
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
  getWeekInfoFromKey,
  getWeeksInYear,
  shiftWeekKey,
} from '../utils/dates';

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
}

const MODE_BUTTONS: { id: AnalyticsMode; label: string }[] = [
  { id: 'week', label: 'Theo Tuần' },
  { id: 'month', label: 'Theo Tháng' },
  { id: 'year', label: 'Theo Năm' },
];

const STATS_CATEGORY_OPTIONS: { id: AnalyticsCategoryFilter; label: string }[] = [
  { id: 'ALL', label: 'Tất cả' },
  { id: 'Thiếu niên', label: 'Thiếu niên' },
  { id: 'SV', label: 'Sinh viên' },
  { id: 'TN đi làm', label: 'TN đi làm' },
  { id: 'Gia đình trẻ', label: 'Gia đình trẻ' },
  { id: 'Trung lão', label: 'Trung lão' },
  { id: 'Mới', label: 'Mới' },
];

function formatSignedNumber(n: number): string {
  return n > 0 ? `+${n}` : `${n}`;
}

const DeltaText: React.FC<{ delta: DeltaInfo; compact?: boolean }> = ({ delta, compact }) => {
  if (delta.direction === 'up') {
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
        <span>▲ {formatSignedNumber(delta.diff)}</span>
        {!compact && <span>({formatSignedNumber(delta.percent)}%)</span>}
      </span>
    );
  }
  if (delta.direction === 'down') {
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-red-600 tabular-nums whitespace-nowrap">
        <span>▼ {formatSignedNumber(delta.diff)}</span>
        {!compact && <span>({formatSignedNumber(delta.percent)}%)</span>}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 font-medium text-slate-500 tabular-nums whitespace-nowrap">
      <span>— 0</span>
      {!compact && <span>(0%)</span>}
    </span>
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
}) => {
  const [mode, setMode] = useState<AnalyticsMode>('month');
  const [yearGranularity, setYearGranularity] = useState<YearGranularity>('quarter');
  const [showCompare, setShowCompare] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState<AnalyticsCategoryFilter>('ALL');
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [exportingPdf, setExportingPdf] = useState(false);
  const [excelModalOpen, setExcelModalOpen] = useState(false);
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
        members,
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
      members,
      attendance,
      targets,
    ]
  );

  const categoryLabel =
    categoryFilter === 'ALL'
      ? 'Tất cả phân loại'
      : categoryFilter === 'SV'
      ? 'Sinh viên (SV1–SV6)'
      : categoryFilter;
  const groupLabel = groupFilter === 'ALL' ? 'Tất cả các tổ' : groupFilter;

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
    setExportingPdf(true);
    try {
      // Allow off-screen PDF sheets (including Recharts SVGs) to mount and paint completely
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 160)))
      );

      const pages = [pdfPage1Ref.current, pdfPage2Ref.current].filter(
        (el): el is HTMLDivElement => el !== null
      );
      if (pages.length === 0) {
        throw new Error('Chưa sẵn sàng dữ liệu xuất PDF');
      }

      const safeTitle = snapshot.periodLabel.replace(/[^a-zA-Z0-9\u00C0-\u024F\u1EA0-\u1EF9_-]/g, '-');
      await exportSectionsToPDF(pages, `BaoCao_TanPhu_${safeTitle}.pdf`);
      onToast('Đã xuất PDF đầy đủ (gồm KPI, bảng so sánh & 3 biểu đồ) khổ A4 ngang.');
    } catch (err) {
      console.error(err);
      onToast('Không thể xuất PDF trên trình duyệt này.', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const renderComparisonTable = (isForExport = false) => {
    const compact = !isForExport && displayPrefs.compactMobile;
    const stickyFirst = !isForExport && (displayPrefs.stickyFirstCol || true);
    const headPad = compact ? '7px 6px' : '10px 8px';
    const cellPad = compact ? '6px 6px' : '9px 8px';
    const firstHeadPad = isForExport ? '10px 12px' : compact ? '7px 10px' : '10px 14px';
    const firstCellPad = isForExport ? '9px 12px' : compact ? '6px 10px' : '9px 14px';

    const showPeriodCols = mode !== 'week';
    const avgColTitle =
      mode === 'month' ? 'TB Tháng này' : 'TB Năm nay';
    const prevColTitle =
      mode === 'month' ? 'TB Tháng trước' : 'TB Năm trước';

    return (
      <table
        style={{
          width: '100%',
          borderCollapse: 'collapse',
          fontSize: isForExport
            ? '12px'
            : compact
            ? 'calc(12.5px * var(--app-font-scale, 1))'
            : 'calc(13.5px * var(--app-font-scale, 1))',
          color: '#111827',
          backgroundColor: '#FFFFFF',
        }}
      >
        <thead>
          <tr>
            <th
              style={{
                border: '1px solid #CBD5E1',
                backgroundColor: '#F1F5F9',
                color: '#0F172A',
                fontWeight: 700,
                textAlign: 'left',
                padding: firstHeadPad,
                minWidth: isForExport ? '170px' : compact ? '126px' : '142px',
                position: stickyFirst ? 'sticky' : 'static',
                left: 0,
                zIndex: 10,
                whiteSpace: 'nowrap',
                boxShadow: stickyFirst ? '2px 0 4px -2px rgba(15, 23, 42, 0.14)' : undefined,
              }}
            >
              Hạng mục
            </th>

            {mode === 'week' ? (
              <>
                <th
                  style={{
                    border: '1px solid #CBD5E1',
                    backgroundColor: '#E8F0FE',
                    color: '#1E3A8A',
                    fontWeight: 700,
                    textAlign: 'center',
                    padding: headPad,
                    minWidth: compact ? '78px' : '96px',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <div>Tuần này</div>
                  {snapshot.columns[0]?.subLabel && (
                    <div style={{ fontSize: '10.5px', fontWeight: 500, color: '#3B5EA8' }}>
                      {snapshot.columns[0].subLabel}
                    </div>
                  )}
                </th>
                {showCompare && (
                  <>
                    <th
                      style={{
                        border: '1px solid #CBD5E1',
                        backgroundColor: '#F8FAFC',
                        color: '#475569',
                        fontWeight: 600,
                        textAlign: 'center',
                        padding: headPad,
                        minWidth: compact ? '78px' : '96px',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <div>Tuần trước</div>
                      {snapshot.columns[1]?.subLabel && (
                        <div style={{ fontSize: '10.5px', fontWeight: 500, color: '#64748B' }}>
                          {snapshot.columns[1].subLabel}
                        </div>
                      )}
                    </th>
                    <th
                      style={{
                        border: '1px solid #CBD5E1',
                        backgroundColor: '#F8FAFC',
                        color: '#0F172A',
                        fontWeight: 700,
                        textAlign: 'center',
                        padding: headPad,
                        minWidth: '106px',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      Tăng/Giảm (+/-)
                    </th>
                    <th
                      style={{
                        border: '1px solid #CBD5E1',
                        backgroundColor: '#F8FAFC',
                        color: '#0F172A',
                        fontWeight: 700,
                        textAlign: 'center',
                        padding: headPad,
                        minWidth: '82px',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      Tỷ lệ (%)
                    </th>
                  </>
                )}
                <th
                  style={{
                    border: '1px solid #CBD5E1',
                    backgroundColor: '#FDF3E3',
                    color: '#8C5319',
                    fontWeight: 700,
                    textAlign: 'center',
                    padding: headPad,
                    minWidth: '98px',
                    whiteSpace: 'nowrap',
                  }}
                >
                  Trung bình tháng
                </th>
              </>
            ) : (
              <>
                {showPeriodCols &&
                  snapshot.columns.map((col) => (
                    <th
                      key={col.id}
                      style={{
                        border: '1px solid #CBD5E1',
                        backgroundColor: '#F8FAFC',
                        color: '#1E293B',
                        fontWeight: 600,
                        textAlign: 'center',
                        padding: headPad,
                        minWidth: mode === 'year' && yearGranularity === 'month' ? '48px' : compact ? '60px' : '74px',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <div>{col.label}</div>
                      {col.subLabel && (
                        <div style={{ fontSize: '10px', fontWeight: 400, color: '#64748B' }}>
                          {col.subLabel}
                        </div>
                      )}
                    </th>
                  ))}
                <th
                  style={{
                    border: '1px solid #CBD5E1',
                    backgroundColor: '#E8F0FE',
                    color: '#1E3A8A',
                    fontWeight: 700,
                    textAlign: 'center',
                    padding: headPad,
                    minWidth: compact ? '78px' : '94px',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {avgColTitle}
                </th>
                {showCompare && (
                  <>
                    <th
                      style={{
                        border: '1px solid #CBD5E1',
                        backgroundColor: '#F1F5F9',
                        color: '#475569',
                        fontWeight: 600,
                        textAlign: 'center',
                        padding: headPad,
                        minWidth: compact ? '78px' : '96px',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {prevColTitle}
                    </th>
                    <th
                      style={{
                        border: '1px solid #CBD5E1',
                        backgroundColor: '#F8FAFC',
                        color: '#0F172A',
                        fontWeight: 700,
                        textAlign: 'center',
                        padding: headPad,
                        minWidth: '104px',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      Tăng/Giảm (+/-)
                    </th>
                    <th
                      style={{
                        border: '1px solid #CBD5E1',
                        backgroundColor: '#F8FAFC',
                        color: '#0F172A',
                        fontWeight: 700,
                        textAlign: 'center',
                        padding: headPad,
                        minWidth: '78px',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      Tỷ lệ (%)
                    </th>
                  </>
                )}
                {mode === 'year' && (
                  <th
                    style={{
                      border: '1px solid #CBD5E1',
                      backgroundColor: '#FDF3E3',
                      color: '#8C5319',
                      fontWeight: 700,
                      textAlign: 'center',
                      padding: headPad,
                      minWidth: '88px',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    Mục tiêu năm
                  </th>
                )}
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {snapshot.rows.map((row, idx) => {
            const isEven = idx % 2 === 1;
            const rowBg = isEven ? '#FAFBFD' : '#FFFFFF';
            const dColor =
              row.delta.direction === 'up'
                ? '#15803D'
                : row.delta.direction === 'down'
                ? '#DC2626'
                : '#64748B';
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
                    border: '1px solid #CBD5E1',
                    backgroundColor: rowBg,
                    color: '#0F172A',
                    fontWeight: 600,
                    padding: firstCellPad,
                    position: stickyFirst ? 'sticky' : 'static',
                    left: 0,
                    zIndex: 5,
                    whiteSpace: 'nowrap',
                    boxShadow: stickyFirst ? '2px 0 4px -2px rgba(15, 23, 42, 0.1)' : undefined,
                  }}
                >
                  {row.label}
                </td>

                {mode === 'week' ? (
                  <>
                    <td
                      className="tabular-nums"
                      style={{
                        border: '1px solid #CBD5E1',
                        backgroundColor: '#E8F0FE',
                        color: '#1E3A8A',
                        fontWeight: 700,
                        textAlign: 'center',
                        padding: cellPad,
                      }}
                    >
                      {row.cells[0] === null ? '—' : row.cells[0]}
                    </td>
                    {showCompare && (
                      <>
                        <td
                          className="tabular-nums"
                          style={{
                            border: '1px solid #CBD5E1',
                            backgroundColor: rowBg,
                            color: '#475569',
                            fontWeight: 500,
                            textAlign: 'center',
                            padding: cellPad,
                          }}
                        >
                          {row.cells[1] === null ? '—' : row.cells[1]}
                        </td>
                        <td
                          className="tabular-nums"
                          style={{
                            border: '1px solid #CBD5E1',
                            backgroundColor: rowBg,
                            color: dColor,
                            fontWeight: 700,
                            textAlign: 'center',
                            padding: cellPad,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {arrow} {formatSignedNumber(row.delta.diff)}
                        </td>
                        <td
                          className="tabular-nums"
                          style={{
                            border: '1px solid #CBD5E1',
                            backgroundColor: rowBg,
                            color: dColor,
                            fontWeight: 700,
                            textAlign: 'center',
                            padding: cellPad,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {row.delta.direction === 'flat'
                            ? '0%'
                            : `${formatSignedNumber(row.delta.percent)}%`}
                        </td>
                      </>
                    )}
                    <td
                      className="tabular-nums"
                      style={{
                        border: '1px solid #CBD5E1',
                        backgroundColor: '#FDF3E3',
                        color: '#8C5319',
                        fontWeight: 700,
                        textAlign: 'center',
                        padding: cellPad,
                      }}
                    >
                      {row.monthAvg ?? 0}
                    </td>
                  </>
                ) : (
                  <>
                    {showPeriodCols &&
                      row.cells.map((val, cIdx) => (
                        <td
                          key={cIdx}
                          className="tabular-nums"
                          style={{
                            border: '1px solid #CBD5E1',
                            backgroundColor: rowBg,
                            color: val === null ? '#94A3B8' : '#1E293B',
                            fontWeight: 500,
                            textAlign: 'center',
                            padding: cellPad,
                          }}
                        >
                          {val === null ? '—' : val}
                        </td>
                      ))}
                    <td
                      className="tabular-nums"
                      style={{
                        border: '1px solid #CBD5E1',
                        backgroundColor: '#E8F0FE',
                        color: '#1E3A8A',
                        fontWeight: 700,
                        textAlign: 'center',
                        padding: cellPad,
                      }}
                    >
                      {row.currentValue}
                    </td>
                    {showCompare && (
                      <>
                        <td
                          className="tabular-nums"
                          style={{
                            border: '1px solid #CBD5E1',
                            backgroundColor: '#F8FAFC',
                            color: '#475569',
                            fontWeight: 500,
                            textAlign: 'center',
                            padding: cellPad,
                          }}
                        >
                          {row.previousValue}
                        </td>
                        <td
                          className="tabular-nums"
                          style={{
                            border: '1px solid #CBD5E1',
                            backgroundColor: rowBg,
                            color: dColor,
                            fontWeight: 700,
                            textAlign: 'center',
                            padding: cellPad,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {arrow} {formatSignedNumber(row.delta.diff)}
                        </td>
                        <td
                          className="tabular-nums"
                          style={{
                            border: '1px solid #CBD5E1',
                            backgroundColor: rowBg,
                            color: dColor,
                            fontWeight: 700,
                            textAlign: 'center',
                            padding: cellPad,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {row.delta.direction === 'flat'
                            ? '0%'
                            : `${formatSignedNumber(row.delta.percent)}%`}
                        </td>
                      </>
                    )}
                    {mode === 'year' && (
                      <td
                        className="tabular-nums"
                        style={{
                          border: '1px solid #CBD5E1',
                          backgroundColor: '#FDF3E3',
                          color: '#8C5319',
                          fontWeight: 700,
                          textAlign: 'center',
                          padding: cellPad,
                        }}
                      >
                        {row.annualTarget && row.annualTarget > 0 ? row.annualTarget : '—'}
                      </td>
                    )}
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
      <div className="print-hidden bg-white border border-slate-200 rounded-xl p-3 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3">
          {/* 3-mode switch: Theo Tuần | Theo Tháng | Theo Năm */}
          <div
            role="tablist"
            aria-label="Chế độ xem thống kê"
            className="grid grid-cols-3 w-full sm:w-auto sm:inline-flex items-center p-1 bg-slate-100 rounded-lg"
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
                  className={`min-h-[38px] px-2 sm:px-4 rounded-md text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#1E3A5F] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>

          {/* Export buttons (PRESERVED intact) */}
          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0 w-full sm:w-auto">
            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => void handleExportPDF()}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 sm:gap-2 rounded-lg bg-[#8C5319] px-3 sm:px-4 text-xs sm:text-sm font-medium text-white hover:bg-[#734312] disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {exportingPdf ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <FileDown className="w-4 h-4 shrink-0" />
              )}
              <span>{exportingPdf ? 'Đang tạo...' : 'Xuất PDF'}</span>
            </button>
            <button
              type="button"
              onClick={() => setExcelModalOpen(true)}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 sm:gap-2 rounded-lg border border-slate-300 bg-white px-3 sm:px-4 text-xs sm:text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
              <span className="sm:hidden">Xuất Excel</span>
              <span className="hidden sm:inline">Xuất Excel báo cáo tháng (.xlsx)</span>
            </button>
          </div>
        </div>

        {/* Time picker + Compare toggle + Group filter */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:flex-wrap pt-2.5 border-t border-slate-100">
          {mode === 'week' && (
            <div className="flex items-center gap-1.5 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => handleShiftWeek(-1)}
                aria-label="Tuần trước"
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <select
                value={selectedWeekKey}
                onChange={(e) => handleSelectWeekOption(e.target.value)}
                className="flex-1 min-w-0 sm:flex-none min-h-[40px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs sm:text-sm font-medium text-slate-800 focus:border-[#1E3A5F] focus:outline-none sm:max-w-[220px]"
              >
                {yearWeekOptions.map((w) => (
                  <option key={w.weekKey} value={w.weekKey}>
                    {w.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => handleShiftWeek(1)}
                aria-label="Tuần sau"
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 shrink-0"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {mode === 'month' && (
            <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto">
              <select
                value={selectedMonth}
                onChange={(e) => onSelectMonth(Number(e.target.value))}
                className="w-full sm:w-auto min-h-[40px] rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-800 focus:border-[#1E3A5F] focus:outline-none tabular-nums"
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={m}>
                    Tháng {m}
                  </option>
                ))}
              </select>
              <select
                value={selectedYear}
                onChange={(e) => onSelectYear(Number(e.target.value))}
                className="w-full sm:w-auto min-h-[40px] rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-800 focus:border-[#1E3A5F] focus:outline-none tabular-nums"
              >
                {[2025, 2026, 2027, 2028].map((y) => (
                  <option key={y} value={y}>
                    Năm {y}
                  </option>
                ))}
              </select>
            </div>
          )}

          {mode === 'year' && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
              <select
                value={selectedYear}
                onChange={(e) => onSelectYear(Number(e.target.value))}
                className="w-full sm:w-auto min-h-[40px] rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-800 focus:border-[#1E3A5F] focus:outline-none tabular-nums"
              >
                {[2025, 2026, 2027, 2028].map((y) => (
                  <option key={y} value={y}>
                    Năm {y}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 sm:inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setYearGranularity('quarter')}
                  className={`min-h-[34px] px-2.5 rounded-md text-xs font-medium whitespace-nowrap ${
                    yearGranularity === 'quarter'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  4 Quý (Q1–Q4)
                </button>
                <button
                  type="button"
                  onClick={() => setYearGranularity('month')}
                  className={`min-h-[34px] px-2.5 rounded-md text-xs font-medium whitespace-nowrap ${
                    yearGranularity === 'month'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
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
            className={`w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              showCompare
                ? 'border-[#1E3A5F]/40 bg-[#1E3A5F]/8 text-[#1E3A5F]'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <GitCompareArrows className="w-4 h-4 shrink-0" />
            <span>{showCompare ? 'Đang so sánh kỳ trước' : 'Bật so sánh kỳ trước'}</span>
          </button>

          {/* Tổ filter */}
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <label className="text-xs font-medium text-slate-500 shrink-0">Tổ:</label>
            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="flex-1 sm:flex-none min-h-[40px] rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-800 focus:border-[#1E3A5F] focus:outline-none"
            >
              <option value="ALL">Tất cả các tổ</option>
              {groups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Category filter row (SV1..SV6 grouped as Sinh viên) */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 sm:flex-wrap">
          <span className="text-xs font-medium text-slate-500 mr-1 shrink-0">Phân loại:</span>
          {STATS_CATEGORY_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setCategoryFilter(opt.id)}
              className={`min-h-[32px] px-2.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                categoryFilter === opt.id
                  ? 'bg-slate-900 border-slate-900 text-white'
                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* 2. 4 KPI Summary Cards (2x2 grid on mobile portrait) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        {/* KPI 1: Tổng danh sách */}
        <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 flex flex-col justify-between gap-1.5 sm:gap-2 min-w-0">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500 truncate">Tổng danh sách</div>
          <div className="text-xl sm:text-[28px] font-bold text-slate-900 tabular-nums leading-none">
            {snapshot.kpi.totalMembers}
          </div>
          <div className="text-[11px] sm:text-[11.5px] text-slate-500 flex items-center gap-1 flex-wrap">
            <span>Báp-têm:</span>
            <DeltaText delta={snapshot.kpi.baptismsDelta} compact />
          </div>
        </div>

        {/* KPI 2: TB Bàn-Chúa */}
        <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 flex flex-col justify-between gap-1.5 sm:gap-2 min-w-0">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500 truncate">
            {mode === 'week' ? 'Nhóm Bàn-Chúa' : 'TB Bàn-Chúa'}
          </div>
          <div className="text-xl sm:text-[28px] font-bold text-[#1E3A5F] tabular-nums leading-none">
            {snapshot.kpi.lordsTableValue}
          </div>
          <div className="text-[11px] sm:text-[11.5px] text-slate-500 flex items-center gap-1 flex-wrap">
            <DeltaText delta={snapshot.kpi.lordsTableDelta} />
          </div>
        </div>

        {/* KPI 3: Nhóm thường xuyên */}
        <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 flex flex-col justify-between gap-1.5 sm:gap-2 min-w-0">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500 truncate">Nhóm thường xuyên</div>
          <div className="text-xl sm:text-[28px] font-bold text-emerald-800 tabular-nums leading-none">
            {snapshot.kpi.regularValue}
          </div>
          <div className="text-[11px] sm:text-[11.5px] text-slate-500 flex items-center gap-1 flex-wrap">
            <DeltaText delta={snapshot.kpi.regularDelta} />
          </div>
        </div>

        {/* KPI 4: Tăng mạnh nhất / Cần chú ý */}
        <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 flex flex-col justify-between gap-1.5 sm:gap-2 min-w-0">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500 truncate">Biến động nổi bật</div>
          <div className="space-y-1 text-[11px] sm:text-xs">
            <div className="flex items-center justify-between gap-1.5 min-w-0">
              <span className="inline-flex items-center gap-1 text-emerald-700 font-medium min-w-0">
                <TrendingUp className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                <span className="truncate">
                  {snapshot.kpi.topGainer
                    ? snapshot.kpi.topGainer.shortLabel
                    : 'Chưa tăng'}
                </span>
              </span>
              {snapshot.kpi.topGainer ? (
                <span className="font-bold text-emerald-700 tabular-nums shrink-0">
                  ▲{formatSignedNumber(snapshot.kpi.topGainer.delta.percent)}%
                </span>
              ) : (
                <span className="text-slate-400">—</span>
              )}
            </div>
            <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-slate-100 min-w-0">
              <span className="inline-flex items-center gap-1 text-red-600 font-medium min-w-0">
                <TrendingDown className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                <span className="truncate">
                  {snapshot.kpi.topDropper
                    ? snapshot.kpi.topDropper.shortLabel
                    : 'Chưa giảm'}
                </span>
              </span>
              {snapshot.kpi.topDropper ? (
                <span className="font-bold text-red-600 tabular-nums shrink-0">
                  ▼{formatSignedNumber(snapshot.kpi.topDropper.delta.percent)}%
                </span>
              ) : (
                <span className="text-slate-400">—</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 3. Multi-Dimensional Comparison Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-3.5 sm:px-5 py-3 sm:py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2">
          <div className="min-w-0">
            <h2 className="text-[14px] sm:text-base font-bold text-slate-900">
              Bảng so sánh chi tiết — {snapshot.periodLabel}
            </h2>
            <p className="mt-0.5 text-[11.5px] sm:text-xs text-slate-500">
              {categoryLabel} · {groupLabel} · {snapshot.filteredMemberCount} thành viên ·{' '}
              {snapshot.recordedWeeksCount} tuần có điểm danh
              {showCompare ? ` · So với ${snapshot.prevPeriodLabel}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] flex-wrap text-slate-500 shrink-0">
            <span className="font-semibold text-emerald-700">▲ Tăng</span>
            <span className="font-semibold text-red-600">▼ Giảm</span>
            <span className="font-medium text-slate-500">— Không đổi</span>
          </div>
        </div>

        <div className={`w-full overflow-x-auto scroll-smooth-x ${displayPrefs.compactMobile ? 'p-2 sm:p-3' : 'p-2.5 sm:p-4'}`}>
          {renderComparisonTable(false)}
        </div>

        {snapshot.prevRecordedWeeksCount === 0 && showCompare && (
          <div className="px-4 sm:px-5 py-2.5 border-t border-slate-100 bg-slate-50 text-xs text-slate-500">
            Lưu ý: {snapshot.prevPeriodLabel} chưa có dữ liệu điểm danh trên hệ thống, nên số liệu kỳ trước hiển thị bằng 0.
          </div>
        )}
      </div>

      {/* 4. 3 Interactive Recharts Visualizations */}
      <StatsCharts
        snapshot={snapshot}
        showCompare={showCompare}
        selectedTrendKeys={selectedTrendKeys}
        onToggleTrendKey={handleToggleTrendKey}
        onResetTrendKeys={() => setSelectedTrendKeys(DEFAULT_TREND_METRICS)}
      />

      {/* Dedicated Off-screen 2-page A4 Landscape Snapshot Nodes for Crisp Full PDF Export */}
      {exportingPdf && (
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            left: '-9999px',
            top: 0,
            width: '1080px',
            pointerEvents: 'none',
            opacity: 1,
            zIndex: -1,
          }}
        >
          {/* PDF PAGE 1: Header + 4 KPI Cards + Full Comparison Table */}
          <div
            ref={pdfPage1Ref}
            style={{
              width: '1080px',
              backgroundColor: '#FFFFFF',
              padding: '26px 32px',
              fontFamily: '"Be Vietnam Pro", system-ui, sans-serif',
              color: '#0F172A',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-end',
                borderBottom: '2px solid #1E3A5F',
                paddingBottom: '12px',
                marginBottom: '16px',
              }}
            >
              <div>
                <div style={{ fontSize: '20px', fontWeight: 700, color: '#1E3A5F' }}>
                  BÁO CÁO THỐNG KÊ SO SÁNH — ĐIỂM DANH TÂN PHÚ
                </div>
                <div style={{ fontSize: '12.5px', color: '#475569', marginTop: '4px' }}>
                  Kỳ báo cáo: <strong>{snapshot.periodLabel}</strong>
                  {showCompare ? ` (so với ${snapshot.prevPeriodLabel})` : ''} &nbsp;·&nbsp; Phân loại:{' '}
                  <strong>{categoryLabel}</strong> &nbsp;·&nbsp; Tổ: <strong>{groupLabel}</strong>
                </div>
              </div>
              <div style={{ textAlign: 'right', fontSize: '11.5px', color: '#475569' }}>
                <div>
                  Ngày xuất: {new Date().toLocaleDateString('vi-VN')} &nbsp;·&nbsp; <strong>Trang 1/2</strong>
                </div>
                <div>
                  Thành viên lọc: <strong>{snapshot.filteredMemberCount}</strong> · Tuần có số liệu:{' '}
                  <strong>{snapshot.recordedWeeksCount}</strong>
                </div>
              </div>
            </div>

            {/* 4 KPI Summary Cards for PDF */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                gap: '12px',
                marginBottom: '16px',
              }}
            >
              <div
                style={{
                  border: '1px solid #CBD5E1',
                  borderRadius: '10px',
                  padding: '12px 14px',
                  backgroundColor: '#F8FAFC',
                }}
              >
                <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 600 }}>Tổng danh sách</div>
                <div style={{ fontSize: '24px', fontWeight: 700, color: '#0F172A', marginTop: '4px' }}>
                  {snapshot.kpi.totalMembers}
                </div>
                <div style={{ fontSize: '11px', color: '#475569', marginTop: '4px' }}>
                  Báp-têm kỳ này:{' '}
                  <strong
                    style={{
                      color:
                        snapshot.kpi.baptismsDelta.direction === 'up'
                          ? '#15803D'
                          : snapshot.kpi.baptismsDelta.direction === 'down'
                          ? '#DC2626'
                          : '#64748B',
                    }}
                  >
                    {snapshot.kpi.baptismsDelta.direction === 'up'
                      ? `▲ +${snapshot.kpi.baptismsDelta.diff}`
                      : snapshot.kpi.baptismsDelta.direction === 'down'
                      ? `▼ ${snapshot.kpi.baptismsDelta.diff}`
                      : '— 0'}
                  </strong>
                </div>
              </div>

              <div
                style={{
                  border: '1px solid #CBD5E1',
                  borderRadius: '10px',
                  padding: '12px 14px',
                  backgroundColor: '#F8FAFC',
                }}
              >
                <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 600 }}>
                  {mode === 'week' ? 'Nhóm Bàn-Chúa' : 'TB Bàn-Chúa'}
                </div>
                <div style={{ fontSize: '24px', fontWeight: 700, color: '#1E3A5F', marginTop: '4px' }}>
                  {snapshot.kpi.lordsTableValue}
                </div>
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    marginTop: '4px',
                    color:
                      snapshot.kpi.lordsTableDelta.direction === 'up'
                        ? '#15803D'
                        : snapshot.kpi.lordsTableDelta.direction === 'down'
                        ? '#DC2626'
                        : '#64748B',
                  }}
                >
                  {snapshot.kpi.lordsTableDelta.direction === 'up'
                    ? `▲ +${snapshot.kpi.lordsTableDelta.diff} (+${snapshot.kpi.lordsTableDelta.percent}%)`
                    : snapshot.kpi.lordsTableDelta.direction === 'down'
                    ? `▼ ${snapshot.kpi.lordsTableDelta.diff} (${snapshot.kpi.lordsTableDelta.percent}%)`
                    : '— 0 (0%)'}
                </div>
              </div>

              <div
                style={{
                  border: '1px solid #CBD5E1',
                  borderRadius: '10px',
                  padding: '12px 14px',
                  backgroundColor: '#F8FAFC',
                }}
              >
                <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 600 }}>Nhóm thường xuyên</div>
                <div style={{ fontSize: '24px', fontWeight: 700, color: '#166534', marginTop: '4px' }}>
                  {snapshot.kpi.regularValue}
                </div>
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    marginTop: '4px',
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
                </div>
              </div>

              <div
                style={{
                  border: '1px solid #CBD5E1',
                  borderRadius: '10px',
                  padding: '12px 14px',
                  backgroundColor: '#F8FAFC',
                }}
              >
                <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 600 }}>Biến động nổi bật</div>
                <div style={{ fontSize: '11.5px', color: '#15803D', fontWeight: 700, marginTop: '6px' }}>
                  ▲{' '}
                  {snapshot.kpi.topGainer
                    ? `${snapshot.kpi.topGainer.shortLabel} (+${snapshot.kpi.topGainer.delta.percent}%)`
                    : 'Chưa có tăng'}
                </div>
                <div style={{ fontSize: '11.5px', color: '#DC2626', fontWeight: 700, marginTop: '6px' }}>
                  ▼{' '}
                  {snapshot.kpi.topDropper
                    ? `${snapshot.kpi.topDropper.shortLabel} (${snapshot.kpi.topDropper.delta.percent}%)`
                    : 'Không có giảm'}
                </div>
              </div>
            </div>

            {renderComparisonTable(true)}

            <div
              style={{
                marginTop: '14px',
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '11px',
                color: '#64748B',
              }}
            >
              <span>Chú thích: ▲ Xanh lá = Tăng · ▼ Đỏ = Giảm · — Xám = Không đổi</span>
              <span>Hội Thánh Tân Phú — Trang 1/2</span>
            </div>
          </div>

          {/* PDF PAGE 2: All 3 Charts (BarChart, DonutChart, AreaChart) */}
          <div
            ref={pdfPage2Ref}
            style={{
              width: '1080px',
              backgroundColor: '#FFFFFF',
              padding: '24px 32px',
              marginTop: '24px',
              fontFamily: '"Be Vietnam Pro", system-ui, sans-serif',
              color: '#0F172A',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-end',
                borderBottom: '2px solid #1E3A5F',
                paddingBottom: '10px',
                marginBottom: '14px',
              }}
            >
              <div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: '#1E3A5F' }}>
                  BIỂU ĐỒ TRỰC QUAN — {snapshot.periodLabel.toUpperCase()}
                </div>
                <div style={{ fontSize: '12px', color: '#475569', marginTop: '3px' }}>
                  Phân loại: <strong>{categoryLabel}</strong> &nbsp;·&nbsp; Tổ: <strong>{groupLabel}</strong>
                  {showCompare ? ` · So sánh với ${snapshot.prevPeriodLabel}` : ''}
                </div>
              </div>
              <div style={{ textAlign: 'right', fontSize: '11.5px', color: '#475569' }}>
                <div>
                  Ngày xuất: {new Date().toLocaleDateString('vi-VN')} &nbsp;·&nbsp; <strong>Trang 2/2</strong>
                </div>
              </div>
            </div>

            <StatsChartsPdfSheet
              snapshot={snapshot}
              showCompare={showCompare}
              selectedTrendKeys={selectedTrendKeys}
            />

            <div
              style={{
                marginTop: '12px',
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '11px',
                color: '#64748B',
              }}
            >
              <span>Dữ liệu đồng bộ trực tiếp từ ứng dụng Điểm Danh Tân Phú</span>
              <span>Hội Thánh Tân Phú — Trang 2/2</span>
            </div>
          </div>
        </div>
      )}

      {/* Preserved Monthly Excel Report Modal (PHIẾU THỐNG KÊ SỐ LIỆU) */}
      <MonthlyReportExportModal
        open={excelModalOpen}
        onClose={() => setExcelModalOpen(false)}
        defaultYear={selectedYear}
        defaultMonth={selectedMonth}
        members={members}
        attendance={attendance}
        onToast={onToast}
      />
    </div>
  );
};
