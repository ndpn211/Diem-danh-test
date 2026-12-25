export const MIN_YEAR = 2026;

/**
 * Clamps any year value to at least MIN_YEAR (2026).
 * Invalid or non-finite values fall back to MIN_YEAR.
 */
export function clampYear(year: number): number {
  const n = Number(year);
  if (!Number.isInteger(n) || n < MIN_YEAR || n > 2100) return MIN_YEAR;
  return n;
}

/**
 * Returns a dynamic ascending list of selectable years starting at MIN_YEAR (2026)
 * up to max(currentYear, MIN_YEAR) + extraFutureYears.
 * Example in 2026 with extraFutureYears = 4 -> [2026, 2027, 2028, 2029, 2030].
 * In 2027 -> [2026, 2027, 2028, 2029, 2030, 2031].
 */
export function getAvailableYears(extraFutureYears = 4): number[] {
  const currentYear = new Date().getFullYear();
  const endYear = Math.max(currentYear, MIN_YEAR) + Math.max(0, extraFutureYears);
  const years: number[] = [];
  for (let y = MIN_YEAR; y <= endYear; y++) {
    years.push(y);
  }
  return years;
}

/**
 * Returns up to 3 comparison years centered on the selected year ([y - 1, y, y + 1]),
 * filtered so years below MIN_YEAR (2026) are excluded.
 * Example: 2026 -> [2026, 2027], 2027 -> [2026, 2027, 2028], 2028 -> [2027, 2028, 2029].
 */
export function getComparisonYears(selectedYear: number): number[] {
  const year = clampYear(selectedYear);
  return [year - 1, year, year + 1].filter((y) => y >= MIN_YEAR);
}

/**
 * Reads a year from URLSearchParams and clamps it to >= MIN_YEAR.
 * Also indicates whether the raw URL value was invalid/below MIN_YEAR so callers can replace the URL.
 */
export function readClampedUrlYear(params: URLSearchParams, key = 'my'): {
  year: number;
  wasClamped: boolean;
} {
  const rawStr = params.get(key);
  if (rawStr === null || rawStr === '') {
    return { year: Math.max(new Date().getFullYear(), MIN_YEAR), wasClamped: false };
  }
  const raw = Number(rawStr);
  if (Number.isInteger(raw) && raw >= MIN_YEAR && raw <= 2100) {
    return { year: raw, wasClamped: false };
  }
  return { year: MIN_YEAR, wasClamped: true };
}
