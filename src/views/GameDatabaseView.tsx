import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  Compass,
  Download,
  GitCompare,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  buildCsv,
  CANONICAL_GENRES,
  formatExactNumber,
  formatVisitsPerCcu,
  isUnclassifiedGenre,
} from '../lib/analytics';
import {
  CcuSparkline,
  DeltaCell,
  MetricNumber,
} from '../components/AnalyticsPrimitives';
import { GameArtwork } from '../components/GameArtwork';
import { QuickActionsMenu } from '../components/QuickActionsMenu';

type DensityMode = 'compact' | 'default' | 'comfortable';
type SortField =
  | 'name'
  | 'playing'
  | 'ccuGrowthPct24h'
  | 'visits'
  | 'visitToCcuRatio'
  | 'likeRatio'
  | 'snapshotCount';

const DENSITY_CLASSES: Record<DensityMode, { cell: string; text: string; art: string }> = {
  compact: { cell: 'py-1', text: 'text-[11px]', art: 'w-5 h-5' },
  default: { cell: 'py-2', text: 'text-xs', art: 'w-7 h-7' },
  comfortable: { cell: 'py-3', text: 'text-[13px]', art: 'w-8 h-8' },
};

export const GameDatabaseView: React.FC = () => {
  const {
    games,
    navigateTo,
    syncRobloxGames,
    prioritySearchRoblox,
    refreshAllSnapshots,
    toggleWatchlist,
    setCompareGameIds,
    autoIndexEnabled,
    setAutoIndexEnabled,
    autoIndexStatus,
    databaseNeedsGenreOnly,
    setDatabaseNeedsGenreOnly,
    updateGameGenre,
  } = useWorkspace();

  const [query, setQuery] = useState('');
  const [liveFilterSearching, setLiveFilterSearching] = useState(false);
  const [priorityMatchedIds, setPriorityMatchedIds] = useState<number[]>([]);
  const fetchedFilterQueriesRef = useRef<Set<string>>(new Set());
  const [visibleLimit, setVisibleLimit] = useState(100);

  // Pro table controls
  const [density, setDensity] = useState<DensityMode>('default');
  const [sortField, setSortField] = useState<SortField>('playing');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [ingestOpen, setIngestOpen] = useState(false);

  // Ingestion inputs
  const [universeInput, setUniverseInput] = useState('');
  const [placeInput, setPlaceInput] = useState('');
  const [robloxSearchInput, setRobloxSearchInput] = useState('');
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncWarnings, setSyncWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const totalSnapshots = useMemo(
    () => games.reduce((acc, g) => acc + g.metrics.snapshotCount, 0),
    [games]
  );

  const unclassifiedCount = useMemo(
    () => games.filter((g) => isUnclassifiedGenre(g.genre)).length,
    [games]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const genreScoped = databaseNeedsGenreOnly
      ? games.filter((g) => isUnclassifiedGenre(g.genre))
      : games;
    const base = !q
      ? genreScoped
      : genreScoped.filter((g) => {
          const prioritySet = new Set(priorityMatchedIds);
          return (
            prioritySet.has(g.universeId) ||
            g.name.toLowerCase().includes(q) ||
            g.creatorName.toLowerCase().includes(q) ||
            String(g.universeId).includes(q) ||
            String(g.rootPlaceId ?? '').includes(q) ||
            g.genre.toLowerCase().includes(q)
          );
        });

    const getSortVal = (g: (typeof games)[number]): string | number | null => {
      switch (sortField) {
        case 'name':
          return g.name.toLowerCase();
        case 'playing':
          return g.playing;
        case 'ccuGrowthPct24h':
          return g.metrics.ccuGrowthPct24h;
        case 'visits':
          return g.visits;
        case 'visitToCcuRatio':
          return g.metrics.visitToCcuRatio;
        case 'likeRatio':
          return g.metrics.likeRatio;
        case 'snapshotCount':
          return g.metrics.snapshotCount;
      }
    };

    return [...base].sort((a, b) => {
      const av = getSortVal(a);
      const bv = getSortVal(b);
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      if (typeof av === 'number' && typeof bv === 'number') {
        return sortDir === 'asc' ? av - bv : bv - av;
      }
      const cmp = String(av).localeCompare(String(bv));
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [games, databaseNeedsGenreOnly, query, priorityMatchedIds, sortField, sortDir]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(field);
      setSortDir(field === 'name' ? 'asc' : 'desc');
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="w-3 h-3 opacity-35 inline ml-1" strokeWidth={1.75} />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-[var(--mt-accent-ink)] inline ml-1" strokeWidth={1.75} />
    ) : (
      <ArrowDown className="w-3 h-3 text-[var(--mt-accent-ink)] inline ml-1" strokeWidth={1.75} />
    );
  };

  const runPriorityFilterLookup = useCallback(
    async (raw: string, force = false) => {
      const trimmed = raw.trim();
      if (trimmed.length < 2 && !/^\d+$/.test(trimmed)) return;
      const key = trimmed.toLowerCase();
      if (!force && fetchedFilterQueriesRef.current.has(key)) return;
      fetchedFilterQueriesRef.current.add(key);
      setLiveFilterSearching(true);
      try {
        const res = await prioritySearchRoblox(trimmed);
        if (res.games.length > 0) {
          setPriorityMatchedIds(res.games.map((g) => g.universeId));
        }
      } catch {
        // Keep local catalog filter active if live lookup fails
      } finally {
        setLiveFilterSearching(false);
      }
    },
    [prioritySearchRoblox]
  );

  useEffect(() => {
    const trimmed = query.trim();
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
    if (hasStrongMatch || fetchedFilterQueriesRef.current.has(qLower)) return;

    const timer = setTimeout(() => {
      void runPriorityFilterLookup(trimmed);
    }, 300);
    return () => clearTimeout(timer);
  }, [query, games, runPriorityFilterLookup]);

  const runSync = async (payload: {
    universeIds?: number[];
    placeId?: number | string;
    searchQuery?: string;
    discoverExplore?: boolean;
  }) => {
    setBusy(true);
    setSyncMessage(null);
    setSyncWarnings([]);
    try {
      const res = await syncRobloxGames(payload);
      setSyncMessage(`Synced ${res.updatedCount} Roblox experience(s) and recorded new snapshots.`);
      setSyncWarnings(res.warnings);
    } catch (err) {
      setSyncWarnings([err instanceof Error ? err.message : 'Sync failed.']);
    } finally {
      setBusy(false);
    }
  };

  const handleUniverseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const ids = universeInput
      .split(/[\s,]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (ids.length > 0) runSync({ universeIds: ids });
  };

  const handlePlaceSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = placeInput.trim();
    if (trimmed) runSync({ placeId: trimmed });
  };

  const handleRobloxSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (robloxSearchInput.trim()) runSync({ searchQuery: robloxSearchInput.trim() });
  };

  const exportCsv = (onlySelected = false) => {
    const source = onlySelected
      ? filtered.filter((g) => selectedIds.includes(g.id))
      : filtered;
    const csv = buildCsv(
      [
        'Universe ID',
        'Name',
        'Creator',
        'Genre',
        'CCU',
        '24h Delta %',
        'Visits',
        'Visits:CCU',
        'Like Ratio %',
        'Snapshots',
      ],
      source.map((g) => [
        g.universeId,
        g.name,
        g.creatorName,
        g.genre,
        g.playing,
        g.metrics.ccuGrowthPct24h?.toFixed(1) ?? '',
        g.visits,
        formatVisitsPerCcu(g.visits, g.playing) ?? '',
        g.metrics.likeRatio?.toFixed(1) ?? '',
        g.metrics.snapshotCount,
      ])
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = onlySelected ? 'yuzu-selected-games.csv' : 'yuzu-game-database.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const visibleRows = filtered.slice(0, visibleLimit);
  const allVisibleSelected =
    visibleRows.length > 0 && visibleRows.every((g) => selectedIds.includes(g.id));

  const toggleRow = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const dStyle = DENSITY_CLASSES[density];

  return (
    <div className="space-y-4">
      {/* Header Tape */}
      <div className="pb-4 border-b border-[var(--mt-border)] flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-[11px] font-mono-tabular text-[var(--mt-muted)] uppercase tracking-wider">
              Game Database
            </span>
            {autoIndexStatus && autoIndexStatus.queueRemaining > 0 && (
              <>
                <span aria-hidden="true" className="text-xs text-[var(--mt-border)]">/</span>
                <span className="text-xs text-[var(--mt-accent-ink)]">
                  <span className="font-mono-tabular">+{formatExactNumber(autoIndexStatus.queueRemaining)}</span> queued
                </span>
              </>
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h1 className="font-display font-semibold text-xl text-[var(--mt-text)]">
              <span data-testid="database-index-count" className="font-mono-tabular">
                {formatExactNumber(games.length)}
              </span>{' '}
              Indexed Experiences
            </h1>
            <span className="text-xs font-mono-tabular text-[var(--mt-muted)]">
              {formatExactNumber(totalSnapshots)} total snapshots stored
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoIndexEnabled(!autoIndexEnabled)}
            className={`h-8 px-2.5 rounded-[4px] border text-xs font-mono-tabular transition-colors ${
              autoIndexEnabled
                ? 'border-[var(--mt-green)]/40 bg-[var(--mt-green)]/10 text-[var(--mt-green)]'
                : 'border-[var(--mt-border)] bg-[var(--mt-card)] text-[var(--mt-muted)]'
            }`}
          >
            Auto-Poll: {autoIndexEnabled ? 'ON' : 'PAUSED'}
          </button>

          <button
            type="button"
            onClick={() => setIngestOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[4px] border text-xs font-medium transition-colors ${
              ingestOpen
                ? 'border-[var(--mt-accent)] bg-[var(--mt-accent-soft)] text-[var(--mt-accent-ink)]'
                : 'border-[var(--mt-border)] bg-[var(--mt-card)] text-[var(--mt-text)] hover:border-[var(--mt-accent)]'
            }`}
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
            Ingest IDs
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const res = await refreshAllSnapshots();
                setSyncMessage(`Recorded ${res.updatedCount} fresh Roblox API snapshots.`);
                setSyncWarnings(res.warnings);
              } finally {
                setBusy(false);
              }
            }}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[4px] bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] text-xs font-semibold hover:opacity-90 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} strokeWidth={1.75} />
            Collect Snapshot
          </button>
        </div>
      </div>

      {/* Collapsible Ingestion Drawer */}
      {ingestOpen && (
        <section className="rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--mt-text)]">
              Ingest Experiences from Roblox Public API
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => runSync({ discoverExplore: true })}
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-bg)] text-xs text-[var(--mt-text)] hover:border-[var(--mt-accent)]"
              >
                <Compass className="w-3.5 h-3.5 text-[var(--mt-accent-ink)]" strokeWidth={1.75} />
                Discover Explore Charts
              </button>
              <button
                type="button"
                onClick={() => setIngestOpen(false)}
                aria-label="Close ingest drawer"
                className="p-1 text-[var(--mt-muted)] hover:text-[var(--mt-text)]"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <form onSubmit={handleUniverseSubmit} className="space-y-1">
              <label className="text-[11px] text-[var(--mt-muted)]">Universe ID(s)</label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={universeInput}
                  onChange={(e) => setUniverseInput(e.target.value)}
                  placeholder="994732206, 383310974"
                  className="flex-1 h-8 px-2.5 rounded-[4px] bg-[var(--mt-bg)] border border-[var(--mt-border)] text-xs font-mono-tabular text-[var(--mt-text)]"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="h-8 px-3 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-elevated)] text-xs text-[var(--mt-text)] hover:border-[var(--mt-accent)]"
                >
                  Fetch
                </button>
              </div>
            </form>

            <form onSubmit={handlePlaceSubmit} className="space-y-1">
              <label className="text-[11px] text-[var(--mt-muted)]">Place ID or URL</label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={placeInput}
                  onChange={(e) => setPlaceInput(e.target.value)}
                  placeholder="2753915549"
                  className="flex-1 h-8 px-2.5 rounded-[4px] bg-[var(--mt-bg)] border border-[var(--mt-border)] text-xs font-mono-tabular text-[var(--mt-text)]"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="h-8 px-3 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-elevated)] text-xs text-[var(--mt-text)] hover:border-[var(--mt-accent)]"
                >
                  Resolve
                </button>
              </div>
            </form>

            <form onSubmit={handleRobloxSearch} className="space-y-1">
              <label className="text-[11px] text-[var(--mt-muted)]">Roblox Keyword Sync</label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={robloxSearchInput}
                  onChange={(e) => setRobloxSearchInput(e.target.value)}
                  placeholder="e.g. fishing, tycoon"
                  className="flex-1 h-8 px-2.5 rounded-[4px] bg-[var(--mt-bg)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)]"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="h-8 px-3 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-elevated)] text-xs text-[var(--mt-text)] hover:border-[var(--mt-accent)]"
                >
                  Sync
                </button>
              </div>
            </form>
          </div>
        </section>
      )}

      {(syncMessage || syncWarnings.length > 0) && (
        <div className="px-3 py-2 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            {syncMessage && <div className="text-[var(--mt-green)]">{syncMessage}</div>}
            {syncWarnings.map((w, i) => (
              <div key={i} className="text-[var(--mt-red)]">{w}</div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              setSyncMessage(null);
              setSyncWarnings([]);
            }}
            className="text-[var(--mt-muted)] hover:text-[var(--mt-text)]"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Table Toolbar: Search + Density Switcher + Export */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md flex items-center">
          <Search
            className="w-3.5 h-3.5 text-[var(--mt-muted)] absolute left-2.5 pointer-events-none"
            strokeWidth={1.75}
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim()) {
                e.preventDefault();
                void runPriorityFilterLookup(query, true);
              }
            }}
            placeholder="Filter by title, creator, genre, or universe ID..."
            className="w-full h-8 pl-8 pr-3 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)] placeholder:text-[var(--mt-muted)]/70 focus:border-[var(--mt-accent)]"
          />
          {liveFilterSearching && (
            <span className="absolute right-2.5 text-[10px] font-mono-tabular text-[var(--mt-accent-ink)]">
              Syncing...
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="database-needs-genre-btn"
            aria-pressed={databaseNeedsGenreOnly}
            onClick={() => setDatabaseNeedsGenreOnly(!databaseNeedsGenreOnly)}
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[4px] border text-xs transition-colors ${
              databaseNeedsGenreOnly
                ? 'border-[var(--mt-accent)] bg-[var(--mt-accent-soft)] text-[var(--mt-accent-ink)] font-medium'
                : 'border-[var(--mt-border)] bg-[var(--mt-card)] text-[var(--mt-muted)] hover:text-[var(--mt-text)] hover:border-[var(--mt-accent)]'
            }`}
          >
            <span>Needs genre</span>
            <span className="font-mono-tabular text-[11px]">{unclassifiedCount}</span>
          </button>

          {/* Density Toggle */}
          <div
            role="group"
            aria-label="Table row density"
            className="inline-flex items-center rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] p-0.5"
          >
            {(['compact', 'default', 'comfortable'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                data-testid={`density-${mode}`}
                onClick={() => setDensity(mode)}
                className={`px-2 py-1 rounded-[3px] text-[11px] capitalize transition-colors ${
                  density === mode
                    ? 'bg-[var(--mt-elevated)] text-[var(--mt-text)] font-medium'
                    : 'text-[var(--mt-muted)] hover:text-[var(--mt-text)]'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => exportCsv(false)}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] text-xs text-[var(--mt-text)] hover:border-[var(--mt-accent)]"
          >
            <Download className="w-3.5 h-3.5 text-[var(--mt-muted)]" strokeWidth={1.75} />
            Export CSV
          </button>
        </div>
      </div>

      {/* Contextual Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div
          data-testid="database-bulk-bar"
          className="px-3 py-2 rounded-[4px] border border-[var(--mt-accent)]/50 bg-[var(--mt-accent-soft)] flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <span className="font-mono-tabular font-semibold text-[var(--mt-accent-ink)]">
            {selectedIds.length} experience{selectedIds.length === 1 ? '' : 's'} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setCompareGameIds(selectedIds.slice(0, 5));
                navigateTo('compare');
              }}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] text-[var(--mt-text)] hover:border-[var(--mt-accent)]"
            >
              <GitCompare className="w-3.5 h-3.5" strokeWidth={1.75} />
              Compare ({Math.min(5, selectedIds.length)})
            </button>
            <button
              type="button"
              onClick={() => {
                selectedIds.forEach((id) => void toggleWatchlist(id));
              }}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] text-[var(--mt-text)] hover:border-[var(--mt-accent)]"
            >
              <Bookmark className="w-3.5 h-3.5" strokeWidth={1.75} />
              Watchlist
            </button>
            <button
              type="button"
              onClick={() => exportCsv(true)}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] text-[var(--mt-text)] hover:border-[var(--mt-accent)]"
            >
              <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
              Export Selected
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-[11px] text-[var(--mt-muted)] hover:text-[var(--mt-text)] px-1"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Pro Scouting Table with Sticky Game Column, Sparklines, Sortable Headers */}
      <div className="rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] overflow-hidden">
        <div className="overflow-x-auto max-h-[620px]">
          <table className="w-full text-left border-collapse" data-density={density}>
            <thead className="sticky top-0 z-20 bg-[var(--mt-sidebar)] border-b border-[var(--mt-border)] text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--mt-muted)]">
              <tr>
                <th className="py-2 pl-3 pr-2 w-8 sticky left-0 z-30 bg-[var(--mt-sidebar)]">
                  <input
                    type="checkbox"
                    aria-label="Select all visible games"
                    checked={allVisibleSelected}
                    onChange={(e) =>
                      setSelectedIds(e.target.checked ? visibleRows.map((g) => g.id) : [])
                    }
                    className="accent-[var(--mt-accent)]"
                  />
                </th>
                <th className="py-2 px-2.5 sticky left-8 z-30 bg-[var(--mt-sidebar)] border-r border-[var(--mt-border-subtle)] min-w-[220px]">
                  <button
                    type="button"
                    onClick={() => handleSort('name')}
                    className="font-medium uppercase hover:text-[var(--mt-text)]"
                  >
                    Experience{renderSortIcon('name')}
                  </button>
                </th>
                <th className="py-2 px-2.5 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('playing')}
                    className="font-medium uppercase hover:text-[var(--mt-text)]"
                  >
                    CCU{renderSortIcon('playing')}
                  </button>
                </th>
                <th className="py-2 px-2.5 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('ccuGrowthPct24h')}
                    className="font-medium uppercase hover:text-[var(--mt-text)]"
                  >
                    24h{renderSortIcon('ccuGrowthPct24h')}
                  </button>
                </th>
                <th className="py-2 px-2.5 whitespace-nowrap font-medium">7d Trend</th>
                <th className="py-2 px-2.5 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('visits')}
                    className="font-medium uppercase hover:text-[var(--mt-text)]"
                  >
                    Visits{renderSortIcon('visits')}
                  </button>
                </th>
                <th className="py-2 px-2.5 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('visitToCcuRatio')}
                    className="font-medium uppercase hover:text-[var(--mt-text)]"
                  >
                    Visits:CCU{renderSortIcon('visitToCcuRatio')}
                  </button>
                </th>
                <th className="py-2 px-2.5 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('likeRatio')}
                    className="font-medium uppercase hover:text-[var(--mt-text)]"
                  >
                    Like %{renderSortIcon('likeRatio')}
                  </button>
                </th>
                <th className="py-2 px-2.5 whitespace-nowrap font-medium">Genre</th>
                <th className="py-2 px-2.5 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('snapshotCount')}
                    className="font-medium uppercase hover:text-[var(--mt-text)]"
                  >
                    Snaps{renderSortIcon('snapshotCount')}
                  </button>
                </th>
                <th className="py-2 pl-2 pr-3 text-right w-10 font-medium" aria-label="Row actions">
                  <MoreHorizontal className="w-3.5 h-3.5 ml-auto text-[var(--mt-muted)]/70" strokeWidth={1.75} aria-hidden="true" />
                </th>
              </tr>
            </thead>
            <tbody className={`divide-y divide-[var(--mt-border-subtle)] ${dStyle.text}`}>
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-8 px-4 text-center text-xs text-[var(--mt-muted)]">
                    {databaseNeedsGenreOnly ? (
                      <div className="flex flex-col items-center gap-2">
                        <span>All indexed experiences have a genre assigned.</span>
                        <button
                          type="button"
                          onClick={() => setDatabaseNeedsGenreOnly(false)}
                          className="text-[var(--mt-accent-ink)] hover:underline font-medium"
                        >
                          Show all {formatExactNumber(games.length)} experiences
                        </button>
                      </div>
                    ) : (
                      'No experiences match the current filter.'
                    )}
                  </td>
                </tr>
              ) : (
                visibleRows.map((g) => {
                const isSelected = selectedIds.includes(g.id);
                const ratioText = formatVisitsPerCcu(g.visits, g.playing);
                return (
                  <tr
                    key={g.id}
                    className={`mt-table-row ${isSelected ? 'bg-[var(--mt-accent-soft)]' : ''}`}
                  >
                    <td
                      className={`${dStyle.cell} pl-3 pr-2 sticky left-0 z-10 ${
                        isSelected ? 'bg-[var(--mt-elevated)]' : 'bg-[var(--mt-card)]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        aria-label={`Select ${g.name}`}
                        checked={isSelected}
                        onChange={() => toggleRow(g.id)}
                        className="accent-[var(--mt-accent)]"
                      />
                    </td>
                    <td
                      className={`${dStyle.cell} px-2.5 sticky left-8 z-10 border-r border-[var(--mt-border-subtle)] max-w-[240px] ${
                        isSelected ? 'bg-[var(--mt-elevated)]' : 'bg-[var(--mt-card)]'
                      }`}
                    >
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
                          className={`${dStyle.art} rounded-[3px] shrink-0`}
                        />
                        <div className="min-w-0">
                          <div className="font-medium text-[var(--mt-text)] group-hover:text-[var(--mt-accent-ink)] truncate">
                            {g.name}
                          </div>
                          {density !== 'compact' && (
                            <div className="text-[11px] text-[var(--mt-muted)] truncate">
                              {g.creatorName} · {g.universeId}
                            </div>
                          )}
                        </div>
                      </button>
                    </td>
                    <td className={`${dStyle.cell} px-2.5 text-right whitespace-nowrap`}>
                      <MetricNumber value={g.playing} className="font-semibold text-[var(--mt-text)]" />
                    </td>
                    <td className={`${dStyle.cell} px-2.5 text-right whitespace-nowrap`}>
                      <DeltaCell
                        pct={g.metrics.ccuGrowthPct24h}
                        abs={g.metrics.ccuChange24h}
                        windowLabel="24h"
                      />
                    </td>
                    <td className={`${dStyle.cell} px-2.5 whitespace-nowrap`}>
                      <CcuSparkline snapshots={g.snapshots} width={68} height={18} />
                    </td>
                    <td className={`${dStyle.cell} px-2.5 text-right whitespace-nowrap`}>
                      <MetricNumber value={g.visits} className="text-[var(--mt-text)]" />
                    </td>
                    <td
                      title={
                        g.visits !== null && g.playing !== null
                          ? `${formatExactNumber(g.visits)} visits / ${formatExactNumber(g.playing)} CCU`
                          : undefined
                      }
                      className={`${dStyle.cell} px-2.5 text-right font-mono-tabular whitespace-nowrap text-[var(--mt-text)]`}
                    >
                      {ratioText ?? (
                        <span
                          title="Requires non-zero CCU and lifetime visits"
                          className="text-[var(--mt-muted)]"
                        >
                          —
                        </span>
                      )}
                    </td>
                    <td className={`${dStyle.cell} px-2.5 text-right font-mono-tabular whitespace-nowrap text-[var(--mt-text)]`}>
                      {g.metrics.likeRatio !== null ? (
                        `${g.metrics.likeRatio.toFixed(1)}%`
                      ) : (
                        <span
                          title="No Roblox vote totals returned yet"
                          className="text-[var(--mt-muted)]"
                        >
                          —
                        </span>
                      )}
                    </td>
                    <td className={`${dStyle.cell} px-2.5 whitespace-nowrap text-[var(--mt-muted)]`}>
                      {isUnclassifiedGenre(g.genre) || databaseNeedsGenreOnly ? (
                        <select
                          aria-label={`Assign genre for ${g.name}`}
                          data-testid={`assign-genre-${g.universeId}`}
                          value={isUnclassifiedGenre(g.genre) ? '' : g.genre}
                          onChange={(e) => {
                            if (e.target.value) {
                              updateGameGenre(g.universeId, e.target.value);
                            }
                          }}
                          className="h-6 px-1.5 rounded-[3px] bg-[var(--mt-bg)] border border-[var(--mt-border)] text-[11px] text-[var(--mt-text)] hover:border-[var(--mt-accent)]"
                        >
                          <option value="">Needs genre…</option>
                          {CANONICAL_GENRES.map((genreOption) => (
                            <option key={genreOption} value={genreOption}>
                              {genreOption}
                            </option>
                          ))}
                        </select>
                      ) : (
                        g.genre
                      )}
                    </td>
                    <td className={`${dStyle.cell} px-2.5 text-right font-mono-tabular whitespace-nowrap text-[var(--mt-muted)]`}>
                      {g.metrics.snapshotCount}
                    </td>
                    <td className={`${dStyle.cell} pl-2 pr-3 text-right whitespace-nowrap`}>
                      <QuickActionsMenu game={g} compact />
                    </td>
                  </tr>
                );
              }))}
            </tbody>
          </table>
        </div>

        {/* Footer Pagination / Count */}
        <div className="px-3 py-2 border-t border-[var(--mt-border)] bg-[var(--mt-sidebar)] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-tabular text-[var(--mt-muted)]">
          <span>
            Showing {formatExactNumber(Math.min(visibleLimit, filtered.length))} of{' '}
            {formatExactNumber(filtered.length)} matching ({formatExactNumber(games.length)} indexed)
          </span>
          {filtered.length > visibleLimit && (
            <button
              type="button"
              onClick={() => setVisibleLimit((n) => n + 100)}
              className="text-[var(--mt-accent-ink)] hover:underline"
            >
              Load next 100 rows
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
