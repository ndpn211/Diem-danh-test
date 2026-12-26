import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Home,
  Loader2,
  Lock,
  RefreshCw,
  Target,
  Users,
} from 'lucide-react';
import {
  AttendanceWeekDoc,
  DEFAULT_WORKSPACE_NAMES,
  Member,
  TargetYearDoc,
  WorkspaceId,
} from '../types';
import {
  fetchWestRegionData,
  WorkspaceReportSnapshot,
} from '../services/dataService';
import { getQuarterOfMonth } from '../utils/dates';
import { getAvailableYears, MIN_YEAR } from '../utils/year';
import {
  computeWestRegionReport,
  exportWestRegionScopedExcel,
  WestRegionPeriodMode,
  WestRegionScope,
} from '../utils/westRegionReport';
import {
  exportMembersListExcel,
  exportStatsSnapshotExcel,
  exportTargetsGroupExcel,
  exportTargetsYearExcel,
} from '../utils/reportsBatchExport';
import { BaptismHistoryModal } from './BaptismHistoryModal';
import { MonthlyReportExportModal } from './MonthlyReportExportModal';
import { StudentExportModal } from './StudentExportModal';
import { WestDormExportModal } from './WestDormExportModal';

export type ReportExportAction =
  | 'members_pdf'
  | 'stats_pdf'
  | 'targets_year_pdf'
  | 'targets_year_share'
  | 'targets_group_pdf'
  | 'targets_group_share';

