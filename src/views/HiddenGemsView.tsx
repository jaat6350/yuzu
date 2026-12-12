import React, { useMemo, useState } from 'react';
import { Download, Gem, Info, Sliders } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  buildCcuRankMap,
  buildCsv,
  DEFAULT_HIDDEN_GEM_WEIGHTS,
  formatCompactNumber,
  formatPercent,
  formatVisitsPerCcu,
  pluralize,
  scoreHiddenGem,
} from '../lib/analytics';
import { GameArtwork } from '../components/GameArtwork';
import { QuickActionsMenu } from '../components/QuickActionsMenu';
import type { HiddenGemCategory, HiddenGemWeights } from '../types/mt';

const GEM_CATEGORIES: HiddenGemCategory[] = [
  'All Gems',
  'Underrated Games',
  'Rising Stars',
  'Small but Strong',
  'Breakout Potential',
  'High CCU, Low Visits',
  'Recently Discovered',
  'Returning Hits',
  'Sleeping Giants',
];

const RATIO_PRESETS: Array<{ label: string; maxRatio: string }> = [
  { label: '≤ 250:1', maxRatio: '250' },
  { label: '≤ 1,000:1', maxRatio: '1000' },
  { label: '≤ 2,500:1', maxRatio: '2500' },
  { label: '≤ 5,000:1', maxRatio: '5000' },
  { label: 'Any ratio', maxRatio: '' },
];

