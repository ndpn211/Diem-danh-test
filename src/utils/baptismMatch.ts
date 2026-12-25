import type { Member } from '../types';
import type { ParsedBaptismRow } from './excelImport';
import {
  normalizeNamePlain,
  parseBirthYearFromNote,
  parseGenderFromNote,
} from './duplicates';

export interface BaptismBadgeInfo {
  /** Compact card label, e.g. "BT 2026". */
  label: string;
  /** Month-detailed label for Baptism filter mode, e.g. "BT T11/2026". */
  monthLabel?: string;
  /** Full tooltip text, e.g. "Báp-têm: 29/11/2026". */
  title: string;
}

/**
 * Formats a baptism date string (YYYY-MM-DD, DD/MM/YYYY, MM/YYYY, or YYYY)
 * into a compact badge label ("BT YYYY"), monthLabel ("BT TMM/YYYY"),
 * and a detailed tooltip ("Báp-têm: DD/MM/YYYY").
 */
export function formatBaptismBadge(baptismDate: string | undefined): BaptismBadgeInfo | null {
  const raw = String(baptismDate ?? '').trim();
  if (!raw) return null;

  // YYYY-MM-DD
  const isoFull = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoFull) {
    const [, y, m, d] = isoFull;
    const dd = d.padStart(2, '0');
    const mm = m.padStart(2, '0');
    return {
      label: `BT ${y}`,
      monthLabel: `BT T${mm}/${y}`,
      title: `Báp-têm: ${dd}/${mm}/${y}`,
    };
  }

  // DD/MM/YYYY
  const vnFull = raw.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (vnFull) {
    const [, d, m, y] = vnFull;
    const dd = d.padStart(2, '0');
    const mm = m.padStart(2, '0');
    return {
      label: `BT ${y}`,
      monthLabel: `BT T${mm}/${y}`,
      title: `Báp-têm: ${dd}/${mm}/${y}`,
    };
  }

  // YYYY-MM
  const isoMonth = raw.match(/^(\d{4})-(\d{1,2})$/);
  if (isoMonth) {
    const [, y, m] = isoMonth;
    const mm = m.padStart(2, '0');
    return {
      label: `BT ${y}`,
      monthLabel: `BT T${mm}/${y}`,
      title: `Báp-têm: ${mm}/${y}`,
    };
  }

  // MM/YYYY
  const vnMonth = raw.match(/^(\d{1,2})[/\-.](\d{4})$/);
  if (vnMonth) {
    const [, m, y] = vnMonth;
    const mm = m.padStart(2, '0');
    return {
      label: `BT ${y}`,
      monthLabel: `BT T${mm}/${y}`,
      title: `Báp-têm: ${mm}/${y}`,
    };
  }

  // Year fallback (e.g. "2026")
  const yearMatch = raw.match(/\b((?:19|20)\d{2})\b/);
  if (yearMatch) {
    const y = yearMatch[1];
    return {
      label: `BT ${y}`,
      title: `Báp-têm: ${raw}`,
    };
  }

  return {
    label: `BT ${raw}`,
    title: `Báp-têm: ${raw}`,
  };
}

function dateSpecificityScore(raw: string): number {
  const s = String(raw ?? '').trim();
  if (!s) return 0;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s) || /^\d{1,2}[/\-.]\d{1,2}[/\-.]\d{4}$/.test(s)) return 3;
  if (/^\d{4}-\d{2}$/.test(s) || /^\d{1,2}[/\-.]\d{4}$/.test(s)) return 2;
  if (/\b(?:19|20)\d{2}\b/.test(s)) return 1;
  return 0;
}

/**
 * Normalizes a matching key for baptism records:
 * (fullName + birthYear + gender), falling back to (fullName + birthYear).
 */
export function buildBaptismMatchKey(
  fullName: string,
  birthYear?: string,
  gender?: string
): string {
  const name = normalizeNamePlain(fullName);
  const birth = String(birthYear ?? '').trim();
  const gen = String(gender ?? '').trim().toLowerCase();
  if (!name) return '';
  if (birth && gen) return `${name}|${birth}|${gen}`;
  if (birth) return `${name}|${birth}`;
  return name;
}

/**
 * Deduplicates staged baptism rows by normalized key, preferring the most specific date
 * (full date > month/year > year-only) when multiple rows collide.
 */
export function dedupeBaptismRows(rows: ParsedBaptismRow[]): ParsedBaptismRow[] {
  if (!rows || rows.length <= 1) return rows ?? [];
  const map = new Map<string, ParsedBaptismRow>();
  for (const row of rows) {
    const key = buildBaptismMatchKey(row.fullName, row.birthYear, row.gender);
    if (!key) continue;
    const prev = map.get(key);
    if (!prev || dateSpecificityScore(row.baptismDate) > dateSpecificityScore(prev.baptismDate)) {
      map.set(key, row);
    }
  }
  return Array.from(map.values());
}

/**
 * Matches a member against staged ParsedBaptismRow entries without mutating member data.
 * Priority 1: (fullName + birthYear + gender).
 * Priority 2 (fallback): (fullName + birthYear).
 */
