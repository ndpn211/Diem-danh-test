import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eraser,
  Lock,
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
import { compareMembersByNameAZ } from '../utils/sort';
import { ConfirmModal } from './ConfirmModal';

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
  const hasInitializedFilterRef = useRef<boolean>(roleReady);
  const lastUserKeyRef = useRef<string>(userKey);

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

  const assignedGroupsKey = assignedGroups.join('|');
  useEffect(() => {
    if (isLeader && assignedGroups.length > 0) {
      setGroupFilter(assignedGroups[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLeader, assignedGroupsKey]);

  const weekInfo = getWeekInfoFromKey(selectedWeekKey);
  const weekDoc = attendance[selectedWeekKey];
  const monthWeeks = useMemo(
    () => getWeeksInMonth(selectedYear, selectedMonth),
    [selectedYear, selectedMonth]
  );

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members
      .filter((m) => {
        if (!m.isActive) return false;
        if (groupFilter !== 'ALL' && m.group !== groupFilter) return false;
        if (q && !m.fullName.toLowerCase().includes(q) && !m.category.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort(compareMembersByNameAZ);
  }, [members, groupFilter, searchQuery]);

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
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3">
          {/* Segmented mode toggle & date picker */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full lg:w-auto">
            <div className="grid grid-cols-2 sm:inline-flex items-center p-1 bg-slate-100 rounded-lg shrink-0 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setViewMode('week')}
                className={`min-h-[38px] px-3.5 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'week'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Theo tuần
              </button>
              <button
                type="button"
                onClick={() => setViewMode('month')}
                className={`min-h-[38px] px-3.5 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'month'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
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
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors shrink-0"
                  aria-label="Tuần trước"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <div className="min-h-[40px] flex-1 min-w-0 sm:flex-none flex items-center justify-center px-2.5 sm:px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs sm:text-sm font-medium text-slate-900 tabular-nums truncate">
                  {weekInfo.label}
                </div>
                <button
                  type="button"
                  onClick={() => onSelectWeekKey(shiftWeekKey(selectedWeekKey, 1))}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors shrink-0"
                  aria-label="Tuần sau"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 min-w-0 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => onSelectMonth(selectedMonth === 1 ? 12 : selectedMonth - 1)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors shrink-0"
                  aria-label="Tháng trước"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <div className="min-h-[40px] flex-1 min-w-0 sm:flex-none flex items-center justify-center px-3 sm:px-4 rounded-lg border border-slate-200 bg-slate-50 text-xs sm:text-sm font-medium text-slate-900 tabular-nums whitespace-nowrap">
                  {formatMonthYearLabel(selectedYear, selectedMonth)}
                </div>
                <button
                  type="button"
                  onClick={() => onSelectMonth(selectedMonth === 12 ? 1 : selectedMonth + 1)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors shrink-0"
                  aria-label="Tháng sau"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* Search & Group filter */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full lg:w-auto">
            <div className="relative flex-1 min-w-0 sm:w-56">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm họ tên..."
                className="w-full min-h-[40px] rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
              />
            </div>
            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="w-full sm:w-auto min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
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

        {/* Bulk quick attendance row (only in week mode and not viewer) */}
        {viewMode === 'week' && !isViewer && (
          <div className="pt-3 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
                Nhanh:
              </span>
              <select
                value={bulkMeetingKey}
                disabled={!hasAnyEditable}
                onChange={(e) => setBulkMeetingKey(e.target.value as MeetingKey)}
                aria-label="Chọn hạng mục điểm danh nhanh"
                className="min-h-[38px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-800 disabled:opacity-50 disabled:cursor-not-allowed focus:border-[#1E3A5F] focus:outline-none"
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
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3 text-xs font-medium text-white hover:bg-[#162C49] disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
              >
                <CheckCheck className="w-3.5 h-3.5 shrink-0" />
                <span>Có mặt tất cả</span>
              </button>
              <button
                type="button"
                disabled={!hasAnyEditable || checkedInBulkCount === 0}
                onClick={() => setConfirmClearOpen(true)}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-red-50 hover:text-red-700 hover:border-red-200 disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-white disabled:hover:text-slate-700 disabled:hover:border-slate-200 transition-colors whitespace-nowrap"
              >
                <Eraser className="w-3.5 h-3.5 shrink-0" />
                <span>Bỏ chọn hết</span>
              </button>
            </div>
            <div className="flex items-center gap-2 flex-wrap self-start lg:self-auto">
              {onUndoAttendance && (
                <button
                  type="button"
                  disabled={undoCount === 0}
                  onClick={() => void handleUndo()}
                  title={lastAction ? `Hoàn tác: ${lastAction.label} (Ctrl+Z)` : 'Chưa có thao tác để hoàn tác'}
                  className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                    undoCount > 0
                      ? 'border-[#1E3A5F]/35 bg-[#1E3A5F]/5 text-[#1E3A5F] hover:bg-[#1E3A5F]/10'
                      : 'border-slate-200 bg-white text-slate-400 cursor-not-allowed'
                  }`}
                >
                  <Undo2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Hoàn tác</span>
                  {undoCount > 0 && (
                    <span className="tabular-nums text-[11px] font-semibold">
                      ({undoCount})
                    </span>
                  )}
                </button>
              )}
              <button
                type="button"
                disabled={!hasAnyEditable}
                onClick={() => onCopyPreviousWeek(selectedWeekKey)}
                className="min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span>Chép tuần trước</span>
              </button>
            </div>
          </div>
        )}

        {isViewer && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <Lock className="w-3.5 h-3.5 shrink-0 text-amber-700" />
            <span>
              <strong>Chỉ xem</strong> — Tài khoản của bạn chỉ có quyền xem dữ liệu, không thể chỉnh sửa điểm danh.
            </span>
          </div>
        )}

        {isLeader && hasAnyReadOnly && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <Lock className="w-3.5 h-3.5 shrink-0 text-amber-700" />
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

        {/* Group filter quick summary (unboxed metadata) */}
        <div className="flex items-center gap-2 text-xs text-slate-500 flex-wrap">
          <Users className="w-3.5 h-3.5 text-slate-400" />
          <span className="tabular-nums font-medium text-slate-700">
            {filteredMembers.length} thành viên
          </span>
          {viewMode === 'week' && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                Bàn-Chúa:{' '}
                <strong className="text-[#1E3A8A] tabular-nums">
                  {meetingTotals.lordsTable}/{filteredMembers.length}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Đọc NCSS:{' '}
                <strong className="text-slate-800 tabular-nums">
                  {meetingTotals.lifeStudy}/{filteredMembers.length}
                </strong>
              </span>
            </>
          )}
        </div>
      </div>

      {/* Empty state */}
      {filteredMembers.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <p className="text-sm font-medium text-slate-700">
            Chưa có thành viên nào phù hợp bộ lọc.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Hãy thử đổi Tổ lọc, xóa từ khóa tìm kiếm hoặc thêm thành viên mới ở tab Thành viên.
          </p>
        </div>
      ) : viewMode === 'week' ? (
        <>
          {/* Desktop Crisp High-Density Matrix Table */}
          <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="scroll-smooth-x">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-700">
                    <th
                      className={`${
                        displayPrefs.stickyFirstCol ? 'sticky left-0 z-10' : ''
                      } bg-slate-50 text-left font-semibold px-3 py-3 w-12 border-r border-slate-200`}
                    >
                      STT
                    </th>
                    <th
                      className={`${
                        displayPrefs.stickyFirstCol ? 'sticky left-12 z-10' : ''
                      } bg-slate-50 text-left font-semibold px-4 py-3 min-w-[210px] border-r border-slate-200`}
                    >
                      Họ và tên
                    </th>
                    {MEETINGS.map((mt) => (
                      <th
                        key={mt.key}
                        className="text-center font-semibold px-2 py-2.5 min-w-[96px] border-r border-slate-200 last:border-r-0"
                      >
                        <div className="text-xs leading-tight">
                          {displayPrefs.shortMeetingLabels ? mt.shortLabel : mt.label}
                        </div>
                        <div className="mt-0.5 text-[11px] font-mono font-normal tabular-nums text-[#1E3A8A]">
                          {meetingTotals[mt.key]}/{filteredMembers.length}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredMembers.map((member, idx) => {
                    const mask = weekDoc?.records[member.id] ?? 0;
                    const cellPy = displayPrefs.compactMobile ? 'py-1.5' : 'py-2.5';
                    const rowEditable = canEditGroup(member.group);
                    const isHighlighted = highlightedIds.has(member.id);
                    const stickyCellBg = isHighlighted
                      ? 'bg-sky-50'
                      : rowEditable
                      ? 'bg-white'
                      : 'bg-slate-50/90';
                    return (
                      <tr
                        key={member.id}
                        className={`transition-colors duration-300 ${
                          isHighlighted
                            ? 'bg-sky-50/80'
                            : rowEditable
                            ? 'hover:bg-slate-50/80'
                            : 'bg-slate-50/40'
                        }`}
                      >
                        <td
                          className={`${
                            displayPrefs.stickyFirstCol ? 'sticky left-0 z-10' : ''
                          } ${stickyCellBg} transition-colors duration-300 px-3 ${cellPy} text-xs font-mono tabular-nums text-slate-500 border-r border-slate-200`}
                        >
                          {idx + 1}
                        </td>
                        <td
                          className={`${
                            displayPrefs.stickyFirstCol ? 'sticky left-12 z-10' : ''
                          } ${stickyCellBg} transition-colors duration-300 px-4 ${cellPy} border-r border-slate-200`}
                        >
                          <div className="font-medium text-slate-900 whitespace-nowrap flex items-center gap-1.5">
                            <span>{member.fullName}</span>
                            {!rowEditable && (
                              <span
                                className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-amber-700"
                                title="Chỉ xem"
                              >
                                <Lock className="w-3 h-3" />
                                <span>Chỉ xem</span>
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500">
                            {member.group} · {member.category}
                          </div>
                        </td>
                        {MEETINGS.map((mt) => {
                          const checked = isAttending(mask, mt.bit);
                          return (
                            <td
                              key={mt.key}
                              className="p-0 text-center border-r border-slate-200 last:border-r-0"
                            >
                              <button
                                type="button"
                                disabled={!rowEditable}
                                onClick={() => onToggleAttendance(selectedWeekKey, member.id, mt.bit)}
                                aria-label={`${member.fullName} - ${mt.label}: ${checked ? 'Có mặt' : 'Vắng'}${!rowEditable ? ' (Chỉ xem)' : ''}`}
                                aria-pressed={checked}
                                className={`w-full min-h-[48px] flex items-center justify-center transition-colors ${
                                  rowEditable
                                    ? 'hover:bg-slate-100/70'
                                    : 'opacity-50 cursor-not-allowed'
                                }`}
                              >
                                <span
                                  className={`h-7 w-7 rounded-md flex items-center justify-center border transition-all ${
                                    checked
                                      ? 'bg-[#1E3A5F] border-[#1E3A5F] text-white'
                                      : rowEditable
                                      ? 'bg-white border-slate-300 text-transparent hover:border-[#1E3A5F]/60'
                                      : 'bg-slate-100 border-slate-200 text-transparent'
                                  }`}
                                >
                                  <Check className="w-4 h-4 stroke-[2.5]" />
                                </span>
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Touch-First Cards (Full Name Always Visible!) */}
          <div className={`md:hidden ${displayPrefs.compactMobile ? 'space-y-2' : 'space-y-2.5'}`}>
            {filteredMembers.map((member, idx) => {
              const mask = weekDoc?.records[member.id] ?? 0;
              const rowEditable = canEditGroup(member.group);
              const isHighlighted = highlightedIds.has(member.id);
              return (
                <div
                  key={member.id}
                  className={`border rounded-xl transition-colors duration-300 ${
                    isHighlighted
                      ? 'bg-sky-50/80 border-sky-300 ring-1 ring-sky-200'
                      : rowEditable
                      ? 'bg-white border-slate-200'
                      : 'bg-slate-50/70 border-slate-200'
                  } ${displayPrefs.compactMobile ? 'p-2.5 space-y-2' : 'p-3.5 space-y-3'}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-base font-semibold text-slate-900 leading-snug">
                        <span className="text-slate-400 font-mono text-xs mr-1.5 tabular-nums">
                          {idx + 1}.
                        </span>
                        {member.fullName}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 flex items-center gap-1.5 flex-wrap">
                        <span>
                          {member.group} · {member.category}
                        </span>
                        {!rowEditable && (
                          <span className="inline-flex items-center gap-0.5 font-medium text-amber-700">
                            <Lock className="w-3 h-3" />
                            <span>Chỉ xem</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div
                    className={`grid grid-cols-2 ${
                      displayPrefs.compactMobile ? 'gap-1' : 'gap-1.5'
                    }`}
                  >
                    {MEETINGS.map((mt) => {
                      const checked = isAttending(mask, mt.bit);
                      return (
                        <button
                          key={mt.key}
                          type="button"
                          disabled={!rowEditable}
                          onClick={() => onToggleAttendance(selectedWeekKey, member.id, mt.bit)}
                          aria-pressed={checked}
                          className={`${
                            displayPrefs.compactMobile
                              ? 'min-h-[44px] px-2.5 py-1.5'
                              : 'min-h-[44px] px-3 py-2'
                          } flex items-center justify-between gap-1.5 rounded-lg border text-left text-xs font-medium transition-colors ${
                            !rowEditable ? 'opacity-55 cursor-not-allowed' : ''
                          } ${
                            checked
                              ? 'bg-[#1E3A5F] border-[#1E3A5F] text-white'
                              : 'bg-slate-50 border-slate-200 text-slate-700 active:bg-slate-100'
                          }`}
                        >
                          <span className="leading-tight">
                            {displayPrefs.shortMeetingLabels ? mt.shortLabel : mt.label}
                          </span>
                          {checked && <Check className="w-4 h-4 shrink-0 stroke-[2.5]" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        /* Month Overview Matrix (select any week to jump directly into editing) */
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-3.5 sm:px-4 py-3 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Tổng hợp điểm danh {formatMonthYearLabel(selectedYear, selectedMonth)}
            </h3>
            <span className="text-[11.5px] sm:text-xs text-slate-500">
              Nhấn vào tên tuần để điểm danh chi tiết
            </span>
          </div>
          <div className="w-full overflow-x-auto scroll-smooth-x">
            <table className="w-full border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th
                    className={`${
                      displayPrefs.stickyFirstCol
                        ? 'sticky left-0 z-10 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.12)]'
                        : ''
                    } bg-slate-50 text-left font-semibold ${
                      displayPrefs.compactMobile ? 'px-2.5 py-2 min-w-[140px]' : 'px-3 sm:px-4 py-2.5 sm:py-3 min-w-[155px] sm:min-w-[200px]'
                    } border-r border-slate-200 text-slate-700`}
                  >
                    Họ và tên
                  </th>
                  {monthWeeks.map((w, idx) => (
                    <th
                      key={w.weekKey}
                      className="text-center px-1.5 sm:px-2 py-2 min-w-[108px] sm:min-w-[132px] border-r border-slate-200"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectWeekKey(w.weekKey);
                          setViewMode('week');
                        }}
                        className="min-h-[44px] inline-flex flex-col items-center justify-center rounded-md px-2 py-1 hover:bg-slate-200/70 transition-colors"
                      >
                        <span className="text-xs font-semibold text-[#1E3A5F] whitespace-nowrap">
                          Tuần {idx + 1}
                        </span>
                        <span className="text-[10px] sm:text-[10.5px] font-mono tabular-nums text-slate-500 whitespace-nowrap leading-tight">
                          {formatDateVN(w.startDate)}
                        </span>
                        <span className="text-[10px] sm:text-[10.5px] font-mono tabular-nums text-slate-500 whitespace-nowrap leading-tight">
                          {formatDateVN(w.endDate)}
                        </span>
                      </button>
                    </th>
                  ))}
                  <th className="text-center font-semibold px-2.5 sm:px-3 py-2.5 text-xs text-slate-700 min-w-[74px] sm:min-w-[80px]">
                    Tổng buổi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredMembers.map((member) => {
                  let monthTotal = 0;
                  return (
                    <tr key={member.id} className="hover:bg-slate-50/70">
                      <td
                        className={`${
                          displayPrefs.stickyFirstCol
                            ? 'sticky left-0 z-10 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.08)]'
                            : ''
                        } bg-white ${
                          displayPrefs.compactMobile ? 'px-2.5 py-1.5' : 'px-3 sm:px-4 py-2 sm:py-2.5'
                        } border-r border-slate-200`}
                      >
                        <div className="font-medium text-slate-900 whitespace-nowrap">
                          {member.fullName}
                        </div>
                        <div className="text-[11px] sm:text-xs text-slate-500">
                          {member.group} · {member.category}
                        </div>
                      </td>
                      {monthWeeks.map((w) => {
                        const cnt = countMeetings(attendance[w.weekKey]?.records[member.id]);
                        monthTotal += cnt;
                        return (
                          <td
                            key={w.weekKey}
                            className="text-center px-2 py-2.5 border-r border-slate-200 font-mono text-xs tabular-nums"
                          >
                            <span
                              className={
                                cnt >= 5
                                  ? 'font-semibold text-emerald-700'
                                  : cnt === 0
                                  ? 'text-slate-300'
                                  : 'text-slate-700'
                              }
                            >
                              {cnt}/7
                            </span>
                          </td>
                        );
                      })}
                      <td className="text-center px-3 py-2.5 font-mono text-xs font-semibold tabular-nums text-[#1E3A8A]">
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

      {/* Transient Floating Undo Bar in Mobile Thumb Zone */}
      {onUndoAttendance && showUndoBar && lastAction && undoCount > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="print-hidden fixed bottom-[74px] md:bottom-6 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-1.5rem)] max-w-md"
        >
          <div className="flex items-center justify-between gap-2.5 rounded-xl bg-slate-900 text-white px-3.5 py-2.5 shadow-xl border border-slate-700/80">
            <span className="text-xs sm:text-sm text-slate-100 truncate min-w-0">
              {lastAction.label}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => void handleUndo()}
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-white px-3 text-xs font-semibold text-[#1E3A5F] hover:bg-slate-100 active:bg-slate-200 transition-colors whitespace-nowrap"
              >
                <Undo2 className="w-3.5 h-3.5 stroke-[2.2]" />
                <span>Hoàn tác</span>
              </button>
              <button
                type="button"
                onClick={() => setShowUndoBar(false)}
                aria-label="Đóng thanh hoàn tác"
                className="min-h-[36px] min-w-[32px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
