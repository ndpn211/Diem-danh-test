import {
  AttendanceWeekDoc,
  LocalStoreState,
  Member,
  MemberCategory,
  TargetYearDoc,
} from '../types';
import { getWeekInfoFromDate } from '../utils/dates';

type GroupCode = 'SV1' | 'SV2' | 'SV3' | 'SV4' | 'SV5' | 'SV6' | 'TNDL' | 'GDT' | 'TLAO' | 'TEEN';
type MeetCode = 'CN' | 'PA' | 'TG' | 'TN' | 'BC' | 'NTT' | 'NCSS';

interface RawRosterEntry {
  stt: number;
  fullName: string;
  to?: number;
  isNew?: boolean;
  birthYear: number;
  gender: 'Nam' | 'Nữ';
  code: GroupCode;
  t1?: MeetCode[];
  t2?: MeetCode[];
  t3?: MeetCode[];
}

const CODE_TO_CATEGORY: Record<GroupCode, MemberCategory> = {
  SV1: 'SV1',
  SV2: 'SV2',
  SV3: 'SV3',
  SV4: 'SV4',
  SV5: 'SV5',
  SV6: 'SV6',
  TNDL: 'TN đi làm',
  GDT: 'Gia đình trẻ',
  TLAO: 'Trung lão',
  TEEN: 'Thiếu niên',
};

const MEET_BIT: Record<MeetCode, number> = {
  CN: 1,   // Cầu nguyện
  PA: 2,   // Đi ra Phúc Âm
  TG: 4,   // Nhóm tư gia
  TN: 8,   // Nhóm tổ nhỏ
  BC: 16,  // Nhóm Bàn-Chúa
  NTT: 32, // Nói tiên tri
  NCSS: 64, // Đọc NCSS
};

function codesToMask(codes?: MeetCode[]): number {
  if (!codes || codes.length === 0) return 0;
  let mask = 0;
  for (const c of codes) {
    mask |= MEET_BIT[c];
  }
  return mask;
}

