import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Calendar,
  ChevronDown,
  ChevronUp,
  Lock,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import {
  deleteActivityCloud,
  saveActivityCloud,
  subscribeActivities,
  subscribeActivityRegistrationsForWorkspace,
} from '../services/dataService';
import { ActivityEvent, ActivityRegistration, WorkspaceId } from '../types';

interface ActivitiesManagerBarProps {
  workspaceId: WorkspaceId;
  adminUid?: string;
  isAdmin: boolean;
  isLeader: boolean;
  groups: string[];
  canEditGroup: (group: string) => boolean;
  onToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

function seenStorageKey(workspaceId: string): string {
  return `activity_reg_seen_ms_${workspaceId}`;
}

function readSeenMs(workspaceId: string): number {
  try {
    const raw = window.localStorage.getItem(seenStorageKey(workspaceId));
    const n = raw ? Number(raw) : 0;
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function writeSeenMs(workspaceId: string, ms: number): void {
  try {
    window.localStorage.setItem(seenStorageKey(workspaceId), String(ms));
  } catch {
    // ignore storage errors
  }
}

function formatTime(ms?: number): string {
  if (!ms) return '';
  return new Date(ms).toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
  });
}

function makeActivityId(): string {
  return `act_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export const ActivitiesManagerBar: React.FC<ActivitiesManagerBarProps> = ({
  workspaceId,
  adminUid,
  isAdmin,
  isLeader,
  groups,
  canEditGroup,
  onToast,
}) => {
  const [activities, setActivities] = useState<ActivityEvent[]>([]);
  const [registrations, setRegistrations] = useState<ActivityRegistration[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [panelTab, setPanelTab] = useState<'events' | 'notifs'>('events');
  const [selectedActivityId, setSelectedActivityId] = useState<string | null>(null);
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [seenMs, setSeenMs] = useState<number>(() => readSeenMs(workspaceId));

  // Form modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [titleInput, setTitleInput] = useState('');
  const [dateTimeInput, setDateTimeInput] = useState('');
  const [locationInput, setLocationInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [maxInput, setMaxInput] = useState('');
  const [isOpenInput, setIsOpenInput] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const shouldListen = (isAdmin || isLeader) && Boolean(workspaceId);

  useEffect(() => {
    setSeenMs(readSeenMs(workspaceId));
    setExpanded(false);
    setSelectedActivityId(null);
    setGroupFilter('ALL');
  }, [workspaceId]);

  useEffect(() => {
    if (!shouldListen) {
      setActivities([]);
      setRegistrations([]);
      return;
    }
    const u1 = subscribeActivities(workspaceId, setActivities);
    const u2 = subscribeActivityRegistrationsForWorkspace(workspaceId, setRegistrations);
    return () => {
      u1();
      u2();
    };
  }, [shouldListen, workspaceId]);

  const visibleRegistrations = useMemo(
    () => registrations.filter((r) => isAdmin || canEditGroup(r.group || 'Chưa phân tổ')),
    [registrations, isAdmin, canEditGroup]
  );

  const unreadCount = useMemo(
    () => visibleRegistrations.filter((r) => (r.updatedAtMs ?? 0) > seenMs).length,
    [visibleRegistrations, seenMs]
  );

  const openCount = useMemo(
    () => activities.filter((a) => a.isOpen).length,
    [activities]
  );

  const regsByActivity = useMemo(() => {
    const map = new Map<string, ActivityRegistration[]>();
    visibleRegistrations.forEach((r) => {
      const arr = map.get(r.activityId) ?? [];
      arr.push(r);
      map.set(r.activityId, arr);
    });
    return map;
  }, [visibleRegistrations]);

  const markAllSeen = () => {
    const latestMs = visibleRegistrations.reduce(
      (max, r) => Math.max(max, r.updatedAtMs ?? 0),
      Date.now()
    );
    setSeenMs(latestMs);
    writeSeenMs(workspaceId, latestMs);
  };

  const handleOpenNotifs = () => {
    setPanelTab('notifs');
    setExpanded(true);
    if (unreadCount > 0) markAllSeen();
  };

  const openCreateModal = () => {
    setEditingId(null);
    setTitleInput('');
    setDateTimeInput('');
    setLocationInput('');
    setDescInput('');
    setNotesInput('');
    setMaxInput('');
    setIsOpenInput(true);
    setModalOpen(true);
  };

  const openEditModal = (act: ActivityEvent) => {
    setEditingId(act.id);
    setTitleInput(act.title);
    setDateTimeInput(act.eventDateTime || '');
    setLocationInput(act.location || '');
    setDescInput(act.description || '');
    setNotesInput(act.notes || '');
    setMaxInput(act.maxParticipants ? String(act.maxParticipants) : '');
    setIsOpenInput(act.isOpen);
    setModalOpen(true);
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !adminUid) return;
    const cleanTitle = titleInput.trim();
    if (!cleanTitle) {
      onToast?.('Vui lòng nhập tên hoạt động.', 'error');
      return;
    }
    const maxNum = maxInput.trim() ? Number(maxInput) : 0;
    setSaving(true);
    try {
      const isNew = !editingId;
      await saveActivityCloud(
        workspaceId,
        adminUid,
        {
          id: editingId || makeActivityId(),
          title: cleanTitle,
          eventDateTime: dateTimeInput.trim(),
          location: locationInput.trim(),
          description: descInput,
          notes: notesInput,
          maxParticipants: Number.isFinite(maxNum) && maxNum > 0 ? Math.trunc(maxNum) : undefined,
          isOpen: isOpenInput,
        },
        isNew
      );
      setModalOpen(false);
      setExpanded(true);
      setPanelTab('events');
      onToast?.(isNew ? 'Đã tạo hoạt động đăng ký.' : 'Đã cập nhật hoạt động.', 'success');
    } catch {
      onToast?.('Không lưu được hoạt động. Vui lòng thử lại.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleOpen = async (act: ActivityEvent) => {
    if (!isAdmin || !adminUid) return;
    setBusyId(act.id);
    try {
      await saveActivityCloud(
        workspaceId,
        adminUid,
        {
          id: act.id,
          title: act.title,
          eventDateTime: act.eventDateTime,
          location: act.location,
          description: act.description,
          notes: act.notes,
          maxParticipants: act.maxParticipants,
          isOpen: !act.isOpen,
        },
        false
      );
      onToast?.(
        !act.isOpen
          ? `Đã mở đăng ký: ${act.title}`
          : `Đã đóng đăng ký: ${act.title}`,
        'success'
      );
    } catch {
      onToast?.('Không đổi được trạng thái hoạt động.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (act: ActivityEvent) => {
    if (!isAdmin) return;
    if (!window.confirm(`Xóa hoạt động "${act.title}"?`)) return;
    setBusyId(act.id);
    try {
      await deleteActivityCloud(workspaceId, act.id);
      if (selectedActivityId === act.id) setSelectedActivityId(null);
      onToast?.(`Đã xóa hoạt động "${act.title}".`, 'info');
    } catch {
      onToast?.('Không xóa được hoạt động.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  if (!isAdmin && !isLeader) return null;
  if (!isAdmin && activities.length === 0 && visibleRegistrations.length === 0) return null;

  return (
    <div className="rounded-xl bg-m3-surface border border-m3-outline-variant/45 overflow-hidden">
      <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-m3-on-surface hover:text-m3-primary transition-colors min-w-0"
        >
          <Calendar className="w-3.5 h-3.5 text-m3-primary shrink-0" />
          <span className="truncate">Hoạt động đăng ký</span>
          <span
            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
              openCount > 0
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'
                : 'bg-m3-surface-high text-m3-on-surface-variant'
            }`}
          >
            {openCount > 0 ? `${openCount} đang mở` : `${activities.length} mục`}
          </span>
          {expanded ? <ChevronUp className="w-3.5 h-3.5 shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 shrink-0" />}
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {visibleRegistrations.length > 0 && (
            <button
              type="button"
              onClick={handleOpenNotifs}
              className={`h-8 px-2.5 inline-flex items-center gap-1.5 rounded-full text-[11px] font-semibold transition-colors ${
                unreadCount > 0
                  ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200 hover:opacity-90'
                  : 'bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest'
              }`}
              title="Xem thông báo đăng ký hoạt động mới nhất"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>Thông báo ĐK ({visibleRegistrations.length})</span>
              {unreadCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={openCreateModal}
              className="h-8 px-3 inline-flex items-center gap-1 rounded-full bg-m3-primary text-m3-on-primary text-xs font-semibold hover:bg-m3-primary-hover transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tạo hoạt động</span>
            </button>
          )}
        </div>
      </div>

      {expanded && (
        <div className="border-t border-m3-outline-variant/40 bg-m3-surface-low/60 p-3 space-y-2.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPanelTab('events')}
              className={`h-7 px-3 rounded-full text-[11px] font-semibold transition-colors ${
                panelTab === 'events'
                  ? 'bg-m3-primary-container text-m3-on-primary-container'
                  : 'bg-m3-surface text-m3-on-surface-variant hover:bg-m3-surface-high'
              }`}
            >
              Danh sách hoạt động ({activities.length})
            </button>
            <button
              type="button"
              onClick={handleOpenNotifs}
              className={`h-7 px-3 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                panelTab === 'notifs'
                  ? 'bg-m3-primary-container text-m3-on-primary-container'
                  : 'bg-m3-surface text-m3-on-surface-variant hover:bg-m3-surface-high'
              }`}
            >
              <span>Thông báo mới ({visibleRegistrations.length})</span>
            </button>
          </div>

          {panelTab === 'notifs' ? (
            visibleRegistrations.length === 0 ? (
              <p className="text-xs text-m3-on-surface-variant py-2">
                Chưa có lượt đăng ký hoạt động nào.
              </p>
            ) : (
              <div className="divide-y divide-m3-outline-variant/35 rounded-xl bg-m3-surface border border-m3-outline-variant/40 max-h-[280px] overflow-y-auto">
                {visibleRegistrations.map((r) => (
                  <div
                    key={r.id}
                    className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-m3-on-surface">{r.memberName}</span>
                        <span className="text-[11px] text-m3-on-surface-variant">{r.group}</span>
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                            r.status === 'going'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'
                              : 'bg-m3-surface-high text-m3-on-surface-variant'
                          }`}
                        >
                          {r.status === 'going' ? 'Tham gia' : 'Không tham gia'}
                        </span>
                        {r.action === 'update' && (
                          <span className="rounded-full bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-200 px-1.5 py-0.5 text-[10px] font-semibold">
                            Cập nhật
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] text-m3-on-surface-variant">
                        Hoạt động: <strong className="font-medium text-m3-on-surface">{r.activityTitle}</strong>
                        {r.note ? ` · Ghi chú: ${r.note}` : ''}
                      </div>
                    </div>
                    {r.updatedAtMs && (
                      <span className="text-[10px] text-m3-on-surface-variant tabular-nums shrink-0">
                        {formatTime(r.updatedAtMs)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )
          ) : activities.length === 0 ? (
            <p className="text-xs text-m3-on-surface-variant py-2">
              Chưa có hoạt động nào. Bấm <strong>Tạo hoạt động</strong> để mở đăng ký cho thành viên.
            </p>
          ) : (
            <div className="space-y-2">
              {activities.map((act) => {
                const actRegs = regsByActivity.get(act.id) ?? [];
                const goingCount = actRegs.filter((r) => r.status === 'going').length;
                const notGoingCount = actRegs.filter((r) => r.status === 'not_going').length;
                const isSelected = selectedActivityId === act.id;
                const filteredRegs =
                  groupFilter === 'ALL'
                    ? actRegs
                    : actRegs.filter((r) => (r.group || 'Chưa phân tổ') === groupFilter);

                return (
                  <div
                    key={act.id}
                    className="rounded-xl bg-m3-surface border border-m3-outline-variant/45 p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-bold text-m3-on-surface">{act.title}</span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              act.isOpen
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'
                                : 'bg-m3-surface-high text-m3-on-surface-variant'
                            }`}
                          >
                            {act.isOpen ? 'Đang mở ĐK' : 'Đã đóng'}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-m3-on-surface-variant">
                          {act.eventDateTime && (
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="w-3 h-3" />
                              {act.eventDateTime}
                            </span>
                          )}
                          {act.location && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="w-3 h-3" />
                              {act.location}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 font-medium text-m3-on-surface">
                            <Users className="w-3 h-3 text-emerald-700 dark:text-emerald-300" />
                            Tham gia: {goingCount}
                            {act.maxParticipants ? `/${act.maxParticipants}` : ''}
                            {notGoingCount > 0 ? ` · Không đi: ${notGoingCount}` : ''}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedActivityId((prev) => (prev === act.id ? null : act.id))
                          }
                          className="h-7 px-2.5 rounded-full bg-m3-surface-high text-[11px] font-medium text-m3-on-surface hover:bg-m3-surface-highest"
                        >
                          {isSelected ? 'Ẩn DS' : `Xem DS (${actRegs.length})`}
                        </button>
                        {isAdmin && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === act.id}
                              onClick={() => void handleToggleOpen(act)}
                              className={`h-7 px-2.5 inline-flex items-center gap-1 rounded-full text-[11px] font-semibold disabled:opacity-50 ${
                                act.isOpen
                                  ? 'bg-m3-error-container text-m3-on-error-container'
                                  : 'bg-m3-primary text-m3-on-primary'
                              }`}
                            >
                              {act.isOpen ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                              <span>{act.isOpen ? 'Đóng' : 'Mở'}</span>
                            </button>
                            <button
                              type="button"
                              disabled={busyId === act.id}
                              onClick={() => openEditModal(act)}
                              className="h-7 w-7 inline-flex items-center justify-center rounded-full bg-m3-surface-high text-m3-on-surface-variant hover:text-m3-primary"
                              title="Sửa hoạt động"
                              aria-label={`Sửa ${act.title}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={busyId === act.id}
                              onClick={() => void handleDelete(act)}
                              className="h-7 w-7 inline-flex items-center justify-center rounded-full bg-m3-surface-high text-m3-on-surface-variant hover:bg-m3-error-container hover:text-m3-on-error-container"
                              title="Xóa hoạt động"
                              aria-label={`Xóa ${act.title}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {isSelected && (
                      <div className="pt-2 border-t border-m3-outline-variant/35 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-m3-on-surface-variant">
                            Danh sách đăng ký ({filteredRegs.length})
                          </span>
                          <select
                            value={groupFilter}
                            onChange={(e) => setGroupFilter(e.target.value)}
                            className="h-7 rounded-full bg-m3-surface-high px-2.5 text-[11px] font-medium text-m3-on-surface focus:outline-none"
                          >
                            <option value="ALL">Tất cả tổ</option>
                            {groups.map((g) => (
                              <option key={g} value={g}>
                                {g}
                              </option>
                            ))}
                          </select>
                        </div>

                        {filteredRegs.length === 0 ? (
                          <p className="text-[11px] text-m3-on-surface-variant">
                            Chưa có ai đăng ký trong phạm vi lọc này.
                          </p>
                        ) : (
                          <div className="divide-y divide-m3-outline-variant/30 rounded-xl bg-m3-surface-low/60 border border-m3-outline-variant/35 max-h-[240px] overflow-y-auto">
                            {filteredRegs.map((r) => (
                              <div
                                key={r.id}
                                className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-semibold text-m3-on-surface">
                                      {r.memberName}
                                    </span>
                                    <span className="text-[11px] text-m3-on-surface-variant">
                                      {r.group}
                                    </span>
                                    <span
                                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                        r.status === 'going'
                                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'
                                          : 'bg-m3-surface-high text-m3-on-surface-variant'
                                      }`}
                                    >
                                      {r.status === 'going' ? 'Tham gia' : 'Không tham gia'}
                                    </span>
                                    {r.action === 'update' && (
                                      <span className="rounded-full bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-200 px-1.5 py-0.5 text-[10px] font-semibold">
                                        Cập nhật
                                      </span>
                                    )}
                                  </div>
                                  {r.note && (
                                    <div className="text-[11px] text-m3-on-surface-variant">
                                      Ghi chú: {r.note}
                                    </div>
                                  )}
                                </div>
                                {r.updatedAtMs && (
                                  <span className="text-[10px] text-m3-on-surface-variant tabular-nums shrink-0">
                                    {formatTime(r.updatedAtMs)}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Activity Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-3 sm:p-4">
          <div className="w-[95vw] sm:w-full sm:max-w-lg max-h-[88dvh] overflow-y-auto rounded-3xl bg-m3-surface-low text-m3-on-surface shadow-xl">
            <div className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-m3-surface-low border-b border-m3-outline-variant/50 px-5 py-3.5">
              <h3 className="text-base font-bold text-m3-on-surface">
                {editingId ? 'Sửa hoạt động đăng ký' : 'Tạo hoạt động mới'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="h-8 w-8 inline-flex items-center justify-center rounded-full hover:bg-m3-surface-high text-m3-on-surface-variant"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveModal(e)} className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-m3-on-surface-variant mb-1">
                  Tên hoạt động <span className="text-m3-error">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder="vd: Buổi nhóm thanh niên / Dã ngoại đầu năm"
                  className="w-full min-h-[42px] rounded-2xl bg-m3-surface-high px-3.5 text-sm text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-m3-on-surface-variant mb-1">
                    Thời gian diễn ra (tuỳ chọn)
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={dateTimeInput}
                    onChange={(e) => setDateTimeInput(e.target.value)}
                    placeholder="vd: CN 03/01/2027, 19:00"
                    className="w-full min-h-[40px] rounded-2xl bg-m3-surface-high px-3.5 text-sm text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-m3-on-surface-variant mb-1">
                    Giới hạn số người (tuỳ chọn)
                  </label>
                  <input
                    type="number"
                    min={0}
                    inputMode="numeric"
                    value={maxInput}
                    onChange={(e) => setMaxInput(e.target.value)}
                    placeholder="Để trống = không giới hạn"
                    className="w-full min-h-[40px] rounded-2xl bg-m3-surface-high px-3.5 text-sm text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-m3-on-surface-variant mb-1">
                  Địa điểm (tuỳ chọn)
                </label>
                <input
                  type="text"
                  maxLength={160}
                  value={locationInput}
                  onChange={(e) => setLocationInput(e.target.value)}
                  placeholder="vd: Nhà hội họp / Công viên..."
                  className="w-full min-h-[40px] rounded-2xl bg-m3-surface-high px-3.5 text-sm text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-m3-on-surface-variant mb-1">
                  Nội dung / Mô tả chi tiết (giữ nguyên xuống dòng)
                </label>
                <textarea
                  rows={4}
                  maxLength={2000}
                  value={descInput}
                  onChange={(e) => setDescInput(e.target.value)}
                  placeholder={'Chương trình, thời gian tập trung, nội dung...\n(Bấm Enter để xuống dòng)'}
                  className="w-full rounded-2xl bg-m3-surface-high px-3.5 py-2.5 text-sm text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40 resize-y"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-m3-on-surface-variant mb-1 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>Lưu ý cho người tham dự (tuỳ chọn)</span>
                </label>
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder={'Vật dụng cần mang theo, trang phục, gửi xe...'}
                  className="w-full rounded-2xl bg-m3-surface-high px-3.5 py-2.5 text-sm text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40 resize-y"
                />
              </div>

              <label className="w-full flex items-center justify-between gap-3 rounded-2xl bg-m3-surface px-4 py-2.5 border border-m3-outline-variant/45 cursor-pointer select-none">
                <span className="text-sm font-medium text-m3-on-surface">
                  Mở đăng ký ngay cho thành viên
                </span>
                <input
                  type="checkbox"
                  checked={isOpenInput}
                  onChange={(e) => setIsOpenInput(e.target.checked)}
                  className="h-4 w-4 accent-[#4F6D5A]"
                />
              </label>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="h-10 px-4 rounded-full bg-m3-surface-high text-xs font-medium text-m3-on-surface hover:bg-m3-surface-highest"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-10 px-5 rounded-full bg-m3-primary text-m3-on-primary text-sm font-semibold hover:bg-m3-primary-hover disabled:opacity-50"
                >
                  {saving ? 'Đang lưu...' : editingId ? 'Lưu thay đổi' : 'Tạo hoạt động'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
