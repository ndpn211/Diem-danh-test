import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  FileSpreadsheet,
  GraduationCap,
  Home,
  Loader2,
  RefreshCw,
  Users,
  X,
} from 'lucide-react';
import {
  fetchWestRegionData,
  WorkspaceReportSnapshot,
} from '../services/dataService';
import {
  AttendanceWeekDoc,
  DEFAULT_WORKSPACE_NAMES,
  Member,
  TargetYearDoc,
  WorkspaceId,
} from '../types';
import { getQuarterOfMonth } from '../utils/dates';
import { getAvailableYears } from '../utils/year';
import {
  computeWestRegionReport,
  exportWestRegionScopedExcel,
  WestRegionPeriodMode,
  WestRegionScope,
} from '../utils/westRegionReport';
import { useBackButton } from '../hooks/useBackButton';

interface WestRegionReportModalProps {
  open: boolean;
  onClose: () => void;
  defaultYear: number;
  defaultMonth: number;
  workspaceNames: Record<WorkspaceId, string>;
  activeWorkspaceId: WorkspaceId;
  activeStore: {
    members: Member[];
    attendance: Record<string, AttendanceWeekDoc>;
    targets: Record<number, TargetYearDoc>;
  };
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const WestRegionReportModal: React.FC<WestRegionReportModalProps> = ({
  open,
  onClose,
  defaultYear,
  defaultMonth,
  workspaceNames,
  activeWorkspaceId,
  activeStore,
  onToast,
}) => {
  const [mode, setMode] = useState<WestRegionPeriodMode>('month');
  const [year, setYear] = useState(defaultYear);
  const [month, setMonth] = useState(defaultMonth);
  const [quarter, setQuarter] = useState<1 | 2 | 3 | 4>(() => getQuarterOfMonth(defaultMonth));
  const [snapshots, setSnapshots] = useState<WorkspaceReportSnapshot[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useBackButton(open, onClose);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchWestRegionData({
        workspaceNames: { ...DEFAULT_WORKSPACE_NAMES, ...workspaceNames },
        activeWorkspaceId,
        activeStore,
      });
      setSnapshots(data);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Không thể tải dữ liệu tổng hợp 3 phòng nhóm. Vui lòng kiểm tra quyền truy cập.';
      setError(msg);
      onToast('Không thể tải dữ liệu tổng hợp Khu vực Phía Tây.', 'error');
    } finally {
      setLoading(false);
    }
  }, [workspaceNames, activeWorkspaceId, activeStore, onToast]);

  useEffect(() => {
    if (!open) return;
    setYear(defaultYear);
    setMonth(defaultMonth);
    setQuarter(getQuarterOfMonth(defaultMonth));
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const report = useMemo(() => {
    if (!snapshots) return null;
    return computeWestRegionReport({ snapshots, mode, year, month, quarter });
  }, [snapshots, mode, year, month, quarter]);

  if (!open) return null;

  const yearOptions = getAvailableYears();

  const handleExportExcel = async (targetScope: WestRegionScope, label: string) => {
    if (!report || busyKey) return;
    const key = `${targetScope}_excel`;
    setBusyKey(key);
    try {
      const savedName = await exportWestRegionScopedExcel(report, targetScope);
      onToast(`Đã xuất Excel "${savedName}" (${label}).`);
    } catch (err) {
      console.error('West region excel export error:', err);
      onToast(`Xuất file Excel (${label}) không thành công.`, 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const exportRows: Array<{
    scope: WestRegionScope;
    title: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
    iconWrapClass: string;
  }> = [
    {
      scope: 'all',
      title: 'Số liệu thực hiện của khu vực',
      description: 'Tất cả thành viên đang sinh hoạt ở 3 PN.',
      icon: Users,
      iconWrapClass: 'bg-m3-primary-container text-m3-on-primary-container',
    },
    {
      scope: 'students',
      title: 'Nhà sinh viên khu vực',
      description:
        'Danh sách tất cả thành viên đang ở Nhà Sinh Viên tại 3 PN kèm số liệu thực hiện các nội dung (loại trừ người đã rời đi).',
      icon: Home,
      iconWrapClass: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
    },
    {
      scope: 'students_plus_dorm',
      title: 'Sinh viên khu vực',
      description:
        'Danh sách gộp người đang ở NSV + sinh viên các độ tuổi bên ngoài tại 3 PN kèm số liệu thực hiện các nội dung (không đếm trùng, loại trừ người đã rời đi).',
      icon: GraduationCap,
      iconWrapClass: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
    },
  ];

  const isExportDisabled = !report || loading || Boolean(busyKey);

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-3 sm:p-4"
      onClick={() => !busyKey && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Báo cáo Tổng hợp Khu vực Phía Tây"
        className="w-[95vw] sm:w-full sm:max-w-xl max-h-[90dvh] flex flex-col rounded-3xl bg-m3-surface-low text-m3-on-surface shadow-xl overflow-hidden m3-transition"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 bg-m3-surface-low border-b border-m3-outline-variant/50 px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-2xl bg-m3-primary-container text-m3-on-primary-container flex items-center justify-center shrink-0">
              <Building2 className="w-4.5 h-4.5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-m3-on-surface truncate">
                Báo cáo Tổng hợp Khu vực Phía Tây
              </h2>
              <p className="text-[0.65rem] text-m3-on-surface-variant truncate">
                PN Tân Phú · PN Phú Thạnh · PN Tân Vĩnh Lộc
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={Boolean(busyKey)}
            onClick={onClose}
            className="min-h-[38px] min-w-[38px] -mr-1.5 flex items-center justify-center rounded-full text-m3-on-surface-variant hover:bg-m3-surface-high disabled:opacity-50 transition-colors"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Period Selector + Refresh */}
        <div className="px-5 py-3 bg-m3-surface-low border-b border-m3-outline-variant/40 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex p-1 rounded-full bg-m3-surface gap-1">
              {(
                [
                  { id: 'month', label: 'Tháng' },
                  { id: 'quarter', label: 'Quý' },
                  { id: 'year', label: 'Năm' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setMode(item.id)}
                  className={`min-h-[32px] rounded-full px-3 text-xs font-semibold transition-colors ${
                    mode === item.id
                      ? 'bg-m3-primary text-m3-on-primary'
                      : 'text-m3-on-surface-variant hover:text-m3-on-surface'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {mode === 'month' && (
              <select
                value={month}
                onChange={(e) => setMonth(Number(e.target.value))}
                className="min-h-[34px] rounded-full bg-m3-surface-high px-3 text-xs font-semibold text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={m}>
                    Tháng {m}
                  </option>
                ))}
              </select>
            )}

            {mode === 'quarter' && (
              <select
                value={quarter}
                onChange={(e) => setQuarter(Number(e.target.value) as 1 | 2 | 3 | 4)}
                className="min-h-[34px] rounded-full bg-m3-surface-high px-3 text-xs font-semibold text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
              >
                <option value={1}>Quý I (T1–T3)</option>
                <option value={2}>Quý II (T4–T6)</option>
                <option value={3}>Quý III (T7–T9)</option>
                <option value={4}>Quý IV (T10–T12)</option>
              </select>
            )}

            <select
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="min-h-[34px] rounded-full bg-m3-surface-high px-3 text-xs font-semibold text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  Năm {y}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadData()}
            className="min-h-[34px] inline-flex items-center gap-1.5 rounded-full bg-m3-surface-high hover:bg-m3-surface-highest px-3 text-xs font-medium text-m3-on-surface disabled:opacity-60 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Tải lại 3 PN</span>
          </button>
        </div>

        {/* 3 Clear Export Sections (Excel only) */}
        <div className="p-4 sm:p-5 space-y-2.5 overflow-y-auto">
          {error && (
            <div className="rounded-2xl bg-m3-error-container text-m3-on-error-container p-3.5 text-xs flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="min-w-0 leading-relaxed break-words">{error}</div>
            </div>
          )}

          {loading ? (
            <div className="rounded-2xl bg-m3-surface py-8 px-4 text-center text-xs sm:text-sm text-m3-on-surface-variant flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-m3-primary" />
              <span>Đang tải dữ liệu từ 3 phòng nhóm...</span>
            </div>
          ) : (
            exportRows.map((item) => {
              const Icon = item.icon;
              const excelBusy = busyKey === `${item.scope}_excel`;
              return (
                <div
                  key={item.scope}
                  className="rounded-2xl bg-m3-surface p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border border-m3-outline-variant/40"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span
                      className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 ${item.iconWrapClass}`}
                    >
                      <Icon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-m3-on-surface leading-snug">
                        {item.title}
                      </div>
                      <p className="text-[0.6875rem] text-m3-on-surface-variant leading-snug mt-0.5">
                        {item.description}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isExportDisabled}
                      onClick={() => void handleExportExcel(item.scope, item.title)}
                      className="flex-1 sm:flex-none min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container hover:brightness-95 px-3.5 text-xs font-semibold text-m3-on-primary-container disabled:opacity-50 m3-transition whitespace-nowrap"
                    >
                      {excelBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : (
                        <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{excelBusy ? 'Đang xuất...' : 'Excel'}</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
