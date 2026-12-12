import React from 'react';
import {
  formatCompactNumber,
  formatExactNumber,
  formatPercent,
  formatRelativeUpdated,
  prepareSparklineSeries,
} from '../lib/analytics';
import type { GameSnapshot } from '../types/mt';

interface MetricNumberProps {
  value: number | null | undefined;
  prefix?: string;
  suffix?: string;
  compact?: boolean;
  emptyLabel?: string;
  emptyTooltip?: string;
  className?: string;
}

/**
 * Renders consistently formatted numbers with tabular figures and exact full values on hover.
 */
export const MetricNumber: React.FC<MetricNumberProps> = ({
  value,
  prefix = '',
  suffix = '',
  compact = true,
  emptyLabel = '—',
  emptyTooltip = 'Value not reported by Roblox API for this experience',
  className = '',
}) => {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return (
      <span
        title={emptyTooltip}
        className={`font-mono-tabular text-[11px] cursor-help ${className} !text-[var(--mt-muted)]`}
      >
        {emptyLabel}
      </span>
    );
  }

  const formatted = compact ? formatCompactNumber(value) : formatExactNumber(value);
  const exact = `${prefix}${formatExactNumber(value)}${suffix}`;

  return (
    <span
      title={exact}
      className={`font-mono-tabular ${className}`}
    >
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
};

interface DeltaCellProps {
  pct: number | null | undefined;
  abs?: number | null;
  windowLabel?: string;
  compactEmpty?: boolean;
  className?: string;
}

/**
 * Displays percentage change with semantic up/down color or an explicit reason when missing.
 */
export const DeltaCell: React.FC<DeltaCellProps> = ({
  pct,
  abs,
  windowLabel = '24h',
  compactEmpty = false,
  className = '',
}) => {
  if (pct === null || pct === undefined || Number.isNaN(pct)) {
    return (
      <span
        title={`Needs 2+ snapshots spanning ${windowLabel} to calculate delta`}
        className={`font-mono-tabular text-[11px] cursor-help ${className} !text-[var(--mt-muted)]`}
      >
        —
      </span>
    );
  }

  const color =
    pct > 0
      ? 'text-[var(--mt-green)]'
      : pct < 0
      ? 'text-[var(--mt-red)]'
      : 'text-[var(--mt-muted)]';

  const absTip =
    abs !== null && abs !== undefined
      ? ` (${abs > 0 ? '+' : ''}${formatExactNumber(abs)} CCU over ${windowLabel})`
      : ` over ${windowLabel}`;

  return (
    <span
      title={`${formatPercent(pct, true)}${absTip}`}
      className={`font-mono-tabular ${color} ${className}`}
    >
      {formatPercent(pct, true)}
    </span>
  );
};

interface FreshnessStampProps {
  iso: string | null | undefined;
  label?: string;
  showDot?: boolean;
  className?: string;
}

/**
 * Displays relative update timestamp + optional freshness dot with exact locale timestamp on hover.
 */
export const FreshnessStamp: React.FC<FreshnessStampProps> = ({
  iso,
  label = 'Updated',
  showDot = true,
  className = '',
}) => {
  const relative = formatRelativeUpdated(iso);
  const ageMin = iso ? (Date.now() - new Date(iso).getTime()) / 60_000 : Infinity;
  const dotColor =
    ageMin <= 15
      ? 'bg-[var(--mt-green)]'
      : ageMin <= 180
      ? 'bg-[var(--mt-graphic)]'
      : 'bg-[var(--mt-muted)]';
  const fullTip = iso ? `Last synced ${new Date(iso).toLocaleString()}` : 'No live sync recorded yet';

  return (
    <span
      title={fullTip}
      className={`inline-flex items-center gap-1.5 text-[11px] font-mono-tabular text-[var(--mt-muted)] ${className}`}
    >
      {showDot && (
        <span className={`w-1.5 h-1.5 rounded-[1px] shrink-0 ${dotColor}`} aria-hidden="true" />
      )}
      <span>
        {label} {relative}
      </span>
    </span>
  );
};

interface CcuSparklineProps {
  snapshots?: GameSnapshot[];
  width?: number;
  height?: number;
  compactEmpty?: boolean;
  className?: string;
}

/**
 * Pure SVG CCU sparkline built strictly from trusted recorded snapshots.
 * Excludes suspect polls, dedupes identical consecutive readings, requires 3+ distinct snapshots,
 * draws a flat line when |change| < 1%, shows the % change next to the line, and labels the window on hover.
 */
export const CcuSparkline: React.FC<CcuSparklineProps> = ({
  snapshots = [],
  width = 56,
  height = 18,
  className = '',
}) => {
  const prepared = prepareSparklineSeries(snapshots);

  if (!prepared.canRender) {
    return (
      <span
        data-testid="sparkline-empty"
        title={prepared.tooltip}
        className={`font-mono-tabular text-[11px] cursor-help ${className} !text-[var(--mt-muted)]`}
      >
        —
      </span>
    );
  }

  const values = prepared.points.map((p) => p.ccu);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const padY = 2.5;
  const innerH = height - padY * 2;
  const midY = height / 2;
  const stepX = width / (values.length - 1);

  const coords = values.map((v, i) => {
    const x = i * stepX;
    const y = prepared.isFlat ? midY : padY + innerH - ((v - min) / range) * innerH;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const last = values[values.length - 1];
  const pct = prepared.pctChange ?? 0;
  const isNeutral = prepared.isNeutralColor || prepared.isFlat;
  const stroke = isNeutral
    ? 'var(--mt-muted)'
    : pct > 0
    ? 'var(--mt-green)'
    : pct < 0
    ? 'var(--mt-red)'
    : 'var(--mt-muted)';

  const pctTextColor = isNeutral
    ? 'text-[var(--mt-muted)]'
    : pct > 0
    ? 'text-[var(--mt-green)]'
    : pct < 0
    ? 'text-[var(--mt-red)]'
    : 'text-[var(--mt-muted)]';

  const lastX = (values.length - 1) * stepX;
  const lastY = prepared.isFlat ? midY : padY + innerH - ((last - min) / range) * innerH;

  return (
    <span
      data-testid="sparkline-rendered"
      data-sparkline-flat={prepared.isFlat ? 'true' : 'false'}
      title={prepared.tooltip}
      className={`inline-flex items-center gap-1.5 cursor-help ${className}`}
    >
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="overflow-visible shrink-0"
        aria-label={`CCU trend (${prepared.windowLabel}): ${prepared.pctChangeLabel ?? 'flat'}`}
      >
        <title>{prepared.tooltip}</title>
        <polyline
          fill="none"
          stroke={stroke}
          strokeWidth="1.5"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={coords.join(' ')}
        />
        <circle cx={lastX} cy={lastY} r="2" fill={stroke} />
      </svg>
      {prepared.pctChangeLabel && (
        <span
          data-testid="sparkline-pct"
          className={`text-[11px] font-mono-tabular whitespace-nowrap ${pctTextColor}`}
        >
          {prepared.pctChangeLabel}
        </span>
      )}
    </span>
  );
};
