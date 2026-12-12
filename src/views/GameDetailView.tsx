import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowLeft,
  Award,
  BellPlus,
  Bookmark,
  CheckCircle2,
  Coins,
  Download,
  ExternalLink,
  FolderPlus,
  GitCompare,
  Layers,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  buildCsv,
  formatAlertRuleInWords,
  formatCompactNumber,
  formatExactNumber,
  formatVisitsPerCcu,
  getAlertRuleStatusDisplay,
  getLatestSyncIso,
  isModuleDataOlderThanGlobal,
  isSystemEventNote,
  isTrustedSnapshot,
  scoreHiddenGem,
} from '../lib/analytics';
import {
  DeltaCell,
  FreshnessStamp,
  MetricNumber,
} from '../components/AnalyticsPrimitives';
import { GameArtwork } from '../components/GameArtwork';
import type { AlertType, NavSection, RobloxDeepDetails } from '../types/mt';

type HistoryRange = '24h' | '7d' | '30d' | 'all';
type SubPanelTab = 'telemetry' | 'ledger' | 'gem-signals';

const PARENT_BACK_LABELS: Partial<Record<NavSection, string>> = {
  overview: 'Overview',
  discover: 'Discover',
  analyze: 'Analyze',
  'hidden-gems': 'Hidden Gems',
  trending: 'Trending',
  database: 'Game Database',
  compare: 'Compare',
  watchlist: 'Watchlist',
  collections: 'Collections',
  'recently-viewed': 'Recently Viewed',
};

