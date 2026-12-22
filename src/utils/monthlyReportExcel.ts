import {
  AttendanceWeekDoc,
  isAttending,
  Member,
  MemberCategory,
  MEETING_KEY_ORDER,
} from './monthlyReportTypes';
import { getWeeksInMonth, WeekInfo } from './dates';
import { MeetingKey } from '../types';

export interface MonthlyReportSummary {
  year: number;
  month: number;
  weeks: WeekInfo[];
  recordedWeeksCount: number;
  currentActiveMembers: number;
  baptizedMembers: Member[];
  regularAttendeesCount: number;
  weeklyCounts: Record<MeetingKey, (number | null)[]>; // length 5
  averages: Record<MeetingKey, number>;
}

export interface MonthlyReportExportOptions {
  year: number;
  month: number;
  roomName?: string;
  previousTotal: number;
  addedCount: number;
  removedCount: number;
  addedNote: string;
  removedNote: string;
  regularAttendeesOverride?: number;
  baptismCountOverride?: number;
  members: Member[];
  attendance: Record<string, AttendanceWeekDoc>;
}

const REPORT_MEETING_ROWS: { stt: number; key: MeetingKey; label: string }[] = [
  { stt: 2, key: 'prayer', label: 'Nhóm cầu nguyện' },
  { stt: 3, key: 'gospel', label: 'Đi ra Phúc Âm' },
  { stt: 4, key: 'homeMeeting', label: 'Nhóm tư gia' },
  { stt: 5, key: 'smallGroup', label: 'Nhóm tổ nhỏ' },
  { stt: 6, key: 'lordsTable', label: 'Nhóm Bàn-Chúa' },
  { stt: 7, key: 'prophesying', label: 'Nói tiên tri' },
  { stt: 8, key: 'lifeStudy', label: 'Đọc NCSS' },
];

const MEETING_BITS: Record<MeetingKey, number> = {
  prayer: 1,
  gospel: 2,
  homeMeeting: 4,
  smallGroup: 8,
  lordsTable: 16,
  prophesying: 32,
  lifeStudy: 64,
};

function formatWeekRangeCompact(start: Date, end: Date): string {
  return `${start.getDate()}/${start.getMonth() + 1}-${end.getDate()}/${end.getMonth() + 1}`;
}

function getBaptizedMembersInMonth(members: Member[], year: number, month: number): Member[] {
  return members.filter((m) => {
    if (!m.baptismDate) return false;
    const parts = m.baptismDate.split('-');
    if (parts.length !== 3) return false;
    return Number(parts[0]) === year && Number(parts[1]) === month;
  });
}

export function computeMonthlyReportSummary(params: {
  year: number;
  month: number;
  members: Member[];
  attendance: Record<string, AttendanceWeekDoc>;
}): MonthlyReportSummary {
  const { year, month, members, attendance } = params;
  const activeMembers = members.filter((m) => m.isActive);
  const activeIds = new Set(activeMembers.map((m) => m.id));
  const weeks = getWeeksInMonth(year, month);

  const recordedWeekIndices = new Set<number>();
  const regularMemberIds = new Set<string>();

  const weeklyCounts: Record<MeetingKey, (number | null)[]> = {
    prayer: [null, null, null, null, null],
    gospel: [null, null, null, null, null],
    homeMeeting: [null, null, null, null, null],
    smallGroup: [null, null, null, null, null],
    lordsTable: [null, null, null, null, null],
    prophesying: [null, null, null, null, null],
    lifeStudy: [null, null, null, null, null],
  };

  for (let i = 0; i < 5; i++) {
    const w = weeks[i];
    if (!w) continue;
    const doc = attendance[w.weekKey];
    const hasRecords = !!doc && Object.keys(doc.records).length > 0;
    if (!hasRecords) continue;

    recordedWeekIndices.add(i);

    for (const key of MEETING_KEY_ORDER) {
      const bit = MEETING_BITS[key];
      let count = 0;
      activeIds.forEach((mid) => {
        const mask = doc.records[mid];
        if (mask && mask > 0) {
          regularMemberIds.add(mid);
          if (isAttending(mask, bit)) {
            count += 1;
          }
        }
      });
      weeklyCounts[key][i] = count;
    }
  }

  const averages: Record<MeetingKey, number> = {
    prayer: 0,
    gospel: 0,
    homeMeeting: 0,
    smallGroup: 0,
    lordsTable: 0,
    prophesying: 0,
    lifeStudy: 0,
  };

  for (const key of MEETING_KEY_ORDER) {
    const valid = weeklyCounts[key].filter((v): v is number => v !== null && v > 0);
    averages[key] =
      valid.length > 0
        ? Math.round(valid.reduce((sum, v) => sum + v, 0) / valid.length)
        : 0;
  }

  const baptizedMembers = getBaptizedMembersInMonth(activeMembers, year, month);

  return {
    year,
    month,
    weeks,
    recordedWeeksCount: recordedWeekIndices.size,
    currentActiveMembers: activeMembers.length,
    baptizedMembers,
    regularAttendeesCount: regularMemberIds.size,
    weeklyCounts,
    averages,
  };
}

