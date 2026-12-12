import type {
  RobloxBadge,
  RobloxCreatorProfile,
  RobloxDeepDetails,
  RobloxGamePass,
  RobloxUniversePlace,
} from '../types/mt.ts';
import { classifyExperienceGenre } from './analytics.ts';
import { REAL_ROBLOX_CATALOG } from './real-catalog.ts';

export interface RobloxFetchedGame {
  universeId: number;
  rootPlaceId: number | null;
  name: string;
  description: string | null;
  creatorId: number | null;
  creatorName: string;
  creatorType: 'User' | 'Group';
  creatorGroupName: string | null;
  genre: string;
  playing: number | null;
  visits: number | null;
  favorites: number | null;
  likes: number | null;
  dislikes: number | null;
  maxPlayers: number | null;
  iconUrl: string | null;
  thumbnailUrl: string | null;
  robloxUrl: string;
  createdAt: string | null;
  updatedAt: string | null;
  collectionStatus: 'complete' | 'partial' | 'unavailable';
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const apiCache = new Map<string, CacheEntry<unknown>>();
const DEFAULT_TTL_MS = 2 * 60_000;

function getCached<T>(key: string): T | null {
  const entry = apiCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    apiCache.delete(key);
    return null;
  }
  return entry.value as T;
}

function setCached<T>(key: string, value: T, ttlMs = DEFAULT_TTL_MS): void {
  apiCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function extractPlaceIdFromInput(input: string | number): number | null {
  if (typeof input === 'number') {
    return Number.isFinite(input) && input > 0 ? Math.floor(input) : null;
  }
  const trimmed = String(input).trim();
  if (!trimmed) return null;
  // Support Roblox game URLs like https://www.roblox.com/games/2753915549/Blox-Fruits
  const urlMatch = trimmed.match(/roblox\.com\/games\/(\d+)/i);
  if (urlMatch?.[1]) {
    const id = Number(urlMatch[1]);
    return Number.isFinite(id) && id > 0 ? id : null;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) && num > 0 ? Math.floor(num) : null;
}

async function fetchWithBackoff(
  url: string,
  retries = 2,
  init: RequestInit = {}
): Promise<Response> {
  let attempt = 0;
  let lastError: unknown;
  while (attempt <= retries) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 9000);
      const res = await fetch(url, {
        ...init,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'MT-Studio-Intelligence/1.0',
          ...(init.headers ?? {}),
        },
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (res.status === 429 || res.status >= 500) {
        if (attempt < retries) {
          const delay = 400 * Math.pow(2, attempt) + Math.floor(Math.random() * 150);
          await new Promise((r) => setTimeout(r, delay));
          attempt++;
          continue;
        }
      }
      return res;
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        const delay = 350 * Math.pow(2, attempt);
        await new Promise((r) => setTimeout(r, delay));
        attempt++;
        continue;
      }
    }
  }
  throw lastError ?? new Error('Roblox API request failed');
}

