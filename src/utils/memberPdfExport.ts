import {
  AttendanceWeekDoc,
  isAttending,
  MeetingKey,
  MEETINGS,
  Member,
  MembershipStatus,
} from '../types';
import { formatDateVN, formatFullDateVN, getWeeksInMonth } from './dates';
import { getEmbeddedFontCSS, PdfShareResult } from './export';
import { getMemberStatusForMonth } from './memberTurnover';
import {
  compareGroupsNatural,
  compareMembersByGroupThenNameAZ,
  compareMembersByNameAZ,
} from './sort';

export type MemberPdfGroupBy = 'none' | 'group' | 'category';
export type MemberPdfStatDisplayMode = 'count' | 'percent';
export type MemberPdfColumnKey =
  | 'group'
  | 'category'
  | 'baptism'
  | 'status'
  | 'phone'
  | 'note';

export interface MonthlyStatsPdfConfig {
  enabled: boolean;
  year: number;
  month: number; // 1..12
  meetingKeys: MeetingKey[];
  displayMode: MemberPdfStatDisplayMode;
  attendance: Record<string, AttendanceWeekDoc>;
}

export interface ExportMembersPdfOptions {
  members: Member[];
  selectedCategories: string[];
  allCategories: string[];
  groupFilterLabel: string;
  searchQuery?: string;
  groupBy: MemberPdfGroupBy;
  selectedColumns?: MemberPdfColumnKey[];
  referenceMonthKey?: string;
  mode: 'download' | 'share';
  monthlyStats?: MonthlyStatsPdfConfig;
  workspaceLabel?: string;
  workspaceSlug?: string;
}

const PDF_STATUS_LABELS: Record<MembershipStatus, string> = {
  active: 'Đang SH',
  new_transfer: 'Mới vào',
  paused: 'Tạm ngưng',
  left: 'Rời đi',
};

type RowItem =
  | { type: 'group'; label: string; count: number }
  | { type: 'member'; stt: number; member: Member }
  | { type: 'summary'; label: string; values: string[]; tone: 'primary' | 'secondary' };

interface ColumnDef {
  label: string;
  width: string;
  align: 'left' | 'center';
  kind: 'stt' | 'name' | 'group' | 'category' | 'baptism' | 'status' | 'phone' | 'note' | 'metric';
  meetingKey?: MeetingKey;
}

const FONT_FAMILY = '"Be Vietnam Pro", "Segoe UI", Roboto, Arial, sans-serif';

const PDF_MEETING_HEADERS: Record<MeetingKey, string> = {
  prayer: 'Cầu nguyện',
  gospel: 'Phúc Âm',
  homeMeeting: 'Tư gia',
  smallGroup: 'Tổ nhỏ',
  lordsTable: 'Bàn-Chúa',
  prophesying: 'Tiên tri',
  lifeStudy: 'NCSS',
};

const PORTRAIT_PAGE_WIDTH = 794;
const PORTRAIT_PAGE_HEIGHT = 1120;
const PORTRAIT_PAD_X = 28;
const PORTRAIT_PAD_Y = 26;

const LANDSCAPE_PAGE_WIDTH = 1122;
const LANDSCAPE_PAGE_HEIGHT = 768;
const LANDSCAPE_PAD_X = 24;
const LANDSCAPE_PAD_Y = 20;

const PORTRAIT_COLUMNS: ColumnDef[] = [
  { label: 'STT', width: '40px', align: 'center', kind: 'stt' },
  { label: 'Họ và tên', width: '166px', align: 'left', kind: 'name' },
  { label: 'Tổ', width: '74px', align: 'center', kind: 'group' },
  { label: 'Phân loại / Độ tuổi', width: '108px', align: 'center', kind: 'category' },
  { label: 'Báp-têm', width: '82px', align: 'center', kind: 'baptism' },
  { label: 'SĐT', width: '98px', align: 'center', kind: 'phone' },
  { label: 'Ghi chú', width: '170px', align: 'left', kind: 'note' },
];

const OPTIONAL_COL_META: Record<
  MemberPdfColumnKey,
  { label: string; weight: number; align: 'left' | 'center' }
> = {
  group: { label: 'Tổ', weight: 74, align: 'center' },
  category: { label: 'Phân loại', weight: 98, align: 'center' },
  baptism: { label: 'Báp-têm', weight: 82, align: 'center' },
  status: { label: 'Trạng thái', weight: 78, align: 'center' },
  phone: { label: 'SĐT', weight: 96, align: 'center' },
  note: { label: 'Ghi chú', weight: 150, align: 'left' },
};

const OPTIONAL_COL_ORDER: MemberPdfColumnKey[] = [
  'group',
  'category',
  'baptism',
  'status',
  'phone',
  'note',
];

