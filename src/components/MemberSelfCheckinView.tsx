import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Lock,
  LogOut,
  MapPin,
  RefreshCw,
  Send,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  deleteActivityRegistrationCloud,
  fetchMemberActivityRegistrations,
  fetchMemberSelfCheckinBundle,
  fetchOpenActivities,
  submitActivityRegistrationCloud,
  submitSelfCheckinCloud,
} from '../services/dataService';
import {
  ActivityEvent,
  ActivityRegistration,
  ActivityRegistrationStatus,
  isAttending,
  MEETINGS,
  Member,
  SelfCheckinDoc,
  SelfCheckinSession,
  toggleMeetingBit,
  WorkspaceId,
} from '../types';
import { getWeekInfoFromKey } from '../utils/dates';

interface MemberSelfCheckinViewProps {
  workspaceId: WorkspaceId;
  workspaceName: string;
  userUid: string;
  userEmail: string;
  linkedMemberId: string;
  linkedMemberName: string;
  onSignOut: () => Promise<void>;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const MemberSelfCheckinView: React.FC<MemberSelfCheckinViewProps> = ({
  workspaceId,
  workspaceName,
  userUid,
  userEmail,
  linkedMemberId,
  linkedMemberName,
  onSignOut,
  onToast,
}) => {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<SelfCheckinSession>({ isOpen: false, weekKey: '' });
  const [member, setMember] = useState<Member | null>(null);
  const [checkin, setCheckin] = useState<SelfCheckinDoc | null>(null);
  const [draftMask, setDraftMask] = useState(0);

  // Open activities & member's own registrations (zero realtime listeners)
  const [openActivities, setOpenActivities] = useState<ActivityEvent[]>([]);
  const [myRegs, setMyRegs] = useState<Record<string, ActivityRegistration>>({});
  const [draftStatusByAct, setDraftStatusByAct] = useState<Record<string, ActivityRegistrationStatus>>({});
  const [draftNoteByAct, setDraftNoteByAct] = useState<Record<string, string>>({});
  const [busyActId, setBusyActId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!linkedMemberId) {
      setError('Tài khoản của bạn chưa được Admin gắn với hồ sơ thành viên.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [bundle, activities] = await Promise.all([
        fetchMemberSelfCheckinBundle(workspaceId, linkedMemberId),
        fetchOpenActivities(workspaceId).catch(() => [] as ActivityEvent[]),
      ]);
      setSession(bundle.session);
      setMember(bundle.member);
      setCheckin(bundle.checkin);
      setDraftMask(bundle.checkin?.mask ?? 0);
      setOpenActivities(activities);

      const regs = await fetchMemberActivityRegistrations(
        workspaceId,
        linkedMemberId,
        activities.map((a) => a.id)
      );
      setMyRegs(regs);
      const nextStatuses: Record<string, ActivityRegistrationStatus> = {};
      const nextNotes: Record<string, string> = {};
      activities.forEach((a) => {
        nextStatuses[a.id] = regs[a.id]?.status ?? 'going';
        nextNotes[a.id] = regs[a.id]?.note ?? '';
      });
      setDraftStatusByAct(nextStatuses);
      setDraftNoteByAct(nextNotes);
    } catch {
      setError('Không tải được trạng thái phòng tự điểm danh. Vui lòng thử lại.');
    } finally {
      setLoading(false);
    }
  }, [workspaceId, linkedMemberId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleToggleBit = (bit: number) => {
    if (!session.isOpen) return;
    setDraftMask((prev) => toggleMeetingBit(prev, bit));
  };

  const handleSubmit = async () => {
    if (!session.isOpen || !session.weekKey || !linkedMemberId) return;
    const wkInfo = getWeekInfoFromKey(session.weekKey);
    const displayName = member?.fullName || linkedMemberName || userEmail;
    const displayGroup = member?.group || 'Chưa phân tổ';
    const isUpdate = Boolean(checkin);
    setSubmitting(true);
    try {
      const saved = await submitSelfCheckinCloud(workspaceId, userUid, userEmail, {
        weekKey: session.weekKey,
        year: wkInfo.year,
        month: wkInfo.month,
        memberId: linkedMemberId,
        memberName: displayName,
        group: displayGroup,
        mask: draftMask,
        action: isUpdate ? 'update' : 'create',
      });
      setCheckin(saved);
      onToast(
        isUpdate
          ? 'Đã cập nhật điểm danh tuần của bạn.'
          : 'Đã lưu trực tiếp điểm danh tuần của bạn.',
        'success'
      );
    } catch {
      onToast('Không lưu được điểm danh. Có thể phòng tuần đã đóng hoặc mạng bị lỗi.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitActivity = async (act: ActivityEvent) => {
    if (!act.isOpen || !linkedMemberId) return;
    const existing = myRegs[act.id];
    const isUpdate = Boolean(existing);
    const status = draftStatusByAct[act.id] ?? 'going';
    const note = (draftNoteByAct[act.id] ?? '').trim();
    const displayName = member?.fullName || linkedMemberName || userEmail;
    const displayGroup = member?.group || 'Chưa phân tổ';

    setBusyActId(act.id);
    try {
      const saved = await submitActivityRegistrationCloud(workspaceId, userUid, userEmail, {
        activityId: act.id,
        activityTitle: act.title,
        memberId: linkedMemberId,
        memberName: displayName,
        group: displayGroup,
        status,
        action: isUpdate ? 'update' : 'create',
        note,
      });
      setMyRegs((prev) => ({ ...prev, [act.id]: saved }));
      onToast(
        isUpdate
          ? `Đã cập nhật đăng ký: ${act.title}`
          : `Đã đăng ký hoạt động: ${act.title}`,
        'success'
      );
    } catch {
      onToast('Không lưu được đăng ký. Có thể hoạt động đã đóng.', 'error');
    } finally {
      setBusyActId(null);
    }
  };

  const handleCancelActivity = async (act: ActivityEvent) => {
    const existing = myRegs[act.id];
    if (!existing) return;
    setBusyActId(act.id);
    try {
      await deleteActivityRegistrationCloud(workspaceId, existing.id);
      setMyRegs((prev) => {
        const next = { ...prev };
        delete next[act.id];
        return next;
      });
      setDraftStatusByAct((prev) => ({ ...prev, [act.id]: 'going' }));
      setDraftNoteByAct((prev) => ({ ...prev, [act.id]: '' }));
      onToast(`Đã hủy đăng ký: ${act.title}`, 'info');
    } catch {
      onToast('Không hủy được đăng ký. Có thể hoạt động đã đóng.', 'error');
    } finally {
      setBusyActId(null);
    }
  };

  const weekInfo = session.weekKey ? getWeekInfoFromKey(session.weekKey) : null;
  const checkedCount = MEETINGS.filter((m) => isAttending(draftMask, m.bit)).length;
  const displayName = member?.fullName || linkedMemberName || 'Thành viên';

  return (
    <div className="min-h-dvh bg-m3-background text-m3-on-surface flex flex-col">
      <header className="sticky top-0 z-20 bg-m3-surface-low/95 backdrop-blur-sm border-b border-m3-outline-variant/45 px-4 py-3">
        <div className="max-w-lg mx-auto flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-sm font-bold text-m3-on-surface truncate">
              Tự điểm danh · {workspaceName}
            </h1>
            <p className="text-[11px] text-m3-on-surface-variant truncate">{userEmail}</p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="h-9 w-9 inline-flex items-center justify-center rounded-full bg-m3-surface-high text-m3-on-surface-variant hover:text-m3-primary transition-colors disabled:opacity-50"
              aria-label="Làm mới"
              title="Kiểm tra trạng thái mới nhất"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="h-9 px-3 inline-flex items-center gap-1.5 rounded-full bg-m3-surface-high text-xs font-medium text-m3-on-surface hover:bg-m3-surface-highest transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Đăng xuất</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 px-4 py-5">
        <div className="max-w-lg mx-auto space-y-4">
          {/* Member identity card */}
          <div className="rounded-2xl bg-m3-surface border border-m3-outline-variant/45 p-4 flex items-center gap-3">
            <div className="h-11 w-11 rounded-full bg-m3-primary-container text-m3-on-primary-container flex items-center justify-center shrink-0">
              <UserCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-base font-bold text-m3-on-surface truncate">{displayName}</div>
              <div className="text-xs text-m3-on-surface-variant truncate">
                {member ? `${member.group} · ${member.category}` : 'Hồ sơ cá nhân đã liên kết'}
              </div>
            </div>
          </div>

          {loading ? (
            <div className="rounded-2xl bg-m3-surface border border-m3-outline-variant/45 p-8 text-center text-sm text-m3-on-surface-variant">
              Đang kiểm tra trạng thái phòng tuần...
            </div>
          ) : error ? (
            <div className="rounded-2xl bg-m3-error-container text-m3-on-error-container p-4 text-sm space-y-2">
              <p className="font-semibold">{error}</p>
              <button
                type="button"
                onClick={() => void loadData()}
                className="px-3.5 py-1.5 rounded-full bg-m3-surface text-m3-on-surface text-xs font-medium"
              >
                Thử lại
              </button>
            </div>
          ) : !session.isOpen || !weekInfo ? (
            <div className="rounded-2xl bg-m3-surface border border-m3-outline-variant/45 p-6 text-center space-y-3">
              <div className="mx-auto h-12 w-12 rounded-full bg-m3-surface-high text-m3-on-surface-variant flex items-center justify-center">
                <Lock className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-base font-bold text-m3-on-surface">
                  Phòng tự điểm danh đang đóng
                </h2>
                <p className="mt-1 text-xs text-m3-on-surface-variant leading-relaxed">
                  Admin chưa mở tuần điểm danh nào, hoặc tuần gần nhất đã được khóa lại.
                  Khi phòng mở, bạn hãy bấm nút <strong>Kiểm tra lại</strong> bên dưới.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadData()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-m3-primary text-m3-on-primary text-sm font-medium hover:bg-m3-primary-hover transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Kiểm tra lại</span>
              </button>
            </div>
          ) : (
            <div className="rounded-2xl bg-m3-surface border border-m3-outline-variant/45 p-4 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-m3-primary">
                    Đang mở tự điểm danh
                  </div>
                  <h2 className="text-base font-bold text-m3-on-surface">
                    {weekInfo.label}
                  </h2>
                </div>
                <span className="inline-flex items-center rounded-full bg-m3-primary-container px-2.5 py-1 text-xs font-semibold text-m3-on-primary-container tabular-nums">
                  {checkedCount}/7 buổi
                </span>
              </div>

              {checkin && (
                <div className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    Đã ghi nhận điểm danh tuần vào bảng chính
                    {checkin.updatedAtMs
                      ? ` lúc ${new Date(checkin.updatedAtMs).toLocaleString('vi-VN', {
                          hour: '2-digit',
                          minute: '2-digit',
                          day: '2-digit',
                          month: '2-digit',
                        })}`
                      : ''}
                    . Bạn có thể cập nhật lại trong khi phòng tuần đang mở.
                  </span>
                </div>
              )}

              <div className="space-y-2">
                {MEETINGS.map((m) => {
                  const checked = isAttending(draftMask, m.bit);
                  return (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => handleToggleBit(m.bit)}
                      className={`w-full min-h-[50px] px-4 py-2.5 rounded-2xl border flex items-center justify-between gap-3 text-left transition-colors active:scale-[0.99] ${
                        checked
                          ? 'bg-m3-primary-container border-m3-primary/50 text-m3-on-primary-container'
                          : 'bg-m3-surface-low border-m3-outline-variant/50 text-m3-on-surface hover:bg-m3-surface-high'
                      }`}
                    >
                      <span className="text-sm font-semibold">{m.label}</span>
                      <span
                        className={`h-6 w-6 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                          checked
                            ? 'bg-m3-primary text-m3-on-primary'
                            : 'border-2 border-m3-outline-variant bg-transparent'
                        }`}
                      >
                        {checked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmit()}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-full bg-m3-primary text-m3-on-primary text-sm font-semibold hover:bg-m3-primary-hover disabled:opacity-50 transition-colors"
              >
                <Send className="w-4 h-4" />
                <span>
                  {submitting
                    ? checkin
                      ? 'Đang cập nhật...'
                      : 'Đang gửi...'
                    : checkin
                    ? 'Cập nhật điểm danh'
                    : 'Gửi điểm danh tuần'}
                </span>
              </button>
            </div>
          )}

          {/* Open Activities / Events Registration */}
          {!loading && !error && openActivities.length > 0 && (
            <section className="space-y-3 pt-2">
              <div className="flex items-center justify-between gap-2 px-1">
                <h2 className="text-sm font-bold text-m3-on-surface flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-m3-primary" />
                  <span>Đăng ký hoạt động ({openActivities.length})</span>
                </h2>
              </div>

              {openActivities.map((act) => {
                const reg = myRegs[act.id];
                const draftStatus = draftStatusByAct[act.id] ?? 'going';
                const draftNote = draftNoteByAct[act.id] ?? '';
                const isBusy = busyActId === act.id;

                return (
                  <div
                    key={act.id}
                    className="rounded-2xl bg-m3-surface border border-m3-outline-variant/45 p-4 space-y-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <h3 className="text-base font-bold text-m3-on-surface">{act.title}</h3>
                        <span className="inline-flex items-center rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold shrink-0">
                          Đang mở ĐK
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-m3-on-surface-variant">
                        {act.eventDateTime && (
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="w-3.5 h-3.5 text-m3-primary shrink-0" />
                            <span>{act.eventDateTime}</span>
                          </span>
                        )}
                        {act.location && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-m3-primary shrink-0" />
                            <span>{act.location}</span>
                          </span>
                        )}
                        {act.maxParticipants && (
                          <span className="inline-flex items-center gap-1">
                            <Users className="w-3.5 h-3.5 text-m3-primary shrink-0" />
                            <span>Giới hạn: {act.maxParticipants} người</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {act.description && (
                      <div className="rounded-xl bg-m3-surface-low/80 border border-m3-outline-variant/35 px-3 py-2.5 text-xs text-m3-on-surface whitespace-pre-line leading-relaxed">
                        {act.description}
                      </div>
                    )}

                    {act.notes && (
                      <div className="rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200/70 dark:border-amber-800/50 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 whitespace-pre-line leading-relaxed flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{act.notes}</span>
                      </div>
                    )}

                    {reg && (
                      <div className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>
                          Đã đăng ký:{' '}
                          <strong>{reg.status === 'going' ? 'Tham gia' : 'Không tham gia'}</strong>
                          {reg.updatedAtMs
                            ? ` lúc ${new Date(reg.updatedAtMs).toLocaleString('vi-VN', {
                                hour: '2-digit',
                                minute: '2-digit',
                                day: '2-digit',
                                month: '2-digit',
                              })}`
                            : ''}
                        </span>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setDraftStatusByAct((prev) => ({ ...prev, [act.id]: 'going' }))
                        }
                        className={`min-h-[42px] px-3 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                          draftStatus === 'going'
                            ? 'bg-emerald-100 border-emerald-500 text-emerald-900 dark:bg-emerald-950/60 dark:border-emerald-500 dark:text-emerald-100'
                            : 'bg-m3-surface-low border-m3-outline-variant/50 text-m3-on-surface hover:bg-m3-surface-high'
                        }`}
                      >
                        {draftStatus === 'going' && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        <span>Tham gia</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDraftStatusByAct((prev) => ({ ...prev, [act.id]: 'not_going' }))
                        }
                        className={`min-h-[42px] px-3 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                          draftStatus === 'not_going'
                            ? 'bg-m3-surface-highest border-m3-outline text-m3-on-surface'
                            : 'bg-m3-surface-low border-m3-outline-variant/50 text-m3-on-surface hover:bg-m3-surface-high'
                        }`}
                      >
                        {draftStatus === 'not_going' && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        <span>Không tham gia</span>
                      </button>
                    </div>

                    <input
                      type="text"
                      maxLength={200}
                      value={draftNote}
                      onChange={(e) =>
                        setDraftNoteByAct((prev) => ({ ...prev, [act.id]: e.target.value }))
                      }
                      placeholder="Ghi chú thêm (tuỳ chọn, vd: đi trễ 15p...)"
                      className="w-full min-h-[38px] rounded-xl bg-m3-surface-high px-3 text-xs text-m3-on-surface placeholder:text-m3-on-surface-variant/70 focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                    />

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSubmitActivity(act)}
                        className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full bg-m3-primary text-m3-on-primary text-sm font-semibold hover:bg-m3-primary-hover disabled:opacity-50 transition-colors"
                      >
                        <Send className="w-4 h-4" />
                        <span>
                          {isBusy
                            ? 'Đang lưu...'
                            : reg
                            ? 'Cập nhật đăng ký'
                            : 'Đăng ký'}
                        </span>
                      </button>
                      {reg && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleCancelActivity(act)}
                          className="min-h-[44px] px-3.5 inline-flex items-center justify-center gap-1 rounded-full bg-m3-surface-high text-xs font-medium text-m3-on-surface-variant hover:bg-m3-error-container hover:text-m3-on-error-container disabled:opacity-50 transition-colors"
                          title="Hủy đăng ký"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hủy</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </section>
          )}
        </div>
      </main>
    </div>
  );
};
