import ExcelJS from 'exceljs';
import { WorkspaceReportSnapshot } from '../services/dataService';
import { isAttending, MeetingKey, MEETINGS, WorkspaceId } from '../types';
import { formatDateVN, getWeekInfoFromKey, getWeeksInMonth, getWeeksInYear } from './dates';

export type WestRegionPeriodMode = 'month' | 'year';

export interface WorkspacePeriodSummary {
  workspaceId: WorkspaceId;
  workspaceName: string;
  totalMembers: number;
  activeMembers: number;
  inactiveMembers: number;
  baptismsInPeriod: number;
  weeksWithData: number;
  totalWeeksInPeriod: number;
  meetingAverages: Record<MeetingKey, number>;
  meetingTotals: Record<MeetingKey, number>;
  weeklyRows: Array<{
    weekKey: string;
    label: string;
    shortLabel: string;
    hasData: boolean;
    counts: Record<MeetingKey, number>;
  }>;
}

export interface WestRegionReportSummary {
  mode: WestRegionPeriodMode;
  year: number;
  month: number;
  periodLabel: string;
  filePeriodSlug: string;
  rooms: WorkspacePeriodSummary[];
  combined: {
    totalMembers: number;
    activeMembers: number;
    inactiveMembers: number;
    baptismsInPeriod: number;
    meetingAverages: Record<MeetingKey, number>;
  };
  allWeekKeys: Array<{ weekKey: string; shortLabel: string; label: string }>;
}