export async function resolvePlaceIdToUniverseId(placeId: number): Promise<number | null> {
  if (!Number.isFinite(placeId) || placeId <= 0) return null;
  const cacheKey = `place:${placeId}`;
  const cached = getCached<number>(cacheKey);
  if (cached) return cached;

  try {
    const res = await fetchWithBackoff(
      `https://apis.roblox.com/universes/v1/places/${Math.floor(placeId)}/universe`
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { universeId?: number };
    if (typeof data.universeId === 'number' && data.universeId > 0) {
      setCached(cacheKey, data.universeId, 60 * 60_000);
      return data.universeId;
    }
    return null;
  } catch {
    return null;
  }
}

const ARTWORK_TTL_MS = 30 * 60_000;

function isValidRobloxCdnUrl(url: unknown): url is string {
  return typeof url === 'string' && url.startsWith('https://');
}

export async function fetchArtworkForUniverseIds(
  universeIds: number[],
  options: { forceRefresh?: boolean } = {}
): Promise<{
  artwork: Map<number, { iconUrl: string | null; thumbnailUrl: string | null }>;
  errors: string[];
}> {
  const uniqueIds = Array.from(
    new Set(universeIds.filter((id) => Number.isFinite(id) && id > 0).map((id) => Math.floor(id)))
  );
  const artwork = new Map<number, { iconUrl: string | null; thumbnailUrl: string | null }>();
  const errors: string[] = [];
  if (uniqueIds.length === 0) return { artwork, errors };

  const missingIds: number[] = [];
  for (const id of uniqueIds) {
    if (!options.forceRefresh) {
      const cached = getCached<{ iconUrl: string | null; thumbnailUrl: string | null }>(`artwork:${id}`);
      if (cached && (cached.iconUrl || cached.thumbnailUrl)) {
        artwork.set(id, cached);
        continue;
      }
    }
    missingIds.push(id);
  }
  if (missingIds.length === 0) return { artwork, errors };

  type BatchResp = {
    data?: Array<{
      targetId?: number;
      imageUrl?: string;
      state?: string;
    }>;
  } | null;
  type IconsResp = { data?: Array<{ targetId: number; imageUrl?: string; state?: string }> } | null;
  type ThumbsResp = {
    data?: Array<{
      universeId: number;
      thumbnails?: Array<{ imageUrl?: string; state?: string }>;
    }>;
  } | null;

  // Fetch GameIcons via POST /v1/batch (100 IDs/call) + fallback GET /v1/games/icons
  // for any IDs omitted or Pending in /v1/batch, and GameThumbnails via GET /v1/games/multiget/thumbnails.
  const iconChunks: number[][] = [];
  for (let i = 0; i < missingIds.length; i += 100) {
    iconChunks.push(missingIds.slice(i, i + 100));
  }
  const thumbChunks: number[][] = [];
  for (let i = 0; i < missingIds.length; i += 50) {
    thumbChunks.push(missingIds.slice(i, i + 50));
  }

  const iconMap = new Map<number, string>();
  const thumbMap = new Map<number, string>();

  await Promise.all([
    Promise.all(
      iconChunks.map(async (chunk) => {
        try {
          const batchBody = chunk.map((id) => ({
            requestId: `icon:${id}`,
            targetId: id,
            type: 'GameIcon',
            size: '256x256',
            format: 'Png',
            isCircular: false,
          }));
          const batchRes = await fetchWithBackoff(
            'https://thumbnails.roblox.com/v1/batch',
            2,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(batchBody),
            }
          );
          if (batchRes.ok) {
            const payload = (await batchRes.json()) as BatchResp;
            for (const item of payload?.data ?? []) {
              if (item.targetId && item.state === 'Completed' && isValidRobloxCdnUrl(item.imageUrl)) {
                iconMap.set(item.targetId, item.imageUrl);
              }
            }
          }
        } catch {
          // Fall through to GET /v1/games/icons for unresolved IDs
        }

        const unresolvedIcons = chunk.filter((id) => !iconMap.has(id));
        if (unresolvedIcons.length === 0) return;

        try {
          const fallbackRes = await fetchWithBackoff(
            `https://thumbnails.roblox.com/v1/games/icons?universeIds=${unresolvedIcons.join(',')}&returnPolicy=PlaceHolder&size=256x256&format=Png&isCircular=false`,
            1
          );
          if (fallbackRes.ok) {
            const iconsPayload = (await fallbackRes.json()) as IconsResp;
            for (const ic of iconsPayload?.data ?? []) {
              if (ic.state === 'Completed' && isValidRobloxCdnUrl(ic.imageUrl)) {
                iconMap.set(ic.targetId, ic.imageUrl);
              }
            }
          } else {
            errors.push(`icons endpoint returned HTTP ${fallbackRes.status}`);
          }
        } catch {
          errors.push('icons endpoint unavailable');
        }
      })
    ),
    Promise.all(
      thumbChunks.map(async (chunk) => {
        const seenThumbUniverse = new Set<number>();
        try {
          const res = await fetchWithBackoff(
            `https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=${chunk.join(',')}&countPerUniverse=1&defaults=true&size=768x432&format=Png&isCircular=false`,
            2
          );
          if (res.ok) {
            const thumbsPayload = (await res.json()) as ThumbsResp;
            for (const th of thumbsPayload?.data ?? []) {
              seenThumbUniverse.add(th.universeId);
              const first = th.thumbnails?.[0];
              if (first?.state === 'Completed' && isValidRobloxCdnUrl(first.imageUrl)) {
                thumbMap.set(th.universeId, first.imageUrl);
              }
            }
          } else {
            errors.push(`thumbnails endpoint returned HTTP ${res.status}`);
          }
        } catch {
          errors.push('thumbnails endpoint unavailable');
        }

        // If a chunk partially dropped IDs, retry missing IDs once in smaller sub-chunks (max 25)
        const missedInChunk = chunk.filter((id) => !seenThumbUniverse.has(id) && !thumbMap.has(id));
        if (missedInChunk.length > 0 && missedInChunk.length < chunk.length) {
          for (let j = 0; j < missedInChunk.length; j += 25) {
            const sub = missedInChunk.slice(j, j + 25);
            try {
              const retryRes = await fetchWithBackoff(
                `https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=${sub.join(',')}&countPerUniverse=1&defaults=true&size=768x432&format=Png&isCircular=false`,
                1
              );
              if (retryRes.ok) {
                const retryPayload = (await retryRes.json()) as ThumbsResp;
                for (const th of retryPayload?.data ?? []) {
                  const first = th.thumbnails?.[0];
                  if (first?.state === 'Completed' && isValidRobloxCdnUrl(first.imageUrl)) {
                    thumbMap.set(th.universeId, first.imageUrl);
                  }
                }
              }
            } catch {
              // Non-fatal retry miss
            }
          }
        }
      })
    ),
  ]);

  for (const id of missingIds) {
    const entry = {
      iconUrl: iconMap.get(id) ?? null,
      thumbnailUrl: thumbMap.get(id) ?? null,
    };
    artwork.set(id, entry);
    // Only cache when at least one real URL resolved so transient failures self-heal
    if (entry.iconUrl || entry.thumbnailUrl) {
      setCached(`artwork:${id}`, entry, ARTWORK_TTL_MS);
    }
  }

  return { artwork, errors: Array.from(new Set(errors)) };
}

