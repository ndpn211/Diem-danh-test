import React from 'react';

export const NsvBadge: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span
    title="Đang ở Nhà Sinh Viên"
    className={`inline-flex items-center align-middle rounded-full bg-amber-500/15 text-amber-800 dark:bg-amber-400/20 dark:text-amber-200 border border-amber-600/25 dark:border-amber-300/25 px-1.5 py-[1px] text-[10px] font-semibold leading-none tracking-tight whitespace-nowrap shrink-0 ${className}`}
  >
    NSV
  </span>
);
