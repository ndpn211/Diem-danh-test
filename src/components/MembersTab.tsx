import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileDown,
  Filter,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  Search,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import {
  AttendanceWeekDoc,
  createSafeId,
  isAttending,
  isExcludedInactiveGroup,
  isInStudentDorm,
  isStarAuxiliaryMember,
  MeetingKey,
  MEETINGS,
  Member,
  MemberCategory,
  MEMBER_CATEGORIES,
  MembershipStatus,
} from '../types';
import { clampYear, MIN_YEAR } from '../utils/year';
import { BaptismHistoryModal } from './BaptismHistoryModal';
import { ConfirmModal } from './ConfirmModal';
import { MemberCard } from './MemberCard';
import {
  parseBirthYearFromNote,
  parseGenderFromNote,
  buildDuplicateIndex,
  describeDuplicate,
  findNameMatches,
  type DupSource,
  type DuplicateInfo,
} from '../utils/duplicates';
import {
  dedupeBaptismRows,
  resolveMemberBaptism,
  type ResolvedMemberBaptism,
} from '../utils/baptismMatch';
import type { ParsedBaptismRow } from '../utils/excelImport';
import { FloatingQuickSearch } from './FloatingQuickSearch';
import { NsvBadge } from './NsvBadge';
import {
  computeMonthRosterLedger,
  getMemberStatusForMonth,
  makeMonthKey,
  shiftMonthKey,
} from '../utils/memberTurnover';
import {
  buildActiveMemberIdsInLastYear,
  classifyMemberActivityList,
} from '../utils/activityList';
import { DisplayPreferences } from '../hooks/useDisplayPrefs';
import { useBackButton } from '../hooks/useBackButton';
import {
  compareGroupsNatural,
  compareMembersByGroupThenNameAZ,
} from '../utils/sort';
import {
  exportMembersListToPDF,
  getActiveAttendanceWeeksForMonth,
  MemberPdfColumnKey,
  MemberPdfStatDisplayMode,
} from '../utils/memberPdfExport';

function getMemberCategoryKey(m: Member): string {
  return (m.category || '').trim() || 'Khác';
}

function formatBaptismMonthYear(iso: string): string {
  const m = (iso || '').trim().match(/^(\d{4})-(\d{2})/);
  if (!m) return '';
  return `${m[2]}/${m[1]}`;
}

function autoFormatMonthYearTyping(raw: string): string {
  const cleaned = raw.replace(/[^\d/]/g, '');
  if (cleaned.includes('/')) {
    const [p1, ...rest] = cleaned.split('/');
    return `${p1.slice(0, 2)}/${rest.join('').slice(0, 4)}`;
  }
  const digits = cleaned.slice(0, 6);
  if (digits.length > 2) {
    return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  }
  return digits;
}

function parseBaptismMonthYearInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // Accept MM/YYYY or M/YYYY
  const my = trimmed.match(/^(\d{1,2})\s*[/\-.]\s*(\d{4})$/);
  if (my) {
    const mo = Number(my[1]);
    const yr = Number(my[2]);
    if (mo >= 1 && mo <= 12 && yr >= 1900 && yr <= 2100) {
      return `${yr}-${String(mo).padStart(2, '0')}-01`;
    }
    return null;
  }

  // Accept compact MMYYYY
  const compact = trimmed.match(/^(\d{2})(\d{4})$/);
  if (compact) {
    const mo = Number(compact[1]);
    const yr = Number(compact[2]);
    if (mo >= 1 && mo <= 12 && yr >= 1900 && yr <= 2100) {
      return `${yr}-${String(mo).padStart(2, '0')}-01`;
    }
    return null;
  }

  // Accept full DD/MM/YYYY if pasted
  const dmy = trimmed.match(/^(\d{1,2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{4})$/);
  if (dmy) {
    const d = Number(dmy[1]);
    const mo = Number(dmy[2]);
    const yr = Number(dmy[3]);
    if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12 && yr >= 1900 && yr <= 2100) {
      return `${yr}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return null;
  }

  // Accept ISO YYYY-MM-DD or YYYY-MM
  const iso = trimmed.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
  if (iso) {
    const yr = Number(iso[1]);
    const mo = Number(iso[2]);
    const d = iso[3] ? Number(iso[3]) : 1;
    if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12 && yr >= 1900 && yr <= 2100) {
      return `${yr}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return null;
  }

  return null;
}

interface MembersTabProps {
  members: Member[];
  groups: string[];
  attendance?: Record<string, AttendanceWeekDoc>;
  onSaveMember: (member: Member, isNew: boolean) => Promise<void>;
  onDeleteMembers: (ids: string[]) => Promise<void>;
  /** Only Super Admin may delete members. */
  canDelete?: boolean;
  /** Super Admin + Admin of the 3 phòng nhóm may review duplicates. */
  canReviewDuplicates?: boolean;
  activeWorkspaceId?: string;
  onDeleteDuplicates?: (targets: { workspaceId: string; ids: string[] }[]) => Promise<boolean>;
  /** Members of the other phòng nhóm, used for cross-room duplicate warnings. */
  otherWorkspaces?: DupSource[];
  /** Optional staged rows from Baptism Excel sheets (display-only badge, never auto-overwrites). */
  baptismPreviewRows?: ParsedBaptismRow[];
  onDeleteGroup?: (groupName: string) => Promise<void>;
  displayPrefs: DisplayPreferences;
  canEdit?: boolean;
  isLeader?: boolean;
  assignedGroups?: string[];
  roleReady?: boolean;
  userKey?: string;
  onToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
  fabAddTrigger?: number;
  workspaceLabel?: string;
  workspaceSlug?: string;
  exportPdfTrigger?: number;
  onExportPdfTriggerHandled?: () => void;
}

function readMembersUrlParams() {
  if (typeof window === 'undefined') return null;
  try {
    return new URLSearchParams(window.location.search);
  } catch {
    return null;
  }
}

const EMPTY_FORM = {
  fullName: '',
  group: 'Tổ 1',
  category: 'SV1' as MemberCategory,
  baptismDate: '',
  phone: '',
  note: '',
  membershipStatus: 'active' as MembershipStatus,
  isActive: true,
  inStudentDorm: false,
  isStarUnlisted: false,
};

