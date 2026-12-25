import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Droplets,
  ListChecks,
  Loader2,
  Lock,
  RotateCcw,
  Search,
  Undo2,
  X,
  XCircle,
} from 'lucide-react';
import {
  AttendanceWeekDoc,
  countMeetings,
  isAttending,
  MeetingKey,
  MEETINGS,
  Member,
  TargetYearDoc,
} from '../types';
import {
  formatDateVN,
  formatMonthYearLabel,
  getWeekInfoFromKey,
  getWeeksInMonth,
  shiftWeekKey,
} from '../utils/dates';
import { DisplayPreferences } from '../hooks/useDisplayPrefs';
import { useBackButton } from '../hooks/useBackButton';
import type { AttendanceHistoryEntry } from '../hooks/useAppData';
import {
  compareGroupsNatural,
  compareMembersByGroupThenNameAZ,
} from '../utils/sort';
import { BaptismCheckinModal } from './BaptismCheckinModal';
import { FloatingQuickSearch } from './FloatingQuickSearch';
import { MeetingCheckinModal } from './MeetingCheckinModal';
import { computeYearRosterLedger, getMemberStatusForMonth, makeMonthKey } from '../utils/memberTurnover';
import { extractBaptismYear } from '../utils/baptismMatch';

/** 5 core meetings shown in the monthly member detail popup (excludes NTT & NCSS). */
const CORE_FIVE_MEETING_SPECS: { key: MeetingKey; label: string; bit: number }[] = [
  { key: 'gospel', label: 'Phúc âm', bit: 2 },
  { key: 'prayer', label: 'Cầu nguyện', bit: 1 },
  { key: 'homeMeeting', label: 'Tư gia', bit: 4 },
  { key: 'smallGroup', label: 'Tổ nhỏ', bit: 8 },
  { key: 'lordsTable', label: 'Bàn Chúa', bit: 16 },
];

const MEETING_ABBR: Partial<Record<MeetingKey, string>> = {
  gospel: 'PA',
  prayer: 'CN',
  homeMeeting: 'TG',
  smallGroup: 'TN',
  lordsTable: 'BC',
};

function countCoreFiveMeetings(mask: number | undefined): number {
  const m = mask ?? 0;
  let count = 0;
  for (const item of CORE_FIVE_MEETING_SPECS) {
    if (isAttending(m, item.bit)) count += 1;
  }
  return count;
}

interface AttendanceTabProps {
  members: Member[];
  groups: string[];
  attendance: Record<string, AttendanceWeekDoc>;
  targets?: Record<number, TargetYearDoc>;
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
  onSaveMember?: (member: Member, isNew: boolean) => Promise<void>;
}

