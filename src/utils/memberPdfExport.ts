import { Member } from '../types';
import { formatDateVN, formatFullDateVN } from './dates';
import { getEmbeddedFontCSS, PdfShareResult } from './export';
import {
  compareGroupsNatural,
  compareMembersByGroupThenNameAZ,
  compareMembersByNameAZ,
} from './sort';

export type MemberPdfGroupBy = 'none' | 'group' | 'category';

export interface ExportMembersPdfOptions {
  members: Member[];
  selectedCategories: string[];
  allCategories: string[];
  groupFilterLabel: string;
  searchQuery?: string;
  groupBy: MemberPdfGroupBy;
  mode: 'download' | 'share';
}

type RowItem =
  | { type: 'group'; label: string; count: number }
  | { type: 'member'; stt: number; member: Member };

const PAGE_WIDTH_PX = 794;
const PAGE_HEIGHT_PX = 1120;
const PAGE_PAD_X = 28;
const PAGE_PAD_Y = 26;
const FONT_FAMILY = '"Be Vietnam Pro", "Segoe UI", Roboto, Arial, sans-serif';

const COLUMN_DEFS: { label: string; width: string; align: 'left' | 'center' }[] = [
  { label: 'STT', width: '40px', align: 'center' },
  { label: 'Họ và tên', width: '166px', align: 'left' },
  { label: 'Tổ', width: '74px', align: 'center' },
  { label: 'Phân loại / Độ tuổi', width: '108px', align: 'center' },
  { label: 'Báp-têm', width: '82px', align: 'center' },
  { label: 'SĐT', width: '98px', align: 'center' },
  { label: 'Ghi chú', width: '170px', align: 'left' },
];

