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
import { normalizeBaptismDateToIso } from './baptismMatch';
import { parseBirthYearFromNote, parseGenderFromNote } from './duplicates';

export type ImportSheetType = 'members' | 'attendance' | 'targets' | 'baptism';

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
  /** True when the member currently lives in Nhà Sinh Viên (NSV). */
  inStudentDorm?: boolean;
  /** True when marked "*" / Thành viên phụ (excluded from official totals and church reports). */
  isStarUnlisted?: boolean;
  /** Current membership status ('active' | 'new_transfer' | 'left'). */
  membershipStatus?: Member['membershipStatus'];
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

export interface ParsedBaptismRow {
  sheet: string;
  rowNumber: number;
  fullName: string;
  birthYear: string; // 4-digit year string or ''
  gender: string; // 'Nam' | 'Nữ' | ''
  baptismDate: string; // 'DD/MM/YYYY' | 'MM/YYYY' | 'YYYY' | ''
}

export interface ExcludedStarMember {
  sheet: string;
  rowNumber: number;
  fullName: string;
  reason: string;
}

export interface ParsedImportResult {
  fileName: string;
  detectedSheets: ImportSheetType[];
  members: ParsedMemberRow[];
  attendanceRows: ParsedAttendanceRow[];
  attendanceWeeks: AttendanceWeekDoc[]; // aggregated per weekKey
  targetRows: ParsedTargetRow[];
  targetYears: TargetYearDoc[]; // aggregated per year
  baptismRows?: ParsedBaptismRow[]; // staged baptism rows (kept separate from members)
  issues: ImportIssue[];
  totalValidRows: number;
  hasBlockingErrors: boolean;
  /** Ấu nhi / Thiếu nhi ("*") — kept out of totals and attendance rates. */
  excludedMembers?: ExcludedStarMember[];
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
  if (String(val).includes('✓') || String(val).includes('✔') || String(val).trim() === '*') return null; // "*" = Ấu nhi/Thiếu nhi marker, never counts as attended
  return null;
}

function isStarCell(val: unknown): boolean {
  return String(val ?? '').trim() === '*';
}