function buildPortraitColumns(selectedColumns?: MemberPdfColumnKey[]): ColumnDef[] {
  if (!selectedColumns) return PORTRAIT_COLUMNS;
  const active = OPTIONAL_COL_ORDER.filter((k) => selectedColumns.includes(k));
  const innerWidth = PORTRAIT_PAGE_WIDTH - PORTRAIT_PAD_X * 2; // 738px
  const sttW = 38;
  const remaining = innerWidth - sttW;
  const nameWeight = active.length === 0 ? 1 : 175;
  const totalWeight =
    nameWeight + active.reduce((sum, k) => sum + OPTIONAL_COL_META[k].weight, 0);
  const nameW = Math.round((nameWeight / totalWeight) * remaining);
  let used = sttW + nameW;

  const cols: ColumnDef[] = [
    { label: 'STT', width: `${sttW}px`, align: 'center', kind: 'stt' },
    { label: 'Họ và tên', width: `${nameW}px`, align: 'left', kind: 'name' },
  ];
  active.forEach((key, idx) => {
    const meta = OPTIONAL_COL_META[key];
    const w =
      idx === active.length - 1
        ? Math.max(48, innerWidth - used)
        : Math.round((meta.weight / totalWeight) * remaining);
    used += w;
    cols.push({ label: meta.label, width: `${w}px`, align: meta.align, kind: key });
  });
  return cols;
}

function buildLandscapeColumns(
  selectedMeetingKeys: MeetingKey[],
  selectedColumns?: MemberPdfColumnKey[]
): ColumnDef[] {
  const orderedMeetings = MEETINGS.filter((mt) => selectedMeetingKeys.includes(mt.key));
  const innerWidth = LANDSCAPE_PAGE_WIDTH - LANDSCAPE_PAD_X * 2; // 1074px
  const activeCols = selectedColumns
    ? OPTIONAL_COL_ORDER.filter((k) => selectedColumns.includes(k))
    : (['group', 'category'] as MemberPdfColumnKey[]);

  const sttW = 40;
  const remaining = innerWidth - sttW;
  const nameWeight = orderedMeetings.length <= 4 ? 230 : 190;
  const metricWeight = orderedMeetings.length <= 4 ? 95 : 74;
  const totalWeight =
    nameWeight +
    activeCols.reduce((s, k) => s + OPTIONAL_COL_META[k].weight, 0) +
    orderedMeetings.length * metricWeight;

  const nameW = Math.round((nameWeight / totalWeight) * remaining);
  let used = sttW + nameW;

  const cols: ColumnDef[] = [
    { label: 'STT', width: `${sttW}px`, align: 'center', kind: 'stt' },
    { label: 'Họ và tên', width: `${nameW}px`, align: 'left', kind: 'name' },
  ];

  activeCols.forEach((key, idx) => {
    const meta = OPTIONAL_COL_META[key];
    const isVeryLast = orderedMeetings.length === 0 && idx === activeCols.length - 1;
    const w = isVeryLast
      ? Math.max(48, innerWidth - used)
      : Math.round((meta.weight / totalWeight) * remaining);
    used += w;
    cols.push({ label: meta.label, width: `${w}px`, align: meta.align, kind: key });
  });

  orderedMeetings.forEach((mt, idx) => {
    const w =
      idx === orderedMeetings.length - 1
        ? Math.max(46, innerWidth - used)
        : Math.round((metricWeight / totalWeight) * remaining);
    used += w;
    cols.push({
      label: PDF_MEETING_HEADERS[mt.key],
      width: `${w}px`,
      align: 'center',
      kind: 'metric',
      meetingKey: mt.key,
    });
  });

  return cols;
}

function formatNumberClean(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * Returns ISO weeks belonging to (year, month) that are not in the future
 * and actually have recorded attendance entries in Firestore.
 */
export function getActiveAttendanceWeeksForMonth(
  attendance: Record<string, AttendanceWeekDoc>,
  year: number,
  month: number
) {
  const today = new Date();
  const endOfToday = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
    23,
    59,
    59,
    999
  );
  return getWeeksInMonth(year, month).filter((w) => {
    if (w.startDate.getTime() > endOfToday.getTime()) return false;
    const doc = attendance[w.weekKey];
    return Boolean(doc && Object.keys(doc.records).length > 0);
  });
}

function applyStyle(el: HTMLElement, styles: Partial<CSSStyleDeclaration>): void {
  Object.assign(el.style, styles);
}

function abbreviatePhongNhom(text: string): string {
  return text.replace(/phòng\s+nhóm/gi, 'PN');
}

