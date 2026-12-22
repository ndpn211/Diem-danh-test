import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Calculator,
  FileDown,
  FileText,
  Loader2,
  Lock,
  Save,
  Share2,
} from 'lucide-react';
import {
  AttendanceWeekDoc,
  createEmptyTargets,
  Member,
  MetricKey,
  METRICS,
  TargetYearDoc,
} from '../types';
import { formatDateVN } from '../utils/dates';
import { exportOrShareElementToPDF } from '../utils/export';
import { computeMonthlyTargetProgress } from '../utils/statistics';

const TARGET_METRICS = METRICS.filter((m) => m.key !== 'newBelievers');

interface TargetsTabProps {
  targets: Record<number, TargetYearDoc>;
  members: Member[];
  attendance: Record<string, AttendanceWeekDoc>;
  selectedYear: number;
  onSelectYear: (y: number) => void;
  onSaveTargets: (doc: TargetYearDoc) => Promise<void>;
  canEdit?: boolean;
  onToast?: (message: string, type?: 'success' | 'info' | 'error') => void;
}

export const TargetsTab: React.FC<TargetsTabProps> = ({
  targets,
  members,
  attendance,
  selectedYear,
  onSelectYear,
  onSaveTargets,
  canEdit = true,
  onToast,
}) => {
  const [draft, setDraft] = useState<TargetYearDoc>(() =>
    targets[selectedYear]
      ? structuredClone(targets[selectedYear])
      : createEmptyTargets(selectedYear)
  );
  const [saving, setSaving] = useState(false);
  const [pdfAction, setPdfAction] = useState<'share' | 'download' | null>(null);
  const pdfSheetRef = useRef<HTMLDivElement>(null);

  const canShareFiles =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  useEffect(() => {
    setDraft(
      targets[selectedYear]
        ? structuredClone(targets[selectedYear])
        : createEmptyTargets(selectedYear)
    );
  }, [selectedYear, targets]);

  const handleFieldChange = (
    metricKey: MetricKey,
    field: 'annual' | 'monthly',
    raw: string
  ) => {
    const val = raw === '' ? 0 : Math.max(0, Number(raw) || 0);
    setDraft((prev) => ({
      ...prev,
      items: {
        ...prev.items,
        [metricKey]: {
          ...prev.items[metricKey],
          [field]: val,
        },
      },
    }));
  };

  const handleAutoDivideMonthly = () => {
    setDraft((prev) => {
      const nextItems = { ...prev.items };
      for (const m of TARGET_METRICS) {
        const annual = nextItems[m.key]?.annual ?? 0;
        if (m.kind === 'growth') {
          nextItems[m.key] = {
            annual,
            monthly: Math.round((annual / 12) * 10) / 10,
          };
        } else {
          // For headcount/weekly attendance targets, keep monthly close to annual if not set
          nextItems[m.key] = {
            annual,
            monthly: annual,
          };
        }
      }
      return { ...prev, items: nextItems };
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveTargets(draft);
    } finally {
      setSaving(false);
    }
  };

  const fmtTargetNum = (n: number) =>
    Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '');

  const fmtSignedDiff = (n: number) => {
    const formatted = fmtTargetNum(Math.abs(n));
    if (n > 0) return `▲ +${formatted}`;
    if (n < 0) return `▼ -${formatted}`;
    return '— 0';
  };

  const getStatusColor = (pct: number | null) => {
    if (pct === null) {
      return { text: 'text-slate-400', bar: 'bg-slate-200', pdfText: '#94A3B8', pdfBg: '#E2E8F0' };
    }
    if (pct >= 100) {
      return { text: 'text-emerald-700', bar: 'bg-emerald-500', pdfText: '#047857', pdfBg: '#10B981' };
    }
    if (pct >= 75) {
      return { text: 'text-amber-700', bar: 'bg-amber-500', pdfText: '#B45309', pdfBg: '#F59E0B' };
    }
    return { text: 'text-red-600', bar: 'bg-red-500', pdfText: '#DC2626', pdfBg: '#EF4444' };
  };

  const progressReport = useMemo(
    () =>
      computeMonthlyTargetProgress({
        year: selectedYear,
        members,
        attendance,
        targetDoc: draft,
      }),
    [selectedYear, members, attendance, draft]
  );

  const visibleProgressRows = useMemo(
    () => progressReport.rows.filter((r) => r.metricKey !== 'newBelievers'),
    [progressReport.rows]
  );

  const sampledMonthsLabel = useMemo(() => {
    if (progressReport.activeMonths.length === 0) {
      return `Chưa có số liệu điểm danh năm ${selectedYear}`;
    }
    const list = progressReport.activeMonths.join(', ');
    return `TB ${progressReport.activeMonths.length} tháng (Tháng ${list}/${selectedYear}) · ${progressReport.weeksCounted} tuần`;
  }, [progressReport, selectedYear]);

  const handleExportPdf = async (mode: 'share' | 'download') => {
    const el = pdfSheetRef.current;
    if (!el) return;
    setPdfAction(mode);
    try {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 100)))
      );
      const fileName = `MucTieu_${selectedYear}_PhongNhomTanPhu.pdf`;
      const title = `Mục tiêu năm ${selectedYear} – Phòng nhóm Tân Phú`;
      const result = await exportOrShareElementToPDF({
        element: el,
        fileName,
        title,
        orientation: 'portrait',
        mode,
      });
      if (result === 'shared') {
        onToast?.('Đã chia sẻ file PDF mục tiêu thành công.', 'success');
      } else if (result === 'downloaded') {
        onToast?.(
          mode === 'share'
            ? 'Trình duyệt không hỗ trợ gửi trực tiếp — đã tải file PDF để bạn gửi ngay.'
            : `Đã tải file PDF mục tiêu năm ${selectedYear}.`,
          'success'
        );
      }
    } catch (err) {
      console.error(err);
      onToast?.('Không thể tạo file PDF trên trình duyệt này.', 'error');
    } finally {
      setPdfAction(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-2">
            <label className="text-xs font-semibold text-slate-600 shrink-0">Năm cài đặt:</label>
            <select
              value={selectedYear}
              onChange={(e) => onSelectYear(Number(e.target.value))}
              className="flex-1 sm:flex-none min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-[#1E3A5F] focus:outline-none tabular-nums"
            >
              {[2025, 2026, 2027, 2028].map((y) => (
                <option key={y} value={y}>
                  Năm {y}
                </option>
              ))}
            </select>
          </div>
          <p className="text-xs text-slate-500">
            Cài đặt riêng Mục tiêu Năm và Mục tiêu Tháng cho {TARGET_METRICS.length} chỉ số.
          </p>
        </div>

        {canEdit && (
          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0 w-full sm:w-auto">
            <button
              type="button"
              onClick={handleAutoDivideMonthly}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 sm:px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Calculator className="w-4 h-4 text-slate-500 shrink-0" />
              <span>Đồng bộ tháng</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 sm:px-5 text-xs sm:text-sm font-medium text-white hover:bg-[#162C49] disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <Save className="w-4 h-4 shrink-0" />
              <span>{saving ? 'Đang lưu...' : 'Lưu mục tiêu'}</span>
            </button>
          </div>
        )}
      </div>

      {!canEdit && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
          <Lock className="w-3.5 h-3.5 shrink-0 text-amber-700" />
          <span>
            <strong>Chỉ xem</strong> — Chỉ Quản trị viên mới được chỉnh sửa mục tiêu.
          </span>
        </div>
      )}

      {/* Quick Share PDF */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:px-4 sm:py-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#1E3A5F] text-white flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-semibold text-slate-900 leading-tight">
                Chia sẻ PDF mục tiêu
              </div>
              <div className="text-[11px] text-slate-500 leading-snug truncate">
                Mục tiêu &amp; thực hiện TB năm {selectedYear} · Phòng nhóm Tân Phú (A4 dọc)
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
            <button
              type="button"
              disabled={pdfAction !== null}
              onClick={() => void handleExportPdf('download')}
              className="min-h-[40px] flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {pdfAction === 'download' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <FileDown className="w-3.5 h-3.5 shrink-0 text-slate-500" />
              )}
              <span>{pdfAction === 'download' ? 'Đang xuất...' : 'Tải PDF'}</span>
            </button>

            <button
              type="button"
              disabled={pdfAction !== null}
              onClick={() => void handleExportPdf(canShareFiles ? 'share' : 'download')}
              className="min-h-[40px] flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 text-xs font-semibold text-white hover:bg-[#162C49] disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {pdfAction === 'share' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Share2 className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{pdfAction === 'share' ? 'Đang tạo...' : 'Chia sẻ PDF'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* 10 Metrics Grid-Bordered Form */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="w-full overflow-x-auto scroll-smooth-x">
          <table className="w-full border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-700">
                <th className="hidden sm:table-cell w-12 px-3 py-3 text-center font-semibold">STT</th>
                <th className="sticky left-0 z-10 bg-slate-50 border-r border-slate-200 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.12)] px-3 sm:px-4 py-2.5 sm:py-3 text-left font-semibold min-w-[148px] sm:min-w-[190px]">
                  Chỉ số ({TARGET_METRICS.length} hạng mục)
                </th>
                <th className="px-2 sm:px-3 py-2.5 sm:py-3 text-center font-semibold bg-[#FDF3E3] text-[#8C5319] min-w-[110px] sm:min-w-[140px]">
                  Mục tiêu Năm {selectedYear}
                </th>
                <th className="px-2 sm:px-3 py-2.5 sm:py-3 text-center font-semibold bg-[#E8F0FE] text-[#1E3A8A] min-w-[110px] sm:min-w-[140px]">
                  Mục tiêu Tháng
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {TARGET_METRICS.map((metric, idx) => {
                const pair = draft.items[metric.key] ?? { annual: 0, monthly: 0 };
                return (
                  <tr key={metric.key} className="hover:bg-slate-50/60">
                    <td className="hidden sm:table-cell px-3 py-2.5 text-center font-mono text-xs tabular-nums text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="sticky left-0 z-10 bg-white border-r border-slate-200 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.08)] px-3 sm:px-4 py-2 sm:py-2.5">
                      <div className="font-medium text-slate-900">
                        <span className="sm:hidden font-mono text-[11px] text-slate-400 mr-1 tabular-nums">
                          {idx + 1}.
                        </span>
                        {metric.label}
                      </div>
                      <div className="text-[10.5px] sm:text-[11px] text-slate-500">
                        {metric.kind === 'growth'
                          ? 'Số lượng tăng thêm trong kỳ'
                          : metric.kind === 'count'
                          ? 'Tổng số người hiện có'
                          : 'Trung bình người dự / tuần'}
                      </div>
                    </td>
                    <td className="px-2 sm:px-3 py-2 sm:py-2.5 text-center bg-[#FDF3E3]/40">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        inputMode="decimal"
                        disabled={!canEdit}
                        value={pair.annual === 0 ? '' : pair.annual}
                        placeholder="0"
                        onChange={(e) => handleFieldChange(metric.key, 'annual', e.target.value)}
                        className="w-22 sm:w-28 min-h-[42px] text-center font-mono tabular-nums rounded-lg border border-[#E2C9A2] bg-white px-2 text-sm font-semibold text-[#8C5319] disabled:opacity-65 disabled:bg-slate-50 disabled:cursor-not-allowed focus:border-[#8C5319] focus:outline-none focus:ring-2 focus:ring-[#8C5319]/15"
                      />
                    </td>
                    <td className="px-2 sm:px-3 py-2 sm:py-2.5 text-center bg-[#E8F0FE]/40">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        inputMode="decimal"
                        disabled={!canEdit}
                        value={pair.monthly === 0 ? '' : pair.monthly}
                        placeholder="0"
                        onChange={(e) => handleFieldChange(metric.key, 'monthly', e.target.value)}
                        className="w-22 sm:w-28 min-h-[42px] text-center font-mono tabular-nums rounded-lg border border-[#B9CCF2] bg-white px-2 text-sm font-semibold text-[#1E3A8A] disabled:opacity-65 disabled:bg-slate-50 disabled:cursor-not-allowed focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <p className="text-xs text-slate-500 px-1">
        Lưu ý: Khi bạn nhập mục tiêu cho năm {selectedYear + 1} rồi lưu lại, cột{' '}
        <strong>M.Tiêu {selectedYear + 1}</strong> sẽ tự động xuất hiện trong bảng báo cáo ở tab Thống kê.
      </p>

      {/* Average Monthly Performance vs Monthly Target */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-3 sm:px-4 py-3 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/70">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
              <BarChart3 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-semibold text-slate-900 leading-tight">
                Thực hiện trung bình tháng so với mục tiêu tháng
              </h2>
              <p className="text-[11px] text-slate-600 leading-snug mt-0.5">
                {sampledMonthsLabel} · Tự động cập nhật khi bạn điều chỉnh số mục tiêu phía trên.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 text-[10.5px] sm:text-[11px] font-medium shrink-0 flex-wrap">
            <span className="inline-flex items-center gap-1 text-emerald-700">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Đạt ≥100%
            </span>
            <span className="inline-flex items-center gap-1 text-amber-700">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              75–99%
            </span>
            <span className="inline-flex items-center gap-1 text-red-600">
              <span className="w-2 h-2 rounded-full bg-red-500" />
              &lt;75%
            </span>
          </div>
        </div>

        <div className="w-full overflow-x-auto scroll-smooth-x">
          <table className="w-full border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-700">
                <th className="sticky left-0 z-10 bg-slate-50 border-r border-slate-200 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.12)] px-3 sm:px-4 py-2.5 text-left font-semibold min-w-[144px] sm:min-w-[190px]">
                  Chỉ số
                </th>
                <th className="px-2.5 sm:px-3 py-2.5 text-center font-semibold bg-slate-100/80 text-slate-800 min-w-[100px] sm:min-w-[126px]">
                  Thực hiện TB tháng
                </th>
                <th className="px-2.5 sm:px-3 py-2.5 text-center font-semibold bg-[#E8F0FE] text-[#1E3A8A] min-w-[96px] sm:min-w-[120px]">
                  Mục tiêu tháng
                </th>
                <th className="px-2.5 sm:px-3 py-2.5 text-center font-semibold bg-slate-100/80 text-slate-800 min-w-[136px] sm:min-w-[180px]">
                  So với MT tháng
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {visibleProgressRows.map((row, idx) => {
                const mColor = getStatusColor(row.monthlyPercent);
                const isGrowth = row.kind === 'growth';
                return (
                  <tr key={row.metricKey} className="hover:bg-slate-50/60">
                    <td className="sticky left-0 z-10 bg-white border-r border-slate-200 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.08)] px-3 sm:px-4 py-2.5">
                      <div className="font-medium text-slate-900">
                        <span className="font-mono text-[11px] text-slate-400 mr-1.5 tabular-nums">
                          {idx + 1}.
                        </span>
                        {row.label}
                      </div>
                      <div className="text-[10.5px] text-slate-500">
                        {isGrowth
                          ? `Tổng năm ${selectedYear}: ${fmtTargetNum(row.actualForAnnual)}`
                          : row.kind === 'count'
                          ? 'Số lượng hiện có'
                          : row.monthsSampled > 0
                          ? `TB ${row.monthsSampled} tháng có dữ liệu`
                          : 'Chưa có dữ liệu điểm danh'}
                      </div>
                    </td>

                    <td className="px-2.5 sm:px-3 py-2.5 text-center bg-slate-50/40 tabular-nums">
                      <div className="text-sm sm:text-[15px] font-bold text-slate-900">
                        {fmtTargetNum(row.actualMonthlyAvg)}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {isGrowth ? '/ tháng' : row.kind === 'count' ? 'người' : 'người/tuần'}
                      </div>
                    </td>

                    <td className="px-2.5 sm:px-3 py-2.5 text-center bg-[#E8F0FE]/25 tabular-nums">
                      <div className="text-sm sm:text-[15px] font-semibold text-[#1E3A8A]">
                        {row.monthlyTarget > 0 ? fmtTargetNum(row.monthlyTarget) : '—'}
                      </div>
                    </td>

                    <td className="px-2.5 sm:px-3 py-2.5 text-center tabular-nums">
                      {row.monthlyPercent === null ? (
                        <span className="text-xs text-slate-400">—</span>
                      ) : (
                        <div className="space-y-1 max-w-[160px] mx-auto">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className={`font-bold ${mColor.text}`}>
                              {row.monthlyPercent}%
                            </span>
                            <span className={`text-[10.5px] font-semibold ${mColor.text}`}>
                              {fmtSignedDiff(row.monthlyDiff ?? 0)}
                            </span>
                          </div>
                          <div className="w-full h-1.5 bg-slate-200/80 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${mColor.bar}`}
                              style={{ width: `${Math.min(100, Math.max(0, row.monthlyPercent))}%` }}
                            />
                          </div>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Off-screen A4 portrait PDF sheet for crisp export & sharing */}
      <div
        aria-hidden="true"
        className="fixed left-[-9999px] top-0 pointer-events-none"
      >
        <div
          ref={pdfSheetRef}
          style={{
            width: '794px',
            padding: '22px 26px',
            backgroundColor: '#FFFFFF',
            color: '#0F172A',
            fontFamily: '"Be Vietnam Pro", system-ui, -apple-system, sans-serif',
            boxSizing: 'border-box',
          }}
        >
          {/* Header */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '5px',
              paddingBottom: '10px',
              marginBottom: '12px',
              borderBottom: '1.5px solid #64748B',
            }}
          >
            <div
              style={{
                fontSize: '17px',
                fontWeight: 700,
                color: '#1E3A5F',
                lineHeight: 1.35,
                letterSpacing: '0.01em',
                whiteSpace: 'nowrap',
              }}
            >
              BẢNG MỤC TIÊU &amp; THỰC HIỆN NĂM {selectedYear} – PHÒNG NHÓM TÂN PHÚ
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '12px',
                fontSize: '10.5px',
                color: '#475569',
                lineHeight: 1.5,
              }}
            >
              <span style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
                {sampledMonthsLabel}
              </span>
              <span style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
                Ngày xuất: {formatDateVN(new Date())}
              </span>
            </div>
          </div>

          {/* Section 1: Targets Table */}
          <div
            style={{
              fontSize: '11.5px',
              fontWeight: 700,
              color: '#1E3A5F',
              marginBottom: '6px',
              lineHeight: 1.4,
            }}
          >
            1. Cài đặt Mục tiêu Năm &amp; Tháng ({TARGET_METRICS.length} hạng mục)
          </div>
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              fontSize: '11px',
              lineHeight: 1.4,
              marginBottom: '14px',
            }}
          >
            <thead>
              <tr style={{ backgroundColor: '#F1F5F9', color: '#1E293B' }}>
                <th
                  style={{
                    width: '40px',
                    padding: '6px 6px',
                    textAlign: 'center',
                    fontWeight: 700,
                    border: '1px solid #CBD5E1',
                  }}
                >
                  STT
                </th>
                <th
                  style={{
                    padding: '6px 10px',
                    textAlign: 'left',
                    fontWeight: 700,
                    border: '1px solid #CBD5E1',
                  }}
                >
                  Chỉ số ({TARGET_METRICS.length} hạng mục)
                </th>
                <th
                  style={{
                    width: '165px',
                    padding: '6px 8px',
                    textAlign: 'left',
                    fontWeight: 700,
                    border: '1px solid #CBD5E1',
                  }}
                >
                  Cách tính
                </th>
                <th
                  style={{
                    width: '108px',
                    padding: '6px 8px',
                    textAlign: 'center',
                    fontWeight: 700,
                    backgroundColor: '#FDF3E3',
                    color: '#8C5319',
                    border: '1px solid #CBD5E1',
                  }}
                >
                  Mục tiêu Năm
                </th>
                <th
                  style={{
                    width: '108px',
                    padding: '6px 8px',
                    textAlign: 'center',
                    fontWeight: 700,
                    backgroundColor: '#E8F0FE',
                    color: '#1E3A8A',
                    border: '1px solid #CBD5E1',
                  }}
                >
                  Mục tiêu Tháng
                </th>
              </tr>
            </thead>
            <tbody>
              {TARGET_METRICS.map((metric, idx) => {
                const pair = draft.items[metric.key] ?? { annual: 0, monthly: 0 };
                const kindLabel =
                  metric.kind === 'growth'
                    ? 'Tăng thêm trong kỳ'
                    : metric.kind === 'count'
                    ? 'Tổng người hiện có'
                    : 'TB người dự / tuần';
                return (
                  <tr
                    key={metric.key}
                    style={{
                      backgroundColor: idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF',
                    }}
                  >
                    <td
                      style={{
                        padding: '5px 6px',
                        textAlign: 'center',
                        color: '#64748B',
                        fontWeight: 500,
                        border: '1px solid #CBD5E1',
                      }}
                    >
                      {idx + 1}
                    </td>
                    <td
                      style={{
                        padding: '5px 10px',
                        fontWeight: 600,
                        color: '#0F172A',
                        border: '1px solid #CBD5E1',
                      }}
                    >
                      {metric.label}
                    </td>
                    <td
                      style={{
                        padding: '5px 8px',
                        fontSize: '10px',
                        color: '#475569',
                        border: '1px solid #CBD5E1',
                      }}
                    >
                      {kindLabel}
                    </td>
                    <td
                      style={{
                        padding: '5px 8px',
                        textAlign: 'center',
                        fontWeight: 700,
                        fontSize: '11.5px',
                        color: '#8C5319',
                        backgroundColor: '#FDF3E366',
                        border: '1px solid #CBD5E1',
                      }}
                    >
                      {fmtTargetNum(pair.annual)}
                    </td>
                    <td
                      style={{
                        padding: '5px 8px',
                        textAlign: 'center',
                        fontWeight: 700,
                        fontSize: '11.5px',
                        color: '#1E3A8A',
                        backgroundColor: '#E8F0FE66',
                        border: '1px solid #CBD5E1',
                      }}
                    >
                      {fmtTargetNum(pair.monthly)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* Section 2: Progress Comparison Table */}
          <div
            style={{
              fontSize: '11.5px',
              fontWeight: 700,
              color: '#1E3A5F',
              marginBottom: '6px',
              lineHeight: 1.4,
            }}
          >
            2. Thực hiện trung bình tháng so với mục tiêu tháng
          </div>
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              fontSize: '10.5px',
              lineHeight: 1.38,
            }}
          >
            <thead>
              <tr style={{ backgroundColor: '#F1F5F9', color: '#1E293B' }}>
                <th
                  style={{
                    width: '40px',
                    padding: '6px 6px',
                    textAlign: 'center',
                    fontWeight: 700,
                    border: '1px solid #CBD5E1',
                  }}
                >
                  STT
                </th>
                <th
                  style={{
                    padding: '6px 10px',
                    textAlign: 'left',
                    fontWeight: 700,
                    border: '1px solid #CBD5E1',
                  }}
                >
                  Chỉ số
                </th>
                <th
                  style={{
                    width: '122px',
                    padding: '6px 8px',
                    textAlign: 'center',
                    fontWeight: 700,
                    backgroundColor: '#E2E8F0',
                    color: '#0F172A',
                    border: '1px solid #CBD5E1',
                  }}
                >
                  Thực hiện TB tháng
                </th>
                <th
                  style={{
                    width: '116px',
                    padding: '6px 8px',
                    textAlign: 'center',
                    fontWeight: 700,
                    backgroundColor: '#E8F0FE',
                    color: '#1E3A8A',
                    border: '1px solid #CBD5E1',
                  }}
                >
                  Mục tiêu tháng
                </th>
                <th
                  style={{
                    width: '165px',
                    padding: '6px 8px',
                    textAlign: 'center',
                    fontWeight: 700,
                    backgroundColor: '#E2E8F0',
                    color: '#0F172A',
                    border: '1px solid #CBD5E1',
                  }}
                >
                  So với MT tháng
                </th>
              </tr>
            </thead>
            <tbody>
              {visibleProgressRows.map((row, idx) => {
                const mColor = getStatusColor(row.monthlyPercent);
                const isGrowth = row.kind === 'growth';
                return (
                  <tr
                    key={row.metricKey}
                    style={{
                      backgroundColor: idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF',
                    }}
                  >
                    <td
                      style={{
                        padding: '5px 6px',
                        textAlign: 'center',
                        color: '#64748B',
                        border: '1px solid #CBD5E1',
                      }}
                    >
                      {idx + 1}
                    </td>
                    <td
                      style={{
                        padding: '5px 10px',
                        fontWeight: 600,
                        color: '#0F172A',
                        border: '1px solid #CBD5E1',
                      }}
                    >
                      {row.label}
                      {isGrowth && (
                        <span style={{ fontWeight: 400, color: '#64748B', fontSize: '9.5px' }}>
                          {' '}(Tổng: {fmtTargetNum(row.actualForAnnual)})
                        </span>
                      )}
                    </td>
                    <td
                      style={{
                        padding: '5px 8px',
                        textAlign: 'center',
                        fontWeight: 700,
                        color: '#0F172A',
                        backgroundColor: '#F8FAFC',
                        border: '1px solid #CBD5E1',
                      }}
                    >
                      {fmtTargetNum(row.actualMonthlyAvg)}
                    </td>
                    <td
                      style={{
                        padding: '5px 8px',
                        textAlign: 'center',
                        fontWeight: 700,
                        color: '#1E3A8A',
                        backgroundColor: '#E8F0FE33',
                        border: '1px solid #CBD5E1',
                      }}
                    >
                      {row.monthlyTarget > 0 ? fmtTargetNum(row.monthlyTarget) : '—'}
                    </td>
                    <td
                      style={{
                        padding: '5px 8px',
                        textAlign: 'center',
                        border: '1px solid #CBD5E1',
                        color: mColor.pdfText,
                        fontWeight: 600,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {row.monthlyPercent === null
                        ? '—'
                        : `${row.monthlyPercent}% (${fmtSignedDiff(row.monthlyDiff ?? 0)})`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* Footer Note */}
          <div
            style={{
              marginTop: '12px',
              paddingTop: '8px',
              borderTop: '1px solid #CBD5E1',
              fontSize: '9.5px',
              color: '#64748B',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              lineHeight: 1.5,
            }}
          >
            <span>Nguồn: Hệ thống Điểm Danh Tân Phú · Phòng nhóm Tân Phú</span>
            <span>Trang 1/1</span>
          </div>
        </div>
      </div>
    </div>
  );
};
