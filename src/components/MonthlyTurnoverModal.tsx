import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AttendanceWeekDoc, Member } from '../types';
import { computeMonthlyTurnover, shiftMonthKey } from '../utils/memberTurnover';
import { compareGroupsNatural } from '../utils/sort';

interface MonthlyTurnoverModalProps {
  open: boolean;
  onClose: () => void;
  members: Member[];
  groups: string[];
  attendance: Record<string, AttendanceWeekDoc>;
  initialYear?: number;
  initialMonth?: number;
}

export const MonthlyTurnoverModal: React.FC<MonthlyTurnoverModalProps> = ({
  open,
  onClose,
  members,
  groups,
  attendance,
  initialYear = 2026,
  initialMonth = 12,
}) => {
  const [year, setYear] = useState(initialYear);
  const [month, setMonth] = useState(initialMonth);
  const [groupFilter, setGroupFilter] = useState<string>('ALL');

  const sortedGroups = useMemo(
    () => [...groups].sort(compareGroupsNatural),
    [groups]
  );

  const turnover = useMemo(
    () =>
      computeMonthlyTurnover({
        members,
        attendance,
        year,
        month,
        groupFilter,
      }),
    [members, attendance, year, month, groupFilter]
  );

  if (!open) return null;

  const prev = shiftMonthKey(year, month, -1);
  const handleShift = (delta: number) => {
    const next = shiftMonthKey(year, month, delta);
    setYear(next.year);
    setMonth(next.month);
  };

  const netLabel =
    turnover.net > 0
      ? `+${turnover.net}`
      : turnover.net < 0
      ? `${turnover.net}`
      : '0';

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-3 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Biến động thành viên theo tháng"
        className="w-[95vw] sm:w-full sm:max-w-2xl max-h-[86dvh] flex flex-col rounded-3xl bg-m3-surface-low text-m3-on-surface shadow-xl overflow-hidden m3-transition"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-m3-outline-variant/50 px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-m3-primary-container text-m3-on-primary-container flex items-center justify-center shrink-0">
              <ArrowLeftRight className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold text-m3-on-surface truncate">
                Biến động thành viên theo tháng
              </h2>
              <p className="text-[0.65rem] text-m3-on-variant truncate">
                So sánh Tháng {month}/{year} với Tháng {prev.month}/{prev.year}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="h-9 w-9 flex items-center justify-center rounded-full text-m3-on-variant hover:bg-m3-surface-high m3-transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Controls */}
        <div className="px-5 py-3 border-b border-m3-outline-variant/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0 bg-m3-surface/40">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleShift(-1)}
              aria-label="Tháng trước"
              className="h-8 w-8 flex items-center justify-center rounded-full bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest m3-transition"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="min-w-[116px] text-center text-xs font-semibold tabular-nums text-m3-on-surface px-2.5 py-1 rounded-full bg-m3-surface-high">
              Tháng {month}/{year}
            </div>
            <button
              type="button"
              onClick={() => handleShift(1)}
              aria-label="Tháng sau"
              className="h-8 w-8 flex items-center justify-center rounded-full bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest m3-transition"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <select
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            className="min-h-[32px] rounded-full bg-m3-surface-high px-3 text-xs font-medium text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
          >
            <option value="ALL">Tất cả các tổ</option>
            {sortedGroups.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Summary KPI Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="rounded-2xl bg-m3-primary-container/55 p-3">
              <div className="text-[0.65rem] font-medium text-m3-on-primary-container/80">
                Mới / quay lại
              </div>
              <div className="mt-0.5 text-lg font-bold tabular-nums text-m3-primary">
                +{turnover.joined.length}
              </div>
            </div>
            <div className="rounded-2xl bg-m3-error-container/60 p-3">
              <div className="text-[0.65rem] font-medium text-m3-on-error-container/80">
                Rời đi / tạm ngưng
              </div>
              <div className="mt-0.5 text-lg font-bold tabular-nums text-m3-error">
                -{turnover.left.length}
              </div>
            </div>
            <div className="rounded-2xl bg-m3-surface-high p-3">
              <div className="text-[0.65rem] font-medium text-m3-on-variant">
                Duy trì
              </div>
              <div className="mt-0.5 text-lg font-bold tabular-nums text-m3-on-surface">
                {turnover.retained.length}
              </div>
            </div>
            <div className="rounded-2xl bg-m3-surface-high p-3">
              <div className="text-[0.65rem] font-medium text-m3-on-variant">
                Biến động ròng
              </div>
              <div
                className={`mt-0.5 text-lg font-bold tabular-nums ${
                  turnover.net > 0
                    ? 'text-m3-primary'
                    : turnover.net < 0
                    ? 'text-m3-error'
                    : 'text-m3-on-surface'
                }`}
              >
                {netLabel}
              </div>
              <div className="text-[0.6rem] text-m3-on-variant tabular-nums">
                {turnover.previousMembers.length} → {turnover.currentMembers.length} người
              </div>
            </div>
          </div>

          {turnover.currentMembers.length === 0 && turnover.previousMembers.length === 0 ? (
            <div className="rounded-2xl bg-m3-surface p-6 text-center text-xs text-m3-on-variant">
              Chưa có dữ liệu điểm danh hoặc snapshot thành viên cho Tháng {month}/{year} và Tháng {prev.month}/{prev.year}.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Joined list */}
              <div className="rounded-2xl bg-m3-surface-lowest dark:bg-m3-surface p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-m3-primary">
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Mới / quay lại</span>
                  </div>
                  <span className="text-[0.65rem] font-bold tabular-nums px-2 py-0.5 rounded-full bg-m3-primary-container text-m3-on-primary-container">
                    +{turnover.joined.length}
                  </span>
                </div>
                {turnover.joined.length === 0 ? (
                  <p className="text-xs text-m3-on-variant py-2">Không có thành viên mới.</p>
                ) : (
                  <ul className="divide-y divide-m3-outline-variant/40 max-h-56 overflow-y-auto">
                    {turnover.joined.map((m) => (
                      <li key={m.id} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-m3-on-surface truncate">{m.fullName}</span>
                        <span className="text-[0.6rem] text-m3-on-variant bg-m3-surface-high px-2 py-0.5 rounded-full shrink-0">
                          {m.group}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Left list */}
              <div className="rounded-2xl bg-m3-surface-lowest dark:bg-m3-surface p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-m3-error">
                    <UserMinus className="w-3.5 h-3.5" />
                    <span>Rời đi / tạm ngưng</span>
                  </div>
                  <span className="text-[0.65rem] font-bold tabular-nums px-2 py-0.5 rounded-full bg-m3-error-container text-m3-on-error-container">
                    -{turnover.left.length}
                  </span>
                </div>
                {turnover.left.length === 0 ? (
                  <p className="text-xs text-m3-on-variant py-2">Không có thành viên rời đi.</p>
                ) : (
                  <ul className="divide-y divide-m3-outline-variant/40 max-h-56 overflow-y-auto">
                    {turnover.left.map((m) => (
                      <li key={m.id} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-m3-on-surface truncate">{m.fullName}</span>
                        <span className="text-[0.6rem] text-m3-on-variant bg-m3-surface-high px-2 py-0.5 rounded-full shrink-0">
                          {m.group}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          <div className="flex items-start gap-2 rounded-2xl bg-m3-surface p-3 text-[0.65rem] text-m3-on-variant leading-relaxed">
            <Users className="w-3.5 h-3.5 shrink-0 mt-0.5 text-m3-primary" />
            <span>
              Dữ liệu được tính trực tiếp từ lịch sử điểm danh và snapshot <code className="font-mono">activeMonths</code> của từng thành viên (không tốn thêm hạn mức đọc/ghi Firestore).
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