function buildMemberStatsMap(
  members: Member[],
  attendance: Record<string, AttendanceWeekDoc>,
  activeWeeks: ReturnType<typeof getWeeksInMonth>,
  meetingKeys: MeetingKey[]
) {
  const meetingMap = new Map(MEETINGS.map((m) => [m.key, m]));
  const perMember = new Map<string, Record<MeetingKey, number>>();
  const totals: Record<MeetingKey, number> = {
    prayer: 0,
    gospel: 0,
    homeMeeting: 0,
    smallGroup: 0,
    lordsTable: 0,
    prophesying: 0,
    lifeStudy: 0,
  };

  for (const member of members) {
    const counts: Record<MeetingKey, number> = {
      prayer: 0,
      gospel: 0,
      homeMeeting: 0,
      smallGroup: 0,
      lordsTable: 0,
      prophesying: 0,
      lifeStudy: 0,
    };

    for (const week of activeWeeks) {
      const mask = attendance[week.weekKey]?.records[member.id] ?? 0;
      if (mask === 0) continue;
      for (const mk of meetingKeys) {
        const def = meetingMap.get(mk);
        if (def && isAttending(mask, def.bit)) {
          counts[mk] += 1;
        }
      }
    }

    perMember.set(member.id, counts);
    for (const mk of meetingKeys) {
      totals[mk] += counts[mk];
    }
  }

  return { perMember, totals };
}

function buildRows(
  members: Member[],
  groupBy: MemberPdfGroupBy,
  allCategories: string[]
): RowItem[] {
  if (groupBy === 'none') {
    const sorted = [...members].sort(compareMembersByGroupThenNameAZ);
    return sorted.map((member, idx) => ({
      type: 'member',
      stt: idx + 1,
      member,
    }));
  }

  if (groupBy === 'group') {
    const buckets = new Map<string, Member[]>();
    for (const m of members) {
      const key = (m.group || '').trim() || 'Chưa phân tổ';
      const arr = buckets.get(key);
      if (arr) arr.push(m);
      else buckets.set(key, [m]);
    }
    const sortedKeys = Array.from(buckets.keys()).sort(compareGroupsNatural);
    const items: RowItem[] = [];
    let stt = 1;
    for (const key of sortedKeys) {
      const list = (buckets.get(key) || []).sort(compareMembersByNameAZ);
      items.push({ type: 'group', label: key, count: list.length });
      for (const member of list) {
        items.push({ type: 'member', stt: stt++, member });
      }
    }
    return items;
  }

  const catOrder = new Map<string, number>();
  allCategories.forEach((cat, idx) => catOrder.set(cat, idx));

  const buckets = new Map<string, Member[]>();
  for (const m of members) {
    const key = (m.category || '').trim() || 'Khác';
    const arr = buckets.get(key);
    if (arr) arr.push(m);
    else buckets.set(key, [m]);
  }
  const sortedKeys = Array.from(buckets.keys()).sort((a, b) => {
    const oa = catOrder.has(a) ? (catOrder.get(a) as number) : Number.MAX_SAFE_INTEGER;
    const ob = catOrder.has(b) ? (catOrder.get(b) as number) : Number.MAX_SAFE_INTEGER;
    if (oa !== ob) return oa - ob;
    return a.localeCompare(b, 'vi', { sensitivity: 'base' });
  });

  const items: RowItem[] = [];
  let stt = 1;
  for (const key of sortedKeys) {
    const list = (buckets.get(key) || []).sort(compareMembersByGroupThenNameAZ);
    items.push({ type: 'group', label: key, count: list.length });
    for (const member of list) {
      items.push({ type: 'member', stt: stt++, member });
    }
  }
  return items;
}

