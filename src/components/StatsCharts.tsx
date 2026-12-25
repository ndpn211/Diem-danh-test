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
  ReferenceLine,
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
  const rounded = Math.round(n * 10) / 10;
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

function getDeltaVsPrev(value: number, prevAvg: number): {
  diff: number;
  percent: number;
  direction: 'up' | 'down' | 'flat';
} {
  const diff = Math.round((value - prevAvg) * 10) / 10;
  if (diff === 0) return { diff: 0, percent: 0, direction: 'flat' };
  const percent = prevAvg === 0 ? 100 : Math.round((diff / prevAvg) * 100);
  return { diff, percent, direction: diff > 0 ? 'up' : 'down' };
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

  const coreMeetings: {
    key: 'homeMeeting' | 'smallGroup' | 'lordsTable';
    label: string;
    fullTitle: string;
    color: string;
    softBg: string;
  }[] = [
    {
      key: 'homeMeeting',
      label: 'Tư gia',
      fullTitle: 'Nhóm Tư gia',
      color: '#0891B2',
      softBg: 'bg-cyan-50/70 dark:bg-cyan-950/35',
    },
    {
      key: 'smallGroup',
      label: 'Nhóm tổ',
      fullTitle: 'Nhóm Tổ nhỏ',
      color: '#4F6D5A',
      softBg: 'bg-m3-primary-container/50',
    },
    {
      key: 'lordsTable',
      label: 'Bàn-Chúa',
      fullTitle: 'Nhóm Bàn-Chúa',
      color: '#7C624C',
      softBg: 'bg-m3-secondary-container/70',
    },
  ];

  const coreCompare = snapshot.coreMeetingsCompare;

  return (
    <div className="space-y-4">
      {/* Row 1: Chart 1 (BarChart) & Chart 3 (DonutChart) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Biểu đồ 1: So sánh Kỳ này vs Kỳ trước */}
        <div className="xl:col-span-7 bg-m3-surface-low rounded-2xl p-4 sm:p-5 flex flex-col min-w-0 m3-transition">
          <div className="mb-3">
            <h3 className="text-sm sm:text-[0.9375rem] font-bold text-m3-on-surface">
              2. So sánh {snapshot.periodLabel} {showCompare ? `vs ${snapshot.prevPeriodLabel}` : ''}
            </h3>
            <p className="text-[0.65rem] sm:text-xs text-m3-on-variant mt-0.5">
              {showCompare
                ? 'Cột xanh rêu là kỳ hiện tại, cột nhạt là kỳ trước. Chạm vào cột để xem chênh lệch.'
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
                <CartesianGrid strokeDasharray="3 3" stroke="var(--m3-outline-variant)" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fill: 'var(--m3-on-surface-variant)', fontSize: 10 }}
                  tickLine={false}
                  axisLine={{ stroke: 'var(--m3-outline-variant)' }}
                  interval={0}
                  angle={-30}
                  textAnchor="end"
                  height={56}
                />
                <YAxis
                  tick={{ fill: 'var(--m3-on-surface-variant)', fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                  allowDecimals={false}
                  width={42}
                />
                <Tooltip
                  cursor={{ fill: 'var(--m3-surface-high)', opacity: 0.55 }}
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const datum = payload[0].payload as AnalyticsSnapshot['barData'][number];
                    const deltaColor =
                      datum.direction === 'up'
                        ? 'var(--m3-primary)'
                        : datum.direction === 'down'
                        ? 'var(--m3-error)'
                        : 'var(--m3-on-surface-variant)';
                    const arrow =
                      datum.direction === 'up' ? '▲' : datum.direction === 'down' ? '▼' : '—';
                    return (
                      <div className="rounded-2xl bg-m3-surface-lowest dark:bg-m3-surface-high border border-m3-outline-variant/60 px-3.5 py-2.5 shadow-lg text-xs">
                        <div className="font-bold text-m3-on-surface mb-1.5">{datum.fullName}</div>
                        <div className="space-y-1 tabular-nums">
                          <div className="flex items-center justify-between gap-4">
                            <span className="text-m3-on-variant">{snapshot.periodLabel}:</span>
                            <span className="font-bold text-m3-primary">{datum.current}</span>
                          </div>
                          {showCompare && (
                            <>
                              <div className="flex items-center justify-between gap-4">
                                <span className="text-m3-on-variant">{snapshot.prevPeriodLabel}:</span>
                                <span className="font-semibold text-m3-on-surface">{datum.previous}</span>
                              </div>
                              <div
                                className="pt-1 mt-1 border-t border-m3-outline-variant/50 flex items-center justify-between gap-4 font-bold"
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
                  wrapperStyle={{ fontSize: '12px', color: 'var(--m3-on-surface-variant)' }}
                />
                <Bar
                  dataKey="current"
                  name={snapshot.periodLabel}
                  fill="#4F6D5A"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={28}
                />
                {showCompare && (
                  <Bar
                    dataKey="previous"
                    name={snapshot.prevPeriodLabel}
                    fill="#B9B2A5"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={28}
                  />
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Biểu đồ 3: Tỷ lệ đóng góp & Cơ cấu độ tuổi (DonutChart) */}
        <div className="xl:col-span-5 bg-m3-surface-low rounded-2xl p-4 sm:p-5 flex flex-col min-w-0 m3-transition">
          <div className="mb-3">
            <h3 className="text-sm sm:text-[0.9375rem] font-bold text-m3-on-surface">
              3. Cơ cấu &amp; tỷ lệ đóng góp theo nhóm
            </h3>
            <p className="text-[0.65rem] sm:text-xs text-m3-on-variant mt-0.5">
              {snapshot.pieBasis === 'attendance'
                ? 'Tính theo tổng lượt tham dự thực tế trong kỳ đang chọn (Sinh viên, TNDL, GDT, TLAO, TEEN).'
                : 'Kỳ này chưa có điểm danh — tạm hiển thị cơ cấu danh sách thành viên hiện tại.'}
            </p>
          </div>

          {snapshot.pieData.length === 0 ? (
            <div className="flex-1 min-h-[220px] flex items-center justify-center text-sm text-m3-on-variant">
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
                      stroke="var(--m3-surface-low)"
                      strokeWidth={2}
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
                          <div className="rounded-2xl bg-m3-surface-lowest dark:bg-m3-surface-high border border-m3-outline-variant/60 px-3 py-2 shadow-lg text-xs tabular-nums">
                            <div className="font-bold text-m3-on-surface mb-1">Nhóm {slice.label}</div>
                            <div className="text-m3-on-surface">
                              {snapshot.pieBasis === 'attendance' ? 'Lượt tham dự' : 'Số thành viên'}:{' '}
                              <span className="font-bold text-m3-primary">{slice.value}</span> ({slice.percent}%)
                            </div>
                            <div className="text-m3-on-variant mt-0.5">
                              Tổng danh sách nhóm: {slice.memberCount} người
                            </div>
                          </div>
                        );
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="w-full grid grid-cols-2 gap-x-3 gap-y-1.5 text-[0.65rem] sm:text-xs pt-2.5 border-t border-m3-outline-variant/50">
                {snapshot.pieData.map((s) => (
                  <div key={s.code} className="flex items-center justify-between gap-1.5 min-w-0">
                    <span className="inline-flex items-center gap-1.5 text-m3-on-surface truncate min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: s.color }}
                        aria-hidden="true"
                      />
                      <span className="font-medium truncate">{s.label}</span>
                    </span>
                    <span className="tabular-nums text-m3-on-variant shrink-0">
                      <strong className="text-m3-on-surface">{s.percent}%</strong>{' '}
                      <span className="opacity-70">({s.value})</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Row 2: Chart 2 (Xu hướng tham dự theo thời gian — AreaChart) */}
      <div className="bg-m3-surface-low rounded-2xl p-4 sm:p-5 min-w-0 m3-transition">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 sm:gap-3 mb-3">
          <div>
            <h3 className="text-sm sm:text-[0.9375rem] font-bold text-m3-on-surface">
              4. Xu hướng tham dự theo thời gian
            </h3>
            <p className="text-[0.65rem] sm:text-xs text-m3-on-variant mt-0.5">
              {snapshot.trendSubtitle} · Chọn hạng mục bên dưới để bật/tắt đường biểu diễn.
            </p>
          </div>
          <button
            type="button"
            onClick={resetTrendKeys}
            className="self-start lg:self-auto text-xs font-medium text-m3-primary hover:underline whitespace-nowrap"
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
                className={`min-h-[34px] px-3.5 rounded-full text-xs font-medium m3-transition whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-m3-primary-container text-m3-on-primary-container font-semibold'
                    : 'bg-m3-surface-high text-m3-on-variant hover:bg-m3-surface-highest'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: m.color }}
                  aria-hidden="true"
                />
                <span>{m.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {!hasTrendData ? (
          <div className="h-[220px] flex items-center justify-center text-sm text-m3-on-variant bg-m3-surface rounded-2xl">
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
                      <stop offset="5%" stopColor={m.color} stopOpacity={0.22} />
                      <stop offset="95%" stopColor={m.color} stopOpacity={0.01} />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--m3-outline-variant)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: 'var(--m3-on-surface-variant)', fontSize: 10.5 }}
                  tickLine={false}
                  axisLine={{ stroke: 'var(--m3-outline-variant)' }}
                  interval={snapshot.trendData.length > 8 ? 'preserveStartEnd' : 0}
                  angle={snapshot.trendData.length > 5 ? -25 : 0}
                  textAnchor={snapshot.trendData.length > 5 ? 'end' : 'middle'}
                  height={snapshot.trendData.length > 5 ? 42 : 28}
                />
                <YAxis
                  tick={{ fill: 'var(--m3-on-surface-variant)', fontSize: 10 }}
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
                      <div className="rounded-2xl bg-m3-surface-lowest dark:bg-m3-surface-high border border-m3-outline-variant/60 px-3.5 py-2.5 shadow-lg text-xs">
                        <div className="font-bold text-m3-on-surface mb-1.5">{pt.fullLabel}</div>
                        <div className="space-y-1 tabular-nums">
                          {selectedTrendKeys.map((k) => {
                            const def = ANALYTICS_METRICS.find((x) => x.key === k);
                            if (!def) return null;
                            const val = pt[k];
                            return (
                              <div key={k} className="flex items-center justify-between gap-4">
                                <span className="inline-flex items-center gap-1.5 text-m3-on-variant">
                                  <span
                                    className="w-2 h-2 rounded-full"
                                    style={{ backgroundColor: def.color }}
                                  />
                                  <span>{def.label}:</span>
                                </span>
                                <span className="font-bold text-m3-on-surface">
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
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px', color: 'var(--m3-on-surface-variant)' }} />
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
                      dot={{ r: 3.5, strokeWidth: 1.5, fill: 'var(--m3-surface-lowest)' }}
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

      {/* Row 3: 3-column comparison for Tư gia, Nhóm tổ, Bàn-Chúa */}
      <div className="bg-m3-surface-low rounded-2xl p-4 sm:p-5 min-w-0 m3-transition">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3.5">
          <div>
            <h3 className="text-sm sm:text-[0.9375rem] font-bold text-m3-on-surface">
              5. So sánh Tư gia, Nhóm tổ &amp; Bàn-Chúa theo tất cả các tuần
            </h3>
            <p className="text-[0.65rem] sm:text-xs text-m3-on-variant mt-0.5">
              Đối chiếu từng tuần của <strong>{coreCompare.monthLabel}</strong> với{' '}
              <strong>trung bình {coreCompare.prevMonthLabel}</strong> (đường nét đứt màu đồng).
            </p>
          </div>
          {coreCompare.prevMonthRecordedWeeks === 0 && (
            <span className="self-start sm:self-auto text-[0.65rem] font-medium text-m3-on-tertiary-container bg-m3-tertiary-container rounded-full px-3 py-1 whitespace-nowrap">
              {coreCompare.prevMonthLabel} chưa có số liệu (TB = 0)
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-stretch">
          {coreMeetings.map((m) => {
            const prevAvg = coreCompare.prevMonthAvg[m.key];
            const curAvg = coreCompare.curMonthAvg[m.key];
            const monthDelta = coreCompare.monthDelta[m.key];
            const weekChartData = coreCompare.weeks.map((w) => ({
              label: w.weekLabel,
              dateRange: w.dateRange,
              value: w[m.key] ?? 0,
              hasData: w.hasData,
              prevAvg,
            }));
            const maxVal = Math.max(
              prevAvg,
              ...weekChartData.map((d) => d.value),
              4
            );
            const yDomainMax = Math.ceil(maxVal * 1.18);
            const monthDeltaColor =
              monthDelta.direction === 'up'
                ? 'text-m3-primary'
                : monthDelta.direction === 'down'
                ? 'text-m3-error'
                : 'text-m3-on-variant';
            const monthArrow =
              monthDelta.direction === 'up' ? '▲' : monthDelta.direction === 'down' ? '▼' : '—';

            return (
              <div
                key={m.key}
                className="rounded-2xl overflow-hidden flex flex-col bg-m3-surface-lowest dark:bg-m3-surface min-w-0 m3-transition"
              >
                {/* Column Header */}
                <div className={`px-3.5 py-2.5 ${m.softBg} flex items-center justify-between gap-2`}>
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: m.color }}
                      aria-hidden="true"
                    />
                    <span className="text-sm font-bold text-m3-on-surface truncate">
                      {m.fullTitle}
                    </span>
                  </div>
                  <div className="text-right shrink-0 tabular-nums leading-tight">
                    <div className="text-[0.6rem] font-medium text-m3-tertiary">
                      TB tháng trước
                    </div>
                    <div className="text-xs font-bold text-m3-on-surface">{Math.round(prevAvg)}</div>
                  </div>
                </div>

                {/* Column BarChart comparing every week + dashed TB tháng trước line */}
                <div className="px-2 pt-2.5 pb-1 min-w-0">
                  <ResponsiveContainer width="100%" height={180}>
                    <BarChart
                      data={weekChartData}
                      margin={{ top: 14, right: 8, left: -26, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--m3-outline-variant)" vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: 'var(--m3-on-surface-variant)', fontSize: 10 }}
                        tickLine={false}
                        axisLine={{ stroke: 'var(--m3-outline-variant)' }}
                        interval={0}
                      />
                      <YAxis
                        domain={[0, yDomainMax]}
                        tick={{ fill: 'var(--m3-on-surface-variant)', fontSize: 10 }}
                        tickLine={false}
                        axisLine={false}
                        allowDecimals={false}
                        width={40}
                      />
                      <ReferenceLine
                        y={prevAvg}
                        stroke="#C27834"
                        strokeDasharray="4 3"
                        strokeWidth={1.6}
                      />
                      <Tooltip
                        cursor={{ fill: 'var(--m3-surface-high)', opacity: 0.55 }}
                        content={({ active, payload }) => {
                          if (!active || !payload || payload.length === 0) return null;
                          const pt = payload[0].payload as (typeof weekChartData)[number];
                          const delta = getDeltaVsPrev(pt.value, prevAvg);
                          const dCol =
                            delta.direction === 'up'
                              ? 'var(--m3-primary)'
                              : delta.direction === 'down'
                              ? 'var(--m3-error)'
                              : 'var(--m3-on-surface-variant)';
                          const dArrow =
                            delta.direction === 'up' ? '▲' : delta.direction === 'down' ? '▼' : '—';
                          return (
                            <div className="rounded-2xl bg-m3-surface-lowest dark:bg-m3-surface-high border border-m3-outline-variant/60 px-3 py-2 shadow-lg text-[0.65rem] tabular-nums">
                              <div className="font-bold text-m3-on-surface">{pt.label}</div>
                              <div className="text-[0.6rem] text-m3-on-variant mb-1.5">{pt.dateRange}</div>
                              <div className="flex items-center justify-between gap-3">
                                <span className="text-m3-on-variant">{m.label}:</span>
                                <span className="font-bold" style={{ color: m.color }}>
                                  {pt.hasData ? Math.round(pt.value) : 'Chưa điểm danh'}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-3">
                                <span className="text-m3-tertiary">TB {coreCompare.prevMonthLabel}:</span>
                                <span className="font-semibold text-m3-on-surface">{Math.round(prevAvg)}</span>
                              </div>
                              {pt.hasData && (
                                <div
                                  className="mt-1 pt-1 border-t border-m3-outline-variant/50 flex items-center justify-between gap-3 font-bold"
                                  style={{ color: dCol }}
                                >
                                  <span>So với TB T.trước:</span>
                                  <span>
                                    {dArrow} {formatSigned(Math.round(delta.diff))} ({formatSigned(delta.percent)}%)
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        }}
                      />
                      <Bar
                        dataKey="value"
                        name={m.label}
                        fill={m.color}
                        radius={[5, 5, 0, 0]}
                        maxBarSize={28}
                      >
                        <LabelList
                          dataKey="value"
                          position="top"
                          formatter={(val: unknown) => (Number(val) > 0 ? String(Math.round(Number(val))) : '')}
                          style={{ fill: m.color, fontSize: '9.5px', fontWeight: 700 }}
                        />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                {/* Week-by-week compact comparison table */}
                <div className="px-3 pb-3 flex-1 overflow-x-auto">
                  <table className="w-full text-[0.65rem] border-collapse tabular-nums">
                    <thead>
                      <tr className="border-y border-m3-outline-variant/50 bg-m3-surface text-m3-on-variant">
                        <th className="text-left py-1.5 px-1.5 font-semibold whitespace-nowrap">Tuần</th>
                        <th className="text-center py-1.5 px-1.5 font-semibold whitespace-nowrap">Số liệu</th>
                        <th className="text-right py-1.5 px-1.5 font-semibold whitespace-nowrap">
                          vs TB T.trước
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-m3-outline-variant/35">
                      {coreCompare.weeks.map((w) => {
                        const val = w[m.key];
                        const delta =
                          w.hasData && val !== null ? getDeltaVsPrev(val, prevAvg) : null;
                        const dColor =
                          delta?.direction === 'up'
                            ? 'text-m3-primary'
                            : delta?.direction === 'down'
                            ? 'text-m3-error'
                            : 'text-m3-on-variant';
                        const arrow =
                          delta?.direction === 'up'
                            ? '▲'
                            : delta?.direction === 'down'
                            ? '▼'
                            : '—';
                        return (
                          <tr key={w.weekKey}>
                            <td className="py-1.5 px-1.5 whitespace-nowrap">
                              <div className="font-semibold text-m3-on-surface whitespace-nowrap">{w.weekLabel}</div>
                              <div className="text-[0.6rem] text-m3-on-variant/75 leading-tight whitespace-nowrap">
                                {w.dateRange}
                              </div>
                            </td>
                            <td className="py-1.5 px-1.5 text-center font-bold text-m3-on-surface whitespace-nowrap">
                              {w.hasData && val !== null ? Math.round(val) : '—'}
                            </td>
                            <td className={`py-1.5 px-1.5 text-right font-semibold whitespace-nowrap ${dColor}`}>
                              {delta ? (
                                `${arrow} ${formatSigned(Math.round(delta.diff))} (${delta.direction === 'flat' ? '0%' : `${formatSigned(delta.percent)}%`})`
                              ) : (
                                <span className="text-m3-on-variant/60 font-normal">Chưa có</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-m3-outline-variant/70 bg-m3-surface">
                        <td className="py-1.5 px-1.5 font-bold text-m3-on-surface whitespace-nowrap">
                          TB tháng này
                        </td>
                        <td className="py-1.5 px-1.5 text-center font-bold whitespace-nowrap" style={{ color: m.color }}>
                          {Math.round(curAvg)}
                        </td>
                        <td className={`py-1.5 px-1.5 text-right font-bold whitespace-nowrap ${monthDeltaColor}`}>
                          {`${monthArrow} ${formatSigned(Math.round(monthDelta.diff))} (${monthDelta.direction === 'flat' ? '0%' : `${formatSigned(monthDelta.percent)}%`})`}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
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

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '568px 568px',
        gap: '14px 16px',
        width: '1152px',
        alignItems: 'stretch',
        fontFamily: chartFontFamily,
        letterSpacing: '0px',
        lineHeight: 1.35,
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
          borderRadius: '10px',
          padding: '12px 14px',
          backgroundColor: '#FFFFFF',
          breakInside: 'avoid',
          pageBreakInside: 'avoid',
        }}
      >
        <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0F172A', lineHeight: 1.3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          1. So sánh {snapshot.periodLabel} {showCompare ? `vs ${snapshot.prevPeriodLabel}` : ''}
        </div>
        <div style={{ fontSize: '10px', color: '#64748B', marginTop: '2px', marginBottom: '6px', lineHeight: 1.25, whiteSpace: 'nowrap' }}>
          {showCompare ? 'Xanh đậm: kỳ hiện tại · Xám nhạt: kỳ trước' : 'Số liệu thực tế theo hạng mục'}
        </div>

        <BarChart
          width={538}
          height={210}
          data={snapshot.barData}
          margin={{ top: 18, right: 16, left: 4, bottom: 28 }}
          barGap={3}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
          <XAxis
            dataKey="name"
            tick={{ fill: '#334155', fontSize: 9.5, fontFamily: chartFontFamily }}
            tickLine={false}
            axisLine={{ stroke: '#CBD5E1' }}
            interval={0}
            angle={-24}
            textAnchor="end"
            height={44}
          />
          <YAxis
            width={34}
            tick={{ fill: '#475569', fontSize: 9.5, fontFamily: chartFontFamily }}
            tickLine={false}
            axisLine={false}
            allowDecimals={false}
          />
          <Legend
            verticalAlign="top"
            height={22}
            wrapperStyle={{ fontSize: '10px', fontFamily: chartFontFamily, lineHeight: '14px', whiteSpace: 'nowrap' }}
          />
          <Bar
            dataKey="current"
            name={snapshot.periodLabel}
            fill="#1E3A5F"
            radius={[3, 3, 0, 0]}
            maxBarSize={22}
            isAnimationActive={false}
          >
            <LabelList
              dataKey="current"
              position="top"
              style={{ fill: '#1E3A5F', fontSize: '8.5px', fontWeight: 700, fontFamily: chartFontFamily }}
            />
          </Bar>
          {showCompare && (
            <Bar
              dataKey="previous"
              name={snapshot.prevPeriodLabel}
              fill="#CBD5E1"
              radius={[3, 3, 0, 0]}
              maxBarSize={22}
              isAnimationActive={false}
            >
              <LabelList
                dataKey="previous"
                position="top"
                style={{ fill: '#64748B', fontSize: '8px', fontFamily: chartFontFamily }}
              />
            </Bar>
          )}
        </BarChart>
      </div>

      {/* Biểu đồ 3: DonutChart */}
      <div
        style={{
          boxSizing: 'border-box',
          border: '1px solid #CBD5E1',
          borderRadius: '10px',
          padding: '12px 14px',
          backgroundColor: '#FFFFFF',
          display: 'flex',
          flexDirection: 'column',
          breakInside: 'avoid',
          pageBreakInside: 'avoid',
        }}
      >
        <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0F172A', lineHeight: 1.3, whiteSpace: 'nowrap' }}>
          3. Cơ cấu đóng góp theo nhóm
        </div>
        <div style={{ fontSize: '10px', color: '#64748B', marginTop: '2px', marginBottom: '6px', lineHeight: 1.25, whiteSpace: 'nowrap' }}>
          {snapshot.pieBasis === 'attendance' ? 'Theo tổng lượt tham dự (Sinh viên, TNDL, GDT, TLAO, TEEN)' : 'Theo danh sách thành viên hiện tại'}
        </div>

        {snapshot.pieData.length === 0 ? (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94A3B8', fontSize: '11px', height: '210px' }}>
            Chưa có dữ liệu nhóm.
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: '20px', flex: 1, minHeight: '210px' }}>
            <PieChart width={196} height={196}>
              <Pie
                data={snapshot.pieData}
                dataKey="value"
                nameKey="label"
                cx="50%"
                cy="50%"
                innerRadius={50}
                outerRadius={84}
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
                rowGap: '10px',
                fontSize: '11px',
                lineHeight: 1.35,
              }}
            >
              {snapshot.pieData.map((s) => (
                <div
                  key={s.code}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', whiteSpace: 'nowrap' }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#334155', whiteSpace: 'nowrap', flexShrink: 0 }}>
                    <span
                      style={{
                        width: '9px',
                        height: '9px',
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
          borderRadius: '10px',
          padding: '12px 14px',
          backgroundColor: '#FFFFFF',
          breakInside: 'avoid',
          pageBreakInside: 'avoid',
        }}
      >
        <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0F172A', lineHeight: 1.3, whiteSpace: 'nowrap' }}>
          2. Xu hướng tham dự theo thời gian
        </div>
        <div style={{ fontSize: '10px', color: '#64748B', marginTop: '2px', marginBottom: '6px', lineHeight: 1.25, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {snapshot.trendSubtitle}
        </div>

        {!hasTrendData ? (
          <div style={{ height: '210px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94A3B8', fontSize: '11px' }}>
            Chưa có số liệu điểm danh giai đoạn này.
          </div>
        ) : (
          <>
            <AreaChart
              width={538}
              height={186}
              data={snapshot.trendData}
              margin={{ top: 12, right: 28, left: 6, bottom: angleTrendX ? 18 : 6 }}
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
                tick={{ fill: '#334155', fontSize: 9.5, fontFamily: chartFontFamily }}
                tickLine={false}
                axisLine={{ stroke: '#CBD5E1' }}
                interval={0}
                angle={angleTrendX ? -24 : 0}
                textAnchor={angleTrendX ? 'end' : 'middle'}
                height={angleTrendX ? 34 : 24}
              />
              <YAxis
                width={34}
                tick={{ fill: '#475569', fontSize: 9.5, fontFamily: chartFontFamily }}
                tickLine={false}
                axisLine={false}
                allowDecimals={false}
              />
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
                    fill={`url(#pdf-grad-${k})`}
                    dot={{ r: 3, strokeWidth: 1.5, fill: '#FFFFFF' }}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                );
              })}
            </AreaChart>

            {/* Single-line custom legend so labels never wrap awkwardly */}
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'center',
                alignItems: 'center',
                gap: '8px 16px',
                marginTop: '4px',
                fontSize: '10px',
                color: '#334155',
              }}
            >
              {selectedTrendKeys.map((k) => {
                const def = ANALYTICS_METRICS.find((x) => x.key === k);
                if (!def) return null;
                return (
                  <span
                    key={k}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      whiteSpace: 'nowrap',
                      fontWeight: 600,
                      color: def.color,
                    }}
                  >
                    <span
                      style={{
                        width: '10px',
                        height: '3px',
                        borderRadius: '2px',
                        backgroundColor: def.color,
                        display: 'inline-block',
                      }}
                    />
                    {def.shortLabel}
                  </span>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Biểu đồ 4: 3 cột so sánh Tư gia, Nhóm tổ & Bàn-Chúa (tất cả các tuần vs TB tháng trước) */}
      <div
        style={{
          boxSizing: 'border-box',
          border: '1px solid #CBD5E1',
          borderRadius: '10px',
          padding: '12px 12px',
          backgroundColor: '#FFFFFF',
          breakInside: 'avoid',
          pageBreakInside: 'avoid',
        }}
      >
        <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0F172A', lineHeight: 1.3, whiteSpace: 'nowrap' }}>
          4. Tư gia, Nhóm tổ &amp; Bàn-Chúa (các tuần vs TB tháng trước)
        </div>
        <div style={{ fontSize: '10px', color: '#64748B', marginTop: '2px', marginBottom: '8px', lineHeight: 1.25, whiteSpace: 'nowrap' }}>
          {snapshot.coreMeetingsCompare.monthLabel} · Đường cam nét đứt = TB {snapshot.coreMeetingsCompare.prevMonthLabel}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
          {coreMeetings.map((m) => {
            const prevAvg = snapshot.coreMeetingsCompare.prevMonthAvg[m.key];
            const curAvg = snapshot.coreMeetingsCompare.curMonthAvg[m.key];
            const delta = snapshot.coreMeetingsCompare.monthDelta[m.key];
            const weekData = snapshot.coreMeetingsCompare.weeks.map((w) => ({
              label: w.weekLabel,
              value: w[m.key] ?? 0,
            }));
            const yMax = Math.ceil(Math.max(prevAvg, ...weekData.map((d) => d.value), 4) * 1.2);
            const dCol =
              delta.direction === 'up' ? '#15803D' : delta.direction === 'down' ? '#DC2626' : '#64748B';
            const arrow = delta.direction === 'up' ? '▲' : delta.direction === 'down' ? '▼' : '—';

            return (
              <div
                key={m.key}
                style={{
                  border: '1px solid #E2E8F0',
                  borderRadius: '8px',
                  padding: '6px 7px 6px',
                  backgroundColor: '#FAFBFD',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '9.5px', marginBottom: '3px', whiteSpace: 'nowrap', gap: '4px' }}>
                  <span style={{ fontWeight: 700, color: m.color }}>{m.label}</span>
                  <span style={{ color: '#B45309', fontWeight: 600 }}>TB tr.: {prevAvg}</span>
                </div>
                <BarChart width={158} height={148} data={weekData} margin={{ top: 14, right: 6, left: 0, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="2 2" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#334155', fontSize: 7.5, fontFamily: chartFontFamily }}
                    tickLine={false}
                    axisLine={{ stroke: '#CBD5E1' }}
                    interval={0}
                    angle={-25}
                    textAnchor="end"
                    height={28}
                  />
                  <YAxis
                    domain={[0, yMax]}
                    width={26}
                    tick={{ fill: '#475569', fontSize: 8, fontFamily: chartFontFamily }}
                    tickLine={false}
                    axisLine={false}
                    allowDecimals={false}
                  />
                  <ReferenceLine y={prevAvg} stroke="#D97706" strokeDasharray="3 2" strokeWidth={1.3} />
                  <Bar dataKey="value" fill={m.color} radius={[2, 2, 0, 0]} maxBarSize={18} isAnimationActive={false}>
                    <LabelList
                      dataKey="value"
                      position="top"
                      formatter={(val: unknown) => (Number(val) > 0 ? String(val) : '')}
                      style={{ fill: m.color, fontSize: '7.5px', fontWeight: 700, fontFamily: chartFontFamily }}
                    />
                  </Bar>
                </BarChart>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '9px', borderTop: '1px solid #E2E8F0', paddingTop: '3px', marginTop: '2px', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                  <span style={{ color: '#334155', fontWeight: 600 }}>TB: {curAvg}</span>
                  <span style={{ color: dCol, fontWeight: 700 }}>
                    {`${arrow} ${formatSigned(delta.diff)}`}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
