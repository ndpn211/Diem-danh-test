import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  FileDown,
  GraduationCap,
  Home,
  Loader2,
  Users,
  X,
} from 'lucide-react';
import {
  AttendanceWeekDoc,
  isAttending,
  isInStudentDorm,
  MeetingKey,
  MEETINGS,
  Member,
} from '../types';
import {
  formatDateVN,
  getQuarterOfMonth,
  getWeekInfoFromKey,
  getWeeksInMonth,
  getWeeksInYear,
  WeekInfo,
} from '../utils/dates';
import { exportSectionsToPDF } from '../utils/export';
import { AnalyticsMode } from '../utils/statsAnalytics';
import {
  isCombinedStudentOrDormMember,
  isOutsideStudentMember,
} from '../utils/westRegionReport';
import { useBackButton } from '../hooks/useBackButton';

type ChartPeriodMode = 'week' | 'month' | 'quarter' | 'year';
type ChartGroupScope = 'nsv' | 'outside_sv' | 'combined';

interface GroupChartExportModalProps {
  open: boolean;
  onClose: () => void;
  mode: AnalyticsMode;
  selectedWeekKey: string;
  selectedYear: number;
  selectedMonth: number;
  members: Member[];
  attendance: Record<string, AttendanceWeekDoc>;
  workspaceLabel: string;
  workspaceSlug: string;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

interface ChartBarDatum {
  key: MeetingKey;
  label: string;
  shortLabel: string;
  avgCount: number;
  totalVisits: number;
  ratePct: number;
}

interface ComputedChartData {
  totalMembers: number;
  outsideCount?: number;
  dormCount?: number;
  weeksWithData: number;
  totalWeeks: number;
  bars: ChartBarDatum[];
  maxRate: number;
}

function getTargetWeeks(
  mode: ChartPeriodMode,
  selectedWeekKey: string,
  selectedYear: number,
  selectedMonth: number,
  selectedQuarter: 1 | 2 | 3 | 4
): { weeks: WeekInfo[]; periodLabel: string; fileSlug: string } {
  if (mode === 'week') {
    const info = getWeekInfoFromKey(selectedWeekKey);
    return {
      weeks: [info],
      periodLabel: info.label,
      fileSlug: selectedWeekKey,
    };
  }
  if (mode === 'month') {
    return {
      weeks: getWeeksInMonth(selectedYear, selectedMonth),
      periodLabel: `Tháng ${selectedMonth}/${selectedYear}`,
      fileSlug: `T${selectedMonth}_${selectedYear}`,
    };
  }
  if (mode === 'quarter') {
    const startMonth = (selectedQuarter - 1) * 3 + 1;
    const seen = new Set<string>();
    const weeks: WeekInfo[] = [];
    for (let m = startMonth; m < startMonth + 3; m++) {
      for (const w of getWeeksInMonth(selectedYear, m)) {
        if (!seen.has(w.weekKey)) {
          seen.add(w.weekKey);
          weeks.push(w);
        }
      }
    }
    return {
      weeks,
      periodLabel: `Quý ${selectedQuarter}/${selectedYear}`,
      fileSlug: `Q${selectedQuarter}_${selectedYear}`,
    };
  }
  return {
    weeks: getWeeksInYear(selectedYear),
    periodLabel: `Năm ${selectedYear}`,
    fileSlug: `Nam_${selectedYear}`,
  };
}

function computeChartStats(
  memberIds: Set<string>,
  weeks: WeekInfo[],
  attendance: Record<string, AttendanceWeekDoc>,
  outsideCount?: number,
  dormCount?: number
): ComputedChartData {
  const totals: Record<MeetingKey, number> = {
    prayer: 0,
    gospel: 0,
    homeMeeting: 0,
    smallGroup: 0,
    lordsTable: 0,
    prophesying: 0,
    lifeStudy: 0,
  };
  let weeksWithData = 0;

  for (const w of weeks) {
    const doc = attendance[w.weekKey];
    if (!doc || !doc.records) continue;
    let hasAny = false;
    for (const [mid, rawMask] of Object.entries(doc.records)) {
      if (!memberIds.has(mid)) continue;
      const mask = Number(rawMask) || 0;
      if (mask <= 0) continue;
      hasAny = true;
      for (const mt of MEETINGS) {
        if (isAttending(mask, mt.bit)) {
          totals[mt.key] += 1;
        }
      }
    }
    if (hasAny) weeksWithData += 1;
  }

  const baseCount = memberIds.size;
  const bars: ChartBarDatum[] = MEETINGS.map((mt) => {
    const avgCount =
      weeksWithData > 0 ? Math.round((totals[mt.key] / weeksWithData) * 10) / 10 : 0;
    const ratePct =
      baseCount > 0 && weeksWithData > 0
        ? Math.min(100, Math.round((avgCount / baseCount) * 1000) / 10)
        : 0;
    return {
      key: mt.key,
      label: mt.label,
      shortLabel: mt.shortLabel,
      avgCount,
      totalVisits: totals[mt.key],
      ratePct,
    };
  });

  const maxRate = Math.max(20, ...bars.map((b) => b.ratePct));

  return {
    totalMembers: baseCount,
    outsideCount,
    dormCount,
    weeksWithData,
    totalWeeks: weeks.length,
    bars,
    maxRate,
  };
}

const ExportChartCardTemplate: React.FC<{
  title: string;
  subtitle: string;
  periodLabel: string;
  workspaceLabel: string;
  data: ComputedChartData;
  accentColor: string;
  accentLight: string;
  barColor: string;
  barTopColor: string;
  isCombined?: boolean;
}> = ({
  title,
  subtitle,
  periodLabel,
  workspaceLabel,
  data,
  accentColor,
  accentLight,
  barColor,
  barTopColor,
  isCombined = false,
}) => {
  const chartHeight = 250;
  const maxAxis = Math.min(100, Math.ceil(data.maxRate / 10) * 10 || 100);
  const gridTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(maxAxis * t));