export const HiddenGemsView: React.FC = () => {
  const { games, preferences, theme, updateSettings, navigateTo } = useWorkspace();

  const [category, setCategory] = useState<HiddenGemCategory>('All Gems');
  const [weights, setWeights] = useState<HiddenGemWeights>(
    preferences.hiddenGemWeights ?? DEFAULT_HIDDEN_GEM_WEIGHTS
  );
  const [showConfig, setShowConfig] = useState(false);

  // Looser default preset designed to surface 15+ mid-tier/emerging experiences while excluding top-20 mega-hits
  const [maxVisitsPerCcuInput, setMaxVisitsPerCcuInput] = useState('2500');
  const [excludeTopN, setExcludeTopN] = useState('20');
  const [minCcu, setMinCcu] = useState('50');
  const [maxCcu, setMaxCcu] = useState('');
  const [maxVisits, setMaxVisits] = useState('');
  const [minGrowth, setMinGrowth] = useState('');
  const [minLikeRatio, setMinLikeRatio] = useState('');
  const [genreFilter, setGenreFilter] = useState('All');
  const [minDays, setMinDays] = useState('0');
  const [minSnaps, setMinSnaps] = useState('0');

  const genres = useMemo(
    () => [
      'All',
      ...Array.from(new Set(games.map((g) => g.genre).filter((gn) => gn && gn !== 'All'))).sort(),
    ],
    [games]
  );

  const ccuRankMap = useMemo(() => buildCcuRankMap(games), [games]);

  const maxVisitsPerCcu = useMemo(() => {
    if (maxVisitsPerCcuInput.trim() === '') return null;
    const n = Number(maxVisitsPerCcuInput);
    return Number.isFinite(n) && n > 0 ? n : null;
  }, [maxVisitsPerCcuInput]);

  const parsedExcludeTopN = useMemo(() => {
    if (excludeTopN.trim() === '') return 0;
    const n = Math.floor(Number(excludeTopN));
    return Number.isFinite(n) && n > 0 ? n : 0;
  }, [excludeTopN]);

  const { scoredGems, excludedByTopNCount } = useMemo(() => {
    const minC = minCcu !== '' ? Number(minCcu) : null;
    const maxC = maxCcu !== '' ? Number(maxCcu) : null;
    const maxV = maxVisits !== '' ? Number(maxVisits) : null;
    const minG = minGrowth !== '' ? Number(minGrowth) : null;
    const minLr = minLikeRatio !== '' ? Number(minLikeRatio) : null;
    const minD = Number(minDays) || 0;
    const minS = Number(minSnaps) || 0;

    const nowMs = Date.now();
    let excludedTop = 0;

    const matched = games
      .map((g) => scoreHiddenGem(g, weights, nowMs, undefined, ccuRankMap.get(g.id) ?? null))
      .filter((res) => {
        const g = res.game;
        if (parsedExcludeTopN > 0 && res.ccuRank !== null && res.ccuRank <= parsedExcludeTopN) {
          excludedTop += 1;
          return false;
        }
        if (category !== 'All Gems' && !res.categories.includes(category)) return false;
        if (minC !== null && (g.playing === null || g.playing < minC)) return false;
        if (maxC !== null && (g.playing === null || g.playing > maxC)) return false;
        if (maxV !== null && (g.visits === null || g.visits > maxV)) return false;
        if (maxVisitsPerCcu !== null) {
          if (res.visitsPerCcu === null || res.visitsPerCcu > maxVisitsPerCcu) return false;
        }
        if (minG !== null && (g.metrics.ccuGrowthPct7d === null || g.metrics.ccuGrowthPct7d < minG))
          return false;
        if (minLr !== null && (g.metrics.likeRatio === null || g.metrics.likeRatio < minLr))
          return false;
        if (genreFilter !== 'All' && g.genre !== genreFilter) return false;
        if (g.metrics.daysTracked < minD) return false;
        if (g.metrics.snapshotCount < minS) return false;
        return true;
      })
      .sort((a, b) => {
        if (b.overallScore !== a.overallScore) return b.overallScore - a.overallScore;
        return (a.visitsPerCcu ?? Infinity) - (b.visitsPerCcu ?? Infinity);
      });

    return {
      scoredGems: matched,
      excludedByTopNCount: excludedTop,
    };
  }, [
    games,
    weights,
    ccuRankMap,
    parsedExcludeTopN,
    category,
    minCcu,
    maxCcu,
    maxVisits,
    maxVisitsPerCcu,
    minGrowth,
    minLikeRatio,
    genreFilter,
    minDays,
    minSnaps,
  ]);

  const totalConfiguredWeight =
    weights.growth +
    weights.engagement +
    weights.consistency +
    weights.ccuToVisits +
    weights.recentActivity +
    weights.historical;

  const exportCsv = () => {
    const csv = buildCsv(
      [
        'Universe ID',
        'Game',
        'CCU Rank',
        'Opportunity Score',
        'Score Formula',
        'CCU',
        'Visits',
        'Visits per CCU',
        'Like Ratio %',
        '7d Growth %',
        'Categories',
        'Numeric Evidence',
      ],
      scoredGems.map((r) => [
        r.game.universeId,
        r.game.name,
        r.ccuRank ?? '',
        r.overallScore,
        r.scoreFormula,
        r.game.playing,
        r.game.visits,
        r.visitsPerCcu ?? '',
        r.game.metrics.likeRatio?.toFixed(1) ?? '',
        r.game.metrics.ccuGrowthPct7d?.toFixed(1) ?? '',
        r.categories.join(' | '),
        r.reasons.join(' | '),
      ])
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'yuzu-hidden-gems.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl tracking-tight flex items-center gap-2">
            <Gem className="w-5 h-5 text-[var(--mt-accent-ink)]" strokeWidth={1.75} />
            <span>Hidden Gems</span>
          </h1>
          <p className="mt-1 text-sm text-[var(--mt-muted)]">
            Surfaces non-mega-hit experiences with high active concurrency relative to lifetime visits and strong player metrics.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowConfig((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] bg-[var(--mt-elevated)] border border-[var(--mt-border)] text-xs font-medium text-[var(--mt-text)] hover:border-[var(--mt-accent)] whitespace-nowrap"
          >
            <Sliders className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>{showConfig ? 'Hide weights & filters' : 'Weights & filters'}</span>
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] bg-[var(--mt-elevated)] border border-[var(--mt-border)] text-xs font-medium text-[var(--mt-text)] hover:border-[var(--mt-accent)] whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Primary Ratio & Size Cap Filter Bar */}
      <div className="p-4 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
          <div className="flex flex-wrap items-end gap-3 text-xs">
            <div>
              <label
                htmlFor="gem-max-visits-per-ccu"
                className="block text-[11px] text-[var(--mt-muted)] mb-1"
              >
                Max visits per CCU
              </label>
              <input
                id="gem-max-visits-per-ccu"
                data-testid="gem-max-visits-per-ccu"
                type="number"
                min={1}
                value={maxVisitsPerCcuInput}
                onChange={(e) => setMaxVisitsPerCcuInput(e.target.value)}
                placeholder="Any"
                className="w-32 h-8 px-2.5 rounded-[4px] bg-[var(--mt-elevated)] border border-[var(--mt-border)] font-mono-tabular"
              />
            </div>

            <div>
              <label
                htmlFor="gem-exclude-top-n"
                className="block text-[11px] text-[var(--mt-muted)] mb-1"
              >
                Exclude top N by CCU
              </label>
              <input
                id="gem-exclude-top-n"
                data-testid="gem-exclude-top-n"
                type="number"
                min={0}
                value={excludeTopN}
                onChange={(e) => setExcludeTopN(e.target.value)}
                placeholder="0"
                className="w-28 h-8 px-2.5 rounded-[4px] bg-[var(--mt-elevated)] border border-[var(--mt-border)] font-mono-tabular"
              />
            </div>

            <div>
              <label
                htmlFor="gem-bar-min-ccu"
                className="block text-[11px] text-[var(--mt-muted)] mb-1"
              >
                Min CCU
              </label>
              <input
                id="gem-bar-min-ccu"
                type="number"
                min={0}
                value={minCcu}
                onChange={(e) => setMinCcu(e.target.value)}
                className="w-24 h-8 px-2.5 rounded-[4px] bg-[var(--mt-elevated)] border border-[var(--mt-border)] font-mono-tabular"
              />
            </div>

            <div>
              <label
                htmlFor="gem-bar-max-ccu"
                className="block text-[11px] text-[var(--mt-muted)] mb-1"
              >
                Max CCU
              </label>
              <input
                id="gem-bar-max-ccu"
                data-testid="gem-max-ccu"
                type="number"
                min={0}
                value={maxCcu}
                onChange={(e) => setMaxCcu(e.target.value)}
                placeholder="Any"
                className="w-28 h-8 px-2.5 rounded-[4px] bg-[var(--mt-elevated)] border border-[var(--mt-border)] font-mono-tabular"
              />
            </div>

            <div>
              <label
                htmlFor="gem-bar-max-visits"
                className="block text-[11px] text-[var(--mt-muted)] mb-1"
              >
                Max visits
              </label>
              <input
                id="gem-bar-max-visits"
                type="number"
                min={0}
                value={maxVisits}
                onChange={(e) => setMaxVisits(e.target.value)}
                placeholder="Any"
                className="w-32 h-8 px-2.5 rounded-[4px] bg-[var(--mt-elevated)] border border-[var(--mt-border)] font-mono-tabular"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-[var(--mt-muted)] mr-1">Ratio presets:</span>
            {RATIO_PRESETS.map((preset) => {
              const active = maxVisitsPerCcuInput === preset.maxRatio;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setMaxVisitsPerCcuInput(preset.maxRatio)}
                  className={`px-2.5 py-1 rounded-[4px] border font-mono-tabular transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[var(--mt-accent-soft)] border-[var(--mt-accent)] text-[var(--mt-text)] font-medium'
                      : 'bg-[var(--mt-elevated)] border-[var(--mt-border)] text-[var(--mt-muted)] hover:text-[var(--mt-text)]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--mt-border)] text-xs text-[var(--mt-muted)]">
          <span>
            {maxVisitsPerCcu !== null ? (
              <>
                Limit:{' '}
                <strong className="text-[var(--mt-text)] font-mono-tabular">
                  &le; {maxVisitsPerCcu.toLocaleString('en-US')}:1 visits per CCU
                </strong>
              </>
            ) : (
              'Limit: Any visits-per-CCU ratio'
            )}
            {parsedExcludeTopN > 0 && (
              <> · Top {parsedExcludeTopN} by CCU excluded</>
            )}
          </span>
          <span data-testid="gems-result-count" className="font-mono-tabular">
            Showing <strong className="text-[var(--mt-text)]">{pluralize(scoredGems.length, 'gem')}</strong>
            {excludedByTopNCount > 0
              ? ` (${pluralize(excludedByTopNCount, 'top-CCU title')} excluded)`
              : ''}
          </span>
        </div>
      </div>

      {/* Category tabs */}
      <div className="flex flex-wrap gap-1.5 p-1.5 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)]">
        {GEM_CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`px-3 py-1.5 rounded-[4px] text-xs font-medium transition-colors whitespace-nowrap ${
              category === cat
                ? 'bg-[var(--mt-accent)] text-[var(--mt-accent-fg)]'
                : 'text-[var(--mt-muted)] hover:text-[var(--mt-text)] hover:bg-[var(--mt-elevated)]'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Configurable Weights & Extra Filters */}
      {showConfig && (
        <div className="p-5 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display font-semibold text-sm">
                  Scoring weights ({totalConfiguredWeight}% configured; active metrics normalized to 100%)
                </h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setWeights(DEFAULT_HIDDEN_GEM_WEIGHTS)}
                    className="text-xs text-[var(--mt-muted)] hover:text-[var(--mt-text)]"
                  >
                    Reset defaults
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateSettings(theme, { ...preferences, hiddenGemWeights: weights })
                    }
                    className="px-2.5 py-1 rounded-[4px] bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] text-xs font-medium"
                  >
                    Save preset
                  </button>
                </div>
              </div>
              {(
                [
                  ['growth', 'Recent CCU growth'],
                  ['engagement', 'Like ratio & favorites'],
                  ['consistency', 'Snapshot consistency'],
                  ['ccuToVisits', 'Visits-per-CCU efficiency'],
                  ['recentActivity', 'Update recency'],
                  ['historical', 'Peak retention'],
                ] as const
              ).map(([key, label]) => (
                <div key={key} className="flex items-center gap-3 text-xs">
                  <label htmlFor={`weight-${key}`} className="w-44 text-[var(--mt-muted)]">
                    {label}
                  </label>
                  <input
                    id={`weight-${key}`}
                    type="range"
                    min={0}
                    max={60}
                    value={weights[key]}
                    onChange={(e) =>
                      setWeights((prev) => ({ ...prev, [key]: Number(e.target.value) }))
                    }
                    className="flex-1 accent-[var(--mt-accent)]"
                  />
                  <span className="w-10 text-right font-mono-tabular">{weights[key]}%</span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label htmlFor="gem-min-growth" className="block text-[11px] text-[var(--mt-muted)] mb-1">
                  Min 7d growth %
                </label>
                <input
                  id="gem-min-growth"
                  type="number"
                  value={minGrowth}
                  onChange={(e) => setMinGrowth(e.target.value)}
                  placeholder="Any"
                  className="w-full h-8 px-2.5 rounded-[4px] bg-[var(--mt-elevated)] border border-[var(--mt-border)] font-mono-tabular"
                />
              </div>
              <div>
                <label htmlFor="gem-min-like" className="block text-[11px] text-[var(--mt-muted)] mb-1">
                  Min like ratio %
                </label>
                <input
                  id="gem-min-like"
                  type="number"
                  value={minLikeRatio}
                  onChange={(e) => setMinLikeRatio(e.target.value)}
                  placeholder="Any"
                  className="w-full h-8 px-2.5 rounded-[4px] bg-[var(--mt-elevated)] border border-[var(--mt-border)] font-mono-tabular"
                />
              </div>
              <div>
                <label htmlFor="gem-genre" className="block text-[11px] text-[var(--mt-muted)] mb-1">
                  Genre
                </label>
                <select
                  id="gem-genre"
                  value={genreFilter}
                  onChange={(e) => setGenreFilter(e.target.value)}
                  className="w-full h-8 px-2 rounded-[4px] bg-[var(--mt-elevated)] border border-[var(--mt-border)]"
                >
                  {genres.map((gn) => (
                    <option key={gn} value={gn}>
                      {gn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="gem-min-days" className="block text-[11px] text-[var(--mt-muted)] mb-1">
                  Min days tracked
                </label>
                <input
                  id="gem-min-days"
                  type="number"
                  value={minDays}
                  onChange={(e) => setMinDays(e.target.value)}
                  className="w-full h-8 px-2.5 rounded-[4px] bg-[var(--mt-elevated)] border border-[var(--mt-border)] font-mono-tabular"
                />
              </div>
              <div>
                <label htmlFor="gem-min-snaps" className="block text-[11px] text-[var(--mt-muted)] mb-1">
                  Min snapshots
                </label>
                <input
                  id="gem-min-snaps"
                  type="number"
                  value={minSnaps}
                  onChange={(e) => setMinSnaps(e.target.value)}
                  className="w-full h-8 px-2.5 rounded-[4px] bg-[var(--mt-elevated)] border border-[var(--mt-border)] font-mono-tabular"
                />
              </div>
            </div>
          </div>
          <p className="text-[11px] text-[var(--mt-muted)] border-t border-[var(--mt-border)] pt-3">
            Scores combine only the metrics with recorded observations for each experience, normalized so active weights always sum to 100%. Hover any score to inspect its exact formula.
          </p>
        </div>
      )}

      {/* Gems list */}
      {scoredGems.length === 0 ? (
        <div className="p-10 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] text-center space-y-3">
          <p className="text-sm text-[var(--mt-muted)]">
            No indexed experiences match these Hidden Gems filters.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                setMaxVisitsPerCcuInput('5000');
                setMinCcu('50');
                setMaxCcu('');
                setCategory('All Gems');
              }}
              className="px-3 py-1.5 rounded-[4px] bg-[var(--mt-elevated)] border border-[var(--mt-border)] text-[var(--mt-text)] hover:border-[var(--mt-accent)]"
            >
              Widen to ≤ 5,000:1
            </button>
            <button
              type="button"
              onClick={() => {
                setMaxVisitsPerCcuInput('');
                setMinCcu('50');
                setMaxCcu('');
                setCategory('All Gems');
              }}
              className="px-3 py-1.5 rounded-[4px] bg-[var(--mt-elevated)] border border-[var(--mt-border)] text-[var(--mt-text)] hover:border-[var(--mt-accent)]"
            >
              Clear ratio limit
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4" data-testid="hidden-gems-grid">
          {scoredGems.map((res) => {
            const g = res.game;
            const visitsRatioLabel = formatVisitsPerCcu(g.visits, g.playing);
            return (
              <article
                key={g.id}
                data-testid="hidden-gem-card"
                data-ccu-rank={res.ccuRank ?? ''}
                className="p-4 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => navigateTo('game-detail', g.universeId)}
                      className="flex items-center gap-3 min-w-0 text-left group"
                    >
                      <GameArtwork
                        name={g.name}
                        genre={g.genre}
                        universeId={g.universeId}
                        iconUrl={g.iconUrl}
                        thumbnailUrl={g.thumbnailUrl}
                        className="w-11 h-11 rounded-[4px] shrink-0"
                      />
                      <div className="min-w-0">
                        <h3 className="font-display font-semibold text-sm text-[var(--mt-text)] group-hover:text-[var(--mt-accent-ink)] truncate">
                          {g.name}
                        </h3>
                        <div className="text-xs text-[var(--mt-muted)] truncate">
                          {g.creatorName} · {g.genre}
                          {res.ccuRank !== null ? ` · Rank #${res.ccuRank}` : ''}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-3 shrink-0">
                      <div
                        data-testid="gem-score-badge"
                        title={res.scoreFormula}
                        className="text-right cursor-help"
                      >
                        <div className="font-mono-tabular font-bold text-lg text-[var(--mt-accent-ink)] inline-flex items-center gap-1">
                          <span>{res.overallScore.toFixed(1)}</span>
                          <Info className="w-3 h-3 text-[var(--mt-muted)]" strokeWidth={1.75} aria-hidden="true" />
                        </div>
                        <div className="text-[11px] font-mono-tabular text-[var(--mt-muted)] flex items-center justify-end gap-1.5">
                          <span>{pluralize(g.metrics.snapshotCount, 'snap')}</span>
                          {res.isLimitedData && (
                            <span
                              data-testid="gem-limited-data"
                              title="Fewer than 3 trusted snapshots — consistency score omitted from weighting"
                              className="px-1.5 py-0.5 rounded-[3px] border border-[var(--mt-border)] bg-[var(--mt-elevated)] text-[10px] text-[var(--mt-muted)]"
                            >
                              limited data
                            </span>
                          )}
                        </div>
                      </div>
                      <QuickActionsMenu game={g} compact />
                    </div>
                  </div>

                  {/* Measured numeric metrics (4 real Roblox fields, zero synthetic originality score) */}
                  <div className="mt-3.5 grid grid-cols-4 gap-2 py-2.5 border-y border-[var(--mt-border)] text-xs">
                    <div>
                      <div className="text-[11px] text-[var(--mt-muted)]">CCU</div>
                      <div
                        className={`font-mono-tabular font-semibold ${
                          g.playing === null ? 'text-[var(--mt-muted)]' : ''
                        }`}
                      >
                        {formatCompactNumber(g.playing)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--mt-muted)]">Visits</div>
                      <div
                        className={`font-mono-tabular font-semibold ${
                          g.visits === null ? 'text-[var(--mt-muted)]' : ''
                        }`}
                      >
                        {formatCompactNumber(g.visits)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--mt-muted)]">Visits / CCU</div>
                      <div
                        title={!visitsRatioLabel ? 'Requires non-zero CCU and visits' : undefined}
                        className={`font-mono-tabular font-semibold ${
                          visitsRatioLabel ? 'text-[var(--mt-accent-ink)]' : 'text-[var(--mt-muted)] cursor-help'
                        }`}
                      >
                        {visitsRatioLabel ?? '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--mt-muted)]">
                        {g.metrics.ccuGrowthPct7d !== null ? '7d growth' : 'Like ratio'}
                      </div>
                      <div
                        title={
                          g.metrics.ccuGrowthPct7d === null && g.metrics.likeRatio === null
                            ? 'Votes not reported by Roblox API'
                            : undefined
                        }
                        className={`font-mono-tabular font-semibold ${
                          g.metrics.ccuGrowthPct7d !== null
                            ? g.metrics.ccuGrowthPct7d >= 0
                              ? 'text-[var(--mt-green)]'
                              : 'text-[var(--mt-red)]'
                            : g.metrics.likeRatio === null
                            ? 'text-[var(--mt-muted)] cursor-help'
                            : 'text-[var(--mt-text)]'
                        }`}
                      >
                        {g.metrics.ccuGrowthPct7d !== null
                          ? formatPercent(g.metrics.ccuGrowthPct7d, true)
                          : formatPercent(g.metrics.likeRatio)}
                      </div>
                    </div>
                  </div>

                  {/* Numeric-only evidence bullets */}
                  <div className="mt-3">
                    <div className="text-xs font-medium text-[var(--mt-text)] mb-1.5">
                      Why identified
                    </div>
                    <ul className="space-y-1 text-xs text-[var(--mt-muted)] font-mono-tabular">
                      {res.reasons.map((reason, idx) => {
                        const isConsistencyReason = reason.toLowerCase().includes('consistency');
                        return (
                          <li
                            key={idx}
                            data-testid={isConsistencyReason ? 'gem-consistency-reason' : undefined}
                            title={
                              isConsistencyReason
                                ? 'Consistency measures the share of consecutive trusted snapshot intervals with rising CCU (100% = every measured interval increased; requires 3+ snapshots).'
                                : undefined
                            }
                            className={`leading-snug ${
                              isConsistencyReason
                                ? 'cursor-help underline decoration-dotted decoration-[var(--mt-border)] underline-offset-2'
                                : ''
                            }`}
                          >
                            • {reason}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 text-[11px] text-[var(--mt-muted)] pt-2 border-t border-[var(--mt-border)]">
                  <span className="truncate">
                    {res.categories.length > 0 ? res.categories.join(' · ') : 'General Index'}
                  </span>
                  <button
                    type="button"
                    onClick={() => navigateTo('game-detail', g.universeId)}
                    className="text-[var(--mt-accent-ink)] font-medium hover:underline whitespace-nowrap shrink-0"
                  >
                    Full research
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
