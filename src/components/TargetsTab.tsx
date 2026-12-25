import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp,
  Calculator,
  Check,
  ChevronDown,
  FileDown,
  FileText,
  Loader2,
  Lock,
  Save,
  Share2,
  Undo2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import {
  AttendanceWeekDoc,
  createEmptyTargets,
  isExcludedInactiveGroup,
  Member,
  MetricKey,
  METRICS,
  TargetYearDoc,
} from '../types';
import { formatDateVN } from '../utils/dates';
import { getAvailableYears } from '../utils/year';
import { exportOrShareElementToPDF } from '../utils/export';
import { computeMonthlyTargetProgress } from '../utils/statistics';
import { compareGroupsNatural } from '../utils/sort';
import { useBackButton } from '../hooks/useBackButton';

const TARGET_METRICS = METRICS.filter((m) => m.key !== 'newBelievers');

interface TargetsTabProps {
  targets: Record<number, TargetYearDoc>;
  members: Member[];
  attendance: Record<string, AttendanceWeekDoc>;
  selectedYear: number;
  onSelectYear: (y: number) => void;
  onSaveTargets: (doc: TargetYearDoc) => Promise<void>;
  canEdit?: boolean;
  onToast?: (message: string, type?: 'success' | 'info' | 'error') => void;
  workspaceLabel?: string;
  workspaceSlug?: string;
  exportPdfTrigger?: {
    scope: 'year' | 'group';
    mode: 'share' | 'download';
    nonce: number;
  } | null;
  onExportPdfDone?: () => void;
}