  return (
    <div
      style={{
        width: '960px',
        background: '#FFFFFF',
        color: '#1C1F1C',
        padding: '28px 34px',
        fontFamily: '"Be Vietnam Pro", "Segoe UI", Arial, sans-serif',
        boxSizing: 'border-box',
        borderRadius: '16px',
        border: '1px solid #E5E0D7',
      }}
    >
      {/* Header */}
      <div
        style={{
          borderBottom: `2.5px solid ${accentColor}`,
          paddingBottom: '14px',
          marginBottom: '20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          gap: '16px',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div
            style={{
              fontSize: '20px',
              fontWeight: 700,
              color: accentColor,
              lineHeight: 1.3,
              margin: 0,
            }}
          >
            {title}
          </div>
          <div style={{ fontSize: '12px', color: '#4E5650', marginTop: '4px' }}>
            {subtitle}
          </div>
        </div>
        <div style={{ textAlign: 'right', whiteSpace: 'nowrap', flexShrink: 0 }}>
          <div
            style={{
              display: 'inline-block',
              background: accentLight,
              color: accentColor,
              fontWeight: 700,
              fontSize: '13px',
              padding: '5px 12px',
              borderRadius: '999px',
            }}
          >
            {periodLabel}
          </div>
          <div style={{ fontSize: '10.5px', color: '#6B7280', marginTop: '5px' }}>
            {workspaceLabel} · Xuất ngày {formatDateVN(new Date())}
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div
        style={{
          display: 'flex',
          gap: '12px',
          marginBottom: '22px',
        }}
      >
        <div
          style={{
            flex: 1,
            background: accentLight,
            borderRadius: '12px',
            padding: '10px 14px',
          }}
        >
          <div style={{ fontSize: '11px', fontWeight: 600, color: '#374151' }}>
            Tổng sĩ số đang sinh hoạt
          </div>
          <div
            style={{
              fontSize: '24px',
              fontWeight: 700,
              color: accentColor,
              marginTop: '2px',
              lineHeight: 1.2,
            }}
          >
            {data.totalMembers} người
          </div>
          {isCombined && (
            <div style={{ fontSize: '10.5px', color: '#4E5650', marginTop: '2px' }}>
              SV ở ngoài: {data.outsideCount ?? 0} · Đang ở NSV: {data.dormCount ?? 0}
            </div>
          )}
        </div>
        <div
          style={{
            flex: 1,
            background: '#F6F3EE',
            borderRadius: '12px',
            padding: '10px 14px',
          }}
        >
          <div style={{ fontSize: '11px', fontWeight: 600, color: '#374151' }}>
            Số tuần có dữ liệu điểm danh
          </div>
          <div
            style={{
              fontSize: '24px',
              fontWeight: 700,
              color: '#1C1F1C',
              marginTop: '2px',
              lineHeight: 1.2,
            }}
          >
            {data.weeksWithData}/{data.totalWeeks} tuần
          </div>
        </div>
        <div
          style={{
            flex: 1,
            background: '#F6F3EE',
            borderRadius: '12px',
            padding: '10px 14px',
          }}
        >
          <div style={{ fontSize: '11px', fontWeight: 600, color: '#374151' }}>
            Cao nhất (Nhóm)
          </div>
          {(() => {
            const best = [...data.bars].sort((a, b) => b.ratePct - a.ratePct)[0];
            return (
              <>
                <div
                  style={{
                    fontSize: '22px',
                    fontWeight: 700,
                    color: '#15803D',
                    marginTop: '2px',
                    lineHeight: 1.2,
                  }}
                >
                  {best && best.ratePct > 0 ? `${best.ratePct}%` : '—'}
                </div>
                <div style={{ fontSize: '10.5px', color: '#4E5650', marginTop: '2px' }}>
                  {best && best.ratePct > 0 ? `${best.label} (${best.avgCount} người)` : 'Chưa có dữ liệu'}
                </div>
              </>
            );
          })()}
        </div>
      </div>

      {/* Crisp Pure-CSS Bar Chart with Y-axis Grid & Non-Overlapping Value Labels */}
      <div
        style={{
          position: 'relative',
          paddingTop: '58px',
          paddingBottom: '8px',
          paddingLeft: '46px',
          paddingRight: '8px',
        }}
      >
        {/* Horizontal gridlines */}
        <div
          style={{
            position: 'relative',
            height: `${chartHeight}px`,
            borderBottom: '1.5px solid #9CA3AF',
          }}
        >
          {gridTicks.map((tick) => {
            const bottomPx = Math.round((tick / maxAxis) * chartHeight);
            return (
              <div
                key={tick}
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  bottom: `${bottomPx}px`,
                  borderTop: tick === 0 ? 'none' : '1px dashed #E5E7EB',
                  pointerEvents: 'none',
                  zIndex: 0,
                }}
              >
                <span
                  style={{
                    position: 'absolute',
                    left: '-46px',
                    top: '-7px',
                    width: '38px',
                    textAlign: 'right',
                    fontSize: '10.5px',
                    color: '#6B7280',
                    fontWeight: 500,
                    lineHeight: '14px',
                  }}
                >
                  {tick}%
                </span>
              </div>
            );
          })}

          {/* Bars & labels anchored cleanly from bottom: 0 */}
          <div
            style={{
              position: 'relative',
              zIndex: 2,
              height: `${chartHeight}px`,
              display: 'grid',
              gridTemplateColumns: 'repeat(7, 1fr)',
              gap: '12px',
              paddingLeft: '8px',
              paddingRight: '8px',
            }}
          >
            {data.bars.map((bar) => {
              const barPx =
                bar.ratePct > 0
                  ? Math.max(8, Math.round((bar.ratePct / maxAxis) * chartHeight))
                  : 2;
              return (
                <div
                  key={bar.key}
                  style={{
                    position: 'relative',
                    height: `${chartHeight}px`,
                  }}
                >
                  {/* Value label anchored cleanly 8px above top of bar with solid white backing */}
                  <div
                    style={{
                      position: 'absolute',
                      bottom: `${barPx + 8}px`,
                      left: '50%',
                      transform: 'translateX(-50%)',
                      textAlign: 'center',
                      lineHeight: 1.25,
                      whiteSpace: 'nowrap',
                      background: '#FFFFFF',
                      padding: '2px 6px',
                      borderRadius: '6px',
                      zIndex: 3,
                    }}
                  >
                    <div
                      style={{
                        fontSize: '13px',
                        fontWeight: 700,
                        color: bar.ratePct > 0 ? accentColor : '#9CA3AF',
                        letterSpacing: '0px',
                      }}
                    >
                      {bar.ratePct}%
                    </div>
                    <div
                      style={{
                        fontSize: '10px',
                        color: '#4E5650',
                        fontWeight: 500,
                        marginTop: '1px',
                        letterSpacing: '0px',
                      }}
                    >
                      {data.totalWeeks > 1
                        ? `${bar.avgCount} TB`
                        : `${bar.totalVisits} lượt`}
                    </div>
                  </div>
                  {/* Bar column */}
                  <div
                    style={{
                      position: 'absolute',
                      bottom: '0px',
                      left: '50%',
                      transform: 'translateX(-50%)',
                      width: '56px',
                      height: `${barPx}px`,
                      borderRadius: bar.ratePct > 0 ? '8px 8px 2px 2px' : '2px',
                      background:
                        bar.ratePct > 0
                          ? `linear-gradient(180deg, ${barTopColor} 0%, ${barColor} 100%)`
                          : '#E5E7EB',
                      zIndex: 1,
                    }}
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* X-axis Labels */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(7, 1fr)',
            gap: '12px',
            paddingLeft: '8px',
            paddingRight: '8px',
            marginTop: '10px',
          }}
        >
          {data.bars.map((bar) => (
            <div
              key={bar.key}
              style={{
                textAlign: 'center',
                fontSize: '11.5px',
                fontWeight: 600,
                color: '#1F2937',
                lineHeight: 1.3,
              }}
            >
              {bar.label}
              <div style={{ fontSize: '9.5px', fontWeight: 500, color: '#6B7280', marginTop: '2px' }}>
                {bar.totalVisits} lượt
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Footer */}
      <div
        style={{
          marginTop: '18px',
          paddingTop: '10px',
          borderTop: '1px solid #E5E0D7',
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: '10px',
          color: '#6B7280',
        }}
      >
        <span>{workspaceLabel}</span>
        <span>Chỉ tính thành viên đang sinh hoạt (đã loại trừ người rời đi)</span>
      </div>
    </div>
  );
};

export const GroupChartExportModal: React.FC<GroupChartExportModalProps> = ({
  open,
  onClose,
  mode,
  selectedWeekKey,
  selectedYear,
  selectedMonth,
  members,
  attendance,
  workspaceLabel,
  workspaceSlug,
  onToast,
}) => {
  const [periodMode, setPeriodMode] = useState<ChartPeriodMode>(mode);
  const [year, setYear] = useState<number>(selectedYear);
  const [month, setMonth] = useState<number>(selectedMonth);
  const [quarter, setQuarter] = useState<1 | 2 | 3 | 4>(() =>
    getQuarterOfMonth(selectedMonth)
  );
  const [groupScope, setGroupScope] = useState<ChartGroupScope>('nsv');
  const [busy, setBusy] = useState(false);
  const chartRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setPeriodMode(mode);
    setYear(selectedYear);
    setMonth(selectedMonth);
    setQuarter(getQuarterOfMonth(selectedMonth));
  }, [open, mode, selectedYear, selectedMonth]);

  useBackButton(open, () => {
    if (!busy) onClose();
  });

  const yearOptions = useMemo(
    () =>
      Array.from(
        new Set([selectedYear - 1, selectedYear, selectedYear + 1, 2026, 2027])
      ).sort(),
    [selectedYear]
  );

  const { weeks, periodLabel, fileSlug } = useMemo(
    () => getTargetWeeks(periodMode, selectedWeekKey, year, month, quarter),
    [periodMode, selectedWeekKey, year, month, quarter]
  );

  const nsvMembers = useMemo(
    () =>
      members.filter(
        (m) => m.isActive !== false && m.membershipStatus !== 'left' && isInStudentDorm(m)
      ),
    [members]
  );

  const outsideSvMembers = useMemo(
    () => members.filter(isOutsideStudentMember),
    [members]
  );

  const combinedMembers = useMemo(
    () => members.filter(isCombinedStudentOrDormMember),
    [members]
  );

  const activeConfig = useMemo(() => {
    if (groupScope === 'nsv') {
      return {
        label: 'NSV (chỉ Nhà sinh viên)',
        shortLabel: 'NSV',
        title: 'Biểu đồ chuyên cần - Nhóm NSV',
        subtitle: 'Chỉ tính thành viên đang ở Nhà Sinh Viên (cả sinh viên & người đi làm)',
        filePrefix: 'BieuDo_NSV',
        accentColor: '#1E3A5F',
        accentLight: '#DBEAFE',
        barColor: '#2563EB',
        barTopColor: '#60A5FA',
        isCombined: false,
        data: computeChartStats(new Set(nsvMembers.map((m) => m.id)), weeks, attendance),
      };
    }
    if (groupScope === 'outside_sv') {
      return {
        label: 'Sinh viên ngoài (SV ở ngoài)',
        shortLabel: 'SV ngoài',
        title: 'Biểu đồ chuyên cần - Sinh viên ngoài',
        subtitle: 'Chỉ tính sinh viên các độ tuổi ở ngoài (chưa ở Nhà Sinh Viên)',
        filePrefix: 'BieuDo_SV_Ngoai',
        accentColor: '#0F5132',
        accentLight: '#D1E7DD',
        barColor: '#198754',
        barTopColor: '#52B788',
        isCombined: false,
        data: computeChartStats(
          new Set(outsideSvMembers.map((m) => m.id)),
          weeks,
          attendance
        ),
      };
    }
    return {
      label: 'NSV + Sinh viên ngoài',
      shortLabel: 'NSV + SV ngoài',
      title: 'Biểu đồ chuyên cần - NSV + Sinh viên ngoài',
      subtitle:
        'Gộp sinh viên các độ tuổi ở ngoài + thành viên đang ở Nhà Sinh Viên (không đếm trùng)',
      filePrefix: 'BieuDo_NSV_Va_SV_Ngoai',
      accentColor: '#7A4E1D',
      accentLight: '#FEF3C7',
      barColor: '#B45309',
      barTopColor: '#F59E0B',
      isCombined: true,
      data: computeChartStats(
        new Set(combinedMembers.map((m) => m.id)),
        weeks,
        attendance,
        outsideSvMembers.length,
        nsvMembers.length
      ),
    };
  }, [groupScope, nsvMembers, outsideSvMembers, combinedMembers, weeks, attendance]);

  if (!open) return null;

  const handleExportPdf = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 120)))
      );
      if (!chartRef.current) throw new Error('Không tìm thấy vùng biểu đồ');

      const fileName = `${activeConfig.filePrefix}_${workspaceSlug}_${fileSlug}.pdf`;
      await exportSectionsToPDF([chartRef.current], fileName);
      onToast(
        `Đã xuất PDF "${fileName}" (${activeConfig.shortLabel} · ${periodLabel}).`,
        'success'
      );
    } catch (err) {
      console.error('Group chart export error:', err);
      onToast('Không thể xuất file PDF biểu đồ. Vui lòng thử lại.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const scopeOptions: Array<{
    id: ChartGroupScope;
    title: string;
    desc: string;
    count: number;
    icon: React.ComponentType<{ className?: string }>;
    iconClass: string;
  }> = [
    {
      id: 'nsv',
      title: 'NSV (chỉ Nhà sinh viên)',
      desc: 'Chỉ tính người đang tick "Đang ở Nhà Sinh Viên".',
      count: nsvMembers.length,
      icon: Home,
      iconClass: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
    },
    {
      id: 'outside_sv',
      title: 'Sinh viên ngoài (SV ở ngoài)',
      desc: 'Chỉ tính sinh viên các độ tuổi chưa ở Nhà Sinh Viên.',
      count: outsideSvMembers.length,
      icon: GraduationCap,
      iconClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    },
    {
      id: 'combined',
      title: 'NSV + Sinh viên ngoài',
      desc: `Gộp cả 2 nhóm (SV ngoài: ${outsideSvMembers.length} · NSV: ${nsvMembers.length}, không đếm trùng).`,
      count: combinedMembers.length,
      icon: Users,
      iconClass: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-3 sm:p-4"
      onClick={() => !busy && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Xuất PDF biểu đồ chuyên cần NSV / SV"
        className="w-[95vw] sm:w-full sm:max-w-lg max-h-[90dvh] flex flex-col rounded-3xl bg-m3-surface-low text-m3-on-surface shadow-xl overflow-hidden m3-transition"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-m3-outline-variant/50 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-2xl bg-m3-primary-container text-m3-on-primary-container flex items-center justify-center shrink-0">
              <BarChart3 className="w-4.5 h-4.5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-m3-on-surface truncate">
                Xuất PDF biểu đồ chuyên cần
              </h2>
              <p className="text-[0.6875rem] text-m3-on-surface-variant truncate">
                {activeConfig.shortLabel} · <strong className="text-m3-on-surface">{periodLabel}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Đóng"
            className="min-h-[38px] min-w-[38px] -mr-1.5 flex items-center justify-center rounded-full text-m3-on-surface-variant hover:bg-m3-surface-high disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
          {/* Period Selector */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-m3-on-surface">
              1. Chọn kỳ báo cáo
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex p-0.5 rounded-full bg-m3-surface gap-0.5">
                {(
                  [
                    { id: 'week', label: 'Tuần' },
                    { id: 'month', label: 'Tháng' },
                    { id: 'quarter', label: 'Quý' },
                    { id: 'year', label: 'Năm' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPeriodMode(opt.id)}
                    className={`min-h-[32px] rounded-full px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                      periodMode === opt.id
                        ? 'bg-m3-primary text-m3-on-primary'
                        : 'text-m3-on-surface-variant hover:text-m3-on-surface'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {periodMode === 'month' && (
                <select
                  value={month}
                  onChange={(e) => setMonth(Number(e.target.value))}
                  aria-label="Chọn tháng"
                  className="min-h-[34px] rounded-full bg-m3-surface-high px-3 text-xs font-semibold text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                    <option key={m} value={m}>
                      Tháng {m}
                    </option>
                  ))}
                </select>
              )}

              {periodMode === 'quarter' && (
                <select
                  value={quarter}
                  onChange={(e) => setQuarter(Number(e.target.value) as 1 | 2 | 3 | 4)}
                  aria-label="Chọn quý"
                  className="min-h-[34px] rounded-full bg-m3-surface-high px-3 text-xs font-semibold text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                >
                  <option value={1}>Quý I (T1–T3)</option>
                  <option value={2}>Quý II (T4–T6)</option>
                  <option value={3}>Quý III (T7–T9)</option>
                  <option value={4}>Quý IV (T10–T12)</option>
                </select>
              )}

              {periodMode !== 'week' && (
                <select
                  value={year}
                  onChange={(e) => setYear(Number(e.target.value))}
                  aria-label="Chọn năm"
                  className="min-h-[34px] rounded-full bg-m3-surface-high px-3 text-xs font-semibold text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40 tabular-nums"
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      Năm {y}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* 3-Option Target Group Filter */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-m3-on-surface">
              2. Chọn nhóm đối tượng xuất biểu đồ
            </span>
            <div className="space-y-2">
              {scopeOptions.map((opt) => {
                const Icon = opt.icon;
                const active = groupScope === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setGroupScope(opt.id)}
                    className={`w-full text-left rounded-2xl p-3 flex items-center gap-3 border m3-transition ${
                      active
                        ? 'bg-m3-primary-container/50 border-m3-primary/60 ring-1 ring-m3-primary/30'
                        : 'bg-m3-surface border-m3-outline-variant/45 hover:bg-m3-surface-high/60'
                    }`}
                  >
                    <span
                      className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 ${opt.iconClass}`}
                    >
                      <Icon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs sm:text-sm font-semibold text-m3-on-surface leading-snug">
                          {opt.title}
                        </span>
                        <span className="shrink-0 rounded-full bg-m3-surface-high px-2 py-0.5 text-[0.65rem] font-bold text-m3-on-surface tabular-nums">
                          {opt.count} người
                        </span>
                      </div>
                      <p className="text-[0.6875rem] text-m3-on-surface-variant mt-0.5 leading-snug">
                        {opt.desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <p className="text-[0.65rem] text-m3-on-surface-variant text-center leading-relaxed px-1">
            Xuất file PDF nền trắng rõ nét. Trên iPhone/iPad sẽ mở bảng Chia sẻ để lưu hoặc gửi ngay.
          </p>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-m3-outline-variant/50 bg-m3-surface flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="min-h-[40px] px-4 rounded-full bg-m3-surface-high text-xs sm:text-sm font-medium text-m3-on-surface hover:bg-m3-surface-highest"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleExportPdf()}
            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-5 rounded-full bg-m3-primary-container hover:brightness-95 text-xs sm:text-sm font-semibold text-m3-on-primary-container disabled:opacity-50 m3-transition whitespace-nowrap"
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <FileDown className="w-4 h-4 shrink-0" />
            )}
            <span>{busy ? 'Đang tạo...' : 'Xuất PDF'}</span>
          </button>
        </div>
      </div>

      {/* Off-screen High-Contrast White Template for Crisp PDF Capture */}
      <div
        style={{
          position: 'fixed',
          left: '-14000px',
          top: 0,
          pointerEvents: 'none',
          zIndex: -1,
        }}
      >
        <div ref={chartRef}>
          <ExportChartCardTemplate
            title={activeConfig.title}
            subtitle={activeConfig.subtitle}
            periodLabel={periodLabel}
            workspaceLabel={workspaceLabel}
            data={activeConfig.data}
            accentColor={activeConfig.accentColor}
            accentLight={activeConfig.accentLight}
            barColor={activeConfig.barColor}
            barTopColor={activeConfig.barTopColor}
            isCombined={activeConfig.isCombined}
          />
        </div>
      </div>
    </div>
  );
};