export const GameDetailView: React.FC = () => {
  const {
    games,
    selectedUniverseId,
    gameDetailSourceSection,
    watchlist,
    collections,
    compareGameIds,
    notes,
    alerts,
    preferences,
    navigateTo,
    toggleWatchlist,
    addToCollection,
    toggleCompareGame,
    addNote,
    removeNote,
    addAlert,
    removeAlert,
    syncRobloxGames,
    fetchGameDeepDetails,
  } = useWorkspace();

  const [range, setRange] = useState<HistoryRange>('7d');
  const [subTab, setSubTab] = useState<SubPanelTab>('telemetry');
  const [noteText, setNoteText] = useState('');
  const [noteCategory, setNoteCategory] = useState('Gameplay Loop');
  const [alertType, setAlertType] = useState<AlertType>('ccu_above');
  const [alertThreshold, setAlertThreshold] = useState('10000');
  const [selectedCollectionId, setSelectedCollectionId] = useState<string>('');
  const [syncing, setSyncing] = useState(false);
  const [deepDetails, setDeepDetails] = useState<RobloxDeepDetails | null>(null);
  const [deepLoading, setDeepLoading] = useState(false);

  const game = useMemo(
    () => games.find((g) => g.universeId === selectedUniverseId) ?? games[0],
    [games, selectedUniverseId]
  );

  useEffect(() => {
    if (!game?.universeId) return;
    let active = true;
    setDeepLoading(true);
    fetchGameDeepDetails(game.universeId)
      .then((res) => {
        if (active) setDeepDetails(res);
      })
      .finally(() => {
        if (active) setDeepLoading(false);
      });
    return () => {
      active = false;
    };
  }, [game?.universeId, fetchGameDeepDetails]);

  const rangeHours: Record<HistoryRange, number | null> = {
    '24h': 24,
    '7d': 24 * 7,
    '30d': 24 * 30,
    all: null,
  };

  const chartSeries = useMemo(() => {
    if (!game) return [];
    const snaps = [...(game.snapshots ?? [])]
      .filter((s) => isTrustedSnapshot(s))
      .sort(
        (a, b) => new Date(a.collectedAt).getTime() - new Date(b.collectedAt).getTime()
      );
    const maxH = rangeHours[range];
    const cutoff = maxH !== null ? Date.now() - maxH * 3600_000 : 0;
    const filtered = snaps.filter((s) => new Date(s.collectedAt).getTime() >= cutoff);
    const spanMs =
      filtered.length >= 2
        ? new Date(filtered[filtered.length - 1].collectedAt).getTime() -
          new Date(filtered[0].collectedAt).getTime()
        : 0;
    const useClockTime = range === '24h' || spanMs <= 48 * 3600_000;
    const useSeconds = spanMs > 0 && spanMs < 5 * 60_000;
    return filtered.map((s) => {
      const dt = new Date(s.collectedAt);
      const label = useClockTime
        ? dt.toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            ...(useSeconds ? { second: '2-digit' } : {}),
          })
        : dt.toLocaleDateString([], { month: 'short', day: 'numeric' });
      return {
        collectedAt: s.collectedAt,
        fullTimestamp: dt.toLocaleString(),
        label,
        ccu: s.ccu,
        visits: s.visits,
        favorites: s.favorites,
      };
    });
  }, [game, range]);

  const peakPoint = useMemo(() => {
    let best: (typeof chartSeries)[number] | null = null;
    for (const pt of chartSeries) {
      if (pt.ccu !== null && (best === null || pt.ccu > (best.ccu ?? -1))) {
        best = pt;
      }
    }
    return best;
  }, [chartSeries]);

  const validChartPointsCount = useMemo(
    () => chartSeries.filter((p) => p.ccu !== null).length,
    [chartSeries]
  );

  const gemScore = useMemo(
    () => (game ? scoreHiddenGem(game, preferences.hiddenGemWeights) : null),
    [game, preferences.hiddenGemWeights]
  );

  if (!game) {
    return (
      <div className="rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] p-8 text-center">
        <p className="text-sm text-[var(--mt-muted)]">Select an experience from the catalog to inspect metrics.</p>
      </div>
    );
  }

  const isWatched = watchlist.some((w) => w.gameId === game.id);
  const isCompared = compareGameIds.includes(game.id);
  const gameNotes = notes.filter((n) => n.gameId === game.id && !isSystemEventNote(n));
  const gameAlerts = alerts.filter((a) => a.gameId === game.id);
  const ratioText = formatVisitsPerCcu(game.visits, game.playing);
  const validSnapshotCount = (game.snapshots ?? []).filter((s) => isTrustedSnapshot(s)).length;
  const hasMultiSnapshot = validSnapshotCount >= 2;
  const historyTooltip = 'Requires 2+ trusted snapshots to calculate peak and delta.';
  const backSection: NavSection =
    gameDetailSourceSection && gameDetailSourceSection !== 'game-detail'
      ? gameDetailSourceSection
      : 'database';
  const backLabel = PARENT_BACK_LABELS[backSection] ?? 'Game Database';
  const sortedSnapshots = [...(game.snapshots ?? [])].sort(
    (a, b) => new Date(a.collectedAt).getTime() - new Date(b.collectedAt).getTime()
  );
  const hasSuspectSnapshots = sortedSnapshots.some(
    (s) => s.collectionStatus === 'suspect' || s.collectionStatus === 'partial'
  );
  const earliestSnapshot = sortedSnapshots[0] ?? null;
  const latestSnapshot = sortedSnapshots[sortedSnapshots.length - 1] ?? null;

  const handleSyncSingle = async () => {
    setSyncing(true);
    try {
      await syncRobloxGames({ universeIds: [game.universeId] });
    } finally {
      setSyncing(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim()) return;
    await addNote(game.id, noteText.trim(), noteCategory);
    setNoteText('');
  };

  const handleAddAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(alertThreshold);
    if (!Number.isFinite(num)) return;
    await addAlert(game.id, alertType, num);
  };

  const handleAddCollection = async () => {
    const cid = Number(selectedCollectionId);
    if (!cid) return;
    await addToCollection(cid, game.id);
    setSelectedCollectionId('');
  };

  const exportSnapshotsCsv = () => {
    const snaps = game.snapshots ?? [];
    const csv = buildCsv(
      ['Collected At', 'CCU', 'Visits', 'Favorites', 'Likes', 'Dislikes', 'Status'],
      snaps.map((s) => [
        s.collectedAt,
        s.ccu,
        s.visits,
        s.favorites,
        s.likes,
        s.dislikes,
        s.collectionStatus,
      ])
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `yuzu-${game.universeId}-snapshots.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5 min-w-0 w-full">
      {/* Top Back + Identity + Primary Actions */}
      <section className="pb-4 border-b border-[var(--mt-border)] space-y-4 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => navigateTo(backSection)}
            className="inline-flex items-center gap-1.5 text-xs text-[var(--mt-muted)] hover:text-[var(--mt-text)] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.75} />
            Back to {backLabel}
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {isModuleDataOlderThanGlobal(game.lastSyncedAt, getLatestSyncIso(games)) && (
              <FreshnessStamp iso={game.lastSyncedAt} label="Synced" showDot={false} />
            )}
            <a
              href={game.robloxUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] text-xs text-[var(--mt-muted)] hover:text-[var(--mt-text)]"
            >
              <span>Roblox</span>
              <ExternalLink className="w-3 h-3" strokeWidth={1.75} />
            </a>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 min-w-0">
          <div className="flex items-start gap-3.5 min-w-0 flex-1">
            <GameArtwork
              name={game.name}
              genre={game.genre}
              universeId={game.universeId}
              iconUrl={game.iconUrl}
              thumbnailUrl={game.thumbnailUrl}
              className="w-14 h-14 rounded-[4px] border border-[var(--mt-border)] shrink-0"
            />
            <div className="min-w-0 flex-1">
              <h1 className="font-page-title font-semibold text-2xl leading-tight text-[var(--mt-text)] truncate">
                {game.name}
              </h1>
              <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--mt-muted)]">
                <span className="text-[var(--mt-text)] font-medium">{game.creatorName}</span>
                <span aria-hidden="true">/</span>
                <span>{game.genre}</span>
                <span aria-hidden="true">/</span>
                <span className="font-mono-tabular">Universe {game.universeId}</span>
                {game.rootPlaceId && (
                  <>
                    <span aria-hidden="true">/</span>
                    <span className="font-mono-tabular">Place {game.rootPlaceId}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div data-testid="detail-action-buttons" className="flex flex-wrap items-center gap-2 shrink-0 max-w-full">
            <button
              type="button"
              onClick={() => toggleWatchlist(game.id)}
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-[4px] border text-xs font-medium transition-colors whitespace-nowrap ${
                isWatched
                  ? 'border-[var(--mt-accent)] bg-[var(--mt-accent-soft)] text-[var(--mt-accent-ink)]'
                  : 'border-[var(--mt-border)] bg-[var(--mt-card)] text-[var(--mt-text)] hover:border-[var(--mt-accent)]'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>{isWatched ? 'Watchlisted' : 'Watchlist'}</span>
            </button>

            <button
              type="button"
              onClick={() => toggleCompareGame(game.id)}
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-[4px] border text-xs font-medium transition-colors whitespace-nowrap ${
                isCompared
                  ? 'border-[var(--mt-accent)] bg-[var(--mt-accent-soft)] text-[var(--mt-accent-ink)]'
                  : 'border-[var(--mt-border)] bg-[var(--mt-card)] text-[var(--mt-text)] hover:border-[var(--mt-accent)]'
              }`}
            >
              <GitCompare className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>{isCompared ? 'In Compare' : 'Compare'}</span>
            </button>

            <button
              type="button"
              onClick={handleSyncSingle}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[4px] bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] text-xs font-semibold hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} strokeWidth={1.75} />
              <span>{syncing ? 'Syncing...' : 'Collect Snapshot'}</span>
            </button>
          </div>
        </div>

        {/* Rule-delimited Key Metrics Tape */}
        <div className="pt-4 border-t border-[var(--mt-border-subtle)] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          <div>
            <div className="text-xs text-[var(--mt-muted)]">
              Current CCU
            </div>
            <div className="mt-1 text-2xl font-display font-semibold text-[var(--mt-text)]">
              <MetricNumber value={game.playing} />
            </div>
          </div>

          <div>
            <div className="text-xs text-[var(--mt-muted)]">
              Peak recorded
            </div>
            <div
              data-testid="detail-peak-ccu"
              className={`mt-1 text-2xl font-display font-semibold ${
                hasMultiSnapshot ? 'text-[var(--mt-text)]' : 'text-[var(--mt-muted)]'
              }`}
            >
              {hasMultiSnapshot ? (
                <MetricNumber value={game.metrics.peakCcu} />
              ) : (
                <span title={historyTooltip} className="font-mono-tabular cursor-help">
                  —
                </span>
              )}
            </div>
          </div>

          <div>
            <div className="text-xs text-[var(--mt-muted)]">
              Visits per CCU
            </div>
            <div
              data-testid="detail-visits-ccu"
              title={
                game.visits !== null && game.playing !== null
                  ? `${formatExactNumber(game.visits)} lifetime visits / ${formatExactNumber(game.playing)} live CCU`
                  : 'Needs live CCU and visits'
              }
              className={`mt-1 text-2xl font-mono-tabular font-semibold ${
                ratioText ? 'text-[var(--mt-text)]' : 'text-[var(--mt-muted)] cursor-help'
              }`}
            >
              {ratioText ?? '—'}
            </div>
          </div>

          <div>
            <div className="text-xs text-[var(--mt-muted)]">
              Total visits
            </div>
            <div className="mt-1 text-xl font-display font-semibold text-[var(--mt-text)]">
              <MetricNumber value={game.visits} />
            </div>
          </div>

          <div>
            <div className="text-xs text-[var(--mt-muted)]">
              Like ratio
            </div>
            <div
              title={
                game.likes !== null && game.dislikes !== null
                  ? `${formatExactNumber(game.likes)} likes / ${formatExactNumber(game.dislikes)} dislikes`
                  : 'Vote counts not reported'
              }
              className={`mt-1 text-xl font-mono-tabular font-semibold ${
                game.metrics.likeRatio !== null
                  ? 'text-[var(--mt-text)]'
                  : 'text-[var(--mt-muted)] cursor-help'
              }`}
            >
              {game.metrics.likeRatio !== null ? `${game.metrics.likeRatio.toFixed(1)}%` : '—'}
            </div>
          </div>

          <div>
            <div className="text-xs text-[var(--mt-muted)]">
              24h / 7d delta
            </div>
            <div data-testid="detail-delta-strip" className="mt-1.5 flex items-center gap-2 text-xs">
              {hasMultiSnapshot ? (
                <>
                  <DeltaCell
                    pct={game.metrics.ccuGrowthPct24h}
                    abs={game.metrics.ccuChange24h}
                    windowLabel="24h"
                    compactEmpty
                  />
                  <span className="text-[var(--mt-border)]">/</span>
                  <DeltaCell
                    pct={game.metrics.ccuGrowthPct7d}
                    abs={game.metrics.ccuChange7d}
                    windowLabel="7d"
                    compactEmpty
                  />
                </>
              ) : (
                <span
                  title={historyTooltip}
                  className="text-xl leading-none font-mono-tabular text-[var(--mt-muted)] cursor-help"
                >
                  —
                </span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Main Asymmetric Split: 8 cols CCU Chart + Deep Telemetry / 4 cols Notes, Collections, Alerts */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8 space-y-6 min-w-0">
          {/* CCU History Chart with 24h / 7d / 30d / All toggle + Peak CCU Marker */}
          <section>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h2 className="font-display font-semibold text-sm text-[var(--mt-text)]">
                  CCU History
                </h2>
                <p className="text-xs text-[var(--mt-muted)] mt-0.5">
                  {validChartPointsCount >= 2 && peakPoint
                    ? `${validChartPointsCount} recorded snapshots in ${range}. Peak marked at ${formatCompactNumber(peakPoint.ccu)} CCU.`
                    : `Showing ${validChartPointsCount} snapshot${validChartPointsCount === 1 ? '' : 's'} in ${range} window.`}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <div
                  role="group"
                  aria-label="CCU chart time range"
                  className="inline-flex rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] p-0.5"
                >
                  {(['24h', '7d', '30d', 'all'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRange(r)}
                      className={`px-2.5 py-1 rounded-[3px] text-[11px] font-mono-tabular transition-colors ${
                        range === r
                          ? 'bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] font-semibold'
                          : 'text-[var(--mt-muted)] hover:text-[var(--mt-text)]'
                      }`}
                    >
                      {r === 'all' ? 'All' : r}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={exportSnapshotsCsv}
                  title="Export snapshot history CSV"
                  className="h-7 px-2 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] text-[var(--mt-muted)] hover:text-[var(--mt-text)]"
                >
                  <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            {validChartPointsCount >= 2 ? (
              <div className="h-[270px] rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] p-3">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartSeries} margin={{ top: 18, right: 32, left: 4, bottom: 4 }}>
                    <defs>
                      <linearGradient id="mtDetailCcuFill" x1="0" y1="0" x2="0" y2="1">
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
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || !payload.length) return null;
                        const pt = payload[0].payload as (typeof chartSeries)[number];
                        return (
                          <div className="rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-sidebar)] px-3 py-2 text-xs shadow-lg">
                            <div className="font-mono-tabular text-[11px] text-[var(--mt-muted)]">
                              {pt.fullTimestamp}
                            </div>
                            <div className="mt-1 font-mono-tabular font-semibold text-[var(--mt-accent-ink)]">
                              {pt.ccu !== null ? `${formatExactNumber(pt.ccu)} CCU` : 'Gap (no reading)'}
                            </div>
                            {pt.visits !== null && (
                              <div className="text-[11px] font-mono-tabular text-[var(--mt-muted)]">
                                Visits: {formatExactNumber(pt.visits)}
                              </div>
                            )}
                          </div>
                        );
                      }}
                    />
                    {peakPoint && peakPoint.ccu !== null && (
                      <ReferenceLine
                        y={peakPoint.ccu}
                        stroke="var(--mt-accent-ink)"
                        strokeDasharray="3 3"
                        strokeOpacity={0.65}
                        label={{
                          value: `Peak ${formatCompactNumber(peakPoint.ccu)}`,
                          position: 'insideTopRight',
                          fill: 'var(--mt-accent-ink)',
                          fontSize: 10,
                          fontFamily: 'var(--font-mono)',
                        }}
                      />
                    )}
                    <Area
                      type="monotone"
                      dataKey="ccu"
                      stroke="var(--mt-accent-ink)"
                      strokeWidth={1.75}
                      fill="url(#mtDetailCcuFill)"
                      connectNulls={false}
                      dot={{ r: 2.5, fill: 'var(--mt-accent-ink)', strokeWidth: 0 }}
                      activeDot={{ r: 4, fill: 'var(--mt-accent-ink)', stroke: 'var(--mt-bg)', strokeWidth: 1.5 }}
                    />
                    {peakPoint && peakPoint.ccu !== null && (
                      <ReferenceDot
                        x={peakPoint.label}
                        y={peakPoint.ccu}
                        r={4.5}
                        fill="var(--mt-accent-ink)"
                        stroke="var(--mt-bg)"
                        strokeWidth={2}
                      />
                    )}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] px-5 py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs font-medium text-[var(--mt-text)]">
                    {validChartPointsCount === 1
                      ? `1 baseline snapshot recorded (${formatExactNumber(game.playing)} CCU).`
                      : `No snapshots recorded within the last ${range}.`}
                  </div>
                  <p className="text-xs text-[var(--mt-muted)] max-w-lg">
                    Historical curve and peak marker require at least 2 timestamped readings. Trigger a live
                    snapshot now or switch range to All.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSyncSingle}
                  disabled={syncing}
                  className="text-xs font-medium text-[var(--mt-accent-ink)] hover:underline shrink-0 disabled:opacity-50"
                >
                  {syncing ? 'Collecting...' : 'Collect now'}
                </button>
              </div>
            )}
          </section>

          {/* Sub-panel tabs: Metadata / Snapshot Ledger / Scouting Signals */}
          <section className="pt-4 border-t border-[var(--mt-border)]">
            <div className="flex flex-wrap items-center gap-1 mb-3">
              {([
                { id: 'telemetry', label: 'Metadata' },
                { id: 'ledger', label: `Snapshot Ledger (${game.snapshots?.length ?? 0})` },
                { id: 'gem-signals', label: 'Scouting Signals' },
              ] as const).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubTab(t.id)}
                  className={`px-2.5 py-1 rounded-[4px] text-xs font-medium transition-colors ${
                    subTab === t.id
                      ? 'bg-[var(--mt-elevated)] text-[var(--mt-text)]'
                      : 'text-[var(--mt-muted)] hover:text-[var(--mt-text)]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {subTab === 'telemetry' && (
              <div className="space-y-4">
                <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-2.5 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)]">
                    <dt className="text-xs text-[var(--mt-muted)]">Favorites</dt>
                    <dd className="mt-0.5 font-semibold text-[var(--mt-text)]">
                      <MetricNumber value={game.favorites} />
                    </dd>
                  </div>
                  <div className="p-2.5 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)]">
                    <dt className="text-xs text-[var(--mt-muted)]">Server size</dt>
                    <dd
                      title={!game.maxPlayers ? 'Not reported by Roblox API' : undefined}
                      className={`mt-0.5 font-mono-tabular font-semibold ${
                        game.maxPlayers ? 'text-[var(--mt-text)]' : 'text-[var(--mt-muted)] cursor-help'
                      }`}
                    >
                      {game.maxPlayers ? `${game.maxPlayers} max` : '—'}
                    </dd>
                  </div>
                  <div className="p-2.5 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)]">
                    <dt className="text-xs text-[var(--mt-muted)]">Created</dt>
                    <dd
                      title={!game.createdAt ? 'Creation date not reported by Roblox API' : undefined}
                      className={`mt-0.5 font-mono-tabular ${
                        game.createdAt ? 'text-[var(--mt-text)]' : 'text-[var(--mt-muted)] cursor-help'
                      }`}
                    >
                      {game.createdAt ? new Date(game.createdAt).toLocaleDateString() : '—'}
                    </dd>
                  </div>
                  <div className="p-2.5 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)]">
                    <dt className="text-xs text-[var(--mt-muted)]">Last updated</dt>
                    <dd
                      title={!game.updatedAt ? 'Update timestamp not reported by Roblox API' : undefined}
                      className={`mt-0.5 font-mono-tabular ${
                        game.updatedAt ? 'text-[var(--mt-text)]' : 'text-[var(--mt-muted)] cursor-help'
                      }`}
                    >
                      {game.updatedAt ? new Date(game.updatedAt).toLocaleDateString() : '—'}
                    </dd>
                  </div>
                </dl>

                {game.description && (
                  <p className="text-xs leading-relaxed text-[var(--mt-muted)] whitespace-pre-line border-t border-[var(--mt-border-subtle)] pt-4 max-h-48 overflow-y-auto pr-2">
                    {game.description}
                  </p>
                )}

                {/* Live Deep Details (Game Passes, Badges, Places) */}
                {deepLoading ? (
                  <div className="text-xs text-[var(--mt-muted)] py-2">
                    Loading Roblox passes, badges, and sub-places...
                  </div>
                ) : deepDetails ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                    <div className="rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] p-3">
                      <div className="flex items-center justify-between text-xs font-medium text-[var(--mt-text)] mb-2">
                        <span className="inline-flex items-center gap-1.5">
                          <Coins className="w-3.5 h-3.5 text-[var(--mt-accent-ink)]" strokeWidth={1.75} />
                          Game Passes
                        </span>
                        <span className="font-mono-tabular text-[11px] text-[var(--mt-muted)]">
                          {deepDetails.gamePasses?.length ?? 0}
                        </span>
                      </div>
                      {deepDetails.gamePasses && deepDetails.gamePasses.length > 0 ? (
                        <ul className="divide-y divide-[var(--mt-border-subtle)] text-xs">
                          {deepDetails.gamePasses.slice(0, 6).map((p) => (
                            <li key={p.id} className="py-1.5 flex items-center justify-between gap-2">
                              <span className="truncate text-[var(--mt-text)]">{p.name}</span>
                              <span className="font-mono-tabular text-[var(--mt-accent-ink)] shrink-0">
                                {p.price !== null ? `${p.price} R$` : 'Off-sale'}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-[var(--mt-muted)]">No public game passes returned.</p>
                      )}
                    </div>

                    <div className="rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] p-3">
                      <div className="flex items-center justify-between text-xs font-medium text-[var(--mt-text)] mb-2">
                        <span className="inline-flex items-center gap-1.5">
                          <Award className="w-3.5 h-3.5 text-[var(--mt-secondary)]" strokeWidth={1.75} />
                          Badges &amp; Sub-places
                        </span>
                        <span className="font-mono-tabular text-[11px] text-[var(--mt-muted)]">
                          {deepDetails.badges?.length ?? 0} badges · {deepDetails.places?.length ?? 0} places
                        </span>
                      </div>
                      {deepDetails.badges && deepDetails.badges.length > 0 ? (
                        <ul className="divide-y divide-[var(--mt-border-subtle)] text-xs">
                          {deepDetails.badges.slice(0, 6).map((b) => (
                            <li key={b.id} className="py-1.5 flex items-center justify-between gap-2">
                              <span className="truncate text-[var(--mt-text)]">{b.name}</span>
                              <span className="font-mono-tabular text-[var(--mt-muted)] shrink-0">
                                {b.awardedCount !== null ? formatCompactNumber(b.awardedCount) : 'n/a'}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-[var(--mt-muted)]">No public badges returned.</p>
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
            )}

            {subTab === 'ledger' && (
              <div className="space-y-3">
                {/* System collection events belong in Snapshot Ledger, not Research Notes */}
                <div
                  data-testid="ledger-system-events"
                  className="rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] px-3 py-2.5 text-xs space-y-1.5"
                >
                  <div className="text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--mt-muted)]">
                    Collection Events
                  </div>
                  <ul className="space-y-1 text-xs text-[var(--mt-muted)]">
                    <li className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        Baseline snapshot captured
                        {earliestSnapshot?.ccu !== null && earliestSnapshot?.ccu !== undefined
                          ? ` (${formatExactNumber(earliestSnapshot.ccu)} CCU)`
                          : ''}
                      </span>
                      <span className="font-mono-tabular text-[11px]">
                        {earliestSnapshot
                          ? new Date(earliestSnapshot.collectedAt).toLocaleString()
                          : new Date(game.firstDiscoveredAt).toLocaleString()}
                      </span>
                    </li>
                    {latestSnapshot && earliestSnapshot && latestSnapshot.id !== earliestSnapshot.id && (
                      <li className="flex flex-wrap items-center justify-between gap-2">
                        <span>Latest live snapshot synced</span>
                        <span className="font-mono-tabular text-[11px]">
                          {new Date(latestSnapshot.collectedAt).toLocaleString()}
                        </span>
                      </li>
                    )}
                  </ul>
                </div>

                {hasSuspectSnapshots && (
                  <div
                    data-testid="ledger-suspect-banner"
                    className="rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--mt-muted)]"
                  >
                    <span>
                      Partial or anomalous polls are excluded from sparklines, trends, peaks, and alerts.
                    </span>
                    <button
                      type="button"
                      data-testid="ledger-recollect-btn"
                      onClick={handleSyncSingle}
                      disabled={syncing}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-elevated)] text-[var(--mt-text)] hover:border-[var(--mt-accent)] font-medium disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} strokeWidth={1.75} />
                      <span>{syncing ? 'Re-collecting...' : 'Re-collect'}</span>
                    </button>
                  </div>
                )}

                <div className="rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] overflow-x-auto max-h-[340px]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-[var(--mt-sidebar)] border-b border-[var(--mt-border)] text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--mt-muted)]">
                      <tr>
                        <th className="py-2 px-3 font-medium">Timestamp</th>
                        <th className="py-2 px-3 font-medium text-right">CCU</th>
                        <th className="py-2 px-3 font-medium text-right">Visits</th>
                        <th className="py-2 px-3 font-medium text-right">Favorites</th>
                        <th className="py-2 px-3 font-medium text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--mt-border-subtle)]">
                      {[...sortedSnapshots].reverse().map((s) => {
                        const isSuspectOrPartial =
                          s.collectionStatus === 'suspect' || s.collectionStatus === 'partial';
                        return (
                          <tr key={s.id} className="mt-table-row">
                            <td className="py-1.5 px-3 font-mono-tabular text-[var(--mt-muted)]">
                              {new Date(s.collectedAt).toLocaleString()}
                            </td>
                            <td className="py-1.5 px-3 text-right">
                              <MetricNumber value={s.ccu} className="text-[var(--mt-text)]" />
                            </td>
                            <td className="py-1.5 px-3 text-right">
                              <MetricNumber value={s.visits} className="text-[var(--mt-text)]" />
                            </td>
                            <td className="py-1.5 px-3 text-right">
                              <MetricNumber value={s.favorites} className="text-[var(--mt-text)]" />
                            </td>
                            <td className="py-1.5 px-3 text-right font-mono-tabular text-[11px] text-[var(--mt-muted)]">
                              {isSuspectOrPartial ? (
                                <span className="inline-flex items-center justify-end gap-2">
                                  <span
                                    data-testid="ledger-partial-poll-marker"
                                    title={
                                      s.suspectReason ??
                                      'Partial or anomalous poll excluded from sparklines, trends, peaks, and alerts'
                                    }
                                    className="px-1.5 py-0.5 rounded-[3px] border border-[var(--mt-border)] bg-[var(--mt-elevated)] text-[10px] text-[var(--mt-muted)] cursor-help"
                                  >
                                    partial poll
                                  </span>
                                  <button
                                    type="button"
                                    onClick={handleSyncSingle}
                                    disabled={syncing}
                                    className="text-[var(--mt-accent-ink)] hover:underline disabled:opacity-50"
                                  >
                                    Re-collect
                                  </button>
                                </span>
                              ) : (
                                s.collectionStatus
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {subTab === 'gem-signals' && gemScore && (
              <div className="rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--mt-border-subtle)]">
                  <div className="flex items-center gap-2 text-xs">
                    <Layers className="w-3.5 h-3.5 text-[var(--mt-accent-ink)]" strokeWidth={1.75} />
                    <span
                      title={gemScore.scoreFormula}
                      className="font-semibold text-[var(--mt-text)] cursor-help"
                    >
                      Hidden Gem Score: {gemScore.overallScore.toFixed(1)} / 100
                    </span>
                  </div>
                  <span className="text-[11px] text-[var(--mt-muted)]">
                    Hover score for weight breakdown
                  </span>
                </div>
                <ul className="space-y-1.5 text-xs text-[var(--mt-muted)]">
                  {gemScore.reasons.map((reason, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--mt-accent-ink)] shrink-0 mt-0.5" strokeWidth={1.75} />
                      <span>{reason}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>

        {/* RIGHT 4 COLS: Research Notes, Collections Assignment, Threshold Alerts */}
        <aside className="xl:col-span-4 xl:pl-6 xl:border-l border-[var(--mt-border)] space-y-6 min-w-0">
          {/* Research Notes */}
          <section data-testid="detail-research-notes" className="min-w-0">
            <div className="flex items-center justify-between gap-2 mb-2.5 min-w-0">
              <h2 className="font-display font-semibold text-sm text-[var(--mt-text)] truncate">
                Research Notes
              </h2>
              <span
                data-testid="detail-note-count"
                className="text-xs font-mono-tabular text-[var(--mt-muted)] shrink-0"
              >
                {gameNotes.length}
              </span>
            </div>

            <form onSubmit={handleAddNote} className="space-y-2 mb-3">
              <div className="flex items-center gap-2 min-w-0">
                <select
                  aria-label="Note category"
                  value={noteCategory}
                  onChange={(e) => setNoteCategory(e.target.value)}
                  className="min-w-0 flex-1 h-7 px-2 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)]"
                >
                  <option value="Gameplay Loop">Gameplay Loop</option>
                  <option value="Retention Signal">Retention Signal</option>
                  <option value="Monetization">Monetization</option>
                  <option value="Update Cadence">Update Cadence</option>
                  <option value="Risk / Clone Check">Risk / Clone Check</option>
                </select>
                <button
                  type="submit"
                  className="shrink-0 inline-flex items-center gap-1 h-7 px-2.5 rounded-[4px] bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] text-xs font-semibold hover:opacity-90 whitespace-nowrap"
                >
                  <Plus className="w-3 h-3" strokeWidth={1.75} />
                  Add Note
                </button>
              </div>
              <textarea
                rows={2}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="Log monetization loop, retention hook, or competitor thesis..."
                className="w-full px-2.5 py-2 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)] placeholder:text-[var(--mt-muted)]/60"
              />
            </form>

            {gameNotes.length === 0 ? (
              <p className="text-xs text-[var(--mt-muted)]">
                No scouting notes on this experience yet.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--mt-border-subtle)]">
                {gameNotes.map((n) => (
                  <li key={n.id} className="py-2.5 first:pt-0 text-xs space-y-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <span className="text-[11px] font-medium text-[var(--mt-accent-ink)] truncate">
                        {n.category}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeNote(n.id)}
                        aria-label="Delete research note"
                        className="text-[var(--mt-muted)] hover:text-[var(--mt-red)] shrink-0"
                      >
                        <Trash2 className="w-3 h-3" strokeWidth={1.75} />
                      </button>
                    </div>
                    <p className="text-[var(--mt-text)] leading-snug break-words">{n.content}</p>
                    <div className="text-[10px] font-mono-tabular text-[var(--mt-muted)]">
                      {new Date(n.createdAt).toLocaleString()}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Add to Collection */}
          <section className="pt-5 border-t border-[var(--mt-border)] min-w-0">
            <div className="flex items-center gap-1.5 mb-2.5">
              <FolderPlus className="w-3.5 h-3.5 text-[var(--mt-muted)] shrink-0" strokeWidth={1.75} />
              <h2 className="font-display font-semibold text-sm text-[var(--mt-text)]">
                Collections
              </h2>
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <select
                aria-label="Select collection"
                value={selectedCollectionId}
                onChange={(e) => setSelectedCollectionId(e.target.value)}
                className="min-w-0 flex-1 h-8 px-2.5 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)]"
              >
                <option value="">Choose a collection...</option>
                {collections.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name} ({c.items.length})
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!selectedCollectionId}
                onClick={handleAddCollection}
                className="shrink-0 h-8 px-3 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-elevated)] text-xs font-medium text-[var(--mt-text)] hover:border-[var(--mt-accent)] disabled:opacity-40"
              >
                Add
              </button>
            </div>
          </section>

          {/* CCU Alert Rule */}
          <section data-testid="detail-alert-rules" className="pt-5 border-t border-[var(--mt-border)] min-w-0">
            <div className="flex items-center gap-1.5 mb-2.5">
              <BellPlus className="w-3.5 h-3.5 text-[var(--mt-muted)] shrink-0" strokeWidth={1.75} />
              <h2 className="font-display font-semibold text-sm text-[var(--mt-text)]">
                Alert Threshold
              </h2>
            </div>

            <form
              onSubmit={handleAddAlert}
              className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_84px_auto] gap-2 min-w-0"
            >
              <select
                aria-label="Alert condition"
                value={alertType}
                onChange={(e) => setAlertType(e.target.value as AlertType)}
                className="min-w-0 w-full h-8 px-2 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)]"
              >
                <option value="ccu_above">CCU crosses above</option>
                <option value="ccu_below">CCU drops below</option>
                <option value="ccu_spike">CCU spike %</option>
                <option value="new_peak">New peak CCU</option>
              </select>
              <input
                type="number"
                aria-label="Alert threshold value"
                value={alertThreshold}
                onChange={(e) => setAlertThreshold(e.target.value)}
                className="min-w-0 w-full h-8 px-2 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] text-xs font-mono-tabular text-[var(--mt-text)]"
              />
              <button
                type="submit"
                className="shrink-0 h-8 px-3 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-elevated)] text-xs font-medium text-[var(--mt-text)] hover:border-[var(--mt-accent)]"
              >
                Set
              </button>
            </form>

            {gameAlerts.length > 0 && (
              <ul className="mt-2.5 space-y-1.5 text-xs text-[var(--mt-muted)]">
                {gameAlerts.map((a) => {
                  const status = getAlertRuleStatusDisplay(a, game);
                  return (
                    <li
                      key={a.id}
                      className="flex items-center justify-between gap-2 min-w-0 py-1 border-b border-[var(--mt-border-subtle)] last:border-b-0"
                    >
                      <span
                        data-testid="detail-alert-rule-words"
                        className="text-[11px] text-[var(--mt-text)] truncate min-w-0 font-mono-tabular"
                      >
                        {formatAlertRuleInWords(a)}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          data-testid="detail-alert-status"
                          className={`text-[11px] whitespace-nowrap ${
                            status.kind === 'active'
                              ? 'text-[var(--mt-green)] font-medium'
                              : status.kind === 'already_met'
                              ? 'text-[var(--mt-muted)]'
                              : 'text-[var(--mt-muted)]/75'
                          }`}
                        >
                          {status.label}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeAlert(a.id)}
                          aria-label="Remove alert rule"
                          className="text-[var(--mt-muted)] hover:text-[var(--mt-red)] shrink-0"
                        >
                          <Trash2 className="w-3 h-3" strokeWidth={1.75} />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
};
