import React, { useMemo, useState } from 'react';
import { FolderKanban, Plus, Search, Trash2 } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { formatCompactNumber, formatPercent } from '../lib/analytics';
import { GameArtwork } from '../components/GameArtwork';

export const CollectionsView: React.FC = () => {
  const {
    games,
    collections,
    createCollection,
    deleteCollection,
    addToCollection,
    removeFromCollection,
    navigateTo,
  } = useWorkspace();

  const [selectedId, setSelectedId] = useState<number>(collections[0]?.id ?? 0);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newTags, setNewTags] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'ccu' | 'growth' | 'name'>('ccu');
  const [addGameId, setAddGameId] = useState('');

  const activeCol = useMemo(
    () => collections.find((c) => c.id === selectedId) ?? collections[0] ?? null,
    [collections, selectedId]
  );

  const collectionGames = useMemo(() => {
    if (!activeCol) return [];
    const q = search.trim().toLowerCase();
    return activeCol.items
      .map((item) => ({
        item,
        game: games.find((g) => g.id === item.gameId),
      }))
      .filter(
        (x): x is { item: typeof x.item; game: NonNullable<typeof x.game> } =>
          Boolean(x.game) &&
          (!q ||
            x.game!.name.toLowerCase().includes(q) ||
            x.game!.creatorName.toLowerCase().includes(q))
      )
      .sort((a, b) => {
        if (sortBy === 'name') return a.game.name.localeCompare(b.game.name);
        if (sortBy === 'growth') {
          return (b.game.metrics.ccuGrowthPct7d ?? -999) - (a.game.metrics.ccuGrowthPct7d ?? -999);
        }
        return (b.game.playing ?? -1) - (a.game.playing ?? -1);
      });
  }, [activeCol, games, search, sortBy]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const tags = newTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    await createCollection(newName.trim(), newDesc.trim(), tags);
    setNewName('');
    setNewDesc('');
    setNewTags('');
    setShowCreate(false);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display font-semibold text-xl tracking-tight text-[var(--mt-text)]">
            Research Collections
          </h1>
          <p className="mt-1 text-sm text-[var(--mt-muted)]">
            Organize genres, competitor benchmarks, and game loop inspirations into structured workspaces.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] text-xs font-medium shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Collection</span>
        </button>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="p-4 rounded-xl bg-[var(--mt-card)] border border-[var(--mt-purple)]/60 grid grid-cols-1 md:grid-cols-4 gap-3 items-end text-xs"
        >
          <div>
            <label htmlFor="col-name" className="block text-[11px] text-[var(--mt-muted)] mb-1">
              Collection Name
            </label>
            <input
              id="col-name"
              required
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g., Tycoon Retention Study"
              className="w-full h-9 px-3 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)]"
            />
          </div>
          <div>
            <label htmlFor="col-desc" className="block text-[11px] text-[var(--mt-muted)] mb-1">
              Description
            </label>
            <input
              id="col-desc"
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Research purpose..."
              className="w-full h-9 px-3 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)]"
            />
          </div>
          <div>
            <label htmlFor="col-tags" className="block text-[11px] text-[var(--mt-muted)] mb-1">
              Tags (comma separated)
            </label>
            <input
              id="col-tags"
              type="text"
              value={newTags}
              onChange={(e) => setNewTags(e.target.value)}
              placeholder="Tycoon, Mechanics"
              className="w-full h-9 px-3 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)]"
            />
          </div>
          <button
            type="submit"
            className="h-9 px-4 rounded-lg bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] font-medium"
          >
            Create Collection
          </button>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Collections list */}
        <div className="lg:col-span-4 space-y-2.5">
          {collections.map((c) => {
            const isSelected = activeCol?.id === c.id;
            return (
              <div
                key={c.id}
                className={`p-4 rounded-xl border transition-colors ${
                  isSelected
                    ? 'bg-[var(--mt-elevated)] border-[var(--mt-purple)]'
                    : 'bg-[var(--mt-card)] border-[var(--mt-border)] hover:border-[var(--mt-muted)]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedId(c.id)}
                    className="text-left min-w-0 flex-1"
                  >
                    <div className="font-display font-semibold text-sm text-[var(--mt-text)]">
                      {c.name}
                    </div>
                    {c.description && (
                      <p className="mt-1 text-xs text-[var(--mt-muted)] line-clamp-2">
                        {c.description}
                      </p>
                    )}
                    <div className="mt-2 text-[11px] text-[var(--mt-muted)]">
                      {c.items.length} games
                      {c.tags.length > 0 ? ` · ${c.tags.join(' · ')}` : ''}
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete collection ${c.name}`}
                    onClick={() => deleteCollection(c.id)}
                    className="p-1 text-[var(--mt-muted)] hover:text-[var(--mt-red)]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Active collection detail */}
        <div className="lg:col-span-8 p-5 rounded-xl bg-[var(--mt-card)] border border-[var(--mt-border)] space-y-4">
          {!activeCol ? (
            <div className="py-12 text-center text-sm text-[var(--mt-muted)]">
              Create a collection to start organizing Roblox experiences.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--mt-border)] pb-3">
                <div>
                  <h2 className="font-display font-semibold text-lg">{activeCol.name}</h2>
                  {activeCol.description && (
                    <p className="text-xs text-[var(--mt-muted)] mt-0.5">
                      {activeCol.description}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <select
                    aria-label="Add game to collection"
                    value={addGameId}
                    onChange={async (e) => {
                      const gid = Number(e.target.value);
                      if (gid) {
                        await addToCollection(activeCol.id, gid);
                        setAddGameId('');
                      }
                    }}
                    className="h-8 px-2.5 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)]"
                  >
                    <option value="">+ Add game...</option>
                    {games
                      .filter((g) => !activeCol.items.some((i) => i.gameId === g.id))
                      .map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="relative flex-1 max-w-xs">
                  <Search className="w-3.5 h-3.5 text-[var(--mt-muted)] absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    aria-label="Search inside collection"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter collection..."
                    className="w-full h-8 pl-8 pr-3 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)]"
                  />
                </div>
                <select
                  aria-label="Sort collection games"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'ccu' | 'growth' | 'name')}
                  className="h-8 px-2.5 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)]"
                >
                  <option value="ccu">Sort: Highest CCU</option>
                  <option value="growth">Sort: Highest 7d Growth</option>
                  <option value="name">Sort: Name</option>
                </select>
              </div>

              <div className="divide-y divide-[var(--mt-border)]">
                {collectionGames.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[var(--mt-muted)]">
                    No experiences in this collection match the current filter.
                  </div>
                ) : (
                  collectionGames.map(({ item, game }) => (
                    <div
                      key={item.id}
                      className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => navigateTo('game-detail', game.universeId)}
                        className="flex items-center gap-3 text-left group min-w-0"
                      >
                        <GameArtwork
                          name={game.name}
                          genre={game.genre}
                          universeId={game.universeId}
                          iconUrl={game.iconUrl}
                          thumbnailUrl={game.thumbnailUrl}
                          className="w-9 h-9 rounded-lg shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-medium text-sm text-[var(--mt-text)] group-hover:text-[var(--mt-purple)] truncate">
                            {game.name}
                          </div>
                          <div className="text-[var(--mt-muted)] truncate">
                            {game.creatorName} · {game.genre}
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-4 shrink-0">
                        <div className="text-right font-mono-tabular">
                          <div className="font-semibold">{formatCompactNumber(game.playing)} CCU</div>
                          <div className="text-[var(--mt-green)]">
                            {formatPercent(game.metrics.ccuGrowthPct7d, true)} 7d
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove ${game.name} from collection`}
                          onClick={() => removeFromCollection(activeCol.id, game.id)}
                          className="p-1.5 text-[var(--mt-muted)] hover:text-[var(--mt-red)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
