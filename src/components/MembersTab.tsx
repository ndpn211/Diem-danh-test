import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  ChevronDown,
  FileDown,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Search,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import {
  AttendanceWeekDoc,
  createSafeId,
  MeetingKey,
  MEETINGS,
  Member,
  MemberCategory,
  MEMBER_CATEGORIES,
} from '../types';
import { formatDateVN, formatFullDateVN } from '../utils/dates';
import { ConfirmModal } from './ConfirmModal';
import { DisplayPreferences } from '../hooks/useDisplayPrefs';
import {
  compareGroupsNatural,
  compareMembersByGroupThenNameAZ,
} from '../utils/sort';
import {
  exportMembersListToPDF,
  getActiveAttendanceWeeksForMonth,
  MemberPdfGroupBy,
  MemberPdfStatDisplayMode,
} from '../utils/memberPdfExport';

function getMemberCategoryKey(m: Member): string {
  return (m.category || '').trim() || 'Khác';
}

interface MembersTabProps {
  members: Member[];
  groups: string[];
  attendance?: Record<string, AttendanceWeekDoc>;
  onSaveMember: (member: Member, isNew: boolean) => Promise<void>;
  onDeleteMembers: (ids: string[]) => Promise<void>;
  displayPrefs: DisplayPreferences;
  canEdit?: boolean;
  isLeader?: boolean;
  assignedGroups?: string[];
  roleReady?: boolean;
  userKey?: string;
  onToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const EMPTY_FORM = {
  fullName: '',
  group: 'Tổ 1',
  category: 'SV1' as MemberCategory,
  baptismDate: '',
  phone: '',
  note: '',
  isActive: true,
};

export const MembersTab: React.FC<MembersTabProps> = ({
  members,
  groups,
  attendance = {},
  onSaveMember,
  onDeleteMembers,
  displayPrefs,
  canEdit = true,
  isLeader = false,
  assignedGroups = [],
  roleReady = true,
  userKey = 'guest',
  onToast,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const sortedGroups = useMemo(
    () => [...groups].sort(compareGroupsNatural),
    [groups]
  );

  const [groupFilter, setGroupFilter] = useState<string>(() => {
    if (!roleReady) return 'ALL';
    if (isLeader && assignedGroups.length > 0) return assignedGroups[0];
    return 'ALL';
  });
  const hasInitializedFilterRef = useRef<boolean>(roleReady);
  const lastUserKeyRef = useRef<string>(userKey);

  useEffect(() => {
    if (lastUserKeyRef.current !== userKey) {
      lastUserKeyRef.current = userKey;
      hasInitializedFilterRef.current = false;
    }
    if (!roleReady || hasInitializedFilterRef.current) return;

    const nextDefault =
      isLeader && assignedGroups.length > 0 ? assignedGroups[0] : 'ALL';
    setGroupFilter(nextDefault);
    hasInitializedFilterRef.current = true;
  }, [roleReady, userKey, isLeader, assignedGroups]);

  // Multi-select categories: null means "all categories selected"
  const [selectedCategories, setSelectedCategories] = useState<Set<string> | null>(null);
  const [categoryPopoverOpen, setCategoryPopoverOpen] = useState(false);
  const categoryPopoverRef = useRef<HTMLDivElement>(null);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [modalOpen, setModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [customGroup, setCustomGroup] = useState('');
  const [formError, setFormError] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [singleDeleteTarget, setSingleDeleteTarget] = useState<Member | null>(null);

  // PDF Export Modal state
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [pdfCategories, setPdfCategories] = useState<Set<string>>(new Set());
  const [pdfGroupBy, setPdfGroupBy] = useState<MemberPdfGroupBy>('group');
  const [pdfIncludeStats, setPdfIncludeStats] = useState(false);
  const [pdfStatsMonth, setPdfStatsMonth] = useState<number>(() => new Date().getMonth() + 1);
  const [pdfStatsYear, setPdfStatsYear] = useState<number>(() => new Date().getFullYear());
  const [pdfSelectedMeetings, setPdfSelectedMeetings] = useState<Set<MeetingKey>>(
    () => new Set(MEETINGS.map((m) => m.key))
  );
  const [pdfStatDisplayMode, setPdfStatDisplayMode] =
    useState<MemberPdfStatDisplayMode>('count');
  const [pdfBusyMode, setPdfBusyMode] = useState<'download' | 'share' | null>(null);

  const availableCategories = useMemo(() => {
    const list: string[] = [...MEMBER_CATEGORIES];
    const seen = new Set(list);
    for (const m of members) {
      const cat = getMemberCategoryKey(m);
      if (!seen.has(cat)) {
        seen.add(cat);
        list.push(cat);
      }
    }
    return list;
  }, [members]);

  useEffect(() => {
    if (!categoryPopoverOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        categoryPopoverRef.current &&
        !categoryPopoverRef.current.contains(e.target as Node)
      ) {
        setCategoryPopoverOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCategoryPopoverOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [categoryPopoverOpen]);

  const baseFilteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members.filter((m) => {
      if (groupFilter !== 'ALL' && m.group !== groupFilter) return false;
      if (
        q &&
        !m.fullName.toLowerCase().includes(q) &&
        !m.phone.toLowerCase().includes(q) &&
        !m.note.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [members, searchQuery, groupFilter]);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of baseFilteredMembers) {
      const cat = getMemberCategoryKey(m);
      map.set(cat, (map.get(cat) ?? 0) + 1);
    }
    return map;
  }, [baseFilteredMembers]);

  const filteredMembers = useMemo(() => {
    return baseFilteredMembers
      .filter((m) => {
        if (selectedCategories === null) return true;
        return selectedCategories.has(getMemberCategoryKey(m));
      })
      .sort(compareMembersByGroupThenNameAZ);
  }, [baseFilteredMembers, selectedCategories]);

  const activeCategoryList = useMemo(() => {
    if (selectedCategories === null) return availableCategories;
    return availableCategories.filter((c) => selectedCategories.has(c));
  }, [selectedCategories, availableCategories]);

  const isAllCategoriesSelected =
    selectedCategories === null ||
    (availableCategories.length > 0 &&
      availableCategories.every((c) => selectedCategories.has(c)));

  const isSubsetCategorySelected =
    selectedCategories !== null &&
    selectedCategories.size > 0 &&
    !isAllCategoriesSelected;

  const toggleCategory = (cat: string) => {
    setSelectedCategories((prev) => {
      const next = prev === null ? new Set(availableCategories) : new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };

  const selectAllCategories = () => setSelectedCategories(null);
  const clearAllCategories = () => setSelectedCategories(new Set());

  const categoryButtonLabel = useMemo(() => {
    if (isAllCategoriesSelected) return 'Phân loại: Tất cả';
    if (activeCategoryList.length === 0) return 'Phân loại: 0 đã chọn';
    if (activeCategoryList.length === 1) return activeCategoryList[0];
    return `Phân loại: ${activeCategoryList.length} đã chọn`;
  }, [isAllCategoriesSelected, activeCategoryList]);

  const groupFilterLabel =
    groupFilter === 'ALL' ? 'Tất cả các tổ' : groupFilter;

  const openPdfModal = () => {
    const initial =
      selectedCategories === null
        ? new Set(availableCategories)
        : new Set(availableCategories.filter((c) => selectedCategories.has(c)));
    setPdfCategories(initial);
    setPdfModalOpen(true);
  };

  const togglePdfCategory = (cat: string) => {
    setPdfCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };

  const availableStatsYears = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const years = new Set<number>([currentYear - 1, currentYear, currentYear + 1]);
    Object.values(attendance).forEach((doc) => {
      if (doc && typeof doc.year === 'number' && doc.year > 2000) {
        years.add(doc.year);
      }
    });
    return Array.from(years).sort((a, b) => b - a);
  }, [attendance]);

  const pdfActiveWeeksCount = useMemo(() => {
    if (!pdfIncludeStats) return 0;
    return getActiveAttendanceWeeksForMonth(
      attendance,
      pdfStatsYear,
      pdfStatsMonth
    ).length;
  }, [pdfIncludeStats, attendance, pdfStatsYear, pdfStatsMonth]);

  const togglePdfMeeting = (key: MeetingKey) => {
    setPdfSelectedMeetings((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const pdfMatchedMembers = useMemo(() => {
    return baseFilteredMembers
      .filter((m) => pdfCategories.has(getMemberCategoryKey(m)))
      .sort(compareMembersByGroupThenNameAZ);
  }, [baseFilteredMembers, pdfCategories]);

  const isPdfExportDisabled =
    pdfMatchedMembers.length === 0 ||
    (pdfIncludeStats && pdfSelectedMeetings.size === 0) ||
    Boolean(pdfBusyMode);

  const handleExportPdf = async (mode: 'download' | 'share') => {
    if (isPdfExportDisabled) return;
    setPdfBusyMode(mode);
    try {
      const orderedSelectedCats = availableCategories.filter((c) =>
        pdfCategories.has(c)
      );
      const orderedMeetings = MEETINGS.filter((mt) =>
        pdfSelectedMeetings.has(mt.key)
      ).map((mt) => mt.key);

      const result = await exportMembersListToPDF({
        members: pdfMatchedMembers,
        selectedCategories: orderedSelectedCats,
        allCategories: availableCategories,
        groupFilterLabel,
        searchQuery,
        groupBy: pdfGroupBy,
        mode,
        monthlyStats: pdfIncludeStats
          ? {
              enabled: true,
              year: pdfStatsYear,
              month: pdfStatsMonth,
              meetingKeys: orderedMeetings,
              displayMode: pdfStatDisplayMode,
              attendance,
            }
          : undefined,
      });
      if (result === 'shared') {
        onToast?.(
          `Đã mở chia sẻ PDF (${pdfMatchedMembers.length} thành viên).`,
          'success'
        );
      } else if (result === 'downloaded') {
        onToast?.(
          `Đã tải file PDF danh sách (${pdfMatchedMembers.length} thành viên).`,
          'success'
        );
      }
      if (result !== 'cancelled') {
        setPdfModalOpen(false);
      }
    } catch (err) {
      onToast?.(
        err instanceof Error
          ? err.message
          : 'Không thể xuất file PDF. Vui lòng thử lại.',
        'error'
      );
    } finally {
      setPdfBusyMode(null);
    }
  };

  const allVisibleSelected =
    filteredMembers.length > 0 && filteredMembers.every((m) => selectedIds.has(m.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredMembers.map((m) => m.id)));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openAddModal = () => {
    setEditingMember(null);
    setForm({ ...EMPTY_FORM, group: groups[0] || 'Tổ 1' });
    setCustomGroup('');
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (m: Member) => {
    setEditingMember(m);
    setForm({
      fullName: m.fullName,
      group: m.group,
      category: m.category,
      baptismDate: m.baptismDate || '',
      phone: m.phone || '',
      note: m.note || '',
      isActive: m.isActive,
    });
    setCustomGroup('');
    setFormError('');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = form.fullName.trim();
    if (!name) {
      setFormError('Vui lòng nhập Họ và tên thành viên.');
      return;
    }
    const finalGroup = (form.group === '__CUSTOM__' ? customGroup : form.group).trim() || 'Chưa phân tổ';
    const member: Member = {
      id: editingMember ? editingMember.id : createSafeId('m'),
      fullName: name,
      group: finalGroup,
      category: form.category,
      baptismDate: form.baptismDate.trim(),
      phone: form.phone.trim(),
      note: form.note.trim(),
      isActive: form.isActive,
    };
    await onSaveMember(member, !editingMember);
    setModalOpen(false);
  };

  const handleConfirmDelete = async () => {
    const ids = Array.from(selectedIds);
    setConfirmDeleteOpen(false);
    await onDeleteMembers(ids);
    setSelectedIds(new Set());
  };

  const handleConfirmSingleDelete = async () => {
    if (!singleDeleteTarget) return;
    const id = singleDeleteTarget.id;
    setSingleDeleteTarget(null);
    await onDeleteMembers([id]);
    setSelectedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1 min-w-0">
            <div className="relative flex-1 min-w-0 sm:max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm tên, SĐT, ghi chú..."
                className="w-full min-h-[40px] rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
              />
            </div>

            <div className="grid grid-cols-2 sm:flex sm:items-center gap-2">
              <select
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value)}
                className="w-full sm:w-auto min-h-[40px] rounded-lg border border-slate-200 bg-white px-2.5 sm:px-3 text-xs sm:text-sm font-medium text-slate-700 focus:border-[#1E3A5F] focus:outline-none"
              >
                <option value="ALL">Tất cả các tổ</option>
                {sortedGroups.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>

              <div ref={categoryPopoverRef} className="relative w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setCategoryPopoverOpen((v) => !v)}
                  aria-expanded={categoryPopoverOpen}
                  aria-haspopup="listbox"
                  className={`w-full sm:w-auto min-h-[40px] inline-flex items-center justify-between gap-2 rounded-lg border px-2.5 sm:px-3 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                    !isAllCategoriesSelected
                      ? 'border-[#1E3A5F] bg-[#E8F0FE]/60 text-[#1E3A5F]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="truncate max-w-[160px]">{categoryButtonLabel}</span>
                  <ChevronDown
                    className={`w-4 h-4 shrink-0 transition-transform ${
                      categoryPopoverOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {categoryPopoverOpen && (
                  <div
                    role="listbox"
                    aria-multiselectable="true"
                    className="absolute right-0 sm:left-0 sm:right-auto mt-1.5 z-30 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white shadow-lg overflow-hidden"
                  >
                    <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-100 bg-slate-50">
                      <span className="text-[11px] font-semibold text-slate-600 uppercase tracking-wide">
                        Phân loại / Độ tuổi
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={selectAllCategories}
                          className="text-[11px] font-semibold text-[#1E3A5F] hover:underline"
                        >
                          Chọn tất cả
                        </button>
                        <span className="text-slate-300">|</span>
                        <button
                          type="button"
                          onClick={clearAllCategories}
                          className="text-[11px] font-semibold text-slate-600 hover:text-red-700 hover:underline"
                        >
                          Bỏ chọn
                        </button>
                      </div>
                    </div>

                    <div className="max-h-64 overflow-y-auto py-1">
                      {availableCategories.map((cat) => {
                        const checked =
                          selectedCategories === null || selectedCategories.has(cat);
                        const count = categoryCounts.get(cat) ?? 0;
                        return (
                          <label
                            key={cat}
                            className="flex items-center justify-between gap-2 px-3 py-2 text-xs sm:text-sm text-slate-700 hover:bg-slate-50 cursor-pointer select-none"
                          >
                            <span className="flex items-center gap-2.5 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleCategory(cat)}
                                className="h-4 w-4 rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F] shrink-0"
                              />
                              <span className="truncate font-medium">{cat}</span>
                            </span>
                            <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                              {count}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap w-full sm:w-auto">
            <button
              type="button"
              onClick={openPdfModal}
              className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#1E3A5F]/30 bg-white px-3.5 text-xs sm:text-sm font-medium text-[#1E3A5F] hover:bg-[#E8F0FE]/60 transition-colors whitespace-nowrap"
            >
              <FileDown className="w-4 h-4 shrink-0" />
              <span>Xuất PDF</span>
            </button>

            {canEdit && selectedIds.size > 0 && (
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(true)}
                className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-700 px-3.5 text-xs sm:text-sm font-medium text-white hover:bg-red-800 transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>Xóa ({selectedIds.size})</span>
              </button>
            )}

            {canEdit && (
              <button
                type="button"
                onClick={openAddModal}
                className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1E3A5F] px-4 text-xs sm:text-sm font-medium text-white hover:bg-[#162C49] transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Thêm thành viên</span>
              </button>
            )}
          </div>
        </div>

        {isSubsetCategorySelected && (
          <div className="flex flex-wrap items-center gap-1.5">
            {activeCategoryList.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => toggleCategory(cat)}
                className="inline-flex items-center gap-1 rounded-full bg-[#E8F0FE] border border-[#C7D7F5] px-2.5 py-1 text-[11.5px] font-medium text-[#1E3A5F] hover:bg-[#DCE7FC] transition-colors"
                title={`Bỏ lọc ${cat}`}
              >
                <span>{cat}</span>
                <X className="w-3 h-3" />
              </button>
            ))}
            <button
              type="button"
              onClick={selectAllCategories}
              className="text-[11.5px] font-medium text-slate-500 hover:text-[#1E3A5F] px-1.5 py-1"
            >
              Hiển thị tất cả
            </button>
          </div>
        )}

        {!canEdit && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <Lock className="w-3.5 h-3.5 shrink-0 text-amber-700" />
            <span>
              <strong>Chỉ xem</strong> — Chỉ Quản trị viên mới được thêm, sửa hoặc xóa thành viên.
            </span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            Hiển thị <strong className="text-slate-800 tabular-nums">{filteredMembers.length}</strong> /{' '}
            <span className="tabular-nums">{members.length}</span> thành viên
          </span>
          {canEdit && selectedIds.size > 0 && (
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="text-[#1E3A5F] font-medium hover:underline"
            >
              Bỏ chọn tất cả
            </button>
          )}
        </div>
      </div>

      {/* Responsive 2-Column Member Cards (1 col < 640px, 2 cols >= 640px) */}
      <div className="space-y-2.5">
        {canEdit && filteredMembers.length > 0 && (
          <label className="inline-flex items-center gap-2 px-1 text-xs font-medium text-slate-600 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={allVisibleSelected}
              onChange={toggleSelectAll}
              className="h-4 w-4 rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F]"
            />
            <span>Chọn tất cả ({filteredMembers.length})</span>
          </label>
        )}

        {filteredMembers.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2.5">
            <p className="text-sm text-slate-500">
              {selectedCategories !== null && selectedCategories.size === 0
                ? 'Chưa chọn phân loại độ tuổi nào.'
                : 'Không tìm thấy thành viên phù hợp.'}
            </p>
            {selectedCategories !== null && selectedCategories.size === 0 && (
              <button
                type="button"
                onClick={selectAllCategories}
                className="inline-flex items-center justify-center min-h-[38px] px-4 rounded-lg bg-[#1E3A5F] text-xs font-medium text-white hover:bg-[#162C49] transition-colors"
              >
                Chọn tất cả phân loại
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {filteredMembers.map((m, idx) => {
              const checked = selectedIds.has(m.id);
              const hasMeta = Boolean(m.baptismDate || m.phone || m.note);
              return (
                <div
                  key={m.id}
                  className={`bg-white border rounded-xl p-3 flex flex-col justify-between gap-2 transition-colors min-w-0 ${
                    checked && canEdit
                      ? 'border-[#1E3A5F] bg-[#E8F0FE]/25'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => toggleSelectOne(m.id)}
                          className="mt-0.5 min-h-[32px] min-w-[28px] -ml-1 flex items-center justify-center shrink-0"
                          aria-label={`Chọn ${m.fullName}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            readOnly
                            className="h-4 w-4 rounded border-slate-300 text-[#1E3A5F] pointer-events-none"
                          />
                        </button>
                      )}
                      <div className="min-w-0 flex-1">
                        <div
                          className="text-sm sm:text-[14.5px] font-semibold text-slate-900 leading-snug truncate"
                          title={m.fullName}
                        >
                          <span className="font-mono text-xs font-normal text-slate-400 mr-1.5 tabular-nums">
                            {idx + 1}.
                          </span>
                          {m.fullName}
                        </div>
                        <div className="mt-0.5 text-[11.5px] text-slate-500 truncate">
                          {m.group} · {m.category}
                        </div>
                      </div>
                    </div>

                    {canEdit && (
                      <div className="flex items-center gap-0.5 shrink-0 -mr-1 -mt-0.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(m)}
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#1E3A5F] transition-colors"
                          aria-label={`Sửa ${m.fullName}`}
                          title="Sửa / Chuyển tổ"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setSingleDeleteTarget(m)}
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-700 transition-colors"
                          aria-label={`Xóa ${m.fullName}`}
                          title="Xóa thành viên"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {hasMeta && (
                    <div className="pt-1.5 border-t border-slate-100 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] text-slate-600 min-w-0">
                      {m.baptismDate && (
                        <span className="font-mono tabular-nums whitespace-nowrap">
                          Báp-têm: {formatFullDateVN(m.baptismDate)}
                        </span>
                      )}
                      {m.phone && (
                        <span className="font-mono tabular-nums whitespace-nowrap">
                          {m.phone}
                        </span>
                      )}
                      {m.note && (
                        <span className="text-slate-500 truncate min-w-0" title={m.note}>
                          {m.note}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-2.5 sm:p-4">
          <div className="w-[95vw] sm:w-full sm:max-w-md max-h-[85dvh] overflow-y-auto rounded-2xl bg-white shadow-xl border border-slate-200">
            <div className="sticky top-0 z-10 flex items-center justify-between gap-4 bg-white border-b border-slate-100 px-4 sm:px-6 py-3.5 sm:py-4">
              <h2 className="text-base font-semibold text-slate-900">
                {editingMember ? 'Cập nhật thành viên' : 'Thêm thành viên mới'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Đóng"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Họ và tên <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  maxLength={100}
                  placeholder="vd: Nguyễn Văn An"
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                  autoFocus
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Tổ</label>
                  <select
                    value={form.group}
                    onChange={(e) => setForm({ ...form, group: e.target.value })}
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm text-slate-900 bg-white focus:border-[#1E3A5F] focus:outline-none"
                  >
                    {groups.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                    <option value="__CUSTOM__">+ Tổ khác...</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Phân loại
                  </label>
                  <select
                    value={form.category}
                    onChange={(e) =>
                      setForm({ ...form, category: e.target.value as MemberCategory })
                    }
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm text-slate-900 bg-white focus:border-[#1E3A5F] focus:outline-none"
                  >
                    {MEMBER_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {form.group === '__CUSTOM__' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Tên tổ mới
                  </label>
                  <input
                    type="text"
                    value={customGroup}
                    onChange={(e) => setCustomGroup(e.target.value)}
                    maxLength={40}
                    placeholder="vd: Tổ 5"
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Ngày báp-têm
                  </label>
                  <div className="relative">
                    <div className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm bg-white flex items-center justify-between gap-2 focus-within:border-[#1E3A5F] focus-within:ring-2 focus-within:ring-[#1E3A5F]/15">
                      <span className={form.baptismDate ? 'text-slate-900 tabular-nums' : 'text-slate-400'}>
                        {form.baptismDate ? formatDateVN(form.baptismDate) : 'dd/mm/yyyy'}
                      </span>
                      <Calendar className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                    </div>
                    <input
                      type="date"
                      value={form.baptismDate}
                      onChange={(e) => setForm({ ...form, baptismDate: e.target.value })}
                      aria-label="Chọn ngày báp-têm (dd/mm/yyyy)"
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    />
                  </div>
                  {form.baptismDate && (
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, baptismDate: '' })}
                      className="mt-1 text-[11px] text-slate-500 hover:text-red-600"
                    >
                      Xóa ngày
                    </button>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Điện thoại
                  </label>
                  <input
                    type="tel"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    maxLength={24}
                    placeholder="090x xxx xxx"
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Ghi chú
                </label>
                <textarea
                  rows={2}
                  value={form.note}
                  onChange={(e) => setForm({ ...form, note: e.target.value })}
                  maxLength={300}
                  placeholder="Trường học, công việc, lịch nhóm..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              {formError && <p className="text-xs font-medium text-red-700">{formError}</p>}

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[42px] px-4 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] px-5 rounded-lg bg-[#1E3A5F] text-sm font-medium text-white hover:bg-[#162C49]"
                >
                  {editingMember ? 'Lưu thay đổi' : 'Thêm thành viên'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Export PDF Modal */}
      {pdfModalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-2.5 sm:p-4">
          <div className="w-[95vw] sm:w-full sm:max-w-lg max-h-[85dvh] overflow-y-auto rounded-2xl bg-white shadow-xl border border-slate-200">
            <div className="sticky top-0 z-10 flex items-center justify-between gap-4 bg-white border-b border-slate-100 px-4 sm:px-6 py-3.5 sm:py-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Xuất danh sách thành viên (PDF)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {pdfIncludeStats
                    ? `Khổ A4 ngang · Kèm thống kê Tháng ${pdfStatsMonth}/${pdfStatsYear}`
                    : 'Khổ A4 dọc · Hỗ trợ đầy đủ dấu tiếng Việt'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !pdfBusyMode && setPdfModalOpen(false)}
                className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Đóng"
                disabled={Boolean(pdfBusyMode)}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-6 space-y-4">
              <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  Tổ đang lọc: <strong className="text-slate-900">{groupFilterLabel}</strong>
                </span>
                {searchQuery.trim() && (
                  <span>
                    Tìm kiếm: <strong className="text-slate-900">&ldquo;{searchQuery.trim()}&rdquo;</strong>
                  </span>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">
                    Chọn phân loại / độ tuổi sẽ xuất
                  </span>
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setPdfCategories(new Set(availableCategories))}
                      className="font-semibold text-[#1E3A5F] hover:underline"
                    >
                      Chọn tất cả
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() => setPdfCategories(new Set())}
                      className="font-semibold text-slate-600 hover:text-red-700 hover:underline"
                    >
                      Bỏ chọn
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {availableCategories.map((cat) => {
                    const checked = pdfCategories.has(cat);
                    const count = categoryCounts.get(cat) ?? 0;
                    return (
                      <label
                        key={cat}
                        className={`flex items-center justify-between gap-1.5 rounded-lg border px-2.5 py-2 text-xs cursor-pointer select-none transition-colors ${
                          checked
                            ? 'border-[#1E3A5F] bg-[#E8F0FE]/50 text-[#1E3A5F]'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => togglePdfCategory(cat)}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F] shrink-0"
                          />
                          <span className="truncate font-medium">{cat}</span>
                        </span>
                        <span className="font-mono tabular-nums text-[11px] opacity-75 shrink-0">
                          {count}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-semibold text-slate-700">
                  Tùy chọn nhóm danh sách trong file PDF
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { value: 'group', label: 'Nhóm theo Tổ' },
                      { value: 'category', label: 'Nhóm theo Phân loại' },
                      { value: 'none', label: 'Không nhóm' },
                    ] as const
                  ).map((opt) => (
                    <label
                      key={opt.value}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-2.5 text-xs font-medium cursor-pointer transition-colors ${
                        pdfGroupBy === opt.value
                          ? 'border-[#1E3A5F] bg-[#E8F0FE]/50 text-[#1E3A5F]'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="pdfGroupBy"
                        value={opt.value}
                        checked={pdfGroupBy === opt.value}
                        onChange={() => setPdfGroupBy(opt.value)}
                        className="h-3.5 w-3.5 text-[#1E3A5F] focus:ring-[#1E3A5F] shrink-0"
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Optional Monthly Attendance Statistics */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-3">
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={pdfIncludeStats}
                    onChange={(e) => setPdfIncludeStats(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F] shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs sm:text-[13px] font-semibold text-slate-900">
                      Kèm thống kê sinh hoạt trung bình trong tháng
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Tự động chuyển sang khổ <strong>A4 ngang</strong> và thêm dòng Tổng / Trung bình chung.
                    </div>
                  </div>
                </label>

                {pdfIncludeStats && (
                  <div className="pt-2.5 border-t border-slate-200 space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Tháng thống kê
                        </label>
                        <select
                          value={pdfStatsMonth}
                          onChange={(e) => setPdfStatsMonth(Number(e.target.value))}
                          className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-[#1E3A5F] focus:outline-none"
                        >
                          {Array.from({ length: 12 }, (_, idx) => idx + 1).map((mo) => (
                            <option key={mo} value={mo}>
                              Tháng {mo}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Năm
                        </label>
                        <select
                          value={pdfStatsYear}
                          onChange={(e) => setPdfStatsYear(Number(e.target.value))}
                          className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-[#1E3A5F] focus:outline-none"
                        >
                          {availableStatsYears.map((yr) => (
                            <option key={yr} value={yr}>
                              {yr}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div
                      className={`text-[11px] rounded-md px-2.5 py-1.5 border ${
                        pdfActiveWeeksCount > 0
                          ? 'bg-white border-slate-200 text-slate-600'
                          : 'bg-amber-50 border-amber-200 text-amber-900'
                      }`}
                    >
                      {pdfActiveWeeksCount > 0 ? (
                        <>
                          Tìm thấy <strong className="text-slate-900">{pdfActiveWeeksCount} tuần</strong> có dữ liệu điểm danh thực tế trong Tháng {pdfStatsMonth}/{pdfStatsYear}.
                        </>
                      ) : (
                        <>
                          Tháng {pdfStatsMonth}/{pdfStatsYear} chưa có dữ liệu điểm danh thực tế — các ô thống kê sẽ hiển thị &ldquo;—&rdquo;.
                        </>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-slate-600">
                          Hạng mục đưa vào PDF ({pdfSelectedMeetings.size}/7)
                        </span>
                        <div className="flex items-center gap-2 text-[11px]">
                          <button
                            type="button"
                            onClick={() =>
                              setPdfSelectedMeetings(new Set(MEETINGS.map((m) => m.key)))
                            }
                            className="font-semibold text-[#1E3A5F] hover:underline"
                          >
                            Chọn tất cả
                          </button>
                          <span className="text-slate-300">|</span>
                          <button
                            type="button"
                            onClick={() => setPdfSelectedMeetings(new Set())}
                            className="font-semibold text-slate-600 hover:text-red-700 hover:underline"
                          >
                            Bỏ chọn
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        {MEETINGS.map((mt) => {
                          const checked = pdfSelectedMeetings.has(mt.key);
                          return (
                            <label
                              key={mt.key}
                              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer select-none transition-colors ${
                                checked
                                  ? 'border-[#1E3A5F] bg-[#E8F0FE]/60 text-[#1E3A5F] font-medium'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => togglePdfMeeting(mt.key)}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F] shrink-0"
                              />
                              <span className="truncate">{mt.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-[11px] font-semibold text-slate-600">
                        Cách hiển thị số liệu
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        {(
                          [
                            { value: 'count', label: 'Số buổi tham dự' },
                            { value: 'percent', label: 'Phần trăm (%)' },
                          ] as const
                        ).map((opt) => (
                          <label
                            key={opt.value}
                            className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium cursor-pointer transition-colors ${
                              pdfStatDisplayMode === opt.value
                                ? 'border-[#1E3A5F] bg-white text-[#1E3A5F]'
                                : 'border-slate-200 bg-white/70 text-slate-600 hover:bg-white'
                            }`}
                          >
                            <input
                              type="radio"
                              name="pdfStatDisplayMode"
                              value={opt.value}
                              checked={pdfStatDisplayMode === opt.value}
                              onChange={() => setPdfStatDisplayMode(opt.value)}
                              className="h-3.5 w-3.5 text-[#1E3A5F] focus:ring-[#1E3A5F] shrink-0"
                            />
                            <span>{opt.label}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div
                className={`rounded-lg border px-3 py-2.5 text-xs flex items-center justify-between gap-2 ${
                  pdfMatchedMembers.length > 0 &&
                  (!pdfIncludeStats || pdfSelectedMeetings.size > 0)
                    ? 'border-[#C7D7F5] bg-[#E8F0FE]/40 text-[#1E3A5F]'
                    : 'border-amber-200 bg-amber-50 text-amber-900'
                }`}
              >
                <span>
                  {pdfMatchedMembers.length === 0
                    ? 'Không có thành viên nào khớp. Vui lòng chọn thêm phân loại.'
                    : pdfIncludeStats && pdfSelectedMeetings.size === 0
                    ? 'Vui lòng chọn ít nhất 1 hạng mục sinh hoạt.'
                    : 'Số thành viên sẽ xuất đúng theo bộ lọc:'}
                </span>
                <strong className="font-mono tabular-nums text-sm shrink-0">
                  {pdfMatchedMembers.length}
                </strong>
              </div>

              <div className="pt-1 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPdfModalOpen(false)}
                  disabled={Boolean(pdfBusyMode)}
                  className="min-h-[42px] px-4 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportPdf('share')}
                  disabled={isPdfExportDisabled}
                  className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 rounded-lg border border-[#1E3A5F]/30 bg-white text-sm font-medium text-[#1E3A5F] hover:bg-[#E8F0FE]/60 disabled:opacity-50"
                >
                  {pdfBusyMode === 'share' ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <Share2 className="w-4 h-4 shrink-0" />
                  )}
                  <span>{pdfBusyMode === 'share' ? 'Đang tạo...' : 'Chia sẻ PDF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportPdf('download')}
                  disabled={isPdfExportDisabled}
                  className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-5 rounded-lg bg-[#1E3A5F] text-sm font-medium text-white hover:bg-[#162C49] disabled:opacity-50"
                >
                  {pdfBusyMode === 'download' ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <FileDown className="w-4 h-4 shrink-0" />
                  )}
                  <span>{pdfBusyMode === 'download' ? 'Đang tạo...' : 'Tải PDF'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmDeleteOpen}
        title={`Xóa ${selectedIds.size} thành viên?`}
        description="Các thành viên đã chọn sẽ bị xóa khỏi danh sách và thống kê. Hành động này không thể hoàn tác."
        confirmLabel="Xóa đã chọn"
        cancelLabel="Hủy"
        danger
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setConfirmDeleteOpen(false)}
      />

      <ConfirmModal
        open={!!singleDeleteTarget}
        title={`Xóa thành viên "${singleDeleteTarget?.fullName ?? ''}"?`}
        description="Thành viên này sẽ bị xóa khỏi danh sách và thống kê. Hành động này không thể hoàn tác."
        confirmLabel="Xóa thành viên"
        cancelLabel="Hủy"
        danger
        onConfirm={() => void handleConfirmSingleDelete()}
        onCancel={() => setSingleDeleteTarget(null)}
      />
    </div>
  );
};
