import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowUpRight,
  Bell,
  Clock,
  MoreHorizontal,
  RefreshCw,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  buildCatalogTokenFrequency,
  buildGenreCcuShare,
  buildHonestCcuTimeline,
  calculateSameGamesCcuDelta,
  formatCompactNumber,
  formatExactNumber,
  formatPercent,
  formatTrendingWindowShort,
  formatUnlockTime,
  formatVisitsPerCcu,
  getLatestSyncIso,
  getThresholdAlertEntries,
  isModuleDataOlderThanGlobal,
  pluralize,
  rankActiveLeaders,
  reconcileIndexMetrics,
  resolveTrendingWindow,
  scoreHiddenGem,
} from '../lib/analytics';
import {
  CcuSparkline,
  DeltaCell,
  FreshnessStamp,
  MetricNumber,
} from '../components/AnalyticsPrimitives';
import { GameArtwork } from '../components/GameArtwork';
import { QuickActionsMenu } from '../components/QuickActionsMenu';
import type { TrendingWindow } from '../types/mt';

type MoverTab = 'movers' | 'leaders' | 'gems';
type ShortMoverWindow = '10m' | '30m' | '1h';

const SHORT_MOVER_WINDOWS: Array<{ id: ShortMoverWindow; label: string }> = [
  { id: '10m', label: '10 min' },
  { id: '30m', label: '30 min' },
  { id: '1h', label: '1h' },
];

