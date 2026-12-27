import React, { useEffect, useMemo, useState } from 'react';
import { Bell, ChevronDown, ChevronUp, Lock, Unlock } from 'lucide-react';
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
}

function seenStorageKey(workspaceId: string, weekKey: string): string {
  return `self_checkin_seen_ms_${workspaceId}_${weekKey}`;
}

function readSeenMs(workspaceId: string, weekKey: string): number {
  try {
    const raw = window.localStorage.getItem(seenStorageKey(workspaceId, weekKey));
    const n = raw ? Number(raw) : 0;
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function writeSeenMs(workspaceId: string, weekKey: string, ms: number): void {
  try {
    window.localStorage.setItem(seenStorageKey(workspaceId, weekKey), String(ms));
  } catch {
    // ignore storage errors
  }
}

function formatCheckinTime(ms?: number): string {
  if (!ms) return '';
  return new Date(ms).toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
  });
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
}) => {
  const [items, setItems] = useState<SelfCheckinDoc[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [seenMs, setSeenMs] = useState<number>(() => readSeenMs(workspaceId, weekKey));

  const shouldListen = (isAdmin || isLeader) && Boolean(workspaceId) && Boolean(weekKey);

  useEffect(() => {
    setSeenMs(readSeenMs(workspaceId, weekKey));
    setExpanded(false);
  }, [workspaceId, weekKey]);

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

  const visibleItems = useMemo(
    () => items.filter((it) => isAdmin || canEditGroup(it.group || 'Chưa phân tổ')),
    [items, isAdmin, canEditGroup]
  );

  const unreadCount = useMemo(
    () => visibleItems.filter((it) => (it.updatedAtMs ?? 0) > seenMs).length,
    [visibleItems, seenMs]
  );

  const markAllSeen = () => {
    const latestMs = visibleItems.reduce(
      (max, it) => Math.max(max, it.updatedAtMs ?? 0),
      Date.now()
    );
    setSeenMs(latestMs);
    writeSeenMs(workspaceId, weekKey, latestMs);
  };

  const handleToggleExpand = () => {
    setExpanded((prev) => {
      const next = !prev;
      if (next && unreadCount > 0) {
        markAllSeen();
      }
      return next;
    });
  };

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

  // Hide completely for leaders if nothing submitted and room isn't open for this week
  if (!isAdmin && !isThisWeekOpen && visibleItems.length === 0) return null;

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
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {visibleItems.length > 0 && (
            <button
              type="button"
              onClick={handleToggleExpand}
              className={`h-8 px-2.5 inline-flex items-center gap-1.5 rounded-full text-[11px] font-semibold transition-colors ${
                unreadCount > 0
                  ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200 hover:opacity-90'
                  : 'bg-m3-surface-high text-m3-on-surface hover:bg-m3-surface-highest'
              }`}
              title="Xem thông báo thành viên vừa tự điểm danh"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>Đã tự điểm danh ({visibleItems.length})</span>
              {unreadCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold tabular-nums">
                  {unreadCount}
                </span>
              )}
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

      {expanded && visibleItems.length > 0 && (
        <div className="border-t border-m3-outline-variant/40 bg-m3-surface-low/60 p-3">
          <div className="divide-y divide-m3-outline-variant/35 rounded-xl bg-m3-surface border border-m3-outline-variant/40 max-h-[280px] overflow-y-auto">
            {visibleItems.map((it) => {
              const checkedLabels = MEETINGS.filter((m) => isAttending(it.mask, m.bit)).map(
                (m) => m.shortLabel
              );
              const timeStr = formatCheckinTime(it.updatedAtMs);
              return (
                <div
                  key={it.id}
                  className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-m3-on-surface">{it.memberName}</span>
                      <span className="text-[11px] text-m3-on-surface-variant">{it.group}</span>
                      {it.action === 'update' && (
                        <span className="rounded-full bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-200 px-1.5 py-0.5 text-[10px] font-semibold">
                          Cập nhật
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] text-m3-on-surface-variant">
                      {checkedLabels.length > 0
                        ? `${it.action === 'update' ? 'Cập nhật lại' : 'Vừa điểm danh'} (${checkedLabels.length}/7): ${checkedLabels.join(', ')}`
                        : `${it.action === 'update' ? 'Cập nhật lại — đã bỏ chọn tất cả' : 'Đã bỏ chọn tất cả'} (0/7)`}
                    </div>
                  </div>
                  {timeStr && (
                    <span className="text-[10px] text-m3-on-surface-variant tabular-nums shrink-0">
                      {timeStr}
                    </span>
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
