import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, LayoutGrid, Rows3, Table as TableIcon } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { buildCsv, formatCompactNumber, formatPercent } from '../lib/analytics';
import { GameArtwork } from '../components/GameArtwork';
import { QuickActionsMenu } from '../components/QuickActionsMenu';

type DisplayMode = 'grid' | 'compact' | 'table';
type SortKey =
  | 'ccu_desc'
  | 'ccu_asc'
  | 'visits_desc'
  | 'visits_asc'
  | 'favorites_desc'
  | 'likes_desc'
  | 'like_ratio_desc'
  | 'growth_desc'
  | 'growth_asc'
  | 'created_desc'
  | 'updated_desc'
  | 'peak_desc'
  | 'consistency_desc';

export const DiscoverView: React.FC = () => {
  const { games, navigateTo, prioritySearchRoblox } = useWorkspace();
  const [displayMode, setDisplayMode] = useState<DisplayMode>('grid');
  const [search, setSearch] = useState('');
  const [liveSearching, setLiveSearching] = useState(false);
  const [priorityMatchedIds, setPriorityMatchedIds] = useState<number[]>([]);
  const fetchedQueriesRef = useRef<Set<string>>(new Set());
  const [genre, setGenre] = useState('All');
  const [creatorFilter, setCreatorFilter] = useState('');
  const [minCcu, setMinCcu] = useState('');
  const [maxCcu, setMaxCcu] = useState('');
  const [minVisits, setMinVisits] = useState('');
  const [maxVisits, setMaxVisits] = useState('');
  const [minLikeRatio, setMinLikeRatio] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('ccu_desc');
  const [page, setPage] = useState(1);
  const pageSize = displayMode === 'table' ? 15 : 12;

  const genres = useMemo(
    () => [
      'All',
      ...Array.from(new Set(games.map((g) => g.genre).filter((gn) => gn && gn !== 'All'))).sort(),
    ],
    [games]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const cf = creatorFilter.trim().toLowerCase();
    const minC = minCcu !== '' ? Number(minCcu) : null;
    const maxC = maxCcu !== '' ? Number(maxCcu) : null;
    const minV = minVisits !== '' ? Number(minVisits) : null;
    const maxV = maxVisits !== '' ? Number(maxVisits) : null;
    const minLr = minLikeRatio !== '' ? Number(minLikeRatio) : null;

    const prioritySet = new Set(priorityMatchedIds);
    const matching = games.filter((g) => {
      if (q) {
        const hit =
          prioritySet.has(g.universeId) ||
          g.name.toLowerCase().includes(q) ||
          g.creatorName.toLowerCase().includes(q) ||
          String(g.universeId).includes(q) ||
          String(g.rootPlaceId ?? '').includes(q) ||
          (g.description ?? '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      if (genre !== 'All' && g.genre !== genre) return false;
      if (cf) {
        const cHit =
          g.creatorName.toLowerCase().includes(cf) ||
          (g.creatorGroupName ?? '').toLowerCase().includes(cf);
        if (!cHit) return false;
      }
      if (minC !== null && (g.playing === null || g.playing < minC)) return false;
      if (maxC !== null && (g.playing === null || g.playing > maxC)) return false;
      if (minV !== null && (g.visits === null || g.visits < minV)) return false;
      if (maxV !== null && (g.visits === null || g.visits > maxV)) return false;
      if (minLr !== null && (g.metrics.likeRatio === null || g.metrics.likeRatio < minLr))
        return false;
      return true;
    });

    const relevanceScore = (g: (typeof games)[number]) => {
      if (!q) return 0;
      const n = g.name.toLowerCase();
      if (String(g.universeId) === q || String(g.rootPlaceId ?? '') === q || n === q) return 4;
      if (n.startsWith(q)) return 3;
      if (n.includes(q)) return 2;
      if (prioritySet.has(g.universeId)) return 1;
      return 0;
    };

    return matching.sort((a, b) => {
      if (q) {
        const relDiff = relevanceScore(b) - relevanceScore(a);
        if (relDiff !== 0) return relDiff;
      }
      const val = (v: number | null | undefined, fallback: number) =>
        v === null || v === undefined ? fallback : v;
      switch (sortKey) {
        case 'ccu_desc':
          return val(b.playing, -1) - val(a.playing, -1);
        case 'ccu_asc':
          return val(a.playing, Infinity) - val(b.playing, Infinity);
        case 'visits_desc':
          return val(b.visits, -1) - val(a.visits, -1);
        case 'visits_asc':
          return val(a.visits, Infinity) - val(b.visits, Infinity);
        case 'favorites_desc':
          return val(b.favorites, -1) - val(a.favorites, -1);
        case 'likes_desc':
          return val(b.likes, -1) - val(a.likes, -1);
        case 'like_ratio_desc':
          return val(b.metrics.likeRatio, -1) - val(a.metrics.likeRatio, -1);
        case 'growth_desc':
          return val(b.metrics.ccuGrowthPct7d, -9999) - val(a.metrics.ccuGrowthPct7d, -9999);
        case 'growth_asc':
          return val(a.metrics.ccuGrowthPct7d, 9999) - val(b.metrics.ccuGrowthPct7d, 9999);
        case 'created_desc':
          return (
            new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime()
          );
        case 'updated_desc':
          return (
            new Date(b.updatedAt ?? 0).getTime() - new Date(a.updatedAt ?? 0).getTime()
          );
        case 'peak_desc':
          return val(b.metrics.peakCcu, -1) - val(a.metrics.peakCcu, -1);
        case 'consistency_desc':
          return val(b.metrics.growthConsistency, -1) - val(a.metrics.growthConsistency, -1);
        default:
          return 0;
      }
    });
  }, [games, search, priorityMatchedIds, genre, creatorFilter, minCcu, maxCcu, minVisits, maxVisits, minLikeRatio, sortKey]);

  const triggerPrioritySearch = useCallback(
    async (raw: string, force = false) => {
      const trimmed = raw.trim();
      if (trimmed.length < 2 && !/^\d+$/.test(trimmed)) return;
      const key = trimmed.toLowerCase();
      if (!force && fetchedQueriesRef.current.has(key)) return;
      fetchedQueriesRef.current.add(key);
      setLiveSearching(true);
      try {
        const res = await prioritySearchRoblox(trimmed);
        if (res.games.length > 0) {
          setPriorityMatchedIds(res.games.map((g) => g.universeId));
        }
      } catch {
        // Keep local matches visible if live Roblox search fails
      } finally {
        setLiveSearching(false);
      }
    },
    [prioritySearchRoblox]
  );

  useEffect(() => {
    const trimmed = search.trim();
    if (trimmed.length < 2 && !/^\d+$/.test(trimmed)) {
      setPriorityMatchedIds((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    const qLower = trimmed.toLowerCase();
    const hasStrongMatch = games.some(
      (g) =>
        g.name.toLowerCase() === qLower ||
        g.name.toLowerCase().startsWith(qLower) ||
        String(g.universeId) === qLower ||
        String(g.rootPlaceId ?? '') === qLower
    );
    if (hasStrongMatch || fetchedQueriesRef.current.has(qLower)) return;

    const timer = setTimeout(() => {
      void triggerPrioritySearch(trimmed);
    }, 300);
    return () => clearTimeout(timer);
  }, [search, games, triggerPrioritySearch]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visibleGames = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const exportCsv = () => {
    const csv = buildCsv(
      ['Universe ID', 'Game', 'Creator', 'Genre', 'CCU', '7d Growth %', 'Visits', 'Favorites', 'Like Ratio %'],
      filtered.map((g) => [
        g.universeId,
        g.name,
        g.creatorName,
        g.genre,
        g.playing,
        g.metrics.ccuGrowthPct7d !== null ? g.metrics.ccuGrowthPct7d.toFixed(1) : '',
        g.visits,
        g.favorites,
        g.metrics.likeRatio !== null ? g.metrics.likeRatio.toFixed(1) : '',
      ])
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'yuzu-discover.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl tracking-tight">Discover Experiences</h1>
          <p className="mt-1 text-sm text-[var(--mt-muted)]">
            Showing {filtered.length} of {games.length} indexed Roblox experiences.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center p-1 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)]">
            <button
              type="button"
              onClick={() => setDisplayMode('grid')}
              aria-label="Grid view"
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
                displayMode === 'grid'
                  ? 'bg-[var(--mt-card)] text-[var(--mt-text)]'
                  : 'text-[var(--mt-muted)] hover:text-[var(--mt-text)]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Grid</span>
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode('compact')}
              aria-label="Compact grid view"
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
                displayMode === 'compact'
                  ? 'bg-[var(--mt-card)] text-[var(--mt-text)]'
                  : 'text-[var(--mt-muted)] hover:text-[var(--mt-text)]'
              }`}
            >
              <Rows3 className="w-3.5 h-3.5" />
              <span>Compact</span>
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode('table')}
              aria-label="Detailed table view"
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
                displayMode === 'table'
                  ? 'bg-[var(--mt-card)] text-[var(--mt-text)]'
                  : 'text-[var(--mt-muted)] hover:text-[var(--mt-text)]'
              }`}
            >
              <TableIcon className="w-3.5 h-3.5" />
              <span>Table</span>
            </button>
          </div>
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)] text-xs font-medium text-[var(--mt-text)] hover:border-[var(--mt-purple)] whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Filters bar */}
      <div className="p-4 rounded-xl bg-[var(--mt-card)] border border-[var(--mt-border)] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div>
          <label htmlFor="discover-search" className="block text-[11px] font-medium text-[var(--mt-muted)] mb-1">
            Game / Universe ID
          </label>
          <input
            id="discover-search"
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPriorityMatchedIds((prev) => (prev.length === 0 ? prev : []));
              setPage(1);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && search.trim()) {
                e.preventDefault();
                void triggerPrioritySearch(search, true);
              }
            }}
            placeholder="Name, ID, or Roblox URL..."
            className="w-full h-9 px-3 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)]"
          />
        </div>
        <div>
          <label htmlFor="discover-creator" className="block text-[11px] font-medium text-[var(--mt-muted)] mb-1">
            Developer / Group
          </label>
          <input
            id="discover-creator"
            type="text"
            value={creatorFilter}
            onChange={(e) => {
              setCreatorFilter(e.target.value);
              setPage(1);
            }}
            placeholder="Creator name..."
            className="w-full h-9 px-3 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)]"
          />
        </div>
        <div>
          <label htmlFor="discover-genre" className="block text-[11px] font-medium text-[var(--mt-muted)] mb-1">
            Genre
          </label>
          <select
            id="discover-genre"
            value={genre}
            onChange={(e) => {
              setGenre(e.target.value);
              setPage(1);
            }}
            className="w-full h-9 px-2.5 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)]"
          >
            {genres.map((gn) => (
              <option key={gn} value={gn}>
                {gn}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <div>
            <label htmlFor="discover-min-ccu" className="block text-[11px] font-medium text-[var(--mt-muted)] mb-1">
              Min CCU
            </label>
            <input
              id="discover-min-ccu"
              type="number"
              value={minCcu}
              onChange={(e) => {
                setMinCcu(e.target.value);
                setPage(1);
              }}
              placeholder="0"
              className="w-full h-9 px-2.5 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)] text-xs font-mono-tabular text-[var(--mt-text)]"
            />
          </div>
          <div>
            <label htmlFor="discover-max-ccu" className="block text-[11px] font-medium text-[var(--mt-muted)] mb-1">
              Max CCU
            </label>
            <input
              id="discover-max-ccu"
              type="number"
              value={maxCcu}
              onChange={(e) => {
                setMaxCcu(e.target.value);
                setPage(1);
              }}
              placeholder="Any"
              className="w-full h-9 px-2.5 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)] text-xs font-mono-tabular text-[var(--mt-text)]"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <div>
            <label htmlFor="discover-max-visits" className="block text-[11px] font-medium text-[var(--mt-muted)] mb-1">
              Max Visits
            </label>
            <input
              id="discover-max-visits"
              type="number"
              value={maxVisits}
              onChange={(e) => {
                setMaxVisits(e.target.value);
                setPage(1);
              }}
              placeholder="Any"
              className="w-full h-9 px-2.5 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)] text-xs font-mono-tabular text-[var(--mt-text)]"
            />
          </div>
          <div>
            <label htmlFor="discover-min-like" className="block text-[11px] font-medium text-[var(--mt-muted)] mb-1">
              Min Like %
            </label>
            <input
              id="discover-min-like"
              type="number"
              value={minLikeRatio}
              onChange={(e) => {
                setMinLikeRatio(e.target.value);
                setPage(1);
              }}
              placeholder="0"
              className="w-full h-9 px-2.5 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)] text-xs font-mono-tabular text-[var(--mt-text)]"
            />
          </div>
        </div>
        <div>
          <label htmlFor="discover-sort" className="block text-[11px] font-medium text-[var(--mt-muted)] mb-1">
            Sort By
          </label>
          <select
            id="discover-sort"
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as SortKey)}
            className="w-full h-9 px-2.5 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)]"
          >
            <option value="ccu_desc">Highest CCU</option>
            <option value="ccu_asc">Lowest CCU</option>
            <option value="growth_desc">Highest 7d CCU Growth</option>
            <option value="growth_asc">Lowest 7d CCU Growth</option>
            <option value="visits_desc">Highest Visits</option>
            <option value="visits_asc">Lowest Visits</option>
            <option value="favorites_desc">Highest Favorites</option>
            <option value="likes_desc">Highest Likes</option>
            <option value="like_ratio_desc">Highest Like Ratio</option>
            <option value="peak_desc">Highest Recorded Peak CCU</option>
            <option value="consistency_desc">Most Consistent Growth</option>
            <option value="updated_desc">Recently Updated</option>
            <option value="created_desc">Recently Created</option>
          </select>
        </div>
      </div>

      {/* Results */}
      {liveSearching && visibleGames.length === 0 ? (
        <div className="p-12 rounded-xl bg-[var(--mt-card)] border border-[var(--mt-border)] text-center">
          <div className="text-sm font-medium text-[var(--mt-cyan)]">
            Priority fetching &ldquo;{search.trim()}&rdquo; from live Roblox API...
          </div>
          <p className="mt-1 text-xs text-[var(--mt-muted)]">
            Bypassing background discovery queue so your searched experience loads immediately.
          </p>
        </div>
      ) : visibleGames.length === 0 ? (
        <div className="p-12 rounded-xl bg-[var(--mt-card)] border border-[var(--mt-border)] text-center space-y-3">
          <div className="text-sm font-medium text-[var(--mt-text)]">No matching experiences</div>
          <p className="text-xs text-[var(--mt-muted)]">
            Relax one of your filters or run a live priority search on Roblox.
          </p>
          {search.trim().length > 0 && (
            <button
              type="button"
              onClick={() => void triggerPrioritySearch(search, true)}
              className="px-3.5 py-2 rounded-lg bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] text-xs font-medium hover:opacity-90"
            >
              Priority Fetch &ldquo;{search.trim()}&rdquo; from Roblox
            </button>
          )}
        </div>
      ) : displayMode === 'table' ? (
        <div className="rounded-xl bg-[var(--mt-card)] border border-[var(--mt-border)] overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-[var(--mt-sidebar)] border-b border-[var(--mt-border)] text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--mt-muted)]">
              <tr>
                <th className="py-2.5 px-4 font-medium">Experience</th>
                <th className="py-2.5 px-3 font-medium">Creator</th>
                <th className="py-2.5 px-3 font-medium">Genre</th>
                <th className="py-2.5 px-3 font-medium text-right">CCU</th>
                <th className="py-2.5 px-3 font-medium text-right">7d Growth</th>
                <th className="py-2.5 px-3 font-medium text-right">Visits</th>
                <th className="py-2.5 px-3 font-medium text-right">Favorites</th>
                <th className="py-2.5 px-3 font-medium text-right">Like Ratio</th>
                <th className="py-2.5 px-3 font-medium text-right">Updated</th>
                <th className="py-2.5 px-4 font-medium text-right" aria-label="Row actions" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--mt-border)]">
              {visibleGames.map((g) => (
                <tr key={g.id} className="hover:bg-[var(--mt-elevated)]/60 transition-colors">
                  <td className="py-2.5 px-4">
                    <button
                      type="button"
                      onClick={() => navigateTo('game-detail', g.universeId)}
                      className="flex items-center gap-2.5 text-left hover:text-[var(--mt-purple)]"
                    >
                      <GameArtwork
                        name={g.name}
                        genre={g.genre}
                        universeId={g.universeId}
                        iconUrl={g.iconUrl}
                        thumbnailUrl={g.thumbnailUrl}
                        className="w-7 h-7 rounded-md shrink-0"
                      />
                      <span className="font-medium text-[var(--mt-text)] truncate max-w-[200px]">
                        {g.name}
                      </span>
                    </button>
                  </td>
                  <td className="py-2.5 px-3 text-[var(--mt-muted)] truncate max-w-[140px]">
                    {g.creatorName}
                  </td>
                  <td className="py-2.5 px-3 text-[var(--mt-muted)]">{g.genre}</td>
                  <td className="py-2.5 px-3 text-right font-mono-tabular font-medium">
                    {formatCompactNumber(g.playing)}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right font-mono-tabular ${
                      g.metrics.ccuGrowthPct7d === null
                        ? 'text-[var(--mt-muted)]'
                        : g.metrics.ccuGrowthPct7d >= 0
                        ? 'text-[var(--mt-green)]'
                        : 'text-[var(--mt-red)]'
                    }`}
                  >
                    {formatPercent(g.metrics.ccuGrowthPct7d, true)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-tabular">
                    {formatCompactNumber(g.visits)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-tabular">
                    {formatCompactNumber(g.favorites)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-tabular">
                    {formatPercent(g.metrics.likeRatio)}
                  </td>
                  <td
                    title={!g.updatedAt ? 'Update timestamp not reported by Roblox API' : undefined}
                    className={`py-2.5 px-3 text-right text-[var(--mt-muted)] font-mono-tabular ${!g.updatedAt ? 'cursor-help' : ''}`}
                  >
                    {g.updatedAt ? new Date(g.updatedAt).toLocaleDateString() : '—'}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <QuickActionsMenu game={g} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div
          className={`grid gap-4 ${
            displayMode === 'compact'
              ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
              : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
          }`}
        >
          {visibleGames.map((g) => (
            <article
              key={g.id}
              className="rounded-xl bg-[var(--mt-card)] border border-[var(--mt-border)] overflow-hidden flex flex-col justify-between hover:border-[var(--mt-purple)]/60 transition-colors"
            >
              <div>
                {displayMode === 'grid' && (
                  <button
                    type="button"
                    onClick={() => navigateTo('game-detail', g.universeId)}
                    className="w-full block relative aspect-[16/9] overflow-hidden text-left"
                  >
                    <GameArtwork
                      name={g.name}
                      genre={g.genre}
                      universeId={g.universeId}
                      iconUrl={g.iconUrl}
                      thumbnailUrl={g.thumbnailUrl}
                      variant="banner"
                      className="w-full h-full"
                    />
                  </button>
                )}

                <div className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => navigateTo('game-detail', g.universeId)}
                      className="flex items-center gap-2.5 min-w-0 text-left group"
                    >
                      <GameArtwork
                        name={g.name}
                        genre={g.genre}
                        universeId={g.universeId}
                        iconUrl={g.iconUrl}
                        thumbnailUrl={g.thumbnailUrl}
                        className="w-10 h-10 rounded-lg shrink-0"
                      />
                      <div className="min-w-0">
                        <h3 className="font-display font-semibold text-sm text-[var(--mt-text)] group-hover:text-[var(--mt-purple)] truncate">
                          {g.name}
                        </h3>
                        <div className="text-xs text-[var(--mt-muted)] truncate">
                          {g.creatorName}
                          {g.creatorGroupName ? ` (${g.creatorType})` : ''} · {g.genre}
                        </div>
                      </div>
                    </button>
                    <QuickActionsMenu game={g} compact />
                  </div>

                  <div className="mt-4 grid grid-cols-3 gap-2 pt-3 border-t border-[var(--mt-border)] text-xs">
                    <div>
                      <div className="text-[11px] text-[var(--mt-muted)]">CCU</div>
                      <div className="font-mono-tabular font-semibold text-[var(--mt-text)]">
                        {formatCompactNumber(g.playing)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--mt-muted)]">7d Growth</div>
                      <div
                        className={`font-mono-tabular font-semibold ${
                          g.metrics.ccuGrowthPct7d === null
                            ? 'text-[var(--mt-muted)]'
                            : g.metrics.ccuGrowthPct7d >= 0
                            ? 'text-[var(--mt-green)]'
                            : 'text-[var(--mt-red)]'
                        }`}
                      >
                        {formatPercent(g.metrics.ccuGrowthPct7d, true)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--mt-muted)]">Like Ratio</div>
                      <div className="font-mono-tabular font-semibold text-[var(--mt-text)]">
                        {formatPercent(g.metrics.likeRatio)}
                      </div>
                    </div>
                  </div>

                  {displayMode === 'grid' && (
                    <div className="mt-3 pt-2.5 border-t border-[var(--mt-border)] flex items-center justify-between text-[11px] text-[var(--mt-muted)] font-mono-tabular">
                      <span>{formatCompactNumber(g.visits)} visits</span>
                      <span>{formatCompactNumber(g.favorites)} favs</span>
                      <span>
                        Upd {g.updatedAt ? new Date(g.updatedAt).toLocaleDateString() : 'N/A'}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2 text-xs">
          <span className="text-[var(--mt-muted)] font-mono-tabular">
            Page {safePage} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)] disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1.5 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)] disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
