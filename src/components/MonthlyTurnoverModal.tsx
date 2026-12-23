import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Copy,
  Loader2,
  Search,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AttendanceWeekDoc, Member } from '../types';
import {
  buildAttendedMonthsByMember,
  computeMonthlyTurnover,
  getMemberActiveMonths,
  makeMonthKey,
  shiftMonthKey,
} from '../utils/memberTurnover';
import { compareGroupsNatural } from '../utils/sort';
import { useBackButton } from '../hooks/useBackButton';

interface MonthlyTurnoverModalProps {
  open: boolean;
  onClose: () => void;
  members: Member[];
  groups: string[];
  attendance: Record<string, AttendanceWeekDoc>;
  onSaveMember?: (member: Member, isNew: boolean) => Promise<void>;
  canEdit?: boolean;
  initialYear?: number;
  initialMonth?: number;
}

type TurnoverFilter = 'ALL' | 'ACTIVE' | 'JOINED' | 'LEFT';

const INACTIVE_NOTE_REGEX = /mat lien lac|mất liên lạc|chuyen di|chuyển đi|tam ngung|tạm ngưng|nghi|nghỉ/i;

export const MonthlyTurnoverModal: React.FC<MonthlyTurnoverModalProps> = ({
  open,
  onClose,
  members,
  groups,
  attendance,
  onSaveMember,
  canEdit = false,
  initialYear = 2026,
  initialMonth = 12,
}) => {
  const [year, setYear] = useState(initialYear);
  const [month, setMonth] = useState(initialMonth);
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<TurnoverFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copyingPrev, setCopyingPrev] = useState(false);

  useBackButton(open, () => {
    if (!copyingPrev) onClose();
  });

  const sortedGroups = useMemo(
    () => [...groups].sort(compareGroupsNatural),
    [groups]
  );

  const attendedMap = useMemo(
    () => buildAttendedMonthsByMember(attendance),
    [attendance]
  );

  const monthKey = makeMonthKey(year, month);
  const prev = shiftMonthKey(year, month, -1);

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

  const joinedIds = useMemo(() => new Set(turnover.joined.map((m) => m.id)), [turnover.joined]);
  const leftIds = useMemo(() => new Set(turnover.left.map((m) => m.id)), [turnover.left]);
  const activeIds = useMemo(
    () => new Set(turnover.currentMembers.map((m) => m.id)),
    [turnover.currentMembers]
  );

  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members
      .filter((m) => {
        if (groupFilter !== 'ALL' && m.group !== groupFilter) return false;
        if (q && !m.fullName.toLowerCase().includes(q) && !m.group.toLowerCase().includes(q) && !m.note.toLowerCase().includes(q)) {
          return false;
        }
        if (statusFilter === 'ACTIVE') return activeIds.has(m.id);
        if (statusFilter === 'JOINED') return joinedIds.has(m.id);
        if (statusFilter === 'LEFT') return leftIds.has(m.id);
        return true;
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'vi'));
  }, [members, groupFilter, searchQuery, statusFilter, activeIds, joinedIds, leftIds]);

  if (!open) return null;

  const handleShift = (delta: number) => {
    const next = shiftMonthKey(year, month, delta);
    setYear(next.year);
    setMonth(next.month);
  };

  const handleToggleMemberMonth = async (member: Member) => {
    if (!canEdit || !onSaveMember || busyId) return;
    setBusyId(member.id);
    try {
      const currentSet = getMemberActiveMonths(member, attendedMap);
      const isCurrentlyActive = currentSet.has(monthKey);
      const nextSet = new Set(currentSet);
      if (isCurrentlyActive) {
        nextSet.delete(monthKey);
      } else {
        nextSet.add(monthKey);
      }
      await onSaveMember(
        {
          ...member,
          activeMonths: Array.from(nextSet).sort(),
        },
        false
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyFromPreviousMonth = async () => {
    if (!canEdit || !onSaveMember || copyingPrev) return;
    setCopyingPrev(true);
    try {
      const toUpdate = members.filter((m) => {
        const set = getMemberActiveMonths(m, attendedMap);
        return set.has(prev.monthKey) && !set.has(monthKey);
      });
      for (const m of toUpdate) {
        const nextSet = getMemberActiveMonths(m, attendedMap);
        nextSet.add(monthKey);
        await onSaveMember(
          {
            ...m,
            activeMonths: Array.from(nextSet).sort(),
          },
          false
        );
      }
    } finally {
      setCopyingPrev(false);
    }
  };

  const netLabel =
    turnover.net > 0 ? `+${turnover.net}` : turnover.net < 0 ? `${turnover.net}` : '0';

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-3 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Quản lý thành viên Vào / Ra theo tháng"
        className="w-[95vw] sm:w-full sm:max-w-3xl max-h-[88dvh] flex flex-col rounded-3xl bg-m3-surface-low text-m3-on-surface shadow-xl overflow-hidden m3-transition"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-m3-outline-variant/50 px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-m3-primary-container text-m3-on-primary-container flex items-center justify-center shrink-0">
              <ArrowLeftRight className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold text-m3-on-surface truncate">
                Quản lý thành viên Vào / Ra theo tháng
              </h2>
              <p className="text-[0.65rem] text-m3-on-variant truncate">
                So sánh Tháng {month}/{year} với Tháng {prev.month}/{prev.year} · Không xóa lịch sử cũ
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
        <div className="px-4 sm:px-5 py-3 border-b border-m3-outline-variant/40 space-y-2.5 shrink-0 bg-m3-surface/40">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleShift(-1)}
                aria-label="Tháng trước"
                className="h-8 w-8 flex items-center justify-center rounded-full bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest m3-transition"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="min-w-[128px] text-center text-xs font-semibold tabular-nums text-m3-on-surface px-3 py-1 rounded-full bg-m3-surface-high">
                Tháng {month} / {year}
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

            <div className="flex items-center gap-1.5 flex-wrap">
              {canEdit && onSaveMember && (
                <button
                  type="button"
                  disabled={copyingPrev}
                  onClick={() => void handleCopyFromPreviousMonth()}
                  className="min-h-[32px] inline-flex items-center gap-1.5 rounded-full bg-m3-secondary-container px-3 text-[0.65rem] font-semibold text-m3-on-secondary-container hover:brightness-95 disabled:opacity-60 m3-transition whitespace-nowrap"
                >
                  {copyingPrev ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>Sao chép T{prev.month}</span>
                </button>
              )}

              <select
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value)}
                className="min-h-[32px] rounded-full bg-m3-surface-high px-3 text-[0.6875rem] font-medium text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
              >
                <option value="ALL">Tất cả các tổ</option>
                {sortedGroups.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 3 Summary Cards */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-2xl bg-m3-surface-high p-2.5 sm:p-3">
              <div className="text-[0.6rem] sm:text-[0.65rem] font-medium text-m3-on-variant">
                Tổng thực tế
              </div>
              <div className="mt-0.5 text-base sm:text-lg font-bold tabular-nums text-m3-on-surface">
                {turnover.currentMembers.length}
                <span className="ml-1.5 text-[0.6rem] font-semibold text-m3-on-variant">
                  ({netLabel})
                </span>
              </div>
            </div>
            <div className="rounded-2xl bg-m3-primary-container/55 p-2.5 sm:p-3">
              <div className="text-[0.6rem] sm:text-[0.65rem] font-medium text-m3-on-primary-container/80">
                Mới / quay lại
              </div>
              <div className="mt-0.5 text-base sm:text-lg font-bold tabular-nums text-m3-primary">
                +{turnover.joined.length}
              </div>
            </div>
            <div className="rounded-2xl bg-m3-error-container/60 p-2.5 sm:p-3">
              <div className="text-[0.6rem] sm:text-[0.65rem] font-medium text-m3-on-error-container/80">
                Rời đi / tạm ngưng
              </div>
              <div className="mt-0.5 text-base sm:text-lg font-bold tabular-nums text-m3-error">
                -{turnover.left.length}
              </div>
            </div>
          </div>

          {/* Filter chips + Search */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {(
                [
                  { id: 'ALL', label: `Tất cả (${members.length})` },
                  { id: 'ACTIVE', label: `Đang sinh hoạt (${turnover.currentMembers.length})` },
                  { id: 'JOINED', label: `Mới vào (${turnover.joined.length})` },
                  { id: 'LEFT', label: `Rời đi (${turnover.left.length})` },
                ] as { id: TurnoverFilter; label: string }[]
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setStatusFilter(chip.id)}
                  className={`min-h-[28px] px-2.5 rounded-full text-[0.65rem] font-medium whitespace-nowrap m3-transition shrink-0 ${
                    statusFilter === chip.id
                      ? 'bg-m3-primary text-m3-on-primary'
                      : 'bg-m3-surface-high text-m3-on-variant hover:text-m3-on-surface'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <div className="relative sm:w-48 shrink-0">
              <Search className="w-3.5 h-3.5 text-m3-on-variant absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm tên, ghi chú..."
                className="w-full min-h-[30px] rounded-full bg-m3-surface-high pl-8 pr-3 text-[0.65rem] text-m3-on-surface placeholder:text-m3-on-variant focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
              />
            </div>
          </div>
        </div>

        {/* Interactive Member List */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-1.5">
          {filteredList.length === 0 ? (
            <div className="rounded-2xl bg-m3-surface p-6 text-center text-xs text-m3-on-variant">
              Không có thành viên nào khớp bộ lọc hiện tại.
            </div>
          ) : (
            filteredList.map((m) => {
              const isActiveThisMonth = activeIds.has(m.id);
              const isJoined = joinedIds.has(m.id);
              const isLeft = leftIds.has(m.id);
              const hasInactiveNote = INACTIVE_NOTE_REGEX.test(m.note || '');
              const isBusy = busyId === m.id;

              return (
                <div
                  key={m.id}
                  className={`rounded-2xl px-3 py-2 flex items-center justify-between gap-2 m3-transition ${
                    isActiveThisMonth
                      ? 'bg-m3-surface-lowest dark:bg-m3-surface'
                      : 'bg-m3-surface/70 opacity-85'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-semibold text-m3-on-surface truncate">
                        {m.fullName}
                      </span>
                      <span className="text-[0.6rem] text-m3-on-variant bg-m3-surface-high px-1.5 py-0.5 rounded-full shrink-0">
                        {m.group}
                      </span>
                      {isJoined && (
                        <span className="inline-flex items-center gap-0.5 text-[0.6rem] font-semibold text-m3-primary bg-m3-primary-container px-1.5 py-0.5 rounded-full shrink-0">
                          <UserPlus className="w-2.5 h-2.5" />
                          Mới
                        </span>
                      )}
                      {isLeft && (
                        <span className="inline-flex items-center gap-0.5 text-[0.6rem] font-semibold text-m3-error bg-m3-error-container px-1.5 py-0.5 rounded-full shrink-0">
                          <UserMinus className="w-2.5 h-2.5" />
                          Rời đi
                        </span>
                      )}
                      {hasInactiveNote && (
                        <span className="text-[0.6rem] font-medium text-m3-tertiary bg-m3-tertiary-container px-1.5 py-0.5 rounded-full shrink-0">
                          Cần rà soát
                        </span>
                      )}
                    </div>
                    {m.note && (
                      <div className="text-[0.6rem] text-m3-on-variant truncate mt-0.5">
                        {m.note}
                      </div>
                    )}
                  </div>

                  {canEdit && onSaveMember && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleMemberMonth(m)}
                      className={`min-h-[30px] px-2.5 rounded-full inline-flex items-center gap-1 text-[0.65rem] font-semibold m3-transition whitespace-nowrap shrink-0 disabled:opacity-60 ${
                        isActiveThisMonth
                          ? 'bg-m3-primary-container text-m3-on-primary-container hover:brightness-95'
                          : 'bg-m3-surface-high text-m3-on-variant hover:bg-m3-error-container hover:text-m3-on-error-container'
                      }`}
                    >
                      {isBusy ? (
                        <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                      ) : isActiveThisMonth ? (
                        <UserCheck className="w-3 h-3 shrink-0" />
                      ) : (
                        <UserMinus className="w-3 h-3 shrink-0" />
                      )}
                      <span>{isActiveThisMonth ? 'Đang sinh hoạt' : 'Tạm ngưng'}</span>
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer note */}
        <div className="px-4 sm:px-5 py-2.5 border-t border-m3-outline-variant/40 flex items-center gap-2 text-[0.6rem] text-m3-on-variant shrink-0 bg-m3-surface/40">
          <Users className="w-3.5 h-3.5 shrink-0 text-m3-primary" />
          <span>
            Thay đổi chỉ áp dụng cho <strong className="text-m3-on-surface">Tháng {month}/{year}</strong> (lưu trong <code className="font-mono">activeMonths</code>), không ảnh hưởng lịch sử các tháng cũ.
          </span>
        </div>
      </div>
    </div>
  );
};