function emptyMeetingRecord(): Record<MeetingKey, number> {
  return {
    prayer: 0,
    gospel: 0,
    homeMeeting: 0,
    smallGroup: 0,
    lordsTable: 0,
    prophesying: 0,
    lifeStudy: 0,
  };
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function isDateInPeriod(
  isoDate: string | undefined,
  mode: WestRegionPeriodMode,
  year: number,
  month: number
): boolean {
  if (!isoDate) return false;
  const match = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return false;
  const y = Number(match[1]);
  const m = Number(match[2]);
  if (mode === 'year') return y === year;
  return y === year && m === month;
}

export function computeWestRegionReport(params: {
  snapshots: WorkspaceReportSnapshot[];
  mode: WestRegionPeriodMode;
  year: number;
  month: number;
}): WestRegionReportSummary {
  const { snapshots, mode, year, month } = params;
  const weeksInPeriod =
    mode === 'month' ? getWeeksInMonth(year, month) : getWeeksInYear(year);

  const rooms: WorkspacePeriodSummary[] = snapshots.map((snap) => {
    const activeMembers = snap.members.filter((m) => m.isActive !== false);
    const inactiveMembers = snap.members.length - activeMembers.length;
    const baptismsInPeriod = snap.members.filter((m) =>
      isDateInPeriod(m.baptismDate, mode, year, month)
    ).length;

    const meetingTotals = emptyMeetingRecord();
    let weeksWithData = 0;

    const weeklyRows = weeksInPeriod.map((w) => {
      const attDoc = snap.attendance[w.weekKey];
      const counts = emptyMeetingRecord();
      let weekHasAny = false;

      if (attDoc && attDoc.records) {
        Object.values(attDoc.records).forEach((mask) => {
          const m = Number(mask) || 0;
          if (m <= 0) return;
          weekHasAny = true;
          for (const mt of MEETINGS) {
            if (isAttending(m, mt.bit)) {
              counts[mt.key] += 1;
            }
          }
        });
      }

      if (weekHasAny) {
        weeksWithData += 1;
        for (const mt of MEETINGS) {
          meetingTotals[mt.key] += counts[mt.key];
        }
      }

      return {
        weekKey: w.weekKey,
        label: w.label,
        shortLabel: w.shortLabel,
        hasData: weekHasAny,
        counts,
      };
    });

    const meetingAverages = emptyMeetingRecord();
    for (const mt of MEETINGS) {
      meetingAverages[mt.key] =
        weeksWithData > 0 ? round1(meetingTotals[mt.key] / weeksWithData) : 0;
    }

    return {
      workspaceId: snap.workspaceId,
      workspaceName: snap.workspaceName,
      totalMembers: snap.members.length,
      activeMembers: activeMembers.length,
      inactiveMembers,
      baptismsInPeriod,
      weeksWithData,
      totalWeeksInPeriod: weeksInPeriod.length,
      meetingAverages,
      meetingTotals,
      weeklyRows,
    };
  });

  const combined = {
    totalMembers: rooms.reduce((s, r) => s + r.totalMembers, 0),
    activeMembers: rooms.reduce((s, r) => s + r.activeMembers, 0),
    inactiveMembers: rooms.reduce((s, r) => s + r.inactiveMembers, 0),
    baptismsInPeriod: rooms.reduce((s, r) => s + r.baptismsInPeriod, 0),
    meetingAverages: emptyMeetingRecord(),
  };

  for (const mt of MEETINGS) {
    combined.meetingAverages[mt.key] = round1(
      rooms.reduce((s, r) => s + r.meetingAverages[mt.key], 0)
    );
  }

  const periodLabel = mode === 'month' ? `Tháng ${month}/${year}` : `Năm ${year}`;
  const filePeriodSlug = mode === 'month' ? `T${month}_${year}` : `Nam_${year}`;

  return {
    mode,
    year,
    month,
    periodLabel,
    filePeriodSlug,
    rooms,
    combined,
    allWeekKeys: weeksInPeriod.map((w) => ({
      weekKey: w.weekKey,
      shortLabel: w.shortLabel,
      label: w.label,
    })),
  };
}

function safeSheetName(name: string): string {
  return name.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Sheet';
}

export async function exportWestRegionExcel(
  report: WestRegionReportSummary
): Promise<string> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Hệ thống Điểm Danh Hội Thánh - Khu vực Phía Tây';
  wb.created = new Date();

  const headerFill: ExcelJS.FillPattern = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF4F6D5A' },
  };
  const subHeaderFill: ExcelJS.FillPattern = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFD3E6D8' },
  };
  const totalFill: ExcelJS.FillPattern = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFEFE0D1' },
  };
  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFD7D1C6' } },
    left: { style: 'thin', color: { argb: 'FFD7D1C6' } },
    bottom: { style: 'thin', color: { argb: 'FFD7D1C6' } },
    right: { style: 'thin', color: { argb: 'FFD7D1C6' } },
  };

  // ---------- SHEET 1: TỔNG HỢP KHU VỰC PHÍA TÂY ----------
  const summarySheet = wb.addWorksheet('Tổng hợp KV Phía Tây', {
    views: [{ showGridLines: true }],
  });

  const colCount = 2 + report.rooms.length;
  summarySheet.mergeCells(1, 1, 1, colCount);
  const titleCell = summarySheet.getCell(1, 1);
  titleCell.value = 'BÁO CÁO TỔNG HỢP KHU VỰC PHÍA TÂY';
  titleCell.font = { name: 'Arial', size: 15, bold: true, color: { argb: 'FF143220' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  summarySheet.getRow(1).height = 30;

  summarySheet.mergeCells(2, 1, 2, colCount);
  const subCell = summarySheet.getCell(2, 1);
  subCell.value = `Kỳ báo cáo: ${report.periodLabel}  •  Gồm: ${report.rooms.map((r) => r.workspaceName).join(', ')}  •  Xuất ngày: ${formatDateVN(new Date())}`;
  subCell.font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF4E5650' } };
  subCell.alignment = { horizontal: 'center', vertical: 'middle' };
  summarySheet.getRow(2).height = 20;

  summarySheet.addRow([]);

  // Comparison Table Header
  const hdrRow = summarySheet.addRow([
    'Hạng mục',
    ...report.rooms.map((r) => r.workspaceName),
    'Tổng KV Phía Tây',
  ]);
  hdrRow.height = 24;
  hdrRow.eachCell((cell) => {
    cell.fill = headerFill;
    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = thinBorder;
  });
  hdrRow.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };

  const addDataRow = (label: string, values: Array<number | string>, isHighlight = false) => {
    const row = summarySheet.addRow([label, ...values]);
    row.height = 21;
    row.eachCell((cell, colNumber) => {
      cell.border = thinBorder;
      cell.font = {
        name: 'Arial',
        size: 10,
        bold: isHighlight || colNumber === colCount,
        color: { argb: 'FF1C1F1C' },
      };
      if (isHighlight) {
        cell.fill = totalFill;
      } else if (colNumber === colCount) {
        cell.fill = subHeaderFill;
      }
      cell.alignment = {
        horizontal: colNumber === 1 ? 'left' : 'right',
        vertical: 'middle',
      };
    });
  };

  addDataRow(
    'Tổng số thành viên (đang sinh hoạt)',
    [...report.rooms.map((r) => r.activeMembers), report.combined.activeMembers],
    true
  );
  addDataRow(
    'Tổng hồ sơ (gồm tạm ngưng)',
    [...report.rooms.map((r) => r.totalMembers), report.combined.totalMembers]
  );
  addDataRow(
    'Thành viên tạm ngưng',
    [...report.rooms.map((r) => r.inactiveMembers), report.combined.inactiveMembers]
  );
  addDataRow(
    `Báp-têm mới (${report.periodLabel})`,
    [...report.rooms.map((r) => r.baptismsInPeriod), report.combined.baptismsInPeriod],
    true
  );
  addDataRow(
    'Số tuần đã có dữ liệu điểm danh',
    [
      ...report.rooms.map((r) => `${r.weeksWithData}/${r.totalWeeksInPeriod}`),
      '—',
    ]
  );

  summarySheet.addRow([]);
  const mtSectionRow = summarySheet.addRow([
    'Trung bình sinh hoạt / tuần theo buổi nhóm',
    ...report.rooms.map(() => ''),
    '',
  ]);
  summarySheet.mergeCells(mtSectionRow.number, 1, mtSectionRow.number, colCount);
  mtSectionRow.getCell(1).font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF143220' } };
  mtSectionRow.getCell(1).fill = subHeaderFill;
  mtSectionRow.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };
  mtSectionRow.height = 22;

  for (const mt of MEETINGS) {
    addDataRow(`TB ${mt.label}`, [
      ...report.rooms.map((r) => r.meetingAverages[mt.key]),
      report.combined.meetingAverages[mt.key],
    ]);
  }

  // Column widths
  summarySheet.getColumn(1).width = 36;
  for (let i = 2; i <= colCount; i++) {
    summarySheet.getColumn(i).width = 20;
  }

  // ---------- SHEETS 2..4: CHI TIẾT TỪNG PHÒNG NHÓM ----------
  for (const room of report.rooms) {
    const ws = wb.addWorksheet(safeSheetName(room.workspaceName), {
      views: [{ showGridLines: true }],
    });

    const cols = 1 + MEETINGS.length;
    ws.mergeCells(1, 1, 1, cols);
    const t = ws.getCell(1, 1);
    t.value = `CHI TIẾT ĐIỂM DANH — ${room.workspaceName.toUpperCase()} (${report.periodLabel})`;
    t.font = { name: 'Arial', size: 13, bold: true, color: { argb: 'FF143220' } };
    t.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(1).height = 26;

    ws.mergeCells(2, 1, 2, cols);
    const s = ws.getCell(2, 1);
    s.value = `Thành viên đang sinh hoạt: ${room.activeMembers} (Tổng hồ sơ: ${room.totalMembers})  •  Báp-têm mới: ${room.baptismsInPeriod}  •  Tuần có dữ liệu: ${room.weeksWithData}/${room.totalWeeksInPeriod}`;
    s.font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF4E5650' } };
    s.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(2).height = 20;

    ws.addRow([]);

    const rHdr = ws.addRow(['Tuần', ...MEETINGS.map((m) => m.label)]);
    rHdr.height = 24;
    rHdr.eachCell((cell) => {
      cell.fill = headerFill;
      cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = thinBorder;
    });
    rHdr.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };

    for (const wk of room.weeklyRows) {
      const info = getWeekInfoFromKey(wk.weekKey);
      const row = ws.addRow([
        `${wk.shortLabel} (${formatDateVN(info.startDate).slice(0, 5)}–${formatDateVN(info.endDate).slice(0, 5)})`,
        ...MEETINGS.map((m) => (wk.hasData ? wk.counts[m.key] : 0)),
      ]);
      row.height = 20;
      row.eachCell((cell, colNumber) => {
        cell.border = thinBorder;
        cell.font = {
          name: 'Arial',
          size: 10,
          color: { argb: wk.hasData ? 'FF1C1F1C' : 'FF9CA3AF' },
        };
        cell.alignment = { horizontal: colNumber === 1 ? 'left' : 'right', vertical: 'middle' };
      });
    }

    const avgRow = ws.addRow([
      'Trung bình / tuần có dữ liệu',
      ...MEETINGS.map((m) => room.meetingAverages[m.key]),
    ]);
    avgRow.height = 22;
    avgRow.eachCell((cell, colNumber) => {
      cell.fill = totalFill;
      cell.border = thinBorder;
      cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF1C1F1C' } };
      cell.alignment = { horizontal: colNumber === 1 ? 'left' : 'right', vertical: 'middle' };
    });

    ws.getColumn(1).width = 28;
    for (let i = 2; i <= cols; i++) {
      ws.getColumn(i).width = 16;
    }
  }

  const fileName = `BaoCao_KhuVucPhiaTay_${report.filePeriodSlug}.xlsx`;
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);

  return fileName;
}
