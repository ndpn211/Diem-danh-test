import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Undo2,
  X,
} from 'lucide-react';
import {
  getAttendanceList,
  isAttending,
  isInStudentDorm,
  isStarAuxiliaryMember,
  MEETINGS,
  Member,
  MemberKind,
} from '../types';
import {
  compareGroupsNatural,
  compareMembersByGroupThenNameAZ,
} from '../utils/sort';
import { useBackButton } from '../hooks/useBackButton';
import { NsvBadge } from './NsvBadge';

type MeetingItem = (typeof MEETINGS)[number];

function normalizeVN(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

interface MeetingCheckinModalProps {
  open: boolean;
  meeting: MeetingItem | null;
  weekLabel: string;
  members: Member[];
  groups: string[];
  initialGroupFilter: string;
  initialKindFilter?: 'all' | MemberKind;
  savedRecords: Record<string, number>;
  canEditGroup: (group: string) => boolean;
  isViewer: boolean;
  onUndo?: () => void;
  undoCount?: number;
  lastActionLabel?: string;
  onCopyPreviousWeek?: () => void;
  onClose: () => void;
  onSave: (pendingRecords: Record<string, number>) => Promise<void>;
}

export const MeetingCheckinModal: React.FC<MeetingCheckinModalProps> = ({
  open,
  meeting,
  weekLabel,
  members,
  groups,
  initialGroupFilter,
  initialKindFilter = 'all',
  savedRecords,
  canEditGroup,
  isViewer,
  onUndo,
  undoCount = 0,
  lastActionLabel,
  onCopyPreviousWeek,
  onClose,
  onSave,
}) => {
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [kindFilter, setKindFilter] = useState<'all' | MemberKind>('all');
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [isFilterHidden, setIsFilterHidden] = useState(false);
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);
  const hasActiveFilter =
    groupFilter !== 'ALL' ||
    categoryFilter !== 'ALL' ||
    kindFilter !== 'all' ||
    search.trim().length > 0;

  useBackButton(open, () => {
    if (!saving) onClose();
  });

  // Initialize checked set whenever modal opens for a meeting
  useEffect(() => {
    if (!open || !meeting) return;
    const initial = new Set<string>();
    for (const m of members) {
      if (isAttending(savedRecords[m.id] ?? 0, meeting.bit)) {
        initial.add(m.id);
      }
    }
    setCheckedIds(initial);
    setSearch('');
    setGroupFilter(initialGroupFilter || 'ALL');
    setCategoryFilter('ALL');
    setKindFilter(initialKindFilter || 'all');
    setIsFilterHidden(false);
    setQuickSearchOpen(false);
  }, [open, meeting, members, savedRecords, initialGroupFilter, initialKindFilter]);

  const sortedGroups = useMemo(
    () => [...groups].sort(compareGroupsNatural),
    [groups]
  );

  const availableCategories = useMemo(() => {
    const cats = new Set<string>();
    let hasSv = false;
    for (const m of members) {
      if (isInStudentDorm(m)) hasSv = true;
      if (!/^SV[1-6]$/.test(m.category) && m.category) cats.add(m.category);
    }
    const list: string[] = [];
    if (hasSv) list.push('SV');
    return [...list, ...Array.from(cats).sort((a, b) => a.localeCompare(b, 'vi'))];
  }, [members]);

  const kindBaseMembers = useMemo(() => {
    const q = normalizeVN(search);
    return members
      .filter((m) => {
        if (groupFilter !== 'ALL' && m.group !== groupFilter) return false;
        if (categoryFilter === 'SV') {
          if (!isInStudentDorm(m)) return false;
        } else if (categoryFilter !== 'ALL' && m.category !== categoryFilter) {
          return false;
        }
        if (q) {
          const hay = normalizeVN(`${m.fullName} ${m.group} ${m.category}`);
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort(compareMembersByGroupThenNameAZ);
  }, [members, groupFilter, categoryFilter, search]);

  const kindCounts = useMemo(
    () => ({
      all: kindBaseMembers.length,
      official: getAttendanceList(kindBaseMembers, 'official').length,
      secondary: getAttendanceList(kindBaseMembers, 'secondary').length,
    }),
    [kindBaseMembers]
  );

  const filteredMembers = useMemo(
    () => getAttendanceList(kindBaseMembers, kindFilter),
    [kindBaseMembers, kindFilter]
  );

  const editableFilteredIds = useMemo(
    () => (isViewer ? [] : filteredMembers.filter((m) => canEditGroup(m.group)).map((m) => m.id)),
    [filteredMembers, canEditGroup, isViewer]
  );

  const hasAnyEditable = editableFilteredIds.length > 0;

  if (!open || !meeting) return null;

  const toggleMember = (id: string, editable: boolean) => {
    if (!editable || isViewer || saving) return;
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    if (!hasAnyEditable || saving) return;
    setCheckedIds((prev) => {
      const next = new Set(prev);
      for (const id of editableFilteredIds) next.add(id);
      return next;
    });
  };

  const handleClearFiltered = () => {
    if (!hasAnyEditable || saving) return;
    setCheckedIds((prev) => {
      const next = new Set(prev);
      for (const id of editableFilteredIds) next.delete(id);
      return next;
    });
  };

  const handleSave = async () => {
    if (isViewer || saving) return;
    const pendingRecords: Record<string, number> = {};
    for (const m of members) {
      if (!canEditGroup(m.group)) continue;
      const savedMask = savedRecords[m.id] ?? 0;
      const wasChecked = isAttending(savedMask, meeting.bit);
      const isNowChecked = checkedIds.has(m.id);
      if (wasChecked !== isNowChecked) {
        pendingRecords[m.id] = isNowChecked
          ? savedMask | meeting.bit
          : savedMask & ~meeting.bit;
      }
    }

    if (Object.keys(pendingRecords).length === 0) {
      onClose();
      return;
    }

    setSaving(true);
    try {
      await onSave(pendingRecords);
      onClose();
    } catch {
      // Keep modal open so user can retry without losing selections
    } finally {
      setSaving(false);
    }
  };

  // Count how many members in this modal are currently checked
  const checkedTotal = members.reduce(
    (sum, m) => sum + (checkedIds.has(m.id) ? 1 : 0),
    0
  );
  const changedCount = members.reduce((sum, m) => {
    if (!canEditGroup(m.group)) return sum;
    const was = isAttending(savedRecords[m.id] ?? 0, meeting.bit);
    const now = checkedIds.has(m.id);
    return sum + (was !== now ? 1 : 0);
  }, 0);

  return (
    <div
      className="fixed inset-0 z-[60] flex bg-m3-surface-lowest dark:bg-m3-surface"
      onClick={() => !saving && onClose()}
    >
      <div
        className="w-full h-[100dvh] flex flex-col bg-m3-surface-lowest dark:bg-m3-surface text-m3-on-surface overflow-hidden pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Slim Header */}
        <div className="px-3.5 sm:px-5 py-2.5 landscape:py-2 border-b border-m3-outline-variant/50 bg-m3-surface-low/90 shrink-0 flex items-center justify-between gap-3">
          <div className="min-w-0 flex items-center gap-2 flex-wrap">
            <h2 className="text-base sm:text-lg font-bold text-m3-on-surface leading-tight truncate">
              {meeting.label}
            </h2>
            <span className="inline-flex items-center rounded-full bg-m3-primary-container text-m3-on-primary-container px-2.5 py-0.5 text-xs font-bold tabular-nums shrink-0">
              {checkedTotal}/{members.length}
            </span>
            <span className="text-xs text-m3-on-variant truncate hidden sm:inline">
              · {weekLabel}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {isFilterHidden && (
              <button
                type="button"
                onClick={() => setQuickSearchOpen((v) => !v)}
                aria-label={quickSearchOpen ? 'Ẩn ô tìm kiếm' : 'Tìm kiếm nhanh'}
                aria-pressed={quickSearchOpen}
                className={`relative w-7 h-7 sm:w-8 sm:h-8 rounded-full inline-flex items-center justify-center shrink-0 m3-transition active:scale-95 ${
                  quickSearchOpen || search.trim().length > 0
                    ? 'bg-m3-primary-container text-m3-on-primary-container ring-1 ring-m3-primary/35'
                    : 'bg-m3-surface-high text-m3-on-variant hover:text-m3-on-surface hover:bg-m3-surface-highest'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
                {search.trim().length > 0 && !quickSearchOpen && (
                  <span
                    className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-m3-primary"
                    aria-hidden="true"
                  />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setIsFilterHidden((prev) => {
                  const next = !prev;
                  if (!next) setQuickSearchOpen(false);
                  return next;
                });
              }}
              aria-expanded={!isFilterHidden}
              aria-label={isFilterHidden ? 'Hiện khu vực lọc và chọn tổ' : 'Ẩn khu vực lọc và chọn tổ'}
              className={`relative text-xs px-2.5 py-1 rounded-full shrink-0 whitespace-nowrap inline-flex items-center gap-1 font-semibold m3-transition active:scale-95 ${
                isFilterHidden
                  ? 'bg-m3-primary-container text-m3-on-primary-container ring-1 ring-m3-primary/35'
                  : 'bg-m3-surface-high text-m3-on-variant hover:text-m3-on-surface hover:bg-m3-surface-highest'
              }`}
            >
              {isFilterHidden ? (
                <>
                  <ChevronDown className="w-3.5 h-3.5 shrink-0 landscape:hidden lg:hidden" />
                  <PanelLeftOpen className="w-3.5 h-3.5 shrink-0 hidden landscape:block lg:block" />
                  <span>Hiện lọc</span>
                  {hasActiveFilter && (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-m3-primary shrink-0"
                      aria-hidden="true"
                    />
                  )}
                </>
              ) : (
                <>
                  <ChevronUp className="w-3.5 h-3.5 shrink-0 landscape:hidden lg:hidden" />
                  <PanelLeftClose className="w-3.5 h-3.5 shrink-0 hidden landscape:block lg:block" />
                  <span>Ẩn lọc</span>
                </>
              )}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              aria-label="Đóng"
              className="w-9 h-9 -mr-1 flex items-center justify-center rounded-full text-m3-on-variant hover:bg-m3-surface-high shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Slim Quick Search Bar (shown only when filter is hidden and search button is tapped) */}
        {isFilterHidden && quickSearchOpen && (
          <div className="px-3 sm:px-4 py-2 border-b border-m3-outline-variant/50 bg-m3-surface-low/80 shrink-0 flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-m3-on-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm tên nhanh..."
                className="w-full min-h-[34px] rounded-full bg-m3-surface-high pl-8 pr-8 text-xs sm:text-sm text-m3-on-surface placeholder:text-m3-on-variant/70 focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Xóa tìm kiếm"
                  className="absolute right-1 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded-full text-m3-on-variant hover:bg-m3-surface-highest"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setQuickSearchOpen(false)}
              className="text-xs font-medium text-m3-on-variant hover:text-m3-on-surface px-2 py-1 rounded-full shrink-0"
            >
              Đóng
            </button>
          </div>
        )}

        {/* Body: Portrait = filters top + list bottom; Landscape/Desktop = filters left + list right */}
        <div className="flex-1 min-h-0 flex flex-col landscape:flex-row lg:flex-row overflow-hidden">
          {/* Filter panel (manual toggle — smooth CSS Grid collapse in both portrait and landscape) */}
          <div
            aria-hidden={isFilterHidden}
            className={`order-first shrink-0 grid transition-[grid-template-rows,grid-template-columns,opacity] duration-200 ease-out ${
              isFilterHidden
                ? 'grid-rows-[0fr] landscape:grid-rows-[1fr] lg:grid-rows-[1fr] landscape:grid-cols-[0fr] lg:grid-cols-[0fr] opacity-0 pointer-events-none'
                : 'grid-rows-[1fr] landscape:grid-cols-[1fr] lg:grid-cols-[1fr] opacity-100'
            }`}
          >
            <div className="overflow-hidden min-h-0 min-w-0 flex flex-col">
              <aside
                className={`flex-1 min-h-0 max-h-[45vh] landscape:max-h-none lg:max-h-none border-b landscape:border-b-0 lg:border-b-0 landscape:border-r lg:border-r border-m3-outline-variant/50 bg-m3-surface-low/60 overflow-y-auto transform-gpu transition-transform duration-200 ease-out ${
                  isFilterHidden
                    ? 'landscape:w-0 lg:w-0 xl:w-0 px-0 py-0 border-0 -translate-y-2 landscape:translate-y-0 lg:translate-y-0 landscape:-translate-x-2 lg:-translate-x-2'
                    : 'landscape:w-64 xl:w-72 px-2.5 sm:px-3 lg:px-4 py-1.5 lg:py-3 space-y-1.5 lg:space-y-3 translate-y-0 translate-x-0'
                }`}
              >
            {/* Search box */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 lg:w-4 lg:h-4 text-m3-on-variant absolute left-2.5 lg:left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm tên nhanh..."
                className="w-full min-h-[32px] lg:min-h-[38px] rounded-full bg-m3-surface-high pl-8 lg:pl-9 pr-7 lg:pr-8 py-1.5 lg:py-0 text-xs lg:text-sm text-m3-on-surface placeholder:text-m3-on-variant/70 focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Xóa tìm kiếm"
                  className="absolute right-1 top-1/2 -translate-y-1/2 w-6 h-6 lg:w-7 lg:h-7 flex items-center justify-center rounded-full text-m3-on-variant hover:bg-m3-surface-highest"
                >
                  <X className="w-3 h-3 lg:w-3.5 lg:h-3.5" />
                </button>
              )}
            </div>

            {/* Bulk actions & count */}
            <div className="flex items-center justify-between gap-2 text-[11px] lg:text-xs">
              <span className="text-m3-on-variant tabular-nums">
                Hiện <strong className="text-m3-on-surface">{filteredMembers.length}</strong> người
              </span>
              {!isViewer && hasAnyEditable && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleSelectAllFiltered}
                    className="font-semibold text-m3-primary hover:underline"
                  >
                    Chọn hết
                  </button>
                  <span className="opacity-30">|</span>
                  <button
                    type="button"
                    onClick={handleClearFiltered}
                    className="font-semibold text-m3-on-variant hover:text-m3-error hover:underline"
                  >
                    Bỏ chọn
                  </button>
                </div>
              )}
            </div>

            {/* Quick actions: Hoàn tác & Chép tuần trước */}
            {!isViewer && (onUndo || onCopyPreviousWeek) && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {onUndo && (
                  <button
                    type="button"
                    disabled={undoCount === 0 || saving}
                    onClick={onUndo}
                    title={
                      lastActionLabel
                        ? `Hoàn tác: ${lastActionLabel} (Ctrl+Z)`
                        : 'Chưa có thao tác để hoàn tác'
                    }
                    className={`flex-1 min-h-[28px] lg:min-h-[32px] py-1 lg:py-0 inline-flex items-center justify-center gap-1 rounded-full px-2 lg:px-2.5 text-[11px] lg:text-[0.6875rem] font-medium m3-transition whitespace-nowrap ${
                      undoCount > 0
                        ? 'bg-m3-secondary-container text-m3-on-secondary-container hover:brightness-95'
                        : 'bg-m3-surface text-m3-on-variant/60 cursor-not-allowed'
                    }`}
                  >
                    <Undo2 className="w-3 h-3 shrink-0" />
                    <span>Hoàn tác</span>
                    {undoCount > 0 && (
                      <span className="tabular-nums text-[0.625rem] font-semibold">
                        ({undoCount})
                      </span>
                    )}
                  </button>
                )}
                {onCopyPreviousWeek && (
                  <button
                    type="button"
                    disabled={!hasAnyEditable || saving}
                    onClick={onCopyPreviousWeek}
                    className="flex-1 min-h-[28px] lg:min-h-[32px] py-1 lg:py-0 inline-flex items-center justify-center gap-1 rounded-full bg-m3-surface-high px-2 lg:px-2.5 text-[11px] lg:text-[0.6875rem] font-medium text-m3-on-surface hover:bg-m3-surface-highest disabled:opacity-45 disabled:cursor-not-allowed m3-transition whitespace-nowrap"
                  >
                    <Copy className="w-3 h-3 shrink-0" />
                    <span>Chép tuần trước</span>
                  </button>
                )}
              </div>
            )}

            {/* Member kind quick filters */}
            <div className="space-y-0.5 lg:space-y-1">
              <div className="hidden landscape:block lg:block text-[0.65rem] font-semibold uppercase tracking-wide text-m3-on-variant px-0.5">
                Loại thành viên
              </div>
              <div
                role="tablist"
                aria-label="Lọc loại thành viên"
                className="flex flex-wrap items-center gap-1.5 pb-0.5"
              >
                {(
                  [
                    { id: 'all', label: 'Tất cả', count: kindCounts.all },
                    { id: 'official', label: 'Thành viên hiện tại', count: kindCounts.official },
                    { id: 'secondary', label: 'Thành viên phụ', count: kindCounts.secondary },
                  ] as { id: 'all' | MemberKind; label: string; count: number }[]
                ).map((tab) => {
                  const active = kindFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setKindFilter(tab.id)}
                      className={`min-h-[26px] lg:min-h-[28px] px-2.5 py-1 rounded-full text-[11px] lg:text-[0.6875rem] font-semibold max-w-full text-left leading-tight tabular-nums m3-transition ${
                        active
                          ? 'bg-m3-primary-container text-m3-on-primary-container'
                          : 'bg-m3-surface-high/80 text-m3-on-variant hover:text-m3-on-surface hover:bg-m3-surface-highest'
                      }`}
                    >
                      {tab.label} ({tab.count})
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Group filters */}
            <div className="space-y-0.5 lg:space-y-1">
              <div className="hidden landscape:block lg:block text-[0.65rem] font-semibold uppercase tracking-wide text-m3-on-variant px-0.5">
                Tổ
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto landscape:overflow-x-visible lg:overflow-x-visible landscape:flex-wrap lg:flex-wrap pb-0.5 no-scrollbar">
                <button
                  type="button"
                  onClick={() => setGroupFilter('ALL')}
                  className={`min-h-[26px] lg:min-h-[30px] px-2.5 py-1 lg:py-0 rounded-full text-[11px] lg:text-xs font-medium whitespace-nowrap shrink-0 m3-transition ${
                    groupFilter === 'ALL'
                      ? 'bg-m3-primary text-m3-on-primary'
                      : 'bg-m3-surface-high text-m3-on-variant hover:bg-m3-surface-highest'
                  }`}
                >
                  Tất cả tổ
                </button>
                {sortedGroups.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGroupFilter(g)}
                    className={`min-h-[26px] lg:min-h-[30px] px-2.5 py-1 lg:py-0 rounded-full text-[11px] lg:text-xs font-medium whitespace-nowrap shrink-0 m3-transition ${
                      groupFilter === g
                        ? 'bg-m3-primary text-m3-on-primary'
                        : 'bg-m3-surface-high text-m3-on-variant hover:bg-m3-surface-highest'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>

            {/* Category filters */}
            {availableCategories.length > 1 && (
              <div className="space-y-0.5 lg:space-y-1">
                <div className="hidden landscape:block lg:block text-[0.65rem] font-semibold uppercase tracking-wide text-m3-on-variant px-0.5">
                  Phân loại
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto landscape:overflow-x-visible lg:overflow-x-visible landscape:flex-wrap lg:flex-wrap pb-0.5 no-scrollbar">
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('ALL')}
                    className={`min-h-[26px] lg:min-h-[28px] px-2.5 py-1 lg:py-0 rounded-full text-[11px] lg:text-[0.6875rem] font-medium whitespace-nowrap shrink-0 m3-transition ${
                      categoryFilter === 'ALL'
                        ? 'bg-m3-secondary-container text-m3-on-secondary-container font-semibold'
                        : 'bg-m3-surface-high/70 text-m3-on-variant hover:bg-m3-surface-highest'
                    }`}
                  >
                    Tất cả
                  </button>
                  {availableCategories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`min-h-[26px] lg:min-h-[28px] px-2.5 py-1 lg:py-0 rounded-full text-[11px] lg:text-[0.6875rem] font-medium whitespace-nowrap shrink-0 m3-transition ${
                        categoryFilter === cat
                          ? 'bg-m3-secondary-container text-m3-on-secondary-container font-semibold'
                          : 'bg-m3-surface-high/70 text-m3-on-variant hover:bg-m3-surface-highest'
                      }`}
                    >
                      {cat === 'SV' ? 'Nhà SV' : cat}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <p className="hidden landscape:block lg:block text-[0.65rem] text-m3-on-variant/80 pt-1 leading-snug">
              {weekLabel} · Chạm vào từng ô bên phải để tích Có mặt nhanh.
            </p>
              </aside>
            </div>
          </div>

          {/* Scrollable member grid (always immediately visible on the right in landscape) */}
          <div className="w-full flex-1 min-w-0 min-h-0 overflow-y-auto px-2.5 sm:px-4 py-2.5">
            {filteredMembers.length === 0 ? (
              <div className="py-12 text-center text-sm text-m3-on-variant">
                Không tìm thấy thành viên nào phù hợp.
              </div>
            ) : (
              <div
                className={`w-full grid grid-cols-2 gap-1.5 sm:gap-2 ${
                  isFilterHidden
                    ? 'md:grid-cols-4 landscape:grid-cols-4'
                    : 'landscape:grid-cols-3 lg:grid-cols-3'
                }`}
              >
                {filteredMembers.map((m, idx) => {
                  const checked = checkedIds.has(m.id);
                  const wasSavedChecked = isAttending(savedRecords[m.id] ?? 0, meeting.bit);
                  const isSavedUnchanged = checked && wasSavedChecked;
                  const isNewlyChecked = checked && !wasSavedChecked;
                  const isNewlyUnchecked = !checked && wasSavedChecked;
                  const editable = !isViewer && canEditGroup(m.group);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      disabled={!editable || saving}
                      onClick={() => toggleMember(m.id, editable)}
                      className={`w-full text-left flex items-center justify-between gap-2 rounded-2xl px-2.5 sm:px-3 py-2 m3-transition min-w-0 ${
                        isNewlyChecked
                          ? 'bg-m3-primary-container ring-1 ring-m3-primary/60 shadow-sm'
                          : isSavedUnchanged
                          ? 'bg-m3-primary-container/30 opacity-65 hover:opacity-90'
                          : isNewlyUnchecked
                          ? 'bg-amber-50/70 dark:bg-amber-950/20 ring-1 ring-amber-500/40'
                          : 'bg-m3-surface-low hover:bg-m3-surface-high/70'
                      } ${!editable ? 'opacity-60 cursor-not-allowed' : 'active:scale-[0.98]'}`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs sm:text-sm font-semibold text-m3-on-surface leading-tight line-clamp-2 break-words">
                          <span className="font-mono text-[0.65rem] font-normal text-m3-on-variant/75 mr-1 tabular-nums">
                            {idx + 1}.
                          </span>
                          {m.fullName}
                          {isStarAuxiliaryMember(m) && (
                            <span
                              title="Thành viên phụ — không cộng vào mục tiêu tuần/tháng hay báo cáo gửi Hội Thánh"
                              className="ml-1 inline-flex items-center rounded px-1.5 py-0.5 text-[0.6rem] font-semibold leading-none align-middle bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
                            >
                              Phụ
                            </span>
                          )}
                        </div>
                        <div className="text-[0.65rem] sm:text-xs text-m3-on-variant flex items-center gap-1 mt-0.5 flex-wrap">
                          <span className="truncate">{m.group}</span>
                          <span>·</span>
                          <span className="truncate">{m.category}</span>
                          {isInStudentDorm(m) && <NsvBadge />}
                          {!editable && !isViewer && (
                            <Lock className="w-2.5 h-2.5 text-m3-tertiary shrink-0" />
                          )}
                        </div>
                      </div>
                      <div
                        className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 m3-transition ${
                          isNewlyChecked
                            ? 'bg-m3-primary text-m3-on-primary shadow-sm'
                            : isSavedUnchanged
                            ? 'bg-m3-primary/45 text-white'
                            : 'border-2 border-m3-outline-variant bg-m3-surface-lowest dark:bg-m3-surface'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3 stroke-[3]" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Sticky bottom bar — hidden when viewing already-saved state, appears only on changes */}
        {!isViewer && (changedCount > 0 || saving) && (
          <div className="px-3.5 sm:px-5 py-2.5 landscape:py-2 border-t border-m3-outline-variant/50 bg-m3-surface-low flex items-center justify-between gap-2 shrink-0">
            <div className="text-xs sm:text-sm min-w-0 truncate">
              <span className="text-m3-on-variant">Đang chọn: </span>
              <strong className="text-m3-primary font-bold tabular-nums">
                {checkedTotal} người
              </strong>
              <span className="ml-1.5 text-[0.6875rem] text-amber-700 dark:text-amber-300 font-medium">
                (đổi {changedCount})
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                className="min-h-[38px] sm:min-h-[40px] px-4 rounded-full bg-m3-surface-high text-xs sm:text-sm font-medium text-m3-on-surface hover:bg-m3-surface-highest"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="min-h-[38px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-5 rounded-full bg-m3-primary hover:bg-m3-primary-hover text-xs sm:text-sm font-semibold text-m3-on-primary shadow-sm disabled:opacity-70 m3-transition whitespace-nowrap"
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <Check className="w-4 h-4 stroke-[2.75] shrink-0" />
                )}
                <span>{saving ? 'Đang lưu...' : 'Lưu điểm danh'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
