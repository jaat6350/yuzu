import React, { useMemo, useState } from 'react';
import { Clock, Info } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  formatCompactNumber,
  formatExactNumber,
  formatPercent,
  formatTrendingWindowShort,
  formatUnlockTime,
  resolveTrendingWindow,
} from '../lib/analytics';
import { GameArtwork } from '../components/GameArtwork';
import { QuickActionsMenu } from '../components/QuickActionsMenu';
import type { TrendingCategory, TrendingWindow } from '../types/mt';

const TRENDING_CATEGORIES: TrendingCategory[] = [
  'Trending Now',
  'Fastest Growing',
  'Biggest CCU Increase',
  'Highest CCU',
  'New Trending Games',
  'Rising Small Games',
  'Returning Popular Games',
  'Most Consistent Growth',
];

const WINDOWS: Array<{ id: TrendingWindow; label: string }> = [
  { id: '10m', label: '10 min' },
  { id: '30m', label: '30 min' },
  { id: '1h', label: '1 hour' },
  { id: '6h', label: '6 hours' },
  { id: '24h', label: '24 hours' },
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
];

export const TrendingView: React.FC = () => {
  const { games, navigateTo } = useWorkspace();
  const [category, setCategory] = useState<TrendingCategory>('Trending Now');
  const [requestedWindow, setRequestedWindow] = useState<TrendingWindow>('24h');
  const [minCcuInput, setMinCcuInput] = useState('1000');

  const minCcu = useMemo(() => {
    if (minCcuInput.trim() === '') return 0;
    const parsed = Math.floor(Number(minCcuInput));
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  }, [minCcuInput]);

  const resolved = useMemo(
    () => resolveTrendingWindow(games, category, requestedWindow, Date.now(), minCcu),
    [games, category, requestedWindow, minCcu]
  );

  const activeWindow = resolved.effectiveWindow;
  const activeWindowLabel = formatTrendingWindowShort(activeWindow);
  const ranked = resolved.entries;

  const unlockTimeFormatted = useMemo(
    () => formatUnlockTime(resolved.unlockAtIso),
    [resolved.unlockAtIso]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="font-display font-semibold text-2xl tracking-tight text-[var(--mt-text)]">
            Trending
          </h1>
          <p className="mt-1 text-sm text-[var(--mt-muted)]">
            Rankings derived strictly from trusted snapshot observations across {activeWindowLabel}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] text-xs">
            <label htmlFor="trending-min-ccu" className="text-[var(--mt-muted)] whitespace-nowrap">
              Min CCU
            </label>
            <input
              id="trending-min-ccu"
              data-testid="trending-min-ccu"
              type="number"
              min={0}
              step={100}
              value={minCcuInput}
              onChange={(e) => setMinCcuInput(e.target.value)}
              className="w-20 h-6 px-2 rounded-[3px] bg-[var(--mt-elevated)] border border-[var(--mt-border)] font-mono-tabular text-xs text-[var(--mt-text)]"
            />
          </div>

          <div
            role="group"
            aria-label="Trending time window"
            className="inline-flex flex-wrap items-center p-1 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] shrink-0"
          >
            {WINDOWS.map((w) => {
              const isEffective = activeWindow === w.id;
              const isRequestedMissing =
                requestedWindow === w.id && resolved.didFallback && category !== 'Highest CCU';
              return (
                <button
                  key={w.id}
                  type="button"
                  data-testid={`trending-window-${w.id}`}
                  onClick={() => setRequestedWindow(w.id)}
                  className={`px-2.5 py-1.5 rounded-[3px] text-xs font-medium whitespace-nowrap transition-colors ${
                    isEffective
                      ? 'bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] font-semibold'
                      : isRequestedMissing
                      ? 'bg-[var(--mt-elevated)] text-[var(--mt-text)] border border-dashed border-[var(--mt-border)]'
                      : 'text-[var(--mt-muted)] hover:text-[var(--mt-text)]'
                  }`}
                >
                  {w.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Auto-fallback / unlock countdown banner when requested longer window lacks sufficient history */}
      {category !== 'Highest CCU' && (resolved.didFallback || ranked.length === 0) && resolved.unlockInLabel && (
        <div
          data-testid="trending-unlock-banner"
          className="px-4 py-2.5 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--mt-muted)]"
        >
          <div className="flex items-center gap-2">
            <Clock className="w-3.5 h-3.5 text-[var(--mt-accent-ink)] shrink-0" strokeWidth={1.75} />
            <span>
              {resolved.didFallback ? (
                <>
                  No snapshots span <strong className="text-[var(--mt-text)]">{requestedWindow}</strong> yet — showing shortest available window{' '}
                  <strong className="text-[var(--mt-text)]">{activeWindowLabel}</strong>.{' '}
                  <strong className="text-[var(--mt-text)]">{requestedWindow}</strong> unlocks{' '}
                  <span className="font-mono-tabular text-[var(--mt-text)]">
                    {unlockTimeFormatted ?? `in ~${resolved.unlockInLabel}`}
                  </span>
                  {unlockTimeFormatted ? ` (~${resolved.unlockInLabel})` : ''}.
                </>
              ) : (
                <>
                  Needs 2+ trusted snapshots spanning <strong className="text-[var(--mt-text)]">{requestedWindow}</strong> to rank {category}
                  {minCcu > 0 ? ` (with ≥ ${formatExactNumber(minCcu)} CCU)` : ''}.{' '}
                  Unlocks{' '}
                  <span className="font-mono-tabular text-[var(--mt-text)]">
                    {unlockTimeFormatted ?? `in ~${resolved.unlockInLabel}`}
                  </span>
                  {unlockTimeFormatted ? ` (~${resolved.unlockInLabel})` : ''}.
                </>
              )}
            </span>
          </div>
          {!resolved.didFallback && (
            <button
              type="button"
              onClick={() => setCategory('Highest CCU')}
              className="text-[var(--mt-accent-ink)] font-medium hover:underline whitespace-nowrap"
            >
              View Highest CCU
            </button>
          )}
        </div>
      )}

      {/* Category tabs */}
      <div className="flex flex-wrap gap-1.5 p-1.5 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)]">
        {TRENDING_CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`px-3 py-1.5 rounded-[4px] text-xs font-medium transition-colors whitespace-nowrap ${
              category === cat
                ? 'bg-[var(--mt-elevated)] text-[var(--mt-text)] border border-[var(--mt-border)]'
                : 'text-[var(--mt-muted)] hover:text-[var(--mt-text)]'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Methodology disclosure — explicit weights summing to 100% */}
      <div
        data-testid="trending-methodology"
        className="px-4 py-3 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] flex items-start gap-2.5 text-xs text-[var(--mt-muted)]"
      >
        <Info className="w-4 h-4 text-[var(--mt-accent-ink)] shrink-0 mt-0.5" strokeWidth={1.75} />
        <div>
          <span className="font-medium text-[var(--mt-text)]">Ranking weights: </span>
          {category === 'Trending Now' &&
            '35% CCU growth % + 30% log-scaled absolute CCU gain + 20% snapshot growth consistency + 15% growth acceleration (100% total). Games without baseline snapshots spanning the active window are excluded.'}
          {category === 'Fastest Growing' &&
            `75% CCU growth % + 25% log-scaled absolute CCU gain (100% total) over the active ${activeWindowLabel} snapshot interval.`}
          {category === 'Biggest CCU Increase' &&
            `100% absolute concurrent player net increase over the active ${activeWindowLabel} interval.`}
          {category === 'Highest CCU' &&
            '100% latest recorded concurrent player count.'}
          {category === 'New Trending Games' &&
            '60% CCU growth % + 40% log-scaled absolute CCU gain (100% total) for experiences created within the last 180 days with positive growth.'}
          {category === 'Rising Small Games' &&
            '70% CCU growth % + 30% snapshot growth consistency (100% total) for experiences at or below 5,000 CCU growing at least +5%.'}
          {category === 'Returning Popular Games' &&
            '60% CCU growth % + 40% historical peak scale (100% total) for experiences recovering above +5% while currently below 85% of peak CCU.'}
          {category === 'Most Consistent Growth' &&
            '70% snapshot growth consistency + 30% CCU growth % (100% total) for experiences with >= 55% positive intervals and positive net window growth.'}
        </div>
      </div>

      {/* Ranked Table */}
      <div className="rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="bg-[var(--mt-sidebar)] border-b border-[var(--mt-border)] text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--mt-muted)]">
            <tr>
              <th className="py-2.5 px-4 font-medium w-12">Rank</th>
              <th className="py-2.5 px-3 font-medium">Experience</th>
              <th className="py-2.5 px-3 font-medium">Genre</th>
              <th className="py-2.5 px-3 font-medium text-right">Current CCU</th>
              <th
                data-testid="trending-delta-header"
                className="py-2.5 px-3 font-medium text-right normal-case"
              >
                {activeWindowLabel} Δ
              </th>
              <th
                data-testid="trending-growth-header"
                className="py-2.5 px-3 font-medium text-right normal-case"
              >
                {activeWindowLabel} growth
              </th>
              <th
                data-testid="trending-snapshots-header"
                className="py-2.5 px-3 font-medium text-right"
              >
                Snapshots
              </th>
              <th className="py-2.5 px-3 font-medium text-right">Consistency</th>
              <th className="py-2.5 px-3 font-medium text-right">Like %</th>
              <th className="py-2.5 px-4 font-medium text-right" aria-label="Row actions" />
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--mt-border)]">
            {ranked.length === 0 ? (
              <tr>
                <td colSpan={10} className="py-10 text-center text-[var(--mt-muted)]">
                  Needs 2+ trusted snapshots spanning {requestedWindow}
                  {minCcu > 0 ? ` with at least ${formatExactNumber(minCcu)} CCU` : ''} to rank {category}. Switch to Highest CCU or wait for the next poll cycle.
                </td>
              </tr>
            ) : (
              ranked.map((entry, idx) => {
                const hasConsistency =
                  entry.game.metrics.snapshotCount >= 3 &&
                  entry.game.metrics.growthConsistency !== null &&
                  entry.game.metrics.consistencyIntervals > 0;
                return (
                  <tr
                    key={entry.game.id}
                    className="mt-table-row"
                  >
                    <td className="py-2.5 px-4 font-mono-tabular text-[var(--mt-muted)]">
                      #{formatExactNumber(idx + 1)}
                    </td>
                    <td className="py-2.5 px-3">
                      <button
                        type="button"
                        onClick={() => navigateTo('game-detail', entry.game.universeId)}
                        className="flex items-center gap-2.5 text-left hover:text-[var(--mt-accent-ink)]"
                      >
                        <GameArtwork
                          name={entry.game.name}
                          genre={entry.game.genre}
                          universeId={entry.game.universeId}
                          iconUrl={entry.game.iconUrl}
                          thumbnailUrl={entry.game.thumbnailUrl}
                          className="w-7 h-7 rounded-[3px] shrink-0"
                        />
                        <div>
                          <div className="font-medium text-[var(--mt-text)]">
                            {entry.game.name}
                          </div>
                          <div className="text-[11px] text-[var(--mt-muted)]">
                            {entry.game.creatorName}
                          </div>
                        </div>
                      </button>
                    </td>
                    <td className="py-2.5 px-3 text-[var(--mt-muted)]">{entry.game.genre}</td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono-tabular font-semibold ${
                        entry.game.playing === null ? 'text-[var(--mt-muted)]' : ''
                      }`}
                    >
                      {formatCompactNumber(entry.game.playing)}
                    </td>
                    <td
                      title={
                        entry.deltaAbs === null
                          ? `Requires 2+ trusted snapshots spanning ${activeWindowLabel}`
                          : undefined
                      }
                      className={`py-2.5 px-3 text-right font-mono-tabular ${
                        entry.deltaAbs === null
                          ? 'text-[var(--mt-muted)] cursor-help'
                          : entry.deltaAbs >= 0
                          ? 'text-[var(--mt-green)]'
                          : 'text-[var(--mt-red)]'
                      }`}
                    >
                      {entry.deltaAbs !== null
                        ? `${entry.deltaAbs >= 0 ? '+' : ''}${formatCompactNumber(entry.deltaAbs)}`
                        : '—'}
                    </td>
                    <td
                      title={
                        entry.growthPct === null
                          ? `Requires 2+ trusted snapshots spanning ${activeWindowLabel}`
                          : undefined
                      }
                      className={`py-2.5 px-3 text-right font-mono-tabular font-semibold ${
                        entry.growthPct === null
                          ? 'text-[var(--mt-muted)] cursor-help'
                          : entry.growthPct >= 0
                          ? 'text-[var(--mt-green)]'
                          : 'text-[var(--mt-red)]'
                      }`}
                    >
                      {formatPercent(entry.growthPct, true)}
                    </td>
                    <td
                      data-testid="trending-snapshots-cell"
                      title={`${formatExactNumber(entry.game.metrics.snapshotCount)} trusted snapshot${entry.game.metrics.snapshotCount === 1 ? '' : 's'} recorded`}
                      className="py-2.5 px-3 text-right font-mono-tabular text-[var(--mt-muted)]"
                    >
                      {formatExactNumber(entry.game.metrics.snapshotCount)}
                    </td>
                    <td
                      data-testid="trending-consistency-cell"
                      title={
                        !hasConsistency
                          ? 'Requires 3+ trusted snapshots to measure consistency'
                          : `${formatExactNumber(entry.game.metrics.positiveGrowthPeriods)} of ${formatExactNumber(entry.game.metrics.consistencyIntervals)} consecutive intervals had rising CCU`
                      }
                      className={`py-2.5 px-3 text-right font-mono-tabular ${
                        !hasConsistency ? 'text-[var(--mt-muted)] cursor-help' : ''
                      }`}
                    >
                      {hasConsistency ? (
                        <span className="inline-flex flex-col items-end leading-tight">
                          <span>{formatPercent(entry.game.metrics.growthConsistency)}</span>
                          <span
                            data-testid="trending-consistency-sample"
                            className="text-[10px] text-[var(--mt-muted)]"
                          >
                            {formatExactNumber(entry.game.metrics.positiveGrowthPeriods)}/
                            {formatExactNumber(entry.game.metrics.consistencyIntervals)} intervals
                          </span>
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td
                      title={
                        entry.game.metrics.likeRatio === null
                          ? 'Votes not reported by Roblox API'
                          : undefined
                      }
                      className={`py-2.5 px-3 text-right font-mono-tabular ${
                        entry.game.metrics.likeRatio === null ? 'text-[var(--mt-muted)] cursor-help' : ''
                      }`}
                    >
                      {formatPercent(entry.game.metrics.likeRatio)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <QuickActionsMenu game={entry.game} compact />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
