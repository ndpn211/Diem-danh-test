import React, { useMemo, useState } from 'react';
import { FileSpreadsheet, Loader2, X } from 'lucide-react';
import { Member } from '../types';
import {
  exportBaptismHistoryExcel,
  getBaptizedMembersForYear,
  getMonthlyBaptismCounts,
  getUnknownMonthBaptismCount,
  parseBaptismDateParts,
} from '../utils/baptismHistoryExport';
import { useBackButton } from '../hooks/useBackButton';
import { getAvailableYears, MIN_YEAR } from '../utils/year';

interface BaptismHistoryModalProps {
  open: boolean;
  onClose: () => void;
  members: Member[];
  groups: string[];
  defaultYear: number;
  workspaceLabel: string;
  workspaceSlug: string;
  referenceMonthKey?: string;
  onToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const BaptismHistoryModal: React.FC<BaptismHistoryModalProps> = ({
  open,
  onClose,
  members,
  groups,
  defaultYear,
  workspaceLabel,
  workspaceSlug,
  referenceMonthKey,
  onToast,
}) => {
  const [year, setYear] = useState<number>(defaultYear);
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [busy, setBusy] = useState(false);

  useBackButton(open, () => {
    if (!busy) onClose();
  });

  const availableYears = useMemo(() => {
    const yrs = new Set<number>(getAvailableYears());
    for (const m of members) {
      const parsed = parseBaptismDateParts(m.baptismDate);
      if (parsed && parsed.year >= MIN_YEAR) yrs.add(parsed.year);
    }
    return Array.from(yrs).sort((a, b) => b - a);
  }, [members]);

  const previewList = useMemo(
    () => getBaptizedMembersForYear(members, year, groupFilter),
    [members, year, groupFilter]
  );
  const monthlyCounts = useMemo(
    () => getMonthlyBaptismCounts(previewList),
    [previewList]
  );
  const unknownMonthCount = useMemo(
    () => getUnknownMonthBaptismCount(previewList),
    [previewList]
  );

  if (!open) return null;

  const handleExport = async () => {
    setBusy(true);
    try {
      const res = await exportBaptismHistoryExcel({
        members,
        year,
        groupFilter,
        format: 'excel',
        workspaceLabel,
        workspaceSlug,
        referenceMonthKey,
      });
      onToast?.(
        `Đã xuất Excel lịch sử báp-têm năm ${year} (${res.count} người).`,
        'success'
      );
      onClose();
    } catch (err) {
      console.error(err);
      onToast?.('Không thể xuất file Excel lịch sử báp-têm. Vui lòng thử lại.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-3 sm:p-4"
      onClick={() => !busy && onClose()}
    >
      <div
        className="w-full max-w-md rounded-3xl bg-m3-surface-low text-m3-on-surface shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-m3-outline-variant/50">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-semibold text-m3-on-surface">
              Xuất Excel Báp-têm theo năm
            </h2>
            <p className="text-xs text-m3-on-variant mt-0.5">
              Bao gồm cả người đã chuyển PN / rời đi để giữ lịch sử (.xlsx)
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="w-9 h-9 flex items-center justify-center rounded-full text-m3-on-variant hover:bg-m3-surface-high"
            aria-label="Đóng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-m3-on-variant mb-1">
                Năm
              </label>
              <select
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                className="w-full min-h-[40px] rounded-full bg-m3-surface-high px-3.5 text-xs sm:text-sm font-medium text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
              >
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    Năm {yr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-m3-on-variant mb-1">
                Tổ
              </label>
              <select
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value)}
                className="w-full min-h-[40px] rounded-full bg-m3-surface-high px-3.5 text-xs sm:text-sm font-medium text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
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

          <div className="rounded-2xl bg-m3-surface p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-m3-on-variant">Tìm thấy trong năm {year}</span>
              <span className="font-bold text-m3-primary tabular-nums">
                {previewList.length} người
              </span>
            </div>
            <div className="grid grid-cols-6 gap-1 text-center">
              {monthlyCounts.map((cnt, idx) => (
                <div
                  key={idx}
                  className={`rounded-lg py-1 text-[0.625rem] tabular-nums ${
                    cnt > 0
                      ? 'bg-m3-primary-container/70 text-m3-on-primary-container font-semibold'
                      : 'bg-m3-surface-high/60 text-m3-on-variant/60'
                  }`}
                >
                  <div>T{idx + 1}</div>
                  <div>{cnt}</div>
                </div>
              ))}
            </div>
            {unknownMonthCount > 0 && (
              <div className="rounded-xl bg-amber-500/15 text-amber-800 dark:text-amber-300 px-3 py-1.5 text-[0.6875rem] font-semibold flex items-center justify-between">
                <span>Chưa rõ tháng (chỉ có năm {year})</span>
                <span className="tabular-nums">{unknownMonthCount} người</span>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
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
              onClick={() => void handleExport()}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-5 rounded-full bg-m3-primary-container text-m3-on-primary-container hover:brightness-95 text-xs sm:text-sm font-semibold disabled:opacity-60 m3-transition"
            >
              {busy ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <FileSpreadsheet className="w-4 h-4 shrink-0" />
              )}
              <span>{busy ? 'Đang xuất...' : 'Xuất Excel'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