function extractGivenName(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) return '';
  const parts = trimmed.split(/\s+/);
  return parts[parts.length - 1] ?? '';
}

function extractGender(note: string): string {
  if (!note) return '';
  if (/(^|[\s·,])Nữ([\s·,]|$)/i.test(note)) return 'Nữ';
  if (/(^|[\s·,])Nam([\s·,]|$)/i.test(note)) return 'Nam';
  return '';
}

function extractBirthYear(note: string): number | '' {
  if (!note) return '';
  const match = note.match(/NS:\s*(\d{4})/i) ?? note.match(/\b(19\d{2}|20\d{2})\b/);
  if (!match) return '';
  const yearNum = Number(match[1]);
  return Number.isFinite(yearNum) && yearNum >= 1900 && yearNum <= 2030 ? yearNum : '';
}

function deriveAgeGroup(category: MemberCategory, birthYear: number | '', reportYear: number): string {
  if (category.startsWith('SV')) return 'Sinh viên';
  if (category === 'Thiếu niên') return 'Thiếu niên';
  if (category === 'TN đi làm') return 'TN đi làm';
  if (category === 'Gia đình trẻ') return 'Gia đình trẻ';
  if (category === 'Trung lão') return 'Trung lão';

  if (typeof birthYear === 'number') {
    const age = reportYear - birthYear;
    if (age <= 12) return 'Ấu nhi';
    if (age <= 17) return 'Thiếu niên';
    if (age <= 24) return 'Sinh viên';
    if (age <= 35) return 'TN đi làm';
    if (age <= 50) return 'Gia đình trẻ';
    return 'Trung lão';
  }
  return '';
}

