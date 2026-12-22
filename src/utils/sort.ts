import { Member } from '../types';

function getGivenName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  return parts[parts.length - 1] ?? '';
}

function getFamilyAndMiddleName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length <= 1) return '';
  return parts.slice(0, -1).join(' ');
}

function parseGroupSortRank(group: string): { bucket: number; num: number; label: string } {
  const label = (group || '').trim();
  const numMatch = label.match(/^tổ\s*(\d+)$/i);
  if (numMatch) {
    return { bucket: 0, num: Number(numMatch[1]), label };
  }
  if (!label || label.toLowerCase() === 'chưa phân tổ') {
    return { bucket: 3, num: 0, label };
  }
  if (label.toLowerCase() === 'người mới') {
    return { bucket: 2, num: 0, label };
  }
  return { bucket: 1, num: 0, label };
}

/**
 * Natural numeric sort for group names:
 * Tổ 1, Tổ 2, ..., Tổ 9, Tổ 44, Tổ 99, Tổ 100 -> other groups -> Người mới -> Chưa phân tổ.
 */
export function compareGroupsNatural(a: string, b: string): number {
  const ra = parseGroupSortRank(a);
  const rb = parseGroupSortRank(b);
  if (ra.bucket !== rb.bucket) return ra.bucket - rb.bucket;
  if (ra.bucket === 0 && ra.num !== rb.num) return ra.num - rb.num;
  return ra.label.localeCompare(rb.label, 'vi', { sensitivity: 'base', numeric: true });
}

/**
 * Sorts Vietnamese names A -> Z by given name (Tên), then family & middle name (Họ và chữ đệm).
 */
export function compareMembersByNameAZ(a: Member, b: Member): number {
  const givenCmp = getGivenName(a.fullName).localeCompare(
    getGivenName(b.fullName),
    'vi',
    { sensitivity: 'base' }
  );
  if (givenCmp !== 0) return givenCmp;
  const familyCmp = getFamilyAndMiddleName(a.fullName).localeCompare(
    getFamilyAndMiddleName(b.fullName),
    'vi',
    { sensitivity: 'base' }
  );
  if (familyCmp !== 0) return familyCmp;
  return a.fullName.localeCompare(b.fullName, 'vi', { sensitivity: 'base' });
}

/**
 * Priority 1: Natural numeric group order (Tổ 1 -> Tổ 2 -> ... -> Tổ 100 -> Người mới -> Chưa phân tổ).
 * Priority 2: Vietnamese A -> Z by given name (Tên), then family & middle name (Họ và chữ đệm).
 */
export function compareMembersByGroupThenNameAZ(a: Member, b: Member): number {
  const groupCmp = compareGroupsNatural(a.group, b.group);
  if (groupCmp !== 0) return groupCmp;
  return compareMembersByNameAZ(a, b);
}

/**
 * Default group filter for Admin / Viewer views.
 */
export function getDefaultGroupFilter(_groups: string[]): string {
  return 'ALL';
}

const EXCLUDED_FOLLOWUP_GROUP_NUMBERS = new Set([99, 100]);

/**
 * Checks whether a group label/value represents Tổ 99 or Tổ 100.
 * Handles numbers (99/100), numeric strings ("99"/"100"), and prefixed labels
 * like "Tổ 99", "Tổ 100", "to 99", "Tổ99", etc. without matching e.g. 199 or 1000.
 */
export function isExcludedFollowUpGroup(group: unknown): boolean {
  if (typeof group === 'number') {
    return EXCLUDED_FOLLOWUP_GROUP_NUMBERS.has(group);
  }
  if (typeof group !== 'string') return false;
  const normalized = group.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!normalized) return false;

  if (/^\d+$/.test(normalized)) {
    return EXCLUDED_FOLLOWUP_GROUP_NUMBERS.has(Number(normalized));
  }
  const match = normalized.match(/^(?:tổ|to|nhóm|nhom|group)\s*(\d+)$/i);
  if (match) {
    return EXCLUDED_FOLLOWUP_GROUP_NUMBERS.has(Number(match[1]));
  }
  return false;
}
