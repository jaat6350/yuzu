import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import {
  classifyExperienceGenre,
  deriveIndexProgress,
  enrichGame,
  evaluateAlertCrossing,
  evaluatePollBatchQuality,
  formatAlertRuleInWords,
  formatThresholdAlertText,
  getAlertMetricValue,
  getAlertRuleName,
  isAlertConditionMet,
  isSystemEventNote,
  mergeMonotonicGames,
  normalizeSavedFilters,
  type IndexProgressInfo,
} from '../lib/analytics';
import {
  buildSeedBundle,
  DEFAULT_USER_PREFERENCES,
} from '../lib/seed-data';
import { REAL_ROBLOX_CATALOG } from '../lib/real-catalog';
import type {
  AlertNotificationRecord,
  AlertRule,
  AlertType,
  CollectionRecord,
  EnrichedGame,
  FilterGroup,
  GameRecord,
  GameSnapshot,
  NavSection,
  ResearchNoteRecord,
  RobloxDeepDetails,
  SavedComparisonRecord,
  SavedFilterConfig,
  ScoutAccount,
  ScoutActivity,
  SortRule,
  UserPreferences,
  WatchlistEntry,
} from '../types/mt';

interface WorkspaceUser {
  uid: string;
  email: string;
  name: string | null;
  mode: 'authenticated' | 'preview';
}

export interface AutoIndexStatus {
  active: boolean;
  waveInFlight: boolean;
  totalIndexed: number;
  discoveredTotal: number;
  queueRemaining: number;
  lastWaveAt: string | null;
  lastWaveAdded: number;
  mode: 'discovering' | 'refreshing' | 'idle';
}

