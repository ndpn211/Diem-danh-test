import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  FileDown,
  FileSpreadsheet,
  GraduationCap,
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
  isExcludedInactiveGroup,
  MEETINGS,
  Member,
  TargetYearDoc,
  WorkspaceId,
} from '../types';
import { formatDateVN, getQuarterOfMonth } from '../utils/dates';
import { exportSectionsToPDF } from '../utils/export';
import { exportMembersListToPDF } from '../utils/memberPdfExport';
import {
  computeWestRegionReport,
  exportWestRegionExcel,
  isStudentMember,
  STUDENT_CATEGORIES,
  WestRegionPeriodMode,
  WestRegionScope,
} from '../utils/westRegionReport';
import { useBackButton } from '../hooks/useBackButton';
import { TrendSparklineCell } from './TrendSparkline';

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
  const [scope, setScope] = useState<WestRegionScope>('all');
  const [year, setYear] = useState(defaultYear);

  useBackButton(open, onClose);
  const [month, setMonth] = useState(defaultMonth);
  const [quarter, setQuarter] = useState<1 | 2 | 3 | 4>(() => getQuarterOfMonth(defaultMonth));
  const [snapshots, setSnapshots] = useState<WorkspaceReportSnapshot[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingSvList, setExportingSvList] = useState(false);

  const pdfPage1Ref = useRef<HTMLDivElement | null>(null);
  const pdfPage2Ref = useRef<HTMLDivElement | null>(null);
  const pdfPage3Ref = useRef<HTMLDivElement | null>(null);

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

  const handleExportExcel = async () => {
    if (!report || exportingExcel) return;
    setExportingExcel(true);
    try {
      const savedName = await exportWestRegionExcel(report);
      onToast(`Đã xuất Excel "${savedName}" (7 sheet: Số tổng, Nhà SV, SV ngoài + NSV & chi tiết 3 PN).`);
    } catch (err) {
      console.error('West region excel export error:', err);
      onToast('Xuất file Excel tổng hợp không thành công.', 'error');
    } finally {
      setExportingExcel(false);
    }
  };

  const handleExportPdf = async () => {
    if (!report || exportingPdf) return;
    setExportingPdf(true);
    try {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 160)))
      );
      const isCombinedScope = scope === 'students_plus_dorm';
      const pages = isCombinedScope
        ? [pdfPage3Ref.current].filter((el): el is HTMLDivElement => el !== null)
        : [pdfPage1Ref.current, pdfPage2Ref.current, pdfPage3Ref.current].filter(
            (el): el is HTMLDivElement => el !== null
          );
      if (pages.length === 0) {
        throw new Error('Chưa sẵn sàng dữ liệu xuất PDF');
      }
      const fileName = isCombinedScope
        ? `BaoCao_SV_Ngoai_Va_NSV_${report.filePeriodSlug}.pdf`
        : `BaoCao_KhuVucPhiaTay_${report.filePeriodSlug}.pdf`;
      await exportSectionsToPDF(pages, fileName);
      onToast(
        isCombinedScope
          ? `Đã xuất PDF "${fileName}" (Báo cáo tổng hợp - SV ở ngoài + NSV).`
          : `Đã xuất PDF "${fileName}" (3 trang A4 ngang: Số tổng, Nhà SV & SV ngoài + NSV).`
      );
    } catch (err) {
      console.error('West region pdf export error:', err);
      onToast('Xuất file PDF tổng hợp không thành công.', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportStudentsListPdf = async () => {
    if (!snapshots || exportingSvList) return;
    setExportingSvList(true);
    try {
      const allStudents: Member[] = [];
      const mergedAttendance: Record<string, AttendanceWeekDoc> = {};

      for (const snap of snapshots) {
        const roomShort = snap.workspaceName.replace(/^PN\s+/i, '').trim() || snap.workspaceName;
        const studentIdMap = new Map<string, string>();

        for (const m of snap.members) {
          if (m.isActive === false) continue;
          if (isExcludedInactiveGroup(m.group)) continue;
          if (!isStudentMember(m)) continue;
          const prefixedId = `${snap.workspaceId}_${m.id}`;
          studentIdMap.set(m.id, prefixedId);
          allStudents.push({
            ...m,
            id: prefixedId,
            group: m.group ? `${roomShort} · ${m.group}` : roomShort,
            category: (m.category || '').trim().toUpperCase() as Member['category'],
          });
        }

        // Merge attendance records for this room's students using prefixed IDs (zero cross-room collisions)
        Object.entries(snap.attendance || {}).forEach(([weekKey, weekDoc]) => {
          if (!weekDoc || !weekDoc.records) return;
          Object.entries(weekDoc.records).forEach(([rawMemberId, mask]) => {
            const prefixedId = studentIdMap.get(rawMemberId);
            if (!prefixedId) return;
            const cleanMask = Number(mask) || 0;
            if (cleanMask <= 0) return;
            if (!mergedAttendance[weekKey]) {
              mergedAttendance[weekKey] = {
                weekKey: weekDoc.weekKey || weekKey,
                year: weekDoc.year,
                month: weekDoc.month,
                records: {},
              };
            }
            mergedAttendance[weekKey].records[prefixedId] = cleanMask;
          });
        });
      }

      if (allStudents.length === 0) {
        onToast('Chưa có sinh viên (SV1–SV6) nào đang sinh hoạt trong 3 phòng nhóm.', 'info');
        return;
      }

      const result = await exportMembersListToPDF({
        members: allStudents,
        selectedCategories: [...STUDENT_CATEGORIES],
        allCategories: [...STUDENT_CATEGORIES],
        groupFilterLabel: '3 phòng nhóm (KV Phía Tây)',
        groupBy: 'category',
        mode: 'download',
        monthlyStats: {
          enabled: true,
          year,
          month,
          meetingKeys: MEETINGS.map((mt) => mt.key),
          displayMode: 'count',
          attendance: mergedAttendance,
        },
        workspaceLabel: 'KV Phía Tây — Sinh viên (SV1–SV6)',
        workspaceSlug: 'SV1-SV6_KVPhiaTay',
      });

      if (result === 'downloaded' || result === 'shared') {
        onToast(
          `Đã xuất PDF danh sách ${allStudents.length} sinh viên (SV1–SV6) kèm tình trạng sinh hoạt T${month}/${year}.`
        );
      }
    } catch (err) {
      console.error('West region students list PDF export error:', err);
      onToast('Không thể xuất PDF danh sách sinh viên SV1–SV6.', 'error');
    } finally {
      setExportingSvList(false);
    }
  };

  const yearOptions = Array.from(
    new Set([defaultYear - 1, defaultYear, defaultYear + 1, 2026, 2027])
  ).sort();

  const renderAllTable = (isPdf = false) => {
    if (!report) return null;
    const cellBorder = isPdf ? '1px solid #D7D1C6' : undefined;
    const pad = isPdf ? '6px 10px' : '8px 12px';

    return (
      <table
        className={isPdf ? undefined : 'w-full text-xs sm:text-sm border-collapse min-w-[640px]'}
        style={isPdf ? { width: '100%', borderCollapse: 'collapse', fontSize: '11px' } : undefined}
      >
        <thead>
          <tr
            className={isPdf ? undefined : 'bg-m3-primary text-m3-on-primary'}
            style={isPdf ? { background: '#4F6D5A', color: '#FFFFFF' } : undefined}
          >
            <th
              className={isPdf ? undefined : 'px-4 py-2.5 text-left font-semibold'}
              style={isPdf ? { padding: '8px 10px', textAlign: 'left', border: cellBorder } : undefined}
            >
              Hạng mục
            </th>
            {report.rooms.map((r) => (
              <th
                key={r.workspaceId}
                className={isPdf ? undefined : 'px-3 py-2.5 text-right font-semibold whitespace-nowrap'}
                style={isPdf ? { padding: '8px 10px', textAlign: 'right', border: cellBorder } : undefined}
              >
                {r.workspaceName}
              </th>
            ))}
            <th
              className={isPdf ? undefined : 'px-4 py-2.5 text-right font-bold whitespace-nowrap bg-m3-primary-hover'}
              style={isPdf ? { padding: '8px 10px', textAlign: 'right', border: cellBorder, background: '#395142' } : undefined}
            >
              Tổng KV Phía Tây
            </th>
            <th
              className={isPdf ? undefined : 'px-3 py-2.5 text-center font-semibold whitespace-nowrap min-w-[96px]'}
              style={isPdf ? { padding: '8px 10px', textAlign: 'center', border: cellBorder, width: '92px' } : undefined}
            >
              Xu hướng
            </th>
          </tr>
        </thead>
        <tbody
          className={isPdf ? undefined : 'divide-y divide-m3-outline-variant/40 tabular-nums'}
          style={isPdf ? { fontVariantNumeric: 'tabular-nums' } : undefined}
        >
          <tr
            className={isPdf ? undefined : 'bg-m3-secondary-container/35 font-semibold'}
            style={isPdf ? { background: '#EFE0D1', fontWeight: 700 } : undefined}
          >
            <td style={isPdf ? { padding: pad, border: cellBorder } : undefined} className={isPdf ? undefined : 'px-4 py-2 text-m3-on-surface'}>
              Thành viên đang sinh hoạt
            </td>
            {report.rooms.map((r) => (
              <td key={r.workspaceId} style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder } : undefined} className={isPdf ? undefined : 'px-3 py-2 text-right'}>
                {r.activeMembers}
              </td>
            ))}
            <td style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder } : undefined} className={isPdf ? undefined : 'px-4 py-2 text-right font-bold text-m3-primary'}>
              {report.combined.activeMembers}
            </td>
            <td style={isPdf ? { padding: pad, textAlign: 'center', border: cellBorder, color: '#6B7280' } : undefined} className={isPdf ? undefined : 'px-3 py-2 text-center text-m3-on-surface-variant'}>
              —
            </td>
          </tr>
          <tr>
            <td style={isPdf ? { padding: pad, border: cellBorder } : undefined} className={isPdf ? undefined : 'px-4 py-1.5 text-m3-on-surface-variant'}>
              Tổng hồ sơ (gồm tạm ngưng)
            </td>
            {report.rooms.map((r) => (
              <td key={r.workspaceId} style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder } : undefined} className={isPdf ? undefined : 'px-3 py-1.5 text-right'}>
                {r.totalMembers}
              </td>
            ))}
            <td style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder, fontWeight: 600 } : undefined} className={isPdf ? undefined : 'px-4 py-1.5 text-right font-semibold'}>
              {report.combined.totalMembers}
            </td>
            <td style={isPdf ? { padding: pad, textAlign: 'center', border: cellBorder, color: '#6B7280' } : undefined} className={isPdf ? undefined : 'px-3 py-1.5 text-center text-m3-on-surface-variant'}>
              —
            </td>
          </tr>
          <tr>
            <td style={isPdf ? { padding: pad, border: cellBorder } : undefined} className={isPdf ? undefined : 'px-4 py-1.5 text-m3-on-surface-variant'}>
              Báp-têm mới ({report.periodLabel})
            </td>
            {report.rooms.map((r) => (
              <td key={r.workspaceId} style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder } : undefined} className={isPdf ? undefined : 'px-3 py-1.5 text-right'}>
                {r.baptismsInPeriod}
              </td>
            ))}
            <td style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder, fontWeight: 600 } : undefined} className={isPdf ? undefined : 'px-4 py-1.5 text-right font-semibold'}>
              {report.combined.baptismsInPeriod}
            </td>
            <td style={isPdf ? { padding: pad, textAlign: 'center', border: cellBorder, color: '#6B7280' } : undefined} className={isPdf ? undefined : 'px-3 py-1.5 text-center text-m3-on-surface-variant'}>
              —
            </td>
          </tr>
          <tr>
            <td style={isPdf ? { padding: pad, border: cellBorder } : undefined} className={isPdf ? undefined : 'px-4 py-1.5 text-m3-on-surface-variant'}>
              Số tuần có dữ liệu điểm danh
            </td>
            {report.rooms.map((r) => (
              <td key={r.workspaceId} style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder } : undefined} className={isPdf ? undefined : 'px-3 py-1.5 text-right'}>
                {r.weeksWithData}/{r.totalWeeksInPeriod}
              </td>
            ))}
            <td style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder } : undefined} className={isPdf ? undefined : 'px-4 py-1.5 text-right text-m3-on-surface-variant'}>
              —
            </td>
            <td style={isPdf ? { padding: pad, textAlign: 'center', border: cellBorder, color: '#6B7280' } : undefined} className={isPdf ? undefined : 'px-3 py-1.5 text-center text-m3-on-surface-variant'}>
              —
            </td>
          </tr>

          <tr
            className={isPdf ? undefined : 'bg-m3-surface-high/60'}
            style={isPdf ? { background: '#E7E2D9', fontWeight: 700 } : undefined}
          >
            <td
              colSpan={3 + report.rooms.length}
              style={isPdf ? { padding: '5px 10px', border: cellBorder } : undefined}
              className={isPdf ? undefined : 'px-4 py-1.5 text-[0.65rem] font-semibold text-m3-on-surface-variant'}
            >
              Trung bình / tuần (TB) &amp; Tổng lượt cộng dồn (7 buổi nhóm)
            </td>
          </tr>

          {MEETINGS.map((mt) => (
            <tr key={mt.key}>
              <td style={isPdf ? { padding: pad, border: cellBorder } : undefined} className={isPdf ? undefined : 'px-4 py-1.5 text-m3-on-surface'}>
                {mt.label}
              </td>
              {report.rooms.map((r) => (
                <td key={r.workspaceId} style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder } : undefined} className={isPdf ? undefined : 'px-3 py-1.5 text-right'}>
                  <span style={isPdf ? { fontWeight: 600 } : undefined} className={isPdf ? undefined : 'font-semibold'}>
                    {r.meetingAverages[mt.key]}
                  </span>
                  <span style={isPdf ? { color: '#64748B', fontSize: '9.5px' } : undefined} className={isPdf ? undefined : 'text-[0.65rem] text-m3-on-surface-variant'}>
                    {` (${r.meetingTotals[mt.key]} lượt)`}
                  </span>
                </td>
              ))}
              <td
                style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder, fontWeight: 700, background: '#D3E6D8' } : undefined}
                className={isPdf ? undefined : 'px-4 py-1.5 text-right font-bold text-m3-primary'}
              >
                <span>{report.combined.meetingAverages[mt.key]}</span>
                <span style={isPdf ? { color: '#374151', fontSize: '9.5px', fontWeight: 500 } : undefined} className={isPdf ? undefined : 'text-[0.65rem] font-normal text-m3-on-surface-variant'}>
                  {` (${report.combined.meetingTotals[mt.key]})`}
                </span>
              </td>
              <td
                style={isPdf ? { padding: pad, textAlign: 'center', border: cellBorder } : undefined}
                className={isPdf ? undefined : 'px-2.5 py-1.5 text-center min-w-[96px]'}
              >
                <TrendSparklineCell trend={report.combined.meetingTrends[mt.key]} isPdf={isPdf} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  };

  const renderStudentTable = (isPdf = false) => {
    if (!report) return null;
    const cellBorder = isPdf ? '1px solid #CBD5E1' : undefined;
    const pad = isPdf ? '5px 10px' : '7px 12px';

    return (
      <table
        className={isPdf ? undefined : 'w-full text-xs sm:text-sm border-collapse min-w-[640px]'}
        style={isPdf ? { width: '100%', borderCollapse: 'collapse', fontSize: '10.5px' } : undefined}
      >
        <thead>
          <tr
            className={isPdf ? undefined : 'bg-[#1E3A5F] text-white'}
            style={isPdf ? { background: '#1E3A5F', color: '#FFFFFF' } : undefined}
          >
            <th
              className={isPdf ? undefined : 'px-4 py-2.5 text-left font-semibold'}
              style={isPdf ? { padding: '7px 10px', textAlign: 'left', border: cellBorder } : undefined}
            >
              Hạng mục (Nhà Sinh Viên — NSV)
            </th>
            {report.rooms.map((r) => (
              <th
                key={r.workspaceId}
                className={isPdf ? undefined : 'px-3 py-2.5 text-right font-semibold whitespace-nowrap'}
                style={isPdf ? { padding: '7px 10px', textAlign: 'right', border: cellBorder } : undefined}
              >
                {r.workspaceName}
              </th>
            ))}
            <th
              className={isPdf ? undefined : 'px-4 py-2.5 text-right font-bold whitespace-nowrap bg-[#152A46]'}
              style={isPdf ? { padding: '7px 10px', textAlign: 'right', border: cellBorder, background: '#152A46' } : undefined}
            >
              Tổng Nhà SV KV Phía Tây
            </th>
            <th
              className={isPdf ? undefined : 'px-3 py-2.5 text-center font-semibold whitespace-nowrap min-w-[96px]'}
              style={isPdf ? { padding: '7px 10px', textAlign: 'center', border: cellBorder, width: '92px' } : undefined}
            >
              Xu hướng
            </th>
          </tr>
        </thead>
        <tbody
          className={isPdf ? undefined : 'divide-y divide-m3-outline-variant/40 tabular-nums'}
          style={isPdf ? { fontVariantNumeric: 'tabular-nums' } : undefined}
        >
          <tr
            className={isPdf ? undefined : 'bg-m3-primary-container/40 font-semibold'}
            style={isPdf ? { background: '#DBEAFE', fontWeight: 700 } : undefined}
          >
            <td style={isPdf ? { padding: pad, border: cellBorder } : undefined} className={isPdf ? undefined : 'px-4 py-2 text-m3-on-surface'}>
              Tổng thành viên ở Nhà Sinh Viên
            </td>
            {report.rooms.map((r) => (
              <td key={r.workspaceId} style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder } : undefined} className={isPdf ? undefined : 'px-3 py-2 text-right'}>
                {r.students.activeStudents}
              </td>
            ))}
            <td style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder } : undefined} className={isPdf ? undefined : 'px-4 py-2 text-right font-bold text-m3-primary'}>
              {report.combinedStudents.activeStudents}
            </td>
            <td style={isPdf ? { padding: pad, textAlign: 'center', border: cellBorder, color: '#6B7280' } : undefined} className={isPdf ? undefined : 'px-3 py-2 text-center text-m3-on-surface-variant'}>
              —
            </td>
          </tr>
          <tr>
            <td style={isPdf ? { padding: pad, border: cellBorder } : undefined} className={isPdf ? undefined : 'px-4 py-1.5 text-m3-on-surface-variant'}>
              Nhà SV báp-têm mới ({report.periodLabel})
            </td>
            {report.rooms.map((r) => (
              <td key={r.workspaceId} style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder } : undefined} className={isPdf ? undefined : 'px-3 py-1.5 text-right'}>
                {r.students.baptismsInPeriod}
              </td>
            ))}
            <td style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder, fontWeight: 600 } : undefined} className={isPdf ? undefined : 'px-4 py-1.5 text-right font-semibold'}>
              {report.combinedStudents.baptismsInPeriod}
            </td>
            <td style={isPdf ? { padding: pad, textAlign: 'center', border: cellBorder, color: '#6B7280' } : undefined} className={isPdf ? undefined : 'px-3 py-1.5 text-center text-m3-on-surface-variant'}>
              —
            </td>
          </tr>

          <tr
            className={isPdf ? undefined : 'bg-m3-surface-high/60'}
            style={isPdf ? { background: '#E2E8F0', fontWeight: 700 } : undefined}
          >
            <td
              colSpan={3 + report.rooms.length}
              style={isPdf ? { padding: '4px 10px', border: cellBorder } : undefined}
              className={isPdf ? undefined : 'px-4 py-1 text-[0.65rem] font-semibold text-m3-on-surface-variant'}
            >
              Cơ cấu khối Sinh viên (SV1–SV6) trong Nhà SV
            </td>
          </tr>

          {STUDENT_CATEGORIES.map((cat) => (
            <tr key={cat}>
              <td style={isPdf ? { padding: '4px 10px', border: cellBorder } : undefined} className={isPdf ? undefined : 'px-4 py-1.5 text-m3-on-surface'}>
                {cat}
              </td>
              {report.rooms.map((r) => (
                <td key={r.workspaceId} style={isPdf ? { padding: '4px 10px', textAlign: 'right', border: cellBorder } : undefined} className={isPdf ? undefined : 'px-3 py-1.5 text-right'}>
                  {r.students.byCategory[cat]}
                </td>
              ))}
              <td style={isPdf ? { padding: '4px 10px', textAlign: 'right', border: cellBorder, fontWeight: 600 } : undefined} className={isPdf ? undefined : 'px-4 py-1.5 text-right font-semibold'}>
                {report.combinedStudents.byCategory[cat]}
              </td>
              <td style={isPdf ? { padding: '4px 10px', textAlign: 'center', border: cellBorder, color: '#6B7280' } : undefined} className={isPdf ? undefined : 'px-3 py-1.5 text-center text-m3-on-surface-variant'}>
                —
              </td>
            </tr>
          ))}

          <tr
            className={isPdf ? undefined : 'bg-m3-surface-high/60'}
            style={isPdf ? { background: '#E2E8F0', fontWeight: 700 } : undefined}
          >
            <td
              colSpan={3 + report.rooms.length}
              style={isPdf ? { padding: '4px 10px', border: cellBorder } : undefined}
              className={isPdf ? undefined : 'px-4 py-1 text-[0.65rem] font-semibold text-m3-on-surface-variant'}
            >
              Chi tiết 7 buổi nhóm của Nhà Sinh Viên — TB/tuần (Tổng lượt cộng dồn)
            </td>
          </tr>

          {MEETINGS.map((mt) => (
            <tr key={mt.key}>
              <td style={isPdf ? { padding: pad, border: cellBorder } : undefined} className={isPdf ? undefined : 'px-4 py-1.5 text-m3-on-surface'}>
                SV · {mt.label}
              </td>
              {report.rooms.map((r) => (
                <td key={r.workspaceId} style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder } : undefined} className={isPdf ? undefined : 'px-3 py-1.5 text-right'}>
                  <span style={isPdf ? { fontWeight: 600 } : undefined} className={isPdf ? undefined : 'font-semibold'}>
                    {r.students.meetingAverages[mt.key]}
                  </span>
                  <span style={isPdf ? { color: '#64748B', fontSize: '9px' } : undefined} className={isPdf ? undefined : 'text-[0.65rem] text-m3-on-surface-variant'}>
                    {` (${r.students.meetingTotals[mt.key]} lượt)`}
                  </span>
                </td>
              ))}
              <td
                style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder, fontWeight: 700, background: '#DBEAFE' } : undefined}
                className={isPdf ? undefined : 'px-4 py-1.5 text-right font-bold text-m3-primary'}
              >
                <span>{report.combinedStudents.meetingAverages[mt.key]}</span>
                <span style={isPdf ? { color: '#374151', fontSize: '9px', fontWeight: 500 } : undefined} className={isPdf ? undefined : 'text-[0.65rem] font-normal text-m3-on-surface-variant'}>
                  {` (${report.combinedStudents.meetingTotals[mt.key]})`}
                </span>
              </td>
              <td
                style={isPdf ? { padding: pad, textAlign: 'center', border: cellBorder } : undefined}
                className={isPdf ? undefined : 'px-2.5 py-1.5 text-center min-w-[96px]'}
              >
                <TrendSparklineCell trend={report.combinedStudents.meetingTrends[mt.key]} isPdf={isPdf} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  };

  const renderCombinedStudentDormTable = (isPdf = false) => {
    if (!report) return null;
    const cellBorder = isPdf ? '1px solid #CBD5E1' : undefined;
    const pad = isPdf ? '5px 10px' : '7px 12px';
    const comb = report.combinedStudentsPlusDorm;

    return (
      <table
        className={isPdf ? undefined : 'w-full text-xs sm:text-sm border-collapse min-w-[640px]'}
        style={isPdf ? { width: '100%', borderCollapse: 'collapse', fontSize: '10.5px' } : undefined}
      >
        <thead>
          <tr
            className={isPdf ? undefined : 'bg-[#7A4E1D] text-white'}
            style={isPdf ? { background: '#7A4E1D', color: '#FFFFFF' } : undefined}
          >
            <th
              className={isPdf ? undefined : 'px-4 py-2.5 text-left font-semibold'}
              style={isPdf ? { padding: '7px 10px', textAlign: 'left', border: cellBorder } : undefined}
            >
              Hạng mục (SV ở ngoài + NSV)
            </th>
            {report.rooms.map((r) => (
              <th
                key={r.workspaceId}
                className={isPdf ? undefined : 'px-3 py-2.5 text-right font-semibold whitespace-nowrap'}
                style={isPdf ? { padding: '7px 10px', textAlign: 'right', border: cellBorder } : undefined}
              >
                {r.workspaceName}
              </th>
            ))}
            <th
              className={isPdf ? undefined : 'px-4 py-2.5 text-right font-bold whitespace-nowrap bg-[#5C3A14]'}
              style={isPdf ? { padding: '7px 10px', textAlign: 'right', border: cellBorder, background: '#5C3A14' } : undefined}
            >
              SV ở ngoài + NSV
            </th>
            <th
              className={isPdf ? undefined : 'px-3 py-2.5 text-center font-semibold whitespace-nowrap min-w-[96px]'}
              style={isPdf ? { padding: '7px 10px', textAlign: 'center', border: cellBorder, width: '92px' } : undefined}
            >
              Xu hướng
            </th>
          </tr>
        </thead>
        <tbody
          className={isPdf ? undefined : 'divide-y divide-m3-outline-variant/40 tabular-nums'}
          style={isPdf ? { fontVariantNumeric: 'tabular-nums' } : undefined}
        >
          <tr
            className={isPdf ? undefined : 'bg-amber-500/15 font-semibold'}
            style={isPdf ? { background: '#FEF3C7', fontWeight: 700 } : undefined}
          >
            <td style={isPdf ? { padding: pad, border: cellBorder } : undefined} className={isPdf ? undefined : 'px-4 py-2 text-m3-on-surface'}>
              Tổng SV ở ngoài + NSV (đang sinh hoạt)
            </td>
            {report.rooms.map((r) => (
              <td key={r.workspaceId} style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder } : undefined} className={isPdf ? undefined : 'px-3 py-2 text-right'}>
                {r.studentsPlusDorm.activeStudents}
              </td>
            ))}
            <td style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder } : undefined} className={isPdf ? undefined : 'px-4 py-2 text-right font-bold text-amber-800 dark:text-amber-300'}>
              {comb.activeStudents}
            </td>
            <td style={isPdf ? { padding: pad, textAlign: 'center', border: cellBorder, color: '#6B7280' } : undefined} className={isPdf ? undefined : 'px-3 py-2 text-center text-m3-on-surface-variant'}>
              —
            </td>
          </tr>
          <tr>
            <td style={isPdf ? { padding: pad, border: cellBorder } : undefined} className={isPdf ? undefined : 'px-4 py-1.5 text-m3-on-surface-variant pl-7'}>
              • SV ở ngoài (chưa ở NSV)
            </td>
            {report.rooms.map((r) => (
              <td key={r.workspaceId} style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder } : undefined} className={isPdf ? undefined : 'px-3 py-1.5 text-right'}>
                {r.studentsPlusDorm.outsideStudentsCount}
              </td>
            ))}
            <td style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder, fontWeight: 600 } : undefined} className={isPdf ? undefined : 'px-4 py-1.5 text-right font-semibold'}>
              {comb.outsideStudentsCount}
            </td>
            <td style={isPdf ? { padding: pad, textAlign: 'center', border: cellBorder, color: '#6B7280' } : undefined} className={isPdf ? undefined : 'px-3 py-1.5 text-center text-m3-on-surface-variant'}>
              —
            </td>
          </tr>
          <tr>
            <td style={isPdf ? { padding: pad, border: cellBorder } : undefined} className={isPdf ? undefined : 'px-4 py-1.5 text-m3-on-surface-variant pl-7'}>
              • Đang ở Nhà Sinh Viên (NSV)
            </td>
            {report.rooms.map((r) => (
              <td key={r.workspaceId} style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder } : undefined} className={isPdf ? undefined : 'px-3 py-1.5 text-right'}>
                {r.studentsPlusDorm.dormMembersCount}
              </td>
            ))}
            <td style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder, fontWeight: 600 } : undefined} className={isPdf ? undefined : 'px-4 py-1.5 text-right font-semibold'}>
              {comb.dormMembersCount}
            </td>
            <td style={isPdf ? { padding: pad, textAlign: 'center', border: cellBorder, color: '#6B7280' } : undefined} className={isPdf ? undefined : 'px-3 py-1.5 text-center text-m3-on-surface-variant'}>
              —
            </td>
          </tr>
          <tr>
            <td style={isPdf ? { padding: pad, border: cellBorder } : undefined} className={isPdf ? undefined : 'px-4 py-1.5 text-m3-on-surface-variant'}>
              Báp-têm mới ({report.periodLabel})
            </td>
            {report.rooms.map((r) => (
              <td key={r.workspaceId} style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder } : undefined} className={isPdf ? undefined : 'px-3 py-1.5 text-right'}>
                {r.studentsPlusDorm.baptismsInPeriod}
              </td>
            ))}
            <td style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder, fontWeight: 600 } : undefined} className={isPdf ? undefined : 'px-4 py-1.5 text-right font-semibold'}>
              {comb.baptismsInPeriod}
            </td>
            <td style={isPdf ? { padding: pad, textAlign: 'center', border: cellBorder, color: '#6B7280' } : undefined} className={isPdf ? undefined : 'px-3 py-1.5 text-center text-m3-on-surface-variant'}>
              —
            </td>
          </tr>

          <tr
            className={isPdf ? undefined : 'bg-m3-surface-high/60'}
            style={isPdf ? { background: '#EFECE6', fontWeight: 700 } : undefined}
          >
            <td
              colSpan={3 + report.rooms.length}
              style={isPdf ? { padding: '4px 10px', border: cellBorder } : undefined}
              className={isPdf ? undefined : 'px-4 py-1 text-[0.65rem] font-semibold text-m3-on-surface-variant'}
            >
              Cơ cấu khối Sinh viên (SV1–SV6) trong nhóm gộp
            </td>
          </tr>

          {STUDENT_CATEGORIES.map((cat) => (
            <tr key={cat}>
              <td style={isPdf ? { padding: '4px 10px', border: cellBorder } : undefined} className={isPdf ? undefined : 'px-4 py-1.5 text-m3-on-surface'}>
                {cat}
              </td>
              {report.rooms.map((r) => (
                <td key={r.workspaceId} style={isPdf ? { padding: '4px 10px', textAlign: 'right', border: cellBorder } : undefined} className={isPdf ? undefined : 'px-3 py-1.5 text-right'}>
                  {r.studentsPlusDorm.byCategory[cat]}
                </td>
              ))}
              <td style={isPdf ? { padding: '4px 10px', textAlign: 'right', border: cellBorder, fontWeight: 600 } : undefined} className={isPdf ? undefined : 'px-4 py-1.5 text-right font-semibold'}>
                {comb.byCategory[cat]}
              </td>
              <td style={isPdf ? { padding: '4px 10px', textAlign: 'center', border: cellBorder, color: '#6B7280' } : undefined} className={isPdf ? undefined : 'px-3 py-1.5 text-center text-m3-on-surface-variant'}>
                —
              </td>
            </tr>
          ))}

          <tr
            className={isPdf ? undefined : 'bg-m3-surface-high/60'}
            style={isPdf ? { background: '#EFECE6', fontWeight: 700 } : undefined}
          >
            <td
              colSpan={3 + report.rooms.length}
              style={isPdf ? { padding: '4px 10px', border: cellBorder } : undefined}
              className={isPdf ? undefined : 'px-4 py-1 text-[0.65rem] font-semibold text-m3-on-surface-variant'}
            >
              Chi tiết 7 buổi nhóm — TB/tuần (Tổng lượt · Tỷ lệ chuyên cần %)
            </td>
          </tr>

          {MEETINGS.map((mt) => {
            const rate =
              comb.activeStudents > 0
                ? Math.round((comb.meetingAverages[mt.key] / comb.activeStudents) * 1000) / 10
                : 0;
            return (
              <tr key={mt.key}>
                <td style={isPdf ? { padding: pad, border: cellBorder } : undefined} className={isPdf ? undefined : 'px-4 py-1.5 text-m3-on-surface'}>
                  {mt.label}
                </td>
                {report.rooms.map((r) => (
                  <td key={r.workspaceId} style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder } : undefined} className={isPdf ? undefined : 'px-3 py-1.5 text-right'}>
                    <span style={isPdf ? { fontWeight: 600 } : undefined} className={isPdf ? undefined : 'font-semibold'}>
                      {r.studentsPlusDorm.meetingAverages[mt.key]}
                    </span>
                    <span style={isPdf ? { color: '#64748B', fontSize: '9px' } : undefined} className={isPdf ? undefined : 'text-[0.65rem] text-m3-on-surface-variant'}>
                      {` (${r.studentsPlusDorm.meetingTotals[mt.key]} lượt)`}
                    </span>
                  </td>
                ))}
                <td
                  style={isPdf ? { padding: pad, textAlign: 'right', border: cellBorder, fontWeight: 700, background: '#FEF3C7' } : undefined}
                  className={isPdf ? undefined : 'px-4 py-1.5 text-right font-bold text-amber-800 dark:text-amber-300'}
                >
                  <span>{comb.meetingAverages[mt.key]}</span>
                  <span style={isPdf ? { color: '#374151', fontSize: '9px', fontWeight: 500 } : undefined} className={isPdf ? undefined : 'text-[0.65rem] font-normal text-m3-on-surface-variant'}>
                    {` (${comb.meetingTotals[mt.key]} · ${rate}%)`}
                  </span>
                </td>
                <td
                  style={isPdf ? { padding: pad, textAlign: 'center', border: cellBorder } : undefined}
                  className={isPdf ? undefined : 'px-2.5 py-1.5 text-center min-w-[96px]'}
                >
                  <TrendSparklineCell trend={comb.meetingTrends[mt.key]} isPdf={isPdf} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    );
  };

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-3 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Báo cáo tổng hợp Khu vực Phía Tây"
        className="w-[96vw] sm:w-full sm:max-w-4xl max-h-[88dvh] flex flex-col rounded-3xl bg-m3-surface-low text-m3-on-surface shadow-xl overflow-hidden m3-transition"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 bg-m3-surface-low border-b border-m3-outline-variant/50 px-5 sm:px-6 py-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-m3-primary-container text-m3-on-primary-container flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-m3-on-surface truncate">
                Báo cáo Tổng hợp Khu vực Phía Tây
              </h2>
              <p className="text-[0.65rem] text-m3-on-surface-variant truncate">
                PN Tân Phú · PN Phú Thạnh · PN Tân Vĩnh Lộc (Tháng / Quý / Năm · Tất cả &amp; Sinh viên)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center rounded-full text-m3-on-surface-variant hover:bg-m3-surface-high transition-colors"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Controls: Period Mode + Scope */}
        <div className="px-5 sm:px-6 py-3 bg-m3-surface-low border-b border-m3-outline-variant/40 space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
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
                    className={`min-h-[34px] rounded-full px-3.5 text-xs font-semibold transition-colors ${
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
                  className="min-h-[36px] rounded-full bg-m3-surface-high px-3.5 text-xs font-semibold text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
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
                  className="min-h-[36px] rounded-full bg-m3-surface-high px-3.5 text-xs font-semibold text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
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
                className="min-h-[36px] rounded-full bg-m3-surface-high px-3.5 text-xs font-semibold text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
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
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-full bg-m3-surface-high hover:bg-m3-surface-highest px-3.5 text-xs font-medium text-m3-on-surface disabled:opacity-60 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Tải lại 3 PN</span>
            </button>
          </div>

          {/* Scope switcher: All vs Students (SV1–SV6) */}
          <div className="inline-flex p-1 rounded-full bg-m3-surface gap-1">
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors ${
                scope === 'all'
                  ? 'bg-m3-secondary-container text-m3-on-secondary-container'
                  : 'text-m3-on-surface-variant hover:text-m3-on-surface'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Số tổng (Tất cả)</span>
            </button>
            <button
              type="button"
              onClick={() => setScope('students')}
              className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors ${
                scope === 'students'
                  ? 'bg-m3-primary-container text-m3-on-primary-container'
                  : 'text-m3-on-surface-variant hover:text-m3-on-surface'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5" />
              <span>Nhà Sinh Viên (NSV)</span>
            </button>
            <button
              type="button"
              onClick={() => setScope('students_plus_dorm')}
              className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors ${
                scope === 'students_plus_dorm'
                  ? 'bg-amber-500/20 text-amber-900 dark:text-amber-200 ring-1 ring-amber-600/35'
                  : 'text-m3-on-surface-variant hover:text-m3-on-surface'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>SV ở ngoài + NSV</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
          {error && (
            <div className="rounded-2xl bg-m3-error-container text-m3-on-error-container p-4 text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="min-w-0 leading-relaxed break-words">{error}</div>
            </div>
          )}

          {loading ? (
            <div className="rounded-2xl bg-m3-surface p-10 text-center text-sm text-m3-on-surface-variant flex items-center justify-center gap-2">
              <Loader2 className="w-5 h-5 animate-spin text-m3-primary" />
              <span>Đang tổng hợp dữ liệu từ 3 phòng nhóm...</span>
            </div>
          ) : report ? (
            <>
              {scope === 'all' ? (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="rounded-2xl bg-m3-primary-container/70 p-3.5">
                      <div className="text-[0.65rem] font-semibold text-m3-on-primary-container">
                        Tổng thành viên (3 PN)
                      </div>
                      <div className="mt-1 text-2xl font-bold tabular-nums text-m3-on-primary-container">
                        {report.combined.activeMembers}
                      </div>
                      <div className="text-[0.6rem] text-m3-on-primary-container/75 tabular-nums">
                        Hồ sơ: {report.combined.totalMembers}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-m3-secondary-container/85 p-3.5">
                      <div className="text-[0.65rem] font-semibold text-m3-on-secondary-container">
                        Báp-têm mới ({report.periodLabel})
                      </div>
                      <div className="mt-1 text-2xl font-bold tabular-nums text-m3-on-secondary-container">
                        {report.combined.baptismsInPeriod}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-m3-surface p-3.5">
                      <div className="text-[0.65rem] font-semibold text-m3-on-surface-variant">
                        TB Bàn-Chúa / tuần
                      </div>
                      <div className="mt-1 text-2xl font-bold tabular-nums text-m3-on-surface">
                        {report.combined.meetingAverages.lordsTable}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-m3-surface p-3.5">
                      <div className="text-[0.65rem] font-semibold text-m3-on-surface-variant">
                        TB Cầu nguyện / tuần
                      </div>
                      <div className="mt-1 text-2xl font-bold tabular-nums text-m3-on-surface">
                        {report.combined.meetingAverages.prayer}
                      </div>
                    </div>
                  </div>
                  <div className="rounded-2xl bg-m3-surface overflow-hidden">
                    <div className="scroll-smooth-x">{renderAllTable(false)}</div>
                  </div>
                </>
              ) : scope === 'students' ? (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="rounded-2xl bg-m3-primary-container/70 p-3.5">
                      <div className="text-[0.65rem] font-semibold text-m3-on-primary-container">
                        Tổng Nhà Sinh Viên (NSV)
                      </div>
                      <div className="mt-1 text-2xl font-bold tabular-nums text-m3-on-primary-container">
                        {report.combinedStudents.activeStudents}
                      </div>
                      <div className="text-[0.6rem] text-m3-on-primary-container/75 tabular-nums">
                        Hồ sơ: {report.combinedStudents.totalStudents}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-m3-secondary-container/85 p-3.5">
                      <div className="text-[0.65rem] font-semibold text-m3-on-secondary-container">
                        Nhà SV Báp-têm mới ({report.periodLabel})
                      </div>
                      <div className="mt-1 text-2xl font-bold tabular-nums text-m3-on-secondary-container">
                        {report.combinedStudents.baptismsInPeriod}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-m3-surface p-3.5">
                      <div className="text-[0.65rem] font-semibold text-m3-on-surface-variant">
                        TB Nhà SV Bàn-Chúa / tuần
                      </div>
                      <div className="mt-1 text-2xl font-bold tabular-nums text-m3-on-surface">
                        {report.combinedStudents.meetingAverages.lordsTable}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-m3-surface p-3.5">
                      <div className="text-[0.65rem] font-semibold text-m3-on-surface-variant">
                        TB Nhà SV Tổ nhỏ / tuần
                      </div>
                      <div className="mt-1 text-2xl font-bold tabular-nums text-m3-on-surface">
                        {report.combinedStudents.meetingAverages.smallGroup}
                      </div>
                    </div>
                  </div>
                  <div className="rounded-2xl bg-m3-surface overflow-hidden">
                    <div className="scroll-smooth-x">{renderStudentTable(false)}</div>
                  </div>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="rounded-2xl bg-amber-500/15 p-3.5 border border-amber-600/20">
                      <div className="text-[0.65rem] font-semibold text-amber-900 dark:text-amber-200">
                        Tổng SV ở ngoài + NSV
                      </div>
                      <div className="mt-1 text-2xl font-bold tabular-nums text-amber-900 dark:text-amber-200">
                        {report.combinedStudentsPlusDorm.activeStudents}
                      </div>
                      <div className="text-[0.6rem] text-amber-800/80 dark:text-amber-300/80 tabular-nums">
                        Ngoài: {report.combinedStudentsPlusDorm.outsideStudentsCount} · NSV:{' '}
                        {report.combinedStudentsPlusDorm.dormMembersCount}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-m3-secondary-container/85 p-3.5">
                      <div className="text-[0.65rem] font-semibold text-m3-on-secondary-container">
                        Báp-têm mới ({report.periodLabel})
                      </div>
                      <div className="mt-1 text-2xl font-bold tabular-nums text-m3-on-secondary-container">
                        {report.combinedStudentsPlusDorm.baptismsInPeriod}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-m3-surface p-3.5">
                      <div className="text-[0.65rem] font-semibold text-m3-on-surface-variant">
                        TB Bàn-Chúa / tuần
                      </div>
                      <div className="mt-1 text-2xl font-bold tabular-nums text-m3-on-surface">
                        {report.combinedStudentsPlusDorm.meetingAverages.lordsTable}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-m3-surface p-3.5">
                      <div className="text-[0.65rem] font-semibold text-m3-on-surface-variant">
                        TB Cầu nguyện / tuần
                      </div>
                      <div className="mt-1 text-2xl font-bold tabular-nums text-m3-on-surface">
                        {report.combinedStudentsPlusDorm.meetingAverages.prayer}
                      </div>
                    </div>
                  </div>
                  <div className="rounded-2xl bg-m3-surface overflow-hidden">
                    <div className="scroll-smooth-x">{renderCombinedStudentDormTable(false)}</div>
                  </div>
                </>
              )}
            </>
          ) : null}
        </div>

        {/* Footer Export Actions */}
        <div className="px-5 sm:px-6 py-4 bg-m3-surface-low border-t border-m3-outline-variant/50 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <span className="text-[0.65rem] text-m3-on-surface-variant">
            Xuất đầy đủ <strong>Số tổng</strong>, <strong>Nhà SV</strong> &amp; <strong>SV ở ngoài + NSV</strong>.
          </span>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={!report || loading || exportingSvList}
              onClick={() => void handleExportStudentsListPdf()}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-full bg-m3-error hover:brightness-95 px-4 text-xs sm:text-sm font-semibold text-white disabled:opacity-50 transition-all"
            >
              {exportingSvList ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <GraduationCap className="w-4 h-4" />
              )}
              <span>{exportingSvList ? 'Đang xuất...' : 'Xuất PDF SV1–SV6'}</span>
            </button>
            <button
              type="button"
              disabled={!report || loading || exportingExcel}
              onClick={() => void handleExportExcel()}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-full bg-m3-primary-container hover:brightness-95 px-4 text-xs sm:text-sm font-semibold text-m3-on-primary-container disabled:opacity-50 transition-all"
            >
              {exportingExcel ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-4 h-4" />
              )}
              <span>{exportingExcel ? 'Đang xuất Excel...' : 'Excel (7 sheet)'}</span>
            </button>
            <button
              type="button"
              disabled={!report || loading || exportingPdf}
              onClick={() => void handleExportPdf()}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-full bg-m3-error hover:brightness-95 px-4 text-xs sm:text-sm font-semibold text-white disabled:opacity-50 transition-all"
            >
              {exportingPdf ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileDown className="w-4 h-4" />
              )}
              <span>
                {exportingPdf
                  ? 'Đang xuất...'
                  : scope === 'students_plus_dorm'
                  ? 'Xuất PDF SV + NSV'
                  : 'Xuất PDF'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Off-screen 2-page pure-white A4 Landscape templates for crisp Vietnamese PDF export */}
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
          {/* PAGE 1: SỐ TỔNG TOÀN BỘ THÀNH VIÊN (3 PHÒNG NHÓM) */}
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
            <div
              style={{
                borderBottom: '2px solid #4F6D5A',
                paddingBottom: '12px',
                marginBottom: '16px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-end',
                gap: '20px',
              }}
            >
              <div style={{ flex: '1 1 auto', minWidth: 0 }}>
                <div
                  style={{
                    fontSize: '18px',
                    fontWeight: 700,
                    color: '#143220',
                    lineHeight: 1.4,
                    whiteSpace: 'nowrap',
                    margin: 0,
                  }}
                >
                  BÁO CÁO TỔNG HỢP KHU VỰC PHÍA TÂY — SỐ TỔNG
                </div>
                <div
                  style={{
                    fontSize: '11.5px',
                    color: '#4E5650',
                    marginTop: '4px',
                    lineHeight: 1.4,
                    whiteSpace: 'nowrap',
                  }}
                >
                  Gồm 3 phòng nhóm: {report.rooms.map((r) => r.workspaceName).join(' • ')}
                </div>
              </div>
              <div
                style={{
                  textAlign: 'right',
                  fontSize: '11px',
                  color: '#4E5650',
                  flexShrink: 0,
                  whiteSpace: 'nowrap',
                  lineHeight: 1.45,
                }}
              >
                <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#4F6D5A' }}>
                  {report.periodLabel}
                </div>
                <div>Ngày xuất: {formatDateVN(new Date())} · Trang 1/3</div>
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                gap: '12px',
                marginBottom: '16px',
              }}
            >
              {[
                { label: 'Tổng thành viên (đang SH)', value: report.combined.activeMembers, bg: '#D3E6D8' },
                { label: 'Báp-têm mới trong kỳ', value: report.combined.baptismsInPeriod, bg: '#EFE0D1' },
                { label: 'TB Bàn-Chúa / tuần', value: report.combined.meetingAverages.lordsTable, bg: '#F4F1EC' },
                { label: 'TB Cầu nguyện / tuần', value: report.combined.meetingAverages.prayer, bg: '#F4F1EC' },
              ].map((card) => (
                <div
                  key={card.label}
                  style={{ background: card.bg, borderRadius: '10px', padding: '10px 14px', lineHeight: 1.35 }}
                >
                  <div style={{ fontSize: '10.5px', fontWeight: 600, color: '#374151', whiteSpace: 'nowrap' }}>
                    {card.label}
                  </div>
                  <div style={{ fontSize: '22px', fontWeight: 700, color: '#143220', marginTop: '4px', lineHeight: 1.2 }}>
                    {card.value}
                  </div>
                </div>
              ))}
            </div>

            {renderAllTable(true)}

            <div
              style={{
                marginTop: '14px',
                paddingTop: '8px',
                borderTop: '1px solid #D7D1C6',
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '10px',
                color: '#4E5650',
                lineHeight: 1.35,
              }}
            >
              <span>Hệ thống Điểm Danh Hội Thánh · Khu vực Phía Tây</span>
              <span>Trang 1/3</span>
            </div>
          </div>

          {/* PAGE 2: CHI TIẾT SINH VIÊN (SV1–SV6) CỦA 3 PHÒNG NHÓM */}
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
            <div
              style={{
                borderBottom: '2px solid #1E3A5F',
                paddingBottom: '12px',
                marginBottom: '16px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-end',
                gap: '20px',
              }}
            >
              <div style={{ flex: '1 1 auto', minWidth: 0 }}>
                <div
                  style={{
                    fontSize: '17px',
                    fontWeight: 700,
                    color: '#1E3A5F',
                    lineHeight: 1.4,
                    whiteSpace: 'nowrap',
                    margin: 0,
                  }}
                >
                  BÁO CÁO CHI TIẾT SINH VIÊN (SV1–SV6) — KHU VỰC PHÍA TÂY
                </div>
                <div
                  style={{
                    fontSize: '11.5px',
                    color: '#4E5650',
                    marginTop: '4px',
                    lineHeight: 1.4,
                    whiteSpace: 'nowrap',
                  }}
                >
                  Phạm vi: Sinh viên (SV1–SV6) tại {report.rooms.map((r) => r.workspaceName).join(' • ')}
                </div>
              </div>
              <div
                style={{
                  textAlign: 'right',
                  fontSize: '11px',
                  color: '#4E5650',
                  flexShrink: 0,
                  whiteSpace: 'nowrap',
                  lineHeight: 1.45,
                }}
              >
                <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#1E3A5F' }}>
                  {report.periodLabel}
                </div>
                <div>Ngày xuất: {formatDateVN(new Date())} · Trang 2/3</div>
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                gap: '12px',
                marginBottom: '14px',
              }}
            >
              {[
                { label: 'Tổng Sinh viên (đang SH)', value: report.combinedStudents.activeStudents, bg: '#DBEAFE' },
                { label: 'SV Báp-têm mới trong kỳ', value: report.combinedStudents.baptismsInPeriod, bg: '#EFE0D1' },
                { label: 'TB SV Bàn-Chúa / tuần', value: report.combinedStudents.meetingAverages.lordsTable, bg: '#F1F5F9' },
                { label: 'TB SV Tổ nhỏ / tuần', value: report.combinedStudents.meetingAverages.smallGroup, bg: '#F1F5F9' },
              ].map((card) => (
                <div
                  key={card.label}
                  style={{ background: card.bg, borderRadius: '10px', padding: '10px 14px', lineHeight: 1.35 }}
                >
                  <div style={{ fontSize: '10.5px', fontWeight: 600, color: '#374151', whiteSpace: 'nowrap' }}>
                    {card.label}
                  </div>
                  <div style={{ fontSize: '22px', fontWeight: 700, color: '#1E3A5F', marginTop: '4px', lineHeight: 1.2 }}>
                    {card.value}
                  </div>
                </div>
              ))}
            </div>

            {renderStudentTable(true)}

            <div
              style={{
                marginTop: '14px',
                paddingTop: '8px',
                borderTop: '1px solid #CBD5E1',
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '10px',
                color: '#4E5650',
                lineHeight: 1.35,
              }}
            >
              <span>Hệ thống Điểm Danh Hội Thánh · Khu vực Phía Tây — Nhà Sinh Viên (NSV)</span>
              <span>Trang 2/3</span>
            </div>
          </div>

          {/* PAGE 3: BÁO CÁO TỔNG HỢP — SV Ở NGOÀI + NSV */}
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
            <div
              style={{
                borderBottom: '2px solid #7A4E1D',
                paddingBottom: '12px',
                marginBottom: '16px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-end',
                gap: '20px',
              }}
            >
              <div style={{ flex: '1 1 auto', minWidth: 0 }}>
                <div
                  style={{
                    fontSize: '17px',
                    fontWeight: 700,
                    color: '#5C3A14',
                    lineHeight: 1.4,
                    whiteSpace: 'nowrap',
                    margin: 0,
                  }}
                >
                  BÁO CÁO TỔNG HỢP — SV Ở NGOÀI + NSV
                </div>
                <div
                  style={{
                    fontSize: '11.5px',
                    color: '#4E5650',
                    marginTop: '4px',
                    lineHeight: 1.4,
                    whiteSpace: 'nowrap',
                  }}
                >
                  Gồm SV1–SV6 ở ngoài + thành viên đang ở Nhà SV tại {report.rooms.map((r) => r.workspaceName).join(' • ')} (đã loại trùng &amp; người rời đi)
                </div>
              </div>
              <div
                style={{
                  textAlign: 'right',
                  fontSize: '11px',
                  color: '#4E5650',
                  flexShrink: 0,
                  whiteSpace: 'nowrap',
                  lineHeight: 1.45,
                }}
              >
                <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#7A4E1D' }}>
                  {report.periodLabel}
                </div>
                <div>Ngày xuất: {formatDateVN(new Date())}{scope === 'students_plus_dorm' ? '' : ' · Trang 3/3'}</div>
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                gap: '12px',
                marginBottom: '14px',
              }}
            >
              {[
                {
                  label: 'Tổng SV ở ngoài + NSV',
                  value: report.combinedStudentsPlusDorm.activeStudents,
                  sub: `Ngoài: ${report.combinedStudentsPlusDorm.outsideStudentsCount} · NSV: ${report.combinedStudentsPlusDorm.dormMembersCount}`,
                  bg: '#FEF3C7',
                },
                {
                  label: 'Báp-têm mới trong kỳ',
                  value: report.combinedStudentsPlusDorm.baptismsInPeriod,
                  sub: report.periodLabel,
                  bg: '#EFE0D1',
                },
                {
                  label: 'TB Bàn-Chúa / tuần',
                  value: report.combinedStudentsPlusDorm.meetingAverages.lordsTable,
                  sub: `${report.combinedStudentsPlusDorm.meetingTotals.lordsTable} lượt`,
                  bg: '#F4F1EC',
                },
                {
                  label: 'TB Cầu nguyện / tuần',
                  value: report.combinedStudentsPlusDorm.meetingAverages.prayer,
                  sub: `${report.combinedStudentsPlusDorm.meetingTotals.prayer} lượt`,
                  bg: '#F4F1EC',
                },
              ].map((card) => (
                <div
                  key={card.label}
                  style={{ background: card.bg, borderRadius: '10px', padding: '10px 14px', lineHeight: 1.35 }}
                >
                  <div style={{ fontSize: '10.5px', fontWeight: 600, color: '#374151', whiteSpace: 'nowrap' }}>
                    {card.label}
                  </div>
                  <div style={{ fontSize: '22px', fontWeight: 700, color: '#5C3A14', marginTop: '4px', lineHeight: 1.2 }}>
                    {card.value}
                  </div>
                  <div style={{ fontSize: '9.5px', color: '#4E5650', marginTop: '2px' }}>
                    {card.sub}
                  </div>
                </div>
              ))}
            </div>

            {renderCombinedStudentDormTable(true)}

            <div
              style={{
                marginTop: '14px',
                paddingTop: '8px',
                borderTop: '1px solid #CBD5E1',
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '10px',
                color: '#4E5650',
                lineHeight: 1.35,
              }}
            >
              <span>Hệ thống Điểm Danh Hội Thánh · Khu vực Phía Tây — SV ở ngoài + NSV</span>
              <span>{scope === 'students_plus_dorm' ? 'Trang 1/1' : 'Trang 3/3'}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
