import {
  AttendanceWeekDoc,
  createEmptyTargets,
  createSafeId,
  MeetingKey,
  MEETINGS,
  Member,
  MemberCategory,
  MEMBER_CATEGORIES,
  MetricKey,
  METRICS,
  TargetYearDoc,
} from '../types';
import { buildWeekKey, getTodayWeekKey, getWeekInfoFromDate, getWeekInfoFromKey } from './dates';

export type ImportSheetType = 'members' | 'attendance' | 'targets';

export interface ImportIssue {
  sheet: string;
  row?: number; // 1-based Excel row number (header = 1)
  severity: 'error' | 'warning';
  message: string;
}

export interface ParsedMemberRow {
  rowNumber: number;
  id: string; // existing member ID if matched, or newly generated safe ID
  isUpdate: boolean;
  fullName: string;
  group: string;
  category: MemberCategory;
  baptismDate: string; // YYYY-MM-DD or ''
  phone: string;
  note: string;
  isActive: boolean;
}

export interface ParsedAttendanceRow {
  rowNumber: number;
  weekKey: string;
  year: number;
  month: number;
  memberId: string;
  memberName: string;
  bitmask: number;
  presentLabels: string[];
  regularFlag?: boolean;
  baptismFlag?: boolean;
  baptismDateHint?: string; // YYYY-MM-DD if baptism marked on this row
}

export interface ParsedTargetRow {
  rowNumber: number;
  year: number;
  metricKey: MetricKey;
  metricLabel: string;
  annual: number;
  monthly: number;
}

export interface ParsedImportResult {
  fileName: string;
  detectedSheets: ImportSheetType[];
  members: ParsedMemberRow[];
  attendanceRows: ParsedAttendanceRow[];
  attendanceWeeks: AttendanceWeekDoc[]; // aggregated per weekKey
  targetRows: ParsedTargetRow[];
  targetYears: TargetYearDoc[]; // aggregated per year
  issues: ImportIssue[];
  totalValidRows: number;
  hasBlockingErrors: boolean;
}

// ---------- Normalization Helpers ----------