const RAW_ROSTER_112: RawRosterEntry[] = [
  { stt: 1, fullName: 'Lê Huỳnh Như An', to: 1, birthYear: 2005, gender: 'Nữ', code: 'SV4', t1: ['CN', 'NCSS', 'TG', 'TN'], t2: ['CN', 'NCSS', 'TG', 'TN', 'BC'], t3: ['NCSS', 'TG', 'TN'] },
  { stt: 2, fullName: 'Nguyễn Thị Linh An', to: 1, birthYear: 1992, gender: 'Nữ', code: 'TNDL', t1: ['CN', 'BC', 'NTT'], t2: ['CN', 'NCSS', 'BC', 'NTT'], t3: ['TN', 'BC', 'NTT'] },
  { stt: 3, fullName: 'Nguyễn Lâm Kỳ Anh', to: 1, birthYear: 2006, gender: 'Nam', code: 'SV2', t1: ['NCSS', 'TG', 'TN', 'BC', 'NTT'], t2: ['NCSS', 'TG', 'TN', 'BC'], t3: ['CN', 'NCSS', 'TG'] },
  { stt: 4, fullName: 'Lý Văn Công', to: 1, birthYear: 2003, gender: 'Nam', code: 'TNDL', t1: ['NCSS', 'TG', 'TN', 'BC', 'NTT'], t2: ['CN', 'NCSS', 'TG', 'TN', 'BC', 'NTT'], t3: ['CN', 'NCSS', 'TG', 'TN', 'BC', 'NTT'] },
  { stt: 5, fullName: 'Nguyễn Thị Trúc Đào', to: 1, birthYear: 1998, gender: 'Nữ', code: 'GDT' },
  { stt: 6, fullName: 'Mang Diệu', to: 1, birthYear: 1994, gender: 'Nam', code: 'TNDL' },
  { stt: 7, fullName: 'Nguyễn Thị Thu Hoài', to: 1, birthYear: 1992, gender: 'Nữ', code: 'TNDL' },
  { stt: 8, fullName: 'Lưu Gia Huy', to: 1, birthYear: 2008, gender: 'Nam', code: 'SV1' },
  { stt: 9, fullName: 'Phạm Xuân Mai', to: 1, birthYear: 1992, gender: 'Nữ', code: 'GDT', t1: ['CN', 'NCSS', 'TG', 'TN', 'BC', 'NTT'], t2: ['CN', 'NCSS', 'TG', 'TN', 'BC', 'NTT'], t3: ['CN', 'NCSS', 'TG', 'TN', 'BC', 'NTT'] },
  { stt: 10, fullName: 'Đặng Kim Ngọc', to: 1, birthYear: 1996, gender: 'Nữ', code: 'GDT' },
  { stt: 11, fullName: 'Nguyễn Đình Phước Nguyên', to: 1, birthYear: 1992, gender: 'Nam', code: 'GDT', t3: ['BC', 'NTT'] },
  { stt: 12, fullName: 'Võ Linh Nhân', to: 1, birthYear: 2003, gender: 'Nam', code: 'SV5' },
  { stt: 13, fullName: 'Mang Nho', to: 1, birthYear: 2004, gender: 'Nam', code: 'TNDL' },
  { stt: 14, fullName: 'Tăng Huệ Phấn', to: 1, birthYear: 1992, gender: 'Nữ', code: 'TNDL', t1: ['CN', 'NCSS', 'TG', 'TN', 'BC', 'NTT'], t2: ['TG'], t3: ['CN', 'TG', 'TN'] },
  { stt: 15, fullName: 'Lê Nguyễn Thiên Phước', to: 1, birthYear: 2005, gender: 'Nữ', code: 'SV4', t1: ['TN', 'BC'], t2: ['TN', 'BC', 'NTT'], t3: ['TN', 'BC'] },
  { stt: 16, fullName: 'Nguyễn Văn Quan', to: 1, birthYear: 1990, gender: 'Nam', code: 'TNDL', t3: ['BC', 'NTT'] },
  { stt: 17, fullName: 'Lê Nguyễn Thanh Thảo', to: 1, birthYear: 2000, gender: 'Nữ', code: 'SV6' },
  { stt: 18, fullName: 'Lương Thị Thảo', to: 1, birthYear: 1989, gender: 'Nữ', code: 'TNDL' },
  { stt: 19, fullName: 'Phùng Thị Tuyền', to: 1, birthYear: 1993, gender: 'Nữ', code: 'GDT' },
  { stt: 20, fullName: 'Nguyễn Văn Vinh', to: 1, birthYear: 1996, gender: 'Nam', code: 'GDT', t1: ['NCSS', 'TG', 'TN', 'BC', 'NTT'], t2: ['CN', 'NCSS', 'TG', 'TN', 'BC', 'NTT'], t3: ['CN', 'PA', 'NCSS', 'TG', 'TN', 'BC', 'NTT'] },
  { stt: 21, fullName: 'Đoàn Trần Ân Điển', to: 2, birthYear: 2000, gender: 'Nam', code: 'TNDL', t2: ['BC', 'NTT'] },
  { stt: 22, fullName: 'Nguyễn Văn Vũ', to: 2, birthYear: 1990, gender: 'Nam', code: 'TNDL', t3: ['BC', 'NTT'] },
  { stt: 23, fullName: 'Lâm Thị Tuyết Minh', to: 3, birthYear: 1968, gender: 'Nữ', code: 'TLAO', t1: ['BC'], t3: ['BC'] },
  { stt: 24, fullName: 'Lê Thị Ngọc Anh', to: 4, birthYear: 1960, gender: 'Nữ', code: 'TLAO', t1: ['CN', 'PA', 'NCSS', 'TG', 'TN', 'BC', 'NTT'], t2: ['CN', 'PA', 'NCSS', 'TG', 'TN', 'BC', 'NTT'], t3: ['CN', 'PA', 'NCSS', 'TG', 'TN', 'BC', 'NTT'] },
  { stt: 25, fullName: 'Lưu Phúc Định', to: 4, birthYear: 1959, gender: 'Nam', code: 'TLAO', t1: ['CN', 'PA', 'NCSS', 'TG', 'TN', 'BC', 'NTT'], t2: ['CN', 'NCSS', 'TG', 'TN', 'BC', 'NTT'], t3: ['CN', 'NCSS', 'TG', 'TN', 'BC', 'NTT'] },
  { stt: 26, fullName: 'Hỉ Nhì Múi', to: 4, birthYear: 1960, gender: 'Nữ', code: 'TLAO', t1: ['CN', 'NCSS', 'TG', 'TN', 'BC', 'NTT'], t2: ['CN', 'NCSS', 'TG', 'TN', 'BC', 'NTT'], t3: ['CN', 'NCSS', 'TG', 'TN', 'BC', 'NTT'] },
  { stt: 27, fullName: 'Trần Thái Tỉ', to: 4, birthYear: 2002, gender: 'Nam', code: 'TLAO' },
  { stt: 28, fullName: 'Nguyễn Thị Tuyến', to: 4, birthYear: 1986, gender: 'Nữ', code: 'TLAO' },
  { stt: 29, fullName: 'Lữ Thị Út', to: 5, birthYear: 1957, gender: 'Nữ', code: 'TLAO', t1: ['CN', 'NCSS', 'TG', 'TN', 'BC', 'NTT'], t3: ['CN', 'NCSS', 'TG', 'TN', 'BC', 'NTT'] },
  { stt: 30, fullName: 'A Yun Y Sa Ra', to: 5, birthYear: 1997, gender: 'Nam', code: 'TNDL' },
  { stt: 31, fullName: 'Lưu Chí Bình', to: 6, birthYear: 1970, gender: 'Nam', code: 'TLAO' },
  { stt: 32, fullName: 'Huỳnh Thị Có', to: 6, birthYear: 1955, gender: 'Nữ', code: 'TLAO', t1: ['BC', 'NTT'], t2: ['BC', 'NTT'], t3: ['BC', 'NTT'] },
  { stt: 33, fullName: 'Đoàn Nhật Khiêm Hạ', to: 6, birthYear: 1997, gender: 'Nữ', code: 'TNDL' },
  { stt: 34, fullName: 'Khưu Thị Kiều Hạnh', to: 6, birthYear: 1960, gender: 'Nữ', code: 'TLAO', t1: ['CN', 'PA', 'NCSS', 'TG', 'TN', 'BC', 'NTT'], t2: ['CN', 'PA', 'NCSS', 'TG', 'TN', 'BC', 'NTT'], t3: ['CN', 'NCSS', 'TG', 'TN', 'BC', 'NTT'] },
  { stt: 35, fullName: 'Phan Thị Quỳnh Loan', to: 6, birthYear: 1980, gender: 'Nam', code: 'TLAO' },
  { stt: 36, fullName: 'Nguyễn Thị Xuân Mai', to: 6, birthYear: 1985, gender: 'Nữ', code: 'TLAO', t2: ['BC', 'NTT'], t3: ['BC', 'NTT'] },
  { stt: 37, fullName: 'Nguyễn Thị Huyền Nga', to: 6, birthYear: 1966, gender: 'Nữ', code: 'TLAO', t1: ['BC'], t2: ['BC'], t3: ['BC', 'NTT'] },
  { stt: 38, fullName: 'Nguyễn Thị Tuyết', to: 6, birthYear: 1965, gender: 'Nữ', code: 'TLAO', t1: ['TG', 'TN', 'BC', 'NTT'], t2: ['CN', 'BC', 'NTT'], t3: ['BC', 'NTT'] },
  { stt: 39, fullName: 'Trần Rin', to: 9, birthYear: 1960, gender: 'Nam', code: 'TLAO', t1: ['CN', 'NCSS', 'TG', 'TN', 'BC', 'NTT'], t2: ['CN', 'BC', 'NTT'], t3: ['CN', 'NCSS', 'TG', 'TN', 'BC', 'NTT'] },
  { stt: 40, fullName: 'Dương Thị Bạch Sương', to: 9, birthYear: 1954, gender: 'Nữ', code: 'TLAO', t1: ['CN', 'PA', 'NCSS', 'TG', 'TN', 'BC', 'NTT'], t2: ['CN', 'PA', 'NCSS', 'TG', 'TN', 'BC'], t3: ['CN', 'NCSS', 'TG', 'TN', 'BC'] },
  { stt: 41, fullName: 'Dương Trung Bảo', to: 44, birthYear: 2002, gender: 'Nam', code: 'TNDL' },
  { stt: 42, fullName: 'Chung Tá Bình', to: 44, birthYear: 2005, gender: 'Nam', code: 'TNDL' },
  { stt: 43, fullName: 'Lương Khang Cường', to: 44, birthYear: 2014, gender: 'Nam', code: 'TEEN' },
  { stt: 44, fullName: 'Bo Bo Thị Thanh Hà', to: 44, birthYear: 2006, gender: 'Nữ', code: 'SV1', t1: ['TG', 'TN', 'BC', 'NTT'], t2: ['TG', 'TN', 'BC', 'NTT'], t3: ['TG', 'TN'] },
  { stt: 45, fullName: 'Trương Ngọc Hiền', to: 44, birthYear: 1969, gender: 'Nữ', code: 'GDT' },
  { stt: 46, fullName: 'Nguyễn Thị Trúc Hương', to: 44, birthYear: 2003, gender: 'Nữ', code: 'SV3' },
  { stt: 47, fullName: 'Nguyễn Thị Bích Hường', to: 44, birthYear: 1978, gender: 'Nữ', code: 'TLAO' },
  { stt: 48, fullName: 'Huỳnh Nguyệt Khanh', to: 44, birthYear: 1961, gender: 'Nữ', code: 'TLAO' },
  { stt: 49, fullName: 'Lê Nhã Kỳ', to: 44, birthYear: 2009, gender: 'Nữ', code: 'TEEN' },
  { stt: 50, fullName: 'Phan Thị Phượng Liên', to: 44, birthYear: 1980, gender: 'Nữ', code: 'TLAO' },
  { stt: 51, fullName: 'Nguyễn Thị Yến Linh', to: 44, birthYear: 2002, gender: 'Nữ', code: 'TNDL' },
  { stt: 52, fullName: 'Lâm Gia Lương', to: 44, birthYear: 2010, gender: 'Nam', code: 'TEEN' },
  { stt: 53, fullName: 'Tăng Huệ Mẫn', to: 44, birthYear: 2000, gender: 'Nữ', code: 'TNDL' },
  { stt: 54, fullName: 'Điều Nhật Minh', to: 44, birthYear: 2004, gender: 'Nam', code: 'TNDL' },
  { stt: 55, fullName: 'Trần Tiểu Ngọc', to: 44, birthYear: 1989, gender: 'Nữ', code: 'GDT' },
  { stt: 56, fullName: 'Phạm Bảo Ngọc', to: 44, birthYear: 2005, gender: 'Nữ', code: 'GDT' },
  { stt: 57, fullName: 'Hồ Hải Minh Ngọc', to: 44, birthYear: 1981, gender: 'Nữ', code: 'TNDL' },
  { stt: 58, fullName: 'Nguyễn Hoàng Trọng Phát', to: 44, birthYear: 2003, gender: 'Nam', code: 'TNDL' },
  { stt: 59, fullName: 'Triệu Thị Thành', to: 44, birthYear: 1976, gender: 'Nữ', code: 'TLAO' },
  { stt: 60, fullName: 'Trần Thị Thu', to: 44, birthYear: 1979, gender: 'Nữ', code: 'TLAO' },
  { stt: 61, fullName: 'Nguyễn Gia Thụ', to: 44, birthYear: 2004, gender: 'Nam', code: 'SV4' },
  { stt: 62, fullName: 'Nguyễn Thị Trúc Thương', to: 44, birthYear: 2005, gender: 'Nữ', code: 'TNDL' },
  { stt: 63, fullName: 'Nguyễn Thị Đông Trúc', to: 44, birthYear: 1998, gender: 'Nữ', code: 'TNDL' },
  { stt: 64, fullName: 'Tăng Vĩ Trung', to: 44, birthYear: 1956, gender: 'Nam', code: 'TNDL' },
  { stt: 65, fullName: 'Đặng Thị Bạch Tuyết', to: 44, birthYear: 1967, gender: 'Nữ', code: 'TLAO' },
  { stt: 66, fullName: 'Lương Minh Yến', to: 44, birthYear: 2009, gender: 'Nữ', code: 'TEEN' },
  { stt: 67, fullName: 'Nguyễn Thị Xuân Mai', to: 44, birthYear: 2001, gender: 'Nữ', code: 'TNDL' },
  { stt: 68, fullName: 'Trần Tô Kim Anh', to: 99, birthYear: 2003, gender: 'Nữ', code: 'TNDL' },
  { stt: 69, fullName: 'Bàng Việt Bắc', to: 99, birthYear: 2005, gender: 'Nam', code: 'TNDL' },
  { stt: 70, fullName: 'Dương Đồng Bảo Châu', to: 99, birthYear: 2009, gender: 'Nữ', code: 'TEEN' },
  { stt: 71, fullName: 'Mai Thành Danh', to: 99, birthYear: 2005, gender: 'Nam', code: 'TNDL' },
  { stt: 72, fullName: 'Nguyễn Ngọc Thanh Hằng', to: 99, birthYear: 1999, gender: 'Nữ', code: 'TNDL' },
  { stt: 73, fullName: 'Thái Bửu Hoàng', to: 99, birthYear: 1990, gender: 'Nam', code: 'TNDL' },
  { stt: 74, fullName: 'Võ Quốc Hùng', to: 99, birthYear: 1957, gender: 'Nam', code: 'TLAO' },
  { stt: 75, fullName: 'Nguyễn Ngọc Hưng', to: 99, birthYear: 2004, gender: 'Nam', code: 'TNDL' },
  { stt: 76, fullName: 'Nguyễn Thị Linh Huyền', to: 99, birthYear: 2004, gender: 'Nữ', code: 'GDT' },
  { stt: 77, fullName: 'Lâm Gia Lạc', to: 99, birthYear: 2005, gender: 'Nam', code: 'TNDL' },
  { stt: 78, fullName: 'Nguyễn Thị Linh', to: 99, birthYear: 1996, gender: 'Nữ', code: 'TLAO' },
  { stt: 79, fullName: 'Trần Thị Mỹ Linh', to: 99, birthYear: 1977, gender: 'Nữ', code: 'TNDL' },
  { stt: 80, fullName: 'Nguyễn Thị Trúc Mai', to: 99, birthYear: 1998, gender: 'Nữ', code: 'TNDL' },
  { stt: 81, fullName: 'Đinh Thị Thanh Minh', to: 99, birthYear: 1960, gender: 'Nữ', code: 'TLAO' },
  { stt: 82, fullName: 'Hỷ Huyền My', to: 99, birthYear: 2003, gender: 'Nữ', code: 'TNDL' },
  { stt: 83, fullName: 'Nguyễn Thị Thanh Ngân', to: 99, birthYear: 2002, gender: 'Nữ', code: 'TNDL' },
  { stt: 84, fullName: 'Hồ Thanh Nguyên', to: 99, birthYear: 2009, gender: 'Nam', code: 'TEEN' },
  { stt: 85, fullName: 'Vòng A Pẩu', to: 99, birthYear: 1961, gender: 'Nam', code: 'TLAO' },
  { stt: 86, fullName: 'Lương Hữu Phương', to: 99, birthYear: 1973, gender: 'Nam', code: 'TLAO' },
  { stt: 87, fullName: 'Hoàng Văn Quyết', to: 99, birthYear: 1966, gender: 'Nam', code: 'TLAO' },
  { stt: 88, fullName: 'Hứa Minh Tú', to: 99, birthYear: 2000, gender: 'Nam', code: 'TNDL' },
  { stt: 89, fullName: 'Mẫu Thị Tuyết', to: 99, birthYear: 2003, gender: 'Nữ', code: 'TNDL' },
  { stt: 90, fullName: 'Trần Văn Viễn', to: 99, birthYear: 1995, gender: 'Nam', code: 'TNDL' },
  { stt: 91, fullName: 'Cao Nguyễn Khánh Vy', to: 99, birthYear: 2008, gender: 'Nữ', code: 'TEEN' },
  { stt: 92, fullName: 'Nguyễn Đình Tú', to: 100, birthYear: 1965, gender: 'Nam', code: 'TLAO' },
  { stt: 93, fullName: 'Trần Thị Hồng Yến', to: 100, birthYear: 1977, gender: 'Nữ', code: 'TLAO' },
  { stt: 94, fullName: 'Nguyễn Thành An', to: 100, birthYear: 1993, gender: 'Nam', code: 'TNDL' },
  { stt: 95, fullName: 'Bùi Thị Y Bình', to: 100, birthYear: 1995, gender: 'Nữ', code: 'GDT' },
  { stt: 96, fullName: 'Lê Thị Chi', to: 100, birthYear: 1961, gender: 'Nữ', code: 'TLAO' },
  { stt: 97, fullName: 'Phan Thị Thái Hà', to: 100, birthYear: 1986, gender: 'Nữ', code: 'TLAO' },
  { stt: 98, fullName: 'Hứa Tử Như', to: 100, birthYear: 2011, gender: 'Nữ', code: 'TEEN' },
  { stt: 99, fullName: 'Lê Thị Hằng Ni', to: 100, birthYear: 1989, gender: 'Nữ', code: 'GDT' },
  { stt: 100, fullName: 'Trần Uỷ San', to: 100, birthYear: 1972, gender: 'Nữ', code: 'TLAO' },
  { stt: 101, fullName: 'Lê Thị Cẩm Thúy', to: 100, birthYear: 1982, gender: 'Nữ', code: 'TNDL' },
  { stt: 102, fullName: 'Lâm Nữ Thùy Trang', to: 100, birthYear: 2007, gender: 'Nữ', code: 'TNDL' },
  { stt: 103, fullName: 'Huỳnh Thị Kim Trinh', to: 100, birthYear: 1955, gender: 'Nữ', code: 'TNDL' },
  { stt: 104, fullName: 'Nguyễn Văn Trường', to: 100, birthYear: 1997, gender: 'Nam', code: 'TNDL' },
  { stt: 105, fullName: 'Nguyễn Thanh Tùng', to: 100, birthYear: 2005, gender: 'Nam', code: 'TNDL' },
  { stt: 106, fullName: 'Chu Thị Phép', to: 100, birthYear: 1934, gender: 'Nữ', code: 'TLAO' },
  { stt: 107, fullName: 'Bá Thị Kim Tươi', to: 100, birthYear: 2002, gender: 'Nữ', code: 'GDT' },
  { stt: 108, fullName: 'Trần Phú Đức', isNew: true, birthYear: 1968, gender: 'Nam', code: 'TLAO' },
  { stt: 109, fullName: 'Trang Sỹ Anh Tài', isNew: true, birthYear: 2005, gender: 'Nam', code: 'SV3', t1: ['TG', 'TN'], t2: ['TG', 'TN'], t3: ['TG', 'TN'] },
  { stt: 110, fullName: 'Nguyễn Quang Khải', isNew: true, birthYear: 1981, gender: 'Nam', code: 'GDT' },
  { stt: 111, fullName: 'Phan Tùng Quân', isNew: true, birthYear: 2001, gender: 'Nam', code: 'TNDL', t1: ['TG', 'TN', 'BC', 'NTT'], t2: ['TG', 'TN', 'BC', 'NTT'], t3: ['TG', 'TN'] },
  { stt: 112, fullName: 'Nguyễn Ngọc Bảo Như', to: 1, birthYear: 2008, gender: 'Nữ', code: 'SV1', t1: ['CN', 'NCSS', 'TG', 'TN', 'BC'], t2: ['CN', 'NCSS', 'TG', 'TN', 'BC'], t3: ['NCSS', 'TG', 'TN', 'BC'] },
];

