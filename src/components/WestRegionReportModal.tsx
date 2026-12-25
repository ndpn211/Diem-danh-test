import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  FileDown,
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
  MEETINGS,
  Member,
  TargetYearDoc,
  WorkspaceId,
} from '../types';
import { formatDateVN, getQuarterOfMonth } from '../utils/dates';
import { getAvailableYears } from '../utils/year';
import { exportSectionsToPDF } from '../utils/export';
import {
  computeWestRegionReport,
  exportWestRegionScopedExcel,
  STUDENT_CATEGORIES,
  WestRegionPeriodMode,
  WestRegionScope,
} from '../utils/westRegionReport';
import { useBackButton } from '../hooks/useBackButton';
import { TrendSparklineCell } from './TrendSparkline';
import { DormStudentDetailPdfPage } from './DormStudentDetailPdfPage';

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

  const pdfPage1Ref = useRef<HTMLDivElement | null>(null);
  const pdfPage2Ref = useRef<HTMLDivElement | null>(null);
  const pdfPage2DetailRef = useRef<HTMLDivElement | null>(null);
  const pdfPage3Ref = useRef<HTMLDivElement | null>(null);
  const pdfPage3DetailRef = useRef<HTMLDivElement | null>(null);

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

  const handleExportPdf = async (targetScope: WestRegionScope, label: string) => {
    if (!report || busyKey) return;
    const key = `${targetScope}_pdf`;
    setBusyKey(key);
    try {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 160)))
      );
      const targetRefs =
        targetScope === 'all'
          ? [pdfPage1Ref.current]
          : targetScope === 'students'
          ? [pdfPage2Ref.current, pdfPage2DetailRef.current]
          : [pdfPage3Ref.current, pdfPage3DetailRef.current];
      const validRefs = targetRefs.filter((el): el is HTMLDivElement => Boolean(el));
      if (validRefs.length === 0) {
        throw new Error('Chưa sẵn sàng dữ liệu xuất PDF');
      }
      const fileName =
        targetScope === 'all'
          ? `BaoCao_Tong_3PN_${report.filePeriodSlug}.pdf`
          : targetScope === 'students'
          ? `BaoCao_Nha_Sinh_Vien_Khu_Vuc_${report.filePeriodSlug}.pdf`
          : `BaoCao_Sinh_Vien_Khu_Vuc_${report.filePeriodSlug}.pdf`;
      await exportSectionsToPDF(validRefs, fileName, 'landscape');
      onToast(`Đã xuất PDF "${fileName}" (${label}).`);
    } catch (err) {
      console.error('West region pdf export error:', err);
      onToast(`Xuất file PDF (${label}) không thành công.`, 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const renderAllTablePdf = () => {
    if (!report) return null;
    const cellBorder = '1px solid #D7D1C6';
    const pad = '6px 10px';
    return (
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
        <thead>
          <tr style={{ background: '#4F6D5A', color: '#FFFFFF' }}>
            <th style={{ padding: '8px 10px', textAlign: 'left', border: cellBorder }}>Hạng mục</th>
            {report.rooms.map((r) => (
              <th key={r.workspaceId} style={{ padding: '8px 10px', textAlign: 'right', border: cellBorder }}>
                {r.workspaceName}
              </th>
            ))}
            <th style={{ padding: '8px 10px', textAlign: 'right', border: cellBorder, background: '#395142' }}>
              Tổng KV Phía Tây
            </th>
            <th style={{ padding: '8px 10px', textAlign: 'center', border: cellBorder, width: '92px' }}>
              Xu hướng
            </th>
          </tr>
        </thead>
        <tbody style={{ fontVariantNumeric: 'tabular-nums' }}>
          <tr style={{ background: '#EFE0D1', fontWeight: 700 }}>
            <td style={{ padding: pad, border: cellBorder }}>Thành viên đang sinh hoạt</td>
            {report.rooms.map((r) => (
              <td key={r.workspaceId} style={{ padding: pad, textAlign: 'right', border: cellBorder }}>
                {r.activeMembers}
              </td>
            ))}
            <td style={{ padding: pad, textAlign: 'right', border: cellBorder }}>{report.combined.activeMembers}</td>
            <td style={{ padding: pad, textAlign: 'center', border: cellBorder, color: '#6B7280' }}>—</td>
          </tr>
          <tr>
            <td style={{ padding: pad, border: cellBorder }}>Tổng hồ sơ (gồm tạm ngưng)</td>
            {report.rooms.map((r) => (
              <td key={r.workspaceId} style={{ padding: pad, textAlign: 'right', border: cellBorder }}>
                {r.totalMembers}
              </td>
            ))}
            <td style={{ padding: pad, textAlign: 'right', border: cellBorder, fontWeight: 600 }}>{report.combined.totalMembers}</td>
            <td style={{ padding: pad, textAlign: 'center', border: cellBorder, color: '#6B7280' }}>—</td>
          </tr>
          <tr>
            <td style={{ padding: pad, border: cellBorder }}>Báp-têm mới ({report.periodLabel})</td>
            {report.rooms.map((r) => (
              <td key={r.workspaceId} style={{ padding: pad, textAlign: 'right', border: cellBorder }}>
                {r.baptismsInPeriod}
              </td>
            ))}
            <td style={{ padding: pad, textAlign: 'right', border: cellBorder, fontWeight: 600 }}>{report.combined.baptismsInPeriod}</td>
            <td style={{ padding: pad, textAlign: 'center', border: cellBorder, color: '#6B7280' }}>—</td>
          </tr>
          <tr style={{ background: '#E7E2D9', fontWeight: 700 }}>
            <td colSpan={3 + report.rooms.length} style={{ padding: '5px 10px', border: cellBorder }}>
              Trung bình / tuần (TB) &amp; Tổng lượt cộng dồn (7 buổi nhóm)
            </td>
          </tr>
          {MEETINGS.map((mt) => (
            <tr key={mt.key}>
              <td style={{ padding: pad, border: cellBorder }}>{mt.label}</td>
              {report.rooms.map((r) => (
                <td key={r.workspaceId} style={{ padding: pad, textAlign: 'right', border: cellBorder }}>
                  <span style={{ fontWeight: 600 }}>{r.meetingAverages[mt.key]}</span>
                  <span style={{ color: '#64748B', fontSize: '9.5px' }}>{` (${r.meetingTotals[mt.key]} lượt)`}</span>
                </td>
              ))}
              <td style={{ padding: pad, textAlign: 'right', border: cellBorder, fontWeight: 700, background: '#D3E6D8' }}>
                <span>{report.combined.meetingAverages[mt.key]}</span>
                <span style={{ color: '#374151', fontSize: '9.5px', fontWeight: 500 }}>{` (${report.combined.meetingTotals[mt.key]})`}</span>
              </td>
              <td style={{ padding: pad, textAlign: 'center', border: cellBorder }}>
                <TrendSparklineCell trend={report.combined.meetingTrends[mt.key]} isPdf />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  };

  const renderDormTablePdf = () => {
    if (!report) return null;
    const cellBorder = '1px solid #CBD5E1';
    const pad = '5px 10px';
    return (
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10.5px' }}>
        <thead>
          <tr style={{ background: '#1E3A5F', color: '#FFFFFF' }}>
            <th style={{ padding: '7px 10px', textAlign: 'left', border: cellBorder }}>Hạng mục (Chỉ NSV)</th>
            {report.rooms.map((r) => (
              <th key={r.workspaceId} style={{ padding: '7px 10px', textAlign: 'right', border: cellBorder }}>
                {r.workspaceName}
              </th>
            ))}
            <th style={{ padding: '7px 10px', textAlign: 'right', border: cellBorder, background: '#152A46' }}>
              Tổng chỉ NSV
            </th>
            <th style={{ padding: '7px 10px', textAlign: 'center', border: cellBorder, width: '92px' }}>
              Xu hướng
            </th>
          </tr>
        </thead>
        <tbody style={{ fontVariantNumeric: 'tabular-nums' }}>
          <tr style={{ background: '#DBEAFE', fontWeight: 700 }}>
            <td style={{ padding: pad, border: cellBorder }}>Tổng thành viên đang ở NSV</td>
            {report.rooms.map((r) => (
              <td key={r.workspaceId} style={{ padding: pad, textAlign: 'right', border: cellBorder }}>
                {r.students.activeStudents}
              </td>
            ))}
            <td style={{ padding: pad, textAlign: 'right', border: cellBorder }}>{report.combinedStudents.activeStudents}</td>
            <td style={{ padding: pad, textAlign: 'center', border: cellBorder, color: '#6B7280' }}>—</td>
          </tr>
          <tr>
            <td style={{ padding: pad, border: cellBorder }}>Báp-têm mới ({report.periodLabel})</td>
            {report.rooms.map((r) => (
              <td key={r.workspaceId} style={{ padding: pad, textAlign: 'right', border: cellBorder }}>
                {r.students.baptismsInPeriod}
              </td>
            ))}
            <td style={{ padding: pad, textAlign: 'right', border: cellBorder, fontWeight: 600 }}>{report.combinedStudents.baptismsInPeriod}</td>
            <td style={{ padding: pad, textAlign: 'center', border: cellBorder, color: '#6B7280' }}>—</td>
          </tr>
          <tr style={{ background: '#E2E8F0', fontWeight: 700 }}>
            <td colSpan={3 + report.rooms.length} style={{ padding: '4px 10px', border: cellBorder }}>
              Cơ cấu khối Sinh viên (SV1–SV6) trong NSV
            </td>
          </tr>
          {STUDENT_CATEGORIES.map((cat) => (
            <tr key={cat}>
              <td style={{ padding: '4px 10px', border: cellBorder }}>{cat}</td>
              {report.rooms.map((r) => (
                <td key={r.workspaceId} style={{ padding: '4px 10px', textAlign: 'right', border: cellBorder }}>
                  {r.students.byCategory[cat]}
                </td>
              ))}
              <td style={{ padding: '4px 10px', textAlign: 'right', border: cellBorder, fontWeight: 600 }}>{report.combinedStudents.byCategory[cat]}</td>
              <td style={{ padding: '4px 10px', textAlign: 'center', border: cellBorder, color: '#6B7280' }}>—</td>
            </tr>
          ))}
          <tr style={{ background: '#E2E8F0', fontWeight: 700 }}>
            <td colSpan={3 + report.rooms.length} style={{ padding: '4px 10px', border: cellBorder }}>
              Chi tiết 7 buổi nhóm — TB/tuần (Tổng lượt cộng dồn)
            </td>
          </tr>
          {MEETINGS.map((mt) => (
            <tr key={mt.key}>
              <td style={{ padding: pad, border: cellBorder }}>{mt.label}</td>
              {report.rooms.map((r) => (
                <td key={r.workspaceId} style={{ padding: pad, textAlign: 'right', border: cellBorder }}>
                  <span style={{ fontWeight: 600 }}>{r.students.meetingAverages[mt.key]}</span>
                  <span style={{ color: '#64748B', fontSize: '9px' }}>{` (${r.students.meetingTotals[mt.key]} lượt)`}</span>
                </td>
              ))}
              <td style={{ padding: pad, textAlign: 'right', border: cellBorder, fontWeight: 700, background: '#DBEAFE' }}>
                <span>{report.combinedStudents.meetingAverages[mt.key]}</span>
                <span style={{ color: '#374151', fontSize: '9px', fontWeight: 500 }}>{` (${report.combinedStudents.meetingTotals[mt.key]})`}</span>
              </td>
              <td style={{ padding: pad, textAlign: 'center', border: cellBorder }}>
                <TrendSparklineCell trend={report.combinedStudents.meetingTrends[mt.key]} isPdf />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  };

  const renderCombinedTablePdf = () => {
    if (!report) return null;
    const cellBorder = '1px solid #CBD5E1';
    const pad = '5px 10px';
    const comb = report.combinedStudentsPlusDorm;
    return (
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10.5px' }}>
        <thead>
          <tr style={{ background: '#7A4E1D', color: '#FFFFFF' }}>
            <th style={{ padding: '7px 10px', textAlign: 'left', border: cellBorder }}>
              Hạng mục (NSV + Sinh viên các độ tuổi)
            </th>
            {report.rooms.map((r) => (
              <th key={r.workspaceId} style={{ padding: '7px 10px', textAlign: 'right', border: cellBorder }}>
                {r.workspaceName}
              </th>
            ))}
            <th style={{ padding: '7px 10px', textAlign: 'right', border: cellBorder, background: '#5C3A14' }}>
              NSV + Sinh viên
            </th>
            <th style={{ padding: '7px 10px', textAlign: 'center', border: cellBorder, width: '92px' }}>
              Xu hướng
            </th>
          </tr>
        </thead>
        <tbody style={{ fontVariantNumeric: 'tabular-nums' }}>
          <tr style={{ background: '#FEF3C7', fontWeight: 700 }}>
            <td style={{ padding: pad, border: cellBorder }}>Tổng NSV + Sinh viên các độ tuổi</td>
            {report.rooms.map((r) => (
              <td key={r.workspaceId} style={{ padding: pad, textAlign: 'right', border: cellBorder }}>
                {r.studentsPlusDorm.activeStudents}
              </td>
            ))}
            <td style={{ padding: pad, textAlign: 'right', border: cellBorder }}>{comb.activeStudents}</td>
            <td style={{ padding: pad, textAlign: 'center', border: cellBorder, color: '#6B7280' }}>—</td>
          </tr>
          <tr>
            <td style={{ padding: pad, border: cellBorder }}>• SV ở ngoài (chưa ở NSV)</td>
            {report.rooms.map((r) => (
              <td key={r.workspaceId} style={{ padding: pad, textAlign: 'right', border: cellBorder }}>
                {r.studentsPlusDorm.outsideStudentsCount}
              </td>
            ))}
            <td style={{ padding: pad, textAlign: 'right', border: cellBorder, fontWeight: 600 }}>{comb.outsideStudentsCount}</td>
            <td style={{ padding: pad, textAlign: 'center', border: cellBorder, color: '#6B7280' }}>—</td>
          </tr>
          <tr>
            <td style={{ padding: pad, border: cellBorder }}>• Đang ở Nhà Sinh Viên (NSV)</td>
            {report.rooms.map((r) => (
              <td key={r.workspaceId} style={{ padding: pad, textAlign: 'right', border: cellBorder }}>
                {r.studentsPlusDorm.dormMembersCount}
              </td>
            ))}
            <td style={{ padding: pad, textAlign: 'right', border: cellBorder, fontWeight: 600 }}>{comb.dormMembersCount}</td>
            <td style={{ padding: pad, textAlign: 'center', border: cellBorder, color: '#6B7280' }}>—</td>
          </tr>
          <tr>
            <td style={{ padding: pad, border: cellBorder }}>Báp-têm mới ({report.periodLabel})</td>
            {report.rooms.map((r) => (
              <td key={r.workspaceId} style={{ padding: pad, textAlign: 'right', border: cellBorder }}>
                {r.studentsPlusDorm.baptismsInPeriod}
              </td>
            ))}
            <td style={{ padding: pad, textAlign: 'right', border: cellBorder, fontWeight: 600 }}>{comb.baptismsInPeriod}</td>
            <td style={{ padding: pad, textAlign: 'center', border: cellBorder, color: '#6B7280' }}>—</td>
          </tr>
          <tr style={{ background: '#EFECE6', fontWeight: 700 }}>
            <td colSpan={3 + report.rooms.length} style={{ padding: '4px 10px', border: cellBorder }}>
              Cơ cấu khối Sinh viên (SV1–SV6) trong nhóm gộp
            </td>
          </tr>
          {STUDENT_CATEGORIES.map((cat) => (
            <tr key={cat}>
              <td style={{ padding: '4px 10px', border: cellBorder }}>{cat}</td>
              {report.rooms.map((r) => (
                <td key={r.workspaceId} style={{ padding: '4px 10px', textAlign: 'right', border: cellBorder }}>
                  {r.studentsPlusDorm.byCategory[cat]}
                </td>
              ))}
              <td style={{ padding: '4px 10px', textAlign: 'right', border: cellBorder, fontWeight: 600 }}>{comb.byCategory[cat]}</td>
              <td style={{ padding: '4px 10px', textAlign: 'center', border: cellBorder, color: '#6B7280' }}>—</td>
            </tr>
          ))}
          <tr style={{ background: '#EFECE6', fontWeight: 700 }}>
            <td colSpan={3 + report.rooms.length} style={{ padding: '4px 10px', border: cellBorder }}>
              Chi tiết 7 buổi nhóm — TB/tuần (Tổng lượt · Tỷ lệ %)
            </td>
          </tr>
          {MEETINGS.map((mt) => {
            const rate =
              comb.activeStudents > 0
                ? Math.round((comb.meetingAverages[mt.key] / comb.activeStudents) * 1000) / 10
                : 0;
            return (
              <tr key={mt.key}>
                <td style={{ padding: pad, border: cellBorder }}>{mt.label}</td>
                {report.rooms.map((r) => (
                  <td key={r.workspaceId} style={{ padding: pad, textAlign: 'right', border: cellBorder }}>
                    <span style={{ fontWeight: 600 }}>{r.studentsPlusDorm.meetingAverages[mt.key]}</span>
                    <span style={{ color: '#64748B', fontSize: '9px' }}>{` (${r.studentsPlusDorm.meetingTotals[mt.key]} lượt)`}</span>
                  </td>
                ))}
                <td style={{ padding: pad, textAlign: 'right', border: cellBorder, fontWeight: 700, background: '#FEF3C7' }}>
                  <span>{comb.meetingAverages[mt.key]}</span>
                  <span style={{ color: '#374151', fontSize: '9px', fontWeight: 500 }}>{` (${comb.meetingTotals[mt.key]} · ${rate}%)`}</span>
                </td>
                <td style={{ padding: pad, textAlign: 'center', border: cellBorder }}>
                  <TrendSparklineCell trend={comb.meetingTrends[mt.key]} isPdf />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    );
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
      description: 'Danh sách tất cả thành viên đang ở Nhà Sinh Viên tại 3 PN kèm số liệu thực hiện các nội dung (loại trừ người đã rời đi).',
      icon: Home,
      iconWrapClass: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
    },
    {
      scope: 'students_plus_dorm',
      title: 'Sinh viên khu vực',
      description: 'Danh sách gộp người đang ở NSV + sinh viên các độ tuổi bên ngoài tại 3 PN kèm số liệu thực hiện các nội dung (không đếm trùng, loại trừ người đã rời đi).',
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

        {/* 3 Clear Export Sections */}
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
              const pdfBusy = busyKey === `${item.scope}_pdf`;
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
                    <button
                      type="button"
                      disabled={isExportDisabled}
                      onClick={() => void handleExportPdf(item.scope, item.title)}
                      className="flex-1 sm:flex-none min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-error hover:brightness-95 px-3.5 text-xs font-semibold text-white disabled:opacity-50 m3-transition whitespace-nowrap"
                    >
                      {pdfBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : (
                        <FileDown className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{pdfBusy ? 'Đang xuất...' : 'PDF'}</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Off-screen A4 Landscape PDF Templates */}
      {report && (
        <div
          style={{
            position: 'fixed',
            left: '-12000px',
            top: 0,
            pointerEvents: 'none',
            zIndex: -1,
            fontFamily: '"Be Vietnam Pro", "Segoe UI", Arial, sans-serif',
            letterSpacing: '0px',
            wordSpacing: 'normal',
            fontKerning: 'normal',
            textRendering: 'geometricPrecision',
          }}
        >
          {/* PAGE 1: SỐ LIỆU THỰC HIỆN CỦA KHU VỰC */}
          <div
            ref={pdfPage1Ref}
            style={{
              width: '1120px',
              background: '#FFFFFF',
              color: '#1C1F1C',
              padding: '26px 32px',
              fontFamily: '"Be Vietnam Pro", "Segoe UI", Arial, sans-serif',
              boxSizing: 'border-box',
              lineHeight: 1.4,
            }}
          >
            <div style={{ borderBottom: '2px solid #4F6D5A', paddingBottom: '12px', marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '20px' }}>
              <div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: '#143220' }}>
                  BÁO CÁO TỔNG HỢP KHU VỰC PHÍA TÂY — SỐ LIỆU THỰC HIỆN CỦA KHU VỰC
                </div>
                <div style={{ fontSize: '11.5px', color: '#4E5650', marginTop: '4px' }}>
                  Gồm 3 phòng nhóm: {report.rooms.map((r) => r.workspaceName).join(' • ')}
                </div>
              </div>
              <div style={{ textAlign: 'right', fontSize: '11px', color: '#4E5650', whiteSpace: 'nowrap' }}>
                <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#4F6D5A' }}>{report.periodLabel}</div>
                <div>Ngày xuất: {formatDateVN(new Date())}</div>
              </div>
            </div>
            {renderAllTablePdf()}
            <div style={{ marginTop: '14px', paddingTop: '8px', borderTop: '1px solid #D7D1C6', display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#4E5650' }}>
              <span>Khu vực Phía Tây — Số liệu thực hiện của khu vực</span>
              <span>{report.periodLabel}</span>
            </div>
          </div>

          {/* PAGE 2: NHÀ SINH VIÊN KHU VỰC */}
          <div
            ref={pdfPage2Ref}
            style={{
              width: '1120px',
              background: '#FFFFFF',
              color: '#1C1F1C',
              padding: '26px 32px',
              fontFamily: '"Be Vietnam Pro", "Segoe UI", Arial, sans-serif',
              boxSizing: 'border-box',
              marginTop: '24px',
              lineHeight: 1.4,
            }}
          >
            <div style={{ borderBottom: '2px solid #1E3A5F', paddingBottom: '12px', marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '20px' }}>
              <div>
                <div style={{ fontSize: '17px', fontWeight: 700, color: '#1E3A5F' }}>
                  BÁO CÁO TỔNG HỢP KHU VỰC PHÍA TÂY — NHÀ SINH VIÊN KHU VỰC
                </div>
                <div style={{ fontSize: '11.5px', color: '#4E5650', marginTop: '4px' }}>
                  Tất cả thành viên đang ở Nhà Sinh Viên tại {report.rooms.map((r) => r.workspaceName).join(' • ')} (loại trừ người đã rời đi)
                </div>
              </div>
              <div style={{ textAlign: 'right', fontSize: '11px', color: '#4E5650', whiteSpace: 'nowrap' }}>
                <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#1E3A5F' }}>{report.periodLabel}</div>
                <div>Ngày xuất: {formatDateVN(new Date())}</div>
              </div>
            </div>
            {renderDormTablePdf()}
            <div style={{ marginTop: '14px', paddingTop: '8px', borderTop: '1px solid #CBD5E1', display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#4E5650' }}>
              <span>Khu vực Phía Tây — Nhà sinh viên khu vực (Trang 1/2: Tổng hợp)</span>
              <span>{report.periodLabel}</span>
            </div>
          </div>

          <DormStudentDetailPdfPage ref={pdfPage2DetailRef} report={report} />

          {/* PAGE 3: SINH VIÊN KHU VỰC */}
          <div
            ref={pdfPage3Ref}
            style={{
              width: '1120px',
              background: '#FFFFFF',
              color: '#1C1F1C',
              padding: '26px 32px',
              fontFamily: '"Be Vietnam Pro", "Segoe UI", Arial, sans-serif',
              boxSizing: 'border-box',
              marginTop: '24px',
              lineHeight: 1.4,
            }}
          >
            <div style={{ borderBottom: '2px solid #7A4E1D', paddingBottom: '12px', marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '20px' }}>
              <div>
                <div style={{ fontSize: '17px', fontWeight: 700, color: '#5C3A14' }}>
                  BÁO CÁO TỔNG HỢP KHU VỰC PHÍA TÂY — SINH VIÊN KHU VỰC
                </div>
                <div style={{ fontSize: '11.5px', color: '#4E5650', marginTop: '4px' }}>
                  Gộp người đang ở NSV + sinh viên các độ tuổi bên ngoài tại {report.rooms.map((r) => r.workspaceName).join(' • ')} (không đếm trùng, loại trừ người đã rời đi)
                </div>
              </div>
              <div style={{ textAlign: 'right', fontSize: '11px', color: '#4E5650', whiteSpace: 'nowrap' }}>
                <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#7A4E1D' }}>{report.periodLabel}</div>
                <div>Ngày xuất: {formatDateVN(new Date())}</div>
              </div>
            </div>
            {renderCombinedTablePdf()}
            <div style={{ marginTop: '14px', paddingTop: '8px', borderTop: '1px solid #CBD5E1', display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#4E5650' }}>
              <span>Khu vực Phía Tây — Sinh viên khu vực (Trang 1/2: Tổng hợp)</span>
              <span>{report.periodLabel}</span>
            </div>
          </div>

          <DormStudentDetailPdfPage ref={pdfPage3DetailRef} report={report} variant="combined" />
        </div>
      )}
    </div>
  );
};