async function fetchBatchGames(batch: number[], errors: string[]): Promise<RobloxFetchedGame[]> {
  const idsParam = batch.join(',');
  const cacheKey = `batch:${idsParam}`;
  const cached = getCached<RobloxFetchedGame[]>(cacheKey);
  if (cached) return cached;

  let gamesPayload: { data?: Array<Record<string, unknown>> } | null = null;
  try {
    const gamesRes = await fetchWithBackoff(
      `https://games.roblox.com/v1/games?universeIds=${idsParam}`
    );
    if (gamesRes.ok) {
      gamesPayload = (await gamesRes.json()) as { data?: Array<Record<string, unknown>> };
    } else {
      errors.push(`games.roblox.com returned HTTP ${gamesRes.status}`);
    }
  } catch (err) {
    errors.push(
      `games.roblox.com unreachable: ${err instanceof Error ? err.message : 'network error'}`
    );
  }

  if (!gamesPayload?.data?.length) return [];

  type VotesResp = { data?: Array<{ id: number; upVotes?: number; downVotes?: number }> } | null;

  const [votesPayload, artworkResult] = await Promise.all([
    fetchWithBackoff(`https://games.roblox.com/v1/games/votes?universeIds=${idsParam}`)
      .then(async (r): Promise<VotesResp> => (r.ok ? ((await r.json()) as VotesResp) : null))
      .catch((): VotesResp => {
        errors.push('votes endpoint unavailable');
        return null;
      }),
    fetchArtworkForUniverseIds(batch),
  ]);

  for (const err of artworkResult.errors) {
    errors.push(err);
  }

  const votesMap = new Map<number, { upVotes: number | null; downVotes: number | null }>();
  for (const v of votesPayload?.data ?? []) {
    votesMap.set(v.id, {
      upVotes: typeof v.upVotes === 'number' ? v.upVotes : null,
      downVotes: typeof v.downVotes === 'number' ? v.downVotes : null,
    });
  }

  const batchGames: RobloxFetchedGame[] = [];
  let missingArtworkCount = 0;
  for (const raw of gamesPayload.data) {
    const universeId = Number(raw.id);
    if (!Number.isFinite(universeId) || universeId <= 0) continue;
    const rootPlaceId = typeof raw.rootPlaceId === 'number' ? raw.rootPlaceId : null;
    const creator = (raw.creator ?? {}) as Record<string, unknown>;
    const creatorType = creator.type === 'Group' ? 'Group' : 'User';
    const creatorName = typeof creator.name === 'string' ? creator.name : 'Unknown Creator';
    const votes = votesMap.get(universeId);

    const playing = typeof raw.playing === 'number' ? raw.playing : null;
    const visits = typeof raw.visits === 'number' ? raw.visits : null;
    const favorites = typeof raw.favoritedCount === 'number' ? raw.favoritedCount : null;
    const likes = votes?.upVotes ?? null;
    const dislikes = votes?.downVotes ?? null;

    const hasAllStats =
      playing !== null && visits !== null && favorites !== null && likes !== null;

    const art = artworkResult.artwork.get(universeId);
    const iconUrl = art?.iconUrl ?? null;
    const thumbnailUrl = art?.thumbnailUrl ?? null;
    if (!iconUrl && !thumbnailUrl) {
      missingArtworkCount++;
    }

    batchGames.push({
      universeId,
      rootPlaceId,
      name: typeof raw.name === 'string' ? raw.name : `Universe ${universeId}`,
      description: typeof raw.description === 'string' ? raw.description : null,
      creatorId: typeof creator.id === 'number' ? creator.id : null,
      creatorName,
      creatorType,
      creatorGroupName: creatorType === 'Group' ? creatorName : null,
      genre: classifyExperienceGenre({
        genreL1: typeof raw.genre_l1 === 'string' ? raw.genre_l1 : null,
        genreL2: typeof raw.genre_l2 === 'string' ? raw.genre_l2 : null,
        genre: typeof raw.genre === 'string' ? raw.genre : null,
        name: typeof raw.name === 'string' ? raw.name : null,
        description: typeof raw.description === 'string' ? raw.description : null,
      }),
      playing,
      visits,
      favorites,
      likes,
      dislikes,
      maxPlayers: typeof raw.maxPlayers === 'number' ? raw.maxPlayers : null,
      iconUrl,
      thumbnailUrl,
      robloxUrl: rootPlaceId
        ? `https://www.roblox.com/games/${rootPlaceId}`
        : `https://www.roblox.com/universes/${universeId}`,
      createdAt: typeof raw.created === 'string' ? raw.created : null,
      updatedAt: typeof raw.updated === 'string' ? raw.updated : null,
      collectionStatus: hasAllStats ? 'complete' : 'partial',
    });
  }

  // Never poison the batch cache for 2 minutes when artwork failed/throttled on Netlify
  const missingRatio = batchGames.length > 0 ? missingArtworkCount / batchGames.length : 0;
  setCached(cacheKey, batchGames, missingRatio > 0.25 ? 10_000 : DEFAULT_TTL_MS);
  return batchGames;
}

