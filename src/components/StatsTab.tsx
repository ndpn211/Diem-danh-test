import React, { useMemo, useRef, useState } from 'react';
import { FileDown, FileSpreadsheet, Loader2 } from 'lucide-react';
import {
  AttendanceWeekDoc,
  FollowUpItem,
  Member,
  MemberCategory,
  MEMBER_CATEGORIES,
  StatsPeriod,
  TargetYearDoc,
} from '../types';
import { buildStatsReport } from '../utils/statistics';
import { exportReportToPDF, exportStatsToExcel } from '../utils/export';
import { DisplayPreferences } from '../hooks/useDisplayPrefs';

interface StatsTabProps {
  members: Member[];
  groups: string[];
  attendance: Record<string, AttendanceWeekDoc>;
  targets: Record<number, TargetYearDoc>;
  followups: FollowUpItem[];
  selectedYear: number;
  onSelectYear: (y: number) => void;
  selectedMonth: number;
  onSelectMonth: (m: number) => void;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
  displayPrefs: DisplayPreferences;
}

const PERIOD_BUTTONS: { id: StatsPeriod; label: string }[] = [
  { id: 'monthly', label: 'Theo tháng' },
  { id: 'q1', label: 'Quý I' },
  { id: 'q2', label: 'Quý II' },
  { id: 'q3', label: 'Quý III' },
  { id: 'q4', label: 'Quý IV' },
  { id: 'year', label: 'Cả năm' },
];