interface ReportsTabProps {
  defaultYear: number;
  defaultMonth: number;
  selectedWeekKey: string;
  groups: string[];
  members: Member[];
  allMembers?: Member[];
  attendance: Record<string, AttendanceWeekDoc>;
  targets: Record<number, TargetYearDoc>;
  workspaceNames: Record<WorkspaceId, string>;
  activeWorkspaceId: WorkspaceId;
  workspaceLabel: string;
  workspaceShortName: string;
  workspaceSlug: string;
  canExportWestRegion: boolean;
  onTriggerExport?: (action: ReportExportAction) => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const ReportsTab: React.FC<ReportsTabProps> = ({
  defaultYear,
  defaultMonth,
  selectedWeekKey,
  groups,
  members,
  allMembers,
  attendance,
  targets,
  workspaceNames,
  activeWorkspaceId,
  workspaceLabel,
  workspaceShortName,
  workspaceSlug,
  canExportWestRegion,
  onToast,
}) => {
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [baptismModalOpen, setBaptismModalOpen] = useState(false);
  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [westDormModalOpen, setWestDormModalOpen] = useState(false);

  // West Region 3-room report state
  const [mode, setMode] = useState<WestRegionPeriodMode>('month');
  const [year, setYear] = useState(defaultYear);
  const [month, setMonth] = useState(defaultMonth);
  const [quarter, setQuarter] = useState<1 | 2 | 3 | 4>(() => getQuarterOfMonth(defaultMonth));
  const [snapshots, setSnapshots] = useState<WorkspaceReportSnapshot[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!canExportWestRegion) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchWestRegionData({
        workspaceNames: { ...DEFAULT_WORKSPACE_NAMES, ...workspaceNames },
        activeWorkspaceId,
        activeStore: { members, attendance, targets },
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
  }, [canExportWestRegion, workspaceNames, activeWorkspaceId, members, attendance, targets, onToast]);

  useEffect(() => {
    setYear(defaultYear);
    setMonth(defaultMonth);
    setQuarter(getQuarterOfMonth(defaultMonth));
  }, [defaultYear, defaultMonth]);

  useEffect(() => {
    if (canExportWestRegion) {
      void loadData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canExportWestRegion, activeWorkspaceId]);

  const report = useMemo(() => {
    if (!snapshots) return null;
    return computeWestRegionReport({ snapshots, mode, year, month, quarter });
  }, [snapshots, mode, year, month, quarter]);

  const yearOptions = getAvailableYears();
  const maxYear = yearOptions[yearOptions.length - 1] ?? MIN_YEAR;
  const canPrevMonth = year > MIN_YEAR || month > 1;
  const canNextMonth = year < maxYear || month < 12;
  const canPrevQuarter = year > MIN_YEAR || quarter > 1;
  const canNextQuarter = year < maxYear || quarter < 4;
  const canPrevYear = year > MIN_YEAR;
  const canNextYear = year < maxYear;

  const handlePrevMonth = () => {
    if (!canPrevMonth) return;
    if (month === 1) {
      setYear(year - 1);
      setMonth(12);
    } else {
      setMonth(month - 1);
    }
  };
  const handleNextMonth = () => {
    if (!canNextMonth) return;
    if (month === 12) {
      setYear(year + 1);
      setMonth(1);
    } else {
      setMonth(month + 1);
    }
  };
  const handlePrevQuarter = () => {
    if (!canPrevQuarter) return;
    if (quarter === 1) {
      setYear(year - 1);
      setQuarter(4);
    } else {
      setQuarter((quarter - 1) as 1 | 2 | 3 | 4);
    }
  };
  const handleNextQuarter = () => {
    if (!canNextQuarter) return;
    if (quarter === 4) {
      setYear(year + 1);
      setQuarter(1);
    } else {
      setQuarter((quarter + 1) as 1 | 2 | 3 | 4);
    }
  };
  const handlePrevYear = () => {
    if (canPrevYear) setYear(year - 1);
  };
  const handleNextYear = () => {
    if (canNextYear) setYear(year + 1);
  };

  const handleExportExcel = async (targetScope: WestRegionScope, label: string) => {
    if (!report || busyKey) return;
    setBusyKey(`${targetScope}_excel`);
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

  const handleItemExcelExport = async (itemStt: number) => {
    if (busyKey) return;
    setBusyKey(`item_${itemStt}_excel`);
    try {
      let savedName = '';
      if (itemStt === 2) {
        savedName = await exportMembersListExcel({
          members: allMembers ?? members,
          year: defaultYear,
          month: defaultMonth,
          workspaceLabel,
          workspaceSlug,
        });
      } else if (itemStt === 4) {
        savedName = await exportStatsSnapshotExcel({
          members,
          attendance,
          targets,
          selectedWeekKey,
          year: defaultYear,
          month: defaultMonth,
          workspaceLabel,
          workspaceSlug,
        });
      } else if (itemStt === 6) {
        savedName = await exportTargetsYearExcel({
          targets,
          members,
          attendance,
          year: defaultYear,
          workspaceLabel,
          workspaceSlug,
        });
      } else if (itemStt === 7) {
        savedName = await exportTargetsGroupExcel({
          targets,
          members,
          attendance,
          year: defaultYear,
          workspaceLabel,
          workspaceSlug,
        });
      }
      if (savedName) onToast(`Đã xuất Excel "${savedName}".`);
    } catch (err) {
      console.error(`Item ${itemStt} excel export error:`, err);
      onToast('Xuất file Excel không thành công.', 'error');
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

  const workspaceExportItems: Array<{
    stt: number;
    title: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
    iconWrapClass: string;
    onClick: () => void;
    busy: boolean;
  }> = [
    {
      stt: 1,
      title: 'Báo cáo tháng',
      description: `Phiếu thống kê số liệu hàng tháng định dạng .xlsx cho ${workspaceShortName}.`,
      icon: FileSpreadsheet,
      iconWrapClass: 'bg-m3-secondary-container text-m3-primary',
      onClick: () => setExcelModalOpen(true),
      busy: false,
    },
    {
      stt: 2,
      title: 'Danh sách thành viên',
      description: 'Xuất file Excel gồm 3 sheet: Tất cả thành viên, Thành viên chính và Thành viên phụ.',
      icon: Users,
      iconWrapClass: 'bg-m3-primary-container text-m3-on-primary-container',
      onClick: () => void handleItemExcelExport(2),
      busy: busyKey === 'item_2_excel',
    },
    {
      stt: 3,
      title: 'Lịch sử Báp-têm theo năm',
      description: 'Lọc theo năm & tổ, tự động thống kê phân bổ từ Tháng 1 → Tháng 12.',
      icon: Calendar,
      iconWrapClass: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
      onClick: () => setBaptismModalOpen(true),
      busy: false,
    },
    {
      stt: 4,
      title: 'Báo cáo Thống kê',
      description: 'Xuất file Excel gồm 3 sheet: Thống kê tuần, Thống kê tháng và Thống kê năm (KPI, bảng so sánh).',
      icon: FileText,
      iconWrapClass: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
      onClick: () => void handleItemExcelExport(4),
      busy: busyKey === 'item_4_excel',
    },
    {
      stt: 5,
      title: 'Sinh viên phòng nhóm',
      description: 'Chọn tháng/năm để xuất file Excel (1 sheet NSV + SV) kèm ghi chú nhãn NSV và các hạng mục theo đuổi.',
      icon: BarChart3,
      iconWrapClass: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
      onClick: () => setStudentModalOpen(true),
      busy: false,
    },
    {
      stt: 6,
      title: `Mục tiêu năm ${defaultYear}`,
      description: 'Tổng hợp mục tiêu & thực hiện TB cả phòng nhóm.',
      icon: Target,
      iconWrapClass: 'bg-m3-primary-container text-m3-on-primary-container',
      onClick: () => void handleItemExcelExport(6),
      busy: busyKey === 'item_6_excel',
    },
    {
      stt: 7,
      title: `Chi tiết các tổ nhỏ và mục tiêu ${defaultYear}`,
      description: 'Xuất danh sách của tất cả các tổ và mục tiêu của mỗi tổ (1 sheet tổng hợp + mỗi tổ 1 sheet riêng).',
      icon: Target,
      iconWrapClass: 'bg-m3-secondary-container text-m3-on-secondary-container',
      onClick: () => void handleItemExcelExport(7),
      busy: busyKey === 'item_7_excel',
    },
  ];

  const isExportDisabled = !report || loading || Boolean(busyKey);

  return (
    <div className="space-y-4">
      {/* Section 1: All Active Workspace Exports (STT 1 → 7) */}
      <section className="bg-m3-surface-low rounded-2xl overflow-hidden m3-transition">
        <div className="px-4 sm:px-5 py-3.5 border-b border-m3-outline-variant/50 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-m3-on-surface leading-tight">
              Danh mục xuất file ({workspaceShortName})
            </h2>
            <p className="text-xs text-m3-on-variant mt-0.5">
              Tập trung toàn bộ báo cáo Excel (.xlsx) theo số thứ tự (1 → 7).
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-m3-primary-container px-2.5 py-1 text-[0.6875rem] font-bold text-m3-on-primary-container tabular-nums">
            7 mục
          </span>
        </div>

        <div className="divide-y divide-m3-outline-variant/35">
          {workspaceExportItems.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.stt}
                className="px-3.5 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 hover:bg-m3-surface/60 m3-transition"
              >
                <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0">
                  <span className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-m3-surface-highest text-m3-on-surface text-[0.6875rem] sm:text-xs font-bold inline-flex items-center justify-center shrink-0 tabular-nums mt-0.5 sm:mt-0">
                    {item.stt}
                  </span>
                  <span
                    className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center shrink-0 ${item.iconWrapClass}`}
                  >
                    <Icon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs sm:text-sm font-semibold text-m3-on-surface leading-snug">
                        {item.title}
                      </span>
                      <span className="rounded-full bg-m3-surface-high px-2 py-0.5 text-[0.6rem] font-semibold text-m3-on-variant whitespace-nowrap">
                        Excel
                      </span>
                    </div>
                    <p className="text-[0.6875rem] text-m3-on-surface-variant leading-snug mt-0.5">
                      {item.description}
                    </p>
                  </div>
                </div>

                <div className="flex items-center flex-wrap gap-2 shrink-0 w-full sm:w-auto">
                  <button
                    type="button"
                    disabled={Boolean(busyKey)}
                    onClick={item.onClick}
                    className="flex-1 sm:flex-none min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container px-4 text-xs font-semibold text-m3-on-primary-container hover:brightness-95 disabled:opacity-50 m3-transition whitespace-nowrap"
                  >
                    {item.busy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{item.busy ? 'Đang xuất...' : 'Excel'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Faded horizontal divider between Workspace exports (1–7) and 3-Room exports (8–10) */}
      <div className="flex items-center gap-3 py-1.5 px-1" aria-hidden="true">
        <div className="h-px flex-1 bg-gradient-to-r from-transparent via-m3-outline-variant/80 to-m3-outline-variant/80" />
        <span className="text-[0.625rem] font-semibold uppercase tracking-wider text-m3-on-variant/75 whitespace-nowrap">
          Khu vực Phía Tây · 3 phòng nhóm
        </span>
        <div className="h-px flex-1 bg-gradient-to-l from-transparent via-m3-outline-variant/80 to-m3-outline-variant/80" />
      </div>

      {/* Section 2: West Region 3-Room Combined Reports (STT 8 → 10) */}
      <section className="bg-m3-surface-low rounded-2xl overflow-hidden m3-transition">
        <div className="px-3.5 sm:px-5 py-2.5 sm:py-3 border-b border-m3-outline-variant/50 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl sm:rounded-2xl bg-m3-primary-container text-m3-on-primary-container flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-m3-on-surface leading-tight truncate">
                Báo cáo 3 Phòng Nhóm
              </h2>
              <p className="text-[0.6875rem] text-m3-on-variant mt-0.5 leading-snug">
                Tân Phú · Phú Thạnh · Tân Vĩnh Lộc
              </p>
            </div>
          </div>

          {canExportWestRegion && (
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadData()}
              className="min-h-[30px] sm:min-h-[32px] inline-flex items-center gap-1.5 rounded-full bg-m3-surface-high hover:bg-m3-surface-highest px-2.5 sm:px-3 text-[0.6875rem] font-semibold text-m3-on-surface disabled:opacity-60 m3-transition whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Tải lại</span>
            </button>
          )}
        </div>

        {!canExportWestRegion ? (
          <div className="p-5 sm:p-6 flex items-center gap-3 text-xs sm:text-sm text-m3-on-variant">
            <Lock className="w-4 h-4 shrink-0 text-m3-tertiary" />
            <span>
              Chỉ Quản trị viên có quyền truy cập cả 3 phòng nhóm mới xem và xuất được báo cáo tổng hợp Khu vực Phía Tây.
            </span>
          </div>
        ) : (
          <div className="p-3 sm:p-5 space-y-3">
            {/* Period Selector: 2 balanced rows on mobile, 1 row on sm+ */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="flex w-full sm:w-fit p-0.5 rounded-full bg-m3-surface gap-0.5 shrink-0">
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
                    className={`flex-1 sm:flex-none min-h-[30px] rounded-full px-3 sm:px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      mode === item.id
                        ? 'bg-m3-primary text-m3-on-primary shadow-sm'
                        : 'text-m3-on-surface-variant hover:text-m3-on-surface'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto sm:justify-end">
                {mode === 'month' && (
                  <div className="flex-1 sm:flex-none inline-flex items-center justify-between gap-1 p-0.5 min-h-[34px] rounded-full bg-m3-surface-high">
                    <button
                      type="button"
                      onClick={handlePrevMonth}
                      disabled={!canPrevMonth}
                      aria-label="Tháng trước"
                      className="w-7 h-7 rounded-full inline-flex items-center justify-center text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 disabled:opacity-35 disabled:cursor-not-allowed transition-all shrink-0"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="min-w-[2.75rem] px-1 text-center text-xs font-semibold text-m3-on-surface tabular-nums whitespace-nowrap">
                      Tháng {month}
                    </span>
                    <button
                      type="button"
                      onClick={handleNextMonth}
                      disabled={!canNextMonth}
                      aria-label="Tháng sau"
                      className="w-7 h-7 rounded-full inline-flex items-center justify-center text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 disabled:opacity-35 disabled:cursor-not-allowed transition-all shrink-0"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {mode === 'quarter' && (
                  <div className="flex-1 sm:flex-none inline-flex items-center justify-between gap-1 p-0.5 min-h-[34px] rounded-full bg-m3-surface-high">
                    <button
                      type="button"
                      onClick={handlePrevQuarter}
                      disabled={!canPrevQuarter}
                      aria-label="Quý trước"
                      className="w-7 h-7 rounded-full inline-flex items-center justify-center text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 disabled:opacity-35 disabled:cursor-not-allowed transition-all shrink-0"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="min-w-[2.75rem] px-1 text-center text-xs font-semibold text-m3-on-surface tabular-nums whitespace-nowrap">
                      Quý {quarter}
                    </span>
                    <button
                      type="button"
                      onClick={handleNextQuarter}
                      disabled={!canNextQuarter}
                      aria-label="Quý sau"
                      className="w-7 h-7 rounded-full inline-flex items-center justify-center text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 disabled:opacity-35 disabled:cursor-not-allowed transition-all shrink-0"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <div className="flex-1 sm:flex-none inline-flex items-center justify-between gap-1 p-0.5 min-h-[34px] rounded-full bg-m3-surface-high">
                  <button
                    type="button"
                    onClick={handlePrevYear}
                    disabled={!canPrevYear}
                    aria-label="Năm trước"
                    className="w-7 h-7 rounded-full inline-flex items-center justify-center text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 disabled:opacity-35 disabled:cursor-not-allowed transition-all shrink-0"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="min-w-[3rem] px-1 text-center text-xs font-semibold text-m3-on-surface tabular-nums whitespace-nowrap">
                    {year}
                  </span>
                  <button
                    type="button"
                    onClick={handleNextYear}
                    disabled={!canNextYear}
                    aria-label="Năm sau"
                    className="w-7 h-7 rounded-full inline-flex items-center justify-center text-m3-on-surface hover:bg-m3-surface-highest active:scale-95 disabled:opacity-35 disabled:cursor-not-allowed transition-all shrink-0"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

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
              <div className="space-y-2.5">
                {exportRows.map((item, idx) => {
                  const Icon = item.icon;
                  const excelBusy = busyKey === `${item.scope}_excel`;
                  const stt = 8 + idx;
                  return (
                    <div
                      key={item.scope}
                      className="rounded-2xl bg-m3-surface p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 border border-m3-outline-variant/40"
                    >
                      <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                        <span className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-m3-surface-highest text-m3-on-surface text-[0.6875rem] sm:text-xs font-bold inline-flex items-center justify-center shrink-0 tabular-nums mt-0.5 sm:mt-0">
                          {stt}
                        </span>
                        <span
                          className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center shrink-0 ${item.iconWrapClass}`}
                        >
                          <Icon className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs sm:text-sm font-semibold text-m3-on-surface leading-snug">
                              {item.title}
                            </span>
                            <span className="rounded-full bg-m3-surface-high px-2 py-0.5 text-[0.6rem] font-semibold text-m3-on-variant whitespace-nowrap">
                              Excel
                            </span>
                          </div>
                          <p className="text-[0.6875rem] text-m3-on-surface-variant leading-snug mt-0.5">
                            {item.description}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center flex-wrap gap-2 shrink-0 w-full sm:w-auto">
                        <button
                          type="button"
                          disabled={isExportDisabled}
                          onClick={() => {
                            if (item.scope === 'students') {
                              setWestDormModalOpen(true);
                            } else {
                              void handleExportExcel(item.scope, item.title);
                            }
                          }}
                          className="flex-1 sm:flex-none min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container hover:brightness-95 px-4 text-xs font-semibold text-m3-on-primary-container disabled:opacity-50 m3-transition whitespace-nowrap"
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
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* STT 1: Active Workspace Monthly Excel Report Modal */}
      <MonthlyReportExportModal
        open={excelModalOpen}
        onClose={() => setExcelModalOpen(false)}
        defaultYear={defaultYear}
        defaultMonth={defaultMonth}
        members={members}
        attendance={attendance}
        onToast={onToast}
        workspaceShortName={workspaceShortName}
      />

      {/* STT 3: Baptism History Export Modal */}
      <BaptismHistoryModal
        open={baptismModalOpen}
        onClose={() => setBaptismModalOpen(false)}
        members={members}
        groups={groups}
        defaultYear={defaultYear}
        workspaceLabel={workspaceLabel}
        workspaceSlug={workspaceSlug}
        onToast={onToast}
      />

      {/* STT 5: Student Export Modal (choose month & year, 1 sheet NSV + SV) */}
      <StudentExportModal
        open={studentModalOpen}
        onClose={() => setStudentModalOpen(false)}
        defaultYear={defaultYear}
        defaultMonth={defaultMonth}
        members={members}
        attendance={attendance}
        workspaceLabel={workspaceLabel}
        workspaceShortName={workspaceShortName}
        workspaceSlug={workspaceSlug}
        onToast={onToast}
      />

      {/* STT 9: West Region Dorm Students Export Modal (choose month & year) */}
      <WestDormExportModal
        open={westDormModalOpen}
        onClose={() => setWestDormModalOpen(false)}
        defaultYear={year}
        defaultMonth={month}
        snapshots={snapshots}
        onToast={onToast}
      />
    </div>
  );
};