export const MembersTab: React.FC<MembersTabProps> = ({
  members,
  groups,
  attendance = {},
  onSaveMember,
  onDeleteMembers,
  canDelete = false,
  canReviewDuplicates = false,
  activeWorkspaceId,
  onDeleteDuplicates,
  otherWorkspaces = [],
  baptismPreviewRows = [],
  onDeleteGroup,
  canEdit = true,
  isLeader = false,
  assignedGroups = [],
  roleReady = true,
  userKey = 'guest',
  onToast,
  fabAddTrigger = 0,
  workspaceLabel = 'PN Tân Phú',
  workspaceSlug = 'PNTanPhu',
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const sortedGroups = useMemo(
    () => [...groups].sort(compareGroupsNatural),
    [groups]
  );

  const [groupFilter, setGroupFilter] = useState<string>(() => {
    const p = readMembersUrlParams();
    const g = p?.get('grp');
    if (g) return g;
    if (!roleReady) return 'ALL';
    if (isLeader && assignedGroups.length > 0) return assignedGroups[0];
    return 'ALL';
  });
  const hasInitializedFilterRef = useRef<boolean>(roleReady || Boolean(readMembersUrlParams()?.get('grp')));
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
  const isSelectionMode = canEdit && selectedIds.size > 0;
  const longPressTimerRef = useRef<number | null>(null);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickIdRef = useRef<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [baptismInput, setBaptismInput] = useState('');
  const [customGroup, setCustomGroup] = useState('');
  const [formError, setFormError] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [confirmDeleteGroupOpen, setConfirmDeleteGroupOpen] = useState(false);
  const [singleDeleteTarget, setSingleDeleteTarget] = useState<Member | null>(null);

  // PDF Export Modal state
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [baptismModalOpen, setBaptismModalOpen] = useState(false);
  const [filterYear, setFilterYear] = useState<number>(() => {
    const rawStr = readMembersUrlParams()?.get('my');
    if (rawStr !== null && rawStr !== undefined && rawStr !== '') {
      return clampYear(Number(rawStr));
    }
    return clampYear(new Date().getFullYear());
  });
  const [filterMonth, setFilterMonth] = useState<number>(() => {
    const raw = Number(readMembersUrlParams()?.get('mm'));
    return Number.isInteger(raw) && raw >= 1 && raw <= 12 ? raw : new Date().getMonth() + 1;
  });
  const [monthStatusFilter, setMonthStatusFilter] = useState<'ALL' | 'ACTIVE' | 'JOINED' | 'LEFT'>(() => {
    const raw = readMembersUrlParams()?.get('mst');
    return raw === 'ACTIVE' || raw === 'JOINED' || raw === 'LEFT' ? raw : 'ALL';
  });
  const [listScope, setListScope] = useState<
    'official' | 'star' | 'dsChinh' | 'dsPhu' | 'inactive' | 'baptism2026' | 'all'
  >(() => {
    const raw = readMembersUrlParams()?.get('scope');
    return raw === 'star' ||
      raw === 'dsChinh' ||
      raw === 'dsPhu' ||
      raw === 'inactive' ||
      raw === 'baptism2026' ||
      raw === 'all'
      ? raw
      : 'official';
  });
  const [baptismFilter, setBaptismFilter] = useState<string>(() => {
    const raw = readMembersUrlParams()?.get('bt');
    if (
      raw === 'HAS' ||
      raw === 'NONE' ||
      raw === 'MONTH' ||
      (raw && /^(?:YEAR:\d{4}|MONTH:\d{4}-\d{2})$/.test(raw))
    ) {
      return raw;
    }
    return 'ALL';
  });
  const [nsvFilter, setNsvFilter] = useState<'ALL' | 'YES' | 'NO'>(() => {
    const raw = readMembersUrlParams()?.get('nsv');
    return raw === 'YES' || raw === 'NO' ? raw : 'ALL';
  });
  const [missingFilter, setMissingFilter] = useState<'ALL' | 'NO_GROUP' | 'NO_NSV'>(() => {
    const raw = readMembersUrlParams()?.get('miss');
    return raw === 'NO_GROUP' || raw === 'NO_NSV' ? raw : 'ALL';
  });
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkEditSaving, setBulkEditSaving] = useState(false);
  const [bulkGroup, setBulkGroup] = useState('');
  const [bulkCategory, setBulkCategory] = useState('');
  const [bulkNsv, setBulkNsv] = useState<'KEEP' | 'YES' | 'NO'>('KEEP');
  const [bulkKind, setBulkKind] = useState<'KEEP' | 'OFFICIAL' | 'SECONDARY'>('KEEP');
  const [bulkStatus, setBulkStatus] = useState<'KEEP' | MembershipStatus>('KEEP');
  const [dupOnly, setDupOnly] = useState<boolean>(() => readMembersUrlParams()?.get('dup') === '1');
  const [dupModalMemberId, setDupModalMemberId] = useState<string | null>(null);
  const [dupResolving, setDupResolving] = useState(false);
  const [dupAckKey, setDupAckKey] = useState('');
  const [meetingFilters, setMeetingFilters] = useState<Partial<Record<MeetingKey, 'YES' | 'NO'>>>({});
  const [advancedFilterOpen, setAdvancedFilterOpen] = useState(false);
  const [birthYear, setBirthYear] = useState('');
  const [gender, setGender] = useState<'' | 'Nam' | 'Nữ'>('');
  const [selectPicker, setSelectPicker] = useState<null | 'group' | 'category' | 'status'>(null);

  useBackButton(modalOpen, () => setModalOpen(false));
  useBackButton(pdfModalOpen, () => setPdfModalOpen(false));
  useBackButton(advancedFilterOpen, () => setAdvancedFilterOpen(false));
  useBackButton(Boolean(selectPicker), () => setSelectPicker(null));
  useBackButton(bulkEditOpen, () => {
    if (!bulkEditSaving) setBulkEditOpen(false);
  });
  const [pdfColumns, setPdfColumns] = useState<Set<MemberPdfColumnKey>>(
    () => new Set<MemberPdfColumnKey>(['group', 'category', 'baptism', 'status', 'phone', 'note'])
  );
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
      if (groupFilter !== 'ALL') {
        if (groupFilter === 'Chưa phân tổ') {
          const g = (m.group || '').trim();
          if (g && !/^chưa (?:phân|có) tổ$/i.test(g)) return false;
        } else if (m.group !== groupFilter) {
          return false;
        }
      }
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

  const filterMonthKey = makeMonthKey(filterYear, filterMonth);

  const dedupedBaptismPreviewRows = useMemo(
    () => dedupeBaptismRows(baptismPreviewRows),
    [baptismPreviewRows]
  );

  const baptismInfoByMember = useMemo(() => {
    const map = new Map<string, ResolvedMemberBaptism>();
    for (const m of members) {
      map.set(m.id, resolveMemberBaptism(m, dedupedBaptismPreviewRows));
    }
    return map;
  }, [members, dedupedBaptismPreviewRows]);

  const memberMeetingMaskInMonth = useMemo(() => {
    const map = new Map<string, number>();
    Object.values(attendance).forEach((doc) => {
      if (!doc || doc.year !== filterYear || doc.month !== filterMonth) return;
      Object.entries(doc.records).forEach(([mid, mask]) => {
        if (mask > 0) {
          map.set(mid, (map.get(mid) ?? 0) | mask);
        }
      });
    });
    return map;
  }, [attendance, filterYear, filterMonth]);

  const activeIdsInLastYear = useMemo(
    () => buildActiveMemberIdsInLastYear(attendance),
    [attendance]
  );

  const {
    officialMembers,
    officialCurrentCount,
    starMembers,
    dsChinhMembers,
    dsPhuMembers,
    inactiveGroupMembers,
    baptismYearMembers,
    scopedMembers,
  } = useMemo(() => {
    const official: Member[] = [];
    const star: Member[] = [];
    const dsChinh: Member[] = [];
    const dsPhu: Member[] = [];
    const inactive: Member[] = [];
    const btYear: Member[] = [];
    let officialCurrent = 0;
    const targetYearStr = String(filterYear);
    for (const m of baseFilteredMembers) {
      if (isExcludedInactiveGroup(m.group)) {
        inactive.push(m);
      }
      if (isStarAuxiliaryMember(m)) {
        star.push(m);
      } else {
        official.push(m);
        if (getMemberStatusForMonth(m, filterMonthKey) !== 'left') {
          officialCurrent += 1;
        }
      }
      if (classifyMemberActivityList(m, activeIdsInLastYear) === 'main') {
        dsChinh.push(m);
      } else {
        dsPhu.push(m);
      }
      const info = baptismInfoByMember.get(m.id);
      if (info?.isBaptized && info.year === targetYearStr) {
        btYear.push(m);
      }
    }
    const scoped =
      listScope === 'official'
        ? official
        : listScope === 'star'
        ? star
        : listScope === 'dsChinh'
        ? dsChinh
        : listScope === 'dsPhu'
        ? dsPhu
        : listScope === 'inactive'
        ? inactive
        : listScope === 'baptism2026'
        ? btYear
        : baseFilteredMembers;
    return {
      officialMembers: official,
      officialCurrentCount: officialCurrent,
      starMembers: star,
      dsChinhMembers: dsChinh,
      dsPhuMembers: dsPhu,
      inactiveGroupMembers: inactive,
      baptismYearMembers: btYear,
      scopedMembers: scoped,
    };
  }, [baseFilteredMembers, listScope, baptismInfoByMember, filterYear, filterMonthKey, activeIdsInLastYear]);

  const statusCounts = useMemo(() => {
    let active = 0;
    let joined = 0;
    let left = 0;
    for (const m of scopedMembers) {
      const st = getMemberStatusForMonth(m, filterMonthKey);
      const baptizedThisMonth = baptismInfoByMember.get(m.id)?.monthKey === filterMonthKey;
      if (st === 'new_transfer') {
        joined += 1;
        active += 1;
      } else if (st === 'left') {
        if (baptizedThisMonth) active += 1;
        left += 1;
      } else {
        active += 1;
      }
    }
    return { active, joined, left };
  }, [scopedMembers, filterMonthKey, baptismInfoByMember]);

  const reconcileCounts = useMemo(() => {
    let officialActive = 0;
    let officialLeft = 0;
    let starCount = 0;
    let noGroup = 0;
    let noNsv = 0;
    for (const m of baseFilteredMembers) {
      const g = (m.group || '').trim();
      if (!g || /^chưa (?:phân|có) tổ$/i.test(g)) noGroup += 1;
      if (/^SV[1-6]$/i.test((m.category || '').trim()) && typeof m.inStudentDorm !== 'boolean') {
        noNsv += 1;
      }
      if (isStarAuxiliaryMember(m)) {
        starCount += 1;
      } else if (getMemberStatusForMonth(m, filterMonthKey) === 'left') {
        officialLeft += 1;
      } else {
        officialActive += 1;
      }
    }
    return {
      officialActive,
      officialLeft,
      starCount,
      total: baseFilteredMembers.length,
      noGroup,
      noNsv,
    };
  }, [baseFilteredMembers, filterMonthKey]);

  const monthLedger = useMemo(
    () =>
      computeMonthRosterLedger({
        members: baseFilteredMembers,
        attendance,
        year: filterYear,
        month: filterMonth,
      }),
    [baseFilteredMembers, attendance, filterYear, filterMonth]
  );

  const activeMeetingFilterCount = useMemo(
    () => Object.values(meetingFilters).filter(Boolean).length,
    [meetingFilters]
  );

  const activeExtraFilterCount =
    (baptismFilter !== 'ALL' ? 1 : 0) +
    (nsvFilter !== 'ALL' ? 1 : 0) +
    (missingFilter !== 'ALL' ? 1 : 0) +
    (dupOnly ? 1 : 0) +
    activeMeetingFilterCount;

  const hasAnyFilterActive =
    groupFilter !== 'ALL' ||
    selectedCategories !== null ||
    monthStatusFilter !== 'ALL' ||
    listScope !== 'official' ||
    searchQuery.trim() !== '' ||
    activeExtraFilterCount > 0;

  const handleClearAllFilters = () => {
    setGroupFilter('ALL');
    setSelectedCategories(null);
    setMonthStatusFilter('ALL');
    setListScope('official');
    setSearchQuery('');
    setBaptismFilter('ALL');
    setNsvFilter('ALL');
    setMissingFilter('ALL');
    setDupOnly(false);
    setMeetingFilters({});
  };

  const togglePdfColumn = (key: MemberPdfColumnKey) => {
    setPdfColumns((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const duplicateIndex = useMemo(
    () =>
      canReviewDuplicates
        ? buildDuplicateIndex(members, workspaceLabel, otherWorkspaces)
        : new Map<string, DuplicateInfo>(),
    [canReviewDuplicates, members, workspaceLabel, otherWorkspaces]
  );
  useBackButton(dupModalMemberId !== null, () => setDupModalMemberId(null));

  // Keep selectedIds free of deleted members
  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const alive = new Set(members.map((m) => m.id));
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (alive.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [members]);

  // Avoid getting stuck on an empty screen after resolving the last duplicate
  useEffect(() => {
    if (dupOnly && duplicateIndex.size === 0) {
      setDupOnly(false);
    }
  }, [dupOnly, duplicateIndex.size]);

  // Sync active filter state & month/year/workspace to URL without clobbering useBackButton state
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const params = new URLSearchParams(window.location.search);
      params.set('ws', workspaceSlug);
      params.set('my', String(filterYear));
      params.set('mm', String(filterMonth));
      if (listScope !== 'official') params.set('scope', listScope);
      else params.delete('scope');
      if (monthStatusFilter !== 'ALL') params.set('mst', monthStatusFilter);
      else params.delete('mst');
      if (baptismFilter !== 'ALL') params.set('bt', baptismFilter);
      else params.delete('bt');
      if (nsvFilter !== 'ALL') params.set('nsv', nsvFilter);
      else params.delete('nsv');
      if (missingFilter !== 'ALL') params.set('miss', missingFilter);
      else params.delete('miss');
      if (dupOnly) params.set('dup', '1');
      else params.delete('dup');
      if (groupFilter !== 'ALL') params.set('grp', groupFilter);
      else params.delete('grp');

      const qs = params.toString();
      const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
      const curUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (nextUrl !== curUrl) {
        window.history.replaceState(window.history.state, '', nextUrl);
      }
    } catch {
      // Ignore history API restrictions
    }
  }, [
    workspaceSlug,
    filterYear,
    filterMonth,
    listScope,
    monthStatusFilter,
    baptismFilter,
    nsvFilter,
    missingFilter,
    dupOnly,
    groupFilter,
  ]);

  const activeFilterLabels = useMemo(() => {
    const labels: string[] = [];
    if (listScope === 'star') labels.push('Thành viên phụ');
    else if (listScope === 'dsChinh') labels.push('Danh sách chính (12T)');
    else if (listScope === 'dsPhu') labels.push('Danh sách phụ (>1 năm)');
    else if (listScope === 'inactive') labels.push('Ngừng sinh hoạt');
    else if (listScope === 'baptism2026') labels.push(`Báp-tem ${filterYear}`);
    else if (listScope === 'all') labels.push('Tất cả');
    if (groupFilter !== 'ALL') labels.push(groupFilter);
    if (selectedCategories !== null) labels.push(`${selectedCategories.size} nhóm tuổi`);
    if (monthStatusFilter === 'ACTIVE') labels.push('Đang sinh hoạt');
    else if (monthStatusFilter === 'JOINED') labels.push('Mới vào');
    else if (monthStatusFilter === 'LEFT') labels.push('Rời đi');
    if (baptismFilter === 'HAS') labels.push('Mới báp-têm');
    else if (baptismFilter === 'NONE') labels.push('Chưa báp-têm');
    else if (baptismFilter === 'MONTH') labels.push(`BT T${String(filterMonth).padStart(2, '0')}/${filterYear}`);
    else if (baptismFilter.startsWith('MONTH:')) {
      const mk = baptismFilter.slice(6);
      const [y, mo] = mk.split('-');
      labels.push(y && mo ? `BT T${mo}/${y}` : `BT ${mk}`);
    }
    else if (baptismFilter.startsWith('YEAR:')) labels.push(`BT ${baptismFilter.slice(5)}`);
    if (nsvFilter === 'YES') labels.push('Đang ở NSV');
    else if (nsvFilter === 'NO') labels.push('Không ở NSV');
    if (missingFilter === 'NO_GROUP') labels.push('Chưa phân tổ');
    else if (missingFilter === 'NO_NSV') labels.push('Chưa xác nhận NSV');
    if (dupOnly) labels.push('Trùng tên');
    if (activeMeetingFilterCount > 0) labels.push(`${activeMeetingFilterCount} hạng mục sinh hoạt`);
    if (searchQuery.trim()) labels.push(`“${searchQuery.trim()}”`);
    return labels;
  }, [
    listScope,
    groupFilter,
    selectedCategories,
    monthStatusFilter,
    baptismFilter,
    filterMonth,
    filterYear,
    nsvFilter,
    missingFilter,
    dupOnly,
    activeMeetingFilterCount,
    searchQuery,
  ]);

  const baptismCounts = useMemo(() => {
    let has = 0;
    let none = 0;
    let inCurrentMonth = 0;
    const yearMap = new Map<string, number>();
    const byMonthKey = new Map<string, number>();
    for (const m of scopedMembers) {
      const info = baptismInfoByMember.get(m.id);
      if (info?.isBaptized) {
        has += 1;
        if (info.year) {
          yearMap.set(info.year, (yearMap.get(info.year) ?? 0) + 1);
        }
        if (info.monthKey) {
          byMonthKey.set(info.monthKey, (byMonthKey.get(info.monthKey) ?? 0) + 1);
        }
        if (info.monthKey === filterMonthKey) {
          inCurrentMonth += 1;
        }
      } else {
        none += 1;
      }
    }
    const byYear = Array.from(yearMap.entries()).sort((a, b) => b[0].localeCompare(a[0]));
    return { has, none, inCurrentMonth, byYear, byMonthKey, yearMap };
  }, [scopedMembers, baptismInfoByMember, filterMonthKey]);

  const filteredMembers = useMemo(() => {
    return scopedMembers
      .filter((m) => {
        if (selectedCategories !== null && !selectedCategories.has(getMemberCategoryKey(m))) {
          return false;
        }
        const bInfo = baptismInfoByMember.get(m.id);
        const baptizedThisMonth = bInfo?.monthKey === filterMonthKey;
        const st = getMemberStatusForMonth(m, filterMonthKey);
        if (monthStatusFilter === 'ACTIVE' && !(st === 'active' || st === 'new_transfer' || baptizedThisMonth)) return false;
        if (monthStatusFilter === 'JOINED' && !(st === 'new_transfer' || baptizedThisMonth)) return false;
        if (monthStatusFilter === 'LEFT' && st !== 'left') return false;

        if (baptismFilter !== 'ALL') {
          if (baptismFilter === 'HAS' && !bInfo?.isBaptized) return false;
          if (baptismFilter === 'NONE' && bInfo?.isBaptized) return false;
          if (baptismFilter === 'MONTH' && !baptizedThisMonth) return false;
          if (baptismFilter.startsWith('MONTH:')) {
            const targetMk = baptismFilter.slice(6);
            if (!bInfo?.isBaptized || bInfo.monthKey !== targetMk) return false;
          }
          if (baptismFilter.startsWith('YEAR:')) {
            const targetYr = baptismFilter.slice(5);
            if (!bInfo?.isBaptized || bInfo.year !== targetYr) return false;
          }
        }

        if (nsvFilter === 'YES' && !isInStudentDorm(m)) return false;
        if (nsvFilter === 'NO' && (!/^SV[1-6]$/i.test((m.category || '').trim()) || isInStudentDorm(m))) return false;
        if (missingFilter === 'NO_GROUP') {
          const g = (m.group || '').trim();
          if (g && !/^chưa (?:phân|có) tổ$/i.test(g)) return false;
        } else if (missingFilter === 'NO_NSV') {
          if (!/^SV[1-6]$/i.test((m.category || '').trim()) || typeof m.inStudentDorm === 'boolean') return false;
        }
        if (dupOnly && !duplicateIndex.has(m.id)) return false;

        if (activeMeetingFilterCount > 0) {
          const mask = memberMeetingMaskInMonth.get(m.id) ?? 0;
          for (const mt of MEETINGS) {
            const req = meetingFilters[mt.key];
            if (!req) continue;
            const attended = isAttending(mask, mt.bit);
            if (req === 'YES' && !attended) return false;
            if (req === 'NO' && attended) return false;
          }
        }
        return true;
      })
      .sort(compareMembersByGroupThenNameAZ);
  }, [
    scopedMembers,
    selectedCategories,
    monthStatusFilter,
    filterMonthKey,
    baptismFilter,
    baptismInfoByMember,
    nsvFilter,
    missingFilter,
    dupOnly,
    duplicateIndex,
    meetingFilters,
    activeMeetingFilterCount,
    memberMeetingMaskInMonth,
  ]);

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

  const groupFilterLabel =
    groupFilter === 'ALL' ? 'Tất cả các tổ' : groupFilter;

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

  const pdfEligibleMembers = useMemo(() => {
    return filteredMembers.filter((m) => {
      if (isExcludedInactiveGroup(m.group)) return false;
      if (monthStatusFilter === 'LEFT') return true;
      return getMemberStatusForMonth(m, filterMonthKey) !== 'left';
    });
  }, [filteredMembers, filterMonthKey, monthStatusFilter]);

  const pdfExcludedInactiveCount = filteredMembers.length - pdfEligibleMembers.length;

  const pdfMatchedMembers = pdfEligibleMembers;

  const isPdfExportDisabled =
    pdfMatchedMembers.length === 0 ||
    (pdfIncludeStats && pdfSelectedMeetings.size === 0) ||
    Boolean(pdfBusyMode);

  const handleExportPdf = async (mode: 'download' | 'share') => {
    if (isPdfExportDisabled) return;
    setPdfBusyMode(mode);
    try {
      const orderedMeetings = MEETINGS.filter((mt) =>
        pdfSelectedMeetings.has(mt.key)
      ).map((mt) => mt.key);

      const result = await exportMembersListToPDF({
        members: pdfMatchedMembers,
        selectedCategories: activeCategoryList,
        allCategories: availableCategories,
        groupFilterLabel,
        searchQuery,
        groupBy: 'none',
        selectedColumns: Array.from(pdfColumns),
        referenceMonthKey: filterMonthKey,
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
        workspaceLabel,
        workspaceSlug,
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

  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pointerStartRef.current = null;
  };

  const handleCardPointerDown = (e: React.PointerEvent, id: string) => {
    if (!canEdit) return;
    // Only primary button / touch, ignore interactive buttons inside the card
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if ((e.target as HTMLElement).closest('button, input, a, select, textarea')) return;

    cancelLongPress();
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      pointerStartRef.current = null;
      suppressClickIdRef.current = id;
      navigator.vibrate?.(30);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.add(id);
        return next;
      });
    }, 500);
  };

  const handleCardPointerMove = (e: React.PointerEvent) => {
    if (!pointerStartRef.current) return;
    const dx = Math.abs(e.clientX - pointerStartRef.current.x);
    const dy = Math.abs(e.clientY - pointerStartRef.current.y);
    if (dx > 10 || dy > 10) {
      cancelLongPress();
    }
  };

  const handleCardClick = (e: React.MouseEvent, member: Member) => {
    if (canReviewDuplicates && duplicateIndex.has(member.id) && !isSelectionMode && !e.ctrlKey && !e.metaKey) {
      if ((e.target as HTMLElement).closest('button, input, a, select, textarea')) return;
      if (suppressClickIdRef.current === member.id) {
        suppressClickIdRef.current = null;
        return;
      }
      setDupModalMemberId(member.id);
      return;
    }
    if (!canEdit) return;
    if ((e.target as HTMLElement).closest('button, input, a, select, textarea')) return;

    if (suppressClickIdRef.current === member.id) {
      suppressClickIdRef.current = null;
      return;
    }

    if (e.ctrlKey || e.metaKey || isSelectionMode) {
      e.preventDefault();
      toggleSelectOne(member.id);
      return;
    }

    openEditModal(member);
  };

  const openAddModal = () => {
    setEditingMember(null);
    setForm({ ...EMPTY_FORM, group: groups[0] || 'Tổ 1' });
    setBaptismInput('');
    setBirthYear('');
    setGender('');
    setCustomGroup('');
    setFormError('');
    setSelectPicker(null);
    setModalOpen(true);
  };

  const prevFabTriggerRef = useRef(fabAddTrigger);
  useEffect(() => {
    if (fabAddTrigger > 0 && fabAddTrigger !== prevFabTriggerRef.current && canEdit) {
      openAddModal();
    }
    prevFabTriggerRef.current = fabAddTrigger;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fabAddTrigger, canEdit]);

  const openEditModal = (m: Member) => {
    const rawNote = m.note || '';
    const yearMatch = rawNote.match(/(?:NS[:\s]*)?((?:19|20)\d{2})/i);
    const genderMatch = rawNote.match(/(?:^|[\s·\-/,])(Nam|Nữ|Nu)(?:$|[\s·\-/,])/i);
    const parsedGender: '' | 'Nam' | 'Nữ' = genderMatch
      ? genderMatch[1].toLowerCase() === 'nam'
        ? 'Nam'
        : 'Nữ'
      : '';
    setEditingMember(m);
    setForm({
      fullName: m.fullName,
      group: m.group,
      category: m.category,
      baptismDate: m.baptismDate || '',
      phone: m.phone || '',
      note: rawNote,
      membershipStatus: getMemberStatusForMonth(m, filterMonthKey),
      isActive: m.isActive,
      inStudentDorm: isInStudentDorm(m),
      isStarUnlisted: isStarAuxiliaryMember(m),
    });
    setBaptismInput(formatBaptismMonthYear(m.baptismDate || ''));
    setBirthYear(yearMatch ? yearMatch[1] : '');
    setGender(parsedGender);
    setCustomGroup('');
    setFormError('');
    setDupAckKey('');
    setSelectPicker(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = form.fullName.trim();
    if (!name) {
      setFormError('Vui lòng nhập Họ và tên thành viên.');
      return;
    }
    const parsedBaptism = parseBaptismMonthYearInput(baptismInput);
    if (parsedBaptism === null) {
      setFormError('Tháng/Năm báp-têm không hợp lệ (nhập dạng MM/YYYY, vd: 06/2026).');
      return;
    }
    const cleanBirthYear = birthYear.replace(/\D/g, '').slice(0, 4);
    if (cleanBirthYear && cleanBirthYear.length !== 4) {
      setFormError('Năm sinh không hợp lệ (nhập 4 chữ số, vd: 2005).');
      return;
    }
    const composedNote = [
      cleanBirthYear ? `NS: ${cleanBirthYear}` : '',
      gender || '',
      form.isStarUnlisted ? '* Phụ' : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const finalGroup = (form.group === '__CUSTOM__' ? customGroup : form.group).trim() || 'Chưa phân tổ';
    const nextMonthlyStatuses: Record<string, MembershipStatus> = {
      ...(editingMember?.monthlyStatuses ?? {}),
      [filterMonthKey]: form.membershipStatus,
    };
    const member: Member = {
      id: editingMember ? editingMember.id : createSafeId('m'),
      fullName: name,
      group: finalGroup,
      category: form.category,
      baptismDate: parsedBaptism,
      phone: form.phone.trim(),
      note: composedNote,
      membershipStatus: editingMember?.membershipStatus ?? 'active',
      monthlyStatuses: nextMonthlyStatuses,
      isActive: editingMember
        ? editingMember.isActive
        : true,
      inStudentDorm: form.inStudentDorm,
      ...(form.isStarUnlisted ? { isStarUnlisted: true } : {}),
      ...(editingMember?.activeMonths ? { activeMonths: editingMember.activeMonths } : {}),
    };
    const matches = findNameMatches(
      name,
      editingMember?.id,
      members,
      workspaceLabel,
      otherWorkspaces,
      cleanBirthYear,
      gender
    );
    if (matches.length > 0) {
      const key = `${name}|${cleanBirthYear}|${gender}|${matches.length}`;
      if (dupAckKey !== key) {
        const where = Array.from(new Set(matches.map((x) => x.workspace))).join(', ');
        const strong = matches.some((x) => x.strong);
        setFormError(
          `⚠ ${strong ? 'TRÙNG CẢ Họ tên + Năm sinh + Giới tính' : 'Trùng tên'} với thành viên đã có tại: ${where}. Bấm lưu lần nữa nếu vẫn muốn lưu.`
        );
        setDupAckKey(key);
        return;
      }
    }
    await onSaveMember(member, !editingMember);
    setModalOpen(false);
  };

  const handleConfirmDelete = async () => {
    const ids = Array.from(selectedIds);
    setConfirmDeleteOpen(false);
    if (!canDelete) {
      onToast?.('Chỉ Super Admin mới có quyền xóa danh sách', 'error');
      return;
    }
    try {
      await onDeleteMembers(ids);
    } catch (err) {
      console.error('Delete members failed', err);
    }
    setSelectedIds(new Set());
  };

  const handleConfirmSingleDelete = async () => {
    if (!singleDeleteTarget) return;
    const id = singleDeleteTarget.id;
    setSingleDeleteTarget(null);
    if (!canDelete) {
      onToast?.('Chỉ Super Admin mới có quyền xóa danh sách', 'error');
      return;
    }
    try {
      await onDeleteMembers([id]);
    } catch (err) {
      console.error('Delete member failed', err);
    }
    setSelectedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  return (
    <div className="space-y-3 sm:space-y-4 min-w-0 max-w-full overflow-x-clip">
      {/* Toolbar */}
      <div className="bg-m3-surface-low rounded-2xl p-2.5 sm:p-3.5 space-y-2 sm:space-y-2.5 border border-m3-outline-variant/45 m3-transition min-w-0 max-w-full overflow-x-clip">
        {/* Row 1: Month Stepper + Search + Bộ lọc (+ desktop Add) */}
        <div className="flex items-center gap-1.5 w-full min-w-0">
          <div className="inline-flex items-center rounded-full bg-m3-surface-high p-0.5 shrink-0">
            <button
              type="button"
              disabled={filterYear <= MIN_YEAR && filterMonth <= 1}
              onClick={() => {
                const next = shiftMonthKey(filterYear, filterMonth, -1);
                if (next.year < MIN_YEAR) return;
                setFilterYear(next.year);
                setFilterMonth(next.month);
              }}
              aria-label="Tháng trước"
              className="h-7 w-7 inline-flex items-center justify-center rounded-full text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 disabled:opacity-35 disabled:pointer-events-none m3-transition shrink-0"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="text-center text-xs font-semibold tabular-nums text-m3-on-surface px-1 sm:px-2 py-1 whitespace-nowrap">
              <span className="sm:hidden">T{filterMonth}/{filterYear}</span>
              <span className="hidden sm:inline">Tháng {filterMonth} / {filterYear}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                const next = shiftMonthKey(filterYear, filterMonth, 1);
                setFilterYear(next.year);
                setFilterMonth(next.month);
              }}
              aria-label="Tháng sau"
              className="h-7 w-7 inline-flex items-center justify-center rounded-full text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 m3-transition shrink-0"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="relative flex-1 min-w-0 sm:max-w-xs">
            <Search className="w-3.5 h-3.5 text-m3-on-variant absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm tên..."
              className="w-full min-h-[32px] rounded-full bg-m3-surface-high pl-8 pr-2.5 py-1.5 text-xs text-m3-on-surface placeholder:text-m3-on-variant focus:bg-m3-surface-highest focus:outline-none focus:ring-2 focus:ring-m3-primary/40 m3-transition"
            />
          </div>

          <div className="flex items-center gap-1.5 shrink-0 sm:ml-auto">
            {(() => {
              const badgeCount =
                activeExtraFilterCount +
                (groupFilter !== 'ALL' ? 1 : 0) +
                (monthStatusFilter !== 'ALL' ? 1 : 0) +
                (!isAllCategoriesSelected ? 1 : 0);
              return (
                <button
                  type="button"
                  onClick={() => setAdvancedFilterOpen(true)}
                  className={`min-h-[32px] inline-flex items-center justify-center gap-1 rounded-full px-2.5 sm:px-3.5 py-1.5 text-xs font-semibold m3-transition whitespace-nowrap shrink-0 ${
                    badgeCount > 0
                      ? 'bg-m3-primary-container text-m3-on-primary-container ring-1 ring-m3-primary/40'
                      : 'bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest'
                  }`}
                >
                  <Filter className="w-3.5 h-3.5 shrink-0" />
                  <span>Bộ lọc{badgeCount > 0 ? ` (${badgeCount})` : ''}</span>
                </button>
              );
            })()}

            {canEdit && (
              <button
                type="button"
                onClick={openAddModal}
                className="hidden sm:inline-flex min-h-[32px] items-center justify-center gap-1.5 rounded-full bg-m3-primary px-3.5 py-1.5 text-xs font-semibold text-m3-on-primary hover:bg-m3-primary-hover m3-transition whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>Thêm thành viên</span>
              </button>
            )}
          </div>
        </div>

        {/* Row 2: 4 scope tabs strictly on 1 scrollable horizontal row */}
        <div
          role="tablist"
          aria-label="Phân loại thành viên"
          className="flex w-full sm:w-fit max-w-full flex-nowrap items-center gap-1 overflow-x-auto overscroll-x-contain scroll-smooth rounded-full bg-m3-surface-high p-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={listScope === 'official'}
            onClick={() => setListScope('official')}
            className={`inline-flex min-h-[34px] shrink-0 items-center justify-center whitespace-nowrap rounded-full px-3 sm:px-3.5 text-xs sm:text-[13px] font-semibold leading-none m3-transition select-none ${
              listScope === 'official'
                ? 'bg-m3-primary-container text-m3-on-primary-container'
                : 'bg-transparent text-m3-on-variant hover:text-m3-on-surface hover:bg-black/5 dark:hover:bg-white/5'
            }`}
            title="Thành viên chính thức (1/0) — mẫu số duy nhất cho điểm danh & thống kê"
          >
            Thành viên hiện tại ({officialCurrentCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={listScope === 'star'}
            onClick={() => setListScope('star')}
            className={`inline-flex min-h-[34px] shrink-0 items-center justify-center whitespace-nowrap rounded-full px-3 sm:px-3.5 text-xs sm:text-[13px] font-semibold leading-none m3-transition select-none ${
              listScope === 'star'
                ? 'bg-m3-primary-container text-m3-on-primary-container'
                : 'bg-transparent text-m3-on-variant hover:text-m3-on-surface hover:bg-black/5 dark:hover:bg-white/5'
            }`}
            title="Thiếu nhi, ấu nhi, thiếu niên chưa báp-têm (đánh dấu *)"
          >
            Thành viên phụ ({starMembers.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={listScope === 'dsChinh'}
            onClick={() => setListScope('dsChinh')}
            className={`inline-flex min-h-[34px] shrink-0 items-center justify-center whitespace-nowrap rounded-full px-3 sm:px-3.5 text-xs sm:text-[13px] font-semibold leading-none m3-transition select-none ${
              listScope === 'dsChinh'
                ? 'bg-m3-primary-container text-m3-on-primary-container'
                : 'bg-transparent text-m3-on-variant hover:text-m3-on-surface hover:bg-black/5 dark:hover:bg-white/5'
            }`}
            title="DS CHÍNH: có ít nhất 1 lần điểm danh trong 12 tháng (365 ngày) gần nhất, hoặc mới thêm trong vòng 1 năm"
          >
            Danh sách chính ({dsChinhMembers.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={listScope === 'dsPhu'}
            onClick={() => setListScope('dsPhu')}
            className={`inline-flex min-h-[34px] shrink-0 items-center justify-center whitespace-nowrap rounded-full px-3 sm:px-3.5 text-xs sm:text-[13px] font-semibold leading-none m3-transition select-none ${
              listScope === 'dsPhu'
                ? 'bg-m3-primary-container text-m3-on-primary-container'
                : 'bg-transparent text-m3-on-variant hover:text-m3-on-surface hover:bg-black/5 dark:hover:bg-white/5'
            }`}
            title="DS PHỤ: không có lượt điểm danh nào trong 12 tháng (365 ngày) gần nhất — tự động về DS CHÍNH khi có điểm danh mới"
          >
            Danh sách phụ ({dsPhuMembers.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={listScope === 'inactive'}
            onClick={() => setListScope('inactive')}
            className={`inline-flex min-h-[34px] shrink-0 items-center justify-center whitespace-nowrap rounded-full px-3 sm:px-3.5 text-xs sm:text-[13px] font-semibold leading-none m3-transition select-none ${
              listScope === 'inactive'
                ? 'bg-m3-primary-container text-m3-on-primary-container'
                : 'bg-transparent text-m3-on-variant hover:text-m3-on-surface hover:bg-black/5 dark:hover:bg-white/5'
            }`}
            title="Các thành viên thuộc Tổ 99 và Tổ 100 (ngừng sinh hoạt)"
          >
            Ngừng sinh hoạt ({inactiveGroupMembers.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={listScope === 'baptism2026'}
            onClick={() => setListScope('baptism2026')}
            className={`inline-flex min-h-[34px] shrink-0 items-center justify-center whitespace-nowrap rounded-full px-3 sm:px-3.5 text-xs sm:text-[13px] font-semibold leading-none m3-transition select-none ${
              listScope === 'baptism2026'
                ? 'bg-m3-primary-container text-m3-on-primary-container'
                : 'bg-transparent text-m3-on-variant hover:text-m3-on-surface hover:bg-black/5 dark:hover:bg-white/5'
            }`}
            title={`Thành viên báp-têm năm ${filterYear}`}
          >
            Báp-tem {filterYear} ({baptismYearMembers.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={listScope === 'all'}
            onClick={() => setListScope('all')}
            className={`inline-flex min-h-[34px] shrink-0 items-center justify-center whitespace-nowrap rounded-full px-3 sm:px-3.5 text-xs sm:text-[13px] font-semibold leading-none m3-transition select-none ${
              listScope === 'all'
                ? 'bg-m3-primary-container text-m3-on-primary-container'
                : 'bg-transparent text-m3-on-variant hover:text-m3-on-surface hover:bg-black/5 dark:hover:bg-white/5'
            }`}
            title="Toàn bộ thành viên trong workspace (gồm cả 1/0 lẫn *)"
          >
            Tất cả ({baseFilteredMembers.length})
          </button>
        </div>

        {/* Unified Summary Card: Month Ledger + Reconciliation Pills */}
        <div className="rounded-xl bg-m3-surface border border-m3-outline-variant/45 px-2.5 sm:px-3 py-2 space-y-2 min-w-0 max-w-full">
          {listScope === 'official' && (
            <div className="min-w-0 max-w-full flex flex-wrap items-baseline gap-x-2 gap-y-0.5 pb-1.5 border-b border-m3-outline-variant/40">
              <span className="text-sm font-semibold text-m3-on-surface tabular-nums whitespace-nowrap">
                Danh sách T{monthLedger.month}/{monthLedger.year}:{' '}
                <strong className="font-bold text-m3-primary tabular-nums">
                  {monthLedger.closingCount}
                </strong>
              </span>
              <span className="not-italic text-xs font-normal text-m3-on-variant tabular-nums break-words min-w-0">
                (Đầu tháng {monthLedger.openingCount} + BT mới {monthLedger.newBaptisms} − Rời đi {monthLedger.transfersOut} + Thêm vào {monthLedger.transfersIn} = Cuối tháng {monthLedger.closingCount})
              </span>
              {monthLedger.existingBaptized > 0 && (
                <span className="not-italic text-xs font-normal text-m3-on-variant break-words min-w-0">
                  (+{monthLedger.existingBaptized} BT có sẵn, không cộng trùng)
                </span>
              )}
            </div>
          )}

          {/* Clickable reconciliation pills: X + Y + Z = Total */}
          <div className="flex flex-wrap items-center gap-1.5 text-[0.6875rem] min-w-0">
            <button
              type="button"
              onClick={() => {
                setListScope('official');
                setMonthStatusFilter('ACTIVE');
              }}
              className="inline-flex items-center gap-1 rounded-full bg-m3-primary-container/55 hover:bg-m3-primary-container px-2.5 py-0.5 text-m3-on-surface tabular-nums whitespace-nowrap m3-transition"
            >
              <span className="text-m3-on-variant">Đang SH:</span>
              <strong className="font-bold text-m3-primary">{reconcileCounts.officialActive}</strong>
            </button>
            <button
              type="button"
              onClick={() => {
                setListScope('official');
                setMonthStatusFilter('LEFT');
              }}
              className="inline-flex items-center gap-1 rounded-full bg-m3-error-container/50 hover:bg-m3-error-container px-2.5 py-0.5 text-m3-on-surface tabular-nums whitespace-nowrap m3-transition"
            >
              <span className="text-m3-on-variant">Rời đi:</span>
              <strong className="font-bold text-m3-error">{reconcileCounts.officialLeft}</strong>
            </button>
            <button
              type="button"
              onClick={() => {
                setListScope('star');
                setMonthStatusFilter('ALL');
              }}
              className="inline-flex items-center gap-1 rounded-full bg-m3-surface-high hover:bg-m3-surface-highest px-2.5 py-0.5 text-m3-on-surface tabular-nums whitespace-nowrap m3-transition"
            >
              <span className="text-m3-on-variant">TV phụ:</span>
              <strong className="font-semibold">{reconcileCounts.starCount}</strong>
            </button>
            <span className="text-m3-on-variant/70 text-xs font-medium px-0.5" aria-hidden="true">=</span>
            <button
              type="button"
              onClick={() => {
                setListScope('all');
                setMonthStatusFilter('ALL');
              }}
              className="inline-flex items-center gap-1 rounded-full bg-m3-surface-lowest border border-m3-outline-variant/60 hover:border-m3-primary/50 px-2.5 py-0.5 text-m3-on-surface tabular-nums whitespace-nowrap m3-transition"
            >
              <span className="text-m3-on-variant">Tổng hồ sơ:</span>
              <strong className="font-bold text-m3-on-surface">{reconcileCounts.total}</strong>
            </button>
          </div>
        </div>

        {/* Data quality alerts & deletable group icon (only rendered when needed) */}
        {(duplicateIndex.size > 0 ||
          reconcileCounts.noGroup > 0 ||
          reconcileCounts.noNsv > 0 ||
          (canEdit &&
            canDelete &&
            onDeleteGroup &&
            groupFilter !== 'ALL' &&
            groupFilter !== 'Chưa có tổ' &&
            groupFilter !== 'Chưa phân tổ')) && (
          <div className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
            {duplicateIndex.size > 0 && (
              <button
                type="button"
                onClick={() => setDupOnly((v) => !v)}
                className={`rounded-full px-2.5 py-1 text-[0.65rem] font-bold m3-transition whitespace-nowrap shrink-0 ${
                  dupOnly
                    ? 'bg-red-600 text-white'
                    : 'bg-red-100 text-red-700 dark:bg-red-500/25 dark:text-red-200 hover:brightness-95'
                }`}
                title="Bấm để lọc chỉ người trùng tên"
              >
                ⚠ {duplicateIndex.size} trùng tên
              </button>
            )}
            {reconcileCounts.noGroup > 0 && (
              <button
                type="button"
                onClick={() => setMissingFilter((prev) => (prev === 'NO_GROUP' ? 'ALL' : 'NO_GROUP'))}
                className={`rounded-full px-2.5 py-1 text-[0.65rem] font-semibold whitespace-nowrap shrink-0 m3-transition ${
                  missingFilter === 'NO_GROUP'
                    ? 'bg-amber-600 text-white'
                    : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 hover:bg-amber-500/25'
                }`}
              >
                Chưa phân tổ: {reconcileCounts.noGroup}
              </button>
            )}
            {reconcileCounts.noNsv > 0 && (
              <button
                type="button"
                onClick={() => setMissingFilter((prev) => (prev === 'NO_NSV' ? 'ALL' : 'NO_NSV'))}
                className={`rounded-full px-2.5 py-1 text-[0.65rem] font-semibold whitespace-nowrap shrink-0 m3-transition ${
                  missingFilter === 'NO_NSV'
                    ? 'bg-amber-600 text-white'
                    : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 hover:bg-amber-500/25'
                }`}
              >
                Chưa xác nhận NSV: {reconcileCounts.noNsv}
              </button>
            )}
            {canEdit &&
              canDelete &&
              onDeleteGroup &&
              groupFilter !== 'ALL' &&
              groupFilter !== 'Chưa có tổ' &&
              groupFilter !== 'Chưa phân tổ' && (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteGroupOpen(true)}
                  title={`Xóa "${groupFilter}" (chuyển thành viên sang Chưa phân tổ)`}
                  aria-label={`Xóa ${groupFilter}`}
                  className="min-h-[26px] inline-flex items-center gap-1 rounded-full bg-m3-error-container px-2.5 text-[0.65rem] font-semibold text-m3-error hover:bg-m3-error hover:text-white m3-transition whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3 h-3 shrink-0" />
                  <span>Xóa {groupFilter}</span>
                </button>
              )}
          </div>
        )}

        {isSubsetCategorySelected && (
          <div className="flex flex-wrap items-center gap-1.5">
            {activeCategoryList.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => toggleCategory(cat)}
                className="inline-flex items-center gap-1 rounded-full bg-m3-primary-container px-3 py-1 text-[0.65rem] font-medium text-m3-on-primary-container hover:brightness-95 m3-transition"
                title={`Bỏ lọc ${cat}`}
              >
                <span>{cat}</span>
                <X className="w-3 h-3" />
              </button>
            ))}
            <button
              type="button"
              onClick={selectAllCategories}
              className="text-[0.65rem] font-medium text-m3-on-variant hover:text-m3-primary px-2 py-1"
            >
              Hiển thị tất cả
            </button>
          </div>
        )}

        {!canEdit && (
          <div className="flex items-center gap-2 rounded-xl bg-m3-tertiary-container px-3 py-2 text-xs text-m3-on-tertiary-container">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>
              <strong>Chỉ xem</strong> — Chỉ Quản trị viên mới được thêm, sửa hoặc xóa thành viên.
            </span>
          </div>
        )}

        {hasAnyFilterActive && activeFilterLabels.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 min-w-0 max-w-full rounded-xl bg-m3-primary-container/35 border border-m3-primary/20 px-2.5 py-1.5 text-[0.6875rem] text-m3-on-surface">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0 break-words">
              <span className="text-m3-on-variant font-medium shrink-0">Đang lọc:</span>
              <span className="font-semibold text-m3-on-surface break-words [overflow-wrap:anywhere]">
                {activeFilterLabels.join(' · ')}
              </span>
              <span className="text-m3-on-variant tabular-nums shrink-0">
                ({filteredMembers.length} người)
              </span>
            </div>
            <button
              type="button"
              onClick={handleClearAllFilters}
              className="inline-flex items-center gap-1 rounded-full bg-m3-surface-lowest/90 hover:bg-m3-surface-lowest px-2.5 py-0.5 text-[0.65rem] font-semibold text-m3-primary border border-m3-primary/25 whitespace-nowrap shrink-0 m3-transition"
            >
              <X className="w-3 h-3 shrink-0" />
              <span>Xóa lọc</span>
            </button>
          </div>
        )}
      </div>

      {/* Responsive Member Cards: 3 cols portrait mobile, 4 cols landscape mobile & desktop */}
      <div className="space-y-2.5">
        {isSelectionMode && (
          <div className="sticky top-[56px] md:top-[64px] z-20 flex items-center justify-between gap-2 rounded-2xl bg-m3-on-surface text-m3-surface-lowest px-3.5 py-2 shadow-md flex-wrap">
            <span className="text-xs font-semibold tabular-nums">
              Đã chọn {selectedIds.size} người
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={toggleSelectAll}
                className="min-h-[30px] px-3 rounded-full bg-m3-surface-lowest/15 hover:bg-m3-surface-lowest/25 text-[0.65rem] font-semibold m3-transition whitespace-nowrap"
              >
                {allVisibleSelected ? 'Bỏ chọn hết' : `Chọn tất cả (${filteredMembers.length})`}
              </button>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    setBulkGroup('');
                    setBulkCategory('');
                    setBulkNsv('KEEP');
                    setBulkKind('KEEP');
                    setBulkStatus('KEEP');
                    setBulkEditOpen(true);
                  }}
                  className="min-h-[30px] inline-flex items-center gap-1 px-3 rounded-full bg-m3-primary text-m3-on-primary text-[0.65rem] font-semibold hover:brightness-95 m3-transition whitespace-nowrap"
                >
                  <span>Sửa hàng loạt ({selectedIds.size})</span>
                </button>
              )}
              {canDelete && (
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(true)}
                className="min-h-[30px] inline-flex items-center gap-1 px-3 rounded-full bg-m3-error text-white text-[0.65rem] font-semibold hover:brightness-95 m3-transition whitespace-nowrap"
              >
                <Trash2 className="w-3 h-3 shrink-0" />
                <span>Xóa ({selectedIds.size})</span>
              </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="min-h-[30px] px-3 rounded-full bg-m3-surface-lowest/15 hover:bg-m3-surface-lowest/25 text-[0.65rem] font-medium m3-transition whitespace-nowrap"
              >
                Hủy
              </button>
            </div>
          </div>
        )}

        {filteredMembers.length === 0 ? (
          <div className="bg-m3-surface-low rounded-2xl p-10 text-center space-y-3">
            <p className="text-sm text-m3-on-variant">
              {selectedCategories !== null && selectedCategories.size === 0
                ? 'Chưa chọn phân loại độ tuổi nào.'
                : listScope === 'star' && starMembers.length === 0
                ? 'Chưa có thành viên nào trong Danh sách phụ * (thiếu nhi, ấu nhi, thiếu niên chưa báp-têm).'
                : baptismFilter !== 'ALL' && baptismCounts.has === 0
                ? 'Chưa có dữ liệu báp-têm trên hồ sơ thành viên. Vui lòng mở "Nhập dữ liệu từ Excel" (tab Báp-têm) để đồng bộ tự động vào Thành viên.'
                : 'Không tìm thấy thành viên phù hợp.'}
            </p>
            {baptismFilter !== 'ALL' && baptismCounts.has === 0 && (
              <button
                type="button"
                onClick={() => setBaptismFilter('ALL')}
                className="inline-flex items-center justify-center min-h-[40px] px-5 rounded-full bg-m3-surface-high text-xs font-medium text-m3-on-surface hover:bg-m3-surface-highest m3-transition"
              >
                Hiện lại tất cả thành viên
              </button>
            )}
            {selectedCategories !== null && selectedCategories.size === 0 && (
              <button
                type="button"
                onClick={selectAllCategories}
                className="inline-flex items-center justify-center min-h-[40px] px-5 rounded-full bg-m3-primary text-xs font-medium text-m3-on-primary hover:bg-m3-primary-hover m3-transition"
              >
                Chọn tất cả phân loại
              </button>
            )}
          </div>
        ) : (
          <div className="members-card-grid grid grid-cols-2 landscape:grid-cols-3 lg:grid-cols-4 gap-1.5 sm:gap-2 min-w-0 items-stretch">
            {filteredMembers.map((m, idx) => {
              const bInfo = baptismInfoByMember.get(m.id);
              return (
                <MemberCard
                  key={m.id}
                  member={m}
                  index={idx}
                  status={getMemberStatusForMonth(m, filterMonthKey)}
                  inDorm={isInStudentDorm(m)}
                  checked={selectedIds.has(m.id)}
                  canEdit={canEdit}
                  isSelectionMode={isSelectionMode}
                  listScope={listScope}
                  dup={duplicateIndex.get(m.id)}
                  baptismBadge={bInfo?.badge ?? null}
                  matchedBaptismSheet={bInfo?.matchedPreview?.sheet}
                  showMonthBaptismLabel={baptismFilter !== 'ALL'}
                  onPointerDown={handleCardPointerDown}
                  onPointerMove={handleCardPointerMove}
                  onCancelLongPress={cancelLongPress}
                  onClick={handleCardClick}
                  onToggleSelect={toggleSelectOne}
                />
              );
            })}
          </div>
        )}
      </div>

      {/* Add/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4 landscape:p-0 lg:landscape:p-4">
          <div className="w-full h-[100dvh] rounded-none sm:h-auto sm:w-full sm:max-w-md sm:max-h-[90dvh] sm:rounded-3xl landscape:h-[100dvh] landscape:w-full landscape:max-w-none landscape:max-h-[100dvh] landscape:rounded-none lg:landscape:h-auto lg:landscape:max-w-3xl lg:landscape:max-h-[90dvh] lg:landscape:rounded-3xl bg-m3-surface-low text-m3-on-surface shadow-xl flex flex-col overflow-hidden">
            <div className="shrink-0 flex items-center justify-between gap-4 bg-m3-surface-low border-b border-m3-outline-variant/50 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:px-6 pt-[max(0.625rem,env(safe-area-inset-top))] pb-2.5 landscape:py-2 lg:landscape:py-3.5">
              <h2 className="text-base font-semibold text-m3-on-surface">
                {editingMember ? 'Cập nhật thành viên' : 'Thêm thành viên mới'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-[38px] min-w-[38px] -mr-1.5 flex items-center justify-center rounded-full text-m3-on-variant hover:bg-m3-surface-high m3-transition"
                aria-label="Đóng"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              id="member-edit-form"
              onSubmit={handleSubmit}
              className="flex-1 overflow-y-auto pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:px-6 py-3 landscape:py-2.5 lg:landscape:py-4 space-y-2.5 sm:space-y-3.5 landscape:space-y-0 landscape:grid landscape:grid-cols-3 landscape:gap-x-3 landscape:gap-y-2.5 landscape:content-start"
            >
              <div className="landscape:col-span-2">
                <label className="block text-xs font-semibold text-m3-on-variant mb-1">
                  Họ và tên <span className="text-m3-error">*</span>
                </label>
                <input
                  type="text"
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  maxLength={100}
                  placeholder="vd: Nguyễn Văn An"
                  className="w-full min-h-[40px] sm:min-h-[44px] landscape:min-h-[38px] rounded-full bg-m3-surface-high px-3.5 sm:px-4 text-sm text-m3-on-surface placeholder:text-m3-on-variant/70 focus:bg-m3-surface-highest focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                />
              </div>

              <div className="hidden landscape:block">
                <label className="block text-xs font-semibold text-m3-on-variant mb-1">
                  Trạng thái (T{filterMonth}/{filterYear})
                </label>
                <button
                  type="button"
                  onClick={() => setSelectPicker('status')}
                  className="w-full min-h-[40px] sm:min-h-[44px] landscape:min-h-[38px] rounded-full bg-m3-surface-high hover:bg-m3-surface-highest px-3.5 sm:px-4 text-sm font-medium text-m3-on-surface flex items-center justify-between gap-2 focus:outline-none focus:ring-2 focus:ring-m3-primary/40 m3-transition"
                >
                  <span className="truncate">
                    {form.membershipStatus === 'new_transfer'
                      ? 'Mới chuyển vào (+)'
                      : form.membershipStatus === 'left'
                      ? 'Rời đi / Chuyển PN (-)'
                      : 'Đang sinh hoạt'}
                  </span>
                  <ChevronDown className="w-4 h-4 text-m3-on-variant shrink-0" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:gap-3 landscape:contents">
                <div>
                  <label className="block text-xs font-semibold text-m3-on-variant mb-1">Tổ</label>
                  <button
                    type="button"
                    onClick={() => setSelectPicker('group')}
                    className="w-full min-h-[40px] sm:min-h-[44px] landscape:min-h-[38px] rounded-full bg-m3-surface-high hover:bg-m3-surface-highest px-3.5 sm:px-4 text-sm font-medium text-m3-on-surface flex items-center justify-between gap-2 focus:outline-none focus:ring-2 focus:ring-m3-primary/40 m3-transition"
                  >
                    <span className="truncate">
                      {form.group === '__CUSTOM__' ? '+ Tổ khác...' : form.group}
                    </span>
                    <ChevronDown className="w-4 h-4 text-m3-on-variant shrink-0" />
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-m3-on-variant mb-1">
                    Phân loại
                  </label>
                  <button
                    type="button"
                    onClick={() => setSelectPicker('category')}
                    className="w-full min-h-[40px] sm:min-h-[44px] landscape:min-h-[38px] rounded-full bg-m3-surface-high hover:bg-m3-surface-highest px-3.5 sm:px-4 text-sm font-medium text-m3-on-surface flex items-center justify-between gap-2 focus:outline-none focus:ring-2 focus:ring-m3-primary/40 m3-transition"
                  >
                    <span className="truncate">{form.category}</span>
                    <ChevronDown className="w-4 h-4 text-m3-on-variant shrink-0" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:gap-3 landscape:contents">
                <div>
                  <label className="block text-xs font-semibold text-m3-on-variant mb-1">
                    Năm sinh
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={birthYear}
                    onChange={(e) => {
                      setBirthYear(e.target.value.replace(/\D/g, '').slice(0, 4));
                      setFormError('');
                    }}
                    maxLength={4}
                    placeholder="vd: 2005"
                    className="w-full min-h-[40px] sm:min-h-[44px] landscape:min-h-[38px] rounded-full bg-m3-surface-high px-3.5 sm:px-4 text-sm text-m3-on-surface tabular-nums placeholder:text-m3-on-variant/70 focus:bg-m3-surface-highest focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-m3-on-variant mb-1">
                    Giới tính
                  </label>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-m3-surface-high min-h-[40px] sm:min-h-[44px] landscape:min-h-[38px] items-center">
                    {(['Nam', 'Nữ'] as const).map((g) => {
                      const active = gender === g;
                      return (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setGender(active ? '' : g)}
                          className={`h-full min-h-[30px] rounded-full text-xs sm:text-sm font-semibold m3-transition ${
                            active
                              ? 'bg-m3-primary text-m3-on-primary shadow-sm'
                              : 'text-m3-on-variant hover:text-m3-on-surface'
                          }`}
                        >
                          {g}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:gap-3 landscape:contents">
                <div>
                  <label className="block text-xs font-semibold text-m3-on-variant mb-1">
                    Tháng/Năm báp-têm
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={baptismInput}
                      onChange={(e) => {
                        const formatted = autoFormatMonthYearTyping(e.target.value);
                        setBaptismInput(formatted);
                        setFormError('');
                      }}
                      maxLength={10}
                      placeholder="mm/yyyy"
                      aria-label="Nhập tháng/năm báp-têm (MM/YYYY)"
                      className="w-full min-h-[40px] sm:min-h-[44px] landscape:min-h-[38px] rounded-full bg-m3-surface-high pl-3.5 sm:pl-4 pr-8 text-sm text-m3-on-surface tabular-nums placeholder:text-m3-on-variant/70 focus:bg-m3-surface-highest focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                    />
                    {baptismInput && (
                      <button
                        type="button"
                        onClick={() => {
                          setBaptismInput('');
                          setForm({ ...form, baptismDate: '' });
                        }}
                        aria-label="Xóa tháng/năm báp-têm"
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-full text-m3-on-variant hover:bg-m3-surface-highest hover:text-m3-error"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-m3-on-variant mb-1">
                    Điện thoại
                  </label>
                  <input
                    type="tel"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    maxLength={24}
                    placeholder="090x xxx xxx"
                    className="w-full min-h-[40px] sm:min-h-[44px] landscape:min-h-[38px] rounded-full bg-m3-surface-high px-3.5 sm:px-4 text-sm text-m3-on-surface placeholder:text-m3-on-variant/70 focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                  />
                </div>
              </div>

              {form.group === '__CUSTOM__' && (
                <div className="landscape:col-span-3">
                  <label className="block text-xs font-semibold text-m3-on-variant mb-1">
                    Tên tổ mới
                  </label>
                  <input
                    type="text"
                    value={customGroup}
                    onChange={(e) => setCustomGroup(e.target.value)}
                    maxLength={40}
                    placeholder="vd: Tổ 5"
                    className="w-full min-h-[40px] sm:min-h-[44px] landscape:min-h-[38px] rounded-full bg-m3-surface-high px-3.5 sm:px-4 text-sm text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                  />
                </div>
              )}

              <div className="landscape:hidden">
                <label className="block text-xs font-semibold text-m3-on-variant mb-1">
                  Trạng thái (Tháng {filterMonth}/{filterYear})
                </label>
                <button
                  type="button"
                  onClick={() => setSelectPicker('status')}
                  className="w-full min-h-[40px] sm:min-h-[44px] rounded-full bg-m3-surface-high hover:bg-m3-surface-highest px-3.5 sm:px-4 text-sm font-medium text-m3-on-surface flex items-center justify-between gap-2 focus:outline-none focus:ring-2 focus:ring-m3-primary/40 m3-transition"
                >
                  <span className="truncate">
                    {form.membershipStatus === 'new_transfer'
                      ? 'Mới chuyển vào (+)'
                      : form.membershipStatus === 'left'
                      ? 'Rời đi / Chuyển phòng nhóm (-)'
                      : 'Đang sinh hoạt'}
                  </span>
                  <ChevronDown className="w-4 h-4 text-m3-on-variant shrink-0" />
                </button>
              </div>

              <div className="landscape:col-span-3 flex flex-col w-full gap-2">
                <label
                  className={`w-full flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 landscape:py-2 cursor-pointer m3-transition border ${
                    form.inStudentDorm
                      ? 'bg-amber-500/12 border-amber-600/35 dark:bg-amber-400/15 dark:border-amber-300/35'
                      : 'bg-m3-surface-high border-transparent hover:bg-m3-surface-highest'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-m3-on-surface">
                      <span>Đang ở Nhà Sinh Viên</span>
                      <NsvBadge />
                    </div>
                    <div className="text-[0.6875rem] text-m3-on-variant leading-tight mt-0.5 landscape:truncate">
                      Độc lập với Phân loại (dùng cho cả sinh viên và người đi làm).
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={form.inStudentDorm}
                    onChange={(e) => setForm({ ...form, inStudentDorm: e.target.checked })}
                    className="h-5 w-5 rounded accent-amber-600 shrink-0"
                  />
                </label>

                <label
                  className={`w-full flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 landscape:py-2 cursor-pointer m3-transition border ${
                    form.isStarUnlisted
                      ? 'bg-slate-500/12 border-slate-500/40 dark:bg-slate-400/15 dark:border-slate-400/40'
                      : 'bg-m3-surface-high border-transparent hover:bg-m3-surface-highest'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-m3-on-surface flex-wrap">
                      <span>Thành viên phụ</span>
                      <span className="inline-flex items-center rounded-full bg-slate-200/80 dark:bg-slate-700/70 px-1.5 py-[1px] text-[10px] font-semibold leading-none text-slate-700 dark:text-slate-200">
                        * Phụ
                      </span>
                    </div>
                    <div className="text-[0.6875rem] text-m3-on-variant leading-tight mt-0.5">
                      Ấu nhi, Thiếu nhi, chưa báp-têm — tách khỏi Thành viên chính và hiển thị ở tab Thành viên phụ.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={form.isStarUnlisted}
                    onChange={(e) => setForm({ ...form, isStarUnlisted: e.target.checked })}
                    className="h-5 w-5 rounded accent-slate-600 shrink-0"
                  />
                </label>
              </div>

              {formError && (
                <p className={`text-xs font-semibold landscape:col-span-3 ${formError.startsWith('⚠') ? 'rounded-xl border-2 border-red-500 bg-red-50 px-3 py-2 text-red-700 dark:bg-red-950/40 dark:text-red-300' : 'text-m3-error'}`}>
                  {formError}
                </p>
              )}
            </form>

            <div className={`shrink-0 flex items-center gap-2 border-t border-m3-outline-variant/50 bg-m3-surface-low pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:px-6 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] landscape:py-2 lg:landscape:py-3.5 ${editingMember && canDelete ? 'justify-between' : 'justify-end'}`}>
              {editingMember && canDelete && (
                <button
                  type="button"
                  onClick={() => {
                    const target = editingMember;
                    setModalOpen(false);
                    setSingleDeleteTarget(target);
                  }}
                  className="min-h-[40px] sm:min-h-[42px] px-3.5 sm:px-4 rounded-full bg-m3-error-container/80 text-m3-on-error-container hover:bg-m3-error-container text-sm font-medium inline-flex items-center gap-1.5 m3-transition shrink-0"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>Xóa</span>
                </button>
              )}
              <div className="flex items-center justify-end gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[40px] sm:min-h-[42px] px-4 sm:px-5 rounded-full bg-m3-surface-high text-sm font-medium text-m3-on-surface hover:bg-m3-surface-highest m3-transition"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  form="member-edit-form"
                  className="min-h-[40px] sm:min-h-[42px] px-5 sm:px-6 rounded-full bg-m3-primary text-sm font-medium text-m3-on-primary hover:bg-m3-primary-hover m3-transition whitespace-nowrap"
                >
                  {editingMember ? 'Lưu thay đổi' : 'Thêm thành viên'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Export PDF Modal */}
      {pdfModalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-2.5 sm:p-4">
          <div className="w-[95vw] sm:w-full sm:max-w-lg max-h-[85dvh] overflow-y-auto rounded-3xl bg-m3-surface-low text-m3-on-surface shadow-xl">
            <div className="sticky top-0 z-10 flex items-center justify-between gap-4 bg-m3-surface-low border-b border-m3-outline-variant/50 px-5 sm:px-6 py-4">
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-semibold text-m3-on-surface leading-snug">
                  {pdfIncludeStats
                    ? `Danh sách thành viên & Thống kê sinh hoạt T${pdfStatsMonth}/${pdfStatsYear}`
                    : 'Xuất PDF Danh sách thành viên'}
                </h2>
                <p className="text-xs text-m3-on-variant mt-0.5">
                  {pdfIncludeStats
                    ? `Khổ A4 ngang · Kèm thống kê sinh hoạt TB T${pdfStatsMonth}/${pdfStatsYear} · ${workspaceLabel}`
                    : `Khổ A4 dọc · Hỗ trợ đầy đủ dấu tiếng Việt · ${workspaceLabel}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !pdfBusyMode && setPdfModalOpen(false)}
                className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center rounded-full text-m3-on-variant hover:bg-m3-surface-high m3-transition"
                aria-label="Đóng"
                disabled={Boolean(pdfBusyMode)}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4">
              <div className="rounded-2xl bg-m3-surface px-3.5 py-3 text-xs text-m3-on-variant space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-semibold text-m3-on-surface shrink-0">
                    Phân loại xuất PDF
                  </label>
                  <select
                    value={nsvFilter === 'YES' && groupFilter === 'ALL' ? '__NSV__' : groupFilter}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__NSV__') {
                        setGroupFilter('ALL');
                        setNsvFilter('YES');
                      } else {
                        setGroupFilter(val);
                        setNsvFilter('ALL');
                      }
                    }}
                    aria-label="Phân loại xuất PDF"
                    className="flex-1 min-w-[160px] max-w-full sm:max-w-[240px] min-h-[36px] rounded-full bg-m3-surface-high px-3 text-xs font-medium text-m3-on-surface focus:bg-m3-surface-highest focus:outline-none focus:ring-2 focus:ring-m3-primary/40 m3-transition truncate"
                  >
                    <option value="ALL">Tất cả phân loại</option>
                    <option value="__NSV__">Nhà sinh viên</option>
                    {sortedGroups.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>
                    Đang chọn:{' '}
                    <strong className="text-m3-on-surface">
                      {nsvFilter === 'YES' && groupFilter === 'ALL'
                        ? 'Nhà sinh viên'
                        : groupFilterLabel}
                    </strong>
                  </span>
                  {searchQuery.trim() && (
                    <span>
                      Tìm kiếm: <strong className="text-m3-on-surface">&ldquo;{searchQuery.trim()}&rdquo;</strong>
                    </span>
                  )}
                  {pdfExcludedInactiveCount > 0 && (
                    <span className="text-m3-tertiary font-medium">
                      Đã tự loại trừ {pdfExcludedInactiveCount} người ở Tổ 99 / 100 hoặc đã rời đi (Tháng {filterMonth}/{filterYear}).
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-m3-on-surface">
                    Chọn các cột / hạng mục đưa vào PDF ({pdfColumns.size}/6)
                  </span>
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        setPdfColumns(
                          new Set<MemberPdfColumnKey>([
                            'group',
                            'category',
                            'baptism',
                            'status',
                            'phone',
                            'note',
                          ])
                        )
                      }
                      className="font-semibold text-m3-primary hover:underline"
                    >
                      Chọn tất cả
                    </button>
                    <span className="opacity-30">|</span>
                    <button
                      type="button"
                      onClick={() => setPdfColumns(new Set())}
                      className="font-semibold text-m3-on-variant hover:text-m3-error hover:underline"
                    >
                      Bỏ chọn
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { key: 'group', label: 'Tổ' },
                      { key: 'category', label: 'Phân loại' },
                      { key: 'baptism', label: 'Ngày báp-têm' },
                      { key: 'status', label: 'Trạng thái' },
                      { key: 'phone', label: 'Điện thoại' },
                      { key: 'note', label: 'Ghi chú' },
                    ] as { key: MemberPdfColumnKey; label: string }[]
                  ).map((col) => {
                    const checked = pdfColumns.has(col.key);
                    return (
                      <label
                        key={col.key}
                        className={`flex items-center gap-2 rounded-full px-3 py-2 text-xs cursor-pointer select-none m3-transition ${
                          checked
                            ? 'bg-m3-primary-container text-m3-on-primary-container font-medium'
                            : 'bg-m3-surface-high text-m3-on-variant hover:bg-m3-surface-highest'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePdfColumn(col.key)}
                          className="h-3.5 w-3.5 rounded accent-[#4F6D5A] shrink-0"
                        />
                        <span className="truncate font-medium">{col.label}</span>
                      </label>
                    );
                  })}
                </div>
                <p className="text-[0.65rem] text-m3-on-variant">
                  Danh sách xuất theo đúng bộ lọc hiện tại trên màn hình ({pdfMatchedMembers.length} thành viên). Cột <strong>STT</strong> và <strong>Họ và tên</strong> luôn được giữ lại.
                </p>
              </div>

              {/* Optional Monthly Attendance Statistics */}
              <div className="rounded-2xl bg-m3-surface p-3.5 space-y-3">
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={pdfIncludeStats}
                    onChange={(e) => setPdfIncludeStats(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded accent-[#4F6D5A] shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs sm:text-[0.725rem] font-semibold text-m3-on-surface">
                      Kèm thống kê sinh hoạt trung bình trong tháng
                    </div>
                    <div className="text-[0.65rem] text-m3-on-variant mt-0.5">
                      Tự động chuyển sang khổ <strong>A4 ngang</strong> và thêm dòng Tổng / Trung bình chung.
                    </div>
                  </div>
                </label>

                {pdfIncludeStats && (
                  <div className="pt-2.5 border-t border-m3-outline-variant/50 space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[0.65rem] font-semibold text-m3-on-variant mb-1">
                          Tháng thống kê
                        </label>
                        <select
                          value={pdfStatsMonth}
                          onChange={(e) => setPdfStatsMonth(Number(e.target.value))}
                          className="w-full min-h-[38px] rounded-full bg-m3-surface-high px-3.5 text-xs font-medium text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                        >
                          {Array.from({ length: 12 }, (_, idx) => idx + 1).map((mo) => (
                            <option key={mo} value={mo}>
                              Tháng {mo}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[0.65rem] font-semibold text-m3-on-variant mb-1">
                          Năm
                        </label>
                        <select
                          value={pdfStatsYear}
                          onChange={(e) => setPdfStatsYear(Number(e.target.value))}
                          className="w-full min-h-[38px] rounded-full bg-m3-surface-high px-3.5 text-xs font-medium text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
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
                      className={`text-[0.65rem] rounded-2xl px-3 py-2 ${
                        pdfActiveWeeksCount > 0
                          ? 'bg-m3-surface-lowest dark:bg-m3-surface-high text-m3-on-variant'
                          : 'bg-m3-tertiary-container text-m3-on-tertiary-container'
                      }`}
                    >
                      {pdfActiveWeeksCount > 0 ? (
                        <>
                          Tìm thấy <strong className="text-m3-on-surface">{pdfActiveWeeksCount} tuần</strong> có dữ liệu điểm danh thực tế trong Tháng {pdfStatsMonth}/{pdfStatsYear}.
                        </>
                      ) : (
                        <>
                          Tháng {pdfStatsMonth}/{pdfStatsYear} chưa có dữ liệu điểm danh thực tế — các ô thống kê sẽ hiển thị &ldquo;—&rdquo;.
                        </>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[0.65rem] font-semibold text-m3-on-variant">
                          Hạng mục đưa vào PDF ({pdfSelectedMeetings.size}/7)
                        </span>
                        <div className="flex items-center gap-2 text-[0.65rem]">
                          <button
                            type="button"
                            onClick={() =>
                              setPdfSelectedMeetings(new Set(MEETINGS.map((m) => m.key)))
                            }
                            className="font-semibold text-m3-primary hover:underline"
                          >
                            Chọn tất cả
                          </button>
                          <span className="opacity-30">|</span>
                          <button
                            type="button"
                            onClick={() => setPdfSelectedMeetings(new Set())}
                            className="font-semibold text-m3-on-variant hover:text-m3-error hover:underline"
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
                              className={`flex items-center gap-1.5 rounded-full px-3 py-2 text-xs cursor-pointer select-none m3-transition ${
                                checked
                                  ? 'bg-m3-primary-container text-m3-on-primary-container font-medium'
                                  : 'bg-m3-surface-high text-m3-on-variant hover:bg-m3-surface-highest'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => togglePdfMeeting(mt.key)}
                                className="h-3.5 w-3.5 rounded accent-[#4F6D5A] shrink-0"
                              />
                              <span className="truncate">{mt.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-[0.65rem] font-semibold text-m3-on-variant">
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
                            className={`flex items-center gap-2 rounded-full px-3 py-2 text-xs font-medium cursor-pointer m3-transition ${
                              pdfStatDisplayMode === opt.value
                                ? 'bg-m3-primary-container text-m3-on-primary-container'
                                : 'bg-m3-surface-high text-m3-on-variant hover:bg-m3-surface-highest'
                            }`}
                          >
                            <input
                              type="radio"
                              name="pdfStatDisplayMode"
                              value={opt.value}
                              checked={pdfStatDisplayMode === opt.value}
                              onChange={() => setPdfStatDisplayMode(opt.value)}
                              className="h-3.5 w-3.5 accent-[#4F6D5A] shrink-0"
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
                className={`rounded-2xl px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 ${
                  pdfMatchedMembers.length > 0 &&
                  (!pdfIncludeStats || pdfSelectedMeetings.size > 0)
                    ? 'bg-m3-primary-container/70 text-m3-on-primary-container'
                    : 'bg-m3-tertiary-container text-m3-on-tertiary-container'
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
                  className="min-h-[42px] px-4 rounded-full bg-m3-surface-high text-xs sm:text-sm font-medium text-m3-on-surface hover:bg-m3-surface-highest disabled:opacity-50 m3-transition whitespace-nowrap"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportPdf('share')}
                  disabled={isPdfExportDisabled}
                  className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 rounded-full bg-m3-secondary-container text-xs sm:text-sm font-medium text-m3-on-secondary-container hover:brightness-95 dark:hover:brightness-110 disabled:opacity-50 m3-transition whitespace-nowrap"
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
                  className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-5 rounded-full bg-m3-primary-container text-xs sm:text-sm font-semibold text-m3-on-primary-container hover:brightness-95 disabled:opacity-50 m3-transition whitespace-nowrap"
                >
                  {pdfBusyMode === 'download' ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <FileDown className="w-4 h-4 shrink-0" />
                  )}
                  <span>{pdfBusyMode === 'download' ? 'Đang tạo...' : 'Xuất PDF'}</span>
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
        open={confirmDeleteGroupOpen}
        title={`Xóa "${groupFilter}"?`}
        description={(() => {
          const count = members.filter((m) => m.group === groupFilter).length;
          return count > 0
            ? `${count} thành viên hiện thuộc "${groupFilter}" sẽ được chuyển sang "Chưa phân tổ". Toàn bộ lịch sử điểm danh, báp-têm và ghi chú vẫn được giữ nguyên.`
            : `Tổ "${groupFilter}" hiện chưa có thành viên nào và sẽ bị xóa khỏi danh sách tổ.`;
        })()}
        confirmLabel="Xóa tổ"
        cancelLabel="Hủy"
        danger
        onConfirm={() => {
          const target = groupFilter;
          setConfirmDeleteGroupOpen(false);
          if (onDeleteGroup && target && target !== 'ALL') {
            void onDeleteGroup(target).then(() => {
              setGroupFilter('ALL');
            });
          }
        }}
        onCancel={() => setConfirmDeleteGroupOpen(false)}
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
      {/* Xử lý trùng tên: đối chiếu giữa các phòng nhóm */}
      {dupModalMemberId && (() => {
        const base = members.find((x) => x.id === dupModalMemberId);
        const info = duplicateIndex.get(dupModalMemberId);
        if (!base || !info) return null;
        const entries = [
          { workspaceId: activeWorkspaceId, workspaceLabel, isLocal: true, member: base },
          ...info.matches.map((x) => ({ workspaceId: x.workspaceId ?? undefined, workspaceLabel: x.workspaceLabel, isLocal: x.isLocal, member: x.member })),
        ];
        const labels = Array.from(new Set(entries.map((x) => x.workspaceLabel)));
        const fmt = (m: Member) => ({
          birth: parseBirthYearFromNote(m.note) || '—',
          gender: parseGenderFromNote(m.note) || '—',
        });
        const keepAt = async (keepLabel: string) => {
          if (!canDelete || !onDeleteDuplicates) {
            onToast?.('Chỉ Super Admin mới có quyền xóa bản ghi trùng', 'error');
            return;
          }
          const byWs = new Map<string, string[]>();
          for (const en of entries) {
            if (en.workspaceLabel === keepLabel) continue;
            const wsId = en.isLocal ? activeWorkspaceId : en.workspaceId;
            if (!wsId) continue;
            byWs.set(wsId, [...(byWs.get(wsId) ?? []), en.member.id]);
          }
          const targets = Array.from(byWs.entries()).map(([workspaceId, ids]) => ({ workspaceId, ids }));
          if (targets.length === 0) return;
          setDupResolving(true);
          try {
            const ok = await onDeleteDuplicates(targets);
            if (ok) setDupModalMemberId(null);
          } catch (err) {
            console.error('Resolve duplicate failed', err);
            onToast?.('Không xử lý được bản ghi trùng. Vui lòng thử lại.', 'error');
          } finally {
            setDupResolving(false);
          }
        };
        return (
          <div
            className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4"
            onClick={() => !dupResolving && setDupModalMemberId(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              className="w-full sm:max-w-2xl max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-m3-surface-low text-m3-on-surface shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-m3-outline-variant/50 bg-red-50 dark:bg-red-950/40">
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-red-700 dark:text-red-300">Xử lý trùng tên</h3>
                  <p className="text-xs text-m3-on-variant mt-0.5 truncate">{base.fullName}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setDupModalMemberId(null)}
                  className="w-9 h-9 flex items-center justify-center rounded-full bg-m3-surface-high hover:bg-m3-surface-highest shrink-0"
                  aria-label="Đóng"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                <div className="grid gap-2 sm:grid-cols-2">
                  {entries.map((en, i) => {
                    const f = fmt(en.member);
                    return (
                      <div key={`${en.workspaceLabel}-${en.member.id}-${i}`} className="rounded-2xl border-2 border-red-500/70 bg-m3-surface p-3 text-xs space-y-1">
                        <div className="text-sm font-bold text-m3-primary">{en.workspaceLabel}{en.isLocal && en.member.id === base.id ? ' (đang xem)' : ''}</div>
                        <div><span className="text-m3-on-variant">Họ tên: </span><strong>{en.member.fullName}</strong></div>
                        <div><span className="text-m3-on-variant">Tổ: </span>{en.member.group}</div>
                        <div><span className="text-m3-on-variant">Nhóm: </span>{en.member.category}</div>
                        <div><span className="text-m3-on-variant">Năm sinh: </span>{f.birth} · <span className="text-m3-on-variant">Giới tính: </span>{f.gender}</div>
                      </div>
                    );
                  })}
                </div>
                {canDelete ? (
                  <div className="space-y-2">
                    <div className="text-[0.6875rem] font-semibold text-m3-on-variant">
                      Chọn phòng nhóm giữ lại — bản ghi ở các phòng nhóm còn lại sẽ bị xóa:
                    </div>
                    {labels.map((lb) => (
                      <button
                        key={lb}
                        type="button"
                        disabled={dupResolving}
                        onClick={() => void keepAt(lb)}
                        className="w-full min-h-[44px] rounded-full bg-m3-primary text-m3-on-primary text-sm font-semibold hover:bg-m3-primary-hover disabled:opacity-60 m3-transition"
                      >
                        {dupResolving ? 'Đang xử lý...' : `Giữ lại ở ${lb}`}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-m3-on-variant">Chỉ Super Admin mới có quyền xóa bản ghi trùng.</p>
                )}
              </div>
              <div className="px-4 py-3 border-t border-m3-outline-variant/50 flex justify-end gap-2">
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      setDupModalMemberId(null);
                      openEditModal(base);
                    }}
                    className="min-h-[40px] px-4 rounded-full bg-m3-surface-high text-sm font-medium hover:bg-m3-surface-highest"
                  >
                    Sửa thông tin
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDupModalMemberId(null)}
                  className="min-h-[40px] px-5 rounded-full bg-m3-surface-high text-sm font-medium hover:bg-m3-surface-highest"
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Unified Bộ lọc Modal (Trạng thái, Phân loại, Báp-têm, 7 hạng mục) */}
      {advancedFilterOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={() => setAdvancedFilterOpen(false)}
        >
          <div
            style={{ colorScheme: 'inherit' }}
            className="w-full sm:max-w-3xl lg:max-w-4xl max-h-[88vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-m3-surface-low text-m3-on-surface shadow-2xl overflow-hidden min-w-0"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 px-5 py-3.5 border-b border-m3-outline-variant/50 flex items-center justify-between gap-3 bg-m3-surface shrink-0">
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-m3-on-surface">
                  Bộ lọc thành viên
                </h2>
                <p className="text-xs text-m3-on-variant mt-0.5">
                  Đang xem Tháng {filterMonth}/{filterYear} · Kết hợp nhiều điều kiện
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdvancedFilterOpen(false)}
                className="w-9 h-9 flex items-center justify-center rounded-full text-m3-on-variant hover:bg-m3-surface-high active:bg-m3-surface-highest touch-manipulation m3-transition"
                aria-label="Đóng"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 min-w-0">
              {/* 1. Hạng mục sinh hoạt */}
              <div className="space-y-2.5 min-w-0">
                <span className="block text-xs font-semibold text-m3-on-surface">
                  1. Hạng mục sinh hoạt (T{filterMonth}/{filterYear})
                </span>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-1.5 sm:gap-2 min-w-0">
                  {MEETINGS.map((mt) => {
                    const val = meetingFilters[mt.key] ?? 'ALL';
                    return (
                      <div
                        key={mt.key}
                        className="flex items-center justify-between gap-1.5 rounded-2xl bg-m3-surface px-2.5 py-1.5 border border-m3-outline-variant/35 min-w-0"
                      >
                        <span className="text-xs font-medium text-m3-on-surface truncate min-w-0">
                          {mt.shortLabel}
                        </span>
                        <div className="inline-flex items-center p-0.5 rounded-full bg-m3-surface-high gap-0.5 shrink-0">
                          {(
                            [
                              { id: 'ALL' as const, label: 'Tất cả' },
                              { id: 'YES' as const, label: 'Đã' },
                              { id: 'NO' as const, label: 'Chưa' },
                            ]
                          ).map((opt) => {
                            const active = val === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                  setMeetingFilters((prev) => {
                                    const next = { ...prev };
                                    if (opt.id === 'ALL') delete next[mt.key];
                                    else next[mt.key] = opt.id;
                                    return next;
                                  });
                                }}
                                className={`min-h-[28px] px-2 rounded-full text-[0.6875rem] whitespace-nowrap touch-manipulation active:scale-[0.97] m3-transition ${
                                  active
                                    ? opt.id === 'YES'
                                      ? 'bg-m3-primary-container text-m3-on-primary-container ring-1 ring-m3-primary/35 font-semibold'
                                      : opt.id === 'NO'
                                      ? 'bg-m3-error-container text-m3-on-error-container ring-1 ring-m3-error/35 font-semibold'
                                      : 'bg-m3-surface-lowest text-m3-on-surface shadow-sm font-semibold'
                                    : 'text-m3-on-variant font-medium hover:text-m3-on-surface'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <hr className="border-0 border-t border-m3-outline-variant/50 my-3 sm:my-4" />

              {/* 2. Tổ / Nhóm (+ Trạng thái & Phân loại / Độ tuổi) */}
              <div className="space-y-3.5 min-w-0">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-m3-on-surface">
                      2. Tổ / Nhóm
                    </span>
                    {canEdit &&
                      onDeleteGroup &&
                      groupFilter !== 'ALL' &&
                      groupFilter !== 'Chưa có tổ' &&
                      groupFilter !== 'Chưa phân tổ' && (
                        <button
                          type="button"
                          onClick={() => {
                            setAdvancedFilterOpen(false);
                            setConfirmDeleteGroupOpen(true);
                          }}
                          className="inline-flex items-center gap-1 text-[0.6875rem] font-semibold text-m3-error hover:underline"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Xóa {groupFilter}</span>
                        </button>
                      )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { value: 'ALL', label: 'Tất cả phân loại' },
                      { value: '__NSV__', label: 'Nhà sinh viên' },
                      ...sortedGroups.map((g) => ({ value: g, label: g })),
                    ].map((opt) => {
                      const currentVal =
                        nsvFilter === 'YES' && groupFilter === 'ALL' ? '__NSV__' : groupFilter;
                      const selected = currentVal === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            if (opt.value === '__NSV__') {
                              setGroupFilter('ALL');
                              setNsvFilter('YES');
                            } else {
                              setGroupFilter(opt.value);
                              setNsvFilter('ALL');
                            }
                          }}
                          className={`min-h-[32px] px-3 rounded-full text-xs m3-transition whitespace-nowrap touch-manipulation active:scale-[0.98] ${
                            selected
                              ? 'bg-m3-primary-container text-m3-on-primary-container font-semibold ring-1 ring-m3-primary/35'
                              : 'bg-m3-surface-high text-m3-on-variant font-medium hover:text-m3-on-surface active:bg-m3-surface-highest'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Trạng thái tháng */}
                <div className="space-y-2">
                  <span className="block text-[0.6875rem] font-medium text-m3-on-variant">
                    Trạng thái (Tháng {filterMonth}/{filterYear})
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'ALL', label: `Tất cả (${baseFilteredMembers.length})` },
                        { id: 'ACTIVE', label: `Đang sinh hoạt (${statusCounts.active})` },
                        { id: 'JOINED', label: `Mới vào (+${statusCounts.joined})` },
                        { id: 'LEFT', label: `Rời đi (-${statusCounts.left})` },
                      ] as const
                    ).map((pill) => (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => setMonthStatusFilter(pill.id)}
                        className={`min-h-[32px] px-3 rounded-full text-xs m3-transition whitespace-nowrap touch-manipulation active:scale-[0.98] ${
                          monthStatusFilter === pill.id
                            ? pill.id === 'LEFT'
                              ? 'bg-m3-error-container text-m3-on-error-container font-semibold ring-1 ring-m3-error/35'
                              : 'bg-m3-primary-container text-m3-on-primary-container font-semibold ring-1 ring-m3-primary/35'
                            : 'bg-m3-surface-high text-m3-on-variant font-medium hover:text-m3-on-surface active:bg-m3-surface-highest'
                        }`}
                      >
                        {pill.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Phân loại / Độ tuổi */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[0.6875rem] font-medium text-m3-on-variant">
                      Phân loại / Độ tuổi
                    </span>
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={selectAllCategories}
                        className="font-semibold text-m3-primary hover:underline touch-manipulation"
                      >
                        Chọn tất cả
                      </button>
                      <span className="opacity-30">|</span>
                      <button
                        type="button"
                        onClick={clearAllCategories}
                        className="font-semibold text-m3-on-variant hover:text-m3-error hover:underline touch-manipulation"
                      >
                        Bỏ chọn
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {availableCategories.map((cat) => {
                      const checked =
                        selectedCategories === null || selectedCategories.has(cat);
                      const count = categoryCounts.get(cat) ?? 0;
                      return (
                        <label
                          key={cat}
                          className={`flex items-center justify-between gap-1.5 rounded-full px-3 py-1.5 text-xs cursor-pointer select-none m3-transition touch-manipulation active:scale-[0.98] ${
                            checked
                              ? 'bg-m3-primary-container text-m3-on-primary-container font-medium ring-1 ring-m3-primary/25'
                              : 'bg-m3-surface-high text-m3-on-variant hover:bg-m3-surface-highest'
                          }`}
                        >
                          <span className="flex items-center gap-1.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleCategory(cat)}
                              className="h-3.5 w-3.5 rounded accent-[#4F6D5A] shrink-0"
                            />
                            <span className="truncate">{cat}</span>
                          </span>
                          <span className="font-mono text-[0.65rem] opacity-75 shrink-0">
                            {count}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>

              <hr className="border-0 border-t border-m3-outline-variant/50 my-3 sm:my-4" />

              {/* 3. Nhà Sinh Viên (NSV) */}
              <div className="space-y-2 min-w-0">
                <span className="block text-xs font-semibold text-m3-on-surface">
                  3. Nhà Sinh Viên (NSV)
                </span>
                <div className="inline-flex flex-wrap items-center p-1 rounded-2xl sm:rounded-full bg-m3-surface-high gap-1 max-w-full">
                  {(
                    [
                      { value: 'ALL' as const, label: 'Tất cả' },
                      { value: 'YES' as const, label: 'Đang ở NSV' },
                      { value: 'NO' as const, label: 'Không ở NSV' },
                    ]
                  ).map((opt) => {
                    const active = nsvFilter === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setNsvFilter(opt.value)}
                        className={`min-h-[30px] px-3 rounded-full text-xs whitespace-nowrap touch-manipulation active:scale-[0.98] m3-transition ${
                          active
                            ? opt.value === 'YES'
                              ? 'bg-amber-500/20 text-amber-900 dark:text-amber-200 ring-1 ring-amber-500/40 font-semibold'
                              : opt.value === 'NO'
                              ? 'bg-m3-error-container text-m3-on-error-container ring-1 ring-m3-error/35 font-semibold'
                              : 'bg-m3-surface-lowest text-m3-on-surface shadow-sm font-semibold'
                            : 'text-m3-on-variant font-medium hover:text-m3-on-surface'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <hr className="border-0 border-t border-m3-outline-variant/50 my-3 sm:my-4" />

              {/* Kiểm tra hồ sơ thiếu (không kiểm tra SĐT và ngày BT cũ) */}
              <div className="space-y-2 min-w-0">
                <span className="block text-xs font-semibold text-m3-on-surface">
                  Kiểm tra hồ sơ thiếu
                </span>
                <div className="inline-flex flex-wrap items-center p-1 rounded-2xl sm:rounded-full bg-m3-surface-high gap-1 max-w-full">
                  {(
                    [
                      { value: 'ALL' as const, label: 'Tất cả' },
                      { value: 'NO_GROUP' as const, label: `Chưa phân tổ (${reconcileCounts.noGroup})` },
                      { value: 'NO_NSV' as const, label: `Chưa xác nhận NSV (${reconcileCounts.noNsv})` },
                    ]
                  ).map((opt) => {
                    const active = missingFilter === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setMissingFilter(opt.value)}
                        className={`min-h-[30px] px-3 rounded-full text-xs whitespace-nowrap touch-manipulation active:scale-[0.98] m3-transition ${
                          active
                            ? opt.value === 'ALL'
                              ? 'bg-m3-surface-lowest text-m3-on-surface shadow-sm font-semibold'
                              : 'bg-amber-500/20 text-amber-900 dark:text-amber-200 ring-1 ring-amber-500/40 font-semibold'
                            : 'text-m3-on-variant font-medium hover:text-m3-on-surface'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <hr className="border-0 border-t border-m3-outline-variant/50 my-3 sm:my-4" />

              {/* 4. Báp-têm */}
              <div className="space-y-2 min-w-0">
                <span className="block text-xs font-semibold text-m3-on-surface">
                  4. Báp-têm
                </span>
                {(() => {
                  const yearStr = String(filterYear);
                  const yearCount = baptismCounts.yearMap.get(yearStr) ?? 0;
                  const yearValue = `YEAR:${yearStr}`;
                  return (
                    <>
                      {/* Row 1: Tất cả + BT {year} */}
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setBaptismFilter('ALL')}
                          className={`min-h-[32px] px-3 rounded-full text-xs whitespace-nowrap touch-manipulation active:scale-[0.98] m3-transition ${
                            baptismFilter === 'ALL'
                              ? 'bg-m3-primary-container text-m3-on-primary-container ring-1 ring-m3-primary/35 font-semibold'
                              : 'bg-m3-surface-high text-m3-on-variant font-medium hover:text-m3-on-surface active:bg-m3-surface-highest'
                          }`}
                        >
                          Tất cả ({baseFilteredMembers.length})
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setBaptismFilter((prev) => (prev === yearValue ? 'ALL' : yearValue))
                          }
                          className={`min-h-[32px] px-3 rounded-full text-xs whitespace-nowrap touch-manipulation active:scale-[0.98] m3-transition tabular-nums ${
                            baptismFilter === yearValue
                              ? 'bg-sky-50 text-sky-900 border border-sky-300 dark:bg-sky-950/50 dark:text-sky-200 dark:border-sky-700 font-semibold'
                              : yearCount > 0
                              ? 'bg-m3-surface-high text-m3-on-surface font-medium hover:text-sky-800 dark:hover:text-sky-200 active:bg-m3-surface-highest'
                              : 'bg-m3-surface-high text-m3-on-variant font-normal opacity-50 hover:opacity-80 active:bg-m3-surface-highest'
                          }`}
                        >
                          BT {yearStr} ({yearCount})
                        </button>
                      </div>

                      {/* Row 2: 12-month grid T01–T12 */}
                      <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5 min-w-0">
                        {Array.from({ length: 12 }, (_, idx) => {
                          const mm = String(idx + 1).padStart(2, '0');
                          const mk = `${yearStr}-${mm}`;
                          const val = `MONTH:${mk}`;
                          const count = baptismCounts.byMonthKey.get(mk) ?? 0;
                          const active =
                            baptismFilter === val ||
                            (baptismFilter === 'MONTH' && mk === filterMonthKey);
                          return (
                            <button
                              key={mk}
                              type="button"
                              onClick={() =>
                                setBaptismFilter((prev) => (prev === val ? 'ALL' : val))
                              }
                              title={`Lọc thành viên báp-têm Tháng ${mm}/${yearStr} (${count} người)`}
                              className={`min-h-[32px] px-2 rounded-full text-xs whitespace-nowrap touch-manipulation active:scale-[0.98] m3-transition tabular-nums text-center ${
                                active
                                  ? 'bg-sky-50 text-sky-900 border border-sky-300 dark:bg-sky-950/50 dark:text-sky-200 dark:border-sky-700 font-semibold'
                                  : count > 0
                                  ? 'bg-m3-surface-high text-m3-on-surface font-medium hover:text-sky-800 dark:hover:text-sky-200 active:bg-m3-surface-highest'
                                  : 'bg-m3-surface-high text-m3-on-variant font-normal opacity-50 hover:opacity-80 active:bg-m3-surface-highest'
                              }`}
                            >
                              T{mm} ({count})
                            </button>
                          );
                        })}
                      </div>
                    </>
                  );
                })()}
              </div>

              {canReviewDuplicates && (
                <>
                  <hr className="border-0 border-t border-m3-outline-variant/50 my-3 sm:my-4" />

                  {/* 5. Trùng lặp */}
                  <div className="space-y-2 min-w-0">
                    <span className="block text-xs font-semibold text-m3-on-surface">
                      5. Trùng lặp
                    </span>
                    <label
                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl w-fit cursor-pointer touch-manipulation active:scale-[0.98] m3-transition border min-h-[38px] ${
                        dupOnly
                          ? 'bg-red-100 border-red-400 text-red-800 dark:bg-red-950/50 dark:border-red-600 dark:text-red-200'
                          : 'bg-red-50 border-red-200/80 text-red-700 dark:bg-red-950/30 dark:border-red-800/50 dark:text-red-300'
                      }`}
                      title="Chỉ hiện người trùng tên / trùng lặp"
                    >
                      <input
                        type="checkbox"
                        checked={dupOnly}
                        onChange={(e) => setDupOnly(e.target.checked)}
                        className="h-4 w-4 rounded accent-red-600 shrink-0"
                      />
                      <span className="text-xs font-semibold whitespace-nowrap tabular-nums">
                        Trùng lặp ({duplicateIndex.size})
                      </span>
                    </label>
                  </div>
                </>
              )}
            </div>

            <div className="sticky bottom-0 z-10 px-5 py-3 border-t border-m3-outline-variant/50 bg-m3-surface flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={handleClearAllFilters}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-full bg-m3-surface-high text-xs font-semibold text-m3-on-variant hover:bg-m3-error-container hover:text-m3-on-error-container active:scale-[0.98] touch-manipulation m3-transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Xóa bộ lọc</span>
              </button>
              <button
                type="button"
                onClick={() => setAdvancedFilterOpen(false)}
                className="min-h-[38px] px-5 rounded-full bg-m3-primary-container text-xs sm:text-sm font-semibold text-m3-on-primary-container ring-1 ring-m3-primary/30 hover:brightness-95 active:scale-[0.98] touch-manipulation m3-transition"
              >
                Xem {filteredMembers.length} người
              </button>
            </div>
          </div>
        </div>
      )}

      <BaptismHistoryModal
        open={baptismModalOpen}
        onClose={() => setBaptismModalOpen(false)}
        members={members}
        groups={groups}
        defaultYear={filterYear}
        workspaceLabel={workspaceLabel}
        workspaceSlug={workspaceSlug}
        referenceMonthKey={filterMonthKey}
        onToast={onToast}
      />
      <FloatingQuickSearch
        query={searchQuery}
        onChangeQuery={setSearchQuery}
        matchCount={filteredMembers.length}
        placeholder="Tìm tên, SĐT, ghi chú..."
        secondaryAction={
          canEdit
            ? {
                onClick: openAddModal,
                label: 'Thêm thành viên',
                icon: <Plus className="w-[20px] h-[20px] stroke-[2.3] shrink-0" />,
              }
            : undefined
        }
      />
      {selectPicker && (() => {
        const title =
          selectPicker === 'group'
            ? 'Chọn Tổ'
            : selectPicker === 'category'
            ? 'Chọn Phân loại'
            : `Trạng thái (T${filterMonth}/${filterYear})`;
        const options: { value: string; label: string }[] =
          selectPicker === 'group'
            ? [
                ...groups.map((g) => ({ value: g, label: g })),
                { value: '__CUSTOM__', label: '+ Tổ khác...' },
              ]
            : selectPicker === 'category'
            ? MEMBER_CATEGORIES.map((cat) => ({ value: cat, label: cat }))
            : [
                { value: 'active', label: 'Đang sinh hoạt' },
                { value: 'new_transfer', label: 'Mới chuyển vào (+)' },
                { value: 'left', label: 'Rời đi / Chuyển phòng nhóm (-)' },
              ];
        const currentValue =
          selectPicker === 'group'
            ? form.group
            : selectPicker === 'category'
            ? form.category
            : form.membershipStatus;

        return (
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4"
            onClick={() => setSelectPicker(null)}
          >
            <div
              role="listbox"
              aria-label={title}
              className="w-full max-w-xs max-h-[75dvh] flex flex-col overflow-hidden rounded-3xl bg-m3-surface-low text-m3-on-surface shadow-xl border border-m3-outline-variant/50"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-3 border-b border-m3-outline-variant/40 bg-m3-surface flex items-center justify-between gap-2 shrink-0">
                <span className="text-sm font-bold text-m3-on-surface">{title}</span>
                <button
                  type="button"
                  onClick={() => setSelectPicker(null)}
                  aria-label="Đóng"
                  className="w-8 h-8 -mr-1.5 flex items-center justify-center rounded-full text-m3-on-variant hover:bg-m3-surface-high"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="overflow-y-auto divide-y divide-m3-outline-variant/35">
                {options.map((opt) => {
                  const selected = currentValue === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => {
                        if (selectPicker === 'group') {
                          const nextGroup = opt.value;
                          const normG = nextGroup
                            .normalize('NFD')
                            .replace(/[\u0300-\u036f]/g, '')
                            .replace(/đ/g, 'd')
                            .replace(/Đ/g, 'd')
                            .toLowerCase()
                            .trim();
                          const isAuxGroup =
                            normG === 'nhi' ||
                            normG === 'au' ||
                            normG.includes('au nhi') ||
                            normG.includes('thieu nhi');
                          setForm({
                            ...form,
                            group: nextGroup,
                            ...(!editingMember && isAuxGroup ? { isStarUnlisted: true } : {}),
                          });
                        } else if (selectPicker === 'category') {
                          const nextCat = opt.value as MemberCategory;
                          setForm({
                            ...form,
                            category: nextCat,
                            ...(nextCat === 'Thành viên phụ'
                              ? { isStarUnlisted: true }
                              : !editingMember && nextCat === 'Thiếu niên' && !baptismInput.trim()
                                ? { isStarUnlisted: true }
                                : {}),
                          });
                        } else {
                          const nextStatus = opt.value as MembershipStatus;
                          setForm({
                            ...form,
                            membershipStatus: nextStatus,
                            isActive: nextStatus === 'active' || nextStatus === 'new_transfer',
                          });
                        }
                        setSelectPicker(null);
                      }}
                      className={`w-full min-h-[46px] px-5 py-2.5 flex items-center justify-between gap-3 text-left text-sm m3-transition ${
                        selected
                          ? 'bg-m3-primary-container/70 text-m3-on-primary-container font-semibold'
                          : 'text-m3-on-surface hover:bg-m3-surface-high/60 font-medium'
                      }`}
                    >
                      <span className="truncate">{opt.label}</span>
                      <span
                        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 m3-transition ${
                          selected ? 'border-m3-primary' : 'border-m3-outline-variant'
                        }`}
                      >
                        {selected && (
                          <span className="w-2.5 h-2.5 rounded-full bg-m3-primary" />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Bulk Edit Modal */}
      {bulkEditOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-3 sm:p-4"
          onClick={() => !bulkEditSaving && setBulkEditOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Sửa hàng loạt thành viên"
            className="w-[95vw] sm:w-full sm:max-w-md bg-m3-surface-low text-m3-on-surface rounded-3xl shadow-xl max-h-[85dvh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-m3-outline-variant/50 flex items-center justify-between gap-2 shrink-0">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-m3-on-surface">
                  Sửa hàng loạt ({selectedIds.size} người)
                </h3>
                <p className="text-[0.65rem] text-m3-on-surface-variant">
                  Mục để &ldquo;Không đổi&rdquo; sẽ giữ nguyên giá trị hiện tại.
                </p>
              </div>
              <button
                type="button"
                disabled={bulkEditSaving}
                onClick={() => setBulkEditOpen(false)}
                className="min-h-[38px] min-w-[38px] -mr-2 rounded-full flex items-center justify-center text-m3-on-variant hover:bg-m3-surface-high"
                aria-label="Đóng"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-5 py-4 overflow-y-auto space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-m3-on-surface-variant mb-1">
                  Chuyển Tổ
                </label>
                <select
                  value={bulkGroup}
                  onChange={(e) => setBulkGroup(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl bg-m3-surface-high px-3 text-sm text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                >
                  <option value="">— Không đổi —</option>
                  {sortedGroups.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                  <option value="Tổ 99">Tổ 99 (Ngừng SH)</option>
                  <option value="Tổ 100">Tổ 100 (Ngừng SH)</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-m3-on-surface-variant mb-1">
                  Đổi Phân loại
                </label>
                <select
                  value={bulkCategory}
                  onChange={(e) => setBulkCategory(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl bg-m3-surface-high px-3 text-sm text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                >
                  <option value="">— Không đổi —</option>
                  {MEMBER_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-m3-on-surface-variant mb-1">
                  Ở Nhà Sinh Viên (NSV)
                </label>
                <select
                  value={bulkNsv}
                  onChange={(e) => setBulkNsv(e.target.value as 'KEEP' | 'YES' | 'NO')}
                  className="w-full min-h-[40px] rounded-xl bg-m3-surface-high px-3 text-sm text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                >
                  <option value="KEEP">— Không đổi —</option>
                  <option value="YES">Đang ở NSV</option>
                  <option value="NO">Không ở NSV</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-m3-on-surface-variant mb-1">
                  Loại thành viên
                </label>
                <select
                  value={bulkKind}
                  onChange={(e) => setBulkKind(e.target.value as 'KEEP' | 'OFFICIAL' | 'SECONDARY')}
                  className="w-full min-h-[40px] rounded-xl bg-m3-surface-high px-3 text-sm text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                >
                  <option value="KEEP">— Không đổi —</option>
                  <option value="OFFICIAL">Thành viên chính</option>
                  <option value="SECONDARY">Thành viên phụ (*)</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-m3-on-surface-variant mb-1">
                  Trạng thái tháng {filterMonth}/{filterYear}
                </label>
                <select
                  value={bulkStatus}
                  onChange={(e) => setBulkStatus(e.target.value as 'KEEP' | MembershipStatus)}
                  className="w-full min-h-[40px] rounded-xl bg-m3-surface-high px-3 text-sm text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                >
                  <option value="KEEP">— Không đổi —</option>
                  <option value="active">Đang sinh hoạt</option>
                  <option value="new_transfer">Mới chuyển vào</option>
                  <option value="left">Rời đi</option>
                </select>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-m3-outline-variant/50 bg-m3-surface flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                disabled={bulkEditSaving}
                onClick={() => setBulkEditOpen(false)}
                className="min-h-[40px] px-4 rounded-full bg-m3-surface-high text-xs sm:text-sm font-medium text-m3-on-surface hover:bg-m3-surface-highest"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={
                  bulkEditSaving ||
                  (!bulkGroup &&
                    !bulkCategory &&
                    bulkNsv === 'KEEP' &&
                    bulkKind === 'KEEP' &&
                    bulkStatus === 'KEEP')
                }
                onClick={async () => {
                  const targets = members.filter((m) => selectedIds.has(m.id));
                  if (targets.length === 0) return;
                  setBulkEditSaving(true);
                  try {
                    for (const m of targets) {
                      const nextMonthly =
                        bulkStatus !== 'KEEP'
                          ? { ...(m.monthlyStatuses ?? {}), [filterMonthKey]: bulkStatus }
                          : m.monthlyStatuses;
                      const updated: Member = {
                        ...m,
                        ...(bulkGroup ? { group: bulkGroup } : {}),
                        ...(bulkCategory ? { category: bulkCategory as MemberCategory } : {}),
                        ...(bulkNsv !== 'KEEP' ? { inStudentDorm: bulkNsv === 'YES' } : {}),
                        ...(bulkKind === 'OFFICIAL'
                          ? {
                              isStarUnlisted: false,
                              memberKind: 'official',
                              excludeFromChurchReport: false,
                            }
                          : bulkKind === 'SECONDARY'
                          ? {
                              isStarUnlisted: true,
                              memberKind: 'secondary',
                              excludeFromChurchReport: true,
                            }
                          : {}),
                        ...(bulkStatus !== 'KEEP'
                          ? {
                              monthlyStatuses: nextMonthly,
                              isActive: bulkStatus !== 'left',
                            }
                          : {}),
                      };
                      await onSaveMember(updated, false);
                    }
                    onToast?.(`Đã cập nhật ${targets.length} thành viên.`, 'success');
                    setSelectedIds(new Set());
                    setBulkEditOpen(false);
                  } catch {
                    onToast?.('Có lỗi khi cập nhật hàng loạt. Vui lòng thử lại.', 'error');
                  } finally {
                    setBulkEditSaving(false);
                  }
                }}
                className="min-h-[40px] px-5 rounded-full bg-m3-primary text-xs sm:text-sm font-semibold text-m3-on-primary hover:brightness-95 disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                {bulkEditSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bulkEditSaving ? 'Đang lưu...' : 'Áp dụng thay đổi'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