export const DISCOVERY_SEARCH_SEEDS = [
  'simulator',
  'rpg',
  'anime',
  'obby',
  'tycoon',
  'horror',
  'survival',
  'shooter',
  'roleplay',
  'tower defense',
  'fighting',
  'racing',
  'story',
  'sandbox',
  'strategy',
  'puzzle',
  'sports',
  'adventure',
  'pet',
  'battlegrounds',
  'murder mystery',
  'escape',
  'dungeon',
  'parkour',
  'farming',
  'pirate',
  'zombie',
  'city',
  'clicker',
  'magic',
] as const;

export async function fetchGamesByUniverseIds(
  universeIds: number[],
  concurrency = 3
): Promise<{ games: RobloxFetchedGame[]; errors: string[] }> {
  const uniqueIds = Array.from(
    new Set(universeIds.filter((id) => Number.isFinite(id) && id > 0).map((id) => Math.floor(id)))
  );
  if (uniqueIds.length === 0) return { games: [], errors: [] };

  const errors: string[] = [];
  const batches: number[][] = [];
  for (let i = 0; i < uniqueIds.length; i += 50) {
    batches.push(uniqueIds.slice(i, i + 50));
  }

  const allGames: RobloxFetchedGame[] = [];
  const step = Math.max(1, concurrency);
  for (let i = 0; i < batches.length; i += step) {
    const windowBatches = batches.slice(i, i + step);
    const windowResults = await Promise.all(windowBatches.map((b) => fetchBatchGames(b, errors)));
    for (const chunk of windowResults) {
      allGames.push(...chunk);
    }
  }
  return { games: allGames, errors: Array.from(new Set(errors)) };
}

