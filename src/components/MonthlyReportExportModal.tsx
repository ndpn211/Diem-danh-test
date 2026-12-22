import React, { useEffect, useMemo, useState } from 'react';
import { FileSpreadsheet, Loader2, X, Calendar, Users } from 'lucide-react';
import { AttendanceWeekDoc, Member } from '../types';
import {
  computeMonthlyReportSummary,
  exportMonthlyReportExcel,
} from '../utils/monthlyReportExcel';

interface MonthlyReportExportModalProps {
  open: boolean;
  onClose: () => void;
  defaultYear: number;
  defaultMonth: number;
  members: Member[];
  attendance: Record<string, AttendanceWeekDoc>;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const MonthlyReportExportModal: React.FC<MonthlyReportExportModalProps> = ({
  open,
  onClose,
  defaultYear,
  defaultMonth,
  members,
  attendance,
  onToast,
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

  const currentTotalCalc = previousTotal + addedCount - removedCount;
  const prophesyingZeroWeeks = summary.weeklyCounts.prophesying.filter((v) => v === 0).length;
  const fileNamePreview = `Phieu_Thong_Ke_Tan_Phu_Thang_${month}_${year}.xlsx`;

  const parseNonNegativeInt = (val: string) => {
    const num = Math.floor(Number(val));
    return Number.isFinite(num) && num >= 0 ? num : 0;
  };

  const handleDownload = async () => {
    setExporting(true);
    try {
      const savedName = await exportMonthlyReportExcel({
        year,
        month,
        roomName: 'Tân Phú',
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-[1px] p-2.5 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-[95vw] sm:w-full sm:max-w-lg bg-white rounded-2xl shadow-xl border border-slate-200 max-h-[85dvh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 flex items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5 text-emerald-700" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                Xuất Phiếu Thống Kê Số Liệu
              </h3>
              <p className="text-[11.5px] sm:text-xs text-slate-500 truncate">
                Phòng nhóm <span className="font-semibold text-red-600">Tân Phú</span> · Mẫu Excel (.xlsx)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="min-h-[40px] min-w-[40px] -mr-1.5 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 overflow-y-auto space-y-4">
          {/* Month / Year selector */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                <span>Tháng báo cáo</span>
              </label>
              <select
                value={month}
                onChange={(e) => setMonth(Number(e.target.value))}
                className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-[#1E3A5F] focus:outline-none tabular-nums"
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={m}>
                    Tháng {m}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Năm
              </label>
              <select
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-[#1E3A5F] focus:outline-none tabular-nums"
              >
                {[2025, 2026, 2027, 2028].map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Live Month Snapshot */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5 text-xs text-slate-700">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                <Users className="w-3.5 h-3.5 text-[#1E3A5F]" />
                Số liệu tự động Tháng {month}/{year}:
              </span>
              <span className="text-slate-500 tabular-nums">
                {summary.weeks.length} tuần ({summary.recordedWeeksCount} tuần có điểm danh)
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-1 text-center">
              <div className="rounded-lg bg-white border border-slate-200 py-1.5 px-2">
                <div className="text-[11px] text-slate-500">Bàn-Chúa TB</div>
                <div className="text-sm font-bold text-[#1E3A5F] tabular-nums">
                  {summary.averages.lordsTable}
                </div>
              </div>
              <div className="rounded-lg bg-white border border-slate-200 py-1.5 px-2">
                <div className="text-[11px] text-slate-500">Nhóm TX</div>
                <div className="text-sm font-bold text-slate-900 tabular-nums">
                  {summary.regularAttendeesCount}
                </div>
              </div>
              <div className="rounded-lg bg-white border border-slate-200 py-1.5 px-2">
                <div className="text-[11px] text-slate-500">Báp-têm</div>
                <div className="text-sm font-bold text-amber-700 tabular-nums">
                  {summary.baptizedMembers.length}
                </div>
              </div>
            </div>
            {prophesyingZeroWeeks > 0 && (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2 py-1 mt-1">
                Có {prophesyingZeroWeeks} tuần "Nói tiên tri" = 0 sẽ tự động tô nền vàng và bỏ qua khi tính trung bình.
              </p>
            )}
          </div>

          {/* Membership Adjustments */}
          <div className="space-y-3">
            <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
              1. Điều chỉnh Tổng danh sách
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11.5px] sm:text-xs font-medium text-slate-700 mb-1">
                  Tháng trước
                </label>
                <input
                  type="number"
                  min={0}
                  value={previousTotal}
                  onChange={(e) => setPreviousTotal(parseNonNegativeInt(e.target.value))}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-2 text-sm font-semibold text-slate-900 text-center tabular-nums focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11.5px] sm:text-xs font-medium text-slate-700 mb-1">
                  Số thêm vào
                </label>
                <input
                  type="number"
                  min={0}
                  value={addedCount}
                  onChange={(e) => setAddedCount(parseNonNegativeInt(e.target.value))}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-2 text-sm font-semibold text-emerald-700 text-center tabular-nums focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11.5px] sm:text-xs font-medium text-slate-700 mb-1">
                  Số giảm đi
                </label>
                <input
                  type="number"
                  min={0}
                  value={removedCount}
                  onChange={(e) => setRemovedCount(parseNonNegativeInt(e.target.value))}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-2 text-sm font-semibold text-red-600 text-center tabular-nums focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs">
              <span className="font-semibold text-slate-800">
                Tổng DANH SÁCH tháng hiện tại (=Trước + Thêm − Giảm):
              </span>
              <span className="text-base font-bold text-red-600 tabular-nums">
                {currentTotalCalc}
              </span>
            </div>

            <div className="space-y-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Ghi chú thêm vào (nếu có)
                </label>
                <input
                  type="text"
                  value={addedNote}
                  onChange={(e) => setAddedNote(e.target.value)}
                  placeholder="Ví dụ: Báp-têm mới, chuyển từ phòng nhóm khác..."
                  className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Ghi chú giảm đi / chuyển nhóm (nếu có)
                </label>
                <input
                  type="text"
                  value={removedNote}
                  onChange={(e) => setRemovedNote(e.target.value)}
                  placeholder="Ví dụ: Nguyễn Văn A (chuyển công tác)..."
                  className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Yellow highlight totals */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
              2. Ô màu vàng (Hàng 9 & Hàng 10)
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nhóm thường xuyên
                </label>
                <input
                  type="number"
                  min={0}
                  value={regularOverride}
                  onChange={(e) => setRegularOverride(parseNonNegativeInt(e.target.value))}
                  className="w-full min-h-[38px] rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-sm font-bold text-slate-900 text-center tabular-nums focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Số báp-têm tháng {month}
                </label>
                <input
                  type="number"
                  min={0}
                  value={baptismOverride}
                  onChange={(e) => setBaptismOverride(parseNonNegativeInt(e.target.value))}
                  className="w-full min-h-[38px] rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-sm font-bold text-slate-900 text-center tabular-nums focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="text-[11px] text-slate-500 break-all">
            Tên file tải về: <span className="font-mono font-medium text-slate-700">{fileNamePreview}</span>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 sm:py-3.5 border-t border-slate-200 bg-slate-50 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            className="w-full sm:w-auto min-h-[42px] px-4 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 transition-colors"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={() => void handleDownload()}
            disabled={exporting}
            className="w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-2 px-4 rounded-lg bg-emerald-700 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 transition-colors whitespace-nowrap"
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
