import { Member } from '../types';

function getGivenName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  return parts[parts.length - 1] ?? '';
}

/**
 * Sorts Vietnamese names A -> Z by given name (tên), then full name (họ và tên) as tie-breaker.
 */
export function compareMembersByNameAZ(a: Member, b: Member): number {
  const givenCmp = getGivenName(a.fullName).localeCompare(
    getGivenName(b.fullName),
    'vi',
    { sensitivity: 'base' }
  );
  if (givenCmp !== 0) return givenCmp;
  return a.fullName.localeCompare(b.fullName, 'vi', { sensitivity: 'base' });
}

/**
 * Natural group order (Tổ 1, Tổ 2, ..., Tổ 100, Người mới, Chưa phân tổ), then A -> Z by given name.
 */
export function getDefaultGroupFilter(groups: string[]): string {
  if (groups.includes('Tổ 1')) return 'Tổ 1';
  return groups[0] || 'ALL';
}
