import React, { useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  FileDown,
  GraduationCap,
  Home,
  ImageDown,
  Loader2,
  X,
} from 'lucide-react';
import { toPng } from 'html-to-image';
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
  getWeekInfoFromKey,
  getWeeksInMonth,
  getWeeksInYear,
  WeekInfo,
} from '../utils/dates';
import { exportSectionsToPDF, getEmbeddedFontCSS } from '../utils/export';
import { AnalyticsMode } from '../utils/statsAnalytics';
import {
  isCombinedStudentOrDormMember,
  isOutsideStudentMember,
} from '../utils/westRegionReport';
import { useBackButton } from '../hooks/useBackButton';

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
  mode: AnalyticsMode,
  selectedWeekKey: string,
  selectedYear: number,
  selectedMonth: number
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

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

async function exportNodeAsPng(
  el: HTMLElement,
  fileName: string,
  shareTitle: string
): Promise<'shared' | 'downloaded'> {
  const fontEmbedCSS = await getEmbeddedFontCSS();
  if (typeof document !== 'undefined' && document.fonts) {
    await Promise.allSettled([
      document.fonts.load('400 12px "Be Vietnam Pro"'),
      document.fonts.load('500 12px "Be Vietnam Pro"'),
      document.fonts.load('600 12px "Be Vietnam Pro"'),
      document.fonts.load('700 12px "Be Vietnam Pro"'),
    ]);
    await document.fonts.ready;
  }

  const dataUrl = await toPng(el, {
    pixelRatio: 2,
    backgroundColor: '#FFFFFF',
    cacheBust: true,
    skipAutoScale: true,
    ...(fontEmbedCSS ? { fontEmbedCSS } : {}),
  });

  const blob = await dataUrlToBlob(dataUrl);
  const file = new File([blob], fileName, { type: 'image/png' });

  // Prefer native Web Share API on iOS/mobile so user can Save to Photos or share to Zalo directly
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        title: shareTitle,
        files: [file],
      });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'shared';
      }
      // Fall through to download
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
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
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const nsvChartRef = useRef<HTMLDivElement | null>(null);
  const combinedChartRef = useRef<HTMLDivElement | null>(null);

  useBackButton(open, () => {
    if (!busyKey) onClose();
  });

  const { weeks, periodLabel, fileSlug } = useMemo(
    () => getTargetWeeks(mode, selectedWeekKey, selectedYear, selectedMonth),
    [mode, selectedWeekKey, selectedYear, selectedMonth]
  );

  const nsvData = useMemo(() => {
    const ids = new Set(
      members
        .filter((m) => m.isActive !== false && m.membershipStatus !== 'left' && isInStudentDorm(m))
        .map((m) => m.id)
    );
    return computeChartStats(ids, weeks, attendance);
  }, [members, weeks, attendance]);

  const combinedData = useMemo(() => {
    const combinedMembers = members.filter(isCombinedStudentOrDormMember);
    const outsideCount = members.filter(isOutsideStudentMember).length;
    const dormCount = members.filter(
      (m) => m.isActive !== false && m.membershipStatus !== 'left' && isInStudentDorm(m)
    ).length;
    const ids = new Set(combinedMembers.map((m) => m.id));
    return computeChartStats(ids, weeks, attendance, outsideCount, dormCount);
  }, [members, weeks, attendance]);

  if (!open) return null;

  const handleExport = async (
    group: 'nsv' | 'combined',
    format: 'png' | 'pdf'
  ) => {
    if (busyKey) return;
    const key = `${group}_${format}`;
    setBusyKey(key);
    try {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 120)))
      );
      const targetEl = group === 'nsv' ? nsvChartRef.current : combinedChartRef.current;
      if (!targetEl) throw new Error('Không tìm thấy vùng biểu đồ');

      const isNsv = group === 'nsv';
      const baseName = isNsv
        ? `BieuDo_NSV_${workspaceSlug}_${fileSlug}`
        : `BieuDo_SV_Ngoai_NSV_${workspaceSlug}_${fileSlug}`;
      const label = isNsv ? 'Nhóm NSV' : 'SV ở ngoài + NSV';

      if (format === 'png') {
        const res = await exportNodeAsPng(
          targetEl,
          `${baseName}.png`,
          `Biểu đồ chuyên cần - ${label} (${periodLabel})`
        );
        onToast(
          res === 'shared'
            ? `Đã mở chia sẻ ảnh PNG biểu đồ ${label}.`
            : `Đã tải ảnh PNG "${baseName}.png".`,
          'success'
        );
      } else {
        await exportSectionsToPDF([targetEl], `${baseName}.pdf`);
        onToast(`Đã xuất PDF "${baseName}.pdf" (${label}).`, 'success');
      }
    } catch (err) {
      console.error('Group chart export error:', err);
      onToast('Không thể trích xuất biểu đồ. Vui lòng thử lại.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-3 sm:p-4"
      onClick={() => !busyKey && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Trích xuất biểu đồ NSV & SV ở ngoài + NSV"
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
                Trích xuất biểu đồ
              </h2>
              <p className="text-[0.6875rem] text-m3-on-surface-variant truncate">
                Theo bộ lọc: <strong className="text-m3-on-surface">{periodLabel}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={Boolean(busyKey)}
            onClick={onClose}
            aria-label="Đóng"
            className="min-h-[38px] min-w-[38px] -mr-1.5 flex items-center justify-center rounded-full text-m3-on-surface-variant hover:bg-m3-surface-high disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 2 Chart Export Cards */}
        <div className="p-4 sm:p-5 space-y-3 overflow-y-auto">
          {/* Card 1: NSV */}
          <div className="rounded-2xl bg-m3-surface border border-m3-outline-variant/45 p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <span className="w-9 h-9 rounded-2xl bg-sky-500/15 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
                <Home className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-m3-on-surface">
                  Chart nhóm NSV (Nhà Sinh Viên)
                </div>
                <p className="text-[0.6875rem] text-m3-on-surface-variant mt-0.5 leading-snug">
                  Sĩ số: <strong className="text-m3-on-surface">{nsvData.totalMembers} người</strong> đang tick <em>Đang ở Nhà Sinh Viên</em> (đã loại trừ người rời đi).
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={() => void handleExport('nsv', 'png')}
                className="min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container hover:brightness-95 px-3 text-xs font-semibold text-m3-on-primary-container disabled:opacity-50 m3-transition"
              >
                {busyKey === 'nsv_png' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <ImageDown className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{busyKey === 'nsv_png' ? 'Đang tạo...' : 'Tải ảnh PNG'}</span>
              </button>
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={() => void handleExport('nsv', 'pdf')}
                className="min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container hover:brightness-95 px-3 text-xs font-semibold text-m3-on-primary-container disabled:opacity-50 m3-transition"
              >
                {busyKey === 'nsv_pdf' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <FileDown className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{busyKey === 'nsv_pdf' ? 'Đang tạo...' : 'Xuất PDF'}</span>
              </button>
            </div>
          </div>

          {/* Card 2: SV ở ngoài + NSV */}
          <div className="rounded-2xl bg-m3-surface border border-m3-outline-variant/45 p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <span className="w-9 h-9 rounded-2xl bg-amber-500/15 text-amber-800 dark:text-amber-300 flex items-center justify-center shrink-0">
                <GraduationCap className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-m3-on-surface">
                  Chart nhóm Sinh viên ngoài + NSV
                </div>
                <p className="text-[0.6875rem] text-m3-on-surface-variant mt-0.5 leading-snug">
                  Sĩ số: <strong className="text-m3-on-surface">{combinedData.totalMembers} người</strong> (SV ngoài: {combinedData.outsideCount ?? 0} · NSV: {combinedData.dormCount ?? 0}, không đếm trùng).
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={() => void handleExport('combined', 'png')}
                className="min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container hover:brightness-95 px-3 text-xs font-semibold text-m3-on-primary-container disabled:opacity-50 m3-transition"
              >
                {busyKey === 'combined_png' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <ImageDown className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{busyKey === 'combined_png' ? 'Đang tạo...' : 'Tải ảnh PNG'}</span>
              </button>
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={() => void handleExport('combined', 'pdf')}
                className="min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container hover:brightness-95 px-3 text-xs font-semibold text-m3-on-primary-container disabled:opacity-50 m3-transition"
              >
                {busyKey === 'combined_pdf' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <FileDown className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{busyKey === 'combined_pdf' ? 'Đang tạo...' : 'Xuất PDF'}</span>
              </button>
            </div>
          </div>

          <p className="text-[0.65rem] text-m3-on-surface-variant text-center leading-relaxed px-1">
            Ảnh PNG nền trắng độ nét cao (2x) tối ưu gửi Zalo. Trên iPhone/iPad sẽ mở bảng Chia sẻ để lưu hoặc gửi ngay.
          </p>
        </div>
      </div>

      {/* Off-screen High-Contrast White Templates for Crisp PNG & PDF Capture */}
      <div
        style={{
          position: 'fixed',
          left: '-14000px',
          top: 0,
          pointerEvents: 'none',
          zIndex: -1,
        }}
      >
        <div ref={nsvChartRef}>
          <ExportChartCardTemplate
            title="Biểu đồ chuyên cần - Nhóm NSV"
            subtitle="Chỉ tính thành viên đang ở Nhà Sinh Viên (cả sinh viên & người đi làm)"
            periodLabel={periodLabel}
            workspaceLabel={workspaceLabel}
            data={nsvData}
            accentColor="#1E3A5F"
            accentLight="#DBEAFE"
            barColor="#2563EB"
            barTopColor="#60A5FA"
          />
        </div>

        <div ref={combinedChartRef} style={{ marginTop: '24px' }}>
          <ExportChartCardTemplate
            title="Biểu đồ chuyên cần - SV ở ngoài + NSV"
            subtitle="Gộp sinh viên các độ tuổi ở ngoài + thành viên đang ở Nhà Sinh Viên (không đếm trùng)"
            periodLabel={periodLabel}
            workspaceLabel={workspaceLabel}
            data={combinedData}
            accentColor="#7A4E1D"
            accentLight="#FEF3C7"
            barColor="#B45309"
            barTopColor="#F59E0B"
            isCombined
          />
        </div>
      </div>
    </div>
  );
};
