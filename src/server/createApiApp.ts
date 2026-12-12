import express from 'express';
import {
  requireAdminSession,
  requireAuth,
  requireSession,
  SCOUT_SESSION_COOKIE,
  extractBearerToken,
  extractCookieValue,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  addGameToCollection,
  createAlertRule,
  createCollection,
  createResearchNote,
  deleteAlertRule,
  deleteCollection,
  deleteComparisonPreset,
  deleteFilterPreset,
  deleteResearchNote,
  ensureSeededForWorkspace,
  getAllEnrichedGames,
  getGameDetailByUniverseId,
  getUserWorkspaceData,
  markNotificationsRead,
  removeGameFromCollection,
  saveComparisonPreset,
  saveFilterPreset,
  toggleAlertRule,
  toggleWatchlistItem,
  updateUserSettings,
  upsertRobloxGamesAndSnapshots,
} from '../db/repository.ts';
import {
  extractPlaceIdFromInput,
  fetchArtworkForUniverseIds,
  fetchGamesByUniverseIds,
  fetchLiveGameDeepDetails,
  fetchRobloxExploreUniverseIds,
  prioritySearchRoblox,
  resolvePlaceIdToUniverseId,
  searchRobloxExperiences,
} from '../lib/roblox-api.ts';
import {
  getAutoIndexerSnapshot,
  registerExternallyFetchedGames,
  signalPrioritySearch,
  triggerServerlessDiscoveryStep,
  updateAutoIndexerArtwork,
  waitForAutoIndexerBootstrap,
} from '../lib/auto-indexer.ts';
import { evaluateFilterGroup, sortEnrichedGames } from '../lib/analytics.ts';
import type { AlertType, FilterGroup, SortRule, UserPreferences } from '../types/mt.ts';
import {
  authenticateScout,
  createScoutAccount,
  createScoutSession,
  deleteScoutAccount,
  ensureMasterScoutSeeded,
  getAllScouts,
  getScoutActivities,
  getScoutById,
  recordScoutActivity,
  resetScoutPassword,
  revokeScoutSession,
  updateScoutAccount,
} from '../db/scouts.ts';

export interface CreateApiAppOptions {
  /**
   * When running inside a serverless proxy (e.g. Netlify Functions),
   * mount the API router at `/` in addition to `/api` and `/.netlify/functions/api`
   * so stripped or rewritten event paths always resolve.
   */
  mountAtRoot?: boolean;
}

const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function verifySameOriginOnCookieMutations(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  if (!MUTATION_METHODS.has(req.method.toUpperCase())) {
    return next();
  }
  // Bearer-authenticated requests are immune to ambient browser cookie CSRF
  if (extractBearerToken(req)) {
    return next();
  }
  const hasSessionCookie = Boolean(extractCookieValue(req.headers.cookie, SCOUT_SESSION_COOKIE));
  if (!hasSessionCookie) {
    return next();
  }
  if (req.headers['x-requested-with']) {
    return next();
  }
  const originHeader = req.headers.origin;
  if (!originHeader) {
    return next();
  }
  try {
    const originHost = new URL(originHeader).host.toLowerCase();
    const rawHost =
      (typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0].trim()
        : undefined) || req.headers.host;
    if (rawHost && originHost === rawHost.toLowerCase()) {
      return next();
    }
  } catch {
    // Malformed Origin header fails closed below
  }
  return res.status(403).json({ error: 'Cross-origin mutation rejected.' });
}

