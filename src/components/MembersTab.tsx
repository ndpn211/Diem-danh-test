import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Lock, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import {
  createSafeId,
  Member,
  MemberCategory,
  MEMBER_CATEGORIES,
} from '../types';
import { formatDateVN, formatFullDateVN } from '../utils/dates';
import { ConfirmModal } from './ConfirmModal';
import { DisplayPreferences } from '../hooks/useDisplayPrefs';
import { compareMembersByNameAZ, getDefaultGroupFilter } from '../utils/sort';

interface MembersTabProps {
  members: Member[];
  groups: string[];
  onSaveMember: (member: Member, isNew: boolean) => Promise<void>;
  onDeleteMembers: (ids: string[]) => Promise<void>;
  displayPrefs: DisplayPreferences;
  canEdit?: boolean;
  isLeader?: boolean;
  assignedGroups?: string[];
  roleReady?: boolean;
  userKey?: string;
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
  onSaveMember,
  onDeleteMembers,
  displayPrefs,
  canEdit = true,
  isLeader = false,
  assignedGroups = [],
  roleReady = true,
  userKey = 'guest',
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState<string>(() => {
    if (!roleReady) return 'Tổ 1';
    if (isLeader && assignedGroups.length > 0) return assignedGroups[0];
    return getDefaultGroupFilter(groups);
  });
  const hasInitializedFilterRef = useRef<boolean>(
    roleReady && (isLeader ? assignedGroups.length > 0 : groups.length > 0)
  );
  const lastUserKeyRef = useRef<string>(userKey);

  useEffect(() => {
    if (lastUserKeyRef.current !== userKey) {
      lastUserKeyRef.current = userKey;
      hasInitializedFilterRef.current = false;
    }
    if (!roleReady || hasInitializedFilterRef.current) return;
    if (!isLeader && groups.length === 0) return;

    const nextDefault =
      isLeader && assignedGroups.length > 0
        ? assignedGroups[0]
        : getDefaultGroupFilter(groups);
    setGroupFilter(nextDefault);
    hasInitializedFilterRef.current = true;
  }, [roleReady, userKey, isLeader, assignedGroups, groups]);

  const [categoryFilter, setCategoryFilter] = useState<'ALL' | MemberCategory>('ALL');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [modalOpen, setModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [customGroup, setCustomGroup] = useState('');
  const [formError, setFormError] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members
      .filter((m) => {
        if (groupFilter !== 'ALL' && m.group !== groupFilter) return false;
        if (categoryFilter !== 'ALL' && m.category !== categoryFilter) return false;
        if (
          q &&
          !m.fullName.toLowerCase().includes(q) &&
          !m.phone.toLowerCase().includes(q) &&
          !m.note.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort(compareMembersByNameAZ);
  }, [members, searchQuery, groupFilter, categoryFilter]);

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
                {groups.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | MemberCategory)}
                className="w-full sm:w-auto min-h-[40px] rounded-lg border border-slate-200 bg-white px-2.5 sm:px-3 text-xs sm:text-sm font-medium text-slate-700 focus:border-[#1E3A5F] focus:outline-none"
              >
                <option value="ALL">Tất cả phân loại</option>
                {MEMBER_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {canEdit && (
            <div className="flex items-center gap-2 shrink-0 flex-wrap w-full sm:w-auto">
              {selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(true)}
                  className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-700 px-3.5 text-xs sm:text-sm font-medium text-white hover:bg-red-800 transition-colors whitespace-nowrap"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>Xóa ({selectedIds.size})</span>
                </button>
              )}
              <button
                type="button"
                onClick={openAddModal}
                className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1E3A5F] px-4 text-xs sm:text-sm font-medium text-white hover:bg-[#162C49] transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Thêm thành viên</span>
              </button>
            </div>
          )}
        </div>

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

