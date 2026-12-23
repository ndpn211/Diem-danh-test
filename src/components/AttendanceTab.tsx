import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eraser,
  Loader2,
  Lock,
  RotateCcw,
  Search,
  Undo2,
  Users,
  X,
} from 'lucide-react';
import {
  AttendanceWeekDoc,
  countMeetings,
  isAttending,
  MeetingKey,
  MEETINGS,
  Member,
} from '../types';
import {
  formatDateVN,
  formatMonthYearLabel,
  getWeekInfoFromKey,
  getWeeksInMonth,
  shiftWeekKey,
} from '../utils/dates';
import { DisplayPreferences } from '../hooks/useDisplayPrefs';
import type { AttendanceHistoryEntry } from '../hooks/useAppData';
import {
  compareGroupsNatural,
  compareMembersByGroupThenNameAZ,
} from '../utils/sort';
import { ConfirmModal } from './ConfirmModal';
import { FloatingQuickSearch } from './FloatingQuickSearch';
import { getMemberStatusForMonth, makeMonthKey } from '../utils/memberTurnover';

interface AttendanceTabProps {
  members: Member[];
  groups: string[];
  attendance: Record<string, AttendanceWeekDoc>;
  selectedWeekKey: string;
  onSelectWeekKey: (wk: string) => void;
  selectedYear: number;
  selectedMonth: number;
  onSelectMonth: (month: number) => void;
  onToggleAttendance: (weekKey: string, memberId: string, bit: number) => void;
  onBulkSetAttendance: (weekKey: string, memberIds: string[], bit: number, present: boolean) => void;
  onCommitAttendance?: (weekKey: string, pendingRecords: Record<string, number>) => Promise<void>;
  onCopyPreviousWeek: (weekKey: string) => void;
  onUndoAttendance?: () => Promise<AttendanceHistoryEntry | null>;
  undoCount?: number;
  lastAction?: AttendanceHistoryEntry | null;
  displayPrefs: DisplayPreferences;
  isLeader?: boolean;
  isViewer?: boolean;
  assignedGroups?: string[];
  roleReady?: boolean;
  userKey?: string;
  canEditGroup?: (group: string) => boolean;
}