export async function searchRobloxExperiences(
  query: string,
  maxPages = 2
): Promise<{
  universeIds: number[];
  error: string | null;
}> {
  const cleaned = query.trim();
  if (!cleaned) return { universeIds: [], error: null };

  const cacheKey = `search:${cleaned.toLowerCase()}:${maxPages}`;
  const cached = getCached<number[]>(cacheKey);
  if (cached) return { universeIds: cached, error: null };

  try {
    const sessionId = 'mt-studio-discovery';
    const ids: number[] = [];
    let pageToken = '';

    for (let page = 0; page < maxPages; page++) {
      const url =
        `https://apis.roblox.com/search-api/omni-search?searchType=games&searchQuery=${encodeURIComponent(
          cleaned
        )}&sessionId=${sessionId}` + (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '');
      const res = await fetchWithBackoff(url);
      if (!res.ok) {
        if (ids.length === 0) {
          return { universeIds: [], error: `Roblox search returned HTTP ${res.status}` };
        }
        break;
      }
      const data = (await res.json()) as {
        nextPageToken?: string;
        searchResults?: Array<{
          contents?: Array<{ universeId?: number }>;
        }>;
      };
      for (const group of data.searchResults ?? []) {
        for (const item of group.contents ?? []) {
          if (typeof item.universeId === 'number' && item.universeId > 0) {
            ids.push(item.universeId);
          }
        }
      }
      if (!data.nextPageToken) break;
      pageToken = data.nextPageToken;
    }

    const unique = Array.from(new Set(ids)).slice(0, 75);
    if (unique.length > 0) {
      setCached(cacheKey, unique, 5 * 60_000);
    }
    return { universeIds: unique, error: null };
  } catch (err) {
    return {
      universeIds: [],
      error: err instanceof Error ? err.message : 'Roblox search endpoint unavailable',
    };
  }
}

export async function fetchRobloxExploreUniverseIds(limit = 1000): Promise<{
  universeIds: number[];
  sortNames: string[];
  error: string | null;
}> {
  const cacheKey = `explore:sorts:${limit}`;
  const cached = getCached<{ universeIds: number[]; sortNames: string[] }>(cacheKey);
  if (cached) return { ...cached, error: null };

  try {
    const gameSorts: Array<{
      sortDisplayName?: string;
      contentType?: string;
      games?: Array<{ universeId?: number }>;
    }> = [];
    const sortNames: string[] = [];
    let sortsPageToken = '';
    const maxPages = limit > 350 ? 10 : 2;

    for (let page = 0; page < maxPages; page++) {
      const url =
        `https://apis.roblox.com/explore-api/v1/get-sorts?sessionId=mt-studio-explore` +
        (sortsPageToken ? `&sortsPageToken=${encodeURIComponent(sortsPageToken)}` : '');
      const res = await fetchWithBackoff(url);
      if (!res.ok) {
        if (gameSorts.length === 0) {
          return {
            universeIds: [],
            sortNames: [],
            error: `Explore API returned HTTP ${res.status}`,
          };
        }
        break;
      }
      const data = (await res.json()) as {
        nextSortsPageToken?: string;
        sorts?: Array<{
          sortDisplayName?: string;
          contentType?: string;
          games?: Array<{ universeId?: number }>;
        }>;
      };

      for (const s of data.sorts ?? []) {
        if (s.contentType === 'Games' && Array.isArray(s.games) && s.games.length > 0) {
          gameSorts.push(s);
          if (s.sortDisplayName) sortNames.push(s.sortDisplayName);
        }
      }

      if (!data.nextSortsPageToken) break;
      sortsPageToken = data.nextSortsPageToken;
    }

    const prioritySortPattern = /(top\s*playing|most\s*popular|top\s*trending|popular)/i;
    const prioritizedSorts = [
      ...gameSorts.filter((s) => prioritySortPattern.test(s.sortDisplayName ?? '')),
      ...gameSorts.filter((s) => !prioritySortPattern.test(s.sortDisplayName ?? '')),
    ];

    const ids: number[] = [];
    const seen = new Set<number>();

    // Ingest top-CCU / popular sorts first so Active Leaders never misses global #1 games on wave 1
    for (const sort of prioritizedSorts) {
      if (!prioritySortPattern.test(sort.sortDisplayName ?? '')) break;
      for (const g of sort.games ?? []) {
        if (typeof g?.universeId === 'number' && g.universeId > 0 && !seen.has(g.universeId)) {
          seen.add(g.universeId);
          ids.push(g.universeId);
          if (ids.length >= limit) break;
        }
      }
      if (ids.length >= limit) break;
    }

    let maxLen = 0;
    for (const s of prioritizedSorts) {
      if ((s.games?.length ?? 0) > maxLen) maxLen = s.games?.length ?? 0;
    }

    for (let idx = 0; idx < maxLen && ids.length < limit; idx++) {
      for (const sort of prioritizedSorts) {
        const g = sort.games?.[idx];
        if (typeof g?.universeId === 'number' && g.universeId > 0 && !seen.has(g.universeId)) {
          seen.add(g.universeId);
          ids.push(g.universeId);
          if (ids.length >= limit) break;
        }
      }
    }

    const payload = { universeIds: ids, sortNames: Array.from(new Set(sortNames)) };
    if (ids.length > 0) {
      setCached(cacheKey, payload, 3 * 60_000);
    }
    return { ...payload, error: null };
  } catch (err) {
    return {
      universeIds: [],
      sortNames: [],
      error: err instanceof Error ? err.message : 'Explore API unavailable',
    };
  }
}

