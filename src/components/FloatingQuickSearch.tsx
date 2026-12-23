import React, { useEffect, useRef, useState } from 'react';
import { Eraser, Search, X } from 'lucide-react';

interface FloatingQuickSearchProps {
  query: string;
  onChangeQuery: (value: string) => void;
  matchCount: number;
  placeholder?: string;
  /** Shift FAB slightly higher when another floating action button sits at bottom-right. */
  offsetForFab?: boolean;
}

export const FloatingQuickSearch: React.FC<FloatingQuickSearchProps> = ({
  query,
  onChangeQuery,
  matchCount,
  placeholder = 'Tìm nhanh họ tên...',
  offsetForFab = false,
}) => {
  const [open, setOpen] = useState(false);
  const [showFab, setShowFab] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onScroll = () => {
      setShowFab(window.scrollY > 180);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (open) {
      const id = window.requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(id);
    }
  }, [open]);

  const hasQuery = query.trim().length > 0;
  const fabBottomClass = offsetForFab
    ? 'bottom-[136px] md:bottom-[78px]'
    : 'bottom-[82px] md:bottom-6';

  return (
    <>
      {open && (
        <div
          role="search"
          className="print-hidden fixed top-[58px] md:top-[68px] left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] max-w-md"
        >
          <div className="flex items-center gap-1 rounded-full bg-m3-surface-lowest/80 dark:bg-m3-surface-high/80 backdrop-blur-md border border-m3-outline-variant/50 pl-3 pr-1 py-1 shadow-md">
            <Search className="w-3.5 h-3.5 text-m3-primary shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => onChangeQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  setOpen(false);
                }
              }}
              placeholder={placeholder}
              aria-label={placeholder}
              className="flex-1 min-w-0 bg-transparent text-xs text-m3-on-surface placeholder:text-m3-on-variant/85 focus:outline-none"
            />
            {hasQuery && (
              <>
                <span className="text-[0.6rem] font-semibold tabular-nums px-1.5 py-0.5 rounded-full bg-m3-primary-container/85 text-m3-on-primary-container shrink-0">
                  {matchCount}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onChangeQuery('');
                    inputRef.current?.focus();
                  }}
                  aria-label="Xóa từ khóa tìm kiếm"
                  className="h-7 w-7 flex items-center justify-center rounded-full text-m3-on-variant hover:bg-m3-surface-high/80 m3-transition shrink-0"
                >
                  <Eraser className="w-3 h-3" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Đóng tìm kiếm nhanh"
              className="h-7 w-7 flex items-center justify-center rounded-full bg-m3-surface-high/80 text-m3-on-surface hover:bg-m3-surface-highest m3-transition shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {(showFab || hasQuery) && !open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Mở tìm kiếm nhanh"
          title={hasQuery ? `Tìm (${matchCount})` : 'Tìm kiếm nhanh'}
          className={`print-hidden fixed right-3.5 md:right-5 ${fabBottomClass} z-40 h-11 w-11 inline-flex items-center justify-center rounded-2xl bg-m3-primary-container/55 text-m3-on-primary-container backdrop-blur-md border border-m3-primary/30 shadow-sm hover:bg-m3-primary-container/80 active:scale-95 m3-transition`}
        >
          <Search className="w-[18px] h-[18px] shrink-0 stroke-[2.2]" />
          {hasQuery && (
            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-m3-primary text-[0.6rem] font-bold text-m3-on-primary inline-flex items-center justify-center tabular-nums shadow-sm">
              {matchCount}
            </span>
          )}
        </button>
      )}
    </>
  );
};
