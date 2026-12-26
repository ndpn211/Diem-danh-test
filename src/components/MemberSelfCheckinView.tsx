import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Lock,
  LogOut,
  RefreshCw,
  Send,
  UserCheck,
  XCircle,
} from 'lucide-react';
import {
  fetchMemberSelfCheckinBundle,
  submitSelfCheckinCloud,
} from '../services/dataService';
import {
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

  const loadData = useCallback(async () => {
    if (!linkedMemberId) {
      setError('Tài khoản của bạn chưa được Admin gắn với hồ sơ thành viên.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const bundle = await fetchMemberSelfCheckinBundle(workspaceId, linkedMemberId);
      setSession(bundle.session);
      setMember(bundle.member);
      setCheckin(bundle.checkin);
      setDraftMask(bundle.checkin?.mask ?? 0);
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
    const displayName = member?.fullName || linkedMemberName || userEmail;
    const displayGroup = member?.group || 'Chưa phân tổ';
    setSubmitting(true);
    try {
      const saved = await submitSelfCheckinCloud(workspaceId, userUid, userEmail, {
        weekKey: session.weekKey,
        memberId: linkedMemberId,
        memberName: displayName,
        group: displayGroup,
        mask: draftMask,
      });
      setCheckin(saved);
      onToast('Đã gửi điểm danh tuần — đang chờ Tổ trưởng/Admin duyệt.', 'success');
    } catch {
      onToast('Không gửi được điểm danh. Có thể phòng tuần đã đóng hoặc mạng bị lỗi.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const weekInfo = session.weekKey ? getWeekInfoFromKey(session.weekKey) : null;
  const checkedCount = MEETINGS.filter((m) => isAttending(draftMask, m.bit)).length;
  const hasUnsavedChanges = checkin ? checkin.mask !== draftMask : draftMask > 0;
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
                    Tuần {weekInfo.label}
                  </h2>
                </div>
                <span className="inline-flex items-center rounded-full bg-m3-primary-container px-2.5 py-1 text-xs font-semibold text-m3-on-primary-container tabular-nums">
                  {checkedCount}/7 buổi
                </span>
              </div>

              {checkin && (
                <div
                  className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium ${
                    checkin.status === 'approved'
                      ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                      : checkin.status === 'rejected'
                      ? 'bg-m3-error-container text-m3-on-error-container'
                      : 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
                  }`}
                >
                  {checkin.status === 'approved' ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Tổ trưởng/Admin đã duyệt bản gửi trước đó. Bạn có thể gửi lại nếu cần cập nhật.</span>
                    </>
                  ) : checkin.status === 'rejected' ? (
                    <>
                      <XCircle className="w-4 h-4 shrink-0" />
                      <span>Bản gửi trước chưa được duyệt. Vui lòng kiểm tra lại và gửi lại.</span>
                    </>
                  ) : (
                    <>
                      <Clock className="w-4 h-4 shrink-0" />
                      <span>Đã gửi — đang chờ Tổ trưởng/Admin kiểm tra và duyệt.</span>
                    </>
                  )}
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
                    ? 'Đang gửi...'
                    : checkin
                    ? hasUnsavedChanges
                      ? 'Cập nhật điểm danh đã gửi'
                      : 'Gửi lại điểm danh'
                    : 'Gửi điểm danh tuần'}
                </span>
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