      {/* Member Table (Desktop) */}
      <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="scroll-smooth-x">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-700">
                {canEdit && (
                  <th className="w-12 px-3 py-3 text-center">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAll}
                      aria-label="Chọn tất cả thành viên đang lọc"
                      className="h-4 w-4 rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F]"
                    />
                  </th>
                )}
                <th className="w-12 px-2 py-3 text-left font-semibold">STT</th>
                <th className="px-4 py-3 text-left font-semibold">Họ và tên</th>
                <th className="px-3 py-3 text-left font-semibold">Tổ</th>
                <th className="px-3 py-3 text-left font-semibold">Phân loại</th>
                <th className="px-3 py-3 text-left font-semibold">Ngày báp-têm</th>
                <th className="px-3 py-3 text-left font-semibold">Điện thoại</th>
                <th className="px-3 py-3 text-left font-semibold">Ghi chú</th>
                {canEdit && <th className="w-16 px-3 py-3 text-right font-semibold">Sửa</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredMembers.length === 0 ? (
                <tr>
                  <td colSpan={canEdit ? 9 : 7} className="px-6 py-10 text-center text-sm text-slate-500">
                    Không tìm thấy thành viên phù hợp.
                  </td>
                </tr>
              ) : (
                filteredMembers.map((m, idx) => {
                  const checked = selectedIds.has(m.id);
                  return (
                    <tr
                      key={m.id}
                      className={`hover:bg-slate-50/80 transition-colors ${checked && canEdit ? 'bg-[#E8F0FE]/35' : ''}`}
                    >
                      {canEdit && (
                        <td className="px-3 py-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelectOne(m.id)}
                            aria-label={`Chọn ${m.fullName}`}
                            className="h-4 w-4 rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F]"
                          />
                        </td>
                      )}
                      <td className="px-2 py-2.5 font-mono text-xs tabular-nums text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-900 whitespace-nowrap">
                        {m.fullName}
                      </td>
                      <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">{m.group}</td>
                      <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">{m.category}</td>
                      <td className="px-3 py-2.5 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                        {formatFullDateVN(m.baptismDate)}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                        {m.phone || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-500 max-w-[220px] truncate">
                        {m.note || '—'}
                      </td>
                      {canEdit && (
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => openEditModal(m)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#1E3A5F]"
                            aria-label={`Sửa ${m.fullName}`}
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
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

      {/* Mobile Cards */}
      <div className="md:hidden space-y-2">
        {canEdit && filteredMembers.length > 0 && (
          <label className="flex items-center gap-2.5 px-1 py-1 text-xs font-medium text-slate-600">
            <input
              type="checkbox"
              checked={allVisibleSelected}
              onChange={toggleSelectAll}
              className="h-4 w-4 rounded border-slate-300 text-[#1E3A5F]"
            />
            <span>Chọn tất cả ({filteredMembers.length})</span>
          </label>
        )}

        {filteredMembers.map((m, idx) => {
          const checked = selectedIds.has(m.id);
          return (
            <div
              key={m.id}
              className={`bg-white border rounded-xl ${
                displayPrefs.compactMobile ? 'p-2.5 gap-2' : 'p-3.5 gap-3'
              } flex items-start ${
                checked && canEdit ? 'border-[#1E3A5F] bg-[#E8F0FE]/25' : 'border-slate-200'
              }`}
            >
              {canEdit && (
                <button
                  type="button"
                  onClick={() => toggleSelectOne(m.id)}
                  className="min-h-[44px] min-w-[32px] -ml-1 flex items-center justify-center shrink-0"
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
              <div className="flex-1 min-w-0">
                <div className="text-base font-semibold text-slate-900 leading-snug">
                  <span className="font-mono text-xs text-slate-400 mr-1.5 tabular-nums">
                    {idx + 1}.
                  </span>
                  {m.fullName}
                </div>
                <div className="mt-1 text-xs text-slate-600">
                  {m.group} · {m.category}
                  {m.baptismDate && (
                    <>
                      {' '}
                      · Báp-têm {formatFullDateVN(m.baptismDate)}
                    </>
                  )}
                </div>
                {(m.phone || m.note) && (
                  <div className="mt-1 text-xs text-slate-500">
                    {m.phone}
                    {m.phone && m.note ? ' · ' : ''}
                    {m.note}
                  </div>
                )}
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => openEditModal(m)}
                  className="min-h-[44px] min-w-[44px] -mr-2 -mt-1 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                  aria-label={`Sửa ${m.fullName}`}
                >
                  <Pencil className="w-4 h-4" />
                </button>
              )}
            </div>
          );
        })}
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
    </div>
  );
};