function makeMemberId(stt: number): string {
  return `tp_${String(stt).padStart(3, '0')}`;
}

export const SEED_MEMBERS: Member[] = RAW_ROSTER_112.map((entry) => ({
  id: makeMemberId(entry.stt),
  fullName: entry.fullName,
  group: entry.to !== undefined ? `Tổ ${entry.to}` : 'Người mới',
  category: CODE_TO_CATEGORY[entry.code],
  baptismDate: '',
  phone: '',
  note: `NS: ${entry.birthYear} · ${entry.gender}${entry.isNew ? ' · Người mới' : ''}`,
  isActive: true,
}));

// Canonical December 2026 weeks:
// T1: 30/11/2026 - 06/12/2026 (Thu 03/12/2026) -> 2026-W49
// T2: 07/12/2026 - 13/12/2026 (Thu 10/12/2026) -> 2026-W50
// T3: 14/12/2026 - 20/12/2026 (Thu 17/12/2026) -> 2026-W51
const DEC_2026_W1 = getWeekInfoFromDate(new Date(2026, 11, 3));
const DEC_2026_W2 = getWeekInfoFromDate(new Date(2026, 11, 10));
const DEC_2026_W3 = getWeekInfoFromDate(new Date(2026, 11, 17));

export const DEFAULT_DEC_2026_WEEK_KEY = DEC_2026_W3.weekKey;

