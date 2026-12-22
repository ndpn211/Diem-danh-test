import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  FileDown,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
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
import { formatDateVN } from '../utils/dates';
import { exportOrShareElementToPDF } from '../utils/export';
import {
  computeWestRegionReport,
  exportWestRegionExcel,
  WestRegionPeriodMode,
} from '../utils/westRegionReport';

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
  const [snapshots, setSnapshots] = useState<WorkspaceReportSnapshot[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const pdfRef = useRef<HTMLDivElement | null>(null);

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
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const report = useMemo(() => {
    if (!snapshots) return null;
    return computeWestRegionReport({ snapshots, mode, year, month });
  }, [snapshots, mode, year, month]);

  if (!open) return null;

  const handleExportExcel = async () => {
    if (!report || exportingExcel) return;
    setExportingExcel(true);
    try {
      const savedName = await exportWestRegionExcel(report);
      onToast(`Đã xuất Excel tổng hợp "${savedName}".`);
    } catch (err) {
      console.error('West region excel export error:', err);
      onToast('Xuất file Excel tổng hợp không thành công.', 'error');
    } finally {
      setExportingExcel(false);
    }
  };

  const handleExportPdf = async () => {
    if (!report || !pdfRef.current || exportingPdf) return;
    setExportingPdf(true);
    try {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 120)))
      );
      const fileName = `BaoCao_KhuVucPhiaTay_${report.filePeriodSlug}.pdf`;
      const result = await exportOrShareElementToPDF({
        element: pdfRef.current,
        fileName,
        title: `Báo cáo tổng hợp Khu vực Phía Tây — ${report.periodLabel}`,
        orientation: 'landscape',
        mode: 'download',
      });
      if (result === 'shared') {
        onToast(`Đã chia sẻ "${fileName}".`);
      } else {
        onToast(`Đã xuất PDF tổng hợp "${fileName}".`);
      }
    } catch (err) {
      console.error('West region pdf export error:', err);
      onToast('Xuất file PDF tổng hợp không thành công.', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const yearOptions = Array.from(new Set([defaultYear - 1, defaultYear, defaultYear + 1, 2026, 2027])).sort();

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
              <p className="text-[11px] text-m3-on-surface-variant truncate">
                PN Tân Phú · PN Phú Thạnh · PN Tân Vĩnh Lộc (PDF &amp; Excel)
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

        {/* Controls */}
        <div className="px-5 sm:px-6 py-3 bg-m3-surface-low border-b border-m3-outline-variant/40 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex p-1 rounded-full bg-m3-surface gap-1">
              <button
                type="button"
                onClick={() => setMode('month')}
                className={`min-h-[34px] rounded-full px-3.5 text-xs font-semibold transition-colors ${
                  mode === 'month'
                    ? 'bg-m3-primary text-m3-on-primary'
                    : 'text-m3-on-surface-variant hover:text-m3-on-surface'
                }`}
              >
                Theo Tháng
              </button>
              <button
                type="button"
                onClick={() => setMode('year')}
                className={`min-h-[34px] rounded-full px-3.5 text-xs font-semibold transition-colors ${
                  mode === 'year'
                    ? 'bg-m3-primary text-m3-on-primary'
                    : 'text-m3-on-surface-variant hover:text-m3-on-surface'
                }`}
              >
                Theo Năm
              </button>
            </div>

            {mode === 'month' && (
              <select
                value={month}
                onChange={(e) => setMonth(Number(e.target.value))}
                className="min-h-[38px] rounded-full bg-m3-surface-high px-3.5 text-xs font-semibold text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={m}>
                    Tháng {m}
                  </option>
                ))}
              </select>
            )}

            <select
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="min-h-[38px] rounded-full bg-m3-surface-high px-3.5 text-xs font-semibold text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40"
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
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full bg-m3-surface-high hover:bg-m3-surface-highest px-3.5 text-xs font-medium text-m3-on-surface disabled:opacity-60 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Tải lại 3 phòng nhóm</span>
          </button>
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
              {/* Combined KPI row */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-2xl bg-m3-primary-container/70 p-3.5">
                  <div className="text-[11px] font-semibold text-m3-on-primary-container">
                    Tổng thành viên (3 PN)
                  </div>
                  <div className="mt-1 text-2xl font-bold tabular-nums text-m3-on-primary-container">
                    {report.combined.activeMembers}
                  </div>
                  <div className="text-[10.5px] text-m3-on-primary-container/75 tabular-nums">
                    Hồ sơ: {report.combined.totalMembers}
                  </div>
                </div>
                <div className="rounded-2xl bg-m3-secondary-container/85 p-3.5">
                  <div className="text-[11px] font-semibold text-m3-on-secondary-container">
                    Báp-têm mới ({report.periodLabel})
                  </div>
                  <div className="mt-1 text-2xl font-bold tabular-nums text-m3-on-secondary-container">
                    {report.combined.baptismsInPeriod}
                  </div>
                </div>
                <div className="rounded-2xl bg-m3-surface p-3.5">
                  <div className="text-[11px] font-semibold text-m3-on-surface-variant">
                    TB Bàn-Chúa / tuần
                  </div>
                  <div className="mt-1 text-2xl font-bold tabular-nums text-m3-on-surface">
                    {report.combined.meetingAverages.lordsTable}
                  </div>
                </div>
                <div className="rounded-2xl bg-m3-surface p-3.5">
                  <div className="text-[11px] font-semibold text-m3-on-surface-variant">
                    TB Cầu nguyện / tuần
                  </div>
                  <div className="mt-1 text-2xl font-bold tabular-nums text-m3-on-surface">
                    {report.combined.meetingAverages.prayer}
                  </div>
                </div>
              </div>

              {/* Comparison Table */}
              <div className="rounded-2xl bg-m3-surface overflow-hidden">
                <div className="scroll-smooth-x">
                  <table className="w-full text-xs sm:text-sm border-collapse min-w-[600px]">
                    <thead>
                      <tr className="bg-m3-primary text-m3-on-primary">
                        <th className="px-4 py-3 text-left font-semibold">Hạng mục</th>
                        {report.rooms.map((r) => (
                          <th key={r.workspaceId} className="px-3 py-3 text-right font-semibold whitespace-nowrap">
                            {r.workspaceName}
                          </th>
                        ))}
                        <th className="px-4 py-3 text-right font-bold whitespace-nowrap bg-m3-primary-hover">
                          Tổng KV Phía Tây
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-m3-outline-variant/40 tabular-nums">
                      <tr className="bg-m3-secondary-container/35 font-semibold">
                        <td className="px-4 py-2.5 text-m3-on-surface">Thành viên đang sinh hoạt</td>
                        {report.rooms.map((r) => (
                          <td key={r.workspaceId} className="px-3 py-2.5 text-right">{r.activeMembers}</td>
                        ))}
                        <td className="px-4 py-2.5 text-right font-bold text-m3-primary">
                          {report.combined.activeMembers}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2 text-m3-on-surface-variant">Tổng hồ sơ (gồm tạm ngưng)</td>
                        {report.rooms.map((r) => (
                          <td key={r.workspaceId} className="px-3 py-2 text-right">{r.totalMembers}</td>
                        ))}
                        <td className="px-4 py-2 text-right font-semibold">{report.combined.totalMembers}</td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2 text-m3-on-surface-variant">Báp-têm mới</td>
                        {report.rooms.map((r) => (
                          <td key={r.workspaceId} className="px-3 py-2 text-right">{r.baptismsInPeriod}</td>
                        ))}
                        <td className="px-4 py-2 text-right font-semibold">{report.combined.baptismsInPeriod}</td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2 text-m3-on-surface-variant">Tuần có dữ liệu điểm danh</td>
                        {report.rooms.map((r) => (
                          <td key={r.workspaceId} className="px-3 py-2 text-right">
                            {r.weeksWithData}/{r.totalWeeksInPeriod}
                          </td>
                        ))}
                        <td className="px-4 py-2 text-right text-m3-on-surface-variant">—</td>
                      </tr>
                      <tr className="bg-m3-surface-high/60">
                        <td
                          colSpan={2 + report.rooms.length}
                          className="px-4 py-1.5 text-[11px] font-semibold text-m3-on-surface-variant"
                        >
                          Trung bình sinh hoạt / tuần (7 buổi nhóm)
                        </td>
                      </tr>
                      {MEETINGS.map((mt) => (
                        <tr key={mt.key}>
                          <td className="px-4 py-2 text-m3-on-surface">TB {mt.label}</td>
                          {report.rooms.map((r) => (
                            <td key={r.workspaceId} className="px-3 py-2 text-right">
                              {r.meetingAverages[mt.key]}
                            </td>
                          ))}
                          <td className="px-4 py-2 text-right font-semibold text-m3-primary">
                            {report.combined.meetingAverages[mt.key]}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : null}
        </div>

        {/* Footer Export Actions */}
        <div className="px-5 sm:px-6 py-4 bg-m3-surface-low border-t border-m3-outline-variant/50 flex flex-wrap items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            disabled={!report || loading || exportingExcel}
            onClick={() => void handleExportExcel()}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-full bg-m3-primary-container hover:brightness-95 px-5 text-xs sm:text-sm font-semibold text-m3-on-primary-container disabled:opacity-50 transition-all"
          >
            {exportingExcel ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileSpreadsheet className="w-4 h-4" />
            )}
            <span>{exportingExcel ? 'Đang xuất Excel...' : 'Xuất Excel (.xlsx)'}</span>
          </button>
          <button
            type="button"
            disabled={!report || loading || exportingPdf}
            onClick={() => void handleExportPdf()}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-full bg-m3-primary hover:bg-m3-primary-hover px-5 text-xs sm:text-sm font-semibold text-m3-on-primary disabled:opacity-50 transition-colors"
          >
            {exportingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileDown className="w-4 h-4" />
            )}
            <span>{exportingPdf ? 'Đang xuất PDF...' : 'Xuất PDF (A4 ngang)'}</span>
          </button>
        </div>
      </div>

      {/* Off-screen pure-white A4 Landscape template for crisp Vietnamese PDF export */}
      {report && (
        <div
          style={{
            position: 'fixed',
            left: '-9999px',
            top: 0,
            pointerEvents: 'none',
            zIndex: -1,
          }}
        >
          <div
            ref={pdfRef}
            style={{
              width: '1080px',
              background: '#FFFFFF',
              color: '#1C1F1C',
              padding: '32px 36px',
              fontFamily: '"Be Vietnam Pro", system-ui, -apple-system, sans-serif',
              boxSizing: 'border-box',
            }}
          >
            <div
              style={{
                borderBottom: '2px solid #4F6D5A',
                paddingBottom: '14px',
                marginBottom: '20px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-end',
              }}
            >
              <div>
                <div style={{ fontSize: '22px', fontWeight: 700, color: '#143220' }}>
                  BÁO CÁO TỔNG HỢP KHU VỰC PHÍA TÂY
                </div>
                <div style={{ fontSize: '12px', color: '#4E5650', marginTop: '4px' }}>
                  Gồm 3 phòng nhóm: {report.rooms.map((r) => r.workspaceName).join(' • ')}
                </div>
              </div>
              <div style={{ textAlign: 'right', fontSize: '12px', color: '#4E5650' }}>
                <div style={{ fontWeight: 700, fontSize: '14px', color: '#4F6D5A' }}>
                  {report.periodLabel}
                </div>
                <div>Ngày xuất: {formatDateVN(new Date())}</div>
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                gap: '12px',
                marginBottom: '20px',
              }}
            >
              {[
                { label: 'Tổng thành viên (đang SH)', value: report.combined.activeMembers, bg: '#D3E6D8' },
                { label: 'Báp-têm mới trong kỳ', value: report.combined.baptismsInPeriod, bg: '#EFE0D1' },
                { label: 'TB Nhóm Bàn-Chúa / tuần', value: report.combined.meetingAverages.lordsTable, bg: '#F4F1EC' },
                { label: 'TB Cầu nguyện / tuần', value: report.combined.meetingAverages.prayer, bg: '#F4F1EC' },
              ].map((card) => (
                <div
                  key={card.label}
                  style={{
                    background: card.bg,
                    borderRadius: '12px',
                    padding: '12px 16px',
                  }}
                >
                  <div style={{ fontSize: '11px', fontWeight: 600, color: '#374151' }}>
                    {card.label}
                  </div>
                  <div style={{ fontSize: '24px', fontWeight: 700, color: '#143220', marginTop: '4px' }}>
                    {card.value}
                  </div>
                </div>
              ))}
            </div>

            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                fontSize: '12px',
              }}
            >
              <thead>
                <tr style={{ background: '#4F6D5A', color: '#FFFFFF' }}>
                  <th style={{ padding: '10px 12px', textAlign: 'left', border: '1px solid #D7D1C6' }}>
                    Hạng mục
                  </th>
                  {report.rooms.map((r) => (
                    <th
                      key={r.workspaceId}
                      style={{ padding: '10px 12px', textAlign: 'right', border: '1px solid #D7D1C6' }}
                    >
                      {r.workspaceName}
                    </th>
                  ))}
                  <th
                    style={{
                      padding: '10px 12px',
                      textAlign: 'right',
                      border: '1px solid #D7D1C6',
                      background: '#395142',
                    }}
                  >
                    Tổng KV Phía Tây
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr style={{ background: '#EFE0D1', fontWeight: 700 }}>
                  <td style={{ padding: '8px 12px', border: '1px solid #D7D1C6' }}>Thành viên đang sinh hoạt</td>
                  {report.rooms.map((r) => (
                    <td key={r.workspaceId} style={{ padding: '8px 12px', textAlign: 'right', border: '1px solid #D7D1C6' }}>
                      {r.activeMembers}
                    </td>
                  ))}
                  <td style={{ padding: '8px 12px', textAlign: 'right', border: '1px solid #D7D1C6' }}>
                    {report.combined.activeMembers}
                  </td>
                </tr>
                <tr>
                  <td style={{ padding: '7px 12px', border: '1px solid #D7D1C6' }}>Tổng hồ sơ (gồm tạm ngưng)</td>
                  {report.rooms.map((r) => (
                    <td key={r.workspaceId} style={{ padding: '7px 12px', textAlign: 'right', border: '1px solid #D7D1C6' }}>
                      {r.totalMembers}
                    </td>
                  ))}
                  <td style={{ padding: '7px 12px', textAlign: 'right', fontWeight: 600, border: '1px solid #D7D1C6' }}>
                    {report.combined.totalMembers}
                  </td>
                </tr>
                <tr>
                  <td style={{ padding: '7px 12px', border: '1px solid #D7D1C6' }}>Báp-têm mới trong kỳ</td>
                  {report.rooms.map((r) => (
                    <td key={r.workspaceId} style={{ padding: '7px 12px', textAlign: 'right', border: '1px solid #D7D1C6' }}>
                      {r.baptismsInPeriod}
                    </td>
                  ))}
                  <td style={{ padding: '7px 12px', textAlign: 'right', fontWeight: 600, border: '1px solid #D7D1C6' }}>
                    {report.combined.baptismsInPeriod}
                  </td>
                </tr>
                <tr>
                  <td style={{ padding: '7px 12px', border: '1px solid #D7D1C6' }}>Số tuần có dữ liệu điểm danh</td>
                  {report.rooms.map((r) => (
                    <td key={r.workspaceId} style={{ padding: '7px 12px', textAlign: 'right', border: '1px solid #D7D1C6' }}>
                      {r.weeksWithData}/{r.totalWeeksInPeriod}
                    </td>
                  ))}
                  <td style={{ padding: '7px 12px', textAlign: 'right', border: '1px solid #D7D1C6' }}>—</td>
                </tr>
                <tr style={{ background: '#E7E2D9', fontWeight: 600 }}>
                  <td colSpan={2 + report.rooms.length} style={{ padding: '7px 12px', border: '1px solid #D7D1C6' }}>
                    Trung bình sinh hoạt / tuần theo 7 buổi nhóm
                  </td>
                </tr>
                {MEETINGS.map((mt) => (
                  <tr key={mt.key}>
                    <td style={{ padding: '7px 12px', border: '1px solid #D7D1C6' }}>TB {mt.label}</td>
                    {report.rooms.map((r) => (
                      <td key={r.workspaceId} style={{ padding: '7px 12px', textAlign: 'right', border: '1px solid #D7D1C6' }}>
                        {r.meetingAverages[mt.key]}
                      </td>
                    ))}
                    <td
                      style={{
                        padding: '7px 12px',
                        textAlign: 'right',
                        fontWeight: 700,
                        background: '#D3E6D8',
                        border: '1px solid #D7D1C6',
                      }}
                    >
                      {report.combined.meetingAverages[mt.key]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div
              style={{
                marginTop: '18px',
                paddingTop: '10px',
                borderTop: '1px solid #D7D1C6',
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '10px',
                color: '#4E5650',
              }}
            >
              <span>Hệ thống Điểm Danh Hội Thánh · Khu vực Phía Tây</span>
              <span>Trang 1/1</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