interface WorkspaceContextValue {
  authLoading: boolean;
  dataLoading: boolean;
  error: string | null;
  clearError: () => void;
  statusBanner: string | null;
  clearStatusBanner: () => void;
  user: WorkspaceUser | null;
  theme: 'dark' | 'light';
  preferences: UserPreferences;
  games: EnrichedGame[];
  autoIndexEnabled: boolean;
  setAutoIndexEnabled: (enabled: boolean) => void;
  autoIndexStatus: AutoIndexStatus | null;
  indexProgress: IndexProgressInfo;
  pollRevision: number;
  indexResetLog: Array<{ resetAt: string; reason: string; previousCount: number }>;
  resetIndexCatalog: (reason?: string) => void;
  watchlist: WatchlistEntry[];
  collections: CollectionRecord[];
  savedFilters: SavedFilterConfig[];
  alerts: AlertRule[];
  notifications: AlertNotificationRecord[];
  recentlyViewed: Array<{ gameId: number; viewedAt: string }>;
  notes: ResearchNoteRecord[];
  savedComparisons: SavedComparisonRecord[];
  activeSection: NavSection;
  gameDetailSourceSection: NavSection;
  selectedUniverseId: number | null;
  compareGameIds: number[];
  databaseNeedsGenreOnly: boolean;
  setDatabaseNeedsGenreOnly: (value: boolean) => void;
  updateGameGenre: (universeId: number, genre: string) => void;
  signInWithGoogle: () => Promise<void>;
  enterPreviewMode: () => void;
  logout: () => Promise<void>;
  navigateTo: (section: NavSection, universeId?: number | null) => void;
  toggleWatchlist: (gameId: number) => Promise<void>;
  createCollection: (name: string, description: string, tags: string[]) => Promise<void>;
  deleteCollection: (id: number) => Promise<void>;
  addToCollection: (collectionId: number, gameId: number, privateNote?: string) => Promise<void>;
  removeFromCollection: (collectionId: number, gameId: number) => Promise<void>;
  saveFilter: (payload: {
    id?: number;
    name: string;
    description?: string;
    filterConfiguration: FilterGroup;
    sortConfiguration: SortRule[];
    visibleColumns?: string[];
    timePeriod?: string;
  }) => Promise<void>;
  deleteFilter: (id: number) => Promise<void>;
  addNote: (gameId: number, content: string, category: string) => Promise<void>;
  removeNote: (id: number) => Promise<void>;
  addAlert: (gameId: number, alertType: AlertType, threshold: number) => Promise<void>;
  toggleAlert: (id: number, enabled: boolean) => Promise<void>;
  removeAlert: (id: number) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  toggleCompareGame: (gameId: number) => void;
  setCompareGameIds: (ids: number[]) => void;
  saveComparison: (name: string, gameIds: number[]) => Promise<void>;
  deleteComparison: (id: number) => Promise<void>;
  updateSettings: (theme: 'dark' | 'light', preferences: UserPreferences) => Promise<void>;
  syncRobloxGames: (payload: {
    universeIds?: number[];
    placeId?: number | string;
    searchQuery?: string;
    discoverExplore?: boolean;
  }) => Promise<{ updatedCount: number; warnings: string[] }>;
  prioritySearchRoblox: (query: string) => Promise<{ games: EnrichedGame[]; warnings: string[] }>;
  refreshAllSnapshots: (options?: {
    force?: boolean;
  }) => Promise<{ updatedCount: number; warnings: string[]; blockedByCooldown?: boolean }>;
  lastManualSnapshotAt: number | null;
  fetchGameDeepDetails: (universeId: number) => Promise<RobloxDeepDetails | null>;
  requestArtworkRefresh: (universeId: number, force?: boolean) => void;
  apiQueryAnalyze: (
    filterGroup: FilterGroup,
    sortRules: SortRule[],
    page: number,
    pageSize: number
  ) => Promise<{ totalMatches: number; items: EnrichedGame[] } | null>;
  // Scout Operations & Surveillance
  scoutUser: ScoutAccount | null;
  isLeadScout: boolean;
  scouts: ScoutAccount[];
  scoutActivities: ScoutActivity[];
  scoutLoading: boolean;
  loginAsScout: (username: string, password: string) => Promise<{ success: boolean; error?: string }>;
  logoutScout: () => Promise<void>;
  fetchScouts: () => Promise<void>;
  createScout: (params: {
    username: string;
    password: string;
    displayName: string;
    role?: ScoutAccount['role'];
    notes?: string;
  }) => Promise<{ success: boolean; error?: string }>;
  updateScout: (
    id: number,
    params: {
      username?: string;
      displayName?: string;
      role?: ScoutAccount['role'];
      status?: 'active' | 'suspended';
      notes?: string;
    }
  ) => Promise<{ success: boolean; error?: string }>;
  resetScoutPassword: (
    id: number,
    newPassword?: string
  ) => Promise<{ success: boolean; temporaryPassword?: string; error?: string }>;
  deleteScout: (id: number) => Promise<{ success: boolean; error?: string }>;
  fetchScoutActivities: (params?: { username?: string; actionType?: string; limit?: number }) => Promise<void>;
  logScoutActivity: (
    actionType: ScoutActivity['actionType'],
    actionSummary: string,
    details?: Record<string, unknown>
  ) => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [idToken, setIdToken] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('autostart') === '1';
    }
    return false;
  });

  const [authLoading, setAuthLoading] = useState(true);
  const [dataLoading, setDataLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('yuzu_theme_v1');
        if (saved === 'light' || saved === 'dark') return saved;
      } catch {}
    }
    return 'light';
  });
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_USER_PREFERENCES);
  const [games, setGames] = useState<EnrichedGame[]>([]);
  const [autoIndexEnabled, setAutoIndexEnabled] = useState<boolean>(true);
  const [autoIndexStatus, setAutoIndexStatus] = useState<AutoIndexStatus | null>(null);
  const [pollRevision, setPollRevision] = useState<number>(0);
  const [completedIndexBaseline, setCompletedIndexBaseline] = useState<number | null>(null);
  const [watchlist, setWatchlist] = useState<WatchlistEntry[]>([]);
  const [collections, setCollections] = useState<CollectionRecord[]>([]);
  const [savedFilters, setSavedFilters] = useState<SavedFilterConfig[]>([]);
  const [alerts, setAlerts] = useState<AlertRule[]>([]);
  const [notifications, setNotifications] = useState<AlertNotificationRecord[]>([]);
  const [recentlyViewed, setRecentlyViewed] = useState<Array<{ gameId: number; viewedAt: string }>>([]);
  const [notes, setNotes] = useState<ResearchNoteRecord[]>([]);
  const [savedComparisons, setSavedComparisons] = useState<SavedComparisonRecord[]>([]);

  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [gameDetailSourceSection, setGameDetailSourceSection] = useState<NavSection>('database');
  const [selectedUniverseId, setSelectedUniverseId] = useState<number | null>(null);
  const [compareGameIds, setCompareGameIds] = useState<number[]>([]);
  const [databaseNeedsGenreOnly, setDatabaseNeedsGenreOnly] = useState<boolean>(false);
  const [genreOverrides, setGenreOverrides] = useState<Record<number, string>>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('mt_studio_genre_overrides_v1');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') return parsed;
        }
      } catch {}
    }
    return {};
  });
  const genreOverridesRef = useRef<Record<number, string>>(genreOverrides);
  genreOverridesRef.current = genreOverrides;
  const [indexResetLog, setIndexResetLog] = useState<
    Array<{ resetAt: string; reason: string; previousCount: number }>
  >(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('mt_studio_index_reset_log_v1');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return parsed;
        }
      } catch {}
    }
    return [];
  });

  // Scout account and surveillance state (verified strictly via server-side HttpOnly session / in-memory token)
  const [scoutUser, setScoutUser] = useState<ScoutAccount | null>(null);
  const [scoutSessionChecked, setScoutSessionChecked] = useState<boolean>(false);
  const scoutTokenRef = useRef<string | null>(null);
  const netlifyFunctionsPrefixRef = useRef(false);
  const [scouts, setScouts] = useState<ScoutAccount[]>([]);
  const [scoutActivities, setScoutActivities] = useState<ScoutActivity[]>([]);
  const [scoutLoading, setScoutLoading] = useState<boolean>(false);
  const [lastManualSnapshotAt, setLastManualSnapshotAt] = useState<number | null>(null);
  const lastManualSnapshotAtRef = useRef<number | null>(null);

  const isLeadScout = useMemo(() => {
    return (
      scoutUser?.isMaster === true ||
      scoutUser?.role === 'lead_scout'
    );
  }, [scoutUser]);

  const tokenRef = useRef<string | null>(null);
  tokenRef.current = idToken;
  const localSeqRef = useRef(1);
  const nextLocalId = useCallback(
    () => Date.now() * 1000 + (localSeqRef.current++ % 1000),
    []
  );
  const scoutUserRef = useRef<ScoutAccount | null>(null);
  scoutUserRef.current = scoutUser;
  const activeSectionRef = useRef<NavSection>(activeSection);
  activeSectionRef.current = activeSection;
  const workspaceHydratedRef = useRef(false);
  const bootstrappedScoutIdRef = useRef<number | null>(null);
  const clearStatusBanner = useCallback(() => setStatusBanner(null), []);
  const clearError = useCallback(() => setError(null), []);

  const loadCachedMonotonicCatalog = useCallback((): EnrichedGame[] => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem('mt_studio_indexed_catalog_v6');
      if (!raw) return [];
      const parsed = JSON.parse(raw) as Array<{ record: GameRecord; snapshots?: GameSnapshot[] }>;
      if (!Array.isArray(parsed)) return [];
      const overrides = genreOverridesRef.current;
      return parsed
        .filter(
          (entry) =>
            entry?.record &&
            Number.isFinite(entry.record.universeId) &&
            entry.record.universeId !== 6137321701
        )
        .map((entry) => {
          const overrideGenre = overrides[entry.record.universeId];
          const normalizedGenre =
            overrideGenre ??
            classifyExperienceGenre({
              genre: entry.record.genre,
              name: entry.record.name,
              description: entry.record.description,
            });
          return enrichGame(
            { ...entry.record, genre: normalizedGenre },
            Array.isArray(entry.snapshots) ? entry.snapshots : []
          );
        });
    } catch {
      return [];
    }
  }, []);

  const updateGameGenre = useCallback((universeId: number, genre: string) => {
    const cleanGenre = genre.trim();
    if (!cleanGenre) return;
    setGenreOverrides((prev) => {
      const next = { ...prev, [universeId]: cleanGenre };
      genreOverridesRef.current = next;
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem('mt_studio_genre_overrides_v1', JSON.stringify(next));
        } catch {}
      }
      return next;
    });
    setGames((prev) =>
      prev.map((g) => (g.universeId === universeId ? { ...g, genre: cleanGenre } : g))
    );
  }, []);

  const saveMonotonicCatalogCache = useCallback((list: EnrichedGame[]) => {
    if (typeof window === 'undefined' || list.length === 0) return;
    try {
      const compact = list.slice(0, 2000).map((g) => {
        const { metrics: _metrics, snapshots, ...record } = g;
        return {
          record: {
            ...record,
            description: record.description ? record.description.slice(0, 240) : null,
          },
          snapshots: (snapshots ?? []).slice(-6),
        };
      });
      localStorage.setItem('mt_studio_indexed_catalog_v6', JSON.stringify(compact));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  const clientSideApiFallback = useCallback((url: string, options: RequestInit = {}) => {
    const getUniversalGames = (): GameRecord[] => {
      const realCatalogGames: GameRecord[] = REAL_ROBLOX_CATALOG.map((g, idx) => ({
        id: idx + 1,
        universeId: g.universeId,
        rootPlaceId: g.rootPlaceId,
        name: g.name,
        description: g.description,
        creatorId: g.creatorId,
        creatorName: g.creatorName,
        creatorType: g.creatorType,
        creatorGroupName: g.creatorGroupName,
        genre: g.genre,
        playing: g.playing,
        visits: g.visits,
        favorites: g.favorites,
        likes: g.likes,
        dislikes: g.dislikes,
        maxPlayers: g.maxPlayers,
        iconUrl: g.iconUrl,
        thumbnailUrl: g.thumbnailUrl,
        robloxUrl: g.robloxUrl,
        createdAt: g.createdAt ?? new Date(Date.now() - 86400000 * 120).toISOString(),
        updatedAt: g.updatedAt ?? new Date(Date.now() - 3600000 * 4).toISOString(),
        firstDiscoveredAt: new Date(Date.now() - 86400000 * 30).toISOString(),
        lastSyncedAt: new Date().toISOString(),
        lastMetadataSyncedAt: new Date().toISOString(),
        trackingStatus: 'active',
        dataSource: 'roblox_public_api',
      }));

      // Combine with verified seed games if not already present
      const bundle = buildSeedBundle();
      const existingUniverseIds = new Set(realCatalogGames.map((g) => g.universeId));
      for (const sg of bundle.games) {
        if (!existingUniverseIds.has(sg.universeId)) {
          existingUniverseIds.add(sg.universeId);
          realCatalogGames.push({
            ...sg,
            id: realCatalogGames.length + 1,
          });
        }
      }

      return realCatalogGames;
    };

    const universalGames = getUniversalGames();
    const bundle = buildSeedBundle();
    let body: any = {};
    try {
      if (options.body) body = JSON.parse(String(options.body));
    } catch {}

    const parsedUrl = new URL(url, window.location.origin);
    const pathname = parsedUrl.pathname;

    if (pathname === '/api/roblox/live/bootstrap' || pathname === '/api/bootstrap') {
      return {
        user: { id: 1, email: 'user@mtstudio.local', mode: 'preview' },
        preferences: DEFAULT_USER_PREFERENCES,
        games: universalGames,
        snapshots: bundle.snapshots,
        savedFilters: bundle.savedFilters,
        collections: bundle.collections,
        watchlist: bundle.watchlistUniverseIds,
        notes: [],
        alerts: [],
        comparisons: [],
        notifications: [],
        autoIndexStatus: {
          active: true,
          waveInFlight: false,
          totalIndexed: universalGames.length,
          discoveredTotal: universalGames.length,
          queueRemaining: 0,
          lastWaveAt: new Date().toISOString(),
          lastWaveAdded: universalGames.length,
          mode: 'idle' as const,
        },
        fetchedAt: new Date().toISOString(),
      };
    }

    if (pathname.includes('/api/roblox/live/artwork')) {
      const requestedIds: number[] = Array.isArray(body?.universeIds)
        ? body.universeIds.map(Number).filter((n: number) => Number.isFinite(n) && n > 0)
        : [];
      const catalogMap = new Map<number, { iconUrl: string | null; thumbnailUrl: string | null }>();
      for (const g of bundle.games) {
        catalogMap.set(g.universeId, { iconUrl: g.iconUrl, thumbnailUrl: g.thumbnailUrl });
      }
      for (const g of REAL_ROBLOX_CATALOG) {
        catalogMap.set(g.universeId, { iconUrl: g.iconUrl, thumbnailUrl: g.thumbnailUrl });
      }
      const artwork: Record<string, { iconUrl: string | null; thumbnailUrl: string | null }> = {};
      for (const id of requestedIds) {
        const match = catalogMap.get(id);
        if (match) {
          artwork[String(id)] = { iconUrl: match.iconUrl, thumbnailUrl: match.thumbnailUrl };
        }
      }
      return { artwork, fetchedAt: new Date().toISOString() };
    }

    if (pathname.includes('/api/roblox/live/priority-search') || pathname.includes('/api/roblox/priority-search')) {
      const q = parsedUrl.searchParams.get('q') || body.query || '';
      const cleaned = q.trim();
      const queryTokens = cleaned
        .toLowerCase()
        .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
        .split(/\s+/)
        .filter((t: string) => t.length >= 2 && !['alpha', 'beta', 'the'].includes(t));
      const matched = universalGames.filter((g) => {
        const lowerName = g.name.toLowerCase();
        if (lowerName.includes(cleaned.toLowerCase()) || String(g.universeId).includes(cleaned)) {
          return true;
        }
        return queryTokens.length > 0 && queryTokens.every((tok: string) => lowerName.includes(tok));
      });
      return { games: matched, fetchedAt: new Date().toISOString() };
    }

    if (pathname.includes('/api/roblox/live/enrich/')) {
      const universeId = Number(pathname.split('/').pop());
      const found = universalGames.find((g) => g.universeId === universeId) || universalGames[0];
      return {
        universeId: found.universeId,
        rootPlaceId: found.rootPlaceId,
        name: found.name,
        description: found.description,
        creatorId: found.creatorId,
        creatorName: found.creatorName,
        creatorType: found.creatorType,
        creatorGroupName: found.creatorGroupName,
        genre: found.genre,
        playing: found.playing,
        visits: found.visits,
        favorites: found.favorites,
        likes: found.likes,
        dislikes: found.dislikes,
        maxPlayers: found.maxPlayers,
        createdAt: found.createdAt,
        updatedAt: found.updatedAt,
        iconUrl: found.iconUrl,
        thumbnailUrl: found.thumbnailUrl,
        badgeCount: 15,
        gamePassCount: 6,
        serverCount: Math.round((found.playing ?? 1000) / 25),
      };
    }

    if (
      pathname.includes('/api/roblox/live/fetch') ||
      pathname.includes('/api/roblox/sync') ||
      pathname.includes('/api/roblox/snapshot-all')
    ) {
      return { success: true, count: universalGames.length, fetchedAt: new Date().toISOString() };
    }

    if (pathname.startsWith('/api/scouts')) {
      throw new Error('Authentication and team access require the backend server.');
    }

    if (pathname.includes('/api/analyze/query')) {
      return { games: universalGames, total: universalGames.length };
    }

    return { success: true, id: Math.floor(Math.random() * 10000) + 1, data: body };
  }, []);

  const resilientFetch = useCallback(async (url: string, options: RequestInit = {}) => {
    const mergedHeaders = new Headers(options.headers ?? {});
    if (!mergedHeaders.has('Authorization')) {
      const bearer = tokenRef.current || scoutTokenRef.current;
      if (bearer) {
        mergedHeaders.set('Authorization', `Bearer ${bearer}`);
      }
    }

    const resolveApiUrl = (rawUrl: string, forceNetlifyPrefix = false): string => {
      if (!rawUrl.startsWith('/api/')) return rawUrl;
      if (forceNetlifyPrefix || netlifyFunctionsPrefixRef.current) {
        return rawUrl.replace(/^\/api\//, '/.netlify/functions/api/');
      }
      return rawUrl;
    };

    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 45_000);
      try {
        const targetUrl = resolveApiUrl(url, false);
        let res = await fetch(targetUrl, {
          ...options,
          headers: mergedHeaders,
          credentials: 'include',
          signal: controller.signal,
        });
        let contentType = res.headers.get('content-type') || '';

        // If /api/* returned HTML or 404 (e.g. redirect bypassed on Netlify), probe /.netlify/functions/api/* directly
        if (
          url.startsWith('/api/') &&
          !netlifyFunctionsPrefixRef.current &&
          (!contentType.includes('application/json') || res.status === 404)
        ) {
          const fnRes = await fetch(resolveApiUrl(url, true), {
            ...options,
            headers: mergedHeaders,
            credentials: 'include',
            signal: controller.signal,
          });
          const fnType = fnRes.headers.get('content-type') || '';
          if (fnType.includes('application/json')) {
            netlifyFunctionsPrefixRef.current = true;
            res = fnRes;
            contentType = fnType;
          }
        }

        clearTimeout(timer);
        // Never silently fake auth or scout routes on static hosts
        if (!contentType.includes('application/json')) {
          if (url.startsWith('/api/scouts')) {
            if (res.status >= 500) {
              throw new Error(
                `Authentication service returned HTTP ${res.status}. Check Netlify Function logs.`
              );
            }
            throw new Error(
              'Authentication service unavailable: this deploy is serving static HTML without the /api backend. Deploy the full project via Netlify Git or Netlify CLI so netlify/functions runs (uploading only the dist folder disables functions).'
            );
          }
          return clientSideApiFallback(url, options);
        }
        const json = await res.json().catch(() => null);
        if (!res.ok || !json) {
          const errMsg = (json as { error?: string })?.error || `Server returned HTTP ${res.status}`;
          if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404) {
            const authErr = new Error(errMsg);
            (authErr as Error & { isHttpAuthError?: boolean; statusCode?: number }).isHttpAuthError = true;
            (authErr as Error & { statusCode?: number }).statusCode = res.status;
            throw authErr;
          }
          throw new Error(errMsg);
        }
        return json;
      } catch (err) {
        clearTimeout(timer);
        if ((err as Error & { isHttpAuthError?: boolean })?.isHttpAuthError) {
          throw err;
        }
        const msg = err instanceof Error ? err.message : String(err);
        const isTransientNetwork =
          err instanceof TypeError ||
          msg.includes('Failed to fetch') ||
          msg.includes('NetworkError') ||
          msg.includes('aborted') ||
          msg.includes('HTTP 5');
        if (attempt === 0 && isTransientNetwork) {
          await new Promise((r) => setTimeout(r, 450));
          continue;
        }
        if (url.startsWith('/api/scouts')) {
          throw err;
        }
        return clientSideApiFallback(url, options);
      }
    }
    return clientSideApiFallback(url, options);
  }, [clientSideApiFallback]);

  const populateWorkspaceMetadata = useCallback((enriched: EnrichedGame[]) => {
    const bundle = buildSeedBundle();
    const nowIso = new Date().toISOString();

    // Start Watchlist, Collections, Alert Rules, Notifications, Notes, Saved Comparisons, and Recently Viewed cleanly empty
    setWatchlist([]);
    setCollections([]);
    setSavedFilters(
      bundle.savedFilters.map((f, idx) => ({
        ...f,
        id: idx + 1,
        isTemplate: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      }))
    );
    setAlerts([]);
    setNotifications([]);
    setNotes([]);
    setSavedComparisons([]);
    setRecentlyViewed([]);
    if (enriched.length >= 2) {
      setCompareGameIds((prev) =>
        prev.length >= 2 ? prev : enriched.slice(0, 2).map((g) => g.id)
      );
    }

    // Restore user-created workspace state for the active scout session (v2 starts cleanly empty without legacy demo seeds)
    const activeScout = scoutUserRef.current;
    if (activeScout && typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(`mt_studio_scout_ws_${activeScout.id}_v2`);
        if (raw) {
          const saved = JSON.parse(raw) as Partial<{
            watchlist: WatchlistEntry[];
            collections: CollectionRecord[];
            savedFilters: SavedFilterConfig[];
            alerts: AlertRule[];
            notifications: AlertNotificationRecord[];
            notes: ResearchNoteRecord[];
            savedComparisons: SavedComparisonRecord[];
            recentlyViewed: Array<{ gameId: number; viewedAt: string }>;
            preferences: UserPreferences;
          }>;
          if (Array.isArray(saved.watchlist)) setWatchlist(saved.watchlist);
          if (Array.isArray(saved.collections)) setCollections(saved.collections);
          if (Array.isArray(saved.savedFilters)) {
            const templateSeeds = bundle.savedFilters.map((f, idx) => ({
              ...f,
              id: idx + 1,
              isTemplate: true,
              createdAt: nowIso,
              updatedAt: nowIso,
            }));
            setSavedFilters(normalizeSavedFilters(saved.savedFilters, templateSeeds));
          }
          if (Array.isArray(saved.alerts)) setAlerts(saved.alerts);
          if (Array.isArray(saved.notifications)) setNotifications(saved.notifications);
          if (Array.isArray(saved.notes)) {
            setNotes(saved.notes.filter((n) => !isSystemEventNote(n)));
          }
          if (Array.isArray(saved.savedComparisons)) setSavedComparisons(saved.savedComparisons);
          if (Array.isArray(saved.recentlyViewed)) setRecentlyViewed(saved.recentlyViewed);
          if (saved.preferences) {
            setPreferences({
              ...DEFAULT_USER_PREFERENCES,
              ...saved.preferences,
              overviewWidgets: {
                ...DEFAULT_USER_PREFERENCES.overviewWidgets,
                ...(saved.preferences.overviewWidgets ?? {}),
              },
            });
          }
        }
      } catch {
        // Ignore corrupted local workspace cache
      }
    }
    workspaceHydratedRef.current = true;
  }, []);

  const loadPreviewDataset = useCallback(async () => {
    setDataLoading(true);
    setError(null);
    try {
      const liveRes = (await resilientFetch('/api/roblox/live/bootstrap')) as {
        games?: Array<Record<string, unknown>>;
        autoIndexStatus?: AutoIndexStatus;
        warnings?: string[];
        fetchedAt?: string;
      };
      if (liveRes.autoIndexStatus) {
        setAutoIndexStatus(liveRes.autoIndexStatus);
      }
      const rawGames = Array.isArray(liveRes.games) ? liveRes.games : [];
      if (rawGames.length > 0) {
        const nowIso = liveRes.fetchedAt ?? new Date().toISOString();
        const enriched: EnrichedGame[] = rawGames.map((fg, idx) => {
          const universeId = Number(fg.universeId);
          const id = universeId;
          const syncedAt = typeof fg.lastSyncedAt === 'string' ? fg.lastSyncedAt : nowIso;
          const record: GameRecord = {
            id,
            universeId,
            rootPlaceId: typeof fg.rootPlaceId === 'number' ? fg.rootPlaceId : null,
            name: String(fg.name ?? `Universe ${universeId}`),
            description: typeof fg.description === 'string' ? fg.description : null,
            creatorId: typeof fg.creatorId === 'number' ? fg.creatorId : null,
            creatorName: String(fg.creatorName ?? 'Unknown Creator'),
            creatorType: fg.creatorType === 'Group' ? 'Group' : 'User',
            creatorGroupName: typeof fg.creatorGroupName === 'string' ? fg.creatorGroupName : null,
            genre:
              genreOverridesRef.current[universeId] ??
              classifyExperienceGenre({
                genre: typeof fg.genre === 'string' ? fg.genre : null,
                name: String(fg.name ?? ''),
                description: typeof fg.description === 'string' ? fg.description : null,
              }),
            playing: typeof fg.playing === 'number' ? fg.playing : null,
            visits: typeof fg.visits === 'number' ? fg.visits : null,
            favorites: typeof fg.favorites === 'number' ? fg.favorites : null,
            likes: typeof fg.likes === 'number' ? fg.likes : null,
            dislikes: typeof fg.dislikes === 'number' ? fg.dislikes : null,
            maxPlayers: typeof fg.maxPlayers === 'number' ? fg.maxPlayers : null,
            iconUrl: typeof fg.iconUrl === 'string' ? fg.iconUrl : null,
            thumbnailUrl: typeof fg.thumbnailUrl === 'string' ? fg.thumbnailUrl : null,
            robloxUrl: String(fg.robloxUrl ?? `https://www.roblox.com/universes/${universeId}`),
            createdAt: typeof fg.createdAt === 'string' ? fg.createdAt : null,
            updatedAt: typeof fg.updatedAt === 'string' ? fg.updatedAt : null,
            firstDiscoveredAt: syncedAt,
            lastSyncedAt: syncedAt,
            lastMetadataSyncedAt: syncedAt,
            trackingStatus: 'active',
            dataSource: 'roblox_public_api',
          };
          const snap: GameSnapshot = {
            id: idx + 1,
            gameId: id,
            universeId,
            ccu: record.playing,
            visits: record.visits,
            favorites: record.favorites,
            likes: record.likes,
            dislikes: record.dislikes,
            collectedAt: syncedAt,
            collectionStatus:
              fg.collectionStatus === 'partial' || fg.collectionStatus === 'unavailable'
                ? fg.collectionStatus
                : 'complete',
          };
          return enrichGame(record, [snap]);
        });
        const cachedGames = loadCachedMonotonicCatalog();
        const merged = mergeMonotonicGames(cachedGames, enriched, false);
        setGames(merged);
        saveMonotonicCatalogCache(merged);
        populateWorkspaceMetadata(merged);
        if (Array.isArray(liveRes.warnings) && liveRes.warnings.length > 0) {
          setStatusBanner(`Loaded ${merged.length} live Roblox experiences (${liveRes.warnings[0]}).`);
        }
        setError(null);
        return;
      }
      // If live backend returned 0 games (e.g. on static Netlify deploy), load universal Roblox catalog smoothly
      const fallbackData = clientSideApiFallback('/api/roblox/live/bootstrap') as {
        games?: Array<Record<string, unknown>>;
        autoIndexStatus?: AutoIndexStatus;
      };
      if (fallbackData.autoIndexStatus) {
        setAutoIndexStatus(fallbackData.autoIndexStatus);
      }
      const fallbackGames = Array.isArray(fallbackData.games) ? fallbackData.games : [];
      const enrichedFallback = fallbackGames.map((fg, idx) => {
        const universeId = Number(fg.universeId);
        const record = fg as unknown as GameRecord;
        const snap: GameSnapshot = {
          id: idx + 1,
          gameId: record.id,
          universeId,
          ccu: record.playing,
          visits: record.visits,
          favorites: record.favorites,
          likes: record.likes,
          dislikes: record.dislikes,
          collectedAt: record.lastSyncedAt ?? new Date().toISOString(),
          collectionStatus: 'complete',
        };
        return enrichGame(record, [snap]);
      });
      setGames(enrichedFallback);
      populateWorkspaceMetadata(enrichedFallback);
      setError(null);
    } catch {
      const fallbackData = clientSideApiFallback('/api/roblox/live/bootstrap') as {
        games?: Array<Record<string, unknown>>;
        autoIndexStatus?: AutoIndexStatus;
      };
      if (fallbackData.autoIndexStatus) {
        setAutoIndexStatus(fallbackData.autoIndexStatus);
      }
      const fallbackGames = Array.isArray(fallbackData.games) ? fallbackData.games : [];
      if (fallbackGames.length > 0) {
        const enrichedFallback = fallbackGames.map((fg, idx) => {
          const universeId = Number(fg.universeId);
          const record = fg as unknown as GameRecord;
          const snap: GameSnapshot = {
            id: idx + 1,
            gameId: record.id,
            universeId,
            ccu: record.playing,
            visits: record.visits,
            favorites: record.favorites,
            likes: record.likes,
            dislikes: record.dislikes,
            collectedAt: record.lastSyncedAt ?? new Date().toISOString(),
            collectionStatus: 'complete',
          };
          return enrichGame(record, [snap]);
        });
        setGames(enrichedFallback);
        populateWorkspaceMetadata(enrichedFallback);
      } else {
        const bundle = buildSeedBundle();
        const snapsByGame = new Map<number, typeof bundle.snapshots>();
        for (const s of bundle.snapshots) {
          const arr = snapsByGame.get(s.gameId) ?? [];
          arr.push(s);
          snapsByGame.set(s.gameId, arr);
        }
        const enriched = bundle.games.map((g) => enrichGame(g, snapsByGame.get(g.id) ?? []));
        setGames(enriched);
        populateWorkspaceMetadata(enriched);
      }
      setError(null);
    } finally {
      setDataLoading(false);
    }
  }, [resilientFetch, populateWorkspaceMetadata, clientSideApiFallback, loadCachedMonotonicCatalog, saveMonotonicCatalogCache]);

  const authFetch = useCallback(
    async (url: string, options: RequestInit = {}) => {
      const token = tokenRef.current;
      if (!token) throw new Error('Not authenticated');
      return resilientFetch(url, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...(options.headers ?? {}),
        },
      });
    },
    [resilientFetch]
  );

  const fetchAuthenticatedBootstrap = useCallback(async () => {
    setDataLoading(true);
    setError(null);
    try {
      const data = await authFetch('/api/bootstrap');
      const cachedGames = loadCachedMonotonicCatalog();
      const normalizedServerGames: EnrichedGame[] = (data.games ?? []).map((g: EnrichedGame) => {
        const nextGenre =
          genreOverridesRef.current[g.universeId] ??
          classifyExperienceGenre({
            genre: g.genre,
            name: g.name,
            description: g.description,
          });
        return nextGenre === g.genre ? g : { ...g, genre: nextGenre };
      });
      const mergedGames = mergeMonotonicGames(cachedGames, normalizedServerGames, false);
      setGames(mergedGames);
      saveMonotonicCatalogCache(mergedGames);
      if (data.autoIndexStatus) {
        setAutoIndexStatus(data.autoIndexStatus);
      }
      const ws = data.workspace ?? {};
      setTheme(ws.theme === 'dark' ? 'dark' : 'light');
      setPreferences({ ...DEFAULT_USER_PREFERENCES, ...(ws.preferences ?? {}) });
      setWatchlist(ws.watchlist ?? []);
      setCollections(ws.collections ?? []);
      {
        const seedBundle = buildSeedBundle();
        const nowIso = new Date().toISOString();
        const templateSeeds = seedBundle.savedFilters.map((f, idx) => ({
          ...f,
          id: -(idx + 1),
          isTemplate: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        }));
        setSavedFilters(normalizeSavedFilters(ws.savedFilters ?? [], templateSeeds));
      }
      setAlerts(ws.alerts ?? []);
      setNotifications(ws.notifications ?? []);
      setRecentlyViewed(ws.recentlyViewedGameIds ?? []);
      setNotes((ws.notes ?? []).filter((n: ResearchNoteRecord) => !isSystemEventNote(n)));
      setSavedComparisons(ws.savedComparisons ?? []);
      if ((data.games?.length ?? 0) >= 2) {
        setCompareGameIds((prev) =>
          prev.length >= 2 ? prev : [data.games[0].id, data.games[1].id]
        );
      }
    } catch {
      const data = clientSideApiFallback('/api/bootstrap') as {
        games?: Array<GameRecord>;
        autoIndexStatus?: AutoIndexStatus;
      };
      if (data.autoIndexStatus) {
        setAutoIndexStatus(data.autoIndexStatus);
      }
      const rawGames = Array.isArray(data.games) ? data.games : [];
      const enrichedFallback = rawGames.map((record, idx) => {
        const snap: GameSnapshot = {
          id: idx + 1,
          gameId: record.id,
          universeId: record.universeId,
          ccu: record.playing,
          visits: record.visits,
          favorites: record.favorites,
          likes: record.likes,
          dislikes: record.dislikes,
          collectedAt: record.lastSyncedAt ?? new Date().toISOString(),
          collectionStatus: 'complete',
        };
        return enrichGame(record, [snap]);
      });
      setGames(enrichedFallback);
      populateWorkspaceMetadata(enrichedFallback);
      setError(null);
    } finally {
      setDataLoading(false);
    }
  }, [authFetch, clientSideApiFallback, populateWorkspaceMetadata]);

  // Clean up any legacy client-side credential storage and verify active HttpOnly server session on mount
  useEffect(() => {
    let cancelled = false;
    try {
      localStorage.removeItem('mt_studio_current_scout_v1');
      localStorage.removeItem('mt_studio_scout_accounts_v1');
      localStorage.removeItem('mt_studio_scout_activities_v1');
      localStorage.removeItem('mt_studio_indexed_catalog_v5');
      localStorage.removeItem('mt_studio_universal_game_catalog_v5');
      localStorage.removeItem('mt_studio_universal_game_catalog_v4');
      localStorage.removeItem('mt_studio_universal_game_catalog_v2');
      localStorage.removeItem('mt_studio_universal_game_catalog_v1');
    } catch {}

    (async () => {
      try {
        let res = await fetch('/api/scouts/me', { credentials: 'include' });
        let ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json') || res.status === 404) {
          const fnRes = await fetch('/.netlify/functions/api/scouts/me', { credentials: 'include' });
          const fnCt = fnRes.headers.get('content-type') || '';
          if (fnCt.includes('application/json')) {
            netlifyFunctionsPrefixRef.current = true;
            res = fnRes;
            ct = fnCt;
          }
        }
        if (!cancelled && res.ok && ct.includes('application/json')) {
          const data = (await res.json()) as {
            success?: boolean;
            authenticated?: boolean;
            scout?: ScoutAccount;
          };
          if ((data?.success || data?.authenticated) && data.scout) {
            setScoutUser(data.scout);
          }
        }
      } catch {
        // Not signed in via server cookie
      } finally {
        if (!cancelled) {
          setScoutSessionChecked(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setFirebaseUser(u);
      if (u) {
        try {
          const token = await u.getIdToken();
          setIdToken(token);
          tokenRef.current = token;
          setPreviewMode(false);
          setAuthLoading(false);
          await fetchAuthenticatedBootstrap();
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Authentication error');
          setAuthLoading(false);
        }
      } else {
        setIdToken(null);
        tokenRef.current = null;
        setAuthLoading(false);
      }
    });
    return () => unsub();
  }, [fetchAuthenticatedBootstrap]);

  useEffect(() => {
    if (
      scoutSessionChecked &&
      !authLoading &&
      !firebaseUser &&
      !scoutUser &&
      previewMode &&
      games.length === 0 &&
      !dataLoading
    ) {
      void loadPreviewDataset();
    }
  }, [scoutSessionChecked, authLoading, firebaseUser, scoutUser, previewMode, games.length, dataLoading, loadPreviewDataset]);

  useEffect(() => {
    if (
      scoutUser &&
      games.length === 0 &&
      !dataLoading &&
      bootstrappedScoutIdRef.current !== scoutUser.id
    ) {
      bootstrappedScoutIdRef.current = scoutUser.id;
      const activeScout = scoutUser;
      void (async () => {
        await loadPreviewDataset();
        if (
          bootstrappedScoutIdRef.current === activeScout.id &&
          (activeScout.isMaster || activeScout.role === 'lead_scout')
        ) {
          await fetchScouts();
          await fetchScoutActivities();
        }
      })();
    }
  }, [scoutUser, games.length, dataLoading, loadPreviewDataset]);

  const user: WorkspaceUser | null = useMemo(() => {
    if (scoutUser) {
      return {
        uid: `scout-${scoutUser.id}`,
        email: scoutUser.isMaster
          ? 'admin@mtstudio.internal'
          : `${scoutUser.username.toLowerCase()}@mtstudio.internal`,
        name: scoutUser.isMaster ? 'Lead Scout' : scoutUser.displayName || scoutUser.username,
        mode: 'authenticated',
      };
    }
    if (firebaseUser) {
      return {
        uid: firebaseUser.uid,
        email: firebaseUser.email ?? 'analyst@mtstudio.app',
        name: firebaseUser.displayName,
        mode: 'authenticated',
      };
    }
    if (previewMode) {
      return {
        uid: 'preview-analyst',
        email: 'demo-workspace@mtstudio.local',
        name: 'Preview Analyst',
        mode: 'preview',
      };
    }
    return null;
  }, [scoutUser, firebaseUser, previewMode]);

  const isFirebaseSession = Boolean(user?.mode === 'authenticated' && idToken && tokenRef.current);

  useEffect(() => {
    if (!scoutUser || !workspaceHydratedRef.current || games.length === 0) return;
    try {
      localStorage.setItem(
        `mt_studio_scout_ws_${scoutUser.id}_v2`,
        JSON.stringify({
          watchlist,
          collections,
          savedFilters,
          alerts,
          notifications,
          notes,
          savedComparisons,
          recentlyViewed,
          preferences,
        })
      );
    } catch {
      // Ignore storage quota issues
    }
  }, [
    scoutUser,
    games.length,
    watchlist,
    collections,
    savedFilters,
    alerts,
    notifications,
    notes,
    savedComparisons,
    recentlyViewed,
    preferences,
  ]);

  const signInWithGoogle = useCallback(async () => {
    setError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.');
    }
  }, []);

  const enterPreviewMode = useCallback(() => {
    setPreviewMode(true);
  }, []);

  const logout = useCallback(async () => {
    try {
      const logoutUrl = netlifyFunctionsPrefixRef.current
        ? '/.netlify/functions/api/scouts/logout'
        : '/api/scouts/logout';
      await fetch(logoutUrl, {
        method: 'POST',
        credentials: 'include',
        headers: scoutTokenRef.current
          ? { Authorization: `Bearer ${scoutTokenRef.current}` }
          : undefined,
      });
    } catch {}
    scoutTokenRef.current = null;
    bootstrappedScoutIdRef.current = null;
    setScoutUser(null);
    setScouts([]);
    setScoutActivities([]);
    if (firebaseUser) {
      await signOut(auth);
    }
    setPreviewMode(false);
    workspaceHydratedRef.current = false;
    setGames([]);
    setIdToken(null);
    setActiveSection('overview');
  }, [firebaseUser]);

  const logoutScout = useCallback(async () => {
    await logout();
  }, [logout]);

  const logScoutActivity = useCallback(
    async (
      actionType: ScoutActivity['actionType'],
      actionSummary: string,
      details?: Record<string, unknown>
    ) => {
      if (!scoutUserRef.current && !tokenRef.current) return;
      try {
        await resilientFetch('/api/scouts/activity', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            actionType,
            actionSummary,
            details: details ?? {},
          }),
        });
      } catch {
        // Non-blocking audit logging
      }
    },
    [resilientFetch]
  );

  const fetchScouts = useCallback(async () => {
    if (!scoutUserRef.current) return;
    setScoutLoading(true);
    try {
      const res = (await resilientFetch('/api/scouts')) as {
        scouts?: ScoutAccount[];
      };
      if (Array.isArray(res?.scouts)) {
        setScouts(res.scouts);
      }
    } catch (err) {
      console.error('Failed to fetch scouts:', err);
    } finally {
      setScoutLoading(false);
    }
  }, [resilientFetch]);

  const fetchScoutActivities = useCallback(
    async (params?: { username?: string; actionType?: string; limit?: number }) => {
      if (!scoutUserRef.current) return;
      try {
        const queryParams = new URLSearchParams();
        if (params?.username) queryParams.set('username', params.username);
        if (params?.actionType) queryParams.set('actionType', params.actionType);
        if (params?.limit) queryParams.set('limit', String(params.limit));
        const res = (await resilientFetch(`/api/scouts/activities?${queryParams.toString()}`)) as {
          activities?: ScoutActivity[];
        };
        if (Array.isArray(res?.activities)) {
          setScoutActivities(res.activities);
        }
      } catch (err) {
        console.error('Failed to fetch scout activities:', err);
      }
    },
    [resilientFetch]
  );

  const loginAsScout = useCallback(
    async (usernameInput: string, passwordInput: string): Promise<{ success: boolean; error?: string }> => {
      setError(null);
      try {
        const res = (await resilientFetch('/api/scouts/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: usernameInput, password: passwordInput }),
        })) as { success: boolean; token?: string; scout?: ScoutAccount; error?: string };

        if (!res.success || !res.scout) {
          const errMsg = res.error || 'Invalid username or password.';
          setError(errMsg);
          return { success: false, error: errMsg };
        }

        const authenticatedScout = res.scout;
        if (res.token) {
          scoutTokenRef.current = res.token;
        }
        scoutUserRef.current = authenticatedScout;
        bootstrappedScoutIdRef.current = authenticatedScout.id;
        setScoutUser(authenticatedScout);
        setAuthLoading(false);
        setPreviewMode(false);

        // Sequentially load live Roblox dataset first so serverless containers aren't raced simultaneously on login
        await loadPreviewDataset();

        // If administrator, fetch team roster and activity logs sequentially
        if (authenticatedScout.isMaster || authenticatedScout.role === 'lead_scout') {
          try {
            const scRes = (await resilientFetch('/api/scouts')) as { scouts?: ScoutAccount[] };
            if (Array.isArray(scRes?.scouts)) setScouts(scRes.scouts);

            const actRes = (await resilientFetch('/api/scouts/activities')) as {
              activities?: ScoutActivity[];
            };
            if (Array.isArray(actRes?.activities)) setScoutActivities(actRes.activities);
          } catch {}
        }

        return { success: true };
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Login failed. Please check credentials.';
        setError(errMsg);
        return { success: false, error: errMsg };
      }
    },
    [resilientFetch, loadPreviewDataset]
  );

  const createScout = useCallback(
    async (params: {
      username: string;
      password: string;
      displayName: string;
      role?: ScoutAccount['role'];
      notes?: string;
    }): Promise<{ success: boolean; error?: string }> => {
      try {
        const res = (await resilientFetch('/api/scouts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
        })) as { success: boolean; scout?: ScoutAccount; error?: string };

        if (!res.success || !res.scout) {
          return { success: false, error: res.error || 'Failed to create scout account.' };
        }

        setScouts((prev) => [res.scout!, ...prev.filter((s) => s.id !== res.scout!.id)]);
        void fetchScoutActivities();
        return { success: true };
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to create scout account.',
        };
      }
    },
    [resilientFetch, fetchScoutActivities]
  );

  const updateScout = useCallback(
    async (
      id: number,
      params: {
        username?: string;
        displayName?: string;
        role?: ScoutAccount['role'];
        status?: 'active' | 'suspended';
        notes?: string;
      }
    ): Promise<{ success: boolean; error?: string }> => {
      try {
        const res = (await resilientFetch(`/api/scouts/${id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
        })) as { success: boolean; scout?: ScoutAccount; error?: string };

        if (!res.success || !res.scout) {
          return { success: false, error: res.error || 'Failed to update scout account.' };
        }

        setScouts((prev) => prev.map((s) => (s.id === id ? res.scout! : s)));
        if (scoutUserRef.current?.id === id) {
          scoutUserRef.current = res.scout;
          setScoutUser(res.scout);
        }
        void fetchScoutActivities();
        return { success: true };
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to update scout account.',
        };
      }
    },
    [resilientFetch, fetchScoutActivities]
  );

  const resetScoutPassword = useCallback(
    async (
      id: number,
      newPassword?: string
    ): Promise<{ success: boolean; temporaryPassword?: string; error?: string }> => {
      try {
        const res = (await resilientFetch(`/api/scouts/${id}/reset-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newPassword ? { newPassword } : {}),
        })) as { success: boolean; temporaryPassword?: string; error?: string };

        if (!res.success) {
          return { success: false, error: res.error || 'Failed to reset password.' };
        }

        void fetchScoutActivities();
        return { success: true, temporaryPassword: res.temporaryPassword };
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to reset password.',
        };
      }
    },
    [resilientFetch, fetchScoutActivities]
  );

  const deleteScout = useCallback(
    async (id: number): Promise<{ success: boolean; error?: string }> => {
      try {
        const res = (await resilientFetch(`/api/scouts/${id}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
        })) as { success: boolean; error?: string };

        if (!res.success) {
          return { success: false, error: res.error || 'Failed to delete scout account.' };
        }

        setScouts((prev) => prev.filter((s) => s.id !== id));
        void fetchScoutActivities();
        return { success: true };
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to delete scout account.',
        };
      }
    },
    [resilientFetch, fetchScoutActivities]
  );

  const navigateTo = useCallback(
    (section: NavSection, universeId?: number | null) => {
      if (section === 'game-detail') {
        const current = activeSectionRef.current;
        if (current !== 'game-detail' && current !== 'privacy' && current !== 'terms') {
          setGameDetailSourceSection(current);
        }
      }
      setActiveSection(section);
      if (section === 'game-detail' && universeId) {
        setSelectedUniverseId(universeId);
        const game = games.find((g) => g.universeId === universeId);
        if (game) {
          setRecentlyViewed((prev) => {
            const filtered = prev.filter((r) => r.gameId !== game.id);
            return [{ gameId: game.id, viewedAt: new Date().toISOString() }, ...filtered].slice(0, 30);
          });
          if (isFirebaseSession) {
            authFetch(`/api/games/${universeId}`).catch(() => {});
          }
        }
      }
    },
    [games, isFirebaseSession, authFetch]
  );

  const toggleWatchlist = useCallback(
    async (gameId: number) => {
      setError(null);
      let wasPresent = false;
      setWatchlist((prev) => {
        wasPresent = prev.some((w) => w.gameId === gameId);
        return wasPresent
          ? prev.filter((w) => w.gameId !== gameId)
          : [{ id: nextLocalId(), gameId, addedAt: new Date().toISOString() }, ...prev];
      });
      if (isFirebaseSession) {
        try {
          await authFetch('/api/watchlist/toggle', {
            method: 'POST',
            body: JSON.stringify({ gameId }),
          });
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to update watchlist.');
          return;
        }
      }
      setStatusBanner(wasPresent ? 'Removed from watchlist.' : 'Added to watchlist.');
    },
    [isFirebaseSession, authFetch, nextLocalId]
  );

  const createCollection = useCallback(
    async (name: string, description: string, tags: string[]) => {
      setError(null);
      if (isFirebaseSession) {
        try {
          const created = await authFetch('/api/collections', {
            method: 'POST',
            body: JSON.stringify({ name, description, tags }),
          });
          setCollections((prev) => [
            { ...created, tags: created.tags ?? tags, items: [] },
            ...prev,
          ]);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to create collection.');
          return;
        }
      } else {
        const nowIso = new Date().toISOString();
        setCollections((prev) => [
          {
            id: nextLocalId(),
            name,
            description: description || null,
            tags,
            createdAt: nowIso,
            updatedAt: nowIso,
            items: [],
          },
          ...prev,
        ]);
      }
      setStatusBanner(`Created collection "${name}".`);
    },
    [isFirebaseSession, authFetch, nextLocalId]
  );

  const deleteCollection = useCallback(
    async (id: number) => {
      setError(null);
      setCollections((prev) => prev.filter((c) => c.id !== id));
      if (isFirebaseSession) {
        try {
          await authFetch(`/api/collections/${id}`, { method: 'DELETE' });
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to delete collection.');
          return;
        }
      }
      setStatusBanner('Collection deleted.');
    },
    [isFirebaseSession, authFetch]
  );

  const addToCollection = useCallback(
    async (collectionId: number, gameId: number, privateNote?: string) => {
      setError(null);
      const nowIso = new Date().toISOString();
      setCollections((prev) =>
        prev.map((c) => {
          if (c.id !== collectionId) return c;
          const exists = c.items.some((i) => i.gameId === gameId);
          return {
            ...c,
            updatedAt: nowIso,
            items: exists
              ? c.items.map((i) =>
                  i.gameId === gameId ? { ...i, privateNote: privateNote ?? i.privateNote } : i
                )
              : [
                  ...c.items,
                  { id: nextLocalId(), gameId, privateNote: privateNote ?? null, addedAt: nowIso },
                ],
          };
        })
      );
      if (isFirebaseSession) {
        try {
          await authFetch(`/api/collections/${collectionId}/games`, {
            method: 'POST',
            body: JSON.stringify({ gameId, privateNote }),
          });
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to update collection.');
          return;
        }
      }
      setStatusBanner('Updated collection.');
    },
    [isFirebaseSession, authFetch, nextLocalId]
  );

  const removeFromCollection = useCallback(
    async (collectionId: number, gameId: number) => {
      setError(null);
      setCollections((prev) =>
        prev.map((c) =>
          c.id === collectionId
            ? { ...c, items: c.items.filter((i) => i.gameId !== gameId) }
            : c
        )
      );
      if (isFirebaseSession) {
        try {
          await authFetch(`/api/collections/${collectionId}/games/${gameId}`, {
            method: 'DELETE',
          });
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to remove game from collection.');
        }
      }
    },
    [isFirebaseSession, authFetch]
  );

  const saveFilter = useCallback(
    async (payload: {
      id?: number;
      name: string;
      description?: string;
      filterConfiguration: FilterGroup;
      sortConfiguration: SortRule[];
      visibleColumns?: string[];
      timePeriod?: string;
    }) => {
      setError(null);
      if (isFirebaseSession) {
        try {
          const saved = await authFetch('/api/saved-filters', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          setSavedFilters((prev) => {
            const without = prev.filter((f) => f.id !== saved.id);
            return [saved, ...without];
          });
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to save analysis preset.');
          return;
        }
      } else {
        const nowIso = new Date().toISOString();
        const newId = payload.id ?? nextLocalId();
        const entry: SavedFilterConfig = {
          id: newId,
          name: payload.name,
          description: payload.description ?? null,
          filterConfiguration: payload.filterConfiguration,
          sortConfiguration: payload.sortConfiguration,
          visibleColumns: payload.visibleColumns ?? null,
          timePeriod: payload.timePeriod ?? '7d',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        setSavedFilters((prev) => [entry, ...prev.filter((f) => f.id !== newId)]);
      }
      setStatusBanner(`Saved analysis "${payload.name}".`);
      void logScoutActivity('save_filter', `Saved query "${payload.name}"`);
    },
    [isFirebaseSession, authFetch, nextLocalId, logScoutActivity]
  );

  const deleteFilter = useCallback(
    async (id: number) => {
      setError(null);
      setSavedFilters((prev) => prev.filter((f) => f.id !== id));
      if (isFirebaseSession) {
        try {
          await authFetch(`/api/saved-filters/${id}`, { method: 'DELETE' });
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to delete saved analysis.');
          return;
        }
      }
      setStatusBanner('Saved analysis deleted.');
    },
    [isFirebaseSession, authFetch]
  );

  const addNote = useCallback(
    async (gameId: number, content: string, category: string) => {
      setError(null);
      if (isFirebaseSession) {
        try {
          const created = await authFetch('/api/notes', {
            method: 'POST',
            body: JSON.stringify({ gameId, content, category }),
          });
          setNotes((prev) => [created, ...prev]);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to save research note.');
          return;
        }
      } else {
        const nowIso = new Date().toISOString();
        setNotes((prev) => [
          {
            id: nextLocalId(),
            gameId,
            content,
            category,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          ...prev,
        ]);
      }
      setStatusBanner('Research note saved.');
    },
    [isFirebaseSession, authFetch, nextLocalId]
  );

  const removeNote = useCallback(
    async (id: number) => {
      setError(null);
      setNotes((prev) => prev.filter((n) => n.id !== id));
      if (isFirebaseSession) {
        try {
          await authFetch(`/api/notes/${id}`, { method: 'DELETE' });
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to delete research note.');
        }
      }
    },
    [isFirebaseSession, authFetch]
  );

  const addAlert = useCallback(
    async (gameId: number, alertType: AlertType, threshold: number) => {
      setError(null);
      const targetGame = games.find((g) => g.id === gameId);
      const initialVal = getAlertMetricValue(alertType, targetGame);
      const initialMet = isAlertConditionMet(alertType, threshold, initialVal);
      const nowIso = new Date().toISOString();

      if (isFirebaseSession) {
        try {
          const created = await authFetch('/api/alerts', {
            method: 'POST',
            body: JSON.stringify({ gameId, alertType, threshold }),
          });
          setAlerts((prev) => [
            {
              ...created,
              lastEvaluatedValue: created.lastEvaluatedValue ?? initialVal,
              lastConditionMet: created.lastConditionMet ?? initialMet,
              lastEvaluatedAt: created.lastEvaluatedAt ?? nowIso,
            },
            ...prev,
          ]);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to create alert rule.');
          return;
        }
      } else {
        setAlerts((prev) => [
          {
            id: nextLocalId(),
            gameId,
            alertType,
            threshold,
            enabled: true,
            lastTriggeredAt: null,
            lastEvaluatedValue: initialVal,
            lastConditionMet: initialMet,
            lastEvaluatedAt: nowIso,
            createdAt: nowIso,
          },
          ...prev,
        ]);
      }
      setStatusBanner(
        initialMet
          ? 'Alert rule saved (metric already satisfies threshold; will fire only after a new crossing).'
          : 'Tracking alert rule created.'
      );
      void logScoutActivity(
        'alert_create',
        `Created alert: ${formatAlertRuleInWords({ alertType, threshold })}${
          targetGame ? ` on ${targetGame.name}` : ''
        }`
      );
    },
    [games, isFirebaseSession, authFetch, nextLocalId, logScoutActivity]
  );

  const toggleAlert = useCallback(
    async (id: number, enabled: boolean) => {
      setError(null);
      setAlerts((prev) => prev.map((a) => (a.id === id ? { ...a, enabled } : a)));
      if (isFirebaseSession) {
        try {
          await authFetch(`/api/alerts/${id}`, {
            method: 'PUT',
            body: JSON.stringify({ enabled }),
          });
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to update alert rule.');
        }
      }
      void logScoutActivity('alert_update', `${enabled ? 'Enabled' : 'Paused'} alert rule #${id}`);
    },
    [isFirebaseSession, authFetch, logScoutActivity]
  );

  const removeAlert = useCallback(
    async (id: number) => {
      setError(null);
      setAlerts((prev) => prev.filter((a) => a.id !== id));
      if (isFirebaseSession) {
        try {
          await authFetch(`/api/alerts/${id}`, { method: 'DELETE' });
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to delete alert rule.');
        }
      }
      void logScoutActivity('alert_delete', `Deleted alert rule #${id}`);
    },
    [isFirebaseSession, authFetch, logScoutActivity]
  );

  const markAllNotificationsRead = useCallback(async () => {
    setError(null);
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    if (isFirebaseSession) {
      try {
        await authFetch('/api/notifications/read', { method: 'POST', body: JSON.stringify({}) });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to mark notifications as read.');
      }
    }
  }, [isFirebaseSession, authFetch]);

  const toggleCompareGame = useCallback((gameId: number) => {
    setCompareGameIds((prev) => {
      if (prev.includes(gameId)) return prev.filter((id) => id !== gameId);
      if (prev.length >= 5) {
        setStatusBanner('Compare supports up to 5 games at once.');
        return prev;
      }
      return [...prev, gameId];
    });
  }, []);

  const saveComparison = useCallback(
    async (name: string, gameIds: number[]) => {
      setError(null);
      if (isFirebaseSession) {
        try {
          const created = await authFetch('/api/comparisons', {
            method: 'POST',
            body: JSON.stringify({ name, gameIds }),
          });
          setSavedComparisons((prev) => [created, ...prev]);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to save comparison.');
          return;
        }
      } else {
        setSavedComparisons((prev) => [
          { id: nextLocalId(), name, gameIds, createdAt: new Date().toISOString() },
          ...prev,
        ]);
      }
      setStatusBanner(`Saved comparison "${name}".`);
      void logScoutActivity('save_comparison', `Saved comparison "${name}" (${gameIds.length} games)`);
    },
    [isFirebaseSession, authFetch, nextLocalId, logScoutActivity]
  );

  const deleteComparison = useCallback(
    async (id: number) => {
      setError(null);
      setSavedComparisons((prev) => prev.filter((c) => c.id !== id));
      if (isFirebaseSession) {
        try {
          await authFetch(`/api/comparisons/${id}`, { method: 'DELETE' });
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to delete comparison.');
        }
      }
    },
    [isFirebaseSession, authFetch]
  );

  const updateSettings = useCallback(
    async (nextTheme: 'dark' | 'light', nextPrefs: UserPreferences) => {
      setError(null);
      setTheme(nextTheme);
      setPreferences(nextPrefs);
      try {
        localStorage.setItem('yuzu_theme_v1', nextTheme);
      } catch {}
      if (isFirebaseSession) {
        try {
          await authFetch('/api/settings', {
            method: 'PUT',
            body: JSON.stringify({ theme: nextTheme, preferences: nextPrefs }),
          });
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to update settings.');
          return;
        }
      }
      setStatusBanner('Workspace settings saved.');
      void logScoutActivity('save_settings', `Saved workspace settings (${nextTheme} theme)`);
    },
    [isFirebaseSession, authFetch, logScoutActivity]
  );

  const mergeLiveGamesInMemory = useCallback(
    (
      rawGames: Array<Record<string, unknown>>,
      fetchedAtIso: string,
      dedupeBySyncedAt = false,
      qualityOpts?: { checkCoverage?: boolean; expectedCount?: number }
    ) => {
      setGames((prev) => {
        const byUniverse = new Map<number, EnrichedGame>(prev.map((g) => [g.universeId, g]));

        // Evaluate snapshot batch quality when ingesting a multi-game poll
        const incomingForQuality = rawGames
          .map((fg) => ({
            universeId: Number(fg.universeId),
            playing: typeof fg.playing === 'number' ? fg.playing : null,
          }))
          .filter((item) => Number.isFinite(item.universeId) && item.universeId > 0);

        const prevForQuality =
          qualityOpts?.expectedCount && qualityOpts.expectedCount > 0
            ? prev.slice(0, qualityOpts.expectedCount).map((g) => ({
                universeId: g.universeId,
                playing: g.playing,
              }))
            : prev.map((g) => ({ universeId: g.universeId, playing: g.playing }));

        const batchQuality =
          prev.length >= 10 && incomingForQuality.length >= 10
            ? evaluatePollBatchQuality(prevForQuality, incomingForQuality, {
                checkCoverage: qualityOpts?.checkCoverage ?? false,
              })
            : { isSuspect: false, reason: null };

        for (const fg of rawGames) {
          const universeId = Number(fg.universeId);
          if (!Number.isFinite(universeId) || universeId <= 0) continue;
          const existing = byUniverse.get(universeId);
          const id = existing?.id ?? universeId;
          const itemSyncedAt =
            typeof fg.lastSyncedAt === 'string' ? fg.lastSyncedAt : fetchedAtIso;

          const record: GameRecord = {
            id,
            universeId,
            rootPlaceId:
              typeof fg.rootPlaceId === 'number' ? fg.rootPlaceId : existing?.rootPlaceId ?? null,
            name: String(fg.name ?? existing?.name ?? `Universe ${universeId}`),
            description:
              typeof fg.description === 'string' ? fg.description : existing?.description ?? null,
            creatorId: typeof fg.creatorId === 'number' ? fg.creatorId : existing?.creatorId ?? null,
            creatorName: String(fg.creatorName ?? existing?.creatorName ?? 'Unknown Creator'),
            creatorType: fg.creatorType === 'Group' ? 'Group' : 'User',
            creatorGroupName:
              typeof fg.creatorGroupName === 'string'
                ? fg.creatorGroupName
                : existing?.creatorGroupName ?? null,
            genre:
              genreOverridesRef.current[universeId] ??
              classifyExperienceGenre({
                genre: typeof fg.genre === 'string' ? fg.genre : existing?.genre ?? null,
                name: String(fg.name ?? existing?.name ?? ''),
                description:
                  typeof fg.description === 'string'
                    ? fg.description
                    : existing?.description ?? null,
              }),
            playing:
              batchQuality.isSuspect && existing?.playing !== undefined
                ? existing.playing
                : typeof fg.playing === 'number'
                ? fg.playing
                : null,
            visits: typeof fg.visits === 'number' ? fg.visits : null,
            favorites: typeof fg.favorites === 'number' ? fg.favorites : null,
            likes: typeof fg.likes === 'number' ? fg.likes : null,
            dislikes: typeof fg.dislikes === 'number' ? fg.dislikes : null,
            maxPlayers:
              typeof fg.maxPlayers === 'number' ? fg.maxPlayers : existing?.maxPlayers ?? null,
            iconUrl: typeof fg.iconUrl === 'string' ? fg.iconUrl : existing?.iconUrl ?? null,
            thumbnailUrl:
              typeof fg.thumbnailUrl === 'string' ? fg.thumbnailUrl : existing?.thumbnailUrl ?? null,
            robloxUrl: String(
              fg.robloxUrl ??
                existing?.robloxUrl ??
                `https://www.roblox.com/universes/${universeId}`
            ),
            createdAt:
              typeof fg.createdAt === 'string' ? fg.createdAt : existing?.createdAt ?? null,
            updatedAt:
              typeof fg.updatedAt === 'string' ? fg.updatedAt : existing?.updatedAt ?? null,
            firstDiscoveredAt: existing?.firstDiscoveredAt ?? itemSyncedAt,
            lastSyncedAt: itemSyncedAt,
            lastMetadataSyncedAt: itemSyncedAt,
            trackingStatus: 'active',
            dataSource: 'roblox_public_api',
          };

          const prevSnaps = existing?.snapshots ?? [];
          const lastSnapTime =
            prevSnaps.length > 0 ? prevSnaps[prevSnaps.length - 1].collectedAt : null;
          const shouldAppendSnap =
            !dedupeBySyncedAt ||
            prevSnaps.length === 0 ||
            (lastSnapTime !== null &&
              new Date(itemSyncedAt).getTime() > new Date(lastSnapTime).getTime());

          const snapStatus: GameSnapshot['collectionStatus'] = batchQuality.isSuspect
            ? 'suspect'
            : fg.collectionStatus === 'partial' ||
              fg.collectionStatus === 'unavailable' ||
              fg.collectionStatus === 'suspect'
            ? fg.collectionStatus
            : 'complete';

          const nextSnaps = shouldAppendSnap
            ? [
                ...prevSnaps,
                {
                  id: nextLocalId(),
                  gameId: id,
                  universeId,
                  ccu: typeof fg.playing === 'number' ? fg.playing : null,
                  visits: record.visits,
                  favorites: record.favorites,
                  likes: record.likes,
                  dislikes: record.dislikes,
                  collectedAt: itemSyncedAt,
                  collectionStatus: snapStatus,
                  suspectReason: batchQuality.isSuspect ? batchQuality.reason : null,
                },
              ]
            : prevSnaps;

          byUniverse.set(universeId, enrichGame(record, nextSnaps));
        }
        const sortedNext = Array.from(byUniverse.values()).sort(
          (a, b) => (b.playing ?? -1) - (a.playing ?? -1)
        );
        saveMonotonicCatalogCache(sortedNext);

        // Stateful threshold crossing evaluation — SKIPPED when batch is flagged suspect/partial
        if (!batchQuality.isSuspect) {
          const nextById = new Map<number, EnrichedGame>(sortedNext.map((g) => [g.id, g]));
          const evalIso = fetchedAtIso || new Date().toISOString();
          const firedNotifs: AlertNotificationRecord[] = [];

          setAlerts((prevAlerts) =>
            prevAlerts.map((rule) => {
              if (!rule.enabled) return rule;
              const g = nextById.get(rule.gameId);
              if (!g) return rule;
              const metricVal = getAlertMetricValue(rule.alertType, g);
              const evalRes = evaluateAlertCrossing({
                alertType: rule.alertType,
                threshold: rule.threshold,
                prevConditionMet: rule.lastConditionMet ?? false,
                nextMetricValue: metricVal,
              });
              if (evalRes.crossed) {
                const unit =
                  rule.alertType === 'favorites_milestone'
                    ? 'favorites'
                    : rule.alertType === 'ccu_spike' ||
                      rule.alertType === 'ccu_drop' ||
                      rule.alertType === 'growth_above'
                    ? '% CCU'
                    : 'CCU';
                firedNotifs.push({
                  id: nextLocalId(),
                  alertId: rule.id,
                  gameId: g.id,
                  message: formatThresholdAlertText({
                    gameName: g.name,
                    threshold: rule.threshold,
                    unit,
                    ruleName: getAlertRuleName(rule),
                  }),
                  metricValue: metricVal !== null ? Math.round(metricVal) : null,
                  isRead: false,
                  createdAt: evalIso,
                });
              }
              return {
                ...rule,
                lastEvaluatedValue: evalRes.evaluatedValue,
                lastConditionMet: evalRes.nextConditionMet,
                lastEvaluatedAt: evalIso,
                lastTriggeredAt: evalRes.crossed ? evalIso : rule.lastTriggeredAt,
              };
            })
          );

          if (firedNotifs.length > 0) {
            setNotifications((prevNotifs) => [...firedNotifs, ...prevNotifs].slice(0, 60));
          }
        }

        return sortedNext;
      });
    },
    [nextLocalId, saveMonotonicCatalogCache]
  );

  // Automatic background synchronization so newly discovered games & fresh snapshots appear continuously
  useEffect(() => {
    if (!user || !autoIndexEnabled || dataLoading) return;

    const intervalMs =
      (autoIndexStatus?.queueRemaining ?? 1) > 0 || games.length < 800 ? 12_000 : 30_000;

    const timer = setInterval(async () => {
      try {
        if (isFirebaseSession) {
          const feed = (await authFetch('/api/games/feed')) as {
            games?: EnrichedGame[];
            autoIndexStatus?: AutoIndexStatus;
          };
          if (Array.isArray(feed.games) && feed.games.length > 0) {
            setGames((prev) => {
              const merged = mergeMonotonicGames(prev, feed.games!, false);
              saveMonotonicCatalogCache(merged);
              return merged;
            });
          }
          if (feed.autoIndexStatus) {
            setAutoIndexStatus(feed.autoIndexStatus);
          }
          setPollRevision((v) => v + 1);
        } else {
          const live = (await resilientFetch('/api/roblox/live/bootstrap?advance=1')) as {
            games?: Array<Record<string, unknown>>;
            autoIndexStatus?: AutoIndexStatus;
            fetchedAt?: string;
          };
          if (live.autoIndexStatus) {
            setAutoIndexStatus(live.autoIndexStatus);
          }
          if (Array.isArray(live.games) && live.games.length > 0) {
            mergeLiveGamesInMemory(
              live.games,
              live.fetchedAt ?? new Date().toISOString(),
              true
            );
          }
          setPollRevision((v) => v + 1);
        }
      } catch {
        // Silent retry on next interval so background polling never interrupts active work
      }
    }, intervalMs);

    return () => clearInterval(timer);
  }, [
    user,
    isFirebaseSession,
    autoIndexEnabled,
    dataLoading,
    autoIndexStatus?.queueRemaining,
    games.length,
    authFetch,
    resilientFetch,
    mergeLiveGamesInMemory,
  ]);

  const inFlightPriorityRef = useRef(
    new Map<string, Promise<{ games: EnrichedGame[]; warnings: string[] }>>()
  );

  const prioritySearchRoblox = useCallback(
    async (rawQuery: string): Promise<{ games: EnrichedGame[]; warnings: string[] }> => {
      const cleaned = rawQuery.trim();
      if (!cleaned) return { games: [], warnings: [] };
      const cacheKey = `${isFirebaseSession ? 'fb' : 'live'}:${cleaned.toLowerCase()}`;
      const existingPromise = inFlightPriorityRef.current.get(cacheKey);
      if (existingPromise) return existingPromise;

      const task = (async () => {
        try {
          const res = (isFirebaseSession
            ? await authFetch('/api/roblox/priority-search', {
                method: 'POST',
                body: JSON.stringify({ query: cleaned }),
              })
            : await resilientFetch('/api/roblox/live/priority-search', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ query: cleaned }),
              })) as {
            games?: Array<Record<string, unknown>>;
            warnings?: string[];
            fetchedAt?: string;
          };

          const rawGames = Array.isArray(res.games) ? res.games : [];
          const nowIso = res.fetchedAt ?? new Date().toISOString();
          if (rawGames.length > 0) {
            mergeLiveGamesInMemory(rawGames, nowIso, true);
          }

          const enrichedReturned: EnrichedGame[] = rawGames.map((fg) => {
            const universeId = Number(fg.universeId);
            const id = universeId;
            const syncedAt = typeof fg.lastSyncedAt === 'string' ? fg.lastSyncedAt : nowIso;
            const record: GameRecord = {
              id,
              universeId,
              rootPlaceId: typeof fg.rootPlaceId === 'number' ? fg.rootPlaceId : null,
              name: String(fg.name ?? `Universe ${universeId}`),
              description: typeof fg.description === 'string' ? fg.description : null,
              creatorId: typeof fg.creatorId === 'number' ? fg.creatorId : null,
              creatorName: String(fg.creatorName ?? 'Unknown Creator'),
              creatorType: fg.creatorType === 'Group' ? 'Group' : 'User',
              creatorGroupName: typeof fg.creatorGroupName === 'string' ? fg.creatorGroupName : null,
              genre:
                genreOverridesRef.current[universeId] ??
                classifyExperienceGenre({
                  genre: typeof fg.genre === 'string' ? fg.genre : null,
                  name: String(fg.name ?? ''),
                  description: typeof fg.description === 'string' ? fg.description : null,
                }),
              playing: typeof fg.playing === 'number' ? fg.playing : null,
              visits: typeof fg.visits === 'number' ? fg.visits : null,
              favorites: typeof fg.favorites === 'number' ? fg.favorites : null,
              likes: typeof fg.likes === 'number' ? fg.likes : null,
              dislikes: typeof fg.dislikes === 'number' ? fg.dislikes : null,
              maxPlayers: typeof fg.maxPlayers === 'number' ? fg.maxPlayers : null,
              iconUrl: typeof fg.iconUrl === 'string' ? fg.iconUrl : null,
              thumbnailUrl: typeof fg.thumbnailUrl === 'string' ? fg.thumbnailUrl : null,
              robloxUrl: String(fg.robloxUrl ?? `https://www.roblox.com/universes/${universeId}`),
              createdAt: typeof fg.createdAt === 'string' ? fg.createdAt : null,
              updatedAt: typeof fg.updatedAt === 'string' ? fg.updatedAt : null,
              firstDiscoveredAt: syncedAt,
              lastSyncedAt: syncedAt,
              lastMetadataSyncedAt: syncedAt,
              trackingStatus: 'active',
              dataSource: 'roblox_public_api',
            };
            const snap: GameSnapshot = {
              id: nextLocalId(),
              gameId: id,
              universeId,
              ccu: record.playing,
              visits: record.visits,
              favorites: record.favorites,
              likes: record.likes,
              dislikes: record.dislikes,
              collectedAt: syncedAt,
              collectionStatus:
                fg.collectionStatus === 'partial' || fg.collectionStatus === 'unavailable'
                  ? fg.collectionStatus
                  : 'complete',
            };
            return enrichGame(record, [snap]);
          });

          return {
            games: enrichedReturned,
            warnings: Array.isArray(res.warnings) ? res.warnings : [],
          };
        } catch {
          return { games: [], warnings: [] };
        } finally {
          inFlightPriorityRef.current.delete(cacheKey);
        }
      })();

      inFlightPriorityRef.current.set(cacheKey, task);
      return task;
    },
    [isFirebaseSession, authFetch, resilientFetch, mergeLiveGamesInMemory, nextLocalId]
  );

  const syncRobloxGames = useCallback(
    async (payload: {
      universeIds?: number[];
      placeId?: number | string;
      searchQuery?: string;
      discoverExplore?: boolean;
    }) => {
      setError(null);
      if (isFirebaseSession) {
        const res = await authFetch('/api/roblox/sync', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        await fetchAuthenticatedBootstrap();
        setStatusBanner(`Synced ${res.updatedCount ?? 0} Roblox experiences from official API.`);
        return {
          updatedCount: res.updatedCount ?? 0,
          warnings: Array.isArray(res.warnings) ? res.warnings : [],
        };
      }

      const res = (await resilientFetch('/api/roblox/live/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })) as {
        games?: Array<Record<string, unknown>>;
        warnings?: string[];
        fetchedAt?: string;
      };
      const fetchedGames = Array.isArray(res.games) ? res.games : [];
      if (fetchedGames.length > 0) {
        mergeLiveGamesInMemory(
          fetchedGames,
          res.fetchedAt ?? new Date().toISOString(),
          false,
          payload.universeIds && payload.universeIds.length >= 10
            ? { checkCoverage: true, expectedCount: payload.universeIds.length }
            : undefined
        );
      }
      setStatusBanner(
        `Fetched ${fetchedGames.length} live Roblox experience(s) from official API.`
      );
      return {
        updatedCount: fetchedGames.length,
        warnings: Array.isArray(res.warnings) ? res.warnings : [],
      };
    },
    [isFirebaseSession, authFetch, fetchAuthenticatedBootstrap, resilientFetch, mergeLiveGamesInMemory]
  );

  const refreshAllSnapshots = useCallback(
    async (options?: { force?: boolean }) => {
      setError(null);
      const MANUAL_SNAPSHOT_COOLDOWN_MS = 120_000;
      const now = Date.now();
      const lastRun = lastManualSnapshotAtRef.current;

      if (!options?.force && lastRun !== null && now - lastRun < MANUAL_SNAPSHOT_COOLDOWN_MS) {
        const elapsedSec = Math.max(1, Math.round((now - lastRun) / 1000));
        const waitSec = Math.max(1, Math.ceil((MANUAL_SNAPSHOT_COOLDOWN_MS - (now - lastRun)) / 1000));
        const msg = `Duplicate snapshot blocked: last snapshot ran ${elapsedSec}s ago. Wait ${waitSec}s or let the 10-minute background poll collect the next interval.`;
        setStatusBanner(msg);
        return { updatedCount: 0, warnings: [msg], blockedByCooldown: true };
      }

      lastManualSnapshotAtRef.current = now;
      setLastManualSnapshotAt(now);

      if (isFirebaseSession) {
        const res = await authFetch('/api/roblox/snapshot-all', {
          method: 'POST',
          body: JSON.stringify({}),
        });
        await fetchAuthenticatedBootstrap();
        setPollRevision((v) => v + 1);
        const count = res.updatedCount ?? 0;
        setStatusBanner(`Recorded ${count} live Roblox snapshots.`);
        void logScoutActivity('snapshot_run', `Manual snapshot collected for ${count} experiences`);
        return {
          updatedCount: count,
          warnings: Array.isArray(res.warnings) ? res.warnings : [],
        };
      }

      const ids = games.map((g) => g.universeId).slice(0, 100);
      const result =
        ids.length === 0
          ? await syncRobloxGames({ discoverExplore: true })
          : await syncRobloxGames({ universeIds: ids });
      setPollRevision((v) => v + 1);
      void logScoutActivity(
        'snapshot_run',
        `${options?.force ? 'Re-collected' : 'Collected'} live snapshots for ${result.updatedCount} experiences`
      );
      return result;
    },
    [isFirebaseSession, authFetch, fetchAuthenticatedBootstrap, games, syncRobloxGames, logScoutActivity]
  );

  const fetchGameDeepDetails = useCallback(
    async (universeId: number): Promise<RobloxDeepDetails | null> => {
      try {
        const res = (await resilientFetch(`/api/roblox/live/enrich/${universeId}`)) as RobloxDeepDetails;
        return res;
      } catch {
        return null;
      }
    },
    [resilientFetch]
  );

  const requestedArtworkIdsRef = useRef<Map<number, number>>(new Map());
  const forceArtworkIdsRef = useRef<Set<number>>(new Set());
  const serverCheckedArtworkIdsRef = useRef<Set<number>>(new Set());
  const pendingArtworkQueueRef = useRef<Set<number>>(new Set());
  const artworkFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    requestedArtworkIdsRef.current.clear();
    forceArtworkIdsRef.current.clear();
    serverCheckedArtworkIdsRef.current.clear();
  }, [pollRevision]);

  const flushArtworkQueue = useCallback(async () => {
    const batch = Array.from(pendingArtworkQueueRef.current).slice(0, 50);
    if (batch.length === 0) return;
    let hasForce = false;
    for (const id of batch) {
      pendingArtworkQueueRef.current.delete(id);
      if (forceArtworkIdsRef.current.delete(id)) {
        hasForce = true;
      }
    }
    try {
      const res = (await resilientFetch('/api/roblox/live/artwork', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          universeIds: batch,
          ...(hasForce ? { forceRefresh: true } : {}),
        }),
      })) as {
        artwork?: Record<string, { iconUrl: string | null; thumbnailUrl: string | null }>;
      };
      for (const id of batch) {
        serverCheckedArtworkIdsRef.current.add(id);
      }
      const artworkMap = res?.artwork ?? {};
      if (Object.keys(artworkMap).length > 0) {
        setGames((prev) => {
          let changed = false;
          const next = prev.map((g) => {
            const fresh = artworkMap[String(g.universeId)];
            if (!fresh) return g;
            const nextIcon = fresh.iconUrl ?? g.iconUrl;
            const nextThumb = fresh.thumbnailUrl ?? g.thumbnailUrl;
            if (nextIcon === g.iconUrl && nextThumb === g.thumbnailUrl) return g;
            changed = true;
            return {
              ...g,
              iconUrl: nextIcon,
              thumbnailUrl: nextThumb,
            };
          });
          if (changed) {
            saveMonotonicCatalogCache(next);
          }
          return changed ? next : prev;
        });
      }
    } catch {
      // Allow failed/aborted artwork IDs to retry cleanly rather than blackholing them
      for (const id of batch) {
        requestedArtworkIdsRef.current.delete(id);
        serverCheckedArtworkIdsRef.current.delete(id);
      }
    }
    if (pendingArtworkQueueRef.current.size > 0) {
      artworkFlushTimerRef.current = setTimeout(() => {
        void flushArtworkQueue();
      }, 150);
    }
  }, [resilientFetch, saveMonotonicCatalogCache]);

  const requestArtworkRefresh = useCallback(
    (universeId: number, force = false) => {
      if (!Number.isFinite(universeId) || universeId <= 0 || universeId >= 1_000_000_000) {
        return;
      }
      const now = Date.now();
      const lastRequestedAt = requestedArtworkIdsRef.current.get(universeId) ?? 0;
      if (force) {
        // Dedupe immediate burst calls within 4 seconds, otherwise force-refresh upstream cache
        if (now - lastRequestedAt < 4_000 && pendingArtworkQueueRef.current.has(universeId)) return;
        forceArtworkIdsRef.current.add(universeId);
        serverCheckedArtworkIdsRef.current.delete(universeId);
      } else {
        if (serverCheckedArtworkIdsRef.current.has(universeId)) return;
        if (lastRequestedAt > 0 && now - lastRequestedAt < 15_000) return;
      }
      requestedArtworkIdsRef.current.set(universeId, now);
      pendingArtworkQueueRef.current.add(universeId);
      if (artworkFlushTimerRef.current) {
        clearTimeout(artworkFlushTimerRef.current);
      }
      artworkFlushTimerRef.current = setTimeout(() => {
        artworkFlushTimerRef.current = null;
        void flushArtworkQueue();
      }, 100);
    },
    [flushArtworkQueue]
  );

  // Automatically recover any missing artwork across the entire real catalog after load
  useEffect(() => {
    if (games.length === 0) return;
    const missing = games
      .filter(
        (g) =>
          g.universeId < 1_000_000_000 &&
          (!g.iconUrl || !g.thumbnailUrl) &&
          !serverCheckedArtworkIdsRef.current.has(g.universeId)
      )
      .slice(0, 200);
    if (missing.length > 0) {
      for (const g of missing) {
        requestArtworkRefresh(g.universeId);
      }
    }
  }, [games, requestArtworkRefresh]);

  const apiQueryAnalyze = useCallback(
    async (filterGroup: FilterGroup, sortRules: SortRule[], page: number, pageSize: number) => {
      if (!isFirebaseSession) return null;
      return authFetch('/api/analyze/query', {
        method: 'POST',
        body: JSON.stringify({ filterGroup, sortRules, page, pageSize }),
      });
    },
    [isFirebaseSession, authFetch]
  );

  useEffect(() => {
    if (
      autoIndexStatus &&
      autoIndexStatus.queueRemaining === 0 &&
      games.length > 0 &&
      completedIndexBaseline === null
    ) {
      setCompletedIndexBaseline(games.length);
    }
  }, [autoIndexStatus, games.length, completedIndexBaseline]);

  const newlyDiscoveredAfterComplete =
    completedIndexBaseline !== null && games.length > completedIndexBaseline
      ? games.length - completedIndexBaseline
      : 0;

  const indexProgress = useMemo(
    () => deriveIndexProgress(games.length, autoIndexStatus, newlyDiscoveredAfterComplete),
    [games.length, autoIndexStatus, newlyDiscoveredAfterComplete]
  );

  const resetIndexCatalog = useCallback(
    (reason = 'Manual catalog reset') => {
      const entry = {
        resetAt: new Date().toISOString(),
        reason,
        previousCount: games.length,
      };
      setIndexResetLog((prev) => {
        const next = [entry, ...prev].slice(0, 25);
        try {
          localStorage.setItem('mt_studio_index_reset_log_v1', JSON.stringify(next));
          localStorage.removeItem('mt_studio_indexed_catalog_v6');
          localStorage.removeItem('mt_studio_indexed_catalog_v5');
        } catch {}
        return next;
      });
      setCompletedIndexBaseline(null);
      setGames([]);
      if (isFirebaseSession) {
        void fetchAuthenticatedBootstrap();
      } else {
        void loadPreviewDataset();
      }
      setStatusBanner(`Index reset recorded (${entry.previousCount.toLocaleString()} cleared).`);
    },
    [games.length, isFirebaseSession, fetchAuthenticatedBootstrap, loadPreviewDataset]
  );

  const contextValue = useMemo<WorkspaceContextValue>(
    () => ({
      authLoading,
      dataLoading,
      error,
      clearError,
      statusBanner,
      clearStatusBanner,
      user,
      theme,
      preferences,
      games,
      autoIndexEnabled,
      setAutoIndexEnabled,
      autoIndexStatus,
      indexProgress,
      pollRevision,
      indexResetLog,
      resetIndexCatalog,
      watchlist,
      collections,
      savedFilters,
      alerts,
      notifications,
      recentlyViewed,
      notes,
      savedComparisons,
      activeSection,
      gameDetailSourceSection,
      selectedUniverseId,
      compareGameIds,
      databaseNeedsGenreOnly,
      setDatabaseNeedsGenreOnly,
      updateGameGenre,
      signInWithGoogle,
      enterPreviewMode,
      logout,
      navigateTo,
      toggleWatchlist,
      createCollection,
      deleteCollection,
      addToCollection,
      removeFromCollection,
      saveFilter,
      deleteFilter,
      addNote,
      removeNote,
      addAlert,
      toggleAlert,
      removeAlert,
      markAllNotificationsRead,
      toggleCompareGame,
      setCompareGameIds,
      saveComparison,
      deleteComparison,
      updateSettings,
      syncRobloxGames,
      prioritySearchRoblox,
      refreshAllSnapshots,
      lastManualSnapshotAt,
      fetchGameDeepDetails,
      requestArtworkRefresh,
      apiQueryAnalyze,
      scoutUser,
      isLeadScout,
      scouts,
      scoutActivities,
      scoutLoading,
      loginAsScout,
      logoutScout,
      fetchScouts,
      createScout,
      updateScout,
      resetScoutPassword,
      deleteScout,
      fetchScoutActivities,
      logScoutActivity,
    }),
    [
      authLoading,
      dataLoading,
      error,
      clearError,
      statusBanner,
      clearStatusBanner,
      user,
      theme,
      preferences,
      games,
      autoIndexEnabled,
      autoIndexStatus,
      indexProgress,
      pollRevision,
      indexResetLog,
      resetIndexCatalog,
      watchlist,
      collections,
      savedFilters,
      alerts,
      notifications,
      recentlyViewed,
      notes,
      savedComparisons,
      activeSection,
      gameDetailSourceSection,
      selectedUniverseId,
      compareGameIds,
      databaseNeedsGenreOnly,
      updateGameGenre,
      signInWithGoogle,
      enterPreviewMode,
      logout,
      navigateTo,
      toggleWatchlist,
      createCollection,
      deleteCollection,
      addToCollection,
      removeFromCollection,
      saveFilter,
      deleteFilter,
      addNote,
      removeNote,
      addAlert,
      toggleAlert,
      removeAlert,
      markAllNotificationsRead,
      toggleCompareGame,
      saveComparison,
      deleteComparison,
      updateSettings,
      syncRobloxGames,
      prioritySearchRoblox,
      refreshAllSnapshots,
      lastManualSnapshotAt,
      fetchGameDeepDetails,
      requestArtworkRefresh,
      apiQueryAnalyze,
      scoutUser,
      isLeadScout,
      scouts,
      scoutActivities,
      scoutLoading,
      loginAsScout,
      logoutScout,
      fetchScouts,
      createScout,
      updateScout,
      resetScoutPassword,
      deleteScout,
      fetchScoutActivities,
      logScoutActivity,
    ]
  );

  return <WorkspaceContext.Provider value={contextValue}>{children}</WorkspaceContext.Provider>;
};

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}

export function useWorkspaceOptional() {
  return useContext(WorkspaceContext);
}