export function matchBaptismRowForMember(
  member: Member,
  baptismRows: ParsedBaptismRow[]
): ParsedBaptismRow | null {
  if (!baptismRows || baptismRows.length === 0) return null;
  const targetName = normalizeNamePlain(member.fullName);
  if (!targetName) return null;

  const targetBirth = parseBirthYearFromNote(member.note);
  const targetGender = parseGenderFromNote(member.note);

  let birthOnlyMatch: ParsedBaptismRow | null = null;

  for (const row of baptismRows) {
    if (!row.baptismDate) continue;
    if (normalizeNamePlain(row.fullName) !== targetName) continue;

    const rowBirth = String(row.birthYear ?? '').trim();
    const rowGender = String(row.gender ?? '').trim().toLowerCase();
    const sameBirth = Boolean(targetBirth && rowBirth && targetBirth === rowBirth);
    const sameGender = Boolean(
      targetGender && rowGender && targetGender.toLowerCase() === rowGender
    );

    if (sameBirth && sameGender) {
      return row;
    }
    if (sameBirth && !birthOnlyMatch) {
      birthOnlyMatch = row;
    }
  }

  return birthOnlyMatch;
}

/** Extracts a 4-digit year (19xx/20xx) from a baptism date string, or ''. */
export function extractBaptismYear(baptismDate: string | undefined): string {
  const raw = String(baptismDate ?? '').trim();
  if (!raw) return '';
  const m = raw.match(/\b((?:19|20)\d{2})\b/);
  return m ? m[1] : '';
}

export interface ResolvedMemberBaptism {
  isBaptized: boolean;
  /** 4-digit year if known, e.g. '2026', or ''. */
  year: string;
  /** 'YYYY-MM' if month is known, e.g. '2026-11', or ''. */
  monthKey: string;
  badge: BaptismBadgeInfo | null;
  matchedPreview: ParsedBaptismRow | null;
}

/**
 * Combines saved member baptism info (baptismDate and optional legacy flags)
 * with staged ParsedBaptismRow matches for display/filtering without mutating the member.
 */
export function resolveMemberBaptism(
  member: Member,
  baptismRows: ParsedBaptismRow[]
): ResolvedMemberBaptism {
  const extra = member as Member & { isBaptized?: boolean; baptismYear?: string | number };
  const savedDate = String(member.baptismDate ?? '').trim();
  const savedYearRaw = extra.baptismYear !== undefined ? String(extra.baptismYear).trim() : '';

  const matchedPreview = !savedDate ? matchBaptismRowForMember(member, baptismRows) : null;
  const effectiveDate = savedDate || matchedPreview?.baptismDate || savedYearRaw;
  const parts = normalizeBaptismDateToIso(effectiveDate);
  const isBaptized = Boolean(effectiveDate) || extra.isBaptized === true;
  const year = parts.year || extractBaptismYear(savedYearRaw);
  const badge = formatBaptismBadge(effectiveDate);

  return {
    isBaptized,
    year,
    monthKey: parts.monthKey,
    badge,
    matchedPreview,
  };
}

export interface ParsedBaptismDateParts {
  /** Firestore-safe YYYY-MM-DD string (or '' if invalid). */
  isoDate: string;
  /** 4-digit year string (e.g. '2026'). */
  year: string;
  /** 2-digit month string (e.g. '11') or '' if year-only. */
  month: string;
  /** 'YYYY-MM' if month is known, else ''. */
  monthKey: string;
}

/**
 * Normalizes DD/MM/YYYY, MM/YYYY, YYYY-MM-DD, YYYY-MM, or YYYY into
 * Firestore-safe YYYY-MM-DD (defaulting missing day/month to 01) plus monthKey.
 */
export function normalizeBaptismDateToIso(raw: string | undefined): ParsedBaptismDateParts {
  const s = String(raw ?? '').trim();
  if (!s) return { isoDate: '', year: '', month: '', monthKey: '' };

  // YYYY-MM-DD
  const isoFull = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoFull) {
    const [, y, m, d] = isoFull;
    const mm = m.padStart(2, '0');
    const dd = d.padStart(2, '0');
    return { isoDate: `${y}-${mm}-${dd}`, year: y, month: mm, monthKey: `${y}-${mm}` };
  }

  // DD/MM/YYYY
  const vnFull = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (vnFull) {
    const [, d, m, y] = vnFull;
    const mm = m.padStart(2, '0');
    const dd = d.padStart(2, '0');
    return { isoDate: `${y}-${mm}-${dd}`, year: y, month: mm, monthKey: `${y}-${mm}` };
  }

  // YYYY-MM
  const isoMonth = s.match(/^(\d{4})-(\d{1,2})$/);
  if (isoMonth) {
    const [, y, m] = isoMonth;
    const mm = m.padStart(2, '0');
    return { isoDate: `${y}-${mm}-01`, year: y, month: mm, monthKey: `${y}-${mm}` };
  }

  // MM/YYYY
  const vnMonth = s.match(/^(\d{1,2})[/\-.](\d{4})$/);
  if (vnMonth) {
    const [, m, y] = vnMonth;
    const mm = m.padStart(2, '0');
    return { isoDate: `${y}-${mm}-01`, year: y, month: mm, monthKey: `${y}-${mm}` };
  }

  // Year only (e.g. '2026')
  const yOnly = s.match(/\b((?:19|20)\d{2})\b/);
  if (yOnly) {
    const y = yOnly[1];
    return { isoDate: `${y}-01-01`, year: y, month: '', monthKey: '' };
  }

  return { isoDate: '', year: '', month: '', monthKey: '' };
}
