import React, { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ANALYTICS_METRICS,
  AnalyticsMetricKey,
  AnalyticsSnapshot,
  DEFAULT_TREND_METRICS,
} from '../utils/statsAnalytics';

interface StatsChartsProps {
  snapshot: AnalyticsSnapshot;
  showCompare: boolean;
  selectedTrendKeys?: AnalyticsMetricKey[];
  onToggleTrendKey?: (key: AnalyticsMetricKey) => void;
  onResetTrendKeys?: () => void;
}

function formatSigned(n: number): string {
  return n > 0 ? `+${n}` : `${n}`;
}

export const StatsCharts: React.FC<StatsChartsProps> = ({
  snapshot,
  showCompare,
  selectedTrendKeys: controlledKeys,
  onToggleTrendKey,
  onResetTrendKeys,
}) => {
  const [localKeys, setLocalKeys] = useState<AnalyticsMetricKey[]>(DEFAULT_TREND_METRICS);
  const selectedTrendKeys = controlledKeys ?? localKeys;

  const toggleTrendKey = (key: AnalyticsMetricKey) => {
    if (onToggleTrendKey) {
      onToggleTrendKey(key);
      return;
    }
    setLocalKeys((prev) => {
      if (prev.includes(key)) {
        if (prev.length === 1) return prev;
        return prev.filter((k) => k !== key);
      }
      return [...prev, key];
    });
  };

  const resetTrendKeys = () => {
    if (onResetTrendKeys) {
      onResetTrendKeys();
      return;
    }
    setLocalKeys(DEFAULT_TREND_METRICS);
  };

  const hasTrendData = snapshot.trendData.some((pt) =>
    selectedTrendKeys.some((k) => {
      const val = pt[k];
      return val !== null && val > 0;
    })
  );

  const coreMeetings: { key: 'homeMeeting' | 'smallGroup' | 'lordsTable'; label: string; color: string }[] = [
    { key: 'homeMeeting', label: 'Tư gia', color: '#0891B2' },
    { key: 'smallGroup', label: 'Nhóm tổ', color: '#059669' },
    { key: 'lordsTable', label: 'Bàn-Chúa', color: '#1E3A5F' },
  ];

  const coreCompareData = snapshot.trendData.map((pt) => ({
    label: pt.label,
    fullLabel: pt.fullLabel,
    homeMeeting: pt.homeMeeting ?? 0,
    smallGroup: pt.smallGroup ?? 0,
    lordsTable: pt.lordsTable ?? 0,
    hasData: pt.homeMeeting !== null || pt.smallGroup !== null || pt.lordsTable !== null,
  }));

  const hasCoreCompareData = coreCompareData.some(
    (d) => d.homeMeeting > 0 || d.smallGroup > 0 || d.lordsTable > 0
  );

  const coreRows = coreMeetings.map((m) => ({
    ...m,
    row: snapshot.rows.find((r) => r.key === m.key),
  }));

  return (
    <div className="space-y-4">
      {/* Row 1: Chart 1 (BarChart) & Chart 3 (DonutChart) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Biểu đồ 1: So sánh Kỳ này vs Kỳ trước */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-3 sm:p-5 flex flex-col min-w-0">
          <div className="mb-2.5 sm:mb-3">
            <h3 className="text-[14px] sm:text-[15px] font-bold text-slate-900">
              1. So sánh {snapshot.periodLabel} {showCompare ? `vs ${snapshot.prevPeriodLabel}` : ''}
            </h3>
            <p className="text-[11.5px] sm:text-xs text-slate-500 mt-0.5">
              {showCompare
                ? 'Cột xanh đậm là kỳ hiện tại, cột xám nhạt là kỳ trước. Chạm vào cột để xem chênh lệch.'
                : 'Hiển thị số liệu thực tế của từng hạng mục trong kỳ đang chọn.'}
            </p>
          </div>

          <div className="w-full min-w-0 overflow-hidden">
            <ResponsiveContainer width="100%" height={260}>
              <BarChart
                data={snapshot.barData}
                margin={{ top: 8, right: 6, left: -22, bottom: 26 }}
                barGap={3}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fill: '#475569', fontSize: 10 }}
                  tickLine={false}
                  axisLine={{ stroke: '#CBD5E1' }}
                  interval={0}
                  angle={-30}
                  textAnchor="end"
                  height={56}
                />
                <YAxis
                  tick={{ fill: '#64748B', fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                  allowDecimals={false}
                  width={42}
                />
                <Tooltip
                  cursor={{ fill: '#F1F5F9' }}
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const datum = payload[0].payload as AnalyticsSnapshot['barData'][number];
                    const deltaColor =
                      datum.direction === 'up'
                        ? '#15803D'
                        : datum.direction === 'down'
                        ? '#DC2626'
                        : '#64748B';
                    const arrow =
                      datum.direction === 'up' ? '▲' : datum.direction === 'down' ? '▼' : '—';
                    return (
                      <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 shadow-lg text-xs">
                        <div className="font-bold text-slate-900 mb-1.5">{datum.fullName}</div>
                        <div className="space-y-1 tabular-nums">
                          <div className="flex items-center justify-between gap-4">
                            <span className="text-slate-600">{snapshot.periodLabel}:</span>
                            <span className="font-bold text-[#1E3A5F]">{datum.current}</span>
                          </div>
                          {showCompare && (
                            <>
                              <div className="flex items-center justify-between gap-4">
                                <span className="text-slate-500">{snapshot.prevPeriodLabel}:</span>
                                <span className="font-semibold text-slate-700">{datum.previous}</span>
                              </div>
                              <div
                                className="pt-1 mt-1 border-t border-slate-100 flex items-center justify-between gap-4 font-bold"
                                style={{ color: deltaColor }}
                              >
                                <span>Chênh lệch:</span>
                                <span>
                                  {arrow} {formatSigned(datum.diff)} ({formatSigned(datum.percent)}%)
                                </span>
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  }}
                />
                <Legend
                  verticalAlign="top"
                  height={28}
                  wrapperStyle={{ fontSize: '12px' }}
                />
                <Bar
                  dataKey="current"
                  name={snapshot.periodLabel}
                  fill="#1E3A5F"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={28}
                />
                {showCompare && (
                  <Bar
                    dataKey="previous"
                    name={snapshot.prevPeriodLabel}
                    fill="#CBD5E1"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Biểu đồ 3: Tỷ lệ đóng góp & Cơ cấu độ tuổi (DonutChart) */}
        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-3 sm:p-5 flex flex-col min-w-0">
          <div className="mb-2.5 sm:mb-3">
            <h3 className="text-[14px] sm:text-[15px] font-bold text-slate-900">
              3. Cơ cấu &amp; tỷ lệ đóng góp theo nhóm
            </h3>
            <p className="text-[11.5px] sm:text-xs text-slate-500 mt-0.5">
              {snapshot.pieBasis === 'attendance'
                ? 'Tính theo tổng lượt tham dự thực tế trong kỳ đang chọn (Sinh viên, TNDL, GDT, TLAO, TEEN).'
                : 'Kỳ này chưa có điểm danh — tạm hiển thị cơ cấu danh sách thành viên hiện tại.'}
            </p>
          </div>

          {snapshot.pieData.length === 0 ? (
            <div className="flex-1 min-h-[220px] flex items-center justify-center text-sm text-slate-400">
              Chưa có dữ liệu nhóm trong bộ lọc này.
            </div>
          ) : (
            <div className="flex-1 flex flex-col sm:flex-row xl:flex-col items-center gap-3 min-w-0">
              <div className="w-full min-w-0">
                <ResponsiveContainer width="100%" height={220}>
                  <PieChart>
                    <Pie
                      data={snapshot.pieData}
                      dataKey="value"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={78}
                      paddingAngle={2}
                      stroke="#FFFFFF"
                      strokeWidth={1.5}
                    >
                      {snapshot.pieData.map((entry) => (
                        <Cell key={entry.code} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const slice = payload[0].payload as AnalyticsSnapshot['pieData'][number];
                        return (
                          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-lg text-xs tabular-nums">
                            <div className="font-bold text-slate-900 mb-1">Nhóm {slice.label}</div>
                            <div className="text-slate-700">
                              {snapshot.pieBasis === 'attendance' ? 'Lượt tham dự' : 'Số thành viên'}:{' '}
                              <span className="font-bold text-[#1E3A5F]">{slice.value}</span> ({slice.percent}%)
                            </div>
                            <div className="text-slate-500 mt-0.5">
                              Tổng danh sách nhóm: {slice.memberCount} người
                            </div>
                          </div>
                        );
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="w-full grid grid-cols-2 gap-x-2.5 sm:gap-x-4 gap-y-1.5 text-[11px] sm:text-xs pt-2 border-t border-slate-100">
                {snapshot.pieData.map((s) => (
                  <div key={s.code} className="flex items-center justify-between gap-1.5 min-w-0">
                    <span className="inline-flex items-center gap-1.5 text-slate-700 truncate min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: s.color }}
                        aria-hidden="true"
                      />
                      <span className="font-medium truncate">{s.label}</span>
                    </span>
                    <span className="tabular-nums text-slate-600 shrink-0">
                      <strong className="text-slate-900">{s.percent}%</strong>{' '}
                      <span className="text-slate-400">({s.value})</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Row 2: Chart 2 (Xu hướng tham dự theo thời gian — AreaChart) */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-5 min-w-0">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 sm:gap-3 mb-2.5 sm:mb-3">
          <div>
            <h3 className="text-[14px] sm:text-[15px] font-bold text-slate-900">
              2. Xu hướng tham dự theo thời gian
            </h3>
            <p className="text-[11.5px] sm:text-xs text-slate-500 mt-0.5">
              {snapshot.trendSubtitle} · Chọn hạng mục bên dưới để bật/tắt đường biểu diễn.
            </p>
          </div>
          <button
            type="button"
            onClick={resetTrendKeys}
            className="self-start lg:self-auto text-xs font-medium text-[#1E3A5F] hover:underline whitespace-nowrap"
          >
            Đặt lại mặc định
          </button>
        </div>

        {/* Toggle series buttons */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-2 mb-2 sm:flex-wrap">
          {ANALYTICS_METRICS.map((m) => {
            const active = selectedTrendKeys.includes(m.key);
            return (
              <button
                key={m.key}
                type="button"
                onClick={() => toggleTrendKey(m.key)}
                className={`min-h-[32px] px-2.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-xs shrink-0"
                  style={{ backgroundColor: m.color }}
                  aria-hidden="true"
                />
                <span>{m.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {!hasTrendData ? (
          <div className="h-[220px] flex items-center justify-center text-sm text-slate-400 border border-dashed border-slate-200 rounded-lg">
            Chưa có số liệu điểm danh cho các hạng mục đã chọn trong giai đoạn này.
          </div>
        ) : (
          <div className="w-full min-w-0 overflow-hidden">
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart
                data={snapshot.trendData}
                margin={{ top: 10, right: 8, left: -22, bottom: snapshot.trendData.length > 5 ? 18 : 6 }}
              >
                <defs>
                  {ANALYTICS_METRICS.map((m) => (
                    <linearGradient key={m.key} id={`grad-${m.key}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={m.color} stopOpacity={0.18} />
                      <stop offset="95%" stopColor={m.color} stopOpacity={0.01} />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#475569', fontSize: 10.5 }}
                  tickLine={false}
                  axisLine={{ stroke: '#CBD5E1' }}
                  interval={snapshot.trendData.length > 8 ? 'preserveStartEnd' : 0}
                  angle={snapshot.trendData.length > 5 ? -25 : 0}
                  textAnchor={snapshot.trendData.length > 5 ? 'end' : 'middle'}
                  height={snapshot.trendData.length > 5 ? 42 : 28}
                />
                <YAxis
                  tick={{ fill: '#64748B', fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                  allowDecimals={false}
                  width={42}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const pt = payload[0].payload as AnalyticsSnapshot['trendData'][number];
                    return (
                      <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 shadow-lg text-xs">
                        <div className="font-bold text-slate-900 mb-1.5">{pt.fullLabel}</div>
                        <div className="space-y-1 tabular-nums">
                          {selectedTrendKeys.map((k) => {
                            const def = ANALYTICS_METRICS.find((x) => x.key === k);
                            if (!def) return null;
                            const val = pt[k];
                            return (
                              <div key={k} className="flex items-center justify-between gap-4">
                                <span className="inline-flex items-center gap-1.5 text-slate-600">
                                  <span
                                    className="w-2 h-2 rounded-xs"
                                    style={{ backgroundColor: def.color }}
                                  />
                                  <span>{def.label}:</span>
                                </span>
                                <span className="font-bold text-slate-900">
                                  {val === null ? '—' : val}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
                {selectedTrendKeys.map((k) => {
                  const def = ANALYTICS_METRICS.find((x) => x.key === k);
                  if (!def) return null;
                  return (
                    <Area
                      key={k}
                      type="monotone"
                      dataKey={k}
                      name={def.shortLabel}
                      stroke={def.color}
                      strokeWidth={2.2}
                      fill={`url(#grad-${k})`}
                      dot={{ r: 3.5, strokeWidth: 1.5, fill: '#FFFFFF' }}
                      activeDot={{ r: 5 }}
                      connectNulls={false}
                    />
                  );
                })}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
      {/* Row 3: Chart 4 (So sánh Tư gia, Nhóm tổ & Bàn-Chúa — BarChart nhóm) */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-5 min-w-0">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 mb-3">
          <div>
            <h3 className="text-[14px] sm:text-[15px] font-bold text-slate-900">
              4. So sánh Tư gia, Nhóm tổ &amp; Bàn-Chúa
            </h3>
            <p className="text-[11.5px] sm:text-xs text-slate-500 mt-0.5">
              {snapshot.trendSubtitle} · Đặt 3 buổi nhóm nòng cốt cạnh nhau để dễ theo dõi chênh lệch &amp; tỷ lệ duy trì.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2 sm:gap-2.5 shrink-0">
            {coreRows.map(({ key, label, color, row }) => {
              const delta = row?.delta;
              const deltaColor =
                delta?.direction === 'up'
                  ? 'text-emerald-700'
                  : delta?.direction === 'down'
                  ? 'text-red-600'
                  : 'text-slate-500';
              const arrow =
                delta?.direction === 'up' ? '▲' : delta?.direction === 'down' ? '▼' : '—';
              return (
                <div
                  key={key}
                  className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-slate-50/70 min-w-[92px]"
                >
                  <div className="flex items-center gap-1.5 text-[10.5px] font-medium text-slate-600 whitespace-nowrap">
                    <span
                      className="w-2 h-2 rounded-xs shrink-0"
                      style={{ backgroundColor: color }}
                      aria-hidden="true"
                    />
                    <span>{label}</span>
                  </div>
                  <div className="flex items-baseline justify-between gap-1.5 mt-0.5 tabular-nums">
                    <span className="text-sm sm:text-base font-bold text-slate-900">
                      {row?.currentValue ?? 0}
                    </span>
                    {showCompare && delta && (
                      <span className={`text-[10px] font-semibold whitespace-nowrap ${deltaColor}`}>
                        {arrow} {delta.direction === 'flat' ? '0%' : `${formatSigned(delta.percent)}%`}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {!hasCoreCompareData ? (
          <div className="h-[220px] flex items-center justify-center text-sm text-slate-400 border border-dashed border-slate-200 rounded-lg">
            Chưa có số liệu Tư gia, Nhóm tổ hoặc Bàn-Chúa trong giai đoạn này.
          </div>
        ) : (
          <div className="w-full min-w-0 overflow-hidden">
            <ResponsiveContainer width="100%" height={260}>
              <BarChart
                data={coreCompareData}
                margin={{ top: 10, right: 8, left: -22, bottom: coreCompareData.length > 5 ? 18 : 6 }}
                barGap={3}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#475569', fontSize: 10.5 }}
                  tickLine={false}
                  axisLine={{ stroke: '#CBD5E1' }}
                  interval={coreCompareData.length > 8 ? 'preserveStartEnd' : 0}
                  angle={coreCompareData.length > 5 ? -25 : 0}
                  textAnchor={coreCompareData.length > 5 ? 'end' : 'middle'}
                  height={coreCompareData.length > 5 ? 42 : 28}
                />
                <YAxis
                  tick={{ fill: '#64748B', fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                  allowDecimals={false}
                  width={42}
                />
                <Tooltip
                  cursor={{ fill: '#F1F5F9' }}
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const pt = payload[0].payload as (typeof coreCompareData)[number];
                    const base = pt.lordsTable;
                    return (
                      <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 shadow-lg text-xs">
                        <div className="font-bold text-slate-900 mb-1.5">{pt.fullLabel}</div>
                        <div className="space-y-1 tabular-nums">
                          {coreMeetings.map((m) => {
                            const val = pt[m.key];
                            const ratio =
                              m.key !== 'lordsTable' && base > 0
                                ? Math.round((val / base) * 100)
                                : null;
                            return (
                              <div key={m.key} className="flex items-center justify-between gap-4">
                                <span className="inline-flex items-center gap-1.5 text-slate-600">
                                  <span
                                    className="w-2 h-2 rounded-xs shrink-0"
                                    style={{ backgroundColor: m.color }}
                                  />
                                  <span>{m.label}:</span>
                                </span>
                                <span className="font-bold text-slate-900">
                                  {val}
                                  {ratio !== null && (
                                    <span className="ml-1 font-normal text-[10.5px] text-slate-500">
                                      ({ratio}% Bàn-Chúa)
                                    </span>
                                  )}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
                {coreMeetings.map((m) => (
                  <Bar
                    key={m.key}
                    dataKey={m.key}
                    name={m.label}
                    fill={m.color}
                    radius={[3, 3, 0, 0]}
                    maxBarSize={26}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
};

interface StatsChartsPdfSheetProps {
  snapshot: AnalyticsSnapshot;
  showCompare: boolean;
  selectedTrendKeys: AnalyticsMetricKey[];
}

/**
 * Fixed-width A4 Landscape chart sheet rendered with animations disabled
 * so html-to-image captures crisp, complete SVG charts even from mobile screens.
 */
export const StatsChartsPdfSheet: React.FC<StatsChartsPdfSheetProps> = ({
  snapshot,
  showCompare,
  selectedTrendKeys,
}) => {
  const hasTrendData = snapshot.trendData.some((pt) =>
    selectedTrendKeys.some((k) => {
      const val = pt[k];
      return val !== null && val > 0;
    })
  );

  const chartFontFamily = '"Be Vietnam Pro", "Segoe UI", Arial, sans-serif';
  const angleTrendX = snapshot.trendData.length > 5;

  const coreMeetings: { key: 'homeMeeting' | 'smallGroup' | 'lordsTable'; label: string; color: string }[] = [
    { key: 'homeMeeting', label: 'Tư gia', color: '#0891B2' },
    { key: 'smallGroup', label: 'Nhóm tổ', color: '#059669' },
    { key: 'lordsTable', label: 'Bàn-Chúa', color: '#1E3A5F' },
  ];

  const coreCompareData = snapshot.trendData.map((pt) => ({
    label: pt.label,
    homeMeeting: pt.homeMeeting ?? 0,
    smallGroup: pt.smallGroup ?? 0,
    lordsTable: pt.lordsTable ?? 0,
  }));

  const hasCoreCompareData = coreCompareData.some(
    (d) => d.homeMeeting > 0 || d.smallGroup > 0 || d.lordsTable > 0
  );

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '574px 574px',
        gap: '10px 12px',
        width: '1160px',
        alignItems: 'stretch',
        fontFamily: chartFontFamily,
        letterSpacing: '0px',
        lineHeight: 1.3,
        boxSizing: 'border-box',
        breakInside: 'avoid',
        pageBreakInside: 'avoid',
      }}
    >
      {/* Biểu đồ 1: BarChart (So sánh kỳ này vs kỳ trước) */}
      <div
        style={{
          boxSizing: 'border-box',
          border: '1px solid #CBD5E1',
          borderRadius: '8px',
          padding: '8px 12px',
          backgroundColor: '#FFFFFF',
          breakInside: 'avoid',
          pageBreakInside: 'avoid',
        }}
      >
        <div style={{ fontSize: '11px', fontWeight: 700, color: '#0F172A', lineHeight: 1.3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          1. So sánh {snapshot.periodLabel} {showCompare ? `vs ${snapshot.prevPeriodLabel}` : ''}
        </div>
        <div style={{ fontSize: '9px', color: '#64748B', marginTop: '1px', marginBottom: '3px', lineHeight: 1.25, whiteSpace: 'nowrap' }}>
          {showCompare ? 'Xanh đậm: kỳ hiện tại · Xám nhạt: kỳ trước' : 'Số liệu thực tế theo hạng mục'}
        </div>

        <BarChart
          width={548}
          height={146}
          data={snapshot.barData}
          margin={{ top: 14, right: 6, left: -24, bottom: 26 }}
          barGap={2}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
          <XAxis
            dataKey="name"
            tick={{ fill: '#334155', fontSize: 8.5, fontFamily: chartFontFamily }}
            tickLine={false}
            axisLine={{ stroke: '#CBD5E1' }}
            interval={0}
            angle={-24}
            textAnchor="end"
            height={38}
          />
          <YAxis
            width={36}
            tick={{ fill: '#64748B', fontSize: 8.5, fontFamily: chartFontFamily }}
            tickLine={false}
            axisLine={false}
            allowDecimals={false}
          />
          <Legend
            verticalAlign="top"
            height={18}
            wrapperStyle={{ fontSize: '9px', fontFamily: chartFontFamily, lineHeight: '12px' }}
          />
          <Bar
            dataKey="current"
            name={snapshot.periodLabel}
            fill="#1E3A5F"
            radius={[2, 2, 0, 0]}
            maxBarSize={20}
            isAnimationActive={false}
          >
            <LabelList
              dataKey="current"
              position="top"
              style={{ fill: '#1E3A5F', fontSize: '7.5px', fontWeight: 700, fontFamily: chartFontFamily }}
            />
          </Bar>
          {showCompare && (
            <Bar
              dataKey="previous"
              name={snapshot.prevPeriodLabel}
              fill="#CBD5E1"
              radius={[2, 2, 0, 0]}
              maxBarSize={20}
              isAnimationActive={false}
            >
              <LabelList
                dataKey="previous"
                position="top"
                style={{ fill: '#64748B', fontSize: '7px', fontFamily: chartFontFamily }}
              />
            </Bar>
          )}
        </BarChart>
      </div>

      {/* Biểu đồ 3: DonutChart (side-by-side layout for crisp 1-page height) */}
      <div
        style={{
          boxSizing: 'border-box',
          border: '1px solid #CBD5E1',
          borderRadius: '8px',
          padding: '8px 12px',
          backgroundColor: '#FFFFFF',
          display: 'flex',
          flexDirection: 'column',
          breakInside: 'avoid',
          pageBreakInside: 'avoid',
        }}
      >
        <div style={{ fontSize: '11px', fontWeight: 700, color: '#0F172A', lineHeight: 1.3, whiteSpace: 'nowrap' }}>
          3. Cơ cấu đóng góp theo nhóm
        </div>
        <div style={{ fontSize: '9px', color: '#64748B', marginTop: '1px', marginBottom: '3px', lineHeight: 1.25, whiteSpace: 'nowrap' }}>
          {snapshot.pieBasis === 'attendance' ? 'Theo tổng lượt tham dự (Sinh viên, TNDL, GDT, TLAO, TEEN)' : 'Theo danh sách thành viên hiện tại'}
        </div>

        {snapshot.pieData.length === 0 ? (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94A3B8', fontSize: '10px', height: '146px' }}>
            Chưa có dữ liệu nhóm.
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flex: 1, height: '146px' }}>
            <PieChart width={150} height={144}>
              <Pie
                data={snapshot.pieData}
                dataKey="value"
                nameKey="label"
                cx="50%"
                cy="50%"
                innerRadius={38}
                outerRadius={64}
                paddingAngle={2}
                stroke="#FFFFFF"
                strokeWidth={1.5}
                isAnimationActive={false}
              >
                {snapshot.pieData.map((entry) => (
                  <Cell key={entry.code} fill={entry.color} />
                ))}
              </Pie>
            </PieChart>

            <div
              style={{
                flex: 1,
                minWidth: 0,
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                columnGap: '16px',
                rowGap: '7px',
                fontSize: '10px',
                lineHeight: 1.3,
              }}
            >
              {snapshot.pieData.map((s) => (
                <div
                  key={s.code}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', whiteSpace: 'nowrap' }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', color: '#334155', whiteSpace: 'nowrap', flexShrink: 0 }}>
                    <span
                      style={{
                        width: '8px',
                        height: '8px',
                        borderRadius: '2px',
                        backgroundColor: s.color,
                        display: 'inline-block',
                        flexShrink: 0,
                      }}
                    />
                    <span style={{ fontWeight: 600 }}>{s.label}</span>
                  </span>
                  <span style={{ color: '#475569', whiteSpace: 'nowrap', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
                    <span style={{ color: '#0F172A', fontWeight: 700 }}>{s.percent}%</span> ({s.value})
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Biểu đồ 2: AreaChart */}
      <div
        style={{
          boxSizing: 'border-box',
          border: '1px solid #CBD5E1',
          borderRadius: '8px',
          padding: '8px 12px',
          backgroundColor: '#FFFFFF',
          breakInside: 'avoid',
          pageBreakInside: 'avoid',
        }}
      >
        <div style={{ fontSize: '11px', fontWeight: 700, color: '#0F172A', lineHeight: 1.3, whiteSpace: 'nowrap' }}>
          2. Xu hướng tham dự theo thời gian
        </div>
        <div style={{ fontSize: '9px', color: '#64748B', marginTop: '1px', marginBottom: '3px', lineHeight: 1.25, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {snapshot.trendSubtitle}
        </div>

        {!hasTrendData ? (
          <div style={{ height: '146px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94A3B8', fontSize: '10px' }}>
            Chưa có số liệu điểm danh giai đoạn này.
          </div>
        ) : (
          <AreaChart
            width={548}
            height={146}
            data={snapshot.trendData}
            margin={{ top: 10, right: 12, left: -24, bottom: angleTrendX ? 12 : 4 }}
          >
            <defs>
              {ANALYTICS_METRICS.map((m) => (
                <linearGradient key={m.key} id={`pdf-grad-${m.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={m.color} stopOpacity={0.18} />
                  <stop offset="95%" stopColor={m.color} stopOpacity={0.01} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fill: '#334155', fontSize: 8.5, fontFamily: chartFontFamily }}
              tickLine={false}
              axisLine={{ stroke: '#CBD5E1' }}
              interval={0}
              angle={angleTrendX ? -24 : 0}
              textAnchor={angleTrendX ? 'end' : 'middle'}
              height={angleTrendX ? 30 : 20}
            />
            <YAxis
              width={36}
              tick={{ fill: '#64748B', fontSize: 8.5, fontFamily: chartFontFamily }}
              tickLine={false}
              axisLine={false}
              allowDecimals={false}
            />
            <Legend wrapperStyle={{ fontSize: '9px', fontFamily: chartFontFamily, paddingTop: '2px', lineHeight: '12px' }} />
            {selectedTrendKeys.map((k) => {
              const def = ANALYTICS_METRICS.find((x) => x.key === k);
              if (!def) return null;
              return (
                <Area
                  key={k}
                  type="monotone"
                  dataKey={k}
                  name={def.shortLabel}
                  stroke={def.color}
                  strokeWidth={2}
                  fill={`url(#pdf-grad-${k})`}
                  dot={{ r: 2.5, strokeWidth: 1.2, fill: '#FFFFFF' }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              );
            })}
          </AreaChart>
        )}
      </div>

      {/* Biểu đồ 4: BarChart so sánh Tư gia, Nhóm tổ & Bàn-Chúa */}
      <div
        style={{
          boxSizing: 'border-box',
          border: '1px solid #CBD5E1',
          borderRadius: '8px',
          padding: '8px 12px',
          backgroundColor: '#FFFFFF',
          breakInside: 'avoid',
          pageBreakInside: 'avoid',
        }}
      >
        <div style={{ fontSize: '11px', fontWeight: 700, color: '#0F172A', lineHeight: 1.3, whiteSpace: 'nowrap' }}>
          4. So sánh Tư gia, Nhóm tổ &amp; Bàn-Chúa
        </div>
        <div style={{ fontSize: '9px', color: '#64748B', marginTop: '1px', marginBottom: '3px', lineHeight: 1.25, whiteSpace: 'nowrap' }}>
          {snapshot.trendSubtitle} · Đặt 3 buổi nhóm nòng cốt cạnh nhau
        </div>

        {!hasCoreCompareData ? (
          <div style={{ height: '146px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94A3B8', fontSize: '10px' }}>
            Chưa có số liệu 3 buổi nhóm giai đoạn này.
          </div>
        ) : (
          <BarChart
            width={548}
            height={146}
            data={coreCompareData}
            margin={{ top: 14, right: 8, left: -24, bottom: angleTrendX ? 12 : 4 }}
            barGap={2}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fill: '#334155', fontSize: 8.5, fontFamily: chartFontFamily }}
              tickLine={false}
              axisLine={{ stroke: '#CBD5E1' }}
              interval={0}
              angle={angleTrendX ? -24 : 0}
              textAnchor={angleTrendX ? 'end' : 'middle'}
              height={angleTrendX ? 30 : 20}
            />
            <YAxis
              width={36}
              tick={{ fill: '#64748B', fontSize: 8.5, fontFamily: chartFontFamily }}
              tickLine={false}
              axisLine={false}
              allowDecimals={false}
            />
            <Legend wrapperStyle={{ fontSize: '9px', fontFamily: chartFontFamily, paddingTop: '2px', lineHeight: '12px' }} />
            {coreMeetings.map((m) => (
              <Bar
                key={m.key}
                dataKey={m.key}
                name={m.label}
                fill={m.color}
                radius={[2, 2, 0, 0]}
                maxBarSize={20}
                isAnimationActive={false}
              >
                <LabelList
                  dataKey={m.key}
                  position="top"
                  style={{ fill: m.color, fontSize: '7.5px', fontWeight: 700, fontFamily: chartFontFamily }}
                />
              </Bar>
            ))}
          </BarChart>
        )}
      </div>
    </div>
  );
};
