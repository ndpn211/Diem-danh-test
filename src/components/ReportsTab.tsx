import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  Calendar,
  FileDown,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Home,
  Loader2,
  Lock,
  RefreshCw,
  Share2,
  Target,
  Users,
} from 'lucide-react';
import {
  AttendanceWeekDoc,
  DEFAULT_WORKSPACE_NAMES,
  isInStudentDorm,
  MEETINGS,
  Member,
  TargetYearDoc,
  WorkspaceId,
} from '../types';
import type { AnalyticsMode } from '../utils/statsAnalytics';
import {
  fetchWestRegionData,
  WorkspaceReportSnapshot,
} from '../services/dataService';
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
import {
  buildGroupDetailExportData,
  exportMembersListExcel,
  exportStatsSnapshotExcel,
  exportStudentAttendanceExcel,
  exportTargetsGroupExcel,
  exportTargetsYearExcel,
} from '../utils/reportsBatchExport';
import { computeMonthlyReportSummary } from '../utils/monthlyReportExcel';
import {
  getBaptizedMembersForYear,
  getMonthlyBaptismCounts,
} from '../utils/baptismHistoryExport';
import { BaptismHistoryModal } from './BaptismHistoryModal';
import { GroupChartExportModal } from './GroupChartExportModal';
import { MonthlyReportExportModal } from './MonthlyReportExportModal';
import { TrendSparklineCell } from './TrendSparkline';
import { DormStudentDetailPdfPage } from './DormStudentDetailPdfPage';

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
  attendance: Record<string, AttendanceWeekDoc>;
  targets: Record<number, TargetYearDoc>;
  workspaceNames: Record<WorkspaceId, string>;
  activeWorkspaceId: WorkspaceId;
  workspaceLabel: string;
  workspaceShortName: string;
  workspaceSlug: string;
  canExportWestRegion: boolean;
  onTriggerExport: (action: ReportExportAction) => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const ReportsTab: React.FC<ReportsTabProps> = ({
  defaultYear,
  defaultMonth,
  selectedWeekKey,
  groups,
  members,
  attendance,
  targets,
  workspaceNames,
  activeWorkspaceId,
  workspaceLabel,
  workspaceShortName,
  workspaceSlug,
  canExportWestRegion,
  onTriggerExport,
  onToast,
}) => {
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [baptismModalOpen, setBaptismModalOpen] = useState(false);
  const [chartModalOpen, setChartModalOpen] = useState(false);
  const [chartMode, setChartMode] = useState<AnalyticsMode>('month');

  // West Region 3-room report state
  const [mode, setMode] = useState<WestRegionPeriodMode>('month');
  const [year, setYear] = useState(defaultYear);
  const [month, setMonth] = useState(defaultMonth);
  const [quarter, setQuarter] = useState<1 | 2 | 3 | 4>(() => getQuarterOfMonth(defaultMonth));
  const [snapshots, setSnapshots] = useState<WorkspaceReportSnapshot[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const pdfPage1Ref = useRef<HTMLDivElement | null>(null);
  const pdfPage2Ref = useRef<HTMLDivElement | null>(null);
  const pdfPage2DetailRef = useRef<HTMLDivElement | null>(null);
  const pdfPage3Ref = useRef<HTMLDivElement | null>(null);
  const pdfPage3DetailRef = useRef<HTMLDivElement | null>(null);
  const monthlySummaryPdfRef = useRef<HTMLDivElement | null>(null);
  const baptismYearPdfRef = useRef<HTMLDivElement | null>(null);
  const groupDetailPdfRefs = useRef<(HTMLDivElement | null)[]>([]);

  const groupDetailSections = useMemo(
    () =>
      buildGroupDetailExportData({
        targets,
        members,
        attendance,
        year: defaultYear,
      }),
    [targets, members, attendance, defaultYear]
  );

  const monthlySummary = useMemo(
    () =>
      computeMonthlyReportSummary({
        year: defaultYear,
        month: defaultMonth,
        members,
        attendance,
      }),
    [defaultYear, defaultMonth, members, attendance]
  );

  const baptismYearMembers = useMemo(
    () => getBaptizedMembersForYear(members, defaultYear, 'ALL'),
    [members, defaultYear]
  );

  const baptismMonthlyCounts = useMemo(
    () => getMonthlyBaptismCounts(baptismYearMembers),
    [baptismYearMembers]
  );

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
    if (!canExportWestRegion) return;
    void loadData();
    // Load once on mount or when permission changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canExportWestRegion, activeWorkspaceId]);

  const report = useMemo(() => {
    if (!snapshots) return null;
    return computeWestRegionReport({ snapshots, mode, year, month, quarter });
  }, [snapshots, mode, year, month, quarter]);

  const yearOptions = getAvailableYears();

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

  const handleExportPdf = async (targetScope: WestRegionScope, label: string) => {
    if (!report || busyKey) return;
    setBusyKey(`${targetScope}_pdf`);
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

  const handleItemExcelExport = async (itemStt: number) => {
    if (busyKey) return;
    setBusyKey(`item_${itemStt}_excel`);
    try {
      let savedName = '';
      if (itemStt === 2) {
        savedName = await exportMembersListExcel({
          members,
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
      } else if (itemStt === 5) {
        savedName = await exportStudentAttendanceExcel({
          members,
          attendance,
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

  const handleItemPdfExport = async (itemStt: 1 | 3 | 7) => {
    if (busyKey) return;
    setBusyKey(`item_${itemStt}_pdf`);
    try {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 140)))
      );
      if (itemStt === 7) {
        const pageEls = groupDetailSections
          .map((_, idx) => groupDetailPdfRefs.current[idx])
          .filter((el): el is HTMLDivElement => Boolean(el));
        if (pageEls.length === 0) throw new Error('Không có tổ nào để xuất PDF');
        const fileName = `ChiTietCacToVaMucTieu_${workspaceSlug}_${defaultYear}.pdf`;
        await exportSectionsToPDF(pageEls, fileName, 'portrait');
        onToast(`Đã xuất PDF "${fileName}" (${pageEls.length} trang).`);
        return;
      }
      const refEl = itemStt === 1 ? monthlySummaryPdfRef.current : baptismYearPdfRef.current;
      if (!refEl) throw new Error('Chưa sẵn sàng dữ liệu xuất PDF');
      const mm = String(defaultMonth).padStart(2, '0');
      const fileName =
        itemStt === 1
          ? `BaoCaoThang_${workspaceSlug}_${defaultYear}-${mm}.pdf`
          : `LichSuBapTem_${workspaceSlug}_${defaultYear}.pdf`;
      await exportSectionsToPDF([refEl], fileName);
      onToast(`Đã xuất PDF "${fileName}".`);
    } catch (err) {
      console.error(`Item ${itemStt} pdf export error:`, err);
      onToast('Xuất file PDF không thành công.', 'error');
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

  const canShareFiles =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const workspaceExportItems: Array<{
    stt: number;
    title: string;
    description: string;
    formatBadge: string;
    icon: React.ComponentType<{ className?: string }>;
    iconWrapClass: string;
    actions: React.ReactNode;
  }> = [
    {
      stt: 1,
      title: 'Báo cáo tháng',
      description: `Phiếu thống kê số liệu hàng tháng định dạng .xlsx và PDF A4 cho ${workspaceShortName}.`,
      formatBadge: 'Excel / PDF',
      icon: FileSpreadsheet,
      iconWrapClass: 'bg-m3-secondary-container text-m3-primary',
      actions: (
        <>
          <button
            type="button"
            disabled={Boolean(busyKey)}
            onClick={() => setExcelModalOpen(true)}
            className="flex-1 sm:flex-none min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container px-4 text-xs font-semibold text-m3-on-primary-container hover:brightness-95 disabled:opacity-50 m3-transition whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            disabled={Boolean(busyKey)}
            onClick={() => void handleItemPdfExport(1)}
            className="flex-1 sm:flex-none min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container px-4 text-xs font-semibold text-m3-on-primary-container hover:brightness-95 disabled:opacity-50 m3-transition whitespace-nowrap"
          >
            {busyKey === 'item_1_pdf' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <FileDown className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{busyKey === 'item_1_pdf' ? 'Đang xuất...' : 'PDF'}</span>
          </button>
        </>
      ),
    },
    {
      stt: 2,
      title: 'Danh sách thành viên',
      description: 'Tùy chọn cột/hạng mục đưa vào file, hỗ trợ lọc theo tổ và trạng thái tháng.',
      formatBadge: 'Excel / PDF',
      icon: Users,
      iconWrapClass: 'bg-m3-primary-container text-m3-on-primary-container',
      actions: (
        <>
          <button
            type="button"
            disabled={Boolean(busyKey)}
            onClick={() => void handleItemExcelExport(2)}
            className="flex-1 sm:flex-none min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container px-4 text-xs font-semibold text-m3-on-primary-container hover:brightness-95 disabled:opacity-50 m3-transition whitespace-nowrap"
          >
            {busyKey === 'item_2_excel' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{busyKey === 'item_2_excel' ? 'Đang xuất...' : 'Excel'}</span>
          </button>
          <button
            type="button"
            disabled={Boolean(busyKey)}
            onClick={() => onTriggerExport('members_pdf')}
            className="flex-1 sm:flex-none min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container px-4 text-xs font-semibold text-m3-on-primary-container hover:brightness-95 disabled:opacity-50 m3-transition whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5 shrink-0" />
            <span>PDF</span>
          </button>
        </>
      ),
    },
    {
      stt: 3,
      title: 'Lịch sử Báp-têm theo năm',
      description: 'Lọc theo năm & tổ, tự động thống kê phân bổ từ Tháng 1 → Tháng 12.',
      formatBadge: 'Excel / PDF',
      icon: Calendar,
      iconWrapClass: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
      actions: (
        <>
          <button
            type="button"
            disabled={Boolean(busyKey)}
            onClick={() => setBaptismModalOpen(true)}
            className="flex-1 sm:flex-none min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container px-4 text-xs font-semibold text-m3-on-primary-container hover:brightness-95 disabled:opacity-50 m3-transition whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            disabled={Boolean(busyKey)}
            onClick={() => void handleItemPdfExport(3)}
            className="flex-1 sm:flex-none min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container px-4 text-xs font-semibold text-m3-on-primary-container hover:brightness-95 disabled:opacity-50 m3-transition whitespace-nowrap"
          >
            {busyKey === 'item_3_pdf' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <FileDown className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{busyKey === 'item_3_pdf' ? 'Đang xuất...' : 'PDF'}</span>
          </button>
        </>
      ),
    },
    {
      stt: 4,
      title: 'Báo cáo Thống kê',
      description: 'Chọn kỳ Tuần / Tháng / Năm và các mục (KPI, bảng so sánh, biểu đồ).',
      formatBadge: 'Excel / PDF',
      icon: FileText,
      iconWrapClass: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
      actions: (
        <>
          <button
            type="button"
            disabled={Boolean(busyKey)}
            onClick={() => void handleItemExcelExport(4)}
            className="flex-1 sm:flex-none min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container px-4 text-xs font-semibold text-m3-on-primary-container hover:brightness-95 disabled:opacity-50 m3-transition whitespace-nowrap"
          >
            {busyKey === 'item_4_excel' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{busyKey === 'item_4_excel' ? 'Đang xuất...' : 'Excel'}</span>
          </button>
          <button
            type="button"
            disabled={Boolean(busyKey)}
            onClick={() => onTriggerExport('stats_pdf')}
            className="flex-1 sm:flex-none min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container px-4 text-xs font-semibold text-m3-on-primary-container hover:brightness-95 disabled:opacity-50 m3-transition whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5 shrink-0" />
            <span>PDF</span>
          </button>
        </>
      ),
    },
    {
      stt: 5,
      title: 'Biểu đồ chuyên cần NSV / SV',
      description: 'Chọn kỳ & nhóm đối tượng (NSV, Sinh viên ngoài, hoặc cả 2) để xuất Excel / PDF.',
      formatBadge: 'Excel / PDF',
      icon: BarChart3,
      iconWrapClass: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
      actions: (
        <>
          <button
            type="button"
            disabled={Boolean(busyKey)}
            onClick={() => void handleItemExcelExport(5)}
            className="flex-1 sm:flex-none min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container px-4 text-xs font-semibold text-m3-on-primary-container hover:brightness-95 disabled:opacity-50 m3-transition whitespace-nowrap"
          >
            {busyKey === 'item_5_excel' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{busyKey === 'item_5_excel' ? 'Đang xuất...' : 'Excel'}</span>
          </button>
          <button
            type="button"
            disabled={Boolean(busyKey)}
            onClick={() => setChartModalOpen(true)}
            className="flex-1 sm:flex-none min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container px-4 text-xs font-semibold text-m3-on-primary-container hover:brightness-95 disabled:opacity-50 m3-transition whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5 shrink-0" />
            <span>PDF</span>
          </button>
        </>
      ),
    },
    {
      stt: 6,
      title: `Mục tiêu năm ${defaultYear}`,
      description: `Tổng hợp mục tiêu & thực hiện TB cả phòng nhóm.`,
      formatBadge: 'Excel / PDF',
      icon: Target,
      iconWrapClass: 'bg-m3-primary-container text-m3-on-primary-container',
      actions: (
        <>
          <button
            type="button"
            disabled={Boolean(busyKey)}
            onClick={() => void handleItemExcelExport(6)}
            className="flex-1 sm:flex-none min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container px-4 text-xs font-semibold text-m3-on-primary-container hover:brightness-95 disabled:opacity-50 m3-transition whitespace-nowrap"
          >
            {busyKey === 'item_6_excel' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{busyKey === 'item_6_excel' ? 'Đang xuất...' : 'Excel'}</span>
          </button>
          <button
            type="button"
            disabled={Boolean(busyKey)}
            onClick={() => onTriggerExport('targets_year_pdf')}
            className="flex-1 sm:flex-none min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container px-4 text-xs font-semibold text-m3-on-primary-container hover:brightness-95 disabled:opacity-50 m3-transition whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5 shrink-0" />
            <span>PDF</span>
          </button>
        </>
      ),
    },
    {
      stt: 7,
      title: `Chi tiết các tổ nhỏ và mục tiêu ${defaultYear}`,
      description: 'Xuất danh sách của tất cả các tổ và mục tiêu của mỗi tổ (mỗi tổ 1 trang A4).',
      formatBadge: 'Excel / PDF',
      icon: Target,
      iconWrapClass: 'bg-m3-secondary-container text-m3-on-secondary-container',
      actions: (
        <>
          <button
            type="button"
            disabled={Boolean(busyKey)}
            onClick={() => void handleItemExcelExport(7)}
            className="flex-1 sm:flex-none min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container px-4 text-xs font-semibold text-m3-on-primary-container hover:brightness-95 disabled:opacity-50 m3-transition whitespace-nowrap"
          >
            {busyKey === 'item_7_excel' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{busyKey === 'item_7_excel' ? 'Đang xuất...' : 'Excel'}</span>
          </button>
          <button
            type="button"
            disabled={Boolean(busyKey)}
            onClick={() => void handleItemPdfExport(7)}
            className="flex-1 sm:flex-none min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container px-4 text-xs font-semibold text-m3-on-primary-container hover:brightness-95 disabled:opacity-50 m3-transition whitespace-nowrap"
          >
            {busyKey === 'item_7_pdf' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <FileDown className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{busyKey === 'item_7_pdf' ? 'Đang xuất...' : 'PDF'}</span>
          </button>
        </>
      ),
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
              Tập trung toàn bộ báo cáo PDF &amp; Excel theo số thứ tự (1 → 7).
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
                        {item.formatBadge}
                      </span>
                    </div>
                    <p className="text-[0.6875rem] text-m3-on-surface-variant leading-snug mt-0.5">
                      {item.description}
                    </p>
                  </div>
                </div>

                <div className="flex items-center flex-wrap gap-2 shrink-0 w-full sm:w-auto">
                  {item.actions}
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
        <div className="px-3.5 sm:px-5 py-3 border-b border-m3-outline-variant/50 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-2xl bg-m3-primary-container text-m3-on-primary-container flex items-center justify-center shrink-0">
              <Building2 className="w-4.5 h-4.5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-m3-on-surface leading-tight truncate">
                Báo cáo 3 Phòng Nhóm
              </h2>
              <p className="text-[0.6875rem] text-m3-on-variant mt-0.5 truncate">
                Tân Phú · Phú Thạnh · Tân Vĩnh Lộc (8 → 10)
              </p>
            </div>
          </div>

          {canExportWestRegion && (
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadData()}
              className="min-h-[32px] inline-flex items-center gap-1.5 rounded-full bg-m3-surface-high hover:bg-m3-surface-highest px-3 text-[0.6875rem] font-semibold text-m3-on-surface disabled:opacity-60 m3-transition whitespace-nowrap shrink-0"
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
            {/* Period Selector (compact 1-row on mobile) */}
            <div className="flex items-center gap-1.5 sm:gap-2 flex-nowrap overflow-x-auto no-scrollbar">
              <div className="inline-flex p-0.5 rounded-full bg-m3-surface gap-0.5 shrink-0">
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
                    className={`min-h-[30px] rounded-full px-2.5 sm:px-3.5 text-[0.6875rem] sm:text-xs font-semibold transition-colors whitespace-nowrap ${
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
                  aria-label="Chọn tháng"
                  className="min-h-[32px] shrink-0 rounded-full bg-m3-surface-high px-2.5 sm:px-3 text-[0.6875rem] sm:text-xs font-semibold text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                    <option key={m} value={m}>
                      T{m}
                    </option>
                  ))}
                </select>
              )}

              {mode === 'quarter' && (
                <select
                  value={quarter}
                  onChange={(e) => setQuarter(Number(e.target.value) as 1 | 2 | 3 | 4)}
                  aria-label="Chọn quý"
                  className="min-h-[32px] shrink-0 rounded-full bg-m3-surface-high px-2.5 sm:px-3 text-[0.6875rem] sm:text-xs font-semibold text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
                >
                  <option value={1}>Q1 (T1–T3)</option>
                  <option value={2}>Q2 (T4–T6)</option>
                  <option value={3}>Q3 (T7–T9)</option>
                  <option value={4}>Q4 (T10–T12)</option>
                </select>
              )}

              <select
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                aria-label="Chọn năm"
                className="min-h-[32px] shrink-0 rounded-full bg-m3-surface-high px-2.5 sm:px-3 text-[0.6875rem] sm:text-xs font-semibold text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40 tabular-nums"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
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
                  const pdfBusy = busyKey === `${item.scope}_pdf`;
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
                              Excel / PDF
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
                          onClick={() => void handleExportExcel(item.scope, item.title)}
                          className="flex-1 sm:flex-none min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container hover:brightness-95 px-4 text-xs font-semibold text-m3-on-primary-container disabled:opacity-50 m3-transition whitespace-nowrap"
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
                          className="flex-1 sm:flex-none min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary-container hover:brightness-95 px-4 text-xs font-semibold text-m3-on-primary-container disabled:opacity-50 m3-transition whitespace-nowrap"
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

      {/* STT 5: Group Chart PNG / PDF Export Modal */}
      <GroupChartExportModal
        open={chartModalOpen}
        onClose={() => setChartModalOpen(false)}
        mode={chartMode}
        selectedWeekKey={selectedWeekKey}
        selectedYear={defaultYear}
        selectedMonth={defaultMonth}
        members={members}
        attendance={attendance}
        workspaceLabel={workspaceLabel}
        workspaceSlug={workspaceSlug}
        onToast={onToast}
      />

      {/* Off-screen A4 Landscape PDF Templates for 3-Room Reports */}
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

      {/* Off-screen A4 Landscape PDF Templates for Item 1 (Báo cáo tháng) & Item 3 (Lịch sử Báp-têm) */}
      <div
        aria-hidden="true"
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
        {/* Item 1 PDF: Monthly Summary */}
        <div
          ref={monthlySummaryPdfRef}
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
              <div style={{ fontSize: '18px', fontWeight: 700, color: '#143220', wordBreak: 'break-word' }}>
                BÁO CÁO THỐNG KÊ THÁNG {defaultMonth}/{defaultYear} — {workspaceLabel.toUpperCase()}
              </div>
              <div style={{ fontSize: '11.5px', color: '#4E5650', marginTop: '4px' }}>
                Thành viên chính thức: {monthlySummary.currentActiveMembers} · Tuần có số liệu: {monthlySummary.recordedWeeksCount}/{monthlySummary.weeks.length} · Báp-têm mới: {monthlySummary.baptizedMembers.length}
              </div>
            </div>
            <div style={{ textAlign: 'right', fontSize: '11px', color: '#4E5650', whiteSpace: 'nowrap' }}>
              <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#4F6D5A' }}>Tháng {defaultMonth}/{defaultYear}</div>
              <div>Ngày xuất: {formatDateVN(new Date())}</div>
            </div>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px' }}>
            <thead>
              <tr style={{ background: '#4F6D5A', color: '#FFFFFF', breakInside: 'avoid', pageBreakInside: 'avoid' }}>
                <th style={{ padding: '8px 10px', textAlign: 'center', border: '1px solid #D7D1C6', width: '50px' }}>STT</th>
                <th style={{ padding: '8px 10px', textAlign: 'left', border: '1px solid #D7D1C6' }}>Hạng mục</th>
                {monthlySummary.weeks.map((w, idx) => (
                  <th key={w.weekKey} style={{ padding: '8px 10px', textAlign: 'center', border: '1px solid #D7D1C6', whiteSpace: 'normal', wordBreak: 'break-word' }}>
                    <div>Tuần {idx + 1}</div>
                    <div style={{ fontSize: '9.5px', fontWeight: 400, opacity: 0.9 }}>{formatDateVN(w.startDate)}</div>
                  </th>
                ))}
                <th style={{ padding: '8px 10px', textAlign: 'center', border: '1px solid #D7D1C6', background: '#395142', width: '100px' }}>TB tháng</th>
              </tr>
            </thead>
            <tbody style={{ fontVariantNumeric: 'tabular-nums' }}>
              {MEETINGS.map((mt, idx) => {
                const counts = monthlySummary.weeklyCounts[mt.key] ?? [];
                const avg = monthlySummary.averages[mt.key] ?? 0;
                return (
                  <tr
                    key={mt.key}
                    style={{
                      background: idx % 2 === 1 ? '#F7F5F0' : '#FFFFFF',
                      breakInside: 'avoid',
                      pageBreakInside: 'avoid',
                    }}
                  >
                    <td style={{ padding: '7px 10px', textAlign: 'center', border: '1px solid #D7D1C6', fontWeight: 600 }}>{idx + 1}</td>
                    <td style={{ padding: '7px 10px', border: '1px solid #D7D1C6', fontWeight: 600, whiteSpace: 'normal', wordBreak: 'break-word' }}>{mt.label}</td>
                    {monthlySummary.weeks.map((w, wIdx) => (
                      <td key={w.weekKey} style={{ padding: '7px 10px', textAlign: 'center', border: '1px solid #D7D1C6' }}>
                        {counts[wIdx] === null || counts[wIdx] === undefined ? '—' : counts[wIdx]}
                      </td>
                    ))}
                    <td style={{ padding: '7px 10px', textAlign: 'center', border: '1px solid #D7D1C6', fontWeight: 700, background: '#E9F2EC', color: '#143220' }}>
                      {avg}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div style={{ marginTop: '14px', paddingTop: '8px', borderTop: '1px solid #D7D1C6', display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#4E5650' }}>
            <span>{workspaceLabel} — Báo cáo tháng {defaultMonth}/{defaultYear}</span>
            <span>Không tính Thành viên phụ vào báo cáo Hội Thánh</span>
          </div>
        </div>

        {/* Item 3 PDF: Baptism History by Year */}
        <div
          ref={baptismYearPdfRef}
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
          <div style={{ borderBottom: '2px solid #0369A1', paddingBottom: '12px', marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '20px' }}>
            <div>
              <div style={{ fontSize: '18px', fontWeight: 700, color: '#0C4A6E', wordBreak: 'break-word' }}>
                LỊCH SỬ BÁP-TÊM NĂM {defaultYear} — {workspaceLabel.toUpperCase()}
              </div>
              <div style={{ fontSize: '11.5px', color: '#4E5650', marginTop: '4px' }}>
                Phân bổ từ Tháng 1 → Tháng 12 · Tổng số: {baptismYearMembers.length} người
              </div>
            </div>
            <div style={{ textAlign: 'right', fontSize: '11px', color: '#4E5650', whiteSpace: 'nowrap' }}>
              <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#0369A1' }}>Năm {defaultYear}</div>
              <div>Ngày xuất: {formatDateVN(new Date())}</div>
            </div>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px', marginBottom: '16px' }}>
            <thead>
              <tr style={{ background: '#0369A1', color: '#FFFFFF', breakInside: 'avoid', pageBreakInside: 'avoid' }}>
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <th key={m} style={{ padding: '7px 6px', textAlign: 'center', border: '1px solid #CBD5E1' }}>T{m}</th>
                ))}
                <th style={{ padding: '7px 8px', textAlign: 'center', border: '1px solid #CBD5E1', background: '#075985' }}>Tổng</th>
              </tr>
            </thead>
            <tbody style={{ fontVariantNumeric: 'tabular-nums' }}>
              <tr style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}>
                {Array.from({ length: 12 }, (_, i) => (
                  <td key={i} style={{ padding: '8px 6px', textAlign: 'center', border: '1px solid #CBD5E1', fontWeight: baptismMonthlyCounts[i] > 0 ? 700 : 400, color: baptismMonthlyCounts[i] > 0 ? '#0C4A6E' : '#94A3B8' }}>
                    {baptismMonthlyCounts[i] ?? 0}
                  </td>
                ))}
                <td style={{ padding: '8px 8px', textAlign: 'center', border: '1px solid #CBD5E1', fontWeight: 700, background: '#E0F2FE', color: '#0C4A6E' }}>
                  {baptismYearMembers.length}
                </td>
              </tr>
            </tbody>
          </table>

          {baptismYearMembers.length === 0 ? (
            <div style={{ padding: '18px', border: '1px dashed #CBD5E1', borderRadius: '10px', textAlign: 'center', fontSize: '12px', color: '#64748B' }}>
              Chưa có dữ liệu Báp-têm trong năm {defaultYear}.
            </div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
              <thead>
                <tr style={{ background: '#E0F2FE', color: '#0C4A6E', breakInside: 'avoid', pageBreakInside: 'avoid' }}>
                  <th style={{ padding: '6px 8px', textAlign: 'center', border: '1px solid #CBD5E1', width: '48px' }}>STT</th>
                  <th style={{ padding: '6px 10px', textAlign: 'left', border: '1px solid #CBD5E1' }}>Họ và tên</th>
                  <th style={{ padding: '6px 8px', textAlign: 'center', border: '1px solid #CBD5E1' }}>Tổ</th>
                  <th style={{ padding: '6px 8px', textAlign: 'center', border: '1px solid #CBD5E1' }}>Phân loại</th>
                  <th style={{ padding: '6px 10px', textAlign: 'center', border: '1px solid #CBD5E1' }}>Ngày Báp-têm</th>
                </tr>
              </thead>
              <tbody>
                {baptismYearMembers.map((entry, idx) => (
                  <tr
                    key={entry.member.id}
                    style={{
                      background: idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF',
                      breakInside: 'avoid',
                      pageBreakInside: 'avoid',
                    }}
                  >
                    <td style={{ padding: '6px 8px', textAlign: 'center', border: '1px solid #CBD5E1' }}>{idx + 1}</td>
                    <td style={{ padding: '6px 10px', border: '1px solid #CBD5E1', fontWeight: 600, whiteSpace: 'normal', wordBreak: 'break-word' }}>{entry.member.fullName}</td>
                    <td style={{ padding: '6px 8px', textAlign: 'center', border: '1px solid #CBD5E1' }}>{entry.member.group}</td>
                    <td style={{ padding: '6px 8px', textAlign: 'center', border: '1px solid #CBD5E1' }}>{entry.member.category}</td>
                    <td style={{ padding: '6px 10px', textAlign: 'center', border: '1px solid #CBD5E1', fontVariantNumeric: 'tabular-nums' }}>{entry.dateIso ? formatDateVN(entry.dateIso) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <div style={{ marginTop: '14px', paddingTop: '8px', borderTop: '1px solid #CBD5E1', display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#4E5650' }}>
            <span>{workspaceLabel} — Lịch sử Báp-têm năm {defaultYear}</span>
            <span>Trang 1/1</span>
          </div>
        </div>

        {/* Item 7 PDF: One dedicated A4 portrait page per group */}
        {groupDetailSections.map((sec, gIdx) => (
          <div
            key={sec.groupName}
            ref={(el) => {
              groupDetailPdfRefs.current[gIdx] = el;
            }}
            style={{
              width: '794px',
              background: '#FFFFFF',
              color: '#1C1F1C',
              padding: '26px 30px',
              fontFamily: '"Be Vietnam Pro", "Segoe UI", Arial, sans-serif',
              boxSizing: 'border-box',
              marginTop: '24px',
              lineHeight: 1.38,
              breakBefore: 'page',
              pageBreakBefore: 'always',
            }}
          >
            {/* Group Header */}
            <div style={{ borderBottom: '2px solid #4F6D5A', paddingBottom: '10px', marginBottom: '14px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '16px' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '17px', fontWeight: 700, color: '#143220', whiteSpace: 'normal', wordBreak: 'break-word' }}>
                  CHI TIẾT {sec.groupName.toUpperCase()} — {workspaceLabel.toUpperCase()}
                </div>
                <div style={{ fontSize: '11px', color: '#4E5650', marginTop: '3px' }}>
                  Thành viên chính thức: {sec.members.length} người · NSV: {sec.nsvCount} · Kỳ báo cáo: Năm {defaultYear}
                </div>
              </div>
              <div style={{ textAlign: 'right', fontSize: '10.5px', color: '#4E5650', whiteSpace: 'nowrap', flexShrink: 0 }}>
                <div style={{ fontWeight: 700, fontSize: '12.5px', color: '#4F6D5A' }}>{sec.groupName}</div>
                <div>Ngày xuất: {formatDateVN(new Date())}</div>
              </div>
            </div>

            {/* Table I: Targets & Performance */}
            <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#143220', marginBottom: '6px' }}>
              I. Mục tiêu &amp; thực hiện — {sec.groupName} (Năm {defaultYear})
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10.5px', marginBottom: '14px' }}>
              <thead>
                <tr style={{ background: '#4F6D5A', color: '#FFFFFF', breakInside: 'avoid', pageBreakInside: 'avoid' }}>
                  <th style={{ padding: '6px 6px', textAlign: 'center', border: '1px solid #D7D1C6', width: '38px' }}>STT</th>
                  <th style={{ padding: '6px 8px', textAlign: 'left', border: '1px solid #D7D1C6' }}>Hạng mục</th>
                  <th style={{ padding: '6px 6px', textAlign: 'center', border: '1px solid #D7D1C6', width: '68px' }}>MT Tuần</th>
                  <th style={{ padding: '6px 6px', textAlign: 'center', border: '1px solid #D7D1C6', width: '68px' }}>MT Tháng</th>
                  <th style={{ padding: '6px 6px', textAlign: 'center', border: '1px solid #D7D1C6', width: '68px' }}>MT Năm</th>
                  <th style={{ padding: '6px 6px', textAlign: 'center', border: '1px solid #D7D1C6', width: '76px' }}>TB/tháng</th>
                  <th style={{ padding: '6px 6px', textAlign: 'center', border: '1px solid #D7D1C6', width: '72px' }}>Đạt (%)</th>
                </tr>
              </thead>
              <tbody style={{ fontVariantNumeric: 'tabular-nums' }}>
                {sec.targetRows.map((tr, idx) => (
                  <tr
                    key={tr.metricKey}
                    style={{
                      background: idx % 2 === 1 ? '#F7F5F0' : '#FFFFFF',
                      breakInside: 'avoid',
                      pageBreakInside: 'avoid',
                    }}
                  >
                    <td style={{ padding: '5px 6px', textAlign: 'center', border: '1px solid #D7D1C6' }}>{idx + 1}</td>
                    <td style={{ padding: '5px 8px', border: '1px solid #D7D1C6', fontWeight: 600, whiteSpace: 'normal', wordBreak: 'break-word' }}>{tr.label}</td>
                    <td style={{ padding: '5px 6px', textAlign: 'center', border: '1px solid #D7D1C6' }}>{tr.weeklyTarget}</td>
                    <td style={{ padding: '5px 6px', textAlign: 'center', border: '1px solid #D7D1C6', fontWeight: 600 }}>{tr.monthlyTarget}</td>
                    <td style={{ padding: '5px 6px', textAlign: 'center', border: '1px solid #D7D1C6' }}>{tr.annualTarget}</td>
                    <td style={{ padding: '5px 6px', textAlign: 'center', border: '1px solid #D7D1C6', fontWeight: 600, color: '#143220' }}>{tr.actualMonthlyAvg}</td>
                    <td
                      style={{
                        padding: '5px 6px',
                        textAlign: 'center',
                        border: '1px solid #D7D1C6',
                        fontWeight: 700,
                        color:
                          tr.monthlyPercent === null
                            ? '#94A3B8'
                            : tr.monthlyPercent >= 100
                              ? '#166534'
                              : tr.monthlyPercent >= 75
                                ? '#92400E'
                                : '#991B1B',
                      }}
                    >
                      {tr.monthlyPercent !== null ? `${tr.monthlyPercent}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Table II: Group Member List */}
            <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#143220', marginBottom: '6px' }}>
              II. Danh sách thành viên — {sec.groupName} ({sec.members.length} người)
            </div>
            {sec.members.length === 0 ? (
              <div style={{ padding: '14px', border: '1px dashed #CBD5E1', borderRadius: '8px', textAlign: 'center', fontSize: '11px', color: '#64748B' }}>
                Chưa có thành viên chính thức trong tổ này.
              </div>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10.2px' }}>
                <thead>
                  <tr style={{ background: '#E7E2D9', color: '#1C1F1C', breakInside: 'avoid', pageBreakInside: 'avoid' }}>
                    <th style={{ padding: '5px 6px', textAlign: 'center', border: '1px solid #D7D1C6', width: '36px' }}>STT</th>
                    <th style={{ padding: '5px 8px', textAlign: 'left', border: '1px solid #D7D1C6' }}>Họ và tên</th>
                    <th style={{ padding: '5px 6px', textAlign: 'center', border: '1px solid #D7D1C6', width: '100px' }}>Phân loại</th>
                    <th style={{ padding: '5px 6px', textAlign: 'center', border: '1px solid #D7D1C6', width: '50px' }}>NSV</th>
                    <th style={{ padding: '5px 6px', textAlign: 'center', border: '1px solid #D7D1C6', width: '88px' }}>Báp-têm</th>
                    <th style={{ padding: '5px 8px', textAlign: 'left', border: '1px solid #D7D1C6', width: '130px' }}>Ghi chú</th>
                  </tr>
                </thead>
                <tbody>
                  {sec.members.map((m, idx) => (
                    <tr
                      key={m.id}
                      style={{
                        background: idx % 2 === 1 ? '#F7F5F0' : '#FFFFFF',
                        breakInside: 'avoid',
                        pageBreakInside: 'avoid',
                      }}
                    >
                      <td style={{ padding: '4.5px 6px', textAlign: 'center', border: '1px solid #D7D1C6', fontVariantNumeric: 'tabular-nums' }}>{idx + 1}</td>
                      <td style={{ padding: '4.5px 8px', border: '1px solid #D7D1C6', fontWeight: 600, whiteSpace: 'normal', wordBreak: 'break-word' }}>{m.fullName}</td>
                      <td style={{ padding: '4.5px 6px', textAlign: 'center', border: '1px solid #D7D1C6', whiteSpace: 'normal', wordBreak: 'break-word' }}>{m.category || '—'}</td>
                      <td style={{ padding: '4.5px 6px', textAlign: 'center', border: '1px solid #D7D1C6', fontWeight: isInStudentDorm(m) ? 700 : 400, color: isInStudentDorm(m) ? '#0369A1' : '#94A3B8' }}>
                        {isInStudentDorm(m) ? 'NSV' : ''}
                      </td>
                      <td style={{ padding: '4.5px 6px', textAlign: 'center', border: '1px solid #D7D1C6', fontVariantNumeric: 'tabular-nums' }}>
                        {m.baptismDate ? formatDateVN(m.baptismDate) : '—'}
                      </td>
                      <td style={{ padding: '4.5px 8px', border: '1px solid #D7D1C6', whiteSpace: 'normal', wordBreak: 'break-word', color: '#4E5650' }}>
                        {m.note || ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <div style={{ marginTop: '14px', paddingTop: '8px', borderTop: '1px solid #D7D1C6', display: 'flex', justifyContent: 'space-between', fontSize: '9.5px', color: '#4E5650' }}>
              <span>{workspaceLabel} — {sec.groupName} · Không tính Thành viên phụ</span>
              <span>Trang {gIdx + 1}/{groupDetailSections.length}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
