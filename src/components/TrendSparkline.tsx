import React from 'react';

export interface TrendPoint {
  label: string;
  rate: number | null;
}

export interface TrendMetrics {
  currentRate: number | null;
  previousRate: number | null;
  delta: number | null;
  trendText: string;
  points: TrendPoint[];
}

export function buildTrendMetrics(points: TrendPoint[], overrideDelta?: number | null): TrendMetrics {
  const safePoints = points.map((p) => ({
    label: p.label,
    rate:
      p.rate !== null && Number.isFinite(p.rate)
        ? Math.round(p.rate * 10) / 10
        : null,
  }));

  const currentRate = safePoints.length > 0 ? safePoints[safePoints.length - 1].rate : null;
  const previousRate = safePoints.length >= 2 ? safePoints[safePoints.length - 2].rate : null;

  let delta: number | null = null;
  if (overrideDelta !== undefined) {
    delta = overrideDelta !== null && Number.isFinite(overrideDelta)
      ? Math.round(overrideDelta * 10) / 10
      : null;
  } else if (currentRate !== null && previousRate !== null) {
    delta = Math.round((currentRate - previousRate) * 10) / 10;
  }

  let trendText = '--';
  if (delta !== null) {
    if (delta > 0) {
      trendText = `↗ +${delta.toFixed(1)}%`;
    } else if (delta < 0) {
      trendText = `↘ ${delta.toFixed(1)}%`;
    } else {
      trendText = '→ 0%';
    }
  }

  return {
    currentRate,
    previousRate,
    delta,
    trendText,
    points: safePoints,
  };
}

function getTrendColor(delta: number | null): {
  stroke: string;
  textClass: string;
  pdfColor: string;
} {
  if (delta !== null && delta > 0) {
    return {
      stroke: '#15803D',
      textClass: 'text-emerald-700 dark:text-emerald-400',
      pdfColor: '#15803D',
    };
  }
  if (delta !== null && delta < 0) {
    return {
      stroke: '#DC2626',
      textClass: 'text-rose-600 dark:text-rose-400',
      pdfColor: '#DC2626',
    };
  }
  return {
    stroke: '#9CA3AF',
    textClass: 'text-m3-on-surface-variant/75',
    pdfColor: '#6B7280',
  };
}

export const TrendSparklineCell: React.FC<{
  trend: TrendMetrics;
  isPdf?: boolean;
}> = ({ trend, isPdf = false }) => {
  const { stroke, textClass, pdfColor } = getTrendColor(trend.delta);

  if (isPdf) {
    return (
      <span
        style={{
          color: pdfColor,
          fontWeight: trend.delta !== null && trend.delta !== 0 ? 700 : 500,
          whiteSpace: 'nowrap',
          fontSize: '10px',
        }}
      >
        {trend.trendText}
      </span>
    );
  }

  const tooltip = trend.points
    .map((p) => `${p.label}: ${p.rate !== null ? `${p.rate}%` : '--'}`)
    .join(' → ');

  // Plot SVG sparkline (56 x 20px)
  const width = 56;
  const height = 20;
  const padX = 3;
  const padY = 3;
  const validIndices = trend.points
    .map((p, idx) => (p.rate !== null ? idx : -1))
    .filter((idx) => idx >= 0);

  const validValues = validIndices.map((idx) => trend.points[idx].rate as number);
  const count = trend.points.length;

  let polylinePoints = '';
  let lastCoord: { x: number; y: number } | null = null;
  let singleDot: { x: number; y: number } | null = null;

  if (validIndices.length >= 2) {
    const minVal = Math.min(...validValues);
    const maxVal = Math.max(...validValues);
    const range = maxVal - minVal;
    const coords = validIndices.map((idx) => {
      const val = trend.points[idx].rate as number;
      const x =
        count > 1
          ? padX + (idx / (count - 1)) * (width - padX * 2)
          : width / 2;
      const y =
        range > 0
          ? height - padY - ((val - minVal) / range) * (height - padY * 2)
          : height / 2;
      return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
    });
    polylinePoints = coords.map((c) => `${c.x},${c.y}`).join(' ');
    lastCoord = coords[coords.length - 1];
  } else if (validIndices.length === 1) {
    const idx = validIndices[0];
    const x =
      count > 1
        ? padX + (idx / (count - 1)) * (width - padX * 2)
        : width / 2;
    singleDot = { x: Number(x.toFixed(1)), y: height / 2 };
  }

  return (
    <div
      title={tooltip || trend.trendText}
      className="inline-flex flex-col items-center justify-center gap-0.5 min-w-[84px]"
    >
      {validIndices.length > 0 && (
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="w-14 h-5 overflow-visible shrink-0"
          aria-hidden="true"
        >
          {validIndices.length === 1 && singleDot ? (
            <>
              <line
                x1={padX}
                y1={height / 2}
                x2={width - padX}
                y2={height / 2}
                stroke={stroke}
                strokeWidth="1.25"
                strokeDasharray="2 2"
                strokeOpacity="0.45"
              />
              <circle cx={singleDot.x} cy={singleDot.y} r="2.2" fill={stroke} />
            </>
          ) : (
            <>
              <polyline
                fill="none"
                stroke={stroke}
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={polylinePoints}
              />
              {lastCoord && (
                <circle cx={lastCoord.x} cy={lastCoord.y} r="2.2" fill={stroke} />
              )}
            </>
          )}
        </svg>
      )}
      <span
        className={`text-[0.6875rem] leading-none font-semibold tabular-nums whitespace-nowrap ${textClass}`}
      >
        {trend.trendText}
      </span>
    </div>
  );
};
