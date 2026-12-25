import React, { useMemo, useState } from 'react';
import {
  buildPeriodEvaluation,
  EvaluationSortBy,
  EvaluationTableRow,
  PeriodStats,
  withDisplayStt,
} from '../utils/periodEvaluation';

function statusBadgeClass(tone: EvaluationTableRow['statusTone']): string {
  switch (tone) {
    case 'strong-down':
      return 'bg-m3-error-container text-m3-on-error-container';
    case 'down':
      return 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300';
    case 'up':
      return 'bg-m3-primary-container text-m3-on-primary-container';
    case 'flat':
      return 'bg-m3-surface-high text-m3-on-surface';
    default:
      return 'bg-m3-surface-high text-m3-on-variant';
  }
}

const SORT_OPTIONS: { id: EvaluationSortBy; label: string }[] = [
  { id: 'default', label: 'Mặc định' },
  { id: 'deltaAsc', label: 'Giảm sâu nhất' },
  { id: 'deltaDesc', label: 'Tăng cao nhất' },
];

export const PeriodEvaluationBlock: React.FC<{ stats?: PeriodStats | null }> = ({ stats }) => {
  const [sortBy, setSortBy] = useState<EvaluationSortBy>('default');
  const evalData = useMemo(() => buildPeriodEvaluation(stats), [stats]);
  const rankedRows = useMemo(
    () => withDisplayStt(evalData.rows, { sortBy }),
    [evalData.rows, sortBy]
  );

  return (
    <div className="bg-m3-surface-low rounded-2xl overflow-hidden m3-transition">
      <div className="px-4 sm:px-5 py-3 border-b border-m3-outline-variant/60 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm sm:text-base font-bold text-m3-on-surface">
            2. Bảng đánh giá theo kỳ — {evalData.periodLabel}
          </h2>
          <span className="inline-flex items-center rounded-full bg-m3-surface-high px-2.5 py-0.5 text-[0.65rem] sm:text-xs font-medium text-m3-on-variant tabular-nums">
            Độ phủ: {evalData.coverageText}
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs sm:text-sm font-medium text-m3-on-surface/90">
            {evalData.highlightSummary}
          </p>
          {evalData.hasData && (
            <div className="inline-flex items-center gap-1 rounded-full bg-m3-surface-high p-0.5 shrink-0">
              {SORT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSortBy(opt.id)}
                  className={`px-2.5 py-1 rounded-full text-[0.65rem] sm:text-xs font-semibold whitespace-nowrap m3-transition ${
                    sortBy === opt.id
                      ? 'bg-m3-primary-container text-m3-on-primary-container'
                      : 'text-m3-on-variant hover:text-m3-on-surface'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {!evalData.hasData && rankedRows.length === 0 ? (
        <div className="p-3 sm:p-4">
          <div className="rounded-xl border border-dashed border-m3-outline-variant p-4 text-center text-sm text-m3-on-variant">
            Chưa có dữ liệu
          </div>
        </div>
      ) : (
        <div className="w-full overflow-x-auto scroll-smooth-x p-2.5 sm:p-3.5">
          <table className="w-full table-auto text-xs sm:text-sm text-left border-collapse">
            <thead>
              <tr className="border-b border-m3-outline-variant/60 text-[0.65rem] sm:text-xs uppercase tracking-wide text-m3-on-variant">
                <th className="w-10 px-2.5 py-2 text-center font-semibold">STT</th>
                <th className="w-36 sm:w-44 px-2.5 py-2 font-semibold">Nội dung</th>
                <th className="w-28 sm:w-32 px-2.5 py-2 font-semibold whitespace-nowrap">Đánh giá</th>
                <th className="min-w-[220px] px-2.5 py-2 font-semibold">Việc cần làm</th>
              </tr>
            </thead>
            <tbody>
              {rankedRows.map((r) => (
                <tr
                  key={`${evalData.periodKey}-${r.metricId}`}
                  className="border-b last:border-b-0 border-m3-outline-variant/40 hover:bg-m3-surface-high/40 m3-transition"
                >
                  <td className="w-10 px-2.5 py-2 text-center font-semibold tabular-nums text-m3-on-surface whitespace-nowrap align-top">
                    {r.stt}
                  </td>
                  <td className="w-36 sm:w-44 px-2.5 py-2 font-medium text-m3-on-surface align-top">
                    <span>{r.metricName}</span>
                    {sortBy !== 'default' && (
                      <span
                        title={`Mã gốc xuất file: #${r.metricId}`}
                        className="ml-1.5 inline-flex items-center rounded bg-m3-surface-high px-1.5 py-0.5 text-[0.6rem] font-semibold text-m3-on-variant tabular-nums"
                      >
                        #{r.metricId}
                      </span>
                    )}
                  </td>
                  <td className="w-28 sm:w-32 px-2.5 py-2 whitespace-nowrap align-top">
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[0.65rem] sm:text-xs font-semibold ${statusBadgeClass(
                        r.statusTone
                      )}`}
                    >
                      {r.statusLabel}
                    </span>
                  </td>
                  <td className="min-w-[220px] px-2.5 py-2 text-m3-on-variant whitespace-normal leading-snug align-top">
                    {r.actionText}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
