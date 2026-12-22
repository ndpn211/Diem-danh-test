import {
  AttendanceWeekDoc,
  FollowUpItem,
  LocalStoreState,
  Member,
  TargetYearDoc,
} from '../types';
import { getTodayWeekKey, getWeeksInYear } from '../utils/dates';

export const SEED_MEMBERS: Member[] = [
  { id: 'm_01', fullName: 'Nguyễn Minh Khôi', group: 'Tổ 1', category: 'Gia đình trẻ', baptismDate: '2018-05-12', phone: '0903 112 456', note: 'Phụ trách Tổ 1', isActive: true },
  { id: 'm_02', fullName: 'Trần Thị Ngọc Lan', group: 'Tổ 1', category: 'Gia đình trẻ', baptismDate: '2019-03-20', phone: '0908 223 789', note: 'Hỗ trợ tiếp đón', isActive: true },
  { id: 'm_03', fullName: 'Lê Hoàng Gia Bảo', group: 'Tổ 1', category: 'SV3', baptismDate: '2024-06-15', phone: '0912 345 678', note: 'ĐH Bách Khoa', isActive: true },
  { id: 'm_04', fullName: 'Phạm Thùy Dương', group: 'Tổ 1', category: 'SV2', baptismDate: '2025-02-08', phone: '0938 456 123', note: '', isActive: true },
  { id: 'm_05', fullName: 'Võ Đức Thịnh', group: 'Tổ 1', category: 'TN đi làm', baptismDate: '2021-10-03', phone: '0977 889 102', note: '', isActive: true },
  { id: 'm_06', fullName: 'Huỳnh Quốc Anh', group: 'Tổ 1', category: 'Mới', baptismDate: '', phone: '0901 667 321', note: 'Liên hệ qua Phúc Âm Q.Tân Phú', isActive: true },

  { id: 'm_07', fullName: 'Đặng Văn Hùng', group: 'Tổ 2', category: 'Trung lão', baptismDate: '2010-08-22', phone: '0903 554 908', note: 'Phụ trách Tổ 2', isActive: true },
  { id: 'm_08', fullName: 'Bùi Thị Thanh Thảo', group: 'Tổ 2', category: 'Trung lão', baptismDate: '2011-04-14', phone: '0909 441 215', note: 'Mở nhà nhóm tư gia', isActive: true },
  { id: 'm_09', fullName: 'Ngô Tấn Phát', group: 'Tổ 2', category: 'SV4', baptismDate: '2023-07-09', phone: '0944 512 330', note: 'ĐH Kinh Tế', isActive: true },
  { id: 'm_10', fullName: 'Lý Mỹ Tiên', group: 'Tổ 2', category: 'SV1', baptismDate: '2026-03-15', phone: '0965 721 482', note: 'Mới báp-têm quý I', isActive: true },
  { id: 'm_11', fullName: 'Phan Khánh Linh', group: 'Tổ 2', category: 'Thiếu niên', baptismDate: '2025-11-23', phone: '0932 109 884', note: '', isActive: true },
  { id: 'm_12', fullName: 'Đỗ Quang Minh', group: 'Tổ 2', category: 'TN đi làm', baptismDate: '2022-09-10', phone: '0983 221 674', note: 'Thường tăng ca tối thứ 4', isActive: true },

  { id: 'm_13', fullName: 'Trương Hữu Nghĩa', group: 'Tổ 3', category: 'TN đi làm', baptismDate: '2020-01-19', phone: '0902 778 450', note: 'Phụ trách Tổ 3', isActive: true },
  { id: 'm_14', fullName: 'Vũ Ngọc Hân', group: 'Tổ 3', category: 'Gia đình trẻ', baptismDate: '2019-12-01', phone: '0906 334 119', note: '', isActive: true },
  { id: 'm_15', fullName: 'Hồ Minh Trí', group: 'Tổ 3', category: 'SV5', baptismDate: '2022-05-08', phone: '0918 654 321', note: 'Chuẩn bị tốt nghiệp', isActive: true },
  { id: 'm_16', fullName: 'Dương Bảo Trâm', group: 'Tổ 3', category: 'SV2', baptismDate: '2026-07-12', phone: '0934 789 210', note: 'Mới báp-têm quý III', isActive: true },
  { id: 'm_17', fullName: 'Tạ Gia Huy', group: 'Tổ 3', category: 'Thiếu niên', baptismDate: '', phone: '0971 234 098', note: 'Đang theo học Lời Chúa', isActive: true },
  { id: 'm_18', fullName: 'Cao Thị Kim Oanh', group: 'Tổ 3', category: 'Mới', baptismDate: '', phone: '0907 889 445', note: 'Tham gia nhóm tư gia từ T11', isActive: true },

  { id: 'm_19', fullName: 'Nguyễn Thành Đạt', group: 'Tổ 4', category: 'Gia đình trẻ', baptismDate: '2017-02-14', phone: '0903 998 112', note: 'Phụ trách Tổ 4', isActive: true },
  { id: 'm_20', fullName: 'Mai Phương Anh', group: 'Tổ 4', category: 'SV1', baptismDate: '2026-10-04', phone: '0914 226 550', note: 'Mới báp-têm quý IV', isActive: true },
  { id: 'm_21', fullName: 'Lâm Tuấn Kiệt', group: 'Tổ 4', category: 'SV3', baptismDate: '2024-04-21', phone: '0933 612 778', note: '', isActive: true },
  { id: 'm_22', fullName: 'Châu Thị Thu Hà', group: 'Tổ 4', category: 'Trung lão', baptismDate: '2014-06-30', phone: '0908 115 339', note: '', isActive: true },
];

