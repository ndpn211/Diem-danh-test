import React, { useMemo } from 'react';
import { buildPeriodEvaluation, EvaluationTableRow, PeriodStats } from '../utils/periodEvaluation';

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

export const PeriodEvaluationBlock: React.FC<{ stats?: PeriodStats | null }> = ({ stats }) => {
  const evalData = useMemo(() => buildPeriodEvaluation(stats), [stats]);

  return (
    <div className="bg-m3-surface-low rounded-2xl overflow-hidden m3-transition">
      <div className="px-4 sm:px-5 py-3.5 border-b border-m3-outline-variant/60 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm sm:text-base font-bold text-m3-on-surface">
            Bảng đánh giá theo kỳ — {evalData.periodLabel}
          </h2>
          <span className="inline-flex items-center rounded-full bg-m3-surface-high px-2.5 py-0.5 text-[0.65rem] sm:text-xs font-medium text-m3-on-variant tabular-nums">
            Độ phủ: {evalData.coverageText}
          </span>
        </div>
        <p className="text-xs sm:text-sm font-medium text-m3-on-surface/90">
          {evalData.highlightSummary}
        </p>
      </div>

      {!evalData.hasData && evalData.rows.length === 0 ? (
        <div className="p-4 sm:p-5">
          <div className="rounded-xl border border-dashed border-m3-outline-variant p-4 text-center text-sm text-m3-on-variant">
            Chưa có dữ liệu
          </div>
        </div>
      ) : (
        <div className="w-full overflow-x-auto scroll-smooth-x p-3 sm:p-4">
          <table className="w-full min-w-[600px] text-xs sm:text-sm text-left border-collapse">
            <thead>
              <tr className="border-b border-m3-outline-variant/60 text-[0.65rem] sm:text-xs uppercase tracking-wide text-m3-on-variant">
                <th className="px-3 py-2 font-semibold">Nội dung</th>
                <th className="px-3 py-2 font-semibold text-right">TB</th>
                <th className="px-3 py-2 font-semibold text-right">Tổng</th>
                <th className="px-3 py-2 font-semibold text-right">Biến động</th>
                <th className="px-3 py-2 font-semibold">Đánh giá</th>
                <th className="px-3 py-2 font-semibold">Việc cần làm</th>
              </tr>
            </thead>
            <tbody>
              {evalData.rows.map((r) => (
                <tr
                  key={`${evalData.periodKey}-${r.metricName}`}
                  className="border-b last:border-b-0 border-m3-outline-variant/40 hover:bg-m3-surface-high/40 m3-transition"
                >
                  <td className="px-3 py-2.5 font-semibold text-m3-on-surface whitespace-nowrap">
                    {r.metricName}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-m3-on-surface whitespace-nowrap">
                    {r.avgText}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-m3-on-surface whitespace-nowrap">
                    {r.totalText}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                    <span
                      className={
                        r.statusTone === 'strong-down' || r.statusTone === 'down'
                          ? 'font-semibold text-m3-error'
                          : r.statusTone === 'up'
                            ? 'font-semibold text-m3-primary'
                            : 'text-m3-on-variant'
                      }
                    >
                      {r.deltaText}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[0.65rem] sm:text-xs font-semibold ${statusBadgeClass(
                        r.statusTone
                      )}`}
                    >
                      {r.statusLabel}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-m3-on-variant">{r.actionText}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