export const StatsTab: React.FC<StatsTabProps> = ({
  members,
  groups,
  attendance,
  targets,
  followups,
  selectedYear,
  onSelectYear,
  selectedMonth,
  onSelectMonth,
  onToast,
  displayPrefs,
}) => {
  const [period, setPeriod] = useState<StatsPeriod>('q4');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | MemberCategory>('ALL');
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [exportingPdf, setExportingPdf] = useState(false);

  const exportSheetRef = useRef<HTMLDivElement>(null);

  const report = useMemo(
    () =>
      buildStatsReport({
        members,
        attendance,
        targets,
        year: selectedYear,
        period,
        selectedMonth,
        categoryFilter,
        groupFilter,
      }),
    [members, attendance, targets, selectedYear, period, selectedMonth, categoryFilter, groupFilter]
  );

  const categoryLabel = categoryFilter === 'ALL' ? 'Tất cả phân loại' : categoryFilter;
  const groupLabel = groupFilter === 'ALL' ? 'Tất cả các tổ' : groupFilter;

  const handleExportPDF = async () => {
    if (!exportSheetRef.current) return;
    setExportingPdf(true);
    try {
      const safeTitle = report.periodTitle.replace(/[^a-zA-Z0-9\u00C0-\u024F\u1EA0-\u1EF9_-]/g, '-');
      await exportReportToPDF(exportSheetRef.current, `BaoCao_TanPhu_${safeTitle}.pdf`);
      onToast('Đã xuất PDF khổ A4 ngang (giữ nguyên màu sắc) để gửi Zalo.');
    } catch (err) {
      console.error(err);
      onToast('Không thể xuất PDF trên trình duyệt này. Bạn có thể thử nút In / Lưu PDF.', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportExcel = async () => {
    try {
      await exportStatsToExcel({
        report,
        year: selectedYear,
        categoryLabel,
        groupLabel,
        members,
        attendance,
        followups,
      });
      onToast('Đã xuất file Excel (.xlsx) thành công.');
    } catch {
      onToast('Không thể xuất file Excel.', 'error');
    }
  };

  const renderReportTable = (isForExport = false) => {
    const compact = !isForExport && displayPrefs.compactMobile;
    const stickyFirst = !isForExport && displayPrefs.stickyFirstCol;
    const headPad = compact ? '7px 6px' : '10px 8px';
    const cellPad = compact ? '6px 6px' : '9px 8px';
    const firstHeadPad = isForExport ? '10px 12px' : compact ? '7px 10px' : '10px 14px';
    const firstCellPad = isForExport ? '9px 12px' : compact ? '6px 10px' : '10px 14px';

    return (
      <table
        style={{
          width: '100%',
          borderCollapse: 'collapse',
          fontSize: isForExport
            ? '13px'
            : compact
            ? 'calc(13px * var(--app-font-scale, 1))'
            : 'calc(14px * var(--app-font-scale, 1))',
          color: '#111827',
          backgroundColor: '#FFFFFF',
        }}
      >
        <thead>
          <tr>
            <th
              style={{
                border: '1px solid #CBD5E1',
                backgroundColor: '#F1F5F9',
                color: '#0F172A',
                fontWeight: 700,
                textAlign: 'left',
                padding: firstHeadPad,
                minWidth: isForExport ? '190px' : compact ? '138px' : '175px',
                position: stickyFirst ? 'sticky' : 'static',
                left: 0,
                zIndex: 10,
              }}
            >
              Hạng mục
            </th>
            <th
              style={{
                border: '1px solid #CBD5E1',
                backgroundColor: '#FDF3E3',
                color: '#8C5319',
                fontWeight: 700,
                textAlign: 'center',
                padding: headPad,
                minWidth: compact ? '74px' : '92px',
                whiteSpace: 'nowrap',
              }}
            >
              M.Tiêu {selectedYear}
            </th>
            {report.columns.map((col) => (
              <th
                key={col.id}
                style={{
                  border: '1px solid #CBD5E1',
                  backgroundColor: '#F8FAFC',
                  color: '#1E293B',
                  fontWeight: 600,
                  textAlign: 'center',
                  padding: headPad,
                  minWidth: compact ? '64px' : '78px',
                  whiteSpace: 'nowrap',
                }}
              >
                {col.label}
              </th>
            ))}
            {report.hasTarget2027 && (
              <th
                style={{
                  border: '1px solid #CBD5E1',
                  backgroundColor: '#FEF9EC',
                  color: '#7C4A10',
                  fontWeight: 700,
                  textAlign: 'center',
                  padding: headPad,
                  minWidth: compact ? '74px' : '92px',
                  whiteSpace: 'nowrap',
                }}
              >
                M.Tiêu {selectedYear + 1}
              </th>
            )}
            <th
              style={{
                border: '1px solid #CBD5E1',
                backgroundColor: '#E8F0FE',
                color: '#1E3A8A',
                fontWeight: 700,
                textAlign: 'center',
                padding: headPad,
                minWidth: compact ? '68px' : '84px',
                whiteSpace: 'nowrap',
              }}
            >
              {report.avgColumnLabel}
            </th>
            <th
              style={{
                border: '1px solid #CBD5E1',
                backgroundColor: '#FDF3E3',
                color: '#8C5319',
                fontWeight: 700,
                textAlign: 'center',
                padding: headPad,
                minWidth: compact ? '64px' : '78px',
                whiteSpace: 'nowrap',
              }}
            >
              Đạt %
            </th>
            <th
              style={{
                border: '1px solid #CBD5E1',
                backgroundColor: '#FDECEC',
                color: '#B91C1C',
                fontWeight: 700,
                textAlign: 'center',
                padding: headPad,
                minWidth: compact ? '64px' : '78px',
                whiteSpace: 'nowrap',
              }}
            >
              Còn lại
            </th>
          </tr>
        </thead>
        <tbody>
          {report.rows.map((row, idx) => {
            const isEven = idx % 2 === 1;
            const rowBg = isEven ? '#FAFBFD' : '#FFFFFF';
            return (
              <tr key={row.metricKey}>
                <td
                  style={{
                    border: '1px solid #CBD5E1',
                    backgroundColor: rowBg,
                    color: '#0F172A',
                    fontWeight: 600,
                    padding: firstCellPad,
                    position: stickyFirst ? 'sticky' : 'static',
                    left: 0,
                    zIndex: 5,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {row.label}
                </td>
                <td
                  className="tabular-nums"
                  style={{
                    border: '1px solid #CBD5E1',
                    backgroundColor: '#FDF3E3',
                    color: '#8C5319',
                    fontWeight: 700,
                    textAlign: 'center',
                    padding: cellPad,
                    fontFamily: 'var(--font-mono)',
                  }}
                >
                  {row.target2026 > 0 ? row.target2026 : '—'}
                </td>
                {row.values.map((val, cIdx) => (
                  <td
                    key={cIdx}
                    className="tabular-nums"
                    style={{
                      border: '1px solid #CBD5E1',
                      backgroundColor: rowBg,
                      color: val === null ? '#94A3B8' : '#1E293B',
                      fontWeight: 500,
                      textAlign: 'center',
                      padding: cellPad,
                      fontFamily: 'var(--font-mono)',
                    }}
                  >
                    {val === null ? '—' : val}
                  </td>
                ))}
                {report.hasTarget2027 && (
                  <td
                    className="tabular-nums"
                    style={{
                      border: '1px solid #CBD5E1',
                      backgroundColor: '#FEF9EC',
                      color: '#7C4A10',
                      fontWeight: 600,
                      textAlign: 'center',
                      padding: cellPad,
                      fontFamily: 'var(--font-mono)',
                    }}
                  >
                    {row.target2027 && row.target2027 > 0 ? row.target2027 : '—'}
                  </td>
                )}
                <td
                  className="tabular-nums"
                  style={{
                    border: '1px solid #CBD5E1',
                    backgroundColor: '#E8F0FE',
                    color: '#1E3A8A',
                    fontWeight: 700,
                    textAlign: 'center',
                    padding: cellPad,
                    fontFamily: 'var(--font-mono)',
                  }}
                >
                  {row.average}
                </td>
                <td
                  className="tabular-nums"
                  style={{
                    border: '1px solid #CBD5E1',
                    backgroundColor: '#FDF3E3',
                    color: '#8C5319',
                    fontWeight: 700,
                    textAlign: 'center',
                    padding: cellPad,
                    fontFamily: 'var(--font-mono)',
                  }}
                >
                  {row.percent === null ? '—' : `${row.percent}%`}
                </td>
                <td
                  className="tabular-nums"
                  style={{
                    border: '1px solid #CBD5E1',
                    backgroundColor: '#FDECEC',
                    color: row.remaining === 0 ? '#15803D' : '#B91C1C',
                    fontWeight: 700,
                    textAlign: 'center',
                    padding: cellPad,
                    fontFamily: 'var(--font-mono)',
                  }}
                >
                  {row.remaining === null ? '—' : row.remaining === 0 ? 'Đạt' : row.remaining}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    );
  };

  return (
    <div className="space-y-4">
      {/* Controls */}
      <div className="print-hidden bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Period rounded buttons */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {PERIOD_BUTTONS.map((btn) => {
              const active = period === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => setPeriod(btn.id)}
                  className={`min-h-[38px] px-4 rounded-full text-sm font-medium transition-colors whitespace-nowrap border ${
                    active
                      ? 'bg-[#1E3A5F] border-[#1E3A5F] text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>

          {/* Export Actions */}
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => void handleExportPDF()}
              className="min-h-[40px] inline-flex items-center gap-2 rounded-lg bg-[#8C5319] px-4 text-sm font-medium text-white hover:bg-[#734312] disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {exportingPdf ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileDown className="w-4 h-4" />
              )}
              <span>{exportingPdf ? 'Đang tạo PDF...' : 'Xuất PDF'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="min-h-[40px] inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
              <span>Xuất Excel (.xlsx)</span>
            </button>
          </div>
        </div>

        {/* Year / Month / Group selectors */}
        <div className="flex items-center gap-2.5 flex-wrap pt-2 border-t border-slate-100">
          <div className="flex items-center gap-1.5">
            <label className="text-xs font-medium text-slate-500">Năm:</label>
            <select
              value={selectedYear}
              onChange={(e) => onSelectYear(Number(e.target.value))}
              className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-800 focus:border-[#1E3A5F] focus:outline-none tabular-nums"
            >
              {[2025, 2026, 2027, 2028].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          {period === 'monthly' && (
            <div className="flex items-center gap-1.5">
              <label className="text-xs font-medium text-slate-500">Tháng:</label>
              <select
                value={selectedMonth}
                onChange={(e) => onSelectMonth(Number(e.target.value))}
                className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-800 focus:border-[#1E3A5F] focus:outline-none tabular-nums"
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={m}>
                    Tháng {m}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <label className="text-xs font-medium text-slate-500">Tổ:</label>
            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-800 focus:border-[#1E3A5F] focus:outline-none"
            >
              <option value="ALL">Tất cả các tổ</option>
              {groups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Detailed Classification Filter (EXPLICITLY NO TN+TNSV) */}
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-slate-500">Phân loại chi tiết:</div>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 sm:flex-wrap">
            <button
              type="button"
              onClick={() => setCategoryFilter('ALL')}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                categoryFilter === 'ALL'
                  ? 'bg-slate-900 border-slate-900 text-white'
                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              Tất cả
            </button>
            {MEMBER_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                  categoryFilter === cat
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* On-Screen Report Card */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Báo cáo Thống kê — {report.periodTitle}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {categoryLabel} · {groupLabel} · {report.filteredMemberCount} thành viên ·{' '}
              {report.weeksCounted} tuần có số liệu
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-[#8C5319] font-medium">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#FDF3E3] border border-[#E5C99A]" />
              M.Tiêu / Đạt %
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#1E3A8A] font-medium">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#E8F0FE] border border-[#B6CCF7]" />
              {report.avgColumnLabel}
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#B91C1C] font-medium">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#FDECEC] border border-[#F5B7B7]" />
              Còn lại
            </span>
          </div>
        </div>

        <div className={`scroll-smooth-x ${displayPrefs.compactMobile ? 'p-2 sm:p-3' : 'p-3 sm:p-4'}`}>
          {renderReportTable(false)}
        </div>

        <div className="px-5 py-3 border-t border-slate-100 text-xs text-slate-500 flex items-center justify-between gap-2 flex-wrap">
          <span>
            Mẹo: Khi xuất PDF, ứng dụng giữ nguyên toàn bộ màu sắc khổ A4 ngang để bạn gửi thẳng qua Zalo rõ nét.
          </span>
          {!report.hasTarget2027 && (
            <span>
              Nhập mục tiêu năm {selectedYear + 1} ở tab Mục tiêu để hiển thị thêm cột M.Tiêu {selectedYear + 1}.
            </span>
          )}
        </div>
      </div>

      {/* Dedicated Off-screen A4 Landscape Snapshot Node for Crisp PDF Export on Mobile & Desktop */}
      <div
        aria-hidden="true"
        style={{
          position: 'fixed',
          left: '-9999px',
          top: 0,
          width: '1080px',
          pointerEvents: 'none',
          opacity: 1,
          zIndex: -1,
        }}
      >
        <div
          ref={exportSheetRef}
          style={{
            width: '1080px',
            backgroundColor: '#FFFFFF',
            padding: '28px 32px',
            fontFamily: '"Be Vietnam Pro", system-ui, sans-serif',
            color: '#0F172A',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-end',
              borderBottom: '2px solid #1E3A5F',
              paddingBottom: '12px',
              marginBottom: '18px',
            }}
          >
            <div>
              <div style={{ fontSize: '20px', fontWeight: 700, color: '#1E3A5F' }}>
                BÁO CÁO THỐNG KÊ — ĐIỂM DANH TÂN PHÚ
              </div>
              <div style={{ fontSize: '13px', color: '#475569', marginTop: '4px' }}>
                Kỳ báo cáo: <strong>{report.periodTitle}</strong> &nbsp;·&nbsp; Phân loại:{' '}
                <strong>{categoryLabel}</strong> &nbsp;·&nbsp; Tổ: <strong>{groupLabel}</strong>
              </div>
            </div>
            <div style={{ textAlign: 'right', fontSize: '12px', color: '#475569' }}>
              <div>Ngày xuất: {new Date().toLocaleDateString('vi-VN')}</div>
              <div>
                Thành viên lọc: <strong>{report.filteredMemberCount}</strong> · Tuần có số liệu:{' '}
                <strong>{report.weeksCounted}</strong>
              </div>
            </div>
          </div>

          {renderReportTable(true)}

          <div
            style={{
              marginTop: '14px',
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: '11px',
              color: '#64748B',
            }}
          >
            <span>
              Chú thích: Vàng nâu = Mục tiêu / Đạt % &nbsp;·&nbsp; Xanh đậm = {report.avgColumnLabel} &nbsp;·&nbsp; Đỏ đậm = Còn lại cần phấn đấu
            </span>
            <span>Hội Thánh Tân Phú</span>
          </div>
        </div>
      </div>
    </div>
  );
};