export async function fetchRobloxExploreCatalog(limit = 120): Promise<{
  games: RobloxFetchedGame[];
  sortNames: string[];
  errors: string[];
}> {
  const explore = await fetchRobloxExploreUniverseIds(limit);
  const errors: string[] = [];
  if (explore.error) errors.push(explore.error);
  if (explore.universeIds.length === 0) {
    return { games: [], sortNames: explore.sortNames, errors };
  }
  const fetched = await fetchGamesByUniverseIds(explore.universeIds, 3);
  errors.push(...fetched.errors);
  return {
    games: fetched.games,
    sortNames: explore.sortNames,
    errors: Array.from(new Set(errors)),
  };
}

export async function fetchLiveGameDeepDetails(universeId: number): Promise<RobloxDeepDetails> {
  const cacheKey = `deep:${universeId}`;
  const cached = getCached<RobloxDeepDetails>(cacheKey);
  if (cached) return cached;

  // Step 1: get base game metadata so we know creatorId & creatorType
  const baseFetch = await fetchGamesByUniverseIds([universeId]);
  const baseGame = baseFetch.games[0];

  const [favRes, passesRes, badgesRes, placesRes, galleryRes, creatorRes] = await Promise.allSettled([
    fetchWithBackoff(`https://games.roblox.com/v1/games/${universeId}/favorites/count`).then((r) =>
      r.ok ? (r.json() as Promise<{ favoritesCount?: number }>) : null
    ),
    fetchWithBackoff(
      `https://apis.roblox.com/game-passes/v1/universes/${universeId}/game-passes?passView=Full&pageSize=25`
    ).then((r) =>
      r.ok
        ? (r.json() as Promise<{
            gamePasses?: Array<{
              id: number;
              name?: string;
              price?: number | null;
              isForSale?: boolean;
              description?: string | null;
            }>;
          }>)
        : null
    ),
    fetchWithBackoff(
      `https://badges.roblox.com/v1/universes/${universeId}/badges?limit=25&sortOrder=Desc`
    ).then((r) =>
      r.ok
        ? (r.json() as Promise<{
            data?: Array<{
              id: number;
              name?: string;
              description?: string | null;
              enabled?: boolean;
              statistics?: {
                awardedCount?: number;
                pastDayAwardedCount?: number;
                winRatePercentage?: number;
              };
            }>;
          }>)
        : null
    ),
    fetchWithBackoff(
      `https://develop.roblox.com/v1/universes/${universeId}/places?limit=25`
    ).then((r) =>
      r.ok
        ? (r.json() as Promise<{
            data?: Array<{
              id: number;
              name?: string;
              description?: string | null;
            }>;
          }>)
        : null
    ),
    fetchWithBackoff(
      `https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=${universeId}&countPerUniverse=5&defaults=true&size=768x432&format=Png&isCircular=false`
    ).then((r) =>
      r.ok
        ? (r.json() as Promise<{
            data?: Array<{
              thumbnails?: Array<{ imageUrl?: string; state?: string }>;
            }>;
          }>)
        : null
    ),
    baseGame?.creatorId
      ? baseGame.creatorType === 'Group'
        ? fetchWithBackoff(`https://groups.roblox.com/v1/groups/${baseGame.creatorId}`).then((r) =>
            r.ok ? r.json() : null
          )
        : fetchWithBackoff(`https://users.roblox.com/v1/users/${baseGame.creatorId}`).then((r) =>
            r.ok ? r.json() : null
          )
      : Promise.resolve(null),
  ]);

  const favoritesCount =
    favRes.status === 'fulfilled' && typeof favRes.value?.favoritesCount === 'number'
      ? favRes.value.favoritesCount
      : baseGame?.favorites ?? null;

  const gamePasses: RobloxGamePass[] =
    passesRes.status === 'fulfilled' && Array.isArray(passesRes.value?.gamePasses)
      ? passesRes.value.gamePasses.map((p) => ({
          id: p.id,
          name: p.name ?? `Pass ${p.id}`,
          price: typeof p.price === 'number' ? p.price : null,
          isForSale: Boolean(p.isForSale),
          description: p.description ?? null,
        }))
      : [];

  const badges: RobloxBadge[] =
    badgesRes.status === 'fulfilled' && Array.isArray(badgesRes.value?.data)
      ? badgesRes.value.data.map((b) => ({
          id: b.id,
          name: b.name ?? `Badge ${b.id}`,
          description: b.description ?? null,
          enabled: b.enabled !== false,
          awardedCount:
            typeof b.statistics?.awardedCount === 'number' ? b.statistics.awardedCount : null,
          pastDayAwardedCount:
            typeof b.statistics?.pastDayAwardedCount === 'number'
              ? b.statistics.pastDayAwardedCount
              : null,
          winRatePercentage:
            typeof b.statistics?.winRatePercentage === 'number'
              ? Math.round(b.statistics.winRatePercentage * 1000) / 10
              : null,
        }))
      : [];

  const places: RobloxUniversePlace[] =
    placesRes.status === 'fulfilled' && Array.isArray(placesRes.value?.data)
      ? placesRes.value.data.map((pl) => ({
          id: pl.id,
          name: pl.name ?? `Place ${pl.id}`,
          description: pl.description ?? null,
          isRootPlace: baseGame?.rootPlaceId ? pl.id === baseGame.rootPlaceId : false,
        }))
      : [];

  const galleryUrls: string[] =
    galleryRes.status === 'fulfilled'
      ? Array.from(
          new Set(
            (galleryRes.value?.data?.[0]?.thumbnails ?? [])
              .filter((t) => t.imageUrl && t.state === 'Completed')
              .map((t) => t.imageUrl as string)
          )
        )
      : [];

  let creatorProfile: RobloxCreatorProfile | null = null;
  if (creatorRes.status === 'fulfilled' && creatorRes.value && baseGame?.creatorId) {
    const rawC = creatorRes.value as Record<string, unknown>;
    if (baseGame.creatorType === 'Group') {
      const owner = rawC.owner as { username?: string; displayName?: string } | undefined;
      const shout = rawC.shout as { body?: string } | null | undefined;
      creatorProfile = {
        id: baseGame.creatorId,
        name: typeof rawC.name === 'string' ? rawC.name : baseGame.creatorName,
        type: 'Group',
        description: typeof rawC.description === 'string' ? rawC.description : null,
        memberCount: typeof rawC.memberCount === 'number' ? rawC.memberCount : null,
        hasVerifiedBadge: Boolean(rawC.hasVerifiedBadge),
        ownerName: owner?.displayName ?? owner?.username ?? null,
        shoutText: shout?.body ?? null,
        createdAt: null,
      };
    } else {
      creatorProfile = {
        id: baseGame.creatorId,
        name: typeof rawC.displayName === 'string' ? rawC.displayName : baseGame.creatorName,
        type: 'User',
        description: typeof rawC.description === 'string' ? rawC.description : null,
        memberCount: null,
        hasVerifiedBadge: Boolean(rawC.hasVerifiedBadge),
        ownerName: null,
        shoutText: null,
        createdAt: typeof rawC.created === 'string' ? rawC.created : null,
      };
    }
  }

  const details: RobloxDeepDetails = {
    universeId,
    favoritesCount,
    galleryUrls,
    gamePasses,
    badges,
    places,
    creatorProfile,
    fetchedAt: new Date().toISOString(),
  };

  setCached(cacheKey, details, 2 * 60_000);
  return details;
}

