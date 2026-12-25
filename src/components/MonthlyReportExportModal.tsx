import React, { useEffect, useMemo, useState } from 'react';
import { FileSpreadsheet, Loader2, X, Calendar, Users, ChevronLeft, ChevronRight } from 'lucide-react';
import { AttendanceWeekDoc, Member } from '../types';
import {
  computeMonthlyReportSummary,
  exportMonthlyReportExcel,
} from '../utils/monthlyReportExcel';
import { useBackButton } from '../hooks/useBackButton';
import { getAvailableYears, MIN_YEAR } from '../utils/year';

interface MonthlyReportExportModalProps {
  open: boolean;
  onClose: () => void;
  defaultYear: number;
  defaultMonth: number;
  members: Member[];
  attendance: Record<string, AttendanceWeekDoc>;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
  workspaceShortName?: string;
}

export const MonthlyReportExportModal: React.FC<MonthlyReportExportModalProps> = ({
  open,
  onClose,
  defaultYear,
  defaultMonth,
  members,
  attendance,
  onToast,
  workspaceShortName = 'Tân Phú',
}) => {
  const [year, setYear] = useState(defaultYear);
  const [month, setMonth] = useState(defaultMonth);
  const [previousTotal, setPreviousTotal] = useState(0);
  const [addedCount, setAddedCount] = useState(0);
  const [removedCount, setRemovedCount] = useState(0);
  const [addedNote, setAddedNote] = useState('');
  const [removedNote, setRemovedNote] = useState('');
  const [regularOverride, setRegularOverride] = useState(0);
  const [baptismOverride, setBaptismOverride] = useState(0);
  const [exporting, setExporting] = useState(false);

  useBackButton(open, () => {
    if (!exporting) onClose();
  });

  // Sync month/year when modal opens
  useEffect(() => {
    if (open) {
      setYear(defaultYear);
      setMonth(defaultMonth);
    }
  }, [open, defaultYear, defaultMonth]);

  const summary = useMemo(
    () => computeMonthlyReportSummary({ year, month, members, attendance }),
    [year, month, members, attendance]
  );

  // Auto-populate suggested numbers when month/year or modal open changes
  useEffect(() => {
    if (!open) return;
    const bapCount = summary.baptizedMembers.length;
    setAddedCount(bapCount);
    setRemovedCount(0);
    setPreviousTotal(Math.max(0, summary.currentActiveMembers - bapCount));
    setRegularOverride(summary.regularAttendeesCount);
    setBaptismOverride(bapCount);
    setAddedNote('');
    setRemovedNote('');
  }, [open, year, month, summary.currentActiveMembers, summary.baptizedMembers.length, summary.regularAttendeesCount]);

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
    if (!canPrevYear) return;
    setYear(year - 1);
  };

  const handleNextYear = () => {
    if (!canNextYear) return;
    setYear(year + 1);
  };

  const currentTotalCalc = previousTotal + addedCount - removedCount;
  const prophesyingZeroWeeks = summary.weeklyCounts.prophesying.filter((v) => v === 0).length;
  const safeRoomSlug = workspaceShortName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'Tan_Phu';
  const fileNamePreview = `Phieu_Thong_Ke_${safeRoomSlug}_Thang_${month}_${year}.xlsx`;

  const handleDownload = async () => {
    setExporting(true);
    try {
      const savedName = await exportMonthlyReportExcel({
        year,
        month,
        roomName: workspaceShortName,
        previousTotal,
        addedCount,
        removedCount,
        addedNote: addedNote.trim(),
        removedNote: removedNote.trim(),
        regularAttendeesOverride: regularOverride,
        baptismCountOverride: baptismOverride,
        members,
        attendance,
      });
      onToast(`Đã xuất file "${savedName}" thành công.`);
      onClose();
    } catch (err) {
      console.error('Export monthly excel failed:', err);
      onToast('Không thể xuất file Excel phiếu thống kê. Vui lòng thử lại.', 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-[95vw] sm:w-full sm:max-w-lg bg-m3-surface-low text-m3-on-surface rounded-3xl shadow-xl max-h-[85dvh] flex flex-col overflow-hidden m3-transition"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-m3-outline-variant/50 flex items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-m3-primary-container flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5 text-m3-on-primary-container" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-m3-on-surface truncate">
                Xuất Phiếu Thống Kê Số Liệu
              </h3>
              <p className="text-[0.65rem] sm:text-xs text-m3-on-surface-variant truncate">
                PN <span className="font-semibold text-m3-error">{workspaceShortName}</span> · Mẫu Excel (.xlsx)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="min-h-[40px] min-w-[40px] -mr-2 rounded-full flex items-center justify-center text-m3-on-surface-variant hover:bg-m3-surface-high transition-colors shrink-0"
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
                <span>Tháng báo cáo</span>
              </label>
              <div className="flex items-center gap-1 rounded-full bg-m3-surface-high p-1 min-h-[42px]">
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  disabled={!canPrevMonth}
                  aria-label="Tháng trước"
                  title="Tháng trước"
                  className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 disabled:opacity-35 disabled:hover:bg-transparent disabled:cursor-not-allowed transition-all"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <select
                  value={month}
                  onChange={(e) => setMonth(Number(e.target.value))}
                  className="flex-1 min-w-0 appearance-none cursor-pointer bg-transparent px-1 py-1 text-sm font-semibold text-m3-on-surface text-center [text-align-last:center] focus:outline-none focus:ring-2 focus:ring-m3-primary/40 rounded-full tabular-nums"
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                    <option key={m} value={m} className="bg-m3-surface-low text-m3-on-surface">
                      Tháng {m}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  disabled={!canNextMonth}
                  aria-label="Tháng sau"
                  title="Tháng sau"
                  className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 disabled:opacity-35 disabled:hover:bg-transparent disabled:cursor-not-allowed transition-all"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-m3-on-surface-variant mb-1.5">
                Năm
              </label>
              <div className="flex items-center gap-1 rounded-full bg-m3-surface-high p-1 min-h-[42px]">
                <button
                  type="button"
                  onClick={handlePrevYear}
                  disabled={!canPrevYear}
                  aria-label="Năm trước"
                  title="Năm trước"
                  className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 disabled:opacity-35 disabled:hover:bg-transparent disabled:cursor-not-allowed transition-all"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <select
                  value={year}
                  onChange={(e) => setYear(Number(e.target.value))}
                  className="flex-1 min-w-0 appearance-none cursor-pointer bg-transparent px-1 py-1 text-sm font-semibold text-m3-on-surface text-center [text-align-last:center] focus:outline-none focus:ring-2 focus:ring-m3-primary/40 rounded-full tabular-nums"
                >
                  {availableYears.map((y) => (
                    <option key={y} value={y} className="bg-m3-surface-low text-m3-on-surface">
                      {y}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleNextYear}
                  disabled={!canNextYear}
                  aria-label="Năm sau"
                  title="Năm sau"
                  className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 disabled:opacity-35 disabled:hover:bg-transparent disabled:cursor-not-allowed transition-all"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Live Month Snapshot */}
          <div className="rounded-2xl bg-m3-surface p-3.5 space-y-2 text-xs text-m3-on-surface">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 font-semibold text-m3-on-surface">
                <Users className="w-3.5 h-3.5 text-m3-primary" />
                Số liệu tự động Tháng {month}/{year}:
              </span>
              <span className="text-m3-on-surface-variant tabular-nums">
                {summary.weeks.length} tuần ({summary.recordedWeeksCount} tuần có điểm danh)
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-0.5 text-center">
              <div className="rounded-2xl bg-m3-surface-low py-2 px-2">
                <div className="text-[0.65rem] text-m3-on-surface-variant">Bàn-Chúa TB</div>
                <div className="text-sm font-bold text-m3-primary tabular-nums">
                  {summary.averages.lordsTable}
                </div>
              </div>
              <div className="rounded-2xl bg-m3-surface-low py-2 px-2">
                <div className="text-[0.65rem] text-m3-on-surface-variant">Nhóm TX</div>
                <div className="text-sm font-bold text-m3-on-surface tabular-nums">
                  {summary.regularAttendeesCount}
                </div>
              </div>
              <div className="rounded-2xl bg-m3-surface-low py-2 px-2">
                <div className="text-[0.65rem] text-m3-on-surface-variant">Báp-têm</div>
                <div className="text-sm font-bold text-m3-tertiary tabular-nums">
                  {summary.baptizedMembers.length}
                </div>
              </div>
            </div>
            {prophesyingZeroWeeks > 0 && (
              <p className="text-[0.65rem] text-m3-on-tertiary-container bg-m3-tertiary-container rounded-xl px-3 py-1.5 mt-1">
                Có {prophesyingZeroWeeks} tuần "Nói tiên tri" = 0 sẽ tự động tô nền vàng và bỏ qua khi tính trung bình.
              </p>
            )}
          </div>

          {/* Membership Adjustments */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="text-xs font-bold uppercase tracking-wide text-m3-on-surface-variant">
                1. Điều chỉnh Tổng danh sách
              </div>
              <span className="text-[0.65rem] italic text-m3-on-surface-variant/80">
                Tự động lấy từ dữ liệu
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[0.65rem] sm:text-xs font-medium text-m3-on-surface-variant mb-1">
                  Tháng trước
                </label>
                <input
                  type="number"
                  min={0}
                  value={previousTotal}
                  readOnly
                  disabled
                  title="Tự động lấy từ dữ liệu"
                  className="w-full min-h-[42px] rounded-full bg-m3-surface-high/70 border border-m3-outline-variant/40 px-2 text-sm font-semibold text-m3-on-surface/80 text-center tabular-nums opacity-80 cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-[0.65rem] sm:text-xs font-medium text-m3-on-surface-variant mb-1">
                  Số thêm vào
                </label>
                <input
                  type="number"
                  min={0}
                  value={addedCount}
                  readOnly
                  disabled
                  title="Tự động lấy từ dữ liệu"
                  className="w-full min-h-[42px] rounded-full bg-m3-primary-container/70 border border-m3-outline-variant/40 px-2 text-sm font-semibold text-m3-on-primary-container/80 text-center tabular-nums opacity-80 cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-[0.65rem] sm:text-xs font-medium text-m3-on-surface-variant mb-1">
                  Số giảm đi
                </label>
                <input
                  type="number"
                  min={0}
                  value={removedCount}
                  readOnly
                  disabled
                  title="Tự động lấy từ dữ liệu"
                  className="w-full min-h-[42px] rounded-full bg-m3-error-container/70 border border-m3-outline-variant/40 px-2 text-sm font-semibold text-m3-on-error-container/80 text-center tabular-nums opacity-80 cursor-not-allowed"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-m3-error-container/70 text-xs">
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-m3-on-error-container leading-snug">
                  Tổng DANH SÁCH tháng hiện tại
                </div>
                <div className="text-[0.65rem] text-m3-on-error-container/80 mt-0.5">
                  (= Trước + Thêm − Giảm)
                </div>
              </div>
              <span className="shrink-0 whitespace-nowrap text-lg font-bold text-m3-on-error-container tabular-nums">
                {currentTotalCalc}
              </span>
            </div>

            <div className="space-y-2.5">
              <div>
                <label className="block text-xs font-medium text-m3-on-surface-variant mb-1">
                  Ghi chú thêm vào (nếu có)
                </label>
                <input
                  type="text"
                  value={addedNote}
                  onChange={(e) => setAddedNote(e.target.value)}
                  placeholder="Ví dụ: Báp-têm mới, chuyển từ phòng nhóm khác..."
                  className="w-full min-h-[42px] rounded-full bg-m3-surface-high px-4 text-sm text-m3-on-surface placeholder:text-m3-on-surface-variant/70 focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-m3-on-surface-variant mb-1">
                  Ghi chú giảm đi / chuyển nhóm (nếu có)
                </label>
                <input
                  type="text"
                  value={removedNote}
                  onChange={(e) => setRemovedNote(e.target.value)}
                  placeholder="Ví dụ: Nguyễn Văn A (chuyển công tác)..."
                  className="w-full min-h-[42px] rounded-full bg-m3-surface-high px-4 text-sm text-m3-on-surface placeholder:text-m3-on-surface-variant/70 focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                />
              </div>
            </div>
          </div>

          {/* Yellow highlight totals */}
          <div className="space-y-2 pt-3 border-t border-m3-outline-variant/50">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="text-xs font-bold uppercase tracking-wide text-m3-on-surface-variant">
                2. Ô màu vàng (Hàng 9 & Hàng 10)
              </div>
              <span className="text-[0.65rem] italic text-m3-on-surface-variant/80">
                Tự động lấy từ dữ liệu
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-m3-on-surface-variant mb-1">
                  Nhóm thường xuyên
                </label>
                <input
                  type="number"
                  min={0}
                  value={regularOverride}
                  readOnly
                  disabled
                  title="Tự động lấy từ dữ liệu"
                  className="w-full min-h-[42px] rounded-full bg-m3-tertiary-container/70 border border-m3-outline-variant/40 px-3 text-sm font-bold text-m3-on-tertiary-container/80 text-center tabular-nums opacity-80 cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-m3-on-surface-variant mb-1">
                  Số báp-têm tháng {month}
                </label>
                <input
                  type="number"
                  min={0}
                  value={baptismOverride}
                  readOnly
                  disabled
                  title="Tự động lấy từ dữ liệu"
                  className="w-full min-h-[42px] rounded-full bg-m3-tertiary-container/70 border border-m3-outline-variant/40 px-3 text-sm font-bold text-m3-on-tertiary-container/80 text-center tabular-nums opacity-80 cursor-not-allowed"
                />
              </div>
            </div>
          </div>

          <div className="text-[0.65rem] text-m3-on-surface-variant break-all">
            Tên file tải về: <span className="font-mono font-medium text-m3-on-surface">{fileNamePreview}</span>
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
            disabled={exporting}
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
