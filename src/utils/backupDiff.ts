import { LocalStoreState, MeetingKey, MEETINGS, Member } from '../types';

export interface MemberFieldChange {
  field: 'fullName' | 'group' | 'category' | 'isActive' | 'baptismDate' | 'phone' | 'note';
  label: string;
  from: string;
  to: string;
}

export interface ModifiedMemberDiff {
  id: string;
  fullName: string;
  group: string;
  changes: MemberFieldChange[];
}

export interface AttendanceMeetingDiff {
  key: MeetingKey;
  label: string;
  shortLabel: string;
  added: number;
  removed: number;
  total: number;
}

export interface AttendanceWeekDiff {
  weekKey: string;
  added: number;
  removed: number;
  total: number;
  affectedMembers: number;
}

export interface AttendanceDiffSummary {
  totalSlotChanges: number;
  totalAdded: number;
  totalRemoved: number;
  changedWeeksCount: number;
  affectedMemberWeeks: number;
  byMeeting: AttendanceMeetingDiff[];
  byWeek: AttendanceWeekDiff[];
}

export interface BackupDiffResult {
  addedMembers: Member[];
  removedMembers: Member[];
  modifiedMembers: ModifiedMemberDiff[];
  attendance: AttendanceDiffSummary;
  followupsDelta: {
    baseCount: number;
    currentCount: number;
    added: number;
    removed: number;
  };
  targetsDelta: {
    baseYears: number;
    currentYears: number;
  };
  totalChanges: number;
}

const COMPARED_FIELDS: Array<{
  field: MemberFieldChange['field'];
  label: string;
  format: (m: Member) => string;
}> = [
  { field: 'fullName', label: 'Họ tên', format: (m) => (m.fullName || '').trim() },
  { field: 'group', label: 'Tổ', format: (m) => (m.group || 'Chưa phân tổ').trim() },
  { field: 'category', label: 'Phân loại', format: (m) => (m.category || 'Mới').trim() },
  {
    field: 'isActive',
    label: 'Trạng thái',
    format: (m) => (m.isActive !== false ? 'Đang sinh hoạt' : 'Tạm ngưng'),
  },
  { field: 'baptismDate', label: 'Ngày báp-têm', format: (m) => (m.baptismDate || '').trim() || '—' },
  { field: 'phone', label: 'SĐT', format: (m) => (m.phone || '').trim() || '—' },
  { field: 'note', label: 'Ghi chú', format: (m) => (m.note || '').trim() || '—' },
];

/**
 * Pure client-side diff between two LocalStoreState snapshots.
 * Zero Firestore reads/writes.
 */