function createHeaderElement(params: {
  isFirstPage: boolean;
  isLandscape: boolean;
  titleText: string;
  statsPeriodText?: string;
  displayModeText?: string;
  categoriesLabel: string;
  groupFilterLabel: string;
  groupingLabel: string;
  searchQuery: string;
  exportDateStr: string;
  totalCount: number;
}): HTMLElement {
  const {
    isFirstPage,
    isLandscape,
    titleText,
    statsPeriodText,
    displayModeText,
    categoriesLabel,
    groupFilterLabel,
    groupingLabel,
    searchQuery,
    exportDateStr,
    totalCount,
  } = params;

  const wrap = document.createElement('div');
  applyStyle(wrap, {
    marginBottom: isFirstPage ? (isLandscape ? '10px' : '12px') : '8px',
    paddingBottom: isFirstPage ? '8px' : '6px',
    borderBottom: isFirstPage ? '2px solid #1E3A5F' : '1.5px solid #1E3A5F',
  });

  if (isFirstPage) {
    const titleRow = document.createElement('div');
    applyStyle(titleRow, {
      display: 'flex',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: '12px',
    });

    const titleBox = document.createElement('div');
    applyStyle(titleBox, { minWidth: '0', flex: '1' });
    const title = document.createElement('h1');
    title.textContent = titleText;
    applyStyle(title, {
      margin: '0',
      fontSize: isLandscape ? '15.5px' : '15.5px',
      lineHeight: '1.3',
      fontWeight: '700',
      color: '#1E3A5F',
      letterSpacing: '0.01em',
      whiteSpace: 'nowrap',
    });
    titleBox.appendChild(title);

    const sub = document.createElement('div');
    const subParts: string[] = [];
    if (statsPeriodText) subParts.push(statsPeriodText);
    subParts.push(`Tổ: ${groupFilterLabel}`);
    subParts.push(`Sắp xếp: ${groupingLabel}`);
    sub.textContent = subParts.join('  •  ');
    applyStyle(sub, {
      marginTop: '3px',
      fontSize: '10.25px',
      color: '#475569',
      fontWeight: '500',
    });
    titleBox.appendChild(sub);

    const badge = document.createElement('div');
    badge.textContent = `${totalCount} thành viên`;
    applyStyle(badge, {
      whiteSpace: 'nowrap',
      flexShrink: '0',
      padding: '4px 10px',
      borderRadius: '6px',
      backgroundColor: '#E8F0FE',
      border: '1px solid #C7D7F5',
      color: '#1E3A5F',
      fontSize: '11px',
      fontWeight: '700',
    });

    titleRow.appendChild(titleBox);
    titleRow.appendChild(badge);
    wrap.appendChild(titleRow);

    const metaRow = document.createElement('div');
    applyStyle(metaRow, {
      marginTop: '7px',
      display: 'flex',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: '12px',
      fontSize: '9.75px',
      color: '#334155',
      lineHeight: '1.4',
      backgroundColor: '#F8FAFC',
      border: '1px solid #E2E8F0',
      borderRadius: '6px',
      padding: '5.5px 10px',
    });

    const leftMeta = document.createElement('div');
    applyStyle(leftMeta, { flex: '1', minWidth: '0' });

    const catStrong = document.createElement('span');
    catStrong.textContent = 'Phân loại đã chọn: ';
    applyStyle(catStrong, { fontWeight: '700', color: '#0F172A' });
    leftMeta.appendChild(catStrong);
    leftMeta.appendChild(document.createTextNode(categoriesLabel));

    if (displayModeText) {
      const modeLine = document.createElement('div');
      applyStyle(modeLine, { marginTop: '2px', color: '#475569' });
      const modeLabel = document.createElement('span');
      modeLabel.textContent = 'Đơn vị số liệu: ';
      applyStyle(modeLabel, { fontWeight: '600', color: '#0F172A' });
      modeLine.appendChild(modeLabel);
      modeLine.appendChild(document.createTextNode(displayModeText));
      leftMeta.appendChild(modeLine);
    }

    if (searchQuery.trim()) {
      const searchSpan = document.createElement('div');
      applyStyle(searchSpan, { marginTop: '2px', color: '#475569' });
      const searchLabel = document.createElement('span');
      searchLabel.textContent = 'Từ khóa tìm kiếm: ';
      applyStyle(searchLabel, { fontWeight: '600', color: '#0F172A' });
      searchSpan.appendChild(searchLabel);
      searchSpan.appendChild(document.createTextNode(`"${searchQuery.trim()}"`));
      leftMeta.appendChild(searchSpan);
    }

    const rightMeta = document.createElement('div');
    rightMeta.textContent = `Ngày xuất: ${exportDateStr}`;
    applyStyle(rightMeta, {
      whiteSpace: 'nowrap',
      flexShrink: '0',
      fontWeight: '600',
      color: '#0F172A',
    });

    metaRow.appendChild(leftMeta);
    metaRow.appendChild(rightMeta);
    wrap.appendChild(metaRow);
  } else {
    const row = document.createElement('div');
    applyStyle(row, {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '12px',
    });

    const title = document.createElement('div');
    title.textContent = titleText;
    applyStyle(title, {
      fontSize: '11.25px',
      fontWeight: '700',
      color: '#1E3A5F',
      whiteSpace: 'nowrap',
    });

    const metaParts: string[] = [];
    if (statsPeriodText) metaParts.push(statsPeriodText);
    metaParts.push(`Tổ: ${groupFilterLabel}`);
    metaParts.push(`Tổng: ${totalCount} thành viên`);
    metaParts.push(exportDateStr);

    const meta = document.createElement('div');
    meta.textContent = metaParts.join('  •  ');
    applyStyle(meta, {
      fontSize: '9.5px',
      color: '#475569',
      whiteSpace: 'nowrap',
      flexShrink: '0',
    });

    row.appendChild(title);
    row.appendChild(meta);
    wrap.appendChild(row);
  }

  return wrap;
}

function createTableShell(columns: ColumnDef[]): {
  table: HTMLTableElement;
  tbody: HTMLTableSectionElement;
} {
  const table = document.createElement('table');
  applyStyle(table, {
    width: '100%',
    borderCollapse: 'collapse',
    tableLayout: 'fixed',
    fontSize: '9.75px',
    lineHeight: '1.35',
    color: '#0F172A',
  });

  const colgroup = document.createElement('colgroup');
  for (const col of columns) {
    const colEl = document.createElement('col');
    colEl.style.width = col.width;
    colgroup.appendChild(colEl);
  }
  table.appendChild(colgroup);

  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const col of columns) {
    const th = document.createElement('th');
    th.textContent = col.label;
    applyStyle(th, {
      backgroundColor: '#1E3A5F',
      color: '#FFFFFF',
      fontWeight: '600',
      fontSize: col.kind === 'metric' ? '9.25px' : '9.25px',
      padding: '6px 5px',
      textAlign: col.align,
      border: '1px solid #1E3A5F',
      verticalAlign: 'middle',
      wordBreak: 'break-word',
      lineHeight: '1.25',
    });
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  table.appendChild(tbody);

  return { table, tbody };
}