function isChildGroupLabel(val: unknown): boolean {
  const n = normalizeText(val);
  if (!n) return false;
  return n === 'nhi' || n === 'au' || n.includes('au nhi') || n.includes('thieu nhi');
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
  if (s.includes('thieu nien') || s === 'tn' || s === 'teen' || s === 'thieu nhi' || s === 'nhi' || s === 'au' || s === 'au nhi') {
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

  // Sheet 1: ThanhVien (đầy đủ tất cả trường thông tin mà app đọc hiểu)
  const membersAoA: (string | number)[][] = [
    [
      'ID',
      'Họ tên',
      'Nhóm/Phân loại',
      'Tổ',
      'Ở NSV',
      'Thành viên phụ',
      'Trạng thái',
      'Ngày báp-têm',
      'Số điện thoại',
      'Ghi chú',
      'Thường xuyên',
    ],
    ['', 'Nguyễn Minh Khôi', 'Gia đình trẻ', 'Tổ 1', 'Không', 'Không', 'Đang sinh hoạt', '2021-05-16', '0903123456', 'Phụ trách tổ 1', 'Có'],
    ['', 'Trần Thảo Vy', 'SV2', 'Tổ 2', 'Có', 'Không', 'Đang sinh hoạt', '2024-08-18', '0918456789', 'ĐH Kinh tế', 'Có'],
    ['', 'Lê Quốc Bảo', 'Thiếu niên', 'Tổ 1', 'Không', 'Có', 'Mới chuyển vào', '', '0932987654', 'Học sinh lớp 11 (TV phụ *)', 'Có'],
    ['', 'Phạm Văn Hùng', 'TN đi làm', 'Tổ 3', 'Có', 'Không', 'Đang sinh hoạt', '2018-03-10', '0909112233', 'Người đi làm ở NSV', 'Có'],
  ];
  const wsMembers = XLSX.utils.aoa_to_sheet(membersAoA);
  wsMembers['!cols'] = [
    { wch: 12 },
    { wch: 24 },
    { wch: 18 },
    { wch: 12 },
    { wch: 10 },
    { wch: 16 },
    { wch: 18 },
    { wch: 15 },
    { wch: 16 },
    { wch: 30 },
    { wch: 14 },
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

  // Sheet 4: HuongDan (app tự bỏ qua sheet này khi nhập)
  const guideAoA: (string | number)[][] = [
    ['Sheet', 'Cột', 'Bắt buộc', 'Giá trị hợp lệ / Ghi chú'],
    ['ThanhVien', 'ID', 'Không', 'Để trống khi thêm mới. Điền ID cũ nếu muốn cập nhật đúng người khi trùng tên.'],
    ['ThanhVien', 'Họ tên', 'Có', 'Họ và tên đầy đủ của thành viên.'],
    ['ThanhVien', 'Nhóm/Phân loại', 'Không', 'Thiếu niên, SV1..SV6, TN đi làm, Gia đình trẻ, Trung lão, Mới, Thành viên phụ.'],
    ['ThanhVien', 'Tổ', 'Không', 'Ví dụ: Tổ 1, Tổ 2, Tổ 3... Nếu để trống sẽ giữ tổ cũ hoặc gán "Chưa phân tổ".'],
    ['ThanhVien', 'Ở NSV', 'Không', 'Có / Không (hoặc 1 / 0). Để trống nếu không muốn thay đổi.'],
    ['ThanhVien', 'Thành viên phụ', 'Không', 'Có / Không (hoặc 1 / 0 / *). Thành viên phụ sẽ không cộng vào báo cáo Hội Thánh.'],
    ['ThanhVien', 'Trạng thái', 'Không', 'Đang sinh hoạt | Mới chuyển vào | Rời đi.'],
    ['ThanhVien', 'Ngày báp-têm', 'Không', 'Định dạng YYYY-MM-DD (vd: 2024-08-18) hoặc DD/MM/YYYY (vd: 18/08/2024).'],
    ['ThanhVien', 'Số điện thoại', 'Không', 'Tối đa 24 ký tự.'],
    ['ThanhVien', 'Ghi chú', 'Không', 'Tối đa 300 ký tự.'],
    ['ThanhVien', 'Thường xuyên', 'Không', 'Có / Không (hoặc 1 / 0). Mặc định là Có.'],
    ['DiemDanh', 'Ngày/Tuần', 'Có', 'Dạng 2026-W52 hoặc DD/MM/YYYY (vd: 20/12/2026).'],
    ['DiemDanh', '7 cột buổi nhóm', 'Có', 'Đánh dấu 1 / 0 hoặc Có / Không (hoặc x / trống).'],
    ['MucTieu', 'Năm / Hạng mục', 'Có', `Năm từ 2026 trở đi (vd: ${targetYear}); nhập Mục tiêu năm & Mục tiêu tháng.`],
  ];
  const wsGuide = XLSX.utils.aoa_to_sheet(guideAoA);
  wsGuide['!cols'] = [{ wch: 14 }, { wch: 20 }, { wch: 10 }, { wch: 70 }];
  XLSX.utils.book_append_sheet(wb, wsGuide, 'HuongDan');

  XLSX.writeFile(wb, 'Mau_NhapDuLieu_DiemDanhPN.xlsx');
}

// ---------- 2. Parse & Validate (.xlsx / .csv) ----------

function parseMonthSheetNumber(sheetName: string): number | null {
  const norm = normalizeText(sheetName);
  // Strictly match Tháng 1..12, Thang 1..12, Thang1..12, T1..12 (excludes Tháng 0 & summary sheets)
  const m = norm.match(/^(?:thang|t)\s*0?([1-9]|1[0-2])(?:\s|$)/);
  if (!m) return null;
  const num = Number(m[1]);
  return num >= 1 && num <= 12 ? num : null;
}

function matchMeetingHeaderKey(rawHeader: unknown): { key: MeetingKey; bit: number; shortLabel: string } | null {
  const norm = normalizeText(rawHeader);
  if (!norm) return null;
  const find = (key: MeetingKey) => MEETINGS.find((mt) => mt.key === key)!;
  if (norm.includes('cau nguyen') || norm === 'c nguyen' || norm === 'cn') {
    const mt = find('prayer');
    return { key: mt.key, bit: mt.bit, shortLabel: mt.shortLabel };
  }
  if (norm.includes('phuc am') || norm.includes('p am') || norm.includes('di ra')) {
    const mt = find('gospel');
    return { key: mt.key, bit: mt.bit, shortLabel: mt.shortLabel };
  }
  if (norm.includes('ncss') || norm.includes('nghien cuu')) {
    const mt = find('lifeStudy');
    return { key: mt.key, bit: mt.bit, shortLabel: mt.shortLabel };
  }
  if (norm.includes('tu gia') || norm.includes('t gia') || norm.includes('n d')) {
    const mt = find('homeMeeting');
    return { key: mt.key, bit: mt.bit, shortLabel: mt.shortLabel };
  }
  if (norm.includes('to nho') || norm.includes('sh to')) {
    const mt = find('smallGroup');
    return { key: mt.key, bit: mt.bit, shortLabel: mt.shortLabel };
  }
  if (norm.includes('ban chua') || norm.includes('b chua') || norm === 'bc') {
    const mt = find('lordsTable');
    return { key: mt.key, bit: mt.bit, shortLabel: mt.shortLabel };
  }
  if (norm.includes('tien tri') || norm.includes('t tri') || norm === 'tt') {
    const mt = find('prophesying');
    return { key: mt.key, bit: mt.bit, shortLabel: mt.shortLabel };
  }
  return null;
}

function parseDayMonthToken(val: unknown): { day: number; month: number } | null {
  if (val === undefined || val === null || val === '') return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return { day: val.getDate(), month: val.getMonth() + 1 };
  }
  if (typeof val === 'number') {
    const d = excelSerialToDate(val);
    return d ? { day: d.getDate(), month: d.getMonth() + 1 } : null;
  }
  const s = String(val).trim();
  const match = s.match(/^(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*\/\s*\d{2,4})?$/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  if (day < 1 || day > 31 || month < 1 || month > 12) return null;
  return { day, month };
}

function formatGroupFromCell(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return 'Chưa phân tổ';
  if (/^\d+$/.test(s)) return `Tổ ${Number(s)}`;
  if (/^to\s*\d+/i.test(normalizeText(s))) {
    const digits = s.match(/\d+/);
    if (digits) return `Tổ ${Number(digits[0])}`;
  }
  return clip(s, 40);
}

function isSummaryRowName(name: string): boolean {
  const norm = normalizeText(name);
  if (!norm) return true;
  if (isExcelErrorValue(name)) return true;
  return (
    norm.startsWith('tong ') ||
    norm === 'tong' ||
    norm.startsWith('cong ') ||
    norm.startsWith('so td ') ||
    norm.includes('phan tram') ||
    norm.startsWith('so thanh do') ||
    norm === 'ho ten' ||
    norm === 'ho va ten' ||
    norm === 'gioi tinh' ||
    norm.includes('kho cham') ||
    norm.includes('chua cham') ||
    norm === 'stt'
  );
}

function parseMonthlyMatrixWorkbook(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  XLSX: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  wb: any,
  fileName: string,
  monthSheets: Array<{ name: string; month: number }>,
  existingMembers: Member[]
): ParsedImportResult {
  const issues: ImportIssue[] = [];
  const existingByName = new Map<string, Member>();
  existingMembers.forEach((m) => existingByName.set(normalizePersonName(m.fullName), m));

  const excludedMembers: ExcludedStarMember[] = [];
  const memberMap = new Map<string, ParsedMemberRow>();
  const weekMap = new Map<string, AttendanceWeekDoc>();
  const attendanceRows: ParsedAttendanceRow[] = [];
  let rowCounter = 1;
  let validMonthSheetCount = 0;

  // Sort strictly from Tháng 1 -> Tháng 12 so latest month updates member metadata (group/category)
  const orderedSheets = [...monthSheets].sort((a, b) => a.month - b.month);

  for (const sheetEntry of orderedSheets) {
    const ws = wb.Sheets[sheetEntry.name];
    if (!ws) continue;
    const rawRows: unknown[][] = XLSX.utils.sheet_to_json(ws, {
      header: 1,
      defval: '',
      blankrows: true,
    });
    if (rawRows.length < 5) continue;

    // 1. Find the vertical header row (contains HỌ + TÊN or Họ tên, plus >= 2 meeting headers)
    let headerRowIdx = -1;
    let hoCol = -1;
    let tenCol = -1;
    let fullNameCol = -1;
    let groupCol = -1;
    let birthYearCol = -1;
    let genderCol = -1;
    let categoryCol = -1;

    const maxScan = Math.min(20, rawRows.length);
    for (let r = 0; r < maxScan; r++) {
      const row = rawRows[r] || [];
      let meetingHits = 0;
      let tmpHo = -1;
      let tmpTen = -1;
      let tmpFull = -1;
      let tmpGroup = -1;
      let tmpBirth = -1;
      let tmpGender = -1;
      let tmpCat = -1;
      let tmpStt = -1;

      for (let c = 0; c < row.length; c++) {
        const norm = normalizeText(row[c]);
        if (!norm) continue;
        if (norm === 'stt' && tmpStt === -1) tmpStt = c;
        if (norm === 'ho' && tmpHo === -1) tmpHo = c;
        else if (norm === 'ten' && tmpTen === -1) tmpTen = c;
        else if ((norm === 'ho ten' || norm === 'ho va ten') && tmpFull === -1) tmpFull = c;
        else if ((norm === 'to' || norm === 'to nho') && tmpGroup === -1 && c < 15) tmpGroup = c;
        else if (norm.includes('nam sinh') && tmpBirth === -1) tmpBirth = c;
        else if (norm.includes('gioi tinh') && tmpGender === -1) tmpGender = c;
        else if ((norm.includes('tnsv') || norm.includes('phan loai') || norm === 'nhom') && tmpCat === -1 && c < 15) tmpCat = c;
        if (matchMeetingHeaderKey(row[c])) meetingHits++;
      }

      const hasHoTen = (tmpHo !== -1 && tmpTen !== -1) || tmpFull !== -1;
      if ((meetingHits >= 4 && hasHoTen) || (tmpStt !== -1 && tmpHo !== -1 && tmpTen !== -1 && r < 15)) {
        headerRowIdx = r;
        hoCol = tmpHo;
        tenCol = tmpTen;
        fullNameCol = tmpFull;
        groupCol = tmpGroup;
        birthYearCol = tmpBirth;
        genderCol = tmpGender;
        categoryCol = tmpCat;
        break;
      }
    }

    if (headerRowIdx === -1) {
      issues.push({
        sheet: sheetEntry.name,
        severity: 'warning',
        message: `Bỏ qua sheet "${sheetEntry.name}" vì không tìm thấy dòng tiêu đề bảng điểm danh.`,
      });
      continue;
    }

    // 2. Detect year from rows above header, filename, or Excel serial dates (e.g. 46264 -> 2026)
    let sheetYear = new Date().getFullYear();
    const fnYearMatch = fileName.match(/\b(202[0-9]|203[0-9])\b/);
    if (fnYearMatch) sheetYear = Number(fnYearMatch[1]);
    for (let r = 0; r < headerRowIdx; r++) {
      const row = rawRows[r] || [];
      const text = row.map((c) => String(c ?? '')).join(' ');
      const yMatch = text.match(/\b(202[0-9]|203[0-9])\b/);
      if (yMatch) {
        sheetYear = Number(yMatch[1]);
        break;
      }
      for (const cell of row) {
        if (typeof cell === 'number' && cell >= 43831 && cell <= 47848) {
          const d = excelSerialToDate(cell);
          if (d && d.getFullYear() >= 2020 && d.getFullYear() <= 2039) {
            sheetYear = d.getFullYear();
            break;
          }
        }
      }
    }

    // 3. Detect week blocks ("Tuần 1".."Tuần 6") and their start date ("26/1".."1/2")
    const headerRow = rawRows[headerRowIdx] || [];
    const maxCols = headerRow.length;
    const weekMarkers: Array<{ col: number; weekNum: number; label: string }> = [];

    for (let r = 0; r < headerRowIdx; r++) {
      const row = rawRows[r] || [];
      for (let c = 0; c < row.length; c++) {
        const norm = normalizeText(row[c]);
        const wm = norm.match(/^tuan\s*([1-6])$/);
        if (wm) {
          weekMarkers.push({ col: c, weekNum: Number(wm[1]), label: `Tuần ${wm[1]}` });
        }
      }
      if (weekMarkers.length > 0) break;
    }
    weekMarkers.sort((a, b) => a.col - b.col);

    // Build fallback Mondays for this (sheetYear, sheetEntry.month) in case Excel date cells are blank
    const firstOfMonth = new Date(sheetYear, sheetEntry.month - 1, 1);
    const firstDow = firstOfMonth.getDay(); // 0=Sun..6=Sat
    const daysToMonday = firstDow === 0 ? -6 : 1 - firstDow;
    const firstMonday = new Date(sheetYear, sheetEntry.month - 1, 1 + daysToMonday);

    interface WeekColumnGroup {
      weekKey: string;
      year: number;
      month: number;
      cols: Array<{ col: number; key: MeetingKey; bit: number; shortLabel: string }>;
    }
    const weekGroups: WeekColumnGroup[] = [];

    for (let wIdx = 0; wIdx < weekMarkers.length; wIdx++) {
      const marker = weekMarkers[wIdx];
      const startCol = marker.col;
      const endCol = wIdx + 1 < weekMarkers.length ? weekMarkers[wIdx + 1].col - 1 : Math.min(startCol + 9, maxCols - 1);

      // Find the first D/M date token inside this week span in rows above header
      let startDM: { day: number; month: number } | null = null;
      for (let r = 0; r < headerRowIdx && !startDM; r++) {
        const row = rawRows[r] || [];
        for (let c = startCol; c <= endCol; c++) {
          const dm = parseDayMonthToken(row[c]);
          if (dm) {
            startDM = dm;
            break;
          }
        }
      }

      let weekDate: Date;
      if (startDM) {
        let dateYear = sheetYear;
        if (sheetEntry.month === 1 && startDM.month === 12) dateYear = sheetYear - 1;
        if (sheetEntry.month === 12 && startDM.month === 1) dateYear = sheetYear + 1;
        weekDate = new Date(dateYear, startDM.month - 1, startDM.day);
      } else {
        weekDate = new Date(firstMonday.getFullYear(), firstMonday.getMonth(), firstMonday.getDate() + (marker.weekNum - 1) * 7);
      }
      const info = getWeekInfoFromDate(weekDate);

      const cols: WeekColumnGroup['cols'] = [];
      for (let c = startCol; c <= endCol; c++) {
        const mt = matchMeetingHeaderKey(headerRow[c]);
        if (mt) cols.push({ col: c, ...mt });
      }
      if (cols.length === 0) continue;

      weekGroups.push({ weekKey: info.weekKey, year: info.year, month: info.month, cols });
    }

    if (weekGroups.length === 0) {
      issues.push({
        sheet: sheetEntry.name,
        severity: 'warning',
        message: `Sheet "${sheetEntry.name}": Không tìm thấy cột ngày của các tuần (vd: 26/1 - 1/2).`,
      });
      continue;
    }

    validMonthSheetCount++;

    // 4. Parse member rows below headerRowIdx
    let sheetMemberCount = 0;
    let sheetAttendanceCount = 0;

    for (let r = headerRowIdx + 1; r < rawRows.length; r++) {
      const row = rawRows[r] || [];
      let fullName = '';
      if (hoCol !== -1 && tenCol !== -1) {
        const ho = String(row[hoCol] ?? '').trim();
        const ten = String(row[tenCol] ?? '').trim();
        fullName = clip(`${ho} ${ten}`.replace(/\s+/g, ' ').trim(), 100);
      } else if (fullNameCol !== -1) {
        fullName = clip(String(row[fullNameCol] ?? '').replace(/\s+/g, ' ').trim(), 100);
      }

      if (!fullName || isSummaryRowName(fullName)) continue;
      // Ignore pure numbers/symbols in name column
      if (!/[a-zA-ZÀ-ỹ]/.test(fullName)) continue;

      // "*" rule: Ấu nhi / Thiếu nhi / Thiếu niên chưa BT with "*" are IMPORTED into Danh sách phụ (*)
      // (flagged isStarUnlisted + "* Phụ" in note so Firestore rules stay compatible), NOT dropped,
      // and excluded from official 1/0 attendance rates.
      const rawCatCell = categoryCol !== -1 ? row[categoryCol] : '';
      const rawGroupCell = groupCol !== -1 ? row[groupCol] : '';
      const hasStar = row.some(
        (cell, ci) => ci !== hoCol && ci !== tenCol && ci !== fullNameCol && isStarCell(cell)
      );
      const normName = normalizePersonName(fullName);
      const existing = existingByName.get(normName) || null;
      const prevParsed = memberMap.get(normName);

      const isStarAuxiliary =
        hasStar ||
        isChildGroupLabel(rawCatCell) ||
        isChildGroupLabel(rawGroupCell) ||
        prevParsed?.isStarUnlisted === true;

      if (isStarAuxiliary && !prevParsed?.isStarUnlisted) {
        excludedMembers.push({
          sheet: sheetEntry.name,
          rowNumber: r + 1,
          fullName,
          reason: 'Danh sách phụ * (Ấu nhi / Thiếu nhi / chưa BT)',
        });
      }

      const rawGroup = groupCol !== -1 ? row[groupCol] : '';
      const group = String(rawGroup ?? '').trim()
        ? formatGroupFromCell(rawGroup)
        : prevParsed?.group || existing?.group || 'Chưa phân tổ';

      const rawCat = categoryCol !== -1 ? row[categoryCol] : '';
      const { category } = resolveMemberCategory(rawCat);
      const finalCategory = String(rawCat ?? '').trim()
        ? category
        : prevParsed?.category || existing?.category || 'Mới';

      const birthYear = birthYearCol !== -1 ? String(row[birthYearCol] ?? '').trim() : '';
      const rawGender = genderCol !== -1 ? String(row[genderCol] ?? '').trim() : '';
      const genderNorm = normalizeText(rawGender);
      const gender = genderNorm === 'na' || genderNorm === 'nam' ? 'Nam' : genderNorm === 'nu' ? 'Nữ' : rawGender;
      const noteParts: string[] = [];
      if (/^\d{4}$/.test(birthYear)) noteParts.push(`NS: ${birthYear}`);
      if (gender) noteParts.push(gender);
      let note = noteParts.length > 0 ? noteParts.join(' · ') : prevParsed?.note || existing?.note || '';
      if (isStarAuxiliary && !/\*/.test(note)) {
        note = [note, '* Phụ'].filter(Boolean).join(' · ');
      }

      const memberId = prevParsed?.id || existing?.id || createSafeId('m');
      const memberRow: ParsedMemberRow = {
        rowNumber: prevParsed?.rowNumber ?? rowCounter++,
        id: memberId,
        isUpdate: Boolean(existing),
        fullName,
        group,
        category: finalCategory,
        baptismDate: existing?.baptismDate ?? '',
        phone: existing?.phone ?? '',
        note,
        isActive: existing?.isActive ?? true,
        ...(isStarAuxiliary ? { isStarUnlisted: true } : {}),
      };
      memberMap.set(normName, memberRow);
      sheetMemberCount++;

      // Do not count auxiliary "*" rows into official 1/0 attendance totals
      if (isStarAuxiliary) continue;

      // Parse each weekly attendance block on this row
      for (const wg of weekGroups) {
        let mask = 0;
        const presentLabels: string[] = [];
        for (const colDef of wg.cols) {
          const val = row[colDef.col];
          if (parseBoolCell(val) === true) {
            mask |= colDef.bit;
            presentLabels.push(colDef.shortLabel);
          }
        }
        if (mask === 0) continue;

        sheetAttendanceCount++;
        attendanceRows.push({
          rowNumber: r + 1,
          weekKey: wg.weekKey,
          year: wg.year,
          month: wg.month,
          memberId,
          memberName: fullName,
          bitmask: mask,
          presentLabels,
        });

        const existingWeek = weekMap.get(wg.weekKey) ?? {
          weekKey: wg.weekKey,
          year: wg.year,
          month: wg.month,
          records: {},
        };
        existingWeek.records[memberId] = (existingWeek.records[memberId] ?? 0) | mask;
        weekMap.set(wg.weekKey, existingWeek);
      }
    }

    issues.push({
      sheet: sheetEntry.name,
      severity: 'warning',
      message: `Đã đọc sheet "${sheetEntry.name}" (${sheetYear}): ${sheetMemberCount} thành viên, ${weekGroups.length} tuần, ${sheetAttendanceCount} lượt điểm danh tuần.`,
    });
  }

  const parsedMembers = Array.from(memberMap.values()).sort((a, b) => a.rowNumber - b.rowNumber);
  const attendanceWeeks = Array.from(weekMap.values()).sort((a, b) => a.weekKey.localeCompare(b.weekKey));
  const detectedSheets: ImportSheetType[] = [];
  if (parsedMembers.length > 0) detectedSheets.push('members');
  if (attendanceRows.length > 0) detectedSheets.push('attendance');

  const totalValidRows = parsedMembers.length + attendanceRows.length;
  return {
    fileName,
    detectedSheets,
    members: parsedMembers,
    attendanceRows,
    attendanceWeeks,
    targetRows: [],
    targetYears: [],
    issues,
    totalValidRows,
    hasBlockingErrors: validMonthSheetCount === 0 || totalValidRows === 0,
    excludedMembers,
  };
}

// ---------- Baptism Sheets Staging Parser ----------

function isBaptismSheetName(sheetName: string): boolean {
  const norm = normalizeText(sheetName.trim());
  if (!norm) return false;
  return norm.includes('bap tem') || norm.includes('baptem');
}

function isExcelErrorValue(val: unknown): boolean {
  if (val === undefined || val === null) return false;
  const s = String(val).trim().toUpperCase();
  if (!s) return false;
  return (
    s.includes('#REF!') ||
    s.includes('#VALUE!') ||
    s.includes('#N/A') ||
    s.includes('#DIV/0!') ||
    s.includes('#NAME?') ||
    s.includes('#NUM!') ||
    s.includes('#NULL!') ||
    s.includes('DUMMYFUNCTION')
  );
}

function cleanBaptismCell(val: unknown): string {
  if (val === undefined || val === null || isExcelErrorValue(val)) return '';
  return String(val).replace(/\s+/g, ' ').trim();
}

function extractYearToken(text: string): string {
  const m20 = text.match(/\b(20\d{2})\b/);
  if (m20) return m20[1];
  const m19 = text.match(/\b(19\d{2})\b/);
  return m19 ? m19[1] : '';
}

function normalizeBirthYearValue(val: unknown): string {
  if (val === undefined || val === null || val === '' || isExcelErrorValue(val)) return '';
  if (typeof val === 'number' && Number.isFinite(val)) {
    const y = Math.floor(val);
    if (y >= 1900 && y <= 2099) return String(y);
    return '';
  }
  const cleaned = cleanBaptismCell(val);
  return extractYearToken(cleaned);
}

function normalizeGenderValue(val: unknown): string {
  const cleaned = cleanBaptismCell(val);
  if (!cleaned) return '';
  const norm = normalizeText(cleaned);
  if (norm === 'nam' || norm === 'na' || norm === 'male' || norm === 'm') return 'Nam';
  if (norm === 'nu' || norm === 'female' || norm === 'f') return 'Nữ';
  return cleaned;
}

function parseSmallPositiveInt(val: unknown, min: number, max: number): number | null {
  if (val === undefined || val === null || val === '' || isExcelErrorValue(val)) return null;
  if (typeof val === 'number' && Number.isFinite(val)) {
    const n = Math.floor(val);
    return n >= min && n <= max ? n : null;
  }
  const s = cleanBaptismCell(val);
  const m = s.match(/^(\d{1,2})$/);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= min && n <= max ? n : null;
}

function formatBaptismDateFromRow(params: {
  dayRaw: unknown;
  monthRaw: unknown;
  yearRaw: unknown;
  dateRaw: unknown;
  sectionYear: string;
}): string {
  const { dayRaw, monthRaw, yearRaw, dateRaw, sectionYear } = params;
  const pad2 = (n: number) => String(n).padStart(2, '0');

  const explicitYear =
    yearRaw !== undefined && yearRaw !== '' ? normalizeBirthYearValue(yearRaw) : '';
  const fallbackYear = explicitYear || sectionYear;

  const parseFullDateToken = (raw: unknown): string => {
    if (raw === undefined || raw === null || raw === '' || isExcelErrorValue(raw)) return '';
    if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
      return `${pad2(raw.getDate())}/${pad2(raw.getMonth() + 1)}/${raw.getFullYear()}`;
    }
    if (typeof raw === 'number' && raw >= 20000 && raw <= 60000) {
      const d = excelSerialToDate(raw);
      if (d) {
        return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
      }
    }
    const s = cleanBaptismCell(raw);
    if (!s) return '';
    const dmy = s.match(/^(\d{1,2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{2,4})$/);
    if (dmy) {
      const dd = Number(dmy[1]);
      const mm = Number(dmy[2]);
      const yy = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
      if (dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12) {
        return `${pad2(dd)}/${pad2(mm)}/${yy}`;
      }
    }
    const my = s.match(/^(\d{1,2})\s*[/\-.]\s*(\d{4})$/);
    if (my) {
      const mm = Number(my[1]);
      if (mm >= 1 && mm <= 12) return `${pad2(mm)}/${my[2]}`;
    }
    const dm = s.match(/^(\d{1,2})\s*[/\-.]\s*(\d{1,2})$/);
    if (dm && fallbackYear) {
      const dd = Number(dm[1]);
      const mm = Number(dm[2]);
      if (dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12) {
        return `${pad2(dd)}/${pad2(mm)}/${fallbackYear}`;
      }
    }
    return '';
  };

  // 1. Try combined date column if valid full/partial date
  const fromDateCol = parseFullDateToken(dateRaw);
  if (fromDateCol) return fromDateCol;

  // 2. Try day + month (+ section/explicit year)
  const monthAsFull = parseFullDateToken(monthRaw);
  if (monthAsFull) return monthAsFull;

  const day = parseSmallPositiveInt(dayRaw, 1, 31);
  const month = parseSmallPositiveInt(monthRaw, 1, 12);

  if (day !== null && month !== null) {
    return fallbackYear ? `${pad2(day)}/${pad2(month)}/${fallbackYear}` : `${pad2(day)}/${pad2(month)}`;
  }
  if (month !== null) {
    return fallbackYear ? `${pad2(month)}/${fallbackYear}` : `${pad2(month)}`;
  }

  // 3. Fallback if month/date text contains a month label like "Tháng 5"
  const monthText = cleanBaptismCell(monthRaw) || cleanBaptismCell(dateRaw);
  if (monthText) {
    const mMatch = normalizeText(monthText).match(/thang\s*0?([1-9]|1[0-2])\b/);
    if (mMatch) {
      const mm = Number(mMatch[1]);
      return fallbackYear ? `${pad2(mm)}/${fallbackYear}` : `${pad2(mm)}`;
    }
    const yOnly = extractYearToken(monthText);
    if (yOnly) return yOnly;
  }

  return fallbackYear || '';
}

function parseBaptismSheets(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  XLSX: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  wb: any,
  fileName: string
): { rows: ParsedBaptismRow[]; matchedSheets: Set<string>; issues: ImportIssue[] } {
  const rows: ParsedBaptismRow[] = [];
  const matchedSheets = new Set<string>();
  const issues: ImportIssue[] = [];
  const fileYear = extractYearToken(fileName);

  for (const rawSheetName of wb.SheetNames as string[]) {
    if (!isBaptismSheetName(rawSheetName)) continue;
    matchedSheets.add(rawSheetName);
    const cleanSheetName = rawSheetName.trim();
    const ws = wb.Sheets[rawSheetName];
    if (!ws) continue;

    const rawRows: unknown[][] = XLSX.utils.sheet_to_json(ws, {
      header: 1,
      defval: '',
      blankrows: true,
    });
    if (rawRows.length < 2) continue;

    // 1. Auto-detect header row in first 15 rows containing HỌ and TÊN (or Họ tên / Họ và tên)
    let headerRowIdx = -1;
    let hoCol = -1;
    let tenCol = -1;
    let fullNameCol = -1;
    let birthYearCol = -1;
    let genderCol = -1;
    let dayCol = -1;
    let monthCol = -1;
    let yearCol = -1;
    let dateCol = -1;

    const maxScan = Math.min(15, rawRows.length);
    for (let r = 0; r < maxScan; r++) {
      const row = rawRows[r] || [];
      let tmpHo = -1;
      let tmpTen = -1;
      let tmpFull = -1;
      let tmpBirth = -1;
      let tmpGender = -1;
      let tmpDay = -1;
      let tmpMonth = -1;
      let tmpYear = -1;
      let tmpDate = -1;

      for (let c = 0; c < row.length; c++) {
        if (isExcelErrorValue(row[c])) continue;
        const norm = normalizeText(row[c]);
        if (!norm) continue;
        if (norm === 'ho' && tmpHo === -1) tmpHo = c;
        else if (norm === 'ten' && tmpTen === -1) tmpTen = c;
        else if (
          (norm === 'ho ten' || norm === 'ho va ten' || norm === 'hoten') &&
          tmpFull === -1
        ) {
          tmpFull = c;
        } else if ((norm.includes('nam sinh') || norm === 'ns') && tmpBirth === -1) {
          tmpBirth = c;
        } else if ((norm.includes('gioi tinh') || norm === 'phai') && tmpGender === -1) {
          tmpGender = c;
        } else if (
          (norm.includes('ngay bap tem') || norm === 'ngay bt' || norm === 'ngay') &&
          tmpDay === -1
        ) {
          tmpDay = c;
        } else if (
          (norm.includes('thang bap tem') || norm === 'thang bt' || norm === 'thang') &&
          tmpMonth === -1
        ) {
          tmpMonth = c;
        } else if ((norm.includes('nam bap tem') || norm === 'nam bt') && tmpYear === -1) {
          tmpYear = c;
        } else if (norm.includes('bap tem') && tmpDate === -1) {
          tmpDate = c;
        }
      }

      if ((tmpHo !== -1 && tmpTen !== -1) || tmpFull !== -1) {
        headerRowIdx = r;
        hoCol = tmpHo;
        tenCol = tmpTen;
        fullNameCol = tmpFull;
        birthYearCol = tmpBirth;
        genderCol = tmpGender;
        dayCol = tmpDay;
        monthCol = tmpMonth;
        yearCol = tmpYear;
        dateCol = tmpDate;
        break;
      }
    }

    if (headerRowIdx === -1) {
      issues.push({
        sheet: cleanSheetName,
        severity: 'warning',
        message: `Không tìm thấy dòng tiêu đề chứa "HỌ" và "TÊN" trong 15 dòng đầu của sheet "${cleanSheetName}".`,
      });
      continue;
    }

    // Fallback column positions from original spreadsheet: R (index 17) = Giới tính, S (index 18) = Năm sinh
    const effectiveGenderCol = genderCol !== -1 ? genderCol : 17;
    const effectiveBirthYearCol = birthYearCol !== -1 ? birthYearCol : 18;

    // 2. Determine initial year marker from sheet name, title rows above header, or filename
    let sectionYear = extractYearToken(cleanSheetName);
    if (!sectionYear) {
      for (let r = 0; r < headerRowIdx; r++) {
        const joined = (rawRows[r] || []).map((c) => cleanBaptismCell(c)).join(' ');
        const y = extractYearToken(joined);
        if (y) {
          sectionYear = y;
          break;
        }
      }
    }
    if (!sectionYear) sectionYear = fileYear;

    let sheetCount = 0;

    // 3. Parse data rows below header
    for (let r = headerRowIdx + 1; r < rawRows.length; r++) {
      const row = rawRows[r] || [];
      if (row.every((c) => cleanBaptismCell(c) === '')) continue;

      // Detect inline section year banner (e.g. "DANH SÁCH THÁNH ĐỒ BÁP-TÊM NĂM 2023")
      const rowJoinedNorm = normalizeText(row.map((c) => cleanBaptismCell(c)).join(' '));
      if (rowJoinedNorm.includes('bap tem') && rowJoinedNorm.includes('nam')) {
        const y = extractYearToken(rowJoinedNorm);
        if (y) {
          sectionYear = y;
          continue;
        }
      }

      // Skip rows where name cells are error/formula garbage
      const hoRaw = hoCol !== -1 ? row[hoCol] : '';
      const tenRaw = tenCol !== -1 ? row[tenCol] : '';
      const fullRaw = fullNameCol !== -1 ? row[fullNameCol] : '';
      if (isExcelErrorValue(hoRaw) || isExcelErrorValue(tenRaw) || isExcelErrorValue(fullRaw)) {
        continue;
      }

      let fullName = '';
      if (hoCol !== -1 && tenCol !== -1) {
        const ho = cleanBaptismCell(hoRaw);
        const ten = cleanBaptismCell(tenRaw);
        fullName = clip(`${ho} ${ten}`.replace(/\s+/g, ' ').trim(), 100);
      } else if (fullNameCol !== -1) {
        fullName = clip(cleanBaptismCell(fullRaw), 100);
      }

      if (!fullName || isSummaryRowName(fullName)) continue;
      if (!/[a-zA-ZÀ-ỹ]/.test(fullName)) continue;

      const birthYear =
        row.length > effectiveBirthYearCol
          ? normalizeBirthYearValue(row[effectiveBirthYearCol])
          : '';
      const gender =
        row.length > effectiveGenderCol
          ? normalizeGenderValue(row[effectiveGenderCol])
          : '';

      const baptismDate = formatBaptismDateFromRow({
        dayRaw: dayCol !== -1 ? row[dayCol] : '',
        monthRaw: monthCol !== -1 ? row[monthCol] : '',
        yearRaw: yearCol !== -1 ? row[yearCol] : '',
        dateRaw: dateCol !== -1 ? row[dateCol] : '',
        sectionYear,
      });

      rows.push({
        sheet: cleanSheetName,
        rowNumber: r + 1,
        fullName,
        birthYear,
        gender,
        baptismDate,
      });
      sheetCount++;
    }

    issues.push({
      sheet: cleanSheetName,
      severity: 'warning',
      message: `Đã trích xuất ${sheetCount} dòng báp-têm từ sheet "${cleanSheetName}" và tự động ghép vào danh sách Thành viên.`,
    });
  }

  return { rows, matchedSheets, issues };
}

/**
 * Automatically merges parsed Baptism rows into `result.members` without overwriting
 * group, category, phone, or attendance history:
 * - Matches (fullName + birthYear + gender), fallback (fullName + birthYear).
 * - Creates basic new member rows for unmatched people.
 * - Normalizes baptismDate to Firestore-safe YYYY-MM-DD.
 */
function mergeBaptismRowsIntoMembers(
  result: ParsedImportResult,
  baptismRows: ParsedBaptismRow[],
  existingMembers: Member[]
): { updatedCount: number; createdCount: number } {
  if (baptismRows.length === 0) return { updatedCount: 0, createdCount: 0 };

  const findMatch = <T extends { fullName: string; note: string }>(
    list: T[],
    row: ParsedBaptismRow
  ): T | null => {
    const targetName = normalizePersonName(row.fullName);
    if (!targetName) return null;
    const targetBirth = String(row.birthYear ?? '').trim();
    const targetGender = String(row.gender ?? '').trim().toLowerCase();

    let birthOnly: T | null = null;
    const nameOnlyMatches: T[] = [];

    for (const m of list) {
      if (normalizePersonName(m.fullName) !== targetName) continue;
      nameOnlyMatches.push(m);
      const mb = parseBirthYearFromNote(m.note);
      const mg = parseGenderFromNote(m.note).toLowerCase();
      const sameBirth = Boolean(targetBirth && mb && targetBirth === mb);
      const sameGender = Boolean(targetGender && mg && targetGender === mg);
      if (sameBirth && sameGender) return m;
      if (sameBirth && !birthOnly) birthOnly = m;
    }

    if (birthOnly) return birthOnly;
    if (!targetBirth && nameOnlyMatches.length === 1) return nameOnlyMatches[0];
    return null;
  };

  let updatedCount = 0;
  let createdCount = 0;
  let nextRowNum =
    result.members.reduce((max, m) => Math.max(max, m.rowNumber), 0) + 1;

  for (const row of baptismRows) {
    const dateParts = normalizeBaptismDateToIso(row.baptismDate);
    if (!dateParts.isoDate) continue;

    const existingParsed = findMatch(result.members, row);
    if (existingParsed) {
      existingParsed.baptismDate = dateParts.isoDate;
      if (row.birthYear && !parseBirthYearFromNote(existingParsed.note)) {
        existingParsed.note = [existingParsed.note, `NS: ${row.birthYear}`]
          .filter(Boolean)
          .join(' · ');
      }
      if (row.gender && !parseGenderFromNote(existingParsed.note)) {
        existingParsed.note = [existingParsed.note, row.gender]
          .filter(Boolean)
          .join(' · ');
      }
      updatedCount += 1;
      continue;
    }

    const existingSaved = findMatch(existingMembers, row);
    if (existingSaved) {
      let mergedNote = existingSaved.note || '';
      if (row.birthYear && !parseBirthYearFromNote(mergedNote)) {
        mergedNote = [mergedNote, `NS: ${row.birthYear}`].filter(Boolean).join(' · ');
      }
      if (row.gender && !parseGenderFromNote(mergedNote)) {
        mergedNote = [mergedNote, row.gender].filter(Boolean).join(' · ');
      }
      result.members.push({
        rowNumber: nextRowNum++,
        id: existingSaved.id,
        isUpdate: true,
        fullName: existingSaved.fullName,
        group: existingSaved.group,
        category: existingSaved.category,
        baptismDate: dateParts.isoDate,
        phone: existingSaved.phone || '',
        note: mergedNote,
        isActive: existingSaved.isActive !== false,
      });
      updatedCount += 1;
      continue;
    }

    const noteParts: string[] = [];
    if (row.birthYear) noteParts.push(`NS: ${row.birthYear}`);
    if (row.gender) noteParts.push(row.gender);

    result.members.push({
      rowNumber: nextRowNum++,
      id: createSafeId('m'),
      isUpdate: false,
      fullName: row.fullName,
      group: 'Chưa phân tổ',
      category: 'Mới',
      baptismDate: dateParts.isoDate,
      phone: '',
      note: noteParts.join(' · '),
      isActive: true,
    });
    createdCount += 1;
  }

  if (result.members.length > 0 && !result.detectedSheets.includes('members')) {
    result.detectedSheets.unshift('members');
  }
  result.totalValidRows =
    result.members.length + result.attendanceRows.length + result.targetRows.length;
  result.hasBlockingErrors = result.totalValidRows === 0;

  return { updatedCount, createdCount };
}

export async function parseImportFile(
  file: File,
  existingMembers: Member[]
): Promise<ParsedImportResult> {
  const XLSX = await import('xlsx');
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false });

  // Scan optional Baptism sheets (merged automatically into Members)
  const baptismResult = parseBaptismSheets(XLSX, wb, file.name);

  // Auto-detect Google Sheets monthly summary workbooks: ONLY process sheets from Tháng 6..11
  const MIN_IMPORT_MONTH = 6;
  const MAX_IMPORT_MONTH = 11;
  const monthSheets: Array<{ name: string; month: number }> = [];
  for (const sheetName of wb.SheetNames) {
    if (baptismResult.matchedSheets.has(sheetName)) continue;
    const monthNum = parseMonthSheetNumber(sheetName);
    if (monthNum !== null && monthNum >= MIN_IMPORT_MONTH && monthNum <= MAX_IMPORT_MONTH) {
      monthSheets.push({ name: sheetName, month: monthNum });
    }
  }
  if (monthSheets.length >= 1) {
    const res = parseMonthlyMatrixWorkbook(XLSX, wb, file.name, monthSheets, existingMembers);
    if (baptismResult.rows.length > 0) {
      res.baptismRows = baptismResult.rows;
      if (!res.detectedSheets.includes('baptism')) {
        res.detectedSheets.push('baptism');
      }
      mergeBaptismRowsIntoMembers(res, baptismResult.rows, existingMembers);
    }
    if (baptismResult.issues.length > 0) {
      res.issues.push(...baptismResult.issues);
    }
    return res;
  }

  const issues: ImportIssue[] = [...baptismResult.issues];
  const detectedSheets: ImportSheetType[] = [];

  // Map sheets by type first so ThanhVien is always processed BEFORE DiemDanh
  const sheetsByType: Partial<Record<ImportSheetType, { name: string; rows: unknown[][] }>> = {};

  for (const sheetName of wb.SheetNames) {
    if (baptismResult.matchedSheets.has(sheetName)) continue;
    const normSheetName = normalizeText(sheetName);
    if (normSheetName === 'huong dan' || normSheetName === 'huongdan' || normSheetName === 'guide') {
      continue;
    }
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

  if (baptismResult.rows.length > 0 && !detectedSheets.includes('baptism')) {
    detectedSheets.push('baptism');
  }

  if (detectedSheets.length === 0) {
    issues.push({
      sheet: file.name,
      severity: 'error',
      message:
        'Không tìm thấy sheet hoặc cột dữ liệu hợp lệ. Vui lòng dùng file mẫu gồm các sheet ThanhVien, DiemDanh, MucTieu hoặc Báp Têm.',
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
    const dormIdx = findColumnIndex(headers, ['Ở NSV', 'NSV', 'Nhà sinh viên', 'inStudentDorm']);
    const starIdx = findColumnIndex(headers, ['Thành viên phụ', 'TV phụ', 'Trẻ em', 'Danh sách phụ', '* Phụ', 'isStarUnlisted']);
    const statusIdx = findColumnIndex(headers, ['Trạng thái', 'Trang thai', 'Status', 'membershipStatus']);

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

        const dormCell = dormIdx !== -1 ? parseBoolCell(row[dormIdx]) : null;
        const inStudentDorm =
          dormCell === null ? matchedExisting?.inStudentDorm : dormCell;

        let starCell: boolean | null = null;
        if (starIdx !== -1) {
          const rawStar = String(row[starIdx] ?? '').trim();
          if (rawStar === '*' || normalizeText(rawStar).includes('phu')) {
            starCell = true;
          } else {
            starCell = parseBoolCell(row[starIdx]);
          }
        }
        const isStarUnlisted =
          starCell === null
            ? category === 'Thành viên phụ'
              ? true
              : matchedExisting?.isStarUnlisted
            : starCell;

        let membershipStatus: Member['membershipStatus'] = matchedExisting?.membershipStatus;
        if (statusIdx !== -1) {
          const rawStatus = normalizeText(row[statusIdx]);
          if (rawStatus) {
            if (rawStatus.includes('roi') || rawStatus === 'left' || rawStatus.includes('nghi')) {
              membershipStatus = 'left';
            } else if (
              rawStatus.includes('moi chuyen') ||
              rawStatus.includes('chuyen vao') ||
              rawStatus === 'new_transfer' ||
              rawStatus === 'new'
            ) {
              membershipStatus = 'new_transfer';
            } else if (
              rawStatus.includes('dang sinh hoat') ||
              rawStatus.includes('sinh hoat') ||
              rawStatus === 'active'
            ) {
              membershipStatus = 'active';
            } else {
              issues.push({
                sheet: memberSheet.name,
                row: rowNum,
                severity: 'warning',
                message: `Dòng ${rowNum} (${fullName}): Trạng thái "${String(row[statusIdx])}" chưa chuẩn (dùng: Đang sinh hoạt | Mới chuyển vào | Rời đi).`,
              });
            }
          }
        }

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
          ...(typeof inStudentDorm === 'boolean' ? { inStudentDorm } : {}),
          ...(typeof isStarUnlisted === 'boolean' ? { isStarUnlisted } : {}),
          ...(membershipStatus ? { membershipStatus } : {}),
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

  const standardResult: ParsedImportResult = {
    fileName: file.name,
    detectedSheets,
    members: parsedMembers,
    attendanceRows: parsedAttendanceRows,
    attendanceWeeks,
    targetRows: parsedTargetRows,
    targetYears,
    ...(baptismResult.rows.length > 0 ? { baptismRows: baptismResult.rows } : {}),
    issues,
    totalValidRows,
    hasBlockingErrors: hasHeaderError || totalValidRows === 0,
  };
  if (baptismResult.rows.length > 0) {
    mergeBaptismRowsIntoMembers(standardResult, baptismResult.rows, existingMembers);
  }
  return standardResult;
}