function applyStyle(el: HTMLElement, styles: Partial<CSSStyleDeclaration>): void {
  Object.assign(el.style, styles);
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

  // Group by category / age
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
  categoriesLabel: string;
  groupFilterLabel: string;
  groupingLabel: string;
  searchQuery: string;
  exportDateStr: string;
  totalCount: number;
}): HTMLElement {
  const {
    isFirstPage,
    categoriesLabel,
    groupFilterLabel,
    groupingLabel,
    searchQuery,
    exportDateStr,
    totalCount,
  } = params;

  const wrap = document.createElement('div');
  applyStyle(wrap, {
    marginBottom: isFirstPage ? '12px' : '10px',
    paddingBottom: isFirstPage ? '10px' : '7px',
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
    const title = document.createElement('h1');
    title.textContent = 'DANH SÁCH THÀNH VIÊN - PHÒNG NHÓM TÂN PHÚ';
    applyStyle(title, {
      margin: '0',
      fontSize: '16px',
      lineHeight: '1.3',
      fontWeight: '700',
      color: '#1E3A5F',
      letterSpacing: '0.01em',
    });
    titleBox.appendChild(title);

    const sub = document.createElement('div');
    sub.textContent = `Tổ: ${groupFilterLabel}  •  Sắp xếp: ${groupingLabel}`;
    applyStyle(sub, {
      marginTop: '3px',
      fontSize: '10.5px',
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
      marginTop: '8px',
      display: 'flex',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: '12px',
      fontSize: '10px',
      color: '#334155',
      lineHeight: '1.45',
      backgroundColor: '#F8FAFC',
      border: '1px solid #E2E8F0',
      borderRadius: '6px',
      padding: '6px 10px',
    });

    const leftMeta = document.createElement('div');
    applyStyle(leftMeta, { flex: '1', minWidth: '0' });

    const catStrong = document.createElement('span');
    catStrong.textContent = 'Phân loại đã chọn: ';
    applyStyle(catStrong, { fontWeight: '700', color: '#0F172A' });
    leftMeta.appendChild(catStrong);

    const catVal = document.createElement('span');
    catVal.textContent = categoriesLabel;
    leftMeta.appendChild(catVal);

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
    title.textContent = 'DANH SÁCH THÀNH VIÊN - PHÒNG NHÓM TÂN PHÚ';
    applyStyle(title, {
      fontSize: '11.5px',
      fontWeight: '700',
      color: '#1E3A5F',
    });

    const meta = document.createElement('div');
    meta.textContent = `Tổ: ${groupFilterLabel}  •  Tổng: ${totalCount} thành viên  •  ${exportDateStr}`;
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

function createTableShell(): {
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
  for (const col of COLUMN_DEFS) {
    const colEl = document.createElement('col');
    colEl.style.width = col.width;
    colgroup.appendChild(colEl);
  }
  table.appendChild(colgroup);

  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const col of COLUMN_DEFS) {
    const th = document.createElement('th');
    th.textContent = col.label;
    applyStyle(th, {
      backgroundColor: '#1E3A5F',
      color: '#FFFFFF',
      fontWeight: '600',
      fontSize: '9.25px',
      padding: '6px 5px',
      textAlign: col.align,
      border: '1px solid #1E3A5F',
      verticalAlign: 'middle',
      whiteSpace: 'nowrap',
    });
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  table.appendChild(tbody);

  return { table, tbody };
}

function createRowElement(item: RowItem, stripeIdx: number): HTMLTableRowElement {
  const tr = document.createElement('tr');
  applyStyle(tr, { breakInside: 'avoid' });

  if (item.type === 'group') {
    const td = document.createElement('td');
    td.colSpan = COLUMN_DEFS.length;
    applyStyle(td, {
      backgroundColor: '#E8F0FE',
      color: '#1E3A5F',
      fontWeight: '700',
      fontSize: '10px',
      padding: '5px 8px',
      border: '1px solid #CBD5E1',
      textAlign: 'left',
    });
    td.textContent = `${item.label} (${item.count} thành viên)`;
    tr.appendChild(td);
    return tr;
  }

  const m = item.member;
  const bg = stripeIdx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
  const baptismText = m.baptismDate ? formatFullDateVN(m.baptismDate) : '—';
  const values = [
    String(item.stt),
    m.fullName || '—',
    m.group || 'Chưa phân tổ',
    m.category || '—',
    baptismText,
    m.phone || '—',
    m.note || '',
  ];

  values.forEach((val, colIdx) => {
    const col = COLUMN_DEFS[colIdx];
    const td = document.createElement('td');
    td.textContent = val;
    applyStyle(td, {
      backgroundColor: bg,
      padding: '4.5px 5px',
      border: '1px solid #CBD5E1',
      textAlign: col.align,
      verticalAlign: 'middle',
      color: colIdx === 1 ? '#0F172A' : colIdx === 0 ? '#475569' : '#1E293B',
      fontWeight: colIdx === 1 ? '600' : '400',
      wordBreak: colIdx === 5 ? 'break-all' : 'break-word',
      overflowWrap: 'anywhere',
      whiteSpace: colIdx === 0 || colIdx === 4 ? 'nowrap' : 'normal',
      fontSize: colIdx === 6 ? '9px' : '9.5px',
    });
    tr.appendChild(td);
  });

  return tr;
}

function createFooterElement(exportDateStr: string): {
  footer: HTMLElement;
  pageLabel: HTMLElement;
} {
  const footer = document.createElement('div');
  applyStyle(footer, {
    marginTop: 'auto',
    paddingTop: '8px',
    borderTop: '1px solid #CBD5E1',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '12px',
    fontSize: '9px',
    color: '#64748B',
  });

  const left = document.createElement('span');
  left.textContent = `Phòng nhóm Tân Phú  •  Xuất ngày ${exportDateStr}`;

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
  isFirstPage: boolean;
  categoriesLabel: string;
  groupFilterLabel: string;
  groupingLabel: string;
  searchQuery: string;
  exportDateStr: string;
  totalCount: number;
}): {
  pageEl: HTMLElement;
  contentEl: HTMLElement;
  tbody: HTMLTableSectionElement;
  pageLabel: HTMLElement;
} {
  const pageEl = document.createElement('div');
  applyStyle(pageEl, {
    width: `${PAGE_WIDTH_PX}px`,
    boxSizing: 'border-box',
    padding: `${PAGE_PAD_Y}px ${PAGE_PAD_X}px`,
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
  const { table, tbody } = createTableShell();
  const { footer, pageLabel } = createFooterElement(params.exportDateStr);

  contentEl.appendChild(headerEl);
  contentEl.appendChild(table);
  contentEl.appendChild(footer);
  pageEl.appendChild(contentEl);

  return { pageEl, contentEl, tbody, pageLabel };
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
    mode,
  } = options;

  if (members.length === 0) {
    throw new Error('Không có thành viên nào khớp với bộ lọc để xuất PDF.');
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

  const rows = buildRows(members, groupBy, allCategories);

  const offscreenHost = document.createElement('div');
  applyStyle(offscreenHost, {
    position: 'fixed',
    left: '-10000px',
    top: '0',
    width: `${PAGE_WIDTH_PX}px`,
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
        isFirstPage,
        categoriesLabel,
        groupFilterLabel,
        groupingLabel,
        searchQuery,
        exportDateStr,
        totalCount: members.length,
      });
      // Leave height unconstrained while measuring rows so scrollHeight/offsetHeight reflect natural flow
      offscreenHost.appendChild(shell.pageEl);
      pages.push(shell);
      return shell;
    };

    let current = startNewPage(true);
    let currentRowCount = 0;
    let stripeIdx = 0;

    // Reserve a tiny safety gap above the fixed footer so rows never touch it
    const maxNaturalHeight = PAGE_HEIGHT_PX - 12;

    for (let i = 0; i < rows.length; i++) {
      const item = rows[i];
      if (item.type === 'group') {
        stripeIdx = 0;
      }

      const rowEl = createRowElement(item, stripeIdx);
      current.tbody.appendChild(rowEl);

      // Avoid orphan group headers: ensure group header + first member row both fit on current page
      let overflows = current.pageEl.offsetHeight > maxNaturalHeight;
      let nextPreviewEl: HTMLTableRowElement | null = null;

      if (!overflows && item.type === 'group' && i + 1 < rows.length && rows[i + 1].type === 'member') {
        nextPreviewEl = createRowElement(rows[i + 1], 0);
        current.tbody.appendChild(nextPreviewEl);
        overflows = current.pageEl.offsetHeight > maxNaturalHeight;
        current.tbody.removeChild(nextPreviewEl);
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

    // Lock each page to exact A4 portrait height and write final "Trang i / N"
    const totalPages = pages.length;
    pages.forEach((p, idx) => {
      p.pageLabel.textContent = `Trang ${idx + 1} / ${totalPages}`;
      applyStyle(p.pageEl, {
        height: `${PAGE_HEIGHT_PX}px`,
      });
      const content = p.pageEl.firstElementChild as HTMLElement | null;
      if (content) {
        applyStyle(content, {
          flex: '1',
          height: '100%',
        });
      }
    });

    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    );

    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    const pageWidthMm = pdf.internal.pageSize.getWidth(); // 210mm
    const marginMm = 10;
    const drawW = pageWidthMm - marginMm * 2; // 190mm
    const drawH = drawW * (PAGE_HEIGHT_PX / PAGE_WIDTH_PX); // ~268mm (<= 277mm)

    for (let i = 0; i < pages.length; i++) {
      const pageEl = pages[i].pageEl;
      const dataUrl = await toPng(pageEl, {
        quality: 1,
        pixelRatio: 2,
        width: PAGE_WIDTH_PX,
        height: PAGE_HEIGHT_PX,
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
        pdf.addPage('a4', 'portrait');
      }
      pdf.addImage(dataUrl, 'PNG', marginMm, marginMm, drawW, drawH, undefined, 'FAST');
    }

    const safeName = 'DanhSachThanhVien_PhongNhomTanPhu.pdf';
    const docTitle = 'Danh sách thành viên - Phòng nhóm Tân Phú';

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
          // Fall back to download if share fails
        }
      }
    }

    pdf.save(safeName);
    return 'downloaded';
  } finally {
    offscreenHost.remove();
  }
}