export function createApiApp(options: CreateApiAppOptions = {}): express.Express {
  const app = express();

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  const setSessionCookie = (req: express.Request, res: express.Response, token: string) => {
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const parts = [
      `${SCOUT_SESSION_COOKIE}=${encodeURIComponent(token)}`,
      'Path=/',
      'HttpOnly',
      'Max-Age=86400',
      isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax',
    ];
    res.setHeader('Set-Cookie', parts.join('; '));
  };

  const clearSessionCookie = (req: express.Request, res: express.Response) => {
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const parts = [
      `${SCOUT_SESSION_COOKIE}=`,
      'Path=/',
      'HttpOnly',
      'Max-Age=0',
      isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax',
    ];
    res.setHeader('Set-Cookie', parts.join('; '));
  };

  const getAuditActor = (req: AuthRequest): string | null => {
    if (req.scoutSession?.username) return req.scoutSession.username;
    if (req.user?.email) return req.user.email;
    return null;
  };

  // Initialize master Scout account (hashed server-side)
  void ensureMasterScoutSeeded().catch((err) => {
    console.warn('Master scout initial seed warning:', err instanceof Error ? err.message : err);
  });

  const api = express.Router();
  api.use(verifySameOriginOnCookieMutations);

  api.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'yuzu', timestamp: new Date().toISOString() });
  });

  // Scout Login Endpoint (issues HMAC-SHA256 signed server-side session token + HttpOnly cookie)
  api.post('/scouts/login', async (req, res) => {
    try {
      const { username, password } = req.body ?? {};
      const result = await authenticateScout(String(username ?? ''), String(password ?? ''));
      if (!result.success || !result.scout) {
        return res.status(401).json({ error: result.error || 'Invalid credentials' });
      }
      const session = createScoutSession(result.scout);
      setSessionCookie(req, res, session.token);
      res.json({
        success: true,
        scout: result.scout,
        token: session.token,
      });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Login failed' });
    }
  });

  // Verify active server-side session (used on reload via HttpOnly cookie or Bearer token)
  api.get('/scouts/me', requireSession, async (req: AuthRequest, res) => {
    if (!req.scoutSession) {
      return res.status(401).json({ error: 'No active scout session.' });
    }
    const scout = await getScoutById(req.scoutSession.scoutId);
    if (!scout || scout.status === 'suspended') {
      return res.status(401).json({ error: 'Session is no longer valid.' });
    }
    res.json({ success: true, authenticated: true, scout });
  });

  // Scout Logout Endpoint (revokes server-side session)
  api.post('/scouts/logout', async (req, res) => {
    const bearer = extractBearerToken(req);
    const cookieToken = extractCookieValue(req.headers.cookie, SCOUT_SESSION_COOKIE);
    const token = bearer || cookieToken;
    if (token) {
      revokeScoutSession(token);
    }
    clearSessionCookie(req, res);
    res.json({ success: true });
  });

  // Get all scouts (Administrator only — never returns passwords)
  api.get('/scouts', requireAdminSession, async (_req: AuthRequest, res) => {
    try {
      const scouts = await getAllScouts();
      res.json({ scouts });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to fetch scouts' });
    }
  });

  // Create scout account (Administrator only)
  api.post('/scouts', requireAdminSession, async (req: AuthRequest, res) => {
    try {
      const scout = await createScoutAccount({
        username: String(req.body?.username ?? ''),
        password: String(req.body?.password ?? ''),
        displayName: String(req.body?.displayName ?? ''),
        role: req.body?.role,
        notes: req.body?.notes,
        createdBy: req.scoutSession!.username,
      });
      res.json({ success: true, scout });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to create scout' });
    }
  });

  // Update scout account (Administrator only)
  api.put('/scouts/:id', requireAdminSession, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid account id' });
      }
      const scout = await updateScoutAccount(id, {
        username: req.body?.username,
        password: req.body?.password,
        displayName: req.body?.displayName,
        role: req.body?.role,
        status: req.body?.status,
        notes: req.body?.notes,
        updatedBy: req.scoutSession!.username,
      });
      res.json({ success: true, scout });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to update scout' });
    }
  });

  // Reset scout password (Administrator only — hashes server-side, revokes existing sessions)
  api.post('/scouts/:id/reset-password', requireAdminSession, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid account id' });
      }
      const newPassword =
        typeof req.body?.newPassword === 'string' && req.body.newPassword.trim()
          ? req.body.newPassword.trim()
          : undefined;
      const result = await resetScoutPassword(id, {
        newPassword,
        requestedBy: req.scoutSession!.username,
      });
      res.json({
        success: true,
        scout: result.scout,
        ...(result.temporaryPassword ? { temporaryPassword: result.temporaryPassword } : {}),
      });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to reset password' });
    }
  });

  // Delete scout account (Administrator only)
  api.delete('/scouts/:id', requireAdminSession, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid account id' });
      }
      await deleteScoutAccount(id, req.scoutSession!.username);
      res.json({ success: true });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to delete scout' });
    }
  });

  // Get scout activities (Administrator only)
  api.get('/scouts/activities', requireAdminSession, async (req: AuthRequest, res) => {
    try {
      const limit = Math.min(Math.max(1, Number(req.query.limit) || 200), 500);
      const username = typeof req.query.username === 'string' ? req.query.username : undefined;
      const actionType = typeof req.query.actionType === 'string' ? req.query.actionType : undefined;
      const activities = await getScoutActivities(limit, username, actionType);
      res.json({ activities });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load activities' });
    }
  });

  // Record scout activity (valid session required; actor derived from server session)
  api.post('/scouts/activity', requireSession, async (req: AuthRequest, res) => {
    try {
      const actor = getAuditActor(req);
      const { actionType, actionSummary, details } = req.body ?? {};
      if (actor && actionType && actionSummary) {
        await recordScoutActivity(actor, actionType, String(actionSummary), details);
      }
      res.json({ success: true });
    } catch {
      res.json({ success: false });
    }
  });

  // Authenticated Roblox API proxy: expanding live catalog from background indexer
  api.get('/roblox/live/bootstrap', requireSession, async (req: AuthRequest, res) => {
    try {
      await waitForAutoIndexerBootstrap();
      if (req.query.advance === '1') {
        await triggerServerlessDiscoveryStep(3800);
      }
      const snapshot = getAutoIndexerSnapshot();
      res.json({
        games: snapshot.games,
        autoIndexStatus: snapshot.status,
        warnings: [],
        fetchedAt: new Date().toISOString(),
      });
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Failed to fetch live Roblox catalog.',
      });
    }
  });

  // Authenticated Roblox API proxy: fast batched artwork refresh for missing or expired thumbnails
  api.post('/roblox/live/artwork', requireSession, async (req: AuthRequest, res) => {
    try {
      const rawIds = Array.isArray(req.body?.universeIds) ? req.body.universeIds : [];
      const forceRefresh = req.body?.forceRefresh === true;
      const uniqueIds = Array.from(
        new Set<number>(
          rawIds
            .map((v: unknown) => Math.floor(Number(v)))
            .filter((n: number) => Number.isFinite(n) && n > 0 && n < 1_000_000_000_000)
        )
      ).slice(0, 100);

      if (uniqueIds.length === 0) {
        return res.json({ artwork: {}, warnings: [] });
      }

      const result = await fetchArtworkForUniverseIds(uniqueIds, { forceRefresh });
      if (result.artwork.size > 0) {
        updateAutoIndexerArtwork(result.artwork);
      }
      const artworkRecord: Record<string, { iconUrl: string | null; thumbnailUrl: string | null }> = {};
      for (const [id, entry] of result.artwork.entries()) {
        artworkRecord[String(id)] = entry;
      }

      res.json({
        artwork: artworkRecord,
        warnings: result.errors,
        fetchedAt: new Date().toISOString(),
      });
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Failed to refresh Roblox artwork.',
      });
    }
  });

  // Authenticated Roblox API proxy: highest-priority instant search
  api.post('/roblox/live/priority-search', requireSession, async (req: AuthRequest, res) => {
    try {
      const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      if (!query) {
        return res.json({ games: [], warnings: [], fetchedAt: new Date().toISOString() });
      }
      signalPrioritySearch(5000);
      const result = await prioritySearchRoblox(query);
      const nowIso = new Date().toISOString();
      if (result.games.length > 0) {
        registerExternallyFetchedGames(result.games, nowIso);
      }
      res.json({
        games: result.games,
        warnings: result.errors,
        fetchedAt: nowIso,
      });
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Priority Roblox search failed.',
      });
    }
  });

  // Authenticated Roblox API proxy: fetch by IDs, Place ID/URL, search query, or Explore
  api.post('/roblox/live/fetch', requireSession, async (req: AuthRequest, res) => {
    try {
      signalPrioritySearch(5000);
      const { universeIds, placeId, searchQuery, discoverExplore } = req.body as {
        universeIds?: number[];
        placeId?: number | string;
        searchQuery?: string;
        discoverExplore?: boolean;
      };

      const targetUniverseIds: number[] = Array.isArray(universeIds)
        ? universeIds.map(Number).filter((n) => Number.isFinite(n) && n > 0)
        : [];
      const warnings: string[] = [];

      if (placeId !== undefined && placeId !== null && String(placeId).trim() !== '') {
        const parsedPlaceId = extractPlaceIdFromInput(placeId);
        if (parsedPlaceId) {
          const resolved = await resolvePlaceIdToUniverseId(parsedPlaceId);
          if (resolved) targetUniverseIds.push(resolved);
          else warnings.push(`Could not resolve Place ID ${parsedPlaceId} to a Roblox Universe ID.`);
        } else {
          warnings.push('Invalid Roblox Place ID or URL format.');
        }
      }

      if (typeof searchQuery === 'string' && searchQuery.trim()) {
        const cleaned = searchQuery.trim().slice(0, 120);
        const searchRes = await searchRobloxExperiences(cleaned);
        if (searchRes.error) warnings.push(searchRes.error);
        targetUniverseIds.push(...searchRes.universeIds);
      }

      if (discoverExplore) {
        const exploreRes = await fetchRobloxExploreUniverseIds(100);
        if (exploreRes.error) warnings.push(exploreRes.error);
        targetUniverseIds.push(...exploreRes.universeIds);
      }

      const uniqueIds = Array.from(new Set(targetUniverseIds)).slice(0, 100);
      if (uniqueIds.length === 0) {
        return res.json({
          games: [],
          warnings:
            warnings.length > 0
              ? warnings
              : ['No valid Universe IDs or search matches returned from Roblox API.'],
          fetchedAt: new Date().toISOString(),
        });
      }

      const fetched = await fetchGamesByUniverseIds(uniqueIds);
      warnings.push(...fetched.errors);
      const nowIso = new Date().toISOString();
      if (fetched.games.length > 0) {
        registerExternallyFetchedGames(fetched.games, nowIso);
      }

      res.json({
        games: fetched.games,
        autoIndexStatus: getAutoIndexerSnapshot().status,
        warnings: Array.from(new Set(warnings)),
        fetchedAt: nowIso,
      });
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Live Roblox API lookup failed.',
      });
    }
  });

  // Authenticated Roblox API proxy: deep live details (Game Passes, Badges, Creator/Group, Places, Gallery)
  api.get('/roblox/live/enrich/:universeId', requireSession, async (req: AuthRequest, res) => {
    try {
      const universeId = Number(req.params.universeId);
      if (!Number.isFinite(universeId) || universeId <= 0) {
        return res.status(400).json({ error: 'Invalid universeId' });
      }
      const details = await fetchLiveGameDeepDetails(Math.floor(universeId));
      res.json(details);
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Failed to load live Roblox experience details.',
      });
    }
  });

  // Bootstrap complete authenticated workspace
  api.get('/bootstrap', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = req.dbUserId!;
      await ensureSeededForWorkspace(userId);
      const [games, workspace] = await Promise.all([
        getAllEnrichedGames(),
        getUserWorkspaceData(userId),
      ]);
      res.json({
        user: {
          uid: req.user?.uid,
          email: req.user?.email,
          name: req.user?.name ?? null,
        },
        games,
        workspace,
        autoIndexStatus: getAutoIndexerSnapshot().status,
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to load workspace.',
      });
    }
  });

  // Lightweight authenticated feed for background auto-indexer updates
  api.get('/games/feed', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const games = await getAllEnrichedGames();
      res.json({
        games,
        autoIndexStatus: getAutoIndexerSnapshot().status,
        fetchedAt: new Date().toISOString(),
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to load live game feed.',
      });
    }
  });

  // Server-side filtered, sorted, paginated game discovery query
  api.post('/analyze/query', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { filterGroup, sortRules, page = 1, pageSize = 50 } = req.body as {
        filterGroup?: FilterGroup;
        sortRules?: SortRule[];
        page?: number;
        pageSize?: number;
      };
      const allGames = await getAllEnrichedGames();
      const filtered = filterGroup
        ? allGames.filter((g) => evaluateFilterGroup(g, filterGroup))
        : allGames;
      const sorted = sortRules ? sortEnrichedGames(filtered, sortRules) : filtered;
      const safePageSize = Math.min(Math.max(1, Number(pageSize) || 50), 200);
      const safePage = Math.max(1, Number(page) || 1);
      const start = (safePage - 1) * safePageSize;
      res.json({
        totalMatches: sorted.length,
        page: safePage,
        pageSize: safePageSize,
        items: sorted.slice(start, start + safePageSize),
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to run analysis query.',
      });
    }
  });

  // Individual game research page + snapshots + notes
  api.get('/games/:universeId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const universeId = Number(req.params.universeId);
      if (!Number.isFinite(universeId) || universeId <= 0) {
        return res.status(400).json({ error: 'Invalid universeId' });
      }
      const detail = await getGameDetailByUniverseId(universeId, req.dbUserId!);
      if (!detail) {
        return res.status(404).json({ error: 'Experience not found in Yuzu index' });
      }
      res.json(detail);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to load game details.',
      });
    }
  });

  // Highest-priority user search synced directly to Cloud SQL and returned immediately
  api.post('/roblox/priority-search', requireAuth, async (req: AuthRequest, res) => {
    try {
      const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      if (!query) {
        return res.json({ games: [], updatedCount: 0, warnings: [], fetchedAt: new Date().toISOString() });
      }
      signalPrioritySearch(5000);
      const result = await prioritySearchRoblox(query);
      const nowIso = new Date().toISOString();
      let updatedCount = 0;
      if (result.games.length > 0) {
        registerExternallyFetchedGames(result.games, nowIso);
        const persisted = await upsertRobloxGamesAndSnapshots(result.games, req.dbUserId);
        updatedCount = persisted.updatedCount;
      }
      res.json({
        games: result.games,
        updatedCount,
        warnings: result.errors,
        fetchedAt: nowIso,
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Priority Roblox search failed.',
      });
    }
  });

  // Official Roblox API live indexing & snapshot sync (persisted to Cloud SQL)
  api.post('/roblox/sync', requireAuth, async (req: AuthRequest, res) => {
    try {
      signalPrioritySearch(5000);
      const { universeIds, placeId, searchQuery, discoverExplore } = req.body as {
        universeIds?: number[];
        placeId?: number | string;
        searchQuery?: string;
        discoverExplore?: boolean;
      };

      const targetUniverseIds: number[] = Array.isArray(universeIds)
        ? universeIds.map(Number).filter((n) => Number.isFinite(n) && n > 0)
        : [];
      const warnings: string[] = [];

      if (placeId !== undefined && placeId !== null && String(placeId).trim() !== '') {
        const parsedPlaceId = extractPlaceIdFromInput(placeId);
        if (parsedPlaceId) {
          const resolved = await resolvePlaceIdToUniverseId(parsedPlaceId);
          if (resolved) targetUniverseIds.push(resolved);
          else warnings.push(`Could not resolve Place ID ${parsedPlaceId} to a Roblox Universe ID.`);
        } else {
          warnings.push('Invalid Roblox Place ID or URL format.');
        }
      }

      if (typeof searchQuery === 'string' && searchQuery.trim()) {
        const searchRes = await searchRobloxExperiences(searchQuery.trim().slice(0, 120));
        if (searchRes.error) warnings.push(searchRes.error);
        targetUniverseIds.push(...searchRes.universeIds);
      }

      if (discoverExplore) {
        const exploreRes = await fetchRobloxExploreUniverseIds(100);
        if (exploreRes.error) warnings.push(exploreRes.error);
        targetUniverseIds.push(...exploreRes.universeIds);
      }

      const uniqueIds = Array.from(new Set(targetUniverseIds)).slice(0, 100);
      if (uniqueIds.length === 0) {
        return res.status(200).json({
          updatedCount: 0,
          newAlerts: 0,
          warnings:
            warnings.length > 0
              ? warnings
              : ['No valid Universe IDs or search matches returned from Roblox API.'],
        });
      }

      const fetched = await fetchGamesByUniverseIds(uniqueIds);
      warnings.push(...fetched.errors);
      if (fetched.games.length > 0) {
        registerExternallyFetchedGames(fetched.games);
      }

      const { updatedCount, newAlerts } = await upsertRobloxGamesAndSnapshots(
        fetched.games,
        req.dbUserId
      );

      res.json({
        updatedCount,
        newAlerts,
        warnings: Array.from(new Set(warnings)),
        games: fetched.games,
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Roblox API sync failed.',
      });
    }
  });

  // Collect fresh snapshots for all currently tracked games
  api.post('/roblox/snapshot-all', requireAuth, async (req: AuthRequest, res) => {
    try {
      const existing = await getAllEnrichedGames();
      const ids = existing.map((g) => g.universeId);
      const fetched = await fetchGamesByUniverseIds(ids);
      if (fetched.games.length > 0) {
        registerExternallyFetchedGames(fetched.games);
      }
      const { updatedCount, newAlerts } = await upsertRobloxGamesAndSnapshots(
        fetched.games,
        req.dbUserId
      );
      const actor = getAuditActor(req);
      if (actor) {
        await recordScoutActivity(
          actor,
          'snapshot_run',
          `Collected snapshots for ${updatedCount} experiences`,
          { updatedCount, newAlerts }
        );
      }
      res.json({
        updatedCount,
        newAlerts,
        warnings: fetched.errors,
        collectedAt: new Date().toISOString(),
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Snapshot collection failed.',
      });
    }
  });

  // Watchlist
  api.post('/watchlist/toggle', requireAuth, async (req: AuthRequest, res) => {
    try {
      const gameId = Number(req.body?.gameId);
      if (!Number.isFinite(gameId)) return res.status(400).json({ error: 'Invalid gameId' });
      const result = await toggleWatchlistItem(req.dbUserId!, gameId);
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Watchlist error' });
    }
  });

  // Collections
  api.post('/collections', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { name, description, tags } = req.body as {
        name?: string;
        description?: string;
        tags?: string[];
      };
      if (!name || !name.trim()) {
        return res.status(400).json({ error: 'Collection name is required.' });
      }
      const created = await createCollection(
        req.dbUserId!,
        name.trim(),
        description?.trim() ?? null,
        Array.isArray(tags) ? tags : []
      );
      res.json(created);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Collection error' });
    }
  });

  api.delete('/collections/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'Invalid collection id' });
      await deleteCollection(req.dbUserId!, id);
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Delete error' });
    }
  });

  api.post('/collections/:id/games', requireAuth, async (req: AuthRequest, res) => {
    try {
      const collectionId = Number(req.params.id);
      const gameId = Number(req.body?.gameId);
      if (!Number.isFinite(collectionId) || collectionId <= 0 || !Number.isFinite(gameId) || gameId <= 0) {
        return res.status(400).json({ error: 'Invalid collectionId or gameId' });
      }
      const privateNote = typeof req.body?.privateNote === 'string' ? req.body.privateNote : null;
      await addGameToCollection(req.dbUserId!, collectionId, gameId, privateNote);
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Collection update error' });
    }
  });

  api.delete('/collections/:id/games/:gameId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const collectionId = Number(req.params.id);
      const gameId = Number(req.params.gameId);
      if (!Number.isFinite(collectionId) || collectionId <= 0 || !Number.isFinite(gameId) || gameId <= 0) {
        return res.status(400).json({ error: 'Invalid collectionId or gameId' });
      }
      await removeGameFromCollection(req.dbUserId!, collectionId, gameId);
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Remove error' });
    }
  });

  // Saved Analyze filters
  api.post('/saved-filters', requireAuth, async (req: AuthRequest, res) => {
    try {
      const body = req.body as {
        id?: number;
        name?: string;
        description?: string;
        filterConfiguration?: FilterGroup;
        sortConfiguration?: SortRule[];
        visibleColumns?: string[];
        timePeriod?: string;
      };
      if (!body.name?.trim() || !body.filterConfiguration) {
        return res.status(400).json({ error: 'Name and filterConfiguration are required.' });
      }
      const saved = await saveFilterPreset(req.dbUserId!, {
        id: body.id,
        name: body.name.trim(),
        description: body.description ?? null,
        filterConfiguration: body.filterConfiguration,
        sortConfiguration: body.sortConfiguration ?? [],
        visibleColumns: body.visibleColumns ?? null,
        timePeriod: body.timePeriod ?? '7d',
      });
      const actor = getAuditActor(req);
      if (actor) {
        await recordScoutActivity(actor, 'save_filter', `Saved Analyze query "${saved.name}"`, {
          filterId: saved.id,
        });
      }
      res.json(saved);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Save filter error' });
    }
  });

  api.delete('/saved-filters/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'Invalid filter id' });
      await deleteFilterPreset(req.dbUserId!, id);
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Delete filter error' });
    }
  });

  // Research Notes
  api.post('/notes', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { gameId, content, category } = req.body as {
        gameId?: number;
        content?: string;
        category?: string;
      };
      if (!gameId || !content?.trim()) {
        return res.status(400).json({ error: 'gameId and content are required.' });
      }
      const note = await createResearchNote(
        req.dbUserId!,
        Number(gameId),
        content.trim(),
        category?.trim() || 'General Observation'
      );
      res.json(note);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Save note error' });
    }
  });

  api.delete('/notes/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'Invalid note id' });
      await deleteResearchNote(req.dbUserId!, id);
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Delete note error' });
    }
  });

  // Alerts & Notifications
  api.post('/alerts', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { gameId, alertType, threshold } = req.body as {
        gameId?: number;
        alertType?: AlertType;
        threshold?: number;
      };
      if (!gameId || !alertType || threshold === undefined) {
        return res.status(400).json({ error: 'gameId, alertType, and threshold are required.' });
      }
      const created = await createAlertRule(
        req.dbUserId!,
        Number(gameId),
        alertType,
        Number(threshold)
      );
      const actor = getAuditActor(req);
      if (actor) {
        await recordScoutActivity(
          actor,
          'alert_create',
          `Created alert rule (${alertType} ${Number(threshold).toLocaleString()})`,
          { alertId: created.id, gameId: Number(gameId), alertType, threshold: Number(threshold) }
        );
      }
      res.json(created);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Alert create error' });
    }
  });

  api.put('/alerts/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'Invalid alert id' });
      const enabled = Boolean(req.body?.enabled);
      await toggleAlertRule(req.dbUserId!, id, enabled);
      const actor = getAuditActor(req);
      if (actor) {
        await recordScoutActivity(
          actor,
          'alert_update',
          `${enabled ? 'Enabled' : 'Paused'} alert rule #${id}`,
          { alertId: id, enabled }
        );
      }
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Alert update error' });
    }
  });

  api.delete('/alerts/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'Invalid alert id' });
      await deleteAlertRule(req.dbUserId!, id);
      const actor = getAuditActor(req);
      if (actor) {
        await recordScoutActivity(actor, 'alert_delete', `Deleted alert rule #${id}`, {
          alertId: id,
        });
      }
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Alert delete error' });
    }
  });

  api.post('/notifications/read', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number) : undefined;
      await markNotificationsRead(req.dbUserId!, ids);
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Notification error' });
    }
  });

  // Saved Comparisons
  api.post('/comparisons', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { name, gameIds } = req.body as { name?: string; gameIds?: number[] };
      if (!name?.trim() || !Array.isArray(gameIds) || gameIds.length < 2) {
        return res.status(400).json({ error: 'Name and at least 2 gameIds are required.' });
      }
      const created = await saveComparisonPreset(req.dbUserId!, name.trim(), gameIds.map(Number));
      res.json(created);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Save comparison error' });
    }
  });

  api.delete('/comparisons/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      await deleteComparisonPreset(req.dbUserId!, Number(req.params.id));
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Delete comparison error' });
    }
  });

  // Settings
  api.put('/settings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { theme, preferences } = req.body as {
        theme?: 'dark' | 'light';
        preferences?: UserPreferences;
      };
      await updateUserSettings(
        req.dbUserId!,
        theme === 'dark' ? 'dark' : 'light',
        preferences!
      );
      const actor = getAuditActor(req);
      if (actor) {
        await recordScoutActivity(
          actor,
          'save_settings',
          `Updated workspace settings (theme: ${theme === 'dark' ? 'dark' : 'light'})`,
          { theme: theme === 'dark' ? 'dark' : 'light' }
        );
      }
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Settings error' });
    }
  });

  // Mount under both /api and /.netlify/functions/api for seamless local + Netlify Functions routing
  app.use('/api', api);
  app.use('/.netlify/functions/api', api);
  if (options.mountAtRoot) {
    app.use('/', api);
  }

  return app;
}