export function buildSeedAttendance(): Record<string, AttendanceWeekDoc> {
  const w1Records: Record<string, number> = {};
  const w2Records: Record<string, number> = {};
  const w3Records: Record<string, number> = {};

  for (const entry of RAW_ROSTER_112) {
    const id = makeMemberId(entry.stt);
    const m1 = codesToMask(entry.t1);
    const m2 = codesToMask(entry.t2);
    const m3 = codesToMask(entry.t3);
    if (m1 > 0) w1Records[id] = m1;
    if (m2 > 0) w2Records[id] = m2;
    if (m3 > 0) w3Records[id] = m3;
  }

  return {
    [DEC_2026_W1.weekKey]: {
      weekKey: DEC_2026_W1.weekKey,
      year: DEC_2026_W1.year,
      month: DEC_2026_W1.month,
      records: w1Records,
    },
    [DEC_2026_W2.weekKey]: {
      weekKey: DEC_2026_W2.weekKey,
      year: DEC_2026_W2.year,
      month: DEC_2026_W2.month,
      records: w2Records,
    },
    [DEC_2026_W3.weekKey]: {
      weekKey: DEC_2026_W3.weekKey,
      year: DEC_2026_W3.year,
      month: DEC_2026_W3.month,
      records: w3Records,
    },
  };
}

