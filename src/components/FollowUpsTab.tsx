import React, { useMemo, useState } from 'react';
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
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3">
          {/* Week selector */}
          <div className="flex items-center gap-1.5 min-w-0 w-full lg:w-auto">
            <button
              type="button"
              onClick={() => onSelectWeekKey(shiftWeekKey(selectedWeekKey, -1))}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 shrink-0"
              aria-label="Tuần trước"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="min-h-[40px] flex-1 min-w-0 lg:flex-none flex items-center justify-center px-2.5 sm:px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs sm:text-sm font-medium text-slate-900 tabular-nums truncate">
              {weekInfo.label}
            </div>
            <button
              type="button"
              onClick={() => onSelectWeekKey(shiftWeekKey(selectedWeekKey, 1))}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 shrink-0"
              aria-label="Tuần sau"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Primary Actions */}
          <div className="flex items-center gap-2 shrink-0 flex-wrap w-full lg:w-auto">
            <button
              type="button"
              onClick={() => void handleCopyZalo()}
              className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5 shrink-0" />
              <span>Chép gửi Zalo</span>
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={openManualAdd}
                className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 sm:px-4 text-xs sm:text-sm font-medium text-white hover:bg-[#162C49] whitespace-nowrap"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Thêm thủ công</span>
              </button>
            )}
          </div>
        </div>

        {!canEdit && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <Lock className="w-3.5 h-3.5 shrink-0 text-amber-700" />
            <span>
              <strong>Chỉ xem</strong> — Chỉ Quản trị viên mới được cập nhật danh sách chăm sóc. Bạn vẫn có thể chép gửi Zalo.
            </span>
          </div>
        )}

        {/* Filters */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
            <div className="grid grid-cols-3 sm:inline-flex items-center p-1 bg-slate-100 rounded-lg w-full sm:w-auto">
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
                  className={`min-h-[34px] px-2 sm:px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto">
              <select
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value)}
                className="w-full sm:w-auto min-h-[40px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus:border-[#1E3A5F] focus:outline-none"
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
                className="w-full sm:w-auto min-h-[40px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus:border-[#1E3A5F] focus:outline-none"
                aria-label="Mức độ vắng"
              >
                <option value="zero">0/7 buổi (vắng hết)</option>
                <option value="any">Vắng ≥ 1 buổi</option>
              </select>
            </div>
          </div>

          <div className="text-xs text-slate-500 tabular-nums">
            {absenceFilter === 'zero' ? 'Mặc định: 0/7 buổi' : 'Tự lọc vắng ≥ 1 buổi'} ·{' '}
            <strong className="text-emerald-700">{doneCount}</strong>/{combinedList.length} đã hoàn thành
          </div>
        </div>
      </div>

      {/* Summary Table with STT Column (Both Mobile Scrollable & Desktop Crisp) */}
      <div
        className={`${
          displayPrefs.mobileFollowUpCards ? 'hidden md:block' : ''
        } bg-white border border-slate-200 rounded-xl overflow-hidden`}
      >
        <div className="w-full overflow-x-auto scroll-smooth-x">
          <table className="w-full border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-700">
                <th
                  className={`${
                    displayPrefs.stickyFirstCol ? 'sticky left-0 z-10' : ''
                  } bg-slate-50 w-10 sm:w-12 px-2 py-2.5 sm:py-3 text-center font-semibold border-r border-slate-200`}
                >
                  STT
                </th>
                <th
                  className={`${
                    displayPrefs.stickyFirstCol
                      ? 'sticky left-10 sm:left-12 z-10 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.12)]'
                      : ''
                  } bg-slate-50 px-3 py-2.5 sm:py-3 text-left font-semibold ${
                    displayPrefs.compactMobile ? 'min-w-[140px]' : 'min-w-[160px] sm:min-w-[180px]'
                  } border-r border-slate-200`}
                >
                  Họ và tên
                </th>
                <th className="px-3 py-3 text-left font-semibold min-w-[130px] border-r border-slate-200">
                  Tình trạng vắng
                </th>
                <th className="px-3 py-3 text-left font-semibold min-w-[200px] border-r border-slate-200">
                  Phương cách chăm sóc
                </th>
                <th className="px-3 py-3 text-left font-semibold min-w-[140px] border-r border-slate-200">
                  Phụ trách
                </th>
                <th className="w-20 px-2 py-3 text-center font-semibold border-r border-slate-200">
                  Xong
                </th>
                {canEdit && (
                  <th className="w-20 px-2 py-3 text-center font-semibold">Sửa</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {combinedList.length === 0 ? (
                <tr>
                  <td colSpan={canEdit ? 7 : 6} className="px-6 py-10 text-center text-sm text-slate-500">
                    Chưa có mục chăm sóc nào theo bộ lọc hiện tại.
                  </td>
                </tr>
              ) : (
                combinedList.map((item, idx) => {
                  const isDone = item.status === 'done';
                  const cellPy = displayPrefs.compactMobile ? 'py-1.5' : 'py-2.5';
                  const stickyCellBg = isDone ? 'bg-[#F3FBF7]' : 'bg-white';
                  return (
                    <tr
                      key={item.id}
                      className={`transition-colors ${
                        isDone ? 'bg-emerald-50/35 text-slate-500' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td
                        className={`${
                          displayPrefs.stickyFirstCol ? `sticky left-0 z-10 ${stickyCellBg}` : ''
                        } px-2 ${cellPy} text-center font-mono text-xs tabular-nums border-r border-slate-200`}
                      >
                        {idx + 1}
                      </td>
                      <td
                        className={`${
                          displayPrefs.stickyFirstCol
                            ? `sticky left-10 sm:left-12 z-10 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.08)] ${stickyCellBg}`
                            : ''
                        } px-3 ${cellPy} border-r border-slate-200`}
                      >
                        <div
                          className={`font-medium whitespace-nowrap ${
                            isDone ? 'line-through text-slate-500' : 'text-slate-900'
                          }`}
                        >
                          {item.memberName}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {item.group} · {item.category}
                          {item.source === 'manual' ? ' · Thủ công' : ''}
                        </div>
                      </td>
                      <td className={`px-3 ${cellPy} text-xs border-r border-slate-200`}>
                        {item.absentCount > 0 ? (
                          <div>
                            <div className="font-semibold text-red-700 tabular-nums">
                              {item.absentCount === MEETINGS.length
                                ? '0/7 buổi (vắng hết)'
                                : `Vắng ${item.absentCount}/7 buổi`}
                            </div>
                            <div className="text-[11px] text-slate-500 leading-tight mt-0.5 max-w-[190px]">
                              {item.absentMeetings.join(', ')}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-500">Thêm thủ công</span>
                        )}
                      </td>
                      <td className={`px-3 ${cellPy} text-xs border-r border-slate-200`}>
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => openEdit(item)}
                          className={`w-full text-left min-h-[36px] flex items-center text-slate-700 ${
                            canEdit ? 'hover:text-[#1E3A5F]' : 'cursor-default'
                          }`}
                        >
                          {item.method || (
                            <span className="italic text-slate-400">
                              {canEdit ? 'Chạm để nhập phương cách...' : '—'}
                            </span>
                          )}
                        </button>
                      </td>
                      <td className={`px-3 ${cellPy} text-xs border-r border-slate-200`}>
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => openEdit(item)}
                          className={`w-full text-left min-h-[36px] flex items-center text-slate-700 ${
                            canEdit ? 'hover:text-[#1E3A5F]' : 'cursor-default'
                          }`}
                        >
                          {item.assignee || (
                            <span className="italic text-slate-400">Chưa phân công</span>
                          )}
                        </button>
                      </td>
                      <td className="p-0 text-center border-r border-slate-200">
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => void handleToggleDone(item)}
                          aria-label={isDone ? 'Đánh dấu chưa xong' : 'Đánh dấu hoàn thành'}
                          aria-pressed={isDone}
                          className={`w-full min-h-[48px] flex items-center justify-center transition-colors ${
                            canEdit ? 'hover:bg-slate-100/70' : 'opacity-60 cursor-not-allowed'
                          }`}
                        >
                          <span
                            className={`h-7 w-7 rounded-md flex items-center justify-center border transition-colors ${
                              isDone
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'bg-white border-slate-300 text-transparent hover:border-emerald-600'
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
                              className="min-h-[36px] min-w-[32px] flex items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-[#1E3A5F]"
                              aria-label={`Sửa ${item.memberName}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {item.source === 'manual' && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(item)}
                                className="min-h-[36px] min-w-[32px] flex items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-700"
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
        <div className={`md:hidden ${displayPrefs.compactMobile ? 'space-y-2' : 'space-y-2.5'}`}>
          {combinedList.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
              Chưa có mục chăm sóc nào theo bộ lọc hiện tại.
            </div>
          ) : (
            combinedList.map((item, idx) => {
              const isDone = item.status === 'done';
              return (
                <div
                  key={item.id}
                  className={`rounded-xl border ${
                    displayPrefs.compactMobile ? 'p-3 space-y-2' : 'p-3.5 space-y-2.5'
                  } ${
                    isDone
                      ? 'bg-emerald-50/40 border-emerald-200'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div
                        className={`text-base font-semibold leading-snug ${
                          isDone ? 'line-through text-slate-500' : 'text-slate-900'
                        }`}
                      >
                        <span className="font-mono text-xs text-slate-400 mr-1.5 tabular-nums">
                          {idx + 1}.
                        </span>
                        {item.memberName}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {item.group} · {item.category}
                        {item.source === 'manual' ? ' · Thủ công' : ''}
                      </div>
                    </div>
                    {item.absentCount > 0 && (
                      <span className="text-xs font-semibold text-red-700 tabular-nums shrink-0">
                        {item.absentCount === MEETINGS.length ? '0/7 buổi' : `Vắng ${item.absentCount}/7`}
                      </span>
                    )}
                  </div>

                  {item.absentCount > 0 && (
                    <div className="text-xs text-slate-600 leading-relaxed">
                      <span className="text-slate-500">Vắng: </span>
                      {item.absentMeetings.join(', ')}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => openEdit(item)}
                    className={`w-full text-left rounded-lg bg-slate-50 border border-slate-200/80 px-3 py-2 text-xs space-y-1 ${
                      canEdit ? 'active:bg-slate-100' : 'cursor-default'
                    }`}
                  >
                    <div className="text-slate-800">
                      <span className="font-semibold text-slate-500">Phương cách: </span>
                      {item.method || (
                        <span className="italic text-slate-400">
                          {canEdit ? 'Chạm để nhập...' : '—'}
                        </span>
                      )}
                    </div>
                    <div className="text-slate-700">
                      <span className="font-semibold text-slate-500">Phụ trách: </span>
                      {item.assignee || <span className="italic text-slate-400">Chưa phân công</span>}
                    </div>
                  </button>

                  {canEdit && (
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => void handleToggleDone(item)}
                        aria-pressed={isDone}
                        className={`min-h-[40px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                          isDone
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'bg-white border-slate-300 text-slate-700 active:bg-slate-50'
                        }`}
                      >
                        <Check className="w-4 h-4 stroke-[2.5]" />
                        <span>{isDone ? 'Đã hoàn thành' : 'Đánh dấu hoàn thành'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openEdit(item)}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                        aria-label={`Sửa ${item.memberName}`}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>

                      {item.source === 'manual' && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(item)}
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-red-200 bg-red-50/50 text-red-700 hover:bg-red-50"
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
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-2.5 sm:p-4">
          <div className="w-[95vw] sm:w-full sm:max-w-md max-h-[85dvh] overflow-y-auto rounded-2xl bg-white shadow-xl border border-slate-200">
            <div className="sticky top-0 z-10 flex items-center justify-between gap-4 bg-white border-b border-slate-100 px-4 sm:px-6 py-3.5 sm:py-4">
              <h2 className="text-base font-semibold text-slate-900">
                {editingItem ? 'Cập nhật chăm sóc' : 'Thêm mục chăm sóc thủ công'}
              </h2>
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Đóng"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveModal} className="p-4 sm:p-6 space-y-4">
              {!editingItem && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Chọn từ danh sách thành viên (tuỳ chọn)
                  </label>
                  <select
                    value={formMemberId}
                    onChange={(e) => handlePickExistingMember(e.target.value)}
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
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
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Họ và tên <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  value={formMemberName}
                  onChange={(e) => setFormMemberName(e.target.value)}
                  disabled={editingItem?.source === 'auto'}
                  maxLength={100}
                  placeholder="vd: Nguyễn Văn Bình"
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm text-slate-900 disabled:bg-slate-100 focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              {!editingItem && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Tổ</label>
                  <select
                    value={formGroup}
                    onChange={(e) => setFormGroup(e.target.value)}
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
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
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Phương cách chăm sóc
                </label>
                <input
                  type="text"
                  value={formMethod}
                  onChange={(e) => setFormMethod(e.target.value)}
                  maxLength={300}
                  placeholder="vd: Gọi điện hỏi thăm, hẹn thăm nhà, gửi bài NCSS..."
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Người phụ trách
                </label>
                <input
                  type="text"
                  value={formAssignee}
                  onChange={(e) => setFormAssignee(e.target.value)}
                  maxLength={100}
                  placeholder="vd: Anh Minh Khôi"
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Ghi chú thêm
                </label>
                <textarea
                  rows={2}
                  value={formNote}
                  onChange={(e) => setFormNote(e.target.value)}
                  maxLength={300}
                  placeholder="Tình hình học tập, công việc, lịch hẹn..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              {formErr && <p className="text-xs font-medium text-red-700">{formErr}</p>}

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditModalOpen(false)}
                  className="min-h-[42px] px-4 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] px-5 rounded-lg bg-[#1E3A5F] text-sm font-medium text-white hover:bg-[#162C49]"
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