export function normalizeText(input: unknown): string {
  return String(input ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizePersonName(name: string): string {
  return normalizeText(name).replace(/\s+/g, ' ');
}

function clip(val: string, max: number): string {
  return val.trim().slice(0, max);
}

function parseBoolCell(val: unknown): boolean | null {
  if (val === undefined || val === null || val === '') return null;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val > 0;
  const s = normalizeText(val);
  if (!s) return null;
  if (['1', 'co', 'x', 'true', 'yes', 'y', 'ok', 'du', 'dat', 'v', 'check'].includes(s)) {
    return true;
  }
  if (['0', 'khong', 'k', 'false', 'no', 'n', 'vang', 'o'].includes(s)) {
    return false;
  }
  if (String(val).includes('✓') || String(val).includes('✔')) return true;
  return null;
}

function parseNumberCell(val: unknown): number | null {
  if (val === undefined || val === null || val === '') return null;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const cleaned = String(val).trim().replace(/,/g, '.').replace(/[^0-9.-]/g, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function excelSerialToDate(serial: number): Date | null {
  if (!Number.isFinite(serial) || serial < 20000 || serial > 90000) return null;
  // Excel epoch starts 1899-12-30
  const utcMs = Math.round((serial - 25569) * 86400 * 1000);
  const d = new Date(utcMs);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function formatIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseDateCellToIso(val: unknown): string {
  if (val === undefined || val === null || val === '') return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return formatIsoDate(val);
  }
  if (typeof val === 'number') {
    const d = excelSerialToDate(val);
    return d ? formatIsoDate(d) : '';
  }
  const s = String(val).trim();
  if (!s) return '';

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && day >= 1 && day <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const vnMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (vnMatch) {
    const day = Number(vnMatch[1]);
    const m = Number(vnMatch[2]);
    const y = Number(vnMatch[3]);
    if (y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && day >= 1 && day <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  return '';
}

function parseWeekOrDateCell(
  val: unknown
): { weekKey: string; year: number; month: number; isoDate?: string } | null {
  if (val === undefined || val === null || val === '') return null;

  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const info = getWeekInfoFromDate(val);
    return { weekKey: info.weekKey, year: info.year, month: info.month, isoDate: formatIsoDate(val) };
  }

  if (typeof val === 'number') {
    const d = excelSerialToDate(val);
    if (!d) return null;
    const info = getWeekInfoFromDate(d);
    return { weekKey: info.weekKey, year: info.year, month: info.month, isoDate: formatIsoDate(d) };
  }

  const s = String(val).trim();
  if (!s) return null;

  // 2026-W52 or 2026-W5 or 2026W52
  const wMatch = s.match(/^(\d{4})[- ]?[Ww](\d{1,2})$/);
  if (wMatch) {
    const year = Number(wMatch[1]);
    const wk = Number(wMatch[2]);
    if (year >= 2020 && year <= 2100 && wk >= 1 && wk <= 53) {
      const weekKey = buildWeekKey(year, wk);
      const info = getWeekInfoFromKey(weekKey);
      return { weekKey: info.weekKey, year: info.year, month: info.month };
    }
  }

  // Tuần 52/2026 or T52-2026
  const vnWeekMatch = s.match(/^(?:tuan|t)\s*(\d{1,2})\s*[-/]\s*(\d{4})$/i);
  if (vnWeekMatch) {
    const wk = Number(vnWeekMatch[1]);
    const year = Number(vnWeekMatch[2]);
    if (year >= 2020 && year <= 2100 && wk >= 1 && wk <= 53) {
      const weekKey = buildWeekKey(year, wk);
      const info = getWeekInfoFromKey(weekKey);
      return { weekKey: info.weekKey, year: info.year, month: info.month };
    }
  }

  // Date string (YYYY-MM-DD or DD/MM/YYYY)
  const isoDate = parseDateCellToIso(s);
  if (isoDate) {
    const [y, m, d] = isoDate.split('-').map(Number);
    const info = getWeekInfoFromDate(new Date(y, m - 1, d));
    if (info.year >= 2020 && info.year <= 2100) {
      return { weekKey: info.weekKey, year: info.year, month: info.month, isoDate };
    }
  }

  return null;
}

function resolveMemberCategory(raw: unknown): { category: MemberCategory; matched: boolean } {
  const s = normalizeText(raw);
  if (!s) return { category: 'Mới', matched: true };

  // Direct match against MEMBER_CATEGORIES
  for (const cat of MEMBER_CATEGORIES) {
    if (normalizeText(cat) === s) {
      return { category: cat, matched: true };
    }
  }

  // Fuzzy Vietnamese aliases
  if (s === 'sv 1' || s === 'sinh vien 1' || s === 'nam 1') return { category: 'SV1', matched: true };
  if (s === 'sv 2' || s === 'sinh vien 2' || s === 'nam 2') return { category: 'SV2', matched: true };
  if (s === 'sv 3' || s === 'sinh vien 3' || s === 'nam 3') return { category: 'SV3', matched: true };
  if (s === 'sv 4' || s === 'sinh vien 4' || s === 'nam 4') return { category: 'SV4', matched: true };
  if (s === 'sv 5' || s === 'sinh vien 5' || s === 'nam 5') return { category: 'SV5', matched: true };
  if (s === 'sv 6' || s === 'sinh vien 6' || s === 'nam 6') return { category: 'SV6', matched: true };
  if (s.includes('thieu nien') || s === 'tn' || s === 'teen' || s === 'thieu nhi') {
    return { category: 'Thiếu niên', matched: true };
  }
  if (s.includes('di lam') || s.includes('thanh nien') || s === 'tndl') {
    return { category: 'TN đi làm', matched: true };
  }
  if (s.includes('gia dinh') || s === 'gdt') return { category: 'Gia đình trẻ', matched: true };
  if (s.includes('trung lao') || s.includes('trung nien') || s.includes('cao tuoi') || s === 'tl' || s === 'tlao') {
    return { category: 'Trung lão', matched: true };
  }
  if (s.includes('moi') || s.includes('tan tin')) return { category: 'Mới', matched: true };

  return { category: 'Mới', matched: false };
}

function resolveMetricKey(raw: unknown): MetricKey | null {
  const s = normalizeText(raw);
  if (!s) return null;

  for (const m of METRICS) {
    if (normalizeText(m.key) === s || normalizeText(m.label) === s) {
      return m.key;
    }
  }

  if (s.includes('thanh vien') || s.includes('tong so') || s === 'so luong') return 'totalMembers';
  if (s.includes('bap tem') || s.includes('baptem')) return 'baptism';
  if (s.includes('thanh do moi') || s.includes('nguoi moi') || s.includes('tin do moi')) {
    return 'newBelievers';
  }
  if (s.includes('cau nguyen') || s === 'c nguyen') return 'prayer';
  if (s.includes('phuc am') || s.includes('truyen giao')) return 'gospel';
  if (s.includes('tu gia')) return 'homeMeeting';
  if (s.includes('to nho') || s.includes('nhom nho')) return 'smallGroup';
  if (s.includes('ban chua') || s.includes('chu nhat') || s.includes('le be banh')) {
    return 'lordsTable';
  }
  if (s.includes('tien tri')) return 'prophesying';
  if (s.includes('ncss') || s.includes('nghien cuu su song') || s.includes('doc kinh thanh')) {
    return 'lifeStudy';
  }

  return null;
}

function findColumnIndex(headers: string[], candidates: string[]): number {
  const normHeaders = headers.map((h) => normalizeText(h));
  for (const cand of candidates) {
    const normCand = normalizeText(cand);
    const exact = normHeaders.findIndex((h) => h === normCand);
    if (exact !== -1) return exact;
  }
  for (const cand of candidates) {
    const normCand = normalizeText(cand);
    const partial = normHeaders.findIndex((h) => h && h.includes(normCand));
    if (partial !== -1) return partial;
  }
  return -1;
}

function detectSheetType(sheetName: string, headers: string[]): ImportSheetType | null {
  const normName = normalizeText(sheetName);
  if (normName === 'thanhvien' || normName.includes('thanh vien') || normName === 'members') {
    return 'members';
  }
  if (normName === 'diemdanh' || normName.includes('diem danh') || normName === 'attendance') {
    return 'attendance';
  }
  if (normName === 'muctieu' || normName.includes('muc tieu') || normName === 'targets') {
    return 'targets';
  }

  // Fallback: detect from header columns (critical for single-sheet .csv files)
  const normHeaders = headers.map((h) => normalizeText(h));
  const hasName = normHeaders.some((h) => h.includes('ho ten') || h.includes('ho va ten'));
  const hasDateOrWeek = normHeaders.some((h) => h.includes('ngay') || h.includes('tuan'));
  const hasMeetingCol = normHeaders.some(
    (h) => h.includes('cau nguyen') || h.includes('ban chua') || h.includes('phuc am') || h.includes('ncss')
  );
  const hasTargetCol = normHeaders.some(
    (h) => h.includes('muc tieu') || h.includes('hang muc')
  );

  if (hasTargetCol) return 'targets';
  if (hasMeetingCol || (hasName && hasDateOrWeek)) return 'attendance';
  if (hasName) return 'members';
  return null;
}

// ---------- 1. Download Template (.xlsx) ----------

export async function downloadExcelTemplate(): Promise<void> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const sampleWeek = getTodayWeekKey();

  // Sheet 1: ThanhVien
  const membersAoA: (string | number)[][] = [
    ['Họ tên', 'Nhóm/Phân loại', 'Tổ', 'Ngày báp-têm', 'Số điện thoại', 'Ghi chú'],
    ['Nguyễn Minh Khôi', 'Gia đình trẻ', 'Tổ 1', '2021-05-16', '0903123456', 'Phụ trách tổ 1'],
    ['Trần Thảo Vy', 'SV2', 'Tổ 2', '2024-08-18', '0918456789', 'ĐH Kinh tế'],
    ['Lê Quốc Bảo', 'Thiếu niên', 'Tổ 1', '', '0932987654', 'Học sinh lớp 11'],
    ['Phạm Văn Hùng', 'Trung lão', 'Tổ 3', '2018-03-10', '0909112233', 'Nhóm tư gia tối thứ 5'],
  ];
  const wsMembers = XLSX.utils.aoa_to_sheet(membersAoA);
  wsMembers['!cols'] = [
    { wch: 24 },
    { wch: 18 },
    { wch: 12 },
    { wch: 15 },
    { wch: 16 },
    { wch: 30 },
  ];
  XLSX.utils.book_append_sheet(wb, wsMembers, 'ThanhVien');

  // Sheet 2: DiemDanh
  const attendanceAoA: (string | number)[][] = [
    [
      'Ngày/Tuần',
      'Họ tên',
      'Cầu nguyện',
      'Phúc âm',
      'Tư gia',
      'Tổ nhỏ',
      'Bàn Chúa',
      'Nói tiên tri',
      'Đọc NCSS',
      'Thường xuyên',
      'Báp-têm',
    ],
    [sampleWeek, 'Nguyễn Minh Khôi', 1, 1, 1, 1, 1, 1, 1, 'Có', ''],
    [sampleWeek, 'Trần Thảo Vy', 1, 0, 1, 1, 1, 0, 1, 'Có', ''],
    ['20/12/2026', 'Lê Quốc Bảo', 'Có', 'Không', 'Có', 'Có', 'Có', 'Không', 'Có', 'Có', '2026-12-20'],
  ];
  const wsAtt = XLSX.utils.aoa_to_sheet(attendanceAoA);
  wsAtt['!cols'] = [
    { wch: 14 },
    { wch: 24 },
    { wch: 12 },
    { wch: 11 },
    { wch: 10 },
    { wch: 10 },
    { wch: 11 },
    { wch: 12 },
    { wch: 11 },
    { wch: 13 },
    { wch: 13 },
  ];
  XLSX.utils.book_append_sheet(wb, wsAtt, 'DiemDanh');

  // Sheet 3: MucTieu
  const yearNow = new Date().getFullYear();
  const targetYear = yearNow >= 2026 ? yearNow : 2026;
  const targetsAoA: (string | number)[][] = [
    ['Năm', 'Hạng mục', 'Mục tiêu năm', 'Mục tiêu tháng'],
    [targetYear, 'Tổng số thành viên', 60, 5],
    [targetYear, 'Báp-têm mới', 12, 1],
    [targetYear, 'Thánh đồ mới', 15, 2],
    [targetYear, 'Cầu nguyện', 28, 25],
    [targetYear, 'Đi ra Phúc Âm', 24, 20],
    [targetYear, 'Nhóm tư gia', 38, 35],
    [targetYear, 'Nhóm tổ nhỏ', 42, 38],
    [targetYear, 'Nhóm Bàn-Chúa', 50, 46],
    [targetYear, 'Nói tiên tri', 25, 22],
    [targetYear, 'Đọc NCSS', 40, 36],
  ];
  const wsTargets = XLSX.utils.aoa_to_sheet(targetsAoA);
  wsTargets['!cols'] = [{ wch: 10 }, { wch: 24 }, { wch: 16 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, wsTargets, 'MucTieu');

  XLSX.writeFile(wb, 'Mau_NhapDuLieu_DiemDanhTanPhu.xlsx');
}

// ---------- 2. Parse & Validate (.xlsx / .csv) ----------

export async function parseImportFile(
  file: File,
  existingMembers: Member[]
): Promise<ParsedImportResult> {
  const XLSX = await import('xlsx');
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false });

  const issues: ImportIssue[] = [];
  const detectedSheets: ImportSheetType[] = [];

  // Map sheets by type first so ThanhVien is always processed BEFORE DiemDanh
  const sheetsByType: Partial<Record<ImportSheetType, { name: string; rows: unknown[][] }>> = {};

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;
    const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      blankrows: false,
    });
    if (rawRows.length === 0) continue;

    const headerRow = (rawRows[0] || []).map((c) => String(c ?? '').trim());
    const type = detectSheetType(sheetName, headerRow);
    if (!type) {
      issues.push({
        sheet: sheetName,
        severity: 'warning',
        message: `Bỏ qua sheet "${sheetName}" vì không khớp mẫu ThanhVien, DiemDanh hoặc MucTieu.`,
      });
      continue;
    }

    if (!sheetsByType[type]) {
      sheetsByType[type] = { name: sheetName, rows: rawRows };
      detectedSheets.push(type);
    }
  }

  if (detectedSheets.length === 0) {
    issues.push({
      sheet: file.name,
      severity: 'error',
      message:
        'Không tìm thấy sheet hoặc cột dữ liệu hợp lệ. Vui lòng dùng file mẫu gồm các sheet ThanhVien, DiemDanh hoặc MucTieu.',
    });
    return {
      fileName: file.name,
      detectedSheets: [],
      members: [],
      attendanceRows: [],
      attendanceWeeks: [],
      targetRows: [],
      targetYears: [],
      issues,
      totalValidRows: 0,
      hasBlockingErrors: true,
    };
  }

  // Lookup maps for matching existing & newly parsed members
  const existingById = new Map<string, Member>();
  const existingByName = new Map<string, Member>();
  existingMembers.forEach((m) => {
    existingById.set(m.id, m);
    existingByName.set(normalizePersonName(m.fullName), m);
  });

  const parsedMembers: ParsedMemberRow[] = [];
  const parsedMemberById = new Map<string, ParsedMemberRow>();
  const parsedMemberByName = new Map<string, ParsedMemberRow>();

  // --- Parse ThanhVien ---
  const memberSheet = sheetsByType.members;
  if (memberSheet) {
    const headers = (memberSheet.rows[0] || []).map((c) => String(c ?? '').trim());
    const nameIdx = findColumnIndex(headers, ['Họ tên', 'Họ và tên', 'Ho ten', 'Ten', 'Full name']);
    const idIdx = findColumnIndex(headers, ['ID', 'ID thành viên', 'Mã thành viên', 'Member ID']);
    const catIdx = findColumnIndex(headers, ['Nhóm/Phân loại', 'Phân loại', 'Nhóm', 'Category']);
    const groupIdx = findColumnIndex(headers, ['Tổ', 'Tổ nhỏ', 'Group']);
    const baptismIdx = findColumnIndex(headers, ['Ngày báp-têm', 'Báp-têm', 'Ngay bap tem']);
    const phoneIdx = findColumnIndex(headers, ['Số điện thoại', 'Điện thoại', 'SĐT', 'Phone']);
    const noteIdx = findColumnIndex(headers, ['Ghi chú', 'Note']);
    const activeIdx = findColumnIndex(headers, ['Thường xuyên', 'Hoạt động', 'Active']);

    if (nameIdx === -1) {
      issues.push({
        sheet: memberSheet.name,
        row: 1,
        severity: 'error',
        message: 'Thiếu cột bắt buộc "Họ tên" (hoặc "Họ và tên").',
      });
    } else {
      for (let r = 1; r < memberSheet.rows.length; r++) {
        const row = memberSheet.rows[r] || [];
        const isCompletelyEmpty = row.every((c) => String(c ?? '').trim() === '');
        if (isCompletelyEmpty) continue;

        const rowNum = r + 1;
        const fullName = clip(String(row[nameIdx] ?? ''), 100);
        if (!fullName) {
          issues.push({
            sheet: memberSheet.name,
            row: rowNum,
            severity: 'error',
            message: `Dòng ${rowNum}: Thiếu "Họ tên" thành viên.`,
          });
          continue;
        }

        const rawId = idIdx !== -1 ? String(row[idIdx] ?? '').trim() : '';
        const normName = normalizePersonName(fullName);

        // Match existing member by explicit ID or normalized full name
        const matchedExisting =
          (rawId && existingById.get(rawId)) || existingByName.get(normName) || null;

        // Avoid duplicate rows inside the same uploaded sheet
        const alreadyInFile = parsedMemberByName.get(normName);

        const rawCat = catIdx !== -1 ? row[catIdx] : '';
        const { category, matched: catMatched } = resolveMemberCategory(rawCat);
        if (rawCat && !catMatched) {
          issues.push({
            sheet: memberSheet.name,
            row: rowNum,
            severity: 'warning',
            message: `Dòng ${rowNum} (${fullName}): Phân loại "${String(rawCat)}" chưa chuẩn, tự động gán thành "Mới".`,
          });
        }

        const rawGroup = groupIdx !== -1 ? clip(String(row[groupIdx] ?? ''), 40) : '';
        const group = rawGroup || matchedExisting?.group || 'Chưa phân tổ';

        const rawBaptism = baptismIdx !== -1 ? row[baptismIdx] : '';
        const parsedBaptism = parseDateCellToIso(rawBaptism);
        if (rawBaptism && !parsedBaptism) {
          issues.push({
            sheet: memberSheet.name,
            row: rowNum,
            severity: 'warning',
            message: `Dòng ${rowNum} (${fullName}): Ngày báp-têm "${String(rawBaptism)}" chưa đúng định dạng (YYYY-MM-DD hoặc DD/MM/YYYY), bỏ trống trường này.`,
          });
        }

        const phone = phoneIdx !== -1 ? clip(String(row[phoneIdx] ?? ''), 24) : matchedExisting?.phone || '';
        const note = noteIdx !== -1 ? clip(String(row[noteIdx] ?? ''), 300) : matchedExisting?.note || '';
        const activeCell = activeIdx !== -1 ? parseBoolCell(row[activeIdx]) : null;
        const isActive = activeCell === null ? (matchedExisting ? matchedExisting.isActive : true) : activeCell;

        const memberId =
          alreadyInFile?.id ||
          matchedExisting?.id ||
          (rawId ? rawId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) : createSafeId('m'));

        const parsedRow: ParsedMemberRow = {
          rowNumber: rowNum,
          id: memberId,
          isUpdate: !!matchedExisting,
          fullName,
          group,
          category,
          baptismDate: parsedBaptism || matchedExisting?.baptismDate || '',
          phone,
          note,
          isActive,
        };

        if (alreadyInFile) {
          // Overwrite earlier duplicate row in file with latest row
          const idx = parsedMembers.findIndex((x) => x.id === alreadyInFile.id);
          if (idx !== -1) parsedMembers[idx] = parsedRow;
        } else {
          parsedMembers.push(parsedRow);
        }
        parsedMemberById.set(memberId, parsedRow);
        parsedMemberByName.set(normName, parsedRow);
      }
    }
  }

  // --- Parse DiemDanh ---
  const parsedAttendanceRows: ParsedAttendanceRow[] = [];
  const weekMap = new Map<string, AttendanceWeekDoc>();
  const attSheet = sheetsByType.attendance;

  if (attSheet) {
    const headers = (attSheet.rows[0] || []).map((c) => String(c ?? '').trim());
    const dateIdx = findColumnIndex(headers, ['Ngày/Tuần', 'Tuần', 'Ngày', 'Week', 'Date']);
    const nameIdx = findColumnIndex(headers, ['Họ tên', 'Họ và tên', 'Ho ten', 'Thành viên', 'Name']);
    const idIdx = findColumnIndex(headers, ['ID thành viên', 'ID', 'Member ID']);

    const meetingColIdx: Record<MeetingKey, number> = {
      prayer: findColumnIndex(headers, ['Cầu nguyện', 'C.Nguyện', 'Prayer']),
      gospel: findColumnIndex(headers, ['Đi ra Phúc Âm', 'Phúc âm', 'Gospel']),
      homeMeeting: findColumnIndex(headers, ['Nhóm tư gia', 'Tư gia', 'Home']),
      smallGroup: findColumnIndex(headers, ['Nhóm tổ nhỏ', 'Tổ nhỏ', 'Small group']),
      lordsTable: findColumnIndex(headers, ['Nhóm Bàn-Chúa', 'Bàn Chúa', 'Bàn-Chúa', 'Lords table']),
      prophesying: findColumnIndex(headers, ['Nói tiên tri', 'Tiên tri', 'Prophesying']),
      lifeStudy: findColumnIndex(headers, ['Đọc NCSS', 'NCSS', 'Life study']),
    };

    const regularIdx = findColumnIndex(headers, ['Thường xuyên', 'Thuong xuyen']);
    const baptismIdx = findColumnIndex(headers, ['Báp-têm', 'Bap tem', 'Baptism']);

    const hasAnyMeetingCol = Object.values(meetingColIdx).some((i) => i !== -1);

    if (dateIdx === -1) {
      issues.push({
        sheet: attSheet.name,
        row: 1,
        severity: 'error',
        message: 'Thiếu cột bắt buộc "Ngày/Tuần" (vd: 2026-W52 hoặc 20/12/2026).',
      });
    }
    if (nameIdx === -1 && idIdx === -1) {
      issues.push({
        sheet: attSheet.name,
        row: 1,
        severity: 'error',
        message: 'Thiếu cột bắt buộc "Họ tên" hoặc "ID thành viên".',
      });
    }
    if (!hasAnyMeetingCol) {
      issues.push({
        sheet: attSheet.name,
        row: 1,
        severity: 'error',
        message:
          'Không tìm thấy cột buổi nhóm nào (Cầu nguyện, Phúc âm, Tư gia, Tổ nhỏ, Bàn Chúa, Nói tiên tri, Đọc NCSS).',
      });
    }

    if (dateIdx !== -1 && (nameIdx !== -1 || idIdx !== -1) && hasAnyMeetingCol) {
      for (let r = 1; r < attSheet.rows.length; r++) {
        const row = attSheet.rows[r] || [];
        const isCompletelyEmpty = row.every((c) => String(c ?? '').trim() === '');
        if (isCompletelyEmpty) continue;

        const rowNum = r + 1;
        const weekParsed = parseWeekOrDateCell(row[dateIdx]);
        if (!weekParsed) {
          issues.push({
            sheet: attSheet.name,
            row: rowNum,
            severity: 'error',
            message: `Dòng ${rowNum}: Ngày/Tuần "${String(row[dateIdx] ?? '')}" không hợp lệ (hỗ trợ YYYY-Www, DD/MM/YYYY hoặc YYYY-MM-DD).`,
          });
          continue;
        }

        const rawName = nameIdx !== -1 ? String(row[nameIdx] ?? '').trim() : '';
        const rawId = idIdx !== -1 ? String(row[idIdx] ?? '').trim() : '';

        if (!rawName && !rawId) {
          issues.push({
            sheet: attSheet.name,
            row: rowNum,
            severity: 'error',
            message: `Dòng ${rowNum}: Thiếu "Họ tên" hoặc "ID thành viên".`,
          });
          continue;
        }

        const normName = rawName ? normalizePersonName(rawName) : '';
        const matchedMember =
          (rawId && (parsedMemberById.get(rawId) || existingById.get(rawId))) ||
          (normName && (parsedMemberByName.get(normName) || existingByName.get(normName))) ||
          null;

        if (!matchedMember) {
          issues.push({
            sheet: attSheet.name,
            row: rowNum,
            severity: 'error',
            message: `Dòng ${rowNum}: Không tìm thấy thành viên "${rawName || rawId}" trong hệ thống hoặc sheet ThanhVien.`,
          });
          continue;
        }

        let mask = 0;
        const presentLabels: string[] = [];
        for (const mt of MEETINGS) {
          const colIdx = meetingColIdx[mt.key];
          if (colIdx !== -1 && parseBoolCell(row[colIdx]) === true) {
            mask |= mt.bit;
            presentLabels.push(mt.shortLabel);
          }
        }

        const regularFlag = regularIdx !== -1 ? parseBoolCell(row[regularIdx]) ?? undefined : undefined;
        let baptismFlag: boolean | undefined;
        let baptismDateHint: string | undefined;
        if (baptismIdx !== -1) {
          const rawBap = row[baptismIdx];
          const bapIso = parseDateCellToIso(rawBap);
          if (bapIso) {
            baptismFlag = true;
            baptismDateHint = bapIso;
          } else {
            const bapBool = parseBoolCell(rawBap);
            if (bapBool === true) {
              baptismFlag = true;
              baptismDateHint = weekParsed.isoDate || formatIsoDate(getWeekInfoFromKey(weekParsed.weekKey).endDate);
            }
          }
        }

        // If baptismDateHint found and member is in parsedMembers with empty baptismDate, enrich it!
        if (baptismDateHint) {
          const pm = parsedMemberById.get(matchedMember.id);
          if (pm && !pm.baptismDate) {
            pm.baptismDate = baptismDateHint;
          }
        }

        parsedAttendanceRows.push({
          rowNumber: rowNum,
          weekKey: weekParsed.weekKey,
          year: weekParsed.year,
          month: weekParsed.month,
          memberId: matchedMember.id,
          memberName: matchedMember.fullName,
          bitmask: mask,
          presentLabels,
          regularFlag,
          baptismFlag,
          baptismDateHint,
        });

        const existingWeek = weekMap.get(weekParsed.weekKey) ?? {
          weekKey: weekParsed.weekKey,
          year: weekParsed.year,
          month: weekParsed.month,
          records: {},
        };
        existingWeek.records[matchedMember.id] = mask;
        weekMap.set(weekParsed.weekKey, existingWeek);
      }
    }
  }

  // --- Parse MucTieu ---
  const parsedTargetRows: ParsedTargetRow[] = [];
  const targetYearMap = new Map<number, TargetYearDoc>();
  const targetSheet = sheetsByType.targets;

  if (targetSheet) {
    const headers = (targetSheet.rows[0] || []).map((c) => String(c ?? '').trim());
    const yearIdx = findColumnIndex(headers, ['Năm', 'Nam', 'Year']);
    const metricIdx = findColumnIndex(headers, ['Hạng mục', 'Hang muc', 'Chỉ tiêu', 'Metric']);
    const annualIdx = findColumnIndex(headers, ['Mục tiêu năm', 'Muc tieu nam', 'Năm (MT)', 'Annual']);
    const monthlyIdx = findColumnIndex(headers, ['Mục tiêu tháng', 'Muc tieu thang', 'Tháng (MT)', 'Monthly']);

    if (yearIdx === -1) {
      issues.push({
        sheet: targetSheet.name,
        row: 1,
        severity: 'error',
        message: 'Thiếu cột bắt buộc "Năm".',
      });
    }
    if (metricIdx === -1) {
      issues.push({
        sheet: targetSheet.name,
        row: 1,
        severity: 'error',
        message: 'Thiếu cột bắt buộc "Hạng mục".',
      });
    }
    if (annualIdx === -1 && monthlyIdx === -1) {
      issues.push({
        sheet: targetSheet.name,
        row: 1,
        severity: 'error',
        message: 'Thiếu cột "Mục tiêu năm" hoặc "Mục tiêu tháng".',
      });
    }

    if (yearIdx !== -1 && metricIdx !== -1 && (annualIdx !== -1 || monthlyIdx !== -1)) {
      for (let r = 1; r < targetSheet.rows.length; r++) {
        const row = targetSheet.rows[r] || [];
        const isCompletelyEmpty = row.every((c) => String(c ?? '').trim() === '');
        if (isCompletelyEmpty) continue;

        const rowNum = r + 1;
        const yrNum = parseNumberCell(row[yearIdx]);
        const year = yrNum !== null ? Math.floor(yrNum) : NaN;
        if (!Number.isInteger(year) || year < 2020 || year > 2100) {
          issues.push({
            sheet: targetSheet.name,
            row: rowNum,
            severity: 'error',
            message: `Dòng ${rowNum}: Năm "${String(row[yearIdx] ?? '')}" không hợp lệ (2020–2100).`,
          });
          continue;
        }

        const metricKey = resolveMetricKey(row[metricIdx]);
        if (!metricKey) {
          issues.push({
            sheet: targetSheet.name,
            row: rowNum,
            severity: 'error',
            message: `Dòng ${rowNum}: Không nhận diện được hạng mục "${String(row[metricIdx] ?? '')}".`,
          });
          continue;
        }

        const rawAnnual = annualIdx !== -1 ? parseNumberCell(row[annualIdx]) : 0;
        const rawMonthly = monthlyIdx !== -1 ? parseNumberCell(row[monthlyIdx]) : 0;

        const annual = Math.max(0, Math.round((rawAnnual ?? 0) * 10) / 10);
        const monthly = Math.max(0, Math.round((rawMonthly ?? 0) * 10) / 10);
        const metricDef = METRICS.find((m) => m.key === metricKey)!;

        parsedTargetRows.push({
          rowNumber: rowNum,
          year,
          metricKey,
          metricLabel: metricDef.label,
          annual,
          monthly,
        });

        const yearDoc = targetYearMap.get(year) ?? createEmptyTargets(year);
        yearDoc.items[metricKey] = { annual, monthly };
        targetYearMap.set(year, yearDoc);
      }
    }
  }

  const attendanceWeeks = Array.from(weekMap.values()).sort((a, b) =>
    a.weekKey.localeCompare(b.weekKey)
  );
  const targetYears = Array.from(targetYearMap.values()).sort((a, b) => a.year - b.year);
  const totalValidRows =
    parsedMembers.length + parsedAttendanceRows.length + parsedTargetRows.length;

  // Blocking errors = header errors (row === 1 or no row) or zero valid rows
  const hasHeaderError = issues.some(
    (iss) => iss.severity === 'error' && (iss.row === undefined || iss.row === 1)
  );

  return {
    fileName: file.name,
    detectedSheets,
    members: parsedMembers,
    attendanceRows: parsedAttendanceRows,
    attendanceWeeks,
    targetRows: parsedTargetRows,
    targetYears,
    issues,
    totalValidRows,
    hasBlockingErrors: hasHeaderError || totalValidRows === 0,
  };
}
