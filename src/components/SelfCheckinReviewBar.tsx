import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Lock,
  Unlock,
  X,
} from 'lucide-react';
import { subscribeSelfCheckinsForWeek } from '../services/dataService';
import {
  isAttending,
  MEETINGS,
  SelfCheckinDoc,
  SelfCheckinSession,
  WorkspaceId,
} from '../types';
import { getWeekInfoFromKey } from '../utils/dates';

interface SelfCheckinReviewBarProps {
  workspaceId: WorkspaceId;
  weekKey: string;
  weekLabel: string;
  isAdmin: boolean;
  isLeader: boolean;
  canEditGroup: (group: string) => boolean;
  session: SelfCheckinSession;
  onSaveSession?: (session: SelfCheckinSession) => Promise<boolean>;
  onApprove?: (item: SelfCheckinDoc) => Promise<boolean>;
  onApproveAll?: (items: SelfCheckinDoc[]) => Promise<boolean>;
  onReject?: (item: SelfCheckinDoc) => Promise<boolean>;
}

export const SelfCheckinReviewBar: React.FC<SelfCheckinReviewBarProps> = ({
  workspaceId,
  weekKey,
  weekLabel,
  isAdmin,
  isLeader,
  canEditGroup,
  session,
  onSaveSession,
  onApprove,
  onApproveAll,
  onReject,
}) => {
  const [items, setItems] = useState<SelfCheckinDoc[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toggling, setToggling] = useState(false);

  const shouldListen = (isAdmin || isLeader) && Boolean(workspaceId) && Boolean(weekKey);

  useEffect(() => {
    if (!shouldListen) {
      setItems([]);
      return;
    }
    const unsub = subscribeSelfCheckinsForWeek(workspaceId, weekKey, (list) => {
      setItems(list);
    });
    return () => unsub();
  }, [shouldListen, workspaceId, weekKey]);

  const editableItems = useMemo(
    () => items.filter((it) => canEditGroup(it.group || 'Chưa phân tổ')),
    [items, canEditGroup]
  );

  const pendingItems = useMemo(
    () => editableItems.filter((it) => it.status === 'pending'),
    [editableItems]
  );

  if (!isAdmin && !isLeader) return null;

  const isThisWeekOpen = session.isOpen && session.weekKey === weekKey;
  const isOtherWeekOpen = session.isOpen && Boolean(session.weekKey) && session.weekKey !== weekKey;
  const otherWeekLabel = isOtherWeekOpen ? getWeekInfoFromKey(session.weekKey).label : '';

  const handleToggleRoom = async () => {
    if (!onSaveSession || !isAdmin) return;
    setToggling(true);
    try {
      await onSaveSession({
        isOpen: !isThisWeekOpen,
        weekKey,
      });
    } finally {
      setToggling(false);
    }
  };

  const handleCloseOther = async () => {
    if (!onSaveSession || !isAdmin) return;
    setToggling(true);
    try {
      await onSaveSession({ isOpen: false, weekKey: session.weekKey });
    } finally {
      setToggling(false);
    }
  };

  const handleApproveOne = async (it: SelfCheckinDoc) => {
    if (!onApprove) return;
    setBusyId(it.id);
    try {
      await onApprove(it);
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectOne = async (it: SelfCheckinDoc) => {
    if (!onReject) return;
    setBusyId(it.id);
    try {
      await onReject(it);
    } finally {
      setBusyId(null);
    }
  };

  const handleApproveAll = async () => {
    if (!onApproveAll || pendingItems.length === 0) return;
    setBusyId('__ALL__');
    try {
      await onApproveAll(pendingItems);
    } finally {
      setBusyId(null);
    }
  };

  // Hide completely for leaders if nothing submitted and room isn't open for this week
  if (!isAdmin && !isThisWeekOpen && editableItems.length === 0) return null;

  return (
    <div className="rounded-xl bg-m3-surface border border-m3-outline-variant/45 overflow-hidden">
      <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              isThisWeekOpen
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'
                : 'bg-m3-surface-high text-m3-on-surface-variant'
            }`}
          >
            {isThisWeekOpen ? (
              <>
                <Unlock className="w-3 h-3" />
                <span>Đang mở tự điểm danh</span>
              </>
            ) : (
              <>
                <Lock className="w-3 h-3" />
                <span>Tự điểm danh đang đóng</span>
              </>
            )}
          </span>

          {isOtherWeekOpen && isAdmin && (
            <span className="text-[11px] text-amber-700 dark:text-amber-300">
              Tuần {otherWeekLabel} đang mở ·{' '}
              <button
                type="button"
                disabled={toggling}
                onClick={() => void handleCloseOther()}
                className="underline font-semibold hover:opacity-80"
              >
                Đóng tuần đó
              </button>
            </span>
          )}

          {pendingItems.length > 0 && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200 px-2.5 py-0.5 text-[11px] font-semibold hover:opacity-90"
            >
              <span>Chờ duyệt ({pendingItems.length})</span>
              {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {editableItems.length > 0 && pendingItems.length === 0 && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="h-8 px-2.5 inline-flex items-center gap-1 rounded-full bg-m3-surface-high text-[11px] font-medium text-m3-on-surface hover:bg-m3-surface-highest"
            >
              <span>Đã gửi ({editableItems.length})</span>
              {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          )}

          {isAdmin && onSaveSession && (
            <button
              type="button"
              disabled={toggling}
              onClick={() => void handleToggleRoom()}
              className={`h-8 px-3 inline-flex items-center gap-1.5 rounded-full text-xs font-semibold transition-colors disabled:opacity-50 ${
                isThisWeekOpen
                  ? 'bg-m3-error-container text-m3-on-error-container hover:opacity-90'
                  : 'bg-m3-primary text-m3-on-primary hover:bg-m3-primary-hover'
              }`}
              title={
                isThisWeekOpen
                  ? `Đóng phòng tự điểm danh tuần ${weekLabel}`
                  : `Mở tự điểm danh cho tuần ${weekLabel}`
              }
            >
              {isThisWeekOpen ? (
                <>
                  <Lock className="w-3.5 h-3.5" />
                  <span>Đóng phòng tuần</span>
                </>
              ) : (
                <>
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Mở tự điểm danh</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {expanded && editableItems.length > 0 && (
        <div className="border-t border-m3-outline-variant/40 bg-m3-surface-low/60 p-3 space-y-2">
          {pendingItems.length > 1 && onApproveAll && (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => void handleApproveAll()}
                className="h-8 px-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-700 text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>
                  {busyId === '__ALL__'
                    ? 'Đang duyệt...'
                    : `Duyệt tất cả (${pendingItems.length})`}
                </span>
              </button>
            </div>
          )}

          <div className="divide-y divide-m3-outline-variant/35 rounded-xl bg-m3-surface border border-m3-outline-variant/40 max-h-[280px] overflow-y-auto">
            {editableItems.map((it) => {
              const checkedLabels = MEETINGS.filter((m) => isAttending(it.mask, m.bit)).map(
                (m) => m.shortLabel
              );
              const isBusy = busyId === it.id || busyId === '__ALL__';
              return (
                <div
                  key={it.id}
                  className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-m3-on-surface">{it.memberName}</span>
                      <span className="text-[11px] text-m3-on-surface-variant">{it.group}</span>
                      {it.status === 'approved' && (
                        <span className="rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200 px-1.5 py-0.5 text-[10px] font-semibold">
                          Đã duyệt
                        </span>
                      )}
                      {it.status === 'rejected' && (
                        <span className="rounded-full bg-m3-error-container text-m3-on-error-container px-1.5 py-0.5 text-[10px] font-semibold">
                          Đã từ chối
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] text-m3-on-surface-variant">
                      {checkedLabels.length > 0
                        ? `Tham dự (${checkedLabels.length}/7): ${checkedLabels.join(', ')}`
                        : 'Chưa tích buổi nào (0/7)'}
                    </div>
                  </div>

                  {it.status === 'pending' && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleApproveOne(it)}
                        className="h-7 px-2.5 inline-flex items-center gap-1 rounded-full bg-emerald-700 text-white text-[11px] font-semibold hover:opacity-90 disabled:opacity-50"
                      >
                        <Check className="w-3 h-3" />
                        <span>Duyệt</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRejectOne(it)}
                        className="h-7 w-7 inline-flex items-center justify-center rounded-full bg-m3-surface-high text-m3-on-surface-variant hover:bg-m3-error-container hover:text-m3-on-error-container disabled:opacity-50"
                        title="Từ chối"
                        aria-label={`Từ chối ${it.memberName}`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
