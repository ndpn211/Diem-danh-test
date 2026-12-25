import { AttendanceWeekDoc, countMeetings, isStarAuxiliaryMember, Member, MembershipStatus } from '../types';
import { normalizeBaptismDateToIso } from './baptismMatch';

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

export interface RosterLedgerSummary {
  year: number;
  /** Official members at start of year (2027 inherits end of 2026; 2026 back-calculated). */
  openingCount: number;
  /** Genuinely new baptized members (or promoted from *) — adds +1 to official total. */
  newBaptisms: number;
  /** Existing official members who received BT in this year — BT +1 ONLY (no double-count). */
  existingBaptized: number;
  /** Total BT in this year (newBaptisms + existingBaptized). */
  totalBaptized: number;
  /** New transfers into the official list during this year. */
  transferredIn: number;
  /** Official members who left during this year. */
  leftCount: number;
  /** Exact ledger closing count: opening + newBaptisms + transferredIn - leftCount. */
  closingCount: number;
}

/**
 * Computes the yearly official-roster ledger using the standard formula:
 *   Closing = Opening + New Baptisms + Transfers In - Left
 * Excludes auxiliary "*" members (`isStarAuxiliaryMember`).
 * Members already in the official list before their baptism month increment ONLY `BT`
 * (counted in `existingBaptized`), never double-counting into `closingCount`.
 */
export function computeYearRosterLedger(params: {
  members: Member[];
  attendance: Record<string, AttendanceWeekDoc>;
  year: number;
}): RosterLedgerSummary {
  const { members, attendance, year } = params;
  const yearStart = `${year}-01`;
  const yearEnd = `${year}-12`;
  const attendedMap = buildAttendedMonthsByMember(attendance);

  const official = members.filter((m) => !isStarAuxiliaryMember(m));

  let openingCount = 0;
  let newBaptisms = 0;
  let existingBaptized = 0;
  let transferredIn = 0;
  let leftCount = 0;

  for (const m of official) {
    const btParts = normalizeBaptismDateToIso(m.baptismDate);
    const btMonthKey = btParts.monthKey || (btParts.year ? `${btParts.year}-01` : '');
    const btInYear = btParts.year === String(year);

    const statusKeys = Object.keys(m.monthlyStatuses ?? {})
      .filter((k) => /^\d{4}-\d{2}$/.test(k))
      .sort();

    let firstTransferKey = '';
    let firstLeftKey = '';
    for (const k of statusKeys) {
      const st = normalizeStatusValue(m.monthlyStatuses?.[k]);
      if (st === 'new_transfer' && !firstTransferKey) firstTransferKey = k;
      if (st === 'left' && !firstLeftKey) firstLeftKey = k;
    }

    const activeMonths = getMemberActiveMonths(m, attendedMap);
    const hasPriorPresenceBefore = (cutoffKey: string): boolean => {
      for (const mk of activeMonths) {
        if (mk < cutoffKey) return true;
      }
      for (const k of statusKeys) {
        if (k < cutoffKey) {
          const st = normalizeStatusValue(m.monthlyStatuses?.[k]);
          if (st === 'active' || st === 'new_transfer') return true;
        }
      }
      return false;
    };

    const isNewBtInYear = btInYear && !hasPriorPresenceBefore(btMonthKey || yearStart);
    const isExistingBtInYear = btInYear && !isNewBtInYear;
    const isNewBtAtOrAfterStart =
      Boolean(btMonthKey) && btMonthKey >= yearStart && !hasPriorPresenceBefore(btMonthKey);

    const isTransferInYear =
      Boolean(firstTransferKey) &&
      firstTransferKey >= yearStart &&
      firstTransferKey <= yearEnd &&
      !isNewBtInYear &&
      !hasPriorPresenceBefore(firstTransferKey);
    const isTransferAtOrAfterStart =
      Boolean(firstTransferKey) &&
      firstTransferKey >= yearStart &&
      !hasPriorPresenceBefore(firstTransferKey);

    const leftBeforeYear = Boolean(firstLeftKey) && firstLeftKey < yearStart;
    const leftInYear =
      Boolean(firstLeftKey) && firstLeftKey >= yearStart && firstLeftKey <= yearEnd;

    // Opening balance: exclude genuinely new joiners/baptisms at or after yearStart,
    // exclude those who left before yearStart, and include those who left during/after yearStart.
    const inOpening =
      !leftBeforeYear &&
      !isNewBtAtOrAfterStart &&
      !isTransferAtOrAfterStart &&
      (m.isActive !== false || leftInYear || Boolean(firstLeftKey && firstLeftKey > yearEnd));

    if (inOpening) openingCount += 1;
    if (isNewBtInYear) newBaptisms += 1;
    if (isExistingBtInYear) existingBaptized += 1;
    if (isTransferInYear) transferredIn += 1;
    if (leftInYear && (inOpening || isNewBtInYear || isTransferInYear)) leftCount += 1;
  }

  return {
    year,
    openingCount,
    newBaptisms,
    existingBaptized,
    totalBaptized: newBaptisms + existingBaptized,
    transferredIn,
    leftCount,
    closingCount: openingCount + newBaptisms + transferredIn - leftCount,
  };
}
