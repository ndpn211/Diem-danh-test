export interface WeekInfo {
  weekKey: string;
  year: number;
  weekNumber: number;
  month: number; // representative month (Thursday rule, 1..12)
  startDate: Date; // Monday
  endDate: Date;   // Sunday
  label: string;   // e.g. 'Tuần 51 (14/12 – 20/12)'
  shortLabel: string; // e.g. 'T51'
}

function getMonday(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

export function getISOWeekParts(date: Date): { year: number; week: number; month: number; start: Date; end: Date } {
  const start = getMonday(date);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);

  // Thursday determines the ISO week year and representative month
  const thursday = new Date(start);
  thursday.setDate(start.getDate() + 3);
  const year = thursday.getFullYear();
  const month = thursday.getMonth() + 1;

  const jan4 = new Date(year, 0, 4);
  const week1Start = getMonday(jan4);
  const diffDays = Math.round((start.getTime() - week1Start.getTime()) / 86400000);
  const week = Math.floor(diffDays / 7) + 1;

  return { year, week, month, start, end };
}

export function formatShortDate(d: Date): string {
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `${day}/${month}`;
}

export function formatFullDateVN(isoDate: string): string {
  if (!isoDate) return '—';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function buildWeekKey(year: number, week: number): string {
  return `${year}-W${String(week).padStart(2, '0')}`;
}

export function getWeekInfoFromDate(date: Date): WeekInfo {
  const { year, week, month, start, end } = getISOWeekParts(date);
  return {
    weekKey: buildWeekKey(year, week),
    year,
    weekNumber: week,
    month,
    startDate: start,
    endDate: end,
    label: `Tuần ${week} (${formatShortDate(start)} – ${formatShortDate(end)})`,
    shortLabel: `T${week}`,
  };
}

export function getWeekInfoFromKey(weekKey: string): WeekInfo {
  const match = weekKey.match(/^(\d{4})-W(\d{2})$/);
  if (!match) {
    return getWeekInfoFromDate(new Date());
  }
  const year = Number(match[1]);
  const week = Number(match[2]);
  const jan4 = new Date(year, 0, 4);
  const week1Start = getMonday(jan4);
  const target = new Date(week1Start);
  target.setDate(week1Start.getDate() + (week - 1) * 7);
  return getWeekInfoFromDate(target);
}

export function shiftWeekKey(weekKey: string, deltaWeeks: number): string {
  const info = getWeekInfoFromKey(weekKey);
  const next = new Date(info.startDate);
  next.setDate(next.getDate() + deltaWeeks * 7);
  return getWeekInfoFromDate(next).weekKey;
}

export function getWeeksInYear(year: number): WeekInfo[] {
  const weeks: WeekInfo[] = [];
  const jan4 = new Date(year, 0, 4);
  let cursor = getMonday(jan4);
  while (true) {
    const info = getWeekInfoFromDate(cursor);
    if (info.year > year) break;
    if (info.year === year) {
      weeks.push(info);
    }
    const next = new Date(cursor);
    next.setDate(cursor.getDate() + 7);
    cursor = next;
  }
  return weeks;
}

export function getWeeksInMonth(year: number, month: number): WeekInfo[] {
  return getWeeksInYear(year).filter((w) => w.month === month);
}

export function getQuarterMonths(quarter: 1 | 2 | 3 | 4): number[] {
  const start = (quarter - 1) * 3 + 1;
  return [start, start + 1, start + 2];
}

export function getQuarterOfMonth(month: number): 1 | 2 | 3 | 4 {
  return (Math.floor((month - 1) / 3) + 1) as 1 | 2 | 3 | 4;
}

export function getTodayWeekKey(): string {
  return getWeekInfoFromDate(new Date()).weekKey;
}

export function formatMonthYearLabel(year: number, month: number): string {
  return `Tháng ${month}/${year}`;
}

export function getQuarterLabel(q: 1 | 2 | 3 | 4): string {
  const roman = ['', 'I', 'II', 'III', 'IV'];
  return `Quý ${roman[q]}`;
}