function createRowElement(params: {
  item: RowItem;
  columns: ColumnDef[];
  stripeIdx: number;
  activeWeekCount: number;
  displayMode: MemberPdfStatDisplayMode;
  memberStatsMap?: Map<string, Record<MeetingKey, number>>;
  referenceMonthKey?: string;
}): HTMLTableRowElement {
  const {
    item,
    columns,
    stripeIdx,
    activeWeekCount,
    displayMode,
    memberStatsMap,
    referenceMonthKey,
  } = params;
  const tr = document.createElement('tr');
  applyStyle(tr, { breakInside: 'avoid' });

  if (item.type === 'group') {
    const td = document.createElement('td');
    td.colSpan = columns.length;
    applyStyle(td, {
      backgroundColor: '#E8F0FE',
      color: '#1E3A5F',
      fontWeight: '700',
      fontSize: '9.75px',
      padding: '4.5px 8px',
      border: '1px solid #CBD5E1',
      textAlign: 'left',
    });
    td.textContent = `${abbreviatePhongNhom(item.label)} (${item.count} thành viên)`;
    tr.appendChild(td);
    return tr;
  }

  if (item.type === 'summary') {
    const isPrimary = item.tone === 'primary';
    const bg = isPrimary ? '#E8F0FE' : '#F1F5F9';
    const color = isPrimary ? '#1E3A5F' : '#0F172A';

    const labelTd = document.createElement('td');
    labelTd.colSpan = Math.max(1, columns.length - item.values.length);
    labelTd.textContent = item.label;
    applyStyle(labelTd, {
      backgroundColor: bg,
      color,
      fontWeight: '700',
      fontSize: '9.5px',
      padding: '5.5px 8px',
      border: '1px solid #94A3B8',
      textAlign: 'right',
    });
    tr.appendChild(labelTd);

    item.values.forEach((val) => {
      const td = document.createElement('td');
      td.textContent = val;
      applyStyle(td, {
        backgroundColor: bg,
        color,
        fontWeight: '700',
        fontSize: '9.75px',
        padding: '5.5px 5px',
        border: '1px solid #94A3B8',
        textAlign: 'center',
        fontVariantNumeric: 'tabular-nums',
        whiteSpace: 'nowrap',
      });
      tr.appendChild(td);
    });

    return tr;
  }

  const m = item.member;
  const bg = stripeIdx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
  const counts = memberStatsMap?.get(m.id);

  columns.forEach((col) => {
    const td = document.createElement('td');
    let text = '';
    let fontWeight = '400';
    let color = '#1E293B';
    let fontSize = '9.5px';
    let wordBreak = 'break-word';
    let whiteSpace = 'normal';

    if (col.kind === 'stt') {
      text = String(item.stt);
      color = '#475569';
      whiteSpace = 'nowrap';
    } else if (col.kind === 'name') {
      text = m.fullName || '—';
      color = '#0F172A';
      fontWeight = '600';
    } else if (col.kind === 'group') {
      text = abbreviatePhongNhom(m.group || 'Chưa phân tổ');
      if (/\bPN\b/i.test(text)) {
        whiteSpace = 'nowrap';
      }
    } else if (col.kind === 'category') {
      text = abbreviatePhongNhom(m.category || '—');
    } else if (col.kind === 'baptism') {
      text = m.baptismDate ? formatFullDateVN(m.baptismDate) : '—';
      whiteSpace = 'nowrap';
    } else if (col.kind === 'status') {
      const st: MembershipStatus = referenceMonthKey
        ? getMemberStatusForMonth(m, referenceMonthKey)
        : m.membershipStatus ?? (m.isActive ? 'active' : 'left');
      text = PDF_STATUS_LABELS[st] ?? 'Đang SH';
      whiteSpace = 'nowrap';
      if (st === 'new_transfer') color = '#047857';
      else if (st === 'paused') color = '#B45309';
      else if (st === 'left') color = '#DC2626';
    } else if (col.kind === 'phone') {
      text = m.phone || '—';
      wordBreak = 'break-all';
    } else if (col.kind === 'note') {
      text = abbreviatePhongNhom(m.note || '');
      fontSize = '9px';
    } else if (col.kind === 'metric' && col.meetingKey) {
      whiteSpace = 'nowrap';
      if (activeWeekCount === 0 || !counts) {
        text = '—';
        color = '#94A3B8';
      } else {
        const attended = counts[col.meetingKey] ?? 0;
        if (displayMode === 'percent') {
          const pct = (attended / activeWeekCount) * 100;
          text = `${formatNumberClean(pct)}%`;
          color = attended === 0 ? '#94A3B8' : pct >= 75 ? '#065F46' : '#0F172A';
          fontWeight = attended > 0 ? '600' : '400';
        } else {
          text = formatNumberClean(attended);
          color = attended === 0 ? '#94A3B8' : '#0F172A';
          fontWeight = attended > 0 ? '600' : '400';
        }
      }
    }

    td.textContent = text;
    applyStyle(td, {
      backgroundColor: bg,
      padding: '4.5px 5px',
      border: '1px solid #CBD5E1',
      textAlign: col.align,
      verticalAlign: 'middle',
      color,
      fontWeight,
      fontSize,
      wordBreak,
      overflowWrap: 'anywhere',
      whiteSpace,
      fontVariantNumeric:
        col.kind === 'stt' || col.kind === 'baptism' || col.kind === 'metric'
          ? 'tabular-nums'
          : 'normal',
    });
    tr.appendChild(td);
  });

  return tr;
}