export const AttendanceTab: React.FC<AttendanceTabProps> = ({
  members,
  groups,
  attendance,
  targets = {},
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
  onSaveMember,
}) => {
  const [viewMode, setViewMode] = useState<'week' | 'month' | 'year'>('week');
  const [viewYear, setViewYear] = useState<number>(selectedYear);
  useEffect(() => {
    setViewYear(selectedYear);
  }, [selectedYear]);
  const [groupFilter, setGroupFilter] = useState<string>(() =>
    roleReady && isLeader && assignedGroups.length > 0 ? assignedGroups[0] : 'ALL'
  );
  const [pendingChanges, setPendingChanges] = useState<Record<string, number>>({});
  const [committing, setCommitting] = useState(false);
  const [showMonthDetail, setShowMonthDetail] = useState(false);
  const [activeMeeting, setActiveMeeting] = useState<(typeof MEETINGS)[number] | null>(null);
  const [baptismModalOpen, setBaptismModalOpen] = useState(false);
  const [detailModal, setDetailModal] = useState<{ member: Member; weekKey: string } | null>(null);
  useBackButton(Boolean(detailModal), () => setDetailModal(null));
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

  const activeMonthMembers = useMemo(() => {
    return members
      .filter((m) => getMemberStatusForMonth(m, activeMonthKey) !== 'left')
      .sort(compareMembersByGroupThenNameAZ);
  }, [members, activeMonthKey]);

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

  const weeklyTargetPills = useMemo(() => {
    const yearDoc = targets[weekInfo.year];
    const weeksCount = getWeeksInMonth(weekInfo.year, weekInfo.month).length || 4;
    const pills: {
      key: MeetingKey;
      label: string;
      shortLabel: string;
      actual: number;
      target: number;
      source: string;
    }[] = [];

    for (const mt of MEETINGS) {
      const pair =
        groupFilter !== 'ALL'
          ? yearDoc?.groupTargets?.[groupFilter]?.[mt.key]
          : yearDoc?.items?.[mt.key];
      if (!pair) continue;

      let targetVal = 0;
      let source = '';
      if (typeof pair.weekly === 'number' && pair.weekly > 0) {
        targetVal = Math.round(pair.weekly);
        source = 'mục tiêu tuần';
      } else if (typeof pair.monthly === 'number' && pair.monthly > 0) {
        targetVal = Math.round(pair.monthly / weeksCount);
        source = `suy từ mục tiêu tháng (${pair.monthly}/${weeksCount} tuần)`;
      } else if (typeof pair.annual === 'number' && pair.annual > 0) {
        targetVal = Math.round(pair.annual / 52);
        source = `suy từ mục tiêu năm (${pair.annual}/52 tuần)`;
      }

      if (targetVal > 0) {
        pills.push({
          key: mt.key,
          label: mt.label,
          shortLabel: mt.key === 'prayer' ? 'Cầu nguyện' : mt.shortLabel,
          actual: meetingTotals[mt.key] ?? 0,
          target: targetVal,
          source,
        });
      }
    }

    return pills;
  }, [targets, weekInfo.year, weekInfo.month, groupFilter, meetingTotals]);

  const availableYears = useMemo(() => {
    const yrs = new Set<number>([2024, 2025, 2026, selectedYear, viewYear]);
    Object.values(attendance).forEach((doc) => {
      if (doc && typeof doc.year === 'number' && doc.year >= 2020 && doc.year <= 2040) {
        yrs.add(doc.year);
      }
    });
    members.forEach((m) => {
      const y = Number(extractBaptismYear(m.baptismDate));
      if (y >= 2020 && y <= 2040) yrs.add(y);
    });
    return Array.from(yrs).sort((a, b) => a - b);
  }, [attendance, members, selectedYear, viewYear]);

  const ledgerScopedMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members.filter((m) => {
      if (groupFilter !== 'ALL' && m.group !== groupFilter) return false;
      if (q && !m.fullName.toLowerCase().includes(q) && !m.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [members, groupFilter, searchQuery]);

  const yearLedger = useMemo(
    () =>
      computeYearRosterLedger({
        members: ledgerScopedMembers,
        attendance,
        year: viewYear,
      }),
    [ledgerScopedMembers, attendance, viewYear]
  );

  const yearSummary = useMemo(() => {
    const yrStr = String(viewYear);
    const months = Array.from({ length: 12 }, (_, i) => ({
      month: i + 1,
      weeksCount: 0,
      coreFiveTotal: 0,
      baptizedMembers: [] as Member[],
    }));

    const memberIds = new Set(filteredMembers.map((m) => m.id));
    Object.values(attendance).forEach((doc) => {
      if (!doc || doc.year !== viewYear) return;
      const bucket = months[doc.month - 1];
      if (!bucket) return;
      let weekHasAny = false;
      Object.entries(doc.records || {}).forEach(([mid, mask]) => {
        if (!memberIds.has(mid)) return;
        const cnt = countCoreFiveMeetings(mask);
        if (cnt > 0) {
          bucket.coreFiveTotal += cnt;
          weekHasAny = true;
        }
      });
      if (weekHasAny || Object.keys(doc.records || {}).length > 0) {
        bucket.weeksCount += 1;
      }
    });

    const baptizedInYear: Member[] = [];
    for (const m of filteredMembers) {
      if (extractBaptismYear(m.baptismDate) !== yrStr) continue;
      baptizedInYear.push(m);
      const raw = String(m.baptismDate || '').trim();
      const iso = raw.match(/^(\d{4})-(\d{1,2})/);
      if (iso) {
        const mm = Number(iso[2]);
        if (mm >= 1 && mm <= 12) {
          months[mm - 1].baptizedMembers.push(m);
        }
      }
    }

    const totalWeeks = months.reduce((s, m) => s + m.weeksCount, 0);
    const totalCoreFive = months.reduce((s, m) => s + m.coreFiveTotal, 0);
    return { months, totalWeeks, totalCoreFive, baptizedInYear };
  }, [attendance, filteredMembers, viewYear]);

  return (
    <div className="space-y-2.5 sm:space-y-4 min-w-0 max-w-full overflow-x-clip">
      {/* Toolbar: Mode Tuần/Tháng/Năm + Date picker */}
      <div className="bg-m3-surface-low rounded-xl sm:rounded-2xl p-2 sm:p-4 space-y-2 sm:space-y-3 border border-m3-outline-variant/40 m3-transition min-w-0 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 sm:pb-2.5 border-b border-m3-outline-variant/40 min-w-0 max-w-full">
          {/* Tuần/Tháng/Năm toggle */}
          <div className="inline-flex flex-row flex-nowrap items-center p-1 bg-m3-surface-high rounded-full gap-0.5 shrink-0 w-fit max-w-full overflow-x-auto">
            <button
              type="button"
              onClick={() => setViewMode('week')}
              className={`whitespace-nowrap shrink-0 min-h-[32px] px-3 md:px-3.5 py-1.5 text-sm font-medium rounded-full m3-transition ${
                viewMode === 'week'
                  ? 'bg-m3-primary-container text-m3-on-primary-container font-semibold'
                  : 'text-m3-on-variant hover:text-m3-on-surface'
              }`}
            >
              <span className="sm:hidden">Tuần</span>
              <span className="hidden sm:inline">Theo tuần</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('month')}
              className={`whitespace-nowrap shrink-0 min-h-[32px] px-3 md:px-3.5 py-1.5 text-sm font-medium rounded-full m3-transition ${
                viewMode === 'month'
                  ? 'bg-m3-primary-container text-m3-on-primary-container font-semibold'
                  : 'text-m3-on-variant hover:text-m3-on-surface'
              }`}
            >
              <span className="sm:hidden">Tháng</span>
              <span className="hidden sm:inline">Theo tháng</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('year')}
              className={`whitespace-nowrap shrink-0 min-h-[32px] px-3 md:px-3.5 py-1.5 text-sm font-medium rounded-full m3-transition ${
                viewMode === 'year'
                  ? 'bg-m3-primary-container text-m3-on-primary-container font-semibold'
                  : 'text-m3-on-variant hover:text-m3-on-surface'
              }`}
            >
              <span className="sm:hidden">Năm</span>
              <span className="hidden sm:inline">Theo năm</span>
            </button>
          </div>

          {/* Week / Month / Year stepper */}
          {viewMode === 'week' ? (
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0 max-w-full">
              <div className="inline-flex items-center rounded-full bg-m3-surface-high p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const prevYear = weekInfo.month === 1 ? weekInfo.year - 1 : weekInfo.year;
                    const prevMonth = weekInfo.month === 1 ? 12 : weekInfo.month - 1;
                    onSelectMonth(prevMonth);
                    const monthWeeks = getWeeksInMonth(prevYear, prevMonth);
                    if (monthWeeks.length > 0) {
                      onSelectWeekKey(monthWeeks[0].weekKey);
                    }
                  }}
                  className="h-6 w-6 inline-flex items-center justify-center rounded-full text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 m3-transition shrink-0"
                  aria-label="Tháng trước"
                >
                  <ChevronLeft className="w-3 h-3" />
                </button>
                <span className="px-1.5 text-[0.6875rem] font-semibold text-m3-on-surface tabular-nums whitespace-nowrap select-none">
                  T{weekInfo.month}/{weekInfo.year}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const nextYear = weekInfo.month === 12 ? weekInfo.year + 1 : weekInfo.year;
                    const nextMonth = weekInfo.month === 12 ? 1 : weekInfo.month + 1;
                    onSelectMonth(nextMonth);
                    const monthWeeks = getWeeksInMonth(nextYear, nextMonth);
                    if (monthWeeks.length > 0) {
                      onSelectWeekKey(monthWeeks[0].weekKey);
                    }
                  }}
                  className="h-6 w-6 inline-flex items-center justify-center rounded-full text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 m3-transition shrink-0"
                  aria-label="Tháng sau"
                >
                  <ChevronRight className="w-3 h-3" />
                </button>
              </div>

              <div className="flex items-center gap-1 min-w-0 flex-1 lg:flex-none">
                <button
                  type="button"
                  onClick={() => onSelectWeekKey(shiftWeekKey(selectedWeekKey, -1))}
                  className="h-7 w-7 flex items-center justify-center rounded-full bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest m3-transition shrink-0"
                  aria-label="Tuần trước"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <div className="min-h-[28px] flex-1 min-w-0 lg:flex-none flex items-center justify-center px-2 py-0.5 rounded-2xl sm:rounded-full bg-m3-surface text-[clamp(0.65rem,2.6vw,0.75rem)] font-medium text-m3-on-surface tabular-nums text-center leading-tight break-words sm:whitespace-nowrap">
                  {(() => {
                    const fmt = (d: Date) =>
                      `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getFullYear()).slice(-2)}`;
                    return `${fmt(weekInfo.startDate)} – ${fmt(weekInfo.endDate)}`;
                  })()}
                </div>
                <button
                  type="button"
                  onClick={() => onSelectWeekKey(shiftWeekKey(selectedWeekKey, 1))}
                  className="h-7 w-7 flex items-center justify-center rounded-full bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest m3-transition shrink-0"
                  aria-label="Tuần sau"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : viewMode === 'month' ? (
            <div className="flex items-center gap-1.5 min-w-0 w-full lg:w-auto">
              <button
                type="button"
                onClick={() => onSelectMonth(selectedMonth === 1 ? 12 : selectedMonth - 1)}
                className="min-h-[30px] min-w-[30px] sm:min-h-[32px] sm:min-w-[32px] flex items-center justify-center rounded-full bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest m3-transition shrink-0"
                aria-label="Tháng trước"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <div className="min-h-[30px] sm:min-h-[32px] flex-1 min-w-0 lg:flex-none flex items-center justify-center px-2.5 py-0.5 rounded-2xl sm:rounded-full bg-m3-surface text-[clamp(0.65rem,2.6vw,0.75rem)] font-medium text-m3-on-surface tabular-nums text-center leading-tight break-words sm:whitespace-nowrap select-none">
                {formatMonthYearLabel(selectedYear, selectedMonth)}
              </div>
              <button
                type="button"
                onClick={() => onSelectMonth(selectedMonth === 12 ? 1 : selectedMonth + 1)}
                className="min-h-[30px] min-w-[30px] sm:min-h-[32px] sm:min-w-[32px] flex items-center justify-center rounded-full bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest m3-transition shrink-0"
                aria-label="Tháng sau"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 flex-wrap">
              <div className="inline-flex items-center rounded-full bg-m3-surface-high p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setViewYear((y) => y - 1)}
                  className="h-7 w-7 flex items-center justify-center rounded-full text-m3-on-surface hover:bg-m3-surface-highest m3-transition"
                  aria-label="Năm trước"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="px-2.5 text-xs font-semibold tabular-nums text-m3-on-surface select-none">
                  Năm {viewYear}
                </span>
                <button
                  type="button"
                  onClick={() => setViewYear((y) => y + 1)}
                  className="h-7 w-7 flex items-center justify-center rounded-full text-m3-on-surface hover:bg-m3-surface-highest m3-transition"
                  aria-label="Năm sau"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                {availableYears.map((yr) => (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => setViewYear(yr)}
                    className={`min-h-[28px] px-2.5 rounded-full text-[0.6875rem] font-semibold tabular-nums m3-transition whitespace-nowrap ${
                      yr === viewYear
                        ? 'bg-m3-primary-container text-m3-on-primary-container'
                        : 'bg-m3-surface text-m3-on-variant hover:bg-m3-surface-high hover:text-m3-on-surface'
                    }`}
                  >
                    {yr}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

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
      </div>

      {viewMode === 'week' && weeklyTargetPills.length > 0 && (
        <div className="space-y-1 min-w-0 max-w-full">
          <div className="flex flex-wrap items-center gap-1 sm:gap-1.5 min-w-0 max-w-full">
            {weeklyTargetPills.map((pill) => {
              const met = pill.actual >= pill.target;
              const scopeText =
                groupFilter !== 'ALL' ? `tổ ${groupFilter}` : 'toàn phòng nhóm';
              return (
                <span
                  key={pill.key}
                  className={`inline-flex flex-wrap items-center gap-x-1 rounded-full px-2 sm:px-2.5 py-0.5 text-[clamp(0.625rem,2.6vw,0.7rem)] font-semibold tabular-nums border max-w-full [overflow-wrap:anywhere] ${
                    met
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800/70'
                      : 'bg-m3-surface-low text-m3-on-surface border-m3-outline-variant/60'
                  }`}
                  title={`${pill.label} (${scopeText}) — Tuần ${weekInfo.label}: đạt được ${pill.actual} / mục tiêu ${pill.target} (nguồn: ${pill.source}).`}
                >
                  <span className="text-m3-on-variant font-medium">{pill.shortLabel}:</span>
                  <span className="inline-flex items-center">
                    <strong className="font-bold text-m3-on-surface tabular-nums">
                      {pill.actual}
                    </strong>
                    <span className="text-m3-on-variant/60">/</span>
                    <span className="font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                      {pill.target}
                    </span>
                  </span>
                </span>
              );
            })}
          </div>
          <p className="text-[clamp(0.625rem,2.4vw,0.6875rem)] text-m3-on-variant/80 leading-snug px-0.5 break-words min-w-0">
            Ghi chú: Đây là{' '}
            <span className="font-semibold text-m3-on-surface">số đạt được</span>{' '}
            so với{' '}
            <span className="font-semibold text-amber-600 dark:text-amber-400">
              mục tiêu tuần
            </span>
            {groupFilter !== 'ALL' ? ` · Đang lọc theo tổ ${groupFilter}.` : ''}
          </p>
        </div>
      )}

      {/* Empty state */}
      {filteredMembers.length === 0 ? (
        <div className="bg-m3-surface-low rounded-xl sm:rounded-2xl p-6 sm:p-10 text-center">
          <p className="text-sm font-medium text-m3-on-surface">
            Chưa có thành viên nào phù hợp bộ lọc.
          </p>
          <p className="mt-1 text-xs text-m3-on-variant">
            Hãy thử đổi Tổ lọc, xóa từ khóa tìm kiếm hoặc thêm thành viên mới ở tab Thành viên.
          </p>
        </div>
      ) : viewMode === 'week' ? (
        <div className="grid grid-cols-1 min-[340px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-1.5 sm:gap-3 min-w-0 items-stretch">
          {MEETINGS.map((mt) => {
            const totalMembersCount = filteredMembers.length;
            const checkedCount = meetingTotals[mt.key] ?? 0;
            const isDone = checkedCount > 0;
            const pct = totalMembersCount > 0 ? Math.min(100, Math.round((checkedCount / totalMembersCount) * 100)) : 0;

            return (
              <button
                key={mt.key}
                type="button"
                onClick={() => setActiveMeeting(mt)}
                className={`group text-left rounded-xl sm:rounded-2xl p-2.5 sm:p-4 flex flex-col justify-between h-full gap-1.5 sm:gap-3 m3-transition active:scale-[0.98] min-w-0 shadow-sm ${
                  isDone
                    ? 'bg-m3-surface-lowest dark:bg-m3-surface ring-1 ring-m3-primary/35 hover:ring-m3-primary'
                    : 'bg-m3-surface-lowest dark:bg-m3-surface ring-1 ring-m3-outline-variant/50 hover:ring-m3-primary/50'
                }`}
              >
                <div className="min-w-0">
                  <h3 className="text-[clamp(0.75rem,3.3vw,0.95rem)] sm:text-base font-bold text-m3-on-surface leading-tight sm:leading-snug group-hover:text-m3-primary m3-transition break-words [overflow-wrap:anywhere]">
                    {mt.label}
                  </h3>
                </div>

                <div className="space-y-1.5 sm:space-y-2 min-w-0">
                  <div className="flex items-baseline justify-between gap-1 flex-wrap min-w-0">
                    <div className="flex items-baseline gap-0.5 sm:gap-1 min-w-0 flex-wrap">
                      <span
                        className={`text-[clamp(1.15rem,5vw,1.875rem)] font-bold tabular-nums leading-none ${
                          isDone ? 'text-m3-primary' : 'text-m3-on-variant/75'
                        }`}
                      >
                        {checkedCount}
                      </span>
                      <span className="text-[clamp(0.625rem,2.5vw,0.75rem)] text-m3-on-variant font-medium tabular-nums break-words">
                        / {totalMembersCount}
                        <span className="hidden sm:inline"> người</span>
                      </span>
                    </div>
                    <span className="text-[clamp(0.625rem,2.5vw,0.75rem)] font-semibold text-m3-primary inline-flex items-center gap-0.5 opacity-85 group-hover:translate-x-0.5 m3-transition shrink-0">
                      <span className="sm:hidden">{isViewer ? 'Xem' : 'Chọn'}</span>
                      <span className="hidden sm:inline">{isViewer ? 'Xem' : 'Điểm danh'}</span>
                      <ChevronRight className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                    </span>
                  </div>

                  <div className="w-full h-1.5 rounded-full bg-m3-surface-high overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        isDone ? 'bg-m3-primary' : 'bg-m3-outline-variant/40'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              </button>
            );
          })}

          {/* 8th Card: Báp-têm (auto-synced with MembersTab, StatsTab & TargetsTab) */}
          {(() => {
            const monthPrefix = `${weekInfo.year}-${String(weekInfo.month).padStart(2, '0')}`;
            const bapCount = members.filter((m) => {
              if (groupFilter !== 'ALL' && m.group !== groupFilter) return false;
              return (m.baptismDate || '').startsWith(monthPrefix);
            }).length;
            const hasBap = bapCount > 0;
            return (
              <button
                type="button"
                onClick={() => setBaptismModalOpen(true)}
                className={`group text-left rounded-xl sm:rounded-2xl p-2.5 sm:p-4 flex flex-col justify-between gap-1.5 sm:gap-3 m3-transition active:scale-[0.98] min-w-0 shadow-sm ${
                  hasBap
                    ? 'bg-sky-50/70 dark:bg-sky-950/25 ring-1 ring-sky-500/40 hover:ring-sky-500'
                    : 'bg-m3-surface-lowest dark:bg-m3-surface ring-1 ring-m3-outline-variant/50 hover:ring-sky-500/50'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5 min-w-0">
                  <h3 className="text-[clamp(0.75rem,3.3vw,0.95rem)] sm:text-base font-bold text-m3-on-surface leading-tight sm:leading-snug group-hover:text-sky-700 dark:group-hover:text-sky-300 m3-transition break-words min-w-0">
                    Báp-têm
                  </h3>
                  <Droplets className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                </div>

                <div className="space-y-1 sm:space-y-2 min-w-0">
                  <div className="flex items-baseline justify-between gap-1 flex-wrap min-w-0">
                    <div className="flex items-baseline gap-0.5 sm:gap-1 min-w-0 flex-wrap">
                      <span
                        className={`text-[clamp(1.15rem,5vw,1.875rem)] font-bold tabular-nums leading-none ${
                          hasBap ? 'text-sky-700 dark:text-sky-300' : 'text-m3-on-variant/75'
                        }`}
                      >
                        {bapCount}
                      </span>
                      <span className="text-[clamp(0.625rem,2.5vw,0.75rem)] text-m3-on-variant font-medium break-words">
                        <span className="sm:hidden">(T{weekInfo.month}/{weekInfo.year})</span>
                        <span className="hidden sm:inline">người (T{weekInfo.month}/{weekInfo.year})</span>
                      </span>
                    </div>
                    <span className="text-[clamp(0.625rem,2.5vw,0.75rem)] font-semibold text-sky-700 dark:text-sky-300 inline-flex items-center gap-0.5 opacity-85 group-hover:translate-x-0.5 m3-transition shrink-0">
                      <span className="sm:hidden">{isViewer || !onSaveMember ? 'Xem' : 'Thêm'}</span>
                      <span className="hidden sm:inline">{isViewer || !onSaveMember ? 'Xem' : 'Thêm / Xem'}</span>
                      <ChevronRight className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                    </span>
                  </div>
                  <div className="text-[0.6rem] sm:text-[0.65rem] text-m3-on-variant line-clamp-1">
                    <span className="sm:hidden">Đồng bộ tự động</span>
                    <span className="hidden sm:inline">Tự đồng bộ sang Thành viên &amp; Thống kê</span>
                  </div>
                </div>
              </button>
            );
          })()}
        </div>
      ) : viewMode === 'month' ? (
        /* Month Overview Matrix (select any week to jump directly into editing) */
        <div className="bg-m3-surface-low rounded-2xl overflow-hidden">
          <div className="px-4 py-3.5 border-b border-m3-outline-variant/60 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-2">
            <h3 className="text-sm font-semibold text-m3-on-surface">
              Tổng hợp điểm danh {formatMonthYearLabel(selectedYear, selectedMonth)}
            </h3>
            <div className="flex items-center justify-between sm:justify-end gap-2">
              <span className="text-[0.65rem] sm:text-xs text-m3-on-variant">
                {showMonthDetail
                  ? 'PA · CN · TG · TN · BC (xanh = tham gia)'
                  : 'Nhấn vào tên hoặc ô tuần để xem chi tiết 5 buổi'}
              </span>
              <button
                type="button"
                onClick={() => setShowMonthDetail((v) => !v)}
                aria-pressed={showMonthDetail}
                className={`shrink-0 inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-full text-xs font-semibold m3-transition active:scale-95 ${
                  showMonthDetail
                    ? 'bg-m3-primary-container text-m3-on-primary-container'
                    : 'bg-m3-surface-high text-m3-on-surface hover:bg-m3-primary-container/60'
                }`}
              >
                <ListChecks className="w-4 h-4" />
                {showMonthDetail ? 'Thu gọn' : 'Hiện chi tiết'}
              </button>
            </div>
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
                      className={`text-center px-1.5 sm:px-2 py-2 border-r border-m3-outline-variant/40 ${showMonthDetail ? 'min-w-[150px] sm:min-w-[160px]' : 'min-w-[108px] sm:min-w-[132px]'}`}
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
                  const defaultWeekKey =
                    monthWeeks.find((w) => w.weekKey === selectedWeekKey)?.weekKey ??
                    monthWeeks[0]?.weekKey ??
                    selectedWeekKey;
                  return (
                    <tr key={member.id} className="hover:bg-m3-surface/60 m3-transition">
                      <td
                        className={`${
                          displayPrefs.stickyFirstCol
                            ? 'sticky left-0 z-10'
                            : ''
                        } bg-m3-surface-low ${
                          displayPrefs.compactMobile ? 'px-2 py-1.5' : 'px-3 py-2'
                        } border-r border-m3-outline-variant/40`}
                      >
                        <button
                          type="button"
                          onClick={() => setDetailModal({ member, weekKey: defaultWeekKey })}
                          className="w-full text-left rounded-xl px-1.5 py-1 hover:bg-m3-primary-container/45 active:scale-[0.99] m3-transition"
                          title={`Xem chi tiết điểm danh của ${member.fullName}`}
                        >
                          <div className="font-medium text-m3-on-surface whitespace-nowrap">
                            {member.fullName}
                          </div>
                          <div className="text-[0.65rem] sm:text-xs text-m3-on-variant">
                            {member.group} · {member.category}
                          </div>
                        </button>
                      </td>
                      {monthWeeks.map((w) => {
                        const cnt = countCoreFiveMeetings(attendance[w.weekKey]?.records[member.id]);
                        monthTotal += cnt;
                        return (
                          <td
                            key={w.weekKey}
                            className="text-center px-1 py-1.5 border-r border-m3-outline-variant/40"
                          >
                            {showMonthDetail ? (
                              <button
                                type="button"
                                onClick={() => setDetailModal({ member, weekKey: w.weekKey })}
                                className="w-full rounded-2xl px-1 py-1 hover:bg-m3-surface-high m3-transition active:scale-95"
                                title={`Xem chi tiết ${member.fullName} · ${formatDateVN(w.startDate)}–${formatDateVN(w.endDate)}`}
                              >
                                <div className="flex items-center justify-center gap-0.5">
                                  {CORE_FIVE_MEETING_SPECS.map((item) => {
                                    const on = isAttending(
                                      attendance[w.weekKey]?.records[member.id] ?? 0,
                                      item.bit,
                                    );
                                    return (
                                      <span
                                        key={item.key}
                                        title={`${item.label}: ${on ? 'Đã tham gia' : 'Vắng'}`}
                                        className={`inline-flex items-center justify-center rounded-md px-1 py-0.5 text-[0.6rem] font-bold leading-none ${
                                          on
                                            ? 'bg-emerald-500 text-white ring-1 ring-emerald-400/70 shadow-sm'
                                            : 'bg-red-100 text-red-800 dark:bg-red-500/25 dark:text-red-200'
                                        }`}
                                      >
                                        {MEETING_ABBR[item.key]}
                                      </span>
                                    );
                                  })}
                                </div>
                                <div className="mt-0.5 font-mono text-[0.6rem] tabular-nums text-m3-on-variant">
                                  {cnt}/5
                                </div>
                              </button>
                            ) : (
                            <button
                              type="button"
                              onClick={() => setDetailModal({ member, weekKey: w.weekKey })}
                              className={`min-h-[34px] min-w-[52px] px-2.5 rounded-full font-mono text-xs tabular-nums m3-transition active:scale-95 ${
                                cnt === 5
                                  ? 'font-bold bg-m3-primary-container/75 text-m3-on-primary-container hover:bg-m3-primary-container'
                                  : cnt >= 3
                                  ? 'font-semibold text-m3-on-surface hover:bg-m3-surface-high'
                                  : cnt === 0
                                  ? 'text-m3-on-variant/45 hover:bg-m3-surface-high hover:text-m3-on-surface'
                                  : 'text-m3-on-surface hover:bg-m3-surface-high'
                              }`}
                              title={`Xem chi tiết ${member.fullName} · ${formatDateVN(w.startDate)}–${formatDateVN(w.endDate)}`}
                            >
                              {cnt}/5
                            </button>
                            )}
                          </td>
                        );
                      })}
                      <td className="text-center px-3 py-2.5 font-mono text-xs font-semibold tabular-nums text-m3-primary">
                        {monthTotal}/{monthWeeks.length * 5}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Year Overview (T1–T12 attendance + BT counts for viewYear) */
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-2xl bg-m3-surface-low border border-m3-outline-variant/40 p-3.5">
              <div className="text-[0.65rem] font-semibold text-m3-on-variant">Thành viên</div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-m3-on-surface">
                {filteredMembers.length}
              </div>
            </div>
            <div className="rounded-2xl bg-m3-surface-low border border-m3-outline-variant/40 p-3.5">
              <div className="text-[0.65rem] font-semibold text-m3-on-variant">Tuần có điểm danh</div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-m3-on-surface">
                {yearSummary.totalWeeks}
              </div>
            </div>
            <div className="rounded-2xl bg-m3-primary-container/70 border border-m3-primary/20 p-3.5">
              <div className="text-[0.65rem] font-semibold text-m3-on-primary-container">
                Lượt 5 buổi (PA–BC)
              </div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-m3-on-primary-container">
                {yearSummary.totalCoreFive}
              </div>
            </div>
            <div className="rounded-2xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/70 p-3.5">
              <div className="text-[0.65rem] font-semibold text-sky-800 dark:text-sky-200">
                BT {viewYear}
              </div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-sky-900 dark:text-sky-100">
                {yearSummary.baptizedInYear.length}
              </div>
            </div>
          </div>

          <div
            className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl bg-m3-surface-low border border-m3-outline-variant/40 px-3.5 py-2 text-xs text-m3-on-variant"
            title={`Công thức sổ cái năm ${viewYear}: Cuối kỳ = Đầu năm + BT mới + Chuyển vào − Rời đi. Người đã có sẵn trong Danh sách chính thức khi cập nhật BT chỉ tăng chỉ số BT, không cộng trùng vào tổng Danh sách.`}
          >
            <span className="font-semibold text-m3-on-surface">
              Biến động sổ cái {yearLedger.year}:
            </span>
            <span>
              Đầu năm <strong className="tabular-nums text-m3-on-surface">{yearLedger.openingCount}</strong>
            </span>
            <span>+</span>
            <span className="text-sky-700 dark:text-sky-300">
              BT mới <strong className="tabular-nums">{yearLedger.newBaptisms}</strong>
            </span>
            {yearLedger.existingBaptized > 0 && (
              <span className="text-[0.7rem] text-m3-on-variant/80">
                (+{yearLedger.existingBaptized} BT có sẵn, không cộng trùng)
              </span>
            )}
            <span>+</span>
            <span className="text-emerald-700 dark:text-emerald-300">
              Chuyển vào <strong className="tabular-nums">{yearLedger.transferredIn}</strong>
            </span>
            <span>−</span>
            <span className="text-rose-700 dark:text-rose-300">
              Rời đi <strong className="tabular-nums">{yearLedger.leftCount}</strong>
            </span>
            <span>=</span>
            <span className="font-semibold text-m3-primary">
              Cuối kỳ <strong className="tabular-nums">{yearLedger.closingCount}</strong>
            </span>
          </div>

          <div className="bg-m3-surface-low rounded-2xl border border-m3-outline-variant/40 overflow-hidden">
            <div className="px-4 py-3 border-b border-m3-outline-variant/50 flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-sm font-semibold text-m3-on-surface">
                Tổng hợp theo tháng · Năm {viewYear}
              </h3>
              <span className="text-[0.65rem] text-m3-on-variant">
                Nhấn vào một tháng để mở chi tiết
              </span>
            </div>
            <div className="overflow-x-auto scroll-smooth-x">
              <table className="w-full border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-m3-surface border-b border-m3-outline-variant/50 text-m3-on-variant">
                    <th className="text-left font-semibold px-4 py-2.5">Tháng</th>
                    <th className="text-center font-semibold px-3 py-2.5">Số tuần</th>
                    <th className="text-center font-semibold px-3 py-2.5">Lượt 5 buổi (PA–BC)</th>
                    <th className="text-center font-semibold px-3 py-2.5">BT trong tháng</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-m3-outline-variant/40">
                  {yearSummary.months.map((row) => (
                    <tr
                      key={row.month}
                      onClick={() => {
                        onSelectMonth(row.month);
                        const wks = getWeeksInMonth(viewYear, row.month);
                        if (wks.length > 0) onSelectWeekKey(wks[0].weekKey);
                        setViewMode('month');
                      }}
                      className="cursor-pointer hover:bg-m3-surface/70 m3-transition"
                    >
                      <td className="px-4 py-2.5 font-semibold text-m3-primary whitespace-nowrap">
                        Tháng {row.month}/{viewYear}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono tabular-nums text-m3-on-surface">
                        {row.weeksCount || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono tabular-nums font-semibold text-m3-on-surface">
                        {row.coreFiveTotal || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        {row.baptizedMembers.length > 0 ? (
                          <span className="inline-flex items-center rounded-full bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/70 px-2 py-0.5 text-[10px] font-semibold text-sky-800 dark:text-sky-200 tabular-nums">
                            BT T{String(row.month).padStart(2, '0')}/{viewYear} ({row.baptizedMembers.length})
                          </span>
                        ) : (
                          <span className="text-m3-on-variant/50">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {yearSummary.baptizedInYear.length > 0 && (
            <div className="bg-m3-surface-low rounded-2xl border border-m3-outline-variant/40 p-4 space-y-2">
              <div className="text-xs font-semibold text-sky-800 dark:text-sky-200">
                Danh sách BT năm {viewYear} ({yearSummary.baptizedInYear.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {yearSummary.baptizedInYear.map((m) => (
                  <span
                    key={m.id}
                    className="inline-flex items-center gap-1 rounded-full bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/70 px-2.5 py-1 text-xs font-medium text-sky-900 dark:text-sky-100"
                    title={`Báp-têm: ${m.baptismDate}`}
                  >
                    <span>{m.fullName}</span>
                    <span className="text-[10px] opacity-75">({m.group})</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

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
      {(viewMode === 'month' || viewMode === 'year') && (
        <FloatingQuickSearch
          query={searchQuery}
          onChangeQuery={setSearchQuery}
          matchCount={filteredMembers.length}
          placeholder="Tìm nhanh họ tên..."
        />
      )}
      <MeetingCheckinModal
        open={Boolean(activeMeeting)}
        meeting={activeMeeting}
        weekLabel={weekInfo.shortLabel}
        members={activeMonthMembers}
        groups={sortedGroups}
        initialGroupFilter={groupFilter}
        savedRecords={weekDoc?.records ?? {}}
        canEditGroup={canEditGroup}
        isViewer={isViewer}
        onUndo={onUndoAttendance ? () => void handleUndo() : undefined}
        undoCount={undoCount}
        lastActionLabel={lastAction?.label}
        onCopyPreviousWeek={() => onCopyPreviousWeek(selectedWeekKey)}
        onClose={() => setActiveMeeting(null)}
        onSave={async (pendingRecords) => {
          if (onCommitAttendance) {
            await onCommitAttendance(selectedWeekKey, pendingRecords);
          } else if (activeMeeting) {
            Object.entries(pendingRecords).forEach(([mid, nextMask]) => {
              const prevMask = weekDoc?.records[mid] ?? 0;
              if (isAttending(prevMask, activeMeeting.bit) !== isAttending(nextMask, activeMeeting.bit)) {
                onToggleAttendance(selectedWeekKey, mid, activeMeeting.bit);
              }
            });
          }
        }}
      />
      <BaptismCheckinModal
        open={baptismModalOpen}
        onClose={() => setBaptismModalOpen(false)}
        year={weekInfo.year}
        month={weekInfo.month}
        weekLabel={weekInfo.shortLabel}
        members={members}
        groups={sortedGroups}
        initialGroupFilter={groupFilter}
        isViewer={isViewer}
        onSaveMember={onSaveMember}
      />

      {detailModal && (() => {
        const { member, weekKey } = detailModal;
        const activeWeek =
          monthWeeks.find((w) => w.weekKey === weekKey) ??
          getWeekInfoFromKey(weekKey);
        const mask = attendance[weekKey]?.records[member.id] ?? 0;
        const achievedCount = countCoreFiveMeetings(mask);
        const pct = Math.round((achievedCount / 5) * 100);
        const monthAchieved = monthWeeks.reduce(
          (sum, w) => sum + countCoreFiveMeetings(attendance[w.weekKey]?.records[member.id]),
          0,
        );

        return (
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-3 [@media(max-height:500px)]:p-0"
            onClick={() => setDetailModal(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Chi tiết điểm danh ${member.fullName}`}
              className="w-full h-full sm:w-[95vw] sm:max-w-5xl sm:h-[92dvh] [@media(max-height:500px)]:!w-full [@media(max-height:500px)]:!max-w-none [@media(max-height:500px)]:!h-full flex flex-col overflow-hidden rounded-none sm:rounded-3xl [@media(max-height:500px)]:!rounded-none bg-m3-surface-low text-m3-on-surface shadow-2xl border border-m3-outline-variant/50"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="shrink-0 flex items-start justify-between gap-3 [@media(max-height:500px)]:hidden bg-m3-surface border-b border-m3-outline-variant/50 px-3 sm:px-5 py-2.5 sm:py-4 pt-[max(0.625rem,env(safe-area-inset-top))] [@media(max-height:500px)]:!py-1.5 [@media(max-height:500px)]:!pt-1.5 [@media(max-height:500px)]:pl-[max(0.75rem,env(safe-area-inset-left))]">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-m3-on-surface leading-snug truncate">
                    {member.fullName}
                  </h2>
                  <p className="text-xs text-m3-on-variant mt-0.5 truncate">
                    {member.group} · {member.category} · {formatMonthYearLabel(selectedYear, selectedMonth)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailModal(null)}
                  className="w-10 h-10 -mr-1 flex items-center justify-center rounded-full bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest m3-transition shrink-0"
                  aria-label="Đóng"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto px-2 sm:px-5 py-2.5 sm:py-4 space-y-2.5 sm:space-y-4 [@media(max-height:500px)]:flex [@media(max-height:500px)]:flex-row-reverse [@media(max-height:500px)]:space-y-0 [@media(max-height:500px)]:gap-2 [@media(max-height:500px)]:!py-1.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                {/* Quick summary of selected week */}
                <div
                  className={`rounded-2xl p-2.5 sm:p-3.5 space-y-1.5 sm:space-y-2 [@media(max-height:500px)]:w-[170px] [@media(max-height:500px)]:shrink-0 [@media(max-height:500px)]:self-start [@media(max-height:500px)]:sticky [@media(max-height:500px)]:top-0 ${
                    achievedCount === 5
                      ? 'bg-m3-primary-container text-m3-on-primary-container'
                      : 'bg-m3-surface text-m3-on-surface border border-m3-outline-variant/45'
                  }`}
                >
                  <div className="hidden [@media(max-height:500px)]:block relative pr-8">
                    <button type="button" onClick={() => setDetailModal(null)} aria-label="Đóng" className="absolute -top-1 -right-1 w-8 h-8 flex items-center justify-center rounded-full bg-m3-surface-high text-m3-on-surface"><X className="w-4 h-4" /></button>
                    <div className="text-sm font-bold leading-tight">{member.fullName}</div>
                    <div className="text-[0.65rem] opacity-80">{member.group} · {member.category}</div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-bold tabular-nums">
                        Tuần đang chọn: Đạt {achievedCount}/5 buổi
                      </div>
                      <div className="text-[0.6875rem] tabular-nums mt-0.5 opacity-80">
                        {formatDateVN(activeWeek.startDate)} – {formatDateVN(activeWeek.endDate)} · Cả tháng {monthAchieved}/{monthWeeks.length * 5}
                      </div>
                    </div>
                    <span className="text-sm font-bold tabular-nums px-2.5 py-1 rounded-full bg-m3-primary text-m3-on-primary">
                      {pct}%
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full overflow-hidden bg-black/10 dark:bg-white/15">
                    <div className="h-full rounded-full bg-m3-primary m3-transition" style={{ width: `${pct}%` }} />
                  </div>
                </div>

                {/* Matrix: 5 meetings (rows, sticky left) x weeks (columns) */}
                <div className="rounded-2xl bg-m3-surface border border-m3-outline-variant/45 overflow-hidden [@media(max-height:500px)]:flex-1 [@media(max-height:500px)]:min-w-0 [@media(max-height:500px)]:self-start">
                  <div className="overflow-x-auto scroll-smooth-x">
                    <table className="w-full border-collapse text-xs sm:text-sm [@media(max-height:500px)]:text-[0.65rem] [@media(max-height:500px)]:table-fixed">
                      <thead>
                        <tr className="border-b border-m3-outline-variant/50">
                          <th className="sticky left-0 z-10 bg-m3-surface text-left font-semibold px-2 sm:px-3 py-2 sm:py-2.5 min-w-[84px] sm:min-w-[110px] [@media(max-height:500px)]:!min-w-0 [@media(max-height:500px)]:!w-[96px] [@media(max-height:500px)]:!px-1 border-r border-m3-outline-variant/50">
                            Hạng mục
                          </th>
                          {monthWeeks.map((w, idx) => {
                            const isSel = w.weekKey === weekKey;
                            return (
                              <th key={w.weekKey} className="px-1 py-1.5 min-w-[72px] sm:min-w-[96px] [@media(max-height:500px)]:!min-w-0 [@media(max-height:500px)]:!px-0.5 text-center">
                                <button
                                  type="button"
                                  onClick={() => setDetailModal({ member, weekKey: w.weekKey })}
                                  className={`w-full rounded-xl px-1 sm:px-2 py-1 sm:py-1.5 m3-transition ${
                                    isSel
                                      ? 'bg-m3-primary text-m3-on-primary shadow-sm'
                                      : 'bg-m3-surface-high text-m3-on-variant hover:bg-m3-surface-highest'
                                  }`}
                                >
                                  <div className="text-xs font-semibold whitespace-nowrap">Tuần {idx + 1}</div>
                                  <div className="text-[0.6rem] font-mono tabular-nums opacity-80 whitespace-nowrap">
                                    {formatDateVN(w.startDate)}
                                  </div>
                                </button>
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-m3-outline-variant/35">
                        {CORE_FIVE_MEETING_SPECS.map((item) => (
                          <tr key={item.key}>
                            <td className="sticky left-0 z-10 bg-m3-surface px-2 sm:px-3 py-2 sm:py-2.5 [@media(max-height:500px)]:!px-1 [@media(max-height:500px)]:!text-[0.6rem] [@media(max-height:500px)]:!whitespace-normal [@media(max-height:500px)]:!leading-tight [@media(max-height:500px)]:!py-1.5 text-xs sm:text-sm font-medium whitespace-nowrap border-r border-m3-outline-variant/50">
                              {item.label}
                            </td>
                            {monthWeeks.map((w) => {
                              const on = isAttending(attendance[w.weekKey]?.records[member.id] ?? 0, item.bit);
                              return (
                                <td key={w.weekKey} className="px-1 py-1 sm:px-1.5 sm:py-1.5 text-center">
                                  {on ? (
                                    <span className="inline-flex items-center justify-center gap-1 [@media(max-height:500px)]:!gap-0.5 w-full rounded-lg bg-emerald-500 text-white dark:bg-emerald-500 dark:text-white ring-2 ring-emerald-400/60 shadow-sm px-2 py-1.5 [@media(max-height:500px)]:!px-0.5 [@media(max-height:500px)]:!py-1 [@media(max-height:500px)]:!text-[0.6rem] text-xs font-bold whitespace-nowrap">
                                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                      Có
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center justify-center gap-1 w-full rounded-lg bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-200 px-2 py-1.5 [@media(max-height:500px)]:!px-0.5 [@media(max-height:500px)]:!py-1 [@media(max-height:500px)]:!text-[0.6rem] text-xs font-medium whitespace-nowrap">
                                      <XCircle className="w-3.5 h-3.5 shrink-0" />
                                      Vắng
                                    </span>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                        <tr className="bg-m3-surface-low">
                          <td className="sticky left-0 z-10 bg-m3-surface-low px-3 py-2.5 font-bold border-r border-m3-outline-variant/50">
                            Tổng
                          </td>
                          {monthWeeks.map((w) => (
                            <td key={w.weekKey} className="px-1.5 py-2.5 text-center font-mono font-bold tabular-nums text-m3-primary">
                              {countCoreFiveMeetings(attendance[w.weekKey]?.records[member.id])}/5
                            </td>
                          ))}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