export const AttendanceTab: React.FC<AttendanceTabProps> = ({
  members,
  groups,
  attendance,
  selectedWeekKey,
  onSelectWeekKey,
  selectedYear,
  selectedMonth,
  onSelectMonth,
  onToggleAttendance,
  onBulkSetAttendance,
  onCommitAttendance,
  onCopyPreviousWeek,
  onUndoAttendance,
  undoCount = 0,
  lastAction = null,
  displayPrefs,
  isLeader = false,
  isViewer = false,
  assignedGroups = [],
  roleReady = true,
  userKey = 'guest',
  canEditGroup = () => true,
}) => {
  const [viewMode, setViewMode] = useState<'week' | 'month'>('week');
  const [groupFilter, setGroupFilter] = useState<string>(() =>
    roleReady && isLeader && assignedGroups.length > 0 ? assignedGroups[0] : 'ALL'
  );
  const [pendingChanges, setPendingChanges] = useState<Record<string, number>>({});
  const [committing, setCommitting] = useState(false);
  const hasInitializedFilterRef = useRef<boolean>(roleReady);
  const lastUserKeyRef = useRef<string>(userKey);

  useEffect(() => {
    setPendingChanges({});
  }, [selectedWeekKey]);

  const pendingCount = Object.keys(pendingChanges).length;

  const handleToggleCell = useCallback(
    (memberId: string, bit: number) => {
      if (!onCommitAttendance) {
        onToggleAttendance(selectedWeekKey, memberId, bit);
        return;
      }
      const savedMask = attendance[selectedWeekKey]?.records[memberId] ?? 0;
      setPendingChanges((prev) => {
        const currentMask = prev[memberId] !== undefined ? prev[memberId] : savedMask;
        const nextMask = currentMask ^ bit;
        if (nextMask === savedMask) {
          if (prev[memberId] === undefined) return prev;
          const next = { ...prev };
          delete next[memberId];
          return next;
        }
        return { ...prev, [memberId]: nextMask };
      });
    },
    [onCommitAttendance, onToggleAttendance, selectedWeekKey, attendance]
  );

  const handleRevertPending = useCallback(() => {
    setPendingChanges({});
  }, []);

  const handleConfirmPending = useCallback(async () => {
    if (!onCommitAttendance || committing) return;
    const snapshot = pendingChanges;
    if (Object.keys(snapshot).length === 0) return;
    setCommitting(true);
    try {
      await onCommitAttendance(selectedWeekKey, snapshot);
      setPendingChanges({});
    } catch {
      // Keep pending changes so the user can retry without losing edits
    } finally {
      setCommitting(false);
    }
  }, [onCommitAttendance, committing, pendingChanges, selectedWeekKey]);

  useEffect(() => {
    if (lastUserKeyRef.current !== userKey) {
      lastUserKeyRef.current = userKey;
      hasInitializedFilterRef.current = false;
    }
    if (!roleReady || hasInitializedFilterRef.current) return;

    const nextDefault = isLeader && assignedGroups.length > 0 ? assignedGroups[0] : 'ALL';
    setGroupFilter(nextDefault);
    hasInitializedFilterRef.current = true;
  }, [roleReady, userKey, isLeader, assignedGroups]);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [bulkMeetingKey, setBulkMeetingKey] = useState<MeetingKey>('lordsTable');
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [showUndoBar, setShowUndoBar] = useState(false);
  const [highlightedIds, setHighlightedIds] = useState<Set<string>>(() => new Set());
  const prevActionIdRef = useRef<string | null>(lastAction?.id ?? null);
  const highlightTimerRef = useRef<number | null>(null);

  const flashHighlights = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    if (highlightTimerRef.current) {
      window.clearTimeout(highlightTimerRef.current);
    }
    setHighlightedIds(new Set(ids));
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedIds(new Set());
      highlightTimerRef.current = null;
    }, 1800);
  }, []);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  // Show floating undo bar whenever a new attendance action is pushed
  useEffect(() => {
    if (!lastAction) {
      setShowUndoBar(false);
      prevActionIdRef.current = null;
      return;
    }
    if (lastAction.id !== prevActionIdRef.current) {
      prevActionIdRef.current = lastAction.id;
      setShowUndoBar(true);
      flashHighlights(lastAction.affectedMemberIds);
      const timer = window.setTimeout(() => {
        setShowUndoBar(false);
      }, 8000);
      return () => window.clearTimeout(timer);
    }
  }, [lastAction, flashHighlights]);

  const handleUndo = useCallback(async () => {
    if (!onUndoAttendance || undoCount === 0) return;
    const restored = await onUndoAttendance();
    if (restored) {
      if (restored.weekKey !== selectedWeekKey) {
        onSelectWeekKey(restored.weekKey);
      }
      flashHighlights(restored.affectedMemberIds);
    }
  }, [onUndoAttendance, undoCount, selectedWeekKey, onSelectWeekKey, flashHighlights]);

  // Keyboard shortcut: Ctrl+Z / Cmd+Z
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (undoCount > 0 && onUndoAttendance) {
        e.preventDefault();
        void handleUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undoCount, onUndoAttendance, handleUndo]);

  const sortedGroups = useMemo(
    () => [...groups].sort(compareGroupsNatural),
    [groups]
  );

  const weekInfo = getWeekInfoFromKey(selectedWeekKey);
  const weekDoc = attendance[selectedWeekKey];
  const monthWeeks = useMemo(
    () => getWeeksInMonth(selectedYear, selectedMonth),
    [selectedYear, selectedMonth]
  );

  const activeMonthKey =
    viewMode === 'week'
      ? makeMonthKey(weekInfo.year, weekInfo.month)
      : makeMonthKey(selectedYear, selectedMonth);

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members
      .filter((m) => {
        const status = getMemberStatusForMonth(m, activeMonthKey);
        if (status === 'left') return false;
        if (groupFilter !== 'ALL' && m.group !== groupFilter) return false;
        if (q && !m.fullName.toLowerCase().includes(q) && !m.category.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort(compareMembersByGroupThenNameAZ);
  }, [members, activeMonthKey, groupFilter, searchQuery]);

  const editableFilteredIds = useMemo(
    () => filteredMembers.filter((m) => canEditGroup(m.group)).map((m) => m.id),
    [filteredMembers, canEditGroup]
  );
  const hasAnyEditable = editableFilteredIds.length > 0;
  const hasAnyReadOnly = editableFilteredIds.length < filteredMembers.length;
  const isViewFullyReadOnly = filteredMembers.length > 0 && !hasAnyEditable;

  const bulkMeeting = MEETINGS.find((mt) => mt.key === bulkMeetingKey) ?? MEETINGS[4];

  const meetingTotals = useMemo(() => {
    const totals: Record<MeetingKey, number> = {
      prayer: 0,
      gospel: 0,
      homeMeeting: 0,
      smallGroup: 0,
      lordsTable: 0,
      prophesying: 0,
      lifeStudy: 0,
    };
    const recs = weekDoc?.records ?? {};
    filteredMembers.forEach((m) => {
      const mask = recs[m.id] ?? 0;
      MEETINGS.forEach((mt) => {
        if (isAttending(mask, mt.bit)) totals[mt.key] += 1;
      });
    });
    return totals;
  }, [filteredMembers, weekDoc]);

  const checkedInBulkCount = useMemo(() => {
    const recs = weekDoc?.records ?? {};
    return editableFilteredIds.reduce(
      (sum, mid) => sum + (isAttending(recs[mid], bulkMeeting.bit) ? 1 : 0),
      0
    );
  }, [editableFilteredIds, weekDoc, bulkMeeting.bit]);

  return (
    <div className="space-y-4">
      {/* Toolbar: Mode Tuần/Tháng + Date picker + Group filter */}
      <div className="bg-m3-surface-low rounded-2xl p-2.5 sm:p-3.5 space-y-2 sm:space-y-2.5 m3-transition">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 sm:gap-2.5">
          {/* Segmented mode toggle & date picker */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 w-full lg:w-auto">
            <div className="grid grid-cols-2 sm:inline-flex items-center p-0.5 bg-m3-surface-high rounded-full shrink-0 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setViewMode('week')}
                className={`min-h-[32px] px-3 text-[0.6875rem] font-medium rounded-full m3-transition whitespace-nowrap ${
                  viewMode === 'week'
                    ? 'bg-m3-primary-container text-m3-on-primary-container font-semibold'
                    : 'text-m3-on-variant hover:text-m3-on-surface'
                }`}
              >
                Theo tuần
              </button>
              <button
                type="button"
                onClick={() => setViewMode('month')}
                className={`min-h-[32px] px-3 text-[0.6875rem] font-medium rounded-full m3-transition whitespace-nowrap ${
                  viewMode === 'month'
                    ? 'bg-m3-primary-container text-m3-on-primary-container font-semibold'
                    : 'text-m3-on-variant hover:text-m3-on-surface'
                }`}
              >
                Theo tháng
              </button>
            </div>

            {viewMode === 'week' ? (
              <div className="flex items-center gap-1.5 min-w-0 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => onSelectWeekKey(shiftWeekKey(selectedWeekKey, -1))}
                  className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-full bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest m3-transition shrink-0"
                  aria-label="Tuần trước"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <div className="min-h-[32px] flex-1 min-w-0 sm:flex-none flex items-center justify-center px-3 rounded-full bg-m3-surface text-[0.6875rem] font-medium text-m3-on-surface tabular-nums truncate">
                  {weekInfo.label}
                </div>
                <button
                  type="button"
                  onClick={() => onSelectWeekKey(shiftWeekKey(selectedWeekKey, 1))}
                  className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-full bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest m3-transition shrink-0"
                  aria-label="Tuần sau"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 min-w-0 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => onSelectMonth(selectedMonth === 1 ? 12 : selectedMonth - 1)}
                  className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-full bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest m3-transition shrink-0"
                  aria-label="Tháng trước"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <div className="min-h-[32px] flex-1 min-w-0 sm:flex-none flex items-center justify-center px-3 rounded-full bg-m3-surface text-[0.6875rem] font-medium text-m3-on-surface tabular-nums whitespace-nowrap">
                  {formatMonthYearLabel(selectedYear, selectedMonth)}
                </div>
                <button
                  type="button"
                  onClick={() => onSelectMonth(selectedMonth === 12 ? 1 : selectedMonth + 1)}
                  className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-full bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest m3-transition shrink-0"
                  aria-label="Tháng sau"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Search & Group filter */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 w-full lg:w-auto">
            <div className="relative flex-1 min-w-0 sm:w-52">
              <Search className="w-3.5 h-3.5 text-m3-on-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm họ tên..."
                className="w-full min-h-[34px] rounded-full bg-m3-surface-high pl-8.5 pr-3 text-[0.6875rem] text-m3-on-surface placeholder:text-m3-on-variant focus:bg-m3-surface-highest focus:outline-none focus:ring-2 focus:ring-m3-primary/40 m3-transition"
              />
            </div>
            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="w-full sm:w-auto min-h-[34px] rounded-full bg-m3-surface-high px-3 text-[0.6875rem] font-medium text-m3-on-surface focus:bg-m3-surface-highest focus:outline-none focus:ring-2 focus:ring-m3-primary/40 m3-transition"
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

        {/* Bulk quick attendance row (only in week mode and not viewer) */}
        {viewMode === 'week' && !isViewer && (
          <div className="pt-2 border-t border-m3-outline-variant/60 flex flex-col lg:flex-row lg:items-center justify-between gap-1.5 sm:gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[0.65rem] font-medium text-m3-on-variant whitespace-nowrap">
                Nhanh:
              </span>
              <select
                value={bulkMeetingKey}
                disabled={!hasAnyEditable}
                onChange={(e) => setBulkMeetingKey(e.target.value as MeetingKey)}
                aria-label="Chọn hạng mục điểm danh nhanh"
                className="min-h-[30px] rounded-full bg-m3-surface-high px-3 text-[0.65rem] font-medium text-m3-on-surface disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
              >
                {MEETINGS.map((mt) => (
                  <option key={mt.key} value={mt.key}>
                    {mt.label} ({meetingTotals[mt.key]}/{filteredMembers.length})
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!hasAnyEditable}
                onClick={() => onBulkSetAttendance(selectedWeekKey, editableFilteredIds, bulkMeeting.bit, true)}
                className="min-h-[30px] inline-flex items-center gap-1 rounded-full bg-m3-primary px-3 text-[0.65rem] font-medium text-m3-on-primary hover:bg-m3-primary-hover disabled:opacity-45 disabled:cursor-not-allowed m3-transition whitespace-nowrap"
              >
                <CheckCheck className="w-3 h-3 shrink-0" />
                <span>Có mặt tất cả</span>
              </button>
              <button
                type="button"
                disabled={!hasAnyEditable || checkedInBulkCount === 0}
                onClick={() => setConfirmClearOpen(true)}
                className="min-h-[30px] inline-flex items-center gap-1 rounded-full bg-m3-surface-high px-3 text-[0.65rem] font-medium text-m3-on-surface hover:bg-m3-error-container hover:text-m3-on-error-container disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-m3-surface-high disabled:hover:text-m3-on-surface m3-transition whitespace-nowrap"
              >
                <Eraser className="w-3 h-3 shrink-0" />
                <span>Bỏ chọn hết</span>
              </button>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap self-start lg:self-auto">
              {onUndoAttendance && (
                <button
                  type="button"
                  disabled={undoCount === 0}
                  onClick={() => void handleUndo()}
                  title={lastAction ? `Hoàn tác: ${lastAction.label} (Ctrl+Z)` : 'Chưa có thao tác để hoàn tác'}
                  className={`min-h-[30px] inline-flex items-center justify-center gap-1 rounded-full px-3 text-[0.65rem] font-medium m3-transition whitespace-nowrap ${
                    undoCount > 0
                      ? 'bg-m3-secondary-container text-m3-on-secondary-container hover:brightness-95 dark:hover:brightness-110'
                      : 'bg-m3-surface text-m3-on-variant/60 cursor-not-allowed'
                  }`}
                >
                  <Undo2 className="w-3 h-3 shrink-0" />
                  <span>Hoàn tác</span>
                  {undoCount > 0 && (
                    <span className="tabular-nums text-[0.6rem] font-semibold">
                      ({undoCount})
                    </span>
                  )}
                </button>
              )}
              <button
                type="button"
                disabled={!hasAnyEditable}
                onClick={() => onCopyPreviousWeek(selectedWeekKey)}
                className="min-h-[30px] inline-flex items-center justify-center gap-1 rounded-full bg-m3-surface-high px-3 text-[0.65rem] font-medium text-m3-on-surface hover:bg-m3-surface-highest disabled:opacity-45 disabled:cursor-not-allowed m3-transition whitespace-nowrap"
              >
                <Copy className="w-3 h-3 shrink-0" />
                <span>Chép tuần trước</span>
              </button>
            </div>
          </div>
        )}

        {isViewer && (
          <div className="flex items-center gap-2 rounded-2xl bg-m3-tertiary-container px-3 py-2 text-[0.65rem] text-m3-on-tertiary-container">
            <Lock className="w-3 h-3 shrink-0" />
            <span>
              <strong>Chỉ xem</strong> — Tài khoản của bạn chỉ có quyền xem dữ liệu, không thể chỉnh sửa điểm danh.
            </span>
          </div>
        )}

        {isLeader && hasAnyReadOnly && (
          <div className="flex items-center gap-2 rounded-2xl bg-m3-tertiary-container px-3 py-2 text-[0.65rem] text-m3-on-tertiary-container">
            <Lock className="w-3 h-3 shrink-0" />
            <span>
              {isViewFullyReadOnly ? (
                <>
                  <strong>Chỉ xem</strong> — Bạn chỉ có quyền điểm danh cho:{' '}
                  <strong>{assignedGroups.length > 0 ? assignedGroups.join(', ') : 'Chưa phân tổ'}</strong>.
                </>
              ) : (
                <>
                  Các tổ ngoài <strong>{assignedGroups.join(', ')}</strong> bị khóa ở chế độ <strong>Chỉ xem</strong>.
                </>
              )}
            </span>
          </div>
        )}

        {/* Group filter quick summary */}
        <div className="flex items-center gap-x-2 gap-y-0.5 text-[0.65rem] text-m3-on-variant flex-wrap leading-snug">
          <span className="inline-flex items-center gap-1">
            <Users className="w-3 h-3 opacity-75 shrink-0" />
            <strong className="tabular-nums font-semibold text-m3-on-surface">
              {filteredMembers.length} thành viên
            </strong>
          </span>
          {viewMode === 'week' &&
            MEETINGS.map((mt) => (
              <span key={mt.key} className="whitespace-nowrap">
                <span aria-hidden="true" className="mr-2 opacity-40">
                  ·
                </span>
                {mt.shortLabel}:{' '}
                <strong
                  className={`tabular-nums ${
                    mt.key === 'lordsTable' ? 'text-m3-primary font-bold' : 'text-m3-on-surface'
                  }`}
                >
                  {meetingTotals[mt.key]}/{filteredMembers.length}
                </strong>
              </span>
            ))}
        </div>
      </div>

      {/* Empty state */}
      {filteredMembers.length === 0 ? (
        <div className="bg-m3-surface-low rounded-2xl p-10 text-center">
          <p className="text-sm font-medium text-m3-on-surface">
            Chưa có thành viên nào phù hợp bộ lọc.
          </p>
          <p className="mt-1 text-xs text-m3-on-variant">
            Hãy thử đổi Tổ lọc, xóa từ khóa tìm kiếm hoặc thêm thành viên mới ở tab Thành viên.
          </p>
        </div>
      ) : viewMode === 'week' ? (
        <div className="attendance-card-grid grid grid-cols-1 landscape:grid-cols-2 lg:grid-cols-3 gap-2 lg:gap-3 min-w-0">
          {filteredMembers.map((member, idx) => {
            const savedMask = weekDoc?.records[member.id] ?? 0;
            const hasPendingRow = pendingChanges[member.id] !== undefined;
            const mask = hasPendingRow ? pendingChanges[member.id] : savedMask;
            const attendedCount = countMeetings(mask);
            const rowEditable = canEditGroup(member.group);
            const isHighlighted = highlightedIds.has(member.id);
            return (
              <div
                key={member.id}
                className={`rounded-2xl m3-transition min-w-0 overflow-hidden ${
                  hasPendingRow
                    ? 'bg-amber-500/10 ring-2 ring-amber-500/50'
                    : isHighlighted
                    ? 'bg-m3-primary-container/70 ring-2 ring-m3-primary/40'
                    : rowEditable
                    ? 'bg-m3-surface-lowest dark:bg-m3-surface hover:bg-m3-surface/60 dark:hover:bg-m3-surface-high/70'
                    : 'bg-m3-surface-low/80 opacity-90'
                } ${displayPrefs.compactMobile ? 'p-2.5 space-y-1.5' : 'p-3 sm:p-3.5 space-y-2'}`}
              >
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="min-w-0 flex-1">
                    <div
                      className="text-base font-semibold text-m3-on-surface leading-snug line-clamp-2 break-words"
                      title={member.fullName}
                    >
                      <span className="text-m3-on-variant/75 font-mono text-xs mr-1.5 tabular-nums font-normal">
                        {idx + 1}.
                      </span>
                      {member.fullName}
                    </div>
                    <div className="mt-0.5 text-xs text-m3-on-variant flex items-center gap-1.5 min-w-0">
                      <span className="truncate">
                        {member.group} · {member.category}
                      </span>
                      {!rowEditable && (
                        <span className="inline-flex items-center gap-0.5 font-medium text-m3-tertiary shrink-0" title="Chỉ xem">
                          <Lock className="w-3 h-3" />
                          <span>Chỉ xem</span>
                        </span>
                      )}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 font-mono text-xs font-semibold tabular-nums px-2 py-0.5 rounded-full ${
                      hasPendingRow
                        ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                        : attendedCount > 0
                        ? 'bg-m3-primary-container text-m3-on-primary-container'
                        : 'bg-m3-surface-high text-m3-on-variant'
                    }`}
                  >
                    {attendedCount}/7
                  </span>
                </div>

                <div className="grid grid-cols-4 sm:grid-cols-3 gap-1">
                  {MEETINGS.map((mt) => {
                    const checked = isAttending(mask, mt.bit);
                    const cellChanged = checked !== isAttending(savedMask, mt.bit);
                    return (
                      <button
                        key={mt.key}
                        type="button"
                        disabled={!rowEditable || committing}
                        onClick={() => handleToggleCell(member.id, mt.bit)}
                        title={cellChanged ? `${mt.label} (chưa lưu — bấm Xác nhận)` : mt.label}
                        aria-label={`${member.fullName} - ${mt.label}: ${checked ? 'Có mặt' : 'Vắng'}${!rowEditable ? ' (Chỉ xem)' : ''}`}
                        aria-pressed={checked}
                        className={`min-h-[34px] px-1 sm:px-2 py-0.5 sm:py-1 flex items-center justify-center sm:justify-between gap-0.5 sm:gap-1 rounded-full text-center sm:text-left text-[0.725rem] sm:text-[0.6875rem] font-medium m3-transition min-w-0 ${
                          !rowEditable ? 'opacity-55 cursor-not-allowed' : 'active:scale-[0.96]'
                        } ${
                          checked
                            ? 'bg-m3-primary text-m3-on-primary'
                            : rowEditable
                            ? 'bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest'
                            : 'bg-m3-surface-high/60 text-m3-on-variant'
                        } ${cellChanged ? 'ring-2 ring-amber-500/80 ring-offset-1 ring-offset-m3-surface-lowest' : ''}`}
                      >
                        <span className="leading-tight truncate">
                          <span className="sm:hidden">{mt.shortLabel}</span>
                          <span className="hidden sm:inline">
                            {displayPrefs.shortMeetingLabels ? mt.shortLabel : mt.label}
                          </span>
                        </span>
                        {checked && <Check className="w-2.5 h-2.5 sm:w-3 sm:h-3 shrink-0 stroke-[2.75]" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Month Overview Matrix (select any week to jump directly into editing) */
        <div className="bg-m3-surface-low rounded-2xl overflow-hidden">
          <div className="px-4 py-3.5 border-b border-m3-outline-variant/60 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-2">
            <h3 className="text-sm font-semibold text-m3-on-surface">
              Tổng hợp điểm danh {formatMonthYearLabel(selectedYear, selectedMonth)}
            </h3>
            <span className="text-[0.65rem] sm:text-xs text-m3-on-variant">
              Nhấn vào tên tuần để điểm danh chi tiết
            </span>
          </div>
          <div className="w-full overflow-x-auto scroll-smooth-x">
            <table className="w-full border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-m3-surface border-b border-m3-outline-variant/60">
                  <th
                    className={`${
                      displayPrefs.stickyFirstCol
                        ? 'sticky left-0 z-10'
                        : ''
                    } bg-m3-surface text-left font-semibold ${
                      displayPrefs.compactMobile ? 'px-3 py-2.5 min-w-[140px]' : 'px-4 py-3 min-w-[155px] sm:min-w-[200px]'
                    } border-r border-m3-outline-variant/50 text-m3-on-surface`}
                  >
                    Họ và tên
                  </th>
                  {monthWeeks.map((w, idx) => (
                    <th
                      key={w.weekKey}
                      className="text-center px-1.5 sm:px-2 py-2 min-w-[108px] sm:min-w-[132px] border-r border-m3-outline-variant/40"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectWeekKey(w.weekKey);
                          setViewMode('week');
                        }}
                        className="min-h-[44px] inline-flex flex-col items-center justify-center rounded-2xl px-3 py-1 hover:bg-m3-primary-container/60 m3-transition"
                      >
                        <span className="text-xs font-semibold text-m3-primary whitespace-nowrap">
                          Tuần {idx + 1}
                        </span>
                        <span className="text-[0.6rem] sm:text-[0.6rem] font-mono tabular-nums text-m3-on-variant whitespace-nowrap leading-tight">
                          {formatDateVN(w.startDate)}
                        </span>
                        <span className="text-[0.6rem] sm:text-[0.6rem] font-mono tabular-nums text-m3-on-variant whitespace-nowrap leading-tight">
                          {formatDateVN(w.endDate)}
                        </span>
                      </button>
                    </th>
                  ))}
                  <th className="text-center font-semibold px-3 py-2.5 text-xs text-m3-on-surface min-w-[74px] sm:min-w-[80px]">
                    Tổng buổi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-m3-outline-variant/40">
                {filteredMembers.map((member) => {
                  let monthTotal = 0;
                  return (
                    <tr key={member.id} className="hover:bg-m3-surface/60 m3-transition">
                      <td
                        className={`${
                          displayPrefs.stickyFirstCol
                            ? 'sticky left-0 z-10'
                            : ''
                        } bg-m3-surface-low ${
                          displayPrefs.compactMobile ? 'px-3 py-2' : 'px-4 py-2.5'
                        } border-r border-m3-outline-variant/40`}
                      >
                        <div className="font-medium text-m3-on-surface whitespace-nowrap">
                          {member.fullName}
                        </div>
                        <div className="text-[0.65rem] sm:text-xs text-m3-on-variant">
                          {member.group} · {member.category}
                        </div>
                      </td>
                      {monthWeeks.map((w) => {
                        const cnt = countMeetings(attendance[w.weekKey]?.records[member.id]);
                        monthTotal += cnt;
                        return (
                          <td
                            key={w.weekKey}
                            className="text-center px-2 py-2.5 border-r border-m3-outline-variant/40 font-mono text-xs tabular-nums"
                          >
                            <span
                              className={
                                cnt >= 5
                                  ? 'font-semibold text-m3-primary'
                                  : cnt === 0
                                  ? 'text-m3-on-variant/40'
                                  : 'text-m3-on-surface'
                              }
                            >
                              {cnt}/7
                            </span>
                          </td>
                        );
                      })}
                      <td className="text-center px-3 py-2.5 font-mono text-xs font-semibold tabular-nums text-m3-primary">
                        {monthTotal}/{monthWeeks.length * 7}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Confirm modal before clearing an entire meeting column */}
      <ConfirmModal
        open={confirmClearOpen}
        title="Bỏ chọn hết hạng mục?"
        description={`Bạn sắp bỏ chọn "${bulkMeeting.label}" của ${checkedInBulkCount} thành viên trong danh sách đang lọc (${weekInfo.shortLabel}). Bạn vẫn có thể bấm Hoàn tác nếu thao tác nhầm.`}
        confirmLabel="Bỏ chọn hết"
        cancelLabel="Giữ lại"
        danger
        onConfirm={() => {
          setConfirmClearOpen(false);
          onBulkSetAttendance(selectedWeekKey, editableFilteredIds, bulkMeeting.bit, false);
        }}
        onCancel={() => setConfirmClearOpen(false)}
      />

      {/* Pending Attendance Confirmation Bar (Xác nhận & Lưu / Hoàn lại) */}
      {pendingCount > 0 && (
        <div
          role="region"
          aria-label="Xác nhận lưu điểm danh"
          className="print-hidden fixed bottom-[82px] md:bottom-6 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-1.5rem)] max-w-md"
        >
          <div className="flex items-center justify-between gap-2 rounded-full bg-m3-on-surface text-m3-surface-lowest pl-4 pr-2 py-2 shadow-xl">
            <span className="text-xs sm:text-sm font-medium truncate min-w-0">
              {pendingCount} người chưa lưu
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={committing}
                onClick={handleRevertPending}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-full bg-white/15 hover:bg-white/25 px-3 text-xs font-semibold text-white disabled:opacity-50 m3-transition whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 stroke-[2.2]" />
                <span>Hoàn lại</span>
              </button>
              <button
                type="button"
                disabled={committing}
                onClick={() => void handleConfirmPending()}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-full bg-m3-primary hover:bg-m3-primary-hover px-3.5 text-xs font-semibold text-m3-on-primary disabled:opacity-60 m3-transition whitespace-nowrap"
              >
                {committing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Check className="w-3.5 h-3.5 stroke-[2.75] shrink-0" />
                )}
                <span>{committing ? 'Đang lưu...' : 'Xác nhận'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Transient Floating Undo Bar in Mobile Thumb Zone */}
      {pendingCount === 0 && onUndoAttendance && showUndoBar && lastAction && undoCount > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="print-hidden fixed bottom-[82px] md:bottom-6 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-1.5rem)] max-w-md"
        >
          <div className="flex items-center justify-between gap-2.5 rounded-full bg-m3-on-surface text-m3-surface-lowest pl-4 pr-2 py-2 shadow-lg">
            <span className="text-xs sm:text-sm truncate min-w-0">
              {lastAction.label}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => void handleUndo()}
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-full bg-m3-primary-container px-3.5 text-xs font-semibold text-m3-on-primary-container hover:brightness-95 m3-transition whitespace-nowrap"
              >
                <Undo2 className="w-3.5 h-3.5 stroke-[2.2]" />
                <span>Hoàn tác</span>
              </button>
              <button
                type="button"
                onClick={() => setShowUndoBar(false)}
                aria-label="Đóng thanh hoàn tác"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full opacity-75 hover:opacity-100 m3-transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
      <FloatingQuickSearch
        query={searchQuery}
        onChangeQuery={setSearchQuery}
        matchCount={filteredMembers.length}
        placeholder="Tìm nhanh họ tên..."
      />
    </div>
  );
};
