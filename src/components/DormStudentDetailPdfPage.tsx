import React from 'react';
import { MEETINGS } from '../types';
import { formatDateVN } from '../utils/dates';
import type { WestRegionReportSummary } from '../utils/westRegionReport';

interface DormStudentDetailPdfPageProps {
  report: WestRegionReportSummary;
  variant?: 'dorm' | 'combined';
}

export const DormStudentDetailPdfPage = React.forwardRef<
  HTMLDivElement,
  DormStudentDetailPdfPageProps
>(({ report, variant = 'dorm' }, ref) => {
  const isCombined = variant === 'combined';
  const details = isCombined ? report.combinedStudentDormDetails : report.dormStudentDetails;
  const cellBorder = '1px solid #CBD5E1';
  const accentColor = isCombined ? '#7A4E1D' : '#1E3A5F';
  const accentDark = isCombined ? '#5C3A14' : '#152A45';
  const altBg = isCombined ? '#FFFBEB' : '#F4F7FB';
  const totalBadgeBg = isCombined ? '#FEF3C7' : '#DBEAFE';
  const fixedColCount = isCombined ? 7 : 6;

  return (
    <div
      ref={ref}
      style={{
        width: '1120px',
        background: '#FFFFFF',
        color: '#1C1F1C',
        padding: '26px 30px',
        fontFamily: '"Be Vietnam Pro", "Segoe UI", Arial, sans-serif',
        boxSizing: 'border-box',
        marginTop: '24px',
        lineHeight: 1.36,
        breakBefore: 'page',
        pageBreakBefore: 'always',
      }}
    >
      <div
        style={{
          borderBottom: `2px solid ${accentColor}`,
          paddingBottom: '10px',
          marginBottom: '14px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          gap: '18px',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: '16.5px', fontWeight: 700, color: accentColor, whiteSpace: 'normal', wordBreak: 'break-word' }}>
            {isCombined
              ? `DANH SÁCH CHI TIẾT SINH VIÊN KHU VỰC — ${report.periodLabel.toUpperCase()}`
              : `DANH SÁCH CHI TIẾT NHÀ SINH VIÊN KHU VỰC — ${report.periodLabel.toUpperCase()}`}
          </div>
          <div style={{ fontSize: '11px', color: '#4E5650', marginTop: '3px' }}>
            {isCombined
              ? `Tổng cộng: ${details.length} thành viên (NSV + sinh viên các độ tuổi bên ngoài tại ${report.rooms.map((r) => r.workspaceName).join(' • ')}, không đếm trùng, loại trừ người đã rời đi)`
              : `Tổng cộng: ${details.length} thành viên đang ở Nhà Sinh Viên tại ${report.rooms.map((r) => r.workspaceName).join(' • ')} (loại trừ người đã rời đi)`}
          </div>
        </div>
        <div style={{ textAlign: 'right', fontSize: '10.5px', color: '#4E5650', whiteSpace: 'nowrap', flexShrink: 0 }}>
          <div style={{ fontWeight: 700, fontSize: '13px', color: accentColor }}>{report.periodLabel}</div>
          <div>Ngày xuất: {formatDateVN(new Date())}</div>
        </div>
      </div>

      {details.length === 0 ? (
        <div
          style={{
            padding: '20px',
            border: '1px dashed #CBD5E1',
            borderRadius: '10px',
            textAlign: 'center',
            fontSize: '12px',
            color: '#64748B',
          }}
        >
          {isCombined
            ? 'Chưa có thành viên thuộc nhóm Sinh viên khu vực trong kỳ báo cáo.'
            : 'Chưa có thành viên đang ở Nhà Sinh Viên trong kỳ báo cáo.'}
        </div>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9.5px' }}>
          <thead>
            <tr style={{ background: accentColor, color: '#FFFFFF', breakInside: 'avoid', pageBreakInside: 'avoid' }}>
              <th style={{ padding: '6px 4px', textAlign: 'center', border: cellBorder, width: '30px' }}>STT</th>
              <th style={{ padding: '6px 6px', textAlign: 'left', border: cellBorder, width: '148px' }}>Họ và tên</th>
              <th style={{ padding: '6px 5px', textAlign: 'left', border: cellBorder, width: '96px' }}>Phòng nhóm</th>
              <th style={{ padding: '6px 4px', textAlign: 'center', border: cellBorder, width: '48px' }}>Tổ</th>
              <th style={{ padding: '6px 4px', textAlign: 'center', border: cellBorder, width: '70px' }}>Phân loại</th>
              {isCombined && (
                <th style={{ padding: '6px 4px', textAlign: 'center', border: cellBorder, width: '48px' }}>Ở NSV</th>
              )}
              <th style={{ padding: '6px 4px', textAlign: 'center', border: cellBorder, width: '68px' }}>Báp-têm</th>
              {MEETINGS.map((mt) => (
                <th
                  key={mt.key}
                  style={{
                    padding: '6px 4px',
                    textAlign: 'center',
                    border: cellBorder,
                    whiteSpace: 'normal',
                    wordBreak: 'break-word',
                    lineHeight: 1.25,
                  }}
                >
                  {mt.label}
                </th>
              ))}
              <th style={{ padding: '6px 5px', textAlign: 'center', border: cellBorder, background: accentDark, width: '56px' }}>
                Tổng lượt
              </th>
            </tr>
          </thead>
          <tbody style={{ fontVariantNumeric: 'tabular-nums' }}>
            {details.map((st, idx) => (
              <tr
                key={st.id}
                style={{
                  background: idx % 2 === 1 ? altBg : '#FFFFFF',
                  breakInside: 'avoid',
                  pageBreakInside: 'avoid',
                }}
              >
                <td style={{ padding: '4.5px 4px', textAlign: 'center', border: cellBorder }}>{idx + 1}</td>
                <td style={{ padding: '4.5px 6px', border: cellBorder, fontWeight: 600, whiteSpace: 'normal', wordBreak: 'break-word' }}>
                  {st.fullName}
                </td>
                <td style={{ padding: '4.5px 5px', border: cellBorder, whiteSpace: 'normal', wordBreak: 'break-word' }}>
                  {st.workspaceName}
                </td>
                <td style={{ padding: '4.5px 4px', textAlign: 'center', border: cellBorder }}>{st.group || '—'}</td>
                <td style={{ padding: '4.5px 4px', textAlign: 'center', border: cellBorder, whiteSpace: 'normal', wordBreak: 'break-word' }}>
                  {st.category || '—'}
                </td>
                {isCombined && (
                  <td
                    style={{
                      padding: '4.5px 4px',
                      textAlign: 'center',
                      border: cellBorder,
                      fontWeight: st.inDorm ? 700 : 400,
                      color: st.inDorm ? '#0369A1' : '#64748B',
                    }}
                  >
                    {st.inDorm ? 'Có' : 'Không'}
                  </td>
                )}
                <td style={{ padding: '4.5px 4px', textAlign: 'center', border: cellBorder }}>
                  {st.baptismDate ? formatDateVN(st.baptismDate) : '—'}
                </td>
                {MEETINGS.map((mt) => (
                  <td
                    key={mt.key}
                    style={{
                      padding: '4.5px 4px',
                      textAlign: 'center',
                      border: cellBorder,
                      color: (st.meetingCounts[mt.key] ?? 0) > 0 ? '#1C1F1C' : '#94A3B8',
                      fontWeight: (st.meetingCounts[mt.key] ?? 0) > 0 ? 600 : 400,
                    }}
                  >
                    {st.meetingCounts[mt.key] ?? 0}
                  </td>
                ))}
                <td
                  style={{
                    padding: '4.5px 5px',
                    textAlign: 'center',
                    border: cellBorder,
                    fontWeight: 700,
                    background: totalBadgeBg,
                    color: accentColor,
                  }}
                >
                  {st.totalVisits}
                </td>
              </tr>
            ))}
            <tr
              style={{
                background: '#EFE0D1',
                fontWeight: 700,
                breakInside: 'avoid',
                pageBreakInside: 'avoid',
              }}
            >
              <td colSpan={fixedColCount} style={{ padding: '6px 8px', textAlign: 'right', border: cellBorder }}>
                Tổng cộng ({details.length} người)
              </td>
              {MEETINGS.map((mt) => (
                <td key={mt.key} style={{ padding: '6px 4px', textAlign: 'center', border: cellBorder }}>
                  {details.reduce((sum, st) => sum + (st.meetingCounts[mt.key] ?? 0), 0)}
                </td>
              ))}
              <td style={{ padding: '6px 5px', textAlign: 'center', border: cellBorder, background: totalBadgeBg, color: accentColor }}>
                {details.reduce((sum, st) => sum + st.totalVisits, 0)}
              </td>
            </tr>
          </tbody>
        </table>
      )}

      <div
        style={{
          marginTop: '12px',
          paddingTop: '8px',
          borderTop: '1px solid #CBD5E1',
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: '9.5px',
          color: '#4E5650',
        }}
      >
        <span>
          {isCombined
            ? 'Khu vực Phía Tây — Sinh viên khu vực (Trang 2/2: Danh sách chi tiết)'
            : 'Khu vực Phía Tây — Nhà sinh viên khu vực (Trang 2/2: Danh sách chi tiết)'}
        </span>
        <span>{report.periodLabel}</span>
      </div>
    </div>
  );
});

DormStudentDetailPdfPage.displayName = 'DormStudentDetailPdfPage';