async function getExploreSearchIndex(): Promise<
  Array<{ universeId: number; name: string; playerCount: number }>
> {
  const cacheKey = 'explore:search-index';
  const cached = getCached<Array<{ universeId: number; name: string; playerCount: number }>>(cacheKey);
  if (cached) return cached;

  const byId = new Map<number, { universeId: number; name: string; playerCount: number }>();
  for (const g of REAL_ROBLOX_CATALOG) {
    byId.set(g.universeId, {
      universeId: g.universeId,
      name: g.name,
      playerCount: g.playing ?? 0,
    });
  }

  try {
    let sortsPageToken = '';
    for (let page = 0; page < 4; page++) {
      const url =
        `https://apis.roblox.com/explore-api/v1/get-sorts?sessionId=mt-studio-search-fallback` +
        (sortsPageToken ? `&sortsPageToken=${encodeURIComponent(sortsPageToken)}` : '');
      const res = await fetchWithBackoff(url, 1);
      if (!res.ok) break;
      const data = (await res.json()) as {
        nextSortsPageToken?: string;
        sorts?: Array<{
          contentType?: string;
          games?: Array<{ universeId?: number; name?: string; playerCount?: number }>;
        }>;
      };
      for (const s of data.sorts ?? []) {
        if (s.contentType === 'Games') {
          for (const g of s.games ?? []) {
            if (typeof g.universeId === 'number' && g.universeId > 0 && typeof g.name === 'string') {
              const existing = byId.get(g.universeId);
              if (!existing || (g.playerCount ?? 0) > existing.playerCount) {
                byId.set(g.universeId, {
                  universeId: g.universeId,
                  name: g.name,
                  playerCount: typeof g.playerCount === 'number' ? g.playerCount : 0,
                });
              }
            }
          }
        }
      }
      if (!data.nextSortsPageToken) break;
      sortsPageToken = data.nextSortsPageToken;
    }
  } catch {
    // Keep REAL_ROBLOX_CATALOG entries on network error
  }

  const list = Array.from(byId.values());
  setCached(cacheKey, list, 5 * 60_000);
  return list;
}

