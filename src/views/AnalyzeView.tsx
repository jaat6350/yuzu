import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  Columns3,
  Copy,
  Download,
  GitCompare,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  buildCsv,
  evaluateFilterGroup,
  formatExactNumber,
  formatVisitsPerCcu,
  normalizeSavedFilters,
  sortEnrichedGames,
} from '../lib/analytics';
import {
  CcuSparkline,
  DeltaCell,
  MetricNumber,
} from '../components/AnalyticsPrimitives';
import { GameArtwork } from '../components/GameArtwork';
import { QuickActionsMenu } from '../components/QuickActionsMenu';
import type {
  FilterCondition,
  FilterGroup,
  FilterOperator,
  MetricFieldKey,
  SavedFilterConfig,
  SortRule,
} from '../types/mt';

const METRIC_CATEGORIES: Array<{
  category: string;
  fields: Array<{ key: MetricFieldKey; label: string; kind: 'number' | 'text' | 'date' }>;
}> = [
  {
    category: 'Concurrent Players (CCU)',
    fields: [
      { key: 'playing', label: 'Current CCU', kind: 'number' },
      { key: 'peakCcu', label: 'Peak Recorded CCU', kind: 'number' },
      { key: 'avgCcu', label: 'Average Recorded CCU', kind: 'number' },
      { key: 'minCcu', label: 'Minimum Recorded CCU', kind: 'number' },
      { key: 'ccuChange24h', label: '24h CCU Change (Abs)', kind: 'number' },
      { key: 'ccuGrowthPct24h', label: '24h CCU Growth (%)', kind: 'number' },
      { key: 'ccuGrowthPct7d', label: '7d CCU Growth (%)', kind: 'number' },
      { key: 'ccuGrowthPct30d', label: '30d CCU Growth (%)', kind: 'number' },
    ],
  },
  {
    category: 'Visits',
    fields: [
      { key: 'visits', label: 'Total Visits', kind: 'number' },
      { key: 'visitToCcuRatio', label: 'Visits-to-CCU Ratio', kind: 'number' },
      { key: 'estimatedDailyVisitGrowth', label: 'Est. Daily Visit Growth', kind: 'number' },
      { key: 'estimatedWeeklyVisitGrowth', label: 'Est. Weekly Visit Growth', kind: 'number' },
    ],
  },
  {
    category: 'Engagement',
    fields: [
      { key: 'favorites', label: 'Favorites', kind: 'number' },
      { key: 'likes', label: 'Likes', kind: 'number' },
      { key: 'likeRatio', label: 'Like Ratio (%)', kind: 'number' },
      { key: 'favoritesToVisitsRatio', label: 'Favorites-to-Visits (%)', kind: 'number' },
    ],
  },
  {
    category: 'Historical & Growth',
    fields: [
      { key: 'growthConsistency', label: 'Growth Consistency (%)', kind: 'number' },
      { key: 'ccuVolatility', label: 'CCU Volatility (%)', kind: 'number' },
      { key: 'daysTracked', label: 'Days Tracked', kind: 'number' },
      { key: 'positiveGrowthPeriods', label: 'Positive Growth Periods', kind: 'number' },
      { key: 'negativeGrowthPeriods', label: 'Negative Growth Periods', kind: 'number' },
    ],
  },
  {
    category: 'Game Metadata',
    fields: [
      { key: 'genre', label: 'Genre', kind: 'text' },
      { key: 'creatorName', label: 'Creator Name', kind: 'text' },
      { key: 'creatorType', label: 'Creator Type (User/Group)', kind: 'text' },
      { key: 'name', label: 'Game Name Keywords', kind: 'text' },
      { key: 'description', label: 'Description Keywords', kind: 'text' },
      { key: 'maxPlayers', label: 'Max Players / Server', kind: 'number' },
    ],
  },
];

const OPERATORS: Array<{ value: FilterOperator; label: string }> = [
  { value: 'gt', label: '>' },
  { value: 'gte', label: '>=' },
  { value: 'lt', label: '<' },
  { value: 'lte', label: '<=' },
  { value: 'eq', label: '=' },
  { value: 'neq', label: '!=' },
  { value: 'between', label: 'between' },
  { value: 'not_between', label: 'not between' },
  { value: 'contains', label: 'contains' },
  { value: 'not_contains', label: 'not contains' },
  { value: 'is_available', label: 'is available' },
  { value: 'is_unavailable', label: 'is missing' },
];

interface TableColumnDef {
  key: string;
  label: string;
  align?: 'left' | 'right';
  requiresHistory?: boolean;
}

const ALL_COLUMNS: TableColumnDef[] = [
  { key: 'name', label: 'Experience', align: 'left' },
  { key: 'playing', label: 'CCU', align: 'right' },
  { key: 'ccuGrowthPct24h', label: '24h', align: 'right', requiresHistory: true },
  { key: 'ccuGrowthPct7d', label: '7d', align: 'right', requiresHistory: true },
  { key: 'trend', label: 'Trend', align: 'left', requiresHistory: true },
  { key: 'visits', label: 'Visits', align: 'right' },
  { key: 'visitToCcuRatio', label: 'Visits:CCU', align: 'right' },
  { key: 'favorites', label: 'Favorites', align: 'right' },
  { key: 'likeRatio', label: 'Like %', align: 'right' },
  { key: 'genre', label: 'Genre', align: 'left' },
  { key: 'peakCcu', label: 'Peak CCU', align: 'right' },
  { key: 'creatorName', label: 'Creator', align: 'left' },
  { key: 'daysTracked', label: 'Tracked', align: 'right' },
];