function createFooterElement(
  exportDateStr: string,
  workspaceLabel: string = 'PN Tân Phú'
): {
  footer: HTMLElement;
  pageLabel: HTMLElement;
} {
  const footer = document.createElement('div');
  applyStyle(footer, {
    marginTop: 'auto',
    paddingTop: '7px',
    borderTop: '1px solid #CBD5E1',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '12px',
    fontSize: '9px',
    color: '#64748B',
  });

  const left = document.createElement('span');
  left.textContent = `${workspaceLabel}  •  Xuất ngày ${exportDateStr}`;
  applyStyle(left, {
    whiteSpace: 'nowrap',
  });

  const pageLabel = document.createElement('span');
  pageLabel.textContent = 'Trang 1 / 1';
  applyStyle(pageLabel, {
    fontWeight: '600',
    color: '#334155',
    whiteSpace: 'nowrap',
    flexShrink: '0',
  });

  footer.appendChild(left);
  footer.appendChild(pageLabel);
  return { footer, pageLabel };
}

function createPageShell(params: {
  pageWidthPx: number;
  padX: number;
  padY: number;
  isFirstPage: boolean;
  isLandscape: boolean;
  titleText: string;
  statsPeriodText?: string;
  displayModeText?: string;
  categoriesLabel: string;
  groupFilterLabel: string;
  groupingLabel: string;
  searchQuery: string;
  exportDateStr: string;
  totalCount: number;
  columns: ColumnDef[];
}): {
  pageEl: HTMLElement;
  tbody: HTMLTableSectionElement;
  pageLabel: HTMLElement;
} {
  const pageEl = document.createElement('div');
  applyStyle(pageEl, {
    width: `${params.pageWidthPx}px`,
    boxSizing: 'border-box',
    padding: `${params.padY}px ${params.padX}px`,
    backgroundColor: '#FFFFFF',
    fontFamily: FONT_FAMILY,
    color: '#0F172A',
    display: 'flex',
    flexDirection: 'column',
  });

  const contentEl = document.createElement('div');
  applyStyle(contentEl, {
    display: 'flex',
    flexDirection: 'column',
    width: '100%',
  });

  const headerEl = createHeaderElement(params);
  const { table, tbody } = createTableShell(params.columns);
  const { footer, pageLabel } = createFooterElement(params.exportDateStr);

  contentEl.appendChild(headerEl);
  contentEl.appendChild(table);
  contentEl.appendChild(footer);
  pageEl.appendChild(contentEl);

  return { pageEl, tbody, pageLabel };
}