export function computeBackupDiff(
  base: LocalStoreState,
  current: LocalStoreState
): BackupDiffResult {
  const baseMembers = new Map<string, Member>();
  const currMembers = new Map<string, Member>();

  base.members.forEach((m) => baseMembers.set(m.id, m));
  current.members.forEach((m) => currMembers.set(m.id, m));

  const addedMembers: Member[] = [];
  const removedMembers: Member[] = [];
  const modifiedMembers: ModifiedMemberDiff[] = [];

  currMembers.forEach((curr, id) => {
    const prev = baseMembers.get(id);
    if (!prev) {
      addedMembers.push(curr);
      return;
    }
    const changes: MemberFieldChange[] = [];
    for (const def of COMPARED_FIELDS) {
      const fromVal = def.format(prev);
      const toVal = def.format(curr);
      if (fromVal !== toVal) {
        changes.push({
          field: def.field,
          label: def.label,
          from: fromVal,
          to: toVal,
        });
      }
    }
    if (changes.length > 0) {
      modifiedMembers.push({
        id,
        fullName: curr.fullName || prev.fullName,
        group: curr.group || prev.group,
        changes,
      });
    }
  });

  baseMembers.forEach((prev, id) => {
    if (!currMembers.has(id)) {
      removedMembers.push(prev);
    }
  });

  // Sort member lists naturally in Vietnamese
  const sortByName = (a: { fullName: string }, b: { fullName: string }) =>
    (a.fullName || '').localeCompare(b.fullName || '', 'vi');
  addedMembers.sort(sortByName);
  removedMembers.sort(sortByName);
  modifiedMembers.sort(sortByName);

  // Attendance bitmask diff
  const weekKeys = new Set<string>([
    ...Object.keys(base.attendance || {}),
    ...Object.keys(current.attendance || {}),
  ]);

  const meetingStats = new Map<MeetingKey, { added: number; removed: number }>();
  MEETINGS.forEach((mt) => meetingStats.set(mt.key, { added: 0, removed: 0 }));

  let totalAdded = 0;
  let totalRemoved = 0;
  let affectedMemberWeeks = 0;
  const byWeek: AttendanceWeekDiff[] = [];

  weekKeys.forEach((weekKey) => {
    const baseRecs = base.attendance?.[weekKey]?.records || {};
    const currRecs = current.attendance?.[weekKey]?.records || {};
    const memberIds = new Set<string>([
      ...Object.keys(baseRecs),
      ...Object.keys(currRecs),
    ]);

    let weekAdded = 0;
    let weekRemoved = 0;
    let weekAffectedMembers = 0;

    memberIds.forEach((mid) => {
      const bMask = Number(baseRecs[mid]) || 0;
      const cMask = Number(currRecs[mid]) || 0;
      const xor = bMask ^ cMask;
      if (xor === 0) return;

      weekAffectedMembers += 1;
      for (const mt of MEETINGS) {
        if ((xor & mt.bit) === 0) continue;
        const stat = meetingStats.get(mt.key)!;
        if ((cMask & mt.bit) !== 0) {
          stat.added += 1;
          weekAdded += 1;
        } else {
          stat.removed += 1;
          weekRemoved += 1;
        }
      }
    });

    if (weekAdded > 0 || weekRemoved > 0) {
      totalAdded += weekAdded;
      totalRemoved += weekRemoved;
      affectedMemberWeeks += weekAffectedMembers;
      byWeek.push({
        weekKey,
        added: weekAdded,
        removed: weekRemoved,
        total: weekAdded + weekRemoved,
        affectedMembers: weekAffectedMembers,
      });
    }
  });

  // Sort newest week first
  byWeek.sort((a, b) => b.weekKey.localeCompare(a.weekKey));

  const byMeeting: AttendanceMeetingDiff[] = MEETINGS.map((mt) => {
    const stat = meetingStats.get(mt.key)!;
    return {
      key: mt.key,
      label: mt.label,
      shortLabel: mt.shortLabel,
      added: stat.added,
      removed: stat.removed,
      total: stat.added + stat.removed,
    };
  });

  const baseFollowUpIds = new Set(Object.keys(base.followups || {}));
  const currFollowUpIds = new Set(Object.keys(current.followups || {}));
  let followupsAdded = 0;
  let followupsRemoved = 0;
  currFollowUpIds.forEach((id) => {
    if (!baseFollowUpIds.has(id)) followupsAdded += 1;
  });
  baseFollowUpIds.forEach((id) => {
    if (!currFollowUpIds.has(id)) followupsRemoved += 1;
  });

  const attendanceTotal = totalAdded + totalRemoved;
  const totalChanges =
    addedMembers.length +
    removedMembers.length +
    modifiedMembers.length +
    attendanceTotal;

  return {
    addedMembers,
    removedMembers,
    modifiedMembers,
    attendance: {
      totalSlotChanges: attendanceTotal,
      totalAdded,
      totalRemoved,
      changedWeeksCount: byWeek.length,
      affectedMemberWeeks,
      byMeeting,
      byWeek,
    },
    followupsDelta: {
      baseCount: baseFollowUpIds.size,
      currentCount: currFollowUpIds.size,
      added: followupsAdded,
      removed: followupsRemoved,
    },
    targetsDelta: {
      baseYears: Object.keys(base.targets || {}).length,
      currentYears: Object.keys(current.targets || {}).length,
    },
    totalChanges,
  };
}
