import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Lock,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  AttendanceWeekDoc,
  createSafeId,
  FollowUpItem,
  FollowUpStatus,
  isAttending,
  makeAutoFollowUpId,
  MEETINGS,
  Member,
} from '../types';
import { getWeekInfoFromKey, shiftWeekKey } from '../utils/dates';
import { ConfirmModal } from './ConfirmModal';
import { DisplayPreferences } from '../hooks/useDisplayPrefs';
import { useBackButton } from '../hooks/useBackButton';
import { compareGroupsNatural, isExcludedFollowUpGroup } from '../utils/sort';

interface FollowUpsTabProps {
  members: Member[];
  groups: string[];
  attendance: Record<string, AttendanceWeekDoc>;
  followups: Record<string, FollowUpItem>;
  selectedWeekKey: string;
  onSelectWeekKey: (wk: string) => void;
  onSaveFollowUp: (item: FollowUpItem) => Promise<void>;
  onDeleteFollowUp: (id: string) => Promise<void>;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
  displayPrefs: DisplayPreferences;
  canEdit?: boolean;
  fabAddTrigger?: number;
}

export const FollowUpsTab: React.FC<FollowUpsTabProps> = ({
  members,
  groups,
  attendance,
  followups,
  selectedWeekKey,
  onSelectWeekKey,
  onSaveFollowUp,
  onDeleteFollowUp,
  onToast,
  displayPrefs,
  canEdit = true,
  fabAddTrigger = 0,
}) => {
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | FollowUpStatus>('ALL');
  const [absenceFilter, setAbsenceFilter] = useState<'zero' | 'any'>('zero');

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<FollowUpItem | null>(null);
  const [formMemberId, setFormMemberId] = useState('');
  const [formMemberName, setFormMemberName] = useState('');
  const [formGroup, setFormGroup] = useState('Tổ 1');
  const [formCategory, setFormCategory] = useState('Mới');
  const [formMethod, setFormMethod] = useState('');
  const [formAssignee, setFormAssignee] = useState('');
  const [formNote, setFormNote] = useState('');
  const [formErr, setFormErr] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<FollowUpItem | null>(null);

  useBackButton(editModalOpen, () => setEditModalOpen(false));

  const weekInfo = getWeekInfoFromKey(selectedWeekKey);
  const weekDoc = attendance[selectedWeekKey];

  // Exclude Tổ 99 and Tổ 100 exclusively inside the "Thực hiện" tab (Firestore data untouched)
  const visibleGroups = useMemo(
    () => groups.filter((g) => !isExcludedFollowUpGroup(g)).sort(compareGroupsNatural),
    [groups]
  );

  const visibleMembers = useMemo(
    () => members.filter((m) => !isExcludedFollowUpGroup(m.group)),
    [members]
  );

  const excludedMemberIds = useMemo(() => {
    const set = new Set<string>();
    for (const m of members) {
      if (isExcludedFollowUpGroup(m.group)) {
        set.add(m.id);
      }
    }
    return set;
  }, [members]);

  // Auto-generate care list for members absent >= 1 meeting in the selected week + manual entries
  const combinedList = useMemo(() => {
    const items: FollowUpItem[] = [];
    const seenAutoIds = new Set<string>();

    // 1. Auto items from active eligible members matching absenceFilter (default: attended 0/7 meetings)
    visibleMembers
      .filter((m) => m.isActive)
      .forEach((m) => {
        const mask = weekDoc?.records[m.id] ?? 0;
        const missed = MEETINGS.filter((mt) => !isAttending(mask, mt.bit)).map((mt) => mt.shortLabel);
        const matchesAbsence =
          absenceFilter === 'zero'
            ? missed.length === MEETINGS.length
            : missed.length >= 1;
        if (matchesAbsence) {
          const autoId = makeAutoFollowUpId(selectedWeekKey, m.id);
          seenAutoIds.add(autoId);
          const existing = followups[autoId];
          items.push({
            id: autoId,
            memberId: m.id,
            memberName: m.fullName,
            group: m.group,
            category: m.category,
            periodKey: selectedWeekKey,
            absentCount: missed.length,
            absentMeetings: missed,
            method: existing?.method ?? '',
            assignee: existing?.assignee ?? '',
            note: existing?.note ?? '',
            status: existing?.status ?? 'pending',
            source: 'auto',
          });
        }
      });

    // 2. Manual items for this period (also excluding Tổ 99 & Tổ 100 by group or memberId)
    Object.values(followups)
      .filter(
        (f) =>
          f.source === 'manual' &&
          (!f.periodKey || f.periodKey === selectedWeekKey) &&
          !isExcludedFollowUpGroup(f.group) &&
          !(f.memberId && excludedMemberIds.has(f.memberId))
      )
      .forEach((f) => items.push(f));

    // Apply Group & Status filters
    const activeGroupFilter = isExcludedFollowUpGroup(groupFilter) ? 'ALL' : groupFilter;
    return items.filter((item) => {
      if (isExcludedFollowUpGroup(item.group)) return false;
      if (activeGroupFilter !== 'ALL' && item.group !== activeGroupFilter) return false;
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      return true;
    });
  }, [
    visibleMembers,
    excludedMemberIds,
    weekDoc,
    followups,
    selectedWeekKey,
    groupFilter,
    statusFilter,
    absenceFilter,
  ]);

  const doneCount = combinedList.filter((i) => i.status === 'done').length;

  const handleToggleDone = async (item: FollowUpItem) => {
    const nextStatus: FollowUpStatus = item.status === 'done' ? 'pending' : 'done';
    await onSaveFollowUp({ ...item, status: nextStatus });
  };

  const openManualAdd = () => {
    setEditingItem(null);
    setFormMemberId('');
    setFormMemberName('');
    setFormGroup(visibleGroups[0] || 'Tổ 1');
    setFormCategory('Mới');
    setFormMethod('');
    setFormAssignee('');
    setFormNote('');
    setFormErr('');
    setEditModalOpen(true);
  };

  const prevFabTriggerRef = useRef(fabAddTrigger);
  useEffect(() => {
    if (fabAddTrigger > 0 && fabAddTrigger !== prevFabTriggerRef.current && canEdit) {
      openManualAdd();
    }
    prevFabTriggerRef.current = fabAddTrigger;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fabAddTrigger, canEdit]);

  const openEdit = (item: FollowUpItem) => {
    setEditingItem(item);
    setFormMemberId(item.memberId);
    setFormMemberName(item.memberName);
    setFormGroup(item.group);
    setFormCategory(item.category);
    setFormMethod(item.method);
    setFormAssignee(item.assignee);
    setFormNote(item.note);
    setFormErr('');
    setEditModalOpen(true);
  };

  const handlePickExistingMember = (mid: string) => {
    setFormMemberId(mid);
    const found = visibleMembers.find((m) => m.id === mid);
    if (found) {
      setFormMemberName(found.fullName);
      setFormGroup(found.group);
      setFormCategory(found.category);
    }
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = formMemberName.trim();
    if (!name) {
      setFormErr('Vui lòng chọn hoặc nhập tên thành viên cần chăm sóc.');
      return;
    }

    const item: FollowUpItem = editingItem
      ? {
          ...editingItem,
          memberName: name,
          group: formGroup,
          category: formCategory,
          method: formMethod.trim(),
          assignee: formAssignee.trim(),
          note: formNote.trim(),
        }
      : {
          id: createSafeId('manual'),
          memberId: formMemberId,
          memberName: name,
          group: formGroup,
          category: formCategory,
          periodKey: selectedWeekKey,
          absentCount: 0,
          absentMeetings: [],
          method: formMethod.trim(),
          assignee: formAssignee.trim(),
          note: formNote.trim(),
          status: 'pending',
          source: 'manual',
        };

    await onSaveFollowUp(item);
    setEditModalOpen(false);
    onToast(editingItem ? 'Đã cập nhật mục chăm sóc.' : 'Đã thêm mục chăm sóc thủ công.');
  };

  const handleCopyZalo = async () => {
    const pending = combinedList.filter((i) => i.status === 'pending');
    if (pending.length === 0) {
      onToast('Không có mục chưa thực hiện để sao chép.', 'info');
      return;
    }
    const lines = [
      `DANH SÁCH CHĂM SÓC — ${weekInfo.label}`,
      ...(groupFilter !== 'ALL' ? [`Tổ: ${groupFilter}`] : []),
      '',
      ...pending.map(
        (it, idx) =>
          `${idx + 1}. ${it.memberName} (${it.group})${
            it.absentCount > 0 ? ` — vắng ${it.absentCount} buổi` : ''
          }${it.method ? ` | Cách: ${it.method}` : ''}${it.assignee ? ` | PT: ${it.assignee}` : ''}`
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      onToast(`Đã chép ${pending.length} mục chăm sóc để dán gửi Zalo.`);
    } catch {
      onToast('Không thể sao chép tự động trên trình duyệt này.', 'error');
    }
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="bg-m3-surface-low rounded-2xl p-2.5 sm:p-3.5 space-y-2 sm:space-y-2.5 m3-transition">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 sm:gap-2.5">
          {/* Week selector */}
          <div className="flex items-center gap-1.5 min-w-0 w-full lg:w-auto">
            <button
              type="button"
              onClick={() => onSelectWeekKey(shiftWeekKey(selectedWeekKey, -1))}
              className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-full bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest m3-transition shrink-0"
              aria-label="Tuần trước"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <div className="min-h-[32px] flex-1 min-w-0 lg:flex-none flex items-center justify-center px-3 rounded-full bg-m3-surface text-[0.6875rem] sm:text-[0.6875rem] font-medium text-m3-on-surface tabular-nums truncate">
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

          {/* Primary Actions */}
          <div className="grid grid-cols-2 sm:flex sm:items-center gap-1.5 sm:gap-2 shrink-0 w-full lg:w-auto">
            <button
              type="button"
              onClick={() => void handleCopyZalo()}
              className="flex-1 sm:flex-none min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-secondary-container px-3 sm:px-3.5 text-[0.6875rem] sm:text-[0.6875rem] font-medium text-m3-on-secondary-container hover:brightness-95 dark:hover:brightness-110 m3-transition whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5 shrink-0" />
              <span>Chép gửi Zalo</span>
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={openManualAdd}
                className="flex-1 sm:flex-none min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary px-3.5 sm:px-4 text-[0.6875rem] sm:text-[0.6875rem] font-medium text-m3-on-primary hover:bg-m3-primary-hover m3-transition whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>Thêm thủ công</span>
              </button>
            )}
          </div>
        </div>

        {!canEdit && (
          <div className="flex items-center gap-2 rounded-2xl bg-m3-tertiary-container px-3 py-2 text-[0.65rem] text-m3-on-tertiary-container">
            <Lock className="w-3 h-3 shrink-0" />
            <span>
              <strong>Chỉ xem</strong> — Chỉ Quản trị viên mới được cập nhật danh sách chăm sóc. Bạn vẫn có thể chép gửi Zalo.
            </span>
          </div>
        )}

        {/* Filters */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-2.5 pt-2 border-t border-m3-outline-variant/60">
          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
            <div className="grid grid-cols-3 sm:inline-flex items-center p-0.5 bg-m3-surface-high rounded-full w-full sm:w-auto">
              {(
                [
                  { id: 'ALL', label: 'Tất cả' },
                  { id: 'pending', label: 'Chưa xong' },
                  { id: 'done', label: 'Đã xong' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`min-h-[30px] px-2.5 rounded-full text-[0.65rem] sm:text-[0.6875rem] font-medium m3-transition whitespace-nowrap ${
                    statusFilter === tab.id
                      ? 'bg-m3-primary-container text-m3-on-primary-container font-semibold'
                      : 'text-m3-on-variant hover:text-m3-on-surface'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 sm:flex sm:items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
              <select
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value)}
                className="w-full sm:w-auto min-h-[34px] rounded-full bg-m3-surface-high px-3 text-[0.6875rem] sm:text-[0.6875rem] font-medium text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
              >
                <option value="ALL">Tất cả các tổ</option>
                {visibleGroups.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
              <select
                value={absenceFilter}
                onChange={(e) => setAbsenceFilter(e.target.value as 'zero' | 'any')}
                className="w-full sm:w-auto min-h-[34px] rounded-full bg-m3-surface-high px-3 text-[0.6875rem] sm:text-[0.6875rem] font-medium text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                aria-label="Mức độ vắng"
              >
                <option value="zero">0/7 buổi (vắng hết)</option>
                <option value="any">Vắng ≥ 1 buổi</option>
              </select>
            </div>
          </div>

          <div className="text-[0.65rem] text-m3-on-variant tabular-nums leading-snug">
            {absenceFilter === 'zero' ? 'Mặc định: 0/7 buổi' : 'Tự lọc vắng ≥ 1 buổi'} ·{' '}
            <strong className="text-m3-primary">{doneCount}</strong>/{combinedList.length} đã hoàn thành
          </div>
        </div>
      </div>

      {/* Summary Table with STT Column */}
      <div
        className={`${
          displayPrefs.mobileFollowUpCards ? 'hidden md:block' : ''
        } bg-m3-surface-low rounded-2xl overflow-hidden`}
      >
        <div className="w-full overflow-x-auto scroll-smooth-x">
          <table className="w-full border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-m3-surface border-b border-m3-outline-variant/60 text-m3-on-surface">
                <th
                  className={`${
                    displayPrefs.stickyFirstCol ? 'sticky left-0 z-10' : ''
                  } bg-m3-surface w-10 sm:w-12 px-2 py-3 text-center font-semibold border-r border-m3-outline-variant/40`}
                >
                  STT
                </th>
                <th
                  className={`${
                    displayPrefs.stickyFirstCol
                      ? 'sticky left-10 sm:left-12 z-10'
                      : ''
                  } bg-m3-surface px-3 py-3 text-left font-semibold ${
                    displayPrefs.compactMobile ? 'min-w-[140px]' : 'min-w-[160px] sm:min-w-[180px]'
                  } border-r border-m3-outline-variant/40`}
                >
                  Họ và tên
                </th>
                <th className="px-3 py-3 text-left font-semibold min-w-[130px] border-r border-m3-outline-variant/40">
                  Tình trạng vắng
                </th>
                <th className="px-3 py-3 text-left font-semibold min-w-[200px] border-r border-m3-outline-variant/40">
                  Phương cách chăm sóc
                </th>
                <th className="px-3 py-3 text-left font-semibold min-w-[140px] border-r border-m3-outline-variant/40">
                  Phụ trách
                </th>
                <th className="w-20 px-2 py-3 text-center font-semibold border-r border-m3-outline-variant/40">
                  Xong
                </th>
                {canEdit && (
                  <th className="w-20 px-2 py-3 text-center font-semibold">Sửa</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-m3-outline-variant/40">
              {combinedList.length === 0 ? (
                <tr>
                  <td colSpan={canEdit ? 7 : 6} className="px-6 py-10 text-center text-sm text-m3-on-variant">
                    Chưa có mục chăm sóc nào theo bộ lọc hiện tại.
                  </td>
                </tr>
              ) : (
                combinedList.map((item, idx) => {
                  const isDone = item.status === 'done';
                  const cellPy = displayPrefs.compactMobile ? 'py-2' : 'py-2.5';
                  const stickyCellBg = isDone ? 'bg-m3-primary-container/40' : 'bg-m3-surface-low';
                  return (
                    <tr
                      key={item.id}
                      className={`m3-transition ${
                        isDone ? 'bg-m3-primary-container/30 text-m3-on-variant' : 'hover:bg-m3-surface/65'
                      }`}
                    >
                      <td
                        className={`${
                          displayPrefs.stickyFirstCol ? `sticky left-0 z-10 ${stickyCellBg}` : ''
                        } px-2 ${cellPy} text-center font-mono text-xs tabular-nums border-r border-m3-outline-variant/40`}
                      >
                        {idx + 1}
                      </td>
                      <td
                        className={`${
                          displayPrefs.stickyFirstCol
                            ? `sticky left-10 sm:left-12 z-10 ${stickyCellBg}`
                            : ''
                        } px-3 ${cellPy} border-r border-m3-outline-variant/40`}
                      >
                        <div
                          className={`font-medium whitespace-nowrap ${
                            isDone ? 'line-through text-m3-on-variant' : 'text-m3-on-surface'
                          }`}
                        >
                          {item.memberName}
                        </div>
                        <div className="text-[0.65rem] text-m3-on-variant">
                          {item.group} · {item.category}
                          {item.source === 'manual' ? ' · Thủ công' : ''}
                        </div>
                      </td>
                      <td className={`px-3 ${cellPy} text-xs border-r border-m3-outline-variant/40`}>
                        {item.absentCount > 0 ? (() => {
                          const attendedCount = MEETINGS.length - item.absentCount;
                          const attendedNames =
                            attendedCount === 1
                              ? MEETINGS.filter((mt) => !item.absentMeetings.includes(mt.shortLabel)).map((mt) => mt.shortLabel)
                              : [];
                          return (
                            <div>
                              <div className="font-semibold text-m3-error tabular-nums">
                                {attendedCount === 0
                                  ? '0/7'
                                  : attendedCount === 1
                                  ? '1/7'
                                  : `Vắng ${item.absentCount}/7`}
                              </div>
                              {attendedCount === 1 && attendedNames.length > 0 ? (
                                <div className="text-[0.65rem] text-m3-on-variant leading-tight mt-0.5 max-w-[190px]">
                                  Chỉ có: <span className="font-medium text-m3-on-surface">{attendedNames.join(', ')}</span>
                                </div>
                              ) : attendedCount > 1 ? (
                                <div className="text-[0.65rem] text-m3-on-variant leading-tight mt-0.5 max-w-[190px]">
                                  {item.absentMeetings.join(', ')}
                                </div>
                              ) : null}
                            </div>
                          );
                        })() : (
                          <span className="text-m3-on-variant">Thêm thủ công</span>
                        )}
                      </td>
                      <td className={`px-3 ${cellPy} text-xs border-r border-m3-outline-variant/40`}>
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => openEdit(item)}
                          className={`w-full text-left min-h-[36px] flex items-center text-m3-on-surface ${
                            canEdit ? 'hover:text-m3-primary' : 'cursor-default'
                          }`}
                        >
                          {item.method || (
                            <span className="italic text-m3-on-variant/75">
                              {canEdit ? 'Chạm để nhập phương cách...' : '—'}
                            </span>
                          )}
                        </button>
                      </td>
                      <td className={`px-3 ${cellPy} text-xs border-r border-m3-outline-variant/40`}>
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => openEdit(item)}
                          className={`w-full text-left min-h-[36px] flex items-center text-m3-on-surface ${
                            canEdit ? 'hover:text-m3-primary' : 'cursor-default'
                          }`}
                        >
                          {item.assignee || (
                            <span className="italic text-m3-on-variant/75">Chưa phân công</span>
                          )}
                        </button>
                      </td>
                      <td className="p-0 text-center border-r border-m3-outline-variant/40">
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => void handleToggleDone(item)}
                          aria-label={isDone ? 'Đánh dấu chưa xong' : 'Đánh dấu hoàn thành'}
                          aria-pressed={isDone}
                          className={`w-full min-h-[48px] flex items-center justify-center m3-transition ${
                            canEdit ? 'hover:bg-m3-surface-high/60' : 'opacity-60 cursor-not-allowed'
                          }`}
                        >
                          <span
                            className={`h-7 w-7 rounded-full flex items-center justify-center m3-transition ${
                              isDone
                                ? 'bg-m3-primary text-m3-on-primary'
                                : 'bg-m3-surface-high text-transparent hover:bg-m3-primary-container'
                            }`}
                          >
                            <Check className="w-4 h-4 stroke-[2.5]" />
                          </span>
                        </button>
                      </td>
                      {canEdit && (
                        <td className="px-1.5 py-2 text-center">
                          <div className="inline-flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => openEdit(item)}
                              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-m3-on-variant hover:bg-m3-surface-high hover:text-m3-primary m3-transition"
                              aria-label={`Sửa ${item.memberName}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {item.source === 'manual' && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(item)}
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-m3-on-variant hover:bg-m3-error-container hover:text-m3-on-error-container m3-transition"
                                aria-label={`Xóa ${item.memberName}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Optional Mobile Touch-First Cards (with STT 1, 2, 3...) */}
      {displayPrefs.mobileFollowUpCards && (
        <div className={`md:hidden ${displayPrefs.compactMobile ? 'space-y-2.5' : 'space-y-3'}`}>
          {combinedList.length === 0 ? (
            <div className="bg-m3-surface-low rounded-2xl p-8 text-center text-sm text-m3-on-variant">
              Chưa có mục chăm sóc nào theo bộ lọc hiện tại.
            </div>
          ) : (
            combinedList.map((item, idx) => {
              const isDone = item.status === 'done';
              return (
                <div
                  key={item.id}
                  className={`rounded-2xl m3-transition ${
                    displayPrefs.compactMobile ? 'p-3.5 space-y-2' : 'p-4 space-y-2.5'
                  } ${
                    isDone
                      ? 'bg-m3-primary-container/50'
                      : 'bg-m3-surface-lowest dark:bg-m3-surface'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div
                        className={`text-base font-semibold leading-snug ${
                          isDone ? 'line-through text-m3-on-variant' : 'text-m3-on-surface'
                        }`}
                      >
                        <span className="font-mono text-xs text-m3-on-variant/75 mr-1.5 tabular-nums">
                          {idx + 1}.
                        </span>
                        {item.memberName}
                      </div>
                      <div className="mt-0.5 text-xs text-m3-on-variant">
                        {item.group} · {item.category}
                        {item.source === 'manual' ? ' · Thủ công' : ''}
                      </div>
                    </div>
                    {item.absentCount > 0 && (() => {
                      const attendedCount = MEETINGS.length - item.absentCount;
                      return (
                        <span className="text-xs font-semibold text-m3-error bg-m3-error-container/70 px-2.5 py-1 rounded-full tabular-nums shrink-0">
                          {attendedCount === 0
                            ? '0/7'
                            : attendedCount === 1
                            ? '1/7'
                            : `Vắng ${item.absentCount}/7`}
                        </span>
                      );
                    })()}
                  </div>

                  {item.absentCount > 0 && (() => {
                    const attendedCount = MEETINGS.length - item.absentCount;
                    if (attendedCount === 0) return null;
                    if (attendedCount === 1) {
                      const attendedNames = MEETINGS.filter(
                        (mt) => !item.absentMeetings.includes(mt.shortLabel)
                      ).map((mt) => mt.shortLabel);
                      return attendedNames.length > 0 ? (
                        <div className="text-xs text-m3-on-variant leading-relaxed">
                          <span className="font-medium">Chỉ có: </span>
                          <span className="text-m3-on-surface font-medium">{attendedNames.join(', ')}</span>
                        </div>
                      ) : null;
                    }
                    return (
                      <div className="text-xs text-m3-on-variant leading-relaxed">
                        <span className="font-medium">Vắng: </span>
                        {item.absentMeetings.join(', ')}
                      </div>
                    );
                  })()}

                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => openEdit(item)}
                    className={`w-full text-left rounded-2xl bg-m3-surface px-3.5 py-2.5 text-xs space-y-1 m3-transition ${
                      canEdit ? 'active:bg-m3-surface-high' : 'cursor-default'
                    }`}
                  >
                    <div className="text-m3-on-surface">
                      <span className="font-semibold text-m3-on-variant">Phương cách: </span>
                      {item.method || (
                        <span className="italic text-m3-on-variant/75">
                          {canEdit ? 'Chạm để nhập...' : '—'}
                        </span>
                      )}
                    </div>
                    <div className="text-m3-on-surface">
                      <span className="font-semibold text-m3-on-variant">Phụ trách: </span>
                      {item.assignee || <span className="italic text-m3-on-variant/75">Chưa phân công</span>}
                    </div>
                  </button>

                  {canEdit && (
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => void handleToggleDone(item)}
                        aria-pressed={isDone}
                        className={`min-h-[42px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-full px-4 text-xs font-semibold m3-transition ${
                          isDone
                            ? 'bg-m3-primary text-m3-on-primary'
                            : 'bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest'
                        }`}
                      >
                        <Check className="w-4 h-4 stroke-[2.5]" />
                        <span>{isDone ? 'Đã hoàn thành' : 'Đánh dấu hoàn thành'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openEdit(item)}
                        className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-full bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest m3-transition"
                        aria-label={`Sửa ${item.memberName}`}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>

                      {item.source === 'manual' && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(item)}
                          className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-full bg-m3-error-container text-m3-on-error-container hover:brightness-95 m3-transition"
                          aria-label={`Xóa ${item.memberName}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Add/Edit FollowUp Modal */}
      {editModalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-2.5 sm:p-4">
          <div className="w-[95vw] sm:w-full sm:max-w-md max-h-[85dvh] overflow-y-auto rounded-3xl bg-m3-surface-low text-m3-on-surface shadow-xl">
            <div className="sticky top-0 z-10 flex items-center justify-between gap-4 bg-m3-surface-low border-b border-m3-outline-variant/50 px-5 sm:px-6 py-4">
              <h2 className="text-base font-semibold text-m3-on-surface">
                {editingItem ? 'Cập nhật chăm sóc' : 'Thêm mục chăm sóc thủ công'}
              </h2>
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center rounded-full text-m3-on-variant hover:bg-m3-surface-high m3-transition"
                aria-label="Đóng"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveModal} className="p-5 sm:p-6 space-y-4">
              {!editingItem && (
                <div>
                  <label className="block text-xs font-semibold text-m3-on-variant mb-1.5">
                    Chọn từ danh sách thành viên (tuỳ chọn)
                  </label>
                  <select
                    value={formMemberId}
                    onChange={(e) => handlePickExistingMember(e.target.value)}
                    className="w-full min-h-[44px] rounded-full bg-m3-surface-high px-4 text-sm text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                  >
                    <option value="">-- Nhập tên mới bên dưới --</option>
                    {visibleMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.fullName} ({m.group})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-m3-on-variant mb-1.5">
                  Họ và tên <span className="text-m3-error">*</span>
                </label>
                <input
                  type="text"
                  value={formMemberName}
                  onChange={(e) => setFormMemberName(e.target.value)}
                  disabled={editingItem?.source === 'auto'}
                  maxLength={100}
                  placeholder="vd: Nguyễn Văn Bình"
                  className="w-full min-h-[44px] rounded-full bg-m3-surface-high px-4 text-sm text-m3-on-surface placeholder:text-m3-on-variant/70 disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                />
              </div>

              {!editingItem && (
                <div>
                  <label className="block text-xs font-semibold text-m3-on-variant mb-1.5">Tổ</label>
                  <select
                    value={formGroup}
                    onChange={(e) => setFormGroup(e.target.value)}
                    className="w-full min-h-[44px] rounded-full bg-m3-surface-high px-4 text-sm text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                  >
                    {visibleGroups.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-m3-on-variant mb-1.5">
                  Phương cách chăm sóc
                </label>
                <input
                  type="text"
                  value={formMethod}
                  onChange={(e) => setFormMethod(e.target.value)}
                  maxLength={300}
                  placeholder="vd: Gọi điện hỏi thăm, hẹn thăm nhà, gửi bài NCSS..."
                  className="w-full min-h-[44px] rounded-full bg-m3-surface-high px-4 text-sm text-m3-on-surface placeholder:text-m3-on-variant/70 focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-m3-on-variant mb-1.5">
                  Người phụ trách
                </label>
                <input
                  type="text"
                  value={formAssignee}
                  onChange={(e) => setFormAssignee(e.target.value)}
                  maxLength={100}
                  placeholder="vd: Anh Minh Khôi"
                  className="w-full min-h-[44px] rounded-full bg-m3-surface-high px-4 text-sm text-m3-on-surface placeholder:text-m3-on-variant/70 focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-m3-on-variant mb-1.5">
                  Ghi chú thêm
                </label>
                <textarea
                  rows={2}
                  value={formNote}
                  onChange={(e) => setFormNote(e.target.value)}
                  maxLength={300}
                  placeholder="Tình hình học tập, công việc, lịch hẹn..."
                  className="w-full rounded-2xl bg-m3-surface-high px-4 py-2.5 text-sm text-m3-on-surface placeholder:text-m3-on-variant/70 focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                />
              </div>

              {formErr && <p className="text-xs font-medium text-m3-error">{formErr}</p>}

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditModalOpen(false)}
                  className="min-h-[42px] px-5 rounded-full bg-m3-surface-high text-sm font-medium text-m3-on-surface hover:bg-m3-surface-highest m3-transition"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] px-6 rounded-full bg-m3-primary text-sm font-medium text-m3-on-primary hover:bg-m3-primary-hover m3-transition"
                >
                  Lưu chăm sóc
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={!!deleteTarget}
        title="Xóa mục chăm sóc?"
        description={`Bạn muốn xóa mục chăm sóc thủ công cho "${deleteTarget?.memberName ?? ''}"?`}
        confirmLabel="Xóa"
        cancelLabel="Hủy"
        danger
        onConfirm={() => {
          if (deleteTarget) void onDeleteFollowUp(deleteTarget.id);
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