function formatBaptismDateVN(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function cleanNoteForBaptism(member: Member): string {
  const parts = (member.note || '')
    .split('·')
    .map((p) => p.trim())
    .filter((p) => p && !/^NS:\s*\d{4}$/i.test(p) && !/^(Nam|Nữ)$/i.test(p));
  if (member.group && !parts.includes(member.group)) {
    parts.unshift(member.group);
  }
  return parts.join(' - ');
}

export async function exportMonthlyReportExcel(
  options: MonthlyReportExportOptions
): Promise<string> {
  const ExcelJSModule = await import('exceljs');
  const ExcelJS = ExcelJSModule.default ?? ExcelJSModule;

  const {
    year,
    month,
    roomName = 'Tân Phú',
    previousTotal,
    addedCount,
    removedCount,
    addedNote,
    removedNote,
    regularAttendeesOverride,
    baptismCountOverride,
    members,
    attendance,
  } = options;

  const summary = computeMonthlyReportSummary({ year, month, members, attendance });
  const regularTotal =
    typeof regularAttendeesOverride === 'number'
      ? regularAttendeesOverride
      : summary.regularAttendeesCount;
  const baptismTotal =
    typeof baptismCountOverride === 'number'
      ? baptismCountOverride
      : summary.baptizedMembers.length;
  const currentFormulaResult = previousTotal + addedCount - removedCount;

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Điểm Danh Tân Phú';
  workbook.created = new Date();

  const sheetName = `Tháng ${month}-${year}`;
  const ws = workbook.addWorksheet(sheetName, {
    views: [{ showGridLines: true }],
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      margins: {
        left: 0.35,
        right: 0.35,
        top: 0.4,
        bottom: 0.4,
        header: 0.2,
        footer: 0.2,
      },
    },
  });

  // Palette (ARGB)
  const FONT_FAMILY = 'Times New Roman';
  const COLOR_NAVY = 'FF1E3A5F';
  const COLOR_TEXT = 'FF111827';
  const COLOR_MUTED = 'FF475569';
  const COLOR_RED = 'FFDC2626';
  const COLOR_BORDER = 'FF334155';

  const FILL_HEADER = 'FFDCE6F7'; // Xanh/tím nhạt
  const FILL_AVG = 'FFEAE4F7';    // Tím/xám nhạt cho cột Tổng & Tr.bình
  const FILL_YELLOW = 'FFFFEB3B'; // Vàng nổi bật dễ đọc khi in
  const FILL_PINK = 'FFFCE4EC';   // Hồng nhạt cho cột Tên, Tuổi, Độ tuổi
  const FILL_PINK_HEADER = 'FFF8CBD8';
  const FILL_CURRENT_ROW = 'FFFEF2F2';

  const thinBorderSide = { style: 'thin' as const, color: { argb: COLOR_BORDER } };
  const medBorderSide = { style: 'medium' as const, color: { argb: COLOR_NAVY } };
  const fullThinBorder = {
    top: thinBorderSide,
    left: thinBorderSide,
    bottom: thinBorderSide,
    right: thinBorderSide,
  };

  const applyRangeStyle = (
    r1: number,
    c1: number,
    r2: number,
    c2: number,
    fillArgb?: string,
    border = fullThinBorder
  ) => {
    for (let r = r1; r <= r2; r++) {
      for (let c = c1; c <= c2; c++) {
        const cell = ws.getCell(r, c);
        cell.border = border;
        if (fillArgb) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: fillArgb },
          };
        }
      }
    }
  };

  // Shared 10-column grid (A..J) so Table 1 and Table 2 align perfectly
  ws.columns = [
    { width: 6.5 },  // A: STT
    { width: 29 },   // B: Nội Dung / Họ và tên (đầy đủ)
    { width: 14 },   // C: Tuần 1 / Tên
    { width: 13.5 }, // D: Tuần 2 / Nam/Nữ
    { width: 13.5 }, // E: Tuần 3 / Năm sinh
    { width: 13.5 }, // F: Tuần 4 / Tuổi
    { width: 14 },   // G: Tuần 5 / Độ tuổi
    { width: 15.5 }, // H: Tổng & Tr.bình / Ngày BT
    { width: 17 },   // I: Ghi chú (1) / Nghề nghiệp
    { width: 22 },   // J: Ghi chú (2) / Ghi chú
  ];

  // =========================================================
  // 1. HEADER SECTION (Rows 1–2)
  // =========================================================
  ws.mergeCells('A1:G1');
  const titleCell = ws.getCell('A1');
  titleCell.value = 'PHIẾU THỐNG KÊ SỐ LIỆU';
  titleCell.font = { name: FONT_FAMILY, size: 19, bold: true, color: { argb: COLOR_NAVY } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.getCell('H1').value = `Tháng ${month}`;
  ws.getCell('H1').font = { name: FONT_FAMILY, size: 13, bold: true, color: { argb: COLOR_TEXT } };
  ws.getCell('H1').alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getCell('H1').border = fullThinBorder;
  ws.getCell('H1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };

  ws.mergeCells('I1:J1');
  ws.getCell('I1').value = `Năm ${year}`;
  ws.getCell('I1').font = { name: FONT_FAMILY, size: 13, bold: true, color: { argb: COLOR_TEXT } };
  ws.getCell('I1').alignment = { horizontal: 'center', vertical: 'middle' };
  applyRangeStyle(1, 9, 1, 10, 'FFF8FAFC', fullThinBorder);
  ws.getRow(1).height = 34;

  ws.mergeCells('A2:G2');
  const roomCell = ws.getCell('A2');
  roomCell.value = {
    richText: [
      {
        text: 'Tên phòng nhóm: ',
        font: { name: FONT_FAMILY, size: 13, bold: true, color: { argb: COLOR_TEXT } },
      },
      {
        text: roomName,
        font: { name: FONT_FAMILY, size: 14, bold: true, color: { argb: COLOR_RED } },
      },
    ],
  };
  roomCell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };

  ws.mergeCells('H2:J2');
  const dateNoteCell = ws.getCell('H2');
  dateNoteCell.value = `Ngày xuất: ${new Date().toLocaleDateString('vi-VN')}`;
  dateNoteCell.font = { name: FONT_FAMILY, size: 10.5, italic: true, color: { argb: COLOR_MUTED } };
  dateNoteCell.alignment = { horizontal: 'right', vertical: 'middle' };
  ws.getRow(2).height = 24;

  ws.getRow(3).height = 8;

  // =========================================================
  // 2. TABLE 1: BẢNG THỐNG KÊ SỐ LIỆU (Rows 4–17)
  // =========================================================
  ws.getRow(4).height = 38;
  ws.getCell('A4').value = 'STT';
  ws.getCell('B4').value = 'Nội Dung';

  for (let i = 0; i < 5; i++) {
    const w = summary.weeks[i];
    const colIdx = 3 + i; // C..G
    const rangeStr = w ? formatWeekRangeCompact(w.startDate, w.endDate) : ' ';
    ws.getCell(4, colIdx).value = `Tuần ${i + 1}\n(${rangeStr})`;
  }

  ws.getCell('H4').value = 'Tổng &\nTr.bình';
  ws.mergeCells('I4:J4');
  ws.getCell('I4').value = 'Ghi chú';

  for (let c = 1; c <= 10; c++) {
    const cell = ws.getCell(4, c);
    cell.font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: COLOR_TEXT } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL_HEADER } };
    cell.border = {
      top: medBorderSide,
      left: thinBorderSide,
      bottom: medBorderSide,
      right: c === 10 ? medBorderSide : thinBorderSide,
    };
  }
  ws.getCell('A4').border = {
    top: medBorderSide,
    left: medBorderSide,
    bottom: medBorderSide,
    right: thinBorderSide,
  };

  // Row 5–8: STT 1 - Tổng danh sách (4 sub-rows)
  ws.mergeCells('A5:A8');
  ws.getCell('A5').value = 1;
  ws.getCell('A5').font = { name: FONT_FAMILY, size: 11.5, bold: true, color: { argb: COLOR_TEXT } };
  ws.getCell('A5').alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells('B5:B8');
  ws.getCell('B5').value = 'Tổng danh sách';
  ws.getCell('B5').font = { name: FONT_FAMILY, size: 11.5, bold: true, color: { argb: COLOR_TEXT } };
  ws.getCell('B5').alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };

  applyRangeStyle(5, 1, 8, 2, 'FFFFFFFF');

  // Sub-row 1 (Row 5): Tổng danh sách tháng trước
  ws.mergeCells('C5:G5');
  ws.getCell('C5').value = 'Tổng danh sách tháng trước --->';
  ws.getCell('C5').font = { name: FONT_FAMILY, size: 11, italic: true, color: { argb: COLOR_TEXT } };
  ws.getCell('C5').alignment = { horizontal: 'right', vertical: 'middle' };
  ws.getCell('H5').value = previousTotal;
  ws.getCell('H5').font = { name: FONT_FAMILY, size: 11.5, bold: true, color: { argb: COLOR_TEXT } };
  ws.getCell('H5').alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getCell('H5').numFmt = '#,##0';
  ws.mergeCells('I5:J5');
  applyRangeStyle(5, 3, 5, 7);
  applyRangeStyle(5, 8, 5, 8, FILL_AVG);
  applyRangeStyle(5, 9, 5, 10);
  ws.getRow(5).height = 22;

  // Sub-row 2 (Row 6): Số thêm vào
  ws.mergeCells('C6:G6');
  ws.getCell('C6').value = 'Số thêm vào (báp-têm, chuyển đến...) --->';
  ws.getCell('C6').font = { name: FONT_FAMILY, size: 11, color: { argb: COLOR_TEXT } };
  ws.getCell('C6').alignment = { horizontal: 'right', vertical: 'middle' };
  ws.getCell('H6').value = addedCount;
  ws.getCell('H6').font = { name: FONT_FAMILY, size: 11, color: { argb: COLOR_TEXT } };
  ws.getCell('H6').alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getCell('H6').numFmt = '#,##0';
  ws.mergeCells('I6:J6');
  ws.getCell('I6').value = addedNote || '';
  ws.getCell('I6').font = { name: FONT_FAMILY, size: 10.5, color: { argb: COLOR_TEXT } };
  ws.getCell('I6').alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
  applyRangeStyle(6, 3, 6, 7);
  applyRangeStyle(6, 8, 6, 8, FILL_AVG);
  applyRangeStyle(6, 9, 6, 10);
  ws.getRow(6).height = 22;

  // Sub-row 3 (Row 7): Số giảm đi
  ws.mergeCells('C7:G7');
  ws.getCell('C7').value = 'Số giảm đi (qua đời, di trú...) --->';
  ws.getCell('C7').font = { name: FONT_FAMILY, size: 11, color: { argb: COLOR_TEXT } };
  ws.getCell('C7').alignment = { horizontal: 'right', vertical: 'middle' };
  ws.getCell('H7').value = removedCount;
  ws.getCell('H7').font = { name: FONT_FAMILY, size: 11, color: { argb: COLOR_TEXT } };
  ws.getCell('H7').alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getCell('H7').numFmt = '#,##0';
  ws.mergeCells('I7:J7');
  ws.getCell('I7').value = removedNote || '';
  ws.getCell('I7').font = { name: FONT_FAMILY, size: 10.5, color: { argb: COLOR_TEXT } };
  ws.getCell('I7').alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
  applyRangeStyle(7, 3, 7, 7);
  applyRangeStyle(7, 8, 7, 8, FILL_AVG);
  applyRangeStyle(7, 9, 7, 10);
  ws.getRow(7).height = removedNote && removedNote.length > 35 ? 32 : 22;

  // Sub-row 4 (Row 8): Tổng DANH SÁCH tháng hiện tại
  ws.mergeCells('C8:G8');
  ws.getCell('C8').value = {
    richText: [
      { text: 'Tổng ', font: { name: FONT_FAMILY, size: 11, bold: true, color: { argb: COLOR_TEXT } } },
      { text: 'DANH SÁCH', font: { name: FONT_FAMILY, size: 11, bold: true, color: { argb: COLOR_RED } } },
      { text: ' tháng hiện tại --->', font: { name: FONT_FAMILY, size: 11, bold: true, color: { argb: COLOR_TEXT } } },
    ],
  };
  ws.getCell('C8').alignment = { horizontal: 'right', vertical: 'middle' };
  ws.getCell('H8').value = { formula: 'H5+H6-H7', result: currentFormulaResult };
  ws.getCell('H8').font = { name: FONT_FAMILY, size: 12, bold: true, color: { argb: COLOR_RED } };
  ws.getCell('H8').alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getCell('H8').numFmt = '#,##0';

  ws.mergeCells('I8:J8');
  ws.getCell('I8').value = '(không tính ấu nhi, thiếu nhi)';
  ws.getCell('I8').font = { name: FONT_FAMILY, size: 10.5, italic: true, color: { argb: COLOR_RED } };
  ws.getCell('I8').alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  applyRangeStyle(8, 3, 8, 7, FILL_CURRENT_ROW);
  applyRangeStyle(8, 8, 8, 8, FILL_CURRENT_ROW);
  applyRangeStyle(8, 9, 8, 10, FILL_CURRENT_ROW);
  ws.getRow(8).height = 24;

  // Rows 9–15: STT 2..8 Activity rows
  REPORT_MEETING_ROWS.forEach((rowDef, idx) => {
    const r = 9 + idx;
    ws.getRow(r).height = 23;

    const sttCell = ws.getCell(r, 1);
    sttCell.value = rowDef.stt;
    sttCell.font = { name: FONT_FAMILY, size: 11, color: { argb: COLOR_TEXT } };
    sttCell.alignment = { horizontal: 'center', vertical: 'middle' };
    sttCell.border = fullThinBorder;

    const labelCell = ws.getCell(r, 2);
    labelCell.value = rowDef.label;
    labelCell.font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: COLOR_TEXT } };
    labelCell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    labelCell.border = fullThinBorder;

    const counts = summary.weeklyCounts[rowDef.key];
    for (let wIdx = 0; wIdx < 5; wIdx++) {
      const c = 3 + wIdx;
      const val = counts[wIdx];
      const cell = ws.getCell(r, c);
      cell.border = fullThinBorder;
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.font = { name: FONT_FAMILY, size: 11, color: { argb: COLOR_TEXT } };

      if (val !== null) {
        cell.value = val;
        cell.numFmt = '#,##0';
        // Row 7 (Nói tiên tri): highlight yellow when recorded week value = 0
        if (rowDef.key === 'prophesying' && val === 0) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: FILL_YELLOW },
          };
        }
      } else {
        cell.value = null;
      }
    }

    const avgCell = ws.getCell(r, 8);
    avgCell.value = {
      formula: `IFERROR(ROUND(AVERAGEIF(C${r}:G${r},">0"),0),0)`,
      result: summary.averages[rowDef.key],
    };
    avgCell.font = { name: FONT_FAMILY, size: 11.5, bold: true, color: { argb: COLOR_TEXT } };
    avgCell.alignment = { horizontal: 'center', vertical: 'middle' };
    avgCell.numFmt = '#,##0';
    avgCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL_AVG } };
    avgCell.border = fullThinBorder;

    ws.mergeCells(r, 9, r, 10);
    applyRangeStyle(r, 9, r, 10);
    if (rowDef.key === 'prophesying') {
      const hasZeroWeek = counts.some((v) => v === 0);
      if (hasZeroWeek) {
        ws.getCell(r, 9).value = 'Ô vàng = nghỉ/chưa nhóm (bỏ qua TB)';
        ws.getCell(r, 9).font = { name: FONT_FAMILY, size: 9.5, italic: true, color: { argb: COLOR_MUTED } };
        ws.getCell(r, 9).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      }
    }
  });

  // Row 16: STT 9 - Nhóm thường xuyên
  ws.getRow(16).height = 28;
  ws.getCell('A16').value = 9;
  ws.getCell('A16').font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: COLOR_TEXT } };
  ws.getCell('A16').alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getCell('A16').border = fullThinBorder;

  ws.getCell('B16').value = 'Nhóm thường xuyên';
  ws.getCell('B16').font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: COLOR_TEXT } };
  ws.getCell('B16').alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  ws.getCell('B16').border = fullThinBorder;

  ws.mergeCells('C16:G16');
  ws.getCell('C16').value = {
    richText: [
      { text: 'Ghi tổng ', font: { name: FONT_FAMILY, size: 10.5, color: { argb: COLOR_TEXT } } },
      { text: 'NHÓM THƯỜNG XUYÊN', font: { name: FONT_FAMILY, size: 10.5, bold: true, color: { argb: COLOR_TEXT } } },
      { text: ' vào ô màu vàng --->', font: { name: FONT_FAMILY, size: 10.5, color: { argb: COLOR_TEXT } } },
    ],
  };
  ws.getCell('C16').alignment = { horizontal: 'right', vertical: 'middle' };
  applyRangeStyle(16, 3, 16, 7);

  ws.getCell('H16').value = regularTotal;
  ws.getCell('H16').font = { name: FONT_FAMILY, size: 12, bold: true, color: { argb: COLOR_TEXT } };
  ws.getCell('H16').alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getCell('H16').numFmt = '#,##0';
  applyRangeStyle(16, 8, 16, 8, FILL_YELLOW);

  ws.mergeCells('I16:J16');
  ws.getCell('I16').value = '(kiểm tra cột "Nhóm TX" đầy đủ công thức)';
  ws.getCell('I16').font = { name: FONT_FAMILY, size: 9.5, italic: true, color: { argb: COLOR_RED } };
  ws.getCell('I16').alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  applyRangeStyle(16, 9, 16, 10);

  // Row 17: STT 10 - Số báp-têm
  ws.getRow(17).height = 26;
  ws.getCell('A17').value = 10;
  ws.getCell('A17').font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: COLOR_TEXT } };
  ws.getCell('A17').alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getCell('A17').border = fullThinBorder;

  ws.getCell('B17').value = 'Số báp-têm';
  ws.getCell('B17').font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: COLOR_TEXT } };
  ws.getCell('B17').alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  ws.getCell('B17').border = fullThinBorder;

  ws.mergeCells('C17:G17');
  ws.getCell('C17').value = {
    richText: [
      { text: 'Ghi tổng ', font: { name: FONT_FAMILY, size: 10.5, color: { argb: COLOR_TEXT } } },
      { text: 'BÁP-TEM', font: { name: FONT_FAMILY, size: 10.5, bold: true, color: { argb: COLOR_TEXT } } },
      { text: ' vào ô màu vàng --->', font: { name: FONT_FAMILY, size: 10.5, color: { argb: COLOR_TEXT } } },
    ],
  };
  ws.getCell('C17').alignment = { horizontal: 'right', vertical: 'middle' };
  applyRangeStyle(17, 3, 17, 7);

  ws.getCell('H17').value = baptismTotal;
  ws.getCell('H17').font = { name: FONT_FAMILY, size: 12, bold: true, color: { argb: COLOR_TEXT } };
  ws.getCell('H17').alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getCell('H17').numFmt = '#,##0';
  applyRangeStyle(17, 8, 17, 8, FILL_YELLOW);

  ws.mergeCells('I17:J17');
  applyRangeStyle(17, 9, 17, 10);

  // Clean outer border on Table 1 (rows 4–17, cols 1–10)
  for (let c = 1; c <= 10; c++) {
    const bot = ws.getCell(17, c);
    bot.border = { ...bot.border, bottom: medBorderSide };
  }
  for (let r = 4; r <= 17; r++) {
    const left = ws.getCell(r, 1);
    left.border = { ...left.border, left: medBorderSide };
    const right = ws.getCell(r, 10);
    right.border = { ...right.border, right: medBorderSide };
  }

  // Row 18: Blank spacer row between Table 1 and Table 2
  ws.getRow(18).height = 18;

  // =========================================================
  // 3. TABLE 2: DANH SÁCH BÁP-TEM (Rows 19–35)
  // =========================================================
  ws.getRow(19).height = 28;
  ws.mergeCells('A19:G19');
  const bapTitle = ws.getCell('A19');
  bapTitle.value = 'DANH SÁCH BÁP-TEM';
  bapTitle.font = { name: FONT_FAMILY, size: 16, bold: true, color: { argb: COLOR_NAVY } };
  bapTitle.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.getCell('H19').value = 'Ngày BT';
  ws.getCell('H19').font = { name: FONT_FAMILY, size: 10.5, bold: true, color: { argb: COLOR_TEXT } };
  ws.getCell('H19').alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getCell('H19').border = fullThinBorder;
  ws.getCell('H19').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL_HEADER } };

  ws.mergeCells('I19:J19');
  ws.getCell('I19').value = 'Ghi đúng dạng NGÀY/THÁNG/NĂM';
  ws.getCell('I19').font = { name: FONT_FAMILY, size: 10, bold: true, italic: true, color: { argb: COLOR_RED } };
  ws.getCell('I19').alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  applyRangeStyle(19, 9, 19, 10, FILL_CURRENT_ROW);

  // Table 2 Header (Row 20)
  const bapHeaders = [
    'STT',
    'Họ và tên (đầy đủ)',
    'Tên',
    'Nam/Nữ',
    'Năm sinh',
    'Tuổi',
    'Độ tuổi',
    'Ngày BT',
    'Nghề nghiệp',
    'Ghi chú',
  ];
  const pinkCols = new Set([3, 6, 7]); // Tên, Tuổi, Độ tuổi

  ws.getRow(20).height = 28;
  bapHeaders.forEach((h, idx) => {
    const c = idx + 1;
    const cell = ws.getCell(20, c);
    cell.value = h;
    cell.font = { name: FONT_FAMILY, size: 10.5, bold: true, color: { argb: COLOR_TEXT } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: pinkCols.has(c) ? FILL_PINK_HEADER : FILL_HEADER },
    };
    cell.border = {
      top: medBorderSide,
      left: c === 1 ? medBorderSide : thinBorderSide,
      bottom: medBorderSide,
      right: c === 10 ? medBorderSide : thinBorderSide,
    };
  });

  // 15 Baptism Rows (Rows 21–35)
  for (let i = 0; i < 15; i++) {
    const r = 21 + i;
    ws.getRow(r).height = 22;
    const m = summary.baptizedMembers[i];

    const birthYear = m ? extractBirthYear(m.note) : '';
    const ageVal = m && typeof birthYear === 'number' ? year - birthYear : null;
    const rowValues: (string | number | null)[] = [
      i + 1,
      m ? m.fullName : '',
      m ? extractGivenName(m.fullName) : '',
      m ? extractGender(m.note) : '',
      m ? birthYear : '',
      null, // formula handled below
      m ? deriveAgeGroup(m.category, birthYear, year) : '',
      m ? formatBaptismDateVN(m.baptismDate) : '',
      '',
      m ? cleanNoteForBaptism(m) : '',
    ];

    for (let c = 1; c <= 10; c++) {
      const cell = ws.getCell(r, c);
      if (c === 6) {
        cell.value = {
          formula: `IF(E${r}="","",${year}-E${r})`,
          ...(ageVal !== null ? { result: ageVal } : {}),
        };
      } else {
        cell.value = rowValues[c - 1];
      }

      cell.font = { name: FONT_FAMILY, size: 10.5, color: { argb: COLOR_TEXT } };
      cell.alignment = {
        horizontal: c === 2 || c === 9 || c === 10 ? 'left' : 'center',
        vertical: 'middle',
        wrapText: c === 10,
      };
      if (pinkCols.has(c)) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: FILL_PINK },
        };
      }
      cell.border = {
        top: thinBorderSide,
        left: c === 1 ? medBorderSide : thinBorderSide,
        bottom: i === 14 ? medBorderSide : thinBorderSide,
        right: c === 10 ? medBorderSide : thinBorderSide,
      };
    }
  }

  // Generate buffer and trigger browser download
  const fileName = `Phieu_Thong_Ke_Tan_Phu_Thang_${month}_${year}.xlsx`;
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return fileName;
}
