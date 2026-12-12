import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Check,
  GitCompare,
  LogOut,
  Menu,
  Search,
  User as UserIcon,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  formatCompactNumber,
  formatExactNumber,
  getLatestSyncIso,
  getThresholdAlertEntries,
} from '../lib/analytics';
import { FreshnessStamp } from './AnalyticsPrimitives';
import { GameArtwork } from './GameArtwork';

interface TopBarProps {
  onOpenMobileNav: () => void;
}

const SECTION_LABELS: Record<string, string> = {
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
  settings: 'Settings',
  'game-detail': 'Game Research',
  scouts: 'Team & Access',
  privacy: 'Privacy Policy',
  terms: 'Terms & Conditions',
};

export const TopBar: React.FC<TopBarProps> = ({ onOpenMobileNav }) => {
  const {
    user,
    scoutUser,
    isLeadScout,
    games,
    indexProgress,
    alerts,
    notifications,
    activeSection,
    selectedUniverseId,
    compareGameIds,
    navigateTo,
    markAllNotificationsRead,
    signInWithGoogle,
    logout,
    prioritySearchRoblox,
  } = useWorkspace();

  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [liveSearching, setLiveSearching] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const fetchedQueriesRef = useRef<Set<string>>(new Set());
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
    };
  }, []);

  const thresholdNotifications = useMemo(
    () => getThresholdAlertEntries(notifications, alerts, games, Date.now(), 0),
    [notifications, alerts, games]
  );
  const unreadCount = thresholdNotifications.filter((n) => !n.isRead).length;
  const latestSyncIso = useMemo(() => getLatestSyncIso(games), [games]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape') {
        setSearchFocused(false);
        setNotifOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const scored: Array<{ game: (typeof games)[number]; score: number }> = [];
    for (const g of games) {
      const nameLower = g.name.toLowerCase();
      const uidStr = String(g.universeId);
      const placeStr = String(g.rootPlaceId ?? '');
      let score = 0;
      if (uidStr === q || placeStr === q || nameLower === q) score = 100;
      else if (nameLower.startsWith(q)) score = 80;
      else if (nameLower.includes(q)) score = 60;
      else if (uidStr.includes(q) || placeStr.includes(q)) score = 50;
      else if (g.creatorName.toLowerCase().includes(q) || (g.creatorGroupName ?? '').toLowerCase().includes(q))
        score = 40;
      else if (g.genre.toLowerCase().includes(q) || (g.description ?? '').toLowerCase().includes(q))
        score = 20;

      if (score > 0) scored.push({ game: g, score });
    }
    scored.sort((a, b) => b.score - a.score || (b.game.playing ?? -1) - (a.game.playing ?? -1));
    return scored.slice(0, 8).map((s) => s.game);
  }, [games, query]);

  const runPriorityLookup = useCallback(
    async (raw: string, force = false) => {
      const q = raw.trim();
      if (q.length < 2 && !/^\d+$/.test(q)) return;
      const key = q.toLowerCase();
      if (!force && fetchedQueriesRef.current.has(key)) return;
      fetchedQueriesRef.current.add(key);
      setLiveSearching(true);
      try {
        await prioritySearchRoblox(q);
      } catch {
        // Keep local index matches visible if live Roblox search is temporarily unavailable
      } finally {
        setLiveSearching(false);
      }
    },
    [prioritySearchRoblox]
  );

  useEffect(() => {
    const q = query.trim();
    if (!searchFocused || (q.length < 2 && !/^\d+$/.test(q))) return;
    const qLower = q.toLowerCase();
    const hasStrongMatch = searchResults.some(
      (g) =>
        g.name.toLowerCase() === qLower ||
        g.name.toLowerCase().startsWith(qLower) ||
        String(g.universeId) === qLower ||
        String(g.rootPlaceId ?? '') === qLower
    );
    if (hasStrongMatch && searchResults.length >= 3) return;
    if (fetchedQueriesRef.current.has(qLower)) return;

    const timer = setTimeout(() => {
      void runPriorityLookup(q);
    }, 250);
    return () => clearTimeout(timer);
  }, [query, searchFocused, searchResults, runPriorityLookup]);

  const currentGameName =
    activeSection === 'game-detail' && selectedUniverseId
      ? games.find((g) => g.universeId === selectedUniverseId)?.name
      : null;

  return (
    <header className="sticky top-0 z-30 h-12 bg-[var(--mt-sidebar)] border-b border-[var(--mt-border)] px-4 lg:px-5 flex items-center justify-between gap-4">
      {/* Left: Mobile menu + Breadcrumb */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileNav}
          aria-label="Open navigation menu"
          className="lg:hidden flex items-center justify-center w-8 h-8 rounded-[4px] border border-[var(--mt-border)] text-[var(--mt-text)] hover:bg-[var(--mt-elevated)]"
        >
          <Menu className="w-4 h-4" strokeWidth={1.75} />
        </button>

        <div className="flex items-center gap-2 text-[13px] min-w-0">
          <span className="font-display font-semibold text-[var(--mt-text)] truncate">
            {SECTION_LABELS[activeSection] ?? 'Yuzu'}
          </span>
          {currentGameName && (
            <>
              <span className="text-[var(--mt-muted)]">/</span>
              <span className="text-[var(--mt-muted)] truncate max-w-[140px] 2xl:max-w-[220px]">
                {currentGameName}
              </span>
            </>
          )}
        </div>

        <div className="hidden lg:flex items-center gap-3 pl-3 ml-1 border-l border-[var(--mt-border)] shrink-0">
          <FreshnessStamp iso={latestSyncIso} label="Synced" />
          <span aria-hidden="true" className="text-[var(--mt-border)]">·</span>
          <div
            data-testid="topbar-index-status"
            className="inline-flex items-center gap-2 text-[11px] text-[var(--mt-muted)] whitespace-nowrap"
            title={
              indexProgress.queuedCount > 0
                ? `${formatExactNumber(indexProgress.indexedCount)} games indexed; ${formatExactNumber(indexProgress.queuedCount)} queued in rolling background discovery`
                : indexProgress.newlyDiscoveredCount > 0
                ? `${formatExactNumber(indexProgress.indexedCount)} games indexed · Indexing complete (+${formatExactNumber(indexProgress.newlyDiscoveredCount)} new discovered)`
                : `${formatExactNumber(indexProgress.indexedCount)} games indexed · Indexing complete`
            }
          >
            <span className="font-mono-tabular">{indexProgress.label}</span>
          </div>
        </div>
      </div>

      {/* Center: Global Command Search */}
      <div className="relative flex-1 max-w-md">
        <label htmlFor="global-search" className="sr-only">
          Search games, universe IDs, creators, groups, or keywords
        </label>
        <div className="relative flex items-center">
          <Search
            className="w-3.5 h-3.5 text-[var(--mt-muted)] absolute left-2.5 pointer-events-none"
            strokeWidth={1.75}
          />
          <input
            ref={searchInputRef}
            id="global-search"
            type="search"
            value={query}
            onFocus={() => {
              if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
              setSearchFocused(true);
            }}
            onBlur={() => {
              if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
              blurTimerRef.current = setTimeout(() => setSearchFocused(false), 180);
            }}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim()) {
                e.preventDefault();
                setSearchFocused(true);
                void runPriorityLookup(query, true);
              }
            }}
            placeholder={`Search ${formatExactNumber(indexProgress.indexedCount)} indexed games, IDs, creators...`}
            className="w-full h-8 pl-8 pr-12 rounded-[4px] bg-[var(--mt-bg)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)] placeholder:text-[var(--mt-muted)]/70 focus:border-[var(--mt-accent-ink)] transition-colors"
          />
          <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-[3px] border border-[var(--mt-border)] bg-[var(--mt-card)] text-[10px] font-mono-tabular text-[var(--mt-muted)] absolute right-2 pointer-events-none">
            /
          </kbd>
        </div>

        {searchFocused && query.trim().length > 0 && (
          <div className="absolute left-0 right-0 mt-1 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] shadow-xl overflow-hidden z-50">
            {searchResults.length === 0 ? (
              <div className="px-3.5 py-3 text-xs text-[var(--mt-muted)]">
                {liveSearching
                  ? `Fetching "${query.trim()}" from Roblox API...`
                  : `No indexed experiences match "${query}".`}
              </div>
            ) : (
              <ul className="divide-y divide-[var(--mt-border)] max-h-72 overflow-y-auto">
                {searchResults.map((g) => (
                  <li key={g.id}>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        navigateTo('game-detail', g.universeId);
                        setQuery('');
                        setSearchFocused(false);
                      }}
                      className="w-full px-3 py-2 flex items-center justify-between gap-3 text-left hover:bg-[var(--mt-elevated)] transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <GameArtwork
                          name={g.name}
                          genre={g.genre}
                          universeId={g.universeId}
                          iconUrl={g.iconUrl}
                          thumbnailUrl={g.thumbnailUrl}
                          className="w-7 h-7 rounded-[3px] shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[var(--mt-text)] truncate">
                            {g.name}
                          </div>
                          <div className="text-[11px] text-[var(--mt-muted)] truncate">
                            {g.creatorName} · {g.genre} · {g.universeId}
                          </div>
                        </div>
                      </div>
                      <div className="text-xs font-mono-tabular text-[var(--mt-accent-ink)] shrink-0">
                        {formatCompactNumber(g.playing)} CCU
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="border-t border-[var(--mt-border)] bg-[var(--mt-elevated)]/60 p-1.5">
              <button
                type="button"
                disabled={liveSearching}
                onMouseDown={async (e) => {
                  e.preventDefault();
                  await runPriorityLookup(query, true);
                }}
                className="w-full px-3 py-1.5 rounded-[3px] bg-[var(--mt-accent-soft)] border border-[var(--mt-accent-ink)]/35 text-[11px] font-medium text-[var(--mt-accent-ink)] hover:bg-[var(--mt-accent)]/20 text-center disabled:opacity-50"
              >
                {liveSearching
                  ? 'Fetching live Roblox results...'
                  : `Fetch live Roblox results for "${query.trim()}"`}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Right: Compare shortcut, Notifications, Account */}
      <div className="flex items-center gap-1.5 shrink-0">
        {compareGameIds.length > 0 && (
          <button
            type="button"
            onClick={() => navigateTo('compare')}
            className="hidden sm:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] text-xs font-medium text-[var(--mt-text)] hover:border-[var(--mt-accent-ink)] whitespace-nowrap transition-colors"
          >
            <GitCompare className="w-3.5 h-3.5 text-[var(--mt-accent-ink)]" strokeWidth={1.75} />
            <span>Compare</span>
            <span className="font-mono-tabular text-[11px] text-[var(--mt-muted)]">
              {compareGameIds.length}
            </span>
          </button>
        )}

        {/* Notifications */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setNotifOpen((v) => !v)}
            aria-label={`Tracking alerts (${unreadCount} unread)`}
            className="relative w-8 h-8 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] flex items-center justify-center text-[var(--mt-text)] hover:border-[var(--mt-accent-ink)] transition-colors"
          >
            <Bell className="w-3.5 h-3.5" strokeWidth={1.75} />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-[3px] bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] text-[10px] font-mono-tabular font-semibold flex items-center justify-center">
                {unreadCount}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 mt-1.5 w-80 rounded-[4px] bg-[var(--mt-card)] border border-[var(--mt-border)] shadow-xl z-50 overflow-hidden">
              <div className="px-3 py-2 border-b border-[var(--mt-border)] flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--mt-text)]">
                  Tracking Alerts
                </span>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => markAllNotificationsRead()}
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--mt-accent-ink)] hover:underline"
                  >
                    <Check className="w-3 h-3" strokeWidth={1.75} />
                    Mark read
                  </button>
                )}
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-[var(--mt-border)]">
                {alerts.length === 0 ? (
                  <div className="px-4 py-6 text-center text-xs text-[var(--mt-muted)]">
                    No alert rules yet. Set one from a game page.
                  </div>
                ) : thresholdNotifications.length === 0 ? (
                  <div className="px-4 py-6 text-center text-xs text-[var(--mt-muted)]">
                    No games crossed your alert threshold in 24h.
                  </div>
                ) : (
                  thresholdNotifications.slice(0, 12).map((n) => (
                    <div
                      key={n.id}
                      className={`px-3 py-2 text-xs ${
                        n.isRead ? 'opacity-65' : 'bg-[var(--mt-elevated)]/50'
                      }`}
                    >
                      <div className="text-[var(--mt-text)] leading-snug">{n.line}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Account */}
        {scoutUser ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => isLeadScout && navigateTo('scouts')}
              title={isLeadScout ? 'Open Team & Access' : 'Active account'}
              className={`hidden sm:flex items-center gap-1.5 h-8 px-2.5 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] text-xs transition-colors whitespace-nowrap shrink-0 ${
                isLeadScout
                  ? 'hover:border-[var(--mt-accent-ink)] cursor-pointer'
                  : 'cursor-default'
              }`}
            >
              <span className="font-medium text-[var(--mt-text)]">
                {scoutUser.isMaster
                  ? 'Lead Scout'
                  : scoutUser.displayName || scoutUser.username}
              </span>
              <span aria-hidden="true" className="text-[var(--mt-border)]">/</span>
              <span className="text-[11px] text-[var(--mt-muted)] capitalize">
                {isLeadScout ? 'Admin' : scoutUser.role.replace('_', ' ')}
              </span>
            </button>
            <button
              type="button"
              onClick={logout}
              aria-label="Sign out"
              title="Sign out"
              className="w-8 h-8 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] flex items-center justify-center text-[var(--mt-muted)] hover:text-[var(--mt-text)] hover:bg-[var(--mt-elevated)] transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          </div>
        ) : user?.mode === 'preview' ? (
          <button
            type="button"
            onClick={signInWithGoogle}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[4px] bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] text-xs font-semibold hover:opacity-90 whitespace-nowrap"
          >
            <UserIcon className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Sign in</span>
          </button>
        ) : (
          <div className="flex items-center gap-1.5">
            <span className="hidden md:inline text-xs text-[var(--mt-muted)] truncate max-w-[160px]">
              {user?.email}
            </span>
            <button
              type="button"
              onClick={logout}
              aria-label="Sign out"
              title="Sign out"
              className="w-8 h-8 rounded-[4px] border border-[var(--mt-border)] bg-[var(--mt-card)] flex items-center justify-center text-[var(--mt-muted)] hover:text-[var(--mt-text)] transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          </div>
        )}
      </div>
    </header>
  );
};
