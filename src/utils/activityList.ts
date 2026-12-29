import { AttendanceWeekDoc, Member } from '../types';
import { getWeekInfoFromKey } from './dates';

export type ActivityListKind = 'main' | 'secondary';

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/**
 * Returns the cutoff timestamp (ms) representing 365 days before `referenceDate`.
 */
export function getOneYearCutoffMs(referenceDate: Date = new Date()): number {
  return referenceDate.getTime() - ONE_YEAR_MS;
}

/**
 * Collects all member IDs that have at least one attendance mark (mask > 0)
 * in any week whose endDate falls within the last 365 days of `referenceDate`.
 */
export function buildActiveMemberIdsInLastYear(
  attendance: Record<string, AttendanceWeekDoc>,
  referenceDate: Date = new Date()
): Set<string> {
  const cutoffMs = getOneYearCutoffMs(referenceDate);
  const activeIds = new Set<string>();

  for (const [weekKey, doc] of Object.entries(attendance || {})) {
    if (!doc?.records) continue;
    const info = getWeekInfoFromKey(weekKey);
    const weekEndMs = info.endDate.getTime();
    if (weekEndMs < cutoffMs) continue;

    for (const [memberId, mask] of Object.entries(doc.records)) {
      if (Number(mask) > 0) {
        activeIds.add(memberId);
      }
    }
  }

  return activeIds;
}

/**
 * Returns the member's creation timestamp in ms if available, otherwise null.
 */
function parseCreatedAtMs(createdAt?: string): number | null {
  if (!createdAt) return null;
  const t = Date.parse(createdAt);
  return Number.isFinite(t) ? t : null;
}

/**
 * Classifies a member into:
 * - 'main' (`DS CHÍNH`): attended at least once in the last 365 days, OR newly created within the last 365 days.
 * - 'secondary' (`DS PHỤ`): zero attendance in the last 365 days and not newly created within the last 365 days.
 *
 * Automatically promotes a member from `DS PHỤ` back to `DS CHÍNH` as soon as they receive any attendance mark.
 */
export function classifyMemberActivityList(
  member: Pick<Member, 'id' | 'createdAt'>,
  activeIdsInLastYear: Set<string>,
  referenceDate: Date = new Date()
): ActivityListKind {
  if (activeIdsInLastYear.has(member.id)) return 'main';
  const createdMs = parseCreatedAtMs(member.createdAt);
  if (createdMs !== null && createdMs >= getOneYearCutoffMs(referenceDate)) {
    return 'main';
  }
  return 'secondary';
}

/**
 * Convenience helper to partition a list of members into `DS CHÍNH` and `DS PHỤ`.
 */
export function splitMembersByActivityList(
  members: Member[],
  attendance: Record<string, AttendanceWeekDoc>,
  referenceDate: Date = new Date()
): { main: Member[]; secondary: Member[]; activeIdsInLastYear: Set<string> } {
  const activeIdsInLastYear = buildActiveMemberIdsInLastYear(attendance, referenceDate);
  const main: Member[] = [];
  const secondary: Member[] = [];
  for (const m of members) {
    if (classifyMemberActivityList(m, activeIdsInLastYear, referenceDate) === 'main') {
      main.push(m);
    } else {
      secondary.push(m);
    }
  }
  return { main, secondary, activeIdsInLastYear };
}