export const OverviewView: React.FC = () => {
  const {
    games,
    preferences,
    notifications,
    alerts,
    watchlist,
    indexProgress,
    navigateTo,
    setDatabaseNeedsGenreOnly,
    refreshAllSnapshots,
  } = useWorkspace();

  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<MoverTab>('leaders');
  const [moversWindow, setMoversWindow] = useState<ShortMoverWindow>('1h');

  const summary = useMemo(
    () => reconcileIndexMetrics(games, preferences.ccuIntervalMinutes),
    [games, preferences.ccuIntervalMinutes]
  );

  const sameGamesDelta = useMemo(() => calculateSameGamesCcuDelta(games), [games]);

  const timeline = useMemo(() => buildHonestCcuTimeline(games), [games]);

  // Top Movers uses the exact same Trending ranking engine for 10m / 30m / 1h windows
  const resolvedMovers = useMemo(
    () => resolveTrendingWindow(games, 'Trending Now', moversWindow as TrendingWindow, Date.now(), 1000),
    [games, moversWindow]
  );

  const activeMoverWindowLabel = formatTrendingWindowShort(resolvedMovers.effectiveWindow);
  const topMoverEntries = useMemo(() => resolvedMovers.entries.slice(0, 8), [resolvedMovers.entries]);

  const activeLeaders = useMemo(() => rankActiveLeaders(games, 8), [games]);

  const gemLeaders = useMemo(() => {
    const corpus = buildCatalogTokenFrequency(games);
    return games
      .filter((g) => (g.playing ?? 0) >= 50)
      .map((g) => scoreHiddenGem(g, preferences.hiddenGemWeights, Date.now(), corpus))
      .sort((a, b) => b.overallScore - a.overallScore)
      .slice(0, 8);
  }, [games, preferences.hiddenGemWeights]);

  const genreBreakdown = useMemo(() => buildGenreCcuShare(games, 10), [games]);

  const widgets = preferences.overviewWidgets ?? {};
  const showActiveLeaders = widgets.activeLeaders !== false;
  const showCcuTrajectory = widgets.ccuTrajectory !== false;
  const showGenreShare = widgets.genreShare !== false;
  const showThresholdAlerts = widgets.thresholdAlerts !== false;
  const showSnapshotFeed = widgets.snapshotFeed !== false;

  const recentSnapshotActivity = useMemo(() => {
    return [...games]
      .filter((g) => g.lastSyncedAt)
      .sort(
        (a, b) =>
          new Date(b.lastSyncedAt ?? 0).getTime() - new Date(a.lastSyncedAt ?? 0).getTime()
      )
      .slice(0, 6);
  }, [games]);

  const handleCollectSnapshots = async () => {
    setRefreshing(true);
    try {
      await refreshAllSnapshots();
    } finally {
      setRefreshing(false);
    }
  };

  const showingMoversWithData = activeTab === 'movers' && topMoverEntries.length > 0;
  const showingMoversWithoutData = activeTab === 'movers' && topMoverEntries.length === 0;
  const tableRowsForStaleCheck = showingMoversWithData
    ? topMoverEntries.map((e) => e.game)
    : activeLeaders;

  const hasMultiPointHistory = summary.withMultiPointHistory > 0;
  const tableLatestSyncIso = useMemo(
    () => getLatestSyncIso(tableRowsForStaleCheck),
    [tableRowsForStaleCheck]
  );
  const showTableStaleStamp = isModuleDataOlderThanGlobal(
    tableLatestSyncIso,
    summary.latestSyncIso
  );
  const showSeriesStaleStamp = isModuleDataOlderThanGlobal(
    timeline.latestAt,
    summary.latestSyncIso
  );

  const recentAlerts = useMemo(
    () => getThresholdAlertEntries(notifications, alerts, games),
    [notifications, alerts, games]
  );

  const moverUnlockLabel = useMemo(
    () => formatUnlockTime(resolvedMovers.unlockAtIso),
    [resolvedMovers.unlockAtIso]
  );

  const addedMarkers = useMemo(
    () => timeline.points.filter((pt) => pt.addedGamesCount > 0 && !pt.isGap),
    [timeline.points]
  );

  const sameGamesDeltaColor =
    !sameGamesDelta || Math.abs(sameGamesDelta.pct) < 1
      ? 'text-[var(--mt-muted)]'
      : sameGamesDelta.pct > 0
      ? 'text-[var(--mt-green)]'
      : 'text-[var(--mt-red)]';

  return (
    <div className="space-y-6">
      {/* DOMINANT MODULE: Market Pulse Strip (rule-delimited, no uniform KPI card grid) */}
      <section className="pb-5 border-b border-[var(--mt-border)]">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-[11px] font-mono-tabular text-[var(--mt-muted)] uppercase tracking-wider">
                Market Pulse
              </span>
            </div>

            <div className="mt-2 flex flex-wrap items-baseline gap-x-6 gap-y-2">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <span
                  data-testid="overview-hero-ccu"
                  className="font-hero-number font-semibold text-4xl sm:text-[42px] leading-none text-[var(--mt-text)]"
                >
                  <MetricNumber value={summary.totalCcu} />
                </span>
                <span
                  data-testid="overview-hero-label"
                  className="text-xs font-medium text-[var(--mt-muted)]"
                >
                  Tracked CCU · {pluralize(indexProgress.indexedCount, 'game')}
                </span>
                {sameGamesDelta && (
                  <span
                    data-testid="overview-same-games-delta"
                    title={`Compared across the exact same ${formatExactNumber(sameGamesDelta.cohortCount)} experiences present ${sameGamesDelta.windowLabel} ago (${formatExactNumber(sameGamesDelta.baselineCcu)} → ${formatExactNumber(sameGamesDelta.currentCcu)} CCU)`}
                    className={`text-xs font-mono-tabular font-medium ${sameGamesDeltaColor}`}
                  >
                    {formatPercent(sameGamesDelta.pct, true)} vs {sameGamesDelta.windowLabel} ago, same{' '}
                    {formatExactNumber(sameGamesDelta.cohortCount)}{' '}
                    {sameGamesDelta.cohortCount === 1 ? 'game' : 'games'}
                  </span>
                )}
              </div>

              {/* Supporting inline tape metrics separated by hairline dividers */}
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[var(--mt-muted)]">Lifetime Visits</span>
                  <MetricNumber
                    value={summary.totalVisits}
                    className="font-semibold text-[var(--mt-text)]"
                  />
                </div>

                <span className="text-[var(--mt-border)]" aria-hidden="true">|</span>

                <div className="flex items-baseline gap-1.5">
                  <span className="text-[var(--mt-muted)]">Avg Like</span>
                  {summary.avgLikeRatio !== null ? (
                    <span className="font-mono-tabular font-semibold text-[var(--mt-text)]">
                      {summary.avgLikeRatio.toFixed(1)}%
                    </span>
                  ) : (
                    <span className="text-[11px] text-[var(--mt-muted)]">Awaiting votes</span>
                  )}
                </div>

                <span className="text-[var(--mt-border)]" aria-hidden="true">|</span>

                <div className="flex items-baseline gap-1.5">
                  <span className="text-[var(--mt-muted)]">Watchlist</span>
                  <button
                    type="button"
                    onClick={() => navigateTo('watchlist')}
                    className="font-mono-tabular font-semibold text-[var(--mt-accent-ink)] hover:underline"
                  >
                    {formatExactNumber(watchlist.length)}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigateTo('analyze')}
              className="h-8 px-3 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] text-xs font-medium text-[var(--mt-text)] hover:border-[var(--mt-accent)] transition-colors"
            >
              Screen {formatExactNumber(summary.totalIndexed)} Games
            </button>
            <button
              type="button"
              onClick={handleCollectSnapshots}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[4px] bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] text-xs font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
                strokeWidth={1.75}
              />
              <span>{refreshing ? 'Collecting...' : 'Collect Snapshot'}</span>
            </button>
          </div>
        </div>

        {/* Honest 24h Momentum Strip */}
        <div className="mt-4 pt-3 border-t border-[var(--mt-border-subtle)] flex flex-wrap items-center justify-between gap-3 text-xs">
          {summary.with24hBaseline > 0 ? (
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
              <div className="flex items-center gap-2">
                <span className="text-[var(--mt-muted)]">Trending (24h &ge; +10%)</span>
                <span className="font-mono-tabular font-semibold text-[var(--mt-accent-ink)]">
                  {formatExactNumber(summary.trendingCount)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[var(--mt-muted)]">Gaining 24h</span>
                <span className="font-mono-tabular font-semibold text-[var(--mt-green)]">
                  {formatExactNumber(summary.gaining24h)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[var(--mt-muted)]">Losing 24h</span>
                <span className="font-mono-tabular font-semibold text-[var(--mt-red)]">
                  {formatExactNumber(summary.losing24h)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[var(--mt-muted)]">24h Coverage</span>
                <span className="font-mono-tabular text-[var(--mt-text)]">
                  {formatExactNumber(summary.with24hBaseline)} / {formatExactNumber(summary.totalIndexed)}
                </span>
              </div>
            </div>
          ) : (
            <div
              data-testid="overview-24h-banner"
              className="flex flex-wrap items-center gap-2 text-xs text-[var(--mt-muted)]"
            >
              <Clock className="w-3.5 h-3.5 text-[var(--mt-accent-ink)] shrink-0" strokeWidth={1.75} />
              <span>{summary.missingHistoryReason}.</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => navigateTo('database')}
            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--mt-muted)] hover:text-[var(--mt-text)] transition-colors"
          >
            <span>Open full database</span>
            <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </section>

      {/* ASYMMETRIC WORKING LAYOUT: 8-col primary scouting desk / 4-col structural intelligence rail */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT 8 COLUMNS: Primary Working Table + Honest CCU Trajectory */}
        <div className="xl:col-span-8 space-y-6 min-w-0">
          {/* Dense Scouting Table */}
          {showActiveLeaders && (
            <section>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-2.5">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1 border-b border-transparent">
                    <button
                      type="button"
                      data-testid="overview-tab-leaders"
                      onClick={() => setActiveTab('leaders')}
                      className={`px-2.5 py-1 rounded-[4px] text-xs font-medium transition-colors ${
                        activeTab === 'leaders'
                          ? 'bg-[var(--mt-highlight)] text-[var(--mt-accent-fg)] font-semibold'
                          : 'text-[var(--mt-muted)] hover:text-[var(--mt-text)]'
                      }`}
                    >
                      Active Leaders
                    </button>
                    <button
                      type="button"
                      data-testid="overview-tab-movers"
                      onClick={() => setActiveTab('movers')}
                      className={`px-2.5 py-1 rounded-[4px] text-xs font-medium transition-colors ${
                        activeTab === 'movers'
                          ? 'bg-[var(--mt-highlight)] text-[var(--mt-accent-fg)] font-semibold'
                          : 'text-[var(--mt-muted)] hover:text-[var(--mt-text)]'
                      }`}
                    >
                      Top Movers
                    </button>
                    <button
                      type="button"
                      data-testid="overview-tab-gems"
                      onClick={() => setActiveTab('gems')}
                      className={`px-2.5 py-1 rounded-[4px] text-xs font-medium transition-colors ${
                        activeTab === 'gems'
                          ? 'bg-[var(--mt-highlight)] text-[var(--mt-accent-fg)] font-semibold'
                          : 'text-[var(--mt-muted)] hover:text-[var(--mt-text)]'
                      }`}
                    >
                      Breakout Gems
                    </button>
                  </div>

                  {activeTab === 'movers' && (
                    <div
                      role="group"
                      aria-label="Top Movers window"
                      className="inline-flex items-center p-0.5 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)]"
                    >
                      {SHORT_MOVER_WINDOWS.map((w) => {
                        const isEffective = resolvedMovers.effectiveWindow === w.id && topMoverEntries.length > 0;
                        const isSelected = moversWindow === w.id;
                        return (
                          <button
                            key={w.id}
                            type="button"
                            data-testid={`overview-movers-window-${w.id}`}
                            onClick={() => setMoversWindow(w.id)}
                            className={`px-2 py-0.5 rounded-[3px] text-[11px] font-medium whitespace-nowrap transition-colors ${
                              isEffective || (isSelected && topMoverEntries.length === 0)
                                ? 'bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] font-semibold'
                                : 'text-[var(--mt-muted)] hover:text-[var(--mt-text)]'
                            }`}
                          >
                            {w.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {showTableStaleStamp && (
                  <div className="flex items-center gap-3">
                    <FreshnessStamp iso={tableLatestSyncIso} label="Tape" showDot={false} />
                  </div>
                )}
              </div>

              {activeTab === 'movers' && resolvedMovers.didFallback && topMoverEntries.length > 0 && (
                <div className="mb-2.5 px-3 py-2 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] text-xs text-[var(--mt-muted)]">
                  Showing <strong className="text-[var(--mt-text)]">{activeMoverWindowLabel}</strong> movers (same ranking as Trending).{' '}
                  {formatTrendingWindowShort(moversWindow)} window unlocks {moverUnlockLabel ?? 'after more snapshots'}.
                </div>
              )}

              {showingMoversWithoutData && (
                <div className="mb-2.5 px-3 py-2 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] text-xs text-[var(--mt-muted)]">
                  No {formatTrendingWindowShort(moversWindow)} mover pairs recorded yet
                  {moverUnlockLabel ? ` (${formatTrendingWindowShort(moversWindow)} window unlocks ${moverUnlockLabel})` : ''}. Showing top active experiences by live CCU.
                </div>
              )}

              <div className="rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] overflow-x-auto">
                {activeTab === 'gems' ? (
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-[var(--mt-sidebar)] border-b border-[var(--mt-border)] text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--mt-muted)]">
                      <tr>
                        <th className="py-2 pl-3 pr-2 font-medium">Experience</th>
                        <th className="py-2 px-2 font-medium text-right">Score</th>
                        <th className="py-2 px-2 font-medium text-right">CCU</th>
                        <th className="py-2 px-2 font-medium text-right">Visits:CCU</th>
                        <th className="py-2 px-2 font-medium text-right">Like %</th>
                        <th className="py-2 px-2 font-medium">Signal</th>
                        <th className="py-2 pl-2 pr-3 font-medium text-right w-10" aria-label="Row actions">
                          <MoreHorizontal className="w-3.5 h-3.5 ml-auto text-[var(--mt-muted)]/70" strokeWidth={1.75} aria-hidden="true" />
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--mt-border-subtle)] text-xs">
                      {gemLeaders.map((gem) => {
                        const ratioText = formatVisitsPerCcu(gem.game.visits, gem.game.playing);
                        return (
                          <tr key={gem.game.id} className="mt-table-row">
                            <td className="py-2 pl-3 pr-2 max-w-[240px]">
                              <button
                                type="button"
                                onClick={() => navigateTo('game-detail', gem.game.universeId)}
                                className="flex items-center gap-2 text-left min-w-0 group"
                              >
                                <GameArtwork
                                  name={gem.game.name}
                                  genre={gem.game.genre}
                                  universeId={gem.game.universeId}
                                  iconUrl={gem.game.iconUrl}
                                  thumbnailUrl={gem.game.thumbnailUrl}
                                  className="w-7 h-7 rounded-[3px] shrink-0"
                                />
                                <div className="min-w-0">
                                  <div className="font-medium text-[var(--mt-text)] group-hover:text-[var(--mt-accent-ink)] truncate">
                                    {gem.game.name}
                                  </div>
                                  <div className="text-[11px] text-[var(--mt-muted)] truncate">
                                    {gem.game.genre} · {gem.game.creatorName}
                                  </div>
                                </div>
                              </button>
                            </td>
                            <td className="py-2 px-2 text-right font-mono-tabular font-semibold text-[var(--mt-accent-ink)]">
                              {gem.overallScore.toFixed(1)}
                            </td>
                            <td className="py-2 px-2 text-right">
                              <MetricNumber value={gem.game.playing} className="text-[var(--mt-text)]" />
                            </td>
                            <td className="py-2 px-2 text-right font-mono-tabular text-[var(--mt-text)]">
                              {ratioText ?? (
                                <span title="Requires non-zero CCU and lifetime visits" className="text-[var(--mt-muted)]">
                                  —
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-2 text-right font-mono-tabular text-[var(--mt-text)]">
                              {gem.game.metrics.likeRatio !== null
                                ? `${gem.game.metrics.likeRatio.toFixed(1)}%`
                                : (
                                  <span title="No Roblox vote totals returned yet" className="text-[var(--mt-muted)]">
                                    —
                                  </span>
                                )}
                            </td>
                            <td className="py-2 px-2 text-[11px] text-[var(--mt-muted)] max-w-[160px] truncate">
                              {gem.signals[0] ?? 'Tracked'}
                            </td>
                            <td className="py-2 pl-2 pr-3 text-right">
                              <QuickActionsMenu game={gem.game} compact />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                ) : showingMoversWithData ? (
                  <table className="w-full text-left border-collapse" data-testid="overview-movers-table">
                    <thead className="bg-[var(--mt-sidebar)] border-b border-[var(--mt-border)] text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--mt-muted)]">
                      <tr>
                        <th className="py-2 pl-3 pr-2 font-medium w-8 text-right">#</th>
                        <th className="py-2 px-2 font-medium">Experience</th>
                        <th className="py-2 px-2 font-medium text-right">CCU</th>
                        <th className="py-2 px-2 font-medium text-right normal-case">
                          {activeMoverWindowLabel} Δ
                        </th>
                        <th className="py-2 px-2 font-medium text-right normal-case">
                          {activeMoverWindowLabel} growth
                        </th>
                        <th className="py-2 px-2 font-medium">Trend</th>
                        <th className="py-2 px-2 font-medium text-right">Like %</th>
                        <th className="py-2 pl-2 pr-3 font-medium text-right w-10" aria-label="Row actions">
                          <MoreHorizontal className="w-3.5 h-3.5 ml-auto text-[var(--mt-muted)]/70" strokeWidth={1.75} aria-hidden="true" />
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--mt-border-subtle)] text-xs">
                      {topMoverEntries.map((entry, idx) => {
                        const g = entry.game;
                        return (
                          <tr key={g.id} className="mt-table-row">
                            <td className="py-2 pl-3 pr-2 text-right font-mono-tabular text-[11px] text-[var(--mt-muted)]">
                              {idx + 1}
                            </td>
                            <td className="py-2 px-2 max-w-[240px]">
                              <button
                                type="button"
                                onClick={() => navigateTo('game-detail', g.universeId)}
                                className="flex items-center gap-2 text-left min-w-0 group"
                              >
                                <GameArtwork
                                  name={g.name}
                                  genre={g.genre}
                                  universeId={g.universeId}
                                  iconUrl={g.iconUrl}
                                  thumbnailUrl={g.thumbnailUrl}
                                  className="w-7 h-7 rounded-[3px] shrink-0"
                                />
                                <div className="min-w-0">
                                  <div className="font-medium text-[var(--mt-text)] group-hover:text-[var(--mt-accent-ink)] truncate">
                                    {g.name}
                                  </div>
                                  <div className="text-[11px] text-[var(--mt-muted)] truncate">
                                    {g.genre} · {g.creatorName}
                                  </div>
                                </div>
                              </button>
                            </td>
                            <td className="py-2 px-2 text-right">
                              <MetricNumber
                                value={g.playing}
                                className="font-semibold text-[var(--mt-text)]"
                              />
                            </td>
                            <td
                              className={`py-2 px-2 text-right font-mono-tabular ${
                                entry.deltaAbs === null
                                  ? 'text-[var(--mt-muted)]'
                                  : entry.deltaAbs >= 0
                                  ? 'text-[var(--mt-green)]'
                                  : 'text-[var(--mt-red)]'
                              }`}
                            >
                              {entry.deltaAbs !== null
                                ? `${entry.deltaAbs >= 0 ? '+' : ''}${formatCompactNumber(entry.deltaAbs)}`
                                : '—'}
                            </td>
                            <td className="py-2 px-2 text-right">
                              <DeltaCell
                                pct={entry.growthPct}
                                abs={entry.deltaAbs}
                                windowLabel={activeMoverWindowLabel}
                                compactEmpty
                              />
                            </td>
                            <td className="py-2 px-2">
                              <CcuSparkline snapshots={g.snapshots} width={52} height={18} compactEmpty />
                            </td>
                            <td className="py-2 px-2 text-right font-mono-tabular text-[var(--mt-text)]">
                              {g.metrics.likeRatio !== null
                                ? `${g.metrics.likeRatio.toFixed(1)}%`
                                : <span className="text-[var(--mt-muted)]">—</span>}
                            </td>
                            <td className="py-2 pl-2 pr-3 text-right">
                              <QuickActionsMenu game={g} compact />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full text-left border-collapse" data-testid="overview-leaders-table">
                    <thead className="bg-[var(--mt-sidebar)] border-b border-[var(--mt-border)] text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--mt-muted)]">
                      <tr>
                        <th className="py-2 pl-3 pr-2 font-medium w-8 text-right">#</th>
                        <th className="py-2 px-2 font-medium">Experience</th>
                        <th className="py-2 px-2 font-medium text-right">CCU</th>
                        {hasMultiPointHistory && (
                          <>
                            <th className="py-2 px-2 font-medium text-right">24h</th>
                            <th className="py-2 px-2 font-medium">Trend</th>
                          </>
                        )}
                        <th className="py-2 px-2 font-medium text-right">Visits:CCU</th>
                        <th className="py-2 px-2 font-medium text-right">Like %</th>
                        <th className="py-2 pl-2 pr-3 font-medium text-right w-10" aria-label="Row actions">
                          <MoreHorizontal className="w-3.5 h-3.5 ml-auto text-[var(--mt-muted)]/70" strokeWidth={1.75} aria-hidden="true" />
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--mt-border-subtle)] text-xs">
                      {activeLeaders.map((g, idx) => {
                        const ratioText = formatVisitsPerCcu(g.visits, g.playing);
                        return (
                          <tr key={g.id} className="mt-table-row">
                            <td className="py-2 pl-3 pr-2 text-right font-mono-tabular text-[11px] text-[var(--mt-muted)]">
                              {idx + 1}
                            </td>
                            <td className="py-2 px-2 max-w-[240px]">
                              <button
                                type="button"
                                onClick={() => navigateTo('game-detail', g.universeId)}
                                className="flex items-center gap-2 text-left min-w-0 group"
                              >
                                <GameArtwork
                                  name={g.name}
                                  genre={g.genre}
                                  universeId={g.universeId}
                                  iconUrl={g.iconUrl}
                                  thumbnailUrl={g.thumbnailUrl}
                                  className="w-7 h-7 rounded-[3px] shrink-0"
                                />
                                <div className="min-w-0">
                                  <div className="font-medium text-[var(--mt-text)] group-hover:text-[var(--mt-accent-ink)] truncate">
                                    {g.name}
                                  </div>
                                  <div className="text-[11px] text-[var(--mt-muted)] truncate">
                                    {g.genre} · {g.creatorName}
                                  </div>
                                </div>
                              </button>
                            </td>
                            <td className="py-2 px-2 text-right">
                              <MetricNumber
                                value={g.playing}
                                className="font-semibold text-[var(--mt-text)]"
                              />
                            </td>
                            {hasMultiPointHistory && (
                              <>
                                <td className="py-2 px-2 text-right">
                                  <DeltaCell
                                    pct={g.metrics.ccuGrowthPct24h}
                                    abs={g.metrics.ccuChange24h}
                                    windowLabel="24h"
                                    compactEmpty
                                  />
                                </td>
                                <td className="py-2 px-2">
                                  <CcuSparkline snapshots={g.snapshots} width={52} height={18} compactEmpty />
                                </td>
                              </>
                            )}
                            <td
                              title={
                                g.visits !== null && g.playing !== null
                                  ? `${formatExactNumber(g.visits)} visits / ${formatExactNumber(g.playing)} CCU`
                                  : undefined
                              }
                              className="py-2 px-2 text-right font-mono-tabular text-[var(--mt-text)]"
                            >
                              {ratioText ?? <span className="text-[var(--mt-muted)]">—</span>}
                            </td>
                            <td className="py-2 px-2 text-right font-mono-tabular text-[var(--mt-text)]">
                              {g.metrics.likeRatio !== null
                                ? `${g.metrics.likeRatio.toFixed(1)}%`
                                : <span className="text-[var(--mt-muted)]">—</span>}
                            </td>
                            <td className="py-2 pl-2 pr-3 text-right">
                              <QuickActionsMenu game={g} compact />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </section>
          )}

          {/* Fixed-Cohort Aggregate CCU Snapshot Timeline */}
          {showCcuTrajectory && (
            <section className={showActiveLeaders ? 'pt-4 border-t border-[var(--mt-border)]' : ''}>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h2 className="font-display font-semibold text-sm text-[var(--mt-text)]">
                    Indexed CCU Trajectory
                  </h2>
                  <p
                    data-testid="overview-trajectory-subtitle"
                    className="text-xs text-[var(--mt-muted)] mt-0.5"
                  >
                    {timeline.hasMultiPointHistory && timeline.earliestAt
                      ? `Fixed cohort of ${pluralize(timeline.cohortSize, 'game')} present at start of window (${new Date(timeline.earliestAt).toLocaleString()}).${
                          timeline.totalAddedGames > 0
                            ? ` +${formatExactNumber(timeline.totalAddedGames)} games added later are marked and excluded from the line.`
                            : ''
                        }${
                          timeline.gapCount > 0
                            ? ` ${formatExactNumber(timeline.gapCount)} collection gap(s) marked explicitly.`
                            : ''
                        }`
                      : 'Starts at the first recorded snapshot for a fixed cohort; no synthetic zero padding.'}
                  </p>
                </div>
                {showSeriesStaleStamp && (
                  <FreshnessStamp iso={timeline.latestAt} label="Series" showDot={false} />
                )}
              </div>

              {timeline.hasMultiPointHistory ? (
                <div className="h-[220px] rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] p-3">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={timeline.points} margin={{ top: 14, right: 26, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="mtAccentArea" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--mt-graphic)" stopOpacity={0.28} />
                          <stop offset="100%" stopColor="var(--mt-graphic)" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        stroke="var(--mt-border-subtle)"
                        strokeDasharray="2 2"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: 'var(--mt-muted)', fontSize: 11, fontFamily: 'var(--font-mono)' }}
                        axisLine={{ stroke: 'var(--mt-border)' }}
                        tickLine={false}
                        minTickGap={24}
                      />
                      <YAxis
                        tickFormatter={(v: number) => formatCompactNumber(v)}
                        tick={{ fill: 'var(--mt-muted)', fontSize: 11, fontFamily: 'var(--font-mono)' }}
                        axisLine={false}
                        tickLine={false}
                        width={56}
                      />
                      {addedMarkers.map((pt) => (
                        <ReferenceLine
                          key={`added-${pt.timestampMs}`}
                          x={pt.label}
                          stroke="var(--mt-muted)"
                          strokeDasharray="3 3"
                          strokeOpacity={0.65}
                          label={{
                            value: `+${formatExactNumber(pt.addedGamesCount)}`,
                            position: 'insideTopRight',
                            fill: 'var(--mt-muted)',
                            fontSize: 10,
                            fontFamily: 'var(--font-mono)',
                          }}
                        />
                      ))}
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload || !payload.length) return null;
                          const pt = payload[0].payload as (typeof timeline.points)[number];
                          return (
                            <div className="rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-sidebar)] px-3 py-2 text-xs shadow-lg">
                              <div className="font-mono-tabular text-[11px] text-[var(--mt-muted)]">
                                {pt.fullTimestamp}
                              </div>
                              {pt.isGap || pt.totalCcu === null ? (
                                <div className="mt-1 text-[var(--mt-red)] font-medium">
                                  Data gap (no snapshots collected)
                                </div>
                              ) : (
                                <>
                                  <div className="mt-1 font-mono-tabular font-semibold text-[var(--mt-accent-ink)]">
                                    {formatExactNumber(pt.totalCcu)} CCU
                                  </div>
                                  <div className="text-[11px] text-[var(--mt-muted)]">
                                    Fixed cohort: {formatExactNumber(pt.gamesReporting)} reporting
                                  </div>
                                  {pt.addedGamesCount > 0 && (
                                    <div className="mt-1 text-[11px] font-mono-tabular text-[var(--mt-text)]">
                                      +{formatExactNumber(pt.addedGamesCount)} games added to index (excluded from line)
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                          );
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="totalCcu"
                        stroke="var(--mt-accent-ink)"
                        strokeWidth={1.75}
                        fill="url(#mtAccentArea)"
                        connectNulls={false}
                        dot={{ r: 2.5, fill: 'var(--mt-accent-ink)', strokeWidth: 0 }}
                        activeDot={{ r: 4, fill: 'var(--mt-accent-ink)', stroke: 'var(--mt-bg)', strokeWidth: 1.5 }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] px-4 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-xs font-medium text-[var(--mt-text)]">
                      Baseline snapshot captured ({formatExactNumber(timeline.totalSnapshots)} readings at{' '}
                      <span className="font-mono-tabular text-[var(--mt-accent-ink)]">
                        {timeline.earliestAt
                          ? new Date(timeline.earliestAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : 'current sync'}
                      </span>
                      )
                    </div>
                    <p className="text-xs text-[var(--mt-muted)] max-w-xl">
                      Chart lines begin once 2 distinct snapshot intervals exist for the starting cohort. Collect another snapshot now
                      or wait for the next scheduled poll in {preferences.ccuIntervalMinutes}m.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCollectSnapshots}
                    disabled={refreshing}
                    className="text-xs font-medium text-[var(--mt-accent-ink)] hover:underline shrink-0 disabled:opacity-50"
                  >
                    {refreshing ? 'Collecting...' : 'Collect now'}
                  </button>
                </div>
              )}
            </section>
          )}
        </div>

        {/* RIGHT 4 COLUMNS: Genre Breakdown, Alerts That Matter, Recent Snapshot Log */}
        <aside className="xl:col-span-4 xl:pl-6 xl:border-l border-[var(--mt-border)] space-y-6">
          {/* Genre CCU Breakdown */}
          {showGenreShare && (
            <section data-testid="overview-genre-share">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-display font-semibold text-sm text-[var(--mt-text)]">
                  Genre CCU Share
                </h2>
                <span className="text-xs text-[var(--mt-muted)]">
                  <span className="font-mono-tabular">{formatExactNumber(summary.totalIndexed)}</span> games
                </span>
              </div>

              <div className="space-y-2.5">
                {genreBreakdown.map((row, idx) => (
                  <div key={row.genre} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`truncate ${
                            row.isUnclassified || row.isOther
                              ? 'text-[var(--mt-muted)] font-medium'
                              : 'text-[var(--mt-text)] font-medium'
                          }`}
                        >
                          {row.genre}
                        </span>
                        {row.isUnclassified && (
                          <button
                            type="button"
                            data-testid="overview-needs-genre-btn"
                            onClick={() => {
                              setDatabaseNeedsGenreOnly(true);
                              navigateTo('database');
                            }}
                            className="text-[11px] font-medium text-[var(--mt-accent-ink)] hover:underline underline-offset-2 shrink-0"
                          >
                            Needs genre &rarr;
                          </button>
                        )}
                      </div>
                      <div className="flex items-baseline gap-2.5 shrink-0 font-mono-tabular">
                        <span className="text-[11px] text-[var(--mt-muted)]">
                          {formatExactNumber(row.count)}
                        </span>
                        <MetricNumber
                          value={row.ccu}
                          className="text-[var(--mt-text)] font-medium w-16 text-right inline-block"
                        />
                        <span className="text-[11px] text-[var(--mt-muted)] w-10 text-right inline-block">
                          {row.sharePct.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                    <div className="h-1 w-full bg-[var(--mt-elevated)] rounded-[1px] overflow-hidden">
                      <div
                        className="h-full rounded-[1px]"
                        style={{
                          width: `${row.barPct}%`,
                          backgroundColor: idx === 0 ? 'var(--mt-accent-ink)' : 'var(--mt-graphic)',
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Alerts That Matter */}
          {showThresholdAlerts && (
            <section className={showGenreShare ? 'pt-5 border-t border-[var(--mt-border)]' : ''} data-testid="overview-threshold-alerts">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-1.5">
                  <Bell className="w-3.5 h-3.5 text-[var(--mt-muted)]" strokeWidth={1.75} />
                  <h2 className="font-display font-semibold text-sm text-[var(--mt-text)]">
                    Threshold Alerts (24h)
                  </h2>
                </div>
                <span className="text-xs text-[var(--mt-muted)]">
                  <span className="font-mono-tabular">{formatExactNumber(alerts.filter((a) => a.enabled).length)}</span>{' '}
                  {alerts.filter((a) => a.enabled).length === 1 ? 'rule' : 'rules'}
                </span>
              </div>

              {alerts.length === 0 ? (
                <p
                  data-testid="overview-alerts-empty"
                  className="text-xs text-[var(--mt-muted)] py-2"
                >
                  No alert rules yet. Set one from a game page.
                </p>
              ) : recentAlerts.length === 0 ? (
                <p className="text-xs text-[var(--mt-muted)] py-2">
                  No games crossed your alert threshold in 24h.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--mt-border-subtle)]">
                  {recentAlerts.slice(0, 4).map((entry) => (
                    <li key={entry.id} className="py-2 first:pt-0">
                      <button
                        type="button"
                        onClick={() =>
                          entry.universeId && navigateTo('game-detail', entry.universeId)
                        }
                        className="w-full text-left group"
                      >
                        <div className="text-xs text-[var(--mt-text)] group-hover:text-[var(--mt-accent-ink)] leading-snug">
                          {entry.line}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {/* Recent Snapshot Activity */}
          {showSnapshotFeed && (
            <section className={showGenreShare || showThresholdAlerts ? 'pt-5 border-t border-[var(--mt-border)]' : ''}>
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-display font-semibold text-sm text-[var(--mt-text)]">
                  Recent Snapshot Feed
                </h2>
                <span className="text-xs text-[var(--mt-muted)]">
                  Every <span className="font-mono-tabular">{preferences.ccuIntervalMinutes}m</span>
                </span>
              </div>

              <ul className="divide-y divide-[var(--mt-border-subtle)] text-xs">
                {recentSnapshotActivity.map((g) => (
                  <li key={g.id} className="py-2 first:pt-0 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => navigateTo('game-detail', g.universeId)}
                      className="text-left min-w-0 flex-1 group"
                    >
                      <div className="text-[var(--mt-text)] group-hover:text-[var(--mt-accent-ink)] truncate font-medium">
                        {g.name}
                      </div>
                      <div className="text-[11px] text-[var(--mt-muted)]">
                        <span className="font-mono-tabular">{formatExactNumber(g.metrics.snapshotCount)}</span> snap
                        {g.metrics.snapshotCount === 1 ? '' : 's'} ·{' '}
                        <span className="font-mono-tabular">
                          {g.lastSyncedAt
                            ? new Date(g.lastSyncedAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : 'Pending'}
                        </span>
                      </div>
                    </button>
                    <MetricNumber
                      value={g.playing}
                      className="text-xs text-[var(--mt-text)] shrink-0"
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
};
