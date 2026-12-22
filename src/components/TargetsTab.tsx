import React, { useEffect, useState } from 'react';
import { Calculator, Lock, Save } from 'lucide-react';
import {
  createEmptyTargets,
  MetricKey,
  METRICS,
  TargetYearDoc,
} from '../types';

interface TargetsTabProps {
  targets: Record<number, TargetYearDoc>;
  selectedYear: number;
  onSelectYear: (y: number) => void;
  onSaveTargets: (doc: TargetYearDoc) => Promise<void>;
  canEdit?: boolean;
}

export const TargetsTab: React.FC<TargetsTabProps> = ({
  targets,
  selectedYear,
  onSelectYear,
  onSaveTargets,
  canEdit = true,
}) => {
  const [draft, setDraft] = useState<TargetYearDoc>(() =>
    targets[selectedYear]
      ? structuredClone(targets[selectedYear])
      : createEmptyTargets(selectedYear)
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(
      targets[selectedYear]
        ? structuredClone(targets[selectedYear])
        : createEmptyTargets(selectedYear)
    );
  }, [selectedYear, targets]);

  const handleFieldChange = (
    metricKey: MetricKey,
    field: 'annual' | 'monthly',
    raw: string
  ) => {
    const val = raw === '' ? 0 : Math.max(0, Number(raw) || 0);
    setDraft((prev) => ({
      ...prev,
      items: {
        ...prev.items,
        [metricKey]: {
          ...prev.items[metricKey],
          [field]: val,
        },
      },
    }));
  };

  const handleAutoDivideMonthly = () => {
    setDraft((prev) => {
      const nextItems = { ...prev.items };
      for (const m of METRICS) {
        const annual = nextItems[m.key]?.annual ?? 0;
        if (m.kind === 'growth') {
          nextItems[m.key] = {
            annual,
            monthly: Math.round((annual / 12) * 10) / 10,
          };
        } else {
          // For headcount/weekly attendance targets, keep monthly close to annual if not set
          nextItems[m.key] = {
            annual,
            monthly: annual,
          };
        }
      }
      return { ...prev, items: nextItems };
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveTargets(draft);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-2">
            <label className="text-xs font-semibold text-slate-600 shrink-0">Năm cài đặt:</label>
            <select
              value={selectedYear}
              onChange={(e) => onSelectYear(Number(e.target.value))}
              className="flex-1 sm:flex-none min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-[#1E3A5F] focus:outline-none tabular-nums"
            >
              {[2025, 2026, 2027, 2028].map((y) => (
                <option key={y} value={y}>
                  Năm {y}
                </option>
              ))}
            </select>
          </div>
          <p className="text-xs text-slate-500">
            Cài đặt riêng Mục tiêu Năm và Mục tiêu Tháng cho 10 chỉ số.
          </p>
        </div>

        {canEdit && (
          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0 w-full sm:w-auto">
            <button
              type="button"
              onClick={handleAutoDivideMonthly}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 sm:px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Calculator className="w-4 h-4 text-slate-500 shrink-0" />
              <span>Đồng bộ tháng</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 sm:px-5 text-xs sm:text-sm font-medium text-white hover:bg-[#162C49] disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <Save className="w-4 h-4 shrink-0" />
              <span>{saving ? 'Đang lưu...' : 'Lưu mục tiêu'}</span>
            </button>
          </div>
        )}
      </div>

      {!canEdit && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
          <Lock className="w-3.5 h-3.5 shrink-0 text-amber-700" />
          <span>
            <strong>Chỉ xem</strong> — Chỉ Quản trị viên mới được chỉnh sửa mục tiêu.
          </span>
        </div>
      )}

      {/* 10 Metrics Grid-Bordered Form */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="w-full overflow-x-auto scroll-smooth-x">
          <table className="w-full border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-700">
                <th className="hidden sm:table-cell w-12 px-3 py-3 text-center font-semibold">STT</th>
                <th className="sticky left-0 z-10 bg-slate-50 border-r border-slate-200 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.12)] px-3 sm:px-4 py-2.5 sm:py-3 text-left font-semibold min-w-[148px] sm:min-w-[190px]">
                  Chỉ số (10 hạng mục)
                </th>
                <th className="px-2 sm:px-3 py-2.5 sm:py-3 text-center font-semibold bg-[#FDF3E3] text-[#8C5319] min-w-[110px] sm:min-w-[140px]">
                  Mục tiêu Năm {selectedYear}
                </th>
                <th className="px-2 sm:px-3 py-2.5 sm:py-3 text-center font-semibold bg-[#E8F0FE] text-[#1E3A8A] min-w-[110px] sm:min-w-[140px]">
                  Mục tiêu Tháng
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {METRICS.map((metric, idx) => {
                const pair = draft.items[metric.key] ?? { annual: 0, monthly: 0 };
                return (
                  <tr key={metric.key} className="hover:bg-slate-50/60">
                    <td className="hidden sm:table-cell px-3 py-2.5 text-center font-mono text-xs tabular-nums text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="sticky left-0 z-10 bg-white border-r border-slate-200 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.08)] px-3 sm:px-4 py-2 sm:py-2.5">
                      <div className="font-medium text-slate-900">
                        <span className="sm:hidden font-mono text-[11px] text-slate-400 mr-1 tabular-nums">
                          {idx + 1}.
                        </span>
                        {metric.label}
                      </div>
                      <div className="text-[10.5px] sm:text-[11px] text-slate-500">
                        {metric.kind === 'growth'
                          ? 'Số lượng tăng thêm trong kỳ'
                          : metric.kind === 'count'
                          ? 'Tổng số người hiện có'
                          : 'Trung bình người dự / tuần'}
                      </div>
                    </td>
                    <td className="px-2 sm:px-3 py-2 sm:py-2.5 text-center bg-[#FDF3E3]/40">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        inputMode="decimal"
                        disabled={!canEdit}
                        value={pair.annual === 0 ? '' : pair.annual}
                        placeholder="0"
                        onChange={(e) => handleFieldChange(metric.key, 'annual', e.target.value)}
                        className="w-22 sm:w-28 min-h-[42px] text-center font-mono tabular-nums rounded-lg border border-[#E2C9A2] bg-white px-2 text-sm font-semibold text-[#8C5319] disabled:opacity-65 disabled:bg-slate-50 disabled:cursor-not-allowed focus:border-[#8C5319] focus:outline-none focus:ring-2 focus:ring-[#8C5319]/15"
                      />
                    </td>
                    <td className="px-2 sm:px-3 py-2 sm:py-2.5 text-center bg-[#E8F0FE]/40">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        inputMode="decimal"
                        disabled={!canEdit}
                        value={pair.monthly === 0 ? '' : pair.monthly}
                        placeholder="0"
                        onChange={(e) => handleFieldChange(metric.key, 'monthly', e.target.value)}
                        className="w-22 sm:w-28 min-h-[42px] text-center font-mono tabular-nums rounded-lg border border-[#B9CCF2] bg-white px-2 text-sm font-semibold text-[#1E3A8A] disabled:opacity-65 disabled:bg-slate-50 disabled:cursor-not-allowed focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <p className="text-xs text-slate-500 px-1">
        Lưu ý: Khi bạn nhập mục tiêu cho năm {selectedYear + 1} rồi lưu lại, cột{' '}
        <strong>M.Tiêu {selectedYear + 1}</strong> sẽ tự động xuất hiện trong bảng báo cáo ở tab Thống kê.
      </p>
    </div>
  );
};
