import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  GraduationCap,
  Loader2,
  X,
} from 'lucide-react';
import {
  computeWestRegionReport,
  exportWestRegionScopedExcel,
} from '../utils/westRegionReport';
import { WorkspaceReportSnapshot } from '../services/dataService';
import { getQuarterOfMonth } from '../utils/dates';
import { useBackButton } from '../hooks/useBackButton';
import { getAvailableYears, MIN_YEAR } from '../utils/year';

interface WestDormExportModalProps {
  open: boolean;
  onClose: () => void;
  defaultYear: number;
  defaultMonth: number;
  snapshots: WorkspaceReportSnapshot[] | null;
  onToast: (message: string, type?: 'success' | 'error') => void;
}

export const WestDormExportModal: React.FC<WestDormExportModalProps> = ({
  open,
  onClose,
  defaultYear,
  defaultMonth,
  snapshots,
  onToast,
}) => {
  const [year, setYear] = useState(defaultYear);
  const [month, setMonth] = useState(defaultMonth);
  const [exporting, setExporting] = useState(false);

  useBackButton(open, () => {
    if (!exporting) onClose();
  });

  useEffect(() => {
    if (open) {
      setYear(defaultYear);
      setMonth(defaultMonth);
    }
  }, [open, defaultYear, defaultMonth]);

  const modalReport = useMemo(() => {
    if (!snapshots) return null;
    return computeWestRegionReport({
      snapshots,
      mode: 'month',
      year,
      month,
      quarter: getQuarterOfMonth(month),
    });
  }, [snapshots, year, month]);

  const counts = useMemo(() => {
    if (!modalReport) return { total: 0, dorm: 0, outside: 0, rooms: [] as Array<{ workspaceId: string; label: string; count: number }> };
    const map = new Map<string, number>();
    modalReport.rooms.forEach((r) => map.set(r.workspaceId, 0));
    let dorm = 0;
    let outside = 0;
    modalReport.combinedStudentDormDetails.forEach((d) => {
      map.set(d.workspaceId, (map.get(d.workspaceId) ?? 0) + 1);
      if (d.inDorm) dorm += 1;
      else outside += 1;
    });
    return {
      total: modalReport.combinedStudentDormDetails.length,
      dorm,
      outside,
      rooms: modalReport.rooms.map((r) => ({
        workspaceId: r.workspaceId,
        label: r.workspaceName,
        count: map.get(r.workspaceId) ?? 0,
      })),
    };
  }, [modalReport]);

  if (!open) return null;

  const availableYears = getAvailableYears();
  const maxYear = availableYears[availableYears.length - 1] ?? MIN_YEAR;
  const canPrevMonth = year > MIN_YEAR || month > 1;
  const canNextMonth = year < maxYear || month < 12;
  const canPrevYear = year > MIN_YEAR;
  const canNextYear = year < maxYear;

  const handlePrevMonth = () => {
    if (!canPrevMonth) return;
    if (month === 1) {
      setYear(year - 1);
      setMonth(12);
    } else {
      setMonth(month - 1);
    }
  };

  const handleNextMonth = () => {
    if (!canNextMonth) return;
    if (month === 12) {
      setYear(year + 1);
      setMonth(1);
    } else {
      setMonth(month + 1);
    }
  };

  const handlePrevYear = () => {
    if (canPrevYear) setYear(year - 1);
  };

  const handleNextYear = () => {
    if (canNextYear) setYear(year + 1);
  };

  const mm = String(month).padStart(2, '0');
  const fileNamePreview = modalReport
    ? `BaoCao_Sinh_Vien_Khu_Vuc_${modalReport.filePeriodSlug}.xlsx`
    : `BaoCao_Sinh_Vien_Khu_Vuc_${year}-${mm}.xlsx`;

  const handleDownload = async () => {
    if (!modalReport || exporting) return;
    setExporting(true);
    try {
      const savedName = await exportWestRegionScopedExcel(modalReport, 'students_plus_dorm');
      onToast(`Đã xuất Excel "${savedName}" (Sinh viên khu vực).`);
      onClose();
    } catch (err) {
      console.error('Export west student excel failed:', err);
      onToast('Không thể xuất file Excel Sinh viên khu vực. Vui lòng thử lại.', 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-3 sm:p-4"
      onClick={() => !exporting && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Xuất Excel Sinh viên khu vực"
        className="w-[95vw] sm:w-full sm:max-w-lg bg-m3-surface-low text-m3-on-surface rounded-3xl shadow-xl max-h-[85dvh] flex flex-col overflow-hidden m3-transition"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-m3-outline-variant/50 flex items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/15 text-amber-800 dark:text-amber-300 flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-m3-on-surface truncate">
                Sinh viên khu vực
              </h3>
              <p className="text-[0.65rem] sm:text-xs text-m3-on-surface-variant truncate">
                3 Phòng Nhóm · Xuất Excel (.xlsx)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            aria-label="Đóng"
            className="min-h-[40px] min-w-[40px] -mr-2 rounded-full flex items-center justify-center text-m3-on-surface-variant hover:bg-m3-surface-high disabled:opacity-50 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 sm:px-6 py-4 overflow-y-auto space-y-4">
          {/* Month / Year selector */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-m3-on-surface-variant mb-1.5">
                <Calendar className="w-3.5 h-3.5 text-m3-on-surface-variant" />
                <span>Tháng xuất dữ liệu</span>
              </label>
              <div className="flex items-center gap-1 rounded-full bg-m3-surface-high p-1 min-h-[42px]">
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  disabled={!canPrevMonth}
                  aria-label="Tháng trước"
                  className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 disabled:opacity-35 disabled:cursor-not-allowed transition-all"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <select
                  value={month}
                  onChange={(e) => setMonth(Number(e.target.value))}
                  className="flex-1 min-w-0 appearance-none cursor-pointer bg-transparent px-1 py-1 text-sm font-semibold text-m3-on-surface text-center [text-align-last:center] focus:outline-none focus:ring-2 focus:ring-m3-primary/40 rounded-full tabular-nums"
                >
                  {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                    <option key={m} value={m}>
                      Tháng {m}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  disabled={!canNextMonth}
                  aria-label="Tháng sau"
                  className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 disabled:opacity-35 disabled:cursor-not-allowed transition-all"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-m3-on-surface-variant mb-1.5">
                <span>Năm</span>
              </label>
              <div className="flex items-center gap-1 rounded-full bg-m3-surface-high p-1 min-h-[42px]">
                <button
                  type="button"
                  onClick={handlePrevYear}
                  disabled={!canPrevYear}
                  aria-label="Năm trước"
                  className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 disabled:opacity-35 disabled:cursor-not-allowed transition-all"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <select
                  value={year}
                  onChange={(e) => setYear(Number(e.target.value))}
                  className="flex-1 min-w-0 appearance-none cursor-pointer bg-transparent px-1 py-1 text-sm font-semibold text-m3-on-surface text-center [text-align-last:center] focus:outline-none focus:ring-2 focus:ring-m3-primary/40 rounded-full tabular-nums"
                >
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleNextYear}
                  disabled={!canNextYear}
                  aria-label="Năm sau"
                  className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 disabled:opacity-35 disabled:cursor-not-allowed transition-all"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Summary */}
          <div className="rounded-2xl bg-m3-surface p-3.5 space-y-2.5">
            <div className="text-xs font-semibold text-m3-on-surface">
              Tổng hợp khu vực (Tháng {month}/{year}):
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="flex flex-col justify-between rounded-2xl bg-m3-surface-low py-2 px-1.5 min-h-[60px]">
                <div className="flex-1 flex items-center justify-center text-[0.625rem] text-m3-on-surface-variant leading-tight">
                  Tổng NSV + SV
                </div>
                <div className="text-sm font-bold text-m3-tertiary tabular-nums mt-1">
                  {modalReport ? counts.total : '—'}
                </div>
              </div>
              <div className="flex flex-col justify-between rounded-2xl bg-m3-surface-low py-2 px-1.5 min-h-[60px]">
                <div className="flex-1 flex items-center justify-center text-[0.625rem] text-m3-on-surface-variant leading-tight">
                  Đang ở NSV
                </div>
                <div className="text-sm font-bold text-m3-primary tabular-nums mt-1">
                  {modalReport ? counts.dorm : '—'}
                </div>
              </div>
              <div className="flex flex-col justify-between rounded-2xl bg-m3-surface-low py-2 px-1.5 min-h-[60px]">
                <div className="flex-1 flex items-center justify-center text-[0.625rem] text-m3-on-surface-variant leading-tight">
                  SV ngoài NSV
                </div>
                <div className="text-sm font-bold text-m3-on-surface tabular-nums mt-1">
                  {modalReport ? counts.outside : '—'}
                </div>
              </div>
            </div>
            {counts.rooms.length > 0 && (
              <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[0.65rem] text-m3-on-surface-variant">
                {counts.rooms.map((r) => (
                  <span key={r.workspaceId} className="whitespace-nowrap">
                    {r.label}: <strong className="text-m3-on-surface tabular-nums">{r.count}</strong>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="text-[0.65rem] text-m3-on-surface-variant break-all">
            Tên file tải về:{' '}
            <span className="font-mono font-medium text-m3-on-surface">
              {fileNamePreview}
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 py-3.5 border-t border-m3-outline-variant/50 bg-m3-surface flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            className="w-full sm:w-auto min-h-[42px] px-5 rounded-full bg-m3-surface-high text-sm font-medium text-m3-on-surface hover:bg-m3-surface-highest disabled:opacity-50 transition-colors"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={() => void handleDownload()}
            disabled={exporting || !modalReport}
            className="w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-2 px-5 rounded-full bg-m3-primary text-sm font-semibold text-m3-on-primary hover:bg-m3-primary-hover disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            {exporting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileSpreadsheet className="w-4 h-4" />
            )}
            <span>{exporting ? 'Đang tạo Excel...' : 'Tải file Excel (.xlsx)'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