const DEFAULT_FILTER: FilterGroup = {
  id: 'root',
  type: 'group',
  logic: 'AND',
  children: [
    { id: 'c-init-1', type: 'condition', field: 'playing', operator: 'gte', value: '500' },
  ],
};

function countActiveConditions(group: FilterGroup): number {
  return group.children.reduce(
    (acc, child) => acc + (child.type === 'group' ? countActiveConditions(child) : 1),
    0
  );
}

let nextNodeSeq = 1;

function makeCondition(): FilterCondition {
  return {
    id: `c-${Date.now()}-${nextNodeSeq++}`,
    type: 'condition',
    field: 'playing',
    operator: 'gt',
    value: '1000',
  };
}

function makeSubGroup(): FilterGroup {
  return {
    id: `g-${Date.now()}-${nextNodeSeq++}`,
    type: 'group',
    logic: 'OR',
    children: [makeCondition()],
  };
}

export const AnalyzeView: React.FC = () => {
  const {
    games,
    preferences,
    savedFilters,
    saveFilter,
    deleteFilter,
    navigateTo,
    toggleWatchlist,
    setCompareGameIds,
  } = useWorkspace();

  const [filterTree, setFilterTree] = useState<FilterGroup>(DEFAULT_FILTER);
  const [sortRules, setSortRules] = useState<SortRule[]>([
    { field: 'playing', direction: 'desc' },
  ]);
  const [visibleColKeys, setVisibleColKeys] = useState<string[]>([
    'name',
    'playing',
    'ccuGrowthPct24h',
    'trend',
    'visits',
    'visitToCcuRatio',
    'likeRatio',
    'genre',
  ]);
  const [colMenuOpen, setColMenuOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [saveName, setSaveName] = useState('');
  const [saveDesc, setSaveDesc] = useState('');
  const [editingId, setEditingId] = useState<number | undefined>(undefined);
  const [activePresetId, setActivePresetId] = useState<number | null>(null);
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [trendNoticeDismissed, setTrendNoticeDismissed] = useState(false);

  const hasMultiPointHistory = useMemo(
    () => games.some((g) => g.metrics.snapshotCount >= 2),
    [games]
  );

  const nextCollectionLabel = useMemo(() => {
    const mins = preferences?.ccuIntervalMinutes ?? 60;
    if (mins >= 60) {
      const hrs = Math.max(1, Math.round(mins / 60));
      return `~${hrs}h`;
    }
    return `~${Math.max(1, mins)}m`;
  }, [preferences?.ccuIntervalMinutes]);

  // Single source of truth: query directly against unified WorkspaceContext games array
  const results = useMemo(() => {
    const filtered = games.filter((g) => evaluateFilterGroup(g, filterTree));
    return sortEnrichedGames(filtered, sortRules);
  }, [games, filterTree, sortRules]);

  const normalizedSavedFilters = useMemo(
    () => normalizeSavedFilters(savedFilters),
    [savedFilters]
  );

  const userSavedQueries = useMemo(
    () => normalizedSavedFilters.filter((sf) => !sf.isTemplate),
    [normalizedSavedFilters]
  );

  const templateQueries = useMemo(
    () => normalizedSavedFilters.filter((sf) => sf.isTemplate),
    [normalizedSavedFilters]
  );

  const activeConditionCount = countActiveConditions(filterTree);

  const updateGroupById = (
    node: FilterGroup,
    targetId: string,
    updater: (g: FilterGroup) => FilterGroup
  ): FilterGroup => {
    if (node.id === targetId) return updater(node);
    return {
      ...node,
      children: node.children.map((ch) =>
        ch.type === 'group' ? updateGroupById(ch, targetId, updater) : ch
      ),
    };
  };

  const updateConditionById = (
    node: FilterGroup,
    targetId: string,
    updater: (c: FilterCondition) => FilterCondition
  ): FilterGroup => ({
    ...node,
    children: node.children.map((ch) => {
      if (ch.type === 'group') return updateConditionById(ch, targetId, updater);
      return ch.id === targetId ? updater(ch) : ch;
    }),
  });

  const removeNodeById = (node: FilterGroup, targetId: string): FilterGroup => ({
    ...node,
    children: node.children
      .filter((ch) => ch.id !== targetId)
      .map((ch) => (ch.type === 'group' ? removeNodeById(ch, targetId) : ch)),
  });

  const applySavedPreset = (sf: SavedFilterConfig) => {
    setFilterTree(sf.filterConfiguration);
    setSortRules(sf.sortConfiguration);
    if (sf.visibleColumns?.length) {
      const validCols = sf.visibleColumns.filter((k) => ALL_COLUMNS.some((c) => c.key === k));
      if (validCols.length > 0) setVisibleColKeys(validCols);
    }
    setActivePresetId(sf.id);
    if (sf.isTemplate) {
      // Editing a template creates a new user-saved query instead of mutating template silently
      setSaveName(`${sf.name} (Custom)`);
      setSaveDesc(sf.description ?? '');
      setEditingId(undefined);
    } else {
      setSaveName(sf.name);
      setSaveDesc(sf.description ?? '');
      setEditingId(sf.id);
    }
  };

  const handleSaveAnalysis = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!saveName.trim()) return;
    await saveFilter({
      id: editingId,
      name: saveName.trim(),
      description: saveDesc.trim() || undefined,
      filterConfiguration: filterTree,
      sortConfiguration: sortRules,
      visibleColumns: visibleColKeys,
    });
    setShowSaveForm(false);
    setEditingId(undefined);
  };

  const toggleColumn = (key: string) => {
    setVisibleColKeys((prev) =>
      prev.includes(key)
        ? prev.length > 1
          ? prev.filter((k) => k !== key)
          : prev
        : [...prev, key]
    );
  };

  const moveColumn = (key: string, dir: -1 | 1) => {
    setVisibleColKeys((prev) => {
      const idx = prev.indexOf(key);
      if (idx < 0) return prev;
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      [copy[idx], copy[target]] = [copy[target], copy[idx]];
      return copy;
    });
  };

  const exportCsv = () => {
    const cols = visibleColKeys.map((k) => ALL_COLUMNS.find((c) => c.key === k)?.label ?? k);
    const sourceRows =
      selectedIds.length > 0 ? results.filter((g) => selectedIds.includes(g.id)) : results;
    const rows = sourceRows.map((g) =>
      visibleColKeys.map((k) => {
        switch (k) {
          case 'name':
            return g.name;
          case 'creatorName':
            return g.creatorName;
          case 'playing':
            return g.playing;
          case 'ccuGrowthPct24h':
            return g.metrics.ccuGrowthPct24h?.toFixed(1) ?? '';
          case 'ccuGrowthPct7d':
            return g.metrics.ccuGrowthPct7d?.toFixed(1) ?? '';
          case 'trend':
            return `${g.metrics.snapshotCount} snaps`;
          case 'visits':
            return g.visits;
          case 'visitToCcuRatio':
            return formatVisitsPerCcu(g.visits, g.playing) ?? '';
          case 'favorites':
            return g.favorites;
          case 'likeRatio':
            return g.metrics.likeRatio?.toFixed(1) ?? '';
          case 'genre':
            return g.genre;
          case 'peakCcu':
            return g.metrics.peakCcu;
          case 'daysTracked':
            return g.metrics.daysTracked;
          default:
            return '';
        }
      })
    );
    const csv = buildCsv(cols, rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'yuzu-analyze-results.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderGroup = (group: FilterGroup, depth = 0) => {
    const isRoot = depth === 0;
    return (
      <div
        key={group.id}
        className={`${
          isRoot
            ? ''
            : 'relative pl-4 ml-3 border-l border-[var(--mt-border)] mt-2 pt-2'
        }`}
      >
        {!isRoot && (
          <span
            aria-hidden="true"
            className="absolute left-0 top-5 w-3 border-t border-[var(--mt-border)]"
          />
        )}

        {/* Group operator header */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-medium text-[var(--mt-muted)] mr-1">
              {isRoot ? 'Match' : 'Nested group'}
            </span>
            <div className="inline-flex rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-bg)] p-0.5">
              {(['AND', 'OR'] as const).map((logic) => (
                <button
                  key={logic}
                  type="button"
                  onClick={() =>
                    setFilterTree((prev) =>
                      updateGroupById(prev, group.id, (g) => ({ ...g, logic }))
                    )
                  }
                  className={`px-2 py-0.5 rounded-[3px] text-xs font-medium transition-colors ${
                    group.logic === logic
                      ? 'bg-[var(--mt-accent)] text-[var(--mt-accent-fg)]'
                      : 'text-[var(--mt-muted)] hover:text-[var(--mt-text)]'
                  }`}
                >
                  {logic === 'AND' ? 'All' : 'Any'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() =>
                setFilterTree((prev) =>
                  updateGroupById(prev, group.id, (g) => ({ ...g, negate: !g.negate }))
                )
              }
              className={`h-6 px-2 rounded-[4px] border text-xs font-medium transition-colors ${
                group.negate
                  ? 'border-[var(--mt-red)] bg-[var(--mt-red)]/15 text-[var(--mt-red)]'
                  : 'border-[var(--mt-border)] text-[var(--mt-muted)] hover:text-[var(--mt-text)]'
              }`}
            >
              {group.negate ? 'Not (active)' : 'Not'}
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                setFilterTree((prev) =>
                  updateGroupById(prev, group.id, (g) => ({
                    ...g,
                    children: [...g.children, makeCondition()],
                  }))
                )
              }
              className="inline-flex items-center gap-1 h-6 px-2 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-bg)] text-[11px] text-[var(--mt-text)] hover:border-[var(--mt-accent)] transition-colors"
            >
              <Plus className="w-3 h-3" strokeWidth={1.75} />
              Condition
            </button>
            {depth < 2 && (
              <button
                type="button"
                onClick={() =>
                  setFilterTree((prev) =>
                    updateGroupById(prev, group.id, (g) => ({
                      ...g,
                      children: [...g.children, makeSubGroup()],
                    }))
                  )
                }
                className="inline-flex items-center gap-1 h-6 px-2 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-bg)] text-[11px] text-[var(--mt-muted)] hover:text-[var(--mt-text)] hover:border-[var(--mt-accent)] transition-colors"
              >
                <Plus className="w-3 h-3" strokeWidth={1.75} />
                Nested Group
              </button>
            )}
            {!isRoot && (
              <button
                type="button"
                onClick={() => setFilterTree((prev) => removeNodeById(prev, group.id))}
                aria-label="Remove nested group"
                className="h-6 w-6 rounded-[4px] border border-[var(--mt-border)] flex items-center justify-center text-[var(--mt-muted)] hover:text-[var(--mt-red)] hover:border-[var(--mt-red)]/50"
              >
                <Trash2 className="w-3 h-3" strokeWidth={1.75} />
              </button>
            )}
          </div>
        </div>

        {/* Children with subtle 1px vertical connector rail */}
        <div className="relative pl-4 ml-1.5 border-l border-[var(--mt-border)] space-y-1.5">
          {group.children.length === 0 ? (
            <div className="text-xs text-[var(--mt-muted)] py-1.5">
              Empty group matches all indexed games. Add a condition above.
            </div>
          ) : (
            group.children.map((child, idx) =>
              child.type === 'group' ? (
                renderGroup(child, depth + 1)
              ) : (
                <div
                  key={child.id}
                  className="relative flex flex-wrap items-center gap-1.5 py-1.5 px-2 rounded-[4px] bg-[var(--mt-bg)] border border-[var(--mt-border-subtle)]"
                >
                  {/* Connector tick */}
                  <span
                    aria-hidden="true"
                    className="absolute -left-4 top-1/2 w-4 border-t border-[var(--mt-border)]"
                  />

                  <span className="w-11 text-[11px] font-medium text-[var(--mt-muted)] shrink-0">
                    {idx === 0 ? 'Where' : group.logic === 'AND' ? 'And' : 'Or'}
                  </span>

                  <button
                    type="button"
                    onClick={() =>
                      setFilterTree((prev) =>
                        updateConditionById(prev, child.id, (c) => ({ ...c, negate: !c.negate }))
                      )
                    }
                    className={`h-7 px-2 rounded-[3px] border text-[11px] font-medium ${
                      child.negate
                        ? 'border-[var(--mt-red)] bg-[var(--mt-red)]/15 text-[var(--mt-red)]'
                        : 'border-[var(--mt-border)] text-[var(--mt-muted)] hover:text-[var(--mt-text)]'
                    }`}
                  >
                    Not
                  </button>

                  <select
                    aria-label="Metric field"
                    value={child.field}
                    onChange={(e) =>
                      setFilterTree((prev) =>
                        updateConditionById(prev, child.id, (c) => ({
                          ...c,
                          field: e.target.value as MetricFieldKey,
                        }))
                      )
                    }
                    className="h-7 px-2 rounded-[3px] bg-[var(--mt-card)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)]"
                  >
                    {METRIC_CATEGORIES.map((cat) => (
                      <optgroup key={cat.category} label={cat.category}>
                        {cat.fields.map((f) => (
                          <option key={f.key} value={f.key}>
                            {f.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>

                  <select
                    aria-label="Filter operator"
                    value={child.operator}
                    onChange={(e) =>
                      setFilterTree((prev) =>
                        updateConditionById(prev, child.id, (c) => ({
                          ...c,
                          operator: e.target.value as FilterOperator,
                        }))
                      )
                    }
                    className="h-7 px-2 rounded-[3px] bg-[var(--mt-card)] border border-[var(--mt-border)] text-xs font-mono-tabular text-[var(--mt-text)]"
                  >
                    {OPERATORS.map((op) => (
                      <option key={op.value} value={op.value}>
                        {op.label}
                      </option>
                    ))}
                  </select>

                  {child.operator !== 'is_available' && child.operator !== 'is_unavailable' && (
                    <input
                      type="text"
                      aria-label="Filter value"
                      value={child.value}
                      onChange={(e) =>
                        setFilterTree((prev) =>
                          updateConditionById(prev, child.id, (c) => ({
                            ...c,
                            value: e.target.value,
                          }))
                        )
                      }
                      placeholder="Value"
                      className="h-7 w-28 px-2 rounded-[3px] bg-[var(--mt-card)] border border-[var(--mt-border)] text-xs font-mono-tabular text-[var(--mt-text)]"
                    />
                  )}

                  {(child.operator === 'between' || child.operator === 'not_between') && (
                    <>
                      <span className="text-xs text-[var(--mt-muted)]">to</span>
                      <input
                        type="text"
                        aria-label="Upper range value"
                        value={child.valueTo ?? ''}
                        onChange={(e) =>
                          setFilterTree((prev) =>
                            updateConditionById(prev, child.id, (c) => ({
                              ...c,
                              valueTo: e.target.value,
                            }))
                          )
                        }
                        placeholder="Max"
                        className="h-7 w-24 px-2 rounded-[3px] bg-[var(--mt-card)] border border-[var(--mt-border)] text-xs font-mono-tabular text-[var(--mt-text)]"
                      />
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => setFilterTree((prev) => removeNodeById(prev, child.id))}
                    aria-label="Delete condition"
                    className="ml-auto h-7 w-7 rounded-[3px] flex items-center justify-center text-[var(--mt-muted)] hover:text-[var(--mt-red)] hover:bg-[var(--mt-elevated)]"
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              )
            )
          )}
        </div>
      </div>
    );
  };

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const visibleColumns = visibleColKeys
    .map((k) => ALL_COLUMNS.find((c) => c.key === k))
    .filter((c): c is TableColumnDef => Boolean(c))
    .filter((c) => hasMultiPointHistory || !c.requiresHistory);

  const renderCell = (g: (typeof games)[number], key: string) => {
    switch (key) {
      case 'name':
        return (
          <button
            type="button"
            onClick={() => navigateTo('game-detail', g.universeId)}
            className="flex items-center gap-2 text-left min-w-0 group/link"
          >
            <GameArtwork
              name={g.name}
              genre={g.genre}
              universeId={g.universeId}
              iconUrl={g.iconUrl}
              thumbnailUrl={g.thumbnailUrl}
              className="w-6 h-6 rounded-[3px] shrink-0"
            />
            <span className="font-medium text-[var(--mt-text)] group-hover/link:text-[var(--mt-accent-ink)] truncate max-w-[200px]">
              {g.name}
            </span>
          </button>
        );
      case 'creatorName':
        return <span className="text-[var(--mt-muted)] truncate max-w-[120px] block">{g.creatorName}</span>;
      case 'playing':
        return <MetricNumber value={g.playing} className="font-semibold text-[var(--mt-text)]" />;
      case 'ccuGrowthPct24h':
        return (
          <DeltaCell
            pct={g.metrics.ccuGrowthPct24h}
            abs={g.metrics.ccuChange24h}
            windowLabel="24h"
            compactEmpty
          />
        );
      case 'ccuGrowthPct7d':
        return (
          <DeltaCell
            pct={g.metrics.ccuGrowthPct7d}
            abs={g.metrics.ccuChange7d}
            windowLabel="7d"
            compactEmpty
          />
        );
      case 'trend':
        return <CcuSparkline snapshots={g.snapshots} width={60} height={16} compactEmpty />;
      case 'visits':
        return <MetricNumber value={g.visits} className="text-[var(--mt-text)]" />;
      case 'visitToCcuRatio': {
        const r = formatVisitsPerCcu(g.visits, g.playing);
        return r ? (
          <span
            title={
              g.visits !== null && g.playing !== null
                ? `${formatExactNumber(g.visits)} visits / ${formatExactNumber(g.playing)} CCU`
                : undefined
            }
            className="font-mono-tabular text-[var(--mt-text)]"
          >
            {r}
          </span>
        ) : (
          <span className="font-mono-tabular text-[11px] text-[var(--mt-muted)]">-</span>
        );
      }
      case 'favorites':
        return <MetricNumber value={g.favorites} className="text-[var(--mt-text)]" />;
      case 'likeRatio':
        return g.metrics.likeRatio !== null ? (
          <span className="font-mono-tabular text-[var(--mt-text)]">
            {g.metrics.likeRatio.toFixed(1)}%
          </span>
        ) : (
          <span className="font-mono-tabular text-[11px] text-[var(--mt-muted)]">-</span>
        );
      case 'genre':
        return <span className="text-[var(--mt-muted)]">{g.genre}</span>;
      case 'peakCcu':
        return <MetricNumber value={g.metrics.peakCcu} className="text-[var(--mt-text)]" />;
      case 'daysTracked':
        return (
          <span
            title={`${g.metrics.snapshotCount} recorded snapshot${g.metrics.snapshotCount === 1 ? '' : 's'}`}
            className="font-mono-tabular text-[var(--mt-muted)]"
          >
            {g.metrics.daysTracked > 0 ? `${g.metrics.daysTracked}d` : '-'}
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      {/* LEFT RAIL (3 cols): Saved Queries & Starter Templates cleanly separated */}
      <aside className="xl:col-span-3 space-y-5 xl:pr-4 xl:border-r border-[var(--mt-border)]">
        {/* User Saved Queries */}
        <section>
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--mt-muted)]">
              Your Saved Queries
            </h2>
            <span className="text-[11px] font-mono-tabular text-[var(--mt-muted)]">
              {userSavedQueries.length}
            </span>
          </div>

          {userSavedQueries.length === 0 ? (
            <p className="rounded-[4px] border border-dashed border-[var(--mt-border)] px-3 py-2.5 text-xs text-[var(--mt-muted)]">
              Save a query to reuse your filters.
            </p>
          ) : (
            <ul className="space-y-1">
              {userSavedQueries.map((sf) => (
                <li
                  key={sf.id}
                  className={`rounded-[4px] border px-2.5 py-2 transition-colors ${
                    activePresetId === sf.id
                      ? 'border-[var(--mt-accent)] bg-[var(--mt-accent-soft)]'
                      : 'border-[var(--mt-border)] bg-[var(--mt-card)] hover:border-[var(--mt-muted)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => applySavedPreset(sf)}
                      className="text-left min-w-0 flex-1"
                    >
                      <div className="text-xs font-medium text-[var(--mt-text)] truncate">
                        {sf.name}
                      </div>
                      {sf.description && (
                        <div className="text-[11px] text-[var(--mt-muted)] line-clamp-2 mt-0.5">
                          {sf.description}
                        </div>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteFilter(sf.id)}
                      aria-label={`Delete ${sf.name}`}
                      className="p-1 rounded-[3px] text-[var(--mt-muted)] hover:text-[var(--mt-red)]"
                    >
                      <Trash2 className="w-3 h-3" strokeWidth={1.75} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Starter Templates (explicitly labeled as Templates) */}
        <section className="pt-4 border-t border-[var(--mt-border)]">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--mt-muted)]">
              Starter Templates
            </h2>
            <span className="text-[11px] text-[var(--mt-muted)]">
              {templateQueries.length} presets
            </span>
          </div>

          <ul className="space-y-1.5">
            {templateQueries.map((sf) => (
              <li
                key={sf.id}
                className={`rounded-[4px] border px-2.5 py-2 transition-colors ${
                  activePresetId === sf.id
                    ? 'border-[var(--mt-accent)] bg-[var(--mt-accent-soft)]'
                    : 'border-[var(--mt-border)] bg-[var(--mt-card)] hover:border-[var(--mt-muted)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => applySavedPreset(sf)}
                  className="w-full text-left"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--mt-text)] truncate">
                      {sf.name}
                    </span>
                    <span className="text-[11px] font-medium px-1.5 py-0.5 rounded-[3px] bg-[var(--mt-elevated)] text-[var(--mt-muted)] shrink-0">
                      Template
                    </span>
                  </div>
                  {sf.description && (
                    <div className="text-[11px] text-[var(--mt-muted)] line-clamp-2 mt-1">
                      {sf.description}
                    </div>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </section>
      </aside>

      {/* MAIN 9 COLS: Compound Query Builder + Dense Results Table */}
      <div className="xl:col-span-9 space-y-4 min-w-0">
        {/* Builder Header + Live Inline Count */}
        <section className="rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--mt-border)]">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h1 className="font-page-title font-bold text-xl text-[var(--mt-text)]">
                Query Builder
              </h1>
              <span className="font-mono-tabular text-xs text-[var(--mt-accent-ink)] font-semibold">
                {formatExactNumber(results.length)} matches
              </span>
              <span className="text-xs text-[var(--mt-muted)]">
                of{' '}
                <span data-testid="analyze-index-count" className="font-mono-tabular text-[var(--mt-text)]">
                  {formatExactNumber(games.length)}
                </span>{' '}
                indexed ({formatExactNumber(activeConditionCount)} rule{activeConditionCount === 1 ? '' : 's'})
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setFilterTree(DEFAULT_FILTER);
                  setActivePresetId(null);
                  setEditingId(undefined);
                }}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[4px] border border-[var(--mt-border)] text-xs text-[var(--mt-muted)] hover:text-[var(--mt-text)]"
              >
                <RotateCcw className="w-3 h-3" strokeWidth={1.75} />
                Reset
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!saveName) setSaveName('Custom Screen');
                  setShowSaveForm((v) => !v);
                }}
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[4px] bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] text-xs font-semibold hover:opacity-90"
              >
                <Save className="w-3 h-3" strokeWidth={1.75} />
                Save Query
              </button>
            </div>
          </div>

          {/* Inline Save Form */}
          {showSaveForm && (
            <form
              onSubmit={handleSaveAnalysis}
              className="p-3 rounded-[4px] bg-[var(--mt-bg)] border border-[var(--mt-border)] flex flex-wrap items-end gap-2"
            >
              <div className="flex-1 min-w-[180px]">
                <label className="block text-[11px] text-[var(--mt-muted)] mb-1">Query Name</label>
                <input
                  type="text"
                  required
                  value={saveName}
                  onChange={(e) => setSaveName(e.target.value)}
                  placeholder="e.g. Sub-5M visits breakout"
                  className="w-full h-8 px-2.5 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)]"
                />
              </div>
              <div className="flex-[1.4] min-w-[200px]">
                <label className="block text-[11px] text-[var(--mt-muted)] mb-1">Note</label>
                <input
                  type="text"
                  value={saveDesc}
                  onChange={(e) => setSaveDesc(e.target.value)}
                  placeholder="Optional scouting note"
                  className="w-full h-8 px-2.5 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)]"
                />
              </div>
              <button
                type="submit"
                className="h-8 px-3 rounded-[4px] bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] text-xs font-semibold"
              >
                {editingId ? 'Update' : 'Save'}
              </button>
              <button
                type="button"
                onClick={() => setShowSaveForm(false)}
                className="h-8 px-2.5 rounded-[4px] border border-[var(--mt-border)] text-xs text-[var(--mt-muted)]"
              >
                Cancel
              </button>
            </form>
          )}

          {/* Indented Logic Tree */}
          {renderGroup(filterTree, 0)}

          {/* Sort Strip */}
          <div className="pt-3 border-t border-[var(--mt-border-subtle)] flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[var(--mt-muted)]">
                Sort by
              </span>
              {sortRules.map((rule, idx) => (
                <div
                  key={`${rule.field}-${idx}`}
                  className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-bg)] px-1.5 py-0.5"
                >
                  <select
                    aria-label="Sort field"
                    value={rule.field}
                    onChange={(e) =>
                      setSortRules((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, field: e.target.value as MetricFieldKey } : r
                        )
                      )
                    }
                    className="bg-transparent text-xs text-[var(--mt-text)] focus:outline-none"
                  >
                    {METRIC_CATEGORIES.flatMap((c) => c.fields).map((f) => (
                      <option key={f.key} value={f.key} className="bg-[var(--mt-card)]">
                        {f.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      setSortRules((prev) =>
                        prev.map((r, i) =>
                          i === idx
                            ? { ...r, direction: r.direction === 'desc' ? 'asc' : 'desc' }
                            : r
                        )
                      )
                    }
                    className="px-1 text-xs font-medium text-[var(--mt-accent-ink)]"
                  >
                    {rule.direction === 'desc' ? 'Desc' : 'Asc'}
                  </button>
                  {sortRules.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setSortRules((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-[var(--mt-muted)] hover:text-[var(--mt-red)]"
                    >
                      <Trash2 className="w-3 h-3" strokeWidth={1.75} />
                    </button>
                  )}
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  setSortRules((prev) => [...prev, { field: 'likeRatio', direction: 'desc' }])
                }
                className="text-xs text-[var(--mt-muted)] hover:text-[var(--mt-text)]"
              >
                + Secondary sort
              </button>
            </div>

            {/* Column Picker & Export */}
            <div className="flex items-center gap-2 relative">
              <button
                type="button"
                onClick={() => setColMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-bg)] text-xs text-[var(--mt-text)] hover:border-[var(--mt-accent)]"
              >
                <Columns3 className="w-3.5 h-3.5 text-[var(--mt-muted)]" strokeWidth={1.75} />
                Columns ({visibleColumns.length})
              </button>

              {colMenuOpen && (
                <div className="absolute right-0 top-8 z-40 w-64 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] shadow-xl p-2 space-y-1">
                  <div className="text-xs font-medium text-[var(--mt-muted)] px-1.5 pb-1 border-b border-[var(--mt-border)]">
                    Toggle and reorder columns
                  </div>
                  <div className="max-h-60 overflow-y-auto space-y-0.5">
                    {ALL_COLUMNS.map((col) => {
                      const active = visibleColKeys.includes(col.key);
                      const hiddenByHistory = !hasMultiPointHistory && Boolean(col.requiresHistory);
                      return (
                        <div
                          key={col.key}
                          className="flex items-center justify-between px-1.5 py-1 rounded-[3px] hover:bg-[var(--mt-elevated)] text-xs"
                        >
                          <label className="flex items-center gap-2 cursor-pointer flex-1 min-w-0">
                            <input
                              type="checkbox"
                              checked={active}
                              onChange={() => toggleColumn(col.key)}
                              className="accent-[var(--mt-accent)]"
                            />
                            <span className="text-[var(--mt-text)] truncate">{col.label}</span>
                            {hiddenByHistory && (
                              <span className="text-[10px] text-[var(--mt-muted)] shrink-0">
                                (2+ snaps)
                              </span>
                            )}
                          </label>
                          {active && (
                            <span className="flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => moveColumn(col.key, -1)}
                                className="p-0.5 text-[var(--mt-muted)] hover:text-[var(--mt-text)]"
                                aria-label={`Move ${col.label} up`}
                              >
                                <ArrowUp className="w-3 h-3" strokeWidth={1.75} />
                              </button>
                              <button
                                type="button"
                                onClick={() => moveColumn(col.key, 1)}
                                className="p-0.5 text-[var(--mt-muted)] hover:text-[var(--mt-text)]"
                                aria-label={`Move ${col.label} down`}
                              >
                                <ArrowDown className="w-3 h-3" strokeWidth={1.75} />
                              </button>
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={exportCsv}
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-bg)] text-xs text-[var(--mt-text)] hover:border-[var(--mt-accent)]"
              >
                <Download className="w-3.5 h-3.5 text-[var(--mt-muted)]" strokeWidth={1.75} />
                Export CSV
              </button>
            </div>
          </div>
        </section>

        {/* Single Dismissible Snapshot History Notice (replaces repeated Pending snap / 1 snap cells) */}
        {!hasMultiPointHistory && !trendNoticeDismissed && (
          <div
            data-testid="analyze-trend-notice"
            role="status"
            className="px-3.5 py-2 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-sidebar)] flex items-center justify-between gap-3 text-xs text-[var(--mt-muted)]"
          >
            <span>
              Trend history needs 2+ snapshots. Next collection in{' '}
              <span className="font-mono-tabular text-[var(--mt-text)]">{nextCollectionLabel}</span>.
            </span>
            <button
              type="button"
              onClick={() => setTrendNoticeDismissed(true)}
              aria-label="Dismiss snapshot notice"
              className="p-1 rounded-[3px] text-[var(--mt-muted)] hover:text-[var(--mt-text)] hover:bg-[var(--mt-elevated)] transition-colors shrink-0"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          </div>
        )}

        {/* Contextual Bulk Action Strip */}
        {selectedIds.length > 0 && (
          <div
            data-testid="analyze-bulk-bar"
            className="px-3 py-2 rounded-[4px] border border-[var(--mt-accent)]/50 bg-[var(--mt-accent-soft)] flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <span className="font-mono-tabular font-semibold text-[var(--mt-accent-ink)]">
              {selectedIds.length} selected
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
                Toggle Watchlist
              </button>
              <button
                type="button"
                onClick={() => {
                  const names = results
                    .filter((g) => selectedIds.includes(g.id))
                    .map((g) => `${g.name} (${g.universeId})`)
                    .join('\n');
                  void navigator.clipboard?.writeText(names);
                }}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] text-[var(--mt-text)] hover:border-[var(--mt-accent)]"
              >
                <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                Copy IDs
              </button>
              <button
                type="button"
                onClick={exportCsv}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] text-[var(--mt-text)] hover:border-[var(--mt-accent)]"
              >
                <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
                Export Selected
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="text-xs text-[var(--mt-muted)] hover:text-[var(--mt-text)] px-1"
              >
                Clear
              </button>
            </div>
          </div>
        )}

        {/* Sticky-Header Results Table */}
        <section className="rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] overflow-hidden">
          {results.length === 0 ? (
            <div className="px-6 py-10 text-center space-y-2">
              <div className="text-sm font-medium text-[var(--mt-text)]">
                Zero experiences satisfy every active rule
              </div>
              <p className="text-xs text-[var(--mt-muted)]">
                Loosen a threshold, switch the match rule to Any, or reset conditions to inspect all{' '}
                {formatExactNumber(games.length)} indexed games.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[560px]">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-20 bg-[var(--mt-sidebar)] border-b border-[var(--mt-border)] text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--mt-muted)]">
                  <tr>
                    <th className="py-2 pl-3 pr-2 w-8 sticky left-0 z-30 bg-[var(--mt-sidebar)]">
                      <input
                        type="checkbox"
                        aria-label="Select visible results"
                        checked={
                          results.length > 0 &&
                          results.slice(0, 100).every((g) => selectedIds.includes(g.id))
                        }
                        onChange={(e) =>
                          setSelectedIds(
                            e.target.checked ? results.slice(0, 100).map((g) => g.id) : []
                          )
                        }
                        className="accent-[var(--mt-accent)]"
                      />
                    </th>
                    {visibleColumns.map((col, idx) => (
                      <th
                        key={col.key}
                        className={`py-2 px-2.5 font-medium whitespace-nowrap ${
                          col.align === 'right' ? 'text-right' : 'text-left'
                        } ${
                          idx === 0
                            ? 'sticky left-8 z-30 bg-[var(--mt-sidebar)] border-r border-[var(--mt-border-subtle)]'
                            : ''
                        }`}
                      >
                        {col.label}
                      </th>
                    ))}
                    <th
                      className="py-2 pl-2 pr-3 text-right w-10"
                      aria-label="Row actions"
                    >
                      <MoreHorizontal
                        className="w-3.5 h-3.5 ml-auto text-[var(--mt-muted)]/70"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--mt-border-subtle)] text-xs">
                  {results.slice(0, 100).map((g) => {
                    const isSelected = selectedIds.includes(g.id);
                    return (
                      <tr
                        key={g.id}
                        className={`mt-table-row group ${
                          isSelected ? 'bg-[var(--mt-selected-row)]' : ''
                        }`}
                      >
                        <td
                          className={`py-1.5 pl-3 pr-2 sticky left-0 z-10 transition-colors ${
                            isSelected
                              ? 'bg-[var(--mt-selected-row)] group-hover:bg-[var(--mt-elevated)]'
                              : 'bg-[var(--mt-card)] group-hover:bg-[var(--mt-elevated)]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            aria-label={`Select ${g.name}`}
                            checked={isSelected}
                            onChange={() => toggleSelect(g.id)}
                            className="accent-[var(--mt-accent)]"
                          />
                        </td>
                        {visibleColumns.map((col, idx) => (
                          <td
                            key={col.key}
                            className={`py-1.5 px-2.5 whitespace-nowrap ${
                              col.align === 'right' ? 'text-right' : 'text-left'
                            } ${
                              idx === 0
                                ? `sticky left-8 z-10 border-r border-[var(--mt-border-subtle)] transition-colors ${
                                    isSelected
                                      ? 'bg-[var(--mt-selected-row)] group-hover:bg-[var(--mt-elevated)]'
                                      : 'bg-[var(--mt-card)] group-hover:bg-[var(--mt-elevated)]'
                                  }`
                                : ''
                            }`}
                          >
                            {renderCell(g, col.key)}
                          </td>
                        ))}
                        <td className="py-1.5 pl-2 pr-3 text-right">
                          <QuickActionsMenu game={g} compact />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {results.length > 100 && (
            <div className="px-3 py-2 border-t border-[var(--mt-border)] bg-[var(--mt-sidebar)] text-xs text-[var(--mt-muted)] flex items-center justify-between">
              <span>
                Showing top <span className="font-mono-tabular text-[var(--mt-text)]">100</span> of{' '}
                <span className="font-mono-tabular text-[var(--mt-text)]">
                  {formatExactNumber(results.length)}
                </span>{' '}
                matching experiences
              </span>
              <span>
                Export CSV includes all{' '}
                <span className="font-mono-tabular text-[var(--mt-text)]">
                  {formatExactNumber(results.length)}
                </span>{' '}
                matches
              </span>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
