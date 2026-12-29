import React from 'react';
import { isStarAuxiliaryMember, Member } from '../types';
import { NsvBadge } from './NsvBadge';
import { describeDuplicate, type DuplicateInfo } from '../utils/duplicates';

export interface MemberCardProps {
  member: Member;
  index: number;
  status: 'active' | 'new_transfer' | 'left';
  inDorm: boolean;
  checked: boolean;
  canEdit: boolean;
  isSelectionMode: boolean;
  listScope: 'official' | 'star' | 'dsChinh' | 'dsPhu' | 'inactive' | 'baptism2026' | 'all';
  dup?: DuplicateInfo;
  baptismBadge: { label: string; monthLabel?: string; title: string } | null;
  matchedBaptismSheet?: string;
  showMonthBaptismLabel: boolean;
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>, id: string) => void;
  onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onCancelLongPress: () => void;
  onClick: (e: React.MouseEvent<HTMLDivElement>, member: Member) => void;
  onToggleSelect: (id: string) => void;
}

export const MemberCard = React.memo<MemberCardProps>(
  ({
    member: m,
    index: idx,
    status,
    inDorm,
    checked,
    canEdit,
    isSelectionMode,
    listScope,
    dup,
    baptismBadge,
    matchedBaptismSheet,
    showMonthBaptismLabel,
    onPointerDown,
    onPointerMove,
    onCancelLongPress,
    onClick,
    onToggleSelect,
  }) => {
    const statusLabel =
      status === 'new_transfer'
        ? 'Mới chuyển vào'
        : status === 'left'
        ? 'Rời đi'
        : 'Đang sinh hoạt';
    const statusFrameClass =
      status === 'new_transfer'
        ? 'ring-1 ring-m3-primary/45 hover:ring-m3-primary'
        : 'ring-1 ring-m3-outline-variant/50 hover:ring-m3-primary/50';
    const hasMeta = Boolean(baptismBadge || m.phone || m.note);

    return (
      <div
        title={statusLabel}
        onPointerDown={(e) => onPointerDown(e, m.id)}
        onPointerMove={onPointerMove}
        onPointerUp={onCancelLongPress}
        onPointerCancel={onCancelLongPress}
        onPointerLeave={onCancelLongPress}
        onClick={(e) => onClick(e, m)}
        className={`group rounded-xl p-2 sm:p-2.5 flex flex-col h-full gap-1 sm:gap-1.5 m3-transition active:scale-[0.98] min-w-0 overflow-hidden select-none shadow-sm ${
          dup ? 'bg-red-50 dark:bg-red-950/40 border-2 border-red-500' : 'bg-transparent'
        } ${canEdit || dup ? 'cursor-pointer' : ''} ${
          dup ? '' : checked && canEdit ? 'ring-2 ring-m3-primary/60' : statusFrameClass
        }`}
      >
        <div className="flex items-start justify-between gap-1 min-w-0 flex-1">
          <div className="flex items-start gap-1 min-w-0 flex-1">
            {isSelectionMode && canEdit && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleSelect(m.id);
                }}
                className="mt-0.5 h-4 w-4 flex items-center justify-center shrink-0"
                aria-label={`Chọn ${m.fullName}`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  readOnly
                  className="h-3.5 w-3.5 rounded accent-[#4F6D5A] pointer-events-none"
                />
              </button>
            )}
            <div
              className={`text-[0.8125rem] sm:text-[0.9375rem] font-bold leading-tight line-clamp-2 break-words min-w-0 m3-transition ${
                status === 'left'
                  ? 'text-m3-error group-hover:opacity-85'
                  : 'text-m3-on-surface group-hover:text-m3-primary'
              }`}
              title={status === 'left' ? `${m.fullName} (Rời đi)` : m.fullName}
            >
              <span
                className={`text-[0.6875rem] sm:text-xs font-medium mr-1 tabular-nums ${
                  status === 'left' ? 'text-m3-error/75' : 'text-m3-on-variant/75'
                }`}
              >
                {idx + 1}.
              </span>
              {m.fullName}
            </div>
          </div>
        </div>

        <div className="pt-1.5 border-t border-m3-outline-variant/45 space-y-0.5 text-[0.6875rem] sm:text-xs text-m3-on-variant font-medium leading-tight min-w-0">
          <div
            className="flex items-center gap-1.5 flex-wrap min-w-0"
            title={`${m.group} · ${m.category}`}
          >
            <span className="truncate">
              {m.group} · {m.category}
            </span>
            {inDorm && <NsvBadge />}
            {(listScope === 'all' || listScope === 'star') && isStarAuxiliaryMember(m) && (
              <span
                title="Danh sách phụ (*) — không tính vào mẫu số điểm danh chính thức"
                className="inline-flex items-center align-middle rounded-full bg-m3-surface-high text-m3-on-variant border border-m3-outline-variant/60 px-1.5 py-[1px] text-[10px] font-semibold leading-none tracking-tight whitespace-nowrap shrink-0"
              >
                * Phụ
              </span>
            )}
          </div>
          {dup && (
            <div
              className="min-w-0 text-[0.65rem] font-bold leading-tight text-red-600 dark:text-red-400 break-words"
              title={
                describeDuplicate(dup) +
                (dup.strong ? ' (trùng cả năm sinh + giới tính)' : '')
              }
            >
              ⚠ {describeDuplicate(dup)}
            </div>
          )}

          {hasMeta && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-m3-on-surface/80 font-normal min-w-0 tabular-nums">
              {baptismBadge && (
                <span
                  className="inline-flex items-center align-middle rounded-full bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/70 px-1.5 py-[1px] text-[10px] font-semibold text-sky-800 dark:text-sky-200 leading-none tracking-tight whitespace-nowrap shrink-0"
                  title={
                    matchedBaptismSheet
                      ? `${baptismBadge.title} (từ ${matchedBaptismSheet})`
                      : baptismBadge.title
                  }
                >
                  {showMonthBaptismLabel && baptismBadge.monthLabel
                    ? baptismBadge.monthLabel
                    : baptismBadge.label}
                </span>
              )}
              {m.phone && (
                <span className="truncate max-w-full" title={m.phone}>
                  {m.phone}
                </span>
              )}
              {m.note && (
                <span className="font-medium truncate min-w-0 max-w-full" title={m.note}>
                  {m.note}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }
);
MemberCard.displayName = 'MemberCard';