export const SEED_TARGETS_2026: TargetYearDoc = {
  year: 2026,
  items: {
    totalMembers: { annual: 26, monthly: 24 },
    baptism: { annual: 6, monthly: 1 },
    newBelievers: { annual: 4, monthly: 3 },
    prayer: { annual: 14, monthly: 12 },
    gospel: { annual: 12, monthly: 10 },
    homeMeeting: { annual: 15, monthly: 14 },
    smallGroup: { annual: 18, monthly: 16 },
    lordsTable: { annual: 20, monthly: 19 },
    prophesying: { annual: 15, monthly: 14 },
    lifeStudy: { annual: 18, monthly: 16 },
  },
};

export const SEED_TARGETS_2027: TargetYearDoc = {
  year: 2027,
  items: {
    totalMembers: { annual: 32, monthly: 28 },
    baptism: { annual: 8, monthly: 1 },
    newBelievers: { annual: 6, monthly: 4 },
    prayer: { annual: 18, monthly: 15 },
    gospel: { annual: 15, monthly: 13 },
    homeMeeting: { annual: 18, monthly: 16 },
    smallGroup: { annual: 22, monthly: 20 },
    lordsTable: { annual: 25, monthly: 23 },
    prophesying: { annual: 18, monthly: 16 },
    lifeStudy: { annual: 22, monthly: 20 },
  },
};

// Deterministic pseudo-random generator for clean realistic seed attendance
function seededRand(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

export function buildSeedAttendance(year = 2026): Record<string, AttendanceWeekDoc> {
  const weeks = getWeeksInYear(year);
  const currentKey = getTodayWeekKey();
  const result: Record<string, AttendanceWeekDoc> = {};

  weeks.forEach((week, wIdx) => {
    if (week.weekKey > currentKey && year === 2026) return;
    const records: Record<string, number> = {};
    // Gradual fellowship growth across the year
    const growthBoost = (wIdx / Math.max(1, weeks.length)) * 0.14;

    SEED_MEMBERS.forEach((member, mIdx) => {
      // Skip "Mới" members in early months for realism
      if (member.id === 'm_06' && week.month < 9) return;
      if (member.id === 'm_18' && week.month < 11) return;
      if (member.id === 'm_20' && week.month < 5) return;

      const baseEngagement =
        member.category === 'Gia đình trẻ' || member.category === 'Trung lão'
          ? 0.78
          : member.category === 'Mới'
          ? 0.48
          : 0.68;

      let mask = 0;
      const meetProbs = [
        0.58 + growthBoost, // Cầu nguyện (1)
        0.52 + growthBoost, // Đi ra Phúc Âm (2)
        0.65 + growthBoost, // Nhóm tư gia (4)
        0.74 + growthBoost, // Nhóm tổ nhỏ (8)
        0.84 + growthBoost * 0.7, // Nhóm Bàn-Chúa (16)
        0.64 + growthBoost, // Nói tiên tri (32)
        0.72 + growthBoost, // Đọc NCSS (64)
      ];

      for (let b = 0; b < 7; b++) {
        const r = seededRand((wIdx + 1) * 131 + (mIdx + 1) * 37 + b * 17);
        const threshold = Math.min(0.95, meetProbs[b] * (baseEngagement / 0.7));
        if (r < threshold) {
          mask |= 1 << b;
        }
      }
      if (mask > 0) {
        records[member.id] = mask;
      }
    });

    result[week.weekKey] = {
      weekKey: week.weekKey,
      year: week.year,
      month: week.month,
      records,
    };
  });

  return result;
}

export function buildSeedStore(): LocalStoreState {
  const currentWeek = getTodayWeekKey();
  const followups: Record<string, FollowUpItem> = {
    [`auto_${currentWeek}_m_06`]: {
      id: `auto_${currentWeek}_m_06`,
      memberId: 'm_06',
      memberName: 'Huỳnh Quốc Anh',
      group: 'Tổ 1',
      category: 'Mới',
      periodKey: currentWeek,
      absentCount: 3,
      absentMeetings: ['Cầu nguyện', 'Đi ra Phúc Âm', 'Đọc NCSS'],
      method: 'Gọi điện hỏi thăm, mời uống cà phê cuối tuần',
      assignee: 'Nguyễn Minh Khôi',
      note: 'Bạn mới đi làm lại, cần khích lệ đọc NCSS.',
      status: 'pending',
      source: 'auto',
    },
    manual_seed_1: {
      id: 'manual_seed_1',
      memberId: 'm_18',
      memberName: 'Cao Thị Kim Oanh',
      group: 'Tổ 3',
      category: 'Mới',
      periodKey: currentWeek,
      absentCount: 0,
      absentMeetings: [],
      method: 'Gửi sách Lời Sống + thăm nhà thứ Bảy',
      assignee: 'Vũ Ngọc Hân',
      note: 'Hẹn 16h thứ Bảy ghé nhà nhóm tư gia.',
      status: 'done',
      source: 'manual',
    },
  };

  return {
    members: SEED_MEMBERS,
    attendance: buildSeedAttendance(2026),
    targets: {
      2026: SEED_TARGETS_2026,
      2027: SEED_TARGETS_2027,
    },
    followups,
  };
}
