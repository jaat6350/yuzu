import React, { useState } from 'react';
import {
  BarChart3,
  Bookmark,
  ExternalLink,
  FolderPlus,
  GitCompare,
  MoreHorizontal,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import type { EnrichedGame } from '../types/mt';

interface QuickActionsMenuProps {
  game: EnrichedGame;
  compact?: boolean;
}

export const QuickActionsMenu: React.FC<QuickActionsMenuProps> = ({ game, compact = false }) => {
  const {
    watchlist,
    collections,
    compareGameIds,
    navigateTo,
    toggleWatchlist,
    addToCollection,
    toggleCompareGame,
  } = useWorkspace();

  const [menuOpen, setMenuOpen] = useState(false);
  const [colPickerOpen, setColPickerOpen] = useState(false);

  const isWatched = watchlist.some((w) => w.gameId === game.id);
  const isCompared = compareGameIds.includes(game.id);

  return (
    <div className="relative inline-flex items-center gap-1">
      {!compact && (
        <>
          <button
            type="button"
            onClick={() => navigateTo('game-detail', game.universeId)}
            title={`View analytics for ${game.name}`}
            aria-label={`View analytics for ${game.name}`}
            className="p-1.5 rounded-md text-[var(--mt-muted)] hover:text-[var(--mt-text)] hover:bg-[var(--mt-elevated)] transition-colors"
          >
            <BarChart3 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => toggleWatchlist(game.id)}
            title={isWatched ? `Remove ${game.name} from watchlist` : `Add ${game.name} to watchlist`}
            aria-label={isWatched ? `Remove ${game.name} from watchlist` : `Add ${game.name} to watchlist`}
            className={`p-1.5 rounded-md transition-colors ${
              isWatched
                ? 'text-[var(--mt-purple)] bg-[var(--mt-elevated)]'
                : 'text-[var(--mt-muted)] hover:text-[var(--mt-text)] hover:bg-[var(--mt-elevated)]'
            }`}
          >
            <Bookmark className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => toggleCompareGame(game.id)}
            title={isCompared ? `Remove ${game.name} from compare` : `Add ${game.name} to compare`}
            aria-label={isCompared ? `Remove ${game.name} from compare` : `Add ${game.name} to compare`}
            className={`p-1.5 rounded-md transition-colors ${
              isCompared
                ? 'text-[var(--mt-cyan)] bg-[var(--mt-elevated)]'
                : 'text-[var(--mt-muted)] hover:text-[var(--mt-text)] hover:bg-[var(--mt-elevated)]'
            }`}
          >
            <GitCompare className="w-4 h-4" />
          </button>
        </>
      )}

      <button
        type="button"
        onClick={() => {
          setMenuOpen((v) => !v);
          setColPickerOpen(false);
        }}
        aria-label={`More actions for ${game.name}`}
        className="p-1.5 rounded-md text-[var(--mt-muted)] hover:text-[var(--mt-text)] hover:bg-[var(--mt-elevated)] transition-colors"
      >
        <MoreHorizontal className="w-4 h-4" />
      </button>

      {menuOpen && (
        <div
          className="absolute right-0 top-8 w-52 rounded-lg bg-[var(--mt-card)] border border-[var(--mt-border)] shadow-xl z-40 py-1 text-xs"
          onMouseLeave={() => {
            setMenuOpen(false);
            setColPickerOpen(false);
          }}
        >
          <button
            type="button"
            onClick={() => {
              navigateTo('game-detail', game.universeId);
              setMenuOpen(false);
            }}
            className="w-full px-3 py-2 text-left flex items-center gap-2 text-[var(--mt-text)] hover:bg-[var(--mt-elevated)]"
          >
            <BarChart3 className="w-3.5 h-3.5 text-[var(--mt-purple)]" />
            <span>View Analytics</span>
          </button>
          <button
            type="button"
            onClick={() => {
              toggleWatchlist(game.id);
              setMenuOpen(false);
            }}
            className="w-full px-3 py-2 text-left flex items-center gap-2 text-[var(--mt-text)] hover:bg-[var(--mt-elevated)]"
          >
            <Bookmark className="w-3.5 h-3.5 text-[var(--mt-purple)]" />
            <span>{isWatched ? 'Remove from Watchlist' : 'Add to Watchlist'}</span>
          </button>
          <button
            type="button"
            onClick={() => setColPickerOpen((v) => !v)}
            className="w-full px-3 py-2 text-left flex items-center gap-2 text-[var(--mt-text)] hover:bg-[var(--mt-elevated)]"
          >
            <FolderPlus className="w-3.5 h-3.5 text-[var(--mt-cyan)]" />
            <span>Add to Collection</span>
          </button>

          {colPickerOpen && (
            <div className="border-t border-[var(--mt-border)] bg-[var(--mt-elevated)]/60 py-1 max-h-36 overflow-y-auto">
              {collections.length === 0 ? (
                <div className="px-3 py-1.5 text-[var(--mt-muted)]">No collections yet</div>
              ) : (
                collections.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      addToCollection(c.id, game.id);
                      setMenuOpen(false);
                      setColPickerOpen(false);
                    }}
                    className="w-full px-4 py-1.5 text-left text-[var(--mt-text)] hover:bg-[var(--mt-elevated)] truncate"
                  >
                    + {c.name}
                  </button>
                ))
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              toggleCompareGame(game.id);
              setMenuOpen(false);
            }}
            className="w-full px-3 py-2 text-left flex items-center gap-2 text-[var(--mt-text)] hover:bg-[var(--mt-elevated)]"
          >
            <GitCompare className="w-3.5 h-3.5 text-[var(--mt-cyan)]" />
            <span>{isCompared ? 'Remove from Compare' : 'Compare'}</span>
          </button>

          <a
            href={game.robloxUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setMenuOpen(false)}
            className="w-full px-3 py-2 text-left flex items-center gap-2 text-[var(--mt-text)] hover:bg-[var(--mt-elevated)] border-t border-[var(--mt-border)]"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[var(--mt-muted)]" />
            <span>Open Roblox Page</span>
          </a>
        </div>
      )}
    </div>
  );
};