export const SEED_TARGETS_2026: TargetYearDoc = {
  year: 2026,
  items: {
    totalMembers: { annual: 120, monthly: 112 },
    baptism: { annual: 12, monthly: 1 },
    newBelievers: { annual: 12, monthly: 4 },
    prayer: { annual: 20, monthly: 16 },
    gospel: { annual: 15, monthly: 10 },
    homeMeeting: { annual: 25, monthly: 20 },
    smallGroup: { annual: 28, monthly: 24 },
    lordsTable: { annual: 35, monthly: 30 },
    prophesying: { annual: 25, monthly: 22 },
    lifeStudy: { annual: 22, monthly: 18 },
  },
};

export const SEED_TARGETS_2027: TargetYearDoc = {
  year: 2027,
  items: {
    totalMembers: { annual: 135, monthly: 125 },
    baptism: { annual: 15, monthly: 2 },
    newBelievers: { annual: 15, monthly: 6 },
    prayer: { annual: 25, monthly: 20 },
    gospel: { annual: 20, monthly: 15 },
    homeMeeting: { annual: 30, monthly: 25 },
    smallGroup: { annual: 35, monthly: 30 },
    lordsTable: { annual: 45, monthly: 38 },
    prophesying: { annual: 32, monthly: 28 },
    lifeStudy: { annual: 28, monthly: 24 },
  },
};

export function buildSeedStore(): LocalStoreState {
  return {
    members: SEED_MEMBERS,
    attendance: buildSeedAttendance(),
    targets: {
      2026: SEED_TARGETS_2026,
      2027: SEED_TARGETS_2027,
    },
    followups: {},
  };
}
