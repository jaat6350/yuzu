import React, { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, GitCompare, Save, Trash2, X } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  buildCsv,
  formatCompactNumber,
  formatDurationCompact,
  formatPercent,
  isTrustedSnapshot,
  pluralize,
} from '../lib/analytics';
import { GameArtwork } from '../components/GameArtwork';

const COMPARE_COLORS = ['#263D2B', '#83A94A', '#CA8A04', '#0D9488', '#D97706'];

type ChartMetricMode = 'ccu' | 'growth' | 'favorites';

export const CompareView: React.FC = () => {
  const {
    games,
    compareGameIds,
    savedComparisons,
    setCompareGameIds,
    toggleCompareGame,
    saveComparison,
    deleteComparison,
    navigateTo,
  } = useWorkspace();

  const [chartMode, setChartMode] = useState<ChartMetricMode>('ccu');
  const [presetName, setPresetName] = useState('');

  const comparedGames = useMemo(
    () =>
      compareGameIds
        .map((id) => games.find((g) => g.id === id))
        .filter((g): g is NonNullable<typeof g> => Boolean(g)),
    [games, compareGameIds]
  );

  const { has30dHistory, historySpanLabel } = useMemo(() => {
    let maxSpanMs = 0;
    for (const g of comparedGames) {
      const times = (g.snapshots ?? [])
        .filter((s) => isTrustedSnapshot(s))
        .map((s) => new Date(s.collectedAt).getTime())
        .filter((ms) => Number.isFinite(ms))
        .sort((a, b) => a - b);
      if (times.length >= 2) {
        maxSpanMs = Math.max(maxSpanMs, times[times.length - 1] - times[0]);
      }
    }
    return {
      has30dHistory: maxSpanMs >= 30 * 24 * 3600_000,
      historySpanLabel: maxSpanMs > 0 ? formatDurationCompact(maxSpanMs) : '0m',
    };
  }, [comparedGames]);

  const activeChartMode: ChartMetricMode =
    chartMode === 'growth' && !has30dHistory ? 'ccu' : chartMode;

  const synchronizedChartData = useMemo(() => {
    if (comparedGames.length === 0) return [];

    // Plot every trusted snapshot without coarse bucketing; align timestamps within 10s so shared poll waves line up
    const trustedByGame = new Map<
      number,
      Array<{ ms: number; keyMs: number; snap: NonNullable<(typeof comparedGames)[number]['snapshots']>[number] }>
    >();
    const baselines = new Map<number, number>();
    const uniqueTimestamps = new Set<number>();

    for (const g of comparedGames) {
      const snaps = (g.snapshots ?? [])
        .filter((s) => isTrustedSnapshot(s))
        .map((s) => {
          const ms = new Date(s.collectedAt).getTime();
          return { ms, keyMs: Math.round(ms / 10_000) * 10_000, snap: s };
        })
        .filter((item) => Number.isFinite(item.ms))
        .sort((a, b) => a.ms - b.ms);

      trustedByGame.set(g.id, snaps);
      if (snaps.length > 0 && snaps[0].snap.ccu && snaps[0].snap.ccu > 0) {
        baselines.set(g.id, snaps[0].snap.ccu);
      }
      for (const item of snaps) {
        uniqueTimestamps.add(item.keyMs);
      }
    }

    if (uniqueTimestamps.size === 0) return [];
    const sortedTimestamps = Array.from(uniqueTimestamps).sort((a, b) => a - b);
    const earliest = sortedTimestamps[0];
    const latest = sortedTimestamps[sortedTimestamps.length - 1];
    const spanMs = Math.max(0, latest - earliest);
    const useSeconds = spanMs > 0 && spanMs < 10 * 60_000;

    return sortedTimestamps.map((ts) => {
      const dt = new Date(ts);
      const label =
        spanMs <= 48 * 3600_000
          ? dt.toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              ...(useSeconds ? { second: '2-digit' } : {}),
            })
          : dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit' });
      const row: Record<string, string | number | null> = {
        label,
        fullTimestamp: dt.toLocaleString(),
      };

      for (const g of comparedGames) {
        const snaps = trustedByGame.get(g.id) ?? [];
        const match = snaps.find((item) => item.keyMs === ts)?.snap ?? null;
        const key = `g_${g.id}`;
        if (!match) {
          row[key] = null;
        } else if (activeChartMode === 'ccu') {
          row[key] = match.ccu;
        } else if (activeChartMode === 'favorites') {
          row[key] = match.favorites;
        } else {
          const base = baselines.get(g.id);
          row[key] =
            base && match.ccu !== null
              ? Math.round(((match.ccu - base) / base) * 1000) / 10
              : null;
        }
      }
      return row;
    });
  }, [comparedGames, activeChartMode]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!presetName.trim() || comparedGames.length < 2) return;
    await saveComparison(
      presetName.trim(),
      comparedGames.map((g) => g.id)
    );
    setPresetName('');
  };

  const exportCsv = () => {
    const csv = buildCsv(
      ['Metric', ...comparedGames.map((g) => g.name)],
      [
        ['Current CCU', ...comparedGames.map((g) => g.playing)],
        ['Total Visits', ...comparedGames.map((g) => g.visits)],
        ['Favorites', ...comparedGames.map((g) => g.favorites)],
        ['Likes', ...comparedGames.map((g) => g.likes)],
        ['Like Ratio %', ...comparedGames.map((g) => g.metrics.likeRatio?.toFixed(1) ?? '')],
        ['Peak CCU', ...comparedGames.map((g) => g.metrics.peakCcu)],
        ['24h Growth %', ...comparedGames.map((g) => g.metrics.ccuGrowthPct24h?.toFixed(1) ?? '')],
        ['7d Growth %', ...comparedGames.map((g) => g.metrics.ccuGrowthPct7d?.toFixed(1) ?? '')],
        ['30d Growth %', ...comparedGames.map((g) => g.metrics.ccuGrowthPct30d?.toFixed(1) ?? '')],
        ['Genre', ...comparedGames.map((g) => g.genre)],
      ]
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'yuzu-comparison.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="font-display font-semibold text-xl tracking-tight text-[var(--mt-text)]">
            Compare Experiences (2 to 5)
          </h1>
          <p className="mt-1 text-sm text-[var(--mt-muted)]">
            Synchronized historical CCU trajectories, growth normalization, and engagement metrics side by side.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={comparedGames.length < 2}
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)] text-xs font-medium disabled:opacity-45"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Comparison CSV</span>
          </button>
        </div>
      </div>

      {/* Picker & Saved Comparisons */}
      <div className="p-4 rounded-xl bg-[var(--mt-card)] border border-[var(--mt-border)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {comparedGames.map((g, idx) => (
            <div
              key={g.id}
              data-testid="compare-selected-chip"
              data-line-color={COMPARE_COLORS[idx % COMPARE_COLORS.length]}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)] text-xs"
            >
              <span
                className="w-2.5 h-2.5 rounded-sm shrink-0"
                style={{ backgroundColor: COMPARE_COLORS[idx % COMPARE_COLORS.length] }}
              />
              <span className="font-medium">{g.name}</span>
              <button
                type="button"
                aria-label={`Remove ${g.name} from comparison`}
                onClick={() => toggleCompareGame(g.id)}
                className="text-[var(--mt-muted)] hover:text-[var(--mt-red)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}

          {comparedGames.length < 5 && (
            <select
              aria-label="Add experience to compare"
              value=""
              onChange={(e) => {
                const id = Number(e.target.value);
                if (id) toggleCompareGame(id);
              }}
              className="h-8 px-2.5 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)] text-xs"
            >
              <option value="">+ Add experience...</option>
              {games
                .filter((g) => !compareGameIds.includes(g.id))
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({formatCompactNumber(g.playing)} CCU)
                  </option>
                ))}
            </select>
          )}
        </div>

        <form onSubmit={handleSave} className="flex items-center gap-2">
          <input
            type="text"
            aria-label="Comparison preset name"
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            placeholder="Save comparison name..."
            className="h-8 px-2.5 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)] text-xs"
          />
          <button
            type="submit"
            disabled={comparedGames.length < 2 || !presetName.trim()}
            className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] text-xs font-medium disabled:opacity-45"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save</span>
          </button>
        </form>
      </div>

      {savedComparisons.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[var(--mt-muted)]">Saved Comparisons:</span>
          {savedComparisons.map((sc) => (
            <div
              key={sc.id}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--mt-card)] border border-[var(--mt-border)]"
            >
              <button
                type="button"
                onClick={() => setCompareGameIds(sc.gameIds)}
                className="font-medium text-[var(--mt-text)] hover:text-[var(--mt-accent-ink)]"
              >
                {sc.name}
              </button>
              <button
                type="button"
                aria-label={`Delete comparison ${sc.name}`}
                onClick={() => deleteComparison(sc.id)}
                className="text-[var(--mt-muted)] hover:text-[var(--mt-red)]"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {comparedGames.length < 2 ? (
        <div className="p-10 rounded-xl bg-[var(--mt-card)] border border-[var(--mt-border)] text-center text-sm text-[var(--mt-muted)]">
          Select at least 2 experiences above to generate synchronized historical comparisons.
        </div>
      ) : (
        <>
          <div className="p-5 rounded-xl bg-[var(--mt-card)] border border-[var(--mt-border)]">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="font-display font-semibold text-base">
                  Synchronized Historical Chart
                </h2>
                <p className="text-xs text-[var(--mt-muted)]">
                  Plots every trusted snapshot ({pluralize(synchronizedChartData.length, 'timestamp')}) across absolute CCU, 30d growth %, or favorites.
                </p>
              </div>
              <div className="inline-flex p-1 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)]">
                {(
                  [
                    ['ccu', 'Absolute CCU'],
                    ['growth', 'Growth % (vs 30d)'],
                    ['favorites', 'Favorites'],
                  ] as const
                ).map(([m, label]) => {
                  const isDisabled = m === 'growth' && !has30dHistory;
                  return (
                    <button
                      key={m}
                      type="button"
                      data-testid={`compare-mode-${m}`}
                      disabled={isDisabled}
                      title={
                        isDisabled
                          ? `Requires 30 days of trusted snapshot history (currently ${historySpanLabel})`
                          : undefined
                      }
                      onClick={() => {
                        if (!isDisabled) setChartMode(m);
                      }}
                      className={`px-3 py-1 rounded text-xs font-medium ${
                        activeChartMode === m
                          ? 'bg-[var(--mt-accent)] text-[var(--mt-accent-fg)]'
                          : isDisabled
                          ? 'text-[var(--mt-muted)]/50 cursor-not-allowed'
                          : 'text-[var(--mt-muted)] hover:text-[var(--mt-text)]'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                <LineChart data={synchronizedChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--mt-border)" opacity={0.55} />
                  <XAxis dataKey="label" stroke="var(--mt-muted)" fontSize={11} />
                  <YAxis
                    stroke="var(--mt-muted)"
                    fontSize={11}
                    tickFormatter={(v) =>
                      activeChartMode === 'growth' ? `${v}%` : formatCompactNumber(v)
                    }
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--mt-card)',
                      border: '1px solid var(--mt-border)',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: 'var(--mt-text)',
                    }}
                  />
                  <Legend />
                  {comparedGames.map((g, idx) => (
                    <Line
                      key={g.id}
                      type="monotone"
                      dataKey={`g_${g.id}`}
                      name={g.name}
                      stroke={COMPARE_COLORS[idx % COMPARE_COLORS.length]}
                      strokeWidth={2}
                      dot={{ r: 3, fill: COMPARE_COLORS[idx % COMPARE_COLORS.length], strokeWidth: 0 }}
                      activeDot={{ r: 5 }}
                      isAnimationActive={false}
                      connectNulls={true}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-xl bg-[var(--mt-card)] border border-[var(--mt-border)] overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[var(--mt-sidebar)] border-b border-[var(--mt-border)] text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--mt-muted)]">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Metric</th>
                  {comparedGames.map((g) => (
                    <th key={g.id} className="py-2.5 px-4 font-medium normal-case">
                      <button
                        type="button"
                        onClick={() => navigateTo('game-detail', g.universeId)}
                        className="flex items-center gap-2 text-[var(--mt-text)] hover:text-[var(--mt-accent-ink)] font-sans text-xs font-medium"
                      >
                        <GameArtwork
                          name={g.name}
                          genre={g.genre}
                          universeId={g.universeId}
                          iconUrl={g.iconUrl}
                          thumbnailUrl={g.thumbnailUrl}
                          className="w-6 h-6 rounded shrink-0"
                        />
                        <span>{g.name}</span>
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--mt-border)]">
                {[
                  ['Current CCU', (g: (typeof comparedGames)[number]) => formatCompactNumber(g.playing), 'Value not reported by Roblox API'],
                  ['Peak Recorded CCU', (g: (typeof comparedGames)[number]) => g.metrics.snapshotCount >= 2 ? formatCompactNumber(g.metrics.peakCcu) : '—', 'Requires 2+ snapshots to calculate peak'],
                  ['Average CCU', (g: (typeof comparedGames)[number]) => g.metrics.avgCcu !== null ? formatCompactNumber(Math.round(g.metrics.avgCcu)) : '—', 'Requires snapshot history to calculate average'],
                  ['24h CCU Growth', (g: (typeof comparedGames)[number]) => formatPercent(g.metrics.ccuGrowthPct24h, true), 'Requires 2+ snapshots spanning 24h'],
                  ['7d CCU Growth', (g: (typeof comparedGames)[number]) => formatPercent(g.metrics.ccuGrowthPct7d, true), 'Requires 2+ snapshots spanning 7d'],
                  ['30d CCU Growth', (g: (typeof comparedGames)[number]) => formatPercent(g.metrics.ccuGrowthPct30d, true), 'Requires 2+ snapshots spanning 30d'],
                  ['Total Visits', (g: (typeof comparedGames)[number]) => formatCompactNumber(g.visits), 'Value not reported by Roblox API'],
                  ['Favorites', (g: (typeof comparedGames)[number]) => formatCompactNumber(g.favorites), 'Value not reported by Roblox API'],
                  ['Likes', (g: (typeof comparedGames)[number]) => formatCompactNumber(g.likes), 'Votes not reported by Roblox API'],
                  ['Like Ratio', (g: (typeof comparedGames)[number]) => formatPercent(g.metrics.likeRatio), 'Votes not reported by Roblox API'],
                  ['Genre', (g: (typeof comparedGames)[number]) => g.genre, 'Genre not classified yet'],
                  ['Created', (g: (typeof comparedGames)[number]) => g.createdAt ? new Date(g.createdAt).toLocaleDateString() : '—', 'Creation date not reported by Roblox API'],
                  ['Last Updated', (g: (typeof comparedGames)[number]) => g.updatedAt ? new Date(g.updatedAt).toLocaleDateString() : '—', 'Update timestamp not reported by Roblox API'],
                ].map(([label, getter, emptyTip]) => (
                  <tr key={label as string}>
                    <td className="py-2.5 px-4 text-[var(--mt-muted)] font-medium">
                      {label as string}
                    </td>
                    {comparedGames.map((g) => {
                      const val = (getter as (x: (typeof comparedGames)[number]) => string)(g);
                      return (
                        <td
                          key={g.id}
                          title={val === '—' ? (emptyTip as string) : undefined}
                          className={`py-2.5 px-4 font-mono-tabular ${val === '—' ? 'text-[var(--mt-muted)] cursor-help' : ''}`}
                        >
                          {val}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