export async function exportMembersListToPDF(
  options: ExportMembersPdfOptions
): Promise<PdfShareResult> {
  const {
    members,
    selectedCategories,
    allCategories,
    groupFilterLabel,
    searchQuery = '',
    groupBy,
    selectedColumns,
    referenceMonthKey,
    mode,
    monthlyStats,
    workspaceLabel = 'PN Tân Phú',
    workspaceSlug = 'PNTanPhu',
  } = options;

  if (members.length === 0) {
    throw new Error('Không có thành viên nào khớp với bộ lọc để xuất PDF.');
  }

  const useStats = Boolean(monthlyStats?.enabled && monthlyStats.meetingKeys.length > 0);
  const orderedMeetingKeys: MeetingKey[] = useStats && monthlyStats
    ? MEETINGS.filter((mt) => monthlyStats.meetingKeys.includes(mt.key)).map((mt) => mt.key)
    : [];

  if (monthlyStats?.enabled && orderedMeetingKeys.length === 0) {
    throw new Error('Vui lòng chọn ít nhất 1 hạng mục sinh hoạt để xuất PDF.');
  }

  const [{ toPng }, { jsPDF }, fontEmbedCSS] = await Promise.all([
    import('html-to-image'),
    import('jspdf'),
    getEmbeddedFontCSS(),
  ]);

  if (document.fonts) {
    await Promise.allSettled([
      document.fonts.load('400 11px "Be Vietnam Pro"'),
      document.fonts.load('500 11px "Be Vietnam Pro"'),
      document.fonts.load('600 11px "Be Vietnam Pro"'),
      document.fonts.load('700 11px "Be Vietnam Pro"'),
    ]);
    await document.fonts.ready;
  }

  const isLandscape = useStats;
  const pageWidthPx = isLandscape ? LANDSCAPE_PAGE_WIDTH : PORTRAIT_PAGE_WIDTH;
  const pageHeightPx = isLandscape ? LANDSCAPE_PAGE_HEIGHT : PORTRAIT_PAGE_HEIGHT;
  const padX = isLandscape ? LANDSCAPE_PAD_X : PORTRAIT_PAD_X;
  const padY = isLandscape ? LANDSCAPE_PAD_Y : PORTRAIT_PAD_Y;
  const columns = isLandscape
    ? buildLandscapeColumns(orderedMeetingKeys, selectedColumns)
    : buildPortraitColumns(selectedColumns);

  const exportDateStr = formatDateVN(new Date());
  const isAllCats =
    allCategories.length > 0 && selectedCategories.length === allCategories.length;
  const categoriesLabel = isAllCats
    ? `Tất cả phân loại (${selectedCategories.join(', ')})`
    : selectedCategories.join(', ');

  const groupingLabel =
    groupBy === 'group'
      ? 'Nhóm theo Tổ'
      : groupBy === 'category'
      ? 'Nhóm theo Phân loại / Độ tuổi'
      : 'Không nhóm (Tổ → Tên)';

  let activeWeekCount = 0;
  let memberStatsMap: Map<string, Record<MeetingKey, number>> | undefined;
  let statsPeriodText: string | undefined;
  let displayModeText: string | undefined;
  const displayMode: MemberPdfStatDisplayMode = monthlyStats?.displayMode ?? 'count';

  const rows = buildRows(members, groupBy, allCategories);

  if (useStats && monthlyStats) {
    const activeWeeks = getActiveAttendanceWeeksForMonth(
      monthlyStats.attendance,
      monthlyStats.year,
      monthlyStats.month
    );
    activeWeekCount = activeWeeks.length;
    statsPeriodText = `Thống kê: Tháng ${monthlyStats.month}/${monthlyStats.year} (${activeWeekCount} tuần có điểm danh)`;
    displayModeText =
      displayMode === 'percent'
        ? 'Phần trăm (%) hoàn thành trên số tuần có điểm danh thực tế trong tháng'
        : `Số buổi tham dự thực tế trong tháng (dòng Tổng / TB tính theo ${activeWeekCount} tuần có điểm danh)`;

    const { perMember, totals } = buildMemberStatsMap(
      members,
      monthlyStats.attendance,
      activeWeeks,
      orderedMeetingKeys
    );
    memberStatsMap = perMember;

    if (displayMode === 'percent') {
      const avgPctValues = orderedMeetingKeys.map((mk) => {
        if (activeWeekCount === 0 || members.length === 0) return '—';
        const pct = (totals[mk] / (members.length * activeWeekCount)) * 100;
        return `${formatNumberClean(pct)}%`;
      });
      rows.push({
        type: 'summary',
        label: 'Trung bình chung (%)',
        values: avgPctValues,
        tone: 'primary',
      });
    } else {
      const totalValues = orderedMeetingKeys.map((mk) =>
        activeWeekCount === 0 ? '—' : formatNumberClean(totals[mk])
      );
      const avgWeekValues = orderedMeetingKeys.map((mk) =>
        activeWeekCount === 0 ? '—' : formatNumberClean(totals[mk] / activeWeekCount)
      );
      rows.push({
        type: 'summary',
        label: 'Tổng lượt tham dự',
        values: totalValues,
        tone: 'secondary',
      });
      rows.push({
        type: 'summary',
        label: `Trung bình / tuần (${activeWeekCount} tuần có dữ liệu)`,
        values: avgWeekValues,
        tone: 'primary',
      });
    }
  }

  const titleText =
    isLandscape && monthlyStats
      ? `DANH SÁCH THÀNH VIÊN & THỐNG KÊ SINH HOẠT T${monthlyStats.month}/${monthlyStats.year} - PN TÂN PHÚ`
      : 'DANH SÁCH THÀNH VIÊN - PN TÂN PHÚ';

  const offscreenHost = document.createElement('div');
  applyStyle(offscreenHost, {
    position: 'fixed',
    left: '-10000px',
    top: '0',
    width: `${pageWidthPx}px`,
    pointerEvents: 'none',
    opacity: '1',
    zIndex: '-1',
    backgroundColor: '#FFFFFF',
  });
  document.body.appendChild(offscreenHost);

  try {
    const pages: {
      pageEl: HTMLElement;
      tbody: HTMLTableSectionElement;
      pageLabel: HTMLElement;
    }[] = [];

    const startNewPage = (isFirstPage: boolean) => {
      const shell = createPageShell({
        pageWidthPx,
        padX,
        padY,
        isFirstPage,
        isLandscape,
        titleText,
        statsPeriodText,
        displayModeText,
        categoriesLabel,
        groupFilterLabel,
        groupingLabel,
        searchQuery,
        exportDateStr,
        totalCount: members.length,
        columns,
      });
      offscreenHost.appendChild(shell.pageEl);
      pages.push(shell);
      return shell;
    };

    let current = startNewPage(true);
    let currentRowCount = 0;
    let stripeIdx = 0;
    const maxNaturalHeight = pageHeightPx - 12;

    for (let i = 0; i < rows.length; i++) {
      const item = rows[i];
      if (item.type === 'group') {
        stripeIdx = 0;
      }

      const rowEl = createRowElement({
        item,
        columns,
        stripeIdx,
        activeWeekCount,
        displayMode,
        memberStatsMap,
        referenceMonthKey,
      });
      current.tbody.appendChild(rowEl);

      let overflows = current.pageEl.offsetHeight > maxNaturalHeight;

      // Avoid orphan group header or orphan first summary row
      if (
        !overflows &&
        (item.type === 'group' || (item.type === 'summary' && item.tone === 'secondary')) &&
        i + 1 < rows.length
      ) {
        const nextPreview = createRowElement({
          item: rows[i + 1],
          columns,
          stripeIdx: 0,
          activeWeekCount,
          displayMode,
          memberStatsMap,
          referenceMonthKey,
        });
        current.tbody.appendChild(nextPreview);
        overflows = current.pageEl.offsetHeight > maxNaturalHeight;
        current.tbody.removeChild(nextPreview);
      }

      if (overflows && currentRowCount > 0) {
        current.tbody.removeChild(rowEl);
        current = startNewPage(false);
        currentRowCount = 0;
        if (item.type === 'group') {
          stripeIdx = 0;
        }
        current.tbody.appendChild(rowEl);
      }

      currentRowCount += 1;
      if (item.type === 'member') {
        stripeIdx += 1;
      }
    }

    const totalPages = pages.length;
    pages.forEach((p, idx) => {
      p.pageLabel.textContent = `Trang ${idx + 1} / ${totalPages}`;
      applyStyle(p.pageEl, { height: `${pageHeightPx}px` });
      const content = p.pageEl.firstElementChild as HTMLElement | null;
      if (content) {
        applyStyle(content, { flex: '1', height: '100%' });
      }
    });

    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    );

    const orientation = isLandscape ? 'landscape' : 'portrait';
    const pdf = new jsPDF({
      orientation,
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    const pageWidthMm = pdf.internal.pageSize.getWidth();
    const pageHeightMm = pdf.internal.pageSize.getHeight();
    const marginMm = isLandscape ? 8 : 10;
    const maxW = pageWidthMm - marginMm * 2;
    const maxH = pageHeightMm - marginMm * 2;
    let drawW = maxW;
    let drawH = drawW * (pageHeightPx / pageWidthPx);
    if (drawH > maxH) {
      drawH = maxH;
      drawW = drawH * (pageWidthPx / pageHeightPx);
    }
    const offsetX = (pageWidthMm - drawW) / 2;
    const offsetY = (pageHeightMm - drawH) / 2;

    for (let i = 0; i < pages.length; i++) {
      const pageEl = pages[i].pageEl;
      const dataUrl = await toPng(pageEl, {
        quality: 1,
        pixelRatio: 2,
        width: pageWidthPx,
        height: pageHeightPx,
        backgroundColor: '#FFFFFF',
        cacheBust: false,
        ...(fontEmbedCSS ? { fontEmbedCSS } : { skipFonts: false }),
        style: {
          margin: '0',
          transform: 'none',
          boxSizing: 'border-box',
        },
      });

      if (i > 0) {
        pdf.addPage('a4', orientation);
      }
      pdf.addImage(dataUrl, 'PNG', offsetX, offsetY, drawW, drawH, undefined, 'FAST');
    }

    const safeName =
      isLandscape && monthlyStats
        ? `DanhSach_ThongKe_T${monthlyStats.month}-${monthlyStats.year}_${workspaceSlug}.pdf`
        : `DanhSachThanhVien_${workspaceSlug}.pdf`;
    const docTitle =
      isLandscape && monthlyStats
        ? `Danh sách thành viên & Thống kê sinh hoạt T${monthlyStats.month}/${monthlyStats.year} - ${workspaceLabel}`
        : `Danh sách thành viên - ${workspaceLabel}`;

    if (
      mode === 'share' &&
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function'
    ) {
      const blob = pdf.output('blob');
      const pdfFile = new File([blob], safeName, { type: 'application/pdf' });
      const canShareFiles =
        typeof navigator.canShare === 'function' && navigator.canShare({ files: [pdfFile] });
      if (canShareFiles) {
        try {
          await navigator.share({
            title: docTitle,
            text: `${docTitle} (${members.length} thành viên)`,
            files: [pdfFile],
          });
          return 'shared';
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') {
            return 'cancelled';
          }
        }
      }
    }

    pdf.save(safeName);
    return 'downloaded';
  } finally {
    offscreenHost.remove();
  }
}
