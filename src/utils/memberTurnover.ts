import { AttendanceWeekDoc, countMeetings, Member, MembershipStatus } from '../types';

function normalizeStatusValue(val: unknown): MembershipStatus | undefined {
  if (val === 'active' || val === 'new_transfer' || val === 'left') return val;
  if (val === 'paused') return 'left';
  return undefined;
}

export function getMemberStatusForMonth(member: Member, monthKey: string): MembershipStatus {
  const map = member.monthlyStatuses;
  if (map && typeof map === 'object') {
    const exact = normalizeStatusValue(map[monthKey]);
    if (exact) return exact;

    const validKeys = Object.keys(map)
      .filter((k) => /^\d{4}-\d{2}$/.test(k) && normalizeStatusValue(map[k]) !== undefined)
      .sort();

    if (validKeys.length > 0) {
      let latestPastKey: string | null = null;
      for (const k of validKeys) {
        if (k < monthKey) latestPastKey = k;
        else break;
      }

      if (latestPastKey) {
        const pastStatus = normalizeStatusValue(map[latestPastKey])!;
        // 'left' carries forward into future months; 'new_transfer' becomes regular 'active'
        return pastStatus === 'left' ? 'left' : 'active';
      }

      // Only future status changes exist (all keys > monthKey): do NOT leak them backward
      // and do NOT fall back to a global membershipStatus that may have been set for a future month.
      return 'active';
    }
  }

  const base = normalizeStatusValue(member.membershipStatus);
  if (base) return base;
  return member.isActive === false ? 'left' : 'active';
}

export interface MonthlyTurnoverResult {
  monthKey: string;
  prevMonthKey: string;
  currentMembers: Member[];
  previousMembers: Member[];
  joined: Member[];
  left: Member[];
  retained: Member[];
  net: number;
}

export function makeMonthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function shiftMonthKey(year: number, month: number, deltaMonths: number): { year: number; month: number; monthKey: string } {
  const total = year * 12 + (month - 1) + deltaMonths;
  const nextYear = Math.floor(total / 12);
  const nextMonth = (total % 12 + 12) % 12 + 1;
  return { year: nextYear, month: nextMonth, monthKey: makeMonthKey(nextYear, nextMonth) };
}

/**
 * Returns a Map of memberId -> Set of YYYY-MM keys where that member has
 * at least 1 recorded attendance mark in `attendance`.
 */
export function buildAttendedMonthsByMember(
  attendance: Record<string, AttendanceWeekDoc>
): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const doc of Object.values(attendance)) {
    const monthKey = makeMonthKey(doc.year, doc.month);
    for (const [memberId, mask] of Object.entries(doc.records || {})) {
      if (countMeetings(mask) > 0) {
        let set = map.get(memberId);
        if (!set) {
          set = new Set<string>();
          map.set(memberId, set);
        }
        set.add(monthKey);
      }
    }
  }
  return map;
}

export function getMemberActiveMonths(
  member: Member,
  attendedMap: Map<string, Set<string>>
): Set<string> {
  const result = new Set<string>();
  if (member.activeMonths) {
    for (const mk of member.activeMonths) {
      if (mk) result.add(mk);
    }
  }
  const attended = attendedMap.get(member.id);
  if (attended) {
    for (const mk of attended) result.add(mk);
  }
  return result;
}

export function isMemberActiveInMonth(
  member: Member,
  monthKey: string,
  attendedMap: Map<string, Set<string>>
): boolean {
  const activeSet = getMemberActiveMonths(member, attendedMap);
  if (activeSet.size === 0) {
    // Fallback for newly created members without any snapshot/attendance yet
    return member.isActive;
  }
  return activeSet.has(monthKey);
}

/**
 * Compares the active member set between (year, month) and the previous month.
 * Pure client-side calculation (0 extra Firestore reads).
 */
export function computeMonthlyTurnover(params: {
  members: Member[];
  attendance: Record<string, AttendanceWeekDoc>;
  year: number;
  month: number;
  groupFilter?: string;
}): MonthlyTurnoverResult {
  const { members, attendance, year, month, groupFilter = 'ALL' } = params;
  const monthKey = makeMonthKey(year, month);
  const prev = shiftMonthKey(year, month, -1);
  const prevMonthKey = prev.monthKey;

  const attendedMap = buildAttendedMonthsByMember(attendance);
  const scopedMembers =
    groupFilter === 'ALL' ? members : members.filter((m) => m.group === groupFilter);

  const currentMembers: Member[] = [];
  const previousMembers: Member[] = [];
  const joined: Member[] = [];
  const left: Member[] = [];
  const retained: Member[] = [];

  for (const m of scopedMembers) {
    const activeSet = getMemberActiveMonths(m, attendedMap);
    // If a member has no history/snapshots at all, don't generate fake churn
    if (activeSet.size === 0) continue;

    const inCurr = activeSet.has(monthKey);
    const inPrev = activeSet.has(prevMonthKey);

    if (inCurr) currentMembers.push(m);
    if (inPrev) previousMembers.push(m);

    if (inCurr && inPrev) retained.push(m);
    else if (inCurr && !inPrev) joined.push(m);
    else if (!inCurr && inPrev) left.push(m);
  }

  const byName = (a: Member, b: Member) => a.fullName.localeCompare(b.fullName, 'vi');
  joined.sort(byName);
  left.sort(byName);
  retained.sort(byName);

  return {
    monthKey,
    prevMonthKey,
    currentMembers,
    previousMembers,
    joined,
    left,
    retained,
    net: joined.length - left.length,
  };
}