export const TargetsTab: React.FC<TargetsTabProps> = ({
  targets,
  members,
  attendance,
  selectedYear,
  onSelectYear,
  onSaveTargets,
  canEdit = true,
  onToast,
  workspaceLabel = 'PN Tân Phú',
  workspaceSlug = 'PNTanPhu',
  exportPdfTrigger = null,
  onExportPdfDone,
}) => {
  const [draft, setDraft] = useState<TargetYearDoc>(() =>
    targets[selectedYear]
      ? structuredClone(targets[selectedYear])
      : createEmptyTargets(selectedYear)
  );
  const [saving, setSaving] = useState(false);
  const [undoStack, setUndoStack] = useState<TargetYearDoc[]>([]);
  const [lockedGroups, setLockedGroups] = useState<Record<string, boolean>>({});
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [yearPickerOpen, setYearPickerOpen] = useState(false);
  useBackButton(yearPickerOpen, () => setYearPickerOpen(false));
  const [groupPeriod, setGroupPeriod] = useState<'weekly' | 'monthly' | 'annual'>('monthly');
  const [pdfAction, setPdfAction] = useState<
    'year_share' | 'year_download' | 'group_share' | 'group_download' | null
  >(null);
  const pdfSheetRef = useRef<HTMLDivElement>(null);
  const pdfGroupSheetRef = useRef<HTMLDivElement>(null);

  const canShareFiles =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const activeGroups = useMemo(() => {
    const set = new Set<string>();
    for (const m of members) {
      const g = (m.group || '').trim();
      if (!g || isExcludedInactiveGroup(g)) continue;
      set.add(g);
    }
    if (draft.groupTargets) {
      for (const g of Object.keys(draft.groupTargets)) {
        if (g && !isExcludedInactiveGroup(g)) set.add(g);
      }
    }
    return Array.from(set).sort(compareGroupsNatural);
  }, [members, draft.groupTargets]);

  useEffect(() => {
    setDraft(
      targets[selectedYear]
        ? structuredClone(targets[selectedYear])
        : createEmptyTargets(selectedYear)
    );
    setUndoStack([]);
    setConfirmSaveOpen(false);
  }, [selectedYear, targets]);

  const pushUndo = (snapshot: TargetYearDoc) => {
    setUndoStack((prev) => [...prev.slice(-19), structuredClone(snapshot)]);
  };

  const handleFieldChange = (
    metricKey: MetricKey,
    field: 'annual' | 'monthly' | 'weekly',
    raw: string
  ) => {
    if (!canEdit) return;
    const val = raw === '' ? 0 : Math.max(0, Math.round(Number(raw) || 0));
    pushUndo(draft);
    setDraft((prev) => ({
      ...prev,
      items: {
        ...prev.items,
        [metricKey]: {
          ...prev.items[metricKey],
          [field]: val,
        },
      },
    }));
  };

  const getGroupVal = (
    doc: TargetYearDoc,
    grp: string,
    metricKey: MetricKey,
    field: 'annual' | 'monthly' | 'weekly'
  ): number => {
    const v = doc.groupTargets?.[grp]?.[metricKey]?.[field];
    return typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0;
  };

  const getGroupSum = (
    doc: TargetYearDoc,
    metricKey: MetricKey,
    field: 'annual' | 'monthly' | 'weekly'
  ): number => {
    let total = 0;
    for (const g of activeGroups) {
      total += getGroupVal(doc, g, metricKey, field);
    }
    return Math.round(total);
  };

  const rebalanceGroupValues = (
    values: number[],
    targetTotal: number,
    lockedFlags: boolean[],
    changedIdx?: number
  ): number[] => {
    const cleanTotal = Math.max(0, Math.round(Number.isFinite(targetTotal) ? targetTotal : 0));
    const next = values.map((v) => Math.max(0, Math.round(Number.isFinite(v) ? v : 0)));
    if (next.length === 0) return next;

    const pinned = new Set<number>();
    if (changedIdx !== undefined && changedIdx >= 0 && changedIdx < next.length) {
      pinned.add(changedIdx);
    }
    lockedFlags.forEach((isLocked, idx) => {
      if (isLocked) pinned.add(idx);
    });

    const pinnedSum = Array.from(pinned).reduce((s, idx) => s + next[idx], 0);

    // If edited group pushes pinned sum above base total, clamp it down to remaining headroom
    if (changedIdx !== undefined && pinnedSum > cleanTotal) {
      const otherLockedSum = next.reduce(
        (s, v, idx) => (lockedFlags[idx] && idx !== changedIdx ? s + v : s),
        0
      );
      next[changedIdx] = Math.max(0, cleanTotal - otherLockedSum);
      next.forEach((_, idx) => {
        if (!pinned.has(idx)) next[idx] = 0;
      });
      return next;
    }

    const remaining = Math.max(0, cleanTotal - pinnedSum);
    const adjustableIndices = next
      .map((_, idx) => idx)
      .filter((idx) => !pinned.has(idx));

    if (adjustableIndices.length > 0) {
      const adjSum = adjustableIndices.reduce((s, idx) => s + next[idx], 0);
      if (adjSum === 0) {
        const base = Math.floor(remaining / adjustableIndices.length);
        let rem = remaining - base * adjustableIndices.length;
        adjustableIndices.forEach((idx) => {
          next[idx] = base + (rem > 0 ? 1 : 0);
          if (rem > 0) rem -= 1;
        });
      } else {
        let allocated = 0;
        adjustableIndices.forEach((idx, i) => {
          if (i === adjustableIndices.length - 1) {
            next[idx] = Math.max(0, remaining - allocated);
          } else {
            const share = Math.max(0, Math.round((next[idx] / adjSum) * remaining));
            next[idx] = share;
            allocated += share;
          }
        });
      }
    }

    // Reconcile rounding diff into the largest adjustable group so Σ groups === cleanTotal
    const diff = cleanTotal - next.reduce((s, v) => s + v, 0);
    if (diff !== 0) {
      const candidate =
        adjustableIndices.slice().sort((a, b) => next[b] - next[a])[0] ??
        next.findIndex((_, idx) => idx !== changedIdx);
      if (candidate !== undefined && candidate >= 0) {
        next[candidate] = Math.max(0, next[candidate] + diff);
      }
    }

    return next;
  };

  const handleToggleGroupLock = (grp: string) => {
    if (!canEdit) return;
    setLockedGroups((prev) => ({ ...prev, [grp]: !prev[grp] }));
  };

  const handleGroupFieldChange = (
    grp: string,
    metricKey: MetricKey,
    field: 'annual' | 'monthly' | 'weekly',
    raw: string
  ) => {
    if (!canEdit) return;
    const val = raw === '' ? 0 : Math.max(0, Math.round(Number(raw) || 0));
    pushUndo(draft);
    setDraft((prev) => {
      const baseTotal = Math.round(prev.items[metricKey]?.[field] ?? 0);
      const changedIdx = activeGroups.indexOf(grp);
      const rawVals = activeGroups.map((g, idx) =>
        idx === changedIdx ? val : getGroupVal(prev, g, metricKey, field)
      );
      const lockedFlags = activeGroups.map((g) => Boolean(lockedGroups[g]));
      const balanced =
        baseTotal > 0
          ? rebalanceGroupValues(rawVals, baseTotal, lockedFlags, changedIdx)
          : rawVals;

      const nextGroupTargets = { ...(prev.groupTargets ?? {}) };
      activeGroups.forEach((g, idx) => {
        const prevGrpMap = { ...(nextGroupTargets[g] ?? {}) };
        const prevPair = prevGrpMap[metricKey] ?? { annual: 0, monthly: 0, weekly: 0 };
        prevGrpMap[metricKey] = { ...prevPair, [field]: balanced[idx] };
        nextGroupTargets[g] = prevGrpMap;
      });

      // Keep base total target hard-locked (do NOT overwrite prev.items)
      return {
        ...prev,
        groupTargets: nextGroupTargets,
      };
    });
  };

  const handleDistributeTotalToGroups = (
    field: 'annual' | 'monthly' | 'weekly',
    onlyMetricKey?: MetricKey
  ) => {
    if (!canEdit || activeGroups.length === 0) return;
    pushUndo(draft);
    setDraft((prev) => {
      const nextGroupTargets = { ...(prev.groupTargets ?? {}) };
      const metricsToSync = onlyMetricKey
        ? TARGET_METRICS.filter((m) => m.key === onlyMetricKey)
        : TARGET_METRICS;
      const lockedFlags = activeGroups.map((g) => Boolean(lockedGroups[g]));

      for (const m of metricsToSync) {
        const totalTarget = Math.round(prev.items[m.key]?.[field] ?? 0);
        const curVals = activeGroups.map((g) => getGroupVal(prev, g, m.key, field));
        const distributed = rebalanceGroupValues(curVals, totalTarget, lockedFlags);

        activeGroups.forEach((g, idx) => {
          const prevGrpMap = { ...(nextGroupTargets[g] ?? {}) };
          const prevPair = prevGrpMap[m.key] ?? { annual: 0, monthly: 0, weekly: 0 };
          prevGrpMap[m.key] = { ...prevPair, [field]: distributed[idx] };
          nextGroupTargets[g] = prevGrpMap;
        });
      }

      return { ...prev, groupTargets: nextGroupTargets };
    });
    onToast?.(
      onlyMetricKey
        ? 'Đã phân bổ lại mục tiêu từ mục tiêu gốc xuống các Tổ (chưa lưu).'
        : `Đã phân bổ mục tiêu ${field === 'weekly' ? 'Tuần' : field === 'monthly' ? 'Tháng' : 'Năm'} từ mục tiêu gốc xuống các Tổ (chưa lưu).`,
      'info'
    );
  };

  const handleAutoDivideMonthly = () => {
    if (!canEdit) return;
    pushUndo(draft);
    setDraft((prev) => {
      const nextItems = { ...prev.items };
      for (const m of TARGET_METRICS) {
        const annual = Math.round(nextItems[m.key]?.annual ?? 0);
        const existingWeekly = Math.round(nextItems[m.key]?.weekly ?? 0);
        const existingMonthly = Math.round(nextItems[m.key]?.monthly ?? 0);
        const weekly =
          existingWeekly > 0
            ? existingWeekly
            : m.kind === 'growth'
            ? Math.round(annual / 52)
            : Math.round((existingMonthly > 0 ? existingMonthly : annual) / 4);
        const monthly = weekly;
        nextItems[m.key] = { annual, monthly, weekly };
      }
      return { ...prev, items: nextItems };
    });
    onToast?.('Đã phân bổ mục tiêu: Mục tiêu tháng bằng mục tiêu tuần (chưa lưu).', 'info');
  };

  const handleUndo = () => {
    if (!canEdit || undoStack.length === 0) return;
    const prevDoc = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setDraft(prevDoc);
    onToast?.('Đã hoàn tác thao tác gần nhất.', 'info');
  };

  const handleSave = async () => {
    if (!canEdit) return;
    setSaving(true);
    try {
      await onSaveTargets(draft);
      setUndoStack([]);
      setConfirmSaveOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const fmtTargetNum = (n: number) => String(Math.round(n));

  const groupPeriodLabel =
    groupPeriod === 'weekly' ? 'Tuần' : groupPeriod === 'monthly' ? 'Tháng' : 'Năm';

  const getStatusColor = (pct: number | null) => {
    if (pct === null) {
      return { text: 'text-m3-on-variant/70', bar: 'bg-m3-surface-highest', pdfText: '#94A3B8', pdfBg: '#E2E8F0' };
    }
    if (pct >= 100) {
      return { text: 'text-m3-primary', bar: 'bg-m3-primary', pdfText: '#047857', pdfBg: '#10B981' };
    }
    if (pct >= 75) {
      return { text: 'text-m3-tertiary', bar: 'bg-m3-tertiary', pdfText: '#B45309', pdfBg: '#F59E0B' };
    }
    return { text: 'text-m3-error', bar: 'bg-m3-error', pdfText: '#DC2626', pdfBg: '#EF4444' };
  };

  const progressReport = useMemo(
    () =>
      computeMonthlyTargetProgress({
        year: selectedYear,
        members,
        attendance,
        targetDoc: draft,
      }),
    [selectedYear, members, attendance, draft]
  );

  const visibleProgressRows = useMemo(
    () => progressReport.rows.filter((r) => r.metricKey !== 'newBelievers'),
    [progressReport.rows]
  );

  const sampledMonthsLabel = useMemo(() => {
    if (progressReport.activeMonths.length === 0) {
      return `Chưa có số liệu điểm danh năm ${selectedYear}`;
    }
    const list = progressReport.activeMonths.join(', ');
    return `TB ${progressReport.activeMonths.length} tháng (Tháng ${list}/${selectedYear}) · ${progressReport.weeksCounted} tuần`;
  }, [progressReport, selectedYear]);

  const prevYear = selectedYear - 1;
  const prevYearReport = useMemo(
    () =>
      computeMonthlyTargetProgress({
        year: prevYear,
        members,
        attendance,
        targetDoc: targets[prevYear] ?? createEmptyTargets(prevYear),
      }),
    [prevYear, members, attendance, targets]
  );

  const prevActualMap = useMemo(() => {
    const map = new Map<MetricKey, number>();
    for (const row of prevYearReport.rows) {
      map.set(row.metricKey, row.actualForAnnual);
    }
    return map;
  }, [prevYearReport.rows]);

  const getPrevYearComparison = (targetAnnual: number, prevActual: number) => {
    if (!Number.isFinite(prevActual) || prevActual <= 0 || targetAnnual <= 0) {
      return {
        label: '—',
        className: 'text-m3-on-variant/70 font-medium',
        pdfColor: '#94A3B8',
      };
    }
    const diff = Math.round((targetAnnual - prevActual) * 10) / 10;
    const pct = Math.round(((targetAnnual - prevActual) / prevActual) * 1000) / 10;
    if (diff > 0) {
      return {
        label: `▲ +${fmtTargetNum(diff)} (+${fmtTargetNum(pct)}%)`,
        className: 'text-m3-primary font-semibold',
        pdfColor: '#047857',
      };
    }
    if (diff < 0) {
      return {
        label: `▼ -${fmtTargetNum(Math.abs(diff))} (-${fmtTargetNum(Math.abs(pct))}%)`,
        className: 'text-m3-error font-semibold',
        pdfColor: '#DC2626',
      };
    }
    return {
      label: '— 0%',
      className: 'text-m3-on-variant font-medium',
      pdfColor: '#64748B',
    };
  };

  const handleExportPdf = async (scope: 'year' | 'group', mode: 'share' | 'download') => {
    const el = scope === 'year' ? pdfSheetRef.current : pdfGroupSheetRef.current;
    if (!el) return;
    setPdfAction(`${scope}_${mode}`);
    try {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 100)))
      );
      const isGroup = scope === 'group';
      const fileName = isGroup
        ? `MucTieu_To_${selectedYear}_${workspaceSlug}.pdf`
        : `MucTieu_${selectedYear}_${workspaceSlug}.pdf`;
      const title = isGroup
        ? `Bảng mục tiêu theo Tổ năm ${selectedYear} – ${workspaceLabel}`
        : `Bảng mục tiêu năm ${selectedYear} – ${workspaceLabel}`;
      const label = isGroup ? 'Bảng mục tiêu tổ' : 'Bảng mục tiêu năm';
      const result = await exportOrShareElementToPDF({
        element: el,
        fileName,
        title,
        orientation: 'portrait',
        mode,
      });
      if (result === 'shared') {
        onToast?.(`Đã chia sẻ PDF ${label} ${selectedYear}.`, 'success');
      } else if (result === 'downloaded') {
        onToast?.(
          mode === 'share'
            ? `Trình duyệt không hỗ trợ gửi trực tiếp — đã tải PDF ${label} để bạn gửi ngay.`
            : `Đã tải PDF ${label} ${selectedYear}.`,
          'success'
        );
      }
    } catch (err) {
      console.error(err);
      onToast?.('Không thể tạo file PDF trên trình duyệt này.', 'error');
    } finally {
      setPdfAction(null);
      if (exportPdfTrigger) {
        onExportPdfDone?.();
      }
    }
  };

  const lastExportNonceRef = useRef(0);
  useEffect(() => {
    if (!exportPdfTrigger || exportPdfTrigger.nonce === lastExportNonceRef.current) return;
    lastExportNonceRef.current = exportPdfTrigger.nonce;
    const timer = window.setTimeout(() => {
      void handleExportPdf(exportPdfTrigger.scope, exportPdfTrigger.mode);
    }, 120);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportPdfTrigger]);

  return (
    <div className="space-y-4">
      <div className="bg-m3-surface-low rounded-2xl p-2.5 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-2.5 m3-transition">
        <div className="flex items-center gap-1.5">
          <span className="text-[0.65rem] font-semibold text-m3-on-variant shrink-0">Năm cài đặt:</span>
          <button
            type="button"
            onClick={() => setYearPickerOpen(true)}
            aria-label="Chọn năm cài đặt"
            aria-haspopup="dialog"
            aria-expanded={yearPickerOpen}
            className="flex-1 sm:flex-none min-h-[34px] inline-flex items-center justify-between gap-2 rounded-full bg-m3-surface-high hover:bg-m3-surface-highest border border-m3-outline-variant/50 px-3.5 text-xs font-semibold text-m3-on-surface focus:outline-none focus:ring-2 focus:ring-m3-primary/40 tabular-nums whitespace-nowrap m3-transition"
          >
            <span>Năm {selectedYear}</span>
            <ChevronDown className="w-3.5 h-3.5 text-m3-on-variant shrink-0" />
          </button>
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0 w-full sm:w-auto">
            <button
              type="button"
              onClick={handleAutoDivideMonthly}
              disabled={saving}
              className="flex-1 sm:flex-none min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-secondary-container px-3 sm:px-3.5 text-[0.6875rem] font-medium text-m3-on-secondary-container hover:brightness-95 dark:hover:brightness-110 disabled:opacity-50 m3-transition whitespace-nowrap"
            >
              <Calculator className="w-3.5 h-3.5 shrink-0" />
              <span>Phân bổ mục tiêu</span>
            </button>
            <button
              type="button"
              disabled={undoStack.length === 0 || saving}
              onClick={handleUndo}
              className="flex-1 sm:flex-none min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-surface-high px-3 text-[0.6875rem] font-medium text-m3-on-surface hover:bg-m3-surface-highest disabled:opacity-40 m3-transition whitespace-nowrap"
            >
              <Undo2 className="w-3.5 h-3.5 shrink-0" />
              <span>Hoàn tác ({undoStack.length})</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => setConfirmSaveOpen(true)}
              className="flex-1 sm:flex-none min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary px-3.5 sm:px-4 text-[0.6875rem] font-medium text-m3-on-primary hover:bg-m3-primary-hover disabled:opacity-60 m3-transition whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5 shrink-0" />
              <span>{saving ? 'Đang lưu...' : 'Lưu mục tiêu'}</span>
            </button>
          </div>
        )}
      </div>

      {canEdit && confirmSaveOpen && (
        <div className="rounded-2xl border border-m3-primary/40 bg-m3-primary-container/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <p className="text-xs sm:text-sm font-medium text-m3-on-surface">
            Xác nhận lưu mục tiêu năm <strong>{selectedYear}</strong>? Mọi thay đổi hiện tại đang là bản nháp.
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-full bg-m3-primary px-4 text-xs font-semibold text-m3-on-primary hover:bg-m3-primary-hover disabled:opacity-60 m3-transition whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>{saving ? 'Đang lưu...' : 'Xác nhận lưu'}</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => setConfirmSaveOpen(false)}
              className="min-h-[34px] inline-flex items-center justify-center rounded-full bg-m3-surface-high px-3.5 text-xs font-medium text-m3-on-surface hover:bg-m3-surface-highest disabled:opacity-50 m3-transition whitespace-nowrap"
            >
              Hủy
            </button>
          </div>
        </div>
      )}

      {!canEdit && (
        <div className="flex items-center gap-2 rounded-2xl bg-m3-tertiary-container px-3 py-2 text-[0.65rem] text-m3-on-tertiary-container">
          <Lock className="w-3 h-3 shrink-0" />
          <span>
            <strong>Chỉ xem</strong> — Chỉ tài khoản chủ sở hữu (Super Admin) mới được chỉnh sửa mục tiêu.
          </span>
        </div>
      )}

      {/* Metrics Form */}
      <div className="bg-m3-surface-low rounded-2xl overflow-hidden m3-transition">
        <div className="px-4 py-3 border-b border-m3-outline-variant/60 bg-m3-surface">
          <h2 className="text-xs sm:text-sm font-semibold text-m3-on-surface leading-tight">
            Mục tiêu tổng — Năm {selectedYear}
          </h2>
          <p className="text-[0.6875rem] text-m3-on-variant leading-snug mt-0.5">
            {TARGET_METRICS.length} hạng mục chỉ số · Mục tiêu gốc được khóa cứng (sửa từng Tổ sẽ tự cân bằng các Tổ còn lại).
          </p>
        </div>
        <div className="w-full overflow-x-auto scroll-smooth-x">
          <table className="w-full border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-m3-surface border-b border-m3-outline-variant/60 text-m3-on-surface">
                <th className="sticky left-0 z-10 bg-m3-surface border-r border-m3-outline-variant/50 px-3 sm:px-4 py-2.5 text-left text-xs font-semibold min-w-[152px] sm:min-w-[196px]">
                  Hạng mục ({TARGET_METRICS.length})
                </th>
                <th className="px-2 sm:px-3 py-2.5 text-center text-xs font-semibold bg-m3-tertiary-container text-m3-on-tertiary-container min-w-[104px] sm:min-w-[128px] whitespace-nowrap">
                  MT Năm {selectedYear}
                </th>
                <th className="px-2 sm:px-3 py-2.5 text-center text-xs font-semibold bg-m3-surface-high/60 text-m3-on-surface min-w-[116px] sm:min-w-[140px] whitespace-nowrap">
                  So với {prevYear}
                </th>
                <th className="px-2 sm:px-3 py-2.5 text-center text-xs font-semibold bg-m3-primary-container text-m3-on-primary-container min-w-[104px] sm:min-w-[128px] whitespace-nowrap">
                  MT Tháng
                </th>
                <th className="px-2 sm:px-3 py-2.5 text-center text-xs font-semibold bg-m3-secondary-container text-m3-on-secondary-container min-w-[104px] sm:min-w-[128px] whitespace-nowrap">
                  MT Tuần
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-m3-outline-variant/40">
              {TARGET_METRICS.map((metric, idx) => {
                const pair = draft.items[metric.key] ?? { annual: 0, monthly: 0 };
                const prevActual = prevActualMap.get(metric.key) ?? 0;
                const prevAnnualTarget = targets[prevYear]?.items?.[metric.key]?.annual ?? 0;
                const vsPrev = getPrevYearComparison(pair.annual, prevAnnualTarget);
                const weeklySuggestion =
                  pair.monthly > 0
                    ? Math.round((pair.monthly / 4) * 10) / 10
                    : pair.annual > 0
                    ? Math.round((pair.annual / 52) * 10) / 10
                    : 0;
                return (
                  <tr key={metric.key} className="hover:bg-m3-surface/65 m3-transition">
                    <td className="sticky left-0 z-10 bg-m3-surface-low border-r border-m3-outline-variant/40 px-3 sm:px-4 py-2.5 align-middle">
                      <div className="text-xs sm:text-sm font-medium text-m3-on-surface whitespace-nowrap">
                        <span className="text-[0.6875rem] font-normal text-m3-on-variant/75 mr-1.5 tabular-nums">
                          {idx + 1}.
                        </span>
                        {metric.label}
                      </div>
                      {metric.kind === 'growth' && (
                        <div className="text-[0.625rem] sm:text-[0.6875rem] text-m3-on-variant leading-tight mt-0.5">
                          Số lượng tăng thêm trong kỳ
                        </div>
                      )}
                      {metric.kind === 'count' && (
                        <div className="text-[0.625rem] sm:text-[0.6875rem] text-m3-on-variant leading-tight mt-0.5">
                          Số người nhóm thường xuyên trong kỳ
                        </div>
                      )}
                    </td>
                    <td className="px-2 sm:px-3 py-2.5 text-center bg-m3-tertiary-container/25 align-middle">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        inputMode="decimal"
                        disabled={!canEdit}
                        value={pair.annual === 0 ? '' : pair.annual}
                        placeholder="0"
                        onChange={(e) => handleFieldChange(metric.key, 'annual', e.target.value)}
                        className="w-20 sm:w-24 min-h-[38px] text-center tabular-nums rounded-full bg-m3-surface-lowest dark:bg-m3-surface-high px-2.5 text-xs sm:text-sm font-semibold text-m3-tertiary disabled:opacity-65 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-m3-tertiary/50"
                      />
                    </td>
                    <td
                      className="px-2 sm:px-3 py-2.5 text-center bg-m3-surface/40 tabular-nums whitespace-nowrap align-middle"
                      title={
                        prevAnnualTarget > 0
                          ? `MT ${prevYear}: ${fmtTargetNum(prevAnnualTarget)}${prevActual > 0 ? ` · Thực tế ${prevYear}: ${fmtTargetNum(prevActual)}` : ''}`
                          : `Chưa đặt mục tiêu năm ${prevYear}`
                      }
                    >
                      <div className="text-[0.65rem] text-m3-on-variant leading-tight mb-0.5">
                        MT {prevYear}: {prevAnnualTarget > 0 ? fmtTargetNum(prevAnnualTarget) : '—'}
                      </div>
                      <div className={`text-xs leading-tight ${vsPrev.className}`}>{vsPrev.label}</div>
                    </td>
                    <td className="px-2 sm:px-3 py-2.5 text-center bg-m3-primary-container/25 align-middle">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        inputMode="decimal"
                        disabled={!canEdit}
                        value={pair.monthly === 0 ? '' : pair.monthly}
                        placeholder="0"
                        onChange={(e) => handleFieldChange(metric.key, 'monthly', e.target.value)}
                        className="w-20 sm:w-24 min-h-[38px] text-center tabular-nums rounded-full bg-m3-surface-lowest dark:bg-m3-surface-high px-2.5 text-xs sm:text-sm font-semibold text-m3-primary disabled:opacity-65 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-m3-primary/50"
                      />
                    </td>
                    <td className="px-2 sm:px-3 py-2.5 text-center bg-m3-secondary-container/25 align-middle">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        inputMode="decimal"
                        disabled={!canEdit}
                        value={!pair.weekly ? '' : pair.weekly}
                        placeholder={weeklySuggestion > 0 ? String(weeklySuggestion) : '0'}
                        onChange={(e) => handleFieldChange(metric.key, 'weekly', e.target.value)}
                        className="w-20 sm:w-24 min-h-[38px] text-center tabular-nums rounded-full bg-m3-surface-lowest dark:bg-m3-surface-high px-2.5 text-xs sm:text-sm font-semibold text-m3-on-secondary-container disabled:opacity-65 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-m3-primary/50"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <p className="text-xs text-m3-on-variant px-1">
        Lưu ý: Khi bạn nhập mục tiêu cho năm {selectedYear + 1} rồi lưu lại, cột{' '}
        <strong className="text-m3-on-surface">M.Tiêu {selectedYear + 1}</strong> sẽ tự động xuất hiện trong bảng báo cáo ở tab Thống kê.
      </p>

      {/* Per-Group Targets Matrix (Tuần / Tháng / Năm) with 2-way sync */}
      <div className="bg-m3-surface-low rounded-2xl overflow-hidden m3-transition">
        <div className="px-3.5 sm:px-4 py-2.5 sm:py-3 border-b border-m3-outline-variant/60 bg-m3-surface">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-m3-primary text-m3-on-primary flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </div>
              <h2 className="text-[0.8125rem] sm:text-sm font-semibold text-m3-on-surface leading-snug truncate">
                Mục tiêu theo từng Tổ — {groupPeriodLabel} {selectedYear}
              </h2>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-2 flex-wrap shrink-0">
              {/* Period switcher: Tuần / Tháng / Năm */}
              <div className="inline-flex items-center rounded-full bg-m3-surface-high p-0.5 shrink-0">
                {(
                  [
                    { key: 'weekly', label: 'Tuần' },
                    { key: 'monthly', label: 'Tháng' },
                    { key: 'annual', label: 'Năm' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setGroupPeriod(opt.key)}
                    className={`min-h-[28px] sm:min-h-[30px] px-2.5 sm:px-3 rounded-full text-xs font-semibold m3-transition whitespace-nowrap ${
                      groupPeriod === opt.key
                        ? 'bg-m3-primary text-m3-on-primary shadow-sm'
                        : 'text-m3-on-variant hover:text-m3-on-surface'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {canEdit && activeGroups.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleDistributeTotalToGroups(groupPeriod)}
                  title="Phân bổ lại từ mục tiêu gốc xuống các Tổ không bị khóa (tổng luôn khớp mục tiêu gốc)"
                  className="min-h-[30px] sm:min-h-[32px] inline-flex items-center gap-1.5 rounded-full bg-m3-secondary-container text-m3-on-secondary-container hover:brightness-95 px-2.5 sm:px-3 text-[0.6875rem] font-semibold m3-transition whitespace-nowrap shrink-0"
                >
                  <ArrowDownUp className="w-3.5 h-3.5 shrink-0" />
                  <span>Phân bổ mục tiêu</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {activeGroups.length === 0 ? (
          <div className="p-8 text-center text-xs text-m3-on-variant">
            Chưa có Tổ nào đang hoạt động để thiết lập mục tiêu. Hãy thêm thành viên ở tab Thành viên.
          </div>
        ) : (
          <div className="w-full overflow-x-auto scroll-smooth-x">
            <table className="w-full border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-m3-surface border-b border-m3-outline-variant/60 text-m3-on-surface">
                  <th className="sticky left-0 z-10 bg-m3-surface border-r border-m3-outline-variant/50 px-3 sm:px-4 py-2.5 text-left text-xs font-semibold min-w-[152px] sm:min-w-[196px]">
                    Hạng mục ({TARGET_METRICS.length})
                  </th>
                  <th className="px-2 sm:px-3 py-2.5 text-center text-xs font-semibold bg-m3-primary-container text-m3-on-primary-container min-w-[104px] sm:min-w-[128px] whitespace-nowrap">
                    Tổng các Tổ
                  </th>
                  {activeGroups.map((g) => {
                    const isLocked = Boolean(lockedGroups[g]);
                    return (
                      <th
                        key={g}
                        className="px-2 sm:px-3 py-2 text-center text-xs font-semibold bg-m3-surface-high/60 text-m3-on-surface min-w-[92px] sm:min-w-[108px] whitespace-nowrap"
                      >
                        <div className="flex flex-col items-center gap-1">
                          <span>{g}</span>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => handleToggleGroupLock(g)}
                              title={isLocked ? `Mở khóa ${g}` : `Khóa giữ nguyên ${g} khi cân bằng`}
                              className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[0.6rem] font-semibold m3-transition ${
                                isLocked
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                                  : 'bg-m3-surface text-m3-on-variant hover:text-m3-on-surface'
                              }`}
                            >
                              {isLocked ? (
                                <>
                                  <Lock className="w-2.5 h-2.5" />
                                  <span>Đã khóa</span>
                                </>
                              ) : (
                                <>
                                  <Unlock className="w-2.5 h-2.5" />
                                  <span>Khóa</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-m3-outline-variant/40">
                {TARGET_METRICS.map((metric, idx) => {
                  const groupSum = getGroupSum(draft, metric.key, groupPeriod);
                  const topTotal = Math.round(draft.items[metric.key]?.[groupPeriod] ?? 0);
                  const diff = groupSum - topTotal;
                  const isMatch = diff === 0;

                  return (
                    <tr key={metric.key} className="hover:bg-m3-surface/65 m3-transition">
                      <td className="sticky left-0 z-10 bg-m3-surface-low border-r border-m3-outline-variant/40 px-3 sm:px-4 py-2.5 align-middle">
                        <div className="text-xs sm:text-sm font-medium text-m3-on-surface whitespace-nowrap">
                          <span className="text-[0.6875rem] font-normal text-m3-on-variant/75 mr-1.5 tabular-nums">
                            {idx + 1}.
                          </span>
                          {metric.label}
                        </div>
                      </td>

                      <td className="px-2 sm:px-3 py-2.5 text-center bg-m3-primary-container/25 tabular-nums align-middle">
                        <div className="text-xs sm:text-sm font-bold text-m3-primary leading-tight">
                          {groupSum}
                        </div>
                        <div className="mt-0.5 flex items-center justify-center gap-1">
                          {isMatch ? (
                            <span className="inline-flex items-center gap-0.5 text-[0.65rem] font-medium text-m3-primary">
                              <Check className="w-2.5 h-2.5" />
                              Khớp Tổng
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={!canEdit}
                              onClick={() => handleDistributeTotalToGroups(groupPeriod, metric.key)}
                              title={`Bảng Tổng đang là ${topTotal}. Nhấn để chia đều/tỷ lệ xuống các Tổ.`}
                              className="text-[0.65rem] font-semibold text-amber-700 dark:text-amber-300 hover:underline disabled:no-underline whitespace-nowrap"
                            >
                              Lệch {diff > 0 ? `+${diff}` : diff}
                            </button>
                          )}
                        </div>
                      </td>

                      {activeGroups.map((g) => {
                        const val = getGroupVal(draft, g, metric.key, groupPeriod);
                        return (
                          <td key={g} className="px-2 sm:px-3 py-2.5 text-center align-middle">
                            <input
                              type="number"
                              min={0}
                              step="1"
                              inputMode="numeric"
                              disabled={!canEdit}
                              value={val === 0 ? '' : val}
                              placeholder="0"
                              onChange={(e) =>
                                handleGroupFieldChange(g, metric.key, groupPeriod, e.target.value)
                              }
                              aria-label={`${metric.label} - ${g} (${groupPeriodLabel})`}
                              className="w-20 sm:w-24 min-h-[38px] text-center tabular-nums rounded-full bg-m3-surface-lowest dark:bg-m3-surface-high px-2.5 text-xs sm:text-sm font-semibold text-m3-on-surface disabled:opacity-65 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-m3-primary/50"
                            />
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Off-screen A4 portrait PDF sheet for crisp export & sharing */}
      <div
        aria-hidden="true"
        className="fixed left-[-9999px] top-0 pointer-events-none"
      >
        <div
          ref={pdfSheetRef}
          style={{
            width: '794px',
            padding: '22px 26px',
            backgroundColor: '#FFFFFF',
            color: '#0F172A',
            fontFamily: '"Be Vietnam Pro", system-ui, -apple-system, sans-serif',
            boxSizing: 'border-box',
          }}
        >
          {/* Header */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '5px',
              paddingBottom: '10px',
              marginBottom: '12px',
              borderBottom: '1.5px solid #64748B',
            }}
          >
            <div
              style={{
                fontSize: '17px',
                fontWeight: 700,
                color: '#1E3A5F',
                lineHeight: 1.35,
                letterSpacing: '0.01em',
                whiteSpace: 'nowrap',
              }}
            >
              BẢNG MỤC TIÊU &amp; THỰC HIỆN NĂM {selectedYear} – PN TÂN PHÚ
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '12px',
                fontSize: '10.5px',
                color: '#475569',
                lineHeight: 1.5,
              }}
            >
              <span style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
                {sampledMonthsLabel}
              </span>
              <span style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
                Ngày xuất: {formatDateVN(new Date())}
              </span>
            </div>
          </div>

          {/* Section 1: Targets Table */}
          <div
            style={{
              fontSize: '11.5px',
              fontWeight: 700,
              color: '#1E3A5F',
              marginBottom: '6px',
              lineHeight: 1.4,
            }}
          >
            1. Cài đặt Mục tiêu Năm &amp; Tháng ({TARGET_METRICS.length} hạng mục)
          </div>
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              fontSize: '11px',
              lineHeight: 1.4,
              marginBottom: '14px',
            }}
          >
            <thead>
              <tr style={{ backgroundColor: '#F1F5F9', color: '#1E293B' }}>
                <th
                  style={{
                    width: '40px',
                    padding: '6px 6px',
                    textAlign: 'center',
                    fontWeight: 700,
                    border: '1px solid #CBD5E1',
                  }}
                >
                  STT
                </th>
                <th
                  style={{
                    padding: '6px 10px',
                    textAlign: 'left',
                    fontWeight: 700,
                    border: '1px solid #CBD5E1',
                  }}
                >
                  Chỉ số ({TARGET_METRICS.length} hạng mục)
                </th>
                <th
                  style={{
                    width: '165px',
                    padding: '6px 8px',
                    textAlign: 'left',
                    fontWeight: 700,
                    border: '1px solid #CBD5E1',
                  }}
                >
                  Cách tính
                </th>
                <th
                  style={{
                    width: '96px',
                    padding: '6px 6px',
                    textAlign: 'center',
                    fontWeight: 700,
                    backgroundColor: '#FDF3E3',
                    color: '#8C5319',
                    border: '1px solid #CBD5E1',
                  }}
                >
                  Mục tiêu Năm
                </th>
                <th
                  style={{
                    width: '116px',
                    padding: '6px 6px',
                    textAlign: 'center',
                    fontWeight: 700,
                    backgroundColor: '#F1F5F9',
                    color: '#334155',
                    border: '1px solid #CBD5E1',
                  }}
                >
                  So với {prevYear}
                </th>
                <th
                  style={{
                    width: '96px',
                    padding: '6px 6px',
                    textAlign: 'center',
                    fontWeight: 700,
                    backgroundColor: '#E8F0FE',
                    color: '#1E3A8A',
                    border: '1px solid #CBD5E1',
                  }}
                >
                  Mục tiêu Tháng
                </th>
              </tr>
            </thead>
            <tbody>
              {TARGET_METRICS.map((metric, idx) => {
                const pair = draft.items[metric.key] ?? { annual: 0, monthly: 0 };
                const prevActual = prevActualMap.get(metric.key) ?? 0;
                const prevAnnualTarget = targets[prevYear]?.items?.[metric.key]?.annual ?? 0;
                const vsPrev = getPrevYearComparison(pair.annual, prevAnnualTarget);
                const kindLabel =
                  metric.kind === 'growth'
                    ? 'Tăng thêm trong kỳ'
                    : metric.kind === 'count'
                    ? 'Tổng người hiện có'
                    : 'TB người dự / tuần';
                return (
                  <tr
                    key={metric.key}
                    style={{
                      backgroundColor: idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF',
                    }}
                  >
                    <td
                      style={{
                        padding: '5px 6px',
                        textAlign: 'center',
                        color: '#64748B',
                        fontWeight: 500,
                        border: '1px solid #CBD5E1',
                      }}
                    >
                      {idx + 1}
                    </td>
                    <td
                      style={{
                        padding: '5px 10px',
                        fontWeight: 600,
                        color: '#0F172A',
                        border: '1px solid #CBD5E1',
                      }}
                    >
                      {metric.label}
                    </td>
                    <td
                      style={{
                        padding: '5px 8px',
                        fontSize: '10px',
                        color: '#475569',
                        border: '1px solid #CBD5E1',
                      }}
                    >
                      {kindLabel}
                    </td>
                    <td
                      style={{
                        padding: '5px 6px',
                        textAlign: 'center',
                        fontWeight: 700,
                        fontSize: '11.5px',
                        color: '#8C5319',
                        backgroundColor: '#FDF3E366',
                        border: '1px solid #CBD5E1',
                      }}
                    >
                      {fmtTargetNum(pair.annual)}
                    </td>
                    <td
                      style={{
                        padding: '4px 6px',
                        textAlign: 'center',
                        border: '1px solid #CBD5E1',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <div style={{ fontSize: '9px', color: '#64748B', lineHeight: 1.25 }}>
                        MT {prevYear}: {prevAnnualTarget > 0 ? fmtTargetNum(prevAnnualTarget) : '—'}
                      </div>
                      <div
                        style={{
                          fontWeight: 600,
                          fontSize: '10.5px',
                          color: vsPrev.pdfColor,
                          lineHeight: 1.25,
                        }}
                      >
                        {vsPrev.label}
                      </div>
                    </td>
                    <td
                      style={{
                        padding: '5px 6px',
                        textAlign: 'center',
                        fontWeight: 700,
                        fontSize: '11.5px',
                        color: '#1E3A8A',
                        backgroundColor: '#E8F0FE66',
                        border: '1px solid #CBD5E1',
                      }}
                    >
                      {fmtTargetNum(pair.monthly)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* Section 2: Per-Group Targets Table */}
          <div
            style={{
              fontSize: '11.5px',
              fontWeight: 700,
              color: '#1E3A5F',
              marginBottom: '6px',
              lineHeight: 1.4,
            }}
          >
            2. Mục tiêu theo từng Tổ ({groupPeriodLabel} {selectedYear})
          </div>
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              fontSize: '10px',
              lineHeight: 1.35,
            }}
          >
            <thead>
              <tr style={{ backgroundColor: '#F1F5F9', color: '#1E293B' }}>
                <th style={{ padding: '5px 8px', textAlign: 'left', fontWeight: 700, border: '1px solid #CBD5E1' }}>
                  Hạng mục
                </th>
                <th style={{ width: '68px', padding: '5px 4px', textAlign: 'center', fontWeight: 700, backgroundColor: '#E2ECE5', color: '#1E3A5F', border: '1px solid #CBD5E1' }}>
                  Tổng Tổ
                </th>
                {activeGroups.map((g) => (
                  <th key={g} style={{ padding: '5px 4px', textAlign: 'center', fontWeight: 700, border: '1px solid #CBD5E1', whiteSpace: 'nowrap' }}>
                    {g}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {TARGET_METRICS.map((metric, idx) => {
                const groupSum = getGroupSum(draft, metric.key, groupPeriod);
                return (
                  <tr
                    key={metric.key}
                    style={{ backgroundColor: idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF' }}
                  >
                    <td style={{ padding: '4.5px 8px', fontWeight: 600, color: '#0F172A', border: '1px solid #CBD5E1' }}>
                      {idx + 1}. {metric.label}
                    </td>
                    <td style={{ padding: '4.5px 4px', textAlign: 'center', fontWeight: 700, color: '#047857', backgroundColor: '#E2ECE544', border: '1px solid #CBD5E1' }}>
                      {groupSum}
                    </td>
                    {activeGroups.map((g) => (
                      <td key={g} style={{ padding: '4.5px 4px', textAlign: 'center', color: '#1E293B', border: '1px solid #CBD5E1' }}>
                        {getGroupVal(draft, g, metric.key, groupPeriod)}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* Footer Note */}
          <div
            style={{
              marginTop: '12px',
              paddingTop: '8px',
              borderTop: '1px solid #CBD5E1',
              fontSize: '9.5px',
              color: '#64748B',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              lineHeight: 1.5,
            }}
          >
            <span style={{ whiteSpace: 'nowrap' }}>{workspaceLabel}</span>
            <span style={{ whiteSpace: 'nowrap' }}>Trang 1/1</span>
          </div>
        </div>

        {/* Dedicated A4 portrait PDF sheet for Mục tiêu tổ */}
        <div
          ref={pdfGroupSheetRef}
          style={{
            width: '794px',
            padding: '22px 26px',
            backgroundColor: '#FFFFFF',
            color: '#0F172A',
            fontFamily: '"Be Vietnam Pro", system-ui, -apple-system, sans-serif',
            boxSizing: 'border-box',
            marginTop: '24px',
          }}
        >
          {/* Header */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '5px',
              borderBottom: '2px solid #4F6D5A',
              paddingBottom: '12px',
              marginBottom: '14px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
              <div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: '#143220', lineHeight: 1.3 }}>
                  BẢNG MỤC TIÊU THEO TỪNG TỔ — NĂM {selectedYear}
                </div>
                <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '3px', lineHeight: 1.4 }}>
                  {workspaceLabel} · Kỳ hiển thị: <strong>{groupPeriodLabel} {selectedYear}</strong> · Gồm {activeGroups.length} tổ
                </div>
              </div>
              <div style={{ fontSize: '10.5px', color: '#64748B', textAlign: 'right', whiteSpace: 'nowrap' }}>
                <div>Ngày xuất: {new Date().toLocaleDateString('vi-VN')}</div>
                <div style={{ fontWeight: 600, color: '#4F6D5A', marginTop: '2px' }}>A4 Dọc</div>
              </div>
            </div>
          </div>

          {/* Group Targets Matrix Table */}
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              fontSize: '10.5px',
              lineHeight: 1.4,
            }}
          >
            <thead>
              <tr style={{ backgroundColor: '#1E3A5F', color: '#FFFFFF' }}>
                <th style={{ padding: '7px 9px', textAlign: 'left', fontWeight: 700, border: '1px solid #1E3A5F' }}>
                  Hạng mục ({TARGET_METRICS.length} chỉ số)
                </th>
                <th style={{ width: '74px', padding: '7px 5px', textAlign: 'center', fontWeight: 700, backgroundColor: '#152A46', border: '1px solid #1E3A5F' }}>
                  Tổng Tổ
                </th>
                {activeGroups.map((g) => (
                  <th key={g} style={{ padding: '7px 5px', textAlign: 'center', fontWeight: 700, border: '1px solid #1E3A5F', whiteSpace: 'nowrap' }}>
                    {g}
                  </th>
                ))}
                <th style={{ width: '74px', padding: '7px 5px', textAlign: 'center', fontWeight: 700, backgroundColor: '#395142', border: '1px solid #1E3A5F' }}>
                  MT Tổng
                </th>
              </tr>
            </thead>
            <tbody>
              {TARGET_METRICS.map((metric, idx) => {
                const groupSum = getGroupSum(draft, metric.key, groupPeriod);
                const topTotal = Math.round(draft.items[metric.key]?.[groupPeriod] ?? 0);
                const diff = groupSum - topTotal;
                return (
                  <tr
                    key={metric.key}
                    style={{ backgroundColor: idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF' }}
                  >
                    <td style={{ padding: '6px 9px', fontWeight: 600, color: '#0F172A', border: '1px solid #CBD5E1' }}>
                      {idx + 1}. {metric.label}
                    </td>
                    <td style={{ padding: '6px 5px', textAlign: 'center', fontWeight: 700, color: '#047857', backgroundColor: '#E2ECE555', border: '1px solid #CBD5E1' }}>
                      {groupSum}
                    </td>
                    {activeGroups.map((g) => (
                      <td key={g} style={{ padding: '6px 5px', textAlign: 'center', color: '#1E293B', border: '1px solid #CBD5E1' }}>
                        {getGroupVal(draft, g, metric.key, groupPeriod)}
                      </td>
                    ))}
                    <td style={{ padding: '6px 5px', textAlign: 'center', fontWeight: 600, color: diff === 0 ? '#15803D' : '#B45309', border: '1px solid #CBD5E1', whiteSpace: 'nowrap' }}>
                      {topTotal}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* Footer Note */}
          <div
            style={{
              marginTop: '14px',
              paddingTop: '8px',
              borderTop: '1px solid #CBD5E1',
              fontSize: '9.5px',
              color: '#64748B',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              lineHeight: 1.5,
            }}
          >
            <span style={{ whiteSpace: 'nowrap' }}>{workspaceLabel} · Mục tiêu theo Tổ ({groupPeriodLabel} {selectedYear})</span>
            <span style={{ whiteSpace: 'nowrap' }}>Trang 1/1</span>
          </div>
        </div>
      </div>

      {/* Custom M3 Year Picker Modal (avoids Android dark native select popup) */}
      {yearPickerOpen && (
        <div
          className="print-hidden fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px] p-3 sm:p-4"
          onClick={() => setYearPickerOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Chọn năm cài đặt"
        >
          <div
            className="w-full max-w-xs rounded-3xl bg-m3-surface-low text-m3-on-surface shadow-xl border border-m3-outline-variant/50 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-b border-m3-outline-variant/40">
              <h2 className="text-sm font-bold text-m3-on-surface">
                Chọn năm cài đặt
              </h2>
              <button
                type="button"
                onClick={() => setYearPickerOpen(false)}
                aria-label="Đóng"
                className="h-8 w-8 inline-flex items-center justify-center rounded-full text-m3-on-variant hover:bg-m3-surface-high hover:text-m3-on-surface m3-transition shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-2.5 space-y-1">
              {getAvailableYears().map((y) => {
                const selected = y === selectedYear;
                return (
                  <button
                    key={y}
                    type="button"
                    onClick={() => {
                      onSelectYear(y);
                      setYearPickerOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-3 px-4 py-3 rounded-2xl text-left text-sm tabular-nums m3-transition ${
                      selected
                        ? 'bg-m3-primary-container text-m3-on-primary-container font-semibold'
                        : 'text-m3-on-surface hover:bg-m3-surface-high font-medium'
                    }`}
                  >
                    <span>Năm {y}</span>
                    <span
                      className={`w-4.5 h-4.5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                        selected
                          ? 'border-m3-primary bg-m3-primary'
                          : 'border-m3-outline-variant'
                      }`}
                    >
                      {selected && <span className="w-1.5 h-1.5 rounded-full bg-m3-on-primary" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