function matchSearchTokens(query: string, candidate: string): number {
  const normQuery = query
    .toLowerCase()
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim();
  const normCandidate = candidate
    .toLowerCase()
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim();
  if (!normQuery || !normCandidate) return 0;
  if (normCandidate === normQuery) return 100;
  if (normCandidate.includes(normQuery)) return 80;

  const stopWords = new Set(['alpha', 'beta', 'upd', 'update', 'the', 'game', 'roblox']);
  const tokens = normQuery.split(/\s+/).filter((t) => t.length >= 2);
  const coreTokens = tokens.filter((t) => !stopWords.has(t));
  const checkTokens = coreTokens.length > 0 ? coreTokens : tokens;
  if (checkTokens.length === 0) return 0;

  const matchedCount = checkTokens.filter((tok) => normCandidate.includes(tok)).length;
  if (matchedCount === checkTokens.length) return 60;
  if (matchedCount > 0 && checkTokens.length > 1 && matchedCount >= Math.ceil(checkTokens.length * 0.6)) {
    return 30;
  }
  return 0;
}

export async function prioritySearchRoblox(rawQuery: string): Promise<{
  games: RobloxFetchedGame[];
  errors: string[];
}> {
  const trimmed = rawQuery.trim().slice(0, 120);
  if (!trimmed) return { games: [], errors: [] };

  const errors: string[] = [];
  const candidateIds: number[] = [];

  const isRobloxUrl = /roblox\.com\/games\/\d+/i.test(trimmed);
  const isPureDigits = /^\d+$/.test(trimmed);

  if (isRobloxUrl) {
    const placeId = extractPlaceIdFromInput(trimmed);
    if (placeId) {
      const resolved = await resolvePlaceIdToUniverseId(placeId);
      if (resolved) candidateIds.push(resolved);
    }
  } else if (isPureDigits) {
    const num = Math.floor(Number(trimmed));
    if (Number.isFinite(num) && num > 0) {
      // Concurrently try resolving as Place ID and treating directly as Universe ID
      const [resolvedPlace] = await Promise.all([resolvePlaceIdToUniverseId(num)]);
      if (resolvedPlace) candidateIds.push(resolvedPlace);
      if (!candidateIds.includes(num)) candidateIds.push(num);
    }
  } else {
    const [searchRes, exploreIndex] = await Promise.all([
      searchRobloxExperiences(trimmed, 1),
      getExploreSearchIndex(),
    ]);
    if (searchRes.universeIds.length > 0) {
      candidateIds.push(...searchRes.universeIds);
    }
    const fallbackMatches = exploreIndex
      .map((entry) => ({
        entry,
        score: matchSearchTokens(trimmed, entry.name),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || b.entry.playerCount - a.entry.playerCount)
      .slice(0, 20)
      .map((x) => x.entry.universeId);

    for (const id of fallbackMatches) {
      if (!candidateIds.includes(id)) {
        candidateIds.push(id);
      }
    }

    if (searchRes.error && candidateIds.length === 0) {
      errors.push(searchRes.error);
    }
  }

  const uniqueIds = Array.from(new Set(candidateIds)).slice(0, 40);
  if (uniqueIds.length === 0) {
    return { games: [], errors };
  }

  const fetched = await fetchGamesByUniverseIds(uniqueIds, 4);
  errors.push(...fetched.errors);

  return {
    games: fetched.games,
    errors: Array.from(new Set(errors)),
  };
}

